// Un groupe rendu que le manager renvoie chez son worker (`reopened`). Invariant : la marque « reparti chez son worker »
// d'un groupe n'est écrite que par la discussion qui tient la mission, pour un groupe rendu et pas fermé ; elle ne
// change ni son numéro d'envoi, ni le compte de ses retours, ni ses revues, ni son état de fermeture ; une fusion de
// copies ne la perd ni ne la fait revenir, ses dates ne faisant qu'avancer ; tant qu'elle est là, le groupe n'est ni
// fermé, ni compté comme fini, ni relancé par l'auto, et elle ne rallume jamais l'auto.

import { expect, test } from 'claude-code/testing'

import { applyReport, clampFuture, closingText, emptyBoard, flowCallLabel, groupPlan, isCloseCandidate, isGroupLotStuck, mergeBoards, newRun, returnsOf, startLinkedGroups } from '../hooks/model.ts'
import { cancelLinkedGroup, groupSendSeq, sendGroups } from '../hooks/link.ts'
import { applyRelay, workerStopText, workerStopToNotify } from '../hooks/relay.ts'
import { alreadyAlerted, nextSilenceTrace, silenceNote, silentWorkers } from '../hooks/silence.ts'
import { activeRun, reopenStateOf } from '../hooks/basics.ts'
import type { Board, Relay, Run, TicketGroup } from '../types'

const T0 = 400_000_000
const MIN = 60_000

const LOT = {
  tickets: [
    { id: 'a0', name: 'Worker prép', files: ['src/a.ts'] },
    { id: 'a1', name: 'Worker', files: ['src/a.ts'] },
    { id: 'b0', name: 'App prép', files: ['src/b.ts'] },
    { id: 'b1', name: 'App', files: ['src/b.ts'] },
  ],
  groups: [
    { id: 'A', name: 'Worker', tickets: ['a0', 'a1'], files: ['src/a.ts'] },
    { id: 'B', name: 'App', tickets: ['b0', 'b1'], files: ['src/b.ts'] },
  ],
}

const runOf = (b: Board): Run => activeRun(b)!
const groupOf = (b: Board, id: string): TicketGroup => runOf(b).groups!.find(g => g.id === id)!
const statsOf = (b: Board) => runOf(b).phases.find(p => p.skill === 'implement')!.stats

/** A et B confiés, leurs sessions notées, pas encore rendus. */
const sentBoth = (): Board => {
  const run = { ...newRun('implement', T0, 'Boutique'), id: 'm1', owner: 's' }
  const base: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const planned = applyReport(base, LOT, T0 + 1_000).board
  const sent0 = startLinkedGroups(planned, ['A', 'B'], T0 + 2_000)!.board
  return { ...sent0, runs: sent0.runs.map(r => ({ ...r, groups: r.groups!.map(g => ({ ...g, linked: { ...g.linked!, session: g.id === 'A' ? 'aaaaaaaa' : 'bbbbbbbb' } })) })) }
}

/**
 * A et B confiés (sessions notées), puis rendus, relus, la sécurité tranchée ; B rendu avec b1 encore « en cours », le
 * cas du 23/11 (le worker de B devait encore appliquer des réponses). Le relais porte les revues de la session de B.
 */
const returned =(o: { isB1Done?: boolean } = {}) => {
  const sent = sentBoth()
  const run = runOf(sent)
  let relay = applyRelay(undefined, run.id, 'bbbbbbbb', { kind: 'start', group: 'B' }, T0 + 3_000)!
  relay = applyRelay(relay, run.id, 'bbbbbbbb', { kind: 'counts', review: { standards: 2, spec: 1, fixed: 3 } }, T0 + 4_000)!
  relay = applyRelay(relay, run.id, 'bbbbbbbb', { kind: 'report', text: 'Compte rendu de B.' }, T0 + 5_000)!
  const back = applyReport(
    sent,
    {
      set: [{ id: 'a0', status: 'done' }, { id: 'a1', status: 'done' }, { id: 'b0', status: 'done' }, { id: 'b1', status: o.isB1Done ? 'done' : 'doing' }],
      returned: ['A', 'B'],
      reviewed: o.isB1Done ? ['A', 'B'] : ['A'],
      security: { group: 'A', advised: false, why: 'rien' },
    },
    T0 + 6_000,
    { relay },
  ).board
  const settled = applyReport(back, { security: { group: 'B', advised: false, why: 'rien' } }, T0 + 7_000).board
  return { board: settled, relay }
}

