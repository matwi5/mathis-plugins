// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { cooStatement, pistesWaitingOf, type CooStatement } from '../hooks/coo.ts'
import { PISTES_ADVICE_ASK } from '../hooks/coo-asks.ts'
import { coordinationRows } from '../hooks/coo-view.tsx'
import { emptyBoard } from '../hooks/model.ts'
import { emptyWaitlist, type Piste, type Waitlist } from '../hooks/pistes.ts'
import { parseRoadmap } from '../hooks/roadmap.ts'
import { roadmapAsk } from '../hooks/roadmap-asks.ts'
import { PANE, PLUGIN, openCoo, seedBoard, settle, start, world, writeBoard, type World } from './monde-coordination.ts'

// Le bouton « ✦ Avis du COO » du titre de la section « Pistes en attente » : il paraît tant qu'il reste une piste « pas
// encore validée », et envoie au Claude du COO une demande à texte fixe, sans piste ni valeur lue ailleurs, par le
// chemin des autres demandes de la vue (refus pendant un tour, marque d'une minute contre le second clic). Le clic
// n'écrit rien : ni la liste d'attente, ni une boîte, ni une coche.

const NOW = 770_000_000
const PROJECT = 'sans-projet-811c9dc5'
/** La demande, mot pour mot (texte validé). */
const ASK =
  "◆ COO : donne-moi ton avis sur les pistes en attente. Suis la section « L'avis sur les pistes » de tes consignes (/flow-board:coo) : pour chaque piste « pas encore validée » de la liste d'attente des rétros, dis-moi en tableau si tu la gardes ou si tu l'écartes, ta raison, et le ticket où tu la rangerais. N'écris rien dans la liste et ne coche rien avant ma réponse. Si ta dernière ligne « COO seat » dit que tu ne tiens plus le siège, n'écris rien."
const SENT = '◆ Demande envoyée au COO : il relit les pistes en attente.'
const AGAIN = '◆ Demande déjà envoyée au COO.'
const MISSED = '◆ La demande n’est pas partie : reclique.'
const TURN_OPEN = '◆ Claude travaille : reclique quand il a fini son tour.'
const SEAT_LOST = '◆ Cette discussion ne tient plus le siège du COO : rien n’est fait.'
const KEY = 'coo-pistes-advice'

const piste = (id: string, over: Partial<Piste> = {}): Piste => ({ id, retro: 'retroA', text: `Texte de ${id}`, files: [], state: 'pending', by: 'retroA', at: NOW - 1000, history: [], comments: [], ...over })
const listWith = (pistes: unknown[]): Waitlist => ({ ...emptyWaitlist(''), pistes })

// ─── La vue ──────────────────────────────────────────────────────────────

const headOf = (pistes: Piste[], extra: Partial<CooStatement> = {}) => {
  const pistesWaiting = pistesWaitingOf(pistes, [], [], new Map())
  const rows = coordinationRows({ ...cooStatement(emptyBoard('', 'p'), { now: NOW }), pistesWaiting, ...extra } as CooStatement, { page: 'pistes' })
  return rows.find(r => r.key === 'coo-pistes')
}

test('la demande est une constante au texte validé : aucune piste, aucun id, et elle ne commence pas par « / »', () => {
  expect(PISTES_ADVICE_ASK).toBe(ASK)
  expect(ASK.startsWith('/')).toBe(false)
  expect(ASK).not.toMatch(/retro[A-Za-z0-9]*\/p/)
})

test('le bouton sur le titre tant qu’il reste une piste « pas encore validée », montrée ou non ; aucun sans elle', () => {
  expect(headOf([piste('retroA/p1')])?.actions?.map(a => [a.key, a.label.replace(/\s/g, ' '), a.act])).toEqual([[KEY, '✦ Avis du COO', { kind: 'pistes-advice' }]])
  expect(headOf([piste('retroA/p1'), piste('retroA/p2')])?.actions?.map(a => a.key)).toEqual([KEY])
  // Au-delà de la borne de la section : des pistes comptées sans être montrées gardent le bouton.
  const many = Array.from({ length: 105 }, (_, i) => piste(`retroA/p${String(i).padStart(3, '0')}`))
  expect(headOf(many)?.actions?.map(a => a.key)).toEqual([KEY])
  // Aucune piste « pas encore validée » : la section ne montre que ses comptes, sans bouton.
  expect(headOf([piste('retroA/p1', { state: 'validated', card: 'kcarte01' }), piste('retroA/p2', { state: 'done' })])?.actions ?? []).toEqual([])
})

test('le bouton passe avant « 📋 Pistes pour mathis-plugins (N) » quand celui-ci est là', () => {
  const pluginPistes = { state: 'read' as const, pending: 2 }
  expect(headOf([piste('retroA/p1')], { pluginPistes } as Partial<CooStatement>)?.actions?.map(a => a.key)).toEqual([KEY, 'coo-plugin-pistes-go'])
})

