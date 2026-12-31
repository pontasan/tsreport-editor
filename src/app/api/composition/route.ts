import { normalizeDesignReference } from '@/lib/server/logic/design_reference'
import { isBindingEvidence } from '@/lib/common/report/binding_request'
import { isDesignRequest } from '@/lib/common/report/design_request'
import { request as send } from 'node:http'
import { text } from 'node:stream/consumers'
import { SystemPropertyDao } from '@/lib/server/dao/SystemProperty'
import { SystemProperty } from '@/lib/server/entity/SystemProperty'
import { ConsistencyException } from '@/lib/common/exception/consistency_exception'
import { NextRequest, NextResponse } from 'next/server'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { ForbiddenException } from '@/lib/common/exception/forbidden_exception'
import { AuthLogic } from '@/lib/server/logic/auth/auth_logic'
import { NextUtils } from '@/lib/server/utils/next_utils'
import { DbUtils } from '@/lib/server/utils/db_utils'
import { ServerExceptionHandler } from '@/lib/server/exception/server_exception_handler'
import { hasValidCsrfToken } from '@/lib/server/utils/request_csrf'
import { compositionKey as key } from '@/lib/server/logic/composition_key'

export async function GET(request: NextRequest) {
    return ServerExceptionHandler.handleWithTx(async function (client) {
        const user = await AuthLogic.checkToken(client, NextUtils.getCookie(request.cookies, 'token'))
        const entry = await SystemPropertyDao.findByKey(client, key)
        const configured = Boolean(entry?.value)
        return NextResponse.json(user.adminFlag ? { configured, version: entry?.version ?? null } : { configured },
            { headers: { 'Cache-Control': 'private, no-store' } })
    })
}

export async function PATCH(request: NextRequest) {
    return ServerExceptionHandler.handleWithTx(async function (client) {
        if (!hasValidCsrfToken(request)) throw new ForbiddenException()
        const user = await AuthLogic.checkToken(client, NextUtils.getCookie(request.cookies, 'token'))
        AuthLogic.checkAdmin(user)
        const { apiKey, version } = JSON.parse(await NextUtils.readBodyText(request, 8192))
        if (apiKey !== null && (typeof apiKey !== 'string' || !/^[!-~]+$/.test(apiKey))) {
            throw new BusinessException('Invalid API key.')
        }
        const entry = await SystemPropertyDao.findByKey(client, key)
        if ((entry?.version ?? null) !== version) throw new ConsistencyException()
        if (entry) {
            entry.value = apiKey ?? ''
            entry.updateUser = user.id
            if (await SystemPropertyDao.update(client, entry) !== 1) throw new ConsistencyException()
        } else {
            if (!apiKey) throw new BusinessException('Missing API key.')
            const id = await SystemPropertyDao.getSequenceId(client)
            await SystemPropertyDao.insert(client, {
                ...SystemProperty.create(), id, key, value: apiKey, createUser: user.id, updateUser: user.id,
            })
        }
        return NextResponse.json({ configured: apiKey !== null, version: entry ? entry.version + 1 : 0 })
    })
}

export async function POST(request: NextRequest) {
    return ServerExceptionHandler.handle(async function () {
        if (!hasValidCsrfToken(request)) throw new ForbiddenException()
        const apiKey = await DbUtils.transaction(async function (client) {
            await AuthLogic.checkToken(client, NextUtils.getCookie(request.cookies, 'token'))
            return (await SystemPropertyDao.findByKey(client, key))?.value
        })
        if (!apiKey) throw new BusinessException('Composition API key is not configured.')
        if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
            throw new BusinessException('Expected JSON.')
        }
        const bodyText = await NextUtils.readBodyText(request, 8 * 1024 * 1024)
        const input = JSON.parse(bodyText)
        const { evidence, image, mode, difficult } = input
        const bindings = input.kind === 'bindings'
        const design = !bindings && input.kind !== undefined
        if (design) {
            if (!isDesignRequest(input)) throw new BusinessException('Invalid design request.')
            if (input.reference) input.reference = await normalizeDesignReference(input.reference)
        } else if (typeof image !== 'string' || !image.startsWith('iVBORw0KGgo') ||
            !['fast', 'strict'].includes(mode) || (bindings ? !isBindingEvidence(evidence) :
                !Array.isArray(evidence?.marks) || typeof difficult !== 'boolean')) {
            throw new BusinessException('Invalid composition evidence.')
        }
        const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
            const call = send({
                socketPath: '/run/composition/agent.sock', path: design ? '/design' : bindings ? '/bindings' : '/layout', method: 'POST',
                headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
                signal: request.signal,
            }, resolve)
            call.once('error', reject)
            call.end(JSON.stringify(design ? input : { evidence, image, mode, difficult }))
        })
        const body = await text(response)
        if (response.statusCode === 403) throw new BusinessException('This API organization cannot use Codex.')
        if (response.statusCode !== 200) throw new BusinessException('Composition agent failed (HTTP ' + response.statusCode + ').')
        return NextResponse.json(JSON.parse(body))
    })
}
