// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { newRun } from '../hooks/model.ts'
import type { Run } from '../types'
import { INSIDE, NO_GIT, NO_ORIGIN, ORIGIN, OUTSIDE, REMOTE, SILENT, fakeGit, type Git } from './faux-git.ts'
import { KEY, PANE, PLUGIN, TOOL, openCoo, settle, world, writeBoard, type World } from './monde-coordination.ts'

// La mesure du dépôt distant dit ce qu'elle a lu. Invariant : « La mesure ne dit « sans distant » que quand git a répondu
// que `origin` n'existe pas, et « sans git » que quand git a répondu que le dossier n'est pas un dépôt ; une commande qui
// échoue autrement ou dépasse son délai ne change jamais la valeur lue, et la mesure ne lance aucune commande git qu'elle
// ne lance pas déjà aujourd'hui. »

const T0 = 500_000_000
const ROOT = 'C:/proj'
const REFUSED = '◆ Rien ne part : ce projet n’a pas de dépôt distant.'

/** Les lectures ratées : aucune ne change la valeur lue. */
const FAILED: [string, Git][] = [
  ['« dans un dépôt ? » lève (délai dépassé)', { ...REMOTE, inside: { throws: true } }],
  ['« dans un dépôt ? » rend 128 sur un fichier .git abîmé', { ...REMOTE, inside: { code: 128, err: 'fatal: invalid gitfile format: /p/.git\n' } }],
  ['« dans un dépôt ? » rend 128 dans le dossier d’un autre propriétaire', { ...REMOTE, inside: { code: 128, err: "fatal: detected dubious ownership in repository at '/p'\n" } }],
  ['« dans un dépôt ? » rend 128 sur un worktree dont le dépôt principal manque', { ...REMOTE, inside: { code: 128, err: 'fatal: not a git repository: (null)\n' } }],
  ['« dans un dépôt ? » rend un autre code avec le même message', { ...REMOTE, inside: { ...NO_GIT, code: 1 } }],
  ['« dans un dépôt ? » rend 0 sans « true »', { ...REMOTE, inside: { out: 'false\n' } }],
  ['`origin` lève (délai dépassé)', { ...REMOTE, origin: { throws: true } }],
  ['`origin` rend 128', { ...REMOTE, origin: { code: 128, err: 'fatal: bad config line 1\n' } }],
  ['`origin` rend 1', { ...REMOTE, origin: { code: 1 } }],
  ['`origin` rend 0 sans adresse', { ...REMOTE, origin: { out: '\n' } }],
]

/** Le faux git et l'état de la mesure tel que le mod le garde (`kept` : celui d'avant ce chargement). */
const gitWorld = (on: any, first: Git, kept?: Record<string, unknown>) => {
  const g = Object.assign(fakeGit(on, first, ROOT), {
    sync: kept as Record<string, unknown> | undefined,
    /** Ce qu'une écriture de l'état attend avant de se faire (undefined : aucune attente). */
    hold: undefined as ((value: Record<string, unknown>) => Promise<void> | undefined) | undefined,
  })
  on('session.cwd', () => ({ value: ROOT }))
  let isKept = kept !== undefined
  on('state.get', async (_$: unknown, e: any, next: any) => {
    if (e.key !== 'sync' || !isKept) return next(e)
    const got = await next(e)
    return { ...got, value: { ...got.value, value: kept } }
  })
  on('state.set', async (_$: unknown, e: any, next: any) => {
    if (e.key === 'sync') {
      await g.hold?.(e.value)
      isKept = false
      g.sync = e.value
    }
    return next(e)
  })
  return g
}

const load = async ($: any, clock: any) => {
  await $.session.start({ cwd: ROOT, surface: null, isInteractive: true })
  await clock.advance(10)
}
/** Une commande git de Claude refait la mesure, sans attendre la minuterie. */
const again = async ($: any, clock: any) => {
  await $.tool.call({ tool: 'Bash', command: 'git merge x' } as any)
  await clock.advance(10)
}
const remoteOf = (g: { sync?: Record<string, unknown> }): unknown => g.sync?.remote ?? 'unread'

/** Une mission d'une autre discussion, son rapport validé, en pause : elle attend sa livraison. */
const validated = (now: number): Run => {
  const run = newRun('implement', now - 90_000, 'Mission de B')
  const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: now - 60_000 }
  const report = { ...run.phases[0]!, skill: 'compte-rendu', status: 'done' as const, startedAt: now - 50_000, finishedAt: now - 40_000, steps: [], items: [] }
  return { ...run, phases: [done, report], cursor: 1, status: 'paused', reportValidatedAt: now - 40_000, updatedAt: now - 1_000 } as Run
}

