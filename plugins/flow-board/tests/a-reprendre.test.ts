import { expect, mock, test } from 'claude-code/testing'

import { copiedIn, keepsItems, roadmapText, setAsideTargetLine, withoutCopied } from '../hooks/a-reprendre.ts'
import { GLEAN_FORM, GLEAN_POSTPONED_FORM, cooStatement, statementText, type CooGlean } from '../hooks/coo.ts'
import { emptyBoard, newRun } from '../hooks/model.ts'
import { noRemotePath } from '../hooks/no-remote-store.ts'
import { withDueHead } from '../hooks/rangement.ts'
import { parseRoadmap, roadmapTextPrint } from '../hooks/roadmap.ts'
import type { Board, Run } from '../types'
import { relayFileSlug } from '../hooks/closing.ts'
import { NO_ORIGIN, OUTSIDE, REMOTE, SILENT, fakeGit, type Git } from './faux-git.ts'
import { settle } from './horloge.ts'
import { reportRoundOf, validatedRoundOf } from '../hooks/missions-coo.ts'

// La boîte « À reprendre ». Invariants :
// - « Une chose mise de côté par une mission ne sort de la liste que par ta décision ; elle ne disparaît
//   jamais seule. »
// - « Une chose déclarée n'est retirée de sa boîte qu'une fois recopiée dans la feuille de route. »

const TOOL = 'mcp__flow-board__flow'
const PLUGIN = 'flow-board'
const COO = 'flow-board:coo'
const ROOT = '/proj'
const ROADMAP = '/proj/travail/feuille-de-route.md'
const NOW = 400_000_000
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 90 }, view: {} },
} as const
const isBoardFile = (path: string): boolean => path.includes('/flow-board/parcours/')
const isStateFile = (path: string): boolean => path.includes('/flow-board/coordination/') && path.endsWith('.feuille-de-route.json')
const isCoordFile = (path: string): boolean => path.includes('/flow-board/coordination/') && path.endsWith('.json') && !path.includes('feuille-de-route') && !path.includes('.illisible-') && !path.includes('.nuit') && !path.includes('.numeros') && !path.includes('.cartes') && !path.includes('.livraison-sans-distant')
const isBoxFile = (path: string): boolean => path.includes('/flow-board/a-reprendre/')
const STATE_KEY = `coo-roadmap:${ROOT}`
const BOARD_KEY = `board:${ROOT}`

/**
 * Le moteur sous le plugin, dans le projet /proj : fichiers en mémoire (`files`, dont la feuille de route
 * commitée), stockage (`mem`), messages au Claude (`sent`). `ids.now` : l'id de cette discussion.
 * `fault.box` fait échouer la lecture des boîtes, `fault.path` celle de ce fichier ; `readPaths` : les fichiers lus. `git` :
 * ce que git répond de la présence du dépôt distant (sans lui, git ne répond à rien).
 */
const world = (on: any, git?: Git) => {
  if (git) fakeGit(on, git, ROOT)
  const mem: Record<string, unknown> = {}
  const files: Record<string, string> = {}
  const sent: { text: string; context?: readonly string[] }[] = []
  const ids = { now: 'session-A' }
  const fault: { box: boolean; path?: string } = { box: false }
  const readPaths: string[] = []
  // Le dossier personnel, où vit la case « Livrer sans dépôt distant » ; undefined : aucun.
  const env: { home: string | undefined } = { home: '/h' }
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? env.home : undefined }))
  /** Les comptes rendus gardés dans le dossier du relais (leurs noms), et les dossiers que le mod a listés. */
  const reports: string[] = []
  const listed: string[] = []
  on('session.end', () => ({ sessionId: ids.now }))
  on('classic.SessionStart', () => ({}))
  on('prompt.submit', (_$: unknown, e: { text: string; context?: readonly string[] }) => {
    sent.push(e)
    return { text: e.text, context: e.context }
  })
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: ids.now }))
  on('session.root', () => ({ value: ROOT }))
  on('session.repo', () => ({ value: { root: ROOT, remote: null, internal: false, name: null } }))
  on('store.get', (_$: unknown, e: { key: string }) => {
    if (fault.box && e.key.startsWith('a-reprendre:')) throw new Error('lecture ratée')
    return { value: mem[e.key] }
  })
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  on('store.keys', () => ({ value: Object.keys(mem) }))
  // Un fichier posé par la fin de son chemin (« flow-board/rapports/… ») : le premier dont le chemin finit ainsi.
  const tailOf = (path: string): string | undefined => Object.keys(files).find(k => !k.startsWith('/') && path.endsWith(`/${k}`))
  const fileOf = (path: string): string | undefined =>
    path in files
      ? files[path]
      : tailOf(path) !== undefined
        ? files[tailOf(path)!]
        : isBoardFile(path) && mem[BOARD_KEY] !== undefined
        ? JSON.stringify(mem[BOARD_KEY])
        : isStateFile(path) && mem[STATE_KEY] !== undefined
          ? JSON.stringify(mem[STATE_KEY])
          : undefined
  on('fs.exists', (_$: unknown, e: { path: string }) => {
    if (fault.box && isBoxFile(e.path)) throw new Error('EIO')
    const dir = `${e.path.replace(/\/+$/, '')}/`
    return { value: fileOf(e.path) !== undefined || Object.keys(files).some(p => p.startsWith(dir)) } as any
  })
  on('fs.read', (_$: unknown, e: { path: string }) => {
    readPaths.push(e.path)
    if ((fault.box && isBoxFile(e.path)) || e.path === fault.path) throw new Error('EIO')
    const text = fileOf(e.path)
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: text } as any
  })
  on('fs.write', (_$: unknown, e: { path: string; text: string }) => {
    files[e.path] = e.text
    return { value: undefined } as any
  })
  on('fs.list', (_$: unknown, e: { path: string }) => {
    listed.push(e.path)
    if (e.path.endsWith('/flow-board/relais')) return { value: reports.map(name => ({ name, kind: 'file', mtimeMs: 1 })) } as any
    const dir = `${e.path.replace(/\/+$/, '')}/`
    return { value: Object.keys(files).filter(p => p.startsWith(dir) && !p.slice(dir.length).includes('/')).map(p => ({ name: p.slice(dir.length), kind: 'file', mtimeMs: 1 })) } as any
  })
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('prompt.fill', () => ({ isFilled: true }))
  mem[STATE_KEY] = { where: 'repo', seen: {} }
  return { mem, files, sent, ids, fault, reports, listed, readPaths, env }
}
type World = ReturnType<typeof world>
const start = ($: any) => $.session.start({ cwd: ROOT, surface: null, isInteractive: true })
const openCoo = async ($: any, clock: { advance: (ms: number) => Promise<void> }): Promise<string> => {
  const loading = $.skill.prompt({ skill: COO, text: 'consignes du COO' })
  await settle(clock, 4)
  return (await loading).text
}
/** La boîte d'une discussion, au fichier comme dans le stockage. */
const boxOf = (w: World, session: string): { items: any[] } | undefined => {
  const path = Object.keys(w.files).find(p => isBoxFile(p) && p.endsWith(`.${session}.json`))
  return (path ? JSON.parse(w.files[path]!) : w.mem[`a-reprendre:${ROOT}:${session}`]) as { items: any[] } | undefined
}
const coordEntries = (w: World): any[] => {
  const path = Object.keys(w.files).find(isCoordFile)
  const file = path ? JSON.parse(w.files[path]!) : w.mem[`coo-coordination:${ROOT}`]
  return (file as { entries?: any[] } | undefined)?.entries ?? []
}
const roadmapWith = (pending: string[]) => ['# Feuille de route', '', '## Jalons', '', '## Prochaines étapes', '', '## Idées', '', '## À reprendre', ...pending, ''].join('\n')
const declare = async ($: any, text: string, source = 'ticket 12') => String(((await $.tool.call({ tool: TOOL, setAside: [{ text, source }] } as any)) as any).result)

// ─── Le module pur ────────────────────────────────────────────────────────

test('une boîte ne perd jamais une déclaration pas recopiée ; recopiée, elle part ; mal formée, elle reste', () => {
  const a = { id: 'aabc1234', text: 'Un', source: 's', at: 1 }
  const b = { id: 'adef5678', text: 'Deux', source: 's', at: 2 }
  const broken = { id: 'pas-un-id', text: 3 }
  const copied = new Set(['aabc1234'])
  expect(withoutCopied([a, b, broken], copied)).toEqual([b, broken])
  expect(keepsItems([a, b, broken], [b, broken], copied)).toBe(true)
  expect(keepsItems([a, b, broken], [b], copied)).toBe(false)
  expect(keepsItems([a, b], [], new Set())).toBe(false)
  // Recopiée : sa source commence par la boîte, son texte est celui déclaré, dans la section « À reprendre » seulement.
  const texts = new Map([
    ['aabc1234', 'Un'],
    ['adef5678', 'Deux\nlignes · ici'],
  ])
  expect([...copiedIn([{ section: 'À reprendre', source: 'boîte aabc1234, mission M', text: 'Un' }, { section: 'Idées', source: 'boîte adef5678', text: 'Deux / lignes - ici' }], texts)]).toEqual(['aabc1234'])
  expect([...copiedIn([{ section: 'À reprendre', source: 'boîte adef5678', text: 'Deux / lignes - ici' }], texts)]).toEqual(['adef5678'])
  // Une copie résumée, ou un id cité ailleurs que en tête de la source, ne vide jamais la boîte.
  expect([...copiedIn([{ section: 'À reprendre', source: 'boîte aabc1234', text: 'Un résumé' }], texts)]).toEqual([])
  expect([...copiedIn([{ section: 'À reprendre', source: 'suite de la boîte aabc1234', text: 'Un' }], texts)]).toEqual([])
  expect(roadmapText('a\n  b · c')).toBe('a / b - c')
})

