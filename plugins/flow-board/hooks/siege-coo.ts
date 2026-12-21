/**
 * Le siège du COO et ses fichiers, sortis de `register.tsx` : le siège tenu par une discussion, la feuille de
 * route, le réglage « revue de sécurité » du projet, le fichier de coordination, la table des numéros courts,
 * la surveillance de nuit et la part des gestes de nuit qui ne dépend que de ces fichiers. Ce qui emploie un
 * module en cycle avec `register.tsx` (`coo.ts`, `cards-store.ts`…) y reste ; ce module ne l'importe pas.
 */

import { read, atom } from 'claude-code'
import type { Board, Run } from '../types'
import { CODE_SKILLS } from './catalog.ts'
import { inFlightElsewhere, isDeliveryOver, isReportShipped, projectUnits } from './model.ts'
import { isRelay, relayForGroup } from './relay.ts'
import { activeRun, isTime, normRoot } from './basics.ts'
import { relayFileSlug } from './closing.ts'
import { type Delivery, isDeliveryOpen, parseDelivery } from './delivery.ts'
import { claimName, markState } from './named-mark.ts'
import { type NumberRead, type NumberTable, parseNumberTable } from './numbers.ts'
import { type RoadmapSeen } from './roadmap.ts'
import { type SecuritySettingRead, type SecurityStored, parseSecuritySetting, securitySettingRecord } from './security-setting.ts'
import { type RoadmapTitles } from './titles.ts'
import { COORD_MAX, type CoordClose, type CoordEntry, type CoordNight, type CoordRead, NIGHT_ENTRY_ACTS, liveEntries, parseCoordination, soundApplied } from './coordination.ts'
import { type NightLogLine, type NightRead, type NightRefusal, type NightStop, appendNightLog, nightLogOf, nightResultsText, parseNight, parseNightLog, parseNightResults } from './night.ts'
import { SEAT_UNREAD, seatState } from './seat.ts'
import type { InFlightNote } from './decoupage.ts'
import { SELF, claudeHome, isBoardOf, peekStored, quietly, sameRoot, sessionRoot } from './socle-session.ts'
import { isSettingMissing, readRelay } from './relais-choix.ts'

const boardAtom = atom({ plugin: 'flow-board', key: 'board' } as const, null)

/** Le skill qui fait d'une discussion le COO du projet. */
export const COO_SKILL = `${SELF}:coo`

/** Le skill qui allume la surveillance de nuit, tapé par la personne dans la discussion du COO. */
export const NIGHT_SKILL = `${SELF}:nuit`

/**
 * Une écriture du siège : prise (siège libre ou déjà ici), reprise (« ↻ Reprendre ici »), rafraîchissement, reprise d'un
 * siège libéré au nom d'ici par une version d'avant (`own`), prise neuve au même id quand l'arrêt de la nuit a raté à la fin
 * de la discussion (`renew`). Rien ne le libère : il reste à sa discussion.
 */
export type SeatWrite = 'take' | 'retake' | 'refresh' | 'own' | 'renew'

/**
 * Ce que Claude lit avec chaque message d'une discussion qui a demandé le siège du COO, d'après le siège
 * relu à l'instant (`isRead` : la relecture a réussi) ; rien dans une discussion qui porte une mission.
 */
export const seatContext = (board: Board, here: string, now: number, isRead: boolean): string | null => {
  if (board.delegate || board.cooHere === undefined || activeRun(board)) return null
  if (!isRead) return `COO seat (flow-board): the missions file could not be read, so the seat is unknown. Write nothing as COO until it reads again, and tell the user: « ${SEAT_UNREAD} »`
  if (seatState(board.coo, here, now) === 'mine') return 'COO seat (flow-board): held by this discussion. You are the COO of this project: follow the /flow-board:coo instructions.'
  return 'COO seat (flow-board): NOT held by this discussion (another discussion holds it, it is free, or this discussion was cleared). Write nothing as COO: no roadmap, no coordination entry, no relayed decision, no launch. Tell the user that « ↻ Reprendre ici » in the band takes the seat back.'
}

/**
 * « ↻ Reprendre ici » relance le skill du COO avec cet argument (ses consignes reviennent à Claude) : son
 * tour, reconnu à `prompt.submit` même mis en file derrière un tour long, arme la reprise, que le
 * chargement du skill consomme.
 */
export const RETAKE_ARG = 'reprendre'

/**
 * Le délai avant chacune des deux relectures du siège qu'on vient de prendre : une prise presque
 * simultanée d'une autre discussion, écrite ou réécrite (`pull` la réécrit aussitôt quand le fichier l'a
 * perdue), y est alors arrivée.
 */
export const SEAT_SETTLE_MS = 1500

/** La demande du siège du COO gardée par discussion (`$.store`) : retrouvée après un redémarrage (`--continue`). */
export const cooHereKey = (session: string): string => `coo-here:${session}`

export const cooHereChecked = new Set<string>()

