import { describe, expect, it } from 'vitest'
import { convertEditorTemplateToCore } from '../src/app/[lang]/editor/template_converter'
import { createDefaultElement, createDefaultTemplate, defaultState, normalizeTemplate, reducer, type ReportTemplate } from '../src/app/[lang]/editor/reducer'

describe('path converter', () => {
    it('keeps absent form colors, solid fills and partial borders out of the color picker', () => {
        const template = normalizeTemplate({
            bands: [{ type: 'detail', height: 50, elements: [
                { kind: 'formField', formFieldBorderColor: 'transparent', formFieldBackgroundColor: 'transparent' },
                { kind: 'path', pathFillType: 'solid', pathFillColor: '' },
                { kind: 'rectangle', shapeFillType: 'solid', shapeFillColor: '' },
                { kind: 'staticText', style: { border: { top: { width: 1, color: '#123456' } } } },
            ] }],
        } as ReportTemplate)
        const elements = template.bands.find(b => b.type === 'detail')!.elements
        expect(elements[0]).toMatchObject({ formFieldBorderColor: '', formFieldBackgroundColor: '' })
        expect(elements[1]!.pathFillType).toBe('none')
        expect(elements[2]!.shapeFillType).toBe('none')
        expect(convertEditorTemplateToCore(template).bands.details![0]!.elements).toMatchObject([
            { borderColor: undefined, backgroundColor: undefined },
            { fill: null }, { fill: null },
            { border: { top: { width: 1, color: '#123456' }, left: null, bottom: null, right: null } },
        ])
    })

    it.each(['rectangle', 'ellipse', 'path'] as const)('keeps %s stroke absence distinct from foreground inheritance', (kind) => {
        const template = createDefaultTemplate()
        const el = createDefaultElement('shape', kind, 0, 0, 50, 30)
        el.stroke = ''
        el.style.forecolor = '#AABBCC'
        template.bands.find(b => b.type === 'detail')!.elements.push(el)
        const converted = convertEditorTemplateToCore(template).bands.details![0]!.elements![0]!
        expect(converted).toMatchObject({ forecolor: '#AABBCC', stroke: null })
    })

    it('normalizes pasted child paint on the copy and retains gradients', () => {
        const frame = createDefaultElement('frame', 'frame', 0, 0, 100, 50)
        const child = createDefaultElement('rect', 'rectangle', 0, 0, 100, 50)
        child.stroke = 'transparent'
        child.shapeFillType = 'linear'
        child.shapeFillColor = 'transparent'
        frame.children = [child]
        const state = reducer(defaultState(), { type: 'PASTE_ELEMENTS', payload: { bandId: 'band_detail', elements: [frame] } })
        const pasted = state.template.bands.find(b => b.id === 'band_detail')!.elements[0]!.children[0]!
        expect(pasted).toMatchObject({ stroke: '', shapeFillType: 'linear', shapeGradient: child.shapeGradient })
        expect(child.stroke).toBe('transparent')
        expect(pasted.id).not.toBe(state.template.bands.find(b => b.id === 'band_detail')!.elements[0]!.id)
        child.shapeGradient.stops[0]!.color = 'transparent'
        expect(() => reducer(defaultState(), {
            type: 'PASTE_ELEMENTS', payload: { bandId: 'band_detail', elements: [frame] },
        })).toThrow('shapeGradient.stops.color')
    })

    it('normalizes legacy and saved transparent fills without changing explicit paint or stroke colors', () => {
        const template = normalizeTemplate({
            bands: [{ type: 'detail', height: 50, elements: [
                { kind: 'rectangle', fill: 'transparent' },
                { kind: 'ellipse', fill: 'transparent', shapeFillColor: '#8899AA' },
                { kind: 'ellipse', fill: 'transparent', shapeFillType: 'solid', shapeFillColor: 'transparent', stroke: 'cmyk(0,0,0,100)' },
                { kind: 'rectangle', fill: 'transparent', shapeFillType: 'solid', shapeFillColor: '#123456', stroke: '' },
                { kind: 'path', pathFillType: 'solid', pathFillColor: 'transparent', stroke: 'spot(Ink,0,0,0,100)', pathStrokeOpacity: 0 },
            ] }],
        } as ReportTemplate)
        const elements = convertEditorTemplateToCore(template).bands.details![0]!.elements
        expect(elements).toMatchObject([
            { type: 'rectangle', fill: null, stroke: '#000000' },
            { type: 'ellipse', fill: null, stroke: '#000000' },
            { type: 'ellipse', fill: null, stroke: 'cmyk(0,0,0,100)' },
            { type: 'rectangle', fill: '#123456', stroke: null },
            { type: 'path', fill: null, stroke: 'spot(Ink,0,0,0,100)', strokeOpacity: 0 },
        ])
    })

    it('converts editor path elements into core PathDef', () => {
        const template = createDefaultTemplate()
        const detailBand = template.bands.find(function (band) { return band.type === 'detail' })!
        const path = createDefaultElement('path_1', 'path', 10, 20, 100, 80)
        path.pathSubpaths = [{
            closed: true,
            anchors: [
                { x: 0, y: 70, inX: 0, inY: 70, outX: 25, outY: 0, handleMode: 'independent' },
                { x: 100, y: 10, inX: 60, inY: 0, outX: 100, outY: 10, handleMode: 'independent' },
                { x: 80, y: 80, inX: 80, inY: 80, outX: 80, outY: 80, handleMode: 'independent' },
            ],
        }]
        path.pathFillType = 'linear'
        path.pathGradient = {
            ...path.pathGradient,
            stops: [
                { offset: 0, color: '#ff0000' },
                { offset: 1, color: '#0000ff' },
            ],
        }
        path.stroke = '#003366'
        path.strokeWidth = 2
        path.pathStrokeDash = [4, 2]
        path.pathStrokeCap = 'round'
        path.pathStrokeJoin = 'bevel'
        detailBand.elements.push(path)

        const core = convertEditorTemplateToCore(template)
        const converted = core.bands.details![0]!.elements![0]!
        expect(converted).toMatchObject({
            type: 'path',
            x: 10,
            y: 20,
            width: 100,
            height: 80,
            fill: { type: 'linearGradient', stops: [{ color: '#ff0000' }, { color: '#0000ff' }] },
            stroke: '#003366',
            strokeWidth: 2,
            strokeDasharray: [4, 2],
            strokeLinecap: 'round',
            strokeLinejoin: 'bevel',
        })
        expect(converted.type === 'path' ? converted.d : '').toContain('C')
    })

    it('converts rectangle and ellipse gradient fills', () => {
        const template = createDefaultTemplate()
        const detailBand = template.bands.find(function (band) { return band.type === 'detail' })!
        const rect = createDefaultElement('rect_1', 'rectangle', 0, 0, 100, 40)
        rect.shapeFillType = 'linear'
        rect.shapeGradient = {
            ...rect.shapeGradient,
            x1: 0,
            y1: 0,
            x2: 1,
            y2: 1,
            stops: [
                { offset: 0, color: '#ffffff' },
                { offset: 1, color: '#111111' },
            ],
        }
        const ellipse = createDefaultElement('ellipse_1', 'ellipse', 0, 50, 80, 40)
        ellipse.shapeFillType = 'radial'
        ellipse.shapeGradient = {
            ...ellipse.shapeGradient,
            cx: 0.4,
            cy: 0.5,
            r: 0.7,
            stops: [
                { offset: 0, color: '#ff0000' },
                { offset: 1, color: '#0000ff', opacity: 0.5 },
            ],
        }
        detailBand.elements.push(rect, ellipse)

        const core = convertEditorTemplateToCore(template)
        const convertedRect = core.bands.details![0]!.elements![0]!
        const convertedEllipse = core.bands.details![0]!.elements![1]!

        expect(convertedRect).toMatchObject({
            type: 'rectangle',
            fill: { type: 'linearGradient', x1: 0, y1: 0, x2: 1, y2: 1 },
        })
        expect(convertedEllipse).toMatchObject({
            type: 'ellipse',
            fill: { type: 'radialGradient', cx: 0.4, cy: 0.5, r: 0.7 },
        })
    })
})