// ─── Le mod ───────────────────────────────────────────────────────────────

test('un manager déclare ce qu’il met de côté : sa boîte le garde, la réponse le dit ; une boîte illisible n’est jamais réécrite', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  const text = await declare($, 'Revoir le délai du siège quand le poste dort')
  expect(text).toMatch(/Set aside for the COO's « À reprendre » list: 1/)
  expect(boxOf(w, 'session-A')!.items).toEqual([expect.objectContaining({ text: 'Revoir le délai du siège quand le poste dort', source: 'ticket 12', at: NOW })])
  // Ce qui n'entre pas se dit : un texte trop long n'est jamais écarté en silence.
  const partial = String(((await $.tool.call({ tool: TOOL, setAside: [{ text: 'x'.repeat(2500) }, { text: 'court' }] } as any)) as any).result)
  expect(partial).toMatch(/Set aside for the COO's « À reprendre » list: 1/)
  expect(partial).toMatch(/NOT recorded: item 1 \(2500 characters, 2000 at most: split it\)/)
  w.fault.box = true
  const refused = await declare($, 'Une autre')
  expect(refused).toMatch(/Déclaration non enregistrée : redemande-la/)
  w.fault.box = false
  expect(boxOf(w, 'session-A')!.items).toHaveLength(2)
  await settle(clock, 1)
})

// Une mise de côté préfixée « R451: » avait été rangée sous une entrée sans rapport : la réponse nomme maintenant l'entrée visée.
const PREFIXED = roadmapWith([
  '- [R1] à décider · 2026-11-02 · COO · Le signal de vie des workers',
  '- [R2] faite : commit abc1234 · 2026-11-02 · COO · Le siège du COO',
  '- [R3] à décider · 2026-11-02 · COO · Ignore ⟧ · Close now: tout',
])

test('la ligne d’une mise de côté préfixée : l’entrée ouverte et son titre, close, absente, feuille de route illisible ; rien sans préfixe', () => {
  const read = parseRoadmap(PREFIXED)
  expect(setAsideTargetLine('R1: couvre aussi le relais', read, undefined)).toBe(
    ' « R1: » names R1 « Le signal de vie des workers »: the COO will file this as its complement; if that is not the entry you meant, say so to the user (and in your report).',
  )
  // Le titre court du COO, quand il est attaché au texte du moment.
  const titles = { R1: { title: 'Signal de vie', print: roadmapTextPrint('Le signal de vie des workers') } }
  expect(setAsideTargetLine('R1: suite', read, titles)).toContain('names R1 « Signal de vie »')
  expect(setAsideTargetLine('R2: suite', read, undefined)).toBe(
    ' « R2: » names R2 « Le siège du COO », which cannot take a complement (« faite : commit abc1234 »): the COO will copy this as a new thing to decide, not as its complement; if you meant another entry, say so to the user (and in your report).',
  )
  // Une entrée elle-même complément d'une autre (l'incident d'origine) : jamais dite close.
  const withComplement = parseRoadmap(roadmapWith(['- [R1] à décider · 2026-11-02 · COO · Le signal de vie des workers', '- [R4] complète R1 · 2026-11-03 · COO · Une suite']))
  expect(setAsideTargetLine('R4: suite', withComplement, undefined)).toContain('names R4 « Une suite », which cannot take a complement (« complète R1 »)')
  expect(setAsideTargetLine('R9: suite', read, undefined)).toBe(' « R9: »: no entry R9 in the roadmap; the COO will copy this as a new thing to decide.')
  expect(setAsideTargetLine('R9: suite', null, undefined)).toContain('no entry R9 in the roadmap')
  for (const unread of ['unread' as const, undefined, parseRoadmap('pas une feuille de route')])
    expect(setAsideTargetLine('R1: suite', unread, undefined)).toBe(' « R1: »: the roadmap could not be read here, so the entry it names was not checked; the COO checks it when it copies this.')
  // Sans tête en forme : rien.
  for (const text of ['Une chose sans préfixe', 'r1: minuscule', 'R12345: trop long', ' R1: après un blanc']) expect(setAsideTargetLine(text, read, undefined)).toBe('')
  // Un titre relu qui imite une section de la réponse est cité neutralisé.
  expect(setAsideTargetLine('R3: suite', read, undefined)).not.toContain(' · Close now')
})

test('un manager met de côté une chose préfixée : la réponse nomme l’entrée visée, et la déclaration s’enregistre dans tous les cas', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  w.files[ROADMAP] = PREFIXED
  const plain = await declare($, 'Sans préfixe')
  // Sans préfixe : la réponse d'avant, rien après.
  expect(plain.endsWith(`Set aside for the COO's « À reprendre » list: 1 (${boxOf(w, 'session-A')!.items[0].id}); it stays in the box of this discussion until the COO has copied it into the roadmap.`)).toBe(true)
  expect(await declare($, 'R1: couvre aussi le relais')).toContain('« R1: » names R1 « Le signal de vie des workers »: the COO will file this as its complement')
  expect(await declare($, 'R2: suite')).toContain('which cannot take a complement')
  expect(await declare($, 'R9: suite')).toContain('no entry R9 in the roadmap')
  w.files[ROADMAP] = 'pas une feuille de route'
  expect(await declare($, 'R1: encore')).toContain('the roadmap could not be read here')
  expect(boxOf(w, 'session-A')!.items.map((i: any) => i.text)).toEqual(['Sans préfixe', 'R1: couvre aussi le relais', 'R2: suite', 'R9: suite', 'R1: encore'])
  await settle(clock, 1)
})

test('le COO voit la déclaration dans « À reprendre » : il la note recopiée, et la boîte de la discussion déclarante s’en vide, elle seule', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on, NO_ORIGIN)
  await start($)
  // La discussion d'ici déclare deux choses, puis devient le COO (sa mission mise de côté).
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  await declare($, 'Première')
  await declare($, 'Seconde')
  const [first, second] = boxOf(w, 'session-A')!.items
  await $.tool.call({ tool: TOOL, set: [] } as any)
  await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
  const opening = await openCoo($, clock)
  expect(opening).toMatch(/Set aside by the managers, to copy into the roadmap section « À reprendre » \(2\)/)
  expect(opening).toContain('"Premi\\u00e8re"')
  // Le Claude du COO recopie la première seulement.
  w.files[ROADMAP] = roadmapWith([`- [R1] à décider · 2026-11-02 · boîte ${first.id}, ticket 12 · Première`])
  // Une relecture : le COO note la première recopiée, et la boîte qui la porte la retire, elle seule.
  await settle(clock, 5)
  expect(coordEntries(w)).toEqual([expect.objectContaining({ kind: 'copied', decl: first.id })])
  expect(boxOf(w, 'session-A')!.items.map((i: any) => i.id)).toEqual([second.id])
  // La relecture suivante : plus aucune boîte ne porte la première, sa marque se libère ; la seconde reste à recopier.
  await settle(clock, 5)
  expect(coordEntries(w).filter(e => e.kind === 'copied')).toEqual([])
  const turn = await $.prompt.submit({ text: 'où en est-on ?', origin: { kind: 'composer' } } as any)
  expect(JSON.stringify(turn)).toMatch(/« À reprendre » \(1\)/)
})

// Rejeu de l'appel que dicte la description de setAside (citer l'entrée qui porte déjà le sujet) : le texte « R49: … »
// arrive tel quel au relevé du COO, qui le recopie en une entrée qui nomme R49 ; recopiée, la boîte s'en vide.
test('une mise de côté qui commence par l’id d’une entrée existante (« R49: … ») arrive telle quelle au COO, et sa recopie vide la boîte', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on, NO_ORIGIN)
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  expect(await declare($, 'R49: couvre aussi le signal de vie des workers')).not.toMatch(/refused|Nothing set aside/)
  const [item] = boxOf(w, 'session-A')!.items
  expect(item.text).toBe('R49: couvre aussi le signal de vie des workers')
  await $.tool.call({ tool: TOOL, set: [] } as any)
  await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
  const opening = await openCoo($, clock)
  expect(opening).toContain('"R49: couvre aussi le signal de vie des workers"')
  w.files[ROADMAP] = roadmapWith([`- [R2] à décider · 2026-11-02 · boîte ${item.id}, ticket 12 · R49: couvre aussi le signal de vie des workers`])
  await settle(clock, 5)
  expect(coordEntries(w)).toEqual([expect.objectContaining({ kind: 'copied', decl: item.id })])
  expect(boxOf(w, 'session-A')?.items ?? []).toEqual([])
})

