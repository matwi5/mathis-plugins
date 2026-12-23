#!/usr/bin/env node
// La fusion d'un groupe rendu dans la branche de travail (`mergeMovedText`, hooks/closing.ts) : le manager lance ce
// script pour chaque fusion d'un groupe rendu, au lieu de la faire à la main ; il tente lui-même l'avance rapide, et,
// refusée parce que la branche de travail a bougé, amène celle-ci dans le worktree du groupe avant de la retenter.
//
//   node <dossier de flow-board>/scripts/fusion-groupe.mjs --worktree <nom> --travail <branche de travail> [--regles-vues]
//
// à lancer depuis le clone principal, sa branche de travail sortie. `--worktree` : le nom du worktree du groupe (sous
// <dépôt>/.claude/worktrees/), `--travail` : la branche de travail attendue, que le script compare à celle du clone.
// `--regles-vues` : le geste dû pour un groupe qui change un fichier chargé dans toutes les sessions est fait (voir
// RELECTURE) ; le script ne garde aucun état : l'option se redonne à une relance, sauf si la branche du groupe a changé
// depuis (un correctif, un conflit résolu), où une relance sans elle nomme les fichiers à relire.
// Dans l'ordre, avant tout geste : la forme des valeurs ; le dossier courant est le clone principal (le premier bloc de
// `git worktree list`), sur la branche `--travail` ; le worktree est l'un de ceux que git liste, à
// <dépôt>/.claude/worktrees/<nom>, sur une branche en forme ; aucune fusion, aucun rebase, cherry-pick ni revert en
// cours, ni dans le clone principal ni dans le worktree ; aucune session au travail dans le worktree (`claude agents
// --json` ; une liste illisible arrête aussi) ; l'arbre du worktree propre. Puis :
//
//   0. la branche du groupe déjà dans la branche de travail : FUSIONNÉ, sans geste ; sinon, la branche de travail
//      réécrite depuis le départ du groupe et sortie de son histoire (son reflog, git cherry, les parents des fusions du
//      groupe) : ARRÊT (un simple recul la laisse dans celle du groupe, qui ramène alors ce qu'elle a retiré) ; sinon,
//      sans `--regles-vues`, le groupe change un fichier chargé dans toutes les sessions ou les règles d'une mission
//      (`isRulesFile`) : RELECTURE ; le tout avant toute commande qui écrit ;
//   1. `git merge --ff-only --no-overwrite-ignore --no-autostash <branche du groupe>` dans le clone principal (le conseil
//      de git sur une branche divergente coupé), sa branche sortie relue juste avant ;
//   2. refusée parce que la branche de travail a bougé (elle n'est pas ancêtre de celle du groupe), et toujours sans
//      signe de réécriture : `git merge --no-edit --ff --no-autostash --no-overwrite-ignore -m <message> <branche de
//      travail>` dans le worktree du groupe, le hook (`pre-merge-commit`) laissé tourner, sa sortie imprimée entière, au
//      fil de l'eau ; sans hook exécutable, ARRÊT là : la suite complète du projet se passe d'abord dans ce worktree,
//      puis le script relancé ne refait que les étapes 0 et 1 ;
//   3. une seule avance rapide de plus, la branche sortie relue de même, l'arrêt RELECTURE rejugé juste avant, sur les
//      seuls fichiers que l'étape 0 n'avait pas nommés, même avec `--regles-vues` : la fusion de l'étape 2 suit un
//      renommage, et peut amener dans une règle ce que le groupe écrivait ailleurs.
//
// Sa dernière ligne est le verdict, et son code le suit ; un ARRÊT, une RELECTURE ou un ÉCHEC finit par son bilan (ce qui
// a été fait, ce qui ne l'a pas été, et la tête de la branche de travail relue : a-t-elle bougé) :
//
//   FUSIONNÉ      la branche de travail a avancé jusqu'à la branche du groupe, ou l'avait déjà en elle (code 0)
//   ARRÊT : …     une condition n'est pas remplie, la fusion du worktree bute sur un conflit, ou elle s'est faite sans
//                 hook : rien n'est défait, la branche de travail n'a pas bougé (code 2)
//   RELECTURE : … le groupe change un de ces fichiers, et leur relecture (ou sa déclaration, en mode auto) est due avant
//                 la fusion : la branche de travail n'a pas bougé ; les fichiers et les deux gestes y sont nommés (code 3)
//   ÉCHEC : …     git ou le hook en échec, « cannot lock ref », l'avance rapide encore refusée, un argument hors forme,
//                 un git trop ancien (code 1)
//
// Invariant : le script ne fait avancer la branche de travail que par une avance rapide (`git merge --ff-only`) vers la
// branche d'un worktree de groupe que `git worktree list` montre sous `.claude/worktrees/` du dépôt ; il ne laisse
// jamais une fusion ni un rebase en cours dans le clone principal, ne rebase, ne force, ne réinitialise et ne supprime
// jamais rien, ne saute jamais un hook, et ne passe à git que des noms de branche et de worktree relus de git, en forme
// bornée ; un refus, un conflit ou un hook en échec l'arrête, le dit, et laisse la branche de travail où elle était.
//
// Le script ne garde aucun état. Interrompu pendant la fusion du worktree, il y laisse cette fusion en cours (jamais
// dans le clone principal) ; relancé, il le voit et s'arrête, sans l'annuler ni la finir, et nomme les deux gestes qui
// en sortent, à lancer dans ce worktree. Aucun délai ne coupe une commande git (une fusion tuée laisserait un verrou ou
// une fusion à moitié faite) : la consigne le lance d'emblée en arrière-plan, sous surveillance, le hook pouvant y
// passer la suite complète et attendre son tour de la file d'attente des suites complètes au-delà du délai de l'outil
// Bash. Une avance rapide refusée sur « cannot lock ref » peut laisser l'index et l'arbre du clone principal
// à la version du groupe sous l'ancienne tête (constaté avec git 2.54) : le script compare l'état d'avant et d'après,
// et le dit, sans rien réparer ; relancé une fois le verrou libre, son avance rapide remet la tête d'accord (constaté).
// Sans dépendance hors de Node ; git 2.27 au moins (`--no-autostash`), contrôlé avant tout autre appel ;
// `FLOW_BOARD_CLAUDE` désigne un autre exécutable `claude` (les tests).

