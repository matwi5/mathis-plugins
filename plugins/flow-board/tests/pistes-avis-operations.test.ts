// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { newRun } from '../hooks/model.ts'
import { pistesCardFolder } from '../hooks/launch.ts'
import { applyAdvice, parseAdviceOp, type AdviceAsk, type AdviceChange } from '../hooks/pistes-avis.ts'
import { COO_AUTHOR, PISTE_COMMENTS_MAX, emptyWaitlist, keepsPistes, pistesOf, type Piste, type Waitlist } from '../hooks/pistes.ts'
import { PANE, PLUGIN, TOOL, openCoo, seatOf, seedBoard, settle, start, world, writeBoard, type World } from './monde-coordination.ts'
import { findAny, pressAny } from './page-coo.ts'

// Les deux opérations de l'avis du COO, `avis-keep` et `avis-drop`, et la demande d'avis gardée en mémoire au clic
// « ✦ Avis du COO ». Invariant : « Une écriture d'une rétro ou du COO n'efface ni ne change jamais en silence la piste
// d'une autre ; une piste ne quitte jamais le fichier, et une piste en exécution ne change plus. Une opération de l'avis
// ne coche, ne commente ni n'écarte qu'une piste de la demande d'avis, encore « pas encore validée » et au texte de la
// demande, après un clic « ✦ Avis du COO » puis un message tapé par la personne ; elle ne passe jamais par une boîte,
// et une coche ne s'écrit nulle part. »

const NOW = 780_000_000
const PROJECT = 'sans-projet-811c9dc5'
const REASON = 'doublon de retroA/p2'

const piste = (id: string, over: Partial<Piste> = {}): Piste => ({ id, retro: 'retroA', text: `Texte de ${id}`, files: [], state: 'pending', by: 'retroA', at: NOW - 1000, history: [], comments: [], ...over })
const listWith = (pistes: unknown[]): Waitlist => ({ ...emptyWaitlist(''), pistes })
const earlier = { text: 'avant', files: [], by: 'retroB', at: NOW - 500 }
const askOf = (entries: [string, number][]): AdviceAsk => ({ pistes: new Map(entries), typedNo: 0 })
const keep = (rank: number, id: string, text?: string): AdviceChange => ({ rank, op: 'avis-keep', piste: id, ...(text !== undefined ? { text } : {}) })
const drop = (rank: number, id: string, reason = REASON): AdviceChange => ({ rank, op: 'avis-drop', piste: id, reason })
const outcomeOf = (list: Waitlist, changes: AdviceChange[], ask: AdviceAsk) => {
  const out = applyAdvice(list, changes, ask, NOW)
  return { list: out.list, got: [...out.outcomes.entries()].map(([rank, o]) => [rank, o.outcome.kind, o.comment?.kind ?? '-']) }
}

// ─── La fonction pure ─────────────────────────────────────────────────────

test('avis-drop, piste « pas encore validée » au texte de la demande : écartée avec la raison, signée du COO, datée ; texte, textes précédents et commentaires gardés', () => {
  const before = listWith([piste('retroA/p1', { history: [earlier], comments: [{ text: 'Voir R1', by: 'retroB', at: NOW - 10 }] }), piste('retroA/p2')])
  const { list, got } = outcomeOf(before, [drop(1, 'retroA/p1')], askOf([['retroA/p1', 1], ['retroA/p2', 0]]))
  expect(got).toEqual([[1, 'applied', '-']])
  expect(pistesOf(list)[0]).toEqual({ ...pistesOf(before)[0], state: 'dropped', reason: REASON, stateBy: COO_AUTHOR, stateAt: NOW })
  expect(pistesOf(list)[1]).toEqual(pistesOf(before)[1])
  expect(keepsPistes(before, list)).toBe(true)
})

test('piste absente de la demande : refusée, rien ne change', () => {
  const before = listWith([piste('retroA/p1'), piste('retroA/p2')])
  const out = applyAdvice(before, [drop(1, 'retroA/p2'), keep(2, 'retroA/p2', 'ticket 03')], askOf([['retroA/p1', 0]]), NOW)
  expect([...out.outcomes.values()].map(o => o.outcome)).toEqual([
    { kind: 'refused', why: expect.stringContaining('not in the advice request') },
    { kind: 'refused', why: expect.stringContaining('not in the advice request') },
  ])
  expect(out.list).toBe(before)
})

