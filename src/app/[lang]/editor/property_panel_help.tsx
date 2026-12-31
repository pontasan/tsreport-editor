'use client'

import { createPortal } from 'react-dom'
import { useRef, useEffect, useState, type RefObject, type ReactNode } from 'react'
import { formatValue } from 'tsreport-core'
import { amountSource } from './amount_source'
import { useSystem } from '@/lib/client/components/system/hooks'
import { FIELD_HELP } from './property_panel_help_data'
import { useUiMessages } from '@/lib/client/i18n/use_ui_messages'
import { localizeUiText } from '@/lib/client/i18n/localize_ui_node'
import styles from './property_panel_help.module.css'

const GAP = 16

export function ResultFormatLabel() {
    const [system] = useSystem()
    return system.lang === 'ja' ? '式の結果の表示形式' : 'Result format'
}

export function NumberFormatHelpButton() {
    const [system] = useSystem()
    return <button type="button" className={styles.formatHelp}
        onClick={e => e.currentTarget.closest('[data-help]')!.querySelector('input')!.focus()}>
        <i className="pi pi-question-circle" aria-hidden />
        {system.lang === 'ja' ? '桁区切り・通貨の例' : 'Number & currency examples'}
    </button>
}

const dimensions = {
    x: ['X', 'Left edge relative to the band.'],
    y: ['Y', 'Top edge relative to the band.'],
    width: ['幅', 'Width of the selected element.'],
    height: ['高さ', 'Height of the selected element. Text can expand if stretching is enabled.'],
} as const

export function SizeLabel({ className, dimension, unit }: { className: string; dimension?: keyof typeof dimensions; unit?: string }) {
    const [system] = useSystem()
    const ui = useUiMessages()
    const ja = system.lang === 'ja'
    const label = dimension ? localizeUiText(dimensions[dimension][0], ui) + ' (' + unit + ')'
        : ja ? 'サイズ (pt)' : 'Size (pt)'
    const title = dimension ? label + (ja ? 'のヘルプ' : ' help') : ja ? 'フォントサイズのヘルプ' : 'Font size help'
    const hint = dimension ? (ja ? FIELD_HELP['element.' + dimension].description : dimensions[dimension][1])
        : ja ? '1 pt は 1/72 インチです。Enter で確定します。' : '1 pt is 1/72 inch. Press Enter to apply.'
    return <details className={className}>
        <summary className={styles.sizeHelp} title={title} aria-label={title}>
            {label} <i className="pi pi-question-circle" aria-hidden />
        </summary>
        <span>{hint}</span>
    </details>
}

const amountExamples = ['#,##0', '¥#,##0', '0円', '#,##0円'].map(pattern => ({
    pattern,
    result: formatValue(1234, pattern),
}))

export function NumberFormatExamples({ value, apply }: { value: string, apply(expression: string): void }) {
    const [system] = useSystem()
    const source = amountSource(value)
    if (!source) return null
    const ja = system.lang === 'ja'
    return <div className={styles.amountExamples}>
        <strong>{ja ? '桁区切り・通貨を適用' : 'Apply number format'}</strong>
        <span>{ja ? '値が 1234 の場合' : 'For a value of 1234'}</span>
        {amountExamples.map(({ pattern, result }) => {
            const expression = 'format(' + source + ', "' + pattern + '")'
            return <button key={pattern} type="button" onClick={() => apply(expression)}>
                <code>{expression}</code>
                <span>{result}</span>
            </button>
        })}
    </div>
}

export function FieldHelpTooltip(props: {
    children?: ReactNode
    helpKey: string
    anchorRect: DOMRect
    panelRef: RefObject<HTMLDivElement | null>
}) {
    const entry = FIELD_HELP[props.helpKey]
    const [closed, setClosed] = useState<DOMRect>()
    if (entry === undefined || closed === props.anchorRect) return null

    return (
        <TooltipPortal
            entry={entry}
            dismiss={() => setClosed(props.anchorRect)}
            anchorRect={props.anchorRect}
            panelRef={props.panelRef}
            key={props.helpKey}
        >
            {props.children}
        </TooltipPortal>
    )
}

type HelpContentProps = {
    children?: ReactNode
    entry: { label: string, description: string, references?: { syntax: string, description: string }[], examples?: string[] }
}

