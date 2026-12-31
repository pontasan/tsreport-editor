import { compileReportDocument, openReportDocument, readReportTemplate, reportModel, saveReportDocument } from 'tsreport-core'
import { createDefaultTemplate, createDefaultElement, normalizeTemplate } from '../src/app/[lang]/editor/reducer'
import { toCoreTemplate } from '../src/lib/server/logic/report_batch_logic'
import { describe, expect, test } from 'vitest'
import { parseTemplateJson, stringifyTemplateJson } from '../src/lib/common/utils/template_json'

describe('report template JSON binary codec', () => {
    test('round-trips typed arrays without numeric-key expansion', () => {
        const bytes = new Uint8Array(1024 * 1024)
        for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 17) & 0xff

        const json = stringifyTemplateJson({ name: 'binary', data: bytes })
        const parsed = parseTemplateJson(json) as { name: string, data: Uint8Array }

        expect(json.length).toBeLessThan(1_410_000)
        expect(json).not.toContain('"0":')
        expect(parsed.name).toBe('binary')
        expect(parsed.data).toBeInstanceOf(Uint8Array)
        expect(parsed.data).toEqual(bytes)
    })

    test('leaves ordinary objects with similar properties unchanged', () => {
        const value = { $tsreportBinaryEncoding: 'another-format', data: 'user value' }
        expect(parseTemplateJson(stringifyTemplateJson(value))).toEqual(value)
    })

    test('round-trips compact mesh typed arrays', () => {
        const value = {
            points: new Float32Array([0.25, -10.5, 200.125]),
            colors: new Uint32Array([0xff00aa, 0x123456]),
        }

        const parsed = parseTemplateJson(stringifyTemplateJson(value)) as typeof value

        expect(parsed.points).toEqual(value.points)
        expect(parsed.colors).toEqual(value.colors)
    })
})

test('workspace saves, published snapshots and native templates share the print model', () => {
    const template = createDefaultTemplate()
    expect(createDefaultElement).toBe(reportModel.createDefaultElement)
    expect(normalizeTemplate).toBe(reportModel.normalizeTemplate)
    const text = createDefaultElement('label', 'textField', 2, 3, 70, 15)
    text.expression = 'field.label'
    template.bands.find(b => b.type === 'detail')!.elements = [text]
    const snapshot = stringifyTemplateJson(template)
    const workspace = saveReportDocument(template)
    const print = compileReportDocument(template)
    expect(toCoreTemplate(parseTemplateJson(snapshot))).toEqual(print)
    expect(toCoreTemplate(parseTemplateJson(workspace))).toEqual(print)
    expect(toCoreTemplate(print)).toBe(print)
    expect(readReportTemplate(snapshot)).toEqual(print)
    const reopened = openReportDocument(workspace)
    expect(reopened.bands.find(b => b.type === 'detail')!.elements[0].expression).toBe('field.label')
    expect(() => toCoreTemplate({ ...template, reportVersion: 2 })).toThrow('version')
})
