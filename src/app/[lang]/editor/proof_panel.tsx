'use client'

import PageNavigation from './page_navigation'
import Image from 'next/image'
import { PREVIEW_ZOOM_LEVELS, maximumPreviewScale, resolvePreviewScale, type PreviewZoomPercent } from './preview_zoom'
import { ReportPage } from 'tsreport-react'
import { useEffect, useEffectEvent, useImperativeHandle, useId, useMemo, useRef, useState, type RefObject, type PointerEvent } from 'react'
import type { Font, RenderDocument } from 'tsreport-core'
import { renderPageToPng } from 'tsreport-core/browser'
import { fetchProxy } from '@/lib/client/utils/fetch_proxy'
import { issueText, isOutstanding, markTarget, proofMark, proofActions, proofReviewer, inkBounds, fitInk, statusEvent, statuses, type InkCut, type Mark, type Point, type ProofAddress,
    type ProofDocument, type ProofPage, type ProofState, type ProofUpdate, type Status } from '@/lib/common/report/proof'
import { Action } from './action'
import { initialMoveInk, eraseInk, penWidth, touchesInk, inkHistory, recordInk, stepInk, type Ink } from './proof_ink'
import { issueActivity } from './proof_activity'
import styles from './proof_panel.module.css'

export type ProofExit = RefObject<((leave: () => void) => void) | null>

export function useProofExit() {
    const exit = useRef<ProofExit['current']>(null)
    function request(leave: () => void) {
        if (exit.current) exit.current(leave)
        else leave()
    }
    return { exit, request }
}

type Props = {
    initialIndex?: number
    onPageChange?(index: number): void
    onFitScale?(scale: number): void
    placement?: boolean
    doc: RenderDocument & ProofDocument
    fonts: Record<string, Font>
    name: string
    scale: number
    exit: ProofExit
    ja: boolean
}
function bookLabel(name: string, ja: boolean, placement?: boolean) {
    const split = placement && /^(.+\.layout|配置見本|Placement) (\d+)$/i.exec(name)
    if (!split) return name
    return split[1]!.replace(/\.layout$/i, '') + ' · ' + (ja ? split[2] + 'ページ目' : 'Page ' + split[2])
}

async function storageName(name: string) {
    const bytes = new TextEncoder().encode(name)
    if (bytes.length <= 150) return name
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    return Array.from(name.split('/').pop()!).slice(0, 20).join('') + ' · ' +
        Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}

