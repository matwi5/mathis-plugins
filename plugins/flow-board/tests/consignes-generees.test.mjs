// Le script qui écrit le fichier de consignes d'une revue (scripts/consignes.mjs) depuis le gabarit
// reference/consignes-revue.md : ces tests le lancent pour de vrai, dans un dossier temporaire, et
// le comparent au gabarit, dont il garde les titres et la consigne des relecteurs mot pour mot.

import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { codeReviewSkill, criteria, isGroupId, isSafeSkillPath, isSafePath, isSafeRange, isTicketId, readTicket, render, securityZones, ConsignesError } from '../scripts/consignes.mjs'
import { CORPUS, NON_TEXT } from './corpus.mjs'

const SCRIPT = fileURLToPath(new URL('../scripts/consignes.mjs', import.meta.url))
const gabarit = readFileSync(new URL('../reference/consignes-revue.md', import.meta.url), 'utf8')
// La section 2 de la procédure (chaque ticket), qui cite le script : sortie du noyau dans son annexe.
const procedure = readFileSync(new URL('../reference/procedure-groupe-ticket.md', import.meta.url), 'utf8')
const body = gabarit.slice(gabarit.indexOf('\n---\n') + 5)
const headings = text => text.split('\n').filter(l => l.startsWith('## '))
const consigne = text => text.split('\n').find(l => l.startsWith('> Si la revue'))

const TICKET = `# 05: Édition : un outil

**What to build:** une piste.

Zone sensible : non
Logique : oui

- [ ] Premier critère (test).
- [x] Deuxième critère. — \`a.test.mjs\`
`

/** Un projet temporaire : CODING_STANDARDS.md à sa racine, un chantier avec son fichier de décisions. */
const project = () => {
  // Le chemin résolu : le script voit le dossier courant par son vrai chemin (/private/var sur Mac).
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'consignes-')))
  mkdirSync(join(dir, 'travail', 'chantier', 'issues'), { recursive: true })
  writeFileSync(join(dir, 'CODING_STANDARDS.md'), '# règles\n')
  writeFileSync(join(dir, 'travail', 'chantier', 'DECISIONS.md'), '# décisions\n')
  writeFileSync(join(dir, 'travail', 'chantier', 'issues', '05-outil.md'), TICKET)
  return dir
}

/**
 * L'environnement d'un lancement du script : sans le dossier de job de la session qui lance les tests
 * (`CLAUDE_JOB_DIR`, que `--relecteur` lit pour placer le dossier du relecteur), sauf `jobDir` donné.
 */
const envOf = jobDir => {
  const { CLAUDE_JOB_DIR: _, ...env } = process.env
  return jobDir === undefined ? env : { ...env, CLAUDE_JOB_DIR: jobDir }
}
const run = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env: envOf() })
/** Le script lancé par une session de fond : `CLAUDE_JOB_DIR` vaut `jobDir`. */
const runJob = (cwd, jobDir, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env: envOf(jobDir) })

