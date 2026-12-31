import { sharesImageCenter } from '@/lib/common/report/binding_request'
import { compositionImageStats, type CompositionImageStat, type CompositionCell, type PageExtraction } from 'tsreport-core'

export function bindingBatches(cells: CompositionCell[]): CompositionCell[][] {
    const groups: CompositionCell[][] = []
    let batch: CompositionCell[] = []
    let size = 0
    for (const cell of cells) {
        const length = JSON.stringify(cell).length
        if (batch.length && (batch.length >= 64 || size + length > 60000)) {
            groups.push(batch)
            batch = []
            size = 0
        }
        batch.push(cell)
        size += length
    }
    if (batch.length) groups.push(batch)
    return groups
}

export function imageEvidence(sheet: PageExtraction, batches: CompositionCell[][]) {
    const stats: (CompositionImageStat[] | undefined)[] = []
    const byCell = new Map<number, CompositionImageStat[]>()
    for (const batch of batches) {
        let group: CompositionImageStat[] | undefined
        for (const cell of batch) {
            if (!sharesImageCenter(cell.marks)) continue
            group ??= []
            byCell.set(cell.cell, group)
        }
        stats.push(group)
    }
    if (byCell.size) for (const observation of compositionImageStats(sheet)) byCell.get(observation[0])?.push(observation)
    return stats
}
