import { Font, type PdfFontResolver, type PdfResolvedFontProgram } from 'tsreport-core'

export class FontRequestError extends Error {
    constructor(readonly status: number, options?: ErrorOptions) {
        super('Font request failed (HTTP ' + status + ')', options)
    }
}

// Core asks for programs synchronously. Only the dedicated PDF worker performs this I/O.
function readFont(url: string): ArrayBuffer {
    const request = new XMLHttpRequest()
    request.open('GET', url, false)
    request.responseType = 'arraybuffer'
    try {
        request.send()
    } catch (error) {
        if (error instanceof DOMException && error.name === 'NetworkError') throw new FontRequestError(0, { cause: error })
        throw error
    }
    if (request.status !== 200) throw new FontRequestError(request.status)
    return request.response
}

export function underlayFontResolver(urls: Map<string, string | null>, load = readFont): PdfFontResolver {
    const loaded = new Map<string, PdfResolvedFontProgram>()
    return function (info) {
        // Type 3 uses the PDF's own CharProcs. Core removes the PDF subset prefix from familyName.
        if (info.subtype === 'Type3') return null
        const name = info.familyName
        const url = urls.get(name)
        if (!url) return null
        const cached = loaded.get(name)
        if (cached) return cached
        const buffer = load(url)
        const font = Font.load(buffer)
        if (font.postScriptName !== name) throw new Error('Registered font changed: ' + name)
        const program: PdfResolvedFontProgram = {
            data: new Uint8Array(buffer),
            requireGlyphs: true,
            format: font.isCff ? 'opentype' : 'truetype',
        }
        loaded.set(name, program)
        return program
    }
}
