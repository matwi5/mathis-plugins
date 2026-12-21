// Le fichier du mode par défaut des missions : sa lecture pure, la lecture sur le disque et son seul écrivain.
// Invariant : « Le mode par défaut n'allume jamais l'auto d'une mission : il ne change que le bouton mis en avant. Absent,
// il ne change rien ; illisible ou mal lu, il vaut manuel. Seul ton clic dans la page « Réglages » l'écrit. » Un projet
// sans endroit où garder le réglage (hors git, dossier personnel introuvable) vaut « absent ». Le disque et
// l'environnement sont un faux moteur en mémoire, passé tel quel aux fonctions du mod.

import { expect, test } from 'claude-code/testing'

import { defaultModeRecord, parseDefaultMode, type DefaultModeRead } from '../hooks/default-mode-setting.ts'
import { defaultModePath, loadDefaultMode, setDefaultMode } from '../hooks/default-mode-store.ts'

const ROOT = '/w/proj'
const NOW = 1_763_700_000_000

/** Un fichier tel que le code l'écrit : version 1, racine absolue, le mode, date en millisecondes. */
const fileText = (over: Record<string, unknown> = {}) => JSON.stringify({ v: 1, root: ROOT, mode: 'auto', at: NOW - 60_000, ...over })
const isOwn = (root: string) => root.toLowerCase() === ROOT.toLowerCase()
const parse = (text: string | undefined): DefaultModeRead => parseDefaultMode(text === undefined ? { kind: 'absent' } : { kind: 'text', text }, isOwn)

// La lecture pure, une ligne de la table « Les états lus » du ticket par test.

test('pas encore choisi : fichier absent', () => {
  expect(parse(undefined)).toEqual({ state: 'never', extra: {} })
})

test('auto ou manuel : un fichier en forme', () => {
  expect(parse(fileText())).toEqual({ state: 'read', mode: 'auto', extra: {} })
  expect(parse(fileText({ mode: 'manual' }))).toEqual({ state: 'read', mode: 'manual', extra: {} })
  // La racine se compare sans la casse, comme celle des cases.
  expect(parse(fileText({ root: '/W/PROJ' }))).toMatchObject({ state: 'read', mode: 'auto' })
})

test('hors forme : texte vide, JSON coupé, valeur qui n’est pas un objet, illisible avec son texte', () => {
  for (const text of ['', '   ', '{"v":1,"root":"/w/proj","mode":"au', 'null', '[]', '"auto"', '42', 'true']) expect(parse(text)).toEqual({ state: 'unread', why: 'form', text })
})

test('hors forme : version autre, racine absente ou d’un autre projet, mode ni auto ni manual', () => {
  for (const over of [{ v: 2 }, { v: '1' }, { v: undefined }, { root: undefined }, { root: 7 }, { root: '/autre/proj' }, { mode: 'Auto' }, { mode: 'on' }, { mode: undefined }, { mode: null }, { mode: true }]) {
    const text = fileText(over)
    expect(parse(text)).toEqual({ state: 'unread', why: 'form', text })
  }
})

test('date sans effet : absente, future, passée ou hors forme, l’état est le même', () => {
  for (const at of [undefined, NOW + 365 * 86_400_000, 0, -5, 'hier', null]) expect(parse(fileText({ at, mode: 'manual' }))).toEqual({ state: 'read', mode: 'manual', extra: {} })
})

test('champ inconnu : gardé à part pour la réécriture ; « __proto__ » jamais gardé', () => {
  expect(parse(fileText({ demain: { x: 1 }, note: 'gardée' }))).toEqual({ state: 'read', mode: 'auto', extra: { demain: { x: 1 }, note: 'gardée' } })
  const text = `{"v":1,"root":"/w/proj","mode":"manual","at":1,"__proto__":{"mode":"auto"},"autre":2}`
  const read = parse(text)
  expect(read).toEqual({ state: 'read', mode: 'manual', extra: { autre: 2 } })
  expect(Object.getPrototypeOf(read.state === 'read' ? read.extra : {})).toBe(Object.prototype)
})

// La lecture sur le disque, sur un faux moteur en mémoire (le modèle : `tests/cases-autonomie.test.ts`).

const HOME = '/h'

