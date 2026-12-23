// Les requêtes du fil principal suivent le réglage du rôle qui joue : le fichier changé change la requête suivante, sans
// recharger le mod ; illisible, la requête part au défaut du rôle. Le fichier est servi par un disque en mémoire, à la
// place où le mod installé le cherche.

import { expect, mock, test } from 'claude-code/testing'

import { DEFAULT_ROLES, NO_STEP, cooSetting, effortSent, fableStuckModel, fableStuckWords, fableWorkerRequest, isSameModelShown, leadEffort, leadEffortPill, leadRequest, leadSetting, managerWorkEffort, sentNote, workerRequest, workerTicketEffort, type LeadStep, type RoleSettings } from '../hooks/effort.ts'
import * as effort from '../hooks/effort.ts'
import { emptyBoard, newRun } from '../hooks/model.ts'
import { ROLES, ROLE_EFFORTS, ROLE_MODELS, withoutFable, type RoleEffort, type RoleId } from '../hooks/roles.ts'
import { rolesPaths } from '../hooks/roles-store.ts'
import { claudeHome } from '../hooks/socle-session.ts'
import type { Board, Run, Ticket } from '../types'
import { fileDisk } from './disque-memoire.ts'
import { playStep, stepUsage, stoppedStep } from './flux-turn-step.ts'
import { settle } from './horloge.ts'

const NOW = Date.parse('2026-12-22T12:00:00.000Z')
const AT = '2026-12-22T11:00:00.000Z'
const TOOL = 'mcp__flow-board__flow'
const OPUS = 'claude-opus-5-5'
const SONNET = 'claude-sonnet-5-5'
const FABLE = 'claude-fable-5-2'

// ─── Les fonctions pures ───────────────────────────────────────────────────

/** Les rôles au défaut, sauf ceux qu'un test règle. */
const rolesWith = (over: { [I in RoleId]?: object }): RoleSettings => ({ ...DEFAULT_ROLES, ...Object.fromEntries(Object.entries(over).map(([id, value]) => [id, { value, from: 'here' }])) }) as RoleSettings
const ticket = (id: string, over: Partial<Ticket> = {}): Ticket => ({ id, name: `T${id}`, status: 'todo', sensitive: false, files: ['plugins/flow-board/hooks/model.ts'], ...over })
const lot = (entry: string, tickets: Ticket[] = []): Run => ({ ...newRun(entry, NOW, 'Lot'), status: 'active', tickets, groups: [] }) as Run
const step = (over: Partial<LeadStep>): LeadStep => ({ model: OPUS, isRewritable: true, isPinned: false, isEffortHeld: false, ...over })

test('chaque règle prend l’effort et le modèle de son rôle, posés à sa façon', () => {
  const each = (id: RoleId) => rolesWith({ [id]: { model: 'sonnet', effort: 'low' } })
  const cases: [RoleId, Run | 'coo', object, { isAutoHere?: boolean }?][] = [
    ['coo', 'coo', { rule: 'coo', how: 'medium' }],
    ['cadrage-manuel', lot('grill-with-docs'), { rule: 'framing', how: 'floor' }],
    ['cadrage-auto', lot('grill-with-docs'), { rule: 'framingAuto', how: 'floor' }, { isAutoHere: true }],
    ['manager-autres', lot('retro'), { rule: 'retro', how: 'floor' }],
    ['manager-autres', lot('research'), { rule: 'other', how: 'floor' }],
    ['diagnostic', lot('diagnosing-bugs'), { rule: 'diagnosis', how: 'floor' }],
    ['worker-ordinaire', lot('implement', [ticket('1')]), { rule: 'group', how: 'exact' }],
    ['worker-conception', lot('implement', [ticket('1', { files: ['scripts/a.py', 'src/b.ts'] })]), { rule: 'group', how: 'exact' }],
  ]
  for (const [id, run, rule, here] of cases) {
    const of = (roles: RoleSettings) => (run === 'coo' ? cooSetting(roles) : leadSetting(run, here ?? {}, roles))
    expect({ id, ...of(each(id)) }).toEqual({ id, rule: { level: 'low', ...rule }, model: 'sonnet' })
    // Le même rôle au défaut : rien de l'autre réglage n'y reste.
    expect(of(DEFAULT_ROLES)?.model).toBe('opus')
  }
})

test('un effort imposé suit le niveau du rôle, plus haut ou plus bas que la session, xhigh et max laissés ; un minimum ne baisse jamais un effort plus haut', () => {
  const levels = ['low', 'medium', 'high', 'xhigh', 'max'] as const
  for (const effort of ROLE_EFFORTS) {
    const coo = cooSetting(rolesWith({ coo: { model: 'opus', effort } })).rule
    expect(levels.map(l => effortSent(coo, l))).toEqual([effort, effort, effort, 'xhigh', 'max'])
    const framing = leadEffort(lot('grill-with-docs'), {}, rolesWith({ 'cadrage-manuel': { model: 'opus', effort } }))!
    for (const l of levels) expect(levels.indexOf(effortSent(framing, l) as (typeof levels)[number])).toBe(Math.max(levels.indexOf(l), levels.indexOf(effort)))
  }
})

