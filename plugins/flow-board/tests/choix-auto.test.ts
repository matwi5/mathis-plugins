// « Décidé sans toi » en mode auto : chaque choix peut porter son origine (reco prise, validation
// sautée, choix de worker) ; une mission qui a été en auto ne coupe aucun choix avant la
// validation du rapport (invariant : en auto, aucun choix déclaré n'est coupé avant la validation du
// rapport), se met en pause à 200, refuse un nouveau choix au-delà de 1 000, puis garde les 200 plus
// récents une fois le rapport validé. Hors auto, rien ne change : les 30 plus récents.

import { expect, test } from 'claude-code/testing'

import { applyReport, autoNotices, finishActive, emptyBoard, isAutoOn, mergeBoards, newRun, openQuestions, reportFacts, switchOffAuto, switchOnAuto, validateReport } from '../hooks/model.ts'
import { applyRelay, decidedFileText, experienceChoiceNotice } from '../hooks/relay.ts'
import type { Board, Relay, Run } from '../types'

const T0 = 97_000_000

/** Une mission en Implémentation actif dans la discussion « sa », avec un groupe confié (B) et un compte rendu à venir. */
const lot = (): Board => {
  const run: Run = { ...newRun('implement', T0, 'Boutique'), owner: 'sa' }
  const board: Board = { ...emptyBoard('', 'p'), session: 'sa', deleted: [], runs: [run], activeId: run.id }
  return applyReport(
    board,
    {
      tickets: [
        { id: 't1', name: 'Un' },
        { id: 't2', name: 'Deux' },
      ],
      groups: [
        { id: 'A', name: 'Code', tickets: ['t1'] },
        { id: 'B', name: 'Données', tickets: ['t2'] },
      ],
    },
    T0 + 1,
  ).board
}
const runOf = (board: Board): Run => board.runs[0]!
const declare = (board: Board, n: number, from: number, now: number, origin?: string): Board =>
  applyReport(board, { decided: Array.from({ length: n }, (_, i) => ({ what: `Choix ${from + i}`, ...(origin ? { origin } : {}) })) }, now).board

test('Un choix déclaré garde son origine ; un choix sans origine reste valide ; une origine inconnue est écartée, le choix gardé', () => {
  const out = applyReport(
    lot(),
    {
      decided: [
        { what: 'Spec validée', why: 'auto', origin: 'skipped-validation' },
        { what: 'Option A', origin: 'recommendation' },
        { what: 'Sans origine' },
        { what: 'Origine bizarre', origin: 'autre' },
      ],
    },
    T0 + 2,
  )
  const decided = runOf(out.board).decided!
  expect(decided.map(d => [d.what, d.origin])).toEqual([
    ['Spec validée', 'skipped-validation'],
    ['Option A', 'recommendation'],
    ['Sans origine', undefined],
    ['Origine bizarre', undefined],
  ])
  expect(out.text).toContain('origin "autre" ignored')
})

test('Hors auto, les choix se comportent comme avant : les 30 plus récents', () => {
  const board = declare(lot(), 35, 0, T0 + 2)
  const decided = runOf(board).decided!
  expect(decided).toHaveLength(30)
  expect(decided[0]!.what).toBe('Choix 5')
})

test('En auto, aucun choix n’est coupé ; à 200, l’auto se met en pause (« limite de 200 choix atteinte ») et le choix suivant n’en efface aucun', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  const at199 = declare(on, 199, 0, T0 + 3)
  expect(runOf(at199).decided).toHaveLength(199)
  expect(isAutoOn(runOf(at199))).toBe(true)
  const at200 = declare(at199, 1, 199, T0 + 4)
  expect(runOf(at200).decided).toHaveLength(200)
  expect(isAutoOn(runOf(at200))).toBe(false)
  expect(runOf(at200).auto).toMatchObject({ offWhy: 'limite de 200 choix atteinte' })
  // L'auto éteint, la mission a été en auto : rien n'est coupé, ni retour à 30.
  const at201 = declare(at200, 1, 200, T0 + 5)
  expect(runOf(at201).decided).toHaveLength(201)
  expect(runOf(at201).decided![0]!.what).toBe('Choix 0')
  // La pause à la limite se notifie, au texte fixé.
  expect(autoNotices(at199, at200)).toEqual(['Mission Boutique : auto en pause (limite de 200 choix atteinte)'])
  // Coupé par la personne : pareil.
  const cut = declare(switchOffAuto(declare(on, 40, 0, T0 + 3), T0 + 4)!.board, 5, 40, T0 + 5)
  expect(runOf(cut).decided).toHaveLength(45)
})

