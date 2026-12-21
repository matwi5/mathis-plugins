// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { WORKER_COMPACT_TOKENS, compactionInstructions, resumeAfterDrop, workerCompactStep, workerResumeText } from '../hooks/compaction.ts'
import { applyReport, emptyBoard, newRun } from '../hooks/model.ts'
import type { Board, Run } from '../types'
import { TOOL, settle, start, world, writeBoard } from './monde-coordination.ts'

// La compaction d'un worker entre deux tickets : à la clôture d'un ticket (passé à « done »), son contexte au-delà
// de 450 000 tokens, le mod du worker envoie /compact au repos suivant, une fois, puis le relance.
// Invariant (celui des actions de l'auto) : « une même action auto (phase, vague, groupe, revue) n'est jamais
// envoyée deux fois » ; en plus : une compaction de worker n'est jamais envoyée pendant un ticket en cours ni
// pendant une revue qui tourne.

const T0 = 900_000_000

/** Un worker du groupe A, le contexte de sa discussion à `usage.tokens`. */
const worker = async ($: any, on: any) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const usage: { tokens: number | undefined } = { tokens: 500_000 }
  on('session.usage', () => ({ value: { context: { ...(usage.tokens !== undefined ? { tokens: usage.tokens } : {}), window: 1_000_000, percent: 50 } } }) as any)
  // La marque de la compaction d'un worker ne s'écrit pas quand `failMark.on`.
  const failMark = { on: false }
  w.probe.refuseStore = key => failMark.on && key.startsWith('worker-compact:')
  // La compaction que le mod lance (`$.session.compact`) : notée comme une commande, avec ses consignes.
  const instructions: (string | undefined)[] = []
  on('session.compact', (_$: unknown, e: { instructions?: string }) => {
    w.runs.push('compact')
    instructions.push(e.instructions)
    return { messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }
  })
  await start($)
  await $.tool.call({ tool: TOOL, delegate: 'run-w', group: 'A', main: '[abc123]' } as any)
  return { clock, w, usage, failMark, instructions }
}

const say = async ($: any, input: Record<string, unknown>): Promise<string> => String(((await $.tool.call({ tool: TOOL, ...input } as any)) as any).result)
const endTurn = async ($: any, id: string) => {
  await $.turn.start({ turnId: id, text: id } as any)
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: id, reason: 'answer' })
}
const compactions = (w: { runs: string[] }) => w.runs.filter(c => c === 'compact').length

test('le seuil est 450 000 tokens ; la décision au repos : attendre un tour ou une revue, ne rien faire pendant un ticket', () => {
  expect(WORKER_COMPACT_TOKENS).toBe(450_000)
  const base = { tokens: 460_000, isTurnOpen: false, hasBackgroundWork: false, doing: [] as string[], isMarked: false }
  expect(workerCompactStep(base)).toBe('compact')
  // Un tour ouvert ou une revue de fond : attendre le repos suivant.
  expect(workerCompactStep({ ...base, isTurnOpen: true })).toBe('wait')
  expect(workerCompactStep({ ...base, hasBackgroundWork: true })).toBe('wait')
  // Un ticket en cours, des statuts illisibles, déjà compacté pour ce ticket, ou sous le seuil : rien.
  expect(workerCompactStep({ ...base, doing: ['t2'] })).toBe('drop')
  expect(workerCompactStep({ ...base, doing: null })).toBe('drop')
  expect(workerCompactStep({ ...base, isMarked: true })).toBe('drop')
  expect(workerCompactStep({ ...base, tokens: 449_999 })).toBe('drop')
  expect(workerCompactStep({ ...base, tokens: undefined })).toBe('drop')
})

