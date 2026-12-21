// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { pluginPistesOf, type PluginPistesFile } from '../hooks/pistes-plugins.ts'
import { TOOL, openCoo, seatOf, settle, start, stored, world, writeBoard, type World } from './monde-coordination.ts'
import { storageMode } from './stockage.ts'

// L'appel que le skill de rétro fait faire à la rétro de l'auteur dans un autre projet, rejoué contre le mod avec ses
// valeurs d'exemple remplies : il passe tel quel ; sans COO ni dossier de Claude, le refus renvoie à la section du
// compte rendu que le skill nomme.

const T0 = 1_100_000_000
const isFileMode = storageMode() === 'fichier'

/**
 * L'appel du skill de rétro, recopié mot pour mot de `plugins/mattpocock-skills/skills/engineering/retro/SKILL.md`
 * (consignes-coherentes.test.mjs vérifie qu'il y est tel quel).
 */
const SKILL_CALL = `{"pistes": [{"op": "add", "piste": "<retro mission id>/<piste id>", "forPlugins": true, "plugin": "<plugin>", "severity": "haute|moyenne|basse", "text": "<the finding, then its fix>", "files": ["<file>"], "context": "<installed versions, machine>"}]}`
/** La phrase du skill et des refus du mod quand le dépôt n'est pas possible. */
const REPORT_SECTION = 'write them in full in a « Pistes pour mathis-plugins » section of your report'

/** L'appel du skill, ses exemples remplis comme une rétro le ferait ; `op` : « add » ou « edit » (« with every field »). */
const filled = (retro: string, piste: string, severity: string, text: string, op = 'add'): Record<string, unknown> => {
  const json = SKILL_CALL.replace('<retro mission id>', retro)
    .replace('<piste id>', piste)
    .replace('<plugin>', 'flow-board')
    .replace('haute|moyenne|basse', severity)
    .replace('<the finding, then its fix>', text)
    .replace('<file>', 'plugins/flow-board/hooks/coo.ts')
    .replace('<installed versions, machine>', 'flow-board 0.92.0, Mac')
  expect(json).not.toMatch(/<[^>]*>/)
  const call = JSON.parse(json) as { pistes: Record<string, unknown>[] }
  return { pistes: call.pistes.map(p => ({ ...p, op })) }
}
const call = async ($: any, input: Record<string, unknown>): Promise<string> => String(((await $.tool.call({ tool: TOOL, ...input } as any)) as any).result)
const pluginFileOf = (w: World): PluginPistesFile | undefined => {
  const path = Object.keys(w.files).find(p => p.startsWith('/') && p.includes('/flow-board/pistes-plugins/') && !p.includes('/boites/') && !p.includes('.illisible-') && !p.endsWith('.dernier.json'))
  return path ? (JSON.parse(w.files[path]!) as PluginPistesFile) : undefined
}
/** Une rétro ouverte ici, dans la discussion `session-R` ; `withCoo` : le projet a un COO. Rend son id. */
const openRetro = async ($: any, w: World, clock: any, withCoo: boolean): Promise<string> => {
  w.ids.now = 'session-R'
  if (withCoo) writeBoard(w, b => ({ ...b, coo: { ...seatOf('session-Z', T0 - 120_000), releasedAt: T0 - 60_000 } }))
  await start($)
  await call($, { open: { title: 'Rétro A', entry: 'retro' } })
  await settle(clock, 2)
  return stored(w).runs.find(r => r.id === stored(w).activeId)!.id
}

test('l’appel du skill, ses exemples remplis, passe pour chaque gravité ; « edit » avec tous les champs change la piste ; le COO les écrit', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const retro = await openRetro($, w, clock, true)
  if (!isFileMode) {
    // Sans dossier de Claude : le refus renvoie à la section du compte rendu que nomme le skill.
    expect(await call($, filled(retro, 'p1', 'haute', 'Constat, puis correction'))).toContain(REPORT_SECTION)
    return
  }
  for (const [i, severity] of ['haute', 'moyenne', 'basse'].entries()) {
    expect(await call($, filled(retro, `p${i + 1}`, severity, `Constat ${i + 1}, puis correction`))).toMatch(/^Deposited for mathis-plugins: 1 change\(s\)/)
    await settle(clock, 2)
  }
  expect(await call($, filled(retro, 'p1', 'haute', 'Constat 1 précisé, puis correction', 'edit'))).toMatch(/^Deposited for mathis-plugins: 1 change\(s\) \(edit /)
  await settle(clock, 2)
  await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
  await openCoo($, clock)
  await settle(clock, 8)
  const pistes = pluginPistesOf(pluginFileOf(w)!)
  expect(pistes.map(p => [p.id, p.severity])).toEqual([[`${retro}/p1`, 'haute'], [`${retro}/p2`, 'moyenne'], [`${retro}/p3`, 'basse']])
  expect(pistes[0]!.text).toBe('Constat 1 précisé, puis correction')
  expect(pistes[0]!.history.map(h => h.text)).toEqual(['Constat 1, puis correction'])
})

test('sans COO au départ de la rétro : l’appel du skill est refusé, et le refus renvoie à la section du compte rendu que nomme le skill', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const retro = await openRetro($, w, clock, false)
  const said = await call($, filled(retro, 'p1', 'haute', 'Constat, puis correction'))
  expect(said).toMatch(/^Refused: this retro has no COO/)
  expect(said).toContain(REPORT_SECTION)
  expect(Object.keys(w.files).filter(k => k.includes('pistes-plugins'))).toEqual([])
})
