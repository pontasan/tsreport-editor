import styles from './preview_modal.module.css'

type Props = {
    index: number
    count: number
    label: string
    ja: boolean
    section?: boolean
    disabled?: boolean
    go(index: number): void
}

export default function PageNavigation({ index, count, ja, label, section, disabled, go }: Props) {
    const previous = section ? (ja ? '前の構成' : 'Previous section') : (ja ? '前のページ' : 'Previous page')
    const next = section ? (ja ? '次の構成' : 'Next section') : (ja ? '次のページ' : 'Next page')
    return <div className={styles.footer}>
        {section && <span>{label}</span>}
        <div className={styles.pager} role="group" aria-label={label}>
            <button type="button" aria-label={previous} disabled={disabled || !index} onClick={() => go(index - 1)}>
                <i aria-hidden className="pi pi-chevron-left" />
            </button>
            <input key={index} type="number" min={1} max={count} aria-label={label} defaultValue={index + 1} disabled={disabled}
                onFocus={e => e.currentTarget.select()}
                onKeyDown={e => {
                    if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.value = String(index + 1) }
                    if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur() }
                }}
                onBlur={e => {
                    const input = e.currentTarget
                    if (input.value && input.validity.valid && input.valueAsNumber !== index + 1) go(input.valueAsNumber - 1)
                    input.value = String(index + 1)
                }} />
            <span>/ {count}</span>
            <button type="button" aria-label={next} disabled={disabled || index + 1 === count} onClick={() => go(index + 1)}>
                <i aria-hidden className="pi pi-chevron-right" />
            </button>
        </div>
    </div>
}
