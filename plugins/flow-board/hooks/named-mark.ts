// La marque « discussion nommée par flow-board » : une clé de `$.store` par discussion, écrite par elle seule,
// qui retient que flow-board lui a donné son nom. Une autre mission née chez elle après la suppression ou
// l'élagage de la première ne la renomme pas : flow-board ne touche plus à ce nom que pour mettre, une fois, le
// numéro court de la mission devant lui (« M51 <titre> »).
//
// Invariant, fixé avec la personne : « Une discussion que flow-board a nommée n'est jamais renommée par
// flow-board, sauf une seule fois pour mettre le numéro court de sa mission devant le titre qu'il lui a donné,
// sans rien y changer d'autre, et jamais si la personne l'a renommée entre-temps ; la marque qui retient ce nom
// n'est jamais effacée ni réécrite avec un autre titre par flow-board. »
//
// Cycle de vie de la marque : écrite quand flow-board décide le nom (le titre en attente posé), pour la discussion à
// l'écran, celle qui le reçoit ; au chargement quand le
// tableau montre une mission titrée née dans la discussion, et à la lecture du `launch` d'un appel (avant le
// rattachement, qu'il soit accepté ou refusé) quand le titre que les hooks ont relevé pour la
// discussion est celui de l'enregistrement de la carte du COO, sous une des formes de `isCardTitle` ; jamais
// réécrite si elle existe ; jamais effacée (ni par la suppression d'une mission, ni par « Oublier », ni par
// l'effacement d'une session : la clé ne suit aucune de leurs familles). Lue par la décision de nommer : seule
// une lecture réussie qui ne rend rien laisse nommer ; une marque présente, illisible ou hors forme garde le nom.
// Une écriture ratée n'est pas rattrapée.
//
// Cycle de vie de l'ajout du numéro, deux clés, elles aussi hors de tout balayage de clés, et écrites par la seule
// discussion concernée :
// - « numéro déjà mis » (le numéro et la date) : écrite une fois, dans la file des poses de la marque, au premier
//   nommage d'une mission déjà numérotée, au rattachement d'une discussion née avec son numéro, ou quand l'ajout se
//   décide ; jamais effacée ni réécrite, comme la marque. Présente, illisible ou refusée : pas de numéro.
// - « ajout en attente » (le numéro et le titre de la marque) : écrite juste après la clé, par l'appel de l'outil qui
//   vient de noter le numéro de la mission, et seulement quand la discussion à l'écran est celle du tableau (un /clear ou
//   un /resume dans le même processus change la première, pas la seconde) ; lue, comme le titre du premier nommage qui
//   attend, sous l'id que porte l'événement : une autre discussion ouverte entre-temps ne la lit pas. Effacée au premier
//   événement de cette discussion qui porte un titre (un message, son ouverture ou sa reprise) ou qui envoie
//   encore le premier nommage, avant que le numéro parte. Le titre de cet événement juge seul, sauf quand le premier
//   nommage part avec lui (dans l'app, où il attend le message suivant) : le numéro va devant ce nom-là. Le titre que
//   les hooks ont relevé avant ne juge jamais : il ne dit pas un renommage fait depuis.

import type { Board, Run } from '../types'
import { clip } from './basics.ts'
import { neutralInPrompt, plainArgs } from './closing.ts'
import { hasLaunchedLinked } from './link.ts'
import { isShortNumber, numberHead, shortNumberOf } from './noted-number.ts'

/** La clé de la marque d'une discussion. Aucun balayage de clés de flow-board ne prend ce préfixe. */
export const discussionNamedKey = (session: string): string => `discussion-named:${session}`

/** La clé « numéro déjà mis » d'une discussion, hors de tout balayage comme la marque. */
export const discussionNumberedKey = (session: string): string => `discussion-numbered:${session}`

/** La clé de l'ajout en attente d'une discussion ; `renameNow` ne lit que le titre du premier nommage, jamais elle. */
export const numberPendingKey = (session: string): string => `discussion-number-pending:${session}`

/** Le titre tel que la marque le garde : coupé à 70 signes ; vide hors forme. */
const markTitle = (title: unknown): string => (typeof title === 'string' ? clip(title.trim(), 70) : '')

/**
 * La discussion n'a pas de marque : vrai seulement quand la lecture a réussi et ne rend rien. Sans id, ou une
 * lecture qui lève : faux, la discussion garde son nom.
 */
