import { useState } from 'react'
import { Button } from 'primereact/button'
import type { PatternExclusion, PatternSharingPlan } from 'tsreport-core'
import type { PageAudit } from '@/lib/common/report/composition'
import { UnitUtils, type DisplayUnit } from '@/lib/common/utils/unit_utils'
import styles from './composition_dialog.module.css'

type Props = {
    unit: DisplayUnit
    ja: boolean
    plan: PatternSharingPlan<PageAudit>
    tolerance: number
    sizeTolerance: number
    recalculate(value: number, sizeTolerance: number): void
    apply(selected: Set<string>): void
    cancel(): void
}

const reasons: Record<PatternExclusion, [string, string]> = {
    structure: ['同じ用紙・配置規則の候補なし', 'No matching paper and grid rules'],
    fields: ['データ項目の構成が異なる', 'Different data fields'],
    geometry: ['寸法差または用紙の範囲外', 'Outside tolerance or paper'],
    pagination: ['改ページ・掲載順が変わる', 'Pagination or order would change'],
    artwork: ['描画の分断・重なり・はみ出しを否定できない', 'Cannot rule out split artwork, overlap or overflow'],
    custom: ['個別の帳票・領域設定またはデータ不足', 'Custom reports, areas or insufficient data'],
}

export default function PatternSharing({ unit, plan, ja, tolerance, sizeTolerance, apply, cancel, recalculate }: Props) {
    const all = () => new Set(plan.matches.map(m => m.source))
    const [selected, setSelected] = useState(all)
    const display = (pt: number) => UnitUtils.ptToDisplayRounded(pt, unit)
    const unitLabel = UnitUtils.getUnitLabel(unit)
    const [difference, setDifference] = useState(tolerance)
    const [size, setSize] = useState(String(sizeTolerance))
    const stale = !size || difference !== tolerance || Number(size) !== sizeTolerance
    const pages = new Set<number>()
    for (const match of plan.matches) if (selected.has(match.source)) {
        for (const page of match.pages) pages.add(page)
        for (const page of match.targetPages) pages.add(page)
    }
    return <section className={styles.review}>
        <h3>{ja ? 'パターンの統一' : 'Share patterns'}</h3>
        <p>{ja ? '掲載ページと順序は変わりません。統一後は、同じパターンを使う枠に帳票デザインの編集が反映されます。' :
            'Page contents and order are preserved. Design edits will affect all placements of the shared pattern.'}</p>
        <p>{ja ? '配置領域の幅・高さが異なる場合は、各ページの枠を保って配置規則を共有します。小さい方を基準に比較します。0%でこの機能をオフにできます。' :
            'Keep the original frames when sharing grids of different sizes. Each dimension is compared with the smaller one. Set 0% to disable this option.'}</p>
        <form className={styles.bar} onSubmit={e => { e.preventDefault(); recalculate(difference, Number(size)) }}>
            <label>{ja ? '配置領域の寸法差' : 'Region size difference'} (%) <input type="number" required min="0" step="any"
                value={size} onChange={e => setSize(e.target.value)} /></label>
            <label>{ja ? '統一後の枠の変化' : 'Frame tolerance'} ({unitLabel}) <input key={unit} type="number" required min="0" step="any"
                defaultValue={Number.isFinite(difference) ? display(difference) : ''} onChange={e => setDifference(UnitUtils.displayToPt(e.currentTarget.valueAsNumber, unit))} /></label>
            <Button size="small" type="submit" outlined label={ja ? '再計算' : 'Recalculate'} />
        </form>
        <p aria-live="polite"><strong>{ja ? 'パターン数' : 'Patterns'} {plan.count} → {plan.count - selected.size}</strong>
            {' · '}{ja ? '対象ページ' : 'Pages'} {pages.size} / {plan.pageCount} · {ja ? '判定済みの許容差' : 'Checked tolerance'} {sizeTolerance}% / {display(tolerance)} {unitLabel}</p>
        <div className={styles.bar}>
            <Button size="small" label={ja ? '選択したパターンを統一' : 'Apply selection'}
                disabled={!selected.size || stale} onClick={() => apply(selected)} />
            <Button size="small" outlined label={ja ? '統一せずに戻る' : 'Keep original'} onClick={cancel} />
        </div>
        {plan.matches.length === 0 ? <p>{ja ? '統一できるパターンがありません。' : 'No matching patterns.'}</p> :
            <table><thead><tr>
                <th><label><input type="checkbox" checked={selected.size === plan.matches.length}
                    onChange={e => setSelected(e.target.checked ? all() : new Set())} />{ja ? 'すべて' : 'All'}</label></th>
                <th>{ja ? '統一先' : 'Target'}</th><th>{ja ? '対象ページ → 統一先のページ' : 'Pages → target pages'}</th>
                <th>{ja ? '配置領域の寸法差' : 'Region size difference'}</th>
                <th>{ja ? '統一後の枠の変化' : 'Frame change'}</th>
            </tr></thead><tbody>{plan.matches.map(m => <tr key={m.source}>
                <td><label><input type="checkbox" checked={selected.has(m.source)} onChange={e => {
                    const next = new Set(selected)
                    if (e.target.checked) next.add(m.source)
                    else next.delete(m.source)
                    setSelected(next)
                }} />{m.source}</label></td><td>{m.target}</td>
                <td>{m.pages.join(', ')} → {m.targetPages.join(', ')}</td><td>{m.sizeDifference === undefined ? '—' : m.sizeDifference.toFixed(2) + '%'}</td>
                <td>{display(m.difference)} {unitLabel}</td>
            </tr>)}</tbody></table>}
        <details><summary>{ja ? '対象外のパターンと理由' : 'Excluded patterns and reasons'} ({plan.exclusions.length})</summary>
            {plan.exclusions.map(x => <p key={x.id}>{x.id} · p. {x.pages.join(', ')} · {reasons[x.reason][ja ? 0 : 1]}</p>)}
        </details>
    </section>
}
