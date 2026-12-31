import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'

export type Inference = {
    directory: string
    apiKey: string
    model: string
    effort: 'low' | 'medium'
    prompt: string
    image?: string
    outputSchema: object
    signal: AbortSignal
}

export class OrganizationRestricted extends Error {}

export async function infer(input: Inference) {
    const { directory, model, effort, signal } = input
    signal.throwIfAborted()
    const child = spawn('/opt/agent/codex', [
        'app-server', '--listen', 'stdio://', '--forced-login-method', 'api',
        '-c', 'cli_auth_credentials_store="ephemeral"', '-c', 'web_search="disabled"',
        '-c', 'features.shell_tool=false', '-c', 'shell_environment_policy.inherit="none"',
    ], {
        cwd: directory, stdio: ['pipe', 'pipe', 'ignore'],
        env: { CODEX_CA_CERTIFICATE: '/opt/agent/roots.pem', HOME: directory, CODEX_HOME: directory, PATH: process.env.PATH },
    })
    await once(child, 'spawn')
    const closed = once(child, 'close')
    const lines = createInterface({ input: child.stdout })
    function stop() {
        if (!child.killed) child.kill('SIGKILL')
    }
    child.stdin.once('error', error => child.stdout.destroy(error))
    function send(id: number | undefined, method: string, params?: object) {
        child.stdin.write(JSON.stringify({ id, method, params }) + '\n')
    }
    let answer: string | undefined
    let usage: { input_tokens: number; output_tokens: number; cached_input_tokens: number } | undefined
    signal.addEventListener('abort', stop, { once: true })
    try {
        signal.throwIfAborted()
        send(1, 'initialize', { clientInfo: { name: 'composition', title: 'Composition', version: '1.0.0' } })
        for await (const line of lines) {
            const { id, result, method, params, error } = JSON.parse(line)
            if (error) throw new Error('App Server request failed at step ' + id)
            if (id === 1) {
                send(undefined, 'initialized')
                send(2, 'account/login/start', { type: 'apiKey', apiKey: input.apiKey })
            } else if (id === 2) {
                if (result.type !== 'apiKey') throw new Error('Expected API key authentication')
                send(3, 'thread/start', { model, cwd: directory, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never' })
            } else if (id === 3) {
                send(4, 'turn/start', {
                    threadId: result.thread.id, effort, outputSchema: input.outputSchema,
                    input: [
                        { type: 'text', text: input.prompt, text_elements: [] },
                        ...(input.image ? [{ type: 'localImage', path: input.image }] : []),
                    ],
                })
            } else if (method === 'item/completed' && params.item.type === 'agentMessage') {
                answer = params.item.text
            } else if (method === 'thread/tokenUsage/updated') {
                const total = params.tokenUsage.total
                usage = { input_tokens: total.inputTokens, output_tokens: total.outputTokens, cached_input_tokens: total.cachedInputTokens }
            } else if (method === 'error' || method === 'turn/completed') {
                const failure = method === 'error' ? params.error : params.turn.error
                if (JSON.stringify(failure ?? null).includes('cannot be used for Codex usage')) throw new OrganizationRestricted()
                if (method === 'error' && params.willRetry) continue
                if (failure || params.turn?.status !== 'completed') throw new Error('App Server turn failed')
                if (!answer || !usage) throw new Error('Incomplete App Server result')
                return { layout: JSON.parse(answer), usage }
            }
        }
        signal.throwIfAborted()
        throw new Error('App Server closed before turn completion')
    } finally {
        signal.removeEventListener('abort', stop)
        stop()
        await closed
    }
}
