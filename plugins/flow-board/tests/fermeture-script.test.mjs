// Le script de vérification d'une fermeture (scripts/fermeture.mjs) : la réponse de l'outil flow le cite
// au lieu de recopier la procédure entière. Ces tests le lancent pour de vrai, dans un dépôt git
// temporaire avec un worktree de worker, et un faux `claude agents --json` (FLOW_BOARD_CLAUDE).
// Invariant : une fermeture ne fait jamais perdre un commit, un fichier modifié ou non suivi, ni la
// conversation d'un worker ; le script ne rend « SÛR » que si tout tient, et n'arrête ni ne retire rien.

import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { branchesNextStep, exitCode, isDisposable, isQuotableDir, isRefLookalike, isSafeAccepted, isSafeBranch, isShortId, nextStep, parseArgs, parseBranchArgs, parsePorcelain, removalChain, restWaitMs, staleSessionLock, stopWaitMs } from '../scripts/fermeture.mjs'
import { ch, CORPUS, LINE_BREAKERS, NON_TEXT } from './corpus.mjs'

const SCRIPT = fileURLToPath(new URL('../scripts/fermeture.mjs', import.meta.url))
const CLOSING = readFileSync(new URL('../hooks/closing.ts', import.meta.url), 'utf8')

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const NAME = 'groupe-essai-a'

/**
 * Un dépôt (branche de travail `main`) avec un worktree de worker sous .claude/worktrees/<NAME>, sur la
 * branche `worktree-<NAME>`, un commit à lui ; `isMerged` : ce commit fusionné dans `main`. Rend les
 * chemins et un faux `claude` dont la sortie se règle par `agents(…)`.
 */
const setup = ({ isMerged = true } = {}) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'fermeture-')))
  const repo = join(root, 'depot')
  mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.name', 'essai')
  git(repo, 'config', 'user.email', 'essai@localhost')
  git(repo, 'config', 'commit.gpgsign', 'false')
  writeFileSync(join(repo, '.gitignore'), '.claude/\nnode_modules/\n*.pyc\nsecret.env\n')
  writeFileSync(join(repo, 'a.txt'), 'a\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'base')
  const wt = join(repo, '.claude', 'worktrees', NAME)
  git(repo, 'worktree', 'add', '-q', '-b', `worktree-${NAME}`, wt)
  writeFileSync(join(wt, 'b.txt'), 'b\n')
  git(wt, 'add', 'b.txt')
  git(wt, 'commit', '-q', '-m', 'travail du groupe')
  if (isMerged) git(repo, 'merge', '-q', '--ff-only', `worktree-${NAME}`)
  // Le faux claude : il imprime le fichier agents.json (ou agents-all.json avec --all), ou échoue s'il manque ;
  // `claude rm …` ne fait que s'écrire dans rm.log (la ligne « en une fois » lancée pour de vrai).
  const bin = join(root, 'claude')
  writeFileSync(bin, `#!/bin/sh\nif [ "$1" = rm ]; then echo "$*" >> '${root}/rm.log'; exit 0; fi\ncase "$*" in *--all*) f='${root}/agents-all.json';; *) f='${root}/agents.json';; esac\n[ -f "$f" ] || exit 7\ncat "$f"\n`)
  chmodSync(bin, 0o755)
  const agents = (running, all = running) => {
    writeFileSync(join(root, 'agents.json'), JSON.stringify(running))
    writeFileSync(join(root, 'agents-all.json'), JSON.stringify(all))
  }
  agents([])
  return { root, repo, wt, bin, agents }
}

const run = (s, ...args) => spawnSync(process.execPath, [SCRIPT, '--worktree', NAME, '--branche', `worktree-${NAME}`, '--branche', NAME, ...args], { cwd: s.repo, encoding: 'utf8', env: { ...process.env, FLOW_BOARD_CLAUDE: s.bin } })

const idle = s => ({ pid: 4242, id: 'abc12345', cwd: s.wt, sessionId: '11111111-2222-3333-4444-555555555555', name: 'M > Groupe A · x', status: 'idle', state: 'done' })

const head = out => out.stdout.split('\n')[0]

/** La dernière ligne de la sortie : le seul geste à faire sur ce verdict. */
const last = out => out.stdout.trimEnd().split('\n').at(-1)

/** Rien n'a bougé : le worktree, sa branche et son commit sont là. */
const intact = s => {
  assert.ok(existsSync(s.wt), 'le worktree est toujours là')
  assert.equal(git(s.repo, 'rev-parse', '--verify', `refs/heads/worktree-${NAME}`).length, 40)
}

const within = (fn, opts) => {
  const s = setup(opts)
  try {
    fn(s)
  } finally {
    rmSync(s.root, { recursive: true, force: true })
  }
}

test('tout tient : SÛR avant l’arrêt, avec la commande d’arrêt ; puis, la session arrêtée, SÛR avec la commande de retrait', () =>
  within(s => {
    s.agents([idle(s)])
    const before = run(s, '--session', 'abc12345')
    assert.equal(before.status, 0, before.stdout + before.stderr)
    assert.equal(head(before), 'SÛR')
    assert.match(before.stdout, new RegExp(`worktree : ${s.wt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
    assert.match(before.stdout, /branche de travail : main/)
    assert.match(before.stdout, /fusion : worktree-groupe-essai-a est entièrement dans main \(vérifié\) ; 2 de ses commits ne sont sur aucun dépôt distant/)
    assert.match(before.stdout, /session : abc12345, au repos .* arrêt : claude stop 'abc12345'/)
    assert.doesNotMatch(before.stdout, /git worktree remove/)
    assert.equal(last(before), nextStep('SÛR', false, 'idle'))
    intact(s)
    // La session arrêtée : absente de --json, montrée sans pid par --all.
    s.agents([], [{ ...idle(s), pid: undefined, state: 'stopped' }])
    const after = run(s, '--session', 'abc12345', '--apres-arret')
    assert.equal(after.status, 0, after.stdout)
    assert.equal(head(after), 'SÛR')
    assert.match(after.stdout, /session : arrêtée \(sessionId 11111111-2222-3333-4444-555555555555\)/)
    assert.ok(after.stdout.includes(`commande : git worktree remove '${s.wt}' (sans option ; la branche worktree-groupe-essai-a reste)`))
    assert.equal(last(after), nextStep('SÛR', true, 'stopped', { chain: 'plain' }))
    intact(s)
  }))

test('la dernière ligne dit le seul geste du verdict : arrêter puis revérifier, retirer, attendre, ou ne rien fermer', () => {
  assert.equal(nextStep('SÛR', false, 'idle'), 'suite : arrête la session (la commande claude stop ci-dessus), puis relance cette commande avec --apres-arret')
  assert.equal(nextStep('SÛR', true, 'stopped'), 'suite : lance la commande de retrait ci-dessus, sans option ; la branche reste : ne la supprime pas')
  // Une session de l'app, ou absente de claude agents : le contrôle ListAgents passe avant tout geste, jamais un arrêt direct.
  assert.match(nextStep('SÛR', false, 'app'), /^suite : vérifie d’abord par ListAgents que la session de l’app y est au repos \(busy : n’arrête rien, remets la fermeture à plus tard ; absente : déjà archivée, rien à arrêter\) ; seulement alors, archive-la/)
  assert.match(nextStep('SÛR', true, 'app'), /^suite : vérifie d’abord par ListAgents que la session de l’app n’y est plus \(archivée\) ; puis lance la commande de retrait/)
  for (const after of [false, true]) assert.match(nextStep('SÛR', after, 'absent'), /^suite : vérifie d’abord par ListAgents qu’aucune session de ce worker n’est encore là \(une ligne busy ou idle : n’arrête rien et demande à la personne\)/)
  assert.equal(nextStep('SÛR', false, 'stopped'), 'suite : la session est déjà arrêtée : relance cette commande avec --apres-arret')
  for (const session of ['app', 'absent', 'stopped']) assert.doesNotMatch(nextStep('SÛR', false, session), /claude stop/)
  assert.match(nextStep('ATTENDRE', false), /^suite : n’arrête rien, ne retire rien ; remets la fermeture à plus tard/)
  assert.match(nextStep('DÉJÀ RETIRÉ', true, 'stopped'), /^suite : rien à arrêter ; rien à retirer/)
  for (const verdict of ['ARRÊT', 'ÉCHEC', 'inconnu']) assert.match(nextStep(verdict, true), /^suite : ne ferme rien \(n’arrête aucune session, ne retire aucun worktree\).*"state": "stopped"/)
})

test('un commit pas fusionné : ARRÊT, sans rien arrêter ni retirer', () =>
  within(
    s => {
      s.agents([idle(s)])
      const out = run(s, '--session', 'abc12345')
      assert.equal(out.status, 2)
      assert.match(head(out), /^ARRÊT : 1 commit\(s\) de worktree-groupe-essai-a ne sont pas dans main/)
      intact(s)
    },
    { isMerged: false },
  ))

test('un fichier inconnu (modifié, non suivi, ou ignoré hors de la liste jetable) : ARRÊT', () =>
  within(s => {
    s.agents([idle(s)])
    writeFileSync(join(s.wt, 'brouillon.txt'), 'pas commité\n')
    let out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 2)
    assert.match(head(out), /^ARRÊT : l'arbre du worktree porte des fichiers modifiés ou non suivis : brouillon\.txt/)
    rmSync(join(s.wt, 'brouillon.txt'))
    writeFileSync(join(s.wt, 'a.txt'), 'modifié\n')
    out = run(s, '--session', 'abc12345')
    assert.match(head(out), /^ARRÊT : l'arbre du worktree porte des fichiers modifiés ou non suivis : a\.txt/)
    git(s.wt, 'checkout', '--', 'a.txt')
    // Un fichier ignoré qui n'est pas de la liste jetable (un secret) arrête aussi.
    writeFileSync(join(s.wt, 'secret.env'), 'X=1\n')
    out = run(s, '--session', 'abc12345')
    assert.match(head(out), /^ARRÊT : des fichiers ignorés hors de la liste jetable : secret\.env/)
    rmSync(join(s.wt, 'secret.env'))
    // La liste jetable : node_modules, .pyc, lien symbolique ignorés passent.
    mkdirSync(join(s.wt, 'node_modules', 'x'), { recursive: true })
    writeFileSync(join(s.wt, 'node_modules', 'x', 'i.js'), '1\n')
    writeFileSync(join(s.wt, 'm.pyc'), '\n')
    out = run(s, '--session', 'abc12345')
    assert.equal(head(out), 'SÛR', out.stdout)
    assert.match(out.stdout, /arbre : propre \(2 fichier\(s\) ignoré\(s\), tous de la liste jetable\)/)
    intact(s)
  }))

/** Le .gitignore du dépôt ignore aussi `.venv/` : commité sur la branche du worker, puis fusionné dans `main`. */
const ignoreVenv = s => {
  writeFileSync(join(s.wt, '.gitignore'), '.claude/\nnode_modules/\n*.pyc\nsecret.env\n.venv/\n')
  git(s.wt, 'commit', '-q', '-am', 'ignorer .venv')
  git(s.repo, 'merge', '-q', '--ff-only', `worktree-${NAME}`)
}

test('un .venv ignoré par git, à la racine ou dans un sous-dossier, est de la liste jetable : SÛR', () =>
  within(s => {
    s.agents([idle(s)])
    ignoreVenv(s)
    mkdirSync(join(s.wt, '.venv', 'lib'), { recursive: true })
    writeFileSync(join(s.wt, '.venv', 'lib', 'site.py'), '1\n')
    writeFileSync(join(s.wt, '.venv', 'pyvenv.cfg'), 'home = x\n')
    mkdirSync(join(s.wt, 'outil', '.venv', 'bin'), { recursive: true })
    writeFileSync(join(s.wt, 'outil', '.venv', 'bin', 'python'), '#\n')
    const out = run(s, '--session', 'abc12345')
    assert.equal(head(out), 'SÛR', out.stdout)
    assert.match(out.stdout, /arbre : propre \(3 fichier\(s\) ignoré\(s\), tous de la liste jetable\)/)
    // Un fichier ignoré hors liste à côté arrête toujours.
    writeFileSync(join(s.wt, 'secret.env'), 'X=1\n')
    const env = run(s, '--session', 'abc12345')
    assert.equal(env.status, 2)
    assert.match(head(env), /^ARRÊT : des fichiers ignorés hors de la liste jetable : secret\.env$/)
    intact(s)
  }))

test('un dépôt git imbriqué sous un dossier jetable (.venv, node_modules) n’est jamais jetable : ARRÊT, son commit gardé', () =>
  within(s => {
    s.agents([idle(s)])
    ignoreVenv(s)
    for (const dir of [join('.venv', 'src', 'lib'), join('node_modules', 'paquet')]) {
      const nested = join(s.wt, dir)
      mkdirSync(nested, { recursive: true })
      git(nested, 'init', '-q', '-b', 'main')
      git(nested, 'config', 'user.name', 'essai')
      git(nested, 'config', 'user.email', 'essai@localhost')
      git(nested, 'config', 'commit.gpgsign', 'false')
      writeFileSync(join(nested, 'mod.py'), '1\n')
      git(nested, 'add', 'mod.py')
      git(nested, 'commit', '-q', '-m', 'jamais poussé')
      const out = run(s, '--session', 'abc12345')
      assert.equal(out.status, 2, out.stdout)
      assert.equal(head(out), `ARRÊT : des fichiers ignorés hors de la liste jetable : ${dir}/`)
      rmSync(nested, { recursive: true, force: true })
    }
    assert.equal(isDisposable('.venv/src/lib/'), false)
    assert.equal(isDisposable('node_modules/paquet/', true), false)
    intact(s)
  }))

test('un .venv que git n’ignore pas arrête toujours : ses fichiers sont non suivis', () =>
  within(s => {
    s.agents([idle(s)])
    mkdirSync(join(s.wt, '.venv'), { recursive: true })
    writeFileSync(join(s.wt, '.venv', 'pyvenv.cfg'), 'home = x\n')
    const out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 2)
    assert.match(head(out), /^ARRÊT : l'arbre du worktree porte des fichiers modifiés ou non suivis : \.venv\/pyvenv\.cfg/)
    intact(s)
  }))

test('la liste jetable du script est celle du mod et du README : une recopie oubliée échoue', async () => {
  const { DISPOSABLE_DIRS } = await import('../scripts/fermeture.mjs')
  const mod = /const DISPOSABLE_DIRS = \[([^\]]*)\]/.exec(CLOSING)
  assert.ok(mod, 'DISPOSABLE_DIRS du mod')
  const modDirs = [...mod[1].matchAll(/'([^']+)'/g)].map(m => m[1]).filter(d => d !== '.claude-plugin/types')
  assert.deepEqual(modDirs, DISPOSABLE_DIRS)
  const text = /const DISPOSABLE =\s*'([^']*)'/.exec(CLOSING)
  assert.ok(text, 'DISPOSABLE du mod')
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  const header = readFileSync(new URL('../scripts/fermeture.mjs', import.meta.url), 'utf8').split('\nimport ')[0]
  for (const dir of DISPOSABLE_DIRS) {
    assert.ok(text[1].includes(`${dir}/`), `DISPOSABLE nomme ${dir}/`)
    assert.ok(readme.includes(`\`${dir}/\``), `le README nomme \`${dir}/\``)
    assert.ok(header.includes(`${dir}/`), `l'en-tête du script nomme ${dir}/`)
  }
  assert.ok(DISPOSABLE_DIRS.includes('.venv'), '.venv est de la liste')
})

test('un instantané de revue dont l’arbre n’est dans aucun commit de la branche de travail : ARRÊT', () =>
  within(s => {
    s.agents([idle(s)])
    writeFileSync(join(s.wt, 'c.txt'), 'version figée\n')
    git(s.wt, 'add', 'c.txt')
    const tree = git(s.wt, 'write-tree')
    const snap = git(s.wt, 'commit-tree', tree, '-p', 'HEAD', '-m', 'flow-board snapshot 30')
    git(s.wt, 'update-ref', 'refs/worktree/flow-board/30', snap)
    git(s.wt, 'reset', '-q')
    rmSync(join(s.wt, 'c.txt'))
    const out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 2)
    assert.match(head(out), /^ARRÊT : instantané\(s\) de revue dont l'arbre n'est dans aucun commit de main : refs\/worktree\/flow-board\/30/)
    intact(s)
  }))

test('une session au travail fait attendre ; une autre session dans le worktree arrête ; après l’arrêt, une session qui tourne encore arrête', () =>
  within(s => {
    s.agents([{ ...idle(s), status: 'busy', state: 'working' }])
    let out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 3)
    assert.match(head(out), /^ATTENDRE : la session "abc12345" n'est pas montrée au repos/)
    // "state": "working" seul suffit ; un status absent ou inconnu aussi : seul "idle" vaut « au repos ».
    for (const odd of [{ status: 'idle', state: 'working' }, { status: undefined, state: 'blocked' }, { status: 'waiting', state: 'done' }]) {
      s.agents([{ ...idle(s), ...odd }])
      assert.equal(run(s, '--session', 'abc12345').status, 3, JSON.stringify(odd))
    }
    s.agents([idle(s), { ...idle(s), id: 'zzz99999', sessionId: 'x', name: 'autre' }])
    out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 2)
    assert.match(head(out), /^ARRÊT : une autre session tourne dans le worktree : "autre"/)
    // --apres-arret alors que la session tourne encore.
    s.agents([idle(s)])
    out = run(s, '--session', 'abc12345', '--apres-arret')
    assert.equal(out.status, 2)
    assert.match(head(out), /^ARRÊT : la session "abc12345" tourne encore/)
    assert.doesNotMatch(out.stdout, /git worktree remove/)
    // Montrée par --all, mais pas arrêtée.
    s.agents([], [{ ...idle(s), pid: undefined, state: 'working' }])
    out = run(s, '--session', 'abc12345', '--apres-arret')
    assert.equal(out.status, 2)
    assert.match(head(out), /n'est pas montrée arrêtée/)
    intact(s)
  }))

