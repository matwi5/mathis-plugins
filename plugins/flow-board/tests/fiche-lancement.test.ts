import { expect, mock, test } from 'claude-code/testing'

import { briefFileName, workerTitle } from '../hooks/closing.ts'
import { groupLaunchNote, groupLaunchSetting } from '../hooks/effort.ts'
import { LAUNCH_EFFORTS, LAUNCH_MODELS, isWorkerTitle, launchCard, launchCardName, pendingSend } from '../hooks/fiche-lancement.ts'
import type { Run, Ticket } from '../types'
import { listed } from './script-pose.ts'

// La fiche de lancement d'un worker de groupe : à côté de chaque brief, le mod écrit ce que le script de lancement
// lit pour composer `claude --bg` (le titre entier, le nom du worktree, le modèle, l'effort) et l'envoi qu'elle
// sert (la mission, le groupe, la date et le rang de l'envoi noté). Claude recopiait ces valeurs à la main dans
// la commande.

const PLUGIN = 'flow-board'
const TOOL = 'mcp__flow-board__flow'
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 140 }, view: {} },
} as const

const LOT = {
  tickets: [
    { id: 'a1', name: 'Code', files: ['src/a.ts'] },
    { id: 'd1', name: 'Doc', files: ['docs/x.md'], sensitive: false, logic: false },
    { id: 'e1', name: 'Icône', files: ['assets/icon.svg'] },
  ],
  groups: [
    { id: 'A', name: 'Code > du « panier » · Groupe B', tickets: ['a1'] },
    { id: 'D', name: 'Documentation', tickets: ['d1'] },
    { id: 'E', name: 'Icône', tickets: ['e1'] },
  ],
}

const NOW = 80_000_000
const TMP = '/var/tmp/essai'

type World = { isRepo?: boolean; refuses?: (path: string) => boolean; steps: (act: { press: (key: string) => Promise<void>; call: (args: object) => Promise<void>; tick: (ms: number) => Promise<void> }) => Promise<void> }

/** Le monde du test : un dossier temporaire du système (TMPDIR), les fichiers écrits rendus, la dernière demande mise dans la saisie, et l'id de la mission (lu dans le nom d'un brief). */
const world = async ($: any, on: any, w: World): Promise<{ text: string; written: Record<string, string>; id: string }> => {
  const clock = mock.clock(on, { now: NOW })
  const mem: Record<string, unknown> = {}
  const written: Record<string, string> = {}
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: 'session-A' }))
  on('session.repo', () => ({ value: w.isRepo === false ? null : { root: '/proj', remote: null, internal: false, name: null } }) as any)
  on('session.root', () => ({ value: '/proj' }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'TMPDIR' ? TMP : undefined }) as any)
  on('fs.stat', (_$: unknown, e: { path: string }) => {
    if (e.path === TMP) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: TMP } } as any
    if (e.path in written) return { value: { kind: 'file', size: written[e.path]!.length, mtimeMs: 0, isLink: false, realPath: e.path } } as any
    throw new Error(`absent : ${e.path}`)
  })
  on('fs.exists', () => ({ value: false }) as any)
  on('fs.write', (_$: unknown, e: { path: string; text: string }) => {
    if (e.path.startsWith(`${TMP}/flow-board-brief-`) && w.refuses?.(e.path) !== true) {
      written[e.path] = e.text
      return { value: undefined }
    }
    throw new Error(`pas de disque : ${e.path}`)
  })
  on('fs.read', (_$: unknown, e: { path: string }) => {
    if (e.path in written) return { value: written[e.path] } as any
    throw new Error(`pas de disque : ${e.path}`)
  })
  const filled: string[] = []
  on('prompt.fill', (_$: unknown, e: { text: string }) => {
    filled.push(e.text)
    return { isFilled: true }
  })
  await $.session.start({ cwd: '', surface: null, isInteractive: true })
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...LOT } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await w.steps({
    press: async key => {
      await ui.press({ key })
    },
    call: async args => {
      await $.tool.call({ tool: TOOL, ...args } as any)
    },
    tick: async ms => {
      await clock.advance(ms)
    },
  })
  await ui.unmount()
  const id = /^flow-board-brief-(.+)-[A-Z]-\d+(?:-fable)?\.(?:md|json)$/.exec((Object.keys(written)[0] ?? '').slice(TMP.length + 1))?.[1] ?? ''
  return { text: filled.at(-1) ?? '', written, id }
}

/** Les fiches écrites, par le nom de leur fichier, relues. */
const cards = (written: Record<string, string>): Record<string, any> =>
  Object.fromEntries(Object.entries(written).filter(([path]) => path.endsWith('.json')).map(([path, text]) => [path.slice(TMP.length + 1), JSON.parse(text)]))