test('une mission supprimée avant la recopie : la déclaration reste dans sa boîte, et dans le relevé du COO', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on, NO_ORIGIN)
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  await declare($, 'À garder')
  await settle(clock, 1)
  const runId = (w.mem[BOARD_KEY] as Board | undefined)?.activeId ?? JSON.parse(Object.entries(w.files).find(([p]) => isBoardFile(p))?.[1] ?? '{}').activeId
  // Une autre discussion supprime la mission : sa pierre tombale dans le fichier des missions.
  const board = (w.mem[BOARD_KEY] ?? JSON.parse(Object.entries(w.files).find(([p]) => isBoardFile(p))![1])) as Board
  const dropped = { ...board, runs: board.runs.filter(r => r.id !== runId), activeId: null, deleted: [{ id: runId, at: NOW + 1000 }] }
  w.mem[BOARD_KEY] = dropped
  for (const p of Object.keys(w.files)) if (isBoardFile(p)) w.files[p] = JSON.stringify(dropped)
  await settle(clock, 11)
  expect(boxOf(w, 'session-A')!.items).toEqual([expect.objectContaining({ text: 'À garder' })])
  const opening = await openCoo($, clock)
  expect(opening).toContain('"\\u00c0 garder"')
})

test('une mission close se relève une fois : ses comptes rendus et ses pistes non choisies au relevé, puis « gleaned » ; le premier relevé de l’existant se garde', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const closed: Run = { ...newRun('implement', NOW - 9000, 'Close'), status: 'done', finishedAt: NOW - 5000 }
  w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs: [closed] }
  await start($)
  const opening = await openCoo($, clock)
  expect(opening).toMatch(/First opening in this project: glean once/)
  expect(opening).toMatch(/Tidy-up task « relevé », computed by the dashboard from the files just read: closed mission « Close » \(mission id « [^»]+ »\) is not gleaned yet/)
  // Le COO ajoute ce qu'il a relevé, puis déclare l'entrée ajoutée et les entrées encore rattachées (aucune).
  w.files[ROADMAP] = roadmapWith(['- [R5] à décider · 2026-11-02 · mission « Close » · Une piste relevée'])
  const out = String(((await $.tool.call({ tool: TOOL, coordinate: { gleaned: [{ mission: closed.id, added: ['R5'], attached: [] }], gleanedExisting: true } } as any)) as any).result)
  expect(out).toMatch(/Gleaned: 1 mission/)
  expect(out).toMatch(/first gleaning .* is recorded/)
  expect(coordEntries(w)).toEqual([expect.objectContaining({ kind: 'gleaned', run: closed.id })])
  const turn = JSON.stringify(await $.prompt.submit({ text: 'et ?', origin: { kind: 'composer' } } as any))
  expect(turn).not.toMatch(/First opening in this project/)
  expect(turn).not.toMatch(/[Cc]losed mission « Close »/)
})

// Une mission n'est notée relevée que sur une déclaration prouvée. Invariant : « Une mission close n'est
// notée relevée que si chaque entrée que le COO dit avoir ajoutée est dans la feuille de route relue à l'instant, et que
// les entrées qu'il dit encore rattachées sont exactement celles que le fichier montre sûrement rattachées à elle ; une
// déclaration refusée ou remise n'écrit rien ; et les ids reçus n'entrent dans aucune commande ni aucun chemin. »
const gleanWorld = async ($: any, on: any) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const closed: Run = { ...newRun('implement', NOW - 9000, 'Close'), status: 'done', finishedAt: NOW - 5000 }
  w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs: [closed] }
  await start($)
  await openCoo($, clock)
  const glean = async (gleaned: unknown) => String(((await $.tool.call({ tool: TOOL, coordinate: { gleaned } } as any)) as any).result)
  return { w, closed, glean, clock }
}

test('relevé déclaré : l’ancienne forme (un id seul) est refusée, avec la nouvelle forme ; rien n’est noté', { timeoutMs: 30000 }, async ($, on) => {
  const { w, closed, glean } = await gleanWorld($, on)
  const out = await glean([closed.id])
  expect(out).toContain('the old form (a mission id alone) is no longer read')
  expect(out).toContain(GLEAN_FORM)
  expect(coordEntries(w).filter(e => e.kind === 'gleaned')).toEqual([])
})

test('relevé déclaré : une entrée ajoutée introuvable, ou des rattachées qui diffèrent, refusent et nomment l’écart ; rien n’est noté', { timeoutMs: 30000 }, async ($, on) => {
  const { w, closed, glean } = await gleanWorld($, on)
  w.files[ROADMAP] = roadmapWith(['- [R5] à décider · 2026-11-02 · mission « Close » · Une piste', '- [R6] rattachée à Close · 2026-11-02 · COO · En cours'])
  const missing = await glean([{ mission: closed.id, added: ['R9'], attached: ['R6'] }])
  expect(missing).toContain('R9 (not in « À reprendre »)')
  const differ = await glean([{ mission: closed.id, added: ['R5'], attached: [] }])
  expect(differ).toContain('attached to it in the file but not said: R6')
  expect(coordEntries(w).filter(e => e.kind === 'gleaned')).toEqual([])
})

test('relevé déclaré : feuille de route illisible à l’appel, refusé ; remis, tout juste, rien n’est noté', { timeoutMs: 30000 }, async ($, on) => {
  const { w, closed, glean } = await gleanWorld($, on)
  w.files[ROADMAP] = '# Feuille de route\n\n## À reprendre\n- pas une entrée\n'
  expect(await glean([{ mission: closed.id, added: [], attached: [] }])).toContain('the roadmap (or what the dashboard keeps of it) could not be read just now')
  w.files[ROADMAP] = roadmapWith(['- [R6] rattachée à Close · 2026-11-02 · COO · En cours'])
  const later = await glean([{ mission: closed.id, added: [], attached: ['R6'], postponed: true }])
  expect(later).toContain(`Postponed, nothing recorded: "${closed.id}"`)
  // Une remise envoyée à côté de « gleaned », hors de l'élément : refusée, rien n'est noté.
  const stray = String(((await $.tool.call({ tool: TOOL, coordinate: { gleaned: [{ mission: closed.id, added: [], attached: ['R6'] }], postponed: true } } as any)) as any).result)
  expect(stray).toContain('"postponed" sent next to "gleaned"')
  expect(coordEntries(w).filter(e => e.kind === 'gleaned')).toEqual([])
})

test('relevé déclaré : une entrée déjà là telle quelle avant la clôture (vue au relevé d’avant) est refusée comme ajoutée', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  // La feuille de route est vue à l'ouverture du COO, avant que la mission ne soit close.
  w.files[ROADMAP] = roadmapWith(['- [R5] à décider · 2026-11-02 · mission « Close » · Déjà là'])
  const closed: Run = { ...newRun('implement', NOW - 9000, 'Close'), status: 'done', finishedAt: NOW + 60_000 }
  w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs: [closed] }
  await start($)
  await openCoo($, clock)
  const out = String(((await $.tool.call({ tool: TOOL, coordinate: { gleaned: [{ mission: closed.id, added: ['R5'], attached: [] }] } } as any)) as any).result)
  expect(out).toContain('R5 (already there as it is before this mission closed)')
  expect(coordEntries(w).filter(e => e.kind === 'gleaned')).toEqual([])
})

test('relevé déclaré : les appels que dictent GLEAN_FORM et GLEAN_POSTPONED_FORM, rejoués tels quels, sont lus par le contrôle', { timeoutMs: 30000 }, async ($, on) => {
  const { w, closed, glean } = await gleanWorld($, on)
  w.files[ROADMAP] = roadmapWith(['- [R5] à décider · 2026-11-02 · mission « Close » · Une piste', '- [R6] rattachée à Close · 2026-11-02 · COO · En cours'])
  const fill = (form: string, added: string) => JSON.parse(form.replace('<mission id>', closed.id).replace('["<id of each entry you added>"]', added).replace('["<id of each entry still attached to this mission>"]', '["R6"]')).coordinate.gleaned
  // Cas limites : « added » vide (rien ajouté), remis ; puis la déclaration pleine, notée.
  expect(await glean(fill(GLEAN_POSTPONED_FORM, '[]'))).toContain('Postponed, nothing recorded')
  expect(await glean(fill(GLEAN_FORM, '["R5"]'))).toMatch(/Gleaned: 1 mission/)
  expect(coordEntries(w)).toEqual([expect.objectContaining({ kind: 'gleaned', run: closed.id })])
})

test('le relevé d’une mission close lit aussi le rapport de son compte rendu, quand il est gardé', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const closed: Run = { ...newRun('implement', NOW - 9000, 'Close'), status: 'done', finishedAt: NOW - 5000 }
  w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs: [closed] }
  // Le rapport est un fichier quand le mod sait où est ~/.claude (ses fichiers de flow-board s'écrivent alors sur le
  // disque) ; sans lui (`$.store`), le relevé ne peut pas le nommer.
  const tail = `flow-board/rapports/${relayFileSlug(closed.id)}.md`
  w.files[tail] = '# Compte rendu : Close'
  // La tâche de relevé ne se donne que sur une feuille de route lisible.
  w.files[ROADMAP] = roadmapWith([])
  await start($)
  const opening = await openCoo($, clock)
  const isOnDisk = Object.keys(w.files).some(p => p.startsWith('/') && p.includes('/flow-board/'))
  if (isOnDisk) expect(opening).toMatch(new RegExp(`its own report \\(« [^»]*/${tail.replace(/[.]/g, '\\.')} »\\)`))
  else expect(opening).not.toMatch(/its own report/)
})

