import { expect, it } from 'vitest'
import { compositionDefinition, layoutComposition, openPageLayout, pageLayoutFromComposition, savePageLayout } from 'tsreport-core'
import { bindLayoutRows, emptyLayout, validateComposition } from '@/lib/common/report/composition'
import { buildDesign, designFields, designRequest, prepareTarget } from '@/app/[lang]/editor/composition_design'
import { isDesignRequest } from '@/lib/common/report/design_request'

const item = { field: 'name', label: '', x: 10, y: 20, width: 170, height: 28, fontSize: 14, bold: true, color: '#234567' }
const page = {
    pageWidth: 595, pageHeight: 842, columns: 2, rows: 2, fields: ['name'],
    records: [{ values: ['one'] }, { values: ['two'] }], items: [item],
}

async function target() {
    const rows = Array.from({ length: 10 }, (_, i) => ({ name: 'Private' + i, price: i }))
    const project = await bindLayoutRows(emptyLayout(595, 842, 2, 4), 0, rows, { values: {}, design: 'blank' })
    const sheet = validateComposition(project)[1]
    return prepareTarget(project, sheet, 1, pageLayoutFromComposition(project).layout, new AbortController().signal)
}

it('sends only the common field schema and geometry, including when editing the last page', async () => {
    const source = await target()
    const request = designRequest('', source)
    expect(isDesignRequest(request)).toBe(true)
    expect(JSON.stringify(request)).not.toContain('Private')
    expect(isDesignRequest({ ...request, records: [] } as typeof request)).toBe(false)
    expect(isDesignRequest({ ...request, fields: [{ name: 'a', type: 'string', value: 'Private' }] } as typeof request)).toBe(false)
    expect(isDesignRequest({ kind: 'page', description: ' ' })).toBe(false)
    expect(designFields([{ values: { a: 1, b: {}, c: true } }, { values: { a: '1', c: false } }])).toEqual([{ name: 'c', type: 'boolean' }])
})

it('keeps one report for ten records and preserves existing placements across save and reopen', async () => {
    const source = await target()
    const addition = await buildDesign({ items: [item] }, 'default', source)
    expect(source.project.templates).toBeUndefined()
    const next = await buildDesign({ items: [{ ...item, y: 60, field: 'price' }] }, 'default', { ...source, project: addition.project })
    const saved = await openPageLayout(savePageLayout(pageLayoutFromComposition(next.project)))
    expect(Object.keys(saved.layout.reports)).toHaveLength(1)
    const project = layoutComposition(saved)
    expect(validateComposition(project).map(p => p.items.length)).toEqual([8, 2])
    const elements = project.templates!.pattern1.detail!.bands.find(b => b.type === 'detail')!.elements
    expect(elements.map(e => e.expression)).toEqual(['field.name', 'field.price'])
    expect(elements.every(e => e.shrinkToFit)).toBe(true)
})

it('builds a new editable layout from a page description with embedded rows and labels', async () => {
    const draft = await buildDesign({ ...page, items: [item, { ...item, field: '', y: 60, label: 'Price' }] }, 'default')
    expect(compositionDefinition(draft.project, 0).items.map(i => i.record.values.name)).toEqual(['one', 'two'])
    expect(draft.records).toEqual([{ name: 'one' }, { name: 'two' }])
})

it('rejects overlapping, malformed or out-of-bounds items, foreign expressions and inconsistent data', async () => {
    for (const change of [{ field: 'name + 1' }, { x: -1 }, { width: 800 }, { color: 'red' }, { fontSize: 0 }, { label: 'x' }]) {
        await expect(buildDesign({ ...page, items: [{ ...item, ...change }] }, 'default')).rejects.toThrow()
    }
    await expect(buildDesign({ ...page, items: [item, item] }, 'default')).rejects.toThrow()
    await expect(buildDesign({ ...page, columns: 0 }, 'default')).rejects.toThrow()
    await expect(buildDesign({ ...page, records: [{ values: [] }] }, 'default')).rejects.toThrow()
    await expect(buildDesign({ ...page, fields: ['constructor()'] }, 'default')).rejects.toThrow()
    const source = await target()
    source.artwork = [item]
    await expect(buildDesign({ items: [item] }, 'default', source)).rejects.toThrow()
})

it('only sends occupied boxes inside a shortened detail band', async () => {
    const source = await target()
    const draft = await buildDesign({ items: [item] }, 'default', source)
    const band = draft.project.templates!.pattern1.detail!.bands.find(b => b.type === 'detail')!
    band.height = 72
    source.artwork = [{ x: 0, y: 60, width: 15, height: 40 }, { x: 80, y: 75, width: 10, height: 5 }]
    const request = designRequest('', { ...source, project: draft.project })
    expect(isDesignRequest(request)).toBe(true)
    expect(request).toMatchObject({ height: 72, occupied: [
        { x: 0, y: 60, width: 15, height: 12 }, { x: 10, y: 20, width: 170, height: 28 },
    ] })
})
