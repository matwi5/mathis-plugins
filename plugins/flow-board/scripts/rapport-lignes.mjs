#!/usr/bin/env node
// Le compte des lignes du rapport d'une mission, tel que l'outil flow le fera à son dépôt, pour qu'une session le
// raccourcisse d'un coup au lieu de le retoucher à l'aveugle après un refus :
//
//   node <dossier de flow-board>/scripts/rapport-lignes.mjs <fichier>
//
// Il imprime le compte, la borne et l'écart, puis une ligne par section (titres de niveau 1 et 2), les sections hors
// compte dites telles. Code 0 dans la borne, 1 au-delà, 2 pour un fichier absent ou illisible (ou de mauvais arguments).
// Lecture seule, sans dépendance hors de Node, et sans rien importer de hooks/ (des modules du moteur) : la borne, la
// liste et la règle du compte recopient depot-manager.ts, et tests/rapport-lignes.test.mjs les compare.

import { readFileSync } from 'node:fs'

const REPORT_LINES_MAX = 60
const UNCOUNTED_SECTIONS = ['Entrées triées', 'Contexte et coût']
const UNCOUNTED_SECTION = new RegExp(`^(?:${UNCOUNTED_SECTIONS.join('|')})(?=$|[\\s:.(—-])`, 'i')

const fail = message => {
  console.error(`ÉCHEC : ${message}`)
  process.exit(2)
}

/** Le compte de `reportLineCount` (depot-manager.ts), rangé par section : `{ title, counted, uncounted }`, dans l'ordre. */
const sectionsOf = text => {
  const sections = [{ title: '(avant le premier titre)', counted: 0, uncounted: 0 }]
  let skipped = null
  let isInCode = false
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) isInCode = !isInCode
    const title = isInCode ? null : /^(#{1,6})\s+(.*)$/.exec(line)
    if (title) {
      const level = title[1].length
      const name = title[2].replace(/[*_`]/g, '').trim()
      if (skipped !== null && level <= skipped) skipped = null
      if (skipped === null && UNCOUNTED_SECTION.test(name)) skipped = level
      if (level <= 2) sections.push({ title: name, counted: 0, uncounted: 0 })
    }
    if (line.trim() !== '') sections.at(-1)[skipped === null ? 'counted' : 'uncounted'] += 1
  }
  return sections.filter(s => s.counted + s.uncounted > 0)
}

const lines = n => `${n} ligne${n > 1 ? 's' : ''}`

const sectionLine = ({ title, counted, uncounted }) => {
  if (counted === 0) return `- ${title} : hors compte (${lines(uncounted)})`
  return `- ${title} : ${counted}${uncounted > 0 ? ` (et ${uncounted} hors compte)` : ''}`
}

const args = process.argv.slice(2)
if (args.length !== 1) fail('usage : rapport-lignes.mjs <fichier>')
let text
try {
  text = readFileSync(args[0], 'utf8')
} catch (error) {
  fail(`fichier illisible : ${args[0]} (${error.code ?? error.message})`)
}
const sections = sectionsOf(text)
const count = sections.reduce((sum, s) => sum + s.counted, 0)
const over = count - REPORT_LINES_MAX
console.log(`${lines(count)} comptée${count > 1 ? 's' : ''}, borne ${REPORT_LINES_MAX} : ${over > 0 ? `${over} de trop` : `${-over} de marge`}`)
for (const section of sections) console.log(sectionLine(section))
process.exitCode = over > 0 ? 1 : 0