/** La discussion du COO ouverte sur ces missions, sans mission à elle. */
const atCoo = async ($: any, clock: any, w: World, runs: Run[]): Promise<string> => {
  writeBoard(w, b => ({ ...b, root: ROOT, runs }))
  // En mode `$.store`, le tableau vit sous la clé de sa racine, que le monde partagé laisse vide.
  w.mem[`${KEY}${ROOT.toLowerCase()}`] = w.mem[KEY]
  await load($, clock)
  const opening = await openCoo($, clock)
  await settle(clock, 6)
  return opening
}
const mount = ($: any) => $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
/** Clique « ▶ Livrer » ; `change` : ce qui arrive entre l'affichage de la carte et le clic. */
const deliver = async ($: any, clock: any, change = () => {}) => {
  const pane = await mount($)
  change()
  await pane.press({ key: 'coo-deliver' })
  await pane.unmount()
  await settle(clock, 2)
}
const deliveryOf = (w: World) => Object.entries(w.mem).filter(([k]) => k.startsWith('coo-delivery:')).map(([, v]) => v)

// ─── Ce que la mesure dit, réponse par réponse ────────────────────────────

for (const [name, git, state] of [
  ['`origin` a une adresse : « distant »', REMOTE, 'remote'],
  ['un dépôt où `origin` n’existe pas : « sans distant »', NO_ORIGIN, 'none'],
  ['un dépôt où `origin` n’existe pas, dit par un git d’avant 2.30 (code 128) : « sans distant »', { ...NO_ORIGIN, origin: { code: 128, err: "fatal: No such remote 'origin'\n" } }, 'none'],
  ['hors d’un dépôt : « sans git »', OUTSIDE, 'no-git'],
  ['hors d’un dépôt, à la limite d’un disque : « sans git »', { ...OUTSIDE, inside: { code: 128, err: 'fatal: not a git repository (or any parent up to mount point /Volumes)\nStopping at filesystem boundary (GIT_DISCOVERY_ACROSS_FILESYSTEM not set).\n' } }, 'no-git'],
] as [string, Git, string][])
  test(`la mesure : ${name}`, { timeoutMs: 30000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    world(on)
    const g = gitWorld(on, git)
    await load($, clock)
    expect(remoteOf(g)).toBe(state)
    expect(g.sync!.isGitHub).toBe(state === 'remote')
    // Le retard ne se mesure que face à un distant.
    expect(g.sync!.checkedAt === null).toBe(state !== 'remote')
  })

for (const [name, git] of FAILED)
  test(`lecture ratée, ${name} : « pas lu » au départ, puis la dernière valeur lue reste`, { timeoutMs: 30000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    world(on)
    on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false } }))
    const g = gitWorld(on, git)
    await load($, clock)
    // Une mission à elle : ses commandes git refont la mesure.
    await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
    expect(g.calls.some(c => c.args === INSIDE)).toBe(true)
    expect(remoteOf(g)).toBe('unread')
    for (const [read, state] of [[REMOTE, 'remote'], [NO_ORIGIN, 'none'], [OUTSIDE, 'no-git']] as const) {
      g.git = read
      await again($, clock)
      expect(remoteOf(g)).toBe(state)
      const before = JSON.stringify(g.sync)
      const count = g.calls.length
      g.git = git
      await again($, clock)
      // La lecture a eu lieu, et n'a rien changé.
      expect(g.calls.length).toBeGreaterThan(count)
      expect(JSON.stringify(g.sync)).toBe(before)
    }
  })

test('la lecture « dans un dépôt ? » fixe la langue de git ; les autres commandes gardent leur environnement', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  world(on)
  const g = gitWorld(on, REMOTE)
  await load($, clock)
  const same = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
  const [inside, others] = [g.calls.filter(c => c.args === INSIDE), g.calls.filter(c => c.args !== INSIDE)]
  expect(inside.length).toBeGreaterThan(0)
  for (const c of inside) expect(c.env).toEqual({ ...same, LC_ALL: 'C' })
  expect(others.some(c => c.args === ORIGIN) && others.some(c => c.args.startsWith('fetch'))).toBe(true)
  for (const c of others) expect(c.env).toEqual(same)
})

