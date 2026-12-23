// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).
// Les rôles que Claude applique lui-même : la note du réglage jointe à chaque message, et le modèle et l'effort que le mod
// remplit dans un appel de l'outil Agent qui ne les donne pas.

import { expect, mock, test } from 'claude-code/testing'

import { REVIEWER_NAMES } from '../hooks/catalog.ts'
import { DEFAULT_ROLES, type RoleSettings } from '../hooks/effort.ts'
import { applyReport, emptyBoard, newRun } from '../hooks/model.ts'
import { agentTypeOf } from '../hooks/registry.ts'
import { roleOfAgentCall, rolesNote } from '../hooks/roles-note.ts'
import type { Board, Run } from '../types'
import { CORPUS, NON_TEXT } from './corpus.mjs'
import { keptState } from './etat-garde.ts'
import { TOOL, start, world, writeBoard, type World } from './monde-coordination.ts'
import { storageMode } from './stockage.ts'

const T0 = 900_000_000
const LONG = { timeoutMs: 30_000 }
/** Hors du dossier `.claude/`, le mod n'a pas de fichier du réglage : chaque rôle y est à son défaut. */
const hasSettings = storageMode() === 'fichier'
const HEAD = 'flow-board : le modèle et l\'effort des rôles que tu appliques toi-même'

/** Le réglage de ce poste, comme un clic du COO l'écrit ; un texte pour un fichier abîmé. */
const settings = (w: World, roles: Record<string, object> | string): void => {
  w.files['flow-board/modeles-par-role.json'] = typeof roles === 'string' ? roles : JSON.stringify({ v: 1, roles: Object.fromEntries(Object.entries(roles).map(([id, value]) => [id, { ...value, at: new Date(T0 - 60_000).toISOString() }])) })
}
const BACK = 'flow-board : les rôles que tu appliques toi-même sont tous revenus à leur défaut ; la note d\'avant sur leur modèle et leur effort ne vaut plus.'
const noteOf = (context: readonly string[] | undefined): string | null => (context ?? []).find(c => c.startsWith(HEAD) || c === BACK) ?? null
/** La note que porte le message suivant de la personne. */
const nextNote = async ($: any): Promise<string | null> => noteOf((await $.prompt.submit({ text: 'suite', origin: { kind: 'composer' } } as any)).context)
/** Une mission à deux groupes, dans le fichier des missions ; `isHere` : cette discussion la porte. */
const missionIn = (w: World, isHere: boolean): Run => {
  const run = newRun('implement', T0 - 6000, 'Boutique')
  const base: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const report = { tickets: [{ id: 't1', name: 'Un', files: ['a.ts'] }, { id: 't2', name: 'Deux', files: ['b.ts'] }], groups: [{ id: 'A', name: 'A', tickets: ['t1'] }, { id: 'B', name: 'B', tickets: ['t2'] }] }
  const owner = isHere ? 'session-A' : 'session-B'
  const mission = { ...(applyReport(base, report, T0 - 5000).board.runs[0] as Run), status: 'active' as const, owner, bornIn: owner }
  writeBoard(w, b => ({ ...b, ...(isHere ? { activeId: mission.id } : {}), runs: [mission] }))
  return mission
}

// ─── La note ──────────────────────────────────────────────────────────────

const rolesWith = (over: Record<string, object>): RoleSettings => ({ ...DEFAULT_ROLES, ...Object.fromEntries(Object.entries(over).map(([id, value]) => [id, { value, from: 'here' }])) }) as RoleSettings

test('la note entière nomme les revues, les spécialistes et la relance conseillée avec leur valeur, et aucun rôle que le mod applique lui-même', () => {
  const note = rolesNote(DEFAULT_ROLES, true)!
  for (const said of ['Relecteur d\'un ticket hors zone sensible : Opus medium', 'Relecteur d\'un ticket sensible (axe Spec) : Opus high', 'Passe « bogues » : Opus high', 'Revue de groupe : Opus high', 'Relecture du fond et de la forme : Opus high', 'Revue de sécurité : Opus high', 'Consultant : Fable medium', 'Consultant, depuis une discussion sur Sonnet : Opus high', 'Explorateur : Sonnet medium', 'Explorateur, quand il a manqué des liens entre modules : Sonnet high', 'Recherche de documentation : Sonnet medium', 'Questions sur Claude Code : Sonnet medium', 'Implémentation déléguée : Opus medium', 'Implémentation déléguée, bug difficile ou tests qui échouent : Opus high', 'Relance conseillée d\'un bug non résolu : ↗ xhigh']) expect(note).toContain(said)
  for (const own of ['COO :', 'Manager', 'Worker de', 'Pendant un ticket']) expect(note).not.toContain(own)
  expect(rolesNote(rolesWith({ 'relance-bug': { choice: 'fable' } }), true)).toContain('Relance conseillée d\'un bug non résolu : ↗ Fable')
})

