// Le journal d'une mission et ses entrées « Mode auto éteint » : la cause d'une pause « lecture de la mission ratée » y
// est dite, et l'entrée reste à part des 80 ordinaires. Invariant : le journal garde au plus 80 entrées ordinaires et les
// 10 dernières « Mode auto éteint », aucune n'est réécrite, et une entrée abîmée ne fait jamais perdre les autres ; la
// cause n'est qu'un texte : `offWhy` ne change pas.

import { expect, test } from 'claude-code/testing'

import { capLog, log, withAutoOffs } from '../hooks/basics.ts'
import { applyReport, clampFuture, emptyBoard, mergeBoards, newRun, stopActiveAuto, stopAutoUnread, switchOffAuto, switchOnAuto, unreadCause, unreadableCause } from '../hooks/model.ts'
import type { Board, LogEntry, Run } from '../types'
import { CORPUS } from './corpus.mjs'

const T0 = 90_000_000
const READ = 'Mode auto éteint : lecture de la mission ratée'

const boardOf = (over: Partial<Run> = {}): Board => {
  const run: Run = { ...newRun('implement', T0, 'Auto'), owner: 'sa', ...over }
  return { ...emptyBoard('', 'p'), session: 'sa', deleted: [], runs: [run], activeId: run.id }
}
const runOf = (board: Board): Run => board.runs[0]!
const offs = (run: Run): LogEntry[] => run.log.filter(l => l?.text?.startsWith?.('Mode auto éteint'))
const plain = (run: Run): LogEntry[] => run.log.filter(l => !l?.text?.startsWith?.('Mode auto éteint'))
const entry = (at: number, text: string, glyph = '·'): LogEntry => ({ at, glyph, text, tone: 'info' })
const off = (at: number, why = 'coupé par toi'): LogEntry => entry(at, `Mode auto éteint : ${why}`, '⚡')

test('Un journal de 200 entrées dont 15 « Mode auto éteint » garde les 80 ordinaires et les 10 arrêts les plus récents, dans l’ordre', () => {
  const run = runOf(boardOf())
  // Les 15 arrêts parmi les plus anciennes : le plafond d'avant les aurait tous perdus.
  for (let i = 0; i < 200; i++) log(run, T0 + i, i < 15 ? '⚡' : '·', i < 15 ? `Mode auto éteint : arrêt ${i}` : `Pas ${i}`)
  expect(offs(run).map(l => l.text)).toEqual(Array.from({ length: 10 }, (_, i) => `Mode auto éteint : arrêt ${14 - i}`))
  expect(plain(run).map(l => l.text)).toEqual(Array.from({ length: 80 }, (_, i) => `Pas ${199 - i}`))
  expect(run.log.map(l => l.at)).toEqual(run.log.map(l => l.at).sort((a, b) => b - a))
})

test('Seule une entrée du mod compte comme un arrêt : une note qui commence pareil reste ordinaire', () => {
  const run = runOf(boardOf())
  log(run, T0, '✎', 'Mode auto éteint : dit par une note')
  for (let i = 1; i <= 80; i++) log(run, T0 + i, '·', `Pas ${i}`)
  expect(run.log).toHaveLength(80)
  expect(offs(run)).toEqual([])
})

