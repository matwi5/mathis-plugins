/**
 * Le relais des workers et le fichier des choix déjà déclarés, sortis de `register.tsx` : le dossier du relais
 * (`relayDirOpt` ; son motif, `relayReportsPattern`, reste dans `register.tsx`), la lecture et l'écriture des entrées du relais
 * (`readRelay`, `writeOwnEntry`, `pullRelay`), le compte rendu donné par son chemin (`readReportPath`), la
 * référence du manager écrite pour ses workers, et l'écriture du fichier des choix d'une mission. Les gestes
 * qui orchestrent le relais (`relayTool`, `depositCall`, le dépôt du manager) restent dans `register.tsx`, qui
 * importe ce module ; ce module ne l'importe pas.
 */

import { read, update, atom } from 'claude-code'
import type { Board, Relay, RelayEntry, RelayEntryFile, Run } from '../types'
import { type MainRef, decidedFileText, latestRelayEntry, mainRefFileName, mergeRelay, newestMainRef, parseMainRef, parseRelayEntryFile, relayEntryFileName, reportFileName, workerStopToNotify } from './relay.ts'
import { activeRun, normRoot, isAwayGroup } from './basics.ts'
import { relayFileSlug, tempDirForm } from './closing.ts'
import { claudeHome, quietly, sessionRoot } from './socle-session.ts'

const relayAtom = atom({ plugin: 'flow-board', key: 'relay' } as const, null)

export const runSlug = relayFileSlug

/** Le dossier du relais, absolu, pour les chemins que l'outil nomme au manager (`relayedReportsText`) ; rien quand le dossier de Claude est inconnu. */
export function relayDirOpt($: any): { relayDir?: string } {
  const home = claudeHome($)
  return home ? { relayDir: `${home}/flow-board/relais` } : {}
}

export function relayPath($: any, runId: string): string | null {
  const home = claudeHome($)
  const slug = runSlug(runId)
  return home && slug ? `${home}/flow-board/relais/${slug}.json` : null
}

/** Le compte rendu entier d'un worker, à côté du relais ; écrit par lui seul, ou, pour un worker sans outil flow, par le manager sous un nom de dépôt (`managerReportSession`). */
export function reportPath($: any, runId: string, session: string): string | null {
  const home = claudeHome($)
  return home && runSlug(runId) && relayFileSlug(session) ? `${home}/flow-board/relais/${reportFileName(runId, session)}` : null
}

/** La référence du moment du manager, à côté du relais ; écrite par lui seul. */
export function mainRefPath($: any, runId: string): string | null {
  const home = claudeHome($)
  return home && runSlug(runId) ? `${home}/flow-board/relais/${mainRefFileName(runId)}` : null
}

/** Sa clé de `$.store`, quand le fichier est hors d'atteinte. */
export const mainRefKey = (runId: string): string => `relay-main:${runId}`

/** Le plus long compte rendu qu'un worker donne par son chemin (`reportPath`), en signes, et la taille du fichier, en octets. */
const REPORT_PATH_MAX = 200_000

const REPORT_PATH_BYTES = 800_000

/**
 * Les dossiers d'où un worker peut donner son compte rendu par son chemin : son worktree (une racine
 * `<dépôt>/.claude/worktrees/<nom>`, jamais le dossier du projet) et son dossier temporaire
 * (`CLAUDE_JOB_DIR`, en forme) ; chacun résolu (liens suivis), tel que le disque le nomme, et encore en
 * forme une fois résolu (jamais la racine d'un disque ; un worktree résolu reste un worktree).
 */
