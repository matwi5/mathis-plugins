// La section « Livraison » de la page « Réglages » de la vue Coordination et le clic de sa case « Livrer sans dépôt
// distant ». Invariant : « La déclaration « Livrer sans dépôt distant » d'un projet n'est écrite que par le clic de sa case,
// dans la discussion qui tient le siège du COO ; absente, illisible ou mal lue, elle vaut décochée ; son fichier n'est jamais
// effacé ni réécrit vide, et un texte hors forme est mis de côté avant d'être remplacé. » La section ne paraît que quand la
// mesure a dit « sans distant ». Le faux moteur part de celui de `tests/mode-par-defaut-reglages.test.ts`.

import { expect, mock, test } from 'claude-code/testing'

import { C } from '../hooks/catalog.ts'
import { cooStatement, type CooStatement } from '../hooks/coo.ts'
import { coordinationRows, type CooRow } from '../hooks/coo-view.tsx'
import { defaultModePath } from '../hooks/default-mode-store.ts'
import { emptyBoard } from '../hooks/model.ts'
import { fakeGit, NO_ORIGIN, OUTSIDE, REMOTE, SILENT, type Git } from './faux-git.ts'
import { settle } from './horloge.ts'

const NOW = 150_000_000
const TICK = 'coo-no-remote-tick'
const TITLE = 'Livraison'
const LABEL = 'Livrer sans dépôt distant'
const PHRASE = "Cochée : « ▶ Livrer » suit le déroulé que donne le CLAUDE.md du projet. Le dossier de travail n'est jamais relié ni poussé d'office."
const UNREAD = 'Réglage illisible : livraison sans dépôt distant décochée.'
const STAYS_OFF = 'Réglage non enregistré : la case « Livrer sans dépôt distant » reste décochée.'
const STAYS_ON = 'Réglage non enregistré : la case « Livrer sans dépôt distant » reste cochée.'

// Les lignes, d'après l'état posé par la vue.

const rowsOf = (state?: string): CooRow[] => {
  const s = { ...cooStatement(emptyBoard('', 'p'), { now: NOW }), ...(state === undefined ? {} : { noRemote: state }) } as CooStatement
  return coordinationRows(s, { page: 'settings' }, 'off').filter(r => r.key.startsWith('coo-no-remote'))
}
const textOf = (r: CooRow | undefined): string => (r?.parts ?? []).map(p => p.text.replace(/\u00a0/g, ' ')).join(' ')

test('les lignes : titre, case, phrase grise ; seule la valeur lue « cochée » coche la case, et son geste dit l’état visé', () => {
  for (const [state, label, act] of [['never', '☐', 'no-remote-on'], ['off', '☐', 'no-remote-on'], ['nowhere', '☐', 'no-remote-on'], ['on', '☑', 'no-remote-off']] as const) {
    const own = rowsOf(state)
    expect(own.map(textOf)).toEqual([TITLE, LABEL, PHRASE])
    expect(own[0]!.parts?.[0]?.bold).toBe(true)
    expect(own[2]!.parts?.[0]?.dim).toBe(true)
    expect(own[1]!.actions?.map(a => [a.key, a.label, a.act.kind])).toEqual([[TICK, label, act]])
    expect(own.every(r => r.frame?.color === C.gray)).toBe(true)
  }
})

test('illisible, hors forme ou lecture ratée : case décochée, ligne et rectangle ambre', () => {
  for (const state of ['unread-form', 'unread-read']) {
    const own = rowsOf(state)
    expect(own.map(textOf)).toEqual([TITLE, LABEL, PHRASE, `⚠ ${UNREAD}`])
    expect(own[3]!.parts?.every(p => p.color === C.amber)).toBe(true)
    expect(own[1]!.actions?.[0]?.label).toBe('☐')
    expect(own.every(r => r.frame?.color === C.amber)).toBe(true)
  }
})

test('un relevé sans l’état ne rend pas la section', () => {
  expect(rowsOf('never')).toHaveLength(3)
  expect(rowsOf()).toEqual([])
})

