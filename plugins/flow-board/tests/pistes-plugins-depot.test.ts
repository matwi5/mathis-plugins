// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { pistesOf, type Waitlist } from '../hooks/pistes.ts'
import { SEVERITIES, emptyPluginPistes, parsePluginChange, pluginPendingText, pluginPistesOf, type PluginPistesFile } from '../hooks/pistes-plugins.ts'
import { TOOL_SCHEMA } from '../hooks/tool-schema.ts'
import type { Run } from '../types'
import { TOOL, openCoo, seatOf, settle, start, stored, world, writeBoard, type World } from './monde-coordination.ts'
import { storageMode } from './stockage.ts'

// Le dépôt d'une piste pour mathis-plugins par une rétro, sa boîte à part et son écriture par le COO (la fin d'une
// rétro : pistes-plugins-fin-retro.test.ts). Invariant : « Une piste pour mathis-plugins ne quitte jamais son fichier, son texte n'y est jamais changé ni
// effacé en silence, une piste transmise ne change plus, et le fichier n'est jamais écrit quand sa lecture a raté ou
// qu'il est d'un autre projet ; une piste déposée par une rétro n'est retirée de sa boîte qu'une fois écrite dans ce
// fichier, et une rétro lancée par sa carte n'est pas archivée d'office tant qu'une de ses pistes pour mathis-plugins
// n'y est pas écrite. »

const T0 = 1_100_000_000
/** Le nom des fichiers du projet de ces tests (racine vide) sur ce poste, comme `coordinationName`. */
const PROJECT = 'sans-projet-811c9dc5'
const isFileMode = storageMode() === 'fichier'

const marked = (piste: string, over: Record<string, unknown> = {}) => ({ op: 'add', piste, forPlugins: true, plugin: 'flow-board', severity: 'moyenne', text: 'Le relevé ne borne pas ses pistes : les borner.', files: ['plugins/flow-board/hooks/coo.ts'], context: 'flow-board 0.92.0, Mac', ...over })
const call = async ($: any, input: Record<string, unknown>): Promise<string> => String(((await $.tool.call({ tool: TOOL, ...input } as any)) as any).result)
const withCoo = (w: World) => writeBoard(w, b => ({ ...b, coo: { ...seatOf('session-Z', T0 - 120_000), releasedAt: T0 - 60_000 } }))
const retroOf = (w: World): Run => stored(w).runs.find(r => r.id === stored(w).activeId)!
/** La boîte à part d'une discussion (écrite par le mod, à son chemin entier). */
const sideBoxOf = (w: World, session: string): { ops: any[] } | undefined => {
  const path = Object.keys(w.files).find(p => p.includes('/flow-board/pistes-plugins/boites/') && p.endsWith(`.${session}.json`))
  return path ? (JSON.parse(w.files[path]!) as { ops: any[] }) : undefined
}
/** La boîte de pistes de la liste d'attente d'une discussion, au fichier comme dans le stockage. */
const pisteBoxOf = (w: World, session: string): { ops: any[] } | undefined => {
  const path = Object.keys(w.files).find(p => p.includes('/flow-board/pistes/boites/') && p.endsWith(`.${session}.json`))
  return (path ? JSON.parse(w.files[path]!) : w.mem[`pistes-boite::${session}`]) as { ops: any[] } | undefined
}
/** Le fichier des pistes pour mathis-plugins écrit par le mod. */
const pluginFileOf = (w: World): PluginPistesFile | undefined => {
  const path = Object.keys(w.files).find(p => p.startsWith('/') && p.includes('/flow-board/pistes-plugins/') && !p.includes('/boites/') && !p.includes('.illisible-') && !p.endsWith('.dernier.json'))
  return path ? (JSON.parse(w.files[path]!) as PluginPistesFile) : undefined
}
/** La liste d'attente écrite par le mod, au fichier comme dans le stockage. */
const waitlistOf = (w: World): Waitlist | undefined => {
  const path = Object.keys(w.files).find(p => p.includes('/flow-board/pistes/') && !p.includes('/boites/') && !p.endsWith('.vues.json') && !p.includes('.illisible-') && p.endsWith('.json'))
  return (path ? JSON.parse(w.files[path]!) : w.mem['coo-pistes:']) as Waitlist | undefined
}

/** Une rétro ouverte ici (le projet a un COO), dans la discussion `session-R` : rend son id. */
const openRetro = async ($: any, w: World, clock: any): Promise<string> => {
  w.ids.now = 'session-R'
  withCoo(w)
  await start($)
  await call($, { open: { title: 'Rétro A', entry: 'retro' } })
  await settle(clock, 2)
  return retroOf(w).id
}
/** Cette discussion devient le COO, la rétro mise en pause : son relevé applique les boîtes. */
const becomeCoo = async ($: any, clock: any) => {
  await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
  await openCoo($, clock)
  await settle(clock, 6)
}

