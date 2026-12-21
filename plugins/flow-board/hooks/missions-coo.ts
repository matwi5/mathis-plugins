/**
 * Les missions vues du COO, sorties de `register.tsx` : la liste d'attente des rétros et ses pistes, la carte
 * « Pistes de rétro », le rapport d'une mission, la boîte « À reprendre », la rétro dans la discussion du
 * manager, la part de la livraison, du réveil de jour, du plan des vagues, des décisions opposées et des
 * retenues entre missions qui ne dépend que de fichiers lus. Les gestes qui orchestrent (`holdsHere`,
 * `wakeWaiting`, `keepMissionReport`…) restent dans `register.tsx` ; ce module ne l'importe pas.
 */

import { read, atom } from 'claude-code'
import type { Board, FlowItem, Relay, Run } from '../types'
import { DELIVERY, type DeliveredResult, isDeliveryOver, isReportShipped, LOT_KEY, type OutsideHold, type RetroBoxes, PLAN_UNREAD_TEXT, type ProjectUnit, openQuestions } from './model.ts'
import { isRelay, relayedReports } from './relay.ts'
import { isTicketReadHeld, readNamedTicketsWithin, ticketReadsText, ticketsToRead } from './externes.ts'
import { activeRun, clip, isReportValidated, normRoot } from './basics.ts'
import { asciiJson, isSafeId, neutralInPrompt, neutralLine } from './closing.ts'
import { type DecisionsSeen, contradictionQuestionId, parseSeen } from './oppositions.ts'
import { type Delivery, type DeliveryKey, isDeliveryOpen, isShipped } from './delivery.ts'
import { AUTO_ON_KEY_PREFIX, LAUNCH_KEY_PREFIX, type LaunchRecord, askMattCandidates, isRecordStale, launchKey, newLaunchId, soundAutoOnRecord, soundRecord } from './launch.ts'
import { type BoxedOp, PISTE_BOX_MAX, type PisteBoxRead, type PisteOutcome, type TicketLink, WAITLIST_REPO_FILE, type Waitlist, type WaitlistRead, type WaitlistWhere, isPisteId, keepsOps, opMark, parsePisteBox, parsePistesLine, parseWaitlist, soundPisteOp } from './pistes.ts'
import { type CoordInstruct, ROUND_FORM, isOneLine, isReportPrint, isRound, reportPrint, COORD_UNREAD, type CoordEntry, soundApplied } from './coordination.ts'
import { type AppOf, type ToClose, TO_CLOSE_MAX, UNMARKED_MAX, discussionsToClose, discussionsToCloseBoth, mergeToClose } from './discussions.ts'
import { BOX_MAX, type BoxRead, type SetAside, keepsItems, parseBox, soundSetAside } from './a-reprendre.ts'
import { SEAT_UNREAD, mergeSeat } from './seat.ts'
import { claudeHome, quietly } from './socle-session.ts'
import { readRelay, runSlug } from './relais-choix.ts'
import { appliedKey, coordinationName, deliveryKey, fileExists } from './siege-coo.ts'
import type { CoordWrite } from './siege-coo.ts'

const boardAtom = atom({ plugin: 'flow-board', key: 'board' } as const, null)

/**
 * Les attentes que le COO a notifiées, une clé de son stockage : la date (`since`) de la dernière, par
 * mission. Réécrite à chaque passage, réduite aux missions en cours : elle ne grandit pas avec le temps.
 */
export const WAITED_KEY = 'coo-waited'

/** Les attentes notifiées d'ici : une écriture refusée du stockage ne fait pas renotifier la même attente. */
export const waitedHere = new Map<string, number>()

/**
 * Les pistes de la rétro d'une mission : celles de sa dernière phase de rétro commencée (la phase en cours
 * ou une d'avant), jamais celles d'une autre phase, qui peuvent porter les mêmes ids.
 */
export const retroItems = (run: Run): FlowItem[] => run.phases.slice(0, run.cursor + 1).reverse().find(p => p.skill === 'retro')?.items ?? []

/** Ce que dit un lancement quand le plan du projet ne se lit pas. */
export const PLAN_UNREAD = `${PLAN_UNREAD_TEXT}.`

/** Une unité d'une retenue, dite à la personne : « groupe A », ou « le lot » pour un lot sans groupes. */
export const unitName = (key: string): string => (key === LOT_KEY ? 'le lot' : `groupe ${key}`)

/** Une retenue, dite à la personne : ce qui attend, quoi et de quelle mission, et ce qu'ils ont en commun (titres neutralisés). */
export const holdLine = (h: OutsideHold): string => `${unitName(h.held)} attend ${unitName(h.group)} de « ${neutralLine(clip(h.title, 60))} » (${h.on === 'plan' ? 'plan du projet' : `${neutralLine(clip(h.shared, 40))} en commun`})`

/** Les relances qu'une levée tente au plus, tour fermé, avant d'être oubliée (une retenue peut garder l'envoi). */
export const LIFTED_TRIES = 3

function boxDir($: any): string | null {
  const home = claudeHome($)
  return home ? `${home}/flow-board/a-reprendre` : null
}

function boxPath($: any, root: string, session: string): string | null {
  const dir = boxDir($)
  return dir ? `${dir}/${coordinationName(root)}.${session}.json` : null
}

const boxStoreKey = (root: string, session: string): string => `a-reprendre:${normRoot(root)}:${session}`

/** Relit la boîte d'une discussion ; `unread` quand la lecture rate ou que le texte n'est pas sa boîte. */
export async function readBox($: any, root: string, session: string): Promise<BoxRead & { text?: string }> {
  let text: string
  try {
    const path = boxPath($, root, session)
    if (path) {
      if (!(await $.fs.exists(path))) return { state: 'absent' }
      text = String(await $.fs.read(path))
    } else {
      const raw = await $.store.get(boxStoreKey(root, session))
      if (raw === undefined || raw === null) return { state: 'absent' }
      text = JSON.stringify(raw)
    }
  } catch {
    return { state: 'unread' }
  }
  return { ...parseBox(text, normRoot(root), session), text }
}

/** Les écritures de la boîte d'ici, une à la fois : chacune relit la précédente. */
let boxChain: Promise<unknown> = Promise.resolve()

/**
 * Écrit la boîte de cette discussion, relue juste avant : illisible, rien ne s'écrit (une déclaration
 * n'efface jamais une boîte qu'on n'a pas lue) ; une écriture qui perdrait une déclaration pas recopiée
 * est refusée.
 */
export function writeBox($: any, root: string, session: string, change: (items: unknown[]) => unknown[] | null, copied: ReadonlySet<string>, isFreshOnUnread = false): Promise<'ok' | 'none' | 'unread' | 'refused' | 'full' | 'failed'> {
  const run = async () => {
    const got = await readBox($, root, session)
    // Illisible : seule une déclaration en repart, une fois la boîte copiée telle quelle à côté, jamais supprimée.
    if (got.state === 'unread') {
      if (!isFreshOnUnread || got.text === undefined) return 'unread' as const
      const now = await $.clock.now()
      const path = boxPath($, root, session)
      try {
        if (path) await $.fs.write(`${path}.illisible-${now}`, got.text)
        else await $.store.set(`${boxStoreKey(root, session)}:illisible:${now}`, got.text)
      } catch {
        return 'unread' as const
      }
    }
    const before = got.state === 'read' ? got.box.items : []
    const after = change(before)
    if (after === null) return 'none' as const
    if (!keepsItems(before, after, copied)) return 'refused' as const
    if (after.length > BOX_MAX && after.length > before.length) return 'full' as const
    const box = { v: 1, root: normRoot(root), session, items: after }
    try {
      const path = boxPath($, root, session)
      if (path) await $.fs.write(path, JSON.stringify(box))
      else await $.store.set(boxStoreKey(root, session), box)
    } catch {
      return 'failed' as const
    }
    return 'ok' as const
  }
  const next = boxChain.then(run, run)
  boxChain = next.catch(() => undefined)
  return next
}

