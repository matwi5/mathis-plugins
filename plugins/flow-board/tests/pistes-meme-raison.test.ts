// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { pistesCardFolder } from '../hooks/launch.ts'
import { newRun } from '../hooks/model.ts'
import { applyBoxedOps, applyPisteChange, COO_AUTHOR, emptyWaitlist, opMark, pistesOf, sameReason, type BoxedOp, type Piste, type PisteOp, type Waitlist } from '../hooks/pistes.ts'
import { openCoo, settle, start, world, writeBoard, type World } from './monde-coordination.ts'

// L'écart renvoyé d'une piste déjà écartée. Invariant : « Une écriture d'une rétro ou du COO n'efface ni ne change
// jamais en silence la piste d'une autre ; une piste ne quitte jamais le fichier, et une piste en exécution ne change
// plus. Un écart renvoyé ne change jamais la raison, l'auteur ni la date gardés d'une piste déjà écartée. »

const NOW = 750_000_000
const REASON = 'doublon de la piste p2, déjà traitée'
const KEPT_BY = 'mretro01'
const KEPT_AT = NOW - 5000

const dropped = (id: string, reason = REASON): Piste => ({ id, retro: 'retroA', text: `Texte de ${id}`, files: [], state: 'dropped', reason, stateBy: KEPT_BY, stateAt: KEPT_AT, by: 'retroA', at: NOW - 9000, history: [], comments: [] })
const listWith = (pistes: unknown[]): Waitlist => ({ ...emptyWaitlist(''), pistes })
const dropOf = (reason: string) => applyPisteChange(listWith([dropped('retroA/p1')]), { op: 'drop', piste: 'retroA/p1', reason }, COO_AUTHOR, NOW)

// ─── Le prédicat ─────────────────────────────────────────────────────────

test('deux raisons sont la même après la forme NFC, les blancs resserrés et retirés en tête et en fin ; la casse compte', () => {
  expect(sameReason(REASON, REASON)).toBe(true)
  expect(sameReason(REASON, `  ${REASON.replace(/ /g, ' \t ')}\n`)).toBe(true)
  expect(sameReason('déjà traitée', 'de\u0301ja\u0300 traite\u0301e')).toBe(true)
  expect(sameReason(REASON, REASON.toUpperCase())).toBe(false)
  expect(sameReason(REASON, 'caduque')).toBe(false)
  expect(sameReason('a b', 'ab')).toBe(false)
})

// ─── La table des formes d'un écart reçu pour une piste déjà écartée ─────────

test('la même raison au signe près : sans effet, la liste rendue est la liste reçue', () => {
  const list = listWith([dropped('retroA/p1')])
  const out = applyPisteChange(list, { op: 'drop', piste: 'retroA/p1', reason: REASON }, COO_AUTHOR, NOW)
  expect(out.outcome).toEqual({ kind: 'none' })
  expect(out.list).toBe(list)
})

test('la même raison avec d’autres blancs (doubles, tabulation, en tête ou en fin) : sans effet, raison, auteur et date inchangés', () => {
  for (const reason of [REASON.replace(/ /g, '  '), REASON.replace(/ /g, '\t'), `  ${REASON}`, `${REASON} \n`]) {
    const out = dropOf(reason)
    expect({ reason, kind: out.outcome.kind }).toEqual({ reason, kind: 'none' })
    expect(pistesOf(out.list)[0]).toEqual(expect.objectContaining({ state: 'dropped', reason: REASON, stateBy: KEPT_BY, stateAt: KEPT_AT }))
  }
})

test('la même raison sous une autre forme Unicode (« é » composé ou décomposé) : sans effet, dans les deux sens', () => {
  const composed = 'déjà écartée : caduque'
  const decomposed = composed.normalize('NFD')
  expect(decomposed).not.toBe(composed)
  for (const [kept, sent] of [[composed, decomposed], [decomposed, composed]]) {
    const list = listWith([dropped('retroA/p1', kept)])
    const out = applyPisteChange(list, { op: 'drop', piste: 'retroA/p1', reason: sent }, COO_AUTHOR, NOW)
    expect(out.outcome).toEqual({ kind: 'none' })
    expect(out.list).toBe(list)
    expect(pistesOf(out.list)[0]!.reason).toBe(kept)
  }
})

test('une autre raison, ou la même avec une autre casse : refusée « the piste is already dropped », rien ne change', () => {
  for (const reason of ['caduque', REASON.toUpperCase(), `${REASON}.`]) {
    const list = listWith([dropped('retroA/p1')])
    const out = applyPisteChange(list, { op: 'drop', piste: 'retroA/p1', reason }, COO_AUTHOR, NOW)
    expect({ reason, outcome: out.outcome }).toEqual({ reason, outcome: { kind: 'refused', why: 'the piste is already dropped' } })
    expect(out.list).toBe(list)
  }
})

