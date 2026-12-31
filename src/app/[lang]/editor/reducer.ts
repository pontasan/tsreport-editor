import { materializePdfSourceVector } from 'tsreport-core'
import { convertColorToMode } from './color_input_util'
// Report editor state management

import { DisplayUnit, UnitUtils } from '@/lib/common/utils/unit_utils'
import { applyParentFitToBandElements, tableBackground } from './table_editor_model'
import { pathArraysToSubpaths, type PathSubpath } from './path_model'
import { reportModel } from 'tsreport-core'
export type TabStopDef = reportModel.TabStopDef
export type BandType = reportModel.BandType
export type ElementKind = reportModel.ElementKind
export type HAlign = reportModel.HAlign
export type VAlign = reportModel.VAlign
export type PdfTextMode = reportModel.PdfTextMode
export type BorderSide = reportModel.BorderSide
export type Border = reportModel.Border
export type Padding = reportModel.Padding
export type ElementStyle = reportModel.ElementStyle
export type TableCellStyle = reportModel.TableCellStyle
export type TableColumn = reportModel.TableColumn
export type TableCell = reportModel.TableCell
export type TableRow = reportModel.TableRow
export type CrosstabGroup = reportModel.CrosstabGroup
export type CrosstabMeasure = reportModel.CrosstabMeasure
export type ImportedPdfRenderState = reportModel.ImportedPdfRenderState
export type TemplateElement = reportModel.TemplateElement
export type Band = reportModel.Band
export type ReportGroup = reportModel.ReportGroup
export type PageSettings = reportModel.PageSettings
export type ReportTemplate = reportModel.ReportDocument
export type TableSectionKey = reportModel.TableSectionKey

export const {
    insertBandInOrder, createDefaultStyle, createDefaultTableCellStyle, createDefaultTableCell, createDefaultTableRow, createDefaultElement,
    scalePathSubpaths, normalizeElement, syncLegacyReportFlags, normalizeTemplate
} = reportModel

export function createDefaultTemplate(): ReportTemplate {
    return reportModel.createDefaultTemplate('新規帳票')
}

// =====================================
// Tool types
// =====================================
export type ToolType =
    | 'select'
    | 'staticText'
    | 'formField'
    | 'textField'
    | 'line'
    | 'rectangle'
    | 'ellipse'
    | 'path'
    | 'image'
    | 'svg'
    | 'frame'
    | 'table'
    | 'crosstab'
    | 'subreport'
    | 'barcode'
    | 'math'
    | 'break'

/** Per-band element assignment produced by the PDF import dialog */
export type PdfImportBandContent = {
    type: BandType,
    height: number,
    elements: TemplateElement[]
}

// =====================================
// Action types
// =====================================
export type ActionType =
    //=============================================================================
    { type: 'SELECT_ELEMENT', payload: { elementId: string, bandId: string } } |
    { type: 'SELECT_BAND', payload: { bandId: string } } |
    { type: 'DESELECT_ALL' } |
    { type: 'TOGGLE_ELEMENT_SELECTION', payload: { elementId: string, bandId: string } } |
    { type: 'SELECT_ELEMENTS', payload: { elementIds: string[], bandId: string } } |
    //=============================================================================
    { type: 'SET_ACTIVE_TOOL', payload: { tool: ToolType } } |
    //=============================================================================
    { type: 'ADD_ELEMENT', payload: { bandId: string, element: TemplateElement } } |
    { type: 'UPDATE_ELEMENT', payload: { elementId: string, bandId: string, props: Partial<TemplateElement> } } |
    { type: 'UPDATE_ELEMENT_STYLE', payload: { elementId: string, bandId: string, style: Partial<ElementStyle> } } |
    { type: 'DELETE_ELEMENT', payload: { elementId: string, bandId: string } } |
    { type: 'DELETE_ELEMENTS', payload: { elementIds: string[], bandId: string } } |
    { type: 'MOVE_ELEMENT', payload: { elementId: string, bandId: string, x: number, y: number } } |
    { type: 'MOVE_ELEMENTS', payload: { deltas: Array<{ elementId: string, bandId: string, x: number, y: number }> } } |
    { type: 'RESIZE_ELEMENT', payload: { elementId: string, bandId: string, x: number, y: number, width: number, height: number } } |
    { type: 'UPDATE_PATH_GEOMETRY', payload: { elementId: string, bandId: string, pathSubpaths: PathSubpath[], x?: number, y?: number, width?: number, height?: number } } |
    { type: 'UNLOCK_PDF_SOURCE_ELEMENTS', payload: { elementIds: string[], bandId: string } } |
    { type: 'REPARENT_ELEMENT', payload: { elementId: string, bandId: string, targetParentId: string, x: number, y: number, index?: number } } |
    { type: 'MOVE_ELEMENT_TO_BAND', payload: { elementId: string, sourceBandId: string, targetBandId: string, x: number, y: number } } |
    { type: 'ADD_ELEMENT_TO_PARENT', payload: { bandId: string, parentId: string, element: TemplateElement } } |
    //=============================================================================
    { type: 'UPDATE_BAND_HEIGHT', payload: { bandId: string, height: number } } |
    { type: 'UPDATE_BAND_START_NEW_PAGE', payload: { bandId: string, startNewPage: boolean } } |
    { type: 'UPDATE_BAND_SPLIT_TYPE', payload: { bandId: string, splitType: Band['splitType'] } } |
    { type: 'UPDATE_BAND_PRINT_WHEN_EXPRESSION', payload: { bandId: string, printWhenExpression: string } } |
    { type: 'UPDATE_BAND_PROPS', payload: { bandId: string, props: Partial<Pick<Band, 'keepWithNext' | 'paragraph'>> } } |
    { type: 'TOGGLE_BAND_ENABLED', payload: { bandId: string } } |
    //=============================================================================
    { type: 'BEGIN_TEXT_INPUT' } |
    { type: 'END_TEXT_INPUT' } |
    //=============================================================================
    { type: 'ADD_BAND', payload: { band: Band } } |
    { type: 'REMOVE_BAND', payload: { bandId: string } } |
    //=============================================================================
    { type: 'ADD_GROUP', payload: { group: ReportGroup } } |
    { type: 'UPDATE_GROUP', payload: { name: string, props: Partial<ReportGroup> } } |
    { type: 'REMOVE_GROUP', payload: { name: string } } |
    //=============================================================================
    { type: 'SET_ZOOM', payload: { zoom: number } } |
    //=============================================================================
    { type: 'TOGGLE_PROPERTY_PANEL' } |
    { type: 'TOGGLE_LAYER_PANEL' } |
    { type: 'TOGGLE_GRID' } |
    { type: 'SET_GRID_SIZE', payload: { sizePt: number } } |
    //=============================================================================
    { type: 'UPDATE_PAGE_SETTINGS', payload: { settings: Partial<PageSettings> } } |
    { type: 'APPLY_PDF_IMPORT', payload: { pageSettings: PageSettings, bands: PdfImportBandContent[], disabledBandTypes: BandType[], nextElementIdCounter: number } } |
    { type: 'APPLY_IMAGE_SLICE', payload: { bandId: string, elementId: string, pieces: TemplateElement[], nextElementIdCounter: number } } |
    //=============================================================================
    { type: 'UPDATE_REPORT_SETTINGS', payload: { settings: Partial<Pick<ReportTemplate, 'name' | 'layoutMode' | 'reflow' | 'titleNewPage' | 'summaryNewPage' | 'summaryWithPageHeaderAndFooter' | 'testDataPath' | 'underlay'>> } } |
    //=============================================================================
    { type: 'LOAD_TEMPLATE', payload: { template: ReportTemplate } } |
    //=============================================================================
    { type: 'SET_DISPLAY_UNIT', payload: { unit: DisplayUnit } } |
    { type: 'SET_DEFAULT_COLOR_MODE', payload: { mode: 'rgb' | 'cmyk' } } |
    //=============================================================================
    { type: 'START_EDITING', payload: { elementId: string } } |
    { type: 'STOP_EDITING', payload: { text: string } } |
    //=============================================================================
    { type: 'PASTE_ELEMENTS', payload: { bandId: string, elements: TemplateElement[] } } |
    //=============================================================================
    { type: 'SET_TABLE_SELECTION', payload: { selection: TableSelection | null } } |
    { type: 'SET_PATH_EDIT', payload: { editing: PathEditing | null } } |
    //=============================================================================
    { type: 'UNDO' } |
    { type: 'REDO' } |
    { type: 'COMMIT_HISTORY' }
    //=============================================================================

