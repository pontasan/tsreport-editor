import { it, expect } from 'vitest'
import { issueActivity } from '../src/app/[lang]/editor/proof_activity'
import type { ProofEvent, Mark } from '@/lib/common/report/proof'

it('keeps movement and revision history out of discussion without losing replies or status updates', () => {
    const mark: Mark = { version: 'a', point: [1, 2], page: 0, strokes: [] }
    const event: ProofEvent = { version: 'a', user: 'me', author: 'user', at: 'now', assignee: '', status:'open', text:'' }
    const events: ProofEvent[] = [
        { ...event, text:'before', mark },
        { ...event, mark:{ ...mark, point:[5, 6] } },
        { ...event, text:'after', reviseText:true },
        { ...event, text:'reply' },
        { ...event, status:'working' },
        { ...event, status:'working', mark:{ ...mark, point:[5, 6], strokes:[[[6,7]]] } },
    ]
    const rows = issueActivity({events})
    expect(rows.filter(r=>r.conversation).map(r=>r.event)).toEqual([events[0], events[3], events[4]])
    expect(rows.filter(r=>r.changed).map(r=>r.event)).toEqual([events[1], events[2], events[4], events[5]])
    expect(rows[1]).toMatchObject({ position:true, previous:mark })
    expect(rows[2]!.original).toBe('before')
    expect(rows[5]).toMatchObject({ position:false, previous:events[1]!.mark, original:'after' })
})