test('la note dit qu’elle l’emporte sur une règle, et que les variantes se passent à l’appel d’après elle', () => {
  const note = rolesNote(DEFAULT_ROLES, true)!
  expect(note).toContain('cette note l\'emporte sur toute valeur qu\'une règle, une procédure ou une consigne nomme')
  expect(note).toContain('Un agent sans rôle dans cette note garde le modèle et l\'effort de son en-tête.')
  expect(note).toContain('Passe-les toi-même à l\'appel, d\'après cette note, pour « Implémentation déléguée », « Implémentation déléguée, bug difficile ou tests qui échouent », « Explorateur, quand il a manqué des liens entre modules », « Consultant, depuis une discussion sur Sonnet »')
})

test('la note dit que /code-review tourne sur le modèle de la session, et quelles revues partent alors dans un spécialiste, valeurs passées à l’appel', () => {
  expect(rolesNote(DEFAULT_ROLES, true)).toContain('/code-review (Claude Code) prend pour niveau l\'effort de son rôle et tourne sur le modèle de la session : quand le modèle de « Passe « bogues » », « Revue de groupe » est d\'une autre famille que celui que nomme ton prompt système, ou que ton mod envoie tes requêtes sur une autre famille que la sienne, confie cette revue à un spécialiste relecteur, en passant à l\'appel le modèle et l\'effort du rôle.')
})

test('chaque type et chaque description que la note dit remplis le sont, et les signes qu’elle permet aussi', () => {
  const said = rolesNote(DEFAULT_ROLES, true)!.split('dans deux cas seulement')[1]!.split('Passe-les toi-même')[0]!
  const types = ['agents:explorer', 'agents:researcher', 'agents:consultant', 'claude-code-guide']
  for (const subagent_type of types) expect([subagent_type, said.includes(subagent_type), roleOfAgentCall({ subagent_type }) !== null]).toEqual([subagent_type, true, true])
  const descriptions = [...said.matchAll(/« ([^»]+ · [^»]+) »/g)].map(m => m[1]!.replace(/<[^>]+>/g, 'É2 a.b, c: (d) -e'))
  expect(descriptions.length).toBe(6)
  for (const description of descriptions) expect([description, roleOfAgentCall({ description, subagent_type: 'general-purpose' }) !== null]).toEqual([description, true])
})

test('hors d’une mission : les seuls rôles qui s’écartent du défaut, rien sans écart', () => {
  expect(rolesNote(DEFAULT_ROLES, false)).toBeNull()
  // Changé puis remis à la valeur du défaut, ou changé pour un rôle que Claude n'applique pas : aucun écart à dire.
  expect(rolesNote(rolesWith({ explorateur: { model: 'sonnet', effort: 'medium' }, coo: { model: 'haiku', effort: 'low' } }), false)).toBeNull()
  const note = rolesNote(rolesWith({ explorateur: { model: 'haiku', effort: 'low' } }), false)!
  expect(note).toContain('Explorateur : Haiku low ; les autres rôles sont à leur défaut. ')
  expect(note).not.toContain('Revue de groupe :')
})

test('une discussion sans mission, puis le fichier changé, abîmé et remis au défaut : la note du message suivant suit', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  await start($)
  expect(await nextNote($)).toBeNull()
  settings(w, { recherche: { model: 'opus', effort: 'low' } })
  if (!hasSettings) return expect(await nextNote($)).toBeNull()
  expect(await nextNote($)).toContain('Recherche de documentation : Opus low ; les autres rôles sont à leur défaut')
  settings(w, { recherche: { model: 'haiku', effort: 'xhigh' } })
  expect(await nextNote($)).toContain('Recherche de documentation : Haiku xhigh')
  // Illisible : tout est au défaut, donc sans écart ; le retour se dit une fois, puis plus rien.
  settings(w, '{"v":1,"roles":')
  expect(await nextNote($)).toBe(BACK)
  expect(await nextNote($)).toBeNull()
})

