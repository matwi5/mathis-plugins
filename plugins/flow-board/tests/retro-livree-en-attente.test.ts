// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import type { CoordEntry, CoordRetro } from '../hooks/coordination.ts'
import { launchKey, type LaunchRecord } from '../hooks/launch.ts'
import { isDeliveryOver, newRun } from '../hooks/model.ts'
import { deliveredClosePending, isRetroResumeUseful, retroCardId, retroRequestRefusal, retroTarget } from '../hooks/retro-coo.ts'
import type { Run } from '../types'
import { PANE, PLUGIN, coordFile, entries, openCoo, settle, start, stored, world, writeBoard } from './monde-coordination.ts'
import { pressAny } from './page-coo.ts'

// Constat du 24/11/2026 : les rétros « Coordination visuelle du COO » et « Pistes de rétro du 20/11 » sont parties dans
// une nouvelle discussion. Leur mission étudiée avait été livrée (demande de clôture `closing` écrite à 04:25), mais sa
// discussion, arrêtée depuis la veille, ne l'avait pas appliquée : la mission restait `active`, `owner` = sa discussion.
// Au clic « Lancer en auto » de la carte de rétro, la discussion du manager doit être désignée quand même.

const T0 = 800_000_000
const MANAGER = 'aaaa1111-2222-3333-4444-555566667777'
const LAUNCH = 'labcdefgh12'

test('au clic, mission étudiée livrée dont la clôture attend sa discussion arrêtée : la demande va à la discussion du manager', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  // Close d'abord, pour que le siège pose sa carte de rétro (comme `offerRetros` à la livraison).
  const done = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, updatedAt: T0 - 60_000 } as Run
  writeBoard(w, b => ({ ...b, runs: [done] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  // L'état réel du 24/11 : la mission est encore active à son manager (clôture de livraison pas appliquée).
  const active = { ...done, status: 'active', updatedAt: T0 } as Run
  writeBoard(w, b => ({ ...b, runs: [active] }))
  w.coord.text = coordFile([{ id: 'cclosing0001', kind: 'closing', run: done.id, at: T0 - 5_000, delivered: { version: 'v', push: 'p' } }])
  await settle(clock, 6)
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(pane, { key: `coo-card-auto-${retroCardId(done.id)}` })
  await pane.unmount()
  const asked = entries(w).filter(e => e.kind === 'retro')
  expect(w.fills.filter(t => t.includes('dans une nouvelle discussion'))).toEqual([])
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatchObject({ run: done.id, session: MANAGER })
})

test('discussion du manager rouverte : la clôture de livraison s’applique, puis la rétro part ici, une fois', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = MANAGER
  const active = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'active', bornIn: MANAGER, owner: MANAGER, updatedAt: T0 - 60_000 } as Run
  writeBoard(w, b => ({ ...b, activeId: active.id, runs: [active] }))
  const record: LaunchRecord = { v: 1, id: LAUNCH, card: retroCardId(active.id), root: '', title: 'Rétrospective · Mission de B', start: 'retro', of: active.id, mode: 'auto', effort: 'high', folder: 'retro-Mission-de-B', at: T0 - 30_000, by: 'session-COO' }
  w.mem[launchKey(LAUNCH)] = record
  w.coord.text = coordFile([
    { id: 'cclosing0001', kind: 'closing', run: active.id, at: T0 - 60_000, delivered: { version: 'v', push: 'p' } },
    { id: 'cretro00001', kind: 'retro', run: active.id, at: T0 - 30_000, launch: LAUNCH, session: MANAGER },
  ])
  await start($)
  await settle(clock, 20)
  expect(stored(w).runs.find(r => r.id === active.id)?.status).toBe('done')
  expect(w.runs.filter(c => c.includes('retro'))).toHaveLength(1)
  expect((w.mem[launchKey(LAUNCH)] as LaunchRecord).claim?.by).toBe(MANAGER)
})