// Le panneau monté : la mesure par un faux git, le fichier par un disque en mémoire.

const PLUGIN = 'flow-board'
const COO = 'flow-board:coo'
const ROOT = '/proj'
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 120 }, view: {} },
} as const
// Le chemin attendu, dérivé de celui du réglage voisin : ce fichier se lance aussi contre un code qui n'a pas la case.
const CASE_PATH = defaultModePath('/h/.claude', ROOT).replace(/\.mode-par-defaut\.json$/, '.livraison-sans-distant.json')
const isBoardFile = (path: string): boolean => path.includes('/flow-board/parcours/')
const SEAT_LOST = '◆ Cette discussion ne tient plus le siège du COO : rien n’est fait.'

/** Le moteur sous le plugin, dans le projet /proj : disque en mémoire (`files`), toasts, pannes du fichier de la case à la demande. */
const world = (on: any) => {
  const mem: Record<string, unknown> = {}
  const files: Record<string, string> = {}
  const toasts: string[] = []
  const vars: Record<string, string | undefined> = { HOME: '/h' }
  /** `read` : le nombre de lectures suivantes du fichier de la case qui lèvent ; `write` : ses écritures lèvent ; `cut` : elles posent une tête coupée puis lèvent. */
  const fault = { read: 0, write: false, cut: false }
  /** Les écritures du fichier de la case et de ses copies, dans l'ordre. */
  const caseWrites: string[] = []
  /** Appelé à chaque lecture du fichier de la case, avec son rang (une autre discussion qui agit entre deux lectures). */
  const hooks: { onCaseRead?: (n: number) => void } = {}
  let caseReads = 0
  on('session.end', () => ({ sessionId: 'session-A' }))
  on('classic.SessionStart', () => ({}))
  on('prompt.submit', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('ui.toast', (_$: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('session.id', () => ({ value: 'session-A' }))
  on('session.root', () => ({ value: ROOT }))
  on('session.repo', () => ({ value: { root: ROOT, remote: null, internal: false, name: null } }))
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: vars[e.name] }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  const fileOf = (path: string): string | undefined =>
    path in files ? files[path] : isBoardFile(path) && mem[`board:${ROOT}`] !== undefined ? JSON.stringify(mem[`board:${ROOT}`]) : undefined
  on('fs.exists', (_$: unknown, e: { path: string }) => ({ value: fileOf(e.path) !== undefined }) as any)
  on('fs.read', (_$: unknown, e: { path: string }) => {
    if (e.path === CASE_PATH) hooks.onCaseRead?.(++caseReads)
    if (e.path === CASE_PATH && fault.read > 0) {
      fault.read -= 1
      throw new Error(`EIO ${e.path}`)
    }
    const text = fileOf(e.path)
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: text } as any
  })
  on('fs.list', (_$: unknown, e: { path?: string }) => {
    const dir = (e.path ?? '').replace(/\/+$/, '')
    const names = new Set(Object.keys(files).filter(p => p.startsWith(`${dir}/`)).map(p => p.slice(dir.length + 1).split('/')[0]!))
    return { value: [...names].map(name => ({ name, kind: 'file', size: 0, mtimeMs: 0, isLink: false })) } as any
  })
  on('fs.write', (_$: unknown, e: { path: string; text: string }) => {
    if (e.path.startsWith(CASE_PATH)) {
      if (fault.write) throw new Error('EACCES')
      caseWrites.push(e.path)
      if (fault.cut && e.path === CASE_PATH) {
        files[e.path] = e.text.slice(0, 10)
        throw new Error('ENOSPC')
      }
    }
    files[e.path] = e.text
    return { value: undefined } as any
  })
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('turn.start', (_$: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))
  return { mem, files, toasts, vars, fault, caseWrites, hooks }
}
type World = ReturnType<typeof world>

const start = ($: any) => $.session.start({ cwd: ROOT, surface: null, isInteractive: true })
const openCoo = async ($: any, clock: { advance: (ms: number) => Promise<void> }) => {
  const loading = $.skill.prompt({ skill: COO, text: 'consignes du COO' })
  await settle(clock, 4)
  await loading
  await settle(clock, 6)
}
const pane = ($: any) => $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
const settings = async ($: any) => {
  const ui = await pane($)
  await ui.press({ key: 'coo-page-settings' })
  return ui
}
const texts = async (ui: any): Promise<string[]> => ((await ui.findAll({ type: 'Text' })) as any[]).map(t => String(t.props.text ?? t.text ?? ''))
/** Ce que montre la section : ses textes, et le signe de la case (null : pas de section). */
const shown = async ($: any): Promise<{ texts: string[]; box: string | null }> => {
  const ui = await settings($)
  const all = await texts(ui)
  const box = (await ui.find({ key: TICK }))?.props?.label ?? null
  await ui.unmount()
  return { texts: all, box }
}
/** Un clic sur la page « Réglages », puis la page démontée. */
const press = async ($: any, key: string) => {
  const ui = await settings($)
  await ui.press({ key })
  await ui.unmount()
}
const saved = (w: World): unknown => (CASE_PATH in w.files ? (JSON.parse(w.files[CASE_PATH]!) as { on: unknown }).on : undefined)
const fileText = (isOn: boolean) => JSON.stringify({ v: 1, root: ROOT, on: isOn, at: NOW - 60_000 })
/** Une autre discussion prend le siège du COO. */
const loseSeat = (w: World) => {
  const other = { by: 'session-B', at: NOW + 20_000, seenAt: NOW + 20_000 }
  const at = Object.keys(w.files).find(isBoardFile)
  if (at) w.files[at] = JSON.stringify({ ...JSON.parse(w.files[at]!), coo: other })
  else w.mem[`board:${ROOT}`] = { ...(w.mem[`board:${ROOT}`] as object), coo: other }
}
const ready = async ($: any, on: any, first: Git = NO_ORIGIN) => {
  const clock = mock.clock(on, { now: NOW })
  const w = { ...world(on), g: fakeGit(on, first, ROOT) }
  await start($)
  await openCoo($, clock)
  return { ...w, clock }
}

test('la section paraît quand la mesure dit « sans distant », et son état suit le fichier à chaque rendu', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  let s = await shown($)
  expect(s.texts).toContain(TITLE)
  expect(s.texts).toContain(PHRASE)
  expect(s.box).toBe('☐')
  w.files[CASE_PATH] = fileText(true)
  expect((await shown($)).box).toBe('☑')
  w.files[CASE_PATH] = fileText(false)
  expect((await shown($)).box).toBe('☐')
  w.files[CASE_PATH] = '{abîmé'
  s = await shown($)
  expect(s.box).toBe('☐')
  expect(s.texts).toContain(UNREAD)
  w.files[CASE_PATH] = fileText(true)
  w.fault.read = 1_000
  s = await shown($)
  expect(s.box).toBe('☐')
  expect(s.texts).toContain(UNREAD)
  w.fault.read = 0
  w.vars.HOME = undefined
  s = await shown($)
  expect(s.box).toBe('☐')
  expect(s.texts).not.toContain(UNREAD)
})

