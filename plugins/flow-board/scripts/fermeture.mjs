#!/usr/bin/env node
// Vérifications de la fermeture d'un worker rendu (reference de `closingProcedure`, hooks/closing.ts) :
// la réponse de l'outil flow cite cette commande au lieu de recopier sa procédure de 11 000 caractères,
// que la discussion de la mission exécutait commande par commande.
//
//   node <dossier de flow-board>/scripts/fermeture.mjs --worktree <nom> [--branche <nom>]… [--session <id>] [--accepte <chemin>]… [--apres-arret] [--avec-rm] [--constat-retrait]
//
// à lancer depuis le dossier de la mission (le clone ou le worktree où la branche de travail est sortie).
// `--worktree` : le nom attendu du worktree de l'envoi (sous <dépôt>/.claude/worktrees/), `--branche` : les
// noms connus de sa branche, que la réponse de l'outil donne (le script reconnaît aussi claude/<nom>-<suffixe>,
// la branche que l'app crée), `--session` : l'id de la session quand le tableau de bord le connaît.
// Le script ne fait que lire : il n'arrête aucune session, ne retire aucun worktree, ne supprime aucune
// branche ni référence. Il vérifie la forme des valeurs, core.fsmonitor (dans ce dossier et sur le worktree),
// la branche et le bloc du worktree, la fusion dans la branche de travail, l'arbre (rien de modifié ni de
// non suivi, des fichiers ignorés seulement de la liste jetable : les liens symboliques, __pycache__/ et *.pyc,
// .show-your-work/, .pytest_cache/, .mypy_cache/, .ruff_cache/, node_modules/, .venv/, .DS_Store, les types
// générés .claude-plugin/types/ ; ses dossiers en entier, à toute profondeur, sauf un dépôt git imbriqué, que git
// liste en une entrée qui finit par « / » et qui arrête toujours), les instantanés de revue, le verrou, et
// l'état de la session (`claude agents --json`, lecture seule). Sa première ligne est le verdict :
//
//   SÛR           tout tient : avant l'arrêt, la session peut s'arrêter ; avec --apres-arret, le worktree peut
//                 se retirer, par la commande imprimée (code 0)
//   DÉJÀ RETIRÉ   le worktree n'existe plus, la branche est fusionnée (code 0) : chaque branche donnée par --branche qui
//                 existe est fusionnée ; une branche de l'app (claude/<nom>-<suffixe>) reconnue par son seul nom et non
//                 fusionnée est gardée et nommée (« branche gardée, non fusionnée : <nom> »), jamais supprimée, pourvu
//                 qu'une autre branche connue, fusionnée, prouve le travail du worker fusionné ; sans cette preuve, ARRÊT
//   ATTENDRE : …  la session travaille : remettre la fermeture à plus tard ; avec --apres-arret, la session
//                 finit de s'arrêter : relancer la même commande (code 3) ; avec --avec-rm (le compte rendu au
//                 relais), avant l'arrêt et hors du constat du retrait, le script relit d'abord la session occupée
//                 jusqu'à son repos, 60 s au plus, chaque lecture refaisant toutes ses vérifications ; SÛR ou DÉJÀ
//                 RETIRÉ seulement sur deux lectures de suite dans le même état de session ; la consigne le lance avec un délai qui couvre cette attente ;
//                 la session d'arrière-plan figée pendant toute l'attente ("idle", "working", la même entrée à chaque
//                 lecture, sous --session) : toujours ATTENDRE, seule la ligne « suite » change et fait demander
//                 l'accord de la personne pour claude stop (le script n'arrête rien)
//   ARRÊT : …     quelque chose n'est pas sûr : ne rien arrêter ni retirer, le dire (code 2)
//   ÉCHEC : …     argument hors forme, git ou claude en échec : rien n'est sûr (code 1)
//
// Sur SÛR après l'arrêt, en plus de la ligne « commande : » (le déverrouillage s'il en faut un, puis le retrait), une
// ligne « en une fois : » lie par `&&` ces commandes et ce script relancé avec `--constat-retrait`, le constat du
// retrait : avec lui, le code ne vaut 0 que sur DÉJÀ RETIRÉ, la session de ce worker montrée arrêtée (sans pid, en
// stopped ou done) ou absente, comme après l'arrêt ; 64 sur SÛR (ARRÊT, ATTENDRE et ÉCHEC gardent leurs codes). Avec
// `--avec-rm`, que la réponse de l'outil flow ne donne qu'avec le compte rendu du worker au relais, la même ligne finit
// par `&& claude rm <id court>`, seulement pour une session du CLI montrée arrêtée par `claude agents --json --all`
// sous l'id court exact reçu par `--session` : jamais pour une session de l'app, sans session connue ni sur un autre
// verdict ; retenu, une ligne « claude rm : pas dans la ligne (<raison>) » le dit. Le constat de cette ligne-là reçoit
// aussi `--avec-rm` : il redemande la session montrée arrêtée sous l'id court exact (absente ou sous un autre id
// entre-temps : ARRÊT), `claude rm` acceptant une partie d'un nom. La chaîne s'arrête à la première
// commande en échec : un retrait raté ou non constaté ne mène jamais à `claude rm`. Le script ne lance toujours aucune
// de ces commandes : il les imprime, et la discussion lance la ligne telle quelle (ou, si son garde-fou la refuse, ses
// commandes une à une, chacune seulement si la précédente a rendu 0).
//
// Juste après l'arrêt (--apres-arret), le verrou du worktree posé par sa session (« claude session … (pid N … »)
// peut encore nommer un processus vivant, alors que claude agents ne la montre plus en marche : la session finit de s'arrêter (une session de l'app, que claude agents ne montre jamais, n'attend pas : ARRÊT ; une autre session en marche dans le worktree : ARRÊT, jamais à arrêter). Le script attend alors sa fin, au plus
// quelques secondes, sans rien lancer (il relit seulement `kill(N, 0)`, qui n'envoie aucun signal), puis
// revérifie tout depuis le début ; toujours là, il rend ATTENDRE, jamais ARRÊT. Un pid hors forme (0, 1, au-delà
// de 2147483647) reste un verrou étranger : ARRÊT. La ligne des commits ne liste que ceux du worker : ceux de sa
// branche absents de la branche de travail, ou, fusionnée par un commit de fusion, ceux qu'il a apportés ; fusionnée
// en avance rapide, le script le dit et liste les 10 derniers de la branche.
//
// Un worktree à HEAD détachée (ce que laisse l'archivage d'une session de l'app) ne se ferme que dans le dossier attendu,
// <dépôt>/.claude/worktrees/<nom>, que sa session y soit encore listée ou non, et seulement quand aucun autre bloc ne porte
// une branche connue (sinon ARRÊT) ; un autre dossier à HEAD détachée où la session est listée garde l'arrêt d'une branche
// inattendue, et n'est pas lu quand elle ne l'est pas.
// Il est SÛR quand son dossier git est l'un de ceux du dépôt, que rien n'y est en cours (rebase, git am, bisect, fusion,
// cherry-pick, revert : « un rebase, un bisect, une fusion ou un cherry-pick est en cours dans le worktree <nom> : rien
// n'est retiré »), que le commit de sa HEAD (la ligne HEAD de son bloc, relue dans le worktree) est dans la branche de
// travail (sinon « la HEAD détachée du worktree <nom> n'est pas dans la branche de travail : rien n'est retiré »),
// qu'aucun commit de son journal de la HEAD ni son ORIG_HEAD, que le retrait efface, n'est hors de toute branche, étiquette ou branche
// distante, et que ses branches connues sont en règle comme pour un worktree retiré (le constat d'après le retrait,
// acquis avant lui) ; puis l'arbre, les instantanés, le verrou et la session, comme pour un autre ; la commande de
// retrait reste sans option.
//
// Les fichiers ignorés hors de la liste jetable (un `.env`) arrêtent la fermeture en une ligne qui en nomme vingt, puis
// le compte des autres. Quand
// eux seuls l'arrêtent (les instantanés, le verrou et la session passent), qu'ils sont vingt au plus et que chaque nom a
// la forme d'un fichier accepté (`isSafeAccepted`), la dernière ligne fait poser à la personne une seule question qui
// nomme le worktree et ces fichiers et dit qu'ils seront supprimés avec lui, sans retour ; sur son oui, la même commande
// se relance avec `--accepte '<chemin>'` pour chacun (répétable, vingt au plus, sans doublon, gardé à chaque relance ;
// jamais avec --constat-retrait : ÉCHEC), et l'arbre n'est tenu pour retirable que si l'ensemble des fichiers ignorés
// hors liste est exactement l'ensemble accepté (sa ligne « arbre : » les nomme) ; un de plus ou un de moins : ARRÊT,
// avec les deux listes. Un fichier modifié ou non suivi arrête toujours, avec ou sans l'option ; la commande de retrait
// reste sans option, et la ligne « en une fois » ne porte pas --accepte.
//
// L'invariant : une fermeture ne fait jamais perdre un commit, un fichier modifié ou non suivi, ni la
// conversation d'un worker ; un worktree ne se retire que si sa branche est entièrement contenue dans la
// branche de travail et que son arbre ne contient rien d'autre que des fichiers de la liste jetable, ou des
// fichiers ignorés par git que la personne a acceptés par leur nom pour cette fermeture, l'ensemble trouvé étant
// exactement l'ensemble accepté, vérifié de nouveau après l'arrêt de la session (--apres-arret) ; la branche n'est jamais supprimée ; une session
// qui travaille encore n'est jamais arrêtée. Un verdict ne vaut que pour l'instant où il est rendu.
//
// Un second mode, en fin de mission (la consigne de `branchCleanup`, à la validation du compte rendu) :
//
//   node <dossier de flow-board>/scripts/fermeture.mjs --branches [--dossier <dossier de la mission>] <branche>…
//
// vérifie en un appel les branches des workers fermés que la consigne nomme, en lecture seule, et rend une ligne
// par branche : SUPPRIMABLE (forme d'une branche, existe sous ce nom exact sans autre branche qui n'en diffère que
// par la casse, ni référence symbolique, ni sortie par un worktree, ni la branche de travail, entièrement contenue
// dans la branche de travail) ou GARDÉE et sa raison (dont « contenue par équivalence » : pas ancêtre de la branche de
// travail, mais chacun de ses commits, sans fusion, a son patch dans celle-ci, réécrite depuis par un rebase ; elle reste
// gardée, sa suppression forcée laissée à l'utilisateur, et le script n'imprime jamais de commande forcée ; un commit
// vide n'est jamais équivalent, et le patch-id ne prouve que des patchs : un patch qui ne diffère que par les espaces,
// repris puis annulé, ou plusieurs commits du même patch y passent pour équivalents) ; puis la seule commande « git -C '<dossier>' branch -d --
// '<b1>' '<b2>'… » des SUPPRIMABLES, que la session lance elle-même (jamais -D ni --force ; sans branche
// supprimable, aucune commande). Première ligne : BRANCHES (code 0), ARRÊT si la branche de travail est hors forme,
// absente ou partage son nom avec une autre à la casse près, ou si le dossier n'est pas citable (apostrophe,
// contrôle, séparateur de ligne, marque bidirectionnelle) (code 2), ÉCHEC sur un argument hors du mode (une autre
// option, --branches ailleurs qu'en tête), un dossier sans git ou git en échec (code 1, sauf pendant la comparaison des
// patchs, où la branche reste gardée « pas entièrement contenue » ; un nom de branche hors
// forme n'est qu'une ligne GARDÉE) ; le mode ne se mêle pas à --worktree ni à --apres-arret.
//
// Sans dépendance hors de Node. `FLOW_BOARD_CLAUDE` désigne un autre exécutable `claude`, `FLOW_BOARD_ATTENTE_ARRET_MS`
// raccourcit l'attente de la fin d'une session, et `FLOW_BOARD_ATTENTE_REPOS_MS` celle de son repos (les tests).