for (const hasRemote of [true, false, null])
  test(`un état gardé sous l’ancienne forme (${hasRemote}) se lit « pas lu » jusqu’à la mesure suivante`, { timeoutMs: 30000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    const w = world(on)
    const old = { behindMain: null, behindUpstream: null, branch: null, main: null, isOnMain: false, aheadMain: null, dir: null, remoteKey: null, askedFor: null, checkedAt: null, hasRemote, isGitHub: hasRemote }
    const g = gitWorld(on, SILENT, old)
    await atCoo($, clock, w, [validated(T0)])
    // La mesure du chargement est partie, et a raté : le clic part, comme pour « pas lu ».
    expect(g.calls.some(c => c.args === INSIDE)).toBe(true)
    await deliver($, clock)
    expect(w.toasts).toEqual(['◆ Livraison : /project:version lancé.'])
  })

// ─── Chez le COO, et au clic ──────────────────────────────────────────────

test('chez le COO, sans mission à lui : un `origin` ajouté ou retiré se voit à la veille suivante, sans `git fetch`', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const g = gitWorld(on, NO_ORIGIN)
  await atCoo($, clock, w, [validated(T0)])
  expect(remoteOf(g)).toBe('none')
  g.git = REMOTE
  await settle(clock, 6)
  expect(remoteOf(g)).toBe('remote')
  // Le reste de la mesure suit, sans `git fetch` : l'étape « pull request » d'une livraison en dépend.
  expect(g.sync).toEqual(expect.objectContaining({ isGitHub: true, isOnMain: false, checkedAt: expect.any(Number) }))
  g.git = OUTSIDE
  await settle(clock, 6)
  expect(remoteOf(g)).toBe('no-git')
  expect(g.sync).toEqual(expect.objectContaining({ isGitHub: false, checkedAt: null, behindMain: null, behindUpstream: null, remoteKey: null }))
  expect(g.calls.filter(c => c.args.startsWith('fetch'))).toEqual([])
})

for (const [name, git, isMeasured, hasPr] of [
  ['aucune de ses branches connue ici, sur `main` : rien n’est mesuré, pas d’étape « pull request »', { ...REMOTE, isUnfetched: true, branch: 'main' }, false, false],
  ['sa branche par défaut connue, sur `main` : mesuré, pas d’étape « pull request »', { ...REMOTE, branch: 'main' }, true, false],
  ['sa branche par défaut connue, sur une autre : mesuré, avec l’étape « pull request »', REMOTE, true, true],
] as [string, Git, boolean, boolean][])
  test(`un \`origin\` ajouté en route, ${name}`, { timeoutMs: 30000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    const w = world(on)
    const g = gitWorld(on, NO_ORIGIN)
    await atCoo($, clock, w, [validated(T0)])
    g.git = git
    await settle(clock, 12)
    expect(remoteOf(g)).toBe('remote')
    expect(g.sync!.checkedAt !== null).toBe(isMeasured)
    await deliver($, clock)
    expect((deliveryOf(w)[0] as any).steps.some((s: any) => s.key === 'pr')).toBe(hasPr)
  })

test('un `origin` ajouté en route, puis sa branche par défaut poussée : la veille suivante la mesure', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const g = gitWorld(on, NO_ORIGIN)
  await atCoo($, clock, w, [])
  g.git = { ...REMOTE, isUnfetched: true, branch: 'main' }
  await settle(clock, 12)
  expect(g.sync).toEqual(expect.objectContaining({ remote: 'remote', checkedAt: null }))
  g.git = { ...REMOTE, branch: 'main' }
  await settle(clock, 6)
  expect(g.sync).toEqual(expect.objectContaining({ remote: 'remote', isOnMain: true, checkedAt: expect.any(Number) }))
})

test('un `origin` ajouté en route, sa branche par défaut inconnue ici : chez un manager, une commande git de Claude le mesure', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  world(on)
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false } }))
  const g = gitWorld(on, NO_ORIGIN)
  await load($, clock)
  // Une mission à elle : ses commandes git refont la mesure.
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  // Ni `main` ni `master`, et pas d'`origin/HEAD` : git ne dit pas quelle branche est celle par défaut.
  g.git = { ...REMOTE, isUnfetched: true }
  await again($, clock)
  expect(g.sync).toEqual(expect.objectContaining({ remote: 'remote', main: null, isOnMain: false, checkedAt: expect.any(Number) }))
})

