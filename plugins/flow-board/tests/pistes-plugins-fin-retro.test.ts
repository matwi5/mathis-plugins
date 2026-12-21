// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { newRun } from '../hooks/model.ts'
import { emptyWaitlist, opMark } from '../hooks/pistes.ts'
import { emptyPluginPistes, pluginPistesOf, type PluginPistesFile } from '../hooks/pistes-plugins.ts'
import { retroCardId } from '../hooks/retro-coo.ts'
import type { Run } from '../types'
import { openCoo, settle, start, stored, world, writeBoard, type World } from './monde-coordination.ts'
import { storageMode } from './stockage.ts'

// La fin d'une rétro lancée par sa carte attend ses pistes pour mathis-plugins. Invariant : « […] une rétro lancée par
// sa carte n'est pas archivée d'office tant qu'une de ses pistes pour mathis-plugins n'y est pas écrite. »

const T0 = 1_100_000_000
/** Le nom des fichiers du projet de ces tests (racine vide) sur ce poste, comme `coordinationName`. */
const PROJECT = 'sans-projet-811c9dc5'
const isFileMode = storageMode() === 'fichier'
const MANAGER = 'aaaa1111-2222-3333-4444-555566667777'

const studiedRun = (): Run => ({ ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'done', bornIn: MANAGER, finishedAt: T0 - 600_000, updatedAt: T0 - 600_000 }) as Run
const cardRetro = (of: string): Run =>
  ({ ...newRun('retro', T0 - 500_000, 'Rétrospective · Mission de B'), status: 'done', bornIn: MANAGER, finishedAt: T0 - 100_000, updatedAt: T0 - 100_000, launch: { id: 'lretro00001', card: retroCardId(of), at: T0 - 510_000, folder: 'retro-Mission-de-B', start: 'retro', of, mode: 'auto' } }) as unknown as Run
const archived = (w: World): string[] => stored(w).runs.filter(r => r.archivedAt !== undefined).map(r => r.id)
const sideOp = (retro: Run, id: string) => ({ id, op: 'add', piste: `${retro.id}/p1`, by: retro.id, at: T0 - 50_000, plugin: 'flow-board', severity: 'haute', text: 'Relire le siège', files: [], context: 'flow-board 0.92.0' })
const pluginFileOf = (w: World): PluginPistesFile | undefined => {
  const path = Object.keys(w.files).find(p => p.startsWith('/') && p.includes('/flow-board/pistes-plugins/') && !p.includes('/boites/') && !p.includes('.illisible-') && !p.endsWith('.dernier.json'))
  return path ? (JSON.parse(w.files[path]!) as PluginPistesFile) : undefined
}
/** Le COO ouvert sur une mission close et sa rétro lancée par sa carte, une boîte à part posée par `setup`. */
const coo = async ($: any, on: any, setup: (w: World, r: Run) => void) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  const s = studiedRun()
  const r = cardRetro(s.id)
  writeBoard(w, b => ({ ...b, runs: [s, r] }))
  w.files[`flow-board/pistes/${PROJECT}.json`] = JSON.stringify(emptyWaitlist(''))
  w.mem['coo-pistes:'] = emptyWaitlist('')
  setup(w, r)
  await start($)
  await openCoo($, clock)
  await settle(clock, 16)
  return { clock, w, s, r }
}

test('une rétro lancée par sa carte ne s’archive pas tant qu’une de ses pistes pour mathis-plugins n’est pas écrite (fichier illisible : rien) ; écrite, l’archivage se fait', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w, s, r } = await coo($, on, (w, r) => {
    w.files[`flow-board/pistes-plugins/boites/${PROJECT}.${MANAGER}.json`] = JSON.stringify({ v: 1, root: '', session: MANAGER, ops: [sideOp(r, 'oside00001')] })
    w.files[`flow-board/pistes-plugins/${PROJECT}.json`] = '{ illisible'
  })
  if (!isFileMode) {
    // Sans dossier de Claude, rien n'a pu être déposé : la fin de la rétro ne l'attend pas.
    expect(archived(w).sort()).toEqual([s.id, r.id].sort())
    return
  }
  expect(archived(w)).toEqual([])
  // Le fichier relisible : la piste s'écrit, puis la rétro s'archive.
  w.files[`flow-board/pistes-plugins/${PROJECT}.json`] = JSON.stringify(emptyPluginPistes(''))
  await settle(clock, 16)
  expect(pluginFileOf(w)!.applied).toEqual([opMark(MANAGER, 'oside00001')])
  expect(archived(w).sort()).toEqual([s.id, r.id].sort())
})

