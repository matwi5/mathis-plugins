import { expect, mock, test } from 'claude-code/testing'

import { applyReport, commandArgsOf, emptyBoard, groupPlan, groupReviewArgs, needsReview, newRun, reportFacts } from '../hooks/model.ts'
import { activeRun } from '../hooks/basics.ts'
import type { Board, Run } from '../types'

const PLUGIN = 'flow-board'
const TOOL = 'mcp__flow-board__flow'
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 140 }, view: {} },
} as const

const boardWith = (input: Record<string, unknown>): Board => {
  const run = { ...newRun('implement', 1_000, 'Lot'), owner: 's' }
  const board: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  return applyReport(board, input, 2_000).board
}

/** La consigne d'/implement d'une mission à deux groupes (sans groupes, elle suit la procédure d'un worker). */
const groupedImplement = async ($: any): Promise<string> => {
  await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  await $.tool.call({
    tool: TOOL,
    tickets: [
      { id: 'c1', name: 'Route' },
      { id: 'z1', name: 'Autre' },
    ],
    groups: [
      { id: 'C', name: 'Route', tickets: ['c1'] },
      { id: 'Z', name: 'Autre', tickets: ['z1'] },
    ],
  } as any)
  return (await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })).text as string
}

/** Un second groupe, pas fini : un plan d'un seul groupe serait ignoré. */
const withOther = (input: { tickets: object[]; groups: object[] }) => ({
  tickets: [...input.tickets, { id: 'z1', name: 'Autre' }],
  groups: [...input.groups, { id: 'Z', name: 'Autre', tickets: ['z1'] }],
})

// Un groupe d'un seul ticket sans logique (une icône) avait eu quatre revues Opus en cascade, la
// revue du groupe relisant le même diff que celle du ticket ; depuis le 01/11/2026, un groupe d'un seul
// ticket n'a plus de revue du groupe, quels que soient ses drapeaux (son avis de sécurité reste dû).
test('un groupe d’un seul ticket n’attend pas de revue du groupe ; un groupe de deux tickets avec de la logique, si', () => {
  for (const flags of [
    { sensitive: false, logic: false },
    { sensitive: false, logic: true },
    { sensitive: true, logic: false },
    {},
  ]) {
    const single = boardWith(
      withOther({
        tickets: [{ id: 'c1', name: 'Route', status: 'done', ...flags }],
        groups: [{ id: 'C', name: 'Route', tickets: ['c1'] }],
      }),
    )
    expect(needsReview(activeRun(single)!)).toBe(false)
  }
  const code = boardWith(
    withOther({
      tickets: [
        { id: 'c1', name: 'Route', status: 'done', sensitive: false, logic: true },
        { id: 'c2', name: 'Vue', status: 'done', sensitive: false, logic: false },
      ],
      groups: [{ id: 'C', name: 'Route', tickets: ['c1', 'c2'] }],
    }),
  )
  expect(needsReview(activeRun(code)!)).toBe(true)
  // Sans avis sur un ticket, la revue d'un groupe de deux reste due.
  const silent = boardWith(
    withOther({
      tickets: [
        { id: 's1', name: 'Sans avis', status: 'done' },
        { id: 's2', name: 'Doc', status: 'done', sensitive: false, logic: false },
      ],
      groups: [{ id: 'S', name: 'Sans avis', tickets: ['s1', 's2'] }],
    }),
  )
  expect(needsReview(activeRun(silent)!)).toBe(true)
})

const world = (on: any) => {
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.repo', () => ({ value: { root: 'C:/proj', remote: null, internal: false, name: null } }))
  const filled: string[] = []
  on('prompt.fill', (_$: unknown, e: { text: string }) => {
    filled.push(e.text)
    return { isFilled: true }
  })
  return filled
}