// ─── Les règles du dépôt (pur) ────────────────────────────────────────────

test('un élément marqué se contrôle champ par champ : plugin, gravité, contexte hors forme, absents, ou donnés sans la marque, refusés en nommant le champ', () => {
  expect(parsePluginChange(marked('rA/p1'))).toEqual({ op: 'add', piste: 'rA/p1', plugin: 'flow-board', severity: 'moyenne', text: 'Le relevé ne borne pas ses pistes : les borner.', files: ['plugins/flow-board/hooks/coo.ts'], context: 'flow-board 0.92.0, Mac' })
  expect(parsePluginChange(marked('rA/p1', { plugin: 'règles communes' }))).toEqual(expect.objectContaining({ plugin: 'règles communes' }))
  const why = (over: Record<string, unknown>): string => (parsePluginChange(marked('rA/p1', over)) as { why: string }).why
  expect(why({ plugin: undefined })).toMatch(/^"plugin" must be/)
  expect(why({ plugin: 'Flow Board' })).toMatch(/^"plugin" must be/)
  expect(why({ severity: 'critique' })).toBe('"severity" must be one of haute, moyenne, basse')
  expect(why({ severity: undefined })).toBe('"severity" must be one of haute, moyenne, basse')
  expect(why({ context: '  ' })).toMatch(/^"context" must say/)
  expect(why({ context: 'x'.repeat(501) })).toMatch(/^"context" must say/)
  expect(why({ text: 'x'.repeat(2001) })).toMatch(/^"text" must be/)
  expect(why({ forPlugins: undefined })).toBe('"plugin", "severity" and "context" belong only to a piste for mathis-plugins, marked "forPlugins": true; a piste of this project goes without them')
  expect(why({ op: 'comment' })).toBe('a piste for mathis-plugins is only added ("add") or edited ("edit"): never commented nor dropped')
  expect(why({ op: 'drop' })).toBe('a piste for mathis-plugins is only added ("add") or edited ("edit"): never commented nor dropped')
  // L'énumération du schéma de l'outil est celle que le contrôle accepte.
  expect((TOOL_SCHEMA as any).properties.pistes.items.properties.severity.enum).toEqual([...SEVERITIES])
  expect(pluginPendingText(0)).toBe('')
  expect(pluginPendingText(2)).toBe(" 2 piste change(s) for mathis-plugins of this discussion still wait in its side box for the COO's dashboard.")
})

// ─── Le dépôt, dans le monde du moteur ────────────────────────────────────

