import { expect, mock, test } from 'claude-code/testing'
import { memoryDisk } from './disque-memoire.ts'

import { playStep, stepUsage, stoppedStep } from './flux-turn-step.ts'

// Un groupe ne se lance que dans un worker (spec « Groupes et vagues », série 1 Q10) : plus de
// lancement ici ni par /implement-spec ; les tickets choisis à la main gardent leurs lancements.

const PLUGIN = 'flow-board'
const TOOL = 'mcp__flow-board__flow'
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 140 }, view: {} },
} as const

const engine = (on: any) => {
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  const filled: string[] = []
  on('prompt.fill', (_$: unknown, e: { text: string }) => {
    filled.push(e.text)
    return { isFilled: true }
  })
  return filled
}

/** Un dépôt git : c'est là qu'un lancement en parallèle dans cette discussion se proposait. */
const inRepo = (on: any) => on('session.repo', () => ({ value: { root: 'C:/proj', remote: null, internal: false, name: null } }))

// A ∥ B prêts ; C attend A, mais c0 n'attend rien (un « prêt » dans un groupe qui attend).
const TICKETS = [
  { id: 'a1', name: 'Un', blockedBy: [] },
  { id: 'b1', name: 'Deux', blockedBy: [] },
  { id: 'c0', name: 'Trois', blockedBy: [] },
  { id: 'c1', name: 'Quatre', blockedBy: ['a1'] },
]
const GROUPS = [
  { id: 'A', name: 'Worker', tickets: ['a1'], files: ['worker'], continuesHere: true },
  { id: 'B', name: 'App', tickets: ['b1'], files: ['app'] },
  { id: 'C', name: 'Suite', tickets: ['c0', 'c1'], files: ['suite'] },
]

const start = async ($: any) => {
  await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  return $.tool.call({ tool: TOOL, title: 'Lot', tickets: TICKETS, groups: GROUPS } as any)
}

test('un groupe ne se lance qu’dans un worker, sur chaque surface', { timeoutMs: 15000 }, async ($, on) => {
  mock.clock(on, { now: 70_000_000 })
  memoryDisk(on)
  mock.store(on)
  engine(on)
  inRepo(on)
  const answer = await start($)
  // Un continuesHere reçu est ignoré, sans erreur.
  expect(JSON.stringify(answer)).not.toMatch(/continuesHere|error/i)

  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...PANE })
    for (const id of ['A', 'B', 'C']) expect(await ui.find({ key: `launch-group-${id}` })).toBeUndefined()
    expect(await ui.find({ key: 'launch-ready-C' })).toBeUndefined()
    expect(await ui.find({ key: 'launch-parallel' })).toBeUndefined()
    expect(await ui.find({ key: 'next-parallel' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /cette discussion|discussion de découpage|nouvelle discussion/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /\/implement-spec/ })).toBeUndefined()
    // Restent : le worker de chaque groupe prêt, et le lot dans des workers.
    expect(await ui.find({ key: 'launch-linked-A' })).toBeDefined()
    expect(await ui.find({ key: 'launch-linked-B' })).toBeDefined()
    expect(String((await ui.find({ key: 'launch-parallel-linked' }))?.props.label)).toMatch(/^⇉.A ∥ B en parallèle · workers$/)
    expect(String((await ui.find({ key: 'next-parallel-linked' }))?.props.label)).toMatch(/^⇉.A ∥ B en parallèle · workers$/)
    await ui.unmount()
  }
})

test('« Ensuite » propose le worker du prochain groupe, jamais un lancement ici, même pour un ancien continuesHere', async ($, on) => {
  mock.clock(on, { now: 71_000_000 })
  memoryDisk(on)
  mock.store(on)
  engine(on)
  await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  // Trois groupes qui pilotent le même service : jamais en parallèle.
  const service = ['Service']
  await $.tool.call({
    tool: TOOL,
    title: 'Lot',
    tickets: [{ id: 'a1', name: 'Un' }, { id: 'b1', name: 'Deux' }],
    groups: [
      { id: 'A', name: 'Un', tickets: ['a1'], resources: service, continuesHere: true },
      { id: 'B', name: 'Deux', tickets: ['b1'], resources: service },
    ],
  } as any)
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...PANE })
    expect((await ui.find({ key: 'next-linked-A' }))?.props).toMatchObject({ label: expect.stringMatching(/^↗.Groupe A · worker$/), variant: 'primary' })
    expect(await ui.find({ key: 'next-group-A' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Lancer A ici/ })).toBeUndefined()
    await ui.unmount()
  }
})