for (const [name, git] of [['distant', REMOTE], ['sans git', OUTSIDE], ['pas lu', SILENT]] as const)
  test(`mesure « ${name} » : pas de section, et le fichier n’est pas lu`, { timeoutMs: 20000 }, async ($, on) => {
    const w = await ready($, on, git)
    w.files[CASE_PATH] = fileText(true)
    const reads: number[] = []
    w.hooks.onCaseRead = n => reads.push(n)
    const s = await shown($)
    // La page est bien rendue : sa section voisine y est.
    expect(s.texts).toContain('Mode par défaut des missions')
    expect(s.box).toBeNull()
    expect(s.texts).not.toContain(LABEL)
    expect(reads).toEqual([])
  })

test('cocher, puis décocher : le fichier écrit, aucun message, la case change ; aucune commande git', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  const before = w.g.calls.length
  await press($, TICK)
  expect(saved(w)).toBe(true)
  expect((await shown($)).box).toBe('☑')
  await press($, TICK)
  expect(saved(w)).toBe(false)
  expect((await shown($)).box).toBe('☐')
  expect(w.toasts).toEqual([])
  expect(w.caseWrites).toEqual([CASE_PATH, CASE_PATH])
  expect(w.g.calls).toHaveLength(before)
})

test('deux clics partis du même affichage : le second ne défait pas le premier', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  const ui = await settings($)
  await Promise.all([ui.press({ key: TICK }), ui.press({ key: TICK })])
  await ui.unmount()
  expect(saved(w)).toBe(true)
  expect(w.caseWrites).toEqual([CASE_PATH])
  expect(w.toasts).toEqual([])
})

