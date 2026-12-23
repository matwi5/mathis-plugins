#!/usr/bin/env node
// Le compte des états d'un tri.md, pour le rapport ou le journal, au lieu d'un compte de mémoire :
//
//   node <dossier de flow-board>/scripts/tri-etats.mjs <tri.md>
//
// Il lit la seule colonne « État » du tableau de partage (celui dont l'en-tête a les colonnes « Entrée » et « État » ;
// plusieurs s'additionnent), jamais une raison qui porte le même mot, et imprime le compte de chaque état, les lignes
// dont l'état n'est pas un état connu, et le total. Les lignes comptées sont celles du tableau : une entrée découpée
// en sous-lignes en compte plusieurs. Code 0, 1 sans tableau de partage, 2 pour un fichier absent ou illisible (ou de
// mauvais arguments). Lecture seule, sans dépendance hors de Node.

import { readFileSync } from 'node:fs'

/** Les états du skill /triage (mattpocock-skills), dans l'ordre où il les donne. */
const STATES = ['corrige', "pour l'utilisateur", 'question', 'écarte', 'renvoie']

const fail = (message, code) => {
  console.error(`ÉCHEC : ${message}`)
  process.exit(code)
}

/** Les cellules d'une ligne de tableau, un `\|` restant dans sa cellule. */
const cellsOf = line => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim())

/** Le mot d'une cellule, sans sa mise en forme (gras, code, guillemets), l'apostrophe droite. */
const plain = cell => (cell ?? '').normalize('NFC').replace(/[*_`«»]/g, '').replace(/’/g, "'").trim()

const isSeparator = line => line !== undefined && line.includes('-') && /^[\s|:-]+$/.test(line)

/** Les lignes des tableaux de partage, `{ line, entry, state }`, ou null quand le texte n'en a aucun. */
const rowsOf = text => {
  const lines = text.split(/\r?\n/)
  const rows = []
  let table = null
  let isInCode = false
  let hasTable = false
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) isInCode = !isInCode
    if (isInCode || !lines[i].includes('|')) {
      table = null
      continue
    }
    const cells = cellsOf(lines[i])
    if (table) {
      rows.push({ line: i + 1, entry: plain(cells[table.entry]), state: plain(cells[table.state]) })
      continue
    }
    const titles = cells.map(cell => plain(cell).toLowerCase())
    const found = { entry: titles.indexOf('entrée'), state: titles.indexOf('état') }
    if (found.entry < 0 || found.state < 0 || !isSeparator(lines[i + 1])) continue
    table = found
    hasTable = true
    i++
  }
  return hasTable ? rows : null
}

const args = process.argv.slice(2)
if (args.length !== 1) fail('usage : tri-etats.mjs <tri.md>', 2)
let text
try {
  text = readFileSync(args[0], 'utf8')
} catch (error) {
  fail(`fichier illisible : ${args[0]} (${error.code ?? error.message})`, 2)
}
const rows = rowsOf(text)
if (rows === null) fail(`aucun tableau de partage (colonnes « Entrée » et « État ») dans ${args[0]}`, 1)
for (const state of STATES) console.log(`${state} : ${rows.filter(row => row.state === state).length}`)
const unknown = rows.filter(row => !STATES.includes(row.state))
if (unknown.length > 0) console.log(`état inconnu : ${unknown.length}`)
for (const row of unknown) console.log(`- ligne ${row.line}, ${row.entry || 'entrée vide'} : ${row.state ? `« ${row.state} »` : 'état vide'}`)
console.log(`total : ${rows.length} ligne${rows.length > 1 ? 's' : ''} (entrées et sous-lignes)`)