test('entre deux tickets, les consignes du groupe gardent le ticket suivant, la place dans la procédure, et pas le détail du ticket fini', () => {
  const text = compactionInstructions({ kind: 'group', run: 'run-w', runTitle: 'Boutique', group: 'A', main: '[abc123]', between: { done: 't1', next: 't2' } })
  expect(text).toMatch(/between two tickets: ticket t1 is done, and the next one to start is t2/)
  expect(text).toMatch(/at step 1 of section 2 of the procedure/)
  expect(text).toMatch(/keep its commit hashes \(the ticket's, and its review fixes'\) and, for the final report, its tracks .*, its findings on code older than the lot and what the CHANGELOG must say for it, but not the rest of the detail of its work/)
  expect(text).toMatch(/the commit hash of each ticket done/)
  expect(text).toMatch(/the questions sent to the manager still without an answer, word for word, and the choices already declared/)
  expect(text).toMatch(/the paths of the brief, of DECISIONS\.md and of the procedure of a worker/)
  expect(text).toMatch(/the branch and the worktree/)
  expect(text).toContain('the manager to report to: [abc123]')
  // Hors de ce moment (la compaction automatique en plein ticket) : ni ticket fini, ni ticket suivant.
  expect(compactionInstructions({ kind: 'group', run: 'run-w', group: 'A' })).not.toMatch(/between two tickets/)
})

// La procédure est un noyau et des annexes : la compaction fait relire l'aide-mémoire de reprise au lieu du noyau, et la fin du groupe dans son annexe.
test('la consigne de compaction d’un worker nomme l’aide-mémoire de reprise, et procedure-groupe-fin.md à la fin du groupe', () => {
  for (const between of [undefined, { done: 't1', next: 't2' }, { done: 't3' }]) {
    const text = compactionInstructions({ kind: 'group', run: 'run-w', group: 'A', ...(between ? { between } : {}) })
    expect(text).toContain('its resume memo, reference/procedure-groupe-reprise.md of flow-board, to reread after the compaction')
    expect(text).not.toContain('its core, reference/procedure-groupe.md of flow-board, to reread after the compaction')
    expect(text).toContain('once the last ticket is committed, reference/procedure-groupe-fin.md (group review, security review, report)')
  }
  // Le dernier ticket fini : la suite est dans l'annexe de fin.
  expect(compactionInstructions({ kind: 'group', run: 'run-w', group: 'A', between: { done: 't3' } })).toContain('sections 4 to 6, in reference/procedure-groupe-fin.md of flow-board')
  expect(workerResumeText('t3', undefined, true)).toContain('your report (sections 4 to 6, in procedure-groupe-fin.md)')
})

test('un ticket passé « done » au-delà du seuil : la réponse dit de finir le tour ; au repos, une compaction, puis le mod relance le worker', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, instructions } = await worker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  const answer = await say($, { set: [{ id: 't1', status: 'done' }] })
  expect(answer).toMatch(/ticket t1 is done and this discussion's context holds 500k tokens, past the 450k threshold/)
  expect(answer).toMatch(/end your turn before starting the next ticket/)
  // Pendant le tour : rien ne part.
  expect(compactions(w)).toBe(0)
  await endTurn($, 'fin')
  await settle(clock, 2)
  expect(compactions(w)).toBe(1)
  // Ses consignes sont celles du rôle « groupe » entre deux tickets, données par le mod à l'appel.
  expect(instructions[0]).toMatch(/worker working on group A of the mission/)
  expect(instructions[0]).toMatch(/this compaction runs between two tickets: ticket t1 is done/)
  // La compaction finie : le worker est relancé, sur le ticket suivant de sa procédure.
  expect(w.prompts.at(-1)).toMatch(/this discussion was compacted between two tickets \(ticket t1 done\)/)
  expect(w.prompts.at(-1)).toMatch(/step 1 of section 2 of your procedure/)
  // Un autre repos, le même ticket redit « done » : jamais une seconde compaction.
  expect(await say($, { set: [{ id: 't1', status: 'done' }] })).not.toMatch(/end your turn/)
  await endTurn($, 'encore')
  await settle(clock, 2)
  expect(compactions(w)).toBe(1)
})

