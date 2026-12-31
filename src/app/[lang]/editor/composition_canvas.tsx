'use client'

import { useId, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ReportPage } from 'tsreport-react'
import ProofPanel, { type ProofExit } from './proof_panel'
import PatternHandles, { type PatternBounds } from './pattern_handles'
import { useUiMessages } from '@/lib/client/i18n/use_ui_messages'
import { fitScalePercent, PREVIEW_ZOOM_LEVELS, resolvePreviewScale, stepPreviewZoom, type PreviewZoomPercent } from './preview_zoom'
import preview from './preview_modal.module.css'
import LayoutPaper from './layout_paper'
import { fitEditorPage } from './editor_zoom'
import { createPortal } from 'react-dom'
import { preflight, type CompositionPage, type LayoutUnderlay } from 'tsreport-core'
import { materializeComposition, type CompositionProject } from '@/lib/common/report/composition'
import type { SheetRequest } from './report_layout_worker_messages'
import { usePreviewDocument, type PreviewProps } from './preview_modal'
import styles from './composition_dialog.module.css'

type SheetProps = Omit<PreviewProps, 'composition'> & {
    notice?: { slot: HTMLSpanElement; ja: boolean }
    context?: SheetRequest['context']
    project: CompositionProject
    sheet: CompositionPage
}

type Props = SheetProps & {
    emptyAction?: string
    bounds?: PatternBounds
    onFitPage?(zoom: number): void
    underlay?: LayoutUnderlay
    editor?: { canvas: ReactNode; showValues: boolean; finish(index?: number): void }
    zoom: number
    grid?: number
    select: (index: number) => void
    edit: (index: number) => void
    outputView: boolean
    selected: number
}

function useSheetRequest(props: SheetProps) {
    const { project, sheet, defaultFontId } = props
    const offset = props.context?.offset, total = props.context?.total
    const context = useMemo(() => offset === undefined ? undefined : { offset, total: total! }, [offset, total])
    const [request, setRequest] = useState<SheetRequest>()
    useEffect(function () {
        let current = true
        async function prepare() {
            const book = await materializeComposition(project, project.data, sheet)
            if (current) setRequest({ book, sheet, font: defaultFontId, context })
        }
        void prepare()
        return () => { current = false }
    }, [project, sheet, defaultFontId, context])
    return request?.sheet === sheet && request.context === context && props.fontRegistry.size > 0 ? request : undefined
}

export default function CompositionCanvas(props: Props) {
    const request = useSheetRequest(props)
    return <Placement {...props} request={request} />
}

type SourceProps = SheetProps & { index: number; zoom: number }

export function PatternSource(props: SourceProps) {
    const request = useSheetRequest(props)
    return request && <CellSource {...props} composition={request} />
}

function CellSource(props: SourceProps & { composition: SheetRequest }) {
    const { doc, fonts } = usePreviewDocument(props)
    const { sheet, zoom, index } = props
    const { x, y, width, height } = sheet.items[index]
    return doc && <div aria-hidden className={styles.source} style={{ width: width * zoom, height: height * zoom }}>
        <div style={{ position: 'absolute', left: -x * zoom, top: -y * zoom }}>
            <ReportPage background={null} page={doc.pages[0]} images={doc.images} fonts={fonts} scale={zoom} tileSize={512} />
        </div>
    </div>
}

type SampleProofProps = SheetProps & { ja: boolean; name: string; exit: ProofExit }

export function PlacementProof(props: SampleProofProps) {
    const request = useSheetRequest(props)
    return request && <SampleReview {...props} composition={request} />
}

function SampleReview(props: SampleProofProps & { composition: SheetRequest }) {
    const { doc, fonts } = usePreviewDocument(props)
    const { sheet, ja, name, exit } = props
    const proof = useMemo(() => {
        if (!doc) return
        const targets = sheet.items.map(({ x, y, width, height, row, column, area }) =>
            ({ x, y, width, height, id: JSON.stringify([area, row, column]) }))
        const guides = targets.map(({ x, y, width, height }) =>
            ({ type: 'rect' as const, x, y, width, height, stroke: '#7d9dbd', strokeWidth: 0.6 }))
        const page = doc.pages[0]
        return { ...doc, pages: [{ ...page, children: [...page.children, ...guides] }], proofTargets: [targets] }
    }, [doc, sheet])
    return proof && <ProofPanel placement doc={proof} fonts={fonts} name={name} scale={1} exit={exit} ja={ja} />
}

