import {
    bindCompositionCells, compositionBindingIssue, compositionCells, type PageExtraction, type CompositionBinding, type CompositionCell,
    CanvasBackend, compositionEvidence, emptyCompositionSlots, measureRuledTable, compositionMarks, compositionPart, createReportBook, extractCompositionPage, matchPageSection, paginateComposition, reconcilePageAnalyses, type PageEvidence, type FontMap,
    type Font, type ImportedPage, type PageAnalysis, type ReportBookPart,
} from 'tsreport-core'
import { bindingBatches, imageEvidence } from './composition_batches'
import { fetchProxy, throwHttpError } from '@/lib/client/utils/fetch_proxy'
import { NetworkDisconnectionException } from '@/lib/common/exception/network_disconnection_exception'
import {
    assembleComposition, comparePixels, packAssets, proposalIssue,
    type CompositionPolicy, type CompositionMode, type CompositionProgress, type CompositionProject, type SheetObservation,
} from '@/lib/common/report/composition'
import type { FontResource } from './font_loader'
import type { PdfImportWorkerRequest, PdfImportWorkerResponse, UnderlayPage } from './pdf_import_worker_messages'

export class PdfReadError extends Error {}

function read(worker: Worker, request: PdfImportWorkerRequest, signal: AbortSignal) {
    signal.throwIfAborted()
    const { promise, resolve, reject } = Promise.withResolvers<PdfImportWorkerResponse>()
    function cancel() { reject(signal.reason) }
    signal.addEventListener('abort', cancel, { once: true })
    worker.onerror = event => {
        // Forward the worker exception once through the request promise.
        event.preventDefault()
        reject(new PdfReadError(event.message, { cause: event.error }))
    }
    worker.onmessage = function ({ data }: MessageEvent<PdfImportWorkerResponse>) {
        if (data.id === request.id && data.type !== 'progress') resolve(data)
    }
    worker.postMessage(request)
    return promise.finally(() => signal.removeEventListener('abort', cancel))
}

function importedPart({ width, height, elements, styles, images }: UnderlayPage, fontMap: FontMap): ReportBookPart {
    return {
        template: {
            page: { width, height, margins: { left: 0, top: 0, right: 0, bottom: 0 } }, styles,
            bands: { title: { height, elements: [{ type: 'frame', x: 0, y: 0, width, height, elements }] } },
        },
        data: { rows: [{}] }, options: { fontMap, resources: { images } },
    }
}

async function paintPage(part: ReportBookPart, fonts: Record<string, Font>, images: ImportedPage['images'], edge: number, readPixels: boolean) {
    const report = createReportBook([part])
    if (report.pages.length !== 1) throw new Error('Expected one page for comparison')
    const canvas = document.createElement('canvas')
    const { width, height } = report.pages[0]
    const scale = edge / Math.max(width, height)
    canvas.width = Math.ceil(width * scale)
    canvas.height = Math.ceil(height * scale)
    const ctx = canvas.getContext('2d', { willReadFrequently: readPixels })
    if (!ctx) throw new Error('Canvas 2D context unavailable')
    await CanvasBackend.renderPage(report.pages[0], ctx, { fonts, images, scale, background: '#ffffff', devicePixelRatio: 1 })
    return { canvas, ctx }
}

function renderFonts(registry: Map<string, FontResource>) {
    const fonts: Record<string, Font> = {}
    const fontMap: FontMap = new Map()
    for (const [id, resource] of registry) {
        fonts[id] = resource.font
        fontMap.set(id, resource.measurer)
    }
    return { fonts, fontMap }
}

export const underlayCancelled = Symbol('cancel underlay')

export class UnderlayPdf {
    constructor(private readonly urls: Map<string, string | null>, private readonly ja: boolean) {}

    private readonly worker = new Worker(new URL('./pdf_import_worker.ts', import.meta.url), { type: 'module' })
    private readonly controller = new AbortController()

    async open(file: File) {
        const reply = await read(this.worker, { type: 'open', id: 0, file }, this.controller.signal)
        if (reply.type !== 'opened') throw new PdfReadError('Could not open PDF')
        return reply.pageCount
    }

    async page(number: number, registry: Map<string, FontResource>) {
        const reply = await read(this.worker, { type: 'importPage', pageIndex: number - 1, id: number, outlineText: true,
            urls: this.urls }, this.controller.signal)
        if (reply.type === 'fontRequestError') {
            if (reply.status === 0) throw new NetworkDisconnectionException()
            throwHttpError(reply.status)
        }
        if (reply.type === 'missingGlyph') throw new PdfReadError(this.ja
            ? `「${reply.baseFont}」で文字コードまたはCID ${reply.cid} の字形を特定できません。フォントを埋め込んだPDFを指定してください。`
            : `Cannot identify the glyph for code or CID ${reply.cid} in "${reply.baseFont}". Use a PDF with embedded fonts.`)
        if (reply.type === 'fontIssue') {
            const name = reply.baseFont
            if (reply.ambiguous) throw new PdfReadError(this.ja
                ? `「${name}」と同じPostScript名のフォントが複数あります。登録内容を確認してください。`
                : `Multiple fonts have the PostScript name "${name}". Check your registered fonts.`)
            throw new PdfReadError(this.ja
                ? `「${name}」がPDFに埋め込まれていません。フォント管理で同じ書体を登録してください。`
                : `"${name}" is not embedded in the PDF. Register the matching font in font management.`)
        }
        if (reply.type !== 'underlay') throw new PdfReadError('Could not read PDF page ' + number)
        const { width, height, images } = reply.page
        const { fonts, fontMap } = renderFonts(registry)
        const { canvas } = await paintPage(importedPart(reply.page, fontMap), fonts, images, 3000, false)
        return { canvas, width, height, ratio: width / height }
    }

