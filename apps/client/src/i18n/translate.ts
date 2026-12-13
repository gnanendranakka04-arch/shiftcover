import { catalogs, en, type Language, type MessageKey } from './catalog.ts'

export type Params = Record<string, string | number>

/** Looks up a message, falling back to English when the chosen language lacks it. */
export function translate(language: Language, key: MessageKey, params: Params = {}): string {
  const template = catalogs[language][key] ?? en[key]
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match))
}

/** "14, 16 and 18" in the chosen language. */
export function listItems(language: Language, items: (string | number)[]): string {
  const parts = items.map(String)
  if (parts.length <= 1) return parts.join('')
  return translate(language, 'list.and', { a: parts.slice(0, -1).join(', '), b: parts[parts.length - 1] ?? '' })
}

/** "room 16" or "rooms 14 and 16" in the chosen language. */
export function roomPhrase(language: Language, rooms: number[]): string {
  return rooms.length === 1
    ? translate(language, 'rooms.phraseOne', { room: rooms[0] ?? '' })
    : translate(language, 'rooms.phraseMany', { rooms: listItems(language, rooms) })
}

/** Placeholder names used in a template, e.g. ["name", "rooms"]. */
export function placeholders(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map(match => match[1] ?? '').sort()
}
