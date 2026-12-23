// Le faux moteur des tests du fichier de coordination et des retenues entre missions : le fichier commun
// des missions (ou `$.store`), le fichier de coordination (au fichier comme dans `$.store`), ses copies
// mises de côté, et les envois à une autre discussion. Ses sondes (`probe`) font échouer une lecture ou une
// écriture : d'une clé du magasin (`refuseRead`, `refuseStore`), de sa liste de clés (`refuseKeys`), du board (`refuseBoard`).
// Un module d'aide, pas un fichier de test.

import { emptyBoard, newRun } from '../hooks/model.ts'
import type { Board, CooSeat, Run } from '../types'
import { settle } from './horloge.ts'

export const TOOL = 'mcp__flow-board__flow'
export const KEY = 'board:'
export const COO = 'flow-board:coo'
export const PLUGIN = 'flow-board'
export const PANE = {
  component: 'Pane',
  requestId: 'flow-board',
  props: { title: 'Mission', isFocused: false, bodyColumns: 92, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const

export const isBoardFile = (path: string): boolean => path.includes('/flow-board/parcours/')
/** Le fichier de coordination, quel que soit son nom (le nom de ce projet sur ce poste), hors copies mises de côté. */
export const isCoordFile = (path: string): boolean => path.includes('/flow-board/coordination/') && path.endsWith('.json') && !path.includes('feuille-de-route') && !path.includes('.illisible-') && !path.includes('.nuit') && !path.includes('.numeros') && !path.includes('.cartes') && !path.includes('.mode-par-defaut') && !path.includes('.livraison-sans-distant')
export const isCoordKey = (key: string): boolean => key.startsWith('coo-coordination:') && !key.includes(':illisible:')

/**
 * Le moteur sous le plugin, comme `coo-siege.test.ts` : le fichier commun des missions quand le mod sait
 * où est ~/.claude (`disk`), `$.store` sinon (`mem`) ; le fichier de coordination, au fichier comme dans
 * `$.store` (`coord`) ; ses copies mises de côté (`asides`) ; les envois à une autre discussion (`sends`).
 */
export const world = (on: any) => {
  const mem: Record<string, unknown> = {}
  const disk: { board?: string; isUsed: boolean; unwritable?: boolean; unreadable?: boolean } = { isUsed: false }
  /** Les messages que le mod soumet (consigne de l'auto, vague de groupes), et les commandes qu'il lance. */
  const prompts: string[] = []
  const runs: string[] = []
  /** Ce que le mod met dans le prompt sans l'envoyer (une commande, une demande de lancement). */
  const fills: string[] = []
  /** Les notifications que le mod envoie (\`$.ui.notify\`). */
  const notices: string[] = []
  const coord: { text?: string; unread: boolean; throws: boolean; writes: string[] } = { unread: false, throws: false, writes: [] }
  const asides: Record<string, string> = {}
  const files: Record<string, string> = {}
  const ids = { now: 'session-A' }
  const sends: { to: unknown; text: string }[] = []
  const deliver = { ok: true }
  const commands: string[] = []
  /** `drop` : le prochain message soumis est refusé (comme un hook qui l'écarte). */
  const submit = { drop: false }
  /** Les toasts du mod. */
  const toasts: string[] = []
  /** Joué à chaque relecture du fichier de coordination (pour une écriture croisée d'une autre discussion à ce moment-là). */
  /** `holdNight` : l'écriture de l'enregistrement de la surveillance de nuit attend cette promesse (une écriture du moteur qui tarde). */
  /** `refuseRead` : une lecture qui lève pour cette clé du magasin (une clé illisible, comme `delegate:<session>`) ou pour ce chemin de fichier (`fs.read`). */
  /** `slowRead` : une lecture de cette clé ou de ce fichier attend cette promesse avant de répondre (undefined : aucune attente). */
  /** `refuseCommand` : le moteur refuse cette commande lancée par le mod (`$.command.run`), comme une limite de l'hôte. */
  /** `refusePrompt` : la lecture de la saisie (`prompt.read`) lève tant qu'il rend vrai. */
  /** `list` : les noms qu'un dossier liste, à la place de ceux du monde (undefined : ceux du monde) ; `mtime` : la date d'un de ces fichiers (1 sans elle). */
  /** `refuseWrite` : une écriture de fichier qui lève pour ce chemin (une table des numéros qui ne s'écrit pas). */
  /** `refuseKeys` : la lecture de la liste des clés du magasin (`store.keys`) lève tant qu'il rend vrai, comme `refuseRead` pour une clé (des lancements gardés qui ne se relisent pas). */
  /** `slowStore` : une écriture de cette clé du magasin attend cette promesse avant de se faire (undefined : aucune attente). */
  const probe: { slowStore?: (key: string) => Promise<void> | undefined; onCoordRead?: () => void; onBoardRead?: () => void; onBoardWrite?: (text: string) => void; refuseBoard?: (text: string) => boolean; refuseStore?: (key: string) => boolean; refuseRead?: (key: string) => boolean; slowRead?: (place: string) => Promise<void> | undefined; refuseKeys?: () => boolean; refuseWrite?: (path: string) => boolean; list?: (dir: string) => string[] | undefined; mtime?: (dir: string, name: string) => number | undefined; refusePrompt?: () => boolean; refuseToast?: (text: string) => boolean; holdNight?: Promise<void>; refuseCommand?: (command: string) => boolean } = {}
  on('session.end', () => ({ sessionId: ids.now }))
  on('classic.SessionStart', () => ({}))
  on('prompt.submit', (_$: unknown, e: { text: string; context?: readonly string[] }) => {
    if (submit.drop) return { text: e.text, drop: 'refusé' } as any
    prompts.push(e.text)
    return { text: e.text, context: e.context }
  })
  on('ui.toast', (_$: unknown, e: { text: string }) => {
    if (probe.refuseToast?.(e.text)) throw new Error('EIO')
    toasts.push(e.text)
    return { value: undefined }
  })
  /** Le brouillon du prompt, tel que les remplissages du mod le laissent (`replace`, `append`, `insert` à la fin) ; un envoi ne le vide pas. */
  const box = { text: '' }
  on('prompt.fill', (_$: unknown, e: { text: string; mode?: string }) => {
    fills.push(e.text)
    box.text = e.mode === 'append' || e.mode === 'insert' ? `${box.text}${e.text}` : e.text
    return { isFilled: true, text: box.text }
  })
  on('prompt.read', () => {
    if (probe.refusePrompt?.()) throw new Error('EIO')
    return { value: { text: box.text, cursor: box.text.length } }
  })
  on('turn.start', (_$: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', (_$: unknown, e: { answer: string }) => ({ text: e.answer }))
  on('ui.notify', (_$: unknown, e: { text: string }) => {
    notices.push(e.text)
    return { value: undefined }
  })
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: ids.now }))
  on('session.send', (_$: unknown, e: { to: unknown; text: string }) => {
    sends.push({ to: e.to, text: e.text })
    return (deliver.ok ? { isDelivered: true } : { isDelivered: false, reason: 'refused in auto mode' }) as any
  })
  on('store.get', (_$: unknown, e: { key: string }) => {
    if (isCoordKey(e.key)) {
      probe.onCoordRead?.()
      if (coord.throws) throw new Error('EBUSY')
      if (coord.unread) return { value: 'pas un fichier' }
      return { value: coord.text === undefined ? undefined : JSON.parse(coord.text) }
    }
    if (e.key === KEY) probe.onBoardRead?.()
    if (e.key === KEY && disk.unreadable) throw new Error('EIO')
    if (probe.refuseRead?.(e.key)) throw new Error('EIO')
    const late = probe.slowRead?.(e.key)
    if (late) return late.then(() => ({ value: mem[e.key] })) as any
    return { value: mem[e.key] }
  })
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    if (probe.holdNight && e.key.startsWith('coo-night:')) {
      const value = JSON.parse(JSON.stringify(e.value))
      return probe.holdNight.then(() => {
        mem[e.key] = value
        return { value: undefined }
      }) as any
    }
    if (isCoordKey(e.key)) {
      coord.text = JSON.stringify(e.value)
      coord.unread = false
      coord.writes.push(coord.text)
    } else if (e.key.includes(':illisible:')) {
      // Une copie mise de côté refusée comme toute écriture que la sonde refuse.
      if (probe.refuseStore?.(e.key)) throw new Error('EROFS')
      asides[e.key] = String(e.value)
    } else if (e.key === KEY && (disk.unwritable || probe.refuseBoard?.(JSON.stringify(e.value)))) throw new Error('EROFS')
    else if (probe.refuseStore?.(e.key)) throw new Error('EROFS')
    else {
      const late = probe.slowStore?.(e.key)
      if (late) {
        const value = JSON.parse(JSON.stringify(e.value))
        return late.then(() => {
          mem[e.key] = value
          return { value: undefined }
        }) as any
      }
      mem[e.key] = JSON.parse(JSON.stringify(e.value))
      if (e.key === KEY) probe.onBoardWrite?.(JSON.stringify(e.value))
    }
    return { value: undefined }
  })
  on('store.keys', () => {
    if (probe.refuseKeys?.()) throw new Error('EIO')
    return { value: Object.keys(mem) }
  })
  on('store.delete', (_$: unknown, e: { key: string }) => {
    delete mem[e.key]
    return { value: undefined }
  })
  on('fs.exists', (_$: unknown, e: { path: string }) => {
    if (isCoordFile(e.path)) probe.onCoordRead?.()
    // Un fichier du projet posé par son chemin relatif (« travail/… ») : le moteur le reçoit résolu depuis le dossier de travail.
    const isProjectFile = Object.keys(files).some(k => !k.startsWith('/') && e.path.endsWith(`/${k}`))
    // Le dossier des boîtes de pistes existe dès qu'il porte un fichier.
    const isPistesDir =
      ((e.path.endsWith('/flow-board/pistes/boites') || e.path.endsWith('/flow-board/pistes-plugins/boites')) && Object.keys(files).some(k => k.startsWith(`${e.path}/`) || (!k.startsWith('/') && e.path.endsWith(`/${k.slice(0, k.lastIndexOf('/'))}`)))) ||
      (e.path.endsWith('/issues') && Object.keys(files).some(k => !k.startsWith('/') && k.includes('/') && e.path.endsWith(`/${k.slice(0, k.lastIndexOf('/'))}`)))
    return { value: isBoardFile(e.path) ? disk.board !== undefined : isCoordFile(e.path) ? coord.unread || coord.text !== undefined : e.path in files || e.path in asides || isProjectFile || isPistesDir } as any
  })
  on('fs.read', (_$: unknown, e: { path: string }) => {
    if (probe.refuseRead?.(e.path)) throw new Error(`EIO ${e.path}`)
    if (isBoardFile(e.path)) {
      disk.isUsed = true
      probe.onBoardRead?.()
      if (disk.unreadable || disk.board === undefined) throw new Error(`ENOENT ${e.path}`)
      return { value: disk.board } as any
    }
    if (isCoordFile(e.path)) {
      if (coord.throws) throw new Error(`EBUSY ${e.path}`)
      if (coord.unread) return { value: '{"v":1,"root":"","entr' } as any
      if (coord.text === undefined) throw new Error(`ENOENT ${e.path}`)
      return { value: coord.text } as any
    }
    // Un fichier posé par la fin de son chemin (« travail/… », « flow-board/rapports/… ») : le premier dont le chemin finit ainsi.
    const key = e.path in files ? e.path : Object.keys(files).find(k => !k.startsWith('/') && e.path.endsWith(`/${k}`))
    if (key === undefined) throw new Error(`ENOENT ${e.path}`)
    const late = probe.slowRead?.(e.path)
    if (late) return late.then(() => ({ value: files[key] })) as any
    return { value: files[key] } as any
  })
  on('fs.write', (_$: unknown, e: { path: string; text: string }) => {
    if (probe.refuseWrite?.(e.path)) throw new Error(`EROFS ${e.path}`)
    if (probe.holdNight && e.path.endsWith('.nuit.json')) {
      return probe.holdNight.then(() => {
        files[e.path] = e.text
        return { value: undefined }
      }) as any
    }
    if (isBoardFile(e.path)) {
      disk.isUsed = true
      if (disk.unwritable || probe.refuseBoard?.(e.text)) throw new Error(`EROFS ${e.path}`)
      disk.board = e.text
      probe.onBoardWrite?.(e.text)
    } else if (isCoordFile(e.path)) {
      coord.text = e.text
      coord.unread = false
      coord.writes.push(e.text)
    } else if (e.path.includes('.illisible-')) asides[e.path] = e.text
    else files[e.path] = e.text
    return { value: undefined } as any
  })
  // Seuls le dossier des boîtes de pistes et les dossiers de tickets (« …/issues ») se listent ; les autres restent vides, comme avant.
  on('fs.list', (_$: unknown, e: { path: string }) => {
    const forced = probe.list?.(e.path)
    if (forced) return { value: forced.map(name => ({ name, kind: 'file', mtimeMs: probe.mtime?.(e.path, name) ?? 1 })) } as any
    // Un dossier de tickets du projet (« travail/<sujet>/issues ») : les fichiers posés par leur chemin relatif.
    if (e.path.endsWith('/issues')) {
      const rel = Object.keys(files).filter(k => !k.startsWith('/') && k.includes('/') && e.path.endsWith(`/${k.slice(0, k.lastIndexOf('/'))}`))
      return { value: rel.map(k => ({ name: k.slice(k.lastIndexOf('/') + 1), kind: 'file', mtimeMs: 1 })) } as any
    }
    // Les boîtes à part des pistes pour mathis-plugins se listent comme les boîtes de pistes.
    if (!e.path.endsWith('/flow-board/pistes/boites') && !e.path.endsWith('/flow-board/pistes-plugins/boites')) return { value: [] } as any
    const dir = `${e.path}/`
    // Les boîtes écrites par le mod (chemin entier), et celles posées par un test par la fin de leur chemin.
    const names = [
      ...Object.keys(files).filter(p => p.startsWith(dir) && !p.slice(dir.length).includes('/')).map(p => p.slice(dir.length)),
      ...Object.keys(files).filter(k => !k.startsWith('/') && k.includes('/') && e.path.endsWith(`/${k.slice(0, k.lastIndexOf('/'))}`)).map(k => k.slice(k.lastIndexOf('/') + 1)),
    ]
    return { value: [...new Set(names)].map(name => ({ name, kind: 'file', mtimeMs: 1 })) } as any
  })
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('command.run', (_$: unknown, e: { command: string }) => {
    if (probe.refuseCommand?.(e.command)) throw new Error('refused: past a host limit')
    if (e.command === COO) commands.push(e.command)
    else runs.push(e.command)
    return { text: '' }
  })
  return { mem, disk, coord, asides, files, ids, sends, deliver, probe, prompts, runs, fills, box, notices, submit, toasts }
}
export type World = ReturnType<typeof world>

