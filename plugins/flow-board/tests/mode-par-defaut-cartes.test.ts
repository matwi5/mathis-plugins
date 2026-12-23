// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

// Le bouton en tête d'une carte de lancement suit le mode par défaut des missions du projet. Invariant : « Le mode par
// défaut n'allume jamais l'auto d'une mission : il ne change que le bouton mis en avant. Absent, il ne change rien ;
// illisible ou mal lu, il vaut manuel. » Un projet sans endroit où garder le réglage vaut « absent ». Les deux boutons
// restent ; le clic lance dans le mode du bouton cliqué ; aucune carte n'est réécrite.

import { expect, mock, test } from 'claude-code/testing'

import { cooStatement, type CooStatement } from '../hooks/coo.ts'
import { coordinationRows } from '../hooks/coo-view.tsx'
import { defaultModeRecord, leadModeOf, type DefaultModeState } from '../hooks/default-mode-setting.ts'
import { defaultModePath } from '../hooks/default-mode-store.ts'
import { pistesCard, type LaunchCard, type LaunchRecord } from '../hooks/launch.ts'
import { emptyBoard, newRun } from '../hooks/model.ts'
import { retroCard } from '../hooks/retro-coo.ts'
import { settle } from './horloge.ts'
import { PANE, PLUGIN, TOOL, openCoo, seedBoard, start, world } from './monde-coordination.ts'
import { allTexts, findAny, pressAny } from './page-coo.ts'

const NOW = 2_000_000
const STATES: (DefaultModeState | 'none')[] = ['never', 'nowhere', 'auto', 'manual', 'unread-form', 'unread-read']

/** Une carte du COO telle qu'il l'écrit. */
const cooCard = (mode: 'auto' | 'manual', effort: 'high' | 'xhigh' = 'high'): LaunchCard => ({ id: 'kcarte001', title: 'Export', start: 'grill-with-docs', askMatt: 'l. 19', alts: ['to-spec'], mode, modeWhy: '', effort, effortWhy: '', folder: 'export', at: 1 })
const retro = (): LaunchCard => retroCard({ ...newRun('implement', NOW - 60_000, 'Mission close'), status: 'done' } as any, null, NOW)
const pistes = (): LaunchCard => pistesCard('kpistes01', NOW)
/** Les deux cartes que le mod compose, leur rôle réglé sur xhigh : le réglage de la personne, pas un choix de Claude. */
const retroXhigh = (): LaunchCard => ({ ...retro(), effort: 'xhigh' })
const pistesXhigh = (): LaunchCard => ({ ...pistes(), effort: 'xhigh' })

/** Le mode attendu en tête, par carte et par état du réglage : la table du ticket (« manuel seul » pour une carte en xhigh que Claude propose). */
const TABLE: Record<string, Record<DefaultModeState, 'auto' | 'manual'>> = {
  'coo-auto': { never: 'auto', nowhere: 'auto', auto: 'auto', manual: 'manual', 'unread-form': 'manual', 'unread-read': 'manual' },
  'coo-manual': { never: 'manual', nowhere: 'manual', auto: 'manual', manual: 'manual', 'unread-form': 'manual', 'unread-read': 'manual' },
  retro: { never: 'auto', nowhere: 'auto', auto: 'auto', manual: 'manual', 'unread-form': 'manual', 'unread-read': 'manual' },
  pistes: { never: 'manual', nowhere: 'manual', auto: 'auto', manual: 'manual', 'unread-form': 'manual', 'unread-read': 'manual' },
  xhigh: { never: 'manual', nowhere: 'manual', auto: 'manual', manual: 'manual', 'unread-form': 'manual', 'unread-read': 'manual' },
}
const CARDS: Record<string, () => LaunchCard> = { 'coo-auto': () => cooCard('auto'), 'coo-manual': () => cooCard('manual'), retro, pistes, xhigh: () => cooCard('auto', 'xhigh') }

test('la règle : chaque case de la table « réglage × carte »', () => {
  for (const [kind, row] of Object.entries(TABLE))
    for (const [state, lead] of Object.entries(row)) expect(leadModeOf(state as DefaultModeState, CARDS[kind]!()), `${kind} · ${state}`).toBe(lead)
})

test('un relevé sans l’état du réglage : le mode gardé de la carte, comme avant', () => {
  for (const kind of Object.keys(CARDS)) {
    const card = CARDS[kind]!()
    expect(leadModeOf(undefined, card), kind).toBe(card.effort === 'xhigh' ? 'manual' : card.mode)
  }
})

