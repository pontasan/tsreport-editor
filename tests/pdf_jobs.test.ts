import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { ClientBase } from 'pg'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ConsistencyException } from '../src/lib/common/exception/consistency_exception'
import { convertPdf, fileRevision, receivePdf, publishPdfUpload, withPdfSlot, PDF_UPLOAD_LIMIT } from '../src/lib/server/logic/pdf_jobs'

let root: string
const locks = new Set<string>()
const client = {
    async query(sql: string, values: number[]) {
        const key = values.join('/')
        const acquired = !locks.has(key)
        if (sql.includes('unlock')) locks.delete(key)
        else locks.add(key)
        return { rows: [{ acquired }] }
    },
} as unknown as ClientBase

beforeEach(async function () {
    root = await mkdtemp(join(tmpdir(), 'pdf-jobs-'))
    vi.stubEnv('WORKSPACES_ROOT', root)
    vi.stubEnv('PDF_JOB_MEMORY_MIB', '3072')
    vi.stubEnv('PDF_JOB_DISK_MIB', '8192')
})
afterEach(async function () {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true })
    expect(locks.size).toBe(0)
})

test('parallel owners, abandoned directories, cancellation and immediate retry', async function () {
    const abandoned = join(root, '.pdf-jobs', '0', randomUUID())
    await mkdir(abandoned, { recursive: true })
    await withPdfSlot(client, undefined, async function (first) {
        expect(await fileRevision(abandoned)).toBeNull()
        const marker = join(first.directory, 'live')
        await writeFile(marker, 'first')
        await withPdfSlot(client, undefined, async function (second) {
            expect(second.id).not.toBe(first.id)
            const stop = new AbortController()
            const waiting = withPdfSlot(client, stop.signal, async function () { throw new Error('unexpected slot') })
            stop.abort()
            await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
        })
        await expect(withPdfSlot(client, undefined, async function () { throw new Error('failed') })).rejects.toThrow('failed')
        await withPdfSlot(client, undefined, async function (job) {
            expect(await readdir(job.directory)).toEqual([])
            expect(await readFile(marker, 'utf8')).toBe('first')
        })
    })
    for (const slot of ['0', '1']) expect(await readdir(join(root, '.pdf-jobs', slot))).toEqual([])
})

test('streams exact bytes and rejects stale versions and revoked access before publication', async function () {
    const target = join(root, 'original.pdf')
    const allow = async function () {}
    await withPdfSlot(client, undefined, async function (job) {
        const stream = new ReadableStream<Uint8Array>({
            start(c) {
                c.enqueue(Uint8Array.of(1, 2))
                c.enqueue(Uint8Array.of(3))
                c.close()
            },
        })
        const file = await receivePdf(job, stream, 3)
        expect(await fileRevision(target)).toBeNull()
        await publishPdfUpload(client, file, target, null, allow)
        await expect(publishPdfUpload(client, file, target, null, allow)).rejects.toBeInstanceOf(ConsistencyException)
    })
    const version = await fileRevision(target)
    expect(await readFile(target)).toEqual(Buffer.from([1, 2, 3]))
    await withPdfSlot(client, undefined, async function (job) {
        const file = await receivePdf(job, new Blob(['new']).stream(), null)
        await expect(publishPdfUpload(client, file, target, version, async () => { throw new Error('revoked') })).rejects.toThrow('revoked')
        await publishPdfUpload(client, file, target, version, allow)
        await expect(publishPdfUpload(client, file, target, version, allow)).rejects.toBeInstanceOf(ConsistencyException)
    })
    expect(await readFile(target, 'utf8')).toBe('new')
})

test('interrupted and oversized uploads release their slots and partial data', async function () {
    for (const size of [42, PDF_UPLOAD_LIMIT + 1]) {
        await expect(withPdfSlot(client, undefined, job => receivePdf(job, new Blob(['short']).stream(), size))).rejects.toThrow()
        expect(await readdir(join(root, '.pdf-jobs', '0'))).toEqual([])
    }
    vi.stubEnv('PDF_JOB_DISK_MIB', '4095')
    await expect(withPdfSlot(client, undefined, async function () {})).rejects.toThrow('PDF')
})

test('worker failure and termination leave no accessible or staged results', async function () {
    const file = join(root, 'invalid.pdf')
    await writeFile(file, 'invalid')
    const work = { file, fontDir: root, page: 0, allPages: true, assetPrefix: './assets/' }
    await expect(withPdfSlot(client, undefined, job => convertPdf(job, work))).rejects.toThrow(/PDF/)
    const stop = new AbortController()
    await expect(withPdfSlot(client, stop.signal, async function (job) {
        const pending = convertPdf(job, work)
        stop.abort()
        return pending
    })).rejects.toMatchObject({ name: 'AbortError' })
    expect(await readdir(join(root, '.pdf-jobs', '0'))).toEqual([])
    expect(await readFile(file, 'utf8')).toBe('invalid')
})
