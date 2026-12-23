import { expect, mock, test } from 'claude-code/testing'

import { playStep, stepUsage, stoppedStep } from './flux-turn-step.ts'
import { modelName } from '../hooks/effort.ts'

// Test de régression : quand le mod envoie un autre modèle ou un autre effort que ceux de la
// session, le message suivant de la personne arrive à Claude avec une note qui les nomme, ajoutée au
// contexte du message par `prompt.submit` (le canal que la sonde a essayé : docs/evenements-moteur.md,
// essai 1 de « Ce que le COO peut faire »). L'en-tête du prompt système (« You are powered by the model
// named Opus 5.5 ») et CLAUDE_EFFORT donnent ceux de la session : sans la note, Claude répond « Opus » ou
// cite la règle (« medium ») sans pouvoir la lire.

const NOW = 300_000_000
/** Une heure plausible : le relevé du registre (`cleanSent`) refuse une heure d'avant 2020. */
const LATER = 1_800_000_000_000
const TOOL = 'mcp__flow-board__flow'

/** Le moteur sous le plugin ; `model` : le modèle de la session (`$.session.model()`). */
const world = (on: any, model = 'claude-opus-5-5') => {
  const mem: Record<string, unknown> = {}
  const sent: { text: string; context?: readonly string[] }[] = []
  on('session.model', () => ({ value: model }))
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: 'session-M' }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('prompt.submit', (_$: unknown, e: { text: string; context?: readonly string[] }) => {
    sent.push(e)
    return { text: e.text }
  })
  on('turn.step', stoppedStep(stepUsage('claude-fable-5-2')))
  on('classic.PostModelSwitch', () => ({}))
  on('command.run', { command: 'effort' }, () => ({ text: '' }))
  return { sent }
}
const start = ($: any) => $.session.start({ cwd: '', surface: null, isInteractive: true })
const ask = ($: any) => $.prompt.submit({ text: 'Quel modèle et quel effort utilises-tu ?', origin: { kind: 'composer' } } as any)
/** Le contexte du dernier message, sans la note des rôles que Claude applique lui-même (`roles-note.test.ts`), jointe à chaque message d'une mission. */
const contextOf = (w: { sent: { context?: readonly string[] }[] }) =>
  (w.sent.at(-1)?.context ?? []).filter(c => !c.startsWith('flow-board : le modèle et l\'effort des rôles que tu appliques toi-même')).join('\n')

/** La session des tests où le rôle change le modèle : Sonnet, quand le cadrage est réglé sur Opus. */
const SONNET = 'claude-sonnet-5-5'

test('cadrage réécrit en Opus high sur une session Sonnet medium : le message suivant porte une note qui le dit', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: NOW })
  const w = world(on, SONNET)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  await playStep($, { model: SONNET, effort: 'medium' })
  await ask($)
  expect(contextOf(w)).toContain('Opus en high')
})

test('le tour de /flow-board:coo porte la note lui aussi', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: NOW })
  const w = world(on, SONNET)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  await playStep($, { model: SONNET, effort: 'medium' })
  await $.prompt.submit({ text: '/flow-board:coo', origin: { kind: 'composer' }, command: { name: 'flow-board:coo', args: '' } } as any)
  expect(contextOf(w)).toContain('tes requêtes partent sur Opus en high (cadrage)')
})

test('sans mission, rien n’est imposé : aucune note',{ timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: NOW })
  const w = world(on)
  await start($)
  await playStep($, { model: 'claude-opus-5-5', effort: 'high' })
  await ask($)
  expect(contextOf(w)).not.toContain('tes requêtes')
})

test('session déjà au réglage du rôle, en cadrage : rien ne diffère du réglage, aucune note', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: NOW })
  const w = world(on)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  await playStep($, { model: 'claude-opus-5-5', effort: 'high' })
  await ask($)
  expect(contextOf(w)).toBe('')
})

test('la note nomme ce qui part et le réglage de la session', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: NOW })
  const w = world(on, SONNET)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  await playStep($, { model: SONNET, effort: 'medium' })
  await ask($)
  expect(contextOf(w)).toBe('flow-board : tes requêtes partent sur Opus en high (cadrage) ; l\'en-tête « You are powered by » et CLAUDE_EFFORT donnent le réglage de la session (Sonnet 5.5, medium).')
})

