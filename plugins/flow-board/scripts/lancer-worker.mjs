#!/usr/bin/env node
// Lance le worker d'un groupe : `claude --bg`, sans shell, d'après le brief que le tableau de bord a écrit et la
// fiche de lancement posée à côté de lui. Le manager ne recopie plus ni titre, ni nom de worktree, ni modèle.
//
// Usage : node lancer-worker.mjs <brief> [--conception] [--ajout <fichier>] [--permission-mode <mode>]
//
//   <brief>            le chemin du brief du groupe, `flow-board-brief-<mission>-<groupe>-<heure>[-fable].md`, un
//                      fichier ordinaire, pas vide, du dossier temporaire du système. Sa fiche est le fichier de même
//                      nom, `.json` à la place de `.md` : la mission, le groupe, la date et le rang de l'envoi, le titre
//                      entier de la session, le nom du worktree (absent dans un dossier sans git), le modèle, l'effort,
//                      et l'effort d'un choix de conception (`conception`, null quand il n'y a rien à relever).
//   --conception       sans valeur : il reste au groupe un choix de conception. La session part au plus haut des deux
//                      efforts de la fiche, `effort` et `conception`, sur le même modèle ; jamais plus bas que `effort`.
//   --ajout <fichier>  un fichier ordinaire du dossier du brief, au nom de lettres, chiffres, `. _ -` : son texte suit
//                      celui du brief, comme `cat <brief> <ajout>` le donnait.
//   --permission-mode  un des modes de Claude Code (default, acceptEdits, plan, auto, dontAsk, bypassPermissions).
//
// Ce qu'il lance, et rien d'autre : `claude --bg -n <titre> --model <modèle> --effort <effort> [-w <worktree>]
// [--permission-mode <mode>] <texte>`, chaque valeur étant un argument à elle. Sa sortie et son code sont ceux de
// `claude --bg`, sans une ligne de plus : le tableau de bord y relève « backgrounded · <id> · <titre> ».
//
// Refus, sans rien lancer, la raison sur la sortie d'erreur (« REFUS : … »), code 2 :
//   - un argument inconnu, donné deux fois ou sans valeur, un second brief, aucun brief ;
//   - `--effort`, quelle que soit sa valeur (l'effort vient de la fiche), `--permission-mode` hors de la liste ;
//   - `--conception` avec une fiche sans le champ `conception`, écrite avant la mise à jour ;
//   - un brief absent, vide, qui n'est pas un fichier ordinaire (un lien, un dossier), d'un autre compte, d'un autre
//     nom que la forme d'un brief, ou hors du dossier temporaire du système (jugé sur les chemins réels : le dossier
//     que nomme `TMPDIR`, sinon `TEMP`, sinon `TMP`, en forme et pas lui-même un lien, comme le mod qui y écrit ;
//     jamais un repli sur le `/tmp` commun) ; un texte qui commence par « - » (il se lirait comme une option) ;
//   - une fiche absente, illisible, d'une autre mission ou d'un autre groupe que le nom du brief, ou dont une valeur est
//     hors forme : titre vide, de plus de 200 signes, à caractère de contrôle ou qui commence par « - » ; worktree hors
//     de la forme d'un nom de worktree ; modèle hors de `opus`, `sonnet`, `haiku` ; effort hors de `low`,
//     `medium`, `high`, `xhigh` ; effort d'un choix de conception hors de la même liste et pas null ;
//     date ou rang de l'envoi qui n'est pas un entier plausible ;
//   - un fichier d'ajout hors du dossier du brief, d'un nom hors forme, qui n'est pas un fichier ordinaire, d'un
//     autre compte, vide ou trop gros ; un texte entier (brief et ajout) trop long pour une ligne de commande.
// « Vide » se juge fichier par fichier : pas un octet, ou rien que des blancs.
// Un lancement qui ne part pas (aucun `claude` dans un dossier absolu du PATH, `claude` en `.cmd` sous Windows) ou qu'un signal interrompt
// (la session est alors peut-être lancée) : « ÉCHEC : … » sur la sortie d'erreur, code 1.
//
// Invariant : le script ne lance jamais autre chose que `claude --bg`, sans shell, avec les seules valeurs de la fiche
// et de ses arguments contrôlés, et ne lance rien quand le brief, la fiche ou un argument est hors forme. Il ne lit que
// le brief, sa fiche et le fichier d'ajout, et n'écrit rien sur le disque.
//
// Sans dépendance hors de Node. Le programme lancé est toujours `claude` (`claude.exe` sous Windows), que le script
// cherche lui-même dans les seuls dossiers absolus du PATH, jamais dans le dossier courant (`findClaude`), et lance
// par son chemin absolu : hors du PATH, aucune variable d'environnement n'en désigne un autre (le mod approuve la
// commande de ce script sans voir son environnement). Un PATH détourné reste hors de sa portée, comme pour `node`.
// Les tests posent un faux `claude` dans le seul dossier de leur PATH.