import { execFileSync, spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isIdle, isQuotableDir, isSafeBranch, isSafeWorktreeName, parsePorcelain, restWaitMs, shellQuote, sleep } from './fermeture.mjs'

/** Un arrêt du script, avec sa raison : `kind` vaut `arret` (ARRÊT, code 2), `relecture` (RELECTURE, code 3) ou `echec` (ÉCHEC, code 1). */
export class MergeStop extends Error {
  constructor(message, kind = 'arret') {
    super(message)
    this.kind = kind
  }
}

const fail = message => new MergeStop(message, 'echec')

/** Les arguments ; une valeur hors forme : ÉCHEC, aucune commande lancée. */
export const parseArgs = argv => {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--regles-vues') {
      if (out.rulesSeen !== undefined) throw fail('--regles-vues donné deux fois')
      out.rulesSeen = true
      continue
    }
    if (arg !== '--worktree' && arg !== '--travail') throw fail(`argument inconnu : ${JSON.stringify(arg)}`)
    if (i + 1 >= argv.length) throw fail(`${arg} attend une valeur`)
    const v = argv[++i]
    if (arg === '--worktree') {
      if (out.worktree !== undefined) throw fail('--worktree donné deux fois')
      if (!isSafeWorktreeName(v)) throw fail(`nom de worktree hors forme : ${JSON.stringify(v)}`)
      out.worktree = v
    } else {
      if (out.work !== undefined) throw fail('--travail donné deux fois')
      if (!isSafeBranch(v)) throw fail(`branche de travail hors forme : ${JSON.stringify(v)}`)
      out.work = v
    }
  }
  if (out.worktree === undefined) throw fail('--worktree <nom> manque')
  if (out.work === undefined) throw fail('--travail <branche de travail> manque')
  return out
}

/**
 * git en lecture dans `cwd`, sa sortie sans fin de ligne finale ; `ok` : codes acceptés en plus de 0 (rend null) ;
 * `input` : l'entrée standard (`--stdin`), sinon aucune.
 */
const read = (cwd, args, ok = [], input = undefined) => {
  try {
    return execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], { cwd, encoding: 'utf8', ...(input === undefined ? { stdio: ['ignore', 'pipe', 'pipe'] } : { input, stdio: ['pipe', 'pipe', 'pipe'] }), maxBuffer: 64 * 1024 * 1024 }).replace(/\n$/, '')
  } catch (err) {
    if (ok.includes(err.status)) return null
    throw fail(`git ${args.join(' ')} a échoué : ${String(err.stderr || err.message).trim()}`)
  }
}

/**
 * Un geste git dans `cwd` : sa sortie et ses erreurs imprimées entières, sans filtre ni coupure. `isLive` (la fusion du
 * worktree, dont le hook peut passer la suite complète) : elles vont droit à la sortie du script (les deux, dans l'ordre où git
 * et le hook les écrivent), au fil de l'eau, sans tampon qui les perdrait si la commande était coupée ni plafond qui tuerait git en pleine fusion ; le
 * geste se juge alors sur l'état laissé, pas sur son texte. Sinon (l'avance rapide, sans hook), elles sont relues pour
 * reconnaître « cannot lock ref », puis imprimées dans l'ordre (sortie puis erreurs). Rend le code et le texte lu.
 */
const act = (cwd, args, isLive = false) => {
  console.log(`$ git ${args.map(a => (/^[A-Za-z0-9._\/=:@+-]+$/.test(a) ? a : shellQuote(a))).join(' ')}   (dans ${cwd})`)
  const r = spawnSync('git', ['-c', 'core.fsmonitor=false', ...args], { cwd, encoding: 'utf8', stdio: isLive ? ['ignore', 1, 1] : ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 })
  if (r.stdout) process.stdout.write(r.stdout.endsWith('\n') ? r.stdout : `${r.stdout}\n`)
  if (r.stderr) process.stdout.write(r.stderr.endsWith('\n') ? r.stderr : `${r.stderr}\n`)
  if (r.error) throw fail(`git ${args.join(' ')} n'a pas pu se lancer : ${r.error.message}`)
  return { status: r.status, text: `${r.stdout ?? ''}\n${r.stderr ?? ''}` }
}