/** Toutes les boîtes du projet sur ce poste ; `isWhole` quand chacune s'est bien relue (sinon rien ne se libère). */
export async function readAllBoxes($: any, root: string): Promise<{ isWhole: boolean; items: (SetAside & { session: string })[]; unread: string[]; asides: string[] }> {
  const sessions = new Set<string>()
  // Les copies des boîtes illisibles, gardées à côté : le relevé du COO les nomme.
  const asides: string[] = []
  let isWhole = true
  const dir = boxDir($)
  const prefix = `${coordinationName(root)}.`
  try {
    if (dir) {
      if (await $.fs.exists(dir)) {
        for (const x of (await $.fs.list(dir)) as { name: string; kind?: string }[]) {
          if (x.name.startsWith(prefix) && x.name.includes('.json.illisible-')) asides.push(`${dir}/${x.name}`)
          if (!x.name.startsWith(prefix) || !x.name.endsWith('.json')) continue
          const session = x.name.slice(prefix.length, -'.json'.length)
          if (isSafeId(session)) sessions.add(session)
        }
      }
    } else {
      const keyPrefix = `a-reprendre:${normRoot(root)}:`
      for (const key of (await $.store.keys()) as string[]) {
        if (key.startsWith(keyPrefix) && key.includes(':illisible:')) asides.push(key)
        else if (key.startsWith(keyPrefix) && isSafeId(key.slice(keyPrefix.length))) sessions.add(key.slice(keyPrefix.length))
      }
    }
  } catch {
    // Le dossier des boîtes ne se liste pas : le relevé le dit, au lieu de croire que rien n'attend.
    return { isWhole: false, items: [], unread: [dir ?? `a-reprendre:${normRoot(root)}:*`], asides }
  }
  const items: (SetAside & { session: string })[] = []
  const unread: string[] = []
  for (const session of sessions) {
    const got = await readBox($, root, session)
    if (got.state === 'unread') {
      isWhole = false
      unread.push(boxPath($, root, session) ?? boxStoreKey(root, session))
    }
    if (got.state !== 'read') continue
    for (const raw of got.box.items) {
      const s = soundSetAside(raw)
      if (s) items.push({ ...s, session })
    }
  }
  return { isWhole, items, unread, asides }
}

function pistesDir($: any): string | null {
  const home = claudeHome($)
  return home ? `${home}/flow-board/pistes` : null
}

/** La liste d'un projet sur ce poste ; null sans dossier de Claude (`$.store` alors). */
export function waitlistPath($: any, root: string): string | null {
  const dir = pistesDir($)
  return dir ? `${dir}/${coordinationName(root)}.json` : null
}

export const waitlistStoreKey = (root: string): string => `coo-pistes:${normRoot(root)}`

/** La liste dans le projet : son chemin fixe, construit de la racine relue du projet, jamais d'une valeur venue d'une mission. */
export const waitlistRepoPath = (root: string): string => `${normRoot(root)}/${WAITLIST_REPO_FILE}`

/**
 * Où vit la liste : le clic de la personne dans la vue Coordination, propre à la liste (jamais celui de la
 * feuille de route), gardé dans un fichier du poste à côté d'elle ; à défaut `$.store`.
 */
export function waitlistWherePath($: any, root: string): string | null {
  const dir = pistesDir($)
  return dir ? `${dir}/${coordinationName(root)}.endroit.json` : null
}

export const waitlistWhereKey = (root: string): string => `coo-pistes-endroit:${normRoot(root)}`

export async function saveWaitlistWhere($: any, root: string, where: 'repo' | 'poste'): Promise<boolean> {
  const value = { v: 1, root: normRoot(root), where }
  try {
    const path = waitlistWherePath($, root)
    if (path) await $.fs.write(path, JSON.stringify(value))
    else await $.store.set(waitlistWhereKey(root), value)
    return true
  } catch {
    return false
  }
}

/** L'endroit de la liste d'après le choix relu : son fichier (null : la clé de `$.store` du poste) et la racine qu'elle porte. */
export type WaitlistAt = { where: WaitlistWhere; path: string | null; root: string }

/**
 * Les ids des pistes que le COO a déjà vues dans la liste (une relecture qui en perd une n'est jamais écrasée) :
 * un fichier du poste à côté de la liste, commun à l'app et au terminal ; à défaut `$.store`.
 */
function waitlistSeenPath($: any, root: string): string | null {
  const dir = pistesDir($)
  return dir ? `${dir}/${coordinationName(root)}.vues.json` : null
}

const waitlistSeenKey = (root: string): string => `coo-pistes-vues:${normRoot(root)}`

/** Les pistes vues ; null quand la lecture rate ou que le texte n'est pas une liste d'ids (rien ne s'écrit alors). */
export async function loadWaitlistSeen($: any, root: string): Promise<string[] | null> {
  try {
    const path = waitlistSeenPath($, root)
    let raw: unknown
    if (path) raw = (await $.fs.exists(path)) ? JSON.parse(String(await $.fs.read(path))) : []
    else raw = (await $.store.get(waitlistSeenKey(root))) ?? []
    // Une entrée qui n'est pas un id de piste ne compte pas (jamais une « piste perdue » qui n'a pas existé).
    return Array.isArray(raw) ? raw.filter((x): x is string => isPisteId(x)) : null
  } catch {
    return null
  }
}

export async function saveWaitlistSeen($: any, root: string, seen: string[]): Promise<boolean> {
  try {
    const path = waitlistSeenPath($, root)
    if (path) await $.fs.write(path, JSON.stringify(seen))
    else await $.store.set(waitlistSeenKey(root), seen)
    return true
  } catch {
    return false
  }
}

function pisteBoxDir($: any): string | null {
  const dir = pistesDir($)
  return dir ? `${dir}/boites` : null
}

function pisteBoxPath($: any, root: string, session: string): string | null {
  const dir = pisteBoxDir($)
  return dir ? `${dir}/${coordinationName(root)}.${session}.json` : null
}

const pisteBoxStoreKey = (root: string, session: string): string => `pistes-boite:${normRoot(root)}:${session}`

export async function readWaitlistAt($: any, at: WaitlistAt): Promise<WaitlistRead & { text?: string }> {
  let text: string
  try {
    if (at.path) {
      if (!(await $.fs.exists(at.path))) return { state: 'absent' }
      text = String(await $.fs.read(at.path))
    } else {
      const raw = await $.store.get(waitlistStoreKey(at.root))
      if (raw === undefined || raw === null) return { state: 'absent' }
      text = JSON.stringify(raw)
    }
  } catch {
    return { state: 'unread' }
  }
  return { ...parseWaitlist(text, at.root), text }
}

/** Relit la boîte de pistes d'une discussion ; `unread` quand la lecture rate ou que le texte n'est pas sa boîte. */
export async function readPisteBox($: any, root: string, session: string): Promise<PisteBoxRead> {
  let text: string
  try {
    const path = pisteBoxPath($, root, session)
    if (path) {
      if (!(await $.fs.exists(path))) return { state: 'absent' }
      text = String(await $.fs.read(path))
    } else {
      const raw = await $.store.get(pisteBoxStoreKey(root, session))
      if (raw === undefined || raw === null) return { state: 'absent' }
      text = JSON.stringify(raw)
    }
  } catch {
    return { state: 'unread' }
  }
  return parsePisteBox(text, normRoot(root), session)
}

/** Les écritures de la boîte de pistes d'ici, une à la fois : chacune relit la précédente. */
let pisteBoxChain: Promise<unknown> = Promise.resolve()

/**
 * Écrit la boîte de pistes de cette discussion, relue juste avant : illisible, rien ne s'écrit (jamais une
 * boîte neuve par-dessus) ; une écriture qui perdrait une opération pas encore appliquée est refusée.
 * `applied` : les ids des opérations de cette boîte que la liste note appliquées.
 */