import { spawnSync } from 'node:child_process'
import { accessSync, closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, posix, resolve, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isSafeWorktreeName } from './fermeture.mjs'

/** Un refus du script : rien n'est lancé, la raison va sur la sortie d'erreur. */
export class Refusal extends Error {}

/** L'id d'une mission, comme `isSafeId` du mod (un test compare les deux formes). */
export const MISSION_FORM = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/

/** L'id d'un groupe, comme `isGroupId` du mod (un test compare les deux formes). */
export const GROUP_FORM = /^[A-Za-z0-9]{1,12}$/

/** Le nom entier d'un brief, comme `briefFileName` du mod le borne. */
const BRIEF_NAME_FORM = /^[A-Za-z0-9._-]{1,200}$/

/** Les efforts qu'une fiche peut porter, du plus bas au plus haut : ceux d'un rôle, au réglage de la personne ; jamais `max`. */
export const CARD_EFFORTS = ['low', 'medium', 'high', 'xhigh']

/** Les modèles qu'une fiche peut porter, par leur alias de `--model` ; jamais Fable, que le mod du worker donne lui-même. */
export const CARD_MODELS = ['opus', 'sonnet', 'haiku']

/** Les modes de permission de Claude Code. */
export const PERMISSION_MODES = ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions']

/** Le titre le plus long qu'une fiche peut porter, en signes. */
export const TITLE_MAX = 200

/** La taille au-delà de laquelle une fiche n'est pas lue, en octets. */
const CARD_MAX_BYTES = 16 * 1024

/** La taille au-delà de laquelle un fichier d'ajout est refusé, en octets. */
export const ADDITION_MAX_BYTES = 16 * 1024

/**
 * La longueur au-delà de laquelle le texte entier (brief et ajout) est refusé (`commandLength`) : la ligne de
 * commande de Windows s'arrête à 32 767 unités UTF-16, titre et options compris.
 */
export const TEXT_MAX = 30_000

/**
 * Lit le nom d'un brief : `flow-board-brief-<mission>-<groupe>-<heure>[-fable].md`. L'id d'une mission porte des
 * tirets, pas celui d'un groupe ni l'heure : le nom se lit depuis la droite. Null hors forme (une heure à zéro en
 * tête ou hors des entiers sûrs comprise : le mod ne l'écrit jamais ainsi).
 */
export const parseBriefName = name => {
  if (typeof name !== 'string' || !BRIEF_NAME_FORM.test(name)) return null
  const m = /^flow-board-brief-(.+)-([^-]+)-(0|[1-9][0-9]*)(-fable)?\.md$/.exec(name)
  if (!m) return null
  const at = Number(m[3])
  if (!MISSION_FORM.test(m[1]) || !GROUP_FORM.test(m[2]) || !Number.isSafeInteger(at)) return null
  return { mission: m[1], group: m[2], at, isFable: m[4] !== undefined }
}

/** Ce qui ouvrirait une ligne ou retournerait l'affichage d'un titre : fins de ligne, contrôles, marques bidirectionnelles (comme `breaksLine` du mod). */
export const LINE_BREAKING = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/

/**
 * Un titre de session en forme, comme `isWorkerTitle` du mod (un test compare les deux) : une ligne, ni vide ni
 * bordée de blancs, de 200 signes au plus, et qui ne commence pas par « - » (il se lirait comme une option).
 */
