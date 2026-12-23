// L'approbation de la commande du script de lancement. Quand le manager lance le worker d'un groupe que le tableau
// de bord vient d'envoyer (un clic, une vague du COO, le mode auto), flow-board répond lui-même « approuvé » à la
// vérification de l'appel par le moteur (`tool.check`), pour cette seule commande : `node <chemin posé du script de
// lancement> <brief de l'envoi qui attend sa session> [--conception] [--ajout <fichier du dossier du brief>]
// [--permission-mode <mode>]`. Toute autre commande garde le verdict du moteur, tel quel.
//
// Invariant : flow-board n'approuve jamais une commande Bash autre que la commande simple du script de lancement,
// depuis le fil principal de la discussion qui tient la mission, pour l'envoi d'un groupe qui attend encore sa
// session et que sa fiche nomme ; dans le doute, il rend le verdict du moteur sans y toucher.
//
// Ce que le hook fait, dans l'ordre (`approveLaunch`) :
//   1. sans rien lire, il juge le texte de la commande (`launchWords`) : des mots séparés par une seule espace, sans
//      guillemet ni aucun signe d'une commande composée, `node`, le chemin posé du script au signe près, un chemin
//      de brief, puis les seules options du script, chacune une fois ;
//   2. il lit le verdict du moteur (`next(e)`), toujours, et le rend tel quel pour toute autre commande, pour un
//      appel venu d'un spécialiste, pour un appel ou une question qu'un autre plugin a levé (`next.origin` : seul
//      l'appel du moteur, celui du modèle, compte), et dès que ce verdict n'est pas un « ask » nu (`isBareAsk`) : un
//      refus, une autorisation, ou une demande née d'une règle, d'un hook, d'un réglage, d'un autre plugin ou d'un
//      plafond de l'organisation ne se recouvrent jamais ;
//   3. alors seulement il lit le tableau (celui de la discussion, et la copie du fichier des missions relue à
//      l'instant), le dossier temporaire, la place du script et la fiche (`launchApproval`), et n'approuve que si
//      tout concorde : le script est celui d'un plugin installé, hors des dossiers connus de la session
//      (`isOutOfReach`), et son texte, comme celui du module qu'il importe, est celui que le mod a lu à son
//      chargement (`noteLaunchScript`, `isScriptIntact`) : un script que la session a pu réécrire n'est pas
//      approuvé ; la mission active est tenue par cette discussion, qui ne travaille pas pour une autre ; le brief
//      est, au signe près, celui de cette mission et d'un de ses groupes dans le dossier temporaire du système ; ce
//      groupe a un envoi qui attend sa session ; le fichier des missions dit de même (la mission active, tenue par
//      cette discussion, le même envoi en attente : une reprise ailleurs ou une session notée par une autre
//      discussion s'y lit d'abord) ; l'heure du nom du brief n'est ni antérieure à cet envoi ni dans le futur ; la
//      fiche posée à côté du brief est, au caractère près, le texte que cette session a écrit pour cet envoi et gardé
//      dans son état (`keepLaunchCard`) ; aucune valeur ne s'y lit. Sans texte gardé (une session relancée depuis
//      l'envoi, un envoi d'avant ce contrôle, une fiche dont l'écriture a raté), rien n'est approuvé ;
//   4. un envoi n'est approuvé que pour un seul appel (`takeOnce`, en mémoire, jusqu'au rechargement du mod) : la
//      même commande relancée après un échec ou une interruption repasse par le verdict du moteur.
// Une lecture qui échoue ou une exception rend le verdict du moteur. Le texte gardé ne sert qu'à cette comparaison : il
// n'entre dans aucune commande, aucun chemin, aucun message. Le hook n'écrit rien : ni clé du store, ni
// champ du fichier des missions, ni fichier ; il relit le fichier des missions par `peekMissions`, qui ne fait pas le
// versement de l'ancien stockage que fait la lecture ordinaire du tableau.
//
// Ce que ces gardes ne couvrent pas : un script réécrit avant le chargement du mod (une session d'avant, un dossier
// ajouté à la session et qui porte le dossier des plugins) est lu tel quel au chargement suivant.