export function writePisteBox($: any, root: string, session: string, change: (ops: unknown[]) => unknown[] | null, applied: ReadonlySet<string>): Promise<'ok' | 'none' | 'unread' | 'refused' | 'full' | 'failed'> {
  const run = async () => {
    const got = await readPisteBox($, root, session)
    if (got.state === 'unread') return 'unread' as const
    const before = got.state === 'read' ? got.box.ops : []
    const after = change(before)
    if (after === null) return 'none' as const
    if (!keepsOps(before, after, applied)) return 'refused' as const
    if (after.length > PISTE_BOX_MAX && after.length > before.length) return 'full' as const
    const box = { v: 1, root: normRoot(root), session, ops: after }
    try {
      const path = pisteBoxPath($, root, session)
      if (path) await $.fs.write(path, JSON.stringify(box))
      else await $.store.set(pisteBoxStoreKey(root, session), box)
    } catch {
      return 'failed' as const
    }
    return 'ok' as const
  }
  const next = pisteBoxChain.then(run, run)
  pisteBoxChain = next.catch(() => undefined)
  return next
}

/** Toutes les boîtes de pistes du projet sur ce poste ; `isWhole` quand chacune s'est bien relue (sinon aucune marque ne se libère). */
export async function readAllPisteBoxes($: any, root: string): Promise<{ isWhole: boolean; ops: { raw: unknown; session: string }[]; unread: string[]; sessions: ReadonlySet<string> }> {
  const sessions = new Set<string>()
  const dir = pisteBoxDir($)
  const prefix = `${coordinationName(root)}.`
  try {
    if (dir) {
      if (await $.fs.exists(dir)) {
        for (const x of (await $.fs.list(dir)) as { name: string }[]) {
          if (!x.name.startsWith(prefix) || !x.name.endsWith('.json')) continue
          const session = x.name.slice(prefix.length, -'.json'.length)
          if (isSafeId(session)) sessions.add(session)
        }
      }
    } else {
      const keyPrefix = `pistes-boite:${normRoot(root)}:`
      for (const key of (await $.store.keys()) as string[]) if (key.startsWith(keyPrefix) && isSafeId(key.slice(keyPrefix.length))) sessions.add(key.slice(keyPrefix.length))
    }
  } catch {
    return { isWhole: false, ops: [], unread: [dir ?? `pistes-boite:${normRoot(root)}:*`], sessions }
  }
  let isWhole = true
  const ops: { raw: unknown; session: string }[] = []
  const unread: string[] = []
  for (const session of sessions) {
    const got = await readPisteBox($, root, session)
    if (got.state === 'unread') {
      isWhole = false
      unread.push(pisteBoxPath($, root, session) ?? pisteBoxStoreKey(root, session))
    }
    if (got.state === 'read') for (const raw of got.box.ops) ops.push({ raw, session })
  }
  return { isWhole, ops, unread, sessions }
}

/**
 * Ce que le COO sait de la liste, à sa dernière relecture : pour la vue et le relevé ; `pendingBy` : les auteurs dont une opération reste sans marque
 * après lui (auteur pas prouvé, piste pas encore là), `pendingPistes` : les pistes qu'elles visent, `isWhole` : toutes les boîtes se sont lues.
 */
export type WaitlistNow = { state: 'absent' | 'read' | 'unread' | 'missing'; list?: Waitlist; aside?: string; missing?: string[]; boxesUnread: string[]; unproven?: number; seenUnread?: true; pendingBy?: string[]; pendingPistes?: string[]; isWhole?: boolean }

/** La copie de la liste restée sur le poste (fichier, ou clé de `$.store`), quand elle existe ; rien sur une lecture ratée. */
export async function formerWaitlist($: any, root: string): Promise<string | undefined> {
  try {
    const path = waitlistPath($, root)
    if (path) return (await $.fs.exists(path)) ? path : undefined
    const raw = await $.store.get(waitlistStoreKey(root))
    return raw === undefined || raw === null ? undefined : waitlistStoreKey(root)
  } catch {
    return undefined
  }
}

/** La copie d'une liste qu'on n'écrit pas (illisible, ou qui a perdu une piste vue), gardée à côté et jamais supprimée : une par texte relu. */
export let waitlistAside: { text: string; place: string } | null = null

export async function keepWaitlistAside($: any, root: string, text: string | undefined): Promise<string | undefined> {
  if (text === undefined) return undefined
  if (waitlistAside?.text === text) return waitlistAside.place
  const now = await $.clock.now()
  const path = waitlistPath($, root)
  const place = path ? `${path}.illisible-${now}` : `${waitlistStoreKey(root)}:illisible:${now}`
  try {
    if (path) await $.fs.write(place, text)
    else await $.store.set(place, text)
  } catch {
    return undefined
  }
  waitlistAside = { text, place }
  return place
}

/** Le délai au-delà duquel une écriture de la liste s'abandonne : l'horloge a sauté depuis sa relecture (poste en veille). */
export const WAITLIST_STALE_MS = 5000

/** Une boîte garde une opération appliquée au moins ce temps après avoir vu sa marque : une écriture périmée qui la perdrait la laisse rejouer. */
export const PISTE_PRUNE_MS = 2 * 60_000

/** Quand cette discussion a vu pour la première fois la marque de chacune de ses opérations (perdu au rechargement : l'attente repart). */
export const pisteMarksSeenAt = new Map<string, number>()

/** Ce que reçoit le changement d'un clic (ou du relevé) appliqué avec les boîtes : voir `applyWaitlist`. */
export type WaitlistClickCtx = { copies: readonly (readonly Run[])[]; ops: readonly BoxedOp[]; isWhole: boolean; erased: ReadonlySet<string>; where?: string }

/** Ce qu'il rend en plus de la liste : voir `applyWaitlist`. */
export type WaitlistClick = { list: Waitlist; viaTicket?: ReadonlySet<string>; still?: (copies: readonly (readonly Run[])[]) => boolean }

/** Ce que la ligne « Pistes : » des tickets n'a pas rattaché, déjà dit au manager (une fois par avertissement et par mission). */
export const pistesWarned = new Set<string>()

/**
 * Le fait « plus rien à découper », constaté par la surveillance de la discussion d'une mission « Pistes de rétro »
 * (`watchPistesMission`, toutes les 5 s) et gardé en mémoire : l'id de la mission, ou null (pas constaté, ou retombé).
 * Jamais écrit ailleurs ; perdu à un rechargement des plugins jusqu'au constat suivant.
 */
export const pistesCut: { nothingToCut: string | null } = { nothingToCut: null }

/** Ce qui reste à dire au manager, à la fin de la prochaine réponse de l'outil `flow` dans cette discussion. */
export let pistesToWarn: string[] = []

/** Les transitions que le COO a refusées à cette discussion, avec l'état qu'avait la piste : pas redéposées tant qu'il ne change pas. */
export const pistesRefusedMoves = new Map<string, string>()

/**
 * Les lignes « Pistes : » des fichiers de tickets d'un lot (`travail/<dossier>/issues/<NN>-*.md`, le dossier tiré
 * d'un lancement relu, contrôlé par sa forme) : un dossier absent ne rend aucun lien ; un fichier illisible rend la
 * lecture incomplète ; un dossier qui ne se liste pas rend null.
 */
export async function readLotLinks($: any, root: string, folder: string): Promise<{ links: TicketLink[]; isComplete: boolean } | null> {
  const dir = `${normRoot(root)}/travail/${folder}/issues`
  const links: TicketLink[] = []
  let isComplete = true
  try {
    if (await $.fs.exists(dir)) {
      for (const x of (await $.fs.list(dir)) as { name?: unknown }[]) {
        const name = typeof x?.name === 'string' ? x.name : ''
        const m = /^(\d+)-[^\\/]+\.md$/.exec(name)
        if (!m) continue
        try {
          links.push({ ticket: m[1]!, line: parsePistesLine(String(await $.fs.read(`${dir}/${name}`))) })
        } catch {
          isComplete = false
        }
      }
    }
  } catch {
    return null
  }
  return { links, isComplete }
}

