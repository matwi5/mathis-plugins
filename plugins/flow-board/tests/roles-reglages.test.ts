// La section « Modèles et efforts » de la page « Réglages » de la vue Coordination : ses lignes d'après le réglage relu, ses
// messages, puis le panneau monté sur un disque en mémoire. Les textes attendus sont ceux que la personne a validés, écrits
// ici en toutes lettres.

import { expect, mock, test } from 'claude-code/testing'

import { C } from '../hooks/catalog.ts'
import { cooStatement, type CooStatement } from '../hooks/coo.ts'
import { coordinationRows, type CooRow } from '../hooks/coo-view.tsx'
import { emptyBoard } from '../hooks/model.ts'
import { ROLES, parseRolesFile, settleRoles, unreadRoles, type RolesRead } from '../hooks/roles.ts'
import { rolesPaths, type RolesWrite } from '../hooks/roles-store.ts'
import { closeRoles, rolesClick, rolesClickText, rolesView, type CooRoles } from '../hooks/roles-view.tsx'
import { claudeHome } from '../hooks/socle-session.ts'
import { fileDisk } from './disque-memoire.ts'
import { settle } from './horloge.ts'

const NOW = Date.parse('2026-12-22T12:00:00.000Z')
const AT = '2026-12-22T11:00:00.000Z'
const fileText = (roles: object): string => JSON.stringify({ v: 1, roles })
const readOf = (here: object, received: object = {}): RolesRead => settleRoles(parseRolesFile({ kind: 'text', text: fileText(here) }), parseRolesFile({ kind: 'text', text: fileText(received) }), NOW)

const rowsOf = (roles?: Partial<CooRoles>): CooRow[] => {
  const statement: CooStatement = { ...cooStatement(emptyBoard('', 'p'), { now: NOW }), autonomy: { state: 'never', cases: { experience: false, invariant: false, contradiction: false, spend: false, reread: false } } }
  return coordinationRows({ ...statement, ...(roles ? { roles: { read: readOf({}), isOld: false, ...roles } } : {}) }, { page: 'settings' }, 'off')
}
const section = (roles?: Partial<CooRoles>): CooRow[] => rowsOf(roles).filter(r => r.frame?.id === 'roles')
const partsText = (parts: CooRow['parts'] = []): string => parts.map(p => p.text).join(' ')
/** Une ligne telle qu'elle se lit : son libellé, sa valeur, ses boutons entre crochets, le coloré entre deux étoiles. */
const shownRow = (r: CooRow): string =>
  [partsText(r.parts), partsText(r.aside), ...(r.actions ?? []).map(a => (a.isPrimary ? `[*${a.label}*]` : `[${a.label}]`))].filter(Boolean).join(' | ')
const shown = (roles?: Partial<CooRoles>): string[] => section(roles).map(shownRow)
const rowOf = (label: string, roles?: Partial<CooRoles>): string | undefined => shown(roles).find(r => r.startsWith(`${label} | `))
const labels = (rows: readonly CooRow[]): string[] => rows.flatMap(r => r.actions ?? []).map(a => a.label)

