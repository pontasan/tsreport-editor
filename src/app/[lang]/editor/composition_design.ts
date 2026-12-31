import { compositionDefinition, designBounds, paginateComposition, type CompositionPage, type PageLayout } from 'tsreport-core'
import { bindLayoutRows, unpackAssets, emptyLayout, validateComposition, type CompositionProject } from '@/lib/common/report/composition'
import { inside, type Box, type DesignField, type DesignRequest } from '@/lib/common/report/design_request'
import { patternBinding, patternDesign, placementReportId } from './composition_pattern'
import { createDefaultElement } from './reducer'

type Item = Box & { field: string; label: string; fontSize: number; bold: boolean; color: string }
type Page = {
    pageWidth: number; pageHeight: number; columns: number; rows: number
    fields: string[]; records: { values: string[] }[]
}
export type DesignTarget = {
    project: CompositionProject; sheet: CompositionPage; index: number; fields: DesignField[]; artwork: Box[]
}
export type DesignProposal = {
    project: CompositionProject; sheet: CompositionPage; additions: number; records?: Record<string, string>[]
}

export function designFields(records: { values: Record<string, unknown> }[]) {
    const fields: DesignField[] = []
    if (!records.length) return fields
    for (const [name, value] of Object.entries(records[0].values)) {
        const type = typeof value
        if ((type === 'string' || type === 'number' || type === 'boolean') &&
            records.every(row => Object.hasOwn(row.values, name) && typeof row.values[name] === type) &&
            patternBinding('textField', name)) fields.push({ name, type })
    }
    return fields
}

export async function prepareTarget(project: CompositionProject, sheet: CompositionPage, index: number,
    layout: PageLayout, signal: AbortSignal): Promise<DesignTarget> {
    const selected = sheet.items[index]
    const id = placementReportId(layout, sheet, index)
    const designs = new Set<string>()
    const rows = []
    for (const page of paginateComposition(project.data)) {
        for (const [i, item] of page.items.entries()) {
            const matches = id ? placementReportId(layout, page, i) === id :
                (item.pattern ?? page.pattern) === (selected.pattern ?? sheet.pattern) &&
                item.area === selected.area && !!item.record.heading === !!selected.record.heading
            if (!matches) continue
            rows.push(item.record)
            const key = item.repeatDesign ?? item.record.design
            if (key !== 'blank') designs.add(key)
        }
    }
    const artwork: Box[] = []
    for (const key of designs) {
        signal.throwIfAborted()
        const asset = await unpackAssets(project.assets[Number(key.split('_')[0])])
        const boxes = designBounds(asset.designs[key], 0, 0)
        if (!boxes) throw new Error('Cannot determine the occupied area of this PDF artwork')
        for (const box of boxes) artwork.push(box)
    }
    return { project, sheet, index, artwork, fields: designFields(rows) }
}

function detail(target: DesignTarget) {
    const design = patternDesign(target.project, target.sheet, target.index)
    const band = design.template.bands.find(b => b.type === 'detail' && b.enabled)
    if (!band) throw new Error('No editable detail band')
    return { ...design, band }
}

export function designRequest(description: string, target?: DesignTarget): DesignRequest {
    if (!target) return { kind: 'page', description }
    const { band } = detail(target)
    const cell = target.sheet.items[target.index]
    const width = cell.width
    const height = Math.min(cell.height, band.height)
    const occupied: Box[] = []
    for (const box of [...target.artwork, ...band.elements]) {
        const x = Math.max(0, box.x)
        const y = Math.max(0, box.y)
        const w = Math.min(width, box.x + box.width) - x
        const h = Math.min(height, box.y + box.height) - y
        if (w > 0 && h > 0) occupied.push({ x, y, width: w, height: h })
    }
    return { kind: 'elements', description, fields: target.fields, width, height, occupied }
}

function sampleRows(page: Page) {
    const { pageWidth, pageHeight, rows, columns, fields, records } = page
    if (![pageWidth, pageHeight].every(v => Number.isFinite(v) && v >= 1 && v <= 14400) ||
        ![columns, rows].every(v => Number.isInteger(v) && v >= 1 && v <= 12) ||
        !Array.isArray(fields) || !fields.length || fields.length > 32 || new Set(fields).size !== fields.length ||
        !fields.every(name => typeof name === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(name) && patternBinding('textField', name)) ||
        !Array.isArray(records) || !records.length || records.length > 48) throw new Error('Invalid page or data schema')
    return records.map(({ values }) => {
        if (!Array.isArray(values) || fields.length !== values.length ||
            !values.every(value => typeof value === 'string' && value.length <= 2000)) throw new Error('Invalid sample row')
        return Object.fromEntries(fields.map((name, index) => [name, values[index]]))
    })
}

function overlaps(a: Box, b: Box) {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

export async function buildDesign(layout: { items: Item[] } & Partial<Page>, font: string, target?: DesignTarget): Promise<DesignProposal> {
    let records
    if (!target) {
        const page = layout as Page
        records = sampleRows(page)
        const base = emptyLayout(page.pageWidth, page.pageHeight, page.columns, page.rows)
        const project = await bindLayoutRows(base, 0, records, { design: 'blank', values: {} })
        target = { project, sheet: compositionDefinition(project, 0), index: 0, artwork: [], fields: designFields(records.map(values => ({ values }))) }
    }
    const { items } = layout
    const { sheet, index, fields } = target
    const { band, compose, template } = detail(target)
    const { width, height } = sheet.items[index]
    const bound = new Set<string>()
    if (!Array.isArray(items) || !items.length || items.length > 64 || !font) throw new Error('Invalid report design')
    for (const item of items) {
        const { field, label, x, y, fontSize, bold, color } = item
        if (typeof field !== 'string' || typeof label !== 'string' || !!field === !!label.trim() || label.length > 500 ||
            !inside(item, width, Math.min(height, band.height)) || target.artwork.some(box => overlaps(item, box)) ||
            band.elements.some(other => overlaps(item, other)) ||
            !Number.isFinite(fontSize) || fontSize < 4 || fontSize > 96 || item.height < fontSize ||
            typeof bold !== 'boolean' || typeof color !== 'string' || !/^#[a-f0-9]{6}$/i.test(color)) throw new Error('Invalid or overlapping report item')
        const element = createDefaultElement(crypto.randomUUID(), field ? 'textField' : 'staticText', x, y, item.width, item.height)
        if (field) {
            const binding = patternBinding('textField', field)
            if (!fields.some(f => f.name === field) || !binding) throw new Error('Unknown report field')
            Object.assign(element, binding)
            bound.add(field)
        } else element.text = label
        element.shrinkToFit = true
        Object.assign(element.style, { fontFamily: font, fontSize, bold, forecolor: color })
        band.elements.push(element)
    }
    if (!bound.size || (records && bound.size !== fields.length)) throw new Error('Missing report field binding')
    const project = compose(template)
    validateComposition(project)
    return { project, sheet, records, additions: items.length }
}
