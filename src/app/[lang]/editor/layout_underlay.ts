import type { reportModel } from 'tsreport-core'
import { decodeReferenceImage } from './design_reference'

export type GuideImage = Blob | Uint8Array<ArrayBuffer>
export type Guide<T extends GuideImage = GuideImage> = reportModel.DesignUnderlay<T>

type Size = { width: number; height: number }
type Bounds = Size & { x: number; y: number }

export function fitUnderlay(paper: Size, ratio: number): Bounds {
    const width = Math.min(paper.width, paper.height * ratio)
    const height = width / ratio
    return { width, height, x: (paper.width - width) / 2, y: (paper.height - height) / 2 }
}

export function resizeUnderlay<T extends GuideImage>(source: Guide<T>, width: number, height: number, axis?: 'width' | 'height') {
    if (source.lockedRatio) {
        if (axis === 'height') width = height * source.ratio
        else if (!axis) width = (width + height / source.ratio) / (1 + 1 / (source.ratio * source.ratio))
        height = width / source.ratio
    }
    return { ...source, width, height }
}

export async function underlayImage(file: File, ja: boolean) {
    const bitmap = await decodeReferenceImage(file, ja)
    try {
        const canvas = document.createElement('canvas')
        const { width, height } = bitmap
        const scale = Math.min(1, 4096 / Math.max(width, height))
        canvas.width = Math.max(1, Math.round(width * scale))
        canvas.height = Math.max(1, Math.round(height * scale))
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        return { canvas, ratio: width / height }
    } finally {
        bitmap.close()
    }
}

export function encodeUnderlay(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
        if (blob) resolve(blob)
        else reject(new Error('Cannot encode the underlay image'))
    }, 'image/png'))
}