export function PlacementSample(props: SheetProps & { ja: boolean; children: ReactNode }) {
    const { width, height } = props.sheet.master
    const ui = useUiMessages()
    const viewport = useRef<HTMLDivElement>(null)
    const [size, setSize] = useState({ width: 0, height: 0 })
    const [zoom, setZoom] = useState<PreviewZoomPercent | 'width'>(null)
    useLayoutEffect(() => {
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect
            setSize({ width, height })
        })
        observer.observe(viewport.current!)
        return () => observer.disconnect()
    }, [])
    const fitWidth = size.width / width
    const fitPage = Math.min(fitWidth, size.height / height)
    const scale = zoom === 'width' ? fitWidth : resolvePreviewScale(zoom, fitPage)
    const lower = stepPreviewZoom(null, scale, -1)
    const upper = stepPreviewZoom(null, scale, 1)
    return <>
        <div ref={viewport} className={styles.sampleBox} data-placement-preview>
            {scale > 0 && <LayoutPaper paper={props.sheet.master} scale={scale}>
                <SheetArtwork {...props} zoom={scale} />
                {props.sheet.items.map((item, i) => <div key={i} className={styles.sampleCell} style={{
                    top: item.y * scale, left: item.x * scale, width: item.width * scale, height: item.height * scale,
                }} />)}
            </LayoutPaper>}
        </div>
        <div className={styles.sampleActions}>
            <div className={preview.zoomControls}>
                <button type="button" className={preview.zoomButton} aria-label={ui.previewZoomOut} disabled={lower === null}
                    onClick={() => setZoom(lower)}>−</button>
                <select className={preview.zoomSelect} aria-label={ui.previewZoom} value={zoom ?? 'fit'}
                    onChange={e => setZoom(e.target.value === 'fit' ? null : e.target.value === 'width' ? 'width' : Number(e.target.value) as PreviewZoomPercent)}>
                    <option value="fit">{props.ja ? 'ページ全体' : 'Fit page'} ({fitScalePercent(fitPage)}%)</option>
                    <option value="width">{props.ja ? '幅に合わせる' : 'Fit width'} ({fitScalePercent(fitWidth)}%)</option>
                    {PREVIEW_ZOOM_LEVELS.map(level => <option key={level} value={level}>{level}%</option>)}
                </select>
                <button type="button" className={preview.zoomButton} aria-label={ui.previewZoomIn} disabled={upper === null}
                    onClick={() => setZoom(upper)}>＋</button>
            </div>
            {props.children}
        </div>
    </>
}

export function DesignPreview(props: SheetProps) {
    const { width, height } = props.sheet.master
    const zoom = Math.min(580 / width, 460 / height)
    return <div style={{ overflow: 'auto', background: '#eee', padding: '1rem' }}>
        <LayoutPaper paper={props.sheet.master} scale={zoom}>
            <SheetArtwork {...props} zoom={zoom} />
        </LayoutPaper>
    </div>
}

export function SheetArtwork(props: SheetProps & { zoom: number }) {
    const request = useSheetRequest(props)
    return request ? <SheetImage {...props} composition={request} /> : <PageProgress />
}

function PageProgress() {
    const ui = useUiMessages()
    return <div className={styles.pageProgress} role="status">
        <i aria-hidden className="pi pi-spinner pi-spin" />{ui.loading}
    </div>
}