test('les tickets choisis à la main gardent /implement, sans lancement en parallèle', async ($, on) => {
  mock.clock(on, { now: 72_000_000 })
  memoryDisk(on)
  mock.store(on)
  const filled = engine(on)
  inRepo(on)
  await start($)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await ui.press({ key: 'pick-b1' })
  await ui.press({ key: 'launch-picks' })
  expect(filled.at(-1)).toMatch(/^\/mattpocock-skills:implement Tickets à traiter, un par un et dans cet ordre : 1\) b1 — Deux$/)
  await ui.press({ key: 'pick-b1' })
  expect(await ui.find({ key: 'launch-picks-parallel' })).toBeUndefined()
  await ui.unmount()
})

test('la consigne de /to-tickets : un groupe se fait dans un worker, sans groupe qui continue ici', async ($, on) => {
  mock.clock(on, { now: 73_000_000 })
  memoryDisk(on)
  mock.store(on)
  engine(on)
  const note = (await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })).text
  expect(note).toMatch(/"groups": \[\{"id": "A"/)
  expect(note).not.toMatch(/continuesHere/)
  expect(note).not.toMatch(/context of this discussion/)
  expect(note).toMatch(/Each group runs in a worker, never in this discussion/)
  expect(note).not.toMatch(/\/implement-spec, one subagent per group/)
})

test('les textes envoyés à Claude ne citent plus « ▶ Lancer » pour le groupe suivant', async ($, on) => {
  mock.clock(on, { now: 74_000_000 })
  memoryDisk(on)
  mock.store(on)
  engine(on)
  // La consigne d'/implement d'une mission à groupes (sans groupes, elle suit la procédure d'un worker).
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Lot', tickets: TICKETS, groups: GROUPS } as any)
  await $.tool.call({ tool: TOOL, complete: true } as any)
  const note = (await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })).text
  expect(note).toContain('the next group, which the user launches from the dashboard, in its worker (↗ Worker)')
  expect(note).not.toMatch(/▶ Lancer/)
  // La réponse qui refuse de clore la phase tant que des tickets restent ouverts.
  const answer = JSON.stringify(await $.tool.call({ tool: TOOL, complete: true } as any))
  expect(answer).toContain('in its worker (↗ Worker)')
  expect(answer).not.toMatch(/▶ Lancer/)
})

test('« ↗ Worker » : l’effort calculé, sans question d’effort ; xhigh vient de la ligne « Jugement » d’un ticket, Fable du seul bouton', async ($, on) => {
  mock.clock(on, { now: 75_000_000 })
  memoryDisk(on)
  mock.store(on)
  const filled = engine(on)
  inRepo(on)
  await start($)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await ui.press({ key: 'launch-linked-B' })
  const text = filled.at(-1)!
  // medium et high : l'effort calculé par le mod, sur la ligne du groupe.
  expect(text).toContain('Effort de la session (<effort>) : l’effort calculé sur la ligne du groupe')
  expect(text).toContain("Dis-moi en une ligne l'effort pris et, s'il s'écarte du calcul, pourquoi.")
  // La tâche de jugement et la tâche d'exécution : leurs critères sont à la section 11 de la procédure (son
  // annexe pour le manager), que la demande fait lire avant de lancer ; le xhigh d'un ticket « Jugement : oui »
  // vient du mod de la session, le temps du ticket.
  expect(text).toContain("Critères du calcul, de la tâche de jugement et de la tâche d'exécution")
  expect(text).toMatch(/section 11 de \S*reference\/effort-workers\.md, à lire avant de lancer/)
  expect(text).toContain('pendant un ticket « Jugement : oui », en xhigh : ne relève pas son effort pour ces tickets')
  // Plus aucune question d'effort ; Fable, du seul bouton.
  expect(text).toContain("Ne me pose aucune question sur l'effort.")
  expect(text).not.toContain('(Recommandé)')
  expect(text).toContain('Tu ne prends jamais Fable seul : seul mon bouton « ↗ Fable » le donne, et tu ne le suggères que pour relancer un ticket qui bute après trois approches (section 11, « Ticket qui bute »).')
  expect(text).not.toContain('"model": "fable"')
  expect(text).not.toContain('Si je réponds')
  // Sans ticket de jugement dans le groupe, pas de worker autonome, ni de plafond de l'app à lever.
  expect(text).toContain("et qu'elle n'est pas un worker autonome (aucun ticket « Jugement : oui » dans son groupe)")
  expect(text).not.toContain('start_session ne donne jamais à une session un effort plus haut que celui de cette discussion')
  // Le lancement passe toujours l'effort choisi, par le terminal seulement.
  expect(text).not.toContain('start_session')
  expect(text).toContain('--effort <effort>')
  await ui.unmount()
})

