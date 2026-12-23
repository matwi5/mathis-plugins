// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { newRun } from '../hooks/model.ts'
import { noRemotePath } from '../hooks/no-remote-store.ts'
import type { Board, Run } from '../types'
import { INSIDE, NO_ORIGIN, ORIGIN, OUTSIDE, REMOTE, SILENT, fakeGit, type Git } from './faux-git.ts'
import { KEY, PANE, PLUGIN, TOOL, openCoo, settle, world, writeBoard, type World } from './monde-coordination.ts'

// « ▶ Livrer » dans un projet qui a déclaré livrer sans dépôt distant. Invariant : « Dans une livraison lancée sans dépôt
// distant, le chemin de la livraison n'ajoute aucune commande git autre que les deux lectures de la mesure, redit à Claude, à
// chaque étape qu'il mène, la phrase de la personne (ne jamais relier ni pousser le dossier de travail d'office), et ne lance
// ni n'enchaîne aucune étape que Claude mène quand `origin` est présent ou ne se relit pas ; […] »

const T0 = 500_000_000
const ROOT = '/proj'
const DELIVERY = `coo-delivery:${ROOT}`
const CASE = noRemotePath('/h/.claude', ROOT)
const REFUSED = '◆ Rien ne part : ce projet n’a pas de dépôt distant.'
const APPEARED = '◆ Rien ne part : un dépôt distant « origin » est apparu dans le dossier de travail.'
const UNREAD = '◆ Rien ne part : le dépôt distant ne se relit pas ; reclique dans un instant.'
const AMBER = 'Un dépôt distant « origin » est apparu dans le dossier de travail : rien d’autre ne part.'
const OWN = /never add a remote to (it|this working folder) and never push (it|this folder)/

/** Une mission d'une autre discussion, son rapport validé, en pause : elle attend sa livraison. */
const validated = (now: number, id = 'mission-b'): Run => {
  const run = newRun('implement', now - 90_000, 'Mission de B')
  const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: now - 60_000 }
  const report = { ...run.phases[0]!, skill: 'compte-rendu', status: 'done' as const, startedAt: now - 50_000, finishedAt: now - 40_000, steps: [], items: [] }
  return { ...run, id, phases: [done, report], cursor: 1, status: 'paused', reportValidatedAt: now - 40_000, updatedAt: now - 1_000 } as Run
}

const caseText = (isOn: boolean) => JSON.stringify({ v: 1, root: ROOT, on: isOn, at: T0 - 60_000 })

/** Les missions gardées : le fichier commun s'il sert, sinon `$.store`, où le tableau vit sous la clé de sa racine, que le monde partagé laisse vide. */
const runsOf = (w: World): Run[] => ((w.disk.isUsed && w.disk.board !== undefined ? JSON.parse(w.disk.board) : w.mem[`${KEY}${ROOT}`]) as Board).runs
/** Pose ces missions, dans les deux modes. */
const putRuns = (w: World, runs: Run[]) => {
  writeBoard(w, b => ({ ...b, root: ROOT, runs }))
  w.mem[`${KEY}${ROOT}`] = w.mem[KEY]
}
const statusOf = (w: World, id: string): string | undefined => runsOf(w).find(r => r.id === id)?.status

/** Le COO ouvert dans un dépôt où git répond `git`, la case réglée (`isOn`, undefined : jamais réglée), une livraison gardée ou non. */
const atCoo = async ($: any, on: any, { git = NO_ORIGIN, isOn = true, kept }: { git?: Git; isOn?: boolean; kept?: Record<string, unknown> } = {}) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const env: { home: string | undefined; repo: string | null } = { home: '/h', repo: ROOT }
  on('session.cwd', () => ({ value: ROOT }))
  on('session.repo', () => ({ value: env.repo === null ? null : { root: env.repo, remote: null, internal: false, name: null } }))
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? env.home : undefined }))
  const g = fakeGit(on, git, ROOT)
  if (isOn !== undefined) w.files[CASE] = caseText(isOn)
  if (kept) w.mem[DELIVERY] = kept
  putRuns(w, [validated(T0)])
  await $.session.start({ cwd: ROOT, surface: null, isInteractive: true })
  await clock.advance(10)
  await openCoo($, clock)
  await settle(clock, 6)
  return { w, g, clock, env }
}
type At = Awaited<ReturnType<typeof atCoo>>

const mount = ($: any) => $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
const press = async ($: any, key: string) => {
  const pane = await mount($)
  await pane.press({ key })
  await pane.unmount()
}
const shown = async ($: any): Promise<string> => {
  const pane = await mount($)
  const all = ((await pane.findAll({ type: 'Text' })) as any[]).map(t => String(t.props.text ?? t.text ?? '')).join('\n')
  await pane.unmount()
  return all.replace(/\u00a0/g, ' ')
}
const has = async ($: any, key: string): Promise<boolean> => {
  const pane = await mount($)
  const found = (await pane.find({ key })) !== undefined
  await pane.unmount()
  return found
}
const report = async ($: any, step: string, ok = true, detail = '') => String(((await $.tool.call({ tool: TOOL, delivery: { step, ok, detail } } as any)) as any).result)
const kept = (w: World): any => w.mem[DELIVERY]
const step = (w: World, key: string): any => kept(w).steps.find((s: any) => s.key === key)
const projectSent = (w: World): string[] => w.prompts.filter(p => /Livraison lancée chez le COO/.test(p))
const noteOf = async ($: any, skill: string): Promise<string> => String((await $.skill.prompt({ skill, text: 'v' })).text)

