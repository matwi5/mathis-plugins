// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

// Avec le mode par défaut des missions sur « auto », le bouton « ⚡ Auto » d'une mission ouverte à la main, dont l'auto
// n'a jamais été allumé, est coloré : dans son tableau de bord et sur sa ligne de la vue Coordination. Invariant : « Le
// mode par défaut n'allume jamais l'auto d'une mission : il ne change que le bouton mis en avant. Absent, il ne change
// rien ; illisible ou mal lu, il vaut manuel. Seul ton clic dans la page « Réglages » l'écrit. » Les deux gardes sur la
// mission se lisent sur le champ brut : une marque de lancement ou un état auto, même abîmés, laissent le bouton
// ordinaire.

import { expect, mock, test } from 'claude-code/testing'

import { cooStatement, type CooStatement } from '../hooks/coo.ts'
import { coordinationRows } from '../hooks/coo-view.tsx'
import { defaultModeRecord, isAutoButtonLead, type DefaultModeState } from '../hooks/default-mode-setting.ts'
import { defaultModePath } from '../hooks/default-mode-store.ts'
import { LAUNCH_STALE, launchKey, type LaunchRecord } from '../hooks/launch.ts'
import { emptyBoard, isAutoOn, newRun } from '../hooks/model.ts'
import type { Run } from '../types'
import { PANE, PLUGIN, TOOL, settle, start, stored, world, writeBoard } from './monde-coordination.ts'

const NOW = 600_000_000
const STATES: DefaultModeState[] = ['never', 'nowhere', 'auto', 'manual', 'unread-form', 'unread-read']

/** Une mission en manuel ouverte dans une autre discussion, telle que la voit la vue Coordination. */
const mission = (over: Partial<Run> = {}): Run => ({ ...newRun('implement', NOW - 60_000, 'Mission'), status: 'active', owner: 'session-B', updatedAt: NOW - 1_000, ...over }) as Run

/** Les formes de mission de la table du ticket : `true` quand le bouton se colore avec le réglage sur « auto ». */
const FORMS: [string, Partial<Run>, boolean][] = [
  ['ouverte à la main, jamais allumée', {}, true],
  ['allumée puis coupée', { auto: { onAt: NOW - 50_000, onBy: 'session-B', offAt: NOW - 40_000 } } as Partial<Run>, false],
  ['en pause', { auto: { onAt: NOW - 50_000, onBy: 'session-B', offAt: NOW - 30_000, offWhy: 'blocked' } } as Partial<Run>, false],
  ['état auto abîmé (sans « allumé à » lisible)', { auto: { onAt: 'hier' } } as unknown as Partial<Run>, false],
  ['lancée par une carte', { launch: { id: 'lautoabc123', card: 'kabcdef12', at: NOW - 70_000, folder: 'export', start: 'implement', mode: 'manual' } } as Partial<Run>, false],
  ['lancement perdu', { launch: { id: 'lautoabc123', card: 'kabcdef12', at: NOW - 70_000, folder: 'export', start: 'implement', mode: 'manual', lostAt: NOW - 65_000 } } as Partial<Run>, false],
  ['marque de lancement hors forme', { launch: { id: 42 } } as unknown as Partial<Run>, false],
]

// ─── La règle ─────────────────────────────────────────────────────────────

test('la règle : coloré seulement avec le réglage sur « auto », pour une mission sans marque de lancement ni état auto', () => {
  for (const [name, over, isLead] of FORMS)
    for (const state of [...STATES, undefined]) expect([name, state, isAutoButtonLead(state, mission(over))]).toEqual([name, state, state === 'auto' && isLead])
})

// ─── Les lignes de la vue Coordination ────────────────────────────────────

const statementWith = (run: Run, state?: DefaultModeState, ask?: string): CooStatement => ({
  ...cooStatement({ ...emptyBoard('', 'p'), runs: [run] }, { now: NOW }),
  ...(state === undefined ? {} : { defaultMode: state }),
  ...(ask === undefined ? {} : { autoAsk: ask }),
})
const missionButtons = (s: CooStatement, id: string) => coordinationRows(s, { page: 'overview' }).flatMap(r => r.actions ?? []).filter(a => a.key.endsWith(`-${id}`) && /^coo-(auto|cut)-/.test(a.key))

