// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { discussionsToClose } from '../hooks/discussions.ts'
import { archiveMarkOf, newRun } from '../hooks/model.ts'
import { retroCardId } from '../hooks/retro-coo.ts'
import type { Run } from '../types'
import { PANE, PLUGIN, TOOL, openCoo, settle, start, stored, world, writeBoard } from './monde-coordination.ts'

// La fin d'une rétro lancée par sa carte : le COO archive la mission étudiée et la rétro, puis ferme leur discussion,
// sans clic. Constat du 24/11/2026 : l'archivage s'est fait à 04:43, la demande de fermeture attendait encore le
// prochain tour du COO à 05:40 ; depuis (choix de Mathis du 24/11/2026), elle part une minute après la fin de la rétro.

const T0 = 800_000_000
const MANAGER = 'aaaa1111-2222-3333-4444-555566667777'

test('fin de la rétro chez le manager : les deux missions archivées marque « retro », la discussion à fermer une fois, et la demande de la fermer part au COO sans attendre son tour', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  const s = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, finishedAt: T0 - 600_000, updatedAt: T0 - 600_000 } as Run
  const r = { ...newRun('retro', T0 - 500_000, 'Rétrospective · Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, finishedAt: T0 - 100_000, updatedAt: T0 - 100_000, launch: { id: 'lretro00001', card: retroCardId(s.id), at: T0 - 510_000, folder: 'retro-Mission-de-B', start: 'retro', of: s.id, mode: 'auto' } } as unknown as Run
  writeBoard(w, b => ({ ...b, runs: [s, r] }))
  await start($)
  await openCoo($, clock)
  const before = w.prompts.length
  await settle(clock, 16)
  const runs = stored(w).runs
  for (const id of [s.id, r.id]) expect(archiveMarkOf(runs.find(x => x.id === id)!)).toBe('retro')
  expect(discussionsToClose(runs, [], 'session-COO').map(d => d.session)).toEqual([MANAGER])
  // La personne n'a rien tapé : la demande de fermeture part quand même, une fois.
  const asks = w.prompts.slice(before).filter(t => t.includes('"toClose"'))
  expect(asks).toHaveLength(1)
  expect(asks[0]).toContain(MANAGER)
})

test('jumeau : une rétro finie depuis 5 secondes n’envoie rien tout de suite ; le délai passé, une demande, que la note ne réarme jamais', { timeoutMs: 90000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  const s = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, finishedAt: T0 - 600_000, updatedAt: T0 - 600_000 } as Run
  const r = { ...newRun('retro', T0 - 500_000, 'Rétrospective · Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, finishedAt: T0 - 5_000, updatedAt: T0 - 5_000, launch: { id: 'lretro00001', card: retroCardId(s.id), at: T0 - 510_000, folder: 'retro-Mission-de-B', start: 'retro', of: s.id, mode: 'auto' } } as unknown as Run
  writeBoard(w, b => ({ ...b, runs: [s, r] }))
  await start($)
  await openCoo($, clock)
  const before = w.prompts.length
  await settle(clock, 16)
  // Archivée, mais la discussion du manager finit peut-être encore son tour : rien ne part.
  expect(archiveMarkOf(stored(w).runs.find(x => x.id === r.id)!)).toBe('retro')
  expect(w.prompts.slice(before).filter(t => t.includes('"toClose"'))).toHaveLength(0)
  await settle(clock, 60)
  expect(w.prompts.slice(before).filter(t => t.includes('"toClose"'))).toHaveLength(1)
  // Sans réponse du COO, le pas à pas renvoie sa tâche une fois puis s'arrête ; la note de la rétro, effacée à
  // l'armement, ne le réarme jamais (sans quoi la demande repartirait à chaque arrêt).
  await settle(clock, 600)
  expect(w.prompts.slice(before).filter(t => t.includes('"toClose"'))).toHaveLength(2)
})

/** Une mission d'une autre discussion, son rapport validé, en pause : elle attend sa livraison. */
const validated = (now: number): Run => {
  const run = newRun('implement', now - 90_000, 'Mission livrée')
  const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: now - 60_000 }
  const report = { ...run.phases[0]!, skill: 'compte-rendu', status: 'done' as const, startedAt: now - 50_000, finishedAt: now - 40_000, steps: [], items: [] }
  return { ...run, phases: [done, report], cursor: 1, status: 'paused', reportValidatedAt: now - 40_000, updatedAt: now - 1_000 } as Run
}

