import { expect, test } from 'claude-code/testing'

import { APPROVED_MODES, approveLaunch, briefTarget, isBareAsk, isPlainPath, launchApproval, launchWords, noteLaunchScript, peekMissions, type ApprovalReader } from '../hooks/approbation.ts'
import { activeRun } from '../hooks/basics.ts'
import { briefFileName, launchScript } from '../hooks/closing.ts'
import { launchCard, launchCardName, launchCardText } from '../hooks/fiche-lancement.ts'
import { applyReport, emptyBoard, newRun, startLinkedGroups } from '../hooks/model.ts'
import { sharedPath, storeKey } from '../hooks/socle-session.ts'
import type { Board, Run } from '../types'
import { ch } from './corpus.mjs'

// La décision d'approuver la commande du script de lancement, un cas par forme. Invariant : « flow-board n'approuve
// jamais une commande Bash autre que la commande simple du script de lancement, depuis le fil principal de la
// discussion qui tient la mission, pour l'envoi d'un groupe qui attend encore sa session et que sa fiche nomme ;
// dans le doute, il rend le verdict du moteur sans y toucher. » Ces tests appellent la fonction de décision
// (`launchApproval`) et le hook entier (`approveLaunch`) avec un tableau, une fiche et un faux moteur composés ;
// les tests « monde », qui envoient un vrai groupe, sont dans `approbation-lancement.test.ts`.

const TMP = '/var/tmp/essai'
const SCRIPT = '/opt/poste/.claude/plugins/cache/m/flow-board/1.0.0/scripts/lancer-worker.mjs'

/** Le verdict du moteur sans règle pour `node <script>` : un « ask » nu. */
const ASK = { decision: 'ask', reason: 'This command requires approval' }

const LOT = {
  tickets: [
    { id: 'a1', name: 'Code', files: ['src/a.ts'] },
    { id: 'e1', name: 'Icône', files: ['assets/icon.svg'] },
  ],
  groups: [
    { id: 'A', name: 'Code', tickets: ['a1'], files: ['src/a.ts'] },
    { id: 'E', name: 'Icône', tickets: ['e1'], files: ['assets/icon.svg'] },
  ],
}

/** Une mission tenue par « s », ses groupes A et E envoyés à 3 000 ; `isRepo` : la fiche porte le worktree noté. */
const sentBoard = (): Board => {
  const run = { ...newRun('implement', 1_000, 'Boutique'), owner: 's' }
  const board: Board = applyReport({ ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }, LOT, 2_000).board
  return startLinkedGroups(board, ['A', 'E'], 3_000)!.board
}
const runOf = (board: Board): Run => activeRun(board)!
const BRIEF_AT = 3_500

/** Le brief du groupe, sa fiche telle que le mod l'écrit, et de quoi lire : `over` change la fiche lue ou le lecteur. */
const decision = (board: Board, group = 'E', over: { card?: (text: string) => string | null; reader?: Partial<ApprovalReader>; at?: number } = {}) => {
  const run = runOf(board)
  const name = briefFileName(run.id, group, over.at ?? BRIEF_AT)!
  const brief = `${TMP}/${name}`
  const own = launchCard(run, group, { model: 'opus', effort: 'medium', conception: 'high' }, true)
  const text = own ? launchCardText(own) : '{}'
  const asked: string[] = []
  const reader: ApprovalReader = {
    here: 's',
    stored: board,
    tempDir: TMP,
    now: 10_000,
    card: async path => {
      asked.push(path)
      return path === `${TMP}/${launchCardName(name)}` ? (over.card ? over.card(text) : text) : null
    },
    scriptReal: SCRIPT,
    folders: ['/proj'],
    isScriptIntact: true,
    // Le texte que le mod a gardé en écrivant la fiche, sous la clé de cet envoi seulement.
    written: async send => (send === `${run.id}/${group}/3000/1` ? text : null),
    ...over.reader,
  }
  const e = (command: string, more: Record<string, unknown> = {}) => ({ tool: 'Bash', input: { command }, ...more })
  return { run, brief, text, reader, asked, e, command: `node ${SCRIPT} ${brief}` }
}

test('décision : l’envoi qui attend, nommé par sa fiche : approuvé, et la clé rendue nomme la mission, le groupe, la date et le rang de l’envoi', async () => {
  const board = sentBoard()
  const d = decision(board)
  expect(await launchApproval(d.e(d.command), board, SCRIPT, d.reader)).toBe(`${d.run.id}/E/3000/1`)
  expect(d.asked).toEqual([d.brief.replace(/\.md$/, '.json')])
  // Le brief Fable du même envoi a sa fiche à lui.
  const fable = `${TMP}/${briefFileName(d.run.id, 'E', BRIEF_AT, true)}`
  expect(await launchApproval(d.e(`node ${SCRIPT} ${fable}`), board, SCRIPT, { ...d.reader, card: async path => (path === fable.replace(/\.md$/, '.json') ? d.text : null) })).toBe(`${d.run.id}/E/3000/1`)
})

