// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { APPROVED_MODES, launchCommand, launchWords } from '../hooks/approbation.ts'
import { DIRECT_LAUNCH_TOAST, SCRIPT_NO_BRIEF_WHY, SCRIPT_UNSAFE_WHY, launchHow } from '../hooks/decoupage.ts'
import { additionName } from '../hooks/fiche-lancement.ts'
import { newNightWatch } from '../hooks/night.ts'
import { BUG_BEFORE, BUG_OPTIONS, ITEMS_BEFORE, ITEMS_NO_GIT_BEFORE, ITEMS_NO_GIT_OPTIONS, ITEMS_OPTIONS } from './lancement-d-avant.ts'
import { PANE, PLUGIN, TOOL, coordFile, seatOf, settle, start, stored, world, writeBoard, type World } from './monde-coordination.ts'
import { APP_WORDS, IS_PLAIN, POSED, additionOf } from './script-pose.ts'

// La demande de lancement d'un groupe ne décrit plus que le terminal. Invariant : « La demande de lancement d'un
// groupe ne fait lancer que la commande du script de lancement, au chemin posé et gardé par le mod, avec le chemin
// d'un brief que le mod vient d'écrire ; quand ce chemin n'est pas sûr, ou qu'un brief ou sa fiche ne s'est pas écrit,
// la commande `claude --bg` directe d'aujourd'hui ; jamais l'app. » Les workers qui gardent les deux voies (le
// diagnostic d'un bug, les améliorations d'une rétro) rendent leur texte d'avant, à l'octet près.

const T0 = 900_000_000
const TMP = '/var/tmp/essai'
const SCRIPT = '/opt/poste/.claude/plugins/cache/m/flow-board/1.0.0/scripts/lancer-worker.mjs'

/** Les options que la demande d'un groupe passe à `launchHow` (`effort` : la consigne d'effort, ici un mot témoin). */
const GROUP = { many: false, isRepo: true, ownFolder: true, trustInProcedure: true, title: 'Boutique · Groupe <id> · <thème>', oldHead: undefined, worktree: 'groupe-boutique-<id>', effort: 'EFFORT', ref: null } as const

/** Ce qui vaut toujours, quelle que soit la voie : la sortie relevée, la confiance du dossier, pas de filet d'inactivité. */
const ALWAYS = [
  'claude --bg affiche « backgrounded · <id> · <titre> », que le tableau de bord relève : une commande par worker, sans tube ni filtre sur sa sortie, ni redirection',
  "s'il répond « Workspace not trusted », demande-moi de lancer claude une fois dans ce dossier",
  "Pas de filet d'inactivité : le message final de",
]

const noApp = (text: string): void => {
  for (const word of APP_WORDS) expect([word, text.includes(word)]).toEqual([word, false])
}

// ─── Les textes, forme par forme ───────────────────────────────────────────

test('un bug et les améliorations d’une rétro gardent leur texte d’avant, à l’octet près, les deux voies comprises', () => {
  expect(launchHow(BUG_OPTIONS)).toBe(BUG_BEFORE)
  expect(launchHow(ITEMS_OPTIONS)).toBe(ITEMS_BEFORE)
  expect(launchHow(ITEMS_NO_GIT_OPTIONS)).toBe(ITEMS_NO_GIT_BEFORE)
  // Les deux voies y sont toujours : l'app, puis le terminal.
  for (const text of [BUG_BEFORE, ITEMS_BEFORE, ITEMS_NO_GIT_BEFORE]) {
    expect(text).toContain("Dans l'app Desktop (tu as l'outil start_session) : start_session, avec initiation user_asked")
    expect(text).toContain('Dans le CLI (pas de start_session) : ')
    expect(text).toContain('claude --bg -n ')
  }
  expect(ITEMS_BEFORE).toContain('use_worktree true et branch_name "ameliorations-boutique"')
})

