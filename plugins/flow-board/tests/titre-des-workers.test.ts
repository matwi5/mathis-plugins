import { expect, mock, test } from 'claude-code/testing'

// Le titre d'un worker s'écrit « <mission> · Groupe A · <thème> » : « > » était réécrit en apostrophe par une surface
// de l'app, en `&gt;` par une autre. Invariant : pour tout titre que le mod écrit, la partie propre lue dans sa forme
// à « · » est celle que lit sa forme à « > » ; une session n'est jamais rattachée, signalée ni écartée autrement
// qu'avec « > », et aucune forme de titre reconnue avant ne cesse de l'être. Les anciens titres (« > », « › », sa
// forme déformée, « ' ») se lisent d'abord, d'après le dernier ; sinon la coupe tombe au premier « · » que suit un
// rôle connu, lui-même suivi de « · » ; un titre qui commence par un rôle se lit en entier.

import { activeRun } from '../hooks/basics.ts'
import { linkedPrefix, linkedTitles } from '../hooks/closing.ts'
import { linkGroupSession, linkSession, offRequestLaunches } from '../hooks/link.ts'
import { hasSeparator, linkedSessions, type LinkedSession, ownPart } from '../hooks/linked.ts'
import { applyReport, emptyBoard, newRun, startLinkedGroups } from '../hooks/model.ts'
import { emptyRegistry } from '../hooks/registry.ts'
import type { Board, LinkedLaunch, Run, SessionRegistry } from '../types'
import { memoryDisk } from './disque-memoire.ts'
import { settle } from './horloge.ts'
import { withItemsLink } from './lien-pistes.ts'

const T0 = 70_000_000

const mission = (title: string): Run => newRun('implement', T0, title)

/**
 * Le préfixe qu'écrivait le mod avant « · » (copie de `linkedPrefix` d'avant ce changement, pour des titres sans
 * guillemets ni caractère invisible) : la référence de « le même titre écrit avec « > » ».
 */
