// La table des rôles, la lecture pure des deux fichiers du réglage et leur lecture sur le disque.
// Invariant : « Une valeur lue dans le fichier de réglage n'atteint jamais une commande ni une requête si elle n'est pas,
// mot pour mot, dans la liste fermée des modèles et des efforts que flow-board connaît. Fichier absent, illisible, ou
// valeur inconnue : le rôle prend son défaut, jamais autre chose, et la page le signale. »

import { expect, test } from 'claude-code/testing'

import { ROLES, ROLES_FILE_MAX, ROLE_CHOICES, ROLE_EFFORTS, ROLE_MODELS, parseRolesFile, settleRoles, type RoleId, type RolesFile } from '../hooks/roles.ts'
import { loadRoles, roleSetting, rolesPaths } from '../hooks/roles-store.ts'
import { CORPUS, NON_TEXT } from './corpus.mjs'
import { fileDisk, type FileDisk } from './disque-memoire.ts'

const NOW = Date.parse('2026-12-22T12:00:00.000Z')
const iso = (ms: number): string => new Date(ms).toISOString()
const AT = iso(NOW - 3_600_000)
const LATER = iso(NOW - 60_000)

/** Le tableau de la page, recopié de sa description : titre, libellé, valeur par défaut. */
const TABLE: [string, string, string, string][] = [
  ['coo', 'COO et manager', 'COO', 'opus medium'],
  ['cadrage-manuel', 'COO et manager', 'Manager, cadrage d\'une mission en manuel', 'opus high'],
  ['cadrage-auto', 'COO et manager', 'Manager, cadrage d\'une mission en auto', 'opus xhigh'],
  ['suivi-groupes', 'COO et manager', 'Manager, suivi des groupes', 'opus medium'],
  ['manager-autres', 'COO et manager', 'Manager, autres phases', 'opus high'],
  ['worker-ordinaire', 'Workers', 'Worker de groupe', 'opus medium'],
  ['worker-conception', 'Workers', 'Worker de groupe, choix de conception ou plusieurs modules', 'opus high'],
  ['worker-sans-logique', 'Workers', 'Worker d\'un groupe sans logique', 'opus medium'],
  ['relance-xhigh', 'Workers', 'Groupe relancé par « ↗ xhigh »', 'opus xhigh'],
  ['relance-fable', 'Workers', 'Groupe relancé par « ↗ Fable »', 'fable high'],
  ['diagnostic', 'Workers', 'Worker de diagnostic de bug', 'opus high'],
  ['diagnostic-2', 'Workers', 'Worker de diagnostic, seconde tentative', 'opus xhigh'],
  ['retro-pistes', 'Workers', 'Worker de rétro ou de pistes', 'opus high'],
  ['ticket-sensible', 'Workers', 'Pendant un ticket en zone sensible', 'high au moins'],
  ['ticket-jugement', 'Workers', 'Pendant un ticket de jugement', 'xhigh au moins'],
  ['ticket-design', 'Workers', 'Pendant un ticket de design', 'high au moins'],
  ['relance-bug', 'Workers', 'Relance conseillée d\'un bug non résolu', '↗ xhigh'],
  ['relecteur-ticket', 'Revues', 'Relecteur d\'un ticket hors zone sensible', 'opus medium'],
  ['relecteur-sensible', 'Revues', 'Relecteur d\'un ticket sensible (axe Spec)', 'opus high'],
  ['passe-bogues', 'Revues', 'Passe « bogues »', 'opus high'],
  ['revue-groupe', 'Revues', 'Revue de groupe', 'opus high'],
  ['relecture-fond-forme', 'Revues', 'Relecture du fond et de la forme', 'opus high'],
  ['revue-securite', 'Revues', 'Revue de sécurité', 'opus high'],
  ['consultant', 'Spécialistes', 'Consultant', 'fable medium'],
  ['consultant-sonnet', 'Spécialistes', 'Consultant, depuis une discussion sur Sonnet', 'opus high'],
  ['explorateur', 'Spécialistes', 'Explorateur', 'sonnet medium'],
  ['explorateur-liens', 'Spécialistes', 'Explorateur, quand il a manqué des liens entre modules', 'sonnet high'],
  ['recherche', 'Spécialistes', 'Recherche de documentation', 'sonnet medium'],
  ['guide-claude-code', 'Spécialistes', 'Questions sur Claude Code', 'sonnet medium'],
  ['implementation', 'Spécialistes', 'Implémentation déléguée', 'opus medium'],
  ['implementation-difficile', 'Spécialistes', 'Implémentation déléguée, bug difficile ou tests qui échouent', 'opus high'],
]
const shown = (v: { model?: string; effort?: string; choice?: string }): string => (v.choice ? `↗ ${v.choice}` : v.model ? `${v.model} ${v.effort}` : `${v.effort} au moins`)

