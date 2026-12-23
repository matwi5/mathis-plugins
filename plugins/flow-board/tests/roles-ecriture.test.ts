// L'écriture d'un clic dans le réglage des modèles et des efforts de ce poste, sur un disque en mémoire.
// Invariant : « Un clic ne change jamais que ce qu'il vise : un rôle, ou tous les rôles pour « Tout remettre au défaut ». Le
// fichier est relu sous verrou juste avant l'écriture. Une écriture interrompue ne laisse jamais un fichier illisible ni à
// moitié écrit. Une lecture ratée donne les défauts, jamais un réglage partiel. »

import { expect, test } from 'claude-code/testing'

import type { RoleChange } from '../hooks/roles-edit.ts'
import { ROLES_FILE_MAX } from '../hooks/roles.ts'
import { loadRoles, rolesPaths, writeRoles } from '../hooks/roles-store.ts'
import { fileDisk } from './disque-memoire.ts'

const NOW = Date.parse('2026-12-22T12:00:00.000Z')
const iso = (ms: number): string => new Date(ms).toISOString()
const AT = iso(NOW - 3_600_000)
const HOME = '/h/.claude'
const DIR = `${HOME}/flow-board`
const { here: HERE, received: RECEIVED } = rolesPaths(HOME)
const LOCK = `${HERE}.verrou`
const DAY = 86_400_000

const text = (roles: unknown, over: Record<string, unknown> = {}): string => JSON.stringify({ v: 1, roles, ...over })
const full = (model: string, effort: string, at: unknown = AT) => ({ at, model, effort })
const setCoo: RoleChange = { kind: 'set', role: 'coo', value: { model: 'sonnet', effort: 'low' } }
/** Le fichier après `setCoo`, parti d'un fichier absent. */
const COO_SET = text({ coo: { at: iso(NOW), model: 'sonnet', effort: 'low' } })
const EMPTY = '{"v":1,"roles":{}}'

/**
 * Un poste : son disque, son horloge, son siège. `click` fait un geste, puis vérifie ce qui vaut pour tous : le fichier reçu et
 * les fichiers voisins sont ceux d'avant.
 */
const world = (here?: string, received?: string) => {
  const clock = { at: NOW }
  const seat = { isMine: true, asked: 0 }
  const disk = fileDisk(() => clock.at)
  const neighbours: [string, string][] = [
    [`${DIR}/autre.json`, '{"a":1}'],
    [`${HERE}.illisible-1`, 'ancienne copie'],
    [`${HERE}.note.tmp`, 'pas à nous'],
    [`${DIR}/x-modeles-par-role.json.aaaaaaaaaaaaaaaaaaaa.tmp`, 'pas à nous'],
    [`${HERE}.AAAAAAAAAAAAAAAAAAAA.tmp`, 'pas à nous'],
    [`${HERE}.aaaaaaaaaaaaaaaaaaaa.tmp.txt`, 'pas à nous'],
  ]
  for (const [path, content] of neighbours) disk.put(path, content, NOW - 30 * DAY)
  if (here !== undefined) disk.put(HERE, here)
  if (received !== undefined) disk.put(RECEIVED, received)
  const calls: string[] = []
  const count = (call: string, path: string): void => void calls.push(`${call} ${path}`)
  disk.hook = count
  const $: any = { plugin: { root: `${HOME}/plugins/cache/x/flow-board` }, fs: disk.fs, clock: { now: async () => clock.at, sleep: async (ms: number) => void (clock.at += ms) } }
  const mayWrite = async (): Promise<boolean> => (seat.asked++, seat.isMine)
  const click = async (change: RoleChange) => {
    const got = (await writeRoles($, change, mayWrite)).out
    expect(disk.text(RECEIVED)).toBe(received)
    expect(neighbours.map(([path]) => disk.text(path))).toEqual(neighbours.map(([, content]) => content))
    return got
  }
  /** Ce qui reste d'une écriture : verrou et temporaires à la marque du mod. */
  const leftovers = (): string[] => disk.paths().filter(path => path === LOCK || /json\.[0-9a-z]{20}\.tmp$/.test(path) && path.startsWith(HERE))
  const copies = (): string[] => disk.paths().filter(path => path.includes('.illisible-') && path !== `${HERE}.illisible-1`)
  /** Lève sur un geste d'un chemin, `times` fois. */
  const refuse = (call: string, isPath: (path: string) => boolean, message: string, times = Infinity): void => {
    let left = times
    disk.hook = (c, path) => {
      count(c, path)
      if (c === call && isPath(path) && left-- > 0) throw new Error(message)
    }
  }
  return { clock, seat, disk, calls, count, $, mayWrite, click, leftovers, copies, refuse }
}
const isTemp = (path: string): boolean => /json\.[0-9a-z]{20}\.tmp$/.test(path)