const INTRO = [
  'Modèles et efforts',
  'Un seul réglage pour ce poste, tous projets confondus. Un changement vaut tout de suite :',
  'discussions ouvertes à leur requête suivante, workers et spécialistes à leur prochain lancement.',
]
/** Les lignes de la page et leurs défauts, dans l'ordre : une ligne sans valeur est un titre. */
const LINES: [string, string?][] = [
  ['COO et manager'],
  ['COO', 'Opus · medium'],
  ["Manager, cadrage d'une mission en manuel", 'Opus · high'],
  ["Manager, cadrage d'une mission en auto", 'Opus · xhigh'],
  ['Manager, suivi des groupes', 'Opus · medium'],
  ['Manager, autres phases', 'Opus · high'],
  ['Workers'],
  ['Worker de groupe', 'Opus · medium'],
  ['Worker de groupe, choix de conception ou plusieurs modules', 'Opus · high'],
  ["Worker d'un groupe sans logique", 'Opus · medium'],
  ['Groupe relancé par « ↗ xhigh »', 'Opus · xhigh'],
  ['Groupe relancé par « ↗ Fable »', 'Fable · high'],
  ['Worker de diagnostic de bug', 'Opus · high'],
  ['Worker de diagnostic, seconde tentative', 'Opus · xhigh'],
  ['Worker de rétro ou de pistes', 'Opus · high'],
  ['Pendant un ticket en zone sensible', 'high au moins'],
  ['Pendant un ticket de jugement', 'xhigh au moins'],
  ['Pendant un ticket de design', 'high au moins'],
  ["Relance conseillée d'un bug non résolu", '↗ xhigh'],
  ['Revues'],
  ["Relecteur d'un ticket hors zone sensible", 'Opus · medium'],
  ["Relecteur d'un ticket sensible (axe Spec)", 'Opus · high'],
  ['Passe « bogues »', 'Opus · high'],
  ['Revue de groupe', 'Opus · high'],
  ['Relecture du fond et de la forme', 'Opus · high'],
  ['Revue de sécurité', 'Opus · high'],
  ['Spécialistes'],
  ['Consultant', 'Fable · medium'],
  ['Consultant, depuis une discussion sur Sonnet', 'Opus · high'],
  ['Explorateur', 'Sonnet · medium'],
  ['Explorateur, quand il a manqué des liens entre modules', 'Sonnet · high'],
  ['Recherche de documentation', 'Sonnet · medium'],
  ['Questions sur Claude Code', 'Sonnet · medium'],
  ['Implémentation déléguée', 'Opus · medium'],
  ['Implémentation déléguée, bug difficile ou tests qui échouent', 'Opus · high'],
]
/** Toutes les lignes au défaut, sans bouton : les états où rien ne s'écrit. */
const BARE = LINES.map(([label, value]) => (value === undefined ? label : `${label} | ${value}`))

test('rien de changé : la section vient après l’autonomie, ses trente et une lignes au défaut sous leurs quatre titres, « Changer » seul', () => {
  const rows = rowsOf({})
  const frames = [...new Set(rows.map(r => r.frame?.id))]
  expect(frames.indexOf('roles')).toBe(frames.indexOf('autonomy') + 1)
  expect(shown({})).toEqual([...INTRO, ...LINES.map(([label, value]) => (value === undefined ? label : `${label} | ${value} | [Changer]`))])
  expect(section({}).every(r => r.frame?.color === C.gray)).toBe(true)
  expect(LINES.filter(([, value]) => value !== undefined)).toHaveLength(31)
  // Un relevé construit sans le réglage ne rend pas la section.
  expect(section()).toEqual([])
})

test('lignes changées, sur ce poste ou un autre : « modifié », « Défaut », et « Tout remettre au défaut »', () => {
  const read = readOf({ 'cadrage-auto': { at: AT, model: 'sonnet', effort: 'high' }, 'relance-bug': { at: AT, choice: 'fable' } }, { 'ticket-design': { at: AT, effort: 'low' } })
  expect(rowOf("Manager, cadrage d'une mission en auto", { read })).toBe("Manager, cadrage d'une mission en auto | Sonnet · high modifié | [Défaut] | [Changer]")
  expect(rowOf("Relance conseillée d'un bug non résolu", { read })).toBe("Relance conseillée d'un bug non résolu | ↗ Fable modifié | [Défaut] | [Changer]")
  expect(rowOf('Pendant un ticket de design', { read })).toBe('Pendant un ticket de design | low au moins modifié | [Défaut] | [Changer]')
  expect(rowOf('COO', { read })).toBe('COO | Opus · medium | [Changer]')
  expect(shown({ read }).at(-1)).toBe('[Tout remettre au défaut]')
  // Un choix égal au défaut reste un choix ; un retour au défaut n'en est plus un.
  expect(rowOf('COO', { read: readOf({ coo: { at: AT, model: 'opus', effort: 'medium' } }) })).toBe('COO | Opus · medium modifié | [Défaut] | [Changer]')
  expect(shown({ read: readOf({ coo: { at: AT, default: true } }) })).toEqual(shown({}))
})