function url(address: ProofAddress) {
    return '/api/proofs?' + new URLSearchParams({ ...address })
}
async function post(address: ProofAddress, data: unknown): Promise<ProofState> {
    const response = await fetchProxy(url(address), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    return response.json()
}
type Scope = { label: string; folder: string; workspace: string }
const japan = { open: '未対応', working: '対応中', fixed: '修正済み・確認待ち', closed: '修正確認済み', returned: '差し戻し' }
const english = { open: 'Open', working: 'In progress', fixed: 'Awaiting review', closed: 'Verified', returned: 'Returned' }

export default function ProofPanel(props: Props) {
    const { ja, placement } = props
    const [scopes, setScopes] = useState<Scope[]>([])
    const [scope, setScope] = useState(0)
    const [names, setNames] = useState<string[]>([])
    const name = props.name.trim() || (ja ? '名称未設定' : 'Untitled')
    const [choosing, setChoosing] = useState(false)
    const picker = useRef<HTMLDialogElement>(null)
    const [opening, setOpening] = useState(false)
    const [book, setBook] = useState('')
    const [session, setSession] = useState<{ address: ProofAddress; proof: ProofState; label: string }>()
    useEffect(() => {
        let active = true
        async function start() {
            const tree = await Action.getWorkspaceTree()
            const list = [
                { workspace: tree.own.workspaceKey, folder: '', label: ja ? '個人用' : 'Private' },
                ...tree.sharedOutPaths.map(folder => ({ workspace: tree.own.workspaceKey, folder, label: folder })),
                ...tree.sharedIn.filter(s => s.canRead).map(s => ({ workspace: s.ownerWorkspaceKey, folder: s.path, label: s.ownerLabel + '/' + s.path })),
            ]
            const address: ProofAddress = { workspace: tree.own.workspaceKey, folder: '', name: await storageName(name) }
            if (placement) address.scope = 'placement'
            const proof = await (await fetchProxy(url(address))).json()
            if (active) {
                setScopes(list)
                setSession({ address, proof, label: list[0]!.label })
            }
        }
        void start()
        return () => { active = false }
    }, [ja, placement, name])
    const current = scopes[scope]
    useEffect(() => {
        if (!current || !choosing) return
        const address: ProofAddress = { workspace: current.workspace, folder: current.folder, name: '_' }
        if (placement) address.scope = 'placement'
        let active = true
        void fetchProxy(url(address) + '&list=1').then(r => r.json()).then(result => { if (active) setNames(result) })
        return () => { active = false }
    }, [current, choosing, placement])
    async function open(title: string) {
        const address: ProofAddress = { workspace: current.workspace, folder: current.folder, name: title }
        if (placement) address.scope = 'placement'
        setOpening(true)
        try {
            const proof = await (await fetchProxy(url(address))).json()
            setSession({ address, proof, label: current.label })
            picker.current!.close()
        } finally { setOpening(false) }
    }
    const canCreate = !opening && !!book.trim() && !names.includes(book.trim())
    if (!session) return <div className={styles.start} role="status">{ja ? '校正を開いています…' : 'Opening review…'}</div>
    return <>
        <Review key={url(session.address)} {...props} {...session} scopeLabel={session.label}
            close={() => {
                setNames([]); setBook(''); setChoosing(true)
                setScope(scopes.findIndex(s => s.workspace === session.address.workspace && s.folder === session.address.folder))
                picker.current!.showModal()
            }} />
        <dialog ref={picker} aria-label={ja ? '校正の切り替え' : 'Switch review'} className={styles.picker}
            onClose={() => setChoosing(false)} onCancel={e => { if (opening) e.preventDefault() }}>
            <div className={styles.start}>
                <div className={styles.bar}><strong>{ja ? '校正の切り替え' : 'Switch review'}</strong>
                    <button disabled={opening} aria-label={ja ? '閉じる' : 'Close'} onClick={() => picker.current!.close()}>×</button></div>
                <label>{ja ? '保存先' : 'Location'}
                    <select disabled={opening} value={scope} onChange={e => { setScope(Number(e.target.value)); setNames([]) }}>
                        {scopes.map((s, i) => <option key={i} value={i}>{s.label}</option>)}
                    </select>
                </label>
                {names.length > 0 && <strong>{ja ? '保存した校正' : 'Saved reviews'}</strong>}
                {names.map(n => <button key={n} disabled={opening} onClick={() => open(n)}>{bookLabel(n, ja, placement)}</button>)}
                <form onSubmit={e => {
                    e.preventDefault()
                    if (!canCreate) return
                    void open(book.trim())
                }}>
                    <input aria-label={ja ? '校正名' : 'Review name'} placeholder={ja ? '新しい校正の名前' : 'New review name'}
                        value={book} maxLength={50} onChange={e => setBook(e.target.value)} />
                    <button disabled={!canCreate}>{ja ? '新規作成' : 'Create'}</button>
                </form>
            </div>
        </dialog>
    </>
}

// Composite pen and eraser passes in order. The browser rasterizes this
// luminance mask at the current zoom without changing the document image.
function InkLayer({ paths, cuts, color }: { paths: Point[][]; cuts?: InkCut[]; color: string }) {
    const id = useId()
    const strokes = paths.map((path, i) => <polyline key={i} points={[path[0], ...path].join(' ')} fill="none"
        strokeWidth={penWidth} strokeLinecap="round" strokeLinejoin="round" />)
    if (!cuts?.length) return <g stroke={color}>{strokes}</g>
    return <>
        <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%" stroke="white">
            {cuts.map(({ after, radius, path }, i) => {
                const added = strokes.slice(i === 0 ? 0 : cuts[i - 1]!.after, after)
                return <g key={i}>
                    {added}
                    <polyline points={[path[0], ...path].join(' ')} fill="none" stroke="black"
                        strokeWidth={2 * radius} strokeLinecap="round" strokeLinejoin="round" />
                </g>
            })}
            {strokes.slice(cuts.at(-1)!.after)}
        </mask>
        <rect width="100%" height="100%" fill={color} mask={'url(#' + id + ')'} pointerEvents="none" />
    </>
}

function Detail({ mark, other, sheet, src, alt }: {
    mark: Mark; other?: Mark; sheet: ProofPage; src: string; alt: string
}) {
    const focus = mark.point ?? [sheet.width / 2, sheet.height / 2]
    const second = other?.point ?? focus
    const first = inkBounds(focus, mark.strokes)
    const last = other ? inkBounds(second, other.strokes) : first
    const x = Math.min(first.left, last.left), y = Math.min(first.top, last.top)
    const w = Math.max(first.right, last.right) - x, h = Math.max(first.bottom, last.bottom) - y
    const box = Math.min(sheet.width, Math.max(150, w + 32, (h + 32) * 2))
    const height = Math.min(sheet.height, Math.max(box / 2, h + 32))
    const left = Math.max(0, Math.min(sheet.width - box, x + (w - box) / 2))
    const top = Math.max(0, Math.min(sheet.height - height, y + (h - height) / 2))
    return <div className={styles.thumb} style={{ aspectRatio: box / height }}>
        <div style={{ position: 'absolute', width: sheet.width / box * 100 + '%', height: sheet.height / height * 100 + '%',
            top: -top / height * 100 + '%', left: -left / box * 100 + '%' }}>
            <Image fill unoptimized src={src} alt={alt} />
            <svg viewBox={'0 0 ' + sheet.width + ' ' + sheet.height}>
                <InkLayer paths={mark.strokes} cuts={mark.cuts} color="#ce2538" />
                {mark.point && <circle cx={focus[0]} cy={focus[1]} r={box / 27} fill="#1764bc" stroke="white" strokeWidth={box / 90} />}
            </svg>
        </div>
    </div>
}

function Review({ doc, initialIndex = 0, onPageChange, onFitScale, fonts, scale: previewScale, ja, placement, exit, address, proof, close, scopeLabel }: Props & {
    address: ProofAddress; proof: ProofState; close(): void; scopeLabel: string
}) {
    const [data, setData] = useState(proof)
    const [versionId, setVersion] = useState(data.versions.at(-1)?.id ?? '')
    const [page, setPage] = useState(() => Math.min(initialIndex, (proof.versions.at(-1) ?? doc).pages.length - 1))
    useEffect(() => { onPageChange?.(page) }, [page, onPageChange])
    const [selected, select] = useState<number>()
    const [status, filter] = useState('all')
    const [search, setSearch] = useState('')
    const [text, setText] = useState('')
    const [revising, setRevising] = useState(false)
    const paperText = useRef<HTMLTextAreaElement>(null)
    const [assignee, setAssignee] = useState('')
    const [history, setHistory] = useState(() => inkHistory())
    const [drawing, setDrawing] = useState<Ink>()
    const [eraserWidth, setEraserWidth] = useState(18)
    const eraserCursor = useMemo(() => {
        const center = eraserWidth / 2 + 2
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${2 * center}" height="${2 * center}"><circle cx="${center}" cy="${center}" r="${eraserWidth / 2}" fill="white" fill-opacity=".5" stroke="#252e38"/></svg>`
        return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${center} ${center}, crosshair`
    }, [eraserWidth])
    const [tool, setTool] = useState<'pointer' | 'text' | 'pen' | 'eraser' | 'page'>('pointer')
    const [editing, setEditing] = useState(false)
    const [showSearch, setShowSearch] = useState(false)
    const comment = useRef<HTMLTextAreaElement>(null)
    const [attempt, setAttempt] = useState<Status>()
    const confirm = useRef<HTMLDialogElement>(null)
    const pending = useRef<() => void>(() => {})
    const [progress, setProgress] = useState<number>()
    const [compare, setCompare] = useState(false)
    const [sending, setSending] = useState(false)
    const cancel = useRef(false)
    const scroller = useRef<HTMLDivElement>(null)
    const pointer = useRef<{ id: number; last: Point; ink: Ink; initial: Ink; mode: typeof tool | 'move'; origin: Point; issue?: number; bounds?: ReturnType<typeof inkBounds> } | null>(null)
    const saved = data.versions.find(v => v.id === versionId)
    const [areaWidth, setAreaWidth] = useState(0)
    const [areaHeight, setAreaHeight] = useState(0)
    const [zoom, setZoom] = useState<PreviewZoomPercent | 'width'>(null)
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => {
            setAreaWidth(entry!.contentRect.width)
            setAreaHeight(entry!.contentRect.height)
        })
        observer.observe(scroller.current!)
        return () => observer.disconnect()
    }, [])
    const version = saved ?? { id: '', pages: doc.pages }
    const sheet = version.pages[page]!
    const ink = drawing ?? (tool === 'pointer' ? { paths: [] } : history.present)
    const paths = ink.paths
    const cuts = ink.cuts
    const marker = ink.pin ?? paths[0]?.[0]
    const thread = selected === undefined ? undefined : data.threads[selected]
    const [changes, setChanges] = useState(false)
    const entries = useMemo(() => thread ? issueActivity(thread) : [], [thread])
    const last = thread?.events.at(-1)
    const labels = ja ? japan : english
    const drawingTool = tool === 'pen' || tool === 'eraser'
    const body = thread ? issueText(thread) : ''
    const draft = revising || tool !== 'pointer'
    const locked = sending || progress !== undefined
    const dirty = !!drawing || (editing ? history.past.length > 0 : !!marker) || (revising ? text !== body : !!text) || assignee !== (last?.assignee ?? '')
    const canSend = revising ? !!text.trim() && text.trim() !== body : attempt ? !!text.trim() : draft
        ? editing ? history.past.length > 0 : tool === 'page' ? !!text.trim() : !!marker && (paths.length > 0 || !!text.trim())
        : !!thread && (!!text.trim() || assignee !== last?.assignee)
    const actions = thread && saved ? proofActions(thread, data.versions, data.user, version.id) : []
    const state = thread && statusEvent(thread)
    const items = data.threads.map((t, i) => ({ t, i, event: t.events.at(-1)!, mark: saved && proofMark(t, data.versions, saved) }))
    const key = data.versions.length ? 'proof-read:' + data.user + ':' + data.versions[0].id : undefined
    const [read, setRead] = useState<Record<number, number>>(() => {
        const value = key && localStorage.getItem(key)
        return value ? JSON.parse(value) : {}
    })
    if (key && selected !== undefined && thread && read[selected] !== thread.events.length) {
        setRead({ ...read, [selected]: thread.events.length })
    }
    useEffect(() => {
        if (key) localStorage.setItem(key, JSON.stringify(read))
    }, [key, read])
    const [unreadAtFilter, setUnreadAtFilter] = useState<Record<number, number>>({})
    const visible = items.filter(({ t, i, event, mark }) =>
        (status === 'all' || status === 'unread' && unreadAtFilter[i] !== t.events.length || status === 'unfinished' && event.status !== 'closed' || (status === 'pending' ? isOutstanding(event.status) : event.status === status)) &&
        (!search || [String(i + 1), 'p.' + ((mark ?? t.events[0].mark!).page + 1), event.assignee,
            ...t.events.flatMap(e => [e.text, e.author])].join(' ').toLowerCase().includes(search.toLowerCase())))
    const pos = visible.findIndex(item => item.i === selected)
    const original = thread?.events[0].mark
    const firstVersion = data.versions.find(v => v.id === original?.version)
    const before = original && firstVersion?.pages[original.page]
    const compareCurrent = compare && saved === firstVersion
    const afterIndex = compareCurrent ? Math.min(page, doc.pages.length - 1) : page
    const after = compareCurrent ? doc.pages[afterIndex]! : sheet
    const fit = Math.min(areaWidth / sheet.width, areaHeight / sheet.height)
    // The discussion panel and scrollbars reduce the width available to the proof.
    useEffect(() => {
        if (areaWidth > 0 && areaHeight > 0) onFitScale?.(maximumPreviewScale(after.width, after.height, areaWidth, areaHeight))
    }, [areaWidth, areaHeight, after.width, after.height, onFitScale])
    const scale = placement && fit > 0 ? zoom === 'width' ? areaWidth / sheet.width : resolvePreviewScale(zoom, fit) : previewScale
    const viewScale = compare && before && areaWidth > 16 ? Math.min(scale, (areaWidth - 16) / (before.width + after.width)) : scale
    const latest = data.versions.at(-1)
    const oldVersion = saved && saved !== latest
    const timeline = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight
    }, [selected, entries, changes])
    function reset() {
        setChanges(false); setRevising(false); setAttempt(undefined); setText(''); setHistory(inkHistory()); setTool('pointer'); setEditing(false); setAssignee(last?.assignee ?? '')
    }
    function navigate(id: string, index: number, point?: Point) {
        setVersion(id); setPage(index)
        requestAnimationFrame(() => {
            const area = scroller.current
            if (!area) return
            const paper = area.querySelector<HTMLElement>('[data-proof-page]')!
            const rect = paper.getBoundingClientRect()
            const parent = area.getBoundingClientRect()
            area.scrollBy(rect.left - parent.left + (point ? point[0] * scale : 0) - area.clientWidth / 2,
                point ? rect.top - parent.top + point[1] * scale - area.clientHeight / 2 : -area.scrollTop)
        })
    }
    function jump(i: number) {
        reset()
        const entry = items[i]!
        const change = statusEvent(entry.t)
        const correction = change.status === 'fixed' || change.status === 'closed'
            ? data.versions.find(v => v.id === change.version) : undefined
        const origin = entry.t.events[0].mark!
        const mark = correction ? proofMark(entry.t, data.versions, correction) : entry.mark
        select(i); setAssignee(entry.event.assignee); setCompare(false)
        if (mark) navigate(mark.version, mark.page, mark.point)
        else if (correction) {
            setCompare(true)
            navigate(correction.id, Math.min(origin.page, correction.pages.length - 1))
        } else navigate(origin.version, origin.page, origin.point)
    }
    async function publish(initial?: ProofUpdate) {
        const upload = crypto.randomUUID()
        const pages: ProofPage[] = []
        cancel.current = false
        setProgress(0)
        let published = false
        try {
            for (const [index, sheet] of doc.pages.entries()) {
                if (cancel.current) return undefined
                const png = await renderPageToPng(sheet, { images: doc.images, fonts, scale: 2, devicePixelRatio: 1 })
                await fetchProxy(url(address) + '&upload=' + upload + '&page=' + index, { method: 'PUT', body: png })
                pages.push({ width: sheet.width, height: sheet.height, targets: doc.proofTargets?.[index] ?? [] })
                setProgress(index + 1)
            }
            if (cancel.current) return
            const result = await post(address, { action: 'publish', upload, pages, previous: data.versions.at(-1)?.id ?? null, initial })
            published = true
            setData(result); setVersion(result.versions.at(-1)!.id)
            if (!initial) {
                reset(); setCompare(false)
                const target = thread && proofMark(thread, result.versions, result.versions.at(-1)!)
                setPage(target?.page ?? Math.min(page, doc.pages.length - 1))
            }
            return result
        } finally {
            setProgress(undefined)
            if (!published) await post(address, { action: 'discard', upload })
        }
    }
    async function send(next?: Status, takeover?: true) {
        const command: ProofUpdate = { takeover, thread: selected, expected: thread?.events.length, version: version.id, text, status: next }
        if (assignee !== (last?.assignee ?? '')) command.assignee = assignee
        if (revising) command.reviseText = true
        else if (draft) {
            const source = saved?.pages[page] ?? { targets: doc.proofTargets?.[page] ?? [], width: sheet.width, height: sheet.height }
            command.mark = { page, version: version.id, strokes: paths, cuts, point: marker, target: marker && markTarget(source, marker)?.id }
        }
        setSending(true)
        try {
            const result = saved ? await post(address, { action: 'post', update: command }) : await publish(command)
            if (!result) return false
            const index = selected ?? result.threads.length - 1
            setData(result); select(index); reset(); setAssignee(result.threads[index]!.events.at(-1)!.assignee)
            return true
        } finally { setSending(false) }
    }
    function point(e: PointerEvent<SVGSVGElement>): Point {
        const rect = e.currentTarget.getBoundingClientRect()
        return [Math.min(sheet!.width, Math.max(0, (e.clientX - rect.left) * sheet!.width / rect.width)),
            Math.min(sheet!.height, Math.max(0, (e.clientY - rect.top) * sheet!.height / rect.height))]
    }
    function request(leave: () => void) {
        if (locked || drawing) return
        if (!dirty) { leave(); return }
        pending.current = leave
        confirm.current!.showModal()
    }
    useImperativeHandle(exit, () => request)
    function clearSelection() {
        reset(); select(undefined); setAssignee(''); setCompare(false)
    }
    function begin(mode: typeof tool) {
        if (mode === tool && !revising) return
        if ((drawingTool || editing) && (mode === 'pen' || mode === 'eraser')) { setTool(mode); return }
        request(() => {
            clearSelection()
            setTool(mode)
            if (mode === 'page') requestAnimationFrame(() => comment.current?.focus())
        })
    }
    async function commitMove(index: number, next: typeof history) {
        const { paths, pin, cuts } = next.present
        const update: ProofUpdate = {
            version: version.id, thread: index, expected: data.threads[index]!.events.length, text: '',
            mark: { version: version.id, page, strokes: paths, cuts, point: pin, target: pin && markTarget(saved!.pages[page]!, pin)?.id },
        }
        setDrawing(next.present)
        setSending(true)
        try {
            const result = await post(address, { action: 'post', update })
            setData(result)
            setHistory(next)
        } finally {
            setDrawing(undefined)
            setSending(false)
        }
    }
    function step(redo: boolean) {
        if (locked || drawing || tool === 'pointer' && dirty || !(redo ? history.future : history.past).length) return
        const next = stepInk(history, redo)
        if (tool === 'pointer') void commitMove(selected!, next)
        else {
            setHistory(next)
            if (tool === 'eraser' && !next.present.paths.length) setTool('pen')
        }
    }
    const keyboard = useEffectEvent((e: KeyboardEvent) => {
        if (e.isComposing || confirm.current?.open || e.target instanceof Element && e.target.closest('dialog')) return
        const key = e.key.toLowerCase()
        const mod = e.ctrlKey || e.metaKey
        const input = e.target instanceof HTMLElement && e.target.closest('textarea,input,[contenteditable=true]')
        if (mod && (key === 'z' || key === 'y')) {
            e.stopPropagation()
            if (input) return
            e.preventDefault()
            step(key === 'y' || e.shiftKey)
        } else if (mod && (key === 's' || key === 'enter')) {
            e.preventDefault(); e.stopPropagation()
            if (canSend && !locked && !drawing) void send(attempt)
        } else if (key === 'escape' && e.target instanceof HTMLSelectElement) {
            // Let the native menu close without dismissing the draft.
            e.stopPropagation()
        } else if (key === 'escape' && (draft || thread)) {
            e.preventDefault(); e.stopPropagation()
            if (pointer.current) { pointer.current = null; setDrawing(undefined) }
            else request(clearSelection)
        }
    })
    useEffect(() => {
        function onKey(e: KeyboardEvent) { keyboard(e) }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
    }, [])
    function start(e: PointerEvent<SVGSVGElement>) {
        if (revising) { request(reset); return }
        if (locked || !e.isPrimary || e.button !== 0 || pointer.current || tool === 'page') return
        const p = point(e)
        const hit = (e.target as Element).closest('[data-issue]')
        let initial = history.present
        let mode: typeof tool | 'move' = tool
        let issue: number | undefined
        if (mode === 'pointer') {
            if (!hit) {
                if (thread) request(clearSelection)
                return
            }
            const i = Number(hit.getAttribute('data-issue'))
            if (dirty || !data.writable || saved !== data.versions.at(-1)) { request(() => jump(i)); return }
            const mark = items[i]!.mark!
            issue = i
            if (selected !== i) reset()
            select(i); setAssignee(items[i]!.event.assignee)
            initial = initialMoveInk(mark)
            mode = 'move'
        } else if (mode === 'text') {
            setHistory(recordInk(history, { paths: [], pin: p }))
            requestAnimationFrame(() => paperText.current?.focus())
            return
        }
        e.currentTarget.setPointerCapture(e.pointerId)
        const next = mode === 'pen' ? { ...initial, paths: [...initial.paths, [p]] } : initial
        pointer.current = { id: e.pointerId, last: p, ink: next, mode, initial, origin: p, issue,
            bounds: mode === 'move' ? inkBounds(initial.pin ?? p, initial.paths, initial.cuts) : undefined }
        if (mode === 'eraser') drag(e)
        if (mode === 'pen') setDrawing(next)
    }
    function drag(e: PointerEvent<SVGSVGElement>, finish = false) {
        const gesture = pointer.current
        if (!gesture || gesture.id !== e.pointerId) return
        const p = point(e)
        const { last, mode, origin } = gesture
        let initial = gesture.initial
        let next = gesture.ink
        if (mode === 'move') {
            if (Math.hypot(p[0] - origin[0], p[1] - origin[1]) * scale > 3 || next !== initial) {
                const start = initial.pin ?? origin
                const pin: Point = [Math.max(0, Math.min(sheet.width, start[0] + p[0] - origin[0])),
                    Math.max(0, Math.min(sheet.height, start[1] + p[1] - origin[1]))]
                const moved = fitInk({ point: start, page, version: version.id, strokes: initial.paths, cuts: initial.cuts },
                    pin, sheet, gesture.bounds)
                next = { pin: moved.point, paths: moved.strokes, cuts: moved.cuts }
            }
        } else if (mode === 'eraser') {
            const radius = eraserWidth / (2 * scale)
            // A gesture owns one discussion, even if it crosses another reviewer's ink.
            if (!editing && !history.past.length && !initial.paths.length && saved && saved === latest) {
                const item = visible.findLast(({ mark }) => {
                    if (mark?.page !== page) return false
                    return touchesInk(mark.strokes, last, p, radius)
                })
                if (item) {
                    initial = { paths: item.mark!.strokes, cuts: item.mark!.cuts, pin: item.mark!.point }
                    gesture.initial = initial
                    next = initial
                    select(item.i); setAssignee(item.event.assignee); setEditing(true)
                    setHistory(inkHistory(initial.paths, initial.pin, initial.cuts))
                }
            }
            next = eraseInk(initial, next, last, p, radius)
        } else if (last[0] !== p[0] || last[1] !== p[1]) {
            next = { ...next, paths: [...next.paths.slice(0, -1), [...next.paths.at(-1)!, p]] }
        }
        if (finish) {
            pointer.current = null
            setDrawing(undefined)
            if (mode === 'move' && next !== initial) {
                const base = selected === gesture.issue && (history.past.length || history.future.length)
                    ? history : inkHistory(initial.paths, initial.pin, initial.cuts)
                void commitMove(gesture.issue!, recordInk(base, next))
            } else if (mode !== 'move' && next !== initial) {
                setHistory(prev => recordInk(prev, next))
                if (mode === 'eraser' && !next.paths.length) setTool('pen')
            }
        } else {
            gesture.last = p; gesture.ink = next
            if (next !== initial) setDrawing(next)
        }
    }
    function cancelStroke(e: PointerEvent<SVGSVGElement>) {
        if (pointer.current?.id === e.pointerId) {
            pointer.current = null
            setDrawing(undefined)
        }
    }
    function image(version: string, index: number) {
        return url(address) + '&version=' + version + '&page=' + index
    }
    const creating = progress !== undefined
    const active = editing || drawing && tool === 'pointer'
    const statusActions = ja
        ? { working: '対応を始める', fixed: '確認を依頼する', closed: '修正を確認する', returned: '差し戻す', open: '再開する' }
        : { working: 'Start work', fixed: 'Request review', closed: 'Verify fix', returned: 'Return', open: 'Reopen' }
    const tools = [
        ['pointer', 'arrow-up-left', ja ? '選択' : 'Select'],
        ['pen', 'pencil', ja ? 'ペン' : 'Pen'],
        ['eraser', 'eraser', ja ? '消しゴム' : 'Eraser'],
        ['text', 'comment', ja ? 'コメント' : 'Comment'],
        ['page', 'file', ja ? 'ページ全体' : 'Whole page'],
    ] as const
    const canErase = paths.length > 0 || (!editing && !history.past.length && saved === latest &&
        visible.some(({ mark }) => mark?.page === page && mark.strokes.length > 0))
    const selectedMark = selected === undefined ? undefined : items[selected]?.mark
    const issueAction = revising || editing ? (ja ? '指摘を更新' : 'Update issue') : (ja ? '指摘を追加' : 'Add issue')
    const newComment = tool === 'text' && !!marker
    const moving = !!drawing && tool === 'pointer'
    const anchor = moving || newComment ? marker : selectedMark?.page === page ? selectedMark.point : undefined
    const canEditText = thread && data.writable && thread.events[0]!.user === data.user
    function revise() {
        request(() => {
            reset(); setCompare(false); setRevising(true); setText(body)
            requestAnimationFrame(() => (paperText.current ?? comment.current)?.focus())
        })
    }
    const title = revising ? (ja ? 'コメントを編集' : 'Edit comment') : editing ? (ja ? '指摘を編集' : 'Edit issue')
        : tool === 'page' ? (ja ? 'ページ全体への指摘' : 'Page comment')
        : drawingTool ? (ja ? '手書きの指摘' : 'Drawing') : (ja ? 'コメント' : 'Comment')
    const submitAction = attempt ? statusActions[attempt] : draft ? issueAction
        : !text.trim() && dirty ? (ja ? '担当を変更' : 'Assign') : (ja ? '返信' : 'Reply')
    const draftLabel = revising ? (ja ? 'コメント' : 'comment') : editing ? (ja ? '指摘' : 'issue')
        : draft ? title : attempt ? statusActions[attempt] : text.trim() ? (ja ? '返信' : 'reply') : (ja ? '担当者' : 'assignment')
    function changePage(index: number) {
        request(() => { clearSelection(); navigate(version.id, index) })
    }
    return <div className={styles.review}>
        <dialog ref={confirm} className={styles.confirm} aria-label={ja ? '未保存の変更' : 'Unsaved changes'}>
            <strong>{ja ? draftLabel + (draft && !revising && !editing ? 'を追加しますか？' : 'の変更を保存しますか？') : 'Save changes to the ' + draftLabel + '?'}</strong>
            <div className={styles.bar}>
                <button disabled={locked} onClick={() => confirm.current!.close()}>{ja ? '編集を続ける' : 'Keep editing'}</button>
                <button disabled={locked} onClick={() => { confirm.current!.close(); reset(); pending.current() }}>{ja ? '破棄' : 'Discard'}</button>
                {canSend && <button className={styles.primary} disabled={locked} onClick={async () => {
                    confirm.current!.close()
                    if (await send(attempt)) pending.current()
                }}>{submitAction}</button>}
            </div>
        </dialog>
        <div className={styles.work}>
            <div className={styles.bar}>
                <button className={styles.scope} title={ja ? '校正の切り替え' : 'Switch review'} disabled={locked} onClick={() => request(close)}>
                    <i aria-hidden="true" className={'pi ' + (address.folder ? 'pi-users' : 'pi-lock')} /> {scopeLabel} · {bookLabel(address.name, ja, placement)} <i aria-hidden="true" className="pi pi-angle-down" />
                </button>
                {data.versions.length > 0 && <select aria-label={ja ? '校正版' : 'Version'} disabled={locked} value={version.id} onChange={e => {
                    const id = e.target.value
                    const target = data.versions.find(v => v.id === id)
                    request(() => {
                        clearSelection()
                        navigate(id, Math.min(page, (target ?? doc).pages.length - 1))
                    })
                }}><option value="">{ja ? '編集中の用紙' : 'Current preview'}</option>
                    {data.versions.map((v, i) => <option key={v.id} value={v.id}>{ja ? '第' + (i + 1) + '版' : 'Version ' + (i + 1)} · {new Date(v.at).toLocaleString()}</option>)}</select>}
                {placement && !compare && <select aria-label={ja ? '表示倍率' : 'Zoom'} value={zoom ?? 'fit'} onChange={e => {
                    const value = e.target.value
                    setZoom(value === 'fit' ? null : value === 'width' ? 'width' : Number(value) as PreviewZoomPercent)
                }}>
                    <option value="fit">{ja ? '全体を表示' : 'Fit page'}</option>
                    <option value="width">{ja ? '幅に合わせる' : 'Fit width'}</option>
                    {PREVIEW_ZOOM_LEVELS.map(z => <option key={z} value={z}>{z}%</option>)}
                </select>}
                {creating ? <button onClick={() => { cancel.current = true }}>{progress} / {doc.pages.length} · {ja ? '中断' : 'Cancel'}</button> :
                    data.writable && !saved && !dirty && <button disabled={locked} onClick={() => void publish()}>
                        <i aria-hidden="true" className="pi pi-save" /> {ja ? '校正版を保存' : 'Save version'}</button>}
            </div>
            {compare && before && original && <div className={styles.comparison}>
                <b>{ja ? '指摘時' : 'Original'} · P.{original.page + 1}</b>
                <b>{compareCurrent ? (ja ? '編集中' : 'Current preview') : (ja ? '第' + (data.versions.indexOf(saved!) + 1) + '版' : 'Version ' + (data.versions.indexOf(saved!) + 1))} · P.{afterIndex + 1}</b>
                <button onClick={() => setCompare(false)}>{ja ? '比較を終了' : 'End comparison'}</button>
            </div>}
            {data.writable && !compare && <div className={styles.tools} role="group" aria-label={ja ? '校正ツール' : 'Review tools'}>
                {tools.map(([mode, icon, label]) => <span key={mode} className={styles.tool}>
                    <button disabled={locked || (mode === 'eraser' && !canErase)}
                        aria-pressed={mode === tool} onClick={() => begin(mode)}>
                        <i aria-hidden="true" className={'pi pi-' + icon} /> {label}
                        {mode === 'pen' && <svg aria-hidden width="22" height="12" viewBox="0 0 22 12">
                            <title>{ja ? `赤ペン ${penWidth} pt` : `Red pen ${penWidth} pt`}</title>
                            <path d="M2 9Q8 0 12 6T20 3" fill="none" stroke="#ce2538" strokeWidth={penWidth} strokeLinecap="round" />
                        </svg>}
                    </button>
                    {mode === 'eraser' && <label className={styles.toolWidth}>
                        {ja ? '消しゴムの幅' : 'Eraser width'}
                        <select disabled={locked || !canErase || tool !== 'eraser'}
                            value={eraserWidth} onChange={e => setEraserWidth(Number(e.target.value))}>
                            {[8, 18, 30].map(size => <option key={size} value={size}>{size} px</option>)}
                        </select>
                    </label>}
                </span>)}
                <span className={styles.divider} />
                <button title="⌘/Ctrl + Z" disabled={locked || tool === 'pointer' && dirty || !history.past.length} onClick={() => step(false)}>
                    <i aria-hidden="true" className="pi pi-undo" /> {ja ? '元に戻す' : 'Undo'}</button>
                <button title="⌘/Ctrl + Shift + Z" disabled={locked || tool === 'pointer' && dirty || !history.future.length} onClick={() => step(true)}>
                    <i aria-hidden="true" className="pi pi-undo" style={{ transform:'scaleX(-1)' }} /> {ja ? 'やり直す' : 'Redo'}</button>
                <button disabled={locked || !paths.length} onClick={() => {
                    setHistory(recordInk(history, { paths: [], pin: history.present.pin }))
                    if (tool === 'eraser') setTool('pen')
                }}>
                    <i aria-hidden="true" className="pi pi-trash" /> {ja ? '手書きをすべて消す' : 'Clear all ink'}</button>
            </div>}
            <div className={styles.scroller} ref={scroller}>
                {compare && firstVersion && original && before && <div data-page-label={ja ? (original.page + 1) + ' ページ' : 'Page ' + (original.page + 1)} className={styles.sheet}
                    style={{ width: before.width * viewScale, height: before.height * viewScale }}>
                    <Image unoptimized fill alt={ja ? '指摘時' : 'Original'} src={image(firstVersion.id, original.page)} />
                    <svg viewBox={'0 0 ' + before.width + ' ' + before.height}>
                        <InkLayer paths={original.strokes} cuts={original.cuts} color="#ce2538" />
                        {original.point && <circle cx={original.point[0]} cy={original.point[1]} r={5} fill="#ce2538" />}
                    </svg>
                </div>}
                <div data-proof-page data-page-label={ja ? (afterIndex + 1) + ' ページ' : 'Page ' + (afterIndex + 1)} className={styles.sheet} style={{ width: after.width * viewScale, height: after.height * viewScale }}>
                    {saved && !compareCurrent
                        ? <Image alt={'P.' + (page + 1)} src={image(saved.id, page)} fill unoptimized />
                        : <ReportPage background={null} page={doc.pages[afterIndex]!} images={doc.images} fonts={fonts} scale={viewScale} tileSize={512} />}
                    <svg viewBox={'0 0 ' + after.width + ' ' + after.height} onPointerDown={start} onPointerMove={e => drag(e)}
                        onPointerUp={e => drag(e, true)} onPointerCancel={cancelStroke} onLostPointerCapture={cancelStroke}
                        style={{ touchAction: draft ? 'none' : 'auto', pointerEvents: compare ? 'none' : 'auto',
                            cursor: tool === 'eraser' ? eraserCursor : moving ? 'grabbing' : draft ? 'crosshair' : 'default' }}>
                        {!compareCurrent && visible.map(({ i, mark }) => mark?.page === page && !(active && selected === i) &&
                            <g key={i} data-issue={i} style={{ cursor: !draft ? data.writable && !oldVersion ? 'grab' : 'pointer' : 'inherit' }}>
                            <InkLayer paths={mark.strokes} cuts={mark.cuts} color={i === selected ? '#1264c0' : '#ce2538'} />
                            <g transform={'translate(' + Math.min(sheet.width - 10, Math.max(10, mark.point?.[0] ?? 16)) + ' ' +
                                Math.min(sheet.height - 10, Math.max(10, mark.point?.[1] ?? 16)) + ')'}>
                                <circle r={10} fill={i === selected ? '#1264c0' : '#ce2538'} />
                                <text fill="white" fontSize={9} textAnchor="middle" y={3}>{i + 1}</text>
                            </g>
                        </g>)}
                        <InkLayer paths={paths} cuts={cuts} color="#ce2538" />
                        {marker && (active ? <g transform={'translate(' + marker[0] + ' ' + marker[1] + ')'}>
                            <circle r={10} fill="#1264c0" />
                            <text fill="white" fontSize={9} textAnchor="middle" y={3}>{selected! + 1}</text>
                        </g> : !drawingTool && <circle cx={marker[0]} cy={marker[1]} r={4} fill="#ce2538" />)}
                    </svg>
                    {anchor && !compare && (newComment || revising || (!draft || moving) && body) &&
                        <div className={styles.note} style={{
                            left: Math.max(0, Math.min(after.width * viewScale - 216, anchor[0] * viewScale + 14)),
                            top: Math.max(0, Math.min(after.height * viewScale - (newComment || revising ? 120 : 52), anchor[1] * viewScale + 14)),
                        }}>
                            {newComment || revising ? <>
                                <textarea ref={paperText} aria-label={ja ? '付箋の本文' : 'Note text'} placeholder={ja ? 'ここにコメントを入力' : 'Add a comment'}
                                    disabled={locked} rows={3} value={text} onChange={e => setText(e.target.value)} />
                                <div className={styles.bar}>
                                    <button disabled={locked} onClick={reset}>{ja ? 'キャンセル' : 'Cancel'}</button>
                                    <button className={styles.primary} disabled={!canSend || locked} onClick={() => send()}>
                                        {issueAction}</button>
                                </div>
                            </> : canEditText && !moving ? <button className={styles.noteText} disabled={locked}
                                aria-label={ja ? '付箋の本文を編集' : 'Edit note'} onClick={revise}>
                                <span>{body}</span><i aria-hidden="true" className="pi pi-pencil" />
                            </button> : <span>{body}</span>}
                        </div>}
                </div>
            </div>
            {version.pages.length > 1 && <PageNavigation index={page} count={version.pages.length} ja={ja}
                label={ja ? '校正ページ' : 'Proof page'} disabled={locked} go={changePage} />}
        </div>
        <aside className={styles.side}>
            {!thread && !draft && <>
                <div className={styles.bar}>
                    <strong>{ja ? '指摘一覧' : 'Issues'} · {visible.length}</strong>
                    <button aria-label={ja ? '指摘を検索' : 'Search issues'} aria-pressed={showSearch}
                        onClick={() => { setShowSearch(!showSearch); setSearch('') }}><i aria-hidden="true" className="pi pi-search" /></button>
                    <button aria-label={ja ? '更新' : 'Refresh'} disabled={locked} onClick={async () => {
                        const next = await (await fetchProxy(url(address))).json() as ProofState
                        setData(next)
                    }}><i aria-hidden="true" className="pi pi-refresh" /></button>
                </div>
                {showSearch && <input placeholder={ja ? 'コメント・担当者・ページ' : 'Comment, assignee or page'} value={search}
                    onChange={e => setSearch(e.target.value)} />}
                <select aria-label={ja ? '状態' : 'Status'} value={status} onChange={e => {
                    if (e.target.value === 'unread') setUnreadAtFilter(read)
                    filter(e.target.value)
                }}>
                <option value="all">{ja ? 'すべて' : 'All'}</option>
                <option value="unread">{ja ? 'この端末で未読' : 'Unread on this device'}</option>
                <option value="unfinished">{ja ? '未完了（確認待ちを含む）' : 'Unresolved'}</option>
                <option value="pending">{ja ? '未修正のみ' : 'Uncorrected'}</option>
                {statuses.map(s => <option key={s} value={s}>{labels[s]}</option>)}
            </select>
                <div className={styles.list}>
                    {!visible.length && <p>{ja ? '指摘はありません' : 'No issues'}</p>}
                    {visible.map(({ i, t, event, mark }) => {
                        const preview = mark ?? t.events[0].mark!
                        const v = data.versions.find(v => v.id === preview.version)!
                        return <button key={i} disabled={locked} onClick={() => jump(i)}>
                        <div className={styles.bar}>
                            <b>{read[i] !== t.events.length && '● '}#{i + 1} · P.{(mark ?? t.events[0].mark!).page + 1}</b>
                            <span className={styles.status} data-state={event.status}>{labels[event.status]}</span>
                        </div>
                        <div className={styles.issue}>
                            <Detail mark={preview} sheet={v.pages[preview.page]!} src={image(v.id, preview.page)} alt="" />
                            <div><span>{issueText(t) || (ja ? '手書きの指摘' : 'Drawing')}</span>
                                <small>{t.events[0].author} · {new Date(event.at).toLocaleDateString()}</small></div>
                        </div>
                    </button>})}
                </div>
            </>}
            {thread && !draft && <>
                <div className={styles.bar}>
                    <button onClick={() => request(clearSelection)} disabled={locked}><i aria-hidden="true" className="pi pi-angle-left" /> {ja ? '指摘一覧' : 'Issues'}</button>
                    <strong>#{selected! + 1}</strong>
                    <button aria-label={ja ? '前の指摘' : 'Previous issue'} disabled={locked || pos <= 0}
                        onClick={() => request(() => jump(visible[pos - 1]!.i))}>‹</button>
                    <button aria-label={ja ? '次の指摘' : 'Next issue'} disabled={locked || pos + 1 >= visible.length}
                        onClick={() => request(() => jump(visible[pos + 1]!.i))}>›</button>
                </div>
                <div className={styles.bar}>
                    <span className={styles.status} data-state={state!.status}>{labels[state!.status]}</span>
                    {canEditText && <button disabled={locked} onClick={revise}>
                        <i aria-hidden="true" className="pi pi-pencil" /> {ja ? '本文を編集' : 'Edit text'}</button>}
                    {oldVersion && <button disabled={locked} onClick={() => request(() => {
                        reset()
                        const mark = proofMark(thread, data.versions, latest!)
                        setCompare(!mark)
                        navigate(latest!.id, mark?.page ?? Math.min(original!.page, latest!.pages.length - 1), mark?.point)
                    })}>{ja ? '最新版へ' : 'Latest'}</button>}
                    <button disabled={locked} aria-pressed={compare} onClick={() => { setCompare(!compare); scroller.current!.scrollTo(0, 0) }}>
                        <i aria-hidden="true" className="pi pi-clone" /> {ja ? '並べて比較' : 'Compare'}</button>
                </div>
                {saved && !items[selected!]!.mark && <small>{ja ? 'この版では位置が変わっています' : 'Location unresolved in this version'}</small>}
                <div className={styles.switches}>
                    <button aria-pressed={!changes} onClick={() => setChanges(false)}>
                        <i aria-hidden="true" className="pi pi-comments" /> {ja ? 'やりとり' : 'Discussion'}</button>
                    <button aria-pressed={changes} disabled={dirty || locked} onClick={() => setChanges(true)}>
                        <i aria-hidden="true" className="pi pi-history" /> {ja ? '変更履歴' : 'Changes'}</button>
                </div>
                <div className={styles.history} ref={timeline}>
                    {changes && !entries.some(row => row.changed) && <p>{ja ? '変更はありません' : 'No changes'}</p>}
                    {entries.map(({ event: e, previous, original: oldText, position, assigned, status, conversation, changed }, i) => {
                        if (changes ? !changed : !conversation) return null
                        const before = previous
                        const after = e.mark
                        const samePage = before.page === after?.page && before.version === after.version
                        const label = e.reviseText ? (ja ? '本文を編集' : 'Text edited')
                            : position ? (ja ? '位置を移動' : 'Moved')
                            : after && i ? (ja ? '手書きを編集' : 'Ink edited')
                            : e.takeover ? (ja ? '確認者を変更' : 'Reviewer changed') : null
                        const message = !i && !changes ? body : e.text
                        return <article key={i}>
                            <div className={styles.bar}>
                                <b>{e.author}</b>
                                <small>{new Date(e.at).toLocaleString()}</small>
                            </div>
                            <div className={styles.bar}>
                                {status && <span className={styles.status} data-state={e.status}>{labels[e.status]}</span>}
                                {changes && label && <strong>{label}</strong>}
                                <button disabled={locked} onClick={() => request(() => {
                                    reset(); setCompare(false)
                                    const v = data.versions.find(v => v.id === e.version)!
                                    const mark = !changes && !i ? proofMark(thread, data.versions, v) : after ?? proofMark(thread, data.versions, v)
                                    navigate(e.version, mark?.page ?? 0, mark?.point)
                                })}>{ja ? '第' : 'Version '}{data.versions.findIndex(v => v.id === e.version) + 1}{ja && '版'} ↗</button>
                            </div>
                            {changes && after && <div className={styles.diff}>
                                {([before, after] as const).map((mark, k) => {
                                    const v = data.versions.find(v => v.id === mark.version)!
                                    const caption = k ? (ja ? '変更後' : 'After') : (ja ? '変更前' : 'Before')
                                    return <div key={k}>
                                        <Detail mark={mark} other={samePage ? (k ? before : after) : undefined}
                                            sheet={v.pages[mark.page]!} src={image(v.id, mark.page)} alt={caption} />
                                        <small>{caption} · P.{mark.page + 1}</small>
                                    </div>
                                })}
                            </div>}
                            {changes && e.reviseText && <del>{oldText}</del>}
                            {assigned && <div>{ja ? '担当 ' : 'Assigned to '}{e.assignee || (ja ? '未設定' : 'Nobody')}</div>}
                            {message && <p>{message}</p>}
                            {!changes && !i && !message && <p>{ja ? '手書きの指摘' : 'Drawing'}</p>}
                        </article>
                    })}
                </div>
            </>}
            {data.writable && !moving && (draft || thread && !changes) && <div className={styles.compose}>
                {draft && <div className={styles.bar}>
                    <strong>{title}</strong>
                    <button className={styles.action} disabled={locked} onClick={() => request(revising ? reset : clearSelection)}>
                        <i aria-hidden className="pi pi-arrow-left" /> {revising
                        ? (ja ? '編集を終了' : 'Done') : (ja ? '選択に戻る' : 'Select')}</button>
                </div>}
                {draft && tool === 'text' && !marker && <small>{ja ? '用紙をクリックしてコメントを置く' : 'Click the page to place a comment'}</small>}
                {drawingTool && !drawing && !paths.length && !!history.past.at(-1)?.paths.length &&
                    <div role="status" className={styles.bar}>
                        {ja ? '手書きを消去しました' : 'Ink cleared'}
                    </div>}
                {draft && tool === 'eraser' && canErase && !paths.length && !editing && <small>{ja ? '消したい線をなぞる' : 'Drag across a stroke to erase it'}</small>}
                {attempt && <strong>{statusActions[attempt]}</strong>}
                {!(newComment || revising && anchor) && <textarea ref={comment} disabled={locked} rows={3} placeholder={attempt === 'returned' ? (ja ? '差し戻す理由' : 'Reason for returning')
                    : attempt === 'fixed' ? (ja ? '修正した内容' : 'Changes made')
                    : draft ? (ja ? 'コメントを追加' : 'Add a comment') : (ja ? '返信を書く' : 'Write a reply')}
                    value={text} onChange={e => setText(e.target.value)} />}
                <div className={styles.bar}>
                    <label className={styles.assignee}><i aria-hidden="true" className="pi pi-user" />
                        <input disabled={locked} value={assignee} onChange={e => setAssignee(e.target.value)} placeholder={ja ? '担当者' : 'Assignee'} />
                    </label>
                    {attempt ? <>
                        <button disabled={locked} onClick={() => setAttempt(undefined)}>{ja ? 'キャンセル' : 'Cancel'}</button>
                        <button className={styles.primary} disabled={locked || !text.trim()} onClick={() => send(attempt)}>{statusActions[attempt]}</button>
                    </> : !(newComment || revising && anchor) && <button className={styles.primary} disabled={locked || !canSend || !!drawing} onClick={() => send()}>
                        <i aria-hidden="true" className={draft ? 'pi pi-check' : 'pi pi-send'} /> {submitAction}</button>}
                </div>
                {!draft && thread && !attempt && <div className={styles.bar}>
                    {actions.map(s => <button key={s} disabled={locked} onClick={() => {
                        if (s === 'fixed' || s === 'returned') { setAttempt(s); comment.current?.focus() }
                        else void send(s)
                    }}>{statusActions[s]}</button>)}
                    {state && isOutstanding(state.status) && !actions.includes('fixed') && !oldVersion &&
                        <button disabled={locked || dirty} onClick={() => void publish()}>{ja ? '編集中の用紙を修正版として保存' : 'Save preview as revision'}</button>}
                    {data.owner && proofReviewer(thread) !== data.user &&
                        <button disabled={locked || !text.trim()} onClick={() => send(undefined, true)}>{ja ? '理由を添えて確認を引き継ぐ' : 'Take over review with reason'}</button>}
                </div>}
            </div>}
        </aside>
    </div>
}
