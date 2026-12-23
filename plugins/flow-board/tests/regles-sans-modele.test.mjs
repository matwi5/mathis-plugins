// Les règles communes et les consignes des plugins ne nomment plus le modèle ni l'effort d'un rôle : la page « Réglages »
// les change, et une valeur écrite dans une règle la contredirait. Le tableau des défauts
// (`config/reference/modeles-par-role.md`) est le seul à les dire. Un test Node (node --test, lancé par scripts/check.sh).

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
/** Le dépôt entier est là : sinon (plugin installé seul), ses règles et les autres plugins ne se lisent pas. */
const isRepo = existsSync(join(ROOT, 'config/rules/agents.md'))
const read = file => readFileSync(join(ROOT, file), 'utf8')
/** Les textes d'un dossier, sous-dossiers compris, en chemins depuis la racine du dépôt et en barres obliques. */
const textsOf = folder =>
  !existsSync(join(ROOT, folder))
    ? []
    : readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
        .filter(f => f.isFile() && f.name.endsWith('.md'))
        .map(f => relative(ROOT, join(f.parentPath, f.name)).replaceAll('\\', '/'))

/** Un modèle ou un effort, où qu'il soit écrit : `low`, `high` et `max` sont aussi des mots anglais courants, admis plus bas un par un, sauf en tête d'un mot composé (« high-quality »). */
const VALUE = /\b(?:opus|sonnet|haiku|fable|medium|xhigh)\b|\b(?:low|high|max)\b(?!-)/gi

