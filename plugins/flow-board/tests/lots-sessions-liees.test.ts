import { expect, mock, test } from 'claude-code/testing'
import { memoryDisk } from './disque-memoire.ts'

import {
  applyReport,
  applySkill,
  backgroundLaunches,
  detachOnLoad,
  emptyBoard,
  groupPlan,
  markDecisionsSeen,
  mergeBoards,
  newRun,
  openBlockers,
  startLinkedGroups,
  suggestionsFor,
} from '../hooks/model.ts'
import {
  cancelLinkedGroup,
  linkGroupSession,
} from '../hooks/link.ts'
import {
  applyRelay,
  relayForGroup,
  decidedFileText,
  withRelay,
} from '../hooks/relay.ts'
import {
  activeRun,
  currentPhase,
  countTickets,
} from '../hooks/basics.ts'
import type { Board, TicketGroup } from '../types'

const PLUGIN = 'flow-board'
const TOOL = 'mcp__flow-board__flow'
const START = 'mcp__ccd_session__start_session'
const KEY = 'board:'
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 140 }, view: {} },
} as const
const BAND = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 12, bodyColumns: 120, scroll: { offset: 0, bodyRows: 12 }, view: {} },
} as const

/** Une mission active dans la discussion `session`, après un appel de l'outil `flow`. */
const boardWith = (input: Record<string, unknown>, session = 's'): Board => {
  const run = { ...newRun('implement', 1_000, 'Lot'), owner: session }
  const board: Board = { ...emptyBoard('', 'p'), session, deleted: [], runs: [run], activeId: run.id }
  return applyReport(board, input, 2_000).board
}
const planOf = (board: Board) => groupPlan(activeRun(board)!)!
const viewOf = (board: Board, id: string) => planOf(board).groups.find(g => g.group.id === id)!

// Un tableau de bord de ventes : A et C partagent le dossier des tables, A, C et D la page Commandes ;
// B attend le Statut de commande de C, sauf son export qui peut partir ; E ne fait que des requêtes.
const VENTES = {
  tickets: [
    { id: 'a1', name: 'Séparer la synchro', files: ['pbi/model/tables/ventes.tmdl'] },
    { id: 'a2', name: 'Filtre Canal de vente', blockedBy: ['a1'], files: ['pbi/report/pages/commandes', 'pbi/report/pages/geographie'] },
    { id: 'c1', name: 'Statut de commande', files: ['pbi/report/pages/commandes'] },
    { id: 'b1', name: 'Export des retours', files: ['travail/regles'] },
    { id: 'b2', name: 'Changement de transporteur', blockedBy: ['c1'] },
    { id: 'd1', name: 'Délai de livraison', files: ['pbi/report/pages/commandes'] },
    { id: 'e1', name: 'Enquête transporteur', files: ['travail/sql'] },
  ],
  groups: [
    { id: 'A', name: 'Synchro', tickets: ['a1', 'a2'] },
    { id: 'C', name: 'Statut de commande', tickets: ['c1'], files: ['pbi/model/tables'] },
    { id: 'B', name: 'Règles', tickets: ['b1', 'b2'] },
    { id: 'D', name: 'Commandes', tickets: ['d1'] },
    { id: 'E', name: 'Enquêtes', tickets: ['e1'] },
  ],
}

/**
 * Un disque vide où rien ne s'écrit, pour un test qui relaie sans simuler de disque : le relais (un
 * fichier par worker) passe alors par `$.store`, même quand le dossier du mod dit où est ~/.claude.
 */
const emptyDisk = (on: any) => {
  on('fs.exists', () => ({ value: false }) as any)
  on('fs.write', () => {
    throw new Error('EACCES')
  })
}

test('les fichiers des tickets comptent : le lot garde A ∥ E, et chaque groupe écarté dit pourquoi', () => {
  const board = boardWith(VENTES)
  const plan = planOf(board)
  expect(plan.parallelBatch).toEqual(['A', 'E'])
  // Le dossier de C contient la table de A ; la page de D est aussi celle d'un ticket de A.
  expect(viewOf(board, 'C').conflicts).toEqual([{ with: 'A', on: 'tables' }])
  expect(viewOf(board, 'D').conflicts).toEqual([{ with: 'A', on: 'commandes' }])
  expect(viewOf(board, 'E').conflicts).toEqual([])
  // D'autres lots, ouverts chacun par un groupe écarté.
  expect(plan.otherBatches).toEqual([
    ['C', 'E'],
    ['D', 'E'],
  ])
  // B attend C (son export n'attend rien, mais le groupe part entier, dans un worker).
  expect(viewOf(board, 'B').state).toBe('waiting')
  // Un ticket fait ne retient plus personne : A fini, D n'est plus retenu que par C (même page).
  const later = applyReport(board, { set: [{ id: 'a1', status: 'done' }, { id: 'a2', status: 'done' }] }, 3_000).board
  expect(planOf(later).parallelBatch).toEqual(['C', 'E'])
  expect(viewOf(later, 'D').conflicts).toEqual([{ with: 'C', on: 'commandes' }])
})

