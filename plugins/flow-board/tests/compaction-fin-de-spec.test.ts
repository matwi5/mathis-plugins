// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { compactionInstructions, compactionRoleOf, specCompactionMoment } from '../hooks/compaction.ts'
import { emptyBoard, newRun } from '../hooks/model.ts'
import type { Board, Run } from '../types'
import { PANE, PLUGIN, TOOL, settle, start, stored, world } from './monde-coordination.ts'

// En auto, le cadrage se compacte aussi à la fin de la spec : la phase `to-spec` finie, avant l'envoi de
// `/to-tickets`, le mod envoie `/compact`, une fois par phase de spec, sa marque posée avant l'envoi.
// Invariant des actions de l'auto : « une même action auto (phase, vague, groupe, revue) n'est jamais
// envoyée deux fois » ; cette compaction en est une, avec sa clé `compact:to-spec#<rang>`.

const T0 = 710_000_000
const TO_TICKETS = 'mattpocock-skills:to-tickets'

/** Une mission « De la spec au code » dans sa phase de spec, finie ou non. */
const spec = (isDone: boolean): Run => {
  const run = { ...newRun('to-spec', T0, 'Ici'), status: 'active' as const }
  return isDone ? { ...run, phases: run.phases.map((p, i) => (i === run.cursor ? { ...p, status: 'done' as const, finishedAt: T0 + 2 } : p)) } : run
}

/** La mission ouverte par `/to-spec` dans cette discussion, titrée, l'auto allumé (ou non) et confirmé, Claude prévenu. */
const specHere = async ($: any, on: any, isAuto = true) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-spec', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique' } as any)
  if (isAuto) {
    const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
    await pane.press({ key: 'auto-on' })
    await pane.press({ key: 'auto-confirm' })
    await pane.unmount()
    await settle(clock, 1)
    await turnEnd($, clock, 'consigne')
  }
  return { clock, w }
}

const turnEnd = async ($: any, clock: { advance: (ms: number) => Promise<void> }, turnId: string) => {
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId, reason: 'answer' })
  await settle(clock, 3)
}

test('le moment : la spec finie, la suite de l’auto étant /to-tickets ; une clé par phase de spec ; rien avant, ni une fois /to-tickets marqué', () => {
  expect(specCompactionMoment(spec(true))).toEqual({ key: 'compact:to-spec#1', at: T0 + 2 })
  expect(specCompactionMoment(spec(false))).toBeNull()
  // /to-tickets déjà envoyé (sa marque posée) : la spec est derrière, plus de compaction.
  expect(specCompactionMoment({ ...spec(true), autoSent: [{ key: 'phase:to-tickets#1', at: T0 + 3, startedAt: T0 + 3 }] } as Run)).toBeNull()
  // Une question bloquante ouverte sur la phase : elle retient la compaction comme l'envoi de /to-tickets.
  expect(specCompactionMoment({ ...spec(true), waiting: [{ id: 'Q1', text: 'Laquelle ?', blocks: { kind: 'phase', id: 'to-spec' } }] } as Run)).toBeNull()
})

test('la consigne de compaction de la phase de spec : la spec, DECISIONS.md, les questions ouvertes mot pour mot, la demande, et la spec relue dans son fichier', () => {
  const run = spec(true)
  const board: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const text = compactionInstructions(compactionRoleOf(board, null)!)
  expect(text).toMatch(/path of spec\.md, the path of DECISIONS\.md, every blocking question still open, word for word, and the request of the mission/)
  expect(text).toMatch(/reread the spec in its file before \/to-tickets, never from the summary/)
  // Une autre phase ne la porte pas.
  const other = { ...newRun('implement', T0, 'Là'), status: 'active' as const }
  expect(compactionInstructions(compactionRoleOf({ ...board, runs: [other], activeId: other.id }, null)!)).not.toMatch(/spec\.md/)
})

