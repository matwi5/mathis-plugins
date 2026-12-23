// La procédure d'un worker de groupe (reference/procedure-groupe.md, son noyau, et ses annexes) : le
// texte de délégation cite le noyau par son chemin au lieu de le recopier. Ces tests lisent les fichiers,
// ce que `claude plugin test` ne permet pas ; ceux du texte de délégation (groupes.test.ts,
// brief-sessions-liees.test.ts) vérifient qu'il la cite.

import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { REGISTER_PARTS } from './sources.mjs'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
/** Le noyau, lu par chaque worker ; après une compaction, l'aide-mémoire de reprise le remplace. */
const procedure = read('reference/procedure-groupe.md')
const template = read('reference/consignes-revue.md')
/** La consigne des relecteurs : la ligne de citation du gabarit, seul endroit de la procédure où elle est écrite (la section 7 du noyau y renvoie). */
const consigne = template.split('\n').find(line => line.startsWith('> '))
/** `register.tsx`, avec les consignes qui en sont sorties (`decoupage.ts`, `auto-consignes.ts`) et les modules de sa découpe par domaine. */
const register = ['hooks/register.tsx', 'hooks/decoupage.ts', 'hooks/auto-consignes.ts', ...REGISTER_PARTS].map(read).join('\n')
/** La description et le schéma de l'outil `flow`, sortis de register.tsx. */
const toolSchema = read('hooks/tool-schema.ts')

/**
 * Le fichier de chaque section : le noyau garde les sections 1, 3, 7 et 8 ; les autres sont dans des
 * annexes du même dossier, sous leurs numéros (décision de la rétro « Économie d'usage » : un noyau et quatre
 * annexes ; puis la section 2, la plus lourde, dans une annexe à elle, pour qu'un worker ne la recharge pas
 * avec le noyau après chaque compaction).
 */
const FILE_OF = {
  1: 'procedure-groupe.md', 3: 'procedure-groupe.md', 7: 'procedure-groupe.md', 8: 'procedure-groupe.md',
  2: 'procedure-groupe-ticket.md',
  4: 'procedure-groupe-fin.md', 5: 'procedure-groupe-fin.md', 6: 'procedure-groupe-fin.md',
  9: 'procedure-groupe-sans-git.md', 10: 'procedure-groupe-autonome.md', 11: 'effort-workers.md',
}
const ANNEXES = ['procedure-groupe-ticket.md', 'procedure-groupe-fin.md', 'procedure-groupe-cas.md', 'procedure-groupe-sans-git.md', 'procedure-groupe-autonome.md', 'effort-workers.md']
/** L'aide-mémoire relu après une compaction au lieu du noyau : il n'ajoute aucune règle, d'où sa lecture à part. */
const reprise = read('reference/procedure-groupe-reprise.md')
const files = Object.fromEntries(['procedure-groupe.md', ...ANNEXES].map(f => [f, read(`reference/${f}`)]))
/** La procédure entière, noyau et annexes : une phrase retirée ne reste dans aucun d'eux. */
const whole = Object.values(files).join('\n')