test('le ticket suivant commencé dans le même tour, ou un ticket déjà « done » redit : jamais de compaction (une revue qui tourne : premier test)', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, usage } = await worker($, on)
  // Le ticket clos s'annonce, puis le suivant commence dans le même tour : le moment est passé.
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  expect(await say($, { set: [{ id: 't1', status: 'done' }] })).toMatch(/end your turn before starting the next ticket/)
  await say($, { set: [{ id: 't2', status: 'doing' }] })
  await endTurn($, 'suite')
  await settle(clock, 2)
  expect(compactions(w)).toBe(0)
  // Mais le tour est fini : le worker est relancé sur le ticket qu'il a mis « en cours », sans id venu du relais.
  expect(w.prompts.filter(p => /flow-board: no compaction was made after ticket t1\. Go on with the ticket you set « in progress », where you are/.test(p))).toHaveLength(1)
  // Un ticket déjà « done », redit plus tard au-delà du seuil (un fichier de ticket relu, une commande qui le nomme) : pas une clôture.
  usage.tokens = 300_000
  await say($, { set: [{ id: 't2', status: 'done' }] })
  usage.tokens = 600_000
  expect(await say($, { set: [{ id: 't2', status: 'done' }] })).not.toMatch(/end your turn/)
  // Un ticket d'un autre groupe, déjà fait, que cette session n'a jamais relayé avant : pas une clôture non plus.
  expect(await say($, { set: [{ id: 't9', status: 'done' }] })).not.toMatch(/end your turn/)
  await endTurn($, 'redit')
  await settle(clock, 2)
  expect(compactions(w)).toBe(0)
})

test('un ticket clos pendant que le suivant est déjà « doing » (commit avant la revue) : aucune annonce, le worker n’est pas arrêté', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await worker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await say($, { set: [{ id: 't2', status: 'doing' }] })
  // La revue de t1 revient pendant t2 : t1 passe « done ».
  expect(await say($, { set: [{ id: 't1', status: 'done' }] })).not.toMatch(/end your turn/)
  await endTurn($, 'pendant-t2')
  await settle(clock, 2)
  expect(compactions(w)).toBe(0)
})


test('le cas du 18/11 : le ticket clos s’annonce, le worker le remet « en cours » et finit son tour ; il est relancé, jamais laissé au repos', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await worker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  expect(await say($, { set: [{ id: 't1', status: 'done' }] })).toMatch(/end your turn before starting the next ticket/)
  // Sept secondes plus tard, le même ticket repasse « en cours » (sa ligne Status relue), puis le tour finit.
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await endTurn($, 'repos')
  await settle(clock, 2)
  // Pas de compaction pendant un ticket en cours, mais un message de reprise, une fois.
  expect(compactions(w)).toBe(0)
  const resumes = w.prompts.filter(p => /flow-board: (this discussion was compacted|no compaction was made)/.test(p))
  expect(resumes).toEqual([expect.stringMatching(/no compaction was made after ticket t1\. Go on with the ticket you set « in progress », where you are/)])
  // L'annonce est retirée : un autre repos ne relance plus.
  await endTurn($, 'encore')
  await settle(clock, 2)
  expect(w.prompts.filter(p => /flow-board: no compaction was made/.test(p))).toHaveLength(1)
})
test('la mission connue : la compaction nomme le ticket suivant ; le dernier ticket du groupe n’annonce rien ; sans suivant connu, la consigne dit la suite du groupe', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  on('session.usage', () => ({ value: { context: { tokens: 500_000, window: 1_000_000, percent: 50 } } }) as any)
  const instructions: (string | undefined)[] = []
  on('session.compact', (_$: unknown, e: { instructions?: string }) => {
    w.runs.push('compact')
    instructions.push(e.instructions)
    return { messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }
  })
  const run = newRun('implement', T0 - 6000, 'Boutique')
  const base: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const report = { tickets: [{ id: 't1', name: 'Un', files: ['a.ts'] }, { id: 't3', name: 'Trois', files: ['c.ts'] }, { id: 't2', name: 'Deux', files: ['b.ts'] }], groups: [{ id: 'A', name: 'A', tickets: ['t1', 't3'] }, { id: 'B', name: 'B', tickets: ['t2'] }] }
  const mission = { ...(applyReport(base, report, T0 - 5000).board.runs[0] as Run), status: 'active' as const, owner: 'session-B' }
  writeBoard(w, b => ({ ...b, runs: [mission] }))
  await start($)
  await $.tool.call({ tool: TOOL, delegate: mission.id, group: 'A', main: '[abc123]' } as any)
  // t1 clos, t3 reste : la compaction et la relance nomment t3.
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  expect(await say($, { set: [{ id: 't1', status: 'done' }] })).toMatch(/end your turn/)
  await endTurn($, 'premier')
  await settle(clock, 2)
  expect(compactions(w)).toBe(1)
  expect(instructions[0]).toMatch(/ticket t1 is done, and the next one to start is t3/)
  expect(w.prompts.at(-1)).toMatch(/Go on with ticket t3, from step 1 of section 2 of your procedure/)
  // t3, le dernier du groupe : pas « entre deux tickets », aucune annonce.
  await say($, { set: [{ id: 't3', status: 'doing' }] })
  expect(await say($, { set: [{ id: 't3', status: 'done' }] })).not.toMatch(/end your turn/)
  await endTurn($, 'dernier')
  await settle(clock, 2)
  expect(compactions(w)).toBe(1)
  // Sans ticket suivant connu, la consigne et la relance disent aussi la revue du groupe et le compte rendu.
  expect(compactionInstructions({ kind: 'group', run: 'r', group: 'A', between: { done: 't1' } })).toMatch(/when no ticket of the group is left, the group review and the report follow/)
  expect(workerResumeText('t1', undefined, true)).toMatch(/or, when none is left, with its group review and your report/)
})

