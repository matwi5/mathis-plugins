import { expect, test } from 'claude-code/testing'

import { abandonDelivery, checkNote, failSentStep, finishUntidied, newDelivery, noRemoteNote, parseDelivery, reportStep, retryStep, startStep, type Delivery } from '../hooks/delivery.ts'

// La livraison lancée sans dépôt distant, gardée : sa marque et sa version. Invariant : « […] la marque « sans distant » de la
// livraison, posée une fois à sa création, n'apparaît ni ne disparaît jamais d'une livraison gardée qui se relit, et un mod
// qui ne connaît pas cette marque lit cette livraison « illisible ». »

const M = [{ id: 'm1', title: 'Mission', validatedAt: 1 }]

/** Ce que le magasin garde, relu : le JSON écrit, puis `parseDelivery`. */
const kept = (d: Delivery | null): Delivery | null => parseDelivery(JSON.parse(JSON.stringify(d)))
const marked = (): Delivery => newDelivery('d1', M, false, 1, true)
const plain = (): Delivery => newDelivery('d1', M, false, 1)

test('sans distant : version 2, marquée, jamais de pull request, même sur un projet dit sur GitHub ; ordinaire : version 1, sans marque', () => {
  expect(newDelivery('d1', M, true, 1, true)).toMatchObject({ v: 2, isNoRemote: true })
  expect(newDelivery('d1', M, true, 1, true).steps.map(s => s.key)).toEqual(['version', 'push', 'project', 'rangement'])
  const d = newDelivery('d1', M, true, 1)
  expect(d.v).toBe(1)
  expect('isNoRemote' in d).toBe(false)
  expect(d.steps.map(s => s.key)).toEqual(['version', 'push', 'pr', 'project', 'rangement'])
})

test('relue : version 1 sans marque, une livraison ordinaire, telle qu’avant', () => {
  const d = plain()
  expect(kept(d)).toEqual(d)
  expect('isNoRemote' in kept(d)!).toBe(false)
})

test('relue : version 2 avec la marque vraie, une livraison sans distant', () => {
  const d = marked()
  expect(kept(d)).toEqual(d)
  expect(kept(d)).toMatchObject({ v: 2, isNoRemote: true })
})

test('relue : version et marque qui ne vont pas ensemble, autre version, ou une pull request sans distant : illisible', () => {
  const raw = JSON.parse(JSON.stringify(marked()))
  const { isNoRemote: _mark, ...bare } = raw
  expect(parseDelivery(bare)).toBeNull()
  for (const over of [{ v: 1 }, { v: 1, isNoRemote: false }, { v: 1, isNoRemote: null }, { isNoRemote: false }, { isNoRemote: 'true' }, { isNoRemote: 1 }, { isNoRemote: null }, { v: 3 }, { v: '2' }, { v: undefined }]) expect(parseDelivery({ ...raw, ...over })).toBeNull()
  expect(parseDelivery({ ...raw, steps: [{ key: 'version', status: 'todo' }, { key: 'push', status: 'todo' }, { key: 'pr', status: 'todo' }, { key: 'project', status: 'todo' }] })).toBeNull()
})

// La marque et la version à chaque transition, relues du magasin entre deux.

const started = (d: Delivery): Delivery => startStep(d, 'version', 2)!
const failed = (d: Delivery): Delivery => reportStep(started(d), 'version', false, 'raté', 3)!
const shipped = (d: Delivery): Delivery => {
  for (const key of ['version', 'push', 'project'] as const) d = kept(reportStep(kept(startStep(d, key, 2))!, key, true, '', 3))!
  return d
}

for (const [name, go] of [
  ['étape lancée', started],
  ['étape rendue faite, puis relue après un rechargement et la suivante lancée', d => startStep(kept(reportStep(kept(started(d))!, 'version', true, '', 3))!, 'push', 4)!],
  ['étape rendue échouée', failed],
  ['envoi refusé par le moteur', d => failSentStep(started(d), 'd1', 'version', 2, 3)!],
  ['étape réessayée', d => retryStep(failed(d))!],
  ['abandonnée', d => abandonDelivery(failed(d), 4)!],
  ['finie sans ranger', d => finishUntidied(shipped(d), 5)!],
  ['rangement rendu fait : la livraison finie', d => reportStep(startStep(shipped(d), 'rangement', 5)!, 'rangement', true, '', 6)!],
] as [string, (d: Delivery) => Delivery][])
  test(`la marque et la version survivent, et n’apparaissent jamais sur une livraison ordinaire : ${name}`, () => {
    const out = go(marked())
    expect(out).toMatchObject({ v: 2, isNoRemote: true })
    expect(kept(out)).toEqual(out)
    const other = go(plain())
    expect(other.v).toBe(1)
    expect('isNoRemote' in kept(other)!).toBe(false)
  })

test('le texte joint : au push, le déroulé du CLAUDE.md ou un échec ; aux deux autres étapes, ni distant ni push de sa propre initiative', () => {
  expect(noRemoteNote('push')).toBe(
    "This project delivers without a remote of this working folder: the user ticked « Livrer sans dépôt distant ». Follow the procedure this project's CLAUDE.md gives for this command, and do only what it says: on your own initiative, never add a remote to this working folder and never push this folder. If the CLAUDE.md gives no procedure for this command, do nothing and report the step as failed, saying so.",
  )
  for (const key of ['version', 'project'] as const)
    expect(noRemoteNote(key)).toBe("This project delivers without a remote of this working folder: on your own initiative, never add a remote to it and never push it; do only what this project's CLAUDE.md says.")
})

test('« ↻ Demander l’issue » : sans distant, le déroulé du CLAUDE.md et la phrase redite, pas « la branche distante » ; ordinaire, le texte d’avant', () => {
  const text = checkNote(marked(), 'push')
  expect(text).not.toContain('la branche distante')
  expect(text).toContain('le déroulé du CLAUDE.md de ce projet')
  expect(text).toMatch(/ne le relie ni ne le pousse jamais d’office/)
  expect(text).toContain('{"delivery": {"step": "push", "ok": true ou false')
  expect(checkNote(plain(), 'push')).toBe(
    `L'étape /project:push de la livraison lancée chez le COO n'a pas rendu son issue. Ne la refais pas : vérifie seulement si elle a réussi (git log, git status, la branche distante, la PR), puis rends-la par l'outil flow : {"delivery": {"step": "push", "ok": true ou false, "detail": "<ce que tu as constaté>"}}.`,
  )
})
