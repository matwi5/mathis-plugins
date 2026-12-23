// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { activeRun } from '../hooks/basics.ts'
import { neutralInPrompt, plainArgs } from '../hooks/closing.ts'
import { launchKey, type LaunchRecord } from '../hooks/launch.ts'
import { emptyBoard, newRun } from '../hooks/model.ts'
import { awaitNumber, claimNumber, discussionNamedKey, discussionNumberedKey, numberPendingKey, numberedTitle, shellSafeTitle } from '../hooks/named-mark.ts'
import { discussionTitleKey } from '../hooks/register.tsx'
import type { Board, Run } from '../types'
import { TOOL, isBoardFile, settle, start, stored, world, writeBoard } from './monde-coordination.ts'
import { numberTable, putTable } from './table-numeros.ts'

// « M51 » devant le titre d'une discussion que flow-board a nommée : une seule fois, au message d'après.
// Invariant, fixé avec la personne : « Une discussion que flow-board a nommée n'est jamais renommée par flow-board,
// sauf une seule fois pour mettre le numéro court de sa mission devant le titre qu'il lui a donné, sans rien y changer
// d'autre, et jamais si la personne l'a renommée entre-temps ; la marque qui retient ce nom n'est jamais effacée ni
// réécrite avec un autre titre par flow-board. »

const S = 'session-A'
const MARK = discussionNamedKey(S)
const NUMBERED = discussionNumberedKey(S)
const PENDING = numberPendingKey(S)
const NAMING = discussionTitleKey(S)
const KEEPS = 'this discussion keeps its name'
const NAME = (title: string) => `name this discussion ${JSON.stringify(title)}`

// ─── Le module : la clé, la décision, le jugement ─────────────────────────

/** Un magasin en mémoire ; `refuse` fait lever un appel (« get », « set », « delete ») sur une clé. */
const shelf = (mem: Record<string, unknown> = {}, refuse: (op: string, key: string) => boolean = () => false) => {
  const step = async (op: string, key: string) => {
    for (let i = 0; i < 3; i++) await Promise.resolve()
    if (refuse(op, key)) throw new Error('EIO')
  }
  return {
    mem,
    $: {
      store: {
        get: async (key: string) => (await step('get', key), mem[key]),
        set: async (key: string, value: unknown) => (await step('set', key), void (mem[key] = JSON.parse(JSON.stringify(value)))),
        delete: async (key: string) => (await step('delete', key), void delete mem[key]),
      },
    },
  }
}
const mission = (over: Record<string, unknown> = {}): Run => ({ ...newRun('implement', 1_000, 'Export CSV'), id: 'run-1', isTitled: true, status: 'active', owner: S, bornIn: S, shortNumber: { n: 51, at: 2_000 }, ...over }) as Run
const boardOf = (run: Run, over: Partial<Board> = {}): Board => ({ ...emptyBoard('', 'p'), session: S, deleted: [], runs: [run], activeId: run.id, ...over })

test('la clé « numéro déjà mis » s’écrit une fois : présente (même hors forme), illisible ou refusée, elle ne se pose pas', async () => {
  const { mem, $ } = shelf()
  expect(await Promise.all([claimNumber($, S, 51, 1), claimNumber($, S, 7, 2)])).toEqual([true, false])
  expect(mem[NUMBERED]).toEqual({ n: 51, at: 1 })
  expect(await claimNumber($, S, 51, 3)).toBe(false)
  expect(mem[NUMBERED]).toEqual({ n: 51, at: 1 })
  for (const kept of [42, null, '', {}]) {
    const odd = shelf({ [NUMBERED]: kept })
    expect(await claimNumber(odd.$, S, 51, 1), String(kept)).toBe(false)
    expect(odd.mem[NUMBERED]).toEqual(kept)
  }
  for (const op of ['get', 'set']) {
    const broken = shelf({}, o => o === op)
    expect(await claimNumber(broken.$, S, 51, 1), op).toBe(false)
    expect(broken.mem).toEqual({})
  }
  // Ni un numéro hors forme, ni une discussion sans id.
  for (const n of [0, 1.5, 100_000, Number.NaN]) expect(await claimNumber(shelf().$, S, n, 1), String(n)).toBe(false)
  expect(await claimNumber(shelf().$, '', 51, 1)).toBe(false)
})

test('l’ajout se met en attente avec le numéro et le titre de la marque, la clé posée d’abord ; la marque ne change pas', async () => {
  const { mem, $ } = shelf({ [MARK]: { title: 'Export CSV', at: 1 } })
  const run = mission()
  await awaitNumber($, boardOf(run), run, S, 5)
  expect(mem).toEqual({ [MARK]: { title: 'Export CSV', at: 1 }, [NUMBERED]: { n: 51, at: 5 }, [PENDING]: { n: 51, title: 'Export CSV' } })
  // Une autre discussion à l'écran que celle de la marque (après un /clear ou un /resume), ou aucun id : rien ne s'écrit.
  for (const here of ['session-C', '']) {
    const cleared = shelf({ [MARK]: { title: 'Export CSV', at: 1 } })
    await awaitNumber(cleared.$, boardOf(run), run, here, 5)
    expect(cleared.mem, here).toEqual({ [MARK]: { title: 'Export CSV', at: 1 } })
  }
})

