// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { closingRepo, isTitleSearchable, missionSessionId, missionSessionsArchiveText, unmarkedAskText } from '../hooks/closing.ts'
import { discussionsToClose, discussionsToCloseBoth } from '../hooks/discussions.ts'
import { closeTaskText } from '../hooks/rangement.ts'
import { closeDelivered, emptyBoard, newRun } from '../hooks/model.ts'
import { retroCardId } from '../hooks/retro-coo.ts'
import type { Board, Run } from '../types'
import { PANE, PLUGIN, openCoo, settle, start, stored, world, writeBoard } from './monde-coordination.ts'
import { pressAny } from './page-coo.ts'

// Archiver une mission par un clic remet au Claude du COO la procédure de fermeture de sa discussion : au terminal,
// claude stop puis claude rm par l'id court de l'entrée de claude agents ; dans l'app, archive_session ; le clic vaut
// accord, rien ne se demande ; une seule demande pour « ✓ Tout archiver (n) ».

const T0 = 900_000_000
const UUID = '0b6f1c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e'
const UUID2 = '1c7a2d3f-4e5b-4c6d-9e0f-1a2b3c4d5e6f'
const LOCAL = 'local_4f2a9c'
const REPO = '/Users/moi/projet'

/** Une mission au rapport validé, sa phase « Version et push » à faire, en pause : prête à livrer. */
const validated = (now: number, title: string): Run => {
  const run = newRun('implement', now - 90_000, title)
  const done = { ...run.phases[0]!, status: 'done' as const, finishedAt: now - 60_000 }
  const report = { ...run.phases[0]!, skill: 'compte-rendu', status: 'done' as const, startedAt: now - 50_000, finishedAt: now - 40_000, steps: [], items: [] }
  const version = newRun('project:version', run.startedAt, 'v').phases[0]!
  const pending = { ...version, status: 'pending' as const, startedAt: undefined, steps: version.steps.map(s => ({ id: s.id, status: 'pending' as const })) }
  return { ...run, phases: [done, report, pending], cursor: 1, status: 'paused', reportValidatedAt: now - 40_000, updatedAt: now - 1_000 } as Run
}

/** La même, close comme livrée par le COO, née dans la discussion `bornIn`. */
const delivered = (now: number, title: string, bornIn?: string): Run => {
  const run = { ...validated(now, title), ...(bornIn !== undefined ? { bornIn } : {}) }
  const board: Board = { ...emptyBoard('', 'projet'), runs: [run] }
  return closeDelivered(board, run.id, now - 500, { version: '0.80.0', push: 'main' })!.board.runs[0]!
}

/** Le texte, rendu non nul. */
const textOf = (all: { title: string; id?: string; app?: string; byTitle?: boolean; n?: number }[], repo: string | null = REPO): string => {
  const text = missionSessionsArchiveText(all, repo)
  expect(text).not.toBeNull()
  return text ?? ''
}

test('terminal : contrôle à l’instant d’abord, puis l’entrée au sessionId exact, claude stop puis claude rm par son id court, sans option ni nom', () => {
  const text = textOf([{ title: '« A »', id: UUID }])
  expect(text).toContain(`la discussion de la mission « A » (id de session ${UUID})`)
  expect(text).toContain('cette mission est archivée')
  expect(text).not.toContain('livrée')
  // Le clic vaut accord : rien ne se demande.
  expect(text).toContain('Mon clic d’archivage vaut mon accord pour fermer cette discussion : ne me le demande pas.')
  expect(text).not.toContain('demande-le-moi')
  // Le siège d'abord, puis le contrôle à l'instant, avant tout arrêt.
  expect(text).toContain('Si ta dernière ligne « COO seat » dit que tu ne tiens plus le siège, ne ferme rien')
  expect(text).toContain(`{"coordinate": {"toClose": ["${UUID}"]}}`)
  expect(text).toContain('seules celles que sa réponse rend se ferment, ne touche à aucune autre')
  expect(text.indexOf('"toClose"')).toBeLessThan(text.indexOf('claude stop'))
  // L'entrée exacte, ses cas, l'id court.
  expect(text).toContain('prends l’entrée dont le "sessionId" est exactement cet id ; aucune : absente, rien à faire (si l’outil archive_session est ici')
  expect(text).toContain('à la main si elle est encore là) ; plus d’une : rien, dis-le')
  // Dans l'app, un UUID que claude agents ne liste pas est peut-être une discussion de l'app : rendue absente, mais dite.
  expect(text).toContain('rends-la absente avec "why": "introuvable au terminal" et dis-moi en une ligne de l’archiver à la main si elle est encore là')
  // Seule une session au repos se ferme : tout autre status la remet à plus tard (un tour ou une tâche en cours).
  expect(text).toContain('Une entrée qui a encore un "pid" doit porter "status": "idle" et pas "state": "working" ("state": "blocked" d’une session qui a fini ne compte pas) : tout autre status (busy, absent, autre), ou "state": "working", la remet à plus tard, sans compte rendu pour elle')
  expect(text).toContain(`si son "cwd" (un \\ lu comme /) n’est pas exactement « ${REPO} », la racine du dépôt : claude stop <id> si elle a encore un "pid", jamais claude rm (il supprimerait son worktree), puis, l’entrée relue sans "pid", état « arrêtée seulement ».`)
  expect(text).toContain(`Si son "cwd" est exactement cette racine : claude stop <id> si elle a encore un "pid", puis, l’entrée relue sans "pid", claude rm <id> sans aucune option, état « fermée »`)
  // Une entrée déjà arrêtée ne passe à claude rm qu'à la racine du dépôt : jamais dans un worktree (A10).
  expect(text.match(/passe directement à claude rm/g)?.length).toBe(1)
  expect(text).toContain('une entrée à la racine du dépôt déjà sans "pid" passe directement à claude rm')
  expect(text).toContain('<id> est le champ "id" de cette entrée (lettres, chiffres, _ et -, sans - en tête, sinon rien)')
  expect(text).toContain('jamais le sessionId complet, jamais un nom ni un titre')
  expect(text).toContain('Si claude stop refuse, ou que l’entrée garde son "pid" après lui, remets-la à plus tard')
  // Sa propre discussion : jamais, avant toute étape.
  expect(text.indexOf('Jamais la discussion où tu tournes, même si son id correspond, au terminal comme dans l’app.')).toBeLessThan(text.indexOf('(1)'))
  // Jamais d'option, même suggérée par un refus ; un refus : arrêtée seulement.
  expect(text).toContain('Si claude rm refuse, l’état est « arrêtée seulement », avec la raison du refus ; n’ajoute jamais d’option à claude rm, même si son refus en suggère une')
  expect(text).not.toContain('--discard-unpushed')
  expect(text).not.toContain('--force')
  // Déjà arrêtée : directement claude rm ; absente : rendue absente.

  // Le compte rendu, en JSON valide, puis la ligne à la personne.
  expect(text).toContain('{"coordinate": {"discussionsClosed": [{"session": "<id de session>", "state": "<état>", "why": "<raison>"}]}}')
  expect(text).toContain('"state" vaut "closed" (fermée), "stopped" (arrêtée seulement), "app" (archivée dans l’app) ou "absent" (absente)')
  expect(text).toContain('aucune pour une discussion remise à plus tard')
  expect(text).toMatch(/Puis dis-moi en une ligne ce qui a été fermé, arrêté seulement, archivé dans l’app, absent ou laissé\.$/)
  expect(text.startsWith('/')).toBe(false)
})