/**
 * La réponse de l'outil sur les tickets nommés que cet appel envoie (`externals[].ticket`), relus aussitôt : seulement
 * ceux qu'un bloqueur de la mission porte après l'appel (un ticket refusé n'est pas lu).
 */
export async function namedTicketsText($: any, sent: unknown): Promise<string> {
  const board: Board | null = await read($, boardAtom)
  const run = board && !board.delegate ? activeRun(board) : null
  const tickets = ticketsToRead(run, sent)
  if (!run || tickets.length === 0) return ''
  const reads = await readNamedTicketsWithin($, board!.root, tickets)
  return ticketReadsText(run, tickets, reads ?? [], reads === null && isTicketReadHeld())
}

/** Les avertissements des lignes « Pistes : » à dire au manager, vidés une fois dits. */
export const takePistesWarnings = (): string => {
  if (pistesToWarn.length === 0) return ''
  const said = pistesToWarn.slice(0, 10)
  pistesToWarn = pistesToWarn.slice(10)
  return ` · Pistes lines that linked nothing (fix the ticket file, then the dashboard links it): ${said.map(w => neutralInPrompt(w)).join('; ')}.`
}

/** Les réponses d'un appel `pistes` par résultat d'opération. */
export const pisteOutcomeText = (o: PisteOutcome | undefined): string => (o === undefined ? 'waiting in the box (not applied yet)' : o.kind === 'applied' ? 'applied' : o.kind === 'none' ? 'nothing to change' : `refused: ${neutralInPrompt(o.why)}`)

export const neutralQuoted = (text: string): string => `« ${neutralInPrompt(clip(text, 80))} »`

/** Les réveils de jour déjà partis de ce processus (`<mission qui écrit>/<unité>><mission réveillée>`) : un par unité finie et par mission. */
export const dayWoken = new Set<string>()

/**
 * Un message de réveil de jour reçu par le fil principal de cette discussion (mémoire du mod seulement, rien d'écrit) :
 * la prochaine réponse de l'outil flow du fil principal dit pourquoi la mission a été réveillée, puis l'oublie. Il ne
 * croit du message que son arrivée : la réponse ne nomme que les retenues qu'elle calcule. `isLifted` : le dernier
 * message reçu était le second texte (ce qui la retenait est levé), pas le « terminé ».
 */
export const dayWakeHeard = { is: false, isLifted: false }

/**
 * Un réveil de jour à faire : la mission qui a écrit, son unité finie, la mission à réveiller (des ids seulement) ;
 * `lift`, un second réveil (« ce qui retenait ta mission est levé ») : sa clé est `dayLiftKey`, son unité vide, et il
 * tombe quand la mission réveillée est de nouveau retenue par `writer`, pas quand une unité n'est plus finie ; `coo`,
 * envoyé par le COO pour une mission close ou archivée (`writer`), seulement tant que sa discussion tient le siège.
 */
export type DayWake = { writer: string; group: string; run: string; lift?: 'writer' | 'coo' }

/**
 * Les seconds réveils déjà partis de ce processus (`dayLiftKey`) : un par levée et par mission réveillée. Une marque
 * tombe quand une écriture suivante d'ici montre la mission réveillée de nouveau retenue par la même mission, pour
 * qu'une nouvelle levée réveille encore. Mémoire du processus seulement, comme `dayWoken`.
 */
export const dayLifted = new Map<string, { writer: string; run: string }>()

/**
 * Les retenues (`dayLiftKey`) que la mission tenue ici posait sur une mission réveillable dans une copie écrite pour de
 * bon dans le fichier des missions par ce processus : la mission retenue ne les connaît que par lui. Une levée neuve
 * compte si sa paire y est (ou si le fichier relu la montre encore) ; elle en sort quand son réveil part. Mémoire du
 * processus seulement.
 */
export const savedHolds = new Set<string>()

/** La clé d'un second réveil : la mission qui levait la retenue, la mission réveillée. */
export const dayLiftKey = (writer: string, run: string): string => `${writer}>levée>${run}`

/**
 * Les réveils de jour dus (mémoire du mod : ce processus seulement, perdus à un `/reload-plugins` ; clés de
 * `dayWoken`) : nés d'une écriture qui n'a pas tenu dans le fichier des missions, retentés à la prochaine écriture
 * d'ici qui tient. L'adresse et le caractère réveillable se relisent à chaque essai.
 */
export const dayWakesDue = new Map<string, DayWake>()

/** Une consigne de repli d'un réveil que le mod n'a pas pu envoyer, avec le titre relu de la mission à réveiller. */
export type DayWakeNote = { text: string; title: string }

/**
 * Les consignes de repli en attente (ce processus seulement) : dites une fois, par la réponse du prochain appel de
 * l'outil flow du fil principal ou au contexte de son prochain tour, sinon, à la fin de la discussion, par la
 * notification « à rouvrir » que lève le mod.
 */
let dayWakeNotes: DayWakeNote[] = []

export const pushDayWakeNote = (note: DayWakeNote): void => {
  dayWakeNotes.push(note)
}

/** Rend, une fois, les consignes de repli en attente, et les retire. */
export const takeDayWakeNoteList = (): DayWakeNote[] => {
  const notes = dayWakeNotes
  dayWakeNotes = []
  return notes
}

/** Rend, une fois, les consignes de repli en attente, pour la réponse de l'outil (fil principal de la discussion seulement). */
export const takeDayWakeNotes = (): string => takeDayWakeNoteList().map(n => ` · ${n.text}`).join('')

/**
 * Les discussions à fermer d'après une copie (`stored` null) ou les deux copies du fichier des missions, sans plafond, et,
 * `withUnmarked` (le tour du oui à la demande unique), celles des missions archivées sans marque, réunies (`mergeToClose`).
 */
export const closable = (local: readonly Run[], stored: readonly Run[] | null, entries: readonly CoordEntry[], here: string, only: ReadonlySet<string> | undefined, withUnmarked: boolean, appOf?: AppOf): ToClose[] => {
  const list = (unmarked: boolean) => (stored === null ? discussionsToClose(local, entries, here, unmarked, only, Number.POSITIVE_INFINITY, appOf) : discussionsToCloseBoth(local, stored, entries, here, unmarked, only, Number.POSITIVE_INFINITY, appOf))
  const marked = list(false)
  if (!withUnmarked) return marked
  // Les discussions sans marque : au plus celles que la demande nomme (`unmarkedNamed` : les `UNMARKED_MAX` premières de
  // la copie d'ici), jamais une de celles d'au-delà, que la personne n'a pas vues ; les deux copies sans plafond, puis
  // restreintes à elles.
  const named = new Set(unmarkedNamed(local, entries, here).map(d => d.session))
  return mergeToClose(marked, list(true).filter(d => named.has(d.session)))
}

/**
 * Les discussions que nomme la demande unique, d'après la copie d'ici : celles des missions archivées sans marque, sauf
 * une discussion que la section « discussions à fermer » porte déjà (une mission marquée la désigne aussi : le clic vaut
 * accord pour elle), `UNMARKED_MAX` au plus, dans l'ordre du fichier ; `total` : combien il y en a en tout.
 */
export const unmarkedNamed = (local: readonly Run[], entries: readonly CoordEntry[], here: string, appOf?: AppOf): ToClose[] & { total?: number } => {
  const marked = new Set(discussionsToClose(local, entries, here, false, undefined, Number.POSITIVE_INFINITY).map(d => d.session))
  const all = discussionsToClose(local, entries, here, true, undefined, Number.POSITIVE_INFINITY, appOf).filter(d => !marked.has(d.session))
  return Object.assign(all.slice(0, UNMARKED_MAX), { total: all.length })
}

/** Les ids de session du contrôle (`toClose`) : des chaînes, `UNMARKED_MAX` au plus (la demande unique en nomme jusque-là). */
export const sessionIdsOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, UNMARKED_MAX) : [])

