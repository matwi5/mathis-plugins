// Petits outils du modèle de flow-board : copie, textes, dates, journal, comptes, lectures simples du
// tableau de bord, et la règle qui coupe les choix « décidé sans toi » avec leur origine. Module
// feuille : il n'importe ni le modèle, ni le relais, ni le lien, que ces modules importent (un test le
// vérifie).

import type { Board, DecisionOrigin, FlowPhase, FlowStep, LogEntry, Run, SecurityCheck, Ticket, TicketGroup, TicketStatus, Tone } from '../types'
import { asciiJson, isGroupId, neutralRelayed } from './closing.ts'
import { isTime } from './timeline.ts'

/** Déclarée dans `timeline.ts`, qui n'importe rien : `noted-number.ts` s'en sert sans atteindre ce module, qui importe `closing.ts`. */
export { isTime }

/** Longueur gardée d'un texte affiché en entier (élément, ticket, raison, choix, entrée du journal). */
export const TEXT_MAX = 300

export const LIMITS = {
  runs: 15,
  log: 80,
  /** Entrées « Mode auto éteint » gardées à part des `log` entrées ordinaires (`capLog`). */
  autoOffLog: 10,
  artifacts: 40,
  tests: 40,
  tickets: 150,
  items: 60,
  touched: 300,
  detours: 6,
  tombstones: 50,
  groups: 12,
  groupFiles: 12,
  groupResources: 6,
  ticketFiles: 12,
  /** Autres lots parallèles proposés, en plus du lot principal. */
  otherBatches: 3,
  found: 40,
  /** Missions archivées gardées par projet, au-delà des 15 missions vivantes. */
  archived: 100,
  decided: 30,
  /** Les choix gardés d'une mission qui a été en auto, une fois son rapport validé. */
  autoDecided: 200,
} as const

/** Ce que l'interface doit jouer après une transition. */
export type Effects = {
  toasts: string[]
  openPane: boolean
  /** Note à ajouter au texte du skill pour Claude : celle d'une phase, d'un détour, ou rien. */
  note: 'none' | 'phase' | 'detour'
  /**
   * Le skill chargé comme sous-skill (`uses`) de la phase ou du détour en cours : le skill qui le porte
   * (`owner`) et l'étape qu'il fait avancer (`step`, null quand `uses` ne le rattache à aucune étape).
   */
  usedBy?: { owner: string; step: string | null }
  /**
   * Le titre que cette discussion doit prendre : le mod le garde pour elle seule, hors du board
   * partagé, et le renvoie au moteur au prochain message ou à la reprise.
   */
  discussionTitle?: string
  /** Le numéro court déjà noté de la mission, à mettre devant `discussionTitle` (« M51 <titre> ») ; absent sans lui. */
  discussionNumber?: number
}

export type Outcome = { board: Board; fx: Effects } | null

export const noFx = (): Effects => ({ toasts: [], openPane: false, note: 'none' })

