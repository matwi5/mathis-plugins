// La lecture et la seule écriture du fichier de la déclaration « Livrer sans dépôt distant » d'un projet (sa forme :
// `no-remote-setting.ts`). Un fichier par projet et par poste, à côté de celui du mode par défaut des missions : même
// dossier personnel (l'ordre de `securityHome`), même racine du dépôt principal (la même dans un worktree), sans la casse, et son
// propre suffixe ; aucune valeur lue dans un fichier n'entre dans ce chemin. Jamais `$.store`. Un seul écrivain :
// `setNoRemote`, à la file dans le processus, appelé par le seul clic de la case de la page « Réglages ». Aucune commande git.

import { normRoot } from './basics.ts'
import { noRemoteRecord, noRemoteStateOf, parseNoRemote, type NoRemoteRead, type NoRemoteState, type NoRemoteStored } from './no-remote-setting.ts'
import { isSettingMissing } from './relais-choix.ts'
import { coordinationName, mainRepoRoot } from './siege-coo.ts'
import type { RemoteState } from '../types'

/** La racine comme clé, sans la casse (comme celle des autres réglages du projet). */
const rootKey = (root: string): string => normRoot(root).toLowerCase()

/** Le fichier de la déclaration d'un projet, sous `<dossier>/flow-board/coordination/`. */
export const noRemotePath = (dir: string, root: string): string => `${dir}/flow-board/coordination/${coordinationName(rootKey(root))}.livraison-sans-distant.json`

/**
 * Le dossier `.claude` personnel, comme `securityHome` (`USERPROFILE` puis `HOME`), à une chose près : une variable qui lève
 * lève ici aussi, au lieu de laisser la place à l'autre, dont le dossier peut porter une autre déclaration. null : aucune
 * n'est posée.
 */
async function homeDir($: any): Promise<string | null> {
  const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
  const home = clean(await $.env.get('USERPROFILE')) || clean(await $.env.get('HOME'))
  const dir = home.replace(/\\/g, '/').replace(/\/+$/, '')
  return dir === '' ? null : `${dir}/.claude`
}

/**
 * La déclaration lue à l'instant, avec la racine qui la porte et son fichier, que porte seulement une lecture qui a pu lire
 * ou dire absent ce fichier (`never`, `read`, ou `unread` hors forme). Jamais d'écriture, jamais de valeur gardée d'un appel
 * à l'autre ; une lecture qui lève (le fichier, le dépôt que dit le moteur, `HOME` ou `USERPROFILE`) ne remonte jamais :
 * elle vaut illisible, donc décochée, et, à la différence d'un texte hors forme, elle fait attendre les déclarations des
 * managers (`isBoxesDueNow`). Hors git, ou ni `HOME` ni `USERPROFILE` posés : « sans endroit ».
 */
export async function loadNoRemote($: any): Promise<NoRemoteRead & { root?: string; path?: string }> {
  try {
    const root = await mainRepoRoot($)
    if (root === 'error') return { state: 'unread', why: 'read' }
    if (root === null) return { state: 'nowhere' }
    const dir = await homeDir($)
    if (dir === null) return { state: 'nowhere' }
    const path = noRemotePath(dir, root)
    let stored: NoRemoteStored
    try {
      stored = { kind: 'text', text: String(await $.fs.read(path)) }
    } catch {
      // Seule une absence que confirme la liste du dossier vaut « jamais réglé » ; sinon, une lecture ratée.
      if (!(await isSettingMissing($, dir, path))) return { state: 'unread', why: 'read', root }
      stored = { kind: 'absent' }
    }
    return { ...parseNoRemote(stored, other => rootKey(other) === rootKey(root)), root, path }
  } catch {
    return { state: 'unread', why: 'read' }
  }
}

/**
 * L'état de la déclaration relu à l'instant (sans le texte d'un fichier hors forme). Une écriture en cours dans ce processus
 * finit d'abord : un fichier en train de s'écrire se lirait hors forme, donc décoché. L'écrivain, lui, lit par `loadNoRemote`.
 */
export async function noRemoteNow($: any): Promise<NoRemoteState> {
  await noRemoteChain
  return noRemoteStateOf(await loadNoRemote($))
}

