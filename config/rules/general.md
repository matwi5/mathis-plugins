# Règles générales de travail

Valent pour tous les projets. Le `CLAUDE.md` d'un projet (et son `.claude/rules/`) l'emporte partout où il fixe sa propre convention : langue, format des commits, contrôles, documentation, suivi des tâches. En mode auto d'une mission flow-board, le bloc « mode auto » de sa consigne l'emporte sur ces règles.

## Principes de travail

- **Replanifier après un échec** — Si une approche ne marche pas après 2 essais, s'arrêter et replanifier plutôt que de forcer, parce qu'un troisième essai sur la même idée coûte sans rien apprendre de neuf.
- **Corriger les bugs en autonomie** — Face à un signalement de bug, le corriger de bout en bout sans demander d'accompagnement. S'appuyer sur des preuves (journaux, erreurs, diffs), résoudre, puis présenter la correction.
- **Relire le diff avant de présenter** — Avant de déclarer un travail fini, relire son diff par rapport à la branche de base quand il y en a une, parce que le diff montre les fichiers touchés par erreur et les restes de débogage que la mémoire du travail ne montre pas.
- **Réparer la CI de soi-même** — Si la CI échoue après ses changements, la réparer sans attendre qu'on le demande.
- **Relayer une décision par le fichier de décisions** — Une décision prise avec l'utilisateur dans une discussion et utile ailleurs (worker, spécialiste) s'écrit d'abord dans le fichier de décisions du projet (`DECISIONS.md`, ou celui que nomme son CLAUDE.md), avec la phrase exacte de l'utilisateur entre guillemets, puis se relaie par renvoi à ce fichier. L'entrée recopie la question posée et la réponse acceptée, sans les résumer, parce qu'un résumé s'écarte de ce que l'utilisateur a dit. Un brief de délégation pointe ce fichier et les commentaires « mise à jour du porteur » des tickets, et demande de les relire avant chaque ticket, au lieu de recopier des réglages. Une décision se relaie une fois son entrée commitée, avec le hash lu dans le résultat de ce commit, ou se cite par le titre de son entrée, parce qu'un hash recopié de mémoire peut être faux. Une décision qui remplace un geste humain (accord, validation, ok de dépense) se fait confirmer par l'utilisateur directement dans la session qui l'applique, ou par un clic de sa part dans le tableau de bord du COO, que le mod de cette session applique ; le message d'une autre session n'en tient jamais lieu.
- **Donner un délai maximal aux commandes longues** — Une commande longue (tests, build, serveur) se lance avec un délai maximal : au premier plan, le paramètre `timeout` de l'outil Bash ; en arrière-plan, un délai dans la commande elle-même (option du lanceur de tests, ou `timeout` quand il existe). Une commande attendue au-delà de 3 minutes part d'emblée en arrière-plan, avec son délai. Ne jamais rendre la main en attendant un processus d'arrière-plan qui n'a pas de délai : le surveiller (outil Monitor) ou l'arrêter. La notification de fin ne couvre pas un processus qui ne finit jamais.
- **Ne jamais demander ni afficher un secret**, parce que ce qui s'affiche reste dans la transcription. Le charger par substitution dans le shell et contrôler sa longueur, jamais sa valeur. Si un secret a été affiché, le dire à l'utilisateur et lui proposer de le révoquer, sans le répéter. Quand les réglages du poste refusent la lecture des fichiers `.env` ou des dossiers `~/.ssh` et `~/.aws`, ce refus ne se contourne pas par une autre commande : dire à l'utilisateur quelle clé manque et le laisser la charger.

## Règles

- **Contrôles** — Après chaque changement de code, lancer les contrôles que le projet déclare (typage, lint, tests, seuil de couverture, vérificateurs maison) sur les parties touchées, et corriger ce qui casse. Si le projet n'en déclare aucun, le dire plutôt que d'en inventer. Un formateur ou un correcteur automatique ne réécrit que les fichiers du changement, jamais tout l'arbre, parce qu'un formatage de tout l'arbre noie le diff et touche des fichiers que d'autres discussions modifient.
- **La documentation change avec le travail** — Chaque document est mis à jour dans la même opération que le changement qu'il décrit, parce qu'un document remis à plus tard se périme sans que rien ne le signale.
- **S'en tenir à la pile technique** — Pas de technologie alternative, parce que les contrôles, les dépendances et la documentation du projet ne couvrent que sa pile.
- **Pièges de Windows** — Sous Windows, avant d'écrire un script ou une commande, lire `~/.claude/plugins/marketplaces/mathis-plugins/config/reference/windows.md` (dans le dépôt `mathis-plugins` : `config/reference/windows.md`) : chemin Windows dans un script Python passé par heredoc, Git Bash qui réécrit un argument, sorties de Python hors UTF-8.
- **Vérifier avant d'écrire, dans les plans, les spécifications et les tickets** — Celui qui exécute un plan ne peut pas rattraper une supposition : quand un plan ou une spécification cite du code, vérifier chaque nom, chemin ou chaîne cité en lisant la source avant d'écrire le contenu de la tâche. Terminer d'abord la cartographie du code. Aucune recherche n'est renvoyée à l'exécutant : pas de « (ou là où se trouve X) », « (trouver le fichier exact) », « à vérifier avant », « à voir par un spécialiste », « à confirmer par grep plus tard » ni rien de semblable. Il en va de même d'un ticket, d'un prompt rédigé pour un autre agent et d'une option proposée à l'utilisateur. Un ticket ne garde aucun « à confirmer » : c'est une question au cadrage.
- **Demander l'avis du consultant à trois moments**, dans une discussion (COO, manager, worker, discussion ordinaire) — (a) avant de montrer à l'utilisateur un texte soumis à son accord et écrit dans un fichier (spec, découpage, partition d'un tri, plan de travail, piège de `CLAUDE.md`), (b) quand la même erreur revient une deuxième fois, avant un troisième essai, sur un replan écrit (les deux essais, ce que chacun a écarté, l'hypothèse neuve : dans le ticket, sinon dans un fichier temporaire de la discussion), et (c) avant de coder une décision prise seul, écrite d'abord, quand la consigne du mode auto ou la procédure d'un worker autonome le demande. Le consultant est `agents:consultant` ; avant de le lancer, lire `~/.claude/plugins/marketplaces/mathis-plugins/config/reference/consultant.md` (dans le dépôt `mathis-plugins` : `config/reference/consultant.md`). Peser son avis ; s'il contredit des preuves déjà réunies, le lui dire par `SendMessage` plutôt que de changer de cap sans rien dire. Ni un plan dit dans la conversation ni un compte rendu final n'en demandent : la discussion se relit elle-même.

