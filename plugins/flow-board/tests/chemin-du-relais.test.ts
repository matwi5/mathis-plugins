import { expect, mock, test } from 'claude-code/testing'

import { activeRun } from '../hooks/basics.ts'
import { closingScript, relayFileSlug, relayReportNote } from '../hooks/closing.ts'
import { applyReport, emptyBoard, newRun, startLinkedGroups } from '../hooks/model.ts'
import { applyRelay, relayedReportKeys, reportFileName } from '../hooks/relay.ts'
import type { Board } from '../types'

// Piste relay1 (rétro « Pistes de rétro du 20/11 ») : la réponse au `report` d'un worker et celle que reçoit le
// manager ne nommaient pas le fichier du relais qui garde le compte rendu. Le code le dit depuis la 0.90.0 ; ce
// fichier le prouve sur les deux côtés, et ferme le cas où la réponse au manager retombait sur la forme courte
// `~/.claude/flow-board/relais` quand son mod ne connaît pas le dossier de Claude.

const TOOL = 'mcp__flow-board__flow'
const WT = '/repo/.claude/worktrees/groupe-x-A'
const JOB = '/var/jobs/abc/tmp'
const LOT = {
  tickets: [
    { id: 'a1', name: 'Premier' },
    { id: 'b1', name: 'Second' },
  ],
  groups: [
    { id: 'A', name: 'Code', tickets: ['a1'] },
    { id: 'B', name: 'Données', tickets: ['b1'] },
  ],
}

/** Le faux moteur d'un worker : celui de `rapport-par-chemin.test.ts`, réduit à ce que lit le dépôt d'un compte rendu. */
const world = (on: any) => {
  const mem: Record<string, unknown> = {}
  const files: Record<string, string> = {}
  const dirs = new Set([WT, JOB, '/repo'])
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: 's-fille' }))
  on('session.root', () => ({ value: WT }))
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'CLAUDE_JOB_DIR' ? JOB : undefined }) as any)
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  on('store.keys', () => ({ value: Object.keys(mem) }))
  on('fs.stat', (_$: unknown, e: { path: string }) => {
    if (dirs.has(e.path)) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } } as any
    if (!(e.path in files)) throw new Error(`ENOENT ${e.path}`)
    return { value: { kind: 'file', size: new TextEncoder().encode(files[e.path]!).length, mtimeMs: 1, isLink: false, realPath: e.path } } as any
  })
  on('fs.exists', (_$: unknown, e: { path: string }) => ({ value: e.path in files }) as any)
  on('fs.read', (_$: unknown, e: { path: string }) => {
    if (!(e.path in files)) throw new Error(`ENOENT ${e.path}`)
    return { value: files[e.path] } as any
  })
  on('fs.write', (_$: unknown, e: { path: string; text: string }) => {
    files[e.path] = e.text
    return { value: undefined } as any
  })
  on('fs.list', (_$: unknown, e: { path: string }) => ({
    value: Object.keys(files)
      .filter(p => p.startsWith(`${e.path}/`) && !p.slice(e.path.length + 1).includes('/'))
      .map(p => ({ name: p.slice(e.path.length + 1), kind: 'file', size: files[p]!.length, mtimeMs: 0, isLink: false })),
  }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }))
  return { mem, files }
}

/** La mission du groupe A, enregistrée par le manager, puis la déclaration de ce worker. */
const declared = async ($: any, mem: Record<string, unknown>): Promise<string> => {
  const run = { ...newRun('implement', 1_000, 'Pistes'), owner: 's-main' }
  const board: Board = applyReport({ ...emptyBoard('', 'p'), session: 's-main', deleted: [], runs: [run], activeId: run.id }, LOT, 2_000).board
  mem['board:'] = { ...board, activeId: null }
  const runId = activeRun(board)!.id
  await $.session.start({ cwd: '', surface: null, isInteractive: true })
  await $.tool.call({ tool: TOOL, delegate: runId, group: 'A', main: '[abc123]' } as any)
  return runId
}

