import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { Font, TextMeasurer, bindLayoutRows, compositionDefinition, layoutComposition, openPageLayout, pageLayoutFromComposition, paginateComposition, savePageLayout } from 'tsreport-core'
import { emptyLayout, type PageAudit } from '@/lib/common/report/composition'
import { bindAreaFiles, changeLinkedSource, createSectionFiles, linkedRowIndex, renamedSources, linkSection, refreshLinkedData } from '@/app/[lang]/editor/layout_data_files'
import { jsonBindingIssue } from '@/app/[lang]/editor/json_binding'

const file = { workspace: 'own', path: 'products/data.json' }
const signal = new AbortController().signal

it('locates original JSON rows across pages, filtering, sorting, computed fields and duplicate values', async () => {
    const rows = [1, 10, 8, 8, 6, 4, 3, 2].map(price => ({ price }))
    const project = await bindLayoutRows(emptyLayout(480, 600, 2, 3), 0, { rows }, { design: 'blank', values: {} })
    const section = project.data.sections[0]
    const second = paginateComposition(project.data)[1]
    expect(linkedRowIndex(section.records, second.items[0].record)).toBe(6)
    section.rules = { sort: { field: 'price' }, flow: { filter: { expression: 'field.price > 1' }, calculate: { total: 'field.price * 2' } } }
    const pages = paginateComposition(project.data)
    expect(pages.flatMap(page => page.items.map(item => linkedRowIndex(section.records, item.record)))).toEqual([7, 6, 5, 4, 2, 3, 1])
    expect(linkedRowIndex(section.records, { design: 'blank', values: { price: 8 }, generated: true })).toBeUndefined()
})

it('remeasures wrapped rows before creating files and reopens the independent list with its own link', async () => {
    const bytes = readFileSync('app/[lang]/fonts/NotoSansJP-VariableFont_wght.ttf')
    const fonts = new Map([['F', new TextMeasurer(Font.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer))]])
    const doc = pageLayoutFromComposition(emptyLayout(300, 420, 1, 3))
    doc.layout.patterns.pattern1.areas = [
        { id: 'A', source: { type: 'main' }, x: 0, y: 0, width: 100, height: 200, rows: 2, columns: 1 },
        { id: 'B', source: { type: 'independent' }, x: 0, y: 200, width: 100, height: 200, rows: 2, columns: 1 },
    ]
    const section = doc.layout.sections[0]
    if (section.kind !== 'pattern') throw new Error('Expected a pattern')
    section.rules = { flow: { fitText: { field: 'name', fontId: 'F', fontSize: 12, inset: 10, padding: 3 } } }
    const project = layoutComposition(doc, {}, fonts)
    const names = ['コーヒー', '野菜とチーズが入った焼き立てのホットサンドイッチ']
    const notes = ['限定', '売り切れ', '季節限定']
    const events: string[] = []
    const inputs = {
        A: { value: names.map(name => ({ name })), file: { ...file, create: async () => { events.push('create A') } } },
        B: { value: notes.map(note => ({ note })), file: { ...file, path: 'notes.json', create: async () => { events.push('create B') } } },
    }
    const result = await bindAreaFiles(project, 0, inputs, async updated => {
        events.push('measure')
        return layoutComposition(pageLayoutFromComposition(updated, doc), {}, fonts)
    })
    expect(events).toEqual(['measure', 'measure'])
    const linked = linkSection(pageLayoutFromComposition(result.next, doc), 0, result.files)
    expect(structuredClone(linked.layout.dataFiles)).toEqual({ data1: file, data2: { ...file, path: 'notes.json' } })
    await createSectionFiles(result.files, signal, true)
    expect(events).toEqual(['measure', 'measure', 'create A', 'create B'])
    const saved = await openPageLayout(savePageLayout(linked))
    for (const layout of [result.next, layoutComposition(saved, {}, fonts)]) {
        const pages = paginateComposition(layout.data)
        const details = pages[0].items.filter(item => item.area === 'A')
        expect(details.map(item => item.record.values.name)).toEqual(names)
        expect(details[1].height).toBeGreaterThan(details[0].height)
        expect(pages.flatMap(page => page.items.filter(item => item.area === 'B').map(item => item.record.values.note))).toEqual(notes)
    }
})

it('does not create pending files on cancellation, duplicate paths or measurement errors', async () => {
    let writes = 0
    const input = { ...file, create: async () => { writes++ } }
    await expect(createSectionFiles({ main: input, areas: {} }, AbortSignal.abort(), true)).rejects.toThrow()
    await expect(createSectionFiles({ main: input, areas: { B: input } }, signal, true)).rejects.toThrow(/重複/)
    const project = emptyLayout(300, 420, 1, 3)
    project.data.patterns.pattern1.areas = [{ id: 'A', source: { type: 'main' }, x: 0, y: 0, width: 100, height: 200, rows: 2, columns: 1 }]
    await expect(bindAreaFiles(project, 0, { A: { value: [{ name: 'tea' }], file: input } },
        async () => { throw new Error('Cannot measure') })).rejects.toThrow('Cannot measure')
    expect(writes).toBe(0)
})