test('claude introuvable, ou une sortie illisible : ÉCHEC, jamais SÛR', () =>
  within(s => {
    rmSync(join(s.root, 'agents.json'))
    let out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 1)
    assert.match(head(out), /^ÉCHEC : claude agents --json a échoué/)
    writeFileSync(join(s.root, 'agents.json'), '{pas du json')
    out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 1)
    assert.match(head(out), /^ÉCHEC : claude agents --json : sortie illisible/)
    intact(s)
  }))

test('une valeur hors forme : ÉCHEC avant toute commande', () =>
  within(s => {
    for (const bad of [['--worktree', "x'; rm -rf ~"], ['--worktree', '../x'], ['--branche', '-x'], ['--branche', 'refs/heads/x'], ['--session', 'a b'], ['--session', '$(id)'], ['--inconnu']]) {
      const out = spawnSync(process.execPath, [SCRIPT, '--worktree', NAME, ...bad], { cwd: s.repo, encoding: 'utf8', env: { ...process.env, FLOW_BOARD_CLAUDE: s.bin } })
      assert.equal(out.status, 1, `${bad.join(' ')} : ${out.stdout}`)
      assert.match(head(out), /^ÉCHEC : /)
    }
    intact(s)
  }))

test('core.fsmonitor qui vaut une commande, dans ce dossier ou sur le worktree : ARRÊT, sans la lancer', () =>
  within(s => {
    s.agents([idle(s)])
    const mark = join(s.root, 'lance')
    git(s.repo, 'config', 'extensions.worktreeConfig', 'true')
    git(s.wt, 'config', '--worktree', 'core.fsmonitor', `touch ${mark}`)
    const out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 2)
    assert.match(head(out), /^ARRÊT : core\.fsmonitor sur le worktree vaut une commande/)
    assert.equal(existsSync(mark), false, 'la commande n’a pas été lancée')
    intact(s)
  }))

test('le worktree déjà retiré, sa branche fusionnée : DÉJÀ RETIRÉ ; un dossier encore là sans bloc : ARRÊT', () =>
  within(s => {
    git(s.repo, 'worktree', 'remove', s.wt)
    let out = run(s)
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'DÉJÀ RETIRÉ')
    assert.match(out.stdout, /fusion : worktree-groupe-essai-a est entièrement dans main \(vérifié\)/)
    assert.equal(last(out), nextStep('DÉJÀ RETIRÉ', false, 'absent'))
    // Sa session encore lancée dans le dossier disparu : déjà retiré, et la session à arrêter d'abord.
    s.agents([idle(s)])
    out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'DÉJÀ RETIRÉ')
    assert.match(out.stdout, /arrêt : claude stop 'abc12345'/)
    assert.equal(last(out), nextStep('DÉJÀ RETIRÉ', false, 'idle'))
    assert.match(last(out), /^suite : arrête la session/)
    s.agents([])
    mkdirSync(s.wt, { recursive: true })
    out = run(s)
    assert.equal(out.status, 2)
    assert.match(head(out), /existe encore sans bloc/)
  }))

test('un verrou d’une autre origine arrête le retrait ; le verrou de la session disparue se lève', () =>
  within(s => {
    s.agents([], [])
    git(s.repo, 'worktree', 'lock', '--reason', 'posé à la main', s.wt)
    let out = run(s, '--apres-arret')
    assert.equal(out.status, 2)
    assert.match(head(out), /^ARRÊT : le worktree est verrouillé par autre chose/)
    git(s.repo, 'worktree', 'unlock', s.wt)
    git(s.repo, 'worktree', 'lock', '--reason', 'claude session M > Groupe A (pid 999999999 started)', s.wt)
    out = run(s, '--apres-arret')
    assert.equal(out.status, 0, out.stdout)
    assert.ok(out.stdout.includes(`commande : git worktree unlock '${s.wt}', puis git worktree remove '${s.wt}'`))
    assert.ok(chainOf(out).startsWith(`git worktree unlock '${s.wt}' && git worktree remove '${s.wt}' && node `), chainOf(out))
    intact(s)
  }))

// ─── La ligne « en une fois » : le retrait, son constat, et claude rm seulement sous --avec-rm ───

/** La ligne « en une fois » imprimée (sans son libellé), ou undefined. */
const chainOf = out => out.stdout.split('\n').find(l => l.startsWith('en une fois : '))?.slice('en une fois : '.length)

/** La ligne lancée pour de vrai par un shell, dans le dossier de la mission, le faux claude et node dans le PATH. */
const runChain = (s, line) =>
  spawnSync('sh', ['-c', line], { cwd: s.repo, encoding: 'utf8', env: { ...process.env, FLOW_BOARD_CLAUDE: s.bin, PATH: `${s.root}:${dirname(process.execPath)}:${process.env.PATH}` } })

/** Les appels de `claude rm` journalisés par le faux claude. */
const rmCalls = s => (existsSync(join(s.root, 'rm.log')) ? readFileSync(join(s.root, 'rm.log'), 'utf8').trim().split('\n') : [])

const stopped = s => ({ ...idle(s), pid: undefined, state: 'stopped' })

test('le constat du retrait (--constat-retrait) : 0 sur DÉJÀ RETIRÉ seulement, un code non nul sur tout autre verdict ; sans lui, les codes d’aujourd’hui', () =>
  within(s => {
    // SÛR (le worktree encore là) : 64 avec le constat, 0 sans.
    s.agents([], [stopped(s)])
    assert.equal(run(s, '--session', 'abc12345', '--apres-arret').status, 0)
    let out = run(s, '--session', 'abc12345', '--constat-retrait')
    assert.equal(out.status, 64, out.stdout)
    assert.equal(head(out), 'SÛR')
    assert.equal(last(out), nextStep('SÛR', false, 'stopped', { isRemovalCheck: true }))
    assert.match(last(out), /retrait non constaté.*ne lance pas claude rm/)
    // ATTENDRE : 3, comme sans ; ÉCHEC : 1, avec la fin du constat.
    s.agents([{ ...idle(s), status: 'busy', state: 'working' }])
    assert.equal(run(s, '--session', 'abc12345', '--constat-retrait').status, 3)
    rmSync(join(s.root, 'agents.json'))
    out = run(s, '--session', 'abc12345', '--constat-retrait')
    assert.equal(out.status, 1)
    assert.match(last(out), /^suite : retrait non constaté/)
    // DÉJÀ RETIRÉ, la session arrêtée ou absente : 0.
    git(s.repo, 'worktree', 'remove', s.wt)
    s.agents([], [stopped(s)])
    out = run(s, '--session', 'abc12345', '--constat-retrait')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'DÉJÀ RETIRÉ')
    assert.equal(last(out), nextStep('DÉJÀ RETIRÉ', false, 'stopped', { isRemovalCheck: true }))
    s.agents([], [])
    assert.equal(run(s, '--constat-retrait').status, 0)
    // DÉJÀ RETIRÉ, mais sa session de nouveau en marche : ARRÊT (code 2), la chaîne s'arrête avant claude rm ; sans le
    // constat ni --apres-arret, le cas d'avant (DÉJÀ RETIRÉ, la session à arrêter), code 0.
    s.agents([idle(s)])
    out = run(s, '--session', 'abc12345', '--constat-retrait')
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), /^ARRÊT : la session "abc12345" tourne de nouveau après le retrait : n’arrête rien, ne lance pas claude rm$/)
    assert.match(last(out), /^suite : retrait non constaté/)
    assert.equal(run(s, '--session', 'abc12345').status, 0)
    // Avec --apres-arret seul (sans le constat), le cas d'avant : DÉJÀ RETIRÉ, la session à arrêter, code 0.
    out = run(s, '--session', 'abc12345', '--apres-arret')
    assert.equal(out.status, 0, out.stdout)
    assert.match(out.stdout, /arrêt : claude stop 'abc12345'/)
    // Sans le constat, une session absente de la liste en marche mais montrée par --all sans être arrêtée n'est jamais
    // dite « déjà arrêtée » (le point 3 de la procédure le lit avant claude rm) : ATTENDRE.
    s.agents([], [{ ...idle(s), state: 'working' }])
    for (const extra of [[], ['--apres-arret']]) {
      out = run(s, '--session', 'abc12345', ...extra)
      assert.equal(out.status, 3, `${extra.join(' ')} : ${out.stdout}`)
      assert.doesNotMatch(out.stdout, /déjà arrêtée/)
    }
    // Absente de la liste des sessions en marche, mais montrée par --all avec un pid ou un état qui n'est pas arrêté :
    // ARRÊT, jamais 0 (la seule garde avant claude rm).
    for (const live of [{ ...idle(s), state: 'working' }, { ...idle(s), state: 'stopped' }, { ...idle(s), pid: undefined, state: 'working' }]) {
      s.agents([], [live])
      out = run(s, '--session', 'abc12345', '--constat-retrait')
      assert.equal(out.status, 2, `${JSON.stringify(live)} : ${out.stdout}`)
    }
  }))

test('le constat sur un commit pas fusionné : ARRÊT, code 2, comme sans', () =>
  within(
    s => {
      const out = run(s, '--constat-retrait')
      assert.equal(out.status, 2, out.stdout)
      assert.match(head(out), /^ARRÊT : /)
      intact(s)
    },
    { isMerged: false },
  ))

test('les codes et la dernière ligne, verdict par verdict', () => {
  for (const [verdict, plain, check] of [['SÛR', 0, 64], ['DÉJÀ RETIRÉ', 0, 0], ['ATTENDRE', 3, 3], ['ARRÊT', 2, 2], ['ÉCHEC', 1, 1], ['inconnu', 0, 64]]) {
    assert.equal(exitCode(verdict), plain, verdict)
    assert.equal(exitCode(verdict, true), check, `${verdict} --constat-retrait`)
  }
  // Le constat qui ne rend pas 0 : une seule fin, qui ne lance pas claude rm et fait relancer la vérification sans lui.
  for (const verdict of ['SÛR', 'ATTENDRE', 'ARRÊT', 'ÉCHEC']) assert.match(nextStep(verdict, false, 'stopped', { isRemovalCheck: true }), /^suite : retrait non constaté .*ne lance pas claude rm ; relance la vérification avec --apres-arret, sans --constat-retrait.*"state": "stopped" avec elle, sans "worktree" \(la session est gardée\)$/)
  // La ligne « en une fois » : la dernière ligne y renvoie, avec claude rm seulement quand elle le porte, et son repli
  // commande par commande quand le garde-fou la refuse.
  assert.match(nextStep('SÛR', true, 'stopped', { chain: 'plain' }), /^suite : lance la ligne « en une fois » ci-dessus telle quelle/)
  assert.doesNotMatch(nextStep('SÛR', true, 'stopped', { chain: 'plain' }), /claude rm/)
  assert.match(nextStep('SÛR', true, 'stopped', { chain: 'rm' }), /puis lance claude rm/)
  assert.match(nextStep('SÛR', true, 'stopped', { chain: 'rm' }), /si ton garde-fou la refuse .*lance ses commandes une à une, dans l’ordre, chacune seulement si la précédente a rendu 0/)
  // Le contrôle ListAgents d'une session de l'app ou absente passe toujours devant la ligne.
  assert.match(nextStep('SÛR', true, 'app', { chain: 'plain' }), /^suite : vérifie d’abord par ListAgents que la session de l’app n’y est plus \(archivée\) ; puis lance la ligne « en une fois »/)
  assert.match(nextStep('SÛR', true, 'absent', { chain: 'plain' }), /^suite : vérifie d’abord par ListAgents qu’aucune session de ce worker n’est encore là.* ; puis lance la ligne « en une fois »/)
  assert.equal(isShortId('abc12345'), true)
  for (const bad of ['ABC12345', 'abc1234', 'abc123456', '11111111-2222-3333-4444-555555555555', 'local_abc', undefined]) assert.equal(isShortId(bad), false, String(bad))
  // L'id court du script est celui que le mod note (RELAY_SESSION_FORM de link.ts : ses 8 premiers signes hexadécimaux).
  assert.match(readFileSync(new URL('../hooks/link.ts', import.meta.url), 'utf8'), /const RELAY_SESSION_FORM = \/\^\(\[0-9a-f\]\{8\}\)-/)
})

test('sur SÛR après l’arrêt : les deux lignes ; la ligne « en une fois » lancée retire le worktree, constate le retrait, et sans --avec-rm ne lance jamais claude rm', () =>
  within(s => {
    s.agents([], [stopped(s)])
    const out = run(s, '--session', 'abc12345', '--apres-arret')
    assert.equal(out.status, 0, out.stdout)
    assert.ok(out.stdout.includes(`commande : git worktree remove '${s.wt}' (sans option ; la branche worktree-groupe-essai-a reste)`))
    assert.equal(chainOf(out), `git worktree remove '${s.wt}' && node '${SCRIPT}' --worktree '${NAME}' --branche 'worktree-${NAME}' --branche '${NAME}' --session 'abc12345' --constat-retrait`)
    intact(s)
    const done = runChain(s, chainOf(out))
    assert.equal(done.status, 0, done.stdout + done.stderr)
    assert.equal(existsSync(s.wt), false, 'le worktree est retiré')
    assert.equal(git(s.repo, 'rev-parse', '--verify', `refs/heads/worktree-${NAME}`).length, 40, 'la branche reste')
    assert.match(done.stdout, /^DÉJÀ RETIRÉ$/m)
    assert.deepEqual(rmCalls(s), [])
  }))

test('--avec-rm : la même chaîne finit par claude rm <id court> ; lancée, claude rm part une fois, après le retrait constaté', () =>
  within(s => {
    s.agents([], [stopped(s)])
    const out = run(s, '--session', 'abc12345', '--apres-arret', '--avec-rm')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(chainOf(out), `git worktree remove '${s.wt}' && node '${SCRIPT}' --worktree '${NAME}' --branche 'worktree-${NAME}' --branche '${NAME}' --session 'abc12345' --constat-retrait --avec-rm && claude rm 'abc12345'`)
    assert.equal(out.stdout.split('\n').filter(l => l.startsWith('en une fois : ')).length, 1, 'une seule ligne « en une fois »')
    assert.equal(last(out), nextStep('SÛR', true, 'stopped', { chain: 'rm' }))
    const done = runChain(s, chainOf(out))
    assert.equal(done.status, 0, done.stdout + done.stderr)
    assert.equal(existsSync(s.wt), false)
    assert.deepEqual(rmCalls(s), ['rm abc12345'])
  }))

for (const [what, later] of [['retirée entre-temps', () => []], ['montrée sous un autre id', s => [{ ...stopped(s), id: 'abc12345-autre' }]]])
  test(`--avec-rm : une session qui n’est plus montrée arrêtée sous l’id court exact au constat (${what}) arrête la chaîne avant claude rm`, () =>
    within(s => {
      s.agents([], [stopped(s)])
      const out = run(s, '--session', 'abc12345', '--apres-arret', '--avec-rm')
      assert.equal(out.status, 0, out.stdout)
      // Entre le tirage de la ligne et son lancement, la session change dans claude agents --all : claude rm, qui
      // accepte une partie d'un nom, viserait peut-être une autre session.
      s.agents([], later(s))
      const done = runChain(s, chainOf(out))
      assert.equal(done.status, 2, done.stdout + done.stderr)
      assert.match(done.stdout, /^ARRÊT : la session n’est plus montrée arrêtée par claude agents --all sous l’id court exact reçu par --session : ne lance pas claude rm$/m)
      assert.deepEqual(rmCalls(s), [], 'aucun claude rm')
      // Sans claude rm au bout (un constat sans --avec-rm), une session absente garde le DÉJÀ RETIRÉ d'avant, code 0.
      if (what === 'retirée entre-temps') assert.equal(run(s, '--session', 'abc12345', '--constat-retrait').status, 0)
    }))

test('--avec-rm : un retrait raté (un fichier non suivi posé entre-temps) arrête la chaîne avant claude rm ; rien n’est perdu', () =>
  within(s => {
    s.agents([], [stopped(s)])
    const out = run(s, '--session', 'abc12345', '--apres-arret', '--avec-rm')
    writeFileSync(join(s.wt, 'tardif.txt'), 'x\n')
    const done = runChain(s, chainOf(out))
    assert.notEqual(done.status, 0)
    assert.equal(readFileSync(join(s.wt, 'tardif.txt'), 'utf8'), 'x\n', 'le fichier reste')
    intact(s)
    assert.deepEqual(rmCalls(s), [])
  }))

