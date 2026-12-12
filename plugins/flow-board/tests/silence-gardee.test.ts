// Une alerte de silence déjà donnée par le manager se garde dans le magasin du plugin, sous une clé propre à sa mission
// (`silenceKey`), après son envoi réussi : un redémarrage de la discussion ne la redonne pas, un silence plus récent
// la redonne. Une trace illisible, hors forme, d'une autre mission ou d'une autre discussion rend l'alerte, jamais le
// silence ; aucune autre clé du magasin n'est touchée.

// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { applyReport, emptyBoard, newRun } from '../hooks/model.ts'
import { applyRelay } from '../hooks/relay.ts'
import { alreadyAlerted, keepSilenceTrace, nextSilenceTrace, silenceKey, soundSilenceTrace, type SilenceTrace } from '../hooks/silence.ts'
import type { Board, Relay, Run } from '../types'
import { KEY, start, world, writeBoard } from './monde-coordination.ts'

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

/** La mission chez le manager : A et C en vol, A à son premier envoi, C à son deuxième (sessions notées). */
const flying = (): Run => {
  const run = { ...newRun('implement', T0 - 9_000, 'Boutique'), id: 'm1' } as Run
  const base: Board = { ...emptyBoard('', 'p'), session: 'session-A', deleted: [], runs: [run], activeId: run.id }
  const planned = applyReport(base, PLAN, T0 - 8_000).board.runs[0] as Run
  return {
    ...planned,
    status: 'active',
    owner: 'session-A',
    groups: planned.groups!.map(g => (g.id === 'A' ? { ...g, sends: 1, linked: { at: T0, session: 'abcd1234' } } : { ...g, sends: 2, linked: { at: T0, session: 'ef567890', seq: 2 } })),
  }
}
const relayOf = (run: Run): Relay => {
  const a = applyRelay(undefined, run.id, 'abcd1234', { kind: 'start', group: 'A' }, T0 + 1_000)!
  return applyRelay(a, run.id, 'ef567890', { kind: 'start', group: 'C' }, T0 + 2_000)!
}
const trace = (alerts: SilenceTrace['alerts'], over: Partial<Record<keyof SilenceTrace, unknown>> = {}): Record<string, unknown> => ({ v: 1, run: 'm1', by: 'session-A', at: T0 + 40 * MIN, alerts, ...over })
const NOW = T0 + 60 * MIN

// ─── Fonctions pures ──────────────────────────────────────────────────────

test('la trace relue : en forme, gardée ; hors forme, d’une autre mission, d’une autre discussion ou datée dans le futur, ignorée entière', () => {
  const run = flying()
  const ok = trace([{ group: 'A', send: 1, lastAt: T0 + 1_000 }])
  expect(soundSilenceTrace(ok, run, 'session-A', NOW)).toEqual(ok)
  expect(soundSilenceTrace(trace([]), run, 'session-A', NOW)).toEqual(trace([]))
  const bad: unknown[] = [
    undefined,
    null,
    'x',
    [ok],
    { ...ok, v: 2 },
    { ...ok, run: 'm2' },
    { ...ok, by: 'session-B' },
    { ...ok, by: '' },
    { ...ok, at: NOW + 1 },
    { ...ok, at: 'hier' },
    { ...ok, alerts: 'A' },
    trace([{ group: 'A', send: 1, lastAt: NOW + 1 }]),
    trace([{ group: 'A', send: 0, lastAt: T0 }]),
    trace([{ group: 'A', send: 1.5, lastAt: T0 }]),
    trace([{ group: '', send: 1, lastAt: T0 }]),
    trace([{ group: 'A/../B', send: 1, lastAt: T0 }]),
    trace([{ group: 'A', send: 1, lastAt: T0 }, { group: 'A', send: 1, lastAt: T0 + 1 }]),
    trace([{ group: 'A', send: 1, lastAt: T0 }, { group: 'C', send: 2, lastAt: T0 }, { group: 'D', send: 1, lastAt: T0 }]),
    trace([null as any]),
  ]
  for (const raw of bad) expect(soundSilenceTrace(raw, run, 'session-A', NOW)).toBeNull()
})