// =====================================
// Editor state
// =====================================
export type State = {
    // Template
    template: ReportTemplate,

    // Selection (supports multi-select)
    selectedElementIds: string[],
    selectedBandId: string | null,

    // Inline editing
    editingElementId: string | null,

    // Viewport
    zoom: number,

    // Tool
    activeTool: ToolType,

    // UI panels
    isPropertyPanelVisible: boolean,
    isLayerPanelVisible: boolean,

    // Grid
    isGridEnabled: boolean,
    // Grid/snap spacing in pt (canonical). Shown and edited in the display unit.
    gridSizePt: number,

    // Counter for element ID numbering
    elementIdCounter: number,

    // Display unit
    displayUnit: DisplayUnit,
    /** Account-level default color mode: new elements get their colors in this form */
    defaultColorMode: 'rgb' | 'cmyk',

    // Table-internal selection
    tableSelection: TableSelection | null,

    // Path-internal selection
    pathEditing: PathEditing | null,

    // Undo/redo history
    history: { past: ReportTemplate[], future: ReportTemplate[], baseSnapshot: ReportTemplate | null, textInputActive: boolean }
}

export type TableSelection =
    | { type: 'cell', section: TableSectionKey, row: number, col: number }
    | { type: 'row', section: TableSectionKey, row: number }
    | { type: 'column', col: number }

export type PathEditing = {
    elementId: string,
    bandId: string,
    anchor: { subpathIndex: number, anchorIndex: number, handle: 'point' | 'in' | 'out' } | null
}

// =====================================
// Page size constants
// =====================================
export const PAGE_SIZES: Record<string, { width: number, height: number }> = {
    A0: { width: 2384, height: 3370 },
    A1: { width: 1684, height: 2384 },
    A2: { width: 1191, height: 1684 },
    A3: { width: 842, height: 1191 },
    A4: { width: 595, height: 842 },
    A5: { width: 420, height: 595 },
    A6: { width: 298, height: 420 },
    B4: { width: 729, height: 1032 },
    B5: { width: 516, height: 729 },
    Letter: { width: 612, height: 792 },
    Legal: { width: 612, height: 1008 },
    Tabloid: { width: 792, height: 1224 },
}

// =====================================
// Default element creation
// =====================================
/**
 * Converts the color fields of a newly created element (and its children)
 * to the account's default color mode. Only #hex values convert — print
 * colors and empty optional colors stay untouched. Paste/duplicate
 * flows do not pass through here, so existing artwork keeps its colors.
 */
export function applyDefaultColorMode(element: TemplateElement, mode: 'rgb' | 'cmyk'): TemplateElement {
    if (mode === 'rgb') return element
    const conv = function (color: string): string {
        return color.startsWith('#') ? convertColorToMode(color, 'cmyk') : color
    }
    const convStops = function <T extends { color: string }>(stops: T[]): T[] {
        return stops.map(function (stop) { return { ...stop, color: conv(stop.color) } })
    }
    const convBorderSide = function <T extends { color: string } | null>(side: T): T {
        return side === null ? side : { ...side, color: conv(side.color) }
    }
    const convBorder = function (border: Border): Border {
        return {
            top: convBorderSide(border.top),
            bottom: convBorderSide(border.bottom),
            left: convBorderSide(border.left),
            right: convBorderSide(border.right),
        }
    }
    const convTableStyle = function (style: TableCellStyle): TableCellStyle {
        return {
            ...style,
            backcolorMode: style.backcolorMode ?? (tableBackground(style) === undefined ? 'inherit' : 'solid'),
            backcolor: conv(style.backcolor),
            forecolor: conv(style.forecolor),
            border: convBorder(style.border),
        }
    }
    return {
        ...element,
        style: {
            ...element.style,
            forecolor: conv(element.style.forecolor),
            backcolor: conv(element.style.backcolor),
            border: convBorder(element.style.border),
        },
        lineColor: conv(element.lineColor),
        shapeFillColor: conv(element.shapeFillColor),
        shapeGradient: { ...element.shapeGradient, stops: convStops(element.shapeGradient.stops) },
        stroke: conv(element.stroke),
        pathFillColor: conv(element.pathFillColor),
        pathGradient: { ...element.pathGradient, stops: convStops(element.pathGradient.stops) },
        mathColor: conv(element.mathColor),
        formFieldBorderColor: conv(element.formFieldBorderColor),
        formFieldBackgroundColor: conv(element.formFieldBackgroundColor),
        crosstabBorderColor: conv(element.crosstabBorderColor),
        tableCellStyle: element.kind === 'tableCell' || element.kind === 'tableColumn'
            ? convTableStyle(element.tableCellStyle) : element.tableCellStyle,
        tableColumns: element.tableColumns.map(function (column) {
            return { ...column, style: convTableStyle(column.style) }
        }),
        children: element.children.map(function (child) { return applyDefaultColorMode(child, mode) }),
    }
}

// =====================================
// Initial state.
// =====================================
export function defaultState(): State {
    return {
        template: createDefaultTemplate(),
        selectedElementIds: [],
        selectedBandId: null,
        editingElementId: null,
        zoom: 1.0,
        activeTool: 'select',
        isPropertyPanelVisible: true,
        isLayerPanelVisible: true,
        isGridEnabled: false,
        gridSizePt: UnitUtils.mmToPt(5),
        elementIdCounter: 1,
        displayUnit: 'mm',
        defaultColorMode: 'rgb',
        tableSelection: null,
        pathEditing: null,
        history: { past: [], future: [], baseSnapshot: null, textInputActive: false }
    }
}

// =====================================
// Band labels.
// =====================================
export function getBandLabel(bandType: BandType): string {
    switch (bandType) {
        case 'background': return 'Background'
        case 'draft': return 'Draft'
        case 'title': return 'Title'
        case 'pageHeader': return 'Page Header'
        case 'columnHeader': return 'Column Header'
        case 'groupHeader': return 'Group Header'
        case 'detail': return 'Detail'
        case 'groupFooter': return 'Group Footer'
        case 'columnFooter': return 'Column Footer'
        case 'pageFooter': return 'Page Footer'
        case 'lastPageFooter': return 'Last Page Footer'
        case 'summary': return 'Summary'
        case 'noData': return 'No Data'
    }
}

