// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { newRun } from '../hooks/model.ts'
import { APPLIED_MAX, PISTES_MAX, PISTE_HISTORY_MAX, opMark } from '../hooks/pistes.ts'
import {
  PLUGIN_FILES_MAX,
  PLUGIN_FILE_MAX,
  PLUGIN_TEXT_MAX,
  applyPluginOps,
  applyPluginPistes,
  emptyPluginPistes,
  keepsPluginPistes,
  markPluginSent,
  pluginPickOf,
  pluginTracePath,
  parsePluginPistes,
  pluginPistesNow,
  pluginPistesOf,
  pluginPistesPath,
  readPluginOp,
  soundPluginPiste,
  type PluginBoxed,
  type PluginPiste,
  type PluginPistesFile,
  type PluginSeat,
} from '../hooks/pistes-plugins.ts'
import { coordinationName } from '../hooks/siege-coo.ts'
import { storageMode } from './stockage.ts'
import { openCoo, settle, start, stored, world, writeBoard, type World } from './monde-coordination.ts'

// Le fichier des pistes pour mathis-plugins et son écrivain. Invariant : « Une piste pour mathis-plugins ne quitte
// jamais son fichier, son texte n'y est jamais changé ni effacé en silence, une piste transmise ne change plus, et le
// fichier n'est jamais écrit quand sa lecture a raté ou qu'il est d'un autre projet. »

const NOW = 600_000_000
const ROOT = ''

const content = { plugin: 'flow-board', severity: 'moyenne' as const, text: 'Le relevé ne borne pas ses pistes : les borner à 100.', files: ['plugins/flow-board/hooks/coo.ts'], context: 'flow-board 0.92.0, Mac' }
const piste = (id: string, over: Partial<PluginPiste> = {}): PluginPiste => ({ id, retro: id.slice(0, id.indexOf('/')), ...content, by: id.slice(0, id.indexOf('/')), at: NOW - 1000, state: 'pending', history: [], ...over })
const fileWith = (pistes: unknown[], over: Partial<PluginPistesFile> = {}): PluginPistesFile => ({ ...emptyPluginPistes(ROOT), pistes, ...over })
let seq = 0
const rawOp = (over: Record<string, unknown>): Record<string, unknown> => ({ id: `opp${String(seq++).padStart(6, '0')}`, op: 'add', at: NOW, ...content, ...over })
const boxed = (raw: Record<string, unknown>, session: string, isProven = true, gone = false): PluginBoxed => {
  const read = readPluginOp(raw)
  if (read.kind === 'unreadable') throw new Error('opération illisible')
  return { read, session, isProven, ...(gone ? { gone: true as const } : {}) }
}

// ─── Les règles du fichier (pur) ──────────────────────────────────────────

test('une piste neuve en forme entre « à transmettre », avec sa rétro et sa date ; rejouée, rien ne change', () => {
  const add = rawOp({ piste: 'retroA/p1', by: 'retroA', at: NOW - 5 })
  const out = applyPluginOps(fileWith([]), [boxed(add, 'sA')], NOW)
  expect(pluginPistesOf(out.file)).toEqual([{ id: 'retroA/p1', retro: 'retroA', ...content, by: 'retroA', at: NOW - 5, state: 'pending', history: [] }])
  expect(out.file.applied).toEqual([opMark('sA', add.id as string)])
  expect(applyPluginOps(out.file, [boxed(add, 'sA')], NOW + 1).file).toEqual(out.file)
})

test('le même id déposé une seconde fois : refusé et noté, la première piste ne change pas', () => {
  const file = fileWith([piste('retroA/p1')])
  const again = rawOp({ piste: 'retroA/p1', by: 'retroA', text: 'Autre texte' })
  const out = applyPluginOps(file, [boxed(again, 'sA')], NOW)
  expect(out.file.pistes).toEqual(file.pistes)
  expect(out.file.refused.map(r => r.why)).toEqual(['this piste was already deposited: the first one does not change (send "edit" to change it)'])
  expect(out.file.applied).toHaveLength(1)
})

