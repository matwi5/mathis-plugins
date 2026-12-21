/**
 * La mission d'un worker relue dans le board du dépôt principal : une session lancée dans un worktree a sa propre
 * racine, donc son propre fichier, et la mission de son manager vit dans celui du dépôt principal.
 *
 * Invariant : la délégation d'un worker n'est jamais retirée, et rien n'est décidé pour lui, d'après une copie de la
 * mission que le fichier commun pourrait contredire. Quand ce fichier existe et ne se lit pas (ou ne se lit pas comme
 * le board du dépôt principal), la lecture est « illisible » et rien ne se décide ; la copie de `$.store` ne sert que
 * sans fichier commun (mode `$.store`, ou absence confirmée par la liste de son dossier). Lecture seule : rien n'est
 * jamais écrit dans la mission du dépôt principal (ni versement de l'ancien stockage, que fait `loadStored`).
 */

import type { Run } from '../types'
import { normRoot } from './basics.ts'
import { isSettingMissing } from './relais-choix.ts'
import { claudeHome, isBoardOf, legacyRead, quietly, readSharedTwice, sharedPath } from './socle-session.ts'

/**
 * Les trois issues d'une lecture : `none`, rien à lire (pas dans un worktree, dépôt inconnu, pas de mission nommée) ;
 * `unread`, illisible ; `read`, le board lu, `run` absent quand la mission n'y est pas.
 */
type MainRepoRead = { kind: 'none' } | { kind: 'unread' } | { kind: 'read'; run: Run | undefined }

/** La copie de `$.store` du dépôt principal : lue, elle doit être son board ; absente, aucune mission ; une lecture qui lève, illisible. */
async function fromStore($: any, runId: string, root: string): Promise<MainRepoRead> {
  const legacy = await legacyRead($, root)
  if (!legacy.ok) return { kind: 'unread' }
  if (legacy.value === undefined || legacy.value === null) return { kind: 'read', run: undefined }
  return isBoardOf(legacy.value, root) ? { kind: 'read', run: legacy.value.runs.find(r => r.id === runId) } : { kind: 'unread' }
}

/**
 * La mission `runId` lue dans le board enregistré de la racine `root`, sans rien écrire. Le fichier commun se lit
 * relu une fois (`readSharedTwice`) ; `$.fs.exists` répond faux aussi sur un droit refusé : un fichier n'est absent que
 * si le plus proche dossier listable sous celui de Claude ne porte pas son nom (`isSettingMissing`) : la copie de
 * `$.store` se lit alors, le stockage même ; sinon `absent` (absence non confirmée : la copie ne se lit pas). Une
 * lecture ratée ou une valeur qui n'est pas le board de `root` (`isBoardOf`) : illisible. Mode `$.store` : sa copie.
 */
export async function readRootRun($: any, runId: string, root: string): Promise<MainRepoRead | { kind: 'absent' }> {
  const path = sharedPath($, root)
  // Mode `$.store` : la copie de `$.store` est le stockage même.
  if (path === null) return fromStore($, runId, root)
  const shared = await readSharedTwice($, root)
  if (!shared.ok) return { kind: 'unread' }
  if (shared.value === undefined) {
    let isMissing = false
    await quietly(async () => {
      isMissing = await isSettingMissing($, claudeHome($)!, path)
    })
    return isMissing ? fromStore($, runId, root) : { kind: 'absent' }
  }
  return isBoardOf(shared.value, root) ? { kind: 'read', run: shared.value.runs.find(r => r.id === runId) } : { kind: 'unread' }
}

/**
 * La mission `runId` lue dans le board du dépôt principal, vu depuis une session de racine `here` (`readRootRun`) ;
 * une absence non confirmée du fichier y est illisible.
 */
async function readMainRepoRun($: any, runId: string, here: string): Promise<MainRepoRead> {
  if (runId === '') return { kind: 'none' }
  let root = ''
  await quietly(async () => {
    root = String((await $.session.repo())?.root ?? '')
  })
  if (root === '' || normRoot(root).toLowerCase() === normRoot(here).toLowerCase()) return { kind: 'none' }
  const got = await readRootRun($, runId, root)
  return got.kind === 'absent' ? { kind: 'unread' } : got
}

/** La mission lue, ou rien : une lecture illisible ou sans objet rend la mission inconnue, comme une mission absente. */
export async function mainRepoRun($: any, runId: string, here: string): Promise<Run | undefined> {
  const got = await readMainRepoRun($, runId, here)
  return got.kind === 'read' ? got.run : undefined
}