// =====================================
// Band display labels; group bands include the group name.
// =====================================
export function getBandDisplayLabel(band: Band): string {
    if ((band.type === 'groupHeader' || band.type === 'groupFooter') && band.groupName !== undefined) {
        return getBandLabel(band.type) + ' (' + band.groupName + ')'
    }
    return getBandLabel(band.type)
}

// =====================================
// Band colors.
// =====================================
export function getBandColor(bandType: BandType): string {
    switch (bandType) {
        case 'background': return '#E0E0E0'
        case 'draft': return '#E0CCF5'
        case 'title': return '#B3D9FF'
        case 'pageHeader': return '#B3FFB3'
        case 'columnHeader': return '#B3FFFF'
        case 'groupHeader': return '#FFD9B3'
        case 'detail': return '#FFFFB3'
        case 'groupFooter': return '#FFD9B3'
        case 'columnFooter': return '#B3FFFF'
        case 'pageFooter': return '#B3FFB3'
        case 'lastPageFooter': return '#8FD98F'
        case 'summary': return '#D9B3FF'
        case 'noData': return '#FFB3B3'
    }
}

// =====================================
// Element ID counter.
// =====================================

function collectMaxElementId(elements: TemplateElement[], current: number): number {
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i]
        if (el.id.startsWith('el_')) {
            const n = parseInt(el.id.substring(3), 10)
            if (n >= current) current = n + 1
        }
        current = collectMaxElementId(el.children, current)
    }
    return current
}

export function computeElementIdCounter(template: ReportTemplate): number {
    let counter = 1
    for (let i = 0; i < template.bands.length; i++) {
        counter = collectMaxElementId(template.bands[i].elements, counter)
    }
    return counter
}

// =====================================
// Tree operation helpers.
// =====================================

// Find an element by ID in a tree.
export function findElementInTree(elements: TemplateElement[], id: string): TemplateElement | undefined {
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i]
        if (el.id === id) return el
        const found = findElementInTree(el.children, id)
        if (found !== undefined) return found
    }
    return undefined
}

// Update element properties in a tree while preserving reference equality.
export function updateElementInTree(
    elements: TemplateElement[], id: string, props: Partial<TemplateElement>
): TemplateElement[] {
    let changed = false
    const result: TemplateElement[] = new Array(elements.length)
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i]
        if (el.id === id) {
            result[i] = { ...el, ...props }
            changed = true
        } else {
            const newChildren = updateElementInTree(el.children, id, props)
            if (newChildren !== el.children) {
                result[i] = { ...el, children: newChildren }
                changed = true
            } else {
                result[i] = el
            }
        }
    }
    return changed ? result : elements
}

// Update element style in a tree while preserving reference equality.
export function updateElementStyleInTree(
    elements: TemplateElement[], id: string, style: Partial<ElementStyle>
): TemplateElement[] {
    let changed = false
    const result: TemplateElement[] = new Array(elements.length)
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i]
        if (el.id === id) {
            result[i] = { ...el, style: { ...el.style, ...style } }
            changed = true
        } else {
            const newChildren = updateElementStyleInTree(el.children, id, style)
            if (newChildren !== el.children) {
                result[i] = { ...el, children: newChildren }
                changed = true
            } else {
                result[i] = el
            }
        }
    }
    return changed ? result : elements
}

// Table internal elements cannot be deleted individually; delete the table instead.
const TABLE_INTERNAL_KINDS: Set<ElementKind> = new Set([
    'tableColumnFrame', 'tableColumn', 'tableRowFrame', 'tableRow', 'tableCell'
])

// Delete an element from the tree and promote children to the parent level with adjusted coordinates.
export function deleteElementFromTree(elements: TemplateElement[], id: string): TemplateElement[] {
    let changed = false
    const result: TemplateElement[] = []
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i]
        if (el.id === id) {
            // Do not allow individual deletion of table internal elements.
            if (TABLE_INTERNAL_KINDS.has(el.kind)) {
                result.push(el)
                continue
            }
            // Promote children to the parent level with adjusted coordinates.
            for (let j = 0; j < el.children.length; j++) {
                const child = el.children[j]
                result.push({ ...child, x: child.x + el.x, y: child.y + el.y })
            }
            changed = true
        } else {
            const newChildren = deleteElementFromTree(el.children, id)
            if (newChildren !== el.children) {
                result.push({ ...el, children: newChildren })
                changed = true
            } else {
                result.push(el)
            }
        }
    }
    return changed ? result : elements
}

// Remove an element from the tree for reparenting while preserving children.
export function removeElementFromTree(
    elements: TemplateElement[], id: string
): [TemplateElement[], TemplateElement | undefined] {
    let removed: TemplateElement | undefined = undefined
    const result: TemplateElement[] = []
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i]
        if (el.id === id) {
            removed = el
        } else {
            const [newChildren, found] = removeElementFromTree(el.children, id)
            if (found !== undefined) {
                removed = found
                result.push({ ...el, children: newChildren })
            } else {
                result.push(el)
            }
        }
    }
    return removed !== undefined ? [result, removed] : [elements, undefined]
}

// Add a child to the parent element.
export function addElementToParentInTree(
    elements: TemplateElement[], parentId: string, child: TemplateElement
): TemplateElement[] {
    let changed = false
    const result: TemplateElement[] = new Array(elements.length)
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i]
        if (el.id === parentId) {
            result[i] = { ...el, children: [...el.children, child] }
            changed = true
        } else {
            const newChildren = addElementToParentInTree(el.children, parentId, child)
            if (newChildren !== el.children) {
                result[i] = { ...el, children: newChildren }
                changed = true
            } else {
                result[i] = el
            }
        }
    }
    return changed ? result : elements
}

// Insert a child at a specific parent children index recursively while preserving reference equality.
export function addElementToParentInTreeAt(
    elements: TemplateElement[], parentId: string, child: TemplateElement, index: number
): TemplateElement[] {
    let changed = false
    const result: TemplateElement[] = new Array(elements.length)
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i]
        if (el.id === parentId) {
            const newChildren = el.children.slice()
            newChildren.splice(index, 0, child)
            result[i] = { ...el, children: newChildren }
            changed = true
        } else {
            const newChildren = addElementToParentInTreeAt(el.children, parentId, child, index)
            if (newChildren !== el.children) {
                result[i] = { ...el, children: newChildren }
                changed = true
            } else {
                result[i] = el
            }
        }
    }
    return changed ? result : elements
}

// Find the parent element.
export function findParentElement(
    elements: TemplateElement[], id: string
): TemplateElement | undefined {
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i]
        for (let j = 0; j < el.children.length; j++) {
            if (el.children[j].id === id) return el
        }
        const found = findParentElement(el.children, id)
        if (found !== undefined) return found
    }
    return undefined
}

// Get the absolute element position by accumulating parent coordinates.
export function getElementAbsolutePosition(
    elements: TemplateElement[], id: string
): { x: number, y: number } | undefined {
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i]
        if (el.id === id) return { x: el.x, y: el.y }
        const found = getElementAbsolutePosition(el.children, id)
        if (found !== undefined) return { x: el.x + found.x, y: el.y + found.y }
    }
    return undefined
}

