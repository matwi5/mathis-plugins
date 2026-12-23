# Reprise après compaction (procédure d'un worker de groupe)

Aide-mémoire du noyau `procedure-groupe.md` (dans le dossier de ce fichier), à relire après une compaction au lieu du noyau. Il n'ajoute aucune règle : chaque ligne renvoie à la section qui la porte.

## Retrouver son étape

- Le fichier de notes du compte rendu, `notes-compte-rendu.md` du dossier temporaire de la session : sa table ticket → chemin, puis l'état de chaque ticket (section 1).
- `git log --oneline <commit d'avant le groupe>..HEAD` : les tickets commités, et le commit des correctifs de chaque revue (section 2, point 9).
- La ligne `**Status:**` de chaque fichier de ticket, que le relais lit : « en cours » ou « fait » (section 2, points 2 et 9). Le relais porte déjà statuts, commits et tests (section 3).

## Les commandes de chaque ticket

- Contrôles du ticket : `scripts/check.sh --quick` ou `--test` dans le dépôt de flow-board (section 2, point 3).
- Instantané d'un ticket sensible : `node <dossier de flow-board>/scripts/snapshot.mjs <id du ticket> <fichiers>` (ou `--depuis-status <id du ticket> [<chemin>…]`), puis `--clean <id du ticket>` après le commit (section 2, point 6).
- Fichier de consignes : `node <dossier de flow-board>/scripts/consignes.mjs <fichier de ticket> <base>..<fin> <sortie>`, seul dans son appel (section 2, point 7).
- Sans `CLAUDE_JOB_DIR` : `--tmp <dossier temporaire de la session>` aux deux scripts, le même dossier (section 3, section 2, points 6 et 7).
- Constats d'une revue : `{"review": …}` de l'outil flow, une fois par revue (section 2, point 8).

## Redéposer ou relire

- Un rapport de relecteur reçu ou attendu avant la compaction : `node <dossier de flow-board>/scripts/rapports-specialistes.mjs <transcript de la session> --prefixe "<nom du relecteur>"`, jamais en fouillant le transcript (tête du noyau) ; celui de la revue d'un ticket ne porte que le chemin de son `constats.md` et un compte, et la commande donne ce fichier à la suite, tel que le transcript du relecteur l'a écrit.
- Les choix déclarés et les pistes : le fichier de notes (section 1) ; un relecteur encore attendu s'attend par sa notification (section 3).
- Le fichier de décisions, dans le clone principal, par ses titres puis par plages (tête du noyau, section 2, point 1).

## Où lire la suite

- Le ticket en cours : la section 2, dans `procedure-groupe-ticket.md`.
- Les règles de travail : la section 3, dans le noyau.
- Les règles d'une mission : `regles-mission.md` (tête du noyau).
- Le dernier ticket commité et relu : `procedure-groupe-fin.md` (sections 4 à 6).
- Un cas nommé (ticket qui bute, essai, poste sans Node, preuve du rouge) : `procedure-groupe-cas.md`.
