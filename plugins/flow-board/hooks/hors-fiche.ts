// Le modèle et l'effort d'un worker lancé hors fiche : le diagnostic d'un bug et les pistes d'une rétro, que la demande fait
// partir par l'app ou par `claude --bg`, sans fiche de lancement. Invariant : « Une demande de lancement hors fiche ne porte
// jamais d'autre modèle ni d'autre effort qu'une constante des listes fermées rendue par le lecteur du réglage, et ne
// propose jamais de faire partir sur Fable une session qui n'a ni marque ni rôle réglé sur Fable. » D'où : tout modèle et
// tout effort écrits ici sont ceux d'un rôle (`roles.ts`) ; le modèle de la discussion, lu, ne sert qu'à choisir un texte.
//
// Module pur.

import { DEFAULT_ROLES, modelName, type RoleSettings } from './effort.ts'
import type { RoleEffort, RoleModel } from './roles.ts'

/** Ce qu'une demande écrit à la place de `model` et `effort` (l'app) et de `--model` et `--effort` (le terminal), et la consigne qui le dit. */
export type OffCardLaunch = { model: string; effort: string; text: string }

/** L'ordre dans lequel l'app range les modèles : `start_session` ignore, sans le dire, un modèle plus haut que celui de la discussion. */
const APP_ORDER: readonly RoleModel[] = ['haiku', 'sonnet', 'opus', 'fable']

/** Ce modèle est plus haut, pour l'app, que celui de cette discussion (`here`, `$.session.model()`), lu comme elle au nom qu'il contient ; illisible : non. */
const isAboveHere = (model: RoleModel, here: unknown): boolean => {
  const family = typeof here === 'string' ? APP_ORDER.find(m => here.includes(m)) : undefined
  return family !== undefined && APP_ORDER.indexOf(model) > APP_ORDER.indexOf(family)
}

const APP_IGNORES = "la session part sur le modèle de cette discussion (l'app n'en accepte pas de plus haut)"
const ON_FABLE = "rôle réglé sur Fable : la session est demandée sur Fable, sans repli (l'app peut l'ignorer et partir sur le modèle de cette discussion)"
const APP_EFFORT = "Dans l'app, la session ne part jamais à un effort plus haut que celui de cette discussion. "

/** Le worker des pistes d'une rétro : le rôle `retro-pistes`, Fable compris (sans repli : aucun mod ne repasse ses requêtes sur Fable). */
export const itemsLaunch = (roles: RoleSettings, here: unknown): OffCardLaunch => {
  const { model, effort } = roles['retro-pistes'].value
  const note = model === 'fable' ? `Dis-le-moi en lançant : ${ON_FABLE}. ` : isAboveHere(model, here) ? `Dans l'app, ${APP_IGNORES}. ` : ''
  return {
    model,
    effort,
    text: `Modèle et effort de la session : ${modelName(model)} ${effort}, mon réglage du rôle « Worker de rétro ou de pistes » ; ne les change pas. ${note}${APP_EFFORT}`,
  }
}

/**
 * Le worker de diagnostic d'un bug : le rôle `diagnostic` à la première tentative, `diagnostic-2` à la deuxième sur le même
 * bug. Le mod ne sait pas laquelle c'est : la demande porte les deux couples en entier, et Claude dit seulement lequel joue.
 * Un rôle réglé sur Fable part sur son modèle par défaut : la session reprend la mission, et son mod y envoie ses requêtes
 * sur le modèle du rôle `diagnostic` (`leadSetting`), la deuxième tentative comprise ; dit dès que ce modèle n'est pas celui du lancement.
 * L'effort de ce rôle y est un minimum, dit après la limite de l'app, qui ne vaut qu'au départ ; exact sur Fable.
 */
export const bugLaunch = (roles: RoleSettings, here: unknown): OffCardLaunch => {
  const part = (role: 'diagnostic' | 'diagnostic-2'): { model: RoleModel; wanted: RoleModel; effort: RoleEffort } => {
    const { model, effort } = roles[role].value
    return { model: model === 'fable' ? DEFAULT_ROLES[role].value.model : model, wanted: model, effort }
  }
  const first = part('diagnostic')
  const second = part('diagnostic-2')
  const pair = (x: { model: RoleModel; effort: RoleEffort }): string => `<modèle> ${x.model}, <effort> ${x.effort}`
  const above = [first, second].map(x => isAboveHere(x.model, here))
  const ignored = above[0] && above[1] ? `Dans l'app, ${APP_IGNORES}. ` : above[0] || above[1] ? `Dans l'app, à la ${above[0] ? 'première' : 'deuxième'} tentative, ${APP_IGNORES}. ` : ''
  const isRewritten = [first.model, second.model, second.wanted].some(m => m !== first.wanted)
  const rewritten = isRewritten
    ? `Une fois la mission reprise, le tableau de bord de la session envoie ses requêtes sur ${modelName(first.wanted)}, le modèle du rôle « Worker de diagnostic de bug », à la deuxième tentative comme à la première${first.wanted === 'fable' ? `, à l'effort de ce rôle (${first.effort})` : ''}. `
    : ''
  const kept = first.wanted === 'fable' ? '' : `La mission reprise, ses requêtes partent en ${first.effort} au moins, l'effort du rôle « Worker de diagnostic de bug », à la deuxième tentative comme à la première. `
  return {
    model: '<modèle>',
    effort: '<effort>',
    text:
      'Modèle et effort de la session (<modèle>, <effort>) : mon réglage du rôle qui joue, que tu ne changes pas. ' +
      `Première tentative (rôle « Worker de diagnostic de bug ») : ${pair(first)}. ` +
      `Deuxième tentative, quand une session de bug de cette mission a déjà essayé de corriger ce même bug et qu'il est toujours là (rôle « Worker de diagnostic, seconde tentative ») : ${pair(second)} ; son brief donne alors ce que la première a trouvé et essayé. ` +
      'Pas de troisième session après un second échec : on replanifie ensemble ici. Dis-moi en une ligne laquelle des deux tentatives c’est, et pourquoi. ' +
      ignored +
      APP_EFFORT +
      rewritten +
      kept,
  }
}
