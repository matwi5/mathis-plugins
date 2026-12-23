// Les rôles que Claude applique lui-même (revues, spécialistes, relance conseillée) : la note du réglage, jointe à chaque
// message et redite par la réponse de l'outil flow quand elle change, et le remplissage du modèle et de l'effort qu'un appel
// de l'outil Agent ne donne pas. Invariant : « Le remplissage ne change jamais un modèle ni un effort que l'appel donne
// déjà, ne pose jamais qu'une constante des listes fermées rendue par le lecteur du réglage, et ne remplit rien pour un
// appel hors de sa table fermée. » D'où : rien de l'appel ne sort d'ici, il ne sert qu'à choisir une ligne de la table.

import { atom, read, update } from 'claude-code'

import type { Board } from '../types'
import { activeRun } from './basics.ts'
import { DEFAULT_ROLES, FABLE_MODEL, modelName, type RoleSettings } from './effort.ts'
import { REVIEWS, ROLES, SPECIALISTS, type Role, type RoleId, type RoleValue } from './roles.ts'
import { rolesNow } from './roles-store.ts'

/** Un rôle que Claude applique lui-même, d'après la note : une revue, un spécialiste, la relance conseillée. */
const isClaudeRole = (role: Role): boolean => role.section === REVIEWS || role.section === SPECIALISTS || role.id === 'relance-bug'

/** La valeur d'un rôle, en mots : « Opus high », « high au moins », « ↗ Fable ». */
const valueWords = (value: RoleValue): string => {
  if ('choice' in value) return value.choice === FABLE_MODEL ? '↗ Fable' : `↗ ${value.choice}`
  return 'model' in value ? `${modelName(value.model)} ${value.effort}` : `${value.effort} au moins`
}

const label = (id: RoleId): string => ROLES.find(role => role.id === id)!.label

/** Les spécialistes qu'aucun appel ne fait reconnaître : Claude passe leurs valeurs lui-même. */
const PASSED_BY_CLAUDE = ['implementation', 'implementation-difficile', 'explorateur-liens', 'consultant-sonnet'] as const satisfies readonly RoleId[]

/** Les revues que Claude lance par `/code-review`, au modèle de la session ; leurs valeurs se passent à l'appel quand elles partent dans un spécialiste. */
const CODE_REVIEWS = ['passe-bogues', 'revue-groupe'] as const satisfies readonly RoleId[]

const quoted = (ids: readonly RoleId[]): string => ids.map(id => `« ${label(id)} »`).join(', ')

/**
 * La note du réglage : chaque rôle que Claude applique lui-même et sa valeur, en entier (`isWhole`, une discussion qui
 * porte une mission ou une délégation) ; ailleurs, les seuls rôles qui s'écartent du défaut, et null sans écart. Des textes
 * fixes et des constantes des listes fermées seulement.
 */
export const rolesNote = (roles: RoleSettings, isWhole: boolean): string | null => {
  const words = (role: Role): string => valueWords(roles[role.id].value)
  const said = ROLES.filter(role => isClaudeRole(role) && (isWhole || words(role) !== valueWords(DEFAULT_ROLES[role.id].value)))
  if (said.length === 0) return null
  const rest = isWhole ? '' : ' ; les autres rôles sont à leur défaut'
  return (
    'flow-board : le modèle et l\'effort des rôles que tu appliques toi-même, tels que réglés à cet instant dans la page « Réglages ». ' +
    'Pour ces rôles, cette note l\'emporte sur toute valeur qu\'une règle, une procédure ou une consigne nomme, et sur toute note d\'avant. ' +
    `${said.map(role => `${role.label} : ${words(role)}`).join(' ; ')}${rest}. ` +
    'Un appel de l\'outil Agent sans model ou sans effort reçoit ceux de son rôle dans deux cas seulement : son type est agents:explorer, agents:researcher, agents:consultant ou claude-code-guide ; ou il est general-purpose et sa description entière s\'écrit « Consultant · <objet> », « Standards+Spec · <ticket> », « Spec · <ticket> », « Sécurité · groupe <lettre> », « Sécurité · lot » ou « Fond et forme · <ticket> », ce qui remplace les chevrons n\'ayant que des lettres, des chiffres, des espaces et les signes . , : ( ) - (aucun guillemet). ' +
    `Passe-les toi-même à l'appel, d'après cette note, pour ${quoted(PASSED_BY_CLAUDE)}, comme pour un relecteur ou un consultant lancé sous une autre description. Un agent sans rôle dans cette note garde le modèle et l'effort de son en-tête. ` +
    `/code-review (Claude Code) prend pour niveau l'effort de son rôle et tourne sur le modèle de la session : quand le modèle de ${quoted(CODE_REVIEWS)} est d'une autre famille que celui que nomme ton prompt système, ou que ton mod envoie tes requêtes sur une autre famille que la sienne, confie cette revue à un spécialiste relecteur, en passant à l'appel le modèle et l'effort du rôle.`
  )
}

