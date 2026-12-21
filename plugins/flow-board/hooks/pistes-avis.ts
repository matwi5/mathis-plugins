// L'avis du COO sur les pistes en attente : la demande d'avis gardée en mémoire au clic « ✦ Avis du COO » (chaque piste
// « pas encore validée » et son nombre de textes précédents, le rang du tour tapé à cet instant), la lecture des deux
// opérations de l'avis de la clé `pistes` (`avis-keep`, `avis-drop`), jamais rangées avec les opérations ordinaires ni
// déposées dans une boîte, la fonction pure qui les juge et les applique à la liste, et leur traitement chez le COO :
// du fil principal seulement, dans le tour, encore en cours, d'un message tapé par la personne après le clic ; les
// écritures par le paramètre `click` de l'écrivain de la liste ; la coche, jamais écrite, posée après la relecture.
// Le mod l'appelle de `register.tsx`, qui lui passe ce qu'il n'exporte pas.

import { neutralInPrompt } from './closing.ts'
import type { WaitlistClick } from './missions-coo.ts'
import { dropPistes } from './pistes-ecart.ts'
import { applyPisteChange, COO_AUTHOR, isPisteId, isWaitlistOverSize, parsePisteChange, PISTE_STATE_FR, pistesOf, rawId, sameReason, soundPiste, type Piste, type Waitlist } from './pistes.ts'

/** Les deux opérations de l'avis : jamais dans `PISTE_OPS`, lues à part. */
const ADVICE_OPS = ['avis-keep', 'avis-drop'] as const
type AdviceOpKind = (typeof ADVICE_OPS)[number]

/** Un élément de la clé `pistes` est-il une opération de l'avis (son `op`) ? */
export const isAdviceOp = (raw: unknown): boolean => raw !== null && typeof raw === 'object' && !Array.isArray(raw) && (ADVICE_OPS as readonly unknown[]).includes((raw as Record<string, unknown>).op)

/** La demande d'avis : chaque piste « pas encore validée » au clic, son nombre de textes précédents ; le rang du tour tapé au clic. */
export type AdviceAsk = { pistes: ReadonlyMap<string, number>; typedNo: number }

let adviceAsk: AdviceAsk | null = null

/** Garde la demande d'avis d'un clic dont la demande est partie : elle remplace celle d'avant. */
export const keepAdviceAsk = (pistes: readonly Piste[], typedNo: number): void => {
  adviceAsk = { pistes: new Map(pistes.filter(p => p.state === 'pending').map(p => [p.id, p.history.length] as const)), typedNo }
}

/** Abandonne la demande d'avis (le siège perdu). */
export const dropAdviceAsk = (): void => {
  adviceAsk = null
}

/** Une opération de l'avis lue, avec son rang dans l'appel (compté de 1). */
export type AdviceChange = { rank: number; op: AdviceOpKind; piste: string; text?: string; reason?: string }

/**
 * Lit une opération de l'avis, bornée comme `comment` (le texte) et `drop` (la raison) d'aujourd'hui ; une raison de
 * refus sinon. `avis-drop` demande sa raison ; le texte d'`avis-keep` est facultatif, mais jamais vide.
 */
export const parseAdviceOp = (raw: unknown, rank: number): AdviceChange | { rank: number; why: string } => {
  const x = raw as Record<string, unknown>
  const op = x.op as AdviceOpKind
  if (!isPisteId(x.piste)) return { rank, why: '"piste" must be "<retro mission id>/<piste id>"' }
  if (op === 'avis-drop') {
    const read = parsePisteChange({ op: 'drop', piste: x.piste, reason: x.reason })
    return 'why' in read ? { rank, why: '"avis-drop" needs a "reason"' } : { rank, op, piste: x.piste, reason: read.reason! }
  }
  if (x.text === undefined) return { rank, op, piste: x.piste }
  const read = parsePisteChange({ op: 'comment', piste: x.piste, text: x.text })
  return 'why' in read ? { rank, why: '"text" of "avis-keep" is empty: leave it out, or give the proposed ticket' } : { rank, op, piste: x.piste, text: read.text! }
}

/** Le résultat d'une opération de l'avis à la liste ; pour `avis-keep` avec un texte, celui de son commentaire. */
export type AdviceOutcome = { kind: 'applied' } | { kind: 'none' } | { kind: 'refused'; why: string }

