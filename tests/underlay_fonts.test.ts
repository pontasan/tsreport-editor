import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { ImportedFontInfo } from 'tsreport-core'
import type { FontResource } from '@/app/[lang]/editor/font_loader'
import { createBuiltinFontRegistry, underlayFontUrls } from '@/app/[lang]/editor/font_registry'
import { underlayFontResolver } from '@/app/[lang]/editor/underlay_fonts'

const name = 'STIXTwoMath-Regular'
const file = join(__dirname, '..', 'src', 'public', 'fonts', 'STIXTwoMath.otf')
const font: ImportedFontInfo = {
    baseFont: 'ABCDEF+' + name, familyName: name, subtype: 'Type1',
    flags: 0, bold: false, italic: false, serif: false, fixedPitch: false,
}

function resource(postScriptName: string): FontResource {
    return { font: { postScriptName } } as FontResource
}

describe('PDF underlay font resolution', () => {
    const registry = createBuiltinFontRegistry(resource('Body-Regular'), resource('Math-Regular'), [])
    const entry = { name: 'local', path: 'my #1.otf', postScriptName: name, version: '1+2', extension: '.otf' }

    it('requests only the exact registered face and reuses it within a page', () => {
        const urls = underlayFontUrls(registry, [entry])
        expect(urls.size).toBe(3)
        const load = vi.fn(() => new Uint8Array(readFileSync(file)).buffer)
        const resolve = underlayFontResolver(urls, load)
        const program = resolve(font)!
        expect(load).toHaveBeenCalledWith('/api/fonts/my%20%231.otf?v=1%2B2')
        expect(program.format).toBe('opentype')
        expect(program.data.byteLength).toBe(readFileSync(file).byteLength)
        expect(resolve({ ...font, baseFont: name })).toBe(program)
        expect(load).toHaveBeenCalledOnce()
    })

    it('does not guess by file ID, style, case, legacy aliases or family and never replaces CharProcs', () => {
        const load = vi.fn()
        const resolve = underlayFontResolver(underlayFontUrls(registry, [entry]), load)
        for (const familyName of ['local', 'STIXTwoMath', name.toLowerCase(), 'STIXTwoMath-Bold', 'NotoSansJP', 'Helvetica']) {
            expect(resolve({ ...font, baseFont: familyName, familyName })).toBeNull()
        }
        expect(resolve({ ...font, subtype: 'Type3' })).toBeNull()
        expect(load).not.toHaveBeenCalled()
    })

    it('rejects colliding registrations and does not pick one by sort order', () => {
        const urls = underlayFontUrls(registry, [entry, { ...entry, path: 'duplicate.otf' },
            { ...entry, postScriptName: 'Math-Regular' }])
        expect(urls.get(name)).toBeNull()
        expect(urls.get('Math-Regular')).toBeNull()
        const load = vi.fn()
        expect(underlayFontResolver(urls, load)(font)).toBeNull()
        expect(load).not.toHaveBeenCalled()
    })

    it('detects changes to a font after listing and propagates read errors', () => {
        const urls = new Map([[name, '/api/fonts/account.otf']])
        const resolve = underlayFontResolver(urls, () => { throw new Error('read failed') })
        expect(() => resolve(font)).toThrow('read failed')
        const stale = underlayFontResolver(new Map([['OldName', '/api/fonts/account.otf']]),
            () => new Uint8Array(readFileSync(file)).buffer)
        expect(() => stale({ ...font, familyName: 'OldName' })).toThrow('OldName')
    })
})
