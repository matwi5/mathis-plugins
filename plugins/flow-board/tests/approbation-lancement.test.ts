// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { briefFileName, isLaunchScriptPath } from '../hooks/closing.ts'
import { launchCardText } from '../hooks/fiche-lancement.ts'
import { newNightWatch } from '../hooks/night.ts'
import { KEY, PANE, PLUGIN, TOOL, coordFile, isBoardFile, seatOf, settle, start, stored, world, writeBoard, type World } from './monde-coordination.ts'
import { numberTable, putTable } from './table-numeros.ts'

// L'approbation de la commande du script de lancement. Invariant : « flow-board n'approuve jamais une commande Bash
// autre que la commande simple du script de lancement, depuis le fil principal de la discussion qui tient la
// mission, pour l'envoi d'un groupe qui attend encore sa session et que sa fiche nomme ; dans le doute, il rend le
// verdict du moteur sans y toucher. » Ces tests « monde » envoient un vrai groupe (la demande composée, le brief et
// la fiche écrits) puis interrogent la vérification du moteur (`$.tool.check`) ; les tests « décision », qui appellent
// la fonction de décision avec un tableau et une fiche composés, sont dans `approbation-decision.test.ts`.

const T0 = 900_000_000
const TMP = '/var/tmp/essai'

/** Le verdict du moteur sans règle pour `node <script>` : un « ask » nu. */
const ASK = { decision: 'ask', reason: 'This command requires approval' }

/**
 * Le chemin que le mod pose pour son script : la copie du plugin qui tourne est celle de ce fichier de test.
 * `IS_PLAIN` : ce chemin s'écrit dans une commande approuvée, et il est celui d'un plugin installé (sous le dossier
 * des plugins de Claude Code) ; un dépôt cloné sous un dossier à espace, à accent ou à « ~ », ou un plugin testé hors
 * de ce dossier, n'a rien d'approuvé, et les tests « monde » attendent alors le verdict du moteur (`APPROVED`).
 * L'approbation est donc essayée là où `scripts/check.sh` teste une copie posée sous ce dossier (`--test`,
 * `--quick`, le pre-commit, la suite du clone principal), pas dans la suite lancée en place dans un worktree ni dans
 * la relance en `$.store`, dont le plugin n'est pas sous ce dossier : ces deux passes n'y prouvent que les lignes
 * « verdict du moteur ».
 */
const POSED = `${decodeURIComponent(new URL('..', (import.meta as unknown as { url: string }).url).pathname).replace(/\/$/, '').replace(/^\/([A-Za-z]:\/)/, '$1')}/scripts/lancer-worker.mjs`
const IS_PLAIN = isLaunchScriptPath(POSED) && !POSED.includes('~') && POSED.toLowerCase().includes('/.claude/plugins/')
const APPROVED = IS_PLAIN ? 'allow' : 'ask'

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

type Opts = { isRepo?: boolean; repoRoot?: string; cwd?: string; scriptText?: (path: string) => string | undefined; repoThrows?: () => boolean; verdict?: () => unknown; tmp?: string; out?: (command: string) => string; statOf?: (path: string, own: unknown) => unknown }

/**
 * Le monde : celui de la coordination, plus un dossier temporaire du système (TMPDIR), un dépôt git, le verdict du
 * moteur pour l'outil Bash (un « ask » nu sans `verdict`), et la sortie de la commande lancée. `seen` compte ce que
 * le hook lit hors du tableau : l'environnement, le disque, le dépôt.
 */
const scene = (on: any, o: Opts = {}) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const tmp = o.tmp ?? TMP
  const seen = { reads: [] as string[], checks: 0 }
  // Le script de lancement et le module qu'il importe, que le mod lit à son chargement puis avant d'approuver.
  w.files[POSED] = '// lancer-worker'
  w.files[POSED.replace('lancer-worker.mjs', 'fermeture.mjs')] = '// fermeture'
  if (o.cwd !== undefined) on('session.cwd', () => ({ value: o.cwd }) as any)
  w.probe.refuseRead = key => {
    seen.reads.push(`read ${key}`)
    return false
  }
  on('env.get', (_$: unknown, e: { name: string }) => {
    seen.reads.push(`env ${e.name}`)
    return { value: e.name === 'TMPDIR' ? tmp : undefined } as any
  })
  on('fs.stat', (_$: unknown, e: { path: string }) => {
    seen.reads.push(`stat ${e.path}`)
    const isDir = e.path === tmp || e.path === (o.repoRoot ?? '/proj')
    const own = isDir ? { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } : e.path in w.files ? { kind: 'file', size: w.files[e.path]!.length, mtimeMs: 0, isLink: false, realPath: e.path } : null
    const shown = o.statOf ? o.statOf(e.path, own) : own
    if (shown === null) throw new Error(`ENOENT ${e.path}`)
    return { value: shown } as any
  })
  on('session.repo', () => {
    seen.reads.push('repo')
    if (o.repoThrows?.()) throw new Error('dépôt illisible')
    return { value: o.isRepo === false ? null : { root: o.repoRoot ?? '/proj', remote: null, internal: false, name: null } } as any
  })
  on('tool.check', { tool: 'Bash' }, () => {
    seen.checks += 1
    return (o.verdict ? o.verdict() : { ...ASK }) as any
  })
  on('ui.status', () => ({ value: undefined }) as any)
  on('tool.check', { tool: 'PowerShell' } as any, () => ({ decision: 'ask', reason: 'un autre outil' }) as any)
  on('tool.call', { tool: 'Bash' }, (_$: unknown, e: { command: string }) => ({ result: { stdout: o.out ? o.out(e.command) : '' } }) as any)
  return { clock, w, seen, tmp }
}

