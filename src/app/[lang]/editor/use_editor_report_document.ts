'use client'

import { useEffect, useMemo, useState } from 'react'
import { Font } from 'tsreport-core'
import type { LayoutResources, DataSource, RenderDocument, ReportTemplate } from 'tsreport-core'
import type { PreviewConnector, PreviewTemplatePayload } from 'tsreport-react'
import type { ImageRequest, SubreportRequest, CompositionRequest, ReportLayoutWorkerRequest, ReportLayoutWorkerResponse } from './report_layout_worker_messages'

export type EditorReportDocumentResult = {
    resources?: LayoutResources
    counts?: Record<number, number>
    document: RenderDocument | null
    fonts: Record<string, Font> | null
    error: Error | null
}

export function useEditorReportDocument(
    template: ReportTemplate,
    dataSource: DataSource,
    baseFonts: Record<string, Font>,
    resolveFontBytes: (fontId: string) => Promise<Uint8Array | null>,
    connector: PreviewConnector,
    workingDirectory?: string,
    composition?: CompositionRequest,
    scoped?: Record<string, PreviewConnector>,
    snapshot?: LayoutResources,
    reportScope?: string,
): EditorReportDocumentResult {
    const runToken = useMemo(function () {
        return { template, dataSource, baseFonts, resolveFontBytes, connector, workingDirectory, composition, scoped, snapshot, reportScope }
    }, [template, dataSource, baseFonts, resolveFontBytes, connector, workingDirectory, composition, scoped, snapshot, reportScope])
    const [state, setState] = useState<EditorReportDocumentResult & { token: object | null }>({
        token: null,
        document: null,
        fonts: null,
        error: null,
    })

    useEffect(function () {
        let cancelled = false
        const worker = new Worker(new URL('./report_layout_worker.ts', import.meta.url), { type: 'module' })
        const effectiveFonts: Record<string, Font> = { ...baseFonts }
        const captured: LayoutResources = { images: Object.create(null), subreports: Object.create(null) }
        function resource<T>(values: Record<string, T>, key: string): T {
            if (!Object.hasOwn(values, key)) throw new Error('Uncaptured resource: ' + key)
            return values[key]!
        }
        const sentFontIds = new Set<string>()

        worker.onmessage = function (event: MessageEvent<ReportLayoutWorkerResponse>) {
            if (cancelled) return
            const response = event.data
            if (response.type === 'error') {
                setState({ token: runToken, document: null, fonts: null, error: new Error(response.message) })
                worker.terminate()
                return
            }
            if (response.type === 'measured') {
                setState({ token: runToken, document: null, fonts: null, counts: response.counts, error: null })
                worker.terminate()
                return
            }
            if (response.type === 'done') {
                setState({ token: runToken, document: response.document, resources: captured, fonts: effectiveFonts, error: null })
                worker.terminate()
                return
            }
            void resolveResources(response.images, response.subreports).catch(function (error: unknown) {
                if (!cancelled) setState({ token: runToken, document: null, fonts: null, error: error instanceof Error ? error : new Error(String(error)) })
                worker.terminate()
            })
        }
        worker.onerror = function (event) {
            if (!cancelled) setState({ token: runToken, document: null, fonts: null, error: new Error(event.message || 'Report layout worker failed') })
            worker.terminate()
        }

        async function collectFonts(ids: string[]): Promise<Record<string, ArrayBuffer>> {
            const result: Record<string, ArrayBuffer> = {}
            for (let i = 0; i < ids.length; i++) {
                const id = ids[i]!
                if (sentFontIds.has(id)) continue
                sentFontIds.add(id)
                const bytes = await resolveFontBytes(id)
                if (bytes === null) continue
                const copy = new Uint8Array(bytes.byteLength)
                copy.set(bytes)
                result[id] = copy.buffer
                if (effectiveFonts[id] === undefined) effectiveFonts[id] = Font.load(copy.buffer.slice(0))
            }
            return result
        }

        function resources(scope?: string) {
            return scope === undefined ? connector : scoped![scope]
        }

        async function resolveResources(
            imageRefs: ImageRequest[],
            subreportRequests: SubreportRequest[],
        ): Promise<void> {
            const resolvedImages = await Promise.all(imageRefs.map(async function ({ scope, key, ref }) {
                const value = snapshot ? resource(snapshot.images, JSON.stringify([scope ?? reportScope, ref])) : await resources(scope).resolveImage(ref)
                captured.images[key] = value
                return { ref: key, value }
            }))
            const resolvedSubreports = await Promise.all(subreportRequests.map(async function (request) {
                const payload = snapshot ? resource(snapshot.subreports, JSON.stringify([request.scope ?? reportScope, request.workingDirectory, request.ref]))
                    : await resources(request.scope).fetchSubreportTemplate(request.ref, { workingDirectory: request.workingDirectory })
                captured.subreports[request.key] = payload
                return { key: request.key, payload }
            }))
            const fontIds: string[] = []
            for (let i = 0; i < resolvedSubreports.length; i++) {
                const payload: PreviewTemplatePayload | null = resolvedSubreports[i]!.payload
                if (payload === null) continue
                for (let j = 0; j < payload.fontIds.length; j++) {
                    const id = payload.fontIds[j]!
                    if (!fontIds.includes(id)) fontIds.push(id)
                }
            }
            const fontSources = await collectFonts(fontIds)
            if (cancelled) return
            const request: ReportLayoutWorkerRequest = {
                type: 'resolved', images: resolvedImages, subreports: resolvedSubreports, fonts: fontSources,
            }
            worker.postMessage(request, Object.values(fontSources))
        }

        void collectFonts(Object.keys(baseFonts)).then(function (fontSources) {
            if (cancelled) return
            const request: ReportLayoutWorkerRequest = {
                type: 'start', composition, template, dataSource, fonts: fontSources, workingDirectory,
            }
            worker.postMessage(request, Object.values(fontSources))
        }).catch(function (error: unknown) {
            if (!cancelled) setState({ token: runToken, document: null, fonts: null, error: error instanceof Error ? error : new Error(String(error)) })
            worker.terminate()
        })

        return function () {
            cancelled = true
            worker.terminate()
        }
    }, [template, dataSource, baseFonts, resolveFontBytes, connector, workingDirectory, composition, scoped, snapshot, reportScope, runToken])

    return state.token === runToken
        ? { resources: state.resources, counts: state.counts, document: state.document, fonts: state.fonts, error: state.error }
        : { document: null, fonts: null, error: null }
}