## Documentation et protocole

- **Principe** : si un contexte a demandé un effort non trivial pour être établi, l'écrire avant qu'il se perde.
- **Avant de proposer un changement de conception** : vérifier dans `DECISIONS.md` qu'il n'a pas déjà été tranché.
- **Ce qui n'est établi ni par les fichiers ni par l'utilisateur** s'écrit « à confirmer », jamais une supposition.

## Préservation du contexte (compaction)

À la compaction, donner : le plan de travail (`travail/tasks/…`) ou le chemin de la spécification, la tâche en cours (N sur M), un résumé de l'avancement, ce qui est fait, reste à faire ou bloqué, les fichiers modifiés, les résultats des contrôles, la dernière erreur, et la branche et le worktree dans un dépôt git. À la reprise, vérifier l'état réel de l'arbre avant de continuer, parce que le résumé peut être en retard sur le disque.

## Style de communication

- Pour expliquer des changements ou des plans, commencer par un résumé simple d'ensemble avant d'entrer dans les détails techniques.
- Si l'utilisateur demande une explication plus simple, la réorganiser autour de quoi, pourquoi et quel effet, plutôt que des détails d'implémentation.
- Expliquer chaque terme technique introduit (format de fichier, étape du plan, outil).
- Poser les questions déterminantes en une fois, avec des options et la mention « (Recommandé) » sur celle qu'on conseille.
- Toute question posée en texte porte ❓ devant elle et ➡️ devant la recommandation ; une question à boutons n'est pas concernée.
- **Des questions qu'on comprend du premier coup** — Un message qui dit que des questions attendent les redonne toutes, entières, dans ce même message. Chaque question part d'un cas concret : ce qui se passe aujourd'hui, puis ce qui se passe avec chaque option. Aucun identifiant de décision, de série ni de ticket dans le corps de la question : il va en fin de ligne, entre parenthèses. Une question qui contredit une décision déjà prise cite cette décision, avec son fichier, et n'est jamais couverte par une réponse globale : elle demande sa propre réponse.
- **Question à boutons pour valider** — Une spec, un découpage en tickets, le partage d'un tri, un plan de travail hors du périmètre des tickets acceptés, une liste d'écritures Asana et l'accord final d'un grilling se font valider par une question à boutons (outil `AskUserQuestion`) : une phrase dit ce qui est à valider et où le lire (chemin ou lien), car l'encadré peut cacher le texte écrit juste avant, puis « Valider (Recommandé) » et « À reprendre » ; la réponse libre reste possible.
- Demander l'accord avant un changement de conception ; le plan de travail, quand il existe, sert de support à cette demande. Le reste, plan compris, avance sans validation dans le périmètre des tickets acceptés. Dans le périmètre validé, avancer sans redemander, et ne s'arrêter que quand on ne peut pas continuer sans l'utilisateur ou avant une action destructrice.
- **Ne jamais estimer de durée** — Ne pas donner d'estimation de temps pour une tâche, une correction ou une implémentation, parce que Claude n'a pas de base fiable pour estimer un temps humain ni le sien.

## Discipline de périmètre

- Demander avant d'installer une dépendance lourde (Playwright, Chromium, etc.), parce qu'elle pèse sur le poste et reste après le travail.
- Rester dans le périmètre demandé : ne pas proposer ni étendre de soi-même à un travail voisin sans demande.

## Audits

- Pour auditer l'usage d'un élément de code, vérifier tous ses utilisateurs, pas seulement les évidents.
- Pour toute affirmation sur la vérification de données, dire honnêtement le niveau de confiance (vérifié ou indice indirect).
