// La suspension du réglage du rôle : ce que la personne tape (un modèle, un effort) l'emporte dans cette discussion,
// jusqu'à sa fin ou jusqu'à « ↩ Réglage du rôle ».
//
// Une suspension ne peut qu'arrêter une réécriture vers le rôle : absente, illisible ou hors de sa forme exacte, elle ne
// suspend rien ; elle n'impose jamais un modèle ni un effort, et n'arrête jamais le retour depuis Fable
// (`leadRequest`, `fableWorkerRequest` et `workerRequest` d'effort.ts, qui la lisent par `LeadStep`).
//
// Deux copies : l'état gardé avec la conversation (`lasts: "transcript"` : rechargement des plugins, reprise,
// compaction, bifurcation), que le moteur ramène en arrière avec elle ; et celle de ce module, au nom de la session,
// qu'un retour en arrière n'atteint pas et que la requête suivante réécrit dans l'état.

import { atom, read, update } from 'claude-code'

import type { Suspension } from '../types'
import { EFFORT_LEVELS, effortLeftHigher, type LeadEffort } from './effort.ts'

const suspensionAtom = atom({ plugin: 'flow-board', key: 'suspension' } as const, null)

const NOT_SUSPENDED: Suspension = { v: 1, model: false, effort: false }

/** Une suspension relue, dans sa forme exacte ; null sinon. */
export const asSuspension = (value: unknown): Suspension | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value) || Object.keys(value).length !== 3) return null
  const { v, model, effort } = value as Record<string, unknown>
  return v === 1 && typeof model === 'boolean' && typeof effort === 'boolean' ? { v, model, effort } : null
}

const isSame = (a: Suspension, b: Suspension): boolean => a.model === b.model && a.effort === b.effort

/** La copie de ce module, et la session à qui elle vaut. */
let held: { session: string; value: Suspension } | null = null

async function readKept($: any): Promise<Suspension | null> {
  try {
    return asSuspension(await read($, suspensionAtom))
  } catch {
    return null
  }
}

async function writeKept($: any, value: Suspension): Promise<void> {
  // Une écriture ratée laisse la copie de ce module : la requête suivante la retente (`settleSuspension`).
  await update($, suspensionAtom, () => value, { lasts: 'transcript' }).catch(() => undefined)
}

/** La suspension en vigueur dans cette session, sans rien écrire : pour le bandeau, que l'état redessine. */
export async function suspensionHere($: any, session: string): Promise<Suspension> {
  const kept = await readKept($)
  return held?.session === session ? held.value : (kept ?? NOT_SUSPENDED)
}

/**
 * La suspension en vigueur pour la requête qui part : la copie de ce module, réécrite dans l'état qu'un retour en
 * arrière a changé ; sinon l'état, que ce module prend à son compte. À la requête seulement : au chargement d'une
 * discussion reprise ou bifurquée, l'état peut encore être celui de la discussion quittée.
 */
export async function settleSuspension($: any, session: string): Promise<Suspension> {
  const kept = await readKept($)
  if (held?.session === session) {
    if (!isSame(held.value, kept ?? NOT_SUSPENDED)) await writeKept($, held.value)
    return held.value
  }
  held = kept ? { session, value: kept } : null
  return kept ?? NOT_SUSPENDED
}

/** La personne a tapé un modèle ou un effort : ce réglage-là du rôle est suspendu, l'autre reste comme il est. */
export async function suspendRole($: any, session: string, what: 'model' | 'effort'): Promise<void> {
  const settled = await settleSuspension($, session)
  // Deux commandes rapprochées (un modèle, puis un effort) : la seconde part de ce que la première vient de poser.
  const value = { ...(held?.session === session ? held.value : settled), [what]: true }
  held = { session, value }
  await writeKept($, value)
}

/** Ce que veut le rôle de la requête suivante (`rule`), et l'effort de la discussion, tel que le mod le connaît. */
export type RoleNow = { rule: LeadEffort | null; effort: unknown }

