import { parseExpressionSource, validateExpressionSource } from 'tsreport-core'

// Work on the numeric expression, retaining grouping within the calculation.
export function amountSource(value: string): string | undefined {
    let source = value.trim()
    if (!source || validateExpressionSource(source)) return
    for (;;) {
        while (source.startsWith('(') && source.endsWith(')')) {
            const inner = source.slice(1, -1).trim()
            if (validateExpressionSource(inner)) break
            source = inner
        }
        const { ast } = parseExpressionSource(source)
        if (ast.type === 'call' && ast.callee.type === 'identifier' && ast.callee.name === 'format') {
            const pattern = source.match(/,\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*\)$/)
            if (!pattern || ast.arguments.length !== 2) return
            source = source.slice(source.indexOf('(') + 1, pattern.index).trim()
        } else if (ast.type === 'binary' && ast.operator === '+' && ast.right.type === 'literal'
                && typeof ast.right.value === 'string' && ast.right.value.trim() === '円') {
            source = source.slice(0, source.lastIndexOf('+')).trim()
        } else {
            return source
        }
    }
}
