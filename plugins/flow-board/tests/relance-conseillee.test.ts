// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).
// La relance conseillée d'un ticket qui bute après trois approches : le bouton du rôle « Relance conseillée d'un bug non
// résolu » en premier, l'autre à côté ; « ↗ xhigh » seul en zone de la revue de sécurité, quel que soit le réglage. Claude
// nomme un bouton, que la personne clique ; en auto, la relance reste une question bloquante sur le groupe.

import { expect, mock, test } from 'claude-code/testing'

import { autoNote, autoOnNotice } from '../hooks/auto-consignes.ts'
import { GROUP_EFFORT } from '../hooks/effort.ts'
import { applyReport, emptyBoard, newRun } from '../hooks/model.ts'
import { settleRoles, type RoleSettings } from '../hooks/roles.ts'
import type { Board, Run } from '../types'
import { playStep, stepUsage, stoppedStep } from './flux-turn-step.ts'
import { start, world, writeBoard, type World } from './monde-coordination.ts'
import { storageMode } from './stockage.ts'

const T0 = 900_000_000
const LONG = { timeoutMs: 30_000 }
/** Hors du dossier `.claude/`, le mod n'a pas de fichier du réglage : chaque rôle y est à son défaut. */
const hasSettings = storageMode() === 'fichier'
const XHIGH_FIRST = '« ↗ xhigh » (recommandé) ou « ↗ Fable »'
const FABLE_FIRST = '« ↗ Fable » (recommandé) ou « ↗ xhigh »'
/** La 5e ligne de l'encart de confirmation « ⚡ Auto », mot pour mot : la même quel que soit le bouton réglé. */
const FABLE_LINE =
  'le chemin Fable d’un worker (Claude ne le prend jamais seul : il le suggère seulement pour un bug non résolu ; un rôle que tu as réglé sur Fable s’applique sans question ; l’effort relevé d’un ticket de jugement vient de sa ligne « Jugement », déclarée) ;'

/** Le réglage que rend le lecteur des fichiers quand le rôle y porte cette valeur ; `null` : un fichier hors forme. */
const read = (choice: string | null): RoleSettings =>
  settleRoles(choice === null ? { state: 'form' } : { state: 'read', entries: { 'relance-bug': { choice, at: new Date(T0 - 60_000).toISOString() } } }, { state: 'absent' }, T0).settings

/** Une mission en Implémentation, deux groupes dont aucun n'est parti. */
const mission = (): Run => {
  const run = newRun('implement', T0 - 6000, 'Boutique')
  const base: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const ticket = (id: string) => ({ id, name: id, status: 'todo', sensitive: false, logic: true, files: [`${id}.ts`] })
  return applyReport(base, { tickets: ['t1', 't2'].map(ticket), groups: [{ id: 'A', name: 'Un', tickets: ['t1'] }, { id: 'B', name: 'Deux', tickets: ['t2'] }] }, T0 - 5000).board.runs[0] as Run
}

const manual = (roles: RoleSettings): string => GROUP_EFFORT(true, undefined, 'P/effort-workers.md', null, undefined, roles)
const auto = (roles: RoleSettings): string => autoNote('implement', mission(), null, roles).join('\n')

const CASES: readonly [string, string | null, string][] = [
  ['« ↗ xhigh »', 'xhigh', XHIGH_FIRST],
  ['« ↗ Fable »', 'fable', FABLE_FIRST],
  ['une valeur inconnue', 'fable; rm', XHIGH_FIRST],
  ['un fichier illisible', null, XHIGH_FIRST],
]
for (const [name, choice, buttons] of CASES) {
  const other = buttons === XHIGH_FIRST ? FABLE_FIRST : XHIGH_FIRST
  test(`relance réglée sur ${name} : le texte donné en manuel nomme ${buttons}`, () => {
    const text = manual(read(choice))
    expect(text).toContain(`tu ne le suggères que pour relancer un ticket qui bute après trois approches (section 11, « Ticket qui bute »). Tu me nommes alors ${buttons},`)
    expect(text).not.toContain(other)
  })
  test(`relance réglée sur ${name} : le texte donné en auto nomme ${buttons}, dans une question bloquante sur le groupe`, () => {
    const text = auto(read(choice))
    expect(text).toContain(`ask a blocking question on that group, worded « Le ticket <id> bute après trois approches, la dernière sur l'avis du consultant. Pour le relancer : ${buttons} sur le groupe <G>. »`)
    expect(text).toContain('"waiting": [{"id": "bute-<id>", "group": "<G>", "text": "<that sentence>"}]')
    expect(text).toContain(`suggest it only for an unsolved bug, naming both buttons, ${buttons} (« ↗ xhigh » alone for a ticket in an area of the security review)`)
    expect(text).not.toContain(other)
  })
  test(`relance réglée sur ${name} : en zone de la revue de sécurité, « ↗ xhigh » seul, en manuel comme en auto`, () => {
    expect(manual(read(choice))).toContain(', « ↗ xhigh » seul en zone de sécurité.')
    expect(auto(read(choice))).toContain('(only « ↗ xhigh » for a ticket in an area of the security review: « Pour le relancer : « ↗ xhigh » sur le groupe <G>. »)')
  })
}