test('app : archive_session, le clic cité comme accord, sans ligne de demande ; jamais la discussion où tourne le COO', () => {
  const text = textOf([{ title: '« A »', id: LOCAL }])
  expect(text).toContain(`(id de session ${LOCAL})`)
  expect(text).toContain('Pour un id local_…, dans l’app : archive-la par l’outil archive_session de l’app, avec une raison (« flow-board : mission archivée, discussion fermée »), en citant mon clic d’archivage dans le tableau de bord comme mon accord pour cette discussion, sans ligne de demande')
  expect(text).toContain('si l’app refuse en disant « no verdict », rappelle-la une seule fois avec l’entrée "session" exactement comme le refus la cite ; un second refus, ou tout autre refus : remets-la à plus tard, dis-le en une ligne ; s’il n’y a pas d’outil archive_session ici, remets-la à plus tard, dis-le en une ligne')
  expect(text).toContain('Jamais la discussion où tu tournes, même si son id correspond, au terminal comme dans l’app.')
  // L'ancienne rédaction (« au terminal, rien », l'accord demandé, la recherche « par le titre exact ») a disparu ; la
  // recherche par titre d'aujourd'hui, bornée à l'app, n'est proposée que pour un titre cherchable (tests plus bas).
  expect(text).not.toContain('ne fais rien et n’en dis rien')
  expect(text).not.toContain('l’outil d’archivage de l’app demande mon accord')
  expect(text).not.toContain('par le titre exact')
})

test('deux missions nées dans la même discussion : elle n’est nommée qu’une fois, avec les deux titres', () => {
  const text = textOf([{ title: '« A »', id: UUID }, { title: '« B »', id: UUID }])
  expect(text).toContain(`la discussion de la mission « A » ou « B » (id de session ${UUID})`)
  expect(text.split(UUID).length).toBe(3) // une fois nommée, une fois dans l'appel de contrôle
  expect(text).toContain('ces missions sont archivées')
  expect(text).toContain('sa discussion est à fermer')
})

test('plusieurs discussions : une seule demande, qui les nomme toutes et les contrôle toutes', () => {
  const text = textOf([{ title: '« A »', id: UUID }, { title: '« B »', id: LOCAL }, { title: '« C »', id: UUID2 }])
  expect(text).toContain(`« A » (id de session ${UUID}) ; la discussion de la mission « B » (id de session ${LOCAL}) ; la discussion de la mission « C » (id de session ${UUID2})`)
  expect(text).toContain(`{"coordinate": {"toClose": ["${UUID}", "${LOCAL}", "${UUID2}"]}}`)
  expect(text).toContain('leurs discussions sont à fermer')
  expect(text).toContain('Mon clic d’archivage vaut mon accord pour fermer chacune de ces discussions')
})

