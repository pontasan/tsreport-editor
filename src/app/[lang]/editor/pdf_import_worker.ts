import { PdfImporter, PdfMissingGlyphError, PdfMissingFontProgramError } from 'tsreport-core'
import { FontRequestError, underlayFontResolver } from './underlay_fonts'
import type { PdfImportWorkerRequest, PdfImportWorkerResponse } from './pdf_import_worker_messages'

declare const FileReaderSync: new () => { readAsArrayBuffer(blob: Blob): ArrayBuffer }

let importer: PdfImporter | null = null

self.onmessage = function (event: MessageEvent<PdfImportWorkerRequest>): void {
    const request = event.data
    if (request.type === 'open') {
        importer?.close()
        const reader = new FileReaderSync()
        const file = request.file
        importer = PdfImporter.open({
            length: file.size,
            read(offset, length) {
                return new Uint8Array(reader.readAsArrayBuffer(file.slice(offset, offset + length)))
            },
        }, {
            onProgress(progress) {
                postWorkerMessage({ id: request.id, type: 'progress', progress })
            },
        })
        postWorkerMessage({ id: request.id, type: 'opened', pageCount: importer.pageCount })
        return
    }
    if (importer === null) throw new Error('PDF import worker error: importer is not open')
    if (request.outlineText) {
        try {
            const { width, height, elements, styles, images } = importer.importPage(request.pageIndex, {
                outlineText: true,
                fontResolver: underlayFontResolver(request.urls),
            })
            postWorkerMessage({ id: request.id, type: 'underlay', page: { width, height, elements, styles, images } })
        } catch (error) {
            if (error instanceof PdfMissingFontProgramError) {
                postWorkerMessage({ id: request.id, type: 'fontIssue', baseFont: error.familyName,
                    ambiguous: request.urls.get(error.familyName) === null })
            } else if (error instanceof PdfMissingGlyphError) {
                postWorkerMessage({ id: request.id, type: 'missingGlyph', baseFont: error.baseFont, cid: error.cid })
            } else if (error instanceof FontRequestError) {
                postWorkerMessage({ id: request.id, type: 'fontRequestError', status: error.status })
            } else throw error
        }
        return
    }
    if (request.type === 'importPage') {
        const page = importer.importPage(request.pageIndex, {
            outlineText: request.outlineText,
            compositionText: request.compositionText,
            imageIdPrefix: request.compositionText ? "p" + request.pageIndex + "_" : undefined,
            onProgress(progress) {
                postWorkerMessage({ id: request.id, type: 'progress', progress })
            },
        })
        postWorkerMessage({ id: request.id, type: 'page', pageIndex: request.pageIndex, page })
    }
}

function postWorkerMessage(message: PdfImportWorkerResponse): void {
    self.postMessage(message)
}