import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export class ClosingError extends Error {}

/**
 * Un verdict qui arrête la fermeture, avec sa raison ; `wait` : la session travaille, à reprendre plus tard ;
 * `busy` : de même, la session du worker montrée occupée (`check` peut attendre son repos, sous `--avec-rm`) ;
 * `stopping` : après l'arrêt, le processus `pid` de la session finit de s'arrêter (`check` attend sa fin).
 * `agent` : pour `busy`, l'entrée de `claude agents --json` de la session du worker lue occupée (le constat d'une
 * session figée la compare d'une lecture à l'autre). `accept` : sur l'arrêt des seuls fichiers ignorés hors de la
 * liste jetable, le worktree et ces fichiers, que la ligne « suite » fait accepter par leur nom (`acceptStep`).
 */
class Stop extends Error {
  constructor(message, kind = 'arret', pid = undefined, agent = undefined) {
    super(message)
    this.kind = kind
    this.pid = pid
    this.agent = agent
    this.accept = undefined
  }
}

/** Le nom d'un worktree de worker : ASCII, comme ceux que crée flow-board (`isSafeBranch` côté mod). */
const SAFE_WORKTREE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/

/** Un id de session : l'id court du CLI, un UUID, ou `local_…` de l'app (`isSafeId` côté mod). */
const SAFE_SESSION = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/

/**
 * Une branche : seulement [A-Za-z0-9._/-], un nom que git accepte, pas `refs/…`, `HEAD` ni un hash
 * (`isSafeBranch` côté mod, recopiée : un test compare les deux).
 */
export const isSafeBranch = value =>
  typeof value === 'string' &&
  /^(?!-)[A-Za-z0-9._/-]{1,200}$/.test(value) &&
  !/\.\.|\/\/|^\/|\/$|\.$/.test(value) &&
  value.split('/').every(part => !part.startsWith('.') && !part.endsWith('.lock')) &&
  !/^(?:refs\/|HEAD$)/.test(value) &&
  !/^[0-9a-f]{7,40}$/i.test(value)

export const isSafeWorktreeName = value => typeof value === 'string' && SAFE_WORKTREE.test(value) && !/\.\.|\.$|\.lock$/.test(value)
export const isSafeSession = value => typeof value === 'string' && SAFE_SESSION.test(value)

/**
 * Un fichier accepté par son nom (`--accepte`) : un chemin relatif au worktree, de lettres, chiffres, `_ . / -`, sans
 * « - » en tête (jamais lu comme une option), sans « .. », « // », ni « / » en tête ou en fin (un dépôt imbriqué, que git
 * liste en « <dossier>/ », n'est jamais accepté), 200 signes au plus. Sert à `parseArgs` et au tri des noms trouvés.
 */
export const isSafeAccepted = value =>
  typeof value === 'string' && /^(?!-)[A-Za-z0-9_./-]{1,200}$/.test(value) && !/\.\.|\/\/|^\/|\/$/.test(value)

/** Le plus de fichiers acceptés par leur nom en une fermeture, et le plus qu'une question nomme. */
export const MAX_ACCEPTED = 20

/** Les valeurs de core.fsmonitor sans danger : le démon intégré de git ; toute autre est une commande. */
const FSMONITOR_SAFE = new Set(['true', 'false', 'yes', 'no', 'on', 'off', '1', '0'])

/**
 * Les dossiers de la liste jetable, en entier, sauf un dépôt git imbriqué (`isDisposable`) ; avec les liens symboliques,
 * les .pyc et les .DS_Store, où qu'ils soient.
 */
export const DISPOSABLE_DIRS = ['__pycache__', '.show-your-work', '.pytest_cache', '.mypy_cache', '.ruff_cache', 'node_modules', '.venv']

/**
 * Un fichier ignoré de la liste jetable (chemin relatif au worktree, en `/`), `isLink` : un lien symbolique. Une entrée
 * qui finit par `/` est un dépôt git imbriqué (un clone sous `.venv/src/`, par exemple), que git ne liste pas fichier par
 * fichier et que `git worktree remove` effacerait avec ses commits : jamais jetable, même dans un dossier de la liste.
 */
export const isDisposable = (path, isLink = false) => {
  if (path.endsWith('/')) return false
  if (isLink) return true
  const parts = path.split('/')
  const name = parts.at(-1) ?? ''
  if (name === '.DS_Store' || name.endsWith('.pyc')) return true
  if (parts.slice(0, -1).some(p => DISPOSABLE_DIRS.includes(p))) return true
  // Les types générés d'un mod : un dossier .claude-plugin/types/ à toute profondeur, en entier.
  return parts.slice(0, -1).some((p, i) => p === '.claude-plugin' && parts[i + 1] === 'types' && i + 1 < parts.length - 1)
}

/** Les blocs de `git worktree list --porcelain` : chemin, branche (sans refs/heads/), verrou et sa raison. */
export const parsePorcelain = text =>
  text
    .split(/\n\n+/)
    .map(block => block.split('\n').filter(Boolean))
    .filter(lines => lines.length > 0 && lines[0].startsWith('worktree '))
    .map(lines => {
      const one = key => lines.find(l => l === key || l.startsWith(`${key} `))
      const branch = one('branch')?.slice('branch '.length)
      const locked = one('locked')
      return {
        path: lines[0].slice('worktree '.length),
        ...(branch?.startsWith('refs/heads/') ? { branch: branch.slice('refs/heads/'.length) } : {}),
        ...(locked !== undefined ? { locked: locked.slice('locked'.length).trim() } : {}),
        isDetached: lines.includes('detached'),
      }
    })

/**
 * Le pid d'un verrou posé par une session de claude (« claude session <nom> (pid <pid> … », quel que soit son nom,
 * le dernier « (pid » de la ligne suivi d'un nombre de 1 à 10 chiffres), en forme : 2 à 2147483647. 0 (`kill` viserait le groupe de processus), 1 (le
 * premier processus du système) et un nombre plus grand ne désignent jamais une session : null, comme tout autre
 * verrou.
 */
export const sessionLockPid = reason => {
  const m = /^claude session .* \(pid (\d{1,10})\b/.exec(reason)
  if (!m) return null
  const pid = Number(m[1])
  return pid >= 2 && pid <= 2_147_483_647 ? m[1] : null
}

/** Le verrou d'un worktree que le script peut lever : celui d'une session de claude, son processus disparu. Rend le pid, ou null pour tout autre verrou. */
export const staleSessionLock = (reason, isAlive) => {
  const pid = sessionLockPid(reason)
  if (pid === null) return null
  return isAlive(Number(pid)) ? null : pid
}

/**
 * Le plus long qu'attend le script, juste après l'arrêt, la fin du processus d'une session qui finit de s'arrêter
 * (son verrou encore là) : observé, il disparaît dans la seconde. `FLOW_BOARD_ATTENTE_ARRET_MS` (les tests) ne peut
 * que raccourcir cette attente : un entier de millisecondes, sinon ignoré.
 */
const STOP_WAIT_MS = 5_000
const STOP_POLL_MS = 100
export const stopWaitMs = (value = process.env.FLOW_BOARD_ATTENTE_ARRET_MS) =>
  typeof value === 'string' && /^\d{1,7}$/.test(value) ? Math.min(STOP_WAIT_MS, Number(value)) : STOP_WAIT_MS

/**
 * Le plus long qu'attend le script, sous `--avec-rm` (le compte rendu du worker au relais) et avant l'arrêt, qu'une
 * session montrée occupée passe au repos : elle finit son dernier tour. `FLOW_BOARD_ATTENTE_REPOS_MS` (les tests) ne
 * peut que raccourcir cette attente : un entier de millisecondes, sinon ignoré.
 */
const REST_WAIT_MS = 60_000
const REST_POLL_MS = 2_000
export const restWaitMs = (value = process.env.FLOW_BOARD_ATTENTE_REPOS_MS) =>
  typeof value === 'string' && /^\d{1,7}$/.test(value) ? Math.min(REST_WAIT_MS, Number(value)) : REST_WAIT_MS

/** Attend `ms`, sans rien lancer ni envoyer. */
export const sleep = ms => {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** Attend, sans rien lancer ni envoyer, que `pid` disparaisse, au plus `ms` ; rend vrai s'il a disparu. */
const waitGone = (pid, ms) => {
  const end = Date.now() + ms
  while (isAlive(pid)) {
    const left = end - Date.now()
    if (left <= 0) return false
    sleep(Math.min(STOP_POLL_MS, left))
  }
  return true
}

/** Un processus vivant : `kill(pid, 0)` n'envoie aucun signal ; seul ESRCH dit qu'il a disparu, le doute le garde vivant. */
const isAlive = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code !== 'ESRCH'
  }
}