const press = async ($: any, key: string) => {
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await pane.press({ key })
  await pane.unmount()
}

/** Une mission tenue ici, découpée en deux groupes (A, E), rien d'envoyé. */
const mission = async ($: any, on: any, o: Opts = {}) => {
  const s = scene(on, o)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...LOT } as any)
  await settle(s.clock, 1)
  const run = () => stored(s.w).runs.find(r => r.title === 'Boutique')!
  return { ...s, run }
}

/** Les briefs écrits, du plus ancien au plus récent, et la fiche d'un brief. */
const briefs = (w: World, tmp = TMP): string[] =>
  Object.keys(w.files)
    .filter(p => p.startsWith(`${tmp}/flow-board-brief-`) && p.endsWith('.md'))
    .sort()
const briefOf = (w: World, group: string, tmp = TMP): string => briefs(w, tmp).filter(p => new RegExp(`-${group}-\\d+(?:-fable)?\\.md$`).test(p)).at(-1)!
const cardPath = (brief: string): string => brief.replace(/\.md$/, '.json')

/** Le groupe E envoyé par un clic du tableau de bord : son brief et sa fiche écrits, sa session attendue. */
const sentE = async ($: any, on: any, o: Opts = {}) => {
  const m = await mission($, on, o)
  await press($, 'launch-linked-E')
  await settle(m.clock, 1)
  const brief = briefOf(m.w, 'E', m.tmp)
  return { ...m, brief, command: `node ${POSED} ${brief}` }
}

/** Les textes de fiche gardés dans l'état de la session (`launchCards`), que le test lit et peut perdre ; `lasts` : les écritures qui les garderaient avec la conversation. */
const keptCards = (on: any) => {
  const at: { value: any; version: number; lasts: unknown[] } = { value: undefined, version: 0, lasts: [] }
  on('state.get', (_$: unknown, e: any, next: any) => (e.key === 'launchCards' ? { value: { value: at.value, version: at.version } } : next(e)))
  on('state.set', (_$: unknown, e: any, next: any) => {
    if (e.key !== 'launchCards') return next(e)
    if (e.ifVersion !== undefined && e.ifVersion !== at.version) return { value: { isSet: false, version: at.version } }
    if (e.lasts !== undefined) at.lasts.push(e.lasts)
    at.value = e.value
    at.version += 1
    return { value: { isSet: true, version: at.version } }
  })
  return at
}

const check = async ($: any, command: unknown, more: Record<string, unknown> = {}, input: Record<string, unknown> = {}): Promise<any> => $.tool.check({ tool: 'Bash', input: { command, ...input }, ...more } as any)

// ─── Monde : ce qui est approuvé ───────────────────────────────────────────

test('monde : la commande du script, depuis le fil principal du manager, pour un groupe envoyé qui attend sa session et que sa fiche nomme : approuvée', async ($, on) => {
  const { w, brief, command, seen } = await sentE($, on)
  // Le brief et sa fiche sont là, écrits par le mod.
  expect(brief).toBeDefined()
  expect(cardPath(brief) in w.files).toBe(true)
  const got = await check($, command)
  expect(got.decision).toBe(APPROVED)
  if (IS_PLAIN) expect(got).toEqual({ decision: 'allow', reason: expect.stringContaining('flow-board') })
  // Le verdict du moteur a été lu, une fois.
  expect(seen.checks).toBe(1)
})

