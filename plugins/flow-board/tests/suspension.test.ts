// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { keptState } from './etat-garde.ts'
import { playStep, stepUsage, stoppedStep } from './flux-turn-step.ts'
import { TOOL, openCoo, start, world, writeBoard } from './monde-coordination.ts'

import { DEFAULT_ROLES, cooSetting, effortSent, fableWorkerRequest, leadEffortPill, leadRequest, workerRequest, type LeadEffort, type LeadStep } from '../hooks/effort.ts'
import { applyReport, emptyBoard, newRun } from '../hooks/model.ts'
import * as suspension from '../hooks/suspension.ts'
import { asSuspension, isEffortTyped, isModelTyped, isTypedByPerson, noteCommand, suspensionText } from '../hooks/suspension.ts'
import type { Board, Run, Suspension } from '../types'

// Ce que la personne tape (un modèle, un effort) l'emporte sur le réglage du rôle, dans cette discussion. Une suspension
// ne peut qu'arrêter une réécriture : hors de sa forme exacte elle ne suspend rien, et le retour depuis Fable joue toujours.

const T0 = 1_800_000_000_000
const SONNET = 'claude-sonnet-5-5'
const FABLE = 'claude-fable-5-2'
const kept = (model: boolean, effort: boolean): Suspension => ({ v: 1, model, effort })

/** Tout ce qui n'est pas la forme exacte. */
const ODD: unknown[] = [undefined, null, true, 1, 'model', [], [1, true, true], {}, { model: true, effort: true }, { v: 1, model: true }, { v: 1, effort: true }, { v: 2, model: true, effort: true }, { v: '1', model: true, effort: true }, { v: 1, model: 'true', effort: true }, { v: 1, model: true, effort: 1 }, { v: 1, model: true, effort: null }, { v: 1, model: true, effort: true, to: 'fable' }]

// ─── Les fonctions pures ────────────────────────────────────────────────────

test('une suspension relue n’est acceptée que dans sa forme exacte', () => {
  for (const value of ODD) expect({ value, read: asSuspension(value) }).toEqual({ value, read: null })
  for (const model of [true, false]) for (const effort of [true, false]) expect(asSuspension(kept(model, effort))).toEqual(kept(model, effort))
})

/** Les origines que donne le moteur, et celles qu'il ne donne pas. */
const ORIGINS: [unknown, boolean][] = [
  [{ kind: 'composer' }, true],
  [{ kind: 'bridge' }, true],
  [{ kind: 'plugin', plugin: 'autre' }, false],
  [{ kind: 'sdk' }, false],
  [{ kind: 'inconnue' }, false],
  [{}, false],
  ['composer', false],
  [null, false],
  [undefined, false],
]

test('un /effort ne compte que tapé par la personne, au terminal ou à distance, avec un argument qui change quelque chose', () => {
  for (const [origin, isTyped] of ORIGINS) {
    expect({ origin, isTyped: isTypedByPerson(origin) }).toEqual({ origin, isTyped })
    for (const args of ['high', ' XHIGH ', 'auto', '', undefined]) expect({ origin, args, isTyped: isEffortTyped(origin, args) }).toEqual({ origin, args, isTyped })
    for (const args of ['hihg', 'high low', 'ultracode', 'ultracode on', 'ultracode off']) expect(isEffortTyped(origin, args)).toBe(false)
  }
})

test('un changement de modèle ne compte que venu du sélecteur ou d’une commande que ne lance pas un plugin', () => {
  for (const source of ['fallback', 'resume', 'sdk', undefined, null, 1]) expect(isModelTyped(source)).toBe(false)
  for (const source of ['command', 'picker']) expect(isModelTyped(source)).toBe(true)
  noteCommand('model', { kind: 'plugin', plugin: 'autre' })
  expect(isModelTyped('command')).toBe(false)
  // La note ne vaut que pour le changement qui la suit, et toute autre commande l'efface.
  expect(isModelTyped('command')).toBe(true)
  noteCommand('model', { kind: 'plugin', plugin: 'autre' })
  noteCommand('config', { kind: 'composer' })
  expect(isModelTyped('command')).toBe(true)
  noteCommand('model', { kind: 'composer' })
  expect(isModelTyped('command')).toBe(true)
})

