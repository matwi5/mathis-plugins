// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { activeRun } from '../hooks/basics.ts'
import { launchKey, pistesCardFolder, type LaunchRecord } from '../hooks/launch.ts'
import { AUTO_EMPTY_LOT_NOTE, NOTHING_TO_CUT_LINE, applyReport, applySkill, autoDecision, emptyBoard, suggestionsFor, switchOnAuto } from '../hooks/model.ts'
import { emptyWaitlist, isNothingLeftAfterDrops, isNothingLeftOfCard, missionDropsSaid, type Piste, type Waitlist } from '../hooks/pistes.ts'
import { pistesBriefText } from '../hooks/pistes-brief.ts'
import type { Board } from '../types'
import { PANE, PLUGIN, TOOL, settle, start, stored, world, writeBoard, type World } from './monde-coordination.ts'

// Une mission « Pistes de rétro » dont toutes les pistes de la carte sont écartées n'a plus rien à découper : sa carte
// « Ensuite » propose « ✓ Clore la mission » au lieu de « ▶ Implémentation », et l'auto ne se met plus en pause sur
// /implement. Le fait se constate dans la discussion de la mission, en mémoire ; clore reste le clic de la personne.

const T0 = 1_000
const CARD = 'kpistes01'

// ─── Le modèle (pur) ──────────────────────────────────────────────────────

const boardOf = (skill: string): Board => applySkill({ ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [], activeId: null }, skill, { now: T0, isMain: true })!.board
const titled = (b: Board): Board => applyReport(b, { title: 'Pistes de rétro' }, T0 + 500).board
/** Une mission partie de /to-tickets, découpage fini (avec ses tickets, s'il y en a), en auto ou non. */
const cutDone = (input: Record<string, unknown> = {}, isAuto = false): Board => {
  const b = applyReport(titled(boardOf('mattpocock-skills:to-tickets')), { ...input, complete: true }, T0 + 1_000).board
  return isAuto ? switchOnAuto(b, 's', T0 + 2_000)!.board : b
}

test('le fait constaté, sans ticket, découpage fini : ni suite principale ni Implémentation, la clôture et la ligne ; l’auto ne part pas, la note du journal', () => {
  const run = activeRun(cutDone({}, true))!
  const opts = { nothingToCut: run.id }
  const sug = suggestionsFor(run, opts)
  expect({ ...sug, others: [] }).toEqual({ primary: null, others: [], canFinish: true, note: NOTHING_TO_CUT_LINE })
  expect(sug.others).not.toContain('implement')
  expect(NOTHING_TO_CUT_LINE).toBe('Plus aucune piste à découper : celles de la carte sont écartées.')
  // `emptyLotNext` rend `close` : l'auto n'envoie rien, ne se met pas en pause sur /implement, et le dit au journal.
  expect(autoDecision(run, opts, false)).toEqual({ kind: 'none', relaunch: [], note: AUTO_EMPTY_LOT_NOTE })
})

test('sans le fait (absent, ou constaté pour une autre mission) : la suite d’aujourd’hui, l’Implémentation et la pause sur /implement', () => {
  const run = activeRun(cutDone({}, true))!
  for (const opts of [{}, { nothingToCut: null }, { nothingToCut: 'mautre001' }]) {
    const sug = suggestionsFor(run, opts)
    expect({ opts, primary: sug.primary, canFinish: sug.canFinish, note: sug.note }).toEqual({ opts, primary: 'implement', canFinish: false, note: undefined })
    const d = autoDecision(run, opts, false)
    expect({ opts, why: d.kind === 'stop' ? d.why : d.kind }).toEqual({ opts, why: 'plus rien ne peut avancer sans toi · suite : /mattpocock-skills:implement' })
  }
})

test('découpage en cours (la phase « Tickets » pas finie) : comme aujourd’hui, même avec le fait', () => {
  const run = activeRun(titled(boardOf('mattpocock-skills:to-tickets')))!
  expect(suggestionsFor(run, { nothingToCut: run.id })).toEqual(suggestionsFor(run))
  expect(suggestionsFor(run, { nothingToCut: run.id }).canFinish).toBe(false)
})

test('la mission a un ticket : comme aujourd’hui, même avec le fait', () => {
  const run = activeRun(cutDone({ tickets: [{ id: 'T1', name: 'Un ticket' }] }, true))!
  expect(suggestionsFor(run, { nothingToCut: run.id })).toEqual(suggestionsFor(run))
  expect(suggestionsFor(run, { nothingToCut: run.id }).primary).toBe('implement')
  expect(autoDecision(run, { nothingToCut: run.id }, false)).toEqual(autoDecision(run, {}, false))
})

