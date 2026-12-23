// Le script de fusion d'un groupe (scripts/fusion-groupe.mjs) : la consigne du manager (`mergeMovedText` de
// hooks/closing.ts) le cite pour chaque fusion d'un groupe rendu. Ces tests le lancent pour de vrai, dans un
// dépôt git temporaire avec un worktree de groupe, un hook pre-merge-commit réglable et un faux `claude agents --json`
// (FLOW_BOARD_CLAUDE).
// Invariant : le script ne fait avancer la branche de travail que par une avance rapide vers la branche d'un worktree de
// groupe listé sous .claude/worktrees/ ; il ne laisse jamais une fusion ni un rebase en cours dans le clone principal, ne
// rebase, ne force, ne réinitialise et ne supprime rien, ne saute jamais un hook ; un refus, un conflit ou un hook en
// échec l'arrête, le dit, et laisse la branche de travail où elle était.

import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { exitCode, isRulesFile, parseArgs, porcelainEntries, shownPath } from '../scripts/fusion-groupe.mjs'

const SCRIPT = fileURLToPath(new URL('../scripts/fusion-groupe.mjs', import.meta.url))
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const NAME = 'groupe-essai-a'

/**
 * Un dépôt (branche de travail `main`) avec un worktree de groupe sous .claude/worktrees/<NAME>, sur la branche
 * `worktree-<NAME>`, un commit à lui (b.txt) ; un hook pre-merge-commit qui échoue quand le fichier `hook-ko` existe à
 * la racine du dossier temporaire, et qui, quand `hook-commit` existe, fait commiter `main` dans le clone principal
 * (une autre discussion pendant la suite), quand `hook-switch` existe, y sort une autre branche, quand `hook-rewrite` existe, y réécrit le dernier commit ; un faux claude dont
 * la sortie se règle par `agents(…)`.
 */
const setup = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'fusion-')))
  const repo = join(root, 'depot')
  mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.name', 'essai')
  git(repo, 'config', 'user.email', 'essai@localhost')
  git(repo, 'config', 'commit.gpgsign', 'false')
  writeFileSync(join(repo, '.gitignore'), '.claude/\nsecret.env\n')
  writeFileSync(join(repo, 'a.txt'), 'a\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'base')
  const hooks = join(root, 'hooks')
  mkdirSync(hooks)
  writeFileSync(join(hooks, 'pre-merge-commit'), `#!/bin/sh\necho "hook : la suite tourne"\nif [ -f '${root}/hook-commit' ]; then env -u GIT_DIR -u GIT_INDEX_FILE -u GIT_WORK_TREE git -C '${repo}' commit -q --allow-empty -m 'autre discussion'; fi\nif [ -f '${root}/hook-switch' ]; then env -u GIT_DIR -u GIT_INDEX_FILE -u GIT_WORK_TREE git -C '${repo}' switch -q -c autre; fi\nif [ -f '${root}/hook-rewrite' ]; then env -u GIT_DIR -u GIT_INDEX_FILE -u GIT_WORK_TREE git -C '${repo}' commit -q --amend -m 'réécrit'; fi\nif [ -f '${root}/hook-ko' ]; then echo "hook : ÉCHEC des tests" >&2; exit 1; fi\nexit 0\n`)
  chmodSync(join(hooks, 'pre-merge-commit'), 0o755)
  git(repo, 'config', 'core.hooksPath', hooks)
  const wt = join(repo, '.claude', 'worktrees', NAME)
  git(repo, 'worktree', 'add', '-q', '-b', `worktree-${NAME}`, wt)
  writeFileSync(join(wt, 'b.txt'), 'b\n')
  git(wt, 'add', 'b.txt')
  git(wt, 'commit', '-q', '-m', 'travail du groupe')
  const bin = join(root, 'claude')
  // `agents-next.json` : la liste que la lecture suivante rend (une session qui passe au repos).
  writeFileSync(bin, `#!/bin/sh\n[ -f '${root}/agents.json' ] || exit 7\ncat '${root}/agents.json'\nif [ -f '${root}/agents-next.json' ]; then mv '${root}/agents-next.json' '${root}/agents.json'; fi\n`)
  chmodSync(bin, 0o755)
  const agents = list => writeFileSync(join(root, 'agents.json'), JSON.stringify(list))
  agents([])
  return { root, repo, wt, bin, agents }
}

const within = fn => {
  const s = setup()
  try {
    fn(s)
  } finally {
    rmSync(s.root, { recursive: true, force: true })
  }
}

const run = (s, { cwd = s.repo, args = ['--worktree', NAME, '--travail', 'main'], restMs = '0' } = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env: { ...process.env, FLOW_BOARD_CLAUDE: s.bin, FLOW_BOARD_ATTENTE_REPOS_MS: restMs } })
const last = out => out.stdout.trimEnd().split('\n').at(-1)
const tip = (cwd, ref) => git(cwd, 'rev-parse', ref)

/** main fait un commit à lui dans le clone principal (la branche de travail a bougé depuis le départ du groupe). */
const moveMain = (s, file = 'c.txt', text = 'c\n') => {
  writeFileSync(join(s.repo, file), text)
  git(s.repo, 'add', file)
  git(s.repo, 'commit', '-q', '-m', `main : ${file}`)
}