test('pendant un ticket en cours, le plus haut des planchers qui s’appliquent, chez un worker comme dans un lot', () => {
  const both = lot('implement', [ticket('j', { judgment: true, sensitive: true, status: 'doing' })])
  const floors = (sensible: RoleEffort, jugement: RoleEffort) => rolesWith({ 'ticket-sensible': { effort: sensible }, 'ticket-jugement': { effort: jugement } })
  const worker = (sensible: RoleEffort, jugement: RoleEffort) => workerTicketEffort(['j'], both, ['j'], floors(sensible, jugement))
  expect(worker('low', 'medium')).toEqual({ level: 'medium', rule: 'judgment', how: 'floor', ticket: 'j' })
  expect(worker('xhigh', 'medium')).toEqual({ level: 'xhigh', rule: 'sensitive', how: 'floor', ticket: 'j' })
  // À égalité, le ticket de jugement se dit.
  expect(worker('high', 'high')?.rule).toBe('judgment')
  // Le relais illisible : le plancher du ticket sensible seul.
  expect(workerTicketEffort(null, both, null, floors('low', 'xhigh'))).toEqual({ level: 'low', rule: 'sensitive', how: 'floor', isUnknown: true })
  // Un lot : son effort relevé par le plancher du ticket sensible, jamais baissé par lui.
  const inLot = (over: { [I in RoleId]?: object }) => managerWorkEffort(both, rolesWith(over))
  expect(inLot({ 'ticket-sensible': { effort: 'xhigh' }, 'ticket-jugement': { effort: 'medium' } })).toEqual({ level: 'xhigh', rule: 'group' })
  expect(inLot({ 'worker-ordinaire': { model: 'opus', effort: 'xhigh' }, 'ticket-jugement': { effort: 'low' }, 'ticket-sensible': { effort: 'low' } })).toEqual({ level: 'xhigh', rule: 'group' })
  expect(inLot({ 'ticket-jugement': { effort: 'high' } })).toEqual({ level: 'high', rule: 'judgment', ticket: 'j' })
})

test('le modèle du rôle ne se pose que sur une requête d’une autre famille, au modèle de la session, sans /model tapé', () => {
  const ids = { opus: OPUS, sonnet: SONNET, haiku: 'claude-haiku-5-5', fable: FABLE }
  for (const model of ROLE_MODELS) {
    const setting = cooSetting(rolesWith({ coo: { model, effort: 'medium' } }))
    for (const from of ROLE_MODELS) {
      const own = from === model ? undefined : model
      expect({ model, from, sent: leadRequest(setting, step({ model: ids[from] }))?.model }).toEqual({ model, from, sent: own })
      expect({ model, from, sent: leadRequest(setting, step({ model: from }))?.model }).toEqual({ model, from, sent: own })
      // Un `/model` tapé, ou une requête repliée : seul le retour depuis Fable joue.
      expect({ model, from, sent: leadRequest(setting, step({ model: ids[from], isRewritable: false }))?.model }).toEqual({ model, from, sent: from === 'fable' && model !== 'fable' ? model : undefined })
    }
    // Une famille qui ne se lit pas : la requête garde son modèle.
    for (const odd of ['us.anthropic.claude-opus-5-5', 'claude-3-5-sonnet-20241022', 'opusx', '', undefined, 42]) expect(leadRequest(setting, step({ model: odd }))?.model).toBeUndefined()
    expect(leadRequest(setting, NO_STEP)?.model).toBeUndefined()
  }
  expect(leadRequest(null, step({ model: FABLE }))).toBeNull()
  // Un worker de groupe garde le modèle de son lancement, hors Fable.
  expect(workerRequest(null, step({ model: SONNET }))).toBeNull()
  expect(workerRequest(null, step({ model: FABLE }))?.model).toBe('opus')
})

test('Fable indisponible : chaque rôle qui vaut Fable prend son défaut, modèle et effort ; `relance-fable`, le réglage de `relance-xhigh`', () => {
  const fable = { model: 'fable', effort: 'low' }
  const full = ROLES.filter(r => r.form === 'full' && r.default.model !== 'fable')
  const off = withoutFable(rolesWith(Object.fromEntries(full.map(r => [r.id, fable]))))
  for (const role of full) expect({ id: role.id, own: off[role.id] }).toEqual({ id: role.id, own: { value: role.default, from: 'fableOff' } })
  // Le défaut de `relance-xhigh`, quand il vaut lui-même Fable ; son réglage, sinon.
  expect(off['relance-fable']).toEqual({ value: { model: 'opus', effort: 'xhigh' }, from: 'fableOff' })
  expect(withoutFable(rolesWith({ 'relance-xhigh': { model: 'sonnet', effort: 'high' } }))['relance-fable']).toEqual({ value: { model: 'sonnet', effort: 'high' }, from: 'fableOff' })
  expect(withoutFable(rolesWith({ 'relance-bug': { choice: 'fable' } }))['relance-bug']).toEqual({ value: { choice: 'xhigh' }, from: 'fableOff' })
  // Un rôle hors de Fable garde son réglage et sa provenance ; le consultant garde sa propre règle.
  const kept = rolesWith({ coo: { model: 'sonnet', effort: 'low' } })
  expect(withoutFable(kept).coo).toEqual(kept.coo)
  expect(withoutFable(kept).consultant).toEqual(kept.consultant)
  expect(withoutFable(off)).toEqual(off)
})

// Le tableau des cas d'une requête partie sur Fable.
test('sans marque ni rôle réglé sur Fable : le COO et un manager reviennent sur le modèle de leur rôle, même après un /model tapé', () => {
  const roles = rolesWith({ coo: { model: 'sonnet', effort: 'low' }, 'manager-autres': { model: 'haiku', effort: 'low' } })
  for (const model of [FABLE, 'fable'])
    for (const isRewritable of [true, false]) {
      expect(leadRequest(cooSetting(roles), step({ model, isRewritable }))?.model).toBe('sonnet')
      expect(leadRequest(leadSetting(lot('research'), {}, roles), step({ model, isRewritable }))?.model).toBe('haiku')
      // Un réglage illisible vaut le défaut du rôle.
      expect(leadRequest(cooSetting(DEFAULT_ROLES), step({ model, isRewritable }))?.model).toBe('opus')
    }
})