/** Les discussions dont la marque « nommée par flow-board » a déjà été posée ou vérifiée au chargement, dans ce processus. */
const namedChecked = new Set<string>()

/**
 * Au chargement : une discussion dont le tableau montre une mission titrée née chez elle reçoit sa marque si elle ne
 * l'a pas (`claimName` ne réécrit jamais une marque déjà là) ; une fois par discussion et par processus, une fois la
 * marque posée ou lue présente (une lecture ratée se refait à la relecture suivante), à partir de la première
 * relecture qui montre une telle mission (une relecture qui n'en montre pas encore, le fichier pas encore rattrapé,
 * laisse revérifier à la suivante, sans rien lire du magasin). Jamais dans un worker.
 */
export async function markNamedOnLoad($: any) {
  const board: Board | null = await read($, boardAtom)
  const session = board?.session
  if (!board || board.delegate || !session || namedChecked.has(session)) return
  const titled = board.runs.find(r => r.bornIn === session && r.isTitled)
  if (!titled) return
  // Vérifiée une fois la marque posée (ou déjà là, de ce titre ou d'un autre) : une lecture ratée se refait à la relecture suivante.
  if ((await claimName($, session, titled.title, await $.clock.now())) || (await markState($, session)) === 'present') namedChecked.add(session)
}

/** Garde la demande du siège de cette discussion, pour la retrouver après un redémarrage. */
export async function keepCooHere($: any, here: string) {
  cooHereChecked.add(here)
  await quietly(() => $.store.set(cooHereKey(here), true))
}

/**
 * Le nom des fichiers d'un projet sur ce poste : un nom lisible et l'empreinte de sa racine, casse
 * comprise, pour que deux projets aux noms voisins (ou qui ne diffèrent que par la casse) ne partagent rien.
 */
export const coordinationName = (root: string): string => {
  const norm = normRoot(root)
  const slug = norm.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(-60) || 'sans-projet'
  let hash = 0x811c9dc5
  for (const ch of norm) hash = Math.imul(hash ^ (ch.codePointAt(0) ?? 0), 0x01000193) >>> 0
  return `${slug}-${hash.toString(16).padStart(8, '0')}`
}

/** Le fichier du poste où le mod garde la feuille de route d'un projet : où elle vit, les entrées vues ; null sans dossier de Claude. */
export function roadmapStatePath($: any, root: string): string | null {
  const home = claudeHome($)
  return home ? `${home}/flow-board/coordination/${coordinationName(root)}.feuille-de-route.json` : null
}

export const roadmapStoreKey = (root: string): string => `coo-roadmap:${normRoot(root)}`

/**
 * Ce que le mod garde de la feuille de route d'un projet : le choix de la personne, les entrées vues, la date du relevé
 * unique de l'existant (`gleanedAt`) et celle de la fin de la demande unique pour les discussions des missions archivées
 * sans marque (`unmarkedAt`, son repère : posé, la demande ne revient jamais), et les titres que le COO a écrits pour les
 * entrées « À reprendre » (`titles`, chacun lié à l'empreinte du texte pour lequel il a été écrit).
 */
export type RoadmapState = { where?: 'repo' | 'poste'; seen: RoadmapSeen; gleanedAt?: number; unmarkedAt?: number; titles?: RoadmapTitles }

/**
 * La racine du dépôt comme clé, sans la casse : un worktree peut voir `c:/proj` quand son dépôt principal
 * voit `C:/proj` (le fichier des missions compare aussi ses racines sans la casse).
 */
const securityRootKey = (root: string): string => normRoot(root).toLowerCase()

/**
 * Le dossier du réglage : `.claude` du dossier personnel de la personne, `USERPROFILE` puis `HOME` (l'ordre de
 * Claude Code sous Windows, et de `claudeDir`), chaque variable lue à part ; null quand aucune ne se lit (le
 * réglage vaut alors « activée » et le clic refuse).
 */
export async function securityHome($: any): Promise<string | null> {
  // `$.env.get` veut un nom littéral : chaque variable a son appel, et une variable qui lève n'emporte pas l'autre.
  const env = async (read: () => Promise<unknown>): Promise<string | undefined> => {
    try {
      const value = await read()
      return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
    } catch {
      return undefined
    }
  }
  const home = (await env(() => $.env.get('USERPROFILE'))) ?? (await env(() => $.env.get('HOME')))
  const dir = home?.replace(/\\/g, '/').replace(/\/+$/, '')
  return dir ? `${dir}/.claude` : null
}

/**
 * Le fichier du réglage d'un projet, sous `<dossier>/flow-board/coordination/` et nommé par `coordinationName`
 * de la racine sans la casse (son empreinte diffère donc de celle de la feuille de route).
 */
const securitySettingPath = (dir: string, root: string): string => `${dir}/flow-board/coordination/${coordinationName(securityRootKey(root))}.revue-securite.json`

