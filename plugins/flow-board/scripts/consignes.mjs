#!/usr/bin/env node
// Fichier de consignes d'une revue (point 7 de la section 2 de la procédure, reference/procedure-groupe-ticket.md) : celle d'un
// ticket, celle d'un groupe ou sa revue de sécurité, écrit depuis le gabarit reference/consignes-revue.md
// au lieu d'être recopié à la main :
//
//   node <dossier de flow-board>/scripts/consignes.mjs <fichier de ticket> <base>..<fin> <sortie>
//        [--chemins <chemin>…] [--choix <fichier des choix>] [--faits <fichier ou id de ticket>…] [--declares <fichier>]
//        [--relecteur <id du ticket> [--tmp <dossier>]] [--zones-securite]
//   node <dossier de flow-board>/scripts/consignes.mjs --groupe <id du groupe> <base>..<fin> <sortie> <fichier de ticket>…
//        [--chemins <chemin>…] [--choix <fichier des choix>] [--declares <fichier>] [--tmp <dossier>]
//   node <dossier de flow-board>/scripts/consignes.mjs --securite <id du groupe> <base>..<lancement> <sortie> <fichier de ticket>…
//        [--chemins <chemin>…] [--choix <fichier des choix>] [--declares <fichier>] [--tmp <dossier>]
//
// `--help` imprime ces lignes d'usage (`HELP`) et sort en 0, sans rien écrire.
//
// à lancer depuis la racine du worktree. `--groupe` écrit les consignes de la revue du groupe : les lignes
// « Revue du groupe » du gabarit gardées et remplies (les ids des tickets, tirés de leurs fichiers, leurs
// chemins et leurs invariants), les lignes propres à un ticket retirées, et le dossier du relecteur
// `groupe-<id>` créé et nommé (celui de `snapshot.mjs --dossier groupe-<id>`). `--securite` écrit celles de
// la revue de sécurité du groupe : le même périmètre et les invariants des tickets, sans les deux lignes
// qui s'adressent à la revue de code du groupe (son mandat, « se concentrer sur les interactions… », et
// « Revue du groupe, sécurité » : la revue de sécurité suit sa propre méthode), avec le dossier
// `securite-<id>` ; `<lancement>` est le hash de HEAD au lancement, écrit en clair (jamais `HEAD` ni une
// branche : refusé). Seule la revue d'un groupe garde l'exception des correctifs d'une revue `--fix`, dans
// ses lignes « À ne pas faire » et « Où écrire » : la revue d'un ticket et la revue de sécurité n'écrivent
// jamais dans l'arbre. L'id du groupe passe le garde `isGroupId` (lettres et chiffres ASCII, 12 au plus) ; `--faits` et
// `--relecteur` ne valent que pour un ticket. Le ticket donne son id et son titre (sa première ligne,
// « # <id>: <titre> »), son invariant (ligne « Invariant … : « … » », ou la liste qui suit une ligne
// « Invariants … : ») et son lecteur (ligne « Lecteur : <qui> »), en gras ou non, fins de ligne CRLF
// comprises. `CODING_STANDARDS.md` se prend à la racine du dépôt ; le fichier de décisions à côté du
// ticket (son dossier, puis le dossier au-dessus, puis la racine), lu dans le clone principal quand il
// y est : la copie d'un worktree date du départ de sa branche. `--chemins` limite le diff aux chemins
// de la mission quand d'autres commitent sur la branche ; `--choix` donne le fichier des choix déjà
// déclarés de la mission ; `--faits` les tickets déjà faits du groupe qui touchent les mêmes fichiers,
// dont les critères sont recopiés (un chemin, ou l'id d'un ticket, dont le fichier `<id>-*.md` se cherche
// dans le dossier du ticket relu, l'id passant le garde `isTicketId`) ; `--chemins` et `--faits` prennent
// un argument par chemin ou id : un chemin absolu n'y est accepté que sous la racine du dépôt (comparés par
// leurs chemins réels, un chemin qui n'existe plus par son dossier existant le plus proche ; `--chemins` le
// reçoit alors relatif à la racine, ses seuls dossiers résolus (un lien du dépôt reste le lien), puis le
// contrôle `isSafePath`, `--faits` lit le même fichier, résolu en entier), sinon refus
// qui dit de donner un chemin relatif à la racine du dépôt ; une autre valeur à espaces est refusée, citée
// entière, sans commande proposée ; `--declares` un fichier des choix de la session pas encore dans
// le fichier des choix, un par ligne ; `--relecteur` crée le dossier du relecteur de ce ticket (celui de
// `snapshot.mjs --dossier` : dans le dossier temporaire de la session quand `CLAUDE_JOB_DIR` en désigne un,
// sinon dans le dossier git du worktree) et le nomme comme le seul où il écrit : l'id
// vient de la session, jamais du fichier de ticket, et passe la forme d'un id de `snapshot.mjs`. `--tmp <dossier>`
// (une fois, avec un dossier du relecteur : `--relecteur`, `--groupe` ou `--securite`) donne le dossier temporaire
// d'une session sans `CLAUDE_JOB_DIR`, comme `snapshot.mjs --tmp` : le dossier du relecteur y est `revue-<id>`
// quand la variable manque ou est inutilisable ; il passe les mêmes contrôles (le dossier donné, puis
// `revue-<id>` ni lien ni fichier), même quand la variable passe avant lui, et un refus fait échouer avant
// toute écriture. Le texte de chaque ligne est celui du gabarit, ses trous `<…>`
// remplis ; le script ne choisit que les lignes entre crochets qui s'appliquent : un trou qu'il ne
// connaît pas, ou une ligne qu'il ne sait pas classer, le fait échouer (code 1) au lieu d'écrire un
// fichier faux. La revue d'un ticket reçoit aussi la ligne « Axe Standards d'un ticket » : le chemin absolu
// du SKILL.md du skill mattpocock-skills:code-review (sa liste d'odeurs de code), résolu à chaque écriture d'après le dossier
// du script, jamais d'un argument (`codeReviewSkill` : le skill voisin du dépôt, sinon le registre
// `installed_plugins.json` du dossier `plugins/` au-dessus du script, gardé sous ce dossier), ou « non
// trouvé » et où il a été cherché, sans faire échouer le script. La plage et les chemins, qui entrent dans une commande `git diff` du relecteur,
// passent une liste blanche. Les consignes propres au projet, `.claude/flow-board/consignes-projet.md` à la
// racine du clone principal d'abord, puis, à défaut, à celle du worktree (la seule racine du dépôt sans clone
// principal distinct)
// (fichier ordinaire, sans lien sur son chemin, 20 000 octets au plus), sont jointes en entier
// à chaque fichier de consignes, dans les trois modes, sous le titre « Consignes du projet », après le texte du
// gabarit et dans un bloc de code clos (fins de ligne ramenées à LF) : aucune de leurs lignes ne remplace ni ne
// déplace une consigne du gabarit. Absent : le fichier d'avant, à l'octet près ; un lien, un dossier, un fichier
// illisible ou trop grand fait échouer, sans fichier de consignes ni dossier du relecteur. `--zones-securite`
// (sans valeur, revue d'un ticket seulement : la revue de sécurité est désactivée pour le projet) écrit la
// ligne « Zones de sécurité » du gabarit : la liste des zones de la section 1 de `reference/revue-securite.md`
// de ce même plugin (`securityZones`), lue d'après le dossier du script, jamais d'un argument ; une section 1
// introuvable, ou sans sa liste, fait échouer sans rien écrire ; sans l'option, la ligne part. Sans dépendance hors de Node.

