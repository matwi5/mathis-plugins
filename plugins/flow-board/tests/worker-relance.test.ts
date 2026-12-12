// Un worker de groupe qui finit son tour avec des tickets ouverts, sans travail de fond ni question ouverte, est relancé
// par son mod, une fois par état (ses tickets en cours et le dernier signal de son relais) ; l'alerte de silence du
// manager se tait pendant une question ouverte sur le groupe ou un de ses tickets, et le lancement d'un spécialiste par
// le fil principal du worker compte comme un signal.

// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { workerNudgeOf, workerNudgeText } from '../hooks/compaction.ts'
import { applyReport, emptyBoard, newRun } from '../hooks/model.ts'
import { applyRelay } from '../hooks/relay.ts'
import { groupQuestions, silentWorkers } from '../hooks/silence.ts'
import type { Board, Run } from '../types'
import { TOOL, settle, start, world, writeBoard } from './monde-coordination.ts'

const T0 = 930_000_000
const MIN = 60_000

const BASE = { isTurnOpen: false, isBusy: false, isAnswerAsking: false, doing: [] as string[], next: 'a2' as string | undefined, hasReport: false, hasQuestion: false, lastSignalAt: T0 as number | undefined, lastKey: null as string | null }

test('la relance : le ticket suivant, ou ceux en cours ; rien pendant un tour, une tâche de fond, une question, un compte rendu, ni sans ticket ouvert', () => {
  expect(workerNudgeOf(BASE)).toEqual({ tickets: ['a2'], isDoing: false, key: `a2@${T0}` })
  expect(workerNudgeOf({ ...BASE, doing: ['a3', 'a1'] })).toEqual({ tickets: ['a1', 'a3'], isDoing: true, key: `a1+a3@${T0}` })
  for (const blocked of [{ isTurnOpen: true }, { isBusy: true }, { isAnswerAsking: true }, { doing: null }, { hasReport: true }, { hasQuestion: true }, { next: undefined }]) {
    expect(workerNudgeOf({ ...BASE, ...blocked })).toBeNull()
  }
})

test('une seule relance par état : la même clé ne relance plus ; un nouveau signal ou un autre ticket, si', () => {
  const first = workerNudgeOf(BASE)!
  expect(workerNudgeOf({ ...BASE, lastKey: first.key })).toBeNull()
  expect(workerNudgeOf({ ...BASE, lastKey: first.key, lastSignalAt: T0 + 1 })).not.toBeNull()
  expect(workerNudgeOf({ ...BASE, lastKey: first.key, next: 'a3' })).not.toBeNull()
  // Une date absente ou hors forme : une clé stable quand même.
  expect(workerNudgeOf({ ...BASE, lastSignalAt: undefined })!.key).toBe('a2@none')
  expect(workerNudgeOf({ ...BASE, lastSignalAt: Number.NaN })!.key).toBe('a2@none')
})

test('le texte fixe : le ticket nommé quand il est seul, la procédure, et quoi faire en attendant une réponse du manager', () => {
  const next = workerNudgeText(['a2'], false)
  expect(next).toContain('your turn ended while ticket a2 of your group is still open, with no background task and no open question on your group')
  expect(next).toContain('Go on with ticket a2, from step 1 of section 2 of your procedure')
  expect(next).toContain("If you are waiting for your manager's answer, end your turn again without calling any tool: you are not nudged twice for the same state.")
  const doing = workerNudgeText(['a1', 'a3'], true)
  expect(doing).toContain('while the tickets you set « in progress » of your group are still open')
  expect(doing).toContain('Go on with the tickets you set « in progress » where you are')
})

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

/** La mission chez le manager : A en vol (session « fille »), avec les questions ouvertes données. */
const flying = (waiting: unknown[] = []): Run => {
  const run = { ...newRun('implement', T0 - 2_000, 'Boutique'), id: 'm1' } as Run
  const base: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const planned = applyReport(base, PLAN, T0 - 1_000).board.runs[0]!
  return { ...planned, waiting: waiting as Run['waiting'], groups: planned.groups!.map(g => (g.id === 'A' ? ({ ...g, sends: 1, linked: { at: T0, session: 'fille' } } as any) : g)) }
}
const question = (blocks: unknown, id = 'q1') => ({ id, blocks, text: 'Quel format ?', at: T0 + 1_000 })

