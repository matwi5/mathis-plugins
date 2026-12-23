// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { holdsHead, type CooDelivery } from '../hooks/coo.ts'
import { archiveRun, closeDelivered, emptyBoard, newRun } from '../hooks/model.ts'
import type { Board, Run } from '../types'
import { COO, PANE, PLUGIN, TOOL, coordFile, entries, openCoo, settle, start, world, writeBoard, type World } from './monde-coordination.ts'

// La tête du relevé du COO et la carte de livraison. Invariant : « La tête du relevé ne donne jamais de tâche de rangement
// pendant une livraison ouverte, un tour envoyé par le mod ou un état de livraison illisible, et un rapport validé qui
// attend ne fait jamais donner une tâche que le calcul des tâches dues n'aurait pas donnée sans lui. »

const T0 = 500_000_000
const UUID = '0b6f1c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e'
const WAITING = '1c7a2d3f-4e5b-4c6d-9e0f-1a2b3c4d5e6f'
const KEY = 'coo-delivery:'

/** Une mission d'une autre discussion, son rapport validé, en pause : elle attend sa livraison. */
const validated = (now: number, title = 'Mission de B', id = 'mission-a-livrer', bornIn = WAITING): Run => {
  const run = newRun('implement', now - 90_000, title)
  const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: now - 60_000 }
  const report = { ...run.phases[0]!, skill: 'compte-rendu', status: 'done' as const, startedAt: now - 50_000, finishedAt: now - 40_000, steps: [], items: [] }
  return { ...run, id, bornIn, phases: [done, report], cursor: 1, status: 'paused', reportValidatedAt: now - 40_000, updatedAt: now - 1_000 } as Run
}

/** Une mission livrée puis archivée par un clic : sa discussion est à fermer, puis son compte rendu à relever. */
const archived = (now: number): Run => {
  const run = validated(now, 'Mission archivée', 'mission-archivee', UUID)
  const board: Board = { ...emptyBoard('', 'projet'), runs: [run] }
  const closed = closeDelivered(board, run.id, now - 800, { push: 'main' })!.board
  return archiveRun(closed, run.id, now - 700, 'Mission archivée', 'clic')!.board.runs[0]!
}

/** Une livraison gardée, pas finie, ses étapes dans l'état donné. */
const kept = (run: Run, steps: Record<string, unknown>[]) => ({
  v: 1,
  id: 'd1',
  missions: [{ id: run.id, title: run.title, validatedAt: run.reportValidatedAt }],
  steps,
  startedAt: T0 - 9_000,
})

const at = async ($: any, clock: any, w: World, runs: Run[]) => {
  writeBoard(w, b => ({ ...b, runs }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
}

const PERSON = { kind: 'composer' }
/** Le relevé joint à un message. */
const statement = async ($: any, origin: unknown = PERSON): Promise<string> =>
  String(((await $.prompt.submit({ text: 'où en est-on ?', origin } as any)) as { context?: readonly string[] }).context?.join('\n') ?? '')
const endTurn = ($: any) => $.turn.complete({ answer: 'x', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as any)
const HEAD = 'TIDY-UP TASK DUE NOW'
/** La tâche en tête et le compte des suivantes, de sa ligne d'annonce à la ligne des numéros courts, commune à tout relevé. */
const headOf = (said: string): string => (said.includes(HEAD) ? said.slice(said.indexOf(HEAD)).split('\nShort numbers: ')[0]! : '')

const tidyLine = async ($: any): Promise<string | null> => {
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  const row = await pane.find({ key: 'coo-tidy-up' })
  await pane.unmount()
  return row ? JSON.stringify(row) : null
}

test('les états de la carte de livraison qui retiennent la tête : nommés un à un, « prête » n’en est pas', () => {
  const card = (state: CooDelivery['state']): CooDelivery => ({ state, missions: ['M'], commits: [], waitFor: [], waitCommits: [], isArmed: false })
  expect((['ready', 'running', 'failed', 'paused', 'unread'] as const).filter(state => holdsHead(card(state)))).toEqual(['running', 'failed', 'paused', 'unread'])
  expect(holdsHead(undefined)).toBe(false)
})

test('un rapport validé qui attend sa livraison ne change pas la tâche en tête du relevé ; la ligne de la livraison y reste', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [archived(T0)])
  const without = await statement($)
  await endTurn($)
  expect(headOf(without)).toContain('Tidy-up task « fermetures »')
  expect(headOf(without)).toContain(UUID)
  expect(without).not.toContain('Delivery ready')
  writeBoard(w, b => ({ ...b, runs: [validated(T0), ...b.runs] }))
  await settle(clock, 6)
  const waiting = await statement($)
  expect(waiting).toContain('Delivery ready for « Mission de B »')
  expect(headOf(waiting)).toBe(headOf(without))
})

test('la tête donnée avec un rapport validé qui attend : pas faite, elle reste au relevé suivant ; faite, la suivante vient', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  expect(headOf(await statement($))).toContain('Tidy-up task « fermetures »')
  await endTurn($)
  expect(await tidyLine($)).toMatch(/Rangement : 2 à faire/)
  expect(headOf(await statement($))).toContain('Tidy-up task « fermetures »')
  // La discussion fermée : la tâche suivante vient au relevé suivant.
  const closing = await $.tool.call({ tool: TOOL, coordinate: { discussionsClosed: [{ session: UUID, state: 'closed' }] } } as any)
  expect(JSON.stringify(closing)).toContain('Recorded: 1 discussion(s)')
  await endTurn($)
  const next = await statement($)
  expect(headOf(next)).toContain('Tidy-up task « relevé »')
  expect(headOf(next)).toContain('« Mission archivée »')
})

