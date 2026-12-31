'use client'

import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { Button } from 'primereact/button'
import { Dialog } from 'primereact/dialog'
import { Menu } from 'primereact/menu'
import { usePopupMenu } from './use_dropdown_auto_close'
import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { dirnamePosix } from '@/lib/common/utils/workspace_path'
import {
    resolveLayoutFitImages, type LayoutFitImages, setLayoutPositionLock, canSharePatterns, planPatternSharing, type PatternSharingPlan,
    freezeLayout, bindLayoutReport, insertLayoutPattern, insertLayoutReport, moveLayoutSection, removeLayoutReport, openPageLayout, savePageLayout,
    layoutUnderlaysForSections, type LayoutUnderlay, layoutSequence, layoutComposition, pageLayoutFromComposition, resolveLayoutReports, paginateLayout, preparePageLayout,
    parseTemplateJson, stringifyTemplateJson, validatePageLayout, type PageLayoutProject, type ResolvedLayoutReports, type LayoutPlanInput, type PageRecord,
    compositionDefinition, hasCompositionRecords, areaDataSource, layoutPatternLimits, layoutPatternFrame, setLayoutPatternFrame, type LayoutFrame, paginateComposition, type DataSource } from 'tsreport-core'
import { useSystem } from '@/lib/client/components/system/hooks'
import { useUiMessages } from '@/lib/client/i18n/use_ui_messages'
import { AnalysisAccess } from './analysis_access'
import DesignAssistant from './design_assistant'
import NewLayoutDialog, { WorkspaceFileDialog, type WorkspaceBrowser } from './new_layout_dialog'
import TracingImport from './tracing_import'
import { designFields, prepareTarget, type DesignTarget } from './composition_design'
import {
    bindLayoutRows, validateComposition, type PageAudit,
    type CompositionPolicy, type CompositionMode, type CompositionProgress, type CompositionProject,
} from '@/lib/common/report/composition'
import { loadEditorImageData, type EditorCurrentFile } from './resource_resolver'
import { Action, type LayoutFile, type LayoutRequest } from './action'
import type { LayoutControls } from './toolbar'
import type { State, ToolType } from './reducer'
import { UnitUtils } from '@/lib/common/utils/unit_utils'
import { jsonBindingIssue, readJson } from './json_binding'
import { changeLinkedSource, renamedSources, type LayoutFileChange, LinkedDataIssue, bindAreaFiles, createSectionFiles, linkedRowIndex, linkSection, refreshLinkedData } from './layout_data_files'
import PatternPlacement, { type DataFile, type SectionFiles } from './pattern_placement'
import PatternSharing from './pattern_sharing'
import DiscardDialog, { useLayoutSwitch } from './discard_dialog'
import LayoutRules from './layout_rules'
import PageNavigation from './page_navigation'
import { usePrintValues } from './print_values'
import RevisionPanel from './revision_panel'
import CompositionAreas from './composition_areas'
import { paperDimensions, placementWidth, publicationCounts } from './composition_summary'
import { placementReportId, hasPrintedItems, outputPosition, patternEditUsage, patternName, patternTemplate, openPatternEdit, type PatternEdit } from './composition_pattern'
import { formatJson } from './json_format'
import JsonEditor, { createJsonEditorExtensions } from './json_editor'
import LayoutPaper, { UnderlayTools } from './layout_paper'
import type { FontEntry } from './font_loader'
import type { Guide } from './layout_underlay'
import UnderlayDialog from './layout_underlay_dialog'
import CompositionCanvas, { PlacementProof, PlacementSample, SheetArtwork, ReportSectionCanvas } from './composition_canvas'
import { analyzeComposition, CompositionAnalysis } from './composition_client'
import { useProofExit } from './proof_panel'
import PreviewModal, { EmptyPreview, usePreviewDocument, type PreviewProps } from './preview_modal'
import { createDefaultTemplate, type ReportTemplate } from './reducer'
import styles from './composition_dialog.module.css'
import form from './form.module.css'
import panel from './property_panel.module.css'
import tools from './toolbar.module.css'

type Props = Pick<PreviewProps, 'currentFile' | 'fontRegistry' | 'defaultFontId' | 'mathFontResource' | 'openReportTemplates'> & {
    fontList: FontEntry[]
    loadLayoutFonts(templates:ReportTemplate[],ruleFonts:string[]): Promise<PreviewProps['fontRegistry']>
    toolbar: HTMLDivElement | null
    view: State
    onFitPage?(zoom: number): void
    inline?: { valid: boolean; edit: PatternEdit; canvas(showValues: boolean): ReactNode; properties: ReactNode; finish(): boolean }
    renderToolbar(layout: LayoutControls): ReactNode
    back(): void
    picking: boolean
    chooseJson(bind: (value: string, path: string, create: (() => Promise<void>) | undefined, workspace: string) => void, prepare?: 'bind' | 'stage'): void
    sourceChange: Ref<(change?: LayoutFileChange) => void>
    readJson(file: {workspace: string; path: string}): Promise<{text?: string; draft: boolean}>
    openJson(workspace: string, path: string, row?: number): void
    browseReports: WorkspaceBrowser
    browseFolders: WorkspaceBrowser
    request?: LayoutRequest
    consumeRequest(): void
    file?: LayoutFile
    localName: string
    setFile(value?: LayoutFile, localName?: string): void
    onBusy(value: boolean): void
    reveal(workspace: string, path: string): void
    navigation: HTMLDivElement | null
    status: HTMLDivElement | null
    tabs: ReactNode
    saveButton: Ref<HTMLButtonElement>
    onDirtyChange(dirty: boolean): void
    reportFile?: EditorCurrentFile
    jsonFile?: { path: string; content: string }
    template: ReportTemplate | null
    editPattern(edit: PatternEdit, tool?: ToolType): void
    loadBand(file: EditorCurrentFile): Promise<{ template: ReportTemplate; dataSource: DataSource; openReportTemplates: PreviewProps['openReportTemplates'] }>
    visible: boolean
    onHide(): void
}
type Parent = PageLayoutProject<PageAudit>
type NewLayoutFile = Omit<LayoutFile, 'revision'>

function newLayoutFile(workspace: string, folder: string, filename: string): NewLayoutFile {
    return { workspace, path: folder ? folder + '/' + filename : filename, canWrite: true }
}
function usesReportMeasurements(project: Parent) {
    return project.layout.sections.some(section=>section.kind==='pattern' && section.rules?.flow?.fitReports?.length)
}

type Sources = {
    images?: LayoutFitImages
    resolved: ResolvedLayoutReports
    contexts: NonNullable<PreviewProps['reportContexts']>
}
type Measurement = { document: Parent; sources: Sources; fonts: PreviewProps['fontRegistry']; counts: Record<number, number> }

function MeasureReports(props: PreviewProps & { plan: LayoutPlanInput; document: Parent; sources: Sources; complete(value: Measurement): void }) {
    const { plan, document, sources, fontRegistry, complete } = props
    const composition = useMemo(() => ({ measure: plan }), [plan])
    const { counts } = usePreviewDocument({ ...props, composition })
    useEffect(() => {
        if (counts) complete({ document, sources, fonts: fontRegistry, counts })
    }, [counts, document, sources, fontRegistry, complete])
    return null
}


function download(blob: Blob, name: string) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function Tool({ icon, label, disabled, click, buttonRef, text }: { text?: string;  buttonRef?: Ref<HTMLButtonElement>; icon: string; label: string; disabled?: boolean; click(): void }) {
    return <button ref={buttonRef} className={text ? tools.button + ' ' + styles.commandText : tools.button} type="button" title={label} aria-label={label} disabled={disabled} onClick={click}>
        <i aria-hidden className={'pi pi-' + icon} />{text}
    </button>
}

// Only the explicit UI command ends a run normally. Network errors and
// timeouts must still reach the application's exception handler.
const cancelCommand = Symbol('cancel composition')

function useLayoutPages(project: CompositionProject | undefined, plan: LayoutPlanInput | undefined, measurement: Measurement | undefined,
    metrics: Parameters<typeof paginateLayout>[3], definitions: Parent['layout']['sections'] | undefined, patternIndexes: number[],
    page: number, outputView: boolean, rulesOpen: boolean, revising: boolean, mixed: boolean, waiting: boolean) {
    const derived = !!project?.data.sections.some(s => s.rules)
    const printed = useMemo(() => {
        if (!plan || waiting || (!mixed && !outputView && !rulesOpen && !revising && !derived && !plan.book.sections.some(hasCompositionRecords))) return
        return paginateLayout(plan, (_, __, index) => measurement!.counts[index], undefined, metrics)
    }, [plan, waiting, mixed, measurement, outputView, revising, rulesOpen, derived, metrics])
    const sheets = useMemo(() => printed?.flatMap(p => p.kind === 'pattern' ? [p.sheet] : []), [printed])
    const pageCount = outputView ? printed?.length : definitions?.length
    const physical = outputView ? printed?.[page - 1] : undefined
    const logical = outputView ? physical && physical.kind !== 'legacy' ? physical.definition : -1 : page - 1
    const definition = definitions?.[logical]
    const sheet = useMemo(() => {
        if (outputView) return physical?.kind === 'pattern' ? physical.sheet : undefined
        if (project && definition?.kind === 'pattern') return compositionDefinition(project, patternIndexes.indexOf(logical), sheets)
    }, [project, outputView, physical, definition, logical, patternIndexes, sheets])
    return { derived, printed, sheets, pageCount, physical, logical, definition, sheet }
}

function useDesignFields(rows: PageRecord[] | undefined, active: boolean, heading: boolean) {
    return useMemo(() => !active || !rows ? [] : designFields(rows.filter(row => !!row.heading === heading)), [rows, active, heading])
}

