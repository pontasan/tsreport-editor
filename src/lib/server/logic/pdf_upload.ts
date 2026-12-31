import { stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { DbUtils } from '../utils/db_utils'
import { ConsistencyException, FileAlreadyExistsException } from '@/lib/common/exception/consistency_exception'
import { WorkspaceActivityLogic } from './workspace_activity_logic'
import type { NextRequest } from 'next/server'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { normalizeWorkspacePath } from '@/lib/common/utils/workspace_path'
import { NextUtils } from '../utils/next_utils'
import { AuthLogic } from './auth/auth_logic'
import { WorkspaceAccessLogic } from './workspace_access_logic'
import { WorkspacePaths } from './workspace_paths'
import { fileRevision, receivePdf, withPdfSlot } from './pdf_jobs'

async function parentIdentity(target: string) {
    try {
        const dir = await stat(dirname(target), { bigint: true })
        return dir.isDirectory() ? dir.dev + '/' + dir.ino : null
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'ENOENT' || code === 'ENOTDIR') return null
        throw error
    }
}

export async function uploadPdf(request: NextRequest, workspace: string, path: string, body: ReadableStream<Uint8Array>, size: number | null, create = false) {
    const token = NextUtils.getCookie(request.cookies, 'token')
    const user = await DbUtils.transaction(async client => {
        const current = await AuthLogic.checkToken(client, token)
        if (path !== normalizeWorkspacePath(path) || !/\.pdf$/i.test(path)) throw new BusinessException('PDF の保存先が不正です。')
        WorkspaceAccessLogic.checkWrite(await WorkspaceAccessLogic.loadAccess(client, current), workspace, path)
        return current
    })
    const target = WorkspacePaths.resolveEntryInside(workspace, path)
    const parent = await parentIdentity(target)
    if (parent === null) throw new BusinessException('保存先のフォルダが存在しません。')
    const revision = await fileRevision(target)
    if (create && revision !== null) throw new FileAlreadyExistsException()
    await withPdfSlot(DbUtils.transaction, request.signal, async function (job, client) {
        const staged = await receivePdf(job, body, size)
        await job.publish(staged, target, revision, async function () {
            const current = await AuthLogic.checkToken(client, token)
            WorkspaceAccessLogic.checkWrite(await WorkspaceAccessLogic.loadAccess(client, current), workspace, path)
            if (current.id !== user.id || await parentIdentity(target) !== parent) throw new ConsistencyException()
        }, create)
        await WorkspaceActivityLogic.publishFile(client, {
            workspace, path, action: 'save', isDirectory: false, account: user.userId, via: 'editor',
            instance: request.headers.get('x-editor-instance') ?? '',
        })
    })
}
