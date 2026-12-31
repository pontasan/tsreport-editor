'use client'

// Print preview modal. Document layout and page painting are delegated to the
// preview components; this modal owns only
// the editor-specific concerns: the modal UI, PDF download, printing, and the
// editor-internal preview connector that supplies images, subreport templates
// and complementary fonts.

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useUiMessages } from '@/lib/client/i18n/use_ui_messages'
import type { CompositionRequest } from './report_layout_worker_messages'
import type { ProofDocument } from '@/lib/common/report/proof'
import { preflight, TextMeasurer, type LayoutIssue } from 'tsreport-core'
import type { DataSource, Font, RenderDocument } from 'tsreport-core'
import PageNavigation from './page_navigation'
import { pageCaption, pageGap, pageFraction, previewGeometry, visiblePages } from './preview_range'
import { ReportPage } from 'tsreport-react'
import { FontResource } from './font_loader'
import { createEditorPreviewConnector, loadEditorPreviewFontBytes } from './preview_connector'
import { renderPdfInWorker } from './pdf_export_worker_client'
import { useSystem } from '@/lib/client/components/system/hooks'
import ProofPanel, { useProofExit } from './proof_panel'
import { Action } from './action'
import styles from './preview_modal.module.css'
import { ReportTemplate } from './reducer'
import type { EditorCurrentFile } from './resource_resolver'
import type { OpenReportTemplate } from './subreport_support'
import { compileReportDocument } from 'tsreport-core'
import { dirnamePosix } from '@/lib/common/utils/workspace_path'
import { useEditorReportDocument } from './use_editor_report_document'
import {
    fitScalePercent, maximumPreviewScale, PREVIEW_ZOOM_LEVELS, resolvePreviewScale, stepPreviewZoom,
    type PreviewZoomPercent,
} from './preview_zoom'

export type PreviewProps = {
    layoutInfo?: React.ReactNode
    backToPagination?: boolean
    printValues?: { button: React.ReactNode; panel: React.ReactNode }
    onEditLayout?: () => void
    initialPage?: number
    inspect?: boolean
    startReview?: boolean
    publication?: { name: string; file?: EditorCurrentFile }
    snapshot?: import('tsreport-core').LayoutResources
    reportScope?: string
    saveSnapshot?(resources: import('tsreport-core').LayoutResources): void
    onLocate?: (page: number, item?: number) => void
    composition?: CompositionRequest,
    reportContexts?: Record<string, { file: EditorCurrentFile | null; template: ReportTemplate; openReportTemplates: OpenReportTemplate[] }>,
    template: ReportTemplate,
    openReportTemplates: OpenReportTemplate[],
    fontRegistry: Map<string, FontResource>,
    defaultFontId: string,
    mathFontResource: FontResource | null,
    currentFile: EditorCurrentFile | null,
    dataSource: DataSource | null,
    onClose: () => void
}

// Build a Font map from fontRegistry.
function buildFontsMap(fontRegistry: Map<string, FontResource>, mathFontResource: FontResource | null): Record<string, Font> {
    const fonts: Record<string, Font> = {}
    fontRegistry.forEach(function (res, id) { fonts[id] = res.font })
    if (mathFontResource !== null) {
        fonts[mathFontResource.fontId] = mathFontResource.font
    }
    return fonts
}

function toBlobArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    return copy.buffer
}

// Data source used while no preview data is selected: a single empty row.
const EMPTY_DATA_SOURCE: DataSource = { rows: [{}] }

function outputIdentity({ publication, currentFile, template }: PreviewProps) {
    const file = publication ? publication.file : currentFile
    return { templateName: publication ? publication.name : template.name, workspace: file?.workspace ?? '', templatePath: file?.path ?? '' }
}

export default function PreviewModal(props: PreviewProps) {
    // Layout needs loaded fonts. Until the registry is populated, present the
    // modal shell without a document — the same state as while layout runs.
    if (props.fontRegistry.size === 0) {
        return (
            <PreviewModalView
                doc={null}
                fonts={buildFontsMap(props.fontRegistry, props.mathFontResource)}
                {...outputIdentity(props)}
                backToPagination={props.backToPagination}
                onEditLayout={props.onEditLayout}
                onClose={props.onClose}
            />
        )
    }
    return <PreviewModalContent {...props} />
}