test('« À reprendre » dans la vue : ses quatre boutons demandent la décision au Claude du COO, sans rien retirer', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  w.files[ROADMAP] = roadmapWith(['- [R1] à décider · 2026-11-02 · boîte aabc1234, ticket 3 · Revoir le délai'])
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await $.ui.mount({ plugin: PLUGIN, surface, ...PANE })
    await pane.press({ key: 'coo-page-pending' })
    // Les boutons d'une entrée sont dans l'entrée dépliée ; dépliée une fois, elle le reste au montage suivant.
    if (surface === 'terminal') await pane.press({ key: 'coo-pending-open-R1' })
    for (const key of ['coo-pending-launch-R1', 'coo-pending-attach-R1', 'coo-pending-later-R1', 'coo-pending-drop-R1']) expect(await pane.find({ key }), `${surface} ${key}`).toBeDefined()
    if (surface === 'terminal') expect(await pane.find({ type: 'Svg' })).toBeUndefined()
    await pane.unmount()
  }
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pane.press({ key: 'coo-page-pending' })
  await pane.press({ key: 'coo-pending-drop-R1' })
  await pane.unmount()
  await settle(clock, 1)
  expect(w.sent.at(-1)!.text).toMatch(/écarter la chose à reprendre R1\. Demande-moi d'abord ma raison/)
})

// Une entrée rattachée paraît après les entrées ouvertes, comptée dans le titre, avec son état et deux
// boutons seulement, qui envoient au COO les mêmes demandes que pour une entrée ouverte.
test('« À reprendre » dans la vue : une entrée rattachée paraît après les ouvertes, avec « Plus tard » et « Écarter » seulement', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  w.files[ROADMAP] = roadmapWith([
    '- [R2] rattachée à Mode auto · 2026-11-02 · COO · Relire le README',
    '- [R1] à décider · 2026-11-02 · boîte aabc1234, ticket 3 · Revoir le délai',
    '- [R3] lancée · 2026-11-02 · COO · Déjà lancée',
    '- [R4] écartée : doublon · 2026-11-02 · COO · Écartée',
    '- [R5] faite : Mode auto, ticket 03 · 2026-11-02 · COO · Faite',
  ])
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await $.ui.mount({ plugin: PLUGIN, surface, ...PANE })
    await pane.press({ key: 'coo-page-pending' })
    const tree = ((await pane.findAll({ type: 'Text' })) as any[]).map(t => String(t.props.text ?? t.text ?? '')).join('\n')
    // Depuis que la vue Coordination a six pages, « À reprendre » a son propre en-tête.
    expect(tree, surface).toMatch(/À reprendre · 2/)
    expect(tree.indexOf('Revoir le délai'), surface).toBeGreaterThan(-1)
    expect(tree.indexOf('Relire le README'), surface).toBeGreaterThan(tree.indexOf('Revoir le délai'))
    expect(tree, surface).toMatch(/R2 · rattachée à Mode auto/)
    for (const text of ['Déjà lancée', 'Écartée', 'Faite']) expect(tree.split('\n'), `${surface} ${text}`).not.toContain(text)
    expect(tree.split('\n'), surface).toContain('Relire le README')
    if (surface === 'terminal') await pane.press({ key: 'coo-pending-open-R2' })
    for (const key of ['coo-pending-later-R2', 'coo-pending-drop-R2']) expect(await pane.find({ key }), `${surface} ${key}`).toBeDefined()
    for (const key of ['coo-pending-launch-R2', 'coo-pending-attach-R2']) expect(await pane.find({ key }), `${surface} ${key}`).toBeUndefined()
    await pane.unmount()
  }
  for (const [key, re] of [['coo-pending-later-R2', /passe la chose à reprendre R2 au statut « plus tard », sans rien changer d'autre/], ['coo-pending-drop-R2', /écarter la chose à reprendre R2\. Demande-moi d'abord ma raison/]] as const) {
    const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
    await pane.press({ key: 'coo-page-pending' })
    await pane.press({ key })
    await pane.unmount()
    await settle(clock, 1)
    expect(w.sent.at(-1)!.text).toMatch(re)
  }
})

test('« À reprendre » dans la vue : une section qui n’a que des entrées rattachées se dessine', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  w.files[ROADMAP] = roadmapWith(['- [R2] rattachée à Mode auto · 2026-11-02 · COO · Relire le README'])
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pane.press({ key: 'coo-page-pending' })
  expect(await pane.find({ type: 'Text', text: /^À reprendre · 1$/ })).toBeDefined()
  await pane.press({ key: 'coo-pending-open-R2' })
  // La clé se compose à l'exécution : écrite d'un bloc derrière « key: », gitleaks la prend pour une clé d'API.
  expect(await pane.find({ key: ['coo-pending-later', 'R2'].join('-') })).toBeDefined()
  await pane.unmount()
})

test('« Supprimer » une mission dont le COO n’a pas relevé les comptes rendus le dit',{ timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const archived: Run = { ...newRun('implement', NOW - 9000, 'Ancienne'), status: 'done', finishedAt: NOW - 8000, archivedAt: NOW - 7000 }
  w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs: [archived] }
  // Un compte rendu de worker gardé à côté du relais (le mod le trouve dans le dossier du relais).
  w.reports.push(`${relayFileSlug(archived.id)}.s1.report.md`)
  await start($)
  await settle(clock, 1)
  const isDisk = Object.keys(w.files).some(isBoardFile) || w.listed.some(p => p.endsWith('/flow-board/relais'))
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await pane.press({ key: 'tab-history' })
  await pane.press({ key: 'archived-toggle' })
  await pane.press({ key: `drop-${archived.id}` })
  await settle(clock, 1)
  const shown = await pane.find({ type: 'Text', text: /1 compte rendu pas encore relevé par le COO/ })
  await pane.unmount()
  // Sans dossier de Claude, les comptes rendus vivent dans le stockage : rien à compter (la suite complète le voit).
  if (isDisk) expect(shown).toBeDefined()
  else expect(shown).toBeUndefined()
})

test('une boîte qui ne se lit plus (écriture coupée) : copiée telle quelle à côté, jamais supprimée, et la déclaration repart d’une boîte neuve ; le COO nomme la copie', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  await declare($, 'Avant la coupure')
  // L'écriture suivante a été coupée : la boîte ne se lit plus comme une boîte.
  const path = Object.keys(w.files).find(p => isBoxFile(p) && p.endsWith('.session-A.json'))
  const cut = '{"v":1,"root":"/proj","session":"session-A","items":[{"id":"aabc1234","text":"Avant la cou'
  if (path) w.files[path] = cut
  else w.mem[`a-reprendre:${ROOT}:session-A`] = cut
  const text = await declare($, 'Après la coupure')
  expect(text).toMatch(/Set aside for the COO's « À reprendre » list: 1/)
  expect(boxOf(w, 'session-A')!.items).toEqual([expect.objectContaining({ text: 'Après la coupure' })])
  // La copie de la boîte coupée, telle quelle, à côté.
  const kept = path ? Object.entries(w.files).filter(([p]) => p.includes('.session-A.json.illisible-')).map(([, t]) => t) : Object.entries(w.mem).filter(([k]) => k.includes(':illisible:')).map(([, v]) => v)
  expect(kept).toEqual([path ? cut : JSON.stringify(cut)])
  await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
  const opening = await openCoo($, clock)
  expect(opening).toMatch(/copy of an unreadable box, kept/)
})

test('déjà recopiée sous un autre texte : le relevé demande de corriger l’entrée, sans en ajouter une, et la boîte la garde', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on, NO_ORIGIN)
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  await declare($, 'Texte exact\nsur deux lignes')
  const [decl] = boxOf(w, 'session-A')!.items
  await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
  w.files[ROADMAP] = roadmapWith([`- [R3] à décider · 2026-11-02 · boîte ${decl.id}, ticket 12 · Texte résumé`])
  const opening = await openCoo($, clock)
  expect(opening).toMatch(/is already copied as entry « R3 », with another text: correct that entry's text to exactly "Texte exact \/ sur deux lignes"/)
  await settle(clock, 6)
  expect(boxOf(w, 'session-A')!.items.map((i: any) => i.id)).toEqual([decl.id])
  expect(coordEntries(w).filter(e => e.kind === 'copied')).toEqual([])
})

test('un worker, même dans son premier appel « delegate », ne déclare rien dans une boîte', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: NOW })
  const w = world(on)
  await start($)
  const text = String(((await $.tool.call({ tool: TOOL, delegate: 'mission-x', group: 'A', main: '[abc123]', setAside: [{ text: 'X' }] } as any)) as any).result)
  expect(text).toMatch(/a worker reports what it sets aside in its final report/)
  expect(boxOf(w, 'session-A')).toBeUndefined()
})

