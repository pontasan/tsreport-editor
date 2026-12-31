import { describe, expect, it, vi } from 'vitest'
import { fitUnderlay, resizeUnderlay, underlayImage } from '@/app/[lang]/editor/layout_underlay'

const paper = { width: 600, height: 800 }
const image = { ...fitUnderlay(paper, 2), name: 'test.png', sectionId: 'A', visible: true, opacity: 0.4,
    image: new Blob(), ratio: 2, lockedRatio: true }

describe('Layout underlay', () => {
    it('centers both page orientations in point coordinates', () => {
        expect(fitUnderlay(paper, 2)).toEqual({ x: 0, y: 250, width: 600, height: 300 })
        expect(fitUnderlay(paper, 0.5)).toEqual({ x: 100, y: 0, width: 400, height: 800 })
    })

    it('resizes from either dimension and projects diagonal handle movement along the aspect ratio', () => {
        expect(resizeUnderlay(image, 500, 300, 'width')).toEqual({ ...image, width: 500, height: 250 })
        expect(resizeUnderlay(image, 600, 100, 'height')).toEqual({ ...image, width: 200, height: 100 })
        expect(resizeUnderlay(image, 500, 300)).toEqual({ ...image, width: 520, height: 260 })
        expect(resizeUnderlay({ ...image, lockedRatio: false }, 500, 300)).toMatchObject({ width: 500, height: 300 })
    })

    it('keeps transparency, bounds large images and releases the decoded bitmap', async () => {
        const bitmap = { width: 8192, height: 4096, close: vi.fn() }
        const drawImage = vi.fn()
        vi.stubGlobal('createImageBitmap', async () => bitmap)
        vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ drawImage }) }) })
        try {
            const image = await underlayImage(new File(['RIFF1234WEBP'], 'test.webp'), false)
            expect(image.ratio).toBe(2)
            expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 4096, 2048)
            expect(bitmap.close).toHaveBeenCalledOnce()
            await expect(underlayImage(new File(['invalid'], 'test.png'), true)).rejects.toThrow('PNG')
        } finally {
            vi.unstubAllGlobals()
        }
    })
})