test('changer un rôle : le fichier naît, avec cette seule entrée, à l’heure du clic ; ni verrou ni temporaire ne restent', async () => {
  const w = world()
  expect(await w.click(setCoo)).toBe('written')
  expect(w.disk.text(HERE)).toBe(COO_SET)
  expect(w.leftovers()).toEqual([])
  expect((await loadRoles(w.$)).settings.coo).toEqual({ value: { model: 'sonnet', effort: 'low' }, from: 'here' })
})

test('les formes d’effort seul et de bouton, et le retour au défaut, s’écrivent et se relisent', async () => {
  const w = world()
  expect(await w.click({ kind: 'set', role: 'ticket-design', value: { effort: 'xhigh' } })).toBe('written')
  expect(await w.click({ kind: 'set', role: 'relance-bug', value: { choice: 'fable' } })).toBe('written')
  expect((await loadRoles(w.$)).settings['relance-bug']).toEqual({ value: { choice: 'fable' }, from: 'here' })
  expect(await w.click({ kind: 'default', role: 'ticket-design' })).toBe('written')
  expect(JSON.parse(w.disk.text(HERE)!).roles['ticket-design']).toEqual({ at: iso(NOW + 1), default: true })
  expect((await loadRoles(w.$)).settings['ticket-design']).toEqual({ value: { effort: 'high' }, from: 'default' })
})

test('seule l’entrée visée change : rôles inconnus, entrées hors forme et clés inconnues gardent leur texte, au caractère près', async () => {
  const odd = '{ "note" : [1,\t{"a":"}\\",{"}] , "v":1,"roles":{"demain":{"at" : "x", "force":1e400,"n":1.0},"coo":{"at":"2026-12-22T10:00:00.000Z","model":"opus","effort":"high"},"recherche": "tout \\u00e9 cassé" ,"__proto__":{"x":1},"passe-bogues":null}, "z":-0 }\n'
  const w = world(odd)
  expect(await w.click(setCoo)).toBe('written')
  expect(w.disk.text(HERE)).toBe(`{"note":[1,\t{"a":"}\\",{"}],"v":1,"roles":{"demain":{"at" : "x", "force":1e400,"n":1.0},"coo":{"at":"${iso(NOW)}","model":"sonnet","effort":"low"},"recherche":"tout \\u00e9 cassé","__proto__":{"x":1},"passe-bogues":null},"z":-0}`)
})

test('clé en double : la dernière, celle qui se lit, est gardée', async () => {
  const w = world(`{"v":2,"v":1,"roles":{"demain":1},"roles":{"recherche":{"a":1},"recherche":{"b":2}}}`)
  expect(await w.click(setCoo)).toBe('written')
  expect(w.disk.text(HERE)).toBe(`{"v":1,"roles":{"recherche":{"b":2},"coo":{"at":"${iso(NOW)}","model":"sonnet","effort":"low"}}}`)
})

test('tout remettre au défaut : chaque rôle du fichier, connu ou non, et chaque rôle connu que le fichier reçu règle', async () => {
  const w = world(text({ coo: full('sonnet', 'low'), demain: { x: 1 }, 'passe-bogues': 'cassé' }, { autre: 1 }), text({ recherche: full('haiku', 'low'), 'inconnu-ici': full('opus', 'low'), consultant: full('gpt', 'low') }))
  expect(await w.click({ kind: 'all' })).toBe('written')
  const back = { at: iso(NOW), default: true }
  expect(JSON.parse(w.disk.text(HERE)!)).toEqual({ v: 1, autre: 1, roles: { coo: back, demain: back, 'passe-bogues': back, recherche: back, consultant: back } })
  const read = await loadRoles(w.$)
  expect([read.settings.coo.from, read.settings.recherche.from, read.settings.consultant.from]).toEqual(['default', 'default', 'unread'])
})