test('la réponse de l’outil à la fin du découpage sans ticket suit le fait : clore, pas /implement', () => {
  const base = titled(boardOf('mattpocock-skills:to-tickets'))
  const id = activeRun(base)!.id
  const said = applyReport(base, { complete: true }, T0 + 1_000, { nothingToCut: id }).text
  expect(said).toContain('nothing is left to cut (every piste of the card is dropped): « ✓ Clore la mission » shows on the dashboard; tell the user to close the mission there')
  expect(said).not.toContain('once the lot has its tickets')
  // Sans le fait : la réponse d'aujourd'hui.
  const today = applyReport(base, { complete: true }, T0 + 1_000).text
  expect(today).toContain('once the lot has its tickets')
  expect(today).not.toContain('nothing is left to cut')
})

const piste = (id: string, over: Partial<Piste> = {}): Piste => ({ id, retro: 'retroA', text: `Texte de ${id}`, files: [], state: 'validated', card: CARD, by: 'retroA', at: T0, history: [], comments: [], ...over })

test('le constat sur la liste : toutes les pistes de la carte écartées (ou faites) ; une encore « validée », « en ticket » ou « en exécution », ou aucune piste de la carte : non', () => {
  expect(isNothingLeftOfCard([piste('retroA/p1', { state: 'dropped' })], CARD)).toBe(true)
  expect(isNothingLeftOfCard([piste('retroA/p1', { state: 'dropped' }), piste('retroA/p2', { state: 'dropped' }), piste('retroA/p3', { state: 'done' }), piste('retroA/p4', { card: 'kautre001' })], CARD)).toBe(true)
  for (const state of ['validated', 'ticket', 'running'] as const) expect({ state, left: isNothingLeftOfCard([piste('retroA/p1', { state: 'dropped' }), piste('retroA/p2', { state })], CARD) }).toEqual({ state, left: false })
  expect(isNothingLeftOfCard([piste('retroA/p1', { card: 'kautre001', state: 'dropped' })], CARD)).toBe(false)
  expect(isNothingLeftOfCard([], CARD)).toBe(false)
})

// ─── Le tableau de bord de la mission ─────────────────────────────────────

const NOW = 740_000_000
const PROJECT = 'sans-projet-811c9dc5'
const listWith = (pistes: unknown[]): Waitlist => ({ ...emptyWaitlist(''), pistes })
const putList = (w: World, list: Waitlist | string) => {
  w.files[`flow-board/pistes/${PROJECT}.json`] = typeof list === 'string' ? list : JSON.stringify(list)
  w.mem['coo-pistes:'] = typeof list === 'string' ? { v: 9 } : list
}
const call = async ($: any, input: Record<string, unknown>): Promise<string> => String(((await $.tool.call({ tool: TOOL, ...input } as any)) as any).result)

/** La mission ouverte ici par la carte « Pistes de rétro », découpage fini sans ticket. */
const missionCut = async ($: any, w: World, clock: any): Promise<void> => {
  const rec: LaunchRecord = { v: 1, id: 'lpistes0001', card: CARD, root: '', title: 'Pistes de rétro', start: 'to-tickets', mode: 'manual', effort: 'high', folder: pistesCardFolder(CARD), at: NOW - 30_000, by: 'session-COO' }
  w.mem[launchKey(rec.id)] = rec
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  const consumed = $.tool.call({ tool: TOOL, launch: rec.id } as any)
  await settle(clock, 3)
  expect(String(((await consumed) as any).result)).toMatch(/Launch: consumed/)
  await call($, { title: 'Pistes de rétro', complete: true })
}

/** La carte « Ensuite » telle que la personne la voit : son bouton de clôture, celui de l'Implémentation, la ligne. */
const cardNow = async ($: any) => {
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  const seen = {
    finish: (await ui.find({ key: 'finish' })) !== undefined,
    implement: (await ui.find({ key: 'go-implement' })) !== undefined,
    line: (await ui.find({ type: 'Text', text: /Plus aucune piste à découper/ })) !== undefined,
    closed: (await ui.find({ type: 'Text', text: /Mission bouclée/ })) !== undefined,
  }
  await ui.unmount()
  return seen
}
const TODAY = { finish: false, implement: true, line: false, closed: false }
const NOTHING_LEFT = { finish: true, implement: false, line: true, closed: true }