test('La pause vient au passage des 200 choix : rallumé ensuite par deux clics, l’auto ne retombe pas à l’appel suivant', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  const paused = declare(on, 200, 0, T0 + 3)
  expect(isAutoOn(runOf(paused))).toBe(false)
  const relit = switchOnAuto(paused, 'sa', T0 + 4)!.board
  expect(isAutoOn(runOf(relit))).toBe(true)
  // Un appel sans choix, puis un choix de plus : l'auto reste allumé, rien n'est coupé.
  const noted = applyReport(relit, { note: 'un pas' }, T0 + 5).board
  expect(isAutoOn(runOf(noted))).toBe(true)
  const more = declare(noted, 1, 200, T0 + 6)
  expect(isAutoOn(runOf(more))).toBe(true)
  expect(runOf(more).decided).toHaveLength(201)
})

test('Un état auto abîmé dans les deux copies reste à la mission : il a été en auto, et la fusion ne coupe aucun de ses choix', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  const many = declare(on, 300, 0, T0 + 3)
  for (const auto of [{ onAt: 'bad' }, 'x', null]) {
    const damaged: Board = { ...many, runs: many.runs.map(r => ({ ...r, auto }) as unknown as Run) }
    const merged = mergeBoards(damaged, damaged)
    expect(runOf(merged).auto).toEqual(auto)
    expect(runOf(merged).decided).toHaveLength(300)
    // Le choix suivant n'en coupe aucun.
    expect(runOf(declare(merged, 1, 300, T0 + 4)).decided).toHaveLength(301)
  }
})

test('Au-delà de 1 000 choix avant le rapport, un nouveau choix est refusé avec un message, jamais un ancien coupé', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  let board = on
  for (let i = 0; i < 1000; i += 250) board = declare(board, 250, i, T0 + 3 + i)
  expect(runOf(board).decided).toHaveLength(1000)
  const refused = applyReport(board, { decided: [{ what: 'Choix de trop' }] }, T0 + 2000)
  expect(runOf(refused.board).decided).toHaveLength(1000)
  expect(runOf(refused.board).decided!.some(d => d.what === 'Choix de trop')).toBe(false)
  expect(refused.text).toContain('1000 choices at most')
})

test('Une fois le rapport validé, une mission qui a été en auto garde les 200 choix les plus récents', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  const many = declare(on, 250, 0, T0 + 3)
  // La mission arrive au compte rendu, que la personne valide.
  const atReport = applyReport(many, { fix: { phase: 'compte-rendu', step: 'validate' } }, T0 + 4).board
  const validated = validateReport(atReport, T0 + 5)!.board
  expect(runOf(validated).decided).toHaveLength(250)
  const after = declare(validated, 1, 250, T0 + 6)
  expect(runOf(after).decided).toHaveLength(200)
  expect(runOf(after).decided!.at(-1)!.what).toBe('Choix 250')
})

/** Le groupe B du lot confié à la session « lb », qui relaie `items` comme choix faits sans la personne. */
const relayedFromB = (board: Board, items: { what: string; why?: string }[], at = T0 + 5) => {
  const sent: Board = { ...board, runs: board.runs.map(r => ({ ...r, groups: r.groups!.map(g => (g.id === 'B' ? { ...g, linked: { at: T0 + 3, session: 'lb' } } : g)) })) }
  const relay = applyRelay(applyRelay(null, runOf(sent).id, 'lb', { kind: 'start', group: 'B' }, T0 + 4), runOf(sent).id, 'lb', { kind: 'decided', items }, at) as Relay
  return { sent, relay }
}

test('En auto, les choix venus du relais d’un worker prennent l’origine « choix de worker », affichés comme gardés ; hors auto, aucune origine', () => {
  const { sent, relay } = relayedFromB(switchOnAuto(lot(), 'sa', T0 + 2)!.board, [{ what: 'Choix de B', why: 'raison' }])
  const file = decidedFileText(runOf(sent), relay)
  expect(file).toContain('Choix de B — raison (choix de worker, groupe B')
  // Rendu, le groupe verse ses choix dans la mission, avec leur origine.
  const back = applyReport(sent, { set: [{ id: 't2', status: 'done' }], returned: ['B'] }, T0 + 6, { relay }).board
  expect(runOf(back).decided!.find(d => d.what === 'Choix de B')).toMatchObject({ origin: 'linked-session' })
  // Une mission qui n'a jamais été en auto : rien ne change, ni origine ni regroupement.
  const plain = relayedFromB(lot(), [{ what: 'Choix de B', why: 'raison' }])
  expect(decidedFileText(runOf(plain.sent), plain.relay)).toContain('Choix de B — raison (groupe B,')
  const plainBack = applyReport(plain.sent, { set: [{ id: 't2', status: 'done' }], returned: ['B'] }, T0 + 6, { relay: plain.relay }).board
  expect(runOf(plainBack).decided!.find(d => d.what === 'Choix de B')!.origin).toBeUndefined()
  expect(reportFacts(runOf(plainBack)).join('\n')).not.toContain('by origin')
})