test('une question ouverte sur le groupe ou sur un de ses tickets tait l’alerte ; une question de phase ou d’un autre groupe, non', () => {
  const relay = applyRelay(undefined, 'm1', 'fille', { kind: 'start', group: 'A' }, T0 + 1_000)!
  const late = T0 + 2 * 60 * MIN
  expect(silentWorkers(flying([question({ kind: 'group', id: 'A' })]), relay, late)).toEqual([])
  expect(silentWorkers(flying([question({ kind: 'ticket', id: 'a1' })]), relay, late)).toEqual([])
  expect(groupQuestions(flying([question({ kind: 'ticket', id: 'a1' })]), 'A')).toBe(1)
  // Une question de la phase, ou d'un autre groupe : le silence de A se mesure.
  expect(silentWorkers(flying([question({ kind: 'phase', id: 'implement' })]), relay, late)).toEqual([{ group: 'A', lastAt: T0 + 1_000 }])
  expect(silentWorkers(flying([question({ kind: 'group', id: 'C' })]), relay, late)).toEqual([{ group: 'A', lastAt: T0 + 1_000 }])
  // Une question que le mod pose lui-même sur le groupe (envoi resté sans suite, relance) : le worker ne l'attend pas.
  expect(silentWorkers(flying([question({ kind: 'group', id: 'A' }, 'sans-suite:groups:A#1+C#1')]), relay, late)).toEqual([{ group: 'A', lastAt: T0 + 1_000 }])
  expect(groupQuestions(flying([question({ kind: 'group', id: 'A' }, 'relance:A')]), 'A')).toBe(0)
  // La question répondue (plus ouverte) : le silence se mesure de nouveau, depuis le dernier signal.
  expect(silentWorkers(flying([]), relay, late)).toEqual([{ group: 'A', lastAt: T0 + 1_000 }])
})

test('un spécialiste lancé par le worker : la date de son entrée avance, son dernier signal reste ; pas d’alerte avant 30 minutes après le lancement', () => {
  const relay = applyRelay(undefined, 'm1', 'fille', { kind: 'start', group: 'A' }, T0 + 1_000)!
  const before = relay.sessions.fille!
  const launched = applyRelay(relay, 'm1', 'fille', { kind: 'agent' }, T0 + 20 * MIN)!
  expect(launched.sessions.fille!.at).toBe(T0 + 20 * MIN)
  expect(launched.sessions.fille!.last).toEqual(before.last)
  expect({ ...launched.sessions.fille!, at: before.at }).toEqual(before)
  expect(silentWorkers(flying(), launched, T0 + 49 * MIN)).toEqual([])
  expect(silentWorkers(flying(), launched, T0 + 50 * MIN)).toEqual([{ group: 'A', lastAt: T0 + 20 * MIN }])
  // Sans entrée, ou pour une session finie : rien.
  expect(applyRelay(undefined, 'm1', 'fille', { kind: 'agent' }, T0)).toBeNull()
  const ended = applyRelay(relay, 'm1', 'fille', { kind: 'end' }, T0 + 2_000)!
  expect(applyRelay(ended, 'm1', 'fille', { kind: 'agent' }, T0 + 3_000)).toBeNull()
})

// ─── Dans le monde d'un worker ────────────────────────────────────────────

/**
 * Un worker du groupe A (t1, t2) de la mission « Boutique », écrite dans le fichier des missions, avec ses questions
 * ouvertes ; `hold` retient la réponse du moteur à un appel Agent (un spécialiste au premier plan, rendu plus tard).
 */
const worker = async ($: any, on: any, waiting: unknown[] = [], hold?: Promise<void>) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  // Le lancement d'un spécialiste, accepté par le moteur (en fond : aussitôt ; retenu : à la fin de `hold`), et le
  // chargement d'un skill.
  on('tool.call', { tool: 'Agent' }, async () => {
    if (hold) await hold
    return { result: { agentId: 'ag1', status: hold ? 'completed' : 'async_launched' } }
  })
  on('tool.call', { tool: 'Skill' }, () => ({ result: 'Launching skill: code-review' }))
  const run = newRun('implement', T0 - 6000, 'Boutique')
  const base: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const report = { tickets: [{ id: 't1', name: 'Un', files: ['a.ts'] }, { id: 't2', name: 'Deux', files: ['b.ts'] }, { id: 't3', name: 'Trois', files: ['c.ts'] }], groups: [{ id: 'A', name: 'A', tickets: ['t1', 't2'] }, { id: 'B', name: 'B', tickets: ['t3'] }] }
  const mission = { ...(applyReport(base, report, T0 - 5000).board.runs[0] as Run), status: 'active' as const, owner: 'session-B', waiting: waiting as Run['waiting'] }
  writeBoard(w, b => ({ ...b, runs: [mission] }))
  await start($)
  await $.tool.call({ tool: TOOL, delegate: mission.id, group: 'A', main: '[abc123]' } as any)
  return { clock, w, runId: mission.id }
}
const say = async ($: any, input: Record<string, unknown>) => $.tool.call({ tool: TOOL, ...input } as any)
const endTurn = async ($: any, clock: { advance: (ms: number) => Promise<void> }, id: string, answer = 'Fait.') => {
  await $.turn.start({ turnId: id, text: id } as any)
  await $.turn.complete({ answer, durationMs: 10, isAborted: false, turnId: id, reason: 'answer' })
  await settle(clock, 2)
}
const nudges = (w: { prompts: string[] }) => w.prompts.filter(p => p.startsWith('flow-board: your turn ended while'))