test('jumeau : mission étudiée active sans clôture de livraison en attente (en cours) : le chemin d’aujourd’hui, pas de demande au manager', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  const done = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, updatedAt: T0 - 60_000 } as Run
  writeBoard(w, b => ({ ...b, runs: [done] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  // Reprise dans sa discussion (aucune clôture demandée) : une mission en cours, jamais désignée.
  writeBoard(w, b => ({ ...b, runs: [{ ...done, status: 'active', updatedAt: T0 } as Run] }))
  await settle(clock, 6)
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(pane, { key: `coo-card-auto-${retroCardId(done.id)}` })
  await pane.unmount()
  expect(entries(w).filter(e => e.kind === 'retro')).toHaveLength(0)
})

test('repli au terminal : la reprise de la discussion du manager sert aussi quand la clôture de livraison de la mission étudiée attend', () => {
  const active = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'active', bornIn: MANAGER, owner: MANAGER } as Run
  const ask: CoordRetro = { id: 'cretro00001', kind: 'retro', run: active.id, at: T0 - 30_000, launch: LAUNCH, session: MANAGER }
  const base = { ask, here: 'session-COO', applied: new Set<string>(), record: { at: T0 - 30_000 }, now: T0 }
  // Close : la reprise sert (aujourd'hui).
  expect(isRetroResumeUseful({ ...base, runs: [{ ...active, status: 'done' } as Run] })).toBe(true)
  // Livrée, clôture pas encore appliquée par sa discussion arrêtée : la reprise doit servir aussi.
  expect(isRetroResumeUseful({ ...base, runs: [active], pendingClose: new Set([active.id]) })).toBe(true)
})

test('la clôture de livraison en attente : seulement une mission active visée par une clôture livrée, ni faite ni appliquée', () => {
  const active = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'active', bornIn: MANAGER, owner: MANAGER } as Run
  const close = (extra: Record<string, unknown> = {}): CoordEntry => ({ id: 'cclosing0001', kind: 'close', run: active.id, at: T0 - 5_000, delivered: { version: 'v', push: 'p' }, ...extra }) as CoordEntry
  expect([...deliveredClosePending([active], [close()])]).toEqual([active.id])
  // Déjà appliquée : la mission est close.
  expect(deliveredClosePending([{ ...active, status: 'done' } as Run], [close()]).size).toBe(0)
  // Le geste « clore » du COO, sans résultat de livraison : pas une clôture de livraison.
  expect(deliveredClosePending([active], [close({ delivered: undefined })]).size).toBe(0)
  // Notée faite par le COO.
  expect(deliveredClosePending([active], [close({ doneAt: T0 - 1_000 })]).size).toBe(0)
  // Une autre mission, ou une mission absente du fichier.
  expect(deliveredClosePending([], [close()]).size).toBe(0)
  // Travail relancé depuis le rapport que la livraison a emporté : la demande ne s'applique plus.
  const relaunched = { ...active, reportValidatedAt: T0 - 100_000, phases: active.phases.map(p => ({ ...p, status: 'active' as const })) } as Run
  expect(deliveredClosePending([relaunched], [close({ report: T0 - 200_000 })]).size).toBe(0)
  // Livrée puis reprise par la personne (livraison marquée, push fait) : plus rien à clore.
  const shipped = { ...active, phases: active.phases.map(p => ({ ...p, status: 'done' as const, steps: p.steps.map(s => ({ ...s, status: 'done' as const })) })) } as Run
  expect(isDeliveryOver(shipped)).toBe(true)
  expect(deliveredClosePending([shipped], [close()]).size).toBe(0)
  // Archivée.
  expect(deliveredClosePending([{ ...active, archivedAt: T0 - 1_000 } as Run], [close()]).size).toBe(0)
})

test('côté manager, monde : la clôture pas encore appliquée ici, la demande attend sans être notée vue, puis part une fois la mission close', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = MANAGER
  const active = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'active', bornIn: MANAGER, owner: MANAGER, updatedAt: T0 - 60_000 } as Run
  writeBoard(w, b => ({ ...b, activeId: active.id, runs: [active] }))
  w.mem[launchKey(LAUNCH)] = { v: 1, id: LAUNCH, card: retroCardId(active.id), root: '', title: 'Rétrospective · Mission de B', start: 'retro', of: active.id, mode: 'auto', effort: 'high', folder: 'retro-Mission-de-B', at: T0 - 30_000, by: 'session-COO' } as LaunchRecord
  // La clôture déjà notée appliquée ici sans l'être (une écriture perdue) : la mission reste active, la clôture en attente.
  w.mem['coo-applied:' + active.id] = ['cclosing0001']
  w.coord.text = coordFile([
    { id: 'cclosing0001', kind: 'closing', run: active.id, at: T0 - 60_000, delivered: { version: 'v', push: 'p' } },
    { id: 'cretro00001', kind: 'retro', run: active.id, at: T0 - 30_000, launch: LAUNCH, session: MANAGER },
  ])
  await start($)
  await settle(clock, 15)
  expect(stored(w).runs.find(r => r.id === active.id)?.status).toBe('active')
  expect(w.mem['coo-applied:' + active.id]).not.toContain('cretro00001')
  expect(w.runs.filter(c => c.includes('retro'))).toHaveLength(0)
  // La marque perdue retirée : la relecture suivante applique la clôture ici, puis la demande part, une fois.
  w.mem['coo-applied:' + active.id] = []
  await settle(clock, 20)
  expect(stored(w).runs.find(r => r.id === active.id)?.status).toBe('done')
  expect(w.runs.filter(c => c.includes('retro'))).toHaveLength(1)
  expect((w.mem[launchKey(LAUNCH)] as LaunchRecord).claim?.by).toBe(MANAGER)
})

