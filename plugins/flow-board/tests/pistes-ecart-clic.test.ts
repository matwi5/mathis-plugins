// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { cooStatement, pistesWaitingOf, type CooStatement } from '../hooks/coo.ts'
import { coordinationRows } from '../hooks/coo-view.tsx'
import { emptyBoard } from '../hooks/model.ts'
import { CLICK_DROP_REASON, dropPistes } from '../hooks/pistes-ecart.ts'
import { COO_AUTHOR, emptyWaitlist, keepsPistes, pistesOf, type Piste, type Waitlist } from '../hooks/pistes.ts'
import { KEY, PANE, PLUGIN, isBoardFile, openCoo, seatOf, settle, start, world, writeBoard, type World } from './monde-coordination.ts'

// « Écarter » une piste d'un clic, avec confirmation. Invariant : « Une écriture d'une rétro ou du COO n'efface ni ne
// change jamais en silence la piste d'une autre ; une piste ne quitte jamais le fichier, et une piste en exécution ne
// change plus. Un clic n'écarte qu'une piste « pas encore validée », au texte montré quand la personne a cliqué
// « Écarter », après son « Confirmer » et tant que la discussion tient le siège du COO ; l'écart garde sa raison, son
// auteur et sa date. »

const NOW = 760_000_000
const PROJECT = 'sans-projet-811c9dc5'
const TURN_OPEN = '◆ Claude travaille : reclique quand il a fini son tour.'
const SEAT_LOST = '◆ Cette discussion ne tient plus le siège du COO : rien n’est fait.'
const DONE = (id: string) => `✕ Piste écartée : ${id}.`
const CHANGED = "◆ Rien n'est écarté : la piste a changé depuis ton affichage ; relis-la, puis reclique."
const SEAT_WRITE = "◆ Rien n'est écarté : ce COO ne tient plus le siège, ou le fichier des missions ne se lit pas."
const UNWRITTEN = "◆ Rien n'est écarté : la liste d'attente n'a pas pu s'écrire ; reclique dans un instant."

const piste = (id: string, over: Partial<Piste> = {}): Piste => ({ id, retro: 'retroA', text: `Texte de ${id}`, files: [], state: 'pending', by: 'retroA', at: NOW - 1000, history: [], comments: [], ...over })
const listWith = (pistes: unknown[]): Waitlist => ({ ...emptyWaitlist(''), pistes })
const earlier = { text: 'avant', files: [], by: 'retroB', at: NOW - 500 }

// ─── La fonction pure : la table des formes ─────────────────────────────────

test('« pas encore validée », même nombre de textes : écartée, raison fixe, auteur COO, date de l’écriture ; texte, historique et commentaires gardés', () => {
  const before = listWith([piste('retroA/p1', { history: [earlier], comments: [{ text: 'Voir R1', by: 'coo', at: NOW - 10 }] }), piste('retroA/p2')])
  const out = dropPistes(before, [{ id: 'retroA/p1', texts: 1, reason: CLICK_DROP_REASON }], NOW)
  expect([out.dropped, out.none, out.refused]).toEqual([['retroA/p1'], [], []])
  expect(pistesOf(out.list)[0]).toEqual({ ...pistesOf(before)[0], state: 'dropped', reason: CLICK_DROP_REASON, stateBy: COO_AUTHOR, stateAt: NOW })
  expect(pistesOf(out.list)[1]).toEqual(pistesOf(before)[1])
  expect(keepsPistes(before, out.list)).toBe(true)
})

test('absente de la liste, ou gardée hors forme : refusée, rien ne la touche', () => {
  const broken = { id: 'retroA/p2', cassé: true }
  const before = listWith([piste('retroA/p1'), broken])
  const out = dropPistes(before, [{ id: 'retroA/p9', texts: 0, reason: CLICK_DROP_REASON }, { id: 'retroA/p2', texts: 0, reason: CLICK_DROP_REASON }], NOW)
  expect(out.refused).toEqual([{ id: 'retroA/p9', why: 'absente de la liste' }, { id: 'retroA/p2', why: 'illisible dans la liste' }])
  expect(out.list).toBe(before)
})