function SheetImage(props: SheetProps & { zoom: number; composition: SheetRequest; locate?(index: number): void }) {
    const { doc, fonts } = usePreviewDocument(props)
    const [paint, setPaint] = useState<{ doc: NonNullable<typeof doc>; fonts: typeof fonts }>()
    if (doc && (paint?.doc !== doc || paint.fonts !== fonts)) setPaint({ doc, fonts })
    const detailId = useId()
    const { notice, sheet } = props
    const clipped = useMemo(() => {
        if (!paint?.doc.firstTruncatedPage) return []
        const placements = sheet.items.map(({ x, y, width, height }, i) => ({ x, y, width, height, item: i + 1 }))
        return preflight(paint.doc, { placements: [placements] }).filter(issue => issue.code === 'text-overflow')
    }, [paint, sheet])
    if (!paint) return <PageProgress />
    return <>
        {notice && clipped.length > 0 && createPortal(
            <><button type="button" popoverTarget={detailId} className={styles.overflowNotice} title={clipped.map(({ item, text }) =>
                (item ? (notice.ja ? item + '枠目 ' : 'Frame ' + item + ' ') : '') + (text ?? '')).join('\n')}>
                <i aria-hidden className="pi pi-exclamation-triangle" />
                <span>{notice.ja ? '枠に収まらない文字があります' : 'Text exceeds the frame'}</span>
                <strong>{clipped.length}</strong>
                {clipped[0].text && <span className={styles.fragment}>{clipped[0].text}</span>}
                <i className="pi pi-chevron-down" aria-hidden />
            </button>
            <div id={detailId} className={styles.clipDetails} popover="auto">
                <header>
                    <strong>{notice.ja ? '文字切れのある枠' : 'Frames with truncated text'}</strong>
                    <button type="button" aria-label={notice.ja ? '閉じる' : 'Close'} popoverTarget={detailId} popoverTargetAction="hide">
                        <i className="pi pi-times" aria-hidden />
                    </button>
                </header>
                {clipped.map(issue => {
                    const label = issue.text || (notice.ja ? '1行も収まりません' : 'No line fits')
                    const item = issue.item
                    if (item === undefined) return <div key={issue.path}>{label}</div>
                    return <button key={issue.path} type="button" onClick={event => {
                        event.currentTarget.closest<HTMLElement>('[popover]')!.hidePopover()
                        props.locate!(item - 1)
                    }}>
                        <b>{notice.ja ? item + '枠目' : 'Frame ' + item}</b>
                        <span>{label}</span>
                        <i aria-hidden className="pi pi-map-marker" />
                    </button>
                })}
            </div></>, notice.slot)}
        <ReportPage background={null} page={paint.doc.pages[0]} images={paint.doc.images} fonts={paint.fonts} scale={props.zoom} tileSize={512} />
    </>
}

function usePageFit(paper: { width: number; height: number } | undefined, onFit?: (zoom: number) => void) {
    const surface = useRef<HTMLDivElement>(null)
    const width = paper?.width, height = paper?.height
    useLayoutEffect(() => {
        if (!onFit || width === undefined || height === undefined) return
        const observer = new ResizeObserver(([entry]) => {
            // The content box excludes the same padding used around the paper at manual zoom.
            const box = entry.contentRect
            if (box.width > 0 && box.height > 0) onFit(fitEditorPage(width, height, box.width, box.height))
        })
        observer.observe(surface.current!)
        return () => observer.disconnect()
    }, [width, height, onFit])
    return surface
}