/** La racine du dépôt principal, clé du réglage ; null pour un projet hors git, `error` quand le moteur ne répond pas. */
export async function mainRepoRoot($: any): Promise<string | null | 'error'> {
  try {
    const root = String((await $.session.repo())?.root ?? '')
    return root === '' ? null : root
  } catch {
    return 'error'
  }
}

/**
 * Le réglage lu à l'instant, la racine qui le porte (absente quand le moteur ne dit pas le dépôt) et son fichier
 * (absent quand le dossier personnel ne se lit pas : une lecture ratée). Jamais d'écriture.
 */
export async function loadSecuritySetting($: any): Promise<SecuritySettingRead & { root?: string; path?: string }> {
  const root = await mainRepoRoot($)
  if (root === 'error') return { review: 'unread', why: 'read' }
  if (root === null) return { review: 'unread', why: 'repo' }
  const dir = await securityHome($)
  if (dir === null) return { review: 'unread', why: 'read', root }
  const path = securitySettingPath(dir, root)
  let stored: SecurityStored
  try {
    stored = { kind: 'text', text: String(await $.fs.read(path)) }
  } catch {
    if (!(await isSettingMissing($, dir, path))) return { review: 'unread', why: 'read', root }
    stored = { kind: 'absent' }
  }
  return { ...parseSecuritySetting(stored, other => sameRoot(other, root)), root, path }
}

/** Les écritures du réglage, une à la fois. */
let securitySaveChain: Promise<unknown> = Promise.resolve()

/**
 * Le clic de la bascule : relit le réglage et pose l'état visé (celui que montrait le libellé, inversé). Une
 * lecture qui lève refuse sans rien écrire ; un texte hors forme est d'abord copié à côté (jamais effacé) ;
 * un réglage déjà dans l'état visé ne s'écrit pas. Rend le toast à montrer, à texte fixe.
 */
function toggleSecuritySetting($: any, to: 'on' | 'off'): Promise<string> {
  const run = async (): Promise<string> => {
    const loaded = await loadSecuritySetting($)
    const root = loaded.root
    const path = loaded.path
    // Un projet hors git n'a pas de clé : son réglage ne se garde pas, et la revue y reste activée.
    if (loaded.review === 'unread' && loaded.why === 'repo') return '⛨ Ce projet n’a pas de dépôt git : son réglage ne se garde pas, la revue de sécurité y reste activée.'
    if (root === undefined || path === undefined || (loaded.review === 'unread' && loaded.why !== 'form')) return '⛨ Le réglage de la revue de sécurité ne se lit pas : rien n’est changé, réessaie.'
    if (loaded.review === to) return to === 'on' ? '⛨ La revue de sécurité est déjà activée pour ce projet : rien n’est changé.' : '⛨ La revue de sécurité est déjà désactivée pour ce projet : rien n’est changé.'
    // L'état que garde un échec : celui qu'on montrait (une lecture hors forme se montre activée).
    const kept = loaded.review === 'off' ? '⛨ Réglage non enregistré : la revue de sécurité reste désactivée.' : '⛨ Réglage non enregistré : la revue de sécurité reste activée.'
    const now = await $.clock.now()
    if (loaded.review === 'unread' && loaded.why === 'form') {
      try {
        // Une copie déjà là sous ce nom (même milliseconde) n'est jamais écrasée : un suffixe la distingue.
        let aside = `${path}.illisible-${now}`
        for (let n = 2; await $.fs.exists(aside); n++) {
          if (n > 20) return kept
          aside = `${path}.illisible-${now}-${n}`
        }
        await $.fs.write(aside, loaded.text)
      } catch {
        return kept
      }
    }
    const record = securitySettingRecord(normRoot(root), to, now)
    try {
      await $.fs.write(path, JSON.stringify(record))
    } catch {
      return kept
    }
    return to === 'on' ? '⛨ Revue de sécurité activée pour ce projet, sur ce poste.' : '⛨ Revue de sécurité désactivée pour ce projet, sur ce poste.'
  }
  const next = securitySaveChain.then(run, run)
  securitySaveChain = next.catch(() => undefined)
  return next
}

/** Le geste de la bascule, d'où qu'il vienne (vue du COO, ligne de sécurité d'un groupe ou du lot). */
export async function securityToggle($: any, to: 'on' | 'off') {
  let text = '⛨ Le réglage de la revue de sécurité ne se lit pas : rien n’est changé, réessaie.'
  try {
    text = await toggleSecuritySetting($, to)
  } catch {
    // Le toast par défaut le dit ; rien ne remonte au bouton.
  }
  $.ui.toast(text)
  $.ui.invalidate('ui.render')
}

/** Le fichier existe-t-il ? null quand la question n'a pas de réponse. */
export async function fileExists($: any, path: string): Promise<boolean | null> {
  try {
    return Boolean(await $.fs.exists(path))
  } catch {
    return null
  }
}

/**
 * Les copies de l'état gardé mises de côté (B8), jamais effacées : les fichiers `.illisible-<date>` à côté
 * de son fichier du poste, ou les clés `…:illisible:<date>` de `$.store` sans dossier de Claude. Une lecture
 * ratée ne rend rien (aucune ligne fausse) et ne bloque rien.
 */