test('décision : brief d’une autre mission, d’un groupe inconnu du plan, d’un groupe jamais envoyé, d’un nom hors forme ou hors du dossier temporaire : rien', async () => {
  const board = sentBoard()
  const d = decision(board)
  const id = d.run.id
  // Un groupe jamais envoyé : A et E du même plan, E seul envoyé.
  const run = { ...newRun('implement', 1_000, 'Boutique'), owner: 's' }
  const onlyE = startLinkedGroups(applyReport({ ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }, LOT, 2_000).board, ['E'], 3_000)!.board
  const never = decision(onlyE, 'A')
  expect(await launchApproval(never.e(never.command), onlyE, SCRIPT, { ...never.reader, card: async () => launchCardText({ mission: never.run.id, group: 'A', at: 3_000, seq: 1, title: 'Boutique · Groupe A · Code', worktree: 'groupe-boutique-A', model: 'opus', effort: 'medium', conception: 'high' }) })).toBeNull()
  const paths = [
    `${TMP}/${briefFileName('autre-mission', 'E', BRIEF_AT)}`,
    `${TMP}/${briefFileName(`${id}-x`, 'E', BRIEF_AT)}`,
    `${TMP}/${briefFileName(id.slice(0, -1), 'E', BRIEF_AT)}`,
    `${TMP}/${briefFileName(id, 'Z', BRIEF_AT)}`,
    `${TMP}/flow-board-brief-${id}-E-03500.md`,
    `${TMP}/flow-board-brief-${id}-E-${BRIEF_AT}.txt`,
    `${TMP}/flow-board-brief-${id}-E-${BRIEF_AT}.md.bak`,
    `${TMP}/flow-board-brief-${id}-E.md`,
    `${TMP}/flow-board-brief-${id}--${BRIEF_AT}.md`,
    `${TMP}/brief-${id}-E-${BRIEF_AT}.md`,
    `${TMP}/sous/${briefFileName(id, 'E', BRIEF_AT)}`,
    `/var/tmp/${briefFileName(id, 'E', BRIEF_AT)}`,
    `/var/tmp/essai2/${briefFileName(id, 'E', BRIEF_AT)}`,
    `/private${TMP}/${briefFileName(id, 'E', BRIEF_AT)}`,
    `${TMP}`,
    `${TMP}/`,
  ]
  for (const path of paths) expect([path, await launchApproval(d.e(`node ${SCRIPT} ${path}`), board, SCRIPT, { ...d.reader, card: async () => d.text })]).toEqual([path, null])
  // `briefTarget` seul : le groupe, l'heure et le nom du brief de cette mission.
  expect(briefTarget(d.brief, id, TMP)).toEqual({ group: 'E', at: BRIEF_AT, isFable: false, name: briefFileName(id, 'E', BRIEF_AT) })
  expect(briefTarget(d.brief, id, null)).toBeNull()
  expect(briefTarget(d.brief, id, '/var/tmp/mon essai')).toBeNull()
  expect(briefTarget(d.brief, 'pas un id !', TMP)).toBeNull()
})

test('décision : le brief d’un envoi précédent (son heure est antérieure à l’envoi qui attend) ou daté du futur : rien', async () => {
  const board = sentBoard()
  for (const at of [2_999, 0, 10_001]) {
    const d = decision(board, 'E', { at })
    expect([at, await launchApproval(d.e(d.command), board, SCRIPT, d.reader)]).toEqual([at, null])
  }
  for (const at of [3_000, 10_000]) {
    const d = decision(board, 'E', { at })
    expect([at, await launchApproval(d.e(d.command), board, SCRIPT, d.reader)]).toEqual([at, `${d.run.id}/E/3000/1`])
  }
  const odd = decision(board, 'E', { reader: { now: Number.NaN } })
  expect(await launchApproval(odd.e(odd.command), board, SCRIPT, odd.reader)).toBeNull()
})

test('décision : fiche absente, illisible, hors forme, ou dont une valeur n’est pas celle du texte gardé pour cet envoi : rien, un cas par valeur', async () => {
  const board = sentBoard()
  const base = decision(board)
  const card = JSON.parse(base.text)
  expect(Object.keys(card)).toEqual(['mission', 'group', 'at', 'seq', 'title', 'worktree', 'model', 'effort', 'conception'])
  const cases: [string, (text: string) => string | null][] = [
    ['absente', () => null],
    ['vide', () => ''],
    ['pas du JSON', () => '{'],
    ['une liste', () => '[]'],
    ['null', () => 'null'],
    ['une autre mission', () => launchCardText({ ...card, mission: 'autre-mission' })],
    ['un autre groupe', () => launchCardText({ ...card, group: 'A' })],
    ['une autre date d’envoi', () => launchCardText({ ...card, at: card.at - 1 })],
    ['un autre rang', () => launchCardText({ ...card, seq: 2 })],
    ['un autre titre', () => launchCardText({ ...card, title: `${card.title} bis` })],
    ['un titre d’option', () => launchCardText({ ...card, title: '--dangerously-skip-permissions' })],
    ['un autre worktree', () => launchCardText({ ...card, worktree: 'groupe-boutique-A' })],
    ['un worktree hors du dossier', () => launchCardText({ ...card, worktree: '../../ailleurs' })],
    ['sans worktree dans un dépôt', () => launchCardText({ mission: card.mission, group: card.group, at: card.at, seq: card.seq, title: card.title, model: card.model, effort: card.effort, conception: card.conception })],
    ['un modèle hors liste', () => launchCardText({ ...card, model: 'fable' })],
    ['un effort hors liste', () => launchCardText({ ...card, effort: 'max' })],
    ['une clé de plus', () => launchCardText({ ...card, extra: true } as any)],
    ['un autre ordre des clés', () => `${JSON.stringify({ group: card.group, mission: card.mission, at: card.at, seq: card.seq, title: card.title, worktree: card.worktree, model: card.model, effort: card.effort, conception: card.conception }, null, 2)}\n`],
    ['une autre mise en forme', text => JSON.stringify(JSON.parse(text))],
    ['du texte après', text => `${text}{"model":"sonnet"}`],
  ]
  for (const [name, change] of cases) {
    const d = decision(board, 'E', { card: change })
    expect([name, await launchApproval(d.e(d.command), board, SCRIPT, d.reader)]).toEqual([name, null])
  }
  // Une fiche réécrite avec un autre modèle ou un autre effort, même des listes : ce n'est plus le texte écrit.
  for (const [model, effort] of [['sonnet', 'medium'], ['sonnet', 'high'], ['opus', 'xhigh'], ['opus', 'high']] as const) {
    const d = decision(board, 'E', { card: () => launchCardText({ ...card, model, effort }) })
    expect([model, effort, await launchApproval(d.e(d.command), board, SCRIPT, d.reader)]).toEqual([model, effort, null])
  }
  // Témoin : la fiche telle qu'écrite.
  expect(await launchApproval(base.e(base.command), board, SCRIPT, base.reader)).toBe(`${base.run.id}/E/3000/1`)
})

