import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { parentWorkspacePath, workspaceActivityRevealPath, type WorkspaceActivityEvent } from '../src/lib/common/workspace_activity_event'
import {
    fanoutWorkerControlRequest,
    readProcessIdentity,
    startWorkerControlServer,
    type WorkerControlHandle,
} from '../src/lib/server/logic/workspace_activity_logic'

function event(overrides: Partial<WorkspaceActivityEvent>): WorkspaceActivityEvent {
    return {
        workspace: 'workspace',
        path: 'promotion/quotation.report',
        previousPath: '',
        action: 'save',
        isDirectory: false,
        draftKind: '',
        content: '',
        account: 'admin',
        via: 'mcp',
        instance: '',
        at: '2026-07-19T00:00:00.000Z',
        ...overrides,
    }
}

describe('workspace activity paths', function () {
    test('returns the parent of root and nested files', function () {
        expect(parentWorkspacePath('quotation.report')).toBe('')
        expect(parentWorkspacePath('promotion/assets/logo.svg')).toBe('promotion/assets')
    })

    test('reveals the changed directory for file saves, deletes and renames', function () {
        expect(workspaceActivityRevealPath(event({ action: 'save' }))).toBe('promotion')
        expect(workspaceActivityRevealPath(event({ action: 'delete' }))).toBe('promotion')
        expect(workspaceActivityRevealPath(event({ action: 'rename', path: 'archive/quotation.report' }))).toBe('archive')
    })

    test('reveals a saved or renamed directory itself and the parent after deletion', function () {
        expect(workspaceActivityRevealPath(event({ path: 'promotion/assets', isDirectory: true }))).toBe('promotion/assets')
        expect(workspaceActivityRevealPath(event({ action: 'rename', path: 'archive/assets', isDirectory: true }))).toBe('archive/assets')
        expect(workspaceActivityRevealPath(event({ action: 'delete', path: 'promotion/assets', isDirectory: true }))).toBe('promotion')
    })
})

describe('workspace activity cluster worker fanout', function () {
    test('delivers published events and MCP sync requests to every live worker and prunes stale records', async function () {
        const registryDir = mkdtempSync(join(tmpdir(), 'tsreport-ws-fanout-'))
        const handles: WorkerControlHandle[] = []
        try {
            const receivedByWorker: WorkspaceActivityEvent[][] = [[], [], []]
            const mcpSyncedByWorker = [0, 0, 0]

            for (let i = 0; i < 3; i++) {
                const index = i
                const handle = await startWorkerControlServer(registryDir, 'worker-' + index, {
                    onPublish: function (payload) {
                        receivedByWorker[index].push(payload)
                    },
                    onSyncMcp: async function () {
                        mcpSyncedByWorker[index]++
                    },
                })
                handles.push(handle)
            }

            // Seed two stale records: a non-existent PID and a reused PID with mismatched identity.
            const deadPidFile = join(registryDir, 'dead-worker.json')
            writeFileSync(deadPidFile, JSON.stringify({ pid: 2147483646, identity: '2147483646:1', port: 65530 }), 'utf8')
            const reusedPidFile = join(registryDir, 'reused-pid.json')
            writeFileSync(reusedPidFile, JSON.stringify({ pid: process.pid, identity: 'stale-boot-identity', port: 65531 }), 'utf8')
            expect(readProcessIdentity(process.pid)).not.toBeNull()

            const largeDraftContent = JSON.stringify({ bands: [{ type: 'detail', text: 'X'.repeat(32768) }] })
            const draftPayload = event({
                action: 'draft',
                draftKind: 'report',
                content: largeDraftContent,
            })

            const deliveredPublish = await fanoutWorkerControlRequest(registryDir, '/publish', JSON.stringify(draftPayload))
            expect(deliveredPublish).toBe(3)
            expect(existsSync(deadPidFile)).toBe(false)
            expect(existsSync(reusedPidFile)).toBe(false)

            for (let i = 0; i < 3; i++) {
                expect(receivedByWorker[i]).toHaveLength(1)
                expect(receivedByWorker[i][0].action).toBe('draft')
                expect(receivedByWorker[i][0].content).toBe(largeDraftContent)
            }

            const deliveredSync = await fanoutWorkerControlRequest(registryDir, '/sync-mcp', '')
            expect(deliveredSync).toBe(3)
            expect(mcpSyncedByWorker).toEqual([1, 1, 1])
        } finally {
            for (let i = 0; i < handles.length; i++) {
                await handles[i].close()
            }
            rmSync(registryDir, { recursive: true, force: true })
        }
    })
})