async function reportRoots($: any): Promise<string[]> {
  const isWorktree = (dir: string): boolean => /\/\.claude\/worktrees\/[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/i.test(dir)
  const roots: { dir: string; isWorktree: boolean }[] = []
  const root = normRoot(await sessionRoot($))
  if (isWorktree(root)) roots.push({ dir: root, isWorktree: true })
  let job: unknown
  try {
    job = await $.env.get('CLAUDE_JOB_DIR')
  } catch {
    job = undefined
  }
  const jobDir = typeof job === 'string' ? tempDirForm(job.trim()) : null
  if (jobDir) roots.push({ dir: jobDir, isWorktree: false })
  const real: string[] = []
  for (const r of roots) {
    try {
      const stat = await $.fs.stat(r.dir, { resolve: true })
      const resolved = stat?.kind === 'dir' && typeof stat.realPath === 'string' ? tempDirForm(stat.realPath) : null
      if (resolved && (!r.isWorktree || isWorktree(resolved))) real.push(resolved)
    } catch {
      // Un dossier qui ne se résout pas n'ouvre rien.
    }
  }
  return real
}

/** Le worktree noté d'un groupe, seule racine d'un dépôt du manager : résolu, un dossier, et encore un worktree une fois résolu. */
async function reportRoot($: any, worktree: string): Promise<string[]> {
  try {
    const stat = await $.fs.stat(worktree, { resolve: true })
    const resolved = stat?.kind === 'dir' && typeof stat.realPath === 'string' ? tempDirForm(stat.realPath) : null
    // Résolu, il reste ce même worktree : le dossier des worktrees du dépôt, résolu lui aussi, suivi du nom noté, à la casse
    // près (un lien vers le worktree d'un autre groupe, d'un autre dépôt ou d'un nom qui ne diffère que par la casse ne vaut pas).
    const parent = await $.fs.stat(worktree.slice(0, worktree.lastIndexOf('/')), { resolve: true })
    const parentReal = parent?.kind === 'dir' && typeof parent.realPath === 'string' ? tempDirForm(parent.realPath) : null
    return resolved && parentReal && resolved === `${parentReal}/${worktree.split('/').pop()}` ? [resolved] : []
  } catch {
    return []
  }
}

/**
 * Le compte rendu d'un worker donné par le chemin de son fichier (`reportPath`), lu une fois : un
 * chemin absolu, un fichier ordinaire `.md` ou `.txt` (le nom donné comme le nom résolu), sous son
 * worktree ou son dossier temporaire (`CLAUDE_JOB_DIR`) une fois résolu (liens suivis, puis vérifié :
 * casse comprise), sans segment en `.` sous ce dossier, 800 000 octets et 200 000 signes au plus, pas
 * vide, et le même fichier relu après la lecture (même chemin résolu, pas un lien, même taille et même
 * date). Un lien physique garde son propre nom : la garde par le chemin résolu ne le voit pas (un
 * fichier du même compte). Rend son texte, ou la raison du refus, en mots, sans le chemin. `worktree` : pour un
 * dépôt du manager (depot-manager.ts), la seule racine, le worktree noté du groupe, résolu et encore un worktree ;
 * `{ roots }` : les seules racines, déjà résolues par l'appelant (le rapport de la mission du manager, `managerReportRoot`).
 */
export async function readReportPath($: any, raw: unknown, worktree?: string | { roots: readonly string[] }): Promise<{ text: string; real: string } | { why: string }> {
  if (typeof raw !== 'string' || raw.trim() === '' || raw.length > 1000) return { why: 'not a path' }
  const path = raw.trim().replace(/\\/g, '/')
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(path) || !/^(?:\/(?!\/)|[A-Za-z]:\/)/.test(path)) return { why: 'not an absolute path' }
  const isText = (p: string): boolean => /\.(?:md|txt)$/i.test(p)
  if (!isText(path)) return { why: 'only a .md or .txt file is read' }
  let before: { kind?: unknown; size?: unknown; mtimeMs?: unknown; realPath?: unknown } | undefined
  try {
    before = await $.fs.stat(path, { resolve: true })
  } catch {
    return { why: 'no such file' }
  }
  const real = typeof before?.realPath === 'string' ? before.realPath.replace(/\\/g, '/') : ''
  if (before?.kind !== 'file' || real === '') return { why: 'not a regular file' }
  const roots = (worktree === undefined ? await reportRoots($) : typeof worktree === 'string' ? await reportRoot($, worktree) : worktree.roots).filter(r => real.startsWith(`${r}/`))
  if (roots.length === 0) return { why: worktree === undefined ? 'outside your worktree and your temporary folder (CLAUDE_JOB_DIR)' : typeof worktree === 'string' ? 'outside the worktree noted for this send of the group' : 'outside your temporary folder (CLAUDE_JOB_DIR)' }
  // Un dossier temporaire sous le worktree : il suffit qu'une des deux racines accepte le chemin.
  if (roots.every(r => real.slice(r.length + 1).split('/').some(part => part.startsWith('.')))) return { why: 'under a hidden folder or a hidden file' }
  // Un lien au nom en .md qui mène à un fichier d'un autre type : refusé comme ce fichier, une fois sous une racine
  // (avant, la réponse dirait le type d'un fichier hors des racines).
  if (!isText(real)) return { why: 'only a .md or .txt file is read' }
  if (typeof before.size !== 'number') return { why: 'its size could not be read' }
  if (before.size > REPORT_PATH_BYTES) return { why: `over ${REPORT_PATH_MAX} characters` }
  let text = ''
  try {
    text = String(await $.fs.read(real))
    // Relu après la lecture : le même fichier, pas un lien posé entre-temps, ni changé.
    const after = await $.fs.stat(real, { resolve: true })
    const again = typeof after?.realPath === 'string' ? after.realPath.replace(/\\/g, '/') : ''
    if (after?.kind !== 'file' || after.isLink === true || again !== real || after.size !== before.size || after.mtimeMs !== before.mtimeMs) return { why: 'the file changed while it was read' }
  } catch {
    return { why: 'the file could not be read' }
  }
  if (text.length > REPORT_PATH_MAX) return { why: `over ${REPORT_PATH_MAX} characters` }
  if (text.trim() === '') return { why: 'the file is empty' }
  return { text, real }
}