export default function CompositionEditor({ saveButton, onDirtyChange, onBusy, ...props }: Props) {
    const [system] = useSystem()
    const ja = system.lang === 'ja'
    const ui = useUiMessages()
    const [policy, setPolicy] = useState<CompositionPolicy>('faithful')
    const [mode, setMode] = useState<CompositionMode>('fast')
    const [pending, setPending] = useState<CompositionAnalysis>()
    const [operation, setProgress] = useState<CompositionProgress>()
    const [refresh, setRefresh] = useState(false)
    const moreMenu = usePopupMenu()
    const [sourceRevision, invalidateSource] = useState(0)
    const [sourceIssue, setSourceIssue] = useState<LinkedDataIssue>()
    const [parent, replaceParent] = useState<Parent>()
    const [saved, setSaved] = useState<Parent>()
    const [sources, setSources] = useState<Sources>({ resolved: {}, contexts: {} })
    const metrics = useMemo(() => new Map(Array.from(props.fontRegistry, ([id, resource]) => [id, resource.measurer])), [props.fontRegistry])
    const project = useMemo(() => parent && layoutComposition(parent, sources.resolved, metrics, sources.images), [parent, sources, metrics])
    const inline = props.inline
    const editing = inline?.edit
    const designTemplate = inline ? props.view.template : undefined
    const working = useMemo(() => editing && designTemplate && designTemplate !== editing.template
        ? editing.compose(designTemplate) : project, [editing, designTemplate, project])
    const [sample, setSample] = useState<{ edit: PatternEdit; project: CompositionProject }>()
    const valid = inline?.valid
    const [notice, setNotice] = useState<HTMLSpanElement | null>(null)
    const [valueView, setValueView] = useState<PatternEdit>()
    useEffect(() => {
        if (!editing || !valid || !working) return
        const timer = setTimeout(() => setSample({ edit: editing, project: working }), 160)
        return () => clearTimeout(timer)
    }, [working, valid, editing])
    const [savedEdit, setSavedEdit] = useState<{ source: CompositionProject; value: Parent }>()
    function currentDocument() {
        if (!working || working === project) return parent!
        if (working === savedEdit?.source) return savedEdit.value
        return pageLayoutFromComposition(working, parent, sources.resolved)
    }
    async function leaveFrame(index?: number) {
        if (!inline || busy) return
        const next = currentDocument()
        let finished = false
        function finish(images?:LayoutFitImages) {
            if (!inline!.finish()) return
            if (images) setSources({...sources,images})
            if (next !== parent) setParent(next)
            setSavedEdit(undefined)
            if (index !== undefined) select(index)
            finished = true
        }
        if (next !== parent && usesReportMeasurements(next)) {
            await run(async signal=>{
                const {images}=await projectChange(next,signal)
                finish(images)
            },true)
        } else finish()
        return finished
    }
    const definitions = parent?.layout.sections
    const patternIndexes = useMemo(() => definitions?.flatMap((s, i) => s.kind === 'pattern' ? [i] : []) ?? [], [definitions])
    const plan = useMemo(() => parent && project && ({ book: project.data, ...layoutSequence(parent, sources.resolved) }),
        [parent, project, sources])
    const reportContexts = useMemo(() => {
        const contexts = { ...sources.contexts }
        for (const [id, file] of Object.entries(parent?.layout.reportOrigins ?? {})) {
            contexts[id] = { file, template: parent!.layout.reports[id] as ReportTemplate, openReportTemplates: props.openReportTemplates }
        }
        for (const entry of plan?.sequence ?? []) {
            if (entry.kind === 'report' && !Object.hasOwn(contexts, entry.reportId)) {
                contexts[entry.reportId] = { template: entry.input.template as ReportTemplate, file: props.currentFile, openReportTemplates: props.openReportTemplates }
            }
        }
        return contexts
    }, [parent, plan, sources, props.currentFile, props.openReportTemplates])
    const [measurement, setMeasurement] = useState<Measurement>()
    const mixed = !!plan && (!!plan.legacy || plan.sequence.length !== patternIndexes.length)
    const waiting = mixed && (!measurement || measurement.document !== parent || measurement.sources !== sources || measurement.fonts !== props.fontRegistry)
    function setProject(next: CompositionProject) {
        setParent(pageLayoutFromComposition(next, parent, sources.resolved))
    }
    const [selection, setSelection] = useState<{ page: number, index: number }>()
    const records = useRef<HTMLDivElement>(null)
    const pdfInput = useRef<HTMLInputElement>(null)
    const layoutInput = useRef<HTMLInputElement>(null)
    const destination = props.request?.create ? props.request : undefined
    const saveDestination = { folder: destination ?? { workspace: system.loginUser.workspaceKey, path: '' }, browse: props.browseFolders }
    const [sharing, setSharing] = useState<{ plan: PatternSharingPlan<PageAudit>; tolerance: number; sizeTolerance: number }>()
    const [past, setPast] = useState<{ parent: Parent; index: number; sources: Sources }[]>([])
    const [future, setFuture] = useState<typeof past>([])
    function setParent(next: Parent, previous = parent) {
        if (previous && previous !== next) {
            setPast(list => [...list.slice(-19), { parent: previous, index: Math.max(0, currentIndex), sources }])
            setFuture([])
        }
        replaceParent(next)
    }
    function travel(redo: boolean) {
        const from = redo ? future : past
        const target = from[from.length - 1]
        const current = { parent: parent!, index: Math.max(0, currentIndex), sources }
        if (redo) { setPast([...past, current]); setFuture(from.slice(0, -1)) }
        else { setPast(from.slice(0, -1)); setFuture([...future, current]) }
        replaceParent(target.parent)
        if (target.parent.layout.dataFiles) setRefresh(true)
        else setSourceIssue(undefined)
        setSources(target.sources)
        setSelection(undefined)
        setOutputView(false)
        setPage(target.index + 1)
    }
    function resetHistory() {
        setPast([])
        setFuture([])
        setSharing(undefined)
        setPending(undefined)
        openRules(false)
        revise(false)
    }
    const [addingPattern, setAddingPattern] = useState(false)
    const [adjusting, setAdjusting] = useState(false)
    const [toggle, setToggle] = useState<LayoutUnderlay>()
    const [editingAreas, setEditingAreas] = useState(false)
    const { localName } = props
    const [newFile, setNewFile] = useState<NewLayoutFile>()
    const [assistant, setAssistant] = useState<'page' | DesignTarget>()
    const [newDialog, setNewDialog] = useState(false)
    const [saveDialog, setSaveDialog] = useState(false)
    const creating = newDialog || !!destination
    function closeNewDialog() {
        if (destination) props.consumeRequest()
        setNewDialog(false)
    }
    const [importing, setImporting] = useState(false)
    const [tracing, setTracing] = useState(false)
    const [pdfMode, setPdfMode] = useState<'underlay' | 'ai'>('underlay')
    function openPdf(mode: 'underlay' | 'ai' = 'underlay') {
        setPdfMode(mode)
        setImporting(true)
    }
    const template = useMemo(() => props.template ?? createDefaultTemplate(), [props.template])
    const [rulesDirty, setRulesDirty] = useState(false)
    const [rulesOpen, openRules] = useState(false)
    const [revising, revise] = useState(false)
    const [outputView, setOutputView] = useState(false)
    const [page, setPage] = useState(1)
    const [sampleOpen, setSampleOpen] = useState(false)
    const [sampleReview, setSampleReview] = useState(false)
    const proof = useProofExit()
    // A zero-result preview temporarily has no physical pages. Remember where it started.
    const [emptyOutputPage, setEmptyOutputPage] = useState<number>()
    function leaveProof() { setSampleOpen(false); setSampleReview(false); setEmptyOutputPage(undefined) }
    async function returnToLayout() {
        if (inline) await leaveFrame()
    }
    const [preview, setPreview] = useState<Omit<PreviewProps, 'onClose'>>()
    const [draft, setDraft] = useState<EditorState>()
    const draftView = useRef<EditorView | null>(null)
    const [draftError, setDraftError] = useState('')
    const [discard, setDiscard] = useState<() => void>()
    function editJson(doc: string) {
        setDraftError('')
        setDraft(EditorState.create({ doc: formatJson(doc), extensions: createJsonEditorExtensions(() => setDraftError('')) }))
    }
    function leaveJson(action: () => void) {
        if (draftView.current!.state.doc.toString() === formatJson(json())) action()
        else setDiscard(() => action)
    }
    const controller = useRef<AbortController | null>(null)
    const { derived, printed, sheets, pageCount, physical, logical, definition, sheet } = useLayoutPages(
        project, plan, measurement, metrics, definitions, patternIndexes, page, outputView, rulesOpen, revising, mixed, waiting)
    if (pageCount && page > pageCount) {
        setPage(pageCount)
        setSelection(undefined)
    }
    const guide = !outputView && definition ? parent?.underlays?.find(u => u.sectionId === definition.id) : undefined
    const underlay = guide && guide.visible !== (toggle === guide) ? guide : undefined
    if (toggle && toggle !== guide) setToggle(undefined)
    function applyUnderlay(value?: Guide<Blob>) {
        const underlays = parent!.underlays?.filter(u => u.sectionId !== definition!.id) ?? []
        if (value) underlays.push({ ...value, sectionId: definition!.id })
        if (value !== guide) setParent({ ...parent!, underlays })
        setToggle(undefined)
        setAdjusting(false)
    }
    const context = useMemo(() => printed && outputView ? { offset: page - 1, total: printed.length } : undefined, [printed, outputView, page])
    const reportPage = physical && physical.kind !== 'pattern' ? physical.page : 0
    const reportContext = useMemo(() => context && ({ report: { ...context, offset: context.offset - reportPage } }), [context, reportPage])
    const reportId = definition?.kind === 'report' ? definition.reportId : physical?.kind === 'legacy' ? '' : undefined
    const reportEntry = plan?.sequence[logical]
    const reportInput = reportEntry?.kind === 'report' ? reportEntry.input : physical?.kind === 'legacy' ? plan?.legacy?.input : undefined
    const report = reportId !== undefined && reportInput ? {
        ...props, snapshot: parent?.layout.snapshot, reportScope: reportId, ...reportContexts[reportId], currentFile: reportContexts[reportId].file, dataSource: reportInput.data,
        composition: reportContext, onClose: () => setPreview(undefined),
    } : undefined
    const stages = {
        reading: ui.pdfFileReading, inferring: ja ? '繰り返し領域と項目を推定中' : 'Finding patterns and fields',
        checking: ja ? '再配置結果を比較中' : 'Comparing rendered pages',
        sharing: ja ? 'パターンの統一を検証中' : 'Checking shared patterns',
        paginating: ja ? '改ページを検証中' : 'Checking page breaks', loading: ui.loading,
    }
    const opening = props.request && !props.request.create ? props.request : undefined
    const reloading = refresh && props.visible && !operation && !draft && !props.request && !inline && !props.picking && !rulesDirty && !revising
    const progress = operation ?? (opening || reloading ? { stage: 'loading', page: 0, count: 0 } as CompositionProgress : undefined)
    const modified = working === project ? parent !== saved : savedEdit?.source !== working
    const dirty = rulesDirty || !!sharing || revising || modified || !!draft || !!pending
    useEffect(() => onDirtyChange(dirty), [onDirtyChange, dirty])
    useEffect(() => () => controller.current?.abort(cancelCommand), [])
    const [retained, setRetained] = useState<boolean | 'saving'>(false)
    const retainPage = !!retained || reloading
    async function run(work: (signal: AbortSignal) => Promise<void>, retain: boolean | 'saving' = false) {
        setRetained(retain)
        const current = new AbortController()
        controller.current = current
        setProgress({ stage: 'loading', page: 0, count: 0 })
        try {
            await work(current.signal)
        } catch (reason) {
            if (reason !== cancelCommand) throw reason
        } finally {
            controller.current = null
            setRetained(false)
            setProgress(undefined)
        }
    }
    function design(next: Parent, index: number, reset = false) {
        if (reset) { resetHistory(); replaceParent(next) }
        else setParent(next)
        setSelection(undefined)
        setOutputView(false)
        setPage(index + 1)
        setDraft(undefined)
    }
    function activate(next: Parent, file?: LayoutFile, loaded: Sources = { resolved: {}, contexts: {} }) {
        setSourceIssue(undefined)
        setSources(loaded)
        setSaved(file ? next : undefined)
        props.setFile(file)
        design(next, 0, true)
    }
    const switchLayout = useLayoutSwitch(dirty)
    async function checkPatterns(next: Parent, tolerance: number, signal: AbortSignal, sizeTolerance = 20) {
        const plan = await planPatternSharing(next, { tolerance, sizeTolerance }, signal, (page, count) => setProgress({ stage: 'sharing', page, count }))
        signal.throwIfAborted()
        return { plan, tolerance, sizeTolerance }
    }
    function share(tolerance: number, sizeTolerance = 20) {
        void run(async signal => setSharing(await checkPatterns(parent!, tolerance, signal, sizeTolerance)))
    }
    function loadFitImages(next:Parent,resolved:ResolvedLayoutReports,file:EditorCurrentFile|null=props.file??null) {
        return resolveLayoutFitImages(next,resolved,(id,ref)=>{
            const doc=next.layout.reports[id]
            const origin='path' in doc ? doc : next.layout.reportOrigins?.[id] ?? file
            return loadEditorImageData(ref,origin)
        })
    }
    async function loadMetrics(next:Parent,resolved:ResolvedLayoutReports) {
        const templates=Object.entries(next.layout.reports).map(([id,r])=>'path' in r?resolved[id].template:r)
        const names:string[]=[]
        for (const section of next.layout.sections) {
            if (section.kind!=='pattern') continue
            const rules=section.rules
            if (rules?.flow?.fitText) names.push(rules.flow.fitText.fontId)
            if (rules?.height?.text) names.push(rules.height.text.fontId)
        }
        const registry=await props.loadLayoutFonts(templates,names)
        return new Map(Array.from(registry,([id,r])=>[id,r.measurer]))
    }
    async function prepareChange(next:Parent,signal?:AbortSignal) {
        const fonts=await loadMetrics(next,sources.resolved)
        signal?.throwIfAborted()
        const images=await loadFitImages(next,sources.resolved)
        signal?.throwIfAborted()
        return function calculate(insertedPattern?: number) {
            const project=layoutComposition(next,sources.resolved,fonts,images)
            const pages=paginateLayout({...layoutSequence(next,sources.resolved),book:project.data},
                (_,__,i)=>measurement!.counts[insertedPattern !== undefined && i > insertedPattern ? i - 1 : i],undefined,fonts)
            return {project,images,pages}
        }
    }
    async function projectChange(next:Parent,signal?:AbortSignal) {
        const calculate = await prepareChange(next, signal)
        const {project,images,pages} = calculate()
        return {projection:project,images,pages}
    }
    async function loadSources(next: Parent, signal: AbortSignal, file:EditorCurrentFile|null=props.file??null) {
        const contexts: Sources['contexts'] = Object.create(null)
        const files = new Map<string, Sources['contexts'][string]>()
        const resolved = await resolveLayoutReports(next, async file => {
            const { template, dataSource, openReportTemplates } = await props.loadBand(file)
            signal.throwIfAborted()
            files.set(JSON.stringify([file.workspace, file.path]), { file, template, openReportTemplates })
            return { template, data: dataSource, options: { workingDirectory: dirnamePosix(file.path) } }
        })
        for (const id of Object.keys(resolved)) {
            const file = id ? next.layout.reports[id] as EditorCurrentFile : next.legacyInsertion!.file
            contexts[id] = next.layout.snapshot ? { file, template: resolved[id].template, openReportTemplates: [] } : files.get(JSON.stringify([file.workspace, file.path]))!
        }
        signal.throwIfAborted()
        const fonts=await loadMetrics(next,resolved)
        signal.throwIfAborted()
        let images=await loadFitImages(next,resolved,file)
        signal.throwIfAborted()
        const original = next
        const initialImages = images
        try {
            const current = await refreshLinkedData(next, resolved, async source => {
                const {text, draft} = await props.readJson(source)
                signal.throwIfAborted()
                if (text === undefined) throw new LinkedDataIssue(source, ja ? 'ファイルが見つかりません。' : 'File not found.', true)
                const issue = jsonBindingIssue(text, ja)
                if (issue) throw new LinkedDataIssue(source, issue.message, false, draft)
                return text
            }, async value => {
                if (value !== original) images = await loadFitImages(value, resolved, file)
                signal.throwIfAborted()
                return layoutComposition(value, resolved, fonts, images)
            }, signal)
            signal.throwIfAborted()
            return { loaded:{resolved,contexts,images}, fonts, current, issue: undefined }
        } catch (error) {
            if (!(error instanceof LinkedDataIssue)) throw error
            return { loaded:{resolved,contexts,images:initialImages}, fonts, current: original, issue: error }
        }
    }
    async function loadParent(next: Parent, index: number, signal: AbortSignal, reset = false, file:EditorCurrentFile|null=props.file??null) {
        validatePageLayout(next)
        const {loaded,fonts,current,issue} = await loadSources(next, signal, file)
        next = current
        if (next.layout.sections.some(s => s.kind === 'pattern' && s.rules)) {
            const book = layoutComposition(next, loaded.resolved, fonts, loaded.images).data
            const sequence = layoutSequence(next, loaded.resolved)
            if (sequence.legacy || sequence.sequence.some(s => s.kind === 'report')) paginateComposition(book)
            else paginateLayout({ ...sequence, book }, () => { throw new Error('Unexpected standalone report') }, undefined, fonts)
        }
        signal.throwIfAborted()
        setSources(loaded)
        design(next, index, reset)
        setSourceIssue(issue)
        if (reset) setSaved(next)
    }
    async function openContent(content: Blob, signal: AbortSignal, file?: LayoutFile) {
        const next = await openPageLayout<PageAudit>(content)
        signal.throwIfAborted()
        await loadParent(next, 0, signal, true, file ?? null)
        props.setFile(file, content instanceof File ? content.name : undefined)
    }
    useImperativeHandle(props.sourceChange, () => change => {
        if (!change) {
            if (parent?.layout.dataFiles) setRefresh(true)
            return
        }
        function rename(entry: (typeof past)[number]) {
            return { ...entry, parent: renamedSources(entry.parent, change!) }
        }
        if (change.renamedTo !== undefined) {
            setPast(items => items.map(rename))
            setFuture(items => items.map(rename))
        }
        if (!parent || !Object.values(parent.layout.dataFiles ?? {}).some(file => file.workspace === change.workspace &&
            (!change.path || file.path === change.path || file.path.startsWith(change.path + '/')))) return
        if (change.renamedTo !== undefined) replaceParent(current => current && renamedSources(current, change))
        invalidateSource(n => n + 1)
        setRefresh(true)
    }, [parent])
    const linkedReports = Object.keys(sources.resolved).length > 0 || !!parent?.layout.dataFiles
    if (!props.visible && !props.request && refresh !== linkedReports) setRefresh(linkedReports)
    if (props.request && refresh) setRefresh(false)
    const syncWorkspace = useEffectEvent((signal: AbortSignal, request?: LayoutRequest) => {
        if (request) return Action.loadLayout(request, signal).then(({ content, file }) => openContent(content, signal, file))
        return loadSources(parent!, signal).then(({loaded,current,issue}) => {
            signal.throwIfAborted()
            if (current !== parent) {
                // A linked file refresh changes the live rows, not the layout edit state.
                if (parent === saved) setSaved(current)
                replaceParent(current)
            }
            setSources(loaded)
            setSourceIssue(issue)
        })
    })
    const finishSync = useEffectEvent((signal: AbortSignal, request?: LayoutRequest) => {
        if (signal !== controller.current?.signal) return
        controller.current = null
        if (request) props.consumeRequest()
        else setRefresh(false)
    })
    useEffect(() => {
        if (!opening && !reloading) return
        const current = new AbortController()
        controller.current = current
        async function synchronize() {
            try {
                await syncWorkspace(current.signal, opening)
            } catch (reason) {
                if (reason !== cancelCommand) throw reason
            } finally {
                finishSync(current.signal, opening)
            }
        }
        void synchronize()
        return () => {
            current.abort(cancelCommand)
            if (controller.current === current) controller.current = null
        }
    }, [opening, reloading, sourceRevision])
    async function analyze(session: CompositionAnalysis) {
        setImporting(false)
        setPending(session)
        await run(async signal => {
            const result = await analyzeComposition(session, props.fontRegistry, props.defaultFontId, setProgress, signal)
            signal.throwIfAborted()
            const next = pageLayoutFromComposition(result)
            const review = session.policy === 'shared' ? await checkPatterns(next, 3, signal) : undefined
            signal.throwIfAborted()
            activate(next)
            setSharing(review)
        })
    }
    function open(input: File) {
        return run(signal => openContent(input, signal))
    }
    function save() {
        if (props.file) saveToWorkspace(props.file)
        else setSaveDialog(true)
    }
    function saveToWorkspace(file: NewLayoutFile | LayoutFile) {
        const value = currentDocument()
        const data = savePageLayout(value)
        void run(async signal => {
            const next = await Action.saveLayout(file, data, signal)
            signal.throwIfAborted()
            props.setFile(next)
            if (!props.file) {
                props.reveal(next.workspace, dirnamePosix(next.path))
                setSaveDialog(false)
            }
            if (working && working !== project) setSavedEdit({ source: working, value })
            setSaved(value)
        }, 'saving')
    }
    const selected = selection?.page === page && sheet?.items[selection.index] ? selection.index :
        sheet ? Math.max(0, sheet.items.findIndex(item => !item.record.heading)) : -1
    const entry = sheet?.items[selected]
    const patternId = entry?.pattern ?? sheet?.pattern
    const sectionIndex = (entry?.sectionIndex ?? sheet?.sectionIndex)!
    const section = project?.data.sections[sectionIndex]
    const hasRows = derived ? !!printed?.length : mixed || project?.data.sections.some(hasCompositionRecords)
    const unbound = !report && (!section || !hasCompositionRecords(section))
    const excluded = !!section && !unbound && derived && !!sheets && !hasPrintedItems(sheets, sectionIndex)
    const emptyResult = excluded && !hasRows
    const filteredLabel = ja ? '絞り込み結果 0件' : 'No matching records'
    async function createPreview(document: Parent, images: Sources['images'], startReview: boolean): Promise<Omit<PreviewProps, 'onClose'>> {
        const composition = { layout: await preparePageLayout(document, sources.resolved, metrics, images), font: props.defaultFontId }
        return { ...props, template, dataSource: null, composition, reportContexts, startReview,
            initialPage: outputView ? page : undefined,
            publication: { name: props.file ? props.file.path.split('/').pop()!.replace(/\.layout$/i, '') : localName || 'layout', file: props.file },
            snapshot: document.layout.snapshot,
            saveSnapshot: resources => download(savePageLayout(freezeLayout(document, sources.resolved, resources)), 'edition.layout'),
        }
    }
    async function show(startReview = false, document = parent!, inspect = false) {
        await run(async signal => {
            const images = document === parent ? sources.images : await loadFitImages(document, sources.resolved)
            signal.throwIfAborted()
            const result = await createPreview(document, images, startReview)
            signal.throwIfAborted()
            setPreview({ ...result, inspect })
        }, true)
    }
    async function applyPrintValues(next: Parent) {
        const original = currentDocument()
        let problem: string | undefined
        await run(async signal => {
            const calculate = await prepareChange(next,signal)
            let checked
            try {
                checked = calculate()
            } catch (error) {
                if (!(error instanceof Error)) throw error
                problem = error.message
                return
            }
            const result = checked.pages.length ? await createPreview(next,checked.images,false) : undefined
            signal.throwIfAborted()
            if (inline) {
                if (!inline.finish()) return
                setSavedEdit(undefined)
            }
            setParent(next,original)
            setSources({...sources,images:checked.images})
            setSelection(undefined)
            if (!result && outputView) setEmptyOutputPage(page)
            if (result && emptyOutputPage !== undefined) {
                const restored = Math.min(emptyOutputPage, checked.pages.length)
                setOutputView(true)
                setPage(restored)
                result.initialPage = 1
                setEmptyOutputPage(undefined)
            }
            setPreview(result)
            setSampleOpen(!result)
        }, true)
        return problem
    }
    function json() {
        return stringifyTemplateJson({ layout: parent!.layout, datasets: parent!.datasets }, 2)
    }
    function apply(text: string) {
        const parsed = readJson(text, ja)
        const view = draftView.current!
        if ('message' in parsed) {
            setDraftError(parsed.message)
            view.focus()
            if (parsed.offset !== undefined) view.dispatch({selection:{anchor:parsed.offset}, scrollIntoView:true})
            return
        }
        const source = parsed.value
        if (!source || typeof source !== 'object' || !('layout' in source || 'sections' in source)) {
            setDraftError(ja ? 'レイアウト定義を入力してください。' : 'Enter a layout definition.')
            view.focus()
            return
        }
        let next: Parent
        try {
            const value = parseTemplateJson(text) as Pick<Parent, 'layout' | 'datasets'> | CompositionProject['data']
            next = 'layout' in value ? { ...parent!, layout: value.layout, datasets: value.datasets }
                : pageLayoutFromComposition({ ...project!, data: value }, parent, sources.resolved)
            validatePageLayout(next)
            if (next.underlays) next.underlays = layoutUnderlaysForSections(next.underlays, next.layout.sections)
        } catch (error) {
            if (!(error instanceof Error)) throw error
            setDraftError(error.message)
            view.focus()
            return
        }
        void run(signal => loadParent(next, Math.max(0, Math.min(logical, next.layout.sections.length - 1)), signal))
    }
    function select(index: number) {
        setSelection({ page, index })
        records.current?.children[index]?.scrollIntoView({ block: 'nearest' })
    }
    const busy = progress !== undefined
    const frozen = !!parent?.layout.snapshot || !!sourceIssue
    const frameLocked = rulesOpen || adjusting || !!assistant || busy || !!sharing || revising || props.picking || draft !== undefined
    const navigationLocked = frameLocked || !!inline
    const locked = navigationLocked || !!sourceIssue
    useEffect(() => onBusy(sampleOpen || sampleReview || adjusting || busy || !!preview || editingAreas || creating || saveDialog || importing || addingPattern || !!assistant || props.picking),
        [sampleOpen, sampleReview, adjusting, busy, preview, editingAreas, creating, saveDialog, importing, addingPattern, assistant, props.picking, onBusy])
    const title = ja ? 'ページレイアウト・自動組版' : 'Page layout'
    const editLabel = ja ? (entry?.record.heading ? '見出しを編集' : '1件分の内容を編集')
        : (entry?.record.heading ? 'Edit heading' : 'Edit item content')
    function edit(index = selected, tool?: ToolType) {
        const target = placementReportId(parent!.layout, sheet!, index)
        if (frozen || waiting || (target && sources.resolved[target])) return
        const origin = target ? parent!.layout.reportOrigins?.[target] : undefined
        void run(async signal => {
            const edit = await openPatternEdit(project!, sheet!, index, setProject, source => {
                if (!hasRows) setSampleOpen(true)
                else void show(false, pageLayoutFromComposition(source, parent, sources.resolved))
            })
            signal.throwIfAborted()
            edit.origin = origin
            const underlay = edit.source
            if (underlay) edit.source = edited => ({ ...underlay(edited), reportContexts })
            const { usage, limit } = patternEditUsage(sheets ?? paginateComposition(project!.data), sheet!, index, parent!.layout, printed)
            if (!unbound) edit.usage = usage
            edit.limit = limit
            select(index)
            props.editPattern(edit, tool)
        }, true)
    }
    const editMatch = useRef<{parent:Parent;page:number;index:number} | null>(null)
    useEffect(()=>{
        const pending=editMatch.current
        if (!pending || parent!==pending.parent || !outputView || page!==pending.page || locked || waiting || !sheet) return
        editMatch.current=null
        edit(pending.index)
    })
    function changeValue(name: string, value: unknown) {
        const copy = structuredClone({ datasets: parent!.datasets, values: entry!.record.sourceValues ?? entry!.record.values })
        copy.values[name] = value
        const next = { ...parent!, datasets: copy.datasets }
        if (usesReportMeasurements(next)) {
            void run(async signal=>{
                const {images}=await projectChange(next,signal)
                setSources({...sources,images})
                setParent(next)
            },true)
            return
        }
        applyWithLoadedResources(next)
    }
    function applyWithLoadedResources(next: Parent) {
        if (derived) {
            const book = layoutComposition(next, sources.resolved, metrics, sources.images).data
            paginateLayout({ ...layoutSequence(next, sources.resolved), book }, (_, __, index) => measurement!.counts[index], undefined, metrics)
        }
        setParent(next)
    }
    function switchView(output: boolean) {
        if (output === outputView) return
        if (report) {
            const index = physical?.kind === 'legacy' ? patternIndexes[0] : logical
            setPage(output ? printed!.findIndex(p => p.kind === 'report' && p.definition === index) + 1 : index + 1)
            setSelection(undefined)
        } else if (output) {
            const pages = sheets ?? paginateComposition(project!.data)
            const position = outputPosition(pages, sectionIndex, entry)
            position.page = pages[position.page - 1].number
            setPage(position.page)
            setSelection(position)
        } else {
            const sample = compositionDefinition(project!, sectionIndex, sheets)
            const index = sample.items.findIndex(item => item.area === entry?.area && item.record.values === entry?.record.values)
            const target = patternIndexes[sectionIndex] + 1
            setPage(target)
            setSelection(index < 0 ? undefined : { page: target, index })
        }
        setOutputView(output)
    }
    const areaTitle = ja ? '配置枠とデータの流れを編集' : 'Edit layout pattern (areas and data flow)'
    const currentPattern = project && sheet && project.data.patterns[patternId!]
    const area = currentPattern?.areas?.find(a => a.id === entry?.area)
    const source = area && areaDataSource(project!.data, sectionIndex, area.id, patternId)
    const bindable = !source || source.source.type === 'main' || source.source.type === 'independent'
    const targetRows = source?.source.type === 'independent' ? section?.areaRecords?.[source.id] : section?.records
    function updateLayout(result: CompositionProject, files?: SectionFiles) {
        const target = sectionIndex
        const updated = pageLayoutFromComposition(result, parent, sources.resolved)
        const next = files ? linkSection(updated, patternIndexes[target], files) : updated
        if (mixed) {
            design(next, next.layout.sections.indexOf(next.layout.sections.filter(s => s.kind === 'pattern')[target]))
            setEditingAreas(false)
            return
        }
        const pages = validateComposition(result)
        if (outputView && hasCompositionRecords(result.data.sections[target]) && hasPrintedItems(pages, target)) {
            const current = pages[page - 1]
            const same = target === sectionIndex && current ? current.items.findIndex(i => (i.sectionIndex ?? current.sectionIndex) === target) : -1
            const position = same >= 0 ? { page, index: same } : outputPosition(pages, target)
            setSelection(position)
            setPage(position.page)
        } else {
            setOutputView(false)
            setSelection(undefined)
            setPage(target + 1)
        }
        setParent(next)
        setEditingAreas(false)
    }
    function setStart(start: 'page' | 'after', gap: number) {
        const sections = project!.data.sections.slice()
        sections[sectionIndex] = { ...section!, start, gap }
        updateLayout({ ...project!, data: { ...project!.data, sections } })
    }
    const addLabel = ja ? 'パターンを追加' : 'Add pattern'
    const startLabel = ja ? '開始位置' : 'Start position'
    const gapLabel = (ja ? '前のパターンとの間隔' : 'Space before') + ' (' + UnitUtils.getUnitLabel(props.view.displayUnit) + ')'
    const startOptions = <>
        <option value="after">{ja ? '前の続き' : 'After previous pattern'}</option>
        <option value="page">{ja ? '新しいページ' : 'New page'}</option>
    </>
    const currentIndex = entry && sectionIndex !== undefined ? patternIndexes[sectionIndex] : logical
    // Keep the selected design when refreshing linked data removes every physical page.
    const [outputDefinition, setOutputDefinition] = useState(0)
    if (outputView && pageCount === 0) {
        setOutputView(false)
        setPage(outputDefinition + 1)
        setSelection(undefined)
    } else if (outputView && currentIndex >= 0 && currentIndex !== outputDefinition) {
        setOutputDefinition(currentIndex)
    }
    const field = entry?.record.heading ? 'heading' : 'detail'
    const activeSection = parent?.layout.sections[currentIndex]
    const dataKey = activeSection?.kind === 'pattern'
        ? source?.source.type === 'independent' ? activeSection.areaDataKeys?.[source.id] : activeSection.dataKey : undefined
    const dataFile = dataKey && parent?.layout.dataFiles?.[dataKey]
    const selectedRecord = entry?.record
    const jsonRow = useMemo(() => dataFile && selectedRecord && targetRows
        ? linkedRowIndex(targetRows, selectedRecord) : undefined, [dataFile, selectedRecord, targetRows])
    const dataFileMissing = sourceIssue?.missing && dataFile && dataFile.workspace === sourceIssue.file.workspace && dataFile.path === sourceIssue.file.path
    const bound = entry && placementReportId(parent!.layout, sheet!, selected)
    const linked = !!bound && !!sources.resolved[bound]
    const reports = Object.entries(parent?.layout.reports ?? {})
    function assignReport(id: string) {
        const next = bindLayoutReport(parent!, patternId!, entry!.area, field, id)
        if ('path' in next.layout.reports[id]) void run(signal => loadParent(next, currentIndex, signal))
        else if (usesReportMeasurements(next)) void run(async signal=>{
            const {images}=await projectChange(next,signal)
            setSources({...sources,images})
            setParent(next)
        },true)
        else setParent(next)
    }
    function addReport(index: number) {
        void run(signal => loadParent(insertLayoutReport(parent!, index, props.reportFile!), index, signal))
    }
    const hasData = !unbound && !!targetRows?.some(row => Object.keys(row.values).length)
    const showValues = hasData && !!valid && valueView === editing
    const canBindRows = !frozen && entry && section && bindable && !targetRows?.some(r => r.heading)
    const canBind = canBindRows && !locked
    const fields = useDesignFields(targetRows, !!entry && bindable, !!entry?.record.heading)
    const aiNew = ja ? 'AIで説明からレイアウトとJSONを作成' : 'Create layout and JSON with AI'
    const aiElements = ja ? 'AIで要素を追加' : 'Add elements with AI'
    const existing = entry && patternTemplate(project!, sheet!, selected)
    const reason = existing && !existing.bands.some(b => b.type === 'detail' && b.enabled) ?
        (ja ? '明細バンドを有効にしてください。' : 'Enable the detail band.') : linked ? (ja ? '参照先の帳票で編集してください。' : 'Edit the linked report.') :
        !fields.length ? (ja ? '共通の文字列・数値・真偽値の項目を含むJSONを紐付けてください。' :
            'Bind JSON with common text, numeric or boolean fields.') : undefined
    function addElements() {
        void run(async signal => {
            const target = await prepareTarget(project!, sheet!, selected, parent!.layout, signal)
            signal.throwIfAborted()
            setAssistant(target)
        }, true)
    }
    function chooseJson() { props.chooseJson(bindJson, 'bind') }
    function unlinkSource() {
        const next = changeLinkedSource(parent!, sourceIssue!.file)
        void run(signal => loadParent(next, currentIndex, signal), true)
    }
    function changeSource() {
        const { file } = sourceIssue!
        props.chooseJson(async (_, path, create, workspace) => {
            const next = changeLinkedSource(parent!, file, {workspace, path})
            if (create) await create()
            await run(signal => loadParent(next, currentIndex, signal), true)
        }, 'bind')
    }
    function chooseSectionJson(bind: (data: DataFile) => void) {
        props.chooseJson((text, path, create, workspace) => bind({ value: JSON.parse(text), file: { workspace, path, create } }), 'stage')
    }
    function applyAreas(result: CompositionProject, inputs: Record<string, DataFile>) {
        return run(async signal => {
            let images: LayoutFitImages
            const { next, files } = await bindAreaFiles(result, sectionIndex, inputs, async updated => {
                const measured = await projectChange(pageLayoutFromComposition(updated, parent, sources.resolved), signal)
                images = measured.images
                return measured.projection
            })
            await createSectionFiles(files, signal, ja)
            signal.throwIfAborted()
            setSources({ ...sources, images: images! })
            updateLayout(next, files)
        }, true)
    }
    async function bindJson(input: string, path: string, create: (() => Promise<void>) | undefined, workspace: string) {
        await run(async signal => {
            const data = JSON.parse(input)
            signal.throwIfAborted()
            let images:LayoutFitImages
            const next = await bindLayoutRows(project!, sectionIndex, data, entry!.record, entry!.area,async updated=>{
                const value=pageLayoutFromComposition(updated,parent,sources.resolved)
                const measured=await projectChange(value,signal)
                images=measured.images
                return measured.projection
            })
            signal.throwIfAborted()
            if (create) await create()
            signal.throwIfAborted()
            setSources({...sources,images:images!})
            const file = { workspace, path }
            updateLayout(next, source?.source.type === 'independent' ? { areas: { [source.id]: file } } : { main: file, areas: {} })
        })
    }
    async function createDocument(next: Parent, target?: NewLayoutFile) {
        await run(async signal => {
            const { loaded, current, issue } = await loadSources(next, signal, target ?? null)
            if (issue) throw issue
            const file = target ? await Action.saveLayout(target, savePageLayout(current), signal) : undefined
            signal.throwIfAborted()
            activate(current, file, loaded)
            if (file) props.reveal(file.workspace, dirnamePosix(file.path))
            closeNewDialog()
        })
    }
    const printValues = usePrintValues(ja, !frozen && (preview || sampleOpen)
        ? currentDocument() : undefined, applyPrintValues)
    function previewLayout() {
        if (!hasRows) setSampleOpen(true)
        else void show()
    }
    function applyFrame(frame: LayoutFrame) {
        const next = setLayoutPatternFrame(parent!, logical, frame, entry?.area)
        if (next === parent) return
        // Geometry changes preserve resources and standalone report page counts.
        applyWithLoadedResources(next)
        if (mixed) setMeasurement({ ...measurement!, document: next })
    }
    const bounds = !outputView && !locked && !waiting && !frozen && sheet && parent && currentPattern && entry ? {
        ja, frame: layoutPatternFrame(parent.layout, logical, entry.area),
        limits: layoutPatternLimits(parent.layout, logical, entry.area), unit: props.view.displayUnit, apply: applyFrame,
        neighbours: currentPattern.areas?.filter(a => a.id !== entry.area)
            .map(a => layoutPatternFrame(parent.layout, logical, a.id)) ?? [],
    } : undefined
    const continuation = useMemo(() => {
        if (outputView || !sheet || !printed) return
        const first = printed.findIndex(p => p.kind === 'pattern' && p.definition === logical)
        const next = printed[first + 1]
        if (first >= 0 && next?.kind === 'pattern' && next.definition === logical) return first + 2
    }, [logical, outputView, sheet, printed])
    const definitionLabel = ja ? '編集' : 'Edit'
    const outputLabel = ja ? 'ページ確認・配置調整' : 'Review and adjust pages'
    const counts = useMemo(() => project && publicationCounts(project.data, sheets ?? []), [project, sheets])
    const layoutName = props.file ? props.file.path.split('/').pop() : localName
    const previewInfo = (preview || (sampleOpen && emptyResult)) && <>
        {layoutName && <span title={layoutName}>{layoutName}</span>}
        {!!counts?.total && <span>{ja ? '掲載 ' + counts.shown + '件' : counts.shown + ' shown'}</span>}
    </>
    const dimensions = sheet && paperDimensions(sheet.master.width, sheet.master.height, props.view.displayUnit)
    const widths = useMemo(() => sheet && project && sheet.items.map(item => placementWidth(project.data, sheet, item, ja)), [sheet, project, ja])
    const pageLabel = outputView ? (ja ? '出力ページ' : 'Output page') : (ja ? 'ページ構成' : 'Section')
    const pageSettings = template.pageSettings
    return <>
        {props.visible && props.toolbar && createPortal(<div data-layout-toolbar>
            {props.renderToolbar({
                hasDocument: !!project,
                saveButton: saveButton, save, saveDisabled: !project || locked || props.file?.canWrite === false,
                undo: !navigationLocked && past.length ? () => travel(false) : undefined,
                redo: !navigationLocked && future.length ? () => travel(true) : undefined,
                importPdf: locked ? undefined : () => openPdf(),
                inspect: hasRows && !emptyResult && !locked && !waiting ? () => void show(false, parent!, true) : undefined,
                preview: !locked && !waiting && parent ? previewLayout : undefined,
                review: !inline && !locked && !waiting && !emptyResult && (hasRows || sheet)
                    ? () => hasRows ? show(true) : setSampleReview(true) : undefined,
                back: props.back,
            })}
        </div>, props.toolbar)}
        <div className={form.centerArea} role="region" aria-label={title} style={{ display: props.visible ? 'flex' : 'none' }}>
            {props.tabs}
            {sourceIssue && <div role="alert" className={styles.sourceProblem}>
                <span>{sourceIssue.file.path} · {ja ? '未反映' : 'Not applied'}　{sourceIssue.message}</span>
                {!sourceIssue.missing && <button type="button" onClick={() => props.openJson(sourceIssue.file.workspace, sourceIssue.file.path)}>
                    {ja ? 'JSONを編集' : 'Edit JSON'}
                </button>}
                {!sourceIssue.draft && <>
                    <button type="button" onClick={changeSource}>{ja ? '別のJSONを選択' : 'Choose another JSON file'}</button>
                    <button type="button" onClick={unlinkSource}>{ja ? '紐付けを解除して現在のデータを使う' : 'Unlink and keep current data'}</button>
                    <button type="button" onClick={() => setRefresh(true)}>{ja ? '再読込' : 'Retry'}</button>
                </>}
            </div>}
            {inline && <button hidden ref={saveButton} disabled={busy || props.file?.canWrite === false} onClick={save} />}
            <div className={tools.toolbar + ' ' + styles.commands} style={inline ? { display: 'none' } : undefined}>
                <Tool icon="file" text={ja ? '新規' : 'New'} label={ja ? '新規レイアウト' : 'New layout'} disabled={navigationLocked} click={() => { setNewDialog(true) }} />
                <Tool icon="folder-open" text={ja ? '開く' : 'Open'} label={ja ? 'レイアウトを開く' : 'Open layout'} disabled={navigationLocked} click={() => layoutInput.current!.click()} />
                <input hidden ref={layoutInput} type="file" accept=".layout" onChange={e => {
                    const file = e.target.files?.[0]
                    if (file) switchLayout.request(() => void open(file))
                    e.target.value = ''
                }} />
                <Tool icon="download" text={ja ? 'ダウンロード' : 'Download'} label={ja ? 'レイアウトをダウンロード' : 'Download layout'}
                    disabled={!parent || locked} click={() => download(savePageLayout(parent!), props.file?.path.split('/').pop() || localName || 'book.layout')} />
                {props.file?.canWrite === false && <span>{ja ? '読み取り専用' : 'Read only'}</span>}
                <div className={tools.separator} />
                <input hidden ref={pdfInput} type="file" accept=".pdf" onChange={e => {
                    const file = e.target.files?.[0]
                    if (file) switchLayout.request(() => void analyze(new CompositionAnalysis(file, mode, policy)))
                    e.target.value = ''
                }} />
                {pending && !busy && !pending.exhausted &&
                    <Tool icon="play" label={ja ? '解析を再開' : 'Resume analysis'} disabled={locked} click={() => openPdf('ai')} />}
                {dataFile && !dataFileMissing
                    ? <Tool icon="file-edit" text={ja ? 'JSONを編集' : 'Edit JSON'} label={(ja ? 'JSONを編集' : 'Edit JSON') + ' · ' + dataFile.path}
                        disabled={navigationLocked} click={() => props.openJson(dataFile.workspace, dataFile.path)} />
                    : <Tool icon="database" text={ja ? 'JSONデータを紐付ける' : 'Bind JSON file'} label={ja ? 'JSONデータの紐付け' : 'Bind JSON data'}
                        disabled={!canBind} click={chooseJson} />}
                {sheet && <Tool icon="pencil" label={editLabel} text={editLabel}
                    disabled={locked || frozen || waiting || !entry || linked} click={() => edit()} />}
                <Tool icon="sparkles" text={ja ? 'AIで要素を追加' : 'Add with AI'} label={aiElements} disabled={!entry || locked || frozen || waiting || !!reason} click={addElements} />
                {parent?.layout.snapshot && <Tool icon="link" label={ja ? '固定を解除して参照先を再読込' : 'Unfreeze and reload linked sources'}
                    disabled={locked} click={() => {
                        const layout = { ...parent.layout }
                        if (layout.snapshot?.dataFiles) layout.dataFiles = layout.snapshot.dataFiles
                        delete layout.snapshot
                        void run(signal => loadParent({ ...parent, layout }, Math.max(0, currentIndex), signal))
                    }} />}
                <Tool icon="list-check" text={ja ? '組版規則' : 'Rules'} label={ja ? '組版規則を編集' : 'Edit layout rules'}
                    disabled={locked || waiting || !sheet || !section} click={() => openRules(true)} />
                <button type="button" {...moreMenu.trigger} disabled={locked || !parent}
                    className={tools.button + ' ' + styles.commandText}>
                    <i className="pi pi-ellipsis-h" aria-hidden />{ja ? 'その他' : 'More'}
                </button>
                <Menu {...moreMenu.menu} className={styles.options} model={[
                    { label: ja ? 'データの改訂・台割' : 'Revise data and spreads', icon: 'pi pi-sliders-h',
                        disabled: waiting || !sheet, command: () => revise(true) },
                    { label: ja ? 'パターンを統一' : 'Share patterns', icon: 'pi pi-clone',
                        visible: !!parent && canSharePatterns(parent), command: () => share(3) },
                    { separator: true },
                    { label: ja ? 'レイアウト定義のJSONを編集' : 'Edit layout definition JSON', icon: 'pi pi-code',
                        disabled: frozen || !project, command: () => editJson(json()) },
                    { label: ja ? 'レイアウト定義のJSONを書き出す' : 'Export layout definition JSON', icon: 'pi pi-file-export',
                        disabled: !project, command: () => download(new Blob([json()]), 'book.json') },
                ]} />
            </div>
            {props.visible && waiting && props.fontRegistry.size > 0 && <MeasureReports {...props} snapshot={parent?.layout.snapshot} plan={plan!} document={parent!} sources={sources} complete={setMeasurement} reportContexts={reportContexts}
                template={template} dataSource={null} onClose={props.onHide} />}
            {progress && !inline && !retainPage ? <div role="status" className={styles.center}>
                <progress value={progress.count ? progress.page : undefined} max={progress.count || 1} />
                {stages[progress.stage]} {progress.page} / {progress.count} {progress.attempt && '#' + progress.attempt}
                <Button size="small" label={ui.cancel} onClick={() => controller.current?.abort(cancelCommand)} />
            </div> : null}
            {sharing && !busy ? <PatternSharing unit={props.view.displayUnit} key={sharing.tolerance + '/' + sharing.sizeTolerance} {...sharing} ja={ja} recalculate={share}
                cancel={() => setSharing(undefined)} apply={selected => {
                    design(sharing.plan.apply(selected), currentIndex)
                    setSharing(undefined)
                }} /> : rulesOpen && parent && project && sheet && printed && parent.layout.sections[currentIndex].kind === 'pattern' ?
                <LayoutRules unit={props.view.displayUnit} onDirtyChange={setRulesDirty} key={parent.layout.sections[currentIndex].id}
                    bind={canBindRows && (!source || source.source.type === 'main') ? chooseJson : undefined}
                    fonts={Array.from(new Set([...metrics.keys(),...props.fontList.map(f=>f.name)]))} resolved={sources.resolved} fontId={props.defaultFontId} parent={parent} section={parent.layout.sections[currentIndex]} project={project} pages={printed}
                    selected={entry && !entry.record.generated && (!source || source.source.type === 'main') ? entry.record.values : undefined} ja={ja} cancel={() => openRules(false)}
                    preview={(candidate, page, total) => {
                        const scale = Math.min(props.view.zoom, 690 / page.master.width, 600 / page.master.height)
                        return <LayoutPaper paper={page.master} scale={scale}>
                            <SheetArtwork {...props} snapshot={parent.layout.snapshot} reportContexts={reportContexts}
                                template={template} project={candidate} sheet={page} context={{ offset: page.number - 1, total }}
                                zoom={scale} dataSource={null} onClose={props.onHide} />
                        </LayoutPaper>
                    }}
                    check={prepareChange}
                    apply={(next, number, item, images) => {
                        if (images) setSources({...sources,images})
                        if (next!==parent) design(next, currentIndex)
                        if (item!==undefined && number!==undefined) {
                            setSelection({page:number,index:item})
                            editMatch.current={parent:next,page:number,index:item}
                        }
                        if (number !== undefined) { setPage(number); setOutputView(true) }
                        openRules(false)
                    }} /> : revising && parent && project && sheet && printed && parent.layout.sections[currentIndex].kind === 'pattern' ?
                <RevisionPanel unit={props.view.displayUnit} chooseJson={props.chooseJson} parent={parent} project={project} section={parent.layout.sections[currentIndex]} pages={printed}
                    sheet={sheet} selected={selected} resolved={sources.resolved} json={props.jsonFile} ja={ja}
                    cancel={() => revise(false)} jump={n => { revise(false); setOutputView(true); setPage(n); setSelection(undefined) }}
                    apply={next => void run(async signal=>{
                        const {images}=await projectChange(next,signal)
                        setSources({...sources,images})
                        design(next,currentIndex)
                        revise(false)
                    },true)} /> : draft !== undefined ? <div className={styles.json} style={{ display: busy ? 'none' : 'flex' }}>
                <div className={form.jsonEditorArea}>
                    <JsonEditor initialState={draft} onViewCreated={view => { draftView.current = view }} />
                </div>
                <div className={styles.bar}>
                    <input type="file" accept=".json" onChange={e => {
                        const file = e.target.files?.[0]
                        if (file) leaveJson(() => void file.text().then(editJson))
                        e.target.value = ''
                    }} />
                    {draftError && <span role="alert" className={styles.draftError}>{draftError}</span>}
                    <Button size="small" outlined label={ui.cancel} onClick={() => leaveJson(() => setDraft(undefined))} />
                    <Button size="small" label={ja ? '適用' : 'Apply'} onClick={() => apply(draftView.current!.state.doc.toString())} />
                    <DiscardDialog visible={!!discard} message={ja ? 'レイアウト定義の変更を破棄しますか？' : 'Discard changes to the layout definition?'}
                        action={ja ? '変更を破棄' : 'Discard changes'} onCancel={() => setDiscard(undefined)}
                        onDiscard={() => { setDiscard(undefined); discard!() }} />
                </div>
            </div> : busy && !inline && !retainPage ? null : waiting && outputView ? <div className={styles.center}><progress /></div>
                : project && parent && (sheet || report) ? <div className={form.body} inert={props.picking || retainPage || !!preview}>
                {props.visible && props.navigation && createPortal(
                    <div className={styles.navigation} inert={!!inline || busy || !!preview}>
                    <label className={styles.field}>{ja ? 'ページ構成' : 'Sections'}
                        <select value={currentIndex} onChange={e => design(parent, Number(e.target.value))}>
                            {currentIndex < 0 && <option value={-1}>{ja ? '旧形式の挿入帳票' : 'Legacy insertion'}</option>}
                            {parent.layout.sections.map((part, i) => <option key={part.id} value={i}>
                                {i + 1} · {part.kind === 'pattern' ? patternName(part.patternId, ja) : reportContexts[part.reportId].template.name}
                            </option>)}
                        </select>
                    </label>
                    {parent.layout.snapshot && <strong>{ja ? '固定版・閲覧のみ' : 'Snapshot · read only'}</strong>}
                    {!frozen && !outputView && <div className={styles.order}>
                        <Tool icon="arrow-up" label={ja ? '前へ移動' : 'Move earlier'} disabled={currentIndex === 0}
                            click={() => design(moveLayoutSection(parent, currentIndex, currentIndex - 1), currentIndex - 1)} />
                        <Tool icon="arrow-down" label={ja ? '後ろへ移動' : 'Move later'} disabled={currentIndex === parent.layout.sections.length - 1}
                            click={() => design(moveLayoutSection(parent, currentIndex, currentIndex + 1), currentIndex + 1)} />
                        {report && <Tool icon="trash" label={ja ? '帳票の配置を解除' : 'Remove report section'} disabled={parent.layout.sections.length === 1}
                            click={() => design(removeLayoutReport(parent, currentIndex), Math.min(currentIndex, parent.layout.sections.length - 2))} />}
                    </div>}
                    {!frozen && !outputView && props.reportFile && props.template && <>
                        <strong>{props.reportFile.path}</strong>
                        <button className={styles.row} onClick={() => addReport(currentIndex)}><i className="pi pi-plus" />
                            {ja ? '前に編集中の帳票を追加' : 'Add current report before'}</button>
                        <button className={styles.row} onClick={() => addReport(currentIndex + 1)}><i className="pi pi-plus" />
                            {ja ? '後に編集中の帳票を追加' : 'Add current report after'}</button>
                    </>}
                    {sheet && <>
                    <strong>{patternName(patternId!, ja)}</strong>
                    <button className={styles.row} disabled={frozen} title={areaTitle} onClick={() => setEditingAreas(true)}><i aria-hidden className="pi pi-sitemap" /> {areaTitle}</button>
                    </>}
                    {!frozen && (sheet || (report && currentIndex >= 0)) &&
                    <button className={styles.row} disabled={locked || waiting} onClick={() => setAddingPattern(true)}>
                        <i aria-hidden className="pi pi-plus" /> {addLabel}
                    </button>}
                    {sheet && <>
                    <div className={styles.sampleHeader}>
                        <strong>{outputView ? (ja ? 'このページの配置' : 'On this page') : (ja ? '配置見本' : 'Sample placements')}</strong>
                        {continuation && !excluded && <button type="button" disabled={navigationLocked}
                            onClick={() => { setSelection(undefined); setPage(continuation); setOutputView(true) }}>
                            {ja ? continuation + 'ページ目を見る' : 'View page ' + continuation} <i aria-hidden className="pi pi-arrow-right" />
                        </button>}
                    </div>
                    <div ref={records} className={form.layerArea}>
                        {sheet.items.map(({ record, row, column, area, pattern }, i) => <button type="button" key={i}
                            className={styles.row} aria-current={i === selected} onClick={() => select(i)}>
                            {widths?.[i] && <span className={styles.spanBadge}>{widths[i]}</span>}
                            <i className={record.heading ? 'pi pi-bookmark' : 'pi pi-th-large'} />
                            {pattern && patternName(pattern, ja) + ' · '}{area && area + ' · '}{ja ? `${row + 1}行${column + 1}列` : `Row ${row + 1}, Col ${column + 1}`}　{Object.values(record.values).slice(0, 2).join(' ')}
                        </button>)}
                    </div>
                    </>}
                    </div>, props.navigation)}
                <div className={form.centerArea}>
                    <div className={form.tabBar}>
                        {inline ? <>
                            <button type="button" className={styles.view + ' ' + form.tab + ' ' + styles.returnToLayout} disabled={busy} onClick={() => leaveFrame()}>
                                <i className="pi pi-arrow-left" aria-hidden /> {working !== project && modified
                                    ? (ja ? '変更を反映して戻る（未保存）' : 'Apply and return (unsaved)')
                                    : (ja ? 'レイアウト編集に戻る' : 'Back to layout')}
                            </button>
                            {hasData && <label className={form.tab}>
                                <input type="checkbox" checked={showValues} disabled={busy || !valid}
                                    onChange={event => setValueView(event.target.checked ? editing : undefined)} />
                                {ja ? '実データを表示' : 'Show data'}
                            </label>}
                            <span className={styles.editHeading}>
                                {busy ? ui.loading : showValues ? (ja ? '実データで編集中' : 'Editing with data')
                                    : entry?.record.heading ? (ja ? '見出しを編集中' : 'Editing heading')
                                    : hasData ? (ja ? '1件分のデザインと式を編集中' : 'Editing item design and expressions')
                                    : (ja ? '1件分の内容を編集中' : 'Editing item content')}
                            </span>
                        </> : <>
                        <button type="button" aria-current={!outputView} onClick={() => switchView(false)}
                            className={[styles.view, form.tab, outputView ? '' : form.activeTab].join(' ')}>
                            <i aria-hidden="true" className="pi pi-objects-column" /> {definitionLabel}
                            {excluded && <span className={styles.summary}>{ja ? '見本・印刷対象外' : 'Sample only'}</span>}
                        </button>
                        {excluded && <button type="button" className={styles.filtered + ' ' + form.tab}
                            aria-label={filteredLabel + (ja ? ' 組版規則' : ' Rules')}
                            disabled={locked} onClick={() => openRules(true)}>
                            <i aria-hidden className="pi pi-filter" />
                            <span role="status">{filteredLabel}</span>
                            <span>{ja ? '組版規則' : 'Rules'} <i aria-hidden className="pi pi-angle-right" /></span>
                        </button>}
                        {!unbound && !excluded && (!report || outputView || printed?.some(p => p.kind === 'report' && p.definition === logical)) &&
                            <button type="button" aria-current={outputView} disabled={waiting} onClick={() => switchView(true)}
                                className={[styles.view, form.tab, outputView ? form.activeTab : ''].join(' ')}>
                                <i aria-hidden="true" className="pi pi-copy" /> {outputLabel}
                                {printed && counts && <span className={styles.summary}>
                                    {counts.total > 0 && (ja ? '掲載 ' + counts.shown + '件 · ' : counts.shown + ' shown · ')}
                                    {printed.length}{ja ? 'ページ' : ' pages'}
                                </span>}
                            </button>}
                        </>}
                        <span role="status" ref={setNotice} className={styles.noticeSlot} />
                        {!outputView && <UnderlayTools ja={ja} disabled={locked || waiting || !props.fontRegistry.has(props.defaultFontId)} visible={!!underlay}
                            open={!inline && !frozen ? () => setAdjusting(true) : undefined}
                            toggle={guide && (() => setToggle(toggle === guide ? undefined : guide))} />}
                    </div>
                    <div className={form.canvas}>
                        {props.visible && props.fontRegistry.size > 0 && report && <ReportSectionCanvas {...report} underlay={underlay} zoom={props.view.zoom} index={reportPage} />}
                        {props.visible && sheet && <CompositionCanvas underlay={underlay} zoom={props.view.zoom} grid={props.view.isGridEnabled ? props.view.gridSizePt : undefined} context={context} {...props} snapshot={parent.layout.snapshot} reportContexts={reportContexts} template={template} project={sample && sample.edit === editing ? sample.project : project}
                            emptyAction={!outputView && !locked && !waiting && !frozen && !linked && !underlay &&
                                entry && (entry.repeatDesign ?? entry.record.design) === 'blank' && !entry.record.report &&
                                !existing?.bands.some(b => b.enabled && b.elements.length)
                                ? editLabel : undefined}
                            bounds={bounds} notice={notice ? { slot: notice, ja } : undefined}
                            editor={inline && { canvas: inline.canvas(showValues), finish: leaveFrame, showValues }}
                            outputView={outputView} sheet={sheet} selected={inline ? inline.edit.index : selected} select={select} edit={edit}
                            dataSource={null} onClose={props.onHide} />}
                    </div>
                    {pageCount !== undefined && pageCount > 1 && !rulesOpen && !inline &&
                        <PageNavigation index={page - 1} count={pageCount} ja={ja} label={pageLabel} section={!outputView}
                            disabled={navigationLocked} go={index => setPage(index + 1)} />}
                </div>
                {inline ? inline.properties : <div hidden={!props.view.isPropertyPanelVisible} className={form.propertyPanel}>
                    <div className={panel.panel + ' ' + styles.properties}>
                    <div className={panel.panelHeader}>{ja ? 'プロパティパネル' : 'Properties'}</div>
                    {report && <>
                        <p>{report.currentFile?.path ?? report.template.name}</p>
                        <p>{report.dataSource.rows.length} {ja ? '件' : 'records'}</p>
                        <p>{ja ? '新しいページから開始' : 'Start on a new page'}</p>
                    </>}
                    {sheet && <>
                    <section className={panel.section}>
                        <div className={panel.sectionHeader}>{ja ? 'ページ設定' : 'Page settings'}</div>
                        <dl className={styles.facts}>
                            <dt>{ja ? '用紙サイズ' : 'Paper size'}</dt>
                            <dd title={dimensions?.actual}>{dimensions?.label}</dd>
                            {widths?.[selected] && <><dt>{ja ? '選択枠の幅' : 'Selected width'}</dt><dd>{widths[selected]}</dd></>}
                            {area && <><dt>{ja ? '領域' : 'Area'}</dt><dd>{area.id}</dd></>}
                            <dt>{ja ? '繰り返し' : 'Grid'}</dt>
                            <dd>{(area ?? currentPattern!.master).columns}{ja ? ' 列 × ' : ' cols × '}{(area ?? currentPattern!.master).rows}{ja ? ' 行' : ' rows'}</dd>
                            {(area ?? currentPattern!.master).columns > 1 && (area ?? currentPattern!.master).rows > 1 && <>
                                <dt>{ja ? '配置順' : 'Order'}</dt>
                                <dd>{(area ?? currentPattern!.master).order === 'column' ? (ja ? '縦から横へ' : 'Down first') : (ja ? '横から縦へ' : 'Across first')}</dd>
                            </>}
                        </dl>
                    {section && definitions?.[currentIndex - 1]?.kind === 'pattern' && !section.furniture.length && <>
                        <label className={panel.field + ' ' + panel.label}>{startLabel}
                            <select className={panel.select} disabled={locked || frozen} value={section.start ?? 'page'} onChange={e => setStart(e.target.value as 'page' | 'after', section.gap ?? 0)}>
                                {startOptions}
                            </select>
                        </label>
                        {section.start === 'after' && <label className={panel.field + ' ' + panel.label}>{gapLabel}
                            <input className={panel.input} disabled={locked || frozen} key={patternId + props.view.displayUnit + String(section.gap)} type="number" min="0" step="any" required defaultValue={UnitUtils.ptToDisplayRounded(section.gap ?? 0, props.view.displayUnit)}
                                onBlur={e => {
                                    if (e.target.reportValidity() && e.target.valueAsNumber !== Number(e.target.defaultValue)) setStart('after', UnitUtils.displayToPt(e.target.valueAsNumber, props.view.displayUnit))
                                }} />
                        </label>}
                    </>}
                    {project.insertion && <div>
                        <p>{project.insertion.file.path} · {ja ? '挿入位置' : 'Insert before'} {project.insertion.before}</p>
                        <Button size="small" text disabled={locked || frozen} label={ja ? '割り当て解除' : 'Remove assignment'}
                            onClick={() => design({ ...parent, legacyInsertion: undefined }, currentIndex)} />
                    </div>}
                    </section>
                    <section className={panel.section}>
                        <div className={panel.sectionHeader}>{ja ? 'データソース' : 'Data source'}</div>
                        {dataFile ? <div className={styles.dataPath}>
                            <i aria-hidden className="pi pi-file" /> {dataFile.path}
                        </div> : hasData && <div className={panel.helpText}>{ja ? 'レイアウト内のJSON' : 'Embedded JSON'}</div>}
                        <button type="button" className={panel.addButton} disabled={!canBind} onClick={chooseJson}>
                            <i aria-hidden className="pi pi-database" />
                            {dataFile ? (ja ? '紐付け先を変更' : 'Change linked file') : (ja ? 'JSONデータを紐付ける' : 'Bind JSON file')}
                        </button>
                        {hasData && entry && <>
                            <button type="button" className={panel.addButton} disabled={locked || frozen || waiting || !!reason} onClick={addElements}>
                                <i aria-hidden className="pi pi-sparkles" />{aiElements}
                            </button>
                            {reason && <p className={panel.helpText}>{reason}</p>}
                        </>}
                    </section>
                    {outputView && entry && section && sheet && sheets && !entry.repeated && !entry.record.generated &&
                        !entry.record.heading && !entry.record.vacant && (!source || source.source.type==='main') &&
                        <label className={panel.checkbox}>
                            <input type="checkbox" checked={!!entry.record.locks?.some(l=>l.section===section.sectionId)} disabled={locked||frozen}
                                onChange={e=>setParent(setLayoutPositionLock(parent,sheets,sheet,selected,e.target.checked))} />
                            {ja?'この1件のページと枠を固定':'Lock this record to its page and cell'}
                        </label>}
                    {entry && !entry.record.report && reports.some(([id]) => id !== bound) && <label className={panel.field + ' ' + panel.label}>{ja ? 'パターン内の帳票' : 'Report in this pattern'}
                        <select className={panel.select} disabled={locked || frozen} value={bound ?? ''} onChange={e => assignReport(e.target.value)}>
                            {!bound && <option value="" disabled>{ja ? '未設定' : 'Unassigned'}</option>}
                            {reports.map(([id, doc], i) => <option key={id} value={id}>{i + 1} · {'path' in doc ? doc.path : patternName(doc.name, ja)}</option>)}
                        </select>
                    </label>}
                    {linked && <p>{ja ? 'リンク先の帳票で編集します。' : 'Edit the linked report at its source.'}</p>}
                    {hasData && entry && <section className={panel.section}>
                        <div className={panel.sectionHeader}>{ja ? 'データ項目' : 'Data fields'}
                            {dataFile && !dataFileMissing && <button className={styles.editData} disabled={navigationLocked}
                                onClick={() => props.openJson(dataFile.workspace, dataFile.path, jsonRow)}>
                                <i className="pi pi-file-edit" aria-hidden />{jsonRow !== undefined
                                    ? (ja ? 'この行を編集' : 'Edit this row') : (ja ? 'JSONを編集' : 'Edit JSON')}
                            </button>}
                        </div>
                        {Object.entries(entry.record.values).map(([name, value]) => {
                            const key = JSON.stringify([page, selected, name, value])
                            if (frozen || dataFile || (value !== null && typeof value === 'object') || entry.record.generated || section?.rules?.flow?.calculate?.[name] !== undefined || section?.rules?.index || section?.rules?.reference?.output === name ||
                                section?.rules?.group && entry.record.heading || entry.record.revision?.fields.includes(name))
                                return <dl key={key} className={styles.dataValue}>
                                    <dt>{name}</dt>
                                    <dd>{value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd>
                                </dl>
                            if (typeof value === 'boolean') return <label className={panel.field + ' ' + panel.label} key={key}>
                                {name}<input className={panel.input} type="checkbox" checked={value} onChange={e => changeValue(name, e.target.checked)} />
                            </label>
                            const text = value === null ? '' : String(value)
                            return <label className={panel.field + ' ' + panel.label} key={key}>{name}
                                <input className={panel.input} type={typeof value === 'number' ? 'number' : 'text'} step="any" defaultValue={text}
                                    onBlur={e => {
                                        if (e.target.value === text || !e.target.reportValidity()) return
                                        const next = typeof value === 'number'
                                            ? (e.target.value === '' ? null : e.target.valueAsNumber)
                                            : e.target.value
                                        changeValue(name, next)
                                    }} /></label>
                        })}
                    </section>}
                    </>}
                    {project.audit.length > 0 && <details><summary>{ja ? '原稿の解析結果とトークン数' : 'Source analysis and token usage'}</summary>
                        {project.audit.map(a => <p key={a.page}>
                            {a.page} · {a.analysis.columns} × {a.analysis.rows} · {(100 * a.score).toFixed(2)}% / {(100 * a.inkScore).toFixed(2)}% ·
                            {a.inputTokens} in / {a.outputTokens} out · ×{a.attempts + (a.bindingAttempts ?? 0)}
                        </p>)}
                    </details>}
                    </div>
                </div>}
            </div> : <div className={styles.center}>
                <strong>{title}</strong>
                <Button text size="small" icon="pi pi-file" label={ja ? '新規レイアウト' : 'New layout'} onClick={() => { setNewDialog(true) }} />
                <Button text size="small" icon="pi pi-sparkles" label={aiNew} onClick={() => setAssistant('page')} />
                <Button text size="small" icon="pi pi-file-pdf" label={ui.selectPdfFile} onClick={() => openPdf()} />
                <Button text size="small" icon="pi pi-folder-open" label={ja ? 'レイアウトを開く' : 'Open layout'} onClick={() => layoutInput.current!.click()} />
            </div>}
        </div>
        {props.visible && props.status && createPortal(
            <>
                {(retained === 'saving' || reloading) && <span role="status" className={form.statusItem}>
                    <i className="pi pi-spin pi-spinner" aria-hidden /> {reloading ? (ja ? 'データを更新中' : 'Refreshing data') : (ja ? '保存中' : 'Saving')}
                </span>}
                {parent && retained !== 'saving' && !reloading && <span className={form.statusItem} role="status">
                    {dirty ? ui.unsaved : ja ? '保存済み' : 'Saved'}
                </span>}
                <span className={form.statusItem}>{title}</span>
                {project && <><span>{Object.keys(project.data.patterns).length} {ja ? 'パターン' : 'patterns'}</span>
                    <span>{ja ? '元データ ' + counts!.total + '件' : counts!.total + ' source records'}</span></>}
            </>, props.status)}
        {adjusting && definition && parent && project && (sheet || report) && <UnderlayDialog key={definition.id} ja={ja}
            registry={props.fontRegistry} fontList={props.fontList} imageFromPng={image => image} paper={sheet ? sheet.master : report!.template.pageSettings}
            value={guide} unit={props.view.displayUnit} apply={applyUnderlay} close={() => setAdjusting(false)}
            artwork={scale => sheet ? <SheetArtwork {...props} snapshot={parent.layout.snapshot} reportContexts={reportContexts}
                template={template} project={project} sheet={sheet} zoom={scale} dataSource={null} onClose={props.onHide} />
                : <ReportSectionCanvas {...report!} index={0} zoom={scale} artworkOnly />} />}
        {assistant && <DesignAssistant {...props} template={template} reportContexts={reportContexts} dataSource={null}
            ja={ja} admin={system.loginUser.adminFlag} target={assistant === 'page' ? undefined : assistant}
            savePath={newFile?.path} saving={busy}
            onClose={() => { setAssistant(undefined); setNewFile(undefined) }}
            accept={async (proposal, fileName) => {
                if (assistant === 'page') {
                    const target = fileName && newFile ? newLayoutFile(newFile.workspace, dirnamePosix(newFile.path), fileName) : undefined
                    await createDocument(pageLayoutFromComposition(proposal.project), target)
                } else setProject(proposal.project)
                setNewFile(undefined)
                setAssistant(undefined)
            }} />}
        {addingPattern && parent && !Object.keys(parent.layout.patterns).length && report &&
            <NewLayoutDialog ja={ja} paper={report.template.pageSettings} unit={props.view.displayUnit} busy={busy}
                insert={{ parent, after: currentIndex }} browse={props.browseReports} close={() => setAddingPattern(false)}
                create={(_, next) => { design(next, currentIndex + 1); setAddingPattern(false) }} />}
        {addingPattern && parent && Object.keys(parent.layout.patterns).length > 0 && <PatternPlacement unit={props.view.displayUnit} layout={parent.layout}
            importedSections={parent.assets.length > 0 ? project!.data.sections : undefined}
            current={patternId} title={addLabel} ja={ja} busy={busy} chooseJson={chooseSectionJson} close={() => setAddingPattern(false)}
            add={(settings, input, files) => void run(async signal => {
                const placement = settings.mode === 'new' ? {
                    mode: settings.mode, start: settings.start, gap: settings.gap,
                    master: { width: sheet!.master.width, height: sheet!.master.height, margins: sheet!.master.margins,
                        columns: settings.columns, rows: settings.rows },
                } : settings
                const index = currentIndex + 1
                const next = linkSection(insertLayoutPattern(parent, index, placement, input, sources.resolved), index, files)
                const calculate = await prepareChange(next, signal)
                const { images } = calculate(index)
                await createSectionFiles(files, signal, ja)
                signal.throwIfAborted()
                setSources({ ...sources, images })
                design(next, index)
                setAddingPattern(false)
            }, true)} />}
        {editingAreas && project && <CompositionAreas unit={props.view.displayUnit} chooseJson={chooseSectionJson} project={project} sectionIndex={sectionIndex} initial={area?.id}
            ja={ja} title={areaTitle} close={() => setEditingAreas(false)} apply={applyAreas} />}
        <Dialog header={ja ? 'PDF取込' : 'Import PDF'} visible={importing} style={{ width: '33rem', maxWidth: '96vw' }} modal onHide={() => setImporting(false)}>
            <div className={styles.bar} style={{ marginBottom: '1rem' }}>
                <Button type="button" size="small" icon="pi pi-image" disabled={tracing} outlined={pdfMode !== 'underlay'} aria-pressed={pdfMode === 'underlay'}
                    label={ja ? '下絵として取り込む' : 'Import as underlay'} onClick={() => setPdfMode('underlay')} />
                <Button type="button" size="small" icon="pi pi-sparkles" disabled={tracing} outlined={pdfMode !== 'ai'} aria-pressed={pdfMode === 'ai'}
                    label={ja ? 'AIで解析して取り込む' : 'Import with AI analysis'} onClick={() => setPdfMode('ai')} />
            </div>
            {importing && pdfMode === 'underlay' && (props.fontRegistry.size === 0 ? <span role="status">{ui.loading}</span> :
                <TracingImport ja={ja} onBusy={setTracing} registry={props.fontRegistry} fonts={props.fontList}
                    requestSwitch={switchLayout.request} apply={next => { activate(next); setImporting(false) }} />)}
            {importing && pdfMode === 'ai' && <AnalysisAccess ja={ja} admin={system.loginUser.adminFlag}>{ready => <>
            {pending && <div>
                <strong>{pending.file.name}</strong>
                <p>{ja ? '推定済み' : 'Analyzed'} {pending.proposals.length} / {pending.count} ·
                    {ja ? ' 照合済み' : ' Verified'} {pending.audit.length}</p>
                {!pending.exhausted && <>
                    <p>{ja ? 'このタブで受信済みの結果を再利用します。中断時に応答がなかった処理は再送により再度課金される場合があります。' :
                        'Received results are reused in this tab. Requests interrupted before a response may be billed again.'}</p>
                    <Button size="small" label={ja ? '解析を再開' : 'Resume analysis'} disabled={!ready} onClick={() => analyze(pending)} />
                </>}
                <Button text size="small" label={ja ? '中断した解析を破棄' : 'Discard analysis'} onClick={() => setPending(undefined)} />
            </div>}
            <p>{ja ? 'PDFを選択するとページ画像と抽出内容をOpenAIに送信し、有料の自動解析を開始します。' :
                'Selecting a PDF sends page images and extracted content to OpenAI and starts paid analysis.'}</p>
            <label className={styles.field}>{ja ? '取込方針' : 'Import policy'}
                <select value={policy} onChange={e => setPolicy(e.target.value as CompositionPolicy)}>
                    <option value="faithful">{ja ? '原稿再現優先' : 'Preserve original layout'}</option>
                    <option value="shared">{ja ? 'パターン統一優先' : 'Prefer shared patterns'}</option>
                </select>
                {policy === 'shared' && (ja ? '用紙・ページ数・各ページの内容を保ったまま、共通化できる枠を確認します。' :
                    'Review reusable patterns while preserving paper, pagination and page contents.')}
            </label>
            <div className={styles.bar}>
                <label>{ja ? '解析精度' : 'Analysis'} <select className={tools.zoomSelect} value={mode} onChange={e => setMode(e.target.value as CompositionMode)}>
                    <option value="fast">{ja ? '高速' : 'Fast'} ≥ 80%</option>
                    <option value="strict">{ja ? '厳格' : 'Strict'} ≥ 90%</option>
                </select></label>
                <Button size="small" label={ui.selectPdfFile} disabled={!ready} onClick={() => pdfInput.current!.click()} />
            </div>
            </>}</AnalysisAccess>}
        </Dialog>
        {saveDialog && <WorkspaceFileDialog ja={ja} extension=".layout" initialName={localName} destination={saveDestination} busy={busy}
            close={() => setSaveDialog(false)} save={(name, folder) => saveToWorkspace(newLayoutFile(folder.workspace, folder.path, name))} />}
        {creating && <NewLayoutDialog ja={ja} paper={pageSettings} unit={props.view.displayUnit} busy={busy}
            destination={saveDestination} sourceJson={destination?.sourceJson} browse={props.browseReports}
            close={destination?.sourceJson ? props.onHide : closeNewDialog}
            design={(name, folder) => switchLayout.request(() => {
                setNewFile(newLayoutFile(folder.workspace, folder.path, name))
                closeNewDialog()
                setAssistant('page')
            })}
            create={(name, next, folder) => switchLayout.request(() =>
                void createDocument(next, newLayoutFile(folder!.workspace, folder!.path, name)))} />}
        {switchLayout.dialog}
        {sampleOpen && emptyResult && <EmptyPreview layoutInfo={previewInfo} printValues={printValues} onClose={leaveProof}
            onEditLayout={() => { leaveProof(); void returnToLayout() }}>
            <div className={styles.center}>
                <span role="status">{filteredLabel}</span>
                <Button size="small" outlined icon="pi pi-sliders-h" label={ja ? '組版規則を編集' : 'Edit layout rules'}
                    onClick={async () => {
                        leaveProof()
                        if (inline && !await leaveFrame()) return
                        openRules(true)
                    }} />
            </div>
        </EmptyPreview>}
        {(sampleOpen || sampleReview) && !emptyResult && sheet && project && parent && <Dialog visible modal
            header={<div className={styles.proofHeader}>
                <Button size="small" text icon="pi pi-arrow-left" label={ja ? 'レイアウト編集に戻る' : 'Back to layout'}
                    onClick={() => proof.request(() => { leaveProof(); void returnToLayout() })} />
                <span>{sampleReview ? (ja ? '校正' : 'Review') : (ja ? '配置プレビュー' : 'Placement preview')}</span>
                {sampleReview && <Button size="small" text icon="pi pi-eye" label={ja ? '配置プレビュー' : 'Placement preview'}
                    onClick={() => proof.request(() => { setSampleOpen(true); setSampleReview(false) })} />}
            </div>}
            onHide={() => proof.request(leaveProof)} style={{ width: 'calc(100vw - 2rem)', height: 'calc(100dvh - 2rem)', maxHeight: 'calc(100dvh - 2rem)' }}
            contentStyle={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            {sampleReview ? <>
                <PlacementProof {...props} snapshot={parent.layout.snapshot} reportContexts={reportContexts} template={template}
                    project={working!} sheet={sheet} dataSource={null} onClose={() => setSampleReview(false)} ja={ja}
                    exit={proof.exit} name={((props.file?.path || localName || (ja ? '配置見本' : 'Placement')) + ' ' + (logical + 1))} />
            </> : <PlacementSample {...props} snapshot={parent.layout.snapshot} reportContexts={reportContexts} template={template}
                project={working!} sheet={sheet} dataSource={null} onClose={() => setSampleOpen(false)} ja={ja}>
                <Button size="small" outlined icon="pi pi-comment" label={ja ? '校正' : 'Review'} onClick={() => setSampleReview(true)} />
            </PlacementSample>}
        </Dialog>}
        {preview && <PreviewModal {...preview} layoutInfo={previewInfo} printValues={printValues} backToPagination={outputView && !inline}
            onClose={() => setPreview(undefined)}
            onEditLayout={async () => {
                setPreview(undefined)
                await returnToLayout()
            }}
            onLocate={async (page, index) => {
                setPreview(undefined)
                if (inline && !await leaveFrame()) return
                setOutputView(true)
                setPage(page)
                setSelection(index === undefined ? undefined : { page, index })
            }}
            fontRegistry={props.fontRegistry} mathFontResource={props.mathFontResource} />}
    </>
}
