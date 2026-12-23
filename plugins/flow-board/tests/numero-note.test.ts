// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { archiveRun, detachOnLoad, dropRun, emptyBoard, newRun, noteShortNumber, resumeRun, setAsideActive, unarchiveRun, upgradeRun } from '../hooks/model.ts'
import { NUMBER_MAX, shortNumberOf } from '../hooks/noted-number.ts'
import type { NumberRead, NumberTable } from '../hooks/numbers.ts'
import type { Board, Run } from '../types'
import { KEY, TOOL, isBoardFile, openCoo, settle, start, stored, world, writeBoard } from './monde-coordination.ts'
import { NUMBERS_KEY, isNumbers, numberTable as table, putTable } from './table-numeros.ts'

// Le numéro court que la mission note. Invariant : « Le numéro noté d'une mission n'est décidé que par la discussion
// qui la porte, d'après une table des numéros lue en entier et en forme, et vaut toujours un entier de 1 à 99 999 avec
// la date de sa note ; une fois noté en forme, il n'est ni relu ni réécrit d'après la table, ni effacé tant que la
// mission existe ; la fusion de deux copies ne garde qu'un des deux numéros en forme, le plus ancien ; une valeur hors
// forme, ou datée d'avant le début de la mission, se lit comme absente ; ce numéro peut être celui d'une autre mission
// du projet, et rien ne s'appuie sur lui seul pour arrêter, archiver ou rattacher une session ; la mission n'écrit
// jamais la table des numéros. » La fusion est éprouvée par matrice-fusion.test.ts.

const NOW = 620_000_000
const START = NOW - 60_000

const mission = (id: string, over: Record<string, unknown> = {}): Run =>
  ({ ...newRun('implement', START, `Mission ${id}`), id, isTitled: true, status: 'active', owner: 'session-A', bornIn: 'session-A', ...over }) as Run
const boardWith = (run: Run, over: Partial<Board> = {}): Board => ({ ...emptyBoard('', 'p'), session: 'session-A', deleted: [], runs: [run], activeId: run.id, ...over })
const got = (runs: NumberTable['runs']): NumberRead => ({ state: 'read', table: table(runs) })

// ─── Le lecteur de forme ──────────────────────────────────────────────────

test('un numéro en forme se lit : un entier de 1 à 99 999, daté du début de la mission ou d’après', () => {
  expect(shortNumberOf(mission('run-1', { shortNumber: { n: 51, at: NOW } }))).toBe(51)
  expect(shortNumberOf(mission('run-1', { shortNumber: { n: 1, at: START } }))).toBe(1)
  expect(shortNumberOf(mission('run-1', { shortNumber: { n: 99_999, at: NOW } }))).toBe(NUMBER_MAX)
})

test('une valeur hors forme, ou datée d’avant le début de la mission, se lit comme absente', () => {
  const bad: unknown[] = [undefined, null, 51, 'M51', '51', [], {}, { n: 51 }, { at: NOW }]
  for (const n of [0, -1, 1.5, 100_000, Number.NaN, Number.POSITIVE_INFINITY, '51', 'M51', null, [51]]) bad.push({ n, at: NOW })
  for (const at of ['hier', Number.NaN, Number.POSITIVE_INFINITY, -1, 9e15, null, START - 1, 0]) bad.push({ n: 51, at })
  for (const shortNumber of bad) expect(shortNumberOf(mission('run-1', { shortNumber })), JSON.stringify(shortNumber)).toBeUndefined()
})

test('un début de mission illisible ne borne rien : la note se juge sur sa seule forme', () => {
  for (const startedAt of ['hier', Number.NaN, null, undefined]) {
    expect(shortNumberOf(mission('run-1', { startedAt, shortNumber: { n: 51, at: 1 } })), String(startedAt)).toBe(51)
    expect(shortNumberOf(mission('run-1', { startedAt, shortNumber: { n: 51, at: 'hier' } })), String(startedAt)).toBeUndefined()
  }
})

