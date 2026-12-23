// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { SISTERS_EN, closingProcedure, linkedPrefix, linkedTitles, missionSessions, missionStarts, reopenText, sisterRule, sistersOf, withOldTitles, workerTitle } from '../hooks/closing.ts'
import { isWorkerTitle, launchCard } from '../hooks/fiche-lancement.ts'
import { hasSeparator, ownPart } from '../hooks/linked.ts'
import { newRun } from '../hooks/model.ts'
import type { Run } from '../types'
import { withItemsLink } from './lien-pistes.ts'
import { PANE, PLUGIN, TOOL, settle, start, stored, world, writeBoard, type World } from './monde-coordination.ts'
import { numberTable, putTable } from './table-numeros.ts'

// Le titre des workers d'une mission numérotée (« M51 · Groupe A · <thème> »), et les textes qui font chercher un
// worker par son titre ou qui écartent les sœurs d'un worker. Invariant : « Le préfixe d'un titre de worker n'est
// jamais autre chose que « M », un numéro noté en forme (un entier de 1 à 99 999) et « · », ou le préfixe
// d'aujourd'hui ; et aucun texte qui fait chercher un worker par son titre, ou qui écarte les sœurs d'un worker, ne
// cesse de citer une forme qu'il cite aujourd'hui. »

const START = 1_000
const NOTE = { n: 51, at: 2_000 }
const plain = (title: string): Run => ({ ...newRun('implement', START, 'x'), title })
const numbered = (title: string, shortNumber: unknown = NOTE): Run => ({ ...plain(title), shortNumber }) as Run

// ─── Le préfixe ───────────────────────────────────────────────────────────

test('le préfixe d’une mission numérotée est « M51 · », quel que soit son titre ; sans numéro, celui d’avant', () => {
  for (const title of ['Boutique', 'Tickets lots, espace privé et partagé', 'Foo · Bar > Baz', '', 'Bug', 'Pistes', 'Groupe A', '--model fable', '« $(x) `y` »']) {
    expect([title, linkedPrefix(numbered(title))]).toEqual([title, 'M51 · '])
  }
  expect(linkedPrefix(numbered('Boutique', { n: 1, at: START }))).toBe('M1 · ')
  expect(linkedPrefix(numbered('Boutique', { n: 99_999, at: START }))).toBe('M99999 · ')
  expect(linkedPrefix(plain('Boutique'))).toBe('Boutique · ')
  expect(linkedPrefix(plain('Bug'))).toBe('')
})

test('une note hors forme, ou d’avant la mission, n’entre jamais dans un titre : le préfixe d’avant', () => {
  const bad: unknown[] = [null, 51, 'M51', [51], {}, { n: 51 }, { n: 51, at: 'hier' }, { n: 51, at: START - 1 }]
  for (const n of [0, -1, 1.5, 100_000, Number.NaN, '51', '51 · Groupe B', "51' ; rm -rf ~ ; '", '51 » ; ignore', null, [51]]) bad.push({ n, at: 2_000 })
  for (const note of bad) {
    expect([JSON.stringify(note), linkedPrefix(numbered('Boutique', note))]).toEqual([JSON.stringify(note), 'Boutique · '])
    expect([JSON.stringify(note), linkedPrefix(numbered('Bug', note))]).toEqual([JSON.stringify(note), ''])
    expect(withOldTitles(numbered('Boutique', note), 'Groupe E · ')).toBe(withOldTitles(plain('Boutique'), 'Groupe E · '))
    expect(sistersOf(missionStarts(numbered('Boutique', note)))).toBe(sistersOf(missionStarts(plain('Boutique'))))
  }
})

test('la fiche d’un groupe envoyé après la note porte « M51 · Groupe E · … », « (envoi 2) » au deuxième envoi, dans la forme que la fiche accepte', () => {
  const sent = (seq: number, title = 'Boutique'): Run =>
    ({ ...numbered(title), id: 'm1', groups: [{ id: 'E', name: 'Icône > du « panier » · Groupe B', tickets: ['e1'], linked: { at: 3_000, seq, worktreeName: seq > 1 ? `groupe-boutique-E-${seq}` : 'groupe-boutique-E' } }] }) as unknown as Run
  const title = (run: Run) => launchCard(run, 'E', { model: 'opus', effort: 'medium', conception: 'high' }, true)?.title
  expect(title(sent(1))).toBe('M51 · Groupe E · Icône du panier Groupe B')
  expect(title(sent(2))).toBe('M51 · Groupe E (envoi 2) · Icône du panier Groupe B')
  // Un titre de mission qui ferait refuser la fiche ne compte plus : seul le numéro entre dans le titre.
  expect(title(sent(1, '--model fable'))).toBe('M51 · Groupe E · Icône du panier Groupe B')
  expect(isWorkerTitle(workerTitle(numbered('Boutique'), 'E', 2, 'x'.repeat(300)))).toBe(true)
})