test('Au retour d’un groupe, tous ses choix relayés sont gardés, même au-delà de 1 000', () => {
  let board = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  for (let i = 0; i < 1000; i += 250) board = declare(board, 250, i, T0 + 3 + i)
  const { sent, relay } = relayedFromB(board, [{ what: 'Relayé un' }, { what: 'Relayé deux' }], T0 + 2000)
  const back = applyReport(sent, { set: [{ id: 't2', status: 'done' }], returned: ['B'] }, T0 + 2001, { relay }).board
  expect(runOf(back).decided).toHaveLength(1002)
  expect(runOf(back).decided!.some(d => d.what === 'Relayé deux')).toBe(true)
})

test('« ✓ Clore la mission » avant la validation du rapport ne vaut pas validation : aucun choix n’est coupé', () => {
  const many = declare(switchOnAuto(lot(), 'sa', T0 + 2)!.board, 250, 0, T0 + 3)
  const atReport = applyReport(many, { fix: { phase: 'compte-rendu', step: 'validate' } }, T0 + 4).board
  const closed = finishActive(atReport, T0 + 5)!.board
  expect(runOf(closed).reportValidatedAt).toBeUndefined()
  expect(runOf(mergeBoards(closed, many)).decided).toHaveLength(250)
  // Validé par la personne : la marque tient à la fusion, et la coupe à 200 vient ensuite.
  const validated = validateReport(atReport, T0 + 5)!.board
  expect(runOf(mergeBoards(many, validated)).reportValidatedAt).toBe(T0 + 5)
})

test('Un rapport validé puis rouvert (retour en arrière) n’est plus validé : aucun choix n’est coupé avant la nouvelle validation', () => {
  const many = declare(switchOnAuto(lot(), 'sa', T0 + 2)!.board, 150, 0, T0 + 3)
  const atReport = applyReport(many, { fix: { phase: 'compte-rendu', step: 'validate' } }, T0 + 4).board
  const validated = validateReport(atReport, T0 + 5)!.board
  const reopened = applyReport(validated, { fix: { phase: 'implement' } }, T0 + 6).board
  const more = declare(reopened, 100, 150, T0 + 7)
  expect(runOf(more).decided).toHaveLength(250)
  expect(runOf(mergeBoards(more, validated)).decided).toHaveLength(250)
})

test('Un rapport validé, rouvert puis fini par « ✓ Clore la mission » n’est plus validé : aucun choix n’est coupé', () => {
  const many = declare(switchOnAuto(lot(), 'sa', T0 + 2)!.board, 250, 0, T0 + 3)
  const atReport = applyReport(many, { fix: { phase: 'compte-rendu', step: 'validate' } }, T0 + 4).board
  const validated = validateReport(atReport, T0 + 5)!.board
  // Passé à la livraison, puis revenu au compte rendu : la phase est rouverte.
  const ahead = applyReport(validated, { fix: { phase: 'project:version' } }, T0 + 6).board
  const reopened = applyReport(ahead, { fix: { phase: 'compte-rendu' } }, T0 + 6).board
  expect(runOf(reopened).phases.find(p => p.skill === 'compte-rendu')!.status).toBe('active')
  const closed = finishActive(reopened, T0 + 7)!.board
  expect(runOf(mergeBoards(closed, many)).decided).toHaveLength(250)
  // Une autre copie, plus ancienne (la copie gardée est la close), qui porte un choix de plus :
  // l'union les garde tous, sans coupe à 200.
  const other = declare(reopened, 1, 250, T0 + 6)
  expect(runOf(other).updatedAt).toBeLessThan(runOf(closed).updatedAt)
  expect(runOf(mergeBoards(closed, other)).decided).toHaveLength(251)
})

test('Un choix remis en vigueur sous le texte d’un choix retiré reste en vigueur à la fusion', () => {
  const board = applyReport(switchOnAuto(lot(), 'sa', T0 + 2)!.board, { decided: [{ what: 'X' }] }, T0 + 3).board
  const swapped = applyReport(board, { withdrawn: [{ what: 'X', why: 'non', replacedBy: 'Y' }] }, T0 + 4).board
  const back = applyReport(swapped, { withdrawn: [{ what: 'Y', why: 'finalement', replacedBy: 'X' }] }, T0 + 5).board
  const inForce = (b: Board) => runOf(b).decided!.filter(d => d.withdrawnAt === undefined).map(d => d.what)
  expect(inForce(back)).toEqual(['X'])
  for (const merged of [mergeBoards(back, board), mergeBoards(board, back), mergeBoards(back, back)]) expect(inForce(merged)).toEqual(['X'])
})


