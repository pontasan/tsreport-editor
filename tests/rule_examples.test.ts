import { describe, expect, it } from 'vitest'
import { evaluateScopedExpression } from 'tsreport-core'
import { ruleExamples } from '../src/app/[lang]/editor/rule_examples'

const field = { amount: 16, inSeason: true, title: 'Spring "Menu"' }
const param = { increment: 2, seasonal: true }
const samples = new Map(Object.entries(field))
const context = { field, param, position: 2, page: 2, side: 'left', remaining: 1, columns: 2, freeCells: 1 }

describe('layout expression help', () => {
    it.each(['formula', 'filter', 'page', 'record'] as const)('offers executable %s examples in both languages', scope => {
        for (const ja of [true, false]) {
            const rows = ruleExamples(ja, scope, samples, { parameters: param })
            const expressions = rows.map(row => row.value)
            expect(expressions.some(s => s.includes('field.') && s.includes('param.'))).toBe(true)
            for (const { value } of rows) {
                const result = evaluateScopedExpression(value, context, { strictScalars: true })
                if (scope !== 'formula') expect(typeof result).toBe('boolean')
                if (scope === 'formula' || scope === 'filter') expect(value).not.toMatch(/page|remaining|columns|freeCells/)
                if (scope === 'page') expect(value).not.toMatch(/columns|freeCells/)
            }
        }
    })
    it('uses the supplied numeric field and parameter values and excludes the output name', () => {
        const flow = { parameters: param, calculate: { menuPrice: 'field.amount + param.increment' } }
        const rows = ruleExamples(true, 'formula', new Map(Object.entries({ menuPrice: 18, ...field })), flow)
        expect(rows.find(row => row.value === 'field.amount')?.result).toBe('16')
        expect(rows.find(row => row.value === 'param.increment')?.result).toBe('2')
        expect(rows.find(row => row.value === flow.calculate.menuPrice)?.result).toBe('16 + 2 → 18')
        expect(rows.some(row => row.value.includes('menuPrice'))).toBe(false)
    })
    it('does not insert missing names into an unbound rule', () => {
        for (const scope of ['filter','formula','page','record'] as const) {
            for (const { value } of ruleExamples(true, scope, new Map(), {})) expect(value).not.toMatch(/field\.|param\./)
        }
    })
})