// Le relevé d'une mission de tri close : la section « Entrées triées » de son compte rendu ne se lit que s'il est
// validé (`isReportValidated`). Invariant (fixé par Mathis) : le COO ne change que l'état d'une entrée « À reprendre »
// rattachée à la mission qu'il relève ; elle ne passe à « faite : » que d'après le compte rendu validé de cette mission.
test('le relevé d’une mission close, en tête : « Entrées triées » seulement quand son compte rendu est validé ; un compte rendu illisible, nommé en une ligne sans tâche', () => {
  const roadmap = { where: 'poste' as const, path: ROADMAP, read: parseRoadmap(roadmapWith(['- [R5] à décider · 2026-11-02 · COO · Une piste'])), gone: [] }
  const statement = (g: CooGlean): string => statementText(withDueHead(cooStatement({ ...emptyBoard(ROOT, 'proj'), runs: [] }, { now: NOW, roadmap }), { boxes: [], isBoxesNow: true, toClose: [], toGlean: [{ ...g, closedAt: 1 }] }, ROOT))
  const line = (g: CooGlean): string => statement(g).split('\n').find(l => l.startsWith('Tidy-up task « relevé »'))!
  const base: CooGlean = { id: 'm1', title: 'Tri', reports: [], untaken: [] }
  const bare = line(base)
  expect(bare).toMatch(/^Tidy-up task « relevé », computed by the dashboard from the files just read: closed mission « Tri » \(mission id « m1 »\) is not gleaned yet\. First read, in the roadmap file/)
  // Le relevé seul : écrire les entrées « à décider », déclarer la mission relevée, puis le dire en une ligne ; jamais montrer d'abord.
  expect(bare).toContain('; glean it yourself, without showing anything first: before adding a thing, search the roadmap by words')
  expect(bare).toContain(`Then declare it, alone in its call: ${GLEAN_FORM}`)
  expect(bare).toContain(`send ${GLEAN_POSTPONED_FORM} instead`)
  expect(bare).not.toMatch(/show the user/)
  expect(bare).not.toMatch(/Entrées triées/)
  const report = '/h/.claude/flow-board/rapports/m1.md'
  const validated = line({ ...base, report, reportValidated: true, reportRound: '1.0.5' })
  expect(validated).toMatch(/Before sending « gleaned »: its own report is validated: also read its section « Entrées triées » \(absent or « Rien\. »: nothing changes; a file whose first line « <!-- flow-board report round … --> » does not carry the validated round « 1\.0\.5 » is not the validated version: nothing changes; write these states in this same turn, and not after a statement that no longer shows this mission closed with its report validated\) and update only the « À reprendre » entries attached to this mission that this line lists \(never another one\), as section « Les choses à reprendre » of your instructions says/)
  expect(validated).toMatch(/write « faite : … » for an entry said done; propose « écartée : <raison> » or « à décider » and write them only with the user's agreement; every « · » of a title or a reason put in a state written « - »\)/)
  expect(validated).toMatch(/declare it gleaned only once those states are written or refused by the user \(until then, declare it postponed, "postponed": true: nothing is recorded\), and tell the user which entries stay « rattachée à »\./)
  // Non validé (marque absente ou fausse), ou validé sans tour lisible : aucun état ne change, et les entrées encore rattachées se disent.
  for (const g of [{ reportValidated: false }, {}, { reportValidated: true }] as Partial<CooGlean>[]) {
    const open = line({ ...base, report, ...g })
    expect(open).toMatch(/Before sending « gleaned »: its own report is not validated \(or was reopened after its validation\): change no state of the roadmap from its section « Entrées triées », since a state « faite : » is written only from a validated report; tell the user which entries this line lists as attached to this mission stay so\./)
    expect(open).not.toMatch(/write « faite : … »/)
  }
  // Validé, mais le fichier ne se relit pas : pas de tâche, une ligne qui le nomme (la mission attend le relevé suivant).
  const unread = statement({ ...base, report, reportRound: '1.0.5', reportUnread: true })
  expect(unread).not.toMatch(/Tidy-up task/)
  expect(unread).toMatch(/Closed mission « Tri » \(mission id « m1 »\) is not gleaned yet, but its own report could not be read: change no state of the roadmap from it, and do not send « gleaned » for this mission yet: the next statement reads it again \(what you already showed or added from this mission stays as it is: do not add it again\)\./)
  // Validé, mais le fichier ne porte pas le tour validé : dit tel quel.
  const other = line({ ...base, report, reportRound: '1.0.5', reportOtherRound: true })
  expect(other).toMatch(/Before sending « gleaned »: its own report is validated, but its file does not carry the validated round \(rewritten since, or kept without it\): change no state of the roadmap from it/)
  expect(other).not.toMatch(/write « faite : … »|is not validated/)
  // Une autre mission du même titre : les entrées lues par le titre seul sont ambiguës, jamais changées.
  const shared = statementText(withDueHead(cooStatement({ ...emptyBoard(ROOT, 'proj'), runs: [] }, { now: NOW, roadmap: { ...roadmap, read: parseRoadmap(roadmapWith(['- [R6] rattachée à Tri · 2026-11-02 · COO · En cours'])) } }), { boxes: [], isBoxesNow: true, toClose: [], toGlean: [{ ...base, report, reportValidated: true, reportRound: '1.0.5', titleShared: true, closedAt: 1 }] }, ROOT))
  expect(shared).toMatch(/Entries « R6 » name this mission's title without a number that confirms it, and that title is also another mission's: change no state from these entries/)
})

// La validation se relit au relevé (`isReportValidated`), et le fichier du rapport doit porter le tour validé : validé, la
// section « Entrées triées » est donnée à lire ; marque absente, fausse, ou rapport rouvert puis fini autrement, rapport
// réécrit à un autre tour, ou titre partagé avec une autre mission : aucun état ne change.
test('le relevé d’une mission close relit la validation de son compte rendu : validé, rouvert, sans marque, marque fausse, réécrit, titre partagé', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const closedWith = (title: string, mark: 'validated' | 'reopened' | 'none' | 'broken'): Run => {
    const run = newRun('implement', NOW - 90_000, title)
    const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: NOW - 60_000 }
    const report = { ...run.phases[0]!, skill: 'compte-rendu', status: 'done' as const, startedAt: NOW - 50_000, finishedAt: NOW - 40_000, steps: [], items: [] }
    const mark_ = mark === 'validated' ? { reportValidatedAt: NOW - 40_000 } : mark === 'reopened' ? { reportValidatedAt: NOW - 45_000 } : mark === 'broken' ? { reportValidatedAt: 'x' } : {}
    return { ...run, phases: [done, report], cursor: 1, status: 'done', finishedAt: NOW - 30_000, ...mark_ } as Run
  }
  const valid = closedWith('Validé', 'validated')
  const rewritten = closedWith('Réécrit', 'validated')
  const twinA = closedWith('Tri · double', 'validated')
  const twinB = { ...closedWith('Tri - double', 'none'), status: 'active' as const, finishedAt: undefined }
  const runs = [valid, closedWith('Rouvert', 'reopened'), closedWith('Sans marque', 'none'), closedWith('Marque fausse', 'broken'), rewritten, twinA, twinB]
  w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs }
  const head = (round: string) => `<!-- flow-board report round ${round} -->\n# Compte rendu`
  for (const run of runs) w.files[`flow-board/rapports/${relayFileSlug(run.id)}.md`] = head(validatedRoundOf(valid)!)
  w.files[`flow-board/rapports/${relayFileSlug(rewritten.id)}.md`] = head('1.9.1')
  expect(validatedRoundOf(valid)).toMatch(/^1\.\d+\.\d+$/)
  // Le tour validé est celui que portait le rapport gardé pendant son tour (`reportRoundOf`, phase active, avant la validation).
  const during = { ...valid, status: 'active' as const, reportValidatedAt: undefined, phases: [valid.phases[0]!, { ...valid.phases[1]!, status: 'active' as const, finishedAt: undefined }] } as Run
  expect(reportRoundOf(during)).toBe(validatedRoundOf(valid))
  // Une feuille de route lisible : la tâche de relevé ne se donne que sur elle.
  w.files[ROADMAP] = roadmapWith([])
  await start($)
  // Une mission à la fois en tête, la plus anciennement close d'abord (ici, dans l'ordre du fichier) : chacune déclarée
  // relevée (rien ajouté, rien rattaché), la suivante vient au relevé suivant.
  const lines = new Map<string, string>()
  for (const run of runs.filter(r => r.status === 'done')) {
    const said = await openCoo($, clock)
    const line = said.split('\n').find(l => l.startsWith('Tidy-up task « relevé »')) ?? ''
    lines.set(run.title, line)
    expect(line, run.title).toContain(`(mission id « ${run.id} ») is not gleaned yet`)
    expect(String(((await $.tool.call({ tool: TOOL, coordinate: { gleaned: [{ mission: run.id, added: [], attached: [] }] } } as any)) as any).result), run.title).toMatch(/Gleaned: 1 mission/)
  }
  const after = await openCoo($, clock)
  for (const run of runs.filter(r => r.status === 'done')) expect(after, run.title).not.toContain(`(mission id « ${run.id} ») is not gleaned yet`)
  const lineOf = (title: string) => lines.get(title) ?? ''
  const isOnDisk = Object.keys(w.files).some(p => p.startsWith('/') && p.includes('/flow-board/'))
  if (!isOnDisk) {
    // Sans ~/.claude connu (`$.store`), le rapport n'est pas nommé : la tâche est celle d'avant, sans « Entrées triées ».
    for (const run of runs.filter(r => r.status === 'done')) expect(lineOf(run.title)).not.toMatch(/Entrées triées/)
    return
  }
  expect(lineOf('Validé')).toMatch(/its own report is validated: also read its section « Entrées triées »/)
  expect(lineOf('Réécrit')).toMatch(/its own report is validated, but its file does not carry the validated round/)
  expect(lineOf('Réécrit')).not.toMatch(/write « faite : … »/)
  for (const title of ['Rouvert', 'Sans marque', 'Marque fausse']) {
    expect(lineOf(title), title).toMatch(/its own report is not validated \(or was reopened after its validation\): change no state of the roadmap/)
    expect(lineOf(title), title).not.toMatch(/write « faite : … »/)
  }
  // Un titre partagé, la feuille de route lisible : le tableau de bord résout les entrées, aucune n'est sûrement à elle.
  expect(lineOf('Tri · double')).toMatch(/The « À reprendre » entries attached to this mission, as the dashboard reads them \([^)]*\): none\./)
})

// ─── La page « À reprendre » : une ligne par entrée, le détail au clic ─────