// ─── La note, d'après la table relue ──────────────────────────────────────

test('la mission portée ici note le numéro que la table lui attribue, l’entier seul, avec la date', () => {
  const run = mission('run-1')
  const before = JSON.stringify(run)
  const out = noteShortNumber(boardWith(run), got([{ run: 'run-1', n: 51 }]), NOW)
  expect(out.runs[0]!.shortNumber).toEqual({ n: 51, at: NOW })
  // Rien d'autre ne change dans la mission (sa date d'activité comprise), ni dans la copie donnée.
  const { shortNumber: _, ...rest } = out.runs[0]!
  expect(JSON.stringify(rest)).toBe(before)
  expect(JSON.stringify(run)).toBe(before)
})

test('rien n’est noté sans table lue, ni pour une mission que la table ne connaît pas', () => {
  const board = boardWith(mission('run-1'))
  for (const read of [undefined, { state: 'absent' }, { state: 'unread' }, { state: 'bad' }, got([]), got([{ run: 'run-2', n: 7 }])] as (NumberRead | undefined)[]) expect(noteShortNumber(board, read, NOW), JSON.stringify(read)).toBe(board)
})

test('un numéro lu hors forme dans la table n’est jamais noté', () => {
  const board = boardWith(mission('run-1'))
  for (const n of [0, 1.5, 100_000, '51', null]) expect(noteShortNumber(board, got([{ run: 'run-1', n: n as number }]), NOW), String(n)).toBe(board)
})

test('le numéro de la carte n’est jamais pris pour celui de la mission ; un lancement perdu note le numéro que la table donne à la mission', () => {
  const launch = { id: 'labcdefgh1', card: 'kabcdef1', at: START - 5_000, folder: 'sujet', start: 'grill-with-docs', mode: 'manual' }
  const cards = [{ folder: 'sujet', n: 12 }]
  const waiting = boardWith(mission('run-1', { launch }))
  expect(noteShortNumber(waiting, { state: 'read', table: table([], { cards }) }, NOW)).toBe(waiting)
  const lost = boardWith(mission('run-1', { launch: { ...launch, lostAt: START } }))
  expect(shortNumberOf(noteShortNumber(lost, { state: 'read', table: table([{ run: 'run-1', n: 13 }], { cards }) }, NOW).runs[0]!)).toBe(13)
})

test('un numéro noté en forme n’est jamais réécrit, même par une table qui en donne un autre', () => {
  const board = boardWith(mission('run-1', { shortNumber: { n: 51, at: START + 1 } }))
  expect(noteShortNumber(board, got([{ run: 'run-1', n: 7 }]), NOW)).toBe(board)
})

test('une valeur gardée hors forme, ou datée d’avant la mission, est remplacée par une note en forme', () => {
  for (const shortNumber of ['M51', { n: 0, at: NOW }, { n: 51, at: 'hier' }, { n: 51, at: 1 }]) {
    const out = noteShortNumber(boardWith(mission('run-1', { shortNumber })), got([{ run: 'run-1', n: 7 }]), NOW)
    expect(out.runs[0]!.shortNumber, JSON.stringify(shortNumber)).toEqual({ n: 7, at: NOW })
  }
})

test('seule la discussion qui porte la mission la numérote : ni un worker, ni une discussion sans mission active, ni une mission tenue ailleurs', () => {
  const read = got([{ run: 'run-1', n: 51 }])
  const boards = [
    boardWith(mission('run-1'), { delegate: { run: 'run-1', at: NOW } as Board['delegate'] }),
    boardWith(mission('run-1'), { activeId: null }),
    boardWith(mission('run-1', { status: 'paused', owner: undefined })),
    boardWith(mission('run-1', { owner: 'session-B' })),
    boardWith(mission('run-1', { owner: undefined })),
  ]
  for (const board of boards) expect(noteShortNumber(board, read, NOW)).toBe(board)
})