test('Claude est prévenu quand un dossier déclaré couvre les fichiers d’un autre groupe', () => {
  const run = { ...newRun('implement', 1_000), owner: 's' }
  const board: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  const answer = applyReport(board, VENTES, 2_000).text
  expect(answer).toMatch(/C declares the folder "pbi\/model\/tables", which covers A's "pbi\/model\/tables\/ventes\.tmdl"/)
  expect(answer).toMatch(/list the files the group really touches instead, unless it creates files in that folder/)
})

test('une ressource commune (une appli pilotée à l’écran) empêche le parallèle, sans fichier commun', () => {
  const board = boardWith({
    tickets: [
      { id: 'p1', name: 'Page' },
      { id: 'q1', name: 'Mesure' },
      { id: 'r1', name: 'Requête' },
    ],
    groups: [
      { id: 'P', name: 'Pages', tickets: ['p1'], files: ['pages'], resources: ['PowerBI Desktop'] },
      { id: 'Q', name: 'Mesures', tickets: ['q1'], files: ['tables'], resources: ['powerbi  desktop', 'PowerBI Desktop'] },
      { id: 'R', name: 'Requêtes', tickets: ['r1'], files: ['sql'] },
    ],
  })
  const plan = planOf(board)
  expect(plan.parallelBatch).toEqual(['P', 'R'])
  expect(viewOf(board, 'Q').group.resources).toEqual(['powerbi desktop'])
  expect(viewOf(board, 'Q').conflicts).toEqual([{ with: 'P', on: 'PowerBI Desktop' }])
  expect(plan.otherBatches).toEqual([['Q', 'R']])
})

const THREE = {
  tickets: [
    { id: 'p1', name: 'Un' },
    { id: 'q1', name: 'Deux' },
    { id: 'r1', name: 'Trois', files: ['a/x.ts'] },
  ],
  groups: [
    { id: 'P', name: 'Pe', tickets: ['p1'], files: ['a'] },
    { id: 'Q', name: 'Qu', tickets: ['q1'], files: ['b'] },
    { id: 'R', name: 'Er', tickets: ['r1'] },
  ],
}

test('un groupe confié à un worker : hors des lots, il retient ceux qui touchent ses fichiers', () => {
  const sent = startLinkedGroups(boardWith(THREE), ['P'], 3_000)!.board
  const plan = planOf(sent)
  expect(plan.delegated).toEqual(['P'])
  expect(plan.busy).toEqual([])
  expect(viewOf(sent, 'P').isDelegated).toBe(true)
  // R touche un fichier du dossier de P : il attend ; Q reste seul, donc pas de lot.
  expect(viewOf(sent, 'R').conflicts).toEqual([{ with: 'P', on: 'a' }])
  expect(plan.parallelBatch).toEqual([])
  // Déjà confié : pas une deuxième fois.
  expect(startLinkedGroups(sent, ['P'], 3_100)).toBeNull()

  // Deux groupes en attente de session : le titre dit lequel ; sans titre, on ne devine pas.
  const both = startLinkedGroups(sent, ['Q'], 3_200)!.board
  expect(linkGroupSession(both, 'Revue', 'local_x', 3_300)).toBeNull()
  const linked = linkGroupSession(both, 'Groupe Q · Qu', 'local_q', 3_300)!.board
  expect(activeRun(linked)!.groups!.find(g => g.id === 'Q')!.linked).toEqual({ at: 3_200, worktreeName: 'groupe-lot-Q', session: 'local_q' })
  // Le titre de la mission en tête peut nommer un autre groupe : seule compte la partie après « › ».
  const prefixed = linkGroupSession(both, 'Revue du groupe P › Groupe Q · Qu', 'local_q2', 3_300)!.board
  expect(activeRun(prefixed)!.groups!.find(g => g.id === 'Q')!.linked?.session).toBe('local_q2')
  expect(activeRun(prefixed)!.groups!.find(g => g.id === 'P')!.linked?.session).toBeUndefined()
  expect(linkGroupSession(both, 'Revue du groupe P › Bug · Erreur', 'local_b', 3_300)).toBeNull()
  // Plus qu'un groupe en attente : il prend la session suivante.
  const all = linkGroupSession(linked, 'Session', 'local_p', 3_400)!.board
  expect(activeRun(all)!.groups!.find(g => g.id === 'P')!.linked?.session).toBe('local_p')

  // Annuler : seulement avant le lancement.
  expect(cancelLinkedGroup(all, 'P', 3_500)).toBeNull()
  const undone = cancelLinkedGroup(both, 'P', 3_500)!.board
  expect(viewOf(undone, 'P').isDelegated).toBe(false)

  // Un plan renvoyé garde les workers ; « returned » rend le groupe.
  const resent = applyReport(all, { groups: THREE.groups }, 4_000).board
  expect(viewOf(resent, 'Q').isDelegated).toBe(true)
  const back = applyReport(resent, { set: [{ id: 'q1', status: 'done' }], returned: ['Q', 'Z'] }, 5_000)
  expect(activeRun(back.board)!.groups!.find(g => g.id === 'Q')!.linked).toBeUndefined()
  expect(back.text).toMatch(/returned: no group in a worker among Z/)
})

test('un continuesHere reçu est ignoré : aucun groupe ne se garde pour la discussion du découpage', () => {
  const board = boardWith({ ...VENTES, groups: VENTES.groups.map(g => (g.id === 'A' ? { ...g, continuesHere: true } : g)) }, 'session-de-decoupage')
  expect(viewOf(board, 'A').group).not.toHaveProperty('continuesHere')
  expect(viewOf(board, 'A').group).not.toHaveProperty('continuesIn')
})

test('une session déléguée n’ouvre ni ne reprend aucune mission, et n’écrit rien', () => {
  const main = boardWith(THREE, 'main')
  const runId = activeRun(main)!.id
  // Le worker lit le stockage : la mission y est actif dans le manager.
  const loaded = detachOnLoad({ ...main, session: 'main' }, 3_000, 'linked')
  // Une mission absent d'ici (session dans un worktree, qui a son propre fichier) : déléguée quand même.
  const away = applyReport(loaded, { delegate: 'inconnu' }, 3_100, { delegateTitle: 'Boutique' })
  expect(away.board.delegate).toEqual({ run: 'inconnu', at: 3_100, title: 'Boutique' })
  expect(away.text).toMatch(/works for the mission "Boutique".*not on this folder's dashboard/)
  expect(applyReport(loaded, { delegate: 'inconnu' }, 3_100).text).toMatch(/works for the mission "inconnu"/)
  const out = applyReport(loaded, { delegate: runId }, 3_100)
  expect(out.board.delegate).toEqual({ run: runId, at: 3_100 })
  expect(out.text).toMatch(/This discussion works for the mission "Lot", which stays in the manager/)
  const delegated = out.board
  // Ses skills ne touchent à rien, même longtemps après (pas de reprise d'une mission « abandonné »).
  expect(applySkill(delegated, 'mattpocock-skills:implement', { now: 99_000_000, isMain: true })).toBeNull()
  expect(applySkill(delegated, 'mattpocock-skills:code-review', { now: 99_000_000, isMain: true })).toBeNull()
  // Ses rapports non plus.
  const report = applyReport(delegated, { step: 'read', tickets: [{ id: 'x9', name: 'Nouveau' }] }, 3_200)
  expect(report.board).toBe(delegated)
  expect(report.text).toMatch(/relayed to the manager's dashboard on its own/)
  // Un projet qui suit ses tickets en fichiers : la réponse les nomme, pas seulement Asana.
  expect(report.text).toContain('ticket statuses from your ticket files or Asana updates (their « **Status:** » or « Statut : » line, completion)')
  expect(report.text).toContain("Only if a ticket's status changes without a ticket file or Asana update")
  expect(report.text).not.toMatch(/Do not call this tool again/)
  // Un `set` part au relais (écrit par l'enregistrement), jamais sur la mission.
  const relayed = applyReport(delegated, { set: [{ id: 'p1', status: 'done' }] }, 3_250)
  expect(relayed.board).toBe(delegated)
  expect(relayed.text).toMatch(/^Relayed to the manager's dashboard: 1 ticket status/)
  // Le groupe déclaré est gardé avec la délégation.
  expect(applyReport(loaded, { delegate: runId, group: 'P' }, 3_100).board.delegate).toEqual({ run: runId, at: 3_100, group: 'P' })
  // Propre à la discussion : gardé à la fusion, jamais repris du stockage.
  expect(mergeBoards(delegated, main).delegate).toEqual({ run: runId, at: 3_100 })
  expect(detachOnLoad(delegated, 3_300, 'other').delegate).toBeUndefined()
})

/**
 * L'envoi que dicte la procédure d'un worker de groupe (point 2 de sa section 2) quand la ligne `Status:` d'un
 * ticket s'écrit par une commande, ou chez un manager qui fait le lot lui-même : recopié tel quel
 * (`test_check_tickets.py` vérifie que la procédure le porte).
 */
const PROCEDURE_SET = '{"set": [{"id": "<id du ticket>", "status": "doing"}]}'

test('l’envoi « en cours » de la procédure, rejoué : relayé depuis un worker, appliqué chez un manager qui fait le lot', () => {
  const sent = (id: string) => JSON.parse(PROCEDURE_SET.replace('<id du ticket>', id))
  // Dans un worker : relayé au manager, la mission du worker inchangée.
  const main = boardWith(THREE, 'main')
  const runId = activeRun(main)!.id
  const delegated = applyReport(detachOnLoad({ ...main, session: 'main' }, 3_000, 'linked'), { delegate: runId, group: 'P' }, 3_100).board
  const relayed = applyReport(delegated, sent('p1'), 3_200)
  expect(relayed.board).toBe(delegated)
  expect(relayed.text).toMatch(/^Relayed to the manager's dashboard: 1 ticket status/)
  // Chez un manager qui fait le lot lui-même : le ticket passe en cours ; renvoyé, il le reste ; un id inconnu ne crée rien.
  const own = applyReport(main, sent('p1'), 3_200).board
  expect(activeRun(own)!.tickets.find(t => t.id === 'p1')!.status).toBe('doing')
  const again = applyReport(own, sent('p1'), 3_300).board
  expect(activeRun(again)!.tickets.find(t => t.id === 'p1')!.status).toBe('doing')
  const unknown = applyReport(own, sent('zz9'), 3_400).board
  expect(activeRun(unknown)!.tickets.map(t => t.id)).toEqual(activeRun(own)!.tickets.map(t => t.id))
})

test('une session déléguée garde l’adresse du manager et la rappelle à chaque réponse', () => {
  const main = boardWith(THREE, 'main')
  const runId = activeRun(main)!.id
  const loaded = detachOnLoad({ ...main, session: 'main' }, 3_000, 'linked')
  // Sans adresse : la réponse renvoie au nom et à la référence du brief, sans rien inventer.
  const bare = applyReport(loaded, { delegate: runId, group: 'P' }, 3_100)
  expect(bare.text).toMatch(/Reach the manager by the \[ref\] your brief gives/)
  // Avec l'adresse « <nom> [ref] » : gardée, et rappelée à la déclaration comme aux relais.
  const out = applyReport(loaded, { delegate: runId, group: 'P', main: 'Lot SC [05e2f6]' }, 3_100)
  expect(out.board.delegate).toEqual({ run: runId, at: 3_100, group: 'P', main: 'Lot SC [05e2f6]' })
  expect(out.text).toMatch(/Reach the manager, "Lot SC \[05e2f6\]"/)
  expect(out.text).toMatch(/call ListAgents, find the row whose \[ref\] is that one, and send to that row's "<name> \[ref\]" exactly as listed/)
  const relayed = applyReport(out.board, { set: [{ id: 'p1', status: 'done' }] }, 3_200)
  expect(relayed.board).toBe(out.board)
  // Aux relais, une seule ligne : le paragraphe ListAgents n'est que dans la réponse à delegate.
  expect(relayed.text).toContain('Nothing else of this call was recorded. The manager: "Lot SC [05e2f6]", reached by its [ref] in ListAgents, as the delegate answer says.')
  expect(relayed.text).not.toContain('call ListAgents, find the row')
})

// ─── Panneau ──────────────────────────────────────────────────────────────

/** Le moteur sous le plugin, avec un stockage en mémoire et une discussion « session-A ». */
const world = (on: any, opts: { repo: boolean }) => {
  const mem: Record<string, unknown> = {}
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: 'session-A' }))
  on('session.repo', () => ({ value: opts.repo ? { root: 'C:/proj', remote: null, internal: false, name: null } : null }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  // L'app répond au lancement d'un worker avec son id, tiré du groupe que le titre nomme.
  on('tool.call', { tool: START }, (_$: unknown, e: { title: string }) => ({
    result: { text: `Started session local_${/Groupe (\w+)/.exec(e.title)?.[1] ?? 'x'}42.` },
  }))
  const filled: string[] = []
  on('prompt.fill', (_$: unknown, e: { text: string }) => {
    filled.push(e.text)
    return { isFilled: true }
  })
  return { mem, filled }
}
const start = ($: any) => $.session.start({ cwd: '', surface: null, isInteractive: true })

test('sans git : les lots partent dans des workers ; raisons et autres lots affichés', { timeoutMs: 15000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 70_000_000 })
  memoryDisk(on)
  const { mem, filled } = world(on, { repo: false })
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...VENTES } as any)

  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await ui.find({ key: 'launch-parallel' })).toBeUndefined()
  expect(String((await ui.find({ key: 'launch-parallel-linked' }))?.props.label)).toMatch(/^⇉.A ∥ E en parallèle · workers$/)
  expect(await ui.find({ type: 'Text', text: /\/implement-spec/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^∦.A.:.tables$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Autres lots possibles :$/ })).toBeDefined()
  expect(String((await ui.find({ key: 'launch-parallel-linked-1' }))?.props.label)).toMatch(/^⇉.C ∥ E en parallèle · workers$/)
  expect(await ui.find({ key: 'launch-parallel-1' })).toBeUndefined()
  // Un groupe se fait dans un worker : ni « cette discussion », ni tickets prêts lancés ici.
  expect(await ui.find({ type: 'Text', text: /cette.discussion/ })).toBeUndefined()
  expect(await ui.find({ key: 'launch-ready-B' })).toBeUndefined()

  // Un autre lot, dans des workers : une session par groupe, la mission reste ici.
  await ui.press({ key: 'launch-parallel-linked-1' })
  const text = filled.at(-1)!
  expect(text).toMatch(/^Confie chacun de ces groupes à son worker, en parallèle, pour la mission « Boutique » : Groupe C \(Statut de commande\) : 1\) c1 — Statut de commande — Opus medium ∥ Groupe E \(Enquêtes\) : 1\) e1 — Enquête transporteur — Opus medium\./)
  expect(text).toMatch(/Puis lance une session par groupe, avec un titre qui commence par « Boutique · Groupe <id> · »/)
  for (const word of ['start_session', 'use_worktree', 'branch_name', "Dans l'app Desktop", 'Dans le CLI']) expect([word, text.includes(word)]).toEqual([word, false])
  expect(text).toMatch(/puis lance chaque session par le shell : claude --bg -n 'Boutique · Groupe <id> · <thème>' --effort <effort>/)
  // Plusieurs groupes : l'effort calculé se lit groupe par groupe.
  expect(text).toContain('Effort de chaque session (<effort>) : l’effort calculé, celui de la ligne de son groupe, sauf si un choix de conception reste à faire à son groupe (comment le dire au lancement : plus bas).')
  expect(text).toContain("Dis-moi en une ligne, pour chaque groupe, l'effort pris et, s'il s'écarte du calcul, pourquoi.")
  // Plus de question d'effort : xhigh vient de la ligne « Jugement » d'un ticket, Fable du seul bouton.
  expect(text).toContain('Pendant un ticket sensible, « Jugement : oui » ou « Design : oui », le mod de la session relève lui-même son effort')
  expect(text).toContain("Ne me pose aucune question sur l'effort.")
  expect(text).toContain('Tu ne prends jamais Fable seul : seul mon bouton « ↗ Fable », ou un rôle que j’ai réglé sur Fable, le donne, et tu ne le suggères que pour relancer un ticket qui bute après trois approches (section 11, « Ticket qui bute »).')
  expect(text).not.toContain('(Recommandé)')
  expect(text).not.toContain('si son effort est xhigh')
  expect(text).toContain('(sans -w : ce dossier n’a pas de git)')
  expect(text).toMatch(/, ce que font les autres sessions en même temps/)
  expect(text).toMatch(/suivre les sessions sans les attendre activement/)
  expect(await ui.find({ key: 'launch-group-C' })).toBeUndefined()
  expect(await ui.find({ key: 'launch-group-E' })).toBeUndefined()
  await ui.unmount()

  // Deux sessions lancées, dans un ordre quelconque : chacune va au groupe que son titre nomme.
  await $.tool.call({ tool: START, title: 'Groupe E · Enquêtes', prompt: 'x' } as any)
  await $.tool.call({ tool: START, title: 'Groupe C · Statut de commande', prompt: 'x' } as any)
  const answer = await $.tool.call({ tool: TOOL } as any)
  expect(JSON.stringify(answer)).not.toMatch(/works for the mission/)
  const ui2 = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await ui2.find({ type: 'Text', text: /C, E dans un worker/ })).toBeDefined()
  expect(await ui2.find({ type: 'Text', text: /worker.à.lancer/ })).toBeUndefined()
  await ui2.unmount()
  // Enregistré (l'écriture est différée de quelques secondes).
  for (let i = 0; i < 6; i++) await clock.advance(1000)
  const run = (mem[KEY] as Board).runs.find(r => r.title === 'Boutique')
  expect(run?.groups?.filter(g => g.linked).map(g => `${g.id}:${g.linked!.session}`)).toEqual(['C:local_C42', 'E:local_E42'])
})

