'use client'

import { useState } from 'react'
import { Dialog } from 'primereact/dialog'
import { Button } from 'primereact/button'
import { useSystem } from '@/lib/client/components/system/hooks'
import { useUiMessages } from '@/lib/client/i18n/use_ui_messages'

type Props = { visible: boolean; message: string; action: string; onCancel(): void; onDiscard(): void }

export default function DiscardDialog({ visible, message, action, onCancel, onDiscard }: Props) {
    const [system] = useSystem()
    const ui = useUiMessages()
    return <Dialog header={ui.confirm} visible={visible} onHide={onCancel} style={{ width: '24rem' }}
        footer={<div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <Button type="button" autoFocus label={system.lang === 'ja' ? '編集を続ける' : 'Keep editing'} severity="secondary" size="small" onClick={onCancel} />
            <Button type="button" label={action} severity="danger" size="small" onClick={onDiscard} />
        </div>}>
        <p style={{ margin: 0 }}>{message}</p>
    </Dialog>
}

export function useLayoutSwitch(dirty: boolean) {
    const [system] = useSystem()
    const ja = system.lang === 'ja'
    const [pending, setPending] = useState<() => void>()
    function request(action: () => void) {
        if (dirty) setPending(() => action)
        else action()
    }
    const dialog = <DiscardDialog visible={!!pending}
        message={ja ? 'レイアウトの未保存の変更を破棄して切り替えますか？' : 'Discard unsaved layout changes and switch?'}
        action={ja ? '破棄して切り替える' : 'Discard and switch'}
        onCancel={() => setPending(undefined)} onDiscard={() => { setPending(undefined); pending!() }} />
    return { request, dialog }
}