export const DEPOSIT_BUSY_MS = 60_000

/**
 * Les missions dont la demande de référence est close depuis le démarrage de ce processus, le dernier
 * rechargement (`session.start` la vide) ou la dernière reprise ici (qui en retire la mission) : la référence
 * écrite, une plus récente en place, un refus (cette discussion ne la porte pas), ou trois tentatives ratées
 * (`mainRefFailures`). Tant qu'une mission portée ici avec des groupes confiés n'y est pas, chaque tour demande à
 * Claude de l'envoyer (`mainRefAsk`).
 */
export const mainRefWritten = new Set<string>()

/** Les tentatives ratées (fichier des missions illisible, aucune copie écrite) par mission, depuis le démarrage. */
export const mainRefFailures = new Map<string, number>()

/**
 * La référence « [ref] » de cette discussion, par mission, que ce processus a écrite à côté du relais (réponse
 * « written ») depuis son démarrage, son dernier rechargement ou /clear (`session.start` la vide) et la dernière
 * reprise ici : la demande de lancement la donne au lieu de faire rappeler ListAgents. Seulement en mémoire : le
 * moteur ne donne pas la référence à un mod, et après un redémarrage elle a pu changer.
 */
export const mainRefKnown = new Map<string, string>()

/** Au-delà de ce nombre de tentatives ratées, la demande s'arrête : chaque reprise recite les comptes rendus. */
export const MAIN_REF_TRIES = 3

/** Le plus long qu'attend une écriture de la référence du manager (deux copies et la relecture des missions). */
export const MAIN_REF_WRITE_MS = 15_000

export type MainRefOutcome = 'written' | 'older' | 'failed' | 'refused' | 'unread'

