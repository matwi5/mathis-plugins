// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { appSessionOf, launchFirstLine, parseCard, soundCard, type LaunchCard } from '../hooks/launch.ts'
import { applyCardChange, cardsListFile } from '../hooks/cards-list.ts'
import { discussionsToClose, discussionsToCloseBoth, mergeToClose } from '../hooks/discussions.ts'
import { closable } from '../hooks/missions-coo.ts'
import { closeDelivered, emptyBoard, newRun } from '../hooks/model.ts'
import { missionSessionsArchiveText, unmarkedAskText } from '../hooks/closing.ts'
import { retroCardId } from '../hooks/retro-coo.ts'
import type { Board, Run, RunLaunch } from '../types'
import { PANE, PLUGIN, openCoo, seedBoard, settle, start, stored, world, writeBoard, type World } from './monde-coordination.ts'
import { pressAny } from './page-coo.ts'

// L'id d'app (`local_…`) d'une discussion que le COO ouvre par start_session pour le lancement d'une carte : gardé une
// fois sur la carte de ce lancement (`launch.app`), lu seulement à la fermeture de la discussion de la mission archivée.
// Invariant : « L'id d'app gardé pour une mission ne désigne jamais une autre discussion que celle que le lancement de
// cette mission a ouverte : il n'est écrit qu'une fois, depuis la réponse de start_session de ce lancement, jamais deviné
// ni recalculé, et dans le doute (valeur hors forme, deux valeurs différentes, lecture ratée) il est absent. »

const T0 = 900_000_000
const MIN = 60_000
const START_SESSION = 'mcp__ccd_session__start_session'
/** Le nom des fichiers du projet de ces tests (racine vide) sur ce poste, comme `coordinationName`. */
const PROJECT = 'sans-projet-811c9dc5'
const LIST = `flow-board/coordination/${PROJECT}.cartes.json`
const KEY = 'coo-cards:'
const CARD_ID = 'kcartea01'
const LAUNCH = 'labcdefgh12'
const APP = 'local_4f2a9c'
const APP2 = 'local_7b1d3e'
const UUID = '0b6f1c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e'
const UUID2 = '1c7a2d3f-4e5b-4c6d-9e0f-1a2b3c4d5e6f'
const COO_UUID = '2d8b3e4a-5f6c-4d7e-8f9a-2b3c4d5e6f7a'

const CARD = { title: 'Export CSV des tickets', start: 'grill-with-docs', askMatt: 'l. 19', alts: ['to-spec'], mode: 'manual', modeWhy: 'cadrage', effort: 'high', effortWhy: 'cadrage', folder: 'export-csv', goal: 'Objectif de test.' }

/** Une carte en forme, lancée par `LAUNCH` à `at` (sans `launch` quand `at` est null). */
const card = (at: number | null = T0 - MIN, over: Partial<NonNullable<LaunchCard['launch']>> = {}): LaunchCard => {
  const parsed = parseCard(CARD, T0 - 10 * MIN, CARD_ID)
  if ('refused' in parsed) throw new Error(parsed.refused)
  return at === null ? parsed.card : { ...parsed.card, launch: { id: LAUNCH, at, mode: 'manual', ...over } }
}

/** Pose la liste des cartes : au fichier (par la fin de son chemin, et à son chemin entier s'il est déjà écrit) et dans le stockage. */
const putCards = (w: World, cards: unknown[]) => {
  const file = cardsListFile('', cards)
  w.files[LIST] = JSON.stringify(file)
  for (const k of Object.keys(w.files)) if (k.startsWith('/') && k.endsWith(`/${LIST}`)) w.files[k] = JSON.stringify(file)
  w.mem[KEY] = JSON.parse(JSON.stringify(file))
}
const listText = (w: World): string | undefined => {
  const p = Object.keys(w.files).find(k => k.startsWith('/') && k.endsWith(`/${LIST}`))
  return p ? w.files[p] : w.mem[KEY] === undefined ? undefined : JSON.stringify(w.mem[KEY])
}
/** Tout ce qui garde la liste (chaque fichier de la liste et le stockage) : rien n'a changé quand il est le même. */
const listState = (w: World): string => JSON.stringify([Object.entries(w.files).filter(([k]) => k.endsWith(LIST)).sort(), w.mem[KEY]])
/** La carte du lancement telle que la liste la garde. */
const launchOf = (w: World): Record<string, unknown> | undefined => (JSON.parse(listText(w) ?? '{"cards":[]}').cards as any[]).find(c => c.id === CARD_ID)?.launch