/**
 * Ce qui fait recalculer le plan : pour chaque mission non archivée, son découpage fini, son nombre de groupes
 * et d'unités pas encore finies (un découpage, une clôture), sa livraison faite et sa clôture.
 */
export const planStamp = (board: Board, units: readonly ProjectUnit[]): string =>
  board.runs
    .filter(r => r.archivedAt === undefined)
    .map(r => {
      const cut = r.phases.some(p => p.skill === 'to-tickets' && p.status === 'done')
      // La livraison : la phase « Version et push » finie (le push en est une étape).
      const delivered = r.phases.some(p => p.skill === 'project:version' && p.status === 'done')
      // Les groupes et les unités pas finies, comptés à part : un découpage qui pose ses groupes (une rétro, une mission sans
      // phase de découpage) les fait changer ensemble, une clôture ne change que les unités.
      return `${r.id}:${cut ? 1 : 0}:${(r.groups ?? []).length}:${units.filter(u => u.run === r.id).length}:${delivered ? 1 : 0}:${r.status === 'done' ? 1 : 0}`
    })
    .sort()
    .join(';')

/** Un fichier du projet, par son chemin depuis la racine (déjà contrôlé) : vrai seulement s'il existe. */
export async function projectFileExists($: any, rel: string): Promise<boolean> {
  const board: Board | null = await read($, boardAtom)
  const root = (board?.root ?? '').replace(/[\\/]+$/, '')
  let isThere = false
  await quietly(async () => {
    isThere = (await $.fs.exists(root === '' ? rel : `${root}/${rel}`)) === true
  })
  return isThere
}

export async function unnoteApplied($: any, runId: string, id: string) {
  await quietly(async () => {
    const before = soundApplied(await $.store.get(appliedKey(runId)))
    await $.store.set(appliedKey(runId), before.filter(x => x !== id))
  })
}

/** Le rapport d'une mission sur ce poste ; null sans dossier de Claude (`$.store` alors). */
export function missionReportPath($: any, runId: string): string | null {
  const home = claudeHome($)
  const slug = runSlug(runId)
  return home && slug ? `${home}/flow-board/rapports/${slug}.md` : null
}

export const missionReportKey = (runId: string): string => `coo-report:${runId}`

/**
 * Le rapport s'écrit et se valide l'un après l'autre, jamais en même temps : une validation relue sur une
 * version ne s'écrit pas pendant que Claude en donne une autre.
 */
let reportLock: Promise<unknown> = Promise.resolve()

export const withReportLock = <T,>(work: () => Promise<T>): Promise<T> => {
  const run = reportLock.then(work, work)
  reportLock = run.catch(() => undefined)
  return run
}

/** Le plus long rapport gardé : au-delà, refusé (jamais coupé). */
export const MISSION_REPORT_MAX = 200_000

/**
 * Le tour du compte rendu en cours d'une mission (la place de sa phase active, son tour, son début) ; null hors
 * du compte rendu ou une fois le rapport validé. Gardé avec le rapport et compté dans son empreinte : le rapport
 * d'un tour précédent ne se montre ni ne se valide, et une validation d'un tour ne vaut jamais pour un autre.
 */
export const reportRoundOf = (run: Run): string | null => {
  if (isReportValidated(run)) return null
  const at = run.phases.findIndex(p => p.skill === 'compte-rendu' && p.status === 'active')
  return at < 0 ? null : roundAt(run, at)
}

/** La discussion porte une mission à son compte rendu en cours (`reportRoundOf`) : le manager y donne son rapport, aussi par son chemin. */
export const isAtReportHere = (board: Board | null | undefined): boolean => {
  const run = board && !board.delegate ? activeRun(board) : null
  return run !== null && run !== undefined && reportRoundOf(run) !== null
}

/** Le tour de la phase de compte rendu à cette place : sa place, son tour, son début ; seule source de cette forme. */
const roundAt = (run: Run, at: number): string | null => {
  const phase = run.phases[at]!
  const round = `${at}.${phase.round}.${Math.trunc(phase.startedAt ?? 0)}`
  // Une forme que l'entrée « redo » ne relirait pas : pas de tour, rien ne se garde ni ne se valide.
  return isRound(round) ? round : null
}

/** Le tour du dernier compte rendu d'une mission, une fois validé (le même que `reportRoundOf` pendant ce tour) ; null sans validation. */
export const validatedRoundOf = (run: Run): string | null => (isReportValidated(run) ? roundAt(run, run.phases.map(p => p.skill).lastIndexOf('compte-rendu')) : null)

/** Un rapport gardé : le tour du compte rendu où il a été donné, et son texte. */
export type KeptReport = { round: string; text: string }

/** La première ligne du fichier : le tour du compte rendu, hors du texte du rapport. */
const REPORT_HEAD = new RegExp(`^<!-- flow-board report round (${ROUND_FORM}) -->\n`)

/** L'empreinte d'une version : son tour et son texte entier. */
export const keptPrint = (k: KeptReport): string => reportPrint(`${k.round}\n${k.text}`)

/** Relit le rapport d'une mission : son tour et son texte, null sans rapport lisible comme tel, `unread` quand la lecture rate. */
export async function readMissionReport($: any, runId: string): Promise<KeptReport | null | 'unread'> {
  if (!isSafeId(runId)) return null
  const path = missionReportPath($, runId)
  let body: unknown
  try {
    if (path) body = (await $.fs.exists(path)) ? String(await $.fs.read(path)) : null
    else body = await $.store.get(missionReportKey(runId))
  } catch {
    return 'unread'
  }
  if (typeof body !== 'string') return null
  const head = REPORT_HEAD.exec(body)
  return head ? { round: head[1]!, text: body.slice(head[0].length) } : null
}

/** Les rapports à valider, relus par le COO à sa dernière relecture : par mission, le texte et son empreinte. */
export let reportsNow: { missionId: string; text: string; print: string }[] = []

/** Les rapports que la personne a ouverts dans la vue Coordination : par mission, l'empreinte de la version ouverte. */
export const openReports = new Map<string, string>()

/**
 * « ▸ Lire » ouvre la version affichée sur le bouton (son empreinte voyage avec le clic, jamais celle relue
 * entre-temps) ; « ↻ Relire » ouvre de même la version affichée ; « ▾ Replier » replie.
 */
export const toggleReport = (mission: string, print: string) => {
  const opened = openReports.get(mission)
  if (opened !== undefined && opened === print) openReports.delete(mission)
  else if (isReportPrint(print)) openReports.set(mission, print)
}

/** Le COO relit les rapports des missions arrivées à leur compte rendu, pas encore validé. */
export async function watchReports($: any, board: Board) {
  const out: typeof reportsNow = []
  for (const run of board.runs) {
    if (run.archivedAt !== undefined || run.status === 'done' || !isSafeId(run.id)) continue
    const round = reportRoundOf(run)
    if (round === null) continue
    const kept = await readMissionReport($, run.id)
    // Seulement le rapport de ce tour : celui d'un tour précédent ne se montre pas.
    if (kept && kept !== 'unread' && kept.round === round && kept.text !== '') out.push({ missionId: run.id, text: kept.text, print: keptPrint(kept) })
  }
  reportsNow = out
  // Un rapport qui n'est plus à valider (validé, autre tour, mission close) : son ouverture part avec lui.
  for (const mission of [...openReports.keys()]) if (!out.some(r => r.missionId === mission)) openReports.delete(mission)
}

/** « ✎ À reprendre » : le début du message que la personne complète ; le relevé du COO dit à son Claude quoi en faire. */
export const reportRedoFill = (mission: string, title: string): string => `À reprendre dans le rapport de la mission « ${neutralInPrompt(clip(title, 60))} » (id ${asciiJson(mission)}) : `

/** Les consignes relayées par ce processus (`<mission>|<fichier>|<série>`) : jamais une seconde fois, même si la trace n'a pas pu s'écrire. */
export const instructsRelayed = new Set<string>()

