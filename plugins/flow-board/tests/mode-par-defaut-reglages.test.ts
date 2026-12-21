// La section « Mode par défaut des missions » de la page « Réglages » de la vue Coordination : ses lignes, d'après l'état
// relu du fichier, puis le clic de ses deux boutons. Invariant : « Le mode par défaut n'allume jamais l'auto d'une mission :
// il ne change que le bouton mis en avant. Absent, il ne change rien ; illisible ou mal lu, il vaut manuel. Seul ton clic
// dans la page « Réglages » l'écrit. » Le clic vaut pendant un tour ; il demande le siège du COO.

import { expect, mock, test } from 'claude-code/testing'

import { C } from '../hooks/catalog.ts'
import { cooStatement, type CooStatement } from '../hooks/coo.ts'
import { coordinationRows, type CooRow } from '../hooks/coo-view.tsx'
import type { DefaultModeState } from '../hooks/default-mode-setting.ts'
import { defaultModeClickText, defaultModePath } from '../hooks/default-mode-store.ts'
import { emptyBoard } from '../hooks/model.ts'
import { settle } from './horloge.ts'

const NOW = 150_000_000

const statement = (over: Partial<CooStatement> = {}): CooStatement => ({ ...cooStatement(emptyBoard('', 'p'), { now: NOW }), ...over })
const settingsRows = (state?: DefaultModeState): CooRow[] => coordinationRows(statement(state === undefined ? {} : { defaultMode: state }), { page: 'settings' }, 'off')
const section = (rows: readonly CooRow[]): CooRow[] => rows.filter(r => r.frame?.id === 'default-mode')
const textOf = (r: CooRow | undefined): string => (r?.parts ?? []).map(p => p.text.replace(/\u00a0/g, ' ')).join(' ')
const buttons = (rows: readonly CooRow[]) => rows.flatMap(r => r.actions ?? []).filter(a => a.key.startsWith('coo-default-mode-'))
const PHRASE = "Le mode mis en avant quand une mission se crée. Allumer l'auto reste ton clic."

// Les lignes, une ligne de la première table du ticket par état.

test('la section vient après la revue de sécurité et avant les cases d’autonomie : titre, phrase grise avec ses deux boutons', () => {
  const rows = coordinationRows(statement({ defaultMode: 'never', autonomy: { state: 'never', cases: { experience: false, invariant: false, contradiction: false, spend: false, reread: false } } }), { page: 'settings' }, 'off')
  const keys = rows.map(r => r.key)
  const at = (k: string) => keys.indexOf(k)
  expect(at('coo-security')).toBeGreaterThan(-1)
  expect(at('coo-default-mode')).toBeGreaterThan(at('coo-security-line'))
  expect(at('coo-autonomy')).toBeGreaterThan(at('coo-default-mode-line'))
  const own = section(rows)
  expect(own.map(r => r.key)).toEqual(['coo-default-mode', 'coo-default-mode-line'])
  expect(textOf(own[0])).toBe('Mode par défaut des missions')
  expect(own[0]!.parts?.[0]?.bold).toBe(true)
  expect(textOf(own[1])).toBe(PHRASE)
  expect(own[1]!.parts?.[0]?.dim).toBe(true)
  expect(own[1]!.actions?.map(a => [a.key, a.label, a.act])).toEqual([
    ['coo-default-mode-auto', 'Auto', { kind: 'default-mode-auto' }],
    ['coo-default-mode-manual', 'Manuel', { kind: 'default-mode-manual' }],
  ])
})

test('pas encore choisi : rectangle gris, aucune ligne d’état, aucun bouton coloré', () => {
  const own = section(settingsRows('never'))
  expect(own[0]!.frame?.color).toBe(C.gray)
  expect(own).toHaveLength(2)
  expect(buttons(own).filter(a => a.isPrimary)).toEqual([])
})

test('auto ou manuel : le bouton choisi seul coloré', () => {
  expect(buttons(section(settingsRows('auto'))).filter(a => a.isPrimary).map(a => a.key)).toEqual(['coo-default-mode-auto'])
  expect(buttons(section(settingsRows('manual'))).filter(a => a.isPrimary).map(a => a.key)).toEqual(['coo-default-mode-manual'])
  for (const state of ['auto', 'manual'] as const) {
    const own = section(settingsRows(state))
    expect(own).toHaveLength(2)
    expect(own[0]!.frame?.color).toBe(C.gray)
  }
})

