import type { ClientBase } from 'pg'
import type { NextRequest } from 'next/server'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { normalizeWorkspacePath } from '@/lib/common/utils/workspace_path'
import { NextUtils } from '../utils/next_utils'
import { AuthLogic } from './auth/auth_logic'
import { WorkspaceAccessLogic } from './workspace_access_logic'
import { WorkspacePaths } from './workspace_paths'
import { fileRevision, receivePdf, withPdfSlot } from './pdf_jobs'

export async function uploadPdf(client: ClientBase, request: NextRequest, workspace: string, path: string, body: ReadableStream<Uint8Array>, size: number | null) {
    const token = NextUtils.getCookie(request.cookies, 'token')
    const user = await AuthLogic.checkToken(client, token)
    if (path !== normalizeWorkspacePath(path) || !/\.pdf$/i.test(path)) throw new BusinessException('PDF の保存先が不正です。')
    WorkspaceAccessLogic.checkWrite(await WorkspaceAccessLogic.loadAccess(client, user), workspace, path)
    const target = WorkspacePaths.resolveEntryInside(workspace, path)
    const revision = await fileRevision(target)
    await withPdfSlot(client, request.signal, async function (job) {
        const staged = await receivePdf(job, body, size)
        await job.publish(staged, target, revision, async function () {
            const current = await AuthLogic.checkToken(client, token)
            WorkspaceAccessLogic.checkWrite(await WorkspaceAccessLogic.loadAccess(client, current), workspace, path)
        })
    })
    return user
}
