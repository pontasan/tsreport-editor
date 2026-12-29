import type { CreateReportOptions, ReportTemplate as CoreReportTemplate } from 'tsreport-core'
import { normalizeTemplate, type ReportTemplate } from './reducer'
import { resolveEditorWorkspacePath, type EditorCurrentFile } from './resource_resolver'
import { convertEditorTemplateToCore } from './template_converter'
import { dirnamePosix } from '@/lib/common/utils/workspace_path'

export type OpenReportTemplate = { path: string, template: ReportTemplate }

export function createEditorSubreportResolver(
    file: EditorCurrentFile | null,
    rootTemplate: ReportTemplate,
    availableTemplates: OpenReportTemplate[],
): CreateReportOptions['resolveSubreportTemplate'] | undefined {
    const templatesByPath = new Map<string, ReportTemplate>()
    const templatesByName = new Map<string, OpenReportTemplate>()
    const converted = new Map<ReportTemplate, CoreReportTemplate>()

    if (file !== null) {
        templatesByPath.set(file.path, rootTemplate)
        if (rootTemplate.name !== '') {
            templatesByName.set(rootTemplate.name, { path: file.path, template: rootTemplate })
        }
    }

    for (let i = 0; i < availableTemplates.length; i++) {
        const entry = availableTemplates[i]
        templatesByPath.set(entry.path, entry.template)
        if (entry.template.name !== '') {
            templatesByName.set(entry.template.name, entry)
        }
    }

    if (templatesByPath.size === 0 && templatesByName.size === 0) return undefined

    return function resolveSubreportTemplate(ref: string): { template: CoreReportTemplate, workingDirectory?: string } | null {
        const byName = templatesByName.get(ref)
        const resolvedPath = byName === undefined ? resolveEditorWorkspacePath(ref, file) : byName.path
        if (resolvedPath === null) return null
        const source = byName === undefined ? templatesByPath.get(resolvedPath) : byName.template
        if (source === undefined) return null
        let template = converted.get(source)
        if (template === undefined) {
            template = convertEditorTemplateToCore(normalizeTemplate(source))
            converted.set(source, template)
        }
        return { template, workingDirectory: dirnamePosix(resolvedPath) }
    }
}