// Find the deepest frame containing the specified rectangle.
export function findContainingFrame(
    elements: TemplateElement[],
    absX: number, absY: number, w: number, h: number,
    excludeId: string,
    offsetX: number, offsetY: number
): { frameId: string, relX: number, relY: number } | undefined {
    // Search backward to prefer higher Z-order elements.
    for (let i = elements.length - 1; i >= 0; i--) {
        const el = elements[i]
        if (el.id === excludeId) continue
        if (el.kind !== 'frame') continue

        const frameAbsX = offsetX + el.x
        const frameAbsY = offsetY + el.y

        // Check whether the element is fully contained in the frame.
        if (absX >= frameAbsX && absY >= frameAbsY &&
            absX + w <= frameAbsX + el.width && absY + h <= frameAbsY + el.height) {
            // Search deeper frames.
            const deeper = findContainingFrame(
                el.children, absX, absY, w, h, excludeId, frameAbsX, frameAbsY
            )
            if (deeper !== undefined) return deeper
            return {
                frameId: el.id,
                relX: absX - frameAbsX,
                relY: absY - frameAbsY
            }
        }
    }
    return undefined
}

// =====================================
// Get the selected element for single selection only.
// =====================================
export function getSelectedElement(state: State): TemplateElement | undefined {
    if (state.selectedElementIds.length !== 1 || state.selectedBandId === null) return undefined
    const band = state.template.bands.find(b => b.id === state.selectedBandId)
    if (band === undefined) return undefined
    return findElementInTree(band.elements, state.selectedElementIds[0])
}

// =====================================
// Reducer.
// =====================================
export function hasLockedPdfSource(element: TemplateElement): boolean {
    if (element.pdfSourceLocked) return true
    for (let i = 0; i < element.children.length; i++) {
        if (hasLockedPdfSource(element.children[i]!)) return true
    }
    return false
}

function lockedElementInBand(state: State, bandId: string, elementId: string): boolean {
    const band = state.template.bands.find(function (candidate) { return candidate.id === bandId })
    if (band === undefined) return false
    const element = findElementInTree(band.elements, elementId)
    return element !== undefined && hasLockedPdfSource(element)
}

function actionMutatesLockedPdfSource(state: State, action: ActionType): boolean {
    switch (action.type) {
        case 'UPDATE_ELEMENT':
        case 'UPDATE_ELEMENT_STYLE':
        case 'UPDATE_PATH_GEOMETRY':
        case 'DELETE_ELEMENT':
        case 'MOVE_ELEMENT':
        case 'RESIZE_ELEMENT':
        case 'REPARENT_ELEMENT':
            return lockedElementInBand(state, action.payload.bandId, action.payload.elementId)
        case 'MOVE_ELEMENT_TO_BAND':
            return lockedElementInBand(state, action.payload.sourceBandId, action.payload.elementId)
        case 'DELETE_ELEMENTS':
            for (let i = 0; i < action.payload.elementIds.length; i++) {
                if (lockedElementInBand(state, action.payload.bandId, action.payload.elementIds[i]!)) return true
            }
            return false
        case 'MOVE_ELEMENTS':
            for (let i = 0; i < action.payload.deltas.length; i++) {
                const delta = action.payload.deltas[i]!
                if (lockedElementInBand(state, delta.bandId, delta.elementId)) return true
            }
            return false
        case 'APPLY_IMAGE_SLICE':
            return lockedElementInBand(state, action.payload.bandId, action.payload.elementId)
        case 'START_EDITING':
            return state.selectedBandId !== null && lockedElementInBand(state, state.selectedBandId, action.payload.elementId)
        case 'SET_PATH_EDIT':
            return action.payload.editing !== null
                && lockedElementInBand(state, action.payload.editing.bandId, action.payload.editing.elementId)
        default:
            return false
    }
}

function unlockPdfSourceTree(element: TemplateElement, selectedIds: ReadonlySet<string>, parentSelected: boolean): TemplateElement {
    const selected = parentSelected || selectedIds.has(element.id)
    let next = element
    if (selected && element.pdfSourceLocked) {
        let importedPdfRenderState = element.importedPdfRenderState
        let pathSubpaths = element.pathSubpaths
        if (importedPdfRenderState !== null && importedPdfRenderState.common.pdfPaint !== undefined) {
            const commonWithoutPaint = { ...importedPdfRenderState.common }
            delete commonWithoutPaint.pdfPaint
            importedPdfRenderState = { ...importedPdfRenderState, common: commonWithoutPaint }
        }
        const source = importedPdfRenderState?.path?.pdfSourceVector
        if (element.kind === 'path' && source !== undefined) {
            const materialized = materializePdfSourceVector(source)
            pathSubpaths = pathArraysToSubpaths(materialized.commands, materialized.coords)
            const ordinaryPathState = { ...importedPdfRenderState!.path! }
            delete ordinaryPathState.pdfSourceVector
            importedPdfRenderState = { ...importedPdfRenderState!, path: ordinaryPathState }
        }
        next = { ...element, pdfSourceLocked: false, pathSubpaths, importedPdfRenderState }
    }
    if (element.children.length === 0) return next
    let childrenChanged = false
    const children = element.children.map(function (child) {
        const unlocked = unlockPdfSourceTree(child, selectedIds, selected)
        if (unlocked !== child) childrenChanged = true
        return unlocked
    })
    if (!childrenChanged) return next
    let frameState = next.importedPdfRenderState
    if (frameState?.frame?.pdfForm?.paintScope !== undefined) {
        const pdfFormWithoutScope = { ...frameState.frame.pdfForm }
        delete pdfFormWithoutScope.paintScope
        frameState = { ...frameState, frame: { ...frameState.frame, pdfForm: pdfFormWithoutScope } }
    }
    return { ...next, children, importedPdfRenderState: frameState }
}

export function reducer(state: State, action: ActionType): State {
    if (actionMutatesLockedPdfSource(state, action)) return state
    const next = reducerCore(state, action)
    if (next.template === state.template) return next

    // Apply parent fit settings: fitParentHorizontal and fitParentVertical.
    // For all changed template bands, make fit-enabled children follow the parent content area.
    let changed = false
    const bands = next.template.bands.map(function (band) {
        const fitted = applyParentFitToBandElements(band.elements)
        if (fitted === band.elements) return band
        changed = true
        return { ...band, elements: fitted }
    })
    if (!changed) return next
    return { ...next, template: { ...next.template, bands } }
}