test('un titre coupé à 70 signes : la personne qui le rallonge garde le sien ; la forme de l’app, plus longue, prend le numéro', async () => {
  // Un titre de mission est coupé à 70 signes, « … » compris ; l'app écrit ce signe en trois points, et change les guillemets.
  const cut = `Refonte du panneau « Coordination » du COO et de la vue des missions${' '}…`
  expect(cut).toHaveLength(70)
  const judged = async (seen: string) => {
    const { mem, $ } = shelf({ [MARK]: { title: cut, at: 1 } })
    const run = mission({ title: cut })
    await awaitNumber($, boardOf(run), run, S, 5)
    expect(mem[PENDING]).toEqual({ n: 51, title: cut })
    return numberedTitle($, S, seen)
  }
  expect(await judged(cut)).toBe(`M51 ${cut}`)
  const inApp = neutralInPrompt(cut)
  expect(inApp.length).toBeGreaterThan(70)
  expect(await judged(inApp)).toBe(`M51 ${inApp}`)
  for (const longer of [`${cut.slice(0, 69)}déjà livrées hier`, `${cut} bis`, `${cut.slice(0, 69)}x`]) expect(await judged(longer), longer).toBeUndefined()
})

test('l’ajout ne se décide pas hors de ses conditions : rien n’est écrit', async () => {
  const kept = { title: 'Export CSV', at: 1 }
  const cases: [string, Record<string, unknown>, Run, Partial<Board>?][] = [
    ['mission née ailleurs', { [MARK]: kept }, mission({ bornIn: 'session-B' })],
    ['mission sans discussion de naissance', { [MARK]: kept }, mission({ bornIn: undefined })],
    ['worker', { [MARK]: kept }, mission(), { delegate: { run: 'run-9', at: 1 } as Board['delegate'] }],
    ['worker déjà demandé', { [MARK]: kept }, mission({ linkedAt: 3_000 })],
    ['mission sans numéro noté', { [MARK]: kept }, mission({ shortNumber: undefined })],
    ['numéro noté hors forme', { [MARK]: kept }, mission({ shortNumber: { n: 'M51', at: 2_000 } })],
    ['mission renommée avant son numéro', { [MARK]: kept }, mission({ title: 'Export CSV et JSON' })],
    ['marque absente', {}, mission()],
    ['marque hors forme', { [MARK]: 42 }, mission()],
    ['marque sans titre', { [MARK]: { at: 1 } }, mission()],
    ['clé présente', { [MARK]: kept, [NUMBERED]: { n: 7, at: 1 } }, mission()],
    ['clé hors forme', { [MARK]: kept, [NUMBERED]: 0 }, mission()],
  ]
  for (const [name, mem, run, over] of cases) {
    const before = JSON.stringify(mem)
    const s = shelf(mem)
    await awaitNumber(s.$, boardOf(run, over), run, S, 5)
    expect(JSON.stringify(s.mem), name).toBe(before)
  }
  // Une lecture qui lève, ou la clé qui ne s'écrit pas : rien n'attend.
  for (const [op, key] of [['get', MARK], ['get', NUMBERED], ['set', NUMBERED]] as const) {
    const s = shelf({ [MARK]: kept }, (o, k) => o === op && k === key)
    await awaitNumber(s.$, boardOf(mission()), mission(), S, 5)
    expect(s.mem, `${op} ${key}`).toEqual({ [MARK]: kept })
  }
  // L'attente qui ne s'écrit pas : la clé reste, l'ajout n'est pas retenté.
  const lost = shelf({ [MARK]: kept }, (o, k) => o === 'set' && k === PENDING)
  await awaitNumber(lost.$, boardOf(mission()), mission(), S, 5)
  expect(lost.mem).toEqual({ [MARK]: kept, [NUMBERED]: { n: 51, at: 5 } })
})

test('le titre du moment juge seul : une des trois formes du titre de la marque prend « M51 » devant ; tout autre titre, rien ; l’attente part dans les deux cas', async () => {
  const title = 'Export «CSV» de l’équipe'
  const judged = async (seen: string) => {
    const { mem, $ } = shelf({ [PENDING]: { n: 51, title } })
    const out = await numberedTitle($, S, seen)
    expect(mem, seen).toEqual({})
    return out
  }
  for (const form of [title, 'Export “CSV” de l’équipe', shellSafeTitle(title)]) expect(await judged(form), form).toBe(`M51 ${form}`)
  for (const seen of ['Titre de la personne', `${title} bis`, `Mon ${title}`, 'Export', `M51 ${title}`, `M7 ${title}`, `M99999 ${title}`]) expect(await judged(seen), seen).toBeUndefined()
  // Un premier nommage qui n'est pas ce titre (celui d'une autre mission) ne prend jamais ce numéro ; il part seul.
  const other = shelf({ [PENDING]: { n: 51, title } })
  expect(await numberedTitle(other.$, S, 'Session tools start', 'Refonte')).toBeUndefined()
  expect(other.mem).toEqual({})
  expect(await numberedTitle(shelf({ [PENDING]: { n: 51, title } }).$, S, 'Session tools start', title)).toBe(`M51 ${title}`)
  // La forme que `/rename` pose : sans signe invisible (un émoji composé), les guillemets gardés.
  const emoji = '⚙\uFE0F Export « CSV »'
  const renamed = shelf({ [PENDING]: { n: 51, title: emoji } })
  expect(plainArgs(emoji)).not.toBe(emoji)
  expect(await numberedTitle(renamed.$, S, plainArgs(emoji))).toBe(`M51 ${plainArgs(emoji)}`)
  // Un titre de mission qui commence lui-même par « M », des chiffres et une espace ne prend pas un second numéro.
  const own = shelf({ [PENDING]: { n: 51, title: 'M2 et mémoire' } })
  expect(await numberedTitle(own.$, S, 'M2 et mémoire')).toBeUndefined()
  expect(own.mem).toEqual({})
})

