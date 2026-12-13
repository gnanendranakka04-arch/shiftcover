import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Platform } from 'react-native'
import { storage } from '../storage'
import type { Language, MessageKey } from './catalog'
import { listItems, roomPhrase, translate, type Params } from './translate.ts'

type I18nValue = {
  language: Language
  setLanguage(language: Language): void
  t(key: MessageKey, params?: Params): string
  /** "14, 16 and 18" */
  list(items: (string | number)[]): string
  /** "room 16" or "rooms 14 and 16", so single rooms read naturally. */
  roomList(rooms: number[]): string
}

const I18nContext = createContext<I18nValue | null>(null)
const KEY = 'shiftcover.language'

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>('en')

  useEffect(() => {
    storage
      .get(KEY)
      .then(saved => {
        if (saved === 'en' || saved === 'te') setLanguageState(saved)
      })
      .catch(() => undefined)
  }, [])

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next)
    void storage.set(KEY, next)
  }, [])

  const value = useMemo<I18nValue>(() => {
    const t = (key: MessageKey, params?: Params) => translate(language, key, params)
    const list = (items: (string | number)[]) => listItems(language, items)
    const roomList = (rooms: number[]) => roomPhrase(language, rooms)
    return { language, setLanguage, t, list, roomList }
  }, [language, setLanguage])

  // Tell browsers and screen readers which language the page is in, so Telugu is read with a Telugu voice.
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.lang = language
  }, [language])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside I18nProvider')
  return value
}

/** 24-hour time such as 19:42:05. Shift work uses the 24-hour clock, and it reads the same in every language. */
export function formatTime(iso: string | number): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