/** Un git qui répond `first` aux `n` premières lectures d'`origin`, puis `then`. */
const turning = (first: Git, then: Git, n: number): Git => {
  let reads = 0
  return { get inside() { return (reads < n ? first : then).inside }, get origin() { return (reads++ < n ? first : then).origin } }
}

/** Une livraison sans distant gardée, ses étapes dans l'état donné, telle que le mod l'écrit. */
const marked = (steps: Record<string, unknown>[], more: Record<string, unknown> = {}) => ({
  v: 2,
  isNoRemote: true,
  id: 'd1',
  missions: [{ id: 'mission-b', title: 'Mission de B', validatedAt: T0 - 40_000 }],
  steps: ['version', 'push', 'project', 'rangement'].map((key, i) => ({ key, status: 'todo', ...steps[i] })),
  startedAt: T0 - 9_000,
  ...more,
})
const DONE = { status: 'done' }

// ─── Ce que décide le clic ────────────────────────────────────────────────

test('« sans distant », case cochée : la livraison naît marquée, en version 2, sans pull request, et sa première étape part', { timeoutMs: 30000 }, async ($, on) => {
  const { w } = await atCoo($, on)
  await press($, 'coo-deliver')
  expect(kept(w)).toMatchObject({ v: 2, isNoRemote: true })
  expect(kept(w).steps.map((s: any) => s.key)).toEqual(['version', 'push', 'project', 'rangement'])
  expect(w.runs).toEqual(['project:version'])
})

for (const [name, git, isOn] of [['« distant », case cochée', REMOTE, true], ['« distant », case décochée', REMOTE, false], ['« pas lu », case cochée', SILENT, true], ['« pas lu », case décochée', SILENT, false]] as [string, Git, boolean][])
  test(`${name} : une livraison ordinaire, en version 1, sans marque`, { timeoutMs: 30000 }, async ($, on) => {
    const { w } = await atCoo($, on, { git, isOn })
    await press($, 'coo-deliver')
    expect(kept(w).v).toBe(1)
    expect('isNoRemote' in kept(w)).toBe(false)
    expect(w.runs).toEqual(['project:version'])
    expect(await noteOf($, 'project:version')).not.toMatch(/without a remote/)
  })

for (const [name, set] of [
  ['décochée', a => void (a.w.files[CASE] = caseText(false))],
  ['jamais réglée', a => void delete a.w.files[CASE]],
  ['hors forme', a => void (a.w.files[CASE] = '{abîmé')],
  ['lecture ratée', a => void (a.w.probe.refuseRead = place => place === CASE)],
  ['sans endroit', a => void (a.env.home = undefined)],
] as [string, (a: At) => void][])
  test(`« sans distant », déclaration ${name}, relue au clic : refusé comme aujourd’hui, rien ne naît`, { timeoutMs: 30000 }, async ($, on) => {
    // Cochée à l'affichage ; c'est la lecture du clic qui décide.
    const a = await atCoo($, on)
    const pane = await mount($)
    set(a)
    await pane.press({ key: 'coo-deliver' })
    await pane.unmount()
    expect(a.w.toasts).toEqual([REFUSED])
    expect(kept(a.w)).toBeUndefined()
    expect(a.w.runs).toEqual([])
  })

test('cochée après l’affichage : le bouton paraît, et le clic la lit cochée', { timeoutMs: 30000 }, async ($, on) => {
  const { w, clock } = await atCoo($, on, { isOn: false })
  expect(await has($, 'coo-deliver')).toBe(false)
  w.files[CASE] = caseText(true)
  await settle(clock, 6)
  await press($, 'coo-deliver')
  expect(kept(w)?.isNoRemote).toBe(true)
})

test('« sans git » au clic d’une carte qui portait le bouton, case cochée : refusé', { timeoutMs: 30000 }, async ($, on) => {
  const { w, g } = await atCoo($, on)
  const pane = await mount($)
  g.git = OUTSIDE
  await pane.press({ key: 'coo-deliver' })
  await pane.unmount()
  expect(w.toasts).toEqual([REFUSED])
  expect(kept(w)).toBeUndefined()
})

for (const [isOn, said] of [[true, UNREAD], [false, REFUSED]] as const)
  test(`« sans distant » gardé, mais git muet au clic, case ${isOn ? 'cochée' : 'décochée'} : rien ne naît`, { timeoutMs: 30000 }, async ($, on) => {
    // La carte affichée portait le bouton ; la case, elle, se relit au clic.
    const { w, g } = await atCoo($, on)
    const pane = await mount($)
    g.git = SILENT
    w.files[CASE] = caseText(isOn)
    await pane.press({ key: 'coo-deliver' })
    await pane.unmount()
    expect(w.toasts).toEqual([said])
    expect(kept(w)).toBeUndefined()
    expect(w.runs).toEqual([])
  })

