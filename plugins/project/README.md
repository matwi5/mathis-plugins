# project

Convention de projet et commandes git génériques, utilisables sur n'importe quel dépôt.

## Installation

Le plugin est distribué par la marketplace `mathis-plugins`. Pour installer un poste, voir le README à la racine du dépôt.

```bash
claude plugin install project@mathis-plugins
```

## Commandes

| Commande | Rôle |
|---|---|
| `/project:new [description]` | Initialise un projet : court entretien, puis `CLAUDE.md` (avec le protocole de session), `BRIEF.md`, `DECISIONS.md`, `ETAT_DU_PROJET.md`, `docs/`, `travail/tasks/` |
| `/project:audit [report]` | Audite un projet existant par rapport à la convention et aux recommandations actuelles (dont `/claude-api prompt-audit` sur les fichiers d'instructions), propose un plan de migration et l'applique après accord, puis vous fait lancer `/doctor`. `report` : rapport seul |
| `/project:commit [indice]` | Commit Conventional Commits rédigé à partir du diff, fichiers indexés un par un, secrets exclus |
| `/project:sync [base]` | Met la branche à jour avec son remote (rebase + autostash), ou avec la branche par défaut avec `base` ; fusionne au lieu de rebaser quand une autre branche locale, une étiquette ou un worktree porte les commits locaux à rejouer (un rebase les réécrirait sous elle), et le rapport les nomme |
| `/project:push` | Commit du reste, vérifications du projet, mise à jour du journal et des décisions, synchronisation (fusion au lieu du rebase quand une autre branche, une étiquette ou un worktree porte les commits locaux, comme `/project:sync`), push sans force, puis suivi de la CI du commit envoyé (par son identifiant complet) |
| `/project:pr [base] [--draft] [--auto]` | Ouvre la pull request vers la branche par défaut ou `base`, avec le modèle de PR du dépôt ou celui du plugin (section publique pour les notes de version + détails internes) ; auto-merge seulement avec `--auto`, si le dépôt l'autorise et avec sa méthode de fusion (sinon la PR reste ouverte et Claude dit quoi faire) |
| `/project:version [patch\|minor\|major\|ota]` | Montée de version SemVer sur tous les fichiers de version détectés, partie par partie dans un dépôt qui en a plusieurs (plugins d'une marketplace, paquets) ; un plugin Claude Code change ensemble son `.claude-plugin/plugin.json` et son entrée de `.claude-plugin/marketplace.json` ; se sert du script de version que nomme le `CLAUDE.md` du projet ; gère le choix natif ou OTA des apps Expo |

Toutes les commandes se lancent à la main (`disable-model-invocation`), car elles écrivent des fichiers ou agissent sur git, sauf `/project:commit`, que Claude peut aussi lancer de lui-même : un commit local se défait, le push reste au porteur.

`/project:push`, `/project:audit`, `/project:new` et `/project:version` commencent par une liste de tâches de Claude Code, une entrée par étape du skill, tenue à jour au fil du travail : le déroulé s'affiche toujours de la même façon, dans le terminal comme dans l'app desktop. Seule exception : `/project:push` sur une branche qui n'a rien à pousser (à jour avec son amont, arbre propre, aucune étiquette en attente) le dit en une ligne et s'arrête, sans liste de tâches (il suit encore la CI du dernier commit quand le dépôt en a une).

## Fins de ligne

Le gabarit `templates/gitattributes` fixe les fins de ligne d'un dépôt : LF partout (`* text=auto eol=lf`), CRLF pour les scripts de Windows (`*.cmd`, `*.bat`, `*.ps1`), les images courantes et les PDF en binaire. Sur un poste Windows en `core.autocrlf=true`, il fait taire « LF will be replaced by CRLF » pour les fichiers texte écrits en LF. `/project:new` l'écrit à la racine sous le nom `.gitattributes`, juste après le `git init` qu'il propose, quand le projet n'en a pas ; il ne modifie jamais un `.gitattributes` déjà là et ne lance aucune renormalisation. Dans un projet qui existe déjà sans ce fichier, Claude le propose une fois, quand une sortie de git montre cet avertissement ou que le porteur parle des fins de ligne, après l'opération git (`reference/git.md`, « Line endings »), et ne l'écrit que sur l'accord du porteur, un refus, noté dans le `DECISIONS.md` du projet, valant pour la suite ; la renormalisation des fichiers déjà commités (`git add --renormalize`) attend aussi son accord, et la configuration git du poste (`core.autocrlf`) n'est jamais touchée. Le gabarit ne porte pas de point en tête : nommé `.gitattributes`, il s'appliquerait au dossier `templates/` de ce dépôt.

## Convention

Décrite dans [`reference/conventions.md`](reference/conventions.md) : structure, rôle de chaque fichier, choix du mécanisme (`CLAUDE.md`, règles, skills, hooks), règles de rédaction des fichiers d'instructions (appliquées avec `/claude-api prompt-audit` et `/doctor`), recommandations Claude Code et Opus 5.5, migration des anciennes structures. Les tâches du projet vivent dans Asana (le projet de suivi de l'utilisateur) ; il n'y a pas de `TODO.md`.

## Contenu

```
project/
├── .claude-plugin/plugin.json
├── reference/        # conventions.md (la convention), git.md (règles git partagées) ; documentation.md, demarrage.md, compte-rendu.md (lus à partir du CLAUDE.md commun)
├── templates/        # modèles des fichiers générés, dont gitattributes (fins de ligne)
├── scripts/audit.py  # contrôles mécaniques, Python standard, lecture seule
└── skills/           # new, audit, commit, sync, push, pr, version
```

`scripts/audit.py` demande Python 3.8 ou plus récent. Sans Python, `/project:new` et `/project:audit` font les mêmes contrôles avec les outils de lecture de Claude Code.