test('piste de la demande, absente de la liste relue ou gardée hors forme : refusée, rien ne la touche', () => {
  const before = listWith([piste('retroA/p1'), { id: 'retroA/p2', cassé: true }])
  const ask = askOf([['retroA/p1', 0], ['retroA/p2', 0], ['retroA/p9', 0]])
  const out = applyAdvice(before, [drop(1, 'retroA/p9'), drop(2, 'retroA/p2'), keep(3, 'retroA/p9', 'x'), keep(4, 'retroA/p2', 'x')], ask, NOW)
  expect([...out.outcomes.values()].map(o => o.outcome)).toEqual([
    { kind: 'refused', why: 'the piste is not in the waitlist' },
    { kind: 'refused', why: 'the piste is unreadable in the waitlist' },
    { kind: 'refused', why: 'the piste is not in the waitlist' },
    { kind: 'refused', why: 'the piste is unreadable in the waitlist' },
  ])
  expect(out.list).toBe(before)
})

test('piste de la demande dont le texte a changé depuis (autre nombre de textes précédents) : refusée pour les deux opérations', () => {
  const before = listWith([piste('retroA/p1', { text: 'Texte nouveau', history: [earlier] })])
  const out = applyAdvice(before, [drop(1, 'retroA/p1'), keep(2, 'retroA/p1', 'ticket 03')], askOf([['retroA/p1', 0]]), NOW)
  expect([...out.outcomes.values()].map(o => o.outcome.kind)).toEqual(['refused', 'refused'])
  expect(out.list).toBe(before)
})

test('avis-drop, piste déjà écartée avec la même raison (autre forme comprise) : sans effet, l’écart d’avant gardé', () => {
  const was = piste('retroA/p1', { state: 'dropped', reason: REASON, stateBy: 'retroB', stateAt: NOW - 50 })
  const before = listWith([was])
  const out = applyAdvice(before, [drop(1, 'retroA/p1', `  doublon   de retroA/p2 `)], askOf([['retroA/p1', 0]]), NOW)
  expect(out.outcomes.get(1)?.outcome.kind).toBe('none')
  expect(pistesOf(out.list)[0]).toEqual(pistesOf(before)[0])
})

test('piste de la demande devenue « validée », « en ticket », « en exécution », « faite », ou écartée pour une autre raison : refusée, rien ne change', () => {
  const forms: Partial<Piste>[] = [
    { state: 'validated', card: 'kcarte01' },
    { state: 'ticket', card: 'kcarte01', mission: 'm1' },
    { state: 'running', card: 'kcarte01', mission: 'm1', group: 'A' },
    { state: 'done' },
    { state: 'dropped', reason: 'une autre raison', stateBy: 'retroB', stateAt: NOW - 50 },
  ]
  for (const over of forms) {
    const before = listWith([piste('retroA/p1', over)])
    expect(pistesOf(before)).toHaveLength(1)
    const out = applyAdvice(before, [drop(1, 'retroA/p1'), keep(2, 'retroA/p1'), keep(3, 'retroA/p1', 'ticket 03')], askOf([['retroA/p1', 0]]), NOW)
    expect({ state: over.state, kinds: [...out.outcomes.values()].map(o => o.outcome.kind), same: out.list === before }).toEqual({ state: over.state, kinds: ['refused', 'refused', 'refused'], same: true })
  }
})

test('avis-keep avec un texte : un commentaire signé du COO et daté s’ajoute ; déjà le dernier commentaire du COO : sans effet', () => {
  const before = listWith([piste('retroA/p1'), piste('retroA/p2', { comments: [{ text: 'ticket 04', by: COO_AUTHOR, at: NOW - 10 }] })])
  const { list, got } = outcomeOf(before, [keep(1, 'retroA/p1', 'ticket 03'), keep(2, 'retroA/p2', 'ticket 04')], askOf([['retroA/p1', 0], ['retroA/p2', 0]]))
  expect(got).toEqual([
    [1, 'applied', 'applied'],
    [2, 'applied', 'none'],
  ])
  expect(pistesOf(list)[0]).toEqual({ ...pistesOf(before)[0], comments: [{ text: 'ticket 03', by: COO_AUTHOR, at: NOW }] })
  expect(pistesOf(list)[1]).toEqual(pistesOf(before)[1])
  expect(keepsPistes(before, list)).toBe(true)
})