/** Rien n'a bougé dans le clone principal : main où il était, aucune fusion en cours, arbre propre. */
const untouched = (s, main) => {
  assert.equal(tip(s.repo, 'refs/heads/main'), main)
  assert.equal(existsSync(join(s.repo, '.git', 'MERGE_HEAD')), false, 'aucune fusion en cours dans le clone principal')
  assert.equal(git(s.repo, 'status', '--porcelain', '--untracked-files=no'), '')
}

test('avance rapide directe : FUSIONNÉ (code 0), main sur la tête du groupe, aucune fusion dans le worktree', () =>
  within(s => {
    const out = run(s)
    assert.equal(out.status, 0, out.stdout + out.stderr)
    assert.equal(last(out), 'FUSIONNÉ')
    assert.equal(tip(s.repo, 'refs/heads/main'), tip(s.repo, `refs/heads/worktree-${NAME}`))
    assert.doesNotMatch(out.stdout, /hook : la suite tourne/)
    assert.equal(existsSync(join(s.repo, 'b.txt')), true)
  }))

test('main a avancé : la fusion se fait dans le worktree du groupe (hook passé, sortie imprimée), puis l’avance rapide : FUSIONNÉ', () =>
  within(s => {
    moveMain(s)
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 0, out.stdout + out.stderr)
    assert.equal(last(out), 'FUSIONNÉ')
    assert.match(out.stdout, /hook : la suite tourne/)
    assert.match(out.stdout, /son hook pre-merge-commit passé/)
    const group = tip(s.repo, `refs/heads/worktree-${NAME}`)
    assert.equal(tip(s.repo, 'refs/heads/main'), group)
    // La tête du groupe est un commit de fusion dont un parent est l'ancien main.
    assert.ok(git(s.repo, 'rev-list', '--parents', '-n', '1', group).split(' ').includes(before))
    untouched(s, group)
  }))

test('un conflit : ARRÊT (code 2), la fusion reste en cours dans le worktree seul, main intact ; relancé, il le voit et nomme les deux gestes', () =>
  within(s => {
    moveMain(s, 'b.txt', 'autre b\n')
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : la fusion de main dans le worktree du groupe bute sur un conflit \(b\.txt\)/)
    assert.match(last(out), /git merge --abort pour repartir de zéro, ou résous les conflits puis git commit --no-edit \(le hook repasse\) ; puis relance ce script/)
    untouched(s, before)
    assert.equal(existsSync(git(s.wt, 'rev-parse', '--absolute-git-dir') + '/MERGE_HEAD'), true, 'la fusion reste en cours dans le worktree')
    const again = run(s)
    assert.equal(again.status, 2, again.stdout)
    assert.match(last(again), /^ARRÊT : une fusion est en cours dans le worktree du groupe .*git merge --abort/)
    untouched(s, before)
  }))

test('le hook en échec : ÉCHEC (code 1), sa sortie imprimée entière, main intact, rien fusionné', () =>
  within(s => {
    moveMain(s)
    writeFileSync(join(s.root, 'hook-ko'), '')
    const before = tip(s.repo, 'refs/heads/main')
    const groupBefore = tip(s.repo, `refs/heads/worktree-${NAME}`)
    const out = run(s)
    assert.equal(out.status, 1, out.stdout)
    assert.match(out.stdout, /hook : la suite tourne/)
    assert.match(out.stdout, /hook : ÉCHEC des tests/)
    assert.match(last(out), /^ÉCHEC : la fusion de main dans le worktree du groupe a échoué au hook ou sur un verrou \(sa sortie ci-dessus le dit : « cannot lock ref » est un verrou\) ; elle y reste préparée, et main n’a pas bougé : .*git merge --abort, puis : un verrou \(« cannot lock ref »[^)]*\) se relance par ce script, une fois le verrou libre ; une suite tuée faute de mémoire \(code 137, « out of memory »\) se relance par ce script.*un refus de la file d’attente des suites \(« pas de tour en 60 min »\) ou une suite arrêtée par un signal \(« arrêt demandé »\) est une attente, pas un défaut : relance ce script une fois, et dis-le à la personne au second refus ; un échec vrai.*jamais dans le commit de fusion/)
    untouched(s, before)
    assert.equal(tip(s.repo, `refs/heads/worktree-${NAME}`), groupBefore, 'la branche du groupe n’a pas de commit de fusion')
    // La fusion reste préparée dans le worktree, jamais dans le clone principal ; relancé, le script le voit et s'arrête.
    assert.equal(existsSync(git(s.wt, 'rev-parse', '--absolute-git-dir') + '/MERGE_HEAD'), true)
    const again = run(s)
    assert.equal(again.status, 2, again.stdout)
    assert.match(last(again), /^ARRÊT : une fusion est en cours dans le worktree du groupe/)
    untouched(s, before)
  }))

test('déjà fusionné, la branche de travail avancée depuis (une série de décisions commitée après la fusion) : FUSIONNÉ, sans aucun geste', () =>
  within(s => {
    assert.equal(run(s).status, 0)
    moveMain(s)
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 0, out.stdout)
    assert.equal(last(out), 'FUSIONNÉ')
    assert.match(out.stdout, /est déjà entièrement dans main : rien à fusionner, aucun geste/)
    assert.doesNotMatch(out.stdout, /\$ git merge/)
    assert.equal(tip(s.repo, 'refs/heads/main'), before)
  }))