export async function roadmapAsides($: any, root: string): Promise<string[]> {
  try {
    const path = roadmapStatePath($, root)
    if (path) {
      const cut = path.lastIndexOf('/')
      const dir = path.slice(0, cut)
      const prefix = `${path.slice(cut + 1)}.illisible-`
      const names = ((await $.fs.list(dir)) as { name?: unknown }[]).map(x => x?.name).filter((n): n is string => typeof n === 'string' && n.startsWith(prefix))
      return names.sort().map(n => `${dir}/${n}`)
    }
    const prefix = `${roadmapStoreKey(root)}:illisible:`
    return ((await $.store.keys()) as unknown[]).filter((k): k is string => typeof k === 'string' && k.startsWith(prefix)).sort()
  } catch {
    return []
  }
}

/** Envoie une demande au Claude du COO (l'appelant a vérifié que Claude est au repos) et dit quand elle n'entre pas (`missed`, « reclique » par défaut). */
export function submitCooAsk($: any, text: string, missed = '◆ La demande n’est pas partie : reclique.') {
  void (async () => {
    let isIn = false
    await quietly(async () => {
      const r = await $.prompt.submit({ text })
      isIn = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
    })
    if (!isIn) $.ui.toast(missed)
  })()
}

/** Le fichier de coordination d'un projet sur ce poste ; null sans dossier de Claude (`$.store` alors). */
export function coordinationPath($: any, root: string): string | null {
  const home = claudeHome($)
  return home ? `${home}/flow-board/coordination/${coordinationName(root)}.json` : null
}

export const coordinationStoreKey = (root: string): string => `coo-coordination:${normRoot(root)}`

/** La raison d'une lecture ratée du fichier de coordination (rien ne dit alors qu'il existe). */
export const READ_FAILED = 'the file could not be read'

/** Relit le fichier de coordination ; `unread` quand la lecture rate ou que le texte ne se lit pas comme le fichier de ce projet. */
export async function readCoordination($: any, root: string): Promise<CoordRead & { text?: string }> {
  let text: string
  try {
    const path = coordinationPath($, root)
    if (path) {
      if (!(await $.fs.exists(path))) return { state: 'absent' }
      text = String(await $.fs.read(path))
    } else {
      const raw = await $.store.get(coordinationStoreKey(root))
      if (raw === undefined || raw === null) return { state: 'absent' }
      text = JSON.stringify(raw)
    }
  } catch {
    return { state: 'unread', why: READ_FAILED }
  }
  return { ...parseCoordination(text, normRoot(root)), text }
}

/** Ce que le COO sait du fichier : sa lecture, la copie gardée d'un fichier illisible, le nombre d'entrées. */
export type CoordState = { state: CoordRead['state']; aside?: string; count: number }

/** La table d'un projet ; null sans dossier de Claude (`$.store` alors). */
export function numbersPath($: any, root: string): string | null {
  const home = claudeHome($)
  return home ? `${home}/flow-board/coordination/${coordinationName(root)}.numeros.json` : null
}

export const numbersStoreKey = (root: string): string => `coo-numbers:${normRoot(root)}`

/** Relit la table : absente, lue, lecture ratée, ou hors forme ; le texte relu va avec (copie de « Repartir d'une table neuve »). */
export async function readNumbers($: any, root: string): Promise<NumberRead & { text?: string }> {
  let text: string
  try {
    const path = numbersPath($, root)
    if (path) {
      // `exists` répond faux aussi sur un droit refusé : seule une absence que confirme le plus proche dossier listable sous celui de
      // Claude (le dossier de coordination peut ne pas exister encore) vaut table vide ; sinon, une lecture ratée (rien n'est réécrit).
      if (!(await $.fs.exists(path))) return (await isSettingMissing($, claudeHome($)!, path)) ? { state: 'absent' } : { state: 'unread' }
      text = String(await $.fs.read(path))
    } else {
      const raw = await $.store.get(numbersStoreKey(root))
      if (raw === undefined || raw === null) return { state: 'absent' }
      text = JSON.stringify(raw)
    }
  } catch {
    return { state: 'unread' }
  }
  const table = parseNumberTable(text, normRoot(root))
  return table ? { state: 'read', table, text } : { state: 'bad', text }
}

/** Écrit une table, sur le poste ou dans `$.store` ; false quand l'écriture rate. */
export async function putNumbers($: any, root: string, table: NumberTable): Promise<boolean> {
  try {
    const path = numbersPath($, root)
    if (path) await $.fs.write(path, JSON.stringify(table))
    else await $.store.set(numbersStoreKey(root), table)
    return true
  } catch {
    return false
  }
}

/** La table relue, telle que la mémoire la garde (sans le texte relu). */
export const numbersKept = (got: NumberRead): NumberRead => (got.state === 'read' ? { state: 'read', table: got.table } : { state: got.state })

