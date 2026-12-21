// Les consignes recopiées sur plusieurs surfaces disent la même chose : la règle d'effort d'une
// session de groupe (xhigh) et la relecture du fond et de la forme vivent chacune dans la règle des
// lots, le README, les textes du mod et, selon le cas, la procédure ou la règle des revues ; 4 des
// 5 constats importants d'une revue de groupe étaient des copies qui divergeaient. Chaque surface
// porte les mots-clés de chaque consigne qu'elle recopie. Un test Node (node --test, lancé par
// scripts/check.sh) : il lit les sources, et les règles communes du dépôt quand elles sont là.

import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { REGISTER_PARTS } from './sources.mjs'

const at = file => new URL(`../${file}`, import.meta.url)
const read = file => readFileSync(at(file), 'utf8')
/** Une règle commune, à la racine du dépôt ; null hors du dépôt (plugin installé seul). */
const repoFile = file => (existsSync(at(`../../${file}`)) ? read(`../../${file}`) : null)

const SURFACES = {
  'config/rules/flow-board.md': repoFile('config/rules/flow-board.md'),
  'config/rules/general.md': repoFile('config/rules/general.md'),
  'config/rules/asana-board.md': repoFile('config/rules/asana-board.md'),
  'GLOSSARY.md': repoFile('GLOSSARY.md'),
  'config/reference/revues.md': repoFile('config/reference/revues.md'),
  'config/rules/agents.md': repoFile('config/rules/agents.md'),
  'reference/procedure-groupe.md': read('reference/procedure-groupe.md'),
  'reference/procedure-groupe-ticket.md': read('reference/procedure-groupe-ticket.md'),
  'reference/procedure-groupe-fin.md': read('reference/procedure-groupe-fin.md'),
  'reference/procedure-groupe-sans-git.md': read('reference/procedure-groupe-sans-git.md'),
  'reference/procedure-groupe-autonome.md': read('reference/procedure-groupe-autonome.md'),
  'reference/procedure-groupe-cas.md': read('reference/procedure-groupe-cas.md'),
  'reference/effort-workers.md': read('reference/effort-workers.md'),
  // La procédure entière (noyau et annexes), pour une consigne dont les mots-clés se partagent entre eux.
  'reference/procedure-groupe*.md': ['procedure-groupe.md', 'procedure-groupe-ticket.md', 'procedure-groupe-fin.md', 'procedure-groupe-cas.md', 'procedure-groupe-sans-git.md', 'procedure-groupe-autonome.md', 'effort-workers.md'].map(f => read(`reference/${f}`)).join('\n'),
  'reference/revue-securite.md': read('reference/revue-securite.md'),
  'reference/consignes-revue.md': read('reference/consignes-revue.md'),
  'reference/prompt-relecteur.md': read('reference/prompt-relecteur.md'),
  'reference/relecture-fond-forme.md': read('reference/relecture-fond-forme.md'),
  'agents/researcher.md': repoFile('plugins/agents/agents/researcher.md'),
  'agents/explorer.md': repoFile('plugins/agents/agents/explorer.md'),
  'agents/consultant.md': repoFile('plugins/agents/agents/consultant.md'),
  'agents/README.md': repoFile('plugins/agents/README.md'),
  'README.md': read('README.md'),
  // Avec les consignes qui en sont sorties (`decoupage.ts`, `auto-consignes.ts`, la demande de lancement de `launch.ts`) et les modules de sa découpe par domaine, lues comme une seule surface.
  'hooks/register.tsx': ['hooks/register.tsx', 'hooks/decoupage.ts', 'hooks/auto-consignes.ts', 'hooks/launch.ts', ...REGISTER_PARTS].map(read).join('\n'),
  // La description et le schéma de l'outil `flow`, sortis de register.tsx.
  'hooks/tool-schema.ts': read('hooks/tool-schema.ts'),
  'hooks/catalog.ts': read('hooks/catalog.ts'),
  'hooks/registry.ts': read('hooks/registry.ts'),
  'hooks/coo.ts': read('hooks/coo.ts'),
  'hooks/compaction.ts': read('hooks/compaction.ts'),
  'hooks/effort.ts': read('hooks/effort.ts'),
  'hooks/view.tsx': read('hooks/view.tsx'),
  'hooks/model.ts': read('hooks/model.ts'),
  'hooks/link.ts': read('hooks/link.ts'),
  'skills/compte-rendu/SKILL.md': read('skills/compte-rendu/SKILL.md'),
  'skills/coo/SKILL.md': read('skills/coo/SKILL.md'),
  'commands/flow.md': read('commands/flow.md'),
  'to-spec/SKILL.md': repoFile('plugins/mattpocock-skills/skills/engineering/to-spec/SKILL.md'),
  'to-tickets/SKILL.md': repoFile('plugins/mattpocock-skills/skills/engineering/to-tickets/SKILL.md'),
  'implement/SKILL.md': repoFile('plugins/mattpocock-skills/skills/engineering/implement/SKILL.md'),
  'diagnosing-bugs/SKILL.md': repoFile('plugins/mattpocock-skills/skills/engineering/diagnosing-bugs/SKILL.md'),
  'grilling/SKILL.md': repoFile('plugins/mattpocock-skills/skills/productivity/grilling/SKILL.md'),
  'retro/SKILL.md': repoFile('plugins/mattpocock-skills/skills/engineering/retro/SKILL.md'),
  'docs/evenements-moteur.md': repoFile('docs/evenements-moteur.md'),
  'asana-board/suivi-asana/SKILL.md': repoFile('plugins/asana-board/skills/suivi-asana/SKILL.md'),
}

/**
 * Chaque consigne : ses mots-clés, les surfaces qui la recopient, et ses anciennes formulations (`old`), refusées
 * partout. Ce tableau est la carte des
 * endroits qui recopient une règle : une règle changée se reporte sur chacune de ses surfaces.
 */
