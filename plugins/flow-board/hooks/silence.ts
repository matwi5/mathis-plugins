/**
 * Le worker silencieux : chez le manager, un groupe confié à un worker, pas encore rendu (ou reparti chez le worker qui
 * l'avait rendu, mesuré depuis ce départ), qui n'a pas rendu son compte rendu (ni au relais ni par un dépôt du manager)
 * et ne signale plus rien depuis 30 minutes. Le manager reçoit une note,
 * une fois par silence (la date du dernier signal) : vérifier par ListAgents si le worker tourne encore, et, au repos,
 * lui demander où il en est. Le dernier silence signalé tient en mémoire (`notifiedSilences`), et, depuis le redémarrage
 * d'une discussion qui redonnait l'alerte, dans une trace du magasin du plugin, une clé par mission (`silenceKey`),
 * écrite par la discussion qui tient la mission après l'envoi réussi de l'alerte, et effacée avec la mission.
 */

import type { Relay, Run, TicketGroup } from '../types'
import { isTime, shownGroupId, reopenedSince, workingLink } from './basics.ts'
import { isGroupId, sendNumber } from './closing.ts'
import { managerReportAt } from './depot-manager.ts'
import { maxOf } from './timeline.ts'
import { blockingQuestions, OPPOSITION_PREFIX, RELAUNCH_PREFIX, STALE_PREFIX } from './model.ts'
import { type GroupRelay, relayForGroup } from './relay.ts'

/**
 * Les questions ouvertes de la mission sur ce groupe ou sur un de ses tickets : le worker attend leur réponse. Ni celles
 * de la phase Implémentation, ni celles à la cible illisible, que `blockingQuestions` compte pour tous les groupes : une
 * seule ferait taire le silence de tous. Ni celles que le mod pose lui-même (envoi resté sans suite, relance, décisions
 * opposées) : le worker ne les attend pas. Une seule lecture pour l'alerte du manager et la relance du worker.
 */
export const groupQuestions = (run: Run, group: string): number =>
  blockingQuestions(run, { kind: 'group', id: group }).filter(
    q => q.blocks !== undefined && q.blocks !== null && q.blocks.kind !== 'phase' && ![STALE_PREFIX, RELAUNCH_PREFIX, OPPOSITION_PREFIX].some(p => String(q.id).startsWith(p)),
  ).length

/** Le silence au-delà duquel le manager est prévenu. */
const SILENCE_MS = 30 * 60_000

/** Le pas du signal d'activité d'un worker : au plus une écriture de ce signal par 5 minutes. */
export const ACTIVITY_SIGNAL_MS = 5 * 60_000

/**
 * La cadence du signal d'activité du fil principal d'un worker : tout appel d'outil avance la date de son entrée de
 * relais, pour que le manager ne le croie pas silencieux pendant qu'il travaille (`silentWorkers`), mais au plus une
 * fois par `ACTIVITY_SIGNAL_MS`. Rend la fonction qui dit, à chaque appel, s'il faut écrire maintenant (et note alors
 * l'écriture, tentée ou non : un échec ne se réessaie qu'au pas suivant). La date vit en mémoire du processus : après un
 * redémarrage, le premier appel écrit. Une date hors forme n'écrit pas ; une horloge qui recule écrit.
 */
export const activityCadence = (): ((now: number) => boolean) => {
  let lastAt: number | null = null
  return now => {
    if (!isTime(now)) return false
    if (lastAt !== null && now >= lastAt && now - lastAt < ACTIVITY_SIGNAL_MS) return false
    lastAt = now
    return true
  }
}

/** Un groupe dont le worker se tait : son id et la date de son dernier signal (la clé du silence). */
export type SilentWorker = { group: string; lastAt: number }

/**
 * Les groupes en vol (ou repartis chez leur worker : `inFlight`) dont le worker se tait depuis `SILENCE_MS` à `now`, hors d'un groupe qui a une question ouverte sur
 * lui ou un de ses tickets (`groupQuestions`) : la question répondue, le silence se mesure de nouveau, depuis le dernier
 * signal. Le dernier signal est celui que le relais garde
 * pour cet envoi ; sans entrée de relais, l'envoi lui-même, seulement quand une session est notée sur le lien (un worker
 * lancé sans outil flow n'écrit jamais au relais) : sans elle, le worker n'est peut-être pas lancé (demande restée dans
 * le prompt), rien ne mesure son silence. Un groupe reparti chez son worker se mesure, lui, depuis « reparti le » (ou le
 * dernier signal relayé depuis), session notée ou non : son worker a déjà rendu une fois, il est lancé. Une date hors
 * forme, ou dans le futur, ne mesure rien. Relais absent ou illisible : aucun.
 */