/** Le COO ouvert ici, la liste des cartes posée ; `answer` : la réponse que l'app donne à start_session (modifiable). */
const cooWithCard = async ($: any, on: any, cards: unknown[] = [card()]) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  const answer = { result: `Started session ${APP}` as unknown, isError: false, deny: undefined as string | undefined, queue: [] as string[] }
  on('tool.call', { tool: START_SESSION }, () => {
    if (answer.deny !== undefined) return { deny: answer.deny }
    const result = answer.queue.shift() ?? answer.result
    return { result, text: String(result), isError: answer.isError }
  })
  putCards(w, cards)
  seedBoard(w)
  await start($)
  expect(await openCoo($, clock)).toMatch(/held by this discussion/)
  await settle(clock, 4)
  return { clock, w, answer }
}

/** Le premier message d'une mission lancée par une carte : la ligne de lancement, telle que le texte de lancement la donne. */
const firstMessage = (launch = LAUNCH) => `/mattpocock-skills:grill-with-docs Exporter les tickets en CSV. ${launchFirstLine(launch)}`

const startSession = async ($: any, clock: any, prompt = firstMessage(), agentId?: string) => {
  const ran = await $.tool.call({ tool: START_SESSION, title: 'Export CSV des tickets', initiation: 'user_asked', prompt, ...(agentId !== undefined ? { agentId } : {}) } as any)
  await settle(clock, 3)
  return ran
}

// ─── L'écriture, chez le COO ──────────────────────────────────────────────

test('chez le COO, la réponse de start_session à un lancement de carte : son id d’app va sur la carte du lancement, une fois', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w } = await cooWithCard($, on)
  const ran: any = await startSession($, clock)
  // L'outil rend la réponse de l'app telle quelle.
  expect(String(ran.result)).toBe(`Started session ${APP}`)
  expect(launchOf(w)).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual', app: APP })
  // La carte ne change pas autrement : ses entrées et son rang restent.
  const kept = (JSON.parse(listText(w) ?? '{}').cards as any[]).find(c => c.id === CARD_ID)
  expect({ ...kept, launch: undefined }).toEqual({ ...JSON.parse(JSON.stringify(card())), launch: undefined })
})

test('de bout en bout : « ▶ Lancer en manuel » sur une carte qui a des entrées et un rang, puis start_session : seul le lancement de la carte change, avec son id d’app', { timeoutMs: 20000 }, async ($, on) => {
  const ready = { ...card(null), entries: ['R12'], rank: 1 }
  const { clock, w } = await cooWithCard($, on, [ready])
  const before = (JSON.parse(listText(w) ?? '{}').cards as any[]).find(c => c.id === CARD_ID)
  expect(before).toMatchObject({ entries: ['R12'], rank: 1 })
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(ui, { key: `coo-card-manual-${CARD_ID}` })
  await ui.unmount()
  await settle(clock, 2)
  const launch = Object.keys(w.mem).find(k => k.startsWith('coo-launch:'))?.slice('coo-launch:'.length) ?? ''
  expect(launch).toMatch(/^l[a-z0-9]{8,24}$/)
  // Le premier message, tel que le texte de lancement le demande : la ligne de lancement telle quelle.
  expect(w.fills.at(-1) ?? '').toContain(launchFirstLine(launch))
  await startSession($, clock, firstMessage(launch))
  const after = (JSON.parse(listText(w) ?? '{}').cards as any[]).find(c => c.id === CARD_ID)
  expect(after.launch).toMatchObject({ id: launch, mode: 'manual', app: APP })
  expect({ ...after, launch: undefined }).toEqual({ ...before, launch: undefined })
})