/** L'entrée de relais du worker, la plus récente de ses deux copies. */
const entryOf = (w: ReturnType<typeof world>, runId: string): any => {
  const file = Object.entries(w.files).find(([path]) => path.endsWith('.entry.json') && path.includes(runId))?.[1]
  const fromFile = file !== undefined ? JSON.parse(file).entry : undefined
  const fromStore = (w.mem[`relay:${runId}:session-A`] as any)?.entry
  return [fromFile, fromStore].filter(Boolean).sort((x, y) => y.at - x.at)[0]
}

test('fin de tour avec un ticket en cours, rien de fond ni de question : une relance, au texte fixe ; deux fins de tour sans signal : une seule', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await worker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await endTurn($, clock, 'arret')
  expect(nudges(w)).toEqual([workerNudgeText(['t1'], true)])
  await endTurn($, clock, 'encore')
  expect(nudges(w)).toHaveLength(1)
  // Un nouveau signal (le ticket fait, le suivant attend) : une nouvelle relance, sur le ticket suivant.
  await say($, { set: [{ id: 't1', status: 'done' }] })
  await endTurn($, clock, 'apres')
  expect(nudges(w)).toEqual([workerNudgeText(['t1'], true), workerNudgeText(['t2'], false)])
})

test('une question ouverte sur un ticket du groupe : aucune relance', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await worker($, on, [{ id: 'q1', blocks: { kind: 'ticket', id: 't1' }, text: 'Quel format ?', at: T0 - 1000 }])
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await endTurn($, clock, 'question')
  expect(nudges(w)).toEqual([])
})

test('une dernière réponse qui pose une question : pas de relance', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await worker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await endTurn($, clock, 'demande', 'Je garde le format JSON ou CSV ?')
  expect(nudges(w)).toEqual([])
})

test('le dernier ticket du groupe fait : rien', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await worker($, on)
  await say($, { set: [{ id: 't1', status: 'done' }, { id: 't2', status: 'done' }] })
  await endTurn($, clock, 'fini')
  expect(nudges(w)).toEqual([])
})

test('un spécialiste lancé par le fil principal du worker : la date de son entrée de relais avance, sans changer son dernier signal', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, runId } = await worker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await settle(clock, 2)
  const before = entryOf(w, runId)
  await clock.advance(20 * MIN)
  await $.tool.call({ tool: 'Agent', tool_use_id: 'tu1', description: 'Spec · t1', prompt: 'relis', run_in_background: true } as any)
  await settle(clock, 2)
  const after = entryOf(w, runId)
  expect(after.at).toBeGreaterThanOrEqual(before.at + 20 * MIN)
  expect(after.last).toEqual(before.last)
})

test('un spécialiste lancé au premier plan compte dès son lancement, pas à son retour', { timeoutMs: 30000 }, async ($, on) => {
  let release = () => {}
  const held = new Promise<void>(r => (release = r))
  const { clock, w, runId } = await worker($, on, [], held)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await settle(clock, 2)
  const before = entryOf(w, runId)
  await clock.advance(20 * MIN)
  const call = $.tool.call({ tool: 'Agent', tool_use_id: 'tu2', description: 'Spec · t1', prompt: 'relis', run_in_background: false } as any)
  await settle(clock, 2)
  // Le spécialiste tourne encore : la date de l'entrée a déjà avancé.
  expect(entryOf(w, runId).at).toBeGreaterThanOrEqual(before.at + 20 * MIN)
  release()
  await call
})

test('un skill lancé par le fil principal du worker (une revue /code-review) compte comme un signal', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, runId } = await worker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await settle(clock, 2)
  const before = entryOf(w, runId)
  await clock.advance(20 * MIN)
  await $.tool.call({ tool: 'Skill', skill: 'code-review', args: 'high' } as any)
  await settle(clock, 2)
  const after = entryOf(w, runId)
  expect(after.at).toBeGreaterThanOrEqual(before.at + 20 * MIN)
  expect(after.last).toEqual(before.last)
})