test('« validée », « en ticket », « en exécution » ou « faite » : refusée, rien ne change', () => {
  const said = { validated: 'devenue « validée »', ticket: 'devenue « en ticket »', running: 'devenue « en exécution »', done: 'devenue « faite »' }
  for (const state of ['validated', 'ticket', 'running', 'done'] as const) {
    const before = listWith([piste('retroA/p1', { state, card: 'kcarte01', ...(state === 'ticket' || state === 'running' ? { mission: 'm1' } : {}), ...(state === 'running' ? { group: 'A' } : {}) })])
    expect(pistesOf(before)).toHaveLength(1)
    const out = dropPistes(before, [{ id: 'retroA/p1', texts: 0, reason: CLICK_DROP_REASON }], NOW)
    expect({ state, refused: out.refused, same: out.list === before }).toEqual({ state, refused: [{ id: 'retroA/p1', why: said[state] }], same: true })
  }
})

test('déjà écartée avec la raison fixe (autre forme comprise) : sans effet, l’écart d’avant gardé avec son auteur et sa date ; une autre raison : refusée', () => {
  const kept = piste('retroA/p1', { state: 'dropped', reason: CLICK_DROP_REASON, stateBy: 'coo', stateAt: NOW - 50 })
  const before = listWith([kept])
  const same = dropPistes(before, [{ id: 'retroA/p1', texts: 0, reason: `  ${CLICK_DROP_REASON.normalize('NFD')}` }], NOW)
  expect([same.dropped, same.none, same.refused]).toEqual([[], ['retroA/p1'], []])
  expect(same.list).toBe(before)
  const other = listWith([{ ...kept, reason: 'doublon' }])
  const out = dropPistes(other, [{ id: 'retroA/p1', texts: 0, reason: CLICK_DROP_REASON }], NOW)
  expect(out.refused).toEqual([{ id: 'retroA/p1', why: 'déjà écartée pour une autre raison' }])
  expect(out.list).toBe(other)
})

test('« pas encore validée », texte changé depuis le clic « Écarter » : refusée, rien ne change', () => {
  const before = listWith([piste('retroA/p1', { history: [earlier] })])
  const out = dropPistes(before, [{ id: 'retroA/p1', texts: 0, reason: CLICK_DROP_REASON }], NOW)
  expect(out.refused).toEqual([{ id: 'retroA/p1', why: 'son texte a changé depuis l’affichage' }])
  expect(out.list).toBe(before)
})

test('la raison fixe tient dans la borne des raisons et n’a pas la forme réservée aux écarts d’une mission', () => {
  expect(CLICK_DROP_REASON).toBe("écartée d'un clic dans la vue Coordination")
  expect(CLICK_DROP_REASON.length).toBeLessThanOrEqual(300)
  expect(CLICK_DROP_REASON.startsWith('déjà corrigée par')).toBe(false)
})

// ─── La section : la question ouverte ───────────────────────────────────────

test('la question ne marque que la piste qu’elle nomme, montrée « pas encore validée » au même nombre de textes ; l’empreinte n’en dépend pas', () => {
  const pistes = [piste('retroA/p1'), piste('retroA/p2', { history: [earlier] })]
  const none = pistesWaitingOf(pistes, [], [], new Map())
  expect(none.rows.map(r => r.isAsked ?? false)).toEqual([false, false])
  const asked = pistesWaitingOf(pistes, [], [], new Map(), { piste: 'retroA/p1', texts: 0 })
  expect(asked.rows.map(r => r.isAsked ?? false)).toEqual([true, false])
  expect(asked.print).toBe(none.print)
  // Le texte a changé depuis le clic : plus marquée.
  expect(pistesWaitingOf(pistes, [], [], new Map(), { piste: 'retroA/p2', texts: 0 }).rows.map(r => r.isAsked ?? false)).toEqual([false, false])
})