test('la valeur déjà en place : rien ne s’écrit, d’où qu’elle vienne', async () => {
  const cases: [string | undefined, string | undefined, RoleChange][] = [
    [text({ coo: full('sonnet', 'low') }), undefined, setCoo],
    [undefined, text({ coo: full('sonnet', 'low') }), setCoo],
    [undefined, undefined, { kind: 'set', role: 'coo', value: { effort: 'medium', model: 'opus' } }],
    [undefined, undefined, { kind: 'default', role: 'coo' }],
    [text({ coo: { at: AT, default: true } }), text({ coo: full('sonnet', 'low', iso(NOW - 2 * DAY)) }), { kind: 'default', role: 'coo' }],
    [undefined, undefined, { kind: 'all' }],
    [EMPTY, EMPTY, { kind: 'all' }],
  ]
  for (const [here, received, change] of cases) {
    const w = world(here, received)
    expect(await w.click(change)).toBe('same')
    expect([w.disk.text(HERE), w.leftovers(), w.disk.log.filter(line => line.startsWith('rename'))]).toEqual([here, [], []])
  }
})

test('la date d’un clic dépasse celle de l’entrée en vigueur, d’où qu’elle vienne, sauf une date écartée', async () => {
  const ahead = iso(NOW + 3_600_000)
  const dated = async (here?: string, received?: string, change: RoleChange = setCoo) => {
    const w = world(here, received)
    expect(await w.click(change)).toBe('written')
    expect((await loadRoles(w.$)).settings.coo.from).toBe(change.kind === 'set' ? 'here' : 'default')
    return JSON.parse(w.disk.text(HERE)!).roles.coo.at
  }
  expect(await dated(text({ coo: full('opus', 'low', ahead) }))).toBe(iso(NOW + 3_600_001))
  expect(await dated(undefined, text({ coo: full('opus', 'low', ahead) }))).toBe(iso(NOW + 3_600_001))
  expect(await dated(text({ coo: full('opus', 'low') }), text({ coo: full('opus', 'low', ahead) }), { kind: 'all' })).toBe(iso(NOW + 3_600_001))
  expect(await dated(text({ coo: full('opus', 'low') }))).toBe(iso(NOW))
  expect(await dated(text({ coo: full('opus', 'low', iso(NOW + 2 * DAY)) }))).toBe(iso(NOW))
  expect(await dated(text({ coo: full('opus', 'low', 'hier') }))).toBe(iso(NOW))
})

test('entrée du poste écartée : un clic la réécrit ; entrée reçue écartée : rien ne s’écrit, car elle tient le rôle au défaut', async () => {
  for (const bad of [full('gpt', 'low'), full('sonnet', 'low', iso(NOW + 2 * DAY))]) {
    for (const change of [setCoo, { kind: 'default', role: 'coo' } as const]) {
      const mine = world(text({ coo: bad }))
      expect(await mine.click(change)).toBe('written')
      const theirs = world(EMPTY, text({ coo: bad }))
      expect(await theirs.click(change)).toBe('blocked')
      expect(theirs.disk.text(HERE)).toBe(EMPTY)
      // Les autres lignes gardent leurs gestes.
      expect(await theirs.click({ kind: 'set', role: 'recherche', value: { model: 'haiku', effort: 'low' } })).toBe('written')
    }
  }
})

test('une valeur hors des listes ou d’une autre forme que celle du rôle ne s’écrit jamais', async () => {
  for (const value of [{ model: 'gpt', effort: 'low' }, { model: 'opus', effort: 'max' }, { choice: 'xhigh' }, { default: true }, { effort: undefined }, { model: 'opus', effort: 'low', plus: 1 }]) {
    const w = world(EMPTY)
    expect(await w.click({ kind: 'set', role: 'coo', value: value as never })).toBe('failed')
    expect([w.disk.text(HERE), w.leftovers()]).toEqual([EMPTY, []])
  }
})