/**
 * La référence du manager écrite à côté du relais : la plus récente du fichier et de `$.store`, chacune
 * bornée (`parseMainRef`) ; null quand aucune ne se lit.
 */
export async function readMainRef($: any, runId: string): Promise<MainRef | null> {
  // Une date au-delà de l'heure d'ici plus la marge ne se lit pas : elle refuserait à jamais les plus récentes.
  const now = await $.clock.now()
  let fromFile: MainRef | null = null
  const path = mainRefPath($, runId)
  if (path) {
    try {
      if (await $.fs.exists(path)) fromFile = parseMainRef(JSON.parse(String(await $.fs.read(path))), runId, now)
    } catch {
      // Fichier hors d'atteinte ou abîmé : la copie de `$.store` reste.
    }
  }
  let fromStore: MainRef | null = null
  try {
    fromStore = parseMainRef(await $.store.get(mainRefKey(runId)), runId, now)
  } catch {
    // Stockage hors d'atteinte : la copie du fichier reste.
  }
  return newestMainRef(fromFile, fromStore)
}

export function decidedPath($: any, runId: string): string | null {
  const home = claudeHome($)
  const slug = runSlug(runId)
  return home && slug ? `${home}/flow-board/choix/${slug}.md` : null
}

/** Le dernier texte écrit par fichier : rien n'est réécrit quand la liste n'a pas bougé. */
const decidedWritten = new Map<string, string>()

/**
 * Réécrit le fichier des choix de la mission active, s'il a changé. Rend son chemin quand il est à
 * jour, null sinon (pas de mission, fichier hors d'atteinte) : une consigne ne cite alors pas le chemin.
 */
export async function writeDecidedFile($: any, board: Board | null): Promise<string | null> {
  const run = board ? activeRun(board) : null
  const path = run ? decidedPath($, run.id) : null
  if (!run || !path) return null
  const relay: Relay | null = await read($, relayAtom)
  const text = decidedFileText(run, relay?.run === run.id ? relay : null)
  if (decidedWritten.get(path) === text) return path
  try {
    await $.fs.write(path, text)
    decidedWritten.set(path, text)
    return path
  } catch {
    // Fichier hors d'atteinte : les consignes donnent alors la liste des choix.
    return null
  }
}

/** Les comptes rendus du relais déjà cités en entier dans cette discussion (vidé à sa fin, `session.end`, /clear compris, et perdu au redémarrage : ils le sont de nouveau). */
export const seenReports = new Set<string>()

export const relayKey = (runId: string): string => `relay:${runId}`

/** Le fichier de l'entrée d'un worker, à côté du relais ; écrit par lui seul. */
export function relayEntryPath($: any, runId: string, session: string): string | null {
  const home = claudeHome($)
  return home && runSlug(runId) && relayFileSlug(session) ? `${home}/flow-board/relais/${relayEntryFileName(runId, session)}` : null
}

/** Sa clé de `$.store`, quand le fichier est hors d'atteinte. */
export const relayEntryKey = (runId: string, session: string): string => `relay:${runId}:${session}`

/** Les fichiers d'entrée des sessions d'une mission, trouvés dans le dossier du relais ; `gaps` compte un dossier qui ne se liste pas. */
export async function relayEntryFilesOf($: any, runId: string, gaps?: { count: number }): Promise<string[]> {
  const sample = relayEntryPath($, runId, 'x')
  if (!sample) return []
  const dir = sample.slice(0, sample.lastIndexOf('/'))
  const prefix = `${relayFileSlug(runId)}.`
  try {
    // Un dossier jamais créé (le relais vit sous `$.store`) n'a aucun fichier : ce n'est pas une liste qui ne se lit pas ;
    // mais `exists` répond aussi faux sur un droit refusé : seul un dossier que son parent ne liste pas est absent.
    if (gaps && !(await $.fs.exists(dir))) {
      const home = claudeHome($)
      if (!home || !(await isSettingMissing($, home, dir))) gaps.count++
      return []
    }
    const names = ((await $.fs.list(dir)) as { name: string }[]).map(x => x.name)
    return names.filter(n => n.startsWith(prefix) && n.endsWith('.entry.json')).map(n => `${dir}/${n}`)
  } catch {
    if (gaps) gaps.count++
    return []
  }
}