test('un groupe, ses briefs écrits, le script en état de servir : une seule voie, la commande du script, sans guillemets ni rien de l’app', () => {
  const one = launchHow({ ...GROUP, brief: true, way: { script: SCRIPT } })
  noApp(one)
  expect(one.startsWith('EFFORT Le brief de la session est déjà écrit par flow-board, un fichier par groupe (liste ci-dessous) : ne le réécris pas et ne le modifie pas ; ajoute seulement ce qui varie : ta référence entre crochets et ton nom du moment (lus par ListAgents), ')).toBe(true)
  // Le fichier d'ajout : écrit par l'outil Write, au chemin que la commande du groupe nomme.
  expect(one).toContain("Écris ce qui varie, par l'outil Write, dans le fichier d'ajout du groupe : un fichier neuf, au chemin exact que sa commande nomme après --ajout (liste ci-dessous), de 16 Kio au plus ; son texte suit celui du brief, sous sa dernière rubrique « Ce qui varie ». ")
  // La commande : celle du script, à son chemin posé, telle qu'écrite ; ni titre, ni worktree, ni modèle recopié.
  expect(one).toContain(`Puis lance la session par le shell, au premier plan, par la commande de son groupe, telle qu'écrite ci-dessous, sans guillemets : node <script> <brief> --ajout <ajout>. C'est le script de lancement de flow-board (${SCRIPT}) : il lit le titre, le worktree, le modèle et l'effort de la session dans la fiche posée à côté du brief et lance claude --bg lui-même ; ne lance pas claude --bg toi-même. `)
  for (const absent of ['claude --bg -n', "-w '", 'groupe-boutique-<id>', 'Boutique · Groupe <id> · <thème>', '"$(cat', 'test -s', "'<ajout>'", '<prompt>', '--effort <effort>', '--model']) expect([absent, one.includes(absent)]).toEqual([absent, false])
  // Ce qui s'ajoute, et rien d'autre.
  expect(one).toContain("À la fin de la commande, ajoute seulement : --effort high s'il reste au groupe un choix de conception (l'effort du groupe, celui de sa ligne, est déjà dans la fiche) ; --permission-mode <mode> au mode de cette discussion si tu le connais : sinon, ses messages attendraient mon accord. Rien d'autre : ni guillemets, ni autre commande avant ou après elle sur la même ligne. ")
  // La vérification du brief : le script la fait, et la demande dit quoi faire de son refus.
  expect(one).toContain("Le script vérifie lui-même que le brief et sa fiche sont là et en forme : s'il refuse (« REFUS : … »), ne lance pas cette session autrement et dis-le-moi (« Annuler » sur sa ligne au tableau de bord, puis un nouveau lancement écrit un nouveau brief). ")
  expect(one).toContain('Le script rend la sortie de claude --bg telle quelle : claude --bg affiche « backgrounded · <id> · <titre> »')
  for (const kept of ALWAYS) expect([kept, one.includes(kept)]).toEqual([kept, true])
  expect(one).toContain("Le brief dit déjà à la session comment t'écrire par ta référence (la ligne de ListAgents qui la porte, ton nom en repli, jamais une session dont le titre commence par « Boutique · », ses sœurs) et de finir par un message à cette discussion (il la réveille, même inactive)")
  // Plusieurs groupes : chaque session, le fichier d'ajout de chaque groupe.
  const many = launchHow({ ...GROUP, many: true, brief: true, way: { script: SCRIPT } })
  noApp(many)
  expect(many).toContain('Le brief de chaque session est déjà écrit par flow-board')
  expect(many).toContain("dans le fichier d'ajout de chaque groupe")
  expect(many).toContain('Puis lance chaque session par le shell, au premier plan, par la commande de son groupe')
  // La référence que ce processus a écrite : donnée dans ce qui varie, sans rappel de ListAgents.
  const known = launchHow({ ...GROUP, ref: '[a1b2c3]', brief: true, way: { script: SCRIPT } })
  expect(known).toContain('ta référence entre crochets, [a1b2c3] (flow-board la tient de ton dernier envoi')
  expect(known).not.toContain('ListAgents pour lire')
})

