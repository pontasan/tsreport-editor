'use client'

import { useState } from 'react'
import { Button } from 'primereact/button'
import { Dialog } from 'primereact/dialog'
import { layoutPatternReportIds, type LayoutPatternPlacement, type PageLayout } from 'tsreport-core'
import type { CompositionProject } from '@/lib/common/report/composition'
import { UnitUtils, type DisplayUnit } from '@/lib/common/utils/unit_utils'
import { patternName } from './composition_pattern'
import styles from './composition_dialog.module.css'

type NewPattern = { mode: 'new'; rows: number; columns: number; start: 'page' | 'after'; gap: number }
type SectionFile = { workspace: string; path: string; create?(): Promise<void> }
export type SectionFiles = { main?: SectionFile; areas: Record<string, SectionFile> }
export type DataFile = { value: unknown; file: SectionFile }
type Props = {
    unit: DisplayUnit
    layout: PageLayout
    importedSections?: CompositionProject['data']['sections']
    current?: string
    title: string
    ja: boolean
    busy: boolean
    chooseJson(bind: (data: DataFile) => void): void
    add(settings: NewPattern | LayoutPatternPlacement, input: unknown, files: SectionFiles): void
    close(): void
}

function ReportCopies({ layout, reports, ja }: Pick<Props, 'layout' | 'ja'> & { reports: string[] }) {
    const [embedded, setEmbedded] = useState<Record<string, boolean>>({})
    return <fieldset className={styles.placementReports}>
        <legend>{ja ? '複製先の帳票' : 'Reports in the copy'}</legend>
        {reports.map((key, i) => {
            const report = layout.reports[key]
            const file = 'path' in report
            const label = file ? report.path : report.name
            return <label key={key} className={styles.field}>
                <span title={label}>{label}</span>
                <select name={'report' + i} defaultValue={file ? 'link' : 'copy'}
                    onChange={file ? e => setEmbedded({ ...embedded, [key]: e.target.value === 'copy' }) : undefined}>
                    <option value="link">{ja ? '元の帳票と共有' : 'Share original'}</option>
                    <option value="copy">{file ? (ja ? '複製して内蔵' : 'Embed a copy') : (ja ? '独立して複製' : 'Independent copy')}</option>
                </select>
            </label>
        })}
        {Object.values(embedded).some(Boolean) && <small className={styles.placementNote}>
            <i aria-hidden className="pi pi-link" />
            {ja ? '画像と子帳票は元の場所を参照' : 'Images and subreports keep their original links'}
        </small>}
    </fieldset>
}

