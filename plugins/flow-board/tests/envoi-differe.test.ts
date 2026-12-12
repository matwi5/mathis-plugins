// L'envoi d'une vague de l'auto qu'un tour ouvert arrête après sa marque : il n'est plus annulé puis refait sous le
// numéro 2. Sa marque et sa note restent ; il part à la fin de ce tour, une fois, sous son numéro ; une condition du
// départ qui ne tient plus l'annule comme avant (numéro gardé). Invariant : une même action auto (phase, vague, groupe,
// revue) n'est jamais envoyée deux fois.

// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { AUTO_STALE_MS, cancelDeferredWave, deferredMarkState, raiseStaleAutoSends, resendAutoMark, STALE_PREFIX, type DeferredWave } from '../hooks/model.ts'
import type { Board, Run } from '../types'
import { settle } from './horloge.ts'

const T0 = 150_000_000
const PLUGIN = 'flow-board'
const TOOL = 'mcp__flow-board__flow'
const BRIEF = '⚡ flow-board: the auto mode instructions for this mission'
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 160 }, view: {} },
} as const

const isBoardFile = (path: string): boolean => path.includes('/flow-board/parcours/')

/**
 * Le moteur sous le plugin, comme celui de `vagues-auto.test.ts`, plus une couture : `opener.arm()` fait ouvrir un tour
 * du fil principal à la prochaine écriture d'un fichier qui n'est pas celui des missions (le fichier des choix ou un
 * brief, que la vague écrit après sa marque et avant le contrôle de son départ).
 */
const world = ($: any, on: any, clock: { advance: (ms: number) => Promise<void> }) => {
  const mem: Record<string, unknown> = {}
  const files: Record<string, string> = {}
  const disk: { board?: string; isUsed: boolean } = { isUsed: false }
  const commands: string[] = []
  const texts: string[] = []
  // `isWriteFailing` : les écritures hors du fichier des missions (fichier des choix, briefs) échouent.
  // `askSeconds` : le temps, en secondes d'horloge, que la personne met à répondre à une question à boutons.
  // `key` : la clé de la marque dont l'écriture ouvre le tour.
  const opener = { isPending: false, isArmed: false, turns: 0, askSeconds: 0, key: 'groups:A#1+B#1' }
  on('tool.call', { tool: 'AskUserQuestion' }, async () => {
    await settle(clock, opener.askSeconds)
    return { result: 'ok' }
  })
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: 'sa' }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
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
  // Le tour s'ouvre pendant la sauvegarde qui écrit la marque de la vague, avant le contrôle de son départ.
  const openOn = async (text: string) => {
    if (!opener.isArmed || !text.includes(opener.key)) return
    opener.isArmed = false
    opener.turns += 1
    await $.turn.start({ text: 'réveil d’une autre session', turnId: `w${opener.turns}` })
  }
  on('store.set', async (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = e.value === undefined ? undefined : JSON.parse(JSON.stringify(e.value))
    if (e.key === 'board:') await openOn(JSON.stringify(e.value ?? null))
    return { value: undefined }
  })
  on('fs.write', async (_$: unknown, e: { path: string; text: string }) => {
    if (isBoardFile(e.path)) {
      disk.isUsed = true
      disk.board = e.text
      await openOn(e.text)
    } else files[e.path] = e.text
    return { value: undefined } as any
  })
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 'sa' }))
  on('command.list', () => ({ value: [] }))
  on('command.run', (_$: unknown, e: { command: string }) => {
    commands.push(e.command)
    // Armée par le test avant la fin du tour du découpage : le tour s'ouvre après la compaction, à l'écriture des choix.
    if (e.command === 'compact' && opener.isPending) {
      opener.isPending = false
      opener.isArmed = true
    }
    return { text: '' }
  })
  on('session.repo', () => ({ value: { root: '/proj', remote: null, internal: false, name: null } }))
  on('prompt.submit', (_$: unknown, e: { text: string }) => {
    if (!e.text.startsWith(BRIEF)) texts.push(e.text)
    return { text: e.text }
  })
  on('prompt.fill', () => ({ isFilled: true }))
  on('prompt.suggest', () => ({ isShown: true }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: undefined }))
  on('turn.start', (_$: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))
  const stored = (): Board | undefined => (disk.isUsed && disk.board !== undefined ? JSON.parse(disk.board) : (mem['board:'] as Board | undefined))
  return { mem, commands, texts, stored, opener }
}

