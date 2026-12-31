import type { PreviewProps } from './preview_modal'
import { applyCompositionEdit, type PageLayout, type LayoutPage, compositionFieldElements, fitCompositionTemplate, parseExpressionSource, validateExpressionSource, type CompositionPage } from 'tsreport-core'
import type { CompositionProject } from '@/lib/common/report/composition'
import { createDefaultTemplate, type ReportTemplate, type TemplateElement } from './reducer'

export type PatternEdit = {
    patternId: string
    area?: string
    origin?: import('./resource_resolver').EditorCurrentFile
    index: number
    compose(edited: ReportTemplate): CompositionProject
    template: ReportTemplate
    usage?: { count: number; pages: number }
    limit?: { width: number; height: number }
    source?(edited: ReportTemplate): {
        project: CompositionProject; sheet: CompositionPage; index: number; nativeIds: Set<string>; reportContexts?: PreviewProps['reportContexts']
    }
    values: Record<string, unknown>
    preview(template: ReportTemplate): void
    apply(template: ReportTemplate): void
}

export function patternName(id: string, ja: boolean) {
    return id.replace(/^pattern(\d+)$/, ja ? 'パターン $1' : 'Pattern $1')
}

function areaName(name: string, area?: string) {
    return area ? name + ' · ' + area : name
}

export function patternTemplateName(edit: PatternEdit, name: string, ja: boolean) {
    if (name !== edit.template.name || name !== areaName(edit.patternId, edit.area)) return name
    return areaName(patternName(edit.patternId, ja), edit.area)
}

export function patternTemplate(project: CompositionProject, sheet: CompositionPage, index: number) {
    const { area, record } = sheet.items[index]
    if (record.report) return project.ruleReports![record.report].detail
    const pattern = project.templates?.[sheet.items[index].pattern ?? sheet.pattern!]
    return (area === undefined ? pattern : pattern?.areas?.[area])?.[record.heading ? 'heading' : 'detail']
}

export function placementReportId(layout: PageLayout, sheet: CompositionPage, index: number) {
    const item = sheet.items[index]
    if (item.record.report) return item.record.report
    const binding = layout.patterns[item.pattern ?? sheet.pattern!].reports
    return (item.area ? binding?.areas?.[item.area] : binding)?.[item.record.heading ? 'heading' : 'detail']
}

export function patternUsage(...args: Parameters<typeof patternEditUsage>) {
    return patternEditUsage(...args).usage
}

export function patternEditUsage(sheets: CompositionPage[], sheet: CompositionPage, index: number, layout?: PageLayout, printed?: LayoutPage[]) {
    const selected = sheet.items[index]
    const id = layout && placementReportId(layout, sheet, index)
    let count = 0
    let pages = 0
    let width = selected.width
    let height = selected.height
    for (const page of sheets) {
        const before = count
        for (const [i, item] of page.items.entries()) {
            const shared = id ? placementReportId(layout!, page, i) === id :
                (item.pattern ?? page.pattern) === (selected.pattern ?? sheet.pattern) &&
                item.area === selected.area && !!item.record.heading === !!selected.record.heading
            if (!shared) continue
            count++
            width = Math.min(width, item.width)
            height = Math.min(height, item.height)
        }
        if (count !== before) pages++
    }
    if (id && printed) {
        for (const part of printed) {
            if (part.kind === 'report' && part.reportId === id) {
                if (part.page === 0) count++
                pages++
            }
        }
    }
    const limit = width < selected.width - 1e-8 || height < selected.height - 1e-8 ? { width, height } : undefined
    return { usage: { count, pages }, limit }
}

export async function openPatternEdit(project: CompositionProject, sheet: CompositionPage, index: number,
    update: (next: CompositionProject) => void, preview: (next: CompositionProject) => void) {
    const { record, area, repeatDesign } = sheet.items[index]
    const pattern = project.templates?.[sheet.items[index].pattern ?? sheet.pattern!]
    const pair = record.report ? project.ruleReports![record.report] : area === undefined ? pattern : pattern?.areas?.[area]
    const design = repeatDesign ?? record.design
    const fields = design === 'blank' ? [] :
        await compositionFieldElements(project, design, pair?.replaced?.[record.heading ? 'heading' : 'detail'])
    return startPatternEdit(project, sheet, index, update, preview, fields)
}

export function startPatternEdit(project: CompositionProject, sheet: CompositionPage, index: number,
    update: (next: CompositionProject) => void, preview: (next: CompositionProject) => void,
    fields: { name: string; item: TemplateElement }[] = []): PatternEdit {
    const model = patternDesign(project, sheet, index, fields)
    return {
        ...model, index, values: sheet.items[index].record.values,
        preview(edited) { preview(model.compose(edited)) },
        apply(edited) { update(model.compose(edited)) },
    }
}

