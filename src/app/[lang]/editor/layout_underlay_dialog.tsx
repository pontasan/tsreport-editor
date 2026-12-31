'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Dialog } from 'primereact/dialog'
import { Button } from 'primereact/button'
import type { Guide, GuideImage } from './layout_underlay'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { UnitUtils, type DisplayUnit } from '@/lib/common/utils/unit_utils'
import LayoutPaper, { box } from './layout_paper'
import { PdfReadError, UnderlayPdf, underlayCancelled } from './composition_client'
import { encodeUnderlay, fitUnderlay, resizeUnderlay, underlayImage } from './layout_underlay'
import type { FontEntry, FontResource } from './font_loader'
import { underlayFontUrls } from './font_registry'
import panel from './property_panel.module.css'
import styles from './layout_underlay.module.css'

export type PdfSelection = { file: File; page: number }

type Props<T extends GuideImage> = {
    initialPdf?: PdfSelection
    ja: boolean
    imageFromPng(image: Blob): T | Promise<T>
    paper: { width: number; height: number }
    unit: DisplayUnit
    registry: Map<string, FontResource>
    fontList: FontEntry[]
    value?: Guide<T>
    artwork(scale: number): ReactNode
    apply(value?: Guide<T>): void | Promise<void>
    close(): void
}

