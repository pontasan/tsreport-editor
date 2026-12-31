import type { CompositionCell } from 'tsreport-core'

// Center coordinates are rounded to thousandths of the cell dimensions.
// Two independently rounded values can differ by one unit.
export function sharesImageCenter(marks: CompositionCell['marks']) {
    const centers = new Set<string>()
    for (const [, x, y, , , text] of marks) {
        if (text !== null) continue
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            if (centers.has((x + dx) + '/' + (y + dy))) return true
        }
        centers.add(x + '/' + y)
    }
    return false
}

function object(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function isBindingEvidence(evidence: unknown): boolean {
    if (!object(evidence) || Object.keys(evidence).some(k => k !== 'cells' && k !== 'imageStats' && k !== 'correction')) return false
    const { cells, imageStats, correction } = evidence
    if (!Array.isArray(cells) || !cells.length || cells.length > 64) return false
    const images = new Set<string>()
    const seen = new Set<number>()
    for (const entry of cells) {
        if (!object(entry) || Object.keys(entry).length !== 2) return false
        const { cell, marks } = entry
        if (typeof cell !== 'number' || !Number.isSafeInteger(cell) || cell < 0 || seen.has(cell)) return false
        seen.add(cell)
        if (!Array.isArray(marks) || !marks.length) return false
        for (const [i, mark] of marks.entries()) {
            if (!Array.isArray(mark) || mark.length !== 6 || mark[0] !== i ||
                !mark.slice(1, 5).every(Number.isSafeInteger) || mark[3] < 0 || mark[4] < 0 ||
                !(mark[5] === null || typeof mark[5] === 'string')) return false
        }
        if (imageStats !== undefined && sharesImageCenter(marks)) {
            for (const mark of marks) if (mark[5] === null) images.add(cell + '/' + mark[0])
        }
    }
    if (imageStats !== undefined) {
        if (!Array.isArray(imageStats) || imageStats.length !== images.size || !images.size) return false
        for (const stat of imageStats) {
            if (!Array.isArray(stat) || stat.length !== 7 || !stat.slice(0, 6).every(Number.isSafeInteger)) return false
            const [cell, id, count, width, height, alpha, deviation] = stat
            if (!images.delete(cell + '/' + id) || count < 1 || width < 1 || height < 1 || (alpha !== 0 && alpha !== 1) ||
                (deviation === null ? alpha !== 1 : !Number.isSafeInteger(deviation) || deviation < 0 || deviation > 128)) return false
        }
    }
    if (correction === undefined) return true
    if (!object(correction) || Object.keys(correction).length !== 2 || typeof correction.issue !== 'string' ||
        !Array.isArray(correction.bindings)) return false
    return correction.bindings.every(b => object(b) && Object.keys(b).length === 3 && Number.isSafeInteger(b.cell) &&
        typeof b.role === 'string' && Array.isArray(b.ids) && b.ids.every((id: unknown) =>
            Number.isSafeInteger(id) || (Array.isArray(id) && id.every(Number.isSafeInteger))))
}
