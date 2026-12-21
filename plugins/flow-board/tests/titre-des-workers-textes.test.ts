import { expect, test } from 'claude-code/testing'

// Les fonctions qui disent le titre d'un worker sans son séparateur « · » (la phrase des sœurs, le brief) et la clé
// de mission d'un ancien titre : à part de `titre-des-workers.test.ts`, qui se lance aussi contre l'ancien code.

import { SISTERS_EN, legacyHead, linkedPrefix, workerMissionHead, oldTitles, prefixWithoutSeparator, sisterRule, titleHead } from '../hooks/closing.ts'
import { isRoleOnly } from '../hooks/linked.ts'
import { newRun } from '../hooks/model.ts'
import type { Run } from '../types'

const mission = (title: string): Run => newRun('implement', 1_000, title)

test('le prédicat de rôle : « Groupe <id> », avec ou sans « (envoi N) », « Bug », « Pistes », toute casse', () => {
  for (const role of ['Groupe A', 'Groupe A (envoi 2)', 'groupe b', 'Bug', 'BUG', 'pistes', ' Pistes ']) expect([role, isRoleOnly(role)]).toEqual([role, true])
  for (const other of ['Groupe', 'Bug du relevé', 'Groupe A suite', 'Pistes de rétro', '']) expect([other, isRoleOnly(other)]).toEqual([other, false])
})

test('le séparateur se retire par la fonction qui l’écrit : la phrase des sœurs et le brief nomment le préfixe sans séparateur pendant', () => {
  expect(prefixWithoutSeparator(linkedPrefix(mission('Boutique')))).toBe('Boutique')
  expect(prefixWithoutSeparator(linkedPrefix(mission('Tickets lots, espace privé et partagé')))).toBe('Tickets lots, espace privé…')
  expect(prefixWithoutSeparator(linkedPrefix(mission('Bug')))).toBe('')
  expect(titleHead('Boutique · Groupe <id> · <thème>')).toBe('Boutique')
  expect(titleHead('Tickets lots, espace privé… · Bug · <sujet>')).toBe('Tickets lots, espace privé…')
  expect(titleHead('Boutique · Pistes · <sujet>')).toBe('Boutique')
  expect(titleHead('Groupe <id> · <thème>')).toBe('')
  expect(sisterRule('Boutique', 'Boutique')).toBe('jamais une session dont le titre commence par « Boutique · » ou « Boutique > »')
  expect(sisterRule('Boutique')).toBe('jamais une session dont le titre commence par « Boutique · »')
  // Sans préfixe, jamais « «  · » » : les sœurs commencent par leur rôle.
  expect(sisterRule('')).toBe('jamais une session dont le titre commence par « Groupe <id> · », « Groupe <id> (envoi N) · », « Bug · » ou « Pistes · »')
  expect(sisterRule('', 'Bug')).toBe('jamais une session dont le titre commence par « Groupe <id> · », « Groupe <id> (envoi N) · », « Bug · », « Pistes · » ou « Bug > »')
})

test('les sœurs en anglais : le titre de la mission ou sa forme sans « · », suivi de « · » et d’un rôle lu dans le catalogue, ou de « > »', () => {
  expect(SISTERS_EN).toContain("followed by « · » and a role (« Groupe <id> », « Bug », « Pistes ») or by « > »")
  expect(SISTERS_EN).toContain('once its « · » are turned into spaces')
  expect(SISTERS_EN).toContain('for a mission whose title is only a role, a session whose title starts with a role and « · »')
})

test('l’ancien titre d’un worker se calcule à l’ancienne : le « · » du titre de la mission gardé, la coupe faite sur lui', () => {
  const m = mission('Foo · Bar')
  expect(legacyHead(m)).toBe('Foo · Bar')
  expect(sisterRule(prefixWithoutSeparator(linkedPrefix(m)), legacyHead(m))).toBe('jamais une session dont le titre commence par « Foo Bar · » ou « Foo · Bar > »')
  expect(oldTitles(m, 'Groupe A · ')).toBe("ancien titre : « Foo · Bar > Groupe A · », « › » ou « ' » pour « > »")
  expect(legacyHead(mission('Bug'))).toBe('Bug')
  expect(legacyHead(mission('Tickets · lots, espace privé et partagé'))).toBe('Tickets · lots, espace…')
  expect(oldTitles({ ...m, title: '' }, 'Groupe A · ')).toBe('')
})

test('la clé de mission d’un titre de worker : le titre de la mission tel que ses workers le portent, même sans préfixe écrit', () => {
  expect(workerMissionHead(mission('Groupe A'))).toBe('Groupe A')
  expect(linkedPrefix(mission('Groupe A'))).toBe('')
  expect(workerMissionHead(mission('Foo · Bar'))).toBe('Foo Bar')
  expect(workerMissionHead(mission('Tickets lots, espace privé et partagé'))).toBe('Tickets lots, espace privé…')
})