test('le script ne sert pas (chemin hors forme), les briefs écrits : la commande claude --bg directe d’avant, sans la voie de l’app, avec la raison', () => {
  const before = launchHow({ ...GROUP, brief: true })
  const direct = launchHow({ ...GROUP, brief: true, way: { script: null, cause: 'unsafe' } })
  noApp(direct)
  // Le texte d'avant, moins la phrase de l'app et le renvoi au CLI, plus la raison à leur place.
  const app = /Dans l'app Desktop \(tu as l'outil start_session\).*?s'il y en a une\)\. »\. /
  expect(app.test(before)).toBe(true)
  expect(direct).toBe(before.replace(app, `${SCRIPT_UNSAFE_WHY} `).replace("Dans le CLI (pas de start_session) : appelle d'abord ListAgents", "Appelle d'abord ListAgents"))
  expect(direct).toContain(`${SCRIPT_UNSAFE_WHY} Appelle d'abord ListAgents pour lire le nom de cette discussion et sa référence entre crochets (« This session is <nom> [<ref>] »), écris ce qui varie dans un fichier temporaire à toi (<ajout>), puis lance la session par le shell, au premier plan : test -s <brief> && claude --bg -n 'Boutique · Groupe <id> · <thème>' --effort <effort> -w 'groupe-boutique-<id>' (un worktree à elle) "$(cat <brief> '<ajout>')"`)
  expect(direct).toContain('Avant de lancer la session, vérifie que son brief est là et pas vide (test -s <brief>)')
  expect(SCRIPT_UNSAFE_WHY).toContain("Le script de lancement de flow-board ne sert pas ici : son chemin ou celui d'un brief ne s'écrit pas sans guillemets")
  expect(SCRIPT_UNSAFE_WHY).toContain('dis-le-moi en une ligne en lançant')
  for (const kept of ALWAYS) expect([kept, direct.includes(kept)]).toEqual([kept, true])
  // La référence connue : donnée à la place de ListAgents.
  const known = launchHow({ ...GROUP, ref: '[a1b2c3]', brief: true, way: { script: null, cause: 'unsafe' } })
  expect(known).toContain(`${SCRIPT_UNSAFE_WHY} Ta référence est [a1b2c3] (flow-board la tient de ton dernier envoi`)
  noApp(known)
})

test('un brief ou sa fiche ne s’est pas écrit : la commande claude --bg directe d’avant, sans brief ni voie de l’app, avec la raison', () => {
  const before = launchHow({ ...GROUP })
  const app = /Dans l'app Desktop \(tu as l'outil start_session\).*?\. (?=Dans le CLI)/
  expect(app.test(before)).toBe(true)
  const expected = before.replace(app, `${SCRIPT_NO_BRIEF_WHY} `).replace("Dans le CLI (pas de start_session) : appelle d'abord ListAgents", "Appelle d'abord ListAgents")
  // Que le script soit en état de servir ou non : sans brief, c'est le brief qui manque.
  for (const way of [{ script: SCRIPT }, { script: null, cause: 'no-brief' }] as const) {
    const direct = launchHow({ ...GROUP, way })
    noApp(direct)
    expect(direct).toBe(expected)
  }
  expect(expected).toContain(`EFFORT ${SCRIPT_NO_BRIEF_WHY} Appelle d'abord ListAgents pour lire le nom de cette discussion et sa référence entre crochets (« This session is <nom> [<ref>] »), puis lance la session par le shell : claude --bg -n 'Boutique · Groupe <id> · <thème>' --effort <effort> -w 'groupe-boutique-<id>' (un worktree à elle) "<prompt>"`)
  expect(SCRIPT_NO_BRIEF_WHY).toContain("Le script de lancement de flow-board ne sert pas ici : il lui faut le brief et la fiche que flow-board écrit, et l'un d'eux ne s'est pas écrit")
  for (const kept of ALWAYS) expect([kept, expected.includes(kept)]).toEqual([kept, true])
  // Sans git : la commande directe le dit, sans rien de l'app.
  const noGit = launchHow({ ...GROUP, isRepo: false, way: { script: SCRIPT } })
  noApp(noGit)
  expect(noGit).toContain("claude --bg -n 'Boutique · Groupe <id> · <thème>' --effort <effort> (sans -w : ce dossier n’a pas de git) \"<prompt>\"")
})