test('le siège : sans lui, aucun geste ne touche au disque ; perdu juste avant le renommage, rien ne change', async () => {
  const w = world(EMPTY)
  w.seat.isMine = false
  expect(await w.click(setCoo)).toBe('seat')
  expect(w.calls).toEqual([])
  w.seat.isMine = true
  w.disk.hook = (call, path) => {
    if (call === 'write' && isTemp(path)) w.seat.isMine = false
  }
  expect(await w.click(setCoo)).toBe('seat')
  expect([w.disk.text(HERE), w.leftovers()]).toEqual([EMPTY, []])
})

test('verrou présent, même vide ou à moitié écrit, ou refusé par le moteur : cinq essais espacés, puis « une autre écriture est en cours »', async () => {
  for (const held of ['', 'abc', 'autremarqueautremarq']) {
    const w = world(EMPTY)
    w.disk.put(LOCK, held, NOW - 1_000)
    expect(await w.click(setCoo)).toBe('busy')
    expect(w.calls.filter(line => line === `write ${LOCK}`).length).toBe(5)
    expect(w.clock.at - NOW).toBe(800)
    expect([w.disk.text(HERE), w.disk.text(LOCK), w.disk.log]).toEqual([EMPTY, held, []])
  }
  for (const code of ['ELOCKED', 'EBUSY']) {
    const w = world(EMPTY)
    w.refuse('write', path => path === LOCK, `fs.write failed: ${code}`)
    expect(await w.click(setCoo)).toBe('busy')
    expect(w.calls.filter(line => line === `write ${LOCK}`).length).toBe(5)
    // Libéré au troisième essai, le clic passe.
    const later = world(EMPTY)
    later.refuse('write', path => path === LOCK, `fs.write failed: ${code}`, 2)
    expect(await later.click(setCoo)).toBe('written')
  }
})

test('verrou impossible à créer pour une autre raison : l’écriture a raté, sans parler d’une autre écriture', async () => {
  const w = world(EMPTY)
  w.refuse('write', path => path === LOCK, 'fs.write failed: EACCES')
  expect(await w.click(setCoo)).toBe('failed')
  expect([w.disk.text(HERE), w.leftovers()]).toEqual([EMPTY, []])
})

test('verrou de plus de 30 secondes : retiré à sa version, puis une seule nouvelle tentative', async () => {
  const w = world(EMPTY)
  w.disk.put(LOCK, 'mort', NOW - 30_001)
  expect(await w.click(setCoo)).toBe('written')
  expect([w.disk.text(HERE), w.leftovers()]).toEqual([COO_SET, []])
  // À 30 secondes pile, il est encore tenu ; l'attente avant le deuxième essai le fait vieillir assez.
  const edge = world(EMPTY)
  edge.disk.put(LOCK, 'mort', NOW - 30_000)
  expect(await edge.click(setCoo)).toBe('written')
  expect([edge.clock.at - NOW, edge.leftovers()]).toEqual([200, []])
  // À 29 secondes, les quatre attentes n'y suffisent pas.
  const young = world(EMPTY)
  young.disk.put(LOCK, 'vivant', NOW - 29_000)
  expect(await young.click(setCoo)).toBe('busy')
  expect(young.disk.text(LOCK)).toBe('vivant')
  // Un autre verrou pris juste après le retrait : pas de second retrait, le clic est refusé.
  const raced = world(EMPTY)
  raced.disk.put(LOCK, 'mort', NOW - 40_000)
  raced.disk.hook = (call, path) => {
    raced.count(call, path)
    if (call === 'write' && path === LOCK && raced.disk.log.includes(`remove ${LOCK}`)) raced.disk.put(LOCK, 'autre', NOW - 40_000)
  }
  expect(await raced.click(setCoo)).toBe('busy')
  expect([raced.disk.text(LOCK), raced.disk.text(HERE), raced.disk.log]).toEqual(['autre', EMPTY, [`remove ${LOCK}`]])
})

test('verrou ancien repris par un autre entre le regard et le retrait : il reste', async () => {
  const w = world(EMPTY)
  w.disk.put(LOCK, 'mort', NOW - 40_000)
  w.disk.hook = (call, path) => {
    if (call === 'remove' && path === LOCK) w.disk.put(LOCK, 'autre', NOW)
  }
  expect(await w.click(setCoo)).toBe('busy')
  expect([w.disk.text(LOCK), w.disk.text(HERE)]).toEqual(['autre', EMPTY])
})