test('la table : trente et un rôles, dans l’ordre de la page, chacun avec son titre, son libellé et son défaut', () => {
  expect(ROLES.map(r => [r.id, r.section, r.label, shown(r.default)])).toEqual(TABLE)
  expect(ROLES.length).toBe(31)
})

test('les listes fermées : ni max, ni autre nom ; aucun défaut en low', () => {
  expect([...ROLE_MODELS]).toEqual(['opus', 'sonnet', 'haiku', 'fable'])
  expect([...ROLE_EFFORTS]).toEqual(['low', 'medium', 'high', 'xhigh'])
  expect([...ROLE_CHOICES]).toEqual(['xhigh', 'fable'])
  expect(TABLE.filter(([, , , value]) => value.includes('low'))).toEqual([])
})

// La lecture pure, une ligne du tableau du ticket par test.

const ABSENT: RolesFile = { state: 'absent' }
const text = (roles: unknown, over: Record<string, unknown> = {}): string => JSON.stringify({ v: 1, roles, ...over })
const file = (roles: unknown): RolesFile => parseRolesFile({ kind: 'text', text: text(roles) })
const full = (model: unknown, effort: unknown, ...at: [unknown?]) => ({ at: at.length ? at[0] : AT, model, effort })
/** Le réglage d'un rôle, d'après l'entrée du poste et celle reçue. */
const setting = (id: RoleId, here?: unknown, received?: unknown) => settleRoles(here === undefined ? ABSENT : file({ [id]: here }), received === undefined ? ABSENT : file({ [id]: received }), NOW).settings[id]
/** Tous les rôles au défaut, sans un seul réglage, avec cette provenance. */
const allDefault = (settings: Record<string, { value: unknown; from: string }>, from: string): boolean => ROLES.every(r => JSON.stringify(settings[r.id]) === JSON.stringify({ value: r.default, from }))

test('fichier absent : rien de ce fichier, l’autre compte seul', () => {
  expect(allDefault(settleRoles(ABSENT, ABSENT, NOW).settings, 'default')).toBe(true)
  expect(setting('coo', full('sonnet', 'high'))).toEqual({ value: { model: 'sonnet', effort: 'high' }, from: 'here' })
  expect(setting('coo', undefined, full('haiku', 'low'))).toEqual({ value: { model: 'haiku', effort: 'low' }, from: 'received' })
})

test('lecture ratée, texte vide, JSON abîmé, rôles hors forme, trop gros : tous les rôles au défaut, et lequel des deux fichiers', () => {
  const good = file({ coo: full('sonnet', 'high') })
  const broken: RolesFile[] = [
    parseRolesFile({ kind: 'unread' }),
    ...['', '  ', '{"v":1,"roles":{"coo":', 'null', '[]', '"x"', '12', '{}', text(null), text([]), text('tout'), text({}, { v: 0 }), text({}, { v: '1' }), text({}, { v: null }), text({}, { v: undefined })].map(t => parseRolesFile({ kind: 'text', text: t })),
    parseRolesFile({ kind: 'text', text: text({ coo: full('sonnet', 'high') }) + ' '.repeat(ROLES_FILE_MAX) }),
  ]
  for (const bad of broken) {
    const here = settleRoles(bad, good, NOW)
    expect([here.state, allDefault(here.settings, 'unread')]).toEqual(['here', true])
    const received = settleRoles(good, bad, NOW)
    expect([received.state, allDefault(received.settings, 'unread')]).toEqual(['received', true])
  }
})

