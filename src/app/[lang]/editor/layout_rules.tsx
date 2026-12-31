'use client'

import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from 'primereact/button'
import { LayoutConflictError, revisionRecords, validatePageLayout, type CatalogRules, type CompositionPage, type LayoutCondition, type LayoutFlow,
    type LayoutFitImages, type LayoutPage, type LayoutPatternSection, type PageLayoutProject } from 'tsreport-core'
import { UnitUtils, type DisplayUnit } from '@/lib/common/utils/unit_utils'
import type { CompositionProject, PageAudit } from '@/lib/common/report/composition'
import { placementWidth, publicationCounts } from './composition_summary'
import { patternName } from './composition_pattern'
import { TooltipPortal } from './property_panel_help'
import DiscardDialog from './discard_dialog'
import RuleExpression, { ruleExpressionError } from './rule_expression'
import { parameterInput, parameterKind, type ParameterKind } from './print_values'
import { missingRuleReferences, readRulesJson } from './json_binding'
import panel from './property_panel.module.css'
import styles from './layout_rules.module.css'

const example = {
    filter: { field: 'visible', equals: true },
    sort: { field: 'price', descending: true },
    group: { field: 'category', height: 25 },
    variants: [{ when: { field: 'large', equals: true }, pattern: 'pattern2', placement: { columnSpan: 'all' } },
        { when: { field: 'large', equals: false }, pattern: 'pattern1' }],
    height: { field: 'description', text: { fontId: '', fontSize: 11, width: 120 }, padding: 6, minimum: 30 },
    required: ['code', 'name'], images: ['photo'],
    reference: { field: 'related', target: 'code', output: 'see' },
}
type Parent = PageLayoutProject<PageAudit>
type Props = {
    unit: DisplayUnit
    resolved: object
    fonts: string[]
    fontId: string
    parent: Parent
    section: LayoutPatternSection
    project: CompositionProject
    pages: LayoutPage[]
    selected?: Record<string, unknown>
    ja: boolean
    preview(project: CompositionProject, sheet: CompositionPage, total: number): ReactNode
    check(value: Parent): Promise<() => { project: CompositionProject; pages: LayoutPage[]; images: LayoutFitImages }>
    apply(value: Parent, page?: number, item?:number,images?:LayoutFitImages): void
    bind?(): void
    onDirtyChange(value: boolean): void
    cancel(): void
}
type FieldTest = Extract<LayoutCondition, { field: string }>
type Scalar = string | number | boolean | null
type Samples = Map<string, Scalar>
const operators = {
    eq: ['等しい', 'equals'], ne: ['異なる', 'does not equal'], gt: ['より大きい', '>'], ge: ['以上', '≥'],
    lt: ['より小さい', '<'], le: ['以下', '≤'], contains: ['含む', 'contains'], empty: ['空文字', 'empty string'],
    missing: ['未設定', 'missing'], between: ['範囲内', 'between'], in: ['いずれか', 'one of'],
}
function ValueInput({value,label,change,sample,required}: {value?:Scalar;label:string;change(value:Scalar):void;sample?: Scalar;required?:boolean}) {
    if (value === null) return <span>null</span>
    if (typeof value === 'boolean' || (value===undefined && typeof sample==='boolean')) return <select required aria-label={label} value={value===undefined?'':String(value)} onChange={event=>change(event.target.value==='true')}>
        <option value="" disabled></option><option>true</option><option>false</option>
    </select>
    const numeric = typeof value === 'number' || (value===undefined && typeof sample==='number')
    return <input aria-label={label} type={numeric?'number':'text'} required={required || numeric || value===undefined} step="any"
        value={value===undefined || Number.isNaN(value)?'':value} onChange={event=>change(numeric?event.target.valueAsNumber:event.target.value)} />
}
function revealRuleControl(target: HTMLElement, focus: boolean) {
    for (let group = target.closest('details'); group; group = group.parentElement!.closest('details')) group.open = true
    target.scrollIntoView({block:'center'})
    if (focus) target.focus({preventScroll:true})
}

function RuleGroup({ label, count, total = count, variables, children }: {
    label: string; count: number; total?: number; variables?: boolean; children: ReactNode
}) {
    const [open, setOpen] = useState(count > 0)
    return <details className={variables ? styles.variables : styles.category} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
        <summary><span>{label}</span>{total > 0 && <span className={styles.ruleCount}>
            {total === count ? count : count + ' / ' + total}
        </span>}</summary>
        {children}
    </details>
}