    close() {
        this.controller.abort(underlayCancelled)
        this.worker.terminate()
    }
}

async function paint(part: ReportBookPart, fonts: Record<string, Font>, images: ImportedPage['images']) {
    const { canvas, ctx } = await paintPage(part, fonts, images, 1200, true)
    return { canvas, pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data }
}

// A run belongs to one selected File and lives only in this editor tab.
// Keep accepted responses across a transport interruption, never image canvases or credentials.
export class CompositionAnalysis {
    readonly assets: Blob[] = []
    readonly observations: SheetObservation[] = []
    readonly proposals: PageEvidence[] = []
    readonly audit: CompositionProject['audit'] = []
    readonly costs: { attempts: number, inputTokens: number, outputTokens: number, bindingAttempts?: number }[] = []
    // Only the current page can have uncommitted batches.
    readonly accepted: CompositionBinding[][] = []
    bindingCorrection?: { issue: string, bindings: CompositionBinding[] }
    bindingAttempt = 0
    layouts?: PageAnalysis[]
    correction?: object
    count = 0
    exhausted = false

    constructor(readonly file: File, readonly mode: CompositionMode, readonly policy: CompositionPolicy = 'faithful') {}

    rejectPage(page: number, issue: string): never {
        this.exhausted = true
        throw new Error('Page ' + page + ': ' + issue)
    }
}