test('un worker sans marque revient sur le modèle par défaut du rôle « Worker de groupe », pas sur son réglage', () => {
  for (const model of [FABLE, 'fable']) expect(workerRequest(null, step({ model }))).toEqual({ level: 'medium', rule: 'fableBack', how: 'session', model: 'opus' })
  expect(workerRequest(null, step({ model: SONNET }))).toBeNull()
})

test('un rôle réglé sur Fable garde une requête partie sur Fable, et y envoie les autres', () => {
  const setting = cooSetting(rolesWith({ coo: { model: 'fable', effort: 'high' } }))
  expect(leadRequest(setting, step({}))?.model).toBe('fable')
  expect(leadRequest(setting, step({ model: FABLE }))?.model).toBeUndefined()
  expect(leadRequest(setting, step({ model: FABLE, isRewritable: false }))?.model).toBeUndefined()
})

test('un worker marqué : Fable à l’effort de `relance-fable` ; Fable indisponible, l’effort de `relance-xhigh`, sur le modèle de son lancement', () => {
  const roles = rolesWith({ 'relance-fable': { model: 'fable', effort: 'medium' }, 'relance-xhigh': { model: 'sonnet', effort: 'high' } })
  const [on, off] = [false, true]
  expect(fableWorkerRequest(roles, step({}), on)).toMatchObject({ level: 'medium', how: 'exact', rule: 'fable', model: 'fable' })
  // Le modèle de la session, figé à son lancement : un réglage changé depuis ne le change pas.
  expect(fableWorkerRequest(roles, step({}), off)).toEqual({ level: 'high', how: 'exact', rule: 'fableOff', isFableLacking: true })
  expect(fableWorkerRequest(roles, step({ model: FABLE }), off)?.model).toBe('sonnet')
  expect(fableWorkerRequest(DEFAULT_ROLES, step({}), off)).toMatchObject({ level: 'xhigh', rule: 'fableOff' })
  // Réglé hors de Fable, le rôle ne retire pas Fable à la marque du bouton ; indisponible, c'est `relance-xhigh` qui joue.
  const moved = rolesWith({ 'relance-fable': { model: 'haiku', effort: 'low' } })
  expect(fableWorkerRequest(moved, step({}), on)?.model).toBe('fable')
  expect(fableWorkerRequest(moved, step({ model: FABLE }), off)).toMatchObject({ level: 'xhigh', model: 'opus' })
  // Un /model tapé vers un autre modèle garde la main ; vers Fable, la marque joue, puis son repli.
  const typed = { isRewritable: false, isPinned: true }
  expect(fableWorkerRequest(roles, step(typed), on)).toBeNull()
  expect(fableWorkerRequest(roles, step(typed), off)).toBeNull()
  expect(fableWorkerRequest(roles, step({ ...typed, model: FABLE }), on)).toEqual({ level: 'medium', how: 'exact', rule: 'fable' })
  expect(fableWorkerRequest(roles, step({ ...typed, model: FABLE }), off)?.model).toBe('sonnet')
})

test('un worker marqué : les minimums de ses tickets jouent sur le repli, le plus haut l’emportant, et jamais sur Fable', () => {
  const roles = rolesWith({ 'relance-xhigh': { model: 'sonnet', effort: 'high' } })
  const off = true
  const mission = lot('implement', [ticket('03', { judgment: true }), ticket('04', { sensitive: true }), ticket('05', { sensitive: false })])
  const tickets = (...doing: string[]) => workerTicketEffort(doing, mission, doing, roles)
  const judged = fableWorkerRequest(roles, step({}), off, tickets('03'))!
  expect(judged).toMatchObject({ level: 'xhigh', rule: 'judgment', ticket: '03', how: 'exact', isFableLacking: true })
  expect(judged.model).toBeUndefined()
  // Une requête elle-même partie sur Fable en revient quand même, et la note dit encore que Fable manque.
  expect(fableWorkerRequest(roles, step({ model: FABLE }), off, tickets('03'))).toMatchObject({ level: 'xhigh', rule: 'judgment', model: 'sonnet' })
  expect(sentNote(judged, { model: OPUS, effort: 'high' }, { model: OPUS, effort: 'xhigh' }).note).toContain('(ticket de jugement 03 en cours, défaut du rôle, Fable indisponible)')
  // Le minimum n'est pas plus haut, ou aucun ne joue : le repli dit sa raison ; un budget numérique est remplacé.
  for (const doing of ['04', '05']) expect(fableWorkerRequest(roles, step({}), off, tickets(doing))).toEqual({ level: 'high', rule: 'fableOff', how: 'exact', isFableLacking: true })
  const low = rolesWith({ 'relance-xhigh': { model: 'opus', effort: 'low' } })
  const sensitive = fableWorkerRequest(low, step({}), off, tickets('04'))!
  expect(sensitive).toMatchObject({ level: 'high', rule: 'sensitive', ticket: '04' })
  expect(effortSent(sensitive, 32000)).toBe('high')
  // Tant que Fable répond, l'effort de son rôle reste exact.
  expect(fableWorkerRequest(rolesWith({ 'relance-fable': { model: 'fable', effort: 'low' } }), step({}), false, tickets('03'))).toEqual({ level: 'low', rule: 'fable', how: 'exact', model: 'fable' })
})