export const isCardTitle = value =>
  typeof value === 'string' && value.trim() !== '' && value === value.trim() && [...value].length <= TITLE_MAX && !LINE_BREAKING.test(value) && !value.startsWith('-')

/** Un entier plausible (date d'un envoi en millisecondes, rang d'un envoi). */
const isCount = (value, min, max) => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max

/**
 * Les valeurs d'une fiche, relues une par une : la mission et le groupe sont ceux du nom du brief, et chaque
 * valeur qui entre dans la commande est dans sa forme. Rend la fiche bornée, ou lève le refus qui nomme la valeur.
 */
export const readCard = (text, brief) => {
  let card
  try {
    card = JSON.parse(text)
  } catch {
    throw new Refusal('la fiche de lancement est illisible (pas du JSON)')
  }
  if (card === null || typeof card !== 'object' || Array.isArray(card)) throw new Refusal('la fiche de lancement est illisible (pas un objet)')
  if (card.mission !== brief.mission) throw new Refusal("la fiche de lancement est celle d'une autre mission que le brief")
  if (card.group !== brief.group) throw new Refusal("la fiche de lancement est celle d'un autre groupe que le brief")
  if (!isCount(card.at, 0, Number.MAX_SAFE_INTEGER)) throw new Refusal("la date de l'envoi de la fiche de lancement est hors forme")
  if (!isCount(card.seq, 1, 10_000)) throw new Refusal("le rang de l'envoi de la fiche de lancement est hors forme")
  if (!isCardTitle(card.title)) throw new Refusal('le titre de la fiche de lancement est hors forme (vide, de plus de 200 signes, à caractère de contrôle ou commençant par « - »)')
  if (card.worktree !== undefined && !isSafeWorktreeName(card.worktree)) throw new Refusal('le nom de worktree de la fiche de lancement est hors forme')
  if (!CARD_MODELS.includes(card.model)) throw new Refusal('le modèle de la fiche de lancement est hors de sa liste (opus, sonnet, haiku)')
  if (!CARD_EFFORTS.includes(card.effort)) throw new Refusal("l'effort de la fiche de lancement est hors de sa liste (low, medium, high, xhigh)")
  // Absent : une fiche écrite avant ce champ, que seule une commande avec `--conception` refuse (`launchEffort`).
  if (card.conception !== undefined && card.conception !== null && !CARD_EFFORTS.includes(card.conception)) throw new Refusal("l'effort d'un choix de conception de la fiche de lancement est hors de sa liste (low, medium, high, xhigh, ou null)")
  return { title: card.title, worktree: card.worktree, model: card.model, effort: card.effort, conception: card.conception }
}

/** Les arguments du script : le brief, puis ses options, chacune une fois au plus ; `--conception` n'a pas de valeur. */
export const parseArgs = argv => {
  const out = { brief: undefined, isDesign: false, addition: undefined, mode: undefined }
  const keys = { '--ajout': 'addition', '--permission-mode': 'mode' }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--conception') {
      if (out.isDesign) throw new Refusal('--conception est donné deux fois')
      out.isDesign = true
    } else if (arg === '--effort') {
      throw new Refusal("--effort ne se donne pas ici : l'effort vient de la fiche de lancement (--conception, sans valeur, s'il reste un choix de conception)")
    } else if (Object.hasOwn(keys, arg)) {
      const key = keys[arg]
      if (out[key] !== undefined) throw new Refusal(`${arg} est donné deux fois`)
      const value = argv[++i]
      if (value === undefined || value === '') throw new Refusal(`${arg} n'a pas de valeur`)
      out[key] = value
    } else if (arg.startsWith('-')) {
      throw new Refusal('argument inconnu')
    } else if (out.brief !== undefined) {
      throw new Refusal('un seul brief par lancement')
    } else {
      out.brief = arg
    }
  }
  if (out.brief === undefined || out.brief === '') throw new Refusal('usage : node lancer-worker.mjs <brief> [--conception] [--ajout <fichier>] [--permission-mode <mode>]')
  if (out.mode !== undefined && !PERMISSION_MODES.includes(out.mode)) throw new Refusal(`--permission-mode n'accepte que ${PERMISSION_MODES.join(', ')}`)
  return out
}