export function usePreviewDocument(props: PreviewProps) {
    const { template, openReportTemplates, fontRegistry, mathFontResource, currentFile, dataSource } = props

    // Keep worker inputs referentially stable so unrelated modal state does
    // not restart a large layout job.
    const coreTemplate = useMemo(function () {
        return compileReportDocument(template)
    }, [template])

    const effectiveDataSource = dataSource !== null ? dataSource : EMPTY_DATA_SOURCE

    const fonts = useMemo(function () {
        return buildFontsMap(fontRegistry, mathFontResource)
    }, [fontRegistry, mathFontResource])

    // The connector supplies images, subreport templates and complementary
    // fonts; the registry fonts go through the fonts option, which takes
    // precedence over the connector, so registry fonts are never refetched.
    const connector = useMemo(function () {
        return createEditorPreviewConnector(currentFile, template, openReportTemplates)
    }, [currentFile, template, openReportTemplates])

    const scoped = useMemo(function () {
        if (!props.reportContexts) return
        return Object.fromEntries(Object.entries(props.reportContexts).map(([id, report]) => [
            id, createEditorPreviewConnector(report.file, report.template, report.openReportTemplates),
        ]))
    }, [props.reportContexts])

    const resolveFontBytes = useCallback(async function (fontId: string): Promise<Uint8Array | null> {
        const local = fontRegistry.get(fontId)
        if (local?.sourceBytes !== undefined) return local.sourceBytes
        if (mathFontResource?.fontId === fontId && mathFontResource.sourceBytes !== undefined) {
            return mathFontResource.sourceBytes
        }
        return loadEditorPreviewFontBytes(fontId)
    }, [fontRegistry, mathFontResource])

    const workingDirectory = currentFile !== null ? dirnamePosix(currentFile.path) : undefined

    const { document: doc, fonts: effectiveFonts, error, counts, resources } = useEditorReportDocument(
        coreTemplate, effectiveDataSource, fonts, resolveFontBytes, connector, workingDirectory, props.composition, scoped, props.snapshot, props.reportScope,
    )

    // Re-raise layout and image loading failures through the promise channel
    // so they reach the client exception handler (unhandledrejection) and
    // present through the shared error dialog, the same path as fetchProxy.
    useEffect(function () {
        if (error !== null) {
            void Promise.reject(error)
        }
    }, [error])

    const preview: (RenderDocument & ProofDocument) | null = doc
    return { doc: preview, counts, resources, fonts: effectiveFonts !== null ? effectiveFonts : fonts, resolveFontBytes }
}

function PreviewModalContent(props: PreviewProps) {
    const { onClose } = props
    const { doc, fonts, resolveFontBytes, resources } = usePreviewDocument(props)

    // Page painting and PDF output use the effective font record layout
    // measured with (registry fonts plus connector-loaded subreport fonts) so
    // glyph drawing matches measurement. While no document exists the pages
    // are not painted, so the registry record is presented as-is.
    return <PreviewModalView inspect={props.inspect} layoutInfo={props.layoutInfo} backToPagination={props.backToPagination} printValues={props.printValues} onEditLayout={props.onEditLayout} initialPage={props.initialPage} startReview={props.startReview} saveSnapshot={props.saveSnapshot && resources ? () => props.saveSnapshot!(resources) : undefined} onLocate={props.onLocate} doc={doc} fonts={fonts} resolveFontBytes={resolveFontBytes} {...outputIdentity(props)} onClose={onClose} />
}

export function EmptyPreview(props: Pick<PreviewProps, 'layoutInfo' | 'printValues' | 'onClose' | 'onEditLayout'> & { children: React.ReactNode }) {
    return <PreviewModalView {...props} empty={props.children} doc={null} fonts={{}} templateName="" workspace="" templatePath="" />
}