const CONSIGNES = [
  {
    // Les pistes pour mathis-plugins trouvées dans un autre projet : la rétro de l'auteur les classe à part et les dépose
    // avec la marque, jamais dans la liste d'attente du projet ; la règle des pistes d'une rétro le dit en exception.
    name: 'les pistes pour mathis-plugins de l’auteur, dans le skill de rétro',
    keywords: ['is a piste for mathis-plugins: present it apart from the project\'s candidates, never deposit it in the project\'s retro waitlist, never write it in the project\'s repository nor in a private folder of the app', '"forPlugins": true', 'in a « Pistes pour mathis-plugins » section of your report'],
    surfaces: ['retro/SKILL.md'],
  },
  {
    // Pour qui n'est pas l'auteur, l'issue publique ne porte aucune donnée du projet et n'est publiée que sur son oui.
    name: 'l’issue sur mathis-plugins de qui n’est pas l’auteur, dans le skill de rétro',
    keywords: ["no code, path, project, employer or client name, transcript excerpt or secret from the user's project", "Publish only on the user's explicit yes"],
    surfaces: ['retro/SKILL.md'],
  },
  {
    // Le refus du mod renvoie à la section du compte rendu que nomme le skill de rétro.
    name: 'la section « Pistes pour mathis-plugins » du compte rendu, dans le skill de rétro et le mod',
    keywords: ['write them in full in a « Pistes pour mathis-plugins » section of your report'],
    surfaces: ['retro/SKILL.md', 'hooks/register.tsx'],
  },
  {
    // L'étape d'attente d'une rétro suivie et la réponse de la liste d'attente redisent l'exception du skill de rétro.
    name: 'une piste pour mathis-plugins jamais dans la liste d’attente, dans les consignes d’une rétro suivie',
    keywords: ['"forPlugins": true'],
    surfaces: ['hooks/catalog.ts', 'hooks/coo.ts'],
  },
  {
    // Le COO apprend par son skill ce que sont les pistes pour mathis-plugins, le bouton et la demande par l'outil.
    name: 'les pistes pour mathis-plugins, dans le skill du COO',
    keywords: ['vivent à part de la liste d\'attente', '« 📋 Pistes pour mathis-plugins (N) »', '`{"coordinate": {"pluginPistes": "prompt"}}`, seul dans son appel', '`"last"` redonne le dernier prompt transmis, sans rien changer'],
    surfaces: ['skills/coo/SKILL.md'],
  },
  {
    name: 'l’exception des pistes pour mathis-plugins, dans la règle des pistes d’une rétro',
    keywords: ['Exception : les pistes pour mathis-plugins qu\'une rétro trouve dans un autre projet vivent à part, dans leur fichier sous `~/.claude`, que seul le mod du COO écrit, et un bouton du COO en donne le prompt à transmettre.'],
    surfaces: ['config/rules/flow-board.md'],
  },
  {
    // Un ticket sensible ou très sensible n'a que l'axe Spec, en high : l'axe Standards refait sa passe « bogues ».
    name: "le relecteur de l'axe Spec seul d'un ticket sensible",
    keywords: ['axe Spec seul'],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md', 'config/rules/agents.md', 'reference/procedure-groupe-ticket.md', 'README.md'],
  },
  { name: "le relecteur de l'axe Spec seul, en anglais", keywords: ['the Spec axis alone'], surfaces: ['hooks/catalog.ts'] },
  {
    // Une mission était restée arrêtée onze heures, l'outil flow disparu après une livraison : la commande, la règle
    // commune et le README disent la même reprise et la même notification, une fois par absence.
    name: 'l’outil flow absent en mission : la reprise et la notification',
    keywords: ['/reload-plugins', '« reprends »', 'Mission <titre> : outil flow absent', 'une fois par absence', 'Outil flow absent en mission'],
    surfaces: ['config/rules/flow-board.md', 'commands/flow.md', 'README.md'],
  },
  { name: 'les discussions à reprendre après la synchro d’une livraison', keywords: ['/reload-plugins', '« reprends »', 'mission en cours'], surfaces: ['skills/coo/SKILL.md'] },
  {
    // Un lancement filtré par « | tail -2 » avait retiré la ligne « backgrounded », et quatre envois
    // étaient restés sans session. La consigne de lancement du CLI et sa copie du README disent la même chose.
    name: 'la consigne de lancement du CLI : une commande par worker, sans filtre',
    keywords: ['une commande par worker, sans tube ni filtre sur sa sortie', 'ni redirection'],
    surfaces: ['hooks/register.tsx', 'README.md'],
  },
  { name: 'la consigne de lancement du CLI, dans la réponse au tour', keywords: ['Launch one command per worker, with nothing on its output (no pipe, no filter, no redirection)'], surfaces: ['hooks/link.ts'] },
  {
    // Un groupe d'un seul ticket n'a pas de revue du groupe ; son avis de sécurité reste dû.
    name: "le groupe d'un seul ticket",
    keywords: ["un seul ticket n'a pas de revue du groupe", 'avis de sécurité reste dû'],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md', 'README.md'],
  },
  { name: "le groupe d'un seul ticket, dans la procédure", keywords: ["un groupe d'un seul ticket, rattachés compris, n'a pas de revue du groupe", 'avis de sécurité reste dû'], surfaces: ['reference/procedure-groupe-fin.md'] },
  { name: "le groupe d'un seul ticket, en anglais", keywords: ['A group of a single ticket (attached ones included) has no group review'], surfaces: ['hooks/catalog.ts'] },
  {
    // La revue de sécurité ne se conseille que pour ce qui franchit la limite du compte (sa frontière de confiance) :
    // un fichier sous ~/.claude écrit par une autre session n'est pas une entrée hostile ; ni suppression ni concurrence seule.
    name: 'la liste qui déclenche la revue de sécurité',
    keywords: [
      'la limite du compte',
      'secrets et jetons (masquage compris), dépendances et code tiers lancé, publication, réseau ou export public, droits des fichiers et accès',
      "un fichier sous `~/.claude` écrit par une autre session du compte n'est pas une entrée hostile",
      "ni une suppression de données ni la concurrence seule n'en font partie",
      "l'accès comprend l'authentification et les règles d'accès d'une application, et le réseau vaut dans les deux sens",
    ],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md', 'reference/procedure-groupe-fin.md', 'reference/revue-securite.md', 'README.md'],
    // La liste d'avant la limite du compte (02/11/2026), qui faisait entrer une valeur relue sous ~/.claude et la suppression ;
    // une copie restée dans le README passait le test à mots-clés, qui les trouvait ailleurs dans le même fichier.
    old: ["entrées de l'utilisateur jusqu'à une requête", 'user input reaching a query', 'uploads, dependencies', 'accès réseau ou fichiers, envois de fichiers', "commande ou chemin construit à partir d'une entrée", 'a command or a path built from an input', 'données personnelles ou contenu de messages', 'personal data or message content stored on disk', "n'est **pas** de confiance"],
  },
  {
    name: 'la liste qui déclenche la revue de sécurité, en anglais',
    keywords: [
      "crosses the boundary of the user's account",
      'secrets and tokens (masking included), dependencies and third-party code run, publishing, network or public export, file permissions and access',
      'a file under ~/.claude written by another session of the account is not a hostile input',
      'neither a data deletion nor concurrency alone calls for it',
      "access includes authentication and an application's access rules, and network goes both ways",
    ],
    surfaces: ['hooks/catalog.ts'],
  },
  {
    // La revue d'un groupe ou d'un lot signale une valeur relue qui entre dans une commande ou un chemin : le gabarit
    // des consignes (sessions liées), la consigne du mod (revue d'un groupe fini, d'un lot), le README.
    name: 'la ligne « sécurité » de la revue du groupe',
    keywords: ['qui entre dans une commande shell ou un chemin', 'sauf là où un contrôle du projet la vérifie déjà'],
    surfaces: ['reference/consignes-revue.md', 'README.md'],
  },
  { name: 'la ligne « sécurité » de la revue du groupe, en anglais', keywords: ['that reaches a shell command or a path is reported as a bug, Important, except where a check of the project already controls it'], surfaces: ['hooks/catalog.ts'] },
  {
    // Trois questions vérifient le classement d'un ticket, au découpage puis avant chaque ticket.
    name: 'les trois questions du classement',
    keywords: ['trois questions', 'valeur lue ailleurs', 'supprime'],
    surfaces: ['config/rules/flow-board.md', 'reference/procedure-groupe-ticket.md', 'README.md'],
  },
  { name: 'les trois questions du classement, en anglais', keywords: ['three questions'], surfaces: ['hooks/register.tsx'] },
  {
    // Un constat qui nomme d'autres endroits les fait corriger dès la première fois ; une classe de
    // défaut qui revient se corrige partout d'un coup.
    name: 'la classe de défaut corrigée partout',
    keywords: ['classe de défaut', 'dès la première fois'],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md', 'reference/procedure-groupe-ticket.md', 'README.md'],
  },
  {
    name: "l'effort d'une session de groupe",
    keywords: ['medium par défaut', 'tâche de jugement', "tâche d'exécution", 'worker autonome', 'xhigh pendant un ticket de jugement'],
    // Le brief d'un worker la tient de hooks/effort.ts ; la règle des lots la renvoie à la section 11 de la procédure,
    // qui s'adresse au manager : elle n'est plus chargée dans chaque session.
    surfaces: ['reference/effort-workers.md', 'README.md', 'hooks/effort.ts'],
  },
  {
    // Le mod calcule l'effort de chaque groupe et l'écrit dans la demande ; Claude ne juge que le choix de conception restant.
    name: "l'effort calculé au lancement",
    keywords: ['effort calculé', 'choix de conception', "s'écarte du calcul", 'section 11'],
    surfaces: ['reference/effort-workers.md', 'README.md', 'hooks/effort.ts'],
  },
  {
    // Option fusion : un groupe sans logique part en worker Sonnet high ; ses revues restent sur Opus.
    name: "l'option fusion",
    keywords: ['option fusion', 'Sonnet high', '--model sonnet --effort high', 'Zone sensible : non', 'Logique : non'],
    surfaces: ['reference/effort-workers.md', 'README.md'],
  },
  { name: "l'option fusion, dans la demande de lancement", keywords: ['Sonnet high, sans logique', 'Un groupe annoncé « Sonnet high » part sur Sonnet'], surfaces: ['hooks/effort.ts'] },
  {
    // Un worker Fable (son mod réécrit ses requêtes sur Fable 5.2) confie toutes ses revues à un relecteur Opus.
    name: 'les revues du worker Fable sur un relecteur Opus',
    keywords: ['worker Fable', 'relecteur'],
    surfaces: ['reference/procedure-groupe.md', 'reference/procedure-groupe-fin.md', 'reference/procedure-groupe-autonome.md', 'config/reference/revues.md', 'README.md'],
  },
  { name: 'les revues du worker Fable, en Opus explicite', keywords: ['worker Fable', 'modèle opus passé explicitement'], surfaces: ['reference/procedure-groupe-cas.md', 'README.md'] },
  {
    // Le mod impose l'effort du COO (medium) et du manager selon sa phase (medium pendant le suivi des groupes).
    name: "l'effort du COO et du manager selon la phase",
    keywords: ['siège du COO', 'fin du découpage', 'xhigh et max'],
    surfaces: ['reference/effort-workers.md', 'README.md', 'hooks/effort.ts'],
    old: ['COO tourne en high', 'Un manager tourne en high', 'un manager tournent en high', "l'effort revient à high après le lot"],
  },
  {
    // « Plusieurs modules » : du code, pas de la documentation ; la même définition pour Claude et pour le mod (codeModuleOf).
    // Le mod calcule l'effort au lancement : la demande ne donne plus la définition, la section 11 de la procédure la porte.
    name: 'plusieurs modules de code',
    keywords: ['plusieurs modules de code', 'paquet sous', 'la racine comptant pour un', 'ne comptent pas'],
    surfaces: ['reference/effort-workers.md', 'README.md'],
    old: ['touche plusieurs modules à la fois', 'touchent plusieurs modules)', "s'il touche plusieurs modules,"],
  },
  { name: "l'effort du COO, dans son skill", keywords: ['Le COO tourne en medium', 'xhigh et max'], surfaces: ['skills/coo/SKILL.md', 'README.md'] },
  {
    // La règle des lots ne garde de l'effort des workers et du retour d'un worker que le renvoi à la section 11.
    name: 'le renvoi de la règle des lots à la section 11 de la procédure',
    keywords: ["section 11 de la procédure d'un worker de groupe (`reference/effort-workers.md` de flow-board)", 'reference/procedure-groupe-autonome.md'],
    surfaces: ['config/rules/flow-board.md'],
  },
  {
    // Seuls les constats antérieurs de gravité moyenne ou plus, ou qui violent un invariant, font un groupe « durcissement ».
    name: 'le filtre du groupe « durcissement »',
    keywords: ['Seuls les constats de gravité moyenne ou plus, ou qui violent un invariant, sont proposés comme groupe « durcissement » ; les autres vont au journal, sous « À reprendre ».'],
    surfaces: ['config/rules/flow-board.md'],
  },
  { name: 'le filtre du groupe « durcissement », ailleurs', keywords: ['gravité moyenne ou plus, ou qui violent un invariant', 'sous « À reprendre »'], surfaces: ['README.md', 'skills/compte-rendu/SKILL.md'] },
  // Le filtre a besoin d'une gravité : la consigne des relecteurs la fait donner à chaque constat antérieur.
  { name: 'la gravité d’un constat antérieur, dans la consigne des relecteurs', keywords: ['avec sa gravité : haute, moyenne ou basse', 'ceux de gravité moyenne ou plus me sont proposés'], surfaces: ['reference/consignes-revue.md'] },
  { name: 'la gravité d’un constat antérieur, en anglais', keywords: ['with its severity: high, medium or low', 'those of medium severity or more go to the user'], surfaces: ['hooks/catalog.ts'] },
  // Un correctif de revue qui défaisait une réponse d'une série du fichier de décisions avait été commité puis
  // retiré : le relecteur le rend comme une question, et la session cherche son sujet avant de l'appliquer.
  { name: 'un correctif contre une série du fichier de décisions, dans la consigne des relecteurs', keywords: ['un correctif qui changerait ce qu\'une série du fichier de décisions a tranché se rend comme une question (« contredit la série », suivi de son numéro et de ce qu\'elle dit), jamais comme un correctif'], surfaces: ['reference/consignes-revue.md'] },
  { name: 'un correctif contre une série du fichier de décisions, en anglais', keywords: ['a fix that would change what a series of the decisions file settled is given as a question (« contredit la série », followed by its number and what it says), never as a fix'], surfaces: ['hooks/catalog.ts'] },
  { name: 'un correctif de revue cherché dans le fichier de décisions avant de s’appliquer', keywords: ['Avant d\'appliquer un correctif de revue, chercher son sujet dans le fichier de décisions de la mission (son index « Décisions en vigueur » d\'abord)', 'un correctif qui contredit une série en vigueur ne s\'applique pas, il devient une question (au manager, pour un worker)'], surfaces: ['reference/procedure-groupe-ticket.md'] },
  // Un rapport de relecteur perdu à la compaction avait été cherché à la main dans le transcript, en cinq appels :
  // la procédure et la consigne de compaction d'un worker renvoient au même script, avec le préfixe du relecteur.
  { name: 'un rapport de relecteur relu après une compaction', keywords: ['scripts/rapports-specialistes.mjs <transcript', '--prefixe "<'], surfaces: ['reference/procedure-groupe.md', 'hooks/compaction.ts'] },
  // Une question à la prémisse fausse avait été relayée à la personne : le worker cite sa preuve, le manager la relit.
  { name: 'une question de worker cite sa preuve', keywords: ['un `fichier:ligne` ou une commande avec son résultat'], surfaces: ['reference/procedure-groupe.md', 'reference/procedure-groupe-autonome.md'] },
  { name: 'le manager relit la preuve d’une question de worker', keywords: ['relit la preuve qu\'elle cite', 'ne relance jamais telle quelle une commande qu\'un worker cite'], surfaces: ['reference/effort-workers.md'] },
  // Les correctifs de la revue du groupe s'appliquent à la fin du groupe : la même exception, et un --fix relu.
  { name: 'un correctif de la revue du groupe contre une série du fichier de décisions', keywords: ['sauf un correctif qui contredit une série en vigueur du fichier de décisions, qui devient une question (point 8 de la section 2)', 'un correctif qui contredit une série en vigueur du fichier de décisions se défait avant le commit et devient une question'], surfaces: ['reference/procedure-groupe-fin.md'] },
  { name: 'un correctif de la revue du groupe contre une série du fichier de décisions, en anglais', keywords: ['rerun the checks, the full suite included, and commit them. A fix that contradicts a series in force of the decisions file is undone before the commit and raised as a question (--fix applied it before any lookup)'], surfaces: ['hooks/catalog.ts', 'hooks/register.tsx'] },
  // La demande « Revue du groupe · worker » (groupe revenu sans revue) recopie l'étape des correctifs en français.
  { name: 'un correctif de la revue du groupe contre une série du fichier de décisions, demande au worker', keywords: ['relancer les contrôles du projet, suite complète comprise, et commiter ; un correctif qui contredit une série en vigueur du fichier de décisions se défait avant le commit et devient une question'], surfaces: ['hooks/register.tsx'] },
  {
    // Le groupe « durcissement » proposé attend la réponse : la consigne de fin de lot et le README disent la même chose.
    name: 'le groupe « durcissement » proposé attend la réponse, en anglais',
    keywords: ['declare that question in "waiting" on the implement phase instead of sending {"complete": true}', 'send {"complete": true} only once the answer came', 'suggests neither /flow-board:compte-rendu nor the delivery', 'In auto mode there is no « durcissement » group'],
    surfaces: ['hooks/register.tsx'],
  },
  {
    name: 'le groupe « durcissement » proposé attend la réponse, au README',
    keywords: ['Claude la déclare en question (`waiting`) sur la phase d\'implémentation au lieu de dire le lot fini (`complete`)', 'ne propose ni le compte rendu ni la livraison'],
    surfaces: ['README.md'],
  },
  { name: 'le filtre du groupe « durcissement », en anglais', keywords: ['propose those of medium severity or more, or that break an invariant', 'the others go to the journal, under « À reprendre »'], surfaces: ['hooks/register.tsx'] },
  {
    // La règle asana-board chargée partout n'en garde que le résumé : le détail est dans une référence du skill.
    name: 'le renvoi de la règle asana-board à sa référence',
    keywords: ['references/regles.md'],
    surfaces: ['config/rules/asana-board.md', 'asana-board/suivi-asana/SKILL.md'],
  },
  { name: 'le worker autonome', keywords: ['worker autonome', 'Worker autonome'], surfaces: ['reference/procedure-groupe.md'] },
  {
    name: 'la relecture du fond et de la forme',
    keywords: ['Lecteur', 'relecture-fond-forme.md', 'fond et de la forme'],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md', 'reference/procedure-groupe*.md', 'README.md', 'hooks/register.tsx'],
  },
  {
    // La liste des zones sensibles : la commande ou le chemin construit d'une valeur lue ailleurs y est partout
    // (en anglais, SENSITIVE_AREAS de catalog.ts, que model.ts reprend : test cadrage-zone-sensible et rappels-outil).
    name: 'la liste des zones sensibles',
    keywords: ["concurrence, commande ou chemin construit à partir d'une valeur lue ailleurs"],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md', 'reference/procedure-groupe.md', 'README.md', 'hooks/register.tsx'],
  },
  {
    // Un groupe sans logique ni zone sensible : ni revue du groupe ni revue de sécurité, quel que soit son nombre de tickets.
    name: "les revues d'un groupe sans logique ni zone sensible",
    keywords: ['ni revue du groupe ni revue de sécurité'],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md', 'reference/procedure-groupe-fin.md', 'README.md', 'hooks/register.tsx'],
  },
  {
    // Après la passe « bogues » d'un ticket sensible : une seule passe high sur tout ce qui a changé depuis son instantané.
    name: 'la passe unique après la passe « bogues »',
    keywords: ['une seule passe high', 'depuis son instantané', 'un nouveau, posé après les correctifs'],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md', 'README.md'],
  },
  {
    // Un changement sans effet sur le comportement n'a ni passe « bogues » ni nouvelle passe : la dispense est
    // définie dans la règle des revues, et la procédure la cite par son nom (aux deux passes qu'elle saute).
    name: 'la dispense d’un changement sans effet sur le comportement',
    keywords: ['« Changement sans effet sur le comportement »', 'sans effet sur le comportement'],
    surfaces: ['config/reference/revues.md', 'reference/procedure-groupe-ticket.md'],
  },
  { name: 'la dispense d’un changement sans effet, ailleurs', keywords: ['sans effet sur le comportement'], surfaces: ['config/rules/flow-board.md', 'README.md'] },
  { name: 'la dispense d’un changement sans effet, en anglais', keywords: ['no effect on behaviour', '« Changement sans effet sur le comportement »'], surfaces: ['hooks/catalog.ts'] },
  {
    name: 'la plage de la passe unique, dans la procédure',
    keywords: ['une seule passe high', 'depuis son instantané', '<hash d\'un nouvel instantané>'],
    surfaces: ['reference/procedure-groupe-ticket.md'],
  },
  {
    // Un texte qui fait agir Claude (une règle, une procédure, un skill) est « Logique : oui » : la règle des lots, le README, et la consigne de découpage en anglais.
    name: 'la logique d’un texte qui fait agir Claude',
    keywords: ['fait lancer une commande à Claude ou construire un chemin'],
    surfaces: ['config/rules/flow-board.md', 'README.md'],
  },
  { name: 'la logique d’un texte qui fait agir Claude, en anglais', keywords: ['makes Claude act'], surfaces: ['hooks/register.tsx'] },
  {
    // Les pistes d'une rétro passent par le découpage en tickets : ses bornes et la règle des fichiers chargés partout.
    name: 'le découpage des pistes d’une rétro',
    keywords: ['1 à 3', 'un seul groupe', 'chaque phrase ajoutée ou retirée'],
    surfaces: ['config/rules/flow-board.md', 'README.md', 'hooks/register.tsx'],
  },
  {
    // La même règle dans les consignes en anglais : au découpage (register.tsx) et pendant l'implémentation (catalog.ts).
    name: "les revues d'un groupe sans logique ni zone sensible, en anglais",
    keywords: ['has neither a group review nor a security review'],
    surfaces: ['hooks/catalog.ts', 'hooks/register.tsx'],
  },
  {
    // Les six catégories qui restent à la personne en auto, le choix d'expérience défini là où la liste le nomme :
    // la règle des lots, le premier clic sur « ⚡ Auto » (view.tsx), le README, la procédure d'un worker autonome.
    name: 'les six catégories qui bloquent en mode auto',
    keywords: ['expérience', 'mise en page, maquette, libellés, boutons, notifications', 'se valent techniquement et ne diffèrent que par', 'affaiblir un invariant', 'contredit une décision déjà prise', 'suppression sans retour', 'hors du poste', 'faille de sécurité sans correctif', 'chemin Fable', 'ne le prend jamais seul', 'le suggère seulement pour un bug', 'ligne « Jugement »', 'action externe hors de la mission'],
    surfaces: ['config/rules/flow-board.md', 'README.md', 'hooks/view.tsx', 'reference/procedure-groupe-autonome.md'],
    old: ["l'effort xhigh d'un worker", 'l’effort xhigh d’un worker'],
  },
  {
    // Une question en zone sensible se tranche seule en auto, à une condition : les mêmes surfaces.
    name: 'la question sensible tranchée seule en mode auto',
    keywords: ['invariant déjà validé', 'la plus prudente', 'ne perd rien, n', 'ne supprime rien sans retour', '« Décidé sans toi »'],
    surfaces: ['config/rules/flow-board.md', 'README.md', 'hooks/view.tsx'],
  },
  {
    // --clean supprime la référence d'un instantané dès que chaque fichier figé est dans un commit de la branche,
    // fichier par fichier, fusions exclues (rétro « Coordinateur de parcours ») : la procédure et sa copie anglaise.
    name: 'la référence d’instantané supprimée fichier par fichier',
    keywords: ['fusions exclues, pas forcément le même pour tous', 'juste avant le `git add` des correctifs'],
    surfaces: ['reference/procedure-groupe-ticket.md'],
    old: ["si un commit de la branche depuis le parent de l'instantané porte chaque fichier", 'only once a commit of the branch carries every file of the snapshot', '`--clean` compare le commit à ce dernier instantané'],
  },
  { name: 'la référence d’instantané supprimée fichier par fichier, au README', keywords: ['fichier par fichier, fusions exclues', 'juste avant le `git add` des correctifs'], surfaces: ['README.md'] },
  { name: 'la référence d’instantané supprimée fichier par fichier, en anglais', keywords: ['merges excluded, not necessarily the same one for all', 'right before the git add of the fixes'], surfaces: ['hooks/catalog.ts'] },
  {
    // Sans --max-findings, /code-review s'arrête à 10 constats en high et 15 en xhigh, quel que soit le diff : la passe
    // « bogues » passe --max-findings all (rétro « Coordinateur de parcours »). La règle des revues, la procédure (avec
    // sa variante sans git), la consigne du mod et le README.
    name: 'le plafond de constats de la passe « bogues »',
    keywords: ['--max-findings all', '10 constats en high et 15 en xhigh'],
    surfaces: ['config/reference/revues.md', 'reference/procedure-groupe-ticket.md', 'README.md'],
  },
  { name: 'le plafond de constats de la passe « bogues », en anglais', keywords: ['<level> --max-findings all', '10 findings in high and 15 in xhigh'], surfaces: ['hooks/catalog.ts'] },
  {
    // Une /code-review lancée pendant qu'une autre tourne passe au premier plan et retient la session (essai du ticket
    // 27 des pistes de rétro) : la règle des revues, le point 5 de la procédure et le README.
    name: 'une /code-review à la fois',
    keywords: ["ne se lance qu'une fois la précédente revenue (sa notification reçue)", 'passe au premier plan', 'la seconde se confie à un spécialiste relecteur', 'qui la lance lui-même'],
    surfaces: ['config/reference/revues.md', 'reference/procedure-groupe-ticket.md', 'README.md'],
  },
  { name: 'une /code-review à la fois, en anglais', keywords: ['only once the previous one is back (its notification received)', 'goes to the foreground', 'which launches it itself'], surfaces: ['hooks/catalog.ts'] },
  {
    // Un groupe dont tous les tickets sont sensibles compte 3 à 4 tickets, et un ticket sensible lourd et indépendant
    // passe en premier : la règle des lots, le README, et la consigne de découpage en anglais.
    name: 'la taille d’un groupe de tickets sensibles',
    keywords: ['3 à 4', 'lourd et indépendant'],
    surfaces: ['config/rules/flow-board.md', 'README.md'],
  },
  { name: 'la taille d’un groupe de tickets sensibles, en anglais', keywords: ['holds 3 to 4 tickets', 'heavy and independent'], surfaces: ['hooks/register.tsx'], old: ['goes first only when it blocks the next one'] },
  {
    // En auto, une violation de l'invariant que la passe d'après les correctifs trouve encore, corrigée de la
    // façon la plus prudente, part en une ligne d'information, pas en question : la règle « Mode auto », le README.
    name: 'la violation corrigée au plus prudent, en mode auto',
    keywords: ["Une violation de l'invariant que trouve encore la passe high d'après les correctifs de la passe « bogues », corrigée de la façon la plus prudente, s'écrit en test et part en une ligne d'information, déclarée comme une reco prise « Zone sensible : … », pas en question"],
    surfaces: ['config/rules/flow-board.md'],
  },
  { name: 'la violation corrigée au plus prudent, en mode auto, ailleurs', keywords: ["corrigée de la façon la plus prudente", "une ligne d'information"], surfaces: ['README.md', 'reference/procedure-groupe-ticket.md'] },
  { name: 'la violation corrigée au plus prudent, en mode auto, en anglais', keywords: ['fixed in the most prudent way, is written as a test and goes out as one line of information'], surfaces: ['hooks/register.tsx'] },
  {
    // Le choix sensible tranché en auto se reconnaît à son texte, et le compte rendu le range à part.
    name: 'la marque d’un choix sensible tranché en auto',
    keywords: ['« Zone sensible : »'],
    surfaces: ['config/rules/flow-board.md', 'README.md', 'reference/procedure-groupe-autonome.md', 'skills/compte-rendu/SKILL.md', 'hooks/register.tsx'],
  },
  {
    // Le worker d'une mission en auto : la condition dans sa procédure, et le renvoi de la réponse de l'outil flow.
    name: 'la question sensible tranchée seule par un worker autonome',
    keywords: ['invariant déjà validé', 'la plus prudente', 'Seules les décisions qui restent bloquantes en mode auto montent au manager'],
    surfaces: ['reference/procedure-groupe-autonome.md'],
  },
  {
    // Les blocs de la spec et du découpage en auto : seuls l'invariant et la question sensible hors condition y bloquent.
    name: 'la question sensible à la spec et au découpage en mode auto',
    keywords: ['qui ne remplissent pas la condition pour se trancher seules'],
    surfaces: ['README.md'],
  },
  { name: 'la question sensible à la spec et au découpage en mode auto, en anglais', keywords: ['does not meet the condition above to be settled by you, stay blocking questions on this phase ("phase": "to-tickets")', 'and setting or weakening an invariant, stay blocking questions on this phase ("phase": "to-spec")'], surfaces: ['hooks/register.tsx'] },
  {
    // Les questions répondues par écrit chez le COO : les mêmes catégories que la liste bloquante.
    name: 'les questions répondues par écrit chez le COO',
    keywords: ["un choix d'expérience, une zone sensible, un invariant ou une contradiction, une suppression ou une exposition"],
    surfaces: ['skills/coo/SKILL.md'],
  },
  { name: 'les questions répondues par écrit chez le COO, en anglais', keywords: ['an experience choice, a sensitive area, an invariant or a contradiction, a deletion or an exposure'], surfaces: ['hooks/tool-schema.ts'] },
  { name: 'la question sensible tranchée seule par un worker autonome, en anglais', keywords: ['a worker of a mission in auto mode', '« Worker autonome »'], surfaces: ['hooks/model.ts'] },
  {
    // Les origines d'un choix déclaré en auto, et la notification au texte fixé : la règle des lots et le README.
    name: 'les choix et la notification du mode auto',
    keywords: ['« reco prise »', '« validation sautée »', 'PushNotification', "N question(s) t'attendent"],
    surfaces: ['config/rules/flow-board.md', 'README.md'],
  },
  {
    // Ce que le second clic accorde : les validations sautées, la même liste dans la règle des lots, le glossaire et le README.
    name: 'les validations sautées du mode auto',
    keywords: ['accord du cadrage, partage d\'un tri, spec, découpage, plan, écritures Asana de la mission'],
    surfaces: ['config/rules/flow-board.md', 'GLOSSARY.md', 'README.md'],
  },
  { name: 'les validations sautées du mode auto, en anglais', keywords: ['framing agreement, triage partition, spec, ticket split, work plan', 'the tickets created, their statuses'], surfaces: ['hooks/register.tsx'] },
  {
    // Les écritures Asana que le second clic accorde : la règle « Mode auto » des lots et le premier clic sur « ⚡ Auto ».
    name: 'les écritures Asana accordées en mode auto',
    keywords: ['création des tickets, statuts'],
    surfaces: ['config/rules/flow-board.md', 'hooks/view.tsx'],
  },
  {
    // Les règles chargées partout ne recopient pas les exceptions du mode auto : un renvoi au bloc de la consigne, qui les porte.
    name: 'le renvoi au bloc « mode auto » des règles communes',
    keywords: ["En mode auto, le bloc « mode auto » de la consigne flow-board l'emporte"],
    surfaces: ['config/rules/general.md', 'config/rules/asana-board.md', 'config/rules/flow-board.md'],
  },
  {
    // L'accord du mode auto et le tour d'intention recueilli par le COO : la règle des lots et le README.
    name: 'l’accord du mode auto et le tour d’intention du COO',
    keywords: ['« Lancer en auto »', 'ne sert qu\'une fois, à la seule discussion', 'une fusion, une reconstruction ou une lecture ratée laisse l\'auto éteint ou l\'éteint, jamais l\'inverse', 'travail/<sujet>/demande.md'],
    surfaces: ['config/rules/flow-board.md', 'README.md'],
  },
  {
    // Au cadrage, l'étape « Arbre des décisions » fait chercher une décision déjà prise dans tous les fichiers de décisions.
    name: 'les décisions déjà prises cherchées au cadrage',
    keywords: ["map the design tree of decisions; before a question that touches a shared rule, a shared setting or a design decision, search its term in every decision file of the project (those its CLAUDE.md names, not only this mission's) and cite in the question the decision found, with its file and date; a recommendation against a decision found says so"],
    surfaces: ['hooks/catalog.ts'],
  },
  {
    // En auto, le COO vérifie demande.md avant de lancer : le texte du clic et le skill du COO (deux missions en auto étaient parties sans lui).
    name: 'demande.md vérifié par le COO avant de lancer en auto',
    keywords: ['existe et est commité', 'ne lance pas', "n'a pas de tour d'intention"],
    surfaces: ['hooks/register.tsx', 'skills/coo/SKILL.md'],
  },
  {
    // Le worker autonome et l'effort en mode auto : à tout effort, jamais Fable, xhigh par la ligne « Jugement » ; les groupes suivants lancés par le mod.
    name: 'le worker autonome et l’effort en mode auto',
    keywords: ['quel que soit son effort', 'Claude ne le prend jamais seul : il le suggère seulement pour un bug', 'xhigh se prend par la ligne « Jugement » du ticket', 'le mod lance lui-même les groupes suivants', 'jamais par une question à boutons'],
    surfaces: ['config/rules/flow-board.md'],
  },
  {
    // Un ticket qui modifie une règle, une référence ou un skill a de la logique (étape slice de catalog.ts) :
    // la règle des lots et la règle des revues le disent, et plus aucune surface ne dit qu'une règle n'en a pas.
    name: 'la logique d’un ticket qui modifie une règle, une référence ou un skill',
    keywords: ['ticket qui modifie les règles communes (`config/rules`), un fichier de référence ou un skill', 'ces textes guident ce que fait Claude'],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md'],
    old: ['une règle qui ne fait rien lancer'],
  },
  {
    // Au retour d'un groupe, le manager vérifie que la revue du groupe a tourné, sauf là où elle n'est pas due :
    // la consigne de délégation (register.tsx) et le README.
    name: "les revues vérifiées au retour d'un groupe",
    keywords: ['que la revue du groupe a tourné', "pas de revue du groupe pour un groupe d'un seul ticket", 'ni revue du groupe ni revue de sécurité sans logique ni zone sensible', '"returned"', '"reviewed"'],
    surfaces: ['README.md', 'hooks/register.tsx'],
  },
  { name: 'le worker autonome en mode auto, au glossaire', keywords: ['quel que soit son effort', 'mode auto'], surfaces: ['GLOSSARY.md'] },
  {
    // Une session liée d'un parcours en mode auto est autonome à tout effort : la règle, la procédure, la demande de délégation, le README.
    name: 'le worker autonome à tout effort en mode auto',
    keywords: ['quel que soit son effort'],
    surfaces: ['config/rules/flow-board.md', 'reference/procedure-groupe.md', 'hooks/register.tsx', 'README.md'],
  },
  {
    // Les mêmes, en anglais, dans la consigne du mode auto, avec ses deux origines de choix et la question sensible tranchée seule.
    name: 'les six catégories qui bloquent en mode auto, en anglais',
    keywords: ['an experience choice', 'layout, mockup, labels, buttons, notifications', 'technically equal and differ only by', 'setting or weakening an invariant', 'contradicts DECISIONS.md', 'a deletion with no way back', 'outside this machine', 'leaving a security finding unfixed', 'the Fable path for a worker', 'never take it yourself; suggest it only for a bug Opus did not solve', "xhigh comes from a ticket's « Jugement » line", 'external action outside the mission', '« reco prise »', '« validation sautée »', 'the invariant already validated', 'the most prudent one'],
    surfaces: ['hooks/register.tsx'],
  },
  {
    // La phrase des cases d'autonomie, en anglais, dans la consigne du mode auto : seulement une case au moins cochée.
    name: 'la phrase des cases d’autonomie, en anglais',
    keywords: ['Autonomy boxes the user ticked for this project', 'this line wins over the line of the six kinds', '« acceptée par réglage (<box>) »', 'declare it before coding it', 'boxes joined by « + »', 'Still always asked, with no box', 'an invariant already validated to weaken, rewrite, read, clarify or extend', 'any question one of whose kinds has no ticked box'],
    surfaces: ['hooks/register.tsx'],
  },
  {
    // La phrase des cases d'autonomie, en français : la règle « Mode auto » (validée mot pour mot), le README, la
    // procédure d'un worker autonome ; la consigne la porte en anglais (entrée précédente).
    name: 'la phrase des cases d’autonomie',
    keywords: ["case d'autonomie", '« Réglage : <case> : »', 'une suppression sans retour ou une exposition, une faille laissée sans correctif, le chemin Fable, un invariant déjà validé à affaiblir'],
    surfaces: ['config/rules/flow-board.md', 'README.md', 'reference/procedure-groupe-autonome.md'],
  },
  {
    // Le renvoi court des textes fixes qui disent qu'une question attend la personne : ils ne lisent pas les cases.
    name: 'le renvoi aux cases d’autonomie des textes fixes',
    keywords: ["sauf une sorte dont la consigne du mode auto ou la réponse de l'outil flow dit la case d'autonomie cochée"],
    surfaces: ['reference/procedure-groupe.md', 'reference/procedure-groupe-autonome.md'],
  },
  { name: 'le renvoi aux cases d’autonomie des textes fixes, en anglais', keywords: ["except a kind whose autonomy box the auto mode instructions or the flow tool's answer say is ticked"], surfaces: ['hooks/catalog.ts', 'to-tickets/SKILL.md'] },
  // La ligne des cases cochées au premier clic sur « ⚡ Auto », texte validé par la personne.
  { name: 'les cases cochées au premier clic sur « ⚡ Auto »', keywords: ["Tranché seul d'après tes réglages : "], surfaces: ['hooks/view.tsx'] },
  {
    // Les cas du cycle de vie d'un champ persisté, posés au cadrage plutôt que ticket par ticket pendant
    // l'implémentation : les deux skills de cadrage et les étapes de /to-spec et /to-tickets (catalog.ts).
    name: 'les cas du cycle de vie d’un champ persisté',
    keywords: ['a failed read', 'a failed write', 'its bounds', 'the erasure of what must be kept', 'a forged copy', 'each transition of the object that carries a mark (sent, cancelled, sent again, back, refused)', 'a value already kept out of form when a new one arrives'],
    old: ['(sent, cancelled, sent again, back)'],
    surfaces: ['to-spec/SKILL.md', 'to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // Trois questions de suite sur un même prédicat de rattachement, dont une option recommandée qui perdait
    // un nom raté : le cadrage pose le tableau des formes reçues, que chaque option d'une question reprend.
    name: 'le tableau des formes reçues par un prédicat de rattachement',
    keywords: ['attachment predicate', 'absent, template not filled in, old id (out of form), valid but unknown to the plan, valid but its carrier archived, deleted or created again (does the table ever lose a row?)', 'the test that fixes it', 'repeats that table under each of its options'],
    surfaces: ['to-spec/SKILL.md', 'to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    name: 'le tableau des formes repris par une question sensible née en cours de ticket',
    keywords: ['prédicat de rattachement', 'le tableau des formes reçues (absente, modèle non rempli, ancien id hors forme, valide mais inconnue du plan, valide mais dont le porteur est archivé, supprimé ou recréé)'],
    surfaces: ['reference/procedure-groupe.md'],
  },
  {
    // Un critère d'un ticket sensible qui contredisait son invariant n'était vu qu'à l'implémentation.
    name: 'la relecture des critères d’un ticket sensible contre son invariant',
    keywords: ['against its invariant'],
    surfaces: ['to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // L'invariant d'un ticket interdisait le chemin que son propre critère devait lire : la revue l'avait relevé trois fois.
    name: 'l’invariant qui interdit ce qu’un critère doit lire, premier cas cherché',
    keywords: ['an invariant that forbids what a criterion of the same ticket must read or do', '« no path built from the text of an entry » against a criterion « check in the code what the entry claims »', 'bounds what the criterion does', 'the invariant of a very sensitive ticket, fixed with the user, is never rewritten by you: make it a question for the user now'],
    surfaces: ['to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // Un invariant nommait des champs que le code enfreignait déjà par conception, vu seulement à l'implémentation.
    name: 'chaque clause de l’invariant relue contre le code',
    keywords: ['each clause of the invariant', 'against the current code, field by field', 'breaks by design becomes a question for the user now', 'naming those fields and the function the ticket changes'],
    surfaces: ['to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // Un invariant validé alors qu'une règle commune gardait déjà une exception contre lui, vu seulement au
    // découpage : les deux skills de cadrage et les deux copies du mod (INVARIANT_REREAD de catalog.ts,
    // SENSITIVE_FRAMING de decoupage.ts, lu ici avec register.tsx) le confrontent avant la validation.
    name: 'l’invariant confronté aux exceptions des règles et aux invariants déjà écrits',
    keywords: ['the exceptions that touch the same object', 'the rules loaded in every session of the project (its CLAUDE.md, its rule files, the common rules)', 'the invariants already written that name it', '(the command and its result)', 'a contradiction found goes into the question to the user, with the rule or the invariant quoted'],
    surfaces: ['to-tickets/SKILL.md', 'grilling/SKILL.md', 'hooks/catalog.ts', 'hooks/register.tsx'],
  },
  {
    // Un critère « les tests existants passent sans changer leurs attentes », écrit sans recherche, était faux.
    name: 'le critère sur les tests existants appuyé d’une recherche',
    keywords: ['criterion about the existing tests', 'in any ticket', 'the tests that read the function the ticket changes', 'the command and its result'],
    surfaces: ['to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // Deux constats importants d'un groupe venaient d'un texte écrit avant la mesure et jamais recoupé ; une mesure
    // de départ par `claude -p` avait dû être refaite en session interactive, et un critère sur un fichier partagé
    // entier ne pouvait pas tenir face à une autre discussion qui commite.
    name: 'le ticket de mesure qui cite ses lignes de journal',
    keywords: ['measurement ticket', 'quotes its log line', 'runs in an interactive session: a `-p` run loads neither connectors nor deferred tools', 'compares only the files the ticket changes (a diff limited to its paths)'],
    surfaces: ['to-tickets/SKILL.md'],
  },
  {
    // Une API du moteur se vérifie avant d'entrer dans une spec : la consigne de cadrage (catalog.ts) et
    // le document des événements, qui dit ce que le moteur refuse (le « / » de $.prompt.submit, no-surface).
    name: 'ce que le moteur refuse, vérifié au cadrage',
    keywords: ['plugin-authoring', '$.command.run', 'no-surface'],
    surfaces: ['hooks/catalog.ts', 'docs/evenements-moteur.md'],
  },
  {
    name: 'ce que le moteur refuse, avec ses sources',
    keywords: ['## Ce que le moteur refuse', 'a text beginning with / would run a command as the user', 'UiNotifyResult', 'écrits par Claude Code 2.1.310', 'essai du 30/10/2026', 'With no terminal the hooks alone run; unbound or exiting, none'],
    surfaces: ['docs/evenements-moteur.md'],
  },
  {
    // Les trois moments du consultant valent pour une discussion ; ni un spécialiste ni le consultant ne le lancent,
    // puisque la discussion qui les lance relit leur rapport.
    name: 'le consultant réservé aux discussions, dans la règle commune',
    keywords: ['dans une discussion (COO, manager, worker, discussion ordinaire)', 'Seule une discussion le lance : ni un spécialiste, ni le consultant lui-même'],
    surfaces: ['config/rules/general.md'],
  },
  {
    // Le consultant se nomme par son agent de la règle à l'agent : la règle commune, la règle des spécialistes, le README
    // d'agents, la consigne générée, la procédure d'un worker et le README. Les formulations de l'advisor, refusées partout.
    name: 'le consultant nommé de la règle à l’agent',
    keywords: ['agents:consultant'],
    surfaces: ['config/rules/general.md', 'config/rules/agents.md', 'agents/README.md', 'hooks/catalog.ts', 'reference/procedure-groupe-autonome.md', 'README.md'],
    old: ["Consulter l'advisor", "consulter l'advisor", 'consult the advisor', "Ne consulte pas l'advisor", "N'appelle jamais l'outil `advisor`", 'disallowedTools: advisor', "guidée par l'advisor", "Un spécialiste ne consulte jamais l'advisor"],
  },
  {
    // Le modèle et l'effort du consultant, fixés dans son en-tête, dans la règle des spécialistes.
    name: 'le modèle et l’effort du consultant',
    keywords: ['`agents:consultant` : Fable 5.2, effort medium, fixés dans son en-tête'],
    surfaces: ['config/rules/agents.md'],
  },
  {
    // L'exception de Fable : le consultant est le seul spécialiste que Claude lance de lui-même sur Fable.
    name: 'l’exception de Fable pour le consultant',
    keywords: ['seul spécialiste que Claude lance de lui-même sur Fable'],
    surfaces: ['config/rules/agents.md', 'reference/effort-workers.md'],
  },
  {
    // L'onglet Agents range « Autre » un spécialiste dont la description commence par « Consultant · » (registry.ts) :
    // chaque texte qui fait écrire cette description garde le même séparateur. Dans le code, des mots-clés qu'aucun
    // commentaire ne porte : le commentaire de tête qui cite le préfixe ne suffit pas à garder le code.
    name: 'la description « Consultant · » des textes à l’onglet Agents',
    keywords: ['Consultant · '],
    surfaces: ['reference/procedure-groupe-autonome.md', 'reference/procedure-groupe-cas.md', 'agents/README.md', 'README.md'],
  },
  { name: 'le préfixe « Consultant · » que l’onglet Agents range « Autre »', keywords: ["startsWith('Consultant · ')"], surfaces: ['hooks/registry.ts'] },
  { name: 'la description « Consultant · » des consignes générées', keywords: ['its description is « Consultant · '], surfaces: ['hooks/catalog.ts', 'hooks/register.tsx'] },
  {
    // Une passe « bogues » avait classé Mineur une exception levée sur une entrée qui passait avant, faute
    // de violer l'invariant : la régression est Important, et chaque règle des pistes l'excepte.
    name: 'la régression Important, dans la consigne des relecteurs',
    keywords: ['une régression introduite par le diff (une entrée qui passait avant lui et qui maintenant lève, change de résultat ou est refusée) est Important, que le ticket ait un invariant ou non', 'même sur une ligne que le diff n\'a pas changée (l\'appelant d\'une fonction dont il change le contrat) : elle n\'est pas Antérieure'],
    surfaces: ['reference/consignes-revue.md'],
  },
  {
    name: 'la régression Important, dans la consigne des relecteurs, en anglais',
    keywords: ['a regression the diff introduces (an input that passed before it and now throws, gives another result or is refused) is Important, whether or not the ticket has an invariant', 'even on a line the diff did not change (the caller of a function whose contract it changes): it is not Pre-existing', 'except a regression the diff introduces, or a finding on the code of the lot that makes a ticket criterion fail without a signal, which gets fixed'],
    surfaces: ['hooks/catalog.ts'],
  },
  {
    // La consigne de compaction d'un worker garde ses pistes pour le compte rendu : une régression corrigée n'en est pas une.
    name: 'la régression exceptée des pistes, en anglais',
    keywords: ['except a regression the diff introduces, or a finding on the code of the lot that makes a ticket criterion fail without a signal, which gets fixed'],
    surfaces: ['hooks/catalog.ts', 'hooks/compaction.ts'],
  },
  {
    // En auto, l'invariant d'un ticket seulement sensible est écrit et déclaré par la session qui découpe, sans
    // question (réponse de Mathis du 12/11/2026) : la règle « Mode auto » et la consigne du découpage en auto l'exceptent.
    name: "l'invariant d'un ticket seulement sensible, déclaré en auto",
    keywords: ["hors de celui d'un ticket seulement sensible, que la session qui découpe écrit et déclare"],
    surfaces: ['config/rules/flow-board.md'],
  },
  {
    name: "l'invariant d'un ticket seulement sensible, déclaré en auto, en anglais",
    keywords: ['except the invariant of a ticket that is only sensitive, with no shared data nor deletion: you write it and declare it with the breakdown, without a question'],
    surfaces: ['hooks/register.tsx'],
  },
  {
    // Un ticket qui gardait la suppression des traces, sans rien effacer lui-même, avait eu sa passe « bogues »
    // en high ; la passe d'après les correctifs avait encore trouvé 7 constats.
    name: 'la passe « bogues » en xhigh pour un ticket qui décide ou garde une suppression',
    keywords: ['décide ou garde une suppression'],
    surfaces: ['config/rules/agents.md', 'config/reference/revues.md', 'reference/procedure-groupe-ticket.md', 'reference/revue-securite.md', 'README.md'],
  },
  {
    name: 'la passe « bogues » en xhigh pour un ticket qui décide ou garde une suppression, en anglais',
    keywords: ['decides or guards a deletion'],
    surfaces: ['hooks/catalog.ts', 'hooks/register.tsx'],
  },
  {
    // Un « Fix » proposé pour une branche Windows, repris tel quel, avait introduit un refus des fichiers OneDrive.
    name: 'le correctif non vérifiable sur ce poste, une piste d’essai',
    keywords: ['porte la mention « non vérifiable sur ce poste » et se rend comme une piste d\'essai'],
    surfaces: ['reference/consignes-revue.md'],
  },
  {
    name: 'le correctif non vérifiable sur ce poste, une piste d’essai, en anglais',
    keywords: ['carries the mention « non vérifiable sur ce poste » and is given as a trial lead'],
    surfaces: ['hooks/catalog.ts'],
  },
  {
    // L'axe Spec ne lisait que les critères cochés : le point 1 d'un « What to build » avait échappé à la revue.
    name: 'l’axe Spec vérifie aussi « What to build » et les textes touchés',
    keywords: ['Chaque point numéroté et chaque phrase de comportement de « What to build » se vérifient aussi', 'se confronte aux branches du code qu\'elle décrit'],
    surfaces: ['reference/prompt-relecteur.md'],
  },
  {
    // Un constat qui fait manquer un critère du ticket sans signal (le comportement promis ne se produit pas,
    // et rien ne le dit) est Important et se corrige, même sans violer l'invariant.
    name: 'le critère manqué sans signal, Important',
    keywords: ['un constat sur le code du lot qui fait manquer un critère du ticket sans signal (le comportement promis ne se produit pas, et rien ne le dit'],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md', 'reference/procedure-groupe-ticket.md', 'reference/consignes-revue.md'],
  },
  {
    name: 'le critère manqué sans signal, Important, en anglais',
    keywords: ["a finding on the code of the lot that makes a ticket criterion fail without a signal"],
    surfaces: ['hooks/catalog.ts', 'hooks/compaction.ts'],
  },
  {
    // Tout ticket sensible porte sa phrase « Invariant » : fixée avec la personne pour un très sensible,
    // écrite par la session qui découpe et montrée avec le découpage pour un seulement sensible (réponse de Mathis du 12/11/2026).
    name: "l'invariant de tout ticket sensible",
    keywords: ['Tout autre ticket sensible porte aussi sa phrase « Invariant »', 'écrite par la session qui découpe et montrée avec le découpage'],
    surfaces: ['config/rules/flow-board.md'],
  },
  {
    name: "l'invariant de tout ticket sensible, en anglais",
    keywords: ['Every other ticket in a sensitive area also carries its one-sentence « Invariant »', 'the session that splits writes it and shows it with the breakdown'],
    surfaces: ['hooks/register.tsx'],
  },
  {
    name: "l'invariant de tout ticket sensible, à la relecture du découpage",
    keywords: ['every sensitive ticket carries one: fixed with the user for a very sensitive ticket, written by the session that splits and shown with the breakdown'],
    surfaces: ['hooks/catalog.ts'],
  },
  {
    name: 'la régression exceptée des pistes',
    keywords: ['sauf une régression introduite par le diff (une entrée qui passait et qui maintenant lève, change de résultat ou est refusée), Important, qui se corrige'],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md'],
  },
  {
    // Le relecteur de sécurité cherche et vérifie lui-même : une revue coûtait 2 à 5 agents, chacun avec environ
    // 70k de contexte de départ, et 82 % des revues ne trouvaient rien. Les sous-tâches ne reviennent nulle part.
    name: 'la revue de sécurité en un seul agent',
    keywords: ['cherche et vérifie lui-même, sans lancer d\'agent'],
    surfaces: ['reference/revue-securite.md', 'reference/procedure-groupe-fin.md', 'config/reference/revues.md', 'hooks/register.tsx', 'README.md'],
    old: ['sous-tâche de vérification', 'sous-tâche de recherche', 'verification subtask', 'à ses sous-tâches', 'recherche et vérifications comprises', 'pour sa recherche et ses vérifications', 'for its search and its verifications'],
  },
  { name: 'la revue de sécurité en un seul agent, en anglais', keywords: ['it searches and verifies by itself, launching no agent'], surfaces: ['hooks/register.tsx'] },
  {
    // La revue de sécurité désactivée pour un projet (réglage du tableau de bord) : l'avis se juge et s'envoie quand
    // même, sans relecteur, et le compte rendu le note ; chaque règle qui dit quand la conseiller le rappelle.
    name: 'la revue de sécurité désactivée pour le projet',
    keywords: ["sauf si la revue de sécurité est désactivée pour le projet : l'avis se donne quand même et se note au compte rendu"],
    surfaces: ['config/rules/flow-board.md', 'config/reference/revues.md', 'reference/procedure-groupe-fin.md'],
  },
  { name: 'la revue de sécurité désactivée, dans la méthode', keywords: ["Sauf si la revue de sécurité est désactivée pour le projet : l'avis se donne quand même et se note au compte rendu"], surfaces: ['reference/revue-securite.md'] },
  { name: 'la revue de sécurité désactivée, dans le critère anglais', keywords: ['unless the security review is turned off for the project: the advice is still given and noted in the report'], surfaces: ['hooks/catalog.ts'] },
  { name: 'la revue de sécurité désactivée, dans les consignes d’avis', keywords: ['launch no security reviewer', 'SECURITY_OFF_NOTE'], surfaces: ['hooks/register.tsx'] },
  { name: 'la ligne du compte rendu de la revue désactivée', keywords: ['revue de sécurité désactivée pour ce projet ; ', 'touchait :'], surfaces: ['hooks/model.ts', 'hooks/catalog.ts', 'skills/compte-rendu/SKILL.md'] },
  { name: 'la ligne du compte rendu de la revue désactivée, pour un groupe et pour un lot', keywords: ['le groupe touchait :', 'le lot touchait'], surfaces: ['skills/compte-rendu/SKILL.md'] },
  {
    // Un explorateur, pourtant en lecture seule, avait redirigé une sortie vers un fichier (`> /tmp/none`).
    name: "l'explorateur sans redirection vers un fichier",
    keywords: ['aucune redirection vers un fichier (`>`, `>>`, `tee`), seulement `2>/dev/null` pour taire les erreurs'],
    surfaces: ['agents/explorer.md'],
  },
  {
    // Le consultant tourne sur Fable 5.2 medium, en lecture seule, sans les CLAUDE.md : son en-tête le fixe.
    name: "l'en-tête du consultant",
    keywords: ['model: fable', 'effort: medium', 'tools: Read, Grep, Glob, Bash', 'omitClaudeMd: true'],
    surfaces: ['agents/consultant.md'],
  },
  {
    // Le README d'agents le range dans son tableau et donne le texte dit quand son lancement échoue deux fois.
    name: "le consultant dans le README d'agents",
    keywords: ['| `agents:consultant` |', 'Consultant indisponible : relu par moi-même.'],
    surfaces: ['agents/README.md'],
  },
  {
    // Le README d'agents décrit la même règle : il la suit quand elle change.
    name: "l'explorateur sans redirection, dans le README d'agents",
    keywords: ['(`>`, `>>`, `tee`)', '`2>/dev/null`'],
    surfaces: ['agents/explorer.md', 'agents/README.md'],
  },
  {
    // Une question de cadrage qui renvoyait au rapport (« voir section C2 ») avait dû être réexpliquée.
    name: 'la question de grilling lisible seule',
    keywords: ['Each question reads on its own: it restates in one or two sentences the fact or the finding it rests on'],
    surfaces: ['grilling/SKILL.md'],
  },
  {
    // Le tour entier avait été redonné à chaque rapport de sous-agent : trois exemplaires des mêmes questions.
    name: 'le rapport de sous-agent pendant un tour de grilling',
    keywords: ["When a sub-agent's report arrives while a round is open, give a short note of what the report brings to the open questions", 'only when the report changes it'],
    surfaces: ['grilling/SKILL.md'],
  },
  {
    // Une réponse « oui au 3 » était ambiguë : chaque tour demande une réponse par question, avec sa forme.
    name: 'une réponse par question à la fin d’un tour de grilling',
    keywords: ['Answer each question by its number, for example "1: a, 2: <name>, 3: b".', 'ask again, for the questions left without a sure answer only'],
    surfaces: ['grilling/SKILL.md'],
  },
  {
    // Dans un projet qui interdit les étiquettes, « Q<n> » s'écrivait quand même dans chaque question.
    name: 'le sujet de la question à la place de « Q<n> » quand le projet interdit les étiquettes',
    keywords: ['the subject of the question replaces "Q<n>" in the detail of each question', 'the table keeps its simple numbers'],
    surfaces: ['grilling/SKILL.md'],
  },
  {
    // Une carte de lancement écrivait des identifiants nus (un jalon, des entrées) dans un projet qui interdit ces étiquettes.
    name: 'la carte de lancement nomme les choses par leur nom',
    keywords: ['une chose se nomme par son nom (le jalon par son intitulé, une entrée par son sujet)', "son identifiant ne s'écrit que dans `entries`"],
    surfaces: ['skills/coo/SKILL.md'],
  },
  {
    // Une carte faisait lire en entier un dossier de référence de 56 Ko et nommait un dossier de notes sans son fichier.
    name: 'la carte de lancement donne le chemin exact d’un document',
    keywords: ["donne son chemin exact jusqu'au fichier et les sections à lire (leurs titres)", 'un fichier de note destiné à la mission se nomme par son chemin, pas par le dossier qui le porte'],
    surfaces: ['skills/coo/SKILL.md'],
  },
  {
    // Le cadrage d'une mission passe sur Fable 5.2 medium par le mod, jusqu'à la fin du découpage ; un `/model` tapé l'arrête.
    name: 'le cadrage sur Fable 5.2 medium',
    keywords: ['Fable 5.2 medium', 'fin du découpage', '`/model`'],
    surfaces: ['reference/effort-workers.md', 'skills/coo/SKILL.md', 'config/rules/agents.md'],
  },
  {
    // Plus de question d'effort au lancement d'un groupe : la ligne « Jugement » du ticket décide du xhigh ; les deux
    // questions d'avant, et la question unique d'avant elles, sont refusées partout.
    name: 'plus de question d’effort au lancement d’un groupe',
    keywords: ['Jugement : oui', 'xhigh'],
    surfaces: ['config/rules/flow-board.md', 'reference/effort-workers.md', 'README.md', 'hooks/effort.ts'],
    old: ['« xhigh (Recommandé) / high »', 'Fable 5.2 high (Recommandé) / Opus high', 'Opus xhigh (Recommandé) / Opus high'],
  },
  {
    // Le bouton « ↗ Fable » et le worker Fable qu'il lance, dits partout où l'on choisit le chemin : par ce seul bouton.
    name: 'le bouton « ↗ Fable » et le worker Fable',
    keywords: ['↗ Fable'],
    surfaces: ['config/rules/agents.md', 'config/rules/flow-board.md', 'reference/effort-workers.md', 'README.md', 'GLOSSARY.md'],
  },
  {
    // La tâche de jugement en Opus xhigh le temps du ticket, Fable seulement par le bouton ; le code et les revues sur Opus.
    name: 'la tâche de jugement en Opus xhigh le temps du ticket',
    keywords: ['Jugement : oui', 'xhigh', 'Opus'],
    surfaces: ['config/rules/agents.md', 'config/rules/flow-board.md', 'reference/effort-workers.md'],
    old: ['Worker de groupe flow-board pour un jugement de code', 'proposé à l\'utilisateur, jamais choisi seul ; tout le reste du code'],
  },
  {
    // En auto, jamais Fable, et xhigh par la ligne « Jugement » : chaque copie de la règle nomme les deux.
    name: 'jamais Fable en mode auto, xhigh par la ligne « Jugement »',
    keywords: ['Fable', 'xhigh', 'auto', 'Jugement'],
    surfaces: ['config/rules/flow-board.md', 'reference/effort-workers.md', 'reference/procedure-groupe-autonome.md', 'hooks/effort.ts'],
    old: ['ne propose jamais ni Fable ni xhigh', 'jamais Fable ni xhigh'],
  },
  {
    // Le détour de cadrage garde le modèle de la phase du curseur : Opus pendant le suivi des groupes.
    name: 'le détour de cadrage sur le modèle de la phase',
    keywords: ['détour', 'suivi des groupes', 'Opus'],
    surfaces: ['reference/effort-workers.md', 'skills/coo/SKILL.md'],
  },
  {
    // Les tickets de jugement au compte rendu : leur chemin (xhigh le temps du ticket, Fable 5.2 high dans un groupe
    // parti par « ↗ Fable », effort.ts) dit de même par le skill du compte rendu et le README, et par les faits (model.ts).
    name: 'le chemin des tickets de jugement au compte rendu',
    keywords: ['traités en xhigh le temps du ticket', 'sur Fable 5.2 high dans un groupe parti par « ↗ Fable »'],
    surfaces: ['skills/compte-rendu/SKILL.md', 'README.md'],
  },
  { name: 'le chemin des tickets de jugement au compte rendu, en anglais', keywords: ['run in xhigh while in progress, or on Fable 5.2 high when their group was launched by « ↗ Fable »'], surfaces: ['hooks/model.ts'] },
  {
    // L'avis du consultant en auto, avant de coder une décision prise seul hors cadrage, une fois par décision : la règle « Mode auto »,
    // la section « Worker autonome » de la procédure et le README.
    name: 'l’avis du consultant en auto avant une décision prise seul',
    keywords: ['de coder', 'une fois par décision', 'changement de conception', "l'avis du consultant"],
    surfaces: ['config/rules/flow-board.md', 'reference/procedure-groupe-autonome.md', 'README.md'],
  },
  { name: 'l’avis du consultant en auto avant une décision prise seul, en anglais', keywords: ['Before coding a decision you take alone outside the framing', 'once per decision', "ask the consultant's opinion"], surfaces: ['hooks/register.tsx'] },
  {
    // Un ticket qui bute après trois approches : la définition d'un essai, le replan écrit dans le ticket et l'avis du
    // consultant avant la troisième approche, dans la règle et la procédure d'un worker.
    name: 'le ticket qui bute : la définition d’un essai et le replan',
    keywords: ['un essai est une approche de correction, pas un lancement de tests', 'un replan dans le ticket', 'troisième approche qui suit cet avis', '« bloqué »'],
    surfaces: ['config/rules/flow-board.md', 'reference/procedure-groupe-cas.md'],
  },
  {
    // Sa relance au retour du groupe, dans la section 11 et la consigne du mode auto ; dans un lot sans groupes, « 🐞 Bug · worker ».
    name: 'le ticket qui bute : sa relance par « ↗ Fable » ou « ↗ xhigh »',
    keywords: ["Le ticket <id> bute après trois approches, la dernière sur l'avis du consultant. Pour le relancer : « ↗ Fable » (recommandé) ou « ↗ xhigh » sur le groupe <G>.", 'bute-<id>', 'replanifier-<id>', '🐞 Bug · worker'],
    surfaces: ['reference/effort-workers.md', 'hooks/register.tsx'],
  },
  {
    // Dans un lot sans groupes en auto, le manager s'arrête sur le ticket : une question bloquante sur ce ticket.
    name: 'le ticket qui bute dans un lot sans groupes en auto',
    keywords: ['stop on it and ask a blocking question on that ticket ({"waiting": [{"id": "bute-<id>", "ticket": "<id>"'],
    surfaces: ['hooks/register.tsx'],
  },
  {
    // « Once done, call the Skill tool with "code-review" » ne disait pas laquelle des deux revues de ce nom
    // (celle de Claude Code, celle de Matt) : la dernière étape de /implement renvoie aux consignes du tableau
    // de bord, qui l'emportent, et nomme la revue de Matt sans lui.
    name: 'la revue à la fin de /implement',
    keywords: ['its instructions say which reviews run and how', 'and they win over this line', 'call the Skill tool with "mattpocock-skills:code-review"'],
    surfaces: ['implement/SKILL.md'],
    // « code-review » seul, dans l'outil Skill, lance la revue de Claude Code : /implement nomme la revue à deux axes par son nom complet.
    old: ['Once done, call the Skill tool with "code-review" to review the work.', 'call the Skill tool with "code-review" (this plugin'],
  },
  {
    // « code-review » nommait deux skills : la règle commune cite la phrase actuelle de /implement (point
    // « Un commit par ticket ») et nomme chacun par son nom complet, comme l'entrée du glossaire qui les oppose.
    name: 'les deux skills « code-review », chacun par son nom complet',
    keywords: ['Otherwise, call the Skill tool with "mattpocock-skills:code-review" (this plugin\'s two-axis review).'],
    surfaces: ['config/rules/flow-board.md', 'implement/SKILL.md'],
    old: ['pas la revue intégrée de Claude Code', "c'est `/code-review` du groupe", 'call the Skill tool with "code-review" (this plugin'],
  },
  {
    name: 'l’entrée du glossaire qui oppose les deux skills « code-review »',
    keywords: ['**`/code-review` et `/mattpocock-skills:code-review`** :', 'est la revue de Claude Code : elle prend un niveau en argument', 'est la revue à deux axes du plugin mattpocock-skills (Standards et Spec)', '_Avoid_: code-review (nu)'],
    surfaces: ['GLOSSARY.md'],
  },
  {
    // Le dernier ticket d'un groupe sans correctif de revue n'a pas de commit suivant : sa ligne Status: part
    // dans le commit des correctifs de la revue du groupe, sinon dans un commit de clôture fait par le worker.
    name: 'le statut « fait » du dernier ticket d’un groupe',
    keywords: ['commit de clôture du groupe', 'jamais « done » dans un projet qui écrit « fait »'],
    surfaces: ['config/rules/flow-board.md', 'reference/procedure-groupe-ticket.md', 'README.md'],
    old: ['jamais à un commit de statut seul.', 'jamais dans un commit de statut seul.'],
  },
  {
    // Deux explorateurs avaient lu le même chemin, sur six explorations (cadrage de « Signal de vie »).
    name: 'l’explorateur déjà lancé, repris par SendMessage',
    keywords: ["une nouvelle question sur un domaine qu'un explorateur de cette discussion a déjà lu se pose à cet explorateur par `SendMessage` (son contexte gardé) plutôt qu'à un neuf, tant qu'il répond"],
    surfaces: ['config/rules/agents.md'],
  },
  {
    // Deux recommandations prises seul et un critère avaient contredit un invariant validé après eux, vus
    // seulement à la revue d'un groupe : un ticket très sensible dit sur une ligne contre quoi son invariant a
    // été relu (le pre-commit de ce dépôt refuse un ticket neuf sans elle, scripts/check.py).
    name: 'la ligne « Invariant relu » d’un ticket très sensible',
    keywords: ['says on a line of its own, starting with « Invariant relu : », against which series of recommendations already taken and which criteria its invariant was reread, and when'],
    surfaces: ['to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // Des workers avaient attendu des heures une question d'affichage que le cadrage pouvait poser : un critère
    // « rouge » contre une user story « ambre ». Les deux skills de cadrage et leurs étapes dans catalog.ts.
    name: 'les critères relus contre la spec et sa maquette',
    keywords: ['against the user stories and the decisions of the spec it carries out, and against the mockup it cites'],
    surfaces: ['to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    name: 'les états d’un affichage qui dépendent des données',
    keywords: ['the states that depend on the data (zero, one, several, no data measured, partial measurement, failed read)'],
    surfaces: ['to-spec/SKILL.md', 'to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    name: 'l’inventaire des genres de lignes d’une vue, à la spec',
    keywords: ['the inventory of the kinds of rows of the current view, read in the code (place, badge, colour, order)', 'a kind absent from the mockup becomes a question'],
    surfaces: ['to-spec/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    name: 'chaque texte affiché, fixé d’un coup à la spec',
    keywords: ['each text the spec has displayed (toasts, card details, stop and failure messages)'],
    surfaces: ['to-spec/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // Un changement qui donnait un sens neuf à une forme de texte (« <id>: … », « écartée : corrigée par <id> ») avait
    // manqué trois de ses écrivains (deux skills et une consigne du code). Les surfaces : les deux skills de
    // cadrage et leur étape explore de catalog.ts.
    name: 'les écrivains d’une forme de texte cherchés au cadrage',
    keywords: ['gives a new meaning to an existing text form (a prefix, a status, a fixed word)', 'the texts the code has an agent write', 'cite each writer found, with the search (the command and its result)'],
    surfaces: ['to-spec/SKILL.md', 'to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // Une spec citait des numéros de ligne faux dès le départ : elle nomme une déclaration, comme un ticket.
    name: 'une spec nomme une déclaration, pas un numéro de ligne',
    keywords: ['A spec names a declaration, not a line number', 'with the command the project gives to show a declaration when it has one'],
    surfaces: ['to-spec/SKILL.md'],
  },
  { name: 'une spec nomme une déclaration, dans catalog.ts', keywords: ['with the command the project gives to show a declaration when it has one'], surfaces: ['hooks/catalog.ts'] },
  {
    // Un numéro de série cité de mémoire était faux : il ne se cite que lu dans le résultat de la commande qui l'attribue.
    name: 'un numéro de série cité seulement une fois lu',
    keywords: ['only as read in the output of the command that assigned it', 'before that, the series is quoted by its title'],
    surfaces: ['to-spec/SKILL.md', 'to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // Un cadrage avait versé des lectures de plusieurs plages dans son contexte (400 k, 187 requêtes).
    name: 'les lectures de plusieurs plages confiées à un sous-agent au cadrage',
    keywords: ['several files, or several ranges of a large file, goes to a read-only subagent that returns a summary'],
    surfaces: ['to-spec/SKILL.md', 'to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // Un ticket de bug listait quatre causes tirées du code ; le worker avait établi par la trace que la cause 1
    // n'avait pas joué, puis corrigé la cause 1. Le découpage, la Phase 1 du diagnostic et leurs copies de catalog.ts.
    name: 'un ticket de bug daté nomme la trace à lire d’abord',
    keywords: ['bug ticket that has a dated occurrence names the trace to read first', '« drawn from the code » or « seen in the trace »'],
    surfaces: ['to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    name: 'un test rouge sur une hypothèse ne reproduit pas l’occurrence sans sa trace',
    keywords: ['red test written on a hypothesis does not reproduce the reported occurrence until its trace confirms that hypothesis'],
    surfaces: ['diagnosing-bugs/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    // Un gros module près du plafond du moteur : chaque ticket qui y ajoute du code dit où va ce code neuf.
    name: 'un ticket près d’un plafond de taille nomme le module de son code neuf',
    keywords: ['a module near a size ceiling the project controls names the module where that new code goes', 'the size of these modules is read before writing the tickets'],
    surfaces: ['to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    name: 'une cause réelle hors de la liste du ticket, une question au manager',
    keywords: ['une cause réelle hors de la liste du ticket', 'devient une question au manager', 'avant de corriger une autre cause'],
    surfaces: ['reference/procedure-groupe-cas.md'],
  },
  {
    // Un worker autonome ne monte au manager que les décisions qui restent bloquantes en auto : le cas y est nommé.
    name: 'une cause réelle hors de la liste du ticket, chez un worker autonome',
    keywords: ["Une cause réelle hors de la liste d'un ticket de bug", 'mission en mode auto comprise, avant de corriger une autre cause'],
    surfaces: ['reference/procedure-groupe-autonome.md'],
  },
  {
    // La commande qui montre la trace se nomme ; un worker ne lance jamais une ligne recopiée d'un ticket.
    name: 'la trace lue par la commande du projet, jamais par une ligne recopiée',
    keywords: ['never a command line copied from a ticket or a report', 'goes in only as the argument that command expects, checked against that form first (a value out of form stops and is said), then passed as one single-quoted argument', 'as the project documents it', 'never a free title'],
    surfaces: ['to-tickets/SKILL.md', 'diagnosing-bugs/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    name: 'un ticket de bug ne porte aucune ligne de commande à recopier',
    keywords: ['a command line to copy (the searches it quotes are evidence, not commands to rerun)', 'the session that works the ticket runs the trace command'],
    surfaces: ['to-tickets/SKILL.md', 'hooks/catalog.ts'],
  },
  {
    name: 'la trace lue par la commande du projet, dans le cas de la cause réelle hors de la liste',
    keywords: ['jamais par une ligne de commande recopiée d\'un ticket ou d\'un compte rendu', 'passé entre apostrophes en un seul argument', 'sa forme vérifiée d\'abord (une valeur hors forme arrête et se dit)', 'jamais un titre libre', 'ou par la reproduction (sans trace qui la confirme, la question la dit « reproduction de l\'hypothèse »)'],
    surfaces: ['reference/procedure-groupe-cas.md'],
  },
  {
    // Les critères de la tâche de jugement, sortis d'une ligne de neuf mille signes, sont une liste sous un titre stable :
    // la règle des lots, la consigne du découpage et le README la nomment par ce titre.
    name: 'la liste des critères de la tâche de jugement, nommée par son titre',
    keywords: ['« Critères de la tâche de jugement »'],
    surfaces: ['config/rules/flow-board.md', 'hooks/register.tsx', 'README.md', 'reference/effort-workers.md'],
    old: ['les critères de la section 11 de la procédure', 'by the criteria of the judgement task in section 11'],
  },
  {
    // Le paramètre `name` de l'outil Agent refuse l'espace et le point médian : un worker avait buté sur une erreur
    // de validation en « nommant » son relecteur. « Spec · <ticket> » est sa description.
    name: 'le relecteur « Spec · <ticket> » désigné par sa description',
    keywords: ['description « Spec · <ticket> »'],
    surfaces: ['config/rules/flow-board.md', 'reference/procedure-groupe-ticket.md'],
    old: ['nommé « Spec · <ticket> »', 'Nom du spécialiste : « Spec'],
  },
  {
    name: 'le relecteur « Spec · <ticket> » : sa description, et un `name` sans espace',
    keywords: ['« Spec · <ticket> »', 'le paramètre `description` de l\'outil Agent', 'son paramètre `name`, s\'il est donné, n\'a que des lettres, des chiffres, `_` et `-`'],
    surfaces: ['config/rules/flow-board.md', 'reference/prompt-relecteur.md'],
  },
  { name: 'le relecteur « Spec · <ticket> », en anglais', keywords: ['"description" parameter; its "name" parameter, when given, takes only letters, digits, "_" and "-"'], surfaces: ['hooks/catalog.ts'] },
  { name: 'la ligne « Jugement » décidée par la liste de critères que nomme le projet, dans /to-tickets', keywords: ['A « Jugement » line follows the criteria the project names', 'by that list\'s title'], surfaces: ['to-tickets/SKILL.md'] },
]


for (const consigne of CONSIGNES) {
  test(`${consigne.name} : chaque surface qui la recopie en porte les mots-clés`, () => {
    const missing = []
    for (const surface of consigne.surfaces) {
      const text = SURFACES[surface]
      if (text === null) continue
      for (const keyword of consigne.keywords) if (!text.includes(keyword)) missing.push(`${surface} : « ${keyword} »`)
    }
    assert.deepEqual(missing, [], `mots-clés absents de ${consigne.name}`)
  })
  // Une copie restée à l'ancienne formulation dans un fichier qui porte aussi la nouvelle passait le test à
  // mots-clés : les anciennes formulations d'une consigne sont refusées dans toutes les surfaces.
  if (consigne.old)
    test(`${consigne.name} : plus aucune surface ne garde son ancienne formulation`, () => {
      const stale = Object.entries(SURFACES).flatMap(([name, text]) => (text === null ? [] : consigne.old.filter(k => text.includes(k)).map(k => `${name} : « ${k} »`)))
      assert.deepEqual(stale, [])
    })
}

// Hors de la règle « Mode auto » des lots, les règles chargées dans toutes les sessions ne parlent du mode auto
// que par le renvoi au bloc de la consigne (et la définition d'un worker autonome) : une exception recopiée
// y ajoutait des centaines de mots qui ne valent que dans la discussion d'où l'auto agit.
const AUTO_RULES = ['config/rules/general.md', 'config/rules/asana-board.md', 'config/rules/flow-board.md']
// La ligne « Jugement » se valide avec le découpage en manuel et se déclare en auto : la phrase de la règle
// « Tâche de jugement », validée par Mathis le 13/11/2026, mot pour mot.
const AUTO_ALLOWED = [
  "En mode auto, le bloc « mode auto » de la consigne flow-board l'emporte",
  'ou par une mission en mode auto quel que soit son effort',
  'en manuel la ligne se valide avec le découpage, en auto elle se déclare',
  // La relance d'un ticket qui bute, validée par Mathis le 13/11/2026 avec le découpage, mot pour mot.
  'une ligne de texte en manuel, une question bloquante sur ce groupe en auto',
  // Les cases d'autonomie dans les puces de l'invariant d'un ticket et des pistes d'une rétro, validées par Mathis le
  // 20/11/2026 avec les six phrases des règles communes, mot pour mot.
  "En mode auto, quand la case d'autonomie « Invariant d'un ticket » est cochée, la session qui découpe écrit elle-même l'invariant d'un ticket en zone concurrence ou suppression et celui d'un ticket très sensible, et le déclare (règle « Mode auto ») ; elle n'affaiblit ni ne réécrit jamais un invariant déjà validé.",
  "ou après elle et avant la livraison dans une mission en mode auto dont la case d'autonomie « Relecture après la fusion » est cochée",
  // Le moment (c) de la règle « Demander l'avis du consultant », validé par Mathis le 19/12/2026 avec les phrases des
  // règles communes (question TEXTES), mot pour mot.
  'dans une mission flow-board en mode auto (règle « Mode auto »)',
]

test('les règles communes ne recopient pas les exceptions du mode auto, hors de la règle « Mode auto »', () => {
  const copied = []
  for (const surface of AUTO_RULES) {
    const text = SURFACES[surface]
    if (text === null) continue
    for (const line of text.split('\n')) {
      if (line.startsWith('- **Mode auto**')) continue
      let rest = line
      for (const allowed of AUTO_ALLOWED) rest = rest.split(allowed).join('')
      if (/mode auto|en auto\b|« ⚡ Auto »/.test(rest)) copied.push(`${surface} : ${line.slice(0, 80)}…`)
    }
  }
  assert.deepEqual(copied, [], 'exceptions du mode auto recopiées hors de la règle « Mode auto »')
})

// La note à Claude que cite le README (« Ce que Claude sait de ses requêtes ») est celle que rend `sentNote` :
// `effort-dit-a-claude.test.ts` épingle ce texte mot pour mot (`toBe`), et ce test compare le README à cette épingle.
test('le README cite la note à Claude telle que la rend sentNote', () => {
  const pinned = /toBe\('(flow-board : tes requêtes partent sur (?:[^'\\]|\\.)*)'\)/.exec(read('tests/effort-dit-a-claude.test.ts'))
  assert.ok(pinned, 'texte de la note introuvable dans effort-dit-a-claude.test.ts')
  const note = pinned[1].replace(/\\(.)/g, '$1')
  const line = read('README.md').split('\n').find(l => l.startsWith('**Ce que Claude sait de ses requêtes'))
  assert.ok(line, 'paragraphe « Ce que Claude sait de ses requêtes » absent du README')
  assert.ok(line.includes(`« ${note} »`), `le README ne cite pas la note : ${note}`)
})

// L'appel que le skill de rétro fait faire pour une piste pour mathis-plugins est rejoué contre le mod par
// `pistes-plugins-skill.test.ts`, sur sa copie mot pour mot : ce test vérifie que le skill porte bien cette copie.
test('le skill de rétro dicte l’appel que rejoue pistes-plugins-skill.test.ts, mot pour mot', () => {
  const skill = SURFACES['retro/SKILL.md']
  if (skill === null) return
  const copied = /const SKILL_CALL = `([^`]*)`/.exec(read('tests/pistes-plugins-skill.test.ts'))
  assert.ok(copied, 'SKILL_CALL introuvable dans pistes-plugins-skill.test.ts')
  assert.ok(skill.includes(`\`${copied[1]}\``), `le skill de rétro ne dicte pas cet appel : ${copied[1]}`)
})

// L'appel que le skill du COO dicte pour le prompt des pistes pour mathis-plugins est celui que rejoue
// `pistes-plugins-prompt.test.ts`, tel quel.
test('le skill du COO dicte l’appel « pluginPistes » que rejoue pistes-plugins-prompt.test.ts', () => {
  const call = '{"coordinate": {"pluginPistes": "prompt"}}'
  assert.ok(read('skills/coo/SKILL.md').includes(`\`${call}\``), 'le skill du COO ne dicte pas cet appel')
  assert.ok(read('tests/pistes-plugins-prompt.test.ts').includes(`JSON.parse('${call}')`), 'pistes-plugins-prompt.test.ts ne rejoue pas cet appel tel quel')
})
