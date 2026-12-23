import { expect, test } from 'claude-code/testing'

import { archiveConsent, closingProcedure, closingRepo, closingScript, type CloseInput } from '../hooks/closing.ts'
import { activeRun } from '../hooks/basics.ts'
import { applyReport, closingText, emptyBoard, newRun, startLinkedGroups } from '../hooks/model.ts'
import type { Board, Run } from '../types'

// La fermeture d'un worker et son titre. Invariant : « La fermeture d'un worker n'arrête ni n'archive jamais une session
// que son seul titre désigne : sans id de session noté, une entrée de claude agents --json n'est retenue que si son
// dossier est le worktree du groupe, ou, sans git, le dossier du projet ; quand ce dossier ne se lit pas ou ne se cite
// pas sûrement, elle s'arrête et demande ; aucune condition d'aujourd'hui n'est retirée, et rien de plus ne mène à
// claude rm. »

const FOLDER = '/Users/moi/projet'
const SCRIPT = '/opt/poste/.claude/plugins/cache/m/flow-board/1.0.0/scripts/fermeture.mjs'
const run = (): Run => ({ ...newRun('implement', 1_000, 'Boutique'), id: 'm1', shortNumber: { n: 51, at: 2_000 } }) as Run
const group = { kind: 'group', id: 'A', name: 'Code' } as const
const close = (over: Partial<CloseInput>): string => closingProcedure({ run: run(), target: group, isRepo: false, hasReport: true, ...over })
/** Ce que Claude fait de chaque réponse à « quelle session fermer ? ». */
const ANSWERS = 'une session que je te nomme, ne l’arrête pas toi-même : demande-moi de la fermer ; une fois que je te dis qu’elle est fermée ou archivée, ou qu’il n’y en a aucune à fermer, envoie "state": "closed"'
/** Le texte sans le dossier du projet que nomment ses phrases d'archivage. */
const withoutFolder = (text: string): string => text.replaceAll(`du dossier de projet « ${FOLDER} » `, '')

/** Le script de fermeture et l’accord d’archivage d’un test ne passent pas au suivant. */
const fresh = (): void => {
  closingScript.path = null
  archiveConsent.at = null
}

test('sans git et sans id noté : l’entrée de claude agents --json n’est retenue que par son titre et son dossier ; aucune, ou plus d’une, rien ne s’arrête', () => {
  fresh()
  const text = close({ folder: FOLDER })
  expect(text).toContain('ne retiens que l’entrée dont le name commence par « M51 · Groupe A · »')
  expect(text).toContain(`et dont le cwd (un \\ lu comme /) est exactement « ${FOLDER} », le dossier du projet`)
  expect(text).toContain('le titre seul ne suffit jamais')
  expect(text).toContain('sans session de l’app de ce titre, aucune entrée retenue, ou plus d’une : n’arrête rien, dis-moi ce que tu as trouvé, demande-moi quelle session fermer et envoie "state": "stopped" avec cette raison')
  // Chaque réponse a sa suite, à l'archivage demandé comme à l'arrêt : sinon la même question revient sans fin.
  expect(text).toContain(`dans ces deux cas, ensuite : ${ANSWERS}`)
  // Ce que reçoit claude stop : l'id de l'entrée retenue, jamais un titre.
  expect(text).toContain('claude stop \'<id>\', <id> étant le champ "id" de l’entrée retenue (lettres, chiffres, _ et -, sans - en tête ; sinon n’arrête rien, dis-le-moi et envoie "state": "stopped" avec cette raison), jamais son sessionId complet, un nom ni un titre')
  // Une session de l'app, que seul son titre désignerait : la personne l'archive, pas Claude.
  // Même listée par claude agents avec le bon dossier, et avant tout claude stop ; au travail, rien ne se demande.
  expect(text).toMatch(/avant tout arrêt, regarde ListAgents : une session de ce titre qu’il montre en « Claude Desktop session », même à côté d’une entrée retenue, .*: n’arrête rien et ne l’archive pas toi-même ; busy, remets la fermeture à plus tard et n’envoie rien ; au repos, dis-moi ce que tu as trouvé, demande-moi d’archiver la session du dossier de projet « \/Users\/moi\/projet » dont le titre commence par « M51 · Groupe A · ».*, si c’est bien elle, et envoie "state": "app" avec cette raison ; si je te réponds que non et qu’une seule entrée est retenue, continue avec cette entrée ;.*claude stop '<id>'/)
  expect(text).not.toContain('archive_session')
  expect(text).not.toContain('claude rm')
})