// ─── Une livraison entière ────────────────────────────────────────────────

/** Mène une livraison d'un bout à l'autre, chaque étape réussie ; rend la réponse à la dernière. */
const deliverAll = async ($: any, { clock }: At) => {
  await press($, 'coo-deliver')
  await report($, 'version')
  await settle(clock, 6)
  await report($, 'push')
  await settle(clock, 6)
  return report($, 'project')
}

test('sans distant, elle va au bout : la phrase à chaque étape que Claude mène, les missions closes comme livrées, puis le rangement', { timeoutMs: 40000 }, async ($, on) => {
  const { w, clock } = await atCoo($, on)
  await press($, 'coo-deliver')
  const version = await noteOf($, 'project:version')
  expect(version).toMatch(/Never run the next step yourself/)
  expect(version).toMatch(OWN)
  expect(version).not.toMatch(/report the step as failed/)
  expect(await report($, 'version')).toMatch(/the dashboard runs the next one/)
  await settle(clock, 6)
  const push = await noteOf($, 'project:push')
  expect(push).toMatch(OWN)
  expect(push).toMatch(/If the CLAUDE\.md gives no procedure for this command, do nothing and report the step as failed/)
  await report($, 'push')
  await settle(clock, 6)
  expect(projectSent(w)).toHaveLength(1)
  expect(projectSent(w)[0]).toMatch(OWN)
  const last = await report($, 'project')
  expect(last).toMatch(/Delivery done/)
  expect(last).not.toMatch(/origin/)
  expect(statusOf(w, 'mission-b')).toBe('done')
  await settle(clock, 6)
  expect(step(w, 'rangement').status).not.toBe('todo')
  expect(kept(w)).toMatchObject({ v: 2, isNoRemote: true })
  expect(w.runs).toEqual(['project:version', 'project:push'])
})

test('une livraison ordinaire ne reçoit la phrase à aucune étape', { timeoutMs: 40000 }, async ($, on) => {
  const { w, clock } = await atCoo($, on, { git: { ...REMOTE, branch: 'main' } })
  await press($, 'coo-deliver')
  expect(await noteOf($, 'project:version')).not.toMatch(/without a remote/)
  await report($, 'version')
  await settle(clock, 6)
  expect(await noteOf($, 'project:push')).not.toMatch(/without a remote/)
  await report($, 'push')
  await settle(clock, 6)
  expect(projectSent(w)).toHaveLength(1)
  expect(projectSent(w)[0]).not.toMatch(/without a remote/)
})

test('les commandes git : sans distant, aucune que ne lance pas une livraison ordinaire, et aucune qui écrit', { timeoutMs: 60000 }, async ($, on) => {
  const a = await atCoo($, on, { git: { ...REMOTE, branch: 'main' } })
  const during = async (): Promise<string[]> => {
    const from = a.g.calls.length
    await deliverAll($, a)
    await settle(a.clock, 6)
    return [...new Set(a.g.calls.slice(from).map(c => c.args))]
  }
  const ordinary = await during()
  expect(kept(a.w).v).toBe(1)
  await press($, 'coo-deliver-finish')
  // Une autre mission validée, dans le même projet, dont `origin` a été retiré.
  a.g.git = NO_ORIGIN
  putRuns(a.w, [...runsOf(a.w), validated(T0 + 60_000, 'mission-c')])
  await settle(a.clock, 12)
  const without = await during()
  expect(kept(a.w)).toMatchObject({ v: 2, isNoRemote: true })
  expect(without).toEqual(expect.arrayContaining([INSIDE, ORIGIN]))
  expect(without.filter(c => !ordinary.includes(c) && c !== INSIDE && c !== ORIGIN)).toEqual([])
  expect(without.filter(c => /^(push|fetch|pull|commit|merge|config|branch |remote (?!get-url))/.test(c))).toEqual([])
})

// ─── Le contrôle avant chaque lancement ───────────────────────────────────

