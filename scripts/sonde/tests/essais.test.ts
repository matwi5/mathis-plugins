import { expect, mock, test } from 'claude-code/testing'

import { isFsName, parseAgent, parseFs } from '../hooks/essais.ts'

// Le moteur sous la sonde : l'environnement, les commandes et un disque en mémoire à écriture conditionnelle.
const engine = (on: any, env: Record<string, string>) => {
  mock.clock(on, { now: 1_000_000 })
  const files = new Map<string, { text: string; version: number }>()
  let last = 0
  const journal: string[] = []
  const answer = (value: unknown) => ({ value }) as any
  on('env.get', (_$: unknown, e: any) => answer(env[e.name]))
  on('session.start', (_$: unknown, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => answer({}))
  on('fs.write', (_$: unknown, e: any) => {
    if (e.path.startsWith('/j/')) {
      journal.push(e.text)
      return answer(undefined)
    }
    const stands = files.get(e.path)?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== stands) return answer({ isSet: false, version: stands })
    files.set(e.path, { text: e.text, version: ++last })
    return answer(e.ifVersion === undefined ? undefined : { isSet: true, version: last })
  })
  on('fs.read', (_$: unknown, e: any) => answer(files.get(e.path)?.text ?? ''))
  on('fs.rename', (_$: unknown, e: any) => {
    files.set(e.to, { text: files.get(e.from)!.text, version: ++last })
    files.delete(e.from)
    return answer(undefined)
  })
  on('fs.remove', (_$: unknown, e: any) => {
    const stands = files.get(e.path)?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== stands) return answer({ isDeleted: false, version: stands })
    files.delete(e.path)
    return answer(e.ifVersion === undefined ? undefined : { isDeleted: true, version: 0 })
  })
  return { files, journal }
}

const start = ($: any) => $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/w' } as any)

test('SONDE_AGENT : la voie, le modèle et l’effort, ou rien hors de cette forme', () => {
  expect(parseAgent('appel,sonnet,medium')).toEqual({ voie: 'appel', model: 'sonnet', effort: 'medium' })
  expect(parseAgent('spawn,haiku,-')).toEqual({ voie: 'spawn', model: 'haiku' })
  expect(parseAgent('etape,-,low')).toEqual({ voie: 'etape', effort: 'low' })
  for (const text of [undefined, '', 'appel', 'appel,sonnet', 'autre,sonnet,low', 'appel,son net,low', 'appel,sonnet,low,x']) {
    expect(parseAgent(text)).toBeNull()
  }
})

test('/sonde-fs ne prend qu’un nom de fichier du dossier d’essai', () => {
  for (const name of ['a.json', 'a-1', 'reglage.json.verrou']) expect(isFsName(name)).toBe(true)
  for (const name of [undefined, '', '..', '.cache', '../a', 'a/b', '/a', 'a\\b', '~', 'C:a']) expect(isFsName(name)).toBe(false)
  expect(parseFs('retirer ../a -')).toBeNull()
  expect(parseFs('renommer a /b')).toBeNull()
})

test('/sonde-fs : chaque opération a sa forme', () => {
  expect(parseFs('stat a')).toEqual({ op: 'stat', names: ['a'], text: '', n: 0 })
  expect(parseFs('ecrire a 0 deux mots')).toEqual({ op: 'ecrire', names: ['a'], version: 0, text: 'deux mots', n: 0 })
  expect(parseFs('ecrire a - x')).toEqual({ op: 'ecrire', names: ['a'], text: 'x', n: 0 })
  expect(parseFs('renommer a b')).toEqual({ op: 'renommer', names: ['a', 'b'], text: '', n: 0 })
  expect(parseFs('course a 200')).toEqual({ op: 'course', names: ['a'], text: '', n: 200 })
  for (const args of ['', 'stat', 'stat a b', 'ecrire a', 'ecrire a x texte', 'retirer a 0 b', 'course a 0', 'course a 99999', 'effacer a 1']) {
    expect(parseFs(args)).toBeNull()
  }
})

test('/sonde-fs écrit sous condition dans le dossier d’essai et note ce que le moteur rend', async ($, on) => {
  const { files, journal } = engine(on, { SONDE_JOURNAUX: '/j', SONDE_FS: '/essai' })
  await start($)
  await $.command.run({ command: 'sonde-fs', args: 'ecrire a 0 un' } as any)
  expect(files.get('/essai/a')?.text).toBe('un')
  const second = await $.command.run({ command: 'sonde-fs', args: 'ecrire a 0 deux' } as any)
  expect(second.text).toMatch(/"isSet":false/)
  expect(files.get('/essai/a')?.text).toBe('un')
  expect(journal.at(-1)).toMatch(/"ev":"fs:ecrire".*"isSet":false/)
})

test('/sonde-fs compte ajoute un par tour sous verrou, et ne laisse ni verrou ni temporaire', async ($, on) => {
  const { files } = engine(on, { SONDE_JOURNAUX: '/j', SONDE_FS: '/essai' })
  await start($)
  await $.command.run({ command: 'sonde-fs', args: 'ecrire total - 0' } as any)
  const r = await $.command.run({ command: 'sonde-fs', args: 'compte total 5' } as any)
  expect(r.text).toMatch(/"ajouts":5/)
  expect([...files.keys()]).toEqual(['/essai/total'])
  expect(files.get('/essai/total')?.text).toBe('5')
})