/** Les clés de `$.store` des entrées des sessions d'une mission ; `gaps` compte une liste qui ne se lit pas. */
export async function relayEntryKeysOf($: any, runId: string, gaps?: { count: number }): Promise<string[]> {
  try {
    return ((await $.store.keys()) as string[]).filter(k => k.startsWith(`${relayKey(runId)}:`))
  } catch {
    if (gaps) gaps.count++
    return []
  }
}

/** Ce qu'une lecture a trouvé : rien, une valeur, ou un contenu présent qui ne se lit pas (jamais réécrit). */
type Found = { state: 'absent' } | { state: 'unreadable' } | { state: 'read'; value: unknown }

/** Un fichier JSON : absent, lu, ou illisible (en pleine écriture, abîmé) ; null quand le disque est hors d'atteinte. */
export async function readJsonFile($: any, path: string): Promise<Found | null> {
  let text: string
  try {
    if (!(await $.fs.exists(path))) return { state: 'absent' }
    text = String(await $.fs.read(path))
  } catch {
    return null
  }
  try {
    return { state: 'read', value: JSON.parse(text) }
  } catch {
    return { state: 'unreadable' }
  }
}

/** L'ancien relais commun d'une mission (le fichier, sinon `$.store`) : lu seulement, plus jamais réécrit. */
async function readSharedRelay($: any, runId: string, gaps?: { count: number }): Promise<Found> {
  const path = relayPath($, runId)
  const found = path ? await readJsonFile($, path) : null
  if (found) return found
  // Un fichier dont la lecture a levé n'est pas une absence : la copie du magasin peut être plus ancienne.
  if (path && gaps) gaps.count++
  try {
    const value = await $.store.get(relayKey(runId))
    return value === undefined ? { state: 'absent' } : { state: 'read', value }
  } catch {
    return { state: 'absent' }
  }
}

/**
 * Le relais d'une mission, pour le manager : l'ancien fichier commun et le fichier de
 * chaque session (puis leurs clés de `$.store`), réunis par `mergeRelay` ; un fichier qui ne se lit
 * pas est passé, jamais réécrit, et compté dans `gaps` quand il est donné (comme une liste qui ne se lit pas). Rien quand aucune source ne se lit.
 */
export async function readRelay($: any, runId: string, gaps?: { count: number }): Promise<unknown> {
  const shared = await readSharedRelay($, runId, gaps)
  if (gaps && shared.state === 'unreadable') gaps.count++
  const own: unknown[] = []
  // Une entrée hors forme compte aussi : `mergeRelay` la passerait comme absente.
  const keep = (value: unknown) => {
    own.push(value)
    if (gaps && parseRelayEntryFile(value, runId) === null) gaps.count++
  }
  for (const path of await relayEntryFilesOf($, runId, gaps)) {
    const found = await readJsonFile($, path)
    if (found?.state === 'read') keep(found.value)
    else if (gaps && (found === null || found.state === 'unreadable')) gaps.count++
  }
  for (const key of await relayEntryKeysOf($, runId, gaps)) {
    try {
      keep(await $.store.get(key))
    } catch {
      if (gaps) gaps.count++
    }
  }
  return mergeRelay(runId, shared.state === 'read' ? shared.value : undefined, own) ?? undefined
}

/**
 * L'entrée de cette session, telle qu'elle l'a laissée : la plus récente de son fichier, de sa clé de
 * `$.store` et de l'ancien relais commun (une session lancée avant le fichier par session). Son fichier
 * ou sa clé présents mais illisibles, ou une lecture ratée, arrêtent l'écriture : ils ne sont jamais
 * réécrits, et la réponse le dit. L'ancien relais commun, lui, n'est jamais réécrit du tout.
 */
