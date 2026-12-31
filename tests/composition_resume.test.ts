import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AuthenticationException } from '@/lib/common/exception/authentication_exception'
import { SystemException } from '@/lib/common/exception/system_exception'
import { NetworkDisconnectionException } from '@/lib/common/exception/network_disconnection_exception'
import { isBindingEvidence } from '@/lib/common/report/binding_request'
import { CanvasBackend } from 'tsreport-core'
import { analyzeComposition, CompositionAnalysis, PdfReadError, UnderlayPdf, underlayCancelled } from '@/app/[lang]/editor/composition_client'
import type { PdfImportWorkerRequest } from '@/app/[lang]/editor/pdf_import_worker_messages'
import { fetchProxy } from '@/lib/client/utils/fetch_proxy'

vi.mock('@/lib/client/utils/fetch_proxy', async importOriginal => ({
    ...await importOriginal<typeof import('@/lib/client/utils/fetch_proxy')>(), fetchProxy: vi.fn(),
}))

const proposal = {
    layout: { rows: 1, columns: 1, order: 'row', left: 0, top: 0, pitchX: 100, pitchY: 100, slots: 'P', fields: [] },
    usage: { input_tokens: 12, output_tokens: 3 },
}

beforeEach(() => {
    vi.stubGlobal('Worker', class {
        onmessage!: (event: { data: object }) => void
        postMessage(request: PdfImportWorkerRequest) {
            const page = { elements: [], styles: [], images: {}, width: 100, height: 100 }
            this.onmessage({ data: request.type === 'open'
                ? { id: request.id, type: 'opened', pageCount: 2 }
                : { id: request.id, type: 'page', pageIndex: request.pageIndex, page } })
        }
        terminate() {}
    })
    vi.stubGlobal('document', {
        createElement: () => ({
            toDataURL: () => 'data:image/png;base64,',
            getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray([255, 255, 255, 255]) }) }),
        }),
    })
    vi.spyOn(CanvasBackend, 'renderPage').mockResolvedValue(undefined)
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.mocked(fetchProxy).mockReset()
})

function start(session: CompositionAnalysis, controller = new AbortController()) {
    return analyzeComposition(session, new Map(), 'body', () => {}, controller.signal)
}

it('resumes a failed correction at the original tier without resending accepted pages', async () => {
    const session = new CompositionAnalysis(new File([], 'source.pdf'), 'fast')
    const api = vi.mocked(fetchProxy)
    api.mockResolvedValueOnce(Response.json(proposal))
        .mockResolvedValueOnce(Response.json({ issue: 'Invalid grid', usage: proposal.usage }))
        .mockRejectedValueOnce(new Error('Interrupted'))
        .mockResolvedValueOnce(Response.json(proposal))
    await expect(start(session)).rejects.toThrow('Interrupted')
    expect(session.proposals).toHaveLength(1)
    const result = await start(session)
    expect(api).toHaveBeenCalledTimes(4)
    expect(api.mock.calls[3][1]!.body).toBe(api.mock.calls[2][1]!.body)
    expect(result.audit.map(a => [a.attempts, a.inputTokens])).toEqual([[1, 12], [2, 24]])
    expect(result.assets).toHaveLength(2)
})

it('retains accepted pages on cancellation and does not share them with a different run', async () => {
    const file = new File([], 'source.pdf')
    const session = new CompositionAnalysis(file, 'strict', 'shared')
    const controller = new AbortController()
    const api = vi.mocked(fetchProxy)
    api.mockImplementationOnce(async () => {
        controller.abort()
        return Response.json(proposal)
    }).mockResolvedValueOnce(Response.json(proposal))
    await expect(start(session, controller)).rejects.toMatchObject({ name: 'AbortError' })
    expect(session.proposals).toHaveLength(1)
    expect(session.policy).toBe('shared')
    expect(new CompositionAnalysis(file, 'strict').policy).toBe('faithful')
    expect(new CompositionAnalysis(file, 'strict').proposals).toHaveLength(0)
    expect((await start(session)).audit).toHaveLength(2)
    expect(api).toHaveBeenCalledTimes(2)
})