test('côté manager : la mission étudiée active ici dont la clôture attend se réessaie à la relecture suivante, jamais notée vue', () => {
  const active = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'active', bornIn: MANAGER, owner: MANAGER } as Run
  const entry: CoordRetro = { id: 'cretro00001', kind: 'retro', run: active.id, at: T0 - 30_000, launch: LAUNCH, session: MANAGER }
  const record: LaunchRecord = { v: 1, id: LAUNCH, card: retroCardId(active.id), root: '', title: 'Rétrospective · Mission de B', start: 'retro', of: active.id, mode: 'auto', effort: 'high', folder: 'retro-Mission-de-B', at: T0 - 30_000, by: 'session-COO' }
  const base = { entry, runs: [active], here: MANAGER, root: '', record, isTurnOpen: false, now: T0 }
  expect(retroRequestRefusal({ ...base, pendingClose: new Set([active.id]) })).toBe('closing')
  // Sans clôture en attente : une mission plus close, comme aujourd'hui.
  expect(retroRequestRefusal(base)).toBe('state')
  // Close ici : prise.
  expect(retroRequestRefusal({ ...base, runs: [{ ...active, status: 'done' } as Run] })).toBeNull()
})

test('la désignation : la discussion qui tient la mission dont la clôture attend, jamais une autre', () => {
  const active = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'active', bornIn: MANAGER, owner: MANAGER } as Run
  const pending = new Set([active.id])
  expect(retroTarget(active, [active], 'session-COO', pending)).toBe(MANAGER)
  expect(retroTarget(active, [active], 'session-COO')).toBeNull()
  // Reprise ailleurs que dans sa discussion de naissance : le chemin d'aujourd'hui.
  const moved = { ...active, owner: 'cccc1111-2222-3333-4444-555566667777' } as Run
  expect(retroTarget(moved, [moved], 'session-COO', pending)).toBeNull()
  // Une autre mission en cours dans la discussion du manager : occupée (A8).
  const other = { ...newRun('implement', T0, 'Autre'), status: 'active', owner: MANAGER } as Run
  expect(retroTarget(active, [active, other], 'session-COO', pending)).toBeNull()
})

test('au terminal, mission livrée dont la clôture attend, sans prise au bout du délai : la saisie du COO porte la reprise de la discussion du manager', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  const done = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, updatedAt: T0 - 60_000 } as Run
  writeBoard(w, b => ({ ...b, runs: [done] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  writeBoard(w, b => ({ ...b, runs: [{ ...done, status: 'active', updatedAt: T0 } as Run] }))
  w.coord.text = coordFile([{ id: 'cclosing0001', kind: 'closing', run: done.id, at: T0 - 5_000, delivered: { version: 'v', push: 'p' } }])
  await settle(clock, 6)
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await pressAny(pane, { key: `coo-card-auto-${retroCardId(done.id)}` })
  await pane.unmount()
  const asked = entries(w).filter(e => e.kind === 'retro')
  expect(asked).toHaveLength(1)
  // La discussion du manager est arrêtée : personne ne prend la demande.
  await settle(clock, 30)
  const got = w.fills.filter(f => f.includes(`{"launch": "${asked[0].launch}"}`))
  expect(got).toHaveLength(1)
  expect(got[0]).toContain(`claude --bg --resume '${MANAGER}'`)
})