export const silentWorkers = (run: Run, relay: Relay | null, now: number): SilentWorker[] => {
  if (!relay || !isTime(now)) return []
  const out: SilentWorker[] = []
  for (const g of Array.isArray(run.groups) ? run.groups : []) {
    const flight = inFlight(run, relay, g)
    if (!flight) continue
    // Une question ouverte sur le groupe ou un de ses tickets : le worker attend sa réponse, son silence ne se mesure pas.
    if (groupQuestions(run, g.id) > 0) continue
    const { link, relayed, since } = flight
    // Reparti chez son worker : depuis « reparti le », ou le dernier signal relayé de ce worker s'il est plus récent.
    const lastAt =
      since !== undefined
        ? maxOf([relayed?.at, relayed?.last?.at].filter(isTime), since)
        : relayed
          ? isTime(relayed.last?.at)
            ? Math.max(relayed.at, relayed.last!.at)
            : relayed.at
          : typeof link.session === 'string' && link.session !== ''
            ? link.at
            : Number.NaN
    if (!isTime(lastAt) || lastAt > now || now - lastAt < SILENCE_MS) continue
    out.push({ group: g.id, lastAt })
  }
  return out
}

/**
 * Un groupe en vol : confié (un lien daté), sans compte rendu, ni déposé par le manager ni au relais pour cet envoi ; son
 * lien et son entrée de relais (absente : rien relayé encore). Ou un groupe reparti chez son worker, sûrement
 * (`isReopened` : un doute n'a pas de date d'où mesurer) : son lien rendu, son entrée de relais et `since`, sa date
 * « reparti le », d'où le silence se mesure ; seul un compte rendu posé depuis (au relais ou par le manager) le dit
 * rendu, celui de son premier retour ne compte pas. Le seul prédicat de la mesure du silence et de la trace.
 */
const inFlight = (run: Run, relay: Relay, g: TicketGroup | undefined): { link: NonNullable<TicketGroup['linked']>; relayed: GroupRelay | undefined; since?: number } | null => {
  const link = g?.linked
  // « Reparti le » en valeur absolue (une date future gardée en négatif) : dans le futur, rien ne s'en mesure.
  const since = link === undefined ? reopenedSince(g) : undefined
  if (g && since !== undefined) {
    const back = g.delegated!
    if (!isTime(back.at) || (managerReportAt(back) ?? -1) > since) return null
    const relayed = relayForGroup(relay, g, run.groups, back) ?? undefined
    return relayed?.report !== undefined && isTime(relayed.report.at) && relayed.report.at > since ? null : { link: back, relayed, since }
  }
  if (!g || !link || typeof link !== 'object' || !isTime(link.at) || managerReportAt(link) !== undefined) return null
  const relayed = relayForGroup(relay, g, run.groups, link) ?? undefined
  return relayed?.report !== undefined ? null : { link, relayed }
}

/** La clé de `$.store` de la trace des alertes de silence déjà données pour la mission `runId` : une clé par mission. */
export const silenceKey = (runId: string): string => `silence-alert:${runId}`

/** Une alerte déjà donnée : le groupe, le numéro de son envoi d'alors et la date du dernier signal qu'elle a signalé. */
export type SilenceAlert = {
  group: string
  send: number
  lastAt: number
}

/**
 * La trace des alertes de silence déjà données pour une mission (`silenceKey`) : écrite par la discussion qui la tient
 * (`by`, son id), juste après l'envoi réussi d'une alerte (`at`), pour qu'un redémarrage de cette discussion ne la
 * redonne pas. Une entrée par groupe signalé, au plus autant que la mission a de groupes.
 */
export type SilenceTrace = {
  v: 1
  run: string
  by: string
  at: number
  alerts: SilenceAlert[]
}

/** Un id de discussion gardé dans la trace : une chaîne non vide et courte. */
const BY_MAX = 200

/** Le numéro de l'envoi en cours d'un groupe en vol (ou reparti chez son worker : celui de son lien rendu) : celui de son lien, 1 sans numéro ; rien sans lien en forme. */
const sendOf = (g: TicketGroup | undefined): number | undefined => {
  const link = workingLink(g)
  if (!link || typeof link !== 'object') return undefined
  return link.seq === undefined ? 1 : sendNumber(link.seq)
}

/**
 * La trace relue, bornée à la lecture : null (aucune trace, l'alerte part) pour une valeur absente ou hors forme, d'une
 * autre mission que `run`, d'une autre discussion que `by`, datée dans le futur (la trace ou un dernier signal), avec
 * plus d'entrées que la mission n'a de groupes ou un groupe en double. Une seule entrée fautive écarte toute la trace.
 */