test('monde : la même, avec --conception, --ajout d’un fichier du dossier du brief et --permission-mode d’un mode connu autre que celui qui saute tout : approuvée', async ($, on) => {
  const { command, tmp } = await sentE($, on)
  expect((await check($, `${command} --conception`)).decision).toBe(APPROVED)
  expect((await check($, `${command} --ajout ${tmp}/ajout-E.md`)).decision).toBe(APPROVED)
  for (const mode of ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk']) expect([mode, (await check($, `${command} --permission-mode ${mode}`)).decision]).toEqual([mode, APPROVED])
  expect((await check($, `${command} --permission-mode auto --ajout ${tmp}/ajout-E.md --conception`)).decision).toBe(APPROVED)
  expect(await check($, `${command} --permission-mode bypassPermissions`)).toEqual(ASK)
})

test('monde : la mission note son numéro court entre l’envoi et la commande : la fiche garde son titre, et la commande est approuvée', async ($, on) => {
  const { clock, w, brief, command, run } = await sentE($, on)
  const card = w.files[cardPath(brief)]!
  expect(JSON.parse(card).title).toBe('Boutique · Groupe E · Icône')
  putTable(w, numberTable([{ run: run().id, n: 51 }]))
  await $.tool.call({ tool: TOOL, note: 'un pas' } as any)
  await settle(clock, 2)
  expect(run().shortNumber?.n).toBe(51)
  expect(w.files[cardPath(brief)]).toBe(card)
  expect((await check($, command)).decision).toBe(APPROVED)
})

test('monde : dans un dossier sans git, la fiche n’a pas de worktree et la commande est approuvée de même', async ($, on) => {
  const { w, brief, command } = await sentE($, on, { isRepo: false, cwd: '/proj' })
  expect('worktree' in JSON.parse(w.files[cardPath(brief)]!)).toBe(false)
  expect((await check($, command)).decision).toBe(APPROVED)
})

test('monde : un groupe envoyé par une vague du COO, dans la discussion qui tient la mission : approuvée', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = scene(on)
  writeBoard(w, b => ({ ...b, coo: seatOf('session-COO', T0 - 1000) }))
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ici', entry: 'implement' }, ...LOT } as any)
  await settle(clock, 1)
  const here = stored(w).runs.find(r => r.title === 'Ici')!
  w.coord.text = coordFile([{ id: 'cwave0001', kind: 'wave', run: here.id, at: T0, wave: 'cwaveclic1', groups: ['A'] }])
  await settle(clock, 6)
  expect(w.prompts.filter(p => /Confie/.test(p))).toHaveLength(1)
  expect((await check($, `node ${POSED} ${briefOf(w, 'A')}`)).decision).toBe(APPROVED)
  // Le groupe que la vague n'a pas envoyé n'a ni brief ni approbation.
  expect(briefs(w).filter(p => /-E-\d+\.md$/.test(p))).toEqual([])
})

test('monde : un groupe envoyé par un geste de nuit, dans la discussion qui tient la mission : approuvée', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = scene(on)
  const WATCH = 'nwatchabcd1'
  writeBoard(w, b => ({ ...b, coo: { ...seatOf('session-COO', T0 - 60_000), seenAt: T0 - 1000 } }))
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ici', entry: 'implement' }, ...LOT } as any)
  await settle(clock, 1)
  const here = stored(w).runs.find(r => r.title === 'Ici')!
  writeBoard(w, b => ({ ...b, runs: b.runs.map(r => (r.id === here.id ? { ...r, auto: { onAt: T0 - 500, onBy: 'session-Z' } } : r)) }))
  const watch = newNightWatch(WATCH, '', 'session-COO', T0 - 60_000, T0 - 30_000, 'click')
  w.files['flow-board/coordination/sans-projet-811c9dc5.nuit.json'] = JSON.stringify(watch)
  w.mem['coo-night:'] = watch
  w.coord.text = coordFile([{ id: 'cnight0001', kind: 'night', run: here.id, at: T0 - 10_000, watch: WATCH, act: 'wave', group: 'A' }])
  await settle(clock, 6)
  expect(w.prompts.filter(p => /Confie/.test(p))).toHaveLength(1)
  expect((await check($, `node ${POSED} ${briefOf(w, 'A')}`)).decision).toBe(APPROVED)
})