function Placement(props: Props & { request?: SheetRequest }) {
    const { sheet, selected, select, editor, request } = props
    const { master } = sheet
    const surface = usePageFit(master, props.onFitPage)
    const scale = props.zoom
    const cells = useMemo(() => sheet.items.map(item => ({
        left: item.x * scale, top: item.y * scale, width: item.width * scale, height: item.height * scale,
    })), [sheet, scale])
    const maskId = useId()
    function locate(index: number) {
        if (!editor) select(index)
        const cell = document.getElementById(maskId + '-cell-' + index)!
        cell.focus({ preventScroll: true })
        cell.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    const [hover, setHover] = useState<number>()
    const [focus, setFocus] = useState<number>()
    const emptyCell = props.emptyAction && cells[selected]
    const live = editor && !editor.showValues && cells[selected]
    const paperSize = { width: master.width * scale, height: master.height * scale }
    return <div ref={surface} className={styles.surface} data-fit={!!props.onFitPage}>
        {scale > 0 && <div style={{ position: 'relative' }}>
            <LayoutPaper paper={master} scale={scale} underlay={props.underlay}>
            {/* Dim repeated artwork only. In data view the report supplies the artwork beneath the editing controls. */}
            <svg width="0" height="0" aria-hidden style={{ position: 'absolute' }}>
                <defs>
                    {!props.outputView && <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" {...paperSize}>
                        <rect {...paperSize} fill="white" />
                        {cells.map(({ left, top, width, height }, i) => i !== selected && (editor || i !== hover) && i !== focus &&
                            <rect key={i} x={left} y={top} width={width} height={height} fill="#575757" />)}
                    </mask>}
                    {live && <mask id={maskId + '-frame'} maskUnits="userSpaceOnUse" x="0" y="0" {...paperSize}>
                        <rect {...paperSize} fill="white" />
                        <rect x={live.left} y={live.top} width={live.width} height={live.height} fill="black" />
                    </mask>}
                </defs>
            </svg>
            <div style={{ position: 'absolute', inset: 0, mask: live ? 'url(#' + maskId + '-frame)' : undefined }}>
                <div style={{ mask: props.outputView ? undefined : 'url(#' + maskId + ')' }}>
                    {request && <SheetImage {...props} composition={request} locate={locate} />}
                </div>
                {props.grid && !props.outputView && <div aria-hidden className={styles.grid}
                    style={{ backgroundSize: props.grid * scale + 'px ' + props.grid * scale + 'px' }} />}
            </div>
            <div className={props.outputView ? styles.output : undefined}>
                {sheet.items.map((item, i) => editor && i === selected ?
                    <div key={i} id={maskId + '-cell-' + i} tabIndex={-1} className={styles.inline} data-frame-editor style={cells[i]}>{editor.canvas}</div> : <button key={i} id={maskId + '-cell-' + i} type="button" style={cells[i]}
                    onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(undefined)}
                    onFocus={() => setFocus(i)} onBlur={() => setFocus(undefined)}
                    aria-label={(item.area ? item.area + ' ' : '') + (item.row + 1) + ', ' + (item.column + 1)} aria-pressed={i === selected}
                    onClick={() => editor ? editor.finish(i) : select(i)} onDoubleClick={() => props.edit(i)} className={styles.cell} data-peer={editor ? true : undefined} />)}
                {emptyCell && emptyCell.width >= 48 && emptyCell.height >= 48 &&
                    <button type="button" className={styles.startEdit} aria-label={props.emptyAction} title={props.emptyAction}
                        style={{ left: emptyCell.left + emptyCell.width / 2, top: emptyCell.top + emptyCell.height / 2 }}
                        onClick={() => props.edit(selected)}>
                        <i aria-hidden="true" className="pi pi-pencil" />
                        {emptyCell.width >= 176 && props.emptyAction}
                    </button>}
            </div>
            </LayoutPaper>
            {props.bounds && <PatternHandles key={sheet.sectionIndex + ':' + selected} bounds={props.bounds} scale={scale} grid={props.grid} />}
        </div>}
    </div>
}

export function ReportSectionCanvas(props: PreviewProps & { index: number; zoom: number; underlay?: LayoutUnderlay; artworkOnly?: boolean; onFitPage?(zoom: number): void }) {
    const { doc, fonts } = usePreviewDocument(props)
    const page = doc?.pages[props.index]
    const surface = usePageFit(page, props.artworkOnly ? undefined : props.onFitPage)
    const scale = props.zoom
    const artwork = page && <ReportPage background={null} page={page} images={doc!.images} fonts={fonts} scale={scale} tileSize={512} />
    if (props.artworkOnly) return artwork
    return <div ref={surface} className={styles.surface} data-fit={!!props.onFitPage}>
        {page && scale > 0 && <LayoutPaper paper={page} scale={scale} underlay={props.underlay}>
            {artwork}
        </LayoutPaper>}
    </div>
}
