// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { previewSince } from '../hooks/delivery.ts'
import { newRun } from '../hooks/model.ts'
import { noRemotePath } from '../hooks/no-remote-store.ts'
import type { Run } from '../types'
import { NO_ORIGIN, OUTSIDE, REMOTE, SILENT, fakeGit, type Commit, type Git } from './faux-git.ts'
import { KEY, PANE, PLUGIN, openCoo, settle, world, writeBoard, type World } from './monde-coordination.ts'

// L'aperçu des commits de la carte « ▶ Livrer » dans un projet sans dépôt distant qui a déclaré sa livraison. Invariant :
// « L'aperçu sans dépôt distant ne lance que des lectures de git, et la seule valeur lue ailleurs qui entre dans une de ses
// commandes est une date de début de mission, vérifiée comme un nombre avant d'y entrer. »

const T0 = 500_000_000
const ROOT = '/proj'
const CASE = noRemotePath('/h/.claude', ROOT)
const CHANGED = '◆ Rien ne part : ce qui partira a changé depuis l’affichage ; relis la carte, puis reclique.'
const from = (title: string): string => `Commits depuis le début de « ${title} » : pas de dépôt distant auquel comparer.`

/** Une mission d'une autre discussion, son rapport validé, en pause : elle attend sa livraison. */
const validated = (id: string, title: string, startedAt: number): Run => {
  const run = newRun('implement', startedAt, title)
  const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: T0 - 60_000 }
  const report = { ...run.phases[0]!, skill: 'compte-rendu', status: 'done' as const, startedAt: T0 - 50_000, finishedAt: T0 - 40_000, steps: [], items: [] }
  return { ...run, id, phases: [done, report], cursor: 1, status: 'paused', reportValidatedAt: T0 - 40_000, updatedAt: T0 - 1_000 } as Run
}
/** Une mission active dans une autre discussion, sans rapport. */
const unfinished = (id: string, title: string, startedAt: number): Run => ({ ...newRun('implement', startedAt, title), id, status: 'active', owner: 'session-B', updatedAt: T0 }) as Run

const M1 = validated('mission-1', 'Mission une', T0 - 900_000)
/** Un commit fait `ago` secondes avant maintenant. */
const commit = (sha: string, ago: number, subject = `sujet ${sha}`): Commit => ({ sha, at: T0 / 1000 - ago, subject })

/** Pose ces missions, au fichier commun comme dans `$.store`, où le tableau vit sous la clé de sa racine. */
const putRuns = (w: World, runs: Run[]) => {
  writeBoard(w, b => ({ ...b, root: ROOT, runs }))
  w.mem[`${KEY}${ROOT}`] = w.mem[KEY]
}

/** Le COO ouvert sur ces missions, dans un dépôt dont git donne ces commits, la case cochée sauf dit autrement. */
const atCoo = async ($: any, on: any, { git = NO_ORIGIN, isOn = true, runs = [M1], log }: { git?: Git; isOn?: boolean; runs?: Run[]; log?: Commit[] } = {}) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  on('session.cwd', () => ({ value: ROOT }))
  on('session.repo', () => ({ value: { root: ROOT, remote: null, internal: false, name: null } }))
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/h' : undefined }))
  const g = fakeGit(on, { ...git, ...(log ? { log } : {}) }, ROOT)
  w.files[CASE] = JSON.stringify({ v: 1, root: ROOT, on: isOn, at: T0 - 60_000 })
  putRuns(w, runs)
  await $.session.start({ cwd: ROOT, surface: null, isInteractive: true })
  await clock.advance(10)
  await openCoo($, clock)
  await settle(clock, 6)
  return { w, g, clock }
}
type At = Awaited<ReturnType<typeof atCoo>>