test('un doute vu par la discussion reste, même quand l’écriture de sa marque a raté : une troisième réponse ne garde pas le premier id', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, answer } = await cooWithCard($, on)
  await startSession($, clock)
  expect(launchOf(w)?.app).toBe(APP)
  w.probe.refuseWrite = path => path.endsWith(`/${LIST}`)
  w.probe.refuseStore = key => key === KEY
  answer.result = `Started session ${APP2}`
  await startSession($, clock)
  w.probe.refuseWrite = undefined
  w.probe.refuseStore = undefined
  expect(launchOf(w)?.app).toBe(APP)
  answer.result = `Started session ${APP}`
  await startSession($, clock)
  expect(launchOf(w)).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual', appDoubt: true })
})

test('un start_session refusé ou interrompu par la personne n’ouvre rien et ne met pas le lancement en doute : la reprise qui réussit garde son id d’app', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, answer } = await cooWithCard($, on)
  answer.isError = true
  for (const refusal of ['The user doesn\'t want to proceed with this tool use.', 'Interrupted by user']) {
    answer.result = refusal
    await startSession($, clock)
  }
  expect(launchOf(w)?.app).toBeUndefined()
  answer.isError = false
  answer.result = `Started session ${APP}`
  await startSession($, clock)
  expect(launchOf(w)).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual', app: APP })
})
test('la première écriture ratée, puis un autre id : aucun des deux ne s’écrit', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, answer } = await cooWithCard($, on)
  const before = listState(w)
  w.probe.refuseWrite = path => path.endsWith(`/${LIST}`)
  w.probe.refuseStore = key => key === KEY
  await startSession($, clock)
  w.probe.refuseWrite = undefined
  w.probe.refuseStore = undefined
  answer.result = `Started session ${APP2}`
  await startSession($, clock)
  expect(listState(w)).toBe(before)
})

test('la marque de doute ratée se retente au relevé suivant du siège, sans nouvelle réponse', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, answer } = await cooWithCard($, on)
  await startSession($, clock)
  w.probe.refuseWrite = path => path.endsWith(`/${LIST}`)
  w.probe.refuseStore = key => key === KEY
  answer.result = `Started session ${APP2}`
  await startSession($, clock)
  w.probe.refuseWrite = undefined
  w.probe.refuseStore = undefined
  expect(launchOf(w)?.app).toBe(APP)
  await $.prompt.submit({ text: 'et ?', origin: { kind: 'composer' } } as any)
  await settle(clock, 3)
  expect(launchOf(w)).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual', appDoubt: true })
})

test('une seconde réponse différente au-delà des 10 minutes du clic pose quand même la marque de doute', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, answer } = await cooWithCard($, on, [card(T0 - 10 * MIN, { app: APP })])
  answer.result = `Started session ${APP2}`
  await startSession($, clock)
  expect(launchOf(w)).toEqual({ id: LAUNCH, at: T0 - 10 * MIN, mode: 'manual', appDoubt: true })
})

test('un appel qui n’est pas net met le lancement en doute : aucun id ne s’écrit ensuite', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await cooWithCard($, on)
  const before = listState(w)
  // Deux lancements nommés : rien n'est écrit, mais ce lancement est en doute.
  await startSession($, clock, `${firstMessage()} ${launchFirstLine('lzzzzzzzz99')}`)
  expect(listState(w)).toBe(before)
  // Une réponse nette ensuite n'écrit rien.
  await startSession($, clock)
  expect(listState(w)).toBe(before)
})