test('en auto, le chemin Fable reste une question quand Claude le prendrait ; un rôle réglé sur Fable s’applique sans question', () => {
  const ticked = { invariant: true, experience: false, contradiction: false, spend: false, reread: false } as Parameters<typeof autoNote>[2]
  const text = autoNote('implement', mission(), ticked).join('\n')
  expect(text).toContain('the Fable path for a worker: never take it yourself;')
  expect(text).toContain('a role the user set to Fable on the settings page is not this path, it applies without a question')
  expect(text).toContain('Still always asked, with no box:')
  expect(text).toContain('the Fable path when you are the one who would take it (a role the user set to Fable applies without a question)')
})

test('la consigne d’un allumage en cours de phase porte la relance réglée', () => {
  expect(autoOnNotice(mission(), null, read('fable'))).toContain(FABLE_FIRST)
  expect(autoOnNotice(mission(), null, read('xhigh'))).toContain(XHIGH_FIRST)
})

// ─── Dans la discussion : lu au moment où le texte est donné ─

const settings = (w: World, choice: string): void => {
  w.files['flow-board/modeles-par-role.json'] = JSON.stringify({ v: 1, roles: { 'relance-bug': { choice, at: new Date(T0 - 60_000).toISOString() } } })
}
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 140 }, view: {} },
} as const

test('la demande de lancement prend le réglage du moment ; l’encart « ⚡ Auto » ne nomme aucun bouton de relance', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  const run = { ...mission(), status: 'active' as const, owner: 'session-A', bornIn: 'session-A' } as Run
  writeBoard(w, b => ({ ...b, activeId: run.id, runs: [run] }))
  settings(w, 'fable')
  await start($)
  const ui = await $.ui.mount({ plugin: 'flow-board', surface: 'terminal', ...PANE } as any)
  const buttons = hasSettings ? FABLE_FIRST : XHIGH_FIRST
  await ui.press({ key: 'launch-linked-A' })
  expect(w.fills.at(-1)).toContain(`Tu me nommes alors ${buttons}, « ↗ xhigh » seul`)
  await ui.unmount()
  const band = await $.ui.mount({ plugin: 'flow-board', surface: 'terminal', ...PANE } as any)
  await band.press({ key: 'auto-on' })
  await band.unmount()
  const pane = await $.ui.mount({ plugin: 'flow-board', surface: 'terminal', ...PANE } as any)
  expect(await pane.find({ type: 'Text', text: FABLE_LINE })).toBeDefined()
  await pane.unmount()
})

test('Fable indisponible dans cette discussion : la demande de lancement nomme le bouton que dit la note des rôles, « ↗ xhigh » d’abord', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  on('classic.StopFailure', () => ({}))
  on('session.model', () => ({ value: 'opus' }))
  const sent: string[] = []
  on('turn.step', async function* (_$: unknown, e: any) {
    sent.push(String(e.model))
    return yield* stoppedStep(stepUsage(e.model))(_$, e)
  })
  const run = { ...mission(), status: 'active' as const, owner: 'session-A', bornIn: 'session-A' } as Run
  writeBoard(w, b => ({ ...b, activeId: run.id, runs: [run] }))
  const at = new Date(T0 - 60_000).toISOString()
  w.files['flow-board/modeles-par-role.json'] = JSON.stringify({ v: 1, roles: { 'relance-bug': { choice: 'fable', at }, 'suivi-groupes': { model: 'fable', effort: 'medium', at }, 'manager-autres': { model: 'fable', effort: 'medium', at } } })
  await start($)
  await playStep($, { model: 'opus', effort: 'medium' })
  // Témoin : la requête est bien partie sur Fable, dont la limite éteint le réglage ici.
  expect(sent).toEqual([hasSettings ? 'fable' : 'opus'])
  await ($ as any).classic.StopFailure({ session_id: 'session-A', transcript_path: '/t', cwd: '', hook_event_name: 'StopFailure', error: 'rate_limit' })
  const ui = await $.ui.mount({ plugin: 'flow-board', surface: 'terminal', ...PANE } as any)
  await ui.press({ key: 'launch-linked-A' })
  await ui.unmount()
  expect(w.fills.at(-1)).toContain(`Tu me nommes alors ${XHIGH_FIRST}, « ↗ xhigh » seul`)
})
