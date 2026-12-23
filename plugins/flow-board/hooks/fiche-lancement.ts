// La fiche de lancement d'un worker de groupe : ce que le script de lancement (`scripts/lancer-worker.mjs`) lit à
// côté du brief pour composer `claude --bg`, à la place des valeurs que Claude recopiait à la main dans la commande
// (le titre entier de la session, le nom du worktree, le modèle, l'effort). Le mod l'écrit quand il écrit le brief
// (`writeBriefs` de gestes-ui.ts), sous le même nom, `.json` à la place de `.md`, dans le dossier temporaire du
// système ; il ne l'efface jamais, comme le brief.
//
// Elle nomme l'envoi qu'elle sert : l'id de la mission, celui du groupe, la date et le rang de l'envoi noté au
// tableau de bord (`linked.at`, `seq`). Le brief d'un envoi précédent du même groupe garde sa fiche, qui nomme cet
// envoi-là et jamais celui qui attend.
//
// Ce module ne lit ni n'écrit aucun fichier : il compose la fiche d'après la mission (`launchCard`), relit l'envoi
// qui attend sa session (`pendingSend`) et juge les formes (`isWorkerTitle`). Le script relit chaque valeur de
// son côté, dans les mêmes formes (un test les compare).

import type { GroupLink, Run } from '../types'
import { isGroupId, isNotedWorktree, isSafeId, sendNumber, workerTitle } from './closing.ts'
import { breaksLine } from './compaction.ts'
import { isAwaitingSession } from './link.ts'
import { isTime } from './basics.ts'
import type { RoleEffort, RoleModel } from './roles.ts'

/** Le modèle de lancement d'un groupe, par son alias de `claude --bg --model` : un de ceux d'un rôle, jamais Fable. */
export type LaunchModel = Exclude<RoleModel, 'fable'>

/** L'effort de lancement d'un groupe : celui de son rôle de lancement. */
export type LaunchEffort = RoleEffort

/**
 * Le modèle et l'effort de lancement d'un groupe (`groupLaunchSetting` d'effort.ts). `conception` : l'effort auquel
 * `--conception` peut relever la session quand il reste un choix de conception au groupe, ou null quand rien n'est à relever.
 */
export type LaunchSetting = { model: LaunchModel; effort: LaunchEffort; conception: LaunchEffort | null }

/** Une fiche de lancement, telle qu'elle s'écrit en JSON ; `worktree` absent dans un dossier sans git. */
export type LaunchCard = { mission: string; group: string; at: number; seq: number; title: string; worktree?: string; model: LaunchModel; effort: LaunchEffort; conception: LaunchEffort | null }

/** Les modèles et les efforts qu'une fiche peut porter : les listes fermées que le script relit. */
export const LAUNCH_MODELS: readonly LaunchModel[] = ['opus', 'sonnet', 'haiku']
export const LAUNCH_EFFORTS: readonly LaunchEffort[] = ['low', 'medium', 'high', 'xhigh']

/** Le titre le plus long qu'une fiche peut porter, en signes. */
export const WORKER_TITLE_MAX = 200

/**
 * Un titre de session qui peut entrer dans une fiche, donc dans `claude --bg -n` : une ligne (`breaksLine`), ni vide
 * ni bordée de blancs, de 200 signes au plus, et qui ne commence pas par « - » (en argument, il se lirait comme
 * une option). Il passe sans shell : ses autres signes restent du texte.
 */
export const isWorkerTitle = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value === value.trim() && [...value].length <= WORKER_TITLE_MAX && !breaksLine(value) && !value.startsWith('-')

/** Le nom de la fiche d'un brief : le sien, `.json` à la place de `.md` ; null pour un autre nom. */
export const launchCardName = (briefName: unknown): string | null => (typeof briefName === 'string' && briefName.endsWith('.md') ? `${briefName.slice(0, -3)}.json` : null)

