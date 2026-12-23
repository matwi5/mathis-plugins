// Le script de lancement d'un worker de groupe (scripts/lancer-worker.mjs), lancé par node dans un dossier
// temporaire à lui, avec un faux `claude` (dans le seul dossier de son PATH) qui garde les arguments reçus : ce qu'il lance pour
// un brief et sa fiche en forme, et chacun de ses refus, qui n'appelle jamais ce programme.
//
// Un test Node (node --test, lancé par scripts/check.sh).

import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { isSafeWorktreeName } from '../scripts/fermeture.mjs'
import { ADDITION_MAX_BYTES, CARD_EFFORTS, CARD_MODELS, GROUP_FORM, LINE_BREAKING, MISSION_FORM, PERMISSION_MODES, TEXT_MAX, TITLE_MAX, commandLength, findClaude, isCardTitle, isForeign, launchEffort, parseBriefName, tempDirForm, tempDirs } from '../scripts/lancer-worker.mjs'
import { ch, CORPUS, LINE_BREAKERS, NON_TEXT } from './corpus.mjs'

const SCRIPT = fileURLToPath(new URL('../scripts/lancer-worker.mjs', import.meta.url))
const HOOKS = new URL('../hooks/', import.meta.url)

const MISSION = 'm1-x2'
const BRIEF = `flow-board-brief-${MISSION}-A-1700000000000.md`
const TITLE = 'Boutique · Groupe A · Code'
const CARD = { mission: MISSION, group: 'A', at: 1699999999000, seq: 1, title: TITLE, worktree: 'groupe-boutique-A', model: 'opus', effort: 'medium' }
const TEXT = 'Background — tu es le worker du groupe A.\nSuis la procédure.\n'

/**
 * Le monde d'un test : un dossier temporaire du système à lui (`tmp`, donné au script par TMPDIR), le brief et sa
 * fiche dedans, et un faux `claude` dans un dossier à lui (`bins`, le seul dossier du PATH d'un test, avec un lien
 * vers node pour son shebang : le vrai `claude` du poste n'y est jamais trouvé) qui écrit ses arguments dans `record`
 * (hors de `tmp`), imprime la ligne
 * « backgrounded » et sort avec le code de LW_CODE.
 */
const world = (card = CARD, text = TEXT) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'lancer-worker-')))
  const tmp = join(root, 'tmp')
  mkdirSync(tmp)
  const brief = join(tmp, BRIEF)
  writeFileSync(brief, text)
  if (card !== null) writeFileSync(brief.replace(/\.md$/, '.json'), typeof card === 'string' ? card : JSON.stringify(card))
  const record = join(root, 'args.json')
  const bins = join(root, 'bin')
  mkdirSync(bins)
  const bin = join(bins, 'claude')
  writeFileSync(
    bin,
    `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(process.env.LW_RECORD, JSON.stringify(process.argv.slice(2)))\nprocess.stdout.write('backgrounded · abc12345 · ' + process.argv[4] + '\\n')\nprocess.stderr.write('note de claude\\n')\nif (process.env.LW_SIGNAL) process.kill(process.pid, process.env.LW_SIGNAL)\nelse process.exit(Number(process.env.LW_CODE || 0))\n`,
  )
  chmodSync(bin, 0o755)
  // Le shebang du faux `claude` (`env node`) trouve node dans ce même dossier.
  symlinkSync(process.execPath, join(bins, 'node'))
  return { root, tmp, brief, record, bin, bins }
}

/**
 * Lance le script. Le PATH d'un test n'a que le dossier du faux `claude` : ni le PATH du poste ni le dossier de node,
 * où le vrai `claude` pourrait être trouvé et lancé si le faux ne partait pas. `cwd` : le dossier courant du script.
 */
const run = (s, args, env = {}, cwd) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', ...(cwd === undefined ? {} : { cwd }), env: { ...process.env, TMPDIR: s.tmp, TEMP: '', TMP: '', FLOW_BOARD_CLAUDE: '', PATH: s.bins, LW_RECORD: s.record, ...env } })

/** Les arguments que le faux `claude` a reçus, ou null s'il n'a pas été appelé. */
const received = s => (existsSync(s.record) ? JSON.parse(readFileSync(s.record, 'utf8')) : null)

const within = fn => {
  const made = []
  const make = (...args) => {
    const s = world(...args)
    made.push(s)
    return s
  }
  try {
    return fn(make)
  } finally {
    for (const s of made) rmSync(s.root, { recursive: true, force: true })
  }
}

