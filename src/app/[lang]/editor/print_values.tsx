import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from 'primereact/button'
import type { LayoutFlow, PageLayoutProject } from 'tsreport-core'
import type { PageAudit } from '@/lib/common/report/composition'
import { patternName } from './composition_pattern'
import styles from './layout_rules.module.css'
import previewStyles from './preview_modal.module.css'

type Parent = PageLayoutProject<PageAudit>
type Scalar = string | number | boolean | null
export type ParameterKind = 'number' | 'string' | 'boolean'

export function parameterKind(flow: LayoutFlow, name: string): ParameterKind {
    const value = flow.parameters?.[name]
    return flow.parameterTypes?.[name]?.type ?? (typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string')
}

export function parameterInput(ja: boolean, label: string, type: ParameterKind, value: Scalar | undefined, change: (value: Scalar) => void, required = true) {
    const t = (jp: string, en: string) => ja ? jp : en
    if (type==='boolean') return <select required={required} aria-label={label} value={value==null ? '' : String(value)} onChange={e=>change(e.target.value==='true')}>
        <option value="" disabled>{t('値を選択','Choose a value')}</option>
        <option value="true">{t('はい (true)','Yes (true)')}</option><option value="false">{t('いいえ (false)','No (false)')}</option>
    </select>
    return <input type={type==='number'?'number':'text'} step="any" required={type==='number' ? required || value!=null : required && value===undefined}
        aria-label={label} value={value==null || Number.isNaN(value) ? '' : String(value)}
        onChange={e=>change(type==='number' ? e.target.valueAsNumber : e.target.value)} />
}

export function changePrintValue<Audit>(document: PageLayoutProject<Audit>, index: number, name: string, value: Scalar | undefined) {
    const sections = document.layout.sections.slice()
    const section = sections[index]
    if (section.kind !== 'pattern') throw new Error('Expected a layout pattern')
    const flow = section.rules!.flow!
    const parameters = { ...flow.parameters }
    if (value === undefined) delete parameters[name]
    else parameters[name] = value
    sections[index] = { ...section, rules: { ...section.rules, flow: { ...flow, parameters } } }
    return { ...document, layout: { ...document.layout, sections } }
}

type ValueProps = {
    ja: boolean
    source: Parent
    apply(next: Parent): Promise<string | undefined>
}

export function usePrintValues(ja: boolean, source: Parent | undefined, apply: ValueProps['apply']) {
    const [open, setOpen] = useState(false)
    const trigger = useRef<HTMLButtonElement>(null)
    if (!source && open) setOpen(false)
    if (!source || !source.layout.sections.some(s => s.kind === 'pattern' && s.rules?.flow &&
        (Object.keys(s.rules.flow.parameters ?? {}).length || Object.keys(s.rules.flow.parameterTypes ?? {}).length))) return
    const title = ja ? '印刷時の値' : 'Print values'
    function close() {
        setOpen(false)
        trigger.current!.focus()
    }
    return {
        button: <button ref={trigger} className={previewStyles.headerButton} type="button" aria-expanded={open}
            onClick={() => setOpen(!open)}><i aria-hidden className="pi pi-sliders-h" /> {title}</button>,
        panel: open && <ValuePanel ja={ja} source={source} apply={apply} title={title} close={close} />,
    }
}

function ValuePanel({ja, source, apply, title, close}: ValueProps & { title: string; close(): void }) {
    const form = useRef<HTMLFormElement>(null)
    const [changes, edit] = useState<Parent>()
    const draft = changes ?? source
    const [busy, wait] = useState(false)
    const [error, setError] = useState('')
    const t = (jp: string, en: string) => ja ? jp : en
    useLayoutEffect(() => {
        if (changes) return
        const first = form.current!.querySelector<HTMLInputElement | HTMLSelectElement>('input,select')!
        first.focus()
        if (first instanceof HTMLInputElement) first.select()
    }, [changes])
    const groups = source.layout.sections.flatMap((section,index) => {
        if (section.kind !== 'pattern' || !section.rules?.flow) return []
        const flow = section.rules.flow
        const names = [...new Set([...Object.keys(flow.parameters ?? {}), ...Object.keys(flow.parameterTypes ?? {})])]
        return names.length ? [{ section, index, flow, names }] : []
    })
    function update(index: number, name: string, value: Scalar | undefined) {
        setError('')
        edit(changePrintValue(draft,index,name,value))
    }
    async function submit() {
        if (!changes) return
        wait(true)
        try {
            const message = await apply(changes)
            if (message) setError(message)
            else edit(undefined)
        } finally {
            wait(false)
        }
    }
    return <form ref={form} aria-label={title} className={styles.printValues}
        onSubmit={event => { event.preventDefault(); void submit() }}
        onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape' && !busy) { event.stopPropagation(); close() }
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'p') { event.preventDefault(); event.stopPropagation() }
        }}>
        {groups.map(({section,index,names,flow}) => {
            const edited = draft.layout.sections[index]
            if (edited.kind !== 'pattern') throw new Error('Expected a layout pattern')
            const parameters = edited.rules!.flow!.parameters
            return <fieldset key={section.id} disabled={busy}>
                {groups.length > 1 && <legend>{index+1} · {patternName(section.patternId,ja)}</legend>}
                {names.map(name => {
                    const spec = flow.parameterTypes?.[name]
                    const kind = parameterKind(flow,name)
                    const value = parameters?.[name]
                    return <div className={styles.row} key={name}>
                        <label>{name}
                            {parameterInput(ja, name, kind, value, v => update(index,name,v), !!spec?.required)}
                        </label>
                        {spec && !spec.required && value != null && <Button type="button" text size="small" label={t('解除','Clear')}
                            onClick={() => update(index,name,undefined)} />}
                    </div>
                })}
            </fieldset>
        })}
        <div className={styles.namedActions}>
            {changes && <Button type="submit" size="small" label={t('適用','Apply')} loading={busy} />}
            <Button type="button" text size="small" label={changes ? t('キャンセル','Cancel') : t('閉じる','Close')} disabled={busy} onClick={close} />
        </div>
        {error && <small role="alert">{error}</small>}
        <small>{t('ファイルに残すにはレイアウトを保存してください。','Save the layout to keep the values in the file.')}</small>
    </form>
}
