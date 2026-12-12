// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { TOOL, settle, start, world, writeBoard } from './monde-coordination.ts'

import { applyReport, askCloseLinkedGroup, emptyBoard, newRun, startLinkedGroups } from '../hooks/model.ts'
import { applyRelay } from '../hooks/relay.ts'
import { activeRun } from '../hooks/basics.ts'
import type { Board, Relay } from '../types'

// Une fermeture qui attend ne redonne plus son bloc « Close now » entier à chaque réponse : une fois donné, et tant
// que rien n'a changé (le bloc lui-même, le dernier signal relayé de la session, un appel qui touche le groupe,
// « ↻ Relancer la fermeture »), une ligne de rappel le remplace. La mémoire des blocs donnés est celle de la
// discussion (`seenClosings` de closing.ts, lue par les `opts` d'`applyReport`, remplie depuis `closingShown`) :
// `respond` la tient ici comme register.tsx.

const LOT = {
  tickets: [
    { id: 'a0', name: 'Code prép', files: ['a'] }, { id: 'a1', name: 'Code', files: ['a'] },
    { id: 'b0', name: 'Doc prép', files: ['b'] }, { id: 'b1', name: 'Doc', files: ['b'] },
  ],
  groups: [
    { id: 'A', name: 'Alpha', tickets: ['a0', 'a1'], files: ['a'] },
    { id: 'B', name: 'Bêta', tickets: ['b0', 'b1'], files: ['b'] },
  ],
}
const REPO = { isRepo: true }

/** A confié, rendu, relu, sécurité jugée inutile : à fermer. B confié, encore au travail. */
const closable = (t = 0, session = 's', root = '/p'): Board => {
  const run = { ...newRun('implement', t + 1_000, 'Lot'), owner: session }
  let b: Board = applyReport({ ...emptyBoard(root, 'p'), session, deleted: [], runs: [run], activeId: run.id }, LOT, t + 2_000).board
  b = startLinkedGroups(b, ['A', 'B'], t + 3_000)!.board
  b = applyReport(b, { set: [{ id: 'a0', status: 'done' }, { id: 'a1', status: 'done' }], returned: ['A'] }, t + 4_000, REPO).board
  b = applyReport(b, { reviewed: ['A'] }, t + 5_000, REPO).board
  return applyReport(b, { security: { group: 'A', advised: false, why: 'doc seule' } }, t + 5_100, REPO).board
}

/** Une réponse de l'outil, la mémoire des blocs donnés tenue comme dans la discussion. */
const respond = (memory: Map<string, string>, board: Board, input: Record<string, unknown>, now: number, opts: Record<string, unknown> = {}) => {
  const out = applyReport(board, input, now, { ...REPO, ...opts, seenClosings: memory })
  for (const [key, mark] of out.closingShown ?? []) memory.set(key, mark)
  return out
}

const WHOLE = 'Close now: group A (Alpha) is closed'
const REMINDER = 'Closing pending: group A (Alpha)'
const count = (text: string, part: string) => text.split(part).length - 1

test('une suite de cinq réponses sans changement ne porte le bloc entier qu’une fois, puis la ligne de rappel', () => {
  const memory = new Map<string, string>()
  const b = closable()
  const texts = [6_000, 6_100, 6_200, 6_300, 6_400].map(at => respond(memory, b, { note: 'point' }, at).text)
  expect(texts.reduce((n, t) => n + count(t, WHOLE), 0)).toBe(1)
  expect(count(texts[0]!, WHOLE)).toBe(1)
  for (const t of texts.slice(1)) {
    expect(count(t, REMINDER)).toBe(1)
    // La ligne de rappel : le groupe, la fermeture en attente, et le geste qui redonne la procédure entière.
    expect(t).toContain('{"closed": [{"group": "A", "state": "stopped", "why": "<why>"}]}, then « ↻ Relancer la fermeture » on the dashboard gives it again.')
    // Jamais les mots d'une fermeture à faire, ni la procédure (plusieurs kilo-octets).
    expect(t).not.toContain('Close now: group')
    expect(t.length).toBeLessThan(texts[0]!.length - 1_000)
  }
})