test('un id hors forme, un gabarit non rempli ou un id absent n’entrent ni dans le texte ni dans une commande', () => {
  expect(missionSessionsArchiveText([{ title: '« A »' }], REPO)).toBeNull()
  expect(missionSessionsArchiveText([{ title: '« A »', id: 'abc"; rm -rf ~' }], REPO)).toBeNull()
  expect(missionSessionsArchiveText([{ title: '« A »', id: '<id de session>' }], REPO)).toBeNull()
  expect(missionSessionsArchiveText([], REPO)).toBeNull()
  // Mêlé à un id valide : seul celui-là est nommé ; les trois missions archivées sont comptées.
  const text = textOf([{ title: '« A »', id: 'abc"; rm -rf ~' }, { title: '« B »', id: '<id>' }, { title: '« C »', id: UUID }])
  expect(text).not.toContain('rm -rf')
  expect(text).not.toContain('<id>"')
  expect(text).not.toContain('« A »')
  expect(text).not.toContain('« B »')
  // Trois missions archivées, une seule discussion nommée.
  expect(text).toContain('ces missions sont archivées dans le tableau de bord ; sa discussion est à fermer')
  expect(text).toContain(`{"coordinate": {"toClose": ["${UUID}"]}}`)
})

test('la racine du dépôt : celle d’un worktree remonte au dépôt ; hors forme, claude stop seul pour toutes', () => {
  expect(closingRepo('/Users/moi/projet')).toBe('/Users/moi/projet')
  expect(closingRepo('/Users/moi/projet/.claude/worktrees/groupe-x')).toBe('/Users/moi/projet')
  expect(closingRepo('C:\\proj')).toBe('C:/proj')
  for (const bad of ['', 'relatif/projet', '/a\nb', '/a « b »', '/a/$(x)', '/a/`x`', 42, undefined]) expect(closingRepo(bad)).toBeNull()
  const text = textOf([{ title: '« A »', id: UUID }], null)
  expect(text).toContain('la racine du dépôt n’est pas sûre ici : pour chacune, claude stop <id> si elle a encore un "pid", jamais claude rm (il supprimerait son worktree), puis, l’entrée relue sans "pid", état « arrêtée seulement »')
  expect(text).not.toContain('pas exactement « ')
  // Aucune branche ne mène à claude rm.
  expect(text).not.toContain('claude rm <id>')
  expect(text).not.toContain('passe directement à claude rm')
})

test('la demande refusée à l’envoi : rien n’est perdu, le toast dit que le COO la fermera à son prochain tour, et le relevé suivant la porte', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const a = delivered(T0, 'Mission A', UUID)
  writeBoard(w, x => ({ ...x, runs: [a] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  w.submit.drop = true
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: `coo-card-archive-${retroCardId(a.id)}` })
  await view.unmount()
  await settle(clock, 2)
  w.submit.drop = false
  expect(stored(w).runs.find(r => r.id === a.id)!.archivedAt).toBeDefined()
  const toast = w.toasts.find(t => t.includes('La demande de fermer sa discussion n’est pas partie')) ?? ''
  expect(toast).toContain('Le COO fermera sa discussion à son prochain tour.')
  expect(toast).not.toContain('à la main')
  expect(toast).not.toContain('reclique')
  // Le relevé suivant porte la discussion.
  const next = JSON.stringify(await $.prompt.submit({ text: 'et ?', origin: { kind: 'composer' } } as any))
  expect(next).toContain('Discussions to close')
  expect(next).toContain(`(id de session ${UUID})`)
})

test('de bout en bout : le clic archive, la demande part, le contrôle rend la discussion, le compte rendu écrit la trace, et le relevé suivant ne la porte plus', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const a = delivered(T0, 'Mission A', UUID)
  writeBoard(w, x => ({ ...x, runs: [a] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const before = w.prompts.length
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: `coo-card-archive-${retroCardId(a.id)}` })
  await view.unmount()
  await settle(clock, 2)
  const asks = w.prompts.slice(before).filter(t => t.includes('"toClose"'))
  expect(asks.length).toBe(1)
  expect(asks[0]).toContain(`la discussion de la mission « Mission A » (id de session ${UUID})`)
  const call = async (input: unknown) => String(((await $.tool.call({ tool: 'mcp__flow-board__flow', coordinate: input } as any)) as any).result)
  expect(await call({ toClose: [UUID] })).toContain(`Discussions still to close: "${UUID}"`)
  expect(await call({ discussionsClosed: [{ session: UUID, state: 'closed' }] })).toContain('Recorded: 1 discussion(s)')
  const next = JSON.stringify(await $.prompt.submit({ text: 'et ?', origin: { kind: 'composer' } } as any))
  expect(next).toContain('COO statement')
  expect(next).not.toContain('Discussions to close')
})

test('l’écriture de « ✓ Tout archiver (2) » différée : le toast dit que le COO fermera les seules discussions que la liste des discussions à fermer rend', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const a = delivered(T0, 'Mission A', UUID)
  // Née dans une discussion encore au travail sur une autre mission : jamais nommée, même au toast.
  const b = delivered(T0, 'Mission B', LOCAL)
  const busy = { ...newRun('implement', T0, 'Autre'), owner: LOCAL }
  writeBoard(w, x => ({ ...x, runs: [a, b, busy] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  w.probe.refuseBoard = text => text.includes('Mission archivée')
  const before = w.prompts.length
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: 'coo-archive-all' })
  await view.unmount()
  await settle(clock, 2)
  w.probe.refuseBoard = undefined
  const toast = w.toasts.find(t => t.includes('L’archivage n’est peut-être pas encore écrit')) ?? ''
  expect(toast).toContain('Le COO fermera sa discussion à son prochain tour.')
  expect(toast).not.toContain('à la main')
  expect(w.prompts.slice(before).some(t => t.includes('"toClose"'))).toBe(false)
})

