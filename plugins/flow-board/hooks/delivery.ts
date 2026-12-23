// La livraison lancée chez le COO (« ▶ Livrer ») : ses étapes, dans l'ordre, et leur état.
//
// Invariant : « Rien n'est poussé sans un clic "▶ Livrer" de l'utilisateur ; une étape de la livraison ne
// part que si la précédente a réussi ; une seule livraison à la fois. » Une livraison ne naît que du clic
// (`newDelivery`), une étape ne démarre que si toutes celles d'avant sont faites (`startStep`), et une
// livraison pas finie (une étape en cours, échouée ou à faire) en refuse une autre (`isDeliveryOpen`).
//
// La dernière étape, « rangement », ne livre rien : le tableau de bord la mène lui-même et en rend l'issue (Claude ne la
// rend jamais). Invariant : « L'étape de rangement ne part jamais avant que les étapes qui livrent soient faites, ne
// change jamais leur issue, et son arrêt ou son abandon ne défait rien de ce qui est livré. » Elle ne part qu'en dernière
// (`startStep`), les clôtures et les cartes de rétro partent dès que les étapes qui livrent sont faites (`isShipped`), et
// « ✕ Finir sans ranger » (`finishUntidied`) ne touche qu'elle.
//
// Une livraison lancée sans dépôt distant (la case « Livrer sans dépôt distant » cochée dans un projet sans `origin`) porte
// une marque, `isNoRemote`. Invariant : « Dans une livraison lancée sans dépôt distant, le chemin de la livraison n'ajoute
// aucune commande git autre que les deux lectures de la mesure, redit à Claude, à chaque étape qu'il mène, la phrase de la
// personne (ne jamais relier ni pousser le dossier de travail d'office), et ne lance ni n'enchaîne aucune étape que Claude
// mène quand `origin` est présent ou ne se relit pas ; la marque « sans distant » de la livraison, posée une fois à sa
// création, n'apparaît ni ne disparaît jamais d'une livraison gardée qui se relit, et un mod qui ne connaît pas cette marque
// lit cette livraison « illisible ». » D'où la version 2, qu'un mod d'avant refuse, et les textes joints (`noRemoteNote`).

import type { Run } from '../types'
import { isReportValidated } from './basics.ts'
import { neutralLine } from './closing.ts'

/**
 * Les étapes, dans l'ordre : les trois skills réservés du plugin project, celles du `CLAUDE.md` du projet, puis le
 * rangement du COO, mené par le tableau de bord (absent d'une livraison gardée d'avant lui, qui se relit et finit sans).
 */
export type DeliveryKey = 'version' | 'push' | 'pr' | 'project' | 'rangement'
export const DELIVERY_KEYS: readonly DeliveryKey[] = ['version', 'push', 'pr', 'project', 'rangement']

/** L'étape que le tableau de bord mène et dont il rend l'issue ; les autres livrent. */
export const TIDY_STEP: DeliveryKey = 'rangement'

/** Le skill réservé qu'une étape lance par `$.command.run` ; l'étape du projet est un message du mod à Claude. */
export const DELIVERY_COMMAND: Partial<Record<DeliveryKey, string>> = { version: 'project:version', push: 'project:push', pr: 'project:pr' }

export const DELIVERY_FR: Record<DeliveryKey, string> = { version: '/project:version', push: '/project:push', pr: '/project:pr', project: 'étapes du CLAUDE.md', rangement: 'rangement' }

/**
 * Une étape : à faire, lancée (son issue attendue de Claude, ou du tableau de bord pour le rangement), faite ou échouée ;
 * `detail`, ce que l'issue en a dit.
 */
export type DeliveryStep = { key: DeliveryKey; status: 'todo' | 'running' | 'done' | 'failed'; at?: number; detail?: string }

/** Un lancement d'étape : la livraison, l'étape et l'heure de son lancement (`at` de l'étape « en cours »). */
export type StepLaunch = { id: string; key: DeliveryKey; at: number }

/**
 * Une livraison : son id, les missions au rapport validé qu'elle livre (avec la date de leur validation : une
 * mission livrée ne redevient livrable que sur un nouveau rapport validé), ses étapes, son début et sa fin. Version 1 : une
 * livraison ordinaire ; version 2 : une livraison lancée sans dépôt distant, qui porte toujours sa marque.
 */
export type Delivery = ({ v: 1; isNoRemote?: undefined } | { v: 2; isNoRemote: true }) & { id: string; missions: { id: string; title: string; validatedAt: number }[]; steps: DeliveryStep[]; startedAt: number; finishedAt?: number }

