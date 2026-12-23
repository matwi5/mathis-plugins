// Le compte des états d'un tri.md (scripts/tri-etats.mjs), lancé pour de vrai : des comptes écrits de mémoire dans un
// rapport étaient faux, et un grep du mot compte aussi celui des raisons. Seule la colonne « État » est lue.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const SCRIPT = fileURLToPath(new URL('../scripts/tri-etats.mjs', import.meta.url))
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })

const dir = mkdtempSync(join(tmpdir(), 'tri-etats-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const file = join(dir, 'tri.md')
const runOn = lines => {
  writeFileSync(file, lines.join('\n'))
  return run(file)
}
const HEAD = ['# Tri', '', 'Règle : « corrige » pour un défaut vrai.', '', '| Entrée | État | Classement | Raison | Ticket |', '|---|---|---|---|---|']

test('chaque état compté dans sa seule colonne, le total, et rien d’écrit', () => {
  const lines = [
    ...HEAD,
    '| R1-a | corrige | bug | On corrige la copie, écarte le reste | 01 |',
    '| R1-b | écarte | bug | corrige déjà fait \\| renvoie | |',
    '| R2 | « corrige » | bug | question | 02 |',
    '| R3 | **pour l’utilisateur** | bug | un essai | |',
    '| R4 | question | bug | corrige ? | |',
    '',
    '## Faits',
    '',
    '| Fait | Référence |',
    '|---|---|',
    '| corrige | a.ts:1 |',
  ]
  const { stdout, stderr, status } = runOn(lines)
  assert.equal(stderr, '')
  assert.deepEqual(stdout.trimEnd().split('\n'), ['corrige : 2', "pour l'utilisateur : 1", 'question : 1', 'écarte : 1', 'renvoie : 0', 'total : 5 lignes (entrées et sous-lignes)'])
  assert.equal(status, 0)
  assert.equal(readFileSync(file, 'utf8'), lines.join('\n'))
})

test('un état inconnu ou absent est nommé avec sa ligne, compté au total', () => {
  const { stdout, status } = runOn([...HEAD, '| R1 | corrigé | bug | x | |', '| R2 | | bug | x | |', '| R3 | renvoie | bug | x | |'])
  const out = stdout.trimEnd().split('\n')
  assert.deepEqual(out.slice(4), ['renvoie : 1', 'état inconnu : 2', '- ligne 7, R1 : « corrigé »', '- ligne 8, R2 : état vide', 'total : 3 lignes (entrées et sous-lignes)'])
  assert.equal(status, 0)
})

test('la colonne se trouve par son titre, où qu’elle soit ; deux tableaux de partage s’additionnent ; un bloc de code ne compte pas', () => {
  const { stdout } = runOn(['| Raison \\| cause | État | Entrée |', '|:--|:-:|--:|', '| corrige \\| x | écarte | R1 |', '', '```', ...HEAD, '| R9 | corrige | | | |', '```', '', ...HEAD, '| R2 | écarte | bug | x | |'])
  assert.match(stdout, /^corrige : 0$/m)
  assert.match(stdout, /^écarte : 2$/m)
})

test('sans tableau de partage : dit, code 1 ; fichier absent ou mauvais arguments : code 2', () => {
  const none = runOn(['# Tri', '', '| R | Constat |', '|---|---|', '| R1 | corrige |'])
  assert.equal(none.status, 1)
  assert.equal(none.stdout, '')
  assert.match(none.stderr, /aucun tableau de partage/)
  for (const args of [[join(dir, 'absent.md')], [dir], [], [file, file]]) assert.equal(run(...args).status, 2)
})
