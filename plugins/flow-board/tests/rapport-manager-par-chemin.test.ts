// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { relayFileSlug } from '../hooks/closing.ts'
import { missionReportKey } from '../hooks/missions-coo.ts'
import { TOOL, settle, start, stored, world, type World } from './monde-coordination.ts'
import { storageMode } from './stockage.ts'

// Le manager qui a écrit le rapport de la mission dans un fichier le donne par son chemin (`reportPath` sans `group`),
// pendant le compte rendu, au lieu de le recopier dans `report`.
// Invariant : « Un chemin de compte rendu reçu par l'outil flow n'ouvre jamais un fichier hors des racines que le mod
// calcule lui-même (le worktree de la session, `CLAUDE_JOB_DIR`), résolues, ni par un lien, ni un fichier caché, ni
// au-delà des bornes de taille d'aujourd'hui ; le fichier lu n'est jamais écrit ni supprimé, et un chemin refusé ne
// dépose rien. »

const T0 = 410_000_000
const JOB = '/var/jobs/m1/tmp'
const REPORT = '# Compte rendu : Ma mission\n\n**En bref** : tout est fait.\n\n## Fait\n- Ticket 1 : fait.'

type Disk = { job?: string | null; links?: Record<string, string>; dirs?: string[] }

/** Le dossier temporaire (`env.get`) et l'état des fichiers et dossiers (`fs.stat`, liens résolus par `links`). */
const disk = (on: any, w: World, opts: Disk = {}) => {
  const links = opts.links ?? {}
  const dirs = new Set([JOB, '/elsewhere', ...(opts.dirs ?? [])])
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'CLAUDE_JOB_DIR' ? (opts.job === undefined ? JOB : (opts.job ?? undefined)) : undefined }) as any)
  on('fs.stat', (_$: unknown, e: { path: string }) => {
    const real = links[e.path] ?? e.path
    if (dirs.has(real)) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: real !== e.path, realPath: real } } as any
    if (!(real in w.files)) throw new Error(`ENOENT ${e.path}`)
    return { value: { kind: 'file', size: new TextEncoder().encode(w.files[real]!).length, mtimeMs: 1, isLink: real !== e.path, realPath: real } } as any
  })
}

/** Le rapport gardé de la mission (son fichier sous `flow-board/rapports/`, sinon `$.store`), sans sa ligne de tour. */
const keptOf = (w: World, runId: string): unknown => {
  const path = Object.keys(w.files).find(p => p.endsWith(`/flow-board/rapports/${relayFileSlug(runId)}.md`))
  const body = path ? w.files[path] : w.mem[missionReportKey(runId)]
  return typeof body === 'string' ? body.replace(/^<!-- flow-board report round [0-9.]+ -->\n/, '') : body
}

/** La mission de cette discussion, à son compte rendu. */
const atReport = async ($: any, clock: any, w: World): Promise<string> => {
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Ma mission', complete: true } as any)
  await $.skill.prompt({ skill: 'flow-board:compte-rendu', text: 'r' })
  await settle(clock, 1)
  return stored(w).activeId!
}

const say = async ($: any, input: Record<string, unknown>): Promise<string> => String(((await $.tool.call({ tool: TOOL, ...input } as any)) as any).result)

test('un fichier sous CLAUDE_JOB_DIR : le rapport est gardé, identique à celui de « report »', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  disk(on, w)
  const runId = await atReport($, clock, w)
  w.files[`${JOB}/rapport.md`] = REPORT
  const byPath = await say($, { reportPath: `${JOB}/rapport.md` })
  // Le mod hors d'un dossier .claude/ (le mode $.store) ne sait pas où est le dossier de Claude Code : il ne peut pas
  // vérifier que la racine ne le contient pas, et refuse (le cas prudent) ; le vrai mod est toujours installé dessous.
  if (storageMode() === '$.store') {
    expect(byPath).toContain('"reportPath" refused')
    return
  }
  expect(byPath).toMatch(/report is kept/i)
  expect(keptOf(w, runId)).toBe(REPORT.trim())
  // Le fichier lu n'est ni écrit ni supprimé.
  expect(w.files[`${JOB}/rapport.md`]).toBe(REPORT)
  const byReport = await say($, { report: REPORT })
  expect(byReport).toMatch(/report is kept/i)
  expect(keptOf(w, runId)).toBe(REPORT.trim())
})

for (const [name, setup, path] of [
  ['un fichier hors de CLAUDE_JOB_DIR', (w: World) => (w.files['/elsewhere/rapport.md'] = REPORT), '/elsewhere/rapport.md'],
  ['un fichier caché sous CLAUDE_JOB_DIR', (w: World) => (w.files[`${JOB}/.cache/rapport.md`] = REPORT), `${JOB}/.cache/rapport.md`],
  ['un fichier trop gros', (w: World) => (w.files[`${JOB}/gros.md`] = 'x'.repeat(200_001)), `${JOB}/gros.md`],
  ['un fichier ni .md ni .txt', (w: World) => (w.files[`${JOB}/rapport.json`] = REPORT), `${JOB}/rapport.json`],
] as const) {
  test(`${name} : refusé, rien n’est gardé`, { timeoutMs: 20000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    const w = world(on)
    disk(on, w)
    const runId = await atReport($, clock, w)
    setup(w)
    const out = await say($, { reportPath: path })
    expect(out).toContain('"reportPath" refused')
    expect(out).toContain('"report"')
    expect(keptOf(w, runId)).toBeUndefined()
  })
}