/** Une valeur citée pour un shell POSIX, entre apostrophes. */
export const shellQuote = value => `'${String(value).replace(/'/g, `'\\''`)}'`

/** Un chemin comparable : résolu (liens compris quand il existe), sans séparateur final. */
const samePath = (a, b) => {
  const norm = p => {
    let out = resolve(p)
    try {
      out = realpathSync(out)
    } catch {
      // Un chemin disparu se compare tel quel.
    }
    return out.replace(/[\\/]+$/, '')
  }
  return norm(a) === norm(b)
}

/** Un chemin sous `dir` (ou `dir` lui-même). */
const isInside = (path, dir) => samePath(path, dir) || resolve(path).startsWith(resolve(dir) + sep)

/**
 * git dans `cwd`, sans fin de ligne finale ; core.fsmonitor forcé à faux (aucune commande lancée par
 * git status), sans verrou facultatif (git status ne réécrit pas l'index d'une session au travail) ; `ok` :
 * les codes de sortie acceptés en plus de 0 (rend alors null).
 */
const git = (cwd, args, ok = []) => {
  try {
    return execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).replace(/\n$/, '')
  } catch (err) {
    if (ok.includes(err.status)) return null
    throw new ClosingError(`git ${args.join(' ')} a échoué : ${String(err.stderr || err.message).trim()}`)
  }
}

/** La valeur de core.fsmonitor lue dans `cwd` (sa config propre comprise) : une commande arrête tout. */
const checkFsmonitor = (cwd, where) => {
  let value
  try {
    value = execFileSync('git', ['config', '--get', 'core.fsmonitor'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (err) {
    if (err.status === 1) return
    throw new ClosingError(`git config --get core.fsmonitor a échoué ${where} : ${String(err.stderr || err.message).trim()}`)
  }
  if (!FSMONITOR_SAFE.has(value.toLowerCase())) throw new Stop(`core.fsmonitor ${where} vaut une commande, que git status exécuterait : ne lance aucune autre commande git, dis-le à la personne`)
}

/** Les sessions de `claude agents --json` (`all` : arrêtées comprises) ; une sortie illisible : rien n'est sûr. */
const agents = all => {
  const bin = process.env.FLOW_BOARD_CLAUDE || 'claude'
  let out
  try {
    out = execFileSync(bin, ['agents', '--json', ...(all ? ['--all'] : [])], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 16 * 1024 * 1024 })
  } catch (err) {
    throw new ClosingError(`claude agents --json${all ? ' --all' : ''} a échoué : ${String(err.stderr || err.message).trim()}`)
  }
  let list
  try {
    list = JSON.parse(out)
  } catch {
    throw new ClosingError(`claude agents --json${all ? ' --all' : ''} : sortie illisible`)
  }
  if (!Array.isArray(list)) throw new ClosingError(`claude agents --json${all ? ' --all' : ''} : pas une liste`)
  return list.filter(a => a !== null && typeof a === 'object')
}

/** Une session au repos : "status": "idle" et pas "state": "working" ; tout autre état (absent, inconnu) fait attendre. */
export const isIdle = a => a.status === 'idle' && a.state !== 'working'

/**
 * Une session d'arrière-plan montrée "status": "idle" avec "state": "working", sous un id en forme : l'état qu'une
 * session finie peut garder des heures, mais aussi celui d'une session qui attend une tâche de fond, sans avoir fini.
 */
const isFrozenEntry = a => a !== null && typeof a === 'object' && a.kind === 'background' && a.status === 'idle' && a.state === 'working' && isSafeSession(a.id)

/** Deux entrées de `claude agents --json` égales champ par champ (l'ordre des clés n'y compte pas). */
const sameEntry = (a, b) => {
  if (a === null || typeof a !== 'object' || b === null || typeof b !== 'object') return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && JSON.stringify(a[k]) === JSON.stringify(b[k]))
}

/** Une session montrée arrêtée par `--all` : sans pid, en "state": "stopped" ou "done". */
export const isShownStopped = a => (a.pid === undefined || a.pid === null) && (a.state === 'stopped' || a.state === 'done')

/** L'entrée d'une session par son id (court ou complet). */
const isSession = (a, id) => a.id === id || a.sessionId === id

/** La branche que l'app crée pour ce worktree : claude/<nom>-<suffixe>, jamais celle d'un envoi suivant (<nom>-2-…). */
const isAppBranch = (branch, name) => branch.startsWith(`claude/${name}-`) && /^[A-Za-z0-9._-]+$/.test(branch.slice(`claude/${name}-`.length)) && !/^\d+(?:-|$)/.test(branch.slice(`claude/${name}-`.length))

/**
 * Lit les arguments ; une valeur hors forme : ÉCHEC, aucune commande lancée. `--accepte` (répétable, `MAX_ACCEPTED` au
 * plus, sans doublon) : un fichier ignoré hors de la liste jetable que la personne a accepté par son nom pour cette
 * fermeture ; jamais avec le constat du retrait, où l'arbre n'est plus jugé.
 */
export const parseArgs = argv => {
  const out = { branches: [], accepted: [], isAfterStop: false, isRemovalCheck: false, withRm: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = () => {
      if (i + 1 >= argv.length) throw new ClosingError(`${arg} attend une valeur`)
      return argv[++i]
    }
    if (arg === '--apres-arret') out.isAfterStop = true
    else if (arg === '--constat-retrait') out.isRemovalCheck = true
    else if (arg === '--avec-rm') out.withRm = true
    else if (arg === '--worktree') {
      const v = value()
      if (!isSafeWorktreeName(v)) throw new ClosingError(`nom de worktree hors forme : ${JSON.stringify(v)}`)
      out.worktree = v
    } else if (arg === '--branche') {
      const v = value()
      if (!isSafeBranch(v)) throw new ClosingError(`branche hors forme : ${JSON.stringify(v)}`)
      out.branches.push(v)
    } else if (arg === '--session') {
      const v = value()
      if (!isSafeSession(v)) throw new ClosingError(`id de session hors forme : ${JSON.stringify(v)}`)
      out.session = v
    } else if (arg === '--accepte') {
      const v = value()
      if (!isSafeAccepted(v)) throw new ClosingError(`fichier accepté hors forme : ${JSON.stringify(v)}`)
      if (out.accepted.includes(v)) throw new ClosingError(`fichier accepté en double : ${JSON.stringify(v)}`)
      out.accepted.push(v)
    } else throw new ClosingError(`argument inconnu : ${JSON.stringify(arg)}`)
  }
  if (!out.worktree) throw new ClosingError('--worktree <nom> manque')
  if (out.accepted.length > MAX_ACCEPTED) throw new ClosingError(`plus de ${MAX_ACCEPTED} fichiers acceptés (${out.accepted.length})`)
  if (out.accepted.length > 0 && out.isRemovalCheck) throw new ClosingError('--accepte ne se donne pas au constat du retrait (--constat-retrait) : l’arbre n’y est plus jugé')
  return out
}

/**
 * Les vérifications, dans `cwd` (le dossier de la mission) ; rend le verdict et ses lignes. Ne lève que
 * `ClosingError` (ÉCHEC) ; un arrêt ou une attente sont des verdicts.
 */
export const check = (argv, cwd = process.cwd()) => {
  const args = parseArgs(argv)
  const once = () => {
    const lines = []
    try {
      return verdict(args, cwd, lines)
    } catch (err) {
      if (err instanceof Stop) return { verdict: err.kind === 'wait' || err.kind === 'busy' || err.kind === 'stopping' ? 'ATTENDRE' : 'ARRÊT', reason: err.message, lines, ...(err.kind === 'stopping' ? { stopping: err.pid } : {}), ...(err.kind === 'busy' ? { isBusy: true, agent: err.agent } : {}), ...(err.accept !== undefined ? { accept: err.accept } : {}) }
      throw err
    }
  }
  const first = once()
  // Le compte rendu du worker au relais (`--avec-rm`), avant l'arrêt, hors du constat du retrait : sa session, montrée
  // occupée, finit son dernier tour. La relire jusqu'à ce qu'elle soit au repos, au plus `restWaitMs`, chaque lecture
  // refaisant toutes les vérifications depuis le début. Un SÛR ou un DÉJÀ RETIRÉ (qui imprime claude stop pour une
  // session encore lancée dans son worktree retiré, au repos) ne vaut que sur deux lectures de suite, dans le même
  // état de session, une pause entière entre elles : un repos d'un instant (un tour relancé
  // juste après) n'arrête jamais la session. Tout autre verdict lu pendant l'attente (un ARRÊT de l'arbre qu'écrit la
  // session à son dernier tour, ATTENDRE d'une session qui démarre, une lecture ratée de git ou de claude agents) est
  // provisoire : la relecture continue. À la fin de l'attente sans deux lectures au repos, ATTENDRE, comme avant
  // l'attente (la première lecture l'avait rendu), sans claude stop, sauf dans la ligne « suite » d'une session figée
  // (`frozen`), qui ne le propose que pour l'accord de la personne. Attendre n'arrête rien et ne retire rien.
  if (first.isBusy && args.withRm && !args.isAfterStop && !args.isRemovalCheck) {
    const ms = restWaitMs()
    const poll = Math.min(REST_POLL_MS, Math.max(50, Math.floor(ms / 20)))
    // Une horloge monotone : un recul de l'heure du poste n'allonge pas l'attente.
    const end = performance.now() + ms
    let last = first
    // Le verdict qui clôt l'attente sur deux lectures de suite dans le même état de session : SÛR ou DÉJÀ RETIRÉ, quel
    // que soit l'état de la session (au repos, et claude stop imprimé ; arrêtée ; absente).
    const isCalm = r => r.verdict === 'SÛR' || r.verdict === 'DÉJÀ RETIRÉ'
    const stateFr = { idle: 'au repos', stopped: 'arrêtée', absent: 'absente de claude agents', app: 'de l’app' }
    let calmReads = 0
    // Une session figée : chaque lecture de l'attente, la première comprise, la montre occupée sous la même entrée,
    // d'arrière-plan, "idle" et "working" (`isFrozenEntry`) ; une lecture d'un autre verdict ou d'une autre entrée casse
    // le constat. Il ne change que la ligne « suite » (`nextStep`) : le verdict reste ATTENDRE, rien n'est arrêté.
    let isFrozen = isFrozenEntry(first.agent)
    let reads = 1
    for (;;) {
      if (calmReads >= 2) return last
      const left = end - performance.now()
      // La lecture qui confirmerait un repos veut sa pause entière : sinon, ATTENDRE.
      if (calmReads === 1 && left < poll) return { verdict: 'ATTENDRE', reason: `la session vient d’être vue ${stateFr[last.session] ?? 'hors de l’occupation'}, sans seconde lecture dans le même état avant la fin de l’attente (${ms} ms) : remets la fermeture à plus tard`, lines: [] }
      if (left <= 0)
        return last.isBusy
          ? { ...last, reason: `${last.reason} (toujours occupée après ${ms} ms d’attente)`, ...(isFrozen && reads >= 2 ? { frozen: { id: first.agent.id, ms, reads, poll } } : {}) }
          : { verdict: 'ATTENDRE', reason: `pendant l’attente du repos de la session (${ms} ms), la dernière lecture a rendu « ${last.reason ? `${last.verdict} : ${last.reason}` : last.verdict} » : remets la fermeture à plus tard`, lines: [] }
      sleep(Math.min(poll, left))
      let next
      try {
        next = once()
      } catch (err) {
        if (!(err instanceof ClosingError)) throw err
        next = { verdict: 'ÉCHEC', reason: err.message, lines: [] }
      }
      calmReads = isCalm(next) ? (calmReads > 0 && next.session === last.session ? calmReads + 1 : 1) : 0
      isFrozen = isFrozen && next.isBusy === true && sameEntry(next.agent, first.agent)
      reads += 1
      last = next
    }
  }
  if (first.stopping === undefined) return first
  // Juste après l'arrêt, la session finit de s'arrêter (son verrou, son processus encore là) : attendre sa fin, au
  // plus quelques secondes, puis tout revérifier depuis le début (worktrees, sessions, fusion, arbre, instantanés,
  // verrou) : rien de ce qui a été lu avant sa fin ne compte. Toujours là : ATTENDRE, relancer la même commande.
  const ms = stopWaitMs()
  if (!waitGone(Number(first.stopping), ms)) return { verdict: 'ATTENDRE', reason: `session encore en arrêt (processus ${first.stopping} toujours là après ${ms} ms) : relance cette commande`, lines: [] }
  const again = once()
  // Un autre processus de session en arrêt à la deuxième lecture : le même ATTENDRE, sans attendre de nouveau.
  return again.stopping === undefined ? again : { verdict: 'ATTENDRE', reason: `session encore en arrêt (processus ${again.stopping}) : relance cette commande`, lines: [] }
}

const verdict = (args, cwd, lines) => {
  const isApp = args.session?.startsWith('local_') === true
  checkFsmonitor(cwd, 'dans ce dossier')
  const porcelain = git(cwd, ['worktree', 'list', '--porcelain'])
  const blocks = parsePorcelain(porcelain)
  const repo = blocks[0]?.path
  if (!repo) throw new ClosingError('git worktree list --porcelain : aucun bloc')
  const work = git(cwd, ['branch', '--show-current'])
  if (!isSafeBranch(work)) throw new Stop(`la branche de travail de ce dossier est hors forme ou absente (${JSON.stringify(work)}) : HEAD détachée ?`)
  lines.push(`branche de travail : ${work}`)
  const expected = join(repo, '.claude', 'worktrees', args.worktree)
  const isOurs = b => args.branches.includes(b) || isAppBranch(b, args.worktree)
  // Le seul worktree sans branche qui se ferme : à HEAD détachée (ce que laisse l'archivage d'une session de l'app), dans
  // le dossier attendu, qui existe ; un autre bloc sans branche connue arrête quand la session y est listée, et n'est pas
  // lu sinon.
  const isExpectedDetached = b => b.isDetached === true && b.branch === undefined && samePath(b.path, expected) && existsSync(expected)

  // La session, dans le CLI : lue avant tout le reste, son cwd désigne le worktree. Pour l'app, claude agents ne la
  // montre pas, mais montrerait une autre session dans le worktree : illisible, rien n'est sûr (ÉCHEC), comme au CLI.
  const running = agents(false)
  const own = args.session ? running.find(a => isSession(a, args.session)) : undefined

  // Le bloc du worktree : celui du cwd de la session, sinon celui d'une branche connue, sinon le dossier attendu à HEAD
  // détachée ; jamais un chemin deviné.
  let block
  const found = blocks.filter(b => b.branch !== undefined && isOurs(b.branch))
  // Le dossier attendu à HEAD détachée ne se ferme que s'il est le seul candidat : un autre bloc qui porte une branche
  // connue (un autre worktree, ou le dossier de la mission quand sa branche est donnée) arrête, dans les deux chemins,
  // pour que la vérification d'après l'arrêt juge le même worktree que celle d'avant.
  const ambiguous = `le worktree ${expected} existe sans l'une des branches connues (HEAD détachée, rebase ou bisect en cours ?)`
  // Une session encore lancée dans son worktree déjà retiré (le dossier attendu disparu) : le cas « déjà retiré ».
  const isGoneUnder = own !== undefined && typeof own.cwd === 'string' && samePath(own.cwd, expected) && !existsSync(expected)
  if (own && typeof own.cwd === 'string' && !isGoneUnder) {
    block = blocks.find(b => samePath(b.path, own.cwd))
    if (!block) throw new Stop(`la session ${args.session} tourne hors d'un worktree de ce dépôt (${JSON.stringify(own.cwd)})`)
    if (!isExpectedDetached(block) && (!block.branch || !isOurs(block.branch))) throw new Stop(`le worktree de la session porte une branche inattendue (${JSON.stringify(block.branch ?? 'HEAD détachée')}), pas l'une des branches connues`)
    // La session dans le dossier attendu détaché pendant qu'un autre bloc porte une branche connue, ou dans un autre worktree
    // pendant que le dossier attendu est détaché : après l'arrêt, le second chemin verrait deux candidats.
    const detachedBlock = blocks.find(isExpectedDetached)
    if (detachedBlock !== undefined && (block !== detachedBlock || found.length > 0)) throw new Stop(ambiguous)
  } else {
    if (found.length > 1) throw new Stop(`plusieurs worktrees portent une branche connue (${found.map(b => b.branch).join(', ')}) : lequel fermer ?`)
    block = found[0]
    // Sans bloc d'une branche connue : le dossier attendu à HEAD détachée se juge comme un worktree (après claude stop,
    // la session n'est plus listée, et c'est ce chemin qui joue). Avec un tel bloc, le dossier attendu détaché arrête.
    const detachedBlock = blocks.find(isExpectedDetached)
    if (block && detachedBlock) throw new Stop(ambiguous)
    if (!block) block = detachedBlock
  }
  if (!block) {
    // Aucun bloc : le dossier attendu ne doit plus exister, et la branche doit être fusionnée.
    const other = blocks.find(b => samePath(b.path, expected))
    if (other) throw new Stop(`le worktree ${expected} existe sans l'une des branches connues (HEAD détachée, rebase ou bisect en cours ?)`)
    if (existsSync(expected)) throw new Stop(`le dossier ${expected} existe encore sans bloc dans git worktree list : n'y touche pas`)
    absentBranches(cwd, args, work, lines)
    // Pour le constat du retrait (la seule garde avant claude rm), la session se juge comme après l'arrêt : montrée
    // arrêtée (sans pid, en stopped ou done) ou absente ; encore en marche, ou listée par --all sans être arrêtée : ARRÊT.
    const seen = {}
    const session = sessionState(args, running, expected, isApp, lines, args.isRemovalCheck, seen)
    // Le constat d'une ligne qui finit par claude rm (`--avec-rm`, que la ligne lui passe) : la session encore montrée
    // arrêtée sous l'id court exact, comme au tirage de la ligne ; absente ou montrée sous un autre id (retirée entre-temps),
    // claude rm viserait peut-être une autre session (il accepte une partie d'un nom) : ARRÊT, la chaîne s'arrête avant lui.
    if (args.isRemovalCheck && args.withRm && rmChoice(args, isApp, session, seen.id).rmId === undefined)
      throw new Stop('la session n’est plus montrée arrêtée par claude agents --all sous l’id court exact reçu par --session : ne lance pas claude rm')
    return { verdict: 'DÉJÀ RETIRÉ', lines, session }
  }
  const worktree = block.path
  const isDetached = block.branch === undefined
  lines.push(`worktree : ${worktree}`, isDetached ? 'branche : aucune (HEAD détachée)' : `branche : ${block.branch}`)
  if (!isInside(worktree, join(repo, '.claude', 'worktrees')) || samePath(worktree, join(repo, '.claude', 'worktrees')) || !isQuotableDir(worktree)) throw new Stop(`le worktree ${JSON.stringify(worktree)} n'est pas un worktree de worker (<dépôt>/.claude/worktrees/<nom>, sans apostrophe, droite ou typographique, ni caractère de contrôle, séparateur de ligne ou marque bidirectionnelle)`)
  if (samePath(worktree, cwd) || isInside(cwd, worktree)) throw new Stop('le worktree à fermer est ce dossier')
  if (!isDetached && block.branch === work) throw new Stop('la branche du worktree est la branche de travail de ce dossier')
  // Après l'arrêt, le verrou d'une session dont le processus vit encore, alors que claude agents ne montre plus aucune
  // session en marche pour ce worker ni dans ce worktree (une session arrêtée quitte cette liste) : elle finit de
  // s'arrêter. Rien d'autre ne se lit avant sa fin (l'arbre, la fusion), et `check` revérifie tout une fois qu'elle a
  // disparu. Une session encore listée n'a pas été arrêtée : ARRÊT, la session tourne encore. Une session de l'app
  // n'est jamais dans claude agents : son verrou garde l'ARRÊT d'un verrou étranger (lockState), sans attente.
  if (args.isAfterStop && !isApp && block.locked !== undefined) {
    const pid = sessionLockPid(block.locked)
    const own = args.session !== undefined ? running.find(a => isSession(a, args.session)) : undefined
    const other = running.find(a => typeof a.cwd === 'string' && isInside(a.cwd, worktree) && !(args.session !== undefined && isSession(a, args.session)))
    // Encore listée, la session n'a pas été arrêtée : la raison vraie, pas celle d'un verrou étranger. Seule celle du
    // worker (son id connu) s'arrête ; une autre session dans le worktree n'est jamais à arrêter : la personne décide.
    if (pid !== null && isAlive(Number(pid)) && own) throw new Stop(`la session ${JSON.stringify(own.id)} tourne encore : arrête-la d'abord (claude stop), puis relance cette vérification`)
    if (pid !== null && isAlive(Number(pid)) && other) throw new Stop('une autre session tourne encore dans le worktree : n’y touche pas (ne l’arrête pas), demande à la personne')
    if (pid !== null && isAlive(Number(pid))) throw new Stop(`session encore en arrêt (processus ${pid})`, 'stopping', pid)
  }
  checkFsmonitor(worktree, 'sur le worktree')
  let detachedAt
  if (isDetached) {
    detachedAt = detachedHead(cwd, worktree, porcelain, work, args.worktree, lines)
    // Le verdict d'après le retrait, acquis avant lui : sans branche dans le worktree, les branches connues se jugent
    // comme celles d'un worktree absent, sinon le constat du retrait s'arrêterait une fois le worktree parti. Puis les
    // commits du worker, à reconnaître par la discussion, ceux de chaque branche connue fusionnée.
    for (const branch of absentBranches(cwd, args, work, lines)) lines.push(...workerCommits(cwd, branch, work))
  } else {
    lines.push(...workerCommits(cwd, block.branch, work))
    merged(cwd, block.branch, work, lines)
  }
  const outside = cleanTree(worktree, lines, args.accepted)
  if (outside.length > 0) {
    // L'arrêt de l'arbre d'aujourd'hui, toujours. La question qui fait accepter ces fichiers par leur nom ne s'y joint
    // que si leurs noms s'y prêtent (MAX_ACCEPTED au plus, chacun en forme) et que les vérifications suivantes passent,
    // leurs lignes jetées (ni claude stop ni commande sur un ARRÊT) ; l'une d'elles arrête, attend ou échoue : l'arrêt seul.
    const stop = new Stop(`des fichiers ignorés hors de la liste jetable : ${listOf(outside)}`)
    if (outside.length <= MAX_ACCEPTED && outside.every(isSafeAccepted)) {
      try {
        snapshots(cwd, worktree, work, [])
        // Un verrou étranger n'arrête qu'après l'arrêt (`lockState`) : jugé ici dès avant, pour ne pas demander un
        // accord que l'arrêt rendrait vain.
        if (block.locked !== undefined && sessionLockPid(block.locked) === null) throw new Stop('verrou étranger')
        lockState(block, args.isAfterStop, [])
        sessionState(args, running, worktree, isApp, [], args.isAfterStop)
        // La question nomme le worktree jugé, celui dont les fichiers partiraient (son dossier sous .claude/worktrees/).
        stop.accept = { worktree: basename(worktree), files: outside }
      } catch (err) {
        if (!(err instanceof Stop) && !(err instanceof ClosingError)) throw err
      }
    }
    throw stop
  }
  snapshots(cwd, worktree, work, lines)
  const unlock = lockState(block, args.isAfterStop, lines)
  const seen = {}
  const session = sessionState(args, running, worktree, isApp, lines, args.isAfterStop, seen)
  if (!args.isAfterStop) return { verdict: 'SÛR', lines, session }
  lines.push(`commande : ${unlock ? `git worktree unlock ${shellQuote(worktree)}, puis ` : ''}git worktree remove ${shellQuote(worktree)} (sans option ; ${isDetached ? `HEAD détachée ${detachedAt}, aucune branche n'y est sortie` : `la branche ${block.branch} reste`})`)
  // claude rm seulement sous --avec-rm, pour une session du CLI connue, montrée arrêtée par claude agents --all sous
  // l'id court exact qu'a reçu --session (claude rm accepte une partie d'un nom : jamais une autre forme).
  const { rmId, withheld } = rmChoice(args, isApp, session, seen.id)
  const chain = removalChain({ worktree, unlock, args, rmId })
  if (chain === null) {
    if (args.withRm) lines.push(`claude rm : pas de ligne « en une fois » (chemin du script ou du worktree qu’elle ne citerait pas sûrement)`)
    return { verdict: 'SÛR', lines, session }
  }
  lines.push(`en une fois : ${chain}`)
  if (withheld !== '') lines.push(`claude rm : pas dans la ligne (${withheld})`)
  return { verdict: 'SÛR', lines, session, chain: rmId !== undefined ? 'rm' : 'plain' }
}

