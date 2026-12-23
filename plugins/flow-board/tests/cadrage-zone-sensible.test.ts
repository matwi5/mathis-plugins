import { expect, mock, test } from 'claude-code/testing'

import { applyReport, emptyBoard, groupPlan, newRun } from '../hooks/model.ts'
import { activeRun } from '../hooks/basics.ts'
import { SKILLS, hintOf } from '../hooks/catalog.ts'
import { DEFAULT_ROLES } from '../hooks/effort.ts'
import type { Board } from '../types'

/** Une mission active après un appel de l'outil `flow`. */
const boardWith = (input: Record<string, unknown>): Board => {
  const run = { ...newRun('to-tickets', 1_000, 'Lot'), owner: 's' }
  const board: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  return applyReport(board, input, 2_000).board
}

// Un seul ticket sur quinze disait s'il touchait une zone sensible : l'avis « zone sensible » a été
// suivi par un groupe et ignoré par un autre. Chaque ticket le dit, et l'outil le garde.
test('un ticket porte sa zone sensible et sa logique ; une mise à jour sans ces champs les garde', () => {
  let board = boardWith({
    tickets: [
      { id: 't1', name: 'Retrait du mode privé', sensitive: true, logic: true },
      { id: 't2', name: 'Icône', sensitive: false, logic: false },
      { id: 't3', name: 'Sans avis' },
    ],
  })
  const ticket = (id: string) => activeRun(board)!.tickets.find(t => t.id === id)!
  expect(ticket('t1')).toMatchObject({ sensitive: true, logic: true })
  expect(ticket('t2')).toMatchObject({ sensitive: false, logic: false })
  expect(ticket('t3').sensitive).toBeUndefined()
  expect(ticket('t3').logic).toBeUndefined()
  board = applyReport(board, { tickets: [{ id: 't1', name: 'Retrait du mode privé', status: 'doing' }] }, 3_000).board
  expect(ticket('t1')).toMatchObject({ sensitive: true, logic: true, status: 'doing' })
})

// README et DECISIONS.md, cités par presque tous les tickets, empêchaient tout groupe en parallèle.
test('les documents communs (README, DECISIONS.md, carte du code) n’empêchent pas deux groupes de tourner ensemble', () => {
  const board = boardWith({
    tickets: [
      { id: 'a1', name: 'Worker', files: ['src/worker.ts', 'README.md', 'DECISIONS.md'] },
      { id: 'b1', name: 'App', files: ['src/app.ts', 'docs/README.md', 'docs/agents/carte-du-code.md'] },
    ],
    groups: [
      { id: 'A', name: 'Worker', tickets: ['a1'], files: ['docs/agents/carte-du-code.md'] },
      { id: 'B', name: 'App', tickets: ['b1'], files: ['readme.md'] },
    ],
  })
  expect(groupPlan(activeRun(board)!)!.parallelBatch).toEqual(['A', 'B'])
  // Un vrai fichier commun bloque toujours.
  const shared = boardWith({
    tickets: [
      { id: 'a1', name: 'Worker', files: ['src/shared.ts', 'README.md'] },
      { id: 'b1', name: 'App', files: ['src/shared.ts'] },
    ],
    groups: [
      { id: 'A', name: 'Worker', tickets: ['a1'] },
      { id: 'B', name: 'App', tickets: ['b1'] },
    ],
  })
  expect(groupPlan(activeRun(shared)!)!.groups.find(g => g.group.id === 'B')!.conflicts).toEqual([{ with: 'A', on: 'shared.ts' }])
})

const world = (on: any) => {
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
}

test('/to-tickets fait dire à chaque ticket sa zone sensible et sa logique, et garde CLAUDE.md et les documents communs hors des tickets de groupe', async ($, on) => {
  mock.clock(on, { now: 50_000_000 })
  mock.store(on)
  world(on)
  const text = (await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })).text as string
  expect(text).toContain('« Zone sensible : oui/non (pourquoi) »')
  // Trois questions vérifient le classement ; le « pourquoi » y répond (un ticket mal classé était le premier manque des revues).
  expect(text).toContain('its « pourquoi » answers three questions: does it build a command or a path from a value read elsewhere? does it write kept data that other discussions or sessions also write? does it delete data? A single yes makes the ticket sensitive at least; a yes to the second or the third makes it very sensitive, and its invariant is fixed at framing')
  expect(text).toContain('« Logique : oui/non »')
  expect(text).toContain('"sensitive": true|false')
  expect(text).toContain('"logic": true|false')
  // La ligne « Jugement » et son drapeau, d'après la liste des critères de la section 11 (libellés choisis par Mathis le 12/11/2026).
  expect(text).toContain('« Jugement : oui (jugement sur un existant) », « Jugement : oui (objectif ouvert) » or « Jugement : non », by the list « Critères de la tâche de jugement » in section 11 of the group worker procedure')
  expect(text).toContain('"judgment": true|false')
  expect(text).toContain('the « Jugement » line is validated with the breakdown')
  // Un worker ne peut pas écrire CLAUDE.md : un ticket resté 19 heures en attente.
  expect(text).toContain('A write to CLAUDE.md never goes into the done criteria of a group ticket')
  expect(text).toContain('README, DECISIONS.md and the code map (carte-du-code.md, CODEMAP.md) stay out of "files"')
})