import { atom, update } from 'claude-code'
import type { Board, Run } from '../types'
import { activeRun } from './basics.ts'
import { briefFileName, isLaunchScriptPath, isSafeId, launchScriptPath, systemTempDir } from './closing.ts'
import { additionName, launchCardName, pendingSend } from './fiche-lancement.ts'
import { isBoardOf, legacyRead, quietly, readShared, sharedPath } from './socle-session.ts'

/**
 * Les modes de permission qu'une commande approuvée peut demander au script : ceux qu'il accepte, sans celui qui
 * saute toutes les permissions (`bypassPermissions`).
 */
export const APPROVED_MODES: readonly string[] = ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk']

/** La fiche la plus grosse que le hook relit, en octets : celle du script de lancement. */
const CARD_MAX_BYTES = 16 * 1024

/** La commande la plus longue que le hook juge, en signes. */
const COMMAND_MAX = 2000

/** Ce que le hook répond au moteur quand il approuve. */
const APPROVED_REASON = 'flow-board: the launch script, for the brief of a group it just sent and whose session is still awaited'

/**
 * Un chemin qui s'écrit tel quel dans une commande approuvée, sans guillemets : absolu (POSIX ou lettre de
 * lecteur), à barres obliques seulement, fait de lettres, chiffres et `. _ + @ -`, sans segment vide, « . » ni
 * « .. », 400 signes au plus. Plus étroit que le chemin posé du script (`isLaunchScriptPath`) : ni `~`, qu'un shell
 * réglé en motifs étendus lit comme un opérateur, ni espace (un tel chemin ne s'écrit pas sans guillemets : rien
 * n'est approuvé pour lui).
 */
export const isPlainPath = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 400 &&
  /^(?:\/|[A-Za-z]:\/)[A-Za-z0-9._+@/-]+$/.test(value) &&
  value.split('/').every((part, i) => part !== '.' && part !== '..' && (part !== '' || i === 0))

/** Le texte de la dernière fiche écrite ici pour chaque groupe, par envoi : l'état de la session seulement (sans `lasts`), jamais la conversation ni le disque. */
const CARDS_REF = { plugin: 'flow-board', key: 'launchCards' } as const
const cardsAtom = atom(CARDS_REF, {})

/** La clé d'un envoi : la mission, le groupe, la date et le rang ; aucun de ces champs ne porte de barre. */
const sendKey = (runId: string, group: string, send: { at: number; seq: number }): string => [runId, group, send.at, send.seq].join('/')

/** Les textes gardés, relus : un objet de textes, sinon rien. */
const asCards = (value: unknown): Record<string, string> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, string>) : {})

/**
 * Garde le texte de la fiche que le mod vient d'écrire pour un envoi, à la place de tout texte gardé pour ce groupe
 * de cette mission (un seul envoi attend à la fois) ; `text` null, avant l'écriture : l'ancien texte s'oublie, et une
 * écriture qui rate n'en laisse aucun. Un état qui ne s'écrit pas laisse la demande d'accord ordinaire s'afficher.
 */
export async function keepLaunchCard($: any, send: { mission: string; group: string; at: number; seq: number }, text: string | null): Promise<void> {
  const group = `${send.mission}/${send.group}/`
  await quietly(() =>
    update($, cardsAtom, kept => {
      const others = Object.fromEntries(Object.entries(asCards(kept)).filter(([key]) => !key.startsWith(group)))
      return text === null ? others : { ...others, [sendKey(send.mission, send.group, send)]: text }
    }),
  )
}

/** Le texte gardé pour un envoi, par sa clé (`sendKey`), ou null ; lève quand l'état ne se lit pas. */
async function writtenCard($: any, send: string): Promise<string | null> {
  const cards = asCards((await $.state.get(CARDS_REF)).value)
  return Object.hasOwn(cards, send) ? cards[send]! : null
}

/** Les mots de la commande du script de lancement : le brief, et les options données. */
export type LaunchWords = { brief: string; addition?: string; mode?: string; isDesign?: true }