export const soundSilenceTrace = (raw: unknown, run: Run, by: string, now: number): SilenceTrace | null => {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw) || !isTime(now)) return null
  const x = raw as Record<string, unknown>
  if (x.v !== 1 || x.run !== run.id || typeof x.by !== 'string' || x.by === '' || x.by.length > BY_MAX || x.by !== by) return null
  if (!isTime(x.at) || x.at > now || !Array.isArray(x.alerts)) return null
  const groups = Array.isArray(run.groups) ? run.groups.length : 0
  if (x.alerts.length > groups) return null
  const alerts: SilenceAlert[] = []
  for (const a of x.alerts as unknown[]) {
    if (a === null || typeof a !== 'object' || Array.isArray(a)) return null
    const { group, send, lastAt } = a as Record<string, unknown>
    if (!isGroupId(group) || sendNumber(send) === undefined || !isTime(lastAt) || lastAt > now) return null
    if (alerts.some(b => b.group === group)) return null
    alerts.push({ group, send: send as number, lastAt })
  }
  return { v: 1, run: run.id, by, at: x.at, alerts }
}

/** Les silences déjà signalés d'après la trace : même groupe, même numéro d'envoi en cours, même dernier signal. */
export const alreadyAlerted = (trace: SilenceTrace | null, run: Run, silent: readonly SilentWorker[]): SilentWorker[] => {
  if (!trace) return []
  const groups = Array.isArray(run.groups) ? run.groups : []
  return silent.filter(s => {
    const send = sendOf(groups.find(g => g?.id === s.group))
    return send !== undefined && trace.alerts.some(a => a.group === s.group && a.send === send && a.lastAt === s.lastAt)
  })
}

/**
 * La trace à écrire après une alerte entrée (`signaled`) : celle relue juste avant (`prev`, de cette discussion
 * seulement : jamais une entrée d'une autre recopiée sous `by`), réduite aux groupes encore en vol sous le même numéro
 * d'envoi (un groupe rendu, renvoyé ou absent du plan en sort), puis les groupes signalés, chacun sous son envoi en
 * cours (un groupe absent du plan ne s'ajoute pas).
 */
export const nextSilenceTrace = (prev: SilenceTrace | null, run: Run, relay: Relay | null, by: string, signaled: readonly SilentWorker[], now: number): SilenceTrace => {
  const groups = Array.isArray(run.groups) ? run.groups : []
  const groupOf = (id: string) => groups.find(g => g?.id === id)
  const kept = (prev && prev.by === by ? prev.alerts : []).filter(a => {
    const g = groupOf(a.group)
    return !signaled.some(s => s.group === a.group) && relay !== null && inFlight(run, relay, g) !== null && sendOf(g) === a.send
  })
  const added = signaled
    .filter((s, i) => signaled.findIndex(t => t.group === s.group) === i)
    .flatMap(s => {
      const send = sendOf(groupOf(s.group))
      return send === undefined || !isGroupId(s.group) ? [] : [{ group: s.group, send, lastAt: s.lastAt }]
    })
  return { v: 1, run: run.id, by, at: now, alerts: [...kept, ...added] }
}

/**
 * Garde la trace après une alerte entrée. `isHeld` relit d'abord la mission (encore active ici, tenue par cette
 * discussion, pas effacée) : sinon rien n'est écrit ; puis la trace est relue sans cache (illisible : rien n'est écrit,
 * la mémoire fait foi jusqu'au redémarrage) et réécrite aussitôt par `nextSilenceTrace` ; `isGone` juste après : la
 * mission effacée pendant l'écriture, sa clé est retirée, pour ne pas renaître après son effacement. Aucune autre clé.
 */
export async function keepSilenceTrace(
  $: any,
  o: { run: Run; relay: Relay | null; by: string; signaled: readonly SilentWorker[]; now: number; isHeld: () => Promise<boolean>; isGone: () => Promise<boolean> },
): Promise<void> {
  const key = silenceKey(o.run.id)
  if (!(await o.isHeld())) return
  // La relecture qui décide du contenu, au plus près de l'écriture.
  let raw: unknown
  try {
    raw = await $.store.get(key)
  } catch {
    return
  }
  await $.store.set(key, nextSilenceTrace(soundSilenceTrace(raw, o.run, o.by, o.now), o.run, o.relay, o.by, o.signaled, o.now))
  if (await o.isGone()) await $.store.delete(key)
}

/** Un id court de session d'arrière-plan (`claude --bg`) en forme : exactement 8 signes hexadécimaux minuscules. */
const SHORT_ID = /^[0-9a-f]{8}$/

/**
 * Les ids courts des sessions des groupes silencieux, lus sur le lien noté de leur envoi (`linked.session`, l'id court
 * que le lancement par `claude --bg` a imprimé, ou relevé au relais) : seulement en forme (`SHORT_ID`), pour un groupe
 * à l'id en forme (`isGroupId`), et jamais sur un envoi marqué `sessionClash`. Une ligne « Remote Control · offline »
 * de ListAgents ne montre que la référence de la session, jamais son id court ; un id `local_…` de l'app n'est pas en
 * forme : aucune commande pour lui.
 */
