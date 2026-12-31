import { pageLayoutFromComposition, bindLayoutReport, layoutComposition, insertLayoutReport, insertLayoutPattern, composePageLayout, savePageLayout, openPageLayout, hasCompositionRecords, compositionDefinition, compositionPart, insertCompositionSection, composeProject, extractCompositionPage, type ImportedPage, setCompositionAreas, compositionAreas, composePages, paginateComposition, type PdfSourceTextRunDef, type PathDef } from 'tsreport-core'
import { hasPrintedItems, outputPosition, patternUsage, patternEditUsage, openPatternEdit, startPatternEdit, patternBinding, patternTemplateName } from '@/app/[lang]/editor/composition_pattern'
import { resolveReportDependencies } from '@/app/[lang]/editor/subreport_support'
import { createDefaultElement, createDefaultTemplate } from '@/app/[lang]/editor/reducer'

import { describe, expect, it } from 'vitest'
import {
    assembleComposition, bindLayoutRows, emptyLayout, placementPreview, comparePixels, materializeComposition, openComposition, packAssets, proposalIssue,
    saveComposition, unpackAssets, type CompositionProject, type PageAudit, type SheetObservation,
} from '@/lib/common/report/composition'

const plan = {
    left: 0, top: 0, pitchX: 50, pitchY: 50, rows: 1, columns: 2, slots: 'PP', order: 'row' as const, fields: [],
}

it('localizes generated inline titles without changing the saved name or a typed title', () => {
    const project = emptyLayout(300, 420, 2, 3)
    const edit = startPatternEdit(project, compositionDefinition(project, 0), 0, () => {}, () => {})
    expect(patternTemplateName(edit, edit.template.name, true)).toBe('パターン 1')
    expect(patternTemplateName(edit, edit.template.name, false)).toBe('Pattern 1')
    expect(edit.compose(edit.template).templates!.pattern1.detail!.name).toBe('pattern1')
    expect(patternTemplateName(edit, '週替わり', true)).toBe('週替わり')
    const named = edit.compose({ ...edit.template, name: 'pattern8' })
    const reopened = startPatternEdit(named, compositionDefinition(named, 0), 0, () => {}, () => {})
    expect(patternTemplateName(reopened, reopened.template.name, true)).toBe('pattern8')
    const areas = setCompositionAreas(project, 'pattern1', compositionAreas(project, 'pattern1'))
    const area = startPatternEdit(areas, compositionDefinition(areas, 0), 0, () => {}, () => {})
    expect(patternTemplateName(area, area.template.name, true)).toBe('パターン 1 · A')
    expect(area.template.name).toBe('pattern1 · A')
})

function sheet(i: number): SheetObservation {
    return {
        master: { width: 100, height: 50, rows: 1, columns: 2, order: 'row' }, slots: [0, 1],
        records: [0, 1].map(j => ({ design: i + '_' + j, values: { label: 'r' + j } })),
        furniture: { design: i + '_-1', values: {} }, fields: [],
    }
}

async function project(): Promise<CompositionProject> {
    const audit: PageAudit[] = []
    const assets: Blob[] = []
    for (let i = 0; i < 2; i++) {
        audit.push({ page: i + 1, width: 100, height: 50, score: 1, inkScore: 1, analysis: plan, attempts: 1, inputTokens: 5, outputTokens: 3 })
        assets.push(await packAssets({ designs: {}, images: { ['p' + i]: new Uint8Array([i, 255]) } }))
    }
    return { data: assembleComposition([sheet(0), sheet(1)]), audit, assets }
}

