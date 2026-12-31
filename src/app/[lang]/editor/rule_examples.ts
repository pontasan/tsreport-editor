import { evaluateScopedExpression, type LayoutFlow } from 'tsreport-core'
type Scope = 'filter' | 'page' | 'record' | 'formula'

export function ruleExamples(ja: boolean, scope: Scope, samples: ReadonlyMap<string, unknown>, flow: LayoutFlow) {
    const examples: { name: string; value: string; result: string }[] = []
    const fields = Array.from(samples).filter(([key]) => /^[a-zA-Z_]\w*$/.test(key) && !Object.hasOwn(flow.calculate ?? {}, key))
    const number = fields.find(([, value]) => typeof value === 'number')
    const text = fields.find(([, value]) => typeof value === 'string' && value.length > 0 && value.length <= 32)
    const flag = fields.find(([, value]) => typeof value === 'boolean')
    const parameters = Object.entries(flow.parameters ?? {}).filter(([k]) => /^[a-zA-Z_]\w*$/.test(k))
    const parameter = parameters.find(([, value]) => typeof value === 'number')
    const compare = parameters.find(([, value]) => typeof value === 'boolean')
    const context = { field: Object.fromEntries(fields), param: flow.parameters }
    function add(name: string, value: string, result: string) { examples.push({ name, value, result }) }
    if (scope === 'formula') {
        if (number) {
            const key = 'field.' + number[0]
            const n = Number(number[1])
            add(ja ? '各行の値' : 'Current value', key, String(n))
            const round = 'round(' + key + ' * 1.1)'
            add(ja ? '10% 加算して四捨五入' : 'Add 10% and round', round, n + ' → ' + evaluateScopedExpression(round, context, { strictScalars: true }))
            if (parameter) {
                add(ja ? '指定額を加算' : 'Add a parameter', key + ' + param.' + parameter[0],
                    n + ' + ' + parameter[1] + ' → ' + evaluateScopedExpression(key + ' + param.' + parameter[0], context, { strictScalars: true }))
            }
        }
        if (text) add(ja ? '文字をそのまま使う' : 'Use the text', 'field.' + text[0], String(text[1]))
        if (flag) add(ja ? '表示を切り替える' : 'Choose a label', 'field.' + flag[0] + ' ? "✓" : "–"', flag[1] ? '✓' : '–')
        if (parameter) add(ja ? '印刷時の値を使う' : 'Use a shared value', 'param.' + parameter[0], String(parameter[1]))
        if (!examples.length) add(ja ? '単価 × 数量' : 'Price × quantity', '800 * 3', '2400')
    } else {
        if (scope === 'page' || scope === 'record') {
            add(ja ? '2ページ目以降で残り2件以下' : 'Last two after page 1', 'page > 1 && remaining <= 2', ja ? '2ページ目・残り1件 → 対象' : 'Page 2, 1 left → yes')
            add(ja ? '左ページ' : 'Left pages', 'side === "left"', ja ? '2、4、6ページ…' : 'Pages 2, 4, 6…')
        }
        if (scope === 'record') add(ja ? '複数列で空きが1枠' : 'One slot left in a grid', 'columns > 1 && freeCells === 1', ja ? '2列・空き1枠 → 対象' : '2 columns, 1 free → yes')
        if (compare) add(ja ? '印刷時の値が有効' : 'Parameter enabled', 'param.' + compare[0] + ' === true', String(compare[1]))
        if (flag && compare) {
            const eq = 'field.' + flag[0] + ' === param.' + compare[0]
            add(ja ? '印刷時の値と一致' : 'Matches a parameter', eq, flag[1] + ' === ' + compare[1] + ' → ' + evaluateScopedExpression(eq, context, { strictScalars: true }))
        }
        if (number && parameter) {
            const ge = 'field.' + number[0] + ' >= param.' + parameter[0]
            add(ja ? '指定値以上' : 'At least the parameter', ge, number[1] + ' ≥ ' + parameter[1] + ' → ' + evaluateScopedExpression(ge, context, { strictScalars: true }))
        }
        if (number) add(ja ? '指定した数値以上' : 'At least a value', 'field.' + number[0] + ' >= ' + number[1], number[0] + ' = ' + number[1] + ' → true')
        if (flag) add(ja ? '有効なものだけ' : 'Enabled only', 'field.' + flag[0] + ' === true', flag[0] + ' = ' + flag[1] + ' → ' + flag[1])
        if (text) add(ja ? '文字が一致' : 'Match text', 'field.' + text[0] + ' === ' + JSON.stringify(text[1]), text[0] + ' = ' + text[1] + ' → true')
    }
    return examples
}