test('reopened marque un groupe rendu : en cours au plan, ni fini ni à fermer, pas de pause ; retours, envoi, revues et fermeture inchangés ; un second envoi ne change rien', () => {
  const { board, relay } = returned()
  // Sans la marque, le cas du 23/11 : rien en vol, rien à envoyer, le lot est dit bloqué (la pause tomberait).
  expect(isGroupLotStuck(runOf(board), false)).toBe(true)
  const before = groupOf(board, 'B')
  const out = applyReport(board, { reopened: ['B'] }, T0 + 10_000, { relay })
  expect(out.text).toContain('reopened: group B marked back in its worker: shown in progress')
  expect(out.text).toContain('When it comes back, send {"returned": ["B"]}')
  const b = groupOf(out.board, 'B')
  expect(b.delegated!.reopenedAt).toBe(T0 + 10_000)
  expect(reopenStateOf(b)).toBe('yes')
  // Ni son numéro d'envoi, ni ses retours, ni ses revues, ni sa fermeture, ni sa session ne changent.
  expect(returnsOf(b)).toBe(returnsOf(before))
  expect(groupSendSeq(b)).toBe(groupSendSeq(before))
  expect(b.reviewedAt).toEqual(before.reviewedAt)
  expect(b.security).toEqual(before.security)
  expect(b.delegated!.closing).toEqual(before.delegated!.closing)
  expect(b.delegated!.session).toBe('bbbbbbbb')
  expect(statsOf(out.board)).toEqual(statsOf(board))
  // Montré comme un groupe confié, pas relancé, pas fini, pas de pause.
  const view = groupPlan(runOf(out.board))!.groups.find(v => v.group.id === 'B')!
  expect(view.isDelegated).toBe(true)
  expect(view.state).not.toBe('done')
  expect(isGroupLotStuck(runOf(out.board), false)).toBe(false)
  // Ses tickets faits, il n'est toujours ni fini ni à fermer tant qu'il n'est pas rendu.
  const done = applyReport(out.board, { set: [{ id: 'b1', status: 'done' }], reviewed: ['B'] }, T0 + 11_000).board
  expect(groupPlan(runOf(done))!.groups.find(v => v.group.id === 'B')!.state).not.toBe('done')
  expect(isCloseCandidate(runOf(done), groupOf(done, 'B'))).toBe(false)
  expect(closingText(runOf(done), null, true)).not.toContain('Close now: group B')
  expect(applyReport(done, { closed: [{ group: 'B', state: 'closed' }] }, T0 + 11_500).text).toContain('closed: refused for B (back in its worker since it was reopened')
  // Un second envoi ne change rien : la date du premier reste.
  const again = applyReport(out.board, { reopened: ['b'] }, T0 + 12_000)
  expect(again.text).toContain('reopened: group B already back in its worker since')
  expect(groupOf(again.board, 'B').delegated!.reopenedAt).toBe(T0 + 10_000)
})

