// La règle d'effort des workers, en un seul endroit : le mod prend le modèle et l'effort de chaque groupe au réglage de
// son rôle de lancement et les écrit sur sa ligne de la demande (Claude n'y juge que le choix de conception restant ;
// Fable vient du bouton « ↗ Fable » ou d'un rôle que la personne a réglé sur Fable),
// et il l'applique lui-même à un manager qui fait le travail d'un worker (un lot sans groupes, un départ `/implement`
// ou `/tdd`, un diagnostic de bug), requête par requête. Un changement de la règle vaut ainsi pour les deux.
// Hors du lancement, le modèle et l'effort de chaque requête du fil principal viennent du réglage du rôle qui joue
// (`roles.ts`, relu à chaque requête) : le siège du COO, imposé (xhigh et max laissés) ; le manager d'une mission à
// groupes, imposé de même de la fin du découpage au début du compte rendu ; un manager en cadrage, en manuel ou quand
// l'auto de la mission envoie de sa discussion, au moins ; toute autre phase d'un manager et un diagnostic, au moins (exact pour un diagnostic sur Fable) ; un
// lot, exact. Un ticket sensible ne compte pas au lancement : pendant un ticket en cours, l'effort est au moins le plus
// haut des planchers qui s'appliquent, ceux d'un ticket sensible, d'un ticket « Jugement : oui » et d'un ticket « Design : oui »
// (`workerTicketEffort` chez un worker, `managerWorkEffort` dans un lot). Le modèle du rôle ne se pose que chez le COO et un
// manager, sur une requête qui nomme le modèle de la session (`leadRequest`), et ni ce modèle ni cet effort ne s'imposent
// quand la personne a tapé le sien (`suspension.ts`), sauf le retour depuis Fable ; un worker de groupe
// garde celui de son lancement.
//
// Module pur.

import type { Board, Run, Ticket } from '../types'
import { activeRun, currentPhase, isDesignTicket, isJudgmentTicket, sameTicket } from './basics.ts'
import { skillsWith } from './catalog.ts'
import { isSafeId } from './closing.ts'
import type { LaunchModel, LaunchSetting } from './fiche-lancement.ts'
import { activeDetour, isCooDiscussion, isFableMark } from './model.ts'
import { relaunchButtons, SECURITY_RELAUNCH } from './relance-conseillee.ts'
import { DEFAULT_ROLES, ROLE_EFFORTS, ROLE_MODELS, withoutFable, type RoleEffort, type RoleModel, type RoleSetting, type RoleSettings } from './roles.ts'

export type { RoleSettings }

export { DEFAULT_ROLES }

/** Un rôle retombé sur son défaut faute de Fable : dit à Claude avec la règle qui l'applique (`sentNote`). */
const fableLack = (setting: RoleSetting): { isFableLacking?: true } => (setting.from === 'fableOff' ? { isFableLacking: true } : {})

/** Les dossiers qui regroupent des paquets : sous eux, un module est le paquet (`plugins/flow-board`). */
const PACKAGE_ROOTS = new Set(['plugins', 'packages'])

/** Les dossiers de premier niveau qui ne portent pas de code : leurs fichiers ne comptent pas. */
const DOC_ROOTS = new Set(['travail', 'docs'])

/**
 * Le module de code d'un fichier, pour « plusieurs modules de code à la fois » (`spansModules`) : son
 * dossier de premier niveau (`scripts`, `config`, `.claude`, `src`…), ou son paquet sous `plugins/` ou
 * `packages/` ; « racine » pour un fichier à la racine ; null pour la documentation (`.md`, `.txt`) et
 * pour un fichier sous `travail/` ou `docs/`, qui ne comptent pas. Un dossier (`scripts/`, `plugins/x/`, ou
 * `plugins/x` sans extension, que `files` permet) compte pour le module qu'il désigne.
 */
export const codeModuleOf = (path: string): string | null => {
  const clean = path.replace(/\\/g, '/').replace(/^(\.\/)+/, '')
  const parts = clean.split('/').filter(p => p !== '')
  const isFolder = clean.endsWith('/')
  if (parts.length === 0 || (!isFolder && /\.(md|txt)$/i.test(parts[parts.length - 1]!)) || DOC_ROOTS.has(parts[0]!)) return null
  if (parts.length === 1) return isFolder ? parts[0]! : 'racine'
  const isPackage = PACKAGE_ROOTS.has(parts[0]!) && (parts.length > 2 || isFolder || !parts[1]!.includes('.'))
  return isPackage ? `${parts[0]}/${parts[1]}` : parts[0]!
}

/** Des tickets, et des fichiers déclarés en plus, touchent plusieurs modules de code (`codeModuleOf`). */
const spansModules = (tickets: readonly Ticket[], files: readonly string[] = []): boolean =>
  new Set([...tickets.flatMap(t => t.files ?? []), ...files].map(codeModuleOf).filter(m => m !== null)).size > 1

/**
 * Ce avec quoi part la session d'un groupe : le modèle et l'effort de sa fiche de lancement ; `isFable`, le rôle vaut
 * Fable : la session est un worker Fable (son brief porte la marque), que son mod passe de `model` à Fable ; `isMultiModule`,
 * le groupe touche plusieurs modules de code.
 */
export type GroupLaunch = LaunchSetting & { isFable: boolean; isMultiModule: boolean }

/**
 * Le modèle et l'effort avec lesquels la session d'un groupe est lancée : le réglage du rôle de lancement, que la fiche
 * de lancement porte et que la ligne du groupe dit (`groupLaunchNote`). Le rôle, dans cet ordre : le bouton « ↗ Fable »
 * (`relance-fable`) ou « ↗ xhigh » (`relance-xhigh`) ; un groupe sans logique (`isNoLogic`, que l'appelant ne donne jamais
 * à un groupe qui porte un ticket de jugement ; `worker-sans-logique`) ; plusieurs modules de code (`codeModuleOf`) parmi les
 * fichiers de ses tickets ouverts et ceux qu'il déclare en plus (`files` ; `worker-conception`) ; sinon `worker-ordinaire`.
 * Un ticket sensible n'y compte pas (son minimum ne vient que pendant ce ticket), et un choix de conception restant n'est
 * pas connu du mod : Claude en juge au lancement. Fable n'entre jamais dans une fiche : un rôle qui le vaut part sur
 * son modèle par défaut, ou, pour `relance-fable`, dont le défaut est Fable, sur le modèle de `relance-xhigh`
 * (`withoutFable`) ; son effort est celui de `relance-fable`, le seul que suit un worker marqué (`fableWorkerRequest`),
 * quel que soit le rôle qui l'a lancé. `conception` : l'effort de `worker-conception` pour un groupe parti au rôle
 * `worker-ordinaire` (son modèle ne joue pas), null pour tout autre, un worker Fable compris.
 */
export const groupLaunchSetting = (open: readonly Ticket[], files: readonly string[], imposed: ImposedEffort | undefined, isNoLogic: boolean, roles: RoleSettings = DEFAULT_ROLES): GroupLaunch => {
  const isMultiModule = spansModules(open, files)
  const role = imposed === 'fable' ? 'relance-fable' : imposed ? 'relance-xhigh' : isNoLogic ? 'worker-sans-logique' : isMultiModule ? 'worker-conception' : 'worker-ordinaire'
  const { model, effort } = roles[role].value
  if (model !== FABLE_MODEL) return { model, effort, conception: role === 'worker-ordinaire' ? roles['worker-conception'].value.effort : null, isFable: false, isMultiModule }
  return { model: withoutFable(roles)[role].value.model as LaunchModel, effort: roles['relance-fable'].value.effort, conception: null, isFable: true, isMultiModule }
}