export async function analyzeComposition(run: CompositionAnalysis, registry: Map<string, FontResource>,
    font: string, progress: (value: CompositionProgress) => void, signal: AbortSignal): Promise<CompositionProject> {
    const worker = new Worker(new URL('./pdf_import_worker.ts', import.meta.url), { type: 'module' })
    const { fonts, fontMap } = renderFonts(registry)
    const { file, mode, assets, observations, proposals, audit, costs } = run
    const threshold = mode === 'strict' ? 0.9 : 0.8
    try {
        progress({ stage: 'reading', page: 0, count: 0 })
        const opened = await read(worker, { type: 'open', id: 0, file }, signal)
        if (opened.type !== 'opened') throw new Error('Could not open PDF')
        const count = opened.pageCount
        run.count = count
        async function load(i: number) {
            const page = i + 1
            progress({ stage: 'reading', page, count })
            const result = await read(worker, { id: page, type: 'importPage', pageIndex: i, outlineText: false, compositionText: true }, signal)
            if (result.type !== 'page') throw new Error('Could not read PDF page ' + page)
            const original = await paint(importedPart(result.page, fontMap), fonts, result.page.images)
            return { source: result.page, original }
        }

        async function infer(i: number, source: ImportedPage, canvas: HTMLCanvasElement, reason?: object): Promise<PageAnalysis> {
            const { width, height } = source
            const page = i + 1
            run.accepted.length = 0
            run.bindingAttempt = 0
            run.bindingCorrection = undefined
            const image = canvas.toDataURL('image/png').split(',')[1]
            const marks = compositionMarks(source).map(m => [
                +m.x.toFixed(2), +m.y.toFixed(2), +m.size.toFixed(2), m.kind === 'text' ? m.value : null,
            ])
            run.correction ??= reason
            const cost = costs[i]
            for (;;) {
                const attempt = cost.attempts + 1
                signal.throwIfAborted()
                progress({ stage: 'inferring', page, count, attempt })
                const evidence = { width, height, marks, previous: proposals.slice(Math.max(i - 2, 0), i).map(a => a.analysis), correction: run.correction }
                const response = await fetchProxy('/api/composition', {
                    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: attempt === 1 ? mode : 'strict', difficult: attempt === 3, evidence, image }),
                })
                const { layout: predicted, usage, issue, proposal }: {
                    layout?: PageAnalysis
                    proposal?: Omit<PageAnalysis, 'slots'> & { slotRows: string[] }
                    issue?: string
                    usage: { input_tokens: number, output_tokens: number }
                } = await response.json()
                cost.attempts = attempt
                cost.inputTokens += usage.input_tokens
                cost.outputTokens += usage.output_tokens
                progress({ stage: 'checking', page, count, attempt })
                // Physical rules determine the row boundaries in a measured table.
                let geometry = predicted
                if (!geometry && proposal) {
                    const { slotRows, ...dimensions } = proposal
                    geometry = { ...dimensions, slots: slotRows.join('') }
                }
                const table = geometry && measureRuledTable(source, geometry)
                const layout = table ?? predicted
                const mismatch = layout ? proposalIssue(layout, width, height) : issue
                if (!layout || mismatch) {
                    if (attempt === 3) run.rejectPage(page, String(mismatch))
                    run.correction = { layout: layout ?? proposal, issue: mismatch }
                    continue
                }
                run.correction = undefined
                return layout
            }
        }

        async function assign(i: number, cells: CompositionCell[], canvas: HTMLCanvasElement, extraction: PageExtraction) {
            const batches = bindingBatches(cells)
            const cost = costs[i]
            if (run.accepted.length === batches.length) return run.accepted.flat()
            const observations = imageEvidence(extraction, batches)
            const image = canvas.toDataURL('image/png').split(',')[1]
            while (run.accepted.length < batches.length) {
                signal.throwIfAborted()
                const batch = batches[run.accepted.length]
                const attempt = run.bindingAttempt + 1
                progress({ stage: 'inferring', page: i + 1, count, attempt })
                const evidence = { cells: batch, imageStats: observations[run.accepted.length], correction: run.bindingCorrection }
                const response = await fetchProxy('/api/composition', {
                    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ kind: 'bindings', mode, evidence, image }),
                })
                const { bindings, usage }: {
                    bindings: CompositionBinding[]
                    usage: { input_tokens: number, output_tokens: number }
                } = await response.json()
                cost.bindingAttempts = (cost.bindingAttempts ?? 0) + 1
                cost.inputTokens += usage.input_tokens
                cost.outputTokens += usage.output_tokens
                const issue = compositionBindingIssue(batch, bindings)
                if (issue) {
                    if (attempt === 3) run.rejectPage(i + 1, issue)
                    run.bindingAttempt = attempt
                    run.bindingCorrection = { issue, bindings }
                    continue
                }
                run.accepted.push(bindings)
                run.bindingCorrection = undefined
                run.bindingAttempt = 0
            }
            signal.throwIfAborted()
            return run.accepted.flat()
        }

        // Keep only positions until neighbouring pages establish the common grid.
        for (let i = proposals.length; i < count; i++) {
            costs[i] ??= { attempts: 0, inputTokens: 0, outputTokens: 0 }
            const { source, original } = await load(i)
            const analysis = await infer(i, source, original.canvas)
            proposals.push(compositionEvidence(source, analysis))
        }

        const layouts = run.layouts ??= reconcilePageAnalyses(proposals)
        for (let i = observations.length; i < count; i++) {
            const { source, original } = await load(i)
            const { width, height, images } = source
            const page = i + 1
            for (;;) {
                const layout = layouts[i]
                signal.throwIfAborted()
                const attempt = costs[i].attempts
                progress({ stage: 'checking', page, count, attempt })
                const empty = emptyCompositionSlots({ ...proposals[i], analysis: layout })
                if (empty.length) {
                    if (attempt === 3) run.rejectPage(page, 'Empty declared slots ' + empty.join(', '))
                    layouts[i] = await infer(i, source, original.canvas, { layout, emptySlotsZeroBased: empty })
                    continue
                }
                // Assign roles only after the final cell boundaries and artwork are verified.
                const extraction = extractCompositionPage(source, { ...layout, fields: [] }, String(i))
                const { designs, images: resources, ...sheet } = extraction
                const fit = matchPageSection([sheet], 'source', page)
                if (!fit) {
                    const issue = 'No pagination rule matches the observed slots'
                    if (attempt === 3) run.rejectPage(page, issue)
                    layouts[i] = await infer(i, source, original.canvas, { layout, issue })
                    continue
                }
                const { pattern, section } = fit
                const [placed] = paginateComposition({ patterns: { source: pattern }, sections: [section] }, page)
                const part = compositionPart(placed, { designs, images }, font, { fontMap })
                const reconstructed = await paint(part, fonts, images)
                const match = comparePixels(original.pixels, reconstructed.pixels)
                if (match.score >= threshold && match.inkScore >= threshold) {
                    const cells = compositionCells(extraction, placed)
                    const bindings = await assign(i, cells, original.canvas, extraction)
                    bindCompositionCells(extraction, placed, bindings)
                    const packed = await packAssets({ designs, images: resources })
                    signal.throwIfAborted()
                    assets.push(packed)
                    run.accepted.length = 0
                    audit.push({ page, width, height, analysis: layout, ...costs[i], ...match })
                    observations.push(sheet)
                    break
                }
                if (attempt === 3) run.rejectPage(page, 'Comparison threshold not met (' + match.inkScore + ')')
                layouts[i] = await infer(i, source, original.canvas, { layout, ...match, threshold })
            }
        }
        signal.throwIfAborted()
        progress({ stage: 'paginating', page: count, count })
        return { data: assembleComposition(observations), audit, assets }
    } finally {
        worker.terminate()
    }
}