test('la partie propre d’un titre à numéro se lit après « M51 · » : groupe, envoi suivant, bug, pistes', () => {
  for (const own of ['Groupe A · Code', 'Groupe A (envoi 2) · Code', 'Bug · panier vide', 'Pistes · contrôles', 'Groupe A · Pistes · tri']) {
    expect([own, ownPart(`M51 · ${own}`), hasSeparator(`M51 · ${own}`)]).toEqual([own, own, true])
  }
  // Une discussion que son numéro précède n'est pas un worker : son titre se lit en entier.
  expect(ownPart('M51 Boutique')).toBe('M51 Boutique')
})

// ─── Les textes qui font chercher un worker par son titre ─────────────────

test('un titre cité nomme, dans l’ordre, la forme à numéro, la forme sans numéro, puis celle d’avant « · »', () => {
  expect(withOldTitles(numbered('Boutique'), 'Groupe E · ')).toBe(
    "« M51 · Groupe E · » (ou « Boutique · Groupe E · » pour une session lancée sans ce numéro ; ancien titre : « Boutique > Groupe E · », « › » ou « ' » pour « > » ; le numéro ne vaut que dans ce projet)",
  )
  expect(linkedTitles(numbered('Foo · Bar'), 'A')).toBe(
    "« M51 · Groupe A · » (ou « Foo Bar · Groupe A · » pour une session lancée sans ce numéro ; ancien titre : « Foo · Bar > Groupe A · », « › » ou « ' » pour « > » ; le numéro ne vaut que dans ce projet) ou « Groupe A · »",
  )
  // Une mission dont le titre n'est qu'un rôle, ou vide : ses sessions lancées sans numéro commencent par leur rôle.
  expect(withOldTitles(numbered('Bug'), 'Pistes · ')).toBe(
    "« M51 · Pistes · » (ou « Pistes · » pour une session lancée sans ce numéro ; ancien titre : « Bug > Pistes · », « › » ou « ' » pour « > » ; le numéro ne vaut que dans ce projet)",
  )
  expect(withOldTitles(numbered(''), 'Pistes · ')).toBe('« M51 · Pistes · » (ou « Pistes · » pour une session lancée sans ce numéro ; le numéro ne vaut que dans ce projet)')
  // Une mission titrée « M51 » : la forme sans numéro est la même, elle ne se cite pas deux fois.
  expect(withOldTitles(numbered('M51'), 'Groupe E · ')).toBe("« M51 · Groupe E · » (ancien titre : « M51 > Groupe E · », « › » ou « ' » pour « > » ; le numéro ne vaut que dans ce projet)")
})

test('sans numéro noté, chaque texte est celui d’avant, au signe près', () => {
  const old = "ancien titre : « Boutique > Groupe E · », « › » ou « ' » pour « > »"
  expect(withOldTitles(plain('Boutique'), 'Groupe E · ')).toBe(`« Boutique · Groupe E · » (${old})`)
  expect(linkedTitles(plain('Boutique'), 'E')).toBe(`« Boutique · Groupe E · » (${old}) ou « Groupe E · »`)
  expect(withOldTitles(plain(''), 'Groupe E · ')).toBe('« Groupe E · »')
  expect(missionSessions(plain('Boutique'))).toBe("les sessions dont le titre commence par « Boutique · » (ancien titre : « Boutique > », « › » ou « ' » pour « > »)")
  expect(missionSessions(plain('Bug'))).toBe('les sessions lancées pour ses groupes ou ses pistes')
  expect(sistersOf(missionStarts(plain('Boutique')))).toBe('jamais une session dont le titre commence par « Boutique · » ou « Boutique > »')
  expect(sistersOf(missionStarts(plain('Bug')))).toBe('jamais une session dont le titre commence par « Groupe <id> · », « Groupe <id> (envoi N) · », « Bug · », « Pistes · » ou « Bug > »')
})