test('sa rétro la modifie avant la transmission : le nouveau contenu, l’ancien gardé dans son historique', () => {
  const file = fileWith([piste('retroA/p1')])
  const edit = rawOp({ op: 'edit', piste: 'retroA/p1', by: 'retroA', text: 'Mieux dit', severity: 'haute' })
  const out = applyPluginOps(file, [boxed(edit, 'sA')], NOW)
  const [p] = pluginPistesOf(out.file)
  expect(p).toEqual(expect.objectContaining({ text: 'Mieux dit', severity: 'haute', state: 'pending' }))
  expect(p!.history).toEqual([{ ...content, by: 'retroA', at: NOW }])
  expect(keepsPluginPistes(file, out.file)).toBe(true)
  // Le même contenu renvoyé : sans effet.
  const same = rawOp({ op: 'edit', piste: 'retroA/p1', by: 'retroA', text: 'Mieux dit', severity: 'haute' })
  expect(applyPluginOps(out.file, [boxed(same, 'sA')], NOW + 1).outcomes.get(opMark('sA', same.id as string))).toEqual({ kind: 'none' })
})

test('une autre rétro, ou sa rétro après la transmission, la modifie : refusé et noté', () => {
  const file = fileWith([piste('retroA/p1'), piste('retroA/p2', { state: 'sent', sentAt: NOW - 10 })])
  const other = rawOp({ op: 'edit', piste: 'retroA/p1', by: 'retroB', text: 'De B' })
  const late = rawOp({ op: 'edit', piste: 'retroA/p2', by: 'retroA', text: 'Trop tard' })
  const out = applyPluginOps(file, [boxed(other, 'sB'), boxed(late, 'sA')], NOW)
  expect(out.file.pistes).toEqual(file.pistes)
  // Dans l'ordre des marques (même date) : sA avant sB.
  expect(out.file.refused.map(r => r.why)).toEqual(['the piste was already handed over (« transmise »): it no longer changes', 'a piste for mathis-plugins is deposited and edited only by its own retro'])
})

test('une valeur hors forme n’entre pas et est notée une fois, sans marque : l’opération reste dans sa boîte ; une opération qui ne se nomme pas reste illisible', () => {
  const cases: [Record<string, unknown>, string][] = [
    [rawOp({ piste: 'pas un id', by: 'retroA' }), '"piste" must be "<retro mission id>/<piste id>"'],
    [rawOp({ piste: 'retroA/p1', by: 'retroA', severity: 'critique' }), '"severity" must be one of haute, moyenne, basse'],
    [rawOp({ piste: 'retroA/p2', by: 'retroA', text: 'x'.repeat(PLUGIN_TEXT_MAX + 1) }), `"text" must be the finding and its fix (${PLUGIN_TEXT_MAX} characters at most)`],
    [rawOp({ piste: 'retroA/p3', by: 'retroA', files: Array.from({ length: PLUGIN_FILES_MAX + 1 }, (_, i) => `f${i}.ts`) }), `"files" must be a list of at most ${PLUGIN_FILES_MAX} paths of ${PLUGIN_FILE_MAX} characters at most`],
    [rawOp({ piste: 'retroA/p4', by: 'retroA', plugin: 'deux\nlignes' }), '"plugin" must be the plugin\'s name as the marketplace writes it (lowercase letters, digits and dashes, 80 characters at most), or "règles communes"'],
    [rawOp({ piste: 'retroA/p5', by: 'retroA', context: undefined }), '"context" must say the installed versions and the machine (500 characters at most)'],
    [rawOp({ piste: 'retroA/p6', by: 'retroA', op: 'drop' }), 'a piste for mathis-plugins is only added or edited'],
  ]
  const out = applyPluginOps(fileWith([]), cases.map(([raw]) => boxed(raw, 'sA')), NOW)
  expect(out.file.pistes).toEqual([])
  expect(out.file.held.map(r => r.why)).toEqual(cases.map(([, why]) => why))
  expect(out.file.refused).toEqual([])
  expect(out.file.applied).toEqual([])
  // Relues au relevé suivant : rien ne change (notées une fois, le fichier ne se réécrit pas).
  expect(applyPluginOps(out.file, cases.map(([raw]) => boxed(raw, 'sA')), NOW + 5000).file).toEqual(out.file)
  expect(readPluginOp({ op: 'add', text: 'sans id' })).toEqual({ kind: 'unreadable' })
})

