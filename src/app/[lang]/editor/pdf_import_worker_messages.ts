import type { ImportedPage, PdfImportProgress as CorePdfImportProgress } from 'tsreport-core'

export type UnderlayPage = Pick<ImportedPage, 'width' | 'height' | 'elements' | 'styles' | 'images'>

export type PdfImportWorkerRequest =
    | { id: number, type: 'importPage', pageIndex: number, outlineText: true, urls: Map<string, string | null> }
    | { id: number, type: 'open', file: Blob }
    | { id: number, type: 'importPage', pageIndex: number, outlineText: false, compositionText?: boolean }

export type PdfImportWorkerResponse =
    | { id: number, type: 'underlay', page: UnderlayPage }
    | { id: number, type: 'fontRequestError', status: number }
    | { id: number, type: 'missingGlyph', baseFont: string, cid: number }
    | { id: number, type: 'fontIssue', baseFont: string, ambiguous: boolean }
    | { id: number, type: 'cancelled' }
    | { id: number, type: 'progress', progress: CorePdfImportProgress }
    | { id: number, type: 'opened', pageCount: number }
    | { id: number, type: 'page', pageIndex: number, page: ImportedPage }