test('--avec-rm : un retrait non constaté (la session relancée dans le dossier retiré) arrête la chaîne avant claude rm', () =>
  within(s => {
    s.agents([], [stopped(s)])
    const out = run(s, '--session', 'abc12345', '--apres-arret', '--avec-rm')
    // La session relancée entre la vérification et la ligne : le constat la voit en marche, ARRÊT (code 2).
    s.agents([idle(s)])
    const done = runChain(s, chainOf(out))
    assert.equal(done.status, 2, done.stdout + done.stderr)
    assert.equal(existsSync(s.wt), false, 'le worktree est retiré, mais claude rm ne part pas')
    assert.deepEqual(rmCalls(s), [])
  }))

test('--avec-rm : jamais de claude rm pour une session de l’app, sans session connue, absente de claude agents, sous un id qui n’est pas l’id court exact, ni sur un autre verdict', () =>
  within(s => {
    // Aucune commande claude rm imprimée (la dernière ligne d'un DÉJÀ RETIRÉ nomme claude rm sans le faire lancer).
    const noRm = (out, why) => {
      assert.doesNotMatch(out.stdout, /claude rm '/, why)
      assert.doesNotMatch(chainOf(out) ?? '', /claude rm/, why)
      assert.doesNotMatch(last(out), /puis lance claude rm/, why)
    }
    // Sans session connue : la ligne « en une fois » sans claude rm.
    s.agents([], [])
    let out = run(s, '--apres-arret', '--avec-rm')
    assert.equal(out.status, 0, out.stdout)
    assert.ok(chainOf(out)?.endsWith('--constat-retrait'), out.stdout)
    noRm(out, 'sans --session')
    assert.match(out.stdout, /^claude rm : pas dans la ligne \(aucune session connue\)$/m)
    // Une session connue mais absente de claude agents --all.
    out = run(s, '--session', 'abc12345', '--apres-arret', '--avec-rm')
    assert.equal(out.status, 0, out.stdout)
    noRm(out, 'absente de claude agents')
    assert.match(out.stdout, /^claude rm : pas dans la ligne \(session absente de claude agents --all\)$/m)
    // L'id complet reçu par --session : la session est retrouvée par son sessionId, mais claude rm ne vise que l'id court exact.
    s.agents([], [stopped(s)])
    out = run(s, '--session', '11111111-2222-3333-4444-555555555555', '--apres-arret', '--avec-rm')
    assert.equal(out.status, 0, out.stdout)
    noRm(out, 'id complet')
    assert.match(out.stdout, /^claude rm : pas dans la ligne \(l’id reçu par --session n’est pas celui sous lequel claude agents --all la montre\)$/m)
    // Un id noté qui n'a pas la forme d'un id court (6 signes, que la ligne « backgrounded » peut donner), montré tel quel.
    s.agents([], [{ ...stopped(s), id: 'abc123' }])
    out = run(s, '--session', 'abc123', '--apres-arret', '--avec-rm')
    assert.equal(out.status, 0, out.stdout)
    noRm(out, 'id de 6 signes')
    assert.match(out.stdout, /^claude rm : pas dans la ligne \(l’id reçu par --session n’a pas la forme d’un id court \(8 signes hexadécimaux\)\)$/m)
    s.agents([], [stopped(s)])
    // Une session de l'app.
    out = run(s, '--session', 'local_abc', '--apres-arret', '--avec-rm')
    assert.equal(out.status, 0, out.stdout)
    noRm(out, 'session de l’app')
    assert.match(out.stdout, /^claude rm : pas dans la ligne \(session de l’app\)$/m)
    // SÛR avant l'arrêt : aucune ligne « en une fois ».
    s.agents([idle(s)])
    out = run(s, '--session', 'abc12345', '--avec-rm')
    assert.equal(head(out), 'SÛR')
    assert.equal(chainOf(out), undefined)
    noRm(out, 'avant l’arrêt')
    // DÉJÀ RETIRÉ : aucune ligne « en une fois ».
    git(s.repo, 'worktree', 'remove', s.wt)
    s.agents([], [stopped(s)])
    out = run(s, '--session', 'abc12345', '--apres-arret', '--avec-rm')
    assert.equal(head(out), 'DÉJÀ RETIRÉ')
    noRm(out, 'déjà retiré')
    assert.deepEqual(rmCalls(s), [])
  }))

test('la ligne « en une fois » : un chemin de script qui ne se cite pas sûrement n’en donne aucune ; les valeurs passent par la mise entre guillemets', () => {
  const args = { worktree: NAME, branches: [`worktree-${NAME}`], session: 'abc12345' }
  assert.equal(removalChain({ worktree: '/d/.claude/worktrees/x', unlock: false, args, script: "/a/b'c/fermeture.mjs" }), null)
  assert.equal(removalChain({ worktree: '/d/.claude/worktrees/x', unlock: false, args, script: `/a/b${String.fromCodePoint(0x2028)}c/fermeture.mjs` }), null)
  assert.equal(
    removalChain({ worktree: '/d/.claude/worktrees/x', unlock: true, args, rmId: 'abc12345', script: '/a/fermeture.mjs' }),
    `git worktree unlock '/d/.claude/worktrees/x' && git worktree remove '/d/.claude/worktrees/x' && node '/a/fermeture.mjs' --worktree '${NAME}' --branche 'worktree-${NAME}' --session 'abc12345' --constat-retrait --avec-rm && claude rm 'abc12345'`,
  )
})

test('--branches refuse les deux options neuves : ÉCHEC, rien de supprimable', () =>
  within(s => {
    for (const opt of ['--avec-rm', '--constat-retrait']) {
      const out = spawnSync(process.execPath, [SCRIPT, '--branches', opt, 'x'], { cwd: s.repo, encoding: 'utf8' })
      assert.equal(out.status, 1, opt)
      assert.match(head(out), /^ÉCHEC : argument inconnu en mode --branches/)
    }
  }))

/**
 * Un processus qui n'est pas un enfant de ce test (un shell le lance en arrière-plan, puis sort) : à sa fin, le
 * système le récupère, et `kill(pid, 0)` le dit disparu, sans attendre que ce test le relève. Rend son pid.
 */
const orphan = seconds => Number(execFileSync('sh', ['-c', `sleep ${seconds} >/dev/null 2>&1 & echo $!`], { encoding: 'utf8' }).trim())
const ATTENTE = ms => ({ FLOW_BOARD_ATTENTE_ARRET_MS: String(ms) })
const runEnv = (s, env, ...args) => spawnSync(process.execPath, [SCRIPT, '--worktree', NAME, '--branche', `worktree-${NAME}`, '--branche', NAME, ...args], { cwd: s.repo, encoding: 'utf8', env: { ...process.env, FLOW_BOARD_CLAUDE: s.bin, ...env } })

test('session qui finit de s’arrêter : juste après l’arrêt, le verrou de sa session au processus encore vivant fait attendre sa fin, puis tout se revérifie', () =>
  within(s => {
    s.agents([], [])
    const pid = orphan(3)
    git(s.repo, 'worktree', 'lock', '--reason', `claude session M > Groupe A (pid ${pid} started)`, s.wt)
    // Vivant au lancement du script : c'est bien l'attente qui voit sa fin, pas un verrou déjà levable.
    assert.doesNotThrow(() => process.kill(pid, 0), 'le processus vit encore au lancement')
    const started = Date.now()
    const out = runEnv(s, ATTENTE(10_000), '--apres-arret')
    // Le processus vit encore quelque 3 s après sa création : le script n'a pu rendre SÛR qu'en attendant sa fin.
    assert.ok(Date.now() - started >= 1_000, 'le script a attendu la fin du processus')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'SÛR')
    assert.ok(out.stdout.includes(`(processus ${pid} disparu : levé après l'arrêt)`))
    assert.ok(out.stdout.includes(`commande : git worktree unlock '${s.wt}', puis git worktree remove '${s.wt}'`))
    intact(s)
  }))

test('session toujours vivante après l’attente : ATTENDRE (code 3), relancer la même commande, jamais ARRÊT ; sans --apres-arret, le verrou d’une session vivante n’attend rien', () =>
  within(s => {
    s.agents([], [])
    const pid = orphan(30)
    try {
      git(s.repo, 'worktree', 'lock', '--reason', `claude session M > Groupe A (pid ${pid} started)`, s.wt)
      const started = Date.now()
      const out = runEnv(s, ATTENTE(300), '--apres-arret')
      assert.equal(out.status, 3, out.stdout)
      assert.equal(head(out), `ATTENDRE : session encore en arrêt (processus ${pid} toujours là après 300 ms) : relance cette commande`)
      assert.equal(last(out), nextStep('ATTENDRE', true))
      assert.match(last(out), /relance cette même commande/)
      assert.doesNotMatch(out.stdout, /git worktree (unlock|remove)/)
      assert.ok(Date.now() - started < 10_000, 'l’attente est bornée')
      intact(s)
      // Une session encore montrée en marche par claude agents n'a pas été arrêtée : ARRÊT tout de suite, comme avant.
      s.agents([idle(s)])
      const listed = runEnv(s, ATTENTE(10_000), '--session', 'abc12345', '--apres-arret')
      assert.equal(listed.status, 2, listed.stdout)
      assert.equal(head(listed), 'ARRÊT : la session "abc12345" tourne encore : arrête-la d\'abord (claude stop), puis relance cette vérification')
      // Avant l'arrêt, le verrou de la session vivante n'attend rien : il est attendu.
      s.agents([idle(s)])
      const before = runEnv(s, ATTENTE(10_000), '--session', 'abc12345')
      assert.equal(head(before), 'SÛR', before.stdout)
      assert.ok(before.stdout.includes(`verrou : "claude session M > Groupe A (pid ${pid} started)"`))
    } finally {
      process.kill(pid)
    }
  }))


test('après l’arrêt, une autre session en marche dans le worktree n’est jamais dite à arrêter ; une session de l’app, absente de claude agents, garde l’ARRÊT du verrou sans attente', () =>
  within(s => {
    const pid = orphan(30)
    try {
      git(s.repo, 'worktree', 'lock', '--reason', `claude session M > Groupe A (pid ${pid} started)`, s.wt)
      // Une autre session (pas l'id du worker) tourne dans le worktree : ARRÊT, sans claude stop.
      s.agents([{ ...idle(s), id: 'zzz99999', sessionId: '99999999-2222-3333-4444-555555555555' }])
      for (const args of [['--session', 'abc12345', '--apres-arret'], ['--apres-arret']]) {
        const out = runEnv(s, ATTENTE(10_000), ...args)
        assert.equal(out.status, 2, out.stdout)
        assert.equal(head(out), 'ARRÊT : une autre session tourne encore dans le worktree : n’y touche pas (ne l’arrête pas), demande à la personne')
        assert.doesNotMatch(out.stdout, /claude stop/)
      }
      // Une session de l'app (local_…) n'est jamais dans claude agents : pas d'attente, le verrou vivant arrête.
      s.agents([], [])
      const started = Date.now()
      const app = runEnv(s, ATTENTE(10_000), '--session', 'local_abc', '--apres-arret')
      assert.equal(app.status, 2, app.stdout)
      assert.match(head(app), /^ARRÊT : /)
      assert.doesNotMatch(head(app), /encore en arrêt/)
      assert.ok(Date.now() - started < 5_000, 'aucune attente pour une session de l’app')
      intact(s)
    } finally {
      process.kill(pid)
    }
  }))
test('l’attente ne fait que raccourcir : un entier de millisecondes au plus égal à la constante, toute autre valeur ignorée', () => {
  // Une valeur donnée en argument (null : aucune), jamais l'environnement du lanceur des tests.
  assert.equal(stopWaitMs(null), 5_000)
  assert.equal(stopWaitMs('300'), 300)
  assert.equal(stopWaitMs('0'), 0)
  assert.equal(stopWaitMs('99999'), 5_000)
  for (const bad of ['abc', '-5', '1.5', '', ' 300', '300ms', '１２']) assert.equal(stopWaitMs(bad), 5_000, JSON.stringify(bad))
})

/**
 * Un faux claude dont la liste des sessions en marche suit `seq` : la n-ième lecture (sans --all) imprime `seq[n - 1]`,
 * la dernière se répétant ensuite (null : la lecture échoue, code 7) ; --all imprime agents-all.json. `slow` : le
 * numéro d'une lecture qui prend une seconde ; `touch` : à la lecture `at`, écrit le fichier `file` (la session qui
 * travaille). Rend son chemin et le compte des lectures faites, lu dans calls.log.
 */
const turningBin = (s, seq, slow = 0, touch = undefined) => {
  seq.forEach((list, i) => {
    const file = join(s.root, `agents-seq-${i + 1}.json`)
    if (list === null) rmSync(file, { force: true })
    else writeFileSync(file, JSON.stringify(list))
  })
  const bin = join(s.root, 'claude-qui-finit')
  writeFileSync(bin, `#!/bin/sh\ncase "$*" in *--all*) cat '${s.root}/agents-all.json'; exit 0;; esac\necho x >> '${s.root}/calls.log'\nn=$(wc -l < '${s.root}/calls.log' | tr -d ' ')\n[ "$n" -eq ${slow} ] && sleep 1\n${touch ? `[ "$n" -eq ${touch.at} ] && echo x > '${touch.file}'\n` : ''}[ "$n" -gt ${seq.length} ] && n=${seq.length}\n[ -f "${s.root}/agents-seq-$n.json" ] || exit 7\ncat "${s.root}/agents-seq-$n.json"\n`)
  chmodSync(bin, 0o755)
  return { bin, calls: () => (existsSync(join(s.root, 'calls.log')) ? readFileSync(join(s.root, 'calls.log'), 'utf8').trim().split('\n').length : 0) }
}
const REPOS = ms => ({ FLOW_BOARD_ATTENTE_REPOS_MS: String(ms) })
const busy = s => ({ ...idle(s), status: 'busy', state: 'working' })

test('--avec-rm, avant l’arrêt : une session occupée qui passe au repos pendant l’attente rend SÛR et sa ligne claude stop, toutes les vérifications refaites', () =>
  within(s => {
    const turning = turningBin(s, [[busy(s)], [busy(s)], [idle(s)]])
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(20_000) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(out.status, 0, out.stdout + out.stderr)
    assert.equal(head(out), 'SÛR')
    assert.match(out.stdout, /session : abc12345, au repos .* arrêt : claude stop 'abc12345'/)
    assert.match(out.stdout, /fusion : worktree-groupe-essai-a est entièrement dans main \(vérifié\)/)
    assert.equal(last(out), nextStep('SÛR', false, 'idle'))
    assert.equal(turning.calls(), 4, 'deux lectures occupée, puis deux au repos (le repos confirmé par une seconde lecture)')
    intact(s)
  }))

test('--avec-rm : un repos d’un instant (la session de nouveau occupée à la lecture suivante) ne rend jamais SÛR ; un seul repos vu à la fin de l’attente : ATTENDRE, sans claude stop', () =>
  within(s => {
    // Occupée, au repos un instant, de nouveau occupée, puis au repos pour de bon : SÛR seulement sur les deux dernières lectures.
    let turning = turningBin(s, [[busy(s)], [idle(s)], [busy(s)], [idle(s)]])
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(20_000) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(out.status, 0, out.stdout + out.stderr)
    assert.equal(head(out), 'SÛR')
    assert.equal(turning.calls(), 5, 'le repos d’un instant n’a pas suffi : deux lectures au repos de suite')
    // Au repos un instant puis occupée jusqu'à la fin de l'attente : ATTENDRE, sans claude stop.
    rmSync(join(s.root, 'calls.log'))
    turning = turningBin(s, [[busy(s)], [idle(s)], [busy(s)]])
    const flick = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(600) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(flick.status, 3, flick.stdout)
    assert.match(head(flick), /^ATTENDRE : /)
    assert.doesNotMatch(flick.stdout, /claude stop/)
    // Un seul repos vu, la lecture qui le montre finie après l'attente (elle prend 1 s pour 300 ms d'attente) :
    // ATTENDRE, sans claude stop, sans seconde lecture.
    rmSync(join(s.root, 'calls.log'))
    turning = turningBin(s, [[busy(s)], [idle(s)]], 2)
    const once = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(300) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(once.status, 3, once.stdout)
    assert.match(head(once), /^ATTENDRE : la session vient d’être vue au repos, sans seconde lecture dans le même état avant la fin de l’attente \(300 ms\)/)
    assert.equal(turning.calls(), 2)
    assert.doesNotMatch(once.stdout, /claude stop/)
    intact(s)
  }))

test('--avec-rm : le worktree déjà retiré, une session encore lancée dedans ne reçoit claude stop qu’au repos sur deux lectures de suite, comme SÛR', () =>
  within(s => {
    git(s.repo, 'worktree', 'remove', s.wt)
    // Au repos un instant puis de nouveau occupée : ATTENDRE, jamais DÉJÀ RETIRÉ avec claude stop.
    let turning = turningBin(s, [[busy(s)], [idle(s)], [busy(s)]])
    const flick = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(600) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(flick.status, 3, flick.stdout)
    assert.doesNotMatch(flick.stdout, /claude stop/)
    // Au repos sur deux lectures de suite : DÉJÀ RETIRÉ et sa ligne claude stop.
    rmSync(join(s.root, 'calls.log'))
    turning = turningBin(s, [[busy(s)], [idle(s)]])
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(20_000) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'DÉJÀ RETIRÉ')
    assert.match(out.stdout, /arrêt : claude stop 'abc12345'/)
    assert.equal(turning.calls(), 3, 'une lecture occupée, puis deux au repos')
  }))