test('l’id passé : bornIn, puis owner, le premier en forme ; jamais celui d’ici ni celui d’une autre mission non archivée', () => {
  const run = delivered(T0, 'M')
  expect(missionSessionId(run, [run], LOCAL)).toBeUndefined()
  expect(missionSessionId({ ...run, bornIn: 'pas-un-id', owner: UUID }, [run], LOCAL)).toBe(UUID)
  expect(missionSessionId({ ...run, bornIn: UUID, owner: 'local_autre' }, [run], LOCAL)).toBe(UUID)
  // La discussion d'ici (le COO) : jamais nommée, même par son titre.
  expect(missionSessionId({ ...run, bornIn: LOCAL }, [run], LOCAL)).toBeNull()
  // Partagée avec une mission encore au travail : jamais nommée ; avec une mission archivée, si.
  const other = { ...newRun('implement', T0, 'Autre'), owner: UUID }
  expect(missionSessionId({ ...run, bornIn: UUID }, [run, other], LOCAL)).toBeNull()
  expect(missionSessionId({ ...run, bornIn: UUID }, [run, { ...other, status: 'done', archivedAt: T0 }], LOCAL)).toBe(UUID)
  // Archivée mais redevenue active, ou sans date d'archivage lisible : elle tient encore la discussion.
  expect(missionSessionId({ ...run, bornIn: UUID }, [run, { ...other, archivedAt: T0 }], LOCAL)).toBeNull()
  expect(missionSessionId({ ...run, bornIn: UUID }, [run, { ...other, status: 'done', archivedAt: null } as unknown as Run], LOCAL)).toBeNull()
})

test('« ✓ Tout archiver (2) » : une seule demande au Claude du COO, qui ne nomme que la discussion à l’id sûr', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const a = delivered(T0, 'Mission A', UUID)
  const b = delivered(T0, 'Mission B')
  writeBoard(w, x => ({ ...x, runs: [a, b] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const before = w.prompts.length
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: 'coo-archive-all' })
  await view.unmount()
  await settle(clock, 2)
  expect(stored(w).runs.every(r => r.archivedAt !== undefined)).toBe(true)
  const asks = w.prompts.slice(before).filter(t => t.includes('"toClose"'))
  expect(asks.length).toBe(1)
  expect(asks[0]).toContain(`la discussion de la mission « Mission A » (id de session ${UUID})`)
  expect(asks[0]).toContain(`{"coordinate": {"toClose": ["${UUID}"]}}`)
  // Sans id sûr, la discussion de B n'est ni nommée ni cherchée par son titre.
  expect(asks[0]).not.toContain('Mission B')
})

test('rien d’archivé (liste changée) : aucune demande d’archiver une discussion', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const a = delivered(T0, 'Mission A', UUID)
  writeBoard(w, x => ({ ...x, runs: [a] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  w.probe.onBoardRead = () => {
    w.probe.onBoardRead = undefined
    writeBoard(w, x => ({ ...x, runs: [...x.runs, delivered(T0, 'Mission C')] }))
  }
  const before = w.prompts.length
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: `coo-card-archive-${retroCardId(a.id)}` })
  await view.unmount()
  await settle(clock, 2)
  expect(w.toasts.some(t => t.includes("La liste a changé depuis : rien n'est archivé"))).toBe(true)
  expect(stored(w).runs.find(r => r.id === a.id)!.archivedAt).toBeUndefined()
  expect(w.prompts.slice(before).some(t => t.includes('"toClose"'))).toBe(false)
})

test('le clic met ses discussions en tête de la tâche des fermetures : 30 discussions plus anciennes en attente ne coupent pas la sienne, 30 au plus, et le contrôle la rend', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const old = Array.from({ length: 30 }, (_, i) => {
    const r = delivered(T0, `Ancienne ${i}`, `${String(i).padStart(8, '0')}-3d4a-4b5c-8d9e-0f1a2b3c4d5e`)
    return { ...r, archivedAt: T0 - 20_000, archivedBy: { by: 'clic', at: T0 - 20_000 } } as Run
  })
  const a = delivered(T0, 'Mission A', UUID)
  writeBoard(w, x => ({ ...x, runs: [...old, a] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const before = w.prompts.length
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: `coo-card-archive-${retroCardId(a.id)}` })
  await view.unmount()
  await settle(clock, 2)
  const asks = w.prompts.slice(before).filter(t => t.includes('"toClose"'))
  expect(asks.length).toBe(1)
  // La tâche « fermetures » du pas à pas : la discussion du clic d'abord, puis les plus anciennes, 30 au plus (la 30e attend).
  expect(asks[0]).toContain(`{"coordinate": {"toClose": ["${UUID}", `)
  expect(asks[0]).toContain('Ancienne 28')
  expect(asks[0]).not.toContain('Ancienne 29')
  // Les appels que la demande dicte, rejoués : le contrôle la rend, le compte rendu écrit sa trace.
  const call = async (input: unknown) => String(((await $.tool.call({ tool: 'mcp__flow-board__flow', coordinate: input } as any)) as any).result)
  expect(await call({ toClose: [UUID] })).toContain(`Discussions still to close: "${UUID}"`)
  expect(await call({ discussionsClosed: [{ session: UUID, state: 'closed' }] })).toContain('Recorded: 1 discussion(s)')
})

