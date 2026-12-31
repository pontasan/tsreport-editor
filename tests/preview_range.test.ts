import { describe, expect, it } from 'vitest'
import { pageAt, pageCaption, pageFraction, pageGap, previewGeometry, visiblePages } from '../src/app/[lang]/editor/preview_range'

describe('preview viewport', () => {
    const pages = Array.from({ length: 1300 }, (_, i) =>
        i % 2 === 0 ? { width: 595.25, height: 841.5 } : { width: 841.5, height: 595.25 })

    it.each([0.33, 1, 4 / 3, 20 / 3])('preserves every page boundary at scale %s', scale => {
        const { offsets, width, height } = previewGeometry(pages, scale)
        expect(width).toBe(841.5 * scale)
        expect(height).toBeCloseTo(650 * (841.5 + 595.25) * scale + 1300 * (pageGap + pageCaption), 5)
        for (let i = 0; i < pages.length; i++) {
            expect(pageAt(offsets, offsets[i])).toBe(i)
            expect(pageAt(offsets, offsets[i + 1] - 0.01)).toBe(i)
        }
        expect(pageAt(offsets, height)).toBe(1299)
        expect(pageAt(offsets, -10)).toBe(0)
    })

    it('does not paint adjacent sheets when the viewport ends in their caption or starts in the gutter', () => {
        const { offsets } = previewGeometry(pages, 1)
        const start = offsets[400] - pageGap
        const end = offsets[401] + pageCaption
        expect(visiblePages(offsets, start, end)).toEqual({ first: 399, end: 402, paintFrom: 400, paintTo: 401 })
        expect(visiblePages(offsets, start - 0.5, end + 0.5)).toEqual({ first: 399, end: 402, paintFrom: 399, paintTo: 402 })
    })

    it('anchors the last page when increasing zoom with multiple pages visible at the bottom', () => {
        const small = previewGeometry(pages, 1 / 3)
        const large = previewGeometry(pages, 4)
        const top = small.height - 800
        const index = pages.length - 1
        expect(pageAt(small.offsets, top)).toBeLessThan(index)
        const ratio = pageFraction(small.offsets, index, top, true)
        expect(large.offsets[index] + ratio * (large.height - large.offsets[index])).toBe(large.height)
        expect(pageFraction(small.offsets, index, small.offsets[index] - 5, false)).toBe(0)
        expect(pageFraction(small.offsets, index, (small.offsets[index] + small.height) / 2, false)).toBeCloseTo(0.5)
    })

    it('paints the visible intersection of mixed paper sizes with no extra canvases on jumps', () => {
        const scale = 1 / 3
        const { offsets, height } = previewGeometry(pages, scale)
        for (const top of [0, height / 2, 87.5, height - 800, offsets[743] + 44, offsets[1299]]) {
            const bottom = top + 800
            const { paintFrom, paintTo } = visiblePages(offsets, top, bottom)
            const expected = pages.flatMap((p, i) => {
                const y = offsets[i] + pageCaption
                return y < bottom && y + p.height * scale > top ? [i] : []
            })
            expect(Array.from({ length: paintTo - paintFrom }, (_, i) => i + paintFrom)).toEqual(expected)
        }
    })
})