test('En auto, la question répondue et le choix qu’elle remplace se retirent dans le même appel, comme le dit la consigne', () => {
  const asked = applyReport(switchOnAuto(lot(), 'sa', T0 + 2)!.board, { decided: [{ what: 'Cache en mémoire', origin: 'recommendation' }], waiting: [{ id: 'q1', ticket: 't2', text: 'Quel cache ?' }] }, T0 + 3).board
  // L'appel que dicte la phrase d'une question répondue (`autoNote`) : la question et le choix remplacé, ensemble.
  const out = applyReport(asked, { waiting: [{ id: 'q1', answered: true }], withdrawn: [{ what: 'Cache en mémoire', why: 'réponse à q1 : cache sur disque (série 4)' }] }, T0 + 4)
  expect((runOf(out.board).waiting ?? []).map(q => q.id)).not.toContain('q1')
  // Sans replacedBy, la réponse de l'utilisateur ne devient pas un choix « Décidé sans toi ».
  expect(runOf(out.board).decided!.filter(d => d.withdrawnAt === undefined)).toEqual([])
  expect(runOf(out.board).decided!.find(d => d.what === 'Cache en mémoire')!.withdrawnWhy).toBe('réponse à q1 : cache sur disque (série 4)')
  // Cas limite : un retrait dont le texte ne correspond à aucun choix en vigueur est dit, la question retirée quand même.
  const miss = applyReport(asked, { waiting: [{ id: 'q1', answered: true }], withdrawn: [{ what: 'Cache en memoire', why: 'réponse à q1' }] }, T0 + 4)
  expect((runOf(miss.board).waiting ?? []).map(q => q.id)).not.toContain('q1')
  expect(miss.text).toContain('"withdrawn": no choice in force reads "Cache en memoire"')
  expect(runOf(miss.board).decided!.filter(d => d.withdrawnAt === undefined).map(d => d.what)).toEqual(['Cache en mémoire'])
})
test('Un retrait dont le remplaçant a le même texte que le choix retiré le remplace bien', () => {
  const board = applyReport(switchOnAuto(lot(), 'sa', T0 + 2)!.board, { decided: [{ what: 'Cache en mémoire', why: 'ancienne raison' }] }, T0 + 3).board
  const out = applyReport(board, { withdrawn: [{ what: 'Cache en mémoire', why: 'nouvelle raison', replacedBy: 'Cache en mémoire' }] }, T0 + 4).board
  const inForce = runOf(out).decided!.filter(d => d.what === 'Cache en mémoire' && d.withdrawnAt === undefined)
  expect(inForce).toHaveLength(1)
})

test('Au plafond, un retrait avec remplaçant laisse le choix d’origine en vigueur et le dit', () => {
  let board = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  for (let i = 0; i < 1000; i += 250) board = declare(board, 250, i, T0 + 3 + i)
  const out = applyReport(board, { withdrawn: [{ what: 'Choix 3', why: 'faux', replacedBy: 'Choix neuf' }] }, T0 + 2000)
  expect(runOf(out.board).decided!.find(d => d.what === 'Choix 3')!.withdrawnAt).toBeUndefined()
  expect(out.text).toContain('kept in force')
})

/** Les lignes des faits du compte rendu qui parlent des choix (comptes, liste, sensibles). */
const choiceLines = (facts: string[]) => facts.filter(l => /choices reported|Choices reported|No choice was reported|Sensitive choices/.test(l))

/** Les lignes des choix aux faits du compte rendu avec le fichier des choix : la ligne des comptes, puis ses groupes en lignes courtes. */
const choiceBlock = (facts: string[]) => {
  const start = facts.findIndex(l => l.includes('choices reported as made without the user'))
  if (start < 0) return []
  const end = facts.findIndex((l, i) => i > start && !l.startsWith('  '))
  return facts.slice(start, end < 0 ? undefined : end)
}

