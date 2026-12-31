import { expect, it } from 'vitest'
import { bindLayoutRows, layoutComposition, openPageLayout, pageLayoutFromComposition, paginateComposition, savePageLayout } from 'tsreport-core'
import { emptyLayout } from '@/lib/common/report/composition'
import { changePrintValue, parameterKind } from '@/app/[lang]/editor/print_values'
import { ruleExpressionError } from '@/app/[lang]/editor/rule_expression'

async function sample() {
    const rows = [800, 700, 600, 850, 900, 950, 1000, 1050, 300, 450].map((price, i) => ({ price, stock: i === 7 ? 0 : 2 }))
    const filled = await bindLayoutRows(emptyLayout(420, 480, 2, 3), 0, rows, { design: 'blank', values: {} })
    const doc = pageLayoutFromComposition(filled)
    doc.layout.version = 3
    const section = doc.layout.sections[0]
    if (section.kind !== 'pattern') throw new Error('Expected a pattern')
    section.rules = { flow: {
        parameterTypes: { minPrice: { type: 'number', required: true }, optional: { type: 'boolean' } },
        parameters: { minPrice: 800, label: 'a', include: true },
        filter: { expression: 'field.stock > 0 && field.price >= param.minPrice' },
    } }
    return { doc, section }
}

it('updates filtered pages for the current preview and the saved layout without changing the source rows', async () => {
    const { doc } = await sample()
    const empty = changePrintValue(doc,0,'minPrice',9999)
    const expanded = changePrintValue(empty,0,'minPrice',600)
    const saved = await openPageLayout(savePageLayout(expanded))
    const counts = [doc,empty,expanded,saved].map(source => paginateComposition(layoutComposition(source).data).map(sheet => sheet.items.length))
    expect(counts).toEqual([[5],[],[6,1],[6,1]])
    expect(expanded.datasets).toBe(doc.datasets)
})

it('keeps values independent across repeated patterns and preserves explicit false, zero and optional removal', async () => {
    const { doc, section } = await sample()
    doc.layout.sections.push({ ...section, id: 'second' })
    const edited = changePrintValue(changePrintValue(doc,1,'minPrice',0),1,'optional',false)
    expect(edited.layout.sections[0]).toBe(section)
    expect(edited.layout.sections[1]).toMatchObject({rules:{flow:{parameters:{minPrice:0, optional:false}}}})
    const cleared = changePrintValue(edited,1,'optional',undefined).layout.sections[1]
    if (cleared.kind !== 'pattern') throw new Error('Expected a pattern')
    const flow = cleared.rules!.flow!
    expect(Object.hasOwn(flow.parameters!, 'optional')).toBe(false)
    expect(['minPrice','label','include','optional'].map(key => parameterKind(flow,key))).toEqual(['number','string','boolean','boolean'])
})

it('rejects blank expressions without losing valid string literals', () => {
    for (const value of ['', ' ', '　', ' 　 ']) {
        expect(ruleExpressionError(value,true)).toBe('式を入力してください。')
        expect(ruleExpressionError(value,false)).toBe('Enter an expression.')
    }
    expect(ruleExpressionError('  " "  ',true)).toBeUndefined()
    expect(ruleExpressionError('field.stock > 0 && field.price >= param.minPrice',true)).toBeUndefined()
})