test('le bandeau nomme ce qui a été tapé, et se tait quand rien n’est suspendu', () => {
  expect(suspensionText(undefined)).toBeNull()
  expect(suspensionText(kept(false, false))).toBeNull()
  expect(suspensionText(kept(true, false))).toBe('réglage du rôle suspendu : modèle tapé')
  expect(suspensionText(kept(false, true))).toBe('réglage du rôle suspendu : effort tapé')
  expect(suspensionText(kept(true, true))).toBe('réglage du rôle suspendu : modèle et effort tapés')
})

const step = (over: Partial<LeadStep> = {}): LeadStep => ({ model: SONNET, isRewritable: true, isPinned: false, isEffortHeld: false, ...over })
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', '32000', 32000]

test('effort tapé : la requête garde le sien sous toute règle, minimums des tickets et règles exactes compris ; le modèle du rôle reste', () => {
  const rules: LeadEffort[] = (['judgment', 'design', 'sensitive', 'framing', 'group', 'groups', 'diagnosis'] as const).flatMap(rule => (['floor', 'exact', 'medium'] as const).map(how => ({ level: 'xhigh', rule, how }) as LeadEffort))
  const held = step({ isEffortHeld: true })
  for (const rule of rules) {
    const lead = leadRequest({ rule, model: 'opus' }, held)!
    expect(lead.model).toBe('opus')
    expect(workerRequest(rule, held)?.model).toBeUndefined()
    for (const current of EFFORTS) {
      expect(effortSent(lead, current)).toBe(current)
      expect(effortSent(workerRequest(rule, held)!, current)).toBe(current)
    }
  }
  for (const isFableOff of [true, false]) for (const current of EFFORTS) expect(effortSent(fableWorkerRequest(DEFAULT_ROLES, held, isFableOff)!, current)).toBe(current)
  expect(fableWorkerRequest(DEFAULT_ROLES, held, false)?.model).toBe('fable')
})

test('une requête partie sur Fable sans que le rôle le veuille en revient, quoi que la personne ait tapé', () => {
  for (const isPinned of [true, false])
    for (const isEffortHeld of [true, false]) {
      const fable = step({ model: FABLE, isRewritable: !isPinned, isPinned, isEffortHeld })
      expect(leadRequest(cooSetting(DEFAULT_ROLES), fable)?.model).toBe('opus')
      expect(workerRequest(null, fable)?.model).toBe('opus')
      expect(workerRequest({ level: 'high', rule: 'sensitive', how: 'floor' }, fable)?.model).toBe('opus')
    }
})

test('effort tapé : le bandeau ne dit que le modèle réécrit, avec l’effort de la discussion', () => {
  const held = step({ isEffortHeld: true })
  const rule: LeadEffort = { level: 'high', rule: 'framing', how: 'floor' }
  expect(leadEffortPill(leadRequest({ rule, model: 'opus' }, held)!, 'low')).toBe('modèle : Opus low, cadrage')
  expect(leadEffortPill(leadRequest({ rule, model: 'opus' }, held)!, '32000')).toBe('modèle : Opus, cadrage')
  expect(leadEffortPill(leadRequest({ rule: { ...rule, rule: 'design' }, model: 'opus' }, held)!, '32000')).toBe('modèle : Opus, ticket de design en cours')
  expect(leadEffortPill(leadRequest({ rule, model: 'sonnet' }, held)!, 'low')).toBeNull()
  // Un worker ramené de Fable sans autre règle : le modèle qui part se dit, un `/model fable` tapé ne l'emportant pas.
  for (const isEffortHeld of [true, false]) {
    const back = workerRequest(null, step({ model: FABLE, isRewritable: false, isPinned: true, isEffortHeld }))!
    expect(leadEffortPill(back, 'low')).toBe('modèle : Opus low, retour depuis Fable')
    expect(leadEffortPill(back, '32000')).toBe('modèle : Opus, retour depuis Fable')
    expect(leadEffortPill(back, undefined)).toBe('modèle : Opus, retour depuis Fable')
  }
})