test('avis-keep avec un texte, commentaire refusé (le plafond de commentaires, la taille de la liste) : la piste reste cochable, le refus dit pourquoi', () => {
  const full = Array.from({ length: PISTE_COMMENTS_MAX }, (_, i) => ({ text: `c${i}`, by: 'retroB', at: NOW - 100 + i }))
  const before = listWith([piste('retroA/p1', { comments: full })])
  const out = applyAdvice(before, [keep(1, 'retroA/p1', 'ticket 03')], askOf([['retroA/p1', 0]]), NOW)
  expect(out.outcomes.get(1)).toEqual({ outcome: { kind: 'applied' }, comment: { kind: 'refused', why: expect.any(String) } })
  expect(out.list).toBe(before)
  // La liste déjà au-delà de sa taille : rien ne la grossit plus, la coche reste possible.
  const big = { ...listWith([piste('retroA/p1')]), applied: Array.from({ length: 70_000 }, (_, i) => `session-X/o${String(i).padStart(48, '0')}`) }
  const outBig = applyAdvice(big, [keep(1, 'retroA/p1', 'ticket 03')], askOf([['retroA/p1', 0]]), NOW)
  expect(outBig.outcomes.get(1)).toEqual({ outcome: { kind: 'applied' }, comment: { kind: 'refused', why: 'the list is full (its size): nothing more grows it' } })
  expect(outBig.list).toBe(big)
})

test('la lecture des opérations : piste hors forme, avis-drop sans raison, texte ou raison vides refusés avec leur rang ; texte et raison bornés comme comment et drop', () => {
  expect(parseAdviceOp({ op: 'avis-keep', piste: 'p1' }, 3)).toEqual({ rank: 3, why: expect.stringContaining('"piste"') })
  expect(parseAdviceOp({ op: 'avis-drop', piste: 'retroA/p1' }, 4)).toEqual({ rank: 4, why: '"avis-drop" needs a "reason"' })
  expect(parseAdviceOp({ op: 'avis-drop', piste: 'retroA/p1', reason: '   ' }, 5)).toEqual({ rank: 5, why: '"avis-drop" needs a "reason"' })
  expect(parseAdviceOp({ op: 'avis-keep', piste: 'retroA/p1', text: ' ' }, 6)).toEqual({ rank: 6, why: expect.stringContaining('"text" of "avis-keep" is empty') })
  expect(parseAdviceOp({ op: 'avis-keep', piste: 'retroA/p1' }, 7)).toEqual({ rank: 7, op: 'avis-keep', piste: 'retroA/p1' })
  const long = parseAdviceOp({ op: 'avis-drop', piste: 'retroA/p1', reason: 'r'.repeat(400) }, 1) as AdviceChange
  expect(long.reason).toHaveLength(300)
})

// ─── Dans le monde de la coordination ───────────────────────────────────────