const mount = ($: any) => $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
const textsOf = async (pane: any): Promise<string[]> => ((await pane.findAll({ type: 'Text' })) as any[]).map(t => String(t.props.text ?? t.text ?? '').replace(/\u00a0/g, ' '))
const shown = async ($: any): Promise<string> => {
  const pane = await mount($)
  const all = (await textsOf(pane)).join('\n')
  await pane.unmount()
  return all
}
/** Les lectures propres à cet aperçu : la liste et le compte depuis une date. */
const sinceCalls = (a: At): string[] => a.g.calls.map(c => c.args).filter(c => c.includes('--max-age'))
/** Celles de la liste ou du compte, quelle que soit la plage. */
const logCalls = (a: At): string[] => a.g.calls.map(c => c.args).filter(c => /^(log|rev-list) --no-merges/.test(c))

/**
 * Clique « ▶ Livrer » sur la carte affichée, puis laisse la veille voir `change` avant que le clic compare sa clé : sa première
 * lecture du distant attend, celles de la veille répondent.
 */
const staleClick = async ($: any, a: At, change: () => void) => {
  let release = () => {}
  const held = new Promise<void>(r => (release = r))
  const now = a.g.git
  let reads = 0
  a.g.git = { ...now, get inside() { return reads++ === 0 ? { ...now.inside, after: held } : now.inside } } as Git
  const pane = await mount($)
  const pressed = pane.press({ key: 'coo-deliver' })
  await settle(a.clock, 1)
  expect(reads).toBeGreaterThan(0)
  a.g.git = now
  change()
  await settle(a.clock, 7)
  release()
  await pressed
  await pane.unmount()
}

// ─── Le calcul ────────────────────────────────────────────────────────────

test('la plus ancienne mission à livrer, et son début en secondes, arrondi à celle du dessus', () => {
  const at = (id: string, startedAt: unknown) => ({ id, title: `T ${id}`, startedAt: startedAt as number })
  expect(previewSince([])).toBeNull()
  expect(previewSince([at('a', 5_000), at('b', 2_001), at('c', 9_000)])).toEqual({ id: 'b', title: 'T b', seconds: 3 })
  // Deux débuts dans la même seconde : le plus ancien quand même ; le même début : la première.
  expect(previewSince([at('a', 2_900), at('b', 2_100)])?.id).toBe('b')
  expect(previewSince([at('a', 2_000), at('b', 2_000)])).toEqual({ id: 'a', title: 'T a', seconds: 2 })
  for (const bad of [undefined, null, NaN, Infinity, -1, 1e300, '5000', '5000 --output=/x', {}, []]) {
    expect(previewSince([at('a', bad)])).toBeNull()
    // Une seule hors forme : la plus ancienne ne se sait plus.
    expect(previewSince([at('b', 5_000), at('a', bad)])).toBeNull()
  }
})

// ─── La carte ─────────────────────────────────────────────────────────────

test('les commits depuis le début de la plus ancienne mission, rangés par mission, sous la phrase qui dit d’où elle compte', { timeoutMs: 30000 }, async ($, on) => {
  const m2 = validated('mission-2', 'Mission deux', T0 - 300_000)
  const a = await atCoo($, on, { runs: [m2, M1], log: [commit('c3', 100), commit('c2', 500), commit('c1', 899), commit('c0', 901)] })
  const said = await shown($)
  const order = [from('Mission une'), 'hors mission : 1 commit', 'c3 sujet c3', '« Mission une » : 2 commits', 'c2 sujet c2 · c1 sujet c1'].map(t => said.indexOf(t))
  expect(order.every(i => i >= 0)).toBe(true)
  expect(order).toEqual([...order].sort((x, y) => x - y))
  expect(said).not.toContain('sujet c0')
  expect(said).toContain('prête')
  // Des lectures, la date en entier de secondes, sans les fusions.
  expect([...new Set(sinceCalls(a))]).toEqual([
    `rev-list --no-merges --count --no-show-signature --max-age=${T0 / 1000 - 900} HEAD --`,
    `log --no-merges --max-count=60 --format=%h%x1f%ct%x1f%s --no-show-signature --max-age=${T0 / 1000 - 900} HEAD --`,
  ])
  // Rien n'a changé : pas de relecture à la veille suivante.
  const read = sinceCalls(a).length
  await settle(a.clock, 12)
  expect(sinceCalls(a)).toHaveLength(read)
})