test('après le clic, le toast ne se dit que pour un xhigh ou un max laissé au-dessus du rôle', () => {
  // Lue par le module : le fichier se charge aussi contre un `hooks/` qui ne l'a pas, pour prouver les autres tests rouges.
  const said = (rule: LeadEffort | null, effort: unknown) => suspension.effortLeftText({ rule, effort })
  const by = (how: LeadEffort['how'], level: LeadEffort['level'] = 'medium'): LeadEffort => ({ level, rule: 'coo', how })
  const text = (effort: string, role: string) => `l'effort de la discussion (${effort}) reste plus haut que celui du rôle : tape /effort ${role}, puis « ↩ Réglage du rôle »`
  for (const how of ['medium', 'floor'] as const) {
    expect(said(by(how), 'xhigh')).toBe(text('xhigh', 'medium'))
    expect(said(by(how, 'high'), 'max')).toBe(text('max', 'high'))
    expect(said(by(how, 'xhigh'), 'max')).toBe(text('max', 'xhigh'))
    // Pas plus haut que le rôle, ou plus bas que xhigh.
    expect(said(by(how, 'xhigh'), 'xhigh')).toBeNull()
    for (const effort of ['low', 'medium', 'high']) expect(said(by(how, 'low'), effort)).toBeNull()
    // Inconnu, ou sans nom de niveau.
    for (const effort of [undefined, null, '', '32000', 32000, 'XHIGH']) expect(said(by(how), effort)).toBeNull()
  }
  // Le rôle ramène l'effort de lui-même, ne parle pas de l'effort, ou ne joue pas.
  for (const effort of ['xhigh', 'max']) {
    expect(said(by('exact'), effort)).toBeNull()
    expect(said(by('session'), effort)).toBeNull()
    expect(said(null, effort)).toBeNull()
  }
})

// ─── Dans le moteur ─────────────────────────────────────────────────────────

/** Le moteur des tests de coordination, le modèle de la session, et chaque requête telle qu'elle part. */
const engine = (on: any, model = SONNET) => {
  const w = world(on)
  const state = keptState(on, 'suspension')
  const session = { model }
  const sent: { model: string; effort?: string }[] = []
  on('session.model', () => ({ value: session.model }))
  on('classic.PostModelSwitch', () => ({}))
  on('command.run', { command: 'effort' }, () => ({ text: '' }))
  on('command.run', { command: 'model' }, () => ({ text: '' }))
  on('session.compact', () => ({ messages: [{ role: 'user', text: 'résumé', toolUses: [] }] }))
  const answer = stoppedStep(stepUsage('claude-opus-5-5'))
  on('turn.step', async function* ($: unknown, e: any) {
    sent.push({ model: e.model, effort: e.effort })
    return yield* answer($, e)
  })
  return { w, sent, session, state }
}

const say = ($: any, input: Record<string, unknown>) => $.tool.call({ tool: TOOL, ...input } as any)
const frame = ($: any) => $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
const typedModel = ($: any, to: string, source: string = 'command') =>
  $.classic.PostModelSwitch({ session_id: 'session-A', transcript_path: '/t', cwd: '', hook_event_name: 'PostModelSwitch', from_model: SONNET, to_model: to, requested_model: null, source, context_tokens: 0 })
const typedEffort = ($: any, args: string) => $.command.run({ command: 'effort', args, origin: { kind: 'composer' } } as any)
/** La requête suivante, telle qu'elle part : la session en low, au modèle donné. */
const next = async ($: any, e: ReturnType<typeof engine>, effort = 'low'): Promise<{ model: string; effort?: string }> => {
  await playStep($, { model: e.session.model, effort })
  return e.sent.at(-1)!
}

const BAND = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 12, bodyColumns: 200, scroll: { offset: 0, bodyRows: 12 }, view: {} },
} as const
/** Le bandeau d'une surface : ses textes et ses boutons (espaces insécables rendues). */
const band = async ($: any, surface: 'terminal' | 'desktop' = 'terminal') => {
  const ui = await $.ui.mount({ plugin: 'flow-board', surface, ...BAND })
  const plain = (x: unknown) => String(x ?? '').replace(/\u00a0/g, ' ')
  return { ui, texts: (await ui.findAll({ type: 'Text' })).map((t: any) => plain(t.text)), buttons: (await ui.findAll({ type: 'Button' })).map((b: any) => plain(b.props?.label)) }
}
const said = async ($: any): Promise<string[]> => {
  const out: string[] = []
  for (const surface of ['terminal', 'desktop'] as const) {
    const b = await band($, surface)
    out.push(b.texts.find((t: string) => t.startsWith('réglage du rôle suspendu')) ?? '')
    expect(b.buttons.includes('↩ Réglage du rôle')).toBe(out.at(-1) !== '')
    await b.ui.unmount()
  }
  return out
}

test('sans rien de tapé, un cadrage suit son rôle ; le bandeau ne parle pas de suspension', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'high' })
  expect(await said($)).toEqual(['', ''])
})