test('une raison longue coupée à 300 signes, renvoyée sous une autre forme Unicode et coupée ailleurs : refusée, la raison gardée ne change pas', () => {
  const full = `écartée : ${'é'.repeat(320)}`
  const kept = full.slice(0, 300)
  const sent = full.normalize('NFD').slice(0, 300)
  const list = listWith([dropped('retroA/p1', kept)])
  const out = applyPisteChange(list, { op: 'drop', piste: 'retroA/p1', reason: sent }, COO_AUTHOR, NOW)
  expect(out.outcome).toEqual({ kind: 'refused', why: 'the piste is already dropped' })
  expect(out.list).toBe(list)
})

test('deux écarts de la même piste dans la boîte d’une mission, la même raison sous deux formes : le premier appliqué, le second sans effet', () => {
  const list = listWith([{ ...dropped('retroA/p1'), state: 'validated', reason: undefined, stateBy: undefined, stateAt: undefined, card: 'kpistes01' }])
  const boxed = (id: string, reason: string, at: number): BoxedOp => {
    const op: PisteOp = { id, op: 'drop', piste: 'retroA/p1', by: 'mpistes1', at, reason }
    return { op, session: 'sM', by: 'mpistes1', author: 'other', card: 'kpistes01' }
  }
  const first = boxed('omiss0001', 'déjà corrigée par 1a2b3c4d, même défaut', NOW - 200)
  const second = boxed('omiss0002', 'de\u0301ja\u0300 corrige\u0301e par 1a2b3c4d,   me\u0302me de\u0301faut ', NOW - 100)
  const out = applyBoxedOps(list, [first, second], NOW, true)
  expect(out.outcomes.get(opMark('sM', 'omiss0001'))?.kind).toBe('applied')
  expect(out.outcomes.get(opMark('sM', 'omiss0002'))?.kind).toBe('none')
  expect(pistesOf(out.list)[0]).toEqual(expect.objectContaining({ state: 'dropped', reason: 'déjà corrigée par 1a2b3c4d, même défaut', stateBy: 'mpistes1', stateAt: NOW - 200 }))
})

// ─── Dans le monde du COO : une boîte hors forme ─────────────────────────────

const PROJECT = 'sans-projet-811c9dc5'
const putList = (w: World, list: Waitlist) => {
  w.files[`flow-board/pistes/${PROJECT}.json`] = JSON.stringify(list)
  w.mem['coo-pistes:'] = list
}
const listOf = (w: World): Waitlist => {
  const path = Object.keys(w.files).find(p => p.startsWith('/') && p.endsWith(`/flow-board/pistes/${PROJECT}.json`))
  return (path ? JSON.parse(w.files[path]!) : w.mem['coo-pistes:']) as Waitlist
}
const putBox = (w: World, session: string, ops: unknown[]) => {
  const box = { v: 1, root: '', session, ops }
  w.files[`flow-board/pistes/boites/${PROJECT}.${session}.json`] = JSON.stringify(box)
  w.mem[`pistes-boite::${session}`] = box
}

test('chez le COO, une boîte hors forme porte un écart à la raison de 301 signes : la piste garde son état, la liste ne gagne ni marque ni refus', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const launch = { id: 'lpistes0001', card: 'kpistes01', at: NOW - 60_000, folder: pistesCardFolder('kpistes01'), start: 'to-tickets', mode: 'auto' }
  const pistesRun = { ...newRun('to-tickets', NOW - 50_000, 'Pistes de rétro'), status: 'active', owner: 'session-P', launch } as any
  writeBoard(w, b => ({ ...b, runs: [pistesRun] }))
  const validated = (id: string) => ({ ...dropped(id), state: 'validated', reason: undefined, stateBy: undefined, stateAt: undefined, card: 'kpistes01' })
  const before = listWith([validated('retroA/p1'), validated('retroA/p2')])
  putList(w, before)
  await start($)
  await openCoo($, clock)
  const long = `déjà corrigée par 1a2b3c4d, ${'x'.repeat(301 - 'déjà corrigée par 1a2b3c4d, '.length)}`
  expect(long).toHaveLength(301)
  // La même boîte porte un écart à la raison de 300 signes tout juste, d'une autre piste : il est lu et appliqué (la boîte est bien relue).
  const fits = long.slice(0, 300)
  putBox(w, 'session-P', [
    { id: 'oppppppp1', op: 'drop', piste: 'retroA/p1', by: pistesRun.id, at: NOW - 200, reason: long },
    { id: 'oppppppp2', op: 'drop', piste: 'retroA/p2', by: pistesRun.id, at: NOW - 200, reason: fits },
  ])
  await settle(clock, 6)
  const list = listOf(w)
  expect(pistesOf(list)[0]).toEqual(pistesOf(before)[0])
  expect(pistesOf(list)[1]).toEqual(expect.objectContaining({ state: 'dropped', reason: fits, stateBy: pistesRun.id }))
  expect(list.applied ?? []).toEqual(['session-P/oppppppp2'])
  expect(list.refused ?? []).toEqual([])
})