const press = async ($: any, key: string) => {
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pane.press({ key })
  await pane.unmount()
}

let turns = 0
const turnEnd = async ($: any, clock: { advance: (ms: number) => Promise<void> }, o: { turnId?: string; isAborted?: boolean } = {}) => {
  turns += 1
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: o.isAborted === true, turnId: o.turnId ?? `t${turns}`, reason: 'answer' })
  await settle(clock, 1)
}

/** Deux groupes indépendants : la première vague les porte tous les deux. */
const LOT = {
  tickets: [
    { id: 'a1', name: 'Worker', files: ['src/a.ts'] },
    { id: 'b1', name: 'App', files: ['src/b.ts'] },
  ],
  groups: [
    { id: 'A', name: 'Worker', tickets: ['a1'], files: ['src/a.ts'] },
    { id: 'B', name: 'App', tickets: ['b1'], files: ['src/b.ts'] },
  ],
}

/**
 * Une mission découpée en groupes sous l'auto, dans un dépôt : à la fin du tour du découpage, la compaction part, puis
 * la vague, dont la marque et la note s'écrivent avant qu'un tour s'ouvre (`opener`, armé ici).
 */
const deferred = async ($: any, on: any, o: { isArmed?: boolean } = {}) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world($, on, clock)
  await $.session.start({ cwd: '', surface: null, isInteractive: true })
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...LOT } as any)
  await press($, 'auto-on')
  await press($, 'auto-confirm')
  await $.tool.call({ tool: TOOL, complete: true } as any)
  w.opener.isPending = o.isArmed !== false
  await turnEnd($, clock)
  // Le temps que la sauvegarde suivante écrive ce que le mod a changé pendant le tour ouvert.
  await settle(clock, 5)
  expect(w.commands).toEqual(['compact'])
  return { clock, ...w }
}

const runOf = (w: { stored: () => Board | undefined }) => w.stored()!.runs[0]!
const groupOf = (w: { stored: () => Board | undefined }, id: string) => runOf(w).groups!.find(g => g.id === id)!
const cancelled = (w: { stored: () => Board | undefined }) => runOf(w).log.filter(l => l.text.includes('à un worker annulé'))
const waveMarks = (w: { stored: () => Board | undefined }) => ((runOf(w).autoSent ?? []) as { key: string; startedAt?: number }[]).filter(m => m.key.startsWith('groups:'))

test('Un tour ouvert après la marque de la vague : rien ne part, rien ne se défait ; à sa fin, la vague part une fois, sous le numéro 1', { timeoutMs: 40000 }, async ($, on) => {
  const w = await deferred($, on)
  // Le tour ouvert : la vague attend, sa marque et sa note restent, aucune ligne « annulé ».
  expect(w.opener.turns).toBe(1)
  expect(w.texts).toEqual([])
  expect(waveMarks(w)).toEqual([expect.objectContaining({ key: 'groups:A#1+B#1' })])
  expect(waveMarks(w)[0]!.startedAt).toBeUndefined()
  expect(groupOf(w, 'A').linked).toBeDefined()
  expect(groupOf(w, 'B').linked).toBeDefined()
  expect(cancelled(w)).toEqual([])
  // La fin du tour du réveil : la vague part, une fois, sous son numéro (worktree et titre sans « -2 » ni « envoi 2 »).
  await turnEnd($, w.clock, { turnId: 'w1' })
  expect(w.texts.length).toBe(1)
  expect(w.texts[0]).toContain('Groupe A (Worker)')
  expect(w.texts[0]).toContain('Groupe B (App)')
  expect(w.texts[0]).not.toContain('-A-2')
  expect(w.texts[0]).not.toContain('envoi 2')
  expect(groupOf(w, 'A').linked!.seq ?? 1).toBe(1)
  expect(groupOf(w, 'B').linked!.seq ?? 1).toBe(1)
  expect(cancelled(w)).toEqual([])
  expect(waveMarks(w).length).toBe(1)
  // Deux fins de tour de suite : toujours un seul envoi.
  await turnEnd($, w.clock)
  await turnEnd($, w.clock)
  expect(w.texts.length).toBe(1)
  expect(waveMarks(w).length).toBe(1)
})