for (const source of ['command', 'picker']) {
  test(`un modèle choisi (${source}) : la requête garde celui de la session, l’effort du rôle reste`, { timeoutMs: 20000 }, async ($, on) => {
    mock.clock(on, { now: T0 })
    const e = engine(on)
    await start($)
    await frame($)
    await typedModel($, SONNET, source)
    expect(await next($, e)).toEqual({ model: SONNET, effort: 'high' })
    expect(await said($)).toEqual(['réglage du rôle suspendu : modèle tapé', 'réglage du rôle suspendu : modèle tapé'])
  })
}

test('un changement de modèle que la personne n’a pas demandé, ou une commande qu’un plugin a lancée, ne suspend rien', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  for (const source of ['fallback', 'sdk', 'resume']) {
    await typedModel($, SONNET, source)
    expect(await next($, e)).toEqual({ model: 'opus', effort: 'high' })
  }
  for (const command of ['model', 'effort']) {
    await $.command.run({ command, args: 'low', origin: { kind: 'plugin', plugin: 'autre' } } as any)
    if (command === 'model') await typedModel($, SONNET, 'command')
    expect(await next($, e)).toEqual({ model: 'opus', effort: 'high' })
  }
  expect(await said($)).toEqual(['', ''])
})

test('un effort tapé : la requête garde celui de la session, le modèle du rôle reste', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  await typedEffort($, 'low')
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'low' })
  expect(await said($)).toEqual(['réglage du rôle suspendu : effort tapé', 'réglage du rôle suspendu : effort tapé'])
  // Un effort que rien ne dit (`auto`, le curseur) : le bandeau ne garde pas celui d'avant.
  const pill = async () => {
    const b = await band($)
    await b.ui.unmount()
    return b.texts.find((t: string) => t.startsWith('modèle :'))
  }
  expect(await pill()).toBe('modèle : Opus low, cadrage')
  await typedEffort($, 'auto')
  expect(await pill()).toBe('modèle : Opus, cadrage')
  // Une faute de frappe ne change rien, ni dans un sens ni dans l'autre.
  await typedModel($, SONNET)
  await typedEffort($, 'hihg')
  expect(await next($, e)).toEqual({ model: SONNET, effort: 'low' })
  expect(await said($)).toEqual(['réglage du rôle suspendu : modèle et effort tapés', 'réglage du rôle suspendu : modèle et effort tapés'])
})

test('« ↩ Réglage du rôle » : la ligne disparaît et la requête suivante suit le réglage, modèle et effort', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  await typedModel($, SONNET)
  await typedEffort($, 'low')
  await next($, e)
  const before = e.w.toasts.length
  const b = await band($)
  await b.ui.press({ key: 'band-role' })
  await b.ui.unmount()
  expect(await said($)).toEqual(['', ''])
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'high' })
  expect(e.w.toasts.length).toBe(before)
})

test('la suspension est gardée avec la conversation : une compaction, un rechargement du mod ou une reprise la retrouvent', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  await typedEffort($, 'low')
  await next($, e)
  expect(e.state.at).toMatchObject({ value: kept(false, true), lasts: 'transcript' })
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'x', toolUses: [] }] } as any)
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'low' })
  // La copie du module est perdue (rechargement, reprise dans un autre processus) : l'état seul la rend.
  await $.session.end({ sessionId: 'session-A', reason: 'resume' } as any)
  e.state.reopen()
  await start($)
  await frame($)
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'low' })
})

test('une bifurcation en hérite', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  await typedModel($, SONNET)
  await next($, e)
  await $.session.end({ sessionId: 'session-A', reason: 'resume' } as any)
  e.state.reopen()
  e.w.ids.now = 'session-F'
  await start($)
  await frame($)
  expect(await next($, e)).toEqual({ model: SONNET, effort: 'high' })
})

test('un retour en arrière ne la lève pas tant que la session vit, et ne ramène pas celle que la personne a levée', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  await typedEffort($, 'low')
  // Le moteur ramène l'état à sa valeur d'avant.
  e.state.put(undefined)
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'low' })
  expect(e.state.at).toMatchObject({ value: kept(false, true), lasts: 'transcript' })
  const b = await band($)
  await b.ui.press({ key: 'band-role' })
  await b.ui.unmount()
  e.state.put(kept(true, true))
  expect(await said($)).toEqual(['', ''])
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'high' })
})

