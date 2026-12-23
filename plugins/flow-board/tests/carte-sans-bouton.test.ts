// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { holdsHead, type CooDelivery } from '../hooks/coo.ts'
import { archiveRun, closeDelivered, emptyBoard, newRun } from '../hooks/model.ts'
import { noRemotePath } from '../hooks/no-remote-store.ts'
import type { Board, Run } from '../types'
import { NO_ORIGIN, OUTSIDE, REMOTE, SILENT, fakeGit, type Commit, type Git } from './faux-git.ts'
import { KEY, PANE, PLUGIN, openCoo, settle, world, writeBoard, type World } from './monde-coordination.ts'

// La carte de livraison du COO et la ligne de son relevé, selon ce que dit la mesure du dépôt distant et la case « Livrer sans
// dépôt distant ». Invariant : « Quand la mesure dit « sans distant » sans déclaration lue cochée, ou « sans git », la carte ne
// porte jamais « ▶ Livrer » et le relevé ne dit jamais au COO de passer par ce bouton ; le refus au clic reste, quelle que soit
// la carte affichée. »

const T0 = 500_000_000
const ROOT = '/proj'
const DELIVERY = `coo-delivery:${ROOT}`
const CASE = noRemotePath('/h/.claude', ROOT)
const UUID = '0b6f1c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e'
const REFUSED = '◆ Rien ne part : ce projet n’a pas de dépôt distant.'

const BY_HAND = [
  'Pas de dépôt distant ici : tape /project:version, puis /project:push, dans la discussion de la mission.',
  'Ce projet livre autrement ? Coche « Livrer sans dépôt distant » dans « Réglages ».',
]
const NOT_GIT = 'Ce projet n’est pas un dépôt git : /project:version et /project:push n’y marchent pas.'
const byHandLine = (missions: string) =>
  `- Delivery by hand for ${missions}: this project has no remote, and the user has not ticked « Livrer sans dépôt distant » (page « Réglages »), so the delivery card has no « ▶ Livrer ». The card tells the user to type /project:version, then /project:push, in the discussion of each mission (never here: typed here, they close no mission). You never run them yourself.`
const noGitLine = (missions: string) =>
  `- No delivery for ${missions}: this project is not a git repository, so /project:version and /project:push cannot run; the delivery card says so and has no « ▶ Livrer ».`
const readyLine = (missions: string) =>
  `- Delivery ready for ${missions}: the user starts it with « ▶ Livrer » on the delivery card of the Coordination view, never by a message (you never run /project:version, /project:push or /project:pr yourself here).`
const DECLARED = ` This project delivers without a remote of its working folder, as the user declared in « Réglages »: its steps follow the project's CLAUDE.md; never add a remote to this folder, never push it.`

/** Une mission d'une autre discussion, son rapport validé, en pause : elle attend sa livraison. */
const validated = (id: string, title: string): Run => {
  const run = newRun('implement', T0 - 90_000, title)
  const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: T0 - 60_000 }
  const report = { ...run.phases[0]!, skill: 'compte-rendu', status: 'done' as const, startedAt: T0 - 50_000, finishedAt: T0 - 40_000, steps: [], items: [] }
  return { ...run, id, phases: [done, report], cursor: 1, status: 'paused', reportValidatedAt: T0 - 40_000, updatedAt: T0 - 1_000 } as Run
}
const M1 = validated('mission-1', 'Mission une')
const M2 = validated('mission-2', 'Mission deux')
/** Une mission active, sans groupe confié, dont un commit part : la carte prête recommande de l'attendre. */
const BUSY = { ...newRun('implement', T0 - 80_000, 'Mission en cours'), id: 'mission-3', status: 'active', owner: 'session-B', updatedAt: T0 } as Run
/** Une mission livrée puis archivée : sa discussion est à fermer, une tâche due en tête du relevé. */
const ARCHIVED = ((): Run => {
  const run = { ...validated('mission-archivee', 'Mission archivée'), bornIn: UUID }
  const board: Board = { ...emptyBoard('', 'projet'), runs: [run] }
  const closed = closeDelivered(board, run.id, T0 - 800, { push: 'main' })!.board
  return archiveRun(closed, run.id, T0 - 700, 'Mission archivée', 'clic')!.board.runs[0]!
})()
const LOG: Commit[] = [{ sha: 'c1', at: T0 / 1000 - 10, subject: 'sujet c1' }]