test('un spécialiste encore au travail au repos : la compaction attend, revérifiée sans nouveau tour ; au-delà de 10 minutes, elle y renonce et relance le worker', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  on('session.usage', () => ({ value: { context: { tokens: 500_000, window: 1_000_000, percent: 50 } } }) as any)
  // Sans liste de tâches de fond au `classic.Stop`, le moteur dit les spécialistes au travail.
  const agents = { list: [{ agentId: 'a1', status: 'running' }] as unknown[] }
  on('agent.list', () => ({ value: agents.list }) as any)
  on('session.compact', () => {
    w.runs.push('compact')
    return { messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }
  })
  await start($)
  await $.tool.call({ tool: TOOL, delegate: 'run-w', group: 'A', main: '[abc123]' } as any)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  expect(await say($, { set: [{ id: 't1', status: 'done' }] })).toMatch(/end your turn/)
  await endTurn($, 'attente')
  await settle(clock, 2)
  expect(compactions(w)).toBe(0)
  // Le spécialiste fini, sans nouveau tour : la vérification suivante compacte.
  agents.list = []
  await settle(clock, 61)
  expect(compactions(w)).toBe(1)
  expect(w.prompts.at(-1)).toMatch(/this discussion was compacted between two tickets/)
  // Un ticket suivant clos, un spécialiste qui ne finit pas : au-delà de 10 minutes, rien ne part et le worker reprend.
  agents.list = [{ agentId: 'a2', status: 'waiting' }]
  await say($, { set: [{ id: 't2', status: 'doing' }] })
  expect(await say($, { set: [{ id: 't2', status: 'done' }] })).toMatch(/end your turn/)
  await endTurn($, 'longue')
  for (let i = 0; i < 11; i++) await settle(clock, 61)
  expect(compactions(w)).toBe(1)
  expect(w.prompts.at(-1)).toMatch(/no compaction was made after ticket t2/)
})

test('resumeAfterDrop : le suivant sans ticket en cours ; null avec un ticket en cours ; rien quand une tâche de fond dure encore avec un ticket en cours', () => {
  expect(resumeAfterDrop([], 't2')).toBe('t2')
  expect(resumeAfterDrop(null, 't2')).toBe('t2')
  expect(resumeAfterDrop(['t2'], 't3')).toBe(null)
  expect(resumeAfterDrop(['t2'], 't3', true)).toBe(false)
  expect(resumeAfterDrop([], 't3', true)).toBe('t3')
})