test('une mission qui attend sa livraison n’est ni fermée ni relevée par la tête', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  const first = await statement($)
  expect(headOf(first)).toContain(UUID)
  expect(headOf(first)).not.toContain(WAITING)
  expect(headOf(first)).not.toContain('Mission de B')
  await $.tool.call({ tool: TOOL, coordinate: { discussionsClosed: [{ session: UUID, state: 'closed' }] } } as any)
  w.coord.text = coordFile([...entries(w), { id: 'cgleaned1', kind: 'gleaned', run: 'mission-archivee', at: T0 + 100_000_000 }])
  await endTurn($)
  await settle(clock, 6)
  // La mission archivée fermée et relevée : plus rien en tête, la mission à livrer attend toujours.
  const last = await statement($)
  expect(last).toContain('Delivery ready for « Mission de B »')
  expect(last).not.toContain(HEAD)
})

const DONE = { status: 'done', detail: 'fait' }
const TODO = { status: 'todo' }
for (const [name, steps, line] of [
  ['une étape en cours', [{ key: 'version', status: 'running', at: T0 - 5_000 }, { key: 'push', ...TODO }, { key: 'project', ...TODO }, { key: 'rangement', ...TODO }], 'Delivery under way'],
  ['une étape échouée', [{ key: 'version', ...DONE }, { key: 'push', status: 'failed', detail: 'refusé' }, { key: 'project', ...TODO }, { key: 'rangement', ...TODO }], 'Delivery stopped at'],
  ['en pause entre deux étapes', [{ key: 'version', ...DONE }, { key: 'push', ...TODO }, { key: 'project', ...TODO }, { key: 'rangement', ...TODO }], 'Delivery interrupted'],
  ['au rangement, à reprendre', [{ key: 'version', ...DONE }, { key: 'push', ...DONE }, { key: 'project', ...DONE }, { key: 'rangement', status: 'running', at: T0 - 5_000 }], 'Delivery shipped'],
  ['au rangement arrêté', [{ key: 'version', ...DONE }, { key: 'push', ...DONE }, { key: 'project', ...DONE }, { key: 'rangement', status: 'failed', detail: 'arrêté' }], 'Delivery shipped'],
] as [string, Record<string, unknown>[], string][])
  test(`livraison ouverte, ${name} : aucune tâche en tête`, { timeoutMs: 30000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    const w = world(on)
    const run = validated(T0)
    w.mem[KEY] = kept(run, steps)
    await at($, clock, w, [run, archived(T0)])
    const said = await statement($)
    expect(said).toContain(line)
    expect(said).not.toContain(HEAD)
  })

test('état de livraison illisible : aucune tâche en tête', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.mem[KEY] = 'pas une livraison'
  await at($, clock, w, [validated(T0), archived(T0)])
  const said = await statement($)
  expect(said).toContain('Delivery: its state could not be read')
  expect(said).not.toContain(HEAD)
})

test('une livraison ouverte pendant que le relevé se compose : aucune tâche en tête', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const run = validated(T0)
  await at($, clock, w, [run, archived(T0)])
  // Combien de fois un relevé lit la livraison, puis elle s'ouvre juste avant la dernière de ces lectures.
  let reads = 0
  let opensAt = 0
  w.probe.refuseRead = key => {
    if (key === KEY && ++reads === opensAt) w.mem[KEY] = kept(run, [{ key: 'version', status: 'running', at: T0 }, { key: 'push', status: 'todo' }, { key: 'project', status: 'todo' }, { key: 'rangement', status: 'todo' }])
    return false
  }
  expect(await statement($)).toContain(HEAD)
  await endTurn($)
  await settle(clock, 6)
  reads = 0
  await statement($)
  opensAt = reads
  await endTurn($)
  await settle(clock, 6)
  expect(opensAt).toBeGreaterThan(1)
  reads = 0
  const said = await statement($)
  expect(said).toContain('Delivery ready')
  expect(said).not.toContain(HEAD)
})

