'use client'

import { StringUtils } from '@/lib/common/utils/string_utils'
import { InputText } from 'primereact/inputtext'
import { CSSProperties, ChangeEvent, FocusEvent, MouseEvent, Ref, useEffect, useRef, useState } from 'react'

type InputFormat = 'hankaku' | 'katakana' | 'hiragana' | 'hankakukana' | undefined

function applyInputFormat(src: string, format: InputFormat): string {
    if (format === 'hankaku') {
        return StringUtils.convertHankaku(src)
    } else if (format === 'katakana') {
        return StringUtils.convertKatakana(src)
    } else if (format === 'hiragana') {
        return StringUtils.convertHiragana(src)
    } else if (format === 'hankakukana') {
        return StringUtils.convertHankaku(StringUtils.convertKatakana(src))
    }
    return src
}

export function buildFormattedInputEvent<E extends { target: EventTarget, currentTarget: EventTarget & HTMLInputElement }>(
    e: E,
    formattedValue: string
) {
    const sourceEl = e.currentTarget ?? (e.target as HTMLInputElement)
    const syntheticTarget = {
        ...sourceEl,
        id: sourceEl.id,
        name: sourceEl.name,
        value: formattedValue
    }
    return {
        ...e,
        target: syntheticTarget,
        currentTarget: syntheticTarget
    }
}