/**
 * La commande simple du script de lancement, lue au signe près, sans shell ni normalisation, ou null : `node`, le
 * chemin posé du script (en forme, et sans `~`), le chemin d'un brief, puis `--conception` (un mot seul), `--ajout
 * <chemin>`, `--permission-mode <mode de APPROVED_MODES>`, chacun une fois au plus, sans ordre, les mots séparés par
 * une seule espace. Tout autre signe (guillemet, tube, redirection, substitution, variable, point-virgule,
 * esperluette, retour à la ligne, tabulation, espace double ou de bord) rend null : chaque mot est jugé dans une
 * forme fermée, et la commande est exactement ses mots joints par une espace.
 */
export const launchWords = (command: unknown, script: string | null): LaunchWords | null => {
  if (typeof command !== 'string' || command.length > COMMAND_MAX) return null
  if (!isLaunchScriptPath(script) || !isPlainPath(script)) return null
  const words = command.split(' ')
  if (words.length < 3 || words[0] !== 'node' || words[1] !== script) return null
  const brief = words[2]!
  if (!isPlainPath(brief)) return null
  const out: LaunchWords = { brief }
  for (let i = 3; i < words.length; i++) {
    const name = words[i]!
    if (name === '--conception' && out.isDesign === undefined) {
      out.isDesign = true
      continue
    }
    // Les autres options prennent le mot suivant ; à la fin de la commande, une option sans valeur.
    const value = words[++i]
    if (value === undefined) return null
    if (name === '--permission-mode' && out.mode === undefined && APPROVED_MODES.includes(value)) out.mode = value
    else if (name === '--ajout' && out.addition === undefined && isPlainPath(value)) out.addition = value
    else return null
  }
  return out
}

/** Le brief que nomme un chemin : son groupe, l'heure de son nom, s'il est le brief Fable, et son nom de fichier. */
export type BriefTarget = { group: string; at: number; isFable: boolean; name: string }

/**
 * Le brief d'un groupe de cette mission que nomme un chemin, ou null : le chemin est, au signe près, `<dossier
 * temporaire>/<nom>` où le nom est celui que `briefFileName` compose pour cette mission, un groupe et une heure
 * (lus dans le nom, puis recomposés et comparés : un zéro de tête, une autre mission dont l'id commence pareil ou
 * un autre dossier ne passent pas).
 */
export const briefTarget = (path: string, runId: unknown, dir: string | null): BriefTarget | null => {
  if (!isSafeId(runId) || !isPlainPath(dir) || !isPlainPath(path) || !path.startsWith(`${dir}/`)) return null
  const name = path.slice(dir.length + 1)
  const head = `flow-board-brief-${runId}-`
  if (!name.startsWith(head)) return null
  const m = /^([A-Za-z0-9]{1,12})-([0-9]{1,16})(-fable)?\.md$/.exec(name.slice(head.length))
  if (!m) return null
  const at = Number(m[2])
  const isFable = m[3] !== undefined
  return briefFileName(runId, m[1], at, isFable) === name ? { group: m[1]!, at, isFable, name } : null
}

/**
 * La commande du script de lancement pour un brief, telle que la demande de lancement la donne et que le hook la
 * lit (`launchWords`) : `node <script> <brief> --ajout <fichier d'ajout du brief, dans son dossier>` ; null quand le
 * script n'est pas posé, ou qu'un des chemins ne s'écrit pas tel quel dans une commande (la demande prend alors
 * `claude --bg` directement, et rien n'est approuvé).
 */
export const launchCommand = (script: string | null, briefPath: unknown): { command: string; addition: string } | null => {
  if (script === null || typeof briefPath !== 'string') return null
  const cut = briefPath.lastIndexOf('/')
  const name = additionName(briefPath.slice(cut + 1))
  if (cut <= 0 || name === null) return null
  const addition = `${briefPath.slice(0, cut)}/${name}`
  const command = `node ${script} ${briefPath} --ajout ${addition}`
  return launchWords(command, script) !== null ? { command, addition } : null
}

/**
 * Un verdict du moteur que le hook peut recouvrir : un « ask » que rien d'écrit n'a décidé, sans règle des
 * réglages (`rule`), hook classique (`hook`), option (`setting`), autre plugin (`plugin`) ni plafond de
 * l'organisation (`ceiling`). Tout le reste (un refus, une autorisation, une demande née d'une règle du poste)
 * se rend tel quel.
 */