test('une discussion qui porte une mission : la note entière à chaque message, aux valeurs du moment', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  missionIn(w, true)
  await start($)
  expect(await nextNote($)).toContain('Revue de groupe : Opus high')
  expect(await nextNote($)).toContain('Revue de groupe : Opus high')
  settings(w, { 'revue-groupe': { model: 'sonnet', effort: 'xhigh' } })
  const note = await nextNote($)
  expect(note).toContain(hasSettings ? 'Revue de groupe : Sonnet xhigh' : 'Revue de groupe : Opus high')
  expect(note).toContain('Consultant : Fable medium')
})

test('un worker qui reçoit sa délégation en plein tour : la réponse de l’outil flow porte la note entière, une fois, puis chaque message', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  const mission = missionIn(w, false)
  await start($)
  expect(await nextNote($)).toBeNull()
  const say = async (input: Record<string, unknown>) => String(((await $.tool.call({ tool: TOOL, ...input } as any)) as { result?: unknown }).result)
  expect(await say({ delegate: mission.id, group: 'A', main: '[abc123]' })).toContain(HEAD)
  expect(await say({ set: [{ id: 't1', status: 'doing' }] })).not.toContain(HEAD)
  settings(w, { 'passe-bogues': { model: 'opus', effort: 'xhigh' } })
  if (!hasSettings) return expect(await nextNote($)).toContain('Passe « bogues » : Opus high')
  expect(await say({ set: [{ id: 't1', status: 'done' }] })).toContain('Passe « bogues » : Opus xhigh')
  expect(await nextNote($)).toContain('Passe « bogues » : Opus xhigh')
})

/** Une note d'écart dite, puis le réglage remis au défaut : la ligne du retour est due. */
const backIsDue = async ($: any, w: World): Promise<void> => {
  settings(w, { recherche: { model: 'haiku', effort: 'low' } })
  expect(await nextNote($)).toContain('Recherche de documentation : Haiku low')
  delete w.files['flow-board/modeles-par-role.json']
}

test('la ligne du retour ne compte pas comme dite sur un message refusé, ni au tour d’une commande', LONG, async ($, on) => {
  if (!hasSettings) return
  mock.clock(on, { now: T0 })
  const w = world(on)
  await start($)
  await backIsDue($, w)
  w.submit.drop = true
  await $.prompt.submit({ text: 'refusé', origin: { kind: 'composer' } } as any)
  w.submit.drop = false
  await $.prompt.submit({ text: '/autre', command: { name: 'autre', args: '' }, origin: { kind: 'composer' } } as any)
  expect(await nextNote($)).toBe(BACK)
  expect(await nextNote($)).toBeNull()
})

test('la ligne du retour reste due après une compaction, un rechargement du mod ou une reprise', LONG, async ($, on) => {
  if (!hasSettings) return
  mock.clock(on, { now: T0 })
  const w = world(on)
  const state = keptState(on, 'rolesNoteGiven')
  on('session.compact', () => ({ messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }))
  await start($)
  await backIsDue($, w)
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'x', toolUses: [] }] } as any)
  await $.session.end({ sessionId: 'session-A', reason: 'resume' } as any)
  state.reopen()
  await start($)
  expect(await nextNote($)).toBe(BACK)
  expect(await nextNote($)).toBeNull()
  // Illisible ou hors de sa forme : rien n'est dit de plus.
  for (const value of ['true', 1, {}]) {
    state.put(value)
    expect(await nextNote($)).toBeNull()
  }
})

