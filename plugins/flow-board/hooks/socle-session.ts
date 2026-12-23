/**
 * Le socle de la session, sorti de `register.tsx` : les noms du panneau, la clé de stockage, la racine et l'id
 * de la session, le dossier de Claude (`claudeHome`), les fichiers de méthode cités par la
 * délégation (`noteReferences`), la version du mod qui tourne, les clés d'un appel de l'outil absentes de son
 * schéma (`unknownFieldsText`), et la lecture et l'écriture du fichier commun des missions (`sharedPath`,
 * `readShared`, `writeShared`, l'ancienne copie de `$.store`). Rien ici n'importe `register.tsx`.
 */

import type { Board } from '../types'
import { isBoard, isFableMark } from './model.ts'
import { activeRun, clip, normRoot } from './basics.ts'
import { closingScript, isVersionForm, launchScript, neutralInPrompt } from './closing.ts'
import { TOOL_SCHEMA } from './tool-schema.ts'
import { setMethodPaths } from './decoupage.ts'

export const PANE = 'flow-board'

/** Le nom de ce mod, tel que le moteur le met dans l'origine de ses envois (`origin.name`) ; pas `PLUGIN`, celui des skills. */
export const SELF = 'flow-board'

export const PANE_TITLE = 'Mission'

/** Le plugin dont la suggestion `/project:push` s'écarte pendant une mission (pas de push en cours de route). */
export const GIT_BOARD = 'git-board'

/** Le second essai de la suggestion de fin de tour, si le premier tombe encore dans le tour. */
export const SUGGEST_RETRY_MS = 300

/**
 * L'outil de l'app Desktop qui lance un worker ; sa réponse donne l'id `local_…` de la
 * session. Le CLI ne l'a pas : il lance la session par `claude --bg` (voir `backgroundLaunches`).
 */
export const START_SESSION = 'mcp__ccd_session__start_session'

/** La commande déclarée par `commands/flow.md`, préfixée du nom du plugin. */
export const STATIC_FLOW = 'flow-board:flow'

/** Le texte d'un appel d'outil refusé ou interrompu par la personne. */
export const CANCELLED = /doesn't want to proceed|tool use was rejected|interrupted by user/i










/** La délégation en mémoire porte la marque « worker Fable » pour cette mission. */
export const isMarkedFor = (board: Board | null, runId: string): boolean => board?.delegate?.run === runId && isFableMark(board.delegate.model)

/**
 * La réponse à un appel `delegate` qui portait `"model"` sans que rien ne s'écrive : la marque n'est pas posée, la
 * session tourne sur le modèle de son lancement ; l'appel se renvoie, et le compte rendu le dit s'il échoue encore.
 */
export const FABLE_MARK_NOT_SET =
  ' The Fable worker mark was NOT set: this session runs on the model it was launched on, not on Fable. Send the same delegate call once more; if the mark is still not set, say so in your final report.'

export const storeKey = (root: string): string => `board:${normRoot(root).toLowerCase()}`

/** Racine lue il y a peu : chaque appel d'outil d'une mission en a besoin, `/cd` la change rarement. */
let rootCache: { value: string; at: number } | null = null

/** La racine du projet de la session ; vide là où la session n'en dit rien (tests). */
export async function sessionRoot($: any): Promise<string> {
  // L'horloge du moteur : un test qui entre dans un worktree voit sa nouvelle racine en avançant l'horloge.
  let now = Date.now()
  await quietly(async () => {
    const at = await $.clock.now()
    if (typeof at === 'number' && Number.isFinite(at)) now = at
  })
  if (rootCache !== null && now >= rootCache.at && now - rootCache.at < 5000) return rootCache.value
  let value = ''
  for (const ask of [() => $.session.root(), () => $.session.cwd()]) {
    try {
      const root = await ask()
      if (typeof root === 'string' && root !== '') {
        value = root
        break
      }
    } catch {
      // Essai suivant.
    }
  }
  rootCache = { value, at: now }
  return value
}

/** Id de cette discussion ; une valeur tirée au hasard là où le moteur n'en donne pas (tests). */
let sessionCache: string | null = null

export async function sessionId($: any): Promise<string> {
  if (sessionCache !== null) return sessionCache
  try {
    const id = await $.session.id()
    sessionCache = typeof id === 'string' && id !== '' ? id : null
  } catch {
    sessionCache = null
  }
  sessionCache ??= `local-${Math.random().toString(36).slice(2)}`
  return sessionCache
}

