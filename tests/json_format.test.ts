import { describe, expect, it } from 'vitest'
import { EditorSelection, EditorState, Transaction, type TransactionSpec } from '@codemirror/state'
import { history, redo, undo, undoDepth } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'
import { formatJson, formatJsonView, jsonFormatChanges } from '@/app/[lang]/editor/json_format'

describe('formatJson', () => {
    it('indents nested containers and removes only redundant whitespace', () => {
        const text = '  {\r\n\t"rows" : [ { "a":true,"b": null }, { }, [  ] ], "display":false  }\n'
        const expected = '{\n  "rows": [\n    {\n      "a": true,\n      "b": null\n    },\n    {},\n    []\n  ],\n  "display": false\n}'
        expect(formatJson(text)).toBe(expected)
        expect(jsonFormatChanges(expected)).toEqual([])
        expect(formatJson(expected)).toBe(expected)
    })

    it('preserves duplicate keys, property order, numeric precision and escapes', () => {
        const original = String.raw`{"30":900719925474099312345,"2":-0,"2":1.23000E+400,"a\"b":" \t,}{[] \/ \u000a \\n 🐟 ", "\u0041":-1.20e-01}`
        const result = formatJson(original)
        expect(result).toBe(String.raw`{
  "30": 900719925474099312345,
  "2": -0,
  "2": 1.23000E+400,
  "a\"b": " \t,}{[] \/ \u000a \\n 🐟 ",
  "\u0041": -1.20e-01
}`)
        for (const { from, to, insert } of jsonFormatChanges(original)) {
            expect(original.slice(from, to)).toMatch(/^[\r\n\t ]*$/)
            expect(insert).toMatch(/^[\n ]*$/)
        }
    })

    it.each(['true', 'false', 'null', '12.000e+05', '"  a : b  "', '[]', '{}'])('accepts top-level %s', value => {
        expect(formatJson(' \n' + value + '\t')).toBe(value)
    })

    it.each(['', '  \n ', '[1,', '  {"ok":1, "bad":', '{"q":}', '[1,]', '00', '1.', '1e-', 'false true', '{"x":1} // comment',
        '[1, 2] junk', '{"x":"\\u12"}', '"\\z"', '"a\nb"', '[1,\u00a02]', ' \t{"text": "incomplete'])('leaves invalid input %j untouched', text => {
        expect(formatJson(text)).toBe(text)
        expect(jsonFormatChanges(text)).toEqual([])
    })

    it('formats a large list without reordering records or creating changes on the second pass', () => {
        const records = Array.from({ length: 3000 }, (_, id) => ({ id, values: [id * 2, 'a,b'] }))
        const result = formatJson(JSON.stringify(records))
        expect(result).toBe(JSON.stringify(records, null, 2))
        expect(jsonFormatChanges(result)).toEqual([])
    })
})

describe('formatJsonView', () => {
    function editor(doc: string, readOnly = false) {
        const view = {
            state: EditorState.create({ doc, extensions: [history(), EditorState.allowMultipleSelections.of(true), EditorState.readOnly.of(readOnly)] }),
            compositionStarted: false,
            dispatch(spec: TransactionSpec | Transaction) { view.state = spec instanceof Transaction ? spec.state : view.state.update(spec).state },
        }
        return view as unknown as EditorView
    }

    it('keeps forward and backward selections on their tokens and creates a separate undo step', () => {
        const input = '{"x":123,"y":456}'
        const view = editor('')
        view.dispatch({ changes: { from: 0, insert: input }, userEvent: 'input.paste',
            selection: EditorSelection.create([EditorSelection.range(5, 8), EditorSelection.range(16, 13)], 1) })
        const before = view.state.selection
        formatJsonView(view)
        expect(view.state.doc.toString()).toBe(formatJson(input))
        expect(view.state.selection.ranges.map(r => view.state.sliceDoc(r.from, r.to))).toEqual(['123', '456'])
        expect(view.state.selection.main.anchor).toBeGreaterThan(view.state.selection.main.head)
        expect(undoDepth(view.state)).toBe(2)
        formatJsonView(view)
        expect(undoDepth(view.state)).toBe(2)
        expect(undo(view)).toBe(true)
        expect(view.state.doc.toString()).toBe(input)
        expect(view.state.selection.eq(before)).toBe(true)
        expect(redo(view)).toBe(true)
        expect(view.state.doc.toString()).toBe(formatJson(input))
    })

    it('keeps the caret at the start of a token when indentation is inserted', () => {
        const view = editor('[1,22]')
        view.dispatch({ selection: { anchor: 3 } })
        formatJsonView(view)
        expect(view.state.sliceDoc(view.state.selection.main.head).startsWith('22')).toBe(true)
    })

    it('leaves the editor state alone for composition, invalid JSON and read-only views', () => {
        const composing = editor('[1,2]')
        Object.assign(composing, { compositionStarted: true })
        for (const view of [composing, editor('{"x":'), editor('[1,2]', true)]) {
            const before = view.state
            formatJsonView(view)
            expect(view.state).toBe(before)
        }
    })
})