for (const [name, git, said] of [['`origin` présent', REMOTE, APPEARED], ['`origin` ne se relit pas', SILENT, UNREAD], ['« sans git » en route', OUTSIDE, UNREAD]] as [string, Git, string][]) {
  test(`${name}, premier clic, apparu après la lecture du clic : rien ne part, la livraison est à reprendre`, { timeoutMs: 30000 }, async ($, on) => {
    const { w, g, clock } = await atCoo($, on)
    g.git = turning(NO_ORIGIN, git, 1)
    await press($, 'coo-deliver')
    expect(kept(w)).toMatchObject({ v: 2, isNoRemote: true })
    expect(step(w, 'version').status).toBe('todo')
    expect(w.toasts).toEqual([said])
    expect(await shown($)).toMatch(/à reprendre à \/project:version/)
    // Désarmée : `origin` retiré, rien ne part sans un clic.
    g.git = NO_ORIGIN
    await settle(clock, 10)
    expect(w.runs).toEqual([])
    await press($, 'coo-deliver-resume')
    expect(w.runs).toEqual(['project:version'])
  })

  test(`${name}, à l’enchaînement : l’étape suivante ne part pas, et le toast se redit à chaque arrêt`, { timeoutMs: 40000 }, async ($, on) => {
    const { w, g, clock } = await atCoo($, on)
    await press($, 'coo-deliver')
    expect(await report($, 'version')).toMatch(/runs the next one/)
    g.git = git
    await settle(clock, 6)
    expect(step(w, 'version').status).toBe('done')
    expect(step(w, 'push')).toEqual({ key: 'push', status: 'todo' })
    expect(w.toasts.filter(t => t === said)).toHaveLength(1)
    g.git = NO_ORIGIN
    await settle(clock, 10)
    expect(w.runs).toEqual(['project:version'])
    await press($, 'coo-deliver-resume')
    expect(w.runs).toEqual(['project:version', 'project:push'])
    await report($, 'push')
    g.git = git
    await settle(clock, 6)
    expect(projectSent(w)).toEqual([])
    expect(w.toasts.filter(t => t === said)).toHaveLength(2)
  })

  test(`${name}, « ▶ Reprendre » : rien n’est écrit ni envoyé`, { timeoutMs: 30000 }, async ($, on) => {
    const { w, g } = await atCoo($, on, { kept: marked([DONE]) })
    const before = JSON.stringify(kept(w))
    g.git = git
    await press($, 'coo-deliver-resume')
    expect(w.toasts).toEqual([said])
    expect(JSON.stringify(kept(w))).toBe(before)
    expect(w.runs).toEqual([])
  })

  test(`${name}, « ↻ Réessayer » : l’étape reste échouée, avec son détail ; retiré, elle repart`, { timeoutMs: 30000 }, async ($, on) => {
    const { w, g } = await atCoo($, on, { kept: marked([DONE, { status: 'failed', at: T0 - 5_000, detail: 'pas de déroulé' }]) })
    const before = JSON.stringify(kept(w))
    g.git = git
    await press($, 'coo-deliver-retry')
    expect(w.toasts).toEqual([said])
    expect(JSON.stringify(kept(w))).toBe(before)
    expect(w.runs).toEqual([])
    expect(await has($, 'coo-deliver-drop')).toBe(true)
    g.git = NO_ORIGIN
    await press($, 'coo-deliver-retry')
    expect(w.runs).toEqual(['project:push'])
    expect(step(w, 'version').status).toBe('done')
    expect(step(w, 'push').status).toBe('running')
  })
}

test('un tour ouvert pendant la relecture de « ↻ Réessayer » : rien n’est écrit, rien ne part ensuite', { timeoutMs: 30000 }, async ($, on) => {
  const { w, g, clock } = await atCoo($, on, { kept: marked([{ status: 'failed', detail: 'raté' }]) })
  const before = JSON.stringify(kept(w))
  let free = () => {}
  g.git = { ...NO_ORIGIN, inside: { ...NO_ORIGIN.inside, after: new Promise<void>(r => (free = r)) } }
  const pane = await mount($)
  const click = pane.press({ key: 'coo-deliver-retry' })
  await clock.advance(10)
  await $.turn.start({ turnId: 't1', text: 'un message' } as any)
  free()
  await click
  await pane.unmount()
  expect(w.toasts).toEqual(['◆ Claude travaille : reclique à la fin de son tour.'])
  expect(JSON.stringify(kept(w))).toBe(before)
  await $.turn.complete({ turnId: 't1', answer: 'fait' } as any)
  await settle(clock, 6)
  expect(w.runs).toEqual([])
})

test('un tour ouvert avant la relecture de « ↻ Réessayer » : le clic se dit aussi, rien n’est écrit, rien ne part ensuite', { timeoutMs: 30000 }, async ($, on) => {
  const { w, clock } = await atCoo($, on, { kept: marked([{ status: 'failed', detail: 'raté' }]) })
  const before = JSON.stringify(kept(w))
  const pane = await mount($)
  // La première lecture de la livraison par le clic, après sa garde de tour, attend que le tour s'ouvre.
  let free = () => {}
  let isHeld = false
  w.probe.slowRead = place => {
    if (place !== DELIVERY || isHeld) return undefined
    isHeld = true
    return new Promise<void>(r => (free = r))
  }
  const click = pane.press({ key: 'coo-deliver-retry' })
  await clock.advance(10)
  expect(isHeld).toBe(true)
  await $.turn.start({ turnId: 't1', text: 'un message' } as any)
  free()
  await click
  await pane.unmount()
  expect(w.toasts).toEqual(['◆ Claude travaille : reclique à la fin de son tour.'])
  expect(JSON.stringify(kept(w))).toBe(before)
  await $.turn.complete({ turnId: 't1', answer: 'fait' } as any)
  await settle(clock, 6)
  expect(w.runs).toEqual([])
})

