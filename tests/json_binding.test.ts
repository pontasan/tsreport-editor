import { expect, it } from 'vitest'
import { jsonBindingIssue, missingRuleReferences, readRulesJson } from '@/app/[lang]/editor/json_binding'

it.each(['“', '”', '‘', '’', '＂', '＇'])('locates an invalid quotation mark %s in both editors', quote => {
    const json = '[\n  {"name":' + quote + 'A' + quote + '}\n]'
    expect(jsonBindingIssue(json, true)).toEqual({ message: expect.stringMatching(/2行11列.*半角/), offset: json.indexOf(quote) })
    expect(readRulesJson('{' + quote + 'flow' + quote + ':{}}', false)).toEqual({ message: expect.stringContaining('double quotes'), offset: 1 })
})

it('accepts quoted punctuation in valid JSON text', () => {
    expect(jsonBindingIssue('[{"name":"＂“A”＂"}]', true)).toBeUndefined()
})

it.each(['{', 'null', '[1]', '{"flow":[]}', '{"flow":{"details":[null]}}', '{"flow":{"parameterTypes":{"limit":null}}}',
    '{"flow":{"calculate":{"total":42}}}', '{"flow":{"sort":true}}', '{"flow":{"sum":[{}]}}', '{"variants":false}'])(
    'diagnoses malformed rules before updating the form %s', text => {
        expect(readRulesJson(text,true)).toHaveProperty('message')
    })

it('accepts the original rule data after correction', () => {
    const rules = { flow:{ filter:{expression:'field.price > param.minimum'}, parameters:{minimum:25} } }
    expect(readRulesJson(JSON.stringify(rules),false)).toEqual({ rules })
    expect(readRulesJson('{}',true)).toEqual({ rules:{} })
})

it('reports missing references without guessing from literals, disabled rules or sparsely populated fields', () => {
    const rows = [{values:{ name:'A' }}, {values:{ amount:99 }}]
    expect(missingRuleReferences({
        parameters:{ rate:1.1 },
        calculate:{ price:'round(field.amount * param.rate)', double:'field.price * param.factor' },
        filter:{ all:[{ expression:'field.name !== "field.fake"' },{not:{ expression:'field.unknown > 4' }}] },
        details:[{ when:{ expression:'field.no > 0' },disabled:true }],
        pages:[{ when:{expression:'param.factor > 1'},pattern:'b' }],
    }, rows)).toEqual(['param.factor','field.unknown'])
})