function Condition({ test, change, samples, ja, scope, flow, unit }: {
    unit: DisplayUnit
    flow: LayoutFlow
    scope?: 'page' | 'record'
    test: LayoutCondition; change(value: LayoutCondition): void; samples: Samples; ja: boolean
}) {
    const [writingExpression, setWritingExpression] = useState(false)
    const extra: LayoutCondition = { expression: '' }
    if ('all' in test || 'any' in test) {
        const list = 'all' in test ? test.all : test.any
        const combine = (values: LayoutCondition[]) => change(values.length === 1 ? values[0] : 'all' in test ? { all: values } : { any: values })
        return <div className={styles.group}>
            <select aria-label={ja ? '条件の組み合わせ' : 'Match conditions'} value={'all' in test ? 'all' : 'any'}
                onChange={e => change(e.target.value === 'all' ? { all: list } : { any: list })}>
                <option value="all">{ja ? 'すべて満たす' : 'All of'}</option><option value="any">{ja ? 'いずれかを満たす' : 'Any of'}</option>
            </select>
            {list.map((c, i) => <div className={styles.row} key={i}>
                <Condition unit={unit} flow={flow} scope={scope} test={c} ja={ja} samples={samples} change={v => combine(list.map((item, n) => n === i ? v : item))} />
                <Icon icon="times" label={ja ? '条件を削除' : 'Remove condition'} click={() => combine(list.filter((_, n) => n !== i))} />
            </div>)}
            <button type="button" onClick={() => combine([...list, extra])}>{ja ? '＋ 条件を追加' : '+ Add condition'}</button>
        </div>
    }
    if ('not' in test) return <div className={styles.group}>{ja ? '次を除く' : 'Except'}
        <Condition unit={unit} flow={flow} scope={scope} test={test.not} change={not => change({ not })} samples={samples} ja={ja} />
        <button type="button" onClick={() => change(test.not)}>{ja ? '除外を解除' : 'Remove negation'}</button>
    </div>
    const metrics:Record<string,string> = scope ? { remaining:ja?'残り件数':'Remaining records', page:ja?'ページ番号':'Page number', position:ja?'掲載順':'Record number' } : {}
    if (scope === 'record') Object.assign(metrics, {columns:ja?'列数':'Columns', rows:ja?'行数':'Rows', freeCells:ja?'空き枠数':'Free cells', availableHeight:(ja?'残り高さ':'Height left')+' ('+UnitUtils.getUnitLabel(unit)+')'})
    const reference = 'expression' in test && /^(\w+) (===|!==|<=|>=|<|>) (\d+(?:\.\d+)?|)$/.exec(test.expression)
    const metric = !writingExpression && reference && Object.hasOwn(metrics,reference[1]) ? reference : undefined
    const isHeight = metric?.[1] === 'availableHeight'
    const field = 'field' in test ? test.field : undefined
    const sample = field === undefined ? null : samples.get(field)
    function input(t: FieldTest) {
        if (t.op === 'missing' || t.op === 'empty') return
        const value = t.value
        const label = ja ? '比較値' : 'Value'
        const values = Array.isArray(value) ? value : [value!]
        return <div className={styles.values}>
            {values.map((v,i)=>{
                function setValue(next:Scalar) {
                    change({...t,value:(t.op==='in'||t.op==='between') ? values.map((x,j)=>i===j?next:x) : next})
                }
                const example = t.op==='contains' || sample===null ? '' : sample
                const kind = v===null ? 'null' : typeof (v===undefined ? example : v)
                return <div key={i} className={styles.row}>
                    <ValueInput sample={example} required={t.op==='between' || t.op==='contains'} label={values.length>1?label+' '+(i+1):label} value={v} change={setValue} />
                    {(t.op==='in'||t.op==='eq'||t.op==='ne'||sample===null)&&<select className={styles.valueType}
                        aria-label={(ja?'値の型':'Value type')+(values.length>1?' '+(i+1):'')} value={kind}
                        onChange={e=>setValue(e.target.value==='number'?NaN:e.target.value==='boolean'?true:e.target.value==='null'?null:'')}>
                        <option value="string">{ja?'文字':'Text'}</option><option value="number">{ja?'数値':'Number'}</option>
                        {(t.op==='in'||t.op==='eq'||t.op==='ne')&&<>
                            <option value="boolean">{ja?'真偽':'Boolean'}</option><option value="null">null</option>
                        </>}
                    </select>}
                    {t.op==='in'&&values.length>1&&<Icon icon="minus" label={ja?'値を削除':'Remove value'} click={()=>change({...t,value:values.filter((_,j)=>i!==j)})} />}
                </div>
            })}
            {t.op==='in'&&<button type="button" disabled={value===undefined} onClick={()=>change({...t,value:[...values,typeof sample==='number'?NaN:'']})}>{ja?'＋ 値':'+ Value'}</button>}
        </div>
    }
    return <div className={styles.condition}>
        <select aria-label={ja ? '条件の項目' : 'Condition field'} value={metric?.[1] ?? (field === undefined ? '' : '@' + field)}
            onChange={e => {
                const key = e.target.value
                setWritingExpression(!key)
                if (!key && 'expression' in test) return
                change(key.startsWith('@') ? {field:key.slice(1),op:'eq'} : {expression:key ? key+' === ' : ''})
            }}>
            {Object.entries(metrics).map(([key,label])=><option key={key} value={key}>{label}</option>)}
            <option value="">{ja ? '計算式' : 'Expression'}</option>
            {field !== undefined && !samples.has(field) && <option value={'@'+field}>{field} ⚠</option>}
            {Array.from(samples, ([key, v]) => <option key={key} value={'@'+key}>{key} · {v === null ? 'null' : typeof v}</option>)}
        </select>
        {metric ? <>
            <select aria-label={ja?'判定':'Operator'} value={metric[2]} onChange={e=>change({expression:metric[1]+' '+e.target.value+' '+metric[3]})}>
                {['===','!==','<=','>=','<','>'].map((op,i)=><option key={op} value={op}>{(ja ? ['等しい','異なる','以下','以上','未満','超える'] : ['=','≠','≤','≥','<','>'])[i]}</option>)}
            </select>
            <input aria-label={ja?'比較値':'Value'} type="number" min="0" required step={isHeight ? UnitUtils.getInputStep(unit) : 1}
                value={isHeight && metric[3] ? UnitUtils.ptToDisplayRounded(Number(metric[3]),unit) : metric[3]}
                onChange={e=>{
                    const value = isHeight && e.target.value ? UnitUtils.displayToPt(e.target.valueAsNumber,unit) : e.target.value
                    change({expression:metric[1]+' '+metric[2]+' '+value})
                }} />
        </> : 'expression' in test ? <RuleExpression scope={scope ?? 'filter'} label={ja ? '条件式' : 'Expression'}
            samples={samples} flow={flow} ja={ja} value={test.expression} change={expression => {
                setWritingExpression(true)
                change({expression})
            }} /> : <>
            <select aria-label={ja ? '判定' : 'Operator'} value={test.op} onChange={e => {
                const op = e.target.value as FieldTest['op']
                const v = Array.isArray(test.value) ? test.value[0] : test.value
                const blank = typeof sample==='number' ? NaN : ''
                const ordered = typeof v==='number'||typeof v==='string' ? v : blank
                const value = op==='between' ? [ordered,blank] : op==='in' ? (v===undefined ? undefined : [v]) :
                    op==='contains' ? (typeof v==='string'?v:undefined) : op==='eq'||op==='ne' ? v : ordered
                change(op==='empty'||op==='missing'?{field:test.field,op}:{field:test.field,op,value})
            }}>{(Object.keys(operators) as FieldTest['op'][]).map(op => <option value={op} key={op}>{operators[op][ja ? 0 : 1]}</option>)}</select>
            {input(test)}
        </>}
        <div className={styles.actions}>
            <button type="button" onClick={() => change({not:test})}>
                <i aria-hidden className="pi pi-ban" /> {ja ? '条件を反転' : 'Negate condition'}
            </button>
            <button type="button" onClick={() => change({all:[test,extra]})}>
                <i aria-hidden className="pi pi-plus" /> {ja ? '条件を追加' : 'Add condition'}
            </button>
        </div>
    </div>
}

function PriorityField({rows,field,order,ja,add}:{
    rows: {values:Record<string,unknown>}[]; field:string; order?:Scalar[]; ja:boolean; add(v:Scalar):void
}) {
    const values = useMemo(()=>{
        const set = new Set<Scalar>()
        for (const row of rows) {
            const v = row.values[field]
            if (typeof v==='boolean'||typeof v==='number'||(typeof v==='string'&&v!==''&&!v.startsWith('data:'))) set.add(v)
        }
        for (const v of order??[]) set.delete(v)
        return Array.from(set)
    },[rows,field,order])
    return <select value="" onChange={e=>add(values[Number(e.target.value)])}>
        <option value="" disabled>{ja?'＋ 値を選択':'+ Select value'}</option>
        {values.map((v,i)=><option key={i} value={i}>{String(v)}</option>)}
    </select>
}

function Icon({icon, label, click, disabled}: {icon:string; label:string; click():void; disabled?:boolean}) {
    return <button type="button" className={styles.icon} aria-label={label} title={label} onClick={click} disabled={disabled}>
        <i className={'pi pi-'+icon} aria-hidden />
    </button>
}

type NamedDraft = {
    parameter?: { name: string; type: ParameterKind | ''; values: Partial<Record<ParameterKind, Scalar>> }
    calculation?: { name: string; formula: string }
}