test('une fusion déjà en cours dans le clone principal : ARRÊT avant tout geste', () =>
  within(s => {
    // Une fusion en conflit laissée dans le clone principal par une autre discussion.
    git(s.repo, 'checkout', '-q', '-b', 'autre')
    writeFileSync(join(s.repo, 'a.txt'), 'autre a\n')
    git(s.repo, 'commit', '-q', '-am', 'autre')
    git(s.repo, 'checkout', '-q', 'main')
    writeFileSync(join(s.repo, 'a.txt'), 'main a\n')
    git(s.repo, 'commit', '-q', '-am', 'main a')
    spawnSync('git', ['merge', 'autre'], { cwd: s.repo })
    assert.equal(existsSync(join(s.repo, '.git', 'MERGE_HEAD')), true)
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : une opération est en cours dans le clone principal \(MERGE_HEAD\)/)
    assert.equal(tip(s.repo, 'refs/heads/main'), before)
  }))

test('un worktree hors forme, absent de git worktree list, hors de .claude/worktrees/, ou un lancement hors du clone principal : ARRÊT ou ÉCHEC, rien ne bouge', () =>
  within(s => {
    const before = tip(s.repo, 'refs/heads/main')
    for (const bad of ['../x', '-x', 'a b', 'x.lock', ''])
      assert.equal(run(s, { args: ['--worktree', bad, '--travail', 'main'] }).status, 1, JSON.stringify(bad))
    assert.equal(run(s, { args: ['--worktree', NAME, '--travail', 'refs/heads/main'] }).status, 1)
    let out = run(s, { args: ['--worktree', 'groupe-absent', '--travail', 'main'] })
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : aucun worktree de git worktree list à /)
    // Un worktree hors de .claude/worktrees/ portant le même nom n'est pas pris.
    git(s.repo, 'worktree', 'add', '-q', '-b', 'ailleurs', join(s.root, NAME))
    out = run(s, { args: ['--worktree', NAME, '--travail', 'main'] })
    assert.equal(out.status, 0, out.stdout)
    // Lancé depuis le worktree du groupe : ARRÊT.
    out = run(s, { cwd: s.wt })
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : lance ce script depuis le clone principal/)
    // Une autre branche de travail attendue que celle sortie : ARRÊT.
    out = run(s, { args: ['--worktree', NAME, '--travail', 'dev'] })
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : le clone principal a main sortie, pas la branche de travail attendue dev/)
    // Rien n'a bougé par ces lancements refusés (le seul à fusionner est celui du worktree hors de .claude/worktrees/, plus haut).
    assert.equal(tip(s.repo, 'refs/heads/main'), tip(s.repo, `refs/heads/worktree-${NAME}`))
    assert.notEqual(before, tip(s.repo, 'refs/heads/main'))
  }))

test('l’avance rapide encore refusée au second essai (main a de nouveau bougé pendant le hook) : ÉCHEC, main ne porte pas la fusion', () =>
  within(s => {
    moveMain(s)
    writeFileSync(join(s.root, 'hook-commit'), '')
    const out = run(s)
    assert.equal(out.status, 1, out.stdout)
    assert.match(last(out), /^ÉCHEC : l’avance rapide a encore été refusée après la fusion dans le worktree du groupe/)
    const group = tip(s.repo, `refs/heads/worktree-${NAME}`)
    assert.equal(git(s.repo, 'log', '-1', '--format=%s', 'refs/heads/main'), 'autre discussion')
    assert.equal(spawnSync('git', ['merge-base', '--is-ancestor', group, 'refs/heads/main'], { cwd: s.repo }).status, 1)
    untouched(s, tip(s.repo, 'refs/heads/main'))
  }))

test('une session au travail dans le worktree, ou la liste des sessions illisible : ARRÊT avant tout geste ; une session au repos ne retient rien', () =>
  within(s => {
    const before = tip(s.repo, 'refs/heads/main')
    s.agents([{ id: 'abc12345', cwd: s.wt, name: 'M > Groupe A', status: 'busy', state: 'working' }])
    let out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : une session travaille encore dans le worktree du groupe \("M > Groupe A"\)/)
    rmSync(join(s.root, 'agents.json'))
    out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : claude agents --json a échoué/)
    writeFileSync(join(s.root, 'agents.json'), 'pas du json')
    assert.match(last(run(s)), /^ARRÊT : claude agents --json : sortie illisible/)
    assert.equal(tip(s.repo, 'refs/heads/main'), before)
    s.agents([{ id: 'abc12345', cwd: s.wt, status: 'idle', state: 'done' }])
    assert.equal(run(s).status, 0)
  }))

test('un worker qui finit son tour au moment de la fusion : la liste se relit, et la fusion passe dès qu’il est au repos', () =>
  within(s => {
    s.agents([{ id: 'abc12345', cwd: s.wt, name: 'M > Groupe A', status: 'busy', state: 'working' }])
    writeFileSync(join(s.root, 'agents-next.json'), JSON.stringify([{ id: 'abc12345', cwd: s.wt, status: 'idle', state: 'done' }]))
    const out = run(s, { restMs: '5000' })
    assert.equal(out.status, 0, out.stdout)
    assert.match(last(out), /^FUSIONNÉ/)
  }))