import { execFileSync } from 'node:child_process'
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { givenTmp, reviewDir, SnapshotError } from './snapshot.mjs'

export class ConsignesError extends Error {}

const TEMPLATE = fileURLToPath(new URL('../reference/consignes-revue.md', import.meta.url))
/** Le dossier de flow-board, lu du chemin du script : jamais d'un argument. */
const PLUGIN_DIR = fileURLToPath(new URL('..', import.meta.url))
/** La méthode de la revue de sécurité de ce plugin, dont `--zones-securite` lit la section 1. */
const SECURITY_METHOD = fileURLToPath(new URL('../reference/revue-securite.md', import.meta.url))
const OPTIONS = { '--chemins': 'many', '--faits': 'many', '--choix': 'one', '--declares': 'one', '--relecteur': 'one', '--groupe': 'one', '--securite': 'one', '--tmp': 'one', '--zones-securite': 'flag' }

/** Le début de la liste des zones dans la section 1 de la méthode de sécurité, et le début de sa phrase « en dehors ». */
const ZONES_START = 'une zone de cette liste : '
const ZONES_OUTSIDE = 'En dehors :'

/**
 * La liste des zones de la section 1 (« ## 1. … », jusqu'au titre suivant) d'un texte de la méthode de la
 * revue de sécurité : de « une zone de cette liste : » jusqu'à la fin de la phrase « En dehors : … » (ce
 * qui n'en fait pas partie), lignes jointes, sans le point final. Une section 1 absente, ou qui ne porte pas
 * ces deux repères dans cet ordre, lève ConsignesError.
 */