test('après un message refusé ou une commande, la réponse de l’outil flow redit la note, même revenue à celle dite avant', LONG, async ($, on) => {
  if (!hasSettings) return
  mock.clock(on, { now: T0 })
  const w = world(on)
  missionIn(w, true)
  await start($)
  const say = async () => String(((await $.tool.call({ tool: TOOL, set: [{ id: 't1', status: 'doing' }] } as any)) as { result?: unknown }).result)
  await nextNote($)
  expect(await say()).not.toContain(HEAD)
  w.submit.drop = true
  await nextNote($)
  w.submit.drop = false
  expect(await say()).toContain(HEAD)
  await nextNote($)
  settings(w, { 'revue-groupe': { model: 'sonnet', effort: 'low' } })
  await $.prompt.submit({ text: '/autre', command: { name: 'autre', args: '' }, origin: { kind: 'composer' } } as any)
  // Le réglage revient pendant le tour de la commande : la note jointe à la commande disait autre chose.
  delete w.files['flow-board/modeles-par-role.json']
  expect(await say()).toContain('Revue de groupe : Opus high')
  expect(await say()).not.toContain(HEAD)
})

test('après une compaction, la réponse de l’outil flow redit la note ; après un calcul à l’avance, non', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  missionIn(w, true)
  on('session.compact', () => ({ messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }))
  await start($)
  const say = async () => String(((await $.tool.call({ tool: TOOL, set: [{ id: 't1', status: 'doing' }] } as any)) as { result?: unknown }).result)
  const compact = (trigger: string) => $.session.compact({ trigger, messages: [{ role: 'user', text: 'x', toolUses: [] }] } as any)
  await nextNote($)
  expect(await say()).not.toContain(HEAD)
  await compact('precompute')
  expect(await say()).not.toContain(HEAD)
  await compact('auto')
  expect(await say()).toContain(HEAD)
  expect(await say()).not.toContain(HEAD)
})

// ─── L'appel de l'outil Agent ─────────────────────────────────────────────

/** Le lanceur : l'appel tel qu'il arrive au moteur, modèle et effort seulement. */
const launcher = ($: any, on: any) => {
  const seen: any[] = []
  on('tool.call', { tool: 'Agent' }, (_$: unknown, e: any) => (seen.push(e), { result: { status: 'completed', agentId: `a${seen.length}` } }) as any)
  return async (call: Record<string, unknown>) => {
    await $.tool.call({ tool: 'Agent', prompt: 'p', tool_use_id: `c${seen.length}`, ...call } as any)
    const { model, effort } = seen.at(-1)
    return `${model}/${effort}`
  }
}

test('chaque ligne de la table remplit le modèle et l’effort de son rôle, au défaut puis réglé, sans mission', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  const launch = launcher($, on)
  await start($)
  const table: [string, Record<string, unknown>, string][] = [
    ['explorateur', { subagent_type: 'agents:explorer', description: 'Carte du module' }, 'sonnet/medium'],
    ['recherche', { subagent_type: 'agents:researcher', description: 'Doc' }, 'sonnet/medium'],
    ['consultant', { subagent_type: 'agents:consultant', description: 'Un avis' }, 'fable/medium'],
    ['consultant', { subagent_type: 'general-purpose', description: 'Consultant · décision 07 bis' }, 'fable/medium'],
    ['guide-claude-code', { subagent_type: 'claude-code-guide', description: 'Hooks' }, 'sonnet/medium'],
    ['relecteur-ticket', { subagent_type: 'general-purpose', description: 'Standards+Spec · E2' }, 'opus/medium'],
    ['relecteur-sensible', { description: 'Spec · 14' }, 'opus/high'],
    ['revue-securite', { subagent_type: 'general-purpose', description: 'Sécurité · groupe A' }, 'opus/high'],
    ['relecture-fond-forme', { subagent_type: 'general-purpose', description: 'Fond et forme · A2' }, 'opus/high'],
  ]
  for (const [role, call, atDefault] of table) {
    expect([role, await launch(call)]).toEqual([role, atDefault])
    settings(w, { [role]: { model: 'haiku', effort: 'xhigh' } })
    expect([role, await launch(call)]).toEqual([role, hasSettings ? 'haiku/xhigh' : atDefault])
    // Réglage illisible : le défaut du rôle.
    settings(w, '{"v":1')
    expect([role, await launch(call)]).toEqual([role, atDefault])
    delete w.files['flow-board/modeles-par-role.json']
  }
})