test('Une entrée abîmée ne fait perdre aucune autre, ni ne lève, au journal comme à la fusion', () => {
  const broken = [null, 'x', 42, { at: 'hier', glyph: '⚡', text: 'Mode auto éteint : hier' }, { at: T0, glyph: '⚡', text: 7 }] as unknown as LogEntry[]
  const run = runOf(boardOf({ log: [entry(T0 + 2, 'Avant'), ...broken, off(T0 - 5)] }))
  log(run, T0 + 3, '·', 'Après')
  expect(run.log).toEqual([entry(T0 + 3, 'Après'), entry(T0 + 2, 'Avant'), ...broken, off(T0 - 5)])
  // L'autre copie abîmée, ou sans journal en forme : la copie gardée garde le sien, plus les arrêts lisibles.
  const kept = boardOf({ log: [entry(T0 + 2, 'Avant')], updatedAt: T0 + 9 })
  for (const theirs of [[...broken, off(T0 - 5)], 'x', undefined, null, {}]) {
    const other: Board = { ...kept, session: 'sb', activeId: null, runs: [{ ...runOf(kept), log: theirs as unknown as LogEntry[], updatedAt: T0 + 3 }] }
    expect(runOf(mergeBoards(kept, other)).log).toEqual([entry(T0 + 2, 'Avant'), ...(Array.isArray(theirs) ? [off(T0 - 5)] : [])])
  }
  // Un journal qui n'est plus une liste n'empêche pas l'auto de s'éteindre.
  const lit = switchOnAuto(boardOf(), 'sa', T0 + 1)!.board
  const unlisted: Board = { ...lit, runs: [{ ...runOf(lit), log: null as unknown as LogEntry[] }] }
  expect(runOf(stopAutoUnread(unlisted, T0 + 2, 'sa', unreadCause('poll', 'file'))!).auto).toMatchObject({ offWhy: 'lecture du parcours ratée' })
})

test('La fusion d’une copie coupée à 80 par une version d’avant avec une copie d’après : aucun arrêt perdu, la borne tenue, dans les deux sens', () => {
  const steps = Array.from({ length: 80 }, (_, i) => entry(T0 + 200 - i, `Pas ${200 - i}`))
  const stops = Array.from({ length: 10 }, (_, i) => off(T0 + 50 - i, `arrêt ${50 - i}`))
  const former = boardOf({ log: steps, updatedAt: T0 + 201 })
  const id = runOf(former).id
  const copy = (log: LogEntry[], updatedAt: number, session: string): Board => ({ ...former, session, activeId: null, runs: [{ ...runOf(former), id, log, updatedAt }] })
  const later = copy([...steps, ...stops], T0 + 150, 'sb')
  for (const merged of [mergeBoards(copy(steps, T0 + 201, 'sa'), later), mergeBoards(later, copy(steps, T0 + 201, 'sa'))]) {
    expect(runOf(merged).log).toEqual([...steps, ...stops])
  }
  // Deux copies aux arrêts différents : l'union, à leur place par la date, bornée à 10 ; rien n'est réécrit.
  const mixed = runOf(mergeBoards(copy([off(T0 + 90), entry(T0 + 80, 'Pas'), ...stops], T0 + 201, 'sa'), copy([off(T0 + 85, 'quota atteint'), ...stops], T0 + 100, 'sb')))
  expect(mixed.log).toEqual([off(T0 + 90), off(T0 + 85, 'quota atteint'), entry(T0 + 80, 'Pas'), ...stops.slice(0, 8)])
  // Fusionnée de nouveau, elle ne change plus.
  expect(runOf(mergeBoards(copy(mixed.log, T0 + 201, 'sa'), later)).log).toEqual(mixed.log)
  // Les entrées ordinaires de la copie non gardée ne reviennent pas, comme avant.
  expect(runOf(mergeBoards(copy([entry(T0 + 3, 'Ici')], T0 + 201, 'sa'), copy([entry(T0 + 2, 'Là-bas')], T0 + 100, 'sb'))).log).toEqual([entry(T0 + 3, 'Ici')])
})

test('Un arrêt daté après tout ce que disent les deux copies n’est pas repris à la fusion : il resterait en tête', () => {
  const kept = boardOf({ log: [off(T0 + 1)], updatedAt: T0 + 9 })
  const other = (at: number): Board => ({ ...kept, session: 'sb', activeId: null, runs: [{ ...runOf(kept), log: [off(at, 'quota atteint')], updatedAt: T0 + 5 }] })
  expect(runOf(mergeBoards(kept, other(T0 + 9))).log.map(l => l.at)).toEqual([T0 + 9, T0 + 1])
  expect(runOf(mergeBoards(kept, other(T0 + 9_000_000))).log.map(l => l.at)).toEqual([T0 + 1])
})