test('un spécialiste, ou un appel en erreur, sur un lancement dont l’id est déjà écrit : la marque de doute', { timeoutMs: 30000 }, async ($, on) => {
  const second = caseCard(0)
  const { clock, w, answer } = await cooWithCard($, on, [card(T0 - MIN, { app: APP }), { ...second, launch: { ...second.launch!, app: APP2 } }])
  await startSession($, clock, firstMessage(), 'agent-1')
  expect(launchOf(w)).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual', appDoubt: true })
  // Un appel revenu en erreur a peut-être ouvert une discussion : le doute aussi.
  answer.isError = true
  await startSession($, clock, firstMessage(caseLaunch(0)))
  expect(caseOf(w, 0)).toEqual({ id: caseLaunch(0), at: T0 - MIN, mode: 'manual', appDoubt: true })
})

test('une carte de rétro : aucun id d’app écrit, et une mission de rétro n’en a jamais', { timeoutMs: 20000 }, async ($, on) => {
  const retro = { ...card(), start: 'retro' as const, of: 'mission-etudiee' }
  expect(soundCard(JSON.parse(JSON.stringify(retro)))).not.toBeNull()
  const { clock, w } = await cooWithCard($, on, [retro])
  const before = listState(w)
  await startSession($, clock)
  expect(listState(w)).toBe(before)
  const run = archived('Rétrospective · A', UUID, runLaunch({ start: 'retro', of: 'mission-etudiee' } as Partial<RunLaunch>))
  expect(appSessionOf(run, [{ ...card(T0 - MIN, { app: APP }), of: 'mission-etudiee' }])).toBeUndefined()
  expect(appSessionOf(archived('A', UUID), [card(T0 - MIN, { app: APP })], id => id === LAUNCH)).toBeUndefined()
})

/** La carte `i` d'un monde à plusieurs cas : son id, son dossier et son lancement à elle, lancée il y a une minute. */
const caseCard = (i: number): LaunchCard => ({ ...card(), id: `kcas${i}aaaa`, folder: `export-csv-${i}`, launch: { id: caseLaunch(i), at: T0 - MIN, mode: 'manual' } })
const caseLaunch = (i: number): string => `lcas${i}aaaaaa`
/** Le lancement de la carte `i` tel que la liste le garde. */
const caseOf = (w: World, i: number): Record<string, unknown> | undefined => (JSON.parse(listText(w) ?? '{"cards":[]}').cards as any[]).find(c => c.id === `kcas${i}aaaa`)?.launch

test('un id précédé ou suivi d’un signe hors forme n’est jamais coupé en un id plus court : rien n’est écrit, chaque cas sur sa carte', { timeoutMs: 30000 }, async ($, on) => {
  const bads = [`Started session ${APP}:cd`, `Started session ${APP}/x`, `Started session ${APP}é`, `Started session ${APP}.cd`, `Started session ${APP},cd`, `Started session ${APP}\\cd`, `Started session x-${APP}`, `Started session /${APP}`, { content: [{ type: 'text', text: `Started session ${APP}\\cd` }] }]
  const { clock, w, answer } = await cooWithCard($, on, bads.map((_, i) => caseCard(i)))
  for (const [i, bad] of bads.entries()) {
    answer.result = bad
    await startSession($, clock, firstMessage(caseLaunch(i)))
    expect(caseOf(w, i)).toEqual({ id: caseLaunch(i), at: T0 - MIN, mode: 'manual' })
  }
})

test('une ponctuation de fin de phrase après l’id, une fin de ligne avant, ou la réponse en objet, se lisent', { timeoutMs: 20000 }, async ($, on) => {
  const goods = [{ content: [{ type: 'text', text: `Started session ${APP}.` }] }, { content: [{ type: 'text', text: `Started session\n${APP}` }] }, `Started session « ${APP} ».`]
  const { clock, w, answer } = await cooWithCard($, on, goods.map((_, i) => caseCard(i)))
  for (const [i, good] of goods.entries()) {
    answer.result = good
    await startSession($, clock, firstMessage(caseLaunch(i)))
    expect(caseOf(w, i)?.app).toBe(APP)
  }
})