test('/to-spec et le grilling cherchent les conséquences sensibles et vérifient l’exposition avant une question de confidentialité', async ($, on) => {
  mock.clock(on, { now: 51_000_000 })
  mock.store(on)
  world(on)
  const spec = (await $.skill.prompt({ skill: 'mattpocock-skills:to-spec', text: 'x' })).text as string
  expect(spec).toContain('sensitive (')
  expect(spec).toContain('what the change, or a removal, leaves behind')
  const grill = (await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })).text as string
  expect(grill).toContain('what the change, or a removal, leaves behind')
  for (const text of [spec, grill]) {
    expect(text).toContain('Before a privacy question, have a read-only subagent check the real exposure')
    expect(text).toContain('"à confirmer"')
  }
})

// Un ticket sensible s'écrit d'après le code, et une commande ou un chemin construit d'une valeur
// lue ailleurs est une zone sensible (le ticket « ↺ Rouvrir », dit non sensible, était passé sans
// passe « bogues »).
test('/to-spec et /to-tickets font lire le code avant un ticket sensible, et listent la zone des commandes construites', async ($, on) => {
  mock.clock(on, { now: 52_000_000 })
  mock.store(on)
  world(on)
  for (const skill of ['mattpocock-skills:to-spec', 'mattpocock-skills:to-tickets']) {
    const text = (await $.skill.prompt({ skill, text: 'x' })).text as string
    expect(text).toContain('read the function it names before writing a done criterion or an option offered to the user')
    expect(text).toContain('by a search quoted in the ticket (the command and its result), on a line of its own: « Recherche : `<command>` — <result> », starting the line (no list bullet before it, which the pre-commit check refuses)')
    expect(text).toContain('the name at the second send, who writes the data, when it goes stale, how what gets deleted is designated')
    expect(text).toContain('leave no « à confirmer » in a ticket: it is a question at framing')
    expect(text).toContain('concurrency, a command or path built from a value read elsewhere: a shared file, another session, a report)')
  }
})

// Une recherche sur le seul geste avait conclu « le seul chemin qui écrit » quand la fonction qui
// écrit avait sept appelants, et une spec avait contredit une consigne qui lisait une sortie du mod.
test('/to-spec et /to-tickets font nommer la fonction qui écrit et tous ses appelants, compter les consignes lectrices et garder un piège rapporté', async ($, on) => {
  mock.clock(on, { now: 52_500_000 })
  mock.store(on)
  world(on)
  for (const skill of ['mattpocock-skills:to-spec', 'mattpocock-skills:to-tickets']) {
    const text = (await $.skill.prompt({ skill, text: 'x' })).text as string
    expect(text).toContain('the search of the paths that write names the function that writes the data and lists every one of its callers, never only the gesture that calls it')
    expect(text).toContain('the paths that read it to make a decision include the instructions (skills/, reference/, commands/) that interpret an output of the code')
    expect(text).toContain('a pitfall an explorer reports on these paths goes into the ticket or the spec, or becomes a question of the framing')
  }
  for (const id of ['to-spec', 'to-tickets'] as const) {
    const explore = SKILLS[id]!.steps.find(s => s.id === 'explore')!.hint
    expect(explore).toContain('lists every one of its callers, never only the gesture that calls it')
    expect(explore).toContain('a pitfall an explorer reports on these paths')
  }
  const verify = SKILLS.triage!.steps.find(s => s.id === 'verify')!.hint
  expect(verify).toContain('the instructions (skills/, reference/, commands/) that interpret an output of the code')
  expect(verify).toContain('a pitfall an explorer reports on these paths goes into the entry\'s verified facts, or becomes a question of the triage')
})