export function patternDesign(project: CompositionProject, sheet: CompositionPage, index: number,
    fields: { name: string; item: TemplateElement }[] = []) {
    const id = sheet.items[index].pattern ?? sheet.pattern!
    const { width, height, record, area } = sheet.items[index]
    const kind = record.heading ? 'heading' : 'detail'
    const previous = patternTemplate(project, sheet, index)
    const template = previous ? structuredClone(fitCompositionTemplate(previous, width, height)) : createDefaultTemplate()
    if (!previous) {
        template.name = areaName(id, area)
        template.pageSettings = {
            size: 'custom', width, height, orientation: width >= height ? 'landscape' : 'portrait',
            marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0,
            columnCount: 1, columnWidth: width, columnSpacing: 0, columnPrintOrder: 'vertical',
        }
        for (const band of template.bands) {
            band.enabled = band.type === 'detail'
            if (band.enabled) band.height = height
        }
    }
    const pattern = project.templates?.[id]
    const pair = record.report ? project.ruleReports![record.report] : area === undefined ? pattern : pattern?.areas?.[area]
    const originals = new Map(fields.map(({ item }) => [item.id, JSON.stringify(item)]))
    if (fields.length) {
        const band = template.bands.find(b => b.type === 'detail')
        if (!band) throw new Error('Missing detail band for imported fields')
        band.elements.unshift(...fields.map(f => f.item))
    }
    // Original PDF paths stay in the asset until a field changes or is deleted.
    // Reuse the underlay while dragging or editing unrelated report elements.
    let cached: ReturnType<NonNullable<PatternEdit['source']>> | undefined
    let last: string[] = []
    function source(edited: ReportTemplate) {
        const nativeIds = new Set<string>()
        const band = edited.bands.find(b => b.type === 'detail')
        for (const item of band?.elements ?? []) {
            if (originals.has(item.id) && originals.get(item.id) === JSON.stringify(item)) nativeIds.add(item.id)
        }
        const removed = fields.filter(f => !nativeIds.has(f.item.id)).map(f => f.name)
        if (cached && last.length === removed.length && last.every((name, i) => removed[i] === name)) return cached
        last = removed
        const replaced = { ...pair?.replaced, [kind]: [...pair?.replaced?.[kind] ?? [], ...removed] }
        const background = { ...pair, [kind]: undefined, replaced }
        if (record.report) {
            cached = { project: { ...project, ruleReports: { ...project.ruleReports, [record.report]: background } }, sheet, index, nativeIds }
            return cached
        }
        const overlay = area === undefined ? background : { ...pattern, areas: { ...pattern?.areas, [area]: background } }
        cached = { project: { ...project, templates: { ...project.templates, [id]: overlay } }, sheet, index, nativeIds }
        return cached
    }
    function withTemplate(edited: ReportTemplate) {
        const { nativeIds } = source(edited)
        const document = nativeIds.size ? { ...edited, bands: edited.bands.map(band => ({
            ...band, elements: band.elements.filter(item => !nativeIds.has(item.id)),
        })) } : edited
        const definition = previous && pair?.reportIds?.[kind] ? applyCompositionEdit(previous, document, width, height) : document
        const updated = { ...pair, [kind]: definition }
        if (last.length) updated.replaced = { ...pair?.replaced, [kind]: [...pair?.replaced?.[kind] ?? [], ...last] }
        if (record.report) return { ...project, ruleReports: { ...project.ruleReports, [record.report]: updated } }
        const result = area === undefined ? updated : { ...pattern, areas: { ...pattern?.areas, [area]: updated } }
        return { ...project, templates: { ...project.templates, [id]: result } }
    }
    return {
        patternId: id, area, compose: withTemplate, template, source: project.assets.length ? source : undefined,
    }
}

export function patternBinding(kind: TemplateElement['kind'], name: string): Partial<TemplateElement> | undefined {
    const expression = 'field.' + name
    if (validateExpressionSource(expression)) return
    const { ast } = parseExpressionSource(expression)
    if (ast.type !== 'member' || ast.property !== name) return
    if (kind === 'image') return { source: '', sourceExpression: expression }
    if (kind === 'textField' || kind === 'barcode') return { expression }
}

export function hasPrintedItems(pages: readonly CompositionPage[], section: number) {
    return pages.some(page => page.items.some(item => (item.sectionIndex ?? page.sectionIndex) === section))
}

// Resolve the selected sample by its bound data, including derived child rows.
// A record on a later sheet may have no occurrence in the one-sheet sample.
export function outputPosition(pages: CompositionPage[], sectionIndex: number, sample?: CompositionPage['items'][number]) {
    let first: { page: number; index: number } | undefined
    for (const [i, sheet] of pages.entries()) {
        for (const [index, item] of sheet.items.entries()) {
            if ((item.sectionIndex ?? sheet.sectionIndex) !== sectionIndex) continue
            first ??= { page: i + 1, index }
            if (sample && item.area === sample.area && (item.record.sourceValues ?? item.record.values) === (sample.record.sourceValues ?? sample.record.values)) return { page: i + 1, index }
        }
    }
    if (!first) throw new Error('Section has no printed placements')
    return first
}
