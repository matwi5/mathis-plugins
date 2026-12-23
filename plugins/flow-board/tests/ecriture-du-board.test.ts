// Les aides d'écriture du fichier des missions du monde partagé (`monde-coordination.ts`) : `writeBoard`
// lève quand son changement ne change rien (un `runs.map` sur un id absent, faute d'un `settle` avant lui,
// échouait plus loin sans raison visible), et `seedBoard` est la seule écriture sans changement (une amorce).
// Stockage : les deux modes (le monde partagé sert le board aux deux ; ces tests n'y lancent pas le mod).

import { expect, test } from 'claude-code/testing'
import { newRun } from '../hooks/model.ts'
import { KEY, seedBoard, stored, world, writeBoard } from './monde-coordination.ts'

test('un changement sans effet lève, avec un message qui nomme le settle manquant, l’id absent et seedBoard ; rien ne s’écrit', async (_$, on) => {
  const w = world(on)
  writeBoard(w, b => ({ ...b, runs: [newRun('implement', 1, 'Mission')] }))
  const written = w.disk.board
  let message = ''
  try {
    writeBoard(w, b => ({ ...b, runs: b.runs.map(r => (r.id === 'absent' ? { ...r, title: 'Autre' } : r)) }))
  } catch (e) {
    message = (e as Error).message
  }
  expect(message).toContain('le changement ne change rien')
  expect(message).toContain('il manque un `settle`')
  expect(message).toContain("l'id visé n'existe pas")
  expect(message).toContain('seedBoard(w)')
  expect(w.disk.board).toBe(written)
})

test('l’identité lève aussi, même sur un tableau vide, et un changement qui ne fait que réordonner des clés compte comme sans effet', async (_$, on) => {
  const w = world(on)
  expect(() => writeBoard(w, b => b)).toThrow('le changement ne change rien')
  expect(w.mem[KEY]).toBeUndefined()
  seedBoard(w)
  expect(() => writeBoard(w, b => Object.fromEntries(Object.entries(b).reverse()) as typeof b)).toThrow('le changement ne change rien')
})

test('une amorce par seedBoard écrit le tableau de départ tel quel : vide quand rien n’est enregistré, sinon celui qui l’est', async (_$, on) => {
  const w = world(on)
  seedBoard(w)
  expect(stored(w).runs).toEqual([])
  expect(w.mem[KEY]).toBeDefined()
  writeBoard(w, b => ({ ...b, runs: [newRun('implement', 1, 'Mission')] }))
  seedBoard(w)
  expect(stored(w).runs.map(r => r.title)).toEqual(['Mission'])
})

test('un départ d’un tableau vide que le changement remplit écrit, au fichier commun comme dans le magasin', async (_$, on) => {
  const w = world(on)
  writeBoard(w, b => ({ ...b, runs: [newRun('implement', 1, 'Mission')] }))
  expect((w.mem[KEY] as any).runs.map((r: any) => r.title)).toEqual(['Mission'])
  expect(JSON.parse(w.disk.board!).runs.map((r: any) => r.title)).toEqual(['Mission'])
})