test('illisible : rectangle ambre, la ligne ambre selon la raison, aucun bouton coloré', () => {
  for (const [state, text] of [
    ['unread-form', '⚠ Mode par défaut illisible : manuel partout. Choisis-le de nouveau.'],
    ['unread-read', '⚠ Mode par défaut illisible : manuel partout.'],
  ] as const) {
    const own = section(settingsRows(state))
    expect(own.map(r => r.key)).toEqual(['coo-default-mode', 'coo-default-mode-line', 'coo-default-mode-state'])
    expect(own.every(r => r.frame?.color === C.amber)).toBe(true)
    expect(textOf(own[2])).toBe(text)
    expect(own[2]!.parts?.every(p => p.color === C.amber)).toBe(true)
    expect(buttons(own).filter(a => a.isPrimary)).toEqual([])
  }
})

test('sans endroit : rectangle gris, la ligne grise, aucun bouton coloré', () => {
  const own = section(settingsRows('nowhere'))
  expect(own.map(r => r.key)).toEqual(['coo-default-mode', 'coo-default-mode-line', 'coo-default-mode-state'])
  expect(own[0]!.frame?.color).toBe(C.gray)
  expect(textOf(own[2])).toBe("Ce projet n'a pas d'endroit où garder ce réglage.")
  expect(own[2]!.parts?.[0]?.dim).toBe(true)
  expect(buttons(own).filter(a => a.isPrimary)).toEqual([])
})

test('un relevé sans l’état du réglage ne rend pas la section', () => {
  expect(section(settingsRows())).toEqual([])
  expect(settingsRows().some(r => r.key.startsWith('coo-default-mode'))).toBe(false)
})

// Le panneau monté : la vue du COO pose l'état relu à chaque rendu, et le clic des deux boutons. Le faux moteur part de
// celui de `tests/cases-reglages.test.ts` (disque en mémoire sous le dossier personnel `/h`, toasts, pannes à la demande).

const PLUGIN = 'flow-board'
const COO = 'flow-board:coo'
const ROOT = '/proj'
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 120 }, view: {} },
} as const
const MODE_PATH = defaultModePath('/h/.claude', ROOT)
const isBoardFile = (path: string): boolean => path.includes('/flow-board/parcours/')
const SEAT_LOST = '◆ Cette discussion ne tient plus le siège du COO : rien n’est fait.'

