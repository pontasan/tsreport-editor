import { layoutInspection, compositionPart, createReportBook, composeLayoutBook, measureLayoutReports, renderLayoutPart, createReport, type CreateReportOptions, Font, TextMeasurer } from 'tsreport-core'
import type { DataSource, FontMap, ReportTemplate, RenderNode } from 'tsreport-core'
import type { PreviewTemplatePayload } from 'tsreport-react'
import type { ImageRequest, SubreportRequest, CompositionRequest, ReportLayoutWorkerRequest, ReportLayoutWorkerResponse } from './report_layout_worker_messages'

function hasTruncatedText(node: RenderNode): boolean {
    return node.type === 'group' && (node.textTruncated === true || node.children.some(hasTruncatedText))
}

let composition: CompositionRequest | undefined
let template: ReportTemplate | null = null
let dataSource: DataSource | null = null
let workingDirectory: string | undefined
const fonts = new Map<string, Font>()
const images = new Map<string, Uint8Array | string | null>()
const subreports = new Map<string, PreviewTemplatePayload | null>()

self.onmessage = function (event: MessageEvent<ReportLayoutWorkerRequest>): void {
    try {
        const request = event.data
        if (request.type === 'start') {
            composition = request.composition
            template = request.template
            dataSource = request.dataSource
            workingDirectory = request.workingDirectory
            loadFonts(request.fonts)
        } else {
            for (let i = 0; i < request.images.length; i++) {
                const image = request.images[i]!
                images.set(image.ref, image.value)
            }
            for (let i = 0; i < request.subreports.length; i++) {
                const subreport = request.subreports[i]!
                subreports.set(subreport.key, subreport.payload)
            }
            loadFonts(request.fonts)
        }
        runLayout()
    } catch (error) {
        postWorkerMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
}

function loadFonts(sources: Record<string, ArrayBuffer>): void {
    const ids = Object.keys(sources)
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i]!
        fonts.set(id, Font.load(sources[id]!))
    }
}

function runLayout(): void {
    if (template === null || dataSource === null) throw new Error('Report layout worker is not initialized')
    const missingImages = new Map<string, ImageRequest>()
    const missingSubreports = new Map<string, SubreportRequest>()
    const fontMap: FontMap = new Map()
    fonts.forEach(function (font, id) { fontMap.set(id, new TextMeasurer(font)) })
    let document: (import('tsreport-core').RenderDocument & import('@/lib/common/report/proof').ProofDocument) | undefined
    let failure: unknown
    let counts: Record<number, number> | undefined
    function optionsFor(scope?: string): CreateReportOptions {
        return {
            fontMap,
            workingDirectory,
            resources: {
                resolveImage(ref: string) {
                    const key = JSON.stringify([scope, ref])
                    if (images.has(key)) return images.get(key) ?? null
                    missingImages.set(key, { key, scope, ref })
                    return null
                },
            },
            resolveSubreportTemplate(ref: string, context: { workingDirectory: string }) {
                const key = JSON.stringify([scope, context.workingDirectory, ref])
                if (subreports.has(key)) {
                    const payload = subreports.get(key)
                    return payload === null || payload === undefined ? null : { template: payload.template }
                }
                missingSubreports.set(key, { key, ref, scope, workingDirectory: context.workingDirectory })
                return null
            },
        }
    }
    try {
        const options = optionsFor()
        if (!composition) {
            document = createReport(template, dataSource as DataSource & Record<string, unknown>, options)
        } else if ('measure' in composition) {
            counts = measureLayoutReports(composition.measure, optionsFor)
        } else if ('layout' in composition) {
            const result = composeLayoutBook(composition.layout, composition.font, options, optionsFor)
            const inspection = layoutInspection(result.pages, composition.layout.book.sections)
            document = { ...result.document, inspection, proofTargets: inspection.placements.map(page =>
                page.flatMap(({ id, x, y, width, height }) => id ? [{ id, x, y, width, height }] : [])) }
        } else if ('report' in composition) {
            document = renderLayoutPart({ template, data: dataSource, options }, composition.report.offset, composition.report.total)
        } else {
            const part = compositionPart(composition.sheet, composition.book, composition.font, options, optionsFor)
            const context = composition.context
            document = context ? renderLayoutPart(part, context.offset, context.total) : createReportBook([part])
        }
    } catch (error) {
        failure = error
    }
    if (missingImages.size > 0 || missingSubreports.size > 0) {
        postWorkerMessage({ type: 'resources', images: [...missingImages.values()], subreports: [...missingSubreports.values()] })
        return
    }
    if (failure !== undefined) throw failure
    if (counts) postWorkerMessage({ type: 'measured', counts })
    else {
        const first = document!.pages.findIndex(page => page.children.some(hasTruncatedText))
        if (first !== -1) document!.firstTruncatedPage = first + 1
        postWorkerMessage({ type: 'done', document: document! })
    }
}

function postWorkerMessage(message: ReportLayoutWorkerResponse): void {
    self.postMessage(message)
}