test('au-delà des bornes : refusé et noté sans marque (l’opération attend dans sa boîte), rien n’est retiré pour faire de la place', () => {
  const full = fileWith(Array.from({ length: PISTES_MAX }, (_, i) => piste(`retroA/p${i}`)))
  const add = rawOp({ piste: 'retroA/neuve', by: 'retroA' })
  const out = applyPluginOps(full, [boxed(add, 'sA')], NOW)
  expect(out.file.pistes).toEqual(full.pistes)
  expect(out.file.held.map(r => r.why)).toEqual([`the file holds ${PISTES_MAX} pistes: nothing more is added`])
  expect(out.file.applied).toEqual([])
  expect(out.outcomes.get(opMark('sA', add.id as string))?.kind).toBe('held')
  // L'historique plein : la modification est refusée, sans marque.
  const long = fileWith([piste('retroA/p1', { history: Array.from({ length: PISTE_HISTORY_MAX }, (_, i) => ({ ...content, text: `v${i}`, by: 'retroA', at: NOW })) })])
  const edit = rawOp({ op: 'edit', piste: 'retroA/p1', by: 'retroA', text: 'encore' })
  const longOut = applyPluginOps(long, [boxed(edit, 'sA')], NOW)
  expect(longOut.file.pistes).toEqual(long.pistes)
  expect(longOut.file.applied).toEqual([])
  // Une modification d'une piste absente, toutes les boîtes relues : notée sans marque ; une boîte illisible : elle attend sans note.
  const ghost = rawOp({ op: 'edit', piste: 'retroA/absente', by: 'retroA' })
  expect(applyPluginOps(fileWith([]), [boxed(ghost, 'sA')], NOW).file).toEqual(fileWith([], { held: [{ op: opMark('sA', ghost.id as string), piste: 'retroA/absente', by: 'retroA', why: 'no such piste in the file', at: NOW }] }))
  expect(applyPluginOps(fileWith([]), [boxed(ghost, 'sA')], NOW, false).file).toEqual(fileWith([]))
  // À la borne des marques, plus rien ne s'applique : l'opération attend dans sa boîte.
  const marked = fileWith([], { applied: Array.from({ length: APPLIED_MAX }, (_, i) => `s/o${String(i).padStart(7, '0')}`) })
  expect(applyPluginOps(marked, [boxed(add, 'sA')], NOW).file).toEqual(marked)
  // La taille : un fichier qui dépasserait 3 Mio refuse ce qui le grossit.
  const big = fileWith(Array.from({ length: 1600 }, (_, i) => piste(`retroA/q${i}`, { text: 'y'.repeat(PLUGIN_TEXT_MAX) })))
  const bigAdd = rawOp({ piste: 'retroA/neuve', by: 'retroA', text: 'z'.repeat(PLUGIN_TEXT_MAX) })
  expect(applyPluginOps(big, [boxed(bigAdd, 'sA')], NOW).file.held.map(r => r.why)).toEqual(['the file is full (its size): nothing more grows it'])
  // Retenue pour la taille, puis de la place rendue (des marques libérées) : elle se rejuge et s'applique.
  const roomy = { ...fileWith([]), held: [{ op: opMark('sA', bigAdd.id as string), piste: 'retroA/neuve', by: 'retroA', why: 'the file is full (its size): nothing more grows it', at: NOW }] }
  const retried = applyPluginOps(roomy, [boxed(bigAdd, 'sA')], NOW + 5000).file
  expect(pluginPistesOf(retried).map(p => p.id)).toEqual(['retroA/neuve'])
  expect(retried.held).toEqual([])
  // Plus de 50 opérations retenues : chacune garde sa note, et un relevé suivant ne change rien (aucune réécriture sans fin).
  const many = Array.from({ length: 60 }, (_, i) => boxed(rawOp({ op: 'edit', piste: `retroA/x${i}`, by: 'retroA' }), 'sA'))
  const first = applyPluginOps(fileWith([]), many, NOW).file
  expect(first.held).toHaveLength(60)
  expect(applyPluginOps(first, many, NOW + 5000).file).toEqual(first)
})