test('La cause d’une lecture ratée survit à une copie plus récente : la lecture ratée ne rend pas la sienne plus récente', () => {
  const on = switchOnAuto(boardOf(), 'sa', T0 + 1)!.board
  const unread = stopAutoUnread(on, T0 + 4, 'sa', unreadCause('save', 'file'))!
  const newer: Board = { ...on, session: 'sb', activeId: null, runs: [{ ...runOf(on), log: [entry(T0 + 6, 'Ailleurs'), ...runOf(on).log], updatedAt: T0 + 6 }] }
  const merged = runOf(mergeBoards({ ...unread, activeId: null }, newer))
  expect(merged.auto).toMatchObject({ offAt: T0 + 4, offWhy: 'lecture du parcours ratée' })
  expect(merged.log[0]).toEqual(entry(T0 + 6, 'Ailleurs'))
  expect(offs(merged)).toEqual([off(T0 + 4, 'lecture de la mission ratée (à la sauvegarde : fichier illisible)')])
})

test('Un état auto abîmé qui éteint l’auto à la fusion écrit sa cause une fois, le champ nommé, la même dans les deux sens', () => {
  const on = switchOnAuto(boardOf(), 'sa', T0 + 1)!.board
  const damaged = (auto: unknown): Board => ({ ...on, runs: [{ ...runOf(on), auto, updatedAt: T0 + 2 } as Run] })
  for (const [auto, what] of [
    [{ onAt: T0 + 1, onBy: 'sa', offAt: 'hier' }, 'offAt hors forme'],
    [{ onAt: '2026', onBy: 'sa' }, 'onAt hors forme'],
    [{ onAt: '2026', offAt: 'hier' }, 'offAt et onAt hors forme'],
    ['x', 'illisible'],
    [null, 'illisible'],
  ] as const) {
    const text = `${READ} (état de l’auto abîmé : ${what})`
    for (const merged of [mergeBoards(on, damaged(auto)), mergeBoards(damaged(auto), on)]) {
      expect(runOf(merged).auto).toMatchObject({ offWhy: 'lecture du parcours ratée' })
      expect(offs(runOf(merged))).toEqual([{ at: T0 + 1, glyph: '⚡', text, tone: 'info' }])
      // Le fichier encore abîmé relu ensuite, ou une autre discussion qui fait la même fusion : pas d'entrée de plus.
      expect(offs(runOf(mergeBoards(merged, damaged(auto))))).toHaveLength(1)
      expect(offs(runOf(mergeBoards(merged, mergeBoards(on, damaged(auto)))))).toHaveLength(1)
    }
  }
  // Les deux copies au même « éteint à » illisible : la pause lue vient de là, sa cause aussi.
  const off2 = damaged({ onAt: T0 + 1, onBy: 'sa', offAt: 'hier' })
  expect(offs(runOf(mergeBoards(off2, off2))).map(l => l.text)).toEqual([`${READ} (état de l’auto abîmé : offAt hors forme)`])
  // Sans aucun allumage lisible, aucune pause n'est posée : aucune entrée.
  const never = damaged({ onAt: '2026' })
  expect(offs(runOf(mergeBoards(never, never)))).toEqual([])
  // Un allumage futur ramené à maintenant à la relecture, sur un « éteint à » abîmé : la cause reste.
  const ahead = runOf(clampFuture(damaged({ onAt: T0 + 9_000_000, onBy: 'sa', offAt: 'hier' }), T0 + 5))
  expect(ahead.auto).toMatchObject({ onAt: T0 + 5, offAt: T0 + 5, offWhy: 'lecture du parcours ratée' })
  expect(offs(ahead).map(l => l.text)).toEqual([`${READ} (état de l’auto abîmé : offAt hors forme)`])
})

