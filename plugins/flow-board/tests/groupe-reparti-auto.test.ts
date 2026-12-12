// Le cas du 23/11 rejoué en mode auto : le manager renvoie chez son worker un groupe rendu (appliquer des réponses), et
// l'auto s'éteignait « plus rien ne peut avancer sans toi » sans aucune question ouverte, pour ne jamais reprendre ; les
// tickets faits, le compte rendu n'était pas envoyé. Avec `reopened`, la pause ne tombe pas, et les derniers tickets
// faits puis le groupe rendu font partir le compte rendu. Ce fichier n'importe rien de neuf du mod : il tourne aussi
// contre le code d'avant le correctif (`scripts/check.sh --test … --contre`), où il échoue.

// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import type { Board } from '../types'
import { settle } from './horloge.ts'

const T0 = 170_000_000
const PLUGIN = 'flow-board'
const TOOL = 'mcp__flow-board__flow'
/** Le début du message de consigne que le mod envoie à Claude quand l'auto s'allume au repos. */
const BRIEF = '⚡ flow-board: the auto mode instructions for this mission'
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 200 }, view: {} },
} as const

const isBoardFile = (path: string): boolean => path.includes('/flow-board/parcours/')

/** Le moteur sous le plugin (celui de `relances-renvoi.test.ts`) : le board au fichier commun ou dans `$.store`, les textes que le mod envoie. */
const world = (on: any) => {
  const mem: Record<string, unknown> = {}
  const files: Record<string, string> = {}
  const disk: { board?: string; isUsed: boolean } = { isUsed: false }
  const commands: string[] = []
  const texts: string[] = []
  const notices: string[] = []
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: 'sa' }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = e.value === undefined ? undefined : JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  on('store.delete', (_$: unknown, e: { key: string }) => {
    delete mem[e.key]
    return { value: undefined }
  })
  on('fs.exists', (_$: unknown, e: { path: string }) => ({ value: isBoardFile(e.path) ? disk.board !== undefined : e.path in files }) as any)
  on('fs.read', (_$: unknown, e: { path: string }) => {
    if (isBoardFile(e.path)) {
      disk.isUsed = true
      if (disk.board === undefined) throw new Error(`EIO ${e.path}`)
      return { value: disk.board } as any
    }
    if (!(e.path in files)) throw new Error(`ENOENT ${e.path}`)
    return { value: files[e.path] } as any
  })
  on('fs.write', (_$: unknown, e: { path: string; text: string }) => {
    if (isBoardFile(e.path)) {
      disk.isUsed = true
      disk.board = e.text
    } else files[e.path] = e.text
    return { value: undefined } as any
  })
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 'sa' }))
  on('command.list', () => ({ value: [] }))
  on('command.run', (_$: unknown, e: { command: string }) => {
    commands.push(e.command)
    return { text: '' }
  })
  on('prompt.submit', (_$: unknown, e: { text: string }) => {
    if (e.text.startsWith(BRIEF)) return { text: e.text }
    texts.push(e.text)
    return { text: e.text }
  })
  on('prompt.fill', () => ({ isFilled: true }))
  on('prompt.suggest', () => ({ isShown: true }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.notify', (_$: unknown, e: { text: string }) => {
    notices.push(e.text)
    return { value: undefined }
  })
  on('turn.start', (_$: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))
  const stored = (): Board | undefined => (disk.isUsed && disk.board !== undefined ? JSON.parse(disk.board) : (mem['board:'] as Board | undefined))
  return { commands, texts, notices, stored }
}

const press = async ($: any, key: string) => {
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pane.press({ key })
  await pane.unmount()
}
let turns = 0
const turnEnd = async ($: any, clock: { advance: (ms: number) => Promise<void> }) => {
  turns += 1
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: `t${turns}`, reason: 'answer' })
  await settle(clock, 1)
}

const LOT = {
  tickets: [
    { id: 'a0', name: 'Worker prép', files: ['src/a.ts'] },
    { id: 'a1', name: 'Worker', files: ['src/a.ts'] },
    { id: 'b0', name: 'App prép', files: ['src/b.ts'] },
    { id: 'b1', name: 'App', files: ['src/b.ts'] },
  ],
  groups: [
    { id: 'A', name: 'Worker', tickets: ['a0', 'a1'], files: ['src/a.ts'] },
    { id: 'B', name: 'App', tickets: ['b0', 'b1'], files: ['src/b.ts'] },
  ],
}

/** Le lot découpé sous l'auto, A et B partis dans la première vague, puis rendus ; B rendu avec b1 encore en cours. */
const reopenedCase = async ($: any, on: any) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  await $.session.start({ cwd: '', surface: null, isInteractive: true })
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...LOT } as any)
  await press($, 'auto-on')
  await press($, 'auto-confirm')
  await $.tool.call({ tool: TOOL, complete: true } as any)
  await turnEnd($, clock)
  w.commands.length = 0
  // Le retour des deux groupes ; le manager renvoie aussitôt le worker de B appliquer des réponses (b1 en cours).
  await $.tool.call({
    tool: TOOL,
    set: [{ id: 'a0', status: 'done' }, { id: 'a1', status: 'done' }, { id: 'b0', status: 'done' }, { id: 'b1', status: 'doing' }],
    returned: ['A', 'B'],
    reviewed: ['A'],
    security: { group: 'A', advised: false, why: 'rien' },
  } as any)
  await $.tool.call({ tool: TOOL, security: { group: 'B', advised: false, why: 'rien' }, reopened: ['B'] } as any)
  await turnEnd($, clock)
  return { clock, ...w }
}

test('le cas du 23/11 : un groupe renvoyé chez son worker ne met pas l’auto en pause ; ses derniers tickets faits puis le groupe rendu font partir le compte rendu', { timeoutMs: 60000 }, async ($, on) => {
  const { clock, ...w } = await reopenedCase($, on)
  // Le worker de B travaille : bien au-delà du délai de la pause, l'auto reste allumé, et rien ne part.
  await settle(clock, 40)
  expect(w.stored()!.runs[0]!.auto?.offAt).toBeUndefined()
  expect(w.notices.filter(n => n.includes('plus rien ne peut avancer sans toi'))).toEqual([])
  expect(w.commands).toEqual([])
  // Le worker de B a fini : ses tickets faits, sa revue faite là-bas, le groupe rendu ; le compte rendu part.
  await $.tool.call({ tool: TOOL, set: [{ id: 'b1', status: 'done' }], returned: ['B'], reviewed: ['B'] } as any)
  await turnEnd($, clock)
  expect(w.commands).toEqual(['flow-board:compte-rendu'])
})

test('un groupe renvoyé chez son worker se montre « en cours » comme un groupe confié, sans bouton « Annuler » ni « ↗ Worker »', { timeoutMs: 60000 }, async ($, on) => {
  await reopenedCase($, on)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  expect(await ui.find({ type: 'Text', text: /^↗.en cours · worker$/ })).toBeDefined()
  expect(await ui.find({ key: 'group-linked-cancel-B' })).toBeUndefined()
  expect(await ui.find({ key: 'launch-linked-B' })).toBeUndefined()
  await ui.unmount()
})