export function TooltipPortal(props: HelpContentProps & {
    id?: string
    dismiss?(): void
    anchorRect: DOMRect
    panelRef: RefObject<HTMLDivElement | null>
}) {
    const { dismiss } = props
    const tooltipRef = useRef<HTMLDivElement>(null)
    const [layout, setLayout] = useState<{ left: number, top: number, maxHeight: number } | null>(null)

    useEffect(function () {
        const tooltip = tooltipRef.current
        const panel = props.panelRef.current
        if (tooltip === null || panel === null) return

        const viewport = props.id ? null : panel.parentElement
        function place() {
            const panelRect = panel!.getBoundingClientRect()
            const field = props.id ? panel!.querySelector('input, textarea') : document.activeElement?.closest('[data-help]')
            const anchor = field ? field.getBoundingClientRect() : props.anchorRect
            const width = tooltip!.offsetWidth
            const left = Math.max(GAP, panelRect.left - width - GAP)
            const bounds = viewport?.getBoundingClientRect()
            const start = bounds ? Math.max(GAP, bounds.top + GAP) : GAP
            const end = bounds ? Math.min(window.innerHeight, bounds.bottom) - GAP : window.innerHeight - GAP
            const maxHeight = end - start
            const height = Math.min(tooltip!.offsetHeight, maxHeight)
            const top = Math.max(start, Math.min(end - height,
                end - anchor.top >= height ? anchor.top : anchor.bottom - height))
            setLayout(prev => prev && prev.left === left && prev.top === top && prev.maxHeight === maxHeight
                ? prev : { left, top, maxHeight })
        }
        function escape(e: KeyboardEvent) {
            if (e.key !== 'Escape' || e.isComposing || !dismiss || getComputedStyle(tooltip!).visibility === 'hidden') return
            e.preventDefault()
            e.stopPropagation()
            dismiss()
        }
        function outside(e: Event) {
            if (e.target instanceof Node && !panel!.contains(e.target) && !tooltip!.contains(e.target)) dismiss?.()
        }
        function scrolled(e: Event) {
            if (e.target instanceof Node && e.target.contains(panel)) place()
        }
        place()
        const observer = new ResizeObserver(place)
        observer.observe(tooltip)
        if (viewport) observer.observe(viewport)
        if (dismiss) document.addEventListener('keydown', escape, true)
        window.addEventListener('resize', place)
        document.addEventListener('scroll', scrolled, true)
        document.addEventListener('pointerdown', outside, true)
        document.addEventListener('focusin', outside, true)
        return () => {
            observer.disconnect()
            if (dismiss) document.removeEventListener('keydown', escape, true)
            window.removeEventListener('resize', place)
            document.removeEventListener('scroll', scrolled, true)
            document.removeEventListener('pointerdown', outside, true)
            document.removeEventListener('focusin', outside, true)
        }
    }, [props.anchorRect, props.panelRef, props.id, dismiss])

    const style: React.CSSProperties = layout !== null
        ? { left: layout.left, top: layout.top, maxHeight: layout.maxHeight, opacity: 1 }
        : { left: -9999, top: -9999, opacity: 0 }

    return createPortal(
        <div id={props.id} ref={tooltipRef} className={styles.helpTooltip} style={style}
            onMouseDown={dismiss ? e => e.preventDefault() : undefined}>
            <HelpContent entry={props.entry} dismiss={dismiss}>{props.children}</HelpContent>
        </div>,
        document.body
    )
}

export function HelpContent(props: HelpContentProps & { dismiss?(): void }) {
    const ui = useUiMessages()
    return <>
        <div className={styles.helpTitle}>
            {localizeUiText(props.entry.label, ui)}
            {props.dismiss && <button type="button" className={styles.helpClose} title={ui.close + ' (Esc)'}
                aria-label={ui.close} onClick={props.dismiss}><i className="pi pi-times" aria-hidden /></button>}
        </div>
        <div className={styles.helpBody}>
            <div className={styles.helpDescription}>{props.entry.description}</div>
            {props.children}
            {props.entry.references !== undefined && props.entry.references.length > 0 && (
                <div className={styles.helpSection}>
                    <div className={styles.helpSectionTitle}>{ui.referenceValues}</div>
                    <table className={styles.helpTable}>
                        <tbody>
                            {props.entry.references.map(function (ref, i) {
                                return (
                                    <tr key={i}>
                                        <td className={styles.helpSyntax}>{ref.syntax}</td>
                                        <td className={styles.helpRefDesc}>{ref.description}</td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            {props.entry.examples !== undefined && props.entry.examples.length > 0 && (
                <div className={styles.helpSection}>
                    <div className={styles.helpSectionTitle}>{ui.examples}</div>
                    <ul className={styles.helpExamples}>
                        {props.entry.examples.map(function (ex, i) {
                            return <li key={i}>{ex}</li>
                        })}
                    </ul>
                </div>
            )}
        </div>
    </>
}