test('sans titre du moment, rien ne se juge et l’attente reste ; hors forme, elle part sans rien rendre ; illisible, elle reste', async () => {
  const waiting = shelf({ [PENDING]: { n: 51, title: 'Export CSV' } })
  expect(await numberedTitle(waiting.$, S, '')).toBeUndefined()
  expect(waiting.mem[PENDING]).toEqual({ n: 51, title: 'Export CSV' })
  for (const odd of [42, 'Export CSV', null, { n: 0, title: 'Export CSV' }, { n: '51', title: 'Export CSV' }, { n: 51 }, { n: 51, title: '' }, { n: 51, title: 7 }]) {
    const s = shelf({ [PENDING]: odd })
    expect(await numberedTitle(s.$, S, 'Export CSV'), JSON.stringify(odd)).toBeUndefined()
    expect(s.mem, JSON.stringify(odd)).toEqual({})
  }
  const unread = shelf({ [PENDING]: { n: 51, title: 'Export CSV' } }, op => op === 'get')
  expect(await numberedTitle(unread.$, S, 'Export CSV')).toBeUndefined()
  expect(unread.mem[PENDING]).toEqual({ n: 51, title: 'Export CSV' })
})

test('une attente qui ne s’efface pas ne rend rien : le numéro ne part qu’une fois l’attente effacée, puis plus jamais', async () => {
  let isRefused = true
  const { mem, $ } = shelf({ [PENDING]: { n: 51, title: 'Export CSV' } }, op => isRefused && op === 'delete')
  expect(await numberedTitle($, S, 'Export CSV')).toBeUndefined()
  expect(mem[PENDING]).toEqual({ n: 51, title: 'Export CSV' })
  isRefused = false
  expect(await numberedTitle($, S, 'Export CSV')).toBe('M51 Export CSV')
  // La personne ôte le numéro : il ne revient pas.
  expect(await numberedTitle($, S, 'Export CSV')).toBeUndefined()
})

// ─── Le mod ───────────────────────────────────────────────────────────────

const prompt = ($: any, session_title?: string, session_id = S) =>
  $.classic.UserPromptSubmit({ session_id, transcript_path: '/t/session-A.jsonl', cwd: '/p', hook_event_name: 'UserPromptSubmit', prompt: 'x', ...(session_title ? { session_title } : {}) })
const resumed = ($: any, source: string, session_title?: string, session_id = S) =>
  ($ as any).classic.SessionStart({ session_id, transcript_path: '/t/session-A.jsonl', cwd: '/p', hook_event_name: 'SessionStart', source, ...(session_title ? { session_title } : {}) })

/** Une discussion neuve, prête à porter une mission. */
const opened = async (on: any, now: number) => {
  const clock = mock.clock(on, { now })
  const w = world(on)
  on('classic.UserPromptSubmit', () => ({}))
  const call = async ($: any, input: Record<string, unknown>): Promise<string> => {
    const out = $.tool.call({ tool: TOOL, ...input } as any)
    await settle(clock, 2)
    return String(((await out) as any).result)
  }
  return { clock, w, call }
}
const active = (w: any): Run => activeRun(stored(w))!
/** Le COO donne ce numéro à la mission portée ici. */
const give = (w: any, n = 51) => putTable(w, numberTable([{ run: active(w).id, n }]))

/** La mission ouverte et titrée ici, sa discussion nommée, puis son numéro noté à l'appel suivant : l'ajout attend. */
const waiting = async ($: any, on: any, now: number, title = 'Export CSV') => {
  const o = await opened(on, now)
  await start($)
  await o.call($, { open: { title } })
  give(o.w)
  await o.call($, { note: 'un pas' })
  expect(active(o.w).shortNumber?.n).toBe(51)
  return o
}

test('le numéro noté dans le tour même du premier nommage : au message suivant, la discussion passe de « <titre> » à « M51 <titre> », une seule fois', { timeoutMs: 20000 }, async ($, on) => {
  const { w, call } = await waiting($, on, 430_000_000)
  expect(w.mem[MARK]).toEqual({ title: 'Export CSV', at: expect.any(Number) })
  expect(w.mem[NUMBERED]).toEqual({ n: 51, at: expect.any(Number) })
  expect(w.mem[PENDING]).toEqual({ n: 51, title: 'Export CSV' })
  const mark = JSON.stringify(w.mem[MARK])
  const key = JSON.stringify(w.mem[NUMBERED])
  // Claude (ou /rename) a déjà nommé la discussion : le titre du premier nommage ne repart pas, le numéro part seul.
  expect((await prompt($, 'Export CSV')).sessionTitle).toBe('M51 Export CSV')
  expect(w.mem[PENDING]).toBeUndefined()
  expect(w.mem[NAMING]).toBeUndefined()
  expect((await prompt($, 'M51 Export CSV')).sessionTitle).toBeUndefined()
  // Ni un appel de plus, ni un renommage de la mission, ni une table repartie à neuf ne le remettent, même ôté à la main.
  putTable(w, numberTable([{ run: active(w).id, n: 3 }]))
  await call($, { note: 'un autre' })
  await call($, { fix: { title: 'Export CSV corrigé' } })
  expect(w.mem[PENDING]).toBeUndefined()
  expect((await prompt($, 'Export CSV')).sessionTitle).toBeUndefined()
  expect(JSON.stringify(w.mem[MARK])).toBe(mark)
  expect(JSON.stringify(w.mem[NUMBERED])).toBe(key)
})

