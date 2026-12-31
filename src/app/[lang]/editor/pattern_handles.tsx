'use client'

import { useRef, useState, type PointerEvent } from 'react'
import type { layoutPatternLimits, LayoutFrame } from 'tsreport-core'
import { UnitUtils, type DisplayUnit } from '@/lib/common/utils/unit_utils'
import styles from './composition_dialog.module.css'

type Handle = 'move' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
type Gesture = { id: number; x: number; y: number; handle: Handle; original: LayoutFrame }
export type PatternBounds = {
    frame: LayoutFrame
    limits: ReturnType<typeof layoutPatternLimits>
    neighbours: LayoutFrame[]
    ja: boolean
    unit: DisplayUnit
    apply(frame: LayoutFrame): void
}

const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
const directions = ['左上', '上', '右上', '右', '右下', '下', '左下', '左']
const sides = ['n', 'e', 's', 'w'] as const
function clamp(n: number, low: number, high: number) {
    return Math.max(low, Math.min(high, n))
}

function adjust({ limits }: PatternBounds, box: LayoutFrame, handle: Handle, dx: number, dy: number, grid?: number) {
    const { x, y, width, height } = box
    const snap = (p: number, delta: number) => grid && delta ? Math.round((p + delta) / grid) * grid : p + delta
    const { minWidth: w, minHeight: h, right: maxX, bottom: maxY } = limits
    if (handle === 'move') return { ...box, x: clamp(snap(x, dx), limits.x, maxX - width), y: clamp(snap(y, dy), limits.y, maxY - height) }
    const left = handle.includes('w') ? clamp(snap(x, dx), limits.x, x + width - w) : x
    const top = handle.includes('n') ? clamp(snap(y, dy), limits.y, y + height - h) : y
    const right = handle.includes('e') ? clamp(snap(x + width, dx), x + w, maxX) : x + width
    const bottom = handle.includes('s') ? clamp(snap(y + height, dy), y + h, maxY) : y + height
    return { x: left, y: top, width: right - left, height: bottom - top }
}

function overlaps(box: LayoutFrame, neighbours: LayoutFrame[]) {
    return neighbours.some(other => Math.min(box.x + box.width, other.x + other.width) - Math.max(box.x, other.x) > 1e-8 &&
        Math.min(box.y + box.height, other.y + other.height) - Math.max(box.y, other.y) > 1e-8)
}

export default function PatternHandles({ bounds, scale, grid }: { bounds: PatternBounds; scale: number; grid?: number }) {
    const { frame, neighbours, ja, unit } = bounds
    const gesture = useRef<Gesture | undefined>(undefined)
    const [draft, setDraft] = useState<LayoutFrame>()
    function cancel() {
        gesture.current = undefined
        setDraft(undefined)
    }
    function begin(event: PointerEvent<HTMLButtonElement>, handle: Handle) {
        if (event.button !== 0 || !event.isPrimary) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        const rect = event.currentTarget.closest('[data-pattern-frame]')!.parentElement!.getBoundingClientRect()
        gesture.current = { id: event.pointerId, handle, original: frame, x: event.clientX - rect.left, y: event.clientY - rect.top }
        event.currentTarget.focus({ preventScroll: true })
    }
    function drag(event: PointerEvent<HTMLDivElement>, finish: boolean) {
        const g = gesture.current
        if (!g || event.pointerId !== g.id) return
        const rect = event.currentTarget.parentElement!.getBoundingClientRect()
        const dx = event.clientX - rect.left - g.x, dy = event.clientY - rect.top - g.y
        const next = Math.hypot(dx, dy) < 3 ? undefined : adjust(bounds, g.original, g.handle, dx / scale, dy / scale, grid)
        if (!finish) return setDraft(next)
        cancel()
        if (next && !overlaps(next, neighbours)) bounds.apply(next)
    }
    const box = draft ?? frame
    const invalid = overlaps(box, neighbours)
    const label = ja ? 'パターンを移動' : 'Move pattern'
    const value = (n: number) => UnitUtils.ptToDisplayRounded(n, unit)
    return <div className={styles.bounds} data-pattern-frame data-invalid={invalid}
        style={{ left: box.x * scale, top: box.y * scale, width: box.width * scale, height: box.height * scale }}
        onPointerMove={e => drag(e, false)} onPointerUp={e => drag(e, true)} onLostPointerCapture={cancel} onPointerCancel={cancel}
        onKeyDown={e => {
            if (e.key === 'Escape') { e.stopPropagation(); cancel() }
        }}>
        {sides.map(side => <div key={side} className={styles.edge} data-side={side}>
            <button type="button" className={styles.moveEdge} data-edge={side}
                aria-label={label} title={label} tabIndex={-1} onPointerDown={e => begin(e, 'move')}>
                {side === 'n' && <i className="pi pi-arrows-alt" aria-hidden />}
            </button>
            <button type="button" className={styles.moveEdge} data-edge={side + '-end'}
                aria-label={label} title={label} tabIndex={-1} onPointerDown={e => begin(e, 'move')} />
        </div>)}
        {handles.map((handle, i) => {
            const name = ja ? 'パターンのサイズ変更（' + directions[i] + '）' : 'Resize pattern (' + handle + ')'
            return <button key={handle} type="button" className={styles.resizeGrip} data-handle={handle} tabIndex={-1}
                style={{ cursor: handle + '-resize', left: handle.includes('w') ? 0 : handle.includes('e') ? '100%' : '50%',
                    top: handle.includes('n') ? 0 : handle.includes('s') ? '100%' : '50%' }}
                aria-label={name} title={name} onPointerDown={e => begin(e, handle)} />
        })}
        {draft && <output className={styles.dimensions}>{invalid ? (ja ? '領域が重なっています' : 'Areas overlap') :
            'X ' + value(box.x) + '  Y ' + value(box.y) + '　' + value(box.width) + ' × ' + value(box.height) + ' ' + UnitUtils.getUnitLabel(unit)}</output>}
    </div>
}