/** Le modèle et l'effort d'un lancement, en mots : « Opus medium » ; Fable pour un worker Fable, que son mod y passe. */
export const launchedWords = (x: GroupLaunch): string => `${modelName(x.isFable ? FABLE_MODEL : x.model)} ${x.effort}`

/**
 * Ce qu'ajoute la ligne d'un groupe dans la demande de lancement : le modèle et l'effort de `groupLaunchSetting`, puis
 * leur raison (un bouton, un groupe sans logique, plusieurs modules de code), puis le minimum d'un ticket ouvert de jugement
 * ou de design quand il dépasse cet effort (jamais pour un worker Fable, où ces minimums ne jouent pas).
 * Des textes fixes et des constantes des listes fermées seulement : aucun nom ni chemin de ticket n'y entre.
 */
export const groupLaunchNote = (open: readonly Ticket[], files: readonly string[], imposed: ImposedEffort | undefined, isNoLogic: boolean, roles: RoleSettings = DEFAULT_ROLES): string => {
  const x = groupLaunchSetting(open, files, imposed, isNoLogic, roles)
  const reason = imposed ? ', imposé' : isNoLogic ? ', sans logique' : x.isMultiModule ? ' (plusieurs modules de code)' : ''
  const floor = (isConcerned: boolean, role: 'ticket-jugement' | 'ticket-design', words: string): string => {
    const { effort } = roles[role].value
    return isConcerned && !x.isFable && ROLE_EFFORTS.indexOf(effort) > ROLE_EFFORTS.indexOf(x.effort) ? `, ${effort} au moins pendant un ticket de ${words}` : ''
  }
  return ` — ${launchedWords(x)}${reason}${floor(open.some(isJudgmentTicket), 'ticket-jugement', 'jugement')}${floor(open.some(isDesignTicket), 'ticket-design', 'design')}`
}

/** Les phases où un manager fait le travail d'un worker de groupe, quand sa mission n'a pas de groupes. */
const LOT_PHASES = skillsWith('isLotPhase')

/** Depuis quand un ticket est en cours : son dernier passage (`doingAt`), ou le premier pour un ticket gardé avant ce champ. */
const doingSince = (t: Ticket): number => {
  const at = [t.doingAt, t.startedAt].find(x => typeof x === 'number')
  return at ?? 0
}

/** Le travail d'un worker fait par un manager : l'effort, la règle et le rôle dont ils viennent. */
type ManagerWork = { level: RoleEffort; rule: 'group' | 'diagnosis' | 'judgment' | 'design'; ticket?: string; isFableLacking?: true }

/**
 * L'effort que prend un manager qui fait lui-même le travail d'un worker, par la règle de ce worker,
 * d'après ce sur quoi il travaille (le détour actif d'abord) : pour un lot (mission sans groupes en `/implement` ou
 * `/tdd`, tant qu'un ticket reste ouvert), celui du rôle `worker-ordinaire`, ou `worker-conception` quand ses tickets
 * ouverts touchent plusieurs modules de code, monté à celui de `ticket-sensible` pendant un ticket « doing » sensible, ou
 * qui ne dit pas s'il l'est ; celui de `ticket-jugement` ou de `ticket-design`, s'il n'est pas plus bas, quand le ticket en
 * cours, le dernier passé « doing », est de jugement ou de design (`isJudgmentTicket`, `isDesignTicket` ; `ticket` :
 * celui-là, quand le bandeau peut l'écrire ; à égalité, le jugement se dit) ; pour
 * `/diagnosing-bugs`, celui du rôle `diagnostic` (un plancher : un effort plus haut de la discussion, comme la deuxième
 * tentative d'un worker de diagnostic, reste ; exact quand la requête part sur Fable, `leadRequest`). Rien hors de ce travail.
 */
export const managerWorkEffort = (run: Run, roles: RoleSettings = DEFAULT_ROLES): ManagerWork | null => managerWork(run, roles)?.work ?? null

/** `managerWorkEffort`, avec le modèle du rôle qui le donne. */
const managerWork = (run: Run, roles: RoleSettings): { work: ManagerWork; model: RoleModel } | null => {
  if (run.status !== 'active') return null
  const phase = currentPhase(run)
  if (phase.status !== 'active') return null
  const skill = activeDetour(phase)?.skill ?? phase.skill
  if (skill === 'diagnosing-bugs') return { work: { level: roles.diagnostic.value.effort, rule: 'diagnosis', ...fableLack(roles.diagnostic) }, model: roles.diagnostic.value.model }
  if (!LOT_PHASES.has(skill) || (run.groups ?? []).length > 0) return null
  const open = run.tickets.filter(t => t.status !== 'done')
  // Le lot fini (revue du lot, compte rendu encore dans la phase) : plus le travail d'un worker.
  if (run.tickets.length > 0 && open.length === 0) return null
  // Un détour pris pendant le ticket (un diagnostic, un /grilling) suit sa propre règle, comme pour un ticket sensible :
  // le plancher d'un ticket de jugement ne vaut que pour le travail du lot lui-même.
  const lot = roles[spansModules(open) ? 'worker-conception' : 'worker-ordinaire']
  const { model, effort } = lot.value
  const doing = run.tickets.filter(t => t.status === 'doing')
  // Le ticket en cours : le dernier passé « doing » (ex aequo compris) ; un ticket fini mais en attente de sa revue
  // reste « doing » pendant le suivant, qui ne prend pas son plancher. Repris sans changer de statut (les constats de sa
  // revue), rien ne le dit : le suivant reste alors le ticket en cours.
  const latest = doing.reduce((max, t) => Math.max(max, doingSince(t)), 0)
  const current = doing.filter(t => doingSince(t) === latest)
  const judgment = current.find(isJudgmentTicket)
  const design = current.find(isDesignTicket)
  // Le plus haut l'emporte, le premier à égalité. Le plancher d'un ticket sensible relève l'effort du lot, qui reste exact :
  // une discussion en xhigh y redescend, comme hors de ce ticket.
  const work = highest<ManagerWork>([
    ...(judgment ? [{ level: roles['ticket-jugement'].value.effort, rule: 'judgment' as const, ...(isShownId(judgment.id) ? { ticket: judgment.id } : {}) }] : []),
    ...(design ? [{ level: roles['ticket-design'].value.effort, rule: 'design' as const, ...(isShownId(design.id) ? { ticket: design.id } : {}) }] : []),
    { level: effort, rule: 'group' },
    ...(doing.some(t => t.sensitive !== false) ? [{ level: roles['ticket-sensible'].value.effort, rule: 'group' as const }] : []),
  ])
  return { work: { ...work!, ...fableLack(lot) }, model }
}

/** Des règles qui s'appliquent, celle du plus haut effort ; à égalité, la première ; null sans aucune. */
const highest = <X extends { level: RoleEffort }>(rules: readonly X[]): X | null =>
  rules.reduce<X | null>((top, x) => (top === null || ROLE_EFFORTS.indexOf(x.level) > ROLE_EFFORTS.indexOf(top.level) ? x : top), null)

/** Un id de ticket que le bandeau peut écrire tel quel : la forme de `isSafeId`, bornée à 24 signes ; sinon il se tait. */
const isShownId = (id: string): boolean => isSafeId(id) && id.length <= 24