test('un champ que l’appel donne n’est jamais changé, l’autre est rempli seul ; hors de la table, rien', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  world(on)
  const launch = launcher($, on)
  await start($)
  const spec = { subagent_type: 'general-purpose', description: 'Spec · 14' }
  expect(await launch({ ...spec, model: 'haiku', effort: 'low' })).toBe('haiku/low')
  expect(await launch({ ...spec, model: 'haiku' })).toBe('haiku/high')
  expect(await launch({ ...spec, effort: 'max' })).toBe('opus/max')
  // Donné, même vide ou nul : laissé tel quel.
  expect(await launch({ ...spec, model: null, effort: '' })).toBe('null/')
  // Un nom seul ne dit pas un coéquipier (un relecteur en porte un aussi) : la table décide.
  expect(await launch({ ...spec, name: 'relecteur-14' })).toBe('opus/high')
  // Hors de la table : un spécialiste ordinaire, celui de Claude Code, un coéquipier, un appel qui nomme une équipe, un fork.
  expect(await launch({ subagent_type: 'general-purpose', description: 'Implémente le ticket 3' })).toBe('undefined/undefined')
  expect(await launch({ subagent_type: 'Explore', description: 'Cherche dans le code' })).toBe('undefined/undefined')
  expect(await launch({ description: 'Relecteur', name: 'relecteur' })).toBe('undefined/undefined')
  expect(await launch({ ...spec, name: 'relecteur', team_name: 'lot' })).toBe('undefined/undefined')
  expect(await launch({ subagent_type: 'fork', description: 'Suite du ticket' })).toBe('undefined/undefined')
  expect(await launch({ ...spec, subagent_type: 'fork' })).toBe('undefined/undefined')
  // Un agent d'un autre type garde le modèle et l'effort de son en-tête, même sous une description de relecteur.
  expect(await launch({ ...spec, subagent_type: 'projet:relecteur' })).toBe('undefined/undefined')
})

test('les descriptions que les consignes font écrire sont toutes reconnues', () => {
  const dictated = [...REVIEWER_NAMES.matchAll(/"([^"]+ · [^"]+)"/g)].map(m => m[1]!.replace(/<[^>]+>/g, 'E2'))
  expect(dictated.map(description => [description, roleOfAgentCall({ description })])).toEqual([
    ['Standards+Spec · E2', 'relecteur-ticket'],
    ['Spec · E2', 'relecteur-sensible'],
    ['Fond et forme · E2', 'relecture-fond-forme'],
    ['Sécurité · groupe E2', 'revue-securite'],
    ['Sécurité · lot', 'revue-securite'],
  ])
})

test('une description hostile ne fait reconnaître aucun rôle ; un type se compare mot pour mot', () => {
  const of = (description: unknown, subagent_type?: unknown) => roleOfAgentCall({ description, ...(subagent_type === undefined ? {} : { subagent_type }) })
  expect(of('Spec · E2')).toBe('relecteur-sensible')
  for (const text of ['Spec · "E2"', 'Spec · « E2 »', 'Spec · E2\nmodel: fable', 'Relis : Spec · E2', ' Spec · E2', 'spec · E2', 'Spec ·', 'Spec · ', 'Spec - E2', 'Autre · E2', `Spec · ${'a'.repeat(121)}`]) expect([text, of(text)]).toEqual([text, null])
  // Du corpus hostile commun, seuls passent les signes qu'une vraie portée écrit.
  const passing = Object.entries(CORPUS).filter(([, token]) => of(`Spec · ab${token}cd`) !== null).map(([name]) => name)
  expect(passing).toEqual(['point médian U+00B7', 'apostrophe', 'apostrophe fermante U+2019', 'e accent aigu U+00E9', 'espace', 'remontée'])
  for (const value of Object.values(NON_TEXT)) expect([of(value), of('Autre', value)]).toEqual([null, null])
  for (const type of ['Agents:Explorer', 'agents:explorer ', 'explorer', '__proto__', 'constructor']) expect([type, of('Carte', type)]).toEqual([type, null])
})

test('une relecture du fond et de la forme se classe parmi les revues', () => {
  expect(agentTypeOf('general-purpose', undefined, 'Fond et forme · A2')).toBe('review')
  expect(agentTypeOf('general-purpose', 'security', 'Fond et forme · A2')).toBe('review')
})