export default function PatternPlacement({ unit, layout, importedSections, current, title, ja, busy, chooseJson, add, close }: Props) {
    const [mode, setMode] = useState<'new' | 'reuse' | 'duplicate'>(current ? 'new' : 'reuse')
    const [id, setId] = useState(current ?? Object.keys(layout.patterns)[0])
    const [start, setStart] = useState<'page' | 'after'>(current ? 'after' : 'page')
    const [data, setData] = useState<DataFile>()
    const [areas, setAreas] = useState<Record<string, DataFile>>({})
    const source = layout.patterns[id]
    const reports = layoutPatternReportIds(source)
    const independent = mode === 'new' ? [] : source.areas?.filter(a => a.source.type === 'independent') ?? []
    const hasDetail = source.reports?.detail || Object.values(source.reports?.areas ?? {}).some(b => b.detail)
    const imported = importedSections?.some(section => section.pattern === id &&
        (section.furniture.length > 0 || section.records.some(row => row.design !== 'blank') ||
            Object.values(section.areaRecords ?? {}).some(rows => rows.some(row => row.design !== 'blank'))))
    const modes = [
        { value: 'new', title: ja ? '新規作成' : 'New' },
        { value: 'reuse', title: ja ? '既存を使用' : 'Reuse' },
        { value: 'duplicate', title: ja ? '複製して作成' : 'Duplicate' },
    ] as const
    function submit(fields: FormData) {
        const gap = start === 'after' ? UnitUtils.displayToPt(Number(fields.get('gap')), unit) : 0
        const input = data?.value
        const files: SectionFiles = { areas: {} }
        if (data) files.main = data.file
        if (mode === 'new') {
            add({ mode, start, gap, columns: Number(fields.get('columns')), rows: Number(fields.get('rows')) }, input, files)
            return
        }
        const placement: LayoutPatternPlacement = mode === 'reuse' ? { mode, patternId: id, start, gap } : {
            mode, patternId: id, start, gap, copyReports: reports.filter((_, i) => fields.get('report' + i) === 'copy'),
        }
        if (Object.keys(areas).length) {
            const bound = independent.filter(a => areas[a.id])
            placement.areaData = Object.fromEntries(bound.map(a => [a.id, areas[a.id].value]))
            files.areas = Object.fromEntries(bound.map(a => [a.id, areas[a.id].file]))
        }
        add(placement, input, files)
    }
    const selectLabel = ja ? 'JSONを選択（任意）' : 'Choose JSON (optional)'
    return <Dialog header={title} visible modal onHide={close} className={styles.placement} closable={!busy} closeOnEscape={!busy}>
        <form className={styles.inspector} inert={busy} onSubmit={event => {
            event.preventDefault()
            submit(new FormData(event.currentTarget))
        }}>
            <div className={styles.placementModes} role="group" aria-label={ja ? '追加方法' : 'Placement type'}>
                {modes.map(option => (current || option.value !== 'new') && <button key={option.value} type="button"
                    aria-pressed={mode === option.value} onClick={() => setMode(option.value)}>{option.title}</button>)}
            </div>
            {mode === 'new' ? <div className={styles.placementGrid}>
                <label className={styles.field}>{ja ? '列数' : 'Columns'}<input required type="number" min="1" defaultValue="2" name="columns" /></label>
                <label className={styles.field}>{ja ? '1ページの行数' : 'Rows per page'}<input required type="number" min="1" defaultValue="2" name="rows" /></label>
            </div> : <>
                <label className={styles.field}>
                    {mode === 'reuse' ? (ja ? '配置枠と帳票を共有するパターン' : 'Pattern to share (grid and reports)') :
                        (ja ? '複製元のパターン（配置枠は別々に編集）' : 'Source pattern (independent grid)')}
                    <select name="pattern" value={id} onChange={e => { setId(e.target.value); setAreas({}) }}>
                        {Object.entries(layout.patterns).map(([key, pattern]) => <option key={key} value={key}>
                            {patternName(key, ja)} · {pattern.areas ? pattern.areas.length + (ja ? ' 領域' : ' areas') : pattern.master.columns + ' × ' + pattern.master.rows}
                        </option>)}
                    </select>
                </label>
                {imported && <small className={styles.placementNote}>
                    <i aria-hidden className="pi pi-file-pdf" />
                    {ja ? 'PDFの原画・固定要素は引き継ぎません' : 'Excludes PDF artwork and fixed elements'}
                </small>}
                {mode === 'duplicate' && reports.length > 0 && <ReportCopies key={id} layout={layout} reports={reports} ja={ja} />}
            </>}
            <div className={styles.placementGrid}>
                <label className={styles.field}>{ja ? '開始位置' : 'Start position'}
                    <select name="start" value={start} onChange={e => setStart(e.target.value as 'page' | 'after')}>
                        {current && <option value="after">{ja ? '前の続き' : 'After previous pattern'}</option>}
                        <option value="page">{ja ? '新しいページ' : 'New page'}</option>
                    </select>
                </label>
                {start === 'after' && <label className={styles.field}>{ja ? '間隔' : 'Gap'} ({UnitUtils.getUnitLabel(unit)})
                    <input required type="number" min="0" step="any" defaultValue="0" name="gap" /></label>}
            </div>
            <div className={styles.field}>
                <span className={styles.placementData}>
                    {ja ? '今回の配置のデータ' : 'Data for this placement'}
                    {mode !== 'new' && !hasDetail && <small>{ja ? '明細は追加後に編集' : 'Edit details after adding'}</small>}
                </span>
                <Button type="button" size="small" outlined icon="pi pi-database" label={data?.file.path ?? selectLabel}
                    onClick={() => chooseJson(setData)} />
            </div>
            {independent.map(area => <div className={styles.field} key={area.id}>
                {ja ? '独立した領域 ' : 'Independent area '}{area.id}
                <Button type="button" size="small" outlined icon="pi pi-database" label={areas[area.id]?.file.path ?? selectLabel}
                    onClick={() => chooseJson(input => setAreas({ ...areas, [area.id]: input }))} />
            </div>)}
            <div className={styles.bar}>
                <Button type="button" size="small" text label={ja ? 'キャンセル' : 'Cancel'} onClick={close} />
                <Button type="submit" size="small" loading={busy}
                    label={ja ? '追加' : 'Add'} />
            </div>
        </form>
    </Dialog>
}