type Disk = {
  files: Record<string, string>
  writes: string[]
  reads: string[]
  /** `read` : toute lecture de fichier lève ; `write` : toute écriture lève ; `repo` : le dépôt que dit le moteur. */
  fault: { read: boolean; write: boolean | 'after'; repo: false | 'throw' | 'null' }
  vars: Record<string, string | undefined>
  repoRoot: string
  /** Appelé juste après chaque écriture du fichier (une autre discussion qui écrit entre-temps). */
  afterWrite?: (path: string) => void
  /** Appelé juste avant chaque lecture du fichier (une autre discussion qui écrit entre deux lectures). */
  beforeRead?: (path: string, n: number) => void
}

const fakeEngine = (d: Disk) => ({
  env: { get: async (name: string) => d.vars[name] },
  session: {
    repo: async () => {
      if (d.fault.repo === 'throw') throw new Error('muet')
      return d.fault.repo === 'null' ? null : { root: d.repoRoot }
    },
  },
  clock: { now: async () => NOW },
  fs: {
    read: async (path: string) => {
      d.reads.push(path)
      d.beforeRead?.(path, d.reads.filter(p => p === path).length)
      if (d.fault.read) throw new Error(`EACCES ${path}`)
      if (!(path in d.files)) throw new Error(`ENOENT ${path}`)
      return d.files[path]
    },
    exists: async (path: string) => path in d.files,
    list: async (dir: string) => {
      const names = new Set([...Object.keys(d.files), ...(d.fault.read ? d.reads : [])].filter(p => p.startsWith(`${dir}/`)).map(p => p.slice(dir.length + 1).split('/')[0]!))
      return [...names].map(name => ({ name, kind: 'file' }))
    },
    write: async (path: string, text: string) => {
      if (d.fault.write === true) throw new Error('EACCES')
      d.writes.push(path)
      // Une écriture qui pose sa tête puis lève (disque plein au milieu) : le fichier garde un texte coupé.
      d.files[path] = d.fault.write === 'after' ? text.slice(0, 12) : text
      d.afterWrite?.(path)
      if (d.fault.write === 'after') throw new Error('ENOSPC')
    },
  },
})

const disk = (): Disk => ({ files: {}, writes: [], reads: [], fault: { read: false, write: false, repo: false }, vars: { HOME }, repoRoot: ROOT })
const PATH = defaultModePath(`${HOME}/.claude`, ROOT)

test('le chemin : sous le dossier personnel, à côté du fichier des cases, son propre suffixe ; pas encore choisi, puis lu', async () => {
  const d = disk()
  const $ = fakeEngine(d)
  expect(PATH.startsWith(`${HOME}/.claude/flow-board/coordination/`)).toBe(true)
  expect(PATH.endsWith('.mode-par-defaut.json')).toBe(true)
  // Le dossier des réglages n'existe pas encore : l'absence se confirme sur le dossier le plus proche qui se liste.
  expect(await loadDefaultMode($)).toEqual({ state: 'never', extra: {}, root: ROOT, path: PATH })
  d.files[PATH] = fileText({ mode: 'manual' })
  expect(await loadDefaultMode($)).toMatchObject({ state: 'read', mode: 'manual', path: PATH })
  // USERPROFILE avant HOME, comme le réglage de la revue et les cases.
  d.vars = { USERPROFILE: '/up/x/', HOME }
  expect((await loadDefaultMode($)) as { path?: string }).toMatchObject({ path: defaultModePath('/up/x/.claude', ROOT) })
})

test('worktree et casse de la racine : un worker lit le fichier de son dépôt principal', async () => {
  const d = disk()
  d.files[PATH] = fileText()
  d.repoRoot = '/W/PROJ'
  expect(defaultModePath(`${HOME}/.claude`, '/W/PROJ')).toBe(PATH)
  expect(await loadDefaultMode(fakeEngine(d))).toMatchObject({ state: 'read', mode: 'auto', path: PATH })
})

test('lecture ratée : fichier présent mais illisible, moteur muet ; illisible, sans le texte', async () => {
  const d = disk()
  d.files[PATH] = fileText()
  const $ = fakeEngine(d)
  d.fault.read = true
  expect(await loadDefaultMode($)).toEqual({ state: 'unread', why: 'read', root: ROOT })
  d.fault.read = false
  d.fault.repo = 'throw'
  expect(await loadDefaultMode($)).toEqual({ state: 'unread', why: 'read' })
  // Un moteur dont tout lève : jamais d'exception, illisible.
  const broken = { ...$, env: { get: () => { throw new Error('refusé') } }, session: { repo: () => { throw new Error('x') } } }
  expect(await loadDefaultMode(broken)).toEqual({ state: 'unread', why: 'read' })
})