test('auteur pas prouvé : l’opération attend sans marque ; d’une rétro supprimée : sa piste est écrite, marquée « rétro supprimée », une fois', () => {
  const add = rawOp({ piste: 'retroA/p1', by: 'retroA' })
  expect(applyPluginOps(fileWith([]), [boxed(add, 'sX', false)], NOW).file).toEqual(fileWith([]))
  const gone = applyPluginOps(fileWith([]), [boxed(add, 'sX', false, true)], NOW)
  expect(pluginPistesOf(gone.file)).toEqual([expect.objectContaining({ id: 'retroA/p1', state: 'pending', retroGone: true })])
  expect(gone.file.applied).toEqual([opMark('sX', add.id as string)])
  // Un second passage ne double rien.
  expect(applyPluginOps(gone.file, [boxed(add, 'sX', false, true)], NOW + 5000).file).toEqual(gone.file)
})

test('la garde refuse une piste perdue, un texte perdu, un historique perdu, une piste transmise changée ou revenue à transmettre', () => {
  const before = fileWith([piste('retroA/p1', { history: [{ ...content, text: 'v0', by: 'retroA', at: NOW }] }), piste('retroA/p2', { state: 'sent', sentAt: NOW }), { id: 'hors-forme' }])
  const [p1, p2, odd] = before.pistes
  expect(keepsPluginPistes(before, before)).toBe(true)
  expect(keepsPluginPistes(before, fileWith([p1, odd]))).toBe(false)
  expect(keepsPluginPistes(before, fileWith([p1, p2]))).toBe(false)
  expect(keepsPluginPistes(before, fileWith([{ ...(p1 as object), text: 'autre' }, p2, odd]))).toBe(false)
  expect(keepsPluginPistes(before, fileWith([{ ...(p1 as object), history: [] }, p2, odd]))).toBe(false)
  expect(keepsPluginPistes(before, fileWith([p1, { ...(p2 as object), text: 'autre' }, odd]))).toBe(false)
  expect(keepsPluginPistes(before, fileWith([p1, { ...(p2 as object), state: 'pending', sentAt: undefined }, odd]))).toBe(false)
  expect(keepsPluginPistes(before, fileWith([p1, p2, odd, p1]))).toBe(false)
  expect(keepsPluginPistes(fileWith([], { applied: ['s/o1234567'] }), fileWith([]))).toBe(false)
  expect(keepsPluginPistes(fileWith([], { applied: ['s/o1234567'] }), fileWith([]), new Set(['s/o1234567']))).toBe(true)
})

test('la transmission : seules les pistes du prompt, à transmettre et non modifiées depuis, passent « transmise », avec la date du lot', () => {
  const edited = piste('retroA/p4', { history: [{ ...content, text: 'v0', by: 'retroA', at: NOW }] })
  const file = fileWith([piste('retroA/p1'), piste('retroA/p2'), piste('retroA/p3', { state: 'sent', sentAt: NOW - 50 }), edited])
  // p4 a été modifiée après la composition du prompt (qui l'a vue sans version précédente).
  const picks = [...pluginPistesOf(file).filter(p => p.id !== 'retroA/p2' && p.id !== 'retroA/p4').map(pluginPickOf), { id: 'retroA/p4', versions: 0 }, { id: 'retroA/absente', versions: 0 }]
  const out = markPluginSent(file, picks, NOW)
  expect(out.sent).toEqual(['retroA/p1'])
  expect(pluginPistesOf(out.file).map(p => [p.id, p.state, p.sentAt])).toEqual([
    ['retroA/p1', 'sent', NOW],
    ['retroA/p2', 'pending', undefined],
    ['retroA/p3', 'sent', NOW - 50],
    ['retroA/p4', 'pending', undefined],
  ])
  expect(keepsPluginPistes(file, out.file)).toBe(true)
})

test('le fichier se lit pour son projet seulement ; une piste transmise sans date de lot est hors forme', () => {
  expect(parsePluginPistes('{"v":1,"root":"","pistes":[],"appl', ROOT)).toEqual({ state: 'unread' })
  expect(parsePluginPistes(JSON.stringify(fileWith([])), '/autre')).toEqual({ state: 'unread' })
  expect(parsePluginPistes(JSON.stringify(fileWith([])), ROOT)).toEqual({ state: 'read', file: fileWith([]) })
  expect(soundPluginPiste({ ...piste('retroA/p1'), state: 'sent' })).toBeNull()
  expect(soundPluginPiste(piste('retroA/p1', { state: 'sent', sentAt: NOW }))).not.toBeNull()
})