export function CmnInputText(props: {
    inputRef?: Ref<HTMLInputElement>,
    type?: string,
    id?: string,
    'aria-label'?: string,
    autoComplete?: string,
    value?: string,
    placeholder?: string,
    className?: string,
    style?: CSSProperties,
    readOnly?: boolean,
    disabled?: boolean,
    fixTabIndex?: boolean,
    format?: InputFormat,
    disableAutoFocus?: boolean,
    onClick?: (e: MouseEvent<HTMLInputElement>) => void,
    onChange?: (e: ChangeEvent<HTMLInputElement>) => void,
    onFocus?: (e: FocusEvent<HTMLInputElement>) => void,
    onBlur?: (e: FocusEvent<HTMLInputElement>) => void,
    onNativeBlur?: (e: FocusEvent<HTMLInputElement>) => void,
    onCommit?: (e: { value: string }) => void,
    onDebounce?: (value: string) => void,
    debounceDelay?: number,
}) {
    const {
        inputRef: ref,
        type,
        id,
        value: propValue,
        placeholder,
        className,
        style,
        readOnly,
        disabled,
        fixTabIndex,
        format,
        disableAutoFocus,
        onClick,
        onChange,
        onFocus,
        onBlur,
        onNativeBlur,
        onCommit,
        onDebounce,
        debounceDelay
    } = props

    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const [state, setState] = useState({
        value: propValue,
        prevPropValue: propValue,
        editBeforeValue: ''
    })

    if (propValue !== state.prevPropValue) {
        setState({
            ...state,
            value: propValue,
            prevPropValue: propValue
        })
    }

    useEffect(() => {
        return () => {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current)
                debounceTimerRef.current = null
            }
        }
    }, [])

    return (
        <InputText
            ref={ref}
            value={state.value ? state.value : ''}
            type={type}
            id={id}
            aria-label={props['aria-label']}
            autoComplete={props.autoComplete}
            placeholder={placeholder}
            className={className}
            style={style}
            readOnly={readOnly}
            disabled={disabled}
            onChange={(e) => {
                const newValue = e.target.value
                setState(prev => ({
                    ...prev,
                    value: newValue
                }))

                if (onChange) {
                    onChange(e)
                }

                if (onDebounce) {
                    if (debounceTimerRef.current) {
                        clearTimeout(debounceTimerRef.current)
                    }
                    debounceTimerRef.current = setTimeout(() => {
                        debounceTimerRef.current = null
                        onDebounce(applyInputFormat(newValue, format))
                    }, debounceDelay ?? 500)
                }
            }}
            onFocus={(e) => {
                setState(prev => ({
                    ...prev,
                    editBeforeValue: e.target.value
                }))
                if (onFocus) {
                    onFocus(e)
                }
            }}
            onBlur={(e) => {
                const rawValue = e.target.value
                const formattedValue = applyInputFormat(rawValue, format)

                // Reflect any format conversion into internal display state as well.
                setState(prev => ({
                    ...prev,
                    value: formattedValue
                }))

                if (onDebounce && debounceTimerRef.current) {
                    clearTimeout(debounceTimerRef.current)
                    debounceTimerRef.current = null
                    onDebounce(formattedValue)
                }

                // Notify callers synchronizing only via onChange when formatting alters the text.
                if (rawValue !== formattedValue && onChange) {
                    onChange(buildFormattedInputEvent(e, formattedValue) as unknown as ChangeEvent<HTMLInputElement>)
                }

                if (onBlur) {
                    const event = buildFormattedInputEvent(e, formattedValue)

                    if (state.editBeforeValue !== formattedValue || rawValue !== formattedValue) {
                        onBlur(event)
                    }
                }
                if (onNativeBlur) {
                    onNativeBlur(e)
                }
            }}
            onKeyDown={(e) => {
                // Ignore Enter during IME composition; move focus / commit only on plain Enter.
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    const shouldMoveFocus = disableAutoFocus !== true && !fixTabIndex
                    if (shouldMoveFocus || onCommit) {
                        e.preventDefault()
                    }

                    const rawCurrent = StringUtils.nvl(state.value)
                    const formattedValue = applyInputFormat(rawCurrent, format)
                    if (formattedValue !== state.value) {
                        if (e.currentTarget) {
                            e.currentTarget.value = formattedValue
                        }
                        setState(prev => ({
                            ...prev,
                            value: formattedValue
                        }))
                        if (onChange) {
                            onChange(buildFormattedInputEvent(e, formattedValue) as unknown as ChangeEvent<HTMLInputElement>)
                        }
                    }

                    if (onDebounce && debounceTimerRef.current) {
                        clearTimeout(debounceTimerRef.current)
                        debounceTimerRef.current = null
                        onDebounce(formattedValue)
                    }

                    if (shouldMoveFocus) {
                        const nextElement = getAdjacentElement(1)
                        if (nextElement) {
                            nextElement.focus()
                        }
                    }

                    if (onCommit) {
                        onCommit({
                            value: formattedValue
                        })
                    }
                }
            }}
            onClick={(e) => {
                if (onClick) {
                    onClick(e)
                }
            }}
        />
    )

    function getAdjacentElement(direction: number, currentElement = document.activeElement): HTMLElement {
        const selector = 'input:not([type="hidden"]):not(:disabled):not([readonly]),textarea:not(:disabled):not([readonly]),button:not(:disabled),select:not(:disabled),*[tabindex],.p-dropdown:not(.p-disabled),.p-checkbox:not(.p-disabled)'
        const scopeRoot = (currentElement as HTMLElement | null)?.closest?.('.p-dialog') ?? document
        const elements = [...scopeRoot.querySelectorAll(selector)] as Array<HTMLElement>
        const focusableElements = elements.filter(
            (v) => v.tabIndex >= 0 &&
                !v.classList.contains('p-datatable-row') &&
                !v.classList.contains('p-disabled') &&
                !(v as HTMLInputElement).disabled &&
                !(v as HTMLInputElement).readOnly &&
                v.offsetParent !== null
        )

        if (focusableElements.length === 0) {
            return currentElement as HTMLElement
        }

        let curIdx = focusableElements.findIndex((v) => v === currentElement)
        if (direction >= 0) {
            for (let i = 0; i < direction; i++) {
                curIdx++
                if (curIdx >= focusableElements.length) {
                    curIdx = 0
                }
            }
            return focusableElements[curIdx]
        } else {
            const cnt = direction * -1
            for (let i = 0; i < cnt; i++) {
                curIdx--
                if (curIdx < 0) {
                    curIdx = focusableElements.length - 1
                }
            }
            return focusableElements[curIdx]
        }
    }

}
