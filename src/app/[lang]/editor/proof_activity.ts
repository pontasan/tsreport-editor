import type { Mark, ProofEvent, ProofThread } from '@/lib/common/report/proof'

type Change = {
    event: ProofEvent
    previous: Mark
    original: string
    position: boolean
    assigned: boolean
    status: boolean
    conversation: boolean
    changed: boolean
}

export function issueActivity(thread: ProofThread): Change[] {
    const first = thread.events[0]!
    let previous = first.mark!
    let original = first.text
    const rows: Change[] = []
    for (const [index, event] of thread.events.entries()) {
        const prior = thread.events[index - 1]
        const { mark, text, reviseText, takeover } = event
        const assigned = event.assignee !== (prior?.assignee ?? '')
        const status = !prior || event.status !== prior.status
        const position = !!mark && (mark.page !== previous.page ||
            mark.point?.[0] !== previous.point?.[0] || mark.point?.[1] !== previous.point?.[1])
        const conversation = status || !!text && !reviseText
        const changed = !!prior && (!!mark || !!reviseText || !!takeover || assigned || status)
        rows.push({ event, previous, original, position, assigned, status, conversation, changed })
        if (mark) previous = mark
        if (reviseText) original = text
    }
    return rows
}