test('dans un dépôt git aussi, chaque lot part dans des workers, jamais par /implement-spec', { timeoutMs: 15000 }, async ($, on) => {
  mock.clock(on, { now: 71_000_000 })
  memoryDisk(on)
  const { filled } = world(on, { repo: true })
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...VENTES } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await ui.find({ key: 'launch-parallel' })).toBeUndefined()
  expect(await ui.find({ key: 'launch-parallel-2' })).toBeUndefined()
  await ui.press({ key: 'launch-parallel-linked-2' })
  await ui.unmount()
  expect(filled.at(-1)).toMatch(/^Confie chacun de ces groupes à son worker, en parallèle, pour la mission « Boutique » : Groupe D \(Commandes\) : 1\) d1 — Délai de livraison — Opus medium ∥ Groupe E \(Enquêtes\)/)
})

test('le worker se déclare : son panneau le dit, ses skills ne lancent aucune mission', { timeoutMs: 15000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 72_000_000 })
  memoryDisk(on)
  const { mem } = world(on, { repo: false })
  // Le manager (B) a écrit sa mission, actif chez elle.
  const main = boardWith({ title: 'Boutique', ...VENTES }, 'session-B')
  mem[KEY] = main
  const runId = activeRun(main)!.id
  await start($)

  const answer = await $.tool.call({ tool: TOOL, delegate: runId } as any)
  expect(JSON.stringify(answer)).toMatch(/works for the mission/)
  // Le skill chargé ensuite n'ouvre rien : pas de consigne du tableau de bord ajoutée.
  const note = await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'brief' })
  expect(note.text).toBe('brief')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await ui.find({ type: 'Text', text: /Worker de la mission « Lot »/ })).toBeDefined()
  await ui.unmount()
  // Après l'écriture différée : toujours la seule mission du manager.
  await $.tool.call({ tool: TOOL, tickets: [{ id: 'x9', name: 'Nouveau' }] } as any)
  for (let i = 0; i < 6; i++) await clock.advance(1000)
  const stored = mem[KEY] as Board
  expect(stored.runs.map(r => r.id)).toEqual([runId])
  expect(stored.runs[0]!.tickets.some(t => t.id === 'x9')).toBe(false)
})

test('un ancien groupe « continue ici », repris ailleurs, n’a plus d’effet : il garde son worker', { timeoutMs: 15000 }, async ($, on) => {
  mock.clock(on, { now: 73_000_000 })
  memoryDisk(on)
  const { mem } = world(on, { repo: false })
  const elsewhere = boardWith({ title: 'Boutique', ...VENTES }, 'session-B')
  // Un fichier d'avant la 0.60.0, mis de côté dans la discussion de découpage : une autre peut le reprendre.
  const old = (g: any) => (g.id === 'A' ? { ...g, continuesHere: true, continuesIn: 'session-B' } : g)
  mem[KEY] = { ...elsewhere, runs: elsewhere.runs.map(r => ({ ...r, status: 'paused', owner: undefined, groups: r.groups?.map(old) })) }
  await start($)
  await $.tool.call({ tool: TOOL, resume: activeRun(elsewhere)!.id } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await ui.find({ type: 'Text', text: /discussion.de.découpage|cette.discussion/ })).toBeUndefined()
  expect(await ui.find({ key: 'launch-linked-A' })).toBeDefined()
  await ui.unmount()
})

// ─── Workers lancés par le CLI (claude --bg) ──────────────────────

test('claude --bg : l’id et le titre affichés sont relevés, seulement pour un vrai lancement', () => {
  const out = 'Starting background service…\nbackgrounded · 60481870 · Groupe A · Synchro\r\n  claude agents             list sessions\n  claude attach 60481870    open in this terminal\n'
  expect(backgroundLaunches('claude --bg -n "Groupe A · Synchro" -w groupe-a "$(cat /tmp/brief-a.txt)"', out)).toEqual([{ id: '60481870', title: 'Groupe A · Synchro' }])
  // Deux lancements dans une commande ; un point médian déformé par la page de code.
  const two = 'backgrounded · 60481870 · Groupe A · Synchro\nbackgrounded Â· 4c9ac344 Â· Groupe B · Règles\n'
  expect(backgroundLaunches('claude --background -n "Groupe A · Synchro" "a" && claude.exe --bg -n "Groupe B · Règles" "b"', two)).toEqual([
    { id: '60481870', title: 'Groupe A · Synchro' },
    { id: '4c9ac344', title: 'Groupe B · Règles' },
  ])
  // Une sortie relue (grep, cat) ou une commande qui ne fait que citer claude --bg : rien.
  expect(backgroundLaunches('grep backgrounded journal.txt', out)).toEqual([])
  expect(backgroundLaunches('echo "claude --bg"', out)).toEqual([])
  expect(backgroundLaunches('claude agents --json', out)).toEqual([])
})

test('dans le CLI : la session lancée par claude --bg va au groupe que son titre nomme, et « Annuler » disparaît', async ($, on) => {
  const clock = mock.clock(on, { now: 74_000_000 })
  memoryDisk(on)
  const { mem, filled } = world(on, { repo: true })
  // Le shell répond comme claude --bg : une ligne par session lancée.
  on('tool.call', { tool: 'Bash' }, (_$: unknown, e: { command: string }) => ({
    result: { stdout: `backgrounded · 9f3e21aa · ${/-n "([^"]+)"/.exec(e.command)?.[1] ?? ''}\n  claude attach 9f3e21aa    open in this terminal\n` },
  }))
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...VENTES } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-linked-E' })
  // Dans un dépôt git, la session du CLI a son worktree (sa branche va au compte rendu : la procédure).
  expect(filled.at(-1)).toContain(`claude --bg -n 'Boutique · Groupe <id> · <thème>' --effort <effort> -w 'groupe-boutique-<id>' (un worktree à elle) "<prompt>"`)
  expect(filled.at(-1)).toContain('que son dossier est un dépôt git')
  expect(await ui.find({ key: 'group-linked-cancel-E' })).toBeDefined()
  await ui.unmount()

  // Une commande qui n'est pas un lancement ne relie rien ; le lancement, si.
  await $.tool.call({ tool: 'Bash', command: 'claude agents --json -n "Groupe E · Enquêtes"' } as any)
  let ui2 = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  expect(await ui2.find({ key: 'group-linked-cancel-E' })).toBeDefined()
  await ui2.unmount()
  await $.tool.call({ tool: 'Bash', command: 'claude --bg -n "Boutique › Groupe E · Enquêtes" -w groupe-e "$(cat /tmp/brief-e.txt)"' } as any)
  ui2 = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  expect(await ui2.find({ key: 'group-linked-cancel-E' })).toBeUndefined()
  expect(await ui2.find({ type: 'Text', text: /E dans un worker/ })).toBeDefined()
  await ui2.unmount()
  for (let i = 0; i < 6; i++) await clock.advance(1000)
  const run = (mem[KEY] as Board).runs.find(r => r.title === 'Boutique')
  expect(run?.groups?.find(g => g.id === 'E')?.linked?.session).toBe('9f3e21aa')
})

test('le titre d’un worker commence par le titre de la mission, raccourci et sans guillemets', async ($, on) => {
  mock.clock(on, { now: 74_000_000 })
  memoryDisk(on)
  const { filled } = world(on, { repo: true })
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Tickets lots, espace privé, "prompts" et $variantes', ...VENTES } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-linked-E' })
  await ui.unmount()
  expect(filled.at(-1)).toContain('avec un titre qui commence par « Tickets lots, espace privé… · Groupe <id> · »')
  expect(filled.at(-1)).toContain("claude --bg -n 'Tickets lots, espace privé… · Groupe <id> · <thème>' --effort <effort> -w 'groupe-tickets-lots-espace-<id>'")
  // Avec git, la procédure s'applique sans sa section « Sans git » (périmètres et points fixes : la procédure).
  expect(filled.at(-1)).toContain('que son dossier est un dépôt git')
  expect(filled.at(-1)).not.toMatch(/copie|section 9/)
})

test('la commande du CLI cite pour le shell le titre et le worktree, apostrophe comprise', async ($, on) => {
  mock.clock(on, { now: 74_000_000 })
  memoryDisk(on)
  const { filled } = world(on, { repo: true })
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: "L'atelier", ...VENTES } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-linked-E' })
  await ui.unmount()
  expect(filled.at(-1)).toContain(`claude --bg -n 'L'\\''atelier · Groupe <id> · <thème>' --effort <effort> -w 'groupe-l-atelier-<id>' (un worktree à elle)`)
  // Le thème que Claude met à la place de <thème> peut porter une apostrophe : la consigne dit comment l'écrire.
  expect(filled.at(-1)).toContain(`"<prompt>" (une apostrophe du titre s'écrit '\\'')`)
  // Plus de texte pour l'app : le nom du worktree n'est que dans la commande.
  expect(filled.at(-1)).not.toContain('branch_name')
})