function reducerCore(state: State, action: ActionType): State {
    switch (action.type) {
        //=============================================================================
        case 'SELECT_ELEMENT': return {
            ...state,
            selectedElementIds: [action.payload.elementId],
            selectedBandId: action.payload.bandId,
            tableSelection: null,
            pathEditing: null,
        }
        case 'SELECT_BAND': return {
            ...state,
            selectedElementIds: [],
            selectedBandId: action.payload.bandId,
            tableSelection: null,
            pathEditing: null,
        }
        case 'DESELECT_ALL': return {
            ...state,
            selectedElementIds: [],
            selectedBandId: null,
            tableSelection: null,
            pathEditing: null,
        }
        case 'TOGGLE_ELEMENT_SELECTION': {
            const { elementId, bandId } = action.payload
            // Switch selection instead of toggling elements from another band.
            if (state.selectedBandId !== null && state.selectedBandId !== bandId) {
                return { ...state, selectedElementIds: [elementId], selectedBandId: bandId, tableSelection: null, pathEditing: null }
            }
            const idx = state.selectedElementIds.indexOf(elementId)
            if (idx >= 0) {
                const next = state.selectedElementIds.filter((_, i) => i !== idx)
                return { ...state, selectedElementIds: next, selectedBandId: next.length > 0 ? bandId : null, tableSelection: null, pathEditing: null }
            }
            return { ...state, selectedElementIds: [...state.selectedElementIds, elementId], selectedBandId: bandId, tableSelection: null, pathEditing: null }
        }
        case 'SELECT_ELEMENTS': return {
            ...state,
            selectedElementIds: action.payload.elementIds,
            selectedBandId: action.payload.elementIds.length > 0 ? action.payload.bandId : state.selectedBandId,
            tableSelection: null,
            pathEditing: null,
        }
        //=============================================================================
        case 'SET_ACTIVE_TOOL': return {
            ...state,
            activeTool: action.payload.tool
        }
        //=============================================================================
        case 'ADD_ELEMENT': {
            const { bandId } = action.payload
            const element = applyDefaultColorMode(action.payload.element, state.defaultColorMode)
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: state.template.bands.map(band => {
                        if (band.id !== bandId) return band
                        // Automatically make the element a child when it fits fully inside a frame.
                        const frame = findContainingFrame(
                            band.elements, element.x, element.y, element.width, element.height, '', 0, 0
                        )
                        if (frame !== undefined) {
                            const childElement = { ...element, x: frame.relX, y: frame.relY }
                            return { ...band, elements: addElementToParentInTree(band.elements, frame.frameId, childElement) }
                        }
                        return { ...band, elements: [...band.elements, element] }
                    })
                },
                selectedElementIds: [element.id],
                selectedBandId: bandId,
                activeTool: 'select',
                elementIdCounter: state.elementIdCounter + 1
            }
        }
        case 'UPDATE_ELEMENT': return {
            ...state,
            template: {
                ...state.template,
                bands: state.template.bands.map(band =>
                    band.id !== action.payload.bandId ? band : {
                        ...band,
                        elements: updateElementInTree(band.elements, action.payload.elementId, action.payload.props)
                    }
                )
            }
        }
        case 'UPDATE_ELEMENT_STYLE': return {
            ...state,
            template: {
                ...state.template,
                bands: state.template.bands.map(band =>
                    band.id !== action.payload.bandId ? band : {
                        ...band,
                        elements: updateElementStyleInTree(band.elements, action.payload.elementId, action.payload.style)
                    }
                )
            }
        }
        case 'UPDATE_PATH_GEOMETRY': {
            const props: Partial<TemplateElement> = { pathSubpaths: action.payload.pathSubpaths }
            if (action.payload.x !== undefined) props.x = action.payload.x
            if (action.payload.y !== undefined) props.y = action.payload.y
            if (action.payload.width !== undefined) props.width = action.payload.width
            if (action.payload.height !== undefined) props.height = action.payload.height
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: state.template.bands.map(band =>
                        band.id !== action.payload.bandId ? band : {
                            ...band,
                            elements: updateElementInTree(band.elements, action.payload.elementId, props)
                        }
                    )
                }
            }
        }
        case 'UNLOCK_PDF_SOURCE_ELEMENTS': {
            const selectedIds = new Set(action.payload.elementIds)
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: state.template.bands.map(function (band) {
                        if (band.id !== action.payload.bandId) return band
                        let changed = false
                        const elements = band.elements.map(function (element) {
                            const unlocked = unlockPdfSourceTree(element, selectedIds, false)
                            if (unlocked !== element) changed = true
                            return unlocked
                        })
                        return changed ? { ...band, elements } : band
                    }),
                },
                pathEditing: null,
            }
        }
        case 'DELETE_ELEMENT': return {
            ...state,
            template: {
                ...state.template,
                bands: state.template.bands.map(band =>
                    band.id !== action.payload.bandId ? band : {
                        ...band,
                        elements: deleteElementFromTree(band.elements, action.payload.elementId)
                    }
                )
            },
            selectedElementIds: [],
            selectedBandId: null,
            pathEditing: null
        }
        case 'DELETE_ELEMENTS': {
            const { elementIds, bandId } = action.payload
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: state.template.bands.map(band => {
                        if (band.id !== bandId) return band
                        let elements = band.elements
                        for (let i = 0; i < elementIds.length; i++) {
                            elements = deleteElementFromTree(elements, elementIds[i])
                        }
                        return { ...band, elements }
                    })
                },
                selectedElementIds: [],
                selectedBandId: null,
                pathEditing: null
            }
        }
        case 'PASTE_ELEMENTS': {
            const { bandId, elements } = action.payload
            let counter = state.elementIdCounter
            function reassignIds(els: TemplateElement[]): void {
                for (let i = 0; i < els.length; i++) {
                    const el = els[i]
                    el.id = `el_${counter++}`
                    reassignIds(el.children)
                }
            }
            // Clipboard JSON follows the same recursive input contract as a report.
            const newElements = elements.map(normalizeElement)
            reassignIds(newElements)
            const newIds = newElements.map(function (el) { return el.id })
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: state.template.bands.map(function (band) {
                        if (band.id !== bandId) return band
                        return { ...band, elements: band.elements.concat(newElements) }
                    })
                },
                selectedElementIds: newIds,
                selectedBandId: bandId,
                elementIdCounter: counter
            }
        }
        case 'MOVE_ELEMENT': return {
            ...state,
            template: {
                ...state.template,
                bands: state.template.bands.map(band =>
                    band.id !== action.payload.bandId ? band : {
                        ...band,
                        elements: updateElementInTree(band.elements, action.payload.elementId, {
                            x: action.payload.x, y: action.payload.y
                        })
                    }
                )
            }
        }
        case 'RESIZE_ELEMENT': {
            const current = findElementInTree(
                state.template.bands.find(function (band) { return band.id === action.payload.bandId })?.elements ?? [],
                action.payload.elementId,
            )
            const scaledPath = current !== undefined && current.kind === 'path'
                ? scalePathSubpaths(current.pathSubpaths, current.width, current.height, action.payload.width, action.payload.height)
                : undefined
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: state.template.bands.map(band =>
                        band.id !== action.payload.bandId ? band : {
                            ...band,
                            elements: updateElementInTree(band.elements, action.payload.elementId, {
                                x: action.payload.x, y: action.payload.y,
                                width: action.payload.width, height: action.payload.height,
                                ...(scaledPath !== undefined ? { pathSubpaths: scaledPath } : {}),
                            })
                        }
                    )
                }
            }
        }
        case 'MOVE_ELEMENTS': {
            const { deltas } = action.payload
            const bandUpdates = new Map<string, Array<{ elementId: string, x: number, y: number }>>()
            for (let i = 0; i < deltas.length; i++) {
                const d = deltas[i]
                let arr = bandUpdates.get(d.bandId)
                if (arr === undefined) { arr = []; bandUpdates.set(d.bandId, arr) }
                arr.push({ elementId: d.elementId, x: d.x, y: d.y })
            }
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: state.template.bands.map(band => {
                        const updates = bandUpdates.get(band.id)
                        if (updates === undefined) return band
                        let elements = band.elements
                        for (let i = 0; i < updates.length; i++) {
                            elements = updateElementInTree(elements, updates[i].elementId, {
                                x: updates[i].x, y: updates[i].y
                            })
                        }
                        return { ...band, elements }
                    })
                }
            }
        }
        case 'REPARENT_ELEMENT': {
            const { elementId, bandId, targetParentId, x, y, index } = action.payload
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: state.template.bands.map(band => {
                        if (band.id !== bandId) return band
                        const [removed, element] = removeElementFromTree(band.elements, elementId)
                        if (element === undefined) return band
                        const movedElement = { ...element, x, y }
                        // Empty targetParentId places the element directly under the band.
                        if (targetParentId === '') {
                            if (index !== undefined) {
                                const newElements = removed.slice()
                                newElements.splice(index, 0, movedElement)
                                return { ...band, elements: newElements }
                            }
                            return { ...band, elements: [...removed, movedElement] }
                        }
                        if (index !== undefined) {
                            return { ...band, elements: addElementToParentInTreeAt(removed, targetParentId, movedElement, index) }
                        }
                        return { ...band, elements: addElementToParentInTree(removed, targetParentId, movedElement) }
                    })
                }
            }
        }
        case 'MOVE_ELEMENT_TO_BAND': {
            const { elementId, sourceBandId, targetBandId, x, y } = action.payload
            let movedElement: TemplateElement | undefined
            const newBands = state.template.bands.map(function (band) {
                if (band.id === sourceBandId) {
                    const [removed, element] = removeElementFromTree(band.elements, elementId)
                    if (element === undefined) return band
                    movedElement = { ...element, x, y }
                    return { ...band, elements: removed }
                }
                return band
            })
            if (movedElement === undefined) return state
            const el = movedElement
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: newBands.map(function (band) {
                        if (band.id !== targetBandId) return band
                        return { ...band, elements: [...band.elements, el] }
                    })
                },
                selectedBandId: targetBandId,
            }
        }
        case 'ADD_ELEMENT_TO_PARENT': return {
            ...state,
            template: {
                ...state.template,
                bands: state.template.bands.map(band =>
                    band.id !== action.payload.bandId ? band : {
                        ...band,
                        elements: addElementToParentInTree(band.elements, action.payload.parentId, applyDefaultColorMode(action.payload.element, state.defaultColorMode))
                    }
                )
            },
            selectedElementIds: [action.payload.element.id],
            selectedBandId: action.payload.bandId,
            activeTool: 'select',
            elementIdCounter: state.elementIdCounter + 1
        }
        //=============================================================================
        case 'UPDATE_BAND_HEIGHT': {
            const { bandId, height } = action.payload
            const ps = state.template.pageSettings
            const ph = ps.height - ps.marginTop - ps.marginBottom
            const bands = state.template.bands

            // Target band index.
            const targetIdx = bands.findIndex(b => b.id === bandId)

            // Set the target band height and absorb overflow from lower bands.
            const newBands = bands.slice()
            newBands[targetIdx] = { ...newBands[targetIdx], height }

            // Background is an independent page overlay. Its height neither
            // consumes vertical band flow nor shrinks a following band.
            if (newBands[targetIdx]!.type === 'background') {
                return {
                    ...state,
                    template: { ...state.template, bands: newBands }
                }
            }

            // Calculate total height using only enabled flow bands because
            // disabled bands and the background overlay are not in canvas flow.
            let total = 0
            for (let i = 0; i < newBands.length; i++) {
                if (newBands[i].enabled && newBands[i].type !== 'background') total += newBands[i].height
            }
            let excess = total - ph

            // Only the immediately following enabled band absorbs overflow.
            if (excess > 0) {
                for (let i = targetIdx + 1; i < newBands.length; i++) {
                    if (!newBands[i].enabled) continue
                    const shrink = Math.min(newBands[i].height, excess)
                    newBands[i] = { ...newBands[i], height: newBands[i].height - shrink }
                    excess -= shrink
                    break
                }
            }

            // If the next band cannot absorb the overflow, suppress the target band itself.
            if (excess > 0) {
                newBands[targetIdx] = { ...newBands[targetIdx], height: height - excess }
            }

            return {
                ...state,
                template: { ...state.template, bands: newBands }
            }
        }
        case 'UPDATE_BAND_START_NEW_PAGE': {
            const { bandId, startNewPage } = action.payload
            const bands = state.template.bands.map(function (band) {
                if (band.id !== bandId) return band
                return { ...band, startNewPage }
            })
            return {
                ...state,
                template: syncLegacyReportFlags({ ...state.template, bands })
            }
        }
        case 'UPDATE_BAND_SPLIT_TYPE': {
            const { bandId, splitType } = action.payload
            const bands = state.template.bands.map(function (b) {
                if (b.id !== bandId) return b
                return { ...b, splitType }
            })
            return { ...state, template: { ...state.template, bands } }
        }
        case 'UPDATE_BAND_PRINT_WHEN_EXPRESSION': {
            const { bandId, printWhenExpression } = action.payload
            const bands = state.template.bands.map(function (band) {
                if (band.id !== bandId) return band
                return { ...band, printWhenExpression }
            })
            return { ...state, template: { ...state.template, bands } }
        }
        case 'UPDATE_BAND_PROPS': {
            const { bandId, props } = action.payload
            const bands = state.template.bands.map(function (band) {
                if (band.id !== bandId) return band
                return { ...band, ...props }
            })
            return { ...state, template: { ...state.template, bands } }
        }
        case 'TOGGLE_BAND_ENABLED': {
            const { bandId } = action.payload
            const bands = state.template.bands.map(function (b) {
                if (b.id !== bandId) return b
                return { ...b, enabled: !b.enabled }
            })
            return { ...state, template: { ...state.template, bands } }
        }
        case 'ADD_BAND': return {
            ...state,
            template: {
                ...state.template,
                bands: [...state.template.bands, action.payload.band]
            }
        }
        case 'REMOVE_BAND': return {
            ...state,
            template: {
                ...state.template,
                bands: state.template.bands.filter(band => band.id !== action.payload.bandId)
            },
            selectedBandId: state.selectedBandId === action.payload.bandId ? null : state.selectedBandId,
            selectedElementIds: state.selectedBandId === action.payload.bandId ? [] : state.selectedElementIds
        }
        //=============================================================================
        case 'ADD_GROUP': {
            const { group } = action.payload
            // Do not add duplicate group names.
            if (state.template.groups.some(function (g) { return g.name === group.name })) return state
            const headerBand: Band = {
                id: 'band_groupHeader_' + group.name,
                type: 'groupHeader',
                groupName: group.name,
                height: 30,
                startNewPage: false,
                splitType: 'Stretch',
                elements: [],
                printWhenExpression: '',
                enabled: true,
            }
            const footerBand: Band = {
                id: 'band_groupFooter_' + group.name,
                type: 'groupFooter',
                groupName: group.name,
                height: 30,
                startNewPage: false,
                splitType: 'Stretch',
                elements: [],
                printWhenExpression: '',
                enabled: true,
            }
            // New groups are innermost; insert the header before the first detail and the footer after the last detail.
            const bands = state.template.bands
            let firstDetailIdx = bands.findIndex(function (b) { return b.type === 'detail' })
            if (firstDetailIdx === -1) firstDetailIdx = bands.length
            let lastDetailIdx = -1
            for (let i = 0; i < bands.length; i++) {
                if (bands[i].type === 'detail') lastDetailIdx = i
            }
            const newBands = bands.slice()
            newBands.splice(firstDetailIdx, 0, headerBand)
            // Inserting the header shifts the detail position by one.
            const footerInsertIdx = lastDetailIdx === -1 ? firstDetailIdx + 1 : lastDetailIdx + 2
            newBands.splice(footerInsertIdx, 0, footerBand)
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: newBands,
                    groups: [...state.template.groups, group],
                },
                selectedBandId: headerBand.id,
                selectedElementIds: [],
            }
        }
        case 'UPDATE_GROUP': {
            const { name, props } = action.payload
            const target = state.template.groups.find(function (g) { return g.name === name })
            if (target === undefined) return state
            const newName = props.name !== undefined ? props.name : name
            // Ignore renames that collide with an existing group name.
            if (newName !== name && state.template.groups.some(function (g) { return g.name === newName })) return state
            const groups = state.template.groups.map(function (g) {
                if (g.name !== name) return g
                return { ...g, ...props }
            })
            const bands = newName === name ? state.template.bands : state.template.bands.map(function (b) {
                if (b.groupName !== name) return b
                return { ...b, groupName: newName }
            })
            return { ...state, template: { ...state.template, groups, bands } }
        }
        case 'REMOVE_GROUP': {
            const { name } = action.payload
            const removedBandIds = new Set<string>()
            const bands = state.template.bands.filter(function (b) {
                if (b.groupName === name) { removedBandIds.add(b.id); return false }
                return true
            })
            const groups = state.template.groups.filter(function (g) { return g.name !== name })
            const selectionRemoved = state.selectedBandId !== null && removedBandIds.has(state.selectedBandId)
            return {
                ...state,
                template: { ...state.template, bands, groups },
                selectedBandId: selectionRemoved ? null : state.selectedBandId,
                selectedElementIds: selectionRemoved ? [] : state.selectedElementIds,
            }
        }
        //=============================================================================
        case 'SET_ZOOM': return {
            ...state,
            zoom: action.payload.zoom
        }
        //=============================================================================
        case 'TOGGLE_PROPERTY_PANEL': return {
            ...state,
            isPropertyPanelVisible: !state.isPropertyPanelVisible
        }
        case 'TOGGLE_LAYER_PANEL': return {
            ...state,
            isLayerPanelVisible: !state.isLayerPanelVisible
        }
        case 'TOGGLE_GRID': return {
            ...state,
            isGridEnabled: !state.isGridEnabled
        }
        case 'SET_GRID_SIZE': {
            // Ignore non-positive/invalid sizes so snapping never divides by zero.
            const sizePt = action.payload.sizePt
            if (!Number.isFinite(sizePt) || sizePt <= 0) {
                return state
            }
            return { ...state, gridSizePt: sizePt }
        }
        //=============================================================================
        case 'UPDATE_PAGE_SETTINGS': return {
            ...state,
            template: {
                ...state.template,
                pageSettings: { ...state.template.pageSettings, ...action.payload.settings }
            }
        }
        case 'APPLY_IMAGE_SLICE': {
            // Replaces an image element (possibly nested in a frame) with its
            // slice pieces in place; one undoable unit restores the original
            const pieces = action.payload.pieces
            const bands = state.template.bands.map(function (band) {
                if (band.id !== action.payload.bandId) return band
                const elements = replaceElementWithElements(band.elements, action.payload.elementId, pieces)
                return elements === band.elements ? band : { ...band, elements }
            })
            return {
                ...state,
                template: { ...state.template, bands },
                selectedElementIds: pieces.map(function (piece) { return piece.id }),
                selectedBandId: action.payload.bandId,
                editingElementId: null,
                elementIdCounter: Math.max(state.elementIdCounter, action.payload.nextElementIdCounter),
                pathEditing: null,
                tableSelection: null,
            }
        }
        //=============================================================================
        case 'APPLY_PDF_IMPORT': {
            const pageSettings = action.payload.pageSettings
            let bands = state.template.bands
            for (let i = 0; i < action.payload.bands.length; i++) {
                const content = action.payload.bands[i]!
                const existing = bands.find(function (band) { return band.type === content.type })
                if (existing !== undefined) {
                    bands = bands.map(function (band) {
                        if (band !== existing) return band
                        return {
                            ...band,
                            height: content.height,
                            enabled: true,
                            elements: band.elements.concat(content.elements),
                        }
                    })
                } else {
                    const created: Band = {
                        id: 'band_' + content.type,
                        type: content.type,
                        height: content.height,
                        startNewPage: false,
                        splitType: 'Stretch',
                        elements: content.elements,
                        printWhenExpression: '',
                        enabled: true,
                    }
                    bands = insertBandInOrder(bands, created)
                }
            }
            // A band-assignment import disables the bands the user left out
            // of the assignment so only the assigned bands remain active
            for (let i = 0; i < action.payload.disabledBandTypes.length; i++) {
                const disabledType = action.payload.disabledBandTypes[i]!
                bands = bands.map(function (band) {
                    if (band.type !== disabledType || !band.enabled) return band
                    return { ...band, enabled: false }
                })
            }
            return {
                ...state,
                template: {
                    ...state.template,
                    pageSettings,
                    bands,
                },
                selectedBandId: null,
                selectedElementIds: [],
                editingElementId: null,
                elementIdCounter: Math.max(state.elementIdCounter, action.payload.nextElementIdCounter),
                activeTool: 'select',
                pathEditing: null,
                tableSelection: null,
            }
        }
        //=============================================================================
        case 'UPDATE_REPORT_SETTINGS': {
            let template: ReportTemplate = {
                ...state.template,
                ...action.payload.settings
            }
            if (typeof action.payload.settings.titleNewPage === 'boolean') {
                template = {
                    ...template,
                    bands: template.bands.map(function (band) {
                        if (band.type !== 'title') return band
                        return { ...band, startNewPage: action.payload.settings.titleNewPage! }
                    })
                }
            }
            if (typeof action.payload.settings.summaryNewPage === 'boolean') {
                template = {
                    ...template,
                    bands: template.bands.map(function (band) {
                        if (band.type !== 'summary') return band
                        return { ...band, startNewPage: action.payload.settings.summaryNewPage! }
                    })
                }
            }
            return {
                ...state,
                template: syncLegacyReportFlags(template)
            }
        }
        //=============================================================================
        case 'LOAD_TEMPLATE': {
            const loadedTemplate = normalizeTemplate(action.payload.template)
            return {
                ...state,
                template: loadedTemplate,
                selectedElementIds: [],
                selectedBandId: null,
                elementIdCounter: computeElementIdCounter(loadedTemplate)
            }
        }
        //=============================================================================
        case 'SET_DISPLAY_UNIT': return {
            ...state,
            displayUnit: action.payload.unit
        }

        case 'SET_DEFAULT_COLOR_MODE': return {
            ...state,
            defaultColorMode: action.payload.mode
        }
        //=============================================================================
        case 'SET_TABLE_SELECTION': return {
            ...state,
            tableSelection: action.payload.selection
        }
        case 'SET_PATH_EDIT': return {
            ...state,
            pathEditing: action.payload.editing,
            tableSelection: action.payload.editing === null ? state.tableSelection : null
        }
        //=============================================================================
        case 'START_EDITING': return {
            ...state,
            editingElementId: action.payload.elementId
        }
        case 'STOP_EDITING': {
            if (state.editingElementId === null || state.selectedBandId === null) {
                return { ...state, editingElementId: null }
            }
            const editId = state.editingElementId
            const band = state.template.bands.find(b => b.id === state.selectedBandId)
            if (band === undefined) return { ...state, editingElementId: null }
            const el = findElementInTree(band.elements, editId)
            if (el === undefined) return { ...state, editingElementId: null }
            const prop = el.kind === 'staticText' ? 'text' : 'expression'
            return {
                ...state,
                template: {
                    ...state.template,
                    bands: state.template.bands.map(b =>
                        b.id !== state.selectedBandId ? b : {
                            ...b,
                            elements: updateElementInTree(b.elements, editId, { [prop]: action.payload.text })
                        }
                    )
                },
                editingElementId: null
            }
        }
        //=============================================================================
        case 'UNDO': {
            const pastLen = state.history.past.length
            if (pastLen === 0) return state
            const prev = state.history.past[pastLen - 1]
            const past = state.history.past.slice(0, pastLen - 1)
            const future = state.history.future.slice()
            future.push(state.template)
            return {
                ...state,
                template: prev,
                selectedElementIds: [],
                selectedBandId: null,
                editingElementId: null,
                pathEditing: null,
                history: { ...state.history, past, future }
            }
        }
        case 'REDO': {
            const futureLen = state.history.future.length
            if (futureLen === 0) return state
            const next = state.history.future[futureLen - 1]
            const future = state.history.future.slice(0, futureLen - 1)
            const past = state.history.past.slice()
            past.push(state.template)
            return {
                ...state,
                template: next,
                selectedElementIds: [],
                selectedBandId: null,
                editingElementId: null,
                pathEditing: null,
                history: { ...state.history, past, future }
            }
        }
        //=============================================================================
    }

    return state
}