/**
 * L'effort de la commande : celui de la fiche, ou avec `--conception` (`isDesign`) le plus haut de celui-ci et de son
 * champ `conception` (null : rien à relever). Une fiche sans ce champ ne dit pas à quoi relever : refus.
 */
export const launchEffort = (card, isDesign) => {
  if (!isDesign) return card.effort
  if (card.conception === undefined) throw new Refusal("fiche d'avant la mise à jour : redemande le lancement")
  return card.conception !== null && CARD_EFFORTS.indexOf(card.conception) > CARD_EFFORTS.indexOf(card.effort) ? card.conception : card.effort
}

/** Un chemin réel, ou null quand il ne se résout pas. */
const real = path => {
  try {
    return realpathSync.native(path)
  } catch {
    return null
  }
}

/**
 * La forme d'un dossier temporaire nommé par l'environnement, celle de `tempDirForm` du mod : absolu (POSIX ou lettre
 * de lecteur, jamais un partage réseau), sans apostrophe, guillemet, `$`, accent grave, caractère de contrôle ou
 * invisible, ni segment `.` ou `..`, autre que la racine d'un disque, 300 signes au plus. Rendu à barres obliques,
 * sans barre finale ; null hors forme.
 */
export const tempDirForm = value => {
  if (typeof value !== 'string' || value.length > 300) return null
  if (/['"`$\u2018-\u201b\u2028\u2029]/.test(value) || /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(value)) return null
  const path = value.replace(/\\/g, '/')
  if (!/^(?:\/(?!\/)|[A-Za-z]:\/)/.test(path)) return null
  const trimmed = path.replace(/\/+$/, '')
  if (trimmed === '' || /^[A-Za-z]:$/.test(trimmed)) return null
  if (trimmed.split('/').some((part, i) => part === '.' || part === '..' || (i > 0 && part === ''))) return null
  return trimmed
}

/**
 * Le dossier temporaire du système, par son chemin réel, dans une liste d'un élément au plus : celui que le mod
 * prend pour y écrire les briefs (`systemTempDir`), c'est-à-dire `TMPDIR`, sinon `TEMP`, sinon `TMP` (la première
 * variable posée décide, ses blancs de bord retirés), en forme (`tempDirForm`) et déjà là. Un dossier nommé qui est
 * lui-même un lien ne compte pas (un `TMPDIR=/tmp` de macOS mène au `/private/tmp` commun à tous les comptes), et sans
 * aucune de ces variables il n'y a pas de repli sur le dossier temporaire de Node (`/tmp`, `C:\Windows\Temp` : communs
 * eux aussi, le mod n'y écrit pas). Le script ne juge pas autrement le dossier que la variable nomme : un `TMPDIR`
 * posé sur un dossier commun qui n'est pas un lien reste celui du mod, et c'est la garde du compte qui tient alors.
 */
export const tempDirs = env => {
  const named = [env.TMPDIR, env.TEMP, env.TMP].map(value => (typeof value === 'string' ? value.trim() : '')).find(value => value !== '')
  const dir = named === undefined ? null : tempDirForm(named)
  if (dir === null) return []
  try {
    // `tempDirForm` a retiré la barre finale : `lstat` suivrait le lien d'un chemin qui finit par une barre.
    const stat = lstatSync(dir)
    if (!stat.isDirectory() || stat.isSymbolicLink()) return []
    const actual = real(dir)
    return actual !== null && tempDirForm(actual) !== null ? [actual] : []
  } catch {
    return []
  }
}

/** Un fichier qui appartient à un autre compte que celui du script (POSIX ; Windows n'a pas d'uid : jamais). */
export const isForeign = (stat, uid = typeof process.getuid === 'function' ? process.getuid() : null) => uid !== null && stat.uid !== uid

/**
 * Lit un fichier ordinaire (ni lien, ni dossier), du compte du script, pas vide et de `max` octets au plus : son
 * texte, ou le refus qui dit ce qu'il est. Le fichier se juge une fois ouvert, et s'ouvre sans suivre de lien là où
 * le système le permet (`O_NOFOLLOW`, absent sous Windows) : un lien glissé à sa place entre le contrôle et la
 * lecture n'y est pas suivi. `max` absent : pas de plafond.
 */
const readPlain = (path, what, { isFeminine = false, max = undefined, tooBig = 'est trop gros' } = {}) => {
  let seen
  try {
    seen = lstatSync(path)
  } catch {
    throw new Refusal(`${what} est absent${isFeminine ? 'e' : ''}`)
  }
  if (seen.isSymbolicLink() || !seen.isFile()) throw new Refusal(`${what} n'est pas un fichier ordinaire`)
  let fd
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  } catch {
    throw new Refusal(`${what} n'est pas un fichier ordinaire`)
  }
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile()) throw new Refusal(`${what} n'est pas un fichier ordinaire`)
    if (isForeign(stat)) throw new Refusal(`${what} n'appartient pas à ce compte`)
    if (stat.size === 0) throw new Refusal(`${what} est vide`)
    if (max !== undefined && stat.size > max) throw new Refusal(`${what} ${tooBig}`)
    const text = readFileSync(fd, 'utf8')
    if (text.trim() === '') throw new Refusal(`${what} est vide`)
    return text
  } finally {
    closeSync(fd)
  }
}

