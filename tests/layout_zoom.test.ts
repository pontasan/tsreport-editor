import { describe, expect, it } from 'vitest'
import { fitEditorPage, stepEditorZoom } from '../src/app/[lang]/editor/editor_zoom'

describe('layout page fit', () => {
    it('fits each sheet to the available dimensions in editor points', () => {
        expect(fitEditorPage(595, 842, 800, 630)).toBe(630 / 842)
        expect(fitEditorPage(842, 595, 800, 630)).toBe(800 / 842)
        expect(fitEditorPage(595, 842, 420, 630)).toBe(420 / 595)
        expect(fitEditorPage(400, 300, 800, 630)).toBe(2)
    })

    it('leaves fit mode at the nearest fixed level in the requested direction', () => {
        const fitted = fitEditorPage(595, 842, 800, 630)
        expect(stepEditorZoom(fitted, 1)).toBe(0.75)
        expect(stepEditorZoom(fitted, -1)).toBe(0.5)
        expect(stepEditorZoom(0.75, 1)).toBe(1)
        expect(stepEditorZoom(0.75, -1)).toBe(0.5)
        expect(stepEditorZoom(0.15, 1)).toBe(0.25)
        expect(stepEditorZoom(5.5, -1)).toBe(5)
    })
})