test('sans dossier de Claude, le chemin n’existe pas : rien n’est écrit, ni ailleurs ni dans le stockage', async () => {
  expect(pluginPistesPath({ plugin: { root: '/opt/plugins/flow-board' } }, '/projet')).toBeNull()
  expect(pluginPistesPath({ plugin: { root: '/opt/poste/.claude/plugins/flow-board' } }, '/projet')).toMatch(/^\/opt\/poste\/\.claude\/flow-board\/pistes-plugins\/projet-[0-9a-f]{8}\.json$/)
  const writes: string[] = []
  const fake = { plugin: { root: '/opt/plugins/flow-board' }, clock: { now: async () => NOW }, fs: { write: async (p: string) => writes.push(p) }, store: { set: async (k: string) => writes.push(k) } }
  const out = await applyPluginPistes(fake, '/projet', async () => ({ ok: true, isAuthorOf: () => true, isGone: () => false }))
  expect(out.status).toBe('none')
  expect(writes).toEqual([])
  expect(pluginPistesNow).toEqual({ state: 'nohome', boxesUnread: [] })
})

// ─── L'écrivain, sur un poste simulé ──────────────────────────────────────

/**
 * Un poste en mémoire pour l'écrivain appelé directement (le `$` d'un test n'a ni horloge ni fichiers) : ses fichiers,
 * son horloge, une écriture refusée pour un chemin, et un geste joué à chaque lecture d'un chemin.
 */
const host = () => {
  const files: Record<string, string> = {}
  const clock = { now: NOW }
  const probe: { refuseWrite?: (path: string) => boolean; onRead?: (path: string) => void } = {}
  const $ = {
    plugin: { root: '/opt/poste/.claude/plugins/flow-board' },
    clock: { now: async () => clock.now },
    fs: {
      exists: async (p: string) => p in files || Object.keys(files).some(k => k.startsWith(`${p}/`)),
      read: async (p: string) => {
        probe.onRead?.(p)
        if (!(p in files)) throw new Error(`ENOENT ${p}`)
        return files[p]
      },
      write: async (p: string, text: string) => {
        if (probe.refuseWrite?.(p)) throw new Error(`EROFS ${p}`)
        files[p] = text
      },
      list: async (dir: string) => Object.keys(files).filter(k => k.startsWith(`${dir}/`) && !k.slice(dir.length + 1).includes('/')).map(k => ({ name: k.slice(dir.length + 1), kind: 'file' })),
    },
  }
  const path = pluginPistesPath($, ROOT)!
  const putBox = (session: string, ops: unknown[], root = ROOT) => {
    files[path.replace(/\/([^/]+)\.json$/, `/boites/$1.${session}.json`)] = JSON.stringify({ v: 1, root, session, ops })
  }
  const fileOf = (): PluginPistesFile | undefined => (path in files ? (JSON.parse(files[path]!) as PluginPistesFile) : undefined)
  return { $, files, clock, probe, path, putBox, fileOf }
}
const seatYes = async (): Promise<PluginSeat> => ({ ok: true, isAuthorOf: (by, session) => `s-${by}` === session, isGone: () => false })

test('fichier absent : créé à la première écriture, avec la racine du projet', async () => {
  const h = host()
  h.putBox('s-retroA', [rawOp({ piste: 'retroA/p1', by: 'retroA' })])
  const out = await applyPluginPistes(h.$, ROOT, seatYes)
  expect(out.status).toBe('written')
  expect(h.fileOf()).toEqual(expect.objectContaining({ v: 1, root: ROOT }))
  expect(pluginPistesOf(h.fileOf()!).map(p => p.id)).toEqual(['retroA/p1'])
})

test('hors du siège : rien n’est écrit, même avec une boîte pleine', async () => {
  const h = host()
  h.putBox('s-retroA', [rawOp({ piste: 'retroA/p1', by: 'retroA' })])
  expect((await applyPluginPistes(h.$, ROOT, async () => ({ ok: false }))).status).toBe('none')
  expect(h.fileOf()).toBeUndefined()
})