test('sans endroit : projet hors git, dossier personnel introuvable ; aucun fichier lu', async () => {
  const d = disk()
  d.files[PATH] = fileText()
  d.fault.repo = 'null'
  expect(await loadDefaultMode(fakeEngine(d))).toEqual({ state: 'nowhere' })
  d.fault.repo = false
  d.vars = { HOME: '  ' }
  expect(await loadDefaultMode(fakeEngine(d))).toEqual({ state: 'nowhere' })
  // Une lecture de l'environnement qui lève, le dépôt lisible : toujours « sans endroit », comme la lecture validée de l'invariant.
  const throwing = { ...fakeEngine(d), env: { get: async () => { throw new Error('refusé') } } }
  expect(await loadDefaultMode(throwing)).toEqual({ state: 'nowhere' })
  expect(d.reads).toEqual([])
})

test('hors forme sur le disque : illisible avec son texte, racine et chemin donnés pour l’écriture', async () => {
  const d = disk()
  d.files[PATH] = '{abîmé'
  expect(await loadDefaultMode(fakeEngine(d))).toEqual({ state: 'unread', why: 'form', text: '{abîmé', root: ROOT, path: PATH })
  d.files[PATH] = fileText({ root: '/autre' })
  expect(await loadDefaultMode(fakeEngine(d))).toMatchObject({ state: 'unread', why: 'form' })
})

test('une lecture n’écrit jamais', async () => {
  const d = disk()
  for (const text of [undefined, fileText(), '{abîmé']) {
    if (text === undefined) delete d.files[PATH]
    else d.files[PATH] = text
    await loadDefaultMode(fakeEngine(d))
  }
  expect(d.writes).toEqual([])
})

// Le seul écrivain, une ligne de la table « Le cycle de vie d'une écriture » du ticket par test.

/** La garde du siège : cette discussion le tient. */
const SEAT = async () => true
const saved = (d: Disk) => JSON.parse(d.files[PATH]!) as Record<string, unknown>
const ASIDE = `${PATH}.illisible-${NOW}`

test('premier clic, fichier absent : écrit version, racine, mode et date ; l’état relu est rendu', async () => {
  const d = disk()
  const out = await setDefaultMode(fakeEngine(d), 'auto', SEAT)
  expect(out).toEqual({ isWritten: true, read: { state: 'read', mode: 'auto', extra: {} } })
  expect(saved(d)).toEqual({ v: 1, root: ROOT, mode: 'auto', at: NOW })
  expect(d.writes).toEqual([PATH])
})

test('changement de valeur : réécrit en entier, les champs inconnus gardés', async () => {
  const d = disk()
  d.files[PATH] = fileText({ demain: [1, 2] })
  const out = await setDefaultMode(fakeEngine(d), 'manual', SEAT)
  expect(out.isWritten).toBe(true)
  expect(out.read).toEqual({ state: 'read', mode: 'manual', extra: { demain: [1, 2] } })
  expect(saved(d)).toEqual({ demain: [1, 2], v: 1, root: ROOT, mode: 'manual', at: NOW })
})

test('un champ connu l’emporte sur un inconnu de même nom à la réécriture', () => {
  expect(defaultModeRecord(ROOT, 'manual', { mode: 'auto', v: 9, root: '/x', at: 1, autre: true }, NOW)).toEqual({ autre: true, v: 1, root: ROOT, mode: 'manual', at: NOW })
})

test('valeur déjà gardée : rien n’est écrit', async () => {
  const d = disk()
  d.files[PATH] = fileText({ mode: 'manual' })
  // Le drapeau « déjà gardé » : le clic n'en dit rien.
  expect(await setDefaultMode(fakeEngine(d), 'manual', SEAT)).toEqual({ isWritten: false, isSame: true, read: { state: 'read', mode: 'manual', extra: {} } })
  expect(d.writes).toEqual([])
})