test('la note à Claude dit que le rôle a pris son défaut faute de Fable', () => {
  const lead = (session: string) => leadRequest(cooSetting(withoutFable(rolesWith({ coo: { model: 'fable', effort: 'high' } }))), step({ model: session }))
  const fromSonnet = sentNote(lead(SONNET), { model: SONNET, effort: 'medium' }, { model: 'opus', effort: 'medium' })
  expect(fromSonnet.note).toContain('partent sur Opus en medium (règle du COO, défaut du rôle, Fable indisponible)')
  // La session déjà au défaut du rôle : la note du retour au réglage le dit.
  expect(sentNote(lead(OPUS), { model: OPUS, effort: 'medium' }, { model: OPUS, effort: 'medium' })).toEqual({ note: null, reset: 'flow-board : Fable indisponible, tes requêtes repartent sur le réglage de la session (Opus 5.5, medium).' })
  const worker = fableWorkerRequest(DEFAULT_ROLES, step({}), true)
  expect(sentNote(worker, { model: OPUS, effort: 'high' }, { model: OPUS, effort: 'xhigh' }).note).toContain('en xhigh (repli, Fable indisponible)')
})

test('le bandeau dit le modèle quand il change, avec l’effort qui part ; sinon l’effort seul, quand il change', () => {
  const pill = (run: Run, current: string, model: unknown, here = {}) => leadEffortPill(leadRequest(leadSetting(run, here, DEFAULT_ROLES), step({ model }))!, current)
  const framing = lot('grill-with-docs')
  expect(pill(framing, 'medium', SONNET)).toBe('modèle : Opus high, cadrage')
  expect(pill(framing, 'medium', SONNET, { isAutoHere: true })).toBe('modèle : Opus xhigh, cadrage en auto')
  // Un effort de session plus haut que le minimum est celui qui part.
  expect(pill(framing, 'max', SONNET)).toBe('modèle : Opus max, cadrage')
  expect(pill(framing, 'medium', OPUS)).toBe('effort : high, cadrage')
  expect(pill(framing, 'high', OPUS)).toBeNull()
})

test('le modèle change sur un budget numérique ou un effort inconnu : le bandeau tait l’effort, qui part tel quel', () => {
  const change = (run: Run) => leadRequest(leadSetting(run, {}, DEFAULT_ROLES), step({ model: SONNET }))!
  const framing = change(lot('grill-with-docs'))
  expect(effortSent(framing, '32000')).toBe('32000')
  expect(leadEffortPill(framing, '32000')).toBe('modèle : Opus, cadrage')
  expect(leadEffortPill(framing, undefined)).toBe('modèle : Opus, cadrage')
  expect(leadEffortPill(leadRequest(cooSetting(rolesWith({ coo: { model: 'haiku', effort: 'low' } })), step({}))!, '32000')).toBe('modèle : Haiku, règle du COO')
  // Un lot impose son niveau, et un ticket de jugement remplace un budget numérique.
  expect(leadEffortPill(change(lot('implement', [ticket('1')])), '32000')).toBe('modèle : Opus medium, règle des workers')
  expect(leadEffortPill(change(lot('implement', [ticket('1', { judgment: true, status: 'doing' })])), '32000')).toBe('modèle : Opus xhigh, ticket de jugement 1 en cours')
})

test('un worker Fable dont la session est déjà sur Fable au même effort ne reçoit aucune note', () => {
  const session = { model: FABLE, effort: 'high' }
  const rule = fableWorkerRequest(DEFAULT_ROLES, step({}), false)
  expect(sentNote(rule, session, { model: 'fable', effort: 'high' }).note).toBeNull()
  expect(sentNote(rule, { model: OPUS, effort: 'high' }, { model: 'fable', effort: 'high' }).note).toMatch(/partent sur Fable en high/)
})

test('sous un budget numérique, la note dit le modèle qui part sans son effort, et ne dit jamais un retour au réglage à tort', () => {
  const framing = leadRequest(leadSetting(lot('grill-with-docs'), {}, DEFAULT_ROLES), step({ model: SONNET }))
  const session = { model: SONNET, effort: '32000' }
  expect(sentNote(framing, session, { model: 'opus', effort: '32000' }).note).toBe("flow-board : tes requêtes partent sur Opus (cadrage) ; l'en-tête « You are powered by » et CLAUDE_EFFORT donnent le réglage de la session (Sonnet 5.5).")
  expect(sentNote(framing, session, { model: SONNET, effort: '32000' }).note).toBeNull()
})

test('le rappel d’une session restée sur Fable nomme le modèle du rôle qui joue, et se tait quand ce rôle est réglé sur Fable', () => {
  const run = { ...lot('to-tickets', [ticket('1'), ticket('2')]), groups: [{ id: 'A', name: 'A', tickets: ['1'] }, { id: 'B', name: 'B', tickets: ['2'] }] } as Run
  Object.assign(run.phases[run.cursor]!, { status: 'done', finishedAt: NOW })
  expect(fableStuckModel(run, FABLE)).toBe('opus')
  expect(fableStuckModel(run, FABLE, {}, rolesWith({ 'suivi-groupes': { model: 'sonnet', effort: 'medium' } }))).toBe('sonnet')
  expect(fableStuckModel(run, FABLE, {}, rolesWith({ 'suivi-groupes': { model: 'fable', effort: 'medium' } }))).toBeNull()
  // En cadrage aussi, d'après le rôle du manuel ou de l'auto.
  const framing = lot('grill-with-docs')
  const roles = rolesWith({ 'cadrage-manuel': { model: 'fable', effort: 'high' }, 'cadrage-auto': { model: 'sonnet', effort: 'high' } })
  expect(fableStuckModel(framing, FABLE)).toBe('opus')
  expect(fableStuckModel(framing, FABLE, {}, roles)).toBeNull()
  expect(fableStuckModel(framing, FABLE, { isAutoHere: true }, roles)).toBe('sonnet')
  expect(fableStuckWords('sonnet')).toBe('tape /model sonnet')
})

