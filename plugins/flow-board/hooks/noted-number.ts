// Le numéro court que la mission note (« M51 » : seul l'entier est gardé), et le seul lecteur de sa forme.
//
// Module pur, qui n'importe que la forme d'une date : `closing.ts`, que `numbers.ts` importe, peut ainsi lire ce
// numéro sans cycle.
//
// Invariant, décidé avec la personne : « Le numéro noté d'une mission n'est décidé que par la discussion qui
// la porte, d'après une table des numéros lue en entier et en forme, et vaut toujours un entier de 1 à 99 999
// avec la date de sa note ; une fois noté en forme, il n'est ni relu ni réécrit d'après la table, ni effacé
// tant que la mission existe ; la fusion de deux copies ne garde qu'un des deux numéros en forme, le plus
// ancien ; une valeur hors forme, ou datée d'avant le début de la mission, se lit comme absente ; ce numéro
// peut être celui d'une autre mission du projet, et rien ne s'appuie sur lui seul pour arrêter, archiver ou
// rattacher une session ; la mission n'écrit jamais la table des numéros. »

import type { ShortNumber } from '../types'
import { isTime } from './timeline.ts'

/** Le plus grand numéro attribué ; au-delà, plus rien ne s'attribue (le prochain peut valoir ce plafond plus un). */
export const NUMBER_MAX = 99_999

/** Un numéro court en forme : un entier de 1 à `NUMBER_MAX`. */
export const isShortNumber = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= NUMBER_MAX

/**
 * Ce qui précède le titre d'une discussion numérotée : « M51 » et une espace, pour un numéro en forme ; rien pour toute
 * autre valeur. Pour la discussion d'une mission ; le titre d'un worker a le sien, « M51 · » (`linkedPrefix`,
 * `closing.ts`).
 */
export const numberHead = (n: unknown): string => (isShortNumber(n) ? `M${n} ` : '')

/**
 * La note relue d'une copie de la mission, en forme ; undefined sinon : un numéro qui n'en est pas un, une date que
 * `isTime` refuse, ou une date d'avant le début de la mission (une copie forgée à une date très ancienne gagnerait
 * toutes les fusions). Un début qui ne se lit pas ne borne rien.
 */
export const soundShortNumber = (raw: unknown, startedAt: unknown): ShortNumber | undefined => {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const { n, at } = raw as Record<string, unknown>
  if (!isShortNumber(n) || !isTime(at)) return undefined
  return isTime(startedAt) && at < startedAt ? undefined : { n, at }
}

/** Le numéro noté d'une mission, pour un titre ; undefined sans note en forme. Il ne désigne jamais seul une session. */
export const shortNumberOf = (run: { shortNumber?: unknown; startedAt: unknown }): number | undefined => soundShortNumber(run.shortNumber, run.startedAt)?.n