test('fichier hors forme : copié à côté en « illisible » daté, jamais effacé, puis remplacé', async () => {
  const d = disk()
  d.files[PATH] = '{"v":1,"root":"/w/proj","mode":"aut'
  const out = await setDefaultMode(fakeEngine(d), 'manual', SEAT)
  expect(out).toEqual({ isWritten: true, read: { state: 'read', mode: 'manual', extra: {} } })
  expect(d.writes).toEqual([ASIDE, PATH])
  expect(d.files[ASIDE]).toBe('{"v":1,"root":"/w/proj","mode":"aut')
  expect(saved(d)).toEqual({ v: 1, root: ROOT, mode: 'manual', at: NOW })
})

test('copie hors forme : un nom déjà pris reçoit un suffixe, jusqu’à -20 ; au-delà, rien n’est écrit', async () => {
  const d = disk()
  d.files[PATH] = 'abîmé'
  d.files[ASIDE] = 'ancienne copie'
  expect((await setDefaultMode(fakeEngine(d), 'auto', SEAT)).isWritten).toBe(true)
  expect(d.files[ASIDE]).toBe('ancienne copie')
  expect(d.files[`${ASIDE}-2`]).toBe('abîmé')
  const full = disk()
  full.files[PATH] = 'abîmé'
  full.files[ASIDE] = 'x'
  for (let n = 2; n <= 20; n++) full.files[`${ASIDE}-${n}`] = 'x'
  expect(await setDefaultMode(fakeEngine(full), 'auto', SEAT)).toMatchObject({ isWritten: false, read: { state: 'unread', why: 'form' } })
  expect(full.writes).toEqual([])
  expect(full.files[PATH]).toBe('abîmé')
})

test('lecture ratée, ou sans endroit : rien n’est écrit, pas même une copie', async () => {
  const d = disk()
  d.files[PATH] = fileText()
  d.fault.read = true
  expect(await setDefaultMode(fakeEngine(d), 'manual', SEAT)).toMatchObject({ isWritten: false, read: { state: 'unread', why: 'read' } })
  d.fault.read = false
  d.fault.repo = 'null'
  expect(await setDefaultMode(fakeEngine(d), 'manual', SEAT)).toEqual({ isWritten: false, read: { state: 'nowhere' } })
  d.fault.repo = 'throw'
  expect(await setDefaultMode(fakeEngine(d), 'manual', SEAT)).toEqual({ isWritten: false, read: { state: 'unread', why: 'read' } })
  expect(d.writes).toEqual([])
  expect(saved(d).mode).toBe('auto')
})

test('fichier changé entre la lecture et l’écriture : rien n’est écrit, l’état relu est rendu', async () => {
  const d = disk()
  d.files[PATH] = fileText({ mode: 'auto' })
  // Une autre discussion écrit « manuel » entre la première lecture et la relecture d'avant l'écriture.
  d.beforeRead = (path, n) => {
    if (path === PATH && n === 2) d.files[PATH] = fileText({ mode: 'manual', at: NOW - 1 })
  }
  const out = await setDefaultMode(fakeEngine(d), 'manual', SEAT)
  expect(out).toEqual({ isWritten: false, read: { state: 'read', mode: 'manual', extra: {} } })
  expect(d.writes).toEqual([])
  // Même cas, la nouvelle valeur n'étant pas celle visée : elle reste, et l'appelant la voit.
  const e = disk()
  e.files[PATH] = fileText({ mode: 'manual' })
  e.beforeRead = (path, n) => {
    if (path === PATH && n === 2) e.files[PATH] = '{coupé'
  }
  expect(await setDefaultMode(fakeEngine(e), 'auto', SEAT)).toEqual({ isWritten: false, read: { state: 'unread', why: 'form', text: '{coupé' } })
  expect(e.writes).toEqual([])
})