/** Pose ces missions, au fichier commun comme dans `$.store`, où le tableau vit sous la clé de sa racine. */
const putRuns = (w: World, runs: Run[]) => {
  writeBoard(w, b => ({ ...b, root: ROOT, runs }))
  w.mem[`${KEY}${ROOT}`] = w.mem[KEY]
}

type Env = { home: string | undefined }
type Setup = { w: World; env: Env }
const tick = (w: World, isOn: boolean) => void (w.files[CASE] = JSON.stringify({ v: 1, root: ROOT, on: isOn, at: T0 - 60_000 }))
/** La case, telle que son fichier la donne. */
const CASES: Record<string, (s: Setup) => void> = {
  cochée: s => tick(s.w, true),
  décochée: s => tick(s.w, false),
  'jamais réglée': () => {},
  illisible: s => void (s.w.files[CASE] = '{abîmé'),
  'lecture ratée': s => void (s.w.probe.refuseRead = place => place === CASE),
  'sans endroit': s => void (s.env.home = undefined),
}

/** Le COO ouvert sur ces missions, là où git répond `git`, la case dans cet état. */
const atCoo = async ($: any, on: any, { git, box = 'décochée', runs = [M1], kept }: { git: Git; box?: string; runs?: Run[]; kept?: unknown }) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const env: Env = { home: '/h' }
  on('session.cwd', () => ({ value: ROOT }))
  on('session.repo', () => ({ value: { root: ROOT, remote: null, internal: false, name: null } }))
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? env.home : undefined }))
  const g = fakeGit(on, { ...git, log: LOG }, ROOT)
  CASES[box]!({ w, env })
  if (kept !== undefined) w.mem[DELIVERY] = kept
  putRuns(w, runs)
  await $.session.start({ cwd: ROOT, surface: null, isInteractive: true })
  await clock.advance(10)
  await openCoo($, clock)
  await settle(clock, 6)
  return { w, g, clock, env }
}