/** Le début du nom d'un brief (`briefFileName`), et celui du nom de son fichier d'ajout. */
const BRIEF_HEAD = 'flow-board-brief-'
const ADDITION_HEAD = 'flow-board-ajout-'

/**
 * Le nom du fichier d'ajout d'un brief, que la demande de lancement donne à la discussion principale pour y écrire
 * ce qui varie : celui du brief, `flow-board-ajout-` à la place de `flow-board-brief-` (le même dossier, les mêmes
 * signes, un nom neuf à chaque brief) ; null pour un nom qui n'est pas celui d'un brief.
 */
export const additionName = (briefName: unknown): string | null =>
  typeof briefName === 'string' && briefName.startsWith(BRIEF_HEAD) && briefName.endsWith('.md') && /^[A-Za-z0-9._-]{1,200}$/.test(briefName) ? `${ADDITION_HEAD}${briefName.slice(BRIEF_HEAD.length)}` : null

/** L'envoi d'un groupe qui attend encore sa session, relu du tableau de bord : sa date, son rang, le nom noté de son worktree (null sans nom noté). */
export type PendingSend = { at: number; seq: number; worktree: string | null; theme: unknown }

/**
 * L'envoi en attente d'un groupe de la mission, relu en forme, ou null : un id de groupe hors forme ou porté par
 * plusieurs groupes, un groupe sans envoi ou dont la session est déjà notée (`isAwaitingSession`), une date ou un
 * rang qui ne sont pas des entiers plausibles, un nom de worktree noté hors forme ou en conflit. Le seul lecteur de
 * « l'envoi qui attend » pour la fiche (`launchCard`).
 */
export const pendingSend = (run: Run, groupId: unknown): PendingSend | null => {
  if (!isGroupId(groupId)) return null
  const groups = (run.groups ?? []).filter(g => g.id === groupId)
  if (groups.length !== 1) return null
  const link: GroupLink | null | undefined = groups[0]!.linked
  if (!link || !isAwaitingSession(link)) return null
  if (!isTime(link.at) || !Number.isSafeInteger(link.at)) return null
  if (link.seq !== undefined && sendNumber(link.seq) === undefined) return null
  const seq = sendNumber(link.seq) ?? 1
  if (link.worktreeClash !== undefined) return null
  if (link.worktreeName !== undefined && !isNotedWorktree(link.worktreeName, groupId, seq)) return null
  return { at: link.at, seq, worktree: link.worktreeName ?? null, theme: groups[0]!.name }
}

/**
 * La fiche de lancement de l'envoi en attente d'un groupe, ou null quand elle ne peut pas s'écrire : pas d'envoi
 * noté en forme (`pendingSend`), un id de mission hors forme, dans un dépôt aucun nom de worktree noté, un titre
 * recomposé hors forme (`isWorkerTitle`), un modèle ou un effort (celui d'un choix de conception compris) hors de leur liste. `isRepo` faux (un dossier
 * sans git) : la fiche ne porte pas de worktree, la session reste dans le dossier.
 */
export const launchCard = (run: Run, groupId: unknown, setting: LaunchSetting, isRepo: boolean): LaunchCard | null => {
  const send = pendingSend(run, groupId)
  if (!send || !isGroupId(groupId) || !isSafeId(run.id)) return null
  if (isRepo && send.worktree === null) return null
  const title = workerTitle(run, groupId, send.seq, send.theme)
  if (!isWorkerTitle(title)) return null
  if (!LAUNCH_MODELS.includes(setting?.model) || !LAUNCH_EFFORTS.includes(setting?.effort)) return null
  if (setting.conception !== null && !LAUNCH_EFFORTS.includes(setting.conception)) return null
  return { mission: run.id, group: groupId, at: send.at, seq: send.seq, title, ...(isRepo ? { worktree: send.worktree! } : {}), model: setting.model, effort: setting.effort, conception: setting.conception }
}

/** Le texte d'une fiche, tel qu'il s'écrit sur le disque. */
export const launchCardText = (card: LaunchCard): string => `${JSON.stringify(card, null, 2)}\n`
