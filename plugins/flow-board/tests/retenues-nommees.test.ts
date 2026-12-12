import { expect, test } from 'claude-code/testing'

import { applyReport, emptyBoard, heldWaveText, newRun, type OutsideHold } from '../hooks/model.ts'
import type { Board, Run } from '../types'

// Le manager ne savait pas pourquoi un groupe ne partait pas : la réponse de l'outil flow tait les retenues
// des autres missions, et l'annonce des vagues comptait dans « A, D, E et G peuvent partir ensemble » un
// groupe qu'une question retenait.

/** Une mission à deux groupes d'un ticket chacun, sans fichier commun, et la réponse qui les enregistre. */
const twoGroups = (waiting: unknown[] = []) => {
  const run = newRun('implement', 1_000)
  const board: Board = { ...emptyBoard('c:/p', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  return applyReport(
    board,
    {
      tickets: [
        { id: '01', name: 'Un', status: 'todo' },
        { id: '02', name: 'Deux', status: 'todo' },
        { id: '05', name: 'Cinq', status: 'todo' },
        { id: '03', name: 'Trois', status: 'todo' },
        { id: '04', name: 'Quatre', status: 'todo' },
      ],
      groups: [
        { id: 'A', name: 'Groupe A', tickets: ['01', '02', '05'], files: ['a.ts'] },
        { id: 'B', name: 'Groupe B', tickets: ['03'], files: ['b.ts'] },
        { id: 'C', name: 'Groupe C', tickets: ['04'], files: ['c.ts'] },
      ],
      ...(waiting.length > 0 ? { waiting } : {}),
    },
    2_000,
  )
}

const hold = (over: Partial<OutsideHold> = {}): OutsideHold => ({ held: 'A', run: 'm2', title: 'Autre mission', group: 'B', shared: 'hooks/model.ts', on: 'file', ...over })

test('la réponse de l’outil nomme les retenues de la mission : mission qui retient, groupe retenu, fichier partagé', () => {
  const { board } = twoGroups()
  const out = applyReport(board, { title: 'Mission ici' }, 3_000, { holds: { list: () => [hold(), hold({ held: '*', title: 'Plan · B', group: 'C', shared: 'plan du projet', on: 'plan' })], isPlanUnread: false } })
  expect(out.text).toContain(' · Held by other missions: group A waits for group B of «Autre mission» (file hooks/model.ts); the lot waits for group C of «Plan • B» (project plan).')
})

test('sans retenue, la réponse ne change pas d’un signe ; les retenues se calculent sur le board d’après l’appel', () => {
  const { board } = twoGroups()
  const bare = applyReport(board, { title: 'Mission ici' }, 3_000)
  expect(applyReport(board, { title: 'Mission ici' }, 3_000, { holds: { list: () => [], isPlanUnread: true } }).text).toBe(bare.text)
  expect(bare.text).not.toContain('Held by other missions')
  // Le plan envoyé par l'appel lui-même : ses groupes sont déjà là quand les retenues se calculent.
  const seen: string[][] = []
  applyReport(board, { groups: [{ id: 'A', name: 'Groupe A', tickets: ['01'], files: ['a.ts'] }, { id: 'D', name: 'Groupe D', tickets: ['02', '05', '03', '04'] }] }, 3_000, {
    holds: { list: b => (seen.push((b.runs[0]?.groups ?? []).map(g => g.id)), []), isPlanUnread: false },
  })
  expect(seen).toEqual([['A', 'D']])
})

test('au-delà de cinq retenues, la réponse en nomme cinq puis « and N more » ; un plan illisible se dit', () => {
  const { board } = twoGroups()
  const list = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(g => hold({ group: g, shared: `f${g}.ts` }))
  const out = applyReport(board, { title: 'Mission ici' }, 3_000, { holds: { list: () => list, isPlanUnread: true } })
  expect(out.text).toContain('of «Autre mission» (file fE.ts) and 2 more (the coordination file could not be read: only the file and resource holds are named).')
  expect(out.text).not.toContain('fF.ts')
})

test('l’annonce des vagues retire un groupe retenu par deux questions sur deux tickets et le nomme avec leurs ids', () => {
  const out = twoGroups([
    { id: 'FERM-0', text: 'Fermer ?', ticket: '02' },
    { id: 'CR-AUTO', text: 'Compte rendu ?', ticket: '05' },
  ])
  expect(out.text).toContain('groups: first wave, groups that can start together: B, C; not in it, held by a question: A held by FERM-0, CR-AUTO on 02, 05')
  // Sans question, la même mission annonce ses trois groupes comme avant.
  expect(twoGroups().text).toContain('groups: first wave, groups that can start together: A, B, C')
})

test('la demande de lancement nomme les groupes de la vague qu’une question retient', () => {
  const { board } = twoGroups([{ id: 'Q1', text: 'Choix ?', group: 'A' }])
  const run = board.runs[0] as Run
  expect(heldWaveText(run, ['B', 'C'])).toBe('Retenu par une question, hors de cette demande : A (Q1). ')
  // La mission telle que la demande la reçoit : les groupes lancés déjà liés à leur worker (`linkGroups`).
  const noted: Run = { ...run, groups: (run.groups ?? []).map(g => (g.id === 'B' || g.id === 'C' ? { ...g, linked: { at: 3_000 } } : g)) }
  expect(heldWaveText(noted, ['B', 'C'])).toBe('Retenu par une question, hors de cette demande : A (Q1). ')
  // Sans groupe retenu, ou pour un lancement hors de la vague, rien.
  expect(heldWaveText(twoGroups().board.runs[0] as Run, ['A', 'B', 'C'])).toBe('')
})