test('dans l’app, le titre du premier nommage attend encore : un seul titre part, « M51 <titre> », avec ou sans titre du moment', { timeoutMs: 20000 }, async ($, on) => {
  const { w } = await waiting($, on, 431_000_000)
  expect(w.mem[NAMING]).toBe('Export CSV')
  expect((await prompt($, 'Session tools start')).sessionTitle).toBe('M51 Export CSV')
  expect(w.mem[NAMING]).toBeUndefined()
  expect(w.mem[PENDING]).toBeUndefined()
  expect((await prompt($, 'M51 Export CSV')).sessionTitle).toBeUndefined()
})

test('un événement sans titre envoie le premier nommage avec son numéro, mais ne juge rien quand seul l’ajout attend', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, call } = await opened(on, 432_000_000)
  await start($)
  await call($, { open: { title: 'Export CSV' } })
  expect((await prompt($)).sessionTitle).toBe('Export CSV')
  give(w)
  await call($, { note: 'un pas' })
  await settle(clock, 1)
  expect((await prompt($)).sessionTitle).toBeUndefined()
  expect(w.mem[PENDING]).toEqual({ n: 51, title: 'Export CSV' })
  expect((await prompt($, 'Export CSV')).sessionTitle).toBe('M51 Export CSV')
})

test('un événement sans titre, le premier nommage encore en attente : « M51 <titre> » part d’un coup', { timeoutMs: 20000 }, async ($, on) => {
  const { w } = await waiting($, on, 433_000_000)
  expect((await prompt($)).sessionTitle).toBe('M51 Export CSV')
  expect(w.mem[PENDING]).toBeUndefined()
})

test('la personne renomme la discussion entre la décision et le message suivant : son titre reste, et l’ajout n’est pas retenté', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, call } = await opened(on, 434_000_000)
  await start($)
  await call($, { open: { title: 'Export CSV' } })
  await prompt($, 'Session tools start')
  give(w)
  await call($, { note: 'un pas' })
  expect(w.mem[PENDING]).toBeDefined()
  expect((await prompt($, 'Mon export à moi')).sessionTitle).toBeUndefined()
  expect(w.mem[PENDING]).toBeUndefined()
  await settle(clock, 2)
  // Revenue au titre de flow-board, elle ne prend toujours pas le numéro.
  expect((await prompt($, 'Export CSV')).sessionTitle).toBeUndefined()
  expect(w.mem[MARK]).toEqual({ title: 'Export CSV', at: expect.any(Number) })
})

test('après /reload-plugins, l’attente se relit dans le magasin : l’ajout part au message suivant', { timeoutMs: 20000 }, async ($, on) => {
  // Un processus neuf du mod, qui ne trouve que ce que le magasin garde.
  const { clock, w } = await opened(on, 435_000_000)
  Object.assign(w.mem, { [MARK]: { title: 'Export CSV', at: 1 }, [NUMBERED]: { n: 51, at: 2 }, [PENDING]: { n: 51, title: 'Export CSV' } })
  await start($)
  await settle(clock, 6)
  expect((await prompt($, 'Export CSV')).sessionTitle).toBe('M51 Export CSV')
  expect(w.mem[PENDING]).toBeUndefined()
  expect(w.mem[NUMBERED]).toEqual({ n: 51, at: 2 })
})

test('à la reprise de la discussion, l’ajout se juge de même sur le titre qu’elle porte', { timeoutMs: 20000 }, async ($, on) => {
  const { w } = await waiting($, on, 436_000_000)
  await prompt($, 'Session tools start')
  w.mem[PENDING] = { n: 51, title: 'Export CSV' }
  expect((await resumed($, 'resume', 'Export CSV'))?.sessionTitle).toBe('M51 Export CSV')
  expect(w.mem[PENDING]).toBeUndefined()
})

test('un /resume vers une autre discussion, dans le même processus : ni le numéro ni le premier nommage de la première ne la touchent, ni ne se perdent', { timeoutMs: 20000 }, async ($, on) => {
  const { w } = await waiting($, on, 436_500_000)
  for (const seen of ['Refonte', 'Export CSV']) {
    expect((await resumed($, 'resume', seen, 'session-B'))?.sessionTitle, seen).toBeUndefined()
    expect((await prompt($, seen, 'session-B')).sessionTitle, seen).toBeUndefined()
  }
  expect(w.mem[NAMING]).toBe('Export CSV')
  expect(w.mem[PENDING]).toEqual({ n: 51, title: 'Export CSV' })
  expect((await resumed($, 'resume', 'Session tools start'))?.sessionTitle).toBe('M51 Export CSV')
})

