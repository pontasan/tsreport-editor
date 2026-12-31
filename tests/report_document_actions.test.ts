import { expect, it, vi } from 'vitest'
import { Action } from '@/app/[lang]/editor/action'
import { fetchProxy } from '@/lib/client/utils/fetch_proxy'

vi.mock('@/lib/client/utils/fetch_proxy', () => ({ fetchProxy: vi.fn() }))

function serveBoth(json: string) {
    vi.mocked(fetchProxy)
        .mockResolvedValueOnce(new Response(json))
        .mockResolvedValueOnce(Response.json({ tag: { tag: 'v1', templateJson: json } }))
}

it('loads sparse workspace documents and published tags through the same reader', async () => {
    serveBoth(JSON.stringify({ bands: [{ type: 'detail', height: 25 }] }))
    const report = await Action.loadTemplateFromFile('work', 'sample.report')
    const snapshot = await Action.loadTemplateTag('work', 'sample.report', 'v1')
    expect(snapshot.template).toEqual(report)
    expect(report.bands.find(b => b.type === 'detail')).toMatchObject({ enabled: true, height: 25, elements: [] })
})

it.each(['{}', '{"page":{},"bands":{"details":[]}}', '{"reportVersion":2,"bands":[]}'])(
    'rejects an incompatible document before opening a workspace file or tag for editing (%s)',
    async json => {
        serveBoth(json)
        await expect(Action.loadTemplateFromFile('work', 'sample.report')).rejects.toThrow(/editable report|version/)
        await expect(Action.loadTemplateTag('work', 'sample.report', 'v1')).rejects.toThrow(/editable report|version/)
    },
)