const oldPrefix = (title: string): string => {
  const clean = title.normalize('NFKC').replace(/["`$\\]/g, '').replace(/>/g, ' ').replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  if (clean.length <= 28) return `${clean} > `
  const cut = clean.slice(0, 28)
  const at = cut.lastIndexOf(' ')
  return `${(at > 14 ? cut.slice(0, at) : cut).replace(/[\s,;:·–-]+$/, '')}… > `
}

// ─── Les constructeurs des trois lecteurs du titre ─────────────────

const PLAN = {
  tickets: [
    { id: 'a1', name: 'Synchro' },
    { id: 'b1', name: 'Règles' },
  ],
  groups: [
    { id: 'A', name: 'Synchro', tickets: ['a1'] },
    { id: 'B', name: 'Règles', tickets: ['b1'] },
  ],
}

/** La mission d'une demande en attente : son titre, et son numéro court noté quand il est donné. */
type Named = { title?: string; n?: unknown }
const noted = (n: unknown) => (n === undefined ? {} : { shortNumber: { n, at: 1_001 } })

/** Une mission dont les groupes A et B attendent leur session : le titre seul dit lequel. */
const awaiting = ({ title = 'Boutique', n }: Named = {}): Board => {
  const run = { ...newRun('implement', 1_000, title), owner: 's', ...noted(n) } as Run
  const board: Board = applyReport({ ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }, PLAN, 2_000).board
  return startLinkedGroups(board, ['A', 'B'], 3_000)!.board
}

/** Le groupe auquel `linkGroupSession` rattache la session de ce titre, ou null. */
const groupLinked = (title: string, of: Named = {}): string | null => {
  const out = linkGroupSession(awaiting(of), title, '9f3e21aa', 3_500)
  return out === null ? null : (activeRun(out.board)!.groups!.find(g => g.linked?.session === '9f3e21aa')?.id ?? null)
}

/** Une rétro dont les pistes attendent la session qui les traite. */
const retro = ({ title = 'Rétrospective', n }: Named = {}): Board => {
  const run = { ...newRun('retro', 1_000, title), owner: 's', ...noted(n) } as Run
  const board: Board = { ...emptyBoard('', 'p'), session: 's', deleted: [], runs: [run], activeId: run.id }
  return withItemsLink(applyReport(board, { items: [{ id: 'p1', label: 'Contrôles : tables', status: 'todo' }], step: 'present' }, 1_500).board, ['p1'], 2_000)
}

/** Vrai si `linkSession` prend la session de ce titre pour celle des éléments de la phase. */
const itemsLinked = (title: string, of: Named = {}): boolean => linkSession(retro(of), 'local_x', 2_100, title) !== null

const GROUPS = (): Run['groups'] => [
  { id: 'A', name: 'Synchro', tickets: ['a1'] },
  { id: 'B', name: 'Icône', tickets: ['b1'] },
]
const launch = (id: string, title: string): LinkedLaunch => ({ id, title, at: T0 + 10_000, via: 'bg' })
const live = (key: string): LinkedSession => ({ key, title: '', how: 'none', state: 'working' })

/** Les groupes que `offRequestLaunches` signale pour un lancement de ce titre, dans la mission `title` ; `n` : son numéro court noté. */
const signaled = (missionTitle: string, title: string, n?: unknown): string[] =>
  offRequestLaunches({ ...mission(missionTitle), groups: GROUPS(), ...(n === undefined ? {} : { shortNumber: { n, at: T0 + 1 } }) } as Run, [launch('9f3e21aa', title)], [live('9f3e21aa')]).map(o => o.group)

/** Tout ce que la coupe du titre décide, pour comparer deux formes d'un même titre. */
const verdict = (missionTitle: string, title: string) => ({
  own: ownPart(title),
  group: groupLinked(title),
  items: itemsLinked(title),
  signaled: signaled(missionTitle, title),
})

// ─── Le préfixe écrit ──────────────────────────────────────────────

test('linkedPrefix écrit « · » après le titre de la mission, coupé à 28 signes, sans « · » ni ancien séparateur dedans', () => {
  expect(linkedPrefix(mission('Boutique'))).toBe('Boutique · ')
  expect(linkedPrefix(mission('Tickets lots, espace privé et partagé'))).toBe('Tickets lots, espace privé… · ')
  // Le « · » du titre de la mission n'entre pas dans le titre de ses workers, comme son « > ».
  expect(linkedPrefix(mission('Foo · Bar'))).toBe('Foo Bar · ')
  expect(linkedPrefix(mission('Foo > Bar'))).toBe('Foo Bar · ')
  expect(linkedPrefix(mission('Lot · Groupe B · suite'))).toBe('Lot Groupe B suite · ')
  expect(linkedPrefix(mission('Lot · Bug · cache'))).toBe('Lot Bug cache · ')
  // Ni « › » ni « ' » entre deux espaces ; une apostrophe reste.
  expect(linkedPrefix(mission('Foo › Bar'))).toBe('Foo Bar · ')
  expect(linkedPrefix(mission("Foo ' ' Bar"))).toBe('Foo Bar · ')
  expect(linkedPrefix(mission("L'atelier"))).toBe("L'atelier · ")
  expect(linkedPrefix({ ...mission('x'), title: '' })).toBe('')
})

test('linkedPrefix ne rend aucun préfixe quand le titre nettoyé de la mission n’est qu’un rôle connu', () => {
  for (const title of ['Bug', 'pistes', 'Groupe A', 'Groupe A (envoi 2)', 'GROUPE a', ' Pistes ', 'Bug ·', 'Groupe ABCDEFGHIJKLMNOPQRSTUVWXYZ']) {
    expect([title, linkedPrefix(mission(title))]).toEqual([title, ''])
  }
  expect(linkedPrefix(mission('Bug du relevé'))).toBe('Bug du relevé · ')
  expect(linkedPrefix(mission('Groupe A suite'))).toBe('Groupe A suite · ')
})

test('les textes de fermeture nomment la nouvelle forme, et comme anciennes « > », « › » et « \' », sans numéro de version', () => {
  const simple = linkedTitles(mission('Boutique'), 'E')
  expect(simple).toBe("« Boutique · Groupe E · » (ancien titre : « Boutique > Groupe E · », « › » ou « ' » pour « > ») ou « Groupe E · »")
  expect(simple).not.toMatch(/\d+\.\d+\.\d+/)
  // L'ancien titre se calcule à l'ancienne : le « · » du titre de la mission y restait, la coupe se faisait sur lui.
  expect(linkedTitles(mission('Foo · Bar'), 'A')).toBe("« Foo Bar · Groupe A · » (ancien titre : « Foo · Bar > Groupe A · », « › » ou « ' » pour « > ») ou « Groupe A · »")
  expect(linkedTitles(mission('Bug'), 'A')).toBe("« Groupe A · » (ancien titre : « Bug > Groupe A · », « › » ou « ' » pour « > ») ou « Groupe A · »")
})

// ─── La coupe du titre, ligne par ligne ────────────────────────────

test('ancienne forme « <mission> > Groupe A · <thème> » : groupe A, comme avant', () => {
  const title = 'Boutique > Groupe A · Synchro'
  expect(ownPart(title)).toBe('Groupe A · Synchro')
  expect(hasSeparator(title)).toBe(true)
  expect(groupLinked(title)).toBe('A')
  expect(signaled('Boutique', title)).toEqual(['A'])
})

test('« › », « \' » et la forme déformée de « › » : groupe A, comme avant', () => {
  for (const title of ['Boutique › Groupe A · Synchro', "Boutique ' Groupe A · Synchro", 'Boutique â€º Groupe A · Synchro']) {
    expect([title, ownPart(title).trim(), hasSeparator(title), groupLinked(title), signaled('Boutique', title)]).toEqual([title, 'Groupe A · Synchro', true, 'A', ['A']])
  }
})

test('nouvelle forme « <mission> · Groupe A · <thème> » : groupe A, préfixe « <mission> »', () => {
  const title = 'Boutique · Groupe A · Synchro'
  expect(ownPart(title)).toBe('Groupe A · Synchro')
  expect(hasSeparator(title)).toBe(true)
  expect(groupLinked(title)).toBe('A')
  expect(itemsLinked(title)).toBe(false)
  expect(signaled('Boutique', title)).toEqual(['A'])
})

test('nouvelle forme coupée « <mission coupée>… · Groupe A · <thème> » : le préfixe coupé commence celui de la mission', () => {
  const long = 'Tickets lots, espace privé et partagé'
  const title = `${linkedPrefix(mission(long))}Groupe A · Synchro`
  expect(title).toBe('Tickets lots, espace privé… · Groupe A · Synchro')
  expect(ownPart(title)).toBe('Groupe A · Synchro')
  expect(groupLinked(title)).toBe('A')
  expect(signaled(long, title)).toEqual(['A'])
})

test('« <mission> · Groupe A (envoi 2) · <thème> » : groupe A', () => {
  const title = 'Boutique · Groupe A (envoi 2) · Synchro'
  expect(ownPart(title)).toBe('Groupe A (envoi 2) · Synchro')
  expect(groupLinked(title)).toBe('A')
})

test('mission dont le titre porte « · », « · Groupe B · » ou « · Bug · » : préfixe sans « · », partie propre comme avec « > »', () => {
  for (const m of ['Foo · Bar', 'Lot · Groupe B · suite', 'Lot · Bug · cache', 'Pistes · de rétro']) {
    const title = `${linkedPrefix(mission(m))}Groupe A · Synchro`
    expect([m, title.indexOf('·'), ownPart(title)]).toEqual([m, title.length - 'Groupe A · Synchro'.length - 2, 'Groupe A · Synchro'])
    expect(verdict(m, title)).toEqual(verdict(m, `${oldPrefix(m)}Groupe A · Synchro`))
  }
})

test('mission dont le titre n’est qu’un rôle : aucun préfixe, « Groupe A · <thème> » lu en entier, partie propre comme avec « > »', () => {
  for (const m of ['Bug', 'Pistes', 'Groupe A', 'groupe b']) {
    const title = `${linkedPrefix(mission(m))}Groupe A · Synchro`
    expect(title).toBe('Groupe A · Synchro')
    expect(hasSeparator(title)).toBe(false)
    expect(verdict(m, title)).toEqual(verdict(m, `${oldPrefix(m)}Groupe A · Synchro`))
  }
  // Un ancien titre d'une telle mission reste signalé : il se compare au titre de la mission, pas au préfixe écrit.
  expect(signaled('Groupe A', 'Groupe A > Groupe B · t')).toEqual(['B'])
})

test('thème qui commence par un rôle ou en contient un : la partie propre suit le premier « · » suivi d’un rôle, jamais la session des éléments', () => {
  for (const theme of ['Pistes · suite', 'Bug · suite', 't · Groupe B · u']) {
    const title = `Boutique · Groupe A · ${theme}`
    expect(ownPart(title)).toBe(`Groupe A · ${theme}`)
    expect(itemsLinked(title)).toBe(false)
    expect(verdict('Boutique', title)).toEqual(verdict('Boutique', `Boutique > Groupe A · ${theme}`))
  }
})

test('un titre qui commence par un rôle, sans préfixe, se lit en entier, comme avant', () => {
  for (const title of ['Groupe A · Synchro', 'Groupe A · Bug · suite', 'Bug · cache', 'Pistes · rétro']) {
    expect([title, ownPart(title), hasSeparator(title)]).toEqual([title, title, false])
  }
  expect(groupLinked('Groupe A · Bug · suite')).toBe('A')
  expect(itemsLinked('Bug · cache')).toBe(false)
  expect(itemsLinked('Pistes · rétro')).toBe(true)
})

test('un titre qui porte un ancien séparateur et « · Groupe B · » : l’ancien séparateur fait foi, d’après le dernier', () => {
  const title = 'Lot · Groupe B · x > Groupe A · Synchro'
  expect(ownPart(title)).toBe('Groupe A · Synchro')
  expect(groupLinked(title)).toBe('A')
  expect(ownPart('A › B · Groupe B · x > Groupe A · y')).toBe('Groupe A · y')
})

test('« <mission> · Bug · <sujet> » et « <mission> > Bug · <sujet> » : pas un groupe, pas la session des éléments', () => {
  for (const title of ['Boutique · Bug · cache', 'Boutique > Bug · cache']) {
    expect([title, ownPart(title), groupLinked(title), itemsLinked(title), signaled('Boutique', title)]).toEqual([title, 'Bug · cache', null, false, []])
  }
})

test('« <mission> · Pistes · <sujet> » et « <mission> > Pistes · <sujet> » : pas un groupe, la session des éléments', () => {
  for (const title of ['Boutique · Pistes · rétro', 'Boutique > Pistes · rétro']) {
    expect([title, ownPart(title), groupLinked(title), itemsLinked(title)]).toEqual([title, 'Pistes · rétro', null, true])
  }
})

test('« <mission> · <autre mot> · <sujet> » (aucun rôle connu) : le titre entier, sans séparateur', () => {
  const title = 'Boutique · Revue · cache'
  expect(ownPart(title)).toBe(title)
  expect(hasSeparator(title)).toBe(false)
  expect(groupLinked(title)).toBe(null)
})

test('« · » déformé en « Â· » par une page de code, dans la nouvelle forme : groupe A', () => {
  const title = 'Boutique Â· Groupe A Â· Synchro'
  expect(ownPart(title)).toBe('Groupe A Â· Synchro')
  expect(hasSeparator(title)).toBe(true)
  expect(groupLinked(title)).toBe('A')
  expect(itemsLinked(title)).toBe(false)
  expect(signaled('Boutique', title)).toEqual(['A'])
})

test('titre vide ou sans « Groupe » : aucun groupe nommé, comme avant', () => {
  expect(ownPart('')).toBe('')
  expect(hasSeparator('')).toBe(false)
  expect(groupLinked('')).toBe(null)
  expect(groupLinked('Revue')).toBe(null)
  expect(groupLinked('Boutique · Revue')).toBe(null)
})

test('nouvelle forme au préfixe d’une autre mission : pas signalée pour celle-ci, comme avec « > »', () => {
  expect(signaled('Boutique', 'Atelier · Groupe A · Synchro')).toEqual([])
  expect(signaled('Boutique', 'Atelier > Groupe A · Synchro')).toEqual([])
  expect(signaled('Boutique', 'Boutique · Groupe Z · Autre')).toEqual([])
})

// ─── L'invariant ───────────────────────────────────────────────────

test('invariant : tout titre écrit par le mod se lit à « · » comme à « > », pour les trois lecteurs', () => {
  const missions = ['Boutique', 'Tickets lots, espace privé et partagé', 'Foo · Bar', 'Foo > Bar', 'Lot · Groupe B · suite', 'Bug', 'Groupe A', 'pistes', 'Revue du groupe P', 'Bug du relevé', "Foo ' Bar", 'Foo >', 'Foo › Bar']
  const roles = ['Groupe A · ', 'Groupe A (envoi 2) · ', 'Groupe B · ', 'Bug · ', 'Pistes · ']
  const themes = ['Synchro', 'Pistes · suite', 'Bug · suite', 't · Groupe B · u']
  let checked = 0
  for (const m of missions)
    for (const role of roles)
      for (const theme of themes) {
        const now = `${linkedPrefix(mission(m))}${role}${theme}`
        const before = `${oldPrefix(m)}${role}${theme}`
        // Le titre écrit est bien à « · », et sa partie propre est le rôle suivi du thème.
        expect([now, now.includes(' > '), ownPart(now)]).toEqual([now, false, `${role}${theme}`])
        expect([now, verdict(m, now)]).toEqual([now, verdict(m, before)])
        checked++
      }
  expect(checked).toBe(missions.length * roles.length * themes.length)
})

test('mission « Foo \' » : le « \' » final quitte le préfixe, et la partie propre est le rôle suivi du thème (seule exception de l’invariant)', () => {
  // La forme à « > » de ce titre se lisait déjà de travers : « ' » prenait l'espace de « > » (« > Groupe A · t »).
  const now = `${linkedPrefix(mission("Foo '"))}Groupe A · t`
  expect(now).toBe('Foo · Groupe A · t')
  expect(ownPart(now)).toBe('Groupe A · t')
  expect(groupLinked(now)).toBe('A')
  expect(itemsLinked(now)).toBe(false)
  expect(signaled("Foo '", now)).toEqual(['A'])
})

test('un séparateur de la forme à « > » en fin ou au milieu du titre de la mission quitte le préfixe, une variante par test', () => {
  // [titre de la mission, préfixe écrit]
  const cases: [string, string][] = [
    ["Foo '", 'Foo · '],
    ['Foo >', 'Foo · '],
    ['Foo ›', 'Foo · '],
    ["Foo ' bar", 'Foo bar · '],
    ['Foo > bar', 'Foo bar · '],
    ['Foo › bar', 'Foo bar · '],
  ]
  for (const [m, prefix] of cases) {
    const now = `${linkedPrefix(mission(m))}Groupe A · t`
    expect([m, linkedPrefix(mission(m)), ownPart(now), hasSeparator(now), groupLinked(now), itemsLinked(now), signaled(m, now)]).toEqual([m, prefix, 'Groupe A · t', true, 'A', false, ['A']])
  }
  // Sauf « Foo ' », que la forme à « > » lisait de travers, la nouvelle forme se lit comme l'ancienne.
  for (const [m] of cases.filter(([m]) => m !== "Foo '")) expect([m, verdict(m, `${linkedPrefix(mission(m))}Groupe A · t`)]).toEqual([m, verdict(m, `${oldPrefix(m)}Groupe A · t`)])
})

test('la lecture d’un ancien titre à « > », celui d’une session déjà lancée, ne change pas', () => {
  // Lu comme avant ce changement, d'après le dernier ancien séparateur, même de travers (« Foo ' > … »).
  expect(ownPart("Foo ' > Groupe A · t")).toBe('> Groupe A · t')
  expect(ownPart('Foo > bar > Groupe A · t')).toBe('Groupe A · t')
  expect(ownPart('Foo · Bar > Groupe A · t')).toBe('Groupe A · t')
  expect(ownPart('Lot › Groupe B · x')).toBe(' Groupe B · x')
  expect(hasSeparator("Foo ' > Groupe A · t")).toBe(true)
})

// ─── La table des formes que reçoivent les trois lecteurs, un test par ligne ───────
// Le numéro noté de la mission : une session n'est retenue par lui que si le début de son titre, ramené à ses lettres et
// chiffres, vaut exactement « m » suivi de ce numéro ; aucune session signalée d'après le titre de la mission ne cesse
// de l'être, et le signalement ne rattache rien.

/** Ce que les trois lecteurs font d'un titre : la partie propre, le groupe et les éléments rattachés à une demande en attente. */
const readers = (title: string, of: Named = {}) => ({ own: ownPart(title), group: groupLinked(title, of), items: itemsLinked(title, of) })

/** Le rattachement ne lit que le rôle : ni le titre de la mission ni son numéro noté n'y changent rien. */
const expectLinkedByRole = (of: Named, head: string): void => {
  expect([of, head, readers(`${head} · Groupe A · x`, of)]).toEqual([of, head, { own: 'Groupe A · x', group: 'A', items: false }])
  expect([of, head, readers(`${head} · Pistes · x`, of)]).toEqual([of, head, { own: 'Pistes · x', group: null, items: true }])
}

test('table des formes · titre absent ou vide : rattaché comme sans numéro, jamais signalé', () => {
  for (const title of ['', '   ']) {
    expect([title, readers(title).group, readers(title).items]).toEqual([title, null, true])
    expect([title, signaled('Boutique', title), signaled('Boutique', title, 51)]).toEqual([title, [], []])
  }
  expect(signaled('Boutique', undefined as unknown as string, 51)).toEqual([])
})

test('table des formes · gabarit non rempli (« <id> ») : aucun groupe, jamais signalé', () => {
  for (const title of ['M51 · Groupe <id> · <thème>', 'Boutique · Groupe <id> · <thème>']) {
    expect([title, readers(title)]).toEqual([title, { own: 'Groupe <id> · <thème>', group: null, items: false }])
    expect([title, signaled('Boutique', title), signaled('Boutique', title, 51)]).toEqual([title, [], []])
  }
})

test('table des formes · ancienne forme à « > » : la partie propre lue, le début comparé au titre de la mission, avec ou sans numéro noté', () => {
  const title = 'Boutique > Groupe A · Synchro'
  expect(readers(title)).toEqual({ own: 'Groupe A · Synchro', group: 'A', items: false })
  for (const n of [undefined, 51]) expect([n, signaled('Boutique', title, n), signaled('Atelier', title, n)]).toEqual([n, ['A'], []])
})

test('table des formes · titre de la mission coupé, puis « · » : la partie propre lue, le début comparé au titre de la mission, avec ou sans numéro noté', () => {
  const title = 'Tickets lots, espace privé… · Groupe A · Synchro'
  expect(readers(title)).toEqual({ own: 'Groupe A · Synchro', group: 'A', items: false })
  for (const n of [undefined, 51]) expect([n, signaled('Tickets lots, espace privé et partagé', title, n), signaled('Atelier', title, n)]).toEqual([n, ['A'], []])
})

test('table des formes · forme à numéro, le numéro noté de la mission : rattachée comme la forme au titre, et signalée hors demande', () => {
  for (const head of ['M51', 'Boutique']) expectLinkedByRole({ title: 'Boutique', n: 51 }, head)
  for (const role of ['Groupe A · Synchro', 'Groupe A (envoi 2) · Synchro', 'Groupe A · Pistes · suite']) {
    expect([role, readers(`M51 · ${role}`)]).toEqual([role, readers(`Boutique · ${role}`)])
    expect([role, ownPart(`M51 · ${role}`), groupLinked(`M51 · ${role}`)]).toEqual([role, role, 'A'])
    // Le signalement lit le rôle comme avant (un titre « (envoi 2) » n'y est pas lu) : la forme à numéro vaut celle au titre.
    expect([role, signaled('Boutique', `M51 · ${role}`, 51)]).toEqual([role, signaled('Boutique', `Boutique · ${role}`, 51)])
  }
  for (const role of ['Groupe A · Synchro', 'Groupe A · Pistes · suite']) expect([role, signaled('Boutique', `M51 · ${role}`, 51)]).toEqual([role, ['A']])
  expect(itemsLinked('M51 · Groupe A · Synchro')).toBe(false)
  // Un bug n'est ni un groupe ni la session des éléments ; des pistes sont la session des éléments.
  expect([readers('M51 · Bug · cache'), signaled('Boutique', 'M51 · Bug · cache', 51)]).toEqual([{ own: 'Bug · cache', group: null, items: false }, []])
  expect([readers('M51 · Pistes · rétro'), signaled('Boutique', 'M51 · Pistes · rétro', 51)]).toEqual([{ own: 'Pistes · rétro', group: null, items: true }, []])
  // Quel que soit le séparateur, et la casse : le début se ramène à ses lettres et chiffres.
  for (const title of ['M51 > Groupe A · x', 'M51 › Groupe A · x', "M51 ' Groupe A · x", 'M51 Â· Groupe A Â· x', 'M51 â€º Groupe A Â· x', 'm51 · Groupe A · x']) expect([title, signaled('Boutique', title, 51)]).toEqual([title, ['A']])
})

test('table des formes · forme à numéro, un autre numéro : rattachée par la demande en attente seulement, écartée du signalement sauf par le titre de la mission', () => {
  for (const head of ['M510', 'M5', 'M151', 'M051', 'M51 bis', '51', 'L51']) {
    const title = `${head} · Groupe A · x`
    expect([head, readers(title).group, signaled('Boutique', title, 51)]).toEqual([head, 'A', []])
    expectLinkedByRole({ title: 'Boutique', n: 51 }, head)
  }
  // Un séparateur déformé ne rapproche pas un autre numéro.
  for (const title of ['M510 Â· Groupe A Â· x', 'M5 â€º Groupe A · x', 'M51Â · Groupe A · x']) expect([title, signaled('Boutique', title, 51)]).toEqual([title, []])
  // Le titre de la mission la retient déjà : le numéro ne resserre rien.
  expect(signaled('M5 refonte', 'M5 · Groupe A · x', 51)).toEqual(['A'])
  expect(signaled('M510', 'M510 · Groupe A · x', 51)).toEqual(['A'])
})

test('table des formes · forme à numéro, mission sans numéro noté en forme : rattachée par la demande en attente, écartée du signalement sauf par le titre de la mission', () => {
  const title = 'M51 · Groupe A · x'
  for (const n of [undefined, null, 0, '51', 51.5, 100_000]) {
    expectLinkedByRole({ title: 'Boutique', n }, 'M51')
    expect([n, signaled('Boutique', title, n)]).toEqual([n, []])
  }
  expect(signaled('M51 refonte', title)).toEqual(['A'])
  // Un numéro hors forme ne se lit pas : le titre qui le porterait n'est pas retenu.
  expect(signaled('Boutique', 'M0 · Groupe A · x', 0)).toEqual([])
  expect(signaled('Boutique', 'Mundefined · Groupe A · x')).toEqual([])
})

test('table des formes · groupe en forme mais inconnu du plan : rien, avec ou sans numéro noté', () => {
  for (const title of ['M51 · Groupe Z · x', 'Boutique · Groupe Z · x']) expect([title, groupLinked(title), signaled('Boutique', title), signaled('Boutique', title, 51)]).toEqual([title, null, [], []])
})

test('table des formes · mission archivée ou supprimée : le rattachement ne lit que la mission active, le signalement la mission donnée', () => {
  const board = awaiting()
  expect(linkGroupSession({ ...board, activeId: null }, 'M51 · Groupe A · x', '9f3e21aa', 3_500)).toBeNull()
  expect(linkGroupSession({ ...board, runs: [], activeId: null }, 'M51 · Groupe A · x', '9f3e21aa', 3_500)).toBeNull()
  expect(linkSession({ ...retro(), activeId: null }, 'local_x', 2_100, 'M51 · Pistes · x')).toBeNull()
  const archived = { ...mission('Boutique'), groups: GROUPS(), shortNumber: { n: 51, at: T0 + 1 }, status: 'done', finishedAt: T0 + 2, archivedAt: T0 + 3 } as Run
  expect(offRequestLaunches(archived, [launch('9f3e21aa', 'M51 · Groupe A · x')], [live('9f3e21aa')])).toEqual([{ group: 'A', launch: '9f3e21aa' }])
})

test('table des formes · mission titrée « M51 » ou « M51 refonte » : signalée par le numéro noté ou par son titre, l’un ou l’autre', () => {
  for (const missionTitle of ['M51', 'M51 refonte'])
    for (const n of [undefined, 51, 7]) {
      for (const head of ['M51', missionTitle]) expectLinkedByRole({ title: missionTitle, n }, head)
      expect([missionTitle, n, signaled(missionTitle, `${missionTitle} · Groupe A · x`, n), signaled(missionTitle, 'M51 · Groupe A · x', n)]).toEqual([missionTitle, n, ['A'], ['A']])
    }
  expect(signaled('M51 refonte', 'M7 · Groupe A · x', 7)).toEqual(['A'])
  expect(signaled('M51 refonte', 'M7 · Groupe A · x')).toEqual([])
})

test('table des formes · mission dont le titre n’est qu’un rôle : la forme à numéro une fois numérotée, sinon comme avant', () => {
  for (const title of ['Bug', 'Pistes']) for (const n of [undefined, 51]) expectLinkedByRole({ title, n }, 'M51')
  expect(signaled('Bug', 'M51 · Groupe A · x', 51)).toEqual(['A'])
  expect(signaled('Bug', 'M51 · Groupe A · x')).toEqual([])
  for (const n of [undefined, 51]) expect([n, signaled('Bug', 'Bug > Groupe A · x', n), signaled('Bug', 'Groupe A · x', n)]).toEqual([n, ['A'], ['A']])
  // Un titre de mission vide n'a que son numéro.
  expect(signaled('', 'M51 · Groupe A · x', 51)).toEqual(['A'])
  expect(signaled('', 'M51 · Groupe A · x')).toEqual([])
})

// ─── Les cas d'avant, rejoués avec la nouvelle forme ───────────────

test('rejoué (session par le relais) : la nouvelle forme rattache le groupe nommé, et rien à un envoi qui n’attend plus', () => {
  const board = linkGroupSession(awaiting(), 'Boutique · Groupe A · Synchro', '9f3e21aa', 3_500)!.board
  expect(activeRun(board)!.groups!.find(g => g.id === 'A')!.linked?.session).toBe('9f3e21aa')
  // Le groupe A n'attend plus : la même session titrée pour lui n'y change rien, B attend toujours.
  expect(linkGroupSession(board, 'Boutique · Groupe A · Synchro', 'deadbeef', 6_000)).toBeNull()
  const second = linkGroupSession(board, 'Boutique · Groupe B · Règles', 'bbbbbbbb', 6_000)!.board
  expect(activeRun(second)!.groups!.find(g => g.id === 'B')!.linked?.session).toBe('bbbbbbbb')
})

test('rejoué (lots et workers) : le titre de la mission en tête peut nommer un autre groupe, seule compte la partie après « · »', () => {
  const prefix = linkedPrefix(mission('Revue du groupe B'))
  expect(prefix).toBe('Revue du groupe B · ')
  expect(groupLinked(`${prefix}Groupe A · Qu`)).toBe('A')
  expect(groupLinked(`${prefix}Bug · Erreur`)).toBe(null)
  expect(groupLinked('Groupe A · Qu')).toBe('A')
  expect(groupLinked('Revue')).toBe(null)
})

test('rejoué (groupe hors de la demande) : signalée sans lien ni demande en attente ; pas pour une autre mission, un groupe inconnu ou un bug', () => {
  expect(signaled('Boutique', 'Boutique · Groupe A · Synchro')).toEqual(['A'])
  expect(signaled('Boutique', 'Groupe a · Synchro')).toEqual(['A'])
  expect(signaled('Boutique', 'Atelier · Groupe A · Synchro')).toEqual([])
  expect(signaled('Boutique', 'Boutique · Groupe Z · Autre')).toEqual([])
  expect(signaled('Boutique', 'Boutique · Bug · cache')).toEqual([])
  const linked = { ...mission('Boutique'), groups: [{ id: 'A', name: 'Synchro', tickets: ['a1'], linked: { at: T0 + 5_000, session: '9f3e21aa' } }] }
  expect(offRequestLaunches(linked, [launch('9f3e21aa', 'Boutique · Groupe A · Synchro')], [live('9f3e21aa')])).toEqual([])
  const pending = { ...mission('Boutique'), groups: [{ id: 'A', name: 'Synchro', tickets: ['a1'], linked: { at: T0 + 5_000 } }] }
  expect(offRequestLaunches(pending, [launch('9f3e21aa', 'Boutique · Groupe A · Synchro')], [live('9f3e21aa')])).toEqual([])
})

// ─── La vue et les données gardées ─────────────────────────────────

const NOW = 50_000_000
const reg = (session: string, patch: Partial<SessionRegistry> = {}): SessionRegistry => ({ ...emptyRegistry(session, '/p', NOW - 1_000), ...patch })

test('la vue des workers montre « Groupe A · … » pour la nouvelle forme comme pour l’ancienne', () => {
  // « Groupe A · Synchro » : le titre d'un worker d'une mission sans préfixe (son titre n'est qu'un rôle), comme « Bug > Groupe A · Synchro » avant.
  for (const title of ['Boutique · Groupe A · Synchro', 'Boutique > Groupe A · Synchro', 'Boutique › Groupe A · Synchro', 'Groupe A · Synchro', 'Bug > Groupe A · Synchro']) {
    const byRun = linkedSessions({ self: reg('orch'), run: 'r1', others: [reg('sess-a', { run: 'r1', group: 'A', title })], now: NOW })
    expect([title, byRun.map(l => l.title)]).toEqual([title, ['Groupe A · Synchro']])
  }
})

test('la vue : un titre de repli qui est celui de la mission ne passe pas pour celui d’un autre rôle ou d’un autre groupe', () => {
  // Le titre de repli d'un worker est celui de sa mission, qui peut commencer par un rôle ou en porter un.
  for (const title of ['Bug · relevé', 'Pistes · rétro', 'Lot · Groupe B · suite']) {
    const byRun = linkedSessions({ self: reg('orch'), run: 'r1', others: [reg('sess-a', { run: 'r1', group: 'A', title })], now: NOW })
    expect([title, byRun.map(l => l.title)]).toEqual([title, ['Groupe A']])
  }
  // Sans groupe connu, le titre qui commence par son rôle reste montré.
  expect(linkedSessions({ self: reg('orch'), run: 'r1', others: [reg('sess-b', { run: 'r1', title: 'Bug · cache' })], now: NOW }).map(l => l.title)).toEqual(['Bug · cache'])
})

test('un registre d’avant, aux titres « > », se relit sans migration : mêmes groupes et mêmes titres', () => {
  const linked = (title: string) =>
    linkedSessions({ self: reg('orch', { linked: [{ id: 'local_9z', title, at: NOW - 9_000, via: 'desktop' }] }), run: 'r1', others: [reg('uuid-b', { run: 'r1', group: 'B', title: 'Lot' })], now: NOW }).map(l => [
      l.key,
      l.session,
      l.how,
      l.title,
    ])
  expect(linked('Lot > Groupe B · Export')).toEqual([['local_9z', 'uuid-b', 'run', 'Groupe B · Export']])
  expect(linked('Lot · Groupe B · Export')).toEqual(linked('Lot > Groupe B · Export'))
})

// ─── Dans le mod : un groupe lancé hors de la demande, titré à la nouvelle forme ───

const TOOL = 'mcp__flow-board__flow'
const LOT = {
  title: 'Boutique',
  tickets: [
    { id: 'a1', name: 'Synchro' },
    { id: 'b1', name: 'Icône' },
  ],
  groups: [
    { id: 'A', name: 'Synchro', tickets: ['a1'] },
    { id: 'B', name: 'Icône', tickets: ['b1'] },
  ],
}

const world = (on: any, title: string) => {
  const mem: Record<string, unknown> = {}
  on('skill.prompt', (_$: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }) as const)
  on('session.id', () => ({ value: 's-orch' }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: mem[e.key] }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    mem[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  on('store.keys', () => ({ value: Object.keys(mem) }))
  on('session.start', (_$: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.list', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }))
  on('prompt.fill', () => ({ isFilled: true }))
  memoryDisk(on)
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: `backgrounded · 9f3e21aa · ${title}\n` } }))
  return mem
}

/** La mission découpée, puis un groupe lancé par une commande à part, sans demande, sous ce titre. */
const launchedAside = async ($: any, on: any, title: string) => {
  const clock = mock.clock(on, { now: T0 })
  const mem = world(on, title)
  await $.session.start({ cwd: '', surface: null, isInteractive: true })
  await $.skill.prompt({ skill: 'mattpocock-skills:to-tickets', text: 'x' })
  await $.tool.call({ tool: TOOL, ...LOT } as any)
  await settle(clock, 1)
  await $.tool.call({ tool: 'Bash', command: `claude --bg -n "${title}" "$(cat /tmp/brief.txt)"` } as any)
  await settle(clock, 6)
  const result = String(((await $.tool.call({ tool: TOOL, note: 'point' } as any)) as any)?.result ?? '')
  const run = (mem['board:'] as Board).runs.find(r => r.title === 'Boutique')!
  return { result, linked: run.groups!.find(g => g.id === 'A')!.linked }
}

test('dans le mod : la nouvelle forme lancée hors de la demande est signalée, sans rattachement', { timeoutMs: 20000 }, async ($, on) => {
  const { result, linked } = await launchedAside($, on, 'Boutique · Groupe A · Synchro')
  expect(result).toContain('Group A was launched outside its launch request (session 9f3e21aa)')
  expect(linked).toBeUndefined()
})

test('dans le mod : la nouvelle forme au préfixe d’une autre mission n’est pas signalée, ni rattachée', { timeoutMs: 20000 }, async ($, on) => {
  const { result, linked } = await launchedAside($, on, 'Atelier · Groupe A · Synchro')
  // L'effet d'abord : la réponse de l'outil est bien rendue, sans le signalement.
  expect(result).not.toBe('')
  expect(result).not.toContain('launched outside its launch request')
  expect(linked).toBeUndefined()
})