test('reopened refusé, sans rien écrire : d’un worker, pour un groupe en vol, fermé, inconnu ou jamais confié', () => {
  const { board } = returned()
  const groups = () => JSON.stringify(runOf(board).groups)
  const worker: Board = { ...board, delegate: { run: runOf(board).id, at: T0 } }
  expect(applyReport(worker, { reopened: ['B'] }, T0 + 9_000).text).toContain('"reopened": refused in a worker')
  expect(JSON.stringify(applyReport(worker, { reopened: ['B'] }, T0 + 9_000).board.runs[0]!.groups)).toBe(groups())
  // En vol : B confié, pas encore rendu ; rien n'est écrit sur son lien.
  const inFlight = sentBoth()
  const refusedInFlight = applyReport(inFlight, { reopened: ['B'] }, T0 + 9_500)
  expect(refusedInFlight.text).toContain('reopened: refused for B (still in a worker: not returned yet); nothing changed for it')
  expect(JSON.stringify(groupOf(refusedInFlight.board, 'B'))).toBe(JSON.stringify(groupOf(inFlight, 'B')))
  // Fermé.
  const closed = applyReport(board, { closed: [{ group: 'A', state: 'closed' }] }, T0 + 9_000).board
  const refusedClosed = applyReport(closed, { reopened: ['A'] }, T0 + 9_500)
  expect(refusedClosed.text).toContain('reopened: refused for A (closed: its session and worktree are gone); nothing changed for it')
  expect(groupOf(refusedClosed.board, 'A').delegated!.reopenedAt).toBeUndefined()
  // Inconnu.
  expect(applyReport(board, { reopened: ['Z'] }, T0 + 9_000).text).toContain('reopened: refused for Z (no such group in this mission)')
  // Jamais confié : une mission dont B n'est jamais parti.
  const run = { ...newRun('implement', T0, 'Boutique'), owner: 's' }
  const fresh = applyReport({ ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id } as Board, LOT, T0 + 1_000).board
  expect(applyReport(fresh, { reopened: ['B'] }, T0 + 2_000).text).toContain('reopened: refused for B (never returned by a worker)')
  // Une fermeture « stopped » ou « app » l'accepte.
  const stopped = applyReport(board, { closed: [{ group: 'B', state: 'stopped', why: 'x' }] }, T0 + 9_000).board
  expect(applyReport(stopped, { reopened: ['B'] }, T0 + 9_500).text).toContain('reopened: group B marked back')
})

test('returned pour un groupe reparti le rend de nouveau : marque levée, retours et numéro inchangés, relais pas relu, revue et sécurité intactes ; un groupe rendu pas reparti reste « unknown »', () => {
  const { board, relay } = returned()
  const statsBefore = statsOf(board)
  // Les revues de la session de B sont entrées à son premier retour.
  expect(statsBefore).toMatchObject({ standards: 2, spec: 1, fixed: 3 })
  const reopened = applyReport(board, { reopened: ['B'] }, T0 + 10_000, { relay }).board
  const b0 = groupOf(reopened, 'B')
  // Le worker relaie encore des revues : au second retour, le relais n'est pas relu.
  const later = applyRelay(relay, runOf(board).id, 'bbbbbbbb', { kind: 'counts', review: { standards: 5, spec: 5, fixed: 0 } }, T0 + 11_000)!
  const back = applyReport(reopened, { set: [{ id: 'b1', status: 'done' }], returned: ['B'] }, T0 + 12_000, { relay: later })
  expect(back.text).toContain('returned: group B back again from the worker it was reopened in: the reopened mark is lifted; its relay is not read again and no review count changes')
  const b = groupOf(back.board, 'B')
  expect(reopenStateOf(b)).toBe('no')
  expect(b.delegated!.backAgainAt).toBe(T0 + 12_000)
  expect(returnsOf(b)).toBe(returnsOf(b0))
  expect(groupSendSeq(b)).toBe(groupSendSeq(b0))
  expect(b.delegated!.earlier).toEqual(b0.delegated!.earlier)
  expect(b.delegated!.session).toBe('bbbbbbbb')
  expect(b.security).toEqual(b0.security)
  expect(b.reviewedAt).toEqual(b0.reviewedAt)
  expect(statsOf(back.board)).toEqual(statsBefore)
  // Les constats du correctif passent par le `review` du manager : comptés.
  const counted = applyReport(back.board, { review: { standards: 1, spec: 0, fixed: 1, group: 'B' } }, T0 + 13_000).board
  expect(statsOf(counted).standards).toBe(statsBefore.standards + 1)
  // Rendu et pas reparti : comme avant, aucun groupe en worker.
  expect(applyReport(back.board, { returned: ['B'] }, T0 + 14_000).text).toContain('returned: no group in a worker among B')
  expect(applyReport(board, { returned: ['A'] }, T0 + 14_000).text).toContain('returned: no group in a worker among A')
})