test('l’événement d’après une compaction ne consomme rien, ni le numéro ni le premier nommage : le moteur ignore son titre, tout part au message suivant', { timeoutMs: 20000 }, async ($, on) => {
  const { w } = await waiting($, on, 437_000_000)
  for (const source of ['compact', 'fork', 'une source inconnue']) {
    expect((await resumed($, source, 'Export CSV'))?.sessionTitle, source).toBeUndefined()
    expect(w.mem[NAMING], source).toBe('Export CSV')
    expect(w.mem[PENDING], source).toEqual({ n: 51, title: 'Export CSV' })
  }
  expect((await prompt($, 'Session tools start')).sessionTitle).toBe('M51 Export CSV')
})

test('le titre et le numéro dans le même appel : l’ajout se décide une fois le nom posé, et part au message suivant', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, call } = await opened(on, 437_800_000)
  writeBoard(w, b => ({ ...b, runs: [{ ...newRun('implement', 437_000_000), id: 'run-1', bornIn: S, status: 'paused' } as Run] }))
  await start($)
  await settle(clock, 2)
  putTable(w, numberTable([{ run: 'run-1', n: 51 }]))
  expect(await call($, { resume: 'run-1', title: 'Export CSV' })).toContain(NAME('Export CSV'))
  expect(active(w).shortNumber?.n).toBe(51)
  expect(w.mem[MARK]).toEqual({ title: 'Export CSV', at: expect.any(Number) })
  expect(w.mem[PENDING]).toEqual({ n: 51, title: 'Export CSV' })
  expect((await prompt($, 'Export CSV')).sessionTitle).toBe('M51 Export CSV')
})

test('premier nommage d’une mission déjà numérotée : « M51 <titre> » d’emblée, la marque sans numéro, la clé posée, rien d’autre n’attend', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, call } = await opened(on, 438_000_000)
  const untitled = { ...newRun('implement', 437_000_000), id: 'run-1', bornIn: S, status: 'paused', shortNumber: { n: 51, at: 437_500_000 } } as Run
  writeBoard(w, b => ({ ...b, runs: [untitled] }))
  await start($)
  await settle(clock, 2)
  const text = await call($, { resume: 'run-1', title: 'Export CSV' })
  expect(text).toContain(NAME('M51 Export CSV'))
  expect(text).not.toContain(NAME('Export CSV'))
  expect(w.mem[MARK]).toEqual({ title: 'Export CSV', at: expect.any(Number) })
  expect(w.mem[NUMBERED]).toEqual({ n: 51, at: expect.any(Number) })
  expect(w.mem[NAMING]).toBe('M51 Export CSV')
  expect(w.mem[PENDING]).toBeUndefined()
  expect((await prompt($, 'Session tools start')).sessionTitle).toBe('M51 Export CSV')
  expect((await prompt($, 'M51 Export CSV')).sessionTitle).toBeUndefined()
})

test('premier nommage d’une mission déjà numérotée, le nom refusé au moment de l’écrire : la réponse ne demande aucun titre, et la clé reste à poser', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, call } = await opened(on, 438_500_000)
  const untitled = { ...newRun('implement', 437_000_000), id: 'run-1', bornIn: S, status: 'paused', shortNumber: { n: 51, at: 437_500_000 } } as Run
  writeBoard(w, b => ({ ...b, runs: [untitled] }))
  await start($)
  await settle(clock, 2)
  let reads = 0
  w.probe.refuseRead = key => key === MARK && ++reads === 2
  const text = await call($, { resume: 'run-1', title: 'Export CSV' })
  expect(reads).toBeGreaterThanOrEqual(2)
  expect(text).toContain(KEEPS)
  expect(text).not.toContain('name this discussion')
  expect(w.mem[NAMING]).toBeUndefined()
  expect(w.mem[NUMBERED]).toBeUndefined()
})

test('premier nommage d’une mission déjà numérotée, la clé qui ne se pose pas : la discussion prend le titre sans numéro, et la réponse le dit', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, call } = await opened(on, 439_000_000)
  const untitled = { ...newRun('implement', 438_000_000), id: 'run-1', bornIn: S, status: 'paused', shortNumber: { n: 51, at: 438_500_000 } } as Run
  writeBoard(w, b => ({ ...b, runs: [untitled] }))
  await start($)
  await settle(clock, 2)
  w.probe.refuseStore = key => key === NUMBERED
  const text = await call($, { resume: 'run-1', title: 'Export CSV' })
  expect(text).toContain(NAME('Export CSV'))
  expect(text).not.toContain('M51')
  expect(w.mem[NAMING]).toBe('Export CSV')
  expect(w.mem[MARK]).toEqual({ title: 'Export CSV', at: expect.any(Number) })
  expect(w.mem[NUMBERED]).toBeUndefined()
  expect(w.mem[PENDING]).toBeUndefined()
})

test('un worker demandé entre la décision et le message suivant n’annule pas l’ajout', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, call } = await waiting($, on, 440_000_000)
  await prompt($, 'Session tools start')
  w.mem[PENDING] = { n: 51, title: 'Export CSV' }
  await call($, { tickets: [{ id: 'a1', name: 'Un' }, { id: 'b1', name: 'Deux' }], groups: [{ id: 'A', name: 'Un', tickets: ['a1'] }, { id: 'B', name: 'Deux', tickets: ['b1'] }] })
  writeBoard(w, b => ({ ...b, runs: b.runs.map(r => ({ ...r, linkedAt: 440_100_000, updatedAt: r.updatedAt + 60_000 })) }))
  await settle(clock, 6)
  expect((await prompt($, 'Export CSV')).sessionTitle).toBe('M51 Export CSV')
})