describe('page layout', () => {
    it('checks physical dimensions and logical order independently', () => {
        expect(proposalIssue(plan, 100, 50)).toBeUndefined()
        expect(proposalIssue({ ...plan, left: 1 }, 100, 50)).toMatch(/bounds/)
        expect(proposalIssue({ ...plan, slots: 'P' }, 100, 50)).toMatch(/count/)
        expect(proposalIssue({ ...plan, slots: 'PH' }, 100, 50)).toMatch(/heading/)
        const grid = { ...plan, rows: 2, slots: 'HHP.' }
        expect(proposalIssue(grid, 100, 100)).toBeUndefined()
        expect(proposalIssue({ ...grid, columns: 3, slots: 'H.HPP.' }, 150, 100)).toMatch(/Consecutive/)
        expect(proposalIssue({ ...grid, order: 'column' }, 100, 100)).toMatch(/last/)
    })
    it('does not let blank margins hide lost content', () => {
        const white = new Uint8ClampedArray(400).fill(255)
        const marked = white.slice()
        marked[0] = 0
        expect(comparePixels(white, marked)).toEqual({ score: 0.99, inkScore: 0 })
        expect(comparePixels(white, white)).toEqual({ score: 1, inkScore: 1 })
    })
    it('round trips paginated records and selectively inflates moved resources', async () => {
        const original = await project()
        const restored = await openComposition(saveComposition(original))
        expect(restored.data).toEqual(original.data)
        expect(restored.audit).toEqual(original.audit)
        expect(restored.data.sections).toHaveLength(1)
        const first = await materializeComposition(restored, restored.data, 0)
        expect(first.images).toEqual({ p0: new Uint8Array([0, 255]) })
        restored.data.sections[0].records.reverse()
        const moved = await materializeComposition(restored, restored.data, 0)
        expect(moved.images.p1).toEqual(new Uint8Array([1, 255]))
        expect(moved.images.p0).toBeDefined()
    })
    it('rejects truncated archives', async () => {
        const bytes = saveComposition(await project())
        await expect(openComposition(bytes.slice(0, -1))).rejects.toThrow('Incomplete')
    })
})

it('edits one pattern, persists its bindings and renders each record independently', async () => {
    const original = await project()
    let saved = original
    let preview = original
    const sheet = paginateComposition(original.data)[0]
    const edit = startPatternEdit(original, sheet, 1, next => { saved = next }, next => { preview = next })
    expect(edit.values).toEqual({ label: 'r1' })
    expect(edit.template.pageSettings.width).toBe(50)
    const band = edit.template.bands.find(b => b.enabled)!
    expect(band.type).toBe('detail')
    expect(band.height).toBe(50)
    band.elements.push({ ...createDefaultElement('el_1', 'textField', 0, 0, 45, 18), ...patternBinding('textField', 'label') })
    edit.preview(edit.template)
    expect(preview.templates![sheet.pattern!].detail).toBe(edit.template)
    expect(saved.templates).toBeUndefined()
    edit.apply(edit.template)
    const restored = await openComposition(saveComposition(saved))
    const book = await materializeComposition(restored, restored.data)
    for (const section of book.sections) {
        for (const r of [...section.records, ...section.furniture]) book.designs[r.design] = { elements: [], styles: [], fields: {} }
    }
    const doc = composePages(book, 'body')
    expect(doc.pages).toHaveLength(2)
    for (const page of doc.pages) {
        expect(JSON.stringify(page)).toContain('r0')
        expect(JSON.stringify(page)).toContain('r1')
    }
    const reopened = startPatternEdit(restored, sheet, 0, next => { saved = next }, next => { preview = next })
    reopened.template.bands.find(b => b.enabled)!.elements.length = 0
    expect(restored.templates![sheet.pattern!].detail!.bands.find(b => b.enabled)!.elements).toHaveLength(1)
    expect(patternBinding('image', 'photo')).toEqual({ source: '', sourceExpression: 'field.photo' })
    expect(patternBinding('barcode', 'sku')).toEqual({ expression: 'field.sku' })
    expect(patternBinding('textField', '単価')).toEqual({ expression: 'field.単価' })
    expect(patternBinding('textField', 'a + b')).toBeUndefined()
    expect(patternBinding('textField', 'a.b')).toBeUndefined()
    expect(patternBinding('textField', 'constructor')).toBeUndefined()
})

it('keeps unbound placement guides out of saved and printed data', async () => {
    const layout = emptyLayout(200, 300, 2, 3)
    const display = placementPreview(layout)
    expect(paginateComposition(display.data)[0].items).toHaveLength(6)
    const reopened = await openComposition(saveComposition(layout))
    expect(reopened.data.sections[0].records).toHaveLength(0)
    expect(paginateComposition(reopened.data)).toHaveLength(0)
    const rows = Array.from({ length: 7 }, (_, price) => ({ price, label: 'Row' + price }))
    const prototype = display.data.sections[0].records[0]
    const bound = await bindLayoutRows(reopened, 0, { rows }, prototype)
    expect(placementPreview(bound)).toBe(bound)
    expect(paginateComposition(bound.data).map(p => p.items.length)).toEqual([6, 1])
    expect(bound.data.sections[0].records[6].values.price).toBe(6)
    await expect(bindLayoutRows(layout, 0, [null], prototype)).rejects.toThrow()
})