/** Replaces the element with the given id by the replacement elements, recursing into frame children. */
function replaceElementWithElements(elements: TemplateElement[], elementId: string, replacements: TemplateElement[]): TemplateElement[] {
    let changed = false
    const result: TemplateElement[] = []
    for (let i = 0; i < elements.length; i++) {
        const element = elements[i]!
        if (element.id === elementId) {
            for (let j = 0; j < replacements.length; j++) result.push(replacements[j]!)
            changed = true
            continue
        }
        if (element.children.length > 0) {
            const children = replaceElementWithElements(element.children, elementId, replacements)
            if (children !== element.children) {
                let importedPdfRenderState = element.importedPdfRenderState
                if (importedPdfRenderState?.frame?.pdfForm?.paintScope !== undefined) {
                    const pdfFormWithoutScope = { ...importedPdfRenderState.frame.pdfForm }
                    delete pdfFormWithoutScope.paintScope
                    importedPdfRenderState = {
                        ...importedPdfRenderState,
                        frame: { ...importedPdfRenderState.frame, pdfForm: pdfFormWithoutScope },
                    }
                }
                result.push({ ...element, children, importedPdfRenderState })
                changed = true
                continue
            }
        }
        result.push(element)
    }
    return changed ? result : elements
}

// =====================================
// History limit.
// =====================================
const HISTORY_LIMIT = 100

