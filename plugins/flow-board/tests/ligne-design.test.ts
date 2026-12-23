// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).
//
// La ligne « Design » d'un ticket dans ce que Claude lit : la consigne du découpage la demande et la fait envoyer, le
// brief d'un groupe marque ses tickets de design et demande un rendu soigné, les faits du compte rendu les nomment. Un
// ticket muet n'est jamais dit de design. Le drapeau lui-même est dans drapeau-design.test.ts.

import { expect, mock, test } from 'claude-code/testing'

import { autoNote } from '../hooks/auto-consignes.ts'
import * as split from '../hooks/decoupage.ts'
import { currentPhase } from '../hooks/basics.ts'
import { applyReport, emptyBoard, newRun, reportFacts } from '../hooks/model.ts'
import { DEFAULT_ROLES, type RoleSettings } from '../hooks/roles.ts'
import type { Board, Run } from '../types'
import { start, world, writeBoard } from './monde-coordination.ts'
import { storageMode } from './stockage.ts'

const { coachingNote, judgedTicketList, splitRequest, ticketList } = split
/** Lue par le module : le fichier se charge aussi contre un `hooks/` qui ne l'a pas, pour prouver les autres tests rouges. */
const designBrief = (run: Run, ids: readonly string[]): string => split.designBrief(run, ids)

const T0 = 900_000_000
const LONG = { timeoutMs: 30_000 }

const rolesWith = (jugement: 'medium' | 'high' | 'xhigh', design: 'medium' | 'high' | 'xhigh'): RoleSettings => ({
  ...DEFAULT_ROLES,
  'ticket-jugement': { value: { effort: jugement }, from: 'here' },
  'ticket-design': { value: { effort: design }, from: 'here' },
})

/** Une mission dont le groupe A porte ces tickets, aux drapeaux donnés (sans drapeau : muet), et le groupe B un ticket sans rapport : un plan d'un seul groupe ne s'enregistre pas. */
const mission = (tickets: Record<string, { judgment?: boolean; design?: boolean }>): Run => {
  const run = newRun('implement', T0 - 6000, 'Boutique')
  const board: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const ids = Object.keys(tickets)
  return applyReport(board, { tickets: ids.map(id => ({ id, name: `Écran ${id}`, status: 'todo', files: [`${id}.ts`], ...tickets[id] })).concat({ id: '99', name: 'Autre', status: 'todo', files: ['z.ts'] }), groups: [{ id: 'A', name: 'Un', tickets: ids }, { id: 'B', name: 'Deux', tickets: ['99'] }] }, T0 - 5000).board.runs[0] as Run
}

const CARE = 'vise expressément un rendu soigné (mise en page, typographie, couleurs, états), pas le rendu simple par défaut, et charge le skill de design d\'interface s\'il est disponible (frontend-design, par exemple).'

// ─── Le brief d'un groupe et les faits du compte rendu, par état ─

type State = { name: string; tickets: Record<string, { judgment?: boolean; design?: boolean }>; marks: string; care: string; facts: string | null }
const STATES: readonly State[] = [
  { name: 'aucun ticket de design', tickets: { '01': { design: false }, '02': { design: false } }, marks: '1) 01 — Écran 01 ; 2) 02 — Écran 02', care: '', facts: null },
  { name: 'des tickets muets', tickets: { '01': {}, '02': {} }, marks: '1) 01 — Écran 01 ; 2) 02 — Écran 02', care: '', facts: null },
  {
    name: 'un ticket de design, l’autre muet',
    tickets: { '01': { design: true }, '02': {} },
    marks: '1) 01 — Écran 01 (Design : oui, drapeau posé) ; 2) 02 — Écran 02 ; pour 01, le drapeau « Design » est déjà posé dans la mission : ne le renvoie pas au manager',
    care: `Pour le ticket de design 01, ${CARE}`,
    facts: 'Écran 01 [01] (group A).',
  },
  {
    name: 'plusieurs tickets de design',
    tickets: { '01': { design: true }, '02': { design: false }, '03': { design: true } },
    marks: '1) 01 — Écran 01 (Design : oui, drapeau posé) ; 2) 02 — Écran 02 ; 3) 03 — Écran 03 (Design : oui, drapeau posé) ; pour 01, 03, le drapeau « Design » est déjà posé dans la mission : ne le renvoie pas au manager',
    care: `Pour les tickets de design 01, 03, ${CARE}`,
    facts: 'Écran 01 [01] (group A); Écran 03 [03] (group A).',
  },
  {
    name: 'un ticket à la fois de jugement et de design',
    tickets: { '01': { judgment: true, design: true }, '02': { judgment: true } },
    marks: '1) 01 — Écran 01 (Jugement : oui, drapeau posé) (Design : oui, drapeau posé) ; 2) 02 — Écran 02 (Jugement : oui, drapeau posé) ; pour 01, 02, le drapeau « Jugement » est déjà posé dans la mission : ne le renvoie pas au manager ; pour 01, le drapeau « Design » est déjà posé dans la mission : ne le renvoie pas au manager',
    care: `Pour le ticket de design 01, ${CARE}`,
    facts: 'Écran 01 [01] (group A).',
  },
]