/** Le plus long détail gardé d'une étape. */
const DETAIL_MAX = 300

const isKey = (v: unknown): v is DeliveryKey => typeof v === 'string' && (DELIVERY_KEYS as readonly string[]).includes(v)
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v)

/**
 * La livraison du clic : version, push, pull request (projet sur GitHub seulement), les étapes du projet, puis le rangement.
 * `isNoRemote` : lancée sans dépôt distant, marquée, jamais de pull request.
 */
export const newDelivery = (id: string, missions: readonly { id: string; title: string; validatedAt: number }[], isGitHub: boolean, now: number, isNoRemote = false): Delivery => ({
  ...(isNoRemote ? { v: 2, isNoRemote: true } : { v: 1 }),
  id,
  missions: missions.map(m => ({ id: m.id, title: m.title, validatedAt: m.validatedAt })),
  steps: DELIVERY_KEYS.filter(k => k !== 'pr' || (isGitHub && !isNoRemote)).map(key => ({ key, status: 'todo' as const })),
  startedAt: now,
})

/** Toutes les étapes faites. */
export const isDelivered = (d: Delivery): boolean => d.steps.every(s => s.status === 'done')

/** Les étapes qui livrent (toutes sauf le rangement) faites : les missions se closent, leurs cartes de rétro se posent. */
export const isShipped = (d: Delivery): boolean => d.steps.every(s => s.key === TIDY_STEP || s.status === 'done')

/** Une étape que Claude mène attend encore un départ (à faire, ou échouée) : ce que retient un `origin` apparu dans une livraison sans distant. */
export const isClaudeStepLeft = (d: Delivery): boolean => d.steps.some(s => s.key !== TIDY_STEP && (s.status === 'todo' || s.status === 'failed'))

/** Les missions à attendre avant de livrer, par titre : à groupes déjà confiés, ou sans eux mais dont des commits partent. */
export type DeliveryWaits = { groups: string[]; commits: string[] }

/**
 * Les missions pas finies (ni archivées, ni closes, sans rapport validé) que la carte de livraison recommande
 * d'attendre : celles qui ont un groupe confié, comme avant, et les autres, si elles sont actives, dès qu'un commit de l'aperçu
 * (`commitTimes`, en ms) tombe dans leur fenêtre `startedAt..finishedAt`, même partagée avec une autre mission :
 * une mission validée qui attend sa livraison n'a pas de fin de fenêtre, et l'aperçu range alors en « hors
 * mission » chaque commit de la mission pas finie (la livraison 0.80.0 en avait envoyé sans avertissement).
 * Une mission active sans groupe confié dont la dernière activité (`updatedAt`) précède le plus ancien des commits
 * de l'aperçu n'est pas comptée : aucune activité n'y est notée depuis (un commit fait autrement que par une commande
 * `git commit` ne l'avance pas), et une mission restée active au nom d'une discussion fermée se signalait sinon à
 * chaque livraison. Sans commit, ou une date illisible (`updatedAt`, ou aucune date de commit lisible, au sens de
 * `isTime`) : comptée comme avant ; de même quand `isComplete` n'est pas vrai (l'aperçu coupé aux plus récents,
 * `PREVIEW_MAX` : son plus ancien n'est pas celui de la livraison, des commits plus anciens partent aussi), et quand
 * l'aperçu ne compte que depuis une date (`since`, en ms, sans dépôt distant) que le début de la mission précède : ses
 * commits d'avant cette date n'y sont pas et partent aussi (limite : aucun commit depuis cette date, et elle n'est pas
 * comptée). Un affichage : le clic « ▶ Livrer » n'en dépend que par la clé de la carte
 * (`measureDeliveryPreview`, qui porte ces missions), comme pour toute mission qui entre ou sort de cette liste.
 */
export const deliveryWaits = (runs: readonly Run[], commitTimes: readonly number[], isComplete = false, since?: number): DeliveryWaits => {
  const waits: DeliveryWaits = { groups: [], commits: [] }
  const oldest = isComplete !== true ? undefined : commitTimes.reduce<number | undefined>((min, at) => (isTime(at) && (min === undefined || at < min) ? at : min), undefined)
  for (const r of runs) {
    if (r.archivedAt !== undefined || r.status === 'done' || isReportValidated(r)) continue
    const to = r.finishedAt ?? Number.MAX_SAFE_INTEGER
    const isIdleSinceCommits = oldest !== undefined && isTime(r.updatedAt) && r.updatedAt < oldest && (since === undefined || r.startedAt >= since)
    if ((r.groups ?? []).some(g => g.delegated !== undefined)) waits.groups.push(r.title)
    // Une mission en pause n'a pas de fin de fenêtre non plus : comptée, elle se signalerait à chaque livraison.
    else if (r.status === 'active' && !isIdleSinceCommits && commitTimes.some(at => at >= r.startedAt && at <= to)) waits.commits.push(r.title)
  }
  return waits
}