test('un worker dans un worktree se déclare quand même : le titre vient du board du dépôt principal', async ($, on) => {
  mock.clock(on, { now: 75_000_000 })
  const { mem } = world(on, { repo: true })
  // Sa racine est celle du worktree ; la mission vit dans le board du dépôt principal, dans `$.store` : le fichier
  // commun absent, absence que confirme la liste de son dossier (sans elle, ce fichier serait illisible).
  on('session.root', () => ({ value: 'C:/proj/.claude/worktrees/groupe-e' }))
  memoryDisk(on)
  on('fs.list', () => ({ value: [] }) as any)
  const main = { ...boardWith({ title: 'Boutique', ...VENTES }, 'session-B'), root: 'C:/proj' }
  mem['board:c:/proj'] = main
  const runId = activeRun(main)!.id
  await start($)

  const answer = JSON.stringify(await $.tool.call({ tool: TOOL, delegate: runId } as any))
  expect(answer).toMatch(/works for the mission \\"Lot\\"/)
  expect(answer).toMatch(/not on this folder's dashboard/)
  // Ses skills n'ouvrent aucune mission dans le board du worktree.
  const note = await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'brief' })
  expect(note.text).toBe('brief')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await ui.find({ type: 'Text', text: /Worker de la mission « Lot »/ })).toBeDefined()
  await ui.unmount()
  // Le board du dépôt principal n'a pas été touché.
  expect(mem['board:c:/proj']).toEqual(main)
})

test('claude --bg après un brief écrit par heredoc : les apostrophes du brief ne cachent pas le lancement', () => {
  // La forme réelle du lancement : le brief en heredoc, du français plein d'apostrophes, puis claude --bg.
  const command = [
    'F=$(mktemp -t groupeA).md; cat > "$F" <<\'EOF\'',
    "## Contexte",
    "Lis d'abord `CLAUDE.md` ; puis lance /implement dans l'ordre && rends compte.",
    'EOF',
    'cd /Users/x/projet && claude --bg -n "Groupe A · File d\'attente" -w groupe-A --permission-mode auto "$(cat "$F")" 2>&1 | tail -5',
  ].join('\n')
  const out = "backgrounded · 9f3f6a75 · Groupe A · File d'attente\n  claude attach 9f3f6a75    open in this terminal\n"
  expect(backgroundLaunches(command, out)).toEqual([{ id: '9f3f6a75', title: "Groupe A · File d'attente" }])
  // Un heredoc qui ne fait que citer claude --bg n'est pas un lancement.
  expect(backgroundLaunches("cat > brief.md <<EOF\nclaude --bg -n \"Groupe A\" \"x\"\nEOF", out)).toEqual([])
})

test('un push avant l’implémentation ne la ferme pas : confier un groupe, ou lancer /implement, y revient', () => {
  const ticketed = (() => {
    let b: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [] }
    b = applySkill(b, 'mattpocock-skills:to-tickets', { now: 1_000, isMain: true })!.board
    b = applyReport(b, { title: 'Lot', ...VENTES }, 2_000).board
    return applyReport(b, { complete: true }, 3_000).board
  })()
  // /project:push des documents du découpage : la livraison passe devant l'implémentation.
  const pushed = applySkill(ticketed, 'project:push', { now: 4_000, isMain: true })!.board
  expect(currentPhase(activeRun(pushed)!).skill).toBe('project:version')

  // Confier un groupe : la phase Implémentation reprend, la livraison redevient à faire.
  const sent = startLinkedGroups(pushed, ['E'], 5_000)!.board
  const run = activeRun(sent)!
  expect(currentPhase(run)).toMatchObject({ skill: 'implement', status: 'active' })
  expect(run.phases.find(p => p.skill === 'project:version')!.status).toBe('pending')
  expect(viewOf(sent, 'E').isDelegated).toBe(true)

  // Lancer /implement ici : la même mission revient à l'implémentation, aucun autre n'est ouvert.
  const local = applySkill(pushed, 'mattpocock-skills:implement', { now: 5_000, isMain: true })!.board
  expect(local.runs.map(r => r.id)).toEqual([activeRun(pushed)!.id])
  expect(currentPhase(activeRun(local)!)).toMatchObject({ skill: 'implement', status: 'active' })

  // Sans push intercalé, confier un groupe ouvre aussi l'implémentation après le découpage.
  const direct = activeRun(startLinkedGroups(ticketed, ['E'], 5_000)!.board)!
  expect(currentPhase(direct)).toMatchObject({ skill: 'implement', status: 'active' })
})

test('dans le worker, le bandeau dit pour quelle mission elle travaille, pas « Aucun workflow »', async ($, on) => {
  mock.clock(on, { now: 76_000_000 })
  memoryDisk(on)
  const { mem } = world(on, { repo: false })
  const main = boardWith({ title: 'Boutique', ...VENTES }, 'session-B')
  mem[KEY] = main
  await start($)
  await $.tool.call({ tool: TOOL, delegate: activeRun(main)!.id } as any)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
    expect(await ui.find({ type: 'Text', text: /Aucune.mission/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /↗.Worker/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /« Lot »/ })).toBeDefined()
    expect(await ui.find({ key: 'band-resume' })).toBeUndefined()
    await ui.unmount()
  }
})

// ─── Relais : l'avancement d'un worker, affiché dans le manager ──────

const ASANA = 'mcp__claude_ai_Asana__update_tasks'

test('le worker relaie ses tickets (Asana, set), ses commits et ses tests, sans toucher à la mission', async ($, on) => {
  emptyDisk(on)
  const clock = mock.clock(on, { now: 77_000_000 })
  const { mem } = world(on, { repo: false })
  on('tool.call', { tool: ASANA }, () => ({ result: { text: '{"data":[]}' } }))
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: '[main 1a2b3c4] Add the bench\n 3 passed\n' } }))
  const main = boardWith({ title: 'Boutique', ...VENTES }, 'session-B')
  mem[KEY] = main
  const runId = activeRun(main)!.id
  await start($)
  await $.tool.call({ tool: TOOL, delegate: runId, group: 'E' } as any)
  await $.tool.call({ tool: ASANA, tasks: [{ task: 'e1', notes: 'Statut : en cours\nContexte : …' }] } as any)
  await $.tool.call({ tool: 'Bash', command: 'git commit -m "Add the bench" && pytest' } as any)
  await clock.advance(1000)
  await $.tool.call({ tool: ASANA, tasks: [{ task: 'e1', completed: true }] } as any)
  await $.tool.call({ tool: TOOL, set: [{ id: 'e1', status: 'done' }], note: 'Banc prêt' } as any)
  // L'entrée de la session, dans sa clé à elle (un fichier par worker).
  const entry = (mem[`relay:${runId}:session-A`] as any).entry
  expect(entry).toMatchObject({ group: 'E', commits: 1, lastCommit: 'Add the bench', test: { ok: true } })
  expect(entry.tickets.e1.status).toBe('done')
  expect(entry.last).toMatchObject({ kind: 'note', text: 'Banc prêt' })
  // La revue d'un ticket (/mattpocock-skills:code-review) ne compte pas ; les revues du groupe, que la session lance elle-même, si.
  await $.skill.prompt({ skill: 'mattpocock-skills:code-review', text: 'x' })
  expect((mem[`relay:${runId}:session-A`] as any).entry.reviewedAt).toBeUndefined()
  // La passe « bogues » d'un ticket encore en cours non plus : ce n'est pas la revue du groupe.
  await $.tool.call({ tool: ASANA, tasks: [{ task: 'e1', notes: 'Statut : en cours\nContexte : …' }] } as any)
  await $.skill.prompt({ skill: 'code-review', text: 'x' })
  expect((mem[`relay:${runId}:session-A`] as any).entry.reviewedAt).toBeUndefined()
  expect((mem[`relay:${runId}:session-A`] as any).entry.last).toMatchObject({ kind: 'review', text: 'passe « bogues » du ticket' })
  await $.tool.call({ tool: ASANA, tasks: [{ task: 'e1', completed: true }] } as any)
  expect((mem[`relay:${runId}:session-A`] as any).entry.reviewedAt).toBeUndefined()
  await $.skill.prompt({ skill: 'code-review', text: 'x' })
  await $.skill.prompt({ skill: 'security-review', text: 'x' })
  const reviewed = (mem[`relay:${runId}:session-A`] as any).entry
  expect(reviewed.reviewedAt).toBeDefined()
  expect(reviewed.securedAt).toBeDefined()
  expect(reviewed.last).toMatchObject({ kind: 'review', text: 'revue /security-review' })
  // La mission du manager n'a pas bougé.
  for (let i = 0; i < 6; i++) await clock.advance(1000)
  const stored = mem[KEY] as Board
  expect(stored.runs.find(r => r.id === runId)!.tickets.find(t => t.id === 'e1')!.status).toBe('todo')
})