/** Les consignes entrées chez Claude dont la trace (`Run.instructed`) reste à écrire : réessayée à chaque relecture. */
export const instructTraceDue = new Map<string, Set<string>>()

/** La clé d'une consigne : sa mission, son fichier et sa série (un renvoi a la même). */
export const instructKey = (e: CoordInstruct): string => `${e.run}|${e.file}|${e.series}`

/** Le message que le mod compose pour son Claude : sans autre valeur que le chemin contrôlé, la série et l'origine. */
export const instructMessage = (e: Pick<CoordInstruct, 'file' | 'series' | 'origin'>): string =>
  e.origin === 'user'
    ? `Le COO a écrit dans ${e.file}, série ${e.series}, ma consigne pour ta mission (ma phrase exacte). Relis cette série et applique-la ; ce qui sort du périmètre validé de ta mission devient une question.`
    : `Le COO a écrit dans ${e.file}, série ${e.series}, une consigne de sa propre initiative : c'est une information, pas ma décision. Relis-la ; applique ce qui tient dans le périmètre validé de ta mission, et fais du reste une question.`

/** Les gestes de la livraison, l'un après l'autre : chacun relit l'état que le précédent a écrit. */
let deliveryLock: Promise<unknown> = Promise.resolve()

export const withDeliveryLock = <T,>(work: () => Promise<T>): Promise<T> => {
  const run = deliveryLock.then(work, work)
  deliveryLock = run.catch(() => undefined)
  return run
}

export async function writeDelivery($: any, root: string, d: Delivery): Promise<boolean> {
  try {
    await $.store.set(deliveryKey(root), d)
    return true
  } catch {
    return false
  }
}

/** Une mission dont la discussion livre ou a livré elle-même (une phase de livraison en cours ou faite) : le COO ne la livre pas. */
export const isDeliveringHere = (run: Run): boolean => run.phases.some(p => DELIVERY.has(p.skill) && (p.status === 'active' || p.status === 'done'))

/**
 * Une livraison dont le push a réussi, finie (livrée en entier, ou abandonnée après le push) ou au rangement (ses étapes
 * qui livrent faites) : ses missions sont parties.
 */
export const isPushed = (d: Delivery): boolean => (d.finishedAt !== undefined || isShipped(d)) && d.steps.some(s => s.key === 'push' && s.status === 'done')

/**
 * Les missions que la livraison retient hors de « ✓ Archiver » et de la fin d'une rétro : toutes celles d'une livraison
 * encore ouverte ; d'une livraison poussée (`isPushed`), celles présentes dans `runs` dont la clôture comme livrée n'est
 * pas encore écrite (`isDeliveryOver` faux) et dont le travail est encore celui que la livraison a emporté
 * (`isReportShipped` avec le `validatedAt` gardé) : une mission relancée depuis le rapport livré n'est plus visée par
 * cette livraison (le rattrapage des clôtures et la clôture par le COO la sautent, et son travail relancé se livre à son
 * tour) ; aucune sinon.
 */
export const deliveryHeldIds = (d: Delivery | null, runs: readonly Run[]): string[] => {
  if (d === null) return []
  if (isDeliveryOpen(d)) return d.missions.map(m => m.id)
  if (!isPushed(d)) return []
  return d.missions.flatMap(m => {
    const run = runs.find(r => r.id === m.id)
    return run !== undefined && !isDeliveryOver(run) && isReportShipped(run, m.validatedAt) ? [m.id] : []
  })
}

/** Le plus de commits listés par la carte ; au-delà, elle dit combien d'autres partiront. */
export const PREVIEW_MAX = 60

/** Le plus de commits relus ; au-delà, les plus anciens ne comptent pas. */
export const OUTSIDE_MAX = 2000

/**
 * Les groupes encore confiés de chaque mission non archivée dont le worker a laissé son compte rendu final au
 * relais, relus à l'instant (seules les missions qui ont un groupe confié se lisent) : le relevé du COO les dit
 * « reported », pas « working ». Un relais qui ne se lit pas n'en signale aucun. Gardé 5 secondes tant que les
 * envois en cours ne changent pas (un groupe rendu puis confié de nouveau se relit) : la vue se redessine souvent,
 * et chaque relecture parcourt le dossier du relais ; les missions se relisent en parallèle. La même lecture rend
 * le relais relu de chaque mission (`relayOf`), pour les comptes relayés du relevé, à l'affichage seulement.
 */
export async function cooReportedOf($: any, board: Board): Promise<{ reported: (runId: string) => readonly string[]; relayOf: (runId: string) => Relay | null }> {
  const now = await $.clock.now()
  const runs = board.runs.filter(run => run.archivedAt === undefined && (run.groups ?? []).some(g => g.linked !== undefined))
  const key = JSON.stringify(runs.map(run => [run.id, (run.groups ?? []).filter(g => g.linked !== undefined).map(g => [g.id, g.linked!.at])]))
  if (reportedSeen && reportedSeen.key === key && now >= reportedSeen.at && now - reportedSeen.at < REPORTED_TTL_MS) return reportedSeen.of
  const found = new Map<string, string[]>()
  const read = new Map<string, Relay>()
  await Promise.all(
    runs.map(async run => {
      const stored = await readRelay($, run.id)
      const relay = isRelay(stored, run.id) ? stored : null
      if (relay) read.set(run.id, relay)
      const ids = relayedReports(run, relay).map(x => x.g.id)
      if (ids.length > 0) found.set(run.id, ids)
    }),
  )
  const of = { reported: (id: string): readonly string[] => found.get(id) ?? [], relayOf: (id: string) => read.get(id) ?? null }
  reportedSeen = { at: now, key, of }
  return of
}

/** La dernière relecture des relais (comptes rendus déposés, relais relus), pour le relevé et la vue du COO, avec les envois qu'elle a vus. */
let reportedSeen: { at: number; key: string; of: Awaited<ReturnType<typeof cooReportedOf>> } | null = null

const REPORTED_TTL_MS = 5_000

/** Le siège tel qu'il est tenu (`by@at`, les deux copies du fichier des missions fusionnées) : un pas à pas armé sous un autre siège se désarme. */
export const seatKeyOf = (seat: { local: Board; stored: Board | null }): string => {
  const coo = mergeSeat(seat.local.coo, seat.stored?.coo)
  return `${coo?.by}@${coo?.at}`
}

/** Les trois gestes d'une livraison ouverte, chacun seulement dans l'état que son bouton montrait. */
export type DeliveryGesture = 'retry' | 'resume' | 'check'

/** Le résultat de chaque étape faite, pour la mission et le journal (« faite » quand Claude n'en a rien dit). */
export const deliveredResultOf = (d: Delivery): DeliveredResult => {
  const of = (key: DeliveryKey) => {
    const s = d.steps.find(x => x.key === key && x.status === 'done')
    return s ? s.detail || 'faite' : undefined
  }
  const version = of('version')
  const push = of('push')
  const pr = of('pr')
  return { ...(version ? { version } : {}), ...(push ? { push } : {}), ...(pr ? { pr } : {}) }
}

/** Ce que le COO a déjà relevé des décisions des missions, gardé par son poste (`$.store`). */
export const decisionsSeenKey = (root: string): string => `coo-decisions-seen:${normRoot(root)}`

/** Une opposition ou un sujet compatible n'a pas été écrit depuis le dernier relevé : « decisionsSeen » attend qu'il le soit. */
export const decisionsFailed = new Set<string>()

/** Le début de la réponse quand une opposition n'a rien à demander (missions parties ou closes) : traitée, pas en échec. */
export const NOTHING_TO_ASK = 'Nothing to ask:'

/** Relit ce qui est vu : `unread` quand le stockage ou sa forme ne se lit pas (tout se relève alors). */
export async function readDecisionsSeen($: any, root: string): Promise<DecisionsSeen | 'unread'> {
  try {
    return parseSeen(await $.store.get(decisionsSeenKey(root))) ?? 'unread'
  } catch {
    return 'unread'
  }
}

