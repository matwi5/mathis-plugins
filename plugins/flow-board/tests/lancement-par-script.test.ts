import { expect, mock, test } from 'claude-code/testing'
import { memoryDisk } from './disque-memoire.ts'

import { isLaunchScriptPath, launchScript, launchScriptPath } from '../hooks/closing.ts'
import { backgroundLaunchCount, backgroundLaunches, isBackgroundLaunch, splitCommand } from '../hooks/model.ts'
import type { Board } from '../types'

// Le worker d'un groupe se lance par le script de lancement (`node <script> <brief>`), qui rend la sortie de
// `claude --bg` telle quelle : le tableau de bord reconnaît cette commande comme un lancement, au chemin que le mod
// a posé lui-même à son chargement, et y relève l'id et le titre comme après un `claude --bg`.

const PLUGIN = 'flow-board'
const TOOL = 'mcp__flow-board__flow'
const KEY = 'board:'
const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 110, placement: 'dock', scroll: { offset: 0, bodyRows: 140 }, view: {} },
} as const

const SCRIPT = '/opt/poste/.claude/plugins/cache/m/flow-board/1.0.0/scripts/lancer-worker.mjs'
const BRIEF = '/private/var/tmp/flow-board-brief-m1-A-80000000.md'
const OUT = 'backgrounded · 60481870 · Boutique · Groupe A · Synchro\n  claude attach 60481870    open in this terminal\n'

test('le chemin posé du script de lancement : absolu, à barres obliques, en signes sûrs, sans segment vide, « . » ni « .. », et qui finit par lancer-worker.mjs', () => {
  for (const good of [SCRIPT, 'C:/Users/m/.claude/plugins/cache/m/flow-board/0.93.0/scripts/lancer-worker.mjs', '/a/lancer-worker.mjs', '/opt/a_b~c+d@e/lancer-worker.mjs']) expect([good, isLaunchScriptPath(good)]).toEqual([good, true])
  const bad = [
    'relatif/lancer-worker.mjs',
    'lancer-worker.mjs',
    '/a b/lancer-worker.mjs',
    "/a/b'c/lancer-worker.mjs",
    '/a/"b"/lancer-worker.mjs',
    '/a/$(id)/lancer-worker.mjs',
    '/a/b;c/lancer-worker.mjs',
    '/a/b\n/lancer-worker.mjs',
    '/a/../b/lancer-worker.mjs',
    '/a/./lancer-worker.mjs',
    '/a//lancer-worker.mjs',
    '//serveur/partage/lancer-worker.mjs',
    'C:\\Users\\m\\scripts\\lancer-worker.mjs',
    'C:/Users/m\\scripts/lancer-worker.mjs',
    '/a/b/fermeture.mjs',
    '/a/b/lancer-worker.mjs.bak',
    '/a/b/autre-lancer-worker.mjs',
    '/a/b/lancer-worker.mjs/',
    `/${'a'.repeat(400)}/lancer-worker.mjs`,
    null,
    42,
    undefined,
  ]
  for (const value of bad) expect([value, isLaunchScriptPath(value)]).toEqual([value, false])
  // Le chemin gardé : celui que le mod a posé, ou rien.
  expect(launchScriptPath(SCRIPT)).toBe(SCRIPT)
  expect(launchScriptPath('/a b/lancer-worker.mjs')).toBeNull()
  expect(launchScriptPath(null)).toBeNull()
})