const putList = (w: World, pistes: unknown[]) => {
  const list = listWith(pistes)
  w.files[`flow-board/pistes/${PROJECT}.json`] = JSON.stringify(list)
  for (const k of Object.keys(w.files)) if (k.startsWith('/') && k.endsWith(`/flow-board/pistes/${PROJECT}.json`)) w.files[k] = JSON.stringify(list)
  w.mem['coo-pistes:'] = list
}
const listOf = (w: World): Waitlist => {
  const path = Object.keys(w.files).find(p => p.startsWith('/') && p.endsWith(`/flow-board/pistes/${PROJECT}.json`))
  return (path ? JSON.parse(w.files[path]!) : w.mem['coo-pistes:']) as Waitlist
}
const isListPath = (path: string): boolean => path.endsWith(`/flow-board/pistes/${PROJECT}.json`)
const boxOf = (w: World, session: string): { ops: any[] } | undefined => {
  const path = Object.keys(w.files).find(p => p.includes('/flow-board/pistes/boites/') && p.endsWith(`.${session}.json`))
  return (path ? JSON.parse(w.files[path]!) : w.mem[`pistes-boite::${session}`]) as { ops: any[] } | undefined
}
const putBox = (w: World, session: string, ops: unknown[]) => {
  const box = { v: 1, root: '', session, ops }
  w.files[`flow-board/pistes/boites/${PROJECT}.${session}.json`] = JSON.stringify(box)
  w.mem[`pistes-boite::${session}`] = box
}
const mount = ($: any) => $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
const pistes = async ($: any, items: unknown[], agentId?: string): Promise<string> => String(((await $.tool.call({ tool: TOOL, ...(agentId ? { agentId } : {}), pistes: items } as any)) as any).result)
let turnNo = 0
/** Un tour ouvert par un message tapé par la personne. */
const typed = async ($: any, text: string) => {
  await $.prompt.submit({ text, origin: { kind: 'composer' } } as any)
  await $.turn.start({ turnId: `t-${++turnNo}`, text } as any)
}
/** Un tour ouvert par le tableau de bord (relevé, nuit, rangement), sans origine tapée. */
const modTurn = async ($: any, text: string) => {
  await $.prompt.submit({ text, origin: { kind: 'plugin', name: PLUGIN } } as any)
  await $.turn.start({ turnId: `t-${++turnNo}`, text } as any)
}
const endTurn = ($: any) => $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: `t-${turnNo}`, reason: 'answer' } as any)
/** Le COO ici, la liste relue. */
const cooOn = async ($: any, on: any, now: number, list: unknown[]) => {
  const clock = mock.clock(on, { now })
  const w = world(on)
  seedBoard(w)
  putList(w, list)
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  return { clock, w }
}
/** Le clic « ✦ Avis du COO » (hors d'un tour). */
const adviceClick = async ($: any, clock: any) => {
  const pane = await mount($)
  await pane.press({ key: 'coo-page-pistes' })
  await pane.press({ key: 'coo-pistes-advice' })
  await pane.unmount()
  await settle(clock, 2)
}
const tickOf = async ($: any, id: string): Promise<string | undefined> => {
  const pane = await mount($)
  await pane.press({ key: 'coo-page-pistes' })
  const label = (await findAny(pane, { key: `coo-piste-tick-${id}` }))?.props.label
  await pane.unmount()
  return label
}
const NO_ASK = 'no advice request is in memory'
const WAIT = "wait for the user's answer"

test('cycle de vie : sans clic, refusée (recliquer) ; après le clic, rien tapé : refusée ; tapé ensuite : acceptée pendant ce tour, refusée une fois fini, de nouveau acceptée au message tapé suivant', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w } = await cooOn($, on, NOW, [piste('retroA/p1'), piste('retroA/p2')])
  await typed($, 'bonjour')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p1' }])).toContain(NO_ASK)
  await endTurn($)
  await adviceClick($, clock)
  // Le clic seul, rien de tapé depuis : la demande attend la réponse de la personne.
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p1' }])).toContain(WAIT)
  expect(await tickOf($, 'retroA/p1')).toBe('☐')
  await typed($, 'ok pour ton avis')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p1' }])).toContain('change 1 (avis-keep retroA/p1): applied (ticked)')
  // Après un appel, la demande reste : la suite part dans un autre appel du même tour.
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p2' }])).toContain('change 1 (avis-keep retroA/p2): applied (ticked)')
  await endTurn($)
  expect(await pistes($, [{ op: 'avis-drop', piste: 'retroA/p1', reason: REASON }])).toContain(WAIT)
  // Un tour ouvert par le tableau de bord ne la rend pas répondable.
  await modTurn($, 'relevé du mod')
  expect(await pistes($, [{ op: 'avis-drop', piste: 'retroA/p1', reason: REASON }])).toContain(WAIT)
  await endTurn($)
  expect(pistesOf(listOf(w)).map(p => p.state)).toEqual(['pending', 'pending'])
  await typed($, 'continue')
  expect(await pistes($, [{ op: 'avis-drop', piste: 'retroA/p1', reason: REASON }])).toContain('change 1 (avis-drop retroA/p1): applied')
  await endTurn($)
  expect(pistesOf(listOf(w))[0]).toEqual(expect.objectContaining({ state: 'dropped', reason: REASON, stateBy: COO_AUTHOR }))
  expect(await tickOf($, 'retroA/p2')).toBe('☑')
})

test('cycle de vie : un spécialiste de la discussion du COO, même dans le tour tapé, est refusé', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w } = await cooOn($, on, NOW + 1_000_000, [piste('retroA/p1')])
  await adviceClick($, clock)
  await typed($, 'ok')
  expect(await pistes($, [{ op: 'avis-drop', piste: 'retroA/p1', reason: REASON }], 'a-specialiste')).toContain('never a specialist')
  expect(pistesOf(listOf(w))[0]!.state).toBe('pending')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p1' }])).toContain('ticked')
  await endTurn($)
})