test('un nom court et l’id complet qui répond comptent comme le même modèle montré ; deux versions d’une famille, non', () => {
  expect(isSameModelShown('opus', OPUS)).toBe(true)
  expect(isSameModelShown(OPUS, 'opus')).toBe(true)
  expect(isSameModelShown(`${OPUS}[1m]`, OPUS)).toBe(true)
  expect(isSameModelShown(OPUS, 'claude-opus-4-8')).toBe(false)
  expect(isSameModelShown('opus', SONNET)).toBe(false)
  expect(isSameModelShown('inconnu', 'autre')).toBe(false)
})

// ─── Le mod : le fichier du réglage, relu à chaque requête ─────────────────────

const PANE = { component: 'Pane', requestId: 'flow-board', props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 200 }, view: {} } } as const
const BAND = { component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 12, bodyColumns: 160, scroll: { offset: 0, bodyRows: 12 }, view: {} } } as const

/** Le moteur sous le plugin, sur un disque en mémoire ; `sent` : chaque requête telle qu'elle part, « modèle/effort ». */
const world = async ($: any, on: any, sessionModel: string) => {
  const clock = mock.clock(on, { now: NOW })
  const mem: Record<string, unknown> = {}
  const disk = fileDisk(() => NOW)
  const session = { model: sessionModel }
  const sent: string[] = []
  const toasts: string[] = []
  on('session.model', () => ({ value: session.model }))
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  const prompts: string[] = []
  const submit = { drop: false }
  on('prompt.submit', (_$: unknown, e: { text: string }) => {
    if (submit.drop) return { text: e.text, drop: 'refusé' } as any
    prompts.push(e.text)
    return { text: e.text }
  })
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('ui.toast', (_$: unknown, e: { text: string }) => (toasts.push(e.text), { value: undefined }))
  on('session.id', () => ({ value: 'session-A' }))
  on('session.root', () => ({ value: '/proj' }))
  on('session.repo', () => ({ value: { root: '/proj', remote: null, internal: false, name: null } }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => ((mem[e.key] = JSON.parse(JSON.stringify(e.value))), { value: undefined }))
  const answer = async (value: unknown) => ({ value: await value }) as any
  on('fs.exists', (_$: unknown, e: { path: string }) => answer(disk.fs.exists(e.path)))
  on('fs.read', (_$: unknown, e: { path: string }) => answer(disk.fs.read(e.path)))
  on('fs.stat', (_$: unknown, e: { path: string }) => answer(disk.fs.stat(e.path)))
  on('fs.list', (_$: unknown, e: { path: string }) => answer(disk.fs.list(e.path.replace(/\/+$/, ''))))
  on('fs.write', (_$: unknown, e: { path: string; text: string; ifVersion?: number }) => answer(disk.fs.write(e.path, e.text, e.ifVersion === undefined ? undefined : { ifVersion: e.ifVersion })))
  on('fs.remove', (_$: unknown, e: { path: string }) => answer(disk.fs.remove(e.path)))
  on('fs.rename', (_$: unknown, e: { from: string; to: string }) => answer(disk.fs.rename(e.from, e.to)))
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 'session-A' }))
  on('command.list', () => ({ value: [] }))
  on('classic.PostModelSwitch', () => ({}))
  on('classic.StopFailure', () => ({}))
  on('turn.start', (_$: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))
  on('turn.step', async function* (_$: unknown, e: any) {
    sent.push(`${e.model}/${e.effort}`)
    return yield* stoppedStep(stepUsage(e.model))(_$, e)
  })
  const { here } = rolesPaths(claudeHome({ plugin: { root: decodeURIComponent(new URL((import.meta as unknown as { url: string }).url).pathname) } })!)
  await $.session.start({ cwd: '/proj', surface: null, isInteractive: true })
  /** Écrit le réglage de ce poste, comme un clic d'un COO. */
  const set = (roles: Record<string, object>) => disk.put(here, JSON.stringify({ v: 1, roles: Object.fromEntries(Object.entries(roles).map(([id, value]) => [id, { at: AT, ...value }])) }))
  /** La requête suivante du fil principal, telle qu'elle part. */
  const next = async (effort = 'medium') => (await playStep($, { model: session.model, effort }), sent.at(-1))
  const press = async (...keys: string[]) => {
    const ui = await $.ui.mount({ plugin: 'flow-board', surface: 'terminal', ...PANE })
    for (const key of keys) await ui.press({ key })
    await ui.unmount()
  }
  const band = async () => {
    const ui = await $.ui.mount({ plugin: 'flow-board', surface: 'terminal', ...BAND })
    const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => String(t.text ?? '').replace(/\s/g, ' '))
    await ui.unmount()
    return texts as string[]
  }
  return { clock, disk, here, session, sent, toasts, prompts, submit, set, next, press, band, skill: (skill: string) => $.skill.prompt({ skill, text: 'x' }), flow: (input: object) => $.tool.call({ tool: TOOL, ...input }) }
}
type World = Awaited<ReturnType<typeof world>>
const LONG = { timeoutMs: 40_000 }

/** Le même parcours pour chaque rôle : au défaut, réglé sur Sonnet low, le fichier abîmé, puis le réglage revenu. */
const followsFile = async (w: World, id: string, atDefault: string, set: object = { model: 'sonnet', effort: 'low' }, whenSet = 'sonnet/low', effort = 'low') => {
  w.disk.drop(w.here)
  expect({ id, sent: await w.next(effort) }).toEqual({ id, sent: atDefault })
  w.set({ [id]: set })
  expect({ id, sent: await w.next(effort) }).toEqual({ id, sent: whenSet })
  w.disk.put(w.here, '{"v":1,"roles":{"')
  expect({ id, sent: await w.next(effort) }).toEqual({ id, sent: atDefault })
  w.set({ [id]: { ...set, effort: 'max' } })
  expect({ id, sent: await w.next(effort) }).toEqual({ id, sent: atDefault })
  w.set({ [id]: set })
  expect({ id, sent: await w.next(effort) }).toEqual({ id, sent: whenSet })
}

