import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ClientBase } from 'pg'
import { NextRequest } from 'next/server'
import { GET as download } from '../src/app/api/workspace/[name]/download/route'
import { AuthLogic } from '../src/lib/server/logic/auth/auth_logic'
import { UserAccount } from '../src/lib/server/entity/user_account'
import { WorkspaceAccessLogic } from '../src/lib/server/logic/workspace_access_logic'
import { afterEach, expect, it, vi } from 'vitest'
import { createExportData, importTables } from '../src/lib/server/logic/editor_data_archive_logic'
import { SystemInitLogic } from '../src/lib/server/logic/system_init_logic'
import { UserAdminLogic } from '../src/lib/server/logic/user_admin_logic'
import { DbUtils } from '../src/lib/server/utils/db_utils'
import { proofsDir, WorkspacePaths } from '../src/lib/server/logic/workspace_paths'

vi.mock('@/lib/server/logic/font_resolver', () => ({
    fontDirForAccount: (id: number) => join(process.env.WORKSPACES_ROOT!, 'fonts', String(id)),
}))

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
})

it('excludes the local composition credential from database snapshots and restores only portable settings', async () => {
    const portable = { key: 'system.initialized', value: 'true' }
    const query = vi.fn(async (sql: { text: string; values: unknown[] }) => {
        if (sql.text.includes('information_schema.tables')) return { rows: [{ name: 'systemproperty' }] }
        if (sql.text.includes('jsonb_agg')) {
            expect(sql.text).toContain('WHERE key <> $1')
            expect(sql.values).toEqual(['composition.openaiApiKey'])
            return { rows: [{ rows: [portable] }] }
        }
        return { rows: [] }
    })
    const client = { query } as unknown as ClientBase
    const exported = await createExportData(client)
    expect(exported.tables[0].rows).toEqual([portable])
    exported.tables[0].rows.push({ key: 'composition.openaiApiKey', value: 'obsolete' })
    await importTables(client, exported)
    const insert = query.mock.calls.find(([sql]) => sql.text.startsWith('INSERT INTO'))!
    expect(insert[0].values).toEqual([JSON.stringify([portable])])
})

it('purges the deleted account’s proofs and keeps other accounts intact', async () => {
    const root = await mkdtemp(join(tmpdir(), 'account-proof-'))
    try {
        vi.stubEnv('WORKSPACES_ROOT', join(root, 'workspaces'))
        const workspaceKey = randomUUID()
        const other = randomUUID()
        for (const key of [workspaceKey, other]) {
            await mkdir(WorkspacePaths.proofsForWorkspace(key), { recursive: true })
            await WorkspacePaths.ensureWorkspaceDir(key)
        }
        await UserAdminLogic.removeAccountFiles({ workspaceKey, accountId: 1, pdfPaths: [] })
        expect(existsSync(WorkspacePaths.proofsForWorkspace(workspaceKey))).toBe(false)
        expect(existsSync(WorkspacePaths.proofsForWorkspace(other))).toBe(true)
    } finally {
        await rm(root, { recursive: true, force: true })
    }
})

it('restores the workspace, proofs and output together if reseeding fails', async () => {
    const root = await mkdtemp(join(tmpdir(), 'reset-proof-'))
    const context = { workspacesRoot: join(root, 'workspaces'), outputRoot: join(root, 'output'), seedRoot: join(root, 'seed') }
    const dirs = [context.workspacesRoot, proofsDir(context.workspacesRoot), context.outputRoot]
    try {
        for (const dir of dirs) {
            await mkdir(dir)
            await writeFile(join(dir, 'saved'), dir)
        }
        const query = vi.fn(async (sql: string | { text: string }) => {
            if (typeof sql !== 'string' && sql.text.includes('UserAccount')) {
                for (const dir of dirs) expect(existsSync(join(dir, 'saved'))).toBe(false)
                throw new Error('seed failed')
            }
            return { rows: [] }
        })
        vi.spyOn(DbUtils, 'transaction').mockImplementation(work => work({ query } as never))
        await expect(SystemInitLogic.factoryReset(context)).rejects.toThrow('seed failed')
        expect(query).toHaveBeenLastCalledWith('ROLLBACK')
        for (const dir of dirs) expect(await readFile(join(dir, 'saved'), 'utf8')).toBe(dir)
    } finally {
        await rm(root, { recursive: true, force: true })
    }
})

it('sets the exact attachment length before the HTTP server applies transfer framing', async () => {
    const root = await mkdtemp(join(tmpdir(), 'download-layout-'))
    const name = randomUUID()
    try {
        vi.stubEnv('WORKSPACES_ROOT', root)
        await WorkspacePaths.ensureWorkspaceDir(name)
        const file = join(root, name, 'sample.layout')
        await writeFile(file, 'first')
        vi.spyOn(DbUtils, 'transaction').mockImplementation(work => work({} as never))
        vi.spyOn(AuthLogic, 'checkToken').mockResolvedValue({ ...UserAccount.create(), workspaceKey: name })
        vi.spyOn(WorkspaceAccessLogic, 'loadAccess').mockResolvedValue({ ownWorkspaceKey: name, shares: [] })
        const request = new NextRequest('http://localhost/api/workspace/' + name + '/download?path=sample.layout')
        const response = await download(request, { params: Promise.resolve({ name }) })
        expect(response.headers.get('content-length')).toBe('5')
        expect(await response.text()).toBe('first')
    } finally {
        await rm(root, { recursive: true, force: true })
    }
})
