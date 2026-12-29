import { parentPort, workerData } from 'node:worker_threads'
import { closeSync, fstatSync, mkdirSync, openSync, readSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { PdfImporter, type FontMap, type ImportedPage } from 'tsreport-core'
import { createDefaultTemplate, type BandType, type TemplateElement } from '../../../app/[lang]/editor/reducer'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { stringifyTemplateJson } from '@/lib/common/utils/template_json'
import { DEFAULT_FONT_ID, ensureFont, listAccountFontIds } from './font_resolver'
import type { PdfReply, PdfWork } from './pdf_jobs'
import {
    convertImportedPageToEditorElements, createPdfImportPageSettings, fitTextElementsToAssignedFonts,
    rewriteImportedImageSources, splitElementsIntoBandRegions, type PdfFontAssignments, type PdfImportBandRegion,
} from '../../../app/[lang]/editor/pdf_import_converter'
import { matchFontName } from '../../../app/[lang]/editor/font_name_matcher'

const IMPORT_REGION_BAND_TYPES = new Set<string>(['title', 'pageHeader', 'columnHeader', 'detail', 'columnFooter', 'pageFooter', 'summary'])
const job: PdfWork & { directory: string, id: string, diskLimit: number, memoryLimit: number } = workerData
const fontDir = job.fontDir
const candidates = listAccountFontIds(fontDir).map(function (name) { return { name } })
const fontMap: FontMap = new Map()
const output = join(job.directory, 'result')
const assets = job.allPages ? join(output, 'assets') : output
const stored = new Set<string>()
let written = 0

function save(path: string, data: Uint8Array | string): void {
    written += Buffer.byteLength(data)
    if (written > job.diskLimit) throw new Error('PDF import temporary storage budget exceeded')
    writeFileSync(path, data, { flag: 'wx' })
}

function convertPage(imported: ImportedPage, index: number): Record<string, unknown> {
    // Match the PDF fonts against the account fonts (same matcher as the editor)
    const assignments: PdfFontAssignments = {}
    const fonts = imported.fonts.map(function (info) {
        const match = matchFontName(info, candidates, DEFAULT_FONT_ID)
        assignments[info.familyName] = match.fontName
        assignments[info.baseFont] = match.fontName
        return { pdfFont: info.familyName, baseFont: info.baseFont, assigned: match.fontName, score: Math.round(match.score * 100) / 100, warning: match.warning }
    })

    const conversion = convertImportedPageToEditorElements(imported, 1, assignments)

    // Substituted fonts can be wider than the PDF metrics; grow the text
    // boxes with the real metrics of the assigned fonts (editor parity)
    for (let i = 0; i < fonts.length; i++) ensureFont(fontMap, fonts[i].assigned, fontDir)
    const fallbackMeasurer = fontMap.get(DEFAULT_FONT_ID)
    if (fallbackMeasurer === undefined) {
        throw new BusinessException('既定フォントが読み込めません')
    }
    fitTextElementsToAssignedFonts(conversion.elements, function (fontFamily, text, fontSize) {
        const measurer = fontMap.get(fontFamily) ?? fallbackMeasurer
        return measurer.measure(text, fontSize).width
    })

    const sources = new Map<string, string>()
    for (const [key, bytes] of Object.entries(imported.images)) {
        const name = createHash('sha256').update(bytes).digest('hex') + (/\.jpe?g$/i.test(key) ? '.jpg' : '.png')
        if (!stored.has(name)) {
            save(join(assets, name), bytes)
            stored.add(name)
        }
        sources.set(key, job.assetPrefix + name)
    }
    const elements = rewriteImportedImageSources(conversion.elements, sources)
    const pageSettings = createPdfImportPageSettings(imported.width, imported.height)
    if (job.allPages) {
        const template = createDefaultTemplate()
        template.name = 'page-' + String(index + 1).padStart(6, '0')
        template.pageSettings = pageSettings
        for (const band of template.bands) {
            band.enabled = band.type === 'detail'
            if (band.enabled) {
                band.height = imported.height
                band.elements = elements
            }
        }
        save(join(output, template.name + '.report'), stringifyTemplateJson(template))
        return {}
    }
    if (job.bandRegions !== undefined) return { pageSettings, fonts, nextElementIdCounter: conversion.nextElementIdCounter, bands: splitImportedElements(elements, job.bandRegions) }
    return { pageSettings, fonts, nextElementIdCounter: conversion.nextElementIdCounter, elements }
}

// Validates the bandRegions argument and splits the imported elements with
// the editor's area-score band assignment (band heights fitted to content).
function splitImportedElements(elements: TemplateElement[], bandRegionsValue: unknown): { type: BandType, height: number, elements: TemplateElement[] }[] {
    if (!Array.isArray(bandRegionsValue) || bandRegionsValue.length === 0) {
        throw new BusinessException('bandRegions は 1 件以上の配列で指定してください')
    }
    const regions: PdfImportBandRegion[] = []
    let top = 0
    for (let i = 0; i < bandRegionsValue.length; i++) {
        const entry = bandRegionsValue[i] as Record<string, unknown>
        if (!entry || typeof entry !== 'object' || typeof entry.type !== 'string' || !IMPORT_REGION_BAND_TYPES.has(entry.type)
            || typeof entry.height !== 'number' || !(entry.height > 0)) {
            throw new BusinessException('bandRegions の要素は { type: バンド種別, height: 正の数 } で指定してください')
        }
        regions.push({ type: entry.type as BandType, top, height: entry.height })
        top += entry.height
    }
    return splitElementsIntoBandRegions(elements, regions).map(function (content) {
        return { type: content.type, height: content.height, elements: content.elements }
    })
}

function importFile(): PdfReply {
    mkdirSync(assets, { recursive: true })
    ensureFont(fontMap, DEFAULT_FONT_ID, fontDir)
    const file = openSync(job.file, 'r')
    try {
        const version = fstatSync(file, { bigint: true })
        const importer = PdfImporter.open({
            length: Number(version.size),
            read(offset: number, length: number): Uint8Array {
                const data = new Uint8Array(length)
                let pos = 0
                while (pos < length) {
                    const n = readSync(file, data, pos, length - pos, offset + pos)
                    if (!n) throw new Error('PDF input ended during range read')
                    pos += n
                }
                return data
            },
        })
        try {
            const pageCount = importer.pageCount
            if (job.page >= pageCount) throw new Error('page が範囲外です（0〜' + (pageCount - 1) + '）')
            let result: Record<string, unknown> = {}
            for (let page = job.page; page < (job.allPages ? pageCount : job.page + 1); page++) {
                result = convertPage(importer.importPage(page), page)
                const memory = process.memoryUsage()
                if (memory.heapUsed + memory.external > job.memoryLimit) throw new Error('PDF import memory budget exceeded')
            }
            const after = fstatSync(file, { bigint: true })
            if (version.size !== after.size || version.mtimeNs !== after.mtimeNs) throw new Error('PDF changed during import')
            return { id: job.id, page: job.page, pageCount, images: job.allPages ? [] : Array.from(stored), result }
        } finally {
            importer.close()
        }
    } finally {
        closeSync(file)
    }
}

parentPort!.postMessage(importFile())