test('Une cause trop longue est coupée, l’entrée tient dans 300 signes et se referme ; sans cause, l’entrée d’avant', () => {
  const on = switchOnAuto(boardOf(), 'sa', T0 + 1)!.board
  const long = runOf(stopActiveAuto(on, 'lecture du parcours ratée', T0 + 2, 'é'.repeat(5_000))!.board)
  expect(long.log[0]!.text).toHaveLength(300)
  expect(long.log[0]!.text.startsWith(`${READ} (éé`)).toBe(true)
  expect(long.log[0]!.text.endsWith('é…)')).toBe(true)
  expect(long.auto!.offWhy).toBe('lecture du parcours ratée')
  expect(runOf(stopActiveAuto(on, 'lecture du parcours ratée', T0 + 2)!.board).log[0]!.text).toBe(READ)
})

test('Un id de groupe hors forme entre dans la cause échappé et borné, quel que soit le signe', () => {
  const lot = applyReport(boardOf(), { tickets: [{ id: 'a1', name: 'Un' }, { id: 'b1', name: 'Deux' }], groups: [{ id: 'A', name: 'Un', tickets: ['a1'] }, { id: 'B', name: 'Deux', tickets: ['b1'] }] }, T0 + 1).board
  const withId = (id: unknown): Run => ({ ...runOf(lot), groups: runOf(lot).groups!.map(g => (g.id === 'A' ? { ...g, id: id as string } : g)) })
  expect(unreadableCause(withId('A'))).toBeNull()
  for (const c of [...Object.values(CORPUS), 'x'.repeat(5_000), null, 42, [], {}]) {
    const cause = unreadableCause(withId(typeof c === 'string' ? `A${c}b` : c))
    expect(cause).toMatch(/^id de groupe hors forme : [\x20-\x7e]+…?$/)
    expect(cause!.length).toBeLessThanOrEqual('id de groupe hors forme : '.length + 60)
  }
})

