import { randomUUID } from 'node:crypto'
import { link, mkdir, open, readdir, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { ConsistencyException, FileAlreadyExistsException } from '@/lib/common/exception/consistency_exception'
import { ForbiddenException } from '@/lib/common/exception/forbidden_exception'
import { normalizeWorkspacePath } from '@/lib/common/utils/workspace_path'
import { ServerExceptionHandler } from '@/lib/server/exception/server_exception_handler'
import { AuthLogic } from '@/lib/server/logic/auth/auth_logic'
import { fileRevision } from '@/lib/server/logic/pdf_jobs'
import { withProofLock } from '@/lib/server/logic/proof'
import { WorkspaceAccessLogic } from '@/lib/server/logic/workspace_access_logic'
import { WorkspaceActivityLogic } from '@/lib/server/logic/workspace_activity_logic'
import { WorkspacePaths, workspacesDir } from '@/lib/server/logic/workspace_paths'
import { DbUtils } from '@/lib/server/utils/db_utils'
import { NextUtils } from '@/lib/server/utils/next_utils'
import { hasValidCsrfToken } from '@/lib/server/utils/request_csrf'
import type { ClientBase } from 'pg'

const limit = 8 * 1024 ** 3

export async function POST(request: NextRequest) {
    return ServerExceptionHandler.handle(async () => {
        if (!hasValidCsrfToken(request)) throw new ForbiddenException()
        const workspace = request.nextUrl.searchParams.get('workspace') ?? ''
        const path = request.nextUrl.searchParams.get('path') ?? ''
        const token = NextUtils.getCookie(request.cookies, 'token')
        const expected = request.headers.get('X-Layout-Revision')
        if (normalizeWorkspacePath(path) !== path || !/\.layout$/i.test(path) || !request.body ||
            request.headers.get('content-type') !== 'application/octet-stream') throw new BusinessException('Invalid layout upload.')
        const target = WorkspacePaths.resolveEntryInside(workspace, path)
        async function check(client: ClientBase) {
            const user = await AuthLogic.checkToken(client, token)
            WorkspaceAccessLogic.checkWrite(await WorkspaceAccessLogic.loadAccess(client, user), workspace, path)
            if (await fileRevision(target, true) !== expected) {
                if (expected === null) throw new FileAlreadyExistsException()
                throw new ConsistencyException()
            }
            return user
        }
        const length = request.headers.get('content-length')
        if (length !== null && (!/^\d+$/.test(length) || Number(length) < 1 || Number(length) > limit)) {
            throw new BusinessException('Invalid layout size (limit 8 GiB).')
        }
        const body = request.body
        return DbUtils.transaction(async client => {
            await check(client)
            // A session lock limits concurrent streams across server processes without a long-lived transaction.
            const namespace = 0x4c41594f
            for (let slot = 0; slot < 2; slot++) {
                const lock = await client.query('SELECT pg_try_advisory_lock($1, $2) AS acquired', [namespace, slot])
                if (!lock.rows[0].acquired) continue
                try {
                    const root = join(workspacesDir(), '.layout-jobs', String(slot))
                    await mkdir(root, { recursive: true, mode: 0o700 })
                    for (const name of await readdir(root)) {
                        if (/^[a-f0-9-]{36}$/.test(name)) await unlink(join(root, name))
                    }
                    return await receive(client, join(root, randomUUID()))
                } finally {
                    await client.query('SELECT pg_advisory_unlock($1, $2)', [namespace, slot])
                }
            }
            throw new BusinessException('Layout uploads are busy. Try again shortly.')
        })

        async function receive(client: ClientBase, staged: string) {
            const file = await open(staged, 'wx', 0o600)
            let moved = false
            try {
                let size = 0
                try {
                    await body.pipeTo(new WritableStream<Uint8Array>({
                        async write(chunk) {
                            size += chunk.byteLength
                            if (size > limit) throw new BusinessException('Layout exceeds 8 GiB.')
                            await file.writeFile(chunk)
                        },
                    }), { signal: request.signal })
                    if (!size || (length && size !== Number(length))) throw new BusinessException('Incomplete layout.')
                } finally { await file.close() }
                return await withProofLock(client, workspace, true, async () => {
                    const user = await check(client)
                    request.signal.throwIfAborted()
                    if (expected === null) await link(staged, target)
                    else {
                        await rename(staged, target)
                        moved = true
                    }
                    await WorkspaceActivityLogic.publishFile(client, {
                        workspace, path, action: 'save', isDirectory: false, account: user.userId,
                        via: 'editor', instance: request.headers.get('x-editor-instance') ?? '',
                    })
                    return NextResponse.json({ revision: await fileRevision(target, true) })
                })
            } finally {
                if (!moved) await unlink(staged)
            }
        }
    })
}