test('une mission archivée que la liste ne rend pas (discussion de l’autre surface) : aucune demande, et le toast ne promet rien', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  // Le COO tourne au terminal (session-A) : une discussion de l'app ne se ferme pas d'ici.
  const a = delivered(T0, 'Mission A', LOCAL)
  writeBoard(w, x => ({ ...x, runs: [a] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const before = w.prompts.length
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: `coo-card-archive-${retroCardId(a.id)}` })
  await view.unmount()
  await settle(clock, 2)
  expect(stored(w).runs.find(r => r.id === a.id)!.archivedAt).toBeDefined()
  expect(w.prompts.slice(before).some(t => t.includes('"toClose"'))).toBe(false)
  expect(w.toasts.some(t => t.includes('Le COO fermera'))).toBe(false)
})

test('l’écriture différée de deux missions nées dans la même discussion : le toast parle d’une seule discussion', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const a = delivered(T0, 'Mission A', UUID)
  const b = delivered(T0, 'Mission B', UUID)
  writeBoard(w, x => ({ ...x, runs: [a, b] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  w.probe.refuseBoard = text => text.includes('Mission archivée')
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: 'coo-archive-all' })
  await view.unmount()
  await settle(clock, 2)
  w.probe.refuseBoard = undefined
  const toast = w.toasts.find(t => t.includes('L’archivage n’est peut-être pas encore écrit')) ?? ''
  expect(toast).toContain('Le COO fermera sa discussion à son prochain tour.')
  expect(toast).not.toContain('leurs discussions')
})

// ─── Dans l'app : l'id d'app gardé au lancement, la recherche par titre, le rappel « no verdict » ──────────────────────

const APP = 'local_7c1e5a'
/** La discussion du COO, au terminal : un UUID, comme celles qu'il ferme. */
const COO = '9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f'

test('app : une discussion nommée avec son id d’app le cherche dans list_sessions ; au repos et seule de son titre et dossier, archive_session avec son label', () => {
  const text = textOf([{ title: '« A »', id: UUID, app: APP }])
  expect(text).toContain(`la discussion de la mission « A » (id de session ${UUID}, id d’app ${APP})`)
  expect(text).toContain('(2a) Pour une discussion nommée avec un id d’app, quand l’outil archive_session est ici : lis list_sessions avec "limit": 1000')
  expect(text).toContain('prends la ligne dont le "sessionId" est exactement cet id d’app ; aucune : rends-la absente avec "why": "introuvable dans l’app" et dis-moi en une ligne de l’archiver à la main si elle est encore là')
  // La condition prise par la personne : aucune autre ligne de même titre et même dossier, sinon rien par cet id.
  expect(text).toContain('si une autre ligne porte exactement le même "title" et le même "cwd" qu’elle, n’archive rien par cet id : rends-la absente avec "why": "même titre qu’une autre session de l’app" et dis-moi en une ligne de l’archiver à la main')
  expect(text).toContain('au travail ("isRunning" vrai, ou "state" "working") : remets-la à plus tard, dis-le en une ligne')
  expect(text).toContain('avec cet id d’app en "session_id" et, en entrée "session", son "label" exactement comme list_sessions le donne, en citant mon clic d’archivage dans le tableau de bord comme mon accord pour cette discussion, sans ligne de demande ; état « archivée dans l’app »')
  // Une liste coupée ne prouve rien.
  expect(text).toContain('1000 lignes ou plus : la liste est coupée, n’en conclus rien, remets-la à plus tard')
  // Pas de cascade vers une autre recherche, et le terminal garde l'étape d'aujourd'hui.
  expect(text).toContain('Les étapes (2) et (2b) ne la reprennent pas ; sans outil archive_session ici, l’étape (2) seule, par son id de session.')
  expect(text.indexOf('(2a)')).toBeLessThan(text.indexOf('(2) Pour un id de session en UUID'))
  expect(text.indexOf('"toClose"')).toBeLessThan(text.indexOf('(2a)'))
  // Le compte rendu : toujours l'UUID du contrôle.
  expect(text).toContain('"session" est toujours l’id de session de la discussion tel que le contrôle (1) le rend, jamais un id local_… lu dans list_sessions ni un id d’app')
  // Sans titre cherchable : pas d'étape (2b).
  expect(text).not.toContain('(2b) Pour')
  expect(text).not.toContain('par le titre exact')
  // La racine du dépôt n'y joue pas : l'étape vaut aussi sans elle.
  expect(textOf([{ title: '« A »', id: UUID, app: APP }], null)).toContain('(2a) Pour une discussion nommée avec un id d’app')
})

test('app : un id d’app ne vaut que pour une discussion notée par un UUID, en forme, et seul porté', () => {
  // Une discussion déjà notée par un id local_… : l'étape (3) d'aujourd'hui, sans id d'app.
  const local = textOf([{ title: '« A »', id: LOCAL, app: APP }])
  expect(local).toContain(`(id de session ${LOCAL})`)
  expect(local).not.toContain('(2a)')
  // Hors forme : ignoré.
  expect(textOf([{ title: '« A »', id: UUID, app: 'local_x"; rm' }])).not.toContain('id d’app')
  expect(textOf([{ title: '« A »', id: UUID, app: UUID2 }])).not.toContain('id d’app')
  // Deux missions de la même discussion, deux ids d'app : aucun.
  expect(textOf([{ title: '« A »', id: UUID, app: APP }, { title: '« B »', id: UUID, app: 'local_9d9d9d' }])).not.toContain('id d’app')
})

