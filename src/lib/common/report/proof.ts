import { BusinessException } from '@/lib/common/exception/business_exception'
import { ConsistencyException } from '@/lib/common/exception/consistency_exception'

export type Point = [number, number]
export type Target = { id: string; x: number; y: number; width: number; height: number }
export type ProofPage = { width: number; height: number; targets: Target[] }
export type ProofAddress = { scope?: 'placement'; workspace: string; folder: string; name: string }
export type ProofVersion = { id: string; pages: ProofPage[]; author: string; at: string }
// A cut affects only the strokes that existed when the eraser passed.
export type InkCut = { after: number; path: Point[]; radius: number }
export type Mark = { cuts?: InkCut[]; version: string; page: number; point?: Point; strokes: Point[][]; target?: string }
export const statuses = ['open', 'working', 'fixed', 'returned', 'closed'] as const
export type Status = typeof statuses[number]
export type ProofEvent = { reviseText?: true; takeover?: true; at: string; user: string; author: string; text: string; version: string; status: Status; assignee: string; mark?: Mark }
export type ProofThread = { events: ProofEvent[] }
export type Proof = { versions: ProofVersion[]; threads: ProofThread[] }
export type ProofUpdate = { reviseText?: true; takeover?: true; thread?: number; expected?: number; version: string; mark?: Mark; text: string; status?: Status; assignee?: string }
export type ProofState = Proof & { owner: boolean; writable: boolean; user: string }
export type ProofDocument = {
    firstTruncatedPage?: number
    proofTargets?: Target[][]
    inspection?: ReturnType<typeof import('tsreport-core').layoutInspection>
}

export function requireProof(condition: unknown): asserts condition {
    if (!condition) throw new BusinessException('Invalid proof data')
}
export function checkPage(page: ProofPage) {
    requireProof(page && Number.isFinite(page.width) && Number.isFinite(page.height) && page.width > 0 && page.height > 0)
    requireProof(Array.isArray(page.targets))
    for (const t of page.targets) {
        requireProof(typeof t.id === 'string' && !!t.id && [t.x, t.y, t.width, t.height].every(Number.isFinite) && t.width > 0 && t.height > 0)
    }
}
export function checkPoint(point: Point, page: ProofPage) {
    requireProof(Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
        point[0] >= 0 && point[0] <= page.width && point[1] >= 0 && point[1] <= page.height)
}
export function markTarget(page: ProofPage, point: Point) {
    const hits = page.targets.filter(t => point[0] >= t.x && point[1] >= t.y && point[0] < t.x + t.width && point[1] < t.y + t.height)
    if (hits.length === 1) return hits[0]
}
export function statusEvent(thread: ProofThread) {
    const events = thread.events
    let i = events.length - 1
    while (i > 0 && events[i - 1]!.status === events[i]!.status) i--
    return events[i]!
}

export function proofReviewer(thread: ProofThread) {
    return (thread.events.findLast(e => e.takeover) ?? thread.events[0]!).user
}
export function proofActions(thread: ProofThread, versions: ProofVersion[], user: string, version: string): Status[] {
    const state = statusEvent(thread)
    const reviewer = proofReviewer(thread) === user
    const current = versions.findIndex(v => v.id === version)
    const changed = versions.findIndex(v => v.id === state.version)
    if (state.status === 'fixed') return reviewer && current >= changed ? ['closed', 'returned'] : []
    if (state.status === 'closed') return reviewer && current >= changed ? ['returned'] : []
    const actions: Status[] = state.status === 'working' ? [] : ['working']
    const request = thread.events.findLast((e, i) => !i || e.status === 'returned' && thread.events[i - 1]!.status !== 'returned')!
    const since = versions.findIndex(v => v.id === request.version)
    if (current === versions.length - 1 && current > since) actions.push('fixed')
    return actions
}

type Size = Pick<ProofPage, 'width' | 'height'>

export function inkBounds(origin: Point, paths: Point[][], cuts?: InkCut[]) {
    let [left, top] = origin
    let right = left, bottom = top
    function include(path: Point[]) {
        for (const [x, y] of path) {
            left = Math.min(left, x)
            top = Math.min(top, y)
            right = Math.max(right, x)
            bottom = Math.max(bottom, y)
        }
    }
    for (const path of paths) include(path)
    if (cuts) for (const cut of cuts) include(cut.path)
    return { left, right, top, bottom }
}

// Constrain a single translation for the pin, the ink and all its masks.
// When projecting to a smaller sheet, shrink the group only if it cannot fit.
export function fitInk(mark: Mark, point: Point, page: Size, bounds = inkBounds(mark.point!, mark.strokes, mark.cuts)) {
    const source = mark.point!
    const { left, right, top, bottom } = bounds
    const width = right - left, height = bottom - top
    const ratio = Math.min(1, width > page.width ? page.width / width : 1, height > page.height ? page.height / height : 1)
    const x = Math.max(0, Math.min(page.width - width * ratio, point[0] - (source[0] - left) * ratio))
    const y = Math.max(0, Math.min(page.height - height * ratio, point[1] - (source[1] - top) * ratio))
    function map([px, py]: Point): Point {
        return [Math.min(page.width, x + (px - left) * ratio), Math.min(page.height, y + (py - top) * ratio)]
    }
    const next: Mark = { ...mark, point: map(source), strokes: mark.strokes.map(path => path.map(map)) }
    if (mark.cuts) next.cuts = mark.cuts.map(cut => ({ ...cut, radius: cut.radius * ratio, path: cut.path.map(map) }))
    return next
}