test('la réponse de l’outil flow porte la note quand l’appel change ce qui part, une seule fois', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: NOW })
  world(on, SONNET)
  await start($)
  await playStep($, { model: SONNET, effort: 'medium' })
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  const first = JSON.stringify(await $.tool.call({ tool: TOOL, title: 'Cadrage de test' } as any))
  expect(first).toContain('tes requêtes partent sur Opus en high (cadrage)')
  const second = JSON.stringify(await $.tool.call({ tool: TOOL, step: 'tree' } as any))
  expect(second).not.toContain('tes requêtes partent')
})

test('modelName : la famille pour un nom court, le numéro que porte un id complet, suffixe laissé ; toute autre forme se tait', () => {
  expect(['opus', 'sonnet', 'haiku', 'fable'].map(modelName)).toEqual(['Opus', 'Sonnet', 'Haiku', 'Fable'])
  expect(modelName('claude-opus-9-12')).toBe('Opus 9.12')
  expect(modelName('claude-opus-5-5')).toBe('Opus 5.5')
  expect(modelName('claude-fable-5-2[1m]')).toBe('Fable 5.2')
  expect(modelName('claude-sonnet-5-5-20261001')).toBe('Sonnet 5.5')
  expect(modelName('opus; rm -rf')).toBeNull()
  expect(modelName(undefined)).toBeNull()
})

/** Un `/model` tapé (`source: 'command'`) : la réécriture du modèle s'arrête, l'effort du rôle reste un minimum. */
const typedModel = ($: any, to: string) =>
  $.classic.PostModelSwitch({ session_id: 'session-M', transcript_path: '/t', cwd: '', hook_event_name: 'PostModelSwitch', from_model: 'claude-opus-5-5', to_model: to, requested_model: 'opus', source: 'command', context_tokens: 0 })

test('un modèle puis un effort tapés, en cadrage : tout part au réglage de la session, aucune note', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: LATER })
  const w = world(on)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  await playStep($, { model: 'claude-opus-5-5', effort: 'high' })
  await typedModel($, 'claude-opus-5-5')
  await $.command.run({ command: 'effort', args: 'low', origin: { kind: 'composer' } } as any)
  await ask($)
  // Avant la suspension, le minimum du cadrage relevait cette session à high, et la note le disait.
  expect(contextOf(w)).toBe('')
})

test('un /effort tapé avec un niveau : la note suivante compte avec cet effort, qui part tel quel', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: LATER })
  const w = world(on, SONNET)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  await playStep($, { model: SONNET, effort: 'high' })
  await $.command.run({ command: 'effort', args: 'low', origin: { kind: 'composer' } } as any)
  await ask($)
  // Le modèle du rôle reste ; son minimum, high, ne s'applique plus.
  expect(contextOf(w)).toContain('tes requêtes partent sur Opus en low (cadrage)')
  expect(contextOf(w)).toContain('(Sonnet 5.5, low)')
})

test('plus rien d’imposé après une note, hors de l’outil flow : le message suivant dit le retour au réglage', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: LATER })
  const w = world(on, SONNET)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  await playStep($, { model: SONNET, effort: 'medium' })
  await ask($)
  expect(contextOf(w)).toContain('tes requêtes partent sur Opus en high (cadrage)')
  // Un /model tapé : plus de modèle réécrit ; en high, la session est déjà au minimum du rôle.
  await typedModel($, SONNET)
  // L'effort de la session n'est connu qu'à la requête suivante : rien de neuf d'ici là.
  await ask($)
  expect(contextOf(w)).not.toContain('tes requêtes')
  await playStep($, { model: SONNET, effort: 'high', index: 1 })
  await ask($)
  expect(contextOf(w)).toContain('tes requêtes repartent sur le réglage de la session (Sonnet 5.5, high)')
  await ask($)
  expect(contextOf(w)).not.toContain('tes requêtes')
})

test('une session sur un modèle sans effort, en cadrage : turn.step ne réécrit rien, la note ne dit rien', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: LATER })
  const w = world(on, 'claude-haiku-5-5')
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  await playStep($, { model: 'claude-haiku-5-5' })
  await ask($)
  expect(contextOf(w)).not.toContain('tes requêtes')
})