test('la commande du script au chemin posé compte comme un lancement, comme claude --bg avec la même sortie', () => {
  const command = `node ${SCRIPT} ${BRIEF}`
  expect(backgroundLaunchCount(command, SCRIPT)).toBe(1)
  expect(backgroundLaunches(command, OUT, SCRIPT)).toEqual([{ id: '60481870', title: 'Boutique · Groupe A · Synchro' }])
  expect(isBackgroundLaunch(command, SCRIPT)).toBe(true)
  // Ce que les deux fonctions rendent pour claude --bg avec la même sortie.
  const direct = `claude --bg -n 'Boutique · Groupe A · Synchro' --effort medium -w 'groupe-boutique-A' "$(cat ${BRIEF})"`
  expect(backgroundLaunchCount(direct, SCRIPT)).toBe(backgroundLaunchCount(command, SCRIPT))
  expect(backgroundLaunches(direct, OUT, SCRIPT)).toEqual(backgroundLaunches(command, OUT, SCRIPT))
  // Avec ses options.
  expect(backgroundLaunchCount(`node ${SCRIPT} ${BRIEF} --effort high --ajout /private/var/tmp/ajout-A.md --permission-mode auto`, SCRIPT)).toBe(1)
  // claude --bg reste reconnu sans chemin posé, comme aujourd'hui.
  expect(backgroundLaunchCount(direct, null)).toBe(1)
  expect(backgroundLaunches(direct, OUT, null)).toEqual([{ id: '60481870', title: 'Boutique · Groupe A · Synchro' }])
})