export const isBareAsk = (verdict: unknown): boolean => {
  if (verdict === null || typeof verdict !== 'object') return false
  const v = verdict as Record<string, unknown>
  return v.decision === 'ask' && v.rule === undefined && v.hook === undefined && v.setting === undefined && v.plugin === undefined && v.ceiling === undefined
}

/** La mission active de ce tableau, tenue par cette discussion (`here`), qui ne travaille pas pour une autre ; sinon null. */
const heldRun = (board: Board | null | undefined, here: unknown): Run | null => {
  if (!board || typeof board !== 'object' || board.delegate !== undefined) return null
  if (typeof here !== 'string' || here === '') return null
  const run = activeRun(board)
  return run !== null && run.owner === here && run.archivedAt === undefined ? run : null
}

/**
 * De quoi lire ce que le tableau de la discussion ne dit pas : la discussion d'ici, la copie du fichier des
 * missions relue à l'instant (`stored`, null quand elle ne se lit pas), le dossier temporaire du système
 * (`systemTempDir`, null sans lui), l'heure, le texte d'une fiche par son chemin (null quand elle ne se lit pas comme
 * un fichier ordinaire de sa taille), le texte gardé à l'écriture de la fiche d'un envoi, par sa clé (`written`,
 * null sans lui), le chemin réel du script de lancement
 * (`scriptReal`, null quand il n'est pas un fichier ordinaire), les dossiers de la session, par leur chemin réel
 * (`folders` : sa racine, son dossier courant, la racine de son dépôt), et si le texte du script et du module qu'il
 * importe est encore celui que le mod a lu à son chargement (`isScriptIntact`).
 */
export type ApprovalReader = { here: string; stored: Board | null | undefined; tempDir: string | null; now: number; card: (path: string) => Promise<string | null>; written: (send: string) => Promise<string | null>; scriptReal: string | null; folders: readonly string[]; isScriptIntact: boolean }

/** Un chemin ramené à sa forme de comparaison : barres obliques, sans barre finale, casse mise à part. */
const folded = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/** Le chemin est ce dossier ou sous lui (la racine « / », ramenée à rien, porte tout chemin absolu). */
const isUnder = (path: string, folder: string): boolean => {
  const p = folded(path)
  const f = folded(folder)
  return p === f || p.startsWith(`${f}/`)
}

/**
 * Le script de lancement est hors de portée d'une modification de fichier de la session : son chemin posé passe par
 * le dossier des plugins de Claude Code (`/.claude/plugins/`, là où vit un plugin installé), il est un fichier
 * ordinaire, et ni ce chemin ni son chemin réel n'est sous un dossier de la session (sa racine, son dossier courant,
 * la racine de son dépôt). Un plugin chargé depuis un dossier de travail (`--plugin-dir`, une marketplace de
 * dossier) peut voir son script réécrit sans demande d'accord : rien n'est approuvé pour lui. Aucun dossier connu,
 * un dossier vide ou qui n'est pas un texte rendent faux : dans le doute, rien. Les dossiers ajoutés à la session
 * en route ne se lisent pas ici : c'est le texte du script, comparé à celui du chargement, qui les couvre.
 */
const isOutOfReach = (script: string, real: unknown, folders: readonly unknown[]): boolean =>
  typeof real === 'string' &&
  real !== '' &&
  folded(script).includes('/.claude/plugins/') &&
  Array.isArray(folders) &&
  folders.length > 0 &&
  folders.every(folder => typeof folder === 'string' && folder !== '' && !isUnder(script, folder) && !isUnder(real, folder))

/**
 * Le fichier des missions dit le même envoi en attente que le tableau de la discussion : la mission y est, une
 * seule fois, active, tenue par cette discussion, et ce groupe y attend sa session pour le même envoi (date, rang,
 * worktree noté). Une mission reprise ailleurs, mise en pause ou archivée par une autre discussion, ou une session
 * que le fichier note déjà, rendent faux ; un fichier qui ne s'est pas lu aussi.
 */
