'use client'

import { useMemo, useState } from 'react'
import { commonReportFields, planRevision, revisionRecords, pageLayoutFromComposition,
    type PageLayoutProject, type RevisionDecision, type CompositionPage, type LayoutPatternSection,
    type LayoutPage, type ResolvedLayoutReports } from 'tsreport-core'
import type { PageAudit, CompositionProject } from '@/lib/common/report/composition'
import { startPatternEdit } from './composition_pattern'
import { UnitUtils, type DisplayUnit } from '@/lib/common/utils/unit_utils'
import { readJson } from './json_binding'
import { formatJson } from './json_format'
import styles from './revision_panel.module.css'

type Parent = PageLayoutProject<PageAudit>
type Props = {
    unit: DisplayUnit
    chooseJson(bind: (value: string, path: string) => void): void
    parent: Parent
    project: CompositionProject
    section: LayoutPatternSection
    pages: LayoutPage[]
    sheet: CompositionPage
    selected: number
    resolved: ResolvedLayoutReports
    json?: { path: string; content: string }
    ja: boolean
    cancel(): void
    apply(value: Parent): void
    jump(page: number): void
}
function fields(text: string) {
    return text.split(',').map(s => s.trim()).filter(Boolean)
}

type Plan = ReturnType<typeof planRevision<PageAudit>>

export function revisionLinks(parent: Parent, plan: Plan, decisions: RevisionDecision[]) {
    const files = parent.layout.dataFiles
    const detach = new Set<string>()
    if (files) for (const [i, change] of plan.changes.entries()) {
        if (files[change.dataset] && (decisions[i] === 'accept' || decisions[i] === 'vacate')) detach.add(change.dataset)
    }
    return Array.from(detach)
}

export function applyRevision(plan: Plan, decisions: RevisionDecision[], detach: string[]) {
    const next = plan.apply(decisions)
    if (!detach.length) return next
    const files = {...next.layout.dataFiles}
    for (const key of detach) delete files[key]
    return {...next, layout:{...next.layout,dataFiles:Object.keys(files).length ? files : undefined}}
}

