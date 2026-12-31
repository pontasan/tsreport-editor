import type { LayoutPlanInput, PageLayoutBook, CompositionPage, PageComposition, DataSource, RenderDocument, ReportTemplate } from 'tsreport-core'
import type { PreviewTemplatePayload } from 'tsreport-react'

export type PageContext = { offset: number; total: number }
export type SheetRequest = { sheet: CompositionPage; book: PageComposition; font: string; context?: PageContext }
export type CompositionRequest =
    | SheetRequest
    | { layout: PageLayoutBook; font: string }
    | { measure: LayoutPlanInput }
    | { report: PageContext }

export type ImageRequest = { scope?: string, key: string, ref: string }
export type SubreportRequest = ImageRequest & { workingDirectory: string }

export type ReportLayoutWorkerStart = {
    composition?: CompositionRequest
    type: 'start'
    template: ReportTemplate
    dataSource: DataSource
    fonts: Record<string, ArrayBuffer>
    workingDirectory?: string
}

export type ReportLayoutWorkerResolved = {
    type: 'resolved'
    images: Array<{ ref: string, value: Uint8Array | string | null }>
    subreports: Array<{ key: string, payload: PreviewTemplatePayload | null }>
    fonts: Record<string, ArrayBuffer>
}

export type ReportLayoutWorkerRequest = ReportLayoutWorkerStart | ReportLayoutWorkerResolved

export type ReportLayoutWorkerResponse =
    | { type: 'resources', images: ImageRequest[], subreports: SubreportRequest[] }
    | { type: 'measured', counts: Record<number, number> }
    | { type: 'done', document: RenderDocument }
    | { type: 'error', message: string }