const isSameSendStored = (stored: Board | null | undefined, runId: string, group: string, here: string, send: { at: number; seq: number; worktree: string | null }): boolean => {
  if (!stored || typeof stored !== 'object' || !Array.isArray(stored.runs)) return false
  const runs = stored.runs.filter(r => r !== null && typeof r === 'object' && r.id === runId)
  if (runs.length !== 1) return false
  const run = runs[0]!
  if (run.status !== 'active' || run.owner !== here || run.archivedAt !== undefined) return false
  const kept = pendingSend(run, group)
  return kept !== null && kept.at === send.at && kept.seq === send.seq && kept.worktree === send.worktree
}

/**
 * La décision : l'entrée de la vérification, le tableau de la discussion, le chemin posé du script et de quoi lire
 * le reste (le fichier des missions, la fiche) ; rend l'envoi approuvé (une clé : mission, groupe, date et rang de
 * l'envoi), ou null pour « ne rien dire ». Chaque condition de l'invariant y est une ligne ; une seule fausse rend null.
 */
export async function launchApproval(e: unknown, board: Board | null | undefined, script: string | null, reader: ApprovalReader): Promise<string | null> {
  if (e === null || typeof e !== 'object') return null
  const check = e as { tool?: unknown; input?: unknown; agentId?: unknown }
  // Le fil principal seulement : un spécialiste ou un coéquipier porte l'id de sa boucle.
  if (check.tool !== 'Bash' || check.agentId !== undefined) return null
  if (check.input === null || typeof check.input !== 'object') return null
  const input = check.input as Record<string, unknown>
  // Au premier plan (sa sortie est lue, la session se note aussitôt) et dans le bac à sable du moment.
  if (input.run_in_background !== undefined && input.run_in_background !== false) return null
  if (input.dangerouslyDisableSandbox !== undefined && input.dangerouslyDisableSandbox !== false) return null
  const words = launchWords(input.command, script)
  if (!words) return null
  // Le script d'un plugin installé seulement : celui d'un dossier de la session se réécrit sans demande d'accord.
  if (!isOutOfReach(script!, reader.scriptReal, reader.folders)) return null
  // Et son texte est celui du chargement du mod : une réécriture depuis, par quelque voie que ce soit, n'est pas approuvée.
  if (reader.isScriptIntact !== true) return null
  const run = heldRun(board, reader.here)
  if (!run) return null
  const target = briefTarget(words.brief, run.id, reader.tempDir)
  if (!target) return null
  // Le fichier d'ajout : un nom de fichier du dossier du brief, rien d'autre.
  if (words.addition !== undefined && !/^[A-Za-z0-9._-]{1,200}$/.test(words.addition.startsWith(`${reader.tempDir}/`) ? words.addition.slice(reader.tempDir!.length + 1) : '')) return null
  const send = pendingSend(run, target.group)
  if (!send) return null
  if (!isSameSendStored(reader.stored, run.id, target.group, reader.here, send)) return null
  // Le brief d'un envoi précédent du groupe porte une heure antérieure à l'envoi qui attend ; le futur n'a pas de brief.
  if (!Number.isSafeInteger(reader.now) || target.at < send.at || target.at > reader.now) return null
  const cardName = launchCardName(target.name)
  const text = cardName === null ? null : await reader.card(`${reader.tempDir}/${cardName}`)
  if (typeof text !== 'string') return null
  // La fiche du disque est, au caractère près, le texte écrit pour cet envoi : rien ne se lit en elle.
  const key = sendKey(run.id, target.group, send)
  const written = await reader.written(key)
  return typeof written === 'string' && written !== '' && written === text ? key : null
}

/**
 * La copie du fichier des missions d'une racine, lue sans rien écrire (ni le versement de l'ancien stockage, ni une
 * réécriture du fichier, que fait la lecture ordinaire du tableau), ou null quand elle ne se lit pas comme le
 * tableau de cette racine. Là où le fichier commun a un chemin, lui seul compte : absent ou illisible, rien n'est
 * rendu, et l'ancien `$.store`, qui peut porter une copie périmée de cette même discussion, ne le remplace jamais ;
 * `$.store` ne se lit que là où il est le stockage. Les dates y sont telles qu'écrites : une date future n'y est pas
 * ramenée à maintenant, et l'envoi qu'elle porte ne se compare alors à rien.
 */