test('les lignes : « ⚡ Auto » porte isPrimary dans les seuls cas « coloré », au plus un bouton coloré parmi les boutons d’allumage de la ligne', () => {
  for (const [name, over, isLead] of FORMS) {
    const run = mission(over)
    for (const state of STATES) {
      const buttons = missionButtons(statementWith(run, state), run.id)
      const primary = buttons.filter(a => a.isPrimary).map(a => a.key)
      expect([name, state, primary]).toEqual([name, state, state === 'auto' && isLead ? [`coo-auto-on-${run.id}`] : []])
    }
  }
})

test('les lignes : un relevé sans l’état du réglage ne colore rien', () => {
  const run = mission()
  expect(missionButtons(statementWith(run), run.id).filter(a => a.isPrimary)).toEqual([])
})

test('les lignes : à l’étape « Confirmer », pas de « ⚡ Auto », et « Confirmer » reste le seul coloré', () => {
  const run = mission()
  for (const state of STATES) {
    const buttons = missionButtons(statementWith(run, state, run.id), run.id)
    expect(buttons.map(a => a.key)).toEqual([`coo-auto-confirm-${run.id}`, `coo-auto-cancel-${run.id}`])
    expect(buttons.filter(a => a.isPrimary).map(a => a.key)).toEqual([`coo-auto-confirm-${run.id}`])
  }
})

// ─── Le tableau de bord de la mission ─────────────────────────────────────

const MODE_PATH = defaultModePath('/h/.claude', '/proj')

/** Le monde de la vue, le moteur disant le dépôt `/proj` et le dossier personnel `/h` ; le réglage posé sur le disque. */
const here = (on: any, file?: string) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  on('session.repo', () => ({ value: { root: '/proj', remote: null, internal: false, name: null } }))
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/h' : undefined }))
  w.ids.now = 'session-A'
  if (file !== undefined) w.files[MODE_PATH] = file
  return { clock, w }
}
const modeFile = (mode: 'auto' | 'manual') => JSON.stringify(defaultModeRecord('/proj', mode, {}, NOW - 120_000))
/** Une mission ouverte à la main dans cette discussion. */
const openByHand = async ($: any) => {
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', tickets: [{ id: 't1', name: 'Un' }] } as any)
}
/** Le bouton « ⚡ Auto » du tableau de bord : absent, ordinaire ou coloré. */
const autoButton = async ($: any): Promise<'absent' | 'plain' | 'primary'> => {
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  const b = await pane.find({ key: 'auto-on' })
  await pane.unmount()
  return b === undefined ? 'absent' : b.props.variant === 'primary' ? 'primary' : 'plain'
}
const press = async ($: any, key: string) => {
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pane.press({ key })
  await pane.unmount()
}

test('tableau de bord, réglage « auto » : « ⚡ Auto » coloré ; le réglage n’allume rien, « ⚡ Auto » puis « Confirmer » font ce qu’ils font, puis « Couper » le rend ordinaire', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = here(on, modeFile('auto'))
  await openByHand($)
  expect(await autoButton($)).toBe('primary')
  await settle(clock, 3)
  expect(isAutoOn(stored(w).runs[0]!)).toBe(false)
  expect(stored(w).runs[0]!.auto).toBeUndefined()
  // Premier clic : l'étape de confirmation, « Confirmer » seul coloré ; toujours rien d'allumé.
  await press($, 'auto-on')
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await pane.find({ key: 'auto-on' })).toBeUndefined()
  expect((await pane.find({ key: 'auto-confirm' }))?.props.variant).toBe('primary')
  expect((await pane.find({ key: 'auto-cancel' }))?.props.variant).toBeUndefined()
  await pane.unmount()
  await settle(clock, 1)
  expect(stored(w).runs[0]!.auto).toBeUndefined()
  // Second clic : allumé, comme aujourd'hui.
  await press($, 'auto-confirm')
  await settle(clock, 1)
  expect(isAutoOn(stored(w).runs[0]!)).toBe(true)
  // Coupé : la mission porte un état auto, le bouton redevient ordinaire.
  await press($, 'auto-off')
  await settle(clock, 1)
  expect(isAutoOn(stored(w).runs[0]!)).toBe(false)
  expect(await autoButton($)).toBe('plain')
})

