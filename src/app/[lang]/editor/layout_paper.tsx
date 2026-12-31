import { useEffect, useRef, type ReactNode } from 'react'
import type { Guide } from './layout_underlay'
import styles from './composition_dialog.module.css'

type Props = {
    paper: { width: number; height: number }
    scale: number
    mode?: 'sheet' | 'document' | 'embedded'
    underlay?: Guide
    children: ReactNode
}

export default function LayoutPaper({ paper, scale, mode = 'sheet', underlay, children }: Props) {
    const height = paper.height * scale
    return <div className={styles.sheet + ' ' + (mode === 'sheet' ? '' : styles[mode])}
        style={{ width: paper.width * scale, ...(mode === 'sheet' ? { height } : { minHeight: height }) }}>
        {underlay && <div className={styles.paperImage} style={{ height }}>
            <UnderlayImage value={underlay} scale={scale} />
        </div>}
        <div className={styles.layers}>{children}</div>
    </div>
}

export function box(u: Guide, scale: number) {
    return { left: u.x * scale, top: u.y * scale, width: u.width * scale, height: u.height * scale }
}

function UnderlayImage({ value, scale }: { value: Guide; scale: number }) {
    const ref = useRef<HTMLImageElement>(null)
    useEffect(() => {
        const image = value.image
        const url = URL.createObjectURL(image instanceof Blob ? image : new Blob([image], { type: 'image/png' }))
        ref.current!.src = url
        return () => URL.revokeObjectURL(url)
    }, [value.image])
    return <img ref={ref} data-layout-underlay alt="" aria-hidden draggable={false} className={styles.underlay}
        style={{ ...box(value, scale), opacity: value.opacity }} />
}

type Controls = {
    ja: boolean
    open?: () => void
    disabled?: boolean
    visible: boolean
    toggle?: () => void
}

export function UnderlayTools({ ja, open, disabled, visible, toggle }: Controls) {
    const title = visible ? (ja ? '下絵を一時的に隠す' : 'Temporarily hide underlay') : (ja ? '下絵を表示' : 'Show underlay')
    const name = ja ? '下絵' : 'Underlay'
    return <div className={styles.guideTools}>
        {open && <button type="button" disabled={disabled} onClick={open}>
            <i className="pi pi-images" aria-hidden /> {name}
        </button>}
        {toggle && <button type="button" title={title} aria-label={title} aria-pressed={visible} onClick={toggle}>
            <i className={visible ? 'pi pi-eye' : 'pi pi-eye-slash'} aria-hidden /> {!open && name}
        </button>}
    </div>
}