test('la commande que la demande écrit pour un groupe est celle que le hook d’approbation lit, avec ses seuls ajouts permis', () => {
  const brief = `${TMP}/flow-board-brief-m1-A-17.md`
  const got = launchCommand(SCRIPT, brief)
  expect(got).toEqual({ command: `node ${SCRIPT} ${brief} --ajout ${TMP}/flow-board-ajout-m1-A-17.md`, addition: `${TMP}/flow-board-ajout-m1-A-17.md` })
  expect(launchWords(got!.command, SCRIPT)).toEqual({ brief, addition: `${TMP}/flow-board-ajout-m1-A-17.md` })
  // Ce que la demande dit d'ajouter à la fin : toujours lu par le hook.
  expect(launchWords(`${got!.command} --effort high`, SCRIPT)).toEqual({ brief, addition: `${TMP}/flow-board-ajout-m1-A-17.md`, effort: 'high' })
  for (const mode of APPROVED_MODES) expect([mode, launchWords(`${got!.command} --effort high --permission-mode ${mode}`, SCRIPT) !== null]).toEqual([mode, true])
  // Le brief Fable a son fichier d'ajout à lui ; un chemin à lettre de lecteur s'écrit de même.
  expect(launchCommand(SCRIPT, `${TMP}/flow-board-brief-m1-A-17-fable.md`)!.addition).toBe(`${TMP}/flow-board-ajout-m1-A-17-fable.md`)
  expect(launchCommand('C:/w/.claude/plugins/flow-board/scripts/lancer-worker.mjs', 'C:/w/Temp/flow-board-brief-m1-A-17.md')!.command).toBe('node C:/w/.claude/plugins/flow-board/scripts/lancer-worker.mjs C:/w/Temp/flow-board-brief-m1-A-17.md --ajout C:/w/Temp/flow-board-ajout-m1-A-17.md')
  // Aucune commande quand le script n'est pas posé, ou qu'un chemin ne s'écrit pas tel quel : la demande prend claude --bg.
  const none: [string | null, unknown][] = [
    [null, brief],
    ['/opt/mon poste/scripts/lancer-worker.mjs', brief],
    ['/opt/poste/scripts/autre.mjs', brief],
    [SCRIPT, '/var/tmp/mon essai/flow-board-brief-m1-A-17.md'],
    [SCRIPT, '/var/tmp/es~1/flow-board-brief-m1-A-17.md'],
    [SCRIPT, 'flow-board-brief-m1-A-17.md'],
    [SCRIPT, `${TMP}/autre-m1-A-17.md`],
    [SCRIPT, `${TMP}/flow-board-brief-m1-A-17.json`],
    [SCRIPT, `${TMP}/flow-board-brief-m1-A-17.md; rm -rf x`],
    [SCRIPT, "/var/tmp/essai'/flow-board-brief-m1-A-17.md"],
    [SCRIPT, undefined],
    [SCRIPT, 7],
  ]
  for (const [script, path] of none) expect([script, path, launchCommand(script, path)]).toEqual([script, path, null])
})

test('le nom du fichier d’ajout : celui du brief, « ajout » à la place de « brief », et rien pour un autre nom', () => {
  expect(additionName('flow-board-brief-m1-A-17.md')).toBe('flow-board-ajout-m1-A-17.md')
  expect(additionName('flow-board-brief-m1-A-17-fable.md')).toBe('flow-board-ajout-m1-A-17-fable.md')
  for (const bad of ['', 'brief.md', 'flow-board-brief-m1-A-17.json', 'flow-board-ajout-m1-A-17.md', 'x/flow-board-brief-m1-A-17.md', 'flow-board-brief-m1 A-17.md', `flow-board-brief-${'a'.repeat(200)}.md`, null, undefined, 7, {}]) {
    expect([bad, additionName(bad)]).toEqual([bad, null])
  }
})