/**
 * Une mission à groupes prêts dans une discussion démarrée, avec son registre des agents : une
 * réponse du modèle à l'effort `effort` (aucune si absent) le relève sur la piste de la discussion.
 */
const xhighWorld = async ($: any, on: any, effort?: string) => {
  mock.clock(on, { now: 76_000_000 })
  memoryDisk(on)
  mock.store(on)
  const filled = engine(on)
  inRepo(on)
  on('session.id', () => ({ value: 'session-X' }))
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('turn.step', stoppedStep(stepUsage('claude-opus-5-5')))
  const toasts: string[] = []
  on('ui.toast', (_$: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  await $.session.start({ cwd: '', surface: null, isInteractive: true })
  if (effort) await playStep($, { turnId: 't1', model: 'claude-opus-5-5', effort })
  await start($)
  return { filled, toasts }
}

const XHIGH_TOAST = 'Worker pour B en xhigh : la demande est dans le prompt, Entrée pour la lancer'

test('« ↗ xhigh » suit « ↗ Worker » sur chaque groupe prêt, jamais sur le lot parallèle', { timeoutMs: 15000 }, async ($, on) => {
  await xhighWorld($, on)
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...PANE })
    for (const id of ['A', 'B']) {
      expect((await ui.find({ key: `launch-xhigh-${id}` }))?.props).toMatchObject({ label: expect.stringMatching(/^↗.xhigh$/), plain: true, dimColor: true })
      expect((await ui.find({ key: `launch-fable-${id}` }))?.props).toMatchObject({ label: expect.stringMatching(/^↗.Fable$/), plain: true, dimColor: true })
    }
    // C attend A : ni worker, ni xhigh, ni Fable.
    expect(await ui.find({ key: 'launch-xhigh-C' })).toBeUndefined()
    expect(await ui.find({ key: 'launch-fable-C' })).toBeUndefined()
    // « Prochaine étape » propose le lot parallèle : ni xhigh ni Fable.
    expect(await ui.find({ key: 'next-parallel-linked' })).toBeDefined()
    for (const id of ['A', 'B']) expect(await ui.find({ key: `next-xhigh-${id}` })).toBeUndefined()
    for (const id of ['A', 'B']) expect(await ui.find({ key: `next-fable-${id}` })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /« ↗ xhigh » : la même session, lancée en xhigh/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /« ↗ Fable » : un worker Fable, sur Fable 5\.2 high, sans question : le seul chemin vers Fable/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /son mod la passe en xhigh le temps d'un ticket « Jugement : oui »/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /pour un jugement de code|pour un groupe qui demande du jugement/ })).toBeUndefined()
    await ui.unmount()
  }
})

test('« Prochaine étape » : « ↗ xhigh » suit le worker du groupe proposé', { timeoutMs: 15000 }, async ($, on) => {
  mock.clock(on, { now: 77_000_000 })
  memoryDisk(on)
  mock.store(on)
  const filled = engine(on)
  await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  const service = ['Service']
  await $.tool.call({
    tool: TOOL,
    title: 'Lot',
    tickets: [{ id: 'a1', name: 'Un' }, { id: 'b1', name: 'Deux' }],
    groups: [
      { id: 'A', name: 'Un', tickets: ['a1'], resources: service },
      { id: 'B', name: 'Deux', tickets: ['b1'], resources: service },
    ],
  } as any)
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...PANE })
    expect(await ui.find({ key: 'next-linked-A' })).toBeDefined()
    expect((await ui.find({ key: 'next-xhigh-A' }))?.props).toMatchObject({ label: expect.stringMatching(/^↗.xhigh$/), plain: true, dimColor: true })
    expect((await ui.find({ key: 'next-fable-A' }))?.props).toMatchObject({ label: expect.stringMatching(/^↗.Fable$/), plain: true, dimColor: true })
    await ui.unmount()
  }
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'next-xhigh-A' })
  expect(filled.at(-1)).toContain('Effort de la session (<effort>) : xhigh, choisi par moi au tableau de bord')
  await ui.unmount()
  // « Annuler » remet A à lancer, puis « ↗ Fable » de la carte impose le chemin Fable.
  const again = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await again.press({ key: 'group-linked-cancel-A' })
  await again.press({ key: 'next-fable-A' })
  expect(filled.at(-1)).toContain('Effort de la session (<effort>) : high, pour le worker Fable (Fable 5.2 high, choisi par moi au tableau de bord')
  await again.unmount()
})

