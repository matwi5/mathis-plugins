// Les défauts des rôles sont écrits dans la table de `roles.ts`, le tableau de `config/reference/modeles-par-role.md` (lu par
// Claude et par la personne), les en-têtes des spécialistes du plugin `agents` (pour qui n'a pas flow-board), les README
// d'agents et public, les descriptions du plugin et le catalogue de `/setup:install`. Un défaut changé à un seul endroit échoue ici.

import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ROLES } from '../hooks/roles.ts'

const repoFile = path => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')

const MODEL_NAME = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' }
const CHOICE_NAME = { xhigh: '↗ xhigh', fable: '↗ Fable' }
/** Un défaut, tel que le tableau l'écrit. */
const defaultText = value => ('choice' in value ? CHOICE_NAME[value.choice] : 'model' in value ? `${MODEL_NAME[value.model]} · ${value.effort}` : `${value.effort} au moins`)

/** Les lignes des tableaux « Rôle | Défaut » d'un texte, chacune sous son titre. */
const tableRows = text => {
  let section = ''
  let isRoleTable = false
  const rows = []
  for (const line of text.split('\n')) {
    if (line.startsWith('#')) section = line.replace(/^#+ /, '')
    if (!line.startsWith('|')) isRoleTable = false
    else if (line === '| Rôle | Défaut |') isRoleTable = true
    else if (isRoleTable && !line.startsWith('|---')) rows.push([section, ...line.slice(2, -2).split(' | ')])
  }
  return rows
}

test('le tableau des défauts dit la table du code : mêmes rôles, mêmes titres, même ordre, mêmes valeurs', () => {
  assert.deepEqual(
    tableRows(repoFile('config/reference/modeles-par-role.md')),
    ROLES.map(role => [role.section, role.label, defaultText(role.default)]),
  )
})

for (const [file, id] of [
  ['explorer', 'explorateur'],
  ['researcher', 'recherche'],
  ['consultant', 'consultant'],
]) {
  test(`l'en-tête de ${file}.md porte le défaut de son rôle`, () => {
    const [, head] = repoFile(`plugins/agents/agents/${file}.md`).split('---\n')
    const field = name => head.match(new RegExp(`^${name}: (.*)$`, 'm'))?.[1]
    assert.deepEqual({ model: field('model'), effort: field('effort') }, ROLES.find(role => role.id === id).default)
  })
}

const defaultOf = id => ROLES.find(role => role.id === id).default
const AGENTS = { explorer: 'explorateur', researcher: 'recherche', consultant: 'consultant' }
/** Le README public : à la racine dans la version publique, sous `public/` ailleurs. */
const publicReadme = repoFile(existsSync(new URL('../../../public/README.md', import.meta.url)) ? 'public/README.md' : 'README.md')
/** Les cellules de la ligne d'un agent, dans le tableau d'un README. */
const agentRow = (text, agent) => text.split('\n').find(line => line.startsWith(`| \`${agent}\` |`)).slice(2, -2).split(' | ')

for (const [agent, id] of Object.entries(AGENTS)) {
  test(`les tableaux des README d'agents et public disent le défaut de agents:${agent}`, () => {
    for (const text of [repoFile('plugins/agents/README.md'), publicReadme]) {
      const [, , model, effort] = agentRow(text, `agents:${agent}`)
      assert.deepEqual([model.split(' ')[0], effort], [MODEL_NAME[defaultOf(id).model], defaultOf(id).effort])
    }
  })
}

test("le README public dit les défauts de l'implémentation déléguée, et sa phrase anglaise ceux de l'explorateur et de la recherche", () => {
  const [, , model, effort] = agentRow(publicReadme, 'general-purpose')
  const [plain, hard] = [defaultOf('implementation'), defaultOf('implementation-difficile')]
  assert.equal(hard.model, plain.model)
  assert.deepEqual([model, effort], [`${MODEL_NAME[plain.model]}, passé à l'appel`, `${plain.effort} ; ${hard.effort} pour un bug difficile ou des tests qui échouent`])
  const [, mapper, writer] = publicReadme.match(/\((\w+) to map code and research docs, (\w+) to write and review\)/)
  assert.deepEqual([mapper, mapper, writer], [defaultOf('explorateur').model, defaultOf('recherche').model, plain.model].map(name => MODEL_NAME[name]))
})

test('les descriptions du plugin agents et le catalogue de /setup:install nomment le modèle de chaque agent', () => {
  for (const [agent, id] of Object.entries(AGENTS)) {
    const name = MODEL_NAME[defaultOf(id).model]
    for (const path of ['plugins/agents/.claude-plugin/plugin.json', '.claude-plugin/marketplace.json']) assert.match(repoFile(path), new RegExp(`${agent} \\([^)]*, ${name}\\b[^)]*\\)`), path)
    assert.match(repoFile('plugins/setup/skills/install/catalogue.md'), new RegExp(`\`agents:${agent}\` \\(${name}\\b`))
  }
})