const statement = (card: LaunchCard, state: DefaultModeState | 'none', runs: any[] = []): CooStatement => ({
  ...cooStatement({ ...emptyBoard('', 'p'), runs }, { now: NOW, cards: [card] }),
  ...(state === 'none' ? {} : { defaultMode: state }),
})
/** Les boutons de lancement d'une carte, dans l'ordre, et ceux qui sont colorés. */
const launchButtons = (s: CooStatement, id: string) => {
  const row = coordinationRows(s, { page: 'overview' }).find(r => r.key === `coo-card-${id}`)
  const all = (row?.actions ?? []).filter(a => /^coo-card-(auto|manual)-/.test(a.key))
  return { order: all.map(a => (a.key.includes('-auto-') ? 'auto' : 'manual')), primary: all.filter(a => a.isPrimary).map(a => (a.key.includes('-auto-') ? 'auto' : 'manual')) }
}

test('les lignes : le bouton en tête est le mode rendu, lui seul coloré ; deux boutons, sauf une carte en xhigh que Claude propose', () => {
  for (const kind of ['coo-auto', 'coo-manual', 'pistes', 'xhigh']) {
    for (const state of STATES) {
      const card = CARDS[kind]!()
      const lead = state === 'none' ? (card.effort === 'xhigh' ? 'manual' : card.mode) : TABLE[kind]![state]
      const got = launchButtons(statement(card, state), card.id)
      const other = lead === 'auto' ? 'manual' : 'auto'
      expect(got.order, `${kind} · ${state}`).toEqual(kind === 'xhigh' ? ['manual'] : [lead, other])
      expect(got.primary, `${kind} · ${state}`).toEqual([lead])
    }
  }
})

test('un effort xhigh venu du réglage d’un rôle ne change ni le mode en tête ni les deux boutons des cartes du mod', () => {
  for (const [kind, make] of [['retro', retroXhigh], ['pistes', pistesXhigh]] as const)
    for (const state of STATES) {
      const lead = state === 'none' ? make().mode : TABLE[kind]![state]
      expect(leadModeOf(state === 'none' ? undefined : state, make()), `${kind} · ${state}`).toBe(lead)
      if (kind === 'pistes') expect(launchButtons(statement(make(), state), make().id), `${kind} · ${state}`).toEqual({ order: [lead, lead === 'auto' ? 'manual' : 'auto'], primary: [lead] })
    }
})

test('les lignes d’une carte de rétro suivent aussi le réglage', () => {
  const card = retro()
  const studied = { ...newRun('implement', NOW - 60_000, 'Mission close'), status: 'done', id: card.of } as any
  for (const state of STATES) {
    const lead = state === 'none' ? 'auto' : TABLE.retro![state]
    const got = launchButtons(statement(card, state, [studied]), card.id)
    if (got.order.length === 0) continue
    expect(got.primary, state).toEqual([lead])
    expect(got.order[0], state).toBe(lead)
  }
})

test('le geste de chaque bouton reste celui de son libellé : « Lancer en auto » lance en auto, quel que soit le réglage', () => {
  for (const state of STATES) {
    const card = cooCard('auto')
    const row = coordinationRows(statement(card, state), { page: 'overview' }).find(r => r.key === `coo-card-${card.id}`)
    for (const a of (row?.actions ?? []).filter(x => /^coo-card-(auto|manual)-/.test(x.key))) {
      const mode = a.key.includes('-auto-') ? 'auto' : 'manual'
      expect(a.act).toEqual({ kind: 'launch', card: card.id, mode, at: card.at })
      expect(String(a.label).replace(/\u00a0/g, ' ')).toBe(`▶ Lancer en ${mode === 'auto' ? 'auto' : 'manuel'}`)
    }
  }
})

// Le panneau monté, sur le faux moteur de la vue Coordination (`tests/monde-coordination.ts`) : le moteur dit ici le dépôt
// `/proj` et le dossier personnel `/h`, et le fichier du réglage vit sur son disque en mémoire.

const MODE_PATH = defaultModePath('/h/.claude', '/proj')