/** Retient la `n`-ième mesure d'`origin` à venir, absent ; `free` la laisse finir. */
const holdOrigin = (g: At['g'], n: number) => {
  let reads = 0
  let free = () => {}
  const gate = new Promise<void>(r => (free = r))
  const h = { isHeld: false, free: () => free() }
  g.git = {
    origin: NO_ORIGIN.origin,
    get inside() {
      if (++reads !== n) return NO_ORIGIN.inside
      h.isHeld = true
      return { ...NO_ORIGIN.inside, after: gate }
    },
  }
  return h
}
const message = ($: any): Promise<unknown> => $.prompt.submit({ text: 'un message', origin: { kind: 'composer' } } as any)
const messageTurn = async ($: any, clock: At['clock']) => {
  await $.turn.start({ turnId: 't1', text: 'un message' } as any)
  await clock.advance(10)
  await $.turn.complete({ turnId: 't1', answer: 'fait' } as any)
}

// La relecture que le lancement attend : la deuxième du premier clic (qui en fait une avant de créer la livraison) et de la
// veille (qui mesure d'abord), la première de « ▶ Reprendre ».
for (const [name, start, n, launched] of [
  ['au premier clic', undefined, 2, 'project:version'],
  ['à l’enchaînement', undefined, 2, 'project:push'],
  ['à « ▶ Reprendre »', marked([DONE]), 1, 'project:push'],
] as [string, Record<string, unknown> | undefined, number, string][])
  test(`un message envoyé pendant la relecture d’\`origin\`, ${name} : rien ne part derrière lui, l’étape part une fois son tour fini`, { timeoutMs: 40000 }, async ($, on) => {
    const { w, g, clock } = await atCoo($, on, { kept: start })
    const isChain = name === 'à l’enchaînement'
    if (isChain) {
      await press($, 'coo-deliver')
      await report($, 'version')
    }
    const before = [...w.runs]
    const said = w.toasts.length
    const h = holdOrigin(g, n)
    const pane = isChain ? undefined : await mount($)
    const click = pane?.press({ key: start ? 'coo-deliver-resume' : 'coo-deliver' })
    for (let i = 0; i < 60 && !h.isHeld; i++) await clock.advance(100)
    expect(h.isHeld).toBe(true)
    const sent = message($)
    await clock.advance(100)
    h.free()
    await click
    await pane?.unmount()
    await sent
    await settle(clock, 2)
    expect(w.runs).toEqual(before)
    expect(step(w, launched.split(':')[1]!).status).toBe('todo')
    expect(w.toasts.length).toBe(said)
    expect(await shown($)).toMatch(new RegExp(`/${launched} part ensuite`))
    await messageTurn($, clock)
    await settle(clock, 12)
    expect(w.runs).toEqual([...before, launched])
  })

test('un message envoyé pendant la relecture de « ↻ Réessayer » : le clic se dit, rien n’est écrit, rien ne part ensuite', { timeoutMs: 30000 }, async ($, on) => {
  const { w, g, clock } = await atCoo($, on, { kept: marked([{ status: 'failed', detail: 'raté' }]) })
  const before = JSON.stringify(kept(w))
  const h = holdOrigin(g, 1)
  const pane = await mount($)
  const click = pane.press({ key: 'coo-deliver-retry' })
  for (let i = 0; i < 60 && !h.isHeld; i++) await clock.advance(100)
  const sent = message($)
  await clock.advance(100)
  h.free()
  await click
  await pane.unmount()
  await sent
  expect(w.toasts).toEqual(['◆ Claude travaille : reclique à la fin de son tour.'])
  expect(JSON.stringify(kept(w))).toBe(before)
  await messageTurn($, clock)
  await settle(clock, 12)
  expect(w.runs).toEqual([])
})

test('un message soumis dont le tour ne vient pas : l’étape attend sans relire `origin`, puis part au bout d’une minute', { timeoutMs: 40000 }, async ($, on) => {
  const { w, g, clock } = await atCoo($, on, { kept: marked([DONE]) })
  await message($)
  const from = g.calls.filter(c => c.args === ORIGIN).length
  await press($, 'coo-deliver-resume')
  expect(g.calls.filter(c => c.args === ORIGIN).length).toBe(from)
  await settle(clock, 10)
  // La veille mesure une fois par passage (5 s) ; le lancement retenu n'en ajoute aucune.
  expect(g.calls.filter(c => c.args === ORIGIN).length - from).toBeLessThanOrEqual(3)
  expect(w.runs).toEqual([])
  await settle(clock, 60)
  expect(w.runs).toEqual(['project:push'])
})

test('une livraison ordinaire part comme avant derrière un message soumis', { timeoutMs: 30000 }, async ($, on) => {
  const { w } = await atCoo($, on, { git: REMOTE, kept: { ...JSON.parse(JSON.stringify(marked([DONE]))), v: 1, isNoRemote: undefined } })
  await message($)
  await press($, 'coo-deliver-resume')
  expect(w.runs).toEqual(['project:push'])
})