test('un worker demandé avant le numéro : la discussion garde son titre, et rien n’est noté pour elle', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, call } = await opened(on, 441_000_000)
  w.mem[MARK] = { title: 'Export CSV', at: 440_000_100 }
  writeBoard(w, b => ({ ...b, activeId: 'run-1', runs: [mission({ shortNumber: undefined, startedAt: 440_000_000, updatedAt: 440_000_500, linkedAt: 440_000_500 })] }))
  await start($)
  await settle(clock, 2)
  give(w)
  await call($, { note: 'un pas' })
  expect(active(w).shortNumber?.n).toBe(51)
  expect(w.mem[NUMBERED]).toBeUndefined()
  expect(w.mem[PENDING]).toBeUndefined()
  expect((await prompt($, 'Export CSV')).sessionTitle).toBeUndefined()
})

test('la mission renommée avant l’arrivée de son numéro : la discussion garde son titre sans numéro', { timeoutMs: 20000 }, async ($, on) => {
  const { w, call } = await opened(on, 442_000_000)
  await start($)
  await call($, { open: { title: 'Export CSV' } })
  await prompt($, 'Session tools start')
  await call($, { fix: { title: 'Export CSV et JSON' } })
  give(w)
  await call($, { note: 'un pas' })
  expect(active(w).shortNumber?.n).toBe(51)
  expect(w.mem[NUMBERED]).toBeUndefined()
  expect((await prompt($, 'Export CSV')).sessionTitle).toBeUndefined()
})

test('une seconde mission née dans la discussion ne lui remet pas de numéro', { timeoutMs: 20000 }, async ($, on) => {
  const { w, call } = await waiting($, on, 443_000_000)
  await prompt($, 'Session tools start')
  const first = active(w).id
  await call($, { open: { title: 'Export CSV' } })
  const second = active(w).id
  expect(second).not.toBe(first)
  putTable(w, numberTable([{ run: first, n: 51 }, { run: second, n: 60 }]))
  await call($, { note: 'un pas' })
  expect(active(w).shortNumber?.n).toBe(60)
  expect(w.mem[NUMBERED]).toMatchObject({ n: 51 })
  expect(w.mem[PENDING]).toBeUndefined()
  // Même si la personne a ôté le premier numéro.
  expect((await prompt($, 'Export CSV')).sessionTitle).toBeUndefined()
})

test('une discussion née « M51 <titre de la carte> » a déjà son numéro : la clé est posée au rattachement, et il ne revient pas si la personne l’ôte', { timeoutMs: 20000 }, async ($, on) => {
  const now = 444_000_000
  const { w, call } = await opened(on, now)
  const r: LaunchRecord = { v: 1, id: 'labcdefgh12', card: 'kabcdef12', root: '', title: 'Export CSV', start: 'grill-with-docs', mode: 'manual', effort: 'high', folder: 'export-csv', at: now - 30_000, by: 'session-COO' }
  w.mem[launchKey(r.id)] = r
  await start($)
  await prompt($, 'M51 Export CSV')
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  expect(await call($, { launch: r.id, title: 'Export CSV' })).toContain(KEEPS)
  expect(w.mem[MARK]).toEqual({ title: 'Export CSV', at: expect.any(Number) })
  expect(w.mem[NUMBERED]).toEqual({ n: 51, at: expect.any(Number) })
  give(w)
  await call($, { note: 'un pas' })
  expect(active(w).shortNumber?.n).toBe(51)
  expect(w.mem[PENDING]).toBeUndefined()
  expect((await prompt($, 'M51 Export CSV')).sessionTitle).toBeUndefined()
  expect((await prompt($, 'Export CSV')).sessionTitle).toBeUndefined()
})

test('une discussion née du lancement d’une carte encore sans numéro le prend devant son titre, tel que le terminal l’a reçu', { timeoutMs: 20000 }, async ($, on) => {
  const now = 445_000_000
  const { w, call } = await opened(on, now)
  const title = 'Export « CSV »'
  const r: LaunchRecord = { v: 1, id: 'labcdefgh13', card: 'kabcdef13', root: '', title, start: 'grill-with-docs', mode: 'manual', effort: 'high', folder: 'export-csv', at: now - 30_000, by: 'session-COO' }
  w.mem[launchKey(r.id)] = r
  await start($)
  await prompt($, shellSafeTitle(title))
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  expect(await call($, { launch: r.id, title })).toContain(KEEPS)
  expect(w.mem[NUMBERED]).toBeUndefined()
  give(w)
  await call($, { note: 'un pas' })
  expect((await prompt($, shellSafeTitle(title))).sessionTitle).toBe(`M51 ${shellSafeTitle(title)}`)
})

// ─── Un magasin qui refuse d'effacer, une session qui connaît /rename ─────