// ─── Monde : la demande entière ────────────────────────────────────────────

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

/** Le monde de la coordination, plus un dossier temporaire du système (`TMPDIR`) et un dépôt git. */
const scene = (on: any, tmp = TMP) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'TMPDIR' ? tmp : undefined }) as any)
  on('fs.stat', (_$: unknown, e: { path: string }) => {
    if (e.path === tmp) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: tmp } } as any
    if (e.path in w.files) return { value: { kind: 'file', size: w.files[e.path]!.length, mtimeMs: 0, isLink: false, realPath: e.path } } as any
    throw new Error(`ENOENT ${e.path}`)
  })
  on('session.repo', () => ({ value: { root: '/proj', remote: null, internal: false, name: null } }) as any)
  on('ui.status', () => ({ value: undefined }) as any)
  return { clock, w, tmp }
}

const press = async ($: any, key: string) => {
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await pane.press({ key })
  await pane.unmount()
}

const briefOf = (w: World, group: string, tmp = TMP): string =>
  Object.keys(w.files)
    .filter(p => p.startsWith(`${tmp}/flow-board-brief-`) && new RegExp(`-${group}-\\d+(?:-fable)?\\.md$`).test(p))
    .sort()
    .at(-1)!

/** Une mission tenue ici, découpée en deux groupes (A, E), rien d'envoyé. */
const mission = async ($: any, on: any, tmp = TMP) => {
  const s = scene(on, tmp)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...LOT } as any)
  await settle(s.clock, 1)
  return s
}

/** Ce que la demande écrit pour un groupe quand le script sert : sa commande entière. */
const commandOf = (w: World, group: string, tmp = TMP): string => `node ${POSED} ${briefOf(w, group, tmp)} --ajout ${additionOf(briefOf(w, group, tmp))}`

test('monde : le clic « ↗ Worker » donne la seule commande du script, écrite en entier, que le hook lit telle quelle', async ($, on) => {
  const { clock, w } = await mission($, on)
  await press($, 'launch-linked-E')
  await settle(clock, 1)
  const text = w.fills.at(-1)!
  noApp(text)
  if (!IS_PLAIN) {
    expect(text).toContain(SCRIPT_UNSAFE_WHY)
    return
  }
  expect(text).toContain(`Commandes de lancement écrites par flow-board (une par groupe, à lancer telle quelle, son fichier d'ajout écrit d'abord) : groupe E : ${commandOf(w, 'E')}. `)
  // La commande de la demande, et ce qu'elle dit d'y ajouter : lue par le hook, mot pour mot.
  const command = /groupe E : (node \S+ \S+ --ajout \S+)\. /.exec(text)![1]!
  expect(command).toBe(commandOf(w, 'E'))
  expect(launchWords(command, POSED)).toEqual({ brief: briefOf(w, 'E'), addition: additionOf(briefOf(w, 'E')) })
  expect(launchWords(`${command} --effort high --permission-mode auto`, POSED)).not.toBeNull()
  // Rien de la commande directe, et aucun toast de repli.
  for (const absent of ['claude --bg -n', '"$(cat', 'test -s', 'Briefs écrits par flow-board']) expect([absent, text.includes(absent)]).toEqual([absent, false])
  expect(w.toasts.some(t => t.includes('sans le script de lancement'))).toBe(false)
  expect(w.toasts.at(-1)).toBe('Worker pour E : la demande est dans le prompt, Entrée pour la lancer')
})