/** D'où compte l'aperçu d'une livraison sans distant : la plus ancienne mission à livrer, et son début en secondes, comme git date un commit. */
export type PreviewSince = { id: string; title: string; seconds: number }

/**
 * La plus ancienne des missions à livrer, depuis le début de laquelle l'aperçu compte les commits quand il n'y a pas de dépôt
 * distant auquel comparer. Invariant : « L'aperçu sans dépôt distant ne lance que des lectures de git, et la seule valeur lue
 * ailleurs qui entre dans une de ses commandes est une date de début de mission, vérifiée comme un nombre avant d'y entrer. »
 * `seconds` est donc toujours un entier exact, arrondi à la seconde du dessus : un commit y est quand sa date suit le début,
 * la règle qui le range dans sa mission. null sans mission, ou dès qu'un de leurs débuts est hors forme (`isTime`, ou trop
 * grand pour un entier exact) : la plus ancienne ne se sait plus, et rien ne se lance.
 */
export const previewSince = (ready: readonly Pick<Run, 'id' | 'title' | 'startedAt'>[]): PreviewSince | null => {
  let oldest: PreviewSince | null = null
  let from = Infinity
  for (const { id, title, startedAt } of ready) {
    const seconds = isTime(startedAt) ? Math.ceil(startedAt / 1000) : NaN
    if (!Number.isSafeInteger(seconds)) return null
    if (startedAt >= from) continue
    from = startedAt
    oldest = { id, title, seconds }
  }
  return oldest
}

/** Une livraison pas encore finie : elle occupe le siège, et aucune autre ne part. */
export const isDeliveryOpen = (d: Delivery | null): boolean => d !== null && d.finishedAt === undefined

/** L'étape qui part ensuite : la première à faire, seulement si toutes celles d'avant sont faites. */
export const nextStep = (d: Delivery): DeliveryStep | null => {
  for (const s of d.steps) {
    if (s.status === 'done') continue
    return s.status === 'todo' ? s : null
  }
  return null
}

/** L'étape lancée, dont le mod attend l'issue. */
export const runningStep = (d: Delivery): DeliveryStep | null => d.steps.find(s => s.status === 'running') ?? null

/** L'étape échouée, qui arrête la suite. */
export const failedStep = (d: Delivery): DeliveryStep | null => d.steps.find(s => s.status === 'failed') ?? null

/** Lance l'étape `key` : seulement si c'est la suivante (toutes celles d'avant faites) ; sinon null. */
export const startStep = (d: Delivery, key: DeliveryKey, now: number): Delivery | null => {
  if (d.finishedAt !== undefined || nextStep(d)?.key !== key) return null
  return { ...d, steps: d.steps.map(s => (s.key === key ? { key, status: 'running', at: now } : s)) }
}

/**
 * L'issue d'une étape, rendue par Claude (ou, pour le rangement, par le tableau de bord) : seulement l'étape lancée. Faite, la livraison se finit quand c'était
 * la dernière ; échouée, elle s'arrête là : rien d'après ne part, et elle reste ouverte (« ↻ Réessayer » refait
 * cette seule étape, « ✕ Abandonner » la ferme), jamais une étape réussie refaite.
 */
export const reportStep = (d: Delivery, key: DeliveryKey, ok: boolean, detail: string, now: number): Delivery | null => {
  if (d.finishedAt !== undefined || runningStep(d)?.key !== key) return null
  // Une ligne, sans caractère de contrôle ni invisible : le détail s'affiche dans la carte et le journal de la mission.
  const text = neutralLine(detail).replace(/\s+/g, ' ').trim().slice(0, DETAIL_MAX)
  const steps = d.steps.map(s => (s.key === key ? { key, status: ok ? ('done' as const) : ('failed' as const), at: now, ...(text !== '' ? { detail: text } : {}) } : s))
  const next = { ...d, steps }
  return steps.every(s => s.status === 'done') ? { ...next, finishedAt: now } : next
}