test('cycle de vie : un clic dont la demande n’est pas partie ne la crée pas, et laisse celle d’avant ; un nouveau clic parti la remplace', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w } = await cooOn($, on, NOW + 2_000_000, [piste('retroA/p1'), piste('retroA/p2')])
  w.submit.drop = true
  await adviceClick($, clock)
  w.submit.drop = false
  await typed($, 'ok')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p1' }])).toContain(NO_ASK)
  await endTurn($)
  await adviceClick($, clock)
  // p2 change de texte : la demande d'avant la porte à 0 texte précédent.
  putList(w, [piste('retroA/p1'), piste('retroA/p2', { text: 'Texte nouveau', history: [earlier] })])
  await settle(clock, 6)
  await clock.advance(61_000)
  // Un second envoi qui n'est pas parti laisse la demande d'avant.
  w.submit.drop = true
  await adviceClick($, clock)
  w.submit.drop = false
  await typed($, 'ok')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p2' }])).toContain('refused: its text changed since the advice request')
  await endTurn($)
  await clock.advance(61_000)
  await adviceClick($, clock)
  await typed($, 'ok')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p2' }])).toContain('change 1 (avis-keep retroA/p2): applied (ticked)')
  await endTurn($)
})

test('cycle de vie : liste illisible au clic, la demande vide (tout « pas dans la demande ») ; siège perdu, la demande abandonnée', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w } = await cooOn($, on, NOW + 3_000_000, [piste('retroA/p1')])
  const pane = await mount($)
  await pane.press({ key: 'coo-page-pistes' })
  w.probe.refuseRead = (key: string) => key === 'coo-pistes:' || isListPath(key)
  await pane.press({ key: 'coo-pistes-advice' })
  await pane.unmount()
  await settle(clock, 2)
  w.probe.refuseRead = undefined
  await typed($, 'ok')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p1' }])).toContain('not in the advice request')
  await endTurn($)
  await clock.advance(61_000)
  await adviceClick($, clock)
  // Le siège passe ailleurs, puis revient : la demande ne revient pas avec lui.
  writeBoard(w, b => ({ ...b, coo: seatOf('session-B', clock.now()) }))
  await settle(clock, 6)
  writeBoard(w, b => ({ ...b, coo: seatOf('session-A', clock.now()) }))
  await settle(clock, 6)
  await typed($, 'ok')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p1' }])).toContain(NO_ASK)
  await endTurn($)
})

test('table des formes : siège pas tenu refusé ; hors forme, sans raison, texte vide refusés avec leur rang ; absente de la demande et changée refusées', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w } = await cooOn($, on, NOW + 4_000_000, [piste('retroA/p1'), piste('retroA/p2', { state: 'validated', card: 'kcarte01' }), piste('retroA/p3')])
  await adviceClick($, clock)
  await typed($, 'ok')
  const said = await pistes($, [
    { op: 'avis-keep', piste: 'p1' },
    { op: 'avis-drop', piste: 'retroA/p1' },
    { op: 'avis-keep', piste: 'retroA/p1', text: '' },
    { op: 'avis-drop', piste: 'retroA/p1', reason: ' ' },
    { op: 'avis-keep', piste: 'retroA/p2' },
  ])
  expect(said).toContain('change 1 (')
  expect(said).toContain('change 2 ("avis-drop" needs a "reason")')
  expect(said).toContain('change 3 (')
  expect(said).toContain('change 4 ("avis-drop" needs a "reason")')
  expect(said).toContain('change 5 (avis-keep retroA/p2): refused: this piste is not in the advice request')
  // Une rétro modifie p3 après le clic : refusée.
  putList(w, [piste('retroA/p1'), piste('retroA/p2', { state: 'validated', card: 'kcarte01' }), piste('retroA/p3', { text: 'neuf', history: [earlier] }), piste('retroA/p4')])
  await settle(clock, 6)
  expect(await pistes($, [{ op: 'avis-drop', piste: 'retroA/p3', reason: REASON }, { op: 'avis-keep', piste: 'retroA/p4' }])).toMatch(/change 1 \(avis-drop retroA\/p3\): refused: its text changed since the advice request.*change 2 \(avis-keep retroA\/p4\): refused: this piste is not in the advice request/)
  // p1 devient « validée » (un découpage) après le clic : refusée.
  putList(w, [piste('retroA/p1', { state: 'validated', card: 'kcarte02' }), piste('retroA/p2', { state: 'validated', card: 'kcarte01' }), piste('retroA/p3', { text: 'neuf', history: [earlier] }), piste('retroA/p4')])
  await settle(clock, 6)
  expect(await pistes($, [{ op: 'avis-drop', piste: 'retroA/p1', reason: REASON }])).toContain('refused: the piste is now “ validée ”')
  expect(pistesOf(listOf(w))[0]!.state).toBe('validated')
  await endTurn($)
  // Le siège ailleurs : le refus d'aujourd'hui, rien n'est écrit.
  writeBoard(w, b => ({ ...b, coo: seatOf('session-B', NOW + 4_100_000) }))
  await settle(clock, 6)
  await typed($, 'ok')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p1' }])).toMatch(/does not hold the COO seat|is for the COO discussion/)
  await endTurn($)
})