/**
 * L'effort qu'impose le mod d'un worker de groupe à une requête de son fil principal, d'après ses tickets
 * en cours (`doing` : ceux que son relais dit « doing » ; null quand son relais ne se lit pas), son ticket en
 * cours parmi eux (`current` : le dernier passé « doing », ex aequo compris ; tous par défaut : un ticket fini
 * mais en attente de sa revue reste « doing » pendant le suivant) et la mission pour laquelle il travaille
 * (`mission`, absente quand elle ne se lit pas) : au moins le plus haut des planchers qui s'appliquent. Celui du rôle
 * `ticket-jugement`, quand son ticket en cours est un ticket que la mission dit « Jugement : oui » (`isJudgmentTicket` :
 * seul un drapeau à `true` ; un ticket absent de la mission, une mission ou un relais illisible n'en donnent jamais) ;
 * celui de `ticket-design`, de même, quand elle le dit « Design : oui » (`isDesignTicket`) ;
 * celui de `ticket-sensible`, pendant un ticket sensible, ou dont la sensibilité ne se lit pas (ticket muet, absent de la
 * mission, mission ou relais illisible). À égalité, le jugement se dit, puis le sensible. Un effort plus haut de la session reste ; rien
 * d'imposé sans ticket en cours, ni pendant un ticket sans plancher. `ticket` : celui qui l'impose, pour le bandeau ;
 * `isUnknown` : sa sensibilité ne se lit pas.
 */
export const workerTicketEffort = (doing: readonly string[] | null, mission: Run | undefined, current: readonly string[] | null = doing, roles: RoleSettings = DEFAULT_ROLES): LeadEffort | null => {
  const floor = (rule: 'sensitive' | 'judgment' | 'design', ticket: string | undefined, isUnknown = false): LeadEffort => ({
    level: roles[rule === 'judgment' ? 'ticket-jugement' : rule === 'design' ? 'ticket-design' : 'ticket-sensible'].value.effort,
    rule,
    how: 'floor',
    ...(ticket !== undefined && isShownId(ticket) ? { ticket } : {}),
    ...(isUnknown ? { isUnknown: true } : {}),
  })
  if (doing === null) return floor('sensitive', undefined, true)
  const ticketOf = (id: string): Ticket | undefined => mission?.tickets.find(t => sameTicket(t.id, id))
  const judgment = (current ?? doing).find(id => isJudgmentTicket(ticketOf(id)))
  const design = (current ?? doing).find(id => isDesignTicket(ticketOf(id)))
  const sensitive = doing.find(id => ticketOf(id)?.sensitive === true)
  const unknown = doing.find(id => ticketOf(id)?.sensitive !== false)
  const top = highest([
    ...(judgment !== undefined ? [floor('judgment', judgment)] : []),
    ...(sensitive !== undefined ? [floor('sensitive', sensitive)] : unknown !== undefined ? [floor('sensitive', unknown, true)] : []),
    ...(design !== undefined ? [floor('design', design)] : []),
  ])
  return top !== null && design !== undefined && top.rule !== 'design' ? { ...top, isDesign: true } : top
}

// ─── L'effort d'une requête du fil principal, selon le rôle et la phase ──────────────────────

/**
 * Pourquoi le mod impose un effort, dit au bandeau : la règle d'un worker (un lot, un diagnostic),
 * celle du COO, le suivi des groupes d'une mission à groupes, la phase d'un manager (cadrage,
 * cadrage dont l'auto envoie d'ici (`framingAuto`), compte rendu, rétrospective, toute autre phase), un ticket
 * sensible en cours chez un worker, un ticket de jugement ou de design en cours (`judgment`, `design`, chez un worker ou dans
 * un lot).
 */
export type LeadRule = 'group' | 'diagnosis' | 'coo' | 'groups' | 'framing' | 'framingAuto' | 'report' | 'retro' | 'other' | 'sensitive' | 'judgment' | 'design' | 'fable' | 'fableOff' | 'fableBack'

/**
 * Comment l'effort se pose : `exact`, l'effort de la règle quel que soit celui de la discussion (un lot, un diagnostic sur Fable) ; `floor`,
 * `level` au moins, un effort plus haut restant ; `medium`, `level` imposé, plus bas comme plus haut, xhigh et max laissés,
 * un choix délibéré de la personne ; `session`, l'effort de la requête part tel quel : toute règle sous un effort
 * tapé (`heldRule`), et la règle `fableBack` d'un worker sans autre règle. `ticket` et `isUnknown` : pour les règles `sensitive`, `judgment` et `design`, le ticket en cours qui l'impose et si
 * sa sensibilité ne se lit pas. `model` : le nom court du modèle sur lequel la requête part à la place du sien ; absent,
 * elle garde le sien. `isDesign` : un ticket de design est en cours, sous la raison d'un autre minimum, aussi haut ou plus.
 * `isFableLacking` : le rôle voulait Fable, indisponible, et la règle suit son défaut.
 */
export type LeadEffort = { level: RoleEffort; rule: LeadRule; how: 'exact' | 'floor' | 'medium' | 'session'; ticket?: string; isUnknown?: true; model?: RoleModel; isDesign?: true; isFableLacking?: true }

/** Le nom court de Fable, que le moteur résout vers sa dernière version. */
export const FABLE_MODEL = 'fable' satisfies RoleModel

/**
 * La famille d'un modèle, un des noms courts des rôles : lue sur ce nom court ou au début d'un id complet
 * (`claude-opus-<numéro>`) ; null pour toute autre forme.
 */
const modelFamily = (id: unknown): RoleModel | null => (typeof id === 'string' ? (ROLE_MODELS.find(m => id === m || id.startsWith(`claude-${m}-`)) ?? null) : null)

/** Une requête partie sur Fable, sous son nom court ou un id complet. */
export const isFableModel = (id: unknown): boolean => modelFamily(id) === FABLE_MODEL

/** Le début de l'id complet d'un modèle Fable (`claude-fable-<numéro>`), sans son numéro de version. */
const FABLE_ID_PREFIX = 'claude-fable-'

/** L'id complet d'un modèle (celui de `$.session.model()`) est un Fable ; un id illisible ou un alias : non. */
export const isFableModelId = (id: unknown): boolean => typeof id === 'string' && id.startsWith(FABLE_ID_PREFIX)

/** Les mots du rappel d'un manager resté sur Fable, avec le modèle de son rôle (au bandeau seulement : la demande de lancement des groupes ne le porte plus). */
export const fableStuckWords = (model: RoleModel): string => `tape /model ${model}`

/**
 * Les phases de cadrage d'un manager (grilling et ses variantes, spec, découpage). Le tri (`triage`) n'y est pas,
 * exprès : il est un cadrage pour les consignes (`FRAMING_SKILLS` de `decoupage.ts`), pas pour le modèle ; il suit
 * le rôle `manager-autres`, règle « other » (choix du 13/11/2026).
 */
const FRAMING = skillsWith('isModelFraming')

/**
 * La fenêtre du cadrage : la phase du curseur est une phase de cadrage, active ou faite tant que la suivante n'a pas
 * commencé, sauf le découpage fini, et la mission n'est pas en suivi des groupes. Un détour ne la change pas : un
 * changement de modèle fait relire tout le contexte sans cache.
 */
const isFramingWindow = (run: Run): boolean => {
  const phase = currentPhase(run)
  if (!FRAMING.has(phase.skill) || (phase.status !== 'active' && phase.status !== 'done')) return false
  if (phase.skill === 'to-tickets' && phase.status === 'done') return false
  return !isGroupsFollowUp(run)
}