test('le COO : le rôle changé dans le fichier change la requête suivante et le bandeau ; illisible, le défaut', LONG, async ($, on) => {
  const w = await world($, on, OPUS)
  const loading = w.skill('flow-board:coo')
  await settle(w.clock, 4)
  await loading
  await settle(w.clock, 6)
  await followsFile(w, 'coo', `${OPUS}/medium`)
  expect(await w.band()).toContain('modèle : Sonnet low, règle du COO')
})

test('le cadrage en manuel, puis en auto : chacun suit son rôle', LONG, async ($, on) => {
  const w = await world($, on, OPUS)
  await w.skill('mattpocock-skills:grill-with-docs')
  await w.flow({ title: 'Cadrage' })
  await followsFile(w, 'cadrage-manuel', `${OPUS}/high`)
  expect(await w.band()).toContain('modèle : Sonnet low, cadrage')
  await w.press('auto-on', 'auto-confirm')
  await settle(w.clock, 2)
  await followsFile(w, 'cadrage-auto', `${OPUS}/xhigh`)
  expect(await w.band()).toContain('modèle : Sonnet low, cadrage en auto')
})

test('le suivi des groupes, puis le compte rendu : `suivi-groupes`, puis `manager-autres`', LONG, async ($, on) => {
  const w = await world($, on, OPUS)
  await w.skill('mattpocock-skills:to-tickets')
  await w.flow({ title: 'Lot', tickets: [ticket('1'), ticket('2', { files: ['src/b.ts'] })], groups: [{ id: 'A', name: 'Un', tickets: ['1'] }, { id: 'B', name: 'Deux', tickets: ['2'] }], complete: true })
  await followsFile(w, 'suivi-groupes', `${OPUS}/medium`)
  await w.skill('flow-board:compte-rendu')
  await followsFile(w, 'manager-autres', `${OPUS}/high`)
})

test('un lot fait par un manager : `worker-ordinaire` ou `worker-conception`, puis les planchers de ses tickets, à l’effort seul', LONG, async ($, on) => {
  const w = await world($, on, OPUS)
  await w.skill('mattpocock-skills:implement')
  await w.flow({ title: 'Lot', tickets: [ticket('1', { sensitive: true }), ticket('2', { judgment: true })] })
  await followsFile(w, 'worker-ordinaire', `${OPUS}/medium`)
  await w.flow({ set: [{ id: '1', status: 'doing' }] })
  await followsFile(w, 'ticket-sensible', `${OPUS}/high`, { effort: 'xhigh' }, `${OPUS}/xhigh`)
  await w.flow({ set: [{ id: '1', status: 'done' }, { id: '2', status: 'doing' }] })
  await followsFile(w, 'ticket-jugement', `${OPUS}/xhigh`, { effort: 'high' }, `${OPUS}/high`)
  await w.flow({ set: [{ id: '2', status: 'todo' }], tickets: [ticket('2', { files: ['src/b.ts', 'plugins/x/a.ts'] })] })
  await followsFile(w, 'worker-conception', `${OPUS}/high`)
})

test('un diagnostic de bug : `diagnostic`', LONG, async ($, on) => {
  const w = await world($, on, OPUS)
  await w.skill('mattpocock-skills:diagnosing-bugs')
  await followsFile(w, 'diagnostic', `${OPUS}/high`)
})

test('un worker de groupe : les planchers de son ticket suivent leur rôle, son modèle ne change jamais', LONG, async ($, on) => {
  const w = await world($, on, SONNET)
  await w.flow({ delegate: 'run-w', group: 'A', main: '[abc123]' })
  // Tous les rôles à modèle réglés sur Haiku : aucun ne vaut pour un worker.
  w.set({ coo: { model: 'haiku', effort: 'low' }, 'worker-ordinaire': { model: 'haiku', effort: 'low' }, 'manager-autres': { model: 'haiku', effort: 'low' } })
  expect(await w.next()).toBe(`${SONNET}/medium`)
  // Sa mission ne se lit pas : son ticket compte comme sensible.
  await w.flow({ set: [{ id: 't1', status: 'doing' }] })
  await followsFile(w, 'ticket-sensible', `${SONNET}/high`, { effort: 'xhigh' }, `${SONNET}/xhigh`)
})