/** Le toast d'après « ↩ Réglage du rôle », quand l'effort tapé reste au-dessus de celui du rôle (`effortLeftHigher`) ; null sinon. */
export const effortLeftText = ({ rule, effort }: RoleNow): string | null => {
  const role = effortLeftHigher(rule, effort)
  return role === null ? null : `l'effort de la discussion (${effort}) reste plus haut que celui du rôle : tape /effort ${role}, puis « ↩ Réglage du rôle »`
}

/**
 * « ↩ Réglage du rôle » : la suspension est levée, pour le modèle et l'effort. Sous un effort tapé, la personne apprend
 * alors qu'un xhigh ou un max reste plus haut que son rôle : ce rôle le laisse, et le clic seul n'y change rien.
 * `roleNow` se lit une fois la suspension levée ; sa lecture ou le toast ratés ne la rendent pas.
 */
export async function resumeRole($: any, session: string, roleNow: () => Promise<RoleNow>): Promise<void> {
  const isEffortSuspended = (await suspensionHere($, session)).effort
  held = { session, value: NOT_SUSPENDED }
  await writeKept($, NOT_SUSPENDED)
  if (!isEffortSuspended) return
  try {
    const text = effortLeftText(await roleNow())
    if (text !== null) await $.ui.toast(text)
  } catch {
    // La suspension est déjà levée : seul cet avis est perdu.
  }
}

/** La discussion finit ici (`/clear`, `/resume`) : la copie de ce module ne vaut pour aucune autre. */
export const forgetSuspension = (): void => {
  held = null
}

/** Ce que dit le bandeau ; null quand rien n'est suspendu. */
export const suspensionText = (x: Suspension | undefined): string | null =>
  x && (x.model || x.effort) ? `réglage du rôle suspendu : ${x.model && x.effort ? 'modèle et effort tapés' : x.model ? 'modèle tapé' : 'effort tapé'}` : null

// ─── Qui a tapé ─────────────────────────────────────────────────────────────

const kindOf = (origin: unknown): unknown => (typeof origin === 'object' && origin !== null ? (origin as { kind?: unknown }).kind : undefined)

/** Une commande tapée par la personne : au terminal, ou depuis son téléphone (Remote Control). Une origine absente ou inconnue ne l'est pas. */
export const isTypedByPerson = (origin: unknown): boolean => {
  const kind = kindOf(origin)
  return kind === 'composer' || kind === 'bridge'
}

/**
 * Un `/effort` tapé : avec un niveau, `auto`, ou sans argument (son curseur s'ouvre, et rien ne dit le choix fait). Tout
 * autre argument ne change pas l'effort : une faute de frappe, ou `ultracode`, qui s'allume et s'éteint à tout effort.
 */
export const isEffortTyped = (origin: unknown, args: unknown): boolean => {
  const level = typeof args === 'string' ? args.trim().toLowerCase() : ''
  return isTypedByPerson(origin) && (level === '' || level === 'auto' || EFFORT_LEVELS.has(level))
}

/** La dernière commande est un `/model` lancé par un plugin : le changement de modèle qui la suit n'est pas un geste de la personne. */
let isModelByPlugin = false

/** À chaque commande, avant qu'elle ne joue. */
export const noteCommand = (command: string, origin: unknown): void => {
  isModelByPlugin = command === 'model' && kindOf(origin) === 'plugin'
}

/**
 * Un changement de modèle voulu par la personne : le sélecteur, ou une commande que ne lance pas un plugin (`/model`, la
 * ligne « Model » de `/config`). Tout autre (un repli du moteur, une reprise, le SDK) ne suspend rien.
 */
export const isModelTyped = (source: unknown): boolean => {
  const isByPlugin = isModelByPlugin
  isModelByPlugin = false
  return source === 'picker' || (source === 'command' && !isByPlugin)
}