test('une veille où rien ne change n’écrit rien', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const g = gitWorld(on, REMOTE)
  await atCoo($, clock, w, [])
  const before = g.sync
  const reads = g.calls.filter(c => c.args === ORIGIN).length
  await settle(clock, 12)
  expect(g.calls.filter(c => c.args === ORIGIN).length).toBeGreaterThan(reads)
  expect(g.sync).toBe(before)
})

test('un `origin` retiré pendant le `git fetch` d’une mesure : la mesure finie ne le remet pas', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  let release = () => {}
  const g = gitWorld(on, { ...REMOTE, fetch: new Promise<void>(r => (release = r)) })
  await atCoo($, clock, w, [validated(T0)])
  expect(remoteOf(g)).toBe('remote')
  g.git = { ...NO_ORIGIN, fetch: g.git.fetch! }
  await settle(clock, 6)
  expect(remoteOf(g)).toBe('none')
  release()
  await settle(clock, 6)
  expect(remoteOf(g)).toBe('none')
  expect(g.sync!.checkedAt).toBeNull()
})

test('`origin` changé d’adresse pendant le `git fetch` d’une mesure : son retard, de l’ancienne adresse, ne s’écrit pas', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  let release = () => {}
  const g = gitWorld(on, { ...REMOTE, fetch: new Promise<void>(r => (release = r)) })
  await atCoo($, clock, w, [])
  g.git = { ...REMOTE, origin: { out: 'git@gitlab.com:me/proj.git\n' }, fetch: g.git.fetch! }
  await settle(clock, 6)
  expect(g.sync).toEqual(expect.objectContaining({ remote: 'remote', isGitHub: false, checkedAt: null }))
  g.git = { ...g.git, fetch: undefined }
  release()
  await clock.advance(10)
  expect(g.sync!.checkedAt).toBeNull()
  // La veille suivante demande la mesure de la nouvelle adresse.
  await settle(clock, 6)
  expect(g.sync).toEqual(expect.objectContaining({ remote: 'remote', isGitHub: false, checkedAt: expect.any(Number) }))
})

/** Un dépôt dont `origin` est ailleurs que sur GitHub. */
const GITLAB: Git = { ...REMOTE, origin: { out: 'git@gitlab.com:me/proj.git\n' } }

test('chez le COO, un `origin` déjà mesuré qui passe sur GitHub : pas d’étape « pull request » d’après la branche de l’ancienne adresse', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const g = gitWorld(on, GITLAB)
  await atCoo($, clock, w, [validated(T0)])
  expect(g.sync).toEqual(expect.objectContaining({ isGitHub: false, isOnMain: false, checkedAt: expect.any(Number) }))
  g.git = REMOTE
  await settle(clock, 6)
  await deliver($, clock)
  expect(w.toasts).toEqual(['◆ Livraison : /project:version lancé.'])
  expect((deliveryOf(w)[0] as any).steps.some((s: any) => s.key === 'pr')).toBe(false)
})

test('un `origin` qui passe sur GitHub : la mesure suivante l’écrit, avec la branche et le retard', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  world(on)
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '', stderr: '', interrupted: false } }))
  const g = gitWorld(on, GITLAB)
  await load($, clock)
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  g.git = { ...REMOTE, branch: 'main' }
  await again($, clock)
  expect(g.sync).toEqual(expect.objectContaining({ isGitHub: true, isOnMain: true }))
})

test('au clic, la présence est relue avant de décider, même pendant une mesure en cours', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  let release = () => {}
  const g = gitWorld(on, { ...REMOTE, fetch: new Promise<void>(r => (release = r)) })
  await atCoo($, clock, w, [validated(T0)])
  // `origin` retiré depuis la dernière veille ; la mesure du chargement attend encore son `git fetch`.
  g.git = { ...NO_ORIGIN, fetch: g.git.fetch! }
  const pane = await mount($)
  await pane.press({ key: 'coo-deliver' })
  await pane.unmount()
  expect(w.toasts).toEqual([REFUSED])
  expect(w.runs).toEqual([])
  expect(deliveryOf(w)).toEqual([])
  release()
  await settle(clock, 2)
})