function PreviewModalView(props: {
    layoutInfo?: React.ReactNode
    empty?: React.ReactNode
    backToPagination?: boolean
    printValues?: { button: React.ReactNode; panel: React.ReactNode }
    onEditLayout?: () => void
    initialPage?: number
    inspect?: boolean
    startReview?: boolean
    saveSnapshot?(): void
    onLocate?: PreviewProps['onLocate']
    doc: (RenderDocument & ProofDocument) | null,
    fonts: Record<string, Font>,
    resolveFontBytes?: (fontId: string) => Promise<Uint8Array | null>,
    templateName: string,
    workspace: string,
    templatePath: string,
    onClose: () => void,
}) {
    const ui = useUiMessages()
    const { doc, fonts, resolveFontBytes, templateName, workspace, templatePath, onClose, onEditLayout } = props
    const totalPages = doc !== null ? doc.pages.length : 0
    const [isPdfCreating, setIsPdfCreating] = useState(false)
    const [system] = useSystem()
    const proof = useProofExit()
    const [inspect, setInspect] = useState(!!props.inspect)
    const [kind, setKind] = useState('')
    const [start, setStart] = useState(0)
    const issues = useMemo(() => {
        if (!inspect || !doc) return []
        const fontMap = new Map(Object.entries(fonts).map(([id, font]) => [id, new TextMeasurer(font)]))
        return [...doc.inspection?.issues ?? [], ...preflight(doc, { fontMap, placements:doc.inspection?.placements })]
    }, [inspect, doc, fonts])
    const shown = useMemo(() => kind ? issues.filter(i => i.code === kind) : issues, [issues, kind])
    const names: Record<LayoutIssue['code'], string> = {
        'outside-page':'用紙外', 'clipped':'切り抜き', overlap:'重なり', 'missing-glyph':'字形なし', 'small-text':'小さい文字',
        'text-overflow':'文字あふれ', 'empty-page':'空白ページ', unmeasured:'未計測', 'content-mismatch':'本文の差異',
        'missing-image':'画像未指定', 'missing-value':'必須値なし',
    }
    const previewLabel = onEditLayout && system.lang === 'ja' ? '印刷プレビュー' : ui.preview
    const [review, setReview] = useState(!!props.startReview)
    const [zoomPercent, setZoomPercent] = useState<PreviewZoomPercent>(null)

    // PDF output. Failures reject the handler promise and reach the client
    // exception handler, which presents them through the shared error dialog.
    const [printUrl, setPrintUrl] = useState<string>()
    const handlePdf = useCallback(async (print: boolean) => {
        if (doc === null || resolveFontBytes === undefined || isPdfCreating) return
        setIsPdfCreating(true)
        try {
            const sources: Record<string, Uint8Array> = {}
            const fontIds = Object.keys(fonts)
            for (let i = 0; i < fontIds.length; i++) {
                const fontId = fontIds[i]!
                const source = await resolveFontBytes(fontId)
                if (source === null) throw new Error('PDF export font is unavailable: ' + fontId)
                sources[fontId] = source
            }
            const bytes = await renderPdfInWorker(doc, sources)
            const blob = new Blob([toBlobArrayBuffer(bytes)], { type: 'application/pdf' })
            const url = URL.createObjectURL(blob)
            if (print) { setPrintUrl(url); return }
            const a = document.createElement('a')
            a.href = url
            a.download = `${templateName || 'report'}.pdf`
            a.click()
            URL.revokeObjectURL(url)
            // Record the editor print in the account's history (the exact PDF
            // produced by the background worker).
            await Action.recordEditorPrint(blob, workspace, templatePath, 'pdf')
        } finally {
            setIsPdfCreating(false)
        }
    }, [doc, fonts, resolveFontBytes, isPdfCreating, templateName, workspace, templatePath])

    // Printing must always include every page, independently of the mounted viewport.
    useEffect(() => {
        if (printUrl) return () => URL.revokeObjectURL(printUrl)
    }, [printUrl])
    useEffect(() => {
        function shortcut(e: KeyboardEvent) {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p' && !e.shiftKey && !e.altKey) {
                e.preventDefault()
                if (!e.repeat && !review) void handlePdf(true)
            }
        }
        window.addEventListener('keydown', shortcut)
        return () => window.removeEventListener('keydown', shortcut)
    }, [handlePdf, review])

    const viewport = useRef<HTMLDivElement>(null)
    const [fitScale, setFitScale] = useState(1)
    useLayoutEffect(() => {
        if (review || !doc?.pages.length) return
        const view = viewport.current!
        let width = 0, height = 0
        for (const page of doc.pages) {
            width = Math.max(width, page.width)
            height = Math.max(height, page.height)
        }
        function updateScale() {
            const availableWidth = view.clientWidth - 32
            const availableHeight = view.clientHeight - pageCaption - pageGap
            if (availableWidth > 0 && availableHeight > 0) {
                setFitScale(maximumPreviewScale(width, height, availableWidth, availableHeight))
            }
        }
        updateScale()
        const observer = new ResizeObserver(updateScale)
        observer.observe(view)
        return () => observer.disconnect()
    }, [doc, review])

    const previewScale = resolvePreviewScale(zoomPercent, fitScale)
    const geometry = useMemo(() => previewGeometry(doc?.pages ?? [], previewScale), [doc, previewScale])
    const { offsets, width, height } = geometry
    const [pageIndex, setPageIndex] = useState((props.initialPage ?? 1) - 1)
    const [range, setRange] = useState({ first: 0, end: 0, paintFrom: 0, paintTo: 0, minWidth: 0 })
    const currentPage = Math.min(pageIndex, totalPages - 1)
    const anchor = useRef({ top: 0, fraction: 0 })
    const readViewport = useCallback(() => {
        const view = viewport.current!
        const top = view.scrollTop
        const visible = visiblePages(offsets, top, top + view.clientHeight)
        const minWidth = Math.max(0, view.scrollWidth - 2 * (view.scrollLeft + view.clientWidth), 2 * view.scrollLeft - view.scrollWidth)
        setRange(prev => prev.first === visible.first && prev.end === visible.end && prev.paintFrom === visible.paintFrom &&
            prev.paintTo === visible.paintTo && prev.minWidth === minWidth ? prev : { ...visible, minWidth })
        // Short final pages can share a scroll position. Preserve explicit jumps until the user scrolls.
        if (anchor.current.top !== top) {
            const atEnd = top + view.clientHeight >= view.scrollHeight - 1
            const index = atEnd ? totalPages - 1 : visible.paintFrom
            anchor.current = { top, fraction: pageFraction(offsets, index, top, atEnd) }
            setPageIndex(index)
        }
    }, [offsets, totalPages])
    function jump(index: number, fraction = 0) {
        const view = viewport.current!
        view.scrollTop = offsets[index] + fraction * (offsets[index + 1] - offsets[index])
        anchor.current = { top: view.scrollTop, fraction }
        setPageIndex(index)
        readViewport()
    }
    const restorePage = useEffectEvent(() => jump(currentPage, anchor.current.fraction))
    useLayoutEffect(() => {
        if (review || !totalPages) return
        restorePage()
        const observer = new ResizeObserver(readViewport)
        observer.observe(viewport.current!)
        return () => observer.disconnect()
    }, [review, readViewport, totalPages])
    const proofPage = useCallback((index: number) => {
        const next = Math.min(index, totalPages - 1)
        if (next === currentPage) return
        anchor.current.fraction = 0
        setPageIndex(next)
    }, [totalPages, currentPage])
    const lowerZoom = stepPreviewZoom(zoomPercent, fitScale, -1)
    const upperZoom = stepPreviewZoom(zoomPercent, fitScale, 1)
    const fitPercent = fitScalePercent(fitScale)

    return (
        <div className={styles.overlay} onClick={() => proof.request(onClose)}>
            <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
                {}
                <div className={styles.header}>
                    <span className={styles.title}>{review ? (system.lang === 'ja' ? '校正' : 'Review') : previewLabel}</span>
                    {props.layoutInfo && <div className={styles.layoutInfo}>{props.layoutInfo}</div>}
                    {(review || onEditLayout) && <button className={styles.headerButton} onClick={() => proof.request(onEditLayout ?? onClose)}>
                        <i aria-hidden="true" className="pi pi-arrow-left" /> {props.backToPagination
                            ? (system.lang === 'ja' ? '配置調整に戻る' : 'Back to page layout')
                            : onEditLayout ? (system.lang === 'ja' ? 'レイアウト編集に戻る' : 'Back to layout')
                            : (system.lang === 'ja' ? '編集に戻る' : 'Back to editor')}</button>}
                    <div className={styles.headerActions}>
                        {!props.empty && <>
                        {isPdfCreating && <span className={styles.exportStatus}>{ui.pdfCreating}</span>}
                        <div className={styles.zoomControls}>
                            <button
                                type="button"
                                className={styles.zoomButton}
                                onClick={() => setZoomPercent(lowerZoom)}
                                title={ui.zoomOut}
                                aria-label={ui.previewZoomOut}
                                disabled={doc === null || lowerZoom === zoomPercent}
                            >−</button>
                            <select
                                className={styles.zoomSelect}
                                value={zoomPercent === null ? 'fit' : String(zoomPercent)}
                                onChange={(event) => {
                                    if (event.target.value === 'fit') anchor.current.fraction = 0
                                    setZoomPercent(event.target.value === 'fit' ? null : Number(event.target.value) as PreviewZoomPercent)
                                }}
                                aria-label={ui.previewZoom}
                                disabled={doc === null}
                            >
                                <option value="fit">{ui.fitToWindow} ({fitPercent}%)</option>
                                {PREVIEW_ZOOM_LEVELS.map(function (level) {
                                    return <option key={level} value={level}>{level}%</option>
                                })}
                            </select>
                            <button
                                type="button"
                                className={styles.zoomButton}
                                onClick={() => setZoomPercent(upperZoom)}
                                title={ui.zoomIn}
                                aria-label={ui.previewZoomIn}
                                disabled={doc === null || upperZoom === zoomPercent}
                            >＋</button>
                        </div>
                        </>}
                        {!review && props.printValues?.button}
                        {!props.empty && <>
                        {!review && <>{props.saveSnapshot && <button className={styles.headerButton} onClick={props.saveSnapshot}
                            title={system.lang === 'ja' ? '帳票・データ・画像などを含む読み取り専用のレイアウトをダウンロード' : 'Download a read-only layout with reports, data and images'}>
                            <i className="pi pi-download" aria-hidden /> {system.lang === 'ja' ? 'データ込みで保存' : 'Save with data'}</button>}
                        {doc?.firstTruncatedPage && <button className={styles.headerButton + ' ' + styles.truncation}
                            onClick={() => {
                                setInspect(true)
                                setKind('text-overflow')
                                setStart(0)
                                jump(doc.firstTruncatedPage! - 1)
                            }}>
                            <i aria-hidden className="pi pi-exclamation-triangle" />
                            {system.lang === 'ja' ? '文字切れ' : 'Truncated text'} · P.{doc.firstTruncatedPage}
                        </button>}
                        <button className={styles.headerButton} aria-pressed={inspect} disabled={!doc || review}
                            onClick={() => { setInspect(!inspect); setKind(''); setStart(0) }}>{system.lang === 'ja' ? '組版検査' : 'Inspect'}</button></>}
                        <button className={styles.headerButton} disabled={!doc}
                            onClick={() => proof.request(() => setReview(!review))}>
                            <i aria-hidden className={review ? 'pi pi-eye' : 'pi pi-comment'} /> {review ? previewLabel : system.lang === 'ja' ? '校正' : 'Review'}
                        </button>
                        {!review && <><button className={styles.headerButton} onClick={() => handlePdf(false)} title={ui.pdfOutput} disabled={isPdfCreating || doc === null}>
                            <i aria-hidden className="pi pi-file-pdf" /> PDF
                        </button>
                        <button className={styles.headerButton} onClick={() => handlePdf(true)} disabled={isPdfCreating || !doc} title={ui.print}>
                            <i aria-hidden className="pi pi-print" /> {ui.print}
                        </button></>}
                        </>}
                        <button className={styles.headerButton} onClick={() => proof.request(onClose)} aria-label={ui.close} title={ui.close}>
                            <i className="pi pi-times" />
                        </button>
                    </div>
                </div>

                {}
                {!review && props.printValues?.panel}
                {inspect && !review && doc && (issues.length === 0
                    ? <div className={styles.inspection} role="status"><i className="pi pi-check-circle" aria-hidden /> {system.lang === 'ja' ? '組版検査が完了しました。問題は見つかりませんでした。' : 'Inspection complete. No issues found.'}</div>
                    : <div className={styles.inspection}>
                    <select value={kind} onChange={e => { setKind(e.target.value); setStart(0) }}>
                        <option value="">{system.lang === 'ja' ? 'すべて' : 'All'} ({issues.length})</option>
                        {Array.from(new Set(issues.map(i => i.code))).map(code =>
                            <option key={code} value={code}>{system.lang === 'ja' ? names[code] : code}</option>)}
                    </select>
                    <button disabled={!start} onClick={() => setStart(start - 100)}>‹</button>
                    {Math.min(start + 1, shown.length)}–{Math.min(shown.length, start + 100)} / {shown.length}
                    <button disabled={start + 100 >= shown.length} onClick={() => setStart(start + 100)}>›</button>
                    {shown.slice(start, start + 100).map((issue, index) => <div key={index}>
                        <button onClick={() => jump(issue.page - 1)}>
                            P.{issue.page} · {system.lang === 'ja' ? names[issue.code] : issue.code} {issue.path} {issue.text} {issue.listing}
                        </button>
                        {props.onLocate && <button onClick={() => props.onLocate!(issue.page, issue.item)}>{system.lang === 'ja' ? '編集元へ' : 'Edit source'}</button>}
                    </div>)}
                </div>)}
                {review && doc && <ProofPanel exit={proof.exit} doc={doc} fonts={fonts} scale={previewScale} ja={system.lang === 'ja'}
                    initialIndex={currentPage} onPageChange={proofPage} onFitScale={setFitScale} name={templatePath || templateName} />}
                {props.empty ?? (!review && <>
                    <div className={styles.body} data-preview-viewport ref={viewport} onScroll={readViewport}>
                        <div className={styles.pages} style={{ width: width + 32, height }}>
                            {doc && doc.pages.slice(range.first, range.end).map((page, i) => {
                                const index = range.first + i
                                const pageWidth = page.width * previewScale
                                return <div key={index} className={styles.pageBlock} style={{ top: offsets[index], width: pageWidth }}>
                                    <div className={styles.pageLabel} style={{ height: pageCaption }}>{system.lang === 'ja' ? (index + 1) + ' ページ' : 'Page ' + (index + 1)}</div>
                                    {index >= range.paintFrom && index < range.paintTo && pageWidth > range.minWidth &&
                                        <div data-print-page={index + 1}>
                                            <ReportPage page={page} fonts={fonts} images={doc.images}
                                                scale={previewScale} tileSize={512} className={styles.canvas} />
                                        </div>}
                                </div>
                            })}
                        </div>
                    </div>
                    {totalPages > 1 ? <PageNavigation index={currentPage} count={totalPages} ja={system.lang === 'ja'}
                        label={system.lang === 'ja' ? 'プレビューページ' : 'Preview page'} go={jump} />
                        : <div className={styles.footer}>{totalPages > 0 ? `${totalPages} ${ui.pageUnit}` : '---'}</div>}
                </>)}
                {printUrl && <iframe key={printUrl} title={ui.print} className={styles.printFrame} src={printUrl}
                    onLoad={e => e.currentTarget.contentWindow!.print()} />}
            </div>
        </div>
    )
}