/** Le chemin absolu du fichier du relais qui garde le compte rendu de ce worker, tel que le mod l'a écrit. */
const keptPath = (files: Record<string, string>, runId: string): string | undefined =>
  Object.keys(files).find(p => p.endsWith(`/flow-board/relais/${reportFileName(runId, 's-fille')}`))

test('la réponse au worker nomme le chemin absolu du relais, que le compte rendu vienne de "report" ou de "reportPath"', async ($, on) => {
  const clock = mock.clock(on, { now: 95_000_000 })
  const { mem, files } = world(on)
  const runId = await declared($, mem)
  const byText = ((await $.tool.call({ tool: TOOL, report: 'Groupe A : fait.' } as any)) as { result: string }).result
  // Ce fichier tourne en mode fichier (une copie du plugin sous un dossier .claude/) : le fichier du relais s'écrit.
  const path = keptPath(files, runId)
  expect(path?.startsWith('/')).toBe(true)
  expect(byText).toContain(`your whole final report is kept in the relay, in ${path}:`)
  await clock.advance(1_000)
  files[`${WT}/notes/compte-rendu.md`] = 'Groupe A : fait, relu.'
  const byPath = ((await $.tool.call({ tool: TOOL, reportPath: `${WT}/notes/compte-rendu.md` } as any)) as { result: string }).result
  expect(byPath).toContain(`your whole final report is kept in the relay, in ${path}:`)
  expect(byPath).not.toContain('~/.claude/flow-board/relais')
})

/** La session du worker du groupe A, de la forme qu'une fermeture lit (8 signes au moins). */
const SESSION = 'fa123456'

/** La mission du manager, son groupe A lancé, et un compte rendu gardé entier au relais par la session du worker. */
const managerSide = () => {
  const run0 = { ...newRun('implement', 1_000, 'Lot'), owner: 's' }
  const board: Board = applyReport({ ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run0], activeId: run0.id }, LOT, 2_000).board
  const linked = startLinkedGroups(board, ['A'], 5_000)!.board
  // La session du worker notée sur le lien du groupe, comme la note son premier appel.
  const sent: Board = { ...linked, runs: linked.runs.map(r => ({ ...r, groups: (r.groups ?? []).map(g => (g.id === 'A' && g.linked ? { ...g, linked: { ...g.linked, session: SESSION } } : g)) })) }
  const run = activeRun(sent)!
  let relay = applyRelay(undefined, run.id, SESSION, { kind: 'start', group: 'A' }, 5_500)!
  relay = applyRelay(relay, run.id, SESSION, { kind: 'report', text: 'Groupe A : fait.', isWhole: true }, 6_000)!
  return { sent, run, relay }
}

test('la réponse au manager nomme le chemin absolu du relais tant que le groupe n’est pas rendu, et à son retour', () => {
  const { sent, run, relay } = managerSide()
  const dir = '/srv/claude/flow-board/relais'
  const file = `${dir}/${reportFileName(run.id, SESSION)}`
  const before = applyReport(sent, { note: 'point' }, 7_000, { relay, relayDir: dir }).text
  expect(before).toContain(`[also kept whole in ${file}, its relay file]`)
  // Le retour du groupe : sa procédure de fermeture (par le script installé) dit où son compte rendu reste au relais.
  const script = closingScript.path
  closingScript.path = '/opt/poste/.claude/plugins/cache/m/flow-board/1.0.0/scripts/fermeture.mjs'
  try {
    const back = applyReport(sent, { returned: ['A'], set: [{ id: 'a1', status: 'done' }], security: { group: 'A', advised: false, why: 'rien à la limite du compte' } }, 8_000, { relay, relayDir: dir, isRepo: true }).text
    expect(back).toContain(`${dir}/${relayFileSlug(run.id)}.*.report.md`)
    expect(back).not.toContain('~/.claude/flow-board/relais')
  } finally {
    closingScript.path = script
  }
})

