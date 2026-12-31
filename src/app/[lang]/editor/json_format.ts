import { isolateHistory } from '@codemirror/commands'
import { jsonLanguage } from '@codemirror/lang-json'
import type { EditorView } from '@codemirror/view'

type WhitespaceChange = { from: number; to: number; insert: string }

// Only the gaps between tokens change. Numeric literals, escaped strings and duplicate keys keep their original spelling.
export function jsonFormatChanges(text: string): WhitespaceChange[] {
    const cursor = jsonLanguage.parser.parse(text).cursor()
    const changes: WhitespaceChange[] = []
    const lines = ['\n']
    let depth = 0
    let end = 0
    let previous = ''
    while (cursor.next()) {
        if (cursor.type.isError) return []
        const token = cursor.name
        if (token === 'Object' || token === 'Array' || token === 'Property') continue
        const close = token === '}' || token === ']'
        const opened = previous === '{' || previous === '['
        if (close) depth--
        const insert = close && opened ? '' : close || opened || previous === ',' ? lines[depth] : previous === ':' ? ' ' : ''
        if (cursor.from - end !== insert.length || !text.startsWith(insert, end)) {
            changes.push({ from: end, to: cursor.from, insert })
        }
        if (token === '{' || token === '[') {
            depth++
            if (depth === lines.length) lines.push(lines[depth - 1] + '  ')
        }
        end = cursor.to
        previous = token
    }
    if (end < text.length) changes.push({ from: end, to: text.length, insert: '' })
    return changes
}

export function formatJson(text: string): string {
    const changes = jsonFormatChanges(text)
    if (!changes.length) return text
    let formatted = ''
    let end = 0
    for (const { from, to, insert } of changes) {
        formatted += text.slice(end, from) + insert
        end = to
    }
    return formatted + text.slice(end)
}

export function formatJsonView(view: EditorView): void {
    if (view.compositionStarted || view.state.readOnly) return
    const edits = jsonFormatChanges(view.state.doc.toString())
    if (!edits.length) return
    const changes = view.state.changes(edits)
    view.dispatch({
        changes,
        selection: view.state.selection.map(changes, 1),
        annotations: isolateHistory.of('full'),
        userEvent: 'format.json',
    })
}
