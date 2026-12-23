// Le faux git des tests qui règlent la présence du dépôt distant : ce que git répond aux deux lectures de la mesure
// (« dans un dépôt ? », puis l'adresse d'`origin`), sortie d'erreur comprise, telle que git 2.54.0 l'écrit en anglais.
// Un module d'aide, pas un fichier de test.

export const INSIDE = 'rev-parse --is-inside-work-tree'
export const ORIGIN = 'remote get-url origin'

/** Une réponse de git ; `throws` : la commande lève, comme un délai dépassé ; `after` : ce qu'elle attend avant de répondre. */
export type Said = { code?: number; out?: string; err?: string; throws?: boolean; after?: Promise<void> }
/**
 * Ce que git répond aux deux lectures ; `fetch` : ce que `git fetch` attend avant de finir ; `branch` : la branche d'ici
 * (`feature` sans elle) ; `isUnfetched` : aucune branche d'`origin` n'est encore connue ici ; `log` : les commits de la
 * branche, du plus récent au plus ancien (sans lui, la liste et le compte échouent) ; `isCountBroken`, `isLogBroken` : le
 * compte, ou la liste, échoue seul ; `upstream` : la branche suivie (`refs/remotes/…`, ou `refs/heads/…` de ce dépôt même) et
 * les commits qu'elle a déjà (aucune sans lui : git répond 128) ; `isUpstreamSilent` : git ne répond pas à cette lecture.
 */
export type Git = { inside: Said; origin: Said; fetch?: Promise<void>; branch?: string; isUnfetched?: boolean; log?: Commit[]; isCountBroken?: boolean; isLogBroken?: boolean; upstream?: { ref: string; has: string[] }; isUpstreamSilent?: boolean }
/** Un commit : sa date en secondes, comme git la garde. */
export type Commit = { sha: string; at: number; subject: string }

export const NO_GIT: Said = { code: 128, err: 'fatal: not a git repository (or any of the parent directories): .git\n' }
/** Un dépôt dont `origin` a une adresse sur GitHub. */
export const REMOTE: Git = { inside: { out: 'true\n' }, origin: { out: 'git@github.com:me/proj.git\n' } }
/** Un dépôt sans `origin`. */
export const NO_ORIGIN: Git = { inside: { out: 'true\n' }, origin: { code: 2, err: "error: No such remote 'origin'\n" } }
/** Un dossier hors de tout dépôt. */
export const OUTSIDE: Git = { inside: NO_GIT, origin: NO_GIT }
/** Une lecture ratée : git ne répond pas. */
export const SILENT: Git = { inside: { throws: true }, origin: { throws: true } }

export type GitCall = { args: string; env: Record<string, string> }

/**
 * Répond à git dans un projet de racine `root` : la présence d'après `git` (que le test change en route), la branche
 * d'ici et un `origin/main`, et un échec pour le reste. `calls` : chaque commande et l'environnement posé.
 */
export const fakeGit = (on: any, first: Git, root: string) => {
  const g = { git: first, calls: [] as GitCall[] }
  on('process.run', async (_$: unknown, e: { argv: readonly string[]; init?: { env?: Record<string, string> } }) => {
    const args = e.argv.slice(e.argv.indexOf('core.quotepath=off') + 1).join(' ')
    g.calls.push({ args, env: { ...e.init?.env } })
    const out = (stdout: string, exitCode = 0, stderr = '') => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } })
    const said = args === INSIDE ? g.git.inside : args === ORIGIN ? g.git.origin : null
    await said?.after
    if (said?.throws) throw new Error('timed out')
    if (said) return out(said.out ?? '', said.code ?? 0, said.err ?? '')
    if (args.startsWith('fetch')) {
      await g.git.fetch
      return out('')
    }
    if (args === 'rev-parse --show-toplevel') return out(root)
    if (args.startsWith('symbolic-ref') && !g.git.isUnfetched) return out('origin/main')
    if (args === 'rev-parse --abbrev-ref HEAD') return out(g.git.branch ?? 'feature')
    if (args === 'rev-parse HEAD') return out(g.git.log?.[0]?.sha.padEnd(40, '0') ?? 'a'.repeat(40))
    const { upstream } = g.git
    if (args === 'rev-parse --symbolic-full-name @{u}') {
      if (g.git.isUpstreamSilent) throw new Error('timed out')
      return upstream ? out(upstream.ref) : out('', 128, "fatal: no upstream configured for branch 'feature'\n")
    }
    if (upstream && args === 'rev-parse --abbrev-ref --symbolic-full-name @{u}') return out(upstream.ref.replace(/^refs\/(remotes|heads)\//, ''))
    if (upstream && args === 'rev-parse @{u}') return out('b'.repeat(40))
    if (g.git.log && /^(rev-list|log) /.test(args)) {
      // Sans `origin`, git ne connaît pas `origin/HEAD`.
      if (args.includes('origin/HEAD') && (g.git.origin.code ?? 0) !== 0) return out('', 128)
      // Comme git : `--max-age` garde les commits datés de cette seconde ou d'après, `--max-count` les plus récents.
      const number = (name: string): number => Number(args.match(new RegExp(`--${name}=(\\d+)(?= |$)`))?.[1] ?? NaN)
      const age = number('max-age')
      const all = g.git.log.filter(c => (Number.isNaN(age) || c.at >= age) && !(args.includes('@{u}..HEAD') && upstream?.has.includes(c.sha)))
      if (args.startsWith('rev-list')) return g.git.isCountBroken ? out('', 128) : out(`${all.length}\n`)
      return g.git.isLogBroken ? out('', 128) : out(all.slice(0, number('max-count')).map(c => `${c.sha}\u001f${c.at}\u001f${c.subject}`).join('\n'))
    }
    return out('', 1)
  })
  return g
}