test('monde : plusieurs groupes lancés ensemble : une commande par groupe, chacune avec son brief et son fichier d’ajout', async ($, on) => {
  const { clock, w } = await mission($, on)
  await press($, 'launch-parallel-linked')
  await settle(clock, 1)
  const text = w.fills.at(-1)!
  noApp(text)
  if (!IS_PLAIN) return
  expect(text).toContain(`une par groupe, à lancer telle quelle, son fichier d'ajout écrit d'abord) : groupe A : ${commandOf(w, 'A')} ; groupe E : ${commandOf(w, 'E')}. `)
  expect(text).toContain('Puis lance chaque session par le shell, au premier plan, par la commande de son groupe')
})

test('monde : « ↗ xhigh » et « ↗ Fable » : la même commande du script, le modèle et l’effort dans la fiche, rien à monter ici', async ($, on) => {
  const { clock, w } = await mission($, on)
  await press($, 'launch-xhigh-A')
  await settle(clock, 1)
  const xhigh = w.fills.at(-1)!
  noApp(xhigh)
  expect(xhigh).toContain("Son effort part au lancement : --effort xhigh dans claude --bg, que le script de lancement passe lui-même d'après la fiche du groupe (à écrire toi-même seulement dans une commande claude --bg directe) ; rien à monter ici.")
  expect(JSON.parse(w.files[briefOf(w, 'A').replace(/\.md$/, '.json')]!)).toMatchObject({ model: 'opus', effort: 'xhigh' })
  expect(w.toasts.at(-1)).toBe('Worker pour A en xhigh : la demande est dans le prompt, Entrée pour la lancer')
  await press($, 'launch-fable-E')
  await settle(clock, 1)
  const fable = w.fills.at(-1)!
  noApp(fable)
  expect(fable).toContain("elle part sur Opus, --model opus dans claude --bg, que le script de lancement passe lui-même d'après la fiche du groupe (à écrire toi-même seulement dans une commande claude --bg directe), quel que soit le modèle de cette discussion ou du poste")
  if (IS_PLAIN) {
    expect(xhigh).toContain(`groupe A : ${commandOf(w, 'A')}. `)
    expect(fable).toContain(`groupe E (brief Fable) : ${commandOf(w, 'E')}. `)
    expect(briefOf(w, 'E')).toMatch(/-fable\.md$/)
  }
})

test('monde : un dossier temporaire à espace : la commande claude --bg directe, la raison dans la demande et au tableau de bord', async ($, on) => {
  const tmp = '/var/tmp/mon essai'
  const { clock, w } = await mission($, on, tmp)
  await press($, 'launch-linked-E')
  await settle(clock, 1)
  const text = w.fills.at(-1)!
  noApp(text)
  const brief = briefOf(w, 'E', tmp)
  expect(brief).toBeDefined()
  // Le brief est écrit ; son chemin ne s'écrit pas sans guillemets : la demande le cite, et dit pourquoi le script ne sert pas.
  expect(text).toContain(SCRIPT_UNSAFE_WHY)
  expect(text).toContain(`Briefs écrits par flow-board (un par groupe, à passer tels quels) : brief du groupe E : '${brief}'. `)
  expect(text).toContain(`test -s <brief> && claude --bg -n 'Boutique · Groupe <id> · <thème>'`)
  expect(text).not.toContain(`node ${POSED}`)
  expect(text).not.toContain('Commandes de lancement écrites par flow-board')
  // Au tableau de bord : le toast du clic le redit (un second toast cacherait le premier).
  expect(w.toasts).toContain(DIRECT_LAUNCH_TOAST)
  expect(w.toasts.at(-1)).toBe(`Worker pour E : la demande est dans le prompt, Entrée pour la lancer — ${DIRECT_LAUNCH_TOAST}`)
  expect(DIRECT_LAUNCH_TOAST).toContain('Lancement par claude --bg, sans le script de lancement')
  // Rien n'est gardé de ce repli : une demande suivante qui ne le prend pas (ici, un brief qui ne s'écrit pas) ne le redit pas.
  w.probe.refuseWrite = path => path.endsWith('.md')
  const before = w.toasts.length
  await press($, 'launch-linked-A')
  await settle(clock, 1)
  expect(w.fills.at(-1)).toContain(SCRIPT_NO_BRIEF_WHY)
  expect(w.toasts.slice(before)).toEqual(['Worker pour A : la demande est dans le prompt, Entrée pour la lancer'])
})

