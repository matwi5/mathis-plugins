// Le rapprochement de l'entrée du poste et de celle reçue de la synchro, sur le fichier de cas partagé avec la suite
// Python : les deux programmes doivent donner la même entrée, sinon deux postes divergent. Un test Node, parce que le
// faux moteur ne lit pas un fichier du disque.

import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ROLES, pickEntry } from '../hooks/roles.ts'

const { maintenant, cas, 'cas-flow-board': own } = JSON.parse(readFileSync(new URL('./rapprochement-roles.json', import.meta.url), 'utf8'))

for (const { nom, role, poste, recu, attendu } of [...cas, ...own]) {
  test(`rapprochement : ${nom}`, () => {
    const row = ROLES.find(r => r.id === role)
    assert.ok(row, `rôle inconnu : ${role}`)
    const winner = pickEntry(row, poste ?? undefined, recu ?? undefined, Date.parse(maintenant))
    const entry = winner === null || 'flaw' in winner ? null : winner.side === 'here' ? poste : recu
    assert.deepEqual(entry, attendu)
    // Ce que le lecteur rend est bien la valeur de cette entrée.
    if (entry) {
      const { at, default: isDefault, ...value } = entry
      assert.equal(winner.at, Date.parse(at))
      assert.deepEqual(winner.value, isDefault ? null : value)
    }
  })
}