test('sans git, sans id noté et sans dossier citable : aucune session ne se cherche par son titre, la fermeture s’arrête et demande', () => {
  fresh()
  for (const folder of [null, undefined, closingRepo('relatif/projet'), closingRepo('/a/«b»')]) {
    const text = close({ folder })
    expect(text).toMatch(/^Ne ferme pas le worker du groupe A \(Code\)/)
    expect(text).toContain('une session ne se cherche jamais par son seul titre')
    expect(text).toContain('Demande-moi quelle session fermer. Ne ferme rien : n’arrête aucune session')
    expect(text.endsWith(`envoie "state": "stopped" avec cette raison. Ensuite : ${ANSWERS}.`)).toBe(true)
    expect(text).not.toMatch(/claude agents|claude stop|archive_session|claude rm|M51|« Boutique · Groupe A/)
  }
})

test('sans git, avec un id noté du terminal : l’id seul désigne la session, son titre ne la cherche pas ; de l’app, Claude n’archive rien', () => {
  fresh()
  const text = close({ session: '178bd61c', folder: FOLDER })
  expect(withoutFolder(text)).toBe(close({ session: '178bd61c' }))
  expect(text).toContain('claude agents --json : son entrée (id \'178bd61c\') doit porter "status": "idle"')
  expect(text).toContain(`3) arrête-la : claude stop '178bd61c' (une session de l’app : son id de l’app n’est pas noté, n’archive rien, demande-moi d’archiver la session du dossier de projet « ${FOLDER} » dont le titre commence par « M51 · Groupe A · »`)
  expect(text).not.toContain('name commence par')
  expect(text).not.toContain('archive_session')
})

/** Le texte ramené à ses gestes : sans le dossier, et les deux façons de nommer la session réduites à une. */
const gestures = (text: string): string => withoutFolder(text).replaceAll('en nommant la session dont le titre commence par « M51', 'en nommant la session (titre qui commence par « M51').replaceAll('de l’archiver (la session dont le titre commence par', 'de l’archiver (titre qui commence par')

test('avec git, avec ou sans le script : le dossier du projet ne change que la façon de nommer la session à archiver', () => {
  fresh()
  for (const session of [undefined, '178bd61c', 'local_ab12']) {
    for (const script of [null, SCRIPT]) {
      closingScript.path = script
      const where = `${session} ${script}`
      const noted = session ? { session } : {}
      const text = close({ isRepo: true, folder: FOLDER, ...noted })
      const before = close({ isRepo: true, ...noted })
      const bare = (t: string): string => gestures(t).replaceAll('(titre qui commence par', '(').replaceAll('))', ')')
      expect(bare(text), where).toBe(bare(before))
      // Une session du terminal n'est retenue que par son worktree, jamais par le dossier du projet.
      if (script === null && !session?.startsWith('local_')) expect(text, where).toContain('retenue seulement si son cwd est <worktree>')
      expect(text, where).not.toContain(`le cwd (un \\ lu comme /) est exactement « ${FOLDER} »`)
    }
  }
})

test('avec git et sans script : sans id de l’app noté, Claude n’archive rien lui-même ; sans id du tout, claude stop reçoit l’id de l’entrée retenue', () => {
  fresh()
  for (const at of [null, Date.UTC(2026, 10, 2)]) {
    archiveConsent.at = at
    for (const session of [undefined, '178bd61c']) {
      const text = close({ isRepo: true, folder: FOLDER, ...(session ? { session } : {}) })
      expect(text).toContain('une session de l’app (point 6) : son id de l’app n’est pas noté, n’archive rien toi-même : écris-moi en clair')
      expect(text).toContain(`« Archive dans la liste des sessions de l’app Claude Desktop la session du dossier de projet « ${FOLDER} » dont le titre commence par « M51 · Groupe A · »`)
      expect(text).not.toMatch(/archive_session|mon accord pour/)
      expect(text.includes(`claude stop '<id>', <id> étant le champ "id" de l’entrée retenue`)).toBe(session === undefined)
    }
  }
})