test('le clic ne vise pas la feuille de route : aucune demande sur elle, même lue', () => {
  const roadmap = { where: 'poste' as const, path: '/p/feuille.md', read: parseRoadmap('## À reprendre\n- [R1] à décider · 2026-11-02 · COO · un texte\n'), gone: [] }
  // La même feuille de route fait partir une demande pour un clic qui la vise : elle est bien lue.
  expect(roadmapAsk({ kind: 'drop', id: 'R1' }, roadmap)).not.toBeNull()
  expect(roadmapAsk({ kind: 'pistes-advice' }, roadmap)).toBeNull()
})

test('liste illisible : la section n’est pas montrée, ni le bouton', () => {
  const rows = coordinationRows(cooStatement(emptyBoard('', 'p'), { now: NOW }), { page: 'pistes' })
  expect(rows.flatMap(r => r.actions ?? []).some(a => a.key === KEY)).toBe(false)
})

// ─── Le clic, dans le monde de la coordination ────────────────────────────────

const putList = (w: World, pistes: unknown[]) => {
  const list = listWith(pistes)
  w.files[`flow-board/pistes/${PROJECT}.json`] = JSON.stringify(list)
  w.mem['coo-pistes:'] = list
}
const pane = ($: any) => $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
const asks = (w: World): string[] => w.prompts.filter(p => p === ASK)
const cooWith = async ($: any, on: any, now: number) => {
  const clock = mock.clock(on, { now })
  const w = world(on)
  seedBoard(w)
  putList(w, [piste('retroA/p1'), piste('retroA/p2')])
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  // Tout ce qui part au Claude du COO après la mise en place, demande d'avis ou autre (une demande sur la feuille de route).
  const sent = w.prompts.length
  return { clock, w, sentNow: () => w.prompts.slice(sent) }
}
const click = async ($: any, clock: any) => {
  const ui = await pane($)
  await ui.press({ key: 'coo-page-pistes' })
  await ui.press({ key: KEY })
  await ui.unmount()
  await settle(clock, 2)
}
/** Ce que le clic pourrait écrire : la liste d'attente, les boîtes, le magasin. */
const written = (w: World): string => JSON.stringify([Object.entries(w.files).filter(([k]) => k.includes('/flow-board/pistes')), w.mem['coo-pistes:'], Object.keys(w.mem).filter(k => k.startsWith('pistes-boite')).sort()])

test('un clic, l’envoi parti : la demande une fois dans la discussion du COO, mot pour mot, et le message ; rien d’écrit', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, sentNow } = await cooWith($, on, NOW)
  const before = written(w)
  await click($, clock)
  // La demande seule : aucune autre (une demande sur la feuille de route) ne part avec elle.
  expect(sentNow()).toEqual([ASK])
  expect(w.toasts.at(-1)).toBe(SENT)
  expect(written(w)).toBe(before)
})

test('un second clic dans la minute, sans tour commencé depuis : « déjà envoyée », rien ne part ; une minute plus tard, il repart', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await cooWith($, on, NOW + 1_000_000)
  await click($, clock)
  await click($, clock)
  expect(asks(w)).toHaveLength(1)
  expect(w.toasts.at(-1)).toBe(AGAIN)
  await clock.advance(61_000)
  await click($, clock)
  expect(asks(w)).toHaveLength(2)
})

test('un clic pendant un tour du COO : le message, rien ne part', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, sentNow } = await cooWith($, on, NOW + 2_000_000)
  await $.turn.start({ turnId: 't1', text: 'un tour' } as any)
  await click($, clock)
  expect(sentNow()).toEqual([])
  expect(w.toasts.at(-1)).toBe(TURN_OPEN)
  await $.turn.complete({ turnId: 't1', answer: 'fait' } as any)
})

test('un envoi pas parti : le message d’échec, et un nouveau clic repart', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await cooWith($, on, NOW + 3_000_000)
  w.submit.drop = true
  await click($, clock)
  expect(w.toasts.at(-1)).toBe(MISSED)
  w.submit.drop = false
  await click($, clock)
  expect(asks(w)).toEqual([ASK])
  expect(w.toasts.at(-1)).toBe(SENT)
})

test('un clic, le siège perdu : le message, rien ne part', { timeoutMs: 30000 }, async ($, on) => {
  const now = NOW + 4_000_000
  const { clock, w, sentNow } = await cooWith($, on, now)
  const ui = await pane($)
  await ui.press({ key: 'coo-page-pistes' })
  writeBoard(w, b => ({ ...b, coo: { by: 'session-AUTRE', at: now + 50_000, seenAt: now + 50_000 } }))
  await ui.press({ key: KEY })
  await ui.unmount()
  await settle(clock, 2)
  expect(sentNow()).toEqual([])
  expect(w.toasts).toContain(SEAT_LOST)
})
