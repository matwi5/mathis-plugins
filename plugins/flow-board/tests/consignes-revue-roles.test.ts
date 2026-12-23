// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).
// Les consignes de revue prennent le modèle et l'effort de leur rôle au moment où elles sont données. Invariant : « Une
// consigne de revue ne nomme jamais d'autre modèle ni d'autre effort que la constante des listes fermées que le lecteur du
// réglage rend au moment où elle est donnée, et jamais `max`. »

import { expect, mock, test } from 'claude-code/testing'

import { commandLineOf } from '../hooks/catalog.ts'
import { autoNote } from '../hooks/auto-consignes.ts'
import { coachingNote, linkedGroupReview, linkedSecurityReview, type LotProcedure } from '../hooks/decoupage.ts'
import { DEFAULT_ROLES, type RoleSettings } from '../hooks/effort.ts'
import { applyReport, emptyBoard, newRun } from '../hooks/model.ts'
import type { Board, Run, SyncState } from '../types'
import { start, world, writeBoard, type World } from './monde-coordination.ts'
import { storageMode } from './stockage.ts'

const T0 = 900_000_000
const LONG = { timeoutMs: 30_000 }
/** Hors du dossier `.claude/`, le mod n'a pas de fichier du réglage : chaque rôle y est à son défaut. */
const hasSettings = storageMode() === 'fichier'
const REVIEWS = ['relecteur-ticket', 'relecteur-sensible', 'passe-bogues', 'revue-groupe', 'relecture-fond-forme', 'revue-securite'] as const
const SYNC = { isGitHub: null } as unknown as SyncState
const LOT: LotProcedure = { procedure: '/p/procedure-groupe.md', tdd: 'tdd', ticketReview: 'revue', securityMethod: '/p/securite.md', readingMethod: '/p/relecture.md' }

const rolesWith = (over: Record<string, object>): RoleSettings => ({ ...DEFAULT_ROLES, ...Object.fromEntries(Object.entries(over).map(([id, value]) => [id, { value, from: 'here' }])) }) as RoleSettings

/** Une mission en Implémentation : deux groupes, ou un lot sans groupes ; `status` : l'état de ses tickets. */
const missionOf = (hasGroups: boolean, status: 'doing' | 'done'): Run => {
  const run = newRun('implement', T0 - 6000, 'Boutique')
  const base: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const ticket = (id: string) => ({ id, name: id, status, sensitive: status === 'doing', logic: true, files: [`${id}.ts`] })
  const groups = [{ id: 'A', name: 'Un', tickets: ['t1', 't2'] }, { id: 'B', name: 'Deux', tickets: ['t3', 't4'] }]
  const { board } = applyReport(base, { tickets: ['t1', 't2', 't3', 't4'].map(ticket), ...(hasGroups ? { groups } : {}) }, T0 - 5000)
  return (status === 'doing' ? applyReport(board, { step: 'checks' }, T0 - 4000).board : board).runs[0] as Run
}
const noteFor = (id: string, run: Run, roles: RoleSettings, isRepo = true, lot: LotProcedure | null = null): string =>
  coachingNote(id, run, SYNC, isRepo, 's', null, 0, null, false, lot, null, [], null, null, 'on', null, null, roles)

/** Chaque texte de revue que le code compose, par endroit, à un réglage donné. */
const reviewTexts = (roles: RoleSettings): Record<string, string> => ({
  'revue confiée à un worker': `${linkedGroupReview(roles)} ; ${linkedSecurityReview('les commits du groupe', roles)}`,
  'onglet Commandes': commandLineOf('final-review', roles),
  ...Object.fromEntries(
    [true, false].flatMap(isRepo => {
      const where = isRepo ? 'git' : 'sans git'
      return [
        [`implement à groupes, ${where}`, noteFor('implement', missionOf(true, 'done'), roles, isRepo)],
        [`implement d'un lot, ${where}`, noteFor('implement', missionOf(false, 'done'), roles, isRepo, LOT)],
        [`revue d'un groupe, ${where}`, noteFor('final-review', missionOf(true, 'done'), roles, isRepo)],
        [`revue d'un lot, ${where}`, noteFor('final-review', missionOf(false, 'done'), roles, isRepo)],
        [`passe bogues, ${where}`, noteFor('final-review', missionOf(true, 'doing'), roles, isRepo)],
        [`relecture de branche, ${where}`, noteFor('branch-review', missionOf(false, 'done'), roles, isRepo)],
      ]
    }),
  ),
})

/** Les textes de revue qui ne prennent aucune valeur : ceux du mode auto, hors de sa ligne sur le chemin Fable d'un worker. */
const fixedTexts = (): Record<string, string> => {
  const auto = (id: string, hasGroups: boolean) =>
    autoNote(id, missionOf(hasGroups, 'done'))
      .join('\n')
      .replace(/5\) the Fable path.*?; 6\)/, '6)')
  return { "auto, implement d'un lot": auto('implement', false), "auto, revue d'un groupe": auto('final-review', true), 'auto, revue de branche': auto('branch-review', false) }
}

