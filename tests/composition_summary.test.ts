import { describe, expect, it } from 'vitest'
import { emptyLayout, paginateComposition } from 'tsreport-core'
import { paperDimensions, placementWidth, publicationCounts } from '@/app/[lang]/editor/composition_summary'

describe('layout publication indicators', () => {
    it('distinguishes a full-width item from an ordinary item next to a free slot', () => {
        const { data } = emptyLayout(480, 600, 2, 3)
        const source = data.sections[0]
        source.records = [850, 500, 800, 700, 1200].map(price => ({ design: 'blank', values: { price } }))
        source.rules = { flow: {
            filter: { expression: 'field.price >= 800' },
            calculate: { amount: 'field.price + 10' },
            details: [{ when: { expression: 'field.price !== 800' }, placement: { columnSpan: 'all' } }],
        } }
        const pages = paginateComposition(data)
        expect(publicationCounts(data, pages)).toEqual({ total: 5, shown: 3, excluded: 2, independent: 0 })
        const [sheet] = pages
        expect(sheet.items.map(item => placementWidth(data, sheet, item, true))).toEqual(['全幅', '2列中1列分', '全幅'])
        expect(sheet.items.map(item => placementWidth(data, sheet, item, false))).toEqual(['Full width', '1 of 2 columns', 'Full width'])
        source.rules.flow!.filter = { expression: 'false' }
        expect(publicationCounts(data, paginateComposition(data))).toEqual({ total: 5, shown: 0, excluded: 5, independent: 0 })
    })

    it('counts independent rows but excludes copies and child placements', () => {
        const { data } = emptyLayout(480, 600, 2, 3)
        const source = data.sections[0]
        data.patterns.pattern1.areas = [
            { id: 'A', x: 0, y: 0, width: 480, height: 100, columns: 1, rows: 1, source: { type: 'main' } },
            { id: 'B', x: 0, y: 100, width: 480, height: 100, columns: 1, rows: 1, source: { type: 'same', from: 'A' } },
            { id: 'C', x: 0, y: 200, width: 480, height: 100, columns: 1, rows: 1, source: { type: 'children', field: 'ingredients', from: 'A' } },
            { id: 'D', x: 0, y: 300, width: 480, height: 100, columns: 3, rows: 1, source: { type: 'independent' } },
        ]
        source.records = [{ design: 'blank', values: { name: 'Meal', ingredients: [{ name: 'Water' }] } }]
        source.areaRecords = { D: [{ design: 'blank', values: { name: 'Side' }, placement: { columnSpan: 2 } }] }
        const pages = paginateComposition(data)
        expect(pages[0].items).toHaveLength(4)
        expect(publicationCounts(data, pages)).toEqual({ total: 2, shown: 2, independent: 1, excluded: 0 })
        const side = pages[0].items.find(item => item.area === 'D')!
        expect(placementWidth(data, pages[0], side, true)).toBe('3列中2列分')
        expect(placementWidth(data, pages[0], side, false)).toBe('2 of 3 columns')
    })

    it('excludes headings, vacant cells and filler reports, keeping shared data distinct by section', () => {
        const { data } = emptyLayout(480, 600, 2, 3)
        const source = data.sections[0]
        const item = { design: 'blank', values: { name: 'Tea' } }
        source.records = [{ design: 'blank', heading: true, values: { title: 'Drinks' } }, item,
            { design: 'blank', generated: true, values: {} }, { design: 'blank', vacant: true, values: {} }]
        data.sections.push({ ...source, records: [item], rules: { flow: { filter: { expression: 'false' } } } })
        const pages = paginateComposition(data)
        expect(publicationCounts(data, pages)).toEqual({ total: 2, shown: 1, excluded: 1, independent: 0 })
        expect(publicationCounts(data, pages, 0).shown).toBe(1)
        expect(publicationCounts(data, pages, 1).shown).toBe(0)
    })

    it('uses nominal A-series dimensions and preserves actual and custom dimensions', () => {
        expect(paperDimensions(595, 842, 'mm')).toEqual({ label: 'A4 · 210 × 297 mm', actual: '209.9 × 297.04 mm' })
        expect(paperDimensions(842, 595, 'mm').label).toBe('A4 · 297 × 210 mm')
        expect(paperDimensions(612, 792, 'inch').label).toBe('Letter · 8.5 × 11 inch')
        expect(paperDimensions(480, 600, 'mm').label).toBe('169.33 × 211.67 mm')
    })
})