test('déjà signalé : le même groupe, le même envoi et le même dernier signal ; un autre signal, un autre envoi ou aucune trace, non', () => {
  const run = flying()
  const t = soundSilenceTrace(trace([{ group: 'A', send: 1, lastAt: T0 + 1_000 }, { group: 'C', send: 1, lastAt: T0 + 2_000 }]), run, 'session-A', NOW)
  const silent = [
    { group: 'A', lastAt: T0 + 1_000 },
    { group: 'C', lastAt: T0 + 2_000 },
  ]
  // C est à son deuxième envoi : l'entrée du premier ne le tait pas.
  expect(alreadyAlerted(t, run, silent)).toEqual([silent[0]])
  expect(alreadyAlerted(t, run, [{ group: 'A', lastAt: T0 + 5_000 }])).toEqual([])
  expect(alreadyAlerted(null, run, silent)).toEqual([])
})

test('la trace écrite : les groupes encore en vol sous le même envoi, plus ceux signalés ; un groupe rendu ou renvoyé en sort ; rien d’une autre discussion', () => {
  const run = flying()
  const relay = relayOf(run)
  const before = soundSilenceTrace(trace([{ group: 'A', send: 1, lastAt: T0 + 1_000 }]), run, 'session-A', NOW)
  // C signalé : A reste (en vol, même envoi), C s'ajoute avec son numéro d'envoi.
  expect(nextSilenceTrace(before, run, relay, 'session-A', [{ group: 'C', lastAt: T0 + 2_000 }], NOW)).toEqual(
    trace(
      [
        { group: 'A', send: 1, lastAt: T0 + 1_000 },
        { group: 'C', send: 2, lastAt: T0 + 2_000 },
      ],
      { at: NOW },
    ),
  )
  // A signalé de nouveau, plus tard : son entrée est remplacée, pas doublée.
  expect(nextSilenceTrace(before, run, relay, 'session-A', [{ group: 'A', lastAt: T0 + 9_000 }], NOW).alerts).toEqual([{ group: 'A', send: 1, lastAt: T0 + 9_000 }])
  // A rendu (son lien devenu `delegated`) : il sort de la trace.
  const returned = { ...run, groups: run.groups!.map(g => (g.id === 'A' ? { ...g, linked: undefined, delegated: g.linked } : g)) } as Run
  expect(nextSilenceTrace(before, returned, relay, 'session-A', [{ group: 'C', lastAt: T0 + 2_000 }], NOW).alerts).toEqual([{ group: 'C', send: 2, lastAt: T0 + 2_000 }])
  // A au compte rendu relayé : il sort aussi.
  const reported = applyRelay(relay, run.id, 'abcd1234', { kind: 'report', text: 'Fini.' }, T0 + 3_000)!
  expect(nextSilenceTrace(before, run, reported, 'session-A', [], NOW).alerts).toEqual([])
  // Le compte rendu déposé par le manager : il sort de même.
  const deposited = { ...run, groups: run.groups!.map(g => (g.id === 'A' ? { ...g, linked: { ...g.linked!, managerReport: { at: T0 + 3_000, length: 120 } } } : g)) } as Run
  expect(nextSilenceTrace(before, deposited, relay, 'session-A', [], NOW).alerts).toEqual([])
  // A renvoyé sous un nouveau numéro : son entrée du premier envoi sort.
  const resent = { ...run, groups: run.groups!.map(g => (g.id === 'A' ? { ...g, sends: 2, linked: { at: T0 + 5_000, session: 'abcd1234', seq: 2 } } : g)) } as Run
  expect(nextSilenceTrace(before, resent, relay, 'session-A', [], NOW).alerts).toEqual([])
  // Une trace d'une autre discussion ne se recopie jamais : seule l'alerte d'ici.
  expect(nextSilenceTrace({ ...before!, by: 'session-B' }, run, relay, 'session-A', [{ group: 'C', lastAt: T0 + 2_000 }], NOW).alerts).toEqual([{ group: 'C', send: 2, lastAt: T0 + 2_000 }])
  // Un groupe absent du plan ne s'ajoute pas.
  expect(nextSilenceTrace(null, run, relay, 'session-A', [{ group: 'Z', lastAt: T0 }], NOW).alerts).toEqual([])
})