test('L’auto éteint pendant le tour : à sa fin, la vague s’annule comme avant, son numéro gardé ; rien ne part', { timeoutMs: 40000 }, async ($, on) => {
  const w = await deferred($, on)
  expect(w.texts).toEqual([])
  await press($, 'auto-off')
  await settle(w.clock, 1)
  await turnEnd($, w.clock, { turnId: 'w1' })
  expect(w.texts).toEqual([])
  expect(groupOf(w, 'A').linked).toBeUndefined()
  expect(groupOf(w, 'B').linked).toBeUndefined()
  expect(cancelled(w).length).toBe(2)
  expect(waveMarks(w)).toEqual([])
  // Le numéro gardé : le compteur des envois de chaque groupe ne recule pas.
  expect(groupOf(w, 'A').sends ?? []).not.toEqual([])
})

test('Un tour fini interrompu : la vague différée s’annule à sa fin, sans question « envoi resté sans suite »', { timeoutMs: 40000 }, async ($, on) => {
  const w = await deferred($, on)
  await turnEnd($, w.clock, { turnId: 'w1', isAborted: true })
  expect(w.texts).toEqual([])
  expect(groupOf(w, 'A').linked).toBeUndefined()
  expect(waveMarks(w)).toEqual([])
  await settle(w.clock, 200)
  expect((runOf(w).waiting ?? []).map(q => q.id)).toEqual([])
})

test('Une question à boutons qui dure en plein tour : la marque différée ne devient pas « sans suite », et la vague part une fois à la fin du tour', { timeoutMs: 60000 }, async ($, on) => {
  const w = await deferred($, on)
  // La discussion « en attente » de la réponse plus de deux minutes et demie, la marque vieille de plus de deux minutes.
  w.opener.askSeconds = 200
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  expect((runOf(w).waiting ?? []).map(q => q.id)).toEqual([])
  await turnEnd($, w.clock, { turnId: 'w1' })
  expect(w.texts.length).toBe(1)
  expect(w.texts[0]).toContain('Groupe A (Worker)')
  expect((runOf(w).waiting ?? []).map(q => q.id)).toEqual([])
})

test('Une question ouverte pendant le tour sur un groupe de la vague : la vague s’annule à la fin du tour, et l’auto n’envoie que l’autre groupe', { timeoutMs: 40000 }, async ($, on) => {
  const w = await deferred($, on)
  await $.tool.call({ tool: TOOL, waiting: [{ id: 'qb', group: 'B', text: 'Quel format ?' }] } as any)
  await turnEnd($, w.clock, { turnId: 'w1' })
  await settle(w.clock, 3)
  expect(w.texts.length).toBe(1)
  expect(w.texts[0]).toContain('Groupe A (Worker)')
  expect(w.texts[0]).not.toContain('Groupe B (App)')
  expect(groupOf(w, 'B').linked).toBeUndefined()
  expect(cancelled(w).map(l => l.text)).toEqual(expect.arrayContaining(['Envoi du groupe A à un worker annulé', 'Envoi du groupe B à un worker annulé']))
})

test('Le seul ticket d’un groupe fait pendant le tour : la vague ne part pas en partie ; elle s’annule, et l’auto envoie l’autre groupe', { timeoutMs: 40000 }, async ($, on) => {
  const w = await deferred($, on)
  await $.tool.call({ tool: TOOL, set: [{ id: 'b1', status: 'done' }] } as any)
  await turnEnd($, w.clock, { turnId: 'w1' })
  await settle(w.clock, 3)
  expect(w.texts.length).toBe(1)
  expect(w.texts[0]).not.toContain('Groupe B (App)')
  expect(groupOf(w, 'B').linked).toBeUndefined()
})

test('Une autre mission ouverte pendant le tour : la vague de la mission mise de côté s’annule quand même, marque et liens retirés', { timeoutMs: 40000 }, async ($, on) => {
  const w = await deferred($, on)
  await $.tool.call({ tool: TOOL, open: { title: 'Autre chose' } } as any)
  await turnEnd($, w.clock, { turnId: 'w1' })
  await settle(w.clock, 3)
  expect(w.texts).toEqual([])
  const old = w.stored()!.runs.find(r => r.title === 'Boutique')!
  expect(old.groups!.every(g => g.linked === undefined)).toBe(true)
  expect(((old.autoSent ?? []) as { key: string }[]).filter(m => m.key.startsWith('groups:'))).toEqual([])
})