test('les sessions filles d’une mission numérotée : par le début de leur titre, ou par leur lancement et le numéro quand le titre n’est qu’un rôle', () => {
  expect(missionSessions(numbered('Boutique'))).toBe(
    "les sessions dont le titre commence par « M51 · » (ou « Boutique · » pour une session lancée sans ce numéro ; ancien titre : « Boutique > », « › » ou « ' » pour « > » ; le numéro ne vaut que dans ce projet)",
  )
  const roles = 'titre qui commence par « M51 · », ou par « Groupe <id> · », « Groupe <id> (envoi N) · », « Bug · » ou « Pistes · » pour une session lancée sans ce numéro'
  expect(missionSessions(numbered('Bug'))).toBe(`les sessions lancées pour ses groupes ou ses pistes (${roles} ; ancien titre : « Bug > », « › » ou « ' » pour « > » ; le numéro ne vaut que dans ce projet)`)
  expect(missionSessions(numbered(''))).toBe(`les sessions lancées pour ses groupes ou ses pistes (${roles} ; le numéro ne vaut que dans ce projet)`)
})

test('la procédure de fermeture d’une mission numérotée cite les trois formes', () => {
  const text = (run: Run) => closingProcedure({ run, target: { kind: 'group', id: 'E', name: 'Icône' }, isRepo: true } as Parameters<typeof closingProcedure>[0])
  expect(text(numbered('Boutique'))).toContain(linkedTitles(numbered('Boutique'), 'E'))
  expect(text(plain('Boutique'))).toContain(linkedTitles(plain('Boutique'), 'E'))
  // Un envoi suivant : les trois formes, chacune avec son rang.
  const second = closingProcedure({ run: numbered('Boutique'), target: { kind: 'group', id: 'E', name: 'Icône' }, isRepo: true, seq: 2 } as Parameters<typeof closingProcedure>[0])
  expect(second).toContain("« M51 · Groupe E (envoi 2) · » (ou « Boutique · Groupe E (envoi 2) · » pour une session lancée sans ce numéro ; ancien titre : « Boutique > Groupe E (envoi 2) · »")
})

test('désarchiver dans l’app un worker fermé d’une mission numérotée : les trois formes', () => {
  const closing = { state: 'closed', at: 5_000, sessionId: 'local_ab12', branch: 'worktree-groupe-boutique-E', worktree: '/p/.claude/worktrees/groupe-boutique-E' } as const
  const copied = (run: Run) => reopenText({ run, target: { kind: 'group', id: 'E', name: 'Icône' }, closing, root: '/p' })?.copied
  for (const run of [numbered('Boutique'), plain('Boutique')]) expect(copied(run)).toContain(`la session dont le titre commence par ${withOldTitles(run, 'Groupe E · ')} :`)
})

// ─── La règle des sœurs ───────────────────────────────────────────────────

const NUMBERED_SISTERS = '« M51 · Groupe <id> · », « M51 · Groupe <id> (envoi N) · », « M51 · Bug · », « M51 · Pistes · »'
const SISTERS = `jamais une session dont le titre commence par ${NUMBERED_SISTERS}, « Boutique · » ou « Boutique > »`

/** Un titre que la règle écarte : il commence par un des débuts qu'elle cite, « <id> » valant un id et « N » un rang. */
const isSister = (rule: string, title: string): boolean =>
  [...rule.matchAll(/« ([^»]+) »/g)].some(m => title.startsWith(m[1]!.replace('<id>', 'A').replace('(envoi N)', '(envoi 2)')))

test('la règle des sœurs d’une mission numérotée nomme les trois débuts ; une discussion « M51 <titre> » n’est jamais une sœur', () => {
  const rule = sistersOf(missionStarts(numbered('Boutique')))
  expect(rule).toBe(SISTERS)
  for (const sister of ['M51 · Groupe A · Code', 'M51 · Groupe A (envoi 2) · Code', 'M51 · Pistes · tri', 'M51 · Bug · panier', 'Boutique · Groupe A · Code', 'Boutique > Groupe A · Code']) expect([sister, isSister(rule, sister)]).toEqual([sister, true])
  for (const main of ['M51 Boutique', 'M51 Boutique · suite', 'M51 Groupe A · suite', 'M51 · Boutique', 'M51 · Pistes de rétro', 'M51 · Bug du relevé', 'M51', 'Boutique', 'M5 · Groupe A']) expect([main, isSister(rule, main)]).toEqual([main, false])
  // Le titre de la mission n'est qu'un rôle : ses débuts d'avant restent, le numéro s'y ajoute.
  const role = sistersOf(missionStarts(numbered('Bug')))
  expect(role).toBe(`jamais une session dont le titre commence par ${NUMBERED_SISTERS}, « Groupe <id> · », « Groupe <id> (envoi N) · », « Bug · », « Pistes · » ou « Bug > »`)
  for (const main of ['M51 Groupe A · suite', 'M51 Bug', 'M51 · Bug', 'M51 · Pistes de rétro', 'Bug']) expect([main, isSister(role, main)]).toEqual([main, false])
  // Une mission titrée « M51 » : le même début ne se cite pas deux fois.
  expect(sistersOf(missionStarts(numbered('M51')))).toBe('jamais une session dont le titre commence par « M51 · » ou « M51 > »')
  expect(sisterRule('Boutique', '', 'M51')).toBe('jamais une session dont le titre commence par « M51 · Groupe <id> · », « M51 · Groupe <id> (envoi N) · », « M51 · Bug · », « M51 · Pistes · » ou « Boutique · »')
})

