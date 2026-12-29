import type { NextRequest } from 'next/server'

export function hasValidCsrfToken(request: NextRequest): boolean {
    const token = request.cookies.get('csrf_token')?.value
    return !!token && token === request.headers.get('X-TemplateV3-Csrf-Token')
}