test('la fiche d’un premier envoi : à côté du brief, sous son nom en .json, elle nomme la mission, le groupe et l’envoi noté, et porte le titre entier, le worktree noté, le modèle et l’effort', async ($, on) => {
  const { written, id, text } = await world($, on, { steps: async act => act.press('launch-linked-E') })
  const brief = briefFileName(id, 'E', NOW)!
  // Un brief, une fiche, rien d'autre.
  expect(Object.keys(written).sort()).toEqual([`${TMP}/${brief.replace(/\.md$/, '.json')}`, `${TMP}/${brief}`])
  expect(launchCardName(brief)).toBe(brief.replace(/\.md$/, '.json'))
  // Les clés de la fiche, toutes (une liste blanche : rien d'autre n'y entre).
  expect(cards(written)).toEqual({
    [brief.replace(/\.md$/, '.json')]: { mission: id, group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', worktree: 'groupe-boutique-E', model: 'opus', effort: 'medium' },
  })
  // La demande passe toujours le brief, pas la fiche.
  // La demande nomme le brief : dans la commande du script quand il sert, entre apostrophes sinon.
  expect(text).toContain(listed('E', `${TMP}/${brief}`))
  expect(text).not.toContain('.json')
})

test('la fiche d’un envoi 2 porte son rang, sa date, son titre « (envoi 2) » et son worktree numéroté ; celle du premier envoi reste telle quelle', async ($, on) => {
  const { written, id } = await world($, on, {
    steps: async act => {
      await act.press('launch-linked-E')
      await act.tick(60_000)
      await act.call({ returned: ['E'] })
      await act.tick(60_000)
      await act.press('launch-linked-E')
    },
  })
  const first = briefFileName(id, 'E', NOW)!.replace(/\.md$/, '.json')
  const second = briefFileName(id, 'E', NOW + 120_000)!.replace(/\.md$/, '.json')
  expect(cards(written)).toEqual({
    [first]: { mission: id, group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', worktree: 'groupe-boutique-E', model: 'opus', effort: 'medium' },
    [second]: { mission: id, group: 'E', at: NOW + 120_000, seq: 2, title: 'Boutique · Groupe E (envoi 2) · Icône', worktree: 'groupe-boutique-E-2', model: 'opus', effort: 'medium' },
  })
})

test('la fiche d’un groupe sans logique porte Sonnet high ; celle d’un groupe lancé en parallèle avec lui, Opus', async ($, on) => {
  const { written, text } = await world($, on, { steps: async act => act.press('launch-parallel-linked') })
  const byGroup = Object.fromEntries(Object.values(cards(written)).map(card => [card.group, card]))
  expect(Object.keys(byGroup).sort()).toEqual(['A', 'D', 'E'])
  expect([byGroup.D.model, byGroup.D.effort, byGroup.D.title]).toEqual(['sonnet', 'high', 'Boutique · Groupe D · Documentation'])
  expect([byGroup.E.model, byGroup.E.effort]).toEqual(['opus', 'medium'])
  expect([byGroup.A.model, byGroup.A.effort]).toEqual(['opus', 'medium'])
  // Le thème entre dans le titre sans « · », sans ancien séparateur ni guillemets : la coupe du titre tombe sur les séparateurs du mod.
  expect(byGroup.A.title).toBe('Boutique · Groupe A · Code du panier Groupe B')
  // La ligne du groupe dans la demande dit le même modèle et le même effort que sa fiche.
  expect(text).toContain(' — Sonnet high, sans logique')
})

test('la fiche d’un brief Fable : sous son nom « -fable », Opus high (le mod de la session la passe ensuite sur Fable)', async ($, on) => {
  const { written, id } = await world($, on, { steps: async act => act.press('launch-fable-A') })
  const name = briefFileName(id, 'A', NOW, true)!
  expect(Object.keys(written).sort()).toEqual([`${TMP}/${name.replace(/\.md$/, '.json')}`, `${TMP}/${name}`])
  const card = cards(written)[name.replace(/\.md$/, '.json')]
  expect([card.model, card.effort, card.group, card.seq]).toEqual(['opus', 'high', 'A', 1])
})

test('la fiche d’un groupe lancé par « ↗ xhigh » : Opus xhigh', async ($, on) => {
  const { written } = await world($, on, { steps: async act => act.press('launch-xhigh-E') })
  const card = Object.values(cards(written))[0]
  expect([card.model, card.effort, card.group]).toEqual(['opus', 'xhigh', 'E'])
})

test('dans un dossier sans git, la fiche ne porte pas de worktree', async ($, on) => {
  const { written } = await world($, on, { isRepo: false, steps: async act => act.press('launch-linked-E') })
  const card = Object.values(cards(written))[0]
  expect(Object.keys(card).sort()).toEqual(['at', 'effort', 'group', 'mission', 'model', 'seq', 'title'])
})

test('une fiche qui ne s’écrit pas : la demande d’avant revient, en le disant', async ($, on) => {
  const { written, text } = await world($, on, { refuses: path => path.endsWith('.json'), steps: async act => act.press('launch-linked-E') })
  expect(Object.keys(written).filter(path => path.endsWith('.json'))).toEqual([])
  expect(text).toContain("Le brief n'a pas pu être écrit par flow-board (écriture de la fiche de lancement du groupe E refusée dans le dossier temporaire) : rédige-le toi-même, comme suit. ")
  expect(text).not.toContain('Briefs écrits par flow-board')
  expect(text).not.toContain('Commandes de lancement écrites par flow-board')
})

const RUN = (linked: unknown, title = 'Boutique', name: unknown = 'Icône'): Run =>
  ({ id: 'm1', title, status: 'active', tickets: [], groups: [{ id: 'E', name, tickets: ['e1'], ...(linked === undefined ? {} : { linked }) }] }) as unknown as Run
const OPUS = { model: 'opus', effort: 'medium' } as const
const SENT = { at: NOW, worktreeName: 'groupe-boutique-E' }

test('sans envoi noté en forme pour le groupe, aucune fiche : groupe jamais envoyé, session déjà notée, date, rang ou worktree hors forme', () => {
  expect(launchCard(RUN(SENT), 'E', OPUS, true)).toEqual({ mission: 'm1', group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', worktree: 'groupe-boutique-E', model: 'opus', effort: 'medium' })
  expect(pendingSend(RUN(SENT), 'E')).toEqual({ at: NOW, seq: 1, worktree: 'groupe-boutique-E', theme: 'Icône' })
  const bad: Record<string, unknown> = {
    'jamais envoyé': undefined,
    'lien nul': null,
    'session déjà notée': { ...SENT, session: 'abc12345' },
    'session non notée sûrement': { ...SENT, sessionClash: true },
    'date absente': { worktreeName: 'groupe-boutique-E' },
    'date en texte': { ...SENT, at: `${NOW}` },
    'date négative': { ...SENT, at: -1 },
    'date à virgule': { ...SENT, at: NOW + 0.5 },
    'date infinie': { ...SENT, at: Number.POSITIVE_INFINITY },
    'rang à zéro': { ...SENT, seq: 0 },
    'rang en texte': { ...SENT, seq: '2' },
    'worktree d’un autre groupe': { ...SENT, worktreeName: 'groupe-boutique-A' },
    'worktree d’un autre envoi': { ...SENT, worktreeName: 'groupe-boutique-E-2' },
    'worktree à remontée': { ...SENT, worktreeName: '../groupe-boutique-E' },
    'worktree en conflit': { ...SENT, worktreeClash: true },
  }
  for (const [name, linked] of Object.entries(bad)) expect([name, launchCard(RUN(linked), 'E', OPUS, true), pendingSend(RUN(linked), 'E')]).toEqual([name, null, null])
  // Dans un dépôt, un envoi sans nom de worktree noté n'a pas de fiche ; sans git, il en a une, sans worktree.
  expect(launchCard(RUN({ at: NOW }), 'E', OPUS, true)).toBeNull()
  expect(launchCard(RUN({ at: NOW }), 'E', OPUS, false)).toEqual({ mission: 'm1', group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', model: 'opus', effort: 'medium' })
  expect(launchCard(RUN(SENT), 'E', OPUS, false)).toEqual({ mission: 'm1', group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', model: 'opus', effort: 'medium' })
  // Un groupe inconnu du plan, un id hors forme, un id porté par deux groupes, un id de mission hors forme.
  expect(launchCard(RUN(SENT), 'Z', OPUS, true)).toBeNull()
  expect(launchCard(RUN(SENT), 'E E', OPUS, true)).toBeNull()
  const twice = RUN(SENT)
  twice.groups = [...twice.groups!, { ...twice.groups![0]! }]
  expect(launchCard(twice, 'E', OPUS, true)).toBeNull()
  expect(launchCard({ ...RUN(SENT), id: 'm 1' } as Run, 'E', OPUS, true)).toBeNull()
  // Un modèle ou un effort hors de leur liste fermée.
  expect(launchCard(RUN(SENT), 'E', { model: 'fable', effort: 'high' } as any, true)).toBeNull()
  expect(launchCard(RUN(SENT), 'E', { model: 'opus', effort: 'max' } as any, true)).toBeNull()
  expect(launchCard(RUN(SENT), 'E', undefined as any, true)).toBeNull()
  expect([LAUNCH_MODELS, LAUNCH_EFFORTS]).toEqual([['opus', 'sonnet'], ['medium', 'high', 'xhigh']])
})

test('le titre de la fiche : celui que le mod recompose, jamais lisible comme une option ; un titre hors forme ne donne aucune fiche', () => {
  // Le rang de l'envoi, le thème coupé, un thème vide.
  expect(workerTitle(RUN(SENT), 'E', 2, 'Icône')).toBe('Boutique · Groupe E (envoi 2) · Icône')
  expect(workerTitle(RUN(SENT), 'E', 1, '')).toBe('Boutique · Groupe E · worker')
  expect(workerTitle(RUN(SENT), 'E', 1, 42)).toBe('Boutique · Groupe E · worker')
  expect(workerTitle(RUN(SENT), 'E', 1, 'x'.repeat(300))).toBe(`Boutique · Groupe E · ${'x'.repeat(80)}`)
  // Un thème qui porte un séparateur ou un rôle n'en garde aucun.
  expect(workerTitle(RUN(SENT), 'E', 1, 'a · Groupe B · b > c › d')).toBe('Boutique · Groupe E · a Groupe B b c d')
  // Une mission dont le titre commence par un tiret : son préfixe ferait lire le titre comme une option.
  expect(workerTitle(RUN(SENT, '--model fable'), 'E', 1, 'Icône').startsWith('-')).toBe(true)
  expect(launchCard(RUN(SENT, '--model fable'), 'E', OPUS, true)).toBeNull()
  // Sans préfixe (un titre de mission qui n'est qu'un rôle) : le titre commence par le rôle.
  expect(launchCard(RUN(SENT, 'Bug'), 'E', OPUS, true)?.title).toBe('Groupe E · Icône')
  for (const good of ['Boutique · Groupe E · Icône', 'Groupe E · worker', `a${'é'.repeat(199)}`, "L'essai « un » $(x) `y` ; z"]) expect([good, isWorkerTitle(good)]).toEqual([good, true])
  for (const bad of ['', '   ', ' Boutique', 'Boutique ', '-n', '--bg', 'a'.repeat(201), 'a\nb', 'a\u0000b', 'a\u001bb', 42, null, undefined, ['a']]) expect([bad, isWorkerTitle(bad)]).toEqual([bad, false])
})

test('le modèle et l’effort de la fiche sont ceux que dit la ligne du groupe, sur la matrice des cas', () => {
  const one: Ticket[] = [{ id: 't1', name: 'T', status: 'todo', files: ['src/a.ts'] } as Ticket]
  const two: Ticket[] = [...one, { id: 't2', name: 'U', status: 'todo', files: ['scripts/b.py'] } as Ticket]
  const cases: [string, ReturnType<typeof groupLaunchSetting>, string][] = [
    ['calculé, un module', groupLaunchSetting(one, [], undefined, false), groupLaunchNote(one, [], undefined, false)],
    ['calculé, plusieurs modules', groupLaunchSetting(two, [], undefined, false), groupLaunchNote(two, [], undefined, false)],
    ['sans logique', groupLaunchSetting(one, [], undefined, true), groupLaunchNote(one, [], undefined, true)],
    ['xhigh imposé', groupLaunchSetting(two, [], 'xhigh', false), groupLaunchNote(two, [], 'xhigh', false)],
    ['xhigh imposé, sans logique', groupLaunchSetting(one, [], 'xhigh', true), groupLaunchNote(one, [], 'xhigh', true)],
    ['Fable', groupLaunchSetting(two, [], 'fable', false), groupLaunchNote(two, [], 'fable', false)],
  ]
  expect(cases.map(([name, setting, note]) => [name, setting.model, setting.effort, note])).toEqual([
    ['calculé, un module', 'opus', 'medium', ' — effort calculé : medium'],
    ['calculé, plusieurs modules', 'opus', 'high', ' — effort calculé : high (plusieurs modules de code)'],
    ['sans logique', 'sonnet', 'high', ' — Sonnet high, sans logique'],
    ['xhigh imposé', 'opus', 'xhigh', ' — effort : xhigh, imposé'],
    ['xhigh imposé, sans logique', 'opus', 'xhigh', ' — effort : xhigh, imposé'],
    ['Fable', 'opus', 'high', ' — Fable 5.2 high, imposé'],
  ])
  // Chaque réglage est dans les listes fermées de la fiche.
  for (const [, setting] of cases) expect([LAUNCH_MODELS.includes(setting.model), LAUNCH_EFFORTS.includes(setting.effort)]).toEqual([true, true])
})