test('la ligne de confirmation suit la piste dans son rectangle : « Écarter cette piste ? », « Confirmer » coloré, « Annuler »', () => {
  const pistesWaiting = pistesWaitingOf([piste('retroA/p1'), piste('retroA/p2')], [], [], new Map(), { piste: 'retroA/p1', texts: 0 })
  const rows = coordinationRows({ ...cooStatement(emptyBoard('', 'p'), { now: NOW }), pistesWaiting } as CooStatement, { page: 'pistes' })
  const keys = rows.map(r => r.key)
  const at = keys.indexOf('coo-piste-retroA/p1')
  expect(keys[at + 1]).toBe('coo-piste-drop-ask-retroA/p1')
  expect(keys).not.toContain('coo-piste-drop-ask-retroA/p2')
  const [line, ask] = [rows[at]!, rows[at + 1]!]
  expect(ask.frame?.id).toBe(line.frame?.id)
  expect(ask.parts.map(p => p.text)).toEqual(['Écarter cette piste ?'])
  expect(ask.actions!.map(a => [a.label, a.isPrimary ?? false])).toEqual([['Confirmer', true], ['Annuler', false]])
  expect(line.actions!.map(a => a.label)).toEqual(['☐', 'Écarter'])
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
const mount = ($: any, surface = 'desktop') => $.ui.mount({ plugin: PLUGIN, surface, ...PANE })
/** Le COO ici, la liste relue, la vue montée sur sa page « Pistes ». */
const cooOn = async ($: any, clock: any, w: World, pistes: unknown[]) => {
  putList(w, pistes)
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const pane = await mount($)
  await pane.press({ key: 'coo-page-pistes' })
  return pane
}
const askOf = (pane: any, id: string) => pane.find({ key: `coo-piste-drop-ask-${id}` })
const toastsSince = (w: World, n: number): string[] => w.toasts.slice(n)
const turn = async ($: any, id: string, fn: () => Promise<void>) => {
  await $.turn.start({ turnId: id, text: 'un tour' } as any)
  await fn()
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: id, reason: 'answer' } as any)
}
const loseSeat = (w: World) => writeBoard(w, b => ({ ...b, coo: seatOf('session-B', NOW + 20_000) }))

test('la vue : un bouton « Écarter » à côté de la case de chaque piste « pas encore validée » montrée ; aucun ailleurs ; « Écarter » ouvre la ligne de confirmation sous la piste', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1'), piste('retroA/p2'), piste('retroA/p3', { state: 'validated', card: 'kcarte01' })])
  expect(await pane.find({ key: 'coo-piste-drop-retroA/p1' })).toBeDefined()
  expect(await pane.find({ key: 'coo-piste-drop-retroA/p2' })).toBeDefined()
  expect(await pane.find({ key: 'coo-piste-drop-retroA/p3' })).toBeUndefined()
  expect(await askOf(pane, 'retroA/p1')).toBeUndefined()
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  const ask = await askOf(pane, 'retroA/p1')
  expect(ask).toBeDefined()
  expect(await pane.find({ key: 'coo-piste-drop-confirm-retroA/p1' })).toBeDefined()
  expect(await pane.find({ key: 'coo-piste-drop-cancel' })).toBeDefined()
  expect(await askOf(pane, 'retroA/p2')).toBeUndefined()
  // « Écarter » sur une autre piste : la question passe à elle.
  await pane.press({ key: 'coo-piste-drop-retroA/p2' })
  expect(await askOf(pane, 'retroA/p1')).toBeUndefined()
  expect(await askOf(pane, 'retroA/p2')).toBeDefined()
  await pane.unmount()
  // Au terminal : le bouton aussi.
  const term = await mount($, 'terminal')
  expect(await term.find({ key: 'coo-piste-drop-retroA/p1' })).toBeDefined()
  await term.unmount()
})