/** Un refus : code 2, la raison sur la sortie d'erreur, rien sur la sortie standard, et le programme jamais appelé. */
const refuses = (s, args, why, env = {}) => {
  const out = run(s, args, env)
  assert.equal(out.status, 2, `${JSON.stringify(args)} : ${out.stderr}`)
  assert.match(out.stderr, /^REFUS : /)
  assert.match(out.stderr, why)
  assert.match(out.stderr, /rien n'est lancé\n$/)
  assert.equal(out.stdout, '')
  assert.equal(received(s), null, 'le programme ne doit pas être appelé')
}

test('un brief et sa fiche en forme : claude --bg avec le titre, le modèle, l’effort et le worktree de la fiche, puis le texte du brief ; sa sortie et son code tels quels', () =>
  within(make => {
    const s = make()
    const out = run(s, [s.brief])
    assert.equal(out.status, 0, out.stderr)
    assert.deepEqual(received(s), ['--bg', '-n', TITLE, '--model', 'opus', '--effort', 'medium', '-w', 'groupe-boutique-A', TEXT.replace(/\n$/, '')])
    // La ligne que le tableau de bord relève, sans une ligne de plus ; la sortie d'erreur de claude passe aussi.
    assert.equal(out.stdout, `backgrounded · abc12345 · ${TITLE}\n`)
    assert.equal(out.stderr, 'note de claude\n')
    // Le code de claude --bg est rendu.
    const failed = run(s, [s.brief], { LW_CODE: '7' })
    assert.equal(failed.status, 7)
    assert.equal(failed.stdout, `backgrounded · abc12345 · ${TITLE}\n`)
  }))

test('le dossier temporaire nommé sous un lien et avec une barre finale (TMPDIR du Mac) : le brief donné par son chemin réel part', () =>
  within(make => {
    const s = make()
    // Comme /var/folders/…/T/ sous macOS : un parent du dossier nommé est un lien, pas le dossier lui-même.
    const link = join(s.root, 'lien')
    symlinkSync(s.root, link)
    assert.equal(run(s, [s.brief], { TMPDIR: `${link}/tmp/` }).status, 0)
    assert.notEqual(received(s), null)
    // Le brief donné par le chemin à lien se résout au même dossier.
    rmSync(s.record)
    assert.equal(run(s, [join(link, 'tmp', BRIEF)], { TMPDIR: `${link}/tmp/` }).status, 0)
    assert.notEqual(received(s), null)
    // Sans TMPDIR, TEMP puis TMP le nomment (Windows), et des blancs de bord ne comptent pas, comme dans le mod.
    rmSync(s.record)
    assert.equal(run(s, [s.brief], { TMPDIR: '', TEMP: s.tmp }).status, 0)
    assert.notEqual(received(s), null)
    rmSync(s.record)
    assert.equal(run(s, [s.brief], { TMPDIR: '  ', TMP: ` ${s.tmp} ` }).status, 0)
    assert.notEqual(received(s), null)
  }))

test('la première variable posée décide, comme dans le mod : un TMPDIR qui ne convient pas ne laisse pas la main à TEMP ni à TMP', () =>
  within(make => {
    const s = make()
    // Le mod n'écrit alors aucun brief : un brief trouvé dans le dossier de TEMP n'est pas le sien.
    refuses(s, [s.brief], /hors du dossier temporaire du système/, { TMPDIR: join(s.root, 'absent'), TEMP: s.tmp, TMP: s.tmp })
    refuses(s, [s.brief], /hors du dossier temporaire du système/, { TMPDIR: '', TEMP: join(s.root, 'absent'), TMP: s.tmp })
    assert.deepEqual(tempDirs({ TMPDIR: s.tmp, TEMP: s.root, TMP: s.root }), [s.tmp])
    assert.deepEqual(tempDirs({ TEMP: s.tmp, TMP: s.root }), [s.tmp])
    assert.deepEqual(tempDirs({ TMP: s.tmp }), [s.tmp])
  }))

test('un dossier temporaire hors de la forme du mod (relatif, la racine, à segment « .. », à signe du shell, trop long) ne compte pas', () =>
  within(make => {
    const s = make()
    assert.equal(tempDirForm(`${s.tmp}//`), s.tmp)
    assert.equal(tempDirForm('C:\\Users\\moi\\AppData\\Local\\Temp\\'), 'C:/Users/moi/AppData/Local/Temp')
    for (const named of ['tmp', './tmp', '/', 'C:\\', '//serveur/partage', '\\\\serveur\\partage', `${s.tmp}/../tmp`, `${s.tmp}/./`, `${s.root}//tmp`, "/tmp/l'essai", '/tmp/$HOME', '/tmp/`id`', `/tmp/a${ch(0x202e)}b`, `/tmp/a\nb`, `/${'a'.repeat(300)}`, 7, null]) {
      assert.equal(tempDirForm(named), null, JSON.stringify(named))
      assert.deepEqual(tempDirs({ TMPDIR: named }), [], JSON.stringify(named))
    }
    // Un dossier nommé par un segment « .. » qui mène pourtant au bon endroit : refusé, comme le mod ne l'aurait pas pris.
    refuses(s, [s.brief], /hors du dossier temporaire du système/, { TMPDIR: `${s.tmp}/../tmp` })
  }))

test('un dossier temporaire nommé qui est lui-même un lien, ou aucune variable : pas de dossier temporaire, le brief est refusé (jamais de repli sur le /tmp commun)', () =>
  within(make => {
    // Comme TMPDIR=/tmp sous macOS, un lien vers le /private/tmp commun à tous les comptes : le mod n'y écrit pas.
    const linked = make()
    const link = join(linked.root, 'lien')
    symlinkSync(linked.tmp, link)
    for (const named of [link, `${link}/`]) refuses(linked, [linked.brief], /hors du dossier temporaire du système/, { TMPDIR: named })
    // Sans TMPDIR, TEMP ni TMP : pas de repli sur le dossier temporaire de Node.
    const bare = make()
    refuses(bare, [bare.brief], /hors du dossier temporaire du système/, { TMPDIR: '' })
    assert.deepEqual(tempDirs({}), [])
    assert.deepEqual(tempDirs({ TMPDIR: '', TEMP: '', TMP: '' }), [])
    assert.deepEqual(tempDirs({ TMPDIR: link, TEMP: join(linked.root, 'absent'), TMP: linked.brief }), [])
    assert.deepEqual(tempDirs({ TMPDIR: `${linked.tmp}/`, TEMP: linked.tmp }), [linked.tmp])
  }))

test('un fichier d’un autre compte que celui du script n’est pas lu', () => {
  assert.equal(isForeign({ uid: 0 }, 501), true)
  assert.equal(isForeign({ uid: 501 }, 501), false)
  // Sans uid (Windows), aucun fichier n'est tenu pour étranger.
  assert.equal(isForeign({ uid: 0 }, null), false)
  if (typeof process.getuid === 'function') assert.equal(isForeign({ uid: process.getuid() + 1 }), true)
})

test('une fiche sans worktree (un dossier sans git) : la même commande sans -w', () =>
  within(make => {
    const { worktree, ...card } = CARD
    const s = make(card)
    assert.equal(run(s, [s.brief]).status, 0)
    assert.deepEqual(received(s), ['--bg', '-n', TITLE, '--model', 'opus', '--effort', 'medium', TEXT.replace(/\n$/, '')])
  }))

test('le modèle et l’effort de la fiche passent tels quels (Sonnet high, Haiku low, Opus xhigh imposé)', () =>
  within(make => {
    const sonnet = make({ ...CARD, model: 'sonnet', effort: 'high' })
    run(sonnet, [sonnet.brief])
    assert.deepEqual(received(sonnet).slice(3, 7), ['--model', 'sonnet', '--effort', 'high'])
    const haiku = make({ ...CARD, model: 'haiku', effort: 'low' })
    run(haiku, [haiku.brief])
    assert.deepEqual(received(haiku).slice(3, 7), ['--model', 'haiku', '--effort', 'low'])
    const xhigh = make({ ...CARD, effort: 'xhigh' })
    run(xhigh, [xhigh.brief])
    assert.deepEqual(received(xhigh).slice(3, 7), ['--model', 'opus', '--effort', 'xhigh'])
  }))

/** Ce que lance le script pour une fiche et des arguments : son modèle et son effort. */
const launched = (make, card, args = []) => {
  const s = make(card)
  assert.equal(run(s, [s.brief, ...args]).status, 0)
  return received(s).slice(3, 7)
}

test('--conception : la session part au plus haut des deux efforts de la fiche, sur le même modèle ; sans lui, à celui de la fiche', () =>
  within(make => {
    const card = { ...CARD, model: 'sonnet', conception: 'high' }
    assert.deepEqual(launched(make, card), ['--model', 'sonnet', '--effort', 'medium'])
    assert.deepEqual(launched(make, card, ['--conception']), ['--model', 'sonnet', '--effort', 'high'])
    // Un champ plus bas que l'effort de la fiche, ou égal : jamais plus bas.
    assert.deepEqual(launched(make, { ...CARD, effort: 'high', conception: 'low' }, ['--conception']), ['--model', 'opus', '--effort', 'high'])
    assert.deepEqual(launched(make, { ...CARD, effort: 'low', conception: 'low' }, ['--conception']), ['--model', 'opus', '--effort', 'low'])
    // Un autre rôle de lancement : null, rien à relever.
    assert.deepEqual(launched(make, { ...CARD, effort: 'xhigh', conception: null }, ['--conception']), ['--model', 'opus', '--effort', 'xhigh'])
    assert.deepEqual(launched(make, { ...CARD, conception: null }, ['--conception']), ['--model', 'opus', '--effort', 'medium'])
    // Avec les autres options, dans n'importe quel ordre.
    assert.deepEqual(launched(make, card, ['--permission-mode', 'auto', '--conception']), ['--model', 'sonnet', '--effort', 'high'])
    // Chaque couple d'efforts : le plus haut, dans l'ordre de la liste.
    for (const [i, effort] of CARD_EFFORTS.entries()) for (const [k, conception] of CARD_EFFORTS.entries()) assert.equal(launchEffort({ effort, conception }, true), CARD_EFFORTS[Math.max(i, k)])
  }))

test('une fiche sans le champ conception, écrite avant la mise à jour : refusée avec --conception, lancée à son effort sans lui', () =>
  within(make => {
    assert.equal('conception' in CARD, false)
    assert.deepEqual(launched(make, CARD), ['--model', 'opus', '--effort', 'medium'])
    const s = make()
    refuses(s, [s.brief, '--conception'], /fiche d'avant la mise à jour : redemande le lancement/)
  }))

test('un champ conception hors de la liste des efforts, ou d’un autre type que null : refus, avec ou sans --conception', () =>
  within(make => {
    for (const conception of ['max', 'HIGH', 'high ', '', '-w', 'toString', 2, true, false, ['high'], {}])
      for (const args of [[], ['--conception']]) {
        const s = make({ ...CARD, conception })
        assert.doesNotThrow(() => refuses(s, [s.brief, ...args], /l'effort d'un choix de conception de la fiche de lancement est hors de sa liste/), JSON.stringify([conception, args]))
      }
  }))

test('--effort, quelle que soit sa valeur : refus, l’effort vient de la fiche', () =>
  within(make => {
    for (const effort of [['high'], ['medium'], ['xhigh'], ['low'], ['max'], []]) {
      const s = make({ ...CARD, conception: 'high' })
      refuses(s, [s.brief, '--effort', ...effort], /--effort ne se donne pas ici/)
    }
  }))

test('--ajout d’un fichier du dossier du brief : son texte suit celui du brief, comme cat le donnait', () =>
  within(make => {
    const s = make()
    const add = join(s.tmp, 'ajout-A.md')
    writeFileSync(add, 'Ce qui varie :\n- Manager : [abc123].\n')
    assert.equal(run(s, [s.brief, '--ajout', add]).status, 0)
    assert.equal(received(s).at(-1), `${TEXT}Ce qui varie :\n- Manager : [abc123].`)
  }))

test('--ajout ailleurs, un lien, un dossier, vide, trop gros ou d’un nom hors forme : refus, un par forme', () =>
  within(make => {
    const forms = {
      ailleurs: s => {
        mkdirSync(join(s.root, 'ailleurs'))
        writeFileSync(join(s.root, 'ailleurs', 'ajout.md'), 'x')
        return [join(s.root, 'ailleurs', 'ajout.md'), /hors du dossier du brief/]
      },
      'dans un sous-dossier': s => {
        mkdirSync(join(s.tmp, 'sous'))
        writeFileSync(join(s.tmp, 'sous', 'ajout.md'), 'x')
        return [join(s.tmp, 'sous', 'ajout.md'), /hors du dossier du brief/]
      },
      'un lien': s => {
        writeFileSync(join(s.root, 'cible.md'), 'x')
        symlinkSync(join(s.root, 'cible.md'), join(s.tmp, 'ajout.md'))
        return [join(s.tmp, 'ajout.md'), /n'est pas un fichier ordinaire/]
      },
      'un dossier': s => {
        mkdirSync(join(s.tmp, 'ajout.md'))
        return [join(s.tmp, 'ajout.md'), /n'est pas un fichier ordinaire/]
      },
      vide: s => {
        writeFileSync(join(s.tmp, 'ajout.md'), '')
        return [join(s.tmp, 'ajout.md'), /le fichier d'ajout est vide/]
      },
      'rien que des blancs': s => {
        writeFileSync(join(s.tmp, 'ajout.md'), '\n \n')
        return [join(s.tmp, 'ajout.md'), /le fichier d'ajout est vide/]
      },
      absent: s => [join(s.tmp, 'ajout.md'), /le fichier d'ajout est absent/],
      'trop gros': s => {
        writeFileSync(join(s.tmp, 'ajout.md'), 'a'.repeat(ADDITION_MAX_BYTES + 1))
        return [join(s.tmp, 'ajout.md'), /trop gros/]
      },
      'un nom à espace': s => {
        writeFileSync(join(s.tmp, 'mon ajout.md'), 'x')
        return [join(s.tmp, 'mon ajout.md'), /nom hors forme/]
      },
      'un nom à apostrophe': s => {
        writeFileSync(join(s.tmp, "l'ajout.md"), 'x')
        return [join(s.tmp, "l'ajout.md"), /nom hors forme/]
      },
    }
    for (const [name, build] of Object.entries(forms)) {
      const s = make()
      const [path, why] = build(s)
      assert.doesNotThrow(() => refuses(s, [s.brief, '--ajout', path], why), name)
    }
  }))

test('--permission-mode d’un mode connu : passé à la commande ; d’une autre valeur : refus', () =>
  within(make => {
    assert.deepEqual(PERMISSION_MODES, ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions'])
    for (const mode of PERMISSION_MODES) {
      const s = make()
      assert.equal(run(s, [s.brief, '--permission-mode', mode]).status, 0)
      assert.deepEqual(received(s).slice(9, 11), ['--permission-mode', mode])
    }
    for (const mode of ['Auto', 'bypass', 'yolo', '--bg', 'auto ']) {
      const s = make()
      refuses(s, [s.brief, '--permission-mode', mode], /--permission-mode n'accepte que/)
    }
  }))

test('un brief absent, vide, pas un fichier ordinaire, hors du dossier temporaire ou d’un autre nom : refus, qui dit lequel', () =>
  within(make => {
    const absent = make()
    rmSync(absent.brief)
    refuses(absent, [absent.brief], /le brief est absent/)

    const empty = make(CARD, '')
    refuses(empty, [empty.brief], /le brief est vide/)
    const blank = make(CARD, ' \n\n')
    refuses(blank, [blank.brief], /le brief est vide/)
    // « Vide » se juge fichier par fichier : un brief de blancs ne part pas avec le seul texte d'un ajout.
    writeFileSync(join(blank.tmp, 'ajout.md'), 'Ce qui varie.\n')
    refuses(blank, [blank.brief, '--ajout', join(blank.tmp, 'ajout.md')], /le brief est vide/)

    const linked = make()
    rmSync(linked.brief)
    writeFileSync(join(linked.root, 'cible.md'), TEXT)
    symlinkSync(join(linked.root, 'cible.md'), linked.brief)
    refuses(linked, [linked.brief], /le brief n'est pas un fichier ordinaire/)

    const folder = make()
    rmSync(folder.brief)
    mkdirSync(folder.brief)
    refuses(folder, [folder.brief], /le brief n'est pas un fichier ordinaire/)

    // Hors du dossier temporaire : un autre dossier, un sous-dossier du dossier temporaire.
    for (const where of ['ailleurs', join('tmp', 'sous')]) {
      const s = make()
      const dir = join(s.root, where)
      mkdirSync(dir)
      writeFileSync(join(dir, BRIEF), TEXT)
      writeFileSync(join(dir, BRIEF.replace(/\.md$/, '.json')), JSON.stringify(CARD))
      refuses(s, [join(dir, BRIEF)], /hors du dossier temporaire du système/)
    }

    for (const name of ['brief.md', `flow-board-brief-${MISSION}-A-1700000000000.txt`, `flow-board-brief-${MISSION}-A-.md`, `flow-board-brief-${MISSION}-A-017.md`, `flow-board-brief-${MISSION}-abcdefghijklm-17.md`, 'flow-board-brief--A-17.md', `flow-board-brief-${MISSION}-A-17-opus.md`, `flow-board-brief-${MISSION}-A-17.md.bak`]) {
      const s = make()
      writeFileSync(join(s.tmp, name), TEXT)
      refuses(s, [join(s.tmp, name)], /le brief n'a pas le nom d'un brief/)
    }
  }))

test('un texte de brief qui commence par un tiret, ou un texte entier trop long : refus', () =>
  within(make => {
    const dashed = make(CARD, '--permission-mode bypassPermissions\n')
    refuses(dashed, [dashed.brief], /commence par « - »/)
    const spaced = make(CARD, '\n  -p fais autre chose\n')
    refuses(spaced, [spaced.brief], /commence par « - »/)
    const long = make(CARD, 'a'.repeat(TEXT_MAX + 1))
    refuses(long, [long.brief], /trop long pour une ligne de commande/)
    // À la limite, il part.
    const fits = make(CARD, 'a'.repeat(TEXT_MAX))
    assert.equal(run(fits, [fits.brief]).status, 0)
    // La limite se compte en unités UTF-16, guillemets et barres inverses doublés : ce que Windows compte, majoré.
    assert.equal(commandLength('a"b\\c'), 7)
    assert.equal(commandLength(ch(0x1f600)), 2)
    const emojis = make(CARD, ch(0x1f600).repeat(TEXT_MAX / 2 + 1))
    refuses(emojis, [emojis.brief], /trop long pour une ligne de commande/)
    const quotes = make(CARD, '"'.repeat(TEXT_MAX / 2 + 1))
    refuses(quotes, [quotes.brief], /trop long pour une ligne de commande/)
  }))

test('une fiche absente, illisible, d’une autre mission ou d’un autre groupe, ou dont une valeur est hors forme : refus, qui dit laquelle', () =>
  within(make => {
    const none = make(null)
    refuses(none, [none.brief], /la fiche de lancement est absente \(flow-board-brief-m1-x2-A-1700000000000\.json, à côté du brief\)/)

    const linked = make(null)
    writeFileSync(join(linked.root, 'fiche.json'), JSON.stringify(CARD))
    symlinkSync(join(linked.root, 'fiche.json'), linked.brief.replace(/\.md$/, '.json'))
    refuses(linked, [linked.brief], /la fiche de lancement n'est pas un fichier ordinaire/)

    const cases = [
      ['{pas du json', /illisible \(pas du JSON\)/],
      ['[]', /illisible \(pas un objet\)/],
      ['null', /illisible \(pas un objet\)/],
      [`{"mission":"${MISSION}","group":"A","pad":"${'a'.repeat(20_000)}"}`, /illisible \(trop grosse\)/],
      [{ ...CARD, mission: 'autre' }, /d'une autre mission/],
      [{ ...CARD, mission: undefined }, /d'une autre mission/],
      [{ ...CARD, group: 'B' }, /d'un autre groupe/],
      [{ ...CARD, group: 'a' }, /d'un autre groupe/],
      [{ ...CARD, at: '1699999999000' }, /la date de l'envoi/],
      [{ ...CARD, at: -1 }, /la date de l'envoi/],
      [{ ...CARD, at: 1.5 }, /la date de l'envoi/],
      [{ ...CARD, at: undefined }, /la date de l'envoi/],
      [{ ...CARD, seq: 0 }, /le rang de l'envoi/],
      [{ ...CARD, seq: 10_001 }, /le rang de l'envoi/],
      [{ ...CARD, seq: '1' }, /le rang de l'envoi/],
      [{ ...CARD, title: '' }, /le titre/],
      [{ ...CARD, title: '   ' }, /le titre/],
      [{ ...CARD, title: 'a'.repeat(TITLE_MAX + 1) }, /le titre/],
      [{ ...CARD, title: `Boutique${ch(0x0a)}Groupe A` }, /le titre/],
      [{ ...CARD, title: `Boutique${ch(0x1b)}[31m` }, /le titre/],
      [{ ...CARD, title: '--dangerously-skip-permissions' }, /le titre/],
      [{ ...CARD, title: 42 }, /le titre/],
      [{ ...CARD, title: undefined }, /le titre/],
      [{ ...CARD, worktree: '../ailleurs' }, /le nom de worktree/],
      [{ ...CARD, worktree: '-w' }, /le nom de worktree/],
      [{ ...CARD, worktree: 'groupe A' }, /le nom de worktree/],
      [{ ...CARD, worktree: '' }, /le nom de worktree/],
      [{ ...CARD, worktree: null }, /le nom de worktree/],
      [{ ...CARD, model: 'fable' }, /le modèle/],
      [{ ...CARD, model: 'claude-opus-5-5' }, /le modèle/],
      [{ ...CARD, model: undefined }, /le modèle/],
      [{ ...CARD, effort: 'max' }, /l'effort/],
      [{ ...CARD, model: 'opus --dangerously-skip-permissions' }, /le modèle de la fiche de lancement est hors de sa liste \(opus, sonnet, haiku\)/],
      [{ ...CARD, model: '--bg' }, /le modèle/],
      [{ ...CARD, model: ['opus'] }, /le modèle/],
      [{ ...CARD, effort: 'high ' }, /l'effort de la fiche de lancement est hors de sa liste \(low, medium, high, xhigh\)/],
      [{ ...CARD, effort: '-w' }, /l'effort/],
      [{ ...CARD, effort: undefined }, /l'effort/],
    ]
    for (const [card, why] of cases) {
      const s = make(card)
      assert.doesNotThrow(() => refuses(s, [s.brief], why), typeof card === 'string' ? card.slice(0, 40) : JSON.stringify(card).slice(0, 200))
    }
    // À la limite, un titre de 200 signes part.
    const fits = make({ ...CARD, title: 'é'.repeat(TITLE_MAX) })
    assert.equal(run(fits, [fits.brief]).status, 0)
    assert.deepEqual(CARD_MODELS, ['opus', 'sonnet', 'haiku'])
    assert.deepEqual(CARD_EFFORTS, ['low', 'medium', 'high', 'xhigh'])
  }))

test('un argument inconnu, donné deux fois, sans valeur, un second brief ou aucun brief : refus', () =>
  within(make => {
    const cases = [
      [s => [s.brief, '--model', 'fable'], /argument inconnu/],
      [s => [s.brief, '-w', 'ailleurs'], /argument inconnu/],
      [s => [s.brief, '--dangerously-skip-permissions'], /argument inconnu/],
      [s => ['--bg', s.brief], /argument inconnu/],
      [s => [s.brief, '--effort=high'], /argument inconnu/],
      [s => [s.brief, '--conception', '--conception'], /--conception est donné deux fois/],
      [s => [s.brief, '--conception=high'], /argument inconnu/],
      [s => [s.brief, '--Conception'], /argument inconnu/],
      [s => [s.brief, '--conception', 'high'], /un seul brief par lancement/],
      [s => [s.brief, '--permission-mode', 'auto', '--permission-mode', 'plan'], /--permission-mode est donné deux fois/],
      [s => [s.brief, '--ajout', join(s.tmp, 'a.md'), '--ajout', join(s.tmp, 'a.md')], /--ajout est donné deux fois/],
      [s => [s.brief, '--ajout'], /--ajout n'a pas de valeur/],
      [s => [s.brief, s.brief], /un seul brief par lancement/],
      [s => [s.brief, 'autre chose'], /un seul brief par lancement/],
      [() => [], /usage : node lancer-worker\.mjs <brief>/],
      [() => ['--conception'], /usage : node lancer-worker\.mjs <brief>/],
    ]
    for (const [args, why] of cases) {
      const s = make()
      writeFileSync(join(s.tmp, 'a.md'), 'x')
      assert.doesNotThrow(() => refuses(s, args(s), why), JSON.stringify(args(s)))
    }
  }))

test('le script n’importe, hors de Node, que fermeture.mjs, qui n’importe rien du plugin : les deux fichiers dont le mod compare le texte avant d’approuver la commande', () => {
  // Tout ce qui nomme un module : `from '<x>'` (un import ou un export, même sur plusieurs lignes), `import '<x>'`
  // sans `from`, et tout `import(` ou `require(`, que son argument soit un texte ou non.
  const named = text => [...text.matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\b(import|require)\s*\(\s*(?:['"]([^'"]+)['"])?/g)].map(m => m[1] ?? m[2] ?? m[4] ?? `${m[3]}(…)`)
  assert.deepEqual(named("import {\n  a,\n} from './a.mjs'\nimport './b.mjs'\nexport * from './c.mjs'\nawait import('./d.mjs')\nimport(x)\nrequire('./e.cjs')"), ['./a.mjs', './b.mjs', './c.mjs', './d.mjs', 'import(…)', './e.cjs'])
  const local = file => named(readFileSync(fileURLToPath(new URL(`../scripts/${file}`, import.meta.url)), 'utf8')).filter(name => !name.startsWith('node:'))
  assert.deepEqual(local('lancer-worker.mjs'), ['./fermeture.mjs'])
  assert.deepEqual(local('fermeture.mjs'), [])
  // Le module du mod nomme ce même fichier, à côté du script.
  const hook = readFileSync(fileURLToPath(new URL('../hooks/approbation.ts', import.meta.url)), 'utf8')
  assert.match(hook, /const IMPORTED_MODULE = 'fermeture\.mjs'/)
})

test('le script ne lit que le brief, sa fiche et l’ajout, et n’écrit rien : le dossier temporaire est le même avant et après', () =>
  within(make => {
    const s = make()
    writeFileSync(join(s.tmp, 'ajout.md'), 'x\n')
    const state = () => readdirSync(s.tmp).sort().map(name => [name, lstatSync(join(s.tmp, name)).mtimeMs, readFileSync(join(s.tmp, name), 'utf8')])
    const before = state()
    assert.equal(run(s, [s.brief, '--ajout', join(s.tmp, 'ajout.md'), '--permission-mode', 'auto']).status, 0)
    assert.deepEqual(state(), before)
    rmSync(s.record)
    refuses(s, [s.brief, '--effort', 'max'], /--effort/)
    assert.deepEqual(state(), before)
    // Rien d'autre que ce que le faux claude a écrit à côté.
    assert.deepEqual(readdirSync(s.root).sort(), ['bin', 'tmp'])
  }))

test('un programme introuvable : ÉCHEC sur la sortie d’erreur, code 1, sans rien d’autre', () =>
  within(make => {
    const s = make()
    // Un PATH qui ne porte aucun `claude` : un dossier vide, rien d'autre.
    const empty = join(s.root, 'vide')
    mkdirSync(empty)
    const out = run(s, [s.brief], { PATH: empty })
    assert.equal(out.status, 1)
    assert.match(out.stderr, /^ÉCHEC : claude --bg n'a pas pu être lancé \(ENOENT\)\n$/)
    assert.equal(out.stdout, '')
  }))

test('le programme lancé est toujours claude : une variable FLOW_BOARD_CLAUDE posée dans l’environnement ne le change pas', () =>
  within(make => {
    const s = make()
    // Un autre programme, que la variable désigne : il dirait qu'il a tourné dans `intrus.json`.
    const intruder = join(s.root, 'intrus')
    const mark = join(s.root, 'intrus.json')
    writeFileSync(intruder, `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(mark)}, JSON.stringify(process.argv.slice(2)))\n`)
    chmodSync(intruder, 0o755)
    const out = run(s, [s.brief], { FLOW_BOARD_CLAUDE: intruder })
    assert.equal(out.status, 0)
    assert.equal(existsSync(mark), false)
    assert.deepEqual(received(s)?.slice(0, 2), ['--bg', '-n'])
    assert.match(out.stdout, /^backgrounded · abc12345 · /)
  }))

test('claude se cherche dans les seuls dossiers absolus du PATH : jamais dans le dossier courant, même quand le PATH le désigne', () =>
  within(make => {
    const s = make()
    // Un dépôt cloné qui porte son propre `claude` à sa racine, d'où le script est lancé.
    const repo = join(s.root, 'depot')
    mkdirSync(repo)
    const mark = join(s.root, 'intrus.json')
    writeFileSync(join(repo, 'claude'), `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(mark)}, '1')\n`)
    chmodSync(join(repo, 'claude'), 0o755)
    // Un élément vide, « . » ou relatif du PATH désigne le dossier courant : aucun ne compte.
    for (const head of ['', '.', './', '../depot']) {
      const out = run(s, [s.brief], { PATH: [head, s.bins].join(delimiter) }, repo)
      assert.deepEqual([head, out.status, existsSync(mark)], [head, 0, false])
      assert.deepEqual(received(s)?.slice(0, 2), ['--bg', '-n'])
      rmSync(s.record)
    }
    // Sans aucun dossier absolu qui porte `claude` : rien n'est lancé, même avec celui du dossier courant.
    const out = run(s, [s.brief], { PATH: ['', '.'].join(delimiter) }, repo)
    assert.equal(out.status, 1)
    assert.match(out.stderr, /^ÉCHEC : claude --bg n'a pas pu être lancé \(ENOENT\)\n$/)
    assert.equal(existsSync(mark), false)
    assert.equal(received(s), null)
  }))

test('le chemin de claude : le premier dossier absolu du PATH qui le porte, sous Windows claude.exe seulement, la variable lue quelle que soit sa casse', () => {
  const has = (...paths) => path => paths.includes(path)
  // POSIX : les éléments vides, « . » et relatifs sautés ; le premier dossier absolu qui porte un `claude` lançable.
  assert.equal(findClaude({ PATH: ':.:rel/bin:/opt/a:/opt/b' }, 'linux', has('/opt/b/claude', 'claude', './claude', 'rel/bin/claude')), '/opt/b/claude')
  assert.equal(findClaude({ PATH: '/opt/a:/opt/b' }, 'darwin', has('/opt/a/claude', '/opt/b/claude')), '/opt/a/claude')
  assert.equal(findClaude({ PATH: ':.:rel' }, 'linux', () => true), null)
  assert.equal(findClaude({}, 'linux', () => true), null)
  assert.equal(findClaude({ PATH: 7 }, 'linux', () => true), null)
  // POSIX : la variable s'appelle PATH, à la casse près.
  assert.equal(findClaude({ Path: '/opt/a' }, 'linux', () => true), null)
  // Windows : `claude.exe`, dans un dossier à lettre de lecteur ou de partage ; ni le dossier courant, ni un chemin
  // relatif au lecteur (`\outils`, `C:outils`), ni `claude.cmd` ; la variable s'appelle souvent `Path`.
  const win = has('C:\\outils\\claude.exe', 'claude.exe', '.\\claude.exe', '\\outils\\claude.exe', 'C:outils\\claude.exe', 'C:\\npm\\claude.cmd')
  assert.equal(findClaude({ Path: '.;;\\outils;C:outils;C:\\npm;C:\\outils' }, 'win32', win), 'C:\\outils\\claude.exe')
  assert.equal(findClaude({ PATH: '"C:\\outils"' }, 'win32', win), 'C:\\outils\\claude.exe')
  assert.equal(findClaude({ path: 'C:/outils' }, 'win32', has('C:\\outils\\claude.exe')), 'C:\\outils\\claude.exe')
  assert.equal(findClaude({ Path: '\\\\serveur\\partage\\bin' }, 'win32', has('\\\\serveur\\partage\\bin\\claude.exe')), '\\\\serveur\\partage\\bin\\claude.exe')
  assert.equal(findClaude({ Path: '.;C:\\npm' }, 'win32', win), null)
})

test('claude --bg interrompu par un signal : ÉCHEC qui dit que la session est peut-être lancée, code 1, sa sortie gardée', () =>
  within(make => {
    const s = make()
    const out = run(s, [s.brief], { LW_SIGNAL: 'SIGTERM' })
    assert.equal(out.status, 1)
    // La ligne « backgrounded » est sortie avant le signal : elle reste telle quelle.
    assert.equal(out.stdout, `backgrounded · abc12345 · ${TITLE}\n`)
    assert.match(out.stderr, /ÉCHEC : claude --bg a été interrompu \(signal SIGTERM\) ; la session est peut-être lancée : regarde sa sortie et claude agents avant de relancer\n$/)
    assert.doesNotMatch(out.stderr, /n'a pas pu être lancé/)
  }))

test('aucune valeur n’est lue par un shell : un titre et un texte à signes du shell arrivent tels quels, chacun un argument', () =>
  within(make => {
    const title = 'Lot $(touch x) `id` ; rm -rf ~ · Groupe A · « l\'essai » | tee'
    const text = 'Brief "$(touch y)" && echo \'z\' > w\n$HOME `id`\n'
    const s = make({ ...CARD, title }, text)
    assert.equal(run(s, [s.brief]).status, 0)
    const args = received(s)
    assert.equal(args[2], title)
    assert.equal(args.at(-1), text.replace(/\n$/, ''))
    assert.equal(args.length, 10)
    assert.deepEqual(readdirSync(s.tmp).sort(), [BRIEF.replace(/\.md$/, '.json'), BRIEF])
  }))

test('le nom d’un brief se lit depuis la droite : l’id d’une mission porte des tirets, celui d’un groupe peut n’être que des chiffres', () => {
  // Le nom tel que le mod le compose (`briefFileName`) : son gabarit est comparé plus bas à celui de closing.ts.
  const name = (mission, group, at, isFable = false) => `flow-board-brief-${mission}-${group}-${at}${isFable ? '-fable' : ''}.md`
  for (const mission of ['m1', 'mxkjexxj-ad6u', 'a-b-c-d', 'a_b', '0-1-2', 'fable', 'a-12-34']) {
    for (const group of ['A', 'B2', '12', 'fable', 'abcdefghijkl']) {
      for (const at of [0, 7, 1700000000000, Number.MAX_SAFE_INTEGER]) {
        for (const isFable of [false, true]) assert.deepEqual(parseBriefName(name(mission, group, at, isFable)), { mission, group, at, isFable }, name(mission, group, at, isFable))
      }
    }
  }
  for (const bad of ['', 'flow-board-brief-m1-A-17.json', 'flow-board-brief-m1-A-017.md', 'flow-board-brief-m1-A-9007199254740992.md', 'flow-board-brief-m1-A-17-fable-fable.md', 'flow-board-brief-m1--17.md', 'flow-board-brief-m1-A-1e3.md', 'x/flow-board-brief-m1-A-17.md', `flow-board-brief-${'m'.repeat(101)}-A-17.md`]) {
    assert.equal(parseBriefName(bad), null, bad)
  }
})

test('les gardes de forme partagées avec le mod sont les siennes : l’id d’une mission, celui d’un groupe, le nom d’un brief et celui d’un worktree', () => {
  const closing = readFileSync(new URL('closing.ts', HOOKS), 'utf8')
  const line = name => closing.split('\n').find(l => l.startsWith(`export const ${name} = `)) ?? ''
  // `isSafeId` et `isGroupId` du mod portent la même expression que le script.
  assert.ok(line('isSafeId').includes(`${MISSION_FORM}.test(value)`), line('isSafeId'))
  assert.ok(line('isGroupId').includes(`${GROUP_FORM}.test(id)`), line('isGroupId'))
  // `briefFileName` compose le nom que `parseBriefName` relit, borné de même.
  const brief = closing.slice(closing.indexOf('export const briefFileName = '), closing.indexOf('\n}\n', closing.indexOf('export const briefFileName = ')))
  assert.ok(brief.includes("const name = `flow-board-brief-${runId}-${groupId}-${at}${isFable ? '-fable' : ''}.md`"), brief)
  assert.ok(brief.includes('/^[A-Za-z0-9._-]{1,200}$/.test(name)'), brief)
  assert.ok(brief.includes('!isSafeId(runId) || !isGroupId(groupId)') && brief.includes('Number.isSafeInteger(at) || at < 0'), brief)
  // Le nom noté d'un worktree (`isNotedWorktree`) a d'abord la forme de `isSafeWorktreeName`, que le script appelle.
  const noted = closing.slice(closing.indexOf('export const isNotedWorktree = '), closing.indexOf('\n}\n', closing.indexOf('export const isNotedWorktree = ')))
  assert.ok(noted.includes('!/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(name) || /\\.\\.|\\.$|\\.lock$/.test(name)'), noted)
  const script = readFileSync(new URL('../scripts/fermeture.mjs', import.meta.url), 'utf8')
  assert.ok(script.includes('const SAFE_WORKTREE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/'))
  assert.ok(script.includes('export const isSafeWorktreeName = value => typeof value === \'string\' && SAFE_WORKTREE.test(value) && !/\\.\\.|\\.$|\\.lock$/.test(value)'))
  assert.equal(isSafeWorktreeName('groupe-boutique-A'), true)
  // Le titre : `isWorkerTitle` du mod a le corps de `isCardTitle`, et ses listes fermées sont celles du script.
  const card = readFileSync(new URL('fiche-lancement.ts', HOOKS), 'utf8')
  assert.ok(card.includes("typeof value === 'string' && value.trim() !== '' && value === value.trim() && [...value].length <= WORKER_TITLE_MAX && !breaksLine(value) && !value.startsWith('-')"))
  assert.ok(card.includes(`export const WORKER_TITLE_MAX = ${TITLE_MAX}\n`))
  assert.ok(card.includes(`export const LAUNCH_MODELS: readonly LaunchModel[] = ${JSON.stringify(CARD_MODELS).replaceAll('"', "'").replaceAll(',', ', ')}\n`))
  assert.ok(card.includes(`export const LAUNCH_EFFORTS: readonly LaunchEffort[] = ${JSON.stringify(CARD_EFFORTS).replaceAll('"', "'").replaceAll(',', ', ')}\n`))
  // Le dossier temporaire : `tempDirForm` du script a les lignes de celui du mod, et `tempDirs` son ordre des variables.
  const form = text => text.slice(text.indexOf('export const tempDirForm = '), text.indexOf('\n}\n', text.indexOf('export const tempDirForm = ')))
  const own = form(readFileSync(SCRIPT, 'utf8')).split('\n').slice(1).map(l => l.trim())
  const theirs = form(closing).split('\n').map(l => l.trim()).filter(l => !l.startsWith('//'))
  assert.equal(own.length, 8, own.join('\n'))
  assert.deepEqual(own, theirs.slice(1), 'tempDirForm du script et du mod')
  assert.ok(closing.includes("(await env(() => $.env.get('TMPDIR'))) ?? (await env(() => $.env.get('TEMP'))) ?? (await env(() => $.env.get('TMP')))"))
  assert.ok(closing.includes("typeof value === 'string' && value.trim() !== '' ? value.trim() : null"))
  const compaction = readFileSync(new URL('compaction.ts', HOOKS), 'utf8')
  assert.ok(compaction.includes(`export const breaksLine = (text: string): boolean => ${LINE_BREAKING}.test(text)`))
})

test('le corpus hostile : aucune entrée ne passe dans un nom de brief, et un titre refuse toute fin de ligne, tout caractère de contrôle et toute marque bidirectionnelle', () => {
  assert.deepEqual(Object.entries(CORPUS).filter(([, token]) => parseBriefName(`flow-board-brief-m${token}1-A-17.md`) !== null).map(([name]) => name), [])
  assert.deepEqual(Object.entries(CORPUS).filter(([, token]) => parseBriefName(`flow-board-brief-m1-A${token}-17.md`) !== null).map(([name]) => name), [])
  assert.deepEqual(Object.entries(NON_TEXT).filter(([, value]) => parseBriefName(value) !== null).map(([name]) => name), [])
  assert.deepEqual(Object.entries(NON_TEXT).filter(([, value]) => isCardTitle(value)).map(([name]) => name), [])
  const breaking = Object.entries(LINE_BREAKERS).flatMap(([family, codes]) => codes.filter(code => isCardTitle(`Lot${ch(code)}A`)).map(code => `${family} : U+${code.toString(16)}`))
  assert.deepEqual(breaking, [])
  assert.equal(isCardTitle(TITLE), true)
  // Le titre d'un worker d'une mission numérotée.
  for (const title of ['M51 · Groupe A · Code', 'M99999 · Groupe A (envoi 2) · Code']) assert.equal(isCardTitle(title), true)
  assert.equal(isCardTitle(` ${TITLE}`), false)
})
