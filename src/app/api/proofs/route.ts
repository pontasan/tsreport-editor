import { NextRequest, NextResponse } from 'next/server'
import { AuthLogic } from '@/lib/server/logic/auth/auth_logic'
import { WorkspaceAccessLogic } from '@/lib/server/logic/workspace_access_logic'
import { NextUtils } from '@/lib/server/utils/next_utils'
import { ServerExceptionHandler } from '@/lib/server/exception/server_exception_handler'
import { withProofLock, listProofs, proofFolder, readProof, readProofPage, stageProofPage, updateProof } from '@/lib/server/logic/proof'
import { requireProof } from '@/lib/common/report/proof'

async function readBody(request: NextRequest) {
    const limit = (request.method === 'PUT' ? 32 : 8) * 1024 * 1024
    requireProof(request.body && Number(request.headers.get('content-length')) <= limit)
    const reader = request.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    while (true) {
        const chunk = await reader.read()
        if (chunk.done) return Buffer.concat(chunks, size)
        size += chunk.value.byteLength
        if (size > limit) await reader.cancel()
        requireProof(size <= limit)
        chunks.push(chunk.value)
    }
}

async function handle(request: NextRequest) {
    return ServerExceptionHandler.handleWithTx<unknown>(async client => {
        const actor = await AuthLogic.checkToken(client, NextUtils.getCookie(request.cookies, 'token'))
        const user = { id: actor.id!, displayName: actor.displayName }
        const query = request.nextUrl.searchParams
        const workspace = query.get('workspace')!
        const folder = query.get('folder')!
        const name = query.get('name')!
        const scope = query.get('scope')
        requireProof(scope === null || scope === 'placement')
        requireProof(workspace && folder !== null && name)
        return withProofLock<NextResponse>(client, workspace, false, async () => {
            const access = await WorkspaceAccessLogic.loadAccess(client, actor)
            const owner = workspace === access.ownWorkspaceKey
            const { root, path, writable } = await proofFolder(access, { workspace, folder, name, scope: scope ?? undefined }, request.method !== 'GET')
            if (request.method === 'GET') {
                if (query.has('version')) {
                    requireProof(query.has('page'))
                    const png = await readProofPage(path, query.get('version')!, Number(query.get('page')))
                    return new NextResponse(new Uint8Array(png), { headers: {
                        'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
                    } })
                }
                if (query.has('list')) return NextResponse.json(await listProofs(root))
                return NextResponse.json({ ...await readProof(path), owner, user: String(user.id), writable })
            }
            const bytes = await readBody(request)
            if (request.method === 'PUT') {
                requireProof(query.has('page'))
                await stageProofPage(client, path, user, query.get('upload')!, Number(query.get('page')), bytes)
                return NextResponse.json({ ok: true })
            }
            const next = await updateProof(client, path, user, JSON.parse(bytes.toString('utf8')), owner)
            return NextResponse.json({ ...next, owner, writable, user: String(user.id) })
        })
    })
}

export { handle as GET, handle as POST, handle as PUT }