test('la vue : sans piste « pas encore validée », aucun bouton ; une piste comptée sans être montrée n’en a pas ; liste illisible, pas de section', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  // Au-delà de la borne de la section (100 pistes montrées) : les dernières sont comptées sans être montrées.
  const many = Array.from({ length: 105 }, (_, i) => piste(`retroA/p${String(i).padStart(3, '0')}`))
  const pane = await cooOn($, clock, w, many)
  const buttons = (await pane.findAll({ type: 'Button' })).filter((b: any) => String(b.props.key ?? '').startsWith('coo-piste-drop-'))
  const shown = (await pane.findAll({ type: 'Button' })).filter((b: any) => String(b.props.key ?? '').startsWith('coo-piste-tick-'))
  expect(shown.length).toBeGreaterThan(0)
  expect(shown.length).toBeLessThan(105)
  expect(await pane.find({ key: 'coo-pistes-more' })).toBeDefined()
  expect(buttons.length).toBe(shown.length)
  await pane.unmount()
  putList(w, [piste('retroA/p1', { state: 'validated', card: 'kcarte01' })])
  await settle(clock, 6)
  const none = await mount($)
  await none.press({ key: 'coo-page-pistes' })
  expect((await none.findAll({ type: 'Button' })).filter((b: any) => String(b.props.key ?? '').startsWith('coo-piste-drop-'))).toEqual([])
  await none.unmount()
  w.files[`flow-board/pistes/${PROJECT}.json`] = '{ pas une liste'
  for (const k of Object.keys(w.files)) if (k.startsWith('/') && isListPath(k)) w.files[k] = '{ pas une liste'
  w.mem['coo-pistes:'] = { v: 9 }
  await settle(clock, 6)
  const unread = await mount($)
  await unread.press({ key: 'coo-page-pistes' })
  expect(await unread.find({ key: 'coo-pistes' })).toBeUndefined()
  await unread.unmount()
})

test('« Confirmer » : l’écart est écrit, signé du COO et daté, la piste quitte la section et rejoint le compte des faites ou écartées ; la coche part ; message 1', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const before = [piste('retroA/p1', { history: [earlier], comments: [{ text: 'Voir R1', by: 'coo', at: NOW - 10 }] }), piste('retroA/p2')]
  const pane = await cooOn($, clock, w, before)
  await pane.press({ key: 'coo-piste-tick-retroA/p1' })
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  const n = w.toasts.length
  await pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
  await settle(clock, 2)
  expect(toastsSince(w, n)).toEqual([DONE('retroA/p1')])
  const list = listOf(w)
  const [p1, p2] = pistesOf(list)
  expect(p1).toEqual({ ...before[0], state: 'dropped', reason: CLICK_DROP_REASON, stateBy: COO_AUTHOR, stateAt: expect.any(Number) })
  expect(p2).toEqual(before[1])
  expect(keepsPistes(listWith(before), list)).toBe(true)
  await pane.unmount()
  await settle(clock, 6)
  const after = await mount($)
  await after.press({ key: 'coo-page-pistes' })
  expect(await after.find({ key: 'coo-piste-retroA/p1' })).toBeUndefined()
  expect(await askOf(after, 'retroA/p1')).toBeUndefined()
  expect(await after.find({ key: 'coo-pistes-closed' })).toBeDefined()
  // La coche est partie avec elle : rien de coché.
  const cut = await after.find({ key: 'coo-pistes-cut' })
  expect(JSON.stringify(cut?.props ?? {})).not.toMatch(/1 cochée/)
  await after.unmount()
})

test('« Annuler » referme la ligne ; « ✂ Découper la sélection » part ensuite comme avant (l’empreinte ne dépend pas de la question)', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1')])
  await pane.press({ key: 'coo-piste-tick-retroA/p1' })
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  expect(await askOf(pane, 'retroA/p1')).toBeDefined()
  await pane.press({ key: 'coo-piste-drop-cancel' })
  expect(await askOf(pane, 'retroA/p1')).toBeUndefined()
  // Rouverte, puis le découpage d'un dessin pris avec la question ouverte : il part.
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  const n = w.toasts.length
  await pane.press({ key: 'coo-pistes-cut-go' })
  await settle(clock, 2)
  expect(toastsSince(w, n).join('\n')).toMatch(/1 piste\(s\) validée\(s\)/)
  expect(pistesOf(listOf(w))[0]!.state).toBe('validated')
  await pane.unmount()
})

