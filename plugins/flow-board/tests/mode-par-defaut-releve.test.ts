// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

// Le relevé du COO dit le mode par défaut des missions du projet : une ligne par état lu, après la ligne d'ask-matt, qui
// dit le bouton mis en tête des cartes prêtes et que seul le clic de la personne écrit le réglage. Invariant : « Le mode
// par défaut n'allume jamais l'auto d'une mission : il ne change que le bouton mis en avant. Absent, il ne change rien ;
// illisible ou mal lu, il vaut manuel. Seul ton clic dans la page « Réglages » l'écrit. » Les lignes des cartes ne
// changent pas.

import { expect, mock, test } from 'claude-code/testing'

import { cooStatement, statementText, type CooStatement } from '../hooks/coo.ts'
import { defaultModeRecord, type DefaultModeState } from '../hooks/default-mode-setting.ts'
import { defaultModePath } from '../hooks/default-mode-store.ts'
import { emptyBoard } from '../hooks/model.ts'
import { openCoo, seedBoard, start, world } from './monde-coordination.ts'

const NOW = 3_000_000
const HEAD = "Default mission mode of this project (the user's setting, page « Réglages » of the Coordination view): "
const TAIL = " Only the user's click in that page writes this setting: never write it yourself."
const card = (mode: 'auto' | 'manual') => ({ id: `k${mode}0001`, title: `Carte ${mode}`, start: 'grill-with-docs', askMatt: 'l. 19', alts: [], mode, modeWhy: '', effort: 'high', effortWhy: '', folder: `dossier-${mode}`, at: 1 })
const statement = (state?: DefaultModeState): CooStatement => ({ ...cooStatement(emptyBoard('/p', 'p'), { now: NOW, askMatt: '/x/ask-matt/SKILL.md', cards: [card('auto'), card('manual')] as never }), ...(state === undefined ? {} : { defaultMode: state }) })
const lines = (state?: DefaultModeState): string[] => statementText(statement(state)).split('\n')
const modeLine = (state?: DefaultModeState): string | undefined => lines(state).find(l => l.startsWith('Default mission mode'))

/** La ligne attendue par état : la table du ticket, puis la phrase de l'écrivain. */
const EXPECTED: Record<DefaultModeState, string> = {
  auto: 'auto. On a ready card written "auto", on a retro card and on a « Pistes de rétro » card, « Lancer en auto » comes first; a card you wrote "manual" keeps « Lancer en manuel » first; an xhigh card you wrote only has « Lancer en manuel » (a retro card and a « Pistes de rétro » card keep both buttons).',
  manual: 'manual. « Lancer en manuel » comes first on every ready card, whatever its mode: never tell the user that a card puts auto first. Keep writing "auto" unless something calls for manual.',
  never: 'not chosen yet. Each ready card puts its own mode first.',
  'unread-form': 'UNREADABLE, so « Lancer en manuel » comes first on every ready card until it reads again; the page « Réglages » says so to the user.',
  'unread-read': 'UNREADABLE, so « Lancer en manuel » comes first on every ready card until it reads again; the page « Réglages » says so to the user.',
  nowhere: 'this project has no place to keep it (no git repository, or no home folder), so nothing changes: each ready card puts its own mode first.',
}

for (const state of Object.keys(EXPECTED) as DefaultModeState[]) {
  test(`état « ${state} » : sa ligne, juste après celle d’ask-matt`, () => {
    expect(modeLine(state)).toBe(`${HEAD}${EXPECTED[state]}${TAIL}`)
    const all = lines(state)
    expect(all[all.findIndex(l => l.startsWith('ask-matt')) + 1]).toBe(modeLine(state))
  })
}

test('un relevé construit sans l’état n’a pas de ligne', () => {
  expect(modeLine()).toBeUndefined()
  expect(statementText(statement())).not.toContain('Default mission mode')
})

test('les lignes des cartes disent toujours leur mode gardé, quel que soit l’état', () => {
  const cardLines = (state?: DefaultModeState) => lines(state).filter(l => l.startsWith('- launch card'))
  const before = cardLines()
  expect(before.map(l => /mode (auto|manual)/.exec(l)?.[1])).toEqual(['auto', 'manual'])
  for (const state of Object.keys(EXPECTED) as DefaultModeState[]) expect(cardLines(state)).toEqual(before)
})

// Le relevé monté : `cooStatementFor` relit le fichier du réglage à l'ouverture du COO et n'en donne que l'état, jamais
// le texte. Le faux moteur de la vue Coordination (`tests/monde-coordination.ts`), où le moteur dit le dépôt `/proj`
// et le dossier personnel `/h`.

const MODE_PATH = defaultModePath('/h/.claude', '/proj')
const opened = async ($: any, on: any, text?: string): Promise<string> => {
  const clock = mock.clock(on, { now: 500_000_000 })
  const w = world(on)
  on('session.repo', () => ({ value: { root: '/proj', remote: null, internal: false, name: null } }))
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/h' : undefined }))
  w.ids.now = 'session-COO'
  if (text !== undefined) w.files[MODE_PATH] = text
  seedBoard(w)
  await start($)
  return openCoo($, clock)
}

test('à l’ouverture du COO, le relevé dit l’état relu du disque : « auto »', { timeoutMs: 20000 }, async ($, on) => {
  const said = await opened($, on, JSON.stringify(defaultModeRecord('/proj', 'auto', {}, 1)))
  expect(said).toContain(`${HEAD}${EXPECTED.auto}${TAIL}`)
})

test('un fichier hors forme : le relevé dit « UNREADABLE », sans rien recopier de son texte', { timeoutMs: 20000 }, async ($, on) => {
  const said = await opened($, on, '{"v":1,"mode":"TEXTE-DU-FICHIER-HORS-FORME"')
  expect(said).toContain(`${HEAD}${EXPECTED['unread-form']}${TAIL}`)
  expect(said).not.toContain('TEXTE-DU-FICHIER-HORS-FORME')
})

test('pas de fichier : « not chosen yet »', { timeoutMs: 20000 }, async ($, on) => {
  expect(await opened($, on)).toContain(`${HEAD}${EXPECTED.never}${TAIL}`)
})