/** Le fichier de la surveillance d'un projet ; null sans dossier de Claude (`$.store` alors). */
function nightPath($: any, root: string): string | null {
  const home = claudeHome($)
  return home ? `${home}/flow-board/coordination/${coordinationName(root)}.nuit.json` : null
}

const nightStoreKey = (root: string): string => `coo-night:${normRoot(root)}`

/** Le journal des gestes de la nuit d'un projet ; null sans dossier de Claude (`$.store` alors). */
function nightLogPath($: any, root: string): string | null {
  const home = claudeHome($)
  return home ? `${home}/flow-board/coordination/${coordinationName(root)}.nuit-journal.jsonl` : null
}

const nightLogStoreKey = (root: string): string => `coo-night-log:${normRoot(root)}`

/** Relit la surveillance du projet ; `unread` quand la lecture rate ou que le texte ne se lit pas. */
export async function readNight($: any, root: string): Promise<NightRead> {
  try {
    const path = nightPath($, root)
    if (path) {
      if (!(await $.fs.exists(path))) return { state: 'absent' }
      return parseNight(String(await $.fs.read(path)), normRoot(root))
    }
    const raw = await $.store.get(nightStoreKey(root))
    if (raw === undefined || raw === null) return { state: 'absent' }
    return parseNight(typeof raw === 'string' ? raw : JSON.stringify(raw), normRoot(root))
  } catch {
    return { state: 'unread', why: READ_FAILED }
  }
}

/** Les écritures de la surveillance et de son journal, une à la fois. */
let nightChain: Promise<unknown> = Promise.resolve()

/**
 * Le plus long qu'attend l'appelant d'une écriture de la surveillance (une lecture du moteur suspendue) : le
 * message de la personne entre, le clic répond. La file, elle, attend toujours l'écriture réelle : une écriture en
 * retard ne se pose jamais après une écriture demandée plus tard (un allumage en retard recouvrirait un arrêt).
 */
const NIGHT_WRITE_MS = 15_000

/** Une écriture de la surveillance, dans la file ; l'appelant reçoit `late` au-delà de `NIGHT_WRITE_MS`, sans que la file passe outre. */
export function nightQueued<T,>($: any, run: () => Promise<T>, late: T): Promise<T> {
  const real = nightChain.then(run, run)
  nightChain = real.catch(() => undefined)
  let timer: { cancel: () => void } | null = null
  const timeout = new Promise<T>(resolve => (timer = $.clock.after(NIGHT_WRITE_MS, () => resolve(late))))
  return Promise.race([real, timeout]).finally(() => (timer as { cancel: () => void } | null)?.cancel())
}

/** Écrit l'enregistrement, par le seul titulaire du siège (relu juste avant). */
export async function putNight($: any, root: string, value: unknown): Promise<boolean> {
  try {
    const path = nightPath($, root)
    if (path) await $.fs.write(path, JSON.stringify(value))
    else await $.store.set(nightStoreKey(root), value)
    return true
  } catch {
    return false
  }
}

/**
 * Ajoute une ligne au journal, par le mod du COO seul : relu d'abord ; illisible, rien ne s'écrit par-dessus
 * (rien ne se perd) ; borné, les plus anciennes lignes sortent. Rend `written`, `taken` (`isTaken` a vu une ligne
 * qui la rend inutile : rien d'écrit) ou `failed` (journal illisible, écriture ratée) : un texte non vide, à comparer.
 */
export function logNight($: any, root: string, line: NightLogLine, isTaken?: (lines: readonly string[]) => boolean): Promise<'written' | 'taken' | 'failed'> {
  const p = nightLogChain.then(() => logNightNow($, root, line, isTaken))
  nightLogChain = p.catch(() => 'failed')
  return p
}

/** Les écritures du journal, l'une après l'autre : deux lignes ajoutées en même temps ne s'écrasent pas. */
let nightLogChain: Promise<unknown> = Promise.resolve()

/** Le texte du journal tel qu'écrit (vide quand il n'existe pas) ; lève quand la lecture rate. */
export async function readNightLogText($: any, root: string): Promise<string> {
  const path = nightLogPath($, root)
  if (path) return (await $.fs.exists(path)) ? String(await $.fs.read(path)) : ''
  const raw = await $.store.get(nightLogStoreKey(root))
  return typeof raw === 'string' ? raw : ''
}

/** Ajoute la ligne au journal relu ; `isTaken` : une ligne déjà là qui la rend inutile (`taken`, rien d'écrit). */
async function logNightNow($: any, root: string, line: NightLogLine, isTaken?: (lines: readonly string[]) => boolean): Promise<'written' | 'taken' | 'failed'> {
  try {
    const path = nightLogPath($, root)
    const text = await readNightLogText($, root)
    const got = parseNightLog(text)
    if (got.state !== 'read') return 'failed'
    if (isTaken?.(got.lines)) return 'taken'
    const out = `${appendNightLog(got.lines, line).join('\n')}\n`
    if (path) await $.fs.write(path, out)
    else await $.store.set(nightLogStoreKey(root), out)
    return 'written'
  } catch {
    return 'failed'
  }
}