test('une rétro dépose une piste marquée dans sa boîte à part ; le COO l’écrit à son relevé suivant ; sans la marque, le chemin d’avant ; aucune n’est dans les deux', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const retro = await openRetro($, w, clock)
  const said = await call($, { pistes: [{ op: 'add', piste: `${retro}/p1`, text: 'Pour le projet' }, marked(`${retro}/p2`)] })
  if (!isFileMode) {
    // Sans dossier de Claude : refusée en le disant, rien d'écrit ; la piste du projet suit son chemin.
    expect(said).toMatch(/^Not recorded for mathis-plugins: this computer has no Claude folder/)
    expect(said).toMatch(/Deposited for the COO's dashboard: 1 change/)
    expect(Object.keys(w.files).filter(k => k.includes('pistes-plugins'))).toEqual([])
    return
  }
  expect(said).toMatch(/^Deposited for mathis-plugins: 1 change\(s\) \(add .*p2\), apart from the retro waitlist/)
  expect(said).toMatch(/Deposited for the COO's dashboard: 1 change\(s\) \(add .*p1\)/)
  expect(sideBoxOf(w, 'session-R')!.ops).toEqual([expect.objectContaining({ op: 'add', piste: `${retro}/p2`, by: retro, plugin: 'flow-board', severity: 'moyenne' })])
  expect(pisteBoxOf(w, 'session-R')!.ops.map(o => o.piste)).toEqual([`${retro}/p1`])
  expect(pluginFileOf(w)).toBeUndefined()
  // Relue à l'étape d'attente : la piste pour mathis-plugins pas encore écrite se compte.
  expect(await call($, { step: 'attente' })).toMatch(/1 piste change\(s\) for mathis-plugins of this discussion still wait in its side box/)
  await becomeCoo($, clock)
  expect(pluginPistesOf(pluginFileOf(w)!).map(p => p.id)).toEqual([`${retro}/p2`])
  expect(pistesOf(waitlistOf(w)!).map(p => p.id)).toEqual([`${retro}/p1`])
})

test('le refus : d’un worker, du COO, d’une mission qui n’est pas une rétro ; « comment » ou « drop » ; rien n’est écrit', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const retro = await openRetro($, w, clock)
  expect(await call($, { pistes: [marked(`${retro}/p1`, { op: 'comment' })] })).toMatch(/NOT recorded: change 1 \(a piste for mathis-plugins is only added/)
  expect(await call($, { pistes: [marked(`${retro}/p1`, { op: 'drop', reason: 'caduque' })] })).toMatch(/NOT recorded: change 1/)
  expect(await call($, { pistes: [marked(`${retro}/p1`, { severity: 'critique' })] })).toMatch(/NOT recorded: change 1 \("severity" must be one of haute, moyenne, basse\)/)
  expect(await call($, { pistes: [marked('mautre0001/p1')] })).toMatch(/NOT recorded: change 1 \(a retro deposits only its own pistes/)
  expect(sideBoxOf(w, 'session-R')).toBeUndefined()
  // Une mission qui n'est pas une rétro.
  await call($, { open: { title: 'Mission ordinaire', entry: 'implement' } })
  await settle(clock, 2)
  expect(await call($, { pistes: [marked(`${retro}/p1`)] })).toMatch(/^Refused: a piste for mathis-plugins \("forPlugins": true\) is deposited only by a retro/)
  // Le COO.
  await becomeCoo($, clock)
  expect(await call($, { pistes: [marked(`${retro}/p1`)] })).toMatch(/^Refused: a piste for mathis-plugins/)
  expect(sideBoxOf(w, 'session-R')).toBeUndefined()
})

test('le refus d’un worker : rien n’est écrit', { timeoutMs: 30000 }, async ($, on) => {
  mock.clock(on, { now: T0 })
  const w = world(on)
  await start($)
  await call($, { delegate: 'mission-x', group: 'A', main: '[abc123]' })
  expect(await call($, { pistes: [marked('mission-x/p1')] })).toMatch(/^Refused: "pistes" is for the COO discussion or a retro, never a worker/)
  expect(Object.keys(w.files).filter(k => k.includes('pistes-plugins'))).toEqual([])
})

test('une boîte à part illisible, d’une autre racine ou pleine : le dépôt est refusé, la boîte n’est jamais remplacée', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const retro = await openRetro($, w, clock)
  if (!isFileMode) return
  const key = `flow-board/pistes-plugins/boites/${PROJECT}.session-R.json`
  for (const text of ['{ illisible', JSON.stringify({ v: 1, root: '/autre', session: 'session-R', ops: [] })]) {
    w.files[key] = text
    expect(await call($, { pistes: [marked(`${retro}/p1`)] })).toMatch(/^Not recorded for mathis-plugins: the side box of this discussion could not be read/)
    expect(w.files[key]).toBe(text)
  }
  const full = Array.from({ length: 200 }, (_, i) => ({ id: `ofull${String(i).padStart(4, '0')}`, op: 'add', piste: `${retro}/q${i}`, by: retro, at: T0, plugin: 'flow-board', severity: 'basse', text: 'x', files: [], context: 'c' }))
  w.files[key] = JSON.stringify({ v: 1, root: '', session: 'session-R', ops: full })
  expect(await call($, { pistes: [marked(`${retro}/p1`)] })).toMatch(/^Not recorded for mathis-plugins: the side box of this discussion is full/)
  expect(JSON.parse(w.files[key]!).ops).toHaveLength(200)
})

test('la discussion retire de sa boîte à part une opération seulement après 2 minutes de marque vue ; un fichier illisible ne retire rien', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const retro = await openRetro($, w, clock)
  if (!isFileMode) return
  await call($, { pistes: [marked(`${retro}/p1`)] })
  await becomeCoo($, clock)
  expect(pluginFileOf(w)!.applied).toHaveLength(1)
  await settle(clock, 60)
  expect(sideBoxOf(w, 'session-R')!.ops).toHaveLength(1)
  await settle(clock, 70)
  expect(sideBoxOf(w, 'session-R')!.ops).toEqual([])
  expect(pluginPistesOf(pluginFileOf(w)!).map(p => p.id)).toEqual([`${retro}/p1`])
})

