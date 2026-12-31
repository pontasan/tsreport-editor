'use client'

import { useState, useMemo, useRef, useEffect } from 'react'
import Image from 'next/image'
import { Button } from 'primereact/button'
import { Dialog } from 'primereact/dialog'
import { fetchProxy } from '@/lib/client/utils/fetch_proxy'
import { BusinessException } from '@/lib/common/exception/business_exception'
import { readDesignReference, type DesignReference } from './design_reference'
import { isDesignRequest } from '@/lib/common/report/design_request'
import { buildDesign, designRequest, type DesignProposal, type DesignTarget } from './composition_design'
import { DesignPreview } from './composition_canvas'
import type { PreviewProps } from './preview_modal'
import { AnalysisAccess } from './analysis_access'
import { useDocumentName } from './new_layout_dialog'
import panel from './property_panel.module.css'
import styles from './composition_dialog.module.css'

type Props = PreviewProps & {
    ja: boolean
    admin: boolean
    target?: DesignTarget
    savePath?: string
    saving: boolean
    accept(proposal: DesignProposal, fileName?: string): Promise<void>
}

export default function DesignAssistant(props: Props) {
    const { target, ja, onClose } = props
    const [description, setDescription] = useState('')
    const name = useDocumentName(ja, '.layout', props.savePath?.split('/').pop() ?? '', panel.input)
    const [reference, setReference] = useState<DesignReference>()
    const [reading, setReading] = useState(false)
    const [dragging, setDragging] = useState(false)
    const picker = useRef<HTMLInputElement>(null)
    const prompt = useRef<HTMLTextAreaElement>(null)
    const [pending, setPending] = useState(false)
    const [proposal, setProposal] = useState<DesignProposal>()
    const active = useRef<AbortController | null>(null)
    useEffect(() => () => active.current?.abort(), [])
    useEffect(() => {
        if (!proposal) prompt.current?.focus()
    }, [proposal])
    const canAttach = !reading && !pending && !proposal && !props.saving
    useEffect(() => {
        function preventFileNavigation(event: DragEvent) {
            if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
        }
        window.addEventListener('dragover', preventFileNavigation)
        window.addEventListener('drop', preventFileNavigation)
        return () => {
            window.removeEventListener('dragover', preventFileNavigation)
            window.removeEventListener('drop', preventFileNavigation)
        }
    }, [])
    async function attach(files: FileList) {
        if (!canAttach || !files.length) return
        if (files.length !== 1) throw new BusinessException(ja ? '参考画像は1枚だけ選択してください。' : 'Select one reference image.')
        setReading(true)
        try {
            setReference(await readDesignReference(files[0], ja))
            prompt.current?.focus()
        } finally { setReading(false) }
    }
    const base = useMemo(() => designRequest('', target), [target])
    const request = { ...base, description: description.trim(), ...(reference && { reference: reference.png }) }
    const valid = isDesignRequest(request)
    async function generate() {
        const controller = new AbortController()
        active.current = controller
        setPending(true)
        try {
            const response = await fetchProxy('/api/composition', {
                method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
            })
            const { layout } = await response.json()
            setProposal(await buildDesign(layout, props.defaultFontId, target))
        } catch (error) {
            if (error !== controller.signal.reason) throw error
        } finally {
            active.current = null
            setPending(false)
        }
    }
    const referenceLabel = ja ? '参考画像' : 'Reference image'
    const title = target ? (ja ? 'JSONから帳票要素を追加' : 'Add elements from JSON') :
        (ja ? '説明からレイアウトとJSONを作成' : 'Create a layout and JSON from a description')
    return <Dialog visible modal header={title} onShow={() => prompt.current?.focus()} onHide={onClose} closable={!pending && !props.saving} closeOnEscape={!pending && !props.saving}
        style={{ width: '44rem', maxWidth: '95vw' }}>
        <div className={styles.assistant} inert={props.saving}
            onPaste={event => {
                if (!event.clipboardData.files.length || (event.target as HTMLElement).closest('form')) return
                event.preventDefault()
                void attach(event.clipboardData.files)
            }}
            onDragOver={event => {
                if (canAttach && event.dataTransfer.types.includes('Files')) {
                    event.preventDefault()
                    setDragging(true)
                }
            }}
            onDragLeave={event => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
            }}
            onDrop={event => {
                event.preventDefault()
                setDragging(false)
                void attach(event.dataTransfer.files)
            }}>
        {props.savePath && !proposal && <p>{ja ? '作成先　' : 'New file '} /{props.savePath}</p>}
        <AnalysisAccess ja={ja} admin={props.admin}>{ready => <>
            {proposal ? <>
                <p>{ja ? '生成案（未保存）' : 'Draft (unsaved)'} · {proposal.sheet.master.width} × {proposal.sheet.master.height} pt
                    · {proposal.additions} {ja ? '要素' : 'elements'}</p>
                <DesignPreview {...props} project={proposal.project} sheet={proposal.sheet} />
                {proposal.records && <details>
                    <summary>JSON · {proposal.records.length} {ja ? '件' : 'records'}</summary>
                    <pre style={{ maxHeight: '12rem', overflow: 'auto' }}>{JSON.stringify(proposal.records, null, 2)}</pre>
                </details>}
                <p>{target ? (ja ? '既存の要素を残し、同じ帳票を使う全ページの枠に追加します。一度の「元に戻す」で取り消せます。' :
                    'Adds to all frames sharing this report, keeping existing elements. Undo once to revert.') :
                    (ja ? '新規レイアウトとして開きます。JSONはレイアウト内に含まれ、データ項目から編集できます。' :
                        'Opens a new layout with embedded JSON. Edit it in the data fields.')}</p>
                {props.savePath && <label className={styles.field}>
                    {ja ? '保存先　/' : 'Save to /'}{props.savePath.slice(0, props.savePath.lastIndexOf('/') + 1)}
                    {name.field}
                </label>}
                <div className={styles.bar}>
                    <Button size="small" text label={ja ? '説明に戻る' : 'Back'} onClick={() => setProposal(undefined)} />
                    {props.savePath && <Button size="small" outlined label={ja ? '保存せずに開く' : 'Open without saving'}
                        onClick={() => props.accept(proposal)} />}
                    <Button size="small" loading={props.saving} label={props.savePath ? (ja ? '作成して保存' : 'Create and save') :
                            target ? (ja ? '帳票要素を追加' : 'Add elements') : (ja ? '新規レイアウトで開く' : 'Open as new layout')}
                        onClick={() => { if (!props.savePath || name.validate()) void props.accept(proposal, props.savePath ? name.value : undefined) }} />
                </div>
            </> : <>
                {target && <p style={{ overflowWrap: 'anywhere' }}>{ja ? '使用できる項目　' : 'Available fields '}
                    {target.fields.map(field => field.name).join(' · ')}</p>}
                <label className={styles.field}>{target ? (ja ? '配置の希望（任意）' : 'Layout preferences (optional)') :
                    (ja ? 'どのようなページを作りますか？' : 'Describe the page')}
                    <textarea ref={prompt} rows={4} value={description} maxLength={4000} disabled={pending}
                        placeholder={reference ? (ja ? 'この画像の配色と余白で、商品を2列に。価格は少し大きく。' :
                            'Use these colors and spacing, with two columns and larger prices.') : target ? (ja ? '商品名を上に、価格を大きく右下に配置' : 'Highlight the price below the name') :
                            (ja ? 'A4縦、2列3行の商品一覧。商品名、価格、短い説明を6件。' : 'A4, two columns, three rows. Six products with names, prices and descriptions.')}
                        onChange={e => setDescription(e.target.value)} />
                </label>
                <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={!canAttach}
                    onChange={event => {
                        if (event.target.files) void attach(event.target.files)
                        event.target.value = ''
                    }} />
                <div className={styles.reference} data-dragging={dragging} aria-busy={reading}>
                    {reference ? <>
                        <Image src={'data:image/png;base64,' + reference.png} width={reference.width} height={reference.height} alt={referenceLabel} />
                        <div>
                            <strong>{reference.name}</strong>
                            <small>{reference.width} × {reference.height} px</small>
                        </div>
                        <button className={panel.miniButton} disabled={!canAttach} onClick={() => picker.current!.click()}>
                            {ja ? '差し替え' : 'Replace'}
                        </button>
                        <button className={panel.miniButton} disabled={!canAttach} onClick={() => { setReference(undefined); prompt.current!.focus() }}>
                            {ja ? '削除' : 'Remove'}
                        </button>
                    </> : <>
                        <button type="button" className={panel.miniButton} onClick={() => picker.current!.click()} disabled={!canAttach}>
                            <i className="pi pi-image" aria-hidden /> {ja ? '参考画像を添付' : 'Attach reference'}
                        </button>
                        <div>
                            <span>{ja ? 'ここにドロップ、または貼り付け' : 'Drop or paste an image here'}</span>
                            <small>PNG / JPEG / WebP · {ja ? '1枚、20 MBまで' : 'One image, up to 20 MB'}</small>
                        </div>
                    </>}
                </div>
                <div className={styles.referenceHint} role="status">
                    {reading ? (ja ? '画像を読み込んでいます…' : 'Reading image…') :
                        reference ? (ja ? '配置や配色の参考にします。画像は原稿に保存されません。' :
                            'Used for layout and colors. The image is not stored in the document.') :
                            (ja ? '画像だけでも生成できます。' : 'A reference image can be used without a description.')}
                </div>
                {target && !valid && <p role="alert">{ja ? '項目名、項目数または配置済みの要素が生成条件に合いません。' :
                    'Check field names, field count and existing element bounds.'}</p>}
                <p className={styles.disclosure}>
                    {ja ? <>
                        {reference ? (description.trim() ? '説明と参考画像' : '参考画像') : '説明'}
                        {target && '、項目名・型・配置情報'}をOpenAIに送信します。
                        {target && 'JSONの値は送信しません。'}API利用料が発生します。
                    </> : <>
                        {reference ? 'The reference image and any description' : 'The description'}
                        {target && ', field names, types and geometry'} will be sent to OpenAI.
                        {target && ' Record values stay here.'} API charges apply.
                    </>}
                </p>
                <div className={styles.bar}>
                    <Button size="small" text label={pending ? (ja ? '生成を中断' : 'Stop generation') : (ja ? 'キャンセル' : 'Cancel')}
                        onClick={() => pending ? active.current!.abort() : onClose()} />
                    {ready && !props.fontRegistry.has(props.defaultFontId) && <small role="status">
                        {ja ? 'フォントを読み込んでいます…' : 'Loading fonts…'}
                    </small>}
                    <Button size="small" icon="pi pi-sparkles" loading={pending}
                        label={pending ? (ja ? '生成中' : 'Generating') : (ja ? 'AIで生成案を作る' : 'Generate draft')}
                        disabled={pending || reading || !ready || !valid || !props.fontRegistry.has(props.defaultFontId)} onClick={generate} />
                </div>
            </>}
        </>}</AnalysisAccess>
        </div>
    </Dialog>
}