test('verrou ancien sans version, ou daté dans le futur : rien n’est retiré, le clic est refusé', async () => {
  const w = world(EMPTY)
  w.disk.put(LOCK, 'mort', NOW - 40_000)
  const stat = w.disk.fs.stat
  w.$.fs = { ...w.disk.fs, stat: async (path: string) => ({ ...(await stat(path)), version: undefined }) }
  expect(await w.click(setCoo)).toBe('busy')
  const future = world(EMPTY)
  future.disk.put(LOCK, 'mort', NOW + 10 * DAY)
  expect(await future.click(setCoo)).toBe('busy')
  expect([w.disk.text(LOCK), w.disk.text(HERE), future.disk.text(LOCK), future.disk.text(HERE)]).toEqual(['mort', EMPTY, 'mort', EMPTY])
})

test('lecture ratée sous le verrou, d’un des deux fichiers : refus, rien n’est écrit, « Réparer » compris pour celui du poste', async () => {
  const good = text({ coo: full('haiku', 'low') })
  for (const path of [HERE, RECEIVED]) {
    for (const change of [setCoo, { kind: 'all' }, { kind: 'default', role: 'coo' }] as RoleChange[]) {
      const w = world(good, good)
      w.refuse('read', p => p === path, 'EACCES')
      expect(await w.click(change)).toBe('unread')
      expect([w.disk.text(HERE), w.leftovers()]).toEqual([good, []])
    }
  }
  const w = world(good)
  w.refuse('read', p => p === HERE, 'EACCES')
  expect(await w.click({ kind: 'repair' })).toBe('unread')
  expect([w.disk.text(HERE), w.copies()]).toEqual([good, []])
})

test('fichier du poste relu sous le verrou, jamais pris dans la mémoire du lecteur', async () => {
  const w = world(text({ coo: full('haiku', 'low') }))
  await loadRoles(w.$)
  const stat = w.disk.fs.stat
  const seen = await stat(HERE)
  w.disk.put(HERE, text({ recherche: full('haiku', 'xhigh') }))
  // Le disque ment sur sa marque : seule une vraie relecture voit le changement.
  w.$.fs = { ...w.disk.fs, stat: async (path: string) => (path === HERE && w.disk.log.length < 3 ? seen : stat(path)) }
  expect(await w.click(setCoo)).toBe('written')
  expect(Object.keys(JSON.parse(w.disk.text(HERE)!).roles)).toEqual(['recherche', 'coo'])
})

test('fichier hors forme, du poste ou reçu : les gestes des lignes et « Tout remettre au défaut » n’écrivent rien', async () => {
  for (const bad of ['', '{"v":1,"roles":', '[]', text([]), ' '.repeat(ROLES_FILE_MAX + 1)]) {
    for (const change of [setCoo, { kind: 'default', role: 'coo' }, { kind: 'all' }] as RoleChange[]) {
      const w = world(bad)
      expect(await w.click(change)).toBe('unread')
      expect(w.disk.text(HERE)).toBe(bad)
      const r = world(EMPTY, bad)
      expect(await r.click(change)).toBe('unread')
      expect(r.disk.text(HERE)).toBe(EMPTY)
    }
  }
})

test('« Réparer » : le fichier hors forme est copié à côté sous un nom libre, puis remplacé par un fichier valide sans rôle', async () => {
  for (const bad of ['', '{"v":1,"roles":{"coo":', ' '.repeat(ROLES_FILE_MAX + 1)]) {
    const w = world(bad)
    w.disk.put(`${HERE}.illisible-${NOW}`, 'copie d’avant')
    expect(await w.click({ kind: 'repair' })).toBe('written')
    expect([w.disk.text(HERE), w.disk.text(`${HERE}.illisible-${NOW}`), w.disk.text(`${HERE}.illisible-${NOW}-2`), w.leftovers()]).toEqual([EMPTY, 'copie d’avant', bad, []])
    expect((await loadRoles(w.$)).state).toBe('ok')
  }
})

test('« Réparer » un fichier du poste quand le fichier reçu ne se lit pas non plus : seul celui du poste est réparé', async () => {
  const w = world('cassé', 'cassé aussi')
  expect(await w.click({ kind: 'repair' })).toBe('written')
  expect(w.disk.text(HERE)).toBe(EMPTY)
})