test('version plus récente, dans l’un ou l’autre fichier : tous les rôles au défaut, signalé ; elle passe avant « illisible »', () => {
  const good = file({ coo: full('sonnet', 'high') })
  const newer = parseRolesFile({ kind: 'text', text: text({ coo: full('sonnet', 'high') }, { v: 2 }) })
  for (const [here, received] of [[newer, good], [good, newer], [newer, ABSENT], [parseRolesFile({ kind: 'unread' }), newer]] as const) {
    const read = settleRoles(here, received, NOW)
    expect([read.state, allDefault(read.settings, 'unread')]).toEqual(['newer', true])
  }
})

test('entrée hors forme : ce rôle au défaut, signalé, les autres gardent leur réglage', () => {
  const bad: [RoleId, unknown][] = [
    ['coo', full('gpt', 'high')],
    ['coo', full('opus', 'max')],
    ['coo', full('Opus', 'high')],
    ['coo', { at: AT, effort: 'high' }],
    ['coo', { at: AT, model: 'opus' }],
    ['coo', { at: AT, choice: 'fable' }],
    ['coo', { ...full('opus', 'low'), plus: 1 }],
    ['coo', { ...full('opus', 'low'), default: true }],
    ['coo', { at: AT, default: false }],
    ['coo', { at: AT, default: 'true' }],
    ['coo', { default: true }],
    ['coo', {}],
    ['coo', null],
    ['coo', 'opus'],
    ['coo', ['opus', 'high']],
    ['ticket-design', full('opus', 'low')],
    ['ticket-design', { at: AT, effort: 'max' }],
    ['relance-bug', { at: AT, choice: 'opus' }],
    ['relance-bug', { at: AT, effort: 'xhigh' }],
  ]
  for (const [id, entry] of bad) {
    for (const side of ['here', 'received']) {
      const one = file({ [id]: entry, recherche: full('haiku', 'low') })
      const read = side === 'here' ? settleRoles(one, ABSENT, NOW) : settleRoles(ABSENT, one, NOW)
      expect([JSON.stringify(entry), read.state, read.settings[id]]).toEqual([JSON.stringify(entry), 'ok', { value: ROLES.find(r => r.id === id)!.default, from: 'unread', flaw: 'value' }])
      expect(read.settings.recherche).toEqual({ value: { model: 'haiku', effort: 'low' }, from: side as 'here' })
    }
  }
})

test('date illisible : une seule forme vaut, à la milliseconde et en UTC, d’un jour qui existe', () => {
  for (const at of [undefined, null, 12, '', 'hier', '2026-12-22', '2026-12-22T10:00:00Z', '2026-12-22T10:00:00.000+01:00', '2026-12-22 10:00:00.000Z', '2026-02-30T10:00:00.000Z', '2026-12-22T25:00:00.000Z', `${AT}\n`, ` ${AT}`, '+002026-12-22T10:00:00.000Z']) {
    expect([at, setting('coo', full('sonnet', 'low', at))]).toEqual([at, { value: { model: 'opus', effort: 'medium' }, from: 'unread', flaw: 'value' }])
  }
})

test('date plus d’un jour après l’heure du poste : ce rôle au défaut, signalé ; un jour pile passe', () => {
  expect(setting('coo', full('sonnet', 'low', iso(NOW + 86_400_001)))).toEqual({ value: { model: 'opus', effort: 'medium' }, from: 'unread', flaw: 'future' })
  expect(setting('coo', full('sonnet', 'low', iso(NOW + 86_400_000)))).toEqual({ value: { model: 'sonnet', effort: 'low' }, from: 'here' })
  expect(setting('coo', { at: iso(NOW + 86_400_001), default: true })).toMatchObject({ from: 'unread', flaw: 'future' })
})