// Les décisions d'une mission avaient posé, ticket par ticket, des questions prévisibles au cadrage :
// les étapes de /to-spec et /to-tickets listent les cas du cycle de vie d'un champ persisté.
test('/to-spec et /to-tickets listent les cas du cycle de vie d’un champ persisté et les transitions de l’objet qui porte une marque', async ($, on) => {
  mock.clock(on, { now: 53_000_000 })
  mock.store(on)
  world(on)
  for (const skill of ['mattpocock-skills:to-spec', 'mattpocock-skills:to-tickets']) {
    const text = (await $.skill.prompt({ skill, text: 'x' })).text as string
    expect(text).toContain('a failed read, a failed write, its bounds (empty, too long, a date in the future or the past), the erasure of what must be kept, a forged copy')
    expect(text).toContain('each transition of the object that carries a mark (sent, cancelled, sent again, back, refused), with what the mark becomes at each one, and what becomes of a value already kept out of form when a new one arrives')
  }
})

// Le découpage des pistes d'une rétro ne passe pas par /to-tickets : son étape porte les mêmes
// consignes, et /to-tickets relit aussi les critères d'un ticket sensible avant la validation.
test('/to-tickets et le découpage d’une rétro relisent chaque critère d’un ticket sensible contre son invariant, et le découpage pose le cycle de vie', async ($, on) => {
  mock.clock(on, { now: 55_000_000 })
  mock.store(on)
  world(on)
  for (const skill of ['mattpocock-skills:to-tickets', 'mattpocock-skills:retro']) {
    const text = (await $.skill.prompt({ skill, text: 'x' })).text as string
    // En mode auto, la validation est sautée et déclarée : la relecture garde son moment.
    expect(text).toContain('before the breakdown is validated (by the user, or, when that validation is skipped, before declaring it skipped), reread each done criterion of a sensitive ticket against its invariant')
    // Le premier cas à chercher : un invariant qui interdit ce qu'un critère du même ticket doit lire ou faire, et son remède.
    expect(text).toContain("look first for an invariant that forbids what a criterion of the same ticket must read or do (« no path built from the text of an entry » against a criterion « check in the code what the entry claims »)")
    expect(text).toContain('rewrite the invariant so that it bounds what the criterion does (the path read stays under the repository root, for example) when it is the invariant of a ticket that is only sensitive, which the session that splits wrote')
    // L'invariant d'un ticket très sensible, fixé avec la personne, ne se réécrit pas : une question.
    expect(text).toContain('the invariant of a very sensitive ticket, fixed with the user, is never rewritten by you: make it a question for the user now')
  }
  const retro = (await $.skill.prompt({ skill: 'mattpocock-skills:retro', text: 'x' })).text as string
  expect(retro).toContain('each transition of the object that carries a mark (sent, cancelled, sent again, back, refused)')
  expect(retro).toContain('a value already kept out of form when a new one arrives')
  // Le tableau des formes d'un prédicat de rattachement : le découpage d'une rétro le reçoit aussi (catalog.ts).
  expect(retro).toContain('carries the table of the forms that predicate receives: absent, template not filled in, old id (out of form), valid but unknown to the plan, valid but its carrier archived, deleted or created again (does the table ever lose a row?)')
  // Le découpage d'une rétro reçoit aussi la logique d'une règle et la fusion en question.
  expect(retro).toContain('a ticket that changes the common rules (config/rules), a reference file or a skill says « Logique : oui »')
  expect(retro).toContain('a choice of how a persisted field merges (several discussions or sessions write it) is a concurrency question for the user')
  // Et, comme /to-tickets, l'avis du consultant avant la validation et la vérification d'une API du moteur.
  expect(retro).toContain("ask the consultant's opinion (the `agents:consultant` specialist")
  expect(retro).toContain('not a code review, before the button question')
  expect(retro).toContain('its description is « Consultant · découpage »')
  expect(retro).toContain('load the plugin-authoring skill and ask the explorer a question')
})