/** Un chemin comparable : résolu, liens compris quand il existe, sans séparateur final. */
const norm = p => {
  let out = resolve(p)
  try {
    out = realpathSync(out)
  } catch {
    // Un chemin disparu se compare tel quel.
  }
  return out.replace(/[\\/]+$/, '')
}

const isInside = (path, dir) => norm(path) === norm(dir) || norm(path).startsWith(`${norm(dir)}${sep}`)

/**
 * Les entrées de `git status --porcelain -z` : l'état de l'index et de l'arbre, et le chemin ; un renommage ou une copie
 * (R, C) porte son ancien chemin dans le champ suivant, sans état, qui n'est pas une entrée.
 */
export const porcelainEntries = text => {
  const fields = text.split('\0')
  const out = []
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]
    if (f.length < 4) continue
    out.push({ index: f[0], tree: f[1], path: f.slice(3) })
    if (f[0] === 'R' || f[0] === 'C' || f[1] === 'R' || f[1] === 'C') i++
  }
  return out
}

/**
 * Un fichier que le bloc du mode auto fait relire avant la fusion d'un groupe (`LOADED_EVERYWHERE`, hooks/auto-consignes.ts) :
 * chargé dans toutes les sessions (un `CLAUDE.md` à toute profondeur, une règle sous `config/rules/`, un
 * `config/CLAUDE.<nom>.md`), ou les règles d'une mission de flow-board. Casse ignorée : un disque qui ne la distingue pas
 * charge aussi `claude.md`.
 */
export const isRulesFile = path => /(?:^|\/)CLAUDE\.md$|^config\/rules\/|^config\/CLAUDE\.[^/]+\.md$|(?:^|\/)flow-board\/reference\/regles-mission\.md$/i.test(path)

/** Un nom de fichier rendu par git, tel qu'il s'imprime : contrôles, invisibles et séparateurs de ligne écrits en échappement, 200 signes au plus. */
export const shownPath = path => {
  const shown = path.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]/gu, c => `\\u{${c.codePointAt(0).toString(16)}}`)
  return shown.length > 200 ? `${shown.slice(0, 199)}…` : shown
}

/** Les opérations en cours que git note dans le dossier git propre à `cwd` (clone ou worktree). */
const PENDING = ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']

/** La première opération en cours dans `cwd`, ou null. */
const pending = cwd => PENDING.find(name => existsSync(resolve(cwd, read(cwd, ['rev-parse', '--git-path', name])))) ?? null

/** Les deux gestes qui sortent d'une fusion laissée en conflit dans le worktree, à lancer par la session, dans ce worktree. */
const leaveMerge = wt => `dans le worktree du groupe (${shellQuote(wt)}), lance toi-même l’un des deux gestes : git merge --abort pour repartir de zéro, ou résous les conflits puis git commit --no-edit (le hook repasse) ; puis relance ce script`

/**
 * La sortie d'une fusion préparée dont le hook a échoué (procedure-groupe-fin.md) : jamais un correctif dans le commit
 * de fusion, que la revue du groupe ne verrait pas.
 */
const leaveHookFailure = wt => `dans le worktree du groupe (${shellQuote(wt)}), lance toi-même git merge --abort, puis : un verrou (« cannot lock ref », une autre discussion tenait une référence) se relance par ce script, une fois le verrou libre ; une suite tuée faute de mémoire (code 137, « out of memory ») se relance par ce script, une fois la mémoire revenue ; un refus de la file d’attente des suites (« pas de tour en 60 min ») ou une suite arrêtée par un signal (« arrêt demandé ») est une attente, pas un défaut : relance ce script une fois, et dis-le à la personne au second refus ; un échec vrai se corrige dans la branche du groupe, comme un correctif de sa revue (par son worker), jamais dans le commit de fusion ; puis relance ce script`

/** Les sessions de `claude agents --json` ; illisible ou en échec : ARRÊT (rien ne dit qu'aucune ne travaille). */
const agents = () => {
  const bin = process.env.FLOW_BOARD_CLAUDE || 'claude'
  let out
  try {
    out = execFileSync(bin, ['agents', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 16 * 1024 * 1024 })
  } catch (err) {
    throw new MergeStop(`claude agents --json a échoué (${String(err.stderr || err.message).trim()}) : rien ne dit qu’aucune session ne travaille dans le worktree`)
  }
  let list
  try {
    list = JSON.parse(out)
  } catch {
    throw new MergeStop('claude agents --json : sortie illisible : rien ne dit qu’aucune session ne travaille dans le worktree')
  }
  if (!Array.isArray(list)) throw new MergeStop('claude agents --json : pas une liste : rien ne dit qu’aucune session ne travaille dans le worktree')
  return list.filter(a => a !== null && typeof a === 'object')
}


/**
 * L'état du clone principal, comparé avant et après une avance rapide refusée : l'index et les fichiers suivis des
 * seuls chemins qui diffèrent entre la branche de travail et celle du groupe (`paths`, ceux qu'une avance rapide coupée
 * peut avoir écrits), jamais sa tête : un commit d'une autre discussion, ou une modification ailleurs, n'est pas pris
 * pour un dégât (une tête qui a bougé se voit à l'essai suivant, qui relit la branche de travail).
 */