test('une horloge revenue avant le début de la mission ne note rien : la note se lirait comme absente', () => {
  const board = boardWith(mission('run-1'))
  expect(noteShortNumber(board, got([{ run: 'run-1', n: 51 }]), START - 1)).toBe(board)
})

// ─── Le champ suit la mission, et ne part qu'avec elle ────────────────────

const NOTE = { n: 51, at: START + 1 }
const noted = (over: Record<string, unknown> = {}) => mission('run-1', { shortNumber: NOTE, ...over })
const noteIn = (board: Board | undefined): unknown => board?.runs.find(r => r.id === 'run-1')?.shortNumber

test('mise de côté : la note reste', () => {
  const out = setAsideActive(boardWith(noted()), NOW)!.board
  expect(out.runs[0]!.status).toBe('paused')
  expect(noteIn(out)).toEqual(NOTE)
})

test('mise en pause par une autre mission reprise ici : la note reste', () => {
  const other = mission('run-2', { status: 'paused', owner: undefined })
  const out = resumeRun({ ...boardWith(noted()), runs: [noted(), other] }, 'run-2', NOW)!.board
  expect(out.runs.find(r => r.id === 'run-1')!.status).toBe('paused')
  expect(noteIn(out)).toEqual(NOTE)
})

test('archivage, puis retour des archives : la note reste', () => {
  const done = noted({ status: 'done', finishedAt: NOW - 1, owner: undefined })
  const out = archiveRun(boardWith(done, { activeId: null }), 'run-1', NOW)!.board
  expect(out.runs[0]!.archivedAt).toBe(NOW)
  expect(noteIn(out)).toEqual(NOTE)
  expect(noteIn(unarchiveRun(out, 'run-1', NOW + 1)!.board)).toEqual(NOTE)
})

test('reprise par une autre discussion : la note reste, et sa table n’y change rien', () => {
  const paused = noted({ status: 'paused', owner: undefined })
  const out = resumeRun(boardWith(paused, { activeId: null, session: 'session-B' }), 'run-1', NOW)!.board
  expect(out.runs[0]!.owner).toBe('session-B')
  expect(noteIn(out)).toEqual(NOTE)
  expect(noteShortNumber(out, got([{ run: 'run-1', n: 7 }]), NOW)).toBe(out)
})

test('mise à niveau d’une mission d’avant, et relecture au chargement : la note reste', () => {
  expect(upgradeRun(noted()).shortNumber).toEqual(NOTE)
  // Une mission réparée à la relecture (une implémentation close trop tôt) est recopiée, sa note avec elle.
  const run = noted()
  const phases = run.phases.map((p, i) => (i === run.cursor ? { ...p, status: 'done' as const } : p))
  const repaired = upgradeRun({ ...run, phases, tickets: [{ id: '1', name: 'Un', status: 'todo' }] as Run['tickets'] })
  expect(repaired.phases[repaired.cursor]!.status).toBe('active')
  expect(repaired.shortNumber).toEqual(NOTE)
  expect(noteIn(detachOnLoad(boardWith(noted()), NOW, 'session-A'))).toEqual(NOTE)
})

test('suppression : la note part avec la mission, rien n’en reste dans le tableau', () => {
  const out = dropRun(boardWith(noted()), 'run-1', NOW)!.board
  expect(out.runs).toEqual([])
  expect(JSON.stringify(out)).not.toContain('shortNumber')
})

// ─── L'appel de l'outil flow ──────────────────────────────────────────────

const call = async ($: any, input: Record<string, unknown>, agentId?: string): Promise<string> => String(((await $.tool.call({ tool: TOOL, ...input, ...(agentId ? { agentId } : {}) } as any)) as any).result)