// =====================================
// Auto-commit actions.
// =====================================
const AUTO_COMMIT_ACTIONS: Set<string> = new Set([
    'ADD_ELEMENT', 'UPDATE_ELEMENT', 'UPDATE_ELEMENT_STYLE', 'DELETE_ELEMENT',
    'DELETE_ELEMENTS', 'PASTE_ELEMENTS', 'REPARENT_ELEMENT', 'MOVE_ELEMENT_TO_BAND', 'ADD_ELEMENT_TO_PARENT',
    'ADD_BAND', 'REMOVE_BAND', 'TOGGLE_BAND_ENABLED', 'UPDATE_BAND_PRINT_WHEN_EXPRESSION', 'UPDATE_BAND_PROPS',
    'ADD_GROUP', 'UPDATE_GROUP', 'REMOVE_GROUP',
    'UPDATE_PAGE_SETTINGS', 'APPLY_PDF_IMPORT', 'APPLY_IMAGE_SLICE', 'UPDATE_REPORT_SETTINGS',
    'LOAD_TEMPLATE', 'STOP_EDITING'
])

// =====================================
// Helper that pushes history to the past stack.
// =====================================
function pushToPast(past: ReportTemplate[], snapshot: ReportTemplate): ReportTemplate[] {
    if (past.length >= HISTORY_LIMIT) {
        const trimmed = past.slice(1)
        trimmed.push(snapshot)
        return trimmed
    }
    const result = past.slice()
    result.push(snapshot)
    return result
}

