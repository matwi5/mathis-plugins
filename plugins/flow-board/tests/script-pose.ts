// Le script de lancement dans les tests de la demande de lancement d'un groupe. Le mod pose le chemin de son script
// d'après son propre dossier : dans un test, celui de la copie du plugin qui tourne, que ce fichier retrouve de même.
// Quand ce chemin ne s'écrit pas tel quel dans une commande (un dépôt cloné sous un dossier à espace, à accent ou à
// « ~ »), la demande prend la commande `claude --bg` directe : `IS_PLAIN` dit aux tests laquelle des deux attendre.

import { isPlainPath } from '../hooks/approbation.ts'
import { isLaunchScriptPath } from '../hooks/closing.ts'

/** Le chemin que le mod pose pour son script de lancement. */
export const POSED = `${decodeURIComponent(new URL('..', (import.meta as unknown as { url: string }).url).pathname).replace(/\/$/, '').replace(/^\/([A-Za-z]:\/)/, '$1')}/scripts/lancer-worker.mjs`

/** Ce chemin s'écrit tel quel dans une commande : la demande d'un groupe donne la commande du script. */
export const IS_PLAIN = isLaunchScriptPath(POSED) && isPlainPath(POSED)

/** Le fichier d'ajout d'un brief : à côté de lui, `flow-board-ajout-` à la place de `flow-board-brief-`. */
export const additionOf = (brief: string): string => brief.replace('/flow-board-brief-', '/flow-board-ajout-')

/** Ce que la demande écrit pour un groupe dans sa liste : sa commande entière quand le script sert, sinon le chemin cité de son brief. */
export const listed = (group: string, brief: string, isFable = false): string =>
  IS_PLAIN ? `groupe ${group}${isFable ? ' (brief Fable)' : ''} : node ${POSED} ${brief} --ajout ${additionOf(brief)}` : `${isFable ? 'brief Fable' : 'brief'} du groupe ${group} : '${brief}'`

/** Le titre de cette liste. */
export const LIST_HEAD = IS_PLAIN
  ? "Commandes de lancement écrites par flow-board (une par groupe, à lancer telle quelle, son fichier d'ajout écrit d'abord)"
  : 'Briefs écrits par flow-board (un par groupe, à passer tels quels)'

/** La ligne d'un groupe dans cette liste, quel que soit son brief. */
export const LISTED_FORM = (group: string): RegExp =>
  IS_PLAIN
    ? new RegExp(`(: |; )groupe ${group} : node \\S+/scripts/lancer-worker\\.mjs \\S+/flow-board-brief-\\S+-${group}-\\d+\\.md --ajout \\S+/flow-board-ajout-\\S+-${group}-\\d+\\.md`)
    : new RegExp(`(: |; )brief du groupe ${group} : '[^']+flow-board-brief-[^']+-${group}-\\d+\\.md'`)

/** Ce que les textes d'effort disent de la fiche : le script passe le modèle et l'effort. */
export const BY_CARD = "que le script de lancement passe lui-même d'après la fiche du groupe (à écrire toi-même seulement dans une commande claude --bg directe)"

/** Les mots de la voie de l'app, qu'aucune demande de lancement d'un groupe ne porte plus. */
export const APP_WORDS: readonly string[] = ['start_session', 'use_worktree', 'branch_name', "Dans l'app Desktop", 'Dans le CLI', "redescendre l'effort", 'arrête-toi avant de lancer']