test('rôle inconnu de cette version : ignoré, sans signal', () => {
  const read = settleRoles(file({ demain: full('opus', 'max'), constructor: 1 }), file({ 'autre-role': 'x' }), NOW)
  expect([read.state, allDefault(read.settings, 'default')]).toEqual(['ok', true])
})

test('retour au défaut : le défaut du rôle, sans signal, et il l’emporte sur une entrée reçue plus ancienne', () => {
  expect(setting('coo', { at: LATER, default: true }, full('sonnet', 'low'))).toEqual({ value: { model: 'opus', effort: 'medium' }, from: 'default' })
  expect(setting('coo', { at: AT, default: true }, full('sonnet', 'low', LATER))).toEqual({ value: { model: 'sonnet', effort: 'low' }, from: 'received' })
})

test('une entrée hors forme d’un côté, valide de l’autre : le défaut, signalé, jamais l’autre valeur', () => {
  const byDefault = { value: { model: 'opus', effort: 'medium' }, from: 'unread', flaw: 'value' }
  expect(setting('coo', full('gpt', 'high'), full('sonnet', 'low', LATER))).toEqual(byDefault as never)
  expect(setting('coo', full('sonnet', 'low', LATER), full('gpt', 'high'))).toEqual(byDefault as never)
})

test('les formes d’effort seul et de bouton se lisent', () => {
  expect(setting('ticket-design', { at: AT, effort: 'xhigh' })).toEqual({ value: { effort: 'xhigh' }, from: 'here' })
  expect(setting('relance-bug', { at: AT, choice: 'fable' })).toEqual({ value: { choice: 'fable' }, from: 'here' })
})

test('corpus hostile : une valeur piégée ne sort jamais du lecteur, quel que soit son champ', () => {
  const allowed = new Set<unknown>([...ROLE_MODELS, ...ROLE_EFFORTS])
  const leaks: string[] = []
  const hostile = Object.entries(CORPUS).flatMap(([name, token]) => ['opus', 'high'].flatMap(word => [`${token}${word}`, `${word}${token}`, `${word.slice(0, 2)}${token}${word.slice(2)}`].map(value => [name, value] as const)))
  const cases: (readonly [string, unknown])[] = [...hostile, ...['OPUS', 'Opus', 'opus high', 'opus;ls', '../opus', 'opus"', 'max', 'claude-opus-5-6'].map(v => [v, v] as const), ...Object.entries(NON_TEXT)]
  for (const [name, value] of cases) {
    for (const [id, entry] of [['coo', full(value, 'high')], ['coo', full('sonnet', value)], ['ticket-design', { at: AT, effort: value }], ['relance-bug', { at: AT, choice: value }], ['coo', full('sonnet', 'low', value)]] as [RoleId, unknown][]) {
      const got = setting(id, entry)
      if (got.from !== 'unread' || Object.values(got.value).some(v => !allowed.has(v))) leaks.push(`${name} dans ${id}`)
    }
  }
  expect(leaks).toEqual([])
  // Les mêmes champs, bien remplis, passent : un refus vient bien de la valeur piégée.
  expect(setting('coo', full('sonnet', 'low')).from).toBe('here')
})

// La lecture sur le disque.

const HOME = '/h/.claude'
const PATHS = rolesPaths(HOME)
const world = (root = `${HOME}/plugins/cache/x/flow-board`) => {
  const clock = { at: NOW }
  const disk = fileDisk(() => clock.at)
  disk.put(`${HOME}/flow-board/autre.json`, '{}')
  const calls: string[] = []
  disk.hook = (call, path) => void calls.push(`${call} ${path.split('/').pop()}`)
  return { clock, disk, calls, $: { plugin: { root }, clock: { now: async () => clock.at }, fs: disk.fs } }
}
/** Pose un fichier et vide la mémoire du lecteur : un chemin par test ne suffit pas, il est fixe. */
const reset = async (w: { $: unknown; disk: FileDisk }) => {
  for (const path of [PATHS.here, PATHS.received]) {
    w.disk.put(path, '{abîmé')
    await loadRoles(w.$)
    w.disk.drop(path)
  }
  await loadRoles(w.$)
}