test('une rétro qui finit pendant le rangement d’une livraison : le rangement n’est ni remplacé ni doublé, la note de la rétro attend sa fin, puis arme la fermeture', { timeoutMs: 60000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  writeBoard(w, b => ({ ...b, runs: [validated(T0)] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const press = async (key: string) => {
    const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
    await pane.press({ key })
    await pane.unmount()
  }
  const report = async (step: string) => String(((await $.tool.call({ tool: TOOL, delivery: { step, ok: true, detail: 'fait' } } as any)) as any).result)
  await press('coo-deliver')
  await report('version')
  await settle(clock, 6)
  await report('push')
  await settle(clock, 6)
  await report('project')
  const tidy = () => ((w.mem['coo-delivery:'] as any)?.steps ?? []).find((s: any) => s.key === 'rangement')
  const tasks = () => w.prompts.flatMap(p => /Tidy-up task « ([^»]+) »/.exec(p)?.[1] ?? [])
  // Le rangement de la livraison est armé et mène ses tâches.
  await settle(clock, 6)
  expect(tidy()?.status).toBe('running')
  const before = tasks().length
  expect(before).toBeGreaterThan(0)
  // Une rétro finie depuis plus d'une minute, chez le manager : elle s'archive pendant le rangement.
  const now = T0 + 24_000
  const s = { ...newRun('implement', now - 900_000, 'Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, finishedAt: now - 600_000, updatedAt: now - 600_000 } as Run
  const r = { ...newRun('retro', now - 500_000, 'Rétrospective · Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, finishedAt: now - 100_000, updatedAt: now - 100_000, launch: { id: 'lretro00001', card: retroCardId(s.id), at: now - 510_000, folder: 'retro-Mission-de-B', start: 'retro', of: s.id, mode: 'auto' } } as unknown as Run
  writeBoard(w, b => ({ ...b, runs: [...b.runs, s, r] }))
  await settle(clock, 90)
  expect(archiveMarkOf(stored(w).runs.find(x => x.id === r.id)!)).toBe('retro')
  // Toujours le rangement de la livraison : aucune tâche de plus que la sienne (son message attend sa fin de tour).
  expect(tidy()?.status).toBe('running')
  expect(tasks().length).toBe(before)
  // Le rangement fini sans ranger (le pas à pas désarmé) : la note, gardée, arme alors la fermeture de la discussion de la rétro.
  await press('coo-deliver-finish')
  await settle(clock, 10)
  const after = w.prompts.filter(t => /Tidy-up task « fermetures »/.test(t))
  expect(after.at(-1)).toContain(MANAGER)
  expect(tasks().length).toBe(before + 1)
})

test('le délai passé pendant un tour du COO : rien ne part tant que le tour est ouvert, puis une demande au repos', { timeoutMs: 60000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  const s = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, finishedAt: T0 - 600_000, updatedAt: T0 - 600_000 } as Run
  const r = { ...newRun('retro', T0 - 500_000, 'Rétrospective · Mission de B'), status: 'done', bornIn: MANAGER, owner: MANAGER, finishedAt: T0 - 5_000, updatedAt: T0 - 5_000, launch: { id: 'lretro00001', card: retroCardId(s.id), at: T0 - 510_000, folder: 'retro-Mission-de-B', start: 'retro', of: s.id, mode: 'auto' } } as unknown as Run
  writeBoard(w, b => ({ ...b, runs: [s, r] }))
  await start($)
  await openCoo($, clock)
  const before = w.prompts.length
  await settle(clock, 16)
  expect(archiveMarkOf(stored(w).runs.find(x => x.id === r.id)!)).toBe('retro')
  // Un tour du COO s'ouvre avant le délai et dure au-delà.
  await $.turn.start({ turnId: 'r-busy', text: 'une question de la personne' } as any)
  await settle(clock, 60)
  expect(w.prompts.slice(before).filter(t => t.includes('"toClose"'))).toHaveLength(0)
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: 'r-busy', reason: 'answer' } as any)
  await settle(clock, 10)
  expect(w.prompts.slice(before).filter(t => t.includes('"toClose"'))).toHaveLength(1)
})