export const start = ($: any) => $.session.start({ cwd: '', surface: null, isInteractive: true })
/** L'horloge des tests (`horloge.ts`), réexportée pour les tests qui la prennent d'ici avec le monde. */
export { settle }
/** Le board enregistré : dans le fichier commun s'il sert, sinon dans `$.store`. */
export const stored = (w: World): Board => (w.disk.isUsed && w.disk.board !== undefined ? JSON.parse(w.disk.board) : w.mem[KEY]) as Board
/**
 * Le JSON d'une valeur, clés triées : deux valeurs égales valeur pour valeur ont le même, quel que soit l'ordre de leurs clés.
 * L'égalité est celle de ce qui s'écrit au fichier commun : une clé posée à `undefined` y vaut une clé absente, même
 * en mode `$.store`, où le tableau se garde en objet.
 */
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
const startingBoard = (w: World): Board => stored(w) ?? { ...emptyBoard('', 'projet'), deleted: [] }
const putBoard = (w: World, next: Board) => {
  w.mem[KEY] = next
  w.disk.board = JSON.stringify(next)
}
/**
 * Ce qu'une autre discussion écrit dans le fichier des missions. Lève quand le changement ne change rien,
 * valeur pour valeur de ce qui s'écrit (un `runs.map` sur un id absent, le plus souvent faute d'un `settle`
 * avant lui) : sinon le test échouait plus loin, sans raison visible. Une amorce sans changement passe par `seedBoard`.
 */