test('« ↻ Réessayer » dont l’écriture rate : l’enchaînement est désarmé, l’étape rendue faite ailleurs n’en lance pas la suite', { timeoutMs: 30000 }, async ($, on) => {
  const { w, clock } = await atCoo($, on, { kept: marked([{ status: 'failed', detail: 'raté' }]) })
  w.probe.refuseStore = key => key === DELIVERY
  await press($, 'coo-deliver-retry')
  expect(w.toasts).toEqual(['◆ Rien ne part : l’état de la livraison ne s’écrit pas.'])
  w.probe.refuseStore = undefined
  w.mem[DELIVERY] = marked([DONE])
  await settle(clock, 12)
  expect(w.runs).toEqual([])
})

test('le relevé dit à Claude pourquoi la livraison s’arrête : `origin` parmi les causes, et rien ne part tant qu’il est là', { timeoutMs: 40000 }, async ($, on) => {
  const { w, g, clock } = await atCoo($, on)
  await press($, 'coo-deliver')
  await report($, 'version')
  g.git = REMOTE
  await settle(clock, 6)
  const stopped = await openCoo($, clock)
  expect(stopped).toMatch(/Delivery interrupted for .*\(reload, a step checked, or a remote « origin » that appeared or could not be read again\)/)
  expect(stopped).toMatch(/A remote named « origin » is now in the working folder: no other step you lead runs while it is there/)
  g.git = NO_ORIGIN
  await settle(clock, 6)
  expect(await openCoo($, clock)).not.toMatch(/is now in the working folder/)
  expect(w.runs).toEqual(['project:version'])
})

test('le relevé d’une livraison ordinaire en pause ne nomme pas `origin`', { timeoutMs: 30000 }, async ($, on) => {
  const { clock } = await atCoo($, on, { git: REMOTE, kept: { ...JSON.parse(JSON.stringify(marked([DONE]))), v: 1, isNoRemote: undefined } })
  const said = await openCoo($, clock)
  expect(said).toContain('(reload, or a step checked): the next step')
  expect(said).not.toMatch(/remote « origin »|remote named « origin »/)
})

test('un tour ouvert : la veille ne relit pas `origin` pour la livraison armée au-delà de sa propre mesure', { timeoutMs: 30000 }, async ($, on) => {
  const { w, g, clock } = await atCoo($, on)
  await press($, 'coo-deliver')
  await $.turn.start({ turnId: 't1', text: '/project:version' } as any)
  await report($, 'version')
  const from = g.calls.filter(c => c.args === ORIGIN).length
  await settle(clock, 10)
  const during = g.calls.filter(c => c.args === ORIGIN).length - from
  expect(w.runs).toEqual(['project:version'])
  // La veille lit une fois par passage (5 s) ; le contrôle de lancement n'en ajoute aucune.
  expect(during).toBeLessThanOrEqual(3)
})

// ─── Après une étape rendue ───────────────────────────────────────────────

