// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { TO_CLOSE_MAX } from '../hooks/discussions.ts'
import { unaskedText } from '../hooks/missions-coo.ts'
import { closeDelivered, emptyBoard, newRun } from '../hooks/model.ts'
import type { Board, Run } from '../types'
import { PANE, PLUGIN, openCoo, settle, start, stored, world, writeBoard } from './monde-coordination.ts'
import { pressAny } from './page-coo.ts'

// Le toast d'un archivage dont la demande de fermeture ne part pas tout de suite : au-delà de `TO_CLOSE_MAX`
// discussions, il dit combien le COO en fermera à son prochain tour, et que les autres viennent ensuite.

const T0 = 900_000_000

test('unaskedText : rien pour zéro, les deux textes d’aujourd’hui jusqu’au plafond, le nombre au-delà', () => {
  expect(unaskedText(0)).toBe('')
  expect(unaskedText(1)).toBe(' Le COO fermera sa discussion à son prochain tour.')
  expect(unaskedText(2)).toBe(' Le COO fermera leurs discussions à son prochain tour.')
  expect(unaskedText(TO_CLOSE_MAX)).toBe(' Le COO fermera leurs discussions à son prochain tour.')
  expect(unaskedText(TO_CLOSE_MAX + 1)).toBe(` Le COO fermera ${TO_CLOSE_MAX} de leurs ${TO_CLOSE_MAX + 1} discussions à son prochain tour, les autres ensuite.`)
  expect(unaskedText(45)).toBe(` Le COO fermera ${TO_CLOSE_MAX} de leurs 45 discussions à son prochain tour, les autres ensuite.`)
})

/** Une mission au rapport validé, close comme livrée par le COO, née dans la discussion `bornIn`. */
const delivered = (now: number, title: string, bornIn: string): Run => {
  const run = newRun('implement', now - 90_000, title)
  const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: now - 60_000 }
  const report = { ...run.phases[0]!, skill: 'compte-rendu', status: 'done' as const, startedAt: now - 50_000, finishedAt: now - 40_000, steps: [], items: [] }
  const version = newRun('project:version', run.startedAt, 'v').phases[0]!
  const pending = { ...version, status: 'pending' as const, startedAt: undefined, steps: version.steps.map(s => ({ id: s.id, status: 'pending' as const })) }
  const validated = { ...run, phases: [done, report, pending], cursor: 1, status: 'paused', reportValidatedAt: now - 40_000, updatedAt: now - 1_000, bornIn } as Run
  const board: Board = { ...emptyBoard('', 'projet'), runs: [validated] }
  return closeDelivered(board, validated.id, now - 500, { version: '0.80.0', push: 'main' })!.board.runs[0]!
}

/** Un UUID de transcript, distinct pour chaque `n`. */
const uuid = (n: number): string => `0b6f1c2e-3d4a-4b5c-8d9e-${n.toString(16).padStart(12, '0')}`

test('« ✓ Tout archiver » de 31 missions nées dans 31 discussions, la demande refusée à l’envoi : le toast dit 30 de leurs 31', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const runs = Array.from({ length: TO_CLOSE_MAX + 1 }, (_, i) => delivered(T0 - i, `Mission ${i + 1}`, uuid(i + 1)))
  writeBoard(w, x => ({ ...x, runs }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  w.submit.drop = true
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: 'coo-archive-all' })
  await view.unmount()
  await settle(clock, 2)
  w.submit.drop = false
  expect(stored(w).runs.every(r => r.archivedAt !== undefined)).toBe(true)
  expect(w.toasts.join('\n')).toContain(`Le COO fermera ${TO_CLOSE_MAX} de leurs ${TO_CLOSE_MAX + 1} discussions à son prochain tour, les autres ensuite.`)
})