it('rejects orphaned pattern edits before switching the document', async () => {
    const broken = await project()
    broken.templates = { missing: {} }
    await expect(openComposition(saveComposition(broken))).rejects.toThrow('Unknown pattern: missing')
})

it('restores shared native font dictionaries and original run bytes across designs', async () => {
    const run: PdfSourceTextRunDef = {
        font: {}, matrix: [1, 0, 0, 1, 0, 0], size: 12, horizontalScale: 1, charSpacing: 0, wordSpacing: 0,
        rise: 0, segments: [new Uint8Array([170, 67])],
    }
    const path: PathDef = { type: 'path', x: 0, y: 0, width: 10, height: 20, d: 'M0 0L1 1',
        pdfSourceVector: { textRun: run, definitions: [], instances: [] } }
    const design = { styles: [], fields: {}, elements: [path] }
    const { designs } = await unpackAssets(await packAssets({ designs: { a: design, b: design }, images: {} }))
    const a = (designs.a.elements[0] as PathDef).pdfSourceVector!.textRun!
    const b = (designs.b.elements[0] as PathDef).pdfSourceVector!.textRun!
    expect(a.font).toBe(b.font)
    expect(b.segments).toEqual(run.segments)
})

it('binds new data to the selected imported design without copying another row’s values', async () => {
    const original = await project()
    const prototype = original.data.sections[0].records[1]
    original.assets[0] = await packAssets({
        images: {}, designs: { [prototype.design]: { elements: [], styles: [], fields: { '0': 'label' } } },
    })
    const data = [{ label: 'A', price: 100, note: null }, { label: 'B' }]
    const next = await bindLayoutRows(original, 0, data, prototype)
    const again = await bindLayoutRows(next, 0, data, next.data.sections[0].records[0])
    expect(again.data).toEqual(next.data)
    expect(next.data.sections[0].records.map(r => r.design)).toEqual([prototype.design, prototype.design])
    await expect(bindLayoutRows(original, 0, [{}], prototype)).rejects.toThrow('Missing')
    await expect(bindLayoutRows(original, 0, null, prototype)).rejects.toThrow('Expected')
})

it('retains the assigned report and insertion page separately from page navigation', async () => {
    const original = await project()
    original.insertion = { before: 2, file: { workspace: 'work', path: 'chapter.report' } }
    const restored = await openComposition(saveComposition(original))
    expect(restored.insertion).toEqual(original.insertion)
    restored.data.sections[0].records.length = 1
    await expect(openComposition(saveComposition(restored))).rejects.toThrow('insertion outside')
})

it('resolves saved band dependencies from its own workspace and propagates invalid references', async () => {
    const file = { workspace: 'source', path: 'dir/root' }
    const root = createDefaultTemplate()
    const frame = createDefaultElement('box', 'frame', 0, 0, 45, 18)
    const child = createDefaultElement('child', 'subreport', 0, 0, 45, 18)
    child.templateExpression = "'inner'"
    frame.children.push(child)
    const detail = root.bands.find(b => b.type === 'detail')!
    detail.elements.push(frame)
    const inactive = { ...child, templateExpression: "'unused'" }
    root.bands.push({ ...detail, enabled: false, elements: [inactive] })
    root.bands.push({ ...detail, type: 'draft', elements: [inactive] })
    const open = [{ path: 'dir/live', template: createDefaultTemplate() }]
    const templates = await resolveReportDependencies(file, root, open, async (ws, path, template, expr, tabs) => {
        expect([ws, path, template, expr, tabs]).toEqual([file.workspace, file.path, root, "'inner'", open])
        return { valid: true, templates: [{ path: 'dir/inner', template: createDefaultTemplate() }] }
    })
    expect(templates.map(t => t.path)).toEqual(['dir/inner', 'dir/live'])
    expect(templates[1].template).toBe(open[0].template)
    await expect(resolveReportDependencies(file, root, [], async () =>
        ({ valid: false, templates: [], message: 'Missing dependency' }))).rejects.toThrow('Missing dependency')
})