test('le même lancement revu : la même valeur ne change rien ; une autre pose la marque de doute, que rien ne retire ensuite', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, answer } = await cooWithCard($, on)
  await startSession($, clock)
  await startSession($, clock)
  expect(launchOf(w)).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual', app: APP })
  answer.result = `Started session ${APP2}`
  await startSession($, clock)
  expect(launchOf(w)).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual', appDoubt: true })
  // Ni la première valeur, ni une troisième, ne reviennent.
  answer.result = `Started session ${APP}`
  await startSession($, clock)
  answer.result = 'Started session local_9c9c9c'
  await startSession($, clock)
  expect(launchOf(w)).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual', appDoubt: true })
})

test('deux réponses différentes coup sur coup, sans attendre : jamais un seul des deux ids', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, answer } = await cooWithCard($, on)
  answer.queue = [`Started session ${APP}`, `Started session ${APP2}`]
  const first = $.tool.call({ tool: START_SESSION, title: 't', initiation: 'user_asked', prompt: firstMessage() } as any)
  const second = $.tool.call({ tool: START_SESSION, title: 't', initiation: 'user_asked', prompt: firstMessage() } as any)
  await Promise.all([first, second])
  await settle(clock, 3)
  // Selon l'ordre où les réponses reviennent, aucun id n'est écrit, ou la marque de doute le remplace : jamais un id seul.
  expect(launchOf(w)?.id).toBe(LAUNCH)
  expect(launchOf(w)?.app).toBeUndefined()
})

test('rien n’est écrit : un spécialiste, une erreur ou un refus, zéro ou deux lancements, zéro ou deux ids, un id hors forme, aucune carte ; chaque cas sur sa carte, et l’outil rend ce que l’app rend', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w, answer } = await cooWithCard($, on, Array.from({ length: 8 }, (_, i) => caseCard(i)))
  const bare = (i: number) => expect(caseOf(w, i)).toEqual({ id: caseLaunch(i), at: T0 - MIN, mode: 'manual' })
  // Un spécialiste : le fil principal seul.
  await startSession($, clock, firstMessage(caseLaunch(0)), 'agent-1')
  bare(0)
  // Une erreur, un refus.
  answer.isError = true
  expect(((await startSession($, clock, firstMessage(caseLaunch(1)))) as any).isError).toBe(true)
  bare(1)
  answer.isError = false
  answer.deny = 'refusé'
  expect(((await startSession($, clock, firstMessage(caseLaunch(2)))) as any).deny).toBe('refusé')
  bare(2)
  answer.deny = undefined
  // Zéro ou deux ids de lancement dans le premier message.
  const before = listState(w)
  await startSession($, clock, 'Un message sans ligne de lancement.')
  expect(listState(w)).toBe(before)
  await startSession($, clock, `${firstMessage(caseLaunch(3))} ${launchFirstLine(caseLaunch(4))}`)
  bare(3)
  bare(4)
  // Zéro ou deux ids local_… distincts dans la réponse, ou un id hors forme.
  answer.result = 'Started session (sans id)'
  await startSession($, clock, firstMessage(caseLaunch(5)))
  bare(5)
  answer.result = `Started session ${APP} (see also ${APP2})`
  await startSession($, clock, firstMessage(caseLaunch(6)))
  bare(6)
  answer.result = `Started session local_${'x'.repeat(120)}`
  await startSession($, clock, firstMessage(caseLaunch(7)))
  bare(7)
  // Aucune carte n'a ce lancement.
  answer.result = `Started session ${APP}`
  const all = listState(w)
  await startSession($, clock, firstMessage('lzzzzzzzz99'))
  expect(listState(w)).toBe(all)
})