test('l’arbre du worktree pas propre, ou la branche de travail réécrite : ARRÊT, rien fusionné', () =>
  within(s => {
    moveMain(s)
    const before = tip(s.repo, 'refs/heads/main')
    writeFileSync(join(s.wt, 'brouillon.txt'), 'x\n')
    let out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : l’arbre du worktree du groupe porte des fichiers modifiés ou non suivis : brouillon\.txt/)
    rmSync(join(s.wt, 'brouillon.txt'))
    // main reprend le commit du groupe sous un autre hash (un rebase ou un cherry-pick) : réécrite, ARRÊT.
    git(s.repo, 'cherry-pick', `refs/heads/worktree-${NAME}`)
    const picked = tip(s.repo, 'refs/heads/main')
    out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : main semble réécrite depuis le départ du groupe/)
    untouched(s, picked)
    assert.notEqual(picked, before)
  }))

test('la branche de travail réécrite par un écrasement de ses commits (aucun patch identique, aucune fusion) : ARRÊT par son reflog, rien fusionné', () =>
  within(s => {
    // Le groupe part de main après deux commits X et Y ; main les écrase ensuite en un seul Z, puis avance.
    const groupBase = tip(s.repo, 'refs/heads/main')
    git(s.wt, 'checkout', '-q', '-B', `worktree-${NAME}`, groupBase)
    moveMain(s, 'x.txt', 'x\n')
    moveMain(s, 'y.txt', 'y\n')
    git(s.wt, 'merge', '-q', '--ff-only', 'refs/heads/main')
    writeFileSync(join(s.wt, 'g.txt'), 'g\n')
    git(s.wt, 'add', 'g.txt')
    git(s.wt, 'commit', '-q', '-m', 'travail du groupe')
    git(s.repo, 'reset', '-q', '--soft', groupBase)
    git(s.repo, 'commit', '-q', '-m', 'Z : x et y écrasés')
    moveMain(s, 'o.txt', 'o\n')
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : main semble réécrite depuis le départ du groupe \(un commit du groupe a été dans main \(son reflog\) et n’y est plus\).* ce script ne rebase jamais/)
    assert.match(last(out), /— bilan : fait : rien \(aucune fusion commitée\) ; pas fait : la fusion et l’avance rapide ; main n’a pas bougé \(relu\)$/)
    untouched(s, before)
    assert.doesNotMatch(out.stdout, /hook : la suite tourne/)
  }))

test('sans hook pre-merge-commit (absent ou pas exécutable), ARRÊT après la fusion du worktree, sans avance rapide ; relancé, la seule avance rapide', () =>
  within(s => {
    moveMain(s)
    git(s.repo, 'config', '--unset', 'core.hooksPath')
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : main amenée dans worktree-groupe-essai-a par une fusion dans son worktree, sans hook pre-merge-commit : aucune suite n’a tourné sur l’arbre fusionné ; lance la suite complète du projet dans le worktree du groupe .* puis relance ce script, qui fera la seule avance rapide/)
    assert.match(last(out), /— bilan : fait : la fusion de main dans le worktree du groupe, commitée sur sa branche ; pas fait : l’avance rapide ; main n’a pas bougé \(relu\)$/)
    untouched(s, before)
    // La suite passée, le script relancé fait la seule avance rapide.
    const again = run(s)
    assert.equal(again.status, 0, again.stdout)
    assert.match(again.stdout, /la branche de travail main a avancé jusqu’à worktree-groupe-essai-a, en avance rapide/)
  }))

test('un hook pre-merge-commit présent mais pas exécutable, que git ignore : ARRÊT comme sans hook', () =>
  within(s => {
    moveMain(s)
    chmodSync(join(s.root, 'hooks', 'pre-merge-commit'), 0o644)
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : main amenée dans worktree-groupe-essai-a par une fusion dans son worktree, sans hook pre-merge-commit/)
    untouched(s, before)
  }))

test('des changements indexés que la fusion n’apporterait pas (un commit coupé du worker) : ARRÊT d’un arbre pas propre, jamais git reset --merge', () =>
  within(s => {
    writeFileSync(join(s.wt, 'b.txt'), 'correctif du worker\n')
    git(s.wt, 'add', 'b.txt')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : l’arbre du worktree du groupe porte des fichiers modifiés ou non suivis : b\.txt/)
    assert.doesNotMatch(out.stdout, /reset --merge/)
  }))

test('une autre branche sortie dans le clone principal pendant le hook : la seconde avance rapide n’est pas lancée, ARRÊT, aucune branche avancée', () =>
  within(s => {
    moveMain(s)
    writeFileSync(join(s.root, 'hook-switch'), '')
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : le clone principal a maintenant "autre" sortie, plus main .* aucune avance rapide n’est lancée/)
    assert.equal(tip(s.repo, 'refs/heads/main'), before)
    assert.equal(tip(s.repo, 'refs/heads/autre'), before, 'la branche sortie par l’autre discussion n’a pas avancé')
    assert.equal((out.stdout.match(/\$ git -c advice\.diverging=false merge --ff-only/g) ?? []).length, 1, 'une seule avance rapide lancée')
  }))