test('La réponse de l’outil redit la cause de la pause en cours, jamais celle d’une pause d’avant ; sans entrée lisible, la raison seule', () => {
  const on = switchOnAuto(boardOf(), 'sa', T0 + 1)!.board
  const said = (board: Board): string => applyReport(board, { note: 'un pas' }, T0 + 50).text
  const paused = stopAutoUnread(on, T0 + 2, 'sa', unreadCause('poll', 'store'))!
  expect(said(paused)).toContain(' · auto mode paused: lecture de la mission ratée (à la relecture périodique : stockage en échec)')
  const withLog = (log: LogEntry[]): Board => ({ ...paused, runs: [{ ...runOf(paused), log }] })
  // Écrite par une version d'avant, absente, d'une autre raison, ou d'avant le dernier allumage : la raison seule.
  const old = off(T0 - 1, 'lecture de la mission ratée (vieille cause)')
  const lit = entry(T0 + 1, 'Mode auto allumé', '⚡')
  for (const log of [[off(T0 + 2, 'lecture de la mission ratée')], [], [off(T0 + 2, 'quota atteint')], [lit, old], [{ ...lit, text: 'Mode auto repris : questions répondues' }, old], [{ ...old, at: T0 - 60_001 }]]) {
    expect(said(withLog(log))).toMatch(/ · auto mode paused: lecture de la mission ratée(?! \()/)
  }
  // Un arrêt plus récent au journal ne cache pas la cause d'un état abîmé, datée du dernier allumage.
  const damaged = { ...on, runs: [{ ...runOf(on), log: [off(T0 + 5, 'quota atteint'), ...runOf(on).log], auto: { onAt: T0 + 1, onBy: 'sa', offAt: 'hier' }, updatedAt: T0 + 5 } as unknown as Run] }
  expect(said(mergeBoards(damaged, damaged))).toContain('lecture de la mission ratée (état de l’auto abîmé : offAt hors forme)')
  // « Allumé à » en avance sur l'horloge : l'entrée de la pause est d'avant lui, et c'est bien la sienne.
  const early = stopAutoUnread(switchOnAuto(boardOf(), 'sa', T0 + 30_000)!.board, T0 + 2, 'sa', unreadCause('poll', 'file'))!
  expect(said(early)).toContain('lecture de la mission ratée (à la relecture périodique : fichier illisible)')
  // Une entrée retouchée n'ouvre aucune section de la réponse.
  expect(said(withLog([off(T0 + 2, 'lecture de la mission ratée (x · groups: A)')]))).toContain('(x • groups: A)')
  // Une autre pause, ou un auto allumé : rien.
  expect(said(on)).not.toContain('auto mode paused')
  expect(said(stopActiveAuto(on, 'quota atteint', T0 + 2)!.board)).not.toContain('auto mode paused')
})

/** Le journal de la copie d'ici après `times` relectures : à chacune, `read(i)` rend la copie du fichier, fusionnée à celle d'ici. */
const polled = (board: Board, read: (i: number) => Board, times = 12): Run => {
  let local: Board = { ...board, activeId: null }
  for (let i = 0; i < times; i++) local = mergeBoards(local, read(i))
  return runOf(local)
}

test('Un état auto abîmé et futur, relu toutes les 5 s sans être réécrit, n’écrit qu’une entrée : les vrais arrêts restent', () => {
  const on = switchOnAuto(boardOf({ log: [off(T0 - 5, 'quota atteint')] }), 'sa', T0 + 1)!.board
  const file: Board = { ...on, runs: [{ ...runOf(on), auto: { onAt: T0 + 9_000_000, onBy: 'sa', offAt: 'hier' } as unknown as Run['auto'], updatedAt: T0 + 2 }] }
  const here = polled({ ...on, runs: [{ ...runOf(on), auto: undefined, updatedAt: T0 + 2 }] }, i => clampFuture(file, T0 + 100 + i * 5_000))
  expect(offs(here)).toEqual([off(T0 + 2, 'lecture de la mission ratée (état de l’auto abîmé : offAt hors forme)'), off(T0 - 5, 'quota atteint')])
  // Deux discussions qui le lisent à des heures différentes écrivent la même entrée, dite par la réponse de l'outil.
  expect(clampFuture(file, T0 + 700).runs[0]!.log).toEqual(clampFuture(file, T0 + 90_000).runs[0]!.log)
  expect(applyReport({ ...on, runs: [clampFuture(file, T0 + 700).runs[0]!] }, { note: 'un pas' }, T0 + 800).text).toContain('(état de l’auto abîmé : offAt hors forme)')
})

test('Une même pause n’a qu’une entrée dans le journal fusionné : une par discussion ouverte, ou une par relecture d’une copie restée allumée, n’en font pas dix', () => {
  const on = switchOnAuto(boardOf({ log: [off(T0 - 5, 'quota atteint')] }), 'sa', T0 + 1)!.board
  const stopped = (at: number, moment: 'import' | 'poll' | 'save'): Board => stopAutoUnread(on, at, 'sa', unreadCause(moment, 'file'))!
  // Le versement de l'ancien stockage refusé à l'écriture : la même copie allumée s'éteint de nouveau à chaque relecture.
  const imported = polled(on, i => stopped(T0 + 100 + i * 5_000, 'import'))
  expect(offs(imported)).toEqual([off(T0 + 100, 'lecture de la mission ratée (au versement de l’ancien stockage : fichier illisible)'), off(T0 - 5, 'quota atteint')])
  // Douze discussions, chacune à son heure et à son moment.
  const many = polled(stopped(T0 + 50, 'save'), i => ({ ...stopped(T0 + 40 + i, 'poll'), session: `s${i}` }))
  expect(offs(many)).toEqual([off(T0 + 50, 'lecture de la mission ratée (à la sauvegarde : fichier illisible)'), off(T0 - 5, 'quota atteint')])
  // Une copie d'une version d'avant ne nomme pas la cause : celle qui la nomme est reprise.
  const bare = stopAutoUnread(on, T0 + 50, 'sa')!
  expect(offs(runOf(mergeBoards({ ...bare, activeId: null }, stopped(T0 + 60, 'poll'))))).toHaveLength(3)
})

test('Deux pauses de deux allumages gardent chacune son entrée, comme deux pauses qu’aucun journal ne permet de dire la même', () => {
  const read1 = off(T0 + 10, 'lecture de la mission ratée (au chargement : fichier illisible)')
  const read2 = off(T0 + 30, 'lecture de la mission ratée (à la sauvegarde : fichier illisible)')
  const base = boardOf()
  const copy = (log: LogEntry[], updatedAt: number, auto?: Run['auto']): Board => ({ ...base, activeId: null, runs: [{ ...runOf(base), log, updatedAt, ...(auto ? { auto } : {}) }] })
  const both = [read2, read1]
  // L'allumage entre les deux est au journal d'une des copies, ou seulement dans l'état de l'auto.
  const lit = entry(T0 + 20, 'Mode auto allumé', '⚡')
  for (const [a, b] of [[copy([read2, lit], T0 + 40), copy([read1], T0 + 35)], [copy([read2], T0 + 40), copy([lit, read1], T0 + 35)], [copy([read2], T0 + 40, { onAt: T0 + 20, onBy: 'sa', offAt: T0 + 30 }), copy([read1], T0 + 35)]] as const) {
    expect(offs(runOf(mergeBoards(a, b)))).toEqual(both)
    expect(offs(runOf(mergeBoards(b, a)))).toEqual(both)
  }
  // Journaux au plafond, plus aucune entrée d'alors : un allumage a pu en sortir, les deux restent.
  const later = Array.from({ length: 80 }, (_, i) => entry(T0 + 200 - i, `Pas ${i}`))
  expect(offs(runOf(mergeBoards(copy([...later, read2], T0 + 300), copy([...later, read1], T0 + 290))))).toEqual(both)
  // Une entrée d'avant la première prouve qu'aucun allumage n'est sorti du journal : la même pause.
  const known = [...later.slice(1), entry(T0 + 5, 'Avant')]
  expect(offs(runOf(mergeBoards(copy([...known, read2], T0 + 300), copy([...known, read1], T0 + 290))))).toEqual([read2])
  // Une copie en retard, sous le plafond, n'a jamais reçu l'allumage écrit ailleurs : son silence ne prouve rien.
  const recent = copy([...later, read1], T0 + 300)
  const late = copy([read2, entry(T0 + 5, 'Avant')], T0 + 6)
  expect(offs(runOf(mergeBoards(recent, late)))).toEqual(both)
  expect(offs(runOf(mergeBoards(late, recent)))).toEqual(both)
})

test('Entre plusieurs lectures ratées d’une même pause dans l’autre copie, la première en date reste : celle qui a éteint l’auto', () => {
  const first = off(T0 + 10, 'lecture de la mission ratée (au chargement : fichier illisible)')
  const second = off(T0 + 30, 'lecture de la mission ratée (à la sauvegarde : fichier illisible)')
  const base = boardOf()
  const copy = (log: LogEntry[], updatedAt: number): Board => ({ ...base, activeId: null, runs: [{ ...runOf(base), log, updatedAt }] })
  const seen = entry(T0 + 5, 'Avant')
  expect(offs(runOf(mergeBoards(copy([seen], T0 + 50), copy([second, first, seen], T0 + 40))))).toEqual([first])
})

test('Une copie recoupée à 80 lignes en tout par une version d’avant ne prouve pas la même pause : son allumage a pu en sortir', () => {
  const read1 = off(T0 + 10, 'lecture de la mission ratée (au chargement : fichier illisible)')
  const read2 = off(T0 + 30, 'lecture de la mission ratée (à la sauvegarde : fichier illisible)')
  const base = boardOf()
  const steps = Array.from({ length: 79 }, (_, i) => entry(T0 + 110 - i, `Pas ${i}`))
  const cut: Board = { ...base, activeId: null, runs: [{ ...runOf(base), log: [...steps, read2], updatedAt: T0 + 110, auto: { onAt: T0 + 100, onBy: 'sa' } }] }
  const late: Board = { ...base, activeId: null, runs: [{ ...runOf(base), log: [read1], updatedAt: T0 + 9 }] }
  expect(offs(runOf(mergeBoards(cut, late)))).toEqual([read2, read1])
  expect(offs(runOf(mergeBoards(late, cut)))).toEqual([read2, read1])
})

test('Une lecture ratée datée dans le futur au journal gardé n’empêche pas de reprendre celle de la pause en cours', () => {
  const ahead = off(T0 + 3_600_000, 'lecture de la mission ratée (au chargement : fichier illisible)')
  const now = off(T0 + 600_000, 'lecture de la mission ratée (à la sauvegarde : fichier illisible)')
  const base = boardOf()
  const auto = { onAt: T0 + 300_000, onBy: 'sa' }
  const kept: Board = { ...base, activeId: null, runs: [{ ...runOf(base), log: [entry(T0 + 300_000, 'Mode auto allumé', '⚡'), ahead], updatedAt: T0 + 610_000, auto }] }
  const other: Board = { ...kept, runs: [{ ...runOf(kept), log: [now, ...runOf(kept).log], updatedAt: T0 + 300_000, auto: { ...auto, offAt: T0 + 600_000, offWhy: 'lecture du parcours ratée' } }] }
  expect(offs(runOf(mergeBoards(kept, other)))).toContain(now)
  expect(applyReport({ ...mergeBoards(kept, other), activeId: runOf(kept).id }, { note: 'un pas' }, T0 + 620_000).text).toContain('(à la sauvegarde : fichier illisible)')
})

test('Un état auto abîmé dont la dernière activité est future elle aussi n’écrit qu’une entrée, à mesure que l’heure rattrape le journal', () => {
  const real = Array.from({ length: 10 }, (_, i) => off(T0 - i, 'quota atteint'))
  const ahead = Array.from({ length: 15 }, (_, i) => entry(T0 + 1_500_000 - i * 60_000, `Pas ${i}`))
  const base = boardOf({ log: [...ahead, ...real], updatedAt: T0 + 3_600_000, auto: { onAt: T0 + 3_500_000, onBy: 'sa', offAt: 'hier' } as unknown as Run['auto'] })
  const here = polled({ ...base, runs: [{ ...runOf(base), auto: undefined, log: [...real], updatedAt: T0 }] }, i => clampFuture(base, T0 + 660_000 + i * 70_000))
  const damaged = offs(here).filter(l => l.text.includes('état de l’auto abîmé'))
  expect(damaged).toHaveLength(1)
  expect(offs(here).filter(l => l.text.includes('quota atteint'))).toHaveLength(9)
})

test('La réponse de l’outil dit la cause d’un état abîmé et futur même quand l’allumage est sorti du journal', () => {
  const steps = Array.from({ length: 80 }, (_, i) => entry(T0 + 100 - i, `Pas ${i}`))
  const file = boardOf({ log: steps, updatedAt: T0 + 100, auto: { onAt: T0 + 9_000_000, onBy: 'sa', offAt: 'hier' } as unknown as Run['auto'] })
  const said = (board: Board): string => applyReport(board, { note: 'un pas' }, T0 + 300_001).text
  const read = clampFuture(file, T0 + 300_000)
  expect(said(read)).toContain('lecture de la mission ratée (état de l’auto abîmé : offAt hors forme)')
  // Un autre arrêt l'a suivie : elle n'est plus celle de la pause en cours, la raison seule.
  const after: Board = { ...read, runs: [{ ...runOf(read), log: [off(T0 + 200, 'quota atteint'), ...runOf(read).log] }] }
  expect(said(after)).toMatch(/ · auto mode paused: lecture de la mission ratée(?! \()/)
})

test('Une entrée abîmée ou un journal qui n’est pas une liste ne fait lever ni la lecture d’une mission future, ni la fusion d’une mission archivée', () => {
  for (const log of [[null, 'x', entry(T0 + 1, 'Pas')], 'x', undefined]) {
    const bad = boardOf({ log: log as unknown as LogEntry[], updatedAt: T0 + 9_000_000 })
    expect(runOf(clampFuture(bad, T0 + 5)).updatedAt).toBe(Array.isArray(log) ? T0 + 1 : runOf(bad).startedAt)
    const archived: Board = { ...bad, activeId: null, runs: [{ ...runOf(bad), status: 'done', archivedAt: T0 + 9, updatedAt: T0 + 9 }] }
    const elsewhere: Board = { ...bad, session: 'sb', runs: [{ ...runOf(bad), status: 'active', owner: 'sb', updatedAt: T0 + 8 }] }
    expect(mergeBoards(archived, elsewhere).runs).toHaveLength(1)
    expect(mergeBoards(elsewhere, archived).runs).toHaveLength(1)
  }
})

test('Un arrêt repris d’une autre copie ne compte pas comme une activité d’ici : la mission reprise ailleurs n’est pas archivée sous elle', () => {
  const base = boardOf({ log: [entry(T0 + 1, 'Pas')], updatedAt: T0 + 1 })
  const adopted = off(T0 + 5_000, 'lecture de la mission ratée (à la sauvegarde : fichier illisible)')
  const elsewhere: Board = { ...base, session: 'sb', runs: [{ ...runOf(base), status: 'active', owner: 'sb', updatedAt: T0 + 3_000 }] }
  for (const log of [[entry(T0 + 1, 'Pas')], [adopted, entry(T0 + 1, 'Pas')]]) {
    const archived: Board = { ...base, activeId: null, runs: [{ ...runOf(base), status: 'paused', owner: undefined, log, archivedAt: T0 + 9_000, updatedAt: T0 + 9_000 }] }
    const merged = runOf(mergeBoards(archived, elsewhere))
    expect([merged.status, merged.owner, merged.archivedAt]).toEqual(['active', 'sb', undefined])
  }
  // Une dernière activité future ne se ramène pas non plus à la date d'un tel arrêt.
  const ahead = boardOf({ log: [adopted, entry(T0 + 1, 'Pas')], updatedAt: T0 + 9_000_000 })
  expect(runOf(clampFuture(ahead, T0 + 6_000)).updatedAt).toBe(T0 + 1)
})

test('Un clic sur un état abîmé, avant toute fusion, garde la cause de la pause qu’il valait', () => {
  const on = switchOnAuto(boardOf(), 'sa', T0 + 1)!.board
  const damaged: Board = { ...on, runs: [{ ...runOf(on), auto: { onAt: T0 + 1, onBy: 'sa', offAt: 'hier' } as unknown as Run['auto'] }] }
  const text = `${READ} (état de l’auto abîmé : offAt hors forme)`
  expect(offs(runOf(switchOffAuto(damaged, T0 + 5)!.board)).map(l => l.text)).toEqual(['Mode auto éteint : coupé par toi', text])
  expect(offs(runOf(switchOnAuto(damaged, 'sa', T0 + 6)!.board)).map(l => l.text)).toEqual([text])
})

test('Rien à reprendre ni à couper : le journal est rendu tel quel', () => {
  const kept = [entry(T0 + 2, 'Pas'), off(T0 + 1)]
  expect(withAutoOffs(kept, [off(T0 + 1)])).toBe(kept)
  expect(capLog(kept)).toEqual(kept)
})