test('un fichier supprimé ou ramené en arrière après une écriture d’ici n’est jamais écrit ni recréé : copie mise de côté, l’état le dit', async () => {
  const h = host()
  h.putBox('s-retroA', [rawOp({ piste: 'retroA/p1', by: 'retroA' })])
  await applyPluginPistes(h.$, ROOT, seatYes, (file, now) => markPluginSent(file, [{ id: 'retroA/p1', versions: 0 }], now).file)
  expect(h.files[pluginTracePath(h.path)]).toBe(h.files[h.path])
  // Supprimé : rien ne le recrée, même avec une nouvelle opération dans une boîte.
  const written = h.files[h.path]!
  delete h.files[h.path]
  h.putBox('s-retroB', [rawOp({ piste: 'retroB/p2', by: 'retroB' })])
  expect((await applyPluginPistes(h.$, ROOT, seatYes)).status).toBe('none')
  expect(h.fileOf()).toBeUndefined()
  expect(pluginPistesNow).toEqual(expect.objectContaining({ state: 'unread', lost: true }))
  // Ramené en arrière (la piste transmise revenue à transmettre) : rien ne s'écrit, sa copie est gardée.
  const older = JSON.stringify(fileWith([piste('retroA/p1')]))
  h.files[h.path] = older
  expect((await applyPluginPistes(h.$, ROOT, seatYes)).status).toBe('none')
  expect(h.files[h.path]).toBe(older)
  expect(Object.keys(h.files).some(k => k.startsWith(`${h.path}.illisible-`) && h.files[k] === older)).toBe(true)
  // Remis tel qu'écrit : l'écrivain repart, la piste de B s'ajoute.
  h.files[h.path] = written
  expect((await applyPluginPistes(h.$, ROOT, seatYes)).status).toBe('written')
  expect(pluginPistesOf(h.fileOf()!).map(p => [p.id, p.state])).toEqual([
    ['retroA/p1', 'sent'],
    ['retroB/p2', 'pending'],
  ])
  // Une trace illisible est un doute : rien ne s'écrit.
  h.files[pluginTracePath(h.path)] = '{"v":1,'
  h.putBox('s-retroC', [rawOp({ piste: 'retroC/p3', by: 'retroC' })])
  const asides = Object.keys(h.files).filter(k => k.includes('.illisible-')).length
  expect((await applyPluginPistes(h.$, ROOT, seatYes)).status).toBe('none')
  // Un doute, pas une perte : l'état nomme la trace, le fichier sain n'est pas mis de côté.
  expect(pluginPistesNow).toEqual({ state: 'unread', traceUnread: pluginTracePath(h.path), boxesUnread: [] })
  expect(Object.keys(h.files).filter(k => k.includes('.illisible-')).length).toBe(asides)
})


test('l’horloge qui a sauté entre la relecture et l’écriture abandonne l’écriture', async () => {
  const h = host()
  h.putBox('s-retroA', [rawOp({ piste: 'retroA/p1', by: 'retroA' })])
  // Le poste se met en veille pendant la relecture du fichier.
  h.probe.onRead = () => {
    h.clock.now += 10_000
  }
  expect((await applyPluginPistes(h.$, ROOT, seatYes)).status).toBe('none')
  expect(h.fileOf()).toBeUndefined()
})

test('une marque se libère quand aucune boîte, toutes relues, ne porte plus son opération ; jamais sur une boîte illisible', async () => {
  const h = host()
  const add = rawOp({ piste: 'retroA/p1', by: 'retroA' })
  h.putBox('s-retroA', [add])
  await applyPluginPistes(h.$, ROOT, seatYes)
  expect(h.fileOf()!.applied).toEqual([opMark('s-retroA', add.id as string)])
  // La boîte vidée, une autre illisible : la marque reste.
  h.putBox('s-retroA', [])
  h.files[h.path.replace(/\/([^/]+)\.json$/, '/boites/$1.s-retroZ.json')] = '{"v":1,"ro'
  await applyPluginPistes(h.$, ROOT, seatYes)
  expect(h.fileOf()!.applied).toHaveLength(1)
  expect(pluginPistesNow?.boxesUnread).toHaveLength(1)
  // Toutes relues : la marque part, la piste reste.
  h.putBox('s-retroZ', [])
  await applyPluginPistes(h.$, ROOT, seatYes)
  expect(h.fileOf()!.applied).toEqual([])
  expect(pluginPistesOf(h.fileOf()!).map(p => p.id)).toEqual(['retroA/p1'])
})