test('rien n’est écrit pour un lancement de 10 minutes ou plus', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w } = await cooWithCard($, on, [card(T0 - 10 * MIN)])
  const before = listState(w)
  await startSession($, clock)
  expect(listState(w)).toBe(before)
})

test('la liste des cartes illisible, ou son écriture refusée : rien n’est gardé, sans nouvel essai, et l’outil répond', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w } = await cooWithCard($, on)
  const before = listState(w)
  w.probe.refuseWrite = path => path.endsWith(`/${LIST}`)
  w.probe.refuseStore = key => key === KEY
  const ran: any = await startSession($, clock)
  expect(String(ran.result)).toBe(`Started session ${APP}`)
  w.probe.refuseWrite = undefined
  w.probe.refuseStore = undefined
  await settle(clock, 5)
  expect(listState(w)).toBe(before)
  // Illisible : rien n'est réécrit.
  for (const k of Object.keys(w.files)) if (k.endsWith(LIST)) w.files[k] = 'pas du json'
  w.mem[KEY] = 'pas une liste'
  const broken = listState(w)
  const again: any = await startSession($, clock)
  expect(String(again.result)).toBe(`Started session ${APP}`)
  expect(listState(w)).toBe(broken)
})

// ─── La forme gardée ──────────────────────────────────────────────────────

test('soundCard garde app seulement en forme, et appDoubt seulement à true ; la carte reste en forme sans eux', () => {
  const raw = (over: Record<string, unknown>) => ({ ...JSON.parse(JSON.stringify(card())), launch: { id: LAUNCH, at: T0 - MIN, mode: 'manual', ...over } })
  expect(soundCard(raw({ app: APP }))?.launch).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual', app: APP })
  expect(soundCard(raw({ appDoubt: true }))?.launch).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual', appDoubt: true })
  for (const bad of [UUID, 'local_', 'local_a b', `local_${'x'.repeat(120)}`, 42, null, '<id>'])
    expect(soundCard(raw({ app: bad }))?.launch).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual' })
  for (const bad of ['true', 1, false, null]) expect(soundCard(raw({ appDoubt: bad }))?.launch).toEqual({ id: LAUNCH, at: T0 - MIN, mode: 'manual' })
})

test('une carte relue puis réécrite par set, put ou rank garde app et appDoubt tels quels', () => {
  const withApp = card(T0 - MIN, { app: APP })
  const withDoubt = { ...card(T0 - MIN, { appDoubt: true }), id: 'kcarteb01' }
  const list = [JSON.parse(JSON.stringify(withApp)), JSON.parse(JSON.stringify(withDoubt))]
  const set = applyCardChange(list, { kind: 'set', id: CARD_ID, card: soundCard(list[0])! })!
  expect(soundCard(set.list[0])?.launch?.app).toBe(APP)
  const put = applyCardChange(list, { kind: 'put', cards: [soundCard(list[1])!] })!
  expect(soundCard(put.list.find(c => (c as any).id === 'kcarteb01'))?.launch?.appDoubt).toBe(true)
  const rank = applyCardChange(list, { kind: 'rank', ids: [] })!
  expect(soundCard(rank.list[0])?.launch?.app).toBe(APP)
  expect(soundCard(rank.list[1])?.launch?.appDoubt).toBe(true)
})

// ─── La lecture ───────────────────────────────────────────────────────────

const runLaunch = (over: Partial<RunLaunch> = {}): RunLaunch => ({ id: LAUNCH, card: CARD_ID, at: T0 - MIN, folder: 'export-csv', start: 'grill-with-docs', mode: 'manual', ...over })
/** Une mission close, archivée par un clic, née dans `bornIn`, rattachée au lancement `launch` (null : sans rattachement). */
const archived = (title: string, bornIn?: string, launch: RunLaunch | null = runLaunch(), owner?: string): Run =>
  ({ ...newRun('implement', T0 - 90 * MIN, title), status: 'done', finishedAt: T0 - 20_000, archivedAt: T0 - 10_000, archivedBy: { by: 'clic', at: T0 - 10_000 }, ...(bornIn !== undefined ? { bornIn } : {}), ...(owner !== undefined ? { owner } : {}), ...(launch ? { launch } : {}) }) as Run