export async function peekMissions($: any, root: unknown): Promise<Board | null> {
  if (typeof root !== 'string') return null
  try {
    const seen = sharedPath($, root) !== null ? await readShared($, root) : await legacyRead($, root)
    return seen.ok && isBoardOf(seen.value, root) ? seen.value : null
  } catch {
    return null
  }
}

/**
 * Le script de lancement tel que le mod l'a lu à son chargement : son chemin posé, et le texte de chaque fichier que
 * sa commande fait tourner (lui, et le module qu'il importe). En mémoire seulement ; une liste vide : la lecture a
 * raté, rien ne sera approuvé jusqu'au rechargement.
 */
let noted: { script: string; texts: readonly string[] } | null = null

/** Le seul module du plugin que le script de lancement importe, à côté de lui (un test relit ses imports). */
const IMPORTED_MODULE = 'fermeture.mjs'

/** Les fichiers que la commande du script fait tourner : le script, et le module qu'il importe. */
const scriptFiles = (script: string): string[] => [script, `${script.slice(0, script.lastIndexOf('/'))}/${IMPORTED_MODULE}`]

/** Le texte de chacun de ces fichiers, dans l'ordre ; lève quand l'un ne se lit pas comme un texte non vide. */
async function scriptTexts($: any, script: string): Promise<string[]> {
  const texts: string[] = []
  for (const file of scriptFiles(script)) {
    const text = await $.fs.read(file)
    if (typeof text !== 'string' || text === '') throw new Error('script de lancement illisible')
    texts.push(text)
  }
  return texts
}

/**
 * Note le texte du script de lancement, au chargement du mod (`session.start`), une seule fois par chargement : la
 * première lecture reste, pour qu'une relecture faite après une réécriture ne la valide pas. Sans chemin posé en
 * forme, rien n'est noté.
 */
export async function noteLaunchScript($: any): Promise<void> {
  if (noted !== null) return
  const script = launchScriptPath()
  if (script === null) return
  // Posé avant la lecture : deux démarrages croisés n'en lisent qu'un.
  noted = { script, texts: [] }
  try {
    noted = { script, texts: await scriptTexts($, script) }
  } catch {
    noted = { script, texts: [] }
  }
}

/** Le script posé est celui du chargement, et son texte comme celui du module qu'il importe n'ont pas changé depuis. */
async function isScriptIntact($: any, script: string | null): Promise<boolean> {
  if (script === null || noted === null || noted.script !== script || noted.texts.length !== scriptFiles(script).length) return false
  const now = await scriptTexts($, script)
  return now.length === noted.texts.length && now.every((text, i) => text === noted!.texts[i])
}

/** Les envois déjà approuvés depuis le chargement du mod, chacun avec l'appel qui l'a pris. En mémoire seulement. */
const taken = new Map<string, string>()

/** Le nombre d'envois dont le hook se souvient : au-delà, les plus anciens sont oubliés. */
const TAKEN_MAX = 500

/**
 * Un envoi n'est approuvé que pour un appel : le premier appel réel (`callId`, l'id de l'appel d'outil) le prend,
 * le même appel revérifié le garde, tout autre appel est refusé. Une simple question (`$.tool.check`, sans id
 * d'appel) ne prend rien, et n'est plus approuvée une fois l'envoi pris.
 */
const takeOnce = (send: string, callId: unknown): boolean => {
  const holder = taken.get(send)
  if (holder !== undefined) return typeof callId === 'string' && callId === holder
  if (typeof callId !== 'string' || callId === '') return true
  if (taken.size >= TAKEN_MAX) taken.delete(taken.keys().next().value as string)
  taken.set(send, callId)
  return true
}

/** Le texte d'une fiche par son chemin : un fichier ordinaire (pas un lien), à ce chemin même, de la taille d'une fiche ; sinon null. */
async function cardText($: any, path: string): Promise<string | null> {
  try {
    const stat = await $.fs.stat(path, { resolve: true })
    const real = typeof stat?.realPath === 'string' ? stat.realPath.replace(/\\/g, '/') : ''
    if (stat?.kind !== 'file' || stat.isLink === true || real !== path) return null
    if (typeof stat.size !== 'number' || stat.size <= 0 || stat.size > CARD_MAX_BYTES) return null
    const text = await $.fs.read(path)
    return typeof text === 'string' ? text : null
  } catch {
    return null
  }
}