/** Dite une seule fois, quand la note n'a plus lieu d'être : l'ancienne reste dans le contexte. */
const BACK_TO_DEFAULTS = 'flow-board : les rôles que tu appliques toi-même sont tous revenus à leur défaut ; la note d\'avant sur leur modèle et leur effort ne vaut plus.'

/** Les types de spécialistes qui font reconnaître un rôle, mot pour mot. */
const ROLE_OF_TYPE: ReadonlyMap<unknown, RoleId> = new Map<unknown, RoleId>([
  ['agents:explorer', 'explorateur'],
  ['agents:researcher', 'recherche'],
  ['agents:consultant', 'consultant'],
  ['claude-code-guide', 'guide-claude-code'],
])

/** Les débuts de description qui font reconnaître un rôle : ceux que les consignes font écrire (`REVIEWER_NAMES`). */
const ROLE_OF_START: ReadonlyMap<string, RoleId> = new Map<string, RoleId>([
  ['Consultant', 'consultant'],
  ['Standards+Spec', 'relecteur-ticket'],
  ['Spec', 'relecteur-sensible'],
  ['Sécurité', 'revue-securite'],
  ['Fond et forme', 'relecture-fond-forme'],
])

/** La description entière d'un relecteur ou d'un consultant : un début, « · », puis une portée faite des seuls signes permis. */
const STANDARD_DESCRIPTION = /^([^·]+) · [A-Za-z0-9À-ÖØ-öø-ÿŒœ '’_.,:()+#/·–—-]{1,120}$/

interface AgentCall {
  subagent_type?: unknown
  description?: unknown
  /** Abandonné, et ignoré du moteur : ce champ ne dit pas qu'un appel lance un coéquipier. */
  team_name?: unknown
}

/**
 * Le rôle du spécialiste que lance un appel de l'outil Agent : son type, sinon sa description ; null pour tout autre appel.
 * La description ne joue que pour un `general-purpose` (ou sans type) : le remplissage remplace aussi l'en-tête d'un agent,
 * et un agent d'un autre type garde le sien, comme un fork garde le modèle de son parent. Un appel qui nomme une équipe
 * (`team_name`) n'est pas reconnu. Un coéquipier que rien ne distingue d'un spécialiste (son seul `name`, qu'un relecteur
 * peut porter aussi) suit la table : sous une description de relecteur, il prend le réglage de ce relecteur.
 */
export const roleOfAgentCall = (call: AgentCall): RoleId | null => {
  if (call.team_name !== undefined) return null
  const byType = ROLE_OF_TYPE.get(call.subagent_type)
  if (byType !== undefined) return byType
  if (call.subagent_type !== undefined && call.subagent_type !== 'general-purpose') return null
  const start = typeof call.description === 'string' ? STANDARD_DESCRIPTION.exec(call.description)?.[1] : undefined
  return start === undefined ? null : (ROLE_OF_START.get(start) ?? null)
}

/** L'appel, avec le modèle et l'effort de son rôle dans les champs qu'il ne donne pas ; le même appel quand rien n'est à remplir. */
export async function filledAgentCall<E extends AgentCall & { model?: unknown; effort?: unknown }>($: any, call: E): Promise<E> {
  const id = roleOfAgentCall(call)
  if (id === null || (call.model !== undefined && call.effort !== undefined)) return call
  const { value } = (await rolesNow($))[id]
  if (!('model' in value)) return call
  return { ...call, ...(call.model === undefined ? { model: value.model } : {}), ...(call.effort === undefined ? { effort: value.effort } : {}) }
}

/** Cette discussion porte une mission ou une délégation : la note y est entière. */
export const isRolesNoteWhole = (board: Board | null): boolean => Boolean(board?.delegate) || activeRun(board) !== null

/** La note dite en dernier, encore au contexte : la réponse de l'outil flow ne redit que celle qui a changé. */
let lastSaid: string | null = null

/**
 * Une note a été dite dans cette conversation, et son retour au défaut pas encore : la ligne du retour reste due, même
 * après une compaction (son résumé peut garder les valeurs), un rechargement des plugins ou une reprise. Gardé avec la
 * conversation, que le moteur ramène en arrière avec elle.
 */
const givenAtom = atom({ plugin: 'flow-board', key: 'rolesNoteGiven' } as const, false)

async function isNoteGiven($: any): Promise<boolean> {
  try {
    return (await read($, givenAtom)) === true
  } catch {
    return false
  }
}

async function keepNoteGiven($: any, isGiven: boolean): Promise<void> {
  if ((await isNoteGiven($)) === isGiven) return
  await update($, givenAtom, () => isGiven, { lasts: 'transcript' }).catch(() => undefined)
}

/** Ce qui est à dire maintenant : la note, ou la ligne du retour au défaut quand il n'y en a plus et qu'une a été dite. */
async function toSay($: any, isWhole: boolean): Promise<string | null> {
  return rolesNote(await rolesNow($), isWhole) ?? ((await isNoteGiven($)) ? BACK_TO_DEFAULTS : null)
}

/**
 * Ce que porte le message qui part, compté comme au contexte avant qu'il ne parte : une compaction que l'envoi déclenche
 * joue avant que le moteur ne rende la main, et l'oublie alors après. Un message que le moteur ne prend pas :
 * `forgetRolesNote`. Au tour d'une commande (`isCommand`), ce qu'atteint un contexte joint n'est pas mesuré : rien ne
 * compte comme dit, et la réponse suivante de l'outil flow le redit.
 */
export async function rolesNoteForMessage($: any, isWhole: boolean, isCommand: boolean): Promise<string | null> {
  const said = await toSay($, isWhole)
  lastSaid = isCommand ? null : said
  return said
}

/** Le message est entré avec ce texte : une note dite rend dû son retour au défaut ; la ligne du retour, dite hors d'une commande, le solde. */
export async function rolesNoteEntered($: any, said: string | null, isCommand: boolean): Promise<void> {
  const isBack = said === BACK_TO_DEFAULTS
  if (said !== null && !(isBack && isCommand)) await keepNoteGiven($, !isBack)
}

/** La réponse de l'outil flow, suivie de la note quand elle n'est plus celle dite en dernier (une délégation reçue en plein tour). */
export async function withRolesNote($: any, result: string, isWhole: boolean): Promise<string> {
  const said = await toSay($, isWhole)
  if (said === null || said === lastSaid) return result
  lastSaid = said
  await rolesNoteEntered($, said, false)
  return `${result}\n\n${said}`
}

/** Une compaction, un message refusé ou une autre discussion : la note dite n'est pas au contexte, la prochaine réponse de l'outil flow la redit. */
export const forgetRolesNote = (): void => {
  lastSaid = null
}
