// Le compte des lignes d'un rapport avant son dépôt (scripts/rapport-lignes.mjs), lancé pour de vrai : une session
// retouchait son rapport à l'aveugle après deux refus de l'outil flow. Le script recopie `reportLineCount` de
// depot-manager.ts (aucun script du plugin n'importe un module de hooks/) : ces tests tiennent la copie alignée.
//
// Un test Node (node --test) : il lit depot-manager.ts en retirant ses types (Node 22.18 ou plus récent).

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const [major, minor] = process.versions.node.split('.').map(Number)
const isOldNode = major < 22 || (major === 22 && minor < 18)
const manager = isOldNode ? null : await import('../hooks/depot-manager.ts')
const SKIP = manager ? false : `Node ${process.versions.node} ne lit pas depot-manager.ts : il faut Node 22.18 ou plus récent`

const SCRIPT = fileURLToPath(new URL('../scripts/rapport-lignes.mjs', import.meta.url))
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })

const dir = mkdtempSync(join(tmpdir(), 'rapport-lignes-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const file = join(dir, 'rapport.md')
const runOn = text => {
  writeFileSync(file, text)
  return run(file)
}

/** Un rapport de `n` lignes comptées, comme celui de rapport-borne.test.ts. */
const reportOf = (n, extra = '') => ['# Compte rendu : Ma mission', '', ...Array.from({ length: n - 1 }, (_, i) => `- point ${i + 1}`), extra].join('\n')
const SORTED = ['', '## Entrées triées', '- R1 : faite', '- R2 : faite', '- R3 : écartée', '- R4 : renvoyée', '', '## Pistes', 'Rien.'].join('\n')
const COST = ['', '## Contexte et coût', 'Coût équivalent API.', '| a | b |', '|---|---|', '| x | y |', '', '## Documentation', 'Rien.'].join('\n')

test('au-delà de la borne : le compte, la borne, l’écart, le compte par section, code 1, fichier intact', () => {
  const text = ['# Compte rendu : Ma mission', '', '**En bref** : fini.', '', '## Fait', ...Array.from({ length: 57 }, (_, i) => `- point ${i}`), SORTED].join('\n')
  const { stdout, stderr, status } = runOn(text)
  assert.equal(stderr, '')
  assert.deepEqual(stdout.trimEnd().split('\n'), [
    '62 lignes comptées, borne 60 : 2 de trop',
    '- Compte rendu : Ma mission : 2',
    '- Fait : 58',
    '- Entrées triées : hors compte (5 lignes)',
    '- Pistes : 2',
  ])
  assert.equal(status, 1)
  assert.equal(readFileSync(file, 'utf8'), text)
})

test('à la borne ou sous elle : code 0, la marge dite', () => {
  assert.match(runOn(reportOf(60)).stdout, /^60 lignes comptées, borne 60 : 0 de marge\n/)
  assert.equal(runOn(reportOf(60)).status, 0)
  assert.match(runOn(reportOf(58)).stdout, /^58 lignes comptées, borne 60 : 2 de marge\n/)
})

test('une section hors compte sous une section comptée se dit à part, et les lignes d’avant le premier titre aussi', () => {
  const { stdout } = runOn(['Bonjour', '## Fait', '- a', '### Contexte et coût', '| x |', '### Suite', '- b'].join('\n'))
  assert.deepEqual(stdout.trimEnd().split('\n'), ['5 lignes comptées, borne 60 : 55 de marge', '- (avant le premier titre) : 1', '- Fait : 4 (et 2 hors compte)'])
})

test('un fichier absent, un dossier, un argument absent ou en trop : code 2, rien sur la sortie', () => {
  for (const args of [[join(dir, 'absent.md')], [dir], [], [file, file]]) {
    const { stdout, stderr, status } = run(...args)
    assert.equal(status, 2, args.join(' '))
    assert.equal(stdout, '')
    assert.match(stderr, /^ÉCHEC : /)
  }
})

test('le même compte que l’outil flow, sur les mêmes rapports', { skip: SKIP }, () => {
  const reports = [
    '',
    reportOf(60),
    reportOf(61),
    reportOf(59, SORTED),
    reportOf(59, COST),
    reportOf(60, SORTED + COST),
    ['## Entrées triées', '### Sous-titre', '- R1', '## Fait', '- a'].join('\n'),
    ['## Fait', '```', '## Entrées triées', '```', '- a'].join('\n'),
    ['## Fait', '~~~', '# Contexte et coût', '~~~', '- a', '  ', '\t'].join('\r\n'),
    ['## **Entrées triées** (3)', '- R1', '# Autre', '- a'].join('\n'),
    ['## Entrées triéesx', '- R1', '## contexte et coût : suite', '- a', '### Pistes', '- b', '## Pistes'].join('\n'),
    ['### Contexte et coût', '- a', '#Pas un titre', '#### Plus bas', '- b', '## Fin'].join('\n'),
  ]
  for (const text of reports) {
    const { stdout } = runOn(text)
    assert.equal(Number(/^(\d+) lignes? comptée/.exec(stdout)?.[1]), manager.reportLineCount(text), text)
    // Le détail par section retombe sur le même total.
    const parts = [...stdout.matchAll(/^- .* : (\d+)(?: \(et \d+ hors compte\))?$/gm)].map(m => Number(m[1]))
    assert.equal(parts.reduce((a, b) => a + b, 0), manager.reportLineCount(text), stdout)
  }
})

test('la borne et les sections hors compte du script sont celles de depot-manager.ts', { skip: SKIP }, () => {
  const code = readFileSync(SCRIPT, 'utf8')
  assert.equal(Number(/^const REPORT_LINES_MAX = (\d+)$/m.exec(code)[1]), manager.REPORT_LINES_MAX)
  const listed = [.../^const UNCOUNTED_SECTIONS = \[([^\]]*)\]$/m.exec(code)[1].matchAll(/'([^']+)'/g)].map(m => m[1])
  assert.deepEqual(listed, [...manager.UNCOUNTED_SECTIONS])
})
