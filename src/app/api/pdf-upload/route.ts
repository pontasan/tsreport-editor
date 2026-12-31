import { basename } from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { ForbiddenException } from '@/lib/common/exception/forbidden_exception'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { ServerExceptionHandler } from '@/lib/server/exception/server_exception_handler'
import { uploadPdf } from '@/lib/server/logic/pdf_upload'
import { hasValidCsrfToken } from '@/lib/server/utils/request_csrf'

export async function POST(request: NextRequest) {
    return ServerExceptionHandler.handle(async function () {
        if (!hasValidCsrfToken(request)) throw new ForbiddenException()
        const workspace = request.nextUrl.searchParams.get('workspace') ?? ''
        const path = request.nextUrl.searchParams.get('path') ?? ''
        if (!request.body || request.headers.get('content-type') !== 'application/pdf') throw new BusinessException('PDF を指定してください。')
        const length = request.headers.get('content-length')
        await uploadPdf(request, workspace, path, request.body, length === null ? null : Number(length))
        return NextResponse.json({ name: basename(path) })
    })
}
