import {
    DEFAULT_FONT_ID,
    LEGACY_DEFAULT_FONT_ID,
    LEGACY_MATH_FONT_ID,
    MATH_FONT_ID,
} from '@/lib/common/font_ids'
import type { FontEntry, FontResource } from './font_loader'

export const FONT_URL = '/fonts/NotoSansJP-VariableFont_wght.ttf'
export const MATH_FONT_URL = '/fonts/STIXTwoMath.otf'

// Key by the PostScript name, never by the editor's file ID or a family alias.
// A duplicate name cannot identify a single program.
export function underlayFontUrls(registry: Map<string, FontResource>, entries: readonly FontEntry[]): Map<string, string | null> {
    const urls = new Map<string, string | null>()
    urls.set(registry.get(DEFAULT_FONT_ID)!.font.postScriptName, FONT_URL)
    urls.set(registry.get(MATH_FONT_ID)!.font.postScriptName, MATH_FONT_URL)
    for (const entry of entries) {
        const name = entry.postScriptName
        if (!name) continue
        urls.set(name, urls.has(name) ? null : '/api/fonts/' + encodeURIComponent(entry.path) + '?v=' + encodeURIComponent(entry.version))
    }
    return urls
}

export type AccountFontId = { name: string }

export function createBuiltinFontRegistry(
    defaultResource: FontResource,
    mathResource: FontResource,
    accountFonts: readonly AccountFontId[],
): Map<string, FontResource> {
    const registry = new Map<string, FontResource>()
    registry.set(DEFAULT_FONT_ID, defaultResource)
    registry.set(MATH_FONT_ID, mathResource)
    reconcileLegacyBuiltinAliases(registry, accountFonts)
    return registry
}

export function reconcileLegacyBuiltinAliases(
    registry: Map<string, FontResource>,
    accountFonts: readonly AccountFontId[],
): void {
    reconcileLegacyBuiltinAlias(registry, accountFonts, DEFAULT_FONT_ID, LEGACY_DEFAULT_FONT_ID)
    reconcileLegacyBuiltinAlias(registry, accountFonts, MATH_FONT_ID, LEGACY_MATH_FONT_ID)
}

function reconcileLegacyBuiltinAlias(
    registry: Map<string, FontResource>,
    accountFonts: readonly AccountFontId[],
    builtinId: string,
    legacyId: string,
): void {
    let accountOwnsLegacyId = false
    for (let i = 0; i < accountFonts.length; i++) {
        if (accountFonts[i]!.name === legacyId) {
            accountOwnsLegacyId = true
            break
        }
    }
    if (accountOwnsLegacyId) {
        if (registry.get(legacyId) === registry.get(builtinId)) registry.delete(legacyId)
        return
    }
    registry.set(legacyId, registry.get(builtinId)!)
}
