// Le disque des tests. `memoryDisk(on)` : le fichier commun des missions, absent et qui refuse d'être écrit, pour les tests
// dont le faux moteur ne répondait pas aux appels `$.fs` : sans réponse, quand le mod sait où est ~/.claude (la suite
// complète de `scripts/check.sh`), la lecture de ce fichier rate, et ce qui exige une relecture réussie
// (un lancement de groupe ou de lot) ne part pas. Absent, il se lit bien, et le board reste dans
// `$.store`, comme ces tests l'attendent. Tout autre chemin reste sans réponse, comme avant.
// `fileDisk()` : un vrai petit disque en mémoire, avec les versions, l'écriture sous condition, le retrait, le renommage
// et la copie que le moteur offre depuis Claude Code 2.1.333. Un module d'aide, pas un fichier de test.

const isBoardFile = (path: string): boolean => path.includes('/flow-board/parcours/')

export const memoryDisk = (on: any): void => {
  const refuse = (path: string): never => {
    throw new Error(`pas de disque dans ce test : ${path}`)
  }
  on('fs.exists', (_$: unknown, e: { path: string }) => (isBoardFile(e.path) ? ({ value: false } as any) : refuse(e.path)))
  on('fs.read', (_$: unknown, e: { path: string }) => refuse(e.path))
  on('fs.write', (_$: unknown, e: { path: string }) => refuse(e.path))
}

type Condition = { ifVersion: number | undefined }
type Held = { text: string; version: number; mtimeMs: number }

/**
 * Un disque en mémoire : `files` se pose et se relit par `put` et `text` ; `fs` a la forme de `$.fs`. `now` date les
 * écritures. `hook`, appelé avant chaque geste avec son nom et son chemin, sert à lever, à compter ou à glisser l'écriture
 * d'un autre processus entre deux gestes. `log` garde les gestes qui changent le disque. Une condition dont la version manque
 * n'en est plus une : le geste se fait.
 */
export const fileDisk = (now: () => number) => {
  const files = new Map<string, Held>()
  const log: string[] = []
  let versions = 100
  const disk = {
    hook: undefined as undefined | ((call: string, path: string) => void | Promise<void>),
    log,
    put: (path: string, text: string, mtimeMs = now() - 60_000): void => void files.set(path, { text, version: ++versions, mtimeMs }),
    text: (path: string): string | undefined => files.get(path)?.text,
    drop: (path: string): boolean => files.delete(path),
    paths: (): string[] => [...files.keys()].sort(),
    fs: {
      exists: async (path: string) => {
        await disk.hook?.('exists', path)
        return files.has(path)
      },
      read: async (path: string) => {
        await disk.hook?.('read', path)
        return held(path).text
      },
      stat: async (path: string) => {
        await disk.hook?.('stat', path)
        const f = held(path)
        return { kind: 'file', size: f.text.length, mtimeMs: f.mtimeMs, isLink: false, version: f.version as number | undefined }
      },
      list: async (dir: string) => {
        await disk.hook?.('list', dir)
        const under = [...files].filter(([path]) => path.startsWith(`${dir}/`))
        if (under.length === 0) throw new Error(`fs.list ${dir} failed: ENOENT`)
        const names = new Map<string, { name: string; kind: string; size: number; mtimeMs: number; isLink: boolean }>()
        for (const [path, f] of under) {
          const [name, ...rest] = path.slice(dir.length + 1).split('/') as [string, ...string[]]
          names.set(name, rest.length ? { name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false } : { name, kind: 'file', size: f.text.length, mtimeMs: f.mtimeMs, isLink: false })
        }
        return [...names.values()]
      },
      write: async (path: string, text: string, condition?: Condition): Promise<any> => {
        await disk.hook?.('write', path)
        const version = files.get(path)?.version ?? 0
        if (condition?.ifVersion !== undefined && condition.ifVersion !== version) return { isSet: false, version }
        log.push(`write ${path}`)
        disk.put(path, text, now())
        return condition ? { isSet: true, version: files.get(path)!.version } : undefined
      },
      remove: async (path: string, condition?: Condition): Promise<any> => {
        await disk.hook?.('remove', path)
        const version = files.get(path)?.version ?? 0
        if (condition?.ifVersion !== undefined && condition.ifVersion !== version) return { isDeleted: false, version }
        held(path)
        log.push(`remove ${path}`)
        files.delete(path)
        return condition ? { isDeleted: true, version: 0 } : undefined
      },
      rename: async (from: string, to: string) => {
        await disk.hook?.('rename', to)
        const f = held(from)
        log.push(`rename ${from} ${to}`)
        files.delete(from)
        files.set(to, { ...f, version: ++versions })
      },
      copy: async (from: string, to: string) => {
        await disk.hook?.('copy', to)
        const f = held(from)
        log.push(`copy ${from} ${to}`)
        disk.put(to, f.text, f.mtimeMs)
      },
    },
  }
  const held = (path: string): Held => {
    const f = files.get(path)
    if (!f) throw new Error(`fs ${path} failed: ENOENT`)
    return f
  }
  return disk
}
export type FileDisk = ReturnType<typeof fileDisk>
