// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { cooStatement, statementText, type CooPluginPistes } from '../hooks/coo.ts'
import { emptyBoard } from '../hooks/model.ts'
import { emptyWaitlist } from '../hooks/pistes.ts'
import { emptyPluginPistes } from '../hooks/pistes-plugins.ts'
import { openCoo, settle, start, world, writeBoard, type World } from './monde-coordination.ts'
import { storageMode } from './stockage.ts'

// Le relevé du COO dit combien de pistes pour mathis-plugins attendent d'être transmises, d'après ce que l'écrivain de
// leur fichier a lu à sa dernière application, sans relire le fichier.

const T0 = 1_100_000_000
/** Le nom des fichiers du projet de ces tests (racine vide) sur ce poste, comme `coordinationName`. */
const PROJECT = 'sans-projet-811c9dc5'
const isFileMode = storageMode() === 'fichier'

const said = (pluginPistes?: CooPluginPistes): string => statementText(cooStatement({ ...emptyBoard('', 'p') }, { now: T0, ...(pluginPistes ? { pluginPistes } : {}) }))

// ─── Le texte du relevé (pur) ─────────────────────────────────────────────

test('aucune piste à transmettre, ou le fichier pas encore lu depuis le démarrage : rien', () => {
  expect(said({ state: 'read', pending: 0 })).not.toMatch(/mathis-plugins/)
  expect(said()).not.toMatch(/mathis-plugins/)
})

test('une piste à transmettre : une ligne au singulier, qui nomme le bouton sans question à boutons', () => {
  expect(said({ state: 'read', pending: 1 })).toContain('1 piste for mathis-plugins waits to be handed over: the retros of this project found it for mathis-plugins, not for this project, apart from the retro waitlist. Name to the user the button « 📋 Pistes pour mathis-plugins (1) » (Coordination view, page « Pistes »), never a question with buttons.')
})

test('plusieurs : une ligne avec leur nombre', () => {
  expect(said({ state: 'read', pending: 3 })).toContain('3 pistes for mathis-plugins wait to be handed over: the retros of this project found them for mathis-plugins, not for this project')
  expect(said({ state: 'read', pending: 3 })).toContain('« 📋 Pistes pour mathis-plugins (3) »')
})

test('un fichier illisible ou d’un autre projet : une ligne qui le dit, et que rien n’est transmis', () => {
  expect(said({ state: 'unread' })).toContain('The file of the pistes for mathis-plugins could not be read, or is of another project: nothing is handed over')
})

test('un fichier qui a perdu ce que la dernière écriture y avait mis, ou une trace illisible : chacun sa ligne, jamais « illisible » ; des boîtes à part illisibles : leur nombre', () => {
  const lost = said({ state: 'unread', cause: 'lost', aside: '/h/flow-board/pistes-plugins/p.illisible-1.json' })
  expect(lost).toContain('no longer holds what the dashboard last wrote to it')
  expect(lost).toContain('p.illisible-1.json')
  expect(lost).not.toContain('could not be read, or is of another project')
  const trace = said({ state: 'unread', cause: 'trace', trace: '/h/flow-board/pistes-plugins/p.dernier.json' })
  expect(trace).toContain("The trace of the dashboard's last write of the pistes for mathis-plugins")
  expect(trace).toContain('the file itself may be sound')
  expect(trace).not.toContain('could not be read, or is of another project')
  expect(said({ state: 'read', pending: 0, boxesUnread: 2 })).toContain('2 side box(es) of pistes for mathis-plugins could not be read')
})

// ─── Dans le monde du moteur : ce que l'écrivain a lu, jamais relu ─────────

const piste = (id: string) => ({ id, retro: id.slice(0, id.indexOf('/')), by: id.slice(0, id.indexOf('/')), at: T0, state: 'pending', history: [], plugin: 'flow-board', severity: 'moyenne', text: 'Constat, puis correction', files: [], context: 'flow-board 0.92.0' })
const putFile = (w: World, text: string) => {
  w.files[`flow-board/pistes-plugins/${PROJECT}.json`] = text
}
const statement = async ($: any): Promise<string> => JSON.stringify(await $.prompt.submit({ text: 'où en est-on ?', origin: { kind: 'composer' } } as any))

test('le relevé dit le nombre que l’écrivain a lu à sa dernière application, faite à chaque message comme pour la liste d’attente ; un fichier devenu illisible, le relevé suivant le dit', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  w.ids.now = 'session-COO'
  writeBoard(w, b => b)
  w.files[`flow-board/pistes/${PROJECT}.json`] = JSON.stringify(emptyWaitlist(''))
  w.mem['coo-pistes:'] = emptyWaitlist('')
  putFile(w, JSON.stringify({ ...emptyPluginPistes(''), pistes: [piste('rA/p1'), piste('rA/p2')] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  if (!isFileMode) {
    // Sans dossier de Claude, pas de fichier : rien n'est dit.
    expect(await statement($)).not.toMatch(/for mathis-plugins/)
    return
  }
  expect(await statement($)).toMatch(/2 pistes for mathis-plugins wait to be handed over/)
  putFile(w, JSON.stringify({ ...emptyPluginPistes(''), pistes: [piste('rA/p1'), piste('rA/p2'), piste('rB/p1')] }))
  await settle(clock, 6)
  expect(await statement($)).toMatch(/3 pistes for mathis-plugins wait to be handed over/)
  putFile(w, '{ illisible')
  await settle(clock, 6)
  const text = await statement($)
  expect(text).toMatch(/The file of the pistes for mathis-plugins could not be read, or is of another project/)
  expect(text).not.toMatch(/pistes for mathis-plugins wait/)
})

test('des pistes trop longues pour tout prompt, des opérations retenues et les derniers refus : chacun sa ligne, même sans piste à transmettre', () => {
  const text = said({ state: 'read', pending: 2, tooLong: 1, held: [{ piste: 'rA/p9', by: 'rA', why: 'the file is full' }], refused: [{ piste: 'rB/p1', by: 'rB', why: 'the piste was already handed over' }] })
  expect(text).toContain('1 of them too long for any prompt, even alone')
  expect(text).toContain('Held change of a piste for mathis-plugins (kept in its retro')
  expect(text).toContain('rA/p9')
  expect(text).toContain('Refused change of a piste for mathis-plugins: ')
  expect(text).toContain('the piste was already handed over')
  expect(said({ state: 'read', pending: 0, held: [{ piste: 'rA/p9', by: 'rA', why: 'x' }] })).toContain('Held change of a piste for mathis-plugins')
})