for (const [name, file] of [
  ['manuel', modeFile('manual')],
  ['pas encore choisi', undefined],
  ['illisible', '{"v":1,"mode":'],
] as const)
  test(`tableau de bord, réglage « ${name} » : « ⚡ Auto » ordinaire`, { timeoutMs: 30000 }, async ($, on) => {
    here(on, file)
    await openByHand($)
    expect(await autoButton($)).toBe('plain')
  })

test('tableau de bord, sans endroit où garder le réglage (dépôt non dit) : « ⚡ Auto » ordinaire', { timeoutMs: 30000 }, async ($, on) => {
  mock.clock(on, { now: NOW })
  const w = world(on)
  on('session.repo', () => ({ value: { root: '', remote: null, internal: false, name: null } }))
  w.ids.now = 'session-A'
  await openByHand($)
  expect(await autoButton($)).toBe('plain')
})

test('une mission ouverte à la main avant le clic du réglage montre « ⚡ Auto » coloré au rendu qui suit ; son mode ne change pas', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = here(on)
  await openByHand($)
  expect(await autoButton($)).toBe('plain')
  // Le fichier du réglage passe à « auto » (le clic de la page « Réglages », dans la discussion du COO).
  w.files[MODE_PATH] = modeFile('auto')
  expect(await autoButton($)).toBe('primary')
  await settle(clock, 3)
  expect(stored(w).runs[0]!.auto).toBeUndefined()
})

test('un lancement par carte refusé (périmé) : la mission se lit ouverte à la main, « ⚡ Auto » coloré avec le réglage sur « auto »', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = here(on, modeFile('auto'))
  const record: LaunchRecord = { v: 1, id: 'lautoabc123', card: 'kabcdef12', root: '', title: 'Export CSV', start: 'grill-with-docs', mode: 'manual', effort: 'high', folder: 'export-csv', at: NOW - 3_600_000, by: 'session-COO' }
  await start($)
  w.mem[launchKey(record.id)] = record
  await $.skill.prompt({ skill: 'mattpocock-skills:grill-with-docs', text: 'x' })
  const call = $.tool.call({ tool: TOOL, launch: record.id, title: 'Export CSV' } as any)
  await settle(clock, 3)
  expect(String(((await call) as any).result)).toContain(LAUNCH_STALE)
  expect(stored(w).runs[0]!.launch).toBeUndefined()
  expect(await autoButton($)).toBe('primary')
  expect(isAutoOn(stored(w).runs[0]!)).toBe(false)
})

for (const [name, auto] of [
  ['en pause', { onAt: NOW - 50_000, onBy: 'session-A', offAt: NOW - 30_000, offWhy: 'blocked' }],
  ['état auto abîmé (sans « allumé à » lisible)', { onAt: 'hier' }],
] as const)
  test(`tableau de bord, réglage « auto », mission ${name} : « ⚡ Auto » ordinaire`, { timeoutMs: 30000 }, async ($, on) => {
    const { clock, w } = here(on, modeFile('auto'))
    await openByHand($)
    expect(await autoButton($)).toBe('primary')
    // La mission écrite dans le fichier des missions, puis son état auto changé par une autre discussion.
    await settle(clock, 2)
    expect(stored(w).runs).toHaveLength(1)
    writeBoard(w, b => ({ ...b, runs: b.runs.map(r => ({ ...r, auto: auto as any, updatedAt: r.updatedAt + 10_000 })) }))
    // La relecture du fichier des missions (toutes les 5 secondes) : la vue suit l'état écrit.
    await settle(clock, 6)
    expect(stored(w).runs[0]!.auto).toBeDefined()
    expect(await autoButton($)).toBe('plain')
  })

test('tableau de bord, réglage illisible par une lecture ratée (le fichier est là, sa lecture lève) : « ⚡ Auto » ordinaire', { timeoutMs: 30000 }, async ($, on) => {
  const { w } = here(on, modeFile('auto'))
  w.probe.refuseRead = path => path === MODE_PATH
  await openByHand($)
  expect(await autoButton($)).toBe('plain')
  w.probe.refuseRead = undefined
  expect(await autoButton($)).toBe('primary')
})