/** Le moteur sous le plugin, dans le projet /proj : disque en mémoire (`files`), toasts, pannes du fichier du mode à la demande. */
const world = (on: any) => {
  const mem: Record<string, unknown> = {}
  const files: Record<string, string> = {}
  const toasts: string[] = []
  const vars: Record<string, string | undefined> = { HOME: '/h' }
  /** `read` : le nombre de lectures suivantes du fichier du mode qui lèvent ; `write` : ses écritures lèvent ; `cut` : elles posent une tête coupée puis lèvent. */
  const fault = { read: 0, write: false, cut: false }
  /** Les écritures du fichier du mode et de ses copies, dans l'ordre. */
  const modeWrites: string[] = []
  /** Appelé à chaque lecture du fichier du mode, avec son rang (une autre discussion qui agit entre deux lectures). */
  const hooks: { onModeRead?: (n: number) => void } = {}
  let modeReads = 0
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
    if (e.path === MODE_PATH) hooks.onModeRead?.(++modeReads)
    if (e.path === MODE_PATH && fault.read > 0) {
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
    if (e.path.startsWith(MODE_PATH)) {
      if (fault.write) throw new Error('EACCES')
      modeWrites.push(e.path)
      if (fault.cut && e.path === MODE_PATH) {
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
  return { mem, files, toasts, vars, fault, modeWrites, hooks }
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
/** Ce que montre la section : ses textes et les boutons colorés. */
const shown = async ($: any): Promise<{ texts: string[]; primary: string[] }> => {
  const ui = await settings($)
  const all = await texts(ui)
  const primary: string[] = []
  for (const key of ['coo-default-mode-auto', 'coo-default-mode-manual']) if ((await ui.find({ key }))?.props?.variant === 'primary') primary.push(key)
  await ui.unmount()
  return { texts: all, primary }
}
/** Un clic sur la page « Réglages », puis la page démontée. */
const press = async ($: any, key: string) => {
  const ui = await settings($)
  await ui.press({ key })
  await ui.unmount()
}
const savedMode = (w: World): unknown => (MODE_PATH in w.files ? (JSON.parse(w.files[MODE_PATH]!) as { mode: unknown }).mode : undefined)
const fileText = (mode: string) => JSON.stringify({ v: 1, root: ROOT, mode, at: NOW - 60_000 })
/** Une autre discussion prend le siège du COO. */
const loseSeat = (w: World) => {
  const other = { by: 'session-B', at: NOW + 20_000, seenAt: NOW + 20_000 }
  const at = Object.keys(w.files).find(isBoardFile)
  if (at) w.files[at] = JSON.stringify({ ...JSON.parse(w.files[at]!), coo: other })
  else w.mem[`board:${ROOT}`] = { ...(w.mem[`board:${ROOT}`] as object), coo: other }
}
const ready = async ($: any, on: any) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  await start($)
  await openCoo($, clock)
  return w
}

test('la vue du COO pose l’état relu à chaque rendu : pas encore choisi, auto, manuel, illisible, sans endroit', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  let s = await shown($)
  expect(s.texts).toContain('Mode par défaut des missions')
  expect(s.primary).toEqual([])
  w.files[MODE_PATH] = fileText('auto')
  expect((await shown($)).primary).toEqual(['coo-default-mode-auto'])
  w.files[MODE_PATH] = fileText('manual')
  expect((await shown($)).primary).toEqual(['coo-default-mode-manual'])
  w.files[MODE_PATH] = '{abîmé'
  s = await shown($)
  expect(s.primary).toEqual([])
  expect(s.texts).toContain('Mode par défaut illisible : manuel partout. Choisis-le de nouveau.')
  expect(s.texts).not.toContain('{abîmé')
  w.files[MODE_PATH] = fileText('auto')
  w.fault.read = 1_000
  s = await shown($)
  expect(s.primary).toEqual([])
  expect(s.texts).toContain('Mode par défaut illisible : manuel partout.')
  w.fault.read = 0
  w.vars.HOME = undefined
  s = await shown($)
  expect(s.primary).toEqual([])
  expect(s.texts).toContain("Ce projet n'a pas d'endroit où garder ce réglage.")
})

test('premier clic, puis changement : le fichier écrit et le message de succès ; le bouton choisi coloré', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  await press($, 'coo-default-mode-auto')
  expect(savedMode(w)).toBe('auto')
  expect(w.toasts).toEqual(['Mode par défaut : auto, pour ce projet, sur ce poste.'])
  expect((await shown($)).primary).toEqual(['coo-default-mode-auto'])
  await press($, 'coo-default-mode-manual')
  expect(savedMode(w)).toBe('manual')
  expect(w.toasts.at(-1)).toBe('Mode par défaut : manuel, pour ce projet, sur ce poste.')
})

test('bouton déjà choisi : rien n’est écrit, aucun message', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  w.files[MODE_PATH] = fileText('manual')
  await press($, 'coo-default-mode-manual')
  expect(w.modeWrites).toEqual([])
  expect(w.toasts).toEqual([])
})

test('fichier hors forme : le clic met l’ancien texte de côté, puis écrit, et le dit', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  w.files[MODE_PATH] = '{abîmé'
  await press($, 'coo-default-mode-manual')
  expect(w.modeWrites).toHaveLength(2)
  expect(w.modeWrites[0]!.startsWith(`${MODE_PATH}.illisible-`)).toBe(true)
  expect(w.files[w.modeWrites[0]!]).toBe('{abîmé')
  expect(savedMode(w)).toBe('manual')
  expect(w.toasts).toEqual(['Mode par défaut : manuel, pour ce projet, sur ce poste.'])
})

test('lecture ratée au clic : rien n’est écrit, « ne se lit pas » ; sans endroit : rien n’est écrit, la ligne redite', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  w.files[MODE_PATH] = fileText('auto')
  w.fault.read = 1_000
  await press($, 'coo-default-mode-manual')
  expect(w.toasts).toEqual(['Le mode par défaut ne se lit pas : rien n’est changé, réessaie.'])
  w.fault.read = 0
  w.vars.HOME = undefined
  await press($, 'coo-default-mode-manual')
  expect(w.toasts.at(-1)).toBe('Ce projet n’a pas d’endroit où garder ce réglage.')
  expect(w.modeWrites).toEqual([])
  expect(savedMode(w)).toBe('auto')
})

