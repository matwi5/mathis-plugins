import { expect, test } from 'claude-code/testing'

import { SKILLS } from '../hooks/catalog.ts'
import { type CompactionRole, compactionInstructions } from '../hooks/compaction.ts'
import { coachingNote } from '../hooks/decoupage.ts'
import { newRun } from '../hooks/model.ts'

// Les règles qui ne servent qu'à une mission vivent dans `reference/regles-mission.md`, lu à la demande : la consigne
// de chaque skill d'une mission et les consignes de compaction de chaque rôle en donnent le chemin.

const FILE = 'reference/regles-mission.md'

test('la consigne de chaque skill d’une mission fait relire les règles d’une mission, en une ligne', () => {
  for (const id of Object.keys(SKILLS)) {
    const lines = coachingNote(id, newRun(id, 1_000, 'Course'), { isGitHub: false } as any, true).split('\n').filter(l => l.includes(FILE))
    expect(`${id} : ${lines.length}`).toBe(`${id} : 1`)
    expect(lines[0]).toMatch(/when you take the mission and again after a compaction/)
    expect(lines[0]).toContain('plugins/flow-board/reference/regles-mission.md of the working folder instead: it prevails')
  }
})

test('les consignes de compaction de chaque rôle gardent le chemin des règles d’une mission et le font relire', () => {
  const roles: CompactionRole[] = [
    { kind: 'orchestrator', run: { id: 'r1', title: 'Course', phase: 'Implémentation' }, groups: [] },
    { kind: 'group', run: 'r1', group: 'A' },
    { kind: 'coo', missions: [] },
  ]
  for (const role of roles) {
    const lines = compactionInstructions(role).split('\n').filter(l => l.includes(FILE))
    expect(`${role.kind} : ${lines.length}`).toBe(`${role.kind} : 1`)
    expect(lines[0]).toMatch(/keep the path/)
    expect(lines[0]).toContain('plugins/flow-board/reference/regles-mission.md of the working folder instead: it prevails')
    expect(lines[0]).toMatch(/reread it after the compaction/)
  }
})
