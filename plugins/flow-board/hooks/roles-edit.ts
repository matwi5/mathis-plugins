// Ce qu'un clic change dans le réglage du poste, et le nouveau texte du fichier : pur, sans disque ni horloge (la forme et
// la lecture : `roles.ts` ; le verrou et l'écriture : `roles-store.ts`).
// Invariant (fixé par la personne) : un clic ne change jamais que ce qu'il vise, un rôle, ou tous les rôles pour « Tout
// remettre au défaut ». D'où : le texte n'est pas reconstruit depuis des valeurs lues, il est recoupé en membres, et chaque
// clé et chaque valeur que le clic ne vise pas est recopiée telle qu'écrite (pas les espaces entre elles, ni la première
// occurrence d'une clé en double, que personne ne lit) ; le résultat est relu et comparé à l'ancien avant de sortir d'ici.

import { ROLES, ROLES_VERSION, entryDate, entryOf, isObject, readEntry, settleRoles, type RoleId, type RoleValues, type RolesFile } from './roles.ts'

/**
 * Un geste de la page : changer un rôle, le remettre au défaut, tout remettre au défaut, réparer un fichier hors forme. Un
 * modèle donné sans effort, ou l'inverse, garde l'autre tel qu'il est en vigueur à l'écriture : deux clics rapprochés ne se
 * défont pas.
 */
export type RoleChange = { kind: 'set'; role: RoleId; value: Partial<RoleValues['full']> | RoleValues['choice'] } | { kind: 'default'; role: RoleId } | { kind: 'all' } | { kind: 'repair' }

/**
 * Les entrées qu'un geste pose, par id de rôle. `same` : ce qui est demandé est déjà en vigueur ; `blocked` : l'entrée reçue
 * de la synchro pour ce rôle est écartée, et le tient au défaut quoi que ce poste écrive ; `failed` : une valeur qui n'est
 * pas de la forme du rôle, jamais écrite. Chaque entrée est datée du plus grand de `now` et de la date qu'elle doit
 * dépasser, plus une milliseconde : le clic l'emporte sur ce que le poste connaît, même si l'autre poste avance un peu.
 */
export const changedEntries = (change: Exclude<RoleChange, { kind: 'repair' }>, here: RolesFile, received: RolesFile, now: number): ReadonlyMap<string, unknown> | 'same' | 'blocked' | 'failed' => {
  const past = (file: RolesFile, id: string): number => (entryDate(entryOf(file, id), now) ?? now - 1) + 1
  const dated = (id: string): string => new Date(Math.max(now, past(here, id), past(received, id))).toISOString()
  if (change.kind === 'all') {
    // Chaque rôle du fichier, connu ou non de cette version, et chaque rôle connu que le fichier reçu règle.
    const ids = new Set([...(here.state === 'read' ? Object.keys(here.entries) : []), ...ROLES.map(role => role.id).filter(id => entryOf(received, id) !== undefined)])
    return ids.size === 0 ? 'same' : new Map([...ids].map(id => [id, { at: dated(id), default: true }]))
  }
  const role = ROLES.find(r => r.id === change.role)!
  const theirs = entryOf(received, role.id)
  if (theirs !== undefined && 'flaw' in readEntry(role, theirs, now)) return 'blocked'
  const setting = settleRoles(here, received, now).settings[role.id]
  if (change.kind === 'default') return setting.from === 'default' ? 'same' : new Map([[role.id, { at: dated(role.id), default: true }]])
  // La valeur demandée passe par le juge des entrées lues : ce qui s'écrit se relira.
  const wanted = readEntry(role, { at: new Date(now).toISOString(), ...(role.form === 'full' ? setting.value : {}), ...change.value }, now)
  if ('flaw' in wanted || wanted.value === null) return 'failed'
  if (setting.from !== 'unread' && isSame(setting.value, wanted.value)) return 'same'
  return new Map([[role.id, { at: dated(role.id), ...wanted.value }]])
}