it('shares mirrored margins only between cells with matching physical dimensions', () => {
    const a = sheet(0), b = sheet(1), c = sheet(2)
    a.master.margins = { left: 5, right: 10, top: 3, bottom: 3 }
    b.master.margins = { left: 10, right: 5, top: 3, bottom: 3 }
    c.master.margins = { left: 5, right: 10, top: 3, bottom: 25 }
    expect(assembleComposition([a, b]).sections).toHaveLength(1)
    expect(assembleComposition([a, c]).sections).toHaveLength(2)
})

it('keeps area edits independent when splitting an existing repeating pattern', async () => {
    let layout = emptyLayout(480, 200, 4, 2)
    const original = paginateComposition(placementPreview(layout).data)[0]
    const edit = startPatternEdit(layout, original, 0, next => { layout = next }, () => {})
    edit.template.name = 'original'
    edit.apply(edit.template)
    const a = { ...compositionAreas(layout, 'pattern1')[0], rows: 1, height: 100 }
    layout = setCompositionAreas(layout, 'pattern1', [a,
        { ...a, y: 100, id: 'B', columns: 3, source: { type: 'continue', from: 'A' } }])
    const sheet = paginateComposition(placementPreview(layout).data)[0]
    const second = startPatternEdit(layout, sheet, 5, next => { layout = next }, () => {})
    expect(second.template.pageSettings.width).toBe(160)
    second.template.name = 'modified'
    second.apply(second.template)
    const restored = await openComposition(saveComposition(layout))
    const pairs = restored.templates!.pattern1.areas!
    expect(pairs.A.detail!.name).toBe('original')
    expect(pairs.B.detail!.name).toBe('modified')
    expect(restored.data.sections[0].records).toEqual([])
})

it('edits a shared element from any of ten placements and keeps all ten records free of elements', async () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ label: 'price' + (i + 1) }))
    let layout = await bindLayoutRows(emptyLayout(480, 120, 4, 2), 0, rows, { design: 'blank', values: {} })
    const update = (next: CompositionProject) => { layout = next }
    for (const n of [5, 9, 0]) {
        const sheet = paginateComposition(layout.data)[Math.floor(n / 8)]
        const edit = await openPatternEdit(layout, sheet, n % 8, update, () => {})
        expect(edit.values).toEqual(rows[n])
        expect(patternUsage(paginateComposition(layout.data), sheet, n % 8)).toEqual({ count: 10, pages: 2 })
        const band = edit.template.bands.find(b => b.enabled)!
        if (n === 5) band.elements.push({ ...createDefaultElement('el_1', 'textField', 0, 0, 60, 15), expression: 'field.label' })
        expect(band.elements).toHaveLength(1)
        band.elements[0].x += 5
        edit.apply(edit.template)
        layout = await openComposition(saveComposition(layout))
    }
    expect(layout.data.sections[0].records).toEqual(rows.map(values => ({ design: 'blank', values })))
    expect(Object.keys(layout.templates!)).toEqual(['pattern1'])
    const positions: number[] = []
    JSON.stringify((await composeProject(layout, 'body')).pages, (key, node) => {
        if (typeof node?.text === 'string' && node.text.startsWith('price')) positions.push(node.x)
        return node
    })
    expect(positions).toEqual(Array(10).fill(15))
})

