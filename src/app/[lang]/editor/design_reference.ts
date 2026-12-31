import { referenceEdge, referenceLimit, referencePixels } from '@/lib/common/report/design_request'
import { BusinessException } from '@/lib/common/exception/business_exception'

export type DesignReference = { png: string; name: string; width: number; height: number }

export async function readDesignReference(file: File, ja: boolean): Promise<DesignReference> {
    if (file.size > 20 * 1024 * 1024) throw new BusinessException(ja ?
        '参考画像は20 MB以内にしてください。' : 'Choose an image up to 20 MB.')
    const bitmap = await decodeReferenceImage(file, ja)
    try {
        const scale = Math.min(1, referenceEdge / Math.max(bitmap.width, bitmap.height),
            Math.sqrt(referencePixels / (bitmap.width * bitmap.height)))
        const canvas = document.createElement('canvas')
        const width = canvas.width = Math.max(1, Math.floor(bitmap.width * scale))
        const height = canvas.height = Math.max(1, Math.floor(bitmap.height * scale))
        const context = canvas.getContext('2d')!
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, width, height)
        context.drawImage(bitmap, 0, 0, width, height)
        const png = canvas.toDataURL('image/png').split(',')[1]
        if (png.length > referenceLimit) throw new BusinessException(ja ?
            '送信する画像のサイズが大きすぎます。' : 'The reference is too large to send.')
        return { png, width, height, name: file.name }
    } finally {
        bitmap.close()
    }
}

export async function decodeReferenceImage(file: File, ja: boolean): Promise<ImageBitmap> {
    const signature = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()))
    if (!signature.startsWith('\x89PNG\r\n\x1a\n') && !signature.startsWith('\xff\xd8\xff') &&
        !(signature.startsWith('RIFF') && signature.slice(8) === 'WEBP')) {
        throw new BusinessException(ja ? 'PNG、JPEG、WebPの画像を選択してください。' : 'Choose a PNG, JPEG or WebP image.')
    }
    try {
        return await createImageBitmap(file)
    } catch (error) {
        if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error
        throw Object.assign(new BusinessException(ja ? '画像を読み取れません。ファイルの内容を確認してください。' :
            'Cannot read the image. Check that the file is valid.'), { cause: error })
    }
}
