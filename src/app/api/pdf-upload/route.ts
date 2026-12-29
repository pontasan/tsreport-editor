import { basename } from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { ForbiddenException } from '@/lib/common/exception/forbidden_exception'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { ServerExceptionHandler } from '@/lib/server/exception/server_exception_handler'
import { uploadPdf } from '@/lib/server/logic/pdf_upload'
import { WorkspaceActivityLogic } from '@/lib/server/logic/workspace_activity_logic'
import { hasValidCsrfToken } from '@/lib/server/utils/request_csrf'

export async function POST(request: NextRequest) {
    return ServerExceptionHandler.handleWithTx(async function (client) {
        if (!hasValidCsrfToken(request)) throw new ForbiddenException()
        const workspace = request.nextUrl.searchParams.get('workspace') ?? ''
        const path = request.nextUrl.searchParams.get('path') ?? ''
        if (!request.body || request.headers.get('content-type') !== 'application/pdf') throw new BusinessException('PDF を指定してください。')
        const length = request.headers.get('content-length')
        const user = await uploadPdf(client, request, workspace, path, request.body, length === null ? null : Number(length))
        await WorkspaceActivityLogic.publishFile(client, {
            workspace, path, action: 'save', isDirectory: false, account: user.userId, via: 'editor',
            instance: request.headers.get('x-editor-instance') ?? '',
        })
        return NextResponse.json({ name: basename(path) })
    })
}
