'use client'

import { useId, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Button } from 'primereact/button'
import { Dialog } from 'primereact/dialog'
import { layoutGrid, pageLayoutFromReports, type PageLayoutProject } from 'tsreport-core'
import { useUiMessages } from '@/lib/client/i18n/use_ui_messages'
import type { PageAudit } from '@/lib/common/report/composition'
import { UnitUtils, type DisplayUnit } from '@/lib/common/utils/unit_utils'
import { documentStem, type DocumentExtension } from '@/lib/common/utils/workspace_path'
import type { EditorCurrentFile } from './resource_resolver'
import { PAGE_SIZES } from './reducer'
import { startLayout, type Arrangement, type FirstPattern, type Paper } from './layout_start'
import { linkSection } from './layout_data_files'
import styles from './new_layout_dialog.module.css'

type Choice = Arrangement | 'reports'
export type WorkspaceBrowser = (choose: (file: EditorCurrentFile) => void, current?: EditorCurrentFile) => ReactNode
type Destination = { folder: EditorCurrentFile; browse: WorkspaceBrowser }

type Props = {
    ja: boolean
    paper: Paper
    unit: DisplayUnit
    destination?: Destination
    sourceJson?: EditorCurrentFile
    busy: boolean
    browse: WorkspaceBrowser
    close(): void
    insert?: FirstPattern
    design?(name: string, folder: EditorCurrentFile): void
    create(name: string, document: PageLayoutProject<PageAudit>, folder?: EditorCurrentFile): void
}

export function FileNameInput({ extension, value, ...props }: ComponentProps<'input'> & { extension: DocumentExtension; value: string }) {
    const typed = value.trim().toLowerCase().endsWith(extension)
    return <span className={styles.fileName}>
        <input {...props} value={typed ? documentStem(value, extension) + extension : value} />
        {!typed && <span>{extension}</span>}
    </span>
}

export function useDocumentName(ja: boolean, extension: DocumentExtension, initialName: string, className?: string) {
    const [name, rename] = useState(initialName)
    const [attempted, setAttempted] = useState(false)
    const input = useRef<HTMLInputElement>(null)
    const id = useId()
    const stem = documentStem(name, extension)
    const label = extension === '.layout' ? (ja ? 'レイアウト名' : 'Layout name') : (ja ? 'ファイル名' : 'File name')
    const issue = !stem ? (ja ? label + 'を入力してください。' : extension === '.layout' ? 'Enter a layout name.' : 'Enter a file name.') :
        /[\\/\u0000-\u001f]/.test(name) ?
            (ja ? '有効なファイル名を入力してください。' : 'Enter a valid file name.') : undefined
    const error = attempted && issue
    function validate() {
        if (!issue) return true
        setAttempted(true)
        input.current!.focus()
        return false
    }
    const field = <>
        <FileNameInput extension={extension} ref={input} className={className} aria-required="true" name="name" autoFocus value={name}
            aria-label={label} aria-invalid={!!error} aria-describedby={error ? id : undefined}
            onChange={e => rename(e.target.value)} />
        {error && <span id={id} role="alert" className={styles.error}>{error}</span>}
    </>
    return { value: stem + extension, label, field, validate }
}

function LayoutDestination({ ja, name, folder, choose, browse }: Destination & {
    ja: boolean; name: ReturnType<typeof useDocumentName>; choose(folder: EditorCurrentFile): void
}) {
    const [expanded, setExpanded] = useState(false)
    return <div className={styles.destination}>
        <label className={styles.name}>{name.label}{name.field}</label>
        <div className={styles.name}>
            <span>{ja ? '保存先' : 'Save in'}</span>
            <button type="button" className={styles.folder} aria-expanded={expanded}
                aria-label={(ja ? '保存先を変更　/' : 'Change folder /') + folder.path} onClick={() => setExpanded(!expanded)}>
                <i className="pi pi-folder" /><span>/{folder.path}</span><i className={expanded ? 'pi pi-chevron-up' : 'pi pi-chevron-down'} />
            </button>
        </div>
        {expanded && <div className={styles.folders}>{browse(value => { choose(value); setExpanded(false) }, folder)}</div>}
    </div>
}