/**
 * Juge et applique les opérations de l'avis à la liste relue, sans la modifier : rend la nouvelle liste et le résultat
 * de chacune par son rang, ses raisons de refus en anglais, comme les autres réponses de l'outil. Une piste absente de la
 * demande est refusée ; les deux opérations ne valent que pour une piste encore « pas encore validée » au texte de la
 * demande (un `avis-drop` rejoué sur une piste déjà écartée avec la même raison : sans effet) ; `avis-drop` passe alors par
 * l'écart d'un clic (`dropPistes`, au nombre de textes de la demande, signé du COO) ; `avis-keep` (la coche, posée
 * ailleurs) ajoute son texte en commentaire signé du COO, sauf s'il est déjà le dernier commentaire du COO (sans effet) ;
 * un commentaire refusé (trop de commentaires, la liste pleine) laisse la piste cochable.
 */
export const applyAdvice = (list: Waitlist, changes: readonly AdviceChange[], ask: AdviceAsk, now: number): { list: Waitlist; outcomes: Map<number, { outcome: AdviceOutcome; comment?: AdviceOutcome }> } => {
  const outcomes = new Map<number, { outcome: AdviceOutcome; comment?: AdviceOutcome }>()
  let out = list
  for (const c of changes) {
    const texts = ask.pistes.get(c.piste)
    if (texts === undefined) {
      outcomes.set(c.rank, { outcome: { kind: 'refused', why: 'this piste is not in the advice request (it was not « pas encore validée » at the click)' } })
      continue
    }
    const raw = out.pistes.find(p => rawId(p) === c.piste)
    const piste = raw === undefined ? null : soundPiste(raw)
    // Déjà écartée avec la même raison : un `avis-drop` rejoué est sans effet, jugé avant le refus d'état.
    if (c.op === 'avis-drop' && piste?.state === 'dropped' && sameReason(piste.reason, c.reason)) {
      outcomes.set(c.rank, { outcome: { kind: 'none' } })
      continue
    }
    // Les raisons de refus, en anglais comme les autres réponses de l'outil, jugées ici pour les deux opérations.
    const why = !piste
      ? raw === undefined
        ? 'the piste is not in the waitlist'
        : 'the piste is unreadable in the waitlist'
      : piste.state === 'dropped'
        ? 'the piste is already dropped, for another reason'
        : piste.state !== 'pending'
          ? `the piste is now « ${PISTE_STATE_FR[piste.state]} »`
          : piste.history.length !== texts
            ? 'its text changed since the advice request'
            : null
    if (why !== null || !piste) {
      outcomes.set(c.rank, { outcome: { kind: 'refused', why: why ?? 'refused' } })
      continue
    }
    if (c.op === 'avis-drop') {
      const d = dropPistes(out, [{ id: c.piste, texts, reason: c.reason! }], now)
      out = d.list
      outcomes.set(c.rank, { outcome: d.dropped.length > 0 ? { kind: 'applied' } : d.none.length > 0 ? { kind: 'none' } : { kind: 'refused', why: 'the piste changed since the advice request' } })
      continue
    }
    if (c.text === undefined) {
      outcomes.set(c.rank, { outcome: { kind: 'applied' } })
      continue
    }
    const last = piste.comments.at(-1)
    if (last && last.by === COO_AUTHOR && last.text === c.text) {
      outcomes.set(c.rank, { outcome: { kind: 'applied' }, comment: { kind: 'none' } })
      continue
    }
    const r = applyPisteChange(out, { op: 'comment', piste: c.piste, text: c.text }, COO_AUTHOR, now)
    if (r.outcome.kind === 'refused') outcomes.set(c.rank, { outcome: { kind: 'applied' }, comment: r.outcome })
    else if (isWaitlistOverSize(r.list)) outcomes.set(c.rank, { outcome: { kind: 'applied' }, comment: { kind: 'refused', why: 'the list is full (its size): nothing more grows it' } })
    else {
      out = r.list
      outcomes.set(c.rank, { outcome: { kind: 'applied' }, comment: { kind: 'applied' } })
    }
  }
  return { list: out, outcomes }
}

/** Ce que `register.tsx` donne au traitement de l'avis. */
export type AdviceDeps = {
  /** L'appel vient d'un spécialiste de la discussion, pas de son fil principal. */
  isAgent: boolean
  /** Le tour tapé par la personne, encore en cours (le même objet pendant tout ce tour) ; null hors d'un tel tour. */
  typedTurn: () => object | null
  /** Le rang du dernier message tapé par la personne. */
  typedNo: () => number
  /** Le siège relu pour l'écriture (`seatForWrite`). */
  mayWrite: () => Promise<boolean>
  /** La liste relue à l'instant, après l'écriture ; null quand elle ne se relit pas. */
  rereadList: () => Promise<Waitlist | null>
  /** Les pistes que la section montre, pour une liste (les ids de ses lignes). */
  shownIds: (list: Waitlist) => ReadonlySet<string>
  /** Les coches de la section (`pistesTicks`). */
  ticks: Map<string, number>
}

