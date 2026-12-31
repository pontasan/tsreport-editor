import { isOutputBand } from '@/lib/common/report/subreport_reference'
import type { CreateReportOptions, ReportTemplate as CoreReportTemplate } from 'tsreport-core'
import type { Action } from './action'
import { normalizeTemplate, type TemplateElement, type ReportTemplate } from './reducer'
import { resolveEditorWorkspacePath, type EditorCurrentFile } from './resource_resolver'
import { compileReportDocument } from 'tsreport-core'
import { dirnamePosix } from '@/lib/common/utils/workspace_path'

export type OpenReportTemplate = { path: string, template: ReportTemplate }

function collectSubreportTemplateExpressions(elements: TemplateElement[], result: Set<string>): void {
    for (let i = 0; i < elements.length; i++) {
        const element = elements[i]
        if (element.kind === 'subreport' && element.templateExpression.trim() !== '') {
            result.add(element.templateExpression)
        }
        if (element.children.length > 0) {
            collectSubreportTemplateExpressions(element.children, result)
        }
    }
}

export function subreportExpressions(template: ReportTemplate): string[] {
    const expressions = new Set<string>()
    for (const band of template.bands) {
        if (isOutputBand(band)) collectSubreportTemplateExpressions(band.elements, expressions)
    }
    return Array.from(expressions)
}

export async function resolveReportDependencies(
    file: EditorCurrentFile, template: ReportTemplate, open: OpenReportTemplate[],
    resolve: typeof Action.resolveSubreportTemplates,
): Promise<OpenReportTemplate[]> {
    const results = await Promise.all(subreportExpressions(template).map(expression =>
        resolve(file.workspace, file.path, template, expression, open)))
    const templates = new Map<string, ReportTemplate>()
    for (const result of results) {
        if (!result.valid) throw new Error(result.message)
        for (const child of result.templates) templates.set(child.path, normalizeTemplate(child.template))
    }
    for (const child of open) templates.set(child.path, child.template)
    return Array.from(templates, ([path, template]) => ({ path, template }))
}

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
            template = compileReportDocument(normalizeTemplate(source))
            converted.set(source, template)
        }
        return { template, workingDirectory: dirnamePosix(resolvedPath) }
    }
}
