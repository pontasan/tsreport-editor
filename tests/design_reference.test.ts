import { expect, it, vi } from 'vitest'
import sharp from 'sharp'
import { readDesignReference } from '@/app/[lang]/editor/design_reference'
import { isDesignRequest, referenceLimit } from '@/lib/common/report/design_request'
import { normalizeDesignReference } from '@/lib/server/logic/design_reference'
import { BusinessException } from '@/lib/common/exception/business_exception'

function sample(width = 32, height = 24) {
    return sharp({ create: { width, height, channels: 3, background: '#456789' } }).withMetadata().png().toBuffer()
}

it('allows a visual reference with or without a description and preserves strict field validation', async () => {
    const reference = (await sample()).toString('base64')
    expect(isDesignRequest({ kind: 'page', description: '', reference })).toBe(true)
    expect(isDesignRequest({ kind: 'page', description: 'Two columns', reference })).toBe(true)
    expect(isDesignRequest({ kind: 'page', description: 'Two columns' })).toBe(true)
    expect(isDesignRequest({ kind: 'page', description: ' ' })).toBe(false)
    const request = {
        kind: 'elements', fields: [{ name: 'name', type: 'string' }], width: 120, height: 150,
        description: '', occupied: [], reference,
    } as const
    const data = { ...request, fields: [...request.fields], occupied: [] }
    expect(isDesignRequest(data)).toBe(true)
    const extra = { ...data, rows: [{ name: 'Private' }] }
    expect(isDesignRequest(extra)).toBe(false)
    expect(isDesignRequest({ ...data, reference: 'https://example.com' })).toBe(false)
    expect(isDesignRequest({ ...data, reference: reference + 'a'.repeat(referenceLimit) })).toBe(false)
})

it('only forwards PNG pixels, stripping metadata', async () => {
    const raw = await sample()
    expect((await sharp(raw).metadata()).exif).toBeDefined()
    const image = Buffer.from(await normalizeDesignReference(raw.toString('base64')), 'base64')
    const metadata = await sharp(image).metadata()
    expect(metadata.exif).toBeUndefined()
    expect(metadata).toMatchObject({ width: 32, height: 24, format: 'png' })
    expect(await sharp(image).raw().toBuffer()).toEqual(await sharp(raw).raw().toBuffer())
})

it('rejects oversized, invalid, truncated and altered PNG files before inference', async () => {
    const png = await sample()
    const damaged = Buffer.from(png)
    damaged[19] ^= 1
    for (const input of [await sample(1601, 1), await sample(1280, 1025), png.subarray(0, -1),
        Buffer.concat([png, Buffer.of(0)]), damaged, Buffer.from('not a PNG')]) {
        await expect(normalizeDesignReference(input.toString('base64'))).rejects.toBeInstanceOf(BusinessException)
    }
    await expect(normalizeDesignReference(png.toString('base64') + '!')).rejects.toBeInstanceOf(BusinessException)
})

it('reports damaged image data and rejects a mislabeled SVG before browser decoding', async () => {
    const decode = vi.fn().mockRejectedValue(new DOMException('Bad pixels', 'InvalidStateError'))
    vi.stubGlobal('createImageBitmap', decode)
    try {
        await expect(readDesignReference(new File(['<svg/>'], 'image.png', { type: 'image/png' }), true))
            .rejects.toBeInstanceOf(BusinessException)
        expect(decode).not.toHaveBeenCalled()
        await expect(readDesignReference(new File([Uint8Array.of(255, 216, 255)], 'broken.jpg'), true))
            .rejects.toThrow('画像を読み取れません')
        expect(decode).toHaveBeenCalledOnce()
    } finally { vi.unstubAllGlobals() }
})
