// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { launchText, parseCard, type LaunchCard } from '../hooks/launch.ts'
import { newRun } from '../hooks/model.ts'
import { retroCardId } from '../hooks/retro-coo.ts'
import type { Run } from '../types'
import { PANE, PLUGIN, TOOL, entries, openCoo, seedBoard, settle, start, world, writeBoard, type World } from './monde-coordination.ts'
import { pressAny } from './page-coo.ts'
import { isNumbers, numberTable, putTable } from './table-numeros.ts'

// Le titre du lancement d'une carte numérotée. Invariant : « Le titre d'un lancement ne reçoit jamais d'autre ajout que
// « M », le numéro en forme (un entier de 1 à 99 999) que la table lue donne au dossier de la carte, et une espace,
// devant le titre de la carte ; ce qui entre dans la commande du terminal passe toujours par le nettoyage du titre puis
// par la citation du shell ; l'enregistrement du lancement et la marque « discussion nommée » gardent le titre de la
// carte, sans numéro. »

const CARD = { title: 'Export « CSV » de l’équipe', start: 'grill-with-docs', askMatt: 'l. 19 : une idée encore floue → /grill-with-docs', alts: ['to-spec'], mode: 'manual', modeWhy: 'tu veux suivre le cadrage', effort: 'high', effortWhy: 'cadrage', folder: 'export-csv', goal: 'Objectif de test.' }
const T0 = 830_000_000

const cardOf = (over: Partial<LaunchCard> = {}): LaunchCard => ({ ...(parseCard(CARD, 1, 'kabcdef12') as { card: LaunchCard }).card, ...over })
const textOf = (n?: unknown): string => launchText(cardOf(), 'labcdefgh12', 'manual', '/grill', n as number | undefined)

// ─── Le texte de lancement ────────────────────────────────────────────────

test('avec un numéro, les deux titres de la nouvelle discussion commencent par « M51 », et rien d’autre du texte ne change', () => {
  const plain = textOf()
  const text = textOf(51)
  expect(text).toContain("titre « M51 Export “ CSV ” de l’équipe ». Dans le CLI")
  expect(text).toContain("claude --bg -n 'M51 Export CSV de l équipe' --effort high")
  // Les deux seuls ajouts retirés, le texte est celui d'une carte sans numéro.
  expect(text.replace('titre « M51 ', 'titre « ').replace("-n 'M51 ", "-n '")).toBe(plain)
})

test('sans numéro, ou avec un numéro hors forme, le texte d’aujourd’hui', () => {
  const plain = textOf()
  expect(plain).toContain("titre « Export “ CSV ” de l’équipe ». Dans le CLI")
  expect(plain).toContain("claude --bg -n 'Export CSV de l équipe' --effort high")
  for (const n of [undefined, null, 0, -1, 1.5, 100_000, Number.NaN, Number.POSITIVE_INFINITY, '51', "51'; rm -rf x; '", [51], {}]) expect(textOf(n), String(n)).toBe(plain)
  expect(textOf(1)).toContain("-n 'M1 Export")
  expect(textOf(99_999)).toContain("-n 'M99999 Export")
})

// ─── Le clic du COO ───────────────────────────────────────────────────────

const lastLaunch = (w: World): string => w.fills.filter(f => f.includes('{"launch"')).at(-1) ?? ''

/** Le COO propose la carte, la veille du siège écrit la table, puis `before` la change ; il clique « Lancer en manuel ». */
const clicked = async ($: any, on: any, before: (w: World) => void) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  seedBoard(w)
  await start($)
  await openCoo($, clock)
  const answer = String(((await $.tool.call({ tool: TOOL, card: CARD } as any)) as any).result)
  const id = /Launch card (k[a-z0-9]+)/.exec(answer)?.[1] ?? ''
  before(w)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(ui, { key: `coo-card-manual-${id}` })
  await ui.unmount()
  const record = Object.entries(w.mem).find(([k]) => k.startsWith('coo-launch:'))?.[1] as { title: string } | undefined
  return { clock, w, record }
}

