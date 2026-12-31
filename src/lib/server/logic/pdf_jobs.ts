import { randomUUID, createHash } from 'node:crypto'
import { link, mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Worker } from 'node:worker_threads'
import type { ClientBase } from 'pg'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { ConsistencyException, FileAlreadyExistsException } from '@/lib/common/exception/consistency_exception'
import { workspacesDir } from './workspace_paths'

// Session locks cover all web processes connected to the same database.
// A slot includes both the input/transport buffers and the conversion worker.
const SLOT_NAMESPACE = 0x50444649
const PATH_NAMESPACE = 0x50444650
const MiB = 1024 * 1024
export const PDF_UPLOAD_LIMIT = 2048 * MiB
const SLOT_DISK = 4096 * MiB
const SLOT_MEMORY = 1536 * MiB

export type PdfJob = {
    id: string
    directory: string
    signal?: AbortSignal
    diskLimit: number
    publish(staged: string, target: string, revision: string | null, authorize: () => Promise<void>, create?: boolean): Promise<void>
}

export type PdfWork = {
    file: string
    fontDir: string
    page: number
    allPages: boolean
    assetPrefix: string
    bandRegions?: unknown
}

export type PdfReply = {
    id: string
    page: number
    pageCount: number
    images: string[]
    result: Record<string, unknown>
}

export type PdfRunner = <T>(run: (job: PdfJob) => Promise<T>) => Promise<T>

function budget(name: string, defaultMiB: number): number {
    const n = process.env[name] === undefined ? defaultMiB : Number(process.env[name])
    if (!Number.isSafeInteger(n) || n <= 0) throw new Error('Invalid PDF resource budget: ' + name)
    return n * MiB
}

type PdfSession = <T>(work: (client: ClientBase) => Promise<T>) => Promise<T>

export async function withPdfSlot<T>(session: PdfSession, signal: AbortSignal | undefined, run: (job: PdfJob, client: ClientBase) => Promise<T>): Promise<T> {
    const slots = Math.min(
        Math.floor(budget('PDF_JOB_MEMORY_MIB', 3072) / SLOT_MEMORY),
        Math.floor(budget('PDF_JOB_DISK_MIB', 8192) / SLOT_DISK),
    )
    if (slots < 1) throw new BusinessException('PDF処理のメモリまたは一時領域の割り当てが不足しています。')
    for (;;) {
        signal?.throwIfAborted()
        const result = await session(async function (client) {
            signal?.throwIfAborted()
            for (let slot = 0; slot < slots; slot++) {
                const lock = await client.query('SELECT pg_try_advisory_lock($1, $2) AS acquired', [SLOT_NAMESPACE, slot])
                if (!lock.rows[0].acquired) continue
                try {
                    // Only the current owner may reclaim an abandoned execution in this slot.
                    const root = join(workspacesDir(), '.pdf-jobs', String(slot))
                    await mkdir(root, { recursive: true, mode: 0o700 })
                    for (const old of await readdir(root)) {
                        if (/^[0-9a-f-]{36}$/.test(old)) await rm(join(root, old), { recursive: true })
                    }
                    const id = randomUUID()
                    const directory = join(root, id)
                    await mkdir(directory, { mode: 0o700 })
                    try {
                        signal?.throwIfAborted()
                        const value = await run({
                            directory, id, signal, diskLimit: SLOT_DISK,
                            publish(staged, target, revision, authorize, create) {
                                return publishPdfUpload(client, staged, target, revision, authorize, signal, create)
                            },
                        }, client)
                        return { value }
                    } finally {
                        await rm(directory, { recursive: true, force: true })
                    }
                } finally {
                    await client.query('SELECT pg_advisory_unlock($1, $2)', [SLOT_NAMESPACE, slot])
                }
            }
            return null
        })
        if (result !== null) return result.value
        await delay(100, undefined, { signal })
    }
}

export async function fileRevision(path: string, preserveOnRename = false): Promise<string | null> {
    let info
    try {
        info = await stat(path, { bigint: true })
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
    }
    const values = [info.dev, info.ino, info.size, info.mtimeNs]
    if (!preserveOnRename) values.push(info.ctimeNs)
    return createHash('sha256').update(values.join(':')).digest('hex')
}

export async function receivePdf(job: PdfJob, body: ReadableStream<Uint8Array>, size: number | null): Promise<string> {
    if (size !== null && (!Number.isSafeInteger(size) || size <= 0 || size > PDF_UPLOAD_LIMIT)) {
        throw new BusinessException('PDF のサイズが不正です。')
    }
    const path = join(job.directory, 'original')
    const file = await open(path, 'wx')
    const reader = body.getReader()
    let received = 0
    try {
        for (;;) {
            job.signal?.throwIfAborted()
            const chunk = await reader.read()
            if (chunk.done) break
            received += chunk.value.byteLength
            if (received > PDF_UPLOAD_LIMIT || received > job.diskLimit) throw new BusinessException('PDF が容量上限を超えています。')
            await file.writeFile(chunk.value)
        }
        if (!received || (size !== null && received !== size)) throw new BusinessException('PDF の受信サイズが一致しません。')
        return path
    } finally {
        reader.releaseLock()
        await file.close()
    }
}

// Serialize only the final compare and publish for a given destination.
export async function publishPdfUpload(client: ClientBase, staged: string, target: string, revision: string | null, authorize: () => Promise<void>, signal?: AbortSignal, create = false): Promise<void> {
    const key = createHash('sha256').update(target).digest().readInt32BE()
    await client.query('SELECT pg_advisory_lock($1, $2)', [PATH_NAMESPACE, key])
    try {
        await authorize()
        const current = await fileRevision(target)
        if (create && current !== null) throw new FileAlreadyExistsException()
        if (current !== revision) throw new ConsistencyException()
        signal?.throwIfAborted()
        if (revision === null) {
            try {
                await link(staged, target)
            } catch (error) {
                const code = (error as NodeJS.ErrnoException).code
                if (code === 'EEXIST' && create) throw new FileAlreadyExistsException()
                if (code === 'EEXIST' || code === 'ENOENT' || code === 'ENOTDIR') throw new ConsistencyException()
                throw error
            }
        } else {
            await rename(staged, target)
        }
    } finally {
        await client.query('SELECT pg_advisory_unlock($1, $2)', [PATH_NAMESPACE, key])
    }
}

export async function convertPdf(job: PdfJob, work: PdfWork): Promise<PdfReply> {
    job.signal?.throwIfAborted()
    const worker = new Worker(join(process.cwd(), 'build', 'pdf-import.cjs'), {
        workerData: { ...work, id: job.id, diskLimit: job.diskLimit, directory: job.directory, memoryLimit: SLOT_MEMORY },
        resourceLimits: { maxOldGenerationSizeMb: 512 },
    })
    function abort() { void worker.terminate() }
    job.signal?.addEventListener('abort', abort, { once: true })
    try {
        return await new Promise<PdfReply>(function (resolve, reject) {
            let reply: PdfReply | undefined
            worker.once('error', reject)
            worker.once('message', function (value: PdfReply) { reply = value })
            worker.once('exit', function (code) {
                if (job.signal?.aborted) reject(job.signal.reason)
                else if (code !== 0 || !reply || reply.id !== job.id || reply.page !== work.page) {
                    reject(new Error('PDF import worker stopped without a matching result'))
                } else resolve(reply)
            })
        })
    } finally {
        job.signal?.removeEventListener('abort', abort)
        await worker.terminate()
    }
}