/** Les phases qui closent le suivi des groupes : le compte rendu, la rétrospective, la livraison (`project:*`). */
const endsFollowUp = (skill: string): boolean => skill === 'compte-rendu' || skill === 'retro' || skill.startsWith('project:')

/**
 * Une mission à groupes entre la fin de son découpage et le début de son compte rendu : la dernière
 * phase de découpage faite (avec sa date de fin) au curseur ou avant, « Tickets » ou une rétro dont les
 * pistes sont découpées en groupes (comme `compactionMoment`), et aucune phase de compte rendu, de
 * rétrospective ou de livraison entre elle et le curseur. Une compaction n'y change rien.
 */
const isGroupsFollowUp = (run: Run): boolean => {
  if ((run.groups ?? []).length === 0) return false
  let cut = -1
  run.phases.forEach((p, i) => {
    if (i <= run.cursor && (p.skill === 'to-tickets' || p.skill === 'retro') && p.status === 'done' && p.finishedAt !== undefined) cut = i
  })
  return cut >= 0 && !run.phases.slice(cut + 1, run.cursor + 1).some(p => endsFollowUp(p.skill))
}

/**
 * Le modèle que nomme le rappel « tape /model … » d'un manager resté sur Fable, celui du rôle qui joue ; null : rien à
 * dire. Il est dû pendant le cadrage, et au suivi ou au lancement des groupes (`isGroupsFollowUp`), la mission active, le
 * rôle qui joue sur un autre modèle que Fable, et le modèle de la session (`sessionModel`, l'id complet relu à chaque
 * fois) un Fable.
 * Le mod ramène chaque requête du fil principal (`leadRequest`), mais il ne peut pas changer le modèle de
 * la session lui-même : les forks et les agents sans modèle propre le gardent ; le bandeau le dit, seule la
 * personne le retape (décision de Mathis du 14/11/2026).
 */
export const fableStuckModel = (run: Run | null, sessionModel: unknown, here: LeadContext = {}, roles: RoleSettings = DEFAULT_ROLES): RoleModel | null => {
  if (run === null || !isFableModelId(sessionModel)) return null
  const lead = leadSetting(run, here, roles)
  if (lead === null || lead.model === FABLE_MODEL) return null
  return isGroupsFollowUp(run) || lead.rule.rule === 'framing' || lead.rule.rule === 'framingAuto' ? lead.model : null
}

/**
 * Ce que la règle d'un manager lit de sa discussion, en plus de la mission : `isAutoHere`, l'auto de la mission
 * envoie d'ici (l'état qui met le bloc « mode auto » dans sa consigne : allumé par un geste de Mathis pour cette
 * discussion, la mission y étant active). Absent : non.
 */
export type LeadContext = { isAutoHere?: boolean }

/** Ce qu'un rôle veut d'une requête du fil principal : la règle de son effort, et son modèle. */
export type LeadSetting = { rule: LeadEffort; model: RoleModel }

/** Le siège du COO : l'effort du rôle `coo` à chaque requête, xhigh et max laissés, et son modèle. */
export const cooSetting = (roles: RoleSettings): LeadSetting => ({ rule: { level: roles.coo.value.effort, rule: 'coo', how: 'medium', ...fableLack(roles.coo) }, model: roles.coo.value.model })

/**
 * Ce que le rôle d'un manager, mission active ici, veut d'une requête de son fil principal : la règle d'un worker quand
 * il en fait le travail (`managerWorkEffort`) ; pendant la fenêtre du cadrage (`isFramingWindow`), le rôle
 * `cadrage-auto` si l'auto envoie d'ici, `cadrage-manuel` sinon, comme pour un cadrage hors d'elle (un détour, un
 * découpage relancé) ; `suivi-groupes` pendant le suivi des groupes d'une mission à groupes ; `manager-autres` dans
 * toute autre phase, avec sa raison. Le suivi des groupes est imposé, le reste un minimum (l'effort d'un diagnostic devient exact quand sa requête part sur Fable : `leadRequest`). Rien sans mission active
 * (`null`) ; le COO, qui n'a pas de mission, a `cooSetting`.
 */
export const leadSetting = (run: Run | null, here: LeadContext, roles: RoleSettings): LeadSetting | null => {
  if (!run || run.status !== 'active') return null
  const work = managerWork(run, roles)
  if (work) return { rule: { ...work.work, how: work.work.rule === 'group' ? 'exact' : 'floor' }, model: work.model }
  const by = (role: 'cadrage-manuel' | 'cadrage-auto' | 'suivi-groupes' | 'manager-autres', rule: LeadRule, how: LeadEffort['how'] = 'floor'): LeadSetting => ({ rule: { level: roles[role].value.effort, rule, how, ...fableLack(roles[role]) }, model: roles[role].value.model })
  const phase = currentPhase(run)
  if (isFramingWindow(run)) return here.isAutoHere === true ? by('cadrage-auto', 'framingAuto') : by('cadrage-manuel', 'framing')
  // Un cadrage en cours, en détour (/grilling sur une question remontée) ou en phase active, passe avant le suivi des groupes.
  const framing = activeDetour(phase)?.skill ?? (phase.status === 'active' ? phase.skill : null)
  if (framing !== null && FRAMING.has(framing)) return by('cadrage-manuel', 'framing')
  if (isGroupsFollowUp(run)) return by('suivi-groupes', 'groups', 'medium')
  if (FRAMING.has(phase.skill)) return by('cadrage-manuel', 'framing')
  return by('manager-autres', phase.skill === 'compte-rendu' ? 'report' : phase.skill === 'retro' ? 'retro' : 'other')
}

/** La règle d'effort de `leadSetting`, sans le modèle de son rôle. */
export const leadEffort = (run: Run | null, here: LeadContext = {}, roles: RoleSettings = DEFAULT_ROLES): LeadEffort | null => leadSetting(run, here, roles)?.rule ?? null

/**
 * Une requête du fil principal telle que le moteur la donne : son modèle ; `isRewritable`, elle nomme le modèle de la
 * session et aucun modèle n'a été tapé (`isPinned`, le modèle suspendu) ; `isEffortHeld`, un effort tapé : la règle du rôle
 * et les minimums des tickets ne s'appliquent plus.
 */
export type LeadStep = { model: unknown; isRewritable: boolean; isPinned: boolean; isEffortHeld: boolean }

/** La règle d'une requête quand la personne a tapé son effort : la requête garde le sien, et la règle ne dit plus que le modèle. */
const heldRule = (rule: LeadEffort, step: Pick<LeadStep, 'isEffortHeld'>): LeadEffort => (step.isEffortHeld ? { ...rule, how: 'session' } : rule)

/** Aucune requête encore : aucun modèle ne se réécrit. */
export const NO_STEP: LeadStep = { model: undefined, isRewritable: false, isPinned: false, isEffortHeld: false }

/**
 * Ce qui part d'une requête du COO ou d'un manager, d'après ce que veut son rôle : la seule décision du modèle, que lisent
 * le hook, la note à Claude et le bandeau. Le modèle du rôle, quand la requête peut se réécrire et que son modèle est
 * d'une autre famille ; une famille qui ne se lit pas laisse le sien à la requête, dans le doute. Une requête partie sur
 * Fable sans que le rôle le veuille revient toujours sur le modèle du rôle, même après un `/model` tapé (décision de Mathis
 * du 14/11/2026). Fable indisponible, le réglage donné ici ne le demande plus (`withoutFable`). Un diagnostic dont la
 * requête part sur Fable a l'effort exact du rôle : un minimum laisserait Fable tourner au xhigh d'une deuxième tentative
 * lancée sur un autre modèle, que personne n'a réglé. Restée sur un autre modèle (`/model` tapé, repli du moteur), elle garde le minimum.
 */