/** Une discussion qui porte une mission ouverte ici, et le compte des lectures et des écritures de la table. */
const carrying = async ($: any, on: any) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const seen = { reads: 0, writes: 0, isRefused: false }
  w.probe.refuseRead = place => {
    if (!isNumbers(place)) return false
    seen.reads++
    return seen.isRefused
  }
  w.probe.refuseWrite = place => {
    if (isNumbers(place)) seen.writes++
    return false
  }
  w.probe.refuseStore = w.probe.refuseWrite
  await start($)
  await call($, { open: { title: 'Ma mission' } })
  await settle(clock, 2)
  const id = stored(w).runs[0]!.id
  const note = () => stored(w).runs.find(r => r.id === id)?.shortNumber
  return { clock, w, seen, id, note }
}

test('à un appel de l’outil, la mission portée ici note le numéro de la table, au fichier des missions ; ensuite la table n’est plus lue ni ne change la note', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, seen, id, note } = await carrying($, on)
  // Table absente : rien de noté, et la lecture se refait à l'appel suivant.
  expect(note()).toBeUndefined()
  putTable(w, table([{ run: id, n: 51 }]))
  const before = seen.reads
  const answer = await call($, { note: 'un pas' })
  await settle(clock, 2)
  expect(seen.reads).toBe(before + 1)
  expect(note()?.n).toBe(51)
  expect(note()!.at).toBeGreaterThanOrEqual(NOW)
  // La réponse ne parle pas du numéro : rien ne change encore à l'écran.
  expect(answer).not.toMatch(/M51|short number/i)
  const kept = note()
  putTable(w, table([{ run: id, n: 7 }]))
  await call($, { note: 'un autre' })
  await settle(clock, 2)
  expect(seen.reads).toBe(before + 1)
  expect(note()).toEqual(kept)
})

test('la note porte l’heure de son écriture, pas celle du début de l’appel : un envoi parti pendant l’appel n’est pas plus récent qu’elle', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, id, note } = await carrying($, on)
  putTable(w, table([{ run: id, n: 51 }]))
  // Le temps passe pendant la lecture de la table : un envoi daté de ce moment-là est plus récent que le début de l'appel.
  const sentAt = clock.now() + 1_000
  let isSlow = false
  w.probe.slowRead = place => {
    if (!isNumbers(place)) return undefined
    isSlow = true
    return clock.sleep(1_000)
  }
  const answer = call($, { note: 'un pas' })
  await settle(clock, 2)
  await answer
  expect(isSlow).toBe(true)
  expect(note()?.n).toBe(51)
  expect(note()!.at).toBeGreaterThanOrEqual(sentAt)
})

test('la mission n’écrit jamais la table des numéros : ni le fichier ni la clé ne bougent, avant comme après la note', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, seen, id, note } = await carrying($, on)
  expect(seen.writes).toBe(0)
  expect(Object.keys(w.files).some(isNumbers) || NUMBERS_KEY in w.mem).toBe(false)
  putTable(w, table([{ run: id, n: 51 }]))
  const before = JSON.stringify([w.files, w.mem[NUMBERS_KEY]])
  await call($, { note: 'un pas' })
  await settle(clock, 6)
  // La note a eu lieu : le même appel n'a pourtant rien écrit dans la table.
  expect(note()?.n).toBe(51)
  expect(seen.writes).toBe(0)
  const tables = Object.fromEntries(Object.entries(w.files).filter(([path]) => isNumbers(path)))
  expect(JSON.stringify([tables, w.mem[NUMBERS_KEY]])).toBe(JSON.stringify([Object.fromEntries(Object.entries(JSON.parse(before)[0]).filter(([path]) => isNumbers(path))), JSON.parse(before)[1]]))
})