for (const [name, git, says] of [['`origin` présent', REMOTE, /« origin » now exists/], ['`origin` ne se relit pas', SILENT, /« origin » of this working folder could not be read again/]] as [string, Git, RegExp][]) {
  test(`${name} quand Claude rend une étape faite : notée faite, la suite attend « ▶ Reprendre », la réponse le dit`, { timeoutMs: 30000 }, async ($, on) => {
    const { w, g, clock } = await atCoo($, on)
    await press($, 'coo-deliver')
    g.git = git
    const said = await report($, 'version', true, '0.80.0')
    expect(said).toMatch(says)
    expect(said).toMatch(/recorded as done/)
    expect(said).toMatch(/No other step runs before the user's « ▶ Reprendre »/)
    expect(said).toMatch(/never add or remove a remote yourself/)
    expect(step(w, 'version')).toMatchObject({ status: 'done', detail: '0.80.0' })
    g.git = NO_ORIGIN
    await settle(clock, 10)
    expect(w.runs).toEqual(['project:version'])
    await press($, 'coo-deliver-resume')
    expect(w.runs).toEqual(['project:version', 'project:push'])
  })

  test(`${name} quand Claude rend une étape échouée : notée échouée, la réponse le dit`, { timeoutMs: 30000 }, async ($, on) => {
    const { w, g } = await atCoo($, on)
    await press($, 'coo-deliver')
    g.git = git
    const said = await report($, 'version', false, 'raté')
    expect(said).toMatch(/Delivery stopped at \/project:version/)
    expect(said).toMatch(says)
    expect(said).toMatch(/« ↻ Réessayer » runs nothing/)
    expect(said).not.toMatch(/▶ Reprendre/)
    expect(step(w, 'version')).toMatchObject({ status: 'failed', detail: 'raté' })
  })

  test(`${name} après la dernière étape que Claude mène : missions closes, le rangement part, la réponse le dit`, { timeoutMs: 40000 }, async ($, on) => {
    const { w, g, clock } = await atCoo($, on)
    await press($, 'coo-deliver')
    await report($, 'version')
    await settle(clock, 6)
    await report($, 'push')
    await settle(clock, 6)
    g.git = git
    const said = await report($, 'project')
    expect(said).toMatch(/Delivery done/)
    expect(said).toMatch(says)
    expect(said).not.toMatch(/No other step runs/)
    expect(said).toMatch(/« rangement », is run by the dashboard itself/)
    expect(statusOf(w, 'mission-b')).toBe('done')
    await settle(clock, 6)
    expect(step(w, 'rangement').status).not.toBe('todo')
  })
}

test('le rangement d’une livraison sans distant se reprend et se réessaie avec `origin` présent', { timeoutMs: 30000 }, async ($, on) => {
  const { w } = await atCoo($, on, { git: REMOTE, kept: marked([DONE, DONE, DONE, { status: 'failed', detail: 'boîtes' }]) })
  await press($, 'coo-deliver-retry')
  expect(w.toasts).not.toContain(APPEARED)
  expect(step(w, 'rangement').status).not.toBe('failed')
})

// ─── La phrase, sans la livraison relue ───────────────────────────────────

test('la livraison ne se relit pas au chargement du skill : la phrase est jointe quand même ; l’issue rendue, une commande tapée à la main ne la reçoit plus', { timeoutMs: 30000 }, async ($, on) => {
  const { w, clock } = await atCoo($, on)
  await press($, 'coo-deliver')
  w.probe.refuseRead = place => place === DELIVERY
  expect(await noteOf($, 'project:version')).toMatch(OWN)
  w.probe.refuseRead = undefined
  await report($, 'version', false, 'raté')
  await settle(clock, 2)
  expect(await noteOf($, 'project:version')).not.toMatch(/without a remote/)
})

test('l’issue rendue avant que la commande se charge : la phrase est jointe quand même, et rien n’est à refaire ni à rendre', { timeoutMs: 30000 }, async ($, on) => {
  await atCoo($, on)
  await press($, 'coo-deliver')
  await report($, 'version')
  const note = await noteOf($, 'project:version')
  expect(note).toMatch(OWN)
  expect(note).toMatch(/Its outcome is already recorded: run nothing for this command/)
  expect(note).not.toMatch(/Do this step only|"delivery"/)
  expect(await noteOf($, 'project:version')).not.toMatch(/without a remote/)
})

test('« ↻ Réessayer » pendant que la première commande attend encore : elle fait l’étape, la seconde ne refait rien, chacune avec la phrase', { timeoutMs: 30000 }, async ($, on) => {
  const { w } = await atCoo($, on, { kept: marked([DONE]) })
  await press($, 'coo-deliver-resume')
  await report($, 'push', false, 'raté')
  await press($, 'coo-deliver-retry')
  expect(w.runs).toEqual(['project:push', 'project:push'])
  const first = await noteOf($, 'project:push')
  expect(first).toMatch(OWN)
  expect(first).toMatch(/Do this step only/)
  await report($, 'push')
  const second = await noteOf($, 'project:push')
  expect(second).toMatch(OWN)
  expect(second).toMatch(/run nothing for this command/)
  expect(await noteOf($, 'project:push')).not.toMatch(/without a remote/)
})

test('« ↻ Réessayer » pendant que la première commande attend encore, son issue jamais rendue : la seconde refait l’étape, avec la phrase', { timeoutMs: 30000 }, async ($, on) => {
  await atCoo($, on, { kept: marked([DONE]) })
  await press($, 'coo-deliver-resume')
  await report($, 'push', false, 'raté')
  await press($, 'coo-deliver-retry')
  expect(await noteOf($, 'project:push')).toMatch(/Do this step only/)
  const second = await noteOf($, 'project:push')
  expect(second).toMatch(OWN)
  expect(second).toMatch(/Do this step only/)
})

test('une commande envoyée qui ne se charge jamais : chaque « ↻ Réessayer » fait l’étape ; ensuite, tapée à la main, la commande ne reçoit rien', { timeoutMs: 30000 }, async ($, on) => {
  await atCoo($, on, { kept: marked([DONE]) })
  await press($, 'coo-deliver-resume')
  for (const ok of [false, true]) {
    await report($, 'push', false, 'rien de fait')
    await press($, 'coo-deliver-retry')
    const note = await noteOf($, 'project:push')
    expect(note).toMatch(OWN)
    expect(note).toMatch(/Do this step only/)
    if (ok) await report($, 'push')
  }
  for (let i = 0; i < 2; i += 1) {
    await $.command.run({ command: 'project:push', args: '' } as any)
    expect(await noteOf($, 'project:push')).not.toMatch(/without a remote|already recorded/)
  }
})

test('la commande tapée à la main pendant son étape, puis « ↻ Réessayer » aussitôt : la commande relancée prend sa place, rien ne reste pour la suite', { timeoutMs: 30000 }, async ($, on) => {
  await atCoo($, on, { kept: marked([DONE]) })
  await press($, 'coo-deliver-resume')
  await noteOf($, 'project:push')
  await $.command.run({ command: 'project:push', args: '' } as any)
  expect(await noteOf($, 'project:push')).toMatch(/Do this step only/)
  await report($, 'push', false, 'raté')
  await press($, 'coo-deliver-retry')
  expect(await noteOf($, 'project:push')).toMatch(/Do this step only/)
  await report($, 'push')
  expect(await noteOf($, 'project:push')).not.toMatch(/without a remote|already recorded/)
})

test('la même commande tapée à la main avant que la commande lancée se charge : elle fait l’étape, et la commande lancée ne la refait pas', { timeoutMs: 30000 }, async ($, on) => {
  await atCoo($, on)
  await press($, 'coo-deliver')
  await $.command.run({ command: 'project:version', args: '' } as any)
  expect(await noteOf($, 'project:version')).toMatch(/Do this step only[\s\S]*without a remote/)
  await report($, 'version')
  const launched = await noteOf($, 'project:version')
  expect(launched).toMatch(OWN)
  expect(launched).toMatch(/run nothing for this command/)
  expect(await noteOf($, 'project:version')).not.toMatch(/without a remote/)
})

test('la commande chargée une fois, l’issue rendue dans une autre discussion : la même commande tapée à la main ne reçoit rien', { timeoutMs: 30000 }, async ($, on) => {
  const { w } = await atCoo($, on)
  await press($, 'coo-deliver')
  expect(await noteOf($, 'project:version')).toMatch(OWN)
  w.mem[DELIVERY] = { ...kept(w), steps: kept(w).steps.map((s: any) => (s.key === 'version' ? { ...s, status: 'done' } : s)) }
  expect(await noteOf($, 'project:version')).not.toMatch(/without a remote|this is step/)
})

test('la commande chargée une seconde fois, l’étape toujours en cours : la phrase vient de la livraison relue', { timeoutMs: 30000 }, async ($, on) => {
  await atCoo($, on)
  await press($, 'coo-deliver')
  await noteOf($, 'project:version')
  expect(await noteOf($, 'project:version')).toMatch(OWN)
})

test('l’envoi refusé, la livraison illisible à cet instant : une commande tapée ensuite à la main ne reçoit pas la phrase', { timeoutMs: 30000 }, async ($, on) => {
  const { w, clock } = await atCoo($, on)
  w.probe.refuseCommand = () => {
    w.probe.refuseRead = place => place === DELIVERY
    return true
  }
  await press($, 'coo-deliver')
  await clock.advance(10)
  expect(w.runs).toEqual([])
  expect(await noteOf($, 'project:version')).not.toMatch(/without a remote/)
})

test('après un rechargement, la phrase vient de la livraison relue', { timeoutMs: 30000 }, async ($, on) => {
  await atCoo($, on, { kept: marked([{ status: 'running', at: T0 - 5_000 }]) })
  expect(await noteOf($, 'project:version')).toMatch(OWN)
})

test('« ↻ Demander l’issue » d’une livraison sans distant : le déroulé du CLAUDE.md, pas « la branche distante », et la phrase', { timeoutMs: 30000 }, async ($, on) => {
  const { w } = await atCoo($, on, { kept: marked([DONE, { status: 'running', at: T0 - 5_000 }]) })
  await press($, 'coo-deliver-check')
  const sent = w.prompts.filter(p => /Ne la refais pas/.test(p))
  expect(sent).toHaveLength(1)
  expect(sent[0]).not.toContain('la branche distante')
  expect(sent[0]).toMatch(/ne le relie ni ne le pousse jamais d’office/)
})

// ─── La ligne ambre de la carte ───────────────────────────────────────────

test('la ligne ambre suit la mesure de la veille, sans aucune commande git à l’affichage', { timeoutMs: 40000 }, async ($, on) => {
  const { g, clock } = await atCoo($, on, { kept: marked([DONE]) })
  expect(await shown($)).not.toContain(AMBER)
  g.git = REMOTE
  await settle(clock, 6)
  const from = g.calls.length
  const card = await shown($)
  expect(card).toContain(AMBER)
  expect(card).toMatch(/à reprendre à \/project:push/)
  expect(g.calls.length).toBe(from)
  g.git = NO_ORIGIN
  await settle(clock, 6)
  expect(await shown($)).not.toContain(AMBER)
})

for (const [name, kept, isShown] of [
  ['une étape échouée', marked([DONE, { status: 'failed' }]), true],
  ['une étape en cours, une autre à faire', marked([{ status: 'running', at: T0 }]), true],
  ['la dernière étape de Claude en cours : seul le rangement reste', marked([DONE, DONE, { status: 'running', at: T0 }]), false],
  ['le rangement seul à faire', marked([DONE, DONE, DONE]), false],
  ['une livraison ordinaire', { ...marked([DONE]), v: 1, isNoRemote: undefined }, false],
] as [string, Record<string, unknown>, boolean][])
  test(`la ligne ambre, \`origin\` présent, ${name} : ${isShown ? 'montrée' : 'absente'}`, { timeoutMs: 30000 }, async ($, on) => {
    await atCoo($, on, { git: REMOTE, kept: JSON.parse(JSON.stringify(kept)) })
    const card = await shown($)
    expect(card).toContain('Livraison de « Mission de B »')
    expect(card.includes(AMBER)).toBe(isShown)
  })