test('claude rm : nulle part où il n’était pas ; jamais sans git, ni sans id noté, ni pour une session de l’app', () => {
  fresh()
  const runs = (text: string): number => (text.match(/claude rm '/g) ?? []).length
  for (const script of [null, SCRIPT]) {
    closingScript.path = script
    for (const session of [undefined, 'local_ab12']) for (const isRepo of [true, false]) for (const folder of [FOLDER, null]) expect([script, session, isRepo, folder, runs(close({ isRepo, folder, ...(session ? { session } : {}) }))]).toEqual([script, session, isRepo, folder, 0])
    for (const folder of [FOLDER, null]) expect([script, folder, runs(close({ isRepo: true, folder, session: '178bd61c' })) > 0, runs(close({ isRepo: false, folder, session: '178bd61c' }))]).toEqual([script, folder, true, 0])
  }
})

test('archiver une session de l’app, par l’outil comme à la main : le dossier du projet à côté du titre, l’id noté pour l’outil, dans les trois voies', () => {
  fresh()
  const named = `la session du dossier de projet « ${FOLDER} » dont le titre commence par « M51 · Groupe A · »`
  const ways = [{ isRepo: false }, { isRepo: true }, { isRepo: true, script: SCRIPT }]
  for (const { script, ...way } of ways as { isRepo: boolean; script?: string }[]) {
    for (const at of [null, Date.UTC(2026, 10, 2)]) {
      closingScript.path = script ?? null
      archiveConsent.at = at
      const text = close({ ...way, session: 'local_ab12', folder: FOLDER })
      // L'accord (à demander, ou donné d'avance), puis le geste à la main.
      expect(text.split(named).length - 1, JSON.stringify({ way, script, at })).toBe(2)
      expect(text).toContain('l’id \'local_ab12\' en "session_id"')
      // Le dossier d'un worker est son worktree : la phrase nomme le projet, jamais le cwd de la session.
      expect(text).not.toContain(`cwd est « ${FOLDER}`)
      const without = close({ ...way, session: 'local_ab12' })
      expect(without).not.toContain('du dossier de projet')
      expect(without).toContain(at === null ? 'en nommant la session (titre qui commence par « M51 · Groupe A · »' : 'il vaut pour la session dont le titre commence par « M51 · Groupe A · »')
      expect(without).toContain('l’id \'local_ab12\' en "session_id"')
    }
  }
})

test('les états que dictent ces refus, rejoués à l’outil : « stopped » puis « closed », « app » puis « closed »', () => {
  fresh()
  const r = { ...newRun('implement', 1_000, 'Boutique'), owner: 's' }
  const plan = { tickets: [{ id: 'a1', name: 'Un' }, { id: 'b1', name: 'Deux' }], groups: [{ id: 'A', name: 'Code', tickets: ['a1'] }, { id: 'B', name: 'Doc', tickets: ['b1'] }] }
  let board: Board = applyReport({ ...emptyBoard(FOLDER, 'p'), session: 's', deleted: [], runs: [r], activeId: r.id }, plan, 2_000).board
  board = startLinkedGroups(board, ['A'], 3_000)!.board
  board = applyReport(board, { set: [{ id: 'a1', status: 'done' }], returned: ['A'], security: { group: 'A', advised: false, why: 'texte seul' } }, 6_000).board
  const state = (b: Board): string | undefined => activeRun(b)!.groups!.find(g => g.id === 'A')!.delegated!.closing?.state
  for (const first of ['stopped', 'app'] as const) {
    const out = applyReport(board, { closed: [{ group: 'A', state: first, why: 'sans id noté' }] }, 6_100, { isRepo: false })
    expect(state(out.board)).toBe(first)
    // Tant qu'elle attend l'archivage, chaque réponse redit laquelle, par son titre et le dossier du projet.
    if (first === 'app') expect(applyReport(out.board, { note: 'point' }, 6_150, { isRepo: false }).text).toMatch(/the session to archive: la session du dossier de projet « \/Users\/moi\/projet » dont le titre commence par « Boutique · Groupe A · ».*; once the user says it is archived/)
    const done = applyReport(out.board, { closed: [{ group: 'A', state: 'closed' }] }, 6_200, { isRepo: false })
    expect([first, state(done.board)]).toEqual([first, 'closed'])
    expect(applyReport(done.board, { note: 'point' }, 6_300, { isRepo: false }).text).not.toMatch(/Close now|To archive in the app/)
  }
})

test('la réponse de l’outil donne le dossier du projet à chacune de ses fermetures', () => {
  fresh()
  const r = { ...newRun('implement', 1_000, 'Boutique'), owner: 's' }
  const plan = { tickets: [{ id: 'a1', name: 'Un' }, { id: 'b1', name: 'Deux' }], groups: [{ id: 'A', name: 'Code', tickets: ['a1'] }, { id: 'B', name: 'Doc', tickets: ['b1'] }] }
  let board: Board = applyReport({ ...emptyBoard(FOLDER, 'p'), session: 's', deleted: [], runs: [r], activeId: r.id }, plan, 2_000).board
  board = startLinkedGroups(board, ['A'], 3_000)!.board
  board = applyReport(board, { set: [{ id: 'a1', status: 'done' }], returned: ['A'] }, 6_000).board
  const closable = applyReport(board, { security: { group: 'A', advised: false, why: 'texte seul' } }, 6_100, { isRepo: false })
  expect(closable.text).toContain(`est exactement « ${FOLDER} », le dossier du projet`)
  // Un dossier qui ne se cite pas : rien ne se cherche.
  expect(applyReport({ ...closable.board, root: 'relatif' }, { note: 'point' }, 6_200, { isRepo: false }).text).toContain('Demande-moi quelle session fermer')
  // Lien repris par un nouvel envoi, session de l'app à archiver, pistes d'une phase : le même dossier.
  const active = activeRun(closable.board)!
  const text = (change: (x: any) => void): string => {
    const x = structuredClone(active) as any
    change(x)
    return closingText(x as Run, null, true, 'on', true, undefined, undefined, undefined, FOLDER)
  }
  const inApp = `la session du dossier de projet « ${FOLDER} » dont le titre commence par`
  expect(text(x => (x.groups[0].delegated.session = 'local_ab12')), 'groupe clos').toContain(inApp)
  expect(text(x => { x.groups[0].delegated.session = 'local_ab12'; x.groups[0].delegated.closing = { state: 'app', at: 6_200 } }), 'à archiver').toContain(inApp)
  // À archiver sans git : la session redite, pour un groupe, un envoi précédent (son titre à lui) et des pistes.
  const waiting = (change: (x: any) => void): string => {
    const x = structuredClone(active) as any
    change(x)
    return closingText(x as Run, null, false, 'on', true, undefined, undefined, undefined, FOLDER)
  }
  const archive = { state: 'app', at: 6_200 }
  expect(waiting(x => (x.groups[0].delegated.closing = archive))).toContain(`the session to archive: ${inApp} « Boutique · Groupe A · »`)
  expect(waiting(x => { x.groups[0].delegated.closing = archive; x.groups[0].delegated.seq = 2; delete x.groups[0].delegated.worktreeName; x.groups[0].linked = { at: 6_500, seq: 3 } })).toContain(`the session to archive: ${inApp} « Boutique · Groupe A (envoi 2) · »`)
  expect(waiting(x => { const p = x.phases[0]; p.skill = 'retro'; p.linked = { at: 6_500, session: 'local_ab13', closing: archive }; p.items = [{ id: '1', label: 'x', status: 'done' }] })).toContain(`the session to archive: ${inApp} « Boutique · Pistes · »`)
  expect(text(x => { x.groups[0].delegated.session = 'local_ab12'; x.groups[0].linked = { at: 6_500, seq: 2 } }), 'envoi précédent').toContain(inApp)
  expect(text(x => { const p = x.phases[0]; p.skill = 'retro'; p.linked = { at: 6_500, session: 'local_ab13' }; p.items = [{ id: '1', label: 'x', status: 'done' }] }), 'pistes').toMatch(new RegExp(`${inApp.replaceAll('/', '\\/')} « (?:M51|Boutique) · Pistes`))
})