/** Le fichier des résultats des gestes de nuit d'une mission, à côté du fichier de coordination ; null sans dossier de Claude. */
function nightResultPath($: any, root: string, run: string): string | null {
  const home = claudeHome($)
  return home ? `${home}/flow-board/coordination/${coordinationName(root)}.nuit-resultats.${relayFileSlug(run)}.json` : null
}

const nightResultStoreKey = (root: string, run: string): string => `coo-night-result:${normRoot(root)}:${run}`

/** Relit les résultats des gestes de nuit d'une mission ; `unread` quand la lecture rate. */
export async function readNightResults($: any, root: string, run: string): Promise<ReturnType<typeof parseNightResults>> {
  try {
    const path = nightResultPath($, root, run)
    if (path) return parseNightResults((await $.fs.exists(path)) ? String(await $.fs.read(path)) : '', run)
    const raw = await $.store.get(nightResultStoreKey(root, run))
    return parseNightResults(typeof raw === 'string' ? raw : '', run)
  } catch {
    return { state: 'unread' }
  }
}

/** Les écritures des résultats, l'une après l'autre. */
let nightResultChain: Promise<unknown> = Promise.resolve()

/**
 * Écrit le résultat d'un geste de nuit, par le mod de la mission ; le premier résultat d'une entrée reste (un
 * rejeu ne le remplace pas), sauf un refus de l'app venu après l'envoi (`isOver`) ; un fichier illisible n'est
 * jamais réécrit. Rend faux quand rien ne s'est écrit.
 */
export function writeNightResult($: any, root: string, run: string, entry: CoordNight, result: string, why: string, isOver = false): Promise<boolean> {
  const go = async (): Promise<boolean> => {
    const got = await readNightResults($, root, run)
    if (got.state !== 'read') return false
    if (!isOver && got.results.some(r => r.entry === entry.id)) return true
    const text = nightResultsText(run, got.results, { entry: entry.id, watch: entry.watch, at: await $.clock.now(), act: entry.act, ...(entry.group !== undefined ? { group: entry.group } : {}), result, why })
    try {
      const path = nightResultPath($, root, run)
      if (path) await $.fs.write(path, text)
      else await $.store.set(nightResultStoreKey(root, run), text)
      return true
    } catch {
      return false
    }
  }
  const p = nightResultChain.then(go, go)
  nightResultChain = p.catch(() => false)
  return p
}

/** Ce qu'un refus de la surveillance dit au Claude du COO. */
const NIGHT_REFUSALS: Record<NightRefusal, string> = {
  absent: 'no night watch is on',
  unread: 'the night watch could not be read (it counts as off)',
  'other-id': 'it does not name the night watch that is on',
  ended: 'the night watch is over (12 hours at most)',
  future: 'the night watch is dated in the future (it counts as off)',
  'seat-free': 'the COO seat is free',
  'seat-other': 'another discussion holds the COO seat',
  'seat-retaken': 'the COO seat was taken again since the night watch was switched on',
  'seat-stale': 'the COO discussion has not shown itself for more than 10 minutes',
}

/** Ce qu'un refus de la surveillance dit : le texte fixe de sa raison, jamais la valeur relue. */
export const shownNightRefusal = (why: NightRefusal): string => NIGHT_REFUSALS[why] ?? 'the night watch counts as off'

/** Les gestes de nuit que le Claude du COO peut demander : ceux d'une entrée `night`, la coupure de l'auto et la réouverture. */
export const NIGHT_ACTS_ASKED: readonly string[] = [...NIGHT_ENTRY_ACTS, 'cutAuto', 'reopen']

/**
 * Les réouvertures de cette discussion (`<surveillance>:<mission>`), même quand leur ligne n'a pas pu s'écrire au
 * journal : une seconde commande ne se donne jamais pour la même surveillance. Et les refus « pour le matin » déjà
 * notés : la relecture de 5 s ne relit pas le journal pour eux.
 */
export const reopenedHere = new Set<string>()

export const appRefusedHere = new Set<string>()

/** Ce que le journal note d'une réouverture que l'app ne laisse pas partir la nuit. */
export const NIGHT_APP_MORNING = 'refusé par l’app : pour le matin'

/** Ce que le journal de nuit note d'une réouverture refusée parce que la session de sa discussion tourne encore. */
export const NIGHT_RUNNING = 'sa session tourne encore : pour le matin'

/** Une réouverture déjà notée pour cette mission pendant cette surveillance ; `isAny` : refusée par l'app comprise. */
export const isReopenLogged = (lines: readonly NightLogLine[], mission: string, isAny: boolean): boolean =>
  lines.some(l => l.act === 'reopen' && l.mission === mission && (isAny || l.result === 'written'))