test('Avec le fichier des choix, les faits du compte rendu donnent les comptes par origine, le compte des sensibles et le chemin, puis les choix groupés en lignes courtes', () => {
  const sensitive = applyReport(switchOnAuto(lot(), 'sa', T0 + 2)!.board, { decided: [{ what: 'Zone sensible : garder la copie', why: 'la plus prudente', origin: 'recommendation' }] }, T0 + 3).board
  const board = declare(declare(sensitive, 29, 0, T0 + 3, 'recommendation'), 30, 30, T0 + 4, 'skipped-validation')
  const facts = reportFacts(runOf(board), 0, '/h/.claude/flow-board/choix/r.md')
  const lines = choiceLines(facts)
  expect(lines).toHaveLength(1)
  expect(lines[0]).toContain('- 60 choices reported as made without the user (30 « reco prise », 30 « validation sautée », 0 « choix de worker », 0 without origin), 1 of them sensitive (their text starts with « Zone sensible : »), listed below in the groups of « Décidé sans toi », each in a short line (its text and reason, cut with « … » beyond 160 characters), at most 12 per group.')
  expect(lines[0]).toContain('The file of declared choices, /h/.claude/flow-board/choix/r.md, stays the reference (each with its reason and origin; it also holds the choices relayed by the workers, so it can list more than these counts): open it only for a cut choice, the rest of a group, or a choice beyond these counts')
  expect(lines[0]).toContain('Group them by origin')
  expect(lines[0]).toContain('The sensitive ones go first and apart, under « Zone sensible, tranché en auto », and nowhere else.')
  // Les groupes du rapport, « Zone sensible » en tête, puis une origine chacun ; 12 choix au plus, puis le compte des autres et le chemin.
  expect(choiceBlock(facts).slice(1)).toEqual([
    '  - « Zone sensible, tranché en auto » (1):',
    '    - Zone sensible : garder la copie — la plus prudente',
    '  - « Reco prise » (29):',
    ...Array.from({ length: 12 }, (_, i) => `    - Choix ${i}`),
    '    - et 17 autres : /h/.claude/flow-board/choix/r.md',
    '  - « Validation sautée » (30):',
    ...Array.from({ length: 12 }, (_, i) => `    - Choix ${30 + i}`),
    '    - et 18 autres : /h/.claude/flow-board/choix/r.md',
  ])
  // Sans choix sensible ni origine : ni la consigne des sensibles, ni le regroupement ; un seul groupe, « Autres ».
  const plainFacts = reportFacts(runOf(declare(lot(), 3, 0, T0 + 4)), 0, '/f.md')
  const plain = choiceLines(plainFacts)
  expect(plain[0]).toContain('0 of them sensitive')
  expect(plain[0]).not.toContain('Zone sensible, tranché en auto')
  expect(plain[0]).not.toContain('Group them by origin')
  expect(choiceBlock(plainFacts).slice(1)).toEqual(['  - « Autres » (3):', '    - Choix 0', '    - Choix 1', '    - Choix 2'])
  // Avec le fichier mais sans choix : la ligne d'avant.
  expect(choiceLines(reportFacts(runOf(lot()), 0, '/f.md'))).toEqual(['- No choice was reported as made without the user: check the work for any, and put them in « Décidé sans toi ».'])
})

test('Avec le fichier des choix, un choix long est coupé à 160 caractères par « … », raison comprise ; un choix de 160 tout juste reste entier', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  const exact = 'é'.repeat(160)
  const board = applyReport(on, { decided: [{ what: 'a'.repeat(150), why: 'b'.repeat(40), origin: 'recommendation' }, { what: exact, origin: 'recommendation' }] }, T0 + 3).board
  const block = choiceBlock(reportFacts(runOf(board), 0, '/f.md'))
  const cut = `    - ${'a'.repeat(150)} — ${'b'.repeat(6)}…`
  expect(block.slice(1)).toEqual(['  - « Reco prise » (2):', cut, `    - ${exact}`])
  expect(Array.from(cut.slice('    - '.length))).toHaveLength(160)
})

test('Avec le fichier des choix, la partie des choix d’une mission de 60 choix dont 30 sensibles reste bornée par ses lignes courtes', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  const long = (i: number) => `Choix numéro ${i}, avec une raison longue comme celles d’une vraie mission en auto, recopiée jusqu’ici`
  const sensitive = applyReport(on, { decided: Array.from({ length: 30 }, (_, i) => ({ what: `Zone sensible : ${long(i)}`, why: long(i), origin: 'recommendation' })) }, T0 + 3).board
  const board = applyReport(sensitive, { decided: Array.from({ length: 30 }, (_, i) => ({ what: long(100 + i), why: long(i), origin: 'skipped-validation' })) }, T0 + 4).board
  const block = choiceBlock(reportFacts(runOf(board), 0, '/h/.claude/flow-board/choix/mwaycj2c-74y5.md'))
  expect(block[0]).toContain('30 of them sensitive')
  // Deux groupes de 12 lignes de 160 caractères au plus, et leurs « et 18 autres ».
  expect(block.slice(1).every(l => Array.from(l).length <= 160 + '    - '.length)).toBe(true)
  expect(block.filter(l => l.startsWith('    - et 18 autres : '))).toHaveLength(2)
  expect(block.join('\n').length).toBeLessThan(6000)
  // Sans le fichier, la même mission recopie bien plus.
  expect(choiceLines(reportFacts(runOf(board))).join('\n').length).toBeGreaterThan(10_000)
})