test('aucun commit depuis cette date : la phrase seule ; un commit : son compte au singulier', { timeoutMs: 30000 }, async ($, on) => {
  const a = await atCoo($, on, { log: [commit('c0', 2_000)] })
  const none = await shown($)
  expect(none).toContain(from('Mission une'))
  expect(none).not.toMatch(/\d+ commits?/)
  a.g.git = { ...a.g.git, log: [commit('c1', 10), commit('c0', 2_000)] }
  await settle(a.clock, 6)
  expect(await shown($)).toContain('« Mission une » : 1 commit\n')
})

test('au-delà du plafond : « et N commits de plus »', { timeoutMs: 30000 }, async ($, on) => {
  await atCoo($, on, { log: Array.from({ length: 63 }, (_, i) => commit(`c${i}`, 10 + i)) })
  const said = await shown($)
  expect(said).toContain('« Mission une » : 60 commits')
  expect(said).toContain('et 3 commits de plus')
})

for (const broken of ['isLogBroken', 'isCountBroken'] as const)
  test(`lecture ratée (${broken}) : la phrase seule, relue à la veille suivante, et la carte vide ne se clique plus une fois les commits lus`, { timeoutMs: 30000 }, async ($, on) => {
    const a = await atCoo($, on, { git: { ...NO_ORIGIN, [broken]: true }, log: [commit('c1', 10)] })
    const before = await shown($)
    expect(before).toContain(from('Mission une'))
    expect(before).not.toContain('sujet c1')
    await staleClick($, a, () => void (a.g.git = { ...a.g.git, [broken]: false }))
    expect(a.w.toasts).toEqual([CHANGED])
    expect(a.w.runs).toEqual([])
    expect(await shown($)).toContain('sujet c1')
  })

test('« Mieux vaut attendre » : une mission pas finie dont un commit de cet aperçu tombe dans sa fenêtre', { timeoutMs: 30000 }, async ($, on) => {
  const late = unfinished('mission-3', 'Mission en cours', T0 - 200_000)
  const a = await atCoo($, on, { runs: [M1, late], log: [commit('c1', 500)] })
  // Le commit d'avant son début ne la signale pas.
  expect(await shown($)).toContain('sujet c1')
  expect(await shown($)).not.toContain('Mieux vaut attendre')
  a.g.git = { ...a.g.git, log: [commit('c2', 100), commit('c1', 500)] }
  await settle(a.clock, 6)
  expect(await shown($)).toContain('Mieux vaut attendre : « Mission en cours » pas finie, des commits partent.')
})

test('« Mieux vaut attendre » : une mission sans activité depuis le premier commit listé, commencée avant cet aperçu, dont les commits d’avant ne sont pas listés', { timeoutMs: 30000 }, async ($, on) => {
  const early = { ...unfinished('mission-3', 'Commencée avant', T0 - 950_000), updatedAt: T0 - 920_000 }
  // Commencée après, tous ses commits seraient listés : sans activité depuis, elle n'en a aucun.
  const late = { ...unfinished('mission-4', 'Commencée après', T0 - 800_000), updatedAt: T0 - 700_000 }
  await atCoo($, on, { runs: [M1, early, late], log: [commit('c1', 500), commit('c0', 940)] })
  const said = await shown($)
  expect(said).not.toContain('sujet c0')
  expect(said).toContain('Mieux vaut attendre : « Commencée avant » pas finie, des commits partent.')
})

