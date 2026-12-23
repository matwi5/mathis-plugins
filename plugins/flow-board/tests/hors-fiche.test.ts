// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, test } from 'claude-code/testing'

import { launchHow } from '../hooks/decoupage.ts'
import { DEFAULT_ROLES, effortSent, leadRequest, leadSetting, type LeadStep, type RoleSettings } from '../hooks/effort.ts'
import { bugLaunch, itemsLaunch } from '../hooks/hors-fiche.ts'
import { newRun } from '../hooks/model.ts'
import { ROLE_EFFORTS, ROLE_MODELS, withoutFable, type RoleEffort, type RoleModel } from '../hooks/roles.ts'

// Les workers lancés hors fiche. Invariant : « Une demande de lancement hors fiche ne porte jamais d'autre modèle ni
// d'autre effort qu'une constante des listes fermées rendue par le lecteur du réglage, et ne propose jamais de faire
// partir sur Fable une session qui n'a ni marque ni rôle réglé sur Fable. »

const OPUS_HERE = 'claude-opus-5-6'
const FABLE_HERE = 'claude-fable-5-2'
const SONNET_HERE = 'claude-sonnet-5-6'

const APP_IGNORES = "la session part sur le modèle de cette discussion (l'app n'en accepte pas de plus haut)"
const ON_FABLE = "rôle réglé sur Fable : la session est demandée sur Fable, sans repli (l'app peut l'ignorer et partir sur le modèle de cette discussion)"

type Full = { model: RoleModel; effort: RoleEffort }
const rolesWith = (over: Record<string, Full>): RoleSettings => ({ ...DEFAULT_ROLES, ...Object.fromEntries(Object.entries(over).map(([id, value]) => [id, { value, from: 'here' }])) }) as RoleSettings

/** La demande entière que `launchHow` écrit, coupée en ses deux voies. */
const ask = (launch: ReturnType<typeof bugLaunch>) => {
  const text = launchHow({ many: false, isRepo: false, ownFolder: false, title: 'T', worktree: '', launch })
  const [lead, rest] = text.split("Dans l'app Desktop (tu as l'outil start_session) : ") as [string, string]
  const [app, cli] = rest.split('Dans le CLI (pas de start_session) : ') as [string, string]
  return { text, lead, app, cli }
}
const pistes = (role: Full, here: unknown) => ask(itemsLaunch(rolesWith({ 'retro-pistes': role }), here))
const bug = (first: Full, second: Full, here: unknown) => ask(bugLaunch(rolesWith({ diagnostic: first, 'diagnostic-2': second }), here))

test('un modèle de la même famille que la discussion : le terminal et l’app reçoivent le modèle et l’effort du rôle, sans autre note', () => {
  const x = pistes({ model: 'opus', effort: 'xhigh' }, OPUS_HERE)
  expect(x.cli).toContain('--model opus --effort xhigh')
  // Sans `model`, l'app peut lancer la session sur le modèle de spécialiste moins cher de la personne : le nom court est toujours donné.
  expect(x.app).toContain('model "opus", effort "xhigh"')
  expect(x.lead).toContain('Opus xhigh, mon réglage du rôle « Worker de rétro ou de pistes »')
  for (const absent of [APP_IGNORES, ON_FABLE]) expect(x.text).not.toContain(absent)
})

test('un modèle d’une autre famille, moins haut que la discussion : le nom court du rôle dans les deux voies, sans note', () => {
  for (const [model, here] of [['sonnet', OPUS_HERE], ['haiku', SONNET_HERE], ['opus', FABLE_HERE], ['haiku', FABLE_HERE]] as const) {
    const x = pistes({ model, effort: 'low' }, here)
    expect([model, x.cli.includes(`--model ${model} --effort low`), x.app.includes(`model "${model}", effort "low"`)]).toEqual([model, true, true])
    for (const absent of [APP_IGNORES, ON_FABLE, 'fable', 'Fable']) expect([model, absent, x.text.includes(absent)]).toEqual([model, absent, false])
  }
})

