import { expect, mock, test } from 'claude-code/testing'

import { briefFileName, workerTitle } from '../hooks/closing.ts'
import { DESIGN_EFFORT, groupLaunchNote, groupLaunchSetting } from '../hooks/effort.ts'
import { LAUNCH_EFFORTS, LAUNCH_MODELS, isWorkerTitle, launchCard, launchCardName, pendingSend } from '../hooks/fiche-lancement.ts'
import { settleRoles, type RoleId, type RolesFile } from '../hooks/roles.ts'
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

type World = { isRepo?: boolean; roles?: Record<string, Record<string, string>>; refuses?: (path: string) => boolean; steps: (act: { press: (key: string) => Promise<void>; call: (args: object) => Promise<void>; tick: (ms: number) => Promise<void> }) => Promise<void> }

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
  // Le fichier des clics de la page « Réglages », quand le cas en règle un.
  const isRoles = (path: string): boolean => w.roles !== undefined && path.endsWith('/flow-board/modeles-par-role.json')
  const rolesText = (): string => JSON.stringify({ v: 1, roles: Object.fromEntries(Object.entries(w.roles ?? {}).map(([role, value]) => [role, { ...value, at: new Date(NOW - 60_000).toISOString() }])) })
  on('fs.list', () => ({ value: [] }) as any)
  on('fs.stat', (_$: unknown, e: { path: string }) => {
    if (isRoles(e.path)) return { value: { kind: 'file', size: rolesText().length, mtimeMs: NOW - 60_000, isLink: false, realPath: e.path } } as any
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
    if (isRoles(e.path)) return { value: rolesText() } as any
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
    [brief.replace(/\.md$/, '.json')]: { mission: id, group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', worktree: 'groupe-boutique-E', model: 'opus', effort: 'medium', conception: 'high' },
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
    [first]: { mission: id, group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', worktree: 'groupe-boutique-E', model: 'opus', effort: 'medium', conception: 'high' },
    [second]: { mission: id, group: 'E', at: NOW + 120_000, seq: 2, title: 'Boutique · Groupe E (envoi 2) · Icône', worktree: 'groupe-boutique-E-2', model: 'opus', effort: 'medium', conception: 'high' },
  })
})

