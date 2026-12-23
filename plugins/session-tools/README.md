# session-tools

Petits mods de confort pour Claude Code, réunis dans un seul module (`hooks/register.tsx`).

Version actuelle : **0.27.0**. S'appelait `mods-mathis` jusqu'à la 0.17.0. Une installation existante de `mods-mathis` est à désinstaller (`claude plugin uninstall mods-mathis@mathis-plugins`), sinon les deux tournent ensemble et doublent boutons et chrono. Avant le passage dans `mathis-plugins`, ce mod n'avait ni README ni CHANGELOG : l'historique commence avec le dépôt. Historique des versions : [CHANGELOG.md](CHANGELOG.md).

## Ce qu'il fait

- **Pied du prompt** :
  - la durée de la dernière requête, c'est-à-dire de tout le travail fait pour répondre à un message (« requête » et « tâche de fond » sont définis dans le `GLOSSARY.md` du dépôt) : le chrono part à l'envoi du message et s'arrête quand le fil principal a fini **et** qu'aucune tâche de fond de la requête (spécialiste, commande shell, workflow) ne tourne encore. En attendant, il affiche leur nombre (`Réponse 2:14 · 1 en fond`) ; la coche ✓ dit que la requête est finie. Le retour d'une tâche de fond ne le remet pas à zéro. Un nouveau message de ta part fait partir un nouveau chrono, sans compter les tâches des requêtes d'avant ; une notification, une tâche planifiée ou le message d'une autre session n'en lancent jamais. Un serveur de fond garde le chrono en marche jusqu'au message suivant. Après une interruption (Échap), le chrono s'arrête si plus rien ne tourne, et reprend sans repartir de zéro si une tâche lancée avant l'interruption revient ;
  - la vitesse du modèle en tokens/s, calculée sur le temps de génération seul, sans les outils ni les spécialistes ;
  - le temps restant avant que le cache de prompt expire ;
  - l'heure.
- **Boutons** :
  - Réécrire partout : le brouillon du champ de saisie est réécrit en prompt par Sonnet, en effort low, avec une version du skill prompt-architect adaptée au mod (`hooks/rewrite-system.ts`), puis remplace le brouillon sans l'envoyer. La réécriture précise la demande seule (état final, exclusions, forme du livrable) et n'ajoute rien sur la manière de travailler (arrêts, compte rendu, suivi, délégation, contrôles), que fixent déjà la consigne de Claude Code et les CLAUDE.md. Une commande slash en tête reste au début, inchangée (le code ne passe au modèle que le texte qui la suit ; une commande seule n'est pas réécrite), et une réponse à une question de l'agent n'est que corrigée. Si le brouillon change pendant la réécriture, il est laissé tel quel. Sur 7 brouillons réels (octobre 2026, consigne de la 0.17.0, tarif public, sans cache), Sonnet a mis 5,6 s et coûté 0,05 $ par clic, sans perdre une demande ; Opus fait mieux (qualité 8,1/10 contre 7,2 pour Sonnet, notée par des juges Opus ; 7 inventions contre 20) pour 0,11 $, et Haiku, bien moins cher, a perdu 9 demandes ;
  - Effort auto, au terminal seulement (l'app desktop n'a plus ce bouton) : Sonnet, en effort low, choisit le niveau d'effort du brouillon avec une version du skill choix-effort adaptée au mod (`hooks/effort-system.ts` : pas de question, le brouillon seul), puis le demande par `/effort` avant l'envoi ; une notification donne le niveau demandé et sa raison. Deux plafonds : le bouton ne demande jamais `max`, qui reste à toi (règle « Jamais d'effort max » des règles communes ; une réponse `max` du modèle est ramenée à `xhigh`), et, par un choix propre au bouton, sur une session Haiku il ne monte pas au-dessus de `high` ; la notification dit chaque niveau ramené. Comme un `/effort` tapé, le niveau devient aussi l'effort par défaut des nouvelles sessions, et Claude Code peut demander de confirmer un changement en cours de discussion. Ses repères chiffrés sont ceux d'Opus 5.5. Un choix a mis 1,8 s et coûté 0,02 $ sur les mêmes 7 brouillons (0,03 $ avec Opus), du même avis qu'Opus 18 fois sur 21 ; changer d'effort en cours de discussion fait aussi repayer le cache du contexte ;
  - Fichiers (navigateur de `files-board`) et Diff, au terminal seulement, car l'app desktop a les siens.
  - Bandeaux, dans l'app desktop seulement : cache d'un clic tous les bandeaux au-dessus du prompt, ceux des autres mods compris (« Bandeaux ▾ »), et les remet au clic suivant (« Bandeaux ▸ »), le temps de la session. Un bandeau masqué par sa propre croix reste masqué : il se remet par sa commande (`/git show`, `/flow show`, `/ccstats show`, `/infos show`).
- **App desktop** : son pied est trop étroit, donc le chrono, les tokens/s et le cache passent dans un bandeau au-dessus du prompt, la ligne « Infos ». Elle commence par une barre grise et son nom, comme les bandeaux des autres mods, et finit par une croix qui la masque le temps de la session.
- **`/infos hide` et `/infos show`** (ou `/session-tools:infos`, connue dès le premier message) : masque ou remet la ligne « Infos ».
- **`/session-tools:start`** : un premier message qui démarre la session et tous les mods, avec leurs bandeaux, sans solliciter le modèle.

Le panneau Asana, qui vivait ici, est maintenant le plugin `asana-board`.

## Installation

Il est distribué par la marketplace `mathis-plugins` (dépôt GitHub `matwi5/mathis-plugins`, source dans `plugins/session-tools/`). Pour installer un poste et suivre le protocole de développement, voir le README à la racine du dépôt.

```bash
claude plugin install session-tools@mathis-plugins
```

**Prérequis** : Claude Code 2.1.286 ou plus récent, c'est-à-dire avec les mods.

## Développement

```bash
claude plugin validate plugins/session-tools
claude plugin test plugins/session-tools
```

Pour une nouvelle version, monter `version` dans `.claude-plugin/plugin.json` et dans l'entrée `session-tools` de `.claude-plugin/marketplace.json` à la racine du dépôt.