export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export const clip = (text: string, max: number): string =>
  max <= 0 ? '' : text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`

export const str = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''

export const activeRun = (board: Board | null | undefined): Run | null =>
  board?.activeId ? (board.runs.find(r => r.id === board.activeId && r.status === 'active') ?? null) : null

export const currentPhase = (run: Run): FlowPhase => run.phases[Math.min(run.cursor, run.phases.length - 1)]!

/**
 * Le skill `skill` est la phase en cours de la mission (pas un détour greffé sur une autre) et la phase
 * suivante enregistrée de la mission est l'Implémentation : une Chasse au bug neuve, dont le correctif
 * s'écrit en ticket (`beforeImplHint` des étapes) ; une chasse au bug enregistrée avant garde ses phases.
 */
export const isBeforeImplPhase = (run: Run, skill: string): boolean => {
  const at = Math.min(run.cursor, run.phases.length - 1)
  return run.phases[at]?.skill === skill && run.phases[at + 1]?.skill === 'implement'
}

export const isAllDone = (run: Run, ids: readonly string[]): boolean =>
  ids.length > 0 && ids.every(id => run.tickets.find(t => sameTicket(t.id, id))?.status === 'done')

/**
 * La date de revue d'un groupe ou d'un lot, relue par une seule règle : une date que `isTime` accepte,
 * sinon rien (null, texte, négative, hors de ce que Date sait écrire : jamais « relu »).
 */
export const reviewTimeOf = (x: { reviewedAt?: unknown }): number | undefined => (isTime(x.reviewedAt) ? x.reviewedAt : undefined)

/** Un groupe relu par /code-review : sa date de revue, relue hors forme, ne compte pas. */
export const hasGroupReview = (g: TicketGroup): boolean => reviewTimeOf(g) !== undefined

/**
 * La sécurité d'un groupe (ou du lot) est tranchée : relue avec chacune de ses failles gardées
 * corrigée ou laissée par la personne, ou, sans comptes rendus, jugée inutile (`/security-review`
 * pose `ranAt` sur les groupes finis, même ceux qu'il ne visait pas, `markSecured`). Un avis absent, une revue
 * conseillée pas lancée, ou lancée sans comptes rendus, ne l'est pas.
 */
export const isSecuritySettled = (check: SecurityCheck | undefined): boolean => {
  if (!check || typeof check !== 'object' || hasUnreadableCounts(check)) return false
  if (check.findings !== undefined) return check.findings <= (check.fixed ?? 0) + (check.dismissed ?? 0)
  return check.isAdvised === false
}

/** Un avis « conseillée » dont la revue n'a pas tourné : ni lancement, ni comptes, ni comptes illisibles. */
export const isAdvisedUnrun = (check: SecurityCheck | undefined): check is SecurityCheck =>
  !!check && typeof check === 'object' && check.isAdvised === true && check.ranAt === undefined && check.findings === undefined && !hasUnreadableCounts(check)

/**
 * La sécurité tranchée, le réglage du projet compris : tranchée comme avant, ou conseillée sans revue faite
 * quand la revue est désactivée (`review` lu « off » à l'instant, ou `isClosedOff` : un groupe clos avec sa
 * marque). Seul « off » désactive : `on` et `unread` (une lecture ratée) gardent la revue due.
 */
export const isSecuritySettledFor = (check: SecurityCheck | undefined, review: 'on' | 'off' | 'unread' = 'on', isClosedOff = false): boolean =>
  isSecuritySettled(check) || ((review === 'off' || isClosedOff) && isAdvisedUnrun(check))

/** Le plus grand compte de sécurité plausible, à l'envoi comme à la relecture (relais compris). */
export const SECURITY_COUNT_MAX = 10_000

/** Un compte de sécurité en forme : un entier de 0 à 10 000, sans arrondi (-0,4 n'est pas 0). */
export const isSecurityCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= SECURITY_COUNT_MAX

/**
 * Un compte de bogues en forme (`review.bugs`, la passe « bogues ») : la règle d'un compte de sécurité,
 * la même à l'envoi (discussion de la mission, relais) et à la lecture du relais. Hors forme, il est ignoré,
 * jamais lu 0 : 0 dirait une passe faite sans bogue.
 */
export const isBugCount = isSecurityCount

/** La borne d'un compte de bogues, écrite pour la réponse : « 10 000 ». */
export const BUGS_MAX = String(SECURITY_COUNT_MAX).replace(/\B(?=(\d{3})+$)/g, ' ')

/** Pourquoi un compte de bogues est ignoré, dans la réponse de l'outil. */
export const BUGS_REFUSED = `not a whole number from 0 to ${BUGS_MAX}`

/** Les bogues d'une ligne de journal de revue, ou rien sans passe « bogues » : « · 2 bogues (passe « bogues ») ». */
export const bugsText = (bugs: number | undefined): string => (bugs === undefined ? '' : ` · ${bugs} bogue${bugs > 1 ? 's' : ''} (passe « bogues »)`)

/**
 * Un compte de stats augmenté de `n` : il ne baisse jamais (un compte gardé fini et positif garde sa valeur,
 * même au-delà de la borne d'un envoi) ; illisible, il repart de `n`.
 */
export const addedCount = (was: unknown, n: number): number => (typeof was === 'number' && Number.isFinite(was) && was >= 0 ? was + n : n)

/** Les constats de forme d'une ligne de journal de revue, ou rien sans relecture : « · 2 constats de forme (relecture du fond et de la forme) ». */
export const formText = (form: number | undefined): string => (form === undefined ? '' : ` · ${form} constat${form > 1 ? 's' : ''} de forme (relecture du fond et de la forme)`)

/**
 * Les comptes présents mais hors forme d'un avis de sécurité : envoyé (refusé), relu du tableau de
 * bord ou venu du relais (un fichier partagé ; jamais tranché, `closeMissing` le dit).
 */
export const unreadableCounts = (check: { findings?: unknown; fixed?: unknown; dismissed?: unknown }): string[] =>
  (['findings', 'fixed', 'dismissed'] as const).filter(k => check[k] !== undefined && !isSecurityCount(check[k]))

/** Un avis de sécurité dont un compte est hors forme : dans le doute, il n'est pas tranché. */
export const hasUnreadableCounts = (check: SecurityCheck): boolean => unreadableCounts(check).length > 0

export const countTickets = (tickets: readonly Ticket[]) => ({
  total: tickets.length,
  done: tickets.filter(t => t.status === 'done').length,
  doing: tickets.filter(t => t.status === 'doing').length,
  blocked: tickets.filter(t => t.status === 'blocked').length,
  todo: tickets.filter(t => t.status === 'todo').length,
})

export const log = (run: Run, now: number, glyph: string, text: string, tone: Tone = 'info') => {
  run.log = capLog([{ at: now, glyph, text: clip(text, TEXT_MAX), tone }, ...(Array.isArray(run.log) ? run.log : [])])
}

/** Le début du texte de l'entrée du journal qui dit l'arrêt de l'auto, sa raison à la suite (`logAutoOff`). */
const AUTO_OFF_HEAD = 'Mode auto éteint : '
const AUTO_OFF_GLYPH = '⚡'

/** Une entrée « Mode auto éteint : <raison> » lisible du journal ; une entrée abîmée ou hors forme compte comme ordinaire. */
export const isAutoOffEntry = (entry: unknown): entry is LogEntry => {
  const e = entry as Partial<LogEntry> | null | undefined
  return typeof e === 'object' && e !== null && isTime(e.at) && e.glyph === AUTO_OFF_GLYPH && typeof e.text === 'string' && e.text.startsWith(AUTO_OFF_HEAD)
}

/**
 * La borne du journal d'une mission, du plus récent au plus ancien : les 80 premières entrées ordinaires et, à part, les
 * 10 premières « Mode auto éteint », pour qu'une pause se diagnostique encore 80 entrées plus tard. Aucune entrée n'est
 * réécrite ni déplacée.
 */
export const capLog = (entries: readonly LogEntry[]): LogEntry[] => {
  let ordinary = 0
  let offs = 0
  return entries.filter(e => (isAutoOffEntry(e) ? offs++ < LIMITS.autoOffLog : ordinary++ < LIMITS.log))
}

/** Le texte de l'entrée d'un arrêt de l'auto : sa raison, et sa cause entre parenthèses, coupée pour que l'entrée tienne dans `TEXT_MAX`. */
export const autoOffText = (reason: string, cause = ''): string => {
  const head = `${AUTO_OFF_HEAD}${reason}`
  return cause === '' ? head : `${head} (${clip(cause, TEXT_MAX - head.length - 3)})`
}

/** Écrit au journal l'arrêt de l'auto : une ligne « ⚡ Mode auto éteint : <raison> (<cause>) ». */
export const logAutoOff = (run: Run, now: number, reason: string, cause = ''): void => log(run, now, AUTO_OFF_GLYPH, autoOffText(reason, cause), 'info')

const sameEntry = (a: LogEntry, b: unknown): boolean => {
  const e = b as Partial<LogEntry> | null | undefined
  return e?.at === a.at && e.glyph === a.glyph && e.text === a.text
}

/**
 * Le journal d'une copie, avec les entrées « Mode auto éteint » de `more` qu'elle n'a pas, chacune telle quelle, à sa
 * place par sa date ; puis la borne (`capLog`). Le même tableau quand rien ne change.
 */
export const withAutoOffs = (kept: LogEntry[], more: readonly unknown[]): LogEntry[] => {
  const entries = [...kept]
  // De la plus ancienne à la plus récente : à date égale, l'ordre de l'autre copie reste.
  for (const e of more.filter(isAutoOffEntry).reverse()) {
    if (entries.some(k => sameEntry(e, k))) continue
    const at = entries.findIndex(k => isTime(k?.at) && k.at <= e.at)
    entries.splice(at < 0 ? entries.length : at, 0, e)
  }
  const capped = capLog(entries)
  return capped.length === kept.length && capped.every((e, i) => e === kept[i]) ? kept : capped
}

/** Une entrée « Mode auto allumé » ou « Mode auto repris : … » lisible du journal (`switchOnAuto` de model.ts). */
export const isAutoOnEntry = (entry: unknown): entry is LogEntry => {
  const e = entry as Partial<LogEntry> | null | undefined
  return typeof e === 'object' && e !== null && isTime(e.at) && e.glyph === AUTO_OFF_GLYPH && typeof e.text === 'string' && /^Mode auto (?:allumé|repris)/.test(e.text)
}

/** Les entrées lisibles du journal d'une mission (une date, un texte) : une entrée abîmée ou un journal qui n'est pas une liste ne fait lever aucun lecteur. */
export const soundLog = (run: Run): LogEntry[] =>
  Array.isArray(run.log) ? run.log.filter((e: unknown) => typeof e === 'object' && e !== null && isTime((e as LogEntry).at) && typeof (e as LogEntry).text === 'string') : []

/**
 * Les dates des entrées lisibles du journal qui disent une activité de cette copie : sans les « Mode auto éteint », que la
 * fusion peut reprendre d'une autre copie, où une lecture ratée les écrit sans que la mission y ait travaillé.
 */
export const workedAt = (run: Run): number[] => soundLog(run).filter((e): boolean => !isAutoOffEntry(e)).map(e => e.at)

/**
 * Aucun allumage de l'auto entre `from` (exclu) et `to`, prouvé par ces journaux : aucun n'en porte un, et l'un des
 * `witnesses` (les journaux des copies à jour : une copie en retard n'a jamais reçu l'allumage écrit ailleurs) garde encore
 * ses entrées ordinaires d'alors (moins de 80 entrées en tout : une version d'avant coupait à 80, arrêts de l'auto compris ;
 * ou une entrée d'avant `from`). Faux dans le doute.
 */
export const isUnlitBetween = (logs: readonly LogEntry[][], witnesses: readonly LogEntry[][], from: number, to: number): boolean =>
  !logs.some(log => log.some(e => isAutoOnEntry(e) && e.at > from && e.at <= to)) &&
  witnesses.some(log => log.length < LIMITS.log || log.some((e): boolean => isTime(e?.at) && e.at <= from && !isAutoOffEntry(e)))

/**
 * Ouvre l'étape `id` ; une étape active d'après redevient à faire. Avant elle, l'étape qui était
 * en cours passe faite. Les étapes jamais atteintes passent faites quand Claude a signalé l'étape
 * lui-même (`isReported`), sautées quand le saut est déduit d'un signal (commit, tests, sous-skill).
 */
export const setStep = (target: { steps: FlowStep[] }, id: string, now: number, isReported = false): boolean => {
  const at = target.steps.findIndex(s => s.id === id)
  if (at < 0) return false
  target.steps = target.steps.map((s, i): FlowStep => {
    if (i < at) {
      if (s.status === 'done' || s.status === 'skipped') return s
      return s.status === 'active' || isReported ? { id: s.id, status: 'done', at: s.at } : { id: s.id, status: 'skipped' }
    }
    if (i === at) return { id: s.id, status: 'active', at: s.status === 'active' ? s.at : now }
    return s.status === 'active' ? { id: s.id, status: 'pending' } : s
  })
  return true
}

export const TICKET_STATUSES: readonly TicketStatus[] = ['todo', 'doing', 'done', 'blocked']

export const asList = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter((one): one is Record<string, unknown> => typeof one === 'object' && one !== null)
    : []

export type StatusChange = { id: string; status: TicketStatus; why?: string }

export const parseChanges = (value: unknown): StatusChange[] =>
  asList(value)
    .map(c => ({ id: str(c.id), status: str(c.status) as TicketStatus, why: clip(str(c.why), TEXT_MAX) || undefined }))
    .filter(c => c.id !== '' && TICKET_STATUSES.includes(c.status))

/** `#12`, `12` et `012` désignent le même ticket. */
export const sameTicket = (a: string, b: string): boolean => {
  if (a === b) return true
  const na = a.replace(/^#/, '').replace(/^0+(?=\d)/, '')
  const nb = b.replace(/^#/, '').replace(/^0+(?=\d)/, '')
  return na !== '' && na === nb
}

/**
 * Un ticket « Jugement : oui » : seul un drapeau `judgment` à `true`, envoyé par la discussion qui tient la
 * mission, le dit ; absent, `false` ou hors forme (une valeur gardée qui n'est pas un booléen), le ticket reste
 * à l'effort calculé (invariant de la ligne « Jugement », décision de Mathis du 13/11/2026).
 */
export const isJudgmentTicket = (ticket: Pick<Ticket, 'judgment'> | undefined): boolean => ticket?.judgment === true

/**
 * Un ticket « Design : oui » : seul un drapeau `design` à `true`, envoyé par la discussion qui tient la mission, le
 * dit ; absent, `false` ou hors forme, le ticket n'a pas le plancher du design, et garde ceux d'un ticket sensible et
 * d'un ticket de jugement.
 */
export const isDesignTicket = (ticket: Pick<Ticket, 'design'> | undefined): boolean => ticket?.design === true

/**
 * Date UTC à la minute : `2026-10-06 10:40`. Une date relue (relais, tableau de bord) peut être
 * abîmée : une date que `isTime` refuse (négative comprise) se dit « date inconnue » plutôt qu'une
 * exception ou une date d'avant 1970.
 */
export const isoMinute = (ms: number): string => (isTime(ms) ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : 'date inconnue')

/**
 * Première ligne « Statut : » d'une tâche Asana -> statut du ticket ; un blocage garde le texte
 * de la ligne comme raison (« à confirmer (porteur) »).
 */
export const statusLine = (notes: unknown): { status: TicketStatus; why?: string } | undefined => {
  if (typeof notes !== 'string') return undefined
  const first = notes.trimStart().split('\n')[0]!.trim()
  if (!first.toLowerCase().startsWith('statut :')) return undefined
  const raw = first.slice('statut :'.length).trim()
  const value = raw.toLowerCase()
  if (value.startsWith('en cours')) return { status: 'doing' }
  if (value.startsWith('à faire')) return { status: 'todo' }
  if (value.startsWith('en attente') || value.startsWith('à trancher') || value.startsWith('à confirmer')) {
    return { status: 'blocked', why: clip(raw, TEXT_MAX) }
  }
  return undefined
}

/** Statut d'une tâche Asana mise à jour : cochée ou décochée, sinon sa ligne « Statut : ». */
export const asanaChange = (t: Record<string, unknown>): StatusChange | null => {
  const id = typeof t.task === 'string' ? t.task : ''
  if (id === '') return null
  if (t.completed === true) return { id, status: 'done' }
  if (t.completed === false) return { id, status: 'todo' }
  const line = statusLine(t.notes)
  return line ? { id, ...line } : null
}

/** Le groupe enregistré qu'un id renvoyé désigne : le même id, sinon le seul qui ne diffère que de casse. */
export const recordedGroup = (run: Run, id: string): TicketGroup | undefined => {
  const groups = run.groups ?? []
  const exact = groups.find(g => g.id === id)
  if (exact) return exact
  // Relu d'un fichier partagé, un id enregistré qui n'est pas une chaîne n'est l'id de personne.
  const near = groups.filter(g => typeof g.id === 'string' && g.id.toLowerCase() === id.toLowerCase())
  return near.length === 1 ? near[0] : undefined
}

/**
 * Le groupe qu'un id envoyé à l'outil désigne : d'abord l'id enregistré égal à la valeur brute, sans
 * rognage ni casse (« A » avec un blanc, quand il est enregistré, ne s'inscrit jamais sur « A ») ; sinon
 * comme `recordedGroup` (un id envoyé avec un blanc qu'aucun groupe ne porte se lit rogné).
 * Une valeur qui n'est ni une chaîne ni un nombre ne désigne aucun groupe.
 */
export const sentGroupOf = (run: Run, raw: unknown): TicketGroup | undefined => {
  if (typeof raw === 'string') {
    const exact = (run.groups ?? []).find(g => g.id === raw)
    if (exact) return exact
  }
  const id = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? str(raw) : ''
  return id !== '' ? recordedGroup(run, id) : undefined
}

/** Un nom de groupe dans une réponse de l'outil, neutralisé ; relu autrement qu'en chaîne, échappé en JSON (rien ne tombe). */
export const shownGroupName = (name: unknown): string => (typeof name === 'string' ? neutralRelayed(name) : asciiJson(name))

/** Un id de groupe dans une réponse de l'outil : tel quel en forme, sinon échappé en JSON (exact, distinct, sans rien glisser). */
export const shownGroupId = (id: unknown): string => (isGroupId(id) ? id : asciiJson(id))

/** Les choix gardés d'une mission qui a été en auto, une fois son rapport validé ; le seuil de la pause de l'auto. */
export const AUTO_CHOICES_MAX = LIMITS.autoDecided

/** Les origines d'un choix, telles que le rapport et le fichier des choix les disent. */
export const ORIGIN_LABELS: Record<DecisionOrigin, string> = {
  recommendation: 'reco prise',
  'skipped-validation': 'validation sautée',
  'linked-session': 'choix de worker',
}

/** L'origine relue d'un choix : une des trois, sinon aucune. */
export const originOf = (value: unknown): DecisionOrigin | undefined =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(ORIGIN_LABELS, value) ? (value as DecisionOrigin) : undefined

/** La mission a été en auto : son état auto est là, même éteint, et même abîmé (dans le doute, rien n'est coupé). */
export const hasBeenAuto = (run: Run): boolean => run.auto !== undefined

/**
 * Le compte rendu de la mission est validé par la personne (« ✓ Valider le rapport ») : sa marque, que
 * seule la validation pose (une clôture ou une suite proposée finit aussi la phase, sans elle), égale
 * à la fin de la dernière phase de compte rendu (rouverte, puis finie autrement, son rapport est à
 * valider de nouveau).
 */
export const isReportValidated = (run: Run): boolean => {
  const report = run.phases.filter(p => p.skill === 'compte-rendu').at(-1)
  // La marque est la fin même de la phase que « ✓ Valider le rapport » a finie : rouverte, puis finie
  // autrement (une clôture), sa fin change et la marque ne vaut plus, quelle que soit l'horloge.
  return isTime(run.reportValidatedAt) && report?.status === 'done' && report.finishedAt === run.reportValidatedAt
}

/**
 * La place des choix d'une mission, la règle de toutes les coupes : les 30 plus récents hors auto ;
 * pour une mission qui a été en auto, aucune coupe avant la validation du rapport (null), les 200 plus
 * récents ensuite.
 */
export const choiceRoom = (run: Run): number | null => (!hasBeenAuto(run) ? LIMITS.decided : isReportValidated(run) ? AUTO_CHOICES_MAX : null)

/** Une liste de choix coupée à sa place (les plus récents), ou entière quand rien ne se coupe. */
export const keepChoices = <T,>(list: readonly T[], room: number | null): T[] => (room === null ? [...list] : list.slice(-room))


export const normRoot = (root: string): string => root.replace(/\\/g, '/').replace(/\/+$/, '')

/**
 * Où en est la marque « reparti chez son worker » d'un groupe rendu (`GroupLink.reopenedAt`, `backAgainAt`) : `yes`,
 * reparti (« reparti le » plus récent que « rendu de nouveau le ») ; `no`, jamais reparti, rendu de nouveau, ou en vol
 * (un envoi en cours n'est pas reparti : son lien rendu attend d'être remplacé à son retour), ou fermé (`closing.state`
 * « closed » : sa session et son worktree n'existent plus, rien ne peut y travailler) ; `doubt`, une des deux dates
 * présente mais abîmée (pas un nombre de date : `reopenDateOf`). Les dates se comparent par leur valeur absolue : une
 * date future gardée en négatif (`clampedReopen` de link.ts) n'est pas un doute, et chaque écriture la dépasse.
 * Chaque lecteur dit comment il lit le doute : `isReopened` (le strict : la fermeture, le silence, et par `workingLink`
 * les lecteurs du lien du worker au travail) le tient pour « pas reparti », `mayBeReopened` (le large : la pause, le lot
 * fini, le compte rendu, les envois de l'auto) pour « reparti ». Un doute ne change rien à la fermeture : le groupe reste
 * candidat seulement s'il l'était (rien n'est fermé d'office sur un doute) ; rien ne part non plus ; la réponse de
 * l'outil du manager le nomme à chaque appel (`reopenDoubtText` de model.ts).
 */
export type ReopenState = 'no' | 'yes' | 'doubt'

export const reopenStateOf = (g: TicketGroup | null | undefined): ReopenState => {
  if (g === null || typeof g !== 'object' || g.linked !== undefined) return 'no'
  const link: unknown = g.delegated
  if (link === null || typeof link !== 'object') return 'no'
  if ((link as { closing?: { state?: unknown } | null }).closing?.state === 'closed') return 'no'
  const { reopenedAt, backAgainAt } = link as Record<string, unknown>
  if (reopenedAt === undefined && backAgainAt === undefined) return 'no'
  const reopened = reopenDateOf(reopenedAt)
  const back = reopenDateOf(backAgainAt)
  if ((reopenedAt !== undefined && reopened === undefined) || (backAgainAt !== undefined && back === undefined)) return 'doubt'
  return reopened !== undefined && (back === undefined || reopened > back) ? 'yes' : 'no'
}

/**
 * Une date de la marque « reparti chez son worker », lue pour la comparer : la date elle-même, ou sa valeur absolue
 * quand elle est gardée en négatif parce que datée dans le futur (`clampedReopen` de link.ts) ; rien pour une valeur
 * qui n'est pas un nombre de date (abîmée : un doute, `reopenStateOf`).
 */
export const reopenDateOf = (v: unknown): number | undefined => (isTime(v) ? v : typeof v === 'number' && isTime(-v) ? -v : undefined)

/**
 * « Reparti le » d'un groupe sûrement reparti (`isReopened`), en valeur absolue : l'heure d'où se mesurent son silence
 * et ses comptes rendus d'après le renvoi ; dans le futur, rien ne s'en mesure encore. Rien sinon.
 */
export const reopenedSince = (g: TicketGroup | null | undefined): number | undefined => (isReopened(g) ? reopenDateOf(g!.delegated!.reopenedAt) : undefined)

/**
 * Reparti chez son worker, sûrement (le doute vaut « pas reparti ») : la lecture de la fermeture et du silence, et, par
 * `workingLink`, celle des lecteurs du lien du worker au travail (le filet des comptes rendus, les adresses des workers,
 * la référence du manager, les notes d'arrêt, l'avancement et la pastille).
 */
export const isReopened = (g: TicketGroup | null | undefined): boolean => reopenStateOf(g) === 'yes'

/** Reparti, ou peut-être (le doute vaut « reparti ») : la lecture de la pause, du lot fini, du compte rendu et des envois. */
export const mayBeReopened = (g: TicketGroup | null | undefined): boolean => reopenStateOf(g) !== 'no'

/**
 * Un groupe au travail chez un worker : en vol (`linked`), ou reparti chez celui qui l'avait rendu (doute compris). Le
 * prédicat des lecteurs qui ne doivent ni le compter fini, ni le relancer, ni mettre l'auto en pause pendant qu'il travaille.
 */
export const isAwayGroup = (g: TicketGroup): boolean => g.linked !== undefined || mayBeReopened(g)

/**
 * Le lien du worker au travail d'un groupe : son envoi en vol, sinon son lien rendu quand il est reparti chez ce worker,
 * sûrement (`isReopened` : un doute ne nomme aucune session ni date sûre) ; rien sinon. Le lien que lisent le silence,
 * le filet des comptes rendus et les adresses des workers.
 */
export const workingLink = (g: TicketGroup | null | undefined): TicketGroup['linked'] =>
  g === null || typeof g !== 'object' ? undefined : g.linked !== undefined ? g.linked : isReopened(g) ? g.delegated : undefined