export const securityZones = text => {
  const lines = lf(text).split('\n')
  const start = lines.findIndex(l => /^## 1\.\s/.test(l))
  if (start < 0) throw new ConsignesError('section 1 de la méthode de la revue de sécurité (revue-securite.md) introuvable : aucun fichier de consignes n\'est écrit')
  const after = lines.slice(start + 1)
  const end = after.findIndex(l => /^#{1,3} /.test(l))
  const section = (end < 0 ? after : after.slice(0, end)).join(' ').replace(/\s+/g, ' ')
  const from = section.indexOf(ZONES_START)
  const outside = from < 0 ? -1 : section.indexOf(ZONES_OUTSIDE, from)
  if (outside < 0) throw new ConsignesError(`section 1 de la méthode de la revue de sécurité (revue-securite.md) sans sa liste de zones (« ${ZONES_START.trim()} » puis « ${ZONES_OUTSIDE} ») : aucun fichier de consignes n'est écrit`)
  const stop = section.indexOf('. ', outside)
  return section.slice(from + ZONES_START.length, stop < 0 ? undefined : stop).trim().replace(/\.$/, '')
}

/** Une révision git d'une plage : lettres, chiffres et `_ / . ^ ~ -`, sans « - » en tête ni « .. ». */
const SAFE_REV = /^[A-Za-z0-9_][A-Za-z0-9_/.^~-]{0,199}$/
/** Un chemin de la mission pour `git diff -- <chemins>` : la même liste blanche, sans « .. ». */
const SAFE_PATH = /^[A-Za-z0-9_.][A-Za-z0-9_/.-]{0,199}$/

/** Une plage `<base>..<fin>` dont chaque bout passe la liste blanche. */
export const isSafeRange = value => {
  if (typeof value !== 'string') return false
  const parts = value.split('..')
  return parts.length === 2 && parts.every(p => SAFE_REV.test(p) && !p.includes('..'))
}

/** Le hash d'un commit écrit en clair : la fin de la plage d'une revue de sécurité, figée à son lancement. */
const COMMIT_HASH = /^[0-9a-f]{7,64}$/

/** L'id d'un groupe que `--groupe` et `--securite` acceptent : lettres et chiffres ASCII, 12 au plus. */
const GROUP_ID = /^[A-Za-z0-9]{1,12}$/

/** Un id de groupe que le script accepte : il nomme le dossier du relecteur. */
export const isGroupId = value => typeof value === 'string' && GROUP_ID.test(value)

/** Une liste « a, b et c ». */
const andList = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items.at(-1)}`)

/** Un chemin que `--chemins` accepte. */
export const isSafePath = value => typeof value === 'string' && SAFE_PATH.test(value) && !value.split('/').includes('..')

/**
 * Un chemin de SKILL.md que le fichier de consignes peut écrire entre backticks : lettres et chiffres ASCII
 * et `_ . / : \ @ + -` (ni espace, ni contrôle, ni backtick, ni séparateur de ligne), 1 000 signes au plus,
 * sans segment « .. ». Un autre chemin donne « non trouvé » : le corpus hostile commun le fait refuser.
 */
const SAFE_SKILL_PATH = /^[A-Za-z0-9_./:\\@+-]{1,1000}$/
export const isSafeSkillPath = value => typeof value === 'string' && SAFE_SKILL_PATH.test(value) && !value.replace(/\\/g, '/').split('/').includes('..')

/** Le SKILL.md du skill mattpocock-skills:code-review sous le dossier d'une installation de mattpocock-skills. */
const SKILL_TAIL = ['skills', 'engineering', 'code-review', 'SKILL.md']

const isFile = path => {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

const realOrNull = path => {
  try {
    return realpathSync(path)
  } catch {
    return null
  }
}

/** Les `installPath` du registre des plugins (relu tel quel) : ceux des clés `mattpocock-skills@…`, des textes seulement. */
const skillInstalls = raw => {
  const plugins = raw !== null && typeof raw === 'object' ? raw.plugins : undefined
  if (plugins === null || typeof plugins !== 'object' || Array.isArray(plugins)) return []
  const out = []
  for (const [key, list] of Object.entries(plugins)) {
    if (!key.startsWith('mattpocock-skills@') || !Array.isArray(list)) continue
    for (const one of list) {
      const path = one !== null && typeof one === 'object' ? one.installPath : undefined
      if (typeof path === 'string') out.push(path)
    }
  }
  return out
}

/**
 * Le SKILL.md du skill mattpocock-skills:code-review que lit l'axe Standards du relecteur d'un ticket, pour le dossier de
 * flow-board donné : `{ path }` (absolu), ou `{ path: null, searched }` (les lieux cherchés, jamais une
 * valeur écartée du registre). D'abord le skill voisin du dépôt (`<dossier de flow-board>/../mattpocock-skills/…`,
 * écrit absolu et sans « .. », tel qu'il se lit à côté du plugin, sans résoudre ses liens) ; sinon le
 * registre `installed_plugins.json` du premier dossier `plugins` au-dessus de
 * flow-board qui en porte un (dans le dépôt, le premier `plugins` n'en a pas) : la première installation de
 * `mattpocock-skills` dont l'`installPath` est un texte absolu sans « .. », sous ce dossier `plugins/` dès
 * son texte (tel que vu du script, ou résolu), et dont le SKILL.md est un fichier qui, résolu, reste sous ce
 * dossier résolu (un lien qui en sort est écarté). Aucun disque n'est lu sur un `installPath` avant ces
 * gardes de texte : un chemin hors du dossier n'est jamais suivi. `seenAs` (le dossier de flow-board tel que
 * la commande l'a nommé, liens non résolus) admet aussi ce texte du même dossier `plugins/` : un `~/.claude`
 * qui est un lien garde ainsi sa version trouvée. Rien n'est écrit.
 */
export const codeReviewSkill = (flowBoardDir, seenAs) => {
  const own = resolve(flowBoardDir)
  const neighbour = join(dirname(own), 'mattpocock-skills', ...SKILL_TAIL)
  if (isFile(neighbour) && isSafeSkillPath(neighbour)) return { path: neighbour }
  const searched = [neighbour]
  let plugins = null
  for (let dir = own; ; dir = dirname(dir)) {
    if (basename(dir) === 'plugins' && isFile(join(dir, 'installed_plugins.json'))) {
      plugins = dir
      break
    }
    if (dirname(dir) === dir) break
  }
  if (plugins === null) return { path: null, searched }
  const registry = join(plugins, 'installed_plugins.json')
  searched.push(registry)
  let raw
  try {
    raw = JSON.parse(readFileSync(registry, 'utf8'))
  } catch {
    return { path: null, searched }
  }
  const root = realOrNull(plugins)
  if (root === null) return { path: null, searched }
  // Le même dossier `plugins/` tel que la commande a nommé le script (un `~/.claude` qui est un lien, que
  // Node résout pour le module) : gardé seulement s'il mène au même dossier ; jamais une valeur du registre.
  const allowed = [plugins, root]
  if (typeof seenAs === 'string' && seenAs !== '') {
    const up = relative(plugins, own).split(sep).filter(Boolean).length
    const seen = resolve(seenAs, ...Array(up).fill('..'))
    if (basename(seen) === 'plugins' && realOrNull(seen) === root) allowed.push(seen)
  }
  for (const install of skillInstalls(raw)) {
    const text = install.replace(/\\/g, '/')
    if (!isAbsolute(install) || text.split('/').includes('..')) continue
    // Sous le dossier `plugins/` dès le texte (vu du script, résolu, ou tel que la commande l'a nommé) : rien hors de lui n'est suivi.
    const target = resolve(install)
    if (!allowed.some(dir => target.startsWith(`${dir}${sep}`))) continue
    const real = realOrNull(join(install, ...SKILL_TAIL))
    if (real === null || !real.startsWith(`${root}${sep}`) || !isFile(real) || !isSafeSkillPath(real)) continue
    return { path: real }
  }
  return { path: null, searched }
}

/**
 * Le dossier de flow-board tel que la commande a nommé le script (`process.argv[1]`, liens non résolus), quand
 * c'est bien ce module qui tourne ; sinon undefined. Il ne sert qu'à reconnaître le texte du registre.
 */
const seenPluginDir = () => {
  const typed = process.argv[1]
  if (typeof typed !== 'string' || realOrNull(typed) !== realOrNull(fileURLToPath(import.meta.url))) return undefined
  return dirname(dirname(resolve(typed)))
}

/** La valeur de la ligne « Axe Standards d'un ticket » : le chemin, ou « non trouvé » avec les lieux cherchés. */
const skillText = skill =>
  skill.path !== null
    ? `\`${skill.path}\``
    : `non trouvé (cherché : ${skill.searched.map(p => `\`${p}\``).join(', puis ')}) ; l'écrire dans le rapport, sans chercher le skill`

/** Le texte du gabarit sous sa ligne `---`. */
const templateBody = template => {
  const at = template.indexOf('\n---\n')
  if (at < 0) throw new ConsignesError('gabarit sans ligne « --- » avant son texte')
  return template.slice(at + 5).replace(/^\n+/, '')
}

const lf = text => text.replace(/\r\n?/g, '\n')