export async function isUnnamed($: any, session: string): Promise<boolean> {
  return (await markState($, session)) === 'absent'
}

/** La marque lue : absente (lecture réussie, rien), présente (toute valeur, même hors forme), ou illisible (lecture qui lève). */
export async function markState($: any, session: string): Promise<'absent' | 'present' | 'unread'> {
  if (session === '') return 'unread'
  try {
    return (await $.store.get(discussionNamedKey(session))) === undefined ? 'absent' : 'present'
  } catch {
    return 'unread'
  }
}

/** Les poses de la marque et du numéro de ce processus, l'une après l'autre : deux chemins qui liraient une clé absente
 * en même temps (le premier titre, le chargement, un lancement) l'écriraient deux fois, la seconde avec un autre titre. */
let markChain: Promise<void> = Promise.resolve()

/** Une pose à son tour dans la file ; `failed` quand elle lève, et les suivantes passent quand même. */
const inMarkChain = async <T>(pose: () => Promise<T>, failed: T): Promise<T> => {
  const next = markChain.then(pose)
  markChain = next.then(
    () => undefined,
    () => undefined,
  )
  try {
    return await next
  } catch {
    return failed
  }
}

/**
 * Pose la marque, le titre donné et sa date, seulement quand une lecture réussie dit qu'elle n'existe pas :
 * une marque présente (même hors forme) n'est jamais réécrite, et une lecture ou une écriture ratée ne fait rien
 * de plus (elle ne lève jamais). Les poses d'un processus passent une à une, chacune relisant la clé juste avant
 * d'écrire.
 */
export async function markNamed($: any, session: string, title: string, now: number): Promise<void> {
  await claimName($, session, title, now)
}

/**
 * Le nom décidé, revérifié dans la file des poses : vrai seulement quand une lecture réussie y trouve la clé absente
 * (la marque est alors posée, et une écriture ratée n'empêche pas le nom), ou une marque déjà là au même titre (le
 * même nom, jamais un autre) ; faux pour une marque d'un autre titre ou hors forme, posée
 * entre-temps par un autre chemin (un lancement, le chargement, un appel parallèle), ou une lecture ratée. Le titre de
 * la discussion ne s'écrit que sur un vrai : la décision prise avant la file ne suffit pas.
 */
export async function claimName($: any, session: string, title: unknown, now: number): Promise<boolean> {
  return inMarkChain(() => writeMark($, session, title, now), false)
}

async function writeMark($: any, session: string, title: unknown, now: number): Promise<boolean> {
  try {
    const text = markTitle(title)
    if (session === '' || text === '') return false
    const mark = await $.store.get(discussionNamedKey(session))
    // Déjà posée avec ce même titre (le chargement l'a vue, la mission déjà titrée, avant cette file) : le même nom.
    if (mark !== undefined) return mark !== null && typeof mark === 'object' && (mark as { title?: unknown }).title === text
    try {
      await $.store.set(discussionNamedKey(session), { title: text, at: now })
    } catch {
      // Non rattrapée : seule une nouvelle mission née ici après la disparition de la première pourrait la nommer, une fois.
    }
    return true
  } catch {
    return false
  }
}

/**
 * Pose la clé « numéro déjà mis », à son tour dans la file : vrai seulement quand une lecture réussie la trouve absente
 * et qu'elle s'écrit. Un numéro n'est mis devant un titre que sur un vrai.
 */
export async function claimNumber($: any, session: string, n: number, now: number): Promise<boolean> {
  return inMarkChain(() => writeNumber($, session, n, now), false)
}

async function writeNumber($: any, session: string, n: number, now: number): Promise<boolean> {
  if (session === '' || !isShortNumber(n) || (await $.store.get(discussionNumberedKey(session))) !== undefined) return false
  await $.store.set(discussionNumberedKey(session), { n, at: now })
  return true
}

/**
 * L'ajout du numéro que cet appel vient de noter pour `run`, décidé une fois et mis en attente : la mission est née
 * dans cette discussion, qui n'est pas un worker et n'en a pas demandé (son brief la nomme), la marque porte le titre
 * de la mission (sinon elle garde le nom d'une autre mission, ou celle-ci a été renommée depuis), et la clé « numéro
 * déjà mis » se pose. `here`, l'id de la discussion à l'écran, est celui du tableau : après un /clear ou un /resume dans
 * ce processus, une autre discussion est à l'écran, où la mission n'est pas dite née, et rien ne s'écrit. Aucun titre de discussion n'est lu ici : le message suivant jugera. Ne lève jamais.
 */