/** Un moteur à part : `/rename` connu de la session, ses commandes notées, et un effacement du magasin qui peut lever. */
const bench = (on: any, refuseDelete: (key: string) => boolean | Promise<boolean> = () => false, onCommands: () => unknown = () => undefined) => {
  const mem: Record<string, unknown> = {}
  const ran: string[] = []
  /** L'id de la discussion à l'écran : un /clear ou un /resume le change sans recharger le mod. */
  const screen = { id: S }
  /** Ce qui arrive pendant qu'une commande s'exécute. */
  const during: { command?: () => unknown } = {}
  let board: string | undefined
  on('session.id', () => ({ value: screen.id }))
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  on('store.delete', async (_$: unknown, e: { key: string }) => {
    if (await refuseDelete(e.key)) throw new Error('EROFS')
    delete mem[e.key]
    return { value: undefined }
  })
  on('store.keys', () => ({ value: Object.keys(mem) }))
  on('fs.exists', (_$: unknown, e: { path: string }) => ({ value: isBoardFile(e.path) && board !== undefined }) as any)
  on('fs.read', (_$: unknown, e: { path: string }) => {
    if (!isBoardFile(e.path) || board === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: board } as any
  })
  on('fs.write', (_$: unknown, e: { path: string; text: string }) => {
    if (isBoardFile(e.path)) board = e.text
    return { value: undefined } as any
  })
  on('fs.list', () => ({ value: [] }) as any)
  on('classic.UserPromptSubmit', () => ({}))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('ui.toast', () => ({ value: undefined }))
  on('tool.list', () => ({ value: [] }))
  on('command.list', async () => {
    await onCommands()
    return { value: [{ name: 'rename', description: 'Rename the current conversation', source: 'builtin' }] }
  })
  on('command.run', async (_$: unknown, e: { command: string; args: string }) => {
    await during.command?.()
    ran.push(`${e.command} ${e.args}`)
    return { text: '' }
  })
  on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))
  return { mem, ran, screen, during }
}
const endTurn = async ($: any, clock: any) => {
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' })
  await settle(clock, 2)
}

test('la session connaît /rename et un ajout attend : la fin du tour ne lance aucune commande, et la réponse ne demande rien à Claude', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 446_000_000 })
  const { mem, ran } = bench(on)
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Export CSV' } } as any)
  await endTurn($, clock)
  // Le premier nommage, lui, passe par /rename comme avant.
  expect(ran).toEqual(['rename Export CSV'])
  mem[NUMBERED] = { n: 51, at: 1 }
  mem[PENDING] = { n: 51, title: 'Export CSV' }
  const answer = String(((await $.tool.call({ tool: TOOL, note: 'un pas' } as any)) as any).result)
  await endTurn($, clock)
  await endTurn($, clock)
  expect(ran).toEqual(['rename Export CSV'])
  expect(answer).not.toMatch(/M51|name this discussion|set_session_title/)
  expect((await prompt($, 'Export CSV')).sessionTitle).toBe('M51 Export CSV')
})

test('un message part pendant que /rename se prépare : il a déjà posé « M51 <titre> », que /rename n’ôte pas', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 446_500_000 })
  let sent: unknown
  const { mem, ran } = bench(on, undefined, async () => {
    if (mem[PENDING] !== undefined) sent = (await prompt($, 'Session tools start')).sessionTitle
  })
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Export CSV' } } as any)
  Object.assign(mem, { [NUMBERED]: { n: 51, at: 1 }, [PENDING]: { n: 51, title: 'Export CSV' } })
  await endTurn($, clock)
  expect(sent).toBe('M51 Export CSV')
  expect(ran).toEqual([])
})

test('un message part pendant que /rename s’exécute : il n’envoie que le même titre, sans numéro, qui vient au message d’après', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 446_700_000 })
  const { mem, ran, during } = bench(on)
  let sent: unknown = 'pas de message'
  during.command = async () => {
    sent = (await prompt($, 'Session tools start')).sessionTitle
  }
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Export CSV' } } as any)
  Object.assign(mem, { [NUMBERED]: { n: 51, at: 1 }, [PENDING]: { n: 51, title: 'Export CSV' } })
  await endTurn($, clock)
  expect(ran).toEqual(['rename Export CSV'])
  expect(sent).toBe('Export CSV')
  expect(mem[PENDING]).toEqual({ n: 51, title: 'Export CSV' })
  expect((await prompt($, 'Export CSV')).sessionTitle).toBe('M51 Export CSV')
})

test('la fin d’un tour tombe pendant qu’un message pose « M51 <titre> » : /rename ne part pas', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 446_750_000 })
  let isDuring = false
  const { mem, ran } = bench(on, async key => {
    if (key !== NAMING || !isDuring) return false
    isDuring = false
    await endTurn($, clock)
    return false
  })
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Export CSV' } } as any)
  Object.assign(mem, { [NUMBERED]: { n: 51, at: 1 }, [PENDING]: { n: 51, title: 'Export CSV' } })
  isDuring = true
  expect((await prompt($, 'Session tools start')).sessionTitle).toBe('M51 Export CSV')
  expect(isDuring).toBe(false)
  expect(ran).toEqual([])
})

test('deux messages en même temps : un seul pose « M51 <titre> », l’autre rien', { timeoutMs: 20000 }, async ($, on) => {
  await waiting($, on, 446_780_000)
  const sent = await Promise.all([prompt($, 'Session tools start'), prompt($, 'Session tools start')])
  expect(sent.map(r => r.sessionTitle).filter(t => t !== undefined)).toEqual(['M51 Export CSV'])
})

