// Deux copies du mod qui écrivent en même temps le réglage des modèles de ce poste : les COO de deux projets, ou la copie
// d'avant et celle d'après un rechargement des plugins. Une copie est un module chargé à part : sa file ne voit pas l'autre.
// Un test Node : une seconde copie y est un second chargement du module (`?copie`).
import assert from 'node:assert/strict'
import nodeModule from 'node:module'
import { test } from 'node:test'

/** Node lit le TypeScript en retirant ses types depuis la 22.18 : plus ancien, le test se saute en le disant. */
const [major, minor] = process.versions.node.split('.').map(Number)
const isOldNode = major < 22 || (major === 22 && minor < 18)
const SKIP = isOldNode ? `Node ${process.versions.node} ne lit pas roles-store.ts : il faut Node 22.18 ou plus récent` : false
// Un module que celui-ci importe prend au moteur ses valeurs d'écran, que ni la lecture ni l'écriture du réglage n'appellent.
if (!isOldNode) nodeModule.registerHooks({ resolve: (name, context, next) => (name === 'claude-code' ? { url: 'data:text/javascript,export const read = undefined, update = undefined, atom = () => undefined', shortCircuit: true } : next(name, context)) })
const load = suffix => (isOldNode ? null : import(`../hooks/roles-store.ts${suffix}`))
const [one, two, disks] = await Promise.all([load(''), load('?copie'), isOldNode ? null : import('./disque-memoire.ts')])

const HOME = '/h/.claude'
const NOW = Date.parse('2026-12-22T12:00:00.000Z')
const WANTED = { coo: { model: 'sonnet', effort: 'low' }, recherche: { model: 'haiku', effort: 'low' } }

/** Un tirage reproductible : l'ordre des gestes des deux copies change à chaque graine. */
const random = seed => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}

test('deux copies, deux rôles : les deux sont dans le fichier, ou l’une des deux est refusée ; jamais un effacement sans refus', { skip: SKIP }, async () => {
  assert.notEqual(one.writeRoles, two.writeRoles)
  const { here } = one.rolesPaths(HOME)
  const seen = new Set()
  for (let seed = 1; seed <= 400; seed++) {
    const next = random(seed)
    const clock = { at: NOW }
    const disk = disks.fileDisk(() => clock.at)
    disk.put(here, '{"v":1,"roles":{"demain":{"x":1}}}')
    // Chaque geste attend un nombre de tours tiré au sort : les deux copies s'entremêlent.
    disk.hook = async () => {
      for (let n = Math.floor(next() * 4); n > 0; n--) await null
    }
    const $ = { plugin: { root: `${HOME}/plugins/cache/x/flow-board` }, fs: disk.fs, clock: { now: async () => clock.at, sleep: async ms => { clock.at += ms; for (let n = Math.floor(next() * 40); n > 0; n--) await null } } }
    const click = async (copy, role) => (await copy.writeRoles($, { kind: 'set', role, value: WANTED[role] }, async () => true)).out
    const results = await Promise.all([click(one, 'coo'), click(two, 'recherche')])
    const roles = JSON.parse(disk.text(here)).roles
    Object.keys(WANTED).forEach((role, i) => {
      assert.ok(['written', 'busy'].includes(results[i]), `graine ${seed} : ${results[i]}`)
      assert.deepEqual(roles[role] && { model: roles[role].model, effort: roles[role].effort }, results[i] === 'written' ? WANTED[role] : undefined, `graine ${seed} : ${role} ${results[i]}`)
    })
    assert.deepEqual(roles.demain, { x: 1 })
    assert.deepEqual(disk.paths(), [here], `graine ${seed}`)
    seen.add(results.join(' '))
  }
  // Les deux issues se sont produites : l'essai a bien croisé les écritures.
  assert.ok(seen.has('written written'))
  assert.ok(seen.size > 1, [...seen].join(' ; '))
})
