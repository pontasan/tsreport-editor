import { BusinessException } from '@/lib/common/exception/business_exception'
import { referenceEdge, referenceLimit, referencePixels } from '@/lib/common/report/design_request'
import { parsePngInfo } from 'tsreport-core'

const end = Buffer.from('0000000049454e44ae426082', 'hex')

export async function normalizeDesignReference(value: string): Promise<string> {
    const bytes = Buffer.from(value, 'base64')
    const invalid = 'Invalid reference image.'
    if (value.length > referenceLimit || bytes.toString('base64') !== value || !bytes.subarray(-12).equals(end)) {
        throw new BusinessException(invalid)
    }
    const sharp = (await import('sharp')).default
    // Verify chunks and dimensions before decoding. Only re-encoded pixels enter the agent.
    try {
        const { width, height } = parsePngInfo(bytes)
        if (width > referenceEdge || height > referenceEdge || width * height > referencePixels) {
            throw new BusinessException('Reference image exceeds the pixel limit.')
        }
        const image = await sharp(bytes, { limitInputPixels: referencePixels, failOn: 'warning' })
            .flatten({ background: '#ffffff' }).png().toBuffer()
        return image.toString('base64')
    } catch (error) {
        if (error instanceof BusinessException) throw error
        throw Object.assign(new BusinessException(invalid), { cause: error })
    }
}