test('les quatre noms courts partent ; un rôle réglé sur Fable ne vaut plus Fable après une limite, même sur une session elle-même sur Fable', LONG, async ($, on) => {
  const w = await world($, on, OPUS)
  await w.skill('mattpocock-skills:grill-with-docs')
  for (const model of ['sonnet', 'haiku', 'fable']) {
    w.set({ 'cadrage-manuel': { model, effort: 'medium' } })
    expect(await w.next()).toBe(`${model}/medium`)
  }
  w.session.model = FABLE
  await ($ as any).classic.PostModelSwitch({ session_id: 'session-A', transcript_path: '/t', cwd: '', hook_event_name: 'PostModelSwitch', from_model: OPUS, to_model: FABLE, requested_model: null, source: 'auto', context_tokens: 0 })
  // La session est déjà de la famille du rôle : la requête garde l'id complet.
  expect(await w.next()).toBe(`${FABLE}/medium`)
  await ($ as any).classic.StopFailure({ session_id: 'session-A', transcript_path: '/t', cwd: '', hook_event_name: 'StopFailure', error: 'rate_limit' })
  await w.clock.advance(1_000)
  // Le défaut du rôle, modèle et effort, jusqu'à la fin de la discussion ; dit une fois.
  expect(w.toasts.filter(t => t.startsWith('Fable indisponible'))).toEqual(['Fable indisponible : retour au défaut du rôle jusqu’à la fin de la discussion'])
  expect(await w.next()).toBe('opus/high')
  expect((await w.band()).some(t => t.includes('Fable'))).toBe(false)
  w.session.model = OPUS
  expect(await w.next()).toBe(`${OPUS}/high`)
  // Un /model fable tapé après le repli ne rend pas Fable, et rien n'est écrit au réglage.
  w.session.model = FABLE
  await ($ as any).classic.PostModelSwitch({ session_id: 'session-A', transcript_path: '/t', cwd: '', hook_event_name: 'PostModelSwitch', from_model: OPUS, to_model: FABLE, requested_model: 'fable', source: 'command', context_tokens: 0 })
  expect(await w.next()).toBe('opus/high')
  expect(await w.disk.fs.read(w.here)).toBe(JSON.stringify({ v: 1, roles: { 'cadrage-manuel': { at: AT, model: 'fable', effort: 'medium' } } }))
})

test('un worker sans marque : une session sur Fable revient sur Opus, quel que soit le réglage de son rôle', LONG, async ($, on) => {
  const w = await world($, on, FABLE)
  await w.flow({ delegate: 'run-w', group: 'A', main: '[abc123]' })
  w.set({ 'worker-ordinaire': { model: 'fable', effort: 'low' } })
  expect(await w.next()).toBe('opus/medium')
  w.set({ 'worker-ordinaire': { model: 'sonnet', effort: 'low' } })
  expect(await w.next('high')).toBe('opus/high')
})

test('un worker marqué suit l’effort de `relance-fable`, puis, Fable indisponible, celui de `relance-xhigh`', LONG, async ($, on) => {
  const w = await world($, on, OPUS)
  await w.flow({ delegate: 'run-w', group: 'A', main: '[abc123]', model: 'fable' })
  await followsFile(w, 'relance-fable', 'fable/high', { model: 'fable', effort: 'medium' }, 'fable/medium')
  w.set({ 'relance-xhigh': { model: 'sonnet', effort: 'high' } })
  // Un /model fable tapé : la requête garde l'id de la session, et sa limite éteint Fable aussi.
  w.session.model = FABLE
  await ($ as any).classic.PostModelSwitch({ session_id: 'session-A', transcript_path: '/t', cwd: '', hook_event_name: 'PostModelSwitch', from_model: OPUS, to_model: FABLE, requested_model: 'fable', source: 'command', context_tokens: 0 })
  expect(await w.next()).toBe(`${FABLE}/high`)
  await ($ as any).classic.StopFailure({ session_id: 'session-A', transcript_path: '/t', cwd: '', hook_event_name: 'StopFailure', error: 'billing_error' })
  await w.clock.advance(1_000)
  expect(await w.next()).toBe('sonnet/high')
  expect(await w.band()).toContain('modèle : Sonnet high, repli, Fable indisponible')
  // Un ticket en cours dont la sensibilité ne se lit pas (la mission est absente d'ici) : son minimum, plus haut, joue.
  w.set({ 'relance-xhigh': { model: 'sonnet', effort: 'low' } })
  expect(await w.next()).toBe('sonnet/low')
  await w.flow({ set: [{ id: '03', status: 'doing' }] })
  expect(await w.next()).toBe('sonnet/high')
  expect((await w.band()).some(t => t.startsWith('modèle : Sonnet high, ticket 03 en cours'))).toBe(true)
})

test('Fable reste indisponible jusqu’à la fin de la discussion : /clear en commence une autre', LONG, async ($, on) => {
  const w = await world($, on, OPUS)
  await w.skill('mattpocock-skills:grill-with-docs')
  w.set({ 'cadrage-manuel': { model: 'fable', effort: 'medium' } })
  expect(await w.next()).toBe('fable/medium')
  await ($ as any).classic.StopFailure({ session_id: 'session-A', transcript_path: '/t', cwd: '', hook_event_name: 'StopFailure', error: 'rate_limit' })
  await w.clock.advance(1_000)
  expect(await w.next()).toBe(`${OPUS}/high`)
  await $.session.end({ reason: 'clear' } as any)
  await w.skill('mattpocock-skills:grill-with-docs')
  expect(await w.next()).toBe('fable/medium')
})

// ─── Le message de reprise d'une discussion que la limite de Fable arrête ─

const RESUME = 'Fable indisponible : reprends là où tu t’es arrêté'
const OFF = 'Fable indisponible : retour au défaut du rôle jusqu’à la fin de la discussion'
const REFUSED = 'Fable indisponible : le message de reprise n’est pas entré, le worker reste arrêté ; dis-lui de reprendre'
/** La limite atteinte à la fin d'un tour, puis le temps que part le message de reprise. */
const limit = async ($: any, w: World, error = 'rate_limit', agentId?: string) => {
  await $.classic.StopFailure({ session_id: 'session-A', transcript_path: '/t', cwd: '', hook_event_name: 'StopFailure', error, ...(agentId ? { agent_id: agentId } : {}) })
  await w.clock.advance(1_000)
}
const resumes = (w: World): number => w.prompts.filter(p => p.includes(RESUME)).length