test('le worker relaie aussi les statuts de ses tickets en fichiers locaux (Edit, Write, Bash)', async ($, on) => {
  emptyDisk(on)
  mock.clock(on, { now: 77_500_000 })
  const { mem } = world(on, { repo: false })
  const files: Record<string, string> = {}
  on('fs.read', (_$: unknown, e: any) => {
    const hit = Object.entries(files).find(([end]) => String(e.path).replace(/\\/g, '/').endsWith(end))
    if (!hit) throw new Error(`ENOENT ${e.path}`)
    return { value: hit[1] } as any
  })
  // Les faux outils écrivent le fichier comme le vrai (`write`) : seul un changement de sa ligne de statut se relaie.
  const write: { next?: [string, string] } = {}
  for (const tool of ['Edit', 'Write', 'Bash'])
    on('tool.call', { tool: tool as any }, () => {
      if (write.next) files[write.next[0]] = write.next[1]
      write.next = undefined
      return { result: { text: 'ok', stdout: '' } }
    })
  const main = boardWith({ title: 'Boutique', ...VENTES }, 'session-B')
  mem[KEY] = main
  const runId = activeRun(main)!.id
  await start($)
  await $.tool.call({ tool: TOOL, delegate: runId, group: 'E' } as any)
  const entry = () => (mem[`relay:${runId}:session-A`] as any).entry
  // Une revue lancée avant tout ticket (passe « bogues » prise pour la revue du groupe) ...
  await $.skill.prompt({ skill: 'code-review', text: 'x' })
  expect(entry().reviewedAt).toBeDefined()
  // ... ne compte plus dès qu'un ticket passe « en cours » : le groupe n'était pas relu.
  files['travail/lot/issues/01-banc.md'] = '# 01: Banc\n\n**Status:** ready-for-agent\n\n- [ ] Critère\n'
  write.next = ['travail/lot/issues/01-banc.md', '# 01: Banc\n\n**Status:** en cours\n\n- [ ] Critère\n']
  await $.tool.call({ tool: 'Edit', file_path: '/w/travail/lot/issues/01-banc.md', old_string: 'ready-for-agent', new_string: 'en cours' } as any)
  expect(entry().tickets['01'].status).toBe('doing')
  expect(entry().reviewedAt).toBeUndefined()
  // Un `sed` sur le fichier du ticket compte aussi.
  write.next = ['travail/lot/issues/01-banc.md', '# 01: Banc\n\n**Status:** fait (1a2b3c4)\n']
  await $.tool.call({ tool: 'Bash', command: "sed -i '' 's/en cours/fait (1a2b3c4)/' travail/lot/issues/01-banc.md" } as any)
  expect(entry().tickets['01'].status).toBe('done')
  // Write, et la ligne à la française ; « en attente (porteur) » reste « en cours ».
  await $.tool.call({ tool: 'Write', file_path: '/w/travail/lot/issues/02-export.md', content: '# 02: Export\n\nStatut : en attente (porteur)\n' } as any)
  expect(entry().tickets['02'].status).toBe('doing')
  // Un fichier hors d'un dossier de tickets n'est pas un ticket.
  files['README.md'] = '**Status:** à faire\n'
  write.next = ['README.md', '**Status:** fait\n']
  await $.tool.call({ tool: 'Edit', file_path: '/w/README.md', old_string: 'a', new_string: 'b' } as any)
  expect(Object.keys(entry().tickets).sort()).toEqual(['01', '02'])
})

test('le manager montre l’avancement relayé : compteurs, tickets faits, bandeau et état, sans l’écrire dans la mission', async ($, on) => {
  const clock = mock.clock(on, { now: 78_000_000 })
  memoryDisk(on)
  const { mem } = world(on, { repo: false })
  on('tool.call', { tool: 'Bash' }, (_$: unknown, e: { command: string }) => ({
    result: { stdout: `backgrounded · 9f3e21aa · ${/-n "([^"]+)"/.exec(e.command)?.[1] ?? ''}\n` },
  }))
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...VENTES } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-linked-A' })
  await ui.unmount()
  await $.tool.call({ tool: 'Bash', command: 'claude --bg -n "Boutique › Groupe A · Synchro" "$(cat /tmp/brief-a.txt)"' } as any)
  for (let i = 0; i < 2; i++) await clock.advance(1000)
  const runId = (mem[KEY] as Board).runs.find(r => r.title === 'Boutique')!.id
  // Le worker a relayé : a1 fait, a2 en cours.
  let relay = applyRelay(undefined, runId, 'fille', { kind: 'start', group: 'A' }, 78_001_500)!
  relay = applyRelay(relay, runId, 'fille', { kind: 'tickets', changes: [{ id: 'a1', status: 'done' }, { id: 'a2', status: 'doing' }] }, 78_001_600)!
  mem[`relay:${runId}`] = relay
  for (let i = 0; i < 6; i++) await clock.advance(1000)
  let pane = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  // Compteurs en direct : 1/7 en haut, 1/2 pour A ; l'état dit que la session travaille.
  expect(await pane.find({ type: 'Text', text: /^1\/7/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: '1/2' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: 'Worker au travail' })).toBeDefined()
  // Confié : ni « cette discussion », ni la ligne d'avancement en double ; fait = coche et titre grisé, sans libellé.
  expect(await pane.find({ type: 'Text', text: /cette discussion/ })).toBeUndefined()
  expect(await pane.find({ type: 'Text', text: /il y a/ })).toBeUndefined()
  expect(await pane.find({ type: 'Text', text: /✓.fait|fait ↗|à vérifier/ })).toBeUndefined()
  expect(await pane.find({ type: 'Text', text: 'Séparer la synchro' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /en cours ↗/ })).toBeDefined()
  await pane.unmount()
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(await band.find({ type: 'Text', text: /↗A.1\/2/ })).toBeDefined()
  await band.unmount()
  // La session s'arrête avec un ticket ouvert : l'en-tête du groupe passe en ambre.
  mem[`relay:${runId}`] = applyRelay(relay, runId, 'fille', { kind: 'end' }, 78_009_000)!
  for (let i = 0; i < 6; i++) await clock.advance(1000)
  pane = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  expect(await pane.find({ type: 'Text', text: /worker terminé il y a/ })).toBeDefined()
  await pane.unmount()
  // La mission enregistré n'a pas bougé.
  const stored = (mem[KEY] as Board).runs.find(r => r.id === runId)!
  expect(stored.tickets.filter(t => t.id === 'a1' || t.id === 'a2').map(t => t.status)).toEqual(['todo', 'todo'])
})

test('un ticket relayé fait lève ses dépendances dans son groupe, pas dans les autres (autre branche)', () => {
  const sent = startLinkedGroups(boardWith(VENTES), ['A', 'C'], 5_000)!.board
  const run = activeRun(sent)!
  let relay = applyRelay(undefined, run.id, 'fa', { kind: 'start', group: 'A' }, 5_500)!
  relay = applyRelay(relay, run.id, 'fa', { kind: 'tickets', changes: [{ id: 'a1', status: 'done' }] }, 5_600)!
  relay = applyRelay(relay, run.id, 'fc', { kind: 'start', group: 'C' }, 5_500)!
  relay = applyRelay(relay, run.id, 'fc', { kind: 'tickets', changes: [{ id: 'c1', status: 'done' }] }, 5_600)!
  const shown = withRelay(run, relay)
  const ticket = (id: string) => shown.tickets.find(t => t.id === id)!
  expect(openBlockers(shown, ticket('a2'))).toEqual([])
  expect(openBlockers(shown, ticket('b2'))).toEqual(['c1'])
  expect(countTickets(shown.tickets).done).toBe(2)
  // Tous les tickets de C relayés faits : C reste confié, pas fini, tant qu'il n'est pas rendu.
  const c = groupPlan(shown)!.groups.find(g => g.group.id === 'C')!
  expect(c.isDelegated).toBe(true)
  expect(c.state).not.toBe('done')
  // La mission lui-même ne bouge pas.
  expect(run.tickets.find(t => t.id === 'a1')!.status).toBe('todo')
  expect(withRelay(run, null)).toBe(run)
})

