// « Écarter » une piste en attente d'un clic de la vue Coordination : la fonction pure d'écart des pistes « pas encore
// validée » (que l'opération de l'avis du COO appelle aussi), la question « Écarter cette piste ? » gardée en mémoire de
// la discussion du COO, et le traitement des clics « Écarter », « Confirmer » et « Annuler ». Le mod l'appelle de `cooDo`
// (`register.tsx`), qui lui passe ce qu'il n'exporte pas : la garde de tour, celle du siège, l'écrivain de la liste.

import { neutralLine } from './closing.ts'
import { COO_AUTHOR, PISTE_STATE_FR, rawId, sameReason, soundPiste, type Piste, type Waitlist } from './pistes.ts'

/** La raison qu'écrit un écart d'un clic : elle tient dans la borne des raisons et n'a pas la forme réservée aux écarts d'une mission. */
export const CLICK_DROP_REASON = "écartée d'un clic dans la vue Coordination"

/** Une piste à écarter : son id, son nombre de textes précédents vu (le texte jugé est encore le sien), la raison. */
export type DropPick = { id: string; texts: number; reason: string }

/**
 * L'écart chez le COO (clic « Confirmer », opération de l'avis) : chaque piste demandée, relue lisible, « pas encore
 * validée » et avec autant de textes précédents qu'au moment du choix, passe « écartée » avec sa raison, signée du COO et
 * datée ; une piste déjà écartée avec la même raison (`sameReason`) est sans effet, l'écart d'avant gardé avec son auteur
 * et sa date ; les autres sont refusées avec leur raison et ne changent pas.
 */
export const dropPistes = (list: Waitlist, picks: readonly DropPick[], now: number): { list: Waitlist; dropped: string[]; none: string[]; refused: { id: string; why: string }[] } => {
  const dropped: string[] = []
  const none: string[] = []
  const refused: { id: string; why: string }[] = []
  let pistes = list.pistes
  for (const pick of picks) {
    const at = pistes.findIndex(raw => rawId(raw) === pick.id)
    const raw = at >= 0 ? pistes[at] : undefined
    const piste = raw === undefined ? null : soundPiste(raw)
    if (!piste) refused.push({ id: pick.id, why: raw === undefined ? 'absente de la liste' : 'illisible dans la liste' })
    else if (piste.state === 'dropped') {
      if (sameReason(piste.reason, pick.reason)) none.push(pick.id)
      else refused.push({ id: pick.id, why: 'déjà écartée pour une autre raison' })
    } else if (piste.state !== 'pending') refused.push({ id: pick.id, why: `devenue « ${PISTE_STATE_FR[piste.state]} »` })
    else if (piste.history.length !== pick.texts) refused.push({ id: pick.id, why: 'son texte a changé depuis l’affichage' })
    else {
      pistes = pistes.map((p, i) => (i === at ? { ...(raw as Record<string, unknown>), state: 'dropped', reason: pick.reason, stateBy: COO_AUTHOR, stateAt: now } : p))
      dropped.push(pick.id)
    }
  }
  return { list: dropped.length > 0 ? { ...list, pistes } : list, dropped, none, refused }
}

/** La question ouverte « Écarter cette piste ? » : la piste et son nombre de textes précédents au clic « Écarter ». */
export type DropAsk = { piste: string; texts: number }

let dropAsk: DropAsk | null = null
/** Monte à chaque fermeture de la question : un « Confirmer » revenu de ses attentes ne la rouvre que si rien ne l'a refermée ni rouverte entre-temps. */
let askGen = 0
/** Un « Confirmer » à la fois : un second, pendant les attentes du premier, ne fait rien. */
let isConfirming = false

/** La question ouverte, pour la vue ; null quand aucune ne l'est. */
export const dropAskOf = (): DropAsk | null => dropAsk

/** Referme la question : un clic d'un autre genre, un geste d'affichage, un changement d'onglet, la perte du siège. */
export const closeDropAsk = (): void => {
  dropAsk = null
  askGen += 1
}

/** Les trois clics de la question, que `cooDo` passe ici avant ses propres gardes. */
export type DropDo = { kind: 'piste-drop-ask'; piste: string; texts: number } | { kind: 'piste-drop-confirm'; piste: string } | { kind: 'piste-drop-cancel' }

/** Le clic est-il un des trois de la question ? (Tout autre clic la referme.) */
export const isDropClick = (kind: string): kind is DropDo['kind'] => kind === 'piste-drop-ask' || kind === 'piste-drop-confirm' || kind === 'piste-drop-cancel'

