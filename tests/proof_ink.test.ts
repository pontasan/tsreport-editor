import { expect, it } from 'vitest'
import { initialMoveInk, eraseInk, inkHistory, recordInk, stepInk } from '../src/app/[lang]/editor/proof_ink'
import type { Point } from '@/lib/common/report/proof'

const paths: Point[][] = [[[0, 20], [100, 20]], [[2, 40], [80, 40]], [[1, 1]]]
it('cuts only the swept area across two lines, then permits fresh ink over the gap', () => {
    const original = inkHistory(paths, [0, 20])
    const before = original.present
    const hit = eraseInk(before, before, [50, 0], [50, 30], 3)
    const erased = eraseInk(before, hit, [50, 30], [50, 60], 3)
    expect(erased.paths).toBe(paths)
    expect(erased.cuts).toEqual([{ after: 3, radius: 3, path: [[50, 0], [50, 30], [50, 60]] }])
    expect(erased.pin).toEqual([0, 20])
    const history = recordInk(original, erased)
    const back = stepInk(history, false)
    expect(back.present).toEqual(before)
    expect(back.present.cuts).toBeUndefined()
    expect(stepInk(back, true)).toEqual(history)
    const dot = eraseInk(before, before, [1, 1], [1, 1], 2)
    expect(dot.cuts![0]!.path).toEqual([[1, 1]])
    expect(recordInk(back, dot).future).toHaveLength(0)
    const extra = { ...erased, paths: [...erased.paths, [[50, 20]] as Point[]] }
    expect(eraseInk(extra, extra, [50, 20], [50, 20], 2).cuts?.map(c => c.after)).toEqual([3, 4])
})
it('handles partial edge contact and no-op gestures without losing redo', () => {
    const history = inkHistory(paths)
    const ink = history.present
    expect(eraseInk(ink, ink, [102.5, 20], [102.5, 20], 2).cuts).toHaveLength(1)
    const back = stepInk(recordInk(history, { paths: [] }), false)
    expect(recordInk(back, eraseInk(ink, ink, [80, 60], [100, 60], 5))).toBe(back)
})

it('undoes a dragged whole-page note to its unanchored state and redoes the move', () => {
    const start = initialMoveInk({ version: '1', page: 0, strokes: [] })
    const moved = recordInk(inkHistory(start.paths, start.pin, start.cuts), { paths: [], pin: [90, 80] })
    const back = stepInk(moved, false)
    expect(back.present.pin).toBeUndefined()
    expect(stepInk(back, true).present.pin).toEqual([90, 80])
    const pinned = initialMoveInk({ version: '1', page: 0, strokes: paths, point: [10, 12] })
    expect(pinned.pin).toEqual([10, 12])
    expect(pinned.paths).toBe(paths)
})