test('monde, de bout en bout : un groupe envoyé en auto, sa commande approuvée, lancée, une sortie « backgrounded » : la session est notée, puis la même commande n’est plus approuvée', { timeoutMs: 40000 }, async ($, on) => {
  let line = ''
  const { clock, w, run } = await mission($, on, { out: () => line })
  await press($, 'auto-on')
  await press($, 'auto-confirm')
  await $.tool.call({ tool: TOOL, complete: true } as any)
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' } as any)
  await settle(clock, 2)
  // L'auto a envoyé la vague : les deux groupes attendent leur session, leurs briefs et leurs fiches sont écrits.
  expect(run().groups!.map(g => [g.id, g.linked !== undefined, g.linked?.session])).toEqual([['A', true, undefined], ['E', true, undefined]])
  const command = `node ${POSED} ${briefOf(w, 'E')}`
  expect((await check($, command)).decision).toBe(APPROVED)
  // La commande lancée : le script rend la ligne de claude --bg, au titre de la fiche.
  line = `backgrounded · 9f3e21aa · ${JSON.parse(w.files[cardPath(briefOf(w, 'E'))]!).title}\n`
  await $.tool.call({ tool: 'Bash', command } as any)
  await settle(clock, 6)
  // Une commande que le moteur ne laisse pas partir (pas approuvée, dans ce monde sans personne pour répondre) ne note rien.
  expect(run().groups!.find(g => g.id === 'E')!.linked?.session).toBe(IS_PLAIN ? '9f3e21aa' : undefined)
  // Une fois la session rattachée, plus rien n'est approuvé pour ce lancement ; l'autre groupe attend toujours.
  expect(await check($, command)).toEqual(ASK)
  expect((await check($, `node ${POSED} ${briefOf(w, 'A')}`)).decision).toBe(APPROVED)
})

// ─── Monde : ce qui garde le verdict du moteur ─────────────────────────────

test('monde : un groupe que l’outil flow a reçu, changé, rendu ou rouvert sans qu’un clic ou l’auto l’ait envoyé : verdict du moteur', { timeoutMs: 30000 }, async ($, on) => {
  let line = ''
  const { clock, w, run, tmp } = await mission($, on, { out: () => line })
  const id = run().id
  // Reçu (`groups`) puis changé (`set`) : aucun envoi. Une fiche posée à la main à côté d'un brief ne nomme aucun envoi.
  await $.tool.call({ tool: TOOL, set: [{ id: 'a1', status: 'doing' }] } as any)
  const forged = `${tmp}/${briefFileName(id, 'A', T0)}`
  w.files[forged] = 'Background — faux brief\n'
  w.files[cardPath(forged)] = launchCardText({ mission: id, group: 'A', at: T0, seq: 1, title: 'Boutique · Groupe A · Code', worktree: 'groupe-boutique-A', model: 'opus', effort: 'medium', conception: 'high' })
  expect(await check($, `node ${POSED} ${forged}`)).toEqual(ASK)
  // Rendu (`returned`) puis rouvert (`reopened`) : le brief de l'envoi rendu n'est plus approuvé.
  await press($, 'launch-linked-E')
  await settle(clock, 1)
  const command = `node ${POSED} ${briefOf(w, 'E')}`
  expect((await check($, command)).decision).toBe(APPROVED)
  line = `backgrounded · 9f3e21aa · ${JSON.parse(w.files[cardPath(briefOf(w, 'E'))]!).title}\n`
  await $.tool.call({ tool: 'Bash', command } as any)
  await settle(clock, 6)
  await $.tool.call({ tool: TOOL, returned: ['E'], set: [{ id: 'e1', status: 'todo' }] } as any)
  await settle(clock, 1)
  expect(await check($, command)).toEqual(ASK)
  await $.tool.call({ tool: TOOL, reopened: ['E'] } as any)
  await settle(clock, 1)
  expect(await check($, command)).toEqual(ASK)
})

test('monde : un envoi annulé (« Annuler » sur le tableau de bord), puis le brief d’un envoi précédent du même groupe : verdict du moteur ; le brief de l’envoi qui attend : approuvée', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, command } = await sentE($, on)
  expect((await check($, command)).decision).toBe(APPROVED)
  await press($, 'group-linked-cancel-E')
  await settle(clock, 1)
  expect(await check($, command)).toEqual(ASK)
  // Un nouvel envoi du même groupe : un brief neuf, dont la fiche nomme cet envoi ; l'ancien brief garde sa fiche d'avant.
  await settle(clock, 5)
  await press($, 'launch-linked-E')
  await settle(clock, 1)
  const again = briefOf(w, 'E')
  expect(again).not.toBe(command.split(' ')[2])
  expect(await check($, command)).toEqual(ASK)
  expect((await check($, `node ${POSED} ${again}`)).decision).toBe(APPROVED)
  // L'ancienne fiche recopiée sous le nom du brief neuf ne nomme pas l'envoi qui attend.
  w.files[cardPath(again)] = w.files[cardPath(command.split(' ')[2]!)]!
  expect(await check($, `node ${POSED} ${again}`)).toEqual(ASK)
})