it('edits and removes imported fields once for the whole pattern, retaining unedited artwork', async () => {
    const original = { width: 100, height: 50, styles: [], images: {}, elements: [0, 1].map(i => ({
        type: 'frame', x: i * 50, y: 0, width: 50, height: 50, elements: [
            { type: 'staticText', x: 2, y: 1, width: 42, height: 12, text: 'name' + i },
            { type: 'staticText', x: 2, y: 16, width: 42, height: 12, text: 'amount' + i },
            { type: 'staticText', x: 2, y: 31, width: 42, height: 12, text: 'note' + i },
        ],
    })) } as ImportedPage
    const source = extractCompositionPage(original, plan, '0')
    let layout = emptyLayout(100, 50, 2, 1)
    layout.data.sections[0] = { pattern: 'pattern1', records: source.records, furniture: [source.furniture] }
    layout.assets = [await packAssets({ designs: source.designs, images: {} })]
    layout.audit = [(await project()).audit[0]]
    const sheet = paginateComposition(layout.data)[0]
    const update = (next: CompositionProject) => { layout = next }
    const edit = await openPatternEdit(layout, sheet, 1, update, () => {})
    const band = edit.template.bands.find(b => b.enabled)!
    expect(band.elements.map(el => el.x)).toEqual([2, 2, 2])
    expect(edit.source!(edit.template).nativeIds.size).toBe(3)
    band.elements[1].x = 6
    band.elements.pop()
    expect(edit.source!(edit.template).nativeIds.size).toBe(1)
    edit.apply(edit.template)
    layout = await openComposition(saveComposition(layout))
    expect(layout.templates!.pattern1.detail!.bands.find(b => b.enabled)!.elements).toHaveLength(1)
    const result = JSON.stringify((await composeProject(layout, 'body')).pages)
    for (let i = 0; i < 2; i++) {
        expect(result).toContain('name' + i)
        expect(result.split('amount' + i)).toHaveLength(2)
        expect(result).not.toContain('note' + i)
    }
    const reopened = await openPatternEdit(layout, sheet, 0, update, () => {})
    expect(reopened.template.bands.find(b => b.enabled)!.elements.map(el => el.x)).toEqual([2, 6])
})

it('selects the correct shared pattern on a page containing the end of one list and the start of another', async () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ label: 'entry' + (i + 1) }))
    const first = await bindLayoutRows(emptyLayout(480, 120, 4, 2), 0, rows, { design: 'blank', values: {} })
    let layout = await insertCompositionSection(first, 0, { columns: 3, rows: 3, start: 'after', gap: 8 }, rows.slice(0, 5))
    const pages = paginateComposition(layout.data)
    const update = (next: CompositionProject) => { layout = next }
    expect(patternUsage(pages, pages[1], 0)).toEqual({ count: 10, pages: 2 })
    expect(patternUsage(pages, pages[1], 2)).toEqual({ count: 5, pages: 2 })
    const edit = await openPatternEdit(layout, pages[1], 2, update, () => {})
    expect(edit.template.pageSettings.width).toBe(160)
    edit.template.name = 'second'
    edit.apply(edit.template)
    const after = await openComposition(saveComposition(layout))
    expect(after.templates!.pattern1).toBeUndefined()
    expect((await openPatternEdit(after, pages[2], 0, update, () => {})).template.name).toBe('second')
})


it('keeps the data binding and editable design when filters remove every placement', async () => {
    const layout = await bindLayoutRows(emptyLayout(420, 480, 2, 3), 0, [{ price: 450 }], { design: 'blank', values: {} })
    const section = layout.data.sections[0]
    section.rules = { flow: { filter: { expression: 'field.price > 500' } } }
    const pages = paginateComposition(layout.data)
    expect(hasCompositionRecords(section)).toBe(true)
    expect(hasPrintedItems(pages, 0)).toBe(false)
    expect(compositionDefinition(layout, 0, pages).items[0].record.values.price).toBe(450)
    delete section.rules.flow!.filter
    expect(hasPrintedItems(paginateComposition(layout.data), 0)).toBe(true)
})

it('maps a separate design sheet to its actual position on mixed and continued sheets', async () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ label: 'entry' + (i + 1) }))
    const first = await bindLayoutRows(emptyLayout(480, 120, 4, 2), 0, rows, { design: 'blank', values: {} })
    const layout = await insertCompositionSection(first, 0, { columns: 3, rows: 3, start: 'after', gap: 8 }, rows.slice(0, 9))
    const pages = paginateComposition(layout.data)
    const definition = compositionDefinition(layout, 1)
    expect(hasPrintedItems([pages[1]], 1)).toBe(true)
    expect(outputPosition(pages, 1, definition.items[0])).toEqual({ page: 2, index: 2 })
    expect(outputPosition(pages, 1, definition.items[8])).toEqual({ page: 3, index: 5 })
    expect(outputPosition(pages, 0, compositionDefinition(layout, 0).items[5])).toEqual({ page: 1, index: 5 })
    expect(patternUsage(pages, definition, 8)).toEqual({ count: 9, pages: 2 })
})

