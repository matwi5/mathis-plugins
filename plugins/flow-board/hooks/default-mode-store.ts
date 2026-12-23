// La lecture et la seule écriture du fichier du mode par défaut des missions d'un projet (sa forme :
// `default-mode-setting.ts`). Un fichier par projet et par poste, à côté de celui des cases d'autonomie : même dossier
// personnel (`securityHome`), même racine du dépôt principal (la même dans un worktree), sans la casse, et son propre
// suffixe ; aucune valeur lue dans un fichier n'entre dans ce chemin. Jamais `$.store`. Un seul écrivain :
// `setDefaultMode`, à la file dans le processus, appelé par le seul clic de la page « Réglages ». Hors de
// `register.tsx`, que le moteur ne lit plus au-delà de 1 Mio.

import type { Board } from '../types'
import { activeRun, normRoot } from './basics.ts'
import { defaultModeRecord, defaultModeStateOf, isAutoButtonLead, isHandOpenedNeverAuto, parseDefaultMode, type DefaultMode, type DefaultModeRead, type DefaultModeState, type DefaultModeStored } from './default-mode-setting.ts'
import { isSettingMissing } from './relais-choix.ts'
import { coordinationName, mainRepoRoot, securityHome } from './siege-coo.ts'

/** La racine comme clé, sans la casse (comme celle des cases et du réglage de la revue de sécurité). */
const rootKey = (root: string): string => normRoot(root).toLowerCase()

/** Le fichier du mode par défaut d'un projet, sous `<dossier>/flow-board/coordination/`, nommé comme celui des cases. */
export const defaultModePath = (dir: string, root: string): string => `${dir}/flow-board/coordination/${coordinationName(rootKey(root))}.mode-par-defaut.json`

/**
 * Le réglage lu à l'instant, avec la racine qui le porte et son fichier, que porte seulement une lecture qui a pu lire ou
 * dire absent ce fichier (`never`, `read`, ou `unread` hors forme) ; une lecture ratée n'a pas de fichier, ni de racine
 * quand le moteur ne la dit pas ; « sans endroit » (projet hors git, dossier personnel introuvable, y compris quand la
 * lecture de `HOME` ou de `USERPROFILE` lève, que `securityHome` rend comme une absence) n'en a pas non plus. Jamais
 * d'écriture, jamais de valeur gardée d'un appel à l'autre ; toute autre lecture qui lève (le fichier, le dépôt que dit
 * le moteur) ne remonte jamais : elle vaut illisible, donc manuel.
 */
export async function loadDefaultMode($: any): Promise<DefaultModeRead & { root?: string; path?: string }> {
  try {
    const root = await mainRepoRoot($)
    if (root === 'error') return { state: 'unread', why: 'read' }
    if (root === null) return { state: 'nowhere' }
    const dir = await securityHome($)
    if (dir === null) return { state: 'nowhere' }
    const path = defaultModePath(dir, root)
    let stored: DefaultModeStored
    try {
      stored = { kind: 'text', text: String(await $.fs.read(path)) }
    } catch {
      // Seule une absence que confirme la liste du dossier vaut « pas encore choisi » ; sinon, une lecture ratée.
      if (!(await isSettingMissing($, dir, path))) return { state: 'unread', why: 'read', root }
      stored = { kind: 'absent' }
    }
    return { ...parseDefaultMode(stored, other => rootKey(other) === rootKey(root)), root, path }
  } catch {
    return { state: 'unread', why: 'read' }
  }
}

/**
 * Ce que rend un clic : `isWritten`, le fichier a été réécrit ; `read`, l'état relu après une écriture du fichier, réussie
 * ou non, ou l'état relu juste avant l'écriture quand le fichier a changé depuis la première lecture (rien d'écrit), sinon
 * celui lu avant (rien d'écrit, ou seule la copie `.illisible` tentée) ; une relecture qui lève ne rend jamais un
 * « illisible » que le disque ne porte pas : l'état lu avant, ou, après une écriture réussie, ce qui vient d'être écrit ;
 * `isSeatLost`, la garde a refusé juste avant une écriture : le fichier n'est pas écrit ; `isSame`, la première lecture
 * portait déjà le mode visé (un clic sur le bouton déjà choisi, dont rien n'est dit), distinct d'un fichier passé au mode
 * visé par une autre écriture entre la lecture et l'écriture.
 */
export type DefaultModeWrite = { isWritten: boolean; read: DefaultModeRead; isSeatLost?: true; isSame?: true }

