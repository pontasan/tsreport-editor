import { describe, expect, it } from 'vitest'
import { evaluateScopedExpression } from 'tsreport-core'
import { amountSource } from '../src/app/[lang]/editor/amount_source'

describe('currency examples in the expression help', () => {
    it.each([
        ['field.price', '1,250'],
        ['(field.price + "円")', '1,250'],
        ['((field.price * 2) + "円")', '2,500'],
        ['(field.price) + (field.tax)', '1,375'],
        ['(field.price + field.tax) * 2', '2,750'],
        ['(format(field.price, "¥#,##0"))', '1,250'],
        ['format(field.price, "#,##0") + "円"', '1,250'],
        ["format((field.price + field.tax), '0円')", '1,375'],
        ['field.tax > 0 ? field.price + field.tax : field.price', '1,375'],
    ])('applies a single format to %s', (value, expected) => {
        const source = amountSource(value)
        expect(source).toBeDefined()
        const expression = 'format(' + source + ', "#,##0")'
        expect(evaluateScopedExpression(expression, { field: { price: 1250, tax: 125 } })).toBe(expected)
        expect(amountSource(expression)).toBe(source)
    })
    it.each(['', 'field.', '(field.price +', 'format(field.price, param.pattern)'])('does not rewrite %s', value => {
        expect(amountSource(value)).toBeUndefined()
    })
})