test('écriture ratée : « reste auto », « reste manuel », « n’est pas choisi » ; une tête coupée : « est illisible »', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  w.fault.write = true
  await press($, 'coo-default-mode-auto')
  expect(w.toasts.at(-1)).toBe('Réglage non enregistré : le mode par défaut n’est pas choisi.')
  w.files[MODE_PATH] = fileText('auto')
  await press($, 'coo-default-mode-manual')
  expect(w.toasts.at(-1)).toBe('Réglage non enregistré : le mode par défaut reste auto.')
  w.files[MODE_PATH] = fileText('manual')
  await press($, 'coo-default-mode-auto')
  expect(w.toasts.at(-1)).toBe('Réglage non enregistré : le mode par défaut reste manuel.')
  w.fault.write = false
  w.fault.cut = true
  await press($, 'coo-default-mode-auto')
  expect(w.toasts.at(-1)).toBe('Réglage non enregistré : le mode par défaut est illisible.')
  expect((await shown($)).texts).toContain('Mode par défaut illisible : manuel partout. Choisis-le de nouveau.')
})

test('siège perdu : le message habituel, rien n’est écrit', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  // La page se monte tant que la discussion tient le siège ; une autre le prend avant le clic.
  const ui = await settings($)
  loseSeat(w)
  await ui.press({ key: 'coo-default-mode-auto' })
  await ui.unmount()
  expect(w.toasts).toEqual([SEAT_LOST])
  expect(w.modeWrites).toEqual([])
})

test('siège perdu juste avant l’écriture : le message habituel, rien n’est écrit', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  w.files[MODE_PATH] = fileText('manual')
  // La page montée d'abord (son rendu lit le fichier) ; le clic passe la garde du siège, puis une autre discussion le
  // prend pendant que l'écrivain lit le fichier.
  const ui = await settings($)
  const reads: number[] = []
  w.hooks.onModeRead = n => {
    reads.push(n)
    loseSeat(w)
  }
  await ui.press({ key: 'coo-default-mode-auto' })
  await ui.unmount()
  w.hooks.onModeRead = undefined
  // L'écrivain a bien lu le fichier : le refus vient de sa garde, pas de celle du clic.
  expect(reads.length).toBeGreaterThan(0)
  expect(w.toasts).toEqual([SEAT_LOST])
  expect(w.modeWrites).toEqual([])
  expect(savedMode(w)).toBe('manual')
})

test('une autre écriture pose le mode visé entre la lecture et l’écriture : rien n’est écrit, le message de succès', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  // La page montée d'abord (son rendu lit le fichier) ; puis, juste après la première lecture du clic, une autre
  // discussion écrit « auto ».
  const ui = await settings($)
  let n0 = 0
  w.hooks.onModeRead = n => {
    if (n0 === 0) n0 = n
    if (n === n0 + 1) w.files[MODE_PATH] = fileText('auto')
  }
  await ui.press({ key: 'coo-default-mode-auto' })
  await ui.unmount()
  w.hooks.onModeRead = undefined
  expect(w.modeWrites).toEqual([])
  expect(w.toasts).toEqual(['Mode par défaut : auto, pour ce projet, sur ce poste.'])
})

test('pendant un tour de Claude : le clic vaut quand même', { timeoutMs: 20000 }, async ($, on) => {
  const w = await ready($, on)
  await $.turn.start({ turnId: 't1', text: 'un tour' } as any)
  await press($, 'coo-default-mode-manual')
  expect(savedMode(w)).toBe('manual')
  expect(w.toasts).toEqual(['Mode par défaut : manuel, pour ce projet, sur ce poste.'])
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' } as any)
})

test('le message d’un clic : rien pour le bouton déjà choisi, le succès quand une autre écriture a déjà posé le mode visé', () => {
  expect(defaultModeClickText('auto', { isWritten: false, isSame: true, read: { state: 'read', mode: 'auto', extra: {} } })).toBeNull()
  expect(defaultModeClickText('auto', { isWritten: false, read: { state: 'read', mode: 'auto', extra: {} } })).toBe('Mode par défaut : auto, pour ce projet, sur ce poste.')
  expect(defaultModeClickText('manual', { isWritten: false, read: { state: 'unread', why: 'form', text: 'x' } })).toBe('Réglage non enregistré : le mode par défaut est illisible.')
  expect(defaultModeClickText('manual', { isWritten: false, isSeatLost: true, read: { state: 'read', mode: 'auto', extra: {} } })).toBe(SEAT_LOST)
})
