'use client'

import { CmnInputText } from '@/lib/client/components/input/cmn-input-text'
import { useSystem } from '@/lib/client/components/system/hooks'
import { DisplayUnit, UnitUtils } from '@/lib/common/utils/unit_utils'
import { NumberUtils } from '@/lib/common/utils/number_utils'
import { localizePathname, SUPPORTED_LANGUAGES, type LanguageCode } from '@/lib/common/i18n/languages'
import type { UiMessageId } from '@/lib/common/i18n/ui_messages'
import { APP_VERSION } from '@/lib/common/version'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { ELEMENT_TOOL_ICONS } from './element_tool_icons'
import { createPortal } from 'react-dom'
import { Action } from './action'
import { ActionType, State, ToolType } from './reducer'
import SelectDropdown from './select_dropdown'
import styles from './toolbar.module.css'
import { EDITOR_ZOOM_LEVELS, stepEditorZoom } from './editor_zoom'

export type LayoutControls = {
    hasDocument: boolean
    saveButton: React.Ref<HTMLButtonElement>
    save(): void
    saveDisabled: boolean
    undo?: () => void
    redo?: () => void
    importPdf?: () => void
    inspect?: () => void
    preview?: () => void
    review?: () => void
    back(): void
}

type Props = {
    layout?: LayoutControls
    layoutZoom?: { fitting: boolean; setFit(value?: number): void }
    state: State,
    dispatch: (action: ActionType) => void,
    onPreview: () => void,
    isTemplateLoaded: boolean,
    hasReportTab: boolean,
    hasLayoutTab: boolean,
    jsonLayout?: 'save-return' | 'create' | 'save' | 'saving',
    activeTabType: 'report' | 'json' | null,
    onSave: () => void,
    onUndo: () => void,
    onRedo: () => void,
    isAdmin: boolean,
    isExternalAccount: boolean,
    onOpenFontManagement: () => void,
    onOpenAccountSettings: () => void,
    onOpenOAuthSettings: () => void,
    onOpenApiClients: () => void,
    onOpenPrintHistory: () => void,
    onOpenExportData: () => void,
    onOpenImportData: () => void,
    pdfFontsReady: boolean,
    onOpenPdfImport: () => void,
    onOpenComposition: () => void,
    editingPattern?: boolean,
    onOpenPasswordChange: () => void,
    onOpenUserManagement: () => void,
    onOpenMcpSettings: () => void,
    onFactoryReset: () => void,
    onLogout: () => void
}

// Tool definitions.
// Element tools. Icons for staticText..break come from ELEMENT_TOOL_ICONS
// (purpose-built SVGs); only 'select' falls back to a PrimeIcon class.
const ELEMENT_TOOLS: { tool: ToolType, messageId: UiMessageId, icon: string }[] = [
    { tool: 'select', messageId: 'select', icon: 'pi pi-arrow-up-right' },
    { tool: 'staticText', messageId: 'staticText', icon: '' },
    { tool: 'textField', messageId: 'textField', icon: '' },
    { tool: 'line', messageId: 'line', icon: '' },
    { tool: 'rectangle', messageId: 'rectangle', icon: '' },
    { tool: 'ellipse', messageId: 'ellipse', icon: '' },
    { tool: 'path', messageId: 'pen', icon: '' },
    { tool: 'image', messageId: 'image', icon: '' },
    { tool: 'svg', messageId: 'svg', icon: '' },
    { tool: 'frame', messageId: 'frame', icon: '' },
    { tool: 'table', messageId: 'table', icon: '' },
    { tool: 'subreport', messageId: 'subreport', icon: '' },
    { tool: 'barcode', messageId: 'barcode', icon: '' },
    { tool: 'math', messageId: 'math', icon: '' },
    { tool: 'formField', messageId: 'formField', icon: '' },
    { tool: 'break', messageId: 'break', icon: '' }
]

const GAP = 6