test('monde : sans dossier temporaire, aucun brief : la commande claude --bg directe, sans brief, avec la raison', async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  on('session.repo', () => ({ value: { root: '/proj', remote: null, internal: false, name: null } }) as any)
  on('ui.status', () => ({ value: undefined }) as any)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...LOT } as any)
  await settle(clock, 1)
  await press($, 'launch-linked-E')
  await settle(clock, 1)
  const text = w.fills.at(-1)!
  noApp(text)
  expect(text).toContain(`${SCRIPT_NO_BRIEF_WHY} Appelle d'abord ListAgents`)
  expect(text).toContain("Le brief n'a pas pu être écrit par flow-board (")
  expect(text).toContain(`claude --bg -n 'Boutique · Groupe <id> · <thème>' --effort <effort> -w `)
  expect(text).not.toContain('lancer-worker.mjs')
  // Ce repli-là ne se dit pas au tableau de bord : la demande dit déjà pourquoi le brief manque.
  expect(w.toasts.some(t => t.includes('sans le script de lancement'))).toBe(false)
})

test('monde : la vague du COO donne la commande du script, comme le clic', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = scene(on)
  writeBoard(w, b => ({ ...b, coo: seatOf('session-COO', T0 - 1000) }))
  await start($)
  await $.tool.call({ tool: TOOL, open: { title: 'Ici', entry: 'implement' }, ...LOT } as any)
  await settle(clock, 1)
  const here = stored(w).runs.find(r => r.title === 'Ici')!
  w.coord.text = coordFile([{ id: 'cwave0001', kind: 'wave', run: here.id, at: T0, wave: 'cwaveclic1', groups: ['A'] }])
  await settle(clock, 6)
  const asked = w.prompts.filter(p => /Confie/.test(p))
  expect(asked).toHaveLength(1)
  noApp(asked[0]!)
  if (IS_PLAIN) expect(asked[0]).toContain(`groupe A : ${commandOf(w, 'A')}. `)
  else expect(asked[0]).toContain(SCRIPT_UNSAFE_WHY)
})

test('monde : un geste de nuit donne la commande du script, comme le clic', { timeoutMs: 30000 }, async ($, on) => {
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
  const asked = w.prompts.filter(p => /Confie/.test(p))
  expect(asked).toHaveLength(1)
  noApp(asked[0]!)
  if (IS_PLAIN) expect(asked[0]).toContain(`groupe A : ${commandOf(w, 'A')}. `)
  else expect(asked[0]).toContain(SCRIPT_UNSAFE_WHY)
})

test('monde : la demande du mode auto donne la commande du script pour chaque groupe de la vague', { timeoutMs: 40000 }, async ($, on) => {
  const { clock, w } = await mission($, on)
  await press($, 'auto-on')
  await press($, 'auto-confirm')
  await $.tool.call({ tool: TOOL, complete: true } as any)
  await $.turn.complete({ answer: 'Fait.', durationMs: 10, isAborted: false, turnId: 't1', reason: 'answer' } as any)
  await settle(clock, 2)
  const asked = w.prompts.filter(p => /Confie/.test(p))
  expect(asked.length).toBeGreaterThan(0)
  const text = asked.at(-1)!
  noApp(text)
  if (IS_PLAIN) {
    expect(text).toContain(`groupe A : ${commandOf(w, 'A')} ; groupe E : ${commandOf(w, 'E')}. `)
    expect(text).toContain('Puis lance chaque session par le shell, au premier plan, par la commande de son groupe')
  } else expect(text).toContain(SCRIPT_UNSAFE_WHY)
})
