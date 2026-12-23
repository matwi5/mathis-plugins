// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { TOOL, settle, start, stored, world, writeBoard } from './monde-coordination.ts'

import { activeRun, isDesignTicket } from '../hooks/basics.ts'
import { DEFAULT_ROLES, effortSent, leadEffortPill, leadSetting, managerWorkEffort, workerTicketEffort, type RoleSettings } from '../hooks/effort.ts'
import { applyCommand, applyFileChange, applyReport, emptyBoard, mergeBoards, newRun, openRun, upgradeRun } from '../hooks/model.ts'
import type { RoleEffort, RoleId } from '../hooks/roles.ts'
import type { Board, Run, Ticket } from '../types'

// Le drapeau « Design » d'un ticket (`design`), envoyé par la discussion qui tient la mission.
// Invariant : un ticket n'est traité au plancher du design que si la mission le dit « Design : oui », par un envoi de la
// discussion qui tient la mission ; un drapeau absent, illisible ou hors forme, un ticket absent de la mission ou une
// mission qui ne se lit pas ne donnent jamais ce plancher et n'ôtent rien aux planchers du ticket sensible et du ticket
// de jugement ; à la fusion de deux copies d'une mission, le drapeau suit la copie la plus récente, comme les autres
// champs du ticket.

const T0 = 1_000_000

/** Une mission active, tenue par la discussion « s », après un appel de l'outil `flow`. */
const boardWith = (input: Record<string, unknown>): Board => {
  const run = { ...newRun('to-tickets', T0, 'Lot'), owner: 's' }
  const board: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  return applyReport(board, input, T0 + 1000).board
}

const ticketOf = (board: Board, id: string): Ticket | undefined => activeRun(board)?.tickets.find(t => t.id === id)

for (const value of [true, false]) {
  test(`un envoi "design": ${value} le pose ; un envoi sans le champ, un changement de statut et une raison de blocage le gardent`, () => {
    let board = boardWith({ tickets: [{ id: '03', name: 'Écran', design: value }, { id: '05', name: 'Bug' }] })
    expect(ticketOf(board, '03')?.design).toBe(value)
    expect(ticketOf(board, '05')?.design).toBeUndefined()
    board = applyReport(board, { tickets: [{ id: '03', name: 'Écran d’accueil', files: ['a.ts'] }] }, T0 + 2000).board
    expect(ticketOf(board, '03')).toMatchObject({ design: value, name: 'Écran d’accueil' })
    board = applyReport(board, { set: [{ id: '03', status: 'doing' }] }, T0 + 3000).board
    expect(ticketOf(board, '03')).toMatchObject({ design: value, status: 'doing' })
    board = applyReport(board, { set: [{ id: '03', status: 'blocked', why: 'une maquette' }] }, T0 + 4000).board
    expect(ticketOf(board, '03')).toMatchObject({ design: value, status: 'blocked', why: 'une maquette' })
    // L'autre valeur la remplace.
    board = applyReport(board, { tickets: [{ id: '03', name: 'Écran', design: !value }] }, T0 + 5000).board
    expect(isDesignTicket(ticketOf(board, '03'))).toBe(!value)
  })
}

for (const [label, value] of [['"oui"', 'oui'], ['1', 1], ['null', null], ['"true"', 'true'], ['objet', { v: true }]] as [string, unknown][]) {
  test(`une valeur hors forme (${label}) est ignorée : absente sur un ticket neuf, la valeur posée gardée sinon`, () => {
    let board = boardWith({ tickets: [{ id: '03', name: 'Écran', design: false }, { id: '07', name: 'Page', design: true }, { id: '08', name: 'Réglages', design: value }] })
    expect(ticketOf(board, '08')?.design).toBeUndefined()
    board = applyReport(board, { tickets: [{ id: '03', name: 'Écran', design: value }, { id: '07', name: 'Page', design: value }] }, T0 + 2000).board
    expect(ticketOf(board, '03')?.design).toBe(false)
    expect(ticketOf(board, '07')?.design).toBe(true)
  })
}

test('à la lecture, seul true vaut « oui »', () => {
  for (const design of ['oui', 'true', 1, null, {}, []] as unknown[]) expect(isDesignTicket({ design } as unknown as Ticket)).toBe(false)
  expect(isDesignTicket(undefined)).toBe(false)
  expect(isDesignTicket({ design: true })).toBe(true)
})