/** La réouverture de cette mission refusée pendant cette surveillance parce que sa session tournait encore. */
export const isRunningLogged = (lines: readonly NightLogLine[], mission: string): boolean =>
  lines.some(l => l.act === 'reopen' && l.mission === mission && l.result === 'refused' && l.why === NIGHT_RUNNING)

/** Les refus « sa session tourne encore » de cette discussion (`<surveillance>:<mission>`), même quand leur ligne n'a pas pu s'écrire. */
export const runningHere = new Set<string>()

/** Les lignes du journal de cette surveillance ; null quand il ne se lit pas. */
export async function nightLogLinesOf($: any, root: string, watch: string): Promise<NightLogLine[] | null> {
  try {
    const got = parseNightLog(await readNightLogText($, root))
    return got.state === 'read' ? nightLogOf(got.lines, watch) : null
  } catch {
    return null
  }
}

/** Ce que le journal dit d'un arrêt, selon sa cause. */
export const NIGHT_STOP_FR: Record<NightStop, string> = { person: 'message de la personne', button: 'clic « Arrêter »', ended: 'heure de fin', closed: 'discussion du COO fermée', clear: 'discussion du COO vidée (/clear)', gap: 'discussion du COO muette plus de 10 minutes (veille, plantage)' }

/**
 * Le dernier signe du worker de chaque groupe des missions `holders`, relu au relais (`nightDeadSince`) : seulement
 * pour un groupe qui a un signe sûr de fin, et la plus récente de ses dates relayées (fin, compte rendu, activité).
 */
export async function deadSinceOf($: any, board: Board, ids: readonly string[], isStrict = false): Promise<(mission: string, group: string) => number | undefined> {
  const holders = new Set(ids)
  const found = new Map<string, number>()
  for (const id of holders) {
    const run = board.runs.find(r => r.id === id)
    if (!run) continue
    // Strict (la vue) : un fichier de relais passé parce qu'il ne se lit pas cache peut-être une session relancée.
    const gaps = { count: 0 }
    const stored = await readRelay($, id, gaps).catch(() => null)
    if (isStrict && (stored === null || gaps.count > 0)) continue
    const relay = isRelay(stored, id) ? stored : null
    for (const g of run.groups ?? []) {
      const r = relayForGroup(relay, g, run.groups)
      // Un signe de fin (session finie ou compte rendu final), puis la plus récente activité relayée du groupe : un
      // worker qui travaille encore après son compte rendu, ou une session redémarrée, n'a pas fini.
      // Une dernière activité relayée sans date lisible : la session compte encore active (comme au relais), pas de signe.
      if (!r || (!isTime(r.endedAt) && !isTime(r.report?.at)) || (r.last !== undefined && !isTime(r.last.at))) continue
      let last: number | undefined
      for (const at of [r.endedAt, r.report?.at, r.at, r.last?.at]) if (isTime(at) && (last === undefined || at > last)) last = at
      if (last !== undefined) found.set(JSON.stringify([id, g.id]), last)
    }
  }
  return (mission, group) => found.get(JSON.stringify([mission, group]))
}

/** Le toast de « Arrêter ». */
export type NightStopOut = 'stopped' | 'none' | 'unread' | 'failed'

export const NIGHT_STOP_TOAST: Record<NightStopOut, string> = {
  stopped: '🌙 Surveillance de nuit arrêtée.',
  none: '🌙 Aucune surveillance de nuit allumée ici : rien n’est arrêté.',
  unread: '🌙 Surveillance de nuit illisible : elle vaut éteinte, rien n’est écrit par-dessus.',
  failed: '🌙 L’arrêt de la surveillance de nuit n’a pas pu s’écrire : reclique « Arrêter ».',
}

/** L'heure d'une date, comme la vue Coordination. */
export const hhmmOf = (at: number): string => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

/** Ce qu'une écriture du COO a donné. */
export type CoordWrite = 'ok' | 'none' | 'board-unread' | 'not-seat' | 'unread' | 'refused' | 'full' | 'failed'

/**
 * Une demande de clôture d'une livraison attend encore pour la mission : pas faite, et sur ce qui est parti (une
 * demande d'un rapport dont le travail a été relancé depuis ne compte pas : elle ne s'appliquera plus). Une seule
 * par mission : ni le rattrapage ni la fin d'une livraison n'en écrivent une deuxième.
 */
export const isDeliveryWaiting = (entries: readonly unknown[], run: Run): boolean =>
  liveEntries(entries, () => false).some(e => e.kind === 'close' && e.run === run.id && e.doneAt === undefined && e.delivered !== undefined && isReportShipped(run, e.report))

/**
 * Une demande de clôture appliquée à la mission : avec le résultat d'une livraison, sa
 * livraison n'a plus rien à clore (`isDeliveryOver` : close comme livrée, ou livrée puis reprise), ou la mission ne
 * porte plus le rapport que la livraison a emporté (un travail relancé depuis : la demande ne s'applique plus) ;
 * sans lui, elle est close.
 */
export const isCloseApplied = (run: Run, e: Pick<CoordClose, 'delivered' | 'report'>): boolean => (e.delivered ? isDeliveryOver(run) || !isReportShipped(run, e.report) : run.status === 'done')