/** L'id de la discussion du moment, relu sans le garder : pour un geste qui ne doit pas remplir le cache (une fin de discussion). */
export async function freshHereId($: any): Promise<string> {
  let id: unknown
  await quietly(async () => {
    id = await $.session.id()
  })
  return typeof id === 'string' && id !== '' ? id : await sessionId($)
}

/** Le dossier de configuration de Claude Code, tiré de l'emplacement du mod, qui est toujours dessous. */
export function claudeHome($: any): string | null {
  try {
    const root = String($.plugin.root ?? '').replace(/\\/g, '/')
    const at = root.toLowerCase().indexOf('/.claude/')
    return at >= 0 ? root.slice(0, at + '/.claude'.length) : null
  } catch {
    return null
  }
}

/**
 * Le noyau de la procédure d'un worker de groupe (tickets, revues, règles ; la fin du groupe, le cas sans git,
 * le worker autonome et l'effort des workers dans ses annexes, à côté) : le texte de délégation le cite par son chemin au lieu de la recopier (15 000 signes par lancement, que le
 * manager recopiait à son tour dans le prompt de la session).
 */
export const PROCEDURE_FILE = 'reference/procedure-groupe.md'

/** L'annexe de la procédure pour le manager (section 11) : l'effort d'un worker qu'il lance, et la suite de son compte rendu. */
export const EFFORT_FILE = 'reference/effort-workers.md'

/** Le script qui imprime les rapports des spécialistes d'une session, nommé par la consigne de `/retro`. */
export const REPORTS_SCRIPT_FILE = 'scripts/rapports-specialistes.mjs'

/** Le script des vérifications d'une fermeture, que cite la procédure de fermeture (`closingScript`). */
const CLOSING_SCRIPT_FILE = 'scripts/fermeture.mjs'

/** Le script de lancement d'un worker de groupe, dont la commande est reconnue comme un lancement (`launchScript`). */
const LAUNCH_SCRIPT_FILE = 'scripts/lancer-worker.mjs'

/**
 * Leurs chemins, tirés de `$.plugin.root` au premier hook qui construit une consigne qui les cite ; ceux des
 * deux fichiers de méthode des relectures et des règles d'une mission vivent dans `decoupage.ts` (`setMethodPaths`).
 */
export let procedurePath = PROCEDURE_FILE

export let effortPath = EFFORT_FILE

export let reportsScript = REPORTS_SCRIPT_FILE

