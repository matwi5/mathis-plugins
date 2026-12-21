// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { newRun } from '../hooks/model.ts'
import type { Run } from '../types'
import { TOOL, entries, openCoo, settle, start, world, writeBoard } from './monde-coordination.ts'

// Le contrôle des discussions encore à fermer (`coordinate.toClose`) et leur compte rendu (`coordinate.discussionsClosed`)
// ne viennent que du fil principal de la discussion du COO, jamais d'un spécialiste. Invariant : « Une trace de fermeture
// d'une discussion n'est écrite que sur le compte rendu du fil principal de la discussion qui tient le siège du COO,
// jamais sur celui d'un spécialiste. »

const T0 = 700_000_000
const UUID = '0b6f1c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e'

/** Une mission close, archivée par un clic (marque « clic »), née dans la discussion `bornIn`. */
const archived = (title: string, bornIn: string): Run =>
  ({ ...newRun('implement', T0 - 90_000, title), status: 'done', finishedAt: T0 - 60_000, archivedAt: T0 - 50_000, bornIn, archivedBy: { by: 'clic', at: T0 - 50_000 } }) as Run

const call = async ($: any, input: unknown, agentId?: string): Promise<string> => String(((await $.tool.call({ tool: TOOL, ...(agentId ? { agentId } : {}), coordinate: input } as any)) as any).result)

/** Le COO ici, avec ces missions dans le fichier. */
const cooWith = async ($: any, on: any, runs: Run[]) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  writeBoard(w, b => ({ ...b, runs }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  return { clock, w }
}

const statement = async ($: any): Promise<string> => JSON.stringify(await $.prompt.submit({ text: 'et ?', origin: { kind: 'composer' } } as any))

test('un spécialiste du COO envoie le contrôle des discussions à fermer : refusé, aucun id rendu ; le fil principal reçoit l’id', { timeoutMs: 20000 }, async ($, on) => {
  await cooWith($, on, [archived('Mission A', UUID)])
  const refused = await call($, { toClose: [UUID] }, 'a-specialiste')
  expect(refused).toContain('only by the COO discussion itself, never by a specialist')
  expect(refused).toContain('close nothing')
  expect(refused).not.toContain(UUID)
  expect(await call($, { toClose: [UUID] })).toContain(`Discussions still to close: "${UUID}"`)
})

test('un spécialiste du COO envoie le compte rendu des fermetures : refusé, aucune trace, la discussion reste à fermer', { timeoutMs: 20000 }, async ($, on) => {
  const { w } = await cooWith($, on, [archived('Mission A', UUID)])
  const refused = await call($, { discussionsClosed: [{ session: UUID, state: 'closed' }] }, 'a-specialiste')
  expect(refused).toContain('only by the COO discussion itself, never by a specialist')
  expect(entries(w).filter((e: any) => e.kind === 'discussion')).toEqual([])
  expect(await statement($)).toContain('Discussions to close')
  expect(await call($, { toClose: [UUID] })).toContain(`Discussions still to close: "${UUID}"`)
})

test('un spécialiste du COO envoie une remise : refusée, la discussion reste en tête du relevé du siège suivant', { timeoutMs: 20000 }, async ($, on) => {
  const { clock } = await cooWith($, on, [archived('Mission A', UUID)])
  const refused = await call($, { discussionsClosed: [{ session: UUID, state: 'postponed' }] }, 'a-specialiste')
  expect(refused).toContain('only by the COO discussion itself, never by a specialist')
  // Le relevé d'un tour du mod (pas un message de la personne, qui lèverait toute remise) : la tâche reste en tête.
  const later = await openCoo($, clock)
  expect(later).toMatch(/Tidy-up task « fermetures »/)
  expect(later).not.toContain('Postponed by you')
})

test('mêlé à une autre clé, le refus de forme d’aujourd’hui passe d’abord, pour un spécialiste comme pour le fil principal', { timeoutMs: 20000 }, async ($, on) => {
  await cooWith($, on, [archived('Mission A', UUID)])
  const form = 'Refused, nothing of this call applied: send "toClose" first, alone in its call'
  expect(await call($, { toClose: [UUID], discussionsClosed: [] }, 'a-specialiste')).toContain(form)
  expect(await call($, { toClose: [UUID], decisionsSeen: true })).toContain(form)
})
