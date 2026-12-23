import { expect, mock, test } from 'claude-code/testing'

import { judgedTicketList, ticketList } from '../hooks/decoupage.ts'
import { experienceChoiceNotice } from '../hooks/relay.ts'
import { unparsedCallText } from '../hooks/tool-schema.ts'

const UNPARSED_CALL_KEY = '__unparsedToolInput'

// Rétro « Pistes de rétro » : trois textes de l'outil flow trompaient la session qui les lisait. Un appel dont le
// JSON ne se lisait pas recevait une réponse entière (8 829 signes) qui finissait par « unknown to flow-board » ;
// une validation sautée déclarée en auto (« validé sans bouton ») revenait comme un choix d'expérience ; et un
// worker renvoyait au manager le drapeau « Jugement » d'un ticket que la mission portait déjà.

const TOOL = 'mcp__flow-board__flow'
const LOT = {
  tickets: [
    { id: 'a1', name: 'Code', files: ['src/a.ts'] },
    { id: 'b1', name: 'Doc', files: ['docs/b.md'] },
  ],
  groups: [
    { id: 'A', name: 'Code', tickets: ['a1'] },
    { id: 'B', name: 'Doc', tickets: ['b1'] },
  ],
}

/** Le faux moteur, en `$.store` seul (le fichier commun donné absent). */
const world = (on: any) => {
  const mem: Record<string, unknown> = {}
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: 'session-A' }))
  on('session.root', () => ({ value: 'C:/proj' }))
  on('session.repo', () => ({ value: { root: 'C:/proj', remote: null, internal: false, name: null } }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('fs.exists', () => ({ value: false }) as any)
  on('fs.read', (_$: unknown, e: { path: string }) => {
    throw new Error(`ENOENT ${e.path}`)
  })
}

const result = async ($: any, call: Record<string, unknown>): Promise<string> =>
  ((await $.tool.call({ tool: TOOL, ...call } as any)) as { result: string }).result

test('un appel au JSON illisible ne reçoit que la phrase qui le dit ; rien de l’appel n’est appliqué', async ($, on) => {
  mock.clock(on, { now: 80_000_000 })
  world(on)
  await $.session.start({ cwd: '', surface: null, isInteractive: true })
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...LOT } as any)
  const before = await result($, {})
  // Le moteur pose la clé quand l'appel ne se lit pas ; un champ lu à côté ne doit rien changer non plus.
  const unparsed = await result($, { [UNPARSED_CALL_KEY]: '{"set": [{"id": "a1", "status": "done"}', set: [{ id: 'a1', status: 'done' }] })
  expect(unparsed).toBe(unparsedCallText({ [UNPARSED_CALL_KEY]: 'x' }))
  expect(unparsed).toContain('not valid JSON')
  expect(unparsed).not.toContain('unknown to')
  expect(unparsed).not.toContain('Boutique')
  expect(await result($, {})).toBe(before)
})

test('une clé réellement inconnue garde le texte d’aujourd’hui, et sans la clé du moteur le texte est vide', () => {
  expect(unparsedCallText({ set: [] })).toBe('')
  expect(unparsedCallText({ [UNPARSED_CALL_KEY]: undefined })).toBe('')
})

test('chez le manager : un choix « validation sautée » qui dit « bouton » n’est plus compté, une reco prise l’est toujours', () => {
  const skipped = [{ what: 'Spec validée sans bouton (travail/x/spec.md)', origin: 'skipped-validation' }]
  expect(experienceChoiceNotice(skipped, false)).toBe('')
  const reco = [{ what: 'Le bouton « Lancer » passe à gauche', origin: 'recommendation' }]
  expect(experienceChoiceNotice(reco, false)).toContain('reads like an experience choice')
  expect(experienceChoiceNotice([...skipped, ...reco], false)).toContain('"Le bouton « Lancer » passe à gauche" reads')
})

// L'indice avait sonné à faux quatre fois dans une même mission : un invariant déclaré par réglage qui parlait d'un
// texte montré, et deux choix de worker sur la documentation.
test('l’indice « choix d’expérience » : jamais sur un invariant déclaré par réglage, ni sur un mot d’interface dans une proposition qui nomme un document ou un brief', () => {
  const hint = (what: string) => experienceChoiceNotice([{ what, origin: 'recommendation' }], false)
  // Le choix des pistes qui était juste reste compté.
  expect(hint('le bouton d’avis envoie un texte fixe')).toContain('reads like an experience choice')
  // Un invariant déclaré par la case « Invariant d'un ticket », seul ou derrière « Zone sensible : ».
  for (const what of [
    'Réglage : Invariant d\'un ticket : le texte montré ne perd jamais une ligne',
    'Zone sensible : Réglage : Invariant d\'un ticket : le texte montré ne perd jamais une ligne',
    'Zone sensible : Réglage : Invariant d’un ticket : le bouton ne supprime jamais rien',
  ])
    expect([what, hint(what)]).toEqual([what, ''])
  // Une autre case garde l'indice comme avant.
  expect(hint('Réglage : Décision déjà prise contredite : le bouton passe à gauche')).toContain('reads like an experience choice')
  // Un mot d'interface dans une proposition qui nomme un fichier de documentation ou un brief ne compte plus.
  for (const what of ['l’index des boutons du README', 'le brief dit quand le bouton paraît', 'la liste des boutons de docs/vue.md', 'les libellés du CHANGELOG'])
    expect([what, hint(what)]).toEqual([what, ''])
  // Il compte toujours dans une autre proposition du même texte.
  expect(hint('le README est à jour ; le bouton passe à gauche')).toContain('reads like an experience choice')
  expect(hint('le bouton passe à gauche, comme le dit le README')).toContain('reads like an experience choice')
})

test('dans un worker : même tri par origine', () => {
  expect(experienceChoiceNotice([{ what: 'Découpage validé sans bouton', origin: 'skipped-validation' }], true)).toBe('')
  expect(experienceChoiceNotice([{ what: 'Un bouton de plus sur la carte', origin: 'recommendation' }], true)).toContain('send it to your manager by SendMessage')
  // Un choix sans origine reste compté, comme avant.
  expect(experienceChoiceNotice([{ what: 'Un bouton de plus sur la carte' }], true)).toContain('reads like an experience choice')
})

test('le brief d’un groupe dit le drapeau « Jugement » posé ticket par ticket, et rien sans drapeau à true', () => {
  const run = { tickets: [{ id: '01', name: 'Revoir le module', judgment: true }, { id: '02', name: 'Code', judgment: false }, { id: '03', name: 'Doc' }] } as any
  const list = judgedTicketList(run, ['01', '02', '03'])
  expect(list).toContain('1) 01 — Revoir le module (Jugement : oui, drapeau posé)')
  expect(list).toContain('2) 02 — Code ;')
  expect(list).toContain('3) 03 — Doc')
  expect(list).not.toContain('02 — Code (Jugement')
  expect(list).toContain('ne le renvoie pas au manager')
  // Sans ticket au drapeau posé, la liste est celle d'avant, sans phrase de plus.
  expect(judgedTicketList(run, ['02', '03'])).toBe(ticketList(run, ['02', '03']))
})