test('une fusion coupée pendant son hook (changements indexés seulement, sans MERGE_HEAD) : ARRÊT qui le dit, sans geste', () =>
  within(s => {
    // L'état que laisse une fusion tuée pendant pre-merge-commit : les fichiers que main apporte, indexés, sans fusion notée.
    moveMain(s)
    writeFileSync(join(s.wt, 'c.txt'), 'c\n')
    git(s.wt, 'add', 'c.txt')
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout)
    assert.match(last(out), /^ARRÊT : l’arbre du worktree du groupe ne porte que des changements indexés \(c\.txt\), sans fusion notée : sans doute une fusion coupée pendant son hook .*git reset --merge dans ce worktree/)
    assert.equal(tip(s.repo, 'refs/heads/main'), before)
    assert.equal(git(s.wt, 'status', '--porcelain'), 'A  c.txt', 'rien n’est défait')
  }))

/** Le groupe commite `files` (chemin → texte) dans son worktree. */
const groupWrites = (s, files) => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(s.wt, file)), { recursive: true })
    writeFileSync(join(s.wt, file), text)
    git(s.wt, 'add', '--', file)
  }
  git(s.wt, 'commit', '-q', '-m', 'règles du groupe')
}
const SEEN = ['--worktree', NAME, '--travail', 'main', '--regles-vues']

for (const file of ['CLAUDE.md', 'docs/CLAUDE.md', 'config/rules/x.md', 'config/CLAUDE.personal.md', 'plugins/flow-board/reference/regles-mission.md'])
  test(`le groupe change ${file} : RELECTURE (code 3) avant tout geste, le fichier et les deux gestes nommés ; avec --regles-vues, fusionné, le fichier redit`, () =>
    within(s => {
      groupWrites(s, { [file]: 'règle\n' })
      // La branche de travail a bougé : sans l'arrêt, la fusion se ferait dans le worktree du groupe.
      moveMain(s)
      const before = tip(s.repo, 'refs/heads/main')
      const group = tip(s.repo, `refs/heads/worktree-${NAME}`)
      const out = run(s)
      assert.equal(out.status, 3, out.stdout + out.stderr)
      assert.ok(last(out).startsWith(`RELECTURE : le groupe change des fichiers chargés dans toutes les sessions, ou les règles d’une mission (${file}) : `), last(out))
      assert.match(last(out), /case « Relecture après la fusion » cochée, déclare « Réglage : Relecture après la fusion : <fichier> » au tableau de bord/)
      assert.match(last(out), /sinon, fais relire à la personne chaque phrase ajoutée ou retirée .* puis relance la même commande avec --regles-vues — bilan : fait : rien \(aucune fusion commitée\) ; pas fait : la fusion et l’avance rapide ; main n’a pas bougé \(relu\)$/)
      assert.doesNotMatch(out.stdout, /\$ git /, 'aucun geste git lancé')
      untouched(s, before)
      assert.equal(tip(s.repo, `refs/heads/worktree-${NAME}`), group, 'aucune fusion dans le worktree du groupe')
      const seen = run(s, { args: SEEN })
      assert.equal(seen.status, 0, seen.stdout + seen.stderr)
      assert.equal(last(seen), 'FUSIONNÉ')
      assert.equal(seen.stdout.split('\n').filter(l => l === `fichiers à relire, geste dit fait (--regles-vues) : ${file}`).length, 1)
      assert.equal(readFileSync(join(s.repo, file), 'utf8'), 'règle\n')
      // Déjà fusionné : plus rien à retenir, avec ou sans l'option.
      assert.equal(last(run(s)), 'FUSIONNÉ')
    }))

test('un CLAUDE.md supprimé ou renommé par le groupe : RELECTURE', () =>
  within(s => {
    writeFileSync(join(s.repo, 'CLAUDE.md'), 'règle\n')
    git(s.repo, 'add', 'CLAUDE.md')
    git(s.repo, 'commit', '-q', '-m', 'règles')
    git(s.wt, 'merge', '-q', '--no-edit', 'main')
    git(s.wt, 'mv', 'CLAUDE.md', 'notes.md')
    git(s.wt, 'commit', '-q', '-m', 'renommé')
    const out = run(s)
    assert.equal(out.status, 3, out.stdout)
    assert.match(last(out), /^RELECTURE : .*\(CLAUDE\.md\)/)
  }))

test('la fusion du worktree amène le changement du groupe dans une règle renommée par la branche de travail : RELECTURE avant l’avance rapide ; relancé avec --regles-vues, la seule avance rapide', () =>
  within(s => {
    // Le groupe change un fichier ordinaire, que la branche de travail range entre-temps sous config/rules/.
    const lines = Array.from({ length: 20 }, (_, i) => `ligne ${i}`)
    moveMain(s, 'consignes.md', `${lines.join('\n')}\n`)
    git(s.wt, 'merge', '-q', '--no-edit', 'main')
    groupWrites(s, { 'consignes.md': `${lines.join('\n')}\nphrase du groupe\n` })
    mkdirSync(join(s.repo, 'config', 'rules'), { recursive: true })
    git(s.repo, 'mv', 'consignes.md', 'config/rules/consignes.md')
    git(s.repo, 'commit', '-q', '-m', 'rangé')
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 3, out.stdout + out.stderr)
    assert.match(last(out), /^RELECTURE : .*\(config\/rules\/consignes\.md\).* — bilan : fait : la fusion de main dans le worktree du groupe, commitée sur sa branche ; pas fait : l’avance rapide ; main n’a pas bougé \(relu\)$/)
    untouched(s, before)
    const seen = run(s, { args: SEEN })
    assert.equal(seen.status, 0, seen.stdout + seen.stderr)
    assert.match(seen.stdout, /geste dit fait \(--regles-vues\) : config\/rules\/consignes\.md/)
    assert.match(readFileSync(join(s.repo, 'config', 'rules', 'consignes.md'), 'utf8'), /phrase du groupe/)
  }))