/** Le monde de la vue Coordination, le réglage posé sur le disque (`undefined` : pas encore choisi). */
const mounted = async ($: any, on: any, now: number, mode?: 'auto' | 'manual') => {
  const clock = mock.clock(on, { now })
  const w = world(on)
  on('session.repo', () => ({ value: { root: '/proj', remote: null, internal: false, name: null } }))
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/h' : undefined }))
  w.ids.now = 'session-COO'
  if (mode !== undefined) w.files[MODE_PATH] = JSON.stringify(defaultModeRecord('/proj', mode, {}, now - 60_000))
  seedBoard(w)
  await start($)
  await openCoo($, clock)
  return { clock, w }
}
/** Le COO propose une carte ; son id. */
const propose = async ($: any, mode: 'auto' | 'manual', folder = 'export-csv'): Promise<string> => {
  const answer = String(((await $.tool.call({ tool: TOOL, card: { title: `Carte ${folder}`, start: 'grill-with-docs', askMatt: 'l. 19', mode, effort: 'high', folder, goal: 'Objectif de test.' } } as any)) as any).result)
  return /Launch card (k[a-z0-9]+)/.exec(answer)![1]!
}
/** Les boutons de lancement d'une carte, dans l'ordre, et celui qui est coloré. */
const launchOf = async (ui: any, id: string): Promise<{ order: string[]; primary: string[] }> => {
  await findAny(ui, { key: `coo-card-manual-${id}` })
  const all = ((await ui.findAll({ type: 'Button' })) as any[]).filter(b => [`coo-card-auto-${id}`, `coo-card-manual-${id}`].includes(String(b.props.key ?? b.key ?? '')))
  return { order: all.map(b => String(b.props.key ?? b.key).split('-')[2]!), primary: all.filter(b => b.props.variant === 'primary').map(b => String(b.props.key ?? b.key).split('-')[2]!) }
}
/** La liste des cartes gardée, telle qu'elle est sur le disque ou dans `$.store`. */
const cardsKept = (w: any): string => JSON.stringify([Object.entries(w.files).filter(([k]) => k.includes('.cartes')), Object.entries(w.mem).filter(([k]) => k.includes('cartes') || k.includes('cards'))])
const launched = (w: any): LaunchRecord[] => Object.entries(w.mem).filter(([k]) => k.startsWith('coo-launch:')).map(([, v]) => v as LaunchRecord)

test('le clic de lancement garde le mode de son bouton : réglage « manuel », « Lancer en auto » lance en auto ; la carte n’est pas réécrite', { timeoutMs: 30000 }, async ($, on) => {
  const { w } = await mounted($, on, 405_000_000, 'manual')
  const id = await propose($, 'auto')
  const before = cardsKept(w)
  expect(before).toContain('export-csv')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await launchOf(ui, id)).toEqual({ order: ['manual', 'auto'], primary: ['manual'] })
  expect(cardsKept(w)).toBe(before)
  await pressAny(ui, { key: `coo-card-auto-${id}` })
  // Une carte en cours de lancement dit le mode du clic, pas celui du réglage.
  expect(await allTexts(ui)).toMatch(/lancement en cours \(auto\)/)
  await ui.unmount()
  expect(launched(w).map(r => r.mode)).toEqual(['auto'])
})

test('réglage « auto » : « Lancer en manuel » lance en manuel, et une carte que le COO a écrite en manuel garde le manuel en tête', { timeoutMs: 30000 }, async ($, on) => {
  const { w } = await mounted($, on, 406_000_000, 'auto')
  const manualCard = await propose($, 'manual', 'import-csv')
  const id = await propose($, 'auto')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await launchOf(ui, manualCard)).toEqual({ order: ['manual', 'auto'], primary: ['manual'] })
  expect(await launchOf(ui, id)).toEqual({ order: ['auto', 'manual'], primary: ['auto'] })
  await pressAny(ui, { key: `coo-card-manual-${id}` })
  await ui.unmount()
  expect(launched(w).map(r => r.mode)).toEqual(['manual'])
})

test('les cartes déjà proposées suivent au rendu qui suit le clic « Manuel » de la page « Réglages », sans être réécrites', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await mounted($, on, 407_000_000)
  const id = await propose($, 'auto')
  const before = cardsKept(w)
  expect(before).toContain('export-csv')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  // Pas encore choisi : le mode gardé de la carte.
  expect(await launchOf(ui, id)).toEqual({ order: ['auto', 'manual'], primary: ['auto'] })
  await ui.press({ key: 'coo-page-settings' })
  await ui.press({ key: 'coo-default-mode-manual' })
  await settle(clock, 2)
  expect(JSON.parse(w.files[MODE_PATH]!).mode).toBe('manual')
  expect(await launchOf(ui, id)).toEqual({ order: ['manual', 'auto'], primary: ['manual'] })
  await ui.unmount()
  expect(cardsKept(w)).toBe(before)
  expect(launched(w)).toEqual([])
})