const said = (o: AdviceOutcome): string => (o.kind === 'applied' ? 'applied' : o.kind === 'none' ? 'nothing to change' : `refused: ${neutralInPrompt(o.why)}`)
const NOT_WRITTEN = 'not written (seat, waitlist read or write, or the turn changed): send it again'

/**
 * Prépare le traitement des opérations de l'avis d'un appel chez le COO : refusées toutes (un spécialiste, aucune demande
 * en mémoire, hors du tour d'un message tapé après le clic) sans `click` ; sinon `click`, que l'écrivain de la liste
 * appelle dans son écriture, ne fait rien si le tour tapé ou la demande ont changé depuis l'entrée (et `still` le
 * revérifie juste avant l'écriture). `said`, une fois l'écriture faite, prouve chaque opération en relisant la liste,
 * pose les coches des `avis-keep` dont la piste relue est encore « pas encore validée » au texte de la demande (la
 * demande, le tour tapé et le siège encore ceux de l'entrée), retire celle d'une piste écartée, et rend la réponse.
 */
export function adviceRun(changes: readonly AdviceChange[], deps: AdviceDeps): { click?: (list: Waitlist, now: number) => WaitlistClick; said: () => Promise<string> } {
  const refuseAll = (why: string) => ({ said: async () => changes.map(c => `change ${c.rank} (${c.op} ${neutralInPrompt(c.piste)}): refused: ${neutralInPrompt(why)}`).join('; ') })
  if (deps.isAgent) return refuseAll('only the COO discussion itself applies an advice, never a specialist')
  const ask = adviceAsk
  if (ask === null) return refuseAll('no advice request is in memory (the dashboard reloaded, or no click): ask the user to click « ✦ Avis du COO » again')
  const turn = deps.typedTurn()
  if (turn === null || deps.typedNo() <= ask.typedNo) return refuseAll("an advice is applied only in the turn of a message the user typed after clicking « ✦ Avis du COO »: wait for the user's answer")
  const isSame = (): boolean => adviceAsk === ask && deps.typedTurn() === turn
  let outcomes: Map<number, { outcome: AdviceOutcome; comment?: AdviceOutcome }> | undefined
  // La date de l'écriture : un commentaire ajouté se prouve par elle, jamais par un commentaire identique plus ancien.
  let writtenAt: number | undefined
  const click = (list: Waitlist, now: number): WaitlistClick => {
    if (!isSame()) return { list }
    const out = applyAdvice(list, changes, ask, now)
    outcomes = out.outcomes
    writtenAt = now
    return { list: out.list, still: () => isSame() }
  }
  const said_ = async (): Promise<string> => {
    const after = await deps.rereadList()
    const pistes = after ? pistesOf(after) : []
    const find = (id: string): Piste | undefined => pistes.find(p => p.id === id)
    const isOk = isSame() && after !== null && (await deps.mayWrite())
    const shown = after ? deps.shownIds(after) : new Set<string>()
    return changes
      .map(c => {
        const head = `change ${c.rank} (${c.op} ${neutralInPrompt(c.piste)}): `
        const got = outcomes?.get(c.rank)
        if (got?.outcome.kind === 'refused') return head + said(got.outcome)
        const piste = find(c.piste)
        if (c.op === 'avis-drop') {
          if (!got || !piste || piste.state !== 'dropped' || !sameReason(piste.reason, c.reason)) return head + NOT_WRITTEN
          deps.ticks.delete(c.piste)
          return head + said(got.outcome)
        }
        const texts = ask.pistes.get(c.piste)
        if (texts === undefined) return `${head}refused: this piste is not in the advice request (it was not « pas encore validée » at the click)`
        if (!isOk || !piste || piste.state !== 'pending' || piste.history.length !== texts) return head + NOT_WRITTEN
        deps.ticks.set(c.piste, texts)
        const note = shown.has(c.piste) ? '' : ' (not shown yet in « Pistes en attente »: its tick shows once it enters the section)'
        if (c.text === undefined) return `${head}applied (ticked${note})`
        const comment = got?.comment
        // Déjà là à l'écriture (« none ») : un commentaire identique suffit, même suivi depuis d'un autre ; ajouté : par sa date.
        const commentSaid =
          comment?.kind === 'refused'
            ? `comment refused: ${neutralInPrompt(comment.why)}`
            : comment?.kind === 'none' && piste.comments.some(m => m.by === COO_AUTHOR && m.text === c.text)
              ? 'comment: nothing to change'
              : comment?.kind === 'applied' && piste.comments.some(m => m.by === COO_AUTHOR && m.text === c.text && m.at === writtenAt)
                ? 'comment added'
                : 'comment not written, send it again'
        return `${head}applied (ticked${note}; ${commentSaid})`
      })
      .join('; ')
  }
  return { click, said: said_ }
}