test('en auto, la spec finie : /compact une fois, sa marque démarrée, puis /to-tickets ; ni un tour de plus ni /reload-plugins ne la refont', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await specHere($, on)
  await $.tool.call({ tool: TOOL, complete: true } as any)
  await settle(clock, 1)
  await turnEnd($, clock, 't1')
  expect(w.runs).toEqual(['compact', TO_TICKETS])
  const mark = (stored(w).runs[0]!.autoSent ?? []).find(m => m.key === 'compact:to-spec#1')
  expect(mark?.startedAt).toEqual(expect.any(Number))
  await turnEnd($, clock, 't2')
  await start($)
  await turnEnd($, clock, 't3')
  expect(w.runs.filter(c => c === 'compact')).toHaveLength(1)
})

test('en auto, la discussion déjà compactée depuis la fin de la spec : pas de /compact, /to-tickets part', { timeoutMs: 30000 }, async ($, on) => {
  mock.session(on)
  on('session.compact', () => ({ messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }))
  const { clock, w } = await specHere($, on)
  await $.tool.call({ tool: TOOL, complete: true } as any)
  await settle(clock, 1)
  // La personne compacte à la main, la spec finie.
  await ($ as any).session.append({ message: { type: 'user', content: [{ type: 'text', text: 'bonjour' }] } })
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'x', toolUses: [] }] } as any)
  await settle(clock, 1)
  await turnEnd($, clock, 't1')
  expect(w.runs).toEqual([TO_TICKETS])
})

test('en manuel, la spec finie : rien n’est envoyé, ni /compact ni /to-tickets', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await specHere($, on, false)
  await $.tool.call({ tool: TOOL, complete: true } as any)
  await settle(clock, 1)
  await turnEnd($, clock, 't1')
  expect(w.runs).toEqual([])
})

test('en auto, une question bloquante ouverte sur la phase de spec : aucune compaction tant qu’elle est ouverte', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await specHere($, on)
  await $.tool.call({ tool: TOOL, waiting: [{ id: 'Q1', phase: 'to-spec', text: 'Laquelle ?' }] } as any)
  await $.tool.call({ tool: TOOL, complete: true } as any)
  await settle(clock, 1)
  await turnEnd($, clock, 't1')
  await turnEnd($, clock, 't2')
  expect(w.runs).toEqual([])
  // Répondue : l'auto reprend de lui-même, la compaction part, puis /to-tickets.
  await $.tool.call({ tool: TOOL, waiting: [{ id: 'Q1', answered: true }] } as any)
  await settle(clock, 8)
  await turnEnd($, clock, 't3')
  await turnEnd($, clock, 't4')
  expect(w.runs).toEqual(['compact', TO_TICKETS])
})

test('en auto, la compaction de fin de spec refusée par l’hôte ne se retente pas : /to-tickets part, une fois', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await specHere($, on)
  w.probe.refuseCommand = c => c === 'compact'
  await $.tool.call({ tool: TOOL, complete: true } as any)
  await settle(clock, 1)
  await turnEnd($, clock, 't1')
  await turnEnd($, clock, 't2')
  expect(w.runs).toEqual([TO_TICKETS])
  // Tentée une fois (sa marque démarrée dès l'envoi), elle ne se retente pas.
  expect((stored(w).runs[0]!.autoSent ?? []).filter(m => m.key === 'compact:to-spec#1')).toEqual([expect.objectContaining({ startedAt: expect.any(Number) })])
})

test('en auto, l’écriture ratée de la marque de compaction : rien ne part, la marque est retirée, pause « écriture de la mission ratée »', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await specHere($, on)
  await $.tool.call({ tool: TOOL, complete: true } as any)
  await settle(clock, 1)
  w.probe.refuseBoard = text => text.includes('compact:to-spec#1')
  await turnEnd($, clock, 't1')
  expect(w.runs).toEqual([])
  w.probe.refuseBoard = undefined
  await $.tool.call({ tool: TOOL, note: 'suite' } as any)
  await settle(clock, 2)
  const run = stored(w).runs[0]!
  expect((run.autoSent ?? []).some(m => m.key === 'compact:to-spec#1')).toBe(false)
  expect(run.auto).toMatchObject({ offWhy: 'écriture du parcours ratée' })
})