/** Les seuls admis : les fichiers, le texte exact, et sa raison. */
const ALLOWED = [
  { files: /./, text: /« ↗ (?:xhigh|Fable) »/g, why: 'le nom d’un bouton' },
  { files: /./, text: /Consultant, depuis une discussion sur Sonnet/g, why: 'le nom d’un rôle' },
  { files: /./, text: /(?:la discussion qui le lance|quand elle) tourne sur Sonnet ou Haiku|un worker sur Sonnet ou Haiku|sur un autre modèle \(Sonnet, Haiku\)/g, why: 'la condition d’un rôle ou d’un cas : le modèle de la discussion qui lance, pas celui du rôle' },
  // Les interdits gardés : ce que Claude ne choisit jamais de lui-même.
  { files: /^config\/rules\/agents\.md$/, text: /De lui-même, Claude ne choisit ni ne propose Fable|un rôle réglé sur Fable, par l'utilisateur ou par son défaut/g, why: 'interdit gardé : Fable' },
  { files: /^config\/rules\/agents\.md$/, text: /De lui-même, Claude ne prend xhigh que là où une règle ou le réglage d'un rôle le donne/g, why: 'interdit gardé : xhigh' },
  { files: /^config\/rules\/agents\.md$/, text: /^- Jamais d'effort max : .*$/gm, why: 'interdit gardé : max, et Fable en xhigh' },
  { files: /^config\/rules\/agents\.md$/, text: /^- De lui-même, Claude ne confie jamais un spécialiste à Haiku, .*$/gm, why: 'interdit gardé : Haiku, et le minimum d’un spécialiste sans rôle' },
  { files: /\/regles-mission\.md$/, text: /Claude ne le fait jamais partir de lui-même sur Sonnet ni sur Haiku/g, why: 'interdit gardé : un groupe de jugement' },
  // Des faits de l'outil, pas le choix d'un rôle.
  { files: /^config\/reference\/revues\.md$/, text: /^Le niveau de `\/code-review` de Claude Code .*$/gm, why: 'les niveaux que l’outil accepte' },
  { files: /^config\/reference\/revues\.md$/, text: /^- \*\*Plafond de constats\*\* .*$/gm, why: 'les plafonds mesurés de l’outil, datés' },
  { files: /^config\/reference\/revues\.md$/, text: /la famille de modèle du rôle de la revue \(Opus, Sonnet, Haiku ou Fable\)/g, why: 'la liste des familles' },
  { files: /^plugins\/project\/reference\/conventions\.md$/, text: /^## 5\. Recommandations Claude Code et Opus 5\.5$|^- \*\*Effort\*\* : sur Opus 5\.5, .*$|^- .* : https:\/\/\S*opus-5-5.*$/gm, why: 'les conseils et les liens de la documentation d’Anthropic' },
  { files: /^plugins\/setup\/skills\/install\/catalogue\.md$/, text: /`agents:\w+` \(\w+,|\(sur Sonnet, en effort low\)|[^.;]*(?:quota|jeton|jauge)[^.;]*Fable[^.;]*|Pour Fable, elle lit le jeton/g, why: 'les défauts des agents, que `roles-tableau-des-defauts.test.mjs` compare à la table ; les boutons de session-tools, hors de la page ; la jauge de la barre d’état' },
  // flow-board : le mécanisme du worker Fable, forme par forme. Un rôle dit « sur Fable » autrement reste refusé.
  { files: /^(?:config\/reference\/revues\.md|plugins\/flow-board\/)/, text: /[Ww]orkers? Fable\b(?! \d)|(?:brief|chemin|tant que|retour depuis|part de|éteint|hors de|suggère|autre modèle que) Fable\b|rend Fable\.|Fable (?:indisponible|n'est plus disponible|n'entrant jamais|du choix de Claude|<effort>)|ne prend ni ne propose Fable\b|cet effort(?: relevé)?, ou Fable\b|`\"model\": \"fable\"`, la marque|(?:groupe(?: est| qui)?|il est|ou|requête) part(?:ie?)? sur Fable\b|fil principal sur Fable par son mod|passe ensuite sur Fable à l'effort exact du rôle|réglé (?:sur Fable\b|son rôle de lancement sur Fable\b)|sur Fable (?=(?:quand leur|dans un) groupe)/g, why: 'le mécanisme du worker Fable et son repli' },
  { files: /^plugins\/mattpocock-skills\/skills\//, text: /two sentences max\b|a pinned, high reproduction rate|at a high enough rate|entry points max\b|leverage is high\b/g, why: 'des mots anglais courants, sans rapport avec un effort' },
  { files: /\/effort-workers\.md$|\/skills\/coo\/SKILL\.md$/, text: /xhigh et(?: |-)max|un xhigh ou un max|un xhigh imposé|Je tourne en xhigh/g, why: 'un effort tapé ou imposé par la personne' },
  { files: /\/skills\/coo\/SKILL\.md$/, text: /^- \*\*L'effort du manager\*\* : .*$/gm, why: 'le champ de la carte de lancement ; le mod applique ensuite le rôle' },
  { files: /\/procedure-groupe(?:-cas|-autonome)\.md$/, text: /quand la revue est sur Opus|pour un worker sur Opus comme/g, why: 'la condition d’un cas : le modèle de la session' },
  { files: /\/procedure-groupe\.md$/, text: /modèle opus, effort high, passés explicitement/g, why: 'la passe des questions sensibles, avant la première modification, n’a pas de rôle' },
]

/** Le texte sans ce que les exceptions de ce fichier admettent. */
const stripped = (file, text) => ALLOWED.filter(a => a.files.test(file)).reduce((rest, a) => rest.replace(a.text, '·'), text)
const valuesIn = text => [...text.matchAll(VALUE)].map(m => text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replaceAll('\n', ' '))

const FILES = isRepo
  ? [...textsOf('config/rules'), 'config/reference/revues.md', 'config/reference/consultant.md', ...readdirSync(join(ROOT, 'plugins')).flatMap(plugin => ['reference', 'skills'].flatMap(folder => textsOf(`plugins/${plugin}/${folder}`)))]
  : []

test('aucun modèle ni effort nommé pour un rôle dans les règles, les références et les skills', { skip: !isRepo }, () => {
  for (const start of ['config/rules/', 'plugins/flow-board/reference/', 'plugins/flow-board/skills/', 'plugins/mattpocock-skills/skills/']) assert.ok(FILES.some(f => f.startsWith(start)), `rien lu sous ${start}`)
  assert.deepEqual(FILES.flatMap(file => valuesIn(stripped(file, read(file))).map(value => `${file} : …${value}…`)), [])
})

test('chaque exception sert encore', { skip: !isRepo }, () => {
  assert.deepEqual(ALLOWED.filter(a => !FILES.some(file => a.files.test(file) && new RegExp(a.text.source, a.text.flags.replace('g', '')).test(read(file)))).map(a => a.why), [])
})

test('le relevé voit les anciennes rédactions, exceptions comprises', () => {
  for (const [file, old] of [
    ['config/rules/agents.md', 'Haiku pour lire et cartographier'],
    ['config/rules/agents.md', '- `claude-code-guide` : Sonnet, effort high, passés à l’appel.'],
    ['config/rules/agents.md', 'le code et les revues restent sur Opus'],
    ['config/reference/revues.md', '| Revue d’un groupe | `high` | `high` |'],
    ['config/reference/revues.md', 'sur Fable 5.2 high'],
    ['config/reference/revues.md', '`/code-review high --fix`'],
    ['plugins/flow-board/reference/regles-mission.md', 'une seule passe high relit tout'],
    ['plugins/flow-board/reference/regles-mission.md', 'Le mod passe la session en Opus xhigh'],
    ['plugins/flow-board/reference/effort-workers.md', 'le consultant, Fable medium'],
    ['config/reference/consultant.md', '(Opus high depuis une discussion sur Sonnet)'],
    // Un effort écrit sous une autre forme, et un modèle qu'une exception trop large laisserait passer.
    ['config/rules/agents.md', 'la passe « bogues » high'],
    ['config/rules/agents.md', 'effort : high'],
    ['config/rules/agents.md', '| Revue de groupe | high |'],
    ['config/rules/agents.md', 'revue de sécurité (high)'],
    ['config/rules/agents.md', 'un effort de high pour le relecteur'],
    ['config/rules/agents.md', 'en **high**'],
    ['config/rules/agents.md', 'les relecteurs partent sur Sonnet ou Haiku'],
    ['plugins/flow-board/reference/effort-workers.md', 'seul spécialiste que Claude lance de lui-même sur Fable'],
    ['plugins/flow-board/reference/effort-workers.md', 'le consultant tourne sur Fable'],
    ['config/reference/revues.md', 'la revue de sécurité tourne sur Fable'],
    ['plugins/flow-board/reference/procedure-groupe.md', '`model: "fable"` pour le consultant'],
  ])
    assert.notDeepEqual(valuesIn(stripped(file, old)), [], old)
})