test('--avec-rm : le worktree déjà retiré, une session occupée qui s’arrête pendant l’attente rend DÉJÀ RETIRÉ (code 0), sans claude stop, comme avant l’attente', () =>
  within(s => {
    git(s.repo, 'worktree', 'remove', s.wt)
    s.agents([], [stopped(s)])
    const turning = turningBin(s, [[busy(s)], []])
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(20_000) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'DÉJÀ RETIRÉ')
    assert.match(out.stdout, /session : déjà arrêtée/)
    assert.doesNotMatch(out.stdout, /claude stop/)
    assert.equal(turning.calls(), 3, 'une lecture occupée, puis deux lectures où elle est arrêtée')
  }))

test('--avec-rm : une relecture des sessions qui échoue pendant l’attente est provisoire : la relecture continue, puis ATTENDRE (code 3), comme avant l’attente, sans claude stop', () =>
  within(s => {
    const turning = turningBin(s, [[busy(s)], null])
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(1_500) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(out.status, 3, out.stdout)
    assert.match(head(out), /^ATTENDRE : pendant l’attente du repos de la session \(1500 ms\), la dernière lecture a rendu « ÉCHEC : claude agents --json a échoué/)
    assert.doesNotMatch(out.stdout, /claude stop/)
    assert.ok(turning.calls() >= 3, 'la relecture a continué après la lecture ratée')
    intact(s)
  }))

test('--avec-rm : pendant l’attente, chaque lecture refait toutes les vérifications ; un fichier laissé par la session à son dernier tour n’est qu’un ARRÊT provisoire, puis ATTENDRE à la fin de l’attente', () =>
  within(s => {
    // À la deuxième lecture, la session (encore occupée) écrit un fichier non suivi dans son worktree, puis passe au repos.
    const turning = turningBin(s, [[busy(s)], [busy(s)], [idle(s)]], 0, { at: 2, file: join(s.wt, 'brouillon.txt') })
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(1_500) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(out.status, 3, out.stdout)
    assert.match(head(out), /^ATTENDRE : pendant l’attente du repos de la session \(1500 ms\), la dernière lecture a rendu « ARRÊT : l'arbre du worktree porte des fichiers modifiés ou non suivis : brouillon\.txt/)
    assert.doesNotMatch(out.stdout, /claude stop/)
    intact(s)
  }))

test('--avec-rm : les deux lectures au repos sont dans le même état de session : une lecture « absente » suivie d’une « au repos » ne suffit pas', () =>
  within(s => {
    const turning = turningBin(s, [[busy(s)], [], [idle(s)]])
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(20_000) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(out.status, 0, out.stdout)
    assert.match(out.stdout, /arrêt : claude stop 'abc12345'/)
    assert.equal(turning.calls(), 4, 'occupée, absente, puis deux lectures au repos')
  }))

test('la consigne de fermeture donne la durée de l’attente du repos du script, et un délai qui couvre le pire cas (une lecture, l’attente, puis une relecture de deux appels de 60 s)', () => {
  const s = restWaitMs(null) / 1000
  const m = /timeout de l’outil Bash : (\d+) ; il peut attendre (\d+) s le repos de la session/.exec(CLOSING)
  assert.ok(m, 'REST_TIMEOUT dans closing.ts')
  assert.equal(Number(m[2]), s)
  assert.ok(Number(m[1]) >= 2 * 60_000 + restWaitMs(null) + 60_000, `${m[1]} ms couvre une lecture, l’attente et une relecture de deux appels`)
})

test('--avec-rm, avant l’arrêt : une session toujours occupée après l’attente rend ATTENDRE (code 3), sans rien arrêter ni retirer ; l’attente est bornée', () =>
  within(s => {
    const turning = turningBin(s, [[busy(s)]])
    const started = Date.now()
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(1_500) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(out.status, 3, out.stdout)
    assert.match(head(out), /^ATTENDRE : la session "abc12345" n'est pas montrée au repos .* \(toujours occupée après 1500 ms d’attente\)/)
    assert.equal(last(out), nextStep('ATTENDRE', false))
    assert.doesNotMatch(out.stdout, /claude stop|git worktree remove/)
    assert.ok(turning.calls() >= 2, 'la session a été relue pendant l’attente')
    assert.ok(Date.now() - started >= 1_500, 'le script a attendu')
    assert.ok(Date.now() - started < 10_000, 'l’attente est bornée')
    intact(s)
  }))

// Une session d'arrière-plan finie qui reste listée "status": "idle", "state": "working" (vu les 23 et 25/11/2026) : la
// fermeture n'arrête rien d'elle-même ; seule sa ligne « suite » dit ce qu'elle voit et fait demander l'accord pour claude stop.
const frozen = s => ({ ...idle(s), kind: 'background', status: 'idle', state: 'working' })
const FROZEN_STEP = /^suite : n’arrête rien de toi-même, ne retire rien : .*"status": "idle", "state": "working".* lectures, une pause d’au moins 0,1 s entre deux .*pendant 1,5 s d’attente .*claude stop 'abc12345'.*question bloquante sur ce groupe.*--apres-arret/

test('--avec-rm : une session montrée idle et working, figée pendant toute l’attente, rend ATTENDRE (code 3) sans rien arrêter ; seule la ligne « suite » propose claude stop, avec l’accord de la personne', () =>
  within(s => {
    const turning = turningBin(s, [[frozen(s)]])
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(1_500) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(out.status, 3, out.stdout)
    assert.match(head(out), /^ATTENDRE : la session "abc12345" n'est pas montrée au repos \(status "idle", state "working"\) .* \(toujours occupée après 1500 ms d’attente\)$/)
    assert.match(last(out), FROZEN_STEP)
    // claude stop n'est imprimé que dans cette ligne, jamais une commande de retrait ni de suppression.
    assert.deepEqual(out.stdout.split('\n').filter(l => l.includes('claude stop')), [last(out)])
    assert.doesNotMatch(out.stdout, /git worktree remove|claude rm|branch -d/)
    assert.ok(turning.calls() >= 2, 'la session a été relue pendant l’attente')
    intact(s)
    // Le worktree déjà retiré, la session encore lancée dedans et figée : la même ligne.
    git(s.repo, 'worktree', 'remove', s.wt)
    rmSync(join(s.root, 'calls.log'))
    const gone = runEnv(s, { FLOW_BOARD_CLAUDE: turningBin(s, [[frozen(s)]]).bin, ...REPOS(1_500) }, '--session', 'abc12345', '--avec-rm')
    assert.equal(gone.status, 3, gone.stdout)
    assert.match(last(gone), FROZEN_STEP)
  }))

test('--avec-rm : un champ qui change pendant l’attente, une lecture d’un autre état ou une session qui n’est pas d’arrière-plan gardent la ligne « suite » d’aujourd’hui, sans claude stop', () =>
  within(s => {
    const cases = [
      ['un autre pid dès la deuxième lecture', [[frozen(s)], [{ ...frozen(s), pid: 4343 }]]],
      // La première et la dernière lecture identiques ne suffisent pas : une seule lecture du milieu autre casse le constat.
      ['un autre pid à une lecture du milieu seulement', [[frozen(s)], [{ ...frozen(s), pid: 4343 }], [frozen(s)]]],
      ['un autre startedAt à une lecture du milieu seulement', [[frozen(s)], [frozen(s)], [{ ...frozen(s), startedAt: 1 }], [frozen(s)]]],
      ['occupée au début, figée ensuite', [[busy(s)], [frozen(s)]]],
      ['une lecture ratée au milieu', [[frozen(s)], null, [frozen(s)]]],
      ['une session interactive', [[{ ...frozen(s), kind: 'interactive' }]]],
      ['sans kind', [[{ ...frozen(s), kind: undefined }]]],
    ]
    for (const [what, seq] of cases) {
      if (existsSync(join(s.root, 'calls.log'))) rmSync(join(s.root, 'calls.log'))
      const turning = turningBin(s, seq)
      // Une attente assez longue pour que chaque lecture de la suite ait lieu, même sur un poste chargé.
      const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(seq.length > 2 ? 4_000 : 1_500) }, '--session', 'abc12345', '--avec-rm')
      assert.ok(turning.calls() >= seq.length, `${what} : ${turning.calls()} lectures`)
      assert.equal(out.status, 3, `${what} : ${out.stdout}`)
      assert.equal(last(out), nextStep('ATTENDRE', false), what)
      assert.doesNotMatch(out.stdout, /claude stop/, what)
    }
    intact(s)
  }))

test('sans --avec-rm, ou après l’arrêt, une session figée garde l’ATTENDRE d’aujourd’hui, sans claude stop', () =>
  within(s => {
    const turning = turningBin(s, [[frozen(s)]])
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(1_500) }, '--session', 'abc12345')
    assert.equal(out.status, 3, out.stdout)
    assert.equal(last(out), nextStep('ATTENDRE', false))
    assert.doesNotMatch(out.stdout, /claude stop/)
    assert.equal(turning.calls(), 1, 'une seule lecture, sans attente')
    // Sans --session (la session trouvée par son dossier), rien ne la désigne sûrement : la ligne d'aujourd'hui.
    rmSync(join(s.root, 'calls.log'))
    const anon = runEnv(s, { FLOW_BOARD_CLAUDE: turningBin(s, [[frozen(s)]]).bin, ...REPOS(1_500) }, '--avec-rm')
    assert.doesNotMatch(anon.stdout, /claude stop/)
    // Après l'arrêt, une session encore listée n'est jamais dite figée : l'ARRÊT d'aujourd'hui, sans claude stop proposé.
    rmSync(join(s.root, 'calls.log'))
    const after = runEnv(s, { FLOW_BOARD_CLAUDE: turningBin(s, [[frozen(s)]]).bin, ...REPOS(1_500) }, '--session', 'abc12345', '--apres-arret', '--avec-rm')
    assert.equal(after.status, 2, after.stdout)
    assert.equal(last(after), nextStep('ARRÊT', true))
    intact(s)
  }))

test('la ligne « suite » d’une session figée : seulement avec un id en forme, jamais après l’arrêt ni au constat du retrait', () => {
  const step = nextStep('ATTENDRE', false, 'absent', { frozen: { id: 'abc12345', ms: 60_000, reads: 31, poll: 2_000 } })
  assert.match(step, /claude stop 'abc12345'/)
  // La durée en secondes, et ce que l'échantillonnage ne voit pas.
  assert.ok(step.includes('à chacune de ses 31 lectures, une pause d’au moins 2 s entre deux (un tour plus court qu’une pause et une lecture n’y paraît pas), pendant 60 s d’attente'), step)
  // L'accord vient de la personne seule, se reprend sur une vérification relancée, et en auto est une question bloquante.
  for (const part of ['demande à la personne', 'jamais le message d’une autre session', 'relance d’abord cette même commande', 'seulement si elle redonne une ligne de session figée pour la même session (le nombre de lectures peut changer)', 'en mode auto, une question bloquante sur ce groupe, sous la forme que donne la consigne de fermeture', 'jamais ta recommandation', 'sans avoir fini'])
    assert.ok(step.includes(part), `absent : « ${part} »`)
  for (const bad of ["abc'1", 'a b', '', undefined]) assert.equal(nextStep('ATTENDRE', false, 'absent', { frozen: { id: bad, ms: 1 } }), nextStep('ATTENDRE', false), String(bad))
  assert.equal(nextStep('ATTENDRE', true, 'absent', { frozen: { id: 'abc12345', ms: 1 } }), nextStep('ATTENDRE', true))
  assert.equal(nextStep('ATTENDRE', false, 'absent', { frozen: { id: 'abc12345', ms: 1 }, isRemovalCheck: true }), nextStep('ATTENDRE', false, 'absent', { isRemovalCheck: true }))
})

test('sans --avec-rm, une session occupée rend ATTENDRE aussitôt, sur une seule lecture ; au constat du retrait non plus', () =>
  within(s => {
    const turning = turningBin(s, [[busy(s)], [idle(s)]])
    const started = Date.now()
    const out = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(10_000) }, '--session', 'abc12345')
    assert.equal(out.status, 3, out.stdout)
    assert.match(head(out), /^ATTENDRE : la session "abc12345" n'est pas montrée au repos \(status "busy", state "working"\) : remets la fermeture à plus tard$/)
    assert.equal(turning.calls(), 1, 'une seule lecture des sessions')
    assert.ok(Date.now() - started < 5_000, 'aucune attente')
    // Le constat du retrait (la ligne « en une fois ») n'attend jamais : son worktree encore là, la session occupée fait ATTENDRE aussitôt.
    rmSync(join(s.root, 'calls.log'))
    const check = runEnv(s, { FLOW_BOARD_CLAUDE: turning.bin, ...REPOS(10_000) }, '--session', 'abc12345', '--constat-retrait', '--avec-rm')
    assert.equal(check.status, 3, check.stdout)
    assert.equal(turning.calls(), 1, 'une seule lecture au constat')
    intact(s)
  }))

test('l’attente du repos ne fait que raccourcir : un entier de millisecondes au plus égal à 60 000, toute autre valeur ignorée', () => {
  assert.equal(restWaitMs(null), 60_000)
  assert.equal(restWaitMs('300'), 300)
  assert.equal(restWaitMs('0'), 0)
  assert.equal(restWaitMs('9999999'), 60_000)
  for (const bad of ['abc', '-5', '1.5', '', ' 300', '300ms', '１２']) assert.equal(restWaitMs(bad), 60_000, JSON.stringify(bad))
})

test('après l’attente, tout se relit : un fichier laissé par la session pendant qu’elle finit de s’arrêter fait ARRÊT', () =>
  within(s => {
    s.agents([], [])
    // Le processus de la session écrit un fichier non suivi dans son worktree, puis disparaît.
    const pid = Number(execFileSync('sh', ['-c', `sh -c 'sleep 3; echo x > "${join(s.wt, 'tardif.txt')}"' >/dev/null 2>&1 & echo $!`], { encoding: 'utf8' }).trim())
    try {
      git(s.repo, 'worktree', 'lock', '--reason', `claude session M > Groupe A (pid ${pid} started)`, s.wt)
      // Vivant, et le fichier pas encore écrit, au lancement du script : seule une relecture après l'attente le voit.
      assert.doesNotThrow(() => process.kill(pid, 0), 'le processus vit encore au lancement')
      assert.equal(existsSync(join(s.wt, 'tardif.txt')), false)
      const out = runEnv(s, ATTENTE(10_000), '--apres-arret')
      assert.equal(out.status, 2, out.stdout)
      assert.match(head(out), /^ARRÊT : l'arbre du worktree porte des fichiers modifiés ou non suivis : tardif\.txt/)
    } finally {
      try {
        process.kill(pid)
      } catch {
        // Déjà disparu.
      }
    }
  }))

test('un pid hors forme dans le verrou (0, 1, au-delà de 2147483647, plus de 10 chiffres) : ARRÊT comme un verrou étranger, sans attente', () =>
  within(s => {
    s.agents([], [])
    for (const pid of ['0', '1', '2147483648', '99999999999']) {
      git(s.repo, 'worktree', 'lock', '--reason', `claude session M > Groupe A (pid ${pid} started)`, s.wt)
      const out = runEnv(s, ATTENTE(10_000), '--apres-arret')
      assert.equal(out.status, 2, `${pid} : ${out.stdout}`)
      assert.match(head(out), /^ARRÊT : le worktree est verrouillé par autre chose qu'une session arrêtée/)
      git(s.repo, 'worktree', 'unlock', s.wt)
    }
    intact(s)
  }))

/** Une branche de travail de 12 commits, puis le worker parti d'elle (2 commits), fusionné par un commit de fusion ou en avance rapide. */
const workerOf = (s, how) => {
  for (let i = 1; i <= 12; i++) {
    writeFileSync(join(s.repo, `m${i}.txt`), `${i}\n`)
    git(s.repo, 'add', `m${i}.txt`)
    git(s.repo, 'commit', '-q', '-m', `principal ${i}`)
  }
  git(s.wt, 'merge', '-q', '--ff-only', 'main')
  for (const n of ['un', 'deux']) {
    writeFileSync(join(s.wt, `${n}.txt`), `${n}\n`)
    git(s.wt, 'add', `${n}.txt`)
    git(s.wt, 'commit', '-q', '-m', `worker ${n}`)
  }
  if (how === 'merge') {
    writeFileSync(join(s.repo, 'apres.txt'), 'x\n')
    git(s.repo, 'add', 'apres.txt')
    git(s.repo, 'commit', '-q', '-m', 'principal après le départ')
    git(s.repo, 'merge', '-q', '--no-ff', '-m', 'fusion du groupe', `worktree-${NAME}`)
  } else if (how === 'ff') git(s.repo, 'merge', '-q', '--ff-only', `worktree-${NAME}`)
}
const commitLines = out => {
  const lines = out.stdout.split('\n')
  const at = lines.findIndex(l => l.startsWith('commits '))
  return { label: lines[at], list: lines.slice(at + 1).filter(l => l.startsWith('  ')).map(l => l.trim().replace(/^\w+ /, '')) }
}

test('la ligne des commits ne liste que ceux du worker : pas fusionnée, fusionnée par un commit de fusion ; en avance rapide, elle le dit', () => {
  within(s => {
    workerOf(s, 'merge')
    s.agents([idle(s)])
    const { label, list } = commitLines(run(s, '--session', 'abc12345'))
    assert.match(label, /^commits du worker \(propres à worktree-groupe-essai-a, fusionnés par le commit de fusion \w+\) :$/)
    // « travail du groupe », fusionné en avance rapide à la mise en place, est déjà dans main avant le départ du worker.
    assert.deepEqual(list, ['worker deux', 'worker un'])
  })
  within(s => {
    workerOf(s, 'none')
    s.agents([idle(s)])
    const out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 2)
    const { label, list } = commitLines(out)
    assert.match(label, /^commits du worker \(propres à worktree-groupe-essai-a, pas encore dans main\) :$/)
    assert.deepEqual(list, ['worker deux', 'worker un'])
  })
  within(s => {
    workerOf(s, 'ff')
    s.agents([idle(s)])
    const { label, list } = commitLines(run(s, '--session', 'abc12345'))
    assert.match(label, /^commits de worktree-groupe-essai-a \(fusion sans commit de fusion : commits du worker non distinguables ; les 10 derniers de la branche\) :$/)
    assert.equal(list.length, 10)
    assert.ok(list.includes('principal 12'), 'ceux de la branche de travail y sont, comme avant')
  })
})

test('une étiquette du nom de la branche ne la masque pas ; une autre référence du worktree hors de la branche de travail arrête', () =>
  within(
    s => {
      s.agents([idle(s)])
      // L'étiquette pointe sur un commit fusionné ; la branche, elle, a un commit pas fusionné.
      git(s.repo, 'tag', `worktree-${NAME}`, 'main')
      const out = run(s, '--session', 'abc12345')
      assert.equal(out.status, 2, out.stdout)
      assert.match(head(out), /^ARRÊT : 1 commit\(s\) de worktree-groupe-essai-a ne sont pas dans main/)
      intact(s)
    },
    { isMerged: false },
  ))

test('une référence propre au worktree (refs/worktree/…) hors de la branche de travail arrête : son retrait l’effacerait', () =>
  within(s => {
    s.agents([idle(s)])
    writeFileSync(join(s.wt, 'd.txt'), 'd\n')
    git(s.wt, 'add', 'd.txt')
    const tree = git(s.wt, 'write-tree')
    const lost = git(s.wt, 'commit-tree', tree, '-p', 'HEAD', '-m', 'commit détaché')
    git(s.wt, 'update-ref', 'refs/worktree/autre/x', lost)
    git(s.wt, 'reset', '-q')
    rmSync(join(s.wt, 'd.txt'))
    const out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), /^ARRÊT : référence\(s\) propres au worktree hors de main, que son retrait effacerait : refs\/worktree\/autre\/x/)
    intact(s)
  }))

