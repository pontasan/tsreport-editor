export const pageCaption = 26
export const pageGap = 20

type PageSize = { width: number; height: number }

// Page dimensions are known before any canvas is mounted.
export function previewGeometry(pages: readonly PageSize[], scale: number) {
    const offsets = new Float64Array(pages.length + 1)
    let width = 0
    for (let i = 0; i < pages.length; i++) {
        offsets[i + 1] = offsets[i] + pageCaption + pages[i].height * scale + pageGap
        width = Math.max(width, pages[i].width * scale)
    }
    return { offsets, width, height: offsets[pages.length] }
}

export function pageAt(offsets: Float64Array, y: number) {
    let low = 0, high = offsets.length - 2
    while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        if (offsets[mid] <= y) low = mid
        else high = mid - 1
    }
    return low
}

// The end is exclusive. A visible caption does not require a painted page.
export function visiblePages(offsets: Float64Array, top: number, bottom: number) {
    const first = pageAt(offsets, top)
    let end = first
    while (end + 1 < offsets.length && offsets[end] < bottom) end++
    return {
        first,
        end,
        paintFrom: offsets[first + 1] - pageGap <= top ? first + 1 : first,
        paintTo: end > first && offsets[end - 1] + pageCaption >= bottom ? end - 1 : end,
    }
}

// At the end the viewport can begin several sheets before the selected page.
export function pageFraction(offsets: Float64Array, index: number, top: number, atEnd: boolean) {
    return atEnd ? 1 : Math.max(0, top - offsets[index]) / (offsets[index + 1] - offsets[index])
}