test('returned puis reopened dans un même appel : le groupe est reparti, rendu une fois de plus seulement s’il ne l’était pas ; l’appel se nomme', () => {
  const { board } = returned()
  // Rendu, pas reparti : returned ne le trouve pas en worker, reopened le marque.
  const once = applyReport(board, { returned: ['B'], reopened: ['B'] }, T0 + 10_000)
  expect(once.text).toContain('returned: no group in a worker among B')
  expect(reopenStateOf(groupOf(once.board, 'B'))).toBe('yes')
  expect(returnsOf(groupOf(once.board, 'B'))).toBe(returnsOf(groupOf(board, 'B')))
  // Reparti : rendu de nouveau puis renvoyé, il reste reparti, sans retour de plus.
  const twice = applyReport(once.board, { returned: ['B'], reopened: ['B'] }, T0 + 11_000)
  expect(twice.text).toContain('back again from the worker it was reopened in')
  expect(twice.text).toContain('reopened: group B marked back in its worker')
  expect(reopenStateOf(groupOf(twice.board, 'B'))).toBe('yes')
  expect(returnsOf(groupOf(twice.board, 'B'))).toBe(returnsOf(groupOf(board, 'B')))
  expect(flowCallLabel({ returned: ['B'], reopened: ['B'] })).toBe('flow-board · rendu B · reparti B')
})

test('les derniers tickets faits puis le groupe reparti rendu : le lot est fini, plus rien ne le retient', () => {
  const { board } = returned()
  const reopened = applyReport(board, { reopened: ['B'] }, T0 + 10_000).board
  const done = applyReport(reopened, { set: [{ id: 'b1', status: 'done' }], reviewed: ['B'] }, T0 + 11_000).board
  // Reparti : pas fini (pas de compte rendu), pas bloqué.
  expect(isGroupLotStuck(runOf(done), false)).toBe(false)
  expect(groupPlan(runOf(done))!.groups.find(v => v.group.id === 'B')!.state).not.toBe('done')
  const back = applyReport(done, { returned: ['B'] }, T0 + 12_000).board
  expect(groupPlan(runOf(back))!.groups.find(v => v.group.id === 'B')!.state).toBe('done')
  expect(isCloseCandidate(runOf(back), groupOf(back, 'B'))).toBe(true)
})

test('fusion de deux copies, dans les deux ordres : une marque posée n’est pas perdue, une marque levée ne revient pas', () => {
  const { board } = returned()
  const marked = applyReport(board, { reopened: ['B'] }, T0 + 10_000).board
  // Une autre copie, plus récente, qui n'a jamais vu la marque : la marque reste.
  const other = applyReport(board, { note: 'ailleurs' }, T0 + 20_000).board
  for (const [x, y] of [
    [marked, other],
    [other, marked],
  ] as const) {
    const merged = mergeBoards(x, y)
    expect(reopenStateOf(groupOf(merged, 'B'))).toBe('yes')
    expect(groupOf(merged, 'B').delegated!.reopenedAt).toBe(T0 + 10_000)
  }
  // La marque levée dans une copie : une vieille copie qui la porte ne la fait pas revenir.
  const lifted = applyReport(marked, { returned: ['B'] }, T0 + 30_000).board
  for (const [x, y] of [
    [marked, lifted],
    [lifted, marked],
  ] as const) {
    const merged = mergeBoards(x, y)
    expect(reopenStateOf(groupOf(merged, 'B'))).toBe('no')
    expect(groupOf(merged, 'B').delegated!.backAgainAt).toBe(T0 + 30_000)
  }
  // Une date hors forme de l'autre copie n'est jamais reprise : la marque levée reste levée.
  const odd: Board = { ...marked, runs: marked.runs.map(r => ({ ...r, updatedAt: T0 + 40_000, groups: r.groups!.map(g => (g.id === 'B' ? { ...g, delegated: { ...g.delegated!, reopenedAt: 'x' as unknown as number } } : g)) })) }
  const merged = mergeBoards(lifted, odd)
  expect(groupOf(merged, 'B').delegated!.backAgainAt).toBe(T0 + 30_000)
})