export const leadRequest = (setting: LeadSetting | null, step: LeadStep): LeadEffort | null => {
  if (setting === null) return null
  const { model } = setting
  const family = modelFamily(step.model)
  const isRewritten = family !== null && family !== model && (step.isRewritable || family === FABLE_MODEL)
  const isOnFable = (isRewritten ? model : family) === FABLE_MODEL
  const rule = heldRule(isOnFable && setting.rule.rule === 'diagnosis' ? { ...setting.rule, how: 'exact' } : setting.rule, step)
  return isRewritten ? { ...rule, model } : rule
}

/**
 * Ce qui part d'une requête d'un worker Fable (sa délégation porte la marque « worker Fable ») : Fable, à l'effort exact du
 * rôle `relance-fable`, quel que soit le minimum de ses tickets en cours (celui d'un ticket de jugement mettrait Fable en
 * xhigh sans que personne ne l'ait choisi). Fable indisponible (`isFableOff`), l'effort de `relance-xhigh` ou ce minimum
 * (`tickets`, la règle de `workerTicketEffort`), le plus haut des deux, exact ; la requête garde son modèle, celui du lancement de
 * la session (figé : un réglage changé depuis ne le change pas), sauf partie sur Fable, où elle prend celui de
 * `relance-xhigh`. null, la règle d'un worker : un `/model` a été tapé vers un autre modèle que Fable (`isPinned`), qui garde
 * la main ; ou, tant que Fable répond, le moteur a replié la requête sur un autre modèle. Un effort tapé reste celui de la
 * requête, Fable indisponible ou non.
 */
export const fableWorkerRequest = (roles: RoleSettings, step: LeadStep, isFableOff: boolean, tickets: LeadEffort | null = null): LeadEffort | null => {
  if (isFableOff) {
    if (step.isPinned && !isFableModel(step.model)) return null
    const { model, effort } = withoutFable(roles)['relance-xhigh'].value
    const own: LeadEffort = { level: effort, rule: 'fableOff', how: 'exact' }
    const rule = heldRule({ ...highest(tickets === null ? [own] : [own, tickets])!, how: 'exact', isFableLacking: true }, step)
    return isFableModel(step.model) ? { ...rule, model } : rule
  }
  if (!step.isRewritable && !isFableModel(step.model)) return null
  const rule = heldRule({ level: roles['relance-fable'].value.effort, rule: 'fable', how: 'exact' }, step)
  return step.isRewritable ? { ...rule, model: FABLE_MODEL } : rule
}

/** Le modèle d'un worker sans marque dont une requête part sur Fable : le défaut de son rôle, pas son réglage (son mod ne connaît pas le rôle qui l'a lancé). */
const WORKER_BACK_MODEL = DEFAULT_ROLES['worker-ordinaire'].value.model

/**
 * La règle d'un worker de groupe sans marque « worker Fable » pour une requête de son fil principal : il garde le modèle
 * de son lancement, sauf une requête partie sur Fable, ramenée sur le modèle par défaut du rôle « Worker de groupe » même
 * sans règle d'effort (`fableBack`, qui garde alors l'effort de la requête) et même après un `/model` tapé (décision de
 * Mathis du 14/11/2026). Un effort tapé lève les minimums de ses tickets.
 */
export const workerRequest = (rule: LeadEffort | null, step: Pick<LeadStep, 'model' | 'isEffortHeld'>): LeadEffort | null => {
  const kept = rule === null ? null : heldRule(rule, step)
  return isFableModel(step.model) ? { ...(kept ?? { level: 'medium', rule: 'fableBack', how: 'session' }), model: WORKER_BACK_MODEL } : kept
}

/** Les niveaux d'effort nommés, du plus bas au plus haut ; un effort relevé hors de cette liste (un budget numérique) part tel quel. */
const EFFORT_ORDER: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max']
export const EFFORT_LEVELS: ReadonlySet<string> = new Set(EFFORT_ORDER)

/** Un minimum qui remplace aussi un budget numérique : celui d'un ticket de jugement, ou pendant un ticket de design quelle que soit la raison dite. */
const isOverBudget = (x: LeadEffort): boolean => x.rule === 'judgment' || x.rule === 'design' || x.isDesign === true

/**
 * L'effort qui part, d'après la règle et l'effort de la requête : un lot et un ticket de jugement ou de design en cours
 * (`isOverBudget`) imposent leur niveau même sur un effort numérique (un budget) ; les autres règles laissent tel
 * quel un effort hors de `EFFORT_LEVELS`,
 * nombre ou texte (le registre et le relevé du COO gardent un budget en texte : « 32000 ») ; un plancher
 * (`floor`) monte un effort plus bas que le sien à son niveau et laisse un effort égal ou plus haut ; un effort imposé
 * (`medium`) laisse xhigh et max.
 */
export const effortSent = <E extends string | number>(x: LeadEffort, current: E): E | RoleEffort => {
  if (x.how === 'session') return current
  if (x.how === 'exact') return x.level
  if (typeof current !== 'string' || !EFFORT_LEVELS.has(current)) return typeof current === 'number' && isOverBudget(x) ? x.level : current
  if (x.how === 'floor') return EFFORT_ORDER.indexOf(current) < EFFORT_ORDER.indexOf(x.level) ? x.level : current
  return isLeftHigh(current) ? current : x.level
}

/** Les efforts qu'un effort imposé (`medium`) laisse : un choix délibéré de la personne. */
const isLeftHigh = (effort: unknown): effort is 'xhigh' | 'max' => effort === 'xhigh' || effort === 'max'

/**
 * L'effort du rôle, quand la règle qui joue laisse à la discussion un xhigh ou un max plus haut que lui ; null sinon : aucune
 * règle, une règle qui ramène l'effort d'elle-même (`exact`) ou qui n'en porte pas (`session`), un effort plus bas,
 * inconnu ou sans nom de niveau. Seuls xhigh et max se disent, sous un minimum aussi.
 */
export const effortLeftHigher = (rule: LeadEffort | null, current: unknown): RoleEffort | null =>
  rule !== null && (rule.how === 'floor' || rule.how === 'medium') && isLeftHigh(current) && EFFORT_ORDER.indexOf(current) > EFFORT_ORDER.indexOf(rule.level) ? rule.level : null

/**
 * Une discussion que la limite de Fable vient d'arrêter et que le mod fait reprendre, une fois, sur le défaut de son rôle :
 * un worker marqué « worker Fable », ou une discussion sans délégation qui fait un diagnostic de bug (le worker de
 * diagnostic, qui a repris la mission, ou son manager). Pas celle d'où l'auto agit, qui se met en pause ; ni le COO, ni un
 * manager dans une autre phase, ni un worker sans marque : leur tour attend la personne. `isMainThread` : l'échec est celui
 * du fil principal ; celui d'un spécialiste n'arrête pas le tour d'un diagnostic, qui n'a alors rien à reprendre (un
 * worker marqué reçoit le message dans les deux cas).
 */
export const isResumedAfterFable = (board: Board | null, now: number, isAutoHere: boolean, isMainThread: boolean): boolean => {
  if (board === null) return false
  if (board.delegate) return isFableMark(board.delegate.model)
  return isMainThread && !isAutoHere && !isCooDiscussion(board, now) && leadSetting(activeRun(board), { isAutoHere }, DEFAULT_ROLES)?.rule.rule === 'diagnosis'
}