export function WorkspaceFileDialog({ ja, extension, initialName, destination, busy, close, save }: {
    ja: boolean; extension: DocumentExtension; initialName: string; destination: Destination; busy: boolean; close(): void
    save(name: string, folder: EditorCurrentFile): void
}) {
    const ui = useUiMessages()
    const name = useDocumentName(ja, extension, initialName)
    const title = extension === '.layout' ? (ja ? 'レイアウトを保存' : 'Save layout') : extension === '.json' ? ui.newJson : ui.newReport
    const [folder, choose] = useState(destination.folder)
    return <Dialog visible modal header={title} style={{ width: '36rem', maxWidth: '96vw' }}
        onHide={close} closable={!busy} closeOnEscape={!busy}>
        <form className={styles.body} inert={busy} onSubmit={event => {
            event.preventDefault()
            if (name.validate()) save(name.value, folder)
        }}>
            <LayoutDestination ja={ja} name={name} folder={folder} choose={choose} browse={destination.browse} />
            <div className={styles.footer}>
                <Button type="button" text size="small" label={ui.cancel} onClick={close} />
                <Button type="submit" size="small" label={extension === '.layout' ? ui.save : ui.create} loading={busy} />
            </div>
        </form>
    </Dialog>
}

function Example({ kind, wide }: { kind: Choice; wide: boolean }) {
    const flow = kind === 'row' || kind === 'column' || kind === 'list'
    const width = flow ? (wide ? 116 : 82) : wide ? 100 : 68
    const height = flow ? (wide ? 78 : 100) : wide ? 68 : 88
    const list = kind === 'list'
    const master = { width, height, rows: 3, columns: list ? 1 : 2,
        order: kind === 'column' ? 'column' as const : 'row' as const }
    const items = layoutGrid(Array.from({ length: master.columns * master.rows }), { master })[0].items
    const centers = items.map(item => ({ x: list ? 16 : item.x + item.width / 2, y: item.y + item.height / 2 }))
    return <svg aria-hidden="true" viewBox="0 0 128 110" className={styles.example}>
        <g transform={`translate(${(128 - width) / 2},${(110 - height) / 2})`}>
            {kind === 'reports' && [10, 5].map(i => <rect key={i} x={i} y={-i} width={width} height={height} rx="3" fill="#eaf2fb" stroke="#91aac6" />)}
            <rect width={width} height={height} rx="3" fill="white" stroke="#9ab0c8" />
            {kind === 'blank' ? <path d={`M${width / 2 - 8} ${height / 2}h16m-8 -8v16`} stroke="#6894c2" strokeWidth="2" strokeLinecap="round" />
            : kind === 'reports' ? <g transform="translate(8,10)">
                <rect width={width / 2} height="5" rx="1" fill="#5189c9" />
                {[0, 1, 2, 3, 4].map(i => <rect key={i} y={13 + i * 8} width={width - 16} height={i === 0 ? 6 : 3} rx="1" fill={i === 0 ? '#92b7df' : '#dce6f0'} />)}
            </g> : <>
                {items.map(({ x, y, width, height }, i) => <rect key={i} x={x + 2} y={y + 2}
                    width={width - 4} height={height - 4} rx="3" fill="#e5f0fc" />)}
                {centers.slice(1).map(({ x, y }, i) => {
                    const dx = x - centers[i].x
                    const dy = y - centers[i].y
                    const angle = Math.atan2(dy, dx) * 180 / Math.PI
                    const length = Math.hypot(dx, dy) - 20
                    return <g key={i} transform={`translate(${x},${y}) rotate(${angle}) translate(-10,0)`}>
                        <path d={`M${-length} 0H0M-5 -4L0 0L-5 4`} fill="none" stroke="#1767b4"
                            strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </g>
                })}
                {centers.map(({ x, y }, i) => <g key={i} transform={`translate(${x},${y})`}>
                    {list && <path d={`M16 -3H${width - 27}M16 4H${width - 40}`}
                        fill="none" stroke="#7eabdb" strokeWidth="3" strokeLinecap="round" />}
                    <circle r="8" fill={i === 0 ? '#1767b4' : 'white'} stroke={i === 0 ? '#1767b4' : '#aac8e8'} />
                    <text dy=".35em" textAnchor="middle" fontSize="11" fontWeight="600"
                        fill={i === 0 ? 'white' : '#214f80'}>{i + 1}</text>
                </g>)}
            </>}
        </g>
    </svg>
}

