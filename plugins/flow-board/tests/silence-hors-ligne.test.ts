// La note de silence du manager a une branche pour un worker que ListAgents montre « Remote Control · offline » :
// Claude ne lance aucune commande `claude`, il demande à la personne de taper `! claude attach <id court>`, l'id court
// donné par la note d'après le lien noté du groupe (8 signes hexadécimaux, sinon aucune commande), puis relit
// ListAgents et n'écrit qu'à la session montrée, sous sa nouvelle référence ; en auto, la demande est une question
// bloquante sur chaque groupe montré hors ligne, sous un id neuf à chaque épisode, retirée une fois la session revenue.

import { expect, test } from 'claude-code/testing'

import { applyReport, emptyBoard, newRun } from '../hooks/model.ts'
import { applyRelay } from '../hooks/relay.ts'
import { silenceNote, silentWorkers } from '../hooks/silence.ts'
import type { Board, Run } from '../types'

const AT = Date.UTC(2026, 10, 22, 11, 29)
const T0 = 930_000_000
const MIN = 60_000

const PLAN = {
  tickets: [
    { id: 'a1', name: 'Synchro', files: ['a.ts'] },
    { id: 'c1', name: 'Statut', files: ['c.ts'] },
  ],
  groups: [
    { id: 'A', name: 'Synchro', tickets: ['a1'] },
    { id: 'C', name: 'Statut', tickets: ['c1'] },
  ],
}

/** La mission : A lancé par `claude --bg` (id court noté), C lancé par l'app (`local_…`). */
const mission = (): { board: Board; run: Run } => {
  const run = { ...newRun('implement', T0 - 9_000, 'Boutique'), id: 'm1' } as Run
  const base: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const planned = applyReport(base, PLAN, T0 - 8_000).board
  const groups = planned.runs[0]!.groups!.map(g => ({ ...g, sends: 1, linked: { at: T0, session: g.id === 'A' ? '852847f0' : 'local_abc' } }))
  const board = { ...planned, runs: [{ ...planned.runs[0]!, status: 'active' as const, groups }] }
  return { board, run: board.runs[0]! }
}
const silent = [
  { group: 'A', lastAt: AT },
  { group: 'C', lastAt: AT },
]

for (const isAuto of [false, true]) {
  test(`la branche « hors ligne » (${isAuto ? 'auto' : 'manuel'}) : l’id court du lien proposé à la personne, aucune commande sans lui, la référence relue après ; jamais lancé par Claude`, () => {
    const note = silenceNote(silent, isAuto, mission().run)
    expect(note).toContain('If ListAgents shows it « Remote Control · offline », never run a claude command yourself')
    expect(note).toContain('for a group listed here, group A: short id 852847f0, ask the user to type `! claude attach <its short id>` in this discussion')
    expect(note).toContain('measured on an idle and a stopped background session: it returns at once and wakes a stopped one, under a new reference; seen once to wake an offline one')
    // C, lancé par l'app, n'a pas d'id court : aucune commande pour lui.
    expect(note).not.toContain('local_abc')
    expect(note).toContain('for any other group, tell the user the worker is offline, with no command to type.')
    expect(note).toContain('run ListAgents again and write by SendMessage only to the session it shows, under the reference it shows now (a woken session gets a new reference)')
    expect(note).toContain('a worker that ListAgents no longer shows at all: tell the user, with no command.')
    // Le reste de la note ne change pas.
    expect(note).toContain('no signal for 30 minutes from the worker of group A (last signal 11:29 UTC), group C (last signal 11:29 UTC)')
    expect(note).toContain(isAuto ? 'Auto mode: do it now, without waiting for the user.' : 'Then tell the user what you found.')
    // En auto, une question bloquante par groupe montré hors ligne, et seulement eux ; en manuel, aucune.
    if (isAuto) {
      expect(note).toContain('for each group ListAgents shows offline, and only for those, send a blocking question on that group')
      expect(note).toContain('{"id": "offline-<group id>-<n>", "group": "<group id>"')
      expect(note).toContain('<n> being 1 the first time and the next number when that id was already answered')
      expect(note).toContain('As soon as the user says it is done, or ListAgents shows the session again, withdraw that question: {"waiting": [{"id": "<its id>", "answered": true}]}')
      expect(note).toContain('first the group and its last signal time, then its short id if given here, with no question mark before them')
    } else expect(note).not.toContain('"waiting"')
  })
}

test('sans mission, ou un id court hors forme sur le lien : aucune commande proposée', () => {
  expect(silenceNote(silent, false)).not.toContain('claude attach')
  const { run } = mission()
  const odd = { ...run, groups: run.groups!.map(g => ({ ...g, linked: { ...g.linked!, session: g.id === 'A' ? '852847F0' : 'x; rm -rf' } })) } as Run
  const note = silenceNote(silent, true, odd)
  expect(note).not.toContain('claude attach')
  expect(note).not.toContain('852847F0')
  expect(note).not.toContain('rm -rf')
  // Un envoi marqué `sessionClash` (deux sessions ont déclaré le groupe) : l'id noté n'est pas sûr, aucune commande.
  const clash = { ...run, groups: run.groups!.map(g => (g.id === 'A' ? { ...g, linked: { ...g.linked!, sessionClash: true } } : g)) } as Run
  expect(silenceNote(silent, false, clash)).not.toContain('852847f0')
})

test('les appels que dicte la branche en auto, rejoués contre le modèle : la question tait le silence du groupe, son retrait le rend, un second épisode prend un id neuf', () => {
  const { board } = mission()
  const relay = applyRelay(undefined, 'm1', '852847f0', { kind: 'start', group: 'A' }, T0 + 1_000)!
  const late = T0 + 40 * MIN
  expect(silentWorkers(board.runs[0]!, relay, late).map(s => s.group)).toContain('A')
  // La question bloquante sur A, sous offline-A-1 : posée, elle tait le silence de A, pas celui de C.
  const asked = applyReport(board, { waiting: [{ id: 'offline-A-1', group: 'A', text: 'Worker A hors ligne : tape ! claude attach 852847f0 (dernier signal 11:29 UTC).' }] } as any, late)
  const askedRun = asked.board.runs[0]!
  expect(askedRun.waiting?.map(q => q.id)).toContain('offline-A-1')
  expect(silentWorkers(askedRun, relay, late).map(s => s.group)).not.toContain('A')
  // Retirée une fois la session revenue : le silence de A se mesure de nouveau.
  const back = applyReport(asked.board, { waiting: [{ id: 'offline-A-1', answered: true }] } as any, late + MIN)
  expect(silentWorkers(back.board.runs[0]!, relay, late + MIN).map(s => s.group)).toContain('A')
  // Un second épisode : l'id déjà répondu est refusé, le suivant est posé.
  const again = applyReport(back.board, { waiting: [{ id: 'offline-A-1', group: 'A', text: 'Worker A de nouveau hors ligne : tape ! claude attach 852847f0 (dernier signal 13:02 UTC).' }] } as any, late + 90 * MIN)
  expect(again.board.runs[0]!.waiting?.some(q => q.id === 'offline-A-1')).toBe(false)
  const next = applyReport(back.board, { waiting: [{ id: 'offline-A-2', group: 'A', text: 'Worker A de nouveau hors ligne : tape ! claude attach 852847f0 (dernier signal 13:02 UTC).' }] } as any, late + 90 * MIN)
  expect(next.board.runs[0]!.waiting?.map(q => q.id)).toContain('offline-A-2')
})