export default function UnderlayDialog<T extends GuideImage>({ ja, initialPdf, imageFromPng, paper, unit, registry, fontList, value, artwork, apply, close }: Props<T>) {
    const [draft, update] = useState(initialPdf ? undefined : value)
    const [busy, setBusy] = useState(!!initialPdf)
    const [pdf, setPdf] = useState<{ name: string; count: number }>()
    const [page, setPage] = useState('1')
    const worker = useRef<UnderlayPdf | null>(null)
    const fileInput = useRef<HTMLInputElement>(null)
    const [size, measure] = useState({ width: 0, height: 0 })
    const scale = Math.min(size.width / paper.width, size.height / paper.height)
    const drag = useRef<{ id: number; x: number; y: number; start: Guide<T>; resize: boolean } | null>(null)
    const pageChanged = !!pdf && (draft?.page !== Number(page) || draft?.name !== pdf.name)
    useEffect(() => () => worker.current?.close(), [])

    const observe = useCallback((element: HTMLDivElement | null) => {
        if (!element) return
        const observer = new ResizeObserver(([entry]) => measure({ width: entry.contentRect.width, height: entry.contentRect.height }))
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    async function load(file?: File, selectedPage?: number) {
        setBusy(true)
        try {
            let number: number | undefined
            let result
            let name: string
            if (file) {
                worker.current?.close()
                worker.current = null
                setPdf(undefined)
                name = file.name
                if (selectedPage !== undefined || file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
                    const reader = worker.current = new UnderlayPdf(underlayFontUrls(registry, fontList), ja)
                    const count = await reader.open(file)
                    if (count > 1) {
                        setPage(String(selectedPage ?? 1))
                        setPdf({ name, count })
                        if (selectedPage === undefined) {
                            update(undefined)
                            return
                        }
                    }
                    number = selectedPage ?? 1
                    result = await reader.page(number, registry)
                } else result = await underlayImage(file, ja)
            } else {
                name = pdf!.name
                number = Number(page)
                result = await worker.current!.page(number, registry)
            }
            const { canvas, ratio } = result
            const image = await imageFromPng(await encodeUnderlay(canvas))
            update({ name, page: number, image, ratio, ...fitUnderlay(paper, ratio),
                lockedRatio: true, visible: true, opacity: draft?.opacity ?? 0.35 })
        } catch (error) {
            if (error === underlayCancelled) return
            if (file) {
                worker.current?.close()
                worker.current = null
                setPdf(undefined)
            } else if (draft?.page) setPage(String(draft.page))
            if (error instanceof PdfReadError) {
                throw Object.assign(new BusinessException((ja ? '下絵のPDFを読み取れません。' : 'Cannot read the PDF underlay. ') +
                    error.message), { cause: error })
            }
            throw error
        } finally {
            setBusy(false)
        }
    }

    function field(key: 'x' | 'y' | 'width' | 'height', label: string) {
        const length = key === 'width' || key === 'height'
        const amount = UnitUtils.ptToDisplayRounded(draft![key], unit)
        return <label>{label}<input key={amount} className={panel.input} type="number" step="any" required
            min={length ? UnitUtils.getInputStep(unit) : undefined} defaultValue={amount}
            onBlur={event => {
                const input = event.currentTarget
                if (!input.validity.valid || amount === input.valueAsNumber) return
                const pt = UnitUtils.displayToPt(input.valueAsNumber, unit)
                const next = { ...draft!, [key]: pt }
                update(key === 'width' || key === 'height' ? resizeUnderlay(next, next.width, next.height, key) : next)
            }} /></label>
    }

    return <Dialog visible modal header={ja ? '下絵' : 'Underlay'} style={{ width: '58rem', maxWidth: '96vw' }}
        onShow={() => { if (initialPdf) void load(initialPdf.file, initialPdf.page) }}
        onHide={close} draggable={false} resizable={false} closeOnEscape>
        <form onSubmit={e => { e.preventDefault(); if (!busy && draft && !pageChanged) apply(draft) }}
            onKeyDown={e => {
                if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type === 'number') {
                    e.preventDefault()
                    e.target.blur()
                }
            }}>
            <div className={styles.body}>
                <div className={styles.stage}>
                    <div className={styles.viewport} ref={observe}>
                        {scale > 0 && <LayoutPaper paper={paper} scale={scale} underlay={draft?.visible ? draft : undefined}>
                            <div className={styles.artwork} inert>{artwork(scale)}</div>
                            {draft?.visible && !busy && <div className={styles.bounds} data-underlay-bounds style={box(draft, scale)}
                                onPointerDown={event => {
                                    if (event.button !== 0 || !event.isPrimary) return
                                    event.currentTarget.setPointerCapture(event.pointerId)
                                    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: draft,
                                        resize: event.target !== event.currentTarget }
                                }}
                                onPointerMove={event => {
                                    const origin = drag.current
                                    if (origin?.id !== event.pointerId) return
                                    const dx = (event.clientX - origin.x) / scale
                                    const dy = (event.clientY - origin.y) / scale
                                    const u = origin.start
                                    update(origin.resize ? resizeUnderlay(u, Math.max(1, u.width + dx), Math.max(1, u.height + dy))
                                        : { ...u, x: u.x + dx, y: u.y + dy })
                                }}
                                onLostPointerCapture={() => { drag.current = null }}>
                                <span title={ja ? 'サイズ変更' : 'Resize'} />
                            </div>}
                        </LayoutPaper>}
                    </div>
                </div>
                <fieldset className={styles.controls} disabled={busy}>
                    <div className={panel.section}>
                        <div className={panel.sectionHeader}>{ja ? '用紙の下絵' : 'Paper underlay'}</div>
                        <input hidden type="file" ref={fileInput} accept="image/png,image/jpeg,image/webp,application/pdf"
                            onChange={event => {
                                const file = event.target.files?.[0]
                                event.target.value = ''
                                if (file) void load(file)
                            }} />
                        <Button type="button" size="small" outlined icon="pi pi-folder-open" onClick={() => fileInput.current!.click()}
                            label={ja ? '画像・PDFを選択' : 'Choose image or PDF'} />
                        {busy ? <p role="status">{ja ? '読み込み中…' : 'Loading…'}</p> :
                            <p>{draft ? draft.name + (!pdf && draft.page ? ' · p.' + draft.page : '') : pdf?.name ?? 'PNG / JPEG / WebP / PDF'}</p>}
                        {pdf && <div className={styles.row}>
                            <label>{ja ? 'ページ' : 'Page'} <input className={panel.input} type="number" min="1" max={pdf.count} required
                                value={page} onChange={e => setPage(e.target.value)} /> / {pdf.count}</label>
                            <Button type="button" text size="small" label={ja ? '表示' : 'Show'} onClick={() => void load()}
                                disabled={!pageChanged || !Number.isInteger(+page) || +page < 1 || +page > pdf.count} />
                        </div>}
                    </div>
                    {pdf && !draft && <p>{ja ? 'ページを指定して「表示」を押してください。' : 'Select a page and press Show.'}</p>}
                    {draft && <>
                        <div className={panel.section}>
                            <label><input type="checkbox" checked={draft.visible} onChange={e => update({ ...draft, visible: e.target.checked })} />
                                {ja ? '下絵を表示' : 'Show underlay'}</label>
                            <label className={styles.row}>{ja ? '透明度' : 'Transparency'}
                                <input type="range" min="0" max="100" value={Math.round(100 - draft.opacity * 100)}
                                    onChange={e => update({ ...draft, opacity: (100 - e.target.valueAsNumber) / 100 })} />
                                <output>{Math.round(100 - draft.opacity * 100)}%</output>
                            </label>
                        </div>
                        <div className={panel.sectionHeader}>{ja ? '位置とサイズ' : 'Position and size'} ({UnitUtils.getUnitLabel(unit)})</div>
                        <div className={styles.fields}>
                            {field('x', 'X')}{field('y', 'Y')}{field('width', ja ? '幅' : 'Width')}{field('height', ja ? '高さ' : 'Height')}
                        </div>
                        <label><input type="checkbox" checked={draft.lockedRatio} onChange={e => update(e.target.checked ?
                            { ...draft, lockedRatio: true, height: draft.width / draft.ratio } : { ...draft, lockedRatio: false })} />
                            {ja ? '縦横比を固定' : 'Lock aspect ratio'}</label>
                        <Button type="button" text size="small" icon="pi pi-expand" label={ja ? '用紙に合わせる' : 'Fit to page'}
                            onClick={() => update({ ...draft, ...fitUnderlay(paper, draft.ratio) })} />
                        <p>{ja ? 'ドラッグで移動、右下のハンドルでサイズを変更できます。' : 'Drag to move. Resize from the lower right.'}</p>
                    </>}
                    <p>{ja ? '下絵は原稿に保存されます。印字されません。' : 'Saved with this document. Never printed.'}</p>
                </fieldset>
            </div>
            <div className={styles.actions}>
                {value && <Button type="button" text severity="danger" size="small" disabled={busy} icon="pi pi-trash"
                    label={ja ? '下絵を削除' : 'Remove underlay'} onClick={() => apply(undefined)} />}
                <Button type="button" text size="small" label={ja ? 'キャンセル' : 'Cancel'} onClick={close} />
                <Button type="submit" size="small" label={ja ? '適用' : 'Apply'} disabled={!draft || busy || pageChanged} />
            </div>
        </form>
    </Dialog>
}