it('retains other area and section replacements in the editing underlay', async () => {
    const layout = emptyLayout(100, 100, 1, 2)
    layout.assets = [await packAssets({ images: {}, designs: { '0_cell': {
        fields: { '0': 'value' }, styles: [], elements: [{ type: 'staticText', x: 0, y: 0, width: 30, height: 10, text: 'native' }],
    } } })]
    const row = { design: '0_cell', values: { value: 2 } }
    layout.data.sections[0].records.push(row)
    layout.data.patterns.next = { ...layout.data.patterns.pattern1, areas: [
        { id: 'A', x: 0, y: 0, width: 50, height: 50, rows: 1, columns: 1, source: { type: 'main' } },
        { id: 'B', x: 50, y: 0, width: 50, height: 50, rows: 1, columns: 1, source: { type: 'continue', from: 'A' } },
    ] }
    layout.data.sections.push({ pattern: 'next', start: 'after', records: [row, { design: 'blank', values: {} }], furniture: [] })
    const replaced = { detail: ['value'] }
    layout.templates = { pattern1: { replaced }, next: { areas: { A: { replaced } } } }
    const sheet = paginateComposition(layout.data)[0]
    const edit = await openPatternEdit(layout, sheet, 2, () => {}, () => {})
    const { project } = edit.source!(edit.template)
    const book = await materializeComposition(project, project.data, sheet)
    expect(JSON.stringify(compositionPart(sheet, book, 'body').template)).not.toContain('native')
})

it('keeps empty sections editable without giving them a printed position', async () => {
    const project = emptyLayout(240, 120, 2, 2)
    project.data.sections.push({ pattern: 'pattern1', records: [{ design: 'blank', values: { name: 'second' } }], furniture: [] })
    const layout = await openComposition(saveComposition(project))
    const pages = paginateComposition(layout.data)
    expect(layout.data.sections.map(hasCompositionRecords)).toEqual([false, true])
    expect(compositionDefinition(layout, 0).items).toHaveLength(4)
    expect(pages).toHaveLength(1)
    expect(outputPosition(pages, 1)).toEqual({ page: 1, index: 0 })
    expect(() => outputPosition(pages, 0)).toThrow('no printed placements')
})

it('edits the report used by different pattern sizes and a standalone section without resizing its original paper', async () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ label: 'entry' + (i + 1) }))
    const first = await bindLayoutRows(emptyLayout(480, 120, 4, 2), 0, rows, { design: 'blank', values: {} })
    const layout = await insertCompositionSection(first, 0, { columns: 3, rows: 3, start: 'after', gap: 8 }, rows.slice(0, 5))
    const template = createDefaultTemplate()
    template.pageSettings = { ...template.pageSettings, size: 'custom', width: 120, height: 60, marginLeft: 0, marginRight: 0, marginTop: 0, marginBottom: 0 }
    for (const band of template.bands) {
        band.enabled = band.type === 'detail'
        if (band.enabled) band.height = 60
    }
    layout.templates = { pattern1: { detail: template } }
    const shared = bindLayoutReport(pageLayoutFromComposition(layout), 'pattern2', undefined, 'detail', 'report1')
    const parent = insertLayoutReport(shared, 2, 'report1', { rows: rows.slice(0, 1) })
    const view = layoutComposition(parent)
    const { pages } = await composePageLayout(parent, 'body')
    const sheets = pages.flatMap(page => page.kind === 'pattern' ? [page.sheet] : [])
    expect(patternUsage(sheets, sheets[1], 2, parent.layout, pages)).toEqual({ count: 16, pages: 4 })
    let updated = parent
    const edit = await openPatternEdit(view, sheets[1], 2, next => { updated = pageLayoutFromComposition(next, parent) }, () => {})
    expect(edit.template.pageSettings.height).toBe(40)
    edit.template.name = 'Shared definition'
    edit.apply(edit.template)
    const saved = await openPageLayout(savePageLayout(updated))
    expect(saved.layout.reports.report1).toMatchObject({ name: 'Shared definition', pageSettings: { width: 120, height: 60 } })
    const result = layoutComposition(saved)
    expect(result.templates!.pattern2.detail).toBe(result.templates!.pattern1.detail)
    expect(result.templates!.pattern1.detail!.bands.find(b => b.type === 'detail')!.height).toBe(60)
})