test('tableau de bord : pas encore de constat, puis toutes les pistes écartées, puis une redevenue « validée » : la carte suit le fait au constat suivant', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  putList(w, listWith([piste('retroA/p1')]))
  await missionCut($, w, clock)
  await settle(clock, 6)
  // Une piste encore « validée » : la carte d'aujourd'hui.
  expect(await cardNow($)).toEqual(TODAY)
  // Toutes écartées : pas encore de constat, la carte d'aujourd'hui ; au constat suivant, la clôture.
  putList(w, listWith([piste('retroA/p1', { state: 'dropped', reason: 'déjà corrigée par 1a2b3c4' }), piste('retroA/p2', { state: 'dropped', reason: 'doublon' })]))
  expect(await cardNow($)).toEqual(TODAY)
  await settle(clock, 6)
  expect(await cardNow($)).toEqual(NOTHING_LEFT)
  // Une piste de la carte redevenue « validée » : le fait retombe au constat suivant.
  putList(w, listWith([piste('retroA/p1'), piste('retroA/p2', { state: 'dropped', reason: 'doublon' })]))
  await settle(clock, 6)
  expect(await cardNow($)).toEqual(TODAY)
})

test('tableau de bord : une liste illisible fait revenir la carte d’aujourd’hui ; rien ne se clôt sans le clic, et le clic « ✓ Clore la mission » clôt', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const allDropped = listWith([piste('retroA/p1', { state: 'dropped', reason: 'doublon' })])
  putList(w, allDropped)
  await missionCut($, w, clock)
  await settle(clock, 6)
  expect(await cardNow($)).toEqual(NOTHING_LEFT)
  // Liste illisible : retombé.
  putList(w, 'pas du JSON')
  await settle(clock, 6)
  expect(await cardNow($)).toEqual(TODAY)
  putList(w, allDropped)
  await settle(clock, 6)
  expect(await cardNow($)).toEqual(NOTHING_LEFT)
  // Rien ne se clôt sans le clic ; le clic clôt la mission.
  expect(stored(w).runs.find(r => r.id === stored(w).activeId)?.status).toBe('active')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await ui.press({ key: 'finish' })
  await ui.unmount()
  await settle(clock, 2)
  const closed = stored(w)
  expect(closed.runs.find(r => r.title === 'Pistes de rétro')?.status).toBe('done')
})

test('tableau de bord : un lancement perdu fait revenir la carte d’aujourd’hui', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  putList(w, listWith([piste('retroA/p1', { state: 'dropped', reason: 'doublon' })]))
  await missionCut($, w, clock)
  await settle(clock, 6)
  expect(await cardNow($)).toEqual(NOTHING_LEFT)
  writeBoard(w, b => ({ ...b, runs: b.runs.map(r => (r.id === b.activeId ? { ...r, launch: { ...(r.launch as object), lostAt: NOW } as any } : r)) }))
  await settle(clock, 6)
  expect(await cardNow($)).toEqual(TODAY)
})

test('tableau de bord : un ticket envoyé fait revenir la carte d’aujourd’hui', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  putList(w, listWith([piste('retroA/p1', { state: 'dropped', reason: 'doublon' })]))
  await missionCut($, w, clock)
  await settle(clock, 6)
  expect(await cardNow($)).toEqual(NOTHING_LEFT)
  await call($, { tickets: [{ id: 'T1', name: 'Un ticket' }] })
  await settle(clock, 6)
  expect((await cardNow($)).finish).toBe(false)
  expect((await cardNow($)).line).toBe(false)
})

// ─── Ce que la mission apprend : son brief et la réponse à ses écarts ─────

const ALL_DROPPED = ' Once the COO\'s dashboard has applied these drops, nothing is left to cut: « ✓ Clore la mission » will show on this mission\'s dashboard (once the breakdown is ended without any ticket); tell the user so.'

test('la réponse aux écarts : la phrase de clôture quand ils couvrent toutes les pistes « validée » de la carte, sans ticket ; sinon celle d’aujourd’hui, au signe près', () => {
  const today = missionDropsSaid(['retroA/p1'])
  expect(missionDropsSaid(['retroA/p1'], false)).toBe(today)
  expect(missionDropsSaid(['retroA/p1'], true)).toBe(today + ALL_DROPPED)
})

test('le brief, quand aucune piste ne porte plus la carte « validée » : clore paraît alors, à dire à la personne', () => {
  const text = pistesBriefText({ state: 'read', list: listWith([piste('retroA/p1', { state: 'dropped', reason: 'doublon' })]) }, CARD, null)
  expect(text).toContain('cut nothing and tell the user; once the breakdown is ended without any ticket and nothing of the card is left « validée », « en ticket » or « en exécution », « ✓ Clore la mission » shows on this mission\'s dashboard: tell the user to click it.')
})