test('Sans fichier des choix, la partie des choix est celle d’avant, à l’octet près (3 choix, puis plus de 40)', () => {
  const three = applyReport(lot(), { decided: [{ what: 'Spec validée', origin: 'skipped-validation' }, { what: 'Option A', why: 'plus simple', origin: 'recommendation' }, { what: 'Sans origine' }] }, T0 + 2).board
  expect(choiceLines(reportFacts(runOf(three)))).toEqual([
    '- Choices reported as made without the user: Spec validée [origin: validation sautée]; Option A (because plus simple) [origin: reco prise]; Sans origine. Put every one in « Décidé sans toi », and add the ones missing from this list. Some have an origin: group « Décidé sans toi » by origin, one subheading each (« Reco prise », « Validation sautée » with the path or link of the validated text, « Choix de worker »), then the others under « Autres ».',
  ])
  const first = applyReport(switchOnAuto(lot(), 'sa', T0 + 2)!.board, { decided: [{ what: 'Zone sensible : garder la copie', why: 'la plus prudente', origin: 'recommendation' }] }, T0 + 3).board
  const many = declare(first, 41, 0, T0 + 4)
  const lines = choiceLines(reportFacts(runOf(many)))
  expect(lines).toHaveLength(3)
  expect(lines[0]).toBe('- 42 choices reported as made without the user (1 « reco prise », 0 « validation sautée », 0 « choix de worker », 41 without origin): only the 40 latest are listed below; the dashboard (⚑ Décidé sans toi) shows them all.')
  expect(lines[1]).toBe(
    `- Choices reported as made without the user: ${Array.from({ length: 40 }, (_, i) => `Choix ${i + 1}`).join('; ')}. Put every one in « Décidé sans toi », and add the ones missing from this list. Some have an origin: group « Décidé sans toi » by origin, one subheading each (« Reco prise », « Validation sautée » with the path or link of the validated text, « Choix de worker »), then the others under « Autres ».`,
  )
  expect(lines[2]).toBe('- Sensitive choices settled in auto (1), to list first and apart in « Décidé sans toi », under « Zone sensible, tranché en auto », and nowhere else: Zone sensible : garder la copie (because la plus prudente).')
})

test('Le fichier des choix porte tout ce que la liste recopiée portait : chaque choix en vigueur, sa raison, son origine et la marque « Zone sensible : »', () => {
  const board = applyReport(
    switchOnAuto(lot(), 'sa', T0 + 2)!.board,
    {
      decided: [
        { what: 'Zone sensible : garder la copie', why: 'la plus prudente', origin: 'recommendation' },
        { what: 'Spec validée', origin: 'skipped-validation' },
        { what: 'Retiré ensuite' },
      ],
    },
    T0 + 3,
  ).board
  const withdrawn = applyReport(board, { withdrawn: [{ what: 'Retiré ensuite', why: 'faux' }] }, T0 + 4).board
  const file = decidedFileText(runOf(withdrawn), null)
  expect(file).toContain('- Zone sensible : garder la copie — la plus prudente (reco prise,')
  expect(file).toContain('- Spec validée (validation sautée,')
  expect(file).not.toContain('Retiré ensuite')
  // Le retrait reste aux faits, dans sa ligne à part.
  expect(reportFacts(runOf(withdrawn), 0, '/f.md').join('\n')).toContain('Choices withdrawn during the mission (no longer in force; say so apart in « Décidé sans toi », with why): Retiré ensuite (faux).')
})

test('Les choix en zone sensible tranchés en auto sont tous donnés à part aux faits du compte rendu, même hors des 40 plus récents', () => {
  const first = applyReport(switchOnAuto(lot(), 'sa', T0 + 2)!.board, { decided: [{ what: 'Zone sensible : garder la copie', why: 'la plus prudente', origin: 'recommendation' }] }, T0 + 3).board
  const facts = reportFacts(runOf(declare(first, 50, 0, T0 + 4, 'recommendation'))).join('\n')
  expect(facts).toContain('- Sensitive choices settled in auto (1), to list first and apart in « Décidé sans toi », under « Zone sensible, tranché en auto », and nowhere else: Zone sensible : garder la copie (because la plus prudente).')
  // Sans choix sensible, la ligne n'est pas là.
  expect(reportFacts(runOf(declare(lot(), 3, 0, T0 + 4, 'recommendation'))).join('\n')).not.toContain('Sensitive choices settled in auto')
})