test('la branche suit celle d’un distant d’un autre nom : l’aperçu compare à elle, sans phrase', { timeoutMs: 30000 }, async ($, on) => {
  const log = [commit('c3', 10), commit('c2', 20), commit('c1', 2_000), commit('c0', 3_000)]
  const a = await atCoo($, on, { git: { ...NO_ORIGIN, upstream: { ref: 'refs/remotes/github/main', has: ['c2', 'c0'] } }, log })
  const said = await shown($)
  expect(said).toContain('sujet c3')
  expect(said).toContain('sujet c1')
  expect(said).not.toContain('sujet c2')
  expect(said).not.toContain('sujet c0')
  expect(said).not.toContain('Commits depuis le début')
  expect(sinceCalls(a)).toEqual([])
  // git ne dit plus si la branche en suit une : rien de listé, et pas « pas de dépôt distant ».
  const github = a.g.git
  a.g.git = { ...github, isUpstreamSilent: true }
  await settle(a.clock, 6)
  const unread = await shown($)
  expect(unread).toContain('prête')
  expect(unread).not.toContain('sujet c')
  expect(unread).not.toContain('Commits depuis le début')
  expect(sinceCalls(a)).toEqual([])
  // Une branche suivie de ce dépôt même n'est pas un distant.
  a.g.git = { ...github, upstream: { ref: 'refs/heads/main', has: ['c2', 'c0'] } }
  await settle(a.clock, 6)
  const local = await shown($)
  expect(local).toContain(from('Mission une'))
  expect(local).toContain('sujet c2')
  expect(local).not.toContain('sujet c1')
})

test('la branche suit celle d’un distant d’un autre nom : un début de mission illisible n’y change rien, aucune date ne sert', { timeoutMs: 30000 }, async ($, on) => {
  const odd = { ...validated('mission-2', 'Mission deux', T0 - 300_000), startedAt: 1e300 }
  const a = await atCoo($, on, { git: { ...NO_ORIGIN, upstream: { ref: 'refs/remotes/github/main', has: [] } }, runs: [M1, odd], log: [commit('c1', 2_000)] })
  expect(await shown($)).toContain('sujet c1')
  expect(sinceCalls(a)).toEqual([])
})

for (const bad of ['5000 --output=/x', 1e300, -5] as unknown[])
  test(`un début hors forme (${JSON.stringify(bad)}) ne lance aucune lecture depuis une date : rien de listé`, { timeoutMs: 30000 }, async ($, on) => {
    const a = await atCoo($, on, { runs: [M1, { ...validated('mission-2', 'Mission deux', T0 - 300_000), startedAt: bad as number }], log: [commit('c1', 10)] })
    expect(logCalls(a)).toEqual([])
    expect(a.g.calls.filter(c => c.args.includes(String(bad)))).toEqual([])
    // La carte est bien là, avec les deux missions.
    const said = await shown($)
    expect(said).toMatch(/Livraison de « Mission (une|deux) », « Mission (une|deux) »/)
    expect(said).toContain('prête')
    expect(said).not.toContain('sujet c')
    expect(said).not.toContain('Commits depuis le début')
  })

// ─── La clé de la carte ───────────────────────────────────────────────────

for (const [name, change] of [
  ['un commit de plus', a => void (a.g.git = { ...a.g.git, log: [commit('c2', 5), commit('c1', 10)] })],
  ['une autre plus ancienne mission à livrer', a => putRuns(a.w, [M1, validated('mission-0', 'Mission zéro', T0 - 950_000)])],
] as [string, (a: At) => void][])
  test(`${name} : le clic sur la carte d’avant est refusé`, { timeoutMs: 30000 }, async ($, on) => {
    const a = await atCoo($, on, { log: [commit('c1', 10)] })
    await staleClick($, a, () => change(a))
    expect(a.w.toasts).toEqual([CHANGED])
    expect(a.w.runs).toEqual([])
    // La carte relue, elle, se clique.
    const pane = await mount($)
    await pane.press({ key: 'coo-deliver' })
    await pane.unmount()
    expect(a.w.runs).toEqual(['project:version'])
  })