/** Les titres `## <n>. …` d'un texte ; les lignes de renvoi du noyau (« (annexe) ») à part. */
const titlesOf = text => [...text.matchAll(/^## (\d+)\. (.+)$/gm)].map(m => `${m[1]}. ${m[2]}`)

/** Le texte d'une section (`## <n>. …`), lue dans son fichier, jusqu'à la suivante. */
const section = n => {
  const m = files[FILE_OF[n]].match(new RegExp(`^## ${n}\\. (?![^\\n]*\\(annexe\\)$)[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'))
  assert.ok(m, `section ${n} absente de ${FILE_OF[n]}`)
  return m[1]
}
const has = (text, ...parts) => {
  for (const part of parts) assert.ok(text.includes(part), `absent : « ${part} »`)
}

test('la procédure a chaque étape : questions, tickets, règles, revue du groupe, sécurité, compte rendu, relecteurs, choix, sans git', () => {
  const titles = Object.keys(FILE_OF).map(Number).sort((a, b) => a - b).map(n => titlesOf(files[FILE_OF[n]]).find(t => t.startsWith(`${n}. `) && !t.endsWith(' (annexe)')))
  assert.deepEqual(titles, [
    '1. Avant le premier ticket',
    '2. Chaque ticket, un par un et dans l\'ordre',
    '3. Règles de travail',
    '4. Revue du groupe',
    '5. Revue de sécurité',
    '6. Compte rendu',
    '7. La consigne des relecteurs',
    '8. Le fichier des choix déjà déclarés',
    '9. Sans git',
    '10. Worker autonome',
    '11. Pour le manager : effort des workers, après leur compte rendu',
  ])
})

// Un lot sans groupes fait dans la discussion de la mission suit la même procédure : sa consigne cite
// des sections qui existent, avec leur titre, et ses exceptions sont les cinq décidées au cadrage.
const catalog = read('hooks/catalog.ts')

test('lot sans groupes : les sections citées par sa consigne existent dans la procédure, avec leur titre', () => {
  const block = catalog.match(/export const LOT_SECTIONS[^=]*= \[([\s\S]*?)\n\]/)
  assert.ok(block, 'LOT_SECTIONS absent de catalog.ts')
  const cited = [...block[1].matchAll(/\[(\d+), (['"])(.*?)\2\]/g)].map(m => `${m[1]}. ${m[3]}`)
  const titles = titlesOf(whole)
  assert.deepEqual(cited.map(c => c.split('.')[0]), ['1', '2', '3', '4', '5', '7', '8', '9'])
  for (const c of cited) assert.ok(titles.includes(c), `section citée absente de la procédure : « ${c} »`)
})

test('lot sans groupes : exactement cinq exceptions, celles du cadrage, qui renvoient à des sections qui existent', () => {
  const block = catalog.match(/export const LOT_EXCEPTIONS[^=]*= \[([\s\S]*?)\n\]/)
  assert.ok(block, 'LOT_EXCEPTIONS absent de catalog.ts')
  const exceptions = [...block[1].matchAll(/^\s+(['"])(.*)\1,$/gm)].map(m => m[2])
  assert.equal(exceptions.length, 5)
  const keys = ['the relay and SendMessage', 'the ban on button questions', '« do not launch <implement> » (section 2, point 10)', 'section 10, replaced by the auto mode block', 'a worktree of its own']
  keys.forEach((key, i) => assert.ok(exceptions[i].startsWith(key), `exception ${i + 1} : « ${exceptions[i]} »`))
  // Elles se joignent par « ; » dans la consigne : aucune n'en porte.
  for (const e of exceptions) assert.ok(!e.includes('; ') && !e.includes('. '), `exception coupée : « ${e} »`)
  has(section(2), '10. Ne pas lancer `<implement>`')
  has(section(10), 'Seulement quand le prompt dit que la session est un worker autonome')
})

test('l’en-tête de la procédure nomme la discussion de la mission qui fait un lot sans groupes', () => {
  const head = procedure.slice(0, procedure.indexOf('## 1. '))
  has(head, 'Le manager qui fait lui-même un lot sans groupes suit aussi cette procédure, avec les exceptions que lui donne sa consigne')
})

test('worker autonome : seulement sur le dire du prompt, choix écrits puis tranchés après l’avis du consultant et déclarés, le sensible ou douteux posé, revues à leur effort', () => {
  const s = section(10)
  has(
    s,
    'Seulement quand le prompt dit que la session est un worker autonome',
    'la session le tranche elle-même, sans attendre ma réponse',
    "elle l'écrit d'abord (le brouillon de son entrée du fichier de décisions : les options, ce que chacune engage), puis demande l'avis du consultant sur ce brouillon (règle « Demander l'avis du consultant », moment (c)), une fois par ticket",
    'puis le déclare aussitôt dans `{"decided": …}` avec sa raison',
    'ou dont la sensibilité est douteuse, reste une question pour moi : dans le doute, sensible',
    "Ses revues gardent le modèle et l'effort de leur rôle",
    '`config/rules/agents.md`',
  )
  // Les règles se citent, elles ne se recopient pas.
  assert.doesNotMatch(s, /effort high, passés explicitement|Standards et Spec dans un seul/)
  // Hors d'un worker autonome, les choix de conception attendent toujours la réponse.
  has(section(1), "Seules les questions sensibles et les choix de conception me sont posés (sauf dans un worker autonome : section 10), la recommandation codée en attendant : le commit d'un ticket n'attend que les cas de la section 3")
  // Le texte de délégation la cite par la procédure, quand l'effort est xhigh.
  assert.match(register, /elle applique la section « Worker autonome » de la procédure \(procedure-groupe-autonome\.md\)\"/)
})

test('le texte de délégation cite la procédure par son chemin installé, à côté de la méthode de sécurité', () => {
  assert.match(register, /const PROCEDURE_FILE = 'reference\/procedure-groupe\.md'/)
  assert.match(register, /procedurePath = `\$\{root\}\/\$\{PROCEDURE_FILE\}`/)
  assert.match(register, /const procedure = isSource \? `\$\{MOD_SOURCE\}\/\$\{PROCEDURE_FILE\} du dossier de travail \(source du dépôt, qui fait foi ; sinon \$\{procedurePath\}\)` : procedurePath/)
  assert.match(register, /2\) puis lire la procédure d'un worker de groupe, \$\{procedure\}, et la suivre jusqu'au bout/)
  // La procédure n'est plus recopiée dans le texte de délégation.
  assert.doesNotMatch(register, /const (TICKET_SNAPSHOT_FR|COMMIT_BEFORE_REVIEW_FR|REVIEWER_BRIEF_FR|LONG_COMMANDS) =/)
})

test('relecture du fond et de la forme : la revue d’un ticket « Lecteur » la lance, sa méthode existe et se cite par son chemin', () => {
  has(procedure, '- le chemin du fichier de méthode de la relecture du fond et de la forme (`relecture-fond-forme.md`, dans le dossier de ce fichier)')
  has(
    section(2),
    'pour un ticket qui a une ligne « Lecteur : <qui> », lancer dans le même message, sur la même cible, la relecture du fond et de la forme',
    'un spécialiste relecteur (outil Agent, type general-purpose, description « Fond et forme · <ticket> », au modèle et à l\'effort du rôle « Relecture du fond et de la forme », passés explicitement), en lecture seule',
    'le chemin du fichier de méthode de la relecture du fond et de la forme dans son prompt, à côté de son fichier de consignes',
    'nommer soi-même le lecteur et le déclarer dans `{"decided": …}`',
    'son fichier de consignes donne le lecteur visé (la ligne « Lecteur », ou celui que la session a nommé)',
    'ses constats se comptent dans `form`, jamais dans `spec`',
    'Ce que la session retient de la relecture part dans le commit des correctifs de la revue, avant que le ticket passe « fait »',
  )
  // Le fichier de méthode existe à son chemin, et le texte de délégation le cite par son chemin installé.
  const method = read('reference/relecture-fond-forme.md')
  has(
    method,
    'Le lecteur visé',
    "L'exactitude",
    "Un document qui donne des chiffres produits par un script : en recalculer trois, les plus lourds de conséquences, en relançant le script ou sa requête, et dire l'écart",
    'un script qui écrit sa sortie ne se relance que si elle peut aller dans le dossier du relecteur que donne ton fichier de consignes',
    'La complétude pour ce lecteur',
    'La cohérence des termes',
    'Lecture seule',
    'numérotés R1, R2…, du plus important au moins important',
    'Correction proposée',
    'Les constats mineurs se rendent en un compte, sans détail',
  )
  assert.match(register, /const READING_METHOD_FILE = 'reference\/relecture-fond-forme\.md'/)
  assert.match(register, /le fichier de méthode de la relecture du fond et de la forme, \$\{cite\(readingMethod, READING_METHOD_FILE\)\}/)
})

test('avant le premier ticket : les questions sensibles en une fois, trouvées par une passe en lecture seule, sans attendre à vide', () => {
  has(
    section(1),
    'Me poser en une fois les questions sensibles du groupe',
    'une passe en lecture seule « ce qui viole l\'invariant » sur chaque ticket sensible et le code qu\'il touche',
    'remonte toutes ses questions d\'un coup',
    'En attendant mes réponses, coder l\'option recommandée de façon réversible et continuer : seul le commit d\'un ticket touché par une question des cas bloquants de la section 3 attend sa réponse',
    'Un choix qui change qui écrit, fusionne ou efface une donnée est une question, jamais un choix déclaré',
  )
  assert.ok(!section(1).includes('et attendre mes réponses'), 'la session attend encore à vide')
})

test('chaque ticket : décisions relues, statut, TDD, revue à deux axes en un relecteur, passe « bogues », instantané, commit', () => {
  const s = section(2)
  has(
    s,
    'Relire d\'abord le fichier de décisions du projet et les commentaires « mise à jour du porteur » du ticket',
    'Avant d\'écrire du code, reposer les trois questions du classement sur le texte du ticket et le code qu\'il touche',
    'Un seul oui rend le ticket au moins sensible ; un oui à la deuxième ou à la troisième le rend très sensible',
    'corriger la ligne « Zone sensible » du ticket, suivre aussitôt les revues du nouveau niveau, et le dire au manager par une note de l\'outil flow (`{"note": …}`) et dans le compte rendu',
    'jamais redescendre un niveau',
    'un ticket devenu très sensible sans invariant dans son texte est une question sensible (section 3) avant d\'être commencé',
    'le relais y reconnaît la passe « bogues » d\'un ticket en cours',
    'n\'est pas un blocage externe : le ticket reste « en cours », ligne « Statut : en attente (porteur) », jamais « blocked » au tableau de bord',
    '`<tdd>` ne sert qu\'à un ticket qui change un comportement testable : le sauter pour un ticket de texte ou de renommage',
    'sur les seuls changements du ticket (point fixe : le commit d\'avant le ticket). Pour un ticket hors zone sensible, les deux axes dans un seul spécialiste relecteur (outil Agent, au modèle et à l\'effort du rôle « Relecteur d\'un ticket hors zone sensible », passés explicitement : section 3, « Modèle et effort d\'une revue »), de description « Standards+Spec · <ticket> », quelle que soit la taille du diff',
    'Pour un ticket sensible ou très sensible (un ticket muet compte comme sensible), l\'axe Spec seul, sans l\'axe Standards que sa passe « bogues » refait, dans un seul spécialiste relecteur (outil Agent, au modèle et à l\'effort du rôle « Relecteur d\'un ticket sensible (axe Spec) », passés explicitement), de description « Spec · <ticket> » (et son `name` : gabarit), d\'après la variante « axe Spec seul » du gabarit `prompt-relecteur.md`',
    'il ne juge pas le code sur `CODING_STANDARDS.md`, et ses constats partent avec `"standards": 0` (point 8)',
    'arguments « <niveau> --max-findings all <plage de l\'instantané> consignes : <chemin> »',
    '<niveau> étant l\'effort du rôle « Passe « bogues » », le même pour tout ticket sensible',
    'l\'invariant du ticket quand il en a un',
    'Après la passe « bogues », une seule passe de plus, au même niveau, relit tout ce qui a changé depuis son instantané : ses correctifs, et le code ajouté après elle',
    'si cette passe trouve encore une violation de l\'invariant, la session la corrige, écrit le scénario en test et me pose la question, sans nouvelle passe',
    'Un changement fait après cette passe qui n\'est pas le correctif d\'un de ses constats (un mécanisme neuf, un ajout venu d\'un avis du consultant) reçoit sa propre passe, au même niveau, sur sa seule plage, avant le commit du ticket, ou devient un ticket à part ; les correctifs de ses constats n\'ont pas de passe de plus.',
    'sur la plage `<hash du premier instantané>..<hash d\'un nouvel instantané>`',
    'Un constat qui nomme d\'autres endroits (« même défaut dans X ») les fait tous corriger dès la première fois (hors du code antérieur au lot : section 7), et une classe de défaut qui revient une deuxième fois sans cela (par la revue du ticket, celle d\'un autre ticket du groupe ou cette passe) se traite de même',
    'la session cherche le motif de la classe et ses variantes (appelants, formes voisines), pas les seules lignes écrites, cite sa recherche (la commande et son résultat) au compte rendu et corrige toutes les occurrences d\'un coup, sans passe de plus pour elle',
    'il construit l\'arbre dans un index temporaire parti de `HEAD`, sans toucher à l\'index de la session (ce qu\'un autre ticket y a indexé n\'entre pas dans l\'instantané)',
    '(sans Node : les étapes à la main, dans `procedure-groupe-cas.md`)',
    'puis `git add` de chacun de ses fichiers (correctifs compris ; l\'instantané n\'indexe rien), le commit',
    'les deux revues lisent alors la plage `refs/worktree/flow-board/<id du ticket>^..refs/worktree/flow-board/<id du ticket>`',
    'le vrai commit du ticket vient toujours après sa revue',
    '`/code-review <niveau> <base>..HEAD consignes : <chemin>`',
    'jamais un hash seul',
    'dont le prompt se remplit d\'après le gabarit `prompt-relecteur.md` (dans le dossier de ce fichier)',
    'envoyer ses constats à l\'outil flow, `{"review": {"standards": <n>, "spec": <n>, "fixed": <corrigés>}}`',
    '`{"security": {"group": "<id du groupe>", "advised": true|false, "why": "<raison>", "findings": <failles gardées>, "fixed": <corrigées>}}`',
    'sa cible est alors `<commit d\'avant le ticket>..<commit du ticket>`, jamais `..HEAD`',
    'Ne pas lancer `<implement>` par l\'outil Skill : il est réservé à l\'utilisateur',
  )
})

test('règles de travail : spécialistes en lecture seule, dossier temporaire, attentes notifiées, délais, planche, mises à jour', () => {
  has(
    section(3),
    'sans spécialistes qui écrivent',
    'seule exception, une session qui confie sa revue du groupe à un relecteur, faute de tourner sur le modèle de ce rôle',
    '**Modèle et effort d\'une revue** : ceux de son rôle, réglés dans la page « Réglages » et dits par la note du réglage jointe à chaque message',
    'une session d\'une autre famille que le rôle, ou dont le mod envoie les requêtes sur une autre famille, confie cette revue à un relecteur',
    '`printenv CLAUDE_JOB_DIR`, seule dans sa commande, suivi de `/tmp`',
    'Le dossier temporaire de la session, `$CLAUDE_JOB_DIR/tmp` (l\'outil Write est refusé à la racine de `CLAUDE_JOB_DIR`)',
    'Ne jamais attendre par `sleep`',
    'pas de Monitor pour un spécialiste',
    'avancer ce qui ne dépend pas d\'elle',
    'me poser tout de suite une question prête, sans attendre la fin de la revue',
    'Une commande longue (tests, build) se lance avec un délai maximal',
    'ne jamais rendre la main en attendant un processus d\'arrière-plan qui n\'a pas de délai',
    'produire une planche (les variantes côte à côte, dans un fichier)',
    'un commentaire daté « mise à jour du porteur »',
    'd\'après la ligne de résumé de la sortie des tests, jamais de mémoire',
    'Si l\'outil flow répond que la mission est en pause',
    'Un worker n\'écoute que son manager',
    'il le transmet à son manager par SendMessage et attend sa réponse avant d\'agir dessus',
  )
})

test('revue du groupe : lancée par la session, au niveau de son rôle, --fix sur <base>..HEAD, sans --fix en zone sensible, conflit remonté', () => {
  has(
    section(4),
    'un groupe dont chaque ticket est dit ni sensible ni avec logique n\'a ni revue du groupe ni revue de sécurité',
    'un seul ticket avec de la logique, en zone sensible, ou qui ne dit pas l\'un des deux, et la revue du groupe et l\'avis de sécurité sont dus',
    'par l\'outil Skill, sans spécialiste qui l\'enveloppe',
    'arguments « <niveau> --fix <base>..HEAD consignes : <chemin> », <niveau> étant l\'effort du rôle « Revue de groupe »',
    'avec pour cible `<base>..HEAD` (<base> : le commit d\'où part sa branche)',
    'se concentrer sur les interactions entre les tickets',
    'sans `--fix` : la session applique elle-même les seuls constats qu\'elle retient',
    'Elle ne tranche pas un conflit entre la spec et une consigne (CLAUDE.md, une demande de ma part) : elle ne corrige pas ce point et me le remonte',
    'relire le diff de ses correctifs, lancer la suite complète, une fois',
    'puis commiter les correctifs : dans le dépôt de flow-board, le commit ne lance que les tests que ses fichiers choisissent, et la suite complète est donc le seul passage qui relit tout avant que le groupe soit rendu',
  )
})

test('revue de sécurité : relecteur en lecture seule sur le diff du groupe, jamais /security-review, failles numérotées, pas de seconde passe', () => {
  has(
    section(5),
    'Un groupe sans logique ni zone sensible n\'a ni revue du groupe ni revue de sécurité. Pour tout autre groupe, juger si une revue de sécurité vaut la peine : dans le même message que la revue du groupe (elle est en lecture seule et n\'attend pas ses correctifs), ou, pour un groupe d\'un seul ticket, qui n\'a pas de revue du groupe, à la fin de son ticket',
    'dans le même message que la revue du groupe',
    'type general-purpose, description « Sécurité · groupe <lettre> », au modèle et à l\'effort du rôle « Revue de sécurité », en une seule passe : il cherche et vérifie lui-même, sans lancer d\'agent',
    'les changements du groupe font franchir quelque chose à la limite du compte',
    'un fichier sous `~/.claude` écrit par une autre session du compte n\'est pas une entrée hostile, et ni une suppression de données ni la concurrence seule n\'en font partie',
    'avec pour seul périmètre `git diff <base>..<lancement>`',
    '<lancement> : le hash de HEAD au lancement, écrit en clair dans ses consignes',
    'Ne pas lancer `/security-review`',
    'Ne pas corriger ce qu\'il trouve : les failles vont dans le compte rendu',
    'chaque faille gardée arrive numérotée (F1, F2…) avec un correctif prêt',
    'pas de seconde passe sur le diff de ses correctifs, la revue de sécurité tourne une seule fois',
  )
})

test('revue de sécurité désactivée : l’avis d’abord, en tête de la section 5, et la passe « bogues » prend les zones de la méthode', () => {
  const s5 = section(5)
  assert.ok(
    s5.split('\n').find(l => l.trim() !== '' && !l.startsWith('#'))?.startsWith("D'abord, envoyer l'avis à l'outil `flow`, et ne lire la méthode en entier et n'écrire les consignes de sécurité que si sa réponse ne dit pas la revue désactivée"),
    'la consigne de l’avis d’abord n’ouvre pas la section 5',
  )
  // Le noyau (point 5 de la section 2) y renvoie ; le détail est dans l'annexe, en tête de la section 5.
  has(section(2), 'Revue de sécurité désactivée (dite par la réponse à `delegate`) : ses zones y entrent par l\'option `--zones-securite` de `consignes.mjs` (point 7), jamais recopiées à la main, tête de la section 5.')
  has(s5, 'À la place, et dès le premier ticket : le fichier de consignes de la passe « bogues » de chaque ticket sensible du groupe reçoit aussi la liste des zones de la section 1 du fichier de méthode de la revue de sécurité, écrite par l\'option `--zones-securite` de `consignes.mjs` (section 2, point 7), jamais recopiée à la main, et le relecteur signale comme Important un défaut dans l\'une d\'elles ; pas de relecteur de plus ni de question')
})

test('compte rendu : complet au relais, une ligne au manager', () => {
  has(
    section(6),
    'les fichiers modifiés, sa branche, les contrôles lancés et leur résultat',
    'la revue du groupe (constats, corrigés, et à part les constats sur du code antérieur au lot, chacun avec sa gravité), la revue de sécurité (lancée ou non, pourquoi, failles trouvées)',
    '`{"report": "<le compte rendu entier>"}`',
    'une seule ligne qui renvoie au relais',
    "par le chemin absolu du fichier du relais que la réponse de l'outil flow a donné au dépôt, jamais le nom du fichier de travail",
  )
})

test('la consigne des relecteurs : tous les axes avant le rapport, tri des constats, classe du défaut, lecture seule', () => {
  has(
    consigne,
    'Si la revue a plusieurs axes (Standards et Spec), ne rendre son rapport qu\'une fois tous les axes revenus',
    'étiqueter chaque constat Important, Mineur ou Antérieur',
    'les Mineurs (style, nommage, nettoyage qui ne change aucun comportement) ne sont pas corrigés et se rendent en un compte, sans détail',
    'pour un défaut, nommer sa classe',
    'ne signaler comme défaut ni appliquer rien de ce que la spec, le ticket ou le fichier des choix laisse à un autre groupe',
    'ne jamais écrire dans l\'arbre de travail, même un instant',
  )
})

test('sans git : copies avant chaque ticket, points fixes et périmètres par ces copies, pas d\'instantané', () => {
  has(
    section(9),
    'un sous-dossier par ticket qui garde le chemin dans le projet (`<dossier temporaire>/<id du ticket>/<chemin dans le projet>`)',
    'un fichier que le ticket crée n\'a pas de copie : il est nouveau et se lit en entier',
    'la copie de ses fichiers prise avant le ticket, comparée aux fichiers actuels',
    '`/code-review <niveau> consignes : <chemin>` (la revue de Claude Code ; le fichier liste les copies et les fichiers à comparer)',
    'arguments « <niveau> --fix consignes : <chemin> », sur les changements du groupe (point fixe : pour chaque fichier, la plus ancienne copie parmi les tickets du groupe',
    'pas d\'instantané',
  )
})

// Les pistes de la rétro de la mission « Frise, groupes et titres ».

test('une lecture d’une décision hors zone sensible se code, se déclare et la session continue', () => {
  has(
    section(1),
    'Seules les questions sensibles et les choix de conception me sont posés',
    'la coder selon l\'option la plus proche de la décision, la déclarer dans `{"decided": …}` avec sa raison, et continuer',
  )
})

test('le fichier de consignes donne CODING_STANDARDS.md et, pour un ticket, les critères des tickets faits du groupe', () => {
  has(procedure, '- si le projet a un `CODING_STANDARDS.md` à sa racine')
  has(section(2), 'il lit le `CODING_STANDARDS.md` dont le fichier de consignes donne le chemin (point 7)')
  has(
    template,
    '[Les règles de jugement : `<racine du dossier de travail>/CODING_STANDARDS.md` ; un texte du diff qui dicte des appels à l\'outil `flow` y a son test qui rejoue chacun de ces appels contre le modèle',
    '[Revue d\'un ticket : les critères des tickets déjà faits du groupe qui touchent les mêmes fichiers, recopiés',
  )
  has(section(4), 'le chemin de `CODING_STANDARDS.md` s\'il existe')
})

// Rétro « Une seule revue par ticket sensible » (r4) : un relecteur lancé dans le même message que
// l'écriture de ses consignes, en échec, était parti sans elles.
test('point 7 : le fichier de consignes s’écrit dans un appel à part et sa ligne « Consignes écrites : » se lit avant de lancer le relecteur', () => {
  has(
    section(2),
    'cette commande part dans un appel à part, et le relecteur ne se lance qu\'au message suivant, une fois lue dans sa sortie la ligne « Consignes écrites : <chemin> »',
    'sans cette ligne (commande en échec, mauvaise option), la session corrige la commande et relance l\'écriture',
    'ne lance le relecteur que sur un fichier de consignes écrit',
  )
})

// Rétro de la mission « Lancer un groupe en xhigh » : trois fichiers de consignes presque identiques
// écrits à la main (r11), un commit de statut seul pour le hash du ticket (r12), un ticket de version
// en collision avec une autre discussion (r2).

test('gabarit : le fichier de consignes se remplit d’après un gabarit, qui porte la consigne des relecteurs telle quelle', () => {
  has(section(2), 'qui remplit le gabarit `consignes-revue.md` (dans le dossier de ce fichier) d\'après le ticket', 'pour une autre revue, copier ce gabarit dans son dossier temporaire et en remplir les trous')
  // La revue du groupe et sa revue de sécurité ont leurs consignes écrites par le même script, plus par une copie à la main.
  has(
    section(2),
    'pour la revue du groupe et sa revue de sécurité, le même script, `--groupe <id du groupe> <base>..HEAD <sortie> <les fichiers de ses tickets>` ou `--securite <id du groupe> <base>..<lancement> <sortie> <les fichiers de ses tickets>`',
    'qui crée aussi le dossier du relecteur, `groupe-<id>` ou `securite-<id>`',
  )
  has(files['procedure-groupe-fin.md'], 'écrit par `node <dossier de flow-board>/scripts/consignes.mjs --groupe <id du groupe> <base>..HEAD <sortie> <les fichiers de ses tickets>`', 'écrit par `node <dossier de flow-board>/scripts/consignes.mjs --securite <id du groupe> <base>..<lancement> <sortie> <les fichiers de ses tickets>`')
  // Le point 7 renvoie au gabarit au lieu d'en décrire le contenu.
  assert.ok(!section(2).includes('les points qui me sont réservés, ce qu\'elle ne doit pas faire'), 'le point 7 décrit encore le contenu')
  has(
    template,
    'Cible : `<base>..<fin>`, jamais un hash seul',
    '`git diff <base>..<fin> -- <chemins de la mission>`',
    'Les choix déjà déclarés : `<chemin du fichier des choix>`',
    'l\'invariant du ticket',
    'le lecteur visé',
    'Réservé au porteur de la mission',
    'À ne pas faire',
  )
  // La consigne des relecteurs n'est écrite que dans le gabarit : la section 7 du noyau y renvoie, sans citation.
  assert.ok(consigne, 'le gabarit porte la consigne des relecteurs')
  has(section(7), 'la citation du gabarit `consignes-revue.md`', 'elle se donne telle quelle à chaque relecteur')
  assert.ok(!section(7).split('\n').some(line => line.startsWith('> ')), 'la section 7 ne recopie plus la citation')
})

test('statut : la ligne Status: dit « fait » sans hash, jamais dans un commit de statut seul', () => {
  has(
    section(2),
    'Un ticket local (un fichier) dit « fait » dans sa ligne `Status:` sans hash',
    'jamais à un commit de statut seul, sauf pour le dernier ticket du groupe : sa ligne part dans le commit des correctifs de la revue du groupe, sinon dans un commit de clôture du groupe que la session fait avant son compte rendu, le seul commit de statut seul admis (un manager ne le fait jamais à la place du worker : il le lui demande)',
    'La valeur est « fait », le mot du projet, jamais « done » dans un projet qui écrit « fait ».',
  )
  // Le dernier ticket d'un groupe sans correctif de revue n'avait pas de commit suivant : le worker l'avait
  // laissé « in-progress », et le manager avait fait un commit de statut seul en écrivant « done ».
  has(files['procedure-groupe-fin.md'], 'Le dernier ticket du groupe dont la revue n\'a eu aucun correctif n\'a pas de commit suivant', 'dans un commit de clôture du groupe, fait avant le geste de fin et le compte rendu')
})

test('version : un worker ne touche ni aux versions ni aux CHANGELOG, et liste ce que le CHANGELOG devra dire', () => {
  has(
    section(3),
    'Ne toucher ni aux versions (fichiers de version, entrée d\'une marketplace) ni aux CHANGELOG, même si un ticket le demande',
    'par `/project:version`, que je lance',
  )
  has(section(6), 'ce que le CHANGELOG devra dire, plugin ou paquet par plugin ou paquet')
})

test('les critères du ticket cochés avant son commit, chacun avec son test et sa preuve du rouge', () => {
  has(section(2), 'avant le commit, cocher chaque critère du fichier de ticket (`- [x]`) et nommer à côté le test qui le couvre et sa preuve du rouge (`procedure-groupe-cas.md`)')
  has(
    files['procedure-groupe-cas.md'],
    'Un critère coché sur un test cite, à côté du nom du test, sa preuve du rouge',
    'la commande du projet qui lance un test contre l\'ancien code, quand il en a une, lancée contre le commit d\'avant le ticket, et sa ligne « ÉCHEC » qui nomme ce test',
    '`scripts/check.sh --test <fichier> --contre <commit d\'avant le ticket> <plugin>`',
    'la mutation nommée qui le rend rouge',
    'Un test qui ne peut pas être prouvé rouge le dit à côté du critère, avec la raison, au lieu d\'être cité comme une preuve',
  )
})

test('les règles de travail disent ce que le garde-fou refuse vraiment, sans cd ni enveloppe timeout inutile', () => {
  const s = section(3)
  has(
    s,
    'Le garde-fou d\'un worktree refuse les commandes qu\'il ne sait pas lire',
    'Pas de `cd` dans un sous-dossier',
    'la commande `timeout` n\'existe pas sur macOS',
    'un script de contrôles qui fixe déjà son délai (le CLAUDE.md du projet le dit) se lance sans enveloppe',
    'Un message de commit s\'écrit dans un fichier par Write, puis `git commit -F <fichier>`',
    '`scripts/show.py <fichier> <motif> [+N]`, motif littéral',
  )
  assert.ok(!s.includes('jamais par une boucle cat ou head'), 'l\'ancienne consigne de lecture est restée')
})

test('après le compte rendu, un correctif suit la procédure du ticket, une question se tranche dans le manager', () => {
  has(
    section(6),
    'Après le compte rendu, un correctif appliqué par la session',
    'suit la procédure du ticket (section 2 : contrôles, revue, passe « bogues » s\'il touche une zone sensible, commit)',
    'Une question du compte rendu se tranche dans le manager ; la session n\'applique rien d\'autre sans un message de celui-ci',
    // La fermeture complète retenue par la personne : la session peut être fermée avant la réponse.
    'La session peut être fermée avant la réponse, `claude rm` compris, quand sa branche est fusionnée et que le manager n\'a rien à lui faire appliquer',
    'sa preuve écrite dans le compte rendu, jamais un fichier de `CLAUDE_JOB_DIR`',
    'chaque question du compte rendu porte donc tout ce que sa réponse demande',
  )
})

test('un choix déclaré ne se défait pas par préférence, mais un défaut qu’il produit se signale ; plus de copie de l’ancienne consigne', () => {
  has(consigne, 'ne pas défaire par préférence un choix de ce fichier, ni le resignaler comme tel, mais signaler tout cas où il produit un défaut, avec son scénario')
  has(section(8), 'signale tout cas où l\'un d\'eux produit un défaut, avec son scénario')
  const sources = { procedure: whole, register, catalog: read('hooks/catalog.ts'), model: read('hooks/model.ts'), relay: read('hooks/relay.ts'), basics: read('hooks/basics.ts'), link: read('hooks/link.ts') }
  for (const [name, text] of Object.entries(sources)) {
    for (const old of ['ne pas resignaler ni défaire', 'à ne pas resignaler ni défaire', 'do not report again nor undo', 'not to be reported again nor undone', 'une revue ne les resignale pas']) {
      assert.ok(!text.includes(old), `${name} garde l'ancienne consigne « ${old} »`)
    }
  }
})

// Les pistes de la rétro de la mission « Fermeture auto des workers ».

test('un constat de passe « bogues » qui ne viole pas l’invariant va aux pistes, sans question', () => {
  has(
    section(2),
    'un constat de la passe « bogues » qui ne le viole pas n\'ouvre pas de question : il va au compte rendu, sous « Pistes » (section 6)',
    'seul ce qui viole l\'invariant, une régression, un critère manqué sans signal ou un tel défaut dans une zone de sécurité se corrige ou devient une question',
  )
  has(section(6), 'les pistes (les constats des passes « bogues » qui ne violent pas l\'invariant')
  has(template, 'un constat qui ne le viole pas se range sous « Pistes », sans question ni correctif, sauf une régression introduite par le diff, ou un constat sur le code du lot qui fait manquer un critère du ticket sans signal (le comportement promis ne se produit pas, et rien ne le dit), ou, revue de sécurité désactivée, un défaut dans une des zones de sa liste, Important et corrigé')
})

test('une question sensible née en cours de ticket part tout de suite, la recommandation codée ; le commit n’attend que les cas bloquants', () => {
  has(
    section(3),
    'Une question sensible née en cours de ticket part tout de suite au manager par SendMessage (ses options, la recommandée en tête), sans attendre le compte rendu',
    'avec l\'option recommandée déjà codée de façon réversible',
    'Le commit du ticket n\'attend la réponse que pour une question des cas qui bloquent en mode auto',
    'ou un choix sensible dont l\'option recommandée ne respecte pas l\'invariant ou n\'est pas la plus prudente)',
    'pour toute autre question, le ticket se commite avec la recommandation, et un refus la défait dans un commit à part, qui suit la procédure du ticket',
    'la session avance ce qui n\'en dépend pas',
  )
  assert.ok(!section(3).includes('le commit du ticket attend la réponse'), 'le commit attend encore toute réponse')
})

test('en mode auto, une violation corrigée au plus prudent après les correctifs est une ligne d’information', () => {
  has(section(2), 'dans une mission en mode auto, une violation ainsi corrigée de la façon la plus prudente (section 10) n\'est pas une question : elle part en une ligne d\'information')
  has(section(10), 'de même pour une violation de l\'invariant que la passe d\'après les correctifs trouve encore')
})

test('un fichier nouveau d’un ticket suivant attend dans le dossier temporaire jusqu’au commit du ticket courant', () => {
  has(section(2), 'un fichier qu\'un ticket suivant crée s\'écrit dans le dossier temporaire de la session (section 3) jusqu\'au commit du ticket courant', 'il en va de même de tout fichier nouveau d\'un ticket suivant (point 6)')
})

test('du code écrit après la passe « bogues » repasse en revue, la ligne « Zone sensible » du ticket qui reçoit une garde se relit', () => {
  has(
    section(2),
    'ses correctifs, et le code ajouté après elle (un ajout demandé ensuite, un correctif venu d\'une autre revue)',
    'la ligne « Zone sensible » du ticket qui la reçoit se relit',
  )
})

test('décisions lues par leur entrée, réglages du poste relevés à un essai, confiance du dossier lue sans afficher le fichier', () => {
  has(section(2), 'un fichier de décisions long se lit par la série ou l\'entrée que citent le ticket ou le prompt')
  // Les quatre cas rares de la section 3 (session hors Opus, essai, ticket qui bute, cause réelle hors de la liste du
  // ticket) sont dans une annexe, que le noyau nomme.
  has(section(3), 'Quatre cas se lisent dans `procedure-groupe-cas.md` (dossier de ce fichier), seulement quand ils se présentent', 'un ticket qui bute (deux approches ratées, même erreur)', 'une cause réelle hors de la liste du ticket')
  // Le ticket qui bute : la définition d'un essai, le replan écrit et l'avis du consultant avant la troisième approche, la mise de côté.
  has(
    files['procedure-groupe-cas.md'],
    'un essai est une approche de correction, pas un lancement de tests',
    'écrire un replan dans le ticket (les deux essais, ce que chacun a écarté, l\'hypothèse neuve), demander l\'avis du consultant sur ce replan (moment (b) de la règle « Demander l\'avis du consultant »',
    'et tenter une troisième approche qui suit cet avis',
    'le replan écrit, l\'avis du consultant et la troisième approche qui suit cet avis sont cette replanification',
    'sous un titre « Essais », les trois approches et ce que chacune a donné',
    'avec pour raison « bute après trois approches »',
    'continuer les tickets du groupe qui n\'en dépendent pas, sans reprendre celui-là',
    'précise la règle générale « Replanifier après un échec »',
  )
  has(
    files['procedure-groupe-cas.md'],
    'relève d\'abord les réglages du poste qui jouent (`worktree.baseRef`, la version de Claude Code, la confiance du dossier)',
    'Un essai qui lance `claude --bg` se fait de préférence dans un dépôt déjà de confiance',
    'jamais le reste de `~/.claude.json` (ni Read, ni `cat`), qui peut porter des jetons',
  )
  // L'instantané à la main, sans Node, y est aussi : le noyau ne garde que le script, qui ne touche pas à l'index.
  has(
    files['procedure-groupe-cas.md'],
    'Seulement sur un poste sans Node : l\'instantané d\'un ticket sensible se pose à la main, dans l\'index de la session',
    '`git diff --cached --name-only` doit lister les fichiers du ticket et rien d\'autre (sortir d\'abord de l\'index ce qui n\'en est pas)',
    '`git update-ref refs/worktree/flow-board/<id du ticket> <instantané>`',
    '`git update-ref -d refs/worktree/flow-board/<id du ticket> <instantané>`, une fois vérifié à la main que chaque fichier de l\'instantané est amené à cette version par un commit du ticket',
  )
  // La section 2, qui cite l'instantané, est sortie du noyau dans son annexe : les deux restent sans les étapes à la main.
  for (const file of ['procedure-groupe.md', 'procedure-groupe-ticket.md']) assert.ok(!files[file].includes('git write-tree'), `${file} porte encore les étapes à la main de l’instantané`)
  // La commande est celle du texte de lancement (TRUST_COMMAND de catalog.ts), mot pour mot.
  const command = read('hooks/catalog.ts').match(/export const TRUST_COMMAND = `([^`]*)`/)
  assert.ok(command, 'TRUST_COMMAND absent de catalog.ts')
  has(files['procedure-groupe-cas.md'], `par cette commande qui n'affiche que sa valeur (\`python\` sous Windows) : \`${command[1]}\``)
})

test('pas de consultant avant le compte rendu, pour aucun worker', () => {
  has(section(6), 'Pas de consultant avant le compte rendu, pour aucun worker : la session relit elle-même son travail (règle « Relire le diff avant de présenter »)')
  assert.ok(!section(6).includes('worker sur Sonnet, qui le consulte quand même'), 'la section 6 garde l’exception du worker sur Sonnet')
})

test('revue du ticket : la session ne charge pas le skill de revue, que le relecteur unique contredisait', () => {
  has(
    section(2),
    'La session ne charge pas `<revue du ticket>` par l\'outil Skill',
    'le relecteur unique suit le gabarit `prompt-relecteur.md`',
  )
  assert.ok(!section(2).includes('`<revue du ticket>` par l\'outil Skill sur les seuls changements du ticket'), 'le point 4 fait encore charger le skill de revue')
})

test('worker autonome : l’avis du consultant à un seul moment hors auto, avant le premier choix déclaré d’un ticket, plus avant le compte rendu', () => {
  has(
    section(10),
    'Avant le premier choix de conception qu\'elle déclare dans un ticket, elle l\'écrit d\'abord',
    'une fois par ticket',
  )
  assert.ok(!section(10).includes('Avant chaque grand choix'), 'la section 10 garde le moment flou « avant chaque grand choix »')
  // Plus aucun avis avant le compte rendu, ni l'exception du worker sur Sonnet ni l'exemption du worker Fable.
  assert.ok(!section(10).includes('avant son compte rendu'), 'la section 10 parle encore d’un avis avant le compte rendu')
  assert.ok(!section(10).includes('advisor'), 'la section 10 nomme encore l’advisor')
  // Le consultant d'un worker : au réglage de son rôle pour un worker sur Opus ou Fable, celui de son autre rôle passé à l'appel pour un worker sur Sonnet.
  has(
    section(10),
    'Le consultant d\'un worker est le spécialiste `agents:consultant`, au réglage du rôle « Consultant », pour un worker sur Opus comme pour un worker Fable ; un worker sur un autre modèle (Sonnet, Haiku) passe à l\'appel le modèle et l\'effort du rôle « Consultant, depuis une discussion sur Sonnet », que donne la note du réglage',
    'Sa description est « Consultant · décision <id> »',
    '« Consultant indisponible : relu par moi-même. »',
  )
  // En mode auto, un moment de plus : avant de coder chaque décision prise seule, une fois par décision.
  has(
    section(10),
    'Dans une mission en mode auto, elle le demande en plus avant de coder chaque décision qu\'elle prend seule (un changement de conception, une question en zone sensible tranchée seule, un choix couvert par une case d\'autonomie), une fois par décision',
    'ne pas poser la question, écrire sa décision, demander l\'avis du consultant, prendre la recommandation',
  )
})

test('une deuxième question née des correctifs sur un même invariant propose une option qui traite la classe entière', () => {
  has(
    section(2),
    'Quand une deuxième question naît des correctifs sur un même invariant',
    'à côté de l\'option ponctuelle qui bouche ce scénario, une option qui traite la classe entière (par exemple dater l\'événement et le comparer au début de l\'objet)',
  )
})

test('les tests écrits d’avance pour un ticket suivant attendent hors du dossier des tests', () => {
  has(
    section(2),
    'Un test écrit d\'avance pour un ticket suivant attend dans le dossier temporaire de la session (section 3), hors du dossier des tests du projet (`tests/`), jusqu\'au tour de son ticket',
  )
})

// À 6 tickets, la compaction automatique est tombée pendant la rédaction du compte rendu : seul un fichier
// de notes ouvert de lui-même l'a sauvé.
test('un fichier de notes du compte rendu, tenu en route et relu pour rédiger', () => {
  has(section(1), '`notes-compte-rendu.md`', 'dans le dossier temporaire de la session', 'ce que le CHANGELOG devra dire', 'les choix déclarés')
  has(section(6), 'Relire en entier le fichier de notes du compte rendu, `notes-compte-rendu.md`')
})

// La passe « questions sensibles d'abord », faite dans la session, avait fait monter son contexte d'environ 110k.
test('la passe des questions sensibles se confie à un spécialiste en lecture seule', () => {
  has(section(1), 'spécialiste en lecture seule', 'modèle opus, effort high', 'fichier:ligne')
})

// Les décisions prises après le départ d'une branche manquaient à sa copie du fichier : il se lit au clone principal.
test('le fichier de décisions se lit par Read à son chemin absolu dans le clone principal, pour la session et ses relecteurs', () => {
  has(section(2), 'par Read, à son chemin absolu dans le clone principal, que donne le prompt')
  has(template, 'se lit par Read à ce chemin absolu, celui du clone principal quand il y est')
})

// Une session avait envoyé au manager un point d'étape sans question réelle, qui le réveillait pour rien.
test('un worker n’écrit au manager que pour une question dont il attend la réponse, ou son compte rendu', () => {
  has(section(3), "n'écrit au manager que pour une question dont il attend la réponse, ou pour son compte rendu", 'qui réveille le manager pour rien')
})

// Aucun worker de la rétro « Pistes de rétro en groupes » n'avait ouvert l'index du README de flow-board.
test('un index « concept → fichier et fonction » du README se lit d’abord, les gros fichiers par fonction', () => {
  has(section(3), '« Index : concept → fichier et fonction »', 'par fonction')
})

test('les phrases jamais suivies sont retirées', () => {
  for (const old of ['se cochent par l\'outil Edit, sans script', 'sans nouvelles depuis 10 à 15 minutes']) assert.ok(!whole.includes(old), `reste : « ${old} »`)
})

test('la consigne des relecteurs classe l’antérieur qui viole l’invariant, le texte rendu faux, les tests voisins', () => {
  has(
    consigne,
    'sauf un constat sur du code antérieur qui viole l\'invariant du ticket : il est Important et se corrige',
    'dans un groupe « durcissement », le code qu\'il vise n\'est pas antérieur au lot',
    'une description, un commentaire ou un texte de documentation que le diff rend faux est Important',
    'l\'absence dans le fichier de décisions d\'un choix pris en session n\'est pas un constat',
    'la revue d\'un ticket cherche aussi les tests voisins qui lisent le même observable',
  )
})

// Une passe « bogues » avait classé Mineur une exception levée sur une entrée qui passait avant,
// faute de violer l'invariant ; seule la revue du groupe l'avait rattrapée.
test('la consigne des relecteurs rend Important une régression, et les pistes l’exceptent', () => {
  has(
    consigne,
    'une régression introduite par le diff (une entrée qui passait avant lui et qui maintenant lève, change de résultat ou est refusée) est Important, que le ticket ait un invariant ou non',
  )
  has(section(2), 'sauf une régression introduite par le diff (section 7), Important, qui se corrige', 'sous « Pistes », sauf une régression, un critère manqué sans signal ou un tel défaut dans une zone de sécurité, qui se corrige')
  has(section(6), 'hors régressions, critères manqués sans signal et, revue de sécurité désactivée, défauts dans une des zones de sa liste, corrigés')
})

// Un groupe avait rangé sous « Pistes » un constat qui rendait une fonction muette (le comportement promis
// ne se produisait pas, sans aucun signal), faute de violer l'invariant ; le manager avait dû le renvoyer.
test('un critère manqué sans signal est Important et se corrige, la revue du groupe comprise', () => {
  has(
    consigne,
    'un constat sur le code du lot qui fait manquer un critère du ticket sans signal (le comportement promis ne se produit pas, et rien ne le dit) est Important de même, que le ticket ait un invariant ou non',
  )
  has(
    section(2),
    'ou un constat sur le code du lot qui fait manquer un critère du ticket sans signal (le comportement promis ne se produit pas, et rien ne le dit), Important, qui se corrige',
  )
  has(section(4), 'la revue du groupe le corrige dans le groupe, même s\'il ne viole aucun invariant, au lieu de le ranger sous les pistes')
})

test('le gabarit du prompt du relecteur unique existe et dit de ne pas invoquer le skill', () => {
  const prompt = read('reference/prompt-relecteur.md')
  has(
    prompt,
    'N\'invoque pas le skill `/mattpocock-skills:code-review` et ne lance aucun spécialiste : fais toi-même les deux axes',
    '`<chemin du fichier de consignes>`',
    '**Axe Standards**',
    '**Axe Spec**',
    'les Mineurs en un compte par axe, sans détail',
  )
  has(read('README.md'), '├── reference/prompt-relecteur.md')
})

// Des phrases de la procédure faisaient échouer un appel à chaque worker (Write à la racine de CLAUDE_JOB_DIR,
// l'outil Grep absent, --chemins en une chaîne à espaces, la confirmation que /tdd demande) ou relancer la
// suite complète à chaque commit et après une fusion dont le hook avait passé.
test('la procédure ne coûte plus d’appel refusé et dit quand lancer la suite complète', () => {
  has(section(2), 'son titre se trouve par Read de proche en proche, ou, dans un dépôt qui a `scripts/show.py`, par `python3 scripts/show.py --liste <chemin absolu> "## "`')
  assert.ok(!section(2).includes('par l\'outil Grep, motif'), 'le point 1 dépend encore de l’outil Grep')
  // Le worker A avait commité ses correctifs (pre-commit complet) puis relancé la suite : elle avait tourné deux fois.
  assert.ok(section(4).indexOf('lancer la suite complète, une fois') < section(4).indexOf('puis commiter les correctifs'), 'la suite complète avant le commit des correctifs')
  assert.ok(!section(4).includes('relancer les contrôles et les commiter. La suite complète tourne alors'), 'reste l’ordre « commiter, puis la suite »')
  has(section(2), '`--chemins <c> --chemins <c>…` (une option par chemin de la mission)', '`--faits <t> --faits <t>…` (une option par ticket déjà fait du groupe')
  has(section(2), 'dans un worker, la couture de test que fixe le ticket (ses critères, les tests qu\'il nomme) vaut la confirmation que `<tdd>` demande à la personne')
  has(section(4), 'lancer la suite complète, une fois (dans le dépôt de flow-board', 'puis commiter les correctifs', 'une fusion dont le hook `pre-merge-commit` a passé ne la fait pas relancer', 'une fusion dont le hook peut la relancer part d\'emblée en arrière-plan, sous surveillance (outil Monitor)')
  // La file d'attente des suites complètes : une fusion peut attendre son tour au-delà du délai de l'outil Bash, et
  // « pas de tour en 60 min » est une attente, relancée une fois par le worker lui-même.
  has(section(4), 'Devant « pas de tour en 60 min » (la file d\'attente des suites complètes, à cette suite comme à une fusion), relancer de soi-même, une fois, sans question ni échec du ticket (une fusion refusée se défait d\'abord par `git merge --abort`)', 'au second refus, le dire au manager')
  has(read('reference/procedure-groupe-fin.md'), '`git merge --no-edit <branche de travail>`, lancé d\'emblée en arrière-plan, sous surveillance (outil Monitor)', 'devant « pas de tour en 60 min », relancer la fusion de soi-même (`git merge --abort`, puis `git merge --no-edit <branche de travail>`, de nouveau en arrière-plan sous Monitor), une fois, sans question ni échec du ticket, et au second refus le dire au manager')
  assert.ok(!read('reference/procedure-groupe-fin.md').includes('600000'), 'la procédure de fin nomme encore le délai de 600000 de l’outil Bash')
  has(section(6), 'de son worktree ou de son dossier de job `CLAUDE_JOB_DIR`, son sous-dossier `tmp` compris (pas un autre)')
  has(section(1), 'elle est due dès que le groupe compte au moins deux tickets très sensibles')
  has(section(10), 'Une recommandation prise en partie (un filtre sur deux, par exemple) se déclare dans `{"decided": …}` avec la partie laissée et sa raison, jamais comme « plus prudente » sans dire ce qui manque')
})

// L'axe Spec ne lisait que les critères cochés, et une docstring fausse avait été jugée conforme : les deux
// variantes du gabarit (deux axes, axe Spec seul) portent chacune ces vérifications.
test('l’axe Spec des deux variantes vérifie « What to build » et confronte les textes touchés au code', () => {
  const prompt = read('reference/prompt-relecteur.md')
  for (const part of [
    'Chaque point numéroté et chaque phrase de comportement de « What to build » se vérifient aussi, pas seulement les critères cochés.',
    'Chaque phrase de docstring, de commentaire ou de message que le diff touche se confronte aux branches du code qu\'elle décrit',
    'Pour un défaut, nomme aussi les autres endroits où tu vois le même motif (« même défaut dans X »)',
  ]) assert.equal(prompt.split(part).length - 1, 2, `pas dans les deux variantes : « ${part} »`)
})

// Chaque rapport de relecteur entrait en entier dans le contexte de la session : les deux variantes écrivent
// les constats dans un fichier du dossier du relecteur, et la réponse n'en porte que le chemin et le compte.
test('le relecteur d’un ticket écrit ses constats dans un fichier et n’en rend que le chemin et le compte, dans les deux variantes', () => {
  const prompt = read('reference/prompt-relecteur.md')
  const cut = prompt.indexOf('## Variante « axe Spec seul »')
  assert.ok(cut > 0)
  const variants = { 'deux axes': prompt.slice(0, cut), 'axe Spec seul': prompt.slice(cut) }
  for (const [name, text] of Object.entries(variants)) {
    for (const part of [
      'Rapport, dans un fichier : écris tes constats dans `<dossier du relecteur>/constats.md` (par l\'outil Write)',
      'un constat par titre `### `, chacun avec sa gravité (Important, ou Antérieur et sa gravité haute, moyenne ou basse), son fichier et sa déclaration, ce qui est attendu et ce qui est fait (son scénario : ce qui casse, pour quelle entrée), et les autres endroits du même motif',
      'Ta réponse ne porte que le chemin de ce fichier, le compte des constats par gravité',
      'vont dans `<dossier du relecteur>`, ton fichier de constats compris (le repli d\'une écriture refusée, plus bas, vaut aussi pour lui)',
      'Sans dossier du relecteur dans ce prompt, ou sans aucun dossier où écrire, rends ton rapport dans ta réponse',
    ]) assert.ok(text.includes(part), `${name} : « ${part} » manque`)
  }
  assert.ok(variants['deux axes'].includes('le compte des constats par gravité et par axe (Importants, Antérieurs, Mineurs)'))
  has(
    section(2),
    'écrit ses constats dans `constats.md` de son dossier, celui que crée `consignes.mjs --relecteur` (point 7)',
    'la session lit ce fichier constat par constat',
    'corrige ou écarte chacun, et le laisse dans le dossier du relecteur jusqu\'à la fin du groupe',
    'un relecteur qui ne rend ni chemin ni compte se relance une fois, comme un relecteur en échec',
  )
})

// Un constat sur un chemin qui écrit une donnée gardée ne nommait que l'écrivain relu : l'axe Spec d'un ticket
// sensible (variante « axe Spec seul ») liste tous les écrivains du champ, recherche citée.
test('l’axe Spec seul d’un ticket sensible liste tous les écrivains d’une donnée gardée', () => {
  const prompt = read('reference/prompt-relecteur.md')
  const variant = prompt.slice(prompt.indexOf('## Variante « axe Spec seul »'))
  const part = 'Pour chaque constat sur un chemin qui écrit une donnée gardée, donne la liste de tous les écrivains de ce champ, par une recherche citée (la commande et son résultat), et lesquels portent le même défaut.'
  assert.ok(variant.includes(part), 'la variante Spec seul ne demande pas la liste des écrivains')
})

// L'axe Spec ne demandait que la phrase citée, et le rapport le fichier et la déclaration : seul l'axe Standards
// demandait la ligne.
test('l’axe Spec demande le fichier et la ligne de chaque constat, dans le gabarit à deux axes comme dans sa variante', () => {
  const prompt = read('reference/prompt-relecteur.md')
  const start = prompt.indexOf('## Variante « axe Spec seul »')
  for (const text of [prompt.slice(0, start), prompt.slice(start)]) {
    const axis = text.split('\n').filter(line => line.startsWith('**Axe Spec**'))
    assert.equal(axis.length, 1)
    assert.ok(axis[0].includes('Pour chaque constat : le fichier et la ligne, et la phrase du ticket ou de la spec citée : (a)'), 'fichier et ligne non demandés')
  }
})

test('un worker ne demande jamais d’envoyer "sensitive" lui-même : il corrige la ligne et prévient', () => {
  // L'outil ne relaie pas "tickets" depuis un worker : aucun point de la section 2 ne doit lui faire envoyer "sensitive".
  assert.ok(!section(2).includes('(`"sensitive"` à l\'outil flow)'), 'le point 5 fait encore envoyer "sensitive" par le worker')
  assert.ok(!/se corrige \(`"sensitive"`/.test(section(2)))
})

test('un ticket reclassé par un worker : la description de l’outil fait renvoyer "sensitive" par le manager', () => {
  // L'outil ne relaie pas "tickets" depuis un worker : au retour du groupe, le manager renvoie le ticket.
  assert.ok(toolSchema.includes('and resend with "sensitive": true each ticket its report reclassified (a worker cannot send it)'))
})

// Un rôle réglé autrement laissait la procédure nommer l'ancienne valeur : une revue s'y dit par son rôle.
test('aucun fichier que suit une revue ne nomme son modèle ni son effort', () => {
  const texts = { 'section 2': section(2), 'section 4': section(4), 'section 5': section(5), 'section 9': section(9), méthode: read('reference/revue-securite.md'), gabarit: read('reference/prompt-relecteur.md') }
  for (const [where, text] of Object.entries(texts)) {
    // « Opus » n'y reste que pour une session, un ticket ou un autre rôle ; un réglage de revue s'écrivait sous ces formes.
    assert.deepEqual([where, text.match(/mod[èe]le opus|effort (?:low|medium|high|xhigh)|en (?:effort )?`?x?high`?|passe high|`x?high`|relecteur Opus|model: "|\/code-review x?high/g)], [where, null])
  }
})

// Rétro de la mission « Coordinateur de parcours » : les passes « bogues » rendaient exactement 15 constats en xhigh et
// 10 en high, le plafond de /code-review quelle que soit la taille du diff.
test('la passe « bogues » passe --max-findings all, avec ou sans git', () => {
  has(section(2), 'sans `--max-findings all`, elle s\'arrête, avec la table de recettes par défaut, à un nombre fixe de constats selon le niveau, quelle que soit la taille du diff')
  has(section(9), 'la passe « bogues » prend pour arguments « <niveau> --max-findings all consignes : <chemin> », sans plage')
  has(template, 'lancée avec `--max-findings all`, elle range ses constats par gravité, les bogues d\'abord')
})

// Une /code-review lancée pendant qu'une autre tournait avait retenu le fil d'un worker 11 minutes et demie ; un essai
// (deux fois sur deux) a montré que la seconde passe au premier plan.
test('une /code-review ne se lance qu’une fois la précédente revenue', () => {
  has(section(2), 'Une `/code-review` ne se lance qu\'une fois la précédente revenue (sa notification reçue) : lancée pendant qu\'une autre tourne, elle passe au premier plan et retient la session jusqu\'à sa fin')
  has(section(2), 'quand deux passes doivent tourner en même temps, la seconde se confie à un spécialiste relecteur (outil Agent, au modèle et à l\'effort du même rôle, passés explicitement), qui la lance lui-même')
})

// Un tour de revue était parti sur un instantané déjà périmé, que les contrôles avaient fait reprendre ;
// un correctif de relecteur avait été appliqué en partie, sans le dire.
test('la revue et l’instantané partent sur des contrôles verts ; un correctif proposé s’applique en entier, ou l’écart se dit', () => {
  has(
    section(2),
    'La revue du ticket (point 4) et l\'instantané d\'un ticket sensible (point 6) ne partent qu\'une fois verts les contrôles du ticket',
    '`scripts/check.sh --quick` ou `--test` sur ses fichiers de test) et, pour un ticket commité avant sa revue, le pre-commit',
    'avant le commit d\'un ticket, ses seuls tests ciblés, sans relancer à la main ce que le pre-commit lance déjà ; la suite complète tourne une fois, à la fin du groupe : après les correctifs de la revue du groupe quand elle tourne (section 4), sinon après le dernier ticket',
    'Un correctif fait après l\'instantané (un contrôle devenu rouge) repose l\'instantané avant la revue',
  )
  has(
    section(4),
    'Un correctif qu\'un relecteur propose (revue du groupe sans `--fix`, faille de la revue de sécurité, constat Important d\'une revue de ticket) s\'applique en entier',
    'elle dit l\'écart (ce qu\'elle laisse et pourquoi) dans `{"decided": …}` du même appel que son envoi `"review"`',
    'et dans son compte rendu ; pour une faille de la revue de sécurité, section 5',
  )
  has(section(5), 'la session applique ces correctifs, chacun en entier (une faille corrigée en partie ne compte pas dans `"fixed"` : ce qu\'elle laisse et pourquoi part en question au manager')
})

// Un compte rendu perdu : son seul exemplaire était dans le dossier de job de la session, que claude rm a supprimé.
test('section 11 : la fermeture ne lance jamais claude rm tant que le relais n’a pas le compte rendu', () => {
  has(section(11), 'la fermeture d\'un groupe ne lance jamais `claude rm` sur une session dont le compte rendu n\'est pas au relais')
  has(section(11), 'une fois le compte rendu au relais, la fermeture se repropose et la suivante lance `claude rm`')
})

test('section 2, point 8 : fixed compte les constats corrigés par un commit, et une revue renvoyée telle quelle n’est pas recomptée', () => {
  has(section(2), '`fixed` : les constats corrigés par un commit, pas ceux seulement notés ou documentés')
  has(section(2), 'la même (mêmes comptes, le même ticket ou aucun) renvoyée sans qu\'un ticket ait changé de statut ni qu\'une revue (`/code-review` de Claude Code) ait été lancée depuis n\'est pas recomptée, et la réponse dit « revue déjà reçue : non recomptée »')
  has(section(2), 'La revue d\'un ticket (sa passe « bogues » comprise) nomme ce ticket, `"ticket": "<id du ticket>"`')
})

// Rétro « Économie d'usage » : chaque worker relisait les 58 Ko de la procédure au départ et après chaque
// compaction, dont une bonne part ne le concerne qu'à un moment précis ou jamais. Le noyau garde les
// sections 1, 3, 7 et 8 (la section 2, la plus lourde, est sortie à son tour) ; une ligne nomme, à la place
// de chaque section déplacée, son annexe.
test('le noyau garde les sections 1, 3, 7 et 8, et une ligne par section déplacée, avec son fichier et quand la lire', () => {
  assert.deepEqual(titlesOf(procedure), [
    '1. Avant le premier ticket',
    '2. Chaque ticket, un par un et dans l\'ordre (annexe)',
    '3. Règles de travail',
    '7. La consigne des relecteurs',
    '8. Le fichier des choix déjà déclarés',
    '9. Sans git (annexe)',
    '10. Worker autonome (annexe)',
    '11. Pour le manager : effort des workers, après leur compte rendu (annexe)',
  ])
  has(procedure, 'Ce fichier est le noyau de la procédure : il porte les sections 1, 3, 7 et 8.', 'la section 2 (chaque ticket) dans `procedure-groupe-ticket.md`')
  has(procedure, '## 2. Chaque ticket, un par un et dans l\'ordre (annexe)\n\nÀ lire avant le premier ticket, et à chaque ticket quand le contexte ne la porte plus (après une compaction, par exemple), dans `procedure-groupe-ticket.md`')
  has(procedure, '## 4 à 6. Revue du groupe, revue de sécurité, compte rendu\n\nÀ lire quand le dernier ticket du groupe est commité et relu, dans `procedure-groupe-fin.md`')
  has(procedure, '## 9. Sans git (annexe)\n\nÀ lire seulement quand le prompt dit que le dossier de travail n\'a pas de git, dans `procedure-groupe-sans-git.md`')
  has(procedure, '## 10. Worker autonome (annexe)\n\nÀ lire seulement quand le prompt dit que la session est un worker autonome, dans `procedure-groupe-autonome.md`')
  has(procedure, 'avant de lancer un worker ou d\'appliquer un correctif après son compte rendu, dans `effort-workers.md`')
  // Le noyau dit lui-même ce qu'un worker relit après une compaction : l'aide-mémoire, pas lui.
  has(procedure, 'Après une compaction, relire l\'aide-mémoire `procedure-groupe-reprise.md` (même dossier) au lieu de ce noyau, puis ce qu\'il renvoie à lire, et `procedure-groupe-fin.md` quand le dernier ticket est commité ; un rapport de relecteur reçu ou attendu avant la compaction se relit par `node <dossier de flow-board>/scripts/rapports-specialistes.mjs <transcript de la session> --prefixe "<nom du relecteur>"`')
  has(procedure, 'et par la même commande sur le fichier d\'origine quand le transcript commence par une compaction (il en continue un autre), jamais en fouillant le transcript à la main ; sans nom sûr (une passe « bogues », que `/code-review` de Claude Code nomme elle-même), la même commande sans `--prefixe` les liste tous.')
  // Plus de section déplacée dans le noyau, et chaque annexe ne porte que les siennes.
  for (const [n, file] of Object.entries(FILE_OF)) {
    for (const other of Object.keys(files)) {
      const isThere = titlesOf(files[other]).some(t => t.startsWith(`${n}. `) && !t.endsWith(' (annexe)'))
      assert.equal(isThere, other === file, `section ${n} : attendue dans ${file} seulement, trouvée ou absente dans ${other}`)
    }
  }
})

// La taille mesurée au découpage (08/11/2026) : le noyau décidé pesait environ 66 % de la procédure d'avant
// (58 Ko), sous 40 000 octets ; il en avait atteint 39 822 quand la section 2 (environ 22 400) est sortie
// dans son annexe. Les plafonds gardent la procédure courte : une section ajoutée qui ne sert qu'à un
// moment va dans une annexe.
test('le noyau reste sous 20 000 octets et l’annexe de la section 2 sous 25 000, les annexes portant le reste', () => {
  const bytes = Buffer.byteLength(procedure, 'utf8')
  assert.ok(bytes < 20_000, `noyau : ${bytes} octets`)
  const ticket = Buffer.byteLength(files['procedure-groupe-ticket.md'], 'utf8')
  assert.ok(ticket <= 25_000, `annexe de la section 2 : ${ticket} octets`)
  for (const annex of ANNEXES) has(files[annex], 'Annexe du noyau `procedure-groupe.md` (dans le dossier de ce fichier)')
})

// Après une compaction, un worker relisait le noyau entier (près de 40 Ko) : un aide-mémoire court le
// remplace, qui dit où il en est, les commandes, ce qu'il faut redéposer et où lire la suite, sans règle à lui.
test('l’aide-mémoire de reprise : 3 000 octets au plus, chaque ligne de liste renvoie à la section qui la porte', () => {
  const bytes = Buffer.byteLength(reprise, 'utf8')
  assert.ok(bytes <= 3_000, `aide-mémoire : ${bytes} octets`)
  has(reprise, 'Aide-mémoire du noyau `procedure-groupe.md` (dans le dossier de ce fichier), à relire après une compaction au lieu du noyau. Il n\'ajoute aucune règle : chaque ligne renvoie à la section qui la porte.')
  for (const title of ['## Retrouver son étape', '## Les commandes de chaque ticket', '## Redéposer ou relire', '## Où lire la suite']) has(reprise, title)
  for (const line of reprise.split('\n').filter(l => l.startsWith('- '))) {
    assert.match(line, /section \d|sections \d|tête du noyau|`procedure-groupe-[a-z-]+\.md`/, `ligne sans renvoi : « ${line} »`)
  }
  // La commande d'un rapport de relecteur est celle du noyau, à l'identique.
  const command = '`node <dossier de flow-board>/scripts/rapports-specialistes.mjs <transcript de la session> --prefixe "<nom du relecteur>"`'
  has(procedure, command)
  has(reprise, command)
  // Le fichier de notes s'ouvre sur une table ticket → chemin (section 1), et la tête du noyau dit comment lire la spec et les décisions.
  has(section(1), 'qui commence par une table ticket → chemin (le fichier de chaque ticket du groupe)')
  has(procedure, 'La spec et le fichier de décisions se lisent par leurs titres (`grep -n \'^## \'`', 'puis par plages (Read avec `offset` et `limit`), jamais par un `cat` de plusieurs fichiers')
})

// Les groupes B, C, D, E et G avaient perdu des tours sur l'outil Grep absent d'un worker ou sur une forme
// de commande que le garde-fou refuse sans que la procédure la nomme.
test('section 3 : l’outil Grep peut manquer, et toutes les formes que le garde-fou refuse, avec leur remplacement', () => {
  const s = section(3)
  has(s, 'L\'outil Grep peut manquer : grep par Bash sur un fichier nommé, ou `scripts/show.py --liste` quand le projet l\'a')
  has(
    s,
    'Toutes les formes refusées : une boucle',
    'un calcul `$((…))`',
    'où paraît le mot git',
    'un heredoc ou un `sed` dont le texte cite git',
    '(`python3 -c`)',
    '`env -u`',
    'un `sed -i` sur une variable',
    '`git -C` vers un autre dossier',
    // Le worker A avait vu refuser `git commit … > log 2>&1` sans que la liste le nomme.
    'une commande git dont la sortie est redirigée vers un fichier (`git commit … > log 2>&1`), qui passe sans la redirection, sa sortie se lisant dans le résultat de l\'outil',
    'Le remplacement est le même pour toutes les autres : écrire le texte, le programme ou la suite de commandes dans un fichier par l\'outil Write',
    'puis lancer ce script par une commande simple',
  )
})

test('le geste de fin, entre les sections 5 et 6 : la branche de travail entre dans celle du groupe, le manager n’a plus qu’une avance rapide', () => {
  const fin = files['procedure-groupe-fin.md']
  const at = fin.indexOf('## Geste de fin, entre les sections 5 et 6')
  // Placé après la revue de sécurité et avant le compte rendu.
  assert.ok(at > fin.indexOf('## 5. Revue de sécurité') && at < fin.indexOf('## 6. Compte rendu'))
  const gesture = fin.slice(at, fin.indexOf('## 6. Compte rendu'))
  has(
    gesture,
    // Le manager : une seule fusion, en avance rapide, refusée si la branche de travail a encore bougé.
    'le manager n\'a plus ensuite qu\'une fusion en avance rapide (`git merge --ff-only <branche du groupe>`, dans le clone principal), refusée si la branche de travail a encore bougé',
    // Les trois cas : rien à amener, une fusion (suite passée sur l'arbre fusionné), une branche de travail réécrite (rebase).
    '`git merge-base --is-ancestor <branche de travail> HEAD` rend 0) : rien à amener',
    '`git merge --no-edit <branche de travail>`',
    'Puis la suite complète, une fois, sur l\'arbre fusionné',
    'une fusion amènerait deux fois les mêmes changements, sous d\'autres hashes',
    '`git rebase --onto <branche de travail> <base>`',
    // La fermeture veut l'arbre de chaque instantané de revue dans un commit de la branche de travail : pas de rebase tant qu'il en reste un.
    'seulement quand aucun instantané de revue ne reste (`git for-each-ref refs/worktree/flow-board/` ne rend rien',
    'vérifier que `git diff <branche de travail>...HEAD` ne montre que le travail du groupe',
    'Le compte rendu (section 6) dit le commit de la branche de travail amené',
  )
  // Le compte rendu le dit, et l'ancienne fusion du manager n'est plus nulle part dans la procédure.
  has(section(6), 'le commit de la branche de travail que le geste de fin y a amené')
  assert.ok(!whole.includes('--no-ff'))
})

test('en auto, un worker commite avec sa recommandation d’expérience et regroupe ses questions ; le manager les fond', () => {
  has(
    section(10),
    'En attendant la réponse, la session code sa recommandation de façon réversible (qu\'elle se change facilement) et commite le ticket : seul ce que la question bloque attend',
    'Elle regroupe ses questions d\'expérience en un seul message au manager, en fin de ticket, ou dans son compte rendu quand elles ne bloquent rien, chacune avec ses options, la recommandée en tête, et ce qui est déjà codé',
  )
  assert.ok(!section(10).includes('pour un choix d\'expérience, elle code sa recommandation'), 'la phrase est encore dans la puce des choix sensibles')
  has(section(3), '(section 10, sauf un choix d\'expérience : fixer ou affaiblir un invariant')
  has(
    section(11),
    'Avant de déclarer une question, il la fond avec une question déjà ouverte sur le même élément (le même id et sa cible, renvoyés par `waiting` avec son texte complété',
    'pose en une fois celles d\'un même message, et ne me pose que les nouvelles, sans relister les autres, que le tableau de bord porte',
    'un message qui dit que d\'autres questions attendent les redonne toutes, entières (règle « Style de communication »)',
    'le message qui la suit redonne les N questions (bloc « mode auto » de la consigne flow-board)',
  )
})

test('un worker renvoyé appliquer des correctifs amène la branche de travail ; les critères de la tâche de jugement sont une liste sous un titre stable', () => {
  has(
    section(11),
    'Un message qui renvoie un worker appliquer des correctifs après un commit du manager sur la branche de travail lui dit l\'ordre : commiter d\'abord ses changements dans la branche du groupe, puis amener la branche de travail dans celle du groupe par son geste de fin (le « Geste de fin » de `procedure-groupe-fin.md`, avec ses règles : délai long, rebase d\'une branche réécrite, avance rapide)',
    'avec des changements non commités, le worker ne doit ni les remettre à `HEAD` (il les perdrait) ni les mettre de côté',
    'Message type : « Commite d\'abord tes changements dans la branche du groupe, puis fais ton geste de fin : il amène la branche de travail dans la tienne. »',
    'est sous « Critères de la tâche de jugement », à la fin de cette section',
    '\n### Critères de la tâche de jugement\n',
    '- **Jugement sur un existant** :\n',
    '- **Objectif ouvert** : le but sans le chemin, et un résultat qui ne se vérifie pas tout de suite :\n',
    '- « Jugement : oui (jugement sur un existant) » ;\n- « Jugement : oui (objectif ouvert) » ;\n- « Jugement : non ».',
  )
  // La puce d'origine ne porte plus les critères en prose.
  assert.ok(!section(11).includes('pas de produire le changement : un *jugement sur un existant*'), 'les critères sont encore en prose')
})

test('les accords d’un renommage vivent dans l’annexe des cas, le noyau y renvoie', () => {
  has(section(2), 'Un ticket qui renomme du vocabulaire relève avant sa revue les accords restés à l\'ancien nom (`procedure-groupe-cas.md`).')
  has(files['procedure-groupe-cas.md'], '## Suite du point 3 de la section 2 : les accords d\'un renommage', '`python3 scripts/accords.py <ancien:gn>=<nouveau:gn>... -- <fichiers du ticket>`')
  // Le point 3 de la section 2 est sorti du noyau dans son annexe : ni l'un ni l'autre ne porte la commande.
  for (const file of ['procedure-groupe.md', 'procedure-groupe-ticket.md']) assert.ok(!files[file].includes('scripts/accords.py'), `la commande des accords est encore dans ${file}`)
})

test('fin d’un groupe : un instantané que --clean refuse encore devient une question du compte rendu ; deux formes de commande dites', () => {
  has(
    section(6),
    'Avant de le déposer, lancer `git for-each-ref refs/worktree/flow-board/`, seule dans son appel ; pour chaque instantané de revue qui reste (`refs/worktree/flow-board/<id du ticket>`), relancer `node <dossier de flow-board>/scripts/snapshot.mjs --clean <id du ticket>` (point 6 de la section 2 ; sans Node, la vérification à la main de `procedure-groupe-cas.md`)',
    'un refus qui nomme un changement encore non commité de ses fichiers dit que le ticket n\'est pas fini : il suit le point 6 de la section 2 (instantané reposé, puis le commit), pas une question',
    'pour chacun que `--clean` refuse encore, écrire dans les questions du compte rendu une question explicite : « retirer l\'instantané <id du ticket> ? », sans retour, avec le refus recopié (les fichiers qu\'il nomme, s\'il en nomme), que le manager me pose avec les autres (en mode auto, une question bloquante, jamais un choix déclaré : une suppression sans retour me revient toujours)',
    'La session ne supprime jamais la référence elle-même, hors de `--clean` et, sans Node, de la vérification à la main qui en tient lieu',
  )
  assert.ok(!section(6).includes('se règle d\'abord par ce commit'), 'un commit hors de la procédure du ticket au moment du compte rendu')
  has(files['procedure-groupe-fin.md'], 's\'il en reste un, relancer d\'abord `--clean` sur chacun, comme à la section 6 ; s\'il en reste encore, ne rebase pas')
  has(section(10), 'Pour un choix d\'expérience, ce regroupement l\'emporte sur les « tout de suite » de la section 3')
  assert.ok(section(6).indexOf('git for-each-ref refs/worktree/flow-board/') < section(6).indexOf('Le déposer en entier par l\'outil flow'), 'l\'étape des instantanés doit venir avant le dépôt')
  has(section(2), 'et la référence reste (question du compte rendu : section 6)')
  has(files['procedure-groupe-fin.md'], 'les deux `git merge-base --is-ancestor` ci-dessous comprises : leur code se lit dans le résultat de l\'outil (« Exit code 1 » quand elle rend 1, rien quand elle rend 0), sans rien y ajouter')
  has(section(3), 'un programme Python assemblé dans la commande (`python3 -c`) ou lu sur l\'entrée standard (`python3 - <<\'X\'`)')
})

// Des réveils pour rien : le manager relayait à l'utilisateur les points d'étape d'un worker et répétait une
// question déjà au tableau de bord, et un worker finissait des tours sans jalon ; un correctif du manager
// après la fusion d'un groupe partait sans relecture ; une écriture refusée, le dossier partagé avec un
// worker, avait été oubliée jusqu'à la relance de l'utilisateur.
test('réveils, correctif du manager et écriture refusée : le worker ne finit un tour qu’à un jalon, le manager ne relaie rien que le tableau de bord porte', () => {
  const s3 = section(3)
  has(s3, "- Un worker ne finit un tour qu'à un jalon : une question dont il attend la réponse, un ticket commité, la fin du groupe")
  // Une phrase à part, hors de la puce « Un worker n'écoute que son manager », qui reste telle quelle.
  const manager = s3.split('\n').find(l => l.startsWith("- Un worker n'écoute que son manager"))
  assert.ok(manager, 'la puce « Un worker n’écoute que son manager » a disparu')
  assert.ok(!manager.includes('jalon'), 'le jalon est entré dans la puce du manager')
  const s11 = section(11)
  has(s11, "Le manager ne me relaie pas un point d'étape d'un worker et ne me répète pas une question en attente, que le tableau de bord porte : pour ce qui vient d'un worker, il ne m'écrit que pour une question nouvelle, le retour d'un groupe ou la fin")
  has(s11, "Un correctif de code que le manager fait lui-même après la fusion d'un groupe suit la procédure du ticket (contrôles, revue, passe « bogues » s'il touche une zone sensible, commit à part)")
  has(s11, "une écriture que l'outil refuse parce que le dossier est partagé avec une autre session (un worker qui y travaille encore) est notée aussitôt, dans le plan, ou dans `waiting` seulement quand elle attend une réponse de moi", 'et refaite après la fermeture du groupe')
  has(s3, "l'attente de la notification d'un relecteur ou d'une commande en arrière-plan lancée avec son délai, qui le relance")
})