export async function readOwnEntry($: any, runId: string, session: string): Promise<{ entry: RelayEntry | undefined } | { why: string }> {
  const candidates: RelayEntry[] = []
  const path = relayEntryPath($, runId, session)
  if (path) {
    const file = await readJsonFile($, path)
    // Une lecture ratée n'est pas une absence : l'entrée gardée là ne serait plus qu'à réécrire de zéro.
    if (file === null) return { why: 'its own relay file could not be read: nothing overwritten' }
    if (file.state === 'unreadable') return { why: 'its own relay file exists but does not read (cut or damaged): nothing overwritten' }
    if (file.state === 'read') {
      const read = parseRelayEntryFile(file.value, runId)
      if (!read || read.session !== session) return { why: 'its own relay file exists but is not an entry of this session: nothing overwritten' }
      candidates.push(read.entry)
    }
  }
  let stored: unknown
  let isStoreRead = true
  try {
    stored = await $.store.get(relayEntryKey(runId, session))
  } catch {
    isStoreRead = false
  }
  if (!isStoreRead) return { why: 'its own relay entry in the store could not be read: nothing overwritten' }
  if (stored !== undefined) {
    const read = parseRelayEntryFile(stored, runId)
    if (!read || read.session !== session) return { why: 'its own relay entry in the store is not an entry of this session: nothing overwritten' }
    candidates.push(read.entry)
  }
  // Une session lancée avant le fichier par session part de son entrée dans l'ancien relais commun.
  // Illisible, ce fichier n'est ni réécrit ni montré : la session part d'une entrée neuve, la sienne.
  if (candidates.length === 0) {
    const shared = await readSharedRelay($, runId)
    const old = shared.state === 'read' ? mergeRelay(runId, shared.value, [])?.sessions[session] : undefined
    if (old) candidates.push(old)
  }
  return { entry: latestRelayEntry(candidates) }
}

/** Écrit l'entrée de cette session, son fichier, sinon sa clé de `$.store` ; rend où, ou null quand rien n'a pu s'écrire. */
export async function writeOwnEntry($: any, file: RelayEntryFile): Promise<'file' | 'store' | null> {
  const path = relayEntryPath($, file.run, file.session)
  if (path) {
    try {
      await $.fs.write(path, JSON.stringify(file))
      return 'file'
    } catch {
      // Repli sur `$.store`.
    }
  }
  try {
    await $.store.set(relayEntryKey(file.run, file.session), file)
    return 'store'
  } catch {
    return null
  }
}

/**
 * Ce qu'un signal est devenu au relais : gardé (ou déjà là), ou pas gardé, avec la raison ; `isFinal` : le
 * renvoyer tel quel ne servirait à rien ou recompterait ; `isReview` : un refus de la revue de l'appel (ses bogues ou ses autres comptes) ; `isSecurity` : un refus de sa revue de sécurité (un compte de sécurité gardé illisible) ;
 * `isRepeated` : la revue de l'appel était déjà reçue (`isRepeatedReview`), laissée de côté, le reste de l'appel traité.
 */
export type RelayOutcome =
  | { isKept: true; note?: string; closed?: string[]; isRepeated?: true }
  | { isKept: false; why: string; isFinal?: true; isReview?: true; isSecurity?: true; isRepeated?: true }

/**
 * Dans le manager : relit le relais de la mission active quand un groupe est confié, ou reparti chez son worker (le
 * guet de son silence en dépend), et notifie les arrêts de worker (`notifyWorkerStops`).
 */