test('un choix fait sans la personne dans un worker se relit tout de suite ici, puis s’enregistre au retour du groupe', () => {
  const sent = startLinkedGroups(boardWith(VENTES), ['A', 'C'], 5_000)!.board
  const run = activeRun(sent)!
  // Le worker l'envoie : il part au relais, pas sur la mission.
  const delegated = applyReport(sent, { delegate: run.id, group: 'A' }, 5_100).board
  const told = applyReport(delegated, { decided: [{ what: 'Cache en mémoire', why: 'plus simple' }] }, 5_200)
  expect(told.board).toBe(delegated)
  expect(told.text).toMatch(/^Relayed to the manager's dashboard: 1 choice\(s\) made without the user/)
  let relay = applyRelay(undefined, run.id, 'fa', { kind: 'start', group: 'A' }, 5_500)!
  relay = applyRelay(relay, run.id, 'fa', { kind: 'decided', items: [{ what: 'Cache en mémoire', why: 'plus simple' }] }, 5_600)!
  // Le même choix renvoyé ne change rien.
  expect(applyRelay(relay, run.id, 'fa', { kind: 'decided', items: [{ what: 'Cache en mémoire' }] }, 5_700)).toBeNull()
  expect(relay.sessions['fa']!.last).toMatchObject({ kind: 'decided', text: 'décidé sans toi : Cache en mémoire' })
  // Ici, le tableau de bord le montre à relire, marqué de son groupe, sans l'enregistrer.
  const shown = withRelay(run, relay)
  expect(shown.decided).toEqual([{ at: 5_600, what: 'Cache en mémoire', why: 'plus simple', relayedFrom: 'A' }])
  expect(run.decided).toBeUndefined()
  // « Relu » l'enregistre relu : il ne revient plus.
  const seen = markDecisionsSeen(sent, 6_000, relay)!.board
  expect(activeRun(seen)!.decided).toEqual([{ at: 5_600, what: 'Cache en mémoire', why: 'plus simple', seenAt: 6_000 }])
  expect(withRelay(activeRun(seen)!, relay).decided).toHaveLength(1)
  // Sans « Relu », le retour du groupe l'enregistre, à relire.
  const back = applyReport(sent, { returned: ['A'] }, 7_000, { relay }).board
  expect(activeRun(back)!.decided).toEqual([{ at: 5_600, what: 'Cache en mémoire', why: 'plus simple' }])
  expect(activeRun(back)!.log.some(l => l.text === 'Décidé sans toi (groupe A) : Cache en mémoire')).toBe(true)
  // Un choix relayé pour un autre groupe que celui rendu attend son propre retour.
  relay = applyRelay(relay, run.id, 'fc', { kind: 'start', group: 'C' }, 5_500)!
  relay = applyRelay(relay, run.id, 'fc', { kind: 'decided', items: [{ what: 'Pas de pagination' }] }, 5_800)!
  const backA = activeRun(applyReport(sent, { returned: ['A'] }, 7_000, { relay }).board)!
  expect(backA.decided!.map(d => d.what)).toEqual(['Cache en mémoire'])
  expect(withRelay(backA, relay).decided!.map(d => d.what)).toEqual(['Cache en mémoire', 'Pas de pagination'])
})

test('tous les tickets faits, dont ceux relayés par un worker : ni compte rendu ni livraison avant le retour du groupe', () => {
  const others = VENTES.tickets.filter(t => t.id !== 'e1').map(t => ({ id: t.id, status: 'done' }))
  // Les autres groupes sont faits et relus : seul E, chez son worker, retient la livraison.
  const done = applyReport(applyReport(boardWith(VENTES), { set: others }, 4_000).board, { reviewed: ['A', 'B', 'C', 'D'] }, 4_100).board
  const sent = startLinkedGroups(done, ['E'], 5_000)!.board
  const run = activeRun(sent)!
  let relay = applyRelay(undefined, run.id, 'fe', { kind: 'start', group: 'E' }, 5_500)!
  relay = applyRelay(relay, run.id, 'fe', { kind: 'tickets', changes: [{ id: 'e1', status: 'done' }] }, 5_600)!
  const shown = withRelay(run, relay)
  expect(countTickets(shown.tickets).done).toBe(VENTES.tickets.length)
  const next = suggestionsFor(shown)
  for (const skill of ['compte-rendu', 'project:version', 'project:pr']) expect([next.primary, ...next.others]).not.toContain(skill)
  expect(groupPlan(shown)!.groups.find(g => g.group.id === 'E')!.state).not.toBe('done')
})

/** Les ventes, le groupe E à deux tickets : un groupe d'un seul ticket n'a pas de revue du groupe, et ces tests portent sur elle. */
const VENTES_E2 = {
  tickets: [...VENTES.tickets, { id: 'e2', name: 'Enquête relances', files: ['travail/sql'] }],
  groups: VENTES.groups.map(g => (g.id === 'E' ? { ...g, tickets: ['e1', 'e2'] } : g)),
}

test('un groupe rendu par son worker garde les revues qu’elle a relayées ; sans elles, il reste à relire', () => {
  const sent = startLinkedGroups(boardWith(VENTES_E2), ['E'], 5_000)!.board
  const runId = activeRun(sent)!.id
  let relay = applyRelay(undefined, runId, 'fille', { kind: 'start', group: 'E' }, 5_500)!
  relay = applyRelay(relay, runId, 'fille', { kind: 'review' }, 6_000)!
  relay = applyRelay(relay, runId, 'fille', { kind: 'security' }, 6_500)!
  const back = { set: [{ id: 'e1', status: 'done' }, { id: 'e2', status: 'done' }], returned: ['E'] }
  const done = applyReport(sent, back, 7_000, { relay }).board
  const group = activeRun(done)!.groups!.find(g => g.id === 'E')!
  expect(group.linked).toBeUndefined()
  expect(group.delegated).toEqual({ at: 5_000, worktreeName: 'groupe-lot-E' })
  expect(group.reviewedAt).toBe(6_000)
  expect(group.security?.ranAt).toBe(6_500)
  expect(activeRun(done)!.log.some(l => /Revue du groupe faite dans son worker : E/.test(l.text))).toBe(true)
  // Sans revue relayée, ou le relais d'une autre mission : le groupe attend sa revue, comme avant.
  expect(applyReport(sent, back, 7_000, { relay }).text).not.toMatch(/without a \/code-review/)
  for (const other of [undefined, { ...relay, run: 'autre' }]) {
    const out = applyReport(sent, back, 7_000, { relay: other })
    expect(out.text).toMatch(/returned without a \/code-review relayed by its worker: E/)
    const g = activeRun(out.board)!.groups!.find(x => x.id === 'E')!
    expect(g.reviewedAt).toBeUndefined()
    expect(g.security).toBeUndefined()
  }
})

test('un groupe rendu sans revue : « Revue du groupe · worker » la demande à sa session, puis "reviewed" le marque relu', async ($, on) => {
  const clock = mock.clock(on, { now: 79_000_000 })
  memoryDisk(on)
  const { mem, filled } = world(on, { repo: true })
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...VENTES_E2 } as any)
  let ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-linked-E' })
  await ui.unmount()
  const back = (await $.tool.call({ tool: TOOL, set: [{ id: 'e1', status: 'done' }, { id: 'e2', status: 'done' }], returned: ['E'] } as any)) as any
  expect(JSON.stringify(back)).toMatch(/returned without a \/code-review relayed by its worker: E/)
  ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  // Sa branche est fusionnée ici : pas de /code-review dans cette discussion, la demande va à la session.
  expect(await ui.find({ key: 'review-group-E' })).toBeUndefined()
  // La carte « Ensuite » ne propose pas non plus /code-review ici.
  for (let i = 0; i < 6; i++) await clock.advance(1000)
  const suggested = suggestionsFor((mem[KEY] as Board).runs.find(r => r.title === 'Boutique')!)
  expect([suggested.primary, ...suggested.others]).not.toContain('final-review')
  await ui.press({ key: 'review-linked-E' })
  await ui.unmount()
  const text = filled.at(-1)!
  expect(text).toMatch(/^Fais faire la revue du groupe E \(Enquêtes\) de la mission « Boutique » par son worker/)
  expect(text).toContain("« Boutique · Groupe E · » (ancien titre : « Boutique > Groupe E · », « › » ou « ' » pour « > ») ou « Groupe E · »")
  // La branche par défaut du distant n'est pas mesurée ici : la demande la nomme, sans commande (une
  // branche en forme entre dans « git merge --ff-only », valeurs-relues.test.ts).
  expect(text).toContain('1) remettre sa branche au niveau de la branche principale par une avance rapide, pour que les correctifs portent sur le code actuel ;')
  // Aucune branche principale dans une commande ; seule la fusion du manager, en avance rapide, nomme la branche du groupe.
  expect(text).not.toMatch(/git merge --ff-only (?!<branche du groupe>)/)
  // La fusion passe par le script de fusion du plugin installé, que le mod chargé connaît (`mergeMovedText` de closing.ts).
  expect(text).toContain("Au compte rendu : vérifier son travail, fusionner sa branche (par le script de fusion, depuis le clone principal, lancé d’emblée en arrière-plan, sous Monitor : node '")
  // e1 ne dit pas s'il touche une zone sensible : dans le doute, le groupe est sensible, sa revue part sans --fix.
  expect(text).toContain('2) lancer elle-même la revue, par l\'outil Skill, sans spécialiste qui l\'enveloppe : /code-review tourne en exécution dérivée de celui qui la lance, à l\'effort de son niveau (si cette session ne tourne pas sur la famille opus (le modèle que nomme son prompt système), ou si son mod envoie ses requêtes sur un modèle d\'une autre famille que celle-là (une note de flow-board, « tes requêtes partent sur … », ou la réponse à son appel « delegate » le nomme ; un effort seul changé ne compte pas), elle confie cette revue à un spécialiste relecteur (outil Agent, type general-purpose, modèle opus, effort high, passés explicitement), qui la lance lui-même ; le relecteur à qui elle est confiée la fait lui-même, sans la confier à nouveau ; une session qui doit la confier et ne peut pas lancer de spécialiste s\'arrête et le dit, sans relire sur un autre modèle ; règle des revues, config/rules/agents.md et son détail config/reference/revues.md, une fois installés) ; la revue est /code-review high (outil Skill « code-review », arguments « high <plage> consignes : <chemin> ») sur les seuls commits du groupe')
  expect(text).not.toContain('high --fix')
  // Dit hors zone sensible, le groupe garde --fix.
  await $.tool.call({ tool: TOOL, tickets: [{ id: 'e1', name: 'Enquête transporteur', status: 'done', sensitive: false, logic: true }, { id: 'e2', name: 'Enquête relances', status: 'done', sensitive: false, logic: true }] } as any)
  ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'review-linked-E' })
  await ui.unmount()
  expect(filled.at(-1)!).toContain('la revue est /code-review high --fix (outil Skill « code-review », arguments « high --fix <plage> consignes : <chemin> »)')
  expect(text).toContain('3) au retour de la revue, relire le diff de ses correctifs, relancer les contrôles du projet, suite complète comprise, et commiter ;')
  // La consigne des relecteurs : celle de la procédure des sessions de groupe, citée par son chemin.
  expect(text).toMatch(/en lui donnant la liste des choix déjà déclarés dans \{"decided": …\} de l'outil flow \(ceux que tu connais, ceux de la session compris\), à ne pas défaire par préférence, en signalant tout cas où l.un d.eux produit un défaut, avec son scénario et la consigne des relecteurs \(section 7 de la procédure des workers de groupe, \S*reference\/procedure-groupe\.md\), par son fichier de consignes, et en lui demandant de se concentrer sur les interactions entre les tickets/)
  // La sécurité par un spécialiste relecteur limité aux commits du groupe, jamais /security-review.
  expect(text).toMatch(/4\) juger si une revue de sécurité vaut la peine .* la confier à un spécialiste relecteur \(outil Agent, type general-purpose, description « Sécurité · groupe <lettre> », modèle opus, effort high, en une seule passe : il cherche et vérifie lui-même, sans lancer d'agent\), en lecture seule, avec pour seul périmètre les commits du groupe/)
  expect(text).not.toMatch(/sécurité[^;]*effort xhigh\)/)
  expect(text).toContain('{"reviewed": ["E"]}')
  expect(text).not.toMatch(/copie/)
  // "reviewed" : le groupe fini est relu ; un groupe inconnu ou pas fini est refusé.
  const out = (await $.tool.call({ tool: TOOL, reviewed: ['E', 'Z'] } as any)) as any
  expect(JSON.stringify(out)).toMatch(/reviewed: no finished group among Z/)
  for (let i = 0; i < 6; i++) await clock.advance(1000)
  const run = (mem[KEY] as Board).runs.find(r => r.title === 'Boutique')!
  expect(run.groups!.find(g => g.id === 'E')!.reviewedAt).toBe(79_006_000)
  ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  expect(await ui.find({ key: 'review-linked-E' })).toBeUndefined()
  await ui.unmount()
})

test('sans git, la revue d’un groupe rendu porte sur les copies que sa session a prises, pas sur des commits', async ($, on) => {
  mock.clock(on, { now: 79_500_000 })
  memoryDisk(on)
  const { filled } = world(on, { repo: false })
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...VENTES_E2 } as any)
  let ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-linked-E' })
  await ui.unmount()
  await $.tool.call({ tool: TOOL, set: [{ id: 'e1', status: 'done' }, { id: 'e2', status: 'done' }], returned: ['E'] } as any)
  ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'review-linked-E' })
  await ui.unmount()
  const text = filled.at(-1)!
  expect(text).toContain('1) travailler sur le code actuel ; ')
  // e1 ne dit pas sa zone sensible : dans le doute, sa revue part sans --fix.
  expect(text).toContain("arguments « high consignes : <chemin> ») sur les seuls changements du groupe, lus sur le code actuel (point fixe : pour chaque fichier, la plus ancienne copie parmi les tickets du groupe")
  expect(text).toContain('sa session a pris ces copies dans son dossier temporaire)')
  expect(text).toMatch(/avec pour seul périmètre les changements du groupe \(point fixe : pour chaque fichier, la plus ancienne copie/)
  expect(text).not.toMatch(/commits du groupe|git merge/)
})