// =====================================
// Reducer with history management.
// =====================================
export function reducerWithHistory(state: State, action: ActionType): State {
    // BEGIN_TEXT_INPUT starts a text input transaction.
    if (action.type === 'BEGIN_TEXT_INPUT') {
        if (state.history.baseSnapshot !== null) {
            return { ...state, history: { ...state.history, textInputActive: true } }
        }
        return {
            ...state,
            history: { ...state.history, baseSnapshot: state.template, textInputActive: true }
        }
    }

    // END_TEXT_INPUT commits a text input transaction.
    if (action.type === 'END_TEXT_INPUT') {
        const snapshot = state.history.baseSnapshot
        if (snapshot === null) {
            return { ...state, history: { ...state.history, textInputActive: false } }
        }
        // Do not add history when the template did not change.
        if (state.template === snapshot) {
            return { ...state, history: { ...state.history, baseSnapshot: null, textInputActive: false } }
        }
        return {
            ...state,
            history: {
                past: pushToPast(state.history.past, snapshot),
                future: [],
                baseSnapshot: null,
                textInputActive: false
            }
        }
    }

    const prevTemplate = state.template
    const next = reducer(state, action)

    // UNDO/REDO clears baseSnapshot; the inner reducer already handled past, future, and template.
    if (action.type === 'UNDO' || action.type === 'REDO') {
        if (next === state) return state
        return { ...next, history: { ...next.history, baseSnapshot: null } }
    }

    // COMMIT_HISTORY pushes baseSnapshot to past when a drag operation is committed.
    if (action.type === 'COMMIT_HISTORY') {
        const snapshot = state.history.baseSnapshot
        if (snapshot === null) return state
        return {
            ...state,
            history: {
                past: pushToPast(state.history.past, snapshot),
                future: [],
                baseSnapshot: null,
                textInputActive: state.history.textInputActive
            }
        }
    }

    // Return as-is when the template did not change.
    if (next.template === prevTemplate) return next

    // Inside a transaction with baseSnapshot already set; do not auto-commit.
    if (state.history.baseSnapshot !== null) return next

    // For auto-commit actions, push prevTemplate to past.
    // Suppress this during text input because transaction mode handles it.
    if (AUTO_COMMIT_ACTIONS.has(action.type) && !state.history.textInputActive) {
        return {
            ...next,
            history: {
                past: pushToPast(state.history.past, prevTemplate),
                future: [],
                baseSnapshot: null,
                textInputActive: false
            }
        }
    }

    // Start a transaction for non-auto-commit actions such as dragging or during text input.
    return {
        ...next,
        history: { ...next.history, baseSnapshot: prevTemplate }
    }
}