/**
 * Un envoi d'étape que le moteur a refusé (un message rendu `drop`, une commande rejetée) : l'étape rendue échouée, sans
 * détail, seulement si c'est encore la même livraison (`id`) et que l'étape `key` est encore celle lancée à `at` ;
 * sinon null (une autre livraison, un autre lancement, une issue déjà rendue, une livraison finie). `entered` : le
 * lancement dont la commande est déjà entrée dans la session (son skill chargé) ; un rejet qui arrive ensuite (un Stop
 * pendant l'étape) ne dit pas qu'elle n'est jamais partie : null, l'étape reste « en cours » (rien n'est refait sur une
 * étape peut-être entamée ; « ↻ Demander l'issue » la fait vérifier). Rien ne repart de lui-même : « ↻ Réessayer »
 * la refait, sur un clic.
 */
export const failSentStep = (d: Delivery, id: string, key: DeliveryKey, at: number, now: number, entered: StepLaunch | null = null): Delivery | null => {
  const step = runningStep(d)
  if (d.id !== id || step?.key !== key || step.at !== at) return null
  if (entered !== null && entered.id === id && entered.key === key && entered.at === at) return null
  return reportStep(d, key, false, '', now)
}

/** « ↻ Réessayer » : l'étape échouée redevient à faire, elle seule ; les étapes faites le restent. */
export const retryStep = (d: Delivery): Delivery | null => {
  const failed = failedStep(d)
  if (d.finishedAt !== undefined || !failed) return null
  return { ...d, steps: d.steps.map(s => (s.key === failed.key ? { key: s.key, status: 'todo' } : s)) }
}

/**
 * « ✕ Abandonner » une livraison arrêtée à une étape qui livre : fermée, elle laisse partir une autre livraison (le push
 * fait, ses missions sont closes). Arrêtée au rangement, elle se finit par `finishUntidied`.
 */
export const abandonDelivery = (d: Delivery, now: number): Delivery | null => (d.finishedAt === undefined && failedStep(d) && failedStep(d)?.key !== TIDY_STEP ? { ...d, finishedAt: now } : null)

/**
 * « ✕ Finir sans ranger » : les étapes qui livrent faites, le rangement pas fini (à faire, en cours ou arrêté), la livraison
 * se ferme, le rangement noté arrêté (« fini sans ranger ») ; rien de ce qui est livré ne change. Sinon null.
 */
export const finishUntidied = (d: Delivery, now: number): Delivery | null => {
  const tidy = d.steps.find(s => s.key === TIDY_STEP)
  if (d.finishedAt !== undefined || !isShipped(d) || !tidy || tidy.status === 'done') return null
  return { ...d, steps: d.steps.map(s => (s.key === TIDY_STEP ? { key: s.key, status: 'failed', at: now, detail: 'fini sans ranger' } : s)), finishedAt: now }
}

/** La phrase de la personne, redite à Claude à chaque étape qu'il mène d'une livraison sans distant, dans son propre français. */
const NO_REMOTE_FR = 'Ce projet livre sans dépôt distant du dossier de travail : ne le relie ni ne le pousse jamais d’office.'

const NO_REMOTE_RULE = "This project delivers without a remote of this working folder: on your own initiative, never add a remote to it and never push it; do only what this project's CLAUDE.md says."

/**
 * Le texte joint à une étape que Claude mène d'une livraison sans distant : le push suit le déroulé du `CLAUDE.md` du projet, ou
 * se rend échoué quand il n'en donne pas ; les autres étapes ne relient ni ne poussent rien d'elles-mêmes.
 */
export const noRemoteNote = (key: DeliveryKey): string =>
  key === 'push'
    ? "This project delivers without a remote of this working folder: the user ticked « Livrer sans dépôt distant ». Follow the procedure this project's CLAUDE.md gives for this command, and do only what it says: on your own initiative, never add a remote to this working folder and never push this folder. If the CLAUDE.md gives no procedure for this command, do nothing and report the step as failed, saying so."
    : NO_REMOTE_RULE

/** Le texte joint à la commande d'une étape sans distant dont l'issue a été rendue avant qu'elle se charge : la même règle, et rien à refaire. */
export const recordedNote = (key: DeliveryKey): string =>
  `flow-board: this command is step ${DELIVERY_FR[key]} of the delivery the user started with « ▶ Livrer » in the COO. ${NO_REMOTE_RULE} Its outcome is already recorded: run nothing for this command, whatever the text above says, and report nothing.`

/**
 * Ce que l'outil flow ajoute à sa réponse, dans une livraison sans distant, quand `origin` est là ou ne se relit pas après une
 * étape rendue : l'issue reste celle que Claude a rendue ; rien d'autre ne part que le rangement ; il le dit à la personne et ne
 * touche pas à ce distant. `out` : la livraison, l'issue notée. Vide pour une livraison ordinaire, ou sans `origin`.
 */