test('la garde du siège dit non, avant la copie ou avant l’écriture : rien n’est écrit, l’appelant le sait', async () => {
  const lost = async () => false
  const d = disk()
  d.files[PATH] = fileText()
  expect(await setDefaultMode(fakeEngine(d), 'manual', lost)).toMatchObject({ isWritten: false, isSeatLost: true, read: { state: 'read', mode: 'auto' } })
  const broken = disk()
  broken.files[PATH] = 'abîmé'
  expect(await setDefaultMode(fakeEngine(broken), 'manual', lost)).toMatchObject({ isWritten: false, isSeatLost: true })
  expect([...d.writes, ...broken.writes]).toEqual([])
  // La garde est le dernier geste avant l'écriture : relue après la relecture du fichier.
  const order: string[] = []
  const e = disk()
  e.files[PATH] = fileText()
  e.beforeRead = path => order.push(`lit ${path === PATH ? 'fichier' : path}`)
  await setDefaultMode(fakeEngine(e), 'manual', async () => {
    order.push('siège')
    return true
  })
  expect(order).toEqual(['lit fichier', 'lit fichier', 'siège', 'lit fichier'])
  // Sur un fichier hors forme, la garde vient aussi en dernier avant la copie : après la recherche d'un nom libre.
  const steps: string[] = []
  const f = disk()
  f.files[PATH] = 'abîmé'
  const $f = fakeEngine(f)
  const engine = { ...$f, fs: { ...$f.fs, exists: async (p: string) => (steps.push('nom'), $f.fs.exists(p)), write: async (p: string, t: string) => (steps.push(p === PATH ? 'écrit fichier' : 'écrit copie'), $f.fs.write(p, t)) } }
  await setDefaultMode(engine, 'manual', async () => {
    steps.push('siège')
    return true
  })
  expect(steps).toEqual(['nom', 'siège', 'écrit copie', 'siège', 'écrit fichier'])
})

test('« sans endroit » rendu par une relecture : vaut une relecture qui lève', async () => {
  // Avant l'écriture : le dossier personnel disparu entre deux lectures ; rien n'est écrit, l'état d'avant est rendu.
  const d = disk()
  d.files[PATH] = fileText({ mode: 'auto' })
  d.beforeRead = (path, n) => {
    if (path === PATH && n === 1) d.vars = {}
  }
  expect(await setDefaultMode(fakeEngine(d), 'manual', SEAT)).toEqual({ isWritten: false, read: { state: 'read', mode: 'auto', extra: {} } })
  expect(d.writes).toEqual([])
  // Après une écriture réussie : l'état écrit, jamais un faux « non enregistré ».
  const e = disk()
  e.afterWrite = () => {
    e.vars = {}
  }
  expect(await setDefaultMode(fakeEngine(e), 'manual', SEAT)).toEqual({ isWritten: true, read: { state: 'read', mode: 'manual', extra: {} } })
  // Après une écriture qui lève : l'état d'avant.
  const f = disk()
  f.files[PATH] = fileText({ mode: 'auto' })
  f.fault.write = true
  f.beforeRead = (path, n) => {
    if (path === PATH && n === 2) f.vars = {}
  }
  expect(await setDefaultMode(fakeEngine(f), 'manual', SEAT)).toEqual({ isWritten: false, read: { state: 'read', mode: 'auto', extra: {} } })
})

test('écriture qui lève : un seul essai, la valeur d’avant est rendue ; une tête écrite se relit hors forme', async () => {
  const d = disk()
  d.files[PATH] = fileText({ mode: 'auto' })
  d.fault.write = true
  expect(await setDefaultMode(fakeEngine(d), 'manual', SEAT)).toEqual({ isWritten: false, read: { state: 'read', mode: 'auto', extra: {} } })
  const e = disk()
  e.files[PATH] = fileText({ mode: 'auto' })
  e.fault.write = 'after'
  const out = await setDefaultMode(fakeEngine(e), 'manual', SEAT)
  expect(out).toMatchObject({ isWritten: false, read: { state: 'unread', why: 'form' } })
  expect(e.writes).toEqual([PATH])
})

test('relecture qui lève après une écriture réussie : l’état écrit est rendu, jamais un faux « illisible »', async () => {
  const d = disk()
  d.afterWrite = () => {
    d.fault.read = true
  }
  expect(await setDefaultMode(fakeEngine(d), 'auto', SEAT)).toEqual({ isWritten: true, read: { state: 'read', mode: 'auto', extra: {} } })
})

test('deux appels à la file dans le même processus : l’un après l’autre, le second relit ce que le premier a écrit', async () => {
  const d = disk()
  const $ = fakeEngine(d)
  const [a, b] = await Promise.all([setDefaultMode($, 'auto', SEAT), setDefaultMode($, 'manual', SEAT)])
  expect(a.read).toMatchObject({ state: 'read', mode: 'auto' })
  expect(b.read).toMatchObject({ state: 'read', mode: 'manual' })
  expect(d.writes).toEqual([PATH, PATH])
  expect(saved(d).mode).toBe('manual')
})