/** Ce que `cooDo` donne au clic : ce que `register.tsx` n'exporte pas. */
export type DropDeps = {
  /** Un tour du COO est ouvert. */
  isTurnOpen: () => boolean
  /** Le siège relu à l'instant : null quand cette discussion le tient, sinon le toast du refus. */
  seatRefusal: () => Promise<string | null>
  /** Le siège relu pour l'écriture (`seatForWrite`). */
  mayWrite: () => Promise<boolean>
  /** Les pistes telles que la vue les a relues (`cooWaitlistOf`). */
  shownPistes: () => readonly Piste[] | undefined
  /** L'écrivain de la liste, par son paramètre `click` (`applyWaitlist`). */
  writeList: (click: (list: Waitlist, now: number) => Waitlist) => Promise<unknown>
  /** La liste relue à l'instant, après l'écriture ; null quand elle ne se relit pas. */
  rereadList: () => Promise<Waitlist | null>
  /** Les coches de la section (`pistesTicks`). */
  ticks: Map<string, number>
}

const TURN_OPEN = '◆ Claude travaille : reclique quand il a fini son tour.'
const DROP_SEAT = "◆ Rien n'est écarté : ce COO ne tient plus le siège, ou le fichier des missions ne se lit pas."
const DROP_CHANGED = "◆ Rien n'est écarté : la piste a changé depuis ton affichage ; relis-la, puis reclique."
const DROP_UNWRITTEN = "◆ Rien n'est écarté : la liste d'attente n'a pas pu s'écrire ; reclique dans un instant."
const DROP_DONE = (id: string): string => `✕ Piste écartée : ${neutralLine(id)}.`

/**
 * Un clic de la question. Pendant un tour du COO, rien ne change et le toast le dit. Le siège perdu referme la question.
 * « Écarter » l'ouvre sur une piste encore « pas encore validée » dans la liste relue, au nombre de textes que montrait
 * le dessin cliqué (une autre question se referme) ; une piste d'un autre état, ou dont le texte a changé depuis le
 * dessin, n'ouvre rien. « Annuler » la referme. « Confirmer » ne vaut que pour la piste que
 * la question nomme (un dessin périmé ne fait rien) : il prend la question aussitôt, avant toute attente, et un seul est
 * en vol ; il relit le siège pour l'écriture, écrit l'écart par l'écrivain de la liste, puis prouve l'effet en relisant la
 * liste. Écart prouvé : la question reste fermée et la coche de la piste part ; piste refusée ou siège perdu : fermée ;
 * rien de prouvé sans refus : la question se rouvre (si aucune autre ne s'est ouverte entre-temps), pour un nouveau clic.
 */
export async function pisteDropClick($: any, d: DropDo, deps: DropDeps): Promise<void> {
  try {
    if (deps.isTurnOpen()) return void $.ui.toast(TURN_OPEN)
    if (d.kind === 'piste-drop-confirm') {
      // Pris avant toute attente : un clic qui rouvre la question sur une autre piste pendant ce « Confirmer » ne change pas ce qu'il écarte.
      const asked = dropAsk
      if (isConfirming || asked === null || asked.piste !== d.piste) return
      closeDropAsk()
      const gen = askGen
      isConfirming = true
      try {
        const refusal = await deps.seatRefusal()
        if (refusal !== null) return void $.ui.toast(refusal)
        if (!(await deps.mayWrite())) return void $.ui.toast(DROP_SEAT)
        let refused = false
        await deps.writeList((list, now) => {
          const out = dropPistes(list, [{ id: asked.piste, texts: asked.texts, reason: CLICK_DROP_REASON }], now)
          refused = out.refused.length > 0
          return out.list
        })
        if (refused) return void $.ui.toast(DROP_CHANGED)
        const after = await deps.rereadList()
        const piste = after?.pistes.map(soundPiste).find(p => p?.id === asked.piste)
        if (piste && piste.state === 'dropped' && sameReason(piste.reason, CLICK_DROP_REASON)) {
          deps.ticks.delete(asked.piste)
          return void $.ui.toast(DROP_DONE(asked.piste))
        }
        // Rien de prouvé, sans refus : « Confirmer » se reclique.
        if (gen === askGen && dropAsk === null) dropAsk = asked
        return void $.ui.toast(DROP_UNWRITTEN)
      } finally {
        isConfirming = false
      }
    }
    const refusal = await deps.seatRefusal()
    if (refusal !== null) {
      closeDropAsk()
      return void $.ui.toast(refusal)
    }
    closeDropAsk()
    if (d.kind === 'piste-drop-cancel') return
    // Le texte retenu est celui que montrait le dessin cliqué (`d.texts`), encore celui de la liste relue.
    const piste = deps.shownPistes()?.find(p => p.id === d.piste)
    if (piste && piste.state === 'pending' && piste.history.length === d.texts) dropAsk = { piste: piste.id, texts: d.texts }
  } finally {
    $.ui.invalidate('ui.render')
  }
}
