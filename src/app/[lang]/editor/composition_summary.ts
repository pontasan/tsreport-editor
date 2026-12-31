import type { CompositionPage, PageRecord } from 'tsreport-core'
import type { CompositionData } from '@/lib/common/report/composition'
import { UnitUtils, type DisplayUnit } from '@/lib/common/utils/unit_utils'
import { PAGE_SIZES } from './reducer'

// Count source rows per section, not the number of frames occupied by the same data.
export function publicationCounts(data: CompositionData, pages: readonly CompositionPage[], section?: number) {
    const placed = new Map<number, Set<object>>()
    for (const sheet of pages) for (const item of sheet.items) {
        const index = item.sectionIndex ?? sheet.sectionIndex!
        const { record } = item
        if ((section !== undefined && section !== index) || item.repeated || record.generated || record.heading || record.vacant) continue
        let values = placed.get(index)
        if (!values) placed.set(index, values = new Set())
        values.add(record.sourceValues ?? record.values)
    }
    let total = 0, shown = 0, independent = 0
    function count(rows: PageRecord[], placedValues: Set<object> | undefined) {
        for (const row of rows) {
            if (row.heading || row.vacant || row.generated) continue
            total++
            if (placedValues?.has(row.sourceValues ?? row.values)) shown++
        }
    }
    for (const [index, source] of data.sections.entries()) {
        if (section !== undefined && section !== index) continue
        const values = placed.get(index)
        count(source.records, values)
        const before = shown
        if (source.areaRecords) for (const rows of Object.values(source.areaRecords)) count(rows, values)
        independent += shown - before
    }
    return { total, shown, independent, excluded: total - shown }
}

export function placementWidth(data: CompositionData, page: CompositionPage, item: CompositionPage['items'][number], ja: boolean) {
    const span = item.columnSpan
    if (span === undefined) return
    const pattern = data.patterns[item.pattern ?? page.pattern!]
    const grid = item.area !== undefined ? pattern.areas!.find(a => a.id === item.area)!
        : item.sectionOrigin ? (page.number % 2 ? pattern.right : pattern.left) ?? pattern.master : page.master
    if (grid.columns === 1) return
    if (span === grid.columns) return ja ? '全幅' : 'Full width'
    return ja ? grid.columns + '列中' + span + '列分' : span + ' of ' + grid.columns + ' columns'
}

export function paperDimensions(width: number, height: number, unit: DisplayUnit) {
    const w = Math.round(Math.min(width, height)), h = Math.round(Math.max(width, height))
    const name = Object.keys(PAGE_SIZES).find(id => PAGE_SIZES[id].width === w && PAGE_SIZES[id].height === h)
    const value = (pt: number) => UnitUtils.ptToDisplayRounded(pt, unit)
    const suffix = ' ' + UnitUtils.getUnitLabel(unit)
    const actual = value(width) + ' × ' + value(height) + suffix
    if (!name) return { label: actual }
    // The editor stores standard formats in whole points. Only round the nominal metric label.
    const size = unit === 'mm' && /^[AB]\d$/.test(name)
        ? Math.round(value(width)) + ' × ' + Math.round(value(height)) + suffix : actual
    return { label: name + ' · ' + size, actual }
}