test('sans mémoire (un redémarrage du mod, une compaction qui l’a vidée), le bloc entier revient', () => {
  const memory = new Map<string, string>()
  const b = closable()
  respond(memory, b, { note: 'point' }, 6_000)
  expect(respond(memory, b, { note: 'point' }, 6_100).text).toContain(REMINDER)
  memory.clear()
  const again = respond(memory, b, { note: 'point' }, 6_200).text
  expect(again).toContain(WHOLE)
  expect(again).not.toContain(REMINDER)
})

test('un signal relayé de la session depuis la dernière réponse redonne le bloc entier, une fois', () => {
  const memory = new Map<string, string>()
  const b = closable()
  const runId = activeRun(b)!.id
  let relay: Relay = applyRelay(undefined, runId, 'fa', { kind: 'start', group: 'A' }, 3_500)!
  relay = applyRelay(relay, runId, 'fa', { kind: 'report', text: 'A fait' }, 3_900)!
  expect(respond(memory, b, { note: 'point' }, 6_000, { relay }).text).toContain(WHOLE)
  expect(respond(memory, b, { note: 'point' }, 6_100, { relay }).text).toContain(REMINDER)
  // Le worker redépose son compte rendu, mis à jour : la fermeture reste à faire, et le bloc revient entier.
  relay = applyRelay(relay, runId, 'fa', { kind: 'report', text: 'A fait, détail ajouté' }, 6_150)!
  const after = respond(memory, b, { note: 'point' }, 6_200, { relay }).text
  expect(after).toContain(WHOLE)
  expect(after).not.toContain(REMINDER)
  expect(respond(memory, b, { note: 'point' }, 6_300, { relay }).text).toContain(REMINDER)
})

test('un appel qui touche le groupe après une fermeture arrêtée (isRetried) redonne le bloc entier', () => {
  const memory = new Map<string, string>()
  let b = closable()
  respond(memory, b, { note: 'point' }, 6_000)
  b = respond(memory, b, { closed: [{ group: 'A', state: 'stopped', why: 'session au travail' }] }, 6_100).board
  // Arrêtée et pas relancée : muette, ni bloc ni rappel.
  const quiet = respond(memory, b, { note: 'point' }, 6_200).text
  expect(quiet).not.toContain(WHOLE)
  expect(quiet).not.toContain(REMINDER)
  // Un appel qui touche le groupe la relance : sa réponse même porte le bloc entier, puis le rappel.
  const first = respond(memory, b, { reviewed: ['A'] }, 6_300)
  b = first.board
  expect(first.text).toContain(WHOLE)
  expect(respond(memory, b, { note: 'point' }, 6_400).text).toContain(REMINDER)
  // Un second appel qui le touche : la date change, le bloc revient entier même au texte inchangé.
  const touched = respond(memory, b, { reviewed: ['A'] }, 6_600)
  b = touched.board
  expect(touched.text).toContain(WHOLE)
  expect(touched.text).not.toContain(REMINDER)
  expect(respond(memory, b, { note: 'point' }, 6_700).text).toContain(REMINDER)
})

test('« ↻ Relancer la fermeture » redonne le bloc entier, même déjà donné', () => {
  const memory = new Map<string, string>()
  let b = closable()
  b = respond(memory, b, { closed: [{ group: 'A', state: 'stopped', why: 'session au travail' }] }, 6_000).board
  b = askCloseLinkedGroup(b, 'A', 6_100)!.board
  expect(respond(memory, b, { note: 'point' }, 6_200).text).toContain(WHOLE)
  expect(respond(memory, b, { note: 'point' }, 6_300).text).toContain(REMINDER)
  // Arrêtée de nouveau, puis relancée : le bloc revient entier.
  b = respond(memory, b, { closed: [{ group: 'A', state: 'stopped', why: 'encore au travail' }] }, 6_400).board
  b = askCloseLinkedGroup(b, 'A', 6_500)!.board
  const asked = respond(memory, b, { note: 'point' }, 6_600).text
  expect(asked).toContain(WHOLE)
  expect(asked).not.toContain(REMINDER)
})