const LEAD_REASON: Record<LeadRule, string> = {
  group: 'règle des workers',
  diagnosis: 'règle des workers',
  coo: 'règle du COO',
  groups: 'suivi des groupes',
  framing: 'cadrage',
  framingAuto: 'cadrage en auto',
  report: 'compte rendu',
  retro: 'rétrospective',
  other: 'règle du manager',
  sensitive: 'ticket sensible en cours',
  judgment: 'ticket de jugement en cours',
  design: 'ticket de design en cours',
  fable: 'worker Fable',
  fableOff: 'repli, Fable indisponible',
  fableBack: 'retour depuis Fable',
}

/**
 * La raison d'un ticket sensible en cours chez un worker : « ticket sensible <id> en cours » ; « ticket <id> en
 * cours, sensibilité inconnue » quand elle ne se lit pas ; « ticket en cours illisible » sans id (relais illisible).
 */
const sensitiveReason = (x: LeadEffort): string =>
  x.ticket === undefined
    ? x.isUnknown
      ? 'ticket en cours illisible'
      : LEAD_REASON.sensitive
    : x.isUnknown
      ? `ticket ${x.ticket} en cours, sensibilité inconnue`
      : `ticket sensible ${x.ticket} en cours`

/** La raison d'un ticket de jugement ou de design en cours : « ticket de jugement <id> en cours », sans id quand le bandeau ne peut pas l'écrire. */
const flaggedReason = (x: LeadEffort, kind: 'jugement' | 'design'): string => (x.ticket === undefined ? LEAD_REASON[x.rule] : `ticket de ${kind} ${x.ticket} en cours`)

/**
 * Le texte du bandeau : l'effort imposé et sa raison (« effort : medium, suivi des groupes »), espaces comprises ;
 * quand la requête part sur un autre modèle que le sien, le modèle d'abord (« modèle : Opus high, cadrage »,
 * « modèle : Sonnet medium, suivi des groupes »). `level` : l'effort dit, celui de la règle par défaut ; null, un effort
 * qui part tel quel sans nom de niveau, tu (« modèle : Opus, cadrage »).
 */
const leadEffortText = (x: LeadEffort, level: string | null = x.level): string =>
  x.model
    ? `modèle : ${modelName(x.model)}${level === null ? '' : ` ${level}`}, ${leadReason(x)}`
    : `effort${x.rule === 'group' ? ' du lot' : x.rule === 'diagnosis' ? ' du diagnostic' : ''} : ${level}, ${leadReason(x)}`

/** La raison d'une règle, comme le bandeau la dit (« cadrage », « ticket sensible 03 en cours »…). */
const leadReason = (x: LeadEffort): string => (x.rule === 'sensitive' ? sensitiveReason(x) : x.rule === 'judgment' ? flaggedReason(x, 'jugement') : x.rule === 'design' ? flaggedReason(x, 'design') : LEAD_REASON[x.rule])

/**
 * Le nom d'un modèle pour une note : la famille pour un nom court (« Opus »), la famille et le numéro que porte un id
 * complet (« Opus <numéro> », les tirets du numéro devenus des points, un suffixe daté ou `[1m]` laissé) ; null pour toute autre forme, qui ne
 * s'écrit pas.
 */
export const modelName = (id: unknown): string | null => {
  const named = (family: string): string => `${family.charAt(0).toUpperCase()}${family.slice(1)}`
  const short = ROLE_MODELS.find(m => m === id)
  if (short) return named(short)
  const m = typeof id === 'string' ? /^claude-([a-z]+)-(\d{1,2})-(\d{1,2})(?!\d)/.exec(id) : null
  return m ? `${named(m[1]!)} ${m[2]}.${m[3]}` : null
}

/**
 * Deux modèles tenus pour le même par la barre d'état : le même nom, ou un nom court et un id complet de sa famille
 * (`opus` part, l'id complet répond) ; elle montre alors l'un ou l'autre jusqu'à l'écriture suivante, sans une écriture
 * de plus par requête. Deux ids de la même famille diffèrent : un repli du moteur vers une autre version se voit.
 */
export const isSameModelShown = (a: string, b: string): boolean => {
  if (a === b || (modelName(a) ?? a) === (modelName(b) ?? b)) return true
  const family = modelFamily(a)
  return family !== null && family === modelFamily(b) && (a === family || b === family)
}

/** Un effort à écrire dans une note : un niveau nommé (`EFFORT_ORDER`) ; tout autre (budget, illisible) : null. */
const effortName = (effort: unknown): string | null => (typeof effort === 'string' && EFFORT_LEVELS.has(effort) ? effort : null)

/** Le réglage de la session, pour une note : « Opus <numéro>, high », l'effort tu quand il ne se lit pas. */
const settingText = (model: string, effort: string | null): string => (effort ? `${model}, ${effort}` : model)

/**
 * Ce que le mod dit à Claude de ses requêtes, quand ce qui part diffère du réglage de la session : l'en-tête
 * « You are powered by » du prompt système et CLAUDE_EFFORT donnent ce réglage, que la réécriture par `turn.step` ne
 * change pas. `note` : ce qui part et la règle qui l'impose (`rule`), null quand rien ne diffère ou qu'un nom de modèle
 * ne se lit pas ; `reset` : la note qui dit que les requêtes repartent sur le réglage, null sans réglage lisible. Les deux
 * disent « Fable indisponible » quand la règle suit le défaut d'un rôle réglé sur Fable.
 * Textes fixes : seuls des noms de modèle (`modelName`), des niveaux d'effort nommés et la raison du bandeau y entrent.
 */
export const sentNote = (
  rule: LeadEffort | null,
  session: { model: unknown; effort: unknown },
  sent: { model: unknown; effort: unknown },
): { note: string | null; reset: string | null } => {
  const sessionModel = modelName(session.model)
  const sessionEffort = effortName(session.effort)
  const reset = sessionModel ? `flow-board : ${rule?.isFableLacking ? 'Fable indisponible, ' : ''}tes requêtes repartent sur le réglage de la session (${settingText(sessionModel, sessionEffort)}).` : null
  const sentModel = modelName(sent.model)
  const sentEffort = effortName(sent.effort)
  if (!rule || !sessionModel || !sentModel) return { note: null, reset }
  // Un effort sans nom de niveau (un budget) part tel quel : seul un autre modèle fait la note, qui le tait.
  if (isSameModelShown(String(session.model), String(sent.model)) && (sentEffort === null || sentEffort === sessionEffort)) return { note: null, reset }
  return {
    note: `flow-board : tes requêtes partent sur ${sentModel}${sentEffort === null ? '' : ` en ${sentEffort}`} (${leadReason(rule)}${rule.isFableLacking && rule.rule !== 'fableOff' ? ', défaut du rôle, Fable indisponible' : ''}) ; l'en-tête « You are powered by » et CLAUDE_EFFORT donnent le réglage de la session (${settingText(sessionModel, sessionEffort)}).`,
    reset,
  }
}

/**
 * Le texte du bandeau quand la règle joue : un lot et un diagnostic se disent toujours, comme avant ;
 * une règle qui change le modèle de la requête aussi, avec l'effort qui part (tu quand il part tel quel sans nom de
 * niveau : un budget numérique, un effort inconnu) ; sur le modèle de la requête, les autres règles (un ticket de jugement
 * ou de design en cours compris, chez un worker comme dans un lot) seulement quand l'effort qui part diffère de l'effort relevé de la
 * discussion (le registre garde l'effort d'origine, en texte) : rien sur un effort inconnu ou numérique, ni sur xhigh ou
 * max laissés. Sous un effort tapé, même un lot et un diagnostic se taisent : seul un autre modèle se dit, avec cet effort
 * (`suspensionText` dit le reste).
 */