// À /to-tickets, l'étape explore avait été sautée (aucun code lu pour 8 tickets dont 5 sensibles), le
// découpage validé sans relecture, un ticket de règles communes dit sans logique, et un choix de fusion
// d'un champ persisté déclaré au lieu d'être posé.
test('/to-tickets fait lire le code des tickets sensibles, demander l’avis du consultant avant la validation, dire la logique d’une règle et poser une fusion en question', async ($, on) => {
  mock.clock(on, { now: 56_000_000 })
  mock.store(on)
  world(on)
  const text = (await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })).text as string
  expect(text).toContain('read the code of each sensitive ticket (the functions it names, the paths that write, merge, erase its data or read it to make a decision) before writing it, even when the spec seems to say enough')
  expect(text).toContain("ask the consultant's opinion (the `agents:consultant` specialist, or, when that agent is missing, a general-purpose given the same instructions file and told to write nothing, model and effort passed at the call; rule « Demander l'avis du consultant », moment (a)), not a code review, before the button question, or, when that validation is skipped, before declaring it skipped: its instructions file, whose path goes in its prompt, names the question, the files to read whole and what the user already settled, never a summary of this discussion; its description is « Consultant · découpage »; if its launch fails twice, reread the breakdown yourself in this discussion and say so, word for word: « Consultant indisponible : relu par moi-même. »")
  expect(text).not.toContain('without that tool')
  expect(text).toContain('a ticket that changes the common rules (config/rules), a reference file or a skill says « Logique : oui », even when it makes Claude run no command: these texts steer what Claude does')
  expect(text).toContain('a choice of how a persisted field merges (several discussions or sessions write it) is a concurrency question for the user, never a declared choice')
})

// Trois défauts du découpage revenaient en questions à l'implémentation : un critère qui citait une section
// d'un document jamais trouvée dedans, un consultant qui ne visait pas les invariants, et la forme d'un ticket
// sensible lue dans deux tickets d'une autre mission. /to-tickets et le découpage d'une rétro le disent.
test('/to-tickets fait trouver la partie d’un document qu’un critère cite, pose au consultant trois questions sur chaque invariant et montre un exemple de ticket sensible', async ($, on) => {
  mock.clock(on, { now: 56_500_000 })
  mock.store(on)
  world(on)
  const tickets = (await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })).text as string
  const retro = (await $.skill.prompt({ skill: 'mattpocock-skills:retro', text: 'x' })).text as string
  // La partie citée se trouve d'abord, pour tout ticket : l'étape explore et la consigne du cadrage le disent.
  expect(tickets).toContain('for any ticket, sensitive or not, a criterion that quotes a section, an index, a table or a paragraph of a document (a README, a procedure, a reference file) is written once that part is found in the document, by its exact title, with the search quoted (the command and its result); a part that does not exist becomes a question of the framing, or a criterion « create the section … »')
  expect(tickets).toContain('For a sensitive ticket, read the function it names before writing a done criterion')
  // Le consultant du découpage reçoit trois questions par ticket qui porte un invariant, sans devenir un relecteur de diff.
  for (const text of [tickets, retro]) {
    expect(text).toContain('its description is « Consultant · découpage »')
    expect(text).toContain('for each ticket that carries an invariant, that instructions file also asks the consultant three questions: does a table row or a criterion of the ticket contradict the invariant? does the current code already break it (the reads, the callers, the environment variables, the test seams the decisions name)? does a decision already taken contradict it?')
    expect(text).toContain('never as the reviewer of a diff')
    // Un invariant se borne à ce que le ticket change.
    expect(text).toContain('an invariant is bounded to what the ticket changes, never to a whole module')
  }
  // La forme exacte des lignes d'un ticket sensible se lit dans un exemple de référence, nommé par son chemin.
  expect(tickets).toContain('is shown by a short example: reference/exemple-ticket-sensible.md of flow-board')
})

// L'étape « Rédiger la spec » recopiait la phrase de l'advisor à la main : elle rend celle de la constante partagée.
test('/to-spec demande l’avis du consultant avant de montrer la spec, par la même phrase que le découpage', async ($, on) => {
  mock.clock(on, { now: 56_000_000 })
  mock.store(on)
  world(on)
  const text = (await $.skill.prompt({ skill: 'mattpocock-skills:to-spec', text: 'x' })).text as string
  expect(text).toContain("ask the consultant's opinion (the `agents:consultant` specialist, or, when that agent is missing, a general-purpose given the same instructions file and told to write nothing, model and effort passed at the call; rule « Demander l'avis du consultant », moment (a)), not a code review, before showing or publishing it: its instructions file, whose path goes in its prompt, names the question, the files to read whole and what the user already settled, never a summary of this discussion; its description is « Consultant · spec »; if its launch fails twice, reread it yourself in this discussion and say so, word for word: « Consultant indisponible : relu par moi-même. »")
  expect(text).not.toContain('consult the advisor')
})