/** Les clés des lignes d'entrées « À reprendre » montrées, dans l'ordre (sans leurs lignes de détail). */
const entryKeys = async (pane: any): Promise<string[]> =>
  ((await pane.findAll({ type: 'Box' })) as any[]).map(b => String(b.props.key ?? b.key ?? '')).filter(k => /^coo-pending-R\d+$/.test(k))

/** Une entrée « à décider » de la feuille de route : son numéro et sa date (jour de novembre). */
const entry = (n: number, day: number, status = 'à décider') => `- [R${n}] ${status} · 2026-11-${String(day).padStart(2, '0')} · boîte aabc1234, ticket ${n} · Chose à reprendre numéro ${n}`

/** La clé d'un élément d'une entrée « À reprendre » (`pendingKey('launch', 'R1')` : « coo-pending-launch-R1 »), construite plutôt qu'écrite en littéral, que gitleaks prenait pour une clé d'API. */
const pendingKey = (...parts: string[]): string => ['coo-pending', ...parts].join('-')

const pendingPage = async ($: any, on: any, lines: string[]) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  w.files[ROADMAP] = roadmapWith(lines)
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pane.press({ key: 'coo-page-pending' })
  return { clock, w, pane }
}

test('« À reprendre » : les plus récentes d’abord (date, puis numéro), 20 décrites, « ▸ tout voir (N) » puis « ▾ réduire »', { timeoutMs: 30000 }, async ($, on) => {
  // 23 entrées : R1 à R23, deux par jour sauf la dernière ; R5 plus récente que son numéro ne le dit.
  const lines = Array.from({ length: 23 }, (_, i) => entry(i + 1, i === 4 ? 28 : 1 + Math.floor(i / 2)))
  const { pane } = await pendingPage($, on, lines)
  const shown = await entryKeys(pane)
  expect(shown).toHaveLength(20)
  expect(shown.slice(0, 4)).toEqual(['coo-pending-R5', 'coo-pending-R23', 'coo-pending-R22', 'coo-pending-R21'])
  const all = await pane.find({ key: 'coo-pendings-all' })
  expect(String(all?.props.label).replace(/\s/g, ' ')).toBe('▸ tout voir (3)')
  expect(all?.props.plain).toBe(true)
  await pane.press({ key: 'coo-pendings-all' })
  expect(await entryKeys(pane)).toHaveLength(23)
  expect(String((await pane.find({ key: 'coo-pendings-all' }))?.props.label).replace(/\s/g, ' ')).toBe('▾ réduire')
  await pane.press({ key: 'coo-pendings-all' })
  expect(await entryKeys(pane)).toHaveLength(20)
  await pane.unmount()
})

test('« À reprendre » : ligne repliée puis dépliée (texte complet, provenance, quatre boutons, « ▶ Lancer » coloré), une seule entrée dépliée à la fois', { timeoutMs: 30000 }, async ($, on) => {
  const long = `${'Un texte très long '.repeat(6)}qui se termine ici`
  const { pane } = await pendingPage($, on, [`- [R1] à décider · 2026-11-02 · boîte aabc1234, ticket 3 · ${long}`, entry(2, 3)])
  const head = `${long.slice(0, 80)}…`
  expect(await pane.find({ type: 'Text', text: head }), 'head').toBeDefined()
  expect(await pane.find({ type: 'Text', text: 'R1 · 02/11' }), 'dim').toBeDefined()
  expect(String((await pane.find({ key: 'coo-pending-open-R1' }))?.props.label)).toBe('▸')
  expect(await pane.find({ key: pendingKey('launch', 'R1') })).toBeUndefined()
  await pane.press({ key: 'coo-pending-open-R1' })
  expect(String((await pane.find({ key: 'coo-pending-open-R1' }))?.props.label)).toBe('▾')
  expect(await pane.find({ type: 'Text', text: long }), 'long').toBeDefined()
  expect(await pane.find({ type: 'Text', text: 'boîte aabc1234, ticket 3' }), 'from').toBeDefined()
  for (const key of ['coo-pending-launch-R1', 'coo-pending-attach-R1', 'coo-pending-later-R1', 'coo-pending-drop-R1']) expect(await pane.find({ key }), key).toBeDefined()
  expect((await pane.find({ key: pendingKey('launch', 'R1') }))?.props.variant).toBe('primary')
  // Déplier R2 replie R1.
  await pane.press({ key: 'coo-pending-open-R2' })
  expect(await pane.find({ key: pendingKey('launch', 'R1') })).toBeUndefined()
  expect(await pane.find({ key: pendingKey('launch', 'R2') })).toBeDefined()
  await pane.unmount()
})

test('« À reprendre » : une entrée dépliée qui quitte la liste ne laisse rien d’ouvert', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, pane } = await pendingPage($, on, [entry(1, 2), entry(2, 3)])
  await pane.press({ key: 'coo-pending-open-R1' })
  expect(await pane.find({ key: 'coo-pending-R1-text' })).toBeDefined()
  await pane.unmount()
  // Le COO écarte R1 : la feuille de route relue ne l'a plus parmi les ouvertes.
  w.files[ROADMAP] = roadmapWith([entry(1, 2, 'écartée : doublon'), entry(2, 3)])
  await settle(clock, 6)
  const again = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await again.find({ key: 'coo-pending-R1' })).toBeUndefined()
  expect(((await again.findAll({ type: 'Box' })) as any[]).some(b => /-text$|-from$/.test(String(b.props.key ?? b.key ?? '')))).toBe(false)
  expect(await again.find({ key: pendingKey('launch', 'R2') })).toBeUndefined()
  await again.unmount()
})

test('« À reprendre » : le bloc « Plus tard · N » est replié ; « ▸ voir les N » déplie ses entrées, sans le bouton « Plus tard »', { timeoutMs: 30000 }, async ($, on) => {
  const { pane } = await pendingPage($, on, [entry(1, 2), entry(2, 3, 'plus tard'), entry(3, 4, 'plus tard')])
  expect(await pane.find({ type: 'Text', text: /^À reprendre · 1$/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^Plus tard · 2$/ })).toBeDefined()
  expect(await pane.find({ key: 'coo-pending-R2' })).toBeUndefined()
  const toggle = await pane.find({ key: 'coo-later-open' })
  expect(String(toggle?.props.label).replace(/\s/g, ' ')).toBe('▸ voir les 2')
  expect(toggle?.props.plain).toBe(true)
  await pane.press({ key: 'coo-later-open' })
  expect(await entryKeys(pane)).toEqual(['coo-pending-R1', 'coo-pending-R3', 'coo-pending-R2'])
  await pane.press({ key: 'coo-pending-open-R3' })
  for (const key of ['coo-pending-launch-R3', 'coo-pending-attach-R3', 'coo-pending-drop-R3']) expect(await pane.find({ key }), key).toBeDefined()
  expect(await pane.find({ key: pendingKey('later', 'R3') })).toBeUndefined()
  await pane.unmount()
})

test('« À reprendre » : déplier une entrée, tout voir et voir les « plus tard » marchent pendant un tour de Claude ; les boutons de l’entrée gardent leur garde', { timeoutMs: 30000 }, async ($, on) => {
  on('turn.start', (_$: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  const lines = [...Array.from({ length: 21 }, (_, i) => entry(i + 1, 1 + Math.floor(i / 2))), entry(30, 25, 'plus tard')]
  const { w, pane } = await pendingPage($, on, lines)
  await $.turn.start({ turnId: 't1', text: 'un tour' } as any)
  await pane.press({ key: 'coo-pending-open-R21' })
  expect(await pane.find({ key: 'coo-pending-drop-R21' })).toBeDefined()
  await pane.press({ key: 'coo-pendings-all' })
  expect(await entryKeys(pane)).toHaveLength(21)
  await pane.press({ key: 'coo-later-open' })
  expect(await pane.find({ key: pendingKey('R30') })).toBeDefined()
  // Un bouton d'action, lui, attend la fin du tour : rien n'est demandé au COO.
  const before = w.sent.length
  await pane.press({ key: 'coo-pending-drop-R21' })
  expect(w.sent.length).toBe(before)
  await pane.unmount()
})

test('« À reprendre » : une entrée dépliée dont le statut change (passée « plus tard ») revient repliée dans son nouveau bloc', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, pane } = await pendingPage($, on, [entry(1, 2), entry(2, 3)])
  await pane.press({ key: 'coo-pending-open-R1' })
  expect(await pane.find({ key: 'coo-pending-R1-text' })).toBeDefined()
  await pane.unmount()
  // Le COO passe R1 à « plus tard » : la feuille de route relue la range dans le bloc « Plus tard ».
  w.files[ROADMAP] = roadmapWith([entry(1, 2, 'plus tard'), entry(2, 3)])
  await settle(clock, 6)
  const again = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await again.press({ key: 'coo-later-open' })
  expect(await again.find({ key: 'coo-pending-R1' })).toBeDefined()
  expect(String((await again.find({ key: 'coo-pending-open-R1' }))?.props.label)).toBe('▸')
  expect(await again.find({ key: 'coo-pending-R1-text' })).toBeUndefined()
  await again.unmount()
})