export const leadEffortPill = (x: LeadEffort, current: string | undefined): string | null => {
  // Un effort tapé, sur le modèle de la requête : rien d'imposé, rien à dire.
  if (x.how === 'session' && x.model === undefined) return null
  // Sur un autre modèle sous une règle qui laisse un effort (xhigh et max laissés, un plancher dépassé, un budget) :
  // l'effort qui part. Un ticket de jugement ou de design remplace un budget numérique (`effortSent`) : son niveau se dit.
  if (x.model && x.how !== 'exact') {
    if (current !== undefined && EFFORT_LEVELS.has(current)) return leadEffortText(x, String(effortSent(x, current)))
    return leadEffortText(x, isOverBudget(x) && x.how !== 'session' && current !== undefined ? x.level : null)
  }
  if (x.how === 'exact' || x.rule === 'diagnosis') return leadEffortText(x)
  return current !== undefined && effortSent(x, current) !== current ? leadEffortText(x) : null
}

// ─── Le quota de la discussion, avant un lancement ─────────────────────────────────────────────

/**
 * Une fenêtre de quota telle que le moteur la donne (`$.session.usage().rateLimits`) : `five_hour`,
 * `seven_day` (ou `spend_limit` d'une passerelle, laissé de côté), le pourcentage utilisé, la remise à zéro.
 */
export type QuotaWindow = { kind: string; percentUsed: number; resetsAt?: string }

/** Les fenêtres montrées, dans cet ordre, avec leur nom court. */
const QUOTA_WINDOWS: readonly (readonly [string, string])[] = [
  ['five_hour', '5 h'],
  ['seven_day', '7 j'],
]

/** Un délai jusqu'à la remise à zéro, dit court : « dans 40 min », « dans 3 h 05 », « dans 2 j ». */
const resetIn = (ms: number): string => {
  const m = Math.max(1, Math.round(ms / 60_000))
  if (m < 60) return `dans ${m} min`
  const h = Math.floor(m / 60)
  return h < 48 ? `dans ${h} h ${String(m % 60).padStart(2, '0')}` : `dans ${Math.floor(h / 24)} j`
}

/**
 * Le quota de la discussion en une ligne : « 5 h : 42 % (remise dans 3 h 05) · 7 j : 80 % (remise dans 2 j) ».
 * Seulement les fenêtres de 5 heures et de 7 jours que le moteur donne avec un pourcentage lisible ; null sans
 * aucune (hors abonnement, avant la première réponse) : rien ne s'affiche ni ne se cite alors. Une remise
 * illisible ou passée est tue.
 */
export const quotaText = (limits: readonly QuotaWindow[] | null | undefined, now: number): string | null => {
  if (!Array.isArray(limits)) return null
  const parts = QUOTA_WINDOWS.flatMap(([kind, label]) => {
    const w = limits.find(l => l !== null && typeof l === 'object' && l.kind === kind)
    if (!w || typeof w.percentUsed !== 'number' || !Number.isFinite(w.percentUsed)) return []
    const at = typeof w.resetsAt === 'string' ? Date.parse(w.resetsAt) : NaN
    const reset = Number.isFinite(at) && at > now ? ` (remise ${resetIn(at - now)})` : ''
    return [`${label} : ${Math.round(w.percentUsed)} %${reset}`]
  })
  return parts.length > 0 ? parts.join(' · ') : null
}

/** Le quota cité sous un xhigh imposé : relevé à l'écriture de la demande. */
const QUOTA_NOTE = (quota: string): string =>
  `le quota de cette discussion, relevé à l'écriture de cette demande (${quota}) : une session xhigh l'use vite, et une limite atteinte arrête le worker en plein travail`

// ─── Les textes de la règle, donnés à Claude dans le brief d'un worker de groupe ──────────────

/**
 * Le chemin qu'un bouton du tableau de bord impose à la session d'un groupe : `xhigh` (« ↗ xhigh », le rôle
 * `relance-xhigh`) ou `fable` (« ↗ Fable », le rôle `relance-fable`) ; sans lui, le rôle que le groupe demande.
 */
export type ImposedEffort = 'xhigh' | 'fable'

/**
 * Ce qui passe le modèle et l'effort d'un groupe à sa session : sa fiche de lancement, que le script de lancement
 * lit ; à la main seulement dans la commande `claude --bg` directe, le repli de la demande quand le script ne sert pas.
 */
const BY_CARD = "que le script de lancement passe lui-même d'après la fiche du groupe (à écrire toi-même seulement dans une commande claude --bg directe)"

/**
 * Ce qu'ajoute le bouton « ↗ xhigh » (ou « ↗ Fable » réglé hors de Fable) : la session est autonome, et son effort est
 * dans sa fiche de lancement, que le script passe à `claude --bg` ; rien à monter dans cette discussion (un worker de
 * groupe ne passe plus par l'app, qui plafonnait la session à l'effort de la discussion).
 */
export const XHIGH_LAUNCH = (many: boolean, launch: GroupLaunch): string =>
  `${many ? `Une session lancée en ${launch.effort}` : `Lancée en ${launch.effort}, la session`} est un worker autonome : son prompt le dit (point 3 ci-dessous). ` +
  `Son effort part au lancement : --effort ${launch.effort} dans claude --bg, ${BY_CARD} ; rien à monter ici. `

/**
 * Ce qu'ajoute le chemin Fable retenu : la session est un worker Fable et un worker autonome ; elle part
 * sur un autre modèle avec son brief Fable (son appel `delegate` porte `"model": "fable"`), et son mod envoie chaque
 * requête de son fil principal sur Fable. Ce modèle s'écrit au lancement : sans lui, la session héritait de Fable après un
 * `/model fable`, et son repli « Fable indisponible » (le modèle de la session) restait sur Fable. Aucun effort à monter
 * dans cette discussion : le mod impose l'effort par requête.
 */
export const FABLE_LAUNCH = (many: boolean, launch: GroupLaunch): string =>
  `${many ? 'Une session lancée sur Fable' : 'Lancée sur Fable, la session'} est un worker Fable et un worker autonome : son brief Fable, effort ${launch.effort} ; elle part sur ${modelName(launch.model)}, --model ${launch.model} dans claude --bg, ${BY_CARD}, quel que soit le modèle de cette discussion ou du poste (son mod la passe ensuite sur ${launchedWords(launch)}) ; rien à monter ici. `

/** Comment lancer un groupe qui ne part pas sur Fable : au modèle et à l'effort que dit sa ligne, par sa fiche de lancement. */
export const MODEL_LAUNCH_FR =
  `Un groupe part sur le modèle que nomme sa ligne, quel que soit le modèle de cette discussion ou du poste : --model opus, sonnet ou haiku dans claude --bg, ${BY_CARD}. `

/**
 * Ce que dit la consigne d'effort, hors effort imposé : l'effort se lit sur la ligne du groupe
 * (`groupLaunchNote`) ; Claude ne juge que ce que le mod ne sait pas, un choix de conception restant (`--conception`),
 * et dit l'effort pris et tout écart ; ni un ticket sensible, ni un ticket de jugement, ni un ticket de design ne comptent, le mod de la
 * session relevant son effort aux minimums des rôles « Pendant un ticket… » pendant ces tickets. Plus
 * aucune question d'effort. Les critères du calcul et de la tâche de jugement vivent dans la section 11 de la
 * procédure, dans son annexe pour le manager, citée par `effortFile` (le chemin de `reference/effort-workers.md`).
 */