it('resumes verification after a committed sheet without repeating inference or appending twice', async () => {
    const session = new CompositionAnalysis(new File([], 'source.pdf'), 'fast')
    const controller = new AbortController()
    const api = vi.mocked(fetchProxy)
    api.mockResolvedValueOnce(Response.json(proposal)).mockResolvedValueOnce(Response.json(proposal))
    await expect(analyzeComposition(session, new Map(), 'body', progress => {
        if (progress.stage === 'reading' && progress.page === 2 && session.audit.length === 1) controller.abort()
    }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(session.assets).toHaveLength(1)
    const first = session.assets[0]
    const result = await start(session)
    expect(result.assets[0]).toBe(first)
    expect(result.assets).toHaveLength(2)
    expect(result.audit.map(page => page.page)).toEqual([1, 2])
    expect(api).toHaveBeenCalledTimes(2)
})

it('reports a rejected third proposal without accepting a partial result', async () => {
    const session = new CompositionAnalysis(new File([], 'source.pdf'), 'fast')
    const api = vi.mocked(fetchProxy)
    api.mockImplementation(async () => Response.json({ issue: 'Invalid grid', usage: proposal.usage }))
    await expect(start(session)).rejects.toThrow('Page 1: Invalid grid')
    expect(session.exhausted).toBe(true)
    expect(session.assets).toHaveLength(0)
    expect(api).toHaveBeenCalledTimes(3)
})

it('keeps invalid AI rows in the correction request without accepting them as a grid', async () => {
    const session = new CompositionAnalysis(new File([], 'source.pdf'), 'fast')
    const { slots, ...geometry } = proposal.layout
    const invalid = { ...geometry, slotRows: [slots, slots] }
    const api = vi.mocked(fetchProxy)
    api.mockResolvedValueOnce(Response.json({ proposal: invalid, issue: 'Row count', usage: proposal.usage }))
        .mockResolvedValueOnce(Response.json(proposal))
        .mockResolvedValueOnce(Response.json(proposal))
    const result = await start(session)
    expect(JSON.parse(api.mock.calls[1][1]!.body as string).evidence.correction).toEqual({ layout: invalid, issue: 'Row count' })
    expect(result.audit.map(a => a.attempts)).toEqual([2, 1])
    expect(result.audit[0].analysis).not.toHaveProperty('slotRows')
})

it('reports PDF reader failures by type regardless of the diagnostic text', async () => {
    const stop = vi.fn()
    vi.stubGlobal('Worker', class {
        onerror!: (event: ErrorEvent) => void
        postMessage() {
            this.onerror({ message: 'Cannot open encrypted document', preventDefault: vi.fn() } as unknown as ErrorEvent)
        }
        terminate = stop
    })
    const pdf = new UnderlayPdf(new Map(), true)
    try {
        await expect(pdf.open(new File([], 'locked.pdf'))).rejects.toBeInstanceOf(PdfReadError)
    } finally {
        pdf.close()
    }
    expect(stop).toHaveBeenCalledOnce()
})

it('reads just the requested underlay page locally and cancels pending work on close', async () => {
    const requests: PdfImportWorkerRequest[] = []
    vi.stubGlobal('Worker', class {
        onmessage!: (event: { data: object }) => void
        postMessage(request: PdfImportWorkerRequest) {
            requests.push(request)
            if (request.type === 'open') this.onmessage({ data: { id: 0, type: 'opened', pageCount: 37 } })
        }
        terminate() {}
    })
    const urls = new Map([['Sample-Regular', '/api/fonts/sample.ttf?v=1']])
    const pdf = new UnderlayPdf(urls, true)
    expect(await pdf.open(new File([], 'draft.pdf'))).toBe(37)
    const pending = pdf.page(19, new Map())
    pdf.close()
    await expect(pending).rejects.toBe(underlayCancelled)
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ type: 'importPage', outlineText: true, pageIndex: 18, urls })
    expect(fetchProxy).not.toHaveBeenCalled()
})

it.each([
    [{ type: 'fontIssue', baseFont: 'Sample-Regular', ambiguous: false }, /Sample-Regular.*フォント管理/],
    [{ type: 'fontIssue', baseFont: 'Sample-Bold', ambiguous: true }, /Sample-Bold.*複数/],
    [{ type: 'missingGlyph', baseFont: 'Sample-Light', cid: 65 }, /Sample-Light.*65.*字形/],
    [{ type: 'fontRequestError', status: 0 }, NetworkDisconnectionException],
    [{ type: 'fontRequestError', status: 401 }, AuthenticationException],
    [{ type: 'fontRequestError', status: 500 }, SystemException],
] as const)('preserves the underlay failure category for %o', async (result, expected) => {
    vi.stubGlobal('Worker', class {
        onmessage!: (event: { data: object }) => void
        postMessage(request: PdfImportWorkerRequest) {
            this.onmessage({ data: { id: request.id, ...result } })
        }
        terminate() {}
    })
    const pdf = new UnderlayPdf(new Map(), true)
    try {
        await expect(pdf.page(1, new Map())).rejects.toThrow(expected)
    } finally {
        pdf.close()
    }
})