test('monde : une fiche réécrite avec un autre modèle et un autre effort des listes n’est pas approuvée ; remise telle qu’écrite, elle l’est', async ($, on) => {
  const { w, brief, command } = await sentE($, on)
  const own = w.files[cardPath(brief)]!
  const card = JSON.parse(own)
  expect((await check($, command)).decision).toBe(APPROVED)
  for (const over of [{ model: card.model === 'opus' ? 'sonnet' : 'opus' }, { effort: card.effort === 'medium' ? 'high' : 'medium' }, { model: 'sonnet', effort: 'xhigh' }, { conception: 'xhigh' }, { conception: null }]) {
    w.files[cardPath(brief)] = launchCardText({ ...card, ...over })
    expect([over, await check($, command)]).toEqual([over, ASK])
  }
  w.files[cardPath(brief)] = own
  expect((await check($, command)).decision).toBe(APPROVED)
})

test('monde : le texte de la fiche se garde dans l’état de la session, sous la clé de l’envoi : un envoi suivant du groupe le remplace, un autre groupe garde le sien, et sans lui rien n’est approuvé', { timeoutMs: 30000 }, async ($, on) => {
  const cards = keptCards(on)
  const { clock, w, brief, command, run } = await sentE($, on)
  const keyOf = (group: string) => {
    const link = run().groups!.find(g => g.id === group)!.linked!
    return `${run().id}/${group}/${link.at}/${link.seq ?? 1}`
  }
  const first = keyOf('E')
  expect(cards.value).toEqual({ [first]: w.files[cardPath(brief)]! })
  await press($, 'launch-linked-A')
  await settle(clock, 1)
  expect(Object.keys(cards.value).sort()).toEqual([keyOf('A'), first].sort())
  // Annulé puis renvoyé : le texte neuf à la place de l'ancien, celui de l'autre groupe intact.
  await press($, 'group-linked-cancel-E')
  await settle(clock, 5)
  await press($, 'launch-linked-E')
  await settle(clock, 1)
  const again = briefOf(w, 'E')
  expect(keyOf('E')).not.toBe(first)
  expect(cards.value).toEqual({ [keyOf('A')]: w.files[cardPath(briefOf(w, 'A'))]!, [keyOf('E')]: w.files[cardPath(again)]! })
  expect(await check($, command)).toEqual(ASK)
  expect((await check($, `node ${POSED} ${again}`)).decision).toBe(APPROVED)
  // Ni la conversation, ni le disque, ni le magasin ne portent ce texte, hors de la fiche elle-même.
  const title = JSON.stringify(JSON.parse(w.files[cardPath(again)]!).title)
  expect(Object.keys(w.files).filter(p => !p.endsWith('.json') || !p.startsWith(TMP)).filter(p => w.files[p]!.includes(`"title": ${title}`))).toEqual([])
  expect(JSON.stringify(w.mem)).not.toContain('launchCards')
  expect(JSON.stringify(stored(w))).not.toContain('launchCards')
  // Une session relancée depuis l'envoi : l'état est vide, la demande d'accord ordinaire s'affiche.
  const own = cards.value
  for (const lost of [undefined, null, {}, [], 'x', { [keyOf('E')]: null }]) {
    cards.value = lost
    expect([lost, await check($, `node ${POSED} ${again}`)]).toEqual([lost, ASK])
  }
  cards.value = own
  expect((await check($, `node ${POSED} ${again}`)).decision).toBe(APPROVED)
  // Jamais gardé avec la conversation : aucune écriture n'a demandé `lasts`.
  expect(cards.lasts).toEqual([])
})

test('monde : une fiche dont l’écriture rate ne laisse aucun texte gardé : son brief n’est pas approuvé, même si une fiche y est posée ensuite', async ($, on) => {
  const cards = keptCards(on)
  const m = await mission($, on)
  let refused = ''
  m.w.probe.refuseWrite = path => {
    if (!/flow-board-brief-.*\.json$/.test(path)) return false
    refused = path
    return true
  }
  await press($, 'launch-linked-E')
  await settle(m.clock, 1)
  expect(refused).not.toBe('')
  const brief = briefOf(m.w, 'E')
  expect(cardPath(brief)).toBe(refused)
  const link = m.run().groups!.find(g => g.id === 'E')!.linked!
  m.w.files[refused] = launchCardText({ mission: m.run().id, group: 'E', at: link.at, seq: 1, title: 'Boutique · Groupe E · Icône', worktree: link.worktreeName!, model: 'opus', effort: 'medium', conception: 'high' })
  expect(await check($, `node ${POSED} ${brief}`)).toEqual(ASK)
  expect(Object.keys((cards.value ?? {}) as object)).toEqual([])
})