test('décision : la fiche se compare au texte gardé pour cet envoi, lui seul : absent, illisible ou d’un autre envoi, rien ; ce que la mission dit depuis n’y change rien', async () => {
  const board = sentBoard()
  const d = decision(board)
  const key = `${d.run.id}/E/3000/1`
  const verdict = (written: ApprovalReader['written'], now: Board = board) => launchApproval(d.e(d.command), now, SCRIPT, { ...d.reader, stored: now, written })
  // Une session relancée depuis l'envoi, ou un envoi d'avant la mise à jour : aucun texte gardé.
  expect(await verdict(async () => null)).toBeNull()
  for (const odd of [undefined, '', 42, {}, [d.text]]) expect([odd, await verdict(async () => odd as unknown as string)]).toEqual([odd, null])
  // La clé demandée est celle de l'envoi qui attend, entière.
  const asked: string[] = []
  expect(await verdict(async send => (asked.push(send), d.text))).toBe(key)
  expect(asked).toEqual([key])
  // Un second envoi du même groupe : sa clé n'a pas l'ancien texte.
  const again: Board = { ...board, runs: board.runs.map(r => ({ ...r, groups: r.groups!.map(g => (g.id === 'E' ? { ...g, linked: { ...g.linked!, at: 3_200 } } : g)) })) }
  expect(await verdict(d.reader.written, again)).toBeNull()
  // Le numéro court noté, ou la mission renommée, depuis l'envoi : c'est le texte écrit qui compte ; une fiche au titre neuf n'est pas ce texte.
  for (const over of [{ shortNumber: { n: 51, at: 5_000 } }, { title: 'Boutique en ligne' }]) {
    const changed: Board = { ...board, runs: board.runs.map(r => ({ ...r, ...over }) as Run) }
    expect([over, await verdict(d.reader.written, changed)]).toEqual([over, key])
    const retitled = d.text.replace('"Boutique · Groupe E · Icône"', '"M51 · Groupe E · Icône"')
    expect(retitled).not.toBe(d.text)
    expect(await launchApproval(d.e(d.command), changed, SCRIPT, { ...d.reader, stored: changed, card: async () => retitled })).toBeNull()
  }
})