/** Les missions d'une livraison encore ouverte, son rangement compris (`ArchiveScope.open`) : livrées, pas de « ✓ Archiver » tant qu'elle n'est pas finie. */
export async function archiveOpenOf($: any, board: Board): Promise<Set<string>> {
  const d = await readDelivery($, board.root ?? '')
  // Dans le doute (l'état de la livraison illisible), toutes les missions du board.
  if (d === 'unread') return new Set(board.runs.map(r => r.id))
  return new Set(d && isDeliveryOpen(d) ? d.missions.map(m => m.id) : [])
}

/** Une demande de clôture qui ne s'applique plus : sa mission, relue dans `runs`, est archivée ou close comme elle le demande. */
export const isCloseOver = (runs: readonly Run[], e: CoordClose): boolean => {
  const run = runs.find(r => r.id === e.run)
  return run !== undefined && (run.archivedAt !== undefined || isCloseApplied(run, e))
}

/** Les entrées déjà appliquées pour une mission, gardées dans le stockage de la discussion du manager ; effacées avec la mission. */
export const appliedKey = (runId: string): string => `coo-applied:${runId}`

export async function readApplied($: any, runId: string): Promise<Set<string> | null> {
  try {
    return new Set(soundApplied(await $.store.get(appliedKey(runId))))
  } catch {
    return null
  }
}

export async function noteApplied($: any, runId: string, id: string): Promise<boolean> {
  try {
    const before = soundApplied(await $.store.get(appliedKey(runId)))
    await $.store.set(appliedKey(runId), [...before.filter(x => x !== id), id].slice(-COORD_MAX))
    return true
  } catch {
    return false
  }
}

/**
 * Ce que le manager a relu du fichier de coordination à la dernière relecture : `unread` tant qu'il ne
 * se lit pas (rien ne s'applique, aucune consigne n'est levée, l'auto ne lance rien), sinon ses
 * entrées vivantes. Null avant la première relecture.
 */
export type CoordSeen = { state: 'unread'; isThere?: boolean } | { state: 'read'; entries: CoordEntry[]; raw: unknown[] }

/** Les messages envoyés par le mod à son Claude (vague, relais, sélection), comptés : une relecture n'en envoie qu'un. */
export let modSends = 0

export async function modSubmit($: any, payload: { text: string }) {
  modSends += 1
  return $.prompt.submit(payload)
}

/**
 * Les fichiers que les autres missions non archivées vont encore toucher (leurs groupes pas encore partis
 * ou en cours, leurs lots), calculés au moment du découpage et jamais gardés : 40 au plus, sans doublon.
 */
export const otherMissionFiles = (board: Board | null, runId: string): string[] => {
  if (!board) return []
  const out: string[] = []
  for (const u of projectUnits(board)) {
    if (u.run === runId) continue
    for (const z of u.zones) if (!out.includes(z.raw) && out.length < 40) out.push(z.raw)
  }
  return out
}

/**
 * Les groupes en cours des autres missions, pour la consigne d'un skill de code seulement : sur le board
 * en mémoire, relu toutes les 5 s (pas de relecture juste avant : une consigne n'est pas un lancement) ;
 * dans un worktree dont le board n'est pas celui du dépôt principal, plus les missions du fichier de ce
 * dépôt, relu sans écriture (illisible, il ne compte pas).
 */
export async function inFlightFor($: any, skill: string, runId: string): Promise<InFlightNote | null> {
  if (!CODE_SKILLS.has(skill)) return null
  const board: Board | null = await read($, boardAtom)
  if (!board) return null
  const here = await sessionRoot($)
  let repoRoot = ''
  await quietly(async () => {
    repoRoot = String((await $.session.repo())?.root ?? '')
  })
  let runs = board.runs
  if (repoRoot !== '' && !sameRoot(board.root, repoRoot)) {
    const main = await peekStored($, repoRoot)
    const stored = main.value
    if (!main.isUnread && isBoardOf(stored, repoRoot)) runs = [...runs, ...stored.runs.filter(r => !runs.some(x => x.id === r.id))]
  }
  const groups = inFlightElsewhere({ ...board, runs }, runId)
  return groups.length > 0 ? { groups, isInWorktree: repoRoot !== '' && here !== '' && !sameRoot(repoRoot, here) } : null
}

/** La livraison du projet, gardée par le poste du COO (`$.store`) : une seule à la fois. */
export const deliveryKey = (root: string): string => `coo-delivery:${normRoot(root)}`

/** Relit la livraison gardée : null sans livraison, `unread` quand elle ne se lit pas (rien ne part alors). */
export async function readDelivery($: any, root: string): Promise<Delivery | null | 'unread'> {
  try {
    const raw = await $.store.get(deliveryKey(root))
    if (raw === undefined || raw === null) return null
    return parseDelivery(raw) ?? 'unread'
  } catch {
    return 'unread'
  }
}