export async function pullRelay($: any, board: Board) {
  const run = activeRun(board)
  const isWatching = run?.groups?.some(isAwayGroup) ?? false
  const before: Relay | null = await read($, relayAtom)
  const gaps = { count: 0 }
  const stored = run && isWatching ? await readRelay($, run.id, gaps) : undefined
  // Comment s'est passée cette lecture, pour le guet des workers silencieux (`watchSilentWorkers`), avant tout retour.
  relayReadNow = run && isWatching ? { run: run.id, gaps: gaps.count, isAbsent: stored === undefined } : null
  const next = stored !== null && typeof stored === 'object' && (stored as Relay).run === run?.id ? (stored as Relay) : null
  if (JSON.stringify(next) === JSON.stringify(before)) return
  await update($, relayAtom, () => next)
  // Avant le fichier des choix : une écriture qui lève ne doit pas taire un arrêt (la relecture suivante, inchangée, ne le redirait pas).
  if (run && next) await quietly(() => notifyWorkerStops($, run, next))
  await writeDecidedFile($, board)
  $.ui.invalidate('ui.render')
}

/** Le board réduit à la mission active ici : seule la discussion qui le porte notifie ce qu'une fusion lui fait. */
export const carried = (board: Board): Board => ({ ...board, runs: board.runs.filter(r => r.id === board.activeId) })

/**
 * Après une lecture ratée, le fichier du réglage est-il vraiment absent ? Seul ce cas vaut « jamais réglé ».
 * `$.fs.exists` répond faux aussi sur un droit refusé ou un dossier devenu fichier, et la forme de l'erreur
 * n'est pas documentée : on liste le dossier le plus proche qui se liste, sans remonter au-dessus du dossier du
 * réglage (`dir`), et l'absent est celui que ce dossier ne contient pas. Présent mais illisible, ou aucun dossier
 * listable : pas absent (une lecture ratée, qui vaut « activée »).
 */
export async function isSettingMissing($: any, dir: string, path: string): Promise<boolean> {
  if (!path.startsWith(`${dir}/`)) return false
  const parts = path.split('/')
  for (let at = parts.length - 1; at > dir.split('/').length - 1; at--) {
    const parent = parts.slice(0, at).join('/')
    let names: string[]
    try {
      names = ((await $.fs.list(parent)) as { name: string }[]).map(x => x.name)
    } catch {
      continue
    }
    return !names.includes(parts[at]!)
  }
  return false
}

/**
 * Lève les notifications du mode auto sur le poste (`$.ui.notify`), au texte fixé (`autoNotices`) :
 * un échec (pas de canal, pas de terminal, discussion qui se ferme) ne bloque rien.
 */
export async function notifyAll($: any, texts: readonly string[]) {
  for (const text of texts) await quietly(() => $.ui.notify(text))
}

/** Les arrêts de worker déjà notifiés ici (mission, groupe et date de la note), en mémoire du mod. */
const notifiedStops = new Set<string>()

/**
 * Chez le manager, à la relecture du relais : chaque groupe confié (ou reparti chez son worker) dont le dernier signal du worker est une note
 * d'arrêt (`workerStopToNotify` de relay.ts) lève une notification du poste au texte de la note, une seule fois par date de note (après
 * `/reload-plugins`, une note encore là peut l'être une fois de plus). Sans terminal (app desktop), la notification
 * n'a pas de surface : la ligne du groupe reste le signal.
 */
async function notifyWorkerStops($: any, run: Run, relay: Relay): Promise<void> {
  for (const g of run.groups ?? []) {
    const stop = workerStopToNotify(run, g, relay)
    if (stop === null) continue
    const key = [run.id, g.id, stop.at].join(':')
    if (notifiedStops.has(key)) continue
    notifiedStops.add(key)
    await notifyAll($, [stop.text])
  }
}

/** La dernière lecture du relais par `pullRelay` : sa mission, ses sources illisibles, et s'il n'y avait aucun relais. */
export let relayReadNow: { run: string; gaps: number; isAbsent: boolean } | null = null