test('l’appui sur « ↗ xhigh » : xhigh imposé sans suggestion, worker autonome, sans plafond de l’app ni avertissement sur desktop', { timeoutMs: 15000 }, async ($, on) => {
  const { filled, toasts } = await xhighWorld($, on, 'high')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await ui.press({ key: 'launch-xhigh-B' })
  const text = filled.at(-1)!
  expect(text).toMatch(/^Confie ce groupe à un worker, pour la mission « Lot » : Groupe B \(App\)/)
  expect(text).toContain("Effort de la session (<effort>) : xhigh, choisi par moi au tableau de bord ; ne me pose aucune question sur l'effort.")
  expect(text).not.toContain('Tu ne prends jamais Fable seul')
  expect(text).not.toContain('"model": "fable"')
  expect(text).not.toContain('medium par défaut')
  expect(text).toMatch(/et qu'elle est un worker autonome : elle applique la section « Worker autonome » de la procédure \(procedure-groupe-autonome\.md\)\. Ici : /)
  // Un groupe ne passe plus par l'app : ni son plafond d'effort, ni le rappel de redescendre celui de la discussion.
  expect(text).toContain("Son effort part au lancement : --effort xhigh dans claude --bg, que le script de lancement passe lui-même d'après la fiche du groupe (à écrire toi-même seulement dans une commande claude --bg directe) ; rien à monter ici.")
  for (const word of ['start_session', "redescendre l'effort", 'son effort relevé', 'arrête-toi avant de lancer']) expect([word, text.includes(word)]).toEqual([word, false])
  expect(text).toContain('--effort <effort>')
  // Même chemin que « ↗ Worker » : le groupe attend son lancement.
  expect(await ui.find({ key: 'group-linked-cancel-B' })).toBeDefined()
  expect(toasts.at(-1)).toBe(XHIGH_TOAST)
  await ui.unmount()
})

test('l’appui sur « ↗ Fable » (ligne du groupe et carte « Prochaine étape ») : chemin Fable imposé, toast comme « ↗ xhigh », sans avertissement d’effort sur desktop', { timeoutMs: 15000 }, async ($, on) => {
  const { filled, toasts } = await xhighWorld($, on, 'high')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await ui.press({ key: 'launch-fable-B' })
  const text = filled.at(-1)!
  expect(text).toMatch(/^Confie ce groupe à un worker, pour la mission « Lot » : Groupe B \(App\) : 1\) b1 — Deux — Fable 5\.2 high, imposé\./)
  expect(text).toContain("Effort de la session (<effort>) : high, pour le worker Fable (Fable 5.2 high, choisi par moi au tableau de bord ; ne me pose aucune question sur l'effort).")
  expect(text).not.toContain('start_session ne donne jamais à une session un effort plus haut')
  // Le chemin Fable n'a pas d'arrêt pour monter l'effort de cette discussion : le toast ne le demande pas.
  expect(toasts.at(-1)).toBe('Worker pour B sur Fable 5.2 high : la demande est dans le prompt, Entrée pour la lancer')
  await ui.unmount()
})

test('pas d’avertissement au terminal, même avec un effort relevé high',{ timeoutMs: 15000 }, async ($, on) => {
  const { toasts } = await xhighWorld($, on, 'high')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-xhigh-B' })
  expect(toasts.at(-1)).toBe(XHIGH_TOAST)
  await ui.unmount()
})

test('pas d’avertissement sur desktop sans effort relevé', { timeoutMs: 15000 }, async ($, on) => {
  const { filled, toasts } = await xhighWorld($, on)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await ui.press({ key: 'launch-xhigh-B' })
  expect(toasts.at(-1)).toBe(XHIGH_TOAST)
  expect(filled.at(-1)).not.toContain('son effort relevé')
  await ui.unmount()
})

