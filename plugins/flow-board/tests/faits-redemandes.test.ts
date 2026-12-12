import { expect, test } from 'claude-code/testing'

import { compactionInstructions, compactionRoleOf } from '../hooks/compaction.ts'
import { coachingNote } from '../hooks/decoupage.ts'
import { applyReport, emptyBoard, newRun, reportFactsBlock } from '../hooks/model.ts'
import type { Board, Run } from '../types'

// Un manager dont la discussion se compacte pendant le compte rendu redemande le bloc des faits par
// {"step": "facts"} ; la réponse le redonne, recalculé, identique à celui du chargement du skill, et la consigne de
// compaction le dit dans cette phase seulement.

const ME = '11111111-1111-4111-8111-111111111111'

/** Une mission dont la phase en cours est `skill` (les phases d'avant faites), deux groupes rendus. */
const at = (skill: string): Run => {
  const run = { ...newRun('to-spec', 1_000, 'Course'), owner: ME, bornIn: ME }
  const i = run.phases.findIndex(p => p.skill === skill)
  return {
    ...run,
    cursor: i,
    phases: run.phases.map((p, k) => (k < i ? { ...p, status: 'done' as const } : k === i ? { ...p, status: 'active' as const } : p)),
    tickets: [
      { id: '01', name: 'Un', status: 'done' },
      { id: '02', name: 'Deux', status: 'todo' },
    ],
    groups: [
      { id: 'A', name: 'Un', tickets: ['01'], delegated: { at: 2_000, closing: { state: 'closed', at: 3_000 } } },
      { id: 'B', name: 'Deux', tickets: ['02'], delegated: { at: 2_000, closing: { state: 'closed', at: 3_000 } } },
    ],
  }
}

const boardOf = (run: Run): Board => ({ ...emptyBoard('', 'p'), session: ME, deleted: [], runs: [run], activeId: run.id })

const FACTS = { failedAgents: 1, decidedFile: '/x/choix/m.md', relay: { v: 1 as const, run: '', sessions: {} } }

const HEAD = '- What the dashboard knows about this mission'

test('compte rendu : {"step": "facts"} redonne le bloc des faits, identique à celui du chargement du skill', () => {
  const run = at('compte-rendu')
  const facts = { ...FACTS, relay: { ...FACTS.relay, run: run.id } }
  const out = applyReport(boardOf(run), { step: 'facts' }, 5_000, { facts, security: 'on' })
  const after = out.board.runs[0]!
  const block = reportFactsBlock(after, facts.failedAgents, facts.decidedFile, 'on', facts.relay)
  expect(out.text).toContain(block.join('\n'))
  // Le chargement du skill sur la même mission donne les mêmes lignes.
  const note = coachingNote('compte-rendu', after, { isGitHub: false } as any, true, ME, facts.decidedFile, facts.failedAgents, null, false, null, null, [], null, null, 'on', facts.relay)
  const noteLines = note.split('\n')
  const from = noteLines.findIndex(l => l.startsWith(HEAD))
  expect(from).toBeGreaterThan(-1)
  expect(noteLines.slice(from, from + block.length)).toEqual(block)
})

test('redemandés à l’étape de validation : le bloc revient et l’étape ne recule pas', () => {
  const report = at('compte-rendu')
  const validating = applyReport(boardOf(report), { step: 'validate' }, 4_000, {}).board
  const out = applyReport(validating, { step: 'facts' }, 5_000, { facts: FACTS })
  expect(out.text).toContain(HEAD)
  const steps = out.board.runs[0]!.phases.find(p => p.skill === 'compte-rendu')!.steps
  expect(steps.find(s => s.id === 'validate')?.status).toBe('active')
  expect(steps.find(s => s.id === 'facts')?.status).not.toBe('active')
})

test('redemandés pendant un détour ouvert dans le compte rendu : le bloc revient aussi', () => {
  const report = at('compte-rendu')
  const detour = { skill: 'diagnosing-bugs', status: 'active' as const, startedAt: 3_000, steps: [], items: [] }
  const withDetour: Run = { ...report, phases: report.phases.map((p, i) => (i === report.cursor ? { ...p, detours: [...p.detours, detour] } : p)) }
  expect(applyReport(boardOf(withDetour), { step: 'facts' }, 5_000, { facts: FACTS }).text).toContain(HEAD)
})

test('hors du compte rendu, ou une autre étape : la réponse d’aujourd’hui, sans le bloc', () => {
  const impl = at('implement')
  expect(applyReport(boardOf(impl), { step: 'facts' }, 5_000, { facts: FACTS }).text).not.toContain(HEAD)
  const report = at('compte-rendu')
  expect(applyReport(boardOf(report), { step: 'write' }, 5_000, { facts: FACTS }).text).not.toContain(HEAD)
  // Sans ce que la discussion relève avant l'appel, rien n'est inventé.
  expect(applyReport(boardOf(report), { step: 'facts' }, 5_000, {}).text).not.toContain(HEAD)
})

test('consigne de compaction du manager : en compte rendu, redemander les faits ; ailleurs, la phrase d’aujourd’hui', () => {
  const report = compactionInstructions(compactionRoleOf(boardOf(at('compte-rendu')), null)!)
  expect(report).toContain('{"step": "facts"}')
  expect(report).not.toContain('reread the state of the mission with the flow tool (mcp__flow-board__flow) before acting.')
  const impl = compactionInstructions(compactionRoleOf(boardOf(at('implement')), null)!)
  expect(impl).toContain('- After the compaction, reread the state of the mission with the flow tool (mcp__flow-board__flow) before acting.')
  expect(impl).not.toContain('{"step": "facts"}')
})