// La façon de livrer change dans les secondes qui précèdent la veille suivante : la carte affichée ne dit plus ce qui partira.
for (const [name, start, change] of [
  ['un `origin` ajouté', {}, a => void (a.g.git = { ...a.g.git, ...REMOTE })],
  ['la case cochée, la carte prête sans son aperçu', { isOn: false }, a => void (a.w.files[CASE] = JSON.stringify({ v: 1, root: ROOT, on: true, at: T0 }))],
  ['`origin` retiré, la case cochée', { git: REMOTE }, a => void (a.g.git = { ...a.g.git, ...NO_ORIGIN })],
] as [string, { git?: Git; isOn?: boolean }, (a: At) => void][])
  test(`${name} après la dernière veille : le clic est refusé, puis part une fois la carte relue`, { timeoutMs: 30000 }, async ($, on) => {
    const a = await atCoo($, on, { ...start, log: [commit('c1', 10)] })
    // La case cochée fait paraître le bouton : cette carte-là se dessine après le changement, les autres avant.
    const drawn = start.isOn === false ? null : await mount($)
    change(a)
    const pane = drawn ?? (await mount($))
    await pane.press({ key: 'coo-deliver' })
    await pane.unmount()
    expect(a.w.toasts).toEqual([CHANGED])
    expect(a.w.runs).toEqual([])
    await settle(a.clock, 7)
    const again = await mount($)
    await again.press({ key: 'coo-deliver' })
    await again.unmount()
    expect(a.w.runs).toEqual(['project:version'])
  })

test('la case cochée juste avant le clic, et une veille qui refait l’aperçu pendant qu’il la relit : refusé quand même', { timeoutMs: 30000 }, async ($, on) => {
  const a = await atCoo($, on, { isOn: false, log: [commit('c1', 10)] })
  a.w.files[CASE] = JSON.stringify({ v: 1, root: ROOT, on: true, at: T0 })
  const pane = await mount($)
  // La lecture de la case par le clic attend ; celles de la veille répondent, et l'aperçu devient celui de la case cochée.
  let release = () => {}
  const held = new Promise<void>(r => (release = r))
  let reads = 0
  a.w.probe.slowRead = place => (place === CASE && reads++ === 0 ? held : undefined)
  const pressed = pane.press({ key: 'coo-deliver' })
  await settle(a.clock, 7)
  expect(sinceCalls(a).length).toBeGreaterThan(0)
  release()
  await pressed
  await pane.unmount()
  expect(a.w.toasts).toEqual([CHANGED])
  expect(a.w.runs).toEqual([])
})

test('« pas lu », puis un `origin` lu au clic : la même façon de livrer, le clic part', { timeoutMs: 30000 }, async ($, on) => {
  const a = await atCoo($, on, { git: SILENT })
  const pane = await mount($)
  a.g.git = { ...a.g.git, ...REMOTE }
  await pane.press({ key: 'coo-deliver' })
  await pane.unmount()
  expect(a.w.runs).toEqual(['project:version'])
})

// ─── Hors de ce cas, rien de neuf ─────────────────────────────────────────

for (const [name, git, isOn] of [['case décochée', NO_ORIGIN, false], ['hors git', OUTSIDE, true], ['« pas lu »', SILENT, true]] as [string, Git, boolean][])
  test(`${name} : aucune lecture depuis une date, pas de phrase`, { timeoutMs: 30000 }, async ($, on) => {
    const a = await atCoo($, on, { git, isOn, log: [commit('c1', 10)] })
    // La veille a bien tourné : git a été interrogé.
    expect(a.g.calls.length).toBeGreaterThan(0)
    expect(sinceCalls(a)).toEqual([])
    expect(await shown($)).not.toContain('Commits depuis le début')
  })

test('avec un distant, case cochée : les commits absents du distant, comme avant, sans phrase', { timeoutMs: 30000 }, async ($, on) => {
  const a = await atCoo($, on, { git: REMOTE, log: [commit('c1', 10), commit('c0', 5_000)] })
  expect(sinceCalls(a)).toEqual([])
  expect([...new Set(logCalls(a))]).toEqual(['rev-list --no-merges --count origin/HEAD..HEAD', 'log --no-merges --max-count=60 --format=%h%x1f%ct%x1f%s origin/HEAD..HEAD'])
  const said = await shown($)
  expect(said).toContain('sujet c1')
  expect(said).toContain('sujet c0')
  expect(said).not.toContain('Commits depuis le début')
})
