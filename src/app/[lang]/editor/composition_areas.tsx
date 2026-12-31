'use client'

import { useState } from 'react'
import { Button } from 'primereact/button'
import { Dialog } from 'primereact/dialog'
import {
    compositionAreas, regroupCompositionPage, setCompositionAreas,
    type AreaSource, type CompositionArea,
} from 'tsreport-core'
import type { CompositionProject } from '@/lib/common/report/composition'
import type { DataFile } from './pattern_placement'
import { UnitUtils, type DisplayUnit } from '@/lib/common/utils/unit_utils'
import styles from './composition_dialog.module.css'

type Props = {
    unit: DisplayUnit
    chooseJson(bind: (data: DataFile) => void): void
    project: CompositionProject
    sectionIndex: number
    initial?: string
    ja: boolean
    title: string
    close(): void
    apply(project: CompositionProject, files: Record<string, DataFile>): Promise<void>
}

export default function CompositionAreas({ unit, chooseJson, project, sectionIndex, initial, ja, title, close, apply }: Props) {
    const section = project.data.sections[sectionIndex]
    const pattern = project.data.patterns[section.pattern]
    const { width, height } = pattern.master
    const [areas, setAreas] = useState(() => compositionAreas(project, section.pattern))
    const [selected, select] = useState(initial ?? areas[0].id)
    const [link, setLink] = useState<string>()
    const [files, setFiles] = useState<Record<string, DataFile>>({})
    const [busy, setBusy] = useState(false)
    const [regroup, setRegroup] = useState(false)
    const area = areas.find(a => a.id === selected)!
    const source = area.source
    const audit = project.audit[Number(section.furniture[0]?.design.split('_')[0])]
    const canRegroup = audit && !section.rules && !pattern.areas && !project.templates?.[section.pattern] && section.furniture.length === 1 &&
        !section.records.some(r => r.heading || r.placement) && areas.every(a => ['main', 'continue'].includes(a.source.type))
    const bound = !!section.areaRecords?.[selected] || !!files[selected]
    const referenced = areas.some(a => 'from' in a.source && a.source.from === selected)
    const labels = {
        main: ja ? '先頭から' : 'Start of list',
        continue: ja ? '続きから' : 'Continue',
        independent: ja ? '別のデータ' : 'Separate data',
        same: ja ? '同じデータ' : 'Same records',
        children: ja ? '子明細' : 'Child records',
    }
    function patch(changes: Partial<CompositionArea>) {
        setAreas(areas.map(a => a.id === selected ? { ...a, ...changes } : a))
    }
    function choose(target: CompositionArea) {
        if (link && link !== target.id && target.source.type !== 'main' && !files[target.id] && !section.areaRecords?.[target.id]) {
            setAreas(areas.map(a => a === target ? { ...a, source: { type: 'continue', from: link } } : a))
        }
        setLink(undefined)
        select(target.id)
    }
    function changeSource(type: AreaSource['type']) {
        const from = 'from' in source ? source.from : areas.find(a => a.source.type === 'main')!.id
        if (type === 'independent') patch({ source: { type } })
        else if (type === 'children') patch({ source: { type, from, field: '' } })
        else if (type === 'same' || type === 'continue') patch({ source: { type, from } })
    }
    function add() {
        let n = 1
        let id = 'B'
        while (areas.some(a => a.id === id)) {
            n++
            id = n < 26 ? String.fromCharCode(65 + n) : 'A' + (n + 1)
        }
        const gap = area.rowGap ?? 0
        const rows = Math.max(1, Math.floor(area.rows / 2))
        const h = (area.height - gap) * rows / Math.max(2, area.rows)
        const upper = { ...area, rows, height: h }
        const lower: CompositionArea = { ...area, id, source: { type: 'continue', from: selected },
            y: area.y + h + gap, height: area.height - gap - h, rows: Math.max(1, area.rows - rows) }
        setAreas([...areas.map(a => {
            if (a === area) return upper
            if (a.source.type === 'continue' && a.source.from === selected) return { ...a, source: { ...a.source, from: id } }
            return a
        }), lower])
        setLink(undefined)
        select(id)
    }
    async function submit() {
        setBusy(true)
        try {
            const next = canRegroup && regroup
                ? await regroupCompositionPage(project, sectionIndex, areas, audit.analysis)
                : setCompositionAreas(project, section.pattern, areas)
            await apply(next, files)
        } finally {
            setBusy(false)
        }
    }
    const fields = [
        ['x', 'X'], ['y', 'Y'], ['width', ja ? '幅' : 'Width'], ['height', ja ? '高さ' : 'Height'],
        ['columns', ja ? '列数' : 'Columns'], ['rows', ja ? '行数' : 'Rows'],
        ['columnGap', ja ? '列間隔' : 'Column gap'], ['rowGap', ja ? '行間隔' : 'Row gap'],
    ] as const
    return <Dialog visible header={title} onHide={close} modal closable={!busy} closeOnEscape={!busy} style={{ width: 'min(49rem, 96vw)' }}>
        <form onSubmit={e => { e.preventDefault(); void submit() }}>
            <fieldset disabled={busy} className={styles.areas}>
                <div className={styles.map}>
                    <div className={styles.paper} style={{ aspectRatio: width / height, width: `${21 * width / height}rem` }}>
                        {areas.map(a => <div key={a.id} className={styles.outline} style={{
                            left: 100 * a.x / width + '%', top: 100 * a.y / height + '%',
                            width: 100 * a.width / width + '%', height: 100 * a.height / height + '%',
                        }}>
                            <button type="button" aria-current={a === area} onClick={() => choose(a)}>
                                <b>{a.id}</b>　{a.columns} × {a.rows}<br />
                                {'from' in a.source && a.source.from + ' → '}{labels[a.source.type]}
                            </button>
                            <button type="button" className={styles.port} aria-label={a.id + (ja ? ' から次の枠に続ける' : ' continue to')}
                                onClick={() => setLink(link === a.id ? undefined : a.id)}><i className="pi pi-arrow-right" /></button>
                        </div>)}
                    </div>
                    <small>{link ? link + (ja ? ' の続きの枠を選択' : ' · Select destination') :
                        (ja ? '右下の矢印を押して、続きの枠を選択' : 'Click an arrow, then its destination')}</small>
                </div>
                <div className={styles.inspector}>
                    <div className={styles.bar}>
                        <strong>{ja ? '配置枠' : 'Area'} {selected} · {UnitUtils.getUnitLabel(unit)}</strong>
                        <Button type="button" size="small" text icon="pi pi-plus" label={ja ? '次の枠を追加' : 'Add next area'}
                            disabled={!!area.reserved?.length || !!area.rowWeights} onClick={add} />
                        <Button type="button" size="small" text icon="pi pi-trash" aria-label={ja ? '削除' : 'Delete'}
                            disabled={bound || referenced || source.type === 'main' || !!project.templates?.[section.pattern]?.areas?.[selected]}
                            onClick={() => { setAreas(areas.filter(a => a !== area)); select(areas.find(a => a !== area)!.id); setLink(undefined) }} />
                    </div>
                    <div className={styles.areaFields}>
                        {fields.map(([name, label]) => {
                            const count = name === 'columns' || name === 'rows'
                            return <label className={styles.field} key={selected + name + unit}>{label}
                                <input type="number" required min={count ? 1 : 0} step={count ? 1 : 'any'}
                                    defaultValue={count ? area[name] : UnitUtils.ptToDisplayRounded(area[name] ?? 0, unit)}
                                    onChange={e => {
                                        const value = e.currentTarget.valueAsNumber
                                        if (Number.isFinite(value)) patch({ [name]: count ? value : UnitUtils.displayToPt(value, unit) })
                                    }} />
                            </label>
                        })}
                        <label className={styles.field}>{ja ? '配置順' : 'Order'}
                            <select value={area.order ?? 'row'} onChange={e => patch({ order: e.target.value as CompositionArea['order'] })}>
                                <option value="row">{ja ? '横方向' : 'Across'}</option>
                                <option value="column">{ja ? '縦方向' : 'Down'}</option>
                            </select>
                        </label>
                        <label className={styles.field}>{ja ? 'データの流れ' : 'Data flow'}
                            <select value={source.type} disabled={source.type === 'main' || bound}
                                onChange={e => changeSource(e.target.value as AreaSource['type'])}>
                                {Object.entries(labels).map(([key, label]) =>
                                    <option key={key} value={key} disabled={key === 'main'}>{label}</option>)}
                            </select>
                        </label>
                        {'from' in source && <label className={styles.field}>{ja ? '参照元の枠' : 'Source area'}
                            <select value={source.from} onChange={e => patch({ source: { ...source, from: e.target.value } })}>
                                {areas.filter(a => a !== area).map(a => <option key={a.id}>{a.id}</option>)}
                            </select>
                        </label>}
                        {source.type === 'children' && <label className={styles.field}>{ja ? '配列の項目名' : 'Array field'}
                            <input required value={source.field} onChange={e => patch({ source: { ...source, field: e.target.value } })} />
                        </label>}
                    </div>
                    {(source.type === 'independent' || (source.type === 'main' && !section.records.length)) &&
                        <Button type="button" size="small" outlined label={files[selected]?.file.path ?? (ja ? 'JSONデータを選択' : 'Select JSON data')}
                            onClick={() => chooseJson(input => setFiles({ ...files, [selected]: input }))} />}
                </div>
            </fieldset>
            <div className={styles.bar}>
                {canRegroup && <label className={styles.meta}><input type="checkbox" checked={regroup} disabled={busy}
                    onChange={e => setRegroup(e.target.checked)} />{ja ? '元の位置を保って要素を振り分け直す' : 'Regroup artwork in place'}</label>}
                <div className={styles.spacer} />
                <Button type="button" size="small" text disabled={busy} label={ja ? 'キャンセル' : 'Cancel'} onClick={close} />
                <Button type="submit" size="small" loading={busy} label={ja ? '適用' : 'Apply'} />
            </div>
        </form>
    </Dialog>
}