test('app : sans id d’app, un titre cherchable fait chercher dans list_sessions la discussion que claude agents donne sans id, par son seul pid', () => {
  const text = textOf([{ title: '« A »', id: UUID, byTitle: true }])
  expect(text).toContain(`la discussion de la mission « A » (id de session ${UUID}), titre cherchable dans l’app : « A »`)
  expect(text).toContain('Lis l’étape (2b) avant d’appliquer l’étape (2) : elle en change l’issue pour une discussion qui a un titre cherchable.')
  // Seulement depuis une entrée de claude agents qui porte un "pid" : aucune entrée garde l'issue d'avant (absente).
  // Un "pid" qu'une autre entrée porte aussi (le même processus sur un autre transcript, après un /clear) ne relie rien.
  expect(text).toContain('(2b) Pour une discussion nommée avec un titre cherchable dans l’app, quand l’outil archive_session est ici et que l’étape (2) a trouvé une seule entrée sans champ "id" en forme, qui porte un "pid" qu’aucune autre entrée de claude agents --json --all ne porte (un même processus qui tient un autre transcript, après un /clear, ne relie rien) et a passé le contrôle du "pid" ci-dessus : cherche-la d’abord dans l’app, avant la suite de l’étape (2) pour elle.')
  expect(text).not.toContain('n’a trouvé aucune entrée')
  expect(text).toContain('Lis list_sessions avec "limit": 1000 ; 1000 lignes ou plus : la liste est coupée, ne cherche rien.')
  // Le titre seul ne relie jamais : la ligne porte le même "pid" que l'entrée.
  expect(text).toContain(`Une ligne correspond quand son "title" est exactement un de ses titres cherchables, sans les « », que son "cwd" (un \\ lu comme /) est exactement « ${REPO} », et qu’elle porte un "pid" égal à celui de cette entrée : le titre seul ne suffit jamais, une ligne sans "pid", ou d’un autre "pid", ne correspond pas.`)
  expect(text).toContain('Une seule ligne : au travail ("isRunning" vrai, ou "state" "working") : remets-la à plus tard, dis-le en une ligne ; au repos, archive-la par l’outil archive_session de l’app')
  expect(text).toContain('avec son "sessionId" en "session_id" et, en entrée "session", son "label" exactement comme list_sessions le donne')
  // Rien trouvé : l'issue d'avant pour une entrée sans champ "id" (rien au clic, remise dans la tâche), jamais absente.
  expect(text).toContain('Aucune ligne, plusieurs, ou une liste coupée : n’archive rien et ne la rends pas absente (elle tourne encore) : pour cette entrée sans champ "id", rien, dis-le en une ligne.')
  const task = missionSessionsArchiveText([{ title: '« A »', id: UUID, byTitle: true }], REPO, 'click', true) ?? ''
  expect(task).toContain('ne la rends pas absente (elle tourne encore) : pour cette entrée sans champ "id", remets-la à plus tard, état « remise », dis-le en une ligne.')
  expect(text.indexOf('(2) Pour un id de session en UUID')).toBeLessThan(text.indexOf('(2b) Pour'))
  expect(text.indexOf('(2b) Pour')).toBeLessThan(text.indexOf('(3) Pour un id local_…'))
  // Jamais une commande du terminal construite d'un titre : claude stop et claude rm ne prennent que le champ "id".
  expect(text).toContain('jamais le sessionId complet, jamais un nom ni un titre')
  expect(text).not.toContain('par le titre exact')
  expect(text).not.toContain('(2a)')
  // Sans racine sûre : aucune recherche par titre.
  const unsure = textOf([{ title: '« A »', id: UUID, byTitle: true }], null)
  expect(unsure).not.toContain('titre cherchable')
  expect(unsure).not.toContain('(2b)')
  // Une discussion notée par un id local_… : jamais.
  expect(textOf([{ title: '« A »', id: LOCAL, byTitle: true }])).not.toContain('titre cherchable')
})

test('app : deux missions d’une discussion, une seule au titre cherchable : seul son titre est cherché', () => {
  const text = textOf([{ title: '« A »', id: UUID, byTitle: true }, { title: '« B »', id: UUID }])
  expect(text).toContain(`la discussion de la mission « A » ou « B » (id de session ${UUID}), titre cherchable dans l’app : « A »`)
  expect(text).not.toContain('cherchable dans l’app : « A » ou « B »')
})

test('app : le numéro noté de la mission ajoute « M51 <titre> » aux titres cherchables, aux mêmes conditions, et rien d’autre ne change', () => {
  const bare = textOf([{ title: '« A »', id: UUID, byTitle: true }])
  const text = textOf([{ title: '« A »', id: UUID, byTitle: true, n: 51 }])
  expect(text).toContain(`la discussion de la mission « A » (id de session ${UUID}), titre cherchable dans l’app : « A » ou « M51 A »`)
  // Le seul écart de tout le texte : ce second titre. Ni claude stop ni claude rm ne partent d'un titre.
  expect(text.replace(' ou « M51 A »', '')).toBe(bare)
  // Un numéro hors forme, ou un titre qui n'est pas cherchable : rien de plus.
  for (const n of [0, 1.5, 100_000, Number.NaN]) expect(textOf([{ title: '« A »', id: UUID, byTitle: true, n }]), String(n)).toBe(bare)
  expect(textOf([{ title: '« A »', id: UUID, n: 51 }])).toBe(textOf([{ title: '« A »', id: UUID }]))
  expect(textOf([{ title: '« A »', id: LOCAL, byTitle: true, n: 51 }])).not.toContain('M51')
  expect(textOf([{ title: '« A »', id: UUID, byTitle: true, n: 51 }], null)).not.toContain('M51')
  // Deux missions d'une même discussion : chacune son numéro, jamais celui de l'autre.
  const two = textOf([{ title: '« A »', id: UUID, byTitle: true, n: 51 }, { title: '« B »', id: UUID, byTitle: true, n: 60 }])
  expect(two).toContain('titre cherchable dans l’app : « A » ou « M51 A » ou « B » ou « M60 B »')
})