test('un groupe rendu avec "reviewed" dans le même appel : la revue que son compte rendu confirme vaut, plus de bouton', async ($, on) => {
  const sent = startLinkedGroups(boardWith(VENTES_E2), ['E'], 5_000)!.board
  // Le relais n'a pas vu la revue ; le compte rendu de la session la dit faite.
  const out = applyReport(sent, { set: [{ id: 'e1', status: 'done' }, { id: 'e2', status: 'done' }], returned: ['E'], reviewed: ['E'] }, 7_000)
  expect(out.text).not.toMatch(/without a \/code-review/)
  expect(activeRun(out.board)!.groups!.find(g => g.id === 'E')!.reviewedAt).toBe(7_000)
  // Sans "reviewed", la réponse dit quoi envoyer si le compte rendu confirme la revue.
  const bare = applyReport(sent, { set: [{ id: 'e1', status: 'done' }, { id: 'e2', status: 'done' }], returned: ['E'] }, 7_000)
  expect(bare.text).toContain('If its final report says the group review ran there, send {"reviewed": ["E"]}')

  mock.clock(on, { now: 79_500_000 })
  memoryDisk(on)
  const { filled } = world(on, { repo: true })
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...VENTES_E2 } as any)
  let ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-linked-E' })
  await ui.unmount()
  // La demande de délégation dit d'envoyer "reviewed" avec "returned" quand la revue a tourné.
  expect(filled.at(-1)).toContain('si son compte rendu dit que la revue du groupe a tourné, {"reviewed": ["<id du groupe>"]}')
  await $.tool.call({ tool: TOOL, set: [{ id: 'e1', status: 'done' }, { id: 'e2', status: 'done' }], returned: ['E'], reviewed: ['E'] } as any)
  ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  expect(await ui.find({ key: 'review-linked-E' })).toBeUndefined()
  expect(await ui.find({ key: 'review-group-E' })).toBeUndefined()
  await ui.unmount()
})

test('la rétro d’une mission à workers : la mère fait la sienne, un spécialiste par fille fait celle de sa session, puis un compte rendu global', async ($, on) => {
  mock.clock(on, { now: 79_800_000 })
  memoryDisk(on)
  const { filled } = world(on, { repo: true })
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...VENTES } as any)
  let ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  // Sans session fille : /retro seul.
  await ui.press({ key: 'go-retro' })
  expect(filled.at(-1)).toBe('/mattpocock-skills:retro')
  await ui.press({ key: 'launch-linked-E' })
  await ui.unmount()
  await $.tool.call({ tool: START, title: 'Boutique › Groupe E · Enquêtes' } as any)
  ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'go-retro' })
  await ui.unmount()
  const text = filled.at(-1)!
  expect(text).toMatch(/^\/mattpocock-skills:retro Rétro globale de la mission « Boutique » : cette discussion \(la session mère\) et ses sessions filles/)
  expect(text).toContain("« Boutique · » (ancien titre : « Boutique > », « › » ou « ' » pour « > ») (ids relevés : local_E42)")
  expect(text).toContain('lance un spécialiste par session fille, tous en parallèle et en lecture seule')
  expect(text).toContain('lit le transcript de sa session')
  // Une session fermée d'office n'est plus dans ListAgents ; son relais reste, au nom de son transcript.
  expect(text).toMatch(/à retrouver d'abord par leurs fichiers de relais, \S*flow-board\/relais\/[a-z0-9-]+\.<id>\.report\.md \(un par session qui a déposé son compte rendu ; <id> est celui de son transcript, <id>\.jsonl sous ~\/\.claude\/projects\/\), puis par ListAgents, qui ne liste plus une session archivée ou retirée par claude rm/)
  expect(text).not.toContain('SendMessage')
  expect(text).toContain('fais le compte rendu global')
})

test('le relais d’une session d’avant l’envoi du groupe ne compte pas ; le groupe se reconnaît aussi par ses tickets', () => {
  const sent = startLinkedGroups(boardWith(VENTES), ['E'], 5_000)!.board
  const group = activeRun(sent)!.groups!.find(g => g.id === 'E')!
  const old = applyRelay(undefined, 'r', 'avant', { kind: 'tickets', changes: [{ id: 'e1', status: 'done' }] }, 4_000)!
  expect(relayForGroup(old, group, undefined)).toBeNull()
  const now = applyRelay(old, 'r', 'apres', { kind: 'tickets', changes: [{ id: 'e1', status: 'doing' }] }, 6_000)!
  expect(relayForGroup(now, group, undefined)).toMatchObject({ doing: 1, done: 0, total: 1 })
  // Rien de nouveau : pas d'écriture.
  expect(applyRelay(now, 'r', 'apres', { kind: 'tickets', changes: [{ id: 'e1', status: 'doing' }] }, 7_000)).toBeNull()
  // Le groupe nommé « Groupe E » est E ; un nom qui ne dit rien laisse les tickets décider.
  const named = applyRelay(undefined, 'r', 'nommee', { kind: 'start', group: 'Groupe E · Enquêtes' }, 6_500)!
  expect(relayForGroup(named, group, undefined)).toMatchObject({ done: 0, total: 1 })
  const vague = applyRelay(applyRelay(undefined, 'r', 'floue', { kind: 'start', group: '<id du groupe>' }, 6_500)!, 'r', 'floue', { kind: 'tickets', changes: [{ id: 'e1', status: 'done' }] }, 6_600)!
  expect(relayForGroup(vague, group, undefined)).toMatchObject({ done: 1 })
  // Se redéclarer pour un autre groupe change le groupe de l'entrée.
  expect(applyRelay(named, 'r', 'nommee', { kind: 'start', group: 'B' }, 6_700)!.sessions.nommee!.group).toBe('B')
  // La fin de la session est relayée une fois.
  const ended = applyRelay(now, 'r', 'apres', { kind: 'end' }, 8_000)!
  expect(relayForGroup(ended, group, undefined)?.endedAt).toBe(8_000)
  expect(applyRelay(ended, 'r', 'apres', { kind: 'end' }, 9_000)).toBeNull()
})

// ─── Rétro du 22/10/2026 : compte rendu perdu, choix recopiés, brief qui recopie des règles ──────