test('un tour envoyé par le mod, un rapport validé en attente : aucune tâche en tête ; au message suivant de la personne, elle revient', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  const sent = await statement($, { kind: 'plugin', name: PLUGIN })
  expect(sent).toContain('Delivery ready')
  expect(sent).not.toContain(HEAD)
  await endTurn($)
  expect(await statement($)).toContain(HEAD)
})

/** Le clic « ▶ Livrer » sur la carte prête. */
const deliver = async ($: any) => {
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pane.press({ key: 'coo-deliver' })
  await pane.unmount()
}
const BUSY = '◆ Rien ne part : Claude travaille ; reclique à la fin de son tour.'
const GONE = '◆ Livraison : /project:version lancé.'

test('« ▶ Livrer » cliqué entre un message et le début de son tour : refusé, rien d’écrit ; le tour fini, il part', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  // Le relevé de ce message donne une tâche : la livraison ne s'ouvre pas avant la fin du tour qui la fera.
  expect(await statement($)).toContain(HEAD)
  await deliver($)
  expect(w.toasts).toEqual([BUSY])
  expect(w.mem[KEY]).toBeUndefined()
  await $.turn.start({ turnId: 't', text: 'où en est-on ?' } as any)
  await endTurn($)
  await deliver($)
  expect(w.toasts).toEqual([BUSY, GONE])
})

test('un message tapé pendant un long tour, livré au tour suivant : « ▶ Livrer » refusé à la fin du premier, puis accepté quand aucun tour ne vient', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  await $.turn.start({ turnId: 't', text: 'un long tour' } as any)
  expect(await statement($)).toContain(HEAD)
  await settle(clock, 90)
  await endTurn($)
  await deliver($)
  expect(w.toasts).toEqual([BUSY])
  expect(w.mem[KEY]).toBeUndefined()
  // Aucun tour n'est venu (le message est entré dans le tour fini) : le clic n'est pas retenu une minute de plus.
  await settle(clock, 6)
  await deliver($)
  expect(w.toasts).toEqual([BUSY, GONE])
})

test('un message pris par un tour court : « ▶ Livrer » n’est retenu que 5 secondes après sa fin, pas une minute', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  await $.turn.start({ turnId: 't', text: 'un tour court' } as any)
  await $.prompt.submit({ text: 'la fin d’une tâche de fond', origin: { kind: 'task-notification' } } as any)
  await clock.advance(5_000)
  await endTurn($)
  await deliver($)
  expect(w.toasts).toEqual([BUSY])
  await settle(clock, 6)
  await deliver($)
  expect(w.toasts).toEqual([BUSY, GONE])
})

test('le tour d’un message envoyé par le mod passe avant un message en attente : « ▶ Livrer » refusé jusqu’au tour de ce message', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  expect(await statement($)).toContain(HEAD)
  // Une demande du tableau de bord : son envoi ne passe pas par le hook du mod, seul son tour se voit.
  await $.turn.start({ turnId: 't', text: 'une demande du tableau de bord' } as any)
  await endTurn($)
  await deliver($)
  expect(w.toasts).toEqual([BUSY])
  expect(w.mem[KEY]).toBeUndefined()
  await $.turn.start({ turnId: 't', text: 'où en est-on ?' } as any)
  await endTurn($)
  await deliver($)
  expect(w.toasts).toEqual([BUSY, GONE])
})

test('deux messages en attente, chacun son tour : « ▶ Livrer » refusé jusqu’à la fin du second', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  await statement($)
  // Le relevé du second porte une tâche : le premier tour fini, le sien vient encore.
  expect(await statement($)).toContain(HEAD)
  for (const expected of [[BUSY], [BUSY, GONE]]) {
    await $.turn.start({ turnId: 't', text: 'où en est-on ?' } as any)
    await endTurn($)
    await deliver($)
    expect(w.toasts).toEqual(expected)
  }
})

test('un second message que le moteur ne prend pas : le premier, encore en attente, retient toujours « ▶ Livrer »', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  expect(await statement($)).toContain(HEAD)
  await clock.advance(1_000)
  w.submit.drop = true
  await $.prompt.submit({ text: 'refusé', origin: PERSON } as any)
  await deliver($)
  expect(w.toasts).toEqual([BUSY])
})