// Une spec avait écrit « $.prompt.submit » pour lancer une commande, que les types donnaient à
// $.command.run, et supposé une notification du mod visible partout (no-surface sur l'app desktop).
test('/to-spec et /to-tickets font vérifier une API du moteur par plugin-authoring et une question, et les surfaces d’une notification', async ($, on) => {
  mock.clock(on, { now: 54_000_000 })
  mock.store(on)
  world(on)
  for (const skill of ['mattpocock-skills:to-spec', 'mattpocock-skills:to-tickets']) {
    const text = (await $.skill.prompt({ skill, text: 'x' })).text as string
    expect(text).toContain('before writing a call of the Claude Code engine ($.…) into a spec or a ticket, load the plugin-authoring skill and ask the explorer a question (which call does it, and what does it return when it does not), never a hypothesis to confirm')
    expect(text).toContain('before specifying a notification, check its surfaces in the engine types: $.ui.notify answers no-surface')
    // Sans terminal (l'app desktop), les hooks Notification de la personne tournent encore ; non liée ou en fermeture, aucun.
    expect(text).toContain('only the Notification hooks of the person then run, no channel writes) and, with no hook run at all, before a session is bound or while it is exiting')
  }
})

// Un renvoi de la borne des choix doublait des comptes de revue : l'invariant d'un compte, fixé au
// cadrage, dit aussi « jamais compté deux fois », à /to-spec et à /to-tickets (le découpage d'une rétro :
// decoupage-pistes.test.ts).
test('la consigne de cadrage d’un ticket sensible donne l’exemple d’un compte jamais compté deux fois', async ($, on) => {
  mock.clock(on, { now: 56_000_000 })
  mock.store(on)
  world(on)
  for (const skill of ['mattpocock-skills:to-spec', 'mattpocock-skills:to-tickets']) {
    const text = (await $.skill.prompt({ skill, text: 'x' })).text as string
    expect(text).toContain('for a count (a value added up from one send to the next), the invariant also says « never counted twice »')
  }
})

// Une recommandation de cadrage avait contredit une décision prise dans un autre fichier de décisions du dépôt.
test('l’étape « Arbre des décisions » des deux cadrages fait chercher une décision déjà prise dans tous les fichiers de décisions du projet', () => {
  for (const id of ['grill-with-docs', 'grill-me']) {
    const hint = hintOf(SKILLS[id]!.steps.find(s => s.id === 'tree')!, true, DEFAULT_ROLES)
    expect(hint.startsWith('map the design tree of decisions; ')).toBe(true)
    expect(hint).toContain('search its term in every decision file of the project (those its CLAUDE.md names, not only this mission\'s)')
    expect(hint).toContain('cite in the question the decision found, with its file and date; a recommendation against a decision found says so')
  }
})

// Un invariant avait été validé alors qu'une règle commune, relue à la même minute, gardait déjà une
// exception contre lui : vu seulement au découpage (une question bloquante, une série, la spec et deux
// tickets repris). Avant de faire valider un invariant, le cadrage le confronte aux règles et aux
// invariants déjà écrits (les deux skills : consignes-coherentes.test.mjs).
test('le cadrage confronte un invariant aux exceptions des règles et aux invariants déjà écrits avant de le faire valider', async ($, on) => {
  mock.clock(on, { now: 57_000_000 })
  mock.store(on)
  world(on)
  const confront = [
    'the rules loaded in every session of the project (its CLAUDE.md, its rule files, the common rules)',
    'the exceptions that touch the same object',
    'the invariants already written that name it',
    'that search (the command and its result)',
    'a contradiction found goes into the question to the user, with the rule or the invariant quoted',
  ]
  // La relecture d'avant la validation (INVARIANT_REREAD), à /to-tickets et au découpage d'une rétro.
  for (const skill of ['mattpocock-skills:to-tickets', 'mattpocock-skills:retro']) {
    const text = (await $.skill.prompt({ skill, text: 'x' })).text as string
    expect(text).toContain('before putting an invariant up for approval (or declaring that approval skipped), and before writing the invariant of a ticket that is only sensitive, confront it with what already holds on the same object')
    expect(text).toContain('and the invariant is never put up for approval without it')
    for (const part of confront) expect(text).toContain(part)
  }
  // La consigne de cadrage d'un ticket sensible (SENSITIVE_FRAMING), à /to-spec et à /to-tickets.
  for (const skill of ['mattpocock-skills:to-spec', 'mattpocock-skills:to-tickets']) {
    const text = (await $.skill.prompt({ skill, text: 'x' })).text as string
    expect(text).toContain('Before the user validates an invariant, and before you write the invariant of a ticket that is only sensitive, search the exceptions that touch the same object')
    for (const part of confront) expect(text).toContain(part)
  }
})