test('une table hors forme, une lecture ratée ou une mission sans numéro ne notent rien ; l’appel répond comme avant, et l’appel suivant note', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, seen, id, note } = await carrying($, on)
  // La réponse de référence, sans table.
  const usual = await call($, { note: 'même note' })
  for (const value of [{ ...table([{ run: id, n: 51 }]), next: 2 }, table([{ run: id, n: 51 }], { root: '/autre' }), 'pas une table', table([{ run: 'run-autre', n: 51 }]), table([], { cards: [{ folder: 'sujet', n: 51 }] })]) {
    putTable(w, value)
    expect(await call($, { note: 'même note' }), JSON.stringify(value)).toBe(usual)
    await settle(clock, 2)
    expect(note(), JSON.stringify(value)).toBeUndefined()
  }
  putTable(w, table([{ run: id, n: 51 }]))
  seen.isRefused = true
  expect(await call($, { note: 'même note' })).toBe(usual)
  await settle(clock, 2)
  expect(note()).toBeUndefined()
  seen.isRefused = false
  await call($, { note: 'même note' })
  await settle(clock, 2)
  expect(note()?.n).toBe(51)
})

test('un appel refusé avant toute écriture ne note rien, comme il le dit ; l’appel suivant, admis, note', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  // Une mission sans titre : l'outil refuse une étape tant qu'elle n'en a pas, sans rien écrire.
  writeBoard(w, b => ({ ...b, runs: [mission('run-1', { isTitled: false })], activeId: 'run-1' }))
  await start($)
  await settle(clock, 2)
  putTable(w, table([{ run: 'run-1', n: 51 }]))
  const before = JSON.stringify(stored(w).runs)
  expect(await call($, { step: 'tdd' })).toContain('Nothing of this call was recorded')
  await settle(clock, 2)
  expect(JSON.stringify(stored(w).runs)).toBe(before)
  await call($, { title: 'Ma mission', step: 'tdd' })
  await settle(clock, 2)
  expect(stored(w).runs[0]!.shortNumber).toMatchObject({ n: 51 })
})

test('un appel que le modèle refuse (une reprise d’une mission tenue ailleurs, un découpage de rétro refusé) ne note rien non plus dans la mission active', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const retro = { ...newRun('retro', START, 'Rétrospective'), id: 'run-1', isTitled: true, status: 'active', owner: 'session-A', bornIn: 'session-A' } as Run
  writeBoard(w, b => ({ ...b, runs: [retro, mission('run-2', { owner: 'session-B', bornIn: 'session-B' })], activeId: 'run-1' }))
  await start($)
  await settle(clock, 2)
  putTable(w, table([{ run: 'run-1', n: 51 }, { run: 'run-2', n: 7 }]))
  const before = JSON.stringify(stored(w).runs)
  const refused: [Record<string, unknown>, string][] = [
    [{ resume: 'run-2' }, 'nothing was resumed nor recorded'],
    [{ tickets: [{ id: '06', name: 'Revue' }], groups: [{ id: 'A', name: 'Pistes', tickets: ['99'] }] }, 'nothing of this call was recorded, whatever it carried'],
  ]
  for (const [input, said] of refused) {
    expect(await call($, input), said).toContain(said)
    await settle(clock, 2)
    expect(JSON.stringify(stored(w).runs), said).toBe(before)
  }
  // Un appel admis, même vide, note.
  await call($, {})
  await settle(clock, 2)
  expect(stored(w).runs.find(r => r.id === 'run-1')!.shortNumber).toMatchObject({ n: 51 })
})

test('la discussion qui reprend une mission sans numéro noté la numérote au même appel ; une reprise refusée ne note rien dans la mission tenue ailleurs', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  writeBoard(w, b => ({ ...b, runs: [mission('run-1', { status: 'paused', owner: undefined }), mission('run-2', { owner: 'session-B', bornIn: 'session-B' })] }))
  putTable(w, table([{ run: 'run-1', n: 51 }, { run: 'run-2', n: 7 }]))
  await start($)
  const kept = (id: string) => stored(w).runs.find(r => r.id === id)!
  await call($, { resume: 'run-2', open: { title: 'Autre' } })
  await settle(clock, 2)
  expect(kept('run-2').owner).toBe('session-B')
  expect(kept('run-2').shortNumber).toBeUndefined()
  await call($, { resume: 'run-1' })
  await settle(clock, 2)
  expect(kept('run-1').status).toBe('active')
  expect(kept('run-1').shortNumber).toMatchObject({ n: 51 })
  expect(kept('run-2').shortNumber).toBeUndefined()
})

