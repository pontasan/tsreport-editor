export type DesignField = { name: string; type: 'string' | 'number' | 'boolean' }
export type Box = { x: number; y: number; width: number; height: number }
export const referenceEdge = 1600
export const referencePixels = 1280 * 1024
export const referenceLimit = 7 * 1024 * 1024

export type DesignRequest = { description: string; reference?: string } & ({ kind: 'page' } | {
    kind: 'elements'; fields: DesignField[]; width: number; height: number; occupied: Box[]
})

function dimension(value: unknown) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 14400
}

export function inside(box: Box, width: number, height: number) {
    return Number.isFinite(box.x) && Number.isFinite(box.y) && box.x >= 0 && box.y >= 0 &&
        dimension(box.width) && dimension(box.height) && box.x + box.width <= width && box.y + box.height <= height
}

// Reject extra properties at the network boundary, including record values.
export function isDesignRequest(data: DesignRequest): boolean {
    if (!data || typeof data.description !== 'string' || data.description.length > 4000) return false
    const attached = Object.hasOwn(data, 'reference')
    if (attached && (typeof data.reference !== 'string' || data.reference.length > referenceLimit ||
        !data.reference.startsWith('iVBORw0KGgo'))) return false
    const keys = Object.keys(data).length - Number(attached)
    if (data.kind === 'page') return keys === 2 && (attached || !!data.description.trim())
    if (data.kind !== 'elements' || keys !== 6) return false
    return dimension(data.width) && dimension(data.height) && Array.isArray(data.fields) &&
        data.fields.length > 0 && data.fields.length <= 100 && data.fields.every(field => field &&
            Object.keys(field).length === 2 && typeof field.name === 'string' && field.name.length <= 128 &&
            /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(field.name) && ['string', 'number', 'boolean'].includes(field.type)) &&
        Array.isArray(data.occupied) && data.occupied.length <= 512 && data.occupied.every(box => box &&
            Object.keys(box).length === 4 && inside(box, data.width, data.height))
}