test('l’annonce gardée, un ticket mis « en cours » et un spécialiste qui dure au-delà de 10 minutes : aucune relance pendant qu’il tourne', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  on('session.usage', () => ({ value: { context: { tokens: 500_000, window: 1_000_000, percent: 50 } } }) as any)
  const agents = { list: [{ agentId: 'a1', status: 'running' }] as unknown[] }
  on('agent.list', () => ({ value: agents.list }) as any)
  on('session.compact', () => {
    w.runs.push('compact')
    return { messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }
  })
  await start($)
  await $.tool.call({ tool: TOOL, delegate: 'run-w', group: 'A', main: '[abc123]' } as any)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  expect(await say($, { set: [{ id: 't1', status: 'done' }] })).toMatch(/end your turn/)
  // Le suivant mis « en cours », sa revue lancée en tâche de fond, puis le tour fini.
  await say($, { set: [{ id: 't2', status: 'doing' }] })
  await endTurn($, 'revue-de-t2')
  for (let i = 0; i < 11; i++) await settle(clock, 61)
  expect(compactions(w)).toBe(0)
  expect(w.prompts.some(p => /flow-board: (this discussion was compacted|no compaction was made)/.test(p))).toBe(false)
})

test('le ticket suivant nommé est le premier qui peut commencer : ni bloqué, ni en attente d’un ticket pas fait', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  on('session.usage', () => ({ value: { context: { tokens: 500_000, window: 1_000_000, percent: 50 } } }) as any)
  const instructions: (string | undefined)[] = []
  on('session.compact', (_$: unknown, e: { instructions?: string }) => {
    instructions.push(e.instructions)
    return { messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }
  })
  const run = newRun('implement', T0 - 6000, 'Boutique')
  const base: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const report = {
    tickets: [
      { id: 't1', name: 'Un', files: ['a.ts'] },
      { id: 't3', name: 'Trois', files: ['c.ts'] },
      { id: 't4', name: 'Quatre', files: ['d.ts'], blockedBy: ['t3'] },
      { id: 't5', name: 'Cinq', files: ['e.ts'] },
      { id: 't6', name: 'Six', files: ['f.ts'] },
    ],
    // Deux groupes : un plan d'un seul groupe ne s'enregistre pas.
    groups: [{ id: 'A', name: 'A', tickets: ['t1', 't3', 't4', 't5'] }, { id: 'B', name: 'B', tickets: ['t6'] }],
  }
  const mission = { ...(applyReport(base, report, T0 - 5000).board.runs[0] as Run), status: 'active' as const, owner: 'session-B' }
  writeBoard(w, b => ({ ...b, runs: [mission] }))
  await start($)
  await $.tool.call({ tool: TOOL, delegate: mission.id, group: 'A', main: '[abc123]' } as any)
  // t3 bloqué (une décision attendue), t4 attend t3 : le suivant est t5.
  await say($, { set: [{ id: 't3', status: 'blocked', why: 'décision' }] })
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  expect(await say($, { set: [{ id: 't1', status: 'done' }] })).toMatch(/end your turn/)
  await endTurn($, 'bloque')
  await settle(clock, 2)
  expect(instructions[0]).toMatch(/the next one to start is t5/)
  expect(w.prompts.at(-1)).toMatch(/Go on with ticket t5/)
})

test('sous le seuil, rien n’est dit ni envoyé ; une marque qui ne s’écrit pas n’envoie rien et relance le worker', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, usage, failMark } = await worker($, on)
  usage.tokens = 300_000
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  expect(await say($, { set: [{ id: 't1', status: 'done' }] })).not.toMatch(/end your turn/)
  await endTurn($, 'sous')
  await settle(clock, 2)
  expect(compactions(w)).toBe(0)
  // Au-delà du seuil, mais la marque ne s'écrit pas : rien ne part, et le worker reprend.
  usage.tokens = 600_000
  failMark.on = true
  await say($, { set: [{ id: 't2', status: 'doing' }] })
  expect(await say($, { set: [{ id: 't2', status: 'done' }] })).toMatch(/end your turn/)
  await endTurn($, 'marque')
  await settle(clock, 2)
  expect(compactions(w)).toBe(0)
  expect(w.prompts.at(-1)).toMatch(/no compaction was made/)
})

