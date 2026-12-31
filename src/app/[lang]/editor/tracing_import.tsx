'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from 'primereact/button'
import { BusinessException } from '@/lib/common/exception/business_exception'
import type { FontEntry, FontResource } from './font_loader'
import { underlayFontUrls } from './font_registry'
import { PdfReadError, UnderlayPdf, underlayCancelled } from './composition_client'
import { encodeUnderlay } from './layout_underlay'
import { tracingLayout, type TracingPage } from './layout_start'
import styles from './new_layout_dialog.module.css'

type Props = {
    ja: boolean
    registry: Map<string, FontResource>
    fonts: FontEntry[]
    onBusy(busy: boolean): void
    requestSwitch(action: () => void): void
    apply(layout: ReturnType<typeof tracingLayout>): void
}

export default function TracingImport({ ja, registry, fonts, onBusy, requestSwitch, apply }: Props) {
    const input = useRef<HTMLInputElement>(null)
    const reader = useRef<UnderlayPdf | null>(null)
    const [pdf, setPdf] = useState<{ name: string; count: number }>()
    const [first, setFirst] = useState('1')
    const [last, setLast] = useState('')
    const [current, setCurrent] = useState<number>()
    const busy = current !== undefined
    useEffect(() => () => { reader.current?.close(); reader.current = null }, [])

    async function read(file?: File) {
        if (file) {
            reader.current?.close()
            reader.current = new UnderlayPdf(underlayFontUrls(registry, fonts), ja)
            setPdf(undefined)
        }
        const source = reader.current!
        onBusy(true)
        setCurrent(0)
        try {
            if (file) {
                const count = await source.open(file)
                setPdf({ name: file.name, count })
                setFirst('1')
                setLast(String(count))
                return
            }
            const pages: TracingPage[] = []
            for (let page = Number(first); page <= Number(last); page++) {
                setCurrent(page)
                const { canvas, width, height, ratio } = await source.page(page, registry)
                const image = await encodeUnderlay(canvas)
                if (reader.current !== source) return
                pages.push({ width, height, guide: { name: pdf!.name, page, width, height, image, ratio,
                    x: 0, y: 0, opacity: .35, visible: true, lockedRatio: true } })
            }
            apply(tracingLayout(pages))
        } catch (error) {
            if (error === underlayCancelled) return
            if (error instanceof PdfReadError) throw Object.assign(new BusinessException(
                (ja ? '下絵のPDFを読み取れません。' : 'Cannot read the PDF underlay. ') + error.message), { cause: error })
            throw error
        } finally {
            onBusy(false)
            setCurrent(undefined)
        }
    }

    return <form className={styles.body} onSubmit={e => { e.preventDefault(); requestSwitch(() => void read()) }}>
        <p>{ja ? 'PDFの用紙サイズに合わせて、ページごとに下絵を敷きます。AIへの送信・課金はありません。下絵は保存され、印刷には含まれません。' :
            'Create a layout at each PDF page’s original size. No AI upload or charge. Underlays are saved and excluded from print.'}</p>
        <input hidden ref={input} type="file" accept=".pdf,application/pdf" onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void read(file)
        }} />
        <div><Button type="button" size="small" outlined={!!pdf} disabled={busy} icon="pi pi-folder-open"
            label={ja ? 'PDFを選択' : 'Select PDF'} onClick={() => input.current!.click()} /></div>
        {pdf && <>
            <p>{pdf.name} · {pdf.count}{ja ? 'ページ' : ' pages'}</p>
            {pdf.count > 1 && <div className={styles.range}>
                <label>{ja ? '開始ページ' : 'First page'}<input type="number" min="1" max={pdf.count} required disabled={busy} value={first} onChange={e => setFirst(e.target.value)} /></label>
                <label>{ja ? '終了ページ' : 'Last page'}<input type="number" min={Number(first) || 1} max={pdf.count} required disabled={busy} value={last} onChange={e => setLast(e.target.value)} /></label>
            </div>}
            <div className={styles.footer}>
                {busy && <span role="status">{current} / {last}</span>}
                <Button size="small" disabled={busy} type="submit" label={ja ? 'レイアウトを作成' : 'Create layout'} />
            </div>
        </>}
    </form>
}