test('un modèle plus haut que celui de la discussion : la demande dit ce que l’app en fait', () => {
  const x = pistes({ model: 'opus', effort: 'high' }, SONNET_HERE)
  expect(x.cli).toContain('--model opus --effort high')
  expect(x.app).toContain('model "opus", effort "high"')
  expect(x.lead).toContain(`Dans l'app, ${APP_IGNORES}. `)
  // Un diagnostic : pour la tentative que cela touche, ou les deux.
  expect(bug({ model: 'sonnet', effort: 'high' }, { model: 'opus', effort: 'xhigh' }, SONNET_HERE).lead).toContain(`Dans l'app, à la deuxième tentative, ${APP_IGNORES}. `)
  expect(bug({ model: 'opus', effort: 'high' }, { model: 'haiku', effort: 'xhigh' }, SONNET_HERE).lead).toContain(`Dans l'app, à la première tentative, ${APP_IGNORES}. `)
  expect(bug({ model: 'opus', effort: 'high' }, { model: 'opus', effort: 'xhigh' }, 'claude-haiku-5-5').lead).toContain(`Dans l'app, ${APP_IGNORES}. `)
})

test('le modèle de la discussion ne se lit pas, ou d’une famille inconnue : le nom court du rôle, rien de plus', () => {
  for (const here of [undefined, null, '', 'autre-modele', 3, {}]) {
    expect(pistes({ model: 'opus', effort: 'high' }, here).app).toContain('model "opus", effort "high"')
    expect(pistes({ model: 'opus', effort: 'high' }, here).text).not.toContain(APP_IGNORES)
    expect(bug({ model: 'opus', effort: 'high' }, { model: 'opus', effort: 'xhigh' }, here).text).not.toContain(APP_IGNORES)
  }
  // Un id d'un fournisseur à part porte aussi le nom de sa famille, que l'app lit de même.
  expect(pistes({ model: 'opus', effort: 'high' }, 'eu.anthropic.claude-sonnet-5-6-v1:0').lead).toContain(APP_IGNORES)
})

test('rétro ou pistes réglé sur Fable : demandée sur Fable, sans repli, et la demande le dit, d’où qu’elle parte', () => {
  for (const here of [OPUS_HERE, FABLE_HERE, undefined]) {
    const x = pistes({ model: 'fable', effort: 'medium' }, here)
    expect(x.cli).toContain('--model fable --effort medium')
    expect(x.app).toContain('model "fable", effort "medium"')
    expect(x.lead).toContain(ON_FABLE)
    expect(x.lead).not.toContain(APP_IGNORES)
  }
})

test('un diagnostic : les deux couples entiers, première et deuxième tentative, que Claude ne choisit pas', () => {
  const x = ask(bugLaunch(DEFAULT_ROLES, OPUS_HERE))
  expect(x.cli).toContain('--model <modèle> --effort <effort>')
  expect(x.app).toContain('model "<modèle>", effort "<effort>"')
  expect(x.lead).toContain('Première tentative (rôle « Worker de diagnostic de bug ») : <modèle> opus, <effort> high. ')
  expect(x.lead).toContain("Deuxième tentative, quand une session de bug de cette mission a déjà essayé de corriger ce même bug et qu'il est toujours là (rôle « Worker de diagnostic, seconde tentative ») : <modèle> opus, <effort> xhigh ; ")
  expect(x.lead).toContain('Pas de troisième session après un second échec : on replanifie ensemble ici.')
  // Les deux rôles sur le même modèle : rien à dire du mod de la session.
  expect(x.lead).not.toContain('Une fois la mission reprise')
  const y = bug({ model: 'sonnet', effort: 'low' }, { model: 'haiku', effort: 'medium' }, OPUS_HERE)
  expect(y.lead).toContain('<modèle> sonnet, <effort> low. ')
  expect(y.lead).toContain('<modèle> haiku, <effort> medium ; ')
})

test('un diagnostic réglé sur Fable part sur le modèle par défaut du rôle ; la demande dit que le mod de la session y passe ses requêtes', () => {
  for (const here of [OPUS_HERE, FABLE_HERE]) {
    const x = bug({ model: 'fable', effort: 'medium' }, { model: 'opus', effort: 'xhigh' }, here)
    expect(x.lead).toContain('Première tentative (rôle « Worker de diagnostic de bug ») : <modèle> opus, <effort> medium. ')
    expect(x.lead).toContain("envoie ses requêtes sur Fable, le modèle du rôle « Worker de diagnostic de bug », à la deuxième tentative comme à la première, à l'effort de ce rôle (medium). ")
    expect(x.text).not.toContain('fable')
  }
  // Le seul rôle de la deuxième tentative sur Fable : le mod de la session applique celui de la première, et la demande le dit.
  const only = bug({ model: 'opus', effort: 'high' }, { model: 'fable', effort: 'high' }, OPUS_HERE)
  expect(only.lead).toContain('envoie ses requêtes sur Opus, le modèle du rôle « Worker de diagnostic de bug », à la deuxième tentative comme à la première. ')
  expect(only.text).not.toMatch(/fable/i)
})