it('keeps usage counts independent of smaller shared frames when editing an unbound definition', () => {
    const project = emptyLayout(300, 120, 2, 1)
    const first = project.data.sections[0]
    project.data.sections.push({ ...first, offset: { x: 0, y: 0, endX: -40, endY: -10 },
        records: [{ design: 'blank', values: { title: 'other' } }] })
    const definition = compositionDefinition(project, 0)
    const printed = paginateComposition(project.data)
    expect(patternUsage(printed, definition, 0)).toEqual({ count: 1, pages: 1 })
    expect(patternEditUsage(printed, definition, 0).limit).toEqual({ width: 130, height: 110 })
    expect(patternEditUsage(printed, printed[0], 0).limit).toBeUndefined()
})

it('counts only placements that edit the same report after reusing or duplicating a pattern', async () => {
    const input = [{ label: 'A' }, { label: 'B' }]
    const base = await bindLayoutRows(emptyLayout(200, 100, 2, 1), 0, input, { design: 'blank', values: {} })
    base.templates = { pattern1: { detail: createDefaultTemplate() } }
    const first = pageLayoutFromComposition(base)
    const settings = { start: 'page', gap: 0, patternId: 'pattern1' } as const
    const id = first.layout.patterns.pattern1.reports!.detail!
    const linked = insertLayoutPattern(first, 1, { ...settings, mode: 'duplicate', copyReports: [] }, input)
    const separate = insertLayoutPattern(linked, 2, { ...settings, mode: 'duplicate', copyReports: [id] }, input)
    const reused = insertLayoutPattern(separate, 3, { ...settings, mode: 'reuse' }, input)
    const restored = await openPageLayout(savePageLayout(reused))
    const pages = paginateComposition(layoutComposition(restored).data)
    expect(patternUsage(pages, pages[3], 0, restored.layout)).toEqual({ count: 6, pages: 3 })
    expect(patternUsage(pages, pages[1], 1, restored.layout)).toEqual({ count: 6, pages: 3 })
    expect(patternUsage(pages, pages[2], 0, restored.layout)).toEqual({ count: 2, pages: 1 })
})

it('edits one conditional report on the second sheet and keeps both occurrences linked after saving', async () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ label: 'entry' + (i + 1), featured: i === 0 || i === 9 }))
    const source = await bindLayoutRows(emptyLayout(480, 120, 4, 2), 0, rows, { design: 'blank', values: {} })
    const parent = pageLayoutFromComposition(source)
    const section = parent.layout.sections[0]
    if (section.kind !== 'pattern') throw new Error('Expected a pattern')
    const template = createDefaultTemplate()
    template.name = 'Featured'
    template.pageSettings = { ...template.pageSettings, size:'custom', width:120, height:60, marginLeft:0, marginRight:0, marginTop:0, marginBottom:0 }
    for (const band of template.bands) {
        band.enabled = band.type === 'detail'
        if (band.enabled) band.height = 60
    }
    parent.layout.reports.featured = template
    section.rules = {flow:{details:[{when:{field:'featured',op:'eq',value:true},report:'featured'}]}}
    const project = layoutComposition(parent)
    const pages = paginateComposition(project.data)
    expect(patternUsage(pages,pages[1],1,parent.layout)).toEqual({count:2,pages:2})
    const edit = await openPatternEdit(project,pages[1],1,()=>{},()=>{})
    expect(edit.template.name).toBe('Featured')
    edit.template.name = 'Shared'
    const changed = pageLayoutFromComposition(edit.compose(edit.template),parent)
    const restored = await openPageLayout(savePageLayout(changed))
    expect(restored.layout.version).toBe(3)
    const result = layoutComposition(restored)
    const printed = paginateComposition(result.data)
    expect(printed.flatMap(s=>s.items.map(i=>i.record.values.label))).toEqual(rows.map(r=>r.label))
    expect((await openPatternEdit(result,printed[0],0,()=>{},()=>{})).template.name).toBe('Shared')
    expect(printed[0].items[1].record.report).toBeUndefined()
    expect(Object.keys(restored.layout.reports)).toEqual(['featured'])
})