/** L'état seul, sans la racine ni le chemin de la lecture sur le disque. */
const bare = (r: DefaultModeRead & { root?: string; path?: string }): DefaultModeRead => {
  const { root: _root, path: _path, ...rest } = r
  return rest as DefaultModeRead
}

/** L'empreinte d'une lecture : son état, son mode et ses champs inconnus, ou son texte hors forme, ou sa raison. */
const readPrint = (r: DefaultModeRead): string => JSON.stringify(r.state === 'read' ? [r.state, r.mode, r.extra] : r.state === 'unread' ? [r.state, r.why === 'form' ? r.text : r.why] : [r.state])

/** Les écritures du mode par défaut, une à la fois dans ce processus. */
let defaultModeChain: Promise<unknown> = Promise.resolve()

/**
 * Le seul écrivain du fichier du mode par défaut : relit le fichier, y pose `to` (champs inconnus du code gardés, version,
 * racine et date réécrites), un seul essai, puis relit et rend l'état relu (une relecture qui lève après une écriture
 * réussie rend ce qui vient d'être écrit). Une lecture qui lève, un projet sans endroit où garder le réglage n'écrivent
 * rien, pas même une copie ; un mode déjà gardé dans un fichier en forme ne s'écrit pas ; un texte hors forme est d'abord
 * copié en `.illisible-<date>` (jamais effacé ; un nom pris reçoit un suffixe `-2` à `-20`, au-delà rien n'est écrit),
 * puis remplacé. Avant l'écriture du fichier, il se relit : changé depuis la première lecture (une écriture d'une autre
 * discussion), rien ne s'écrit et l'état relu revient. Puis `mayWrite`, le dernier geste avant chaque écriture (copie
 * comprise), dit si cette discussion tient encore le siège du COO : sinon rien n'est écrit (un seul écrivain à la fois).
 * Ces relectures réduisent la fenêtre d'une écriture croisée sans la fermer : le moteur n'offre pas d'écriture
 * conditionnelle, et un autre processus qui a passé sa garde juste avant de perdre le siège peut encore écrire entre la
 * relecture et l'écriture. Une écriture qui lève a pu écrire sa tête : l'état se relit alors. L'appelant compare l'état
 * rendu au mode visé : un écart se dit à la personne. N'allume jamais l'auto d'aucune mission : il n'écrit que ce fichier.
 */
export function setDefaultMode($: any, to: DefaultMode, mayWrite: () => Promise<boolean>): Promise<DefaultModeWrite> {
  const run = async (): Promise<DefaultModeWrite> => {
    const loaded = await loadDefaultMode($)
    const { root, path } = loaded
    if (root === undefined || path === undefined || loaded.state === 'nowhere' || (loaded.state === 'unread' && loaded.why !== 'form')) return { isWritten: false, read: bare(loaded) }
    if (loaded.state === 'read' && loaded.mode === to) return { isWritten: false, isSame: true, read: bare(loaded) }
    let now: number
    try {
      now = Number(await $.clock.now())
      if (loaded.state === 'unread') {
        // Une copie déjà là sous ce nom (même milliseconde) n'est jamais écrasée : un suffixe la distingue.
        let aside = `${path}.illisible-${now}`
        for (let n = 2; await $.fs.exists(aside); n++) {
          if (n > 20) return { isWritten: false, read: bare(loaded) }
          aside = `${path}.illisible-${now}-${n}`
        }
        // La garde du siège, le dernier geste avant la copie.
        if (!(await mayWrite())) return { isWritten: false, read: bare(loaded), isSeatLost: true }
        await $.fs.write(aside, loaded.text)
      }
    } catch {
      return { isWritten: false, read: bare(loaded) }
    }
    const extra = loaded.state === 'read' || loaded.state === 'never' ? loaded.extra : {}
    // Une relecture qui lève ne dit pas le disque, ni une relecture qui ne trouve plus d'endroit (le dossier personnel
    // disparu entre deux lectures) : l'état lu avant tient lieu d'état gardé.
    const isBlind = (r: DefaultModeRead): boolean => (r.state === 'unread' && r.why !== 'form') || r.state === 'nowhere'
    const kept = (r: DefaultModeRead): DefaultModeRead => (isBlind(r) ? bare(loaded) : bare(r))
    try {
      // Le fichier relu juste avant d'écrire : changé depuis la première lecture (une écriture d'une autre discussion
      // entre-temps), rien ne s'écrit, et l'état relu revient à l'appelant.
      const again = await loadDefaultMode($)
      if (isBlind(again) || readPrint(bare(again)) !== readPrint(bare(loaded))) return { isWritten: false, read: kept(again) }
      if (!(await mayWrite())) return { isWritten: false, read: bare(loaded), isSeatLost: true }
      await $.fs.write(path, JSON.stringify(defaultModeRecord(normRoot(root), to, extra, now)))
    } catch {
      return { isWritten: false, read: kept(await loadDefaultMode($)) }
    }
    // Écrit : une relecture qui lève ne dit pas le disque, qui porte ce qui vient d'être écrit (jamais un faux « non enregistré »).
    const after = await loadDefaultMode($)
    return { isWritten: true, read: isBlind(after) ? { state: 'read', mode: to, extra } : bare(after) }
  }
  const next = defaultModeChain.then(run, run)
  defaultModeChain = next.catch(() => undefined)
  return next
}

