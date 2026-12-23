// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import type { LaunchCard } from '../hooks/launch.ts'
import { newRun } from '../hooks/model.ts'
import { emptyWaitlist, type Piste } from '../hooks/pistes.ts'
import { retroCardId } from '../hooks/retro-coo.ts'
import type { Run } from '../types'
import { PANE, PLUGIN, openCoo, settle, start, world, writeBoard, type World } from './monde-coordination.ts'
import { pressAny } from './page-coo.ts'
import { storageMode } from './stockage.ts'

// Les workers lancés hors fiche et les deux cartes que le mod compose, par les clics de la personne : le réglage de la page
// « Réglages » arrive jusque dans la demande.

const T0 = 700_000_000
/** La liste d'attente du projet de ces tests (racine vide), comme `coordinationName`. */
const PISTES = 'flow-board/pistes/sans-projet-811c9dc5.json'
/** Hors d'un dossier `.claude/`, le mod n'a pas d'endroit où lire le réglage : chaque rôle est à son défaut. */
const hasSettings = storageMode() === 'fichier'

const settings = (w: World, roles: Record<string, object>): void => {
  w.files['flow-board/modeles-par-role.json'] = JSON.stringify({ v: 1, roles: Object.fromEntries(Object.entries(roles).map(([id, value]) => [id, { ...value, at: new Date(T0 - 60_000).toISOString() }])) })
}
const press = async ($: any, key: string): Promise<void> => {
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(ui, { key })
  await ui.unmount()
}
/** Les cartes de la liste du projet, au fichier comme dans le stockage du mod. */
const cardsOf = (w: World): LaunchCard[] => {
  const path = Object.keys(w.files).find(p => p.startsWith('/') && p.endsWith('.cartes.json'))
  const kept = path ? JSON.parse(w.files[path]!) : Object.entries(w.mem).find(([k]) => k.startsWith('coo-cards:'))?.[1]
  return (kept as { cards: LaunchCard[] }).cards
}
/** Sans discussion de naissance connue, sa rétro part dans une nouvelle discussion, à l'effort de la carte. */
const closed = (): Run => ({ ...newRun('implement', T0 - 900_000, 'Mission de B'), status: 'done', bornIn: '', updatedAt: T0 - 60_000, finishedAt: T0 - 60_000 }) as Run

test('« 🐞 Bug · worker » : la demande porte les deux couples du réglage, le modèle de cette discussion lu pour ce que l’app ignore', { timeoutMs: 30000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  on('session.model', () => ({ value: 'claude-haiku-5-5' }) as any)
  settings(w, { diagnostic: { model: 'sonnet', effort: 'medium' }, 'diagnostic-2': { model: 'fable', effort: 'low' } })
  const run = { ...newRun('implement', T0 - 500_000, 'Boutique'), status: 'active', owner: 'session-A', bornIn: 'session-A' } as Run
  writeBoard(w, b => ({ ...b, activeId: run.id, runs: [run] }))
  await start($)
  await press($, 'any-bug')
  const text = w.fills.at(-1)!
  expect(text).toContain(hasSettings ? '<modèle> sonnet, <effort> medium. ' : '<modèle> opus, <effort> high. ')
  // La deuxième tentative réglée sur Fable part sur le modèle par défaut de son rôle.
  expect(text).toContain(hasSettings ? '<modèle> opus, <effort> low ; ' : '<modèle> opus, <effort> xhigh ; ')
  expect(text).toContain("Dans l'app, la session part sur le modèle de cette discussion (l'app n'en accepte pas de plus haut). ")
  expect(text).toContain("model \"<modèle>\", effort \"<effort>\" et use_worktree false")
  expect(text).toContain("claude --bg -n 'Boutique · Bug · <sujet>' --model <modèle> --effort <effort> (sans -w")
})

test('le modèle de la discussion ne se lit pas : la demande de diagnostic part quand même, sans rien dire de l’app', { timeoutMs: 30000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  on('session.model', () => {
    throw new Error('EIO')
  })
  const run = { ...newRun('implement', T0 - 500_000, 'Boutique'), status: 'active', owner: 'session-A', bornIn: 'session-A' } as Run
  writeBoard(w, b => ({ ...b, activeId: run.id, runs: [run] }))
  await start($)
  await press($, 'any-bug')
  expect(w.fills.at(-1)!).toContain('<modèle> opus, <effort> high. ')
  expect(w.fills.at(-1)!).not.toContain("l'app n'en accepte pas de plus haut")
})

test('la carte de rétro prend l’effort du rôle « Worker de rétro ou de pistes » : en xhigh, « Lancer en auto » la lance quand même', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  settings(w, { 'retro-pistes': { model: 'opus', effort: 'xhigh' } })
  const done = closed()
  w.ids.now = 'session-COO'
  writeBoard(w, b => ({ ...b, runs: [done] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const effort = hasSettings ? 'xhigh' : 'high'
  expect(cardsOf(w).map(c => [c.id, c.mode, c.effort])).toEqual([[retroCardId(done.id), 'auto', effort]])
  await press($, `coo-card-auto-${retroCardId(done.id)}`)
  await settle(clock, 2)
  expect(w.toasts.filter(t => t.includes('jamais en xhigh'))).toEqual([])
  const text = w.fills.find(t => t.includes('dans une nouvelle discussion'))!
  expect(text).toContain(`--effort ${effort} `)
  expect(text).toContain(`effort "${effort}"`)
})

test('« ✂ Découper » : la carte « Pistes de rétro » prend l’effort du même rôle, `low` compris, et se relit', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  settings(w, { 'retro-pistes': { model: 'sonnet', effort: 'low' } })
  const piste: Piste = { id: 'retroA/p1', retro: 'retroA', text: 'Texte de p1', files: [], state: 'pending', by: 'retroA', at: T0 - 1000, history: [], comments: [] }
  const list = { ...emptyWaitlist(''), pistes: [piste] }
  w.files[PISTES] = JSON.stringify(list)
  w.mem['coo-pistes:'] = list
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  await press($, 'coo-piste-tick-retroA/p1')
  await press($, 'coo-pistes-cut-go')
  await settle(clock, 6)
  expect(cardsOf(w).map(c => [c.start, c.effort])).toEqual([['to-tickets', hasSettings ? 'low' : 'high']])
  // Relue de la liste, elle est toujours là, avec ses deux boutons.
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(ui, { key: `coo-card-manual-${cardsOf(w)[0]!.id}` })
  await ui.unmount()
  await settle(clock, 2)
  expect(w.fills.some(t => t.includes(`--effort ${hasSettings ? 'low' : 'high'} `))).toBe(true)
})