export default function NewLayoutDialog({ ja, paper, unit, destination, sourceJson, busy, browse, close, insert, design, create }: Props) {
    const ui = useUiMessages()
    const [kind, choose] = useState<Choice>(sourceJson ? 'row' : 'blank')
    const [linkJson, setLinkJson] = useState(true)
    const [files, setFiles] = useState<EditorCurrentFile[]>([])
    const name = useDocumentName(ja, '.layout', '')
    const reports = useRef<HTMLDivElement>(null)
    const [missingReport, setMissingReport] = useState(false)
    const [invalidNumber, setInvalidNumber] = useState('')
    const issueId = useId()
    const [folder, chooseFolder] = useState(destination?.folder)
    const [wide, orient] = useState(paper.width > paper.height)
    const [preset, setPreset] = useState(Object.keys(PAGE_SIZES).find(key => PAGE_SIZES[key].width === Math.min(paper.width, paper.height)
        && PAGE_SIZES[key].height === Math.max(paper.width, paper.height)) ?? 'custom')
    const [custom, setCustom] = useState([paper.width, paper.height].map(n => String(UnitUtils.ptToDisplayRounded(n, unit))))
    const [columns, setColumns] = useState('2')
    const [rows, setRows] = useState('3')
    const choices: [Choice, string, string][] = ja ? [
        ['blank', '白紙', '自由に配置'],
        ['row', '横に並べる', '指定した列数で折り返す'],
        ['column', '縦に並べる', '指定した行数で次の列へ'],
        ['list', 'リスト', '上から下へ1列'],
        ['reports', '既存の帳票', '選んだ順に配置'],
    ] : [
        ['blank', 'Blank', 'Place freely'],
        ['row', 'Across', 'Set columns per row'],
        ['column', 'Down', 'Set rows per column'],
        ['list', 'List', 'One column'],
        ['reports', 'Reports', 'In selected order'],
    ]
    const dimensions = preset === 'custom' ? custom.map((v, i) => {
        const original = i ? paper.height : paper.width
        return Number(v) === UnitUtils.ptToDisplayRounded(original, unit) ? original : UnitUtils.displayToPt(Number(v), unit)
    }) : [PAGE_SIZES[preset].width, PAGE_SIZES[preset].height]
    const [width, height] = preset !== 'custom' && wide ? [dimensions[1], dimensions[0]] : dimensions
    const grid = kind === 'row' || kind === 'column'
    function move(index: number, step: number) {
        const next = files.slice()
        next.splice(index + step, 0, ...next.splice(index, 1))
        setFiles(next)
    }
    return <Dialog visible modal header={insert ? (ja ? 'パターンを追加' : 'Add pattern') : ja ? '新規レイアウト' : 'New layout'} style={{ width: '48rem', maxWidth: '96vw' }}
        onHide={close} closable={!busy} closeOnEscape={!busy}>
        <form className={styles.body} inert={busy} noValidate onSubmit={event => {
            event.preventDefault()
            if (destination && !name.validate()) return
            if (kind === 'reports' && !files.length) {
                setMissingReport(true)
                reports.current!.focus()
                return
            }
            const number = event.currentTarget.querySelector<HTMLInputElement>('input[type=number]:invalid')
            if (number) {
                setInvalidNumber(number.name)
                number.focus()
                return
            }
            const document = kind === 'reports' ? pageLayoutFromReports<PageAudit>(files) :
                startLayout({ width, height }, kind, Number(columns), Number(rows), insert)
            create(name.value, sourceJson && linkJson && (grid || kind === 'list')
                ? linkSection(document, 0, { main: sourceJson, areas: {} }) : document, folder)
        }}>
            {destination && folder && <LayoutDestination ja={ja} name={name} folder={folder}
                choose={chooseFolder} browse={destination.browse} />}
            {sourceJson && (grid || kind === 'list') && <label className={styles.source}>
                <input type="checkbox" checked={linkJson} onChange={event => setLinkJson(event.target.checked)} />
                {ja ? '紐付けるJSON' : 'Link JSON'} <strong>/{sourceJson.path}</strong>
            </label>}
            <fieldset className={styles.choices}>
                <legend>{ja ? 'ページの作り方' : 'Page layout'}</legend>
                {choices.filter(([value]) => !insert || value !== 'reports').map(([value, title, help]) => <label key={value} className={styles.option}>
                    <input type="radio" name="arrangement" value={value} checked={kind === value} onChange={() => {
                        choose(value)
                        setMissingReport(false)
                        setInvalidNumber('')
                    }} />
                    <Example kind={value} wide={width > height && value !== 'reports'} />
                    <strong>{title}</strong><span>{help}</span>
                </label>)}
            </fieldset>
            {kind === 'reports' ? <>
                <p>{ja ? '帳票を選ぶと右の一覧に追加されます。元の帳票を参照し、開いている帳票は編集中の内容を表示します。' :
                    'Select reports to add them in order. Reports stay linked. Open reports show their current edits.'}</p>
                <div className={styles.reports}>
                    <div ref={reports} tabIndex={-1} role="group" aria-label={ja ? '既存の帳票' : 'Reports'}
                        aria-describedby={missingReport ? issueId : undefined}>
                        {browse(file => { setMissingReport(false); setFiles(prev => [...prev, file]) }, files.at(-1))}
                    </div>
                    <ol aria-label={ja ? 'ページ構成' : 'Page order'}>
                        {missingReport && <li id={issueId} role="alert" className={styles.error}>{ja ? '帳票を選択してください。' : 'Select a report.'}</li>}
                        {files.map((file, i) => <li key={i}>
                            <span title={file.workspace + '/' + file.path}>{i + 1}. {file.path}</span>
                            <button type="button" disabled={!i} aria-label={ja ? '前へ移動' : 'Move up'} className="pi pi-arrow-up" onClick={() => move(i, -1)} />
                            <button type="button" disabled={i === files.length - 1} aria-label={ja ? '後ろへ移動' : 'Move down'} className="pi pi-arrow-down" onClick={() => move(i, 1)} />
                            <button type="button" aria-label={ja ? '一覧から外す' : 'Remove'} className="pi pi-times" onClick={() => setFiles(files.filter((_, j) => j !== i))} />
                        </li>)}
                    </ol>
                </div>
            </> : <div className={styles.settings} onChange={() => setInvalidNumber('')}>
                <label>{ja ? '用紙サイズ' : 'Paper size'}
                    <select value={preset} onChange={e => {
                        if (e.target.value === 'custom') setCustom([width, height].map(n => String(UnitUtils.ptToDisplayRounded(n, unit))))
                        setPreset(e.target.value)
                    }}>
                        {Object.keys(PAGE_SIZES).map(k => <option key={k}>{k}</option>)}
                        <option value="custom">{ja ? 'ユーザー定義' : 'Custom'}</option>
                    </select>
                </label>
                {preset === 'custom' ? custom.map((v, i) => <label key={i}>{i ? (ja ? '高さ' : 'Height') : (ja ? '幅' : 'Width')} ({unit})
                    <input type="number" required name={i ? 'height' : 'width'} min={UnitUtils.getInputStep(unit)} step="any" value={v}
                        aria-describedby={invalidNumber === (i ? 'height' : 'width') ? issueId : undefined}
                        onChange={e => setCustom(custom.map((n, index) => index === i ? e.target.value : n))} /></label>) :
                    <label>{ja ? '向き' : 'Orientation'}<select value={wide ? 'landscape' : 'portrait'} onChange={e => orient(e.target.value === 'landscape')}>
                        <option value="portrait">{ja ? '縦' : 'Portrait'}</option><option value="landscape">{ja ? '横' : 'Landscape'}</option>
                    </select></label>}
                {grid && <label>{ja ? '列数' : 'Columns'}<input required name="columns" type="number" min="1" value={columns}
                    aria-describedby={invalidNumber === 'columns' ? issueId : undefined} onChange={e => setColumns(e.target.value)} /></label>}
                {(grid || kind === 'list') && <label>{ja ? '行数' : 'Rows'}<input required name="rows" type="number" min="1" value={rows}
                    aria-describedby={invalidNumber === 'rows' ? issueId : undefined} onChange={e => setRows(e.target.value)} /></label>}
                {invalidNumber && <span id={issueId} className={styles.error} role="alert">
                    {invalidNumber === 'columns' || invalidNumber === 'rows' ? (ja ? '1以上の整数を入力してください。' : 'Enter a positive integer.') :
                        (ja ? UnitUtils.getInputStep(unit) + unit + '以上の値を入力してください。' : 'Enter at least ' + UnitUtils.getInputStep(unit) + unit + '.')}
                </span>}
            </div>}
            <div className={styles.footer}>
                {design && folder && <Button type="button" text size="small" icon="pi pi-sparkles"
                    label={ja ? 'AIで説明から作成' : 'Create from description with AI'} onClick={() => { if (name.validate()) design(name.value, folder) }} />}
                <Button type="button" text size="small" label={ui.cancel} onClick={close} />
                <Button type="submit" size="small" label={insert ? (ja ? '追加' : 'Add') : ui.create} loading={busy} />
            </div>
        </form>
    </Dialog>
}