test('la mémoire d’un groupe ne réduit jamais le bloc d’un autre groupe ni d’une autre mission', () => {
  const memory = new Map<string, string>()
  const b = closable()
  respond(memory, b, { note: 'point' }, 6_000)
  // Une autre mission (un autre id), au même état : son bloc est entier.
  const other = closable()
  const otherRun = activeRun(other)!
  const renamed: Board = { ...other, runs: other.runs.map(r => (r.id === otherRun.id ? { ...r, id: `${r.id}-autre` } : r)), activeId: `${otherRun.id}-autre` }
  expect(respond(memory, renamed, { note: 'point' }, 6_100).text).toContain(WHOLE)
})

// Dans la discussion (register.tsx) : la mémoire `seenClosings` se remplit des réponses rendues et se vide à la compaction.
const T0 = 930_000_000

test('dans la discussion : la deuxième réponse sans changement porte le rappel, et une compaction redonne le bloc entier', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  mock.session(on)
  on('session.compact', () => ({ messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }))
  writeBoard(w, () => closable(T0 - 60_000, 'session-A', ''))
  await start($)
  const call = async () => {
    const out = (await $.tool.call({ tool: TOOL, note: 'point' } as any)) as { result: string }
    await settle(clock, 2)
    return out.result
  }
  expect(await call()).toContain(WHOLE)
  const second = await call()
  expect(second).toContain(REMINDER)
  expect(second).not.toContain('Close now: group')
  // Une compaction : le bloc n'est plus sûr d'être dans la conversation, il revient entier une fois.
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'x', toolUses: [] }] } as any)
  await settle(clock, 1)
  const after = await call()
  expect(after).toContain(WHOLE)
  expect(after).not.toContain(REMINDER)
  expect(await call()).toContain(REMINDER)
})

test('l’appel d’un spécialiste reçoit le bloc entier sans le noter : la réponse suivante du fil principal le porte entier', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  mock.session(on)
  writeBoard(w, () => closable(T0 - 60_000, 'session-A', ''))
  await start($)
  const call = async (agentId?: string) => {
    const out = (await $.tool.call({ tool: TOOL, note: 'point', ...(agentId ? { agentId } : {}) } as any)) as { result: string }
    await settle(clock, 2)
    return out.result
  }
  expect(await call('a-specialiste')).toContain(WHOLE)
  const main = await call()
  expect(main).toContain(WHOLE)
  expect(main).not.toContain(REMINDER)
  expect(await call()).toContain(REMINDER)
})

test('le bloc d’un envoi précédent (« the previous worker ») reste entier à chaque réponse : son geste de relance n’existe pas', () => {
  const memory = new Map<string, string>()
  // A rendu inachevé, puis confié de nouveau : sa session précédente est à fermer pendant que la nouvelle travaille.
  const run = { ...newRun('implement', 1_000, 'Lot'), owner: 's' }
  let b: Board = applyReport({ ...emptyBoard('/p', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }, LOT, 2_000).board
  b = startLinkedGroups(b, ['A'], 3_000)!.board
  b = applyReport(b, { returned: ['A'] }, 4_000, REPO).board
  b = startLinkedGroups(b, ['A'], 5_000)!.board
  const texts = [7_100, 7_200, 7_300].map(at => respond(memory, b, { note: 'point' }, at).text)
  for (const t of texts) {
    expect(t).toContain('Close now: the previous worker of group A (Alpha)')
    expect(t).not.toContain('Closing pending')
  }
})