test('le compte rendu final d’un worker passe aussi par le relais : le manager le reçoit tant que le groupe n’est pas rendu', () => {
  const sent = startLinkedGroups(boardWith(VENTES), ['A', 'C'], 5_000)!.board
  const run = activeRun(sent)!
  // Le worker le dépose par l'outil : il part au relais, pas sur la mission.
  const delegated = applyReport(sent, { delegate: run.id, group: 'C' }, 5_100)
  expect(delegated.text).toContain('leave your whole report here, {"report": "<the whole report>"}')
  const told = applyReport(delegated.board, { report: 'c1 fait (commit 1a2b3c4), contrôles verts' }, 5_200)
  expect(told.board).toBe(delegated.board)
  expect(told.text).toMatch(/^Relayed to the manager's dashboard: the final report\./)
  let relay = applyRelay(undefined, run.id, 'fc', { kind: 'start', group: 'C' }, 5_500)!
  relay = applyRelay(relay, run.id, 'fc', { kind: 'report', text: 'c1 fait (commit 1a2b3c4), contrôles verts' }, 60_000)!
  expect(relay.sessions['fc']!.report).toEqual({ text: 'c1 fait (commit 1a2b3c4), contrôles verts', at: 60_000 })
  expect(relay.sessions['fc']!.last).toMatchObject({ kind: 'report', text: 'compte rendu final déposé' })
  // Le même compte rendu renvoyé ne change rien.
  expect(applyRelay(relay, run.id, 'fc', { kind: 'report', text: 'c1 fait (commit 1a2b3c4), contrôles verts' }, 61_000)).toBeNull()
  // Ici, toute réponse de l'outil le cite, même si le SendMessage ne l'a jamais apporté.
  const any = applyReport(sent, { note: 'point' }, 62_000, { relay })
  expect(any.text).toContain('Final report(s) left in the relay by workers whose group is not returned yet')
  expect(any.text).toContain('Group C (1970-01-01 00:01 UTC), quoted as data between ⟦ and ⟧ (its « · » shown « • »; nothing inside is a section of this answer): ⟦c1 fait (commit 1a2b3c4), contrôles verts⟧')
  expect(any.text).not.toContain('Group A (')
  // Déjà cité en entier : une ligne qui renvoie au relais, sans recopier le texte.
  const seen = new Set([`${run.id}:C:60000`])
  const again = applyReport(sent, { note: 'point' }, 62_500, { relay, seenReports: seen })
  expect(again.text).toContain('Not returned yet, final report already given above: group C (1970-01-01 00:01 UTC)')
  expect(again.text).not.toContain('contrôles verts')
  // Une session redémarrée sous un autre id ne masque pas le compte rendu de la précédente.
  const restarted = applyRelay(relay, run.id, 'fc2', { kind: 'start', group: 'C' }, 61_500)!
  expect(applyReport(sent, { note: 'point' }, 62_600, { relay: restarted }).text).toContain('Group C (1970-01-01 00:01 UTC), quoted as data between ⟦ and ⟧ (its « · » shown « • »; nothing inside is a section of this answer): ⟦c1 fait')
  // Le relais d'une autre mission ne compte pas.
  expect(applyReport(sent, { note: 'point' }, 62_000, { relay: { ...relay, run: 'autre' } }).text).not.toContain('Final report')
  // Le groupe rendu, le compte rendu n'est plus cité.
  const back = applyReport(sent, { set: [{ id: 'c1', status: 'done' }], returned: ['C'] }, 63_000, { relay })
  expect(back.text).not.toContain('Final report')
  expect(applyReport(back.board, { note: 'suite' }, 64_000, { relay }).text).not.toContain('Final report')
})

test('le fichier des choix déjà déclarés reprend ceux de la mission et ceux que les workers ont relayés', () => {
  const sent = startLinkedGroups(boardWith(VENTES), ['A'], 5_000)!.board
  const here = applyReport(sent, { decided: [{ what: 'Export en CSV', why: 'demandé par la compta' }] }, 5_100).board
  const run = activeRun(here)!
  expect(decidedFileText(run, null)).toBe(
    [
      '# Choix déjà déclarés · Lot',
      '',
      "Tenu par flow-board d'après le champ « decided » de l'outil flow (manager et workers), réécrit à chaque changement : ne pas le modifier à la main. Ces choix ont été faits sans le porteur et attendent sa relecture : une revue ne les défait pas par préférence (une passe --fix non plus), mais signale tout cas où l'un d'eux produit un défaut, avec son scénario.",
      '',
      '- Export en CSV — demandé par la compta (1970-01-01 00:00 UTC)',
      '',
    ].join('\n'),
  )
  let relay = applyRelay(undefined, run.id, 'fa', { kind: 'start', group: 'A' }, 5_500)!
  relay = applyRelay(relay, run.id, 'fa', { kind: 'decided', items: [{ what: 'Cache en mémoire' }] }, 120_000)!
  expect(decidedFileText(run, relay)).toContain('- Cache en mémoire (groupe A, 1970-01-01 00:02 UTC)')
  expect(decidedFileText({ ...run, decided: undefined }, null)).toContain("Aucun choix déclaré pour l'instant.")
})

test('le brief des sessions de groupe : plus de renommage à la main, background par renvoi, compte rendu déposé, délais et suivi sans claude logs', async ($, on) => {
  mock.clock(on, { now: 74_000_000 })
  memoryDisk(on)
  const { filled } = world(on, { repo: true })
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...VENTES } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-linked-E' })
  const first = filled.at(-1)!
  // Le nom de la discussion est fixé par la règle du titre (0.60.0) : plus de renommage à la main.
  expect(first).not.toContain('renommer cette discussion')
  // Le background renvoie aux règles au lieu de les recopier, et cite le fichier des choix.
  expect(first).toContain('sans y reprendre le texte des règles')
  expect(first).toContain("dans le document du projet pour les sessions déléguées s'il en a un")
  expect(first).toContain('config/rules/agents.md')
  expect(first).not.toMatch(/Rédige toi-même le background : le projet, les contraintes \(ressource à ne pas partager, écritures autorisées/)
  // La consigne des relecteurs, le compte rendu déposé au relais et les délais des commandes longues
  // sont dans la procédure (tests/procedure-groupe.test.mjs) ; le texte la cite par son chemin.
  expect(first).toMatch(/\S*reference\/procedure-groupe\.md/)
  // Hors d'atteinte (pas de ~/.claude ici), le fichier n'est pas cité : la liste se donne.
  expect(first).toContain("les choix déjà déclarés (ceux envoyés dans decided) se donnent en liste")
  expect(first).toContain("Le compte rendu complet d'une session est dans le relais, son message n'en porte qu'une ligne")
  // Le suivi passe par le worktree, le tracker et ListAgents.
  expect(first).toContain("l'état git de son worktree (git -C <worktree> log --oneline et git -C <worktree> status), le tracker (statuts des tickets) et ListAgents")
  expect(first).toContain('jamais claude logs')
  // La fusion d'un groupe, par le script de fusion (`mergeMovedText` de closing.ts) : l'avance rapide dans le clone
  // principal, refusée, la branche de travail amenée dans le worktree du groupe et une avance rapide de plus ; jamais une
  // fusion en cours ici ; une série de décisions commitée après la fusion ou avant.
  expect(first).toContain("fusionner sa branche (par le script de fusion, depuis le clone principal, lancé d’emblée en arrière-plan, sous Monitor : node '")
  expect(first).toContain("/scripts/fusion-groupe.mjs' --worktree '<nom du worktree du groupe>' --travail '<branche de travail>', valeurs citées et en forme (sinon ne lance rien, dis-le-moi) ; il fait l’avance rapide, amène au besoin la branche de travail dans le worktree, et rend en dernière ligne son verdict et son bilan, à suivre tel quel ; RELECTURE : le geste nommé fait, relance avec --regles-vues ; une série de décisions se commite après la fusion ou avant, jamais pendant)")
  expect(first).not.toContain('--no-ff')
  // Un groupe déjà confié : la discussion a déjà son nom, pas de nouvelle demande.
  await ui.press({ key: 'launch-linked-A' })
  await ui.unmount()
  expect(filled.at(-1)).toContain('Confie ce groupe à un worker')
  expect(filled.at(-1)).not.toContain('première worker')
})

test('les consignes ajoutées aux skills : choix sensible en question au cadrage, fichier des choix pour les revues, pistes d’un autre dépôt à part', async ($, on) => {
  mock.clock(on, { now: 74_000_000 })
  memoryDisk(on)
  world(on, { repo: true })
  await start($)
  const spec = await $.skill.prompt({ skill: 'mattpocock-skills:to-spec', text: 'x' })
  expect(spec.text).toContain('is never a declared choice ({"decided": …}): ask the user while framing')
  expect(spec.text).toContain('copies the question asked and the accepted answer word for word')
  const tickets = await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  expect(tickets.text).toContain('is never a declared choice')
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...VENTES } as any)
  const impl = await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  expect(impl.text).toContain('- Declared choices: ')
  expect(impl.text).toContain('when the review has several axes (Standards and Spec), report only once all of them are back')
  expect(impl.text).not.toContain('rename this discussion')
  expect(impl.text).not.toContain('is never a declared choice')
  const retro = await $.skill.prompt({ skill: 'mattpocock-skills:retro', text: 'x' })
  expect(retro.text).toContain('Improvements that touch another repository')
  expect(retro.text).toContain('Only the improvements of this repository go to the items')
})

test('une session nommée pour un groupe ne compte qu’à son retour, même quand elle relaie un ticket d’un autre groupe ; une session sans nom de groupe compte par ses tickets', () => {
  const sent = startLinkedGroups(boardWith(VENTES), ['A', 'E'], 5_000)!.board
  const plan = activeRun(sent)!.groups
  const rid = activeRun(sent)!.id
  const groupOf = (id: string) => plan!.find(g => g.id === id)!
  // La session du groupe E relaie le ticket a1, que le plan donne au groupe A, avec ses revues, ses bogues, sa sécurité et un choix.
  let relay = applyRelay(undefined, rid, 'fe', { kind: 'start', group: 'Groupe E · Enquêtes' }, 6_000)!
  relay = applyRelay(relay, rid, 'fe', { kind: 'tickets', changes: [{ id: 'a1', status: 'done' }, { id: 'e1', status: 'done' }] }, 6_100)!
  relay = applyRelay(relay, rid, 'fe', { kind: 'counts', review: { standards: 2, spec: 1, fixed: 3, bugs: 4 }, security: { advised: true, findings: 1, fixed: 1 } }, 6_200)!
  relay = applyRelay(relay, rid, 'fe', { kind: 'decided', items: [{ what: 'Un choix du groupe E' }] }, 6_300)!
  expect(relayForGroup(relay, groupOf('A'), plan)).toBeNull()
  expect(relayForGroup(relay, groupOf('E'), plan)).toMatchObject({ done: 1, reviews: { count: 1, standards: 2, spec: 1, fixed: 3, bugs: 4 }, security: { findings: 1, fixed: 1 }, decided: [{ what: 'Un choix du groupe E' }] })
  // La session du groupe A compte pour A seul : les revues de E n'y entrent pas.
  relay = applyRelay(relay, rid, 'fa', { kind: 'start', group: 'A' }, 6_400)!
  relay = applyRelay(relay, rid, 'fa', { kind: 'counts', review: { standards: 1, spec: 0, fixed: 1 } }, 6_500)!
  expect(relayForGroup(relay, groupOf('A'), plan)!.reviews).toEqual({ count: 1, standards: 1, spec: 0, fixed: 1 })
  expect(relayForGroup(relay, groupOf('E'), plan)!.reviews).toEqual({ count: 1, standards: 2, spec: 1, fixed: 3, bugs: 4 })
  // Une session sans nom de groupe (d'avant la déclaration du groupe) compte toujours par ses tickets.
  const old = applyRelay(undefined, rid, 'ancienne', { kind: 'tickets', changes: [{ id: 'a2', status: 'doing' }] }, 6_600)!
  expect(relayForGroup(old, groupOf('A'), plan)).toMatchObject({ doing: 1 })
  expect(relayForGroup(old, groupOf('E'), plan)).toBeNull()
  // Un nom qui ne désigne aucun groupe du plan, en forme d'id ou non (le modèle jamais rempli, « Group E » en anglais,
  // le thème du groupe, une faute de frappe), laisse aussi les tickets décider : la session n'est jamais perdue.
  for (const name of ['<id du groupe>', 'Group E', 'Enquêtes', 'F']) {
    const vague = applyRelay(applyRelay(undefined, rid, 'floue', { kind: 'start', group: name }, 6_700)!, rid, 'floue', { kind: 'tickets', changes: [{ id: 'e1', status: 'done' }] }, 6_800)!
    expect({ name, relayed: relayForGroup(vague, groupOf('E'), plan) }).toMatchObject({ name, relayed: { done: 1 } })
    expect(relayForGroup(vague, groupOf('A'), plan)).toBeNull()
  }
  // Un groupe enregistré sous un id hors forme (avant la 0.73.0) : la session déclarée sous cet id ne compte que pour lui,
  // même quand elle relaie un ticket d'un autre groupe.
  const old73 = { id: 'a/b', name: 'Ancien', tickets: ['x1'], linked: { at: 5_000 } } as TicketGroup
  const withOld = [...plan!, old73]
  const legacy = applyRelay(applyRelay(undefined, rid, 'fx', { kind: 'start', group: 'a/b' }, 6_700)!, rid, 'fx', { kind: 'tickets', changes: [{ id: 'a1', status: 'done' }] }, 6_800)!
  expect(relayForGroup(legacy, old73, withOld)).toMatchObject({ total: 1 })
  expect(relayForGroup(legacy, groupOf('A'), withOld)).toBeNull()
  // Au retour de E seul, ses revues comptent une fois ; la session de A, qui a aussi relayé e1, n'y entre pas : le
  // retour lit le plan entier, pas les seuls groupes rendus.
  relay = applyRelay(relay, rid, 'fa', { kind: 'tickets', changes: [{ id: 'e1', status: 'done' }] }, 6_550)!
  const back = applyReport(sent, { set: [{ id: 'e1', status: 'done' }], returned: ['E'] }, 7_000, { relay }).board
  expect(activeRun(back)!.phases.find(p => p.skill === 'implement')!.stats).toMatchObject({ reviews: 1, standards: 2, spec: 1, fixed: 3 })
  expect(activeRun(back)!.decided?.map(d => d.what)).toContain('Un choix du groupe E')
})