test('un clic d’un autre genre referme la question, même refusé ensuite ; un geste d’affichage et un changement d’onglet aussi', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1'), piste('retroA/p2')])
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  await pane.press({ key: 'coo-piste-tick-retroA/p2' })
  expect(await askOf(pane, 'retroA/p1')).toBeUndefined()
  // Un clic d'un autre genre refusé pendant un tour : la question tombe quand même.
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  await turn($, 't1', async () => {
    await pane.press({ key: 'coo-piste-tick-retroA/p2' })
  })
  expect(await askOf(pane, 'retroA/p1')).toBeUndefined()
  // Un geste d'affichage (changer de page, revenir).
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  await pane.press({ key: 'coo-page-overview' })
  await pane.press({ key: 'coo-page-pistes' })
  expect(await askOf(pane, 'retroA/p1')).toBeUndefined()
  // Un changement d'onglet (Agents, puis retour à Coordination).
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  await pane.press({ key: 'tab-agents' })
  await pane.press({ key: 'tab-coord' })
  expect(await askOf(pane, 'retroA/p1')).toBeUndefined()
  await pane.unmount()
})

test('la perte du siège referme la question ; un clic de la question, le siège perdu : le message de cooDo, rien d’écrit', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1')])
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  expect(await askOf(pane, 'retroA/p1')).toBeDefined()
  const before = JSON.stringify(listOf(w))
  loseSeat(w)
  const n = w.toasts.length
  // Un « Confirmer » d'un dessin encore ouvert, le siège perdu : refusé par le siège.
  await pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
  expect(toastsSince(w, n)).toEqual([SEAT_LOST])
  expect(JSON.stringify(listOf(w))).toBe(before)
  await pane.unmount()
  // Le siège repris, la question ne revient pas (la page « Pistes » reste celle de l'affichage).
  writeBoard(w, b => ({ ...b, coo: seatOf('session-A', NOW + 30_000) }))
  await settle(clock, 6)
  const again = await mount($)
  expect(await again.find({ key: 'coo-piste-retroA/p1' })).toBeDefined()
  expect(await askOf(again, 'retroA/p1')).toBeUndefined()
  // « Écarter », le siège perdu (pris plus tard par une autre discussion) : le message, rien ne s'ouvre.
  writeBoard(w, b => ({ ...b, coo: seatOf('session-B', NOW + 60_000) }))
  const m = w.toasts.length
  await again.press({ key: 'coo-piste-drop-retroA/p1' })
  expect(toastsSince(w, m)).toEqual([SEAT_LOST])
  expect(await askOf(again, 'retroA/p1')).toBeUndefined()
  await again.unmount()
  expect(JSON.stringify(listOf(w))).toBe(before)
})

test('la perte du siège vue par la surveillance du siège referme la question', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1')])
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  await pane.unmount()
  loseSeat(w)
  await settle(clock, 6)
  writeBoard(w, b => ({ ...b, coo: seatOf('session-A', NOW + 40_000) }))
  await settle(clock, 6)
  const again = await mount($)
  expect(await again.find({ key: 'coo-piste-retroA/p1' })).toBeDefined()
  expect(await askOf(again, 'retroA/p1')).toBeUndefined()
  await again.unmount()
})

test('pendant un tour du COO : « Écarter », « Confirmer » et « Annuler » disent d’attendre, la question ne change pas', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1'), piste('retroA/p2')])
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  const before = JSON.stringify(listOf(w))
  const n = w.toasts.length
  await turn($, 't1', async () => {
    await pane.press({ key: 'coo-piste-drop-retroA/p2' })
    await pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
    await pane.press({ key: 'coo-piste-drop-cancel' })
  })
  expect(toastsSince(w, n)).toEqual([TURN_OPEN, TURN_OPEN, TURN_OPEN])
  expect(await askOf(pane, 'retroA/p1')).toBeDefined()
  expect(await askOf(pane, 'retroA/p2')).toBeUndefined()
  expect(JSON.stringify(listOf(w))).toBe(before)
  await pane.unmount()
})

