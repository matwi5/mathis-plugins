// Aucun numéro de version de modèle dans ce que flow-board fait tourner ou lire à Claude : un modèle s'y nomme par sa
// famille (« Opus », `opus`), que Claude Code résout vers sa dernière version. À la sortie d'un modèle, rien n'y est à
// changer. Dans les skills et les annexes, le modèle et l'effort d'un rôle ne s'écrivent pas non plus. Un test Node (node --test, lancé par scripts/check.sh).

import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const at = file => new URL(`../${file}`, import.meta.url)
const FOLDERS = ['hooks', 'scripts', 'reference', 'skills']

/** « Opus 5 », « Fable 5.2 », `opus-5`, `claude-haiku-5-5` : une famille suivie d'un numéro. */
const NUMBERED = /\b(?:fable|opus|sonnet|haiku)(?:\s|-)?\d[\w.-]*/gi

/** Les seuls admis : le fichier, le texte exact, et sa raison. */
const ALLOWED = [
  { file: 'hooks/cost.ts', text: 'haiku-5-5', why: "le commentaire de `pricesFor` montre la forme d'un identifiant relevé : ce n'est pas un réglage" },
  { file: 'hooks/cost.ts', text: 'haiku-5-5-20261001', why: 'le même commentaire, la forme datée' },
]

/** Leurs fichiers, en chemins depuis la racine du plugin et en barres obliques : sous Windows, le parcours les rend en barres inverses. */
const filesOf = folders =>
  folders.flatMap(folder => readdirSync(at(folder), { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => relative(fileURLToPath(at('')), join(f.parentPath, f.name)).replaceAll('\\', '/')))

const numberedIn = text => [...text.matchAll(NUMBERED)].map(m => m[0])

test('aucun nom de famille suivi d’un numéro de version, ni identifiant numéroté, hors des exceptions', () => {
  const files = filesOf(FOLDERS)
  for (const folder of FOLDERS) assert.ok(files.some(f => f.startsWith(`${folder}/`)), `rien lu sous ${folder}/`)
  const found = files.flatMap(file => numberedIn(readFileSync(at(file), 'utf8')).map(text => ({ file, text })))
  const refused = found.filter(x => !ALLOWED.some(a => a.file === x.file && a.text === x.text))
  assert.deepEqual(refused, [])
  for (const a of ALLOWED) assert.ok(found.some(x => x.file === a.file && x.text === a.text), `exception sans objet : ${a.file}, ${a.text}`)
})

/** « Opus high », « `opus`, effort `medium` », « Sonnet en effort high » : le modèle et l'effort d'un rôle, écrits d'avance. */
const SETTING = /\b(?:fable|opus|sonnet|haiku)\b[`, ]{1,4}(?:en )?(?:effort )?`?(?:low|medium|high|xhigh)\b/gi

/** Le seul admis dans les consignes : une passe sans rôle. */
const SETTINGS_ALLOWED = [
  { file: 'reference/procedure-groupe.md', text: 'opus, effort high', why: 'la passe des questions sensibles, avant la première modification, n’a pas de rôle' },
]

test('aucun modèle ni effort de rôle écrit d’avance dans les skills et les annexes : ils renvoient au réglage', () => {
  const found = filesOf(['reference', 'skills']).flatMap(file => [...readFileSync(at(file), 'utf8').matchAll(SETTING)].map(m => ({ file, text: m[0] })))
  assert.deepEqual(found.filter(x => !SETTINGS_ALLOWED.some(a => a.file === x.file && a.text === x.text)), [])
  assert.deepEqual([...'modèle `opus`, effort `medium` ; relancé sur Sonnet en effort high ; Opus xhigh ; Opus relit en high'.matchAll(SETTING)].map(m => m[0]), ['opus`, effort `medium', 'Sonnet en effort high', 'Opus xhigh'])
})

test('le relevé voit chaque écriture d’une version', () => {
  assert.deepEqual(numberedIn('Fable 5.2, Opus 5, `claude-sonnet-5-6`, opus-5-5[1m], haiku4 ; Opus en high, claude-opus-<numéro>, sonnet 1M'), ['Fable 5.2', 'Opus 5', 'sonnet-5-6', 'opus-5-5', 'haiku4', 'sonnet 1M'])
})