test('un appel d’un worker de groupe (delegate) avec tickets et design n’écrit rien dans la mission', () => {
  const board = boardWith({ tickets: [{ id: '03', name: 'Écran' }, { id: '04', name: 'Page', design: false }] })
  const run = activeRun(board)!
  const delegated = applyReport(board, { delegate: run.id, group: 'A', main: '[abc123]', tickets: [{ id: '03', name: 'Écran', design: true }, { id: '04', name: 'Page', design: true }] }, T0 + 2000).board
  const after = applyReport(delegated, { tickets: [{ id: '03', name: 'Écran', design: true }] }, T0 + 3000).board
  expect(delegated.delegate).toBeDefined()
  for (const b of [delegated, after]) expect(b.runs.find(r => r.id === run.id)!.tickets.map(t => t.design)).toEqual([undefined, false])
})

test('un ticket créé par une commande ou par un fichier naît sans drapeau, même si le fichier porte la ligne « Design : oui » ; un statut écrit dans son fichier garde celui de la mission', () => {
  let board = boardWith({ tickets: [{ id: '03', name: 'Écran', design: true }] })
  board = applyCommand(board, 'gh issue create --title "Page"', true, 'https://github.com/o/r/issues/7', T0 + 2000)!.board
  board = applyFileChange(board, { path: '.scratch/lot/issues/08-accueil.md', content: '# 08: Accueil\n\nDesign : oui\n' }, T0 + 3000)!.board
  expect(activeRun(board)?.tickets.map(t => [t.id, t.design])).toEqual([['03', true], ['#7', undefined], ['08', undefined]])
  board = applyFileChange(board, { path: '.scratch/lot/issues/03-ecran.md', content: '# 03: Écran\n\n**Status:** done\n\nDesign : non\n' }, T0 + 4000)!.board
  expect(ticketOf(board, '03')).toMatchObject({ status: 'done', design: true })
})

test('remove retire le ticket avec son drapeau ; une mission ancienne mise à niveau garde ses tickets sans drapeau', () => {
  let board = boardWith({ tickets: [{ id: '03', name: 'Écran', design: true }, { id: '04', name: 'Page' }] })
  board = applyReport(board, { remove: ['03'] }, T0 + 2000).board
  expect(ticketOf(board, '03')).toBeUndefined()
  board = applyReport(board, { tickets: [{ id: '03', name: 'Écran' }] }, T0 + 3000).board
  expect(ticketOf(board, '03')?.design).toBeUndefined()
  const upgraded = upgradeRun({ ...newRun('implement', T0, 'Ancienne'), tickets: [{ id: '01', name: 'Un', status: 'doing' as const }] })
  expect(upgraded.tickets.map(t => t.design)).toEqual([undefined])
})

const boardOf = (runs: Run[]): Board => ({ ...emptyBoard('', 'p'), session: 's', deleted: [], runs, activeId: null })

for (const [label, newer, older] of [
  ['un « oui » plus récent gagne', true, false],
  ['un « non » plus récent gagne', false, true],
  ['un drapeau absent plus récent gagne', undefined, true],
] as [string, boolean | undefined, boolean | undefined][]) {
  test(`fusion de deux copies : ${label}, dans les deux sens de la fusion`, () => {
    const run = { ...newRun('implement', T0, 'Lot'), status: 'paused' as const }
    const copy = (design: boolean | undefined, at: number): Run => ({ ...run, updatedAt: at, tickets: [{ id: '03', name: 'Écran', status: 'todo', ...(design === undefined ? {} : { design }) }] })
    const [recent, stale] = [copy(newer, T0 + 5000), copy(older, T0 + 1000)]
    for (const merged of [mergeBoards(boardOf([recent]), boardOf([stale])), mergeBoards(boardOf([stale]), boardOf([recent]))]) expect(merged.runs[0]!.tickets[0]!.design).toBe(newer)
  })
}