/** Un magasin en mémoire, et ce qui y a été écrit ou effacé. */
const fakeStore = (initial: Record<string, unknown> = {}, isUnread = false) => {
  const mem: Record<string, unknown> = { ...initial }
  const writes: string[] = []
  const $ = {
    store: {
      get: async (key: string) => {
        if (isUnread) throw new Error('EIO')
        return mem[key]
      },
      set: async (key: string, value: unknown) => {
        writes.push(`set ${key}`)
        mem[key] = value
      },
      delete: async (key: string) => {
        writes.push(`delete ${key}`)
        delete mem[key]
      },
    },
  }
  return { $, mem, writes }
}

test('l’écriture de la trace : relue d’abord (illisible, rien) ; la mission plus tenue ici, rien ; effacée pendant l’écriture, sa clé retirée ; jamais une autre clé', async () => {
  const run = flying()
  const relay = relayOf(run)
  const signaled = [{ group: 'A', lastAt: T0 + 1_000 }]
  const yes = async () => true
  const no = async () => false
  const key = silenceKey(run.id)
  // La voie ordinaire : une écriture de sa seule clé.
  const ok = fakeStore({ autre: 1 })
  await keepSilenceTrace(ok.$, { run, relay, by: 'session-A', signaled, now: NOW, isHeld: yes, isGone: no })
  expect(ok.writes).toEqual([`set ${key}`])
  expect(ok.mem[key]).toEqual(trace([{ group: 'A', send: 1, lastAt: T0 + 1_000 }], { at: NOW }))
  expect(ok.mem.autre).toBe(1)
  // Illisible : rien n'est écrit.
  const unread = fakeStore({}, true)
  await keepSilenceTrace(unread.$, { run, relay, by: 'session-A', signaled, now: NOW, isHeld: yes, isGone: no })
  expect(unread.writes).toEqual([])
  // La mission plus tenue ici (relue juste avant) : rien.
  const left = fakeStore()
  await keepSilenceTrace(left.$, { run, relay, by: 'session-A', signaled, now: NOW, isHeld: no, isGone: no })
  expect(left.writes).toEqual([])
  // Effacée pendant l'écriture : la clé repart, et seulement elle.
  const erased = fakeStore({ autre: 1 })
  await keepSilenceTrace(erased.$, { run, relay, by: 'session-A', signaled, now: NOW, isHeld: yes, isGone: yes })
  expect(erased.writes).toEqual([`set ${key}`, `delete ${key}`])
  expect(erased.mem).toEqual({ autre: 1 })
})

// ─── Chez le manager ──────────────────────────────────────────────────────

/** Chez le manager : sa mission, A envoyé à T0 (session notée), C jamais envoyé ; le relais posé par entrée de session. */
const silentWorld = (on: any) => {
  const w = world(on)
  const run = newRun('implement', T0 - 9_000, 'Boutique')
  const base: Board = { ...emptyBoard('', 'p'), session: 'session-A', deleted: [], runs: [run], activeId: run.id }
  const planned = applyReport(base, PLAN, T0 - 8_000).board.runs[0] as Run
  const sent: Run = { ...planned, status: 'active', owner: 'session-A', groups: planned.groups!.map(g => (g.id === 'A' ? { ...g, sends: 1, linked: { at: T0, session: 'abcd1234' } } : g)) }
  writeBoard(w, b => ({ ...b, session: 'session-A', runs: [sent], activeId: sent.id }))
  /** L'entrée de relais de la session du worker, à une date donnée (un nouveau signal la redate). */
  const signal = (at: number) => {
    const r = applyRelay(undefined, sent.id, 'abcd1234', { kind: 'start', group: 'A' }, at)!
    w.mem[`relay:${sent.id}:abcd1234`] = { v: 1, run: sent.id, session: 'abcd1234', entry: r.sessions.abcd1234 }
  }
  const notes = () => w.prompts.filter(t => t.startsWith('flow-board: no signal for 30 minutes'))
  return { w, run: sent, signal, notes }
}