export function relocateInk(old: Mark, point: Point, page: Pick<ProofPage, 'width' | 'height'>): Point[][] {
    if (!old.point) return []
    const dx = point[0] - old.point[0], dy = point[1] - old.point[1]
    return old.strokes.map(path => path.map(([x, y]) =>
        [Math.min(page.width, Math.max(0, x + dx)), Math.min(page.height, Math.max(0, y + dy))]))
}

export function issueText(thread: ProofThread) {
    return (thread.events.findLast(e => e.reviseText) ?? thread.events[0]!).text
}

export function addProofEvent(proof: Proof, change: ProofUpdate, user: string, author: string, at: string, owner = false) {
    const version = proof.versions.find(v => v.id === change.version)
    requireProof(version && typeof change.text === 'string' && change.text.length <= 12000)
    const text = change.text.trim()
    const thread = change.thread === undefined ? { events: [] } : proof.threads[change.thread]
    requireProof(thread && (change.thread === undefined || Number.isSafeInteger(change.thread) && change.thread >= 0))
    const previous = thread.events.at(-1)
    // Replies append independently. State, assignment and location changes
    // must be made against the displayed revision of this discussion.
    if (previous && (change.reviseText || change.takeover || change.status !== undefined || change.assignee !== undefined || change.mark) && thread.events.length !== change.expected)
        throw new ConsistencyException()
    const status = change.status ?? previous?.status ?? 'open'
    const assignee = change.assignee ?? previous?.assignee ?? ''
    requireProof(statuses.includes(status) && typeof assignee === 'string' && assignee.length <= 200)
    const mark = change.mark
    if (change.reviseText !== undefined) {
        requireProof(change.reviseText === true && previous && thread.events[0]!.user === user &&
            text && text !== issueText(thread) && !change.takeover && !mark && change.status === undefined)
    }
    if (change.takeover) requireProof(previous && owner && proofReviewer(thread) !== user && text && !change.status && !mark)
    if (mark) {
        requireProof(mark.version === version.id && Number.isSafeInteger(mark.page) && mark.page >= 0 && mark.page < version.pages.length)
        const page = version.pages[mark.page]!
        requireProof(Array.isArray(mark.strokes) && mark.strokes.length <= 1000)
        for (const path of mark.strokes) {
            requireProof(Array.isArray(path) && path.length > 0)
            for (const point of path) checkPoint(point, page)
        }
        if (mark.cuts !== undefined) {
            requireProof(Array.isArray(mark.cuts) && mark.cuts.length <= 1000)
            let previous = 1
            for (const cut of mark.cuts) {
                requireProof(cut && Number.isSafeInteger(cut.after) && cut.after >= previous && cut.after <= mark.strokes.length &&
                    Number.isFinite(cut.radius) && cut.radius > 0 && Array.isArray(cut.path) && cut.path.length > 0)
                for (const point of cut.path) checkPoint(point, page)
                previous = cut.after
            }
        }
        if (mark.point) checkPoint(mark.point, page)
        if (mark.target !== undefined) requireProof(mark.point && markTarget(page, mark.point)?.id === mark.target)
        requireProof(!mark.strokes.length || mark.point)
    }
    requireProof(previous ? text || mark || status !== previous.status || assignee !== previous.assignee : mark && (text || mark.strokes.length) && status === 'open')
    if (previous && status !== previous.status) {
        requireProof(proofActions(thread, proof.versions, user, version.id).includes(status))
        if (status === 'returned' || status === 'fixed') requireProof(text)
    }
    const event: ProofEvent = { at, author, user, version: version.id, status, assignee, text }
    if (change.reviseText) event.reviseText = true
    if (change.takeover) event.takeover = true
    if (mark) event.mark = mark
    if (!previous) proof.threads.push(thread)
    thread.events.push(event)
}

export function isOutstanding(status: Status) {
    return status !== 'fixed' && status !== 'closed'
}
export function proofMark(thread: ProofThread, versions: ProofVersion[], version: ProofVersion): Mark | undefined {
    for (let i = thread.events.length - 1; i >= 0; i--) {
        const mark = thread.events[i]!.mark
        if (mark?.version === version.id) return mark
    }
    const original = thread.events.findLast(e => e.mark)?.mark
    if (!original?.target) return
    const source = versions.find(v => v.id === original.version)!.pages[original.page]!.targets.find(t => t.id === original.target)!
    let result: Mark | undefined
    for (const [page, sheet] of version.pages.entries()) {
        for (const target of sheet.targets) {
            if (target.id !== source.id) continue
            if (result) return
            function map([x, y]: Point): Point {
                return [target.x + (x - source.x) * target.width / source.width,
                    target.y + (y - source.y) * target.height / source.height]
            }
            result = { version: version.id, page, point: map(original.point!), strokes: original.strokes.map(path => path.map(map)), target: source.id }
            if (original.cuts) result.cuts = original.cuts.map(cut => ({
                ...cut, path: cut.path.map(map), radius: cut.radius * Math.sqrt(target.width * target.height / (source.width * source.height)),
            }))
            result = fitInk(result, result.point!, sheet)
            if (markTarget(sheet, result.point!)?.id !== source.id) delete result.target
        }
    }
    return result
}