test('pas d’avertissement sur desktop avec un effort relevé xhigh', { timeoutMs: 15000 }, async ($, on) => {
  const { filled, toasts } = await xhighWorld($, on, 'xhigh')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await ui.press({ key: 'launch-xhigh-B' })
  expect(toasts.at(-1)).toBe(XHIGH_TOAST)
  expect(filled.at(-1)).not.toContain('son effort relevé')
  await ui.unmount()
})

// « ↗ Worker » dont la préparation lève après la pose du lien (la table des commandes relue hors forme, null, que le
// brief lit : un hook de test qui lève est écarté par le moteur) : les liens que
// ce clic a posés s'annulent, et un toast le dit. Invariant : un groupe n'est jamais laissé lié à un worker qu'aucune
// demande de lancement n'a suivi, et un lien qu'un autre chemin a posé n'est jamais annulé à sa place.

const DROPPED_CLICK = (groups: string) => `Rien n'est parti : ${groups} restent à lancer (« ↗ Worker » sur leur ligne).`

/**
 * La table des commandes (clé `commands`, lue par le brief) relue null une fois, dès qu'un board écrit porte un lien :
 * le brief lève ; `race` : avant, un autre envoi a lié A à une autre date (le board relu le porte) jusqu'à ce qu'une écriture
 * le garde. `last` : le dernier board écrit.
 */
const throwOnSelection = (on: any, race?: { at: number }) => {
  const trap = { isLinked: false, fired: 0, isRacing: false, last: null as any }
  const raced = (board: any) => ({ ...board, runs: board.runs.map((r: any) => ({ ...r, groups: r.groups?.map((g: any) => (g.id === 'A' ? { ...g, linked: { at: race!.at } } : g)) })) })
  on('state.set', (_$: unknown, e: any, next: any) => {
    if (e.key === 'board') {
      trap.last = e.value
      const runs: any[] = e.value?.runs ?? []
      if (runs.some(r => r.groups?.some((g: any) => g.linked !== undefined))) trap.isLinked = true
      if (trap.isRacing && runs.some(r => r.groups?.some((g: any) => g.id === 'A' && g.linked?.at === race?.at))) trap.isRacing = false
    }
    return next(e)
  })
  on('state.get', async (_$: unknown, e: any, next: any) => {
    if (e.key === 'commands' && trap.isLinked && trap.fired === 0) {
      trap.fired += 1
      if (race) trap.isRacing = true
      return { value: { value: null, version: 1 } }
    }
    if (e.key === 'board' && trap.isRacing) {
      const got = await next(e)
      return got?.value?.value ? { ...got, value: { ...got.value, value: raced(got.value.value) } } : got
    }
    return next(e)
  })
  return trap
}

const linkOf = (board: any, id: string) => board?.runs?.flatMap((r: any) => r.groups ?? []).find((g: any) => g.id === id)?.linked

test('« ↗ Worker » : une écriture qui lève après la pose du lien l’annule et le dit', { timeoutMs: 15000 }, async ($, on) => {
  const trap = throwOnSelection(on)
  const { filled, toasts } = await xhighWorld($, on)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-linked-B' })
  await ui.unmount()
  expect(trap.fired).toBe(1)
  // Rien dans la saisie, le lien annulé, et le toast fixé.
  expect(filled).toEqual([])
  expect(linkOf(trap.last, 'B')).toBeUndefined()
  expect(toasts).toContain(DROPPED_CLICK('B'))
  // B redevient lançable.
  const again = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  expect(await again.find({ key: 'launch-linked-B' })).toBeDefined()
  await again.unmount()
})

test('« ↗ Worker » : le lien qu’un autre envoi a posé pendant la préparation reste quand l’exception annule ceux du clic', { timeoutMs: 15000 }, async ($, on) => {
  const other = 76_000_777
  const trap = throwOnSelection(on, { at: other })
  const { filled, toasts } = await xhighWorld($, on)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-parallel-linked' })
  await ui.unmount()
  expect(trap.fired).toBe(1)
  expect(filled).toEqual([])
  // A garde le lien de l'autre envoi ; B, lié par ce clic, redevient à lancer, et seul B est dit.
  expect(linkOf(trap.last, 'A')?.at).toBe(other)
  expect(linkOf(trap.last, 'B')).toBeUndefined()
  expect(toasts).toContain(DROPPED_CLICK('B'))
})