/**
 * Les déclarations des managers sont-elles à recopier sans attendre une livraison, d'après la mesure du dépôt distant
 * (`remoteState`) ? Oui dans un projet qui ne peut pas livrer : « sans git », ou « sans distant » sans que la case « Livrer
 * sans dépôt distant » soit cochée (décochée, jamais réglée, hors forme ou sans endroit). Non quand elle est cochée : le
 * projet livre, et elles attendent l'étape « rangement ». Une mesure pas encore lue, ou une lecture ratée de la déclaration,
 * les fait attendre. La déclaration n'est lue que « sans distant », à chaque appel.
 */
export async function isBoxesDueNow($: any, remote: RemoteState): Promise<boolean> {
  if (remote !== 'none') return remote === 'no-git'
  const state = await noRemoteNow($)
  return state !== 'on' && state !== 'unread-read'
}

/**
 * Comment ce projet livre, d'après la mesure du dépôt distant (`remoteState`) et la déclaration, lue « sans distant » seulement, à
 * chaque appel : `usual`, comme toujours (« distant », ou « pas lu », qui ne dit pas que le distant manque) ; `declared`, sans
 * distant, la case « Livrer sans dépôt distant » lue cochée ; `by-hand`, sans distant et tout autre état de la case, lecture
 * ratée comprise ; `no-git`, hors de tout dépôt. Aucune commande git.
 */
export type DeliveryWay = 'usual' | 'declared' | 'by-hand' | 'no-git'
export async function deliveryWayNow($: any, remote: RemoteState): Promise<DeliveryWay> {
  if (remote !== 'none') return remote === 'no-git' ? 'no-git' : 'usual'
  return (await noRemoteNow($)) === 'on' ? 'declared' : 'by-hand'
}

/**
 * Ce que rend un clic : `isWritten`, le fichier a été réécrit ; `read`, l'état relu après une écriture, réussie ou non, ou
 * juste avant elle quand le fichier a changé depuis la première lecture (rien d'écrit), sinon celui lu avant (rien d'écrit,
 * ou seule la copie `.illisible` tentée) ; une relecture qui lève ne rend jamais un « illisible » que le disque ne porte
 * pas : l'état lu avant, ou, après une écriture réussie, ce qui vient d'être écrit ; `isSeatLost`, la garde a refusé juste
 * avant une écriture : le fichier n'est pas écrit ; `isSame`, la première lecture portait déjà la valeur visée.
 */
export type NoRemoteWrite = { isWritten: boolean; read: NoRemoteRead; isSeatLost?: true; isSame?: true }

/** L'état seul, sans la racine ni le chemin de la lecture sur le disque. */
const bare = (r: NoRemoteRead & { root?: string; path?: string }): NoRemoteRead => {
  const { root: _root, path: _path, ...rest } = r
  return rest as NoRemoteRead
}

/** L'empreinte d'une lecture : son état, sa valeur et ses champs inconnus, ou son texte hors forme, ou sa raison. */
const readPrint = (r: NoRemoteRead): string => JSON.stringify(r.state === 'read' ? [r.state, r.isOn, r.extra] : r.state === 'unread' ? [r.state, r.why === 'form' ? r.text : r.why] : [r.state])

/** Les écritures de la déclaration, une à la fois dans ce processus. */
let noRemoteChain: Promise<unknown> = Promise.resolve()

/**
 * Le seul écrivain du fichier de la déclaration, sur le modèle de celui du mode par défaut : relit le fichier, y pose la
 * valeur visée (champs inconnus du code gardés, version, racine et date réécrites), un seul essai, puis relit et rend l'état
 * relu. Décocher écrit la valeur fausse : le fichier reste. Une lecture qui lève, un projet sans endroit où la garder
 * n'écrivent rien, pas même une copie ; une valeur déjà gardée ne s'écrit pas ; un texte hors forme est d'abord copié en
 * `.illisible-<date>` (jamais effacé ; un nom pris reçoit un suffixe `-2` à `-20`, au-delà rien n'est écrit), puis remplacé.
 * Avant l'écriture, le fichier se relit : changé depuis la première lecture, ou plus au même endroit, rien ne s'écrit et
 * l'état relu revient. Puis `mayWrite`, le dernier geste avant chaque écriture (copie comprise), dit si cette discussion tient
 * encore le siège du COO : sinon rien n'est écrit. Limites, celles des réglages voisins : l'écriture n'est ni conditionnelle
 * (`ifVersion`) ni faite en un coup ; un autre processus qui a passé sa garde juste avant de perdre le siège peut encore écrire
 * entre la relecture et l'écriture, et une écriture qui lève en route (disque plein) peut laisser un texte vide ou coupé,
 * relu hors forme, donc décoché.
 */