test('/clear : une discussion neuve commence, sans suspension', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await typedModel($, SONNET)
  await typedEffort($, 'low')
  await next($, e)
  await $.session.end({ sessionId: 'session-A', reason: 'clear' } as any)
  // Le moteur vide ce qui était gardé avec la conversation.
  e.state.put(undefined)
  e.w.ids.now = 'session-N'
  await start($)
  await frame($)
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'high' })
})

test('une valeur relue hors de sa forme exacte ne suspend rien', { timeoutMs: 40000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  for (const value of ODD.filter(v => v !== undefined)) {
    e.state.put(value)
    expect({ value, sent: await next($, e) }).toEqual({ value, sent: { model: 'opus', effort: 'high' } })
  }
  expect(await said($)).toEqual(['', ''])
})

test('une valeur illisible ne suspend rien ; ce que la personne tape ensuite vaut quand même, puis se garde', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  e.state.put(kept(true, true))
  e.state.at.isUnreadable = true
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'high' })
  await typedEffort($, 'low')
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'low' })
  e.state.at.isUnreadable = false
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'low' })
  expect(e.state.at).toMatchObject({ value: kept(false, true), lasts: 'transcript' })
})

test('un worker marqué « worker Fable » : un effort tapé reste, un modèle tapé hors de Fable aussi ; « ↩ Réglage du rôle » rend Fable à son effort', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on, 'claude-opus-5-5')
  await start($)
  await say($, { delegate: 'run-w', group: 'A', main: '[abc123]', model: 'fable' })
  // Le bandeau suit ce que la personne vient de taper ou de lever, sans attendre une requête.
  const pill = async () => {
    const b = await band($)
    await b.ui.unmount()
    return b.texts.find((t: string) => t.startsWith('modèle :'))
  }
  expect(await next($, e)).toEqual({ model: 'fable', effort: 'high' })
  expect(await pill()).toBe('modèle : Fable high, worker Fable')
  await typedEffort($, 'low')
  expect(await pill()).toBe('modèle : Fable low, worker Fable')
  expect(await next($, e)).toEqual({ model: 'fable', effort: 'low' })
  await typedModel($, 'claude-opus-5-5')
  expect(await pill()).toBeUndefined()
  expect(await next($, e)).toEqual({ model: 'claude-opus-5-5', effort: 'low' })
  const b = await band($)
  await b.ui.press({ key: 'band-role' })
  await b.ui.unmount()
  expect(await pill()).toBe('modèle : Fable high, worker Fable')
  expect(await next($, e)).toEqual({ model: 'fable', effort: 'high' })
})

test('un /model fable tapé : la requête revient sur le modèle du rôle, à l’effort tapé', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  e.session.model = FABLE
  await typedModel($, FABLE)
  await typedEffort($, 'low')
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'low' })
})

test('chez un worker : un effort tapé lève le minimum d’un ticket sensible en cours, et son bandeau le dit avec le bouton', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on, 'claude-opus-5-5')
  const run = newRun('implement', T0 - 6000, 'Boutique')
  const base: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const report = { tickets: [{ id: 't1', name: 'Un', status: 'todo', sensitive: true, files: ['a.ts'] }, { id: 't2', name: 'Deux', status: 'todo', files: ['b.ts'] }], groups: [{ id: 'A', name: 'A', tickets: ['t1'] }, { id: 'B', name: 'B', tickets: ['t2'] }] }
  const mission = { ...(applyReport(base, report, T0 - 5000).board.runs[0] as Run), status: 'active' as const, owner: 'session-B' }
  writeBoard(e.w, b => ({ ...b, runs: [mission] }))
  await start($)
  await say($, { delegate: mission.id, group: 'A', main: '[abc123]' })
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  expect((await next($, e)).effort).toBe('high')
  const pill = async () => {
    const b = await band($)
    await b.ui.unmount()
    return b.texts.find((t: string) => t.startsWith('effort :'))
  }
  expect(await pill()).toBe('effort : high, ticket sensible t1 en cours')
  await typedEffort($, 'low')
  // Dès la commande, avant toute requête : le minimum ne joue plus, le bandeau ne le dit plus.
  expect(await pill()).toBeUndefined()
  expect((await next($, e)).effort).toBe('low')
  expect(await said($)).toEqual(['réglage du rôle suspendu : effort tapé', 'réglage du rôle suspendu : effort tapé'])
  expect(await pill()).toBeUndefined()
  const b = await band($)
  await b.ui.press({ key: 'band-role' })
  await b.ui.unmount()
  expect(await pill()).toBe('effort : high, ticket sensible t1 en cours')
  expect((await next($, e)).effort).toBe('high')
})