function NamedValues({ja,flow,update,samples,draft,setDraft}: {
    samples: Samples
    ja: boolean
    flow: LayoutFlow
    update(value: Partial<LayoutFlow>): void
    draft: NamedDraft
    setDraft(value: NamedDraft): void
}) {
    const [initial] = useState(flow)
    const t = (jp: string, en: string) => ja ? jp : en
    const params = flow.parameters ?? {}
    const types = flow.parameterTypes ?? {}
    const calc = flow.calculate ?? {}
    const existing = new Set([...Object.keys(params), ...Object.keys(types)])
    const { parameter, calculation } = draft
    const kinds = { number: t('数値','Number'), string: t('文字','Text'), boolean: t('真偽','Boolean') }
    function remove<T>(values: Record<string,T>, key: string) {
        const next = {...values}
        delete next[key]
        return Object.keys(next).length ? next : undefined
    }
    const characters = t('半角英数字と _ が使えます。先頭は英字か _ にします。','Use letters A–Z, digits and _. Start with a letter or _.')
    const parameterHint = useId()
    const calculationHint = useId()
    function nameError(name: string, formula: boolean) {
        if (!name) return
        if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name) || name in Object.prototype)
            return characters
        if (existing.has(name) || Object.hasOwn(calc,name) || (formula && samples.has(name)))
            return t('この名前はすでに使われています。','This name is already in use.')
    }
    const paramError = parameter && nameError(parameter.name,false)
    const calcError = calculation && nameError(calculation.name,true)
    const paramValue = parameter?.type ? parameter.values[parameter.type] : undefined
    function createParameter() {
        if (!parameter?.type || paramValue === undefined) return
        const { name, type } = parameter
        update({parameterTypes:{...types,[name]:{type,required:true}},parameters:{...params,[name]:paramValue}})
        setDraft({...draft,parameter:undefined})
    }
    return <>
        <RuleGroup variables label={t('印刷時に指定する値','Values supplied at print time')} count={existing.size}>
            <section>
                {Array.from(existing,key=>{
                    const spec = types[key]
                    const value = params[key]
                    const kind = parameterKind(flow, key)
                    const original = initial.parameters?.[key]
                    const originalType = initial.parameterTypes?.[key]
                    const changed = (original !== undefined || originalType) && (original !== value || originalType?.required !== spec?.required)
                    return <div className={styles.card} key={key}>
                        <div className={styles.row}>
                            <code>param.{key}</code>
                            <span>{kinds[kind]}</span>
                            {changed && <Icon icon="undo" label={t('変更を取り消す ','Undo changes to ')+key} click={()=>update({
                                parameters:original===undefined ? remove(params,key) : {...params,[key]:original},
                                parameterTypes:originalType ? {...types,[key]:originalType} : remove(types,key),
                            })} />}
                            <Icon icon="trash" label={t('削除 ','Remove ')+key} click={()=>update({parameters:remove(params,key),parameterTypes:remove(types,key)})} />
                        </div>
                        <div className={styles.row}>
                            <label>{t('印刷に使う値','Print value')}
                                {parameterInput(ja, key, kind, value, v=>update({parameters:{...params,[key]:v}}), !!spec?.required)}
                            </label>
                            {spec && <label className={styles.required}><input type="checkbox" checked={!!spec.required}
                                onChange={e=>update({parameterTypes:{...types,[key]:{...spec,required:e.target.checked}}})} /> {t('必須','Required')}</label>}
                        </div>
                        {spec&&!spec.required&&value!=null&&<button type="button" onClick={()=>update({parameters:remove(params,key)})}>{t('値を解除','Clear value')}</button>}
                    </div>
                })}
                {parameter ? <div className={styles.card}>
                    <div className={styles.nameRow}>
                        <label htmlFor={parameterHint+'-input'}>{t('値の名前','Parameter name')}</label>
                        {parameter.name && !paramError && <code>param.{parameter.name}</code>}
                    </div>
                    <input id={parameterHint+'-input'} autoFocus required aria-describedby={parameterHint} value={parameter.name} aria-invalid={!!paramError}
                        onChange={e=>setDraft({...draft,parameter:{...parameter,name:e.target.value}})} />
                    <small id={parameterHint} className={styles.nameHint} role={paramError ? 'alert' : undefined}>{paramError ?? characters}</small>
                    <label>{t('値の種類','Value type')}<select aria-label={t('値の種類','Value type')} required value={parameter.type}
                        onChange={e=>setDraft({...draft,parameter:{...parameter,type:e.target.value as ParameterKind}})}>
                        <option value="" disabled>{t('種類を選択','Choose a type')}</option>
                        {Object.entries(kinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}
                    </select></label>
                    {parameter.type && <label>{t('印刷に使う値','Print value')}
                        {parameterInput(ja, t('新しい値','New value'),parameter.type,paramValue,
                            v=>setDraft({...draft,parameter:{...parameter,values:{...parameter.values,[parameter.type]:v===''?undefined:v}}}))}
                    </label>}
                    <div className={styles.namedActions}>
                        <button type="button" onClick={()=>setDraft({...draft,parameter:undefined})}>{t('キャンセル','Cancel')}</button>
                        <button type="button" data-pending-add disabled={!parameter.name || !!paramError || paramValue===undefined || Number.isNaN(paramValue)}
                            onClick={createParameter}>{t('値を追加','Add value')}</button>
                    </div>
                </div> : <button type="button" className={panel.addButton}
                    onClick={()=>setDraft({...draft,parameter:{name:'',type:'',values:{}}})}>{t('＋ 値を追加','+ Add value')}</button>}
            </section>
        </RuleGroup>
        <RuleGroup variables label={t('データから計算する項目','Fields calculated from data')} count={Object.keys(calc).length}>
            <section>
                {Object.entries(calc).map(([key,value])=><div key={key} className={styles.card}>
                    <div className={styles.row}>
                        <code>field.{key}</code>
                        {initial.calculate?.[key] !== undefined && initial.calculate[key] !== value &&
                            <Icon icon="undo" label={t('変更を取り消す ','Undo changes to ')+key} click={()=>update({calculate:{...calc,[key]:initial.calculate![key]}})} />}
                        <Icon icon="trash" label={t('削除 ','Remove ')+key} click={()=>update({calculate:remove(calc,key)})}/>
                    </div>
                    <span>{t('計算式','Formula')}</span>
                    <RuleExpression scope="formula" label={'field.'+key} flow={flow} samples={samples} ja={ja}
                        value={value} change={expr=>update({calculate:{...calc,[key]:expr}})} />
                </div>)}
                {calculation ? <div className={styles.card}>
                    <div className={styles.nameRow}>
                        <label htmlFor={calculationHint+'-input'}>{t('計算結果の項目名','Calculated field name')}</label>
                        {calculation.name && !calcError && <code>field.{calculation.name}</code>}
                    </div>
                    <input id={calculationHint+'-input'} autoFocus required aria-describedby={calculationHint} value={calculation.name} aria-invalid={!!calcError}
                        onChange={e=>setDraft({...draft,calculation:{...calculation,name:e.target.value}})} />
                    <small id={calculationHint} className={styles.nameHint} role={calcError ? 'alert' : undefined}>{calcError ?? characters}</small>
                    <span>{t('計算式','Formula')}</span>
                    <RuleExpression scope="formula" label={t('新しい計算式','New formula')} flow={flow} samples={samples} ja={ja}
                        value={calculation.formula} change={formula=>setDraft({...draft,calculation:{...calculation,formula}})} />
                    <div className={styles.namedActions}>
                        <button type="button" onClick={()=>setDraft({...draft,calculation:undefined})}>{t('キャンセル','Cancel')}</button>
                        <button type="button" data-pending-add disabled={!calculation.name || !!calcError || !!ruleExpressionError(calculation.formula, ja)}
                            onClick={()=>{
                                update({calculate:{...calc,[calculation.name]:calculation.formula}})
                                setDraft({...draft,calculation:undefined})
                            }}>{t('計算項目を追加','Add calculated field')}</button>
                    </div>
                </div> : <button type="button" className={panel.addButton}
                    onClick={()=>setDraft({...draft,calculation:{name:'',formula:''}})}>{t('＋ 計算項目を追加','+ Add calculated field')}</button>}
            </section>
        </RuleGroup>
    </>
}

function RulesJson({ja,json,fontId,field,setJson,read}: {
    read(): CatalogRules | undefined
    ja:boolean; json:string; fontId:string; field?:string; setJson(text?:string):void
}) {
    const panelRef = useRef<HTMLDivElement>(null)
    const input = useRef<HTMLTextAreaElement>(null)
    const [anchor, setAnchor] = useState<DOMRect>()
    const id = useId()
    const label = ja ? '規則のJSON' : 'Rules JSON'
    function open() { setAnchor(input.current!.getBoundingClientRect()) }
    function insert(patch:object) {
        const rules = read()
        if (!rules) return
        setJson(JSON.stringify({...rules, ...patch},null,2))
        input.current!.focus()
    }
    return <div ref={panelRef} onKeyDown={e=>{ if (e.key==='Escape') { e.stopPropagation(); setAnchor(undefined) } }}>
        <div className={styles.row}>
            <strong>{label}</strong>
            <button className={styles.icon} type="button" aria-label={ja?'JSONのヘルプ':'JSON help'} aria-expanded={!!anchor} onClick={open}>
                <i aria-hidden className="pi pi-question-circle" />
            </button>
        </div>
        <textarea aria-label={label} ref={input} rows={24} value={json} onFocus={open} onClick={open} onChange={e=>setJson(e.target.value)} />
        <button type="button" onClick={()=>setJson(undefined)}>{ja?'JSONの変更を取り消す':'Discard JSON changes'}</button>
        {anchor && <TooltipPortal id={id} anchorRect={anchor} panelRef={panelRef} entry={{ label,
            description:ja?'挿入した記入例の項目名は、実データに合わせて変更してください。':'Use your actual field names in these examples.',
        }}>
            <div className={styles.examples}>
                <strong>{ja?'記入例を挿入':'Insert example'}</strong>
                {Object.entries(example).map(([name,value])=>{
                    const entry = name==='height' ? {...example.height,text:{...example.height.text,fontId}} : value
                    return <button type="button" key={name} onClick={()=>insert({[name]:entry})}>
                        <code>{name}</code><span>{JSON.stringify(entry)}</span>
                    </button>
                })}
                {['recto','verso','left','right'].map((side,i)=><button type="button" key={side} onClick={()=>insert({startSide:side})}>
                    {ja ? ['奇数ページから','偶数ページから','左から','右から'][i] : side}
                </button>)}
                <button type="button" onClick={()=>insert({index:field ?? 'code'})}>{ja?'索引専用（空の明細に設定）':'Index only (empty detail)'}</button>
            </div>
        </TooltipPortal>}
    </div>
}