test('« Écarter » sur une piste qui n’est plus « pas encore validée » dans la liste relue : rien ne s’ouvre', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1'), piste('retroA/p2')])
  // Le dessin montre encore p2 « pas encore validée » ; la liste relue la dit validée.
  putList(w, [piste('retroA/p1'), piste('retroA/p2', { state: 'validated', card: 'kcarte01' })])
  await settle(clock, 6)
  await pane.press({ key: 'coo-piste-drop-retroA/p2' })
  await pane.unmount()
  // Rendue « pas encore validée » au même texte : aucune question ne s'était ouverte sur elle.
  putList(w, [piste('retroA/p1'), piste('retroA/p2', { stateBy: 'coo', stateAt: NOW + 1 })])
  await settle(clock, 6)
  const again = await mount($)
  expect(await again.find({ key: 'coo-piste-retroA/p2' })).toBeDefined()
  expect(await askOf(again, 'retroA/p2')).toBeUndefined()
  await again.unmount()
})

test('« Écarter » sur un dessin dont le texte a changé depuis (une rétro l’a modifiée) : rien ne s’ouvre, même sous le texte nouveau', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1')])
  // Le dessin montre p1 sans texte précédent ; la liste relue porte déjà son texte suivant.
  putList(w, [piste('retroA/p1', { text: 'Texte nouveau', history: [earlier] })])
  await settle(clock, 6)
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  await pane.unmount()
  const again = await mount($)
  expect(await again.find({ key: 'coo-piste-retroA/p1' })).toBeDefined()
  expect(await askOf(again, 'retroA/p1')).toBeUndefined()
  await again.unmount()
})

test('« Confirmer », le siège perdu juste après l’écriture : l’écart écrit se dit écrit (message 1), jamais « Rien n’est écarté »', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1'), piste('retroA/p2')])
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  // L'écriture de la liste passe ; aussitôt après, le siège part à une autre discussion.
  let armed = false
  w.probe.refuseWrite = (path: string) => {
    if (isListPath(path)) armed = true
    return false
  }
  w.probe.refuseStore = (key: string) => {
    if (key === 'coo-pistes:') armed = true
    return false
  }
  w.probe.onBoardRead = () => {
    if (!armed) return
    armed = false
    writeBoard(w, b => ({ ...b, coo: seatOf('session-B', clock.now()) }))
  }
  const n = w.toasts.length
  await pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
  w.probe.refuseWrite = undefined
  w.probe.refuseStore = undefined
  w.probe.onBoardRead = undefined
  await settle(clock, 2)
  expect(pistesOf(listOf(w))[0]).toEqual(expect.objectContaining({ state: 'dropped', reason: CLICK_DROP_REASON }))
  expect(toastsSince(w, n)).toEqual([DONE('retroA/p1')])
  await pane.unmount()
})

test('« Confirmer », la piste changée depuis « Écarter » (texte, état, déjà écartée pour une autre raison) : refusée, message 2, la question fermée', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1'), piste('retroA/p2'), piste('retroA/p3')])
  const changed: [string, Piste][] = [
    ['retroA/p1', piste('retroA/p1', { history: [earlier] })],
    ['retroA/p2', piste('retroA/p2', { state: 'validated', card: 'kcarte01' })],
    ['retroA/p3', piste('retroA/p3', { state: 'dropped', reason: 'doublon', stateBy: 'retroB', stateAt: NOW - 5 })],
  ]
  for (const [id, now] of changed) {
    putList(w, [piste('retroA/p1'), piste('retroA/p2'), piste('retroA/p3')])
    await settle(clock, 6)
    await pane.press({ key: `coo-piste-drop-${id}` })
    const rest = changed.map(([i]) => (i === id ? now : piste(i)))
    putList(w, rest)
    const before = JSON.stringify(listOf(w))
    const n = w.toasts.length
    await pane.press({ key: `coo-piste-drop-confirm-${id}` })
    await settle(clock, 2)
    expect({ id, said: toastsSince(w, n) }).toEqual({ id, said: [CHANGED] })
    expect(pistesOf(listOf(w)).find(p => p.id === id)).toEqual(now)
    expect(JSON.parse(JSON.stringify(listOf(w))).pistes).toEqual(JSON.parse(before).pistes)
    expect(await askOf(pane, id)).toBeUndefined()
  }
  await pane.unmount()
})