// Rétro de la mission « Coordinateur de parcours » : après une compaction, un worker avait relu son propre transcript
// (environ 25 appels) pour retrouver les constats de revue d'un ticket, et relancé ToolSearch trois fois.
test('les consignes du groupe gardent les constats de revue pas encore appliqués et font recharger les outils différés', () => {
  for (const role of [{ kind: 'group' as const, run: 'r', group: 'A' }, { kind: 'group' as const, run: 'r', group: 'A', between: { done: 't1', next: 't2' } }]) {
    const text = compactionInstructions(role)
    expect(text).toContain('the review findings not yet applied (each with its file:line and the expected fix), or the path of the file that holds them (the notes-compte-rendu.md of the session\'s temporary folder')
    expect(text).toContain('after the compaction, reload with ToolSearch, in one call (select:<names>), the deferred tools the session was using before calling any of them (SendMessage, TaskCreate, TaskUpdate, Monitor)')
  }
  // Le manager et le COO n'ont pas ces lignes : elles tiennent au travail d'un worker.
  expect(compactionInstructions({ kind: 'coo', missions: [] })).not.toContain('review findings not yet applied')
})

// La relance après compaction qui n'entre pas : le worker reste au repos ; il dépose une note d'arrêt à sa propre
// entrée du relais, que le manager montre et notifie, et que la fin de son premier tour réussi lève. Invariant : « Le
// signal d'arrêt d'un worker ne dit jamais arrêté un worker qui travaille (tour ouvert ou qui démarre, message en
// attente, tâche de fond ou spécialiste vivant), se lève à la fin de son premier tour réussi qui suit, n'est retiré
// que par la session qui l'a posé, et n'efface ni ne remplace son compte rendu, ses statuts relayés ni aucun autre
// champ de son entrée que son dernier signal. »

const RESUME_STOP = 'worker arrêté : relance après compaction non entrée'
const RESUME_TOAST = 'flow-board : la relance du worker après la compaction n’est pas entrée ; écris-lui de continuer.'

/** L'entrée de relais de cette session (fichier ou `$.store`), la plus récente de ses deux copies. */
const entryOf = (w: { files: Record<string, string>; mem: Record<string, unknown> }): any => {
  const file = Object.entries(w.files).find(([path]) => path.endsWith('.entry.json') && path.includes('run-w'))?.[1]
  const fromFile = file !== undefined ? JSON.parse(file).entry : undefined
  const fromStore = (w.mem['relay:run-w:session-A'] as any)?.entry
  return [fromFile, fromStore].filter(Boolean).sort((x, y) => y.at - x.at)[0]
}

test('la relance après compaction refusée : la note d’arrêt part, seuls son dernier signal et sa date changent ; le tour réussi suivant la lève', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await worker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await say($, { set: [{ id: 't1', status: 'done' }] })
  const before = entryOf(w)
  w.submit.drop = true
  await endTurn($, 'fin')
  await settle(clock, 2)
  expect(compactions(w)).toBe(1)
  // Le toast d'aujourd'hui, inchangé, et la note d'arrêt au relais.
  expect(w.toasts).toContain(RESUME_TOAST)
  const stopped = entryOf(w)
  expect(stopped.last).toEqual({ kind: 'note', text: RESUME_STOP, at: stopped.at })
  for (const key of new Set([...Object.keys(before), ...Object.keys(stopped)])) if (key !== 'last' && key !== 'at') expect([key, stopped[key]]).toEqual([key, before[key]])
  // Le worker repart : la fin de son premier tour réussi remplace la note par « worker reparti ».
  w.submit.drop = false
  await clock.advance(1000)
  await endTurn($, 'reprise')
  await settle(clock, 2)
  expect(entryOf(w).last).toMatchObject({ kind: 'note', text: 'worker reparti' })
})

test('la relance après compaction entrée : aucune note d’arrêt', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await worker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await say($, { set: [{ id: 't1', status: 'done' }] })
  await endTurn($, 'fin')
  await settle(clock, 2)
  expect(w.prompts.at(-1)).toMatch(/this discussion was compacted between two tickets/)
  expect(entryOf(w)?.last?.text).not.toBe(RESUME_STOP)
  expect(w.toasts).not.toContain(RESUME_TOAST)
})