test('« Tout remettre au défaut » : sa demande dit combien de rôles sont modifiés, avec « Confirmer » et « Annuler »', () => {
  const two = readOf({ coo: { at: AT, model: 'haiku', effort: 'low' }, recherche: { at: AT, model: 'gpt', effort: 'low' } }, { consultant: { at: AT, model: 'opus', effort: 'low' } })
  expect(shown({ read: two, ask: 'all' }).at(-1)).toBe('Remettre les 2 rôles modifiés au défaut ? | [*Confirmer*] | [Annuler]')
  expect(shown({ read: readOf({ coo: { at: AT, model: 'haiku', effort: 'low' } }), ask: 'all' }).at(-1)).toBe('Remettre le rôle modifié au défaut ? | [*Confirmer*] | [Annuler]')
})

test('« Changer » ouvre une ligne : ses choix sous elle selon sa forme, la valeur en place colorée', () => {
  const under = (open: CooRoles['open'], read = readOf({})): string[] => {
    const rows = shown({ open, read })
    const at = rows.findIndex(r => r.includes('[Fermer]'))
    expect(rows.filter(r => r.includes('[Fermer]'))).toHaveLength(1)
    return [rows[at]!, ...rows.slice(at + 1, at + 4).filter(r => /^(Modèle|Effort|Bouton) :/.test(r))]
  }
  expect(under('cadrage-auto')).toEqual([
    "Manager, cadrage d'une mission en auto | Opus · xhigh | [Fermer]",
    'Modèle : | [*Opus*] | [Sonnet] | [Haiku] | [Fable]',
    'Effort : | [low] | [medium] | [high] | [*xhigh*]',
  ])
  expect(under('ticket-design')).toEqual(['Pendant un ticket de design | high au moins | [Fermer]', 'Effort : | [low] | [medium] | [*high*] | [xhigh]'])
  expect(under('relance-bug', readOf({ 'relance-bug': { at: AT, choice: 'fable' } }))).toEqual(["Relance conseillée d'un bug non résolu | ↗ Fable modifié | [Défaut] | [Fermer]", 'Bouton : | [↗ xhigh] | [*↗ Fable*]'])
})

test('valeur inconnue, ou date dans le futur : le défaut suivi de sa raison en ambre, « Défaut » et « Changer », sans « modifié »', () => {
  const read = readOf({ coo: { at: AT, model: 'gpt', effort: 'low' }, recherche: { at: '2026-12-24T12:00:00.000Z', model: 'opus', effort: 'low' } })
  expect(rowOf('COO', { read })).toBe('COO | Opus · medium ⚠ valeur inconnue dans le fichier : défaut | [Défaut] | [Changer]')
  expect(rowOf('Recherche de documentation', { read })).toBe('Recherche de documentation | Sonnet · medium ⚠ date dans le futur dans le fichier : défaut | [Défaut] | [Changer]')
  expect(section({ read }).flatMap(r => r.aside ?? []).filter(p => p.text.startsWith('⚠')).map(p => p.color)).toEqual([C.amber, C.amber])
  // Rien n'est « modifié » : pas de « Tout remettre au défaut ».
  expect(labels(section({ read }))).not.toContain('Tout remettre au défaut')
})

test('réglage illisible, reçu illisible, version plus récente, sans endroit, Claude Code trop ancien : la ligne d’état, les lignes sans bouton', () => {
  const repair = "Réparer ? L'ancien fichier est gardé à côté ; les réglages déjà passés par une synchro reviennent, les autres repartent du défaut. | [*Confirmer*] | [Annuler]"
  const here = '⚠ Réglage des modèles illisible : défauts partout.'
  const old = 'Ce Claude Code ne sait pas écrire ce réglage sans risque : mets-le à jour.'
  const cases: [Partial<CooRoles>, string[], string][] = [
    [{ read: unreadRoles('here') }, [`${here} | [Réparer]`], C.amber],
    [{ read: unreadRoles('here'), ask: 'repair' }, [here, repair], C.amber],
    [{ read: unreadRoles('here'), isOld: true }, [here, old], C.amber],
    [{ read: unreadRoles('received') }, ["⚠ Réglage reçu d'un autre poste illisible : défauts partout. La prochaine synchro le réécrit."], C.amber],
    [{ read: unreadRoles('newer') }, ["⚠ Réglage écrit par une version plus récente de flow-board : défauts partout, rien ne s'écrit d'ici."], C.amber],
    [{ read: unreadRoles('nowhere') }, ["Ce poste n'a pas d'endroit où garder ce réglage."], C.gray],
    [{ isOld: true }, [old], C.gray],
  ]
  for (const [roles, state, color] of cases) {
    // Une ligne ouverte restée en mémoire ne montre ni ses choix ni « Fermer ».
    expect(shown({ ...roles, open: 'coo' })).toEqual([...INTRO, ...state, ...BARE])
    const rows = section(roles)
    expect(rows.every(r => r.frame?.color === color)).toBe(true)
    // La ligne ambre et la ligne grise.
    for (const r of rows.slice(3, 3 + state.length)) expect(r.parts.every(p => (r.key === 'coo-roles-state' && color === C.amber ? p.color === C.amber : r.actions !== undefined || p.dim === true))).toBe(true)
  }
  // Trop ancien : les lignes sont lues.
  expect(rowOf('COO', { isOld: true, read: readOf({ coo: { at: AT, model: 'haiku', effort: 'low' } }) })).toBe('COO | Haiku · low modifié')
})

