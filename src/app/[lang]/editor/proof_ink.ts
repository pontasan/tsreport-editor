import type { InkCut, Mark, Point } from '@/lib/common/report/proof'

export type Ink = { cuts?: InkCut[]; paths: Point[][]; pin?: Point }
export type InkHistory = { past: Ink[]; present: Ink; future: Ink[] }

// A whole-page note has no pin. Its drag origin belongs to the gesture only.
export function initialMoveInk(mark: Mark): Ink {
    return { paths: mark.strokes, cuts: mark.cuts, pin: mark.point }
}

export function inkHistory(paths: Point[][] = [], pin?: Point, cuts?: InkCut[]): InkHistory {
    return { past: [], present: { paths, pin, cuts }, future: [] }
}

export function recordInk(history: InkHistory, next: Ink): InkHistory {
    if (next === history.present) return history
    return { past: [...history.past, history.present], present: next, future: [] }
}

export function stepInk(history: InkHistory, redo: boolean): InkHistory {
    const { past, present, future } = history
    return redo
        ? { past: [...past, present], present: future.at(-1)!, future: future.slice(0, -1) }
        : { past: past.slice(0, -1), present: past.at(-1)!, future: [...future, present] }
}

function distanceSquared([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) {
    const dx = bx - ax, dy = by - ay
    const length = dx * dx + dy * dy
    const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0
    return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2
}

function side(a: Point, b: Point, p: Point) {
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
}

export const penWidth = 1.8

// The pen has a finite width. A glancing pass may touch its edge only.
export function touchesInk(paths: Point[][], from: Point, to: Point, radius: number) {
    const r = (radius + penWidth / 2) ** 2
    for (const path of paths) {
        let a = path[0]!
        if (distanceSquared(a, from, to) <= r) return true
        for (let i = 1; i < path.length; i++) {
            const b = path[i]!
            if (distanceSquared(b, from, to) <= r || distanceSquared(from, a, b) <= r ||
                distanceSquared(to, a, b) <= r ||
                (side(a, b, from) * side(a, b, to) < 0 && side(from, to, a) * side(from, to, b) < 0)) return true
            a = b
        }
    }
    return false
}

export function eraseInk(initial: Ink, ink: Ink, from: Point, to: Point, radius: number): Ink {
    if (ink === initial) {
        if (!touchesInk(ink.paths, from, to, radius)) return ink
        const path = from[0] === to[0] && from[1] === to[1] ? [from] : [from, to]
        return { ...ink, cuts: [...(ink.cuts ?? []), { after: ink.paths.length, path, radius }] }
    }
    const cut = ink.cuts!.at(-1)!
    if (from[0] === to[0] && from[1] === to[1]) return ink
    return { ...ink, cuts: [...ink.cuts!.slice(0, -1), { ...cut, path: [...cut.path, to] }] }
}