/** Le chemin réel d'un fichier ou d'un dossier (`kind`), à barres obliques, ou null quand il n'en est pas un. */
async function realOf($: any, path: string, kind: 'file' | 'dir'): Promise<string | null> {
  const stat = await $.fs.stat(path, { resolve: true })
  return stat?.kind === kind && typeof stat.realPath === 'string' && stat.realPath !== '' ? stat.realPath.replace(/\\/g, '/') : null
}

/**
 * Les dossiers de la session, tels que nommés et par leur chemin réel : sa racine et son dossier courant (là où la
 * session les dit), et la racine de son dépôt. Un dossier nommé qui ne se résout pas lève, et une liste vide
 * n'approuve rien (`isOutOfReach`) : dans le doute, rien.
 */
async function sessionFolders($: any, repoRoot: unknown): Promise<string[]> {
  const named: string[] = []
  for (const ask of [() => $.session.root(), () => $.session.cwd()]) {
    try {
      const value = await ask()
      if (typeof value === 'string' && value !== '') named.push(value)
    } catch {
      // Une surface qui ne dit pas ce dossier : les autres le couvrent, et sans aucun dossier connu rien n'est approuvé (`isOutOfReach`).
    }
  }
  if (typeof repoRoot === 'string' && repoRoot !== '') named.push(repoRoot)
  const folders: string[] = []
  for (const folder of named) {
    const real = await realOf($, folder, 'dir')
    if (real === null) throw new Error('dossier de la session introuvable')
    folders.push(folder, real)
  }
  return folders
}

/**
 * Le hook `tool.check` de l'outil Bash : approuve la commande du script de lancement d'un envoi qui attend sa
 * session (`launchApproval`), par-dessus un « ask » nu du moteur seulement, une fois par envoi ; dans tous les
 * autres cas, exception comprise, rend ce que `next(e)` a rendu, tel quel. `next(e)` est lu une seule fois, et
 * rien n'est lu d'autre pour une commande qui n'est pas celle du script. Seul l'appel que le moteur lève pour le
 * modèle est candidat (`next.origin` : `engine`, au rang `core`) : l'appel ou la question d'un autre plugin, qui ne
 * porte pas non plus d'`agentId`, garde le verdict du moteur. `deps` : le tableau de la discussion, la copie du
 * fichier des missions relue à l'appel sans rien y écrire (`peekMissions` ; null quand elle ne se lit pas) et la
 * discussion d'ici, que `register` sait lire.
 */
export async function approveLaunch($: any, e: any, next: (e: any) => Promise<any>, deps: { board: () => Promise<Board | null>; stored: () => Promise<Board | null>; here: () => Promise<string> }): Promise<any> {
  let script: string | null = null
  let isCandidate = false
  try {
    script = launchScriptPath()
    // Le moteur seul : son nom et son rang (`core`), qu'aucun plugin, même nommé comme lui, ne porte.
    const origin = (next as unknown as { origin?: { plugin?: unknown; tier?: unknown } }).origin
    isCandidate = origin?.plugin === 'engine' && origin.tier === 'core' && e?.agentId === undefined && launchWords(e?.input?.command, script) !== null
  } catch {
    isCandidate = false
  }
  const verdict = await next(e)
  if (!isCandidate) return verdict
  try {
    if (!isBareAsk(verdict)) return verdict
    const repo = await $.session.repo()
    const reader: ApprovalReader = {
      here: await deps.here(),
      stored: await deps.stored(),
      tempDir: await systemTempDir($),
      now: await $.clock.now(),
      card: path => cardText($, path),
      written: send => writtenCard($, send),
      scriptReal: script === null ? null : await realOf($, script, 'file'),
      folders: await sessionFolders($, repo?.root),
      isScriptIntact: await isScriptIntact($, script),
    }
    const send = await launchApproval(e, await deps.board(), script, reader)
    if (send === null || !takeOnce(send, e?.tool_use_id)) return verdict
    return { decision: 'allow' as const, reason: APPROVED_REASON }
  } catch {
    return verdict
  }
}