it('validates only the declared cell IDs, source marks and correction structure', () => {
    const entry = { cell: 3, marks: [[0, -4, 50, 15, 12, '1'], [1, 8, 12, 23, 0, null]] }
    const cells = [entry]
    const correction = { issue: 'Unknown element', bindings: [{ cell: 3, role: 'price', ids: [2] }] }
    expect(isBindingEvidence({ cells })).toBe(true)
    expect(isBindingEvidence({ cells, correction })).toBe(true)
    expect(isBindingEvidence({ cells, correction: { ...correction, bindings: [{ cell: 3, role: 'code', ids: [[0, 2], 3] }] } })).toBe(true)
    expect(isBindingEvidence({ cells, correction: { ...correction, bindings: [{ cell: 3, role: 'code', ids: [[[0, 2]]] }] } })).toBe(false)
    for (const invalid of [
        { cells: [] }, { cells: [entry, entry] }, { cells, extra: true }, { cells, correction: { issue: 'x' } },
        { cells: [{ cell: -1, marks: entry.marks }] }, { cells: [{ cell: 0, marks: [entry.marks[1]] }] },
        { cells: [{ cell: 0, marks: [[0, 0, 0, -2, 2, null]] }] }, { cells: [{ cell: 1, marks: [[0, 0, 0, 0, 0, 1]] }] },
        { cells: Array.from({ length: 65 }, (_, cell) => ({ cell, marks: entry.marks })) },
        { cells, correction: { ...correction, bindings: [{ cell: 3, role: 'code', ids: ['0'] }] } },
    ]) expect(isBindingEvidence(invalid)).toBe(false)
})

it('binds explicit visible IDs after verification and resumes an interrupted correction without repeating accepted batches', async () => {
    vi.stubGlobal('Worker', class {
        onmessage!: (event: { data: object }) => void
        postMessage(request: PdfImportWorkerRequest) {
            const elements = Array.from({ length: 65 }, (_, i) => ({
                type: 'staticText', x: i * 10, y: 0, width: 9, height: 8, text: String(i + 1),
            }))
            const page = { elements, styles: [], images: {}, width: 650, height: 10 }
            this.onmessage({ data: request.type === 'open'
                ? { id: request.id, type: 'opened', pageCount: 1 }
                : { id: request.id, type: 'page', pageIndex: request.pageIndex, page } })
        }
        terminate() {}
    })
    const session = new CompositionAnalysis(new File([], 'source.pdf'), 'strict')
    const { usage } = proposal
    const api = vi.mocked(fetchProxy)
    const first = { cell: 0, role: 'code', ids: [0] }
    const last = { cell: 64, role: 'pageReference', ids: [0] }
    api.mockResolvedValueOnce(Response.json({
        layout: { ...proposal.layout, columns: 65, slots: 'P'.repeat(65), pitchX: 10, pitchY: 10,
            fields: [{ name: 'price', kind: 'text', x: .5, y: .5 }] }, usage,
    }))
        .mockResolvedValueOnce(Response.json({ bindings: [first], usage }))
        .mockResolvedValueOnce(Response.json({ bindings: [first], usage }))
        .mockRejectedValueOnce(new Error('Interrupted'))
        .mockResolvedValueOnce(Response.json({ bindings: [last], usage }))
    await expect(start(session)).rejects.toThrow('Interrupted')
    expect(session.assets).toHaveLength(0)
    expect(session.accepted).toHaveLength(1)
    const result = await start(session)
    expect(api).toHaveBeenCalledTimes(5)
    expect(api.mock.calls[3][1]!.body).toBe(api.mock.calls[4][1]!.body)
    expect(JSON.parse(api.mock.calls[4][1]!.body as string).evidence.correction.issue).toContain('Unknown cell')
    expect(result.data.sections[0].records[0].values).toEqual({ code: '1' })
    expect(result.data.sections[0].records[1].values).toEqual({ text: '2' })
    expect(result.data.sections[0].records[64].values).toEqual({ pageReference: '65' })
    expect(result.audit[0]).toMatchObject({ attempts: 1, bindingAttempts: 3, inputTokens: 48, outputTokens: 12 })
    expect(session.accepted).toHaveLength(0)
})