/** Le board avec ces valeurs sur le lien rendu de B (une clé à `undefined` : absente). */
const withMarkB = (b: Board, mark: { reopenedAt?: unknown; backAgainAt?: unknown }, updatedAt?: number): Board => ({
  ...b,
  runs: b.runs.map(r => ({
    ...r,
    ...(updatedAt !== undefined ? { updatedAt } : {}),
    groups: r.groups!.map(g => {
      if (g.id !== 'B') return g
      const { reopenedAt: _r, backAgainAt: _b, ...rest } = g.delegated!
      return { ...g, delegated: { ...rest, ...(mark.reopenedAt !== undefined ? { reopenedAt: mark.reopenedAt as number } : {}), ...(mark.backAgainAt !== undefined ? { backAgainAt: mark.backAgainAt as number } : {}) } }
    }),
  })),
})

test('une valeur abîmée : un doute, « reparti » pour la pause, « pas reparti » pour la fermeture, nommé dans chaque réponse ; returned le lève, reopened le repose net', () => {
  const { board } = returned({ isB1Done: true })
  const closable = isCloseCandidate(runOf(board), groupOf(board, 'B'))
  for (const mark of [{ reopenedAt: 'hier' }, { backAgainAt: 'hier' }, { reopenedAt: T0 + 7_500, backAgainAt: {} }]) {
    const doubt = withMarkB(board, mark)
    const g = groupOf(doubt, 'B')
    expect(reopenStateOf(g)).toBe('doubt')
    // La pause : « reparti » (l'auto ne s'éteint pas sur un doute), le lot pas fini.
    expect(groupPlan(runOf(doubt))!.groups.find(v => v.group.id === 'B')!.isDelegated).toBe(true)
    // La fermeture : « pas reparti » (le groupe reste candidat seulement s'il l'était).
    expect(isCloseCandidate(runOf(doubt), g)).toBe(closable)
    // Chaque réponse au manager le nomme, avec les deux gestes qui le lèvent.
    expect(applyReport(doubt, { note: 'rien' }, T0 + 8_500).text).toContain('reopened: group B has an unreadable reopened mark (a value that is not a date)')
    // `returned` lève le doute : la marque tombe, le groupe redevient fini, la réponse ne le nomme plus.
    const back = applyReport(doubt, { returned: ['B'] }, T0 + 9_000)
    expect(back.text).toContain('back again from the worker it was reopened in')
    expect(back.text).not.toContain('unreadable reopened mark')
    expect(reopenStateOf(groupOf(back.board, 'B'))).toBe('no')
    expect(groupPlan(runOf(back.board))!.groups.find(v => v.group.id === 'B')!.state).toBe('done')
    // `reopened` repose une marque nette.
    const again = applyReport(doubt, { reopened: ['B'] }, T0 + 9_000)
    expect(again.text).toContain('reopened: group B marked back in its worker')
    expect(reopenStateOf(groupOf(again.board, 'B'))).toBe('yes')
  }
  // Un groupe fermé n'est jamais reparti, même une marque restée sur son lien.
  const closed = applyReport(board, { closed: [{ group: 'B', state: 'closed' }] }, T0 + 8_000).board
  expect(reopenStateOf(groupOf(withMarkB(closed, { reopenedAt: T0 + 9_000 }), 'B'))).toBe('no')
  expect(reopenStateOf(groupOf(withMarkB(closed, { reopenedAt: 'hier' }), 'B'))).toBe('no')
})

