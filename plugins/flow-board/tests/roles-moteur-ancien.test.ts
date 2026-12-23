// Un Claude Code qui ne sait pas écrire sous condition : le réglage des modèles se lit, et rien ne s'y écrit. À part, car la
// réponse du moteur se garde pour tout le processus.

import { expect, test } from 'claude-code/testing'

import { rolesEngine, rolesPaths, writeRoles } from '../hooks/roles-store.ts'
import { rolesClick, rolesView } from '../hooks/roles-view.tsx'
import { fileDisk } from './disque-memoire.ts'

const HOME = '/h/.claude'
const { here: HERE } = rolesPaths(HOME)
const EMPTY = '{"v":1,"roles":{}}'

test('la question sans réponse claire refuse le clic et se repose ; « trop ancien » vaut pour tout le processus', async () => {
  const at = Date.parse('2026-12-22T12:00:00.000Z')
  const disk = fileDisk(() => at)
  disk.put(HERE, EMPTY)
  const $: any = { plugin: { root: `${HOME}/plugins/cache/x/flow-board` }, clock: { now: async () => at, sleep: async () => undefined } }
  const click = async (remove: unknown) => {
    $.fs = { ...disk.fs, remove }
    return (await writeRoles($, { kind: 'set', role: 'coo', value: { model: 'sonnet', effort: 'low' } }, async () => true)).out
  }
  const refused = async () => Promise.reject(new Error('EACCES'))
  expect(await click(refused)).toBe('failed')
  expect(await click(async () => undefined)).toBe('failed')
  expect(await rolesEngine({ ...$, fs: { ...disk.fs, remove: refused } })).toBe('unknown')
  expect(await click(undefined)).toBe('old')
  expect(await rolesEngine($)).toBe('old')
  // Le même processus ne change pas de Claude Code.
  expect(await click(disk.fs.remove)).toBe('old')
  expect([disk.log, disk.text(HERE)]).toEqual([[], EMPTY])
  // La section « Modèles et efforts » le dit, ne garde rien d'ouvert, et un clic parti d'un dessin d'avant aussi.
  const toasts: string[] = []
  $.ui = { toast: (text: string) => toasts.push(text), invalidate: () => undefined }
  await rolesClick($, { kind: 'open', role: 'coo' }, async () => null, async () => true)
  expect(await rolesView($)).toMatchObject({ isOld: true, read: { state: 'ok' } })
  expect((await rolesView($)).open).toBeUndefined()
  await rolesClick($, { kind: 'set', role: 'coo', value: { model: 'haiku' } }, async () => null, async () => true)
  expect([toasts, disk.log, disk.text(HERE)]).toEqual([['Ce Claude Code ne sait pas écrire ce réglage sans risque : mets-le à jour.'], [], EMPTY])
})