test('les sœurs en anglais : « M<number> · » suivi d’un rôle, jamais une discussion « M<number> <title> »', () => {
  expect(SISTERS_EN).toContain("nor one whose title starts with « M<number> · » (the mission's short number) directly followed by such a role and « · »")
  expect(SISTERS_EN).toContain('(a discussion titled « M<number> <title> », with no « · » right after the number, or « M<number> · <title> », with no such role and « · » after it, is not one of them)')
})

// ─── Les demandes et les briefs d'une mission numérotée ───────────────────

const NOW = 640_000_000
const TMP = '/var/tmp/essai'
const SESSION = 'mcp__ccd_session__start_session'

const LOT = {
  tickets: [
    { id: 'a1', name: 'Code', files: ['src/a.ts'] },
    { id: 'e1', name: 'Icône', files: ['assets/icon.svg'] },
    { id: 'e2', name: 'Bannière', files: ['assets/banner.svg'] },
  ],
  groups: [
    { id: 'A', name: 'Code', tickets: ['a1'], files: ['src/a.ts'] },
    { id: 'E', name: 'Icône', tickets: ['e1', 'e2'], files: ['assets/icon.svg', 'assets/banner.svg'] },
  ],
}

/** Le monde de la coordination, un dossier temporaire où le mod écrit les briefs, et l'app qui rend l'id d'une session lancée. */
const scene = (on: any) => {
  const clock = mock.clock(on, { now: NOW })
  const w = world(on)
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'TMPDIR' ? TMP : undefined }) as any)
  on('fs.stat', (_$: unknown, e: { path: string }) => {
    if (e.path === TMP) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } } as any
    if (e.path in w.files) return { value: { kind: 'file', size: w.files[e.path]!.length, mtimeMs: 0, isLink: false, realPath: e.path } } as any
    throw new Error(`ENOENT ${e.path}`)
  })
  on('session.repo', () => ({ value: { root: '/proj', remote: null, internal: false, name: null } }) as any)
  on('tool.call', { tool: SESSION }, () => ({ result: { text: 'Started session local_E42 (name: x).' } }) as any)
  return { clock, w }
}

const press = async ($: any, key: string) => {
  const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...PANE })
  await pane.press({ key })
  await pane.unmount()
}
const call = ($: any, input: Record<string, unknown>) => $.tool.call({ tool: TOOL, ...input } as any)
const boutique = (w: World): Run => stored(w).runs.find(r => r.title === 'Boutique')!

/** Une mission ouverte ici, découpée en deux groupes ; `number` : son numéro, qu'elle note à l'appel suivant. */
const mission = async ($: any, on: any, number?: number) => {
  const s = scene(on)
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await call($, { title: 'Boutique', ...LOT })
  await settle(s.clock, 1)
  if (number !== undefined) await note($, s, number)
  return s
}
const note = async ($: any, s: { clock: any; w: World }, n: number) => {
  putTable(s.w, numberTable([{ run: boutique(s.w).id, n }]))
  await call($, { note: 'un pas' })
  await settle(s.clock, 2)
  expect(boutique(s.w).shortNumber?.n).toBe(n)
}
const cardsOf = (w: World): { title: string }[] => Object.keys(w.files).filter(p => p.startsWith(`${TMP}/flow-board-brief-`) && p.endsWith('.json')).sort().map(p => JSON.parse(w.files[p]!))
const briefsOf = (w: World): string[] => Object.keys(w.files).filter(p => p.startsWith(`${TMP}/flow-board-brief-`) && p.endsWith('.md')).sort().map(p => w.files[p]!)

