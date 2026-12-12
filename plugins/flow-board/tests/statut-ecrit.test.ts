// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { TOOL, start, world } from './monde-coordination.ts'

// Le statut d'un ticket en fichier local n'est relayé que par l'outil qui a changé sa ligne de statut, et l'annonce
// de compaction d'un worker attend le commit du ticket.
// Invariant : « Le statut relayé d'un ticket est toujours celui du fichier que l'outil du worker vient d'écrire,
// jamais celui d'une autre copie du même ticket ni celui d'un fichier seulement lu ; une lecture ne relaie rien, un
// statut relayé n'est jamais remplacé par un plus ancien, et quand rien ne prouve que l'outil a changé la ligne de
// statut, rien n'est relayé pour ce ticket. »
// Le monde : les faux Bash, Edit et Write appliquent au disque l'effet que le test leur donne (`effect`), comme le
// vrai outil, avant que le mod relise le fichier.

const T0 = 940_000_000
const REL = 'travail/eco/issues/31-un.md'
const WT = `/wt/${REL}`
const READY = '# 31: Un\n\n**Status:** ready-for-agent\n\n- [ ] critère\n'
const DOING = '# 31: Un\n\n**Status:** en cours\n\n- [ ] critère\n'
const DONE = '# 31: Un\n\n**Status:** fait\n\n- [x] critère\n'
const DONE_OTHER_BOX = '# 31: Un\n\n**Status:** fait\n\n- [ ] critère\n'

/** Un worker du groupe C ; `effect` : ce que fait le prochain outil sur le disque. */
const worker = async ($: any, on: any, tokens = 100_000) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const effect: { run?: () => void; failed?: boolean; background?: boolean } = {}
  for (const tool of ['Edit', 'Write', 'Bash']) {
    on('tool.call', { tool: tool as any }, () => {
      effect.run?.()
      effect.run = undefined
      const failed = effect.failed === true
      effect.failed = false
      if (effect.background === true) return { result: { text: 'lancée', stdout: '', backgroundTaskId: 'b1' } }
      return failed ? { result: { text: 'échec', stdout: '' }, isError: true } : { result: { text: 'ok', stdout: '[main abc1234] feat: x\n' } }
    })
  }
  on('session.usage', () => ({ value: { context: { tokens, window: 1_000_000, percent: 50 } } }) as any)
  await start($)
  await $.tool.call({ tool: TOOL, delegate: 'run-s', group: 'C', main: '[abc123]' } as any)
  await clock.advance(1000)
  return { w, clock, effect }
}

/** L'entrée de relais du worker, la plus récente de ses deux copies. */
const entryOf = (w: ReturnType<typeof world>): any => {
  const file = Object.entries(w.files).find(([path]) => path.endsWith('.entry.json') && path.includes('run-s'))?.[1]
  const fromFile = file !== undefined ? JSON.parse(file).entry : undefined
  const fromStore = (w.mem['relay:run-s:session-A'] as any)?.entry
  return [fromFile, fromStore].filter(Boolean).sort((x, y) => y.at - x.at)[0]
}
const relayed = (w: ReturnType<typeof world>) => entryOf(w)?.tickets?.['31']?.status
const said = (out: any): string => [String(out?.result ?? ''), ...(out?.context ?? [])].join('\n')

test('un set « done » puis un cat d’un fichier resté « ready-for-agent » : le relais garde « done »', { timeoutMs: 20000 }, async ($, on) => {
  const { w, effect } = await worker($, on)
  w.files[REL] = READY
  await $.tool.call({ tool: TOOL, set: [{ id: '31', status: 'done' }] } as any)
  expect(relayed(w)).toBe('done')
  await $.tool.call({ tool: 'Bash', command: `cat ${REL}` } as any)
  await $.tool.call({ tool: 'Bash', command: `grep -n Status ${WT}` } as any)
  expect(relayed(w)).toBe('done')
  // Témoin : une commande qui écrit le même fichier relaie bien.
  effect.run = () => (w.files[REL] = DOING)
  await $.tool.call({ tool: 'Bash', command: `sed -i '' 's/ready-for-agent/en cours/' ${REL}` } as any)
  expect(relayed(w)).toBe('doing')
})