const mount = ($: any) => $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
/** La carte : ses textes, et si elle porte « ▶ Livrer ». */
const card = async ($: any): Promise<{ said: string; hasButton: boolean }> => {
  const pane = await mount($)
  const said = ((await pane.findAll({ type: 'Text' })) as any[]).map(t => String(t.props.text ?? t.text ?? '').replace(/\u00a0/g, ' ')).join('\n')
  const hasButton = (await pane.find({ key: 'coo-deliver' })) !== undefined
  await pane.unmount()
  return { said, hasButton }
}
/** Le relevé joint à un message de la personne, son tour fini. */
const statement = async ($: any): Promise<string> => {
  const joined = (await $.prompt.submit({ text: 'où en est-on ?', origin: { kind: 'composer' } } as any)) as { context?: readonly string[] }
  await $.turn.complete({ answer: 'x', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as any)
  return joined.context?.join('\n') ?? ''
}
const deliveryLines = (said: string): string[] => said.split('\n').filter(l => /^- (Delivery|No delivery)/.test(l))

// ─── Les cinq cas ─────────────────────────────────────────────────────────

for (const [name, git, box] of [
  ['« distant », case décochée', REMOTE, 'décochée'],
  ['« distant », case cochée', REMOTE, 'cochée'],
  ['« pas lu », case décochée', SILENT, 'décochée'],
  ['« pas lu », case cochée', SILENT, 'cochée'],
] as [string, Git, string][])
  test(`${name} : prête, avec « ▶ Livrer », et la ligne du relevé d’aujourd’hui`, { timeoutMs: 30000 }, async ($, on) => {
    const { w } = await atCoo($, on, { git, box })
    const { said, hasButton } = await card($)
    expect(hasButton).toBe(true)
    expect(said).toContain('prête')
    expect(deliveryLines(await statement($))).toEqual([readyLine('« Mission une »')])
    expect(w.runs).toEqual([])
  })

test('« sans distant », case cochée : prête, avec « ▶ Livrer » et ses commits, et le relevé dit comment ce projet livre', { timeoutMs: 30000 }, async ($, on) => {
  await atCoo($, on, { git: NO_ORIGIN, box: 'cochée' })
  const { said, hasButton } = await card($)
  expect(hasButton).toBe(true)
  expect(said).toContain('prête')
  expect(said).toContain('sujet c1')
  expect(said).not.toContain('à faire à la main')
  expect(deliveryLines(await statement($))).toEqual([readyLine('« Mission une »') + DECLARED])
})

for (const box of ['décochée', 'jamais réglée', 'illisible', 'lecture ratée', 'sans endroit'])
  test(`« sans distant », case ${box} : à faire à la main, sans bouton, et le relevé le dit`, { timeoutMs: 30000 }, async ($, on) => {
    await atCoo($, on, { git: NO_ORIGIN, box })
    const { said, hasButton } = await card($)
    expect(hasButton).toBe(false)
    expect(said).toContain('Livraison de « Mission une »\nà faire à la main\n')
    for (const line of BY_HAND) expect(said).toContain(line)
    expect(said).not.toContain('prête')
    expect(said).not.toContain('sujet c1')
    expect(deliveryLines(await statement($))).toEqual([byHandLine('« Mission une »')])
  })

for (const box of ['décochée', 'cochée'])
  test(`« sans git », case ${box} : pas un dépôt git, sans bouton, sans nommer la case, et le relevé le dit`, { timeoutMs: 30000 }, async ($, on) => {
    await atCoo($, on, { git: OUTSIDE, box })
    const { said, hasButton } = await card($)
    expect(hasButton).toBe(false)
    expect(said).toContain('Livraison de « Mission une »')
    expect(said).toContain(NOT_GIT)
    for (const absent of ['prête', 'à faire à la main', 'sujet c1', 'Livrer sans dépôt distant', 'dans « Réglages »']) expect(said).not.toContain(absent)
    expect(deliveryLines(await statement($))).toEqual([noGitLine('« Mission une »')])
  })

test('plusieurs missions, dont une pas finie à attendre : les mêmes phrases, sans l’avertissement', { timeoutMs: 30000 }, async ($, on) => {
  const { w, clock } = await atCoo($, on, { git: NO_ORIGIN, box: 'cochée', runs: [M1, M2, BUSY] })
  // La même mission pas finie se signale sur la carte prête.
  expect((await card($)).said).toContain('Mieux vaut attendre')
  tick(w, false)
  await settle(clock, 6)
  const { said, hasButton } = await card($)
  expect(hasButton).toBe(false)
  expect(said).toMatch(/Livraison de « Mission (une|deux) », « Mission (une|deux) »\nà faire à la main\n/)
  for (const line of BY_HAND) expect(said).toContain(line)
  expect(said).not.toContain('Mieux vaut attendre')
  const [line, ...rest] = deliveryLines(await statement($))
  expect(rest).toEqual([])
  expect([byHandLine('« Mission une », « Mission deux »'), byHandLine('« Mission deux », « Mission une »')]).toContain(line)
})

// ─── La carte suit la mesure et la case ───────────────────────────────────

test('la case cochée puis décochée, `origin` ajouté puis git perdu : la carte suit à la veille suivante', { timeoutMs: 30000 }, async ($, on) => {
  const { w, g, clock } = await atCoo($, on, { git: NO_ORIGIN })
  const next = async () => {
    await settle(clock, 6)
    return (await card($)).hasButton
  }
  expect((await card($)).hasButton).toBe(false)
  tick(w, true)
  expect(await next()).toBe(true)
  tick(w, false)
  expect(await next()).toBe(false)
  g.git = { ...REMOTE, log: LOG }
  expect(await next()).toBe(true)
  g.git = OUTSIDE
  expect(await next()).toBe(false)
  expect((await card($)).said).toContain(NOT_GIT)
})

test('le clic parti d’une carte d’avant, qui portait le bouton : refusé quand la carte d’aujourd’hui n’en a pas', { timeoutMs: 60000 }, async ($, on) => {
  const { w, g, clock } = await atCoo($, on, { git: NO_ORIGIN, box: 'cochée' })
  for (const change of [() => tick(w, false), () => void (g.git = OUTSIDE)]) {
    tick(w, true)
    g.git = { ...NO_ORIGIN, log: LOG }
    await settle(clock, 6)
    const said = w.toasts.length
    const pane = await mount($)
    change()
    await pane.press({ key: 'coo-deliver' })
    await pane.unmount()
    expect(w.toasts.slice(said)).toEqual([REFUSED])
    expect(w.mem[DELIVERY]).toBeUndefined()
    await settle(clock, 6)
    expect((await card($)).hasButton).toBe(false)
  }
  expect(w.runs).toEqual([])
})

// ─── Ce que les deux cartes ne changent pas ───────────────────────────────

for (const [name, git] of [['à faire à la main', NO_ORIGIN], ['pas un dépôt git', OUTSIDE]] as const)
  test(`la carte « ${name} » ne retient pas la tâche en tête du relevé et n’ouvre aucune livraison`, { timeoutMs: 30000 }, async ($, on) => {
    const { w } = await atCoo($, on, { git, runs: [M1, ARCHIVED] })
    const said = await statement($)
    expect(deliveryLines(said)).toHaveLength(1)
    expect(said).toContain('TIDY-UP TASK DUE NOW')
    expect(w.mem[DELIVERY]).toBeUndefined()
    expect(w.runs).toEqual([])
  })

test('les deux états sans bouton ne sont pas parmi ceux qui retiennent la tête', () => {
  const of = (state: CooDelivery['state']): CooDelivery => ({ state, missions: ['M'], commits: [], waitFor: [], waitCommits: [], isArmed: false })
  expect(holdsHead(of('by-hand'))).toBe(false)
  expect(holdsHead(of('no-git'))).toBe(false)
})

for (const [name, git, box] of [
  ['« distant »', REMOTE, 'décochée'],
  ['« pas lu »', SILENT, 'décochée'],
  ['« sans distant », cochée', NO_ORIGIN, 'cochée'],
  ['« sans distant », décochée', NO_ORIGIN, 'décochée'],
  ['« sans git »', OUTSIDE, 'décochée'],
] as [string, Git, string][])
  test(`${name} : une livraison ouverte, puis un état illisible, se montrent comme toujours`, { timeoutMs: 30000 }, async ($, on) => {
    const steps = ['version', 'push', 'project', 'rangement'].map((key, i) => ({ key, status: i === 0 ? 'failed' : 'todo', ...(i === 0 ? { detail: 'raté' } : {}) }))
    const kept = { v: 1, id: 'd1', missions: [{ id: M1.id, title: M1.title, validatedAt: T0 - 40_000 }], steps, startedAt: T0 - 9_000 }
    const { w, clock } = await atCoo($, on, { git, box, kept })
    const open = await card($)
    expect(open.said).toContain('Livraison de « Mission une »\narrêtée à /project:version')
    expect(open.said).not.toContain('à faire à la main')
    expect(open.said).not.toContain(NOT_GIT)
    expect(deliveryLines(await statement($))[0]).toMatch(/^- Delivery stopped at « \/project:version » for « Mission une »/)
    w.mem[DELIVERY] = { v: 9 }
    await settle(clock, 6)
    const lost = await card($)
    expect(lost.said).toContain('L’état de la livraison ne se lit pas : rien ne part.')
    expect(lost.hasButton).toBe(false)
  })
