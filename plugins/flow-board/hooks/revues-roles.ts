// Ce qu'une consigne de revue dit du modèle et de l'effort : ceux du rôle, lus dans le réglage au moment où elle est
// donnée. Invariant : « Une consigne de revue ne nomme jamais d'autre modèle ni d'autre effort que la constante des listes
// fermées que le lecteur du réglage rend au moment où elle est donnée, et jamais `max`. » D'où : ces fonctions sont les
// seules à écrire une valeur dans un texte de revue, qui est lui-même une fonction du réglage, jamais une constante.
// Aucun import de code : `catalog.ts`, que tous les autres modules lisent, lit celui-ci.

import type { RoleSettings } from './roles.ts'

/** Celles que lance `/code-review` de Claude Code, au modèle de la session. */
type CodeReviewRole = 'passe-bogues' | 'revue-groupe'
/** Les revues, chacune un rôle de la page « Réglages ». */
type ReviewRole = 'relecteur-ticket' | 'relecteur-sensible' | CodeReviewRole | 'relecture-fond-forme' | 'revue-securite'

/** Ce qu'une consigne en anglais fait passer à l'outil Agent : « model opus, effort high ». */
export const reviewAgent = (roles: RoleSettings, id: ReviewRole): string => `model ${roles[id].value.model}, effort ${roles[id].value.effort}`

/** Le même, en français : « modèle opus, effort high ». */
export const reviewAgentFr = (roles: RoleSettings, id: ReviewRole): string => `modèle ${roles[id].value.model}, effort ${roles[id].value.effort}`

/** Le niveau que reçoit `/code-review` de Claude Code pour la passe « bogues » : l'effort du rôle. */
export const bugPassLevel = (roles: RoleSettings): string => roles['passe-bogues'].value.effort

/** Les arguments de la revue d'un groupe : son niveau, l'effort du rôle, puis ses options (`--fix` quand elle applique ses correctifs). */
export const groupReviewLine = (roles: RoleSettings, options: string): string => `${roles['revue-groupe'].value.effort}${options ? ` ${options}` : ''}`

/**
 * `/code-review` tourne sur le modèle de la session qui la lance : une session d'une autre famille que le rôle la confie à
 * un relecteur, au modèle et à l'effort du rôle. Dit sous condition, sans lire le modèle de la session : il peut changer
 * entre la consigne et la revue (`/model`, un worker dont le mod change le modèle). La consigne d'une revue est lue aussi
 * par la revue elle-même : d'où le relecteur qui la fait lui-même, et l'arrêt de la session qui devait la confier et ne peut pas lancer de spécialiste.
 */
export const reviewHandOver = (roles: RoleSettings, id: CodeReviewRole): string =>
  `if you who read this do not run on the ${roles[id].value.model} family (the model your system prompt names), or if your mod sends your requests to a model of another family than that one (a flow-board note, « tes requêtes partent sur … », or the answer to your "delegate" call names it; a change of effort alone does not count), hand this review to a reviewer subagent (Agent tool, general-purpose, ${reviewAgent(roles, id)}, passed explicitly), which launches it itself; the reviewer it is handed to does it itself, without handing it over again; if you should hand it over and cannot launch a subagent, stop and say so, without reviewing on another model`

/**
 * Le même, en français et à la troisième personne : la demande va au manager, qui la transmet au worker ; c'est la famille du
 * worker, qui lance la revue, que la condition juge.
 */
export const reviewHandOverFr = (roles: RoleSettings, id: CodeReviewRole): string =>
  `si cette session ne tourne pas sur la famille ${roles[id].value.model} (le modèle que nomme son prompt système), ou si son mod envoie ses requêtes sur un modèle d'une autre famille que celle-là (une note de flow-board, « tes requêtes partent sur … », ou la réponse à son appel « delegate » le nomme ; un effort seul changé ne compte pas), elle confie cette revue à un spécialiste relecteur (outil Agent, type general-purpose, ${reviewAgentFr(roles, id)}, passés explicitement), qui la lance lui-même ; le relecteur à qui elle est confiée la fait lui-même, sans la confier à nouveau ; une session qui doit la confier et ne peut pas lancer de spécialiste s'arrête et le dit, sans relire sur un autre modèle`