test('Le renvoi d’un groupe revenu avec des tickets ouverts, arrêté par un tour ouvert : il part à la fin du tour sous le numéro 2, une fois', { timeoutMs: 40000 }, async ($, on) => {
  const w = await deferred($, on, { isArmed: false })
  expect(w.texts.length).toBe(1)
  // B fini et clos ; A revient sans avoir fini : son renvoi (A#2) s'arrête sur le tour qui s'ouvre après sa marque.
  await $.tool.call({ tool: TOOL, set: [{ id: 'b1', status: 'done' }], returned: ['B'], reviewed: ['B'], security: { group: 'B', advised: false, why: 'rien' } } as any)
  await $.tool.call({ tool: TOOL, returned: ['A'] } as any)
  w.opener.key = 'groups:A#2'
  w.opener.isArmed = true
  await turnEnd($, w.clock)
  await settle(w.clock, 3)
  expect(w.opener.turns).toBe(1)
  expect(w.texts.length).toBe(1)
  expect(groupOf(w, 'A').linked).toBeDefined()
  await turnEnd($, w.clock, { turnId: 'w1' })
  expect(w.texts.length).toBe(2)
  expect(w.texts[1]).toContain('Groupe A (Worker)')
  expect(w.texts[1]).toContain('groupe-boutique-A-2')
  expect(w.texts[1]).not.toContain('groupe-boutique-A-3')
  await turnEnd($, w.clock)
  expect(w.texts.length).toBe(2)
})

test('Une autre marque en attente de la même clé (une copie fusionnée) : ni envoi ni retrait, le chemin d’avant la traite', { timeoutMs: 40000 }, async ($, on) => {
  const w = await deferred($, on)
  const board = w.stored()!
  const run = board.runs[0]!
  const mark = waveMarks(w)[0] as unknown as { key: string; at: number }
  const d: DeferredWave = { runId: run.id, key: mark.key, markAt: mark.at, linkedAt: groupOf(w, 'A').linked!.at, groups: ['A', 'B'] }
  expect(deferredMarkState(run, d)).toBe('pending')
  for (const other of [mark.at - 50, mark.at + 50]) {
    const twice: Board = { ...board, runs: [{ ...run, autoSent: [...(run.autoSent as unknown[]), { ...mark, at: other }] as Run['autoSent'] }] }
    expect(deferredMarkState(twice.runs[0]!, d)).toBe('stale')
    expect(cancelDeferredWave(twice, d, mark.at + 100)).toBeNull()
  }
  // Seule, la marque se retire avec ses liens, et une marque de même clé posée plus tard qu'elle n'est pas défaite par sa trace.
  const cancelled = cancelDeferredWave(board, d, mark.at + 100)!.board.runs[0]!
  expect(((cancelled.autoSent ?? []) as { key: string }[]).filter(m => m.key === mark.key)).toEqual([])
  expect(cancelled.groups!.every(g => g.linked === undefined)).toBe(true)
  expect(((cancelled.autoResent ?? []) as { key: string; at: number }[]).find(t => t.key === mark.key)!.at).toBe(mark.at + 1)
})

test('Une discussion arrêtée pendant le tour : la marque et la note restées dans le fichier suivent, au redémarrage, le chemin « envoi resté sans suite » d’avant', { timeoutMs: 40000 }, async ($, on) => {
  const w = await deferred($, on)
  // Le tour du réveil ne finit jamais dans ce processus : ce qu'un nouveau processus relira est dans le fichier.
  const left = w.stored()!
  expect(waveMarks(w)).toEqual([expect.objectContaining({ key: 'groups:A#1+B#1' })])
  expect(groupOf(w, 'A').linked).toBeDefined()
  // Sans envoi différé en mémoire (un nouveau processus), le guet d'avant en fait la question, que « ↻ Renvoyer » refait.
  const raised = raiseStaleAutoSends(left, T0 + AUTO_STALE_MS + 60_000)
  expect(raised).not.toBeNull()
  expect(raised!.board.runs[0]!.waiting).toEqual([expect.objectContaining({ id: `${STALE_PREFIX}groups:A#1+B#1` })])
  const resent = resendAutoMark(raised!.board, left.runs[0]!.id, 'groups:A#1+B#1', T0 + AUTO_STALE_MS + 120_000)
  expect(resent!.board.runs[0]!.groups!.every(g => g.linked === undefined)).toBe(true)
})