export function noteReferences($: any) {
  try {
    const root = String($.plugin.root ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
    if (root === '') return
    setMethodPaths(root)
    procedurePath = `${root}/${PROCEDURE_FILE}`
    effortPath = `${root}/${EFFORT_FILE}`
    reportsScript = `${root}/${REPORTS_SCRIPT_FILE}`
    // Un chemin hors forme (apostrophe, relatif…) est ignoré par la procédure, qui se recopie alors en entier.
    closingScript.path = `${root}/${CLOSING_SCRIPT_FILE}`
    // À barres obliques, comme la commande l'écrit sur tous les postes ; un chemin hors forme n'est reconnu nulle part.
    launchScript.path = `${root}/${LAUNCH_SCRIPT_FILE}`
  } catch {
    // Racine inconnue : les chemins relatifs au mod.
  }
}

/** La version d'un `plugin.json` à ce chemin, en forme x.y.z (suffixe de préversion admis) ; null si elle ne se lit pas. */
export async function manifestVersion($: any, path: string): Promise<string | null> {
  try {
    const version: unknown = JSON.parse(String(await $.fs.read(path)))?.version
    return isVersionForm(version) ? version : null
  } catch {
    return null
  }
}

/** La version du mod qui tourne, lue dans son `plugin.json` sous `$.plugin.root` ; null si elle ne se lit pas. */
export async function installedVersion($: any): Promise<string | null> {
  let root = ''
  try {
    root = String($.plugin.root ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
  } catch {
    return null
  }
  return root === '' ? null : manifestVersion($, `${root}/.claude-plugin/plugin.json`)
}

/** Les clés que le moteur met dans l'appel d'un outil, à côté de ses arguments : jamais « inconnues ». */
const ENGINE_CALL_KEYS = new Set(['tool', 'tool_use_id', 'agentId', 'requestMeta'])

/**
 * La fin de la réponse de l'outil quand l'appel porte des clés absentes de son schéma : le mod les ignore,
 * et un worker qui suivait une procédure plus récente que le mod installé (`reportPath`, inconnu de la
 * 0.79.0) avait annoncé « déposé au relais » sans que rien y soit. Vide sans clé inconnue.
 */
export async function unknownFieldsText($: any, call: Readonly<Record<string, unknown>>): Promise<string> {
  const known = TOOL_SCHEMA.properties as Record<string, unknown>
  const unknown = Object.keys(call).filter(k => !ENGINE_CALL_KEYS.has(k) && !Object.hasOwn(known, k) && call[k] !== undefined)
  if (unknown.length === 0) return ''
  const version = await installedVersion($)
  const shown = unknown.slice(0, 8).map(k => neutralInPrompt(clip(k, 30))).join(', ')
  const more = unknown.length > 8 ? ` and ${unknown.length - 8} more` : ''
  return ` · Not read: ${shown}${more} (unknown to ${version ? `flow-board ${version}` : 'this flow-board'})`
}

/** Un fichier par projet, nommé d'après sa racine. */
export function sharedPath($: any, root: string): string | null {
  const home = claudeHome($)
  if (!home) return null
  const slug = normRoot(root).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sans-projet'
  return `${home}/flow-board/parcours/${slug}.json`
}

/** `ok` faux : le fichier commun est hors d'atteinte (pas de chemin, lecture refusée), on se rabat sur `$.store`. */
export async function readShared($: any, root: string): Promise<{ ok: boolean; value: unknown }> {
  const path = sharedPath($, root)
  if (!path) return { ok: false, value: undefined }
  try {
    if (!(await $.fs.exists(path))) return { ok: true, value: undefined }
    return { ok: true, value: JSON.parse(String(await $.fs.read(path))) }
  } catch {
    return { ok: false, value: undefined }
  }
}

/**
 * La copie du board pour le stockage partagé, sans `delegate` ni `cooHere` : la délégation est propre
 * au worker qui l'a déclarée (gardée à part, par `keepDelegate`), et la demande du siège du COO à la
 * discussion qui l'a faite, pas au fichier commun.
 */
export const sharedCopy = (board: Board): Board => {
  const { delegate: _delegate, cooHere: _cooHere, ...shared } = board
  return shared
}

export async function writeShared($: any, root: string, board: Board): Promise<boolean> {
  const path = sharedPath($, root)
  if (!path) return false
  try {
    await $.fs.write(path, JSON.stringify(board))
    return true
  } catch {
    return false
  }
}

/** `$.store` lu, `ok` faux quand la lecture échoue (une valeur absente se lit bien). */
export async function legacyRead($: any, root: string): Promise<{ ok: boolean; value: unknown }> {
  try {
    return { ok: true, value: await $.store.get(storeKey(root)) }
  } catch {
    return { ok: false, value: undefined }
  }
}

/** Une valeur relue est le board de ce projet. */
export const isOwnBoard = (value: unknown, root: string): value is Board => isBoard(value) && normRoot(value.root) === normRoot(root)

/** Projets dont l'ancien stockage de ce mode de chargement est déjà versé dans le fichier commun. */
export const migrated = new Set<string>()

export const migrationKey = (root: string): string => `migrated:${storeKey(root)}`

/** Le fichier commun lu, relu une fois quand la première lecture rate (une écriture d'une autre discussion en cours). */
export async function readSharedTwice($: any, root: string): Promise<{ ok: boolean; value: unknown }> {
  const first = await readShared($, root)
  return first.ok ? first : await readShared($, root)
}

/** Deux racines désignent le même dossier (fins de chemin et casse mises à part, comme `sharedPath`). */
export const sameRoot = (a: string, b: string): boolean => normRoot(a).toLowerCase() === normRoot(b).toLowerCase()

/** Une valeur relue est le board de la racine `root`, casse mise à part. */
export const isBoardOf = (value: unknown, root: string): value is Board => isBoard(value) && typeof value.root === 'string' && sameRoot(value.root, root)

/**
 * Le board enregistré d'une racine, lu sans rien écrire (ni versement de l'ancien stockage, que fait
 * `loadStored`) : le fichier commun, sinon `$.store`. `isUnread` comme `loadStored` : le fichier connu
 * ne se lit pas, ou ce qui s'y lit n'est pas le board de cette racine.
 */
export async function peekStored($: any, root: string): Promise<{ value: unknown; isUnread: boolean }> {
  const shared = await readShared($, root)
  if (!shared.ok) {
    const legacy = await legacyRead($, root)
    return { value: legacy.value, isUnread: sharedPath($, root) !== null || !legacy.ok || (legacy.value !== undefined && !isBoardOf(legacy.value, root)) }
  }
  if (shared.value !== undefined) return { value: shared.value, isUnread: !isBoardOf(shared.value, root) }
  // Pas encore de fichier : l'ancien stockage, que le premier chargement y versera.
  const legacy = await legacyRead($, root)
  return { value: isBoardOf(legacy.value, root) ? legacy.value : undefined, isUnread: false }
}

/** Ce que répond l'outil quand ce fichier ne se lit pas. */
export const MAIN_UNREAD =
  'Dashboard unavailable: this discussion runs in a worktree, and the missions file of the main repository could not be read just now, so nothing was loaded nor recorded (neither in that file nor in the worktree\'s). Send the call again in a few seconds; tell the user if it keeps failing.'

/**
 * La racine dont la discussion lit et écrit le fichier des missions. Celle de la session, sauf dans un
 * worktree d'un dépôt quand la discussion porte une mission active du dépôt principal (son `owner`) :
 * elle garde alors le fichier de ce dépôt, comme à sa racine. `keep` : le board en mémoire (relu toutes les
 * 5 s, gardé par /reload-plugins) est celui du dépôt principal et sa mission active est celle de cette
 * discussion ; ou le moteur ne dit pas le dépôt et ce board porte la mission active de cette discussion (le
 * doute garde). Sans board en mémoire, le fichier du dépôt principal relu à l'instant, sans écriture, en
 * décide ; illisible, `unread` : rien ne se charge ni ne s'écrit. Un worker (sa délégation gardée, ou
 * l'appel qui la déclare) n'est jamais `owner` d'une mission du dépôt principal : il garde son fichier.
 */
export async function missionRoot($: any, root: string, current: Board | null, isWorker: boolean): Promise<string | 'keep' | 'unread'> {
  if (root === '') return root
  let repoRoot = ''
  let isAnswered = false
  await quietly(async () => {
    repoRoot = String((await $.session.repo())?.root ?? '')
    isAnswered = true
  })
  const run = current ? activeRun(current) : null
  const isMine = current !== null && run !== null && run.owner === current.session
  // Le moteur ne dit pas le dépôt : la discussion garde le board de sa mission, jamais de bascule sur un doute.
  if (!isAnswered) return isMine ? 'keep' : root
  if (repoRoot === '') return root
  // Seule une mission du dépôt principal se garde ; une mission ouverte dans un worktree reste à son fichier, et la discussion qui en sort passe au fichier du dossier où elle est.
  if (current) return isMine && sameRoot(current.root, repoRoot) ? 'keep' : root
  if (sameRoot(repoRoot, root)) return root
  if (isWorker) return root
  const session = await sessionId($)
  let kept: unknown = null
  await quietly(async () => {
    kept = await $.store.get(delegateKey(session))
  })
  if (kept !== null && kept !== undefined) return root
  const peek = await peekStored($, repoRoot)
  if (peek.isUnread) return 'unread'
  const stored = peek.value
  if (!isBoardOf(stored, repoRoot)) return root
  // La racine telle que le fichier l'écrit : le chargement la retrouve à l'identique (`isOwnBoard`).
  return stored.runs.some(r => r.status === 'active' && r.archivedAt === undefined && r.owner === session) ? stored.root : root
}

/**
 * Écrit le board dans le fichier commun, sinon dans `$.store`, sans ce qui est propre à la session
 * (`sharedCopy`). Rend vrai quand il est dans celui que la relecture lit : le fichier
 * commun, ou `$.store` quand le mod ne sait pas où est ce fichier. Un fichier connu qui refuse l'écriture
 * retombe sur `$.store`, que la relecture ne lit pas tant que le fichier se lit : faux.
 */
export async function saveStored($: any, root: string, board: Board): Promise<boolean> {
  const shared = sharedCopy(board)
  if (await writeShared($, root, shared)) return true
  try {
    await $.store.set(storeKey(root), shared)
    return sharedPath($, root) === null
  } catch {
    // Stockage indisponible (test, quota) : l'état de la session reste juste.
    return false
  }
}

export const delegateKey = (session: string): string => `delegate:${session}`

/** Un effet d'interface raté (pas d'écran, surface sans panneau) ne doit jamais gêner le suivi. */
export const quietly = async (effect: () => unknown) => {
  try {
    await effect()
  } catch {
    // Rien à afficher ici : l'état, lui, est déjà écrit.
  }
}