test('les deux fichiers sont lus sous le dossier de Claude, et le réglage d’un rôle dit d’où il vient', async () => {
  const w = world()
  await reset(w)
  expect(PATHS).toEqual({ here: '/h/.claude/flow-board/modeles-par-role.json', received: '/h/.claude/flow-board/modeles-par-role.recu.json' })
  expect(await roleSetting(w.$, 'coo')).toEqual({ value: { model: 'opus', effort: 'medium' }, from: 'default' })
  w.disk.put(PATHS.received, text({ coo: full('sonnet', 'low'), explorateur: full('haiku', 'xhigh') }))
  expect(await roleSetting(w.$, 'coo')).toEqual({ value: { model: 'sonnet', effort: 'low' }, from: 'received' })
  w.disk.put(PATHS.here, text({ coo: full('fable', 'high', LATER) }))
  expect(await roleSetting(w.$, 'coo')).toEqual({ value: { model: 'fable', effort: 'high' }, from: 'here' })
  expect(await roleSetting(w.$, 'explorateur')).toEqual({ value: { model: 'haiku', effort: 'xhigh' }, from: 'received' })
})

test('pas de dossier de Claude : tous les rôles au défaut, « pas d’endroit où garder ce réglage », sans toucher au disque', async () => {
  const w = world('/ailleurs/flow-board')
  const read = await loadRoles(w.$)
  expect([read.state, allDefault(read.settings, 'unread')]).toEqual(['nowhere', true])
  expect(w.calls).toEqual([])
})

test('fichier inchangé : lu une fois, puis reconnu à sa version ; changé, il est pris à l’appel suivant', async () => {
  const w = world()
  await reset(w)
  w.disk.put(PATHS.here, text({ coo: full('sonnet', 'low') }))
  expect((await roleSetting(w.$, 'coo')).value).toEqual({ model: 'sonnet', effort: 'low' })
  w.calls.length = 0
  expect((await roleSetting(w.$, 'coo')).value).toEqual({ model: 'sonnet', effort: 'low' })
  expect(w.calls).toEqual(['stat modeles-par-role.json', 'stat modeles-par-role.recu.json'])
  w.disk.put(PATHS.here, text({ coo: full('haiku', 'low') }))
  expect((await roleSetting(w.$, 'coo')).value).toEqual({ model: 'haiku', effort: 'low' })
  w.disk.drop(PATHS.here)
  expect((await roleSetting(w.$, 'coo')).from).toBe('default')
})

test('sans version (un Claude Code plus ancien), la date et la taille disent qu’un fichier a changé', async () => {
  const w = world()
  const stat = w.disk.fs.stat
  w.$.fs = { ...w.disk.fs, stat: async (path: string) => ({ ...(await stat(path)), version: undefined }) }
  await reset(w)
  w.disk.put(PATHS.here, text({ coo: full('sonnet', 'high') }), NOW - 50_000)
  expect((await roleSetting(w.$, 'coo')).value.effort).toBe('high')
  w.disk.put(PATHS.here, text({ coo: full('sonnet', 'low') }), NOW - 50_000)
  expect((await roleSetting(w.$, 'coo')).value.effort).toBe('low')
  w.disk.put(PATHS.here, text({ coo: full('haiku', 'low') }), NOW - 40_000)
  expect((await roleSetting(w.$, 'coo')).value.model).toBe('haiku')
})