test('une mission qu’une autre discussion vient de reprendre ne se numérote plus ici, même avant la relecture périodique du fichier des missions', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, id, note } = await carrying($, on)
  putTable(w, table([{ run: id, n: 51 }]))
  writeBoard(w, b => ({ ...b, runs: b.runs.map(r => (r.id === id ? { ...r, owner: 'session-B', updatedAt: NOW + 2_000 } : r)) }))
  await call($, {})
  await settle(clock, 8)
  expect(stored(w).runs.find(r => r.id === id)!.owner).toBe('session-B')
  expect(note()).toBeUndefined()
})

test('un fichier des missions qui ne se relit pas ne laisse rien noter ; l’appel suivant, relu, note', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, id, note } = await carrying($, on)
  putTable(w, table([{ run: id, n: 51 }]))
  let isRefused = true
  w.probe.refuseRead = place => isRefused && (place === KEY || isBoardFile(place))
  await call($, { note: 'sans relecture' })
  isRefused = false
  await settle(clock, 2)
  expect(note()).toBeUndefined()
  await call($, { note: 'relu' })
  await settle(clock, 2)
  expect(note()?.n).toBe(51)
})

test('une relecture du fichier des missions qui lève (une autre mission y est abîmée) ne fait pas échouer l’appel : il répond comme d’habitude, et rien n’est noté', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, id, note } = await carrying($, on)
  const usual = await call($, { note: 'même note' })
  await settle(clock, 2)
  putTable(w, table([{ run: id, n: 51 }]))
  writeBoard(w, b => ({ ...b, runs: [...b.runs, { ...mission('run-abimee', { owner: 'session-B', bornIn: 'session-B' }), tickets: undefined } as unknown as Run] }))
  expect(await call($, { note: 'même note' })).toBe(usual)
  expect(note()).toBeUndefined()
})

test('un spécialiste de la discussion ne lit ni ne note rien', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, seen, id, note } = await carrying($, on)
  putTable(w, table([{ run: id, n: 51 }]))
  const before = seen.reads
  await call($, { note: 'd’un spécialiste' }, 'agent-1')
  await settle(clock, 2)
  expect(seen.reads).toBe(before)
  expect(note()).toBeUndefined()
  // Le même appel du fil principal, lui, note.
  await call($, { note: 'du fil principal' })
  await settle(clock, 2)
  expect(note()?.n).toBe(51)
})

test('un worker qui travaille pour la mission d’une autre discussion ne la numérote pas', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  let reads = 0
  w.probe.refuseRead = place => {
    if (isNumbers(place)) reads++
    return false
  }
  writeBoard(w, b => ({ ...b, runs: [mission('run-1', { owner: 'session-B', bornIn: 'session-B' })] }))
  putTable(w, table([{ run: 'run-1', n: 51 }]))
  await start($)
  expect(await call($, { delegate: 'run-1', group: 'A', main: '[abc123]' })).toMatch(/This discussion works for the mission/)
  await call($, { note: 'un pas' })
  await settle(clock, 3)
  expect(reads).toBe(0)
  expect(stored(w).runs.find(r => r.id === 'run-1')!.shortNumber).toBeUndefined()
})

test('le COO lit la table pour lui, et ne note rien dans la mission d’une autre discussion', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  writeBoard(w, b => ({ ...b, runs: [mission('run-1', { owner: 'session-B', bornIn: 'session-B' })] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  // Son siège a numéroté la mission dans la table.
  const written = Object.entries(w.files).find(([path]) => isNumbers(path))?.[1] ?? JSON.stringify(w.mem[NUMBERS_KEY])
  expect(JSON.parse(written).runs).toEqual([{ run: 'run-1', n: 1 }])
  await call($, { set: [] })
  await settle(clock, 3)
  expect(stored(w).runs.find(r => r.id === 'run-1')!.shortNumber).toBeUndefined()
})