test('table des formes : avis-drop écarte et retire la coche ; avis-keep sans texte coche sans rien écrire ; avec texte, coche et commente ; commentaire refusé, coché quand même', { timeoutMs: 40000 }, async ($, on) => {
  const full = Array.from({ length: PISTE_COMMENTS_MAX }, (_, i) => ({ text: `c${i}`, by: 'retroB', at: NOW - 100 + i }))
  const { clock, w } = await cooOn($, on, NOW + 5_000_000, [piste('retroA/p1'), piste('retroA/p2'), piste('retroA/p3'), piste('retroA/p4', { comments: full })])
  // p1 cochée par la personne avant l'avis.
  const pane = await mount($)
  await pressAny(pane, { key: 'coo-piste-tick-retroA/p1' })
  await pane.unmount()
  await adviceClick($, clock)
  const before = JSON.stringify(listOf(w).pistes)
  await typed($, 'ok')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p2' }])).toContain('change 1 (avis-keep retroA/p2): applied (ticked)')
  // Rien d'écrit pour une coche.
  expect(JSON.stringify(listOf(w).pistes)).toBe(before)
  const said = await pistes($, [
    { op: 'avis-drop', piste: 'retroA/p1', reason: REASON },
    { op: 'avis-keep', piste: 'retroA/p3', text: 'ticket « Écarter » : 02' },
    { op: 'avis-keep', piste: 'retroA/p4', text: 'ticket 05' },
  ])
  await endTurn($)
  expect(said).toContain('change 1 (avis-drop retroA/p1): applied')
  expect(said).toContain('change 2 (avis-keep retroA/p3): applied (ticked; comment added)')
  expect(said).toMatch(/change 3 \(avis-keep retroA\/p4\): applied \(ticked; comment refused: /)
  const [p1, p2, p3, p4] = pistesOf(listOf(w))
  expect(p1).toEqual(expect.objectContaining({ state: 'dropped', reason: REASON, stateBy: COO_AUTHOR }))
  expect(p2!.comments).toEqual([])
  expect(p3!.comments).toEqual([expect.objectContaining({ text: 'ticket « Écarter » : 02', by: COO_AUTHOR })])
  expect(p4!.comments).toHaveLength(PISTE_COMMENTS_MAX)
  for (const id of ['retroA/p2', 'retroA/p3', 'retroA/p4']) expect(await tickOf($, id), id).toBe('☑')
  // L'écrit ne passe jamais par une boîte : la boîte de la discussion ne porte aucune opération de l'avis.
  expect((boxOf(w, 'session-A')?.ops ?? []).filter(o => String(o.op).startsWith('avis'))).toEqual([])
})

test('table des formes : avis-keep d’une piste comptée sans être montrée, la réponse le dit ; sa coche paraît quand elle entre dans la section', { timeoutMs: 40000 }, async ($, on) => {
  const many = Array.from({ length: 105 }, (_, i) => piste(`retroA/p${String(i).padStart(3, '0')}`))
  const { clock, w } = await cooOn($, on, NOW + 6_000_000, many)
  await adviceClick($, clock)
  await typed($, 'ok')
  expect(await pistes($, [{ op: 'avis-keep', piste: 'retroA/p104' }])).toContain('change 1 (avis-keep retroA/p104): applied (ticked (not shown yet')
  await endTurn($)
  // Cinq pistes en moins devant elle : elle entre dans la section, cochée.
  putList(w, many.map((p, i) => (i < 5 ? { ...p, state: 'done' } : p)))
  await settle(clock, 6)
  expect(await tickOf($, 'retroA/p104')).toBe('☑')
})

test('table des formes : rien de prouvé à la relecture (écriture ratée) : l’écart et le commentaire « not written » (un commentaire identique plus ancien ne le prouve pas) ; la coche, qui ne s’écrit pas, posée sur la piste relue inchangée', { timeoutMs: 40000 }, async ($, on) => {
  // p2 porte déjà ce texte, signé du COO, suivi d'un commentaire d'une rétro : le même texte s'ajouterait, sans être prouvé par l'ancien.
  const older = [
    { text: 'ticket 03', by: COO_AUTHOR, at: NOW - 20 },
    { text: 'vu', by: 'retroB', at: NOW - 10 },
  ]
  const { clock, w } = await cooOn($, on, NOW + 7_000_000, [piste('retroA/p1'), piste('retroA/p2', { comments: older })])
  await adviceClick($, clock)
  await typed($, 'ok')
  w.probe.refuseWrite = isListPath
  w.probe.refuseStore = (key: string) => key === 'coo-pistes:'
  const said = await pistes($, [{ op: 'avis-drop', piste: 'retroA/p1', reason: REASON }, { op: 'avis-keep', piste: 'retroA/p2', text: 'ticket 03' }])
  w.probe.refuseWrite = undefined
  w.probe.refuseStore = undefined
  await endTurn($)
  expect(said).toContain('change 1 (avis-drop retroA/p1): not written')
  expect(said).toContain('change 2 (avis-keep retroA/p2): applied (ticked; comment not written, send it again)')
  expect(pistesOf(listOf(w)).map(p => [p.state, p.comments.length])).toEqual([
    ['pending', 0],
    ['pending', 2],
  ])
  expect(await tickOf($, 'retroA/p2')).toBe('☑')
})

test('table des formes : avis-keep dont le commentaire est déjà le dernier du COO, une rétro commentant entre l’écriture et la relecture : « nothing to change », jamais « not written »', { timeoutMs: 40000 }, async ($, on) => {
  const mine = { text: 'ticket 05', by: COO_AUTHOR, at: NOW - 20 }
  const { clock, w } = await cooOn($, on, NOW + 7_500_000, [piste('retroA/p1', { comments: [mine] })])
  await adviceClick($, clock)
  await typed($, 'ok')
  // L'écrivain relit la liste (première lecture) ; avant la relecture de la réponse (la suivante), une rétro la commente.
  let reads = 0
  const interleave = () => {
    const list = listOf(w)
    const next = { ...list, pistes: list.pistes.map((p: any) => (p.id === 'retroA/p1' ? { ...p, comments: [...p.comments, { text: 'vu', by: 'retroB', at: NOW + 7_500_100 }] } : p)) }
    for (const k of Object.keys(w.files)) if (isListPath(k)) w.files[k] = JSON.stringify(next)
    w.mem['coo-pistes:'] = next
  }
  w.probe.refuseRead = (key: string) => {
    if (isListPath(key) || key === 'coo-pistes:') {
      reads++
      if (reads === 2) interleave()
    }
    return false
  }
  const said = await pistes($, [{ op: 'avis-keep', piste: 'retroA/p1', text: 'ticket 05' }])
  w.probe.refuseRead = undefined
  expect(reads).toBeGreaterThan(1)
  await endTurn($)
  expect(pistesOf(listOf(w))[0]!.comments.map(m => m.by)).toEqual([COO_AUTHOR, 'retroB'])
  expect(said).toContain('change 1 (avis-keep retroA/p1): applied (ticked; comment: nothing to change)')
})

test('table des formes : la même opération dans une boîte (forgée) est ignorée à la relecture, rien ne change ; un appel mêlé suit les deux chemins, rangs gardés', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w } = await cooOn($, on, NOW + 8_000_000, [piste('retroA/p1'), piste('retroA/p2')])
  // La boîte du COO lui-même (son auteur prouvé) : un commentaire ordinaire, appliqué et marqué, à côté des deux opérations
  // de l'avis forgées, ni appliquées ni marquées.
  putBox(w, 'session-A', [
    { id: 'oavis0001', op: 'avis-drop', piste: 'retroA/p1', by: COO_AUTHOR, at: NOW + 7_999_000, reason: REASON },
    { id: 'oavis0002', op: 'avis-keep', piste: 'retroA/p2', by: COO_AUTHOR, at: NOW + 7_999_000, text: 'x' },
    { id: 'ocomm0003', op: 'comment', piste: 'retroA/p2', by: COO_AUTHOR, at: NOW + 7_999_000, text: 'lu' },
  ])
  await settle(clock, 6)
  const [q1, q2] = pistesOf(listOf(w))
  expect(q1).toEqual(piste('retroA/p1'))
  expect(q2!.comments).toEqual([expect.objectContaining({ text: 'lu', by: COO_AUTHOR })])
  expect(listOf(w).applied).toEqual(['session-A/ocomm0003'])
  expect(await tickOf($, 'retroA/p2')).toBe('☐')
  // Un appel mêlé : le commentaire ordinaire par la boîte, la coche de l'avis par le clic, le refus à son rang.
  await adviceClick($, clock)
  await typed($, 'ok')
  const said = await pistes($, [{ op: 'comment', piste: 'retroA/p1', text: 'à relire' }, { op: 'avis-keep', piste: 'retroA/p2' }, { op: 'avis-keep', piste: 'x' }])
  await endTurn($)
  expect(said).toContain('comment retroA/p1: applied')
  expect(said).toContain('Advice: change 2 (avis-keep retroA/p2): applied (ticked).')
  expect(said).toMatch(/NOT recorded: change 3 \(/)
  expect(pistesOf(listOf(w))[0]!.comments).toEqual([expect.objectContaining({ text: 'à relire', by: COO_AUTHOR })])
  expect(pistesOf(listOf(w))[1]!.comments).toEqual([expect.objectContaining({ text: 'lu' })])
  // La boîte ne porte que les deux opérations forgées, toujours ignorées : l'appel n'y en a déposé aucune.
  expect((boxOf(w, 'session-A')?.ops ?? []).filter(o => String(o.op).startsWith('avis')).map(o => o.id)).toEqual(['oavis0001', 'oavis0002'])
})