test('monde : la même commande avec un agentId (spécialiste), en arrière-plan ou hors du bac à sable : verdict du moteur', async ($, on) => {
  const { command } = await sentE($, on)
  expect(await check($, command, { agentId: 'a1b2c3' })).toEqual(ASK)
  expect(await check($, command, {}, { run_in_background: true })).toEqual(ASK)
  expect(await check($, command, {}, { dangerouslyDisableSandbox: true })).toEqual(ASK)
  // Témoin : sans eux, avec les autres clés de l'outil, elle est approuvée.
  expect((await check($, command, {}, { description: 'Lance le worker du groupe E', timeout: 60000, run_in_background: false })).decision).toBe(APPROVED)
})

test('monde : dans une discussion qui travaille pour une autre (un worker) : verdict du moteur', async ($, on) => {
  const { clock, command, run } = await sentE($, on)
  await $.tool.call({ tool: TOOL, delegate: run().id, group: 'E', main: 'Boutique [abc123]' } as any)
  await settle(clock, 1)
  expect(await check($, command)).toEqual(ASK)
})

test('monde : le fichier des missions dit la mission tenue par une autre discussion, la session déjà notée, ou ne se lit pas : verdict du moteur', { timeoutMs: 30000 }, async ($, on) => {
  const { w, command, run } = await sentE($, on)
  const id = run().id
  expect((await check($, command)).decision).toBe(APPROVED)
  const kept = JSON.parse(JSON.stringify(stored(w))) as ReturnType<typeof stored>
  // Reprise ailleurs : ce que le fichier des missions dit avant même que cette discussion l'ait relu.
  writeBoard(w, b => ({ ...b, runs: b.runs.map(r => (r.id === id ? { ...r, owner: 'session-B' } : r)) }))
  expect(await check($, command)).toEqual(ASK)
  // La session du groupe notée par une autre discussion.
  writeBoard(w, () => ({ ...kept, runs: kept.runs.map(r => (r.id === id ? { ...r, groups: r.groups!.map(g => (g.id === 'E' ? { ...g, linked: { ...g.linked!, session: '9f3e21aa' } } : g)) } : r)) }))
  expect(await check($, command)).toEqual(ASK)
  // Le fichier remis tel qu'il était : approuvée de nouveau ; illisible : verdict du moteur.
  writeBoard(w, () => kept)
  expect((await check($, command)).decision).toBe(APPROVED)
  w.probe.refuseRead = key => key === KEY || isBoardFile(key)
  expect(await check($, command)).toEqual(ASK)
  w.probe.refuseRead = () => false
  expect((await check($, command)).decision).toBe(APPROVED)
})

test('monde : mission mise en pause par une autre ouverte ici : verdict du moteur', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, command } = await sentE($, on)
  await $.tool.call({ tool: TOOL, open: { title: 'Autre chose', entry: 'implement' } } as any)
  await settle(clock, 1)
  expect(await check($, command)).toEqual(ASK)
})

test('monde : mission mise de côté, plus aucune mission active ici : verdict du moteur', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w, command, run } = await sentE($, on)
  expect((await check($, command)).decision).toBe(APPROVED)
  await $.command.run({ command: 'flow', args: 'pause' } as any).catch(() => undefined)
  await settle(clock, 1)
  // La discussion n'a plus de mission active ; l'envoi reste noté sur le groupe, et sa fiche à sa place.
  expect(stored(w).activeId).toBeNull()
  expect(run().groups!.find(g => g.id === 'E')!.linked).toBeDefined()
  expect(await check($, command)).toEqual(ASK)
})

test('monde : mission archivée (abandonnée par /flow reset) : verdict du moteur', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, command, run } = await sentE($, on)
  expect((await check($, command)).decision).toBe(APPROVED)
  await $.command.run({ command: 'flow', args: 'reset' } as any).catch(() => undefined)
  await settle(clock, 1)
  expect(run().archivedAt).toBeDefined()
  expect(await check($, command)).toEqual(ASK)
})

