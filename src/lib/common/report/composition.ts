import {
    emptyLayout as createLayout, openComposition as readLayout,
    type CompositionProject as Project, type PageAnalysis,
} from 'tsreport-core'

export {
    assembleComposition, bindLayoutRows, materializeComposition, packAssets, placementPreview,
    saveComposition, unpackAssets, validateComposition, compositionIssue as proposalIssue,
    type CompositionData, type PatternTemplates, type SheetAssets, type SheetObservation,
} from 'tsreport-core'

export type CompositionPolicy = 'faithful' | 'shared'
export type CompositionMode = 'fast' | 'strict'
export type PageAudit = {
    page: number
    width: number
    height: number
    analysis: PageAnalysis
    score: number
    inkScore: number
    bindingAttempts?: number
    attempts: number
    inputTokens: number
    outputTokens: number
}
export type CompositionProgress = { stage: 'reading' | 'inferring' | 'checking' | 'paginating' | 'sharing' | 'loading'; page: number; count: number; attempt?: number }

export type CompositionProject = Project<PageAudit>
export const openComposition = readLayout<PageAudit>
export const emptyLayout = createLayout<PageAudit>

export function comparePixels(a: Uint8ClampedArray, b: Uint8ClampedArray) {
    if (a.length !== b.length || !a.length || a.length % 4 !== 0) throw new Error('Page size mismatch')
    let different = 0
    let ink = 0
    for (let i = 0; i < a.length; i += 4) {
        if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) different++
        if ((a[i] & b[i] & a[i + 1] & b[i + 1] & a[i + 2] & b[i + 2]) !== 255) ink++
    }
    return { score: 1 - different / (a.length / 4), inkScore: ink ? 1 - different / ink : 1 }
}