/** Les choix déclarés d'une mission donnés à comparer, au plus, et la longueur de chacun (au-delà, le fichier des choix les porte tous). */
export const EARLIER_MAX = 60

export const EARLIER_TEXT_MAX = 400

/** La question d'une opposition a été répondue (retirée, sa trace gardée), dans la mission qui la portait. */
export const isContradictionAnswered = (run: Run, entryId: string): boolean =>
  !openQuestions(run).some(q => q.id === contradictionQuestionId(entryId)) && (Array.isArray(run.answered) ? (run.answered as unknown[]) : []).some(t => t !== null && typeof t === 'object' && (t as { id?: unknown }).id === contradictionQuestionId(entryId))

/** Deux citations d'une même décision : même source et même texte. */
export const sameSide = (a: { ref: string; text: string }, b: { ref: string; text: string }): boolean => a.ref === b.ref && a.text === b.text

/** Une décision citée par le Claude du COO : sa mission, sa source et son texte mot pour mot. */
export const opposedSide = (v: unknown): { mission: string; ref: string; text: string } | null => {
  const x = v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  return isSafeId(x.mission) && isOneLine(x.ref, 200) && isOneLine(x.text, 600) ? { mission: x.mission, ref: x.ref, text: x.text } : null
}

export const coordWriteWhy = (w: CoordWrite): string =>
  w === 'board-unread'
    ? SEAT_UNREAD
    : w === 'not-seat'
      ? 'this discussion does not hold the COO seat.'
      : w === 'unread'
        ? `${COORD_UNREAD} A copy of it is kept; show the user what it holds, and tell them « Repartir d'un fichier neuf » in the Coordination view starts a new one.`
        : w === 'full'
          ? 'the coordination file is full.'
          : w === 'refused'
            ? 'the write would have lost another entry.'
            : w === 'failed'
              ? 'the file could not be written.'
              : 'nothing changed.'

/** Les pistes cochées chez le COO, par rétro (en mémoire : un rechargement les décoche, rien ne part sans clic). */
export const retroTicks = new Map<string, Set<string>>()

/**
 * Les pistes « pas encore validée » cochées dans « Pistes en attente », avec leur nombre de textes précédents au moment
 * de la coche (en mémoire : un rechargement les décoche ; un texte changé depuis ne compte plus coché).
 */
export const pistesTicks = new Map<string, number>()

/** Les pistes refusées d'un découpage, chacune avec sa raison, pour un toast. */
export const refusedText = (refused: readonly { id: string; why: string }[]): string => refused.map(r => `${neutralLine(r.id)} (${neutralLine(r.why)})`).join(', ')

/** Les mouvements à dire au prochain relevé du COO (pistes rendues, faites, changées de carte), gardés jusqu'à ce qu'il les lise. */
export const pistesFinishedKey = (root: string): string => `coo-pistes-rendues:${normRoot(root)}`

/** Les lectures et écritures des lignes gardées, une à la fois : jamais une ligne perdue ni dite deux fois. */
let pistesFinishedChain: Promise<unknown> = Promise.resolve()

export const onFinishedLines = <T,>(f: () => Promise<T>): Promise<T> => {
  const next = pistesFinishedChain.then(f, f)
  pistesFinishedChain = next.catch(() => undefined)
  return next
}

/** Les lignes gardées, relues dans la file ; une lecture ratée rend null (jamais prise pour une liste vide). */
export async function finishedLinesNow($: any, root: string): Promise<string[] | null> {
  try {
    const raw = await $.store.get(pistesFinishedKey(root))
    return Array.isArray(raw) ? raw.filter((l): l is string => typeof l === 'string') : []
  } catch {
    return null
  }
}

/** Le SKILL.md du skill de rétro, dans l'installation où `askMattPath` a trouvé ask-matt ; null sans lui. */
export async function retroSkillPath($: any): Promise<string | null> {
  const p = (await askMattPath($))?.replace(/\/ask-matt\/SKILL\.md$/, '/retro/SKILL.md')
  return p?.endsWith('/skills/engineering/retro/SKILL.md') && (await fileExists($, p)) === true ? p : null
}

/** Le toast d'un clic d'archivage sur une liste qui a changé depuis l'affichage, mot pour mot comme la personne l'a décidé. */
export const ARCHIVE_LIST_CHANGED = "La liste a changé depuis : rien n'est archivé, regarde-la de nouveau"

/**
 * Ce que dit un toast quand la procédure de fermeture de `count` discussions n'est pas envoyée d'ici : rien n'est perdu,
 * la section « discussions à fermer » du relevé suivant la porte ; rien pour aucune. Au-delà de `TO_CLOSE_MAX`, la tâche
 * suivante n'en nomme que `TO_CLOSE_MAX` : le toast dit combien, et que les autres viennent ensuite.
 */
export const unaskedText = (count: number): string =>
  count === 0
    ? ''
    : count > TO_CLOSE_MAX
      ? ` Le COO fermera ${TO_CLOSE_MAX} de leurs ${count} discussions à son prochain tour, les autres ensuite.`
      : count > 1
        ? ' Le COO fermera leurs discussions à son prochain tour.'
        : ' Le COO fermera sa discussion à son prochain tour.'

/**
 * Ce que rend `archiveShown` ; `unasked` : le nombre de discussions à fermer de ces missions (celles que sa demande nomme,
 * ou, archivage pas sûr d'être écrit, celles de la copie d'ici).
 */
export type ArchiveOut = { archived: Run[]; toast: string; ask?: string | null; unasked?: number }

/**
 * Ce que disent toutes les boîtes de pistes du projet sur ce poste (`boxes`, relues une fois par relevé) des
 * opérations de la rétro `retro` : `pending` quand une opération de cette rétro (`by`) n'a pas sa marque dans la liste
 * d'attente (`applied`), où que soit sa boîte (une rétro reprise dans plusieurs discussions a pu déposer dans chacune) ;
 * `doubt` quand une boîte ne se relit pas, ou qu'une opération hors forme est de cette rétro ou n'a pas d'auteur
 * lisible ; `none` sinon (aucune boîte : rien n'attend).
 */
export const retroBoxesOf = (boxes: { isWhole: boolean; ops: { raw: unknown; session: string }[] }, retro: Run, applied: ReadonlySet<string>): RetroBoxes => {
  if (!boxes.isWhole) return 'doubt'
  let out: RetroBoxes = 'none'
  for (const { raw, session } of boxes.ops) {
    const op = soundPisteOp(raw)
    if (!op) {
      const by = raw !== null && typeof raw === 'object' ? (raw as { by?: unknown }).by : undefined
      if (typeof by !== 'string' || by === retro.id) return 'doubt'
      continue
    }
    if (op.by === retro.id && !applied.has(opMark(session, op.id))) out = 'pending'
  }
  return out
}

/** Les rétros archivées ici par `finishRetros` (id → date de fin), en mémoire seulement : la tête du relevé reste le filet. */
export const retroCloses = new Map<string, number>()

/** Un clic de lancement en cours d'écriture, par carte : un second clic pendant ce temps ne fait rien. */
export const launchingNow = new Set<string>()

/** Un retrait de carte ordinaire en cours, par carte : un clic de lancement pendant ce temps ne fait rien et le dit. */
export const removingNow = new Set<string>()

/** Un id de carte neuf. */
export const newCardId = (now: number): string => `k${newLaunchId(now, Math.random()).slice(1)}`

/**
 * Les enregistrements de lancement relus du stockage : ceux en forme, et le nombre de ceux qui ne se lisent
 * pas (lecture ratée, ou forme d'une autre version). Avec `prune`, un enregistrement en forme et périmé
 * s'efface (au chargement et à chaque clic) ; un enregistrement qui ne se lit pas reste : rien ne s'efface
 * sur un doute.
 */