test('fusion de la mission active ici : le drapeau suit la copie que la fusion garde, ici ou chez la discussion qui l’a reprise', () => {
  const run = { ...newRun('implement', T0, 'Lot'), status: 'active' as const, owner: 's' }
  const copy = (design: boolean, over: object): Run => ({ ...run, ...over, tickets: [{ id: '03', name: 'Écran', status: 'todo', design }] })
  const here: Board = { ...boardOf([copy(false, { updatedAt: T0 + 1000 })]), activeId: run.id }
  expect(mergeBoards(here, boardOf([copy(true, { updatedAt: T0 + 5000 })])).runs[0]!.tickets[0]!.design).toBe(false)
  expect(mergeBoards(here, boardOf([copy(true, { owner: 'autre', updatedAt: T0 + 5000 })])).runs[0]!.tickets[0]!.design).toBe(true)
})

// ─── L'effort ───────────────────────────────────────────────────────────────

/** Les défauts, sauf les planchers donnés. */
const floors = (over: { [I in RoleId]?: RoleEffort }): RoleSettings => ({ ...DEFAULT_ROLES, ...Object.fromEntries(Object.entries(over).map(([id, effort]) => [id, { ...DEFAULT_ROLES[id as RoleId], value: { effort } }])) }) as RoleSettings
const doing = (id: string, over: Partial<Ticket> = {}): Ticket => ({ id, name: `T${id}`, status: 'doing', sensitive: false, files: ['src/a.ts'], ...over })
const lot = (tickets: Ticket[]): Run => ({ ...newRun('implement', T0, 'Lot'), status: 'active', tickets, groups: [] }) as Run

test('un worker pendant un ticket de design : au moins l’effort de son rôle, avec sa raison, sans modèle', () => {
  const rule = workerTicketEffort(['d'], lot([doing('d', { design: true })]))!
  expect(rule).toEqual({ level: 'high', rule: 'design', how: 'floor', ticket: 'd' })
  expect(['low', 'medium', 'high', 'xhigh', 'max'].map(e => effortSent(rule, e))).toEqual(['high', 'high', 'high', 'xhigh', 'max'])
  expect(leadEffortPill(rule, 'medium')).toBe('effort : high, ticket de design d en cours')
  expect(leadEffortPill(rule, 'xhigh')).toBeNull()
  expect(workerTicketEffort(['d'], lot([doing('d', { design: true })]), ['d'], floors({ 'ticket-design': 'low' }))?.level).toBe('low')
  // Un id que le bandeau ne peut pas écrire : la raison sans lui.
  expect(leadEffortPill(workerTicketEffort(['a b'], lot([doing('a b', { design: true })]))!, 'medium')).toBe('effort : high, ticket de design en cours')
})

test('un budget numérique n’esquive pas un ticket de design, chez un worker comme dans un lot, sensible ou non', () => {
  for (const sensitive of [false, true, undefined]) {
    const run = lot([doing('d', { design: true, sensitive })])
    expect(effortSent(workerTicketEffort(['d'], run)!, 1024)).toBe('high')
    expect(effortSent(workerTicketEffort(['d'], run, ['d'], floors({ 'ticket-sensible': 'xhigh' }))!, 1024)).toBe(sensitive === false ? 'high' : 'xhigh')
    // Un ticket sensible qui n'est pas de design laisse un budget numérique, comme avant.
    expect(effortSent(workerTicketEffort(['s'], lot([doing('s', { sensitive: true })]))!, 1024)).toBe(1024)
    const rule = leadSetting(lot([doing('d', { design: true, sensitive })]), {}, DEFAULT_ROLES)!.rule
    expect(effortSent(rule, 1024)).toBe('high')
    // Le bandeau d'une requête passée sur un autre modèle dit le niveau, pas rien.
    expect(leadEffortPill({ ...rule, model: 'opus' }, '1024')).toBe('modèle : Opus high, ticket de design d en cours')
  }
})

test('le plus haut des trois planchers l’emporte, avec sa raison ; à égalité, le jugement, puis le sensible', () => {
  const run = lot([doing('x', { design: true, judgment: true, sensitive: true })])
  const top = (sensible: RoleEffort, jugement: RoleEffort, design: RoleEffort) => {
    const x = workerTicketEffort(['x'], run, ['x'], floors({ 'ticket-sensible': sensible, 'ticket-jugement': jugement, 'ticket-design': design }))!
    return `${x.level} ${x.rule}`
  }
  expect(top('medium', 'low', 'high')).toBe('high design')
  expect(top('high', 'low', 'medium')).toBe('high sensitive')
  expect(top('medium', 'xhigh', 'high')).toBe('xhigh judgment')
  expect(top('high', 'high', 'high')).toBe('high judgment')
  expect(top('high', 'low', 'high')).toBe('high sensitive')
})