/**
 * Le dossier d'où le manager donne le rapport de la mission par son chemin (`{"reportPath"}` sans `group`, pendant
 * le compte rendu) : son seul dossier temporaire, `CLAUDE_JOB_DIR`, en forme, résolu (liens suivis) et encore en forme,
 * jamais le dossier de configuration de Claude Code (`claudeHome`) ni celui qui le contient (le dossier de
 * l'utilisateur), ni un dossier au-dessus d'eux, ni le dossier du tableau de bord (`<claudeHome>/flow-board`) ou un dossier dessous : le fichier du rapport gardé (`writeMissionReport`) n'y est jamais
 * lisible. Sans racine (pas de `CLAUDE_JOB_DIR`, hors forme, introuvable, le dossier de Claude Code inconnu, ou une racine
 * refusée) : la raison, qui nomme la cause. Les chemins se comparent sans la casse (un volume qui l'ignore, comme celui du
 * Mac, écrit `Flow-Board` pour `flow-board`) : une comparaison qui refuse plus, jamais moins. Ne lève jamais.
 * Invariant : un chemin de compte rendu reçu par l'outil flow n'ouvre jamais un fichier hors des racines que le mod
 * calcule lui-même, résolues.
 */
async function managerReportRoot($: any): Promise<string | { why: string }> {
  const unusable = { why: 'no usable temporary folder (CLAUDE_JOB_DIR) for this discussion' }
  try {
    const job: unknown = await $.env.get('CLAUDE_JOB_DIR')
    const dir = typeof job === 'string' ? tempDirForm(job.trim()) : null
    if (!dir) return unusable
    const stat = await $.fs.stat(dir, { resolve: true })
    const root = stat?.kind === 'dir' && typeof stat.realPath === 'string' ? tempDirForm(stat.realPath) : null
    if (!root) return unusable
    const home = claudeHome($)
    if (!home) return { why: 'the Claude Code folder is unknown here, so the temporary folder (CLAUDE_JOB_DIR) cannot be checked against it' }
    // Le dossier de Claude Code et son parent, résolus eux aussi quand ils le peuvent : aucun ne doit être sous la racine.
    const guarded = [home, home.slice(0, home.lastIndexOf('/'))]
    for (const g of [...guarded]) {
      const real = await $.fs.stat(g, { resolve: true }).catch(() => null)
      if (real?.kind === 'dir' && typeof real.realPath === 'string') guarded.push(real.realPath.replace(/\\/g, '/').replace(/\/+$/, ''))
    }
    // Ni au-dessus d'eux, ni dans le dossier du tableau de bord (`<claudeHome>/flow-board`, où le rapport gardé s'écrit).
    const board = guarded.map(g => `${g}/flow-board`)
    const isUnder = (dir: string, of: string): boolean => dir.toLowerCase() === of.toLowerCase() || dir.toLowerCase().startsWith(`${of.toLowerCase()}/`)
    return guarded.some(g => isUnder(g, root)) || board.some(b => isUnder(root, b)) ? { why: 'the temporary folder (CLAUDE_JOB_DIR) holds the Claude Code folder or lies in its flow-board folder' } : root
  } catch {
    return unusable
  }
}

/**
 * Le rapport de la mission que le manager donne par son chemin : lu avec les gardes de `readReportPath`, la seule
 * racine étant `managerReportRoot` ; rend son texte (qui suit ensuite le chemin de `report`) ou la raison du refus,
 * avec `isRootless` quand la discussion n'a aucune racine admise (la raison de `managerReportRoot`) : un autre chemin
 * serait refusé de même, seul `report` reste.
 */
export async function readManagerReportPath($: any, raw: unknown): Promise<{ text: string } | { why: string; isRootless?: true }> {
  const root = await managerReportRoot($)
  if (typeof root !== 'string') return { why: root.why, isRootless: true }
  const read = await readReportPath($, raw, { roots: [root] })
  return 'text' in read ? { text: read.text } : read
}