test('un message qui attend la fin d’une longue compaction : « ▶ Livrer » refusé pendant elle et juste après ; sans message, elle ne le retient pas', { timeoutMs: 60000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  let release = () => {}
  let gate = new Promise<void>(r => (release = r))
  on('session.compact', async () => {
    await gate
    return { messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }
  })
  const compact = (): Promise<unknown> => $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'x', toolUses: [] }] } as any)
  await at($, clock, w, [validated(T0), archived(T0)])
  const first = compact()
  await settle(clock, 5)
  expect(await statement($)).toContain(HEAD)
  await settle(clock, 90)
  await deliver($)
  expect(w.toasts).toEqual([BUSY])
  release()
  await first
  await deliver($)
  expect(w.toasts).toEqual([BUSY, BUSY])
  expect(w.mem[KEY]).toBeUndefined()
  // Son tour passé, une autre compaction, sans message derrière elle : le clic part.
  await $.turn.start({ turnId: 't', text: 'où en est-on ?' } as any)
  await endTurn($)
  await settle(clock, 6)
  gate = new Promise<void>(r => (release = r))
  const second = compact()
  await settle(clock, 1)
  await deliver($)
  release()
  await second
  expect(w.toasts).toEqual([BUSY, BUSY, GONE])
})

test('un message entré pendant les lectures du clic « ▶ Livrer » : rien ne s’ouvre, son relevé garde sa tâche', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  let release = () => {}
  let isHeld = false
  const held = new Promise<void>(r => (release = r))
  w.probe.slowRead = place => {
    if (place !== KEY || isHeld) return undefined
    isHeld = true
    return held
  }
  const click = deliver($)
  for (let i = 0; i < 200 && !isHeld; i++) await clock.advance(1)
  expect(isHeld).toBe(true)
  const during = statement($)
  await clock.advance(200)
  release()
  await click
  expect(w.toasts).toEqual([BUSY])
  expect(w.mem[KEY]).toBeUndefined()
  expect(await during).toContain(HEAD)
})

test('un message que le moteur ne prend pas ne retient pas « ▶ Livrer »', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0)])
  w.submit.drop = true
  await $.prompt.submit({ text: 'refusé', origin: PERSON } as any)
  await deliver($)
  expect(w.toasts).toEqual([GONE])
})

test('un relevé composé pendant que la livraison s’écrit : aucune tâche en tête', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  let release = () => {}
  let isHeld = false
  const held = new Promise<void>(r => (release = r))
  w.probe.slowStore = key => {
    if (key !== KEY || isHeld) return undefined
    isHeld = true
    return held
  }
  const click = deliver($)
  for (let i = 0; i < 200 && !isHeld; i++) await clock.advance(1)
  expect(isHeld).toBe(true)
  const during = statement($)
  await clock.advance(200)
  release()
  await click
  expect(w.toasts).toEqual([GONE])
  const said = await during
  expect(said).toContain('Delivery under way')
  expect(said).not.toContain(HEAD)
})

test('« ▶ Livrer » dont l’écriture rate : la tâche revient en tête au message suivant', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await at($, clock, w, [validated(T0), archived(T0)])
  w.probe.refuseStore = key => key === KEY
  await deliver($)
  expect(w.toasts).toEqual(['◆ Rien ne part : l’état de la livraison ne s’écrit pas.'])
  expect(await statement($)).toContain(HEAD)
})

/** Le tour de `/flow-board:coo` : la commande, avec son origine, puis le chargement de son skill. */
const opening = async ($: any, clock: any, origin: unknown, args = ''): Promise<string> => {
  await $.prompt.submit({ text: `/flow-board:coo ${args}`.trim(), origin, command: { name: COO, args } } as any)
  return openCoo($, clock)
}

for (const [name, runs] of [
  ['un rapport validé en attente', [validated(T0), archived(T0)]],
  ['sans carte de livraison', [archived(T0)]],
] as [string, Run[]][])
  test(`le COO ouvert par « ◆ COO » ou « ↻ Reprendre ici », ${name} : aucune tâche en tête, elle vient au message suivant ; tapé, elle y est`, { timeoutMs: 30000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    const w = world(on)
    writeBoard(w, b => ({ ...b, runs }))
    await start($)
    for (const args of ['', 'reprendre']) {
      const opened = await opening($, clock, { kind: 'plugin', name: PLUGIN }, args)
      expect(opened).toContain('You are now the COO of this project')
      expect(opened).not.toContain(HEAD)
      await endTurn($)
      expect(await statement($)).toContain(HEAD)
      await endTurn($)
    }
    expect(await opening($, clock, PERSON)).toContain(HEAD)
  })
