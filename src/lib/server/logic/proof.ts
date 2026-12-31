import { mkdir, readdir, readFile, rename, stat, writeFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import type { ClientBase } from 'pg'
import { WorkspaceAccessLogic, type WorkspaceAccess } from './workspace_access_logic'
import { WorkspacePaths } from './workspace_paths'
import { normalizeWorkspacePath } from '@/lib/common/utils/workspace_path'
import { addProofEvent, checkPage, requireProof, type Proof, type ProofAddress, type ProofPage, type ProofUpdate } from '@/lib/common/report/proof'
import { ConsistencyException } from '@/lib/common/exception/consistency_exception'

export async function withProofLock<T>(client: ClientBase, owner: string, exclusive: boolean, work: () => Promise<T>) {
    await client.query('BEGIN')
    try {
        await client.query(exclusive
            ? 'SELECT pg_advisory_xact_lock(hashtextextended($1, 1))'
            : 'SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 1))', [owner])
        const result = await work()
        await client.query('COMMIT')
        return result
    } catch (error) {
        await client.query('ROLLBACK')
        throw error
    }
}

function proofTree(owner: string, folder: string) {
    WorkspacePaths.resolveInside(owner, folder)
    const root = join(WorkspacePaths.proofsForWorkspace(owner), 'folders')
    return normalizeWorkspacePath(folder)!.split('/').reduce((dir, part) => part ? join(dir, 'folders', part) : dir, root)
}
function exists(path: string) {
    return statSync(path, { throwIfNoEntry: false }) !== undefined
}

export async function moveProofFolder(owner: string, previous: string, next?: string) {
    const source = proofTree(owner, previous)
    if (!exists(source)) return
    const destination = next === undefined
        ? join(WorkspacePaths.proofsForWorkspace(owner), 'removed', randomUUID()) : proofTree(owner, next)
    await mkdir(dirname(destination), { recursive: true })
    await rename(source, destination)
}

export async function proofFolder(access: WorkspaceAccess, address: ProofAddress, write: boolean) {
    const { workspace, folder, name } = address
    requireProof(folder === normalizeWorkspacePath(folder) && !!name.trim() && Buffer.byteLength(name) <= 150)
    WorkspaceAccessLogic.checkRead(access, workspace, folder)
    if (write) WorkspaceAccessLogic.checkWrite(access, workspace, folder)
    requireProof((await stat(WorkspacePaths.resolveInside(workspace, folder))).isDirectory())
    const root = join(proofTree(workspace, folder), address.scope === 'placement' ? 'placements' : 'proofs')
    return { root, path: join(root, Buffer.from(name).toString('base64url')),
        writable: WorkspaceAccessLogic.resolveAccess(access, workspace, folder).write }
}

export async function readProof(path: string): Promise<Proof> {
    if (!exists(join(path, 'history'))) return { versions: [], threads: [] }
    return JSON.parse(await readFile(join(path, 'history'), 'utf8'))
}

export async function listProofs(root: string) {
    if (!exists(root)) return []
    const names = []
    for (const entry of await readdir(root)) {
        if ((await readdir(join(root, entry))).includes('history')) names.push(Buffer.from(entry, 'base64url').toString())
    }
    return names
}

type Author = { id: number; displayName: string }
export type ProofCommand = { action: 'publish'; initial?: ProofUpdate; pages: ProofPage[]; previous: string | null; upload: string } |
    { action: 'post'; update: ProofUpdate } | { action: 'discard'; upload: string }

function uploadPath(path: string, user: Author, upload: string) {
    requireProof(typeof upload === 'string' && /^[0-9a-f-]{36}$/.test(upload))
    return join(path, 'upload-' + user.id + '-' + upload)
}

export async function stageProofPage(client: ClientBase, path: string, user: Author, upload: string, page: number, bytes: Buffer) {
    requireProof(Number.isSafeInteger(page) && page >= 0 && bytes.length <= 32 * 1024 * 1024 &&
        bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])))
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [path])
    const dir = uploadPath(path, user, upload)
    await mkdir(dir, { recursive: true })
    const temp = join(dir, randomUUID())
    await writeFile(temp, bytes)
    await rename(temp, join(dir, String(page)))
}

export async function updateProof(client: ClientBase, path: string, user: Author, command: ProofCommand, owner: boolean) {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [path])
    const proof = await readProof(path)
    const at = new Date().toISOString()
    if (command.action === 'post') {
        addProofEvent(proof, command.update, String(user.id), user.displayName, at, owner)
    } else if (command.action === 'publish') {
        requireProof(Array.isArray(command.pages) && command.pages.length > 0)
        if ((proof.versions.at(-1)?.id ?? null) !== command.previous) throw new ConsistencyException()
        const dir = uploadPath(path, user, command.upload)
        const files = new Set(await readdir(dir))
        requireProof(files.size === command.pages.length)
        for (let i = 0; i < command.pages.length; i++) {
            checkPage(command.pages[i]!)
            requireProof(files.has(String(i)))
        }
        const id = randomUUID()
        proof.versions.push({ id, author: user.displayName, at, pages: command.pages })
        if (command.initial !== undefined) {
            const initial = command.initial
            requireProof(initial && initial.mark && initial.thread === undefined)
            addProofEvent(proof, { ...initial, version: id, mark: { ...initial.mark, version: id } },
                String(user.id), user.displayName, at, owner)
        }
        await rename(dir, join(path, id))
    } else {
        requireProof(command.action === 'discard')
        await rm(uploadPath(path, user, command.upload), { recursive: true, force: true })
        return proof
    }
    const temp = join(path, randomUUID() + '.tmp')
    await writeFile(temp, JSON.stringify(proof), { flag: 'wx' })
    await rename(temp, join(path, 'history'))
    return proof
}

export async function readProofPage(path: string, version: string, page: number) {
    requireProof(/^[0-9a-f-]{36}$/.test(version) && Number.isSafeInteger(page) && page >= 0)
    const proof = await readProof(path)
    requireProof(proof.versions.some(v => v.id === version && page < v.pages.length))
    return readFile(join(path, version, String(page)))
}