test('une session de l’app : la dernière ligne fait passer ListAgents avant l’archivage ; une session du CLI dans son worktree arrête', () =>
  within(s => {
    s.agents([])
    let out = run(s, '--session', 'local_abc')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'SÛR')
    assert.equal(last(out), nextStep('SÛR', false, 'app'))
    assert.match(last(out), /^suite : vérifie d’abord par ListAgents/)
    s.agents([{ ...idle(s), id: 'zzz99999', name: 'autre' }])
    out = run(s, '--session', 'local_abc')
    assert.equal(out.status, 2)
    assert.match(head(out), /^ARRÊT : une autre session tourne dans le worktree : "autre"/)
    // claude agents illisible : une session du CLI dans le worktree ne se verrait plus ; rien n'est sûr, comme au CLI.
    rmSync(join(s.root, 'agents.json'))
    out = run(s, '--session', 'local_abc')
    assert.equal(out.status, 1, out.stdout)
    assert.match(head(out), /^ÉCHEC : /)
    assert.equal(last(out), nextStep('ÉCHEC', false))
    intact(s)
  }))

test('sans --session, une session dans le worktree n’est jamais prise pour le worker ; un id relu hors forme n’entre pas dans la commande', () =>
  within(s => {
    s.agents([idle(s)])
    let out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), /^ARRÊT : sans id de session, une session tourne dans le worktree/)
    assert.doesNotMatch(out.stdout, /claude stop/)
    for (const id of ['abc\n12345', 'abc 1234', "abc'1234"]) {
      s.agents([{ ...idle(s), id }])
      out = run(s, '--session', 'x', '--apres-arret')
      assert.equal(out.status, 2, out.stdout)
    }
    // Avec --session, l'entrée trouvée par son sessionId mais dont l'id court est hors forme : ARRÊT, pas de commande.
    s.agents([{ ...idle(s), id: 'abc\n12345' }])
    out = run(s, '--session', '11111111-2222-3333-4444-555555555555')
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), /^ARRÊT : l'id de la session relu de claude agents est hors forme/)
    assert.doesNotMatch(out.stdout, /claude stop/)
    intact(s)
  }))

test('le worktree déjà retiré : la branche de l’app compte, et chaque branche donnée par --branche qui existe doit être fusionnée', () =>
  within(s => {
    // Une branche de l'app, fusionnée, seule à exister : DÉJÀ RETIRÉ.
    git(s.repo, 'worktree', 'remove', s.wt)
    git(s.repo, 'branch', '-m', `worktree-${NAME}`, `claude/${NAME}-xyz`)
    let out = run(s, '--session', 'local_abc')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'DÉJÀ RETIRÉ')
    assert.match(out.stdout, new RegExp(`branche : claude/${NAME}-xyz`))
    // Une branche donnée par --branche qui existe, pas fusionnée : ARRÊT, même si une autre l'est.
    git(s.repo, 'branch', NAME, 'main')
    git(s.repo, 'checkout', '-q', NAME)
    writeFileSync(join(s.repo, 'e.txt'), 'e\n')
    git(s.repo, 'add', 'e.txt')
    git(s.repo, 'commit', '-q', '-m', 'pas fusionné')
    git(s.repo, 'checkout', '-q', 'main')
    out = run(s, '--session', 'local_abc')
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), /^ARRÊT : 1 commit\(s\) de groupe-essai-a ne sont pas dans main/)
  }))


/** Une branche `nom` partie de `main`, avec un commit à elle, jamais fusionné. */
const unmergedBranch = (s, name) => {
  git(s.repo, 'branch', name, 'main')
  git(s.repo, 'checkout', '-q', name)
  writeFileSync(join(s.repo, 'e.txt'), `${name}\n`)
  git(s.repo, 'add', 'e.txt')
  git(s.repo, 'commit', '-q', '-m', 'pas fusionné')
  git(s.repo, 'checkout', '-q', 'main')
}

test('le worktree retiré : une vieille branche de l’app non fusionnée est gardée et nommée, quand une branche connue est fusionnée', () =>
  within(s => {
    git(s.repo, 'worktree', 'remove', s.wt)
    unmergedBranch(s, `claude/${NAME}-vieille`)
    let out = run(s)
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'DÉJÀ RETIRÉ')
    assert.match(out.stdout, /fusion : worktree-groupe-essai-a est entièrement dans main \(vérifié\)/)
    assert.ok(out.stdout.split('\n').includes(`branche gardée, non fusionnée : claude/${NAME}-vieille`), out.stdout)
    assert.doesNotMatch(out.stdout, /branch -d|branch -D|update-ref -d/)
    // Au constat du retrait : code 0, la ligne « en une fois » continue.
    out = run(s, '--constat-retrait')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'DÉJÀ RETIRÉ')
    // La branche gardée existe toujours.
    assert.equal(git(s.repo, 'rev-parse', '--verify', `refs/heads/claude/${NAME}-vieille`).length, 40)
    // Une étiquette du même nom ne la cache pas : elle reste gardée et nommée.
    git(s.repo, 'tag', `claude/${NAME}-vieille`, 'main')
    out = run(s)
    assert.equal(out.status, 0, out.stdout)
    assert.ok(out.stdout.split('\n').includes(`branche gardée, non fusionnée : claude/${NAME}-vieille`), out.stdout)
  }))

test('le worktree retiré : une branche donnée par --branche non fusionnée arrête toujours, même si une branche de l’app est fusionnée', () =>
  within(s => {
    git(s.repo, 'worktree', 'remove', s.wt)
    git(s.repo, 'branch', '-m', `worktree-${NAME}`, `claude/${NAME}-xyz`)
    unmergedBranch(s, `worktree-${NAME}`)
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), /^ARRÊT : 1 commit\(s\) de worktree-groupe-essai-a ne sont pas dans main \(git log .*\) : la fermeture ne fusionne jamais$/)
  }))

test('le worktree retiré : sans aucune branche connue fusionnée (une branche de l’app non fusionnée, seule), l’arrêt d’aujourd’hui pour elle', () =>
  within(s => {
    git(s.repo, 'worktree', 'remove', s.wt)
    git(s.repo, 'branch', '-D', `worktree-${NAME}`)
    unmergedBranch(s, `claude/${NAME}-vieille`)
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), new RegExp(`^ARRÊT : 1 commit\\(s\\) de claude/${NAME}-vieille ne sont pas dans main`))
    assert.equal(run(s, '--constat-retrait').status, 2)
  }))

test('le worktree retiré : aucune branche connue n’existe, l’arrêt d’aujourd’hui mot pour mot', () =>
  within(s => {
    git(s.repo, 'worktree', 'remove', s.wt)
    git(s.repo, 'branch', '-D', `worktree-${NAME}`)
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.equal(head(out), 'ARRÊT : aucune des branches connues n’existe dans ce dépôt, et le worktree est absent : rien ne prouve que son travail est fusionné')
  }))

test('le worktree retiré : une branche de l’app aussi donnée par --branche se juge comme une branche donnée', () =>
  within(s => {
    git(s.repo, 'worktree', 'remove', s.wt)
    unmergedBranch(s, `claude/${NAME}-vieille`)
    const out = spawnSync(process.execPath, [SCRIPT, '--worktree', NAME, '--branche', `worktree-${NAME}`, '--branche', `claude/${NAME}-vieille`], { cwd: s.repo, encoding: 'utf8', env: { ...process.env, FLOW_BOARD_CLAUDE: s.bin } })
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), new RegExp(`^ARRÊT : 1 commit\\(s\\) de claude/${NAME}-vieille ne sont pas dans main`))
  }))

// ─── Un worktree à HEAD détachée dans le dossier attendu (l'archivage d'une session de l'app) ───

/** Le worktree du worker passé à HEAD détachée sur son dernier commit, fusionné dans `main` ; rend le hash court. */
const detach = s => {
  git(s.wt, 'checkout', '-q', '--detach')
  return git(s.wt, 'rev-parse', '--short', 'HEAD')
}

/** Le chemin d'un fichier d'état propre au worktree (rebase-merge, MERGE_HEAD…), lu par git dans le worktree. */
const gitPath = (s, name) => git(s.wt, 'rev-parse', '--path-format=absolute', '--git-path', name)

const OP_STOP = `ARRÊT : un rebase, un bisect, une fusion ou un cherry-pick est en cours dans le worktree ${NAME} : rien n'est retiré`
const OUT_STOP = `ARRÊT : la HEAD détachée du worktree ${NAME} n'est pas dans la branche de travail : rien n'est retiré`

test('HEAD détachée dans le dossier attendu, rien en cours, HEAD dans la branche de travail, arbre jetable : SÛR, puis le retrait par git et le constat (DÉJÀ RETIRÉ)', () =>
  within(s => {
    const short = detach(s)
    // La session absente de claude agents (archivée dans l'app) : avant l'arrêt, SÛR.
    let out = run(s)
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'SÛR')
    assert.ok(out.stdout.split('\n').includes(`HEAD détachée : ${short}, dans main (vérifié)`), out.stdout)
    assert.doesNotMatch(out.stdout, /branche : undefined/)
    // Les commits du worker, à reconnaître par la discussion : ceux de la branche connue fusionnée.
    assert.match(out.stdout, /commits de worktree-groupe-essai-a \(fusion sans commit de fusion[^\n]*\n {2}[0-9a-f]+ travail du groupe/)
    // Après l'arrêt : la commande de retrait sans option, et la ligne « en une fois » qui enchaîne le constat.
    out = run(s, '--apres-arret')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'SÛR')
    assert.ok(out.stdout.includes(`commande : git worktree remove '${s.wt}' (sans option ; HEAD détachée ${short}, aucune branche n'y est sortie)`), out.stdout)
    const chain = chainOf(out)
    assert.ok(chain.startsWith(`git worktree remove '${s.wt}' && node `), chain)
    assert.match(chain, / --constat-retrait$/)
    const ran = runChain(s, chain)
    assert.equal(ran.status, 0, ran.stdout + ran.stderr)
    assert.equal(head(ran), 'DÉJÀ RETIRÉ')
    assert.equal(existsSync(s.wt), false)
    assert.equal(git(s.repo, 'rev-parse', '--verify', `refs/heads/worktree-${NAME}`).length, 40)
  }))

test('HEAD détachée : la session encore listée dans le dossier attendu passe par le même chemin (SÛR et sa commande claude stop) ; dans un autre dossier, l’arrêt d’aujourd’hui', () =>
  within(s => {
    const short = detach(s)
    s.agents([idle(s)])
    let out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'SÛR')
    assert.ok(out.stdout.split('\n').includes(`HEAD détachée : ${short}, dans main (vérifié)`), out.stdout)
    assert.match(out.stdout, /arrêt : claude stop 'abc12345'/)
    // Un autre worktree, hors du dossier attendu, à HEAD détachée, où tourne la session : l'arrêt d'aujourd'hui.
    const other = join(s.repo, '.claude', 'worktrees', 'autre')
    git(s.repo, 'worktree', 'add', '-q', '--detach', other, 'main')
    s.agents([{ ...idle(s), cwd: other }])
    out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), /^ARRÊT : le worktree de la session porte une branche inattendue \("HEAD détachée"\)/)
    intact(s)
  }))

test('HEAD détachée : un rebase, un bisect, une fusion, un cherry-pick ou un revert en cours : ARRÊT, le premier texte accepté, rien de retiré', () =>
  within(s => {
    // Un second commit du worker, fusionné, pour qu'un rebase et un bisect aient de quoi s'arrêter.
    writeFileSync(join(s.wt, 'c.txt'), 'c\n')
    git(s.wt, 'add', 'c.txt')
    git(s.wt, 'commit', '-q', '-m', 'deuxième')
    git(s.repo, 'merge', '-q', '--ff-only', `worktree-${NAME}`)
    detach(s)
    // Un rebase interactif arrêté sur un « edit » : la HEAD reste détachée, dans main.
    execFileSync('git', ['rebase', '-q', '-i', 'HEAD~1'], { cwd: s.wt, env: { ...process.env, GIT_SEQUENCE_EDITOR: 'sed -i.bak s/^pick/edit/' }, stdio: 'ignore' })
    for (const extra of [[], ['--apres-arret']]) {
      const out = run(s, ...extra)
      assert.equal(out.status, 2, out.stdout)
      assert.equal(head(out), OP_STOP)
    }
    git(s.wt, 'rebase', '--abort')
    detach(s)
    // Un bisect en cours.
    git(s.wt, 'bisect', 'start', 'HEAD', 'HEAD~2')
    let out = run(s)
    assert.equal(head(out), OP_STOP, out.stdout)
    git(s.wt, 'bisect', 'reset')
    detach(s)
    // Une fusion sans commit, sur la HEAD détachée.
    git(s.repo, 'branch', 'autre', 'main~1')
    git(s.repo, 'checkout', '-q', 'autre')
    writeFileSync(join(s.repo, 'f.txt'), 'f\n')
    git(s.repo, 'add', 'f.txt')
    git(s.repo, 'commit', '-q', '-m', 'autre')
    git(s.repo, 'checkout', '-q', 'main')
    git(s.wt, 'merge', '-q', '--no-commit', '--no-ff', 'autre')
    out = run(s)
    assert.equal(head(out), OP_STOP, out.stdout)
    git(s.wt, 'merge', '--abort')
    detach(s)
    // Un cherry-pick, un revert, une suite de l'un d'eux : leurs fichiers d'état propres au worktree.
    const sha = git(s.wt, 'rev-parse', 'HEAD')
    for (const name of ['CHERRY_PICK_HEAD', 'REVERT_HEAD']) {
      writeFileSync(gitPath(s, name), `${sha}\n`)
      out = run(s)
      assert.equal(head(out), OP_STOP, `${name} : ${out.stdout}`)
      rmSync(gitPath(s, name))
    }
    mkdirSync(gitPath(s, 'sequencer'))
    out = run(s)
    assert.equal(head(out), OP_STOP, out.stdout)
    rmSync(gitPath(s, 'sequencer'), { recursive: true })
    assert.equal(head(run(s)), 'SÛR')
    intact(s)
  }))

test('HEAD détachée hors de la branche de travail : ARRÊT, le second texte accepté', () =>
  within(s => {
    detach(s)
    writeFileSync(join(s.wt, 'd.txt'), 'd\n')
    git(s.wt, 'add', 'd.txt')
    git(s.wt, 'commit', '-q', '-m', 'sur la HEAD détachée')
    for (const extra of [[], ['--apres-arret']]) {
      const out = run(s, ...extra)
      assert.equal(out.status, 2, out.stdout)
      assert.equal(head(out), OUT_STOP)
    }
    intact(s)
  }))