test('fichier de réglage qui est un lien : sa version est celle du lien, et un changement de la cible se voit quand même', async () => {
  const w = world()
  const stat = w.disk.fs.stat
  w.$.fs = { ...w.disk.fs, stat: async (path: string) => ({ ...(await stat(path)), isLink: true, version: 7 }) }
  await reset(w)
  w.disk.put(PATHS.here, text({ coo: full('sonnet', 'high') }), NOW - 50_000)
  expect((await roleSetting(w.$, 'coo')).value.effort).toBe('high')
  w.disk.put(PATHS.here, text({ coo: full('sonnet', 'xhigh') }), NOW - 50_000)
  expect((await roleSetting(w.$, 'coo')).value.effort).toBe('xhigh')
  w.disk.put(PATHS.here, text({ coo: full('haiku', 'xhigh') }), NOW - 40_000)
  expect((await roleSetting(w.$, 'coo')).value.model).toBe('haiku')
})

test('fichier écrit à l’instant : pas gardé en mémoire, une écriture de même marque se voit', async () => {
  const w = world()
  await reset(w)
  const stat = w.disk.fs.stat
  w.$.fs = { ...w.disk.fs, stat: async (path: string) => ({ ...(await stat(path)), version: 7 }) }
  w.disk.put(PATHS.here, text({ coo: full('haiku', 'high') }), NOW - 500)
  expect((await roleSetting(w.$, 'coo')).value.model).toBe('haiku')
  // Même version, même date, même taille : seul l'âge du fichier dit de ne pas s'y fier.
  w.disk.put(PATHS.here, text({ coo: full('fable', 'high') }), NOW - 500)
  expect((await roleSetting(w.$, 'coo')).value.model).toBe('fable')
})

test('absence : confirmée par la liste du dossier, puis tenue tant que le disque répond « absent »', async () => {
  const w = world()
  await reset(w)
  w.calls.length = 0
  expect((await loadRoles(w.$)).state).toBe('ok')
  expect(w.calls).toEqual(['stat modeles-par-role.json', 'stat modeles-par-role.recu.json'])
  w.disk.put(PATHS.received, text({ coo: full('sonnet', 'low') }))
  expect((await roleSetting(w.$, 'coo')).from).toBe('received')
})

test('lecture ratée d’un fichier présent : les défauts, lequel des deux, et rien n’en est gardé', async () => {
  for (const side of ['here', 'received'] as const) {
    const w = world()
    await reset(w)
    w.disk.put(PATHS[side], text({ coo: full('sonnet', 'low') }))
    let isBroken = true
    w.disk.hook = (call, path) => {
      if (isBroken && path === PATHS[side] && call === 'read') throw new Error('EACCES')
    }
    const read = await loadRoles(w.$)
    expect([read.state, allDefault(read.settings, 'unread')]).toEqual([side, true])
    isBroken = false
    expect((await roleSetting(w.$, 'coo')).value).toEqual({ model: 'sonnet', effort: 'low' })
    // Le disque muet sur un fichier déjà lu : ni la valeur gardée, ni une absence.
    w.disk.hook = (_call, path) => {
      if (path === PATHS[side]) throw new Error('EACCES')
    }
    expect((await loadRoles(w.$)).state).toBe(side)
  }
})

test('plus de 4 Mio : hors forme, sans être lu', async () => {
  const w = world()
  await reset(w)
  w.disk.put(PATHS.here, ' '.repeat(ROLES_FILE_MAX + 1))
  w.calls.length = 0
  expect((await loadRoles(w.$)).state).toBe('here')
  expect(w.calls).not.toContain('read modeles-par-role.json')
})

test('horloge muette : aucune entrée ne se juge, tous les rôles au défaut', async () => {
  const w = world()
  await reset(w)
  w.disk.put(PATHS.here, text({ coo: full('sonnet', 'low') }))
  for (const now of [async () => undefined, async () => { throw new Error('muette') }]) {
    const read = await loadRoles({ ...w.$, clock: { now } })
    expect([read.state, allDefault(read.settings, 'unread')]).toEqual(['here', true])
  }
})