test('une opération de la rétro dans une boîte à part qui ne prouve pas son auteur attend : rien ne s’archive, rien ne s’écrit ; prouvée, elle s’écrit et la rétro s’archive', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w, s, r } = await coo($, on, (w, r) => {
    w.files[`flow-board/pistes-plugins/boites/${PROJECT}.session-X.json`] = JSON.stringify({ v: 1, root: '', session: 'session-X', ops: [sideOp(r, 'oside00002')] })
  })
  if (!isFileMode) return
  expect(archived(w)).toEqual([])
  expect(pluginFileOf(w)?.pistes ?? []).toEqual([])
  // La rétro née dans cette discussion : l'auteur est prouvé.
  writeBoard(w, b => ({ ...b, runs: b.runs.map(x => (x.id === r.id ? ({ ...x, bornIn: 'session-X' } as Run) : x)) }))
  await settle(clock, 16)
  expect(pluginFileOf(w)!.applied).toEqual([opMark('session-X', 'oside00002')])
  expect(archived(w).sort()).toEqual([s.id, r.id].sort())
})

test('une boîte à part illisible : rien ne s’archive ; relisible, l’archivage se fait', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w, s, r } = await coo($, on, w => {
    w.files[`flow-board/pistes-plugins/boites/${PROJECT}.session-X.json`] = '{ illisible'
  })
  if (!isFileMode) return
  expect(archived(w)).toEqual([])
  w.files[`flow-board/pistes-plugins/boites/${PROJECT}.session-X.json`] = JSON.stringify({ v: 1, root: '', session: 'session-X', ops: [] })
  await settle(clock, 16)
  expect(archived(w).sort()).toEqual([s.id, r.id].sort())
})

test('un fichier qui a perdu une piste écrite (sa marque gardée) : rien ne s’archive ; la piste revenue, l’archivage se fait', { timeoutMs: 40000 }, async ($, on) => {
  const written = (r: Run) => ({ ...emptyPluginPistes(''), pistes: [{ id: `${r.id}/p1`, retro: r.id, by: r.id, at: T0 - 50_000, state: 'pending', history: [], plugin: 'flow-board', severity: 'haute', text: 'Relire le siège', files: [], context: 'flow-board 0.92.0' }], applied: [opMark(MANAGER, 'oside00003')] })
  const { clock, w, s, r } = await coo($, on, (w, r) => {
    // La dernière écriture portait la piste ; le fichier relu ne la porte plus, la marque gardée ; l'opération encore dans sa boîte.
    w.files[`flow-board/pistes-plugins/${PROJECT}.dernier.json`] = JSON.stringify(written(r))
    w.files[`flow-board/pistes-plugins/${PROJECT}.json`] = JSON.stringify({ ...written(r), pistes: [] })
    w.files[`flow-board/pistes-plugins/boites/${PROJECT}.${MANAGER}.json`] = JSON.stringify({ v: 1, root: '', session: MANAGER, ops: [sideOp(r, 'oside00003')] })
  })
  if (!isFileMode) return
  expect(archived(w)).toEqual([])
  w.files[`flow-board/pistes-plugins/${PROJECT}.json`] = JSON.stringify(written(r))
  await settle(clock, 16)
  expect(archived(w).sort()).toEqual([s.id, r.id].sort())
})

test('un fichier illisible sans aucune opération de la rétro dans les boîtes : rien ne s’archive ; relisible, l’archivage se fait', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w, s, r } = await coo($, on, w => {
    w.files[`flow-board/pistes-plugins/${PROJECT}.json`] = '{ illisible'
  })
  if (!isFileMode) return
  expect(archived(w)).toEqual([])
  w.files[`flow-board/pistes-plugins/${PROJECT}.json`] = JSON.stringify(emptyPluginPistes(''))
  await settle(clock, 16)
  expect(archived(w).sort()).toEqual([s.id, r.id].sort())
})

test('une opération d’une rétro supprimée : sa piste s’écrit dans le fichier, marquée « rétro supprimée », et l’opération n’est marquée qu’avec elle, une fois', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w } = await coo($, on, w => {
    // Une rétro effacée du fichier des missions : sa trace d'effacement seule reste.
    writeBoard(w, b => ({ ...b, deleted: [{ id: 'rgone00001', at: T0 - 60_000 }] }))
    w.files[`flow-board/pistes-plugins/boites/${PROJECT}.${MANAGER}.json`] = JSON.stringify({ v: 1, root: '', session: MANAGER, ops: [{ id: 'ogone00001', op: 'add', piste: 'rgone00001/p1', by: 'rgone00001', at: T0 - 50_000, plugin: 'flow-board', severity: 'basse', text: 'Relire le siège', files: [], context: 'flow-board 0.92.0' }] })
  })
  if (!isFileMode) return
  const file = pluginFileOf(w)!
  expect(pluginPistesOf(file)).toEqual([expect.objectContaining({ id: 'rgone00001/p1', retro: 'rgone00001', retroGone: true, state: 'pending' })])
  expect(file.applied).toEqual([opMark(MANAGER, 'ogone00001')])
  // Rejouée aux relevés suivants : rien ne change.
  const text = JSON.stringify(file)
  await settle(clock, 16)
  expect(JSON.stringify(pluginFileOf(w))).toBe(text)
})