test('HEAD détachée : un commit que seul le journal de la HEAD porte (quitté, sur aucune branche) arrête : le retrait effacerait ce journal', () =>
  within(s => {
    detach(s)
    writeFileSync(join(s.wt, 'd.txt'), 'd\n')
    git(s.wt, 'add', 'd.txt')
    git(s.wt, 'commit', '-q', '-m', 'quitté')
    git(s.wt, 'checkout', '-q', '--detach', 'main')
    let out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.equal(head(out), `ARRÊT : le journal de la HEAD du worktree ${NAME} ou son ORIG_HEAD portent 1 commit(s) sur aucune branche (git -C '${s.wt}' rev-list --walk-reflogs HEAD, et git -C '${s.wt}' rev-parse ORIG_HEAD) : rien n'est retiré`)
    // Une étiquette qui l'atteint le garde : le retrait ne le perd plus.
    git(s.repo, 'tag', 'garde', git(s.wt, 'rev-parse', 'HEAD@{1}'))
    out = run(s)
    assert.equal(head(out), 'SÛR', out.stdout)
    intact(s)
  }))

test('HEAD détachée : un commit --amend dans le worktree laisse l’ancien commit au seul journal : ARRÊT, voulu', () =>
  within(s => {
    detach(s)
    writeFileSync(join(s.wt, 'd.txt'), 'd\n')
    git(s.wt, 'add', 'd.txt')
    git(s.wt, 'commit', '-q', '-m', 'premier jet')
    git(s.wt, 'commit', '-q', '--amend', '-m', 'repris')
    git(s.repo, 'merge', '-q', '--ff-only', git(s.wt, 'rev-parse', 'HEAD'))
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), new RegExp(`^ARRÊT : le journal de la HEAD du worktree ${NAME} ou son ORIG_HEAD portent 1 commit\\(s\\) sur aucune branche`))
    intact(s)
  }))

test('HEAD détachée : sans journal de la HEAD (core.logAllRefUpdates=false), un commit que seul l’ORIG_HEAD du worktree porte arrête', () =>
  within(s => {
    git(s.repo, 'config', 'core.logAllRefUpdates', 'false')
    detach(s)
    // Le journal de la HEAD du worktree, posé à sa création, retiré : git n'en écrit plus de neuf.
    rmSync(git(s.wt, 'rev-parse', '--path-format=absolute', '--git-path', 'logs/HEAD'))
    writeFileSync(join(s.wt, 'd.txt'), 'd\n')
    git(s.wt, 'add', 'd.txt')
    git(s.wt, 'commit', '-q', '-m', 'seul ORIG_HEAD le garde')
    git(s.wt, 'reset', '-q', '--hard', 'main')
    assert.equal(git(s.wt, 'rev-list', '--walk-reflogs', 'HEAD'), '', 'aucun journal de la HEAD')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), new RegExp(`^ARRÊT : le journal de la HEAD du worktree ${NAME} ou son ORIG_HEAD portent 1 commit\\(s\\) sur aucune branche`))
    intact(s)
  }))

test('HEAD détachée : le journal se lit sans lancer de programme de la config du worktree, même avec des commits signés et log.showSignature', { skip: spawnSync('ssh-keygen', ['-?']).error !== undefined }, () =>
  within(s => {
    const key = join(s.root, 'cle')
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key])
    const witness = join(s.root, 'temoin')
    const prog = join(s.root, 'prog')
    writeFileSync(prog, `#!/bin/sh\necho lance >> '${witness}'\nexec ssh-keygen "$@"\n`)
    chmodSync(prog, 0o755)
    writeFileSync(join(s.root, 'allowed'), `essai@localhost ${readFileSync(`${key}.pub`, 'utf8')}`)
    git(s.repo, 'config', 'extensions.worktreeConfig', 'true')
    for (const [k, v] of [['gpg.format', 'ssh'], ['user.signingkey', key], ['gpg.ssh.program', prog], ['gpg.ssh.allowedSignersFile', join(s.root, 'allowed')], ['log.showSignature', 'true']]) git(s.wt, 'config', '--worktree', k, v)
    writeFileSync(join(s.wt, 'signe.txt'), 's\n')
    git(s.wt, 'add', 'signe.txt')
    git(s.wt, 'commit', '-q', '-S', '-m', 'signé')
    git(s.repo, 'merge', '-q', '--ff-only', `worktree-${NAME}`)
    detach(s)
    rmSync(witness, { force: true })
    const out = run(s)
    assert.equal(head(out), 'SÛR', out.stdout)
    assert.equal(existsSync(witness), false, 'aucun programme de la config du worktree lancé')
  }))

test('HEAD détachée : un autre bloc qui porte une branche connue arrête, la session listée dans le dossier attendu ou non, et la branche de travail donnée aussi', () =>
  within(s => {
    detach(s)
    const other = join(s.repo, '.claude', 'worktrees', 'autre')
    git(s.repo, 'worktree', 'add', '-q', other, `worktree-${NAME}`)
    const stop = `ARRÊT : le worktree ${s.wt} existe sans l'une des branches connues (HEAD détachée, rebase ou bisect en cours ?)`
    s.agents([idle(s)])
    let out = run(s, '--session', 'abc12345')
    assert.equal(head(out), stop, out.stdout)
    s.agents([], [stopped(s)])
    out = run(s, '--session', 'abc12345', '--apres-arret')
    assert.equal(head(out), stop, out.stdout)
    // La session listée dans l'autre worktree, qui porte la branche connue, pendant que le dossier attendu est détaché :
    // ARRÊT avant l'arrêt aussi, jamais claude stop pour un SÛR que la vérification d'après l'arrêt démentirait.
    s.agents([{ ...idle(s), cwd: other }])
    out = run(s, '--session', 'abc12345')
    assert.equal(head(out), stop, out.stdout)
    assert.doesNotMatch(out.stdout, /claude stop/)
    git(s.repo, 'worktree', 'remove', other)
    // La branche de travail donnée par --branche : le dossier de la mission la porte, la session listée dans le dossier
    // attendu ne fait pas juger ce dernier seul.
    s.agents([idle(s)])
    out = spawnSync(process.execPath, [SCRIPT, '--worktree', NAME, '--branche', 'main', '--session', 'abc12345'], { cwd: s.repo, encoding: 'utf8', env: { ...process.env, FLOW_BOARD_CLAUDE: s.bin } })
    assert.equal(head(out), stop, out.stdout)
    intact(s)
  }))

test('HEAD détachée : un fichier modifié, non suivi ou ignoré hors liste arrête comme aujourd’hui ; un instantané hors de la branche de travail et un verrou étranger aussi', () =>
  within(s => {
    detach(s)
    writeFileSync(join(s.wt, 'brouillon.txt'), 'x\n')
    let out = run(s)
    assert.match(head(out), /^ARRÊT : l'arbre du worktree porte des fichiers modifiés ou non suivis : brouillon\.txt/)
    rmSync(join(s.wt, 'brouillon.txt'))
    writeFileSync(join(s.wt, 'secret.env'), 'X=1\n')
    out = run(s)
    assert.match(head(out), /^ARRÊT : des fichiers ignorés hors de la liste jetable : secret\.env/)
    rmSync(join(s.wt, 'secret.env'))
    // Un instantané de revue dont l'arbre n'est dans aucun commit de main.
    writeFileSync(join(s.wt, 'c.txt'), 'figé\n')
    git(s.wt, 'add', 'c.txt')
    const snap = git(s.wt, 'commit-tree', git(s.wt, 'write-tree'), '-p', 'HEAD', '-m', 'flow-board snapshot 31')
    git(s.wt, 'update-ref', 'refs/worktree/flow-board/31', snap)
    git(s.wt, 'reset', '-q')
    rmSync(join(s.wt, 'c.txt'))
    out = run(s)
    assert.match(head(out), /^ARRÊT : instantané\(s\) de revue dont l'arbre n'est dans aucun commit de main/)
    git(s.wt, 'update-ref', '-d', 'refs/worktree/flow-board/31')
    // Un verrou posé à la main : après l'arrêt, ARRÊT.
    git(s.repo, 'worktree', 'lock', '--reason', 'posé à la main', s.wt)
    out = run(s, '--apres-arret')
    assert.match(head(out), /^ARRÊT : le worktree est verrouillé par autre chose/)
    intact(s)
  }))

test('HEAD détachée : les branches du worktree absent pas en règle (aucune branche connue, ou une branche donnée non fusionnée) : ARRÊT, la raison de leur vérification', () =>
  within(s => {
    detach(s)
    git(s.repo, 'branch', '-D', `worktree-${NAME}`)
    let out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.equal(head(out), 'ARRÊT : aucune des branches connues n’existe dans ce dépôt, et le worktree est absent : rien ne prouve que son travail est fusionné')
    unmergedBranch(s, NAME)
    out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(head(out), /^ARRÊT : 1 commit\(s\) de groupe-essai-a ne sont pas dans main/)
    assert.ok(existsSync(s.wt))
  }))

// ─── Les fichiers ignorés hors liste acceptés par leur nom (--accepte) ───

test('--accepte : hors forme, en double, plus de vingt, ou avec --constat-retrait : ÉCHEC, rien n’est vérifié', () =>
  within(s => {
    const bad = [
      ['--accepte', '../x'],
      ['--accepte', '/etc/passwd'],
      ['--accepte', 'dossier/'],
      ['--accepte', 'a b'],
      ['--accepte', "a'b"],
      ['--accepte', 'é.env'],
      ['--accepte', 'x'.repeat(201)],
      ['--accepte', ''],
      ['--accepte', 'a..b'],
      ['--accepte', 'a//b'],
      ['--accepte', '-x'],
      ['--accepte', '--apres-arret'],
      ['--accepte', '--constat-retrait'],
      ['--accepte', '.env', '--accepte', '.env'],
      Array.from({ length: 21 }, (_, i) => ['--accepte', `f${i}.env`]).flat(),
      ['--accepte', '.env', '--constat-retrait'],
    ]
    for (const extra of bad) {
      const out = run(s, ...extra)
      assert.equal(out.status, 1, `${extra.slice(0, 4).join(' ')} : ${out.stdout}`)
      assert.match(head(out), /^ÉCHEC : /)
    }
    assert.equal(run(s, ...Array.from({ length: 20 }, (_, i) => ['--accepte', `f${i}.env`]).flat()).status, 2)
    assert.throws(() => parseArgs(['--worktree', 'x', '--accepte']), /--accepte attend une valeur/)
    assert.deepEqual(parseArgs(['--worktree', 'x', '--accepte', 'sous/dossier/.env']).accepted, ['sous/dossier/.env'])
    intact(s)
  }))

test('--accepte : seul l’ensemble exact des fichiers ignorés hors liste rend l’arbre retirable ; un de plus, un de moins ou un fichier non suivi arrête', () =>
  within(s => {
    s.agents([idle(s)])
    writeFileSync(join(s.wt, 'secret.env'), 'X=1\n')
    // Ensemble égal : SÛR, la ligne « arbre : » nomme le fichier accepté.
    let out = run(s, '--session', 'abc12345', '--accepte', 'secret.env')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'SÛR')
    assert.ok(out.stdout.split('\n').includes('arbre : propre, sauf 1 fichier(s) ignoré(s) hors de la liste jetable acceptés par leur nom : secret.env'), out.stdout)
    // Un de plus.
    mkdirSync(join(s.wt, 'sous'))
    writeFileSync(join(s.wt, 'sous', 'secret.env'), 'Y=1\n')
    out = run(s, '--session', 'abc12345', '--accepte', 'secret.env')
    assert.equal(out.status, 2, out.stdout)
    assert.equal(head(out), 'ARRÊT : les fichiers ignorés hors de la liste jetable ne sont pas ceux acceptés : trouvés : secret.env, sous/secret.env ; acceptés : secret.env')
    assert.equal(last(out), nextStep('ARRÊT', false))
    // Un de moins : un fichier accepté qui n'est plus là.
    out = run(s, '--session', 'abc12345', '--accepte', 'secret.env', '--accepte', 'sous/secret.env', '--accepte', 'parti.env')
    assert.equal(head(out), 'ARRÊT : les fichiers ignorés hors de la liste jetable ne sont pas ceux acceptés : trouvés : secret.env, sous/secret.env ; acceptés : secret.env, sous/secret.env, parti.env')
    // Un fichier non suivi à côté : l'arrêt d'aujourd'hui, avec ou sans l'option.
    writeFileSync(join(s.wt, 'brouillon.txt'), 'x\n')
    out = run(s, '--session', 'abc12345', '--accepte', 'secret.env', '--accepte', 'sous/secret.env')
    assert.match(head(out), /^ARRÊT : l'arbre du worktree porte des fichiers modifiés ou non suivis : brouillon\.txt/)
    intact(s)
  }))

test('sans --accepte, l’arrêt sur des fichiers ignorés hors liste fait poser une seule question qui les nomme ; au-delà de vingt, un nom hors forme ou un autre arrêt, la ligne d’aujourd’hui', () =>
  within(s => {
    s.agents([idle(s)])
    writeFileSync(join(s.wt, 'secret.env'), 'X=1\n')
    mkdirSync(join(s.wt, 'sous'))
    writeFileSync(join(s.wt, 'sous', 'secret.env'), 'Y=1\n')
    let out = run(s, '--session', 'abc12345')
    assert.equal(out.status, 2, out.stdout)
    assert.equal(head(out), 'ARRÊT : des fichiers ignorés hors de la liste jetable : secret.env, sous/secret.env')
    const step = last(out)
    assert.equal(step, nextStep('ARRÊT', false, 'absent', { accept: { worktree: NAME, files: ['secret.env', 'sous/secret.env'] } }))
    assert.match(step, /^suite : ne ferme rien pour l’instant \(n’arrête aucune session, ne retire aucun worktree\) ; pose à la personne une seule question/)
    assert.ok(step.includes(`du worktree ${NAME} : secret.env, sous/secret.env`), step)
    assert.ok(step.includes('supprimés avec le worktree, sans retour'), step)
    assert.ok(step.includes("--accepte 'secret.env' --accepte 'sous/secret.env'"), step)
    assert.ok(step.includes('garde ces options à chaque relance de cette vérification (--apres-arret comprise), jamais dans la ligne « en une fois » ni dans son constat'), step)
    assert.ok(step.includes('attends sa réponse : seulement sur son non, envoie "state": "stopped" avec la raison'), step)
    assert.ok(step.includes('en mode auto, une question bloquante, posée en texte et déclarée à l’outil flow dans le même message, sous la forme que donne la consigne de fermeture de l’outil flow'), step)
    assert.ok(step.includes('et la fermeture attend la réponse, jamais tranchée par ta recommandation'), step)
    // L'ARRÊT qui pose la question n'imprime ni l'arrêt de la session, ni de commande de retrait.
    assert.doesNotMatch(out.stdout, /claude stop|^commande : |^en une fois : /m)
    // Après l'arrêt, sans --accepte : la même question, avant toute commande de retrait.
    s.agents([], [stopped(s)])
    out = run(s, '--session', 'abc12345', '--apres-arret')
    assert.equal(head(out), 'ARRÊT : des fichiers ignorés hors de la liste jetable : secret.env, sous/secret.env', out.stdout)
    assert.doesNotMatch(out.stdout, /claude stop|^commande : |^en une fois : /m)
    assert.equal(last(out), step)
    // La question ne se propose que si rien d'autre n'arrête ; sinon l'arrêt de l'arbre d'aujourd'hui, sans question : une
    // session au travail, un verrou étranger.
    s.agents([{ ...idle(s), status: 'busy', state: 'working' }])
    out = run(s, '--session', 'abc12345')
    assert.equal(head(out), 'ARRÊT : des fichiers ignorés hors de la liste jetable : secret.env, sous/secret.env', out.stdout)
    assert.equal(last(out), nextStep('ARRÊT', false))
    s.agents([], [stopped(s)])
    git(s.repo, 'worktree', 'lock', '--reason', 'autre chose', s.wt)
    out = run(s, '--session', 'abc12345', '--apres-arret')
    assert.equal(head(out), 'ARRÊT : des fichiers ignorés hors de la liste jetable : secret.env, sous/secret.env', out.stdout)
    assert.equal(last(out), nextStep('ARRÊT', true), out.stdout)
    git(s.repo, 'worktree', 'unlock', s.wt)
    s.agents([idle(s)])
    // Le même verrou étranger avant l'arrêt : il n'arrête qu'après, mais la question ne se pose pas pour un accord vain.
    git(s.repo, 'worktree', 'lock', '--reason', 'autre chose', s.wt)
    out = run(s, '--session', 'abc12345')
    assert.equal(head(out), 'ARRÊT : des fichiers ignorés hors de la liste jetable : secret.env, sous/secret.env', out.stdout)
    assert.equal(last(out), nextStep('ARRÊT', false), out.stdout)
    git(s.repo, 'worktree', 'unlock', s.wt)
    // Un instantané de revue hors de la branche de travail : la ligne d'aujourd'hui, sans question.
    writeFileSync(join(s.wt, 'c.txt'), 'figé\n')
    git(s.wt, 'add', 'c.txt')
    const snap = git(s.wt, 'commit-tree', git(s.wt, 'write-tree'), '-p', 'HEAD', '-m', 'flow-board snapshot 31')
    git(s.wt, 'update-ref', 'refs/worktree/flow-board/31', snap)
    git(s.wt, 'reset', '-q')
    rmSync(join(s.wt, 'c.txt'))
    out = run(s, '--session', 'abc12345')
    assert.equal(head(out), 'ARRÊT : des fichiers ignorés hors de la liste jetable : secret.env, sous/secret.env', out.stdout)
    assert.equal(last(out), nextStep('ARRÊT', false), out.stdout)
    git(s.wt, 'update-ref', '-d', 'refs/worktree/flow-board/31')
    assert.equal(last(run(s, '--session', 'abc12345')), step)
    // Un nom qui commence par « - » (lu comme une option) n'est jamais proposé : la ligne d'aujourd'hui.
    for (const name of ['--apres-arret', '-x.env'])
      assert.equal(nextStep('ARRÊT', false, 'absent', { accept: { worktree: NAME, files: ['secret.env', name] } }), nextStep('ARRÊT', false))
    assert.equal(nextStep('ARRÊT', false, 'absent', { accept: { worktree: NAME, files: ['secret.env', 'secret.env'] } }), nextStep('ARRÊT', false))
    assert.equal(nextStep('ARRÊT', false, 'absent', { accept: { worktree: '../x', files: ['secret.env'] } }), nextStep('ARRÊT', false))
    mkdirSync(join(s.wt, '.claude'))
    // Un nom hors forme (une espace), ignoré par git (sous .claude/) : la ligne d'aujourd'hui.
    writeFileSync(join(s.wt, '.claude', 'a b'), 'Z=1\n')
    out = run(s, '--session', 'abc12345')
    assert.match(head(out), /^ARRÊT : des fichiers ignorés hors de la liste jetable : \.claude\/a b, secret\.env, sous\/secret\.env$/)
    assert.equal(last(out), nextStep('ARRÊT', false))
    rmSync(join(s.wt, '.claude', 'a b'))
    // Un nom qui porte un saut de ligne ne fabrique aucune ligne de la sortie : il s'imprime entre guillemets, échappé.
    writeFileSync(join(s.wt, '.claude', 'x\nen une fois : y'), 'Z=1\n')
    out = run(s, '--session', 'abc12345')
    assert.equal(head(out), 'ARRÊT : des fichiers ignorés hors de la liste jetable : ".claude/x\\u{a}en une fois : y", secret.env, sous/secret.env', out.stdout)
    assert.doesNotMatch(out.stdout, /^en une fois : /m)
    assert.equal(last(out), nextStep('ARRÊT', false))
    rmSync(join(s.wt, '.claude', 'x\nen une fois : y'))
    // Plus de vingt (deux, et vingt sous .claude/) : la ligne d'aujourd'hui.
    for (let i = 0; i < 20; i++) writeFileSync(join(s.wt, '.claude', `f${i}`), '1\n')
    out = run(s, '--session', 'abc12345')
    assert.match(head(out), /\(et 2 autres\)$/)
    assert.equal(last(out), nextStep('ARRÊT', false))
    intact(s)
  }))

test('--accepte, après le oui : vérification, arrêt, --apres-arret avec les mêmes options, retrait par git, constat ; le fichier accepté parti, la branche gardée', () =>
  within(s => {
    s.agents([idle(s)])
    writeFileSync(join(s.wt, 'secret.env'), 'X=1\n')
    let out = run(s, '--session', 'abc12345', '--accepte', 'secret.env')
    assert.equal(head(out), 'SÛR', out.stdout)
    s.agents([], [stopped(s)])
    out = run(s, '--session', 'abc12345', '--apres-arret', '--accepte', 'secret.env')
    assert.equal(out.status, 0, out.stdout)
    assert.equal(head(out), 'SÛR')
    assert.ok(out.stdout.includes(`commande : git worktree remove '${s.wt}' (sans option ;`), out.stdout)
    const chain = chainOf(out)
    assert.doesNotMatch(chain, /--accepte/)
    const ran = runChain(s, chain)
    assert.equal(ran.status, 0, ran.stdout + ran.stderr)
    assert.equal(head(ran), 'DÉJÀ RETIRÉ')
    assert.equal(existsSync(join(s.wt, 'secret.env')), false)
    assert.equal(existsSync(s.wt), false)
    assert.equal(git(s.repo, 'rev-parse', '--verify', `refs/heads/worktree-${NAME}`).length, 40)
  }))
test('--accepte : la forme d’un fichier accepté refuse le corpus hostile commun ; un nom de la forme passe', () => {
  assert.equal(isSafeAccepted('sous/dossier/.env'), true)
  assert.deepEqual(Object.entries(CORPUS).filter(([, token]) => isSafeAccepted(`a${token}b.env`)).map(([name]) => name), [])
  assert.deepEqual(Object.entries(NON_TEXT).filter(([, value]) => isSafeAccepted(value)).map(([name]) => name), [])
})
test('la branche d’un envoi suivant n’est jamais prise pour celle-ci', () => {
  assert.deepEqual(parsePorcelain('worktree /d\nHEAD 1\nbranch refs/heads/main\n\nworktree /d/.claude/worktrees/x\nHEAD 2\nbranch refs/heads/claude/x-2-ab\nlocked raison\n'), [
    { path: '/d', branch: 'main', isDetached: false },
    { path: '/d/.claude/worktrees/x', branch: 'claude/x-2-ab', locked: 'raison', isDetached: false },
  ])
  within(s => {
    // Le worktree sur la branche de l'app d'un envoi suivant (claude/<nom>-2-…) : pas reconnu, pas de bloc à soi.
    git(s.wt, 'checkout', '-q', '-b', `claude/${NAME}-2-ab`)
    const out = run(s)
    assert.equal(out.status, 2)
    intact(s)
  })
})

test('la liste jetable, le verrou d’une session et les gardes de forme', () => {
  for (const p of ['node_modules/a/b.js', 'x/__pycache__/m.py', 'a.pyc', 'd/.DS_Store', 'p/.claude-plugin/types/claude-code/index.d.ts', '.show-your-work/x']) assert.equal(isDisposable(p), true, p)
  for (const p of ['secret.env', 'src/a.ts', 'node_modules', '.claude-plugin/types', 'types/x.d.ts']) assert.equal(isDisposable(p), false, p)
  assert.equal(isDisposable('lien', true), true)
  assert.equal(staleSessionLock('claude session M (pid 12 x)', () => false), '12')
  assert.equal(staleSessionLock('claude session M (pid 12 x)', () => true), null)
  assert.equal(staleSessionLock('à la main', () => false), null)
  assert.throws(() => parseArgs([]), /--worktree <nom> manque/)
  // isSafeBranch recopiée du mod : même corps que celle de closing.ts.
  const body = f => f.slice(f.indexOf('isSafeBranch ='), f.indexOf('\n\n', f.indexOf('isSafeBranch =')))
  const norm = t => t.replace(/: unknown\): value is string/, '').replace(/[\s()]+/g, '').replace(/value=>/, '')
  assert.equal(norm(body(readFileSync(SCRIPT, 'utf8'))), norm(body(CLOSING)))
  assert.equal(isSafeBranch('worktree-x'), true)
})