test('le groupe d’une icône finie s’affiche relu par la revue de son ticket, sans bouton de revue du groupe', async ($, on) => {
  mock.clock(on, { now: 60_000_000 })
  mock.store(on)
  world(on)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({
    tool: TOOL,
    tickets: [
      { id: 'i1', name: 'Icône', sensitive: false, logic: false },
      { id: 'c1', name: 'Route', sensitive: false, logic: true },
      { id: 'c2', name: 'Vue', sensitive: false, logic: true },
    ],
    groups: [
      { id: 'I', name: 'Icône', tickets: ['i1'] },
      { id: 'C', name: 'Route', tickets: ['c1', 'c2'] },
    ],
  } as any)
  await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  await $.tool.call({ tool: TOOL, set: [{ id: 'i1', status: 'done' }, { id: 'c1', status: 'done' }, { id: 'c2', status: 'done' }] } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  expect(await ui.find({ key: 'review-group-I' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^✓.revu par son ticket$/ })).toBeDefined()
  expect(await ui.find({ key: 'review-group-C' })).toBeDefined()
  await ui.unmount()
})

test('les consignes : seuil compté sans fichiers générés, sécurité avec la revue du groupe, constats anciens à part', async ($, on) => {
  mock.clock(on, { now: 61_000_000 })
  mock.store(on)
  world(on)
  const implement = await groupedImplement($)
  // Un ticket hors zone sensible : un seul relecteur pour les deux axes, en medium, quelle que soit la taille ;
  // il lit CODING_STANDARDS.md et compte ses Mineurs.
  expect(implement).toContain('for a ticket outside sensitive areas, both axes in a single reviewer subagent (Agent tool, model opus, effort medium, passed explicitly), whatever the size of the diff; it reads the CODING_STANDARDS.md whose path its instructions file gives ("Project judgement rules" below), besides CLAUDE.md, and gives its Nits as a count, without detail')
  // Un ticket sensible ou très sensible : l'axe Standards fait doublon avec sa passe « bogues » ; l'axe Spec seul, en high.
  expect(implement).toContain('for a sensitive ticket (one that did not say counts as sensitive), the Spec axis alone, without the Standards axis that its bug pass duplicates, in a single reviewer subagent (Agent tool, model opus, effort high, passed explicitly) filled from the Spec-only variant of the reviewer template; it does not judge the code against CODING_STANDARDS.md, and its counts go with "standards": 0')
  expect(implement).toContain('"Spec · <ticket>" for the Spec axis alone of a sensitive ticket')
  expect(implement).not.toContain('or high when the ticket touches a sensitive area')
  // Après la passe « bogues » : une seule passe high sur tout ce qui a changé depuis son instantané ; une
  // violation qu'elle trouve encore se corrige, se teste et part en question, sans nouvelle passe ; sa plage va
  // du premier instantané à un nouveau, posé après les correctifs.
  expect(implement).toContain('give that pass the range <first snapshot hash>..<new snapshot hash>')
  expect(implement).toContain('After the bug pass, a single further pass at high effort reads everything changed since its snapshot, its fixes and any code added after it')
  expect(implement).toContain('if that pass still finds a breach of the invariant, fix it, write the scenario as a test and ask the user, without another pass')
  // Un constat qui nomme d'autres endroits les fait tous corriger dès la première fois ; une classe qui
  // revient une deuxième fois se cherche partout, par son motif, et se corrige d'un coup, recherche citée.
  expect(implement).toContain('a finding that names other places ("same defect in X") gets all of them fixed the first time (a place in code older than the lot is classed Pre-existing), and a defect class that comes back a second time without that is handled the same way')
  expect(implement).toContain("search for the class's pattern, not just the lines you just wrote, list its variants (the function's callers, the neighbouring forms), quote the search (the command and its result) in the report and fix every occurrence at once, without a further pass for it")
  expect(implement).not.toContain('a defect class found a second time is searched everywhere')
  expect(implement).not.toContain('under 100 changed lines')
  // La revue de sécurité, en lecture seule, part avec la revue du groupe ; pas de seconde passe sur ses
  // correctifs : la revue de sécurité tourne une seule fois (Mathis, 01/11/2026).
  expect(implement).toContain("no second pass on the diff of the group review's fixes: the security review runs once")
  expect(implement).not.toContain('the diff of those fixes only')
  // La recherche part d'abord, et seuls les candidats moyens ou hauts sont vérifiés.
  expect(implement).toContain('the search starts at once, without a reading of the diff beforehand')
  expect(implement).toContain('its own verification of each finding of medium or high severity only')
  // La consigne des relecteurs, recopiée mot pour mot dans le fichier de consignes que le fork de /code-review
  // lit d'abord, finit sur ses écritures : plus aucune ligne n'y interdit un outil absent.
  expect(implement).toContain('the only writes are the fixes that /code-review --fix applies in a group review. To that end')
  expect(implement).not.toContain("Ne consulte pas l'advisor")
  // Un groupe sans logique ni zone sensible n'a ni revue du groupe ni revue de sécurité.
  // Une règle commune, une référence ou un skill a toujours de la logique : l'exemple ne vise que les autres règles.
  expect(implement).toContain('A group whose every ticket was sent with "sensitive": false and "logic": false (documents, an icon, a rule that makes Claude run or build nothing; a common rule, a reference file or a skill always has logic) has neither a group review nor a security review')
  // Les constats sur du code antérieur au lot : à part, non corrigés, un groupe « durcissement » en fin de lot.
  expect(implement).toContain('findings on code older than the lot')
  expect(implement).toContain('« durcissement »')
})

// Le bouton « ◆ Revue du groupe » mettait toujours /code-review high --fix, même pour un groupe
// sensible, contre la règle des revues (Mathis, 26/10/2026 : « Sans --fix si sensible »).
test('le bouton de revue d’un groupe sensible met /code-review high sans --fix ; un autre groupe garde --fix', async ($, on) => {
  mock.clock(on, { now: 62_000_000 })
  mock.store(on)
  const filled = world(on)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({
    tool: TOOL,
    tickets: [
      { id: 'p1', name: 'Purge', sensitive: true, logic: true },
      { id: 'p2', name: 'Purge suite', sensitive: false, logic: true },
      { id: 'c1', name: 'Route', sensitive: false, logic: true },
      { id: 'c2', name: 'Vue', sensitive: false, logic: true },
    ],
    groups: [
      { id: 'P', name: 'Purge', tickets: ['p1', 'p2'] },
      { id: 'C', name: 'Route', tickets: ['c1', 'c2'] },
    ],
  } as any)
  await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  await $.tool.call({ tool: TOOL, set: [{ id: 'p1', status: 'done' }, { id: 'p2', status: 'done' }, { id: 'c1', status: 'done' }, { id: 'c2', status: 'done' }] } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  expect(await ui.find({ type: 'Button', text: /^◆.Revue du groupe$/ })).toBeDefined()
  await ui.press({ key: 'review-group-P' })
  expect(filled.at(-1)).toBe('/code-review high')
  await ui.press({ key: 'review-group-C' })
  expect(filled.at(-1)).toBe('/code-review high --fix')
  await ui.unmount()
})

// Commit avant la revue pour un ticket hors zone sensible (Mathis, 26/10/2026 : « Non sensible seulement »).
test('un ticket hors zone sensible se commite avant sa revue ; un ticket sensible garde sa revue avant son commit', async ($, on) => {
  mock.clock(on, { now: 63_000_000 })
  mock.store(on)
  world(on)
  const implement = await groupedImplement($)
  expect(implement).toContain('a ticket sent with "sensitive": false is committed once its checks pass, before its review')
  expect(implement).toContain('<commit before the ticket>..<the ticket\'s commit>, never ..HEAD')
  expect(implement).toContain('its findings go in "review" without "step"')
  expect(implement).toContain('the ticket turns done in the tracker only once its review is back and its fixes are committed')
  expect(implement).toContain('its fixes land in a commit of their own')
  expect(implement).toContain('a ticket that touches a sensitive area, or did not say, keeps its review before its commit')
  expect(implement).toContain("/code-review high --fix <group base>..HEAD consignes : <path> (high without --fix for a group with a sensitive ticket; <group base>: the commit before the group's first ticket)")
})

test('sans groupes, la revue proposée perd --fix dès qu’un ticket du lot est sensible', () => {
  const lot = boardWith({ tickets: [{ id: 'p1', name: 'Purge', status: 'done', sensitive: true, logic: true }] })
  expect(commandArgsOf(activeRun(lot), 'final-review')).toBe('high')
  const plain = boardWith({ tickets: [{ id: 'c1', name: 'Route', status: 'done', sensitive: false, logic: true }] })
  expect(commandArgsOf(activeRun(plain), 'final-review')).toBe('high --fix')
  // Sans avis, le ticket compte comme sensible.
  const silent = boardWith({ tickets: [{ id: 's1', name: 'Sans avis', status: 'done' }] })
  expect(commandArgsOf(activeRun(silent), 'final-review')).toBe('high')
  // Les autres commandes gardent leurs arguments.
  expect(commandArgsOf(activeRun(lot), 'implement')).toBe('')
})

/** Le groupe D (d1, fait), le seul fini ; `extra` : des tickets envoyés après le plan. */
const finishedD = (extra: object[] = []): Board => {
  const b = boardWith(withOther({ tickets: [{ id: 'd1', name: 'Code', status: 'done', sensitive: false, logic: true }], groups: [{ id: 'D', name: 'Code', tickets: ['d1'] }] }))
  return extra.length > 0 ? applyReport(b, { tickets: extra }, 3_000).board : b
}

test('un ticket sensible que le plan rattache au groupe lui retire --fix, au panneau comme dans les arguments de l’outil', () => {
  const run = activeRun(finishedD([{ id: 'x', name: 'Purge', status: 'done', sensitive: true, logic: true, blockedBy: ['d1'] }]))!
  // Enregistré sans x, montré avec x : le plan le rattache après coup.
  expect(run.groups!.find(g => g.id === 'D')!.tickets).toEqual(['d1'])
  const shown = groupPlan(run)!.groups.find(g => g.group.id === 'D')!.group
  expect(shown.tickets).toEqual(['d1', 'x'])
  expect(groupReviewArgs(run, shown)).toBe('high')
  expect(groupReviewArgs(run, run.groups!.find(g => g.id === 'D')!)).toBe('high')
  expect(commandArgsOf(run, 'final-review')).toBe('high')
})

test('un groupe sans ticket sensible, enregistré ni rattaché, garde --fix partout', () => {
  const run = activeRun(finishedD([{ id: 'y', name: 'Route', status: 'done', sensitive: false, logic: true, blockedBy: ['d1'] }]))!
  const shown = groupPlan(run)!.groups.find(g => g.group.id === 'D')!.group
  expect(shown.tickets).toEqual(['d1', 'y'])
  expect(groupReviewArgs(run, shown)).toBe('high --fix')
  expect(commandArgsOf(run, 'final-review')).toBe('high --fix')
})

/**
 * La mission du groupe D fini, sa date de revue relue telle quelle, en pause au stockage ; avec un second
 * ticket que le plan lui rattache, car un groupe d'un seul ticket n'a pas de revue du groupe.
 */
const storedD = (reviewedAt: unknown): Board => {
  const b = finishedD([{ id: 'd2', name: 'Doc', status: 'done', sensitive: false, logic: true, blockedBy: ['d1'] }])
  const run = activeRun(b)!
  const groups = run.groups!.map(g => (g.id === 'D' ? { ...g, reviewedAt } : g))
  return { ...b, runs: [{ ...run, status: 'paused', owner: undefined, groups } as Run], activeId: null }
}

test('les faits du compte rendu ne disent un groupe relu que pour une date de revue valide', () => {
  for (const reviewedAt of [null, 'hier', -5]) expect(reportFacts(storedD(reviewedAt).runs[0]!).join('\n')).not.toContain('reviewed by /code-review')
  expect(reportFacts(storedD(5_000).runs[0]!).join('\n')).toContain('D (Code): 2/2 done, reviewed by /code-review')
})

// Une date de revue hors forme ne compte pas pour la logique (`isGroupReviewed`) : le panneau non plus.
for (const [why, reviewedAt] of [['null', null], ['un texte', 'hier'], ['négative', -5]] as const) {
  test(`le panneau : une date de revue relue hors forme (${why}) ne montre pas « revu », la revue reste proposée`, { timeoutMs: 15000 }, async ($, on) => {
    mock.clock(on, { now: 64_000_000 })
    const stored = storedD(reviewedAt)
    mock.store(on, { 'board:': stored })
    world(on)
    await $.tool.call({ tool: TOOL, resume: stored.runs[0]!.id } as any)
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
    expect(await ui.find({ type: 'Text', text: /^✓.revu$/ })).toBeUndefined()
    expect(await ui.find({ key: 'review-group-D' })).toBeDefined()
    await ui.unmount()
  })
}

test('le panneau : une date de revue valide montre « revu »', { timeoutMs: 15000 }, async ($, on) => {
  mock.clock(on, { now: 64_000_000 })
  const stored = storedD(5_000)
  mock.store(on, { 'board:': stored })
  world(on)
  await $.tool.call({ tool: TOOL, resume: stored.runs[0]!.id } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await ui.find({ type: 'Text', text: /^✓.revu$/ })).toBeDefined()
  expect(await ui.find({ key: 'review-group-D' })).toBeUndefined()
  await ui.unmount()
})