test('« Réparer » un fichier valide ou absent n’écrit ni ne copie rien', async () => {
  for (const here of [undefined, text({ coo: full('sonnet', 'low') })]) {
    const w = world(here)
    expect(await w.click({ kind: 'repair' })).toBe('same')
    expect([w.disk.text(HERE), w.copies(), w.leftovers()]).toEqual([here, [], []])
  }
})

test('« Réparer » : une copie ratée ou incomplète, ou le siège perdu, laisse le fichier d’avant', async () => {
  const torn = world('cassé')
  const copy = torn.disk.fs.copy
  torn.$.fs = { ...torn.disk.fs, copy: async (from: string, to: string) => (await copy(from, to), torn.disk.put(to, 'ca')) }
  expect(await torn.click({ kind: 'repair' })).toBe('failed')
  const refused = world('cassé')
  refused.refuse('copy', () => true, 'ENOSPC')
  expect(await refused.click({ kind: 'repair' })).toBe('failed')
  const lost = world('cassé')
  lost.disk.hook = (call, path) => {
    if (call === 'read' && path === HERE) lost.seat.isMine = false
  }
  expect(await lost.click({ kind: 'repair' })).toBe('seat')
  expect(lost.copies()).toEqual([])
  expect([torn, refused, lost].map(w => [w.disk.text(HERE), w.leftovers()])).toEqual(Array(3).fill(['cassé', []]))
})

test('version plus récente, dans l’un ou l’autre fichier : aucun geste n’écrit, « Réparer » compris', async () => {
  const newer = text({ coo: 'x' }, { v: 2 })
  for (const change of [setCoo, { kind: 'default', role: 'coo' }, { kind: 'all' }, { kind: 'repair' }] as RoleChange[]) {
    for (const [here, received] of [[newer, undefined], ['cassé', newer], [EMPTY, newer]] as const) {
      const w = world(here, received)
      expect(await w.click(change)).toBe('newer')
      expect([w.disk.text(HERE), w.copies(), w.leftovers()]).toEqual([here, [], []])
    }
  }
})

test('verrou repris par un autre avant le renommage : abandon, le temporaire est retiré, le verrou de l’autre reste', async () => {
  const w = world(EMPTY)
  w.disk.hook = (call, path) => {
    if (call === 'read' && isTemp(path)) w.disk.put(LOCK, 'autre', NOW)
  }
  expect(await w.click(setCoo)).toBe('busy')
  expect([w.disk.text(HERE), w.leftovers(), w.disk.text(LOCK)]).toEqual([EMPTY, [LOCK], 'autre'])
})

test('verrou tenu depuis plus de 20 secondes : abandon avant que son fichier puisse être repris', async () => {
  const w = world(EMPTY)
  w.disk.hook = (call, path) => {
    if (call === 'write' && isTemp(path)) w.clock.at += 20_001
  }
  expect(await w.click(setCoo)).toBe('busy')
  expect([w.disk.text(HERE), w.leftovers()]).toEqual([EMPTY, []])
})

test('verrou repris entre la relecture de sa version et son retrait : il n’est pas retiré', async () => {
  const w = world(EMPTY)
  w.disk.hook = (call, path) => {
    if (call === 'remove' && path === LOCK) w.disk.put(LOCK, 'autre', NOW)
  }
  expect(await w.click(setCoo)).toBe('written')
  expect(w.disk.text(LOCK)).toBe('autre')
})