const CALCULATED_EFFORT = (many: boolean, effortFile: string): string =>
  `Effort de ${many ? 'chaque session (<effort>)' : 'la session (<effort>)'} : l’effort calculé, celui de la ligne ${many ? 'de son' : 'du'} groupe, sauf si un choix de conception reste à faire ${many ? 'à son' : 'au'} groupe (comment le dire au lancement : plus bas). ` +
  'Pendant un ticket sensible, « Jugement : oui » ou « Design : oui », le mod de la session relève lui-même son effort au minimum réglé pour ce ticket : ne le relève pas pour ces tickets. ' +
  `Ne me pose aucune question sur l'effort. Dis-moi en une ligne${many ? ', pour chaque groupe,' : ''} l'effort pris et, s'il s'écarte du calcul, pourquoi. ` +
  `Critères : section 11 de ${effortFile}, à lire avant de lancer. `

/**
 * Que faire d'un choix de conception restant, groupe par groupe (`ids`, dans l'ordre de `launches`) : Claude juge s'il en
 * reste un, le réglage donne l'effort, et la demande dit celui qui part, que Claude me redit. Par le script de lancement
 * (`isByScript`), `--conception` ; dans une commande `claude --bg` écrite à la main, la valeur. Seuls les groupes que la fiche relèverait sont
 * nommés ; les autres gardent l'effort de leur ligne, et la demande le dit. Sous un bouton (`imposed`),
 * l'effort choisi reste : la voie du script, qui parle toujours de `--conception`, le dit ; l'autre voie n'en parle pas.
 */
export const DESIGN_EFFORT = (ids: readonly string[], launches: readonly GroupLaunch[], imposed: ImposedEffort | undefined, isByScript: boolean): string => {
  if (imposed) return isByScript ? "Un choix de conception restant ne change pas l'effort que j'ai choisi par ce bouton : n'ajoute pas --conception. " : ''
  const raised = launches.flatMap((x, i) => (x.conception !== null && ROLE_EFFORTS.indexOf(x.conception) > ROLE_EFFORTS.indexOf(x.effort) ? [{ id: ids[i]!, effort: x.conception }] : []))
  if (raised.length === 0) return `S'il reste un choix de conception à faire ${ids.length > 1 ? 'à un groupe' : 'au groupe'}, il garde l'effort de sa ligne : le réglage ne le relève pas${isByScript ? ', même par --conception' : ''}. `
  // Un seul effort pour tous : celui du rôle « choix de conception ou plusieurs modules ».
  const { effort } = raised[0]!
  const whose = raised.length > 1 ? `à l'un des groupes ${raised.map(x => x.id).join(', ')}` : `au groupe ${raised[0]!.id}`
  const how = isByScript ? `--conception le fait partir en ${effort}` : `écris --effort ${effort} pour lui`
  return `S'il reste un choix de conception à faire ${whose}, ${how}, à la place de l'effort de sa ligne${raised.length < ids.length ? ' ; les autres groupes gardent celui de leur ligne' : ''}. `
}

/** La phrase d'un bouton : le modèle et l'effort de son rôle, sans question ; le quota avant un xhigh. */
const IMPOSED_EFFORT = (many: boolean, launch: GroupLaunch, quota: string | null): string => {
  const whose = `Effort de ${many ? 'chaque session (<effort>)' : 'la session (<effort>)'}`
  if (launch.isFable) return `${whose} : ${launch.effort}, pour le worker Fable (${launchedWords(launch)}, choisi par moi au tableau de bord ; ne me pose aucune question sur l'effort). ${FABLE_LAUNCH(many, launch)}`
  return `${whose} : ${launch.effort}, choisi par moi au tableau de bord ; ne me pose aucune question sur l'effort${quota ? ` ; en lançant, cite-moi en une ligne, sans attendre de réponse, ${QUOTA_NOTE(quota)}` : ''}. ${XHIGH_LAUNCH(many, launch)}${MODEL_LAUNCH_FR}`
}

/**
 * Comment lancer les groupes d'une demande sans effort imposé, d'après ce avec quoi chacun part : un groupe réglé sur
 * Fable (`FABLE_LAUNCH`), les autres (`MODEL_LAUNCH_FR`).
 */
const LAUNCH_WAYS = (many: boolean, launches: readonly GroupLaunch[]): string => {
  const fable = launches.find(x => x.isFable)
  return `${fable ? `Un groupe dont la ligne nomme Fable y part par un rôle que j'ai réglé sur Fable. ${FABLE_LAUNCH(many, fable)}` : ''}${launches.some(x => !x.isFable) ? MODEL_LAUNCH_FR : ''}`
}

/**
 * L'effort et le modèle d'une session de groupe : ceux du réglage de son rôle, que dit sa ligne, relevés pour un choix de
 * conception restant (`DESIGN_EFFORT`) ; une tâche de jugement ou un ticket de design ne change pas l'effort de
 * lancement (le mod de la session relève l'effort le temps du ticket), et Claude ne prend jamais Fable seul : il ne
 * le suggère que pour relancer un ticket qui bute (section 11, « Ticket qui bute »). Imposé par un bouton (« ↗ xhigh », « ↗ Fable »), sans question. `quota` (`quotaText`, les fenêtres du
 * compte, pas la part de Fable) : cité avant un lancement en xhigh imposé ; null, rien n'en est dit. `launches` : ce avec
 * quoi part chaque groupe de la demande (`groupLaunchSetting`), le même pour tous sous un bouton. `roles` : le bouton que
 * la relance conseille en premier.
 */
export const GROUP_EFFORT = (many: boolean, imposed: ImposedEffort | undefined, effortFile: string, quota: string | null = null, launches: readonly GroupLaunch[] = [groupLaunchSetting([], [], imposed, false)], roles: RoleSettings = DEFAULT_ROLES): string =>
  imposed
    ? IMPOSED_EFFORT(many, launches[0]!, quota)
    : CALCULATED_EFFORT(many, effortFile) + `Tu ne prends jamais Fable seul : seul mon bouton « ↗ Fable », ou un rôle que j’ai réglé sur Fable, le donne, et tu ne le suggères que pour relancer un ticket qui bute après trois approches (section 11, « Ticket qui bute »). Tu me nommes alors ${relaunchButtons(roles)}, ${SECURITY_RELAUNCH} seul en zone de sécurité. ` + LAUNCH_WAYS(many, launches)

/**
 * L'effort d'une session de groupe lancée par le mode auto : la même règle, jamais Fable du choix de Claude ; l'effort
 * relevé d'une tâche de jugement vient du drapeau « Jugement » du ticket, que le mod de la session applique le temps du ticket.
 */
export const AUTO_GROUP_EFFORT = (many: boolean, effortFile: string, launches: readonly GroupLaunch[] = [groupLaunchSetting([], [], undefined, false)]): string =>
  CALCULATED_EFFORT(many, effortFile) + 'La mission est en mode auto : jamais Fable de ton choix, seulement un rôle que j’ai réglé sur Fable ; l’effort relevé pour une tâche de jugement ou un ticket de design vient de la ligne « Jugement » ou « Design » du ticket, que le mod de la session applique le temps du ticket. ' + LAUNCH_WAYS(many, launches)