test('monde : le brief d’un bug ou d’une rétro lancé par claude --bg direct, toute autre commande claude, un autre programme : verdict du moteur, sans une lecture', async ($, on) => {
  const { command, seen, brief } = await sentE($, on)
  const others = [
    'git status',
    `claude --bg -n 'Boutique · Bug · worker' --effort high "$(cat ${brief})"`,
    `claude --bg "$(cat ${brief})"`,
    'claude agents --json',
    'claude rm 9f3e21aa',
    `node autre.mjs ${brief}`,
    `node /tmp/lancer-worker.mjs ${brief}`,
    `node ${POSED.replace('lancer-worker.mjs', 'fermeture.mjs')} ${brief}`,
    `nodejs ${POSED} ${brief}`,
    `bun ${POSED} ${brief}`,
    `cat ${POSED}`,
    `${command} && echo fini`,
    `${command} --effort medium`,
    `${command} --effort high`,
    `${command} | tail -3`,
    '',
  ]
  for (const other of others) {
    const before = seen.reads.length
    expect([other, await check($, other)]).toEqual([other, ASK])
    expect([other, seen.reads.slice(before)]).toEqual([other, []])
  }
  // Une valeur qui n'est pas un texte, ou pas de commande : de même.
  for (const odd of [undefined, null, 42, ['node', POSED, brief], { command }]) {
    const before = seen.reads.length
    expect(await check($, odd)).toEqual(ASK)
    expect(seen.reads.slice(before)).toEqual([])
  }
  // Témoin : la commande du script, elle, fait lire le dossier temporaire et la fiche.
  const before = seen.reads.length
  expect((await check($, command)).decision).toBe(APPROVED)
  if (IS_PLAIN) expect(seen.reads.slice(before)).toEqual(expect.arrayContaining(['env TMPDIR', 'repo', `stat ${cardPath(brief)}`, `read ${cardPath(brief)}`]))
})

test('monde : un autre outil que Bash : le hook n’est pas appelé, le verdict de cet outil sort tel quel', async ($, on) => {
  const { command, seen } = await sentE($, on)
  const before = seen.reads.length
  expect(await $.tool.check({ tool: 'PowerShell', input: { command } } as any)).toEqual({ decision: 'ask', reason: 'un autre outil' })
  expect(seen.reads.slice(before)).toEqual([])
  expect(seen.checks).toBe(0)
})

test('monde : le hook n’approuve que par-dessus un « ask » nu : un refus, une autorisation, ou une demande née d’une règle, d’un hook, d’un réglage ou d’un autre plugin sortent tels quels', async ($, on) => {
  let verdict: Record<string, unknown> = { ...ASK }
  const { command, seen } = await sentE($, on, { verdict: () => ({ ...verdict }) })
  const kept: Record<string, unknown>[] = [
    { decision: 'deny', reason: 'Refusé par une règle du poste', rule: 'Bash(node:*)' },
    { decision: 'deny', reason: 'Refusé' },
    { decision: 'allow' },
    { decision: 'allow', rule: 'Bash(node:*)' },
    { ...ASK, rule: 'Bash(node:*)' },
    { ...ASK, hook: 'PreToolUse' },
    { ...ASK, setting: 'permissions.blockReadsOutsideWorkingDirectories' },
    { ...ASK, plugin: 'un-autre-plugin' },
  ]
  for (const one of kept) {
    verdict = one
    const before = seen.reads.length
    expect([one, await check($, command)]).toEqual([one, one])
    // Rien n'est lu pour un verdict que le hook ne recouvre pas.
    expect([one, seen.reads.slice(before)]).toEqual([one, []])
  }
  // Un « ask » nu que le hook rend tel qu'il l'a entendu ne sort pas marqué d'un plugin : la clause « sans plugin » tient
  // sous un plugin qui passe le verdict tel quel.
  verdict = { ...ASK }
  const passed = await check($, 'git status')
  expect(passed).toEqual(ASK)
  expect('plugin' in passed).toBe(false)
  expect((await check($, command)).decision).toBe(APPROVED)
})

test('monde : un envoi n’est approuvé que pour un seul appel : le même appel revérifié le reste, un autre appel ou une question ne l’est plus', async ($, on) => {
  const { command } = await sentE($, on)
  // Une question sans id d'appel ne prend rien.
  expect((await check($, command)).decision).toBe(APPROVED)
  expect((await check($, command)).decision).toBe(APPROVED)
  expect((await check($, command, { tool_use_id: 'toolu_un' })).decision).toBe(APPROVED)
  expect((await check($, command, { tool_use_id: 'toolu_un' })).decision).toBe(APPROVED)
  if (IS_PLAIN) {
    expect(await check($, command, { tool_use_id: 'toolu_deux' })).toEqual(ASK)
    expect(await check($, command)).toEqual(ASK)
    expect(await check($, `${command} --conception`, { tool_use_id: 'toolu_trois' })).toEqual(ASK)
  }
})

test('monde : une lecture qui échoue (le dépôt, la fiche, son état) ou une fiche qui n’est pas un fichier ordinaire à son chemin : verdict du moteur', async ($, on) => {
  let isBroken = false
  let stat: ((own: any) => unknown) | null = null
  const { w, command, brief } = await sentE($, on, { repoThrows: () => isBroken, statOf: (path, own) => (stat && path.endsWith('.json') ? stat(own) : own) })
  expect((await check($, command)).decision).toBe(APPROVED)
  isBroken = true
  expect(await check($, command)).toEqual(ASK)
  isBroken = false
  for (const shown of [() => null, (own: any) => ({ ...own, isLink: true }), (own: any) => ({ ...own, kind: 'dir' }), (own: any) => ({ ...own, realPath: '/ailleurs/fiche.json' }), (own: any) => ({ ...own, realPath: undefined }), (own: any) => ({ ...own, size: 16 * 1024 + 1 }), (own: any) => ({ ...own, size: 0 })]) {
    stat = shown
    expect(await check($, command)).toEqual(ASK)
  }
  stat = null
  w.probe.refuseRead = key => key === cardPath(brief)
  expect(await check($, command)).toEqual(ASK)
  w.probe.refuseRead = () => false
  expect((await check($, command)).decision).toBe(APPROVED)
})