test('un groupe, un bug et des pistes d’une mission numérotée se demandent sous « M51 · … », et chaque texte écarte les trois débuts des sœurs', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await mission($, on, 51)
  await press($, 'launch-linked-E')
  await settle(clock, 1)
  const group = w.fills.at(-1)!
  expect(cardsOf(w).map(c => c.title)).toEqual(['M51 · Groupe E · Icône'])
  expect(group).toContain('avec un titre qui commence par « M51 · Groupe <id> · »')
  expect([group.includes(SISTERS), briefsOf(w).map(b => b.includes(SISTERS))]).toEqual([true, [true]])
  // Lancée sous ce titre, la session se rattache à son groupe.
  await $.tool.call({ tool: SESSION, title: 'M51 · Groupe E · Icône' } as any)
  await settle(clock, 1)
  expect(boutique(w).groups!.find(g => g.id === 'E')!.linked!.session).toBe('local_E42')
  // Le groupe rendu sans revue : la demande de revue le fait retrouver par ses trois formes.
  await call($, { set: [{ id: 'e1', status: 'done' }, { id: 'e2', status: 'done' }], returned: ['E'] })
  await settle(clock, 1)
  await press($, 'review-linked-E')
  expect(w.fills.at(-1)).toContain("Sa session a un titre qui commence par « M51 · Groupe E · » (ou « Boutique · Groupe E · » pour une session lancée sans ce numéro ; ancien titre : « Boutique > Groupe E · », « › » ou « ' » pour « > » ; le numéro ne vaut que dans ce projet) ou « Groupe E · » (id local_E42)")
  await press($, 'any-bug')
  const bug = w.fills.at(-1)!
  expect(bug).toContain('avec un titre qui commence par « M51 · Bug · »')
  expect(bug).toContain("claude --bg -n 'M51 · Bug · <sujet>'")
  expect(bug).toContain(SISTERS)
  // La rétro des sessions filles.
  await press($, 'go-retro')
  expect(w.fills.at(-1)).toContain(`et ses sessions filles, ${missionSessions(boutique(w))} (ids relevés : local_E42), à retrouver d'abord`)
})

test('les pistes d’une rétro numérotée : « Redemander » et « Reprendre » citent les trois formes, la demande écarte les trois débuts', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = scene(on)
  const run = { ...newRun('retro', NOW - 60_000, 'Boutique'), id: 'retro-1', isTitled: true }
  const first = run.phases[0]!
  // Un envoi de pistes d'avant la demande de découpage, encore sans session : le seul que ces gestes suivent.
  run.phases[0] = { ...first, items: [{ id: 'p1', label: 'Contrôles', status: 'todo' }], steps: [...first.steps.filter(s => s.id !== 'split'), { id: 'apply', status: 'pending' }] }
  writeBoard(w, b => ({ ...withItemsLink({ ...b, runs: [run], activeId: run.id }, ['p1'], NOW - 30_000), activeId: null }))
  writeBoard(w, b => ({ ...b, runs: b.runs.map(r => ({ ...r, status: 'paused' as const, owner: undefined })) }))
  putTable(w, numberTable([{ run: 'retro-1', n: 51 }]))
  await start($)
  await call($, { resume: 'retro-1' })
  await settle(clock, 2)
  expect(boutique(w).shortNumber?.n).toBe(51)
  const cited = "« M51 · Pistes · » (ou « Boutique · Pistes · » pour une session lancée sans ce numéro ; ancien titre : « Boutique > Pistes · », « › » ou « ' » pour « > » ; le numéro ne vaut que dans ce projet)"
  await press($, 'linked-retry')
  const again = w.fills.at(-1)!
  expect(again).toContain(`un titre qui commence par ${cited}`)
  expect(again).toContain('Puis lance la session, avec un titre qui commence par « M51 · Pistes · »')
  expect(again).toContain("claude --bg -n 'M51 · Pistes · <sujet>'")
  expect(again).toContain(SISTERS)
  await $.prompt.submit({ text: again, origin: { kind: 'composer' } } as any)
  await press($, 'linked-recover')
  expect(w.fills.at(-1)).toContain(`un titre qui commence par ${cited}`)
})

test('un groupe envoyé avant la note garde sa fiche et sa demande ; la note ne réécrit rien, et un envoi suivant prend le numéro', { timeoutMs: 30000 }, async ($, on) => {
  const { clock, w } = await mission($, on)
  await press($, 'launch-linked-E')
  await settle(clock, 1)
  expect(cardsOf(w).map(c => c.title)).toEqual(['Boutique · Groupe E · Icône'])
  const before = JSON.stringify([cardsOf(w), briefsOf(w), w.fills])
  await note($, { clock, w }, 51)
  expect(JSON.stringify([cardsOf(w), briefsOf(w), w.fills])).toBe(before)
  // Le groupe A, envoyé après la note : lui seul prend le numéro.
  await press($, 'launch-linked-A')
  await settle(clock, 1)
  expect(cardsOf(w).map(c => c.title)).toEqual(['M51 · Groupe A · Code', 'Boutique · Groupe E · Icône'])
})