export function setNoRemote($: any, isOn: boolean, mayWrite: () => Promise<boolean>): Promise<NoRemoteWrite> {
  const run = async (): Promise<NoRemoteWrite> => {
    const loaded = await loadNoRemote($)
    const { root, path } = loaded
    if (root === undefined || path === undefined || loaded.state === 'nowhere' || (loaded.state === 'unread' && loaded.why !== 'form')) return { isWritten: false, read: bare(loaded) }
    if (loaded.state === 'read' && loaded.isOn === isOn) return { isWritten: false, isSame: true, read: bare(loaded) }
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
    const isBlind = (r: NoRemoteRead): boolean => (r.state === 'unread' && r.why !== 'form') || r.state === 'nowhere'
    const kept = (r: NoRemoteRead): NoRemoteRead => (isBlind(r) ? bare(loaded) : bare(r))
    try {
      // Le fichier relu juste avant d'écrire : changé depuis la première lecture (une écriture d'une autre discussion
      // entre-temps), rien ne s'écrit, et l'état relu revient à l'appelant.
      const again = await loadNoRemote($)
      if (isBlind(again) || again.path !== path || readPrint(bare(again)) !== readPrint(bare(loaded))) return { isWritten: false, read: kept(again) }
      if (!(await mayWrite())) return { isWritten: false, read: bare(loaded), isSeatLost: true }
      await $.fs.write(path, JSON.stringify(noRemoteRecord(normRoot(root), isOn, extra, now)))
    } catch {
      return { isWritten: false, read: kept(await loadNoRemote($)) }
    }
    // Écrit : une relecture qui lève ne dit pas le disque, qui porte ce qui vient d'être écrit (jamais un faux « non enregistré »).
    const after = await loadNoRemote($)
    return { isWritten: true, read: isBlind(after) ? { state: 'read', isOn, extra } : bare(after) }
  }
  const next = noRemoteChain.then(run, run)
  noRemoteChain = next.catch(() => undefined)
  return next
}

/** Le refus d'un clic sans le siège, celui des autres boutons du COO. */
const SEAT_LOST = '◆ Cette discussion ne tient plus le siège du COO : rien n’est fait.'

/**
 * Ce que dit un clic, d'après ce qu'a rendu l'écrivain (textes validés par la personne) : rien quand la case est dans l'état
 * visé ; siège perdu, le refus habituel ; sinon l'état relu, où tout ce qui n'est pas lu « cochée » vaut décochée. Une
 * lecture ratée ne dit pas le disque : c'est alors l'inverse du visé, l'état que la case montrait au clic, comme aux cases
 * d'autonomie. Limite : faux si le fichier a changé depuis cet affichage ; la vue redessinée dit l'état lu.
 */
const noRemoteClickText = (isOn: boolean, out: NoRemoteWrite): string | null => {
  if (out.isSeatLost) return SEAT_LOST
  if (out.read.state === 'read' && out.read.isOn === isOn) return null
  const state = noRemoteStateOf(out.read)
  return `Réglage non enregistré : la case « Livrer sans dépôt distant » reste ${state === 'on' || (state === 'unread-read' && !isOn) ? 'cochée' : 'décochée'}.`
}

/**
 * Le clic de la case « Livrer sans dépôt distant » de la page « Réglages », appelé par `cooDo` avant sa garde de tour : il
 * vaut pendant un tour, sans confirmation, et pose l'état visé, jamais « inverser ». Le siège se relit d'abord
 * (`seatRefusal` rend le toast du refus, ou null), puis au dernier geste avant chaque écriture (`mayWrite`). La vue se
 * redessine après chaque clic. Rien n'est gardé en mémoire.
 */
export async function noRemoteClick($: any, isOn: boolean, seatRefusal: () => Promise<string | null>, mayWrite: () => Promise<boolean>): Promise<void> {
  try {
    const refusal = await seatRefusal()
    if (refusal !== null) return void $.ui.toast(refusal)
    const text = noRemoteClickText(isOn, await setNoRemote($, isOn, mayWrite))
    if (text !== null) $.ui.toast(text)
  } finally {
    $.ui.invalidate('ui.render')
  }
}