/** L'id et le titre d'un ticket, son invariant et son lecteur, lus dans son texte. */
export const readTicket = (raw, path) => {
  const lines = lf(raw).split('\n')
  const head = /^#\s*([^:\s]+):\s*(.+)$/.exec(lines[0] || '')
  const id = head ? head[1] : basename(path).replace(/\.md$/, '')
  const title = head ? head[2].trim() : (lines[0] || '').replace(/^#+\s*/, '').trim()
  let invariant = null
  const at = lines.findIndex(l => /^\**Invariants?\b[^:]*:/.test(l))
  if (at >= 0) {
    const inline = lines[at].slice(lines[at].indexOf(':') + 1).replace(/\*+/g, '').trim()
    const listed = []
    if (inline === '') for (const l of lines.slice(at + 1)) {
      if (!l.startsWith('- ')) break
      listed.push(l.slice(2).trim().replace(/[.;]$/, '').trim())
    }
    invariant = (inline || listed.join(' ; ')).replace(/\.$/, '').trim() || null
  }
  const reader = lines.map(l => /^\**Lecteur\s*:\**\s*(.+)$/.exec(l)).find(Boolean)
  return { id, title, path, invariant, reader: reader ? reader[1].trim().replace(/\.$/, '') : null }
}

/** Les critères d'un ticket, sans la note de test qui suit « — ». */
export const criteria = (raw, id) =>
  lf(raw).split('\n').filter(l => /^- \[[ x]\] /.test(l)).map(l => `${id} : ${l.slice(6).split(' — ')[0].trim()}`)

const MARK = String.fromCharCode(1)

const quoted = text => (text.includes('«') ? text : `« ${text} »`)

/**
 * Remplit les trous d'une ligne du gabarit : chaque trou nommé est remplacé par sa valeur (par
 * `split` et `join`, jamais `replace` : un `$&` ou un `$'` venu d'un ticket reste du texte) ; une parenthèse qui explique des
 * trous restants part ; un trou inconnu lève ConsignesError.
 */
const fill = (line, values) => {
  // Les trous connus deviennent des repères (un caractère de contrôle, absent du gabarit) avant le
  // contrôle des trous restants : une valeur qui contient elle-même `<…>` ne passe pas pour un trou.
  const holes = Object.keys(values)
  let out = line
  holes.forEach((hole, i) => { out = out.split(hole).join(`${MARK}${i}${MARK}`) })
  out = out.replace(/ \([^()]*<[^()]*\)/g, '')
  const left = /<[^<>]*>/.exec(out)
  if (left) throw new ConsignesError(`trou du gabarit inconnu du script : « ${left[0]} » dans « ${line.slice(0, 80)} »`)
  return out.split(MARK).map((piece, i) => (i % 2 === 1 ? values[holes[Number(piece)]] : piece)).join('')
}

/** La fin de la ligne « Où écrire » du gabarit, qui ne vaut que pour la revue d'un groupe : ses correctifs de `--fix`. */
const FIX_EXCEPTION = ", hors des correctifs qu'applique une revue `--fix` du groupe (consigne ci-dessous)"

/**
 * Le fichier de consignes, ligne à ligne depuis le gabarit : le texte de chaque ligne vient du
 * gabarit, ses trous remplis ; une ligne entre crochets part quand elle ne s'applique pas ; une ligne
 * que le script ne sait pas classer lève ConsignesError. `data.mode` choisit la revue : celle d'un
 * ticket (`data.ticket`, par défaut), ou celle d'un groupe (`'groupe'`) et sa revue de sécurité
 * (`'securite'`), avec `data.group` et `data.tickets` : les lignes « Revue du groupe » restent, celles
 * qui sont propres à un ticket partent, et la revue de sécurité ne garde des lignes « Revue du groupe »
 * que celle des invariants (les deux autres s'adressent à la revue de code du groupe). La ligne « Où
 * écrire » ne garde l'exception des correctifs d'une revue `--fix` que pour la revue d'un groupe.
 */
export const render = (template, data) => {
  const { ticket, range } = data
  const mode = data.mode || 'ticket'
  const tickets = mode === 'ticket' ? [ticket] : data.tickets
  const invariants = tickets.filter(t => t.invariant).map(t => `${t.id} : ${quoted(t.invariant)}`)
  const ids = andList(tickets.map(t => t.id))
  const paths = data.paths || []
  const out = []
  const keep = (line, values) => out.push(fill(line.replace(/^- \[(.*)\]$/, '- $1'), values))
  for (const line of templateBody(template).split('\n')) {
    const item = line.startsWith('- ') ? line.slice(2).replace(/^\[/, '') : null
    if (line === '' || line.startsWith('## ') || line.startsWith('> ')) out.push(line)
    else if (line.startsWith('# ')) {
      const prefix = line.slice(0, line.indexOf(': ') + 2)
      if (!line.includes(': ')) throw new ConsignesError(`titre du gabarit sans « : » : « ${line.slice(0, 80)} »`)
      if (mode === 'ticket') out.push(`${prefix}ticket ${ticket.id} « ${ticket.title} »`)
      else out.push(`${prefix}${mode === 'securite' ? 'revue de sécurité du ' : ''}groupe ${data.group} (ticket${tickets.length > 1 ? 's' : ''} ${ids})`)
    } else if (item === null) throw new ConsignesError(`ligne du gabarit inconnue du script : « ${line.slice(0, 80)} »`)
    else if (item.startsWith('Cible')) keep(line, { '<base>..<fin>': range })
    else if (item.startsWith('Avant le commit du ticket')) continue
    else if (item.startsWith("D'autres missions")) {
      if (paths.length) keep(line, { '<base>..<fin>': range, '<chemins de la mission>': paths.join(' ') })
    } else if (item.startsWith('Le ticket')) {
      if (mode === 'ticket') keep(line, { '<chemin du fichier de ticket>': ticket.path, '<sections>': 'celles que le ticket nomme' })
    } else if (item.startsWith("Revue d'un ticket")) {
      if (mode === 'ticket' && (data.done || []).length) keep(line, { '<id> : <critère> ; …': data.done.join(' ; ') })
    } else if (item.startsWith('Revue du groupe, sécurité')) {
      if (mode === 'groupe') keep(line, {})
    } else if (item.startsWith('Revue du groupe : les invariants')) {
      if (mode !== 'ticket' && invariants.length) keep(line, { '<id> : « <invariant> » ; …': invariants.join(' ; ') })
    } else if (item.startsWith('Revue du groupe')) {
      // Le mandat de la revue de code du groupe, que la revue de sécurité ne reçoit pas : elle suit sa méthode.
      // Les ids viennent des fichiers de tickets, dont les chemins suivent : la revue du groupe les relit.
      if (mode === 'groupe') keep(line, { '<ids>': `${ids} (${tickets.map(t => `\`${t.path}\``).join(', ')})` })
    } else if (item.startsWith('Les choix déjà déclarés')) {
      keep(line, {
        '`<chemin du fichier des choix>`': data.choix ? `\`${data.choix}\`` : 'aucun fichier des choix (option --choix)',
        '<liste>': (data.declared || []).length ? data.declared.join(' ; ') : 'aucun',
        // La base du « comme avant » : celle de la cible ; le chemin reste à choisir par le relecteur.
        '<base>': range.split('..')[0],
        '<fichier>': 'chemin/du/fichier',
      })
    } else if (item.startsWith('Les décisions')) {
      keep(line, { '`<fichier de décisions du projet>`': data.decisions ? `\`${data.decisions}\`` : 'aucun fichier de décisions trouvé à côté du ticket' })
    } else if (item.startsWith('Les règles de jugement')) {
      if (data.standards) keep(line, { '<racine du dossier de travail>': dirname(data.standards) })
    } else if (item.startsWith("Axe Standards d'un ticket")) {
      if (mode === 'ticket' && data.skill) keep(line, { '`<SKILL.md de mattpocock-skills:code-review>`': skillText(data.skill) })
    } else if (item.startsWith('Passe « bogues »')) {
      if (mode === 'ticket' && ticket.invariant) keep(line, { '« <invariant> »': quoted(ticket.invariant) })
    } else if (item.startsWith('Zones de sécurité')) {
      if (mode === 'ticket' && data.zones) keep(line, { '<zones>': data.zones })
    } else if (item.startsWith('Relecture du fond et de la forme')) {
      if (mode === 'ticket' && ticket.reader) keep(line, { "<la ligne « Lecteur » du ticket, ou celui que la session a nommé>": ticket.reader })
    } else if (item.startsWith('Réservé au porteur')) {
      keep(line, { '<une décision, un geste, un accès>': 'les choix de conception et les questions sensibles, les versions et les CHANGELOG' })
    } else if (item.startsWith('À ne pas faire')) {
      // Seule la revue d'un groupe peut écrire dans l'arbre, par les correctifs de `--fix` (consigne des relecteurs).
      const tree = mode === 'groupe' ? "écrire dans l'arbre de travail hors des correctifs d'une revue `--fix`" : "écrire dans l'arbre de travail"
      keep(line, { '<ce que ce relecteur ne doit pas faire, en plus de la consigne ci-dessous>': `${tree}, dans l'index ou dans \`/tmp\`, lancer une commande qui écrit dans le dépôt` })
    } else if (item.startsWith('Où écrire')) {
      if (!data.reviewDir) continue
      // Seule la revue d'un groupe applique des correctifs : ailleurs, la ligne perd cette exception, comme
      // « À ne pas faire ». Un gabarit qui ne la porte plus telle quelle fait échouer, au lieu de la laisser.
      if (mode !== 'groupe' && !line.includes(FIX_EXCEPTION)) throw new ConsignesError(`ligne « Où écrire » du gabarit sans la fin attendue : « ${FIX_EXCEPTION} »`)
      keep(line, { '`<dossier du relecteur>`': `\`${data.reviewDir}\``, ...(mode === 'groupe' ? {} : { [FIX_EXCEPTION]: '' }) })
    } else throw new ConsignesError(`ligne du gabarit inconnue du script : « ${line.slice(0, 80)} »`)
  }
  return out.join('\n')
}