test('chaque rôle de revue, changé seul, change ses consignes et aucune autre', () => {
  const said = (text: string) => ({
    'relecteur-ticket': text.includes('both axes in a single reviewer subagent (Agent tool, model sonnet, effort low, passed explicitly)'),
    'relecteur-sensible': text.includes('in a single reviewer subagent (Agent tool, model sonnet, effort low, passed explicitly) filled from the Spec-only variant'),
    'passe-bogues': text.includes('the bug pass, /code-review low of Claude Code (Skill tool "code-review", arguments "low --max-findings all'),
    'revue-groupe': text.includes('Revue du groupe (/code-review low --fix of Claude Code'),
    'relecture-fond-forme': text.includes('description "Fond et forme · <ticket>", model sonnet, effort low, passed explicitly'),
    'revue-securite': text.includes('("Sécurité · lot" without groups), model sonnet, effort low, in a single pass'),
  })
  const none = Object.fromEntries(REVIEWS.map(id => [id, false]))
  const run = missionOf(true, 'done')
  expect(said(noteFor('implement', run, DEFAULT_ROLES))).toEqual(none)
  for (const id of REVIEWS) expect([id, said(noteFor('implement', run, rolesWith({ [id]: { model: 'sonnet', effort: 'low' } })))]).toEqual([id, { ...none, [id]: true }])
})

test('la passe « bogues » n’a qu’un niveau, celui de son rôle, seconde passe comprise : plus de montée pour une suppression ou la concurrence', () => {
  const text = noteFor('implement', missionOf(true, 'done'), rolesWith({ 'passe-bogues': { model: 'opus', effort: 'medium' } }))
  expect(text).toContain('arguments "medium --max-findings all <the snapshot range> consignes : <path>"')
  expect(text).toContain('a single further pass, at the same level, reads everything changed since its snapshot')
  expect(text).toContain('gets its own pass, at the same level, on that change alone')
  expect(text).not.toContain('<level> being')
  expect(text).not.toContain('bug pass effort criterion')
})

test('/code-review : une session d’une autre famille que le rôle confie la revue à un relecteur au réglage du rôle, et la consigne de la revue elle-même le dit', () => {
  const roles = rolesWith({ 'passe-bogues': { model: 'sonnet', effort: 'xhigh' }, 'revue-groupe': { model: 'fable', effort: 'medium' } })
  const handOver = (model: string, effort: string) =>
    `if you who read this do not run on the ${model} family (the model your system prompt names), or if your mod sends your requests to a model of another family than that one (a flow-board note, « tes requêtes partent sur … », or the answer to your "delegate" call names it; a change of effort alone does not count), hand this review to a reviewer subagent (Agent tool, general-purpose, model ${model}, effort ${effort}, passed explicitly), which launches it itself; the reviewer it is handed to does it itself, without handing it over again; if you should hand it over and cannot launch a subagent, stop and say so, without reviewing on another model`
  const texts = reviewTexts(roles)
  expect(texts['implement à groupes, git']).toContain(handOver('sonnet', 'xhigh'))
  expect(texts['implement à groupes, git']).toContain(handOver('fable', 'medium'))
  expect(texts['passe bogues, git']).toContain(handOver('sonnet', 'xhigh'))
  expect(texts["revue d'un groupe, git"]).toContain(handOver('fable', 'medium'))
  expect(texts["revue d'un lot, git"]).toContain(handOver('fable', 'medium'))
  // Cette demande va au manager, qui la transmet : la condition parle du worker, à la troisième personne.
  expect(texts['revue confiée à un worker']).toContain('si cette session ne tourne pas sur la famille fable (le modèle que nomme son prompt système), ou si son mod envoie ses requêtes sur un modèle d\'une autre famille que celle-là (une note de flow-board, « tes requêtes partent sur … », ou la réponse à son appel « delegate » le nomme ; un effort seul changé ne compte pas), elle confie cette revue à un spécialiste relecteur (outil Agent, type general-purpose, modèle fable, effort medium, passés explicitement), qui la lance lui-même')
  expect(texts['revue confiée à un worker']).not.toMatch(/\btoi\b|\bton\b/)
})

test('aucun texte de revue ne porte un modèle ni un niveau qui ne vienne du réglage, ni « max »', () => {
  /** Ce qui nomme autre chose qu'un réglage : la gravité d'un constat, une option de `/code-review`. */
  const notSettings = [/medium or high severity/g, /medium severity or more/g, /severity: high, medium or low/g, /--max-findings/g]
  const named = (text: string) => [...notSettings.reduce((t, r) => t.replace(r, ''), text).matchAll(/\b(opus|sonnet|haiku|fable|low|medium|high|xhigh|max)\b/gi)].map(m => m[0])
  // Aucun réglage par défaut n'a cette paire : une valeur écrite en dur se voit.
  const roles = rolesWith(Object.fromEntries(REVIEWS.map(id => [id, { model: 'haiku', effort: 'low' }])))
  const texts = Object.entries(reviewTexts(roles))
  expect(texts.length).toBe(14)
  for (const [where, text] of texts) expect([where, named(text).filter(word => word !== 'haiku' && word !== 'low')]).toEqual([where, []])
  for (const [where, text] of Object.entries(fixedTexts())) expect([where, named(text)]).toEqual([where, []])
  // Le même parcours voit bien une valeur : au défaut, chaque texte en porte une d'une autre paire.
  for (const [where, text] of Object.entries(reviewTexts(DEFAULT_ROLES))) expect([where, named(text).length > 0, named(text).includes('haiku')]).toEqual([where, true, false])
})