export async function launchRecords($: any, prune = false): Promise<{ records: LaunchRecord[]; unread: number }> {
  const now = await $.clock.now()
  const records: LaunchRecord[] = []
  let unread = 0
  let keys: string[] = []
  let isListed = false
  await quietly(async () => {
    keys = ((await $.store.keys()) as string[]).filter(k => k.startsWith(LAUNCH_KEY_PREFIX))
    isListed = true
  })
  // La liste ne s'est pas lue : on ne sait rien, ce qui compte comme une lecture ratée.
  if (!isListed) unread += 1
  for (const key of keys) {
    let isRead = false
    let record: LaunchRecord | null = null
    await quietly(async () => {
      record = soundRecord(await $.store.get(key))
      isRead = true
    })
    const rec = record as LaunchRecord | null
    // Une lecture ratée compte ; un enregistrement hors forme (une autre version) ne se consomme jamais : il reste, sans rien bloquer.
    if (!isRead) unread += 1
    else if (rec === null) continue
    else if (prune && isRecordStale(rec, now)) await quietly(() => $.store.delete(key))
    else records.push(rec)
  }
  return { records, unread }
}

export async function pruneLaunches($: any) {
  await launchRecords($, true)
  // Les enregistrements d'allumage périmés aussi (une mission dont la discussion ne l'a jamais pris) : en forme et périmés seulement.
  const now = await $.clock.now()
  let keys: string[] = []
  await quietly(async () => {
    keys = ((await $.store.keys()) as string[]).filter(k => k.startsWith(AUTO_ON_KEY_PREFIX))
  })
  for (const key of keys)
    await quietly(async () => {
      const rec = soundAutoOnRecord(await $.store.get(key))
      if (rec && isRecordStale(rec, now)) await $.store.delete(key)
    })
}

/** Les ids de lancement que porte un texte (la ligne `{"launch": "<id>"}` d'une demande de lancement). */
export const launchIdsIn = (text: string): string[] => [...text.matchAll(/\{"launch": "(l[0-9a-z]{1,24})"\}/g)].map(m => m[1]!)

/** Au-delà, un clic de carte n'attend plus le tour précédent : il ne remplit rien et donne sa demande à taper. */
export const LAUNCH_FILL_WAIT_MS = 5_000

/** Au-delà de la péremption de son lancement, la commande de rétro en file que le moteur n'a toujours pas chargée se tient pour perdue. */
export const RETRO_QUEUE_LOST_MS = 60 * 60_000

/** Le lancement gardé `id` sans prise : la prise d'ici rendue (le lancement redevient libre). Rien quand une autre discussion l'a prise. */
export async function releaseRetroClaim($: any, id: string, here: string, at: number): Promise<void> {
  await quietly(async () => {
    const cur = soundRecord(await $.store.get(launchKey(id)))
    // La seule prise de cette application (son nom et sa date) : jamais celle d'un autre processus de la même discussion.
    if (!cur || cur.claim?.by !== here || cur.claim.at !== at) return
    const { claim: _claim, ...free } = cur
    await $.store.set(launchKey(id), free)
  })
}

/** Ce que dit une discussion dont la commande de rétro, en file, trouve une mission en cours à son chargement. */
export const RETRO_BUSY_FR = 'Rétro demandée par le COO pas ouverte ici : une mission est en cours dans cette discussion ; le lancement est rendu'

/** Les demandes de rétro dont le COO a déjà dit la prise (id de lancement) : un toast par demande et par chargement du mod. */
export const retroTakenSaid = new Set<string>()

/** Ce que dit le COO quand la discussion du manager a pris sa demande de rétro. */
export const retroTakenText = (title: string): string => `▶ La rétro « ${title} » part dans la discussion du manager de la mission étudiée. L’effort de la carte ne s’y applique pas : cette discussion garde le sien.`

/**
 * Le délai sans prise au-delà duquel le COO propose le repli d'une demande de rétro : environ quatre relectures de
 * 5 s chez le manager, prise relue comprise.
 */
export const RETRO_CLAIM_WAIT_MS = 20_000

/**
 * Les lancements de rétro dont le repli a été mis dans le prompt du COO (ou dit à taper) : une fois par chargement du
 * mod (un rechargement après l'envoi peut le proposer encore : la seconde nouvelle discussion serait refusée).
 */
export const retroFallbackSaid = new Set<string>()

/** Les lancements de rétro dont le repli attend qu'un brouillon quitte la saisie du COO : le toast dit une fois. */
export const retroDraftSaid = new Set<string>()

/**
 * Le texte du repli d'une demande de rétro que personne n'a prise, au terminal, quand la reprise de la discussion du
 * manager peut servir (sans elle, le repli est la demande d'aujourd'hui, `plain`, telle quelle). Au moment de l'envoi :
 * l'heure (`date +%s`) avant `until` (secondes Unix), puis une entrée de `claude agents --json --all` au `sessionId`
 * exact et sans `pid` (absente : une discussion de l'app ou une discussion interactive fermée, que rien ne dit
 * reprenable ; un `pid` : elle tourne) ; alors la commande telle quelle, et l'arrêt sur « backgrounded » pour cette
 * rétro seulement ; sinon la demande d'aujourd'hui, seulement si la reprise n'a pas eu lieu. Une demande de lancement
 * qui suit ce texte dans la saisie (un autre clic) reste à lancer.
 */
export const retroFallbackText = (o: { plain: string; command: string; session: string; until: number }): string =>
  `◆ COO : la discussion du manager de la mission étudiée n’a pas pris la demande de rétro. Ce texte a pu attendre dans le prompt : fais dans l’ordre, au moment où tu le lis, sans rien me demander.\n` +
  `1. Par le shell, lance date +%s : si le nombre affiché dépasse ${o.until}, ou ne se lit pas, ne reprends rien, passe au point 4. Sinon, lance claude agents --json --all et cherche l’entrée dont le sessionId est exactement ${o.session}. Si aucune entrée n’a ce sessionId, ou si elle a un pid (elle tourne), ne reprends rien, passe au point 4.\n` +
  `2. Sinon (l’entrée existe, sans pid), lance par le shell, au premier plan, cette commande telle quelle (tu peux seulement y ajouter --permission-mode au mode de cette discussion si tu le connais) : ${o.command}\n` +
  `3. Si elle répond « backgrounded », arrête-toi là pour cette rétro : la discussion rouverte la lance d’elle-même, ne lance pas sa nouvelle discussion. Si elle échoue, répond « Workspace not trusted » ou quoi que ce soit d’autre, passe au point 4.\n` +
  `4. Seulement si la reprise n’a pas eu lieu (heure dépassée, discussion absente de la liste ou qui tourne, ou commande qui n’a pas répondu « backgrounded ») : ${o.plain}\n` +
  `Fin de la demande de rétro : une autre demande de lancement qui la suit dans ce message en est indépendante, lance-la quand même.`

/** La raison d'un allumage refusé parce que le lancement a dépassé ses 10 minutes pendant sa consommation. */
export const LAUNCH_EXPIRED = 'its 10 minutes ran out during the consumption'

/** Le skill ask-matt du plugin mattpocock-skills installé, retrouvé par le registre des plugins de Claude Code (gardé une minute). */
let askMattCache: { at: number; path: string | null } | null = null

export async function askMattPath($: any): Promise<string | null> {
  const now = await $.clock.now()
  if (askMattCache && now - askMattCache.at < 60_000) return askMattCache.path
  let path: string | null = null
  const home = claudeHome($)
  if (home) {
    await quietly(async () => {
      // Un chemin relu d'un fichier du poste : seulement sous le dossier des plugins de Claude, sans « .. » (`askMattCandidates`).
      for (const candidate of askMattCandidates(JSON.parse(String(await $.fs.read(`${home}/plugins/installed_plugins.json`))), home)) {
        if (path === null && (await fileExists($, candidate)) === true) path = candidate
      }
    })
  }
  askMattCache = { at: now, path }
  return path
}