test('un fichier illisible : la boîte à part garde son opération ; relisible, l’opération s’écrit puis quitte la boîte', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const retro = await openRetro($, w, clock)
  if (!isFileMode) return
  w.files[`flow-board/pistes-plugins/${PROJECT}.json`] = '{ illisible'
  await call($, { pistes: [marked(`${retro}/p1`)] })
  await becomeCoo($, clock)
  await settle(clock, 150)
  expect(sideBoxOf(w, 'session-R')!.ops).toHaveLength(1)
  expect(pluginFileOf(w)).toBeUndefined()
  // Le fichier relisible : l'opération s'écrit, puis la discussion la retire de sa boîte 2 minutes après.
  w.files[`flow-board/pistes-plugins/${PROJECT}.json`] = JSON.stringify(emptyPluginPistes(''))
  await settle(clock, 140)
  expect(pluginPistesOf(pluginFileOf(w)!).map(p => p.id)).toEqual([`${retro}/p1`])
  expect(sideBoxOf(w, 'session-R')!.ops).toEqual([])
})

test('« forPlugins »: false seul, ou des éléments à null : le chemin de la liste d’attente ; une marque qui n’est pas true : refusée, jamais versée dans la liste', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const retro = await openRetro($, w, clock)
  const said = await call($, { pistes: [{ op: 'add', piste: `${retro}/p1`, text: 'Pour le projet', forPlugins: false }, { op: 'add', piste: `${retro}/p2`, text: 'Pour le projet aussi', plugin: null, severity: null, context: null }] })
  expect(said).toMatch(/^Deposited for the COO's dashboard: 2 change\(s\)/)
  expect(pisteBoxOf(w, 'session-R')!.ops.map(o => o.piste)).toEqual([`${retro}/p1`, `${retro}/p2`])
  const odd = await call($, { pistes: [marked(`${retro}/p3`, { forPlugins: 'true' })] })
  expect(odd).toMatch(/NOT recorded: change 1 \("plugin", "severity" and "context" belong only to a piste for mathis-plugins/)
  expect(pisteBoxOf(w, 'session-R')!.ops.map(o => o.piste)).toEqual([`${retro}/p1`, `${retro}/p2`])
})

test('vingt et un éléments marqués : le 21e refusé en le disant ; renvoyé seul dans un autre appel, il est déposé', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const retro = await openRetro($, w, clock)
  if (!isFileMode) return
  const many = Array.from({ length: 21 }, (_, i) => marked(`${retro}/m${i + 1}`))
  expect(await call($, { pistes: many })).toMatch(/NOT recorded: changes 21-21 \(20 per call at most: send them again in another call\)/)
  expect(sideBoxOf(w, 'session-R')!.ops).toHaveLength(20)
  expect(await call($, { pistes: [many[20]!] })).toMatch(/^Deposited for mathis-plugins: 1 change\(s\) \(add .*m21\)/)
  expect(sideBoxOf(w, 'session-R')!.ops.map(o => o.piste)).toContain(`${retro}/m21`)
})


test('un dépôt fait dans la discussion qui tient le siège du COO s’écrit aussitôt, sans attendre le relevé', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  // Cette discussion tient le siège (relu au fichier) pendant qu'elle porte une rétro.
  const retro = await openRetro($, w, clock)
  writeBoard(w, b => ({ ...b, coo: seatOf('session-R', T0) }))
  await settle(clock, 1)
  const said = await call($, { pistes: [marked(`${retro}/p1`)] })
  if (!isFileMode) return
  expect(said).toMatch(/^Deposited for mathis-plugins: 1 change/)
  // Sans relevé entre le dépôt et la lecture : l'écriture vient du dépôt lui-même.
  expect(pluginPistesOf(pluginFileOf(w)!).map(p => p.id)).toEqual([`${retro}/p1`])
})

test('un appel mêlé numérote chaque refus par le rang de son élément dans l’appel ; vingt éléments au plus, toutes sortes confondues', { timeoutMs: 40000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const retro = await openRetro($, w, clock)
  if (!isFileMode) return
  const said = await call($, { pistes: [marked(`${retro}/a`), { op: 'add', piste: 'mautre0001/p', text: 'Pas la mienne' }, { op: 'add', piste: `${retro}/b`, text: 'La mienne' }] })
  expect(said).toMatch(/NOT recorded: change 2 \(a retro adds only its own pistes/)
  expect(said).not.toMatch(/change 1 \(/)
  const many = [marked(`${retro}/c`), ...Array.from({ length: 21 }, (_, i) => ({ op: 'add', piste: `${retro}/q${i}`, text: 'x' }))]
  const capped = await call($, { pistes: many })
  expect(capped).toMatch(/NOT recorded: changes 21-22 \(20 per call at most/)
  expect(pisteBoxOf(w, 'session-R')!.ops.map(o => o.piste)).toEqual([`${retro}/b`, ...Array.from({ length: 19 }, (_, i) => `${retro}/q${i}`)])
})