test('un diagnostic : la limite de l’app vaut au départ, puis l’effort du premier rôle est un minimum, deuxième tentative comprise', () => {
  const APP = "Dans l'app, la session ne part jamais à un effort plus haut que celui de cette discussion. "
  const kept = (effort: string) => `La mission reprise, ses requêtes partent en ${effort} au moins, l'effort du rôle « Worker de diagnostic de bug », à la deuxième tentative comme à la première. `
  expect(bug({ model: 'opus', effort: 'xhigh' }, { model: 'opus', effort: 'medium' }, OPUS_HERE).lead).toContain(APP + kept('xhigh'))
  expect(bug({ model: 'opus', effort: 'high' }, { model: 'opus', effort: 'xhigh' }, OPUS_HERE).lead).toContain(APP + kept('high'))
  // Sur Fable, l'effort est exact : la phrase du modèle le dit.
  expect(bug({ model: 'fable', effort: 'high' }, { model: 'opus', effort: 'medium' }, OPUS_HERE).lead).not.toContain('au moins')
})

test('invariant : aucune demande hors fiche ne nomme Fable sans rôle réglé sur Fable, ni une valeur hors des listes', () => {
  const heres = [OPUS_HERE, FABLE_HERE, SONNET_HERE, 'claude-haiku-5-5', undefined, 'x"; rm -rf ~; "fable']
  for (const model of ROLE_MODELS)
    for (const effort of ROLE_EFFORTS)
      for (const here of heres) {
        const role = { model, effort }
        for (const x of [pistes(role, here), bug(role, { model: 'opus', effort: 'xhigh' }, here), bug({ model: 'opus', effort: 'high' }, role, here)]) {
          expect(x.text).not.toContain('rm -rf')
          expect(x.text).not.toMatch(/claude-(opus|sonnet|haiku|fable)-\d/)
          if (model !== 'fable') expect(x.text).not.toMatch(/fable/i)
          const [, m, e] = /--model (\S+) --effort (\S+)/.exec(x.cli)!
          expect([[...ROLE_MODELS, '<modèle>'].includes(m as RoleModel), [...ROLE_EFFORTS, '<effort>'].includes(e as RoleEffort)]).toEqual([true, true])
        }
      }
})

test('un diagnostic repris par la session : l’effort du rôle est un minimum, exact seulement quand la requête part sur Fable', () => {
  const base = newRun('diagnosing-bugs', 1_000, 'Bug')
  const run = { ...base, phases: base.phases.map((p, i) => (i === 0 ? { ...p, status: 'active' } : p)) } as typeof base
  const here = { isAutoHere: false } as Parameters<typeof leadSetting>[1]
  const sent = (roles: RoleSettings, step: Partial<LeadStep>, effort: string) => {
    const rule = leadRequest(leadSetting(run, here, roles), { model: OPUS_HERE, isRewritable: true, isPinned: false, isEffortHeld: false, ...step })!
    return [rule.model, effortSent(rule, effort)]
  }
  expect(sent(DEFAULT_ROLES, {}, 'xhigh')).toEqual([undefined, 'xhigh'])
  // Sans l'effort exact, une deuxième tentative lancée en xhigh sur Opus tournerait sur Fable en xhigh, que personne n'a réglé.
  const roles = rolesWith({ diagnostic: { model: 'fable', effort: 'high' } })
  expect(sent(roles, {}, 'xhigh')).toEqual(['fable', 'high'])
  expect(sent(roles, { model: FABLE_HERE }, 'xhigh')).toEqual([undefined, 'high'])
  // Restée sur Opus (« /model opus » tapé, ou un repli du moteur) : son xhigh reste, un effort plus bas est relevé.
  expect(sent(roles, { isRewritable: false, isPinned: true }, 'xhigh')).toEqual([undefined, 'xhigh'])
  expect(sent(roles, { isRewritable: false }, 'medium')).toEqual([undefined, 'high'])
  // Un effort tapé l'emporte, sur Fable aussi.
  expect(sent(roles, { isEffortHeld: true }, 'low')).toEqual(['fable', 'low'])
  // Fable indisponible : le défaut du rôle, et de nouveau un minimum.
  expect(sent(withoutFable(roles), {}, 'xhigh')).toEqual([undefined, 'xhigh'])
})
