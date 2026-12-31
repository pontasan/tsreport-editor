'use client'

import { json, jsonParseLinter } from '@codemirror/lang-json'
import { linter } from '@codemirror/lint'
import { oneDark } from '@codemirror/theme-one-dark'
import { basicSetup } from 'codemirror'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { useEffect, useEffectEvent, useRef } from 'react'
import { jsonFormatChanges } from './json_format'
import styles from './json_editor.module.css'

// Common extensions for creating a CodeMirror EditorState
export function createJsonEditorExtensions(onContentChange?: (content: string) => void): import('@codemirror/state').Extension[] {
    const extensions: import('@codemirror/state').Extension[] = [
        basicSetup,
        json(),
        EditorState.transactionFilter.of(transaction => {
            if (!transaction.isUserEvent('input.paste')) return transaction
            const changes = jsonFormatChanges(transaction.newDoc.toString())
            return changes.length ? [transaction, { changes, sequential: true }] : transaction
        }),
        linter(jsonParseLinter()),
        oneDark,
        EditorView.theme({
            '&': { height: '100%' },
            '.cm-scroller': { overflow: 'auto' }
        }),
    ]
    if (onContentChange) {
        extensions.push(EditorView.updateListener.of(function (update) {
            if (update.docChanged) onContentChange(update.state.doc.toString())
        }))
    }
    return extensions
}

type Props = {
    initialState: EditorState
    onViewCreated: (view: EditorView) => void
}

export default function JsonEditor(props: Props) {
    const viewCreated = useEffectEvent(props.onViewCreated)
    const containerRef = useRef<HTMLDivElement>(null)

    useEffect(function () {
        const container = containerRef.current
        if (container === null) return

        const view = new EditorView({
            state: props.initialState,
            parent: container
        })

        viewCreated(view)

        return function () {
            view.destroy()
        }
    }, [props.initialState])

    return <div ref={containerRef} className={styles.container} />
}