test('une commande de lecture seule ne relaie rien même si la ligne change pendant qu’elle tourne ; une commande qui écrit, si', { timeoutMs: 20000 }, async ($, on) => {
  const { w, effect } = await worker($, on)
  w.files[REL] = DOING
  // Une autre session réécrit le fichier pendant le `sed -n` du worker.
  effect.run = () => (w.files[REL] = READY)
  await $.tool.call({ tool: 'Bash', command: `sed -n 1,20p ${REL}` } as any)
  expect(relayed(w)).toBeUndefined()
  effect.run = () => (w.files[REL] = DONE)
  await $.tool.call({ tool: 'Bash', command: `python3 scripts/patch.py ${REL} "ready-for-agent" "fait"` } as any)
  expect(relayed(w)).toBe('done')
})

test('un commit fait avant le passage à « fait » (celui d’un autre ticket) n’annonce rien ; le premier commit après l’annonce', { timeoutMs: 20000 }, async ($, on) => {
  const { w, effect } = await worker($, on, 500_000)
  w.files[REL] = READY
  effect.run = () => (w.files[REL] = DOING)
  await $.tool.call({ tool: 'Edit', file_path: REL, old_string: 'ready-for-agent', new_string: 'en cours' } as any)
  await $.tool.call({ tool: 'Bash', command: 'git commit -m "fix: x" -- a.ts' } as any)
  effect.run = () => (w.files[REL] = DONE)
  const edit = await $.tool.call({ tool: 'Edit', file_path: REL, old_string: 'en cours', new_string: 'fait' } as any)
  expect(relayed(w)).toBe('done')
  expect(said(edit)).not.toContain('ticket 31 is done')
  const commit = await $.tool.call({ tool: 'Bash', command: `git commit -m "feat: x" -- ${REL}` } as any)
  expect(said(commit)).toContain('ticket 31 is done')
})

test('un ticket clos par son fichier puis rouvert avant le commit : le commit n’annonce rien', { timeoutMs: 20000 }, async ($, on) => {
  const { w, effect } = await worker($, on, 500_000)
  w.files[REL] = DOING
  await $.tool.call({ tool: TOOL, set: [{ id: '31', status: 'doing' }] } as any)
  effect.run = () => (w.files[REL] = DONE)
  await $.tool.call({ tool: 'Edit', file_path: REL, old_string: 'en cours', new_string: 'fait' } as any)
  await $.tool.call({ tool: TOOL, set: [{ id: '31', status: 'doing' }] } as any)
  const commit = await $.tool.call({ tool: 'Bash', command: 'git commit -m "feat: x"' } as any)
  expect(relayed(w)).toBe('doing')
  expect(said(commit)).not.toContain('ticket 31 is done')
})

test('une lecture puis une écriture : la lecture ne relaie rien, l’écriture relaie', { timeoutMs: 20000 }, async ($, on) => {
  const { w, effect } = await worker($, on)
  w.files[REL] = DOING
  await $.tool.call({ tool: 'Bash', command: `sed -n 1,5p ${REL}` } as any)
  expect(relayed(w)).toBeUndefined()
  effect.run = () => (w.files[REL] = DONE)
  await $.tool.call({ tool: 'Bash', command: `sed -i '' 's/en cours/fait/' ${REL}` } as any)
  expect(relayed(w)).toBe('done')
  // Le sed de macOS (-I) écrit aussi : jamais pris pour une lecture.
  effect.run = () => (w.files[REL] = DOING)
  await $.tool.call({ tool: 'Bash', command: `sed -I '' 's/fait/en cours/' ${REL}` } as any)
  expect(relayed(w)).toBe('doing')
})

test('un Edit qui ne touche pas la ligne de statut ne relaie rien ; un Edit qui la change relaie', { timeoutMs: 20000 }, async ($, on) => {
  const { w, effect } = await worker($, on)
  w.files[WT] = DONE_OTHER_BOX
  effect.run = () => (w.files[WT] = DONE)
  await $.tool.call({ tool: 'Edit', file_path: WT, old_string: '- [ ]', new_string: '- [x]' } as any)
  expect(relayed(w)).toBeUndefined()
  w.files[WT] = DOING
  effect.run = () => (w.files[WT] = DONE)
  await $.tool.call({ tool: 'Edit', file_path: WT, old_string: 'en cours', new_string: 'fait' } as any)
  expect(relayed(w)).toBe('done')
})