test('une date future : gardée en négatif, lue par sa valeur absolue (pas un doute) ; la marque reste levable et posable tout de suite', () => {
  const { board } = returned({ isB1Done: true })
  const future = clampFuture(withMarkB(board, { reopenedAt: T0 + 60 * MIN }), T0 + 8_000)
  expect(groupOf(future, 'B').delegated!.reopenedAt).toBe(-(T0 + 60 * MIN))
  expect(reopenStateOf(groupOf(future, 'B'))).toBe('yes')
  // `returned` : « rendu de nouveau le » daté après elle, la marque levée sans attendre l'horloge.
  const back = applyReport(future, { returned: ['B'] }, T0 + 9_000).board
  expect(groupOf(back, 'B').delegated!.backAgainAt).toBe(T0 + 60 * MIN + 1)
  expect(groupOf(back, 'B').delegated!.reopenedAt).toBe(-(T0 + 60 * MIN))
  expect(reopenStateOf(groupOf(back, 'B'))).toBe('no')
  expect(reopenStateOf(groupOf(clampFuture(back, T0 + 9_000), 'B'))).toBe('no')
  // L'horloge revenue dans la tolérance : les dates repassent en positif, rien ne change d'état.
  const later = clampFuture(clampFuture(back, T0 + 9_000), T0 + 60 * MIN)
  expect(groupOf(later, 'B').delegated).toMatchObject({ reopenedAt: T0 + 60 * MIN, backAgainAt: T0 + 60 * MIN + 1 })
  expect(reopenStateOf(groupOf(later, 'B'))).toBe('no')
})

test('table de la marque : après returned, jamais reparti ; après reopened, toujours reparti ; même état après clampFuture et après une fusion avec la copie d’avant le geste, dans les deux sens', () => {
  const { board } = returned({ isB1Done: true })
  const NOW = T0 + 10_000
  const AHEAD = T0 + 60 * MIN
  // Absente, passée, future gardée en négatif (avec sa valeur positive sur l'autre copie), abîmée.
  const values = (past: number, ahead: number): unknown[] => [undefined, past, -ahead, 'x']
  for (const reopenedAt of values(T0 + 5_000, AHEAD)) {
    for (const backAgainAt of values(T0 + 4_000, AHEAD + 7)) {
      const before = withMarkB(board, { reopenedAt, backAgainAt })
      for (const [gesture, expected] of [
        [{ returned: ['B'] }, 'no'],
        [{ reopened: ['B'] }, 'yes'],
      ] as const) {
        const label = `${String(reopenedAt)} × ${String(backAgainAt)} · ${Object.keys(gesture)[0]}`
        const after = applyReport(before, gesture, NOW).board
        expect([label, reopenStateOf(groupOf(after, 'B'))]).toEqual([label, expected])
        // `clampFuture` ne change que des signes : maintenant, puis l'horloge passée au-delà de toutes les dates.
        for (const at of [NOW, AHEAD + 10 * MIN]) expect([label, at, reopenStateOf(groupOf(clampFuture(after, at), 'B'))]).toEqual([label, at, expected])
        // La copie d'avant le geste, plus ancienne puis plus récente, lue telle quelle ou relue (signes changés).
        const older = before
        const newer = withMarkB(before, { reopenedAt, backAgainAt }, NOW + 1_000)
        for (const other of [older, newer, clampFuture(older, NOW), clampFuture(newer, NOW)]) {
          for (const merged of [mergeBoards(after, other), mergeBoards(other, after), mergeBoards(clampFuture(after, NOW), other), mergeBoards(other, clampFuture(after, AHEAD + 10 * MIN))]) {
            expect([label, 'fusion', reopenStateOf(groupOf(merged, 'B'))]).toEqual([label, 'fusion', expected])
          }
        }
      }
    }
  }
})