test('le message d’un clic, mot pour mot', () => {
  const set = (role: 'coo' | 'ticket-design' | 'relance-bug') => ({ kind: 'set', role, value: {} }) as const
  const now = readOf({ coo: { at: AT, model: 'haiku', effort: 'low' } })
  const say = (change: Parameters<typeof rolesClickText>[0], out: RolesWrite, value?: Parameters<typeof rolesClickText>[1]['value']) => rolesClickText(change, { out, ...(value ? { value } : {}) }, now)
  const all = { kind: 'all' } as const
  const repair = { kind: 'repair' } as const
  const back = { kind: 'default', role: 'consultant' } as const
  expect(say(set('coo'), 'written', { model: 'sonnet', effort: 'high' })).toBe('Modèles : COO sur Sonnet high, pour tous les projets de ce poste.')
  expect(say(set('ticket-design'), 'written', { effort: 'xhigh' })).toBe('Modèles : Pendant un ticket de design, xhigh au moins, pour tous les projets de ce poste.')
  expect(say(set('relance-bug'), 'written', { choice: 'fable' })).toBe('Modèles : relance conseillée, « ↗ Fable », pour tous les projets de ce poste.')
  expect(say(back, 'written')).toBe('Modèles : Consultant revenu au défaut (Fable · medium).')
  expect(say(all, 'written')).toBe('Modèles : tous les rôles revenus au défaut.')
  expect(say(repair, 'written')).toBe("Modèles : fichier réparé, l'ancien est gardé à côté.")
  for (const change of [set('coo'), back, all, repair]) {
    expect(say(change, 'same')).toBeNull()
    expect(say(change, 'busy')).toBe('Réglage non enregistré : une autre écriture est en cours, réessaie.')
    expect(say(change, 'unread')).toBe("Le réglage des modèles ne se lit pas : rien n'est changé, réessaie.")
    expect(say(change, 'seat')).toBe('◆ Cette discussion ne tient plus le siège du COO : rien n’est fait.')
    expect(say(change, 'newer')).toBe("Réglage écrit par une version plus récente de flow-board : défauts partout, rien ne s'écrit d'ici.")
    expect(say(change, 'nowhere')).toBe("Ce poste n'a pas d'endroit où garder ce réglage.")
    expect(say(change, 'old')).toBe('Ce Claude Code ne sait pas écrire ce réglage sans risque : mets-le à jour.')
  }
  for (const out of ['failed', 'blocked'] as const) {
    expect(say(set('coo'), out)).toBe('Réglage non enregistré : COO reste sur Haiku · low.')
    expect(say(back, out)).toBe('Réglage non enregistré : Consultant reste sur Fable · medium.')
    for (const change of [all, repair]) expect(say(change, out)).toBe("Réglage non enregistré : rien n'est changé, réessaie.")
  }
})

// Ce que la section garde ouvert, sur le seul disque.