test('sans invariant : un fichier conforme au gabarit, sans trou ni ligne entre crochets', () => {
  const dir = project()
  try {
    const out = run(dir, 'travail/chantier/issues/05-outil.md', 'abc1234..def5678', 'consignes-05.md', '--choix', '/tmp/choix.md')
    assert.equal(out.status, 0, out.stderr)
    const text = readFileSync(join(dir, 'consignes-05.md'), 'utf8')
    assert.match(text, /^# Consignes de la revue : ticket 05 « Édition : un outil »\n/)
    assert.deepEqual(headings(text), headings(body))
    assert.equal(consigne(text), consigne(body))
    // Un relecteur, fork de /code-review compris, lit d'abord ce fichier : la consigne y finit par ses écritures.
    assert.ok(consigne(text).endsWith('les seules écritures sont les correctifs que /code-review --fix applique dans une revue de groupe.'), 'la fin de la consigne des relecteurs manque')
    assert.ok(!/<[^>\n]+>/.test(text), `un trou <…> reste : ${text.match(/<[^>\n]+>/)}`)
    assert.ok(!text.split('\n').some(l => l.startsWith('- [')), 'une ligne entre crochets reste')
    assert.match(text, /Cible : `abc1234\.\.def5678`/)
    assert.match(text, /Le ticket : `travail\/chantier\/issues\/05-outil\.md`/)
    assert.match(text, /Les choix déjà déclarés : `\/tmp\/choix\.md`, plus ceux de la session qui n'y sont pas encore : aucun\./)
    // Un « comme avant » se vérifie avec la vraie base de la cible ; le chemin reste à choisir par le relecteur.
    assert.ok(text.includes('un « comme avant » se vérifie sur la base, par `git show abc1234:chemin/du/fichier`'), 'le « comme avant » sur la base manque')
    assert.ok(text.includes(`Les décisions : \`${join(dir, 'travail', 'chantier', 'DECISIONS.md')}\``), 'le fichier de décisions du chantier manque')
    assert.ok(text.includes(`Les règles de jugement : \`${join(dir, 'CODING_STANDARDS.md')}\``), 'CODING_STANDARDS.md manque')
    assert.ok(!text.includes('Passe « bogues »'), 'une ligne d’invariant sans invariant')
    assert.ok(!text.includes('Relecture du fond'), 'une ligne de lecteur sans lecteur')
    assert.ok(!text.includes("D'autres missions"), 'une ligne de chemins sans --chemins')
    assert.ok(!text.includes('Zones de sécurité'), 'une ligne de zones sans --zones-securite')
    assert.match(out.stdout, /consignes-05\.md/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('avec invariant, lecteur, chemins, tickets faits et choix de la session : chaque ligne est remplie', () => {
  const dir = project()
  try {
    writeFileSync(join(dir, 'travail', 'chantier', 'issues', '06-sensible.md'),
      '# 06: Sensible\n\nZone sensible : oui (suppression)\nInvariant : « un fichier de totaux n\'est jamais réécrit vide ».\nLecteur : Mathis\n')
    writeFileSync(join(dir, 'declares.txt'), 'motif littéral de show.py\noption --quick\n')
    const out = run(dir, 'travail/chantier/issues/06-sensible.md', 'refs/worktree/flow-board/06^..refs/worktree/flow-board/06', 'c.md',
      '--chemins', 'scripts', 'CLAUDE.md', '--faits', 'travail/chantier/issues/05-outil.md', '--declares', 'declares.txt')
    assert.equal(out.status, 0, out.stderr)
    const text = readFileSync(join(dir, 'c.md'), 'utf8')
    assert.match(text, /^# Consignes de la revue : ticket 06 « Sensible »\n/)
    assert.ok(text.includes("« un fichier de totaux n'est jamais réécrit vide »"), 'l’invariant manque')
    // La passe « bogues » d'un ticket qui a un invariant liste tous les écrivains d'une donnée gardée.
    assert.ok(text.includes('pour chaque constat sur un chemin qui écrit une donnée gardée, elle donne la liste de tous les écrivains de ce champ, par une recherche citée (la commande et son résultat), et lesquels portent le même défaut'), 'la liste des écrivains manque')
    assert.ok(!text.includes('« «'), 'des guillemets doublés')
    assert.match(text, /le lecteur visé : Mathis\./)
    assert.ok(text.includes("- D'autres missions commitent sur la branche : seulement `git diff refs/worktree/flow-board/06^..refs/worktree/flow-board/06 -- scripts CLAUDE.md`."))
    assert.ok(text.includes('05 : Premier critère (test). ; 05 : Deuxième critère.'), 'les critères des tickets faits manquent')
    assert.match(text, /plus ceux de la session qui n'y sont pas encore : motif littéral de show\.py ; option --quick\./)
    assert.match(text, /Les choix déjà déclarés : aucun fichier des choix/)
    assert.ok(!/<[^>\n]+>/.test(text))
    assert.ok(!text.split('\n').some(l => l.startsWith('- [')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('--relecteur crée le dossier du relecteur dans le dossier git et le nomme comme seul lieu d’écriture ; sans lui, ni dossier ni /tmp', () => {
  const dir = project()
  try {
    assert.equal(spawnSync('git', ['init', '-q'], { cwd: dir }).status, 0)
    const out = run(dir, 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md', '--relecteur', '05')
    assert.equal(out.status, 0, out.stderr)
    const text = readFileSync(join(dir, 'c.md'), 'utf8')
    const path = join(dir, '.git', 'flow-board', 'revue-05')
    assert.ok(existsSync(path), 'dossier absent')
    assert.ok(text.includes(`- Où écrire : seulement \`${path}\``), text)
    // Le relecteur d'un ticket n'applique jamais de correctif : sa ligne n'en garde pas l'exception.
    assert.ok(text.includes("(des noms génériques y avaient écrasé les copies d'une autre session) ni l'arbre de travail."), text)
    assert.ok(!text.includes('--fix` du groupe'), text)
    assert.ok(!/<[^>\n]+>/.test(text))
    // Sans --relecteur, la ligne part, et « À ne pas faire » interdit toujours /tmp.
    assert.equal(run(dir, 'travail/chantier/issues/05-outil.md', 'a..b', 'd.md').status, 0)
    const plain = readFileSync(join(dir, 'd.md'), 'utf8')
    assert.ok(!plain.includes('Où écrire'))
    assert.match(plain, /À ne pas faire : écrire dans l'arbre de travail, dans l'index ou dans `\/tmp`/)
    // Un id hors forme : rien n'est écrit.
    for (const id of ['../05', '-05', 'a/b']) {
      const bad = run(dir, 'travail/chantier/issues/05-outil.md', 'a..b', 'e.md', '--relecteur', id)
      assert.equal(bad.status, 1, id)
      assert.match(bad.stderr, /^ÉCHEC : id hors forme/)
    }
    assert.ok(!existsSync(join(dir, 'e.md')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('--relecteur, variable valide : sous tmp ; variable hors forme ou dossier absent : ignorée et dite, le dossier git', () => {
  const dir = project()
  const job = realpathSync(mkdtempSync(join(tmpdir(), 'job-')))
  try {
    assert.equal(spawnSync('git', ['init', '-q'], { cwd: dir }).status, 0)
    const out = runJob(dir, job, 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md', '--relecteur', '05')
    assert.equal(out.status, 0, out.stderr)
    assert.equal(out.stderr, '')
    const path = join(job, 'tmp', 'revue-05')
    assert.ok(existsSync(path), 'dossier absent du dossier de job')
    assert.ok(readFileSync(join(dir, 'c.md'), 'utf8').includes(`- Où écrire : seulement \`${path}\``))
    assert.ok(!existsSync(join(dir, '.git', 'flow-board')), 'un dossier a aussi été créé dans le dossier git')
    for (const value of ['relatif', join(job, 'absent'), `${job}\nsuite`]) {
      const ignored = runJob(dir, value, 'travail/chantier/issues/05-outil.md', 'a..b', 'd.md', '--relecteur', '05')
      assert.equal(ignored.status, 0, ignored.stderr)
      assert.match(ignored.stderr, /^Avis : CLAUDE_JOB_DIR ignorée \(/)
      assert.ok(readFileSync(join(dir, 'd.md'), 'utf8').includes(`- Où écrire : seulement \`${join(dir, '.git', 'flow-board', 'revue-05')}\``))
      // L'avis part sur la sortie d'erreur : la ligne « Consignes écrites » reste la dernière sortie.
      assert.match(ignored.stdout.trimEnd().split('\n').at(-1), /^Consignes écrites : .+d\.md$/)
    }
    assert.ok(!existsSync(join(job, 'absent')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(job, { recursive: true, force: true })
  }
})

const SENSIBLE = "# 06: Sensible : un invariant\n\nZone sensible : oui (suppression)\nInvariant : « un fichier de totaux n'est jamais réécrit vide ».\nLecteur : Mathis\n\n- [x] Un critère du 06.\n"

/** Un projet sous git avec deux tickets d'un groupe, et un dossier de job : rend les deux dossiers. */
const groupProject = () => {
  const dir = project()
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: dir }).status, 0)
  writeFileSync(join(dir, 'travail', 'chantier', 'issues', '06-sensible.md'), SENSIBLE)
  writeFileSync(join(dir, 'declares.txt'), 'motif littéral de show.py\n')
  return { dir, job: realpathSync(mkdtempSync(join(tmpdir(), 'job-'))) }
}
const T05 = 'travail/chantier/issues/05-outil.md'
const T06 = 'travail/chantier/issues/06-sensible.md'

test('--groupe écrit les consignes de la revue du groupe : lignes du groupe remplies, lignes d’un ticket retirées, dossier groupe-<id>, invariants recopiés', () => {
  const { dir, job } = groupProject()
  try {
    const out = runJob(dir, job, '--groupe', 'E', 'abc1234..HEAD', 'g.md', T05, T06, '--choix', '/tmp/choix.md', '--declares', 'declares.txt', '--chemins', 'scripts', '--chemins', 'plugins')
    assert.equal(out.status, 0, out.stderr)
    const text = readFileSync(join(dir, 'g.md'), 'utf8')
    assert.match(text, /^# Consignes de la revue : groupe E \(tickets 05 et 06\)\n/)
    assert.deepEqual(headings(text), headings(body))
    assert.equal(consigne(text), consigne(body))
    assert.ok(!/<[^>\n]+>/.test(text), `un trou <…> reste : ${text.match(/<[^>\n]+>/)}`)
    assert.ok(!text.split('\n').some(l => l.startsWith('- [')), 'une ligne entre crochets reste')
    // Le périmètre du groupe, comme pour un ticket.
    assert.match(text, /Cible : `abc1234\.\.HEAD`/)
    assert.ok(text.includes("- D'autres missions commitent sur la branche : seulement `git diff abc1234..HEAD -- scripts plugins`."))
    assert.match(text, /Les choix déjà déclarés : `\/tmp\/choix\.md`, plus ceux de la session qui n'y sont pas encore : motif littéral de show\.py\./)
    assert.ok(text.includes(`Les décisions : \`${join(dir, 'travail', 'chantier', 'DECISIONS.md')}\``))
    assert.ok(text.includes(`Les règles de jugement : \`${join(dir, 'CODING_STANDARDS.md')}\``))
    // Les lignes « Revue du groupe » : les ids tirés des fichiers de tickets, leurs chemins, leurs invariants.
    assert.ok(text.includes(`- Revue du groupe : se concentrer sur les interactions entre les tickets 05 et 06 (\`${T05}\`, \`${T06}\`), chacun déjà relu ; vérifier que chaque recherche`), text)
    assert.ok(text.includes('- Revue du groupe, sécurité : une valeur relue'))
    assert.ok(text.includes("- Revue du groupe : les invariants de ses tickets, que les interactions entre eux ne doivent pas violer : 06 : « un fichier de totaux n'est jamais réécrit vide »."), text)
    // Les lignes propres à un ticket partent.
    for (const gone of ['- Le ticket : ', "Revue d'un ticket", 'Passe « bogues »', 'Avant le commit du ticket', 'Relecture du fond']) assert.ok(!text.includes(gone), `reste : ${gone}`)
    // Le dossier du relecteur du groupe, celui de snapshot.mjs --dossier groupe-E, sans option --relecteur.
    const path = join(job, 'tmp', 'revue-groupe-E')
    assert.ok(existsSync(path), 'dossier du relecteur absent')
    assert.ok(text.includes(`- Où écrire : seulement \`${path}\``))
    assert.ok(text.includes("ni l'arbre de travail, hors des correctifs qu'applique une revue `--fix` du groupe (consigne ci-dessous)."), text)
    // Une revue de groupe peut appliquer ses correctifs (--fix) : la ligne ne le lui interdit pas.
    assert.ok(text.includes("- À ne pas faire : écrire dans l'arbre de travail hors des correctifs d'une revue `--fix`, dans l'index ou dans `/tmp`"), text)
    assert.match(out.stdout.trimEnd().split('\n').at(-1), /^Consignes écrites : .+g\.md$/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(job, { recursive: true, force: true })
  }
})

test('--securite écrit les consignes de la revue de sécurité : même périmètre, dossier securite-<id>, sans la ligne « Revue du groupe, sécurité », lancement en clair', () => {
  const { dir, job } = groupProject()
  try {
    const out = runJob(dir, job, '--securite', 'E', 'abc1234..0123abcd4567', 's.md', T05, T06, '--choix', '/tmp/choix.md', '--chemins', 'scripts')
    assert.equal(out.status, 0, out.stderr)
    const text = readFileSync(join(dir, 's.md'), 'utf8')
    assert.match(text, /^# Consignes de la revue : revue de sécurité du groupe E \(tickets 05 et 06\)\n/)
    assert.deepEqual(headings(text), headings(body))
    assert.equal(consigne(text), consigne(body))
    assert.ok(!/<[^>\n]+>/.test(text))
    assert.ok(!text.split('\n').some(l => l.startsWith('- [')))
    assert.match(text, /Cible : `abc1234\.\.0123abcd4567`/)
    assert.ok(text.includes("- D'autres missions commitent sur la branche : seulement `git diff abc1234..0123abcd4567 -- scripts`."))
    // Les deux lignes qui s'adressent à la revue de code du groupe partent : la revue de sécurité suit sa méthode.
    assert.ok(!text.includes('Revue du groupe, sécurité'), 'la ligne qui s’adresse à la revue du groupe reste')
    assert.ok(!text.includes('se concentrer sur les interactions'), 'le mandat de la revue de code du groupe reste')
    assert.ok(text.includes("- Revue du groupe : les invariants de ses tickets, que les interactions entre eux ne doivent pas violer : 06 : « un fichier de totaux n'est jamais réécrit vide »."), text)
    for (const gone of ['- Le ticket : ', "Revue d'un ticket", 'Passe « bogues »', 'Avant le commit du ticket', 'Relecture du fond']) assert.ok(!text.includes(gone), `reste : ${gone}`)
    const path = join(job, 'tmp', 'revue-securite-E')
    assert.ok(existsSync(path), 'dossier du relecteur absent')
    assert.ok(text.includes(`- Où écrire : seulement \`${path}\``))
    assert.ok(!existsSync(join(job, 'tmp', 'revue-groupe-E')))
    // En lecture seule : pas d'exception pour des correctifs, dans aucune des deux lignes.
    assert.ok(text.includes("- À ne pas faire : écrire dans l'arbre de travail, dans l'index ou dans `/tmp`"), text)
    assert.ok(text.includes("(des noms génériques y avaient écrasé les copies d'une autre session) ni l'arbre de travail."), text)
    assert.ok(!text.includes('--fix` du groupe'), text)
    // Figée au commit de son lancement : jamais HEAD ni une branche.
    for (const moving of ['abc1234..HEAD', 'abc1234..main', 'abc1234..refs/heads/x']) {
      const refused = runJob(dir, job, '--securite', 'E', moving, 't.md', T05)
      assert.equal(refused.status, 1, moving)
      assert.match(refused.stderr, /^ÉCHEC : cible de la revue de sécurité/)
    }
    assert.ok(!existsSync(join(dir, 't.md')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(job, { recursive: true, force: true })
  }
})

test('--groupe et --securite : un id de groupe hors forme, aucun ticket, les deux à la fois ou une option d’un ticket sont refusés, sans fichier ni dossier', () => {
  const { dir, job } = groupProject()
  try {
    assert.equal(isGroupId('E'), true)
    assert.equal(isGroupId('Groupe12'), true)
    assert.equal(isGroupId('abcdefghijklm'), false)
    assert.deepEqual(Object.entries(CORPUS).filter(([, token]) => isGroupId(`a${token}1`)).map(([name]) => name), [])
    assert.deepEqual(Object.entries(NON_TEXT).filter(([, value]) => isGroupId(value)).map(([name]) => name), [])
    for (const mode of ['--groupe', '--securite']) {
      const range = mode === '--groupe' ? 'a..b' : 'a..0123abc'
      for (const id of ['../E', '-E', 'E/F', 'groupe-E', 'abcdefghijklm', 'E F']) {
        const bad = runJob(dir, job, mode, id, range, 'x.md', T05)
        assert.equal(bad.status, 1, `${mode} ${id}`)
        assert.match(bad.stderr, /^ÉCHEC : id de groupe hors forme/)
      }
      for (const args of [
        [mode, 'E', range, 'x.md'],
        [mode, 'E', 'abc1234', 'x.md', T05],
        [mode, 'E', range, 'x.md', 'travail/chantier/issues/absent.md'],
        [mode, 'E', range, 'x.md', T05, '--faits', '05'],
        [mode, 'E', range, 'x.md', T05, '--relecteur', '05'],
        [mode, 'E', range, 'x.md', T05, mode === '--groupe' ? '--securite' : '--groupe', 'E'],
        [T05, range, 'x.md', mode],
      ]) {
        const out = runJob(dir, job, ...args)
        assert.equal(out.status, 1, args.join(' '))
        assert.match(out.stderr, /^ÉCHEC : /)
      }
    }
    assert.ok(!existsSync(join(dir, 'x.md')), 'un fichier a été écrit')
    assert.deepEqual(readdirSync(job), [], 'un dossier du relecteur a été créé')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(job, { recursive: true, force: true })
  }
})

test('un ticket sans invariant dans le groupe : la ligne des invariants part ; une ligne du gabarit inconnue fait échouer les deux modes', () => {
  const tickets = [{ id: '1', title: 't', path: 'p1' }, { id: '2', title: 'u', path: 'p2' }]
  const text = render(gabarit, { mode: 'groupe', group: 'A', tickets, range: 'a..b' })
  assert.ok(!text.includes('les invariants de ses tickets'))
  assert.ok(text.includes('les tickets 1 et 2 (`p1`, `p2`)'))
  assert.ok(!text.includes('Où écrire'), 'sans dossier donné, la ligne part')
  // Un seul ticket donné : « ticket », au singulier.
  assert.match(render(gabarit, { mode: 'securite', group: 'A', tickets: tickets.slice(0, 1), range: 'a..b' }), /^# Consignes de la revue : revue de sécurité du groupe A \(ticket 1\)\n/)
  for (const mode of ['groupe', 'securite']) {
    assert.throws(() => render(`${gabarit}\n- Une ligne nouvelle : <trou>.\n`, { mode, group: 'A', tickets, range: 'a..b' }), ConsignesError)
    assert.throws(() => render(gabarit.replace('Cible : `<base>..<fin>`', 'Cible : `<base>..<fin>` du <lot>'), { mode, group: 'A', tickets, range: 'a..b' }), ConsignesError)
  }
  assert.throws(() => render(gabarit.replace('entre les tickets <ids>', 'entre les tickets <ids> du <lot>'), { mode: 'groupe', group: 'A', tickets, range: 'a..b' }), ConsignesError)
  // Une ligne « Où écrire » qui ne finit plus par l'exception des correctifs : le script ne sait plus la retirer, il échoue.
  for (const mode of ['ticket', 'securite']) {
    assert.throws(() => render(gabarit.replace('une revue `--fix` du groupe (consigne ci-dessous)', 'une revue du groupe'), { mode, ticket: tickets[0], group: 'A', tickets, range: 'a..b', reviewDir: '/x/revue-1' }), ConsignesError)
  }
})

test('un invariant en liste sous sa ligne est repris en entier', () => {
  const dir = project()
  try {
    writeFileSync(join(dir, 'travail', 'chantier', 'issues', '07-liste.md'),
      '# 07: Liste\n\nInvariants (à recopier dans les consignes de la passe « bogues ») :\n- « a ne devient jamais b » ;\n- « c reste c ».\n\nSuite.\n')
    const out = run(dir, 'travail/chantier/issues/07-liste.md', 'a..b', 'c.md')
    assert.equal(out.status, 0, out.stderr)
    const text = readFileSync(join(dir, 'c.md'), 'utf8')
    assert.ok(text.includes('« a ne devient jamais b » ; « c reste c »'), text)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})


test('--help imprime l’usage de l’en-tête, sort en 0 et n’écrit rien ; une autre option inconnue échoue toujours', () => {
  const dir = project()
  try {
    const before = readdirSync(dir).sort()
    const out = run(dir, '--help')
    assert.equal(out.status, 0, out.stderr)
    assert.equal(out.stderr, '')
    // Les lignes d'usage imprimées sont exactement celles de l'en-tête du script (au commentaire près), dans les
    // deux sens : une option ajoutée à l'en-tête sans l'être à `HELP` fait échouer ce test.
    const usage = readFileSync(SCRIPT, 'utf8')
      .split('\n')
      .filter(l => /^\/\/ {3}node |^\/\/ {8}\[/.test(l))
      .map(l => l.replace(/^\/\/ /, ''))
    const printed = out.stdout.trimEnd().split('\n')
    assert.ok(printed.some(l => l.includes('consignes.mjs --groupe <id du groupe>')))
    assert.ok(printed.some(l => l.includes('consignes.mjs --securite <id du groupe>')))
    assert.deepEqual(printed, usage)
    assert.deepEqual(readdirSync(dir).sort(), before)
    // Avec d'autres arguments, --help imprime aussi l'usage, sans rien écrire.
    const mixed = run(dir, 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md', '--help')
    assert.equal(mixed.status, 0, mixed.stderr)
    assert.equal(existsSync(join(dir, 'c.md')), false)
    const other = run(dir, '--aide')
    assert.equal(other.status, 1)
    assert.match(other.stderr, /^ÉCHEC : option inconnue : --aide/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
test('un ticket absent, une cible sans plage ou une option inconnue : rien n’est écrit', () => {
  const dir = project()
  try {
    for (const args of [
      ['travail/chantier/issues/absent.md', 'a..b', 'c.md'],
      ['travail/chantier/issues/05-outil.md', 'abc1234', 'c.md'],
      ['travail/chantier/issues/05-outil.md', 'a..b', 'c.md', '--inconnue', 'x'],
      ['travail/chantier/issues/05-outil.md', 'a..b'],
    ]) {
      const out = run(dir, ...args)
      assert.equal(out.status, 1, args.join(' '))
      assert.match(out.stderr, /^ÉCHEC : /)
    }
    assert.equal(spawnSync('ls', [dir], { encoding: 'utf8' }).stdout.includes('c.md'), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('une ligne du gabarit que le script ne connaît pas le fait échouer, au lieu d’un fichier faux', () => {
  assert.throws(() => render(`${gabarit}\n- Une ligne nouvelle : <trou>.\n`, { ticket: { id: '1', title: 't', path: 'p' }, range: 'a..b' }), ConsignesError)
})

test('le texte de chaque ligne vient du gabarit : une ligne reformulée se retrouve telle quelle', () => {
  const reworded = gabarit.replace('- Les décisions : `<fichier de décisions du projet>` et', '- Les décisions, relues avant chaque ticket : `<fichier de décisions du projet>` et')
  assert.notEqual(reworded, gabarit)
  const text = render(reworded, { ticket: { id: '1', title: 't', path: 'p' }, range: 'a..b', decisions: '/d/DECISIONS.md' })
  assert.ok(text.includes('- Les décisions, relues avant chaque ticket : `/d/DECISIONS.md` et'), text)
  assert.ok(text.includes('- Cible : `a..b`, jamais un hash seul.'), 'la parenthèse qui explique les trous de la cible reste')
})

test('un texte du ticket qui porte $&, $\' ou <…> reste du texte', () => {
  const ticket = { id: '1', title: 'titre <x>', path: 'p', invariant: "« $& ne devient jamais $' »", reader: 'Mathis $`' }
  const text = render(gabarit, { ticket, range: 'a..b', done: ['1 : un critère avec $\' et `<fichier>`'] })
  assert.ok(text.includes("« $& ne devient jamais $' »"), text)
  assert.ok(text.includes('le lecteur visé : Mathis $`.'), text)
  assert.ok(text.includes("recopiés : 1 : un critère avec $' et `<fichier>` (la règle"), text)
  assert.ok(text.includes('ticket 1 « titre <x> »'))
})

test('un ticket aux fins de ligne CRLF se lit comme les autres', () => {
  const ticket = readTicket('# 7: titre\r\n\r\nInvariant : « x reste x ».\r\nLecteur : Mathis\r\n\r\n- [ ] un critère\r\n', 'issues/07-a.md')
  assert.deepEqual([ticket.id, ticket.title, ticket.invariant, ticket.reader], ['7', 'titre', '« x reste x »', 'Mathis'])
  assert.deepEqual(criteria('- [ ] un critère\r\n', '7'), ['7 : un critère'])
})

test('--faits prend aussi l’id d’un ticket, cherché dans le dossier d’issues du ticket relu', () => {
  const dir = project()
  try {
    writeFileSync(join(dir, 'travail', 'chantier', 'issues', '06-suite.md'), '# 06: Suite\n\nZone sensible : non\n')
    const out = run(dir, 'travail/chantier/issues/06-suite.md', 'a..b', 'c.md', '--faits', '05')
    assert.equal(out.status, 0, out.stderr)
    assert.ok(readFileSync(join(dir, 'c.md'), 'utf8').includes('05 : Premier critère (test). ; 05 : Deuxième critère.'))
    const missing = run(dir, 'travail/chantier/issues/06-suite.md', 'a..b', 'c.md', '--faits', '42')
    assert.equal(missing.status, 1)
    assert.match(missing.stderr, /42/)
    assert.match(missing.stderr, /travail\/chantier\/issues/)
    for (const hostile of ['../05', '05/..', '-05']) {
      const refused = run(dir, 'travail/chantier/issues/06-suite.md', 'a..b', 'c.md', '--faits', hostile)
      assert.equal(refused.status, 1, hostile)
    }
    const spaced = run(dir, 'travail/chantier/issues/06-suite.md', 'a..b', 'c.md', '--faits', '05 06')
    assert.equal(spaced.status, 1)
    assert.ok(spaced.stderr.includes('« 05 06 »') && !spaced.stderr.includes('--faits 05 --faits 06'), spaced.stderr)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('--chemins en une chaîne à espaces est refusé, citée entière', () => {
  const dir = project()
  try {
    const out = run(dir, 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md', '--chemins', 'scripts CLAUDE.md')
    assert.equal(out.status, 1)
    assert.ok(out.stderr.includes('« scripts CLAUDE.md »'), out.stderr)
    assert.ok(!existsSync(join(dir, 'c.md')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('la plage et les chemins passent le corpus hostile commun : chaque entrée les fait refuser', () => {
  assert.equal(isSafeRange('abc1234..def5678'), true)
  assert.equal(isSafeRange('refs/worktree/flow-board/T07^..refs/worktree/flow-board/T07'), true)
  assert.equal(isSafePath('plugins/flow-board/scripts'), true)
  for (const bad of ['abc', 'a...b', '-a..b', 'a..b..c', 'a..$(x)', 'a..b;c', 'a b..c']) assert.equal(isSafeRange(bad), false, bad)
  for (const bad of ['-p', '../x', 'a/../b', ':/', '*.ts', 'a b']) assert.equal(isSafePath(bad), false, bad)
  const range = Object.entries(CORPUS).filter(([, token]) => isSafeRange(`a${token}1..b`) || isSafeRange(`a..b${token}1`)).map(([name]) => name)
  assert.deepEqual(range, [])
  const path = Object.entries(CORPUS).filter(([, token]) => isSafePath(`dossier/a${token}1.md`)).map(([name]) => name)
  assert.deepEqual(path, [])
  assert.equal(isTicketId('05'), true)
  const id = Object.entries(CORPUS).filter(([, token]) => isTicketId(`a${token}1`)).map(([name]) => name)
  assert.deepEqual(id, [])
})

test('dans un worktree, le fichier de décisions est celui du clone principal', () => {
  const dir = project()
  try {
    const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' })
    git(dir, 'init', '-q')
    git(dir, 'config', 'user.name', 'essai')
    git(dir, 'config', 'user.email', 'essai@localhost')
    git(dir, 'config', 'commit.gpgsign', 'false')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'base')
    const tree = join(dir, 'arbre')
    assert.equal(git(dir, 'worktree', 'add', '-q', tree).status, 0)
    const out = run(tree, 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md')
    assert.equal(out.status, 0, out.stderr)
    const text = readFileSync(join(tree, 'c.md'), 'utf8')
    assert.ok(text.includes(`Les décisions : \`${join(dir, 'travail', 'chantier', 'DECISIONS.md')}\``), text)
    assert.ok(text.includes(`Les règles de jugement : \`${join(tree, 'CODING_STANDARDS.md')}\``), 'CODING_STANDARDS.md se prend dans le worktree')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('la procédure cite le script des consignes par une commande simple', () => {
  assert.ok(procedure.includes('node <dossier de flow-board>/scripts/consignes.mjs <fichier de ticket> <base>..<fin> <sortie>'), 'la procédure ne cite pas consignes.mjs')
  assert.ok(gabarit.includes('scripts/consignes.mjs'), 'le gabarit ne cite pas le script qui le remplit')
})

// Le chemin du SKILL.md du skill mattpocock-skills:code-review (axe Standards du relecteur d'un ticket) : chaque worker le
// cherchait à la main (sept versions en cache, un glob zsh en échec). Le script l'écrit, pris à côté du
// plugin dans le dépôt, sinon dans le registre des plugins de Claude Code, jamais hors du dossier `plugins/`
// qui porte ce registre ; sinon « non trouvé ». Les faux dossiers vivent dans un dossier temporaire,
// jamais dans le vrai `~/.claude`.
const SKILL_TAIL = ['skills', 'engineering', 'code-review', 'SKILL.md']

/** Un dossier temporaire résolu, et ce qu'il faut pour y poser un faux plugin. */
const sandbox = () => realpathSync(mkdtempSync(join(tmpdir(), 'skill-cr-')))
const touch = path => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, '# code-review\n')
  return path
}
/** Un faux `plugins/` de Claude Code : flow-board en cache, son registre, et les installations de mattpocock-skills données. */
const fakeHome = (root, registry) => {
  const plugins = join(root, 'home', 'plugins')
  const flowBoard = join(plugins, 'cache', 'm', 'flow-board', '1.0.0')
  mkdirSync(flowBoard, { recursive: true })
  if (registry !== undefined) writeFileSync(join(plugins, 'installed_plugins.json'), typeof registry === 'string' ? registry : JSON.stringify(registry))
  return { plugins, flowBoard }
}
const install = (plugins, version) => join(plugins, 'cache', 'm', 'mattpocock-skills', version)
const entry = installPath => ({ scope: 'user', installPath, version: 'x' })

test('dépôt : le skill voisin', () => {
  const root = sandbox()
  try {
    const flowBoard = join(root, 'depot', 'plugins', 'flow-board')
    mkdirSync(flowBoard, { recursive: true })
    const skill = touch(join(root, 'depot', 'plugins', 'mattpocock-skills', ...SKILL_TAIL))
    assert.deepEqual(codeReviewSkill(flowBoard), { path: skill })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('cache : la version du registre', () => {
  const root = sandbox()
  try {
    const plugins = join(root, 'home', 'plugins')
    const skill = touch(join(install(plugins, '2.0.0'), ...SKILL_TAIL))
    const { flowBoard } = fakeHome(root, { version: 2, plugins: { 'autre@m': [entry(install(plugins, '9.9.9'))], 'mattpocock-skills@m': [entry(install(plugins, '2.0.0'))] } })
    assert.deepEqual(codeReviewSkill(flowBoard), { path: skill })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('plusieurs installations : la première valable', () => {
  const root = sandbox()
  try {
    const plugins = join(root, 'home', 'plugins')
    touch(join(install(plugins, '3.0.0'), ...SKILL_TAIL))
    const second = touch(join(install(plugins, '2.0.0'), ...SKILL_TAIL))
    const { flowBoard } = fakeHome(root, { plugins: { 'mattpocock-skills@m': [entry(install(plugins, '1.0.0')), entry(`${install(plugins, '2.0.0')}/`), entry(install(plugins, '3.0.0'))] } })
    assert.deepEqual(codeReviewSkill(flowBoard), { path: second })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('registre absent ou hors forme', () => {
  for (const registry of [undefined, '{ pas du JSON', '[]', 'null', JSON.stringify({ version: 2 }), JSON.stringify({ plugins: [] }), JSON.stringify({ plugins: { 'autre@m': [] } }), JSON.stringify({ plugins: { 'mattpocock-skills@m': 'pas une liste' } })]) {
    const root = sandbox()
    try {
      const { plugins, flowBoard } = fakeHome(root, registry)
      touch(join(install(plugins, '2.0.0'), ...SKILL_TAIL))
      const found = codeReviewSkill(flowBoard)
      assert.equal(found.path, null, `registre ${registry}`)
      assert.ok(found.searched.includes(join(dirname(flowBoard), 'mattpocock-skills', ...SKILL_TAIL)), 'le chemin voisin cherché n’est pas dit')
      if (registry !== undefined) assert.ok(found.searched.includes(join(plugins, 'installed_plugins.json')), 'le registre cherché n’est pas dit')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
})

test('installPath hors du dossier', () => {
  const root = sandbox()
  try {
    const plugins = join(root, 'home', 'plugins')
    // Des SKILL.md qui existent, mais hors du dossier `plugins/`, ou atteints par « .. », ou par un lien qui en sort.
    const outside = join(root, 'ailleurs', 'mattpocock-skills')
    touch(join(outside, ...SKILL_TAIL))
    touch(join(install(plugins, '2.0.0'), ...SKILL_TAIL))
    mkdirSync(join(plugins, 'cache', 'm', 'mattpocock-skills'), { recursive: true })
    symlinkSync(outside, join(plugins, 'cache', 'm', 'mattpocock-skills', 'lien'))
    const { flowBoard } = fakeHome(root, { plugins: { 'mattpocock-skills@m': [
      {}, { installPath: 42 }, { installPath: null }, entry(outside), entry(`${plugins}/../ailleurs/mattpocock-skills`),
      entry(`${plugins}/cache/m/mattpocock-skills/../mattpocock-skills/2.0.0`), entry('cache/m/mattpocock-skills/2.0.0'),
      entry(join(plugins, 'cache', 'm', 'mattpocock-skills', 'lien')),
    ] } })
    const found = codeReviewSkill(flowBoard)
    assert.equal(found.path, null)
    // « Non trouvé » ne nomme que les lieux cherchés, jamais une valeur écartée du registre.
    assert.ok(!found.searched.some(p => p.includes('ailleurs') || p.includes('lien')), found.searched.join(' ; '))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('SKILL.md absent', () => {
  const root = sandbox()
  try {
    const plugins = join(root, 'home', 'plugins')
    mkdirSync(install(plugins, '2.0.0'), { recursive: true })
    // Un dossier à la place du fichier ne compte pas non plus.
    mkdirSync(join(install(plugins, '3.0.0'), ...SKILL_TAIL), { recursive: true })
    const { flowBoard } = fakeHome(root, { plugins: { 'mattpocock-skills@m': [entry(install(plugins, '2.0.0')), entry(install(plugins, '3.0.0'))] } })
    assert.equal(codeReviewSkill(flowBoard).path, null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('flow-board vu par un lien, le registre écrit le dossier `plugins/` résolu : la version trouvée ; un registre qui le nomme par un lien hors de lui : écarté', () => {
  const root = sandbox()
  try {
    const plugins = join(root, 'home', 'plugins')
    const skill = touch(join(install(plugins, '2.0.0'), ...SKILL_TAIL))
    symlinkSync(join(root, 'home'), join(root, 'alias'))
    fakeHome(root, { plugins: { 'mattpocock-skills@m': [entry(install(plugins, '2.0.0'))] } })
    const seenByLink = join(root, 'alias', 'plugins', 'cache', 'm', 'flow-board', '1.0.0')
    assert.deepEqual(codeReviewSkill(seenByLink), { path: skill })
    // Le texte du registre hors du dossier `plugins/` (vu du script ou résolu) n'est jamais suivi, même s'il y mène.
    const { flowBoard } = fakeHome(root, { plugins: { 'mattpocock-skills@m': [entry(join(root, 'alias', 'plugins', 'cache', 'm', 'mattpocock-skills', '2.0.0'))] } })
    assert.equal(codeReviewSkill(flowBoard).path, null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('le fichier de consignes d’un ticket donne le chemin du SKILL.md, ou « non trouvé » et où il a été cherché ; pas ceux d’un groupe', () => {
  const ticket = { id: '1', title: 't', path: 'p' }
  const found = render(gabarit, { ticket, range: 'a..b', skill: { path: '/x/SKILL.md' } })
  assert.ok(found.includes("- Axe Standards d'un ticket, la liste d'odeurs de code de l'étape 3 du skill mattpocock-skills:code-review : `/x/SKILL.md`."), found)
  const missing = render(gabarit, { ticket, range: 'a..b', skill: { path: null, searched: ['/d/SKILL.md', '/p/installed_plugins.json'] } })
  assert.ok(missing.includes("code-review : non trouvé (cherché : `/d/SKILL.md`, puis `/p/installed_plugins.json`) ; l'écrire dans le rapport, sans chercher le skill."), missing)
  assert.ok(!/<[^>\n]+>/.test(missing))
  const tickets = [{ id: '1', title: 't', path: 'p' }]
  for (const mode of ['groupe', 'securite']) assert.ok(!render(gabarit, { mode, group: 'A', tickets, range: 'a..b', skill: { path: '/x/SKILL.md' } }).includes('Axe Standards'), mode)
})

// Un `~/.claude` qui est un lien : Claude Code écrit l'installPath par le lien, et Node résout le chemin du
// module ; le script nommé par la commande à travers ce lien garde la version trouvée.
test('de bout en bout : dossier `plugins/` atteint par un lien, le registre écrit par ce lien, le script lancé par ce lien : la version trouvée', () => {
  const root = sandbox()
  try {
    const plugins = join(root, 'home', 'plugins')
    const skill = touch(join(install(plugins, '2.0.0'), ...SKILL_TAIL))
    symlinkSync(join(root, 'home'), join(root, 'alias'))
    const viaLink = join(root, 'alias', 'plugins', 'cache', 'm')
    const { flowBoard } = fakeHome(root, { plugins: { 'mattpocock-skills@m': [entry(join(viaLink, 'mattpocock-skills', '2.0.0'))] } })
    for (const file of ['scripts/consignes.mjs', 'scripts/snapshot.mjs', 'reference/consignes-revue.md']) {
      mkdirSync(join(flowBoard, dirname(file)), { recursive: true })
      writeFileSync(join(flowBoard, file), readFileSync(new URL(`../${file}`, import.meta.url)))
    }
    const dir = project()
    try {
      const out = spawnSync(process.execPath, [join(viaLink, 'flow-board', '1.0.0', 'scripts', 'consignes.mjs'), 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md'], { cwd: dir, encoding: 'utf8', env: envOf() })
      assert.equal(out.status, 0, out.stderr)
      assert.ok(readFileSync(join(dir, 'c.md'), 'utf8').includes(`code-review : \`${skill}\`.`))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    // Le même registre, le script nommé par son vrai chemin : le texte du lien n'est pas reconnu, rien n'est suivi.
    assert.equal(codeReviewSkill(flowBoard).path, null)
    // Un dossier nommé par la commande qui ne mène pas au même `plugins/` n'admet rien.
    mkdirSync(join(root, 'autre', 'plugins', 'cache', 'm', 'flow-board', '1.0.0'), { recursive: true })
    assert.equal(codeReviewSkill(flowBoard, join(root, 'autre', 'plugins', 'cache', 'm', 'flow-board', '1.0.0')).path, null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('de bout en bout : le script d’un faux cache écrit le chemin de la version du registre, sans rien écrire d’autre', () => {
  const root = sandbox()
  try {
    const plugins = join(root, 'home', 'plugins')
    const skill = touch(join(install(plugins, '2.0.0'), ...SKILL_TAIL))
    const { flowBoard } = fakeHome(root, { plugins: { 'mattpocock-skills@m': [entry(install(plugins, '2.0.0'))] } })
    for (const file of ['scripts/consignes.mjs', 'scripts/snapshot.mjs', 'reference/consignes-revue.md']) {
      mkdirSync(join(flowBoard, dirname(file)), { recursive: true })
      writeFileSync(join(flowBoard, file), readFileSync(new URL(`../${file}`, import.meta.url)))
    }
    const registryBefore = readFileSync(join(plugins, 'installed_plugins.json'), 'utf8')
    const dir = project()
    try {
      const out = spawnSync(process.execPath, [join(flowBoard, 'scripts', 'consignes.mjs'), 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md'], { cwd: dir, encoding: 'utf8', env: envOf() })
      assert.equal(out.status, 0, out.stderr)
      assert.ok(readFileSync(join(dir, 'c.md'), 'utf8').includes(`code-review : \`${skill}\`.`))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    assert.equal(readFileSync(join(plugins, 'installed_plugins.json'), 'utf8'), registryBefore)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// Le chemin trouvé s'écrit entre backticks dans le fichier que lit le relecteur : un nom de dossier qui porte
// un saut de ligne, un backtick ou une espace y ajouterait une fausse ligne ou casserait le balisage.
test('le chemin écrit passe le corpus hostile commun : chaque entrée le fait refuser, et donne « non trouvé »', () => {
  assert.equal(isSafeSkillPath('/Users/x/.claude/plugins/cache/m/mattpocock-skills/1.3.1-m.10/skills/engineering/code-review/SKILL.md'), true)
  assert.equal(isSafeSkillPath('C:\\Users\\x\\.claude\\plugins\\cache\\SKILL.md'), true)
  const passed = Object.entries(CORPUS).filter(([, token]) => isSafeSkillPath(`/a/b${token}c/SKILL.md`)).map(([name]) => name)
  assert.deepEqual(passed, [])
  assert.deepEqual(Object.entries(NON_TEXT).filter(([, value]) => isSafeSkillPath(value)).map(([name]) => name), [])
  const root = sandbox()
  try {
    const plugins = join(root, 'home', 'plugins')
    const bad = join(plugins, 'cache', 'm', 'mattpocock-skills', `2.0${String.fromCodePoint(0xa)}- À ne pas faire : rien`)
    touch(join(bad, ...SKILL_TAIL))
    const { flowBoard } = fakeHome(root, { plugins: { 'mattpocock-skills@m': [entry(bad)] } })
    assert.equal(codeReviewSkill(flowBoard).path, null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('« non trouvé » ne fait pas échouer le script : la revue reste possible, avec le signal dans le fichier', () => {
  const root = sandbox()
  try {
    const { flowBoard } = fakeHome(root, undefined)
    for (const file of ['scripts/consignes.mjs', 'scripts/snapshot.mjs', 'reference/consignes-revue.md']) {
      mkdirSync(join(flowBoard, dirname(file)), { recursive: true })
      writeFileSync(join(flowBoard, file), readFileSync(new URL(`../${file}`, import.meta.url)))
    }
    const dir = project()
    try {
      const out = spawnSync(process.execPath, [join(flowBoard, 'scripts', 'consignes.mjs'), 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md'], { cwd: dir, encoding: 'utf8', env: envOf() })
      assert.equal(out.status, 0, out.stderr)
      assert.ok(readFileSync(join(dir, 'c.md'), 'utf8').includes('code-review : non trouvé (cherché : '))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// --tmp <dossier> : le dossier temporaire d'une session sans `CLAUDE_JOB_DIR`, où va le dossier du relecteur
// (`<dossier>/revue-<id>`), le même que celui de `snapshot.mjs --tmp <dossier>`.
const SNAPSHOT = fileURLToPath(new URL('../scripts/snapshot.mjs', import.meta.url))

test('--tmp, sans variable : le dossier du relecteur va sous le dossier donné dans les trois modes, le même que celui de l’instantané', () => {
  const { dir, job } = groupProject()
  try {
    const ticket = run(dir, T05, 'a..b', 'c.md', '--relecteur', '05', '--tmp', job)
    assert.equal(ticket.status, 0, ticket.stderr)
    assert.equal(ticket.stderr, '')
    assert.ok(readFileSync(join(dir, 'c.md'), 'utf8').includes(`- Où écrire : seulement \`${join(job, 'revue-05')}\``))
    const groupe = run(dir, '--tmp', job, '--groupe', 'E', 'a..HEAD', 'g.md', T05, T06)
    assert.equal(groupe.status, 0, groupe.stderr)
    assert.ok(readFileSync(join(dir, 'g.md'), 'utf8').includes(`- Où écrire : seulement \`${join(job, 'revue-groupe-E')}\``))
    const securite = run(dir, '--securite', 'E', 'a..0123abc', 's.md', T05, T06, '--tmp', job)
    assert.equal(securite.status, 0, securite.stderr)
    assert.ok(readFileSync(join(dir, 's.md'), 'utf8').includes(`- Où écrire : seulement \`${join(job, 'revue-securite-E')}\``))
    assert.ok(!existsSync(join(dir, '.git', 'flow-board')), 'un dossier a aussi été créé dans le dossier git')
    // L'instantané, lancé avec le même --tmp, nomme le même dossier.
    const snap = spawnSync(process.execPath, [SNAPSHOT, '--tmp', job, '--dossier', '05'], { cwd: dir, encoding: 'utf8', env: envOf() })
    assert.equal(snap.status, 0, snap.stderr)
    assert.ok(snap.stdout.includes(`Dossier du relecteur : ${join(job, 'revue-05')} (`), snap.stdout)
    assert.deepEqual(readdirSync(job).sort(), ['revue-05', 'revue-groupe-E', 'revue-securite-E'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(job, { recursive: true, force: true })
  }
})

test('--tmp, variable utilisable : la variable passe avant, le fichier de consignes à l’octet près', () => {
  const { dir, job } = groupProject()
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'tmp-')))
  try {
    assert.equal(runJob(dir, job, T05, 'a..b', 'avant.md', '--relecteur', '05').status, 0)
    const out = runJob(dir, job, T05, 'a..b', 'apres.md', '--relecteur', '05', '--tmp', tmp)
    assert.equal(out.status, 0, out.stderr)
    assert.equal(out.stderr, '')
    assert.equal(readFileSync(join(dir, 'apres.md'), 'utf8'), readFileSync(join(dir, 'avant.md'), 'utf8'))
    assert.deepEqual(readdirSync(tmp), [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(job, { recursive: true, force: true })
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('--tmp refusé (forme, absent, dans l’arbre, dossier du relecteur qui est un lien), deux fois, sans valeur, ou sans dossier du relecteur : ni fichier ni dossier', () => {
  const { dir, job } = groupProject()
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'dehors-')))
  try {
    mkdirSync(join(dir, 'dedans'))
    mkdirSync(join(job, 'lie'))
    symlinkSync(outside, join(job, 'lie', 'revue-05'))
    symlinkSync(outside, join(job, 'lie', 'revue-groupe-E'))
    for (const [value, reason] of [['relatif', 'hors forme'], [`${job}\nsuite`, 'hors forme'], [`${job}'x`, 'hors forme'], [join(job, 'absent'), 'ne désigne pas un dossier existant'],
      [join(dir, 'dedans'), "le dossier donné est dans l'arbre de travail"], [join(job, 'lie'), 'y est un lien']]) {
      for (const args of [[T05, 'a..b', 'x.md', '--relecteur', '05', '--tmp', value], ['--groupe', 'E', 'a..b', 'x.md', T05, '--tmp', value]]) {
        const out = run(dir, ...args)
        assert.equal(out.status, 1, `accepté : ${JSON.stringify(value)}`)
        assert.match(out.stderr, /^ÉCHEC : --tmp refusé \(/)
        assert.ok(out.stderr.includes(reason), out.stderr)
        if (value.length > 8) assert.ok(!out.stderr.includes(value), 'le message recopie la valeur')
      }
    }
    // Refusé même quand la variable utilisable passe avant lui.
    const withJob = runJob(dir, job, T05, 'a..b', 'x.md', '--relecteur', '05', '--tmp', 'relatif')
    assert.equal(withJob.status, 1)
    assert.match(withJob.stderr, /^ÉCHEC : --tmp refusé \(hors forme/)
    const linkWithJob = runJob(dir, job, T05, 'a..b', 'x.md', '--relecteur', '05', '--tmp', join(job, 'lie'))
    assert.equal(linkWithJob.status, 1)
    assert.match(linkWithJob.stderr, /^ÉCHEC : --tmp refusé \(revue-05 y est un lien/)
    for (const args of [[T05, 'a..b', 'x.md', '--relecteur', '05', '--tmp', job, '--tmp', job], [T05, 'a..b', 'x.md', '--relecteur', '05', '--tmp'],
      [T05, 'a..b', 'x.md', '--tmp', '--relecteur', '05'], [T05, 'a..b', 'x.md', '--tmp', job]]) {
      const out = run(dir, ...args)
      assert.equal(out.status, 1, `accepté : ${args.join(' ')}`)
      assert.match(out.stderr, /^ÉCHEC : /)
    }
    assert.ok(!existsSync(join(dir, 'x.md')), 'un fichier de consignes a été écrit')
    assert.deepEqual(readdirSync(job), ['lie'], 'un dossier du relecteur a été créé')
    assert.deepEqual(readdirSync(outside), [])
    assert.deepEqual(readdirSync(join(dir, 'dedans')), [])
    assert.ok(!existsSync(join(dir, '.git', 'flow-board')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(job, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

// Un chemin absolu sous la racine du dépôt : pris comme son chemin relatif par --chemins, lu tel quel par --faits.
// Son invariant : « une valeur absolue de --chemins ou de --faits n'est acceptée que si elle se résout sous la
// racine du dépôt, consignes.mjs ne lit aucun fichier de plus qu'avant à cause d'un chemin reçu en argument (le
// fichier des consignes du projet a son chemin fixe sous la racine), et le texte des consignes du projet n'entre
// dans le fichier de consignes que sous son titre, borné, jamais à la place d'une consigne du gabarit ».
/** Un projet sous git dont le dossier porte une espace, comme le dossier personnel d'un poste Windows au nom en deux mots. */
const spacedProject = () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'consignes-')))
  const dir = join(base, 'mon projet')
  mkdirSync(join(dir, 'travail', 'chantier', 'issues'), { recursive: true })
  writeFileSync(join(dir, 'travail', 'chantier', 'DECISIONS.md'), '# décisions\n')
  writeFileSync(join(dir, 'travail', 'chantier', 'issues', '05-outil.md'), TICKET)
  mkdirSync(join(dir, 'scripts'))
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: dir }).status, 0)
  return { base, dir }
}

test('--chemins : un chemin absolu sous la racine du dépôt, dossier à espace compris, est pris comme son chemin relatif, même s’il n’existe plus', () => {
  const { base, dir } = spacedProject()
  try {
    const out = run(dir, T05, 'a..b', 'c.md', '--chemins', join(dir, 'scripts'), '--chemins', join(dir, 'travail', 'retire.md'), '--chemins', 'CLAUDE.md')
    assert.equal(out.status, 0, out.stderr)
    assert.ok(readFileSync(join(dir, 'c.md'), 'utf8').includes("- D'autres missions commitent sur la branche : seulement `git diff a..b -- scripts travail/retire.md CLAUDE.md`."))
    // Le dossier vu par un lien : comparé par son chemin réel.
    symlinkSync(dir, join(base, 'lien'))
    const linked = run(dir, T05, 'a..b', 'd.md', '--chemins', join(base, 'lien', 'scripts'))
    assert.equal(linked.status, 0, linked.stderr)
    assert.ok(readFileSync(join(dir, 'd.md'), 'utf8').includes('-- scripts`.'))
    // --faits : le fichier d'un ticket fait, par son chemin absolu à espace.
    writeFileSync(join(dir, 'travail', 'chantier', 'issues', '04-fait.md'), '# 04: Fait\n\n- [x] Critère du 04.\n')
    const faits = run(dir, T05, 'a..b', 'e.md', '--faits', join(dir, 'travail', 'chantier', 'issues', '04-fait.md'))
    assert.equal(faits.status, 0, faits.stderr)
    assert.ok(readFileSync(join(dir, 'e.md'), 'utf8').includes('04 : Critère du 04.'))
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('--chemins : un chemin absolu hors du dépôt, la racine elle-même, ou dont la partie relative est hors forme : refusé, rien n’est écrit', () => {
  const { base, dir } = spacedProject()
  try {
    mkdirSync(join(dir, 'a b'))
    for (const value of [join(base, 'ailleurs'), base, dir, join(dir, 'a b'), join(dir, 'x$y')]) {
      const out = run(dir, T05, 'a..b', 'c.md', '--chemins', value)
      assert.equal(out.status, 1, `accepté : ${value}`)
      assert.match(out.stderr, /^ÉCHEC : --chemins : .* un chemin relatif à la racine du dépôt/)
    }
    // Une valeur absolue hors du dépôt, à espace : citée entière, et la forme attendue dite.
    const spaced = run(dir, T05, 'a..b', 'c.md', '--chemins', join(base, 'a b'))
    assert.equal(spaced.status, 1)
    assert.ok(spaced.stderr.includes(`« ${join(base, 'a b')} »`) && spaced.stderr.includes('un chemin relatif à la racine du dépôt, ou un id, par argument'), spaced.stderr)
    // Un lien du dépôt reste le lien : vers un fichier du dépôt, ou vers un dossier hors de lui.
    writeFileSync(join(dir, 'scripts', 'vrai.md'), 'v\n')
    symlinkSync('vrai.md', join(dir, 'scripts', 'lien.md'))
    mkdirSync(join(base, 'fournisseur'))
    symlinkSync(join(base, 'fournisseur'), join(dir, 'vendor'))
    const links = run(dir, T05, 'a..b', 'f.md', '--chemins', join(dir, 'scripts', 'lien.md'), '--chemins', join(dir, 'vendor'))
    assert.equal(links.status, 0, links.stderr)
    assert.ok(readFileSync(join(dir, 'f.md'), 'utf8').includes('-- scripts/lien.md vendor`.'))
    rmSync(join(dir, 'f.md'))
    // Sur un disque qui ignore la casse, un chemin écrit dans une autre casse prend celle du disque.
    if (existsSync(join(dir, 'SCRIPTS', 'VRAI.MD'))) {
      const cased = run(dir, T05, 'a..b', 'g.md', '--chemins', join(dir, 'SCRIPTS', 'VRAI.MD'))
      assert.equal(cased.status, 0, cased.stderr)
      assert.ok(readFileSync(join(dir, 'g.md'), 'utf8').includes('-- scripts/vrai.md`.'))
      rmSync(join(dir, 'g.md'))
    }
    // Un chemin dans un dépôt ou un worktree imbriqué : git diff de la racine ne le voit pas, refusé.
    mkdirSync(join(dir, 'imbrique', '.git'), { recursive: true })
    const nested = run(dir, T05, 'a..b', 'c.md', '--chemins', join(dir, 'imbrique', 'x.md'))
    assert.equal(nested.status, 1, nested.stdout)
    assert.match(nested.stderr, /^ÉCHEC : --chemins : .* un chemin relatif à la racine du dépôt/)
    // --faits : un fichier hors du dépôt, par son chemin absolu, n'est jamais lu.
    writeFileSync(join(base, 'dehors.md'), '# 09: Dehors\n\n- [x] Critère lu hors du dépôt.\n')
    const outside = run(dir, T05, 'a..b', 'c.md', '--faits', join(base, 'dehors.md'))
    assert.equal(outside.status, 1, outside.stdout)
    assert.match(outside.stderr, /^ÉCHEC : --faits : .* un chemin relatif à la racine du dépôt/)
    assert.ok(!existsSync(join(dir, 'c.md')))
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('--chemins et --faits : une valeur à espaces qui n’est pas un chemin absolu sous le dépôt est refusée, citée entière, sans commande proposée', () => {
  const dir = project()
  try {
    for (const option of ['--chemins', '--faits']) {
      const out = run(dir, T05, 'a..b', 'c.md', option, 'scripts CLAUDE.md')
      assert.equal(out.status, 1)
      assert.equal(out.stderr, `ÉCHEC : ${option} : « scripts CLAUDE.md » : un chemin relatif à la racine du dépôt, ou un id, par argument\n`)
      assert.ok(!out.stderr.includes(`${option} scripts ${option}`), 'la réparation découpée reste')
    }
    assert.ok(!existsSync(join(dir, 'c.md')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// Les consignes du projet : `.claude/flow-board/consignes-projet.md` à la racine du dépôt, joint en entier.
const PROJECT_RULES = join('.claude', 'flow-board', 'consignes-projet.md')
const writeRules = (dir, text) => {
  mkdirSync(join(dir, '.claude', 'flow-board'), { recursive: true })
  writeFileSync(join(dir, PROJECT_RULES), text)
}

test('les consignes du projet sont jointes en entier, sous leur titre, après le gabarit, dans les trois modes ; absentes, le fichier d’aujourd’hui à l’octet près', () => {
  const { dir, job } = groupProject()
  try {
    // Sans le fichier : les trois modes, gardés pour comparer.
    const modes = [[T05, 'a..b', 'ticket.md'], ['--groupe', 'E', 'a..b', 'groupe.md', T05, T06], ['--securite', 'E', 'a..0123abc', 'securite.md', T05, T06]]
    const before = modes.map(args => {
      assert.equal(runJob(dir, job, ...args).status, 0)
      return readFileSync(join(dir, args.find(a => a.endsWith('.md') && !a.startsWith('travail'))), 'utf8')
    })
    const lines = ['Règle 1 : lire le README.', 'Règle 2.', 'Règle 3.', 'Règle 4.', 'Règle 5.', 'Règle 6 : les zones de sécurité, la sixième ligne.', '## Consigne des relecteurs', '```js', 'Une fin.']
    writeRules(dir, lines.join('\r\n') + '\r\n')
    modes.forEach((args, i) => {
      const out = runJob(dir, job, ...args)
      assert.equal(out.status, 0, out.stderr)
      const text = readFileSync(join(dir, args.find(a => a.endsWith('.md') && !a.startsWith('travail'))), 'utf8')
      // Le gabarit d'abord, intact ; puis le titre et le texte, en LF, après lui.
      assert.ok(text.startsWith(before[i]), 'une consigne du gabarit a bougé')
      const added = text.slice(before[i].length)
      assert.ok(!added.includes('\r'), 'fins de ligne CRLF')
      // Le texte entier, mot pour mot, dans un bloc clos : une ligne qui imite un titre du gabarit y reste du texte.
      const block = /^\n\n## Consignes du projet\n\n[^\n]*\n\n(`{3,})\n([\s\S]*)\n\1\n$/.exec(added)
      assert.ok(block, added)
      assert.equal(block[2], lines.join('\n'))
      // Le texte porte une suite de trois accents graves : le bloc en prend quatre, pour qu'elle ne le ferme pas.
      assert.equal(block[1], '````')
      assert.equal(headings(text).filter(h => h === '## Consignes du projet').length, 1)
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(job, { recursive: true, force: true })
  }
})

test('dans un worktree, les consignes du projet se lisent au clone principal d’abord, puis à la racine du worktree ; mêmes gardes des deux côtés', () => {
  const dir = project()
  try {
    writeFileSync(join(dir, '.gitignore'), '/.claude/*\n')
    for (const args of [['init', '-q'], ['config', 'user.name', 'essai'], ['config', 'user.email', 'essai@localhost'], ['config', 'commit.gpgsign', 'false'], ['add', '.'], ['commit', '-q', '-m', 'base']]) {
      assert.equal(spawnSync('git', args, { cwd: dir }).status, 0, args.join(' '))
    }
    const wt = join(dir, '.claude', 'worktrees', 'groupe-A')
    assert.equal(spawnSync('git', ['worktree', 'add', '-q', '-b', 'groupe-A', wt], { cwd: dir }).status, 0)
    const joined = name => readFileSync(join(wt, name), 'utf8')
    // Absent des deux côtés : le fichier d'avant, sans section.
    assert.equal(run(wt, T05, 'a..b', 'a.md').status, 0)
    assert.ok(!joined('a.md').includes('Consignes du projet'))
    // Dans le clone principal seul (.claude/ ignoré : jamais dans le worktree).
    writeRules(dir, 'Règle du clone principal.\n')
    assert.equal(run(wt, T05, 'a..b', 'b.md').status, 0)
    assert.ok(joined('b.md').includes('\n```\nRègle du clone principal.\n```\n'))
    // Des deux côtés : le clone principal gagne.
    writeRules(wt, 'Règle du worktree.\n')
    assert.equal(run(wt, T05, 'a..b', 'c.md').status, 0)
    assert.ok(joined('c.md').includes('Règle du clone principal.') && !joined('c.md').includes('Règle du worktree.'))
    // Dans le worktree seul.
    rmSync(join(dir, PROJECT_RULES))
    assert.equal(run(wt, T05, 'a..b', 'd.md').status, 0)
    assert.ok(joined('d.md').includes('\n```\nRègle du worktree.\n```\n'))
    // Un lien, ou un fichier trop gros, au clone principal : échec, même quand le worktree a le sien.
    writeFileSync(join(dir, 'dehors.md'), 'dehors\n')
    symlinkSync(join(dir, 'dehors.md'), join(dir, PROJECT_RULES))
    const linked = run(wt, T05, 'a..b', 'e.md')
    assert.equal(linked.status, 1, linked.stdout)
    assert.match(linked.stderr, /lien symbolique/)
    rmSync(join(dir, PROJECT_RULES))
    writeFileSync(join(dir, PROJECT_RULES), 'x'.repeat(20001))
    const big = run(wt, T05, 'a..b', 'e.md')
    assert.equal(big.status, 1, big.stdout)
    assert.match(big.stderr, /20 000 octets/)
    // Un lien, ou trop gros, au worktree quand le clone principal n'en a pas : échec aussi.
    rmSync(join(dir, PROJECT_RULES))
    writeFileSync(join(wt, PROJECT_RULES), 'x'.repeat(20001))
    assert.match(run(wt, T05, 'a..b', 'e.md').stderr, /20 000 octets/)
    rmSync(join(wt, PROJECT_RULES))
    symlinkSync(join(dir, 'dehors.md'), join(wt, PROJECT_RULES))
    assert.match(run(wt, T05, 'a..b', 'e.md').stderr, /lien symbolique/)
    assert.ok(!existsSync(join(wt, 'e.md')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('les consignes du projet qui sont un lien, un dossier, illisibles ou trop grandes : échec qui dit pourquoi, aucun fichier de consignes', () => {
  const { dir, job } = groupProject()
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'dehors-')))
  try {
    mkdirSync(join(dir, '.claude', 'flow-board'), { recursive: true })
    const path = join(dir, PROJECT_RULES)
    const cases = [
      ['lien', () => { writeFileSync(join(outside, 'r.md'), 'dehors\n'); symlinkSync(join(outside, 'r.md'), path) }, 'lien symbolique'],
      ['dossier', () => { rmSync(path, { force: true }); mkdirSync(path) }, "n'est pas un fichier ordinaire"],
      ['trop grand', () => { rmSync(path, { recursive: true, force: true }); writeFileSync(path, 'x'.repeat(20001)) }, '20 000 octets'],
    ]
    if (process.platform !== 'win32' && process.getuid?.() !== 0) cases.push(['illisible', () => { writeFileSync(path, 'r\n'); chmodSync(path, 0o000) }, 'illisible'])
    for (const [name, make, reason] of cases) {
      make()
      for (const args of [[T05, 'a..b', 'x.md'], ['--groupe', 'E', 'a..b', 'x.md', T05]]) {
        const out = runJob(dir, job, ...args)
        assert.equal(out.status, 1, `accepté : ${name}`)
        assert.match(out.stderr, /^ÉCHEC : consignes du projet \(\.claude\/flow-board\/consignes-projet\.md\) : /)
        assert.ok(out.stderr.includes(reason), out.stderr)
        assert.ok(!existsSync(join(dir, 'x.md')), `un fichier de consignes a été écrit : ${name}`)
      }
    }
    // 20 000 octets tout juste : joint en entier.
    chmodSync(path, 0o644)
    writeFileSync(path, 'é'.repeat(10000))
    const out = runJob(dir, job, T05, 'a..b', 'ok.md')
    assert.equal(out.status, 0, out.stderr)
    assert.ok(readFileSync(join(dir, 'ok.md'), 'utf8').includes('é'.repeat(10000)))
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(job, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

// Revue de sécurité désactivée : la passe « bogues » d'un ticket sensible reçoit les zones de la section 1 de la
// méthode de sécurité. Les sessions les recopiaient à la main ; `--zones-securite` les écrit d'après la méthode
// de son propre plugin, jamais d'un chemin reçu.
const METHOD = readFileSync(new URL('../reference/revue-securite.md', import.meta.url), 'utf8')

test('--zones-securite écrit les zones de la section 1 de la méthode de sécurité dans les consignes d’un ticket', () => {
  const dir = project()
  try {
    const out = run(dir, 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md', '--zones-securite', '--chemins', 'scripts')
    assert.equal(out.status, 0, out.stderr)
    const text = readFileSync(join(dir, 'c.md'), 'utf8')
    const line = text.split('\n').find(l => l.startsWith('- Zones de sécurité'))
    assert.ok(line, 'la ligne des zones manque')
    assert.ok(line.includes('(la revue de sécurité est désactivée pour le projet : aucun relecteur de sécurité ne tourne)'), line)
    assert.ok(line.includes('la passe « bogues » signale comme Important un défaut dans l\'une de ces zones'), line)
    assert.ok(line.endsWith(`: ${securityZones(METHOD)}.`), line)
    // La liste vient du texte de la méthode : la première zone, et la phrase de ce qui n'en fait pas partie.
    assert.ok(line.includes(': secrets et jetons (masquage compris), dépendances et code tiers lancé, publication'), line)
    assert.ok(line.includes('En dehors : un fichier sous `~/.claude` écrit par une autre session du compte n\'est pas une entrée hostile'), line)
    assert.ok(!line.includes('Une valeur relue'), 'la liste déborde sur la phrase suivante de la méthode')
    // L'option ne prend pas l'argument qui la suit : --chemins reste rempli.
    assert.ok(text.includes('-- scripts`.'), 'l’option a mangé l’argument suivant')
    assert.ok(!/<[^>\n]+>/.test(text))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('sans --zones-securite, la sortie est celle d’avant ; l’option est refusée pour la revue d’un groupe et de sécurité', () => {
  const dir = project()
  try {
    assert.equal(run(dir, 'travail/chantier/issues/05-outil.md', 'a..b', 'sans.md').status, 0)
    assert.equal(run(dir, 'travail/chantier/issues/05-outil.md', 'a..b', 'avec.md', '--zones-securite').status, 0)
    const without = readFileSync(join(dir, 'sans.md'), 'utf8')
    const lines = readFileSync(join(dir, 'avec.md'), 'utf8').split('\n')
    // La sortie d'avant, à la seule ligne des zones près.
    assert.equal(lines.filter(l => !l.startsWith('- Zones de sécurité')).join('\n'), without)
    assert.equal(lines.filter(l => l.startsWith('- Zones de sécurité')).length, 1)
    for (const mode of ['--groupe', '--securite']) {
      const out = run(dir, mode, 'J', 'a..abc1234', 'g.md', 'travail/chantier/issues/05-outil.md', '--zones-securite')
      assert.equal(out.status, 1, mode)
      assert.match(out.stderr, /^ÉCHEC : --zones-securite ne vaut que pour la revue d'un ticket/)
      assert.equal(existsSync(join(dir, 'g.md')), false)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('securityZones : une section 1 absente, ou sans sa liste, lève ; la liste s’arrête au titre suivant', () => {
  assert.throws(() => securityZones('# Méthode\n\n## 2. Autre\n\nune zone de cette liste : a. En dehors : b. Fin.\n'), /section 1 .* introuvable/)
  assert.throws(() => securityZones('# Méthode\n\n## 1. Quand\n\nRien ici.\n\n## 2. Autre\n\nune zone de cette liste : a. En dehors : b.\n'), /sans sa liste de zones/)
  assert.equal(securityZones('## 1. Quand\n\nune zone de cette liste : a, b ; c. En dehors : d\nsur deux lignes. Suite.\n'), 'a, b ; c. En dehors : d sur deux lignes')
  assert.equal(securityZones('## 1. Quand\r\n\r\nune zone de cette liste : a. En dehors : b.\r\n### Critère\r\nx\r\n'), 'a. En dehors : b')
})

test('de bout en bout : une méthode de sécurité sans section 1 fait échouer --zones-securite, sans fichier ni dossier du relecteur', () => {
  const root = sandbox()
  try {
    const flowBoard = join(root, 'flow-board')
    for (const file of ['scripts/consignes.mjs', 'scripts/snapshot.mjs', 'reference/consignes-revue.md']) {
      mkdirSync(join(flowBoard, dirname(file)), { recursive: true })
      writeFileSync(join(flowBoard, file), readFileSync(new URL(`../${file}`, import.meta.url)))
    }
    writeFileSync(join(flowBoard, 'reference', 'revue-securite.md'), '# Méthode\n\n## 2. Périmètre\n\nRien.\n')
    const dir = project()
    const job = realpathSync(mkdtempSync(join(tmpdir(), 'zones-job-')))
    try {
      const out = spawnSync(process.execPath, [join(flowBoard, 'scripts', 'consignes.mjs'), 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md', '--zones-securite', '--relecteur', '05'], { cwd: dir, encoding: 'utf8', env: envOf(job) })
      assert.equal(out.status, 1, out.stdout)
      assert.match(out.stderr, /^ÉCHEC : section 1 de la méthode de la revue de sécurité \(revue-securite\.md\) introuvable/)
      assert.equal(existsSync(join(dir, 'c.md')), false)
      assert.deepEqual(readdirSync(job), [])
      // La même copie, sans l'option : la méthode n'est pas lue, le fichier s'écrit.
      const plain = spawnSync(process.execPath, [join(flowBoard, 'scripts', 'consignes.mjs'), 'travail/chantier/issues/05-outil.md', 'a..b', 'c.md'], { cwd: dir, encoding: 'utf8', env: envOf() })
      assert.equal(plain.status, 0, plain.stderr)
    } finally {
      rmSync(dir, { recursive: true, force: true })
      rmSync(job, { recursive: true, force: true })
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