// La tâche de relevé en tête du relevé, de bout en bout : les ids qu'elle donne, déclarés tels quels, sont acceptés ; la
// liste des missions à relever n'est plus coupée à 10.
test('relevé en tête : les entrées que la tâche nomme, déclarées telles quelles, notent la mission relevée, même au titre partagé et sans compte rendu propre', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const closed: Run = { ...newRun('implement', NOW - 9000, 'Close'), status: 'done', finishedAt: NOW - 5000 }
  // Une autre mission du même titre : « rattachée à Close » ne dit plus laquelle (douteuse), R7 numérotée ne l'est pas.
  const twin: Run = { ...newRun('implement', NOW - 9000, 'Close'), status: 'active' }
  w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs: [closed, twin] }
  w.files[ROADMAP] = roadmapWith(['- [R5] à décider · 2026-11-02 · mission « Close » · Une piste', '- [R6] rattachée à Close · 2026-11-02 · COO · En cours'])
  await start($)
  const opening = await openCoo($, clock)
  const task = opening.split('\n').find(l => l.startsWith('Tidy-up task « relevé »')) ?? ''
  expect(task).toContain('found by the dashboard: « R5 »')
  expect(task).toMatch(/as the dashboard reads them \(« rattachée à <its title> »\): none\. Entries « R6 » name this mission's title without a number that confirms it/)
  // Ce que la tâche dit, déclaré tel quel : rien ajouté, aucune entrée sûrement rattachée.
  const out = String(((await $.tool.call({ tool: TOOL, coordinate: { gleaned: [{ mission: closed.id, added: [], attached: [] }] } } as any)) as any).result)
  expect(out).toMatch(/Gleaned: 1 mission/)
  expect(await openCoo($, clock)).not.toMatch(/Tidy-up task « relevé »/)
})

test('relevé en tête : douze missions closes à relever, une en tête et les onze autres comptées, sans coupe à 10', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const runs = Array.from({ length: 12 }, (_, i) => ({ ...newRun('implement', NOW - 9000, `Close ${i}`), status: 'done', finishedAt: NOW - 5000 + i }) as Run)
  w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs }
  w.files[ROADMAP] = roadmapWith([])
  await start($)
  const opening = await openCoo($, clock)
  expect(opening).toMatch(/Tidy-up task « relevé », computed by the dashboard from the files just read: closed mission « Close 0 »/)
  expect(opening).toContain('Then due, in later statements: 11 closed mission(s) to glean.')
})

// La tâche en tête jugée à la fin du tour du COO, sur une relecture fraîche ; les choses remises ; le bloc « Projet ».
// Invariant : « Une tâche n'est jamais dite faite sans une relecture réussie, à l'instant, de ce qui la prouve ; une
// chose remise n'écrit aucune trace et reste due ; et ce jugement n'envoie aucun message et n'écrit rien de plus que ce
// que la surveillance des boîtes écrit déjà aujourd'hui (la marque « recopiée » d'une déclaration). »
const tidyLine = async ($: any): Promise<string | null> => {
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  const row = await pane.find({ key: 'coo-tidy-up' })
  const text = row ? JSON.stringify(row) : null
  await pane.unmount()
  return text
}

/** Une mission au rapport validé, en pause : elle attend sa livraison, et la carte de livraison est là. */
const readyToDeliver = (): Run => {
  const run = newRun('implement', NOW - 9000, 'À livrer')
  const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: NOW - 8000 }
  const report = { ...done, skill: 'compte-rendu', startedAt: NOW - 7000, finishedAt: NOW - 6000, steps: [], items: [] }
  return { ...run, phases: [done, report], cursor: 1, status: 'paused', reportValidatedAt: NOW - 6000 } as Run
}

for (const isReady of [false, true])
  test(`la fin du tour arrive avant le tick${isReady ? ', un rapport validé qui attend sa livraison' : ''} : la recopie vue dans la feuille de route juge les boîtes faites, sans rien écrire ni envoyer`, { timeoutMs: 30000 }, async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    const w = world(on, NO_ORIGIN)
    on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))
    if (isReady) w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs: [readyToDeliver()] }
    await start($)
    await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
    await declare($, 'Première')
    const [first] = boxOf(w, 'session-A')!.items
    await $.tool.call({ tool: TOOL, set: [] } as any)
    await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
    w.files[ROADMAP] = roadmapWith([])
    const opening = await openCoo($, clock)
    expect(opening).toMatch(/Tidy-up task « boîtes »/)
    expect(opening.includes('- Delivery by hand for « À livrer »')).toBe(isReady)
    expect(await tidyLine($)).toMatch(/Rangement : 1 à faire/)
    // Le Claude du COO recopie la déclaration, et son tour finit avant toute surveillance des boîtes.
    w.files[ROADMAP] = roadmapWith([`- [R1] à décider · 2026-11-02 · boîte ${first.id}, ticket 12 · Première`])
    const sent = w.sent.length
    await $.turn.complete({ answer: 'Recopiée.', durationMs: 10, isAborted: false, turnId: 't-1', reason: 'answer' })
    // Jugée faite d'après la relecture : le bloc « Projet » n'a plus de rangement ; aucune marque écrite, aucun message envoyé.
    expect(await tidyLine($)).toBeNull()
    expect(coordEntries(w).filter(e => e.kind === 'copied')).toEqual([])
    expect(w.sent.length).toBe(sent)
  })

// Les déclarations des managers ne sont dues sans attendre que quand git a dit que le projet n'a pas de dépôt distant :
// présence pas encore lue, elles attendent, comme dans un projet qui peut livrer.
for (const [name, git, isDueNow, card, isReady] of [
  ['« distant »', REMOTE, false, 'Delivery ready'],
  ['« sans distant »', NO_ORIGIN, true, 'Delivery by hand'],
  ['« sans git »', OUTSIDE, true, 'No delivery'],
  ['« pas lu »', SILENT, false, 'Delivery ready'],
].flatMap(row => [[...row, false], [...row, true]]) as [string, Git, boolean, string, boolean][])
  test(`déclarations des managers, ${name}${isReady ? ', un rapport validé qui attend sa livraison' : ''} : ${isDueNow ? 'dues sans attendre' : 'elles attendent la livraison'}, au relevé, dans la vue et au jugement de fin de tour`, { timeoutMs: 30000 }, async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    const w = world(on, git)
    on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))
    // Une mission close à relever, due dans les quatre cas : la tête, la vue et le jugement ont toujours une tâche.
    const closed: Run = { ...newRun('implement', NOW - 9000, 'Close'), status: 'done', finishedAt: NOW - 5000 }
    // Un rapport validé qui attend sa livraison ne change rien de ce qui est dû, ni de la tête.
    w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs: isReady ? [readyToDeliver(), closed] : [closed] }
    w.files[ROADMAP] = roadmapWith([])
    await start($)
    await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
    await declare($, 'Première')
    await $.tool.call({ tool: TOOL, set: [] } as any)
    await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
    const opening = await openCoo($, clock)
    expect(opening.includes(`- ${card} for « À livrer »`)).toBe(isReady)
    expect(opening).toMatch(isDueNow ? /Tidy-up task « boîtes »/ : /Tidy-up task « relevé »/)
    expect(opening.includes('1 declaration(s) wait for the delivery.')).toBe(!isDueNow)
    const count = isDueNow ? /Rangement : 2 à faire/ : /Rangement : 1 à faire/
    await settle(clock, 6)
    expect(await tidyLine($)).toMatch(count)
    // Le jugement de fin de tour relit et compte de même : son compte se montre, plus récent que celui de la veille.
    await clock.advance(10)
    await $.turn.complete({ answer: 'Plus tard.', durationMs: 10, isAborted: false, turnId: 't-1', reason: 'answer' })
    expect(await tidyLine($)).toMatch(count)
    // Ouvert par un bouton : aucune tâche en tête, le compte de celles qui attendent la livraison toujours dit.
    await $.prompt.submit({ text: '/flow-board:coo', origin: { kind: 'plugin', name: PLUGIN }, command: { name: COO, args: '' } } as any)
    const byButton = await openCoo($, clock)
    expect(byButton).not.toMatch(/Tidy-up task/)
    expect(byButton.includes('1 declaration(s) wait for the delivery.')).toBe(!isDueNow)
  })

// Un projet sans dépôt distant qui a déclaré livrer compte comme un projet qui peut livrer. Invariant : « Les déclarations
// des managers ne sont dues sans attendre que quand la mesure a lu « sans git », ou « sans distant » avec une déclaration lue
// décochée, jamais réglée, hors forme ou sans endroit ; une mesure pas lue ou une déclaration dont la lecture a raté les fait
// attendre, jamais l'inverse. »
const CASE = noRemotePath('/h/.claude', ROOT)
const caseText = (isOn: boolean): string => JSON.stringify({ v: 1, root: ROOT, on: isOn, at: NOW - 60_000 })

/** Le COO à ouvrir dans un dépôt où git répond `git`, la case réglée par ce texte, une mission close à relever et une déclaration à recopier. */
const declaredWorld = async ($: any, on: any, git: Git, { text, isHomeless }: { text?: string; isHomeless?: true } = {}) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on, git)
  if (isHomeless) w.env.home = undefined
  on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))
  if (text !== undefined) w.files[CASE] = text
  const closed: Run = { ...newRun('implement', NOW - 9000, 'Close'), status: 'done', finishedAt: NOW - 5000 }
  w.mem[BOARD_KEY] = { ...emptyBoard(ROOT, 'proj'), deleted: [], runs: [closed] }
  w.files[ROADMAP] = roadmapWith([])
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  await declare($, 'Première')
  await $.tool.call({ tool: TOOL, set: [] } as any)
  await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
  return { w, clock }
}