const cards = [{ folder: 'autre', n: 7 }, { folder: 'export-csv', n: 12 }, { folder: 'export-csv', n: 51 }]

test('au clic, la table relue donne le numéro de la carte : les titres le portent, l’enregistrement du lancement garde le titre de la carte', { timeoutMs: 20000 }, async ($, on) => {
  const { w, record } = await clicked($, on, w => putTable(w, numberTable([], { cards })))
  expect(lastLaunch(w)).toContain('titre « M51 Export “ CSV ” de l’équipe »')
  expect(lastLaunch(w)).toContain("claude --bg -n 'M51 Export CSV de l équipe' ")
  expect(record?.title).toBe(CARD.title)
})

for (const [name, before] of [
  ['hors forme', w => putTable(w, { ...numberTable([], { cards }), next: 3 })],
  ['d’une autre forme', w => putTable(w, 'M51')],
  ['illisible', w => { putTable(w, numberTable([], { cards })); w.probe.refuseRead = isNumbers }],
  ['sans numéro pour ce dossier', w => putTable(w, numberTable([], { cards: cards.slice(0, 1) }))],
  ['où une mission tient déjà ce numéro', w => putTable(w, numberTable([{ run: 'run-1', n: 51 }], { cards }))],
] as [string, (w: World) => void][])
  test(`au clic, une table ${name} : la carte se lance, sans numéro dans ses titres`, { timeoutMs: 20000 }, async ($, on) => {
    const { w, record } = await clicked($, on, before)
    expect(lastLaunch(w)).toContain('titre « Export “ CSV ” de l’équipe »')
    expect(lastLaunch(w)).toContain("claude --bg -n 'Export CSV de l équipe' ")
    expect(record?.title).toBe(CARD.title)
  })

// ─── La rétrospective d'une mission ───────────────────────────────────────

/** Le COO clique « Lancer en auto » sur la carte de rétro d'une mission close, née dans `manager` (sans id sûr, la rétro part dans une nouvelle discussion). */
const retro = async ($: any, on: any, manager: string) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  const studied = { ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'done', bornIn: manager, updatedAt: T0 - 60_000 } as Run
  writeBoard(w, b => ({ ...b, runs: [studied] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(ui, { key: `coo-card-auto-${retroCardId(studied.id)}` })
  await ui.unmount()
  return { clock, w, studied }
}

test('une rétro lancée dans une nouvelle discussion porte le numéro de sa carte, pas celui de la mission étudiée', { timeoutMs: 20000 }, async ($, on) => {
  const { w, studied } = await retro($, on, '')
  // La veille du siège a numéroté la carte et la mission étudiée, chacune le sien.
  const table = JSON.parse(JSON.stringify(Object.entries(w.files).find(([k]) => isNumbers(k))?.[1] ?? w.mem['coo-numbers:']))
  const read = typeof table === 'string' ? JSON.parse(table) : table
  const own = read.cards.at(-1).n
  expect(own).not.toBe(read.runs.find((r: { run: string }) => r.run === studied.id).n)
  expect(lastLaunch(w)).toContain(`titre « M${own} Rétrospective · Mission de B »`)
})

test('une rétro que la discussion du manager n’a pas prise : la demande de repli porte aussi le numéro de sa carte ; la demande au manager, aucun titre', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await retro($, on, 'aaaa1111-2222-3333-4444-555566667777')
  const asked = entries(w).filter(e => e.kind === 'retro')
  expect(asked).toHaveLength(1)
  expect(Object.keys(asked[0]!).sort()).toEqual(['at', 'id', 'kind', 'launch', 'run', 'session'])
  expect(w.fills).toEqual([])
  await settle(clock, 30)
  expect(lastLaunch(w)).toMatch(/titre « M\d+ Rétrospective · Mission de B »/)
})