/** Le groupe change CLAUDE.md et un fichier ordinaire, que la branche de travail range entre-temps sous config/rules/. */
const renamedRule = s => {
  const lines = Array.from({ length: 20 }, (_, i) => `ligne ${i}`)
  moveMain(s, 'consignes.md', `${lines.join('\n')}\n`)
  git(s.wt, 'merge', '-q', '--no-edit', 'main')
  groupWrites(s, { 'CLAUDE.md': 'règle\n', 'consignes.md': `${lines.join('\n')}\nphrase du groupe\n` })
  mkdirSync(join(s.repo, 'config', 'rules'), { recursive: true })
  git(s.repo, 'mv', 'consignes.md', 'config/rules/consignes.md')
  git(s.repo, 'commit', '-q', '-m', 'rangé')
}

test('--regles-vues ne couvre que les fichiers du premier jugement : une règle que la fusion du worktree fait apparaître arrête encore, elle seule nommée', () =>
  within(s => {
    renamedRule(s)
    const before = tip(s.repo, 'refs/heads/main')
    assert.match(last(run(s)), /^RELECTURE : .*mission \(CLAUDE\.md\) : /)
    const out = run(s, { args: SEEN })
    assert.equal(out.status, 3, out.stdout + out.stderr)
    assert.match(last(out), /^RELECTURE : .*mission \(config\/rules\/consignes\.md\) : .* — bilan : fait : la fusion de main dans le worktree/)
    untouched(s, before)
    const again = run(s, { args: SEEN })
    assert.equal(last(again), 'FUSIONNÉ', again.stdout + again.stderr)
    assert.match(again.stdout, /geste dit fait \(--regles-vues\) : CLAUDE\.md, config\/rules\/consignes\.md/)
  }))

test('sans hook, l’ARRÊT après la fusion du worktree nomme la règle qu’elle fait apparaître, et le bilan rappelle l’option à redonner', () =>
  within(s => {
    renamedRule(s)
    git(s.repo, 'config', '--unset', 'core.hooksPath')
    const out = run(s, { args: SEEN })
    assert.equal(out.status, 2, out.stdout + out.stderr)
    assert.match(last(out), /^ARRÊT : .*sans hook pre-merge-commit.*que ce script n’avait pas nommés \(config\/rules\/consignes\.md\)/)
    assert.match(last(out), /main n’a pas bougé \(relu\) ; une relance ne redonne --regles-vues que si la branche du groupe n’a pas changé depuis .* : sinon relance sans elle, le script nomme les fichiers à relire$/)
    // Relancé sans l'option, comme il le dit : la règle est nommée avec l'autre.
    assert.match(last(run(s)), /^RELECTURE : .*mission \(CLAUDE\.md, config\/rules\/consignes\.md\) : /)
    assert.equal(last(run(s, { args: SEEN })), 'FUSIONNÉ')
  }))

test('un conflit : l’ARRÊT nomme la règle que la fusion fait apparaître, et dit de relancer sans l’option', () =>
  within(s => {
    renamedRule(s)
    moveMain(s, 'b.txt', 'autre b\n')
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s, { args: SEEN })
    assert.equal(out.status, 2, out.stdout + out.stderr)
    assert.match(last(out), /^ARRÊT : .*bute sur un conflit \(b\.txt\).*que ce script n’avait pas nommés \(config\/rules\/consignes\.md\) : relance sans --regles-vues/)
    untouched(s, before)
    // Résolu et commité par la session, puis relancé sans l'option : les deux règles sont nommées.
    writeFileSync(join(s.wt, 'b.txt'), 'résolu\n')
    git(s.wt, 'add', 'b.txt')
    git(s.wt, 'commit', '-q', '--no-edit')
    assert.match(last(run(s)), /^RELECTURE : .*mission \(CLAUDE\.md, config\/rules\/consignes\.md\) : /)
    untouched(s, before)
  }))

test('la branche de travail réécrite pendant le hook : ARRÊT, jamais RELECTURE sur la règle d’une autre mission', () =>
  within(s => {
    moveMain(s, 'CLAUDE.md', 'règle d’une autre mission\n')
    writeFileSync(join(s.root, 'hook-rewrite'), '')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout + out.stderr)
    assert.match(last(out), /^ARRÊT : main semble réécrite depuis le départ du groupe/)
    assert.doesNotMatch(out.stdout, /à relire/)
  }))