test('« Confirmer », la piste déjà écartée d’un clic : sans effet, message 1, l’écart d’avant gardé', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1')])
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  const kept = piste('retroA/p1', { state: 'dropped', reason: CLICK_DROP_REASON, stateBy: COO_AUTHOR, stateAt: NOW - 3 })
  putList(w, [kept])
  const n = w.toasts.length
  await pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
  await settle(clock, 2)
  expect(toastsSince(w, n)).toEqual([DONE('retroA/p1')])
  expect(pistesOf(listOf(w))[0]).toEqual(kept)
  await pane.unmount()
})

test('« Confirmer », le siège refusé à la relecture d’avant l’écriture : message 3, rien d’écrit, la question fermée', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1')])
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  const before = JSON.stringify(listOf(w))
  // La première relecture du board (la garde de siège du clic) passe ; les suivantes (celle de l'écriture) ne se lisent plus.
  const reads = { file: 0, store: 0 }
  w.probe.refuseRead = (key: string) => {
    const kind = isBoardFile(key) ? 'file' : key === KEY ? 'store' : null
    if (kind === null) return false
    reads[kind] += 1
    return reads[kind] >= 2
  }
  const n = w.toasts.length
  await pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
  w.probe.refuseRead = undefined
  await settle(clock, 2)
  expect(toastsSince(w, n)).toEqual([SEAT_WRITE])
  expect(JSON.stringify(listOf(w))).toBe(before)
  expect(await askOf(pane, 'retroA/p1')).toBeUndefined()
  await pane.unmount()
})

test('« Confirmer », l’écriture ratée : message 4, la question reste ouverte, un second « Confirmer » écrit', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1')])
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  w.probe.refuseWrite = isListPath
  w.probe.refuseStore = (key: string) => key === 'coo-pistes:'
  const n = w.toasts.length
  await pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
  await settle(clock, 2)
  expect(toastsSince(w, n)).toEqual([UNWRITTEN])
  expect(pistesOf(listOf(w))[0]!.state).toBe('pending')
  expect(await askOf(pane, 'retroA/p1')).toBeDefined()
  w.probe.refuseWrite = undefined
  w.probe.refuseStore = undefined
  const m = w.toasts.length
  await pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
  await settle(clock, 2)
  expect(toastsSince(w, m)).toEqual([DONE('retroA/p1')])
  expect(pistesOf(listOf(w))[0]).toEqual(expect.objectContaining({ state: 'dropped', reason: CLICK_DROP_REASON, stateBy: COO_AUTHOR }))
  await pane.unmount()
})

test('un « Confirmer » en vol dont l’écriture rate : un clic d’un autre genre pendant ses attentes l’empêche de rouvrir la question', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1'), piste('retroA/p2')])
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  w.probe.refuseWrite = isListPath
  w.probe.refuseStore = (key: string) => key === 'coo-pistes:'
  const confirm = pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
  const tick = pane.press({ key: 'coo-piste-tick-retroA/p2' })
  await Promise.all([confirm, tick])
  await settle(clock, 2)
  w.probe.refuseWrite = undefined
  w.probe.refuseStore = undefined
  expect(w.toasts).toContain(UNWRITTEN)
  expect(pistesOf(listOf(w))[0]!.state).toBe('pending')
  expect(await askOf(pane, 'retroA/p1')).toBeUndefined()
  await pane.unmount()
})

test('un « Confirmer » en vol : « Écarter » sur une autre piste pendant ses attentes ne change pas ce qu’il écarte ; un second « Confirmer » ne fait rien', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const pane = await cooOn($, clock, w, [piste('retroA/p1'), piste('retroA/p2')])
  await pane.press({ key: 'coo-piste-drop-retroA/p1' })
  // Deux appels de l'action du même panneau : « Confirmer » de p1, puis « Écarter » de p2 et un second « Confirmer », sans attendre.
  const confirm = pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
  const other = pane.press({ key: 'coo-piste-drop-retroA/p2' })
  const again = pane.press({ key: 'coo-piste-drop-confirm-retroA/p1' })
  await Promise.all([confirm, other, again])
  await settle(clock, 2)
  const [p1, p2] = pistesOf(listOf(w))
  expect(p1!.state).toBe('dropped')
  expect(p2!.state).toBe('pending')
  expect(w.toasts.filter(t => t === DONE('retroA/p1'))).toHaveLength(1)
  await pane.unmount()
})