/** Un membre d'un objet JSON : sa clé lue, et le texte de son nom et de sa valeur, tels qu'écrits. */
type Member = { key: string; name: string; value: string }

/** Les membres d'un objet JSON que `JSON.parse` accepte ; d'une clé en double, la dernière occurrence, celle qu'il lit. */
const membersOf = (text: string): Member[] => {
  const members = new Map<string, Member>()
  let at = 0
  const skipSpace = (): void => {
    while (at < text.length && ' \t\n\r'.includes(text[at]!)) at++
  }
  const skipString = (): void => {
    for (at++; at < text.length && text[at] !== '"'; at++) if (text[at] === '\\') at++
    at++
  }
  skipSpace()
  at++
  for (skipSpace(); at < text.length && text[at] !== '}'; skipSpace()) {
    const nameAt = at
    skipString()
    const name = text.slice(nameAt, at)
    skipSpace()
    at++
    skipSpace()
    const valueAt = at
    for (let depth = 0; at < text.length; ) {
      const c = text[at]!
      if (c === '"') {
        skipString()
        continue
      }
      if (depth === 0 && (c === ',' || c === '}')) break
      if (c === '{' || c === '[') depth++
      else if (c === '}' || c === ']') depth--
      at++
    }
    const key = String(JSON.parse(name))
    members.delete(key)
    members.set(key, { key, name, value: text.slice(valueAt, at).trimEnd() })
    if (text[at] === ',') at++
  }
  return [...members.values()]
}

const objectText = (members: readonly Member[]): string => `{${members.map(m => `${m.name}:${m.value}`).join(',')}}`

/** Les membres, ceux que nomme `values` changés sur place, et les nouveaux à la suite. */
const withValues = (members: readonly Member[], values: ReadonlyMap<string, string>): Member[] => {
  const known = new Set(members.map(m => m.key))
  const added = [...values].filter(([key]) => !known.has(key)).map(([key, value]) => ({ key, name: JSON.stringify(key), value }))
  return [...members.map(m => ({ ...m, value: values.get(m.key) ?? m.value })), ...added]
}

/** Deux valeurs que `JSON.parse` a rendues, égales de part en part. */
const isSame = (a: unknown, b: unknown): boolean => {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return Object.is(a, b)
  const keys = Object.keys(a)
  return Array.isArray(a) === Array.isArray(b) && keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && isSame((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}

/** Un fichier de réglage valide, sans rôle : celui que pose « Réparer », et celui d'où part le premier clic. */
export const EMPTY_ROLES = `{"v":${ROLES_VERSION},"roles":{}}`

/**
 * Le nouveau texte du fichier : `text`, un fichier en forme (null : absent), où les seules `entries` changent. Clés inconnues,
 * rôles inconnus et entrées hors forme des autres rôles gardent leur texte, au caractère près. null quand le résultat, relu,
 * ne dit pas la même chose que l'ancien hors des entrées visées : rien ne doit alors s'écrire.
 */
export const rewriteRoles = (text: string | null, entries: ReadonlyMap<string, unknown>): string | null => {
  const before = text ?? EMPTY_ROLES
  const top = membersOf(before)
  const roles = withValues(membersOf(top.find(m => m.key === 'roles')?.value ?? '{}'), new Map([...entries].map(([id, entry]) => [id, JSON.stringify(entry)])))
  const after = objectText(withValues(top, new Map([['roles', objectText(roles)]])))
  const was: unknown = JSON.parse(before)
  const is: unknown = JSON.parse(after)
  if (!isObject(was) || !isObject(is) || !isObject(was.roles) || !isObject(is.roles)) return null
  const wanted = Object.fromEntries([...Object.entries(was.roles).filter(([id]) => !entries.has(id)), ...entries])
  return isSame({ ...was, roles: null }, { ...is, roles: null }) && isSame(wanted, is.roles) ? after : null
}