test('une demande ou une ligne ouverte ne se montre que tant qu’elle vaut ; une fermeture pendant la garde du siège l’emporte', async () => {
  const disk = fileDisk(() => NOW)
  const $: any = { plugin: { root: '/h/.claude/plugins/cache/x/flow-board' }, fs: disk.fs, clock: { now: async () => NOW }, ui: { toast: () => undefined, invalidate: () => undefined } }
  const { here } = rolesPaths('/h/.claude')
  const mine = async () => true
  const ask = (which: 'all' | 'repair', refusal = async (): Promise<string | null> => null) => rolesClick($, { kind: 'ask', ask: which }, refusal, mine)
  const kept = async () => {
    const { open, ask } = await rolesView($)
    return [open, ask]
  }
  disk.put(here, fileText({ coo: { at: AT, model: 'haiku', effort: 'low' } }))
  await rolesClick($, { kind: 'open', role: 'coo' }, async () => null, mine)
  await ask('all')
  expect(await kept()).toEqual(['coo', 'all'])
  // Remis au défaut par un autre COO : plus rien à remettre.
  disk.put(here, fileText({}))
  expect(await kept()).toEqual(['coo', undefined])
  await ask('repair')
  expect(await kept()).toEqual(['coo', undefined])
  disk.put(here, 'cassé')
  expect(await kept()).toEqual([undefined, 'repair'])
  closeRoles()
  expect(await kept()).toEqual([undefined, undefined])
  await ask('repair', async () => (closeRoles(), null))
  expect(await kept()).toEqual([undefined, undefined])
  // Fermer une ligne qui n'est plus celle qui est ouverte ne ferme rien.
  disk.put(here, fileText({}))
  await rolesClick($, { kind: 'open', role: 'recherche' }, async () => null, mine)
  await rolesClick($, { kind: 'close', role: 'coo' }, async () => null, mine)
  expect(await kept()).toEqual(['recherche', undefined])
  closeRoles()
})

// Le panneau monté : la vue du COO pose le réglage relu à chaque rendu, et chaque clic passe par l'écrivain.

const ROOT = '/proj'
const isBoardFile = (path: string): boolean => path.includes('/flow-board/parcours/')
const SEAT_LOST = '◆ Cette discussion ne tient plus le siège du COO : rien n’est fait.'
const SEAT_UNREAD = '◆ Siège du COO illisible : rien n’est écrit, réessaie.'

