import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from 'primereact/button'
import { fetchProxy } from '@/lib/client/utils/fetch_proxy'
import { useUiMessages } from '@/lib/client/i18n/use_ui_messages'
import styles from './composition_dialog.module.css'

type Settings = { configured: boolean; version?: number | null }

export function AnalysisAccess({ ja, admin, children }: { ja: boolean; admin: boolean; children(ready: boolean): ReactNode }) {
    const ui = useUiMessages()
    const [settings, setSettings] = useState<Settings>()
    const [pending, setPending] = useState(true)
    const key = useRef<HTMLInputElement>(null)
    async function refresh() {
        try {
            const response = await fetchProxy('/api/composition', { cache: 'no-store' })
            setSettings(await response.json())
        } finally { setPending(false) }
    }
    useEffect(() => { void refresh() }, [])
    async function change(apiKey: string | null) {
        setPending(true)
        try {
            const response = await fetchProxy('/api/composition', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ apiKey, version: settings!.version }),
            })
            if (key.current) key.current.value = ''
            setSettings(await response.json())
        } finally { setPending(false) }
    }
    return <>
        {pending && <p role="status">{ui.loading}</p>}
        {!pending && settings && !settings.configured && <div role="status">
            <p>{ja ? 'AI機能にはOpenAI APIキーの設定が必要です。' : 'AI features require an OpenAI API key.'}</p>
            {admin ? <Button size="small" text label={ja ? 'APIキーを設定する' : 'Set up API key'}
                onClick={() => { key.current!.closest('details')!.open = true; key.current!.focus() }} />
                : <p>{ja ? '管理者にキーの登録を依頼し、登録後に再確認してください。' :
                    'Ask your administrator to register a key, then check again.'}</p>}
            <Button size="small" text label={ja ? '再確認' : 'Check again'} onClick={() => { setPending(true); void refresh() }} />
        </div>}
        {admin && settings && <details open={!settings.configured}>
            <summary>OpenAI API · {settings.configured ? (ja ? '設定済み' : 'Configured') : (ja ? '未設定' : 'Not configured')}</summary>
            <form className={styles.bar} onSubmit={e => { e.preventDefault(); void change(key.current!.value) }}>
                <input type="password" required ref={key} disabled={pending} placeholder="API key" aria-label="API key" autoComplete="new-password" />
                <Button type="submit" size="small" label={ui.save} disabled={pending} />
                <Button type="button" size="small" label={ui.delete} disabled={pending || !settings.configured} onClick={() => change(null)} />
            </form>
        </details>}
        {children(!pending && !!settings?.configured)}
    </>
}