test('une opération retenue garde sa note tant que sa boîte la porte ; une modification retenue faute de piste s’applique quand l’ajout arrive', async () => {
  const h = host()
  const edit = rawOp({ op: 'edit', piste: 'retroA/p1', by: 'retroA', text: 'Mieux dit', at: NOW + 10 })
  h.putBox('s-retroA', [edit])
  await applyPluginPistes(h.$, ROOT, seatYes)
  expect(h.fileOf()!.held.map(r => r.why)).toEqual(['no such piste in the file'])
  // L'ajout arrive (plus tôt daté, déposé après) : la modification se rejuge et s'applique ; sa note part.
  h.putBox('s-retroA', [edit, rawOp({ piste: 'retroA/p1', by: 'retroA', at: NOW })])
  await applyPluginPistes(h.$, ROOT, seatYes)
  expect(pluginPistesOf(h.fileOf()!)[0]).toEqual(expect.objectContaining({ text: 'Mieux dit', history: [expect.objectContaining({ text: content.text })] }))
  expect(h.fileOf()!.held).toEqual([])
  // Une opération hors forme retenue : sa note part quand sa boîte ne la porte plus.
  h.putBox('s-retroA', [rawOp({ piste: 'retroA/p2', by: 'retroA', severity: 'critique' })])
  await applyPluginPistes(h.$, ROOT, seatYes)
  expect(h.fileOf()!.held).toHaveLength(1)
  h.putBox('s-retroA', [])
  await applyPluginPistes(h.$, ROOT, seatYes)
  expect(h.fileOf()!.held).toEqual([])
})

test('le passage à « transmise » d’un geste passe par le même écrivain, sous la même garde', async () => {
  const h = host()
  h.files[h.path] = JSON.stringify(fileWith([piste('retroA/p1'), piste('retroA/p2', { state: 'sent', sentAt: NOW - 5 })]))
  const out = await applyPluginPistes(h.$, ROOT, seatYes, (file, now) => markPluginSent(file, [{ id: 'retroA/p1', versions: 0 }], now).file)
  expect(out.status).toBe('written')
  expect(pluginPistesOf(h.fileOf()!).map(p => [p.id, p.state, p.sentAt])).toEqual([
    ['retroA/p1', 'sent', NOW],
    ['retroA/p2', 'sent', NOW - 5],
  ])
  // Un geste qui ferait revenir une piste transmise : la garde refuse, rien ne s'écrit.
  const before = h.files[h.path]
  const back = await applyPluginPistes(h.$, ROOT, seatYes, file => ({ ...file, pistes: file.pistes.map(p => ({ ...(p as object), state: 'pending', sentAt: undefined })) }))
  expect(back.status).toBe('none')
  expect(h.files[h.path]).toBe(before)
})

// ─── Dans le monde du moteur ──────────────────────────────────────────────

const worldFileOf = (w: World): PluginPistesFile | undefined => {
  const path = Object.keys(w.files).find(p => p.includes('/flow-board/pistes-plugins/') && !p.includes('/boites/') && !p.includes('.illisible-'))
  return path ? (JSON.parse(w.files[path]!) as PluginPistesFile) : undefined
}
/** Pose la boîte à part d'une discussion par la fin de son chemin (le monde la sert sous tout dossier de Claude). */
const putWorldBox = (w: World, session: string, ops: unknown[]) => {
  w.files[`flow-board/pistes-plugins/boites/${coordinationName(ROOT)}.${session}.json`] = JSON.stringify({ v: 1, root: ROOT, session, ops })
}

test('le relevé du COO applique les boîtes à part au fichier, par le seul siège ; la liste d’attente n’en voit rien', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  writeBoard(w, b => ({ ...b, runs: [...b.runs, { ...newRun('retro', NOW, 'Rétro B'), status: 'active', owner: 'session-B' }] }))
  await start($)
  await openCoo($, clock)
  const retro = stored(w).runs.find(r => r.title === 'Rétro B')!.id
  putWorldBox(w, 'session-B', [rawOp({ piste: `${retro}/p1`, by: retro })])
  // Une boîte qui ne prouve pas son auteur (une autre discussion que celle de la rétro) : rien ne s'applique.
  putWorldBox(w, 'session-C', [rawOp({ piste: `${retro}/p2`, by: retro })])
  await settle(clock, 6)
  if (isStoreModeChecked(w)) return
  expect(pluginPistesOf(worldFileOf(w)!).map(p => p.id)).toEqual([`${retro}/p1`])
  expect(Object.keys(w.files).some(p => p.includes('/flow-board/pistes/') && !p.includes('/boites/'))).toBe(false)
})