test('un fichier absent avant et créé par la commande compte comme changé ; un Write du même texte ne relaie rien', { timeoutMs: 20000 }, async ($, on) => {
  const { w, effect } = await worker($, on)
  delete w.files[REL]
  effect.run = () => (w.files[REL] = DOING)
  await $.tool.call({ tool: 'Bash', command: `cp /tmp/x.md ${REL}` } as any)
  expect(relayed(w)).toBe('doing')
  await $.tool.call({ tool: TOOL, set: [{ id: '31', status: 'blocked', why: 'attend' }] } as any)
  // Write du texte déjà sur le disque : la ligne n'a pas changé.
  await $.tool.call({ tool: 'Write', file_path: REL, content: DOING } as any)
  expect(relayed(w)).toBe('blocked')
})

test('une commande en échec qui a changé la ligne relaie quand même ; une commande en arrière-plan ne relaie rien', { timeoutMs: 20000 }, async ($, on) => {
  const { w, effect } = await worker($, on)
  w.files[REL] = DOING
  effect.run = () => (w.files[REL] = DONE)
  effect.failed = true
  await $.tool.call({ tool: 'Bash', command: `python3 scripts/patch.py ${REL} "en cours" "fait" && git commit -m x` } as any)
  expect(relayed(w)).toBe('done')
  effect.background = true
  effect.run = () => (w.files[REL] = DOING)
  await $.tool.call({ tool: 'Bash', command: `sed -i '' 's/fait/en cours/' ${REL}`, run_in_background: true } as any)
  expect(relayed(w)).toBe('done')
})

test('le fichier passé « fait » par Edit avant le commit : pas d’annonce ; le commit l’annonce', { timeoutMs: 20000 }, async ($, on) => {
  const { w, effect } = await worker($, on, 500_000)
  w.files[REL] = READY
  effect.run = () => (w.files[REL] = DOING)
  await $.tool.call({ tool: 'Edit', file_path: REL, old_string: 'ready-for-agent', new_string: 'en cours' } as any)
  expect(relayed(w)).toBe('doing')
  effect.run = () => (w.files[REL] = DONE)
  const edit = await $.tool.call({ tool: 'Edit', file_path: REL, old_string: 'en cours', new_string: 'fait' } as any)
  expect(relayed(w)).toBe('done')
  expect(said(edit)).not.toContain('ticket 31 is done')
  const commit = await $.tool.call({ tool: 'Bash', command: `git commit -m "feat: x" -- ${REL}` } as any)
  expect(said(commit)).toContain('ticket 31 is done')
})

test('le passage à « fait » et le commit dans la même commande : l’annonce part avec elle', { timeoutMs: 20000 }, async ($, on) => {
  const { w, effect } = await worker($, on, 500_000)
  w.files[REL] = DOING
  await $.tool.call({ tool: TOOL, set: [{ id: '31', status: 'doing' }] } as any)
  effect.run = () => (w.files[REL] = DONE)
  const out = await $.tool.call({ tool: 'Bash', command: `python3 scripts/patch.py ${REL} "en cours" "fait" && git commit -m "feat: x" -- ${REL}` } as any)
  expect(relayed(w)).toBe('done')
  expect(said(out)).toContain('ticket 31 is done')
})

test('un set « done » du worker après son commit annonce comme avant', { timeoutMs: 20000 }, async ($, on) => {
  await worker($, on, 500_000)
  await $.tool.call({ tool: TOOL, set: [{ id: '31', status: 'doing' }] } as any)
  await $.tool.call({ tool: 'Bash', command: 'git commit -m "feat: x"' } as any)
  const out = await $.tool.call({ tool: TOOL, set: [{ id: '31', status: 'done' }] } as any)
  expect(said(out)).toContain('ticket 31 is done')
})