const USAGE = 'consignes.mjs <fichier de ticket> <base>..<fin> <sortie> [options], ou consignes.mjs --groupe <id du groupe> <base>..<fin> <sortie> <fichier de ticket>… [options], ou consignes.mjs --securite <id du groupe> <base>..<lancement> <sortie> <fichier de ticket>… [options]'

/** Les arguments : les positionnels (trois pour un ticket ; la plage, la sortie puis les tickets pour un groupe), et les options. */
const parse = argv => {
  const positional = []
  const options = { '--chemins': [], '--faits': [], '--choix': null, '--declares': null, '--relecteur': null, '--groupe': null, '--securite': null, '--tmp': null, '--zones-securite': false }
  let current = null
  let tmpSeen = false
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      if (!(arg in OPTIONS)) throw new ConsignesError(`option inconnue : ${arg}`)
      // `--tmp` nomme le dossier où créer celui du relecteur : jamais deux, jamais sans valeur.
      if (current === '--tmp') throw new ConsignesError(`--tmp attend un dossier ; ${USAGE}`)
      // Une option sans valeur : elle ne prend pas l'argument qui la suit.
      if (OPTIONS[arg] === 'flag') {
        if (current !== null && OPTIONS[current] === 'one') throw new ConsignesError(`${current} attend une valeur ; ${USAGE}`)
        options[arg] = true
        current = null
        continue
      }
      if (arg === '--tmp') {
        if (tmpSeen) throw new ConsignesError('--tmp donné deux fois : un seul dossier')
        tmpSeen = true
      }
      current = arg
      continue
    }
    if (current === null) positional.push(arg)
    else if (OPTIONS[current] === 'many') options[current].push(arg)
    else {
      options[current] = arg
      current = null
    }
  }
  if (current !== null && OPTIONS[current] === 'one') throw new ConsignesError(`${current} attend une valeur ; ${USAGE}`)
  if (options['--groupe'] !== null && options['--securite'] !== null) throw new ConsignesError('--groupe et --securite écrivent deux fichiers : une commande par fichier')
  const group = options['--groupe'] ?? options['--securite']
  if (group === null ? positional.length !== 3 : positional.length < 3) throw new ConsignesError(USAGE)
  return { positional, options }
}

/** L'id d'un ticket que `--faits` accepte à la place d'un chemin : lettres et chiffres seulement. */
const TICKET_ID = /^[A-Za-z0-9]{1,12}$/