test('node suivi d’un autre chemin qui finit par lancer-worker.mjs, ou le chemin posé écrit sous une autre forme : pas un lancement', () => {
  const others = [
    `node /tmp/lancer-worker.mjs ${BRIEF}`,
    `node /opt/poste/.claude/plugins/cache/m/flow-board/1.0.1/scripts/lancer-worker.mjs ${BRIEF}`,
    `node ${SCRIPT}.bak ${BRIEF}`,
    `node ${SCRIPT}x`,
    `node ${SCRIPT.replace(/\//g, '\\')} ${BRIEF}`,
    `node ${SCRIPT.replace('/opt/poste', '/OPT/poste')} ${BRIEF}`,
    `node '${SCRIPT}' ${BRIEF}`,
    `node "${SCRIPT}" ${BRIEF}`,
    `node  ${SCRIPT} ${BRIEF}`,
    `node --inspect ${SCRIPT} ${BRIEF}`,
    `nodejs ${SCRIPT} ${BRIEF}`,
    `bun ${SCRIPT} ${BRIEF}`,
    `echo node ${SCRIPT} ${BRIEF}`,
    `cat ${SCRIPT}`,
    `grep -n claude ${SCRIPT}`,
  ]
  for (const command of others) expect([command, backgroundLaunchCount(command, SCRIPT), backgroundLaunches(command, OUT, SCRIPT)]).toEqual([command, 0, []])
  // Sur un poste Windows, le chemin posé a une lettre de lecteur : une autre casse ou la forme /c/ ne comptent pas.
  const win = 'C:/Users/m/.claude/plugins/cache/m/flow-board/1.0.0/scripts/lancer-worker.mjs'
  expect(backgroundLaunchCount(`node ${win} C:/Temp/flow-board-brief-m1-A-8.md`, win)).toBe(1)
  for (const other of [win.replace('C:/', 'c:/'), win.replace('C:/', '/c/'), win.replace(/\//g, '\\')]) expect([other, backgroundLaunchCount(`node ${other} C:/Temp/flow-board-brief-m1-A-8.md`, win)]).toEqual([other, 0])
})

test('sans chemin posé, ou quand il ne passe pas sa garde : la commande du script n’est pas un lancement', () => {
  const command = `node ${SCRIPT} ${BRIEF}`
  expect([backgroundLaunchCount(command, null), backgroundLaunches(command, OUT, null), isBackgroundLaunch(command, null)]).toEqual([0, [], false])
  // Un chemin hors forme n'est jamais « posé » : la commande écrite avec lui ne compte pas.
  for (const unsafe of ['/a b/lancer-worker.mjs', 'relatif/lancer-worker.mjs', '/a/../lancer-worker.mjs', '/a/b/autre.mjs']) {
    expect([unsafe, backgroundLaunchCount(`node ${unsafe} ${BRIEF}`, launchScriptPath(unsafe))]).toEqual([unsafe, 0])
  }
  // Le chemin par défaut des trois fonctions est celui que le mod a posé (`launchScript`).
  const before = launchScript.path
  try {
    launchScript.path = null
    expect(backgroundLaunchCount(command)).toBe(0)
    launchScript.path = SCRIPT
    expect([backgroundLaunchCount(command), isBackgroundLaunch(command), backgroundLaunches(command, OUT)]).toEqual([1, true, [{ id: '60481870', title: 'Boutique · Groupe A · Synchro' }]])
    launchScript.path = '/a b/lancer-worker.mjs'
    expect(backgroundLaunchCount('node /a b/lancer-worker.mjs x')).toBe(0)
  } finally {
    launchScript.path = before
  }
})

test('la commande du script comme segment d’une commande composée, et deux commandes du script : comptées segment par segment', () => {
  const one = `node ${SCRIPT} ${BRIEF}`
  const other = `node ${SCRIPT} /private/var/tmp/flow-board-brief-m1-B-80000000.md`
  expect(backgroundLaunchCount(`test -s ${BRIEF} && ${one}`, SCRIPT)).toBe(1)
  expect(backgroundLaunchCount(`${one} | tail -3`, SCRIPT)).toBe(1)
  expect(backgroundLaunchCount(`${one}; ${other}`, SCRIPT)).toBe(2)
  expect(backgroundLaunchCount(`${one} && ${other}`, SCRIPT)).toBe(2)
  expect(backgroundLaunchCount(`${one}\n${other}`, SCRIPT)).toBe(2)
  const two = 'backgrounded · 60481870 · Boutique · Groupe A · Synchro\nbackgrounded · 4c9ac344 · Boutique · Groupe B · Règles\n'
  // Un lancement par le script et un claude --bg direct dans la même commande.
  expect(backgroundLaunchCount(`${one} && claude --bg -n x y`, SCRIPT)).toBe(2)
  // Avec des guillemets dans la commande, seul le claude --bg reste compté ; la sortie se lit quand même en entier, la ligne du script comprise.
  expect(backgroundLaunchCount(`${one} && claude --bg -n 'x' "y"`, SCRIPT)).toBe(1)
  expect(backgroundLaunches(`${one} && claude --bg -n 'x' "y"`, two, SCRIPT)).toHaveLength(2)
  expect(backgroundLaunches(`${one}; ${other}`, two, SCRIPT)).toEqual([
    { id: '60481870', title: 'Boutique · Groupe A · Synchro' },
    { id: '4c9ac344', title: 'Boutique · Groupe B · Règles' },
  ])
})

test('la commande du script se lit telle qu’écrite : derrière un préfixe, une variable, ou dans une commande à guillemet, barre inverse, commentaire, heredoc, parenthèse ou accolade, elle ne compte pas', () => {
  const one = `node ${SCRIPT} ${BRIEF}`
  const never = [
    // Un préfixe changerait ce que le shell lance (le module Python « node », un autre environnement).
    `python3 -m ${one}`,
    `env ${one}`,
    `X=1 ${one}`,
    `sudo ${one}`,
    `time ${one}`,
    `npx ${one}`,
    `( ${one} )`,
    `{ ${one}; }`,
    `f() {\n${one}\n}`,
    // Une variable : le shell du Mac ne la découpe pas en mots, et un élément de tube ne la donne pas au suivant.
    `S=${SCRIPT}; node $S ${BRIEF}`,
    `S=${SCRIPT} | node $S ${BRIEF}`,
    `L='node ${SCRIPT}'; $L ${BRIEF}`,
    // Du texte que le shell ne lance pas : le corps d'un heredoc, un commentaire, une chaîne.
    `cat > note.md <<\\EOF\n${one}\nEOF`,
    `cat > note.md <<EOF\n${one}\nEOF`,
    `echo ok # puis ; ${one}`,
    `echo \\"'"; ${one}; "'`,
    `echo "à lancer" && ${one}`,
    `echo 'x'; ${one}`,
    `echo \`date\`; ${one}`,
    `echo $(date); ${one}`,
    `${one} \\\n--effort high`,
  ]
  for (const command of never) expect([command, backgroundLaunchCount(command, SCRIPT), backgroundLaunches(command, OUT, SCRIPT)]).toEqual([command, 0, []])
  // Les commandes composées sans aucun de ces signes restent comptées, segment par segment.
  for (const command of [`test -s ${BRIEF} && ${one}`, `${one} > /private/var/tmp/sortie.log`, `${one} 2>&1 | tail -3`, `ls /private/var/tmp/*.md; ${one}`]) expect([command, backgroundLaunchCount(command, SCRIPT)]).toEqual([command, 1])
})

test('un claude --bg que le shell ne lance pas n’est pas un lancement : corps d’un heredoc à délimiteur échappé, commentaire, variable posée par un élément de tube ou une commande d’arrière-plan', () => {
  const direct = 'claude --bg -n x y'
  const never = [`cat > note.md <<\\EOF\n${direct}\nEOF`, `cat > note.md <<-\\FIN\n\t${direct}\n\tFIN`, `echo ok # puis ; ${direct}`, `# ${direct}`, `C=claude | $C --bg -n x y`, `C=claude & $C --bg -n x y`]
  for (const command of never) expect([command, backgroundLaunchCount(command, null), isBackgroundLaunch(command, null)]).toEqual([command, 0, false])
  // Ce qui se lance reste compté : après le heredoc, après le commentaire d'une ligne, un « # » au milieu d'un mot ou
  // derrière une espace échappée, une variable posée avant (même sous condition), une commande d'arrière-plan.
  const still = [
    `cat > note.md <<\\EOF\nprose\nEOF\n${direct}`,
    `echo ok # note\n${direct}`,
    `echo issue#12; ${direct}`,
    `echo a\\ #; ${direct}`,
    `echo a\\;b; ${direct}`,
    `C=claude; $C --bg -n x y`,
    `[ -n "$C" ] || C=claude; $C --bg -n x y`,
    `sleep 1 & ${direct}`,
    `claude --bg -n 'Lot · Groupe A · #12' "$(cat /tmp/brief.md)"`,
  ]
  for (const command of still) expect([command, backgroundLaunchCount(command, null)]).toEqual([command, 1])
})

test('une commande de l’outil PowerShell se découpe comme avant : la barre inverse y est un signe de chemin, pas un échappement', () => {
  const direct = 'claude --bg -n x y'
  // Un chemin qui finit par une barre inverse, puis un séparateur : la suite reste un segment.
  for (const command of [`Set-Location C:\\w\\proj\\\n${direct}`, `cd C:\\proj\\; ${direct}`, `cd C:\\proj\\ && ${direct}`]) expect([command, backgroundLaunchCount(command, null)]).toEqual([command, 1])
  // Un guillemet derrière une barre inverse ouvre une chaîne, comme PowerShell le lit : ce qu'elle contient ne se lance pas.
  expect(backgroundLaunchCount(`echo \\"; ${direct}"`, null)).toBe(0)
  expect(splitCommand('cd C:\\proj\\; npm test').map(s => s.text)).toEqual(['cd C:\\proj\\', 'npm test'])
  expect(splitCommand('a & b; c | d\ne').map(s => s.next)).toEqual(['&', ';', '|', '\n', ''])
})

const LOT = {
  tickets: [
    { id: 'a1', name: 'Code', files: ['src/a.ts'] },
    { id: 'e1', name: 'Icône', files: ['assets/icon.svg'] },
  ],
  groups: [
    { id: 'A', name: 'Code', tickets: ['a1'] },
    { id: 'E', name: 'Icône', tickets: ['e1'] },
  ],
}

/**
 * Le chemin que le mod pose pour son script : la copie du plugin qui tourne est celle de ce fichier de test (sous
 * Windows, sans la barre qui précède la lettre de lecteur dans une URL). `IS_POSED` : ce chemin passe sa garde ; un
 * dépôt cloné sous un dossier à espace ou à accent n'a pas de chemin posé en forme, et rien n'y est alors reconnu.
 */
const POSED = `${decodeURIComponent(new URL('..', (import.meta as unknown as { url: string }).url).pathname).replace(/\/$/, '').replace(/^\/([A-Za-z]:\/)/, '$1')}/scripts/lancer-worker.mjs`
const IS_POSED = isLaunchScriptPath(POSED)

/** Le monde : un groupe E envoyé qui attend sa session ; le shell répond par `out(command)`. */
const world = async ($: any, on: any, out: (command: string) => string) => {
  const clock = mock.clock(on, { now: 74_000_000 })
  memoryDisk(on)
  const mem: Record<string, unknown> = {}
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: 'session-A' }))
  on('session.repo', () => ({ value: { root: '/proj', remote: null, internal: false, name: null } }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('tool.call', { tool: 'Bash' }, (_$: unknown, e: { command: string }) => ({ result: { stdout: out(e.command) } }))
  const filled: string[] = []
  on('prompt.fill', (_$: unknown, e: { text: string }) => {
    filled.push(e.text)
    return { isFilled: true }
  })
  await $.session.start({ cwd: '', surface: null, isInteractive: true })
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Boutique', ...LOT } as any)
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await ui.press({ key: 'launch-linked-E' })
  await ui.unmount()
  const group = async (id: string) => {
    for (let i = 0; i < 6; i++) await clock.advance(1000)
    return (mem[KEY] as Board).runs.find(r => r.title === 'Boutique')?.groups?.find(g => g.id === id)
  }
  const cancelShown = async (id: string): Promise<boolean> => {
    const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
    const found = (await pane.find({ key: `group-linked-cancel-${id}` })) !== undefined
    await pane.unmount()
    return found
  }
  return { group, cancelShown }
}

const LINE = 'backgrounded · 9f3e21aa · Boutique · Groupe E · Icône\n  claude attach 9f3e21aa    open in this terminal\n'

test('de bout en bout : la commande du script lancée par l’outil Bash, une sortie « backgrounded » au titre du groupe : la session est notée sur ce groupe, comme après un claude --bg', async ($, on) => {
  const w = await world($, on, () => LINE)
  expect((await w.group('E'))?.linked?.session).toBeUndefined()
  expect(await w.cancelShown('E')).toBe(true)
  // Un autre chemin qui finit par lancer-worker.mjs, avec la même sortie : rien n'est noté.
  await $.tool.call({ tool: 'Bash', command: `node /tmp/lancer-worker.mjs /private/var/tmp/flow-board-brief-m1-E-74000000.md` } as any)
  expect((await w.group('E'))?.linked?.session).toBeUndefined()
  // La commande du script au chemin posé : la session est notée, « Annuler » disparaît.
  await $.tool.call({ tool: 'Bash', command: `node ${POSED} /private/var/tmp/flow-board-brief-m1-E-74000000.md` } as any)
  expect((await w.group('E'))?.linked?.session).toBe(IS_POSED ? '9f3e21aa' : undefined)
  expect(await w.cancelShown('E')).toBe(!IS_POSED)
})

test('une sortie sans ligne « backgrounded » : aucune session notée, et l’avis « moins de sessions notées que de lancements »', async ($, on) => {
  const w = await world($, on, () => 'REFUS : le brief est absent ; rien n’est lancé\n')
  const ran = await $.tool.call({ tool: 'Bash', command: `node ${POSED} /private/var/tmp/flow-board-brief-m1-E-74000000.md` } as any)
  expect((await w.group('E'))?.linked?.session).toBeUndefined()
  expect(await w.cancelShown('E')).toBe(true)
  // L'avis du mod, joint au résultat de l'outil : le même que pour un claude --bg dont la sortie a perdu sa ligne.
  expect(JSON.stringify(ran).includes('backgrounded')).toBe(IS_POSED)
  // Une commande qui n'est pas un lancement ne reçoit pas cet avis.
  const other = await $.tool.call({ tool: 'Bash', command: `node /tmp/lancer-worker.mjs x` } as any)
  expect(JSON.stringify(other)).not.toContain('backgrounded')
})

test('une sortie « backgrounded » d’un groupe qui n’attend pas de session : pas de rattachement, comme aujourd’hui', async ($, on) => {
  // Le groupe A n'a jamais été envoyé : son titre dans la sortie ne lui rattache rien ; E, qui attend, n'est pas nommé.
  const w = await world($, on, () => 'backgrounded · 7a7a7a7a · Boutique · Groupe A · Code\n')
  await $.tool.call({ tool: 'Bash', command: `node ${POSED} /private/var/tmp/flow-board-brief-m1-A-74000000.md` } as any)
  expect((await w.group('A'))?.linked).toBeUndefined()
  expect((await w.group('E'))?.linked?.session).toBeUndefined()
})
