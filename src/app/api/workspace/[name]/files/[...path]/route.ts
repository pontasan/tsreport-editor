import { withProofLock, moveProofFolder } from '@/lib/server/logic/proof'
// File delivery, delete, and rename API. The [name] segment is the owning
// account's workspaceKey.

import { fileRevision } from '@/lib/server/logic/pdf_jobs'
import { ConsistencyException } from '@/lib/common/exception/consistency_exception'
import { openAsBlob } from 'node:fs'
import { rename, rm, stat } from 'fs/promises'
import { dirname, join } from 'path'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { ServerExceptionHandler } from '@/lib/server/exception/server_exception_handler'
import { AuthLogic } from '@/lib/server/logic/auth/auth_logic'
import { FolderShareLogic } from '@/lib/server/logic/folder_share_logic'
import { WorkspaceAccessLogic } from '@/lib/server/logic/workspace_access_logic'
import { WorkspaceActivityLogic } from '@/lib/server/logic/workspace_activity_logic'
import { WorkspacePaths } from '@/lib/server/logic/workspace_paths'
import { detectFileType } from '@/lib/server/utils/file_type_detector'
import { NextUtils } from '@/lib/server/utils/next_utils'
import { NextRequest, NextResponse } from 'next/server'

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ name: string; path: string[] }> }
) {
    return ServerExceptionHandler.handleWithTx(async function (client) {
        const { name, path } = await params
        const relativePath = path.join('/')
        const targetPath = WorkspacePaths.resolveInside(name, relativePath)

        const user = await AuthLogic.checkToken(client, NextUtils.getCookie(request.cookies, 'token'))
        const access = await WorkspaceAccessLogic.loadAccess(client, user)
        WorkspaceAccessLogic.checkRead(access, name, relativePath)

        let s
        try {
            s = await stat(targetPath)
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
            if (request.nextUrl.searchParams.has('linked') && /\.json$/i.test(relativePath)) {
                return new NextResponse(null, { headers: { 'X-Linked-File': 'missing', 'Cache-Control': 'private, no-store' } })
            }
            throw new BusinessException('対象が見つかりません')
        }
        if (!s.isFile()) {
            throw new BusinessException('対象が見つかりません')
        }

        if (/\.layout$/i.test(relativePath) && !request.nextUrl.searchParams.has('info')) {
            const revision = await fileRevision(targetPath, true)
            const file = await openAsBlob(targetPath)
            if (!revision || revision !== await fileRevision(targetPath, true)) throw new ConsistencyException()
            return new NextResponse(file, { headers: {
                'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store', 'X-Layout-Revision': revision,
            } })
        }
        // File signatures, including the SVG probe, use only the first KiB.
        const file = await openAsBlob(targetPath)
        const result = detectFileType(Buffer.from(await file.slice(0, 1024).arrayBuffer()))
        if (request.nextUrl.searchParams.has('info')) {
            return NextResponse.json({ category: result.category, mimeType: result.mimeType })
        }
        return new NextResponse(file, {
            headers: { 'Content-Type': result.mimeType, ...(/\.json$/i.test(relativePath) ? { 'Cache-Control': 'private, no-store' } : {}) },
        })
    })
}

export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ name: string; path: string[] }> }
) {
    return ServerExceptionHandler.handleWithTx(async function (client) {
        const { name, path } = await params
        const relativePath = path.join('/')
        // Delete must target a concrete entry, never the workspace root.
        const targetPath = WorkspacePaths.resolveEntryInside(name, relativePath)

        const user = await AuthLogic.checkToken(client, NextUtils.getCookie(request.cookies, 'token'))
        return withProofLock<NextResponse>(client, name, true, async () => {
            const access = await WorkspaceAccessLogic.loadAccess(client, user)
            WorkspaceAccessLogic.checkWrite(access, name, relativePath)

            const s = await stat(targetPath).catch(() => null)
            if (s === null) {
                throw new BusinessException('対象が見つかりません')
            }

            if (s.isDirectory()) {
                // Drop any shares the workspace owner granted on this folder subtree
                // BEFORE removing it, so a failure leaves nothing deleted rather than a
                // gone folder whose shares linger and re-attach to a later same-named
                // folder. Runs in this transaction; the rm is the last, committing step.
                await FolderShareLogic.onOwnerFolderDeleted(client, name, relativePath)
                await moveProofFolder(name, relativePath)
            }
            await WorkspaceActivityLogic.publishFile(client, {
                workspace: name,
                path: relativePath,
                action: 'delete',
                isDirectory: s.isDirectory(),
                account: user.userId,
                via: 'editor',
                instance: request.headers.get('x-editor-instance') ?? ''
            })
            await rm(targetPath, { recursive: s.isDirectory() })
            return NextResponse.json({ deleted: relativePath })
        })
    })
}

export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ name: string; path: string[] }> }
) {
    return ServerExceptionHandler.handleWithTx(async function (client) {
        const { name, path } = await params
        const relativePath = path.join('/')
        // Rename must target a concrete entry, never the workspace root.
        const targetPath = WorkspacePaths.resolveEntryInside(name, relativePath)

        const body = await request.json()
        const newName: string = body.newName
        if (typeof newName !== 'string' || newName.length === 0 || newName.includes('..') || newName.includes('/')) {
            throw new BusinessException('無効な名前です')
        }

        // Both the source and the renamed path must be writable.
        const user = await AuthLogic.checkToken(client, NextUtils.getCookie(request.cookies, 'token'))
        return withProofLock<NextResponse>(client, name, true, async () => {
            const access = await WorkspaceAccessLogic.loadAccess(client, user)
            WorkspaceAccessLogic.checkWrite(access, name, relativePath)
            const newRelativePath = path.slice(0, path.length - 1).concat([newName]).join('/')
            WorkspaceAccessLogic.checkWrite(access, name, newRelativePath)

            const s = await stat(targetPath).catch(() => null)
            if (s === null) {
                throw new BusinessException('対象が見つかりません')
            }

            const parentDir = dirname(targetPath)
            const newPath = join(parentDir, newName)

            // Verify that the rename target does not already exist.
            const destStat = await stat(newPath).catch(() => null)
            if (destStat !== null) {
                throw new BusinessException('同名のファイルまたはディレクトリが既に存在します')
            }

            await rename(targetPath, newPath)
            if (s.isDirectory()) {
                // Repoint the workspace owner's shares from the old folder subtree to
                // the new one so grantees keep access to the moved folder.
                await moveProofFolder(name, relativePath, newRelativePath)
                await FolderShareLogic.onOwnerFolderRenamed(client, name, relativePath, newRelativePath)
            }
            await WorkspaceActivityLogic.publishRename(client, {
                workspace: name,
                previousPath: relativePath,
                path: newRelativePath,
                isDirectory: s.isDirectory(),
                account: user.userId,
                via: 'editor',
                instance: request.headers.get('x-editor-instance') ?? ''
            })
            return NextResponse.json({ renamed: newName })
        })
    })
}
