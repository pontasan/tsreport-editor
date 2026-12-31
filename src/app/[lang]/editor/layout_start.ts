import { moveLayoutSection, pageLayoutFromComposition, type PageLayoutProject } from 'tsreport-core'
import { emptyLayout, validateComposition, type PageAudit } from '@/lib/common/report/composition'
import type { Guide } from './layout_underlay'

export type Arrangement = 'blank' | 'row' | 'column' | 'list'
export type Paper = { width: number; height: number }
export type TracingPage = Paper & { guide: Guide<Blob> }

export type FirstPattern = { parent: PageLayoutProject<PageAudit>; after: number }

export function startLayout(paper: Paper, kind: Arrangement, columns: number, rows: number, insert?: FirstPattern) {
    const free = kind === 'blank'
    const project = emptyLayout(paper.width, paper.height, free || kind === 'list' ? 1 : columns, free ? 1 : rows)
    project.data.patterns.pattern1.master.order = kind === 'column' ? 'column' : 'row'
    // A free page has one printable surface even without a bound dataset.
    if (free) project.data.sections[0].records.push({ design: 'blank', values: {} })
    validateComposition(project)
    if (!insert) return pageLayoutFromComposition(project)
    // The initial pattern precedes the retained report sections in the projection.
    const { parent, after } = insert
    const next = pageLayoutFromComposition({ ...project, assets: parent.assets, audit: parent.audit }, parent)
    return moveLayoutSection(next, 0, after + 1)
}

export function tracingLayout(pages: TracingPage[]): PageLayoutProject<PageAudit> {
    const project = emptyLayout(pages[0].width, pages[0].height, 1, 1)
    const { patterns, sections } = project.data
    for (const [index, page] of pages.entries()) {
        const pattern = 'pattern' + (index + 1)
        if (index) {
            patterns[pattern] = emptyLayout(page.width, page.height, 1, 1).data.patterns.pattern1
            sections.push({ pattern, records: [], furniture: [] })
        }
        sections[index].records.push({ design: 'blank', values: {} })
    }
    const layout = pageLayoutFromComposition(project)
    layout.underlays = pages.map(({ guide }, i) => ({ ...guide, sectionId: layout.layout.sections[i].id }))
    return layout
}