for (const { name, tickets, marks, care, facts } of STATES) {
  test(`${name} : la liste du brief, la consigne du rendu soigné et les faits du compte rendu`, () => {
    const run = mission(tickets)
    const ids = Object.keys(tickets)
    expect(judgedTicketList(run, ids)).toBe(marks)
    expect(designBrief(run, ids)).toBe(care)
    if (care === '') expect(judgedTicketList(run, ids)).toBe(ticketList(run, ids))
    const line = reportFacts(run, 0, null, 'on', undefined, rolesWith('xhigh', 'medium')).find(l => l.startsWith('- Design tickets'))
    if (facts === null) expect(line).toBeUndefined()
    else
      expect(line).toBe(
        `- Design tickets (« Design : oui »: run in medium at least while in progress, by the setting of the moment, or on Fable when their group was launched by « ↗ Fable » or by a worker role the user set to Fable): ${facts} Name them in the report next to the judgement tickets, with the path of their groups, as the report instructions say.`,
      )
  })
}

test('un ticket de design hors du groupe ne donne pas la consigne à ce groupe', () => {
  expect(designBrief(mission({ '01': { design: true }, '02': {} }), ['02'])).toBe('')
})

// ─── La consigne du découpage ─

const SYNC = { isGitHub: false } as any
const splitNote = (roles: RoleSettings): string => coachingNote('to-tickets', newRun('to-tickets', T0, 'Boutique'), SYNC, true, 's', null, 0, null, false, null, null, [], null, null, 'on', null, null, roles)

test('la consigne du découpage demande la ligne « Design », sa définition et l’envoi du champ', () => {
  const text = splitNote(DEFAULT_ROLES)
  expect(text).toContain('« Design : oui » or « Design : non », by the list « Critères du ticket de design » in the same section (« oui » when the deliverable is the visual rendering of an interface or of a graphic: an app screen, a web page, an illustration, pixel art; « non » for the interface of a plugin and for a very simple thing)')
  expect(text).toContain('you send all four: {"tickets": [{"id": "...", "sensitive": true|false, "logic": true|false, "judgment": true|false, "design": true|false}]}')
  expect(text).toContain('« Jugement : », « Design : », « **Invariant :** »')
})

const EFFORTS: readonly ['medium' | 'high' | 'xhigh', 'medium' | 'high' | 'xhigh'][] = [['xhigh', 'high'], ['high', 'medium'], ['medium', 'xhigh']]
for (const [jugement, design] of EFFORTS) {
  test(`jugement en ${jugement}, design en ${design} : le découpage, le découpage de pistes et la déclaration en auto disent ces efforts`, () => {
    const roles = rolesWith(jugement, design)
    const said = `a « Jugement : oui » ticket runs at ${jugement} at least while it is in progress, and at ${design} at least for a « Design : oui » ticket (the settings of the moment)`
    expect(splitNote(roles)).toContain(said)
    const run = newRun('retro', T0, 'Rétro')
    expect(splitRequest(run, currentPhase(run), [{ id: 'P1', label: 'Une piste', status: 'todo' }], [], roles)).toContain(said)
    const auto = autoNote('to-tickets', newRun('to-tickets', T0, 'Boutique'), null, roles).join('\n')
    expect(auto).toContain(`worded « Tickets de jugement, en ${jugement} le temps du ticket : <id> (<critère>), … »`)
    expect(auto).toContain(`declare the design tickets in a choice of their own, its "what" worded « Tickets de design, en ${design} au moins le temps du ticket : <id>, … », "origin": "recommendation"`)
    expect(auto).toContain('none when no ticket says « Design : oui »')
  })
}

// La déclaration en auto, rejouée telle que la consigne la dicte : coupée en choix de moins de 300 signes, elle est gardée
// entière à côté de celle des tickets de jugement.
test('la déclaration des tickets de design, en plusieurs choix au même libellé, est gardée entière, à côté de celle du jugement', () => {
  const ids = Array.from({ length: 24 }, (_, i) => `90000000000000${String(i).padStart(2, '0')}`)
  const wording = (part: string[]) => `Tickets de design, en high au moins le temps du ticket : ${part.join(', ')}`
  const judgment = `Tickets de jugement, en xhigh le temps du ticket : ${ids[0]} (jugement sur un existant)`
  const parts = [ids.slice(0, 12), ids.slice(12)]
  for (const part of parts) expect(wording(part).length).toBeLessThan(300)
  expect(wording(ids).length).toBeGreaterThan(300)
  const run = newRun('to-tickets', T0, 'Boutique')
  const board: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const decided = [judgment, ...parts.map(wording)].map(what => ({ what, origin: 'recommendation' }))
  const kept = applyReport(board, { decided }, T0 + 1000).board.runs[0]!.decided ?? []
  expect(kept.map(d => ({ what: d.what, origin: d.origin }))).toEqual(decided as any)
})

// ─── Dans la discussion ─

const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 140 }, view: {} },
} as const

test('le skill to-tickets lit l’effort réglé, et l’aide des boutons d’un groupe nomme le ticket de design', LONG, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  const run = { ...mission({ '01': { design: true } }), status: 'active' as const, owner: 'session-A', bornIn: 'session-A' } as Run
  writeBoard(w, b => ({ ...b, activeId: run.id, runs: [run] }))
  w.files['flow-board/modeles-par-role.json'] = JSON.stringify({ v: 1, roles: { 'ticket-design': { effort: 'medium', at: new Date(T0 - 60_000).toISOString() } } })
  await start($)
  const ui = await $.ui.mount({ plugin: 'flow-board', surface: 'terminal', ...PANE } as any)
  expect(await ui.find({ type: 'Text', text: /son mod monte l'effort le temps d'un ticket de jugement ou de design/ })).toBeDefined()
  await ui.unmount()
  // Hors du dossier `.claude/`, le mod n'a pas de fichier du réglage : le rôle y est à son défaut.
  const text = String((await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })).text)
  expect(text).toContain(`and at ${storageMode() === 'fichier' ? 'medium' : 'high'} at least for a « Design : oui » ticket`)
})