test('une mission ouverte après un /clear, dans le même processus : son titre va à la discussion à l’écran, jamais à l’ancienne ni à une autre rouverte', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 446_800_000 })
  const { ran, screen } = bench(on)
  await start($)
  await $.tool.call({ tool: TOOL, note: 'rien encore' } as any)
  screen.id = 'session-C'
  await $.tool.call({ tool: TOOL, open: { title: 'Export CSV' } } as any)
  // L'ancienne discussion, puis une autre, reviennent à l'écran : ni /rename ni un message ne leur donnent ce titre.
  for (const id of [S, 'session-B']) {
    screen.id = id
    await endTurn($, clock)
    expect((await prompt($, 'Refonte', id)).sessionTitle, id).toBeUndefined()
  }
  expect(ran).toEqual([])
  screen.id = 'session-C'
  await endTurn($, clock)
  expect(ran).toEqual(['rename Export CSV'])
  expect((await prompt($, 'Export CSV', 'session-C')).sessionTitle).toBeUndefined()
})

test('un /resume vers une discussion que flow-board a déjà nommée, dans le même processus : une mission ouverte là ne la renomme pas, et rien n’est marqué ailleurs', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 446_850_000 })
  const { mem, ran, screen } = bench(on)
  const markB = discussionNamedKey('session-B')
  await start($)
  await $.tool.call({ tool: TOOL, note: 'rien encore' } as any)
  // B, nommée « Refonte » par un autre processus, son numéro encore en attente.
  Object.assign(mem, { [markB]: { title: 'Refonte', at: 1 }, [numberPendingKey('session-B')]: { n: 7, title: 'Refonte' } })
  screen.id = 'session-B'
  const text = String(((await $.tool.call({ tool: TOOL, open: { title: 'Export CSV' } } as any)) as any).result)
  expect(text).toContain(KEEPS)
  expect(text).not.toContain('name this discussion')
  await endTurn($, clock)
  expect(ran).toEqual([])
  expect(mem[markB]).toEqual({ title: 'Refonte', at: 1 })
  expect((await prompt($, 'Refonte', 'session-B')).sessionTitle).toBe('M7 Refonte')
})

test('la marque va à la discussion qui reçoit le titre : après un /clear, c’est la nouvelle, qu’aucune autre mission ne renommera', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 446_870_000 })
  const { mem, ran, screen } = bench(on)
  const markC = discussionNamedKey('session-C')
  await start($)
  await $.tool.call({ tool: TOOL, note: 'rien encore' } as any)
  screen.id = 'session-C'
  await $.tool.call({ tool: TOOL, open: { title: 'Export CSV' } } as any)
  await endTurn($, clock)
  expect(ran).toEqual(['rename Export CSV'])
  expect(mem[markC]).toEqual({ title: 'Export CSV', at: expect.any(Number) })
})

test('une mission déjà numérotée titrée après un /clear : le titre part à la discussion à l’écran sans numéro, la marque et la clé étant celles d’une autre', { timeoutMs: 20000 }, async ($, on) => {
  const { clock, w, call } = await opened(on, 446_900_000)
  const untitled = { ...newRun('implement', 446_000_000), id: 'run-1', bornIn: S, status: 'paused', shortNumber: { n: 51, at: 446_500_000 } } as Run
  writeBoard(w, b => ({ ...b, runs: [untitled] }))
  await start($)
  await settle(clock, 2)
  w.ids.now = 'session-C'
  const text = await call($, { resume: 'run-1', title: 'Export CSV' })
  expect(text).toContain(NAME('Export CSV'))
  expect(text).not.toContain('M51')
  expect(w.mem[NUMBERED]).toBeUndefined()
  expect((await prompt($, 'Session tools start', 'session-C')).sessionTitle).toBe('Export CSV')
})

test('le numéro noté pendant qu’une autre discussion est à l’écran : rien ne s’écrit, même si elle porte le titre de la mission', { timeoutMs: 20000 }, async ($, on) => {
  const { w, call } = await opened(on, 446_950_000)
  await start($)
  await call($, { open: { title: 'Export CSV' } })
  await prompt($, 'Session tools start')
  give(w)
  w.ids.now = 'session-B'
  await call($, { note: 'un pas' })
  expect(active(w).shortNumber?.n).toBe(51)
  expect((await prompt($, 'Export CSV', 'session-B')).sessionTitle).toBeUndefined()
  expect(w.mem[NUMBERED]).toBeUndefined()
  expect(w.mem[PENDING]).toBeUndefined()
})

test('l’attente du numéro ne s’efface pas : le premier nommage part quand même, sans numéro, et le message suivant juge à nouveau', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: 447_000_000 })
  let isRefused = true
  const { mem } = bench(on, key => isRefused && key === PENDING)
  await start($)
  Object.assign(mem, { [NAMING]: 'Export CSV', [MARK]: { title: 'Export CSV', at: 1 }, [NUMBERED]: { n: 51, at: 2 }, [PENDING]: { n: 51, title: 'Export CSV' } })
  expect((await prompt($, 'Session tools start')).sessionTitle).toBe('Export CSV')
  expect(mem[NAMING]).toBeUndefined()
  isRefused = false
  expect((await prompt($, 'Export CSV')).sessionTitle).toBe('M51 Export CSV')
  expect(mem[PENDING]).toBeUndefined()
})