test('l’alerte entrée se garde sous la clé de sa mission (discussion, groupe, envoi, dernier signal) ; aucune autre clé ne change', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const { w, run, signal, notes } = silentWorld(on)
  signal(T0 + 1_000)
  await start($)
  await clock.advance(25 * MIN)
  expect(notes()).toEqual([])
  expect(w.mem[silenceKey(run.id)]).toBeUndefined()
  const before = JSON.parse(JSON.stringify(w.mem))
  await clock.advance(6 * MIN)
  expect(notes()).toHaveLength(1)
  const kept = w.mem[silenceKey(run.id)] as SilenceTrace
  expect(kept).toMatchObject({ v: 1, run: run.id, by: 'session-A', alerts: [{ group: 'A', send: 1, lastAt: T0 + 1_000 }] })
  // Aucune autre clé du magasin n'a été écrite ni effacée par l'alerte.
  const after = JSON.parse(JSON.stringify(w.mem))
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
  expect(changed).toEqual([silenceKey(run.id)])
})

test('redémarrage (mémoire vide, magasin gardé) : le même silence ne renvoie rien ; un nouveau signal puis un nouveau silence, une alerte', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const { w, run, signal, notes } = silentWorld(on)
  signal(T0 + 1_000)
  // La trace qu'avait écrite cette discussion avant son redémarrage : sa mémoire n'a jamais vu l'alerte.
  w.mem[silenceKey(run.id)] = { v: 1, run: run.id, by: 'session-A', at: T0 + 30 * MIN, alerts: [{ group: 'A', send: 1, lastAt: T0 + 1_000 }] }
  await start($)
  await clock.advance(40 * MIN)
  expect(notes()).toEqual([])
  signal(T0 + 41 * MIN)
  await clock.advance(35 * MIN)
  expect(notes()).toHaveLength(1)
  expect((w.mem[silenceKey(run.id)] as SilenceTrace).alerts).toEqual([{ group: 'A', send: 1, lastAt: T0 + 41 * MIN }])
})

for (const [label, kept] of [
  ['hors forme (un numéro d’envoi nul)', (id: string) => ({ v: 1, run: id, by: 'session-A', at: T0, alerts: [{ group: 'A', send: 0, lastAt: T0 + 1_000 }] })],
  ['d’une autre discussion', (id: string) => ({ v: 1, run: id, by: 'session-B', at: T0, alerts: [{ group: 'A', send: 1, lastAt: T0 + 1_000 }] })],
  ['d’une autre mission', (_id: string) => ({ v: 1, run: 'autre', by: 'session-A', at: T0, alerts: [{ group: 'A', send: 1, lastAt: T0 + 1_000 }] })],
  ['datée dans le futur', (id: string) => ({ v: 1, run: id, by: 'session-A', at: T0 + 24 * 60 * MIN, alerts: [{ group: 'A', send: 1, lastAt: T0 + 1_000 }] })],
] as const) {
  test(`une trace ${label} : l’alerte part, et la trace d’ici la remplace`, { timeoutMs: 120000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    const { w, run, signal, notes } = silentWorld(on)
    signal(T0 + 1_000)
    w.mem[silenceKey(run.id)] = kept(run.id)
    await start($)
    await clock.advance(31 * MIN)
    expect(notes()).toHaveLength(1)
    expect(w.mem[silenceKey(run.id)]).toMatchObject({ run: run.id, by: 'session-A', alerts: [{ group: 'A', send: 1, lastAt: T0 + 1_000 }] })
    // Réécrite à l'heure de l'alerte : ce n'est plus la trace posée.
    expect((w.mem[silenceKey(run.id)] as SilenceTrace).at).not.toBe((kept(run.id) as { at: number }).at)
  })
}