/**
 * claude rm dans la ligne « en une fois » : seulement sous `--avec-rm`, pour une session du CLI connue, montrée arrêtée
 * par claude agents --all (`shownId`, l'id sous lequel elle y est) sous l'id court exact qu'a reçu `--session` (claude rm
 * accepte une partie d'un nom : jamais une autre forme). Sinon, sous `--avec-rm`, la raison qui le retient, que la
 * sortie dit : la discussion ne le croit pas lancé par la ligne, et ne le lance pas à part.
 */
export const rmChoice = (args, isApp, session, shownId) => {
  if (!args.withRm) return { rmId: undefined, withheld: '' }
  if (isApp) return { rmId: undefined, withheld: 'session de l’app' }
  if (args.session === undefined) return { rmId: undefined, withheld: 'aucune session connue' }
  if (session !== 'stopped') return { rmId: undefined, withheld: 'session absente de claude agents --all' }
  if (shownId !== args.session) return { rmId: undefined, withheld: 'l’id reçu par --session n’est pas celui sous lequel claude agents --all la montre' }
  if (!isShortId(args.session)) return { rmId: undefined, withheld: 'l’id reçu par --session n’a pas la forme d’un id court (8 signes hexadécimaux)' }
  return { rmId: args.session, withheld: '' }
}

/** L'id court d'une session du CLI, celui que `claude rm` reçoit (`relayShortId` côté mod) : 8 signes hexadécimaux. */
export const isShortId = value => typeof value === 'string' && /^[0-9a-f]{8}$/.test(value)

/** Le chemin de ce script, que la ligne « en une fois » relance pour constater le retrait. */
const SELF = fileURLToPath(import.meta.url)