const cloneState = (repo, paths) => {
  const own = new Set(paths)
  return JSON.stringify(porcelainEntries(read(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=no', '--no-renames'])).filter(e => own.has(e.path)))
}

const isLockError = text => /cannot lock ref/i.test(text)

/**
 * Un hook que git lance : le fichier existe et, hors de Windows (où git ne lit pas ce droit), il est exécutable ;
 * sinon git l'ignore en ne laissant qu'un conseil, et aucune suite n'a tourné.
 */
const isRunnable = path => {
  if (!existsSync(path)) return false
  if (process.platform === 'win32') return true
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** git 2.27 au moins (`--no-autostash` de git merge) ; sinon ÉCHEC avant tout autre appel. */
const checkGit = cwd => {
  const v = /git version (\d+)\.(\d+)/.exec(read(cwd, ['--version']))
  if (!v || Number(v[1]) < 2 || (Number(v[1]) === 2 && Number(v[2]) < 27)) throw fail(`git 2.27 au moins est requis (--no-autostash) ; ${v ? `${v[1]}.${v[2]}` : 'version illisible'} ici`)
}

/**
 * Une avance rapide dans le clone principal, vers `head` (`refs/heads/<branche du groupe>`) : rend vrai quand la
 * branche de travail y est arrivée. La branche sortie du clone se relit juste avant : une autre discussion a pu en
 * sortir une autre (pendant le hook de la fusion du worktree), que l'avance rapide ferait avancer à sa place : ARRÊT.
 * Refusée, l'état du clone d'après est comparé à celui d'avant : un écart (la tête ou l'index et les fichiers des chemins
 * du groupe ont bougé sans que la branche avance) est un ÉCHEC dit, jamais réparé ; « cannot lock ref » aussi. Ni
 * l'autostash (il remiserait les changements d'une autre discussion dans la pile commune) ni le conseil de git sur une
 * branche divergente (`git merge --no-ff`, `git rebase`, deux gestes interdits ici) ne s'en mêlent.
 */
const fastForward = (repo, work, head) => {
  const current = read(repo, ['branch', '--show-current'])
  if (current !== work) throw new MergeStop(`le clone principal a maintenant ${JSON.stringify(current)} sortie, plus ${work} (une autre discussion a changé de branche) : aucune avance rapide n’est lancée, n’y touche pas, dis-le à la personne`)
  const paths = read(repo, ['diff', '--name-only', '--no-renames', '-z', `refs/heads/${work}`, head]).split('\0').filter(Boolean)
  const before = cloneState(repo, paths)
  const r = act(repo, ['-c', 'advice.diverging=false', 'merge', '--ff-only', '--no-overwrite-ignore', '--no-autostash', head])
  const tip = read(repo, ['rev-parse', '--verify', `${head}^{commit}`])
  // Arrivée : la tête du groupe est dans la branche de travail (une autre discussion a pu commiter juste après).
  if (r.status === 0 && read(repo, ['merge-base', '--is-ancestor', tip, `refs/heads/${work}`], [1]) !== null) return (progress.forwarded = true)
  if (r.status === 0) throw fail(`git merge --ff-only a rendu 0 sans amener ${work} sur la tête du groupe (la branche sortie du clone est maintenant ${JSON.stringify(read(repo, ['branch', '--show-current']))}) : dis-le à la personne`)
  const after = cloneState(repo, paths)
  if (after !== before)
    throw fail(`l’avance rapide a échoué${isLockError(r.text) ? ' sur « cannot lock ref » (une autre discussion tenait la référence)' : ''} et l’état du clone principal a changé (son index et ses fichiers suivis, qui portent peut-être les fichiers du groupe sous l’ancienne tête) : ne commite rien dans le clone principal ; une fois le verrou libre (l’autre discussion a fini), relance ce script, dont l’avance rapide remet la tête d’accord avec l’index et l’arbre (constaté avec git 2.54) ; encore refusée : dis-le à la personne avec git status`)
  if (isLockError(r.text)) throw fail(`l’avance rapide a échoué sur « cannot lock ref » (une autre discussion tenait la référence) ; ${work} n’a pas bougé, le clone principal non plus : relance ce script quand elle aura fini`)
  return false
}

/**
 * L'arrêt quand la branche de travail a été réécrite (un rebase, un écrasement de commits, par /project:sync par exemple) :
 * une fusion ramènerait l'historique d'avant la réécriture. Trois signes, sans état gardé, dans le doute un arrêt : un
 * commit du groupe hors de la branche de travail qui a été dans celle-ci (une de ses anciennes têtes, lues dans son reflog,
 * le porte : le départ du groupe), un commit du groupe dont le patch y est déjà sous un autre hash, ou une fusion du groupe
 * dont un parent n'y est plus. Un reflog absent ou purgé ne prouve rien : les deux autres signes restent. Ne lit que git.
 */
const refuseRewritten = (repo, work, workRef, head) => {
  const groupOwn = new Set(read(repo, ['rev-list', `${workRef}..${head}`]).split('\n').filter(Boolean))
  const oldTips = [...new Set(read(repo, ['log', '-g', '--format=%H', workRef], [128]) ?.split('\n').filter(h => /^[0-9a-f]{40,64}$/.test(h)) ?? [])]
  const dropped = oldTips.length === 0 ? [] : read(repo, ['rev-list', '--stdin'], [], `${oldTips.join('\n')}\n^${workRef}\n`).split('\n').filter(Boolean)
  const wasInWork = dropped.some(c => groupOwn.has(c))
  const cherry = read(repo, ['cherry', workRef, head]).split('\n').filter(Boolean)
  const rewritten = cherry.some(l => l.startsWith('- '))
  const merges = read(repo, ['rev-list', '--first-parent', '--merges', '--parents', `${workRef}..${head}`]).split('\n').filter(Boolean)
  const lost = merges.map(l => l.split(' ')).filter(p => p.length >= 3).some(p => p.slice(2).some(parent => read(repo, ['merge-base', '--is-ancestor', parent, workRef], [1]) === null))
  if (wasInWork || rewritten || lost) throw new MergeStop(`${work} semble réécrite depuis le départ du groupe (${wasInWork ? `un commit du groupe a été dans ${work} (son reflog) et n’y est plus` : rewritten ? 'un commit du groupe a son patch dans la branche de travail sous un autre hash : une réécriture, ou un commit de la branche de travail repris par cherry-pick dans le groupe' : 'une fusion du groupe a un parent qui n’est plus dans la branche de travail'}) : la branche de travail ne reçoit rien, et ce script ne rebase jamais : dis-le à la personne (le rebase du « Geste de fin » de procedure-groupe-fin.md, dans le worktree du groupe, se fait à sa demande)`)
}

/**
 * Les fichiers à relire (`isRulesFile`) que le groupe change depuis son départ de la branche de travail (trois points : une
 * règle changée par une autre mission sur la branche de travail n'est pas la sienne ; une branche de travail
 * réécrite et sortie de l'histoire du groupe est écartée avant, `refuseRewritten`). Les noms, tels que git les rend, ne servent qu'à se comparer et à s'imprimer.
 */
const rulesOf = (repo, workRef, head) => read(repo, ['diff', '--name-only', '--no-renames', '-z', `${workRef}...${head}`]).split('\0').filter(isRulesFile)

/** Des noms de fichiers dans un message : 20 au plus, le reste compté (`shownPath` pour chacun). */
const listed = files => `${files.slice(0, 20).map(shownPath).join(', ')}${files.length > 20 ? ` (et ${files.length - 20} autres, listés plus haut)` : ''}`

/** L'arrêt RELECTURE sur `files`, chacun imprimé sur sa ligne avant le verdict ; rien sans fichier. */
const refuseUnseen = files => {
  if (files.length === 0) return
  for (const file of files) console.log(`à relire : ${shownPath(file)}`)
  throw new MergeStop(`le groupe change des fichiers chargés dans toutes les sessions, ou les règles d’une mission (${listed(files)}) : avant de fusionner, en mode auto avec la case « Relecture après la fusion » cochée, déclare « Réglage : Relecture après la fusion : <fichier> » au tableau de bord, un choix par fichier ; sinon, fais relire à la personne chaque phrase ajoutée ou retirée (en mode auto, par une question bloquante sur ce groupe) et attends sa réponse ; puis relance la même commande avec --regles-vues`, 'relecture')
}

/** La suite d'un ARRÊT après la fusion du worktree : `files`, les règles qu'elle fait apparaître et que le premier jugement n'avait pas nommées, à relire elles aussi ; vide sans elles. */
const stillDue = files => {
  if (files.length === 0) return ''
  for (const file of files) console.log(`à relire : ${shownPath(file)}`)
  return ` ; la fusion porte le changement du groupe dans des fichiers à relire que ce script n’avait pas nommés (${listed(files)}) : relance sans --regles-vues, il dira le geste dû`
}

/** Le verdict ; ne lève que `MergeStop`. Imprime au fil de l'eau ce qu'il vérifie et ce qu'il lance. */
export const merge = (argv, cwd = process.cwd()) => {
  // Le bilan de cet appel seul, même lancé plusieurs fois dans un même processus.
  Object.assign(progress, { repo: undefined, work: undefined, tip: undefined, merged: false, forwarded: false, rulesSeen: false })
  const args = parseArgs(argv)
  progress.rulesSeen = args.rulesSeen === true
  checkGit(cwd)
  const blocks = parsePorcelain(read(cwd, ['worktree', 'list', '--porcelain']))
  const repo = blocks[0]?.path
  if (!repo) throw fail('git worktree list --porcelain : aucun bloc')
  if (norm(cwd) !== norm(repo)) throw new MergeStop(`lance ce script depuis le clone principal (${repo}), pas depuis ${cwd}`)
  const work = read(repo, ['branch', '--show-current'])
  if (!isSafeBranch(work)) throw new MergeStop(`la branche sortie du clone principal est hors forme ou absente (${JSON.stringify(work)}) : HEAD détachée ?`)
  if (work !== args.work) throw new MergeStop(`le clone principal a ${work} sortie, pas la branche de travail attendue ${args.work} : n’y touche pas, dis-le à la personne`)
  console.log(`branche de travail : ${work}`)
  Object.assign(progress, { repo, work, tip: read(repo, ['rev-parse', '--verify', `refs/heads/${work}^{commit}`]) })

  // Le worktree : celui que git liste au chemin attendu, sur une branche en forme ; jamais un chemin deviné.
  const expected = join(repo, '.claude', 'worktrees', args.worktree)
  const block = blocks.slice(1).find(b => norm(b.path) === norm(expected))
  if (!block) throw new MergeStop(`aucun worktree de git worktree list à ${expected}`)
  const wt = block.path
  if (!isQuotableDir(wt) || !isInside(wt, join(repo, '.claude', 'worktrees')) || norm(wt) === norm(join(repo, '.claude', 'worktrees'))) throw new MergeStop(`le worktree ${JSON.stringify(wt)} n’est pas un worktree de groupe (<dépôt>/.claude/worktrees/<nom>, sans apostrophe ni caractère de contrôle)`)
  if (block.isDetached || block.branch === undefined) throw new MergeStop(`le worktree ${wt} n’a pas de branche sortie (HEAD détachée, rebase ou bisect en cours ?)`)
  const group = block.branch
  if (!isSafeBranch(group)) throw new MergeStop(`la branche du worktree est hors forme (${JSON.stringify(group)})`)
  if (group === work) throw new MergeStop('la branche du worktree est la branche de travail')
  if (!existsSync(wt)) throw new MergeStop(`le dossier du worktree ${wt} n’existe plus`)
  console.log(`worktree : ${wt}`)
  console.log(`branche du groupe : ${group}`)

  // Aucune opération en cours, ni dans le clone ni dans le worktree.
  const inRepo = pending(repo)
  if (inRepo) throw new MergeStop(`une opération est en cours dans le clone principal (${inRepo}) : n’y touche pas, dis-le à la personne`)
  const inWt = pending(wt)
  if (inWt === 'MERGE_HEAD') throw new MergeStop(`une fusion est en cours dans le worktree du groupe (laissée par un lancement interrompu, ou par la session) : ${leaveMerge(wt)}`)
  if (inWt) throw new MergeStop(`une opération est en cours dans le worktree du groupe (${inWt}) : n’y touche pas, dis-le à la personne`)

  // Aucune session au travail dans le worktree (un worker renvoyé appliquer des correctifs, par exemple). Le worker qui
  // vient de rendre son compte rendu finit souvent son tour : la liste se relit, comme à la fermeture (`restWaitMs` de
  // fermeture.mjs, 60 s au plus), avant de s'arrêter.
  const busyIn = () => agents().filter(a => typeof a.cwd === 'string' && isInside(a.cwd, wt) && !isIdle(a))
  let busy = busyIn()
  const wait = restWaitMs()
  const begun = performance.now()
  while (busy.length > 0 && performance.now() - begun < wait) {
    sleep(Math.min(2_000, Math.max(50, wait / 20)))
    busy = busyIn()
  }
  if (busy.length > 0) throw new MergeStop(`une session travaille encore dans le worktree du groupe (${busy.map(a => JSON.stringify(a.name ?? a.id)).join(', ')}), après ${Math.round(wait / 1000)} s d’attente : attends qu’elle ait fini, puis relance ce script`)
  console.log('sessions : aucune au travail dans le worktree d’après claude agents --json ; une session de l’app Desktop n’y paraît pas : ListAgents le vérifie')

  // L'arbre du worktree propre. Seulement des changements indexés, rien de modifié après eux ni de non suivi : sans doute
  // une fusion coupée pendant son hook (git n'écrit MERGE_HEAD qu'après lui), dont git merge --abort ne sortirait pas.
  const dirty = porcelainEntries(read(wt, ['status', '--porcelain', '--untracked-files=all', '-z']))
  if (dirty.length > 0) {
    const files = `${dirty.slice(0, 20).map(e => e.path).join(', ')}${dirty.length > 20 ? ` (et ${dirty.length - 20} autres)` : ''}`
    // Ce que la fusion de la branche de travail apporterait au groupe : seulement ces chemins-là font penser à une fusion
    // coupée ; tout autre changement indexé (un commit coupé du worker, un git add) ne se défait jamais d'ici.
    const brought = new Set(read(wt, ['diff', '--name-only', '--no-renames', '-z', `HEAD...refs/heads/${work}`]).split('\0').filter(Boolean))
    if (dirty.every(e => e.index !== ' ' && e.index !== '?' && e.tree === ' ' && brought.has(e.path))) throw new MergeStop(`l’arbre du worktree du groupe ne porte que des changements indexés (${files}), sans fusion notée : sans doute une fusion coupée pendant son hook (git n’écrit MERGE_HEAD qu’après lui) ; n’y touche pas et dis-le à la personne : en sortir (git reset --merge dans ce worktree, qui défait ces changements indexés) ne se fait qu’à sa demande, puis ce script se relance`)
    throw new MergeStop(`l’arbre du worktree du groupe porte des fichiers modifiés ou non suivis : ${files}`)
  }

  const head = `refs/heads/${group}`
  const workRef = `refs/heads/${work}`
  // Déjà fusionnée (la branche du groupe est dans la branche de travail, qui a peut-être avancé depuis) : rien à faire.
  if (read(repo, ['merge-base', '--is-ancestor', head, workRef], [1]) !== null) return `${group} est déjà entièrement dans ${work} : rien à fusionner, aucun geste`

  // Réécrite et sortie de l'histoire du groupe, elle s'arrête d'abord : leur base commune a reculé, et les règles d'une autre
  // mission y passeraient pour celles du groupe. Un simple recul (`git reset` vers un commit d'avant) n'arrête pas : le
  // groupe y ramènerait vraiment ce qui en a été retiré, règles comprises, et RELECTURE les nomme.
  if (read(repo, ['merge-base', '--is-ancestor', workRef, head], [1]) === null) refuseRewritten(repo, work, workRef, head)
  // Ce que `--regles-vues` couvre : les fichiers de ce premier jugement, redits en une ligne ; aucun autre.
  const seen = rulesOf(repo, workRef, head)
  if (args.rulesSeen !== true) refuseUnseen(seen)
  else if (seen.length > 0) console.log(`fichiers à relire, geste dit fait (--regles-vues) : ${seen.map(shownPath).join(', ')}`)
  if (fastForward(repo, work, head)) return `la branche de travail ${work} a avancé jusqu’à ${group}, en avance rapide`

  // Refusée : la branche de travail est-elle déjà dans celle du groupe ? Alors la cause est ailleurs (des fichiers du
  // clone principal qu'une autre discussion modifie, un verrou) : rien à amener.
  if (read(repo, ['merge-base', '--is-ancestor', workRef, head], [1]) !== null) throw fail(`l’avance rapide a été refusée alors que ${work} est déjà dans ${group} (des fichiers du clone principal en travail, un verrou ?) ; ${work} n’a pas bougé : dis-le à la personne, avec la sortie de git ci-dessus`)

  // Elle a pu être réécrite depuis le premier jugement (une autre discussion).
  refuseRewritten(repo, work, workRef, head)

  // Amener la branche de travail dans le worktree du groupe, le hook laissé tourner.
  const workTip = read(repo, ['rev-parse', '--verify', `${workRef}^{commit}`])
  // --ff et --no-autostash : ni merge.ff=only ni merge.autoStash de la config de la personne ne changent ce geste ; le
  // message nomme la branche par son nom court, déjà vérifié.
  const m = act(wt, ['merge', '--no-edit', '--ff', '--no-autostash', '--no-overwrite-ignore', '-m', `Merge branch '${work}' into ${group}`, workRef], true)
  if (m.status !== 0) {
    if (pending(wt) === 'MERGE_HEAD') {
      const conflicts = read(wt, ['diff', '--name-only', '--diff-filter=U']).split('\n').filter(Boolean)
      if (conflicts.length > 0) {
        // Résolue et commitée par la session, cette fusion ne repassera pas par ici : les règles qu'elle fait apparaître se nomment maintenant.
        const unseen = read(wt, ['diff', '--cached', '--name-only', '--no-renames', '-z', workRef]).split('\0').filter(file => isRulesFile(file) && !seen.includes(file))
        throw new MergeStop(`la fusion de ${work} dans le worktree du groupe bute sur un conflit (${conflicts.join(', ')}) ; elle y reste en cours, jamais dans le clone principal, et ${work} n’a pas bougé : ${leaveMerge(wt)}${stillDue(unseen)}`)
      }
      // La sortie de git est passée en direct, sans copie : le hook en échec et le verrou (« cannot lock ref » après lui)
      // laissent le même état, et seule cette sortie, montrée au-dessus, les distingue.
      throw fail(`la fusion de ${work} dans le worktree du groupe a échoué au hook ou sur un verrou (sa sortie ci-dessus le dit : « cannot lock ref » est un verrou) ; elle y reste préparée, et ${work} n’a pas bougé : ${leaveHookFailure(wt)}`)
    }
    throw fail(`la fusion de ${work} dans le worktree du groupe a échoué sans rien laisser en cours (sa sortie ci-dessus) ; ${work} n’a pas bougé : dis-le à la personne`)
  }
  progress.merged = true
  if (pending(wt) !== null) throw fail(`la fusion dans le worktree du groupe a rendu 0 mais une opération y est encore en cours ; ${work} n’a pas bougé : dis-le à la personne`)
  if (read(wt, ['merge-base', '--is-ancestor', workTip, 'HEAD'], [1]) === null) throw fail(`la fusion dans le worktree du groupe a rendu 0 sans y amener ${work} ; ${work} n’a pas bougé : dis-le à la personne`)

  // Réécrite pendant le hook, qui peut durer : le même arrêt que plus haut, avant de juger les règles.
  if (read(repo, ['merge-base', '--is-ancestor', workRef, head], [1]) === null) refuseRewritten(repo, work, workRef, head)
  // Les règles que le premier jugement n'avait pas nommées : la fusion a pu suivre un renommage jusque dans l'une d'elles.
  const unseen = rulesOf(repo, workRef, head).filter(file => !seen.includes(file))
  // Sans hook pre-merge-commit (celui que git aurait lancé dans le worktree ; son chemin suit core.hooksPath), aucune
  // suite n'a tourné sur l'arbre fusionné : arrêt avant l'avance rapide, que le script relancé fera seule une fois la
  // suite passée dans le worktree.
  const hadHook = isRunnable(resolve(wt, read(wt, ['rev-parse', '--git-path', 'hooks/pre-merge-commit'])))
  if (!hadHook) throw new MergeStop(`${work} amenée dans ${group} par une fusion dans son worktree, sans hook pre-merge-commit : aucune suite n’a tourné sur l’arbre fusionné ; lance la suite complète du projet dans le worktree du groupe (${shellQuote(wt)}), corrige-la dans la branche du groupe si elle échoue, puis relance ce script, qui fera la seule avance rapide${stillDue(unseen)}`)

  // Une seule avance rapide de plus, ce qu'elle amène rejugé d'abord : une règle que le premier jugement n'avait pas
  // nommée arrête même avec `--regles-vues` (relue sous un ancien nom, elle se redemande : le doute retient).
  refuseUnseen(unseen)
  if (fastForward(repo, work, head)) return `${work} amenée dans ${group} (fusion dans son worktree, son hook pre-merge-commit passé), puis avancée jusqu’à ${group}, en avance rapide`
  // Refusée de nouveau : la branche de travail a encore bougé, ou le clone principal la bloque pour une autre raison.
  const isStillIn = read(repo, ['merge-base', '--is-ancestor', workRef, head], [1]) !== null
  throw fail(`l’avance rapide a encore été refusée après la fusion dans le worktree du groupe ; ${group} porte la fusion ; ${isStillIn ? `${work} est pourtant déjà dans ${group} : le clone principal la bloque (des fichiers qu’une autre discussion modifie, un verrou : la sortie de git ci-dessus) ; dis-le à la personne` : `${work} a de nouveau bougé pendant la fusion : relance ce script une fois les autres discussions arrêtées de commiter, ou dis-le à la personne`}`)
}

/** Le code de sortie d'un verdict : 0 FUSIONNÉ, 2 ARRÊT, 3 RELECTURE, 1 ÉCHEC. */
export const exitCode = verdict => (verdict === 'FUSIONNÉ' ? 0 : verdict === 'ARRÊT' ? 2 : verdict === 'RELECTURE' ? 3 : 1)

/**
 * Ce que le lancement a fait, pour le bilan d'un arrêt : `work` et `tip`, la branche de travail et sa tête lues avant tout
 * geste ; `merged`, vrai une fois la fusion du worktree commitée ; `forwarded`, vrai une fois une avance rapide arrivée ;
 * `rulesSeen`, vrai quand `--regles-vues` est donné (le bilan dit quand la redonner : elle couvre tout ce que voit le premier jugement d'un lancement).
 */
const progress = { repo: undefined, work: undefined, tip: undefined, merged: false, forwarded: false, rulesSeen: false }

/**
 * Le bilan qui finit chaque ARRÊT, RELECTURE et ÉCHEC : ce qui a été fait, ce qui ne l'a pas été, et si la branche de travail a
 * bougé, relu de git (jamais supposé) ; avant toute lecture (un argument hors forme), aucune commande n'a été lancée.
 */
const summary = () => {
  if (progress.tip === undefined) return 'bilan : aucun geste fait, aucune branche touchée'
  let now = null
  try {
    now = read(progress.repo, ['rev-parse', '--verify', `refs/heads/${progress.work}^{commit}`])
  } catch {
    // Illisible : le bilan le dit.
  }
  const moved = now === null ? `${progress.work} : sa tête ne se relit pas` : now === progress.tip ? `${progress.work} n’a pas bougé (relu)` : progress.forwarded ? `${progress.work} a avancé par l’avance rapide de ce script` : `${progress.work} a bougé pendant le lancement, sans avance rapide de ce script (une autre discussion a commité ?)`
  return `bilan : ${progress.merged ? `fait : la fusion de ${progress.work} dans le worktree du groupe, commitée sur sa branche ; pas fait : l’avance rapide` : 'fait : rien (aucune fusion commitée) ; pas fait : la fusion et l’avance rapide'} ; ${moved}${progress.rulesSeen ? ' ; une relance ne redonne --regles-vues que si la branche du groupe n’a pas changé depuis (ni correctif, ni conflit résolu) : sinon relance sans elle, le script nomme les fichiers à relire' : ''}`
}

const main = argv => {
  let line
  try {
    const done = merge(argv)
    console.log(`fait : ${done}`)
    line = 'FUSIONNÉ'
  } catch (err) {
    const isStop = err instanceof MergeStop
    const verdict = !isStop || err.kind === 'echec' ? 'ÉCHEC' : err.kind === 'relecture' ? 'RELECTURE' : 'ARRÊT'
    line = `${verdict} : ${isStop ? err.message : String(err?.message ?? err)} — ${summary()}`
  }
  console.log(line)
  return exitCode(line.split(' ')[0])
}

/** Lancé lui-même (pas importé par un test). */
const isMain = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()
if (isMain) process.exitCode = main(process.argv.slice(2))