export const writeBoard = (w: World, change: (b: Board) => Board) => {
  const base = startingBoard(w)
  const before = canonical(base)
  const next = change(base)
  if (canonical(next) === before) {
    throw new Error(
      'writeBoard : le changement ne change rien au fichier des missions. Cause probable : la mission visée '
        + "n'est pas encore écrite par le mod (il manque un `settle` avant cet appel), ou l'id visé n'existe pas. "
        + 'Pour poser le tableau de départ sans le changer (une amorce), employer `seedBoard(w)`.',
    )
  }
  putBoard(w, next)
}
/** Pose le tableau de départ tel quel (celui qui est enregistré, sinon un tableau vide) : la seule écriture sans changement. */
export const seedBoard = (w: World) => putBoard(w, startingBoard(w))
export const seatOf = (by: string, at: number): CooSeat => ({ by, at, seenAt: at })
export const missionOfB = (now: number, status: Run['status'] = 'active'): Run => ({ ...newRun('implement', now, 'Mission de B'), status, ...(status === 'active' ? { owner: 'session-B' } : {}) })
export const entries = (w: World): any[] => (w.coord.text === undefined ? [] : JSON.parse(w.coord.text).entries)
export const coordFile = (list: unknown[]) => JSON.stringify({ v: 1, root: '', entries: list })

export const openCoo = async ($: any, clock: { advance: (ms: number) => Promise<void> }): Promise<string> => {
  const loading = $.skill.prompt({ skill: COO, text: 'consignes du COO' })
  await settle(clock, 4)
  return (await loading).text
}