/** Un id de ticket que `--faits` accepte. */
export const isTicketId = value => typeof value === 'string' && TICKET_ID.test(value)

/** Le fichier d'un ticket fait : le chemin donné, ou, pour un id, le seul fichier `<id>-*.md` (ou `<id>.md`)
 * du dossier d'issues du ticket relu. */
const doneTicketPath = (cwd, ticketPath, ref) => {
  const full = resolve(cwd, ref)
  if (existsSync(full) && statSync(full).isFile()) return ref
  if (!isTicketId(ref)) throw new ConsignesError(`fichier de ticket fait introuvable : ${ref} (un chemin, ou l'id d'un ticket du dossier d'issues)`)
  const issues = dirname(resolve(cwd, ticketPath))
  const found = readdirSync(issues).filter(name => name === `${ref}.md` || (name.startsWith(`${ref}-`) && name.endsWith('.md')))
  if (found.length !== 1) {
    const where = relative(cwd, issues) || '.'
    throw new ConsignesError(`ticket fait « ${ref} » : ${found.length} fichier(s) ${ref}-*.md dans ${where}${found.length ? ` (${found.join(', ')})` : ''}`)
  }
  return join(issues, found[0])
}

const readFile = (cwd, path, what) => {
  const full = resolve(cwd, path)
  if (!existsSync(full) || !statSync(full).isFile()) throw new ConsignesError(`${what} introuvable : ${path}`)
  return readFileSync(full, 'utf8')
}

/**
 * Le chemin relatif à la racine du dépôt `top` (à barres obliques) d'un chemin absolu, comparés par leurs
 * chemins réels (liens résolus, casse du disque) ; un chemin qui n'existe plus (un fichier supprimé) se
 * résout par son plus proche dossier existant. `followLast` faux (`--chemins`, un chemin pour `git diff`) :
 * seuls ses dossiers se résolvent, son dernier élément reste tel quel, à la casse du disque (un lien du
 * dépôt reste le lien, même s'il mène hors de lui) ; vrai (`--faits`, un fichier lu) : le chemin entier, celui que la lecture suit.
 * Null hors de la racine, ou pour la racine elle-même.
 */
const underRoot = (top, value, followLast) => {
  const root = diskPathOf(top)
  if (root === null) return null
  const full = resolve(value)
  let existing = followLast ? full : dirname(full)
  const rest = followLast ? [] : [basename(full)]
  while (diskPathOf(existing) === null) {
    if (dirname(existing) === existing) return null
    rest.unshift(basename(existing))
    existing = dirname(existing)
  }
  // Le dernier élément gardé tel quel prend l'écriture du disque (sans suivre de lien) : une autre casse
  // donnerait à `git diff` un chemin qu'il ne trouve pas, sur un disque qui ignore la casse.
  if (!followLast && rest.length === 1) rest[0] = diskName(diskPathOf(existing), rest[0])
  const rel = relative(root, join(diskPathOf(existing), ...rest))
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null
  return rel.split(sep).join('/')
}

/**
 * Vrai si un dossier de `rel` (relatif à la racine `top`), entre la racine et lui, porte un `.git` : un dépôt
 * ou un worktree imbriqué, que `git diff` de la racine ne voit pas (une revue y relirait un diff vide).
 */
const insideNested = (top, rel) => {
  const parts = rel.split('/')
  for (let i = 1; i <= parts.length; i++) if (existsSync(join(top, ...parts.slice(0, i), '.git'))) return true
  return false
}

/**
 * Le nom `name` tel que le dossier `dir` l'écrit : le même s'il y est, sinon l'unique entrée qui ne s'en
 * distingue que par la casse, sinon `name` (absent, ou dossier illisible).
 */
const diskName = (dir, name) => {
  let names
  try {
    names = readdirSync(dir)
  } catch {
    return name
  }
  if (names.includes(name)) return name
  const same = names.filter(n => n.toLowerCase() === name.toLowerCase())
  return same.length === 1 ? same[0] : name
}

/** Le chemin réel d'un chemin, à la casse du disque, ou null s'il ne se lit pas. */
const diskPathOf = path => {
  try {
    return realpathSync.native(path)
  } catch {
    return null
  }
}

/** Les consignes propres au projet, jointes à chaque fichier de consignes : leur chemin fixe sous la racine du dépôt. */
const PROJECT_RULES = '.claude/flow-board/consignes-projet.md'
/** Leur taille au plus, en octets. */
const PROJECT_RULES_MAX = 20000

/**
 * Le texte des consignes du projet (`PROJECT_RULES` sous la racine `top`), fins de ligne ramenées à LF, ou
 * null quand le fichier n'existe pas. Un lien (le fichier, ou un dossier de son chemin sous la racine), un
 * dossier ou un autre fichier qu'un fichier ordinaire, un fichier illisible ou de plus de 20 000 octets lève
 * ConsignesError : jamais de fichier de consignes sans ce texte ni avec un texte coupé. Lu par un descripteur
 * ouvert sans suivre de lien, sa taille relue sur lui.
 */
