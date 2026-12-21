# agents

Les trois spécialistes que le `CLAUDE.md` global fait utiliser à Claude. Un agent fourni par un plugin porte le nom du plugin en préfixe : on les appelle `agents:explorer`, `agents:researcher` et `agents:consultant` (paramètre `subagent_type` de l'outil `Agent`, ou `@agent-agents:explorer` dans le prompt).

| Agent | Rôle | Modèle | Effort | Outils |
|---|---|---|---|---|
| `agents:explorer` | Cartographier le code ou les fichiers d'un projet, en lecture seule, et en rendre une synthèse courte | Haiku | xhigh | Read, Grep, Glob, Bash |
| `agents:researcher` | Chercher la documentation (web, docs officielles, fichiers de référence) et répondre avec les sources | Sonnet | high | Read, Grep, Glob, WebFetch, WebSearch |
| `agents:consultant` | Rendre un avis en lecture seule avant qu'une discussion s'engage, d'après un fichier de consignes | Fable 5.2 | medium | Read, Grep, Glob, Bash |

`agents:explorer` démarre sans les fichiers `CLAUDE.md` (règles communes, `CLAUDE.md` du projet, mémoire) : son en-tête porte `omitClaudeMd: true` (Claude Code 2.1.271 ou plus récent), et son texte recopie les quatre règles qui lui servent : répondre en français, ne jamais afficher un secret, pas de `cd` dans un sous-dossier, et une commande simple par appel, sans `|`, `&&` ni `;`, un glob entre guillemets (dans un worktree, le garde-fou refuse une commande composée où paraît le mot git, et zsh refuse un glob sans guillemets : chaque refus coûtait un tour). Mesuré le 06/11/2026 sur trois explorations de la même question dans ce dépôt, sa première requête passe de 36 795 à 6 229 tokens, et aucun `CLAUDE.md` n'arrive plus dans son transcript. Sa consigne de lecture seule, en tête de son texte, lui interdit aussi toute redirection de sortie vers un fichier (`>`, `>>`, `tee`), seul `2>/dev/null` restant permis pour taire les erreurs : la sortie de chaque commande lui revient dans le résultat de l'outil (un explorateur, pourtant en lecture seule, avait écrit dans `/tmp/none`).

## Le consultant

`agents:consultant` donne à une discussion un avis d'un modèle au moins aussi fort qu'elle, avant qu'elle s'engage, à trois sortes de moments : avant de montrer à l'utilisateur un texte soumis à son accord et écrit dans un fichier (spec, découpage, partition d'un tri, plan de travail, piège de `CLAUDE.md`), après deux approches ratées sur la même erreur, sur le replan écrit avant la troisième, et avant de coder une décision prise seul, écrite d'abord. La règle « Demander l'avis du consultant » de `config/rules/general.md` dit quand le lancer ; ce README ne la recopie pas. Seule une discussion le lance (COO, manager, worker, discussion ordinaire) : ni un autre spécialiste, ni le consultant lui-même, qui n'a pas l'outil Agent.

La discussion lui écrit un fichier de consignes, dans le dossier temporaire de la session, jamais dans le dépôt, et en donne le chemin dans son prompt : le moment, la question posée, les fichiers à lire en entier (le texte, le fichier de décisions, le ticket et le diff pour un replan, le `CLAUDE.md` du projet pour une spec, un découpage ou un plan) et ce que l'utilisateur a déjà tranché, jamais un résumé de la discussion. L'appel porte la description « Consultant · <sujet> » (« spec », « découpage », « tri », « plan », « piège », « décision <id> » ou l'id du ticket qui bute), que l'onglet Agents de flow-board range sous « Autre ».

Son avis a une forme fixe : une ligne de verdict (« rien à reprendre », « à corriger » ou « bloquant »), puis cinq points au plus, du plus grave au moins grave, chacun avec ce qui ne va pas, sa preuve (un `fichier:ligne` ou la phrase citée) et ce qu'il propose, puis ce qu'il n'a pas pu vérifier. La discussion le pèse sans y être tenue ; un avis contredit par une preuve déjà réunie se discute avec le même consultant par `SendMessage`, son contexte gardé, plutôt qu'avec un neuf.

Son en-tête fixe Fable 5.2 en effort medium ; une discussion sur Sonnet passe à l'appel le modèle `opus` et l'effort `high`. Sans cet agent (plugin `agents` absent ou pas encore installé), un `general-purpose` le remplace, avec le même fichier de consignes et la consigne de ne rien écrire, le modèle et l'effort passés à l'appel. Un lancement qui échoue se réessaie une fois ; au second échec, la discussion relit elle-même et le dit, mot pour mot : « Consultant indisponible : relu par moi-même. ».

Comme l'explorateur, il démarre sans les fichiers `CLAUDE.md` (`omitClaudeMd: true`) et son texte recopie les quatre mêmes règles. Son contexte de départ sera mesuré au premier consultant réel, après la livraison : un `general-purpose` lancé sur Fable pour répondre un mot en avait consommé environ 79k.

Installation (marketplace `mathis-plugins`, voir le README à la racine du dépôt) :

```bash
claude plugin install agents@mathis-plugins
```

Le modèle et l'effort se surchargent à l'appel par les paramètres `model` et `effort` de l'outil `Agent` (règles du plugin, `config/rules/agents.md`).

## Limites d'un agent de plugin

D'après la documentation de Claude Code (`plugins/components`, « Frontmatter fields in plugin agents ») :

- champs pris en charge : `name`, `description`, `model`, `effort`, `tools`, `disallowedTools`, `skills`, `memory`, `maxTurns`, `background`, `isolation`, `color` ;
- champs ignorés pour des raisons de sécurité : `hooks`, `mcpServers`, `permissionMode`.

Un agent du même nom dans `~/.claude/agents/` ne le remplace pas : les noms diffèrent (`explorer` contre `agents:explorer`) et les deux coexistent. Ne pas en recréer dans `~/.claude/agents/`.

## Modifier un agent

Éditer `agents/<nom>.md`, monter `version` dans `.claude-plugin/plugin.json` et dans l'entrée `agents` de `.claude-plugin/marketplace.json` à la racine du dépôt, puis suivre le protocole du README du dépôt.