test('Le fichier des choix et les faits du compte rendu gardent l’origine, et demandent le regroupement par origine', () => {
  const board = applyReport(lot(), { decided: [{ what: 'Spec validée', origin: 'skipped-validation' }, { what: 'Option A', why: 'plus simple', origin: 'recommendation' }, { what: 'Sans origine' }] }, T0 + 2).board
  const file = decidedFileText(runOf(board), null)
  expect(file).toContain('- Spec validée (validation sautée,')
  expect(file).toContain('- Option A — plus simple (reco prise,')
  expect(file).toContain('- Sans origine (')
  const facts = reportFacts(runOf(board)).join('\n')
  expect(facts).toContain('Spec validée [origin: validation sautée]')
  expect(facts).toContain('Option A (because plus simple) [origin: reco prise]')
  expect(facts).toContain('group « Décidé sans toi » by origin')
  // Sans origine nulle part : la consigne d'avant, sans regroupement.
  const plain = applyReport(lot(), { decided: [{ what: 'Sans origine' }] }, T0 + 2).board
  expect(reportFacts(runOf(plain)).join('\n')).not.toContain('by origin')
})

test('En auto, la fusion de deux copies garde l’union des choix : un choix déclaré dans une copie n’est pas perdu parce que l’autre est plus récente', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  const here = declare(on, 3, 0, T0 + 3, 'recommendation')
  // L'autre copie, faite avant ces choix, en a déclaré d'autres et est plus récente.
  const there0: Board = { ...(JSON.parse(JSON.stringify(on)) as Board), session: 'sb' }
  const there = declare(there0, 2, 10, T0 + 9)
  const whats = (b: Board) => runOf(b).decided!.map(d => d.what).sort()
  expect(whats(mergeBoards(here, there))).toEqual(['Choix 0', 'Choix 1', 'Choix 10', 'Choix 11', 'Choix 2'])
  expect(whats(mergeBoards(there, here))).toEqual(['Choix 0', 'Choix 1', 'Choix 10', 'Choix 11', 'Choix 2'])
  // Un choix relu ou retiré dans une copie le reste après la fusion.
  const seen = applyReport(here, { withdrawn: [{ what: 'Choix 1', why: 'remplacé' }] }, T0 + 10).board
  const merged = mergeBoards(there, seen)
  expect(runOf(merged).decided!.find(d => d.what === 'Choix 1')!.withdrawnAt).toBe(T0 + 10)
  expect(runOf(merged).decided!.find(d => d.what === 'Choix 0')!.origin).toBe('recommendation')
  // Hors auto, la règle d'avant : la copie la plus récente.
  const plainHere = declare(lot(), 3, 0, T0 + 3)
  const plainThere = declare({ ...(JSON.parse(JSON.stringify(lot())) as Board), session: 'sb' }, 2, 10, T0 + 9)
  expect(whats(mergeBoards(plainHere, plainThere))).toEqual(['Choix 10', 'Choix 11'])
})

// En auto, un choix déclaré qui ressemble à un choix d'expérience (un libellé, un bouton, un texte
// montré, un emplacement, une mise en page, une notification) fait ajouter une ligne de rappel à la réponse ; le
// choix est enregistré tel quel, avec ou sans elle. Hors auto, la réponse ne change pas.
const EXPERIENCE_LINE = 'reads like an experience choice'

test('En auto, un libellé déclaré fait rappeler qu’un choix d’expérience revient à l’utilisateur ; le choix est enregistré', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  const out = applyReport(on, { decided: [{ what: 'Libellé « Aucune copie gardée » sur la page Missions', origin: 'recommendation' }] }, T0 + 3)
  expect(out.text).toContain(EXPERIENCE_LINE)
  expect(out.text).toContain('"waiting"')
  expect(runOf(out.board).decided!.map(d => d.what)).toEqual(['Libellé « Aucune copie gardée » sur la page Missions'])
})

test('En auto, un choix technique ne fait aucun rappel ; « question à boutons » n’est pas un bouton de l’interface ; le choix est enregistré', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  const out = applyReport(on, { decided: [{ what: 'Option A : un module à part pour le relais' }, { what: 'Découpage validé sans question à boutons' }] }, T0 + 3)
  expect(out.text).not.toContain(EXPERIENCE_LINE)
  expect(runOf(out.board).decided!.map(d => d.what)).toEqual(['Option A : un module à part pour le relais', 'Découpage validé sans question à boutons'])
})