/**
 * La ligne « en une fois », sur SÛR après l'arrêt : le déverrouillage s'il en faut un, le retrait, puis ce script
 * relancé avec `--constat-retrait` (code 0 seulement sur DÉJÀ RETIRÉ), et, avec `rmId`, `claude rm` ; liés par `&&`,
 * la chaîne s'arrête à la première commande en échec : jamais `claude rm` sans retrait constaté. Les valeurs y
 * passent par `shellQuote`, après les gardes de forme de `parseArgs` ; un chemin de script ou de worktree qui ne se
 * cite pas sûrement (apostrophe, contrôle, séparateur de ligne, marque bidirectionnelle) : aucune ligne (null).
 */
export const removalChain = ({ worktree, unlock, args, rmId, script = SELF }) => {
  if (!isQuotableDir(script) || !isQuotableDir(worktree)) return null
  // Avec claude rm au bout, le constat le sait (`--avec-rm`) : il redemande la session arrêtée sous l'id court exact.
  const check = ['--worktree', shellQuote(args.worktree), ...args.branches.flatMap(b => ['--branche', shellQuote(b)]), ...(args.session !== undefined ? ['--session', shellQuote(args.session)] : []), '--constat-retrait', ...(rmId !== undefined ? ['--avec-rm'] : [])]
  return [
    ...(unlock ? [`git worktree unlock ${shellQuote(worktree)}`] : []),
    `git worktree remove ${shellQuote(worktree)}`,
    `node ${shellQuote(script)} ${check.join(' ')}`,
    ...(rmId !== undefined ? [`claude rm ${shellQuote(rmId)}`] : []),
  ].join(' && ')
}

/**
 * Les commits propres au worker, 10 au plus, à reconnaître par la discussion, avec un libellé qui dit d'où ils
 * viennent : la branche pas encore fusionnée, ses commits absents de la branche de travail ; fusionnée par un
 * commit de fusion M de la première lignée de la branche de travail (son second parent : la tête de la branche ;
 * le plus ancien qui apporte un commit), `M^1..M^2` ; sinon (avance rapide, M introuvable), le script le dit et
 * liste les 10 derniers de la branche, ceux de la branche de travail compris, comme avant.
 */
const workerCommits = (cwd, branch, work) => {
  const list = range => git(cwd, ['log', '--oneline', '-10', ...range]).split('\n').filter(Boolean).map(l => `  ${l}`)
  const head = `refs/heads/${branch}`
  if (git(cwd, ['merge-base', '--is-ancestor', head, `refs/heads/${work}`], [1]) === null)
    return [`commits du worker (propres à ${branch}, pas encore dans ${work}) :`, ...list([`refs/heads/${work}..${head}`])]
  const tip = git(cwd, ['rev-parse', '--verify', `${head}^{commit}`])
  // Chaque fusion de la première lignée de la branche de travail, depuis le départ de la branche : « M P1 P2 ».
  const merges = git(cwd, ['rev-list', '--first-parent', '--merges', '--parents', `${head}..refs/heads/${work}`])
    .split('\n')
    .map(l => l.split(' '))
    .filter(parts => parts.length === 3 && parts[2] === tip)
    .reverse()
  const m = merges.find(([, p1, p2]) => git(cwd, ['rev-list', '--count', `${p1}..${p2}`]) !== '0')
  if (m) return [`commits du worker (propres à ${branch}, fusionnés par le commit de fusion ${m[0].slice(0, 12)}) :`, ...list([`${m[1]}..${m[2]}`])]
  return [`commits de ${branch} (fusion sans commit de fusion : commits du worker non distinguables ; les 10 derniers de la branche) :`, ...list([head])]
}

/**
 * Les branches connues d'un worktree absent, celles que le constat du retrait juge : lève l'arrêt, sinon ajoute leurs
 * lignes. Chaque branche donnée par `--branche` qui existe doit être fusionnée (l'arrêt de `merged`). Une branche que
 * l'app a créée (claude/<nom>-<suffixe>), reconnue par son seul nom et pas donnée, non fusionnée, est gardée et nommée
 * (« branche gardée, non fusionnée : <nom> ») : celle d'un envoi ancien du même nom ; jamais supprimée. La garder exige
 * une preuve que le travail du worker est fusionné : une autre branche connue, fusionnée (la branche de travail, sortie
 * dans ce dossier, a toujours un bloc : donnée, elle est une branche connue portée par un bloc, et `verdict` arrête avant
 * d'appeler cette fonction, worktree absent comme à HEAD détachée) ; sans elle, l'arrêt de `merged` pour la première
 * branche gardée. Aucune branche connue n'existe : l'arrêt, rien ne prouve que le travail est fusionné. Rend les branches
 * connues fusionnées, dans l'ordre de leurs lignes.
 */
