import { type PageRecord, pageLayoutFromComposition, type PageLayoutProject, type ResolvedLayoutReports } from 'tsreport-core'
import { bindLayoutRows, type CompositionProject, type PageAudit } from '@/lib/common/report/composition'
import type { DataFile, SectionFiles } from './pattern_placement'

type Parent = PageLayoutProject<PageAudit>
type Link = { workspace: string; path: string }

// Pagination can reorder or compute fields while retaining the source row by identity.
export function linkedRowIndex(rows: readonly PageRecord[], record: PageRecord): number | undefined {
    const source = record.sourceValues ?? record.values
    const index = rows.findIndex(row => row.values === source)
    return index < 0 ? undefined : index
}

export type LayoutFileChange = { workspace: string; path: string; renamedTo?: string }

export function renamedSources(parent: Parent, change: LayoutFileChange) {
    const files = parent.layout.dataFiles
    if (!files || change.renamedTo === undefined) return parent
    const { workspace, path, renamedTo } = change
    let updated: typeof files | undefined
    for (const [key, file] of Object.entries(files)) {
        if (file.workspace !== workspace || (path && file.path !== path && !file.path.startsWith(path + '/'))) continue
        updated ??= { ...files }
        updated[key] = path ? { workspace, path: renamedTo + file.path.slice(path.length) } : { workspace: renamedTo, path: file.path }
    }
    return updated ? { ...parent, layout: { ...parent.layout, dataFiles: updated } } : parent
}

export function changeLinkedSource(parent: Parent, file: Link, replacement?: Link): Parent {
    const dataFiles = { ...parent.layout.dataFiles }
    for (const [key, source] of Object.entries(dataFiles)) {
        if (source.workspace !== file.workspace || source.path !== file.path) continue
        if (replacement) dataFiles[key] = replacement
        else delete dataFiles[key]
    }
    const layout = { ...parent.layout }
    if (Object.keys(dataFiles).length) layout.dataFiles = dataFiles
    else delete layout.dataFiles
    return { ...parent, layout }
}

export class LinkedDataIssue extends Error {
    constructor(readonly file: Link, message: string, readonly missing = false, readonly draft = false) {
        super(message)
    }
}

export function linkSection(next: Parent, index: number, files: SectionFiles): Parent {
    const section = next.layout.sections[index]
    if (section.kind !== 'pattern') throw new Error('Expected a pattern section')
    if (!files.main && !Object.keys(files.areas).length) return next
    const dataFiles = { ...next.layout.dataFiles }
    if (files.main) dataFiles[section.dataKey] = { workspace: files.main.workspace, path: files.main.path }
    for (const [id, file] of Object.entries(files.areas)) {
        const key = section.areaDataKeys?.[id]
        if (!key) throw new Error('Missing independent dataset for ' + id)
        dataFiles[key] = { workspace: file.workspace, path: file.path }
    }
    return { ...next, layout: { ...next.layout, dataFiles } }
}

export async function createSectionFiles(files: SectionFiles, signal: AbortSignal, ja: boolean) {
    const pending = Object.values(files.areas)
    if (files.main) pending.unshift(files.main)
    const names = new Set<string>()
    for (const { workspace, path, create } of pending) {
        if (!create) continue
        const key = JSON.stringify([workspace, path])
        if (names.has(key)) throw new Error((ja ? '新しいJSONのファイル名が重複しています。' : 'Duplicate new JSON file: ') + path)
        names.add(key)
    }
    for (const file of pending) {
        signal.throwIfAborted()
        if (file.create) await file.create()
    }
}

// Empty datasets use the same blank design as a newly created frame, regardless of its area name.
function bindingDesign(records: readonly PageRecord[] | undefined): PageRecord {
    return records?.length ? records[0] : { design: 'blank', values: {} }
}

export async function bindAreaFiles(project: CompositionProject, sectionIndex: number, inputs: Record<string, DataFile>,
    remeasure: (updated: CompositionProject) => Promise<CompositionProject>) {
    const section = project.data.sections[sectionIndex]
    const areas = project.data.patterns[section.pattern].areas!
    const files: SectionFiles = { areas: {} }
    let next = project
    for (const [id, { value, file }] of Object.entries(inputs)) {
        const main = areas.find(area => area.id === id)!.source.type === 'main'
        const records = main ? section.records : section.areaRecords?.[id]
        next = await bindLayoutRows(next, sectionIndex, value, bindingDesign(records), id, remeasure)
        if (main) files.main = file
        else files.areas[id] = file
    }
    if (!Object.keys(inputs).length) next = await remeasure(next)
    return { next, files }
}

export async function refreshLinkedData(parent: Parent, resolved: ResolvedLayoutReports,
    read: (file: Link) => Promise<string>, project: (value: Parent) => Promise<CompositionProject>, signal: AbortSignal) {
    const files = parent.layout.dataFiles
    if (!files) return parent
    let next = parent
    const seen = new Set<string>()
    const inputs = new Map<string, unknown>()
    let index = -1
    for (const section of parent.layout.sections) {
        if (section.kind !== 'pattern') continue
        index++
        const targets: [string | undefined, string][] = [[undefined, section.dataKey], ...Object.entries(section.areaDataKeys ?? {})]
        for (const [area, key] of targets) {
            if (!Object.hasOwn(files, key) || seen.has(key)) continue
            seen.add(key)
            const file = files[key]
            const id = JSON.stringify([file.workspace, file.path])
            if (!inputs.has(id)) {
                const text = await read(file)
                signal.throwIfAborted()
                inputs.set(id, JSON.parse(text))
            }
            const input = inputs.get(id)
            const rows = input && typeof input === 'object' && 'rows' in input ? input.rows : input
            const source = next.datasets[key]
            const previous = Array.isArray(source) ? source.map(row => row.values) : source.rows
            if (JSON.stringify(rows) === JSON.stringify(previous)) continue
            const layout = await project(next)
            const current = layout.data.sections[index]
            const records = area === undefined ? current.records : current.areaRecords?.[area]
            const updated = await bindLayoutRows(layout, index, input, bindingDesign(records), area,
                changed => project(pageLayoutFromComposition(changed, next, resolved)))
            signal.throwIfAborted()
            next = pageLayoutFromComposition(updated, next, resolved)
        }
    }
    return next
}