export const originNote = (out: Delivery, isOriginSeen: boolean | null): string => {
  if (!out.isNoRemote || isOriginSeen === false) return ''
  const seen = isOriginSeen ? 'A remote named « origin » now exists in this working folder' : 'The remote « origin » of this working folder could not be read again'
  const until = isOriginSeen ? 'while it is there' : 'until it reads as absent'
  const stop = failedStep(out) ? ` « ↻ Réessayer » runs nothing ${until}.` : isShipped(out) ? '' : ` No other step runs before the user's « ▶ Reprendre » on the delivery card, which runs nothing ${until}.`
  return ` ${seen}; the outcome is recorded as you reported it.${stop} Tell the user, and never add or remove a remote yourself.`
}

/** « ↻ Demander l'issue » : ce que Claude vérifie d'une étape ; sans distant, d'après le déroulé du projet, la phrase de la personne redite. */
export const checkNote = (d: Delivery, key: DeliveryKey): string => {
  const where = d.isNoRemote ? 'git log, git status, ce que le déroulé du CLAUDE.md de ce projet donne à vérifier' : 'git log, git status, la branche distante, la PR'
  return `L'étape ${DELIVERY_FR[key]} de la livraison lancée chez le COO n'a pas rendu son issue. Ne la refais pas : vérifie seulement si elle a réussi (${where}), puis rends-la par l'outil flow : {"delivery": {"step": "${key}", "ok": true ou false, "detail": "<ce que tu as constaté>"}}.${d.isNoRemote ? ` ${NO_REMOTE_FR}` : ''}`
}

/** Relit une livraison gardée : null si elle est mal formée (rien ne part d'un état qu'on ne sait pas lire). */
export const parseDelivery = (raw: unknown): Delivery | null => {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const x = raw as Record<string, unknown>
  // La version et la marque « sans distant » vont ensemble : toute autre combinaison ne se lit pas.
  const isNoRemote = x.v === 2 && x.isNoRemote === true
  if (!isNoRemote && (x.v !== 1 || x.isNoRemote !== undefined)) return null
  if (!isId(x.id) || !isTime(x.startedAt) || !Array.isArray(x.missions) || !Array.isArray(x.steps)) return null
  const missions: Delivery['missions'] = []
  for (const m of x.missions.slice(0, 20)) {
    const o = m !== null && typeof m === 'object' ? (m as Record<string, unknown>) : {}
    if (!isId(o.id) || typeof o.title !== 'string' || !isTime(o.validatedAt)) return null
    missions.push({ id: o.id, title: o.title.slice(0, 200), validatedAt: o.validatedAt })
  }
  const steps: DeliveryStep[] = []
  for (const s of x.steps) {
    const o = s !== null && typeof s === 'object' ? (s as Record<string, unknown>) : {}
    if (!isKey(o.key) || !['todo', 'running', 'done', 'failed'].includes(String(o.status)) || steps.some(t => t.key === o.key)) return null
    steps.push({ key: o.key, status: o.status as DeliveryStep['status'], ...(isTime(o.at) ? { at: o.at } : {}), ...(typeof o.detail === 'string' ? { detail: o.detail.slice(0, DETAIL_MAX) } : {}) })
  }
  // L'ordre des étapes est fixe : un état qui l'a perdu ne se lit pas.
  const order = steps.map(s => DELIVERY_KEYS.indexOf(s.key))
  // Toujours la version, le push et les étapes du projet ; la pull request seule est facultative.
  if (steps.length === 0 || order.some((v, i) => i > 0 && v <= order[i - 1]!) || !['version', 'push', 'project'].every(k => steps.some(s => s.key === k))) return null
  // Après une étape pas faite, rien n'a pu partir : une étape lancée, faite ou échouée plus loin (une copie forgée ou
  // coupée) ne se lit pas, pour que le rangement ne parte jamais avant les étapes qui livrent.
  // Une livraison sans distant n'a jamais d'étape « pull request ».
  if (isNoRemote && steps.some(s => s.key === 'pr')) return null
  const firstOpen = steps.findIndex(s => s.status !== 'done')
  if (firstOpen >= 0 && steps.slice(firstOpen + 1).some(s => s.status !== 'todo')) return null
  return { ...(isNoRemote ? { v: 2, isNoRemote: true } : { v: 1 }), id: x.id, missions, steps, startedAt: x.startedAt, ...(isTime(x.finishedAt) ? { finishedAt: x.finishedAt } : {}) }
}

/** Le plus de commits listés par la carte ; au-delà, elle dit combien d'autres partiront. */
export const PREVIEW_MAX = 60
