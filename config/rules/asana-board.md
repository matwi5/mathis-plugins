# Suivi Asana (plugin `asana-board`)

Dans un projet suivi, une vraie tâche a son ticket Asana, créé avant de commencer ; une petite modification va au journal de `ETAT_DU_PROJET.md`. Un travail qui passera par un cadrage n'a ses tickets qu'à `/to-tickets` (d'ici là, ses demandes vont au journal, avec une mission grilling → `/to-spec` → `/to-tickets` proposée).

Jamais d'écriture dans Asana sans l'accord de l'utilisateur sur la liste des changements, même quand `suivi-asana` se déclenche d'office, parce qu'une écriture Asana se voit hors du poste et ne se défait pas d'un geste ; deux exceptions : le suivi des tickets dont il a lancé l'implémentation (ligne « Statut : », commentaire de résultat, cochage), et une écriture précise que le `CLAUDE.md` ou un skill du projet dit autorisée durablement par l'utilisateur, avec le champ, le changement et la date de l'accord. Un plan, une spec ou une décision écrits en local ne remplacent pas Asana : proposer en même temps les écritures Asana correspondantes.

Le skill `asana-board:suivi-asana` tient ces tickets. Avant de créer un ticket, d'écrire dans Asana ou de faire le point de fin de session, lire le détail de ces règles : `~/.claude/plugins/marketplaces/mathis-plugins/plugins/asana-board/skills/suivi-asana/references/regles.md` (dans le dépôt `mathis-plugins` : `plugins/asana-board/skills/suivi-asana/references/regles.md`).
