import { useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { validateExpressionSource, type LayoutFlow } from 'tsreport-core'
import { HelpContent } from './property_panel_help'
import { ruleExamples } from './rule_examples'
import styles from './layout_rules.module.css'

type Props = {
    scope: 'filter' | 'page' | 'record' | 'formula'
    flow: LayoutFlow
    samples: ReadonlyMap<string, unknown>
    label: string
    ja: boolean
    value: string
    change(value: string): void
}

export function ruleExpressionError(value: string, ja: boolean) {
    if (!value.trim()) return ja ? '式を入力してください。' : 'Enter an expression.'
    return validateExpressionSource(value)?.message
}

export default function RuleExpression({ scope, flow, samples, ja, label, value, change }: Props) {
    const ref = useRef<HTMLDivElement>(null)
    const input = useRef<HTMLInputElement>(null)
    const [open, setOpen] = useState(false)
    const [topic, setTopic] = useState<'examples' | 'reference' | 'fields'>('examples')
    useLayoutEffect(() => {
        if (open) ref.current!.scrollIntoView({ block: 'nearest' })
    }, [open])
    const id = useId()
    const formula = scope === 'formula'
    const t = (jp: string, en: string) => ja ? jp : en
    const title = formula ? t('計算式', 'Formula') : t('条件式', 'Condition')
    const examples = open ? ruleExamples(ja, scope, samples, flow) : []
    const error = value && ruleExpressionError(value, ja)
    const references = [
        { syntax: ja ? 'field.項目名' : 'field.name', description: t('各行のデータ', 'Current row') },
        { syntax: ja ? 'param.値の名前' : 'param.name', description: t('印刷時に指定する値', 'Values supplied at print time') },
        { syntax: '+  -  *  /', description: t('加算・減算・乗算・除算', 'Add, subtract, multiply, divide') },
        { syntax: '===  !==  >  >=  <  <=', description: t('等しい・異なる・大小の比較', 'Equality, inequality and comparison') },
        { syntax: '&&  ||  !', description: t('かつ・または・否定', 'And, or, not') },
        { syntax: 'round(x)  ceil(x)  floor(x)', description: t('四捨五入・切り上げ・切り捨て', 'Round, round up, round down') },
    ]
    if (scope === 'page' || scope === 'record') references.push(
        { syntax: 'page  side', description: t('ページ番号と左右（"left" / "right"）', 'Page number and side ("left" / "right")') },
        { syntax: 'position  remaining', description: t('掲載順（1から）と現在分を含む残り件数', 'Position from 1 and remaining count including this record') },
        { syntax: 'previous  next', description: t('直前・直後のデータ', 'Previous and next records') },
    )
    if (scope === 'record') references.push(
        { syntax: 'columns  rows  area', description: t('列数・行数・配置領域', 'Column count, row count, area') },
        { syntax: 'freeCells', description: t('空き枠数', 'Free cells') },
        { syntax: 'availableHeight', description: t('残りの高さ。式では常に pt（72 pt = 25.4 mm）', 'Remaining height. Expressions always use pt (72 pt = 1 inch).') },
    )
    const fields = open ? [...Array.from(samples, ([key, v]) => ['field.' + key, v] as const),
        ...Object.entries(flow.parameters ?? {}).map(([key, v]) => ['param.' + key, v] as const)].filter(([key]) => /^(field|param)\.[a-zA-Z_]\w*$/.test(key)) : []
    const active = (topic === 'examples' && !examples.length) || (topic === 'fields' && !fields.length) ? 'reference' : topic
    function insertField(event: MouseEvent<HTMLButtonElement>) {
        const key = event.currentTarget.value
        const el = input.current!
        const start = el.selectionStart!
        change(value.slice(0, start) + key + value.slice(el.selectionEnd!))
        el.focus()
        requestAnimationFrame(() => el.setSelectionRange(start + key.length, start + key.length))
    }
    return <div className={styles.expression} ref={ref} onKeyDown={e => {
        if (e.key === 'Escape' && open && !e.nativeEvent.isComposing) {
            e.stopPropagation()
            setOpen(false)
            input.current!.focus()
        }
    }}>
        <div className={styles.row}>
            <input ref={input} data-rule-expression required aria-label={label} value={value}
                aria-invalid={!!error}
                onChange={e => change(e.target.value)} />
            <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={title + t('のヘルプ', ' help')} onClick={() => setOpen(!open)} className={styles.icon}>
                <i aria-hidden className="pi pi-question-circle" />
            </button>
        </div>
        {error && <small role="alert">{error}</small>}
        {open && <div className={styles.expressionHelp} id={id}>
            <div className={styles.helpTopics} role="group" aria-label={t('ヘルプの内容', 'Help topics')}>
                {!!examples.length && <button type="button" aria-pressed={active === 'examples'} onClick={() => setTopic('examples')}>
                    {t('記入例', 'Examples')}
                </button>}
                <button type="button" aria-pressed={active === 'reference'} onClick={() => setTopic('reference')}>
                    {t('演算子・変数', 'Operators & values')}
                </button>
                {!!fields.length && <button type="button" aria-pressed={active === 'fields'} onClick={() => setTopic('fields')}>
                    {t('項目を挿入', 'Insert field')} ({fields.length})
                </button>}
            </div>
            <HelpContent entry={{
                label: title, references: active === 'reference' ? references : undefined,
                description: formula ? t('1件ごとに数値、文字列、真偽値などを計算します。', 'Calculate a value for each record.')
                    : t('式の結果が true のときに適用します。文字は " " で囲みます。', 'Applies when the result is true. Enclose text in double quotes.'),
            }}>
                <div className={styles.examples}>
                    {active === 'examples' && examples.map(ex => <button type="button" key={ex.value} onClick={() => { change(ex.value); input.current!.focus() }}>
                        <span>{ex.name} · {ex.result}</span><code>{ex.value}</code>
                        <small>{value ? t('置き換える', 'Replace') : t('この式を使う', 'Use formula')}</small>
                    </button>)}
                    {active === 'fields' && fields.map(([key, v]) => <button key={key} type="button" value={key} onClick={insertField}>
                        <code>{key}</code><span>{String(v).slice(0, 50)}</span>
                    </button>)}
                </div>
            </HelpContent>
        </div>}
    </div>
}