test('sans id d’app ni titre cherchable, les étapes (1) et (2) sont celles d’avant ; l’étape (3) rappelle une fois un refus « no verdict »', () => {
  const text = textOf([{ title: '« A »', id: UUID }, { title: '« B »', id: LOCAL }])
  expect(text).not.toContain('(2a)')
  expect(text).not.toContain('(2b)')
  expect(text).not.toContain('titre cherchable')
  expect(text).not.toContain('"session" est toujours')
  expect(text).toContain('rends-la absente avec "why": "introuvable au terminal" et dis-moi en une ligne de l’archiver à la main si elle est encore là) ; plus d’une : rien, dis-le')
  expect(text).toContain('état « archivée dans l’app » ; si l’app refuse en disant « no verdict », rappelle-la une seule fois avec l’entrée "session" exactement comme le refus la cite ; un second refus, ou tout autre refus : remets-la à plus tard, dis-le en une ligne ; s’il n’y a pas d’outil archive_session ici, remets-la à plus tard, dis-le en une ligne.')
  // La tâche des fermetures : la remise se déclare.
  const task = missionSessionsArchiveText([{ title: '« A »', id: LOCAL }], REPO, 'click', true) ?? ''
  expect(task).toContain('un second refus, ou tout autre refus : remets-la à plus tard, état « remise », dis-le en une ligne')
})

/** Une mission archivée par un clic, née dans `bornIn`, au titre donné. */
const archivedRun = (title: string, bornIn: string): Run => ({ ...delivered(T0, title, bornIn), archivedAt: T0 - 10_000, archivedBy: { by: 'clic', at: T0 - 10_000 } }) as Run

test('le titre cherchable : unique dans tout le fichier, archivé ou non, non vide, et cité tel quel ; les deux copies doivent le donner', () => {
  const a = archivedRun('Mission A', UUID)
  expect(discussionsToClose([a], [], COO)[0]?.runs[0]?.titleUnique).toBe(true)
  // Une autre mission de même titre, active ou archivée, même hors de la liste : plus cherchable.
  const twin = { ...newRun('implement', T0, 'Mission A'), owner: UUID2 }
  expect(discussionsToClose([a, twin], [], COO).map(d => d.runs[0]?.titleUnique)).toEqual([undefined])
  const archivedTwin = archivedRun('Mission A', UUID2)
  expect(discussionsToClose([a, archivedTwin], [], COO, false, new Set([a.id])).map(d => d.runs[0]?.titleUnique)).toEqual([undefined])
  // Un titre vide ou fait de blancs : jamais.
  expect(discussionsToClose([archivedRun('  ', UUID)], [], COO).map(d => d.runs[0]?.titleUnique)).toEqual([undefined])
  // Les deux copies : un doublon dans une seule suffit à l'ôter.
  expect(discussionsToCloseBoth([a], [a], [], COO)[0]?.runs[0]?.titleUnique).toBe(true)
  expect(discussionsToCloseBoth([a], [a, archivedTwin], [], COO).map(d => d.runs[0]?.titleUnique)).toEqual([undefined])
  expect(discussionsToCloseBoth([a, archivedTwin], [a], [], COO).map(d => d.runs[0]?.titleUnique)).toEqual([undefined])
  // Cité tel quel seulement.
  expect(isTitleSearchable({ title: 'Mission A', titleUnique: true }, '« Mission A »')).toBe(true)
  expect(isTitleSearchable({ title: 'Mission A' }, '« Mission A »')).toBe(false)
  expect(isTitleSearchable({ title: ' ', titleUnique: true }, '«   »')).toBe(false)
  expect(isTitleSearchable({ title: 'Mission A', titleUnique: true }, '« Mission  A »')).toBe(false)
})

test('le numéro noté suit la mission dans la liste à fermer, en forme seulement ; les deux copies doivent donner le même', () => {
  const at = T0 - 60_000
  const a = archivedRun('Mission A', UUID)
  const numbered = (n: unknown): Run => ({ ...a, shortNumber: { n, at } }) as Run
  expect(discussionsToClose([numbered(51)], [], COO)[0]?.runs[0]?.n).toBe(51)
  for (const n of ['51', 0, 100_000]) expect(discussionsToClose([numbered(n)], [], COO)[0]?.runs[0], String(n)).not.toHaveProperty('n')
  expect(discussionsToClose([a], [], COO)[0]?.runs[0]).not.toHaveProperty('n')
  expect(discussionsToCloseBoth([numbered(51)], [numbered(51)], [], COO)[0]?.runs[0]?.n).toBe(51)
  for (const [here, there] of [[numbered(51), numbered(52)], [numbered(51), a], [a, numbered(51)]] as const) {
    const run = discussionsToCloseBoth([here], [there], [], COO)[0]?.runs[0]
    expect(run?.id).toBe(a.id)
    expect(run).not.toHaveProperty('n')
  }
  // Un titre porté par deux missions n'est pas cherchable, numéro ou non.
  const twin = { ...newRun('implement', T0, 'Mission A'), status: 'done' } as Run
  expect(closeTaskText(discussionsToClose([numbered(51)], [], COO), REPO)).toContain('titre cherchable dans l’app : « Mission A » ou « M51 Mission A »')
  expect(closeTaskText(discussionsToClose([numbered(51), twin], [], COO), REPO)).not.toContain('titre cherchable')
})

