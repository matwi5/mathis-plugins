import { expect, test } from 'claude-code/testing'

import { closureStep } from '../hooks/compaction.ts'
import { applyRelay, isReadOnlyCommand, ticketMarksOf, writtenTicketChanges, type TicketFileRead } from '../hooks/relay.ts'

// Les fonctions pures du statut relayé par l'outil qui l'a écrit (`statut-ecrit.test.ts` rejoue les outils) : la
// comparaison d'avant et d'après l'outil, la garde des dates de l'entrée de relais, et l'attente du commit avant
// l'annonce de compaction.

const REL = 'travail/eco/issues/31-un.md'
const WT = `/wt/${REL}`
const READY = '# 31: Un\n\n**Status:** ready-for-agent\n\n- [ ] critère\n'
const DOING = '# 31: Un\n\n**Status:** en cours\n\n- [ ] critère\n'
const DONE = '# 31: Un\n\n**Status:** fait\n\n- [x] critère\n'


const read = (text: string): TicketFileRead => ({ state: 'read', text })

test('writtenTicketChanges : seulement une ligne de statut changée, jamais une lecture ratée, jamais deux copies en désaccord', () => {
  const before = new Map<string, TicketFileRead>([[REL, read(DOING)]])
  expect(writtenTicketChanges(before, new Map([[REL, read(DOING)]]))).toEqual([])
  expect(writtenTicketChanges(before, new Map([[REL, read(DONE)]]))).toEqual([{ id: '31', status: 'done' }])
  expect(writtenTicketChanges(new Map([[REL, { state: 'unread' }]]), new Map([[REL, read(DONE)]]))).toEqual([])
  expect(writtenTicketChanges(before, new Map([[REL, { state: 'unread' }]]))).toEqual([])
  expect(writtenTicketChanges(new Map([[REL, { state: 'absent' }]]), new Map([[REL, read(DONE)]]))).toEqual([{ id: '31', status: 'done' }])
  // Lu après sans avoir été lu avant (un chemin ajouté) : rien.
  expect(writtenTicketChanges(new Map(), new Map([[REL, read(DONE)]]))).toEqual([])
  // Deux copies du même ticket, deux statuts : rien ; le même statut : une fois.
  const both = new Map<string, TicketFileRead>([[REL, read(DOING)], [WT, read(DOING)]])
  expect(writtenTicketChanges(both, new Map([[REL, read(DONE)], [WT, read(READY)]]))).toEqual([])
  expect(writtenTicketChanges(both, new Map([[REL, read(DONE)], [WT, read(DONE)]]))).toEqual([{ id: '31', status: 'done' }])
})

test('applyRelay : un statut relayé depuis la lecture d’avant l’outil n’est pas remplacé par celui du fichier', () => {
  const doing = applyRelay(undefined, 'r', 's', { kind: 'tickets', changes: [{ id: '31', status: 'doing' }] }, 100)!
  const marks = ticketMarksOf(doing.sessions['s'])
  // Un set « blocked » pendant la commande.
  const blocked = applyRelay(doing, 'r', 's', { kind: 'tickets', changes: [{ id: '31', status: 'blocked', why: 'attend' }] }, 200)!
  expect(applyRelay(blocked, 'r', 's', { kind: 'tickets', changes: [{ id: '31', status: 'done' }], marks }, 300)).toBeNull()
  // Rien entre-temps : le fichier relaie.
  expect(applyRelay(doing, 'r', 's', { kind: 'tickets', changes: [{ id: '31', status: 'done' }], marks }, 300)!.sessions['s']!.tickets['31']!.status).toBe('done')
  // Un ticket encore jamais relayé : sa marque est absente, le fichier relaie ; relayé pendant l'outil, non.
  expect(applyRelay(doing, 'r', 's', { kind: 'tickets', changes: [{ id: '32', status: 'doing' }], marks }, 300)!.sessions['s']!.tickets['32']!.status).toBe('doing')
  const late = applyRelay(doing, 'r', 's', { kind: 'tickets', changes: [{ id: '32', status: 'blocked', why: 'x' }] }, 200)!
  expect(applyRelay(late, 'r', 's', { kind: 'tickets', changes: [{ id: '32', status: 'doing' }], marks }, 300)).toBeNull()
})

test('closureStep : un ticket clos par son fichier attend le commit du fil principal', () => {
  expect(closureStep([], ['31'], false)).toEqual({ announce: [], pending: ['31'] })
  expect(closureStep(['31'], [], true)).toEqual({ announce: ['31'], pending: [] })
  expect(closureStep([], ['31'], true)).toEqual({ announce: ['31'], pending: [] })
  expect(closureStep(['31'], ['31'], false)).toEqual({ announce: [], pending: ['31'] })
})

test('isReadOnlyCommand : lecture seule seulement quand chaque morceau lit et qu’aucune redirection n’écrit', () => {
  for (const c of ['cat a/issues/31-un.md', 'grep -n Status x | head -3', 'sed -n 1,5p x && wc -l x', 'git show HEAD:x', 'git diff -- x', 'python3 scripts/show.py x Status', 'LC_ALL=C grep x y'])
    expect(isReadOnlyCommand(c)).toBe(true)
  for (const c of ["sed -i '' 's/a/b/' x", 'cat x > y', 'cp a b', 'git commit -m x', 'cat x; python3 scripts/patch.py x a b', 'git checkout -- x', 'echo x', 'sed --in-place s/a/b/ x', 'sed -n 1p x -i', 'cat x & python3 w.py', 'cat $(python3 w.py)', 'cat `python3 w.py`', 'diff <(python3 w.py) x', 'diff-tool x', 'file-writer x', "sed -I '' 's/a/b/' x", 'sed --in s/a/b/ x', "sed -n 's/a/b/w y' x", 'git diff --output=y', 'less -o y x', 'rg --pre w x'])
    expect(isReadOnlyCommand(c)).toBe(false)
})
