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
 * mission livrée ne redevient livrable que sur un nouveau rapport validé), ses étapes, son début et sa fin.
 */
export type Delivery = { v: 1; id: string; missions: { id: string; title: string; validatedAt: number }[]; steps: DeliveryStep[]; startedAt: number; finishedAt?: number }

/** Le plus long détail gardé d'une étape. */
const DETAIL_MAX = 300

const isKey = (v: unknown): v is DeliveryKey => typeof v === 'string' && (DELIVERY_KEYS as readonly string[]).includes(v)
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v)

/** La livraison du clic : version, push, pull request (projet sur GitHub seulement), les étapes du projet, puis le rangement. */
export const newDelivery = (id: string, missions: readonly { id: string; title: string; validatedAt: number }[], isGitHub: boolean, now: number): Delivery => ({
  v: 1,
  id,
  missions: missions.map(m => ({ id: m.id, title: m.title, validatedAt: m.validatedAt })),
  steps: DELIVERY_KEYS.filter(k => k !== 'pr' || isGitHub).map(key => ({ key, status: 'todo' as const })),
  startedAt: now,
})

/** Toutes les étapes faites. */
export const isDelivered = (d: Delivery): boolean => d.steps.every(s => s.status === 'done')

/** Les étapes qui livrent (toutes sauf le rangement) faites : les missions se closent, leurs cartes de rétro se posent. */
export const isShipped = (d: Delivery): boolean => d.steps.every(s => s.key === TIDY_STEP || s.status === 'done')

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
 * `PREVIEW_MAX` : son plus ancien n'est pas celui de la livraison, des commits plus anciens partent aussi). Un affichage : le clic « ▶ Livrer » n'en dépend que par la clé de la carte
 * (`measureDeliveryPreview`, qui porte ces missions), comme pour toute mission qui entre ou sort de cette liste.
 */
export const deliveryWaits = (runs: readonly Run[], commitTimes: readonly number[], isComplete = false): DeliveryWaits => {
  const waits: DeliveryWaits = { groups: [], commits: [] }
  const oldest = isComplete !== true ? undefined : commitTimes.reduce<number | undefined>((min, at) => (isTime(at) && (min === undefined || at < min) ? at : min), undefined)
  for (const r of runs) {
    if (r.archivedAt !== undefined || r.status === 'done' || isReportValidated(r)) continue
    const to = r.finishedAt ?? Number.MAX_SAFE_INTEGER
    const isIdleSinceCommits = oldest !== undefined && isTime(r.updatedAt) && r.updatedAt < oldest
    if ((r.groups ?? []).some(g => g.delegated !== undefined)) waits.groups.push(r.title)
    // Une mission en pause n'a pas de fin de fenêtre non plus : comptée, elle se signalerait à chaque livraison.
    else if (r.status === 'active' && !isIdleSinceCommits && commitTimes.some(at => at >= r.startedAt && at <= to)) waits.commits.push(r.title)
  }
  return waits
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

/** Relit une livraison gardée : null si elle est mal formée (rien ne part d'un état qu'on ne sait pas lire). */
export const parseDelivery = (raw: unknown): Delivery | null => {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const x = raw as Record<string, unknown>
  if (x.v !== 1 || !isId(x.id) || !isTime(x.startedAt) || !Array.isArray(x.missions) || !Array.isArray(x.steps)) return null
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
  const firstOpen = steps.findIndex(s => s.status !== 'done')
  if (firstOpen >= 0 && steps.slice(firstOpen + 1).some(s => s.status !== 'todo')) return null
  return { v: 1, id: x.id, missions, steps, startedAt: x.startedAt, ...(isTime(x.finishedAt) ? { finishedAt: x.finishedAt } : {}) }
}