/** L'état du réglage relu à l'instant, pour le relevé du COO et les vues (sans le texte d'un fichier hors forme). */
export async function defaultModeNow($: any): Promise<DefaultModeState> {
  return defaultModeStateOf(await loadDefaultMode($))
}

/**
 * Le bouton « ⚡ Auto » de la mission active de cette discussion est-il coloré ? Le fichier n'est relu que pour une mission
 * ouverte à la main dont l'auto n'a jamais été allumé (`isHandOpenedNeverAuto`) : toute autre mission, ou pas de mission,
 * ne le lit pas et rend faux. Jamais d'écriture.
 */
export async function autoLeadNow($: any, board: Board | null): Promise<boolean> {
  const run = activeRun(board)
  if (run === null || !isHandOpenedNeverAuto(run)) return false
  return isAutoButtonLead(await defaultModeNow($), run)
}

/** Le refus d'un clic sans le siège, celui des autres boutons du COO. */
export const SEAT_LOST = '◆ Cette discussion ne tient plus le siège du COO : rien n’est fait.'

/** Le nom d'un mode dans les messages. */
const MODE_FR: Record<DefaultMode, string> = { auto: 'auto', manual: 'manuel' }

/**
 * Ce que dit un clic, d'après ce qu'a rendu l'écrivain (textes validés par la personne) : rien pour le bouton déjà
 * choisi ; le message de succès quand l'état rendu est le mode visé, écrit par ce clic ou par une autre écriture entre-temps ;
 * sinon ce qui empêche ou ce qui reste. Null : aucun message.
 */
export const defaultModeClickText = (to: DefaultMode, out: DefaultModeWrite): string | null => {
  if (out.isSeatLost) return SEAT_LOST
  if (out.isSame) return null
  const r = out.read
  if (r.state === 'read' && r.mode === to) return `Mode par défaut : ${MODE_FR[to]}, pour ce projet, sur ce poste.`
  if (r.state === 'nowhere') return 'Ce projet n’a pas d’endroit où garder ce réglage.'
  if (r.state === 'unread' && r.why === 'read') return 'Le mode par défaut ne se lit pas : rien n’est changé, réessaie.'
  if (r.state === 'read') return `Réglage non enregistré : le mode par défaut reste ${MODE_FR[r.mode]}.`
  if (r.state === 'never') return 'Réglage non enregistré : le mode par défaut n’est pas choisi.'
  return 'Réglage non enregistré : le mode par défaut est illisible.'
}

/**
 * Le clic d'un des deux boutons « Auto » et « Manuel » de la page « Réglages », appelé par `cooDo` avant sa garde de tour :
 * il vaut pendant un tour, sans confirmation. Le siège se relit d'abord (`seatRefusal` rend le toast du refus, ou null),
 * puis au dernier geste avant chaque écriture (`mayWrite`) ; l'écrivain fait le reste, et son état rendu décide du message.
 * La vue se redessine après chaque clic. Rien n'est gardé en mémoire.
 */
export async function defaultModeClick($: any, to: DefaultMode, seatRefusal: () => Promise<string | null>, mayWrite: () => Promise<boolean>): Promise<void> {
  try {
    const refusal = await seatRefusal()
    if (refusal !== null) return void $.ui.toast(refusal)
    const text = defaultModeClickText(to, await setDefaultMode($, to, mayWrite))
    if (text !== null) $.ui.toast(text)
  } finally {
    $.ui.invalidate('ui.render')
  }
}