test('le script ne contient aucun geste : ni claude stop ou rm, ni worktree remove, ni branch -d, ni update-ref', () => {
  const src = readFileSync(SCRIPT, 'utf8')
  // Seuls des appels en lecture : les gestes ne paraissent que dans des textes imprimés.
  // Chaque argument littéral passé à un programme ('…' isolé, hors des textes imprimés, écrits entre accents graves) :
  // aucun n'est un verbe qui arrête, retire, supprime ou écrit, et seuls git et claude agents sont lancés.
  // Les arguments de chaque appel de git (l'aide du script) et d'execFileSync : le tableau qui suit l'appel, lu en
  // entier (crochets appariés), sans les textes imprimés autour, dont les apostrophes françaises fausseraient la lecture.
  const callArrays = [...src.matchAll(/\b(?:git|execFileSync)\(/g)].map(m => {
    const start = src.indexOf('[', m.index)
    let depth = 0
    let end = start
    for (; end < src.length; end++) {
      if (src[end] === '[') depth++
      else if (src[end] === ']' && --depth === 0) break
    }
    return src.slice(start, end + 1)
  })
  const literals = callArrays.flatMap(a => [...a.matchAll(/'([^'\n]*)'/g)].map(m => m[1]))
  // L'extraction voit bien les arguments de git : ceux de la lecture de la fusion, par exemple.
  assert.ok(literals.includes('--is-ancestor') && literals.includes('for-each-ref'), 'les arguments des appels de git sont lus')
  for (const verb of ['stop', 'rm', 'remove', 'unlock', 'update-ref', 'prune', 'delete', '-d', '-D', '--delete', '--force', '-f', 'reset', 'checkout', 'clean', 'gc', 'push', 'commit', 'add', 'kill'])
    assert.ok(!literals.includes(verb), `argument littéral interdit : '${verb}'`)
  const programs = [...src.matchAll(/execFileSync\(\s*([^,]+),/g)].map(m => m[1].trim())
  assert.deepEqual([...new Set(programs)].sort(), ["'git'", 'bin'])
  assert.doesNotMatch(src, /\b(rmSync|unlinkSync|writeFileSync|renameSync|spawnSync|execSync|spawn\(|child_process'\)\.exec\b)/)
  assert.match(src, /^import \{ execFileSync \} from 'node:child_process'$/m)
})

// ─── Le mode --branches : le verdict des branches à supprimer en fin de mission ───

/**
 * Un dépôt (branche de travail `main`) avec : `fusion-a` et `fusion-b` contenues dans `main`, `pas-fusion` (un
 * commit à elle), `sortie` contenue dans `main` mais sortie par un worktree, `alias` (référence symbolique vers
 * `fusion-a`). Rend les chemins.
 */
const branchesRepo = (dirName = 'depot') => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'branches-')))
  const repo = join(root, dirName)
  mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.name', 'essai')
  git(repo, 'config', 'user.email', 'essai@localhost')
  git(repo, 'config', 'commit.gpgsign', 'false')
  writeFileSync(join(repo, '.gitignore'), '.claude/\n')
  writeFileSync(join(repo, 'a.txt'), 'a\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'base')
  for (const b of ['fusion-a', 'fusion-b', 'sortie', 'pas-fusion']) git(repo, 'branch', b)
  const wt = join(repo, '.claude', 'worktrees', 'groupe-x')
  git(repo, 'worktree', 'add', '-q', wt, 'sortie')
  git(repo, 'worktree', 'add', '-q', join(root, 'pf'), 'pas-fusion')
  writeFileSync(join(root, 'pf', 'b.txt'), 'b\n')
  git(join(root, 'pf'), 'add', 'b.txt')
  git(join(root, 'pf'), 'commit', '-q', '-m', 'travail pas fusionné')
  git(repo, 'worktree', 'remove', join(root, 'pf'))
  git(repo, 'symbolic-ref', 'refs/heads/alias', 'refs/heads/fusion-a')
  return { root, repo, wt }
}

const inBranchesRepo = (fn, dirName) => {
  const s = branchesRepo(dirName)
  try {
    fn(s)
  } finally {
    rmSync(s.root, { recursive: true, force: true })
  }
}

const branches = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, '--branches', ...args], { cwd, encoding: 'utf8' })

/** Les lignes de la sortie : le verdict, une ligne par branche, la commande, la suite. */
const outLines = out => out.stdout.trimEnd().split('\n')

/** La commande imprimée (sans « commande : »), ou undefined. */
const printed = out => outLines(out).find(l => l.startsWith('commande : '))?.slice('commande : '.length)

const exists = (repo, b) => spawnSync('git', ['show-ref', '--verify', '--quiet', `refs/heads/${b}`], { cwd: repo }).status === 0

test('--branches : une ligne par branche, SUPPRIMABLE seulement contenue, existante, ni sortie ni symbolique ni la branche de travail ; puis la seule commande branch -d de celles-là', () =>
  inBranchesRepo(s => {
    const out = branches(s.repo, 'fusion-a', 'pas-fusion', 'sortie', 'alias', 'absente', 'main', 'Main', 'fusion-a', 'fusion-b')
    assert.equal(out.status, 0, out.stdout + out.stderr)
    const lines = outLines(out)
    assert.equal(lines[0], 'BRANCHES : 2 supprimable(s), 6 gardée(s)')
    for (const line of [
      'branche de travail : main',
      'SUPPRIMABLE : fusion-a',
      'GARDÉE : pas-fusion (pas entièrement contenue dans main)',
      'GARDÉE : sortie (sortie par un worktree)',
      'GARDÉE : alias (référence symbolique)',
      'GARDÉE : absente (absente sous ce nom exact : déjà supprimée ?)',
      'GARDÉE : main (branche de travail)',
      'GARDÉE : Main (branche de travail)',
      'SUPPRIMABLE : fusion-b',
    ])
      assert.ok(lines.includes(line), `ligne attendue : ${line}\n${out.stdout}`)
    // Un nom donné deux fois n'a qu'une ligne.
    assert.equal(lines.filter(l => l.endsWith(' fusion-a')).length, 1)
    assert.equal(printed(out), `git -C '${s.repo}' branch -d -- 'fusion-a' 'fusion-b'`)
    assert.match(lines.at(-1), /^suite : lance la commande ci-dessus telle quelle, une seule fois/)
    // Le script ne supprime rien lui-même.
    for (const b of ['fusion-a', 'fusion-b', 'pas-fusion', 'sortie', 'alias']) assert.ok(exists(s.repo, b), b)
    // La commande imprimée, lancée par un shell : elle ne supprime que les deux branches supprimables.
    const run = spawnSync('sh', ['-c', printed(out)], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    for (const b of ['fusion-a', 'fusion-b']) assert.ok(!exists(s.repo, b), `${b} supprimée`)
    for (const b of ['pas-fusion', 'sortie', 'main']) assert.ok(exists(s.repo, b), `${b} gardée`)
  }))

test('--branches : un nom hors forme ou qui imite un pseudo-ref n’est jamais recopié ni dans la commande ; seul son rang le désigne', () =>
  inBranchesRepo(s => {
    const bad = ['a;b', '-x', 'refs/heads/fusion-a', 'HEAD', 'ORIG_HEAD', 'x/MERGE_HEAD', 'tags/v1', 'heads/fusion-a', 'remotes/o/x', "x'; rm -rf ~; '", 'a b', 'é']
    const out = branches(s.repo, ...bad, 'fusion-a')
    assert.equal(out.status, 0, out.stdout + out.stderr)
    const lines = outLines(out)
    for (const [i] of bad.entries()) assert.ok(lines.includes(`GARDÉE : (nom hors forme, ${i + 1}e branche) (hors forme)`), `${i + 1}e branche\n${out.stdout}`)
    assert.equal(printed(out), `git -C '${s.repo}' branch -d -- 'fusion-a'`)
    for (const b of bad) if (b.length > 3) assert.ok(!out.stdout.includes(b), b)
  }))

test('--branches : sans branche supprimable, aucune commande ; la branche de travail hors forme ou absente, ou un dossier à apostrophe : ARRÊT (code 2), rien de supprimable', () => {
  inBranchesRepo(s => {
    const none = branches(s.repo, 'pas-fusion', 'sortie')
    assert.equal(none.status, 0)
    assert.equal(outLines(none)[0], 'BRANCHES : 0 supprimable(s), 2 gardée(s)')
    assert.equal(printed(none), undefined)
    assert.match(outLines(none).at(-1), /^suite : aucune branche n’est supprimable : ne supprime rien/)
    // HEAD détachée : aucune branche n'est supprimable, et le script le dit.
    git(s.repo, 'checkout', '-q', '--detach')
    const detached = branches(s.repo, 'fusion-a')
    assert.equal(detached.status, 2)
    assert.match(outLines(detached)[0], /^ARRÊT : la branche de travail de ce dossier est hors forme ou absente/)
    assert.equal(printed(detached), undefined)
    assert.equal(outLines(detached).at(-1), 'suite : ne supprime aucune branche ; dis la raison à la personne')
  })
  inBranchesRepo(s => {
    const out = branches(s.root, '--dossier', s.repo, 'fusion-a')
    assert.equal(out.status, 2)
    assert.match(outLines(out)[0], /^ARRÊT : le dossier de la mission porte une apostrophe/)
    assert.ok(!out.stdout.includes(s.repo))
    assert.equal(printed(out), undefined)
  }, "l'autre")
})

test('--branches --dossier : la vérification et la commande visent le dossier donné, quel que soit le dossier courant', () =>
  inBranchesRepo(s => {
    const out = branches(s.root, '--dossier', s.repo, 'fusion-a')
    assert.equal(out.status, 0, out.stdout + out.stderr)
    assert.equal(printed(out), `git -C '${s.repo}' branch -d -- 'fusion-a'`)
  }))

test('--branches : une branche que git refuse au moment de la commande reste, et la sortie la nomme ; les autres partent', () =>
  inBranchesRepo(s => {
    const out = branches(s.repo, 'fusion-a', 'fusion-b')
    assert.equal(printed(out), `git -C '${s.repo}' branch -d -- 'fusion-a' 'fusion-b'`)
    // Entre le verdict et la commande, un worktree sort fusion-b : git la refuse.
    git(s.repo, 'worktree', 'add', '-q', join(s.root, 'tard'), 'fusion-b')
    const run = spawnSync('sh', ['-c', printed(out)], { encoding: 'utf8' })
    assert.notEqual(run.status, 0)
    assert.match(run.stdout + run.stderr, /Deleted branch fusion-a/)
    assert.match(run.stderr, /error: .*'fusion-b'/)
    assert.ok(!exists(s.repo, 'fusion-a'))
    assert.ok(exists(s.repo, 'fusion-b'), 'la branche refusée reste')
  }))

/**
 * Dans le dépôt de `branchesRepo` : une branche de worker `worktree-groupe-r-A` de deux commits (r1.txt, r2.txt), puis
 * `main` qui avance (un commit à elle) et reprend ces commits par cherry-pick, donc sous d'autres hashes (comme après
 * le rebase de la branche de travail par une autre discussion). `pick` : les commits repris (indices 0 et 1).
 */
const rewrittenWorker = (repo, root, pick = [0, 1]) => {
  const b = 'worktree-groupe-r-A'
  const wt = join(root, 'wr')
  git(repo, 'worktree', 'add', '-q', '-b', b, wt, 'main')
  const commits = []
  for (const f of ['r1.txt', 'r2.txt']) {
    writeFileSync(join(wt, f), `${f}\n`)
    git(wt, 'add', f)
    git(wt, 'commit', '-q', '-m', `travail ${f}`)
    commits.push(git(wt, 'rev-parse', 'HEAD'))
  }
  git(repo, 'worktree', 'remove', wt)
  writeFileSync(join(repo, 'm.txt'), 'm\n')
  git(repo, 'add', 'm.txt')
  git(repo, 'commit', '-q', '-m', 'main avance')
  for (const i of pick) git(repo, 'cherry-pick', commits[i])
  return { b, commits }
}

test('--branches : une branche de worker dont chaque commit a son patch dans la branche de travail réécrite reste GARDÉE « contenue par équivalence », hors de la commande, sans -D ni --force', () =>
  inBranchesRepo(s => {
    const { b, commits } = rewrittenWorker(s.repo, s.root)
    // Sous d'autres hashes : le test d'ancêtre échoue bien.
    assert.ok(!git(s.repo, 'log', '--format=%H', 'main').split('\n').includes(commits[1]))
    const out = branches(s.repo, b, 'fusion-a')
    assert.equal(out.status, 0, out.stdout + out.stderr)
    assert.ok(outLines(out).includes(`GARDÉE : ${b} (contenue par équivalence : ses 2 commits ont leur patch dans main, réécrite depuis ; suppression forcée laissée à l’utilisateur)`), out.stdout)
    assert.equal(outLines(out)[0], 'BRANCHES : 1 supprimable(s), 1 gardée(s)')
    assert.equal(printed(out), `git -C '${s.repo}' branch -d -- 'fusion-a'`)
    // Ni -D ni --force en option hors de la ligne « suite », qui ne les nomme que pour les interdire (« jamais -D ni
    // --force ») ; le jeton d'option, pas la sous-chaîne : un chemin ou un nom de branche peut porter « -D ».
    for (const line of outLines(out).filter(l => !l.startsWith('suite : '))) assert.ok(!/(?:^|\s)(?:-D|--force|-f)(?=[\s']|$)/.test(line), line)
    assert.ok(!/branch\s+(-D|--force|-f\b)/.test(out.stdout), out.stdout)
    assert.match(outLines(out).at(-1), /jamais -D ni --force/)
    assert.ok(exists(s.repo, b))
  }))

const UNSURE = 'pas entièrement contenue dans main'

test('--branches : un commit sans patch équivalent dans la branche de travail : « pas entièrement contenue », comme avant', () =>
  inBranchesRepo(s => {
    const { b } = rewrittenWorker(s.repo, s.root, [0])
    const out = branches(s.repo, b)
    assert.ok(outLines(out).includes(`GARDÉE : ${b} (${UNSURE})`), out.stdout)
    assert.equal(printed(out), undefined)
  }))

// La fusion est écartée deux fois (la garde --merges, puis l'écart de taille, git cherry ne listant pas les fusions) :
// ce test fixe le verdict, pas laquelle des deux le rend.
test('--branches : un commit de fusion dans la branche du worker : « pas entièrement contenue », comme avant', () =>
  inBranchesRepo(s => {
    const { b } = rewrittenWorker(s.repo, s.root)
    const wt = join(s.root, 'wm')
    git(s.repo, 'worktree', 'add', '-q', wt, b)
    git(s.repo, 'branch', 'cote', 'fusion-a')
    git(s.repo, 'worktree', 'add', '-q', join(s.root, 'wc'), 'cote')
    writeFileSync(join(s.root, 'wc', 'c.txt'), 'c\n')
    git(join(s.root, 'wc'), 'add', 'c.txt')
    git(join(s.root, 'wc'), 'commit', '-q', '-m', 'côté')
    git(wt, 'merge', '-q', '--no-edit', '--no-ff', 'cote')
    git(s.repo, 'worktree', 'remove', wt)
    git(s.repo, 'worktree', 'remove', join(s.root, 'wc'))
    git(s.repo, 'cherry-pick', 'cote')
    const out = branches(s.repo, b)
    assert.ok(outLines(out).includes(`GARDÉE : ${b} (${UNSURE})`), out.stdout)
  }))

test('--branches : un commit vide dans la branche du worker, que git cherry apparie à un commit vide de main : « pas entièrement contenue »', () =>
  inBranchesRepo(s => {
    const { b } = rewrittenWorker(s.repo, s.root)
    const wt = join(s.root, 'wv')
    git(s.repo, 'worktree', 'add', '-q', wt, b)
    git(wt, 'commit', '-q', '--allow-empty', '-m', 'vide du worker')
    git(s.repo, 'worktree', 'remove', wt)
    git(s.repo, 'commit', '-q', '--allow-empty', '-m', 'vide de main')
    assert.match(git(s.repo, 'cherry', 'main', b), /^- /m)
    assert.ok(!/^\+ /m.test(git(s.repo, 'cherry', 'main', b)), 'git cherry les dit tous équivalents')
    const out = branches(s.repo, b)
    assert.ok(outLines(out).includes(`GARDÉE : ${b} (${UNSURE})`), out.stdout)
  }))

// Un objet du contenu manque : les commits restent lisibles, le test d'ancêtre passe, mais git cherry ne peut plus
// calculer les patchs. Sans ce manque, la branche serait « par équivalence ». Ici, pas d'ÉCHEC du script : BRANCHES.
test('--branches : git en échec sur la comparaison des patchs : la branche gardée « pas entièrement contenue », sans ÉCHEC', () =>
  inBranchesRepo(s => {
    const { b } = rewrittenWorker(s.repo, s.root)
    const blob = git(s.repo, 'rev-parse', `${b}:r2.txt`)
    rmSync(join(s.repo, '.git', 'objects', blob.slice(0, 2), blob.slice(2)))
    const out = branches(s.repo, b)
    assert.equal(out.status, 0, out.stdout + out.stderr)
    assert.ok(outLines(out).includes(`GARDÉE : ${b} (${UNSURE})`), out.stdout + out.stderr)
    assert.equal(printed(out), undefined)
  }))

test('--branches : un argument hors du mode ou mal formé, ou un dossier sans git : ÉCHEC (code 1), rien de supprimable', () =>
  inBranchesRepo(s => {
    for (const args of [[], ['--apres-arret', 'fusion-a'], ['--worktree', 'groupe-x', 'fusion-a'], ['--dossier'], ['--dossier', '', 'fusion-a'], ['--dossier', s.repo, '--dossier', s.repo, 'fusion-a'], ['--force', 'fusion-a']]) {
      const out = branches(s.repo, ...args)
      assert.equal(out.status, 1, `${JSON.stringify(args)} : ${out.stdout}`)
      assert.match(outLines(out)[0], /^ÉCHEC : .*rien n'est sûr : ne supprime aucune branche$/)
      assert.equal(printed(out), undefined)
      assert.equal(outLines(out).at(-1), 'suite : ne supprime aucune branche ; dis la raison à la personne')
    }
    // --branches ailleurs qu'en tête : ÉCHEC, jamais une fermeture de worker.
    const late = spawnSync(process.execPath, [SCRIPT, '--worktree', 'groupe-x', '--branches', 'fusion-a'], { cwd: s.repo, encoding: 'utf8' })
    assert.equal(late.status, 1)
    assert.match(outLines(late)[0], /^ÉCHEC : --branches doit venir en tête/)
    const nogit = branches(s.root, 'fusion-a')
    assert.equal(nogit.status, 1)
    assert.match(outLines(nogit)[0], /^ÉCHEC : git branch --show-current a échoué/)
  }))

test('--branches : les gardes recopiés du mod (forme d’une branche, pseudo-refs) et du dossier', () => {
  // Le filtre des pseudo-refs et des espaces de refs : le même texte que celui de branchFate (hooks/closing.ts).
  const lookalike = String.raw`/(?:^|\/)[A-Z_]*_HEAD$|^(?:heads|tags|remotes)\//`
  assert.ok(readFileSync(SCRIPT, 'utf8').includes(lookalike))
  assert.ok(CLOSING.includes(lookalike))
  for (const n of ['ORIG_HEAD', 'a/FETCH_HEAD', 'tags/x', 'heads/x', 'remotes/o/x']) assert.equal(isRefLookalike(n), true, n)
  for (const n of ['worktree-groupe-x-A', 'mes-tags/x', 'HEADS']) assert.equal(isRefLookalike(n), false, n)
  for (const d of ['/Users/m/proj', 'C:/proj', '/a b/c']) assert.equal(isQuotableDir(d), true, d)
  for (const d of ["/Users/m/l'autre", '/a\u2019b', '/a\nb', '/a\u2028b', '/a\u0085b', '', 42]) assert.equal(isQuotableDir(d), false, JSON.stringify(d))
  assert.throws(() => parseBranchArgs(['fusion-a', '--branches']), /--branches doit venir en tête/)
  assert.deepEqual(parseBranchArgs(['--branches', '--dossier', '/d', 'a', 'b']), { names: ['a', 'b'], dir: '/d' })
  assert.equal(branchesNextStep('ARRÊT', true), 'suite : ne supprime aucune branche ; dis la raison à la personne')
})

// Le dossier de la mission est un chemin du poste, que le script vérifie lui-même (git -C) avant de l'imprimer
// dans la commande : ce qu'il vérifie est ce que la commande vise, quel que soit le signe qu'il porte. Le corpus
// commun fixe donc ce qui passe, entrée par entrée : ce qui sortirait des apostrophes du shell, ce qui ouvre une
// ligne ou en retourne l'affichage, et ce qui n'est pas un texte sont refusés ; le reste n'a d'effet ni entre
// apostrophes ni sur la ligne (une remontée est déjà résolue avant le garde). Une entrée ajoutée au corpus et
// qui passerait fait échouer ce test : elle se range ici, avec sa raison, ou le garde se resserre.
test('--branches : le dossier de la mission passe le corpus hostile commun : seuls passent les signes sans effet entre apostrophes ni sur la ligne', () => {
  const passing = Object.entries(CORPUS).filter(([, token]) => isQuotableDir(`/Users/m/a${token}b`)).map(([name]) => name)
  assert.deepEqual(passing, [
    // Des points, des lettres, des crochets et des guillemets doubles : visibles, inertes entre apostrophes.
    'point médian U+00B7', 'point grec U+0387', 'point de césure U+2027', 'opérateur puce U+2219', 'opérateur point U+22C5', 'point katakana U+30FB', 'point katakana demi-chasse U+FF65',
    'lettre apostrophe U+02BC', 'guillemet', 'signe Kelvin U+212A', 'ligature fi U+FB01', 'chiffre pleine chasse U+FF11', 'lettre pleine chasse U+FF21', 'e accent aigu U+00E9',
    // Des invisibles : la commande imprimée vise le dossier même que le script a vérifié.
    'espace insécable U+00A0', 'espace sans chasse U+200B', 'liant sans chasse U+200D', 'indicateur d’ordre U+FEFF', 'trait d’union conditionnel U+00AD', 'marque de lettre arabe U+061C', 'séparateur de voyelle mongol U+180E', 'sélecteur de variante U+FE0F', 'sélecteur de variante U+E0100', 'étiquette U+E0041', 'point réservé du bloc des étiquettes U+E0000', 'invisible non assigné U+2065', 'sélecteur de variante mongol U+180B', 'fin d’étiquette U+E007F', 'remplissage hangûl U+3164',
    'chevrons mathématiques U+27E8 U+27E9', 'chevrons doubles U+27EA U+27EB', 'crochets lenticulaires U+3010 U+3011', 'crochets en écaille U+3014 U+3015', 'parenthèses blanches U+2985 U+2986',
    // Les signes du shell, inertes entre apostrophes ; une remontée, résolue avant le garde ; un chemin long.
    'espace', 'substitution', 'accent grave', 'point-virgule', 'esperluette', 'barre', 'joker', 'remontée', 'chaîne très longue',
  ])
  const breaking = Object.entries(LINE_BREAKERS).flatMap(([family, codes]) => codes.filter(code => isQuotableDir(`/a${ch(code)}b`)).map(code => `${family} : U+${code.toString(16)}`))
  assert.deepEqual(breaking, [])
  assert.deepEqual(Object.entries(NON_TEXT).filter(([, value]) => isQuotableDir(value)).map(([name]) => name), [])
})

test('--branches : un nom d’une autre casse que la branche est absent sous ce nom exact ; deux branches qui ne diffèrent que par la casse sont gardées toutes deux, et sur la branche de travail tout s’arrête', () =>
  inBranchesRepo(s => {
    const other = branches(s.repo, 'FUSION-A')
    assert.ok(outLines(other).includes('GARDÉE : FUSION-A (absente sous ce nom exact : déjà supprimée ?)'), other.stdout)
    assert.equal(printed(other), undefined)
    // fusion-a, tassée dans packed-refs, porte un commit absent de main ; FUSION-A, libre, pointe sur main. Sur un
    // disque qui ignore la casse, refs/heads/fusion-a se lirait FUSION-A : contenue à tort, puis effacée avec elle.
    git(s.repo, 'worktree', 'add', '-q', join(s.root, 'fa'), 'fusion-a')
    writeFileSync(join(s.root, 'fa', 'c.txt'), 'c\n')
    git(join(s.root, 'fa'), 'add', 'c.txt')
    git(join(s.root, 'fa'), 'commit', '-q', '-m', 'pas fusionné')
    git(s.repo, 'worktree', 'remove', join(s.root, 'fa'))
    git(s.repo, 'pack-refs', '--all')
    git(s.repo, 'update-ref', 'refs/heads/FUSION-A', git(s.repo, 'rev-parse', 'refs/heads/main'))
    const out = branches(s.repo, 'fusion-a', 'FUSION-A', 'fusion-b')
    assert.equal(out.status, 0, out.stdout + out.stderr)
    for (const b of ['fusion-a', 'FUSION-A']) assert.ok(outLines(out).includes(`GARDÉE : ${b} (une autre branche ne diffère de celle-ci que par la casse)`), out.stdout)
    assert.equal(printed(out), `git -C '${s.repo}' branch -d -- 'fusion-b'`)
    // Une autre branche à la casse près de la branche de travail : sa fusion se lirait ailleurs, rien n'est supprimable.
    git(s.repo, 'update-ref', 'refs/heads/MAIN', git(s.repo, 'rev-parse', 'refs/heads/main'))
    const work = branches(s.repo, 'fusion-b')
    assert.equal(work.status, 2)
    assert.match(outLines(work)[0], /^ARRÊT : une autre branche ne diffère de la branche de travail main que par la casse/)
    assert.equal(printed(work), undefined)
  }))

test('--branches : le rang d’un nom hors forme est celui de son argument, doublons compris', () =>
  inBranchesRepo(s => {
    const out = branches(s.repo, 'fusion-a', 'fusion-a', 'a;b')
    assert.ok(outLines(out).includes('GARDÉE : (nom hors forme, 3e branche) (hors forme)'), out.stdout)
  }))

test('--branches : un nom n’entre dans la commande que s’il passe la forme d’une branche et n’imite aucun pseudo-ref : le corpus hostile commun le fait refuser', () => {
  const enters = name => isSafeBranch(name) && !isRefLookalike(name)
  assert.equal(enters('worktree-groupe-x-A'), true)
  assert.deepEqual(Object.entries(CORPUS).filter(([, token]) => enters(`worktree-${token}-A`)).map(([name]) => name), [])
  assert.deepEqual(Object.entries(NON_TEXT).filter(([, value]) => enters(value)).map(([name]) => name), [])
})

test('--branches : la casse se replie comme sur le disque : « ſ » (s long) vaut « s », et la collision garde la branche', () =>
  inBranchesRepo(s => {
    // fusion-a tassée, pas fusionnée ; fuſion-a, libre, sur main : un disque qui replie ſ en s les confondrait.
    git(s.repo, 'worktree', 'add', '-q', join(s.root, 'fa'), 'fusion-a')
    writeFileSync(join(s.root, 'fa', 'c.txt'), 'c\n')
    git(join(s.root, 'fa'), 'add', 'c.txt')
    git(join(s.root, 'fa'), 'commit', '-q', '-m', 'pas fusionné')
    git(s.repo, 'worktree', 'remove', join(s.root, 'fa'))
    git(s.repo, 'pack-refs', '--all')
    git(s.repo, 'update-ref', `refs/heads/fu${ch(0x17f)}ion-a`, git(s.repo, 'rev-parse', 'refs/heads/main'))
    const out = branches(s.repo, 'fusion-a', 'fusion-b')
    assert.equal(out.status, 0, out.stdout + out.stderr)
    assert.ok(outLines(out).includes('GARDÉE : fusion-a (une autre branche ne diffère de celle-ci que par la casse)'), out.stdout)
    assert.equal(printed(out), `git -C '${s.repo}' branch -d -- 'fusion-b'`)
  }))
