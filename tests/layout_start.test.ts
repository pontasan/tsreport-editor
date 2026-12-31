import { describe, expect, it } from 'vitest'
import {
    bindLayoutRows, compositionDefinition, layoutComposition, openPageLayout, pageLayoutFromReports, paginateComposition,
    savePageLayout, extractCompositionPage, inferPageSection, compositionCells, type ImportedPage,
} from 'tsreport-core'
import { startLayout, tracingLayout } from '@/app/[lang]/editor/layout_start'
import { documentStem } from '@/lib/common/utils/workspace_path'
import { imageEvidence } from '@/app/[lang]/editor/composition_batches'
import { isBindingEvidence } from '@/lib/common/report/binding_request'

const paper = { width: 300, height: 450 }

describe('layout starters', () => {
    it.each(['.json', '.layout', '.report'] as const)('shows one %s extension for a new workspace file', extension => {
        for (const input of ['ランチ', 'ランチ' + extension, 'ランチ' + extension.toUpperCase(), ' ランチ' + extension + extension + ' ']) {
            expect(documentStem(input, extension)).toBe('ランチ')
        }
        expect(documentStem('annual.2026' + extension, extension)).toBe('annual.2026')
        expect(documentStem(extension, extension)).toBe('')
    })

    it.each([
        ['row', [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]]],
        ['column', [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]]],
        ['list', [[0, 0], [1, 0], [2, 0]]],
    ] as const)('persists %s and starts another page only after the final cell', async (kind, slots) => {
        const layout = await openPageLayout(savePageLayout(startLayout(paper, kind, 2, 3)))
        const project = layoutComposition(layout)
        expect(project.data.sections[0].records).toHaveLength(0)
        const design = compositionDefinition(project, 0)
        expect(design.items.map(i => [i.row, i.column])).toEqual(slots)
        const rows = Array.from({ length: slots.length + 2 }, (_, index) => ({ index }))
        const bound = await bindLayoutRows(project, 0, rows, design.items[0].record)
        const pages = paginateComposition(bound.data)
        expect(pages.map(p => p.items.length)).toEqual([slots.length, 2])
        expect(pages[1].items.map(i => [i.row, i.column])).toEqual(slots.slice(0, 2))
        expect(pages.flatMap(p => p.items.map(i => i.record.values.index))).toEqual(rows.map(r => r.index))
    })

    it('keeps a free page printable and editable without JSON', async () => {
        const book = await openPageLayout(savePageLayout(startLayout(paper, 'blank', 2, 3)))
        const pages = paginateComposition(layoutComposition(book).data)
        expect(pages).toHaveLength(1)
        expect(pages[0].items).toHaveLength(1)
        expect(pages[0].items[0]).toMatchObject({ x: 0, y: 0, ...paper })
    })

    it('keeps report-only references in order without injecting an empty pattern', async () => {
        const a = { workspace: 'one', path: 'a.report' }
        const book = await openPageLayout(savePageLayout(pageLayoutFromReports([a, { ...a, path: 'b.report' }, a])))
        expect(book.layout.sections.map(s => s.kind === 'report' && s.reportId)).toEqual(['report1', 'report2', 'report1'])
        expect(layoutComposition(book).data.sections).toEqual([])
    })

    it('inserts the first pattern between linked reports and retains the original references', async () => {
        const a = { workspace: 'one', path: 'a.report' }
        const parent = pageLayoutFromReports<import('@/lib/common/report/composition').PageAudit>([a, a])
        const next = startLayout(paper, 'column', 2, 3, { parent, after: 0 })
        const book = await openPageLayout(savePageLayout(next))
        expect(book.layout.sections.map(s => s.kind)).toEqual(['report', 'pattern', 'report'])
        expect(book.layout.sections.filter(s => s.kind === 'report')).toEqual(parent.layout.sections)
        expect(book.layout.reports.report1).toEqual(a)
    })

    it('keeps mixed page dimensions, attachments and independently editable designs across a round trip', async () => {
        const source = [paper, { width: 710, height: 480 }].map((size, index) => ({
            ...size,
            guide: { ...size, name: 'draft.pdf', page: index + 2, image: new Blob([String(index)], { type: 'image/png' }),
                x: 0, y: 0, ratio: size.width / size.height, lockedRatio: true, visible: true, opacity: .35 },
        }))
        const book = await openPageLayout(savePageLayout(tracingLayout(source)))
        expect(book.underlays!.map(u => u.sectionId)).toEqual(book.layout.sections.map(s => s.id))
        expect(book.underlays!.map(u => u.page)).toEqual([2, 3])
        expect(Object.keys(book.layout.patterns)).toHaveLength(2)
        const pages = paginateComposition(layoutComposition(book).data)
        expect(pages.map(({ master: { width, height } }) => ({ width, height }))).toEqual([paper, { width: 710, height: 480 }])
    })
})

it('keeps disjoint photos in placement order and validates statistics against their local image IDs', () => {
    const cells = [{ cell: 3, marks: [[0, 500, 300, 400, 400, null], [1, 501, 299, 400, 400, null]] }]
    const a = [3, 0, 2, 20, 10, 0, 50]
    const b = [3, 1, 1, 20, 10, 1, null]
    expect(isBindingEvidence({ cells, imageStats: [a, b] })).toBe(true)
    for (const imageStats of [[a], [a, a], [a, [4, 1, 1, 20, 10, 1, 0]], [a, [3, 1, 0, 20, 10, 1, 0]],
        [a, [3, 1, 1, 20, 10, 0, null]], [a, [3, 1, 1, 20, 10, 0, 129]]]) {
        expect(isBindingEvidence({ cells, imageStats })).toBe(false)
    }
})

it('adds pixel statistics only to batches with shared image centers and counts occurrences page-wide', () => {
    const bytes = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWP4//8/AAX+Av5Y8msOAAAAAElFTkSuQmCC', 'base64'))
    const page = {
        width: 200, height: 100, styles: [], images: { a: bytes },
        elements: [[25, 25], [25, 25], [125, 0], [125, 50]].map(([x, y]) => ({
            type: 'image', x, y, width: 50, height: 50, source: 'a',
        })),
    } as ImportedPage
    const extraction = extractCompositionPage(page, { rows: 1, columns: 2, pitchX: 100, pitchY: 100, top: 0, left: 0, order: 'row', slots: 'PP', fields: [] }, '0')
    const { pattern, section } = inferPageSection([extraction], 'p', 1)
    const [placed] = paginateComposition({ patterns: { p: pattern }, sections: [section] })
    const [first, second] = compositionCells(extraction, placed)
    const [stats, untouched] = imageEvidence(extraction, [[first], [second]])
    expect(stats).toEqual([[0, 0, 4, 1, 1, 0, 0], [0, 1, 4, 1, 1, 0, 0]])
    expect(untouched).toBeUndefined()
    const [mixed] = imageEvidence(extraction, [[first, second]])
    expect(mixed).toEqual(stats)
    expect(isBindingEvidence({ cells: [first, second], imageStats: mixed })).toBe(true)
    expect(isBindingEvidence({ cells: [first, second], imageStats: [...mixed!, [1, 0, 4, 1, 1, 0, 0]] })).toBe(false)
    expect(isBindingEvidence({ cells: [first], imageStats: stats })).toBe(true)
})