const offlineIds = (run: Run | undefined, silent: readonly SilentWorker[]): { group: string; id: string }[] => {
  const groups = run && Array.isArray(run.groups) ? run.groups : []
  return silent.flatMap(s => {
    const link = workingLink(groups.find(g => g?.id === s.group))
    // Un envoi marqué `sessionClash` (deux sessions ont déclaré le groupe) : l'id noté n'est pas sûr, aucune commande.
    if (!link || (link as { sessionClash?: unknown }).sessionClash !== undefined) return []
    const session = link.session
    return isGroupId(s.group) && typeof session === 'string' && SHORT_ID.test(session) ? [{ group: s.group, id: session }] : []
  })
}

/**
 * La branche « hors ligne » de la note : ListAgents montre le worker « Remote Control · offline ». Claude ne lance
 * jamais de commande `claude` : pour un groupe dont la note donne l'id court (`offlineIds`), il demande à la personne
 * de taper `! claude attach <id court>` (mesuré le 25/11/2026 sur une session d'arrière-plan au repos puis arrêtée :
 * elle rend la main aussitôt et réveille une session arrêtée, sous une nouvelle référence ; sur un worker hors ligne,
 * vu une fois le 22/11/2026, non reproduit) ; sans id, il dit seulement que le worker est hors ligne. Puis il relit
 * ListAgents et n'écrit qu'à la session qu'il y voit, sous la référence relue. En auto, la demande est une question
 * bloquante pour chaque groupe montré hors ligne, et seulement eux, sous un id neuf à chaque épisode, retirée une fois
 * la session revenue (une question ouverte tait l'alerte de silence du groupe).
 */
const offlineBranch = (ids: readonly { group: string; id: string }[], isAuto: boolean): string => {
  const given = ids.length > 0 ? `for a group listed here, ${ids.map(x => `group ${x.group}: short id ${x.id}`).join(', ')}, ask the user to type \`! claude attach <its short id>\` in this discussion (measured on an idle and a stopped background session: it returns at once and wakes a stopped one, under a new reference; seen once to wake an offline one); for any other group, ` : ''
  const how = isAuto
    ? ` In auto mode too, this waits for the user: for each group ListAgents shows offline, and only for those, send a blocking question on that group with "waiting" of the flow tool, {"id": "offline-<group id>-<n>", "group": "<group id>", "text": "<the request: first the group and its last signal time, then its short id if given here, with no question mark before them>"}, <n> being 1 the first time and the next number when that id was already answered; go on with what does not depend on it. As soon as the user says it is done, or ListAgents shows the session again, withdraw that question: {"waiting": [{"id": "<its id>", "answered": true}]} (an open question keeps the group's silence from being measured).`
    : ''
  return ` If ListAgents shows it « Remote Control · offline », never run a claude command yourself: ${given}tell the user the worker is offline, with no command to type.${how} Once the user has woken it, run ListAgents again and write by SendMessage only to the session it shows, under the reference it shows now (a woken session gets a new reference); a worker that ListAgents no longer shows at all: tell the user, with no command.`
}

/**
 * La note au manager, en anglais (une consigne à Claude), la même dans les deux modes ; en auto, sans attendre, sauf la
 * demande de la branche « hors ligne » ; `run` donne les ids courts des sessions des groupes (`offlineIds`), et « reparti
 * le » d'un groupe reparti chez son worker (`reopenedSince`), dont seul un compte rendu posé depuis compte.
 */
export const silenceNote = (silent: readonly SilentWorker[], isAuto: boolean, run?: Run): string => {
  const groupsOf = run && Array.isArray(run.groups) ? run.groups : []
  const hhmm = (at: number) => new Date(at).toISOString().slice(11, 16)
  const groups = silent
    .map(s => {
      const since = reopenedSince(groupsOf.find(g => g?.id === s.group))
      return `group ${shownGroupId(s.group)} (${since !== undefined ? `reopened in its worker at ${hhmm(since)} UTC, ` : ''}last signal ${hhmm(s.lastAt)} UTC)`
    })
    .join(', ')
  const isAnyReopened = silent.some(s => reopenedSince(groupsOf.find(g => g?.id === s.group)) !== undefined)
  return `flow-board: no signal for ${SILENCE_MS / 60_000} minutes from the worker of ${groups}, and no final report in the relay${isAnyReopened ? ' (for a reopened group: none since it was reopened)' : ''}. Check with ListAgents whether it still runs: if it is working, nothing to do. If it is idle, write to it by SendMessage to ask where it stands: to resume its work, or to leave its final report if its tickets are done (it may be waiting for a review to come back).${isAuto ? ' Auto mode: do it now, without waiting for the user.' : ' Then tell the user what you found.'}${offlineBranch(offlineIds(run, silent), isAuto)}`
}