for (const [label, doingIds, mission] of [
  ['relais illisible', null, lot([doing('x', { design: true })])],
  ['mission illisible', ['x'], undefined],
  ['ticket absent de la mission', ['x'], lot([doing('y', { design: true })])],
  ['ticket muet', ['x'], lot([{ id: 'x', name: 'X', status: 'doing' }])],
  ['drapeau hors forme sur un ticket sensible', ['x'], lot([doing('x', { sensitive: true, design: 'oui' as unknown as boolean })])],
] as [string, string[] | null, Run | undefined][]) {
  test(`${label} : jamais le plancher de design, celui du ticket sensible reste`, () => {
    const rule = workerTicketEffort(doingIds, mission, doingIds, floors({ 'ticket-design': 'xhigh' }))
    expect([rule?.rule, rule?.level]).toEqual(['sensitive', 'high'])
  })
}

test('« Design : non », absent ou hors forme sur un ticket dit non sensible : rien d’imposé à un worker', () => {
  for (const design of [false, undefined, 'oui', 1]) expect(workerTicketEffort(['x'], lot([doing('x', { design } as Partial<Ticket>)]))).toBeNull()
})

test('un ticket de design fini qui attend sa revue ne donne pas son plancher au suivant', () => {
  const run = lot([doing('d', { design: true, startedAt: T0 }), doing('n', { startedAt: T0 + 1000 })])
  expect(workerTicketEffort(['d', 'n'], run, ['n'])).toBeNull()
  expect(managerWorkEffort(run)).toEqual({ level: 'medium', rule: 'group' })
})

test('un lot : un ticket repris redevient le ticket en cours ; le ticket de design qui attend sa revue ne lui donne pas son plancher, et l’inverse', () => {
  let board = boardWith({ tickets: [{ id: 'd', name: 'Écran', design: true, sensitive: false }, { id: 'n', name: 'Bug', sensitive: false }] })
  let at = T0 + 2000
  const set = (id: string, status: string) => {
    board = applyReport(board, { set: [{ id, status }] }, (at += 1000)).board
    const run = activeRun(board)!
    return managerWorkEffort({ ...lot([...run.tickets]) })?.rule
  }
  expect(set('n', 'doing')).toBe('group')
  set('n', 'blocked')
  expect(set('d', 'doing')).toBe('design')
  expect(set('n', 'doing')).toBe('group')
  set('d', 'blocked')
  expect(set('d', 'doing')).toBe('design')
  // La durée garde le premier passage ; la date du dernier s'efface à la sortie.
  expect(ticketOf(board, 'n')).toMatchObject({ startedAt: T0 + 3000, doingAt: T0 + 6000 })
  set('n', 'done')
  expect(ticketOf(board, 'n')).toMatchObject({ startedAt: T0 + 3000 })
  expect(ticketOf(board, 'n')?.doingAt).toBeUndefined()
  // Un ticket gardé avant ce champ, ou une date hors forme : la date du premier passage.
  expect(managerWorkEffort(lot([doing('d', { design: true, startedAt: T0 }), doing('n', { startedAt: T0 + 1000, doingAt: 'hier' as unknown as number })]))?.rule).toBe('group')
})

test('un ticket créé « en cours » par son fichier est le ticket en cours : celui de design qui attend sa revue ne lui donne pas son plancher', () => {
  let board = boardWith({ tickets: [{ id: '01', name: 'Écran', design: true, sensitive: false, status: 'doing' }] })
  board = applyFileChange(board, { path: '.scratch/lot/issues/02-bug.md', content: '# 02: Bug\n\n**Status:** in-progress\n' }, T0 + 9000)!.board
  expect(ticketOf(board, '02')).toMatchObject({ status: 'doing', doingAt: T0 + 9000 })
  expect(ticketOf(board, '02')?.startedAt).toBeUndefined()
  // Né sans drapeau, il compte comme sensible, jamais comme un ticket de design.
  expect(managerWorkEffort(lot([...activeRun(board)!.tickets]), floors({ 'ticket-design': 'xhigh' }))).toMatchObject({ level: 'high', rule: 'group' })
})

