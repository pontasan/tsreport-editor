import { expect, it } from 'vitest'
import { bindLayoutRows, compositionDefinition, openPageLayout, pageLayoutFromComposition, planRevision, revisionRecords, savePageLayout } from 'tsreport-core'
import { emptyLayout } from '@/lib/common/report/composition'
import { linkSection } from '@/app/[lang]/editor/layout_data_files'
import { applyRevision, revisionLinks } from '@/app/[lang]/editor/revision_panel'

async function sample() {
    const blank = emptyLayout(420, 480, 2, 3)
    const detail = compositionDefinition(blank, 0).items[0].record
    const filled = await bindLayoutRows(blank, 0, [{sku:'a', amount:42}, {sku:'b', amount:35}], detail)
    const doc = linkSection(pageLayoutFromComposition(filled), 0, {main:{workspace:'own',path:'items.json'}, areas:{}})
    const dataset = Object.keys(doc.layout.dataFiles!)[0]
    const plan = planRevision(doc,[{sku:'a',amount:57}],{fields:['sku'],datasets:[dataset],batch:'test'})
    return { doc, dataset, plan }
}

it('retains links when storing a baseline or keeping local values', async () => {
    const { doc, dataset, plan } = await sample()
    for (const decisions of [['defer','defer'],['keep','defer']] as const) {
        const links = revisionLinks(doc,plan,[...decisions])
        expect(links).toEqual([])
        const result = applyRevision(plan,[...decisions],links)
        expect(result.layout.dataFiles).toEqual(doc.layout.dataFiles)
        expect(revisionRecords(result.datasets,dataset)[0].values.amount).toBe(42)
    }
})

it('keeps updated values after save and reopen without changing the original link', async () => {
    const { doc, dataset, plan } = await sample()
    const links = revisionLinks(doc,plan,['accept','defer'])
    expect(links).toEqual([dataset])
    const result = applyRevision(plan,['accept','defer'],links)
    const reopened = await openPageLayout(savePageLayout(result))
    expect(reopened.layout.dataFiles).toBeUndefined()
    expect(revisionRecords(reopened.datasets,dataset)[0].values.amount).toBe(57)
    expect(doc.layout.dataFiles?.[dataset].path).toBe('items.json')
    expect(revisionRecords(doc.datasets,dataset)[0].values.amount).toBe(42)
})

it('detaches only datasets whose rows are replaced or vacated', async () => {
    const { doc, dataset, plan } = await sample()
    doc.datasets.other = []
    doc.layout.dataFiles!.other = {workspace:'own',path:'other.json'}
    const links = revisionLinks(doc,plan,['defer','vacate'])
    expect(links).toEqual([dataset])
    const result = applyRevision(plan,['defer','vacate'],links)
    expect(result.layout.dataFiles).toEqual({other:doc.layout.dataFiles!.other})
    expect(revisionRecords(result.datasets,dataset)[1].vacant).toBe(true)
})