test('fichier hors forme : le clic met l’ancien texte de côté, puis écrit « cochée »', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  w.files[CASE_PATH] = '{abîmé'
  await press($, TICK)
  expect(w.caseWrites).toHaveLength(2)
  expect(w.caseWrites[0]!.startsWith(`${CASE_PATH}.illisible-`)).toBe(true)
  expect(w.files[w.caseWrites[0]!]).toBe('{abîmé')
  expect(saved(w)).toBe(true)
  expect(w.toasts).toEqual([])
})

test('clic non enregistré : lecture ratée, sans endroit ou écriture ratée, la phrase à l’état relu', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  w.files[CASE_PATH] = fileText(true)
  w.fault.read = 1_000
  await press($, TICK)
  expect(w.toasts).toEqual([STAYS_OFF])
  w.fault.read = 0
  w.vars.HOME = undefined
  await press($, TICK)
  expect(w.toasts).toEqual([STAYS_OFF, STAYS_OFF])
  expect(w.caseWrites).toEqual([])
  w.vars.HOME = '/h'
  w.fault.write = true
  await press($, TICK)
  expect(w.toasts.at(-1)).toBe(STAYS_ON)
  expect(saved(w)).toBe(true)
  w.files[CASE_PATH] = fileText(false)
  await press($, TICK)
  expect(w.toasts).toEqual([STAYS_OFF, STAYS_OFF, STAYS_ON, STAYS_OFF])
})

test('décocher sur une case montrée cochée, la lecture du clic ratée : « reste cochée », ce que le disque porte', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  w.files[CASE_PATH] = fileText(true)
  const ui = await settings($)
  w.fault.read = 1
  await ui.press({ key: TICK })
  await ui.unmount()
  expect(w.toasts).toEqual([STAYS_ON])
  expect(saved(w)).toBe(true)
  expect((await shown($)).box).toBe('☑')
})

test('siège perdu avant le clic, ou pendant : le message habituel, rien n’est écrit', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  w.files[CASE_PATH] = fileText(false)
  const ui = await settings($)
  // Pris pendant que l'écrivain lit le fichier : le refus vient de sa garde.
  const reads: number[] = []
  w.hooks.onCaseRead = n => {
    reads.push(n)
    loseSeat(w)
  }
  await ui.press({ key: TICK })
  w.hooks.onCaseRead = undefined
  expect(reads.length).toBeGreaterThan(0)
  expect(w.toasts).toEqual([SEAT_LOST])
  // Déjà pris au clic : le refus vient avant toute lecture.
  await ui.press({ key: TICK })
  await ui.unmount()
  expect(w.toasts).toEqual([SEAT_LOST, SEAT_LOST])
  expect(w.caseWrites).toEqual([])
  expect(saved(w)).toBe(false)
})

test('pendant un tour de Claude : le clic vaut quand même', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  await $.turn.start({ turnId: 't1', text: 'un tour' } as any)
  await press($, TICK)
  expect(saved(w)).toBe(true)
  expect(w.toasts).toEqual([])
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' } as any)
})