test('la tâche des fermetures : un titre de plus de 80 signes, avec « » ou une fin de ligne, ou porté par deux missions, n’est pas cherchable', () => {
  const close = (title: string, others: Run[] = []): string => {
    const run = archivedRun(title, UUID)
    return closeTaskText(discussionsToClose([run, ...others], [], COO), REPO) ?? ''
  }
  expect(close('Mission A')).toContain('titre cherchable dans l’app : « Mission A »')
  expect(close('M'.repeat(81))).not.toContain('titre cherchable')
  expect(close('Mission « A »')).not.toContain('titre cherchable')
  expect(close('Mission\nA')).not.toContain('titre cherchable')
  expect(close('Mission A', [{ ...newRun('implement', T0, 'Mission A'), status: 'done' } as Run])).not.toContain('titre cherchable')
})

test('demande unique : un UUID que claude agents ne retrouve pas existe encore par son id d’app (jamais par son titre seul) ; tout autre cas, comme avant', () => {
  const text = unmarkedAskText([{ title: '« A »', id: UUID, app: APP }, { title: '« C »', id: UUID2, byTitle: true }], REPO, 0) ?? ''
  expect(text).toContain(`(id de session ${UUID}, id d’app ${APP})`)
  expect(text).toContain(`(id de session ${UUID2}), titre cherchable dans l’app : « C »`)
  expect(text).toContain('pour un id en UUID que claude agents ne retrouve pas, quand l’outil list_sessions est ici, elle existe encore si son id d’app est le "sessionId" d’une ligne de list_sessions (lue avec "limit": 1000) ; un id que tu ne peux pas retrouver ainsi alors que l’outil list_sessions est ici (dans l’app, une discussion de l’app peut porter un UUID que claude agents ne liste pas) compte comme existant encore')
  expect(text).not.toContain('y correspond par son titre')
  // La procédure suivie après le oui tapé est celle des étapes (2a) et (2b), ce oui cité comme accord.
  expect(text).toContain('(2a) Pour une discussion nommée avec un id d’app')
  expect(text).toContain('(2b) Pour une discussion nommée avec un titre cherchable')
  expect(text).toContain('en citant mon oui tapé dans cette discussion comme mon accord pour cette discussion')
  // Sans id d'app ni titre cherchable : la phrase d'avant, sans ajout.
  const plain = unmarkedAskText([{ title: '« A »', id: UUID }], REPO, 0) ?? ''
  expect(plain).not.toContain('que claude agents ne retrouve pas')
  expect(plain).toContain('la session de list_sessions qui a exactement cet id ; un id que tu ne peux pas retrouver ainsi')
})

test('de bout en bout : après le clic, le compte rendu « app » au nom de l’UUID écrit la trace ; au nom d’un id d’app, il est refusé et la discussion reste due', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const a = delivered(T0, 'Mission A', UUID)
  writeBoard(w, x => ({ ...x, runs: [a] }))
  await start($)
  await openCoo($, clock)
  await settle(clock, 6)
  const before = w.prompts.length
  const view = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...PANE })
  await pressAny(view, { key: `coo-card-archive-${retroCardId(a.id)}` })
  await view.unmount()
  await settle(clock, 2)
  const asks = w.prompts.slice(before).filter(t => t.includes('"toClose"'))
  expect(asks.length).toBe(1)
  // La racine du dépôt du monde des tests n'est pas sûre (''), d'où aucune recherche par titre ici : la tâche des
  // fermetures la porte, test « la tâche des fermetures : … » plus haut.
  expect(asks[0]).toContain(`la discussion de la mission « Mission A » (id de session ${UUID})`)
  const call = async (input: unknown) => String(((await $.tool.call({ tool: 'mcp__flow-board__flow', coordinate: input } as any)) as any).result)
  expect(await call({ toClose: [UUID] })).toContain(`Discussions still to close: "${UUID}"`)
  // Au nom de l'id d'app passé à archive_session : refusé, rien d'écrit, la discussion reste due.
  const refused = await call({ discussionsClosed: [{ session: APP, state: 'app' }] })
  expect(refused).toContain('Nothing is written.')
  expect(refused).toContain(`"${APP}"`)
  expect(await call({ toClose: [UUID] })).toContain(`Discussions still to close: "${UUID}"`)
  // Au nom de l'UUID : la trace, et le relevé suivant ne la porte plus.
  expect(await call({ discussionsClosed: [{ session: UUID, state: 'app' }] })).toContain('Recorded: 1 discussion(s)')
  const next = JSON.stringify(await $.prompt.submit({ text: 'et ?', origin: { kind: 'composer' } } as any))
  expect(next).not.toContain('Discussions to close')
})