test('décision : le chemin du script ou du brief sous une autre forme du même chemin, un chemin de script non posé ou hors de sa garde : rien, un cas par forme', async () => {
  const board = sentBoard()
  const d = decision(board)
  const others = [
    `node ${SCRIPT.replace(/\//g, '\\')} ${d.brief}`,
    `node ${SCRIPT} ${d.brief.replace(/\//g, '\\')}`,
    `node ${SCRIPT.replace('/opt', '/OPT')} ${d.brief}`,
    `node ${SCRIPT} ${d.brief.replace('/var', '/VAR')}`,
    `node ${SCRIPT.replace('/scripts/', '/scripts/./')} ${d.brief}`,
    `node ${SCRIPT.replace('/scripts/', '/hooks/../scripts/')} ${d.brief}`,
    `node ${SCRIPT} ${d.brief.replace('/essai/', '/essai/./')}`,
    `node ${SCRIPT} ${d.brief.replace('/essai/', '/essai/../essai/')}`,
    `node ${SCRIPT} ${d.brief.replace('/essai/', '/essai//')}`,
    `node '${SCRIPT}' ${d.brief}`,
    `node "${SCRIPT}" ${d.brief}`,
    `node ${SCRIPT} '${d.brief}'`,
    `node ${SCRIPT} "${d.brief}"`,
    `node ${SCRIPT} ${d.brief.slice(1)}`,
    `node ${SCRIPT} ./${d.brief.slice(1)}`,
    `node ${SCRIPT} ~${d.brief}`,
    `node /tmp/lancer-worker.mjs ${d.brief}`,
    `node ${SCRIPT.replace('1.0.0', '1.0.1')} ${d.brief}`,
  ]
  for (const command of others) expect([command, await launchApproval(d.e(command), board, SCRIPT, d.reader)]).toEqual([command, null])
  // Sur un poste Windows : la lettre de lecteur d'une autre casse, ou la forme /c/ du même dossier.
  const win = 'C:/w/.claude/plugins/flow-board/scripts/lancer-worker.mjs'
  const winTmp = 'C:/w/AppData/Local/Temp'
  const name = briefFileName(d.run.id, 'E', BRIEF_AT)!
  const winReader: ApprovalReader = { ...d.reader, tempDir: winTmp, card: async path => (path === `${winTmp}/${launchCardName(name)}` ? d.text : null) }
  expect(await launchApproval(d.e(`node ${win} ${winTmp}/${name}`), board, win, winReader)).toBe(`${d.run.id}/E/3000/1`)
  for (const [script, dir] of [[win.replace('C:/', 'c:/'), winTmp], [win, winTmp.replace('C:/', 'c:/')], [win.replace('C:/', '/c/'), winTmp], [win, winTmp.replace('C:/', '/c/')], [win.replace(/\//g, '\\'), winTmp], [win, winTmp.replace(/\//g, '\\')]] as const) {
    expect([script, dir, await launchApproval(d.e(`node ${script} ${dir}/${name}`), board, win, winReader)]).toEqual([script, dir, null])
  }
  // Un nom court de Windows (« ~ ») dans le dossier temporaire : pas un chemin qui s'écrit dans une commande approuvée.
  const short = 'C:/w/APPDAT~1/Local/Temp'
  expect(await launchApproval(d.e(`node ${win} ${short}/${name}`), board, win, { ...d.reader, tempDir: short, card: async () => d.text })).toBeNull()
  // Le chemin du script non posé, hors de sa garde, ou à « ~ ».
  for (const script of [null, '', 'relatif/lancer-worker.mjs', '/a b/lancer-worker.mjs', '/a/../lancer-worker.mjs', '/a/b/autre.mjs', '/a/b~c/lancer-worker.mjs']) {
    expect([script, await launchApproval(d.e(`node ${script} ${d.brief}`), board, script, d.reader)]).toEqual([script, null])
  }
})

test('décision : une commande composée, même si elle contient la commande du script : rien, un cas par forme', async () => {
  const board = sentBoard()
  const d = decision(board)
  const one = d.command
  const composed = [
    `${one} && echo fini`,
    `${one}; rm -rf /tmp/x`,
    `${one} ; rm -rf /tmp/x`,
    `echo début && ${one}`,
    `${one} | tail -3`,
    `${one} > /tmp/sortie.log`,
    `${one} 2>&1`,
    `${one} &`,
    `${one} < /dev/null`,
    `${one} $(id)`,
    `${one} \`id\``,
    `${one} $HOME`,
    `X=1 ${one}`,
    `env ${one}`,
    `sudo ${one}`,
    `( ${one} )`,
    `${one}\nrm -rf /tmp/x`,
    `${one}\n`,
    `\n${one}`,
    `${one}\r`,
    `${one}\t--conception`,
    `${one} `,
    ` ${one}`,
    `${one}  --conception`,
    `node  ${SCRIPT} ${d.brief}`,
    `${one} # commentaire`,
    `${one} \\\n--conception`,
    `${one} --ajout ${TMP}/a.md;id`,
    `${one} --ajout ${TMP}/*.md`,
    `${one} --ajout ${TMP}/{a,b}.md`,
    `${one}${ch(0x2028)}--conception`,
    `${one}${ch(0xa0)}--conception`,
  ]
  for (const command of composed) expect([command, await launchApproval(d.e(command), board, SCRIPT, d.reader)]).toEqual([command, null])
  expect(composed.every(command => launchWords(command, SCRIPT) === null)).toBe(true)
  // Une commande démesurée n'est pas jugée.
  expect(launchWords(`${one} --ajout ${TMP}/${'a'.repeat(2000)}`, SCRIPT)).toBeNull()
})

test('décision : argument inconnu, donné deux fois, sans valeur, --effort quelle que soit sa valeur, --conception suivi d’une valeur, --ajout hors du dossier du brief ou d’un nom hors forme, --permission-mode bypassPermissions ou inconnu : rien, un cas par forme', async () => {
  const board = sentBoard()
  const d = decision(board)
  const one = d.command
  const bad = [
    `${one} --dangerously-skip-permissions`,
    `${one} --model opus`,
    `${one} -n titre`,
    `${one} autre.md`,
    `${one} ${d.brief}`,
    `${one} --effort`,
    `${one} --effort high`,
    `${one} --conception high`,
    `${one} --conception --conception`,
    `${one} --conception=high`,
    `${one} --Conception`,
    `${one} --conception --effort high`,
    `${one} --conception --ajout`,
    `${one} --ajout --conception`,
    `${one} --permission-mode --conception`,
    `${one} --conception ${TMP}/a.md`,
    `${one} --effort medium`,
    `${one} --effort xhigh`,
    `${one} --effort max`,
    `${one} --effort high --effort high`,
    `${one} --effort=high`,
    `${one} --permission-mode`,
    `${one} --permission-mode bypassPermissions`,
    `${one} --permission-mode Auto`,
    `${one} --permission-mode yolo`,
    `${one} --permission-mode auto --permission-mode plan`,
    `${one} --ajout`,
    `${one} --ajout ajout.md`,
    `${one} --ajout /etc/passwd`,
    `${one} --ajout /var/tmp/ajout.md`,
    `${one} --ajout ${TMP}/sous/ajout.md`,
    `${one} --ajout ${TMP}/../essai/ajout.md`,
    `${one} --ajout ${TMP}/`,
    `${one} --ajout ${TMP}`,
    `${one} --ajout ${TMP}/a+b.md`,
    `${one} --ajout ${TMP}/a@b`,
    `${one} --ajout ${TMP}/${'a'.repeat(201)}`,
    `${one} --ajout ${TMP}/a.md --ajout ${TMP}/b.md`,
  ]
  for (const command of bad) expect([command, await launchApproval(d.e(command), board, SCRIPT, d.reader)]).toEqual([command, null])
  // Témoins : les formes que le script accepte.
  for (const good of [`${one} --conception`, `${one} --conception --permission-mode auto`, `${one} --ajout ${TMP}/ajout_E-2.md`, `${one} --permission-mode plan --conception --ajout ${TMP}/a.md`]) {
    expect([good, await launchApproval(d.e(good), board, SCRIPT, d.reader)]).toEqual([good, `${d.run.id}/E/3000/1`])
  }
  expect(launchWords(`${one} --permission-mode plan --conception --ajout ${TMP}/a.md`, SCRIPT)).toEqual({ brief: d.brief, mode: 'plan', isDesign: true, addition: `${TMP}/a.md` })
})

test('décision : un spécialiste, un autre outil, une entrée hors forme, une discussion qui travaille pour une autre, une mission tenue ailleurs, archivée, en pause, sans mission active, une session déjà notée ou en conflit : rien', async () => {
  const board = sentBoard()
  const d = decision(board)
  const yes = `${d.run.id}/E/3000/1`
  expect(await launchApproval(d.e(d.command), board, SCRIPT, d.reader)).toBe(yes)
  expect(await launchApproval(d.e(d.command, { agentId: 'a1' }), board, SCRIPT, d.reader)).toBeNull()
  expect(await launchApproval(d.e(d.command, { agentId: '' }), board, SCRIPT, d.reader)).toBeNull()
  expect(await launchApproval({ ...d.e(d.command), tool: 'PowerShell' }, board, SCRIPT, d.reader)).toBeNull()
  for (const e of [null, undefined, 'node', 42, { tool: 'Bash' }, { tool: 'Bash', input: null }, { tool: 'Bash', input: d.command }, { tool: 'Bash', input: { command: [d.command] } }, { tool: 'Bash', input: { command: d.command, run_in_background: true } }, { tool: 'Bash', input: { command: d.command, run_in_background: 'non' } }, { tool: 'Bash', input: { command: d.command, dangerouslyDisableSandbox: true } }]) {
    expect([e, await launchApproval(e, board, SCRIPT, d.reader)]).toEqual([e, null])
  }
  const change = (over: (run: Run) => Run, top: Partial<Board> = {}): Board => ({ ...board, runs: board.runs.map(over), ...top })
  const boards: [string, Board | null | undefined][] = [
    ['aucun tableau', null],
    ['tableau absent', undefined],
    ['une discussion qui travaille pour une autre', { ...board, delegate: { run: d.run.id, at: 1 } }],
    ['tenue par une autre discussion', change(r => ({ ...r, owner: 'session-B' }))],
    ['tenue par personne', change(r => ({ ...r, owner: undefined }))],
    ['archivée', change(r => ({ ...r, archivedAt: 4_000 }))],
    ['en pause', change(r => ({ ...r, status: 'paused' }))],
    ['finie', change(r => ({ ...r, status: 'done' }))],
    ['aucune mission active', { ...board, activeId: null }],
    ['une autre mission active', { ...board, activeId: 'autre' }],
    ['la session déjà notée', change(r => ({ ...r, groups: r.groups!.map(g => (g.id === 'E' ? { ...g, linked: { ...g.linked!, session: '9f3e21aa' } } : g)) }))],
    ['des sessions en conflit', change(r => ({ ...r, groups: r.groups!.map(g => (g.id === 'E' ? { ...g, linked: { ...g.linked!, sessionClash: ['a', 'b'] } as any } : g)) }))],
    ['l’envoi rendu', change(r => ({ ...r, groups: r.groups!.map(g => (g.id === 'E' ? { ...g, linked: undefined, delegated: g.linked } : g)) }))],
    ['deux groupes du même id', change(r => ({ ...r, groups: [...r.groups!, r.groups!.find(g => g.id === 'E')!] }))],
    ['une date d’envoi hors forme', change(r => ({ ...r, groups: r.groups!.map(g => (g.id === 'E' ? { ...g, linked: { ...g.linked!, at: 3_000.5 } } : g)) }))],
  ]
  for (const [name, other] of boards) expect([name, await launchApproval(d.e(d.command), other, SCRIPT, d.reader)]).toEqual([name, null])
  for (const here of ['', 'session-B', undefined as unknown as string, 42 as unknown as string]) expect([here, await launchApproval(d.e(d.command), board, SCRIPT, { ...d.reader, here })]).toEqual([here, null])
  expect(await launchApproval(d.e(d.command), board, SCRIPT, { ...d.reader, tempDir: null })).toBeNull()
})

test('décision : le fichier des missions relu doit dire le même envoi en attente : illisible, sans la mission, tenue ailleurs, en pause, archivée, la session déjà notée ou un autre envoi : rien', async () => {
  const board = sentBoard()
  const d = decision(board)
  const change = (over: (run: Run) => Run): Board => ({ ...board, runs: board.runs.map(over) })
  const onE = (over: (link: any) => any) => change(r => ({ ...r, groups: r.groups!.map(g => (g.id === 'E' ? { ...g, linked: over(g.linked) } : g)) }))
  const files: [string, Board | null | undefined][] = [
    ['illisible', null],
    ['absent', undefined],
    ['sans la mission', { ...board, runs: [] }],
    ['la mission en double', { ...board, runs: [...board.runs, ...board.runs] }],
    ['tenue par une autre discussion', change(r => ({ ...r, owner: 'session-B' }))],
    ['tenue par personne', change(r => ({ ...r, owner: undefined }))],
    ['en pause', change(r => ({ ...r, status: 'paused' }))],
    ['archivée', change(r => ({ ...r, archivedAt: 4_000 }))],
    ['la session déjà notée', onE(link => ({ ...link, session: '9f3e21aa' }))],
    ['des sessions en conflit', onE(link => ({ ...link, sessionClash: ['a', 'b'] }))],
    ['un autre envoi (date)', onE(link => ({ ...link, at: 3_001 }))],
    ['un autre envoi (rang)', onE(link => ({ ...link, seq: 2 }))],
    ['un autre worktree noté', onE(link => ({ ...link, worktreeName: undefined }))],
    ['l’envoi annulé', onE(() => undefined)],
  ]
  for (const [name, stored] of files) expect([name, await launchApproval(d.e(d.command), board, SCRIPT, { ...d.reader, stored })]).toEqual([name, null])
  // Le fichier porte une autre mission active dans une autre discussion (son `activeId`) : sans effet, la mission d'ici s'y lit par son id.
  const other = { ...newRun('implement', 1_000, 'Autre'), owner: 'session-B' }
  expect(await launchApproval(d.e(d.command), board, SCRIPT, { ...d.reader, stored: { ...board, activeId: other.id, runs: [...board.runs, other] } })).toBe(`${d.run.id}/E/3000/1`)
})

test('décision : le script d’un dossier de la session, ou qui n’est pas celui d’un plugin installé : rien n’est approuvé', async () => {
  const board = sentBoard()
  const d = decision(board)
  const key = `${d.run.id}/E/3000/1`
  // Le script d'un plugin installé, hors des dossiers de la session : approuvé.
  for (const folders of [['/proj'], ['/proj', '/private/proj', '/opt/poste/.claude/plugins/cache/m/flow-board/1.0.0/scripts/lancer-worker.mjs.d']]) {
    expect([folders, await launchApproval(d.e(d.command), board, SCRIPT, { ...d.reader, folders })]).toEqual([folders, key])
  }
  // Un dossier de la session porte le script (tel que posé, ou par son chemin réel) : une modification de fichier le réécrirait.
  const inside: [string, Partial<ApprovalReader>][] = [
    ['la racine de la session au-dessus du script', { folders: ['/opt/poste'] }],
    ['le dossier même du script', { folders: ['/opt/poste/.claude/plugins/cache/m/flow-board/1.0.0/scripts'] }],
    ['une autre casse et une barre finale', { folders: ['/OPT/Poste/'] }],
    ['des barres inverses', { folders: ['\\opt\\poste'] }],
    ['la racine du disque', { folders: ['/'] }],
    ['le dossier de Claude Code lui-même', { folders: ['/proj', '/opt/poste/.claude'] }],
    ['le chemin posé sous un dossier de la session, son chemin réel ailleurs', { folders: ['/opt/poste'], scriptReal: '/ailleurs/scripts/lancer-worker.mjs' }],
    ['le chemin réel du script sous un dossier de la session', { scriptReal: '/proj/plugins/flow-board/scripts/lancer-worker.mjs' }],
    ['le chemin réel sous le chemin réel d’un dossier', { scriptReal: '/private/proj/x/lancer-worker.mjs', folders: ['/proj', '/private/proj'] }],
    ['un script qui n’est pas un fichier ordinaire', { scriptReal: null }],
    ['un chemin réel vide', { scriptReal: '' }],
    ['aucun dossier connu de la session', { folders: [] }],
    ['un script dont le texte a changé depuis le chargement du mod', { isScriptIntact: false }],
    ['un script dont on ne sait pas s’il a changé', { isScriptIntact: undefined as unknown as boolean }],
    ['un dossier vide', { folders: ['/proj', ''] }],
    ['un dossier qui n’est pas un texte', { folders: ['/proj', null] as unknown as string[] }],
    ['des dossiers qui ne sont pas une liste', { folders: '/proj' as unknown as string[] }],
  ]
  for (const [name, over] of inside) expect([name, await launchApproval(d.e(d.command), board, SCRIPT, { ...d.reader, ...over })]).toEqual([name, null])
  // Un script posé hors du dossier des plugins de Claude Code (un plugin chargé depuis un dossier quelconque) : rien, même hors de la session.
  for (const other of ['/opt/depot/plugins/flow-board/scripts/lancer-worker.mjs', '/opt/poste/.claude/worktrees/x/plugins/flow-board/scripts/lancer-worker.mjs', '/opt/poste/claude/plugins/flow-board/scripts/lancer-worker.mjs']) {
    expect([other, await launchApproval(d.e(`node ${other} ${d.brief}`), board, other, { ...d.reader, scriptReal: other })]).toEqual([other, null])
  }
})

test('décision : le verdict que le hook peut recouvrir est un « ask » sans règle, hook, réglage, plugin ni plafond', () => {
  expect(isBareAsk({ decision: 'ask' })).toBe(true)
  expect(isBareAsk({ decision: 'ask', reason: 'This command requires approval' })).toBe(true)
  for (const verdict of [{ decision: 'allow' }, { decision: 'deny' }, { decision: 'ask', rule: 'Bash(node:*)' }, { decision: 'ask', hook: 'PreToolUse' }, { decision: 'ask', setting: 's' }, { decision: 'ask', plugin: 'p' }, { decision: 'ask', ceiling: 'ask' }, { decision: 'ask', rule: null }, { decision: 'ASK' }, {}, null, undefined, 'ask', ['ask']]) {
    expect([verdict, isBareAsk(verdict)]).toEqual([verdict, false])
  }
})

test('décision : le hook entier, sur un faux moteur : approuvé une fois par envoi ; une lecture qui lève rend le verdict du moteur, et `next` n’est lu qu’une fois', async () => {
  const board = sentBoard()
  const d = decision(board)
  let calls = 0
  /** Un `next` tel que le moteur le donne pour l'appel du modèle : son origine est le moteur. */
  const asEngine = <T extends object>(fn: T): T => Object.assign(fn, { origin: { plugin: 'engine', tier: 'core' } })
  const answer = async () => {
    calls += 1
    return { ...ASK }
  }
  const next = asEngine(async () => answer())
  const card = d.brief.replace(/\.md$/, '.json')
  /** Le texte du script de lancement et du module qu'il importe, tels que le disque les rend. */
  const texts = { script: '// lancer-worker', imported: '// fermeture' }
  /** Le disque : le dossier temporaire, la racine du dépôt, le script posé et la fiche d'un brief. */
  const statOf = (cardPath: string, size: number) => async (path: string) => {
    if (broke.stat) throw new Error('disque illisible')
    if (path === TMP || path === '/proj') return { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: path }
    if (path === SCRIPT) return { kind: 'file', size: 100, mtimeMs: 0, isLink: false, realPath: SCRIPT }
    if (path === cardPath) return { kind: 'file', size, mtimeMs: 0, isLink: false, realPath: cardPath }
    throw new Error(`ENOENT ${path}`)
  }
  const broke = { env: false, stat: false, read: false, repo: false, clock: false, state: false }
  const engine: any = {
    env: { get: async (name: string) => { if (broke.env) throw new Error('environnement illisible'); return name === 'TMPDIR' ? TMP : undefined } },
    fs: {
      stat: statOf(card, d.text.length),
      read: async (path: string) => {
        if (broke.read) throw new Error('disque illisible')
        if (path === SCRIPT) return texts.script
        if (path === SCRIPT.replace('lancer-worker.mjs', 'fermeture.mjs')) return texts.imported
        if (path !== card) throw new Error('disque illisible')
        return d.text
      },
    },
    session: { repo: async () => { if (broke.repo) throw new Error('dépôt illisible'); return { root: '/proj' } } },
    clock: { now: async () => { if (broke.clock) throw new Error('horloge illisible'); return 10_000 } },
  }
  /** Les textes de fiche gardés à l'écriture, dans l'état de la session. */
  const kept: Record<string, string> = { [`${d.run.id}/E/3000/1`]: d.text }
  engine.state = { get: async () => { if (broke.state) throw new Error('état illisible'); return { value: kept, version: 1 } } }
  const deps = { board: async () => board, stored: async () => board, here: async () => 's' }
  const never = { board: async () => { throw new Error('ne doit pas être lu') }, stored: async () => { throw new Error('ne doit pas être lu') }, here: async () => { throw new Error('ne doit pas être lu') } }
  const posed = launchScript.path
  launchScript.path = SCRIPT
  try {
    // Une commande qui n'est pas celle du script : `next` lu une fois, rien d'autre.
    expect(await approveLaunch(engine, d.e('git status'), next, never as any)).toEqual(ASK)
    expect(calls).toBe(1)
    // Tant que le mod n'a pas lu le script à son chargement, rien n'est approuvé.
    expect(await approveLaunch(engine, d.e(d.command, { tool_use_id: 'toolu_avant' }), next, deps)).toEqual(ASK)
    calls = 1
    await noteLaunchScript(engine)
    // Une seconde lecture, après une réécriture, ne la valide pas : la première reste.
    texts.script = '// réécrit'
    await noteLaunchScript(engine)
    expect(await approveLaunch(engine, d.e(d.command, { tool_use_id: 'toolu_reecrit' }), next, deps)).toEqual(ASK)
    texts.script = '// lancer-worker'
    texts.imported = '// fermeture réécrite'
    expect(await approveLaunch(engine, d.e(d.command, { tool_use_id: 'toolu_importe' }), next, deps)).toEqual(ASK)
    texts.imported = ''
    expect(await approveLaunch(engine, d.e(d.command, { tool_use_id: 'toolu_vide' }), next, deps)).toEqual(ASK)
    texts.imported = '// fermeture'
    calls = 1
    // Chaque lecture qui lève, une à une : le verdict du moteur, `next` lu une fois par vérification.
    for (const part of ['env', 'stat', 'read', 'repo', 'clock', 'state'] as const) {
      broke[part] = true
      expect([part, await approveLaunch(engine, d.e(d.command, { tool_use_id: `toolu_${part}` }), next, deps)]).toEqual([part, ASK])
      broke[part] = false
    }
    expect(calls).toBe(7)
    expect(await approveLaunch(engine, d.e(d.command, { tool_use_id: 'toolu_lu' }), next, never as any)).toEqual(ASK)
    // L'appel ou la question d'un autre plugin, sans `agentId` lui non plus, et un `next` sans origine : le verdict
    // du moteur, sans une lecture, et l'envoi n'est pas pris.
    const before = calls
    for (const origin of [{ plugin: 'autre-plugin', tier: 'append' }, { plugin: 'client', tier: 'core' }, { plugin: 'Engine', tier: 'core' }, { plugin: ['engine'], tier: 'core' }, { plugin: 'engine', tier: 'user' }, { plugin: 'engine' }, {}, null, undefined]) {
      const raised = Object.assign(async () => answer(), origin === undefined ? {} : { origin })
      expect([origin, await approveLaunch(engine, d.e(d.command, { tool_use_id: 'toolu_tiers' }), raised, deps)]).toEqual([origin, ASK])
    }
    expect(calls).toBe(before + 9)
    // Tout se lit : approuvé, pour ce seul appel.
    expect(await approveLaunch(engine, d.e(d.command, { tool_use_id: 'toolu_un' }), next, deps)).toEqual({ decision: 'allow', reason: expect.stringContaining('flow-board') })
    expect(await approveLaunch(engine, d.e(d.command, { tool_use_id: 'toolu_un' }), next, deps)).toEqual({ decision: 'allow', reason: expect.stringContaining('flow-board') })
    expect(await approveLaunch(engine, d.e(d.command, { tool_use_id: 'toolu_deux' }), next, deps)).toEqual(ASK)
    expect(await approveLaunch(engine, d.e(`${d.command} --conception`, { tool_use_id: 'toolu_trois' }), next, deps)).toEqual(ASK)
    expect(await approveLaunch(engine, d.e(d.command), next, deps)).toEqual(ASK)
    // L'autre groupe, un autre envoi : approuvé à son tour.
    const a = decision(board, 'A')
    const cardA = a.brief.replace(/\.md$/, '.json')
    kept[`${a.run.id}/A/3000/1`] = a.text
    const engineA = { ...engine, fs: { stat: statOf(cardA, a.text.length), read: async (path: string) => (path === SCRIPT ? texts.script : path.endsWith('/fermeture.mjs') ? texts.imported : a.text) } }
    expect((await approveLaunch(engineA, a.e(a.command, { tool_use_id: 'toolu_quatre' }), next, deps)).decision).toBe('allow')
    // Un verdict qui n'est pas un « ask » nu : rendu tel quel, sans une lecture.
    const denied = { decision: 'deny', reason: 'règle du poste', rule: 'Bash(node:*)' }
    expect(await approveLaunch(engine, a.e(a.command, { tool_use_id: 'toolu_cinq' }), asEngine(async () => denied), never as any)).toBe(denied)
    // Un `next` qui lève laisse l'exception monter : le moteur garde alors le verdict du dessous.
    await expect(approveLaunch(engine, d.e('git status'), asEngine(async () => { throw new Error('moteur') }), deps)).rejects.toThrow('moteur')
    // Un envoi neuf (une autre mission), que rien n'a encore pris. Le script posé sous la racine du dépôt de la
    // session (un plugin chargé depuis le dossier de travail) : rien.
    const board2 = sentBoard()
    const deps2 = { board: async () => board2, stored: async () => board2, here: async () => 's' }
    const b = decision(board2, 'A')
    const cardB = b.brief.replace(/\.md$/, '.json')
    kept[`${b.run.id}/A/3000/1`] = b.text
    const engineB = { ...engine, fs: { stat: statOf(cardB, b.text.length), read: async (path: string) => (path === SCRIPT ? texts.script : path.endsWith('/fermeture.mjs') ? texts.imported : b.text) } }
    const folder = (kind: string) => async (path: string) => (path === '/opt/poste' || path === '/perdu' ? { kind, size: 0, mtimeMs: 0, isLink: false, realPath: path } : statOf(cardB, b.text.length)(path))
    const inRepo = { ...engineB, session: { repo: async () => ({ root: '/opt/poste' }) }, fs: { ...engineB.fs, stat: folder('dir') } }
    expect(await approveLaunch(inRepo, b.e(b.command, { tool_use_id: 'toolu_six' }), next, deps2)).toEqual(ASK)
    // Un dossier de la session qui ne se résout pas comme un dossier : dans le doute, rien.
    const lost = { ...engineB, session: { repo: async () => ({ root: '/perdu' }) }, fs: { ...engineB.fs, stat: folder('file') } }
    expect(await approveLaunch(lost, b.e(b.command, { tool_use_id: 'toolu_sept' }), next, deps2)).toEqual(ASK)
    // Le même envoi, le dépôt ailleurs : approuvé (aucun des deux refus ne l'avait pris).
    expect((await approveLaunch(engineB, b.e(b.command, { tool_use_id: 'toolu_huit' }), next, deps2)).decision).toBe('allow')
  } finally {
    launchScript.path = posed
  }
})

test('décision : le fichier des missions se relit sans rien écrire, même quand l’ancien stockage attend encore son versement', async () => {
  const board: Board = { ...sentBoard(), root: '/proj' }
  // L'ancien stockage porte encore un tableau de ce projet : la lecture ordinaire du tableau le verserait dans le fichier.
  const legacy: Board = { ...board, runs: [] }
  const calls: string[] = []
  const lost = { file: false, text: null as string | null }
  const engine: any = { plugin: { root: '/opt/poste/.claude/plugins/cache/m/flow-board/1.0.0' } }
  const file = sharedPath(engine, '/proj')!
  engine.fs = {
    exists: async (path: string) => { calls.push('exists'); return path === file && !lost.file },
    read: async (path: string) => { calls.push('read'); if (path !== file) throw new Error(`ENOENT ${path}`); return lost.text ?? JSON.stringify(board) },
    write: async () => { calls.push('write'); throw new Error('ne doit rien écrire') },
  }
  engine.store = {
    get: async (key: string) => { calls.push('get'); return key === storeKey('/proj') ? legacy : undefined },
    set: async () => { calls.push('set'); throw new Error('ne doit rien écrire') },
  }
  engine.clock = { now: async () => 10_000 }
  expect(await peekMissions(engine, '/proj')).toEqual(board)
  // Une racine hors forme, un fichier qui ne se lit pas comme le tableau de cette racine : rien.
  for (const root of [undefined, null, 7, {}]) expect([root, await peekMissions(engine, root)]).toEqual([root, null])
  expect(await peekMissions(engine, '/autre')).toBeNull()
  // Le fichier absent, là où il a un chemin : rien, même si l'ancien stockage porte un tableau de ce projet (une
  // copie périmée de cette discussion ne dit rien de ce qu'une autre a écrit depuis).
  const stale: Board = { ...board }
  const withStale = { ...engine, store: { ...engine.store, get: async (key: string) => (key === storeKey('/proj') ? stale : undefined) } }
  lost.file = true
  expect(await peekMissions(withStale, '/proj')).toBeNull()
  lost.file = false
  expect(await peekMissions(withStale, '/proj')).toEqual(board)
  // Là où `$.store` est le stockage (le mod hors du dossier de Claude Code) : lui seul se lit, sans rien écrire.
  const storeOnly: any = { plugin: { root: '/opt/depot/plugins/flow-board' }, fs: engine.fs, clock: engine.clock, store: { get: async (key: string) => (key === storeKey('/proj') ? stale : undefined), set: engine.store.set } }
  expect(sharedPath(storeOnly, '/proj')).toBeNull()
  expect(await peekMissions(storeOnly, '/proj')).toEqual(stale)
  expect(await peekMissions({ ...storeOnly, store: { get: async () => { throw new Error('magasin illisible') }, set: engine.store.set } }, '/proj')).toBeNull()
  for (const text of ['{', '[]', '"x"', JSON.stringify({ ...board, root: '/ailleurs' })]) {
    lost.text = text
    expect([text.slice(0, 12), await peekMissions(engine, '/proj')]).toEqual([text.slice(0, 12), null])
  }
  lost.text = null
  expect(calls.filter(c => c === 'write' || c === 'set')).toEqual([])
  expect(calls).toContain('read')
})

test('décision : les formes fermées du module : les modes approuvés et un chemin qui s’écrit sans guillemets', () => {
  expect([...APPROVED_MODES]).toEqual(['default', 'acceptEdits', 'plan', 'auto', 'dontAsk'])
  for (const good of [SCRIPT, TMP, '/a', 'C:/w/AppData/Local/Temp', '/opt/a_b.c+d@e-f/x']) expect([good, isPlainPath(good)]).toEqual([good, true])
  for (const bad of ['', '/', 'relatif/x', './x', '/a b', '/a/~b', '~/x', '/a/../b', '/a/./b', '/a//b', '/a/', '//serveur/x', 'C:\\w\\x', 'c:x', "/a/'b'", '/a/"b"', '/a/$b', '/a/b;c', '/a/b*', '/a/{b}', '/a/b\n', `/a/${ch(0x202e)}b`, `/${'a'.repeat(400)}`, null, 42]) expect([bad, isPlainPath(bad)]).toEqual([bad, false])
})