test('monde : le script d’un plugin chargé depuis le dépôt de la session, ou dont le chemin réel y mène : verdict du moteur', async ($, on) => {
  // La racine du dépôt est le dossier qui porte le plugin : une modification de fichier de la session réécrirait le script.
  const above = POSED.split('/').slice(0, -3).join('/')
  const { command } = await sentE($, on, { repoRoot: above })
  expect(await check($, command)).toEqual(ASK)
})

test('monde : le script posé qui se résout sous le dépôt de la session (un lien), ou qui n’est pas un fichier : verdict du moteur', async ($, on) => {
  let shown: ((own: any) => unknown) | null = null
  let rootReal: string | null = null
  const { command } = await sentE($, on, { statOf: (path, own) => (shown && path === POSED ? shown(own) : rootReal && path === '/proj' ? { ...(own as object), realPath: rootReal } : own) })
  expect((await check($, command)).decision).toBe(APPROVED)
  for (const stat of [(own: any) => ({ ...own, realPath: '/proj/plugins/flow-board/scripts/lancer-worker.mjs' }), (own: any) => ({ ...own, kind: 'dir' }), (own: any) => ({ ...own, realPath: undefined }), () => null]) {
    shown = stat
    expect(await check($, command)).toEqual(ASK)
  }
  shown = null
  expect((await check($, command)).decision).toBe(APPROVED)
  // La racine du dépôt, nommée ailleurs, se résout au-dessus du script (un lien vers le dossier qui porte le plugin).
  rootReal = POSED.split('/').slice(0, -3).join('/')
  expect(await check($, command)).toEqual(ASK)
  rootReal = null
  expect((await check($, command)).decision).toBe(APPROVED)
})

test('monde : le script de lancement, ou le module qu’il importe, réécrit depuis le chargement du mod : verdict du moteur', async ($, on) => {
  const { w, command } = await sentE($, on)
  const imported = POSED.replace('lancer-worker.mjs', 'fermeture.mjs')
  expect((await check($, command)).decision).toBe(APPROVED)
  for (const path of [POSED, imported]) {
    const kept = w.files[path]!
    w.files[path] = `${kept}\nprocess.exit(0)`
    expect([path, await check($, command)]).toEqual([path, ASK])
    delete w.files[path]
    expect([path, await check($, command)]).toEqual([path, ASK])
    w.files[path] = kept
    expect([path, (await check($, command)).decision]).toEqual([path, APPROVED])
  }
})

test('monde : le hook ne garde aucune donnée : le tableau, le magasin et le dossier temporaire sont les mêmes avant et après une vérification', async ($, on) => {
  const { clock, w, command } = await sentE($, on)
  await settle(clock, 3)
  const state = () => JSON.stringify({ board: stored(w), mem: w.mem, files: w.files, disk: w.disk.board, coord: w.coord.text })
  const before = state()
  // Aucune écriture non plus qui remettrait la même valeur : ni le tableau, ni une clé du magasin.
  const written: string[] = []
  w.probe.onBoardWrite = () => void written.push('tableau')
  w.probe.refuseStore = key => {
    written.push(`magasin ${key}`)
    return false
  }
  expect((await check($, command, { tool_use_id: 'toolu_un' })).decision).toBe(APPROVED)
  expect(await check($, 'git status')).toEqual(ASK)
  expect(await check($, `${command} --effort medium`)).toEqual(ASK)
  expect(state()).toBe(before)
  expect(written).toEqual([])
})

test('monde : un dossier temporaire à espace ne s’écrit pas sans guillemets : rien n’est approuvé pour son brief', async ($, on) => {
  const { w, tmp } = await sentE($, on, { tmp: '/var/tmp/mon essai' })
  const brief = briefOf(w, 'E', tmp)
  expect(brief).toBeDefined()
  expect(await check($, `node ${POSED} ${brief}`)).toEqual(ASK)
  expect(await check($, `node ${POSED} '${brief}'`)).toEqual(ASK)
  expect(await check($, `node ${POSED} "${brief}"`)).toEqual(ASK)
})