function ToolbarTooltip(props: { label: string, anchorRect: DOMRect }) {
    const tooltipRef = useRef<HTMLDivElement>(null)
    const left = props.anchorRect.left + props.anchorRect.width / 2
    const top = props.anchorRect.bottom + GAP

    return createPortal(
        <div ref={tooltipRef} className={styles.tooltip} style={{ left, top }}>
            {props.label}
        </div>,
        document.body
    )
}

export default function Toolbar(props: Props) {
    const { state, dispatch, onPreview, isTemplateLoaded, activeTabType, onSave, onUndo, onRedo, isAdmin, onOpenApiClients, onOpenPrintHistory, onOpenExportData, onOpenImportData, onOpenPdfImport, onOpenComposition, onOpenPasswordChange, onOpenUserManagement, onOpenMcpSettings, onOpenFontManagement, onFactoryReset, onLogout, isExternalAccount, onOpenAccountSettings, onOpenOAuthSettings } = props
    const layout = props.layout
    const isJson = !layout && activeTabType === 'json'
    const [hover, setHover] = useState<{ label: string, rect: DOMRect } | null>(null)
    const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null)
    const menuButton = useRef<HTMLButtonElement>(null)
    useEffect(() => {
        if (!menuAnchor) return
        function dismiss(event: KeyboardEvent) {
            if (event.key !== 'Escape' || event.isComposing) return
            // The language picker owns Escape while its options are open.
            if (event.target instanceof Element && event.target.closest('.' + styles.menuLangSelect)?.querySelector('[aria-haspopup="listbox"][aria-expanded="true"]')) return
            event.preventDefault()
            event.stopPropagation()
            setMenuAnchor(null)
            menuButton.current!.focus()
        }
        window.addEventListener('keydown', dismiss, true)
        return () => window.removeEventListener('keydown', dismiss, true)
    }, [menuAnchor])
    // Whether the admin-only submenu is expanded inside the system menu.
    const [adminExpanded, setAdminExpanded] = useState(false)
    const [system] = useSystem()
    const ui = system.dictionary.ui
    const pathname = usePathname()
    const langCode = system.lang
    const previewLabel = layout && langCode === 'ja' ? '印刷プレビュー' : ui.preview
    const reviewLabel = langCode === 'ja' ? '校正' : 'Review'
    const ja = langCode === 'ja'
    const layoutLabel = props.jsonLayout === 'save-return' ? (ja ? '保存してレイアウトに戻る' : 'Save and return to layout')
        : props.hasLayoutTab ? (ja ? 'レイアウトに戻る' : 'Back to layout')
        : props.jsonLayout === 'saving' ? (ja ? 'JSONを保存中' : 'Saving JSON')
        : props.jsonLayout === 'save' ? (ja ? '保存してレイアウトを作成' : 'Save and create layout')
        : props.jsonLayout === 'create' ? (ja ? 'このJSONからレイアウトを作成' : 'Create layout from this JSON')
        : (ja ? 'レイアウトを作成・開く' : 'Create or open a layout')
    const destinationLabel = props.hasReportTab ? (ja ? '帳票エディタに切り替え' : 'Switch to report editor')
        : (ja ? 'ファイル選択へ' : 'Choose a file')
    const pdfImportLabel = ja ? 'PDF取込' : 'Import PDF'

    function manualZoom(zoom: number) {
        props.layoutZoom?.setFit(undefined)
        Action.setZoom(dispatch, zoom)
    }

    function changeLanguage(code: LanguageCode) {
        if (code !== langCode) {
            window.location.href = localizePathname(pathname, code) + window.location.search + window.location.hash
        }
    }

    function tip(label: string) {
        return {
            onMouseEnter: function (e: React.MouseEvent) {
                setHover({ label, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() })
            },
            onMouseLeave: function () { setHover(null) },
        }
    }

    return (
        <div className={styles.toolbar} onClickCapture={() => setHover(null)} style={layout ? { flexWrap: 'wrap' } : undefined}>
            {/* File operations. */}
            <div className={styles.group}>
                <button className={styles.button} {...tip(ui.save)} aria-label={layout ? ui.save + ' .layout' : ui.save}
                    ref={layout?.saveButton} disabled={layout ? layout.saveDisabled : !isJson && !isTemplateLoaded} onClick={layout ? layout.save : onSave}>
                    <i className="pi pi-save"></i>
                </button>
            </div>

            <div className={styles.separator}></div>

            {/* Undo and redo. */}
            <div className={styles.group}>
                <button
                    className={styles.button}
                    {...tip(ui.undo)}
                    aria-label={ui.undo} data-history="undo"
                    disabled={layout ? !layout.undo : !isJson && (!isTemplateLoaded || state.history.past.length === 0)}
                    onClick={layout ? layout.undo : isJson ? onUndo : function () { Action.undo(dispatch) }}
                >
                    <i className="pi pi-undo"></i>
                </button>
                <button
                    className={styles.button}
                    {...tip(ui.redo)}
                    aria-label={ui.redo} data-history="redo"
                    disabled={layout ? !layout.redo : !isJson && (!isTemplateLoaded || state.history.future.length === 0)}
                    onClick={layout ? layout.redo : isJson ? onRedo : function () { Action.redo(dispatch) }}
                >
                    <i className="pi pi-refresh"></i>
                </button>
            </div>

            {!isJson && (
                <>
                    <div className={styles.separator}></div>

                    {!layout && <>
                    <div className={styles.group}>
                        {ELEMENT_TOOLS.map(function (t) {
                            const textTool = t.tool === 'staticText' || t.tool === 'textField'
                            return (
                                <button
                                    key={t.tool}
                                    className={`${styles.button} ${textTool ? styles.textTool : ''} ${isTemplateLoaded && state.activeTool === t.tool ? styles.active : ''}`}
                                    {...tip(ui[t.messageId])}
                                    aria-label={ui[t.messageId]}
                                    disabled={!isTemplateLoaded}
                                    onClick={function () { Action.setActiveTool(dispatch, t.tool) }}
                                >
                                    {(function renderToolIcon() {
                                        const Icon = ELEMENT_TOOL_ICONS[t.tool]
                                        return Icon !== undefined ? <Icon /> : <i className={t.icon}></i>
                                    })()}
                                    {textTool && <span>{ui[t.messageId]}</span>}
                                </button>
                            )
                        })}
                    </div>

                    <div className={styles.separator}></div>

                    {}
                    <div className={styles.group}>
                        <button
                            className={styles.button}
                            {...tip(ui.deleteSelected)}
                            aria-label={ui.deleteSelected} disabled={!isTemplateLoaded || state.selectedElementIds.length === 0}
                            onClick={function () {
                                if (state.selectedElementIds.length > 0 && state.selectedBandId !== null) {
                                    if (state.selectedElementIds.length === 1) {
                                        Action.deleteElement(dispatch, state.selectedElementIds[0], state.selectedBandId)
                                    } else {
                                        Action.deleteElements(dispatch, state.selectedElementIds, state.selectedBandId)
                                    }
                                }
                            }}
                        >
                            <i className="pi pi-trash"></i>
                        </button>
                    </div>

                    <div className={styles.separator}></div>

                    </>}
                    <div className={styles.group}>
                        <button
                            className={styles.button}
                            {...tip(ui.zoomOut)} aria-label={ui.zoomOut}
                            disabled={!isTemplateLoaded || state.zoom <= EDITOR_ZOOM_LEVELS[0]}
                            onClick={function () {
                                manualZoom(stepEditorZoom(state.zoom, -1))
                            }}
                        >
                            <i className="pi pi-minus"></i>
                        </button>
                        <SelectDropdown
                            className={styles.zoomSelect + (props.layoutZoom ? ' ' + styles.layoutZoom : '')}
                            disabled={!isTemplateLoaded}
                            scrollHeight="min(26rem, 80vh)"
                            value={props.layoutZoom?.fitting ? 'fit' : state.zoom}
                            selectedLabel={props.layoutZoom?.fitting ? Math.round(state.zoom * 100) + '%' : undefined}
                            onChange={function (e) {
                                if (e.target.value === 'fit') props.layoutZoom!.setFit(state.zoom)
                                else manualZoom(Number(e.target.value))
                            }}
                        >
                            {props.layoutZoom && <option value="fit">{ui.fitToWindow}</option>}
                            {EDITOR_ZOOM_LEVELS.map(function (z) {
                                return <option key={z} value={z}>{Math.round(z * 100)}%</option>
                            })}
                        </SelectDropdown>
                        <button
                            className={styles.button}
                            {...tip(ui.zoomIn)} aria-label={ui.zoomIn}
                            disabled={!isTemplateLoaded || state.zoom >= EDITOR_ZOOM_LEVELS[EDITOR_ZOOM_LEVELS.length - 1]}
                            onClick={function () {
                                manualZoom(stepEditorZoom(state.zoom, 1))
                            }}
                        >
                            <i className="pi pi-plus"></i>
                        </button>
                        {props.layoutZoom && <button type="button" {...tip(ui.fitToWindow)} aria-label={ui.fitToWindow}
                            className={styles.button + ' ' + styles.textTool + (props.layoutZoom.fitting ? ' ' + styles.active : '')}
                            disabled={!isTemplateLoaded} aria-pressed={props.layoutZoom.fitting}
                            onClick={() => props.layoutZoom!.setFit(state.zoom)}>
                            <i aria-hidden className="pi pi-window-maximize" />{ui.fitToWindow}
                        </button>}
                    </div>

                    <div className={styles.separator}></div>

                    {}
                    <div className={styles.group}>
                        <SelectDropdown
                            className={styles.zoomSelect}
                            disabled={!isTemplateLoaded}
                            value={state.displayUnit}
                            onChange={function (e) {
                                Action.setDisplayUnit(dispatch, e.target.value as DisplayUnit)
                            }}
                        >
                            <option value="mm">mm</option>
                            <option value="inch">inch</option>
                        </SelectDropdown>
                    </div>
                </>
            )}

            {}
            <div className={styles.spacer}></div>

            {!isJson && (
                <>
                    {}
                    <div className={styles.group}>
                        <button
                            className={`${styles.button} ${isTemplateLoaded && state.isGridEnabled ? styles.active : ''}`}
                            {...tip(ui.grid)} aria-label={ui.grid} disabled={!isTemplateLoaded}
                            onClick={function () { Action.toggleGrid(dispatch) }}
                        >
                            <i className="pi pi-th-large"></i>
                        </button>
                        <span {...tip(ui.gridSpacing)}>
                            <CmnInputText
                                className={styles.gridSizeInput}
                                disabled={!isTemplateLoaded || !state.isGridEnabled}
                                value={NumberUtils.formatNumber(UnitUtils.ptToDisplayRounded(state.gridSizePt, state.displayUnit), 3)}
                                onBlur={function (e) {
                                    const v = NumberUtils.parseNumber(e.target.value)
                                    if (v !== undefined && v > 0) Action.setGridSize(dispatch, UnitUtils.displayToPt(v, state.displayUnit))
                                }}
                            />
                        </span>
                        <span className={`${styles.gridSizeUnit} ${state.isGridEnabled ? '' : styles.gridSizeUnitDisabled}`}>{UnitUtils.getUnitLabel(state.displayUnit)}</span>
                    </div>

                    <div className={styles.separator}></div>

                    {}
                    <div className={styles.group}>
                        <button
                            className={`${styles.button} ${isTemplateLoaded && state.isLayerPanelVisible ? styles.active : ''}`}
                            {...tip(ui.layerPanel)} aria-label={ui.layerPanel} disabled={!isTemplateLoaded}
                            onClick={function () { Action.toggleLayerPanel(dispatch) }}
                        >
                            <i className="pi pi-list"></i>
                        </button>
                        <button
                            className={`${styles.button} ${isTemplateLoaded && state.isPropertyPanelVisible ? styles.active : ''}`}
                            {...tip(ui.propertyPanel)} aria-label={ui.propertyPanel} disabled={!isTemplateLoaded}
                            onClick={function () { Action.togglePropertyPanel(dispatch) }}
                        >
                            <i className="pi pi-sliders-h"></i>
                        </button>
                    </div>

                    <div className={styles.separator}></div>

                    <div className={styles.group}>
                        {layout ? <>
                            {(props.hasReportTab || activeTabType === null) && <button type="button" className={styles.button + ' ' + styles.textTool}
                                onClick={layout.back}>
                                <i aria-hidden="true" className={props.hasReportTab ? 'pi pi-file-edit' : 'pi pi-folder-open'} />
                                {destinationLabel}
                            </button>}
                            <button type="button" className={styles.button + ' ' + styles.layoutPreview}
                                {...tip(ja ? 'PDF取込（下絵・AI解析）' : 'Import PDF (underlay or AI analysis)')}
                                aria-label={pdfImportLabel} disabled={!layout.importPdf} onClick={layout.importPdf}>
                                <i className="pi pi-file-import" aria-hidden /><span>{pdfImportLabel}</span>
                            </button>
                        </> : !props.editingPattern && <>
                        <button className={styles.button} {...tip(layoutLabel)} aria-label={layoutLabel} onClick={onOpenComposition}>
                            <i className="pi pi-objects-column"></i>
                        </button>
                        <button className={styles.button} {...tip(ui.pdfImport)} aria-label={ui.pdfImport}
                            disabled={!isTemplateLoaded || !props.pdfFontsReady} onClick={onOpenPdfImport}>
                            <i className="pi pi-file-import"></i>
                        </button>
                        </>}
                        <button className={layout ? styles.button + ' ' + styles.layoutPreview : styles.button} {...tip(layout
                            ? (ja ? '印刷プレビュー（印刷せずに仕上がりを確認）' : 'Preview the output without printing')
                            : previewLabel)} aria-label={previewLabel}
                            disabled={layout ? !layout.preview : !isTemplateLoaded} onClick={layout ? layout.preview : onPreview}>
                            <i className="pi pi-eye" aria-hidden />{layout && <span>{previewLabel}</span>}
                        </button>
                        {layout?.inspect && <button type="button" className={styles.button + ' ' + styles.layoutPreview}
                            {...tip(ja ? '印刷プレビューで組版検査の結果を開く' : 'Open inspection results in print preview')}
                            aria-label={ja ? '組版検査' : 'Inspect'} aria-haspopup="dialog" onClick={layout.inspect}>
                            <i className="pi pi-search" aria-hidden /><span>{ja ? '組版検査' : 'Inspect'}</span>
                        </button>}
                        {layout?.review && <button type="button" className={styles.button + ' ' + styles.layoutPreview}
                            {...tip(reviewLabel)} aria-label={reviewLabel} onClick={layout.review}>
                            <i className="pi pi-comment" aria-hidden /><span>{reviewLabel}</span>
                        </button>}
                    </div>

                    <div className={styles.separator}></div>
                </>
            )}

            {isJson && <>
                <button type="button" className={styles.button + ' ' + styles.textTool}
                    disabled={props.jsonLayout === 'saving'} onClick={onOpenComposition}>
                    <i aria-hidden="true" className="pi pi-objects-column" />
                    {layoutLabel}
                </button>
                <div className={styles.separator} />
            </>}

            {/* System menu (user management, password, factory reset, logout). */}
            <div className={styles.group}>
                <button
                    className={styles.button}
                    ref={menuButton} {...tip(ui.menu)} aria-label={ui.menu} aria-expanded={menuAnchor !== null}
                    onClick={function (e) {
                        setHover(null)
                        setAdminExpanded(false)
                        setMenuAnchor((e.currentTarget as HTMLElement).getBoundingClientRect())
                    }}
                >
                    <i className="pi pi-bars"></i>
                </button>
            </div>

            {menuAnchor !== null && createPortal(
                <>
                    <div className={styles.menuOverlay} onClick={function () { setMenuAnchor(null) }}></div>
                    <div className={styles.menu} style={{ top: menuAnchor.bottom + GAP, right: Math.max(GAP, window.innerWidth - menuAnchor.right) }}>
                        <button autoFocus className={styles.menuItem} onClick={function () { setMenuAnchor(null); onOpenFontManagement() }}>
                            <i className="pi pi-language"></i>{ui.fontManagement}
                        </button>
                        <button className={styles.menuItem} onClick={function () { setMenuAnchor(null); onOpenApiClients() }}>
                            <i className="pi pi-key"></i>{ui.apiClients}
                        </button>
                        <button className={styles.menuItem} onClick={function () { setMenuAnchor(null); onOpenPrintHistory() }}>
                            <i className="pi pi-history"></i>{ui.printHistory}
                        </button>
                        {isAdmin && (
                            <button
                                className={styles.menuItem}
                                onClick={function (e) { e.stopPropagation(); setAdminExpanded(function (v) { return !v }) }}
                            >
                                <i className="pi pi-shield"></i>{ui.administrator}
                                <i className={`pi ${adminExpanded ? 'pi-angle-down' : 'pi-angle-right'} ${styles.menuGroupChevron}`}></i>
                            </button>
                        )}
                        {isAdmin && adminExpanded && (
                            <>
                                <button className={`${styles.menuItem} ${styles.menuSubItem}`} onClick={function () { setMenuAnchor(null); onOpenExportData() }}>
                                    <i className="pi pi-download"></i>{ui.dataExport}
                                </button>
                                <button className={`${styles.menuItem} ${styles.menuSubItem}`} onClick={function () { setMenuAnchor(null); onOpenImportData() }}>
                                    <i className="pi pi-upload"></i>{ui.dataImport}
                                </button>
                                <button className={`${styles.menuItem} ${styles.menuSubItem}`} onClick={function () { setMenuAnchor(null); onOpenUserManagement() }}>
                                    <i className="pi pi-users"></i>{ui.userManagement}
                                </button>
                                <button className={`${styles.menuItem} ${styles.menuSubItem}`} onClick={function () { setMenuAnchor(null); onOpenOAuthSettings() }}>
                                    <i className="pi pi-sign-in"></i>{ui.externalAuthSettings}
                                </button>
                                <button className={`${styles.menuItem} ${styles.menuSubItem} ${styles.menuItemDanger}`} onClick={function () { setMenuAnchor(null); onFactoryReset() }}>
                                    <i className="pi pi-exclamation-triangle"></i>{ui.factoryReset}
                                </button>
                            </>
                        )}
                        {isAdmin && <div className={styles.menuSeparator}></div>}
                        <button className={styles.menuItem} onClick={function () { setMenuAnchor(null); onOpenMcpSettings() }}>
                            <i className="pi pi-share-alt"></i>{ui.mcpSettings}
                        </button>
                        <button className={styles.menuItem} onClick={function () { setMenuAnchor(null); onOpenAccountSettings() }}>
                            <i className="pi pi-user-edit"></i>{ui.accountSettings}
                        </button>
                        {!isExternalAccount && (
                            <button className={styles.menuItem} onClick={function () { setMenuAnchor(null); onOpenPasswordChange() }}>
                                <i className="pi pi-lock"></i>{ui.passwordChange}
                            </button>
                        )}
                        <div className={styles.menuSeparator}></div>
                        <div className={styles.menuItem} style={{ cursor: 'default' }} onClick={function (e) { e.stopPropagation() }}>
                            <i className="pi pi-globe"></i>
                            <SelectDropdown
                                className={styles.menuLangSelect}
                                value={langCode}
                                onChange={function (e) { changeLanguage(e.target.value as LanguageCode) }}
                            >
                                {SUPPORTED_LANGUAGES.map(function (l) {
                                    return <option key={l.code} value={l.code}>{l.label}</option>
                                })}
                            </SelectDropdown>
                        </div>
                        <button className={styles.menuItem} onClick={function () { setMenuAnchor(null); onLogout() }}>
                            <i className="pi pi-sign-out"></i>{ui.logout}
                        </button>
                        <div className={styles.menuSeparator}></div>
                        <div className={styles.menuVersion}>tsreport v{APP_VERSION}</div>
                    </div>
                </>,
                document.body
            )}

            {hover !== null && <ToolbarTooltip label={hover.label} anchorRect={hover.rect} />}
        </div>
    )
}