const absentBranches = (cwd, args, work, lines) => {
  const named = args.branches.filter(b => git(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`], [1]) !== null)
  // Une branche de l'app aussi donnée par --branche se juge comme une branche donnée. Le nom entier, sans refs/heads/ :
  // le nom court deviendrait heads/claude/… quand une étiquette porte le même nom, et la branche serait sautée.
  const app = git(cwd, ['for-each-ref', '--format=%(refname)', 'refs/heads/claude/'])
    .split('\n')
    .map(ref => ref.slice('refs/heads/'.length))
    .filter(b => b !== '' && isAppBranch(b, args.worktree) && !args.branches.includes(b))
  if (named.length === 0 && app.length === 0) throw new Stop('aucune des branches connues n’existe dans ce dépôt, et le worktree est absent : rien ne prouve que son travail est fusionné')
  const proven = []
  for (const branch of named) {
    lines.push(`branche : ${branch}`)
    merged(cwd, branch, work, lines)
    proven.push(branch)
  }
  const kept = []
  for (const branch of app) {
    // Toujours par refs/heads/ : une étiquette du même nom masquerait la branche.
    if (git(cwd, ['merge-base', '--is-ancestor', `refs/heads/${branch}`, `refs/heads/${work}`], [1]) === null) {
      kept.push(branch)
      continue
    }
    lines.push(`branche : ${branch}`)
    merged(cwd, branch, work, lines)
    proven.push(branch)
  }
  if (kept.length > 0 && proven.length === 0) {
    lines.push(`branche : ${kept[0]}`)
    merged(cwd, kept[0], work, lines)
  }
  for (const branch of kept) lines.push(`branche gardée, non fusionnée : ${branch}`)
  return proven
}

/** Les fichiers d'état qu'un rebase, un `git am`, un bisect, une fusion, un cherry-pick ou un revert laissent en cours, propres au worktree. */
const OPERATIONS = ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'sequencer', 'BISECT_LOG', 'BISECT_START']

/** La ligne `HEAD <sha>` du bloc de `git worktree list --porcelain` dont le chemin est `path`, ou null. */
const porcelainHead = (text, path) => {
  for (const block of text.split(/\n\n+/)) {
    const lines = block.split('\n')
    if (!lines[0]?.startsWith('worktree ') || !samePath(lines[0].slice('worktree '.length), path)) continue
    const head = lines.find(l => l.startsWith('HEAD '))
    return head !== undefined && /^[0-9a-f]{40,64}$/.test(head.slice(5)) ? head.slice(5) : null
  }
  return null
}

/**
 * Un worktree à HEAD détachée, dans le dossier attendu : son dossier git est l'un de ceux du dépôt, rien n'y est en cours
 * (rebase, bisect, fusion, cherry-pick, revert), le commit de sa HEAD (la ligne `HEAD` de son bloc, relue pareille dans
 * le worktree, jamais la HEAD du dossier de la mission) est dans la branche de travail, et aucun commit de son journal de
 * la HEAD ni son ORIG_HEAD, que son retrait efface, n'est hors de toute branche, étiquette ou branche distante. Rend le
 * hash court ; sinon lève l'arrêt.
 */
const detachedHead = (cwd, worktree, porcelain, work, name, lines) => {
  const common = git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  const gitDir = git(worktree, ['rev-parse', '--absolute-git-dir'])
  if (!isInside(gitDir, join(common, 'worktrees')) || samePath(gitDir, join(common, 'worktrees'))) throw new Stop(`le dossier git du worktree ${name} n’est pas l’un de ceux du dépôt (${JSON.stringify(gitDir)}) : rien n'est retiré`)
  for (const op of OPERATIONS) {
    if (existsSync(resolve(worktree, git(worktree, ['rev-parse', '--path-format=absolute', '--git-path', op])))) throw new Stop(`un rebase, un bisect, une fusion ou un cherry-pick est en cours dans le worktree ${name} : rien n'est retiré`)
  }
  const listed = porcelainHead(porcelain, worktree)
  const head = git(worktree, ['rev-parse', '--verify', 'HEAD^{commit}'])
  if (listed === null || listed !== head) throw new Stop(`la HEAD du worktree ${name} ne se relit pas comme git worktree list la donne : rien n'est retiré`)
  if (git(cwd, ['merge-base', '--is-ancestor', head, `refs/heads/${work}`], [1]) === null) throw new Stop(`la HEAD détachée du worktree ${name} n'est pas dans la branche de travail : rien n'est retiré`)
  // Le journal de la HEAD du worktree et son ORIG_HEAD, propres à lui, que git worktree remove efface : un commit qu'eux
  // seuls portent serait perdu. Lu par rev-list, qui ne lance aucun programme de la config du worktree (git log lirait
  // log.showSignature et lancerait gpg.program) ; une ligne qui n'est pas un hash : rien n'est sûr.
  const logged = [...new Set(git(worktree, ['rev-list', '--walk-reflogs', 'HEAD']).split('\n').filter(Boolean))]
  const orig = git(worktree, ['rev-parse', '--verify', '--quiet', 'ORIG_HEAD^{commit}'], [1])
  if (orig !== null && !logged.includes(orig)) logged.push(orig)
  const odd = logged.find(sha => !/^[0-9a-f]{40,64}$/.test(sha))
  if (odd !== undefined) throw new ClosingError(`le journal de la HEAD du worktree ${name} porte une ligne qui n'est pas un hash (${JSON.stringify(odd)})`)
  if (logged.length > 0) {
    let count
    try {
      count = execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', 'rev-list', '--count', '--stdin', '--not', '--branches', '--tags', '--remotes'], { cwd, encoding: 'utf8', input: `${logged.join('\n')}\n`, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
    } catch (err) {
      throw new ClosingError(`git rev-list --count --stdin a échoué : ${String(err.stderr || err.message).trim()}`)
    }
    if (count !== '0') throw new Stop(`le journal de la HEAD du worktree ${name} ou son ORIG_HEAD portent ${count} commit(s) sur aucune branche (git -C ${shellQuote(worktree)} rev-list --walk-reflogs HEAD, et git -C ${shellQuote(worktree)} rev-parse ORIG_HEAD) : rien n'est retiré`)
  }
  const short = git(cwd, ['rev-parse', '--short', head])
  lines.push(`HEAD détachée : ${short}, dans ${work} (vérifié)`)
  return short
}

/** La branche entièrement contenue dans la branche de travail ; N, ses commits que le CLI dit non poussés. */
const merged = (cwd, branch, work, lines) => {
  // Toujours par refs/heads/ : une étiquette du même nom masquerait la branche.
  if (git(cwd, ['merge-base', '--is-ancestor', `refs/heads/${branch}`, `refs/heads/${work}`], [1]) === null) {
    const left = git(cwd, ['rev-list', '--count', `refs/heads/${work}..refs/heads/${branch}`])
    throw new Stop(`${left} commit(s) de ${branch} ne sont pas dans ${work} (git log ${shellQuote(`refs/heads/${work}..refs/heads/${branch}`)} --oneline) : la fermeture ne fusionne jamais`)
  }
  const unpushed = git(cwd, ['rev-list', '--count', `refs/heads/${branch}`, '--not', '--remotes'])
  lines.push(`fusion : ${branch} est entièrement dans ${work} (vérifié) ; ${unpushed} de ses commits ne sont sur aucun dépôt distant`)
}

/**
 * Un nom lu du disque, tel qu'il s'imprime : tel quel s'il se cite sûrement (`isQuotableDir`), sinon entre guillemets,
 * chaque signe qui ne se cite pas (saut de ligne, contrôle, apostrophe, marque bidirectionnelle) écrit `\u{…}` : un nom
 * ne fabrique jamais une ligne de la sortie.
 */
const printable = name =>
  isQuotableDir(name) ? name : `"${[...name].map(c => (isQuotableDir(c) && c !== '"' && c !== '\\' ? c : `\\u{${c.codePointAt(0).toString(16)}}`)).join('')}"`

/** Les 20 premiers noms d'une liste, chacun imprimable (`printable`), puis le compte des autres. */
const listOf = files => `${files.slice(0, 20).map(printable).join(', ')}${files.length > 20 ? ` (et ${files.length - 20} autres)` : ''}`

/**
 * Rien de modifié ni de non suivi ; parmi les fichiers ignorés, seulement la liste jetable, et, avec `accepted`
 * (`--accepte`), exactement l'ensemble des fichiers acceptés par leur nom : un de plus ou un de moins arrête. Sans
 * `--accepte`, rend les fichiers ignorés hors liste quand eux seuls arrêtent (`verdict` lève l'arrêt et décide de la
 * question) ; sinon une liste vide.
 */
const cleanTree = (worktree, lines, accepted = []) => {
  const status = git(worktree, ['status', '--porcelain', '--untracked-files=all', '-z'])
  const changed = status.split('\0').filter(Boolean)
  if (changed.length > 0) throw new Stop(`l'arbre du worktree porte des fichiers modifiés ou non suivis : ${changed.slice(0, 20).map(l => l.slice(3)).join(', ')}${changed.length > 20 ? ` (et ${changed.length - 20} autres)` : ''}`)
  const ignored = git(worktree, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z']).split('\0').filter(Boolean)
  const kept = ignored.filter(p => {
    let isLink = false
    try {
      isLink = lstatSync(join(worktree, p)).isSymbolicLink()
    } catch {
      // Disparu entre-temps : jugé sur son nom.
    }
    return !isDisposable(p, isLink)
  })
  if (accepted.length > 0) {
    const isSame = new Set(kept).size === kept.length && kept.length === accepted.length && kept.every(p => accepted.includes(p))
    if (!isSame) throw new Stop(`les fichiers ignorés hors de la liste jetable ne sont pas ceux acceptés : trouvés : ${kept.length > 0 ? listOf(kept) : 'aucun'} ; acceptés : ${accepted.join(', ')}`)
    const others = ignored.length - kept.length
    lines.push(`arbre : propre, sauf ${kept.length} fichier(s) ignoré(s) hors de la liste jetable acceptés par leur nom : ${kept.join(', ')}${others > 0 ? ` (et ${others} de la liste jetable)` : ''}`)
    return []
  }
  if (kept.length > 0) return kept
  lines.push(`arbre : propre${ignored.length > 0 ? ` (${ignored.length} fichier(s) ignoré(s), tous de la liste jetable)` : ''}`)
  return []
}

/**
 * Chaque instantané de revue du worktree a son arbre dans un commit de la branche de travail ; toute autre
 * référence propre au worktree (refs/worktree/, refs/bisect/), que son retrait effacerait, pointe dans la
 * branche de travail.
 */
const snapshots = (cwd, worktree, work, lines) => {
  const all = git(worktree, ['for-each-ref', '--format=%(refname)', 'refs/worktree/', 'refs/bisect/']).split('\n').filter(Boolean)
  const others = all.filter(ref => !ref.startsWith('refs/worktree/flow-board/'))
  const outside = others.filter(ref => git(worktree, ['merge-base', '--is-ancestor', ref, `refs/heads/${work}`], [1]) === null)
  if (outside.length > 0) throw new Stop(`référence(s) propres au worktree hors de ${work}, que son retrait effacerait : ${outside.join(', ')}`)
  const refs = all.filter(ref => ref.startsWith('refs/worktree/flow-board/'))
  if (refs.length === 0) return void lines.push(`instantanés : aucun${others.length > 0 ? ` ; ${others.length} autre(s) référence(s) du worktree, dans ${work}` : ''}`)
  const trees = new Set(git(cwd, ['log', `refs/heads/${work}`, '--format=%T']).split('\n'))
  const missing = refs.filter(ref => !trees.has(git(worktree, ['rev-parse', `${ref}^{tree}`])))
  if (missing.length > 0) throw new Stop(`instantané(s) de revue dont l'arbre n'est dans aucun commit de ${work} : ${missing.join(', ')}`)
  lines.push(`instantanés : ${refs.length}, chacun dans un commit de ${work}`)
}

/** Le verrou du worktree : seul celui de cette session, son processus disparu, se lève (après l'arrêt). */
const lockState = (block, isAfterStop, lines) => {
  if (block.locked === undefined) return false
  const pid = staleSessionLock(block.locked, isAlive)
  if (pid === null && isAfterStop) throw new Stop(`le worktree est verrouillé par autre chose qu'une session arrêtée (${JSON.stringify(block.locked)}) : n'y touche pas`)
  lines.push(`verrou : ${JSON.stringify(block.locked)}${pid !== null ? ` (processus ${pid} disparu : levé après l'arrêt)` : ''}`)
  return pid !== null
}

/**
 * La session : au travail, elle fait attendre ; une autre session dans le worktree arrête tout. Après
 * l'arrêt, aucune ne doit plus tourner dedans. Une session de l'app ne paraît pas dans claude agents :
 * la discussion la vérifie par ListAgents. Rend ce que la discussion doit encore faire pour elle
 * (`nextStep`) : `idle` (claude stop imprimé), `app` ou `absent` (le contrôle ListAgents d'abord), `stopped`.
 */
const sessionState = (args, running, worktree, isApp, lines, isAfterStop, seen = {}) => {
  // Une autre session dans le worktree arrête tout ; pour l'app, toute session que montre claude agents en est une autre.
  const inside = running.filter(a => typeof a.cwd === 'string' && isInside(a.cwd, worktree))
  const strangers = inside.filter(a => !(args.session && isSession(a, args.session)))
  if (strangers.length > 0 && args.session) throw new Stop(`une autre session tourne dans le worktree : ${strangers.map(a => JSON.stringify(a.name ?? a.id)).join(', ')}`)
  // Sans id de session, rien ne dit qu'une session dans le worktree est ce worker (et pas une session de la personne).
  if (strangers.length > 0) throw new Stop(`sans id de session, une session tourne dans le worktree (${strangers.map(a => JSON.stringify(a.name ?? a.id)).join(', ')}) : rien ne dit que c'est ce worker ; n'arrête rien, demande à la personne`)
  if (isApp) {
    lines.push(`session : ${args.session}, de l'app Desktop : vérifie-la par ListAgents (${isAfterStop ? 'archivée : absente de ListAgents' : 'au repos, pas busy'}) ; claude agents ne la montre pas`)
    return 'app'
  }
  const own = args.session ? running.find(a => isSession(a, args.session)) : inside[0]
  if (isAfterStop) {
    // Au constat du retrait, la session a déjà été arrêtée puis s'est relancée : elle ne s'arrête plus d'ici.
    if ((own || inside.length > 0) && args.isRemovalCheck) throw new Stop(`la session ${JSON.stringify(own?.id ?? inside[0].id)} tourne de nouveau après le retrait : n’arrête rien, ne lance pas claude rm`)
    if (own || inside.length > 0) throw new Stop(`la session ${JSON.stringify(own?.id ?? inside[0].id)} tourne encore : arrête-la d'abord (claude stop), puis relance cette vérification`)
    const all = agents(true)
    const shown = args.session ? all.find(a => isSession(a, args.session)) : all.find(a => typeof a.cwd === 'string' && isInside(a.cwd, worktree))
    if (shown && !isShownStopped(shown)) throw new Stop(`la session ${JSON.stringify(shown.id)} n'est pas montrée arrêtée (state ${JSON.stringify(shown.state)})`)
    lines.push(`session : ${shown ? `arrêtée (sessionId ${shown.sessionId ?? '?'})` : 'absente de claude agents'}`)
    // L'id sous lequel claude agents --all la montre arrêtée : la forme avec claude rm ne vise que lui.
    if (shown) seen.id = shown.id
    return shown ? 'stopped' : 'absent'
  }
  if (!own) {
    const all = agents(true)
    const shown = args.session ? all.find(a => isSession(a, args.session)) : all.find(a => typeof a.cwd === 'string' && isInside(a.cwd, worktree))
    // Absente de la liste des sessions en marche mais montrée par --all sans être arrêtée (un pid, un état qui n'est
    // pas stopped ni done) : elle démarre ou s'arrête à l'instant ; jamais « déjà arrêtée », que le point 3 de la
    // procédure lit avant claude rm.
    if (shown && !isShownStopped(shown)) throw new Stop(`la session ${JSON.stringify(shown.id)} est montrée par claude agents --all sans être arrêtée (state ${JSON.stringify(shown.state)}) : remets la fermeture à plus tard`, 'wait')
    lines.push(shown ? `session : déjà arrêtée (sessionId ${shown.sessionId ?? '?'})` : 'session : absente de claude agents')
    return shown ? 'stopped' : 'absent'
  }
  // Son id entre dans la commande imprimée : seulement en forme (une valeur lue de claude agents).
  if (!isSafeSession(own.id)) throw new Stop(`l'id de la session relu de claude agents est hors forme (${JSON.stringify(own.id)}) : n'arrête rien`)
  // L'entrée lue part avec l'attente : seulement celle trouvée par l'id reçu (`--session`), jamais une session du dossier.
  if (!isIdle(own)) throw new Stop(`la session ${JSON.stringify(own.id)} n'est pas montrée au repos (status ${JSON.stringify(own.status)}, state ${JSON.stringify(own.state)}) : remets la fermeture à plus tard`, 'busy', undefined, args.session ? own : undefined)
  lines.push(`session : ${own.id}, au repos (sessionId ${own.sessionId ?? '?'}) ; arrêt : claude stop ${shellQuote(own.id)}`)
  return 'idle'
}

// ─── Le mode --branches : le verdict des branches à supprimer en fin de mission ─────────────────

/**
 * Les arguments du mode `--branches`, qui vient en tête : les noms des branches, et `--dossier` (le dossier de
 * la mission, sinon le dossier courant). Tout autre argument en `--` (`--worktree`, `--apres-arret`…) : ÉCHEC,
 * aucune commande lancée ; le mode ne se mêle jamais à la fermeture d'un worker.
 */
export const parseBranchArgs = argv => {
  if (argv[0] !== '--branches') throw new ClosingError('--branches doit venir en tête')
  const out = { names: [], dir: undefined }
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dossier') {
      if (out.dir !== undefined) throw new ClosingError('--dossier donné deux fois')
      if (i + 1 >= argv.length || argv[i + 1] === '') throw new ClosingError('--dossier attend une valeur')
      out.dir = argv[++i]
    } else if (arg.startsWith('--')) throw new ClosingError(`argument inconnu en mode --branches : ${JSON.stringify(arg)} (il ne se mêle pas à la fermeture d'un worker)`)
    else out.names.push(arg)
  }
  if (out.names.length === 0) throw new ClosingError('--branches <branche>… : aucune branche donnée')
  return out
}

/** Un nom qui imite un pseudo-ref (ORIG_HEAD…) ou un espace de refs (tags/…) : jamais supprimé (recopié de `branchFate`, hooks/closing.ts : un test compare les deux). */
export const isRefLookalike = name => /(?:^|\/)[A-Z_]*_HEAD$|^(?:heads|tags|remotes)\//.test(name)

/**
 * Un dossier qui entre entre apostrophes dans la commande imprimée : ni apostrophe (droite ou typographique), ni
 * caractère de contrôle, ni séparateur de ligne, ni marque bidirectionnelle qui retournerait l'affichage de la ligne.
 */
export const isQuotableDir = dir => typeof dir === 'string' && dir !== '' && !/['\u0000-\u001f\u007f-\u009f\u2018-\u201b\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(dir)

/**
 * Les branches qu'un worktree a sorties : toute ligne `branch refs/heads/…` de `git worktree list --porcelain`,
 * où qu'elle soit (sans -z, que git ne connaît que depuis la 2.36 ; une ligne de trop ne fait que garder une
 * branche de plus).
 */
const checkedOut = cwd =>
  git(cwd, ['worktree', 'list', '--porcelain'])
    .split('\n')
    .filter(line => line.startsWith('branch refs/heads/'))
    .map(line => line.slice('branch refs/heads/'.length))

/**
 * Pour une branche qui n'est pas ancêtre de la branche de travail : le nombre de ses commits hors de la branche
 * de travail quand chacun a son patch dans celle-ci (`git cherry` : la branche de travail réécrite depuis, par un
 * rebase ou des cherry-pick) ; null dès qu'un doute reste : aucun commit hors de la branche de travail, un commit de
 * fusion parmi eux (que `git cherry` ne compare pas), un commit vide, un commit sans patch équivalent, une sortie hors
 * forme, ou git en échec (ici seulement, la branche gardée au lieu d'un ÉCHEC du script). N'écrit rien ; le verdict
 * garde toujours la branche (jamais dans la commande imprimée). Le nombre compte tous les commits de
 * `<travail>..<branche>`, ceux d'une base réécrite que le worker n'a pas écrits compris.
 * Le patch-id ne prouve que des patchs, pas le contenu au bout de la branche de travail : un patch qui n'en diffère que
 * par les espaces (l'indentation), un patch repris puis annulé, ou plusieurs commits du même patch (un changement
 * retiré puis remis par le worker, dont la branche de travail n'a qu'une copie) passent pour équivalents ; d'où la
 * branche gardée, et la consigne qui le dit avant toute suppression forcée.
 */
const patchEquivalentCount = (cwd, name, work) => {
  try {
    const range = `refs/heads/${work}..refs/heads/${name}`
    const own = git(cwd, ['rev-list', range]).split('\n').filter(Boolean)
    if (own.length === 0) return null
    // Défense en profondeur : git cherry ne liste pas les fusions, que l'écart de taille plus bas écarterait déjà.
    if (git(cwd, ['rev-list', '--merges', range]) !== '') return null
    const marks = git(cwd, ['cherry', `refs/heads/${work}`, `refs/heads/${name}`]).split('\n').filter(Boolean)
    const equivalent = new Set()
    for (const line of marks) {
      const m = /^([-+]) ([0-9a-f]{40,64})$/.exec(line)
      if (!m || m[1] !== '-') return null
      equivalent.add(m[2])
    }
    if (equivalent.size !== own.length || !own.every(c => equivalent.has(c))) return null
    // Un commit vide s'apparie à n'importe quel commit vide de la branche de travail : il n'est jamais « équivalent ».
    // Après git cherry (qui écarte d'un coup une branche vraiment pas fusionnée), par la plomberie (diff-tree ne lit ni
    // log.showSignature ni diff.relative, et ne mêle aucun nom de fichier à un en-tête).
    for (const c of own) if (git(cwd, ['diff-tree', '--no-commit-id', '--name-only', '-r', '--root', c]) === '') return null
    return own.length
  } catch (err) {
    if (err instanceof ClosingError) return null
    throw err
  }
}

/**
 * Le mode `--branches`, en lecture seule : pour chaque branche donnée, SUPPRIMABLE quand elle a la forme d'une
 * branche, existe sous ce nom exact (`refs/heads/<nom>`) sans autre branche qui n'en diffère que par la casse,
 * n'est ni une référence symbolique, ni sortie par un worktree (le dossier de la mission compris), ni la branche
 * de travail, et est entièrement contenue dans la branche de travail ; sinon GARDÉE et sa raison (« contenue par
 * équivalence » quand ses commits ont tous leur patch dans la branche de travail réécrite depuis, toujours gardée :
 * sa suppression forcée reste à l'utilisateur, jamais imprimée). Puis la seule
 * commande de suppression, pour les seules SUPPRIMABLES. ARRÊT, aucune n'étant supprimable : le dossier n'est pas
 * citable, ou la branche de travail est hors forme, absente ou partage son nom avec une autre à la casse près.
 * Ne lève que `ClosingError` (ÉCHEC : un dossier sans git, git en échec, sauf pendant la comparaison des patchs, où
 * la branche reste gardée « pas entièrement contenue »). Invariant : une branche pas fusionnée,
 * sortie par un worktree ou hors forme n'est jamais dans la commande imprimée, qui n'emploie jamais `-D` ni
 * `--force`.
 */
export const checkBranches = (argv, cwd0 = process.cwd()) => {
  const { names, dir } = parseBranchArgs(argv)
  const cwd = resolve(cwd0, dir ?? '.')
  const stop = reason => ({ verdict: 'ARRÊT', reason, lines: [], deletable: [] })
  // Le dossier n'est pas recopié dans le message : il porte justement un caractère qui n'a rien à faire dans la sortie.
  if (!isQuotableDir(cwd)) return stop('le dossier de la mission porte une apostrophe, un caractère de contrôle, un séparateur de ligne ou une marque bidirectionnelle : il n’entre dans aucune commande')
  const work = git(cwd, ['branch', '--show-current'])
  if (!isSafeBranch(work)) return stop('la branche de travail de ce dossier est hors forme ou absente (HEAD détachée ?) : aucune branche n’est supprimable')
  // Sur un disque qui ignore la casse, git lit `refs/heads/<nom>` sur le disque : une autre branche qui n'en diffère
  // que par la casse (l'une tassée dans packed-refs, l'autre libre) répond à sa place, et `branch -d` efface les deux.
  // Une telle collision garde la branche ; sur la branche de travail, elle arrête tout (sa fusion serait lue ailleurs).
  // Majuscules puis minuscules : « ſ » (s long) devient « s », comme le compare un disque qui ignore la casse.
  const fold = name => name.toUpperCase().toLowerCase()
  const heads = git(cwd, ['for-each-ref', '--format=%(refname)', 'refs/heads/']).split('\n').filter(Boolean)
  const exact = new Set(heads)
  const folded = heads.map(fold)
  const collides = name => folded.filter(h => h === fold(`refs/heads/${name}`)).length > 1
  if (collides(work)) return stop(`une autre branche ne diffère de la branche de travail ${work} que par la casse : aucune branche n’est supprimable`)
  const lines = [`branche de travail : ${work}`]
  const out = new Set(checkedOut(cwd).map(fold))
  const deletable = []
  const unique = [...new Set(names)]
  for (const name of unique) {
    // Un nom hors forme n'est jamais recopié : seul son rang parmi les arguments le désigne.
    const keep = why => lines.push(`GARDÉE : ${isSafeBranch(name) && !isRefLookalike(name) ? name : `(nom hors forme, ${names.indexOf(name) + 1}e branche)`} (${why})`)
    if (!isSafeBranch(name) || isRefLookalike(name)) keep('hors forme')
    else if (fold(name) === fold(work)) keep('branche de travail')
    else if (!exact.has(`refs/heads/${name}`)) keep('absente sous ce nom exact : déjà supprimée ?')
    else if (collides(name)) keep('une autre branche ne diffère de celle-ci que par la casse')
    else if (git(cwd, ['symbolic-ref', '-q', `refs/heads/${name}`], [1]) !== null) keep('référence symbolique')
    else if (out.has(fold(name))) keep('sortie par un worktree')
    else if (git(cwd, ['merge-base', '--is-ancestor', `refs/heads/${name}`, `refs/heads/${work}`], [1]) === null) {
      const n = patchEquivalentCount(cwd, name, work)
      keep(n === null ? `pas entièrement contenue dans ${work}` : `contenue par équivalence : ses ${n} commits ont leur patch dans ${work}, réécrite depuis ; suppression forcée laissée à l’utilisateur`)
    } else {
      deletable.push(name)
      lines.push(`SUPPRIMABLE : ${name}`)
    }
  }
  if (deletable.length > 0) lines.push(`commande : git -C ${shellQuote(cwd)} branch -d -- ${deletable.map(shellQuote).join(' ')}`)
  return { verdict: 'BRANCHES', reason: `${deletable.length} supprimable(s), ${unique.length - deletable.length} gardée(s)`, lines, deletable }
}

/** La dernière ligne du mode `--branches` : le seul geste à faire sur son verdict. */
export const branchesNextStep = (verdict, hasCommand) => {
  if (verdict === 'BRANCHES' && hasCommand)
    return 'suite : lance la commande ci-dessus telle quelle, une seule fois, sans rien y ajouter ni retirer (jamais -D ni --force) ; lis sa sortie branche par branche (git l’écrit en anglais ou dans la langue du poste) : « Deleted branch » (« Branche … supprimée ») : supprimée ; « error: » (« erreur : ») : git la refuse, elle reste (ne la force d’aucune façon, garde son message) ; dans le doute, relance cette même vérification, qui ne fait que lire : une branche « absente » est supprimée, une autre est restée ; puis dis à la personne ce qui est supprimé, gardé (avec la raison) et refusé par git'
  if (verdict === 'BRANCHES') return 'suite : aucune branche n’est supprimable : ne supprime rien ; dis à la personne les branches gardées et leur raison'
  return 'suite : ne supprime aucune branche ; dis la raison à la personne'
}

const mainBranches = argv => {
  try {
    const out = checkBranches(argv)
    console.log(`${out.verdict} : ${out.reason}`)
    for (const line of out.lines) console.log(line)
    console.log(branchesNextStep(out.verdict, out.deletable.length > 0))
    return out.verdict === 'ARRÊT' ? 2 : 0
  } catch (err) {
    console.log(`ÉCHEC : ${err instanceof ClosingError ? err.message : String(err.message)} ; rien n'est sûr : ne supprime aucune branche`)
    console.log(branchesNextStep('ÉCHEC', false))
    return 1
  }
}
/** La fin d'un arrêt de la fermeture : ce que la discussion dit et renvoie. */
const STOPPED = 'suite : ne ferme rien (n’arrête aucune session, ne retire aucun worktree) ; dis la raison à la personne, puis envoie "state": "stopped" avec elle'

/**
 * La fin d'un constat du retrait qui ne rend pas 0 (`--constat-retrait`), quel que soit son verdict : la ligne « en une
 * fois » s'arrête avant claude rm, et le worktree est peut-être déjà retiré ; la vérification relancée sans le constat
 * dit l'état du moment, et le rapport nomme le worktree quand il est retiré.
 */
const REMOVAL_UNCHECKED = 'suite : retrait non constaté (code non nul : la ligne « en une fois » s’arrête ici, avant claude rm) : ne lance pas claude rm ; relance la vérification avec --apres-arret, sans --constat-retrait : sur DÉJÀ RETIRÉ, suis la réponse de l’outil flow (son point 3) ; sinon, n’arrête ni ne retire rien de plus, dis la raison à la personne et envoie "state": "stopped" avec elle, sans "worktree" (la session est gardée)'

/**
 * La ligne « suite » d'une session figée : ce qui est vu (les lectures et leur pas : un tour plus court qu'un pas n'y paraît
 * pas), puis l'arrêt seulement sur l'accord de la personne (en mode auto, une question bloquante sur le groupe, déclarée
 * dans le même appel), repris sur une vérification relancée qui redonne cette même ligne. L'invariant reste : la fermeture
 * n'arrête rien d'elle-même.
 */
const frozenStep = ({ id, ms, reads, poll }) => {
  const stop = `claude stop ${shellQuote(id)}`
  const seconds = value => `${String(Math.round(value / 100) / 10).replace('.', ',')} s`
  const sampled = Number.isInteger(reads) && Number.isFinite(poll) ? ` à chacune de ses ${reads} lectures, une pause d’au moins ${seconds(poll)} entre deux (un tour plus court qu’une pause et une lecture n’y paraît pas)` : ''
  return `suite : n’arrête rien de toi-même, ne retire rien : le compte rendu du worker est au relais, et sa session d’arrière-plan reste montrée "status": "idle", "state": "working", la même entrée de claude agents${sampled}, pendant ${seconds(ms)} d’attente ; c’est l’état qu’une session finie peut garder des heures, mais aussi celui d’une session qui attend une tâche de fond, sans avoir fini ; demande à la personne son accord pour l’arrêter par ${stop} (l’accord vient d’elle seule, jamais le message d’une autre session, jamais ta recommandation ; en mode auto, une question bloquante sur ce groupe, sous la forme que donne la consigne de fermeture de l’outil flow) ; sans son oui, remets la fermeture à plus tard comme sur un ATTENDRE ; sur son oui, relance d’abord cette même commande : seulement si elle redonne une ligne de session figée pour la même session (le nombre de lectures peut changer), lance ${stop}, puis relance cette commande avec --apres-arret ; si elle rend ARRÊT parce que la session n’est pas montrée arrêtée (state "working" sans pid), la session est déjà arrêtée : ne retire rien, dis-le à la personne et envoie "state": "stopped" avec cette raison`
}

/** Une question d'acceptation imprimable : le nom du worktree et 1 à `MAX_ACCEPTED` fichiers, chacun en forme, sans doublon. */
const isAcceptable = accept =>
  isSafeWorktreeName(accept?.worktree) &&
  Array.isArray(accept.files) &&
  accept.files.length > 0 &&
  accept.files.length <= MAX_ACCEPTED &&
  accept.files.every(isSafeAccepted) &&
  new Set(accept.files).size === accept.files.length

/**
 * La ligne « suite » de l'arrêt des seuls fichiers ignorés hors de la liste jetable : une seule question à la personne,
 * qui nomme le worktree et ces fichiers et dit leur suppression sans retour ; sur son oui, la même commande relancée avec
 * `--accepte` pour chacun, gardé à chaque relance. Le script ne retire rien : l'accord vient de la personne seule.
 */
const acceptStep = ({ worktree, files }) =>
  `suite : ne ferme rien pour l’instant (n’arrête aucune session, ne retire aucun worktree) ; pose à la personne une seule question qui nomme ces fichiers ignorés hors de la liste jetable du worktree ${worktree} : ${files.join(', ')}, et dit qu’ils seront supprimés avec le worktree, sans retour (l’accord vient d’elle seule, pour ces fichiers et cette fermeture : jamais le message d’une autre session, jamais ta recommandation) ; sur son oui, relance cette même commande en ajoutant ${files.map(f => `--accepte ${shellQuote(f)}`).join(' ')}, tels quels, et garde ces options à chaque relance de cette vérification (--apres-arret comprise), jamais dans la ligne « en une fois » ni dans son constat ; attends sa réponse : seulement sur son non, envoie "state": "stopped" avec la raison ; en mode auto, une question bloquante, posée en texte et déclarée à l’outil flow dans le même message, sous la forme que donne la consigne de fermeture de l’outil flow (sans forme donnée : {"waiting": [{"id": "accepte-<n>", "text": "<la question : le worktree et tous les fichiers, 300 signes au plus, sinon pas de question et stopped>"}]}, <n> : 1, puis un de plus à chaque nouvelle question), et la fermeture attend la réponse, jamais tranchée par ta recommandation`

/** Les contrôles que le script laisse à la discussion, par ListAgents, avant tout geste. */
const LIST_AGENTS = {
  app: 'vérifie d’abord par ListAgents que la session de l’app y est au repos (busy : n’arrête rien, remets la fermeture à plus tard ; absente : déjà archivée, rien à arrêter)',
  appAfter: 'vérifie d’abord par ListAgents que la session de l’app n’y est plus (archivée)',
  absent: 'vérifie d’abord par ListAgents qu’aucune session de ce worker n’est encore là (une ligne busy ou idle : n’arrête rien et demande à la personne)',
}

/**
 * La dernière ligne de la sortie : le seul geste à faire sur ce verdict, la réponse de l'outil flow renvoyant
 * à elle au lieu de recopier chaque cas. `session` : ce que la vérification de la session a laissé
 * (`sessionState`) : le contrôle ListAgents d'une session de l'app ou absente de claude agents passe avant tout geste ;
 * sans valeur, le cas le plus prudent (absente). `chain` : la ligne « en une fois » imprimée, sans (`plain`) ou avec
 * `claude rm` (`rm`) ; `isRemovalCheck` : le constat du retrait (`--constat-retrait`), dont le code arrête la chaîne.
 * `frozen` : la session du worker vue figée pendant toute l'attente de `--avec-rm` (`check`), son id et la durée de
 * l'attente : sur ATTENDRE avant l'arrêt, la seule ligne qui imprime claude stop hors d'un verdict SÛR ou DÉJÀ RETIRÉ,
 * et seulement pour l'accord de la personne, jamais un geste pris seul. `accept` : sur ARRÊT, le worktree et les fichiers
 * ignorés hors de la liste jetable qui seuls arrêtent (`verdict`) : la question qui les fait accepter par leur nom.
 */
export const nextStep = (verdict, isAfterStop, session = 'absent', { chain, isRemovalCheck = false, frozen, accept } = {}) => {
  if (isRemovalCheck && verdict === 'DÉJÀ RETIRÉ') return 'suite : retrait constaté (code 0) : la ligne « en une fois » continue d’elle-même (claude rm quand elle le porte), n’y ajoute rien ; la branche reste : ne la supprime pas'
  if (isRemovalCheck) return REMOVAL_UNCHECKED
  if (verdict === 'ARRÊT' && isAcceptable(accept)) return acceptStep(accept)
  if (verdict === 'ATTENDRE' && !isAfterStop && isSafeSession(frozen?.id)) return frozenStep(frozen)
  if (verdict === 'SÛR' && isAfterStop) {
    const check = session === 'app' ? `${LIST_AGENTS.appAfter} ; puis ` : session === 'absent' ? `${LIST_AGENTS.absent} ; puis ` : ''
    if (chain === 'plain' || chain === 'rm')
      return `suite : ${check}lance la ligne « en une fois » ci-dessus telle quelle, une seule fois, sans rien y ajouter ni retirer : elle retire le worktree, puis constate le retrait (cette vérification relancée, qui ne rend 0 que sur DÉJÀ RETIRÉ)${chain === 'rm' ? ', puis lance claude rm' : ''} ; si ton garde-fou la refuse (une suite de commandes qui cite git, dans un worktree), lance ses commandes une à une, dans l’ordre, chacune seulement si la précédente a rendu 0 ; elle s’arrête à la première commande en échec : relance alors cette même vérification, qui redonne le verdict du moment ; la branche reste : ne la supprime pas`
    return `suite : ${check}lance la commande de retrait ci-dessus, sans option ; la branche reste : ne la supprime pas`
  }
  if (verdict === 'SÛR') {
    if (session === 'app') return `suite : ${LIST_AGENTS.app} ; seulement alors, archive-la comme le dit la réponse de l’outil flow, puis relance cette commande avec --apres-arret`
    if (session === 'absent') return `suite : ${LIST_AGENTS.absent} ; puis relance cette commande avec --apres-arret`
    if (session === 'stopped') return 'suite : la session est déjà arrêtée : relance cette commande avec --apres-arret'
    return 'suite : arrête la session (la commande claude stop ci-dessus), puis relance cette commande avec --apres-arret'
  }
  // Après l'arrêt, seule la session qui finit de s'arrêter fait attendre : relancer, un nombre borné de fois.
  if (verdict === 'ATTENDRE' && isAfterStop) return 'suite : la session finit de s’arrêter : ne retire rien ; relance cette même commande, au plus 3 fois ; encore ATTENDRE à la troisième : ne retire rien, dis-le à la personne, puis envoie "state": "stopped" avec la raison'
  if (verdict === 'ATTENDRE') return 'suite : n’arrête rien, ne retire rien ; remets la fermeture à plus tard et dis-le en une ligne : relance alors cette même commande, celle de la procédure entière (une réponse suivante de l’outil flow peut n’en redonner qu’une ligne de rappel, « Closing pending »)'
  if (verdict === 'DÉJÀ RETIRÉ') {
    const rm = 'rien à retirer ; la réponse de l’outil flow dit si claude rm se fait'
    if (session === 'idle') return `suite : arrête la session (la commande claude stop ci-dessus) ; ${rm}`
    if (session === 'app') return `suite : ${LIST_AGENTS.app} ; seulement alors, archive-la comme le dit la réponse de l’outil flow ; ${rm}`
    if (session === 'absent') return `suite : ${LIST_AGENTS.absent} ; ${rm}`
    return `suite : rien à arrêter ; ${rm}`
  }
  return STOPPED
}

const main = argv => {
  // Le verdict des branches à supprimer : son propre mode, sa propre dernière ligne (jamais celle d'une fermeture).
  if (argv.includes('--branches')) return mainBranches(argv)
  const isAfterStop = argv.includes('--apres-arret')
  const isRemovalCheck = argv.includes('--constat-retrait')
  try {
    const out = check(argv)
    console.log(out.reason ? `${out.verdict} : ${out.reason}` : out.verdict)
    for (const line of out.lines) console.log(line)
    console.log(nextStep(out.verdict, isAfterStop, out.session, { chain: out.chain, isRemovalCheck, frozen: out.frozen, accept: out.accept }))
    return exitCode(out.verdict, isRemovalCheck)
  } catch (err) {
    console.log(`ÉCHEC : ${err instanceof ClosingError ? err.message : String(err.message)} ; rien n'est sûr : n'arrête rien, ne retire rien`)
    console.log(nextStep('ÉCHEC', isAfterStop, 'absent', { isRemovalCheck }))
    return 1
  }
}

/**
 * Le code de sortie d'un verdict de fermeture : 2 pour ARRÊT, 3 pour ATTENDRE, 0 sinon (ÉCHEC : 1, dans `main`).
 * Avec le constat du retrait (`--constat-retrait`), que la ligne « en une fois » enchaîne par `&&` avant `claude rm` :
 * 0 seulement sur DÉJÀ RETIRÉ (la session de ce worker montrée arrêtée ou absente, `sessionState` après l'arrêt), 64
 * sur SÛR (le worktree encore là) et sur un verdict inconnu, hors des codes que Node se réserve ; ARRÊT, ATTENDRE et
 * ÉCHEC gardent leurs codes.
 */
export const exitCode = (verdict, isRemovalCheck = false) => {
  if (verdict === 'ÉCHEC') return 1
  if (verdict === 'ARRÊT') return 2
  if (verdict === 'ATTENDRE') return 3
  if (!isRemovalCheck) return 0
  return verdict === 'DÉJÀ RETIRÉ' ? 0 : 64
}

/** Lancé lui-même (pas importé par un test) ; null : impossible à dire (un chemin qui ne se résout plus). */
const isMain = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return null
  }
})()
if (isMain === true) process.exitCode = main(process.argv.slice(2))
// Lancé sous un nom à lui sans pouvoir le prouver : jamais un code 0 sans vérification, que la ligne « en une fois »
// prendrait pour un retrait constaté.
else if (isMain === null && /(?:^|[\\/])fermeture\.mjs$/.test(process.argv[1] ?? '')) {
  console.log("ÉCHEC : le script n'a pas pu vérifier qu'il est lancé lui-même ; rien n'est sûr : n'arrête rien, ne retire rien")
  process.exitCode = 1
}