test('la branche de travail réécrite après le départ du groupe : ARRÊT, jamais RELECTURE sur la règle d’une autre mission', () =>
  within(s => {
    const start = tip(s.repo, 'refs/heads/main')
    moveMain(s, 'CLAUDE.md', 'règle d’une autre mission\n')
    git(s.wt, 'merge', '-q', '--no-edit', 'main')
    groupWrites(s, { 'd.txt': 'd\n' })
    git(s.repo, 'reset', '-q', '--soft', start)
    git(s.repo, 'commit', '-q', '-m', 'réécrit')
    const before = tip(s.repo, 'refs/heads/main')
    const out = run(s)
    assert.equal(out.status, 2, out.stdout + out.stderr)
    assert.match(last(out), /^ARRÊT : main semble réécrite depuis le départ du groupe/)
    assert.doesNotMatch(out.stdout, /à relire/)
    untouched(s, before)
  }))

test('une règle changée sur la seule branche de travail n’arrête pas un groupe qui n’y touche pas ; sans tel fichier, --regles-vues ne change rien', () =>
  within(s => {
    moveMain(s, 'CLAUDE.md', 'règle d’une autre mission\n')
    const out = run(s)
    assert.equal(out.status, 0, out.stdout + out.stderr)
    assert.equal(last(out), 'FUSIONNÉ')
    groupWrites(s, { 'd.txt': 'd\n' })
    const seen = run(s, { args: SEEN })
    assert.equal(seen.status, 0, seen.stdout + seen.stderr)
    assert.doesNotMatch(out.stdout + seen.stdout, /à relire/)
  }))

test('l’option ne lève que cet arrêt : une session au travail arrête encore, et un conflit aussi', () =>
  within(s => {
    groupWrites(s, { 'CLAUDE.md': 'du groupe\n' })
    s.agents([{ id: 'abc12345', cwd: s.wt, name: 'M > Groupe A', status: 'busy', state: 'working' }])
    assert.match(last(run(s, { args: SEEN })), /^ARRÊT : une session travaille encore/)
    s.agents([])
    moveMain(s, 'CLAUDE.md', 'de main\n')
    const before = tip(s.repo, 'refs/heads/main')
    assert.match(last(run(s, { args: SEEN })), /^ARRÊT : la fusion de main dans le worktree du groupe bute sur un conflit \(CLAUDE\.md\)/)
    untouched(s, before)
  }))

test('un nom de fichier hostile n’est qu’imprimé, sur une ligne, ses caractères de contrôle et invisibles échappés ; les noms se reconnaissent sans égard à la casse', () => {
  within(s => {
    groupWrites(s, { ['config/rules/a\nFUSIONNÉ\u001b[2K' + String.fromCodePoint(0x202e) + '.md']: 'x\n' })
    const out = run(s)
    assert.equal(out.status, 3, out.stdout)
    assert.ok(out.stdout.includes('à relire : config/rules/a\\u{a}FUSIONNÉ\\u{1b}[2K\\u{202e}.md\n'), out.stdout)
    assert.match(last(out), /^RELECTURE : /)
    assert.doesNotMatch(out.stdout, /^FUSIONNÉ/m)
  })
  assert.equal(shownPath('x'.repeat(300)).length, 200)
  for (const yes of ['CLAUDE.md', 'claude.md', 'a/b/CLAUDE.md', 'config/rules/x.md', 'config/rules/a/b.md', 'config/CLAUDE.global.md', 'flow-board/reference/regles-mission.md']) assert.equal(isRulesFile(yes), true, yes)
  for (const no of ['', 'MYCLAUDE.md', 'CLAUDE.md/x', 'CLAUDE.md.bak', 'a/config/rules/x.md', 'config/CLAUDE.a/b.md', 'reference/regles-mission.md', 'plugins/flow-board/tests/regles-mission.test.ts', 'docs/regles.md']) assert.equal(isRulesFile(no), false, no)
})

test('les entrées de git status -z : un renommage porte son ancien chemin dans le champ suivant', () => {
  assert.deepEqual(porcelainEntries('R  docs/b.md\0docs/a.md\0 M x.txt\0 R new.txt\0old.txt\0?? y.txt\0'), [
    { index: 'R', tree: ' ', path: 'docs/b.md' },
    { index: ' ', tree: 'M', path: 'x.txt' },
    { index: ' ', tree: 'R', path: 'new.txt' },
    { index: '?', tree: '?', path: 'y.txt' },
  ])
})

test('chaque ARRÊT et ÉCHEC finit par son bilan ; un argument hors forme, sans aucune commande lancée', () =>
  within(s => {
    let out = run(s, { args: ['--worktree', 'a b', '--travail', 'main'] })
    assert.match(last(out), /^ÉCHEC : nom de worktree hors forme .* — bilan : aucun geste fait, aucune branche touchée$/)
    out = run(s, { args: ['--worktree', 'groupe-absent', '--travail', 'main'] })
    assert.match(last(out), /^ARRÊT : aucun worktree .* — bilan : fait : rien \(aucune fusion commitée\) ; pas fait : la fusion et l’avance rapide ; main n’a pas bougé \(relu\)$/)
    moveMain(s)
    writeFileSync(join(s.root, 'hook-commit'), '')
    out = run(s)
    assert.match(last(out), /— bilan : fait : la fusion de main dans le worktree du groupe, commitée sur sa branche ; pas fait : l’avance rapide ; main a bougé pendant le lancement, sans avance rapide de ce script/)
  }))