export async function awaitNumber($: any, board: Board, run: Run, here: string, now: number): Promise<void> {
  const session = board.session ?? ''
  const n = shortNumberOf(run)
  if (session === '' || here !== session || n === undefined || board.delegate || run.bornIn !== session || hasLaunchedLinked(run)) return
  await inMarkChain(async () => {
    const mark: unknown = await $.store.get(discussionNamedKey(session))
    const title = mark !== null && typeof mark === 'object' ? (mark as { title?: unknown }).title : undefined
    if (typeof title !== 'string' || title === '' || title !== markTitle(run.title)) return
    if (await writeNumber($, session, n, now)) await $.store.set(numberPendingKey(session), { n, title })
  }, undefined)
}

/**
 * Le titre à rendre au moteur avec le numéro qui attend, ou undefined. `seen` : le titre que l'événement porte (vide
 * sans lui) ; `naming` : le titre du premier nommage, quand ce même événement l'envoie, que le numéro précède alors
 * (seulement si c'est le titre de la marque, jamais celui d'une autre mission).
 * Sinon `seen` juge seul, entier : une forme du titre de la marque (celle que pose `/rename` comprise), derrière
 * « M<n> » ; un titre déjà numéroté, ou un autre (la personne l'a renommée, ou a rallongé un titre coupé), rien. L'attente s'efface d'abord : si elle ne s'efface pas, rien ne part, pour
 * qu'un numéro ôté par la personne ne revienne jamais. Sans titre d'aucune sorte, elle reste. Ne lève jamais.
 */
export async function numberedTitle($: any, session: string, seen: string, naming?: string): Promise<string | undefined> {
  const current = seen.trim()
  if (session === '' || (current === '' && naming === undefined)) return undefined
  try {
    const kept: unknown = await $.store.get(numberPendingKey(session))
    if (kept === undefined) return undefined
    await $.store.delete(numberPendingKey(session))
    const { n, title } = (kept ?? {}) as { n?: unknown; title?: unknown }
    if (!isShortNumber(n) || typeof title !== 'string' || title.trim() === '') return undefined
    if (naming !== undefined) return markTitle(naming) === title ? `${numberHead(n)}${naming}` : undefined
    return !NUMBERED.test(current) && [...titleForms(title), plainArgs(title)].includes(current) ? `${numberHead(n)}${current}` : undefined
  } catch {
    return undefined
  }
}

/**
 * Le titre d'une carte tel que le lancement le pose dans le terminal (`claude --bg -n`), sans le numéro que
 * `launchText` met devant : sans les signes que le shell ne garde pas.
 */
export const shellSafeTitle = (title: string): string =>
  title.normalize('NFC').replace(/[^\p{L}\p{N} .,:_-]/gu, ' ').replace(/\s+/g, ' ').trim() || 'Mission'

/** Le début d'un titre à numéro : « M », 1 à 5 chiffres et une espace. */
const NUMBERED = /^M\d{1,5} /

/** Le numéro en forme qu'un titre porte déjà devant lui (« M51 <titre> ») ; undefined sans lui. */
export const numberOfTitle = (seen: string): number | undefined => {
  const n = NUMBERED.test(seen) ? Number(seen.slice(1, seen.indexOf(' '))) : undefined
  return isShortNumber(n) ? n : undefined
}

/** Un titre sous ses trois formes : tel quel, tel que l'app l'a reçu (`start_session`), tel que le terminal l'a reçu (`-n`). */
const titleForms = (title: string): string[] => [title.trim(), neutralInPrompt(title), shellSafeTitle(title)]

/**
 * Le titre relevé de la discussion est celui de la carte : tel quel, tel que l'app l'a reçu (`start_session`),
 * ou tel que le terminal l'a reçu (`-n`) ; ou l'une de ces trois formes précédée de « M », 1 à 5 chiffres et une
 * espace, le titre d'une carte numérotée à son lancement. Une simple comparaison : aucun des deux n'entre dans un
 * chemin ni une commande.
 */
export const isCardTitle = (seen: string | undefined, cardTitle: string): boolean => {
  if (seen === undefined || seen.trim() === '' || cardTitle.trim() === '') return false
  const s = seen.trim()
  const forms = titleForms(cardTitle)
  return forms.includes(s) || (NUMBERED.test(s) && forms.includes(s.replace(NUMBERED, '')))
}
