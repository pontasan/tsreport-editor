// File listing and upload API. The [name] segment is the owning account's
// workspaceKey (own workspace, or a workspace shared with the caller).

import { readdir, stat, writeFile } from 'fs/promises'
import { basename, join } from 'path'
import { FileAlreadyExistsException } from '@/lib/common/exception/consistency_exception'
import { withProofLock } from '@/lib/server/logic/proof'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { ServerExceptionHandler } from '@/lib/server/exception/server_exception_handler'
import { AuthLogic } from '@/lib/server/logic/auth/auth_logic'
import { WorkspaceAccessLogic } from '@/lib/server/logic/workspace_access_logic'
import { WorkspaceActivityLogic } from '@/lib/server/logic/workspace_activity_logic'
import { uploadPdf } from '@/lib/server/logic/pdf_upload'
import { WorkspacePaths } from '@/lib/server/logic/workspace_paths'
import { NextUtils } from '@/lib/server/utils/next_utils'
import { NextRequest, NextResponse } from 'next/server'
import { DbUtils } from '@/lib/server/utils/db_utils'
import { readWorkspaceForm } from '@/lib/server/logic/workspace_form'
import { MAX_UPLOAD_BYTES } from '@/lib/common/workspace_limits'

type FileEntry = {
    name: string
    isDirectory: boolean
    size: number
}

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ name: string }> }
) {
    return ServerExceptionHandler.handleWithTx(async function (client) {
        const { name } = await params
        const subPath = request.nextUrl.searchParams.get('path') ?? ''

        const user = await AuthLogic.checkToken(client, NextUtils.getCookie(request.cookies, 'token'))
        const access = await WorkspaceAccessLogic.loadAccess(client, user)
        WorkspaceAccessLogic.checkRead(access, name, subPath)

        const targetDir = WorkspacePaths.resolveInside(name, subPath)

        let items
        try {
            items = await readdir(targetDir)
        } catch {
            return NextResponse.json({ entries: [] })
        }

        const entries: FileEntry[] = []
        for (let i = 0; i < items.length; i++) {
            const fullPath = join(targetDir, items[i])
            const s = await stat(fullPath).catch(() => null)
            if (s === null) continue
            entries.push({
                name: items[i],
                isDirectory: s.isDirectory(),
                size: s.isFile() ? s.size : 0,
            })
        }
        entries.sort((a, b) => {
            if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
            return a.name.localeCompare(b.name)
        })
        return NextResponse.json({ entries })
    })
}

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ name: string }> }
) {
    return ServerExceptionHandler.handle(async function () {
        const { name } = await params

        const formData = await readWorkspaceForm(request)
        const file = formData.get('file') as File | null
        const subPath = (formData.get('path') as string) ?? ''

        if (file === null) {
            throw new BusinessException('ファイルが指定されていません')
        }
        if (file.size > MAX_UPLOAD_BYTES) {
            throw new BusinessException('ファイルサイズが大きすぎます')
        }

        // The multipart filename is fully attacker-controlled: reduce it to a
        // bare name so it can neither traverse ("../") nor carry directory
        // separators. The destination directory comes solely from the
        // validated subPath.
        const baseName = basename(file.name.replace(/\\/g, '/'))
        if (baseName === '' || baseName === '.' || baseName === '..') {
            throw new BusinessException('ファイル名が不正です')
        }

        const relativeFilePath = subPath === '' ? baseName : subPath + '/' + baseName
        if (/\.pdf$/i.test(baseName)) {
            await uploadPdf(request, name, relativeFilePath, file.stream(), file.size, formData.get('create') === 'true')
            return NextResponse.json({ name: file.name })
        }
        return DbUtils.transaction(async function (client) {
            const user = await AuthLogic.checkToken(client, NextUtils.getCookie(request.cookies, 'token'))
            const access = await WorkspaceAccessLogic.loadAccess(client, user)
            WorkspaceAccessLogic.checkWrite(access, name, relativeFilePath)

            const filePath = WorkspacePaths.resolveInside(name, relativeFilePath)

            if (/\.layout$/i.test(baseName)) throw new BusinessException('Use the layout upload endpoint.')
            const buffer = Buffer.from(await file.arrayBuffer())
            if (formData.get('create') === 'true') {
                await withProofLock(client, name, true, async () => {
                    const current = await AuthLogic.checkToken(client, NextUtils.getCookie(request.cookies, 'token'))
                    WorkspaceAccessLogic.checkWrite(await WorkspaceAccessLogic.loadAccess(client, current), name, relativeFilePath)
                    try {
                        await writeFile(filePath, buffer, { flag: 'wx' })
                    } catch (error) {
                        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new FileAlreadyExistsException()
                        throw error
                    }
                })
            } else {
                await writeFile(filePath, buffer)
            }
            // Broadcast to other open editors (the saving browser filters out its
            // own events by the instance id it sent).
            await WorkspaceActivityLogic.publishFile(client, {
                workspace: name,
                path: relativeFilePath,
                action: 'save',
                isDirectory: false,
                account: user.userId,
                via: 'editor',
                instance: request.headers.get('x-editor-instance') ?? ''
            })
            return NextResponse.json({ name: file.name })
        })
    })
}