test('un lien sous CLAUDE_JOB_DIR qui mène hors de lui : refusé, rien n’est gardé', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  disk(on, w, { links: { [`${JOB}/rapport.md`]: '/elsewhere/rapport.md' } })
  const runId = await atReport($, clock, w)
  w.files['/elsewhere/rapport.md'] = REPORT
  const out = await say($, { reportPath: `${JOB}/rapport.md` })
  expect(out).toContain('"reportPath" refused')
  expect(keptOf(w, runId)).toBeUndefined()
})

// Le dossier de Claude Code tel que le mod le tire de son emplacement (sous un dossier .claude/, comme ce fichier).
const here = decodeURIComponent(new URL((import.meta as unknown as { url: string }).url).pathname)
const CLAUDE = here.slice(0, here.toLowerCase().indexOf('/.claude/') + '/.claude'.length)

// Chaque racine refusée porte un vrai fichier à lire : sans la garde, il serait lu et gardé.
for (const [name, job] of [
  ['le parent du dossier de Claude Code', CLAUDE.slice(0, CLAUDE.lastIndexOf('/'))],
  ['le dossier de Claude Code', CLAUDE],
  ['un dossier sous son flow-board', `${CLAUDE}/flow-board/rapports`],
  ['un dossier sous son flow-board écrit dans une autre casse', `${CLAUDE}/Flow-Board/rapports`],
] as const) {
  test(`CLAUDE_JOB_DIR est ${name} : refusé par la garde de la racine, rien n’est gardé`, { timeoutMs: 20000 }, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    const w = world(on)
    disk(on, w, { job, dirs: [job] })
    const runId = await atReport($, clock, w)
    w.files[`${job}/rapport.md`] = REPORT
    const out = await say($, { reportPath: `${job}/rapport.md` })
    expect(out).toContain('"reportPath" refused')
    // Le mode $.store ne sait pas où est le dossier de Claude Code : il refuse avant (sa propre raison).
    expect(out).toContain(storageMode() === '$.store' ? 'the Claude Code folder is unknown here' : 'holds the Claude Code folder or lies in its flow-board folder')
    expect(out).not.toContain('or by "reportPath"')
    expect(keptOf(w, runId)).toBeUndefined()
  })
}

test('le même chemin redonné après un changement du fichier : le rapport gardé est le nouveau', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  disk(on, w)
  const runId = await atReport($, clock, w)
  if (storageMode() === '$.store') return
  w.files[`${JOB}/rapport.md`] = REPORT
  expect(await say($, { reportPath: `${JOB}/rapport.md` })).toMatch(/report is kept/i)
  const next = `${REPORT}\n- Ticket 2 : fait.`
  w.files[`${JOB}/rapport.md`] = next
  expect(await say($, { reportPath: `${JOB}/rapport.md` })).toMatch(/report is kept/i)
  expect(keptOf(w, runId)).toBe(next.trim())
})

test('sans CLAUDE_JOB_DIR : refusé, la réponse dit de passer par « report »', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  disk(on, w, { job: null })
  const runId = await atReport($, clock, w)
  w.files[`${JOB}/rapport.md`] = REPORT
  const out = await say($, { reportPath: `${JOB}/rapport.md` })
  expect(out).toContain('"reportPath" refused')
  expect(out).toContain('CLAUDE_JOB_DIR')
  // Seul « report » se propose : un autre chemin serait refusé de même.
  expect(out).toContain('send it again, by "report" (no path can be read here for the report of the mission)')
  expect(out).not.toContain('or by "reportPath"')
  expect(keptOf(w, runId)).toBeUndefined()
})

test('hors du compte rendu : le refus d’aujourd’hui, le fichier n’est pas lu', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  disk(on, w)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Ma mission' } as any)
  await settle(clock, 1)
  w.files[`${JOB}/rapport.md`] = REPORT
  const out = await say($, { reportPath: `${JOB}/rapport.md` })
  expect(out).toContain('"reportPath" not read: only the worker of a group gives its final report by a path')
  expect(keptOf(w, stored(w).activeId!)).toBeUndefined()
})

test('« report » et « reportPath » ensemble : les deux refusés, rien n’est gardé', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  disk(on, w)
  const runId = await atReport($, clock, w)
  w.files[`${JOB}/rapport.md`] = REPORT
  const out = await say($, { reportPath: `${JOB}/rapport.md`, report: REPORT })
  expect(out).toContain('"report" and "reportPath" came together')
  expect(keptOf(w, runId)).toBeUndefined()
})

test('un spécialiste du manager : le chemin n’est pas lu', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  disk(on, w)
  const runId = await atReport($, clock, w)
  w.files[`${JOB}/rapport.md`] = REPORT
  const out = String(((await $.tool.call({ tool: TOOL, reportPath: `${JOB}/rapport.md`, agentId: 'agent-1' } as any)) as any).result)
  expect(out).toContain('"reportPath" not read')
  expect(keptOf(w, runId)).toBeUndefined()
})