export default function RevisionPanel({ unit, chooseJson, parent, project, section, pages, sheet, selected, resolved, json, ja, cancel, apply, jump }: Props) {
    const frozen = !!parent.layout.snapshot
    const item = sheet.items[selected]
    const id = item?.pattern ?? section.patternId
    const area = item?.area
    const key = area && section.areaDataKeys?.[area] || section.dataKey
    const keys = Object.keys(parent.datasets)
    const [tab, setTab] = useState(0)
    const [datasets, setDatasets] = useState([key])
    const [identity, setIdentity] = useState(() => revisionRecords(parent.datasets, key).find(r => r.revision)?.revision?.fields.join(',') ?? '')
    const [add, setAdd] = useState(false)
    const [sort, setSort] = useState(false)
    const [input, setInput] = useState(() => json ? formatJson(json.content) : '')
    const [issue, setIssue] = useState('')
    const [plan, setPlan] = useState<Plan>()
    const [decisions, choose] = useState<RevisionDecision[]>([])
    const detach = useMemo(() => plan ? revisionLinks(parent,plan,decisions) : [], [parent,plan,decisions])
    const [offset, setOffset] = useState(0)
    const [common, setCommon] = useState<Awaited<ReturnType<typeof commonReportFields>>>()
    const [tolerance, setTolerance] = useState(0)
    const measure = (pt: number) => UnitUtils.ptToDisplayRounded(pt,unit)
    const unitLabel = UnitUtils.getUnitLabel(unit)
    const datasetLabels = useMemo(() => {
        const labels = new Map<string,string>()
        for (const [i, part] of parent.layout.sections.entries()) {
            if (part.kind !== 'pattern') continue
            const placement = (ja ? '配置 ' : 'Placement ') + (i+1)
            if (!labels.has(part.dataKey)) labels.set(part.dataKey, placement + (ja ? ' · 主一覧' : ' · Main list'))
            for (const [j, region] of (parent.layout.patterns[part.patternId].areas ?? []).entries()) {
                const dataset = part.areaDataKeys?.[region.id]
                if (dataset && !labels.has(dataset)) labels.set(dataset, placement + (ja ? ' · 領域 ' : ' · Area ') + (j+1))
            }
        }
        return Object.fromEntries(Object.keys(parent.datasets).map((dataset,i) => {
            const file = parent.layout.dataFiles?.[dataset]
            const label = labels.get(dataset) ?? (ja ? '一覧 ' : 'List ') + (i+1)
            return [dataset,file ? label + ' · ' + file.path : label]
        }))
    }, [parent,ja])
    const [names, setNames] = useState<string[]>([])
    const [loading, setLoading] = useState(false)
    const locations = useMemo(() => {
        const result = new Map<object, Set<number>>()
        for (const p of pages) if (p.kind === 'pattern') for (const i of p.sheet.items) {
            const found = result.get(i.record.sourceValues ?? i.record.values) ?? new Set<number>()
            found.add(p.sheet.number)
            result.set(i.record.sourceValues ?? i.record.values, found)
        }
        return result
    }, [pages])
    function compare() {
        const parsed = readJson(input,ja)
        if ('message' in parsed) return setIssue(parsed.message)
        const source = parsed.value
        const rows = source && typeof source === 'object' && 'rows' in source ? source.rows : source
        if (!Array.isArray(rows) || rows.some(row=>!row || typeof row !== 'object' || Array.isArray(row)))
            return setIssue(ja ? '商品一覧をオブジェクトの配列で入力してください。' : 'Enter the product list as an array of objects.')
        let result: Plan
        try {
            result = planRevision(parent, rows, {
                fields: fields(identity), datasets, appendTo: add ? key : undefined, reorder: sort, batch: crypto.randomUUID(),
            })
        } catch (error) {
            if (!(error instanceof Error)) throw error
            setIssue(error.message)
            return
        }
        setIssue('')
        setOffset(0)
        setPlan(result)
        choose(result.changes.map(() => 'defer'))
    }
    function commit() {
        let result: Parent
        try {
            result = applyRevision(plan!,decisions,detach)
        } catch (error) {
            if (!(error instanceof Error)) throw error
            setIssue(error.message)
            return
        }
        apply(result)
    }
    async function inspect() {
        setLoading(true)
        try {
            const result = await commonReportFields(project, id, area, tolerance)
            setCommon(result)
            setNames(result.fields.filter(f => !result.differences.get(f.name)).map(f => f.name))
        } finally { setLoading(false) }
    }
    function promote() {
        const edit = startPatternEdit(project, sheet, selected, next => {
            const pattern = next.templates![id]
            const pair = area ? pattern.areas![area] : pattern
            pair.replaced = { ...pair.replaced, detail: [...pair.replaced?.detail ?? [], ...names] }
            apply(pageLayoutFromComposition(next, parent, resolved))
        }, cancel)
        const detail = edit.template.bands.find(b => b.type === 'detail')
        if (!detail) throw new Error('Expected a detail band')
        const fields = common!.fields.filter(f => names.includes(f.name)).map(f => f.item)
        const bands = edit.template.bands.map(b => b === detail ? { ...b, elements: [...fields, ...b.elements] } : b)
        edit.apply({ ...edit.template, bands })
    }
    const labels = ja ? { change: '変更', conflict: '競合', remove: '廃番', move: '並べ替え', add: '追加' }
        : { change: 'Change', conflict: 'Conflict', remove: 'Remove', move: 'Reorder', add: 'Add' }
    const tabs = ja ? ['商品データの改訂', '共通レポート', '台割・見開き'] : ['Update data', 'Shared report', 'Spreads']
    return <div className={styles.panel}>
        <div className={styles.bar}>
            {tabs.map((label, i) => <button key={label} aria-pressed={tab === i} onClick={() => setTab(i)}>{label}</button>)}
            <b>{datasetLabels[key]}</b>
            <button onClick={cancel}>{ja ? '閉じる' : 'Close'}</button>
        </div>
        {frozen && <p>{ja ? '固定版では比較・閲覧のみ可能です。変更を反映するにはツールバーで固定を解除してください。' : 'Unfreeze the snapshot before applying changes.'}</p>}
        {tab === 0 && issue && <p role="alert">{issue}</p>}
        {tab === 0 && (!plan ? <>
            <p>{ja ? '照合先を選択し、商品一覧の全件を指定します。入力にない商品は廃番候補になります。初回は現在値を基準にします。' : 'Use a complete list. Missing products are proposed for withdrawal. The current values form the first baseline.'}</p>
            <div className={styles.bar}>
                <label>{ja ? '識別項目（カンマ区切り）' : 'Key fields, comma separated'} <input value={identity} onChange={e => setIdentity(e.target.value)} /></label>
                <label><input type="checkbox" checked={sort} onChange={e => setSort(e.target.checked)} />{ja ? '入力順に並べる' : 'Reorder'}</label>
                <label><input type="checkbox" checked={add} onChange={e => setAdd(e.target.checked)} />{ja ? '追加先' : 'Append to'} {datasetLabels[key]}</label>
            </div>
            <div className={styles.bar}>
                <select multiple aria-label={ja ? '照合先' : 'Datasets'} value={datasets} onChange={e => setDatasets(Array.from(e.target.selectedOptions, o => o.value))}>
                    {keys.map(k => <option key={k} value={k}>{datasetLabels[k]}</option>)}
                </select>
                <button onClick={() => setDatasets(keys)}>{ja ? '全件選択' : 'Select all'}</button>
                <button onClick={() => chooseJson(text => {setInput(formatJson(text)); setIssue('')})}>{ja ? 'JSONデータを選択' : 'Select JSON data'}</button>
                {json && <button onClick={() => {setInput(formatJson(json.content)); setIssue('')}}>{json.path}</button>}
            </div>
            <textarea aria-label={ja ? '商品一覧JSON' : 'Product JSON'} rows={12} value={input} onChange={e => {setIssue(''); setInput(e.target.value)}} onBlur={()=>setInput(formatJson(input))} />
            <button disabled={!input || !fields(identity).length || !datasets.length || add && !datasets.includes(key)} onClick={compare}>{ja ? '差分を確認' : 'Compare'}</button>
        </> : <>
            <div className={styles.bar}>
                <b>{ja ? '差分' : 'Changes'} {plan.changes.length} · {labels.conflict} {plan.changes.filter(c => c.conflict).length}</b>
                <button onClick={() => choose(plan.changes.map(c => c.conflict || c.kind === 'remove' ? 'defer' : 'accept'))}>{ja ? '競合・廃番以外を選択' : 'Accept except conflicts and withdrawals'}</button>
                <button onClick={() => {setIssue(''); setPlan(undefined)}}>{ja ? '戻る' : 'Back'}</button>
                <button disabled={frozen} onClick={commit}>{detach.length ?
                    (ja ? '紐付けを解除して改訂を反映' : 'Unlink and apply revisions') :
                    (ja ? '選択を反映・基準を保存' : 'Apply and store baseline')}</button>
                <button disabled={!offset} onClick={() => setOffset(offset - 100)}>‹</button>
                {decisions.length ? offset + 1 : 0}–{Math.min(offset + 100, decisions.length)}
                <button disabled={offset + 100 >= decisions.length} onClick={() => setOffset(offset + 100)}>›</button>
            </div>
            {!!detach.length && <div role="status">
                {ja ? '元のJSONは変更せず、次の一覧をレイアウト内に保存します。' : 'These lists will be stored in the layout. The source JSON files stay unchanged.'}
                <ul>{detach.map(k=><li key={k}>{datasetLabels[k]}</li>)}</ul>
            </div>}
            <table><thead><tr>{(ja ? ['種別','掲載先・現ページ','商品・項目','前回','現在','入力','操作'] : ['Type','Location','Key / field','Base','Local','New','Action']).map(h => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{plan.changes.slice(offset, offset + 100).map((c, j) => {
                const i = j + offset
                const source = parent.datasets[c.dataset]
                const values = Array.isArray(source) ? source[c.index]?.values : source.rows[c.index]
                return <tr key={i} data-conflict={c.conflict}><td>{labels[c.kind]}{c.conflict && ' !'}</td>
                    <td>{datasetLabels[c.dataset]} {c.index >= 0 && '#' + (c.index + 1)} {values && Array.from(locations.get(values) ?? []).map(n => ' P.' + n)}</td>
                    <td>{c.key && JSON.parse(c.key).join(' / ')} {c.field}</td>{[c.before, c.local, c.incoming].map((v, k) => <td key={k}>{JSON.stringify(v)}</td>)}
                    <td><select value={decisions[i]} onChange={e => { const next = decisions.slice(); next[i] = e.target.value as RevisionDecision; setIssue(''); choose(next) }}>
                        <option value="defer">{ja ? '保留' : 'Defer'}</option>
                        <option value="accept">{ja ? '反映' : 'Apply'}</option>
                        {c.field && <option value="keep">{ja ? '手修正を維持' : 'Keep local'}</option>}
                        {c.kind === 'remove' && <option value="vacate">{ja ? '空枠を残す' : 'Vacate'}</option>}
                    </select></td>
                </tr>
            })}</tbody></table>
        </>)}
        {tab === 1 && <>
            <p>{ja ? '全掲載先で項目名、種類、位置、寸法、書式が一致する項目を抽出します。選択した項目は元の描画から編集可能な帳票要素に変わります。' : 'Promote identical fields to editable report elements. Other artwork stays native.'}</p>
            <label>{ja ? '先頭の明細との位置・寸法の許容差' : 'Geometry tolerance from first placement'} ({unitLabel})
                <input type="number" min={0} step={UnitUtils.getInputStep(unit)} disabled={loading} value={measure(tolerance)}
                    onChange={e => { setTolerance(UnitUtils.displayToPt(Number(e.target.value),unit)); setCommon(undefined) }} /></label>
            <button disabled={loading || tolerance < 0 || !item || item.record.heading || !!resolved[(area ? parent.layout.patterns[id].reports?.areas?.[area] : parent.layout.patterns[id].reports)?.detail ?? '']} onClick={inspect}>{ja ? '共通項目を抽出' : 'Find shared fields'}</button>
            {common && <>
                <p>{datasetLabels[key]} · {common.count} {ja ? '件に反映。除外した項目' : 'placements. Excluded'} {common.excluded.join(', ')}</p>
                {common.fields.map(({name, item}) => <label key={name}><input type="checkbox" checked={names.includes(name)} onChange={e => setNames(e.target.checked ? [...names, name] : names.filter(n => n !== name))} /> {name} · {item.kind === 'image' ? (ja ? '画像' : 'Image') : (ja ? '文字' : 'Text')} · ({measure(item.x)}, {measure(item.y)}) {measure(item.width)} × {measure(item.height)} {unitLabel}
                    {' · Δ '}{measure(common.differences.get(name) ?? 0)} {unitLabel}</label>)}
                <button disabled={frozen || !names.length || common.count < 2} onClick={promote}>{ja ? '共通レポートに追加' : 'Add to shared report'}</button>
            </>}
        </>}
        {tab === 2 && <div className={styles.spreads}>
            {pages.map((p,i) => <button key={i} onClick={() => jump(i + 1)}>P.{i + 1} · {p.kind === 'legacy' ? (ja ? '挿入ページ' : 'Inserted page') : (ja ? '配置 ' : 'Placement ') + (p.definition+1)}
                {p.kind === 'pattern' ? ' · ' + p.sheet.items.length + (ja ? '件' : ' items') : (ja ? ' · 帳票' : ' · Report')}</button>)}
        </div>}
    </div>
}