const world = async ($: any, on: any) => {
  const clock = mock.clock(on, { now: NOW })
  const mem: Record<string, unknown> = {}
  const toasts: string[] = []
  const disk = fileDisk(() => NOW)
  const fault = { board: false }
  on('session.end', () => ({ sessionId: 'session-A' }))
  on('classic.SessionStart', () => ({}))
  on('prompt.submit', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('ui.toast', (_$: unknown, e: { text: string }) => (toasts.push(e.text), { value: undefined }))
  on('session.id', () => ({ value: 'session-A' }))
  on('session.root', () => ({ value: ROOT }))
  on('session.repo', () => ({ value: { root: ROOT, remote: null, internal: false, name: null } }))
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/h' : undefined }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => ((mem[e.key] = JSON.parse(JSON.stringify(e.value))), { value: undefined }))
  const answer = async (value: unknown) => ({ value: await value }) as any
  on('fs.exists', (_$: unknown, e: { path: string }) => answer(disk.fs.exists(e.path)))
  on('fs.read', (_$: unknown, e: { path: string }) => {
    if (fault.board && isBoardFile(e.path)) throw new Error(`EIO ${e.path}`)
    return answer(disk.fs.read(e.path))
  })
  on('fs.stat', (_$: unknown, e: { path: string }) => answer(disk.fs.stat(e.path)))
  on('fs.list', (_$: unknown, e: { path: string }) => answer(disk.fs.list(e.path.replace(/\/+$/, ''))))
  on('fs.write', (_$: unknown, e: { path: string; text: string; ifVersion?: number }) => answer(disk.fs.write(e.path, e.text, e.ifVersion === undefined ? undefined : { ifVersion: e.ifVersion })))
  on('fs.remove', (_$: unknown, e: { path: string; ifVersion?: number }) => answer(disk.fs.remove(e.path, e.ifVersion === undefined ? undefined : { ifVersion: e.ifVersion })))
  on('fs.rename', (_$: unknown, e: { from: string; to: string }) => answer(disk.fs.rename(e.from, e.to)))
  on('fs.copy', (_$: unknown, e: { from: string; to: string }) => answer(disk.fs.copy(e.from, e.to)))
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('turn.start', (_$: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))

  // Le dossier de Claude de cette copie du plugin, d'après l'emplacement de ce fichier.
  const { here, received } = rolesPaths(claudeHome({ plugin: { root: decodeURIComponent(new URL((import.meta as unknown as { url: string }).url).pathname) } })!)
  disk.put(`${here.slice(0, here.lastIndexOf('/'))}/voisin.json`, '{}')
  await $.session.start({ cwd: ROOT, surface: null, isInteractive: true })
  const loading = $.skill.prompt({ skill: 'flow-board:coo', text: 'consignes du COO' })
  await settle(clock, 4)
  await loading
  await settle(clock, 6)

  const mount = (columns = 110) => $.ui.mount({ plugin: 'flow-board', surface: 'terminal', component: 'Pane', requestId: 'flow-board', props: { title: 'Mission', isFocused: false, bodyColumns: columns, placement: 'dock', scroll: { offset: 0, bodyRows: 200 }, view: {} } })
  /** Un clic sur la page montrée, puis la page démontée. */
  const press = async (...keys: string[]) => {
    const ui = await mount()
    for (const key of keys) await ui.press({ key })
    await ui.unmount()
  }
  /** Ce que montre la page : les clés des boutons de la section, et celles des boutons colorés. */
  const buttons = async () => {
    const ui = await mount()
    const all = ((await ui.findAll({ type: 'Button' })) as any[]).filter(b => String(b.key ?? b.props?.key).startsWith('coo-roles-'))
    await ui.unmount()
    return all.map(b => `${String(b.key ?? b.props.key).slice('coo-roles-'.length)}${b.props.variant === 'primary' ? '*' : ''}`)
  }
  const roles = (): unknown => JSON.parse(disk.text(here)!).roles
  /** Une autre discussion prend le siège du COO. */
  const loseSeat = () => {
    const at = disk.paths().find(isBoardFile)!
    const before = JSON.parse(disk.text(at)!)
    disk.put(at, JSON.stringify({ ...before, coo: { by: 'session-B', at: NOW + 20_000, seenAt: NOW + 20_000 } }))
    /** Et le rend. */
    return () => disk.put(at, JSON.stringify({ ...JSON.parse(disk.text(at)!), coo: { ...before.coo, at: NOW + 40_000, seenAt: NOW + 40_000 } }))
  }
  await press('coo-page-settings')
  return { clock, disk, toasts, fault, here, received, mount, press, buttons, roles, loseSeat }
}
const LONG = { timeoutMs: 30_000 }

test('un clic ouvre une ligne, un choix s’écrit tout de suite et la ligne reste ouverte ; une seule ligne ouverte ; « Fermer » la referme', LONG, async ($, on) => {
  const w = await world($, on)
  // La page montrée se redessine d'elle-même.
  const ui = await w.mount()
  await ui.press({ key: 'coo-roles-coo-open' })
  await ui.press({ key: 'coo-roles-coo-close' })
  await ui.press({ key: 'coo-roles-coo-open' })
  await ui.unmount()
  expect(await w.buttons()).toEqual(expect.arrayContaining(['coo-close', 'coo-model-opus*', 'coo-effort-medium*']))
  await w.press('coo-roles-coo-model-sonnet')
  expect(w.toasts).toEqual(['Modèles : COO sur Sonnet medium, pour tous les projets de ce poste.'])
  // L'horloge a avancé de dix secondes à la mise en place.
  expect(w.roles()).toEqual({ coo: { at: '2026-12-22T12:00:10.000Z', model: 'sonnet', effort: 'medium' } })
  expect(await w.buttons()).toEqual(expect.arrayContaining(['coo-default', 'coo-close', 'coo-model-sonnet*', 'coo-effort-medium*', 'all']))
  // La valeur déjà en place : ni écriture ni message.
  const before = [...w.disk.log]
  await w.press('coo-roles-coo-model-sonnet')
  expect([w.toasts.length, w.disk.log.filter(l => l.startsWith('rename')).length]).toEqual([1, before.filter(l => l.startsWith('rename')).length])
  await w.press('coo-roles-ticket-design-open')
  const open = await w.buttons()
  expect(open.filter(b => b.endsWith('-close'))).toEqual(['ticket-design-close'])
  expect(open.filter(b => /-(model|effort|choice)-/.test(b))).toEqual(['ticket-design-effort-low', 'ticket-design-effort-medium', 'ticket-design-effort-high*', 'ticket-design-effort-xhigh'])
  await w.press('coo-roles-ticket-design-close')
  expect((await w.buttons()).filter(b => b.endsWith('-close'))).toEqual([])
})

test('deux clics sur le même dessin, le modèle puis l’effort : les deux restent', LONG, async ($, on) => {
  const w = await world($, on)
  await w.press('coo-roles-coo-open')
  const ui = await w.mount()
  await Promise.all([ui.press({ key: 'coo-roles-coo-model-haiku' }), ui.press({ key: 'coo-roles-coo-effort-low' })])
  await ui.unmount()
  expect((w.roles() as any).coo).toMatchObject({ model: 'haiku', effort: 'low' })
  expect(w.toasts.at(-1)).toBe('Modèles : COO sur Haiku low, pour tous les projets de ce poste.')
})

test('« Défaut », puis « Tout remettre au défaut » : sa demande, « Annuler », « Confirmer » ; un réglage reçu d’un autre poste compte', LONG, async ($, on) => {
  const w = await world($, on)
  w.disk.put(w.here, fileText({ coo: { at: AT, model: 'haiku', effort: 'low' }, consultant: { at: AT, model: 'opus', effort: 'low' } }))
  w.disk.put(w.received, fileText({ recherche: { at: AT, model: 'opus', effort: 'low' } }))
  await w.press('coo-roles-coo-default')
  expect(w.toasts).toEqual(['Modèles : COO revenu au défaut (Opus · medium).'])
  await w.press('coo-roles-all')
  const ui = await w.mount()
  expect(((await ui.findAll({ type: 'Text' })) as any[]).map(t => String(t.props.text ?? t.text ?? ''))).toContain('Remettre les 2 rôles modifiés au défaut ?')
  await ui.unmount()
  await w.press('coo-roles-cancel')
  expect(await w.buttons()).toContain('all')
  expect(w.toasts).toHaveLength(1)
  // Un autre clic lâche la demande, et un « Confirmer » resté à l'écran n'écrit plus rien.
  await w.press('coo-roles-all')
  const stale = await w.mount()
  await Promise.all([stale.press({ key: 'coo-roles-coo-open' }), stale.press({ key: 'coo-roles-confirm-all' })])
  await stale.unmount()
  expect(w.toasts).toHaveLength(1)
  await w.press('coo-roles-all')
  await w.press('coo-roles-confirm-all')
  expect(w.toasts.at(-1)).toBe('Modèles : tous les rôles revenus au défaut.')
  expect(Object.values(w.roles() as object).every(entry => entry.default === true)).toBe(true)
  expect(Object.keys(w.roles() as object).sort()).toEqual(['consultant', 'coo', 'recherche'])
  expect((await w.buttons()).filter(b => b === 'all' || b.endsWith('-default'))).toEqual([])
})

test('fichier du poste illisible : « Réparer », sa demande, puis le fichier réparé et l’ancien gardé à côté', LONG, async ($, on) => {
  const w = await world($, on)
  w.disk.put(w.here, '{abîmé')
  expect(await w.buttons()).toEqual(['repair'])
  await w.press('coo-roles-repair')
  expect(await w.buttons()).toEqual(['confirm-repair*', 'cancel'])
  await w.press('coo-roles-confirm-repair')
  expect(w.toasts).toEqual(["Modèles : fichier réparé, l'ancien est gardé à côté."])
  expect(w.disk.paths().filter(p => p.startsWith(`${w.here}.illisible-`)).map(p => w.disk.text(p))).toEqual(['{abîmé'])
  expect(w.roles()).toEqual({})
  expect((await w.buttons()).filter(b => b.endsWith('-open'))).toHaveLength(ROLES.length)
})

test('lecture ratée : « Réparer » n’écrit rien et le dit ; entrée reçue écartée : la ligne reste sur son défaut et le dit', LONG, async ($, on) => {
  const w = await world($, on)
  const text = fileText({ coo: { at: AT, model: 'haiku', effort: 'low' } })
  w.disk.put(w.here, text)
  w.disk.hook = (call, path) => {
    if (call === 'read' && path === w.here) throw new Error('EIO')
  }
  await w.press('coo-roles-repair')
  await w.press('coo-roles-confirm-repair')
  expect([w.toasts, w.disk.text(w.here)]).toEqual([["Le réglage des modèles ne se lit pas : rien n'est changé, réessaie."], text])
  w.disk.hook = undefined
  w.disk.put(w.received, fileText({ recherche: { at: AT, model: 'gpt', effort: 'low' } }))
  await w.press('coo-roles-recherche-open')
  await w.press('coo-roles-recherche-model-haiku')
  expect([w.toasts.at(-1), w.disk.text(w.here)]).toEqual(['Réglage non enregistré : Recherche de documentation reste sur Sonnet · medium.', text])
})

test('changer de page ou d’onglet referme la ligne ouverte et lâche la demande', LONG, async ($, on) => {
  const w = await world($, on)
  w.disk.put(w.here, fileText({ coo: { at: AT, model: 'haiku', effort: 'low' } }))
  const leave: string[][] = [['coo-page-overview', 'coo-page-settings'], ['tab-agents', 'tab-coord']]
  for (const keys of leave) {
    await w.press('coo-roles-coo-open')
    await w.press('coo-roles-all')
    expect(await w.buttons()).toEqual(expect.arrayContaining(['coo-close', 'confirm-all*']))
    await w.press(...keys)
    const after = await w.buttons()
    expect(after.filter(b => b === 'coo-close' || b.startsWith('confirm'))).toEqual([])
    expect(after).toContain('all')
  }
})

test('siège perdu ou illisible : le refus habituel, rien n’est écrit ; la ligne et la demande tombent', LONG, async ($, on) => {
  const w = await world($, on)
  const text = fileText({ coo: { at: AT, model: 'haiku', effort: 'low' } })
  w.disk.put(w.here, text)
  await w.press('coo-roles-coo-open')
  await w.press('coo-roles-all')
  const ui = await w.mount()
  w.fault.board = true
  await ui.press({ key: 'coo-roles-coo-model-opus' })
  expect(w.toasts).toEqual([SEAT_UNREAD])
  w.fault.board = false
  const giveBack = w.loseSeat()
  await ui.press({ key: 'coo-roles-coo-model-opus' })
  expect([w.toasts.at(-1), w.disk.text(w.here)]).toEqual([SEAT_LOST, text])
  await ui.unmount()
  // La section n'est montrée qu'à la discussion qui tient le siège.
  await settle(w.clock, 20)
  expect(await w.buttons()).toEqual([])
  giveBack()
  await settle(w.clock, 20)
  const after = await w.buttons()
  expect(after).toContain('all')
  expect(after.filter(b => b === 'coo-close' || b.startsWith('confirm'))).toEqual([])
})

test('pendant un tour de Claude, un clic vaut quand même', LONG, async ($, on) => {
  const w = await world($, on)
  await $.turn.start({ turnId: 't1', text: 'un tour' } as any)
  await w.press('coo-roles-relance-bug-open')
  await w.press('coo-roles-relance-bug-choice-fable')
  expect(w.toasts).toEqual(['Modèles : relance conseillée, « ↗ Fable », pour tous les projets de ce poste.'])
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' } as any)
})

test('le dessin d’une ligne : libellé, valeur et boutons côte à côte ; la valeur et les boutons sous le libellé dans un panneau étroit', LONG, async ($, on) => {
  const w = await world($, on)
  w.disk.put(w.here, fileText({ recherche: { at: AT, model: 'gpt', effort: 'low' }, consultant: { at: AT, model: 'opus', effort: 'low' } }))
  await w.press('coo-roles-coo-open')
  const shape = async (columns: number) => {
    const ui = await w.mount(columns)
    const boxes = ((await ui.findAll({ type: 'Box' })) as any[]).map(b => ({ key: b.key ?? b.props?.key, ...b.props }))
    await ui.unmount()
    const of = (key: string) => boxes.find(b => b.key === key)?.flexDirection
    // La valeur suivie d'une raison ne tient pas dans sa colonne : sa ligne reste étroite à toute largeur.
    return [of('coo-roles-coo'), of('coo-roles-coo-model'), of('coo-roles-recherche'), boxes.filter(b => b.justifyContent === 'flex-end' && b.width === '[ Défaut ] [ Changer ]'.length + 1).length > 0]
  }
  expect(await shape(120)).toEqual(['row', 'row', 'column', true])
  expect(await shape(60)).toEqual(['column', 'row', 'column', false])
})