// Compare the values shown by the controls. Keep calculation order, which determines evaluation order.
function ruleSnapshot(rules: CatalogRules) {
    const { flow, ...rest } = rules
    if (!flow) return JSON.stringify(rest)
    const values = {
        ...flow,
        match: flow.match === 'exclusive' ? undefined : flow.match,
        balance: flow.balance || undefined,
        multiple: flow.multiple === 1 ? undefined : flow.multiple,
        sort: flow.sort?.map(key => ({
            ...key, descending: key.descending || undefined, emptyLast: key.emptyLast === false ? false : undefined,
            order: key.order?.length ? key.order : undefined,
        })),
        pages: flow.pages?.map(rule => ({ ...rule, disabled: rule.disabled || undefined })),
        details: flow.details?.map(rule => ({
            ...rule, disabled: rule.disabled || undefined,
            placement: rule.placement && Object.keys(rule.placement).length ? rule.placement : undefined,
        })),
        insert: flow.insert && { ...flow.insert, includeLast: flow.insert.includeLast || undefined },
    }
    const entries = Object.entries(values).filter(([,value]) => value !== undefined && (!Array.isArray(value) || value.length))
    return JSON.stringify(entries.length ? { ...rest, flow: Object.fromEntries(entries) } : rest)
}

export default function LayoutRules({unit,fonts,resolved,fontId,parent,section,project,pages,selected,ja,preview,check,apply,bind,onDirtyChange,cancel}:Props) {
    const t = (jp:string,en:string) => ja ? jp : en
    const [initial] = useState<CatalogRules>(() => section.rules ?? {})
    const [rules, set] = useState(initial)
    const [discarding, setDiscarding] = useState(false)
    const original = useMemo(() => ruleSnapshot(initial), [initial])
    const [json, changeJson] = useState<string>()
    const [draft, setDraftState] = useState<NamedDraft>({})
    const creating = !!(draft.parameter || draft.calculation)
    const flow = rules.flow ?? {}
    const rows = useMemo(() => revisionRecords(parent.datasets,section.dataKey).filter(r=>!r.heading&&!r.vacant),[parent,section])
    const samples = useMemo(() => {
        const map:Samples = new Map()
        function add(values:Record<string,unknown>) {
            for (const [key,value] of Object.entries(values)) {
                if (map.has(key) && map.get(key) !== null) continue
                if (value === null || typeof value === 'number' || typeof value === 'boolean' ||
                    (typeof value === 'string' && !value.startsWith('data:'))) map.set(key,value)
            }
        }
        if (selected) add(selected)
        for (const row of rows) add(row.values)
        return map
    },[rows,selected])
    const [composing, setComposing] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [invalid, setInvalid] = useState(false)
    const [problem, setProblem] = useState('')
    function setDraft(value: NamedDraft) {
        setProblem('')
        setInvalid(false)
        setDraftState(value)
    }
    const revision = useRef(0)
    const [result, show] = useState({base:parent, parent, project, pages, rules,images:undefined as LayoutFitImages|undefined})
    const [position, move] = useState(0)
    const [focus, highlight] = useState<{rule:number; kind:'page'|'detail'}>()
    const index = project.data.sections.findIndex(s => s.sectionId === section.id)
    const computed = useMemo(() => {
        const details = new Map<number,number[]>()
        const patterns = new Map<number,number[]>()
        const output:CompositionPage[] = []
        function hit(map:Map<number,number[]>,rule:number) {
            const list = map.get(rule) ?? []
            list.push(output.length)
            map.set(rule,list)
        }
        for (const page of result.pages) {
            if (page.kind !== 'pattern') continue
            const sheet = page.sheet
            if (sheet.sectionIndex !== index && !sheet.items.some(i=>i.sectionIndex===index)) continue
            if (sheet.sectionIndex===index && sheet.decision!==undefined) hit(patterns,sheet.decision)
            for (const i of sheet.items) {
                if ((i.sectionIndex??sheet.sectionIndex)!==index || i.repeated || i.record.generated) continue
                for (const decision of i.record.decisions ?? []) hit(details,decision)
            }
            output.push(sheet)
        }
        return { output, details, patterns, counts: publicationCounts(result.project.data, output, index) }
    }, [result, index])
    const { shown, excluded, independent } = computed.counts
    const [showWidths, setShowWidths] = useState(true)
    const visiblePosition = Math.min(position, Math.max(0, computed.output.length - 1))
    if (position !== visiblePosition) move(visiblePosition)
    const sheet = computed.output[visiblePosition]
    const hasWidths = sheet && (sheet.items.some(item => item.columnSpan !== undefined && item.columnSpan > 1)
        || result.rules.flow?.details?.some(rule => !rule.disabled && rule.placement?.columnSpan !== undefined))
    const [conflict,setConflict]=useState<LayoutConflictError>()
    const form = useRef<HTMLFormElement>(null)
    const artwork = useMemo(() => sheet && preview(result.project,sheet,result.pages.length), [sheet,preview,result])
    const current = result.base === parent && result.rules === rules && json === undefined
    const frozen = !!parent.layout.snapshot
    function update(patch:Partial<LayoutFlow>) {
        setInvalid(false)
        setProblem('')
        setConflict(undefined)
        const next = {...flow,...patch}
        set({...rules,flow:Object.values(next).some(v=>v!==undefined && (!Array.isArray(v)||v.length)) ? next : undefined})
    }
    function setJson(text?: string) {
        setProblem('')
        setConflict(undefined)
        setInvalid(false)
        changeJson(text)
    }
    function readDraft() {
        if (json === undefined) return rules
        const result = readRulesJson(json, ja)
        if ('rules' in result) return result.rules
        setProblem(result.message)
        setInvalid(true)
        const input = form.current!.querySelector('textarea')!
        input.focus()
        if (result.offset !== undefined) input.setSelectionRange(result.offset, result.offset + 1)
    }
    function ruleError(error: unknown, next: CatalogRules, auto: boolean) {
        if (!(error instanceof Error)) throw error
        setInvalid(true)
        if (error instanceof LayoutConflictError) {
            setConflict(error)
            const card = form.current!.querySelector<HTMLElement>('[data-rule="'+error.kind+error.rules[0]+'"]')
            if (card && !auto) revealRuleControl(card, false)
        } else {
            const missing = next.flow && missingRuleReferences(next.flow,rows)
            setProblem(missing?.length ? t('見つからない項目　','Missing fields: ')+missing.join(', ')+' · '+error.message : error.message)
        }
    }
    async function inspect(action: 'preview' | 'form' | 'apply') {
        const auto = action === 'preview'
        const id = ++revision.current
        const el = form.current!
        const invalidInput = el.querySelector<HTMLInputElement>(':invalid:not(fieldset),[aria-invalid=true],[data-missing-action]')
            ?? el.querySelector<HTMLButtonElement>('[data-pending-add]')
        if (invalidInput) {
            setInvalid(true)
            if (!auto) {
                revealRuleControl(invalidInput, true)
                if (invalidInput.hasAttribute('data-missing-action')) setProblem(invalidInput.textContent!)
                else if (invalidInput.hasAttribute('data-pending-add')) setProblem(t('追加するかキャンセルしてください。','Finish adding the item or cancel it.'))
                else if (invalidInput.getAttribute('aria-invalid')==='true') setProblem(invalidInput.closest('section')!.querySelector('[role=alert]')!.textContent!)
                else if (invalidInput.validity.valueMissing) {
                    const name = invalidInput.getAttribute('aria-label') ?? invalidInput.labels?.[0]?.firstChild?.textContent
                    const select = invalidInput.tagName==='SELECT'
                    setProblem(name ? t(name+(select?'を選択してください。':'を入力してください。'),select?'Select '+name+'.':'Enter '+name+'.') : invalidInput.validationMessage)
                } else setProblem(invalidInput.validationMessage)
            }
            return
        }
        setProblem('')
        if (action === 'apply' && current) return apply(result.parent, sheet?.number, undefined, result.images)
        const next = readDraft()
        if (!next) return
        const value = Object.values(next).some(v=>v!==undefined) ? next : undefined
        const sections = parent.layout.sections.map(s=>s===section?{...s,rules:value}:s)
        const version = sections.some(s=>s.kind==='pattern' && s.rules?.flow) ? 3 : 2
        const candidate: Parent = {...parent,layout:{...parent.layout,version,sections}}
        // Check references before resolving user-selected fonts or measuring images.
        if (json !== undefined || next.flow?.fitReports?.length) {
            try {
                validatePageLayout(candidate)
            } catch (error) {
                ruleError(error, next, auto)
                return
            }
        }
        if (!auto) setSubmitting(true)
        try {
            // Resource failures go through the application error handler. Only synchronous rule evaluation is editable here.
            const calculate = await check(candidate)
            if (revision.current !== id) return
            let checked
            try {
                checked = calculate()
            } catch (error) {
                ruleError(error, next, auto)
                return
            }
            if (action === 'apply') {
                const output = checked.pages.filter(p => p.kind==='pattern' &&
                    (p.sheet.sectionIndex===index || p.sheet.items.some(i=>i.sectionIndex===index)))
                const chosen = output[Math.min(position, output.length-1)]
                apply(candidate, chosen?.kind==='pattern' ? chosen.sheet.number : undefined, undefined, checked.images)
                return
            }
            setConflict(undefined)
            setInvalid(false)
            if (action === 'form') {
                setJson(undefined)
                set(next)
            }
            show({...checked,base:parent,parent:candidate,rules:next})
            highlight(undefined)
        } finally {
            if (!auto) setSubmitting(false)
        }
    }
    const refresh = useEffectEvent(() => inspect('preview'))
    useEffect(() => {
        if (current || creating || composing || json !== undefined || frozen) return
        const id = revision.current
        const timer = setTimeout(() => { if (id === revision.current) void refresh() }, 320)
        return () => clearTimeout(timer)
    }, [parent, rules, current, creating, composing, json, frozen])
    useLayoutEffect(() => {
        const generation = revision
        return () => { generation.current++ }
    }, [parent, rules, creating, composing, json])
    const detailCount = flow.details?.length ?? 0
    const previousCount = useRef(detailCount)
    useLayoutEffect(() => {
        if (detailCount > previousCount.current) {
            form.current!.querySelector('[data-rule="detail'+(detailCount-1)+'"]')?.scrollIntoView({ block:'nearest' })
        }
        previousCount.current = detailCount
    }, [detailCount])
    const target=sheet && focus?.kind==='detail' ? sheet.items.findIndex(item=>
        (item.sectionIndex??sheet.sectionIndex)===index&&item.record.decisions?.includes(focus.rule)) : -1
    const first = samples.keys().next().value
    const reports = Object.entries(parent.layout.reports).filter(([id,r])=>!('path' in r)||Object.hasOwn(resolved,id))
    const choices = Object.entries(parent.layout.patterns)
    const bindings = [...new Map([section.patternId,...(flow.pages??[]).map(p=>p.pattern).filter(Boolean)].flatMap(id=>
        (parent.layout.patterns[id].areas??[]).map(a=>[a.id,a] as const))).values()]
    const stringFields = Array.from(samples).filter(([,v])=>typeof v==='string')
    const fit = flow.fitText
    const unitLabel = UnitUtils.getUnitLabel(unit)
    function measureInput(points: number | undefined, typeSize: boolean, positive: boolean, change: (value: number) => void) {
        const value = points ?? 0
        const step = typeSize ? 0.01 : UnitUtils.getInputStep(unit)
        return <input required type="number" min={positive ? step : 0} step={step}
            value={Number.isNaN(value) ? '' : typeSize ? value : UnitUtils.ptToDisplayRounded(value,unit)}
            onChange={e=>change(typeSize ? e.target.valueAsNumber : UnitUtils.displayToPt(e.target.valueAsNumber,unit))} />
    }
    const configured = useMemo(() => {
        if (draft.parameter?.name || draft.parameter?.type || draft.calculation?.name || draft.calculation?.formula) return true
        if (json !== undefined) {
            // Compare text without parsing an unfinished draft. Whitespace inside strings is significant.
            const compact = json.replace(/"(?:[^"\\]|\\.)*"|\s+/g, token => token.startsWith('"') ? token : '')
            if (compact === JSON.stringify(initial)) return false
            if (compact !== JSON.stringify(rules)) return true
        }
        return ruleSnapshot(rules) !== original
    }, [initial, original, rules, json, draft])
    useEffect(() => onDirtyChange(configured), [configured, onDirtyChange])
    useEffect(() => () => onDirtyChange(false), [onDirtyChange])
    const add = (label:string, fn:()=>void, disabled=false) => <button type="button" className={panel.addButton} onClick={fn} disabled={disabled}>＋ {label}</button>
    const reportList = reports.map(([id,r])=><option key={id} value={id}>{'path' in r ? r.path : r.name} · {id}</option>)
    const fieldChoice = <option value="" disabled>{t('項目を選択','Select a field')}</option>
    const reportChoice = <option value="" disabled>{t('帳票を選択','Select a report')}</option>
    const fields = Array.from(new Set([...samples.keys(),...Object.keys(flow.calculate??{})]),key=><option key={key} value={key}>{key}</option>)
    function tools<T>(list:T[],i:number,save:(list:T[])=>void) {
        function swap(j:number) {
            const copy = list.slice()
            copy[i] = list[j]
            copy[j] = list[i]
            save(copy)
        }
        return <div className={styles.tools}>
            <Icon icon="arrow-up" label={t('上へ','Move up')} disabled={!i} click={()=>swap(i-1)} />
            <Icon icon="arrow-down" label={t('下へ','Move down')} disabled={i===list.length-1} click={()=>swap(i+1)} />
            <Icon icon="copy" label={t('複製','Duplicate')} click={()=>save([...list.slice(0,i+1),list[i],...list.slice(i+1)])} />
            <Icon icon="trash" label={t('削除','Delete')} click={()=>save(list.filter((_,n)=>i!==n))} />
        </div>
    }
    function hits(kind:'page'|'detail', rule:number, indices?:number[]) {
        const active = focus?.kind===kind && focus.rule===rule
        const label = t('該当するページを順に表示','Show matching pages in sequence')
        return current && <button type="button" title={label} aria-pressed={active} disabled={!indices?.length} onClick={()=>{
            const next = active && indices!.find(n=>n>visiblePosition)
            move(typeof next==='number' ? next : indices![0])
            highlight({kind,rule})
        }}>{indices?.length ?? 0}{t('件',' matches')}</button>
    }
    const title = t('組版規則','Layout rules')
    return <div className={styles.editor}>
        <div className={styles.preview}>
            <div className={styles.navigator}>
                <Icon icon="chevron-left" label={t('前のページ','Previous sheet')} disabled={!visiblePosition} click={()=>move(visiblePosition-1)} />
                <span>{sheet ? 'P. '+sheet.number+' / '+result.pages.length : t('該当なし','No matches')}</span>
                <Icon icon="chevron-right" label={t('次のページ','Next sheet')} disabled={visiblePosition+1>=computed.output.length} click={()=>move(visiblePosition+1)} />
                <span>{current ? t('プレビュー','Preview') : t('変更前のプレビュー','Last preview')}</span>
                {hasWidths && <button type="button" aria-pressed={showWidths} onClick={() => setShowWidths(!showWidths)}>
                    <i aria-hidden="true" className="pi pi-arrows-h" /> {t('配置幅', 'Column spans')}
                </button>}
                {current && focus && <button type="button" onClick={()=>highlight(undefined)}>
                    {focus.kind==='page'?t('ページ','Page'):t('明細','Detail')} {focus.rule+1} ×
                </button>}
            </div>
            {current && target>=0 && sheet && !frozen && <div className={styles.navigator}>
                <button type="button" onClick={()=>apply(result.parent,sheet.number,target,result.images)}>{parent===result.parent?t('該当する明細の帳票を編集','Edit matched report'):t('適用して該当する明細の帳票を編集','Apply and edit matched report')}</button>
            </div>}
            <div className={styles.paper}>{sheet ? <div className={styles.canvas}>
                {artwork}
                {showWidths && hasWidths && sheet.items.map((item, i) => {
                    const width = placementWidth(result.project.data, sheet, item, ja)
                    return width && <span key={i} className={styles.widthGuide} style={{
                        left: item.x / sheet.master.width * 100 + '%', top: item.y / sheet.master.height * 100 + '%',
                        width: item.width / sheet.master.width * 100 + '%', height: item.height / sheet.master.height * 100 + '%',
                    }}><span>{width}</span></span>
                })}
                {current && focus && (focus.kind==='page' ?
                    sheet.decision===focus.rule && <span className={styles.hit} /> :
                    sheet.items.map((item,n)=>(item.sectionIndex??sheet.sectionIndex)===index && item.record.decisions?.includes(focus.rule) &&
                        <span key={n} className={styles.hit} style={{left:item.x/sheet.master.width*100+'%',top:item.y/sheet.master.height*100+'%',
                            width:item.width/sheet.master.width*100+'%',height:item.height/sheet.master.height*100+'%'}} />))}
            </div> : excluded > 0 ? t('絞り込み結果 0件', 'No matching records') :
                t('この定義に印字するデータがありません。','No printable records in this section.')}</div>
        </div>
        <form ref={form} className={styles.sidebar} onSubmit={event=>event.preventDefault()}
            onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
            onInput={() => setProblem('')}>
            <header><strong>{title}</strong><span>{patternName(section.patternId, ja)}</span>
                <button type="button" disabled={creating || submitting} onClick={()=>{ if(json!==undefined) void inspect('form')
                    else if(form.current!.reportValidity() && !form.current!.querySelector('[aria-invalid=true],[data-missing-action]')) setJson(JSON.stringify(rules,null,2))
                }}>{json===undefined?'JSON':t('フォーム','Form')}</button>
                <Icon icon="times" disabled={submitting} label={t('閉じる','Close')}
                    click={() => configured ? setDiscarding(true) : cancel()} />
            </header>
            <fieldset disabled={frozen||submitting}>
            {json!==undefined ? <RulesJson read={readDraft} ja={ja} json={json} fontId={fontId} field={first} setJson={setJson}/> : <>
            {!rows.length && !creating && !configured && bind && <div className={styles.empty}>
                <button type="button" onClick={bind}><i aria-hidden className="pi pi-database" />{t('JSONデータを紐付ける','Bind JSON data')}</button>
            </div>}
            <NamedValues draft={draft} setDraft={setDraft} samples={samples} ja={ja} flow={flow} update={update} />
            <RuleGroup label={t('絞り込み・並べ替え・分類','Filter, sort and group')} count={Number(!!flow.filter) + (flow.sort?.length ?? 0) + (flow.groups?.length ?? 0)}>
                <section>
                    {!first && <small>{t('データを紐付けると、項目名から選べます。','Bind data to select its fields.')}</small>}
                    {flow.filter ? <>
                        <Condition unit={unit} flow={flow} samples={samples} ja={ja} test={flow.filter} change={filter=>update({filter})} />
                        <button type="button" onClick={()=>update({filter:undefined})}>{t('絞り込みを解除','Remove filter')}</button>
                    </> : add(t('絞り込み','Filter'),()=>update({filter:{expression:''}}))}
                    {flow.sort?.map((key,i,list)=><div key={i} className={styles.group}>
                        <div className={styles.row}>
                        <select required aria-label={t('並べ替えの項目','Sort by')} value={key.field} onChange={e=>update({sort:list.map((k,n)=>i===n?{...k,field:e.target.value,order:undefined}:k)})}>{fieldChoice}{fields}</select>
                        <button type="button" onClick={()=>update({sort:list.map((k,n)=>i===n?{...k,descending:!k.descending}:k)})}>
                            {key.descending?t('降順','Descending'):t('昇順','Ascending')}</button>
                        {tools(list,i,sort=>update({sort}))}
                        </div>
                        <details><summary>{t('空欄と並び順の指定','Blanks and custom order')}</summary>
                            <label><input type="checkbox" checked={key.emptyLast!==false} onChange={e=>update({sort:list.map((k,n)=>i===n?{...k,emptyLast:e.target.checked}:k)})} />
                                {t('空欄を最後にする','Place blanks last')}</label>
                            {key.order?.map((v,j,order)=><div className={styles.row} key={j}>
                                <span>{j+1}</span><span>{String(v)}</span>
                                <Icon icon="arrow-up" label={t('優先する','Raise priority')} disabled={j===0} click={()=>{
                                    const copy = order.slice()
                                    copy.splice(j-1,0,...copy.splice(j,1))
                                    update({sort:list.map((k,n)=>i===n?{...k,order:copy}:k)})
                                }} />
                                <Icon icon="minus" label={t('順序を解除','Remove priority')} click={()=>update({sort:list.map((k,n)=>i===n?{...k,order:order.filter((_,m)=>m!==j)}:k)})} />
                            </div>)}
                            <label>{t('先に掲載する値を順番に選択','Choose values in priority order')}
                                <PriorityField rows={rows} field={key.field} order={key.order} ja={ja} add={v=>
                                    update({sort:list.map((k,n)=>i===n?{...k,order:[...key.order??[],v]}:k)})} />
                            </label>
                        </details>
                    </div>)}
                    {first && add(t('並べ替え','Sort'),()=>update({sort:[...flow.sort??[],{field:''}]}))}
                    {flow.groups?.map((key,i,list)=>{
                        const patch = (v:Partial<typeof key>)=>update({groups:list.map((k,n)=>i===n?{...k,...v}:k)})
                        return <div className={styles.card} key={i}>
                            <div className={styles.row}><b>{t('分類','Group')} {i+1}</b>{tools(list,i,groups=>update({groups}))}</div>
                            <select required aria-label={t('分類項目','Group by')} value={key.field} onChange={e=>patch({field:e.target.value})}>{fieldChoice}{fields}</select>
                            <label>{t('見出し帳票','Header')}<select required value={key.header} onChange={e=>patch({header:e.target.value})}>{reportChoice}{reportList}</select></label>
                            <label>{t('末尾帳票','Footer')}<select value={key.footer??''} onChange={e=>patch({footer:e.target.value||undefined})}><option value="">{t('なし','None')}</option>{reportList}</select></label>
                            <label>{t('見出しと同じページに置く件数','Records to keep with heading')}
                                <input type="number" min="1" required value={Number.isNaN(key.keep)?'':key.keep??1} onChange={e=>patch({keep:e.target.valueAsNumber})} /></label>
                            <label>{t('分類が変わったら','At group start')}<select value={key.breakBefore??''} onChange={e=>patch({breakBefore:e.target.value as typeof key.breakBefore || undefined})}>
                                {['','track','page','left','right','recto','verso'].map((s,n)=><option key={s} value={s}>{(ja?['続ける','改段','改ページ','左ページ','右ページ','奇数ページ','偶数ページ']:['Continue','New track','New page','Left','Right','Odd','Even'])[n]}</option>)}
                            </select></label>
                        </div>
                    })}
                    {first && reports.length>0 && add(t('分類と見出し','Group and heading'),()=>update({groups:[...flow.groups??[],{field:'',header:''}]}))}
                </section>
            </RuleGroup>
            <RuleGroup label={t('ページのパターンを切り替える','Switch page patterns')} count={flow.pages?.filter(r=>!r.disabled).length ?? 0} total={flow.pages?.length}>
                <section>
                    {flow.pages?.map((rule,i,list)=>{
                        const patch = (v:Partial<typeof rule>)=>update({pages:list.map((item,n)=>i===n?{...item,...v}:item)})
                        return <div key={i} role="group" aria-label={t('ページの規則 ','Page rule ')+(i+1)} tabIndex={-1}
                            data-rule={'page'+i} data-conflict={conflict?.kind==='page'&&conflict.rules.includes(i)} className={styles.card}>
                            <div className={styles.row}>
                                <label><input type="checkbox" checked={!rule.disabled} onChange={e=>patch({disabled:!e.target.checked})} /> {t('規則','Rule')} {i+1}</label>
                                {hits('page',i,computed.patterns.get(i))}
                                {tools(list,i,pages=>update({pages}))}
                            </div>
                            <Condition unit={unit} flow={flow} scope="page" test={rule.when} samples={samples} ja={ja} change={when=>patch({when})} />
                            <label>{t('ページのパターン','Page pattern')}
                                <select required value={rule.pattern} onChange={e=>patch({pattern:e.target.value})}>
                                    <option value="" disabled>{t('パターンを選択','Select a pattern')}</option>
                                    {choices.map(([key,p])=><option key={key} value={key}>{patternName(key,ja)} · {p.areas ? p.areas.map(a=>a.columns+'×'+a.rows).join(' / ') : p.master.columns+'×'+p.master.rows}</option>)}
                                </select>
                            </label>
                        </div>
                    })}
                    {add(t('規則を追加','Add rule'), () => update({pages:[...flow.pages ?? [], {when:{expression:''},pattern:''}]}))}
                </section>
            </RuleGroup>
            <RuleGroup label={t('1件ごとの幅・改ページ・帳票','Item width, page breaks and reports')} count={flow.details?.filter(r=>!r.disabled).length ?? 0} total={flow.details?.length}>
                <section>
                    {flow.details?.map((rule,i,list)=>{
                        const patch = (v:Partial<typeof rule>)=>update({details:list.map((item,n)=>i===n?{...item,...v}:item)})
                        const placement = rule.placement
                        const missingAction = !rule.report && !Object.keys(placement ?? {}).length
                        return <div key={i} role="group" aria-label={t('明細の規則 ','Detail rule ')+(i+1)} tabIndex={-1}
                            data-rule={'detail'+i} data-conflict={conflict?.kind==='detail'&&conflict.rules.includes(i)} className={styles.card}>
                            <div className={styles.row}>
                                <label><input type="checkbox" checked={!rule.disabled} onChange={e=>patch({disabled:!e.target.checked})} /> {t('規則','Rule')} {i+1}</label>
                                {hits('detail',i,computed.details.get(i))}
                                {tools(list,i,details=>update({details}))}
                            </div>
                            <strong className={styles.caption}>{t('条件','When')}</strong>
                            <Condition unit={unit} flow={flow} scope="record" test={rule.when} samples={samples} ja={ja} change={when=>patch({when})} />
                            <strong className={styles.caption}>{t('この条件に合うとき','Then')}</strong>
                            {missingAction && <small data-missing-action tabIndex={-1}>{t('帳票・幅・改ページのいずれかを選択','Choose a report, width or page break')}</small>}
                            {bindings.length>0 && <label>{t('適用する枠','Area')}<select value={rule.area??''} onChange={e=>patch({area:e.target.value||undefined})}>
                                <option value="">{t('一覧の全枠','All list areas')}</option>
                                {bindings.filter(a=>a.source.type==='main'||a.source.type==='continue').map(a=><option key={a.id}>{a.id}</option>)}
                            </select></label>}
                            <label>{t('明細帳票','Detail report')}<select value={rule.report??''} onChange={e=>patch({report:e.target.value||undefined})}>
                                <option value="">{t('枠の帳票を使う','Use area report')}</option>{reportList}</select></label>
                            <div className={styles.row}>
                                <label>{t('幅','Span')}<select value={placement?.columnSpan??''} onChange={e=>{
                                    const rest={...placement}
                                    delete rest.columnSpan
                                    patch({placement:e.target.value ? {...rest,columnSpan:e.target.value==='all'?'all':Number(e.target.value)}:rest})
                                }}>
                                    <option value="">{t('変更なし','Unchanged')}</option><option value="all">{t('全幅（全列）','Full width (all columns)')}</option>
                                    {Array.from({length:Math.max(...choices.flatMap(([,p])=>[p.master.columns,...(p.areas??[]).map(a=>a.columns)]))},(_,n)=>
                                        <option key={n} value={n+1}>{n+1}{t('列固定',' col fixed')}</option>)}
                                </select></label>
                                <label>{t('この項目の前で','Break before')}<select value={placement?.breakBefore??''} onChange={e=>{
                                    const rest={...placement}
                                    delete rest.breakBefore
                                    patch({placement:e.target.value?{...rest,breakBefore:e.target.value as NonNullable<typeof placement>['breakBefore']}:rest})
                                }}>
                                    <option value="">{t('変更なし','Unchanged')}</option>
                                    <option value="track">{t('改段','New track')}</option><option value="page">{t('改ページ','Page')}</option>
                                    <option value="recto">{t('奇数ページ','Odd page')}</option><option value="verso">{t('偶数ページ','Even page')}</option>
                                    <option value="left">{t('左ページ','Left page')}</option><option value="right">{t('右ページ','Right page')}</option>
                                </select></label>
                            </div>
                        </div>
                    })}
                    {add(t('規則を追加','Add rule'), () => update({details:[...flow.details ?? [], {when:{expression:''}}]}))}
                    {((flow.pages?.length ?? 0)>1 || (flow.details?.length ?? 0)>1 || flow.match) && <label>{t('複数の規則が一致したら','When rules change the same setting')}
                        <select value={flow.match??'exclusive'} onChange={e=>update({match:e.target.value as LayoutFlow['match']})}>
                            <option value="exclusive">{t('競合を知らせる','Report a conflict')}</option>
                            <option value="first">{t('上から最初の一致を使う','Use the first match')}</option>
                        </select></label>}
                </section>
            </RuleGroup>
            <RuleGroup label={t('内容に合わせて高さを変える','Fit height to content')} count={Number(!!fit) + (flow.fitReports?.length ?? 0)}>
                <section>
                    <label><input type="checkbox" checked={!!fit} disabled={!fit && (!stringFields.length || !!rules.height || !!flow.fitReports?.length)}
                        onChange={e=>update({fitText:e.target.checked?{field:'',fontId,fontSize:11}:undefined})} />
                        {t('枠の幅で文章を折り返して高さを決める','Fit height to wrapped text')}</label>
                    {fit && <>
                        <label>{t('文章の項目','Text field')}<select required value={fit.field} onChange={e=>update({fitText:{...fit,field:e.target.value}})}>
                            {fieldChoice}{stringFields.map(([key])=><option key={key}>{key}</option>)}</select></label>
                        <label>{t('計測フォント','Measurement font')}<select value={fit.fontId} onChange={e=>update({fitText:{...fit,fontId:e.target.value}})}>
                            {fonts.map(id=><option key={id}>{id}</option>)}</select></label>
                        {(['fontSize','inset','padding','minimum'] as const).map((k,n)=><label className={styles.row} key={k}>
                            {(ja?['文字サイズ','左右の余白合計','上下の余白合計','最小の高さ']:['Font size','Total horizontal inset','Total vertical padding','Minimum height'])[n]} ({k==='fontSize'?'pt':unitLabel})
                            {measureInput(fit[k], k==='fontSize', n===0, value=>update({fitText:{...fit,[k]:value}}))}
                        </label>)}
                    </>}
                    {flow.fitReports?.map((config,i,list)=>{
                        const change=(patch:Partial<typeof config>)=>update({fitReports:list.map((v,j)=>i===j?{...v,...patch}:v)})
                        return <div key={i} className={styles.card}>
                            <div className={styles.row}>
                                <b>{t('帳票全体を計測','Measure entire report')}</b>
                                <Icon icon="trash" label={t('計測を解除','Remove measurement')} click={()=>update({fitReports:list.filter((_,j)=>i!==j)})}/>
                            </div>
                            <label>{t('対象の帳票','Report to measure')}<select required value={config.report} onChange={e=>change({report:e.target.value})}>{reportChoice}{reports.map(([id,r])=><option key={id} value={id} disabled={list.some((other,n)=>n!==i&&other.report===id)}>{'path' in r?r.path:r.name} · {id}</option>)}</select></label>
                            <p>{t('写真と文章を含む明細の実寸を使います。追い込みの許容量は字間、行間、文字サイズの順に適用します。','Measure the complete detail, including images. Reduce letter spacing, then leading, then font size within the limits below.')}</p>
                            {(['maximum','minimum','letter','line','size'] as const).map((key,n)=><label key={key}>
                                {(ja?['最大の高さ','最小の高さ','字間を詰める上限','行間を詰める上限','文字サイズを縮める上限']:['Maximum height','Minimum height','Letter spacing reduction','Line height reduction','Font size reduction'])[n]} ({key==='size'?'pt':unitLabel})
                                {measureInput(config[key], key==='size', n===0, value=>change({[key]:value}))}
                            </label>)}
                        </div>
                    })}
                    {!fit&&add(t('画像と文章を含む帳票の高さを計測','Fit a report with images and text'),()=>{
                        const grid=parent.layout.patterns[section.patternId].master
                        update({fitReports:[...flow.fitReports??[],{report:'',maximum:grid.height}]})
                    },!!rules.height||reports.length<=(flow.fitReports?.length??0))}
                </section>
            </RuleGroup>
            <RuleGroup label={t('途中に差し込む・最終ページを整える','Inserts and last page')} count={Number(!!flow.insert) + Number(!!flow.fill) + Number(!!flow.balance) + Number((flow.multiple ?? 1) !== 1)}>
                <section>
                    {flow.insert ? <>
                        <label>{t('挿入する帳票','Insert report')}<select required value={flow.insert.report} onChange={e=>update({insert:{...flow.insert!,report:e.target.value}})}>{reportChoice}{reportList}</select></label>
                        <label>{t('何件ごとに挿入するか','Every N records')}<input type="number" required min="1" value={Number.isNaN(flow.insert.every) ? '' : flow.insert.every} onChange={e=>update({insert:{...flow.insert!,every:e.target.valueAsNumber}})} /></label>
                        <label><input type="checkbox" checked={!!flow.insert.includeLast} onChange={e=>update({insert:{...flow.insert!,includeLast:e.target.checked}})} /> {t('末尾も対象にする','Include last record')}</label>
                        <button type="button" onClick={()=>update({insert:undefined})}>{t('挿入を解除','Remove insert')}</button>
                    </> : add(t('一定件数ごとに帳票を挿入','Insert a report at intervals'),()=>update({insert:{every:NaN,report:''}}),!reports.length)}
                    <label>{t('最終ページの空き枠に配置','Fill empty cells on the last page')}
                        <select value={flow.fill??''} onChange={e=>update({fill:e.target.value||undefined})}>
                            <option value="">{t('空けておく','Leave blank')}</option>{reportList}
                        </select>
                    </label>
                    <label><input type="checkbox" checked={!!flow.balance} onChange={e=>update({balance:e.target.checked||undefined})} />
                        {t('縦並びの最終ページで各列の件数を揃える','Balance the last page of a vertical list')}</label>
                    <label>{t('ページ数の単位','Page multiple')}<select value={flow.multiple??1} onChange={e=>update({multiple:e.target.value==='1'?undefined:Number(e.target.value)})}>
                        {[...new Set([1,4,8,16,flow.multiple??1])].map(n=><option value={n} key={n}>{n===1?t('指定なし','None'):n}</option>)}
                    </select></label>
                </section>
            </RuleGroup>
            <RuleGroup label={t('小計・総計・ページごとの項目','Totals and page fields')} count={(flow.sum?.length ?? 0) + (flow.pageFields?.length ?? 0) + Number(!!flow.total)}>
                <section>
                    {(['sum','pageFields'] as const).map(k=><div className={styles.group} key={k}>
                        <label>{k==='sum'?t('小計・繰越を計算する項目','Subtotal and carry forward'):t('ページ先頭・末尾の項目','First and last values')}
                            <select value="" onChange={e=>update({[k]:[...flow[k]??[],e.target.value]})}>
                                <option value="" disabled>{t('＋ 項目を選択','+ Select field')}</option>
                                {Array.from(samples,([name,v])=>(k!=='sum'||typeof v==='number')&&!flow[k]?.includes(name)&&<option key={name} value={name}>{name}</option>)}
                            </select>
                        </label>
                        {flow[k]?.map((name,i,list)=><div key={name} className={styles.row}>
                            <code>{k==='sum'?'folio.sum.':'folio.first.'}{name}</code>
                            <Icon icon="times" label={t('解除','Remove')+' '+name} click={()=>update({[k]:list.length===1?undefined:list.filter((_,n)=>i!==n)})} />
                        </div>)}
                    </div>)}
                    <label>{t('総計の帳票','Grand total report')}<select value={flow.total??''} onChange={e=>update({total:e.target.value||undefined})}>
                        <option value="">{t('なし','None')}</option>{reportList}
                    </select></label>
                </section>
            </RuleGroup>
            </>}
            </fieldset>
            {conflict&&<div role="alert" className={styles.problem}>
                {t('同じ設定が競合しています。','Conflicting settings.')}
                {json !== undefined ? (conflict.kind==='detail'?t('明細の規則 ','Detail rules '):t('ページの規則 ','Page rules ')) + conflict.rules.map(i => i + 1).join(ja ? '、' : ', ') :
                    conflict.rules.map(i=><button type="button" key={i} onClick={()=>{
                        const card = form.current!.querySelector<HTMLElement>('[data-rule="'+conflict.kind+i+'"]')!
                        revealRuleControl(card, true)
                    }}>
                        {conflict.kind==='detail'?t('明細','Detail'):t('ページ','Page')} {i+1}
                    </button>)}
            </div>}
            <footer>
                <span role={problem ? "alert" : undefined} aria-live="polite" className={problem ? styles.reason : undefined}>{problem || (frozen ? t('固定版・読み取り専用','Frozen · Read only') : json!==undefined ? t('規則のJSON','Rules JSON') : creating || invalid || composing ? t('入力中','Editing') :
                    current ? t('掲載 '+shown+'件 / 除外 '+excluded+'件',shown+' shown · '+excluded+' excluded') +
                        (independent ? t('（独立領域 '+independent+'件を掲載）', ' (including '+independent+' independent)') : '') :
                    t('プレビューを更新中…','Updating preview…'))}</span>
                <Button type="button" size="small" label={frozen ? t('閉じる','Close') : t('適用','Apply')} onClick={()=>configured ? inspect('apply') : cancel()} loading={submitting}
                    disabled={composing || submitting} />
            </footer>
        </form>
        <DiscardDialog visible={discarding} message={t('組版規則の変更を破棄して閉じますか？','Discard the changes to the layout rules and close?')}
            action={t('破棄して閉じる','Discard and close')} onCancel={() => setDiscarding(false)} onDiscard={cancel} />
    </div>
}