for (const error of ['rate_limit', 'billing_error']) {
  test(`un diagnostic réglé sur Fable et arrêté par sa limite (${error}) reprend une seule fois, sur le défaut de son rôle`, LONG, async ($, on) => {
    const w = await world($, on, SONNET)
    await w.skill('mattpocock-skills:diagnosing-bugs')
    w.set({ diagnostic: { model: 'fable', effort: 'medium' } })
    expect(await w.next()).toBe('fable/medium')
    await limit($, w, error)
    expect(resumes(w)).toBe(1)
    expect(await w.next()).toBe('opus/high')
    // Un nouvel échec, hors de Fable : rien de plus.
    await limit($, w, error)
    expect(resumes(w)).toBe(1)
    expect(w.toasts.filter(t => t.startsWith('Fable indisponible'))).toEqual([OFF])
  })
}

test('un diagnostic en détour d’une autre phase reprend aussi ; un échec après une requête hors de Fable n’envoie rien', LONG, async ($, on) => {
  const w = await world($, on, SONNET)
  await w.skill('mattpocock-skills:implement')
  await w.flow({ title: 'Lot', tickets: [ticket('1')] })
  await w.skill('mattpocock-skills:diagnosing-bugs')
  expect(await w.next()).toBe('opus/high')
  await limit($, w)
  expect(resumes(w)).toBe(0)
  w.set({ diagnostic: { model: 'fable', effort: 'medium' } })
  expect(await w.next()).toBe('fable/medium')
  await limit($, w)
  expect(resumes(w)).toBe(1)
})

test('la limite d’un spécialiste n’arrête pas un diagnostic : aucun message de reprise', LONG, async ($, on) => {
  const w = await world($, on, SONNET)
  await w.skill('mattpocock-skills:diagnosing-bugs')
  w.set({ diagnostic: { model: 'fable', effort: 'medium' } })
  expect(await w.next()).toBe('fable/medium')
  await limit($, w, 'rate_limit', 'agent-1')
  expect(w.toasts).toContain(OFF)
  expect(resumes(w)).toBe(0)
})

test('un diagnostic arrêté dont le message de reprise n’entre pas le dit, comme un worker Fable', LONG, async ($, on) => {
  const w = await world($, on, SONNET)
  await w.skill('mattpocock-skills:diagnosing-bugs')
  w.set({ diagnostic: { model: 'fable', effort: 'medium' } })
  await w.next()
  w.submit.drop = true
  await limit($, w)
  expect(w.toasts.filter(t => t.startsWith('Fable indisponible'))).toEqual([OFF, REFUSED])
})

test('un diagnostic d’où l’auto agit se met en pause « quota atteint » et ne reçoit pas le message de reprise', LONG, async ($, on) => {
  const w = await world($, on, SONNET)
  await w.skill('mattpocock-skills:diagnosing-bugs')
  await w.flow({ title: 'Bug' })
  await w.press('auto-on', 'auto-confirm')
  await settle(w.clock, 2)
  w.set({ diagnostic: { model: 'fable', effort: 'medium' } })
  expect(await w.next()).toBe('fable/medium')
  await limit($, w)
  expect(w.toasts).toContain(OFF)
  expect(resumes(w)).toBe(0)
  const ui = await $.ui.mount({ plugin: 'flow-board', surface: 'terminal', ...PANE })
  expect(await ui.find({ type: 'Text', text: /quota atteint/ })).toBeDefined()
  await ui.unmount()
})

test('le COO réglé sur Fable, arrêté par sa limite, attend la personne', LONG, async ($, on) => {
  const w = await world($, on, SONNET)
  w.set({ coo: { model: 'fable', effort: 'medium' } })
  const loading = w.skill('flow-board:coo')
  await settle(w.clock, 4)
  await loading
  await settle(w.clock, 6)
  expect(await w.next()).toBe('fable/medium')
  await limit($, w)
  expect(w.toasts).toContain(OFF)
  expect(resumes(w)).toBe(0)
})

for (const [skill, role] of [['grill-with-docs', 'cadrage-manuel'], ['research', 'manager-autres'], ['implement', 'worker-ordinaire']] as const) {
  test(`un manager en /${skill}, son rôle réglé sur Fable, attend la personne`, LONG, async ($, on) => {
    const w = await world($, on, SONNET)
    await w.skill(`mattpocock-skills:${skill}`)
    if (skill === 'implement') await w.flow({ title: 'Lot', tickets: [ticket('1')] })
    w.set({ [role]: { model: 'fable', effort: 'medium' } })
    expect(await w.next()).toBe('fable/medium')
    await limit($, w)
    expect(w.toasts).toContain(OFF)
    expect(resumes(w)).toBe(0)
  })
}

/** Lue par le module : le fichier se charge aussi contre un `hooks/` qui ne l'a pas, pour prouver les autres tests rouges. */
const isResumedAfterFable = (board: Board | null, isAutoHere: boolean): boolean => effort.isResumedAfterFable(board, NOW, isAutoHere, true)

test('qui reprend après la limite de Fable : la marque chez un worker, le diagnostic sans délégation', () => {
  const run = { ...newRun('diagnosing-bugs', NOW, 'Bug'), status: 'active' } as Run
  const board = { ...emptyBoard('/proj', 'p'), runs: [run], activeId: run.id } as Board
  const delegated = (model?: string) => ({ ...board, delegate: { run: run.id, at: NOW, ...(model ? { model } : {}) } }) as Board
  expect(isResumedAfterFable(board, false)).toBe(true)
  expect(isResumedAfterFable(board, true)).toBe(false)
  expect(isResumedAfterFable(delegated('fable'), false)).toBe(true)
  // Un worker sans marque, même quand la mission de sa discussion est un diagnostic.
  expect(isResumedAfterFable(delegated(), false)).toBe(false)
  expect(isResumedAfterFable({ ...board, activeId: null }, false)).toBe(false)
  expect(isResumedAfterFable(null, false)).toBe(false)
})
