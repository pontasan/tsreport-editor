import { parseExpressionSource, validateExpressionSource, type CatalogRules, type ExpressionAstNode, type LayoutFlow } from 'tsreport-core'
import { jsonLanguage } from '@codemirror/lang-json'

type JsonIssue = { message: string; offset?: number }

function syntaxIssue(text: string, ja: boolean): JsonIssue {
    let offset: number | undefined
    jsonLanguage.parser.parse(text).iterate({
        enter(node) {
            if (offset !== undefined) return false
            if (node.type.isError) offset = node.from
        }
    })
    if (offset === undefined) return { message: ja ? 'JSONの書式を確認してください。' : 'Check the JSON syntax.' }
    const before = text.slice(0, offset)
    const line = before.split('\n').length
    const column = offset - before.lastIndexOf('\n')
    const location = ja ? line + '行' + column + '列　' : 'Line ' + line + ', column ' + column + '. '
    const at = text.slice(offset)
    let reason = ja ? 'JSONの書式を確認してください。' : 'Check the JSON syntax.'
    if (/^[“”‘’＂＇]/.test(at) || /^"[^"\n]*[“”＂]/.test(at)) {
        reason = ja ? '全角・曲線の引用符を半角の二重引用符（"）に置き換えてください。' : 'Replace full-width or curly quotation marks with straight double quotes (").'
    } else if (at.startsWith("'") || /^[^\s"{}[\],:]+\s*:/.test(at)) {
        reason = ja ? '項目名と文字列は半角の二重引用符（"）で囲んでください。' : 'Use double quotes (") around keys and strings.'
    } else if (/,\s*$/.test(before) && /^[}\]]/.test(at)) {
        reason = ja ? '最後のカンマを削除してください。' : 'Remove the trailing comma.'
    }
    return { message: location + reason, offset }
}

export function readJson(text: string, ja: boolean): { value: unknown } | JsonIssue {
    if (!text.trim()) return { message: ja ? 'JSONを入力してください。' : 'Enter JSON data.' }
    try {
        return { value: JSON.parse(text) }
    } catch (error) {
        if (error instanceof SyntaxError) return syntaxIssue(text, ja)
        throw error
    }
}

export function jsonBindingIssue(text: string, ja: boolean): JsonIssue | undefined {
    const parsed = readJson(text, ja)
    if ('message' in parsed) return parsed
    return jsonRowsIssue(parsed.value, ja)
}

export function jsonRowsIssue(value: unknown, ja: boolean): JsonIssue | undefined {
    const rows = value && typeof value === 'object' && 'rows' in value ? value.rows : value
    if (!Array.isArray(rows)) return { message: ja ? '配列、または rows に配列を持つJSONを入力してください。' : 'Enter an array or an object with a rows array.' }
    if (!rows.length) return { message: ja ? '配列にデータを1件以上追加してください。' : 'Add at least one record to the array.' }
    const invalid = rows.findIndex(row => !row || typeof row !== 'object' || Array.isArray(row))
    if (invalid >= 0) return { message: ja ? (invalid + 1) + '件目をオブジェクトにしてください。' : 'Record ' + (invalid + 1) + ' must be an object.' }
}

function record(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

// The rule form consumes records and lists. Core checks their references and evaluates the rules.
export function readRulesJson(text: string, ja: boolean): { rules: CatalogRules } | JsonIssue {
    const parsed = readJson(text, ja)
    if ('message' in parsed) return parsed
    const { value } = parsed
    function invalid(key: string) {
        return {
            message: ja ? key + ' の書式を確認してください。' : 'Check the format of ' + key + '.',
            offset: Math.max(0, text.indexOf('"' + key.split('.').pop() + '"')),
        }
    }
    if (!record(value)) return { message: ja ? '組版規則は { } で囲んだオブジェクトにしてください。' : 'Enter the rules as a JSON object in braces.', offset: 0 }
    const { flow } = value
    for (const key of ['filter','sort','group','reference','height']) if (key in value && !record(value[key])) return invalid(key)
    if ('variants' in value && (!Array.isArray(value.variants) || !value.variants.every(record))) return invalid('variants')
    for (const key of ['required','images']) if (key in value && (!Array.isArray(value[key]) || !value[key].every(v=>typeof v==='string'))) return invalid(key)
    if ('flow' in value) {
        if (!record(flow)) return invalid('flow')
        for (const key of ['calculate','parameters','parameterTypes','filter','insert','fitText']) {
            if (key in flow && !record(flow[key])) return invalid('flow.'+key)
        }
        for (const key of ['groups','sort','details','pages','fitReports']) {
            if (key in flow && (!Array.isArray(flow[key]) || !flow[key].every(record))) return invalid('flow.'+key)
        }
        for (const key of ['sum','pageFields']) {
            if (key in flow && (!Array.isArray(flow[key]) || !flow[key].every(v=>typeof v==='string'))) return invalid('flow.'+key)
        }
        if (record(flow.calculate) && Object.values(flow.calculate).some(v=>typeof v!=='string')) return invalid('flow.calculate')
        if (record(flow.parameterTypes) && !Object.values(flow.parameterTypes).every(record)) return invalid('flow.parameterTypes')
    }
    return { rules: value as CatalogRules }
}

// Explain an evaluation failure without rejecting optional fields that Core evaluates successfully.
export function missingRuleReferences(flow: LayoutFlow, rows: readonly { values: object }[]): string[] {
    const missing = new Set<string>()
    function visit(node: ExpressionAstNode): void {
        switch (node.type) {
            case 'member': {
                if (node.object.type !== 'identifier') return visit(node.object)
                const scope = node.object.name
                const key = node.property
                if (scope === 'param') {
                    if (!Object.hasOwn(flow.parameters ?? {},key)) missing.add('param.'+key)
                } else if (['field','previous','next'].includes(scope) && rows.length &&
                    !Object.hasOwn(flow.calculate ?? {},key) && !rows.some(row=>Object.hasOwn(row.values,key))) missing.add(scope+'.'+key)
                break
            }
            case 'call': node.arguments.forEach(visit); break
            case 'unary': visit(node.argument); break
            case 'binary': visit(node.left); visit(node.right); break
            case 'conditional': visit(node.test); visit(node.consequent); visit(node.alternate); break
        }
    }
    function expression(value: unknown) {
        if (typeof value === 'string' && !validateExpressionSource(value)) visit(parseExpressionSource(value).ast)
    }
    function condition(value: unknown) {
        if (!record(value)) return
        if (Array.isArray(value.all)) value.all.forEach(condition)
        else if (Array.isArray(value.any)) value.any.forEach(condition)
        else if ('not' in value) condition(value.not)
        else expression(value.expression)
    }
    Object.values(flow.calculate ?? {}).forEach(expression)
    condition(flow.filter)
    for (const item of flow.pages ?? []) if (!item.disabled) condition(item.when)
    for (const item of flow.details ?? []) if (!item.disabled) condition(item.when)
    return Array.from(missing)
}
