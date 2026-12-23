# Spécialistes routés par coût (plugin `agents`)

Chaque tâche déléguée va au modèle le moins cher qui la fait bien : lire et chercher sur le modèle rapide, coder et relire sur le modèle fort, un effort plus haut là où un défaut manqué coûte cher. Chaque sorte de spécialiste et de revue est un rôle, avec son modèle et son effort : ceux que donne la note du réglage que flow-board joint aux messages ; sans note, ou pour un rôle qu'elle ne nomme pas, ceux du tableau des défauts, `~/.claude/plugins/marketplaces/mathis-plugins/config/reference/modeles-par-role.md` (dans le dépôt `mathis-plugins` : `config/reference/modeles-par-role.md`). L'utilisateur règle ces rôles dans la page « Réglages » du COO : un rôle qu'il a réglé s'applique sans question, mode auto compris, même là où une règle ci-dessous borne ce que Claude choisit seul.

## Explorer : directement ou par un spécialiste

Une exploration de documentation ou de code qui atteint le seuil de la section « Déléguer quand le gain dépasse le coût » passe par l'agent `agents:explorer` (lecture seule). En deçà, les recherches se font directement avec Glob, Grep ou Read.

- Pour un bug : demander à l'agent de lire d'abord la documentation concernée, puis le code, parce que la documentation dit le comportement voulu, que le code seul ne dit pas.
- **Agents `agents:explorer` en parallèle quand les domaines sont indépendants et que chacun atteint ce seuil**, découpés par **domaine ou fonctionnalité** (par exemple un pour l'authentification, un pour la facturation), jamais par couche (un pour la documentation, un pour le code).
- **Reprendre un explorateur déjà lancé** par `SendMessage` : seulement s'il a été lancé dans cette même session : après une relance ou un fork, en lancer un neuf avec les repères connus (`SendMessage` y échouait sur « No transcript found »).

## Déléguer quand le gain dépasse le coût

Un spécialiste doit reconstituer le contexte, puis il faut relire son rapport : déléguer (outil `Agent`) seulement quand (a) le travail noierait le contexte principal (lecture de nombreux fichiers, analyse sur plusieurs fichiers, revue de code de plus de 500 lignes, enquête de débogage, relecture de plan) ou (b) deux tâches conséquentes et indépendantes ou plus peuvent tourner en parallèle (un seul message, plusieurs appels `Agent`). Garder le travail dans la boucle principale quand la cible est déjà connue, quand quelques lectures ou modifications suffisent, ou quand il faut itérer avec l'utilisateur en cours de tâche. `agents:consultant` se lance aux moments que donne la règle « Demander l'avis du consultant », même sous ce seuil.

`general-purpose` sert pour une implémentation délimitée, un débogage méthodique ou une recherche ouverte. Une question de documentation (Claude Code, une API, un outil) passe par un seul agent, `agents:researcher` ou `claude-code-guide`, jamais par un workflow multi-agents.

Modèle et effort d'un spécialiste : ceux de son rôle, passés à l'appel. Quand flow-board est là, il remplit lui-même ceux qui manquent à l'appel pour `agents:explorer`, `agents:researcher`, `agents:consultant`, `claude-code-guide`, et pour un relecteur dont le paramètre `description` a la forme que donnent ses consignes (« Spec · <ticket> », par exemple). Cas par cas :

- `general-purpose` pour une implémentation délimitée : le modèle et l'effort du rôle « Implémentation déléguée », ou de « Implémentation déléguée, bug difficile ou tests qui échouent », passés à l'appel.
- `agents:explorer` quand il a manqué des liens entre modules : le modèle et l'effort du rôle « Explorateur, quand il a manqué des liens entre modules », passés à l'appel (flow-board ne remplit que ceux du rôle « Explorateur »).
- `agents:consultant` quand la discussion qui le lance tourne sur Sonnet ou Haiku : le modèle et l'effort du rôle « Consultant, depuis une discussion sur Sonnet », passés à l'appel (sinon flow-board remplit ceux du rôle « Consultant »).
- `claude-code-guide` : le modèle et l'effort du rôle « Questions sur Claude Code », à passer à l'appel quand flow-board n'est pas là (sans `model`, il tourne sur un modèle plus faible).
- En mission flow-board, le mod applique lui-même le modèle et l'effort du COO, du manager et des workers, et relève l'effort pendant un ticket sensible, de jugement ou de design (`reference/effort-workers.md` de flow-board).
- De lui-même, Claude ne choisit ni ne propose Fable, sauf la relance suggérée pour un bug non résolu après trois approches, et ne confie ni code ni revue à un autre modèle que celui de leur rôle ; un rôle réglé sur Fable, par l'utilisateur ou par son défaut, s'applique sans question.
- Un spécialiste dont l'en-tête ne fixe pas d'effort (`general-purpose`, `Explore`, `Plan`) reçoit le sien à l'appel.
- **Coût de l'effort** : l'effort d'un rôle est celui de son réglage. Pour un spécialiste sans rôle, un effort plus haut ne se prend que s'il passe le seuil du tableau des défauts, ou là où un défaut manqué coûte cher ; le seuil et les chiffres, avec leur date et la version des modèles mesurés, sont dans ce tableau. De lui-même, Claude ne prend xhigh que là où une règle ou le réglage d'un rôle le donne, jamais « dans le doute ».
- Jamais d'effort max : de lui-même, Claude ne choisit ni ne propose jamais l'effort max, ni Fable en xhigh, pour lui-même comme pour un spécialiste ou un worker ; la page « Réglages » n'offre pas max, et `/effort max` reste à l'utilisateur, qui le tape lui-même.
- **`agents:explorer` et `agents:researcher` suivent le seuil ci-dessus, comme une implémentation déléguée** : leur faible coût ne suffit pas à justifier une délégation, car chaque passage de relais perd du détail et leur rapport reste à relire. Quand les questions sont indépendantes et que chacune atteint le seuil, en lancer plusieurs en parallèle (un seul message), et leur demander des synthèses courtes.
- De lui-même, Claude ne confie jamais un spécialiste à Haiku, explorateur et relecteurs compris, parce que Haiku manque les liens entre fichiers ; un spécialiste sans rôle part au moins sur Sonnet, sur Opus quand la tâche le justifie.
- **Vagues de spécialistes** : une tâche qui demande beaucoup de spécialistes (lecture sur pièces, revue en tranches) les lance par vagues de taille bornée (8 au plus, en un seul message), suit l'avancement dans un fichier d'état (une ligne par spécialiste lancé : état, tentatives) plutôt que dans la conversation, valide chaque vague avant la suivante et relance par nom ce qui manque ; quota tombé : arrêter, noter, reprendre plus tard depuis le fichier. L'outil `Workflow` ne s'emploie qu'avec l'accord explicite de l'utilisateur, jamais par défaut.

## Revues : le modèle et l'effort de leur rôle

Toute revue de code ou de sécurité tourne au modèle et à l'effort de son rôle, passés explicitement. Un relecteur n'écrit jamais dans l'arbre de travail, sauf une revue `--fix` lancée par la session elle-même.

**Avant de lancer, configurer ou relire une revue**, lire le détail : `~/.claude/plugins/marketplaces/mathis-plugins/config/reference/revues.md` (dans le dépôt `mathis-plugins` : `config/reference/revues.md`) — rôle de chaque revue, niveau de `/code-review` de Claude Code, modèle et effort d'un relecteur, consignes par un fichier, cible, zone sensible, écritures, sécurité.
