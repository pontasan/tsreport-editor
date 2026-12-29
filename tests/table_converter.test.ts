import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Font, TextMeasurer, createReport } from 'tsreport-core'
import { convertEditorTemplateToCore } from '../src/app/[lang]/editor/template_converter'
import { createDefaultElement, createDefaultTemplate, normalizeTemplate, type ReportTemplate } from '../src/app/[lang]/editor/reducer'
import { getTableColumns, getTableSectionRows, setTableColumns, updateTableChildren, updateTableColumnProps } from '../src/app/[lang]/editor/table_editor_model'

describe('table editor integration', () => {
    it.each([undefined, 'inherit', 'none', 'solid'] as const)('distinguishes white from column inheritance with mode %s', (mode) => {
        const template = createDefaultTemplate()
        const table = createDefaultElement('grid', 'table', 0, 0, 220, 100)
        const columns = getTableColumns(table)
        columns[0]!.style.backcolor = '#334455'
        const rows = getTableSectionRows(table, 'detail')
        const cell = rows[0]!.cells[0]!
        cell.style = { ...cell.style, backcolor: '#FFFFFF', backcolorMode: mode }
        template.bands.find(b => b.type === 'detail')!.elements = [
            { ...table, ...updateTableChildren(table, { columns, detailRows: rows }) },
        ]
        const restored = normalizeTemplate(JSON.parse(JSON.stringify(template)))
        const def = convertEditorTemplateToCore(restored).bands.details![0]!.elements![0]!
        expect(def.type).toBe('table')
        if (def.type === 'table') {
            expect(def.columns[0]!.style!.backcolor).toBe('#334455')
            expect(def.detailRows![0]!.cells[0]!.backcolor).toBe(mode === 'solid' ? '#FFFFFF' : mode === 'none' ? null : undefined)
        }
    })

    it('preserves disabled sides and all-null cell overrides over column rules through JSON', () => {
        const template = createDefaultTemplate()
        const table = createDefaultElement('grid', 'table', 0, 0, 220, 100)
        const rows = getTableSectionRows(table, 'detail')
        const none = { top: null, bottom: null, left: null, right: null }
        const columns = getTableColumns(table)
        const rule = { width: 2, color: '#123456', style: 'solid' as const }
        columns[0]!.style.border = { ...none, bottom: rule }
        rows[0]!.cells[0]!.style = { ...rows[0]!.cells[0]!.style, border: none }
        const updated = { ...table, ...updateTableChildren(table, { columns, detailRows: rows }) }
        template.bands.find(b => b.type === 'detail')!.elements = [updated]
        const normalized = normalizeTemplate(JSON.parse(JSON.stringify(template)))
        const restored = normalized.bands.find(b => b.type === 'detail')!.elements[0]!
        expect(getTableSectionRows(restored, 'detail')[0]!.cells[0]!.style.border).toEqual(none)
        expect(getTableColumns(restored)[0]!.style.border).toEqual(getTableColumns(updated)[0]!.style.border)
        const converted = convertEditorTemplateToCore(normalized).bands.details![0]!.elements![0]!
        expect(converted.type).toBe('table')
        if (converted.type === 'table') {
            expect(converted.columns[0]!.style!.border!.bottom).toEqual(rule)
            expect(converted.detailRows![0]!.cells[0]!.border).toEqual(none)
        }
    })

    // Verify legacy flat table properties migrate into the children-tree structure on normalize
    it('normalizes persisted table structure (migration from old format)', () => {
        const raw = {
            ...createDefaultTemplate(),
            bands: [{
                type: 'detail',
                height: 120,
                startNewPage: false,
                splitType: 'Stretch',
                enabled: true,
                printWhenExpression: '',
                elements: [{
                    ...createDefaultElement('table_1', 'table', 10, 10, 200, 80),
                    // Legacy flat properties (children emptied to reproduce the old format)
                    children: [],
                    tableColumns: [
                        { width: 90, style: { forecolor: '#123456' } },
                        { width: 110 },
                    ],
                    tableHeaderRows: [{
                        height: 24,
                        cells: [
                            { text: 'Header A', colSpan: 2, style: { backcolor: '#EEEEEE' } },
                        ],
                    }],
                    tableDetailRows: [{
                        height: 18,
                        cells: [
                            { expression: 'field.name' },
                            { expression: 'field.value', rowSpan: 1 },
                        ],
                    }],
                    tableFooterRows: [{
                        height: 20,
                        cells: [
                            { text: 'Total' },
                            { expression: 'field.total' },
                        ],
                    }],
                }],
            }],
        } as unknown as ReportTemplate

        const normalized = normalizeTemplate(raw)
        const detail = normalized.bands.find(function (band) { return band.type === 'detail' })!
        const element = detail.elements[0]!

        // In the new format, data is read through accessors
        const columns = getTableColumns(element)
        expect(columns[0]!.width).toBe(90)
        expect(columns[0]!.style.forecolor).toBe('#123456')

        const headerRows = getTableSectionRows(element, 'header')
        expect(headerRows[0]!.cells[0]!.colSpan).toBe(2)
        expect(headerRows[0]!.cells[0]!.style.backcolor).toBe('#EEEEEE')

        const footerRows = getTableSectionRows(element, 'footer')
        expect(footerRows).toHaveLength(1)
    })

    // Verify columns, merged header cells, and detail rows convert into the core table definition
    it('converts editor table model into core table definition', () => {
        const template = createDefaultTemplate()
        const detailBand = template.bands.find(function (band) { return band.type === 'detail' })!
        const table = createDefaultElement('table_1', 'table', 0, 0, 220, 100)

        // Modify column definitions through the accessor
        const columns = getTableColumns(table)
        const newColumns = [
            {
                width: 100,
                style: {
                    ...columns[0]!.style,
                    forecolor: '#0000FF',
                    border: {
                        top: null,
                        bottom: null,
                        left: null,
                        right: { width: 1.5, color: '#008800', style: 'solid' as const },
                    },
                },
            },
            { ...columns[1]! },
        ]

        const headerRows = getTableSectionRows(table, 'header')
        const newHeaderRows = [{
            height: 20,
            cells: [
                {
                    ...headerRows[0]!.cells[0]!,
                    expression: '"Merged"',
                    colSpan: 2,
                    rowSpan: 1,
                    style: {
                        ...headerRows[0]!.cells[0]!.style,
                        backcolor: '#FFF4CC',
                    },
                },
            ],
        }]

        const detailRows = getTableSectionRows(table, 'detail')
        const newDetailRows = [{
            height: 18,
            cells: [
                { ...detailRows[0]!.cells[0]!, expression: 'field.name' },
                { ...detailRows[0]!.cells[1]!, expression: 'field.value' },
            ],
        }]

        const updated = { ...table, ...updateTableChildren(table, {
            columns: newColumns,
            headerRows: newHeaderRows,
            detailRows: newDetailRows,
        }) }

        detailBand.elements = [updated]

        const converted = convertEditorTemplateToCore(template)
        const detail = converted.bands.details?.[0]
        expect(detail).toBeDefined()
        const element = detail!.elements?.[0] as any

        expect(element.type).toBe('table')
        expect(element.columns[0].style.forecolor).toBe('#0000FF')
        expect(element.columns[0].style.border.right.color).toBe('#008800')
        expect(element.headerRows[0].cells[0].colSpan).toBe(2)
        expect(element.headerRows[0].cells[0].backcolor).toBe('#FFF4CC')
        expect(element.detailRows[0].cells[0].expression).toBe('field.name')
    })

    // Verify tableAutoWidth, dataSourceExpression, and per-column minWidth / maxWidth convert and execute in flow layout
    it('supports tableAutoWidth, dataSourceExpression, and column minWidth/maxWidth in flow layout', () => {
        const fontBuffer = readFileSync(resolve(process.cwd(), 'app/[lang]/fonts/NotoSansJP-VariableFont_wght.ttf'))
        const font = Font.load(fontBuffer.buffer.slice(fontBuffer.byteOffset, fontBuffer.byteOffset + fontBuffer.byteLength) as ArrayBuffer)
        const fontMap = new Map([['NotoSansJP', new TextMeasurer(font)]])

        const template = createDefaultTemplate()
        template.layoutMode = 'flow'
        template.pageSettings = {
            ...template.pageSettings,
            size: 'custom',
            width: 300,
            height: 200,
            marginTop: 0,
            marginBottom: 0,
            marginLeft: 0,
            marginRight: 0,
            columnWidth: 300,
        }
        const detailBand = template.bands.find(function (band) { return band.type === 'detail' })!
        let table = createDefaultElement('table_auto', 'table', 0, 0, 240, 80)
        table.tableAutoWidth = true
        table.dataSourceExpression = 'param.items'

        const headerRows = getTableSectionRows(table, 'header')
        const detailRows = getTableSectionRows(table, 'detail')
        const footerRows = getTableSectionRows(table, 'footer')
        table = {
            ...table,
            ...updateTableChildren(table, {
                headerRows: [{
                    height: 20,
                    cells: [
                        { ...headerRows[0]!.cells[0]!, expression: '"ID"', style: { ...headerRows[0]!.cells[0]!.style, fontFamily: 'NotoSansJP' } },
                        { ...headerRows[0]!.cells[1]!, expression: '"Description"', style: { ...headerRows[0]!.cells[1]!.style, fontFamily: 'NotoSansJP' } },
                    ],
                }],
                detailRows: [{
                    height: 18,
                    cells: [
                        { ...detailRows[0]!.cells[0]!, expression: 'field.code', style: { ...detailRows[0]!.cells[0]!.style, fontFamily: 'NotoSansJP' } },
                        { ...detailRows[0]!.cells[1]!, expression: 'field.label', style: { ...detailRows[0]!.cells[1]!.style, fontFamily: 'NotoSansJP' } },
                    ],
                }],
                footerRows: footerRows.map(function (r) {
                    return {
                        ...r,
                        cells: r.cells.map(function (c, idx) {
                            return { ...c, expression: idx === 0 ? '"Total"' : '"2"', style: { ...c.style, fontFamily: 'NotoSansJP' } }
                        }),
                    }
                }),
            }),
        }
        let cols = getTableColumns(table)
        cols = updateTableColumnProps(cols, 0, { minWidth: 40, maxWidth: 70 })
        cols = updateTableColumnProps(cols, 1, { minWidth: 120, maxWidth: 200 })
        table = { ...table, ...setTableColumns(table, cols) }
        detailBand.elements = [table]
        template.bands = [detailBand]

        const normalized = normalizeTemplate(JSON.parse(JSON.stringify(template)) as ReportTemplate)
        const normalizedDetail = normalized.bands.find(function (b) { return b.type === 'detail' })!
        const normalizedTable = normalizedDetail.elements[0]!
        expect(normalizedTable.tableAutoWidth).toBe(true)
        expect(normalizedTable.dataSourceExpression).toBe('param.items')
        expect(getTableColumns(normalizedTable)[0]).toMatchObject({ minWidth: 40, maxWidth: 70 })
        expect(getTableColumns(normalizedTable)[1]).toMatchObject({ minWidth: 120, maxWidth: 200 })

        const coreTemplate = convertEditorTemplateToCore(normalized)
        const coreTable = coreTemplate.bands.details![0]!.elements![0]!
        expect(coreTable).toMatchObject({
            type: 'table',
            autoWidth: true,
            dataSourceExpression: 'param.items',
            columns: [
                { minWidth: 40, maxWidth: 70 },
                { minWidth: 120, maxWidth: 200 },
            ],
        })

        const doc = createReport(
            coreTemplate,
            {
                rows: [{}],
                parameters: {
                    items: [
                        { code: 'A1', label: '自動列幅調整と最小最大制約のテスト行' },
                        { code: 'B2', label: '2行目のデータ' },
                    ],
                },
            },
            { fontMap },
        )
        expect(doc.pages.length).toBe(1)
        expect(doc.pages[0]!.children.length).toBeGreaterThan(0)
    })
})