test('à l’outil, des écarts qui couvrent toutes les pistes « validée » de la carte : la phrase de clôture ; une piste qui reste : la réponse d’aujourd’hui', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  putList(w, listWith([piste('retroA/p1'), piste('retroA/p2')]))
  const rec: LaunchRecord = { v: 1, id: 'lpistes0001', card: CARD, root: '', title: 'Pistes de rétro', start: 'to-tickets', mode: 'manual', effort: 'high', folder: pistesCardFolder(CARD), at: NOW - 30_000, by: 'session-COO' }
  w.mem[launchKey(rec.id)] = rec
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  const consumed = $.tool.call({ tool: TOOL, launch: rec.id } as any)
  await settle(clock, 3)
  expect(String(((await consumed) as any).result)).toMatch(/Launch: consumed/)
  const REASON = 'déjà corrigée par 1a2b3c4d, Autre'
  const one = await call($, { pistes: [{ op: 'drop', piste: 'retroA/p1', reason: REASON }] })
  // La réponse de l'outil, avant ce que le mod ajoute pour le reste de l'appel.
  const answer = (said: string) => said.split(' The rest of this call')[0]
  expect(answer(one)).toBe(missionDropsSaid(['retroA/p1']))
  const both = await call($, { pistes: [{ op: 'drop', piste: 'retroA/p1', reason: REASON }, { op: 'drop', piste: 'retroA/p2', reason: REASON }] })
  expect(answer(both)).toBe(missionDropsSaid(['retroA/p1', 'retroA/p2'], true))
})

test('des écarts qui couvrent les pistes « validée » de la carte quand une autre est « en ticket » ou « en exécution » : il reste à découper, comme le bouton le juge', () => {
  const dropped = ['retroA/p1']
  expect(isNothingLeftAfterDrops([piste('retroA/p1'), piste('retroA/p2', { state: 'dropped' })], CARD, dropped)).toBe(true)
  for (const state of ['ticket', 'running'] as const) expect({ state, left: isNothingLeftAfterDrops([piste('retroA/p1'), piste('retroA/p2', { state })], CARD, dropped) }).toEqual({ state, left: false })
  // Une piste « validée » de la carte que l'appel n'écarte pas, ou un écart d'une piste d'une autre carte : non.
  expect(isNothingLeftAfterDrops([piste('retroA/p1'), piste('retroA/p2')], CARD, dropped)).toBe(false)
  expect(isNothingLeftAfterDrops([piste('retroA/p1', { card: 'kautre001' })], CARD, dropped)).toBe(false)
})

test('à l’outil, des écarts qui couvrent les pistes « validée » quand une autre de la carte est « en ticket » : la réponse d’aujourd’hui', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  putList(w, listWith([piste('retroA/p1'), piste('retroA/p2', { state: 'ticket', mission: 'mautre001' } as Partial<Piste>)]))
  const rec: LaunchRecord = { v: 1, id: 'lpistes0001', card: CARD, root: '', title: 'Pistes de rétro', start: 'to-tickets', mode: 'manual', effort: 'high', folder: pistesCardFolder(CARD), at: NOW - 30_000, by: 'session-COO' }
  w.mem[launchKey(rec.id)] = rec
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  const consumed = $.tool.call({ tool: TOOL, launch: rec.id } as any)
  await settle(clock, 3)
  expect(String(((await consumed) as any).result)).toMatch(/Launch: consumed/)
  const said = await call($, { pistes: [{ op: 'drop', piste: 'retroA/p1', reason: 'déjà corrigée par 1a2b3c4d, Autre' }] })
  expect(said.split(' The rest of this call')[0]).toBe(missionDropsSaid(['retroA/p1']))
})

test('le brief ne promet le bouton que si le constat le fera paraître : aucune piste de la carte, une liste absente ou une piste « en ticket » : la phrase d’avant', () => {
  const before = ' This mission cuts the retro pistes of its launch card, but no piste of the waitlist still carries that card « validée »: cut nothing and tell the user.'
  expect(pistesBriefText({ state: 'read', list: listWith([piste('retroA/p1', { card: 'kautre001' })]) }, CARD, null)).toBe(before)
  expect(pistesBriefText({ state: 'absent' }, CARD, null)).toBe(before)
  expect(pistesBriefText({ state: 'read', list: listWith([piste('retroA/p1', { state: 'ticket' })]) }, CARD, null)).toBe(before)
})