test('une lecture partie avant une autre, revenue après elle, n’écrit rien', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const g = gitWorld(on, REMOTE)
  await atCoo($, clock, w, [validated(T0)])
  // La veille demande l'adresse d'`origin` ; git tarde à répondre.
  let answer = () => {}
  const late = { ...REMOTE.origin, after: new Promise<void>(r => (answer = r)) }
  g.git = { ...REMOTE, origin: late }
  const reads = g.calls.filter(c => c.args === ORIGIN).length
  await settle(clock, 6)
  expect(g.calls.filter(c => c.args === ORIGIN).length).toBe(reads + 1)
  // `origin` est retiré entre-temps ; le clic le lit avant elle.
  g.git = NO_ORIGIN
  await deliver($, clock)
  expect(w.toasts).toEqual([REFUSED])
  expect(remoteOf(g)).toBe('none')
  const kept = g.sync
  answer()
  await clock.advance(10)
  expect(g.sync).toBe(kept)
})

test('une lecture juge l’état que la précédente a fini d’écrire : la plus récente gagne, même quand l’écriture tarde', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const g = gitWorld(on, REMOTE)
  await atCoo($, clock, w, [validated(T0)])
  // La veille lit « sans distant » ; son écriture est encore en vol.
  let land = () => {}
  const flight = new Promise<void>(r => (land = r))
  let isInFlight = false
  g.hold = value => {
    if (value.remote !== 'none') return undefined
    isInFlight = true
    return flight
  }
  g.git = NO_ORIGIN
  await settle(clock, 6)
  expect(isInFlight).toBe(true)
  // `origin` est remis ; le clic le lit pendant ce temps.
  g.git = REMOTE
  const click = deliver($, clock)
  await clock.advance(10)
  land()
  await click
  expect(remoteOf(g)).toBe('remote')
  expect(w.toasts).toEqual(['◆ Livraison : /project:version lancé.'])
})

for (const [name, before, isGone] of [
  ['« distant » : le clic part', REMOTE, true],
  ['« sans distant » : le clic reste refusé', NO_ORIGIN, false],
  ['« sans git » : le clic reste refusé', OUTSIDE, false],
] as [string, Git, boolean][])
  test(`au clic, une relecture ratée laisse décider la dernière valeur lue, ${name}`, { timeoutMs: 30000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    const w = world(on)
    const g = gitWorld(on, REMOTE)
    await atCoo($, clock, w, [validated(T0)])
    // La carte porte le bouton ; la lecture du clic attend que la veille ait lu cette valeur, puis rate.
    let fail = () => {}
    const held = new Promise<void>(r => (fail = r))
    let reads = 0
    const pane = await mount($)
    g.git = { ...before, get inside() { return reads++ === 0 ? { throws: true, after: held } : before.inside } } as Git
    const click = pane.press({ key: 'coo-deliver' })
    await settle(clock, 8)
    expect(remoteOf(g)).toBe(before === REMOTE ? 'remote' : before === NO_ORIGIN ? 'none' : 'no-git')
    expect(reads).toBeGreaterThan(1)
    expect(w.toasts).toEqual([])
    fail()
    await click
    await pane.unmount()
    await settle(clock, 2)
    expect(w.toasts).toEqual([isGone ? '◆ Livraison : /project:version lancé.' : REFUSED])
    expect(w.runs).toEqual(isGone ? ['project:version'] : [])
  })

for (const [name, git, isGone] of [
  ['dépôt git sans `origin`', NO_ORIGIN, false],
  ['dossier sans git', OUTSIDE, false],
  ['dépôt avec `origin`', REMOTE, true],
] as [string, Git, boolean][])
  test(`clic « ▶ Livrer » d’une carte affichée avec \`origin\`, dans un ${name} au clic : ${isGone ? 'il part' : 'refusé, rien de lancé ni d’écrit'}`, { timeoutMs: 30000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    const w = world(on)
    const g = gitWorld(on, REMOTE)
    await atCoo($, clock, w, [validated(T0)])
    await deliver($, clock, () => void (g.git = git))
    expect(w.toasts).toEqual([isGone ? '◆ Livraison : /project:version lancé.' : REFUSED])
    expect(w.runs).toEqual(isGone ? ['project:version'] : [])
    expect(deliveryOf(w).length).toBe(isGone ? 1 : 0)
  })

test('un affichage ne lance aucune commande git', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const g = gitWorld(on, NO_ORIGIN)
  await atCoo($, clock, w, [validated(T0)])
  const count = g.calls.length
  expect(count).toBeGreaterThan(0)
  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await $.ui.mount({ plugin: PLUGIN, surface, ...PANE })
    expect(await pane.find({ key: 'coo-delivery-by-hand' })).toBeDefined()
    await pane.unmount()
  }
  expect(g.calls.length).toBe(count)
})