test('chez le COO : un modèle et un effort tapés l’emportent, et son bandeau le dit avec le bouton', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await openCoo($, clock)
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'medium' })
  await typedModel($, SONNET)
  await typedEffort($, 'low')
  expect(await next($, e)).toEqual({ model: SONNET, effort: 'low' })
  expect(await said($)).toEqual(['réglage du rôle suspendu : modèle et effort tapés', 'réglage du rôle suspendu : modèle et effort tapés'])
  const b = await band($)
  await b.ui.press({ key: 'band-role' })
  await b.ui.unmount()
  expect(await next($, e)).toEqual({ model: 'opus', effort: 'medium' })
})

// ─── L'effort resté plus haut que le rôle, après le clic ─

const LEFT = (effort: string, role: string) => `l'effort de la discussion (${effort}) reste plus haut que celui du rôle : tape /effort ${role}, puis « ↩ Réglage du rôle »`
/** Le clic sur « ↩ Réglage du rôle » ; les toasts qu'il a donnés. */
const lift = async ($: any, e: ReturnType<typeof engine>): Promise<string[]> => {
  const before = e.w.toasts.length
  const b = await band($)
  await b.ui.press({ key: 'band-role' })
  await b.ui.unmount()
  expect(await said($)).toEqual(['', ''])
  return e.w.toasts.slice(before)
}

test('chez le COO : un xhigh ou un max tapé, laissé après le clic, se dit avec l’effort du rôle ; redescendu, plus rien', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await openCoo($, clock)
  for (const effort of ['xhigh', 'max']) {
    await typedEffort($, effort)
    expect(await lift($, e)).toEqual([LEFT(effort, 'medium')])
    expect(await next($, e, effort)).toEqual({ model: 'opus', effort })
  }
  await typedEffort($, 'medium')
  expect(await lift($, e)).toEqual([])
  // Un effort que rien ne dit (`auto`) : le mod ne sait pas ce qui reste.
  await typedEffort($, 'auto')
  expect(await lift($, e)).toEqual([])
})

test('sous un minimum : xhigh et max se disent, un effort plus haut que le rôle mais sous xhigh non ; un modèle seul suspendu, rien', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await frame($)
  await typedModel($, SONNET)
  await typedEffort($, 'xhigh')
  expect(await lift($, e)).toEqual([LEFT('xhigh', 'high')])
  // L'effort reste xhigh, mais seul le modèle a été tapé depuis.
  expect((await next($, e, 'xhigh')).effort).toBe('xhigh')
  await typedModel($, SONNET)
  await next($, e, 'xhigh')
  expect(await lift($, e)).toEqual([])
  await typedEffort($, 'high')
  expect(await lift($, e)).toEqual([])
})

test('un lot ramène l’effort de lui-même : le clic ne dit rien', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  await say($, { title: 'Lot', tickets: [{ id: 't1', name: 'Un', status: 'todo', sensitive: false, files: ['a.ts'] }] })
  await typedEffort($, 'max')
  expect((await next($, e, 'max')).effort).toBe('max')
  expect(await lift($, e)).toEqual([])
  expect((await next($, e, 'max')).effort).toBe('medium')
})

test('chez un worker : le toast dit le minimum du ticket en cours, et rien sans ticket en cours', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const e = engine(on, 'claude-opus-5-5')
  await start($)
  await say($, { delegate: 'run-w', group: 'A', main: '[abc123]' })
  await typedEffort($, 'xhigh')
  expect(await lift($, e)).toEqual([])
  // Sa mission ne se lit pas : le ticket compte comme sensible.
  await say($, { set: [{ id: 't1', status: 'doing' }] })
  await typedEffort($, 'xhigh')
  expect(await lift($, e)).toEqual([LEFT('xhigh', 'high')])
})

test('le toast raté laisse la suspension levée', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const e = engine(on)
  await start($)
  await openCoo($, clock)
  await typedModel($, SONNET)
  await typedEffort($, 'xhigh')
  const refused: string[] = []
  e.w.probe.refuseToast = text => refused.push(text) > 0
  expect(await lift($, e)).toEqual([])
  expect(refused).toEqual([LEFT('xhigh', 'medium')])
  expect(await next($, e, 'xhigh')).toEqual({ model: 'opus', effort: 'xhigh' })
})