const projectRules = top => {
  const fail = why => new ConsignesError(`consignes du projet (${PROJECT_RULES}) : ${why} ; aucun fichier de consignes n'est écrit`)
  const parts = PROJECT_RULES.split('/')
  for (let i = 1; i <= parts.length; i++) {
    let info
    try {
      info = lstatSync(join(top, ...parts.slice(0, i)), { throwIfNoEntry: false })
    } catch (err) {
      if (err.code === 'ENOTDIR') return null
      throw fail(`illisible (${err.code || err.message})`)
    }
    if (info === undefined) return null
    if (info.isSymbolicLink()) throw fail(`lien symbolique (${parts.slice(0, i).join('/')}) : un fichier ordinaire sous la racine du dépôt est attendu`)
    if (i < parts.length && !info.isDirectory()) return null
    if (i === parts.length && !info.isFile()) throw fail("n'est pas un fichier ordinaire")
  }
  let fd
  try {
    fd = openSync(join(top, ...parts), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  } catch (err) {
    throw fail(`illisible (${err.code || err.message})`)
  }
  try {
    const size = fstatSync(fd).size
    if (!fstatSync(fd).isFile()) throw fail("n'est pas un fichier ordinaire")
    if (size > PROJECT_RULES_MAX) throw fail(`${size} octets, plus de 20 000 octets : le raccourcir`)
    // Relu jusqu'à un octet de plus que la borne : un fichier qui grandit pendant la lecture n'est pas coupé en silence.
    const bytes = Buffer.alloc(PROJECT_RULES_MAX + 1)
    let read = 0
    for (let n; read < bytes.length && (n = readSync(fd, bytes, read, bytes.length - read, read)) > 0;) read += n
    if (read > PROJECT_RULES_MAX) throw fail('plus de 20 000 octets : le raccourcir')
    return lf(bytes.subarray(0, read).toString('utf8'))
  } catch (err) {
    throw err instanceof ConsignesError ? err : fail(`illisible (${err.code || err.message})`)
  } finally {
    closeSync(fd)
  }
}

/**
 * La racine du clone principal quand `cwd` est dans un worktree lié : le parent du dossier git commun
 * (`--git-common-dir`, résolu contre `cwd`), seulement s'il se nomme `.git` et que ce parent n'est pas la
 * racine `top` elle-même ; sinon null (le clone principal, git absent, une forme inattendue).
 */
const mainRoot = (cwd, top) => {
  const common = gitOut(cwd, ['rev-parse', '--git-common-dir'])
  if (common === null || common === '') return null
  const dir = resolve(cwd, common)
  if (basename(dir) !== '.git') return null
  const main = diskPathOf(dirname(dir))
  if (main === null || main === diskPathOf(top)) return null
  // Le dossier git du worktree doit être l'un de ceux du dossier commun (`<commun>/worktrees/<nom>`) : un
  // fichier `.git` qui mènerait ailleurs ne fait lire aucune consigne d'un autre dossier.
  const own = diskPathOf(gitOut(cwd, ['rev-parse', '--absolute-git-dir']) || '')
  const worktrees = diskPathOf(join(dir, 'worktrees'))
  return own !== null && worktrees !== null && dirname(own) === worktrees ? main : null
}

/**
 * La section « Consignes du projet » ajoutée après le texte du gabarit : le texte du projet en entier, dans un
 * bloc de code clos par une suite d'accents graves plus longue que toute suite du texte, pour qu'aucune de ses
 * lignes (un titre, une citation) ne passe pour une consigne du gabarit.
 */
const projectSection = text => {
  const body = text.replace(/\n+$/, '')
  let longest = 2
  for (const run of body.match(/`+/g) || []) if (run.length > longest) longest = run.length
  const fence = '`'.repeat(longest + 1)
  return `\n\n## Consignes du projet\n\nTexte de \`${PROJECT_RULES}\`, joint en entier : des consignes propres au projet, qui s'ajoutent à celles du gabarit sans en remplacer aucune.\n\n${fence}\n${body}\n${fence}\n`
}

/** Le texte d'une commande git dans `cwd`, ou null en échec. */
const gitOut = (cwd, args) => {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

/** Le fichier de décisions du ticket, pris dans le clone principal quand il y existe. */
const decisionsFile = (cwd, ticketPath, top) => {
  const near = dirname(resolve(cwd, ticketPath))
  const found = [near, dirname(near), top].map(d => join(d, 'DECISIONS.md')).find(p => existsSync(p))
  if (!found) return null
  const common = gitOut(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  const main = common ? dirname(common) : null
  const rel = relative(top, found)
  if (main && main !== top && !rel.startsWith('..') && existsSync(join(main, rel))) return join(main, rel)
  return found
}

/**
 * Écrit le fichier de consignes ; rend son chemin. Avec `--groupe <id>` ou `--securite <id>`, celui de
 * la revue du groupe ou de sa revue de sécurité : la plage, la sortie, puis les fichiers de ses tickets ;
 * le dossier du relecteur est alors `groupe-<id>` ou `securite-<id>`, créé sans option `--relecteur`.
 */
export const writeConsignes = (argv, cwd = process.cwd()) => {
  const { positional, options } = parse(argv)
  const group = options['--groupe'] ?? options['--securite']
  const mode = group === null ? 'ticket' : options['--groupe'] !== null ? 'groupe' : 'securite'
  const [range, output, ...ticketPaths] = mode === 'ticket' ? [positional[1], positional[2], positional[0]] : positional
  if (!isSafeRange(range)) throw new ConsignesError(`cible hors forme : ${JSON.stringify(range)} (une plage <base>..<fin> de révisions simples, jamais un hash seul)`)
  if (mode !== 'ticket') {
    if (!isGroupId(group)) throw new ConsignesError(`id de groupe hors forme : ${JSON.stringify(group)} (lettres et chiffres ASCII, 12 au plus)`)
    // La revue de sécurité se fige au commit de son lancement : les correctifs de la revue du groupe se commitent pendant qu'elle tourne.
    if (mode === 'securite' && !COMMIT_HASH.test(range.split('..')[1])) throw new ConsignesError(`cible de la revue de sécurité : ${JSON.stringify(range)} ; sa fin est le hash de HEAD à son lancement, écrit en clair (7 à 64 chiffres hexadécimaux), jamais HEAD ni une branche`)
    for (const option of ['--faits', '--relecteur']) {
      if (options[option] !== null && options[option].length !== 0) throw new ConsignesError(`${option} ne vaut que pour la revue d'un ticket : la revue d'un groupe relit tous ses tickets, et son dossier du relecteur vient de l'id du groupe`)
    }
    if (options['--zones-securite']) throw new ConsignesError("--zones-securite ne vaut que pour la revue d'un ticket : ses zones vont dans les consignes de sa passe « bogues »")
  }
  const top = gitOut(cwd, ['rev-parse', '--show-toplevel']) || cwd
  // Un chemin absolu n'est accepté que sous la racine du dépôt : --chemins le reçoit relatif (il entre dans
  // `git diff -- <chemins>`), --faits le garde tel quel (le même fichier est lu) ; une autre valeur à espaces
  // est refusée, citée entière, sans réparation proposée (un découpage sur ses espaces était faux).
  for (const option of ['--chemins', '--faits']) {
    options[option] = options[option].map(value => {
      if (!isAbsolute(value)) {
        if (/\s/.test(value.trim())) throw new ConsignesError(`${option} : « ${value} » : un chemin relatif à la racine du dépôt, ou un id, par argument`)
        return value
      }
      const rel = underRoot(top, value, option === '--faits')
      if (rel === null || (option === '--chemins' && (!isSafePath(rel) || insideNested(top, rel)))) throw new ConsignesError(`${option} : « ${value} » : un chemin absolu hors de la racine du dépôt, ou dont la partie sous elle est hors forme (lettres, chiffres, _ . / -) ; un chemin relatif à la racine du dépôt, ou un id, par argument`)
      return option === '--chemins' ? rel : value
    })
  }
  const bad = options['--chemins'].find(p => !isSafePath(p))
  if (bad !== undefined) throw new ConsignesError(`chemin hors forme : ${JSON.stringify(bad)} (lettres, chiffres, _ . / -, sans « .. » ni « - » en tête)`)
  const tmp = options['--tmp'] ?? undefined
  if (tmp !== undefined) {
    if (mode === 'ticket' && options['--relecteur'] === null) throw new ConsignesError("--tmp ne sert qu'avec --relecteur (ou --groupe, --securite) : il nomme où créer le dossier du relecteur")
    // Vérifié avant toute lecture et toute écriture, même quand CLAUDE_JOB_DIR passe avant lui.
    try {
      givenTmp(tmp, cwd)
    } catch (err) {
      throw err instanceof SnapshotError ? new ConsignesError(err.message) : err
    }
  }
  const tickets = ticketPaths.map(path => readTicket(readFile(cwd, path, 'fichier de ticket'), path))
  // Le fichier de décisions se cherche à côté du premier ticket : ceux d'un groupe sont du même chantier.
  const decisions = decisionsFile(cwd, ticketPaths[0], top)
  const standards = existsSync(join(top, 'CODING_STANDARDS.md')) ? join(top, 'CODING_STANDARDS.md') : null
  const done = options['--faits'].flatMap(ref => {
    const p = doneTicketPath(cwd, ticketPaths[0], ref)
    const text = readFile(cwd, p, 'fichier de ticket fait')
    return criteria(text, readTicket(text, p).id)
  })
  const declared = options['--declares'] ? lf(readFile(cwd, options['--declares'], 'fichier des choix de la session')).split('\n').map(l => l.trim()).filter(Boolean) : []
  // Vérifié avant de créer le dossier : un gabarit ou une option fausse n'en laisse aucun.
  const template = readFileSync(TEMPLATE, 'utf8')
  // Le SKILL.md de code-review, pour l'axe Standards du relecteur d'un ticket : résolu à chaque écriture, jamais gardé.
  const skill = mode === 'ticket' ? codeReviewSkill(PLUGIN_DIR, seenPluginDir()) : null
  // Les zones de la méthode de sécurité de ce plugin, lues avant toute écriture : une section 1 introuvable ne laisse rien.
  const zones = options['--zones-securite'] ? securityZones(readFile(cwd, SECURITY_METHOD, 'méthode de la revue de sécurité (revue-securite.md)')) : null
  const data = { mode, group, ticket: tickets[0], tickets, range, paths: options['--chemins'], choix: options['--choix'], declared, done, decisions, standards, skill, zones }
  render(template, data)
  // Lues avant de créer le dossier du relecteur et d'écrire : un refus ne laisse rien. Le clone principal
  // d'abord, comme le fichier de décisions (la branche relue ne fournit pas elle-même le texte joint aux
  // consignes de son relecteur, et un projet qui ignore `.claude/` ne l'a jamais dans un worktree), puis la
  // racine du worktree ; sans clone principal distinct, la seule racine du dépôt.
  const main = mainRoot(cwd, top)
  const rules = (main === null ? null : projectRules(main)) ?? projectRules(top)
  const reviewer = mode === 'ticket' ? options['--relecteur'] : `${mode}-${group}`
  let dir = null
  if (reviewer !== null) {
    try {
      dir = reviewDir(reviewer, cwd, process.env, tmp)
    } catch (err) {
      throw err instanceof SnapshotError ? new ConsignesError(err.message) : err
    }
  }
  const text = render(template, { ...data, reviewDir: dir }) + (rules === null ? '' : projectSection(rules))
  const target = resolve(cwd, output)
  writeFileSync(target, text)
  return target
}

/**
 * L'usage que `--help` imprime : les lignes de commande de l'en-tête de ce fichier, recopiées telles quelles (un
 * test de `consignes-generees.test.mjs` vérifie que chaque ligne y est).
 */
const HELP = [
  '  node <dossier de flow-board>/scripts/consignes.mjs <fichier de ticket> <base>..<fin> <sortie>',
  '       [--chemins <chemin>…] [--choix <fichier des choix>] [--faits <fichier ou id de ticket>…] [--declares <fichier>]',
  '       [--relecteur <id du ticket> [--tmp <dossier>]] [--zones-securite]',
  '  node <dossier de flow-board>/scripts/consignes.mjs --groupe <id du groupe> <base>..<fin> <sortie> <fichier de ticket>…',
  '       [--chemins <chemin>…] [--choix <fichier des choix>] [--declares <fichier>] [--tmp <dossier>]',
  '  node <dossier de flow-board>/scripts/consignes.mjs --securite <id du groupe> <base>..<lancement> <sortie> <fichier de ticket>…',
  '       [--chemins <chemin>…] [--choix <fichier des choix>] [--declares <fichier>] [--tmp <dossier>]',
].join('\n')

const main = argv => {
  // `--help`, où qu'il soit : l'usage, sans rien écrire ; une autre option inconnue échoue (`parse`).
  if (argv.includes('--help')) {
    console.log(HELP)
    return 0
  }
  try {
    const target = writeConsignes(argv)
    console.log(`Consignes écrites : ${target}`)
    return 0
  } catch (err) {
    console.error(`ÉCHEC : ${err instanceof ConsignesError ? err.message : String(err.message || err)}`)
    return 1
  }
}

/** Lancé lui-même (pas importé par un test) : chemins comparés résolus, car Node résout un lien symbolique pour le module, pas pour argv. */
const isMain = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()
if (isMain) process.exitCode = main(process.argv.slice(2))