test('verrou ou temporaire que le moteur refuse un instant de retirer : trois essais espacés, il ne reste pas', async () => {
  for (const isPath of [(path: string) => path === LOCK, isTemp]) {
    const w = world(EMPTY)
    // Le renommage refusé laisse aussi le temporaire à retirer.
    if (isPath === isTemp) w.$.fs = { ...w.disk.fs, rename: async () => Promise.reject(new Error('EPERM')) }
    w.refuse('remove', isPath, 'fs.remove failed: EBUSY', 2)
    expect(await w.click(setCoo)).toBe(isPath === isTemp ? 'failed' : 'written')
    expect(w.leftovers()).toEqual([])
    // Refusé plus longtemps, il reste, et le résultat du clic ne change pas.
    const long = world(EMPTY)
    if (isPath === isTemp) long.$.fs = w.$.fs === w.disk.fs ? long.disk.fs : { ...long.disk.fs, rename: async () => Promise.reject(new Error('EPERM')) }
    long.refuse('remove', isPath, 'fs.remove failed: EBUSY')
    expect(await long.click(setCoo)).toBe(isPath === isTemp ? 'failed' : 'written')
    expect(long.leftovers().filter(isPath)).toHaveLength(1)
  }
  // La version change entre sa lecture et le retrait : le retrait manqué se retente.
  const moved = world(EMPTY)
  let isMoved = false
  moved.disk.hook = (call, path) => {
    if (call !== 'remove' || path !== LOCK || isMoved) return
    isMoved = true
    moved.disk.put(LOCK, moved.disk.text(LOCK)!)
  }
  expect([await moved.click(setCoo), moved.leftovers()]).toEqual(['written', []])
})

test('renommage refusé : trois essais espacés, puis l’échec, le fichier d’avant intact ; refusé une fois, il passe', async () => {
  const w = world(EMPTY)
  w.refuse('rename', () => true, 'EPERM')
  expect(await w.click(setCoo)).toBe('failed')
  expect([w.calls.filter(line => line.startsWith('rename')).length, w.clock.at - NOW]).toEqual([3, 600])
  expect([w.disk.text(HERE), w.leftovers()]).toEqual([EMPTY, []])
  const once = world(EMPTY)
  once.refuse('rename', () => true, 'EPERM', 1)
  expect(await once.click(setCoo)).toBe('written')
  expect(once.disk.text(HERE)).toBe(COO_SET)
})

test('temporaire relu autrement qu’écrit : rien n’est mis en place', async () => {
  const w = world(EMPTY)
  w.disk.hook = (call, path) => {
    if (call === 'read' && isTemp(path)) w.disk.put(path, COO_SET.slice(0, 20))
  }
  expect(await w.click(setCoo)).toBe('failed')
  expect([w.disk.text(HERE), w.leftovers()]).toEqual([EMPTY, []])
})

test('un fichier que l’écriture ferait dépasser la taille lisible n’est pas remplacé', async () => {
  const big = text({}, { note: 'x'.repeat(ROLES_FILE_MAX - 40) })
  expect(big.length <= ROLES_FILE_MAX).toBe(true)
  const w = world(big)
  expect(await w.click(setCoo)).toBe('failed')
  expect(w.disk.text(HERE) === big).toBe(true)
  expect(w.leftovers()).toEqual([])
})

test('le disque ne dit pas la version des fichiers : le verrou et le temporaire de cette écriture partent quand même', async () => {
  const w = world(EMPTY)
  w.refuse('rename', () => true, 'EPERM')
  const stat = w.disk.fs.stat
  w.$.fs = { ...w.disk.fs, stat: async (path: string) => ({ ...(await stat(path)), version: undefined }) }
  expect(await w.click(setCoo)).toBe('failed')
  expect([w.disk.text(HERE), w.leftovers()]).toEqual([EMPTY, []])
})

test('le moteur rend une création de verrou sans `isSet` : c’est un refus, et le verrou ne reste pas', async () => {
  const w = world(EMPTY)
  const write = w.disk.fs.write
  w.$.fs = { ...w.disk.fs, write: async (path: string, content: string) => write(path, content) }
  expect(await w.click(setCoo)).toBe('failed')
  expect([w.disk.text(HERE), w.leftovers()]).toEqual([EMPTY, []])
})

test('un geste qui lève, à n’importe quel moment : le fichier est l’ancien ou le nouveau, entier, et le résultat dit lequel', async () => {
  for (const [here, change, after] of [[EMPTY, setCoo, COO_SET], ['cassé', { kind: 'repair' }, EMPTY]] as [string, RoleChange, string][]) {
    const whole = world(here)
    expect(await whole.click(change)).toBe('written')
    const steps = whole.calls.length
    expect(steps > 12).toBe(true)
    for (const isKilled of [false, true]) {
      for (let k = 0; k < steps; k++) {
        const w = world(here)
        w.disk.hook = (call, path) => {
          w.count(call, path)
          if (isKilled ? w.calls.length > k : w.calls.length === k + 1) throw new Error('EIO')
        }
        const got = await w.click(change)
        expect([k, isKilled, w.disk.text(HERE)]).toEqual([k, isKilled, got === 'written' ? after : here])
      }
    }
  }
})