test('appSessionOf : l’id d’app seulement pour la carte et le lancement que porte la mission, en forme, sans doute', () => {
  const run = archived('A', UUID)
  expect(appSessionOf(run, [card(T0 - MIN, { app: APP })])).toBe(APP)
  // Rattachement perdu ou absent.
  expect(appSessionOf({ ...run, launch: { ...runLaunch(), lostAt: T0 } } as Run, [card(T0 - MIN, { app: APP })])).toBeUndefined()
  expect(appSessionOf(archived('A', UUID, null), [card(T0 - MIN, { app: APP })])).toBeUndefined()
  // Carte absente, autre lancement, doute, sans app, hors forme.
  expect(appSessionOf(run, [])).toBeUndefined()
  expect(appSessionOf(run, [{ ...card(T0 - MIN, { app: APP }), launch: { id: 'lzzzzzzzz99', at: T0 - MIN, mode: 'manual', app: APP } }])).toBeUndefined()
  expect(appSessionOf(run, [card(T0 - MIN, { app: APP, appDoubt: true })])).toBeUndefined()
  expect(appSessionOf(run, [card(T0 - MIN)])).toBeUndefined()
  expect(appSessionOf(run, [card(T0 - MIN, { app: UUID })])).toBeUndefined()
  expect(appSessionOf(run, [{ ...card(T0 - MIN, { app: APP }), id: 'kautre001' }])).toBeUndefined()
})

test('discussionsToClose met l’id d’app seulement quand la discussion désignée est le bornIn ; les deux copies doivent le donner pareil ; la fusion le garde', () => {
  const appOf = (r: Run) => (r.title === 'A' ? APP : r.title === 'B' ? APP2 : undefined)
  const a = archived('A', UUID)
  // Née sans bornIn en forme : la discussion vient de owner, jamais d'id d'app.
  const b = archived('B', 'pas un id', runLaunch(), UUID2)
  const list = discussionsToClose([a, b], [], COO_UUID, false, undefined, 30, appOf)
  expect(list).toEqual([
    { session: UUID, runs: [{ id: a.id, title: 'A', at: T0 - 10_000, by: 'clic', app: APP, titleUnique: true }] },
    { session: UUID2, runs: [{ id: b.id, title: 'B', at: T0 - 10_000, by: 'clic', titleUnique: true }] },
  ])
  // Sans fonction : les entrées d'aujourd'hui.
  expect(discussionsToClose([a, b], [], COO_UUID)).toEqual(list.map(d => ({ ...d, runs: d.runs.map(({ app: _, ...r }) => r) })))
  // Les deux copies : le même id, gardé ; deux ids, aucun.
  expect(discussionsToCloseBoth([a], [a], [], COO_UUID, false, undefined, 30, appOf)[0]?.runs[0]?.app).toBe(APP)
  let call = 0
  const flip = () => (call++ === 0 ? APP : APP2)
  expect(discussionsToCloseBoth([a], [a], [], COO_UUID, false, undefined, 30, flip)[0]?.runs[0]?.app).toBeUndefined()
  // La fusion le garde.
  expect(mergeToClose(list, [])[0]?.runs[0]?.app).toBe(APP)
  // closable, sur la liste des cartes relue.
  expect(closable([a], [a], [], COO_UUID, undefined, false, r => appSessionOf(r, [card(T0 - MIN, { app: APP })]))[0]?.runs[0]?.app).toBe(APP)
})