/**
 * La longueur d'un texte sur une ligne de commande de Windows, majorée : ses unités UTF-16, plus une par guillemet
 * ou barre inverse, que Node peut doubler en les échappant.
 */
export const commandLength = text => text.length + (text.match(/["\\]/g)?.length ?? 0)

/** Un fichier que ce poste peut lancer : un fichier ordinaire (un lien suivi), exécutable hors de Windows. */
const isRunnable = path => {
  try {
    if (!statSync(path).isFile()) return false
    if (process.platform !== 'win32') accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Le chemin absolu du programme `claude`, que le script cherche lui-même, ou null : dans les seuls dossiers absolus
 * du PATH, dans leur ordre, le premier qui porte `claude` (sous Windows `claude.exe` : un `claude.cmd` ne se lance pas
 * sans shell). Jamais le dossier courant : la recherche de Windows le regarde avant le PATH, et un élément vide,
 * « . » ou relatif du PATH le désigne partout ; le script peut être lancé depuis un dépôt cloné qui porterait son
 * propre `claude`. Sous Windows, un dossier absolu a une lettre de lecteur suivie d'une barre, ou commence par deux
 * barres (un partage, un chemin de périphérique) : ni `\outils`, ni `C:outils`, relatifs au lecteur ou au dossier
 * courant ; des guillemets autour d'un élément tombent, et la variable se lit quelle que soit sa casse (`Path`).
 * `runnable` : le fichier se lance-t-il (`isRunnable` ; les tests en donnent un autre).
 */
export const findClaude = (env = process.env, platform = process.platform, runnable = isRunnable) => {
  const isWindows = platform === 'win32'
  const key = Object.keys(env).find(name => (isWindows ? name.toUpperCase() : name) === 'PATH')
  const value = key === undefined ? undefined : env[key]
  if (typeof value !== 'string') return null
  const paths = isWindows ? win32 : posix
  for (const raw of value.split(isWindows ? ';' : ':')) {
    const dir = isWindows ? raw.replace(/^"(.*)"$/, '$1') : raw
    const isAbsolute = isWindows ? /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(dir) : dir.startsWith('/')
    if (!isAbsolute) continue
    const candidate = paths.join(dir, isWindows ? 'claude.exe' : 'claude')
    if (runnable(candidate)) return candidate
  }
  return null
}

/**
 * Tout ce que le script vérifie avant de lancer : rend le programme (le chemin absolu de `claude`, null quand le
 * PATH n'en porte aucun) et ses arguments, ou lève le refus. Ne lance rien et n'écrit rien.
 */
export const prepare = (argv, env = process.env) => {
  const args = parseArgs(argv)
  const briefPath = resolve(args.brief)
  const brief = parseBriefName(basename(briefPath))
  if (!brief) throw new Refusal("le brief n'a pas le nom d'un brief (flow-board-brief-<mission>-<groupe>-<heure>[-fable].md)")
  // Le dossier d'abord, par son chemin réel : rien ne s'ouvre hors du dossier temporaire du système.
  const dir = real(dirname(briefPath))
  if (dir === null || !tempDirs(env).includes(dir)) throw new Refusal('le brief est hors du dossier temporaire du système')
  let text = readPlain(join(dir, basename(briefPath)), 'le brief')
  const cardPath = join(dir, basename(briefPath).replace(/\.md$/, '.json'))
  let cardText
  try {
    cardText = readPlain(cardPath, 'la fiche de lancement', { isFeminine: true, max: CARD_MAX_BYTES, tooBig: 'est illisible (trop grosse)' })
  } catch (e) {
    if (!(e instanceof Refusal)) throw e
    throw new Refusal(`${e.message} (${basename(cardPath)}, à côté du brief)`)
  }
  const card = readCard(cardText, brief)
  if (args.addition !== undefined) {
    const addPath = resolve(args.addition)
    if (!BRIEF_NAME_FORM.test(basename(addPath))) throw new Refusal("le fichier d'ajout a un nom hors forme (lettres, chiffres, . _ -)")
    if (real(dirname(addPath)) !== dir) throw new Refusal("le fichier d'ajout est hors du dossier du brief")
    text += readPlain(join(dir, basename(addPath)), "le fichier d'ajout", { max: ADDITION_MAX_BYTES })
  }
  // Comme `"$(cat <brief> <ajout>)"` : les fins de ligne finales tombent.
  text = text.replace(/\n+$/, '')
  if (text.trimStart().startsWith('-')) throw new Refusal('le texte du brief commence par « - » : il se lirait comme une option')
  if (commandLength(text) > TEXT_MAX) throw new Refusal('le texte entier (brief et ajout) est trop long pour une ligne de commande')
  return {
    bin: findClaude(env),
    args: ['--bg', '-n', card.title, '--model', card.model, '--effort', launchEffort(card, args.isDesign), ...(card.worktree !== undefined ? ['-w', card.worktree] : []), ...(args.mode !== undefined ? ['--permission-mode', args.mode] : []), text],
  }
}

/** Vérifie, puis lance `claude --bg` sans shell ; sa sortie passe telle quelle, son code est rendu. */
const main = argv => {
  let launch
  try {
    launch = prepare(argv)
  } catch (e) {
    if (!(e instanceof Refusal)) throw e
    process.stderr.write(`REFUS : ${e.message} ; rien n'est lancé\n`)
    return 2
  }
  // Sans `claude` dans un dossier absolu du PATH, rien n'est lancé : jamais un nom nu, que le système chercherait ailleurs.
  const ran = launch.bin === null ? { error: { code: 'ENOENT' } } : spawnSync(launch.bin, launch.args, { stdio: 'inherit', shell: false, windowsHide: true })
  if (ran.error) {
    // Sous Windows, un `claude` installé en `.cmd` ne se lance pas sans shell : seul le `claude.exe` natif part.
    const hint = process.platform === 'win32' ? ' ; sous Windows, il faut le claude.exe natif dans le PATH (un claude.cmd ne se lance pas sans shell)' : ''
    process.stderr.write(`ÉCHEC : claude --bg n'a pas pu être lancé (${ran.error.code || ran.error.message})${hint}\n`)
    return 1
  }
  if (ran.status === null) {
    process.stderr.write(`ÉCHEC : claude --bg a été interrompu (signal ${ran.signal}) ; la session est peut-être lancée : regarde sa sortie et claude agents avant de relancer\n`)
    return 1
  }
  return ran.status
}

/** Lancé lui-même (pas importé par un test) ; null : impossible à dire. */
const isMain = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return null
  }
})()
if (isMain === true) process.exitCode = main(process.argv.slice(2))
// Lancé sous son nom sans pouvoir le prouver : jamais un code 0 sans avoir rien lancé.
else if (isMain === null && /(?:^|[\\/])lancer-worker\.mjs$/.test(process.argv[1] ?? '')) {
  process.stderr.write("ÉCHEC : le script n'a pas pu vérifier qu'il est lancé lui-même ; rien n'est lancé\n")
  process.exitCode = 1
}