test('sans dossier de Claude connu chez le manager, jamais la forme courte : le chemin dit non montrable, avec son motif', () => {
  const { sent, run, relay } = managerSide()
  const pattern = `<Claude folder>/flow-board/relais/${relayFileSlug(run.id)}.*.report.md`
  const text = applyReport(sent, { note: 'point' }, 7_000, { relay, relayDir: null }).text
  expect(text).not.toContain('~/.claude/flow-board/relais')
  expect(text).toContain(`[also kept whole in its relay file, whose path this answer cannot show (the Claude folder could not be read here): ${pattern}]`)
  // Déjà cité : la ligne courte nomme le dossier par son motif, sans chemin de fichier.
  const again = applyReport(sent, { note: 'point' }, 7_500, { relay, relayDir: null, seenReports: new Set(relayedReportKeys(run, relay)) }).text
  expect(again).toContain(`(<Claude folder>/flow-board/relais/${relayFileSlug(run.id)}.<session>.entry.json;`)
  expect(again).toContain(`for every report kept whole (its relay file, whose path this answer cannot show (the Claude folder could not be read here): ${pattern})`)
  expect(again).not.toContain('~/.claude/flow-board/relais')
  // Coupé : le même renvoi au motif, et la consigne de demander la suite avant tout claude rm.
  const long = applyRelay(relay, run.id, SESSION, { kind: 'report', text: 'y'.repeat(20_000), isWhole: true }, 6_800)!
  const cut = applyReport(sent, { note: 'point' }, 7_000, { relay: long, relayDir: null }).text
  expect(cut).not.toContain('~/.claude/flow-board/relais')
  expect(cut).toContain(`[cut at 8000 of 20000 characters: the whole report is kept in its relay file, whose path this answer cannot show (the Claude folder could not be read here): ${pattern}; ask the session for the rest before any claude rm, which deletes its job folder]`)
})

test('sans dossier de Claude connu, la réponse au retour du groupe ne montre pas non plus la forme courte : le motif sous le dossier de Claude', () => {
  const { sent, run, relay } = managerSide()
  const script = closingScript.path
  closingScript.path = '/opt/poste/.claude/plugins/cache/m/flow-board/1.0.0/scripts/fermeture.mjs'
  try {
    const back = applyReport(sent, { returned: ['A'], set: [{ id: 'a1', status: 'done' }], security: { group: 'A', advised: false, why: 'rien à la limite du compte' } }, 8_000, { relay, relayDir: null, isRepo: true }).text
    expect(back).not.toContain('~/.claude/flow-board/relais')
    expect(back).toContain(`et entier dans <dossier de Claude>/flow-board/relais/${relayFileSlug(run.id)}.*.report.md (* : l’id de session que le worker lit chez lui) (chemin que cette réponse ne peut pas montrer : le dossier de Claude ne se lit pas ici) s’il a pu s’écrire`)
  } finally {
    closingScript.path = script
  }
  // Le dépôt du manager garde son groupe dans le motif ; une mission sans slug ne compose aucun nom de fichier.
  expect(relayReportNote('m1', true, 'A', null)).toContain('il est entier dans <dossier de Claude>/flow-board/relais/m1.manager-a-*.report.md (chemin que cette réponse ne peut pas montrer : le dossier de Claude ne se lit pas ici)')
  expect(relayReportNote('—', false, undefined, null)).toContain('(aucun fichier de <dossier de Claude>/flow-board/relais/ (chemin que cette réponse ne peut pas montrer : le dossier de Claude ne se lit pas ici) ne le garde entier pour cette mission)')
  for (const note of [relayReportNote('m1', true, 'A', null), relayReportNote('m1', false, undefined, null)]) expect(note).not.toContain('~/.claude')
})