test('les textes de fermeture nomment l’id d’app ; une discussion nommée par deux missions ne garde que l’unique id d’app porté', () => {
  const repo = '/Users/moi/projet'
  const plain = [{ title: '« A »', id: UUID }]
  expect(missionSessionsArchiveText(plain.map(s => ({ ...s, app: APP })), repo)).toContain(`(id de session ${UUID}, id d’app ${APP})`)
  expect(unmarkedAskText(plain.map(s => ({ ...s, app: APP })), repo, 0)).toContain(`(id de session ${UUID}, id d’app ${APP})`)
  const two = [{ title: '« A »', id: UUID, app: APP }, { title: '« B »', id: UUID, app: APP2 }]
  expect(missionSessionsArchiveText(two, repo)).toBe(missionSessionsArchiveText(two.map(({ app: _, ...s }) => s), repo))
})

/** Une mission au rapport validé, close comme livrée par le COO, née dans `bornIn`, rattachée au lancement de la carte. */
const delivered = (now: number, title: string, bornIn: string): Run => {
  const run = newRun('implement', now - 90_000, title)
  const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: now - 60_000 }
  const report = { ...run.phases[0]!, skill: 'compte-rendu', status: 'done' as const, startedAt: now - 50_000, finishedAt: now - 40_000, steps: [], items: [] }
  const version = newRun('project:version', run.startedAt, 'v').phases[0]!
  const pending = { ...version, status: 'pending' as const, startedAt: undefined, steps: version.steps.map(s => ({ id: s.id, status: 'pending' as const })) }
  const validated = { ...run, phases: [done, report, pending], cursor: 1, status: 'paused', reportValidatedAt: now - 40_000, updatedAt: now - 1_000, bornIn, launch: runLaunch() } as Run
  const board: Board = { ...emptyBoard('', 'projet'), runs: [validated] }
  return closeDelivered(board, validated.id, now - 500, { version: '0.80.0', push: 'main' })!.board.runs[0]!
}

test('de bout en bout : une mission lancée par une carte, son id d’app gardé, archivée par « ✓ Archiver » : la demande de fermeture nomme cet id d’app', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const a = delivered(T0, 'Mission A', UUID)
  putCards(w, [card(T0 - 60 * MIN, { app: APP })])
  writeBoard(w, x => ({ ...x, runs: [a] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const before = w.prompts.length
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: `coo-card-archive-${retroCardId(a.id)}` })
  await view.unmount()
  await settle(clock, 2)
  const asks = w.prompts.slice(before).filter(t => t.includes('"toClose"'))
  expect(asks.length).toBe(1)
  expect(asks[0]).toContain(`la discussion de la mission « Mission A » (id de session ${UUID}, id d’app ${APP})`)
  expect(asks[0]).toContain('(2a) Pour une discussion nommée avec un id d’app')
  // L'id d'app de la carte reste.
  expect(launchOf(w)?.app).toBe(APP)
})

test('de bout en bout : une mission au numéro noté, sans id d’app gardé, archivée par « ✓ Archiver » : la demande cherche sa discussion sous ses deux titres', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const a = { ...delivered(T0, 'Mission A', UUID), shortNumber: { n: 51, at: T0 - 50_000 } } as Run
  // Un titre n'est cherchable que sous une racine de dépôt sûre.
  on('session.root', () => ({ value: '/p' }))
  writeBoard(w, x => ({ ...x, root: '/p', runs: [a] }))
  // La clé du magasin suit la racine : le tableau y est aussi sous elle.
  w.mem['board:/p'] = stored(w)
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const before = w.prompts.length
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: `coo-card-archive-${retroCardId(a.id)}` })
  await view.unmount()
  await settle(clock, 2)
  const asks = w.prompts.slice(before).filter(t => t.includes('"toClose"'))
  expect(asks.length).toBe(1)
  expect(asks[0]).toContain(`la discussion de la mission « Mission A » (id de session ${UUID}), titre cherchable dans l’app : « Mission A » ou « M51 Mission A »`)
})