// ─── Dans la discussion : lu dans le fichier au moment où la consigne part ─

const settings = (w: World, roles: Record<string, object> | string): void => {
  w.files['flow-board/modeles-par-role.json'] = typeof roles === 'string' ? roles : JSON.stringify({ v: 1, roles: Object.fromEntries(Object.entries(roles).map(([id, value]) => [id, { ...value, at: new Date(T0 - 60_000).toISOString() }])) })
}
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 140 }, view: {} },
} as const

/** Cette discussion porte la mission, son groupe A fait ici et relu ticket par ticket, son groupe B rendu par un worker. */
const carried = (w: World): void => {
  const run = missionOf(true, 'done')
  const mission = { ...run, status: 'active' as const, owner: 'session-A', bornIn: 'session-A', groups: run.groups!.map(g => (g.id === 'B' ? { ...g, delegated: { at: T0 - 1000, session: 'bbbb1111-2222-3333-4444-555566667777' } } : g)) } as Run
  writeBoard(w, b => ({ ...b, activeId: mission.id, runs: [mission] }))
}

test('un rôle changé dans le fichier change la consigne suivante ; un fichier illisible, une valeur inconnue ou « max » rendent le défaut', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  carried(w)
  await start($)
  const implement = async () => (await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })).text as string
  const bugPass = (level: string) => `arguments "${level} --max-findings all`
  expect(await implement()).toContain(bugPass('high'))
  settings(w, Object.fromEntries(REVIEWS.map(id => [id, { model: 'sonnet', effort: 'low' }])))
  const changed = await implement()
  if (!hasSettings) return expect(changed).toContain(bugPass('high'))
  expect(changed).toContain(bugPass('low'))
  expect(changed).toContain('both axes in a single reviewer subagent (Agent tool, model sonnet, effort low, passed explicitly)')
  expect(changed).toContain('Revue du groupe (/code-review low --fix of Claude Code')
  expect(changed).toContain('that its bug pass duplicates, in a single reviewer subagent (Agent tool, model sonnet, effort low, passed explicitly)')
  expect(changed).toContain('description "Fond et forme · <ticket>", model sonnet, effort low, passed explicitly)')
  for (const broken of ['{"v":1,"roles":', JSON.stringify({ v: 1, roles: {} })]) {
    settings(w, broken)
    expect(await implement()).toContain(bugPass('high'))
  }
  for (const value of [{ model: 'opus', effort: 'max' }, { model: 'opus; rm', effort: 'low' }, { effort: 'low' }]) {
    settings(w, { 'passe-bogues': value })
    const text = await implement()
    expect(text).toContain(bugPass('high'))
    expect(text).not.toContain('effort max')
  }
})

test('la commande et les demandes que met le tableau de bord prennent le réglage du moment du clic', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  carried(w)
  await start($)
  const ui = await $.ui.mount({ plugin: 'flow-board', surface: 'terminal', ...PANE } as any)
  await ui.press({ key: 'review-group-A' })
  expect(w.fills.at(-1)).toBe('/code-review high --fix')
  // Changé après le dessin du panneau : c'est l'instant du clic qui compte.
  settings(w, { 'revue-groupe': { model: 'opus', effort: 'xhigh' }, 'revue-securite': { model: 'sonnet', effort: 'medium' } })
  await ui.press({ key: 'review-group-A' })
  expect(w.fills.at(-1)).toBe(hasSettings ? '/code-review xhigh --fix' : '/code-review high --fix')
  await ui.press({ key: 'review-linked-B' })
  const asked = w.fills.at(-1)!
  if (!hasSettings) return expect(asked).toContain('la revue est /code-review high --fix (')
  expect(asked).toContain('la revue est /code-review xhigh --fix (outil Skill « code-review », arguments « xhigh --fix ')
  expect(asked).toContain('general-purpose, modèle opus, effort xhigh, passés explicitement')
  expect(asked).toContain('description « Sécurité · groupe <lettre> », modèle sonnet, effort medium, en une seule passe')
  await ui.unmount()
  // « ⛨ Revue de sécurité », sur un groupe relu dont la revue est conseillée.
  await $.tool.call({ tool: 'mcp__flow-board__flow', reviewed: ['A'] } as any)
  await $.tool.call({ tool: 'mcp__flow-board__flow', security: { group: 'A', advised: true, why: 'accès' } } as any)
  const again = await $.ui.mount({ plugin: 'flow-board', surface: 'terminal', ...PANE } as any)
  await again.press({ key: 'security-group-A' })
  expect(w.fills.at(-1)).toContain('description « Sécurité · groupe A », modèle sonnet, effort medium, en une seule passe')
  await again.unmount()
})