/** Un worker du groupe A au-delà du seuil, dont la compaction et la liste des spécialistes sont pilotées par le test. */
const pilotedWorker = async ($: any, on: any) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  on('session.usage', () => ({ value: { context: { tokens: 500_000, window: 1_000_000, percent: 50 } } }) as any)
  const pilot = { agents: [] as unknown[], onCompact: async () => undefined as unknown, onList: async () => undefined as unknown }
  on('agent.list', async () => {
    await pilot.onList()
    return { value: pilot.agents } as any
  })
  on('session.compact', async () => {
    w.runs.push('compact')
    await pilot.onCompact()
    return { messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }
  })
  await start($)
  await $.tool.call({ tool: TOOL, delegate: 'run-w', group: 'A', main: '[abc123]' } as any)
  return { clock, w, pilot }
}

test('la relance refusée pendant qu’un tour s’ouvre (relu dans la file juste avant l’écriture) : aucune note d’arrêt', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, pilot } = await pilotedWorker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await say($, { set: [{ id: 't1', status: 'done' }] })
  // Après la compaction, la première relecture du repos (spécialistes) voit un message de la personne ouvrir un tour.
  let isArmed = false
  pilot.onCompact = async () => {
    isArmed = true
  }
  pilot.onList = async () => {
    if (!isArmed) return
    isArmed = false
    await $.turn.start({ turnId: 'personne', text: 'reprends' } as any)
  }
  w.submit.drop = true
  await endTurn($, 'fin')
  await settle(clock, 2)
  expect(compactions(w)).toBe(1)
  expect(w.toasts).toContain(RESUME_TOAST)
  expect(entryOf(w)?.last?.text).not.toBe(RESUME_STOP)
})

test('la relance refusée avec un spécialiste encore vivant (compaction abandonnée au bout de 10 minutes) : aucune note d’arrêt', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, pilot } = await pilotedWorker($, on)
  pilot.agents = [{ agentId: 'a1', status: 'running' }]
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await say($, { set: [{ id: 't1', status: 'done' }] })
  w.submit.drop = true
  await endTurn($, 'longue')
  for (let i = 0; i < 11; i++) await settle(clock, 61)
  expect(compactions(w)).toBe(0)
  expect(w.toasts).toContain(RESUME_TOAST)
  expect(entryOf(w)?.last?.text).not.toBe(RESUME_STOP)
})

test('la relance reportée par un tour ouvert, puis refusée à la fin de ce tour : la note d’arrêt reste le dernier signal (la reprise de ce tour est passée avant)', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, pilot } = await pilotedWorker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await say($, { set: [{ id: 't1', status: 'done' }] })
  // Un message de la personne ouvre un tour pendant la compaction : la relance attend la fin de ce tour.
  pilot.onCompact = async () => {
    await $.turn.start({ turnId: 'personne', text: 'reprends' } as any)
  }
  w.submit.drop = true
  await endTurn($, 'fin')
  await settle(clock, 2)
  expect(compactions(w)).toBe(1)
  expect(w.toasts).not.toContain(RESUME_TOAST)
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: 'personne', reason: 'answer' })
  await settle(clock, 3)
  expect(w.toasts).toContain(RESUME_TOAST)
  expect(entryOf(w).last).toMatchObject({ kind: 'note', text: RESUME_STOP })
})

test('la relance refusée, puis un tour entier (commencé et fini) avant que la file relise le repos : aucune note d’arrêt', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, pilot } = await pilotedWorker($, on)
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await say($, { set: [{ id: 't1', status: 'done' }] })
  // Pendant la relecture du repos (liste des spécialistes), un tour de la personne commence et finit : au repos de
  // nouveau, le worker a pourtant travaillé depuis le refus.
  let isArmed = false
  pilot.onCompact = async () => {
    isArmed = true
  }
  pilot.onList = async () => {
    if (!isArmed) return
    isArmed = false
    await $.turn.start({ turnId: 'personne', text: 'reprends' } as any)
    await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: 'personne', reason: 'answer' })
  }
  w.submit.drop = true
  await endTurn($, 'fin')
  await settle(clock, 3)
  expect(compactions(w)).toBe(1)
  expect(w.toasts).toContain(RESUME_TOAST)
  expect(entryOf(w)?.last?.text).not.toBe(RESUME_STOP)
})