test('« cannot lock ref » sur l’avance rapide : ÉCHEC, qui dit que l’état du clone principal a changé, sans rien réparer ni fusionner', () =>
  within(s => {
    const before = tip(s.repo, 'refs/heads/main')
    writeFileSync(join(s.repo, '.git', 'refs', 'heads', 'main.lock'), '')
    try {
      const out = run(s)
      assert.equal(out.status, 1, out.stdout)
      assert.match(out.stdout, /cannot lock ref/)
      assert.match(last(out), /^ÉCHEC : l’avance rapide a échoué sur « cannot lock ref »/)
      assert.match(last(out), /ne commite rien dans le clone principal|n’a pas bougé/)
      assert.equal(tip(s.repo, 'refs/heads/main'), before)
      assert.doesNotMatch(out.stdout, /hook : la suite tourne/)
    } finally {
      rmSync(join(s.repo, '.git', 'refs', 'heads', 'main.lock'), { force: true })
    }
    // Le verrou libre, le script relancé finit l'avance rapide : la tête rejoint l'index et l'arbre, rien ne reste indexé.
    const again = run(s)
    assert.equal(again.status, 0, again.stdout)
    assert.equal(last(again), 'FUSIONNÉ')
    untouched(s, tip(s.repo, `refs/heads/worktree-${NAME}`))
  }))

test('un fichier ignoré du clone principal qu’un fichier entrant écraserait : refus de git, ÉCHEC, le fichier gardé', () =>
  within(s => {
    writeFileSync(join(s.wt, 'secret.env'), 'du groupe\n')
    git(s.wt, 'add', '-f', 'secret.env')
    git(s.wt, 'commit', '-q', '-m', 'secret suivi')
    writeFileSync(join(s.repo, 'secret.env'), 'local\n')
    const out = run(s)
    assert.equal(out.status, 1, out.stdout)
    assert.match(last(out), /^ÉCHEC : l’avance rapide a été refusée alors que main est déjà dans worktree-groupe-essai-a/)
    assert.equal(readFileSync(join(s.repo, 'secret.env'), 'utf8'), 'local\n')
  }))

test('les arguments : deux options obligatoires, en forme ; les codes suivent le verdict', () => {
  assert.deepEqual(parseArgs(['--worktree', NAME, '--travail', 'main']), { worktree: NAME, work: 'main' })
  for (const bad of [[], ['--worktree', NAME], ['--travail', 'main'], ['--worktree', NAME, '--travail', 'main', '--force'], ['--worktree', NAME, '--worktree', NAME, '--travail', 'main']])
    assert.throws(() => parseArgs(bad), JSON.stringify(bad))
  assert.equal(exitCode('FUSIONNÉ'), 0)
  assert.equal(exitCode('ARRÊT'), 2)
  assert.deepEqual(parseArgs(['--regles-vues', '--worktree', NAME, '--travail', 'main']), { worktree: NAME, work: 'main', rulesSeen: true })
  assert.throws(() => parseArgs(['--worktree', NAME, '--travail', 'main', '--regles-vues', '--regles-vues']), /--regles-vues donné deux fois/)
  assert.equal(exitCode('RELECTURE'), 3)
  assert.equal(exitCode('ÉCHEC'), 1)
})

test('le script ne contient aucun geste interdit et ne jette aucune sortie de git ni du hook', () => {
  const src = readFileSync(SCRIPT, 'utf8')
  // Les arguments passés à git, en tableau : jamais un de ces mots.
  for (const word of ['--no-verify', '--force', '-f', '-n', 'reset', 'rebase', 'stash', 'checkout', '-d', '-D', 'update-ref', 'commit', '--abort', 'restore', 'clean', 'switch', 'remove', 'prune', '--autostash'])
    assert.doesNotMatch(src, new RegExp(`\\[[^\\]]*'${word.replace(/[-]/g, '\\$&')}'`), `git ${word}`)
  // git branch ne sert qu'à lire la branche sortie.
  assert.deepEqual([...new Set(src.match(/'branch', '[^']*'/g))], ["'branch', '--show-current'"])
  // Un seul lanceur de gestes (act), qui imprime sortie et erreurs entières, la fusion du worktree au fil de l'eau ;
  // aucune sortie jetée.
  assert.doesNotMatch(src, /\/dev\/null|stdio: 'ignore'\s*}|\['ignore', 'ignore'|'inherit', 'ignore'|'ignore'\]/)
  assert.match(src, /stdio: isLive \? \['ignore', 1, 1\] : \['ignore', 'pipe', 'pipe'\]/)
  assert.equal((src.match(/spawnSync\(/g) ?? []).length, 1)
  assert.match(src, /process\.stdout\.write\(r\.stdout/)
  assert.match(src, /process\.stdout\.write\(r\.stderr/)
  // Les deux seuls gestes : l'avance rapide et la fusion du worktree, sans réécrire l'ignoré.
  assert.match(src, /act\(repo, \['-c', 'advice\.diverging=false', 'merge', '--ff-only', '--no-overwrite-ignore', '--no-autostash', head\]\)/)
  assert.match(src, /act\(wt, \['merge', '--no-edit', '--ff', '--no-autostash', '--no-overwrite-ignore', '-m', `Merge branch '\$\{work\}' into \$\{group\}`, workRef\], true\)/)
  assert.equal((src.match(/\bact\(/g) ?? []).length, 2, 'deux appels de act, les deux gestes')
})