test('la fiche d’un groupe sans logique porte Opus medium, comme celle d’un groupe lancé en parallèle avec lui', async ($, on) => {
  const { written, text } = await world($, on, { steps: async act => act.press('launch-parallel-linked') })
  const byGroup = Object.fromEntries(Object.values(cards(written)).map(card => [card.group, card]))
  expect(Object.keys(byGroup).sort()).toEqual(['A', 'D', 'E'])
  expect([byGroup.D.model, byGroup.D.effort, byGroup.D.title]).toEqual(['opus', 'medium', 'Boutique · Groupe D · Documentation'])
  expect([byGroup.E.model, byGroup.E.effort]).toEqual(['opus', 'medium'])
  expect([byGroup.A.model, byGroup.A.effort]).toEqual(['opus', 'medium'])
  // Le thème entre dans le titre sans « · », sans ancien séparateur ni guillemets : la coupe du titre tombe sur les séparateurs du mod.
  expect(byGroup.A.title).toBe('Boutique · Groupe A · Code du panier Groupe B')
  // La ligne du groupe dans la demande dit le même modèle et le même effort que sa fiche.
  expect(text).toContain(' — Opus medium, sans logique')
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
  expect(Object.keys(card).sort()).toEqual(['at', 'conception', 'effort', 'group', 'mission', 'model', 'seq', 'title'])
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
const OPUS = { model: 'opus', effort: 'medium', conception: 'high' } as const
const SENT = { at: NOW, worktreeName: 'groupe-boutique-E' }

test('sans envoi noté en forme pour le groupe, aucune fiche : groupe jamais envoyé, session déjà notée, date, rang ou worktree hors forme', () => {
  expect(launchCard(RUN(SENT), 'E', OPUS, true)).toEqual({ mission: 'm1', group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', worktree: 'groupe-boutique-E', model: 'opus', effort: 'medium', conception: 'high' })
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
  expect(launchCard(RUN({ at: NOW }), 'E', OPUS, false)).toEqual({ mission: 'm1', group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', model: 'opus', effort: 'medium', conception: 'high' })
  expect(launchCard(RUN(SENT), 'E', OPUS, false)).toEqual({ mission: 'm1', group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', model: 'opus', effort: 'medium', conception: 'high' })
  // Un groupe inconnu du plan, un id hors forme, un id porté par deux groupes, un id de mission hors forme.
  expect(launchCard(RUN(SENT), 'Z', OPUS, true)).toBeNull()
  expect(launchCard(RUN(SENT), 'E E', OPUS, true)).toBeNull()
  const twice = RUN(SENT)
  twice.groups = [...twice.groups!, { ...twice.groups![0]! }]
  expect(launchCard(twice, 'E', OPUS, true)).toBeNull()
  expect(launchCard({ ...RUN(SENT), id: 'm 1' } as Run, 'E', OPUS, true)).toBeNull()
  // Un modèle ou un effort hors de leur liste fermée.
  expect(launchCard(RUN(SENT), 'E', { model: 'fable', effort: 'high', conception: null } as any, true)).toBeNull()
  expect(launchCard(RUN(SENT), 'E', { model: 'opus', effort: 'max', conception: null } as any, true)).toBeNull()
  for (const conception of ['max', 'HIGH', '', 2, undefined, ['high']]) expect([conception, launchCard(RUN(SENT), 'E', { model: 'opus', effort: 'medium', conception } as any, true)]).toEqual([conception, null])
  expect(launchCard(RUN(SENT), 'E', undefined as any, true)).toBeNull()
  expect([LAUNCH_MODELS, LAUNCH_EFFORTS]).toEqual([['opus', 'sonnet', 'haiku'], ['low', 'medium', 'high', 'xhigh']])
  // Les listes sont celles d'un rôle, moins Fable.
  expect(launchCard(RUN(SENT), 'E', { model: 'haiku', effort: 'low', conception: null }, true)).toEqual({ mission: 'm1', group: 'E', at: NOW, seq: 1, title: 'Boutique · Groupe E · Icône', worktree: 'groupe-boutique-E', model: 'haiku', effort: 'low', conception: null })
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
    ['calculé, un module', 'opus', 'medium', ' — Opus medium'],
    ['calculé, plusieurs modules', 'opus', 'high', ' — Opus high (plusieurs modules de code)'],
    ['sans logique', 'opus', 'medium', ' — Opus medium, sans logique'],
    ['xhigh imposé', 'opus', 'xhigh', ' — Opus xhigh, imposé'],
    ['xhigh imposé, sans logique', 'opus', 'xhigh', ' — Opus xhigh, imposé'],
    ['Fable', 'opus', 'high', ' — Fable high, imposé'],
  ])
  // Chaque réglage est dans les listes fermées de la fiche.
  for (const [, setting] of cases) expect([LAUNCH_MODELS.includes(setting.model), LAUNCH_EFFORTS.includes(setting.effort)]).toEqual([true, true])
})

// ─── Le réglage des rôles : ce qui part, dans la fiche et sur la ligne du groupe ─────────────────────

/** Le réglage des rôles quand ceux de `values` ont changé, les autres au défaut : lu par le vrai lecteur. */
const rolesWith = (values: Partial<Record<RoleId, Record<string, string>>>) =>
  settleRoles({ state: 'read', entries: Object.fromEntries(Object.entries(values).map(([id, value]) => [id, { ...value, at: '2026-12-23T08:00:00.000Z' }])) } as RolesFile, { state: 'absent' }, Date.parse('2026-12-23T09:00:00.000Z')).settings

const ONE: Ticket[] = [{ id: 't1', name: 'T', status: 'todo', files: ['src/a.ts'] } as Ticket]
const TWO: Ticket[] = [...ONE, { id: 't2', name: 'U', status: 'todo', files: ['scripts/b.py'] } as Ticket]

/** Les cinq cas d'un lancement, chacun avec le rôle dont il lit le réglage. */
const CASES: [RoleId, readonly Ticket[], 'xhigh' | 'fable' | undefined, boolean, string][] = [
  ['worker-ordinaire', ONE, undefined, false, ''],
  ['worker-conception', TWO, undefined, false, ' (plusieurs modules de code)'],
  ['worker-sans-logique', ONE, undefined, true, ', sans logique'],
  ['relance-xhigh', TWO, 'xhigh', false, ', imposé'],
  ['relance-fable', TWO, 'fable', false, ', imposé'],
]

test('chaque cas de lancement lit le réglage de son rôle, et de lui seul : la fiche et la ligne disent la même valeur', () => {
  for (const [role, open, imposed, isNoLogic, tail] of CASES) {
    const roles = rolesWith({ [role]: { model: 'haiku', effort: 'low' } })
    expect([role, groupLaunchSetting(open, [], imposed, isNoLogic, roles)]).toMatchObject([role, { model: 'haiku', effort: 'low', isFable: false }])
    expect([role, groupLaunchNote(open, [], imposed, isNoLogic, roles)]).toEqual([role, ` — Haiku low${tail}`])
    // Les quatre autres cas n'en changent pas, sauf la fiche de « ↗ Fable », dont le modèle est celui de « ↗ xhigh »,
    // et celle de « Worker de groupe », qui porte l'effort d'un choix de conception (`conception`).
    for (const [other, o, i, n] of CASES) if (other !== role && !(role === 'relance-xhigh' && other === 'relance-fable') && !(role === 'worker-conception' && other === 'worker-ordinaire')) expect([role, other, groupLaunchSetting(o, [], i, n, roles)]).toEqual([role, other, groupLaunchSetting(o, [], i, n)])
  }
})

test('le champ conception : l’effort du rôle « choix de conception » pour un groupe parti au rôle « Worker de groupe », null pour tout autre', () => {
  const roles = rolesWith({ 'worker-conception': { model: 'haiku', effort: 'xhigh' } })
  for (const [role, open, imposed, isNoLogic] of CASES) {
    expect([role, groupLaunchSetting(open, [], imposed, isNoLogic).conception]).toEqual([role, role === 'worker-ordinaire' ? 'high' : null])
    expect([role, groupLaunchSetting(open, [], imposed, isNoLogic, roles).conception]).toEqual([role, role === 'worker-ordinaire' ? 'xhigh' : null])
  }
  // Le modèle du rôle « choix de conception » ne passe jamais dans la fiche du rôle « Worker de groupe » ; sur Fable, rien à relever.
  expect(groupLaunchSetting(ONE, [], undefined, false, roles)).toMatchObject({ model: 'opus', effort: 'medium' })
  expect(groupLaunchSetting(ONE, [], undefined, false, rolesWith({ 'worker-conception': { model: 'fable', effort: 'low' } }))).toMatchObject({ model: 'opus', conception: 'low', isFable: false })
  expect(groupLaunchSetting(ONE, [], undefined, false, rolesWith({ 'worker-ordinaire': { model: 'fable', effort: 'low' } })).conception).toBeNull()
})

test('la commande claude --bg directe dit elle-même l’effort d’un choix de conception, au réglage, pour les seuls groupes à relever', async ($, on) => {
  const { text } = await world($, on, { refuses: () => true, steps: async act => act.press('launch-parallel-linked') })
  expect(text).toContain("S'il reste un choix de conception à faire à l'un des groupes A, E, écris --effort high pour lui, à la place de l'effort de sa ligne ; les autres groupes gardent celui de leur ligne. ")
  expect(text).not.toContain('--conception')
})

test('la même, le rôle « choix de conception » réglé plus bas que l’effort du groupe : la demande dit que l’effort de la ligne reste', async ($, on) => {
  const { text } = await world($, on, { roles: { 'worker-conception': { model: 'opus', effort: 'low' } }, refuses: () => true, steps: async act => act.press('launch-linked-E') })
  expect(text).toContain('Groupe E (Icône)')
  expect(text).toContain("S'il reste un choix de conception à faire au groupe, il garde l'effort de sa ligne : le réglage ne le relève pas. ")
})

test('un choix de conception restant : une condition que Claude juge, l’effort qui part pour les seuls groupes à relever, celui du bouton gardé', () => {
  const plain = groupLaunchSetting(ONE, [], undefined, false)
  const noLogic = groupLaunchSetting(ONE, [], undefined, true)
  expect(DESIGN_EFFORT(['E'], [plain], undefined, false)).toBe("S'il reste un choix de conception à faire au groupe E, écris --effort high pour lui, à la place de l'effort de sa ligne. ")
  expect(DESIGN_EFFORT(['A', 'E'], [noLogic, plain], undefined, true)).toBe("S'il reste un choix de conception à faire au groupe E, --conception le fait partir en high, à la place de l'effort de sa ligne ; les autres groupes gardent celui de leur ligne. ")
  expect(DESIGN_EFFORT(['A', 'B'], [noLogic, noLogic], undefined, true)).toBe("S'il reste un choix de conception à faire à un groupe, il garde l'effort de sa ligne : le réglage ne le relève pas, même par --conception. ")
  for (const imposed of ['xhigh', 'fable'] as const) {
    const launch = [groupLaunchSetting(ONE, [], imposed, false)]
    expect(DESIGN_EFFORT(['E'], launch, imposed, false)).toBe('')
    expect(DESIGN_EFFORT(['E'], launch, imposed, true)).toBe("Un choix de conception restant ne change pas l'effort que j'ai choisi par ce bouton : n'ajoute pas --conception. ")
  }
})

for (const button of ['launch-xhigh-E', 'launch-fable-E'])
  test(`${button} : la demande entière dit après la commande ce que devient un choix de conception`, async ($, on) => {
    const { text, written } = await world($, on, { steps: async act => act.press(button) })
    expect(Object.values(cards(written))[0]).toMatchObject({ conception: null })
    expect(text).toContain('dit après les commandes')
    expect(text).toContain("n'ajoute pas --conception. ")
  })

test('par le script, la demande n’écrit aucune valeur d’effort dans la commande : --conception, la valeur dans la fiche, et ce qu’il donne dit à côté', async ($, on) => {
  const { written, text } = await world($, on, { roles: { 'worker-conception': { model: 'sonnet', effort: 'xhigh' } }, steps: async act => act.press('launch-linked-E') })
  expect(Object.values(cards(written))[0]).toMatchObject({ model: 'opus', effort: 'medium', conception: 'xhigh' })
  expect(text).toContain("ajoute seulement : --conception, sans valeur, s'il reste au groupe un choix de conception")
  expect(text).toContain("S'il reste un choix de conception à faire au groupe E, --conception le fait partir en xhigh, à la place de l'effort de sa ligne. ")
  expect(text).not.toContain('--effort high')
  expect(text).not.toContain('--effort xhigh')
})

test('un rôle de lancement sur Fable : jamais Fable dans la fiche, le modèle par défaut du rôle ; pour « ↗ Fable », celui de « ↗ xhigh »', () => {
  for (const [role, open, imposed, isNoLogic, tail] of CASES) {
    const roles = rolesWith({ [role]: { model: 'fable', effort: 'high' } })
    const setting = groupLaunchSetting(open, [], imposed, isNoLogic, roles)
    expect([role, setting.model, setting.effort, setting.isFable]).toEqual([role, 'opus', 'high', true])
    expect([role, groupLaunchNote(open, [], imposed, isNoLogic, roles)]).toEqual([role, ` — Fable high${tail}`])
    expect(launchCard(RUN(SENT), 'E', setting, true)?.model).toBe('opus')
  }
  // « ↗ Fable » prend le modèle réglé de « ↗ xhigh », ou son défaut quand il vaut lui-même Fable.
  expect(groupLaunchSetting(ONE, [], 'fable', false, rolesWith({ 'relance-xhigh': { model: 'sonnet', effort: 'low' } }))).toMatchObject({ model: 'sonnet', effort: 'high', isFable: true })
  expect(groupLaunchSetting(ONE, [], 'fable', false, rolesWith({ 'relance-xhigh': { model: 'fable', effort: 'low' } }))).toMatchObject({ model: 'opus', effort: 'high', isFable: true })
  // « ↗ Fable » réglé hors de Fable : un groupe comme un autre, sans la marque.
  expect(groupLaunchSetting(ONE, [], 'fable', false, rolesWith({ 'relance-fable': { model: 'opus', effort: 'xhigh' } }))).toMatchObject({ model: 'opus', effort: 'xhigh', isFable: false })
})

test('un worker marqué suit l’effort de « ↗ Fable », quel que soit le rôle réglé sur Fable : la ligne et la fiche disent celui-là', () => {
  const roles = rolesWith({ 'worker-ordinaire': { model: 'fable', effort: 'low' }, 'relance-fable': { model: 'fable', effort: 'medium' } })
  expect(groupLaunchSetting(ONE, [], undefined, false, roles)).toMatchObject({ model: 'opus', effort: 'medium', isFable: true })
  expect(groupLaunchNote(ONE, [], undefined, false, roles)).toBe(' — Fable medium')
})

test('la ligne nomme le minimum d’un ticket de jugement ou de design ouvert, au réglage du moment, quand il relève l’effort du lancement', () => {
  const judged = [{ ...ONE[0]!, judgment: true }]
  const drawn = [{ ...ONE[0]!, design: true }]
  expect(groupLaunchNote(judged, [], undefined, false)).toBe(' — Opus medium, xhigh au moins pendant un ticket de jugement')
  expect(groupLaunchNote(drawn, [], undefined, false)).toBe(' — Opus medium, high au moins pendant un ticket de design')
  expect(groupLaunchNote([...judged, { ...drawn[0]!, id: 't9' }], [], undefined, false)).toBe(' — Opus medium, xhigh au moins pendant un ticket de jugement, high au moins pendant un ticket de design')
  expect(groupLaunchNote(drawn, [], undefined, true)).toBe(' — Opus medium, sans logique, high au moins pendant un ticket de design')
  expect(groupLaunchNote(judged, [], undefined, false, rolesWith({ 'ticket-jugement': { effort: 'high' } }))).toBe(' — Opus medium, high au moins pendant un ticket de jugement')
  // Rien à relever, ou un worker sur Fable, où ces minimums ne jouent pas : rien n'est dit.
  expect(groupLaunchNote(judged, [], 'xhigh', false)).toBe(' — Opus xhigh, imposé')
  expect(groupLaunchNote(judged, [], 'xhigh', false, rolesWith({ 'relance-xhigh': { model: 'opus', effort: 'high' } }))).toBe(' — Opus high, imposé, xhigh au moins pendant un ticket de jugement')
  expect(groupLaunchNote(judged, [], 'fable', false, rolesWith({ 'relance-fable': { model: 'fable', effort: 'low' } }))).toBe(' — Fable low, imposé')
})

test('une vague dont un seul groupe a son rôle sur Fable : lui seul a le brief Fable et la marque, sa fiche porte le modèle par défaut du rôle', async ($, on) => {
  const { written, text } = await world($, on, { roles: { 'worker-sans-logique': { model: 'fable', effort: 'low' }, 'worker-ordinaire': { model: 'sonnet', effort: 'low' } }, steps: async act => act.press('launch-parallel-linked') })
  const byGroup = Object.fromEntries(Object.values(cards(written)).map(card => [card.group, `${card.model} ${card.effort}`]))
  expect(byGroup).toEqual({ A: 'sonnet low', D: 'opus high', E: 'sonnet low' })
  expect(text).toContain(' — Fable high, sans logique')
  expect(text.split(' — Sonnet low')).toHaveLength(3)
  const briefs = Object.entries(written).filter(([path]) => path.endsWith('.md'))
  for (const [path, brief] of briefs) expect([path.includes('-D-'), path.endsWith('-fable.md'), brief.includes('"model": "fable"')]).toEqual(Array(3).fill(path.includes('-D-')))
  expect(text).toContain("Un groupe dont la ligne nomme Fable y part par un rôle que j'ai réglé sur Fable.")
  // Un rôle réglé par la personne : aucune question à lui poser.
  expect(text).not.toContain('question bloquante')
})

test('la même vague sans brief écrit : la marque n’est écrite que dans l’appel du groupe sur Fable, en entier', async ($, on) => {
  const { text } = await world($, on, { roles: { 'worker-sans-logique': { model: 'fable', effort: 'low' } }, refuses: () => true, steps: async act => act.press('launch-parallel-linked') })
  const marked = [...text.matchAll(/\{"delegate": [^{}]*\}/g)].map(m => m[0]).filter(call => call.includes('"model": "fable"'))
  expect(marked).toHaveLength(1)
  expect(marked[0]).toContain('"group": "D"')
  expect(text).toContain('"group": "<id du groupe>", "main": "[<ref>]"}')
})

test('le réglage changé après l’écriture ne réécrit pas la fiche : seule une nouvelle demande en écrit une autre', async ($, on) => {
  const roles = { 'worker-ordinaire': { model: 'haiku', effort: 'low' } }
  const { written } = await world($, on, {
    roles,
    steps: async act => {
      await act.press('launch-linked-E')
      roles['worker-ordinaire'] = { model: 'opus', effort: 'xhigh' }
      await act.tick(60_000)
      await act.call({ note: 'un pas' })
    },
  })
  expect(Object.values(cards(written)).map(card => `${card.model} ${card.effort}`)).toEqual(['haiku low'])
})