test('Hors auto, un libellé déclaré ne change pas la réponse ; le choix est enregistré', () => {
  const out = applyReport(lot(), { decided: [{ what: 'Bouton « Annuler » retiré de la carte' }] }, T0 + 3)
  expect(out.text).not.toContain(EXPERIENCE_LINE)
  expect(runOf(out.board).decided!.map(d => d.what)).toEqual(['Bouton « Annuler » retiré de la carte'])
})

test('Dans un worker, le rappel dit d’envoyer la question au manager par SendMessage, sans "waiting" ; mots anglais et accents compris', () => {
  const line = experienceChoiceNotice([{ what: 'Layout of the Missions page kept' }, { what: 'Emplacement de l’alerte : page « À faire »' }, { what: 'Un module à part' }], true)
  expect(line).toContain('read like an experience choice')
  expect(line).toContain('SendMessage')
  // Regroupée avec les autres questions d'expérience, le ticket commité avec la recommandation : douze questions une par une avaient fait recopier la liste huit fois.
  expect(line).toContain('grouped with your other experience questions in one message at the end of the ticket, or in your report when it blocks nothing')
  expect(line).toContain('and commit the ticket: only what the question blocks waits')
  expect(line).not.toContain('"waiting"')
  expect(line).toContain('"Layout of the Missions page kept", "Emplacement de l’alerte : page « À faire »"')
  expect(line).not.toContain('Un module à part')
  expect(experienceChoiceNotice([{ what: 'Un module à part' }, { what: 'Remplacement du verrou' }], true)).toBe('')
})

test('Au plafond de 1 000 choix, un libellé refusé n’est pas nommé par le rappel, qui dirait le choix enregistré', () => {
  let board = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  for (let i = 0; i < 1000; i += 250) board = declare(board, 250, i, T0 + 3 + i)
  const refused = applyReport(board, { decided: [{ what: 'Bouton « Annuler » retiré de la carte' }] }, T0 + 2000)
  expect(refused.text).toContain('1000 choices at most')
  expect(refused.text).not.toContain(EXPERIENCE_LINE)
})

test('L’appel « waiting » que dicte le rappel, rejoué contre le modèle : la question est ouverte sur sa phase, son groupe ou son ticket', () => {
  const on = switchOnAuto(lot(), 'sa', T0 + 2)!.board
  const line = applyReport(on, { decided: [{ what: 'Libellé du bouton « Lancer »' }] }, T0 + 3)
  expect(line.text).toContain('{"waiting": [{"id": "<short id>", "phase" | "group" | "ticket": "<what it blocks>", "text": "<the question>"}]}')
  const asked = applyReport(
    line.board,
    {
      waiting: [
        { id: 'libelle-lancer', phase: 'implement', text: 'Quel libellé pour le bouton « Lancer » ?' },
        { id: 'libelle-groupe', group: 'A', text: 'Quel libellé pour le groupe A ?' },
        { id: 'libelle-ticket', ticket: 't2', text: 'Quel libellé pour le ticket t2 ?' },
      ],
    },
    T0 + 4,
  )
  expect(openQuestions(runOf(asked.board)).map(q => [q.id, q.blocks])).toEqual([
    ['libelle-lancer', { kind: 'phase', id: 'implement' }],
    ['libelle-groupe', { kind: 'group', id: 'A' }],
    ['libelle-ticket', { kind: 'ticket', id: 't2' }],
  ])
  // Le choix déclaré reste enregistré à côté de la question.
  expect(runOf(asked.board).decided!.map(d => d.what)).toEqual(['Libellé du bouton « Lancer »'])
})

test('En auto, un libellé envoyé comme remplaçant d’un choix retiré (`replacedBy`) fait aussi rappeler le choix d’expérience', () => {
  const on = applyReport(switchOnAuto(lot(), 'sa', T0 + 2)!.board, { decided: [{ what: 'Module à part' }] }, T0 + 3).board
  const out = applyReport(on, { withdrawn: [{ what: 'Module à part', why: 'revu', replacedBy: 'Bouton « Annuler » retiré de la carte' }] }, T0 + 4)
  expect(out.text).toContain('"Bouton « Annuler » retiré de la carte" reads like an experience choice')
  expect(runOf(out.board).decided!.some(d => d.what === 'Bouton « Annuler » retiré de la carte' && d.withdrawnAt === undefined)).toBe(true)
})