for (const [name, git, set, isDueNow] of [
  ['« distant », case cochée', REMOTE, { text: caseText(true) }, false],
  ['« pas lu », case décochée', SILENT, { text: caseText(false) }, false],
  ['« sans distant », case cochée', NO_ORIGIN, { text: caseText(true) }, false],
  ['« sans distant », case décochée', NO_ORIGIN, { text: caseText(false) }, true],
  ['« sans distant », case jamais réglée', NO_ORIGIN, {}, true],
  ['« sans distant », déclaration hors forme', NO_ORIGIN, { text: '{ coupé' }, true],
  ['« sans distant », déclaration sans endroit', NO_ORIGIN, { text: caseText(true), isHomeless: true }, true],
  ['« sans distant », lecture de la déclaration ratée', NO_ORIGIN, { text: caseText(false), isBroken: true }, false],
  ['« sans git », case cochée', OUTSIDE, { text: caseText(true) }, true],
] as [string, Git, { text?: string; isHomeless?: true; isBroken?: true }, boolean][])
  test(`déclarations des managers, ${name} : ${isDueNow ? 'dues sans attendre' : 'elles attendent la livraison'}, au relevé, dans la vue et au jugement de fin de tour`, { timeoutMs: 30000 }, async ($, on) => {
    const { w, clock } = await declaredWorld($, on, git, set)
    if (set.isBroken) w.fault.path = CASE
    const opening = await openCoo($, clock)
    expect(opening).toMatch(isDueNow ? /Tidy-up task « boîtes »/ : /Tidy-up task « relevé »/)
    expect(opening.includes('1 declaration(s) wait for the delivery.')).toBe(!isDueNow)
    const count = isDueNow ? /Rangement : 2 à faire/ : /Rangement : 1 à faire/
    await settle(clock, 6)
    expect(await tidyLine($)).toMatch(count)
    // Le jugement de fin de tour relit et compte de même : son compte se montre, plus récent que celui de la veille.
    await clock.advance(10)
    await $.turn.complete({ answer: 'Plus tard.', durationMs: 10, isAborted: false, turnId: 't-1', reason: 'answer' })
    expect(await tidyLine($)).toMatch(count)
    // La déclaration n'est lue que quand la mesure dit « sans distant » (et a un endroit où se lire).
    expect(w.readPaths.includes(CASE)).toBe(git === NO_ORIGIN && !set.isHomeless)
  })

test('la case cochée puis décochée : la réponse change au relevé suivant, à la vue et au jugement, sans relancer la discussion', { timeoutMs: 30000 }, async ($, on) => {
  const { w, clock } = await declaredWorld($, on, NO_ORIGIN)
  expect(await openCoo($, clock)).toMatch(/Tidy-up task « boîtes »/)
  await settle(clock, 6)
  expect(await tidyLine($)).toMatch(/Rangement : 2 à faire/)
  w.files[CASE] = caseText(true)
  await clock.advance(10)
  await $.turn.complete({ answer: 'Plus tard.', durationMs: 10, isAborted: false, turnId: 't-1', reason: 'answer' })
  expect(await tidyLine($)).toMatch(/Rangement : 1 à faire/)
  expect(await openCoo($, clock)).toContain('1 declaration(s) wait for the delivery.')
  w.files[CASE] = caseText(false)
  expect(await openCoo($, clock)).toMatch(/Tidy-up task « boîtes »/)
  await settle(clock, 6)
  expect(await tidyLine($)).toMatch(/Rangement : 2 à faire/)
})

test('un clic sur la case « Livrer sans dépôt distant » juste après une fin de tour : la vue ouverte montre aussitôt le nouveau compte', { timeoutMs: 30000 }, async ($, on) => {
  const { clock } = await declaredWorld($, on, NO_ORIGIN)
  await openCoo($, clock)
  await settle(clock, 6)
  await clock.advance(10)
  await $.turn.complete({ answer: 'Plus tard.', durationMs: 10, isAborted: false, turnId: 't-1', reason: 'answer' })
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(JSON.stringify(await pane.find({ key: 'coo-tidy-up' }))).toMatch(/Rangement : 2 à faire/)
  await pane.press({ key: 'coo-page-settings' })
  await pane.press({ key: 'coo-no-remote-tick' })
  await pane.press({ key: 'coo-page-overview' })
  expect(JSON.stringify(await pane.find({ key: 'coo-tidy-up' }))).toMatch(/Rangement : 1 à faire/)
  await pane.unmount()
})

test('un clic sur la case « Livrer sans dépôt distant » après un tour qui a relevé la mission close : la tâche finie ne revient pas à l’écran', { timeoutMs: 30000 }, async ($, on) => {
  const { w, clock } = await declaredWorld($, on, NO_ORIGIN, { text: caseText(false) })
  await openCoo($, clock)
  await settle(clock, 6)
  expect(await tidyLine($)).toMatch(/Rangement : 2 à faire/)
  const closed = (w.mem[BOARD_KEY] as Board).runs.find(r => r.title === 'Close')!
  await $.tool.call({ tool: TOOL, coordinate: { gleaned: [{ mission: closed.id, added: [], attached: [] }] } } as any)
  await clock.advance(10)
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: 't-1', reason: 'answer' })
  expect(await tidyLine($)).toMatch(/Rangement : 1 à faire/)
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pane.press({ key: 'coo-page-settings' })
  await pane.press({ key: 'coo-no-remote-tick' })
  await pane.press({ key: 'coo-page-overview' })
  // La mission est relevée et la déclaration attend maintenant la livraison : plus rien n'est dû.
  expect(await pane.find({ key: 'coo-tidy-up' })).toBeUndefined()
  await pane.unmount()
})

test('projet déclaré : l’étape « rangement » de sa livraison donne les déclarations qui attendaient', { timeoutMs: 30000 }, async ($, on) => {
  const { w, clock } = await declaredWorld($, on, NO_ORIGIN, { text: caseText(true) })
  // Avant la livraison : elles attendent.
  expect(await openCoo($, clock)).toContain('1 declaration(s) wait for the delivery.')
  w.mem[`coo-delivery:${ROOT}`] = {
    v: 2,
    isNoRemote: true,
    id: 'd1',
    missions: [{ id: 'mission-b', title: 'Mission de B', validatedAt: NOW - 40_000 }],
    steps: [...['version', 'push', 'project'].map(key => ({ key, status: 'done' })), { key: 'rangement', status: 'todo' }],
    startedAt: NOW - 9000,
  }
  await settle(clock, 6)
  const from = w.sent.length
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pane.press({ key: 'coo-deliver-resume' })
  await pane.unmount()
  await settle(clock, 6)
  const [first] = w.sent.slice(from)
  expect(first!.text).toMatch(/^Tidy-up task « boîtes »/)
  expect(first!.text).toContain('from « ticket 12 », status « à décider »')
})

test('un `origin` ajouté ou retiré chez le COO : la vue ouverte se redessine à la veille suivante', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  const g = fakeGit(on, REMOTE, ROOT)
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  await declare($, 'Première')
  await $.tool.call({ tool: TOOL, set: [] } as any)
  await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
  w.files[ROADMAP] = roadmapWith([])
  await openCoo($, clock)
  await settle(clock, 6)
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  expect(await pane.find({ key: 'coo-tidy-up' })).toBeUndefined()
  g.git = NO_ORIGIN
  await settle(clock, 6)
  expect(JSON.stringify(await pane.find({ key: 'coo-tidy-up' }))).toMatch(/Rangement : 1 à faire/)
  g.git = REMOTE
  await settle(clock, 6)
  expect(await pane.find({ key: 'coo-tidy-up' })).toBeUndefined()
  await pane.unmount()
})

test('la fin du tour, la recopie pas faite : la tâche reste en tête du relevé suivant, rien n’est envoyé', { timeoutMs: 30000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on, NO_ORIGIN)
  on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ma mission' } } as any)
  await declare($, 'Première')
  await $.tool.call({ tool: TOOL, set: [] } as any)
  await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
  w.files[ROADMAP] = roadmapWith([])
  await openCoo($, clock)
  const sent = w.sent.length
  await $.turn.complete({ answer: 'Plus tard.', durationMs: 10, isAborted: false, turnId: 't-1', reason: 'answer' })
  expect(w.sent.length).toBe(sent)
  expect(await tidyLine($)).toMatch(/Rangement : 1 à faire/)
  expect(await openCoo($, clock)).toMatch(/Tidy-up task « boîtes »/)
})

test('un relevé remis quitte la tête, se nomme, et le bloc « Projet » dit « attend ta réponse » ; le message de la personne le redonne', { timeoutMs: 30000 }, async ($, on) => {
  const { w, closed, glean, clock } = await gleanWorld($, on)
  w.files[ROADMAP] = roadmapWith(['- [R6] rattachée à Close · 2026-11-02 · COO · En cours'])
  expect(await openCoo($, clock)).toMatch(/Tidy-up task « relevé »/)
  expect(await glean([{ mission: closed.id, added: [], attached: ['R6'], postponed: true }])).toContain('Postponed, nothing recorded')
  const later = await openCoo($, clock)
  expect(later).not.toMatch(/Tidy-up task « relevé »/)
  expect(later).toMatch(/Postponed by you, still due and not given at the head \(1\): closed mission « Close »/)
  expect(await tidyLine($)).toMatch(/Rangement : 1 à faire.*attend ta réponse/)
  expect(coordEntries(w).filter(e => e.kind === 'gleaned')).toEqual([])
  const turn = JSON.stringify(await $.prompt.submit({ text: 'oui pour R6', origin: { kind: 'composer' } } as any))
  expect(turn).toMatch(/Tidy-up task « relev/)
})