test('table des formes : une mission « Pistes de rétro » ne peut pas envoyer d’opération de l’avis : refusée à son rang, rien n’est déposé', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const launch = { id: 'lpistes0001', card: 'kpistes01', at: NOW - 60_000, folder: pistesCardFolder('kpistes01'), start: 'to-tickets', mode: 'auto' }
  const pistesRun = { ...newRun('to-tickets', NOW - 50_000, 'Pistes de rétro'), status: 'active', owner: 'session-A', launch } as any
  writeBoard(w, b => ({ ...b, runs: [pistesRun], activeId: pistesRun.id }))
  putList(w, [piste('retroA/p1', { state: 'validated', card: 'kpistes01' })])
  await start($)
  await settle(clock, 6)
  await typed($, 'ok')
  const said = await pistes($, [{ op: 'avis-drop', piste: 'retroA/p1', reason: REASON }])
  await endTurn($)
  expect(said).toContain('change 1 (the advice operations')
  expect(said).toContain('Nothing recorded.')
  expect(boxOf(w, 'session-A')?.ops ?? []).toEqual([])
  expect(pistesOf(listOf(w))[0]!.state).toBe('validated')
})

test('« ✂ Découper la sélection » après l’avis : il valide les pistes cochées montrées ; une coche de l’avis se défait d’un clic', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w } = await cooOn($, on, NOW + 9_000_000, [piste('retroA/p1'), piste('retroA/p2'), piste('retroA/p3')])
  await adviceClick($, clock)
  await typed($, 'ok')
  await pistes($, [{ op: 'avis-keep', piste: 'retroA/p1' }, { op: 'avis-keep', piste: 'retroA/p2' }])
  await endTurn($)
  const pane = await mount($)
  await pressAny(pane, { key: 'coo-piste-tick-retroA/p2' })
  await pane.unmount()
  expect(await tickOf($, 'retroA/p2')).toBe('☐')
  const again = await mount($)
  await pressAny(again, { key: 'coo-pistes-cut-go' })
  await again.unmount()
  await settle(clock, 2)
  expect(pistesOf(listOf(w)).map(p => p.state)).toEqual(['validated', 'pending', 'pending'])
})