test('un lot fait par un manager : au moins le plancher de design, sur le modèle du lot ; un ticket sensible ou de jugement plus haut l’emporte', () => {
  const design = lot([doing('d', { design: true })])
  expect(leadSetting(design, {}, DEFAULT_ROLES)).toEqual({ rule: { level: 'high', rule: 'design', ticket: 'd', how: 'floor' }, model: 'opus' })
  expect(managerWorkEffort(lot([doing('d', { design: true, judgment: true })]))).toEqual({ level: 'xhigh', rule: 'judgment', ticket: 'd' })
  expect(managerWorkEffort(lot([doing('d', { design: true, sensitive: true })]), floors({ 'ticket-sensible': 'xhigh' }))).toEqual({ level: 'xhigh', rule: 'group' })
  expect(managerWorkEffort(design, floors({ 'ticket-design': 'low' }))).toEqual({ level: 'medium', rule: 'group' })
  expect(managerWorkEffort(lot([doing('d')]))).toEqual({ level: 'medium', rule: 'group' })
})

// ─── Par l'outil, dans le fichier des missions ─────────────────────────────────────

/** La mission du manager, ouverte par la discussion « session-A » du monde des tests, avec trois tickets gardés. */
const seededMission = (w: ReturnType<typeof world>, now: number): string => {
  const opened = openRun({ ...emptyBoard('', 'projet'), session: 'session-A', deleted: [] }, { title: 'Lot' }, now - 60_000)
  const sent = applyReport(opened.board, { tickets: [{ id: '03', name: 'Écran', design: true }, { id: '04', name: 'Page', design: false }, { id: '05', name: 'Bug' }] }, now - 50_000).board
  writeBoard(w, () => ({ ...sent, runs: sent.runs.map(r => ({ ...r, tickets: r.tickets.map(t => (t.id === '05' ? ({ ...t, design: 'oui' } as unknown as Ticket) : t)) })) }))
  return opened.board.activeId!
}

test('le drapeau gardé se relit au démarrage du mod, un envoi sans le champ le garde', { timeoutMs: 30000 }, async ($, on) => {
  const now = 80_000_000
  const clock = mock.clock(on, { now })
  const w = world(on)
  const id = seededMission(w, now)
  await start($)
  await settle(clock, 6)
  await $.tool.call({ tool: TOOL, tickets: [{ id: '03', name: 'Écran', status: 'doing' }, { id: '04', name: 'Page', status: 'doing' }, { id: '05', name: 'Bug', status: 'doing' }, { id: '06', name: 'Neuf' }] } as any)
  await settle(clock, 3)
  const tickets = stored(w).runs.find(r => r.id === id)!.tickets
  expect(tickets.map(t => t.status)).toEqual(['doing', 'doing', 'doing', 'todo'])
  expect(tickets.map(t => isDesignTicket(t))).toEqual([true, false, false, false])
  expect([tickets[1]!.design, tickets[3]!.design]).toEqual([false, undefined])
})

test('un appel d’un worker par l’outil flow (delegate, tickets et design) n’écrit rien dans la mission gardée', { timeoutMs: 30000 }, async ($, on) => {
  const now = 80_000_000
  const clock = mock.clock(on, { now })
  const w = world(on)
  const id = seededMission(w, now)
  writeBoard(w, b => ({ ...b, activeId: null, runs: b.runs.map(r => ({ ...r, owner: 'session-B' })) }))
  await start($)
  await settle(clock, 6)
  const answer = JSON.stringify(await $.tool.call({ tool: TOOL, delegate: id, group: 'A', main: '[abc123]', tickets: [{ id: '04', name: 'Page', design: true }] } as any))
  expect(answer).toContain('This discussion works for the mission')
  await $.tool.call({ tool: TOOL, tickets: [{ id: '04', name: 'Page', design: true }], set: [{ id: '03', status: 'doing' }] } as any)
  await settle(clock, 3)
  const tickets = stored(w).runs.find(r => r.id === id)!.tickets
  // Le relais du worker (un statut) garde le drapeau de la mission.
  expect(tickets.map(t => isDesignTicket(t))).toEqual([true, false, false])
  expect(tickets[1]!.design).toBe(false)
})