test('une trace illisible : l’alerte part, et rien n’est écrit (la mémoire fait foi)', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const { w, run, signal, notes } = silentWorld(on)
  signal(T0 + 1_000)
  w.probe.refuseRead = (key: string) => key === silenceKey(run.id)
  await start($)
  await clock.advance(31 * MIN)
  expect(notes()).toHaveLength(1)
  expect(w.mem[silenceKey(run.id)]).toBeUndefined()
  // La mémoire tient : pas de seconde alerte pour ce silence.
  await clock.advance(35 * MIN)
  expect(notes()).toHaveLength(1)
})

test('une note refusée : ni marque en mémoire, ni trace ; la suivante entre et se garde', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const { w, run, signal, notes } = silentWorld(on)
  signal(T0 + 1_000)
  w.submit.drop = true
  await start($)
  await clock.advance(31 * MIN)
  expect(notes()).toEqual([])
  expect(w.mem[silenceKey(run.id)]).toBeUndefined()
  w.submit.drop = false
  await clock.advance(10_000)
  expect(notes()).toHaveLength(1)
  expect(w.mem[silenceKey(run.id)]).toMatchObject({ alerts: [{ group: 'A', send: 1, lastAt: T0 + 1_000 }] })
})

test('une autre discussion que celle qui pose owner (un /clear) : l’alerte part, sans trace écrite', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const { w, run, signal, notes } = silentWorld(on)
  signal(T0 + 1_000)
  await start($)
  // Un /clear : la discussion prend un nouvel id, `board.session` (qui pose `owner`) reste l'ancien.
  w.ids.now = 'session-C'
  await ($ as any).classic.SessionStart({ source: 'clear', session_id: 'session-C', cwd: '' })
  await clock.advance(31 * MIN)
  expect(notes()).toHaveLength(1)
  expect(w.mem[silenceKey(run.id)]).toBeUndefined()
})

test('un tour qui s’ouvre pendant la relecture de la trace : la note ne part pas derrière lui, sans trace ; à la fin du tour, elle part et se garde', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const { w, run, signal, notes } = silentWorld(on)
  signal(T0 + 1_000)
  let opened = false
  w.probe.refuseRead = (key: string) => {
    // La personne tape un message pendant la relecture de la trace, une seule fois.
    if (key === silenceKey(run.id) && !opened) {
      opened = true
      void $.turn.start({ turnId: 'perso', text: 'Où en est A ?' } as any)
    }
    return false
  }
  await start($)
  await clock.advance(31 * MIN)
  expect(opened).toBe(true)
  expect(notes()).toEqual([])
  expect(w.mem[silenceKey(run.id)]).toBeUndefined()
  await $.turn.complete({ answer: 'Je regarde.', durationMs: 10, isAborted: false, turnId: 'perso', reason: 'answer' })
  await clock.advance(10_000)
  expect(notes()).toHaveLength(1)
  expect(w.mem[silenceKey(run.id)]).toMatchObject({ alerts: [{ group: 'A', send: 1, lastAt: T0 + 1_000 }] })
})

test('le fichier des missions illisible à ce passage : l’alerte part, sans trace (le board d’ici peut être périmé)', { timeoutMs: 120000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const { w, run, signal, notes } = silentWorld(on)
  signal(T0 + 1_000)
  await start($)
  await clock.advance(29 * MIN)
  w.disk.unreadable = true
  w.probe.refuseRead = (key: string) => key === KEY
  await clock.advance(2 * MIN)
  expect(notes()).toHaveLength(1)
  expect(w.mem[silenceKey(run.id)]).toBeUndefined()
})