test('reparti : complete de l’Implémentation refusé tant qu’il n’est pas rendu ; un compte rendu déposé après le renvoi est signalé, l’adresse du worker reste', () => {
  const { board, relay } = returned()
  const reopened = applyReport(board, { reopened: ['B'], set: [{ id: 'b1', status: 'done' }], reviewed: ['B'] }, T0 + 10_000, { relay }).board
  // Tous les tickets faits, B reparti : la phase reste ouverte.
  const tried = applyReport(reopened, { complete: true }, T0 + 11_000, { relay })
  expect(tried.text).toContain('not finished: group B is back in its worker (reopened): the phase stays open until it comes back')
  expect(runOf(tried.board).phases.find(p => p.skill === 'implement')!.status).toBe('active')
  // Le compte rendu du premier retour ne compte pas ; un compte rendu posé après le renvoi est signalé au manager.
  expect(applyReport(reopened, { note: 'x' }, T0 + 11_000, { relay }).text).not.toContain('Final report(s) left in the relay')
  const reported = applyRelay(relay, runOf(board).id, 'bbbbbbbb', { kind: 'report', text: 'Correctifs appliqués.' }, T0 + 12_000)!
  const told = applyReport(reopened, { note: 'x' }, T0 + 13_000, { relay: reported }).text
  expect(told).toContain('Final report(s) left in the relay by workers whose group is not returned yet')
  expect(told).toContain('Correctifs appliqués.')
  // L'adresse du worker de B reste dans les réponses tant qu'il est reparti.
  expect(told).toContain('Worker addresses')
  expect(told).toContain('group "B"')
  // Rendu dans le même appel que complete : la phase se clôt.
  const done = applyReport(reopened, { returned: ['B'], complete: true }, T0 + 14_000, { relay: reported })
  expect(done.text).not.toContain('back in its worker (reopened)')
  expect(runOf(done.board).phases.find(p => p.skill === 'implement')!.status).toBe('done')
})

test('reparti, le groupe ne part pas à un nouveau worker ; un nouvel envoi lève la marque, et son annulation ne la ramène pas', () => {
  const { board } = returned()
  const marked = applyReport(board, { reopened: ['B'] }, T0 + 10_000).board
  const todo = applyReport(marked, { set: [{ id: 'b1', status: 'todo' }] }, T0 + 11_000).board
  // Au travail chez son worker : ni « ↗ Worker » ni l'auto ne le confient à un autre.
  expect(startLinkedGroups(todo, ['B'], T0 + 12_000)).toBeNull()
  // L'envoi lui-même, s'il part : la marque tombe avec lui.
  const run = structuredClone(runOf(todo))
  sendGroups(run, ['B'], T0 + 12_000)
  expect(run.groups!.find(g => g.id === 'B')!.delegated!.backAgainAt).toBe(T0 + 12_000)
  const sent: Board = { ...todo, runs: [run] }
  const cancelled = cancelLinkedGroup(sent, 'B', T0 + 13_000)!.board
  expect(reopenStateOf(groupOf(cancelled, 'B'))).toBe('no')
})