async function sample() {
    const blank = emptyLayout(420, 480, 2, 3)
    const prototype = compositionDefinition(blank, 0).items[0].record
    const filled = await bindLayoutRows(blank, 0, [{ name: 'hello' }, { name: 'hello2' }], prototype)
    return linkSection(pageLayoutFromComposition(filled), 0, { main: file, areas: {} })
}

it('keeps the link after every change, including duplicate values, full pages and a save cycle', async () => {
    let doc = await sample()
    for (const size of [1, 4, 2, 4, 4, 7, 3]) {
        const rows = Array.from({ length: size }, (_, i) => ({ name: i ? 'hello2' : 'hello' }))
        doc = await refreshLinkedData(doc, {}, async source => {
            expect(source).toEqual(file)
            return JSON.stringify(rows)
        }, async next => layoutComposition(next), signal)
        const project = layoutComposition(doc)
        expect(compositionDefinition(project, 0).items).toHaveLength(Math.min(size, 6))
        expect(paginateComposition(project.data).flatMap(page => page.items.map(i => i.record.values))).toEqual(rows)
        doc = await openPageLayout<PageAudit>(savePageLayout(doc))
        expect(Object.values(doc.layout.dataFiles!)).toEqual([file])
    }
})

it('does not publish an invalid or cancelled refresh', async () => {
    const doc = await sample()
    const load = (content: string, abort: AbortSignal) => refreshLinkedData(doc, {}, async () => content, async next => layoutComposition(next), abort)
    await expect(load('[', signal)).rejects.toThrow(SyntaxError)
    await expect(load('[]', signal)).rejects.toThrow()
    await expect(load('[{"name":"changed"}]', AbortSignal.abort())).rejects.toThrow()
    expect(layoutComposition(doc).data.sections[0].records).toHaveLength(2)
    const same = await load('{"rows":[{"name":"hello"},{"name":"hello2"}]}', signal)
    expect(same).toBe(doc)
})

it('distinguishes a quoting mistake from an invalid dataset', () => {
    const issue = jsonBindingIssue("[\n    {hoge: 'xx'}\n]", true)
    expect(issue?.message).toMatch(/2行6列.*二重引用符/)
    expect(issue?.offset).toBe(7)
    expect(jsonBindingIssue("[{\"hoge\":'xx'}]", false)?.message).toContain('double quotes')
    expect(jsonBindingIssue('[]', true)?.message).toContain('1件')
    expect(jsonBindingIssue('[{},null]', true)?.message).toContain('2件目')
    expect(jsonBindingIssue('[{"hoge":"xx"}]', true)).toBeUndefined()
    expect(jsonBindingIssue('{"rows":[{}]}', false)).toBeUndefined()
})

it('tracks only the affected file or directory and keeps the previous revision intact', async () => {
    const doc = await sample()
    expect(renamedSources(doc, {workspace:'own',path:'prod',renamedTo:'new'})).toBe(doc)
    expect(renamedSources(doc, {workspace:'other',path:'products',renamedTo:'new'})).toBe(doc)
    const renamed = renamedSources(doc, { workspace: 'own', path: 'products', renamedTo: 'food' })
    const moved = renamedSources(renamed, { workspace: 'own', path: 'food/data.json', renamedTo: 'food/menu.json' })
    const shared = renamedSources(moved, { workspace: 'own', path: '', renamedTo: 'team' })
    expect(Object.values(shared.layout.dataFiles!)).toEqual([{ workspace:'team', path:'food/menu.json' }])
    expect(Object.values(doc.layout.dataFiles!)).toEqual([file])
    expect(shared.datasets).toBe(doc.datasets)
})

it('can unlink explicitly while keeping every previously placed record and undoing without changing the source', async () => {
    const doc = await sample()
    const next = changeLinkedSource(doc, file)
    expect(next.layout.dataFiles).toBeUndefined()
    expect(next.datasets).toBe(doc.datasets)
    const saved = await openPageLayout<PageAudit>(savePageLayout(next))
    expect(saved.layout.dataFiles).toBeUndefined()
    expect(layoutComposition(saved).data.sections[0].records.map(r=>r.values)).toEqual([{name:'hello'},{name:'hello2'}])
    expect(Object.values(doc.layout.dataFiles!)).toEqual([file])
    const changed = changeLinkedSource(doc, file, {workspace:'other', path:'menu.json'})
    expect(Object.values(changed.layout.dataFiles!)).toEqual([{workspace:'other',path:'menu.json'}])
})

it('refreshes an initially empty main dataset in a named frame', async () => {
    const doc = pageLayoutFromComposition(emptyLayout(300, 420, 1, 3))
    doc.layout.patterns.pattern1.areas = [
        { id: 'A', source: { type: 'main' }, x: 0, y: 0, width: 100, height: 200, rows: 2, columns: 1 },
    ]
    const linked = linkSection(doc, 0, { main: file, areas: {} })
    const next = await refreshLinkedData(linked, {}, async () => '[{"name":"Tea"}]', async item => layoutComposition(item), signal)
    expect(layoutComposition(next).data.sections[0].records.map(r=>r.values)).toEqual([{name:'Tea'}])
})
