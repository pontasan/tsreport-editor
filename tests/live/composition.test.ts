import { expect, it } from 'vitest'
import { LIVE_EDITOR_BASE as base } from './live_environment'

async function headers(userId: string) {
    const token = crypto.randomUUID()
    const auth = { 'Content-Type': 'application/json', cookie: 'csrf_token=' + token, 'X-TemplateV3-Csrf-Token': token }
    const result = await fetch(base + '/api/auth/login', {
        method: 'POST', headers: auth, body: JSON.stringify({ userId, pass: 'pass' }),
    })
    expect(result.status).toBe(200)
    const session = /token=([^;]+)/.exec(result.headers.get('set-cookie')!)![1]
    return { ...auth, cookie: auth.cookie + '; token=' + session }
}

it('exposes only credential status and revision to administrators', async () => {
    const url = base + '/api/composition'
    expect((await fetch(url)).status).toBe(401)
    const response = await fetch(url, { headers: await headers('admin') })
    expect(response.status).toBe(200)
    expect(Object.keys(await response.json()).sort()).toEqual(['configured', 'version'])
    const administrator = await headers('admin')
    const invalid = await fetch(url, { method: 'PATCH', headers: administrator, body: JSON.stringify({ apiKey: 'invalid key' }) })
    expect(invalid.status).toBe(400)
    const user = await headers('test')
    const status = await fetch(url, { headers: user })
    expect(status.status).toBe(200)
    expect(status.headers.get('cache-control')).toContain('no-store')
    expect(await status.json()).toEqual({ configured: expect.any(Boolean) })
    expect((await fetch(url, { method: 'PATCH', headers: user, body: '{}' })).status).toBe(403)
})

it('creates layouts exclusively and rejects stale revisions without changing the saved file', async () => {
    const owner = await headers('test')
    const { user } = await (await fetch(base + '/api/users/me', { headers: owner })).json()
    const url = base + '/api/workspace/' + user.workspaceKey + '/files'
    const name = crypto.randomUUID() + '.layout'
    const auth = { ...owner, 'Content-Type': 'application/octet-stream' }
    const endpoint = base + '/api/layout-upload?' + new URLSearchParams({ workspace: user.workspaceKey, path: name })
    async function save(value: string, revision?: string) {
        const headers = revision ? { ...auth, 'X-Layout-Revision': revision } : auth
        return fetch(endpoint, { method: 'POST', headers, body: value })
    }
    expect((await fetch(endpoint, { method: 'POST', body: 'blocked' })).status).toBe(403)
    const created = await save('first')
    expect(created.status).toBe(200)
    const path = url + '/' + name
    try {
        const { revision } = await created.json()
        const duplicate = await save('duplicate')
        expect(duplicate.status).toBe(409)
        expect(duplicate.headers.get('X-Conflict-Reason')).toBe('file-exists')
        const first = await fetch(path, { headers: auth })
        expect(first.headers.get('X-Layout-Revision')).toBe(revision)
        expect(await first.text()).toBe('first')
        const download = await fetch(base + '/api/workspace/' + user.workspaceKey + '/download?path=' + name, { headers: owner })
        expect(download.status).toBe(200)
        expect(download.headers.get('content-disposition')).toContain(name)
        expect(download.headers.get('content-type')).toBe('application/octet-stream')
        const bytes = await download.arrayBuffer()
        expect(bytes.byteLength).toBe(5)
        expect(new TextDecoder().decode(bytes)).toBe('first')
        const writes = await Promise.all([save('second', revision), save('third', revision)])
        expect(writes.map(r => r.status).sort()).toEqual([200, 409])
        const latest = await fetch(path, { headers: auth })
        expect(latest.headers.get('X-Layout-Revision')).not.toBe(revision)
        expect(await latest.text()).toBe(writes[0].ok ? 'second' : 'third')
    } finally {
        expect((await fetch(path, { method: 'DELETE', headers: auth })).ok).toBe(true)
    }
})

it('creates JSON once under concurrent requests without overwriting the winner', async () => {
    const owner = await headers('test')
    const { user } = await (await fetch(base + '/api/users/me', { headers: owner })).json()
    const url = base + '/api/workspace/' + user.workspaceKey + '/files'
    const name = crypto.randomUUID() + '.json'
    const auth = { cookie: owner.cookie, 'X-TemplateV3-Csrf-Token': owner['X-TemplateV3-Csrf-Token'] }
    async function create(id: number) {
        const body = new FormData()
        body.append('file', new Blob([JSON.stringify([{ id }])]), name)
        body.append('create', 'true')
        return fetch(url, { method: 'POST', headers: auth, body })
    }
    const writes = await Promise.all([create(1), create(2)])
    const path = url + '/' + name
    try {
        expect(writes.map(r => r.status).sort()).toEqual([200, 409])
        expect(writes.find(r => r.status === 409)!.headers.get('X-Conflict-Reason')).toBe('file-exists')
        expect(await (await fetch(path, { headers: auth })).json()).toEqual([{ id: writes[0].ok ? 1 : 2 }])
    } finally {
        expect((await fetch(path, { method: 'DELETE', headers: auth })).ok).toBe(true)
    }
})