test('processus tué avant le renommage : le clic d’après les 30 secondes passe, et le temporaire part au clic d’après un jour', async () => {
  const w = world(EMPTY)
  let isDead = false
  w.disk.hook = (call, path) => {
    if (call === 'rename') isDead = true
    if (isDead) throw new Error('tué')
  }
  await w.click(setCoo)
  const [temp] = w.leftovers().filter(isTemp)
  expect([w.disk.text(HERE), w.leftovers()]).toEqual([EMPTY, [temp, LOCK].sort()])
  w.disk.hook = undefined
  w.clock.at = NOW + 31_000
  expect(await w.click(setCoo)).toBe('written')
  expect(w.leftovers()).toEqual([temp])
  w.clock.at = NOW + DAY - 1_000
  expect(await w.click({ kind: 'default', role: 'coo' })).toBe('written')
  expect(w.leftovers()).toEqual([temp])
  w.clock.at = NOW + DAY + 1_000
  expect(await w.click(setCoo)).toBe('written')
  expect(w.leftovers()).toEqual([])
})

test('deux clics ensemble dans la même discussion : l’un après l’autre, les deux dans le fichier', async () => {
  const w = world()
  const both = await Promise.all([w.click(setCoo), w.click({ kind: 'set', role: 'recherche', value: { model: 'haiku', effort: 'low' } })])
  expect(both).toEqual(['written', 'written'])
  expect(Object.keys(JSON.parse(w.disk.text(HERE)!).roles)).toEqual(['coo', 'recherche'])
  expect(w.calls.filter(line => line === `write ${LOCK}`).length).toBe(2)
})

test('un modèle ou un effort seul garde l’autre, tel qu’il est en vigueur à l’écriture : deux clics rapprochés ne se défont pas', async () => {
  const w = world()
  const both = await Promise.all([{ model: 'sonnet' } as const, { effort: 'low' } as const].map(value => writeRoles(w.$, { kind: 'set', role: 'coo', value }, w.mayWrite)))
  // Le geste rend la valeur entière qu'il vient d'écrire : la première part du défaut, Opus en medium.
  expect(both).toEqual([{ out: 'written', value: { model: 'sonnet', effort: 'medium' } }, { out: 'written', value: { model: 'sonnet', effort: 'low' } }])
  expect(JSON.parse(w.disk.text(HERE)!).roles.coo).toEqual({ at: iso(NOW + 1), model: 'sonnet', effort: 'low' })
  expect(await writeRoles(w.$, { kind: 'set', role: 'coo', value: { effort: 'low' } }, w.mayWrite)).toEqual({ out: 'same' })
  // L'autre moitié peut venir d'un autre poste.
  const theirs = world(EMPTY, text({ coo: full('haiku', 'high') }))
  expect((await writeRoles(theirs.$, { kind: 'set', role: 'coo', value: { effort: 'low' } }, theirs.mayWrite)).value).toEqual({ model: 'haiku', effort: 'low' })
  expect(await writeRoles(w.$, { kind: 'default', role: 'coo' }, w.mayWrite)).toEqual({ out: 'written' })
})

test('une garde du siège qui lève : l’écriture a raté, et la file continue', async () => {
  const w = world()
  expect(await writeRoles(w.$, setCoo, async () => Promise.reject(new Error('siège')))).toEqual({ out: 'failed' })
  expect(await w.click(setCoo)).toBe('written')
})

test('pas de dossier de Claude, ou horloge muette : rien ne s’écrit', async () => {
  const w = world(EMPTY)
  const change = async (over: object) => (await writeRoles({ ...w.$, ...over }, setCoo, w.mayWrite)).out
  expect(await change({ plugin: { root: '/ailleurs/flow-board' } })).toBe('nowhere')
  expect(w.calls).toEqual([])
  expect(await change({ clock: { ...w.$.clock, now: async () => undefined } })).toBe('failed')
  expect([w.disk.text(HERE), w.leftovers()]).toEqual([EMPTY, []])
})