/** Le fichier posé par la fin de son chemin (le monde le sert sous le dossier de Claude du mod, quel qu'il soit). */
const worldRel = `flow-board/pistes-plugins/${coordinationName(ROOT)}.json`

/** Un COO ouvert ici, une rétro dans la discussion B, et sa boîte à part qui ajoute p1 : rend l'id de la rétro. */
const cooWithRetroBox = async ($: any, w: World, clock: any, before?: () => void): Promise<string> => {
  writeBoard(w, b => ({ ...b, runs: [...b.runs, { ...newRun('retro', NOW, 'Rétro B'), status: 'active', owner: 'session-B' }] }))
  const retro = stored(w).runs.find(r => r.title === 'Rétro B')!.id
  putWorldBox(w, 'session-B', [rawOp({ piste: `${retro}/p1`, by: retro })])
  before?.()
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  return retro
}

/**
 * Sans dossier de Claude (le mode `$.store`), rien ne s'écrit nulle part : ni fichier sous `pistes-plugins/` (hors
 * ce que le test a posé), ni clé du stockage. Rend vrai dans ce mode, pour que le test s'arrête là.
 */
const isStoreModeChecked = (w: World): boolean => {
  if (storageMode() === 'fichier') return false
  expect(Object.keys(w.files).filter(k => k.includes('pistes-plugins/') && k.startsWith('/'))).toEqual([])
  expect(Object.keys(w.mem).filter(k => k.includes('plugin'))).toEqual([])
  return true
}

test('monde : fichier illisible, ou d’une autre racine : aucune écriture, une copie mise de côté', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const cut = '{"v":1,"root":"","pist'
  await cooWithRetroBox($, w, clock, () => {
    w.files[worldRel] = cut
  })
  if (isStoreModeChecked(w)) return
  expect(w.files[worldRel]).toBe(cut)
  expect(worldFileOf(w)).toBeUndefined()
  expect(Object.values(w.asides)).toContain(cut)
  // D'un autre projet : de même.
  const other = JSON.stringify(fileWith([piste('retroX/x')], { root: '/autre' }))
  w.files[worldRel] = other
  await settle(clock, 6)
  expect(w.files[worldRel]).toBe(other)
  expect(worldFileOf(w)).toBeUndefined()
  expect(Object.values(w.asides)).toContain(other)
})

test('monde : fichier changé entre la relecture et l’écriture : aucune écriture ; le relevé suivant repart de lui', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  let reads = 0
  const changed = JSON.stringify(fileWith([piste('retroX/x'), piste('retroY/y')]))
  await cooWithRetroBox($, w, clock, () => {
    w.files[worldRel] = JSON.stringify(fileWith([piste('retroX/x')]))
    // La deuxième lecture (juste avant l'écriture) trouve le fichier changé par une autre main.
    w.probe.refuseRead = key => {
      if (key.endsWith(`/${worldRel}`) && ++reads === 2) w.files[worldRel] = changed
      return false
    }
  })
  if (isStoreModeChecked(w)) return
  expect(reads).toBeGreaterThanOrEqual(3)
  const retro = stored(w).runs.find(r => r.title === 'Rétro B')!.id
  expect(pluginPistesOf(worldFileOf(w)!).map(p => p.id)).toEqual(['retroX/x', 'retroY/y', `${retro}/p1`])
})

test('monde : écriture en échec : rien n’est marqué ; l’opération repart au relevé suivant, une fois', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const isFile = (p: string) => p.includes('/flow-board/pistes-plugins/') && !p.includes('/boites/') && !p.includes('.illisible-') && !p.endsWith('.dernier.json')
  await cooWithRetroBox($, w, clock, () => {
    w.probe.refuseWrite = isFile
  })
  if (isStoreModeChecked(w)) return
  expect(worldFileOf(w)).toBeUndefined()
  w.probe.refuseWrite = undefined
  await settle(clock, 12)
  expect(worldFileOf(w)!.pistes).toHaveLength(1)
  expect(worldFileOf(w)!.applied).toHaveLength(1)
})