test('le silence d’un groupe reparti se mesure depuis son départ ; un compte rendu posé depuis le dit rendu', () => {
  const { board, relay } = returned()
  const reopened = applyReport(board, { reopened: ['B'] }, T0 + 10_000).board
  const run = runOf(reopened)
  // Rendu, pas reparti : aucun silence (son compte rendu est au relais).
  expect(silentWorkers(runOf(board), relay, T0 + 10_000 + 31 * MIN).map(s => s.group)).not.toContain('B')
  // Reparti : 31 minutes sans signal depuis son départ.
  expect(silentWorkers(run, relay, T0 + 10_000 + 29 * MIN).map(s => s.group)).not.toContain('B')
  expect(silentWorkers(run, relay, T0 + 10_000 + 31 * MIN)).toContainEqual({ group: 'B', lastAt: T0 + 10_000 })
  // Sans session notée ni entrée de relais, un groupe reparti se mesure quand même : son worker a déjà rendu une fois.
  const unnoted = { ...run, groups: run.groups!.map(g => (g.id === 'B' ? { ...g, delegated: { ...g.delegated!, session: undefined } } : g)) } as Run
  expect(silentWorkers(unnoted, { ...relay, sessions: {} }, T0 + 10_000 + 31 * MIN)).toContainEqual({ group: 'B', lastAt: T0 + 10_000 })
  // Un signal relayé après le départ repousse le silence.
  const signal: Relay = applyRelay(relay, run.id, 'bbbbbbbb', { kind: 'command', commit: 'abc1234' }, T0 + 20 * MIN)!
  expect(silentWorkers(run, signal, T0 + 10_000 + 31 * MIN).map(s => s.group)).not.toContain('B')
  // Un nouveau compte rendu posé après le départ : plus de silence.
  const reported: Relay = applyRelay(relay, run.id, 'bbbbbbbb', { kind: 'report', text: 'Correctifs appliqués.' }, T0 + 5 * MIN)!
  expect(silentWorkers(run, reported, T0 + 10_000 + 31 * MIN).map(s => s.group)).not.toContain('B')
  // La trace d'une alerte donnée se garde comme pour un groupe en vol : sous le numéro de son envoi rendu.
  const silent = silentWorkers(run, relay, T0 + 10_000 + 31 * MIN)
  const trace = nextSilenceTrace(null, run, relay, 's', silent, T0 + 10_000 + 31 * MIN)
  expect(trace.alerts).toEqual([{ group: 'B', send: 1, lastAt: T0 + 10_000 }])
  expect(alreadyAlerted(trace, run, silent).map(s => s.group)).toEqual(['B'])
  // La note dit le départ, et qu'aucun compte rendu n'est posé depuis.
  const note = silenceNote(silent, false, run)
  expect(note).toContain(`group B (reopened in its worker at ${new Date(T0 + 10_000).toISOString().slice(11, 16)} UTC, last signal`)
  expect(note).toContain('and no final report in the relay (for a reopened group: none since it was reopened)')
  // Gardée à l'alerte suivante tant qu'il est reparti ; rendu de nouveau, il en sort.
  expect(nextSilenceTrace(trace, run, relay, 's', [], T0 + 10_000 + 40 * MIN).alerts.map(a => a.group)).toEqual(['B'])
  const back = runOf(applyReport(reopened, { returned: ['B'] }, T0 + 10_000 + 41 * MIN).board)
  expect(nextSilenceTrace(trace, back, relay, 's', [], T0 + 10_000 + 42 * MIN).alerts).toEqual([])
  expect(silentWorkers(back, relay, T0 + 10_000 + 90 * MIN).map(s => s.group)).not.toContain('B')
})

test('la note d’arrêt d’un groupe reparti : celle d’avant son premier retour ne se notifie pas de nouveau, une note posée depuis oui', () => {
  const { board, relay } = returned()
  const text = workerStopText('authentication_failed', false)!
  const stoppedBefore = applyRelay(relay, runOf(board).id, 'bbbbbbbb', { kind: 'note', text }, T0 + 5_500)!
  // Rendu, pas reparti : rien à notifier.
  expect(workerStopToNotify(runOf(board), groupOf(board, 'B'), stoppedBefore)).toBeNull()
  const reopened = applyReport(board, { reopened: ['B'] }, T0 + 10_000).board
  // Reparti : la note d'avant le renvoi, encore le dernier signal, ne se notifie pas.
  expect(workerStopToNotify(runOf(reopened), groupOf(reopened, 'B'), stoppedBefore)).toBeNull()
  // Une note posée après le renvoi, oui.
  const stoppedAfter = applyRelay(stoppedBefore, runOf(board).id, 'bbbbbbbb', { kind: 'note', text }, T0 + 20_000)!
  expect(workerStopToNotify(runOf(reopened), groupOf(reopened, 'B'), stoppedAfter)).toEqual({ text, at: T0 + 20_000 })
})

test('reopened ne rallume jamais l’auto, ni ne change son état', () => {
  const { board } = returned()
  const off: Board = { ...board, runs: board.runs.map(r => ({ ...r, auto: { onAt: T0, onBy: 's', offAt: T0 + 8_000, offWhy: 'plus rien ne peut avancer sans toi' } })) }
  const out = applyReport(off, { reopened: ['B'] }, T0 + 10_000).board
  expect(runOf(out).auto).toEqual(runOf(off).auto)
})
