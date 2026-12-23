# Historique des versions

Les versions suivent [SemVer](https://semver.org/lang/fr/) : un correctif monte le dernier chiffre, une fonctionnalité le deuxième. Chaque version précédente est sauvegardée dans `~/.claude/mods-archives/flow-board-<version>`.

---

## 0.94.0 — 2026-12-23

Six missions : « Modèle et effort par rôle », « Livraison sans dépôt distant », « Relève des managers et titres », « Bonnes pratiques Claude Code », « Tests du commit rapides et ciblés » et la première partie de « Découpage des pistes de rétro ».

### Ajouté
- **Modèle et effort par rôle** : la page « Réglages » de la vue Coordination a une section « Modèles et efforts », une ligne pour chacun des 31 rôles (COO, cadrage, manager, workers, revues, spécialistes, relances). Un clic change le modèle ou l'effort, un autre revient au défaut. Le réglage vaut pour tous les projets du poste, la synchro le porte aux autres postes, et chaque requête, chaque lancement de worker et chaque consigne de revue le suit.
- **Modèle ou effort tapé** : un `/model` ou un `/effort` tapé suspend le réglage du rôle dans cette discussion ; le bandeau le dit et « ↩ Réglage du rôle » y revient.
- **Ligne « Design » d'un ticket** : le découpage la demande ; le worker prend au moins l'effort du rôle de design pendant ce ticket et soigne le rendu.
- **Livraison sans dépôt distant** : dans un projet sans `origin`, la case « Livrer sans dépôt distant » de la page « Réglages » laisse « ▶ Livrer » poser la version, puis suivre les étapes du projet et le rangement, sans jamais relier ni pousser le dossier de travail d'office. La carte liste les commits depuis le début de la plus ancienne mission à livrer.
- **Numéros courts dans les titres** : une mission note son numéro ; sa discussion s'appelle « M51 <titre> » et ses workers « M51 · Groupe A · <thème> ».
- **Activité d'un worker** : ses appels d'outils comptent comme signe de vie, et un manager en auto dont la connexion a expiré envoie « /login attendu ».
- **Mise de côté** : une chose mise de côté pour une entrée de la feuille de route (« R49: … ») reçoit en réponse l'entrée visée, son état, ou l'absence de cette entrée.
- **Fusion d'un groupe** : le script s'arrête quand le groupe change un fichier chargé dans toutes les sessions ou les règles d'une mission, et repart avec `--regles-vues` une fois la relecture faite.
- **Pause de l'auto sur une lecture ratée** : le journal de la mission et l'outil flow nomment la lecture qui a raté et comment.
- **Scripts du compte rendu et du tri** : `rapport-lignes.mjs` compte les lignes d'un rapport, `tri-etats.mjs` les états d'un tri.

### Modifié
- **Règles d'une mission** : elles vivent dans `reference/regles-mission.md`, lu par les managers, les workers et le COO ; la règle commune des lots, chargée dans chaque session, n'en garde que l'essentiel (de 23 Ko à 4 Ko).
- **Cadrage** : il ne part plus sur Fable d'office, il suit le réglage de son rôle.
- **Découpage** : les faits vérifiés viennent d'explorateurs en lecture seule, la série de décisions s'écrit avant les tickets, et une partie de document citée par un critère est d'abord retrouvée.
- **Revues d'un ticket** : le relecteur écrit ses constats dans un fichier, avec le fichier et la ligne pour l'axe Spec aussi ; les zones de sécurité s'écrivent dans les consignes ; un ajout fait après la dernière passe est relu à son tour.
- **Questions à l'utilisateur** : chacune part d'un cas concret, sans numéro de décision ni de ticket, et un message qui en annonce plusieurs les redonne toutes.
- **Fusions** : elles se lancent en arrière-plan, puisqu'elles peuvent attendre leur tour dans la file des suites de tests.
- **Outil flow** : les descriptions des champs du COO sont plus courtes, et leur taille est mesurée à chaque contrôle.
- **« ▶ Livrer »** : le bouton n'est plus montré là où il ne pouvait que refuser, et le clic attend les messages déjà envoyés.

### Corrigé
- Un worker n'est plus jamais fermé d'après son seul titre : sans id noté, il faut une entrée unique du bon dossier.
- Un rapport validé qui attend sa livraison ne cache plus au COO sa tâche de rangement.
- L'approbation d'un lancement compare la fiche au texte exact que la discussion a écrit.
- Un compte rendu déjà cité en entier n'est plus recopié à chaque reprise.
- L'annonce d'un choix d'expérience ne se déclenche plus pour un nom de fichier de documentation ni pour un invariant réglé par sa case d'autonomie.
- Un arrêt de l'auto repris d'une autre copie ne compte plus comme une activité de la mission.

---

## 0.93.0 — 2026-12-21

Six missions : « Livraison, archivage et réveil », « Retours d'un projet sous Windows », « Siège du COO perdu dans l'app », « Avis du COO sur les pistes », « Mode par défaut des missions », « Retrait de l'advisor ».

### Ajouté
- **Lancement d'un worker par un script** : le tableau de bord écrit une fiche de lancement à côté de chaque brief, et le worker d'un groupe se lance au terminal par `node <script> <brief>` ; le script cherche lui-même `claude` dans le PATH. flow-board reconnaît cette commande comme un lancement et l'approuve en mode auto pour le seul groupe demandé, et rien d'autre.
- **Mode par défaut des missions** : un réglage par projet et par poste, choisi dans la page « Réglages » du COO, met en tête de chaque carte de lancement le bouton du mode choisi, colore « ⚡ Auto » d'une mission ouverte à la main quand il vaut « auto », et le COO le lit dans son relevé.
- **Avis du COO sur les pistes** : le bouton « ✦ Avis du COO » demande son avis sur les pistes en attente ; le COO les coche ou les écarte (`avis-keep`, `avis-drop`) seulement après la réponse tapée de la personne. « Écarter » une piste d'un clic, avec confirmation ; le brief d'une mission « Pistes de rétro » cite le dernier commentaire du COO ; « ✓ Clore la mission » quand il ne reste rien à découper.
- **Pistes pour mathis-plugins** : une rétro d'un autre projet les dépose à part, dans leur propre fichier sous `~/.claude` ; le relevé du COO dit combien attendent, et un bouton donne leur prompt prêt à coller.
- **Consultant** : les consignes générées demandent l'avis de l'agent `agents:consultant` à la place de l'advisor ; il est rangé « Autre » dans l'onglet Agents.
- **Réveil** : une mission en attente est réveillée quand sa dernière retenue se lève, même sans groupe fini ou par une écriture du COO ; la réponse de l'outil lui dit pourquoi elle a été réveillée et ce qui la retient encore.
- **Fermeture** : un `.venv` est jetable, un dépôt imbriqué jamais ; des fichiers ignorés s'acceptent par leur nom ; un worktree à HEAD détachée se retire quand rien n'est perdu ; une vieille branche de l'app non fusionnée est gardée et nommée ; une discussion de l'app se retrouve par son id de lancement ou son titre.
- **Revues** : l'instantané d'un ticket se prend d'après `git status` (`--depuis-status`) ; un dossier temporaire se donne par `--tmp` ; les consignes acceptent un chemin absolu sous le dépôt et joignent celles du projet.
- **Titres des workers** : « <mission> · Groupe A · <thème> », les anciens titres restant reconnus.

### Modifié
- **Siège du COO** : il reste à sa discussion, comme une mission ; la fin d'une discussion ne le libère plus.
- **Procédure d'un worker** : la section par ticket est coupée du noyau, et un aide-mémoire court sert à la reprise après une compaction.
- **Carte de lancement du COO** : elle nomme les choses par leur nom et donne le chemin exact d'un document.
- **Manager** : il ne relaie plus un point d'étape, relit son propre correctif et refait une écriture refusée.

### Corrigé
- L'id d'app d'une mission lancée par une carte est gardé jusqu'à sa fermeture ; une étape de livraison refusée s'arrête au lieu de rester « en cours » ; un lancement de groupes qui lève annule ses liens et le dit.
- « ✓ Archiver » : plus de marque « clic » depuis un id hors forme, une mission relancée n'est plus retenue, le bouton n'est plus montré pour la mission que montre la discussion du COO.
- Mode auto : la fin d'une discussion n'éteint plus l'auto d'une mission reprise ailleurs ; la pause laissée par une relance n'est plus perdue, et Claude apprend qu'elle est en pause.

---

## 0.92.0 — 2026-12-12

Une mission : « Découpage des pistes de rétro » (58 pistes de rétro en 41 tickets).

### Ajouté
- **Fusion d'un groupe par un script** : un groupe rendu se fusionne dans la branche de travail par un script qui ne fait que des avances rapides, sans rien forcer ni laisser de fusion en cours, et s'arrête sur une branche de travail réécrite.
- **Groupe renvoyé à son worker** : le manager peut renvoyer un groupe déjà rendu à son worker (marque « reparti chez son worker ») sans que l'auto s'éteigne ; le groupe se montre « en cours » dans la liste des agents du COO.
- **Fermeture** : la fermeture attend jusqu'à une minute qu'une session de worker occupée passe au repos ; un worker resté figé en « working » s'arrête avec l'accord de la personne ; la branche d'un groupe fermé après la validation du rapport est supprimée ; le bloc « Close now » vient en entier une fois, puis en une ligne de rappel.
- **Mode auto** : les questions d'expérience d'un worker sont groupées et il commite en attendant ; une vague de groupes retenue par un tour ouvert part à la fin de ce tour ; un choix déclaré que la réponse de la personne remplace est retiré ; une compaction s'ajoute à la fin de la spec ; la consigne cite les règles écrites.
- **Surveillance des workers** : un worker qui finit son tour avec un ticket ouvert est relancé ; le lancement d'un spécialiste ou d'un skill compte comme signal ; une alerte de silence déjà donnée tient après un redémarrage du manager ; consigne pour un worker hors ligne.
- **Compte rendu** : le manager peut donner son rapport par le chemin d'un fichier ; un rapport de plus de 60 lignes comptées est refusé ; `{"step": "facts"}` redonne les faits pendant le compte rendu ; les phrases changées des fichiers chargés partout sont toujours citées ; un critère coché cite la preuve du rouge de son test ; un instantané de revue resté devient une question du rapport.
- **Outil flow** : ses réponses nomment ce qui retient un groupe ; le relecteur Spec se désigne par sa description ; les critères de la tâche de jugement en liste titrée ; un worker renvoyé amène la branche de travail.

### Modifié
- **`register.tsx` découpé** en cinq modules de domaine (870 Ko, contre 1 042 Ko), loin du plafond du moteur.
- **Statut relayé d'un fichier de ticket** : relayé seulement quand l'outil a changé sa ligne de statut, jamais par une commande de lecture.
- **Relevé** : le total d'une liste coupée est dit ; le seuil du contexte joint est mesuré.

### Corrigé
- Trois signaux trompeurs de l'outil flow ; le chemin court du relais n'est plus montré quand le dossier de Claude est inconnu ; un identifiant de trace ne passe qu'en argument de sa commande, entre apostrophes et vérifié.

---

## 0.91.0 — 2026-11-24

Une mission : « Rétro chez le manager ».

### Ajouté
- **Rétro chez son manager** : la rétro d'une mission livrée dont la clôture attend sa discussion arrêtée se fait chez son manager, relancé au terminal par `claude --bg --resume` ; le repli en nouvelle discussion ne reste que quand la relance est impossible (app, session absente ou qui tourne, lancement trop vieux).
- **Fermeture à la fin d'une rétro** : la fermeture de sa discussion se lance d'elle-même une minute après la fin de la rétro, sans attendre un message au COO ; elle attend qu'un pas à pas déjà armé soit désarmé.

### Corrigé
- Un test de la vue des compléments n'est plus pris pour une clé d'API par gitleaks à l'export public.

---

## 0.90.0 — 2026-11-24

Sept missions : « Pistes de rétro du 20/11 », « Contexte et coût par mission », « Le COO propose les missions », « Vue Agents du COO », « Autonomie réglable du mode auto », « Rangement du COO sans oubli » et « Coordination visuelle du COO ».

### Ajouté
- **Vue Coordination refaite** : une page « Vue d'ensemble » remplace « À faire » et « Missions » ; chaque chose dans un rectangle à la couleur de sa nature, avec sa pastille ; le point en quatre tuiles ; un couloir par mission (état, workers, barre des tickets, frise des phases) ; bloc « Projet » et « Au départ · n ». Les pages Idées, À reprendre, Pistes et Réglages passent aussi en rectangles.
- **Objectif d'une carte de lancement** : une carte porte l'objectif de sa mission (240 signes au plus) et ne montre plus que lui ; une carte de rétro dit « recommandée » ou « facultative ».
- **Le COO propose les missions** : bouton « ✦ Proposer les missions » et section du skill du COO ; une carte porte les entrées de la feuille de route qu'elle couvre, contrôlées à la pose ; le COO range les cartes prêtes (`coordinate.order`) ; le relevé suit les entrées d'une carte. La liste des cartes passe en version 2 : une discussion du COO pas encore rechargée la voit illisible (`/reload-plugins`).
- **Onglet Agents du COO** : la liste des managers et de leurs workers (phase, état, compteur, spécialistes au travail) ; « ◆ Agents » de l'Historique ouvre le détail d'une mission, « ← Managers » ramène à la liste.
- **Autonomie réglable du mode auto** : cinq cases dans la page « Réglages » du COO (un fichier par projet et par poste, écrit par le seul COO) ; l'outil flow refuse un choix « Réglage : <case> : » dont la case n'est pas cochée ; la consigne nomme les cases cochées ; « Tranché seul d'après tes réglages » au premier clic « ⚡ Auto » ; case « Relecture après la fusion » ; le compte rendu range à part « Tranché par réglage » et « Phrases fusionnées sans relecture ».
- **Contexte et coût dans le compte rendu** : les faits donnent les discussions de la mission au format de `--discussions` ; le compte rendu recopie le bloc « Contexte et coût » du récap de stats-board, entre « Pistes » et « Documentation ».
- **Rangement du COO** : une tâche de rangement en tête du relevé, une à la fois, jugée en fin de tour, avec les choses remises et « Rangement : n à faire » dans la vue ; état « complète <id> » d'une chose mise de côté, rangée sous son entrée ; étape « rangement » à la fin de la livraison, pas à pas, avec « ▶ Reprendre à rangement » et « ✕ Finir sans ranger » ; « ✓ Archiver » vérifie ses fermetures.

### Modifié
- **Relevé du COO** sous 50 000 signes, sections réduites dans un ordre fixé et dites ; une mission close n'est notée relevée que sur une déclaration prouvée par ses ids.
- **Fermeture** : une branche réécrite est gardée « contenue par équivalence » ; une question ouverte ne retient plus la fermeture et reste chez le manager ; le mod calcule le chemin du relais ; en auto, le compte rendu attend questions et fermetures relançables, et le rapport les nomme d'abord.
- **Réveils et relances** : réveil de repli par la ligne ListAgents puis le titre ; worker relancé après l'annonce de compaction ; un worker reparti remplace lui-même sa note d'arrêt, et une session relancée efface sa fin gardée.
- **Champs gardés** : un bloqueur peut nommer le ticket d'une autre mission et se lève quand il dit « fait » ; la réponse du manager donne l'adresse « <nom> [ref] » de chaque worker.
- **Compteurs** : chez le COO, le compteur d'un groupe et celui de la mission comptent ce que le worker a relayé (le relevé donne les deux nombres).
- **Cadrage et revues** : revues nommées en entier, statut du dernier ticket, invariant relu face aux recommandations prises, porteur perdu et transition refusée comptés.

### Corrigé
- La pastille de la page Mission ne retombe plus à 0 quand un groupe est relancé.
- Un fichier de ticket nommé par un chemin relatif dans une commande qui change de dossier n'est plus relayé, et le worker en est prévenu.
- Une mission au skill inconnu ne fait plus tomber le relevé du COO.

---

## 0.89.0 — 2026-11-20

Cinq missions : « Revue du lot du manager », « Titres stables, questions jamais reposées », « Signal de vie des discussions », « Pistes de rétro auto gardé » et les groupes F à J de « Pistes de rétro du 16/11 ».

### Ajouté
- **Signal de vie des discussions** : le tableau de bord dit si le processus d'une discussion tourne encore ; la vue du COO montre une discussion arrêtée ; un worker apprend que la session arrêtée de son manager est une fin prouvée, et le manager est prévenu d'un worker muet sans compte rendu final.
- **Nuit** : la surveillance rouvre une mission en auto dont la discussion s'est arrêtée ; ses refus et les coupures du COO restent distincts.
- **Questions jamais reposées** : une question qui répète, sous un autre id, une question déjà répondue est refusée ; une réponse partielle ne fait reposer que le reste.
- **Titres stables** : une discussion n'est jamais nommée deux fois (marque durable), garde son nom quand le titre de la mission est corrigé, et son nom se revérifie à l'écriture.
- **Revue du lot** : un lot d'un seul ticket n'a pas de revue du lot (l'avis de sécurité reste demandé en auto).
- **Groupes** : l'outil flow dit, à l'envoi des groupes, lesquels peuvent tourner ensemble ; un groupe se fusionne par avance rapide seulement et se ferme par une seule ligne de suppressions enchaînées ; le manager dépose le compte rendu d'un worker privé de l'outil flow.
- **Cadrage en auto** : il cite les invariants sur les données avant de trancher seul, nomme la fonction qui écrit, tous ses appelants et les lecteurs de consignes ; un choix d'expérience déclaré en auto est rappelé comme une question.
- **Compte rendu** : les faits donnent les totaux de revue par groupe et les vraies durées des tickets ; les routes Recherche, Questionnaire et Réflexion vont jusqu'à la PR.
- Le pre-commit lit « in-progress » comme « doing » et refuse un `Status:` de ticket inconnu ; « rattachée à » porte le numéro court de la mission, vérifié par son titre.

### Modifié
- La demande de lancement d'un groupe est plus courte et donne la référence connue du manager, jamais présentée comme sûre au worker ; le worker reçoit le nom du worktree noté à l'envoi.
- Le brief des pistes remplace la ligne « geste du manager » sur `CLAUDE.md` ; le manager ne pose pas de question d'opposition du COO.
- Le guide des fichiers d'une mission s'ouvre sur l'endroit où lire son état.

### Corrigé
- Des revendications de mission à la même heure se départagent par l'id du processus.
- Un numéro que personne ne tient dans la table des numéros ne rattache rien.
- La note des vagues ne promet plus de vague ultérieure ni de regroupement.
- Les lignes de routes du README sont dérivées du code.
- Correctifs issus des revues des groupes.

---

## 0.88.0 — 2026-11-16

La mission « Auto gardé en attente », et les groupes A à E de « Pistes de rétro du 16/11 » (la suite partira dans une prochaine version).

### Ajouté
- **Auto gardé à la relance** : quand la discussion qui portait l'auto d'une mission est relancée sous son id, l'auto repart sans clic, pour l'allumage donné, au plus 24 h après la dernière activité et si rien d'autre ne l'a éteint ; une pause « plus rien ne peut avancer sans toi » reprend de même une fois les questions répondues ; la vue dit « ⚡ Auto · repris : discussion relancée ».
- **Réveil des missions en attente** : quand un groupe ou une mission finit, les missions en auto qui l'attendaient sont réveillées ; une mission rouverte la nuit peut reprendre son auto.
- **Relance sans reprise** : quand une relance laisse l'auto en pause, l'utilisateur en est prévenu.
- **Compte rendu** : les faits donnés au compte rendu regroupent les choix déclarés en lignes courtes, les choix en zone sensible à part.

### Modifié
- La pause d'une discussion arrêtée se dit « discussion arrêtée », et la vue dit pourquoi l'auto est reparti.
- Les consignes des skills et du mode auto sortent de `register.tsx` vers des modules (`decoupage.ts`, `auto-consignes.ts`) : le fichier repasse loin sous le plafond de 1 Mio du moteur.
- Un correctif de revue qui contredit une décision déjà prise devient une question ; les comptes rendus des relecteurs se relisent par script après une compaction ; une question de worker cite sa preuve.
- Les tests partagent une seule aide d'attente (`settle`).

### Corrigé
- Une réouverture de nuit n'est enregistrée comme reprise que depuis une discussion arrêtée.
- Le reste d'un groupe de choix se lit par ses lignes, pas par le fichier entier.

---

## 0.87.0 — 2026-11-16

Sept missions : « Fin de mission sans gestes », « Refonte de la vue Coordination », « Cartes de lancement perdues », « Pistes de rétro déjà corrigées », « Modèle et effort réellement utilisés », « Fable resté après le cadrage » et « Pistes de rétro du triage ».

### Ajouté
- **Vue Coordination en six pages** : boutons encadrés sur leur propre ligne, une ligne par entrée « À reprendre » (avec un titre court donné par le COO), seules les pistes qui attendent un choix sur la page « Pistes », numéros courts L12 / M12 pour les cartes et les missions, retenues à forcer en tête de « Ce qui t'attend », et choix de l'endroit de la feuille de route depuis la page Réglages.
- **Cartes de lancement** : plus de plafond ; la liste est gardée par projet et suit le siège du COO (les anciennes cartes de chaque discussion y sont copiées) ; « ✕ Retirer » sur une carte ordinaire prête ; une carte lancée est cachée de la vue et quitte le relevé une fois son idée passée ; une liste illisible est dite, et rien n'y est écrit.
- **Fin de mission** : carte de rétro pour toute mission close, lancée dans la discussion du manager (avec un repli quand aucune discussion ne la prend) ; la mission étudiée et sa rétro s'archivent à la fin de la rétro ; une mission close sans livraison s'archive depuis sa carte de rétro ; chaque archivage porte la marque du geste qui l'a fait.
- **Fermeture des discussions de manager** : le COO les liste dans son relevé et les ferme par une procédure, le clic d'archivage valant accord ; une demande unique pour les missions archivées sans marque.
- **Nuit** : la surveillance peut rouvrir une mission dont la discussion s'est fermée.
- **Modèle et effort réellement envoyés** : la barre et l'onglet Agents montrent ceux de la dernière requête du fil principal, et une note les dit à Claude.
- **Retour sur Opus** : hors du cadrage, une requête partie sur Fable sans que le mod l'impose est ramenée sur Opus (sauf le worker Fable).
- **Pistes de rétro déjà corrigées** : l'étape « Pistes » garde la trace d'une piste déjà corrigée sur la branche principale, et une mission « Pistes de rétro » peut écarter une piste de sa carte, la raison citant le commit ; le brief vérifie chaque piste avant son ticket et donne la date de son dernier texte.
- **Pistes de rétro** : la chaîne de transitions d'une piste se dépose en une fois ; les pistes d'une mission « Pistes de rétro » finie sont rendues ; des pistes validées dont la carte a disparu en reçoivent une nouvelle ; le COO relève une mission close sans montrer d'abord.
- **Pause de l'auto** : une pause qui reprendra d'elle-même se distingue d'un arrêt, avec un rappel court au lieu du bloc entier.
- **Fermeture d'un groupe** : le texte dit où lire le sessionId du worker et où reste son compte rendu.

### Modifié
- Le modèle Opus est écrit au lancement des workers de diagnostic, d'éléments et Fable ; un cadrage sur une session restée sur Fable reste en Fable 5.2 medium ; le bandeau ne nomme plus Fable une fois la session repartie.
- Les cartes de rétro ne comptent pas dans le plafond, y compris à la livraison.

### Corrigé
- Attentes de livraison : une mission inactive depuis les commits livrés n'est plus signalée ; dates bornées.
- Un archivage fait ailleurs est gardé sur une mission close affichée ; la fin d'une rétro est revérifiée juste avant l'archivage.
- Une carte de lancement sur un dossier qu'une mission porte déjà est refusée.
- Correctifs des revues des groupes de chaque mission.

---

## 0.86.0 — 2026-11-13

Deux missions : la fiabilité du tri (une mission qui part en `/triage` se déroule de bout en bout comme les autres) et « Pistes de rétro · découpage » (les pistes de la rétro « Répartition des modèles et efforts »).

### Ajouté
- **Étapes du tri** : la phase Triage suit le déroulé d'un tri en lot (huit étapes, dont Sensible et Partage), avec les consignes de cadrage, son propre bloc du mode auto et le partage du tri parmi les validations à boutons.
- **`/to-tickets` après un tri** part du seul `tri.md` de la mission, sans ticket envoyé pour une réponse pendant le tri.
- **Compte rendu d'un tri** : une section « Entrées triées » dit ce que devient chaque entrée ; le rapport fait aussi ce que les décisions de la mission lui demandent.
- **Feuille de route** : au lancement, les entrées « À reprendre » que nomme le premier message passent « rattachée à <mission> » ; au relevé d'une mission close et validée, le COO lit l'état « faite : » ; la vue Coordination montre les entrées rattachées, après les ouvertes, avec « Plus tard » et « Écarter ».
- **Worker arrêté** par une erreur qu'un nouvel essai ne règle pas : une note fixe sur la ligne du groupe.
- **Rappel du ticket en cours** : un worker qui code avant de passer son ticket « en cours » le reçoit (pas sur un fichier de ticket local).
- **Après le cadrage** : compaction du manager avant la première vague quand l'auto s'allume après le découpage, et pastille « tape /model opus » pour un manager resté sur Fable.
- **Consignes de revue d'un ticket** : le chemin du `SKILL.md` de code-review y est écrit (« non trouvé » quand il ne se résout pas sous `plugins/`).
- **Lancement d'un groupe Opus** : le modèle Opus est écrit dans la demande.

### Modifié
- **README** : l'index des notions devient un titre ; la section 7 de la procédure d'un worker renvoie au gabarit de revue ; sortie git redirigée et suite lancée avant le commit des correctifs nommées.
- **`setAside`** reste ouvert aux pistes du rapport, jamais au travail que la mission doit encore.

### Corrigé
- Un échec de tour n'attend plus derrière la file du relais ; une mission de tri dont le rapport ne se lit pas reste en attente ; correctifs des revues des groupes des deux missions.

---

## 0.85.0 — 2026-11-13

La mission « Répartition des modèles et efforts » : un ticket marqué « Jugement : oui » tourne en Opus xhigh le temps de ce ticket seulement ; Fable ne sert plus que par le bouton « ↗ Fable », ou sur suggestion pour un bug qu'Opus n'a pas résolu.

### Ajouté
- **Ligne « Jugement : oui/non »** sur chaque ticket (champ `judgment` de l'outil `flow`), gardée à la fusion comme les autres champs.
- **Opus xhigh le temps d'un ticket de jugement**, puis retour à l'effort calculé, avec un bandeau ; le xhigh ne vaut que pour le ticket en cours.
- **Ticket qui bute** : après trois approches ratées, il passe « bloqué » avec ses essais ; au retour, une relance est suggérée par « ↗ Fable » ou « ↗ xhigh ».
- **Mode auto** : l'advisor est consulté avant chaque décision prise seul.
- **Compte rendu** : il nomme les tickets de jugement, leur chemin et le coût de leur groupe.

### Modifié
- **Lancement d'un groupe** sans question d'effort ; jamais Sonnet pour un groupe de jugement ; Fable seulement par « ↗ Fable ».
- **Cadrage en mode auto** sur Fable 5.2 high (medium sinon).
- **Termes retirés** : les deux questions d'effort avant le lancement d'un groupe.

### Corrigé
- Correctifs des revues des tickets et des groupes A et B ; textes de lancement alignés sur la ligne « Jugement » et sur la relance d'un ticket qui bute.

---

## 0.84.0 — 2026-11-13

Les missions « Missions détachées de leur discussion » et « Pistes de rétro en tickets » : une chasse au bug va jusqu'à l'implémentation, la discussion fusionne son propre travail, les revues cherchent une classe de défaut partout, et la fermeture des groupes, l'instantané d'un ticket et la mise de côté coûtent moins d'appels.

### Ajouté
- **Chasse au bug** : après le diagnostic, la mission passe en Implémentation, son correctif écrit comme un ticket (zone sensible, invariant, étapes de revue d'un ticket) ; sans correctif, elle va au compte rendu.
- **La discussion fusionne elle-même son travail** de worktree, y compris un worktree dont `ExitWorktree` ne peut pas sortir.
- **`consignes.mjs --groupe` et `--securite`** écrivent les consignes de la revue d'un groupe et de la revue de sécurité.
- **`fermeture.mjs`** attend une session encore en train de s'arrêter et vérifie d'un appel les branches à supprimer (`--branches`, qui imprime la commande sans rien supprimer) ; le nom du worktree de chaque envoi est noté au lancement.
- **Mode auto** : une phase suivante que l'auto n'envoie jamais le met en pause en la nommant ; un tri est suivi de la phase Tickets, jamais d'un `/implement` sur un lot vide.
- **Lancement par le COO** : le texte de lancement donne le chemin de la feuille de route et vérifie `demande.md` en auto.
- **Cadrage** : avant de recommander, il cherche dans tous les fichiers de décisions du dépôt.

### Modifié
- **Revues** : une classe de défaut trouvée une deuxième fois se cherche et se corrige partout ; un critère manqué sans signal se corrige ; tout ticket sensible porte un invariant ; le relecteur d'un ticket vérifie aussi « What to build », les textes touchés et les choix déclarés ; passe « bogues » en xhigh pour un ticket qui décide ou garde une suppression ; une seule `/code-review` à la fois.
- **Relecteur** : son dossier d'essai va dans `$CLAUDE_JOB_DIR/tmp`, où l'outil Write passe.
- **Instantané d'un ticket sensible** construit dans un index temporaire, sans toucher l'index de la session.
- **Compte rendu** : les choix déclarés y sont comptés par origine au lieu d'être recopiés quand leur fichier existe.
- **Mise de côté** (`setAside`) : elle cite l'entrée existante de la feuille de route au lieu d'en créer un doublon.
- **Une mission qui suit une mission finie** reprend son titre.
- **Revue de sécurité désactivée** : le worker l'apprend dès le lancement.
- **Procédure du worker** : textes qui coûtaient un appel refusé corrigés ; deux cas rares de la section 3 passent dans l'annexe `procedure-groupe-cas.md`.
- **Session d'un groupe** notée même quand la sortie du lancement est filtrée.

### Corrigé
- Correctifs de revue des groupes et des tickets des deux missions ; tests chronométrés insensibles à la charge ; tout prédicat exporté de `hooks/` passe le corpus hostile.

---

## 0.83.0 — 2026-11-10

Les missions « COO plus autonome », « Missions détachées de leur discussion » et « Intégrer Fable 5.2 au workflow » : le COO coupe ou allume l'auto d'une mission, veille la nuit, tient la liste d'attente des rétros et transmet ses consignes aux managers ; une mission reste dans sa discussion ; le cadrage et les workers de jugement de code peuvent passer sur Fable 5.2.

### Ajouté
- **Auto depuis la vue Coordination** : « ✋ Couper l'auto » sur la ligne d'une mission (ou `coordinate.cutAuto` du COO), et « ⚡ Auto » puis « Confirmer » pour l'allumer, consommé une seule fois par la discussion de la mission ; la raison d'une pause est montrée.
- **Reprise d'une pause « plus rien ne peut avancer sans toi »** une fois ses questions répondues (« ⚡ Auto • repris : questions répondues »).
- **Surveillance de nuit** : `/flow-board:nuit` ou son clic l'allume ; le mod réveille le COO sur un blocage, le relevé gagne une section « Nuit », les gestes de nuit passent par `coordinate.nightOn` et `coordinate.night` (dont la réouverture d'une mission en manuel), et un résumé du matin dit ce qui a été fait et ce qui attend.
- **Liste d'attente des rétros** : les pistes des rétros vont dans une liste commune tenue par le COO (vue « Pistes en attente », mission « Pistes de rétro »), relue par chaque rétro avant de présenter ; choix de la commiter dans le projet.
- **Consignes du COO aux managers** : `coordinate.instruct`, écrite en série du `DECISIONS.md` de la mission et relayée une fois par son mod.
- **Fable 5.2** : champ `model: "fable"` de `delegate` (marque « worker Fable », posée au seul premier appel) ; le cadrage d'une mission tourne sur Fable 5.2 medium, un worker Fable sur Fable 5.2 high avec ses revues sur Opus ; repli sur Opus quand Fable est indisponible ; deux chemins de jugement au lancement d'un groupe (bouton « ↗ Fable »).

### Modifié
- **Une mission reste dans sa discussion** : elle ne se met plus en pause au chargement d'une autre discussion ni à la fin de la sienne ; la discussion relancée la retrouve (auto éteint) ; la reprendre ailleurs est un secours confirmé (« Confirmer (secours) ») ; le champ `resume` de l'outil ne sert plus qu'au passage de « 🐞 Bug · worker ».
- **Réouverture de nuit** par `claude --bg --resume` de la discussion de la mission, « pour le matin » si cette discussion tient une autre mission ou n'est pas connue.
- **Textes** : skill du COO réécrit (consignes, réponses directes, nuit, liste d'attente) ; règles « Mode auto » et « Pistes d'une rétro » ; raison de l'exception du worker Sonnet au moment (c) de l'advisor ; les anciennes formulations passent dans les termes retirés.

---

## 0.82.0 — 2026-11-09

Les missions « Fin de mission et livraison », « Retenues et vagues fiables » et « Durcir les scripts du dépôt » : une livraison du COO clôt ses missions sans les archiver, l'archivage et la rétro deviennent des gestes de la vue Coordination, le plan n'a plus qu'une livraison, et les retenues, les cartes de lancement et le relevé du COO ne se trompent plus sur les missions archivées, en pause ou rendues.

### Ajouté
- **« ✓ Archiver » et « ✓ Tout archiver (n) »** dans la vue Coordination : ils archivent les missions livrées montrées (ids et empreinte de la liste : une liste changée n'archive rien), jamais une mission dont une phase de livraison reste à faire ni la mission active de la discussion du COO.
- **« ✕ Retirer »** sur toute carte de rétro sans « ✓ Archiver », y compris celle d'une mission déjà archivée ; il remplace « ✕ Pas de rétro ».
- **Rattrapage des clôtures** : une clôture de livraison ratée se reprend à chaque relevé du COO, sans effet sur une mission déjà close comme livrée.
- **« Livrée par le COO le … »** dans la discussion d'une mission livrée (date lue au journal).
- **Archivage de la discussion dans l'app** d'une mission livrée, par `archive_session`, sur l'accord demandé en une ligne ou donné par `/flow archive on` ; jamais la discussion du COO ni une discussion encore au travail.

### Modifié
- **Une livraison du COO clôt chaque mission livrée sans l'archiver**, ouverte ou en pause ; elle reste close jusqu'à « Archiver » ou sa rétro. Les demandes de clôture s'écrivent sous le genre `closing` (l'ancien genre `close` se lit encore, sans archivage). Une mission livrée puis reprise ne repropose ni Version ni Push ; du travail relancé après la livraison rouvre ses phases et se livre à son tour.
- **Une mission livrée retient comme une archivée** : seul un groupe confié à un worker après le push, et pas clos, retient encore.
- **Rétro** : lancer la rétro d'une mission livrée archive cette mission (seulement si le lancement est bien parti) ; plus de carte de rétro pour une rétro livrée ; plus de suite « Rétro » nue dans la mission après une livraison du COO.
- **Plan du projet** : une seule livraison, après la dernière vague, qui nomme ses missions (`ProjectPlan.delivery`) ; une mission close n'y figure plus.
- **Textes** : skill du COO, README et consigne de découpage dits pour la clôture sans archivage, l'archivage et la rétro ; les anciennes formulations passent dans les termes retirés.

### Corrigé
- **Retenues** : une mission archivée ne retient plus par ses groupes rendus.
- **Relevé du COO** : il ne lit plus de travers les missions en pause, les groupes rendus et les missions retenues (une mission dont la suite est un groupe retenu est dite « rien à faire maintenant »).
- **Cartes de lancement** : une deuxième carte n'écrase plus la demande de la première ; une demande périmée n'est jamais renvoyée, et un clic de carte n'attend plus sans fin ; les lancements gardés sont relus dans le tour du clic.
- **Mode auto** : les groupes d'une rétro découpée sont lancés d'office.
- **Commandes pour le shell** : le dossier de la demande d'avance rapide et le chemin de transcript donné à `/retro` sont cités pour le shell ; `snapshot.mjs --remplace` refuse les liens symboliques.
- **CHANGELOG** : la ligne de la 0.80.0 sur une mission tenue ailleurs est corrigée.

---

## 0.81.0 — 2026-11-08

Les trois rétros de la nuit (« Économie d'usage », « Pistes de rétro en groupes », « Mode auto : tickets et code ») et les missions closes depuis la 0.80.0 : le relais compte chaque revue une fois, une question répondue ne se rouvre plus, un groupe se ferme par un script qui ne fait que lire, la procédure d'un worker se lit en un noyau et des annexes, et le cadrage s'appuie davantage sur le code lu.

### Ajouté
- **Groupe lancé hors de sa demande** : une session titrée comme un groupe, lancée par une autre commande que sa demande de lancement, est signalée sur la ligne du groupe (« arrête-le, puis relance-le depuis la demande ») et une fois par la réponse de l'outil ; la demande dit de ne lancer chaque worker que d'elle.
- **Script de fermeture d'un groupe** (`scripts/fermeture.mjs`) : il vérifie en lecture seule la session, le worktree, les branches et l'arbre, et rend un verdict (SÛR, DÉJÀ RETIRÉ, ATTENDRE, ARRÊT, ÉCHEC) avec le seul geste à faire ; la consigne « Close now » s'y remet et ne recopie la procédure entière que sans lui.
- **Quota de la discussion avant un xhigh** : la carte « Ensuite » qui propose de lancer un groupe et une carte du COO prête en xhigh affichent le quota restant ; sous « ↗ xhigh », la demande le fait citer en une ligne.
- **Référence du manager redemandée** après chaque démarrage, rechargement ou reprise, et gardée dans le fichier du relais et dans `$.store` (la plus récente des deux est lue) ; la réponse de l'outil dit si elle est écrite, refusée ou pas écrite.
- **Bloqueurs externes locaux** : chaque bloqueur garde la date de son dernier changement de statut (`statusAt`) ; la fusion de deux copies garde l'union et le statut changé le plus tard ; un bloqueur levé ne se rouvre que par un renvoi `"status": "todo"` ou sa tâche Asana décochée ; 150 bloqueurs au plus, une liste gardée n'est jamais rognée.
- **Rapports des spécialistes d'une session** : `scripts/rapports-specialistes.mjs` imprime, pour chacun (ceux d'un Workflow compris), son nom, son type, son modèle, son effort, s'il a fini et son rapport final ; la consigne de transcript de `/retro` le donne.
- **Consignes d'une revue écrites avant son relecteur**, par `consignes.mjs` dans un appel à part : le relecteur ne part qu'une fois lue la ligne « Consignes écrites : <chemin> ».
- **Champs inconnus nommés** : la réponse de l'outil `flow` dit les champs qu'elle n'a pas lus, protège les champs cités et montre les deux versions du mod quand elles diffèrent.
- **Carte de livraison** : elle prévient aussi d'une mission sans groupes, pas finie, dont des commits partiraient (une mission en pause n'en fait pas partie).
- **Tests** : tableau de fusion de chaque champ gardé (`champs-persistes.test.mjs`, `matrice-fusion.test.ts`), tests qui dépendent du stockage relancés dans l'autre mode (ligne « Stockage : les deux modes », lue par `scripts/check.py`), règles de rejeu, corpus hostile complet pour les gardes exportées, gabarits de test refusés quand une mission arrêtée garde un owner.

### Modifié
- **Procédure d'un worker de groupe en noyau et annexes** : `reference/procedure-groupe.md` garde l'en-tête et les sections 1, 2, 3, 7 et 8 ; les sections 4 à 6, 9, 10 et 11 passent dans `procedure-groupe-fin.md`, `procedure-groupe-sans-git.md`, `procedure-groupe-autonome.md` et `effort-workers.md`, sous leurs numéros, le noyau disant quand lire chacune.
- **Relais des revues** : une revue envoyée deux fois au même texte n'est comptée qu'une fois (clé facultative `review.ticket`) ; `review.form` compte à part les constats de la relecture du fond et de la forme, `review.bugs` tous les constats de chaque passe « bogues ».
- **Questions bloquantes** : renvoyer l'id d'une question déjà répondue ne la rouvre plus ; les questions du mod (`sans-suite:`, `relance:`) gardent leur cycle de vie.
- **Pas de `claude rm` sans compte rendu au relais** : la fermeture arrête la session et retire le worktree, puis garde la session jusqu'à ce que son compte rendu arrive ; la session des pistes d'une rétro n'a plus jamais `claude rm`.
- **Cadrage** : un critère se fonde sur une recherche citée (la commande et son résultat), y compris un critère sur les tests existants ; un ticket sensible nomme aussi les chemins qui lisent sa donnée pour décider ; le cadrage demande le tableau des formes d'un prédicat de rattachement et l'invariant « jamais compté deux fois » ; la ligne « Recherche » a une forme fixe ; la mesure de ce que charge une session se fait en session interactive.
- **Revues** : elles ne partent que sur des contrôles verts ; un correctif proposé s'applique en entier, sinon l'écart se déclare ; une faille corrigée en partie reste une question ; une régression est Important pour chaque relecteur.
- **Relecture du fond et de la forme** : elle recalcule les chiffres d'un rapport en relançant son script quand sa sortie peut aller dans le dossier du relecteur.
- **Mode auto** : aucune question « durcissement » ; un groupe « durcissement » proposé attend la réponse avant `complete`.
- **COO** : les exemples de son skill prennent un prénom neutre.
- **README** : qui écrit et qui lit chaque champ d'une mission (« Cycle de vie d'une mission »).

### Corrigé
- Une compaction de worker ne garde plus une régression déjà corrigée dans ses pistes.
- La réponse au worker nomme les fichiers de ses tickets ; le compte rendu lit les fichiers de suivi là où le `CLAUDE.md` les range.
- L'indication d'effort de la carte de lancement renvoie à `effort-workers.md`.

---

## 0.80.0 — 2026-11-07

Moins de dépense par mission : l'effort de chaque discussion et de chaque worker suit son rôle et son travail, un groupe sans logique part sur Sonnet, l'advisor reste aux discussions et la revue de sécurité se règle par projet. Le worker écrit moins pour son manager, et le manager garde mieux la main sur ses missions.

### Ajouté
- **Revue de sécurité par projet** : bascule « ⛨ Sécurité : activée / désactivée » dans la vue Coordination et sur la ligne de sécurité d'un groupe ou d'un lot, désactivée tant qu'elle n'a jamais été réglée. Désactivée, l'avis est toujours jugé et envoyé mais aucun relecteur ne tourne, et le compte rendu le dit. Le réglage vit sous le dossier personnel (`~/.claude/flow-board/coordination/`), le même pour toutes les discussions du poste ; un réglage illisible vaut « activée ».
- **Effort selon le rôle et la phase** : le mod impose l'effort de chaque requête : le COO en medium, le manager d'une mission à groupes en medium du découpage au compte rendu, high au moins ailleurs ; xhigh et max sont laissés. Le bandeau dit l'effort imposé et sa raison.
- **Effort calculé au lancement** : la demande de lancement écrit l'effort de chaque groupe (« effort calculé : medium », « high (<raisons>) », « xhigh, imposé ») ; « plusieurs modules » veut dire plusieurs modules de code (la documentation, `travail/` et `docs/` ne comptent pas).
- **Groupe sans logique sur Sonnet** : un groupe dont chaque ticket dit « Zone sensible : non » et « Logique : non » part en worker Sonnet high, qui confie chaque revue et lecture à un spécialiste Opus ; un groupe passé en xhigh reste sur Opus.
- **High pendant un ticket sensible** : un ticket sensible ne relève plus l'effort de lancement du groupe ; le mod du worker passe en high seulement pendant ce ticket (un ticket muet ou une lecture ratée comptent comme sensibles), et son bandeau le dit.
- **Brief écrit par flow-board** : au lancement d'un groupe, le mod écrit le brief de chaque worker dans le dossier temporaire du système ; Claude n'y ajoute que ce qui varie.
- **Compte rendu par son chemin** : un worker dont le compte rendu est déjà dans un fichier l'envoie par `reportPath`, lu sous son worktree ou son dossier de travail seulement.
- **Commits hors mission** : le COO signale « ⚠ main a reçu N commit(s) hors mission sur des fichiers du groupe … » quand la branche de travail reçoit des commits sur les fichiers d'un groupe en cours.
- **Fichiers des groupes en cours des autres missions** nommés dans la consigne d'un skill de code, avec le conseil de travailler dans un worktree en cas de recoupement.
- **Index « Décisions en vigueur »** en tête du `DECISIONS.md` d'une mission ; la compaction d'un worker garde les constats de revue pas encore appliqués.
- **COO** : état de l'archivage d'office dans son relevé ; index du README et note « le mod qui tourne est la version installée » dans le brief d'un worker du dépôt de flow-board.

### Modifié
- **Advisor** réservé aux discussions : aucun spécialiste ne le consulte, chaque consigne de relecteur le dit.
- **Revue de sécurité** en un seul agent, qui cherche et vérifie lui-même ses constats.
- **Textes de l'outil `flow`** raccourcis de 30 % (23 397 → 16 294 caractères), sans changer son schéma.
- **Un worker code la recommandation et continue** : seul un cas bloquant de l'auto retient le commit du ticket ; il n'écrit à son manager que pour une question ou son compte rendu.
- **Découpage** : un groupe tout sensible compte 3 à 4 tickets, le chevauchement avec les autres missions se vérifie, la question du cycle de vie se pose pour un champ gardé, ask-matt se relit avant de proposer un départ.
- **Passe « bogues »** avec `--max-findings all` ; un changement sans effet sur le comportement (commentaires, documentation, libellés, tests seuls) n'a ni passe « bogues » ni nouvelle passe.
- **Groupe « durcissement »** limité aux constats antérieurs de gravité moyenne ou plus ; les autres vont dans « À reprendre ».
- **Seuil de compaction du COO** porté à 450 000 tokens, et sa compaction attend une question posée n'importe où dans sa réponse.
- **L'auto attend une tâche externe** au lieu de se mettre en pause ; les types générés d'un mod ne bloquent plus la fermeture d'un groupe.
- **`snapshot.mjs --clean`** juge chaque fichier figé à part.
- Les puces d'effort des workers et « Après le compte rendu d'un worker » passent dans la section 11 de la procédure d'un worker de groupe.

### Corrigé
- **Reprise d'une mission** : un skill ne reprend plus qu'une mission née ou tenue dans la discussion ; une mission tenue ailleurs n'est jamais prise, même si le chargement peut encore la mettre en pause.
- **Worktree** : une discussion qui entre dans un worktree garde la mission du dépôt principal.

---

## 0.79.0 — 2026-11-03

Le COO arrive : une discussion par projet qui suit toutes les missions, les ordonne, relaie tes réponses et tes gestes, et livre sur ton clic. Le vocabulaire devient mission, manager, worker et spécialiste. Le mode auto ne t'arrête plus que pour ce qui est à toi.

### Ajouté
- **COO** (`/flow-board:coo`) : un seul siège par projet et par poste, à la racine du dossier principal du dépôt ; la prise la plus récente l'emporte, « ↻ Reprendre ici », « Laisser » ; libre après 30 minutes sans signe de vie. Le relevé d'état, calculé par le mod, est donné à son Claude à chaque message ; onglet « Coordination » et bandeau « ◆ COO · N missions · N t'attend ».
- **Feuille de route** : le COO la tient, le mod la surveille ; une entrée ou un ancien texte qui disparaît est montré avec sa dernière version et se remet d'un clic (« ↺ Remettre »), aucun bouton ne le laisse partir ; son endroit se choisit d'un clic (commitée dans le dépôt ou gardée sur le poste) ; une copie mise de côté est signalée.
- **Entre les missions** : fichier de coordination écrit par le seul COO et appliqué par chaque manager ; retenues d'un groupe qui touche les fichiers d'un groupe en cours d'une autre mission (« ⇥ Forcer ») ; « À reprendre » (ce qu'une mission met de côté, recopié dans la feuille de route et gardé jusqu'à ta décision) ; pistes de rétro déjà prises ailleurs ; signal « t'attend », notifié une fois.
- **Lancer et ordonner** : carte de lancement (boutons « Lancer » et « Lancer en auto », un clic qui ne sert qu'une fois en 10 minutes) ; plan des vagues du projet validé chez le COO (« ⏸ attend … (plan du projet) », « ⇥ Forcer (plan) ») ; vague lancée par le COO (« ⇉ Lancer la vague ») ; découpage qui connaît les fichiers que les autres missions toucheront encore.
- **Chez le COO** : réponses aux questions bloquantes et gestes de toutes les missions ; rapport lu et validé sur la version ouverte ; « ▶ Livrer » enchaîne version, push, PR et étapes du projet, chacune seulement si la précédente a réussi (« ↻ Réessayer », « ✕ Abandonner », « ▶ Reprendre à … ») ; décisions opposées entre missions posées en question ; rétro d'une mission livrée, pistes cochées chez le COO, les autres vers « À reprendre ».
- **Compaction** : en auto, une fois après un découpage (ou une rétro découpée) ; le COO se compacte seul au-delà de 150 000 tokens quand rien ne t'attend ; un worker se compacte à la clôture d'un ticket dès 450 000 tokens, au repos, puis repart ; consignes de compaction du rôle COO et du passage entre deux tickets.
- **Effort d'un manager** qui fait lui-même le travail d'un worker : la règle des workers, requête par requête, dite au bandeau.
- **`/flow archive on|off`** et l'interrupteur « Archivage d'office » de l'onglet Commandes : l'accord, donné d'avance, d'archiver les sessions de l'app que la fermeture a vérifiées.
- **`snapshot.mjs --clean <ticket>`** : supprime la référence d'instantané d'un ticket une fois son commit fait ; le dossier d'un relecteur vit dans le dossier git du worktree (`--dossier`, `consignes.mjs --relecteur`).
- **Lettres des groupes** : un plan dont les lettres contredisent l'ordre d'exécution est gardé, et l'outil nomme chaque écart.

### Modifié
- **Vocabulaire** : mission, manager, worker, spécialiste et affectation partout (libellés, journal, notifications, consignes, procédure, README) ; la notification devient « Mission <titre> : N question(s) t'attendent ». Aucun identifiant, champ enregistré, chemin ni commande ne change ; les anciens mots sont refusés par `check.sh` (`termes-retires.txt`), sauf les valeurs enregistrées gardées exprès.
- **Mode auto** : une question en zone sensible se tranche seule quand la recommandation respecte l'invariant validé et qu'elle est la plus prudente ; elle est déclarée « Zone sensible : … » et le compte rendu la range à part. Restent bloquants : un choix d'expérience, fixer ou affaiblir un invariant ou contredire une décision, une suppression sans retour ou une exposition hors du poste, une faille laissée, xhigh, une dépense ou une action externe.
- **Revue de sécurité** : conseillée seulement quand quelque chose franchit la limite du compte (secrets et jetons, dépendances et code tiers lancé, publication, réseau ou export public, droits des fichiers et accès) ; un fichier sous `~/.claude` écrit par une autre session du compte n'est plus une entrée hostile. Les revues de groupe et de lot signalent une valeur relue qui entre dans une commande ou un chemin.
- **Renommage de la discussion** : sans l'outil de l'app, `/rename <titre>` part juste après le tour où la mission naît.
- **Revue d'un ticket** : le relecteur suit `prompt-relecteur.md` sans charger le skill de revue ; l'advisor d'un worker autonome a deux moments nommés.

### Corrigé
- **Lancement refusé par l'app Desktop** : un `start_session` refusé dans un tour envoyé par le mod remet la même demande dans le prompt, une fois, avec un toast ; une vague du COO garde sa demande de même.

---

## 0.78.0 — 2026-11-01

Les revues d'un ticket suivent son niveau de sensibilité : moins de relectures en doublon, plus de xhigh d'office, et un classement vérifié deux fois.

### Modifié
- **Axe Spec seul pour un ticket sensible** : un ticket sensible ou très sensible (un ticket muet compte comme sensible) n'a plus l'axe Standards, que sa passe « bogues » refaisait ; il garde un relecteur de l'axe Spec seul, en high, nommé « Spec · <ticket> », d'après une variante du gabarit du relecteur. Un ticket hors zone sensible garde Standards+Spec en medium.
- **Une seule passe après la passe « bogues »** : elle relit tout ce qui a changé depuis l'instantané (correctifs et ajouts), une fois les deux revues du ticket revenues, et elle est sautée si rien n'a changé ; une violation de l'invariant qu'elle trouve encore se corrige, s'écrit en test et devient une question, sans nouvelle passe. Le script d'instantané imprime la plage de cette passe.
- **Classe de défaut** : trouvée une deuxième fois, elle se cherche partout et se corrige d'un coup, la recherche citée au compte rendu, sans passe de plus.
- **Revue de sécurité** : elle ne se conseille que si le groupe touche une zone de la liste de sa méthode (authentification ou permissions, secrets ou jetons, commande ou chemin construit à partir d'une entrée, suppression, données personnelles ou contenu de messages sur disque ; pas la concurrence seule), et tourne en high, recherche et vérifications comprises, une seule fois : plus de seconde passe sur les correctifs de la revue du groupe. Le critère high ou xhigh ne sert plus qu'à la passe « bogues ».
- **Groupe d'un seul ticket** : il n'a plus de revue du groupe, quels que soient ses drapeaux (ni bouton, ni envoi en auto) ; avec de la logique, en zone sensible ou muet, son avis de sécurité reste dû, jugé à la fin de son ticket, et le panneau l'affiche.

### Ajouté
- **Classement en trois questions** : `/to-tickets` fait répondre la ligne « Zone sensible » à trois questions (commande ou chemin construit à partir d'une valeur lue ailleurs, données gardées écrites aussi par d'autres, suppression) ; la session les repose avant chaque ticket et ne redescend jamais un niveau. Une session liée qui reclasse un ticket corrige sa ligne et le dit par une note ; la discussion principale renvoie le ticket avec `"sensitive": true`.

---

## 0.77.0 — 2026-11-01

Un lot lancé sans groupes, dans la discussion du parcours, se fait exactement comme un groupe : même procédure, même revue du lot, même avis de sécurité, même relance de l'auto. Le lien entre une session liée et son groupe est durci, et les consignes de cadrage et les scripts de session s'étoffent.

### Ajouté
- **Procédure d'un groupe pour un lot sans groupes** : sans groupes, la consigne d'`/implement` renvoie à `reference/procedure-groupe.md` (sections 1 à 5, 7, 8, 9), avec sa correspondance de lecture (« le groupe » se lit « le lot », dont la base est le commit d'avant son premier ticket) et cinq exceptions. Le compte rendu de la section 6 passe par `/flow-board:compte-rendu`. Claude lance lui-même la revue du lot et son avis de sécurité. Un plan de groupes enregistré en cours de lot est signalé une fois. Avec des groupes, rien ne change.
- **Revue du lot calculée** : un lot sans groupes est à relire quand tous ses tickets sont faits et qu'il n'a jamais été relu, ou qu'un ticket a fini après sa dernière revue. Il est dispensé quand aucun ticket n'est sensible ni n'a de logique. Le compte rendu attend que la sécurité du lot soit tranchée ; la ligne de sécurité du lot dit l'avis attendu, avec le bouton ⛨.
- **Note de revue du lot** : `/code-review` pendant l'Implémentation sans groupes reçoit la note de la revue d'un groupe (cible `<base du lot>..HEAD`, sans `--fix` si un ticket est sensible) et l'avis de sécurité au format d'un groupe, envoyé sans `"group"`, après le chargement de la revue.
- **Relance de l'auto pour le lot** : en mode auto, la revue du lot à relire part une fois par passage (`review:lot@<dernière revue>~<dernière fin de ticket>~<empreinte des tickets faits>`), même après un `complete` envoyé trop tôt ; puis sa sécurité conseillée (`security:lot@<revue>`). Rien ne part pendant une tâche de fond, ni quand une question bloque la phase, ni pour un lot dispensé. « ◆ Revue » et « ⛨ » posent la même clé, déjà démarrée.
- **Compte rendu en trois rubriques** : code antérieur au lot, pistes, ce que le CHANGELOG devra dire, avec ou sans groupes ; avec des groupes, repris des comptes rendus des sessions liées au relais.
- **Scripts de session** : `scripts/snapshot.mjs --staged` (instantané de l'index préparé) et `--remplace` (un seul correctif indexé sur la version indexée, reporté dans l'arbre) ; nouveau `scripts/consignes.mjs`, qui écrit le fichier de consignes d'une revue de ticket depuis le gabarit. La procédure de groupe (points 6 et 7) cite ces commandes ; message de commit par `git commit -F`.
- **Cadrage de `/to-spec` et `/to-tickets`** : la question du cycle de vie d'un champ persisté couvre aussi la lecture et l'écriture ratées, les bornes, l'effacement, une copie forgée et chaque transition de l'objet marqué. Un appel du moteur se vérifie d'abord (skill `plugin-authoring`), et une notification se spécifie avec ses surfaces. `/to-tickets` fait lire le code de chaque ticket sensible, dit « Logique : oui » pour une règle, une référence ou un skill, et relit chaque critère d'un ticket sensible contre son invariant à la validation. Le découpage des pistes d'une rétro reçoit les mêmes consignes.

### Modifié
- **Avis de sécurité du lot daté** : il ne compte que s'il suit la dernière fin de ticket et la dernière revue du lot. Seul un envoi `advised` ouvre un nouveau passage, qui repart de zéro (les anciens comptes vont au journal). Un `/security-review` tapé sans groupes date aussi l'avis ; tapé avant le `/code-review` du lot, il ne compte pas.
- **Fusion entre discussions** : la revue du lot et son avis de sécurité venus de l'autre copie ne sont repris que si elle a vu chaque ticket fini de la copie gardée ; sinon le lot est à relire (au pire une revue de plus). Une copie sans avis reprend celui de l'autre, daté 0.
- **Dates dans le futur** : un avis du lot daté de plus d'une minute dans le futur se relit 0 ; une fin de ticket future se relit maintenant ; une revue du lot future se relit « à refaire », sans rien effacer.
- **Comptes de revue au relais** : standards, spec et fixed suivent la borne des bogues (un entier de 0 à 10 000) ; une revue avec un compte hors forme est refusée en entier, et un compte gardé illisible n'est jamais réécrit.
- **Session nommée pour un groupe** : elle ne compte qu'au retour de ce groupe, même pour un ticket d'un autre groupe qu'elle a relayé ; une session sans nom de groupe se rattache par ses tickets.
- **Revues allégées** : une règle commune, une référence ou un skill a toujours de la logique ; le test de cohérence des consignes le vérifie.

### Corrigé
- **Fichier des choix déclarés** : il cite le titre du parcours neutralisé et ne lève plus d'exception sur un titre relu qui n'est pas un texte.
- **`isoMinute`** : une date négative s'écrit « date inconnue ».
- **Marque de suppression des branches** : elle lit les fermetures par `readClosing` ; `keepClosings` ne masque plus son paramètre ; le test anti-cycle voit tous les imports.
- **Hooks Notification** : la consigne dit qu'ils tournent encore sans terminal, l'app desktop comprise.

---

## 0.76.0 — 2026-11-01

Le mode auto prévient Claude avant son premier envoi : allumé en cours de phase, il ne lance plus l'étape suivante tant que Claude n'a pas reçu sa consigne et déclaré ses questions ouvertes.

### Ajouté
- **Claude prévenu de l'allumage** : aucune étape ne part d'un allumage (le second clic, rallumage compris) avant que Claude en ait reçu la consigne : par un skill chargé dans son propre fil (appelé par Claude ou tapé, jamais forké, intégré à Claude Code ni préchargé dans un sous-agent), qui porte alors la consigne de relecture et le bloc de la phase en cours, ou par l'avis « auto allumé » de la réponse suivante de l'outil, donné une fois et à Claude seul. La consigne lui demande de relire son dernier message, de déclarer en `waiting` les questions ouvertes des six catégories, de trancher les autres par sa reco (sauf les questions d'intention d'un cadrage) et d'envoyer au tableau de bord le travail déjà accepté.
- **Message de consigne au repos** : au second clic, à « ↻ Renvoyer » ou à la fin d'un tour où Claude n'a pas été prévenu, le mod lui envoie lui-même la consigne, un message par allumage ; la fin du tour de ce message fait décider l'auto. Parti d'un geste, cette décision n'envoie que ce qui peut partir, sans la pause « plus rien ne peut avancer sans toi ».
- **Pause « Claude pas prévenu »** : un message de consigne refusé met l'auto en pause, avec sa notification ; deux clics le rallument.

### Modifié
- **Rallumé au repos** : l'auto n'envoie plus la suite tout de suite ; il prévient d'abord Claude. L'état « prévenu » vit en mémoire du mod : après `/reload-plugins`, Claude est prévenu une fois de plus.

### Corrigé
- **Avis « auto éteint »** : un appel de l'outil par un sous-agent ne le consomme plus ; il va à Claude.

---

## 0.75.0 — 2026-11-01

Revues moins chères là où elles suffisent, comptes de la passe « bogues » remontés des sessions liées, et un modèle allégé de son lien et de son relais.

### Ajouté
- **Comptes de la passe « bogues » d'une session liée** : les constats et corrigés qu'elle envoie (`bugs` dans `review`) passent au relais et au journal du retour de son groupe, avec l'alerte « constats > corrigés » ; un `bugs` illisible est ignoré des deux côtés, et la réponse le dit.

### Modifié
- **Effort des revues d'un ticket** : le relecteur des axes Standards et Spec tourne en medium pour un ticket hors zone sensible, en high pour un ticket sensible (consigne de `/implement`, `procedure-groupe.md`, `prompt-relecteur.md`).
- **Revue de sécurité** : high dans le doute entre high et xhigh (`reference/revue-securite.md`), avec le coût de xhigh écrit dans la méthode ; la passe « bogues » qui suit ce critère en hérite.
- **Remaniement sans changement de comportement** : le cycle de vie du lien d'un groupe (`hooks/link.ts`), le relais des sessions liées (`hooks/relay.ts`) et de petits utilitaires (`hooks/basics.ts`) sortent du modèle ; une seule liste des champs qu'un groupe garde quand son plan est renvoyé ; un test refuse un cycle d'import entre ces modules.

### Corrigé
- **Relais** : une partie perdue qui ne doit pas être renvoyée est signalée, jamais retrouvée par son texte.

---

## 0.74.0 — 2026-10-31

Mode auto d'un parcours : allumé en deux clics, il enchaîne cadrage, spec, tickets, groupes et revues jusqu'au rapport, et s'arrête sur les questions qui t'attendent.

### Ajouté
- **Mode auto** : bouton « ⚡ Auto » de l'onglet du parcours (deux clics pour l'allumer, un pour le couper), bandeau « ⚡ Auto · en cours », « attend ta réponse (N) » ou « en pause : <raison> ». L'état est propre à chaque parcours et se fusionne date par date : une copie en retard, une fusion ou une lecture ratée ne le rallument jamais. La date du « Confirmer » se garde aussi dans le stockage du mod, liée à la discussion et au processus : après un redémarrage, l'auto se met en pause « allumage non confirmé ici ». Éteint par la mise de côté, la clôture, l'archivage, la fin du parcours ou de la discussion, le rapport prêt ; pause déduite après un `/clear`.
- **Envoi de la suite** : à la fin d'un tour, la phase suivante (`/to-spec`, `/to-tickets`, `/implement`, `/flow-board:compte-rendu`) part seule par `$.command.run`, une seule fois : sa marque est écrite dans le fichier de parcours avant l'envoi, jamais coupée, fusionnée par union. Un envoi resté sans suite devient une question avec « ↻ Renvoyer ». Pauses « quota atteint », « écriture du parcours ratée », « plus rien ne peut avancer sans toi », « deuxième échec du groupe <id> », « limite de 200 choix atteinte ».
- **Groupes en auto** : la vague prête part par le texte de « ⇉ en parallèle » ou « ↗ Session liée », la suivante une fois la vague en cours close ; revue du groupe et revue de sécurité conseillée au retour, une fois chacune par envoi ; un renvoi unique, puis une question ; le compte rendu une fois le lot clos. Les sessions liées d'un parcours en auto sont autonomes à tout effort, jamais en xhigh.
- **Questions bloquantes** (`waiting` de l'outil) : listées avec ce qu'elles bloquent (une phase, un groupe ou un ticket), 50 ouvertes au plus, fusionnées une par une avec les traces de leur retrait (100) ; notification locale au texte fixé, sans le texte de la question.
- **Origine des choix « décidé sans toi »** (`origin`) : reco prise, validation sautée, choix de session liée ; le compte rendu les regroupe par origine. Un parcours qui a été en auto ne coupe aucun choix avant la validation du rapport.
- **Consignes du mode auto** : un bloc à la fin de la consigne de chaque skill d'un parcours en auto (recos prises et validations sautées déclarées, six catégories en questions bloquantes, `PushNotification` au texte fixé).
- **Procédure des sessions liées** : une liste de tâches, une par ticket, plus la revue du groupe, la sécurité et le compte rendu.

### Modifié
- **Revues d'un groupe renvoyé** : un groupe déjà relu qui part en session liée perd cette revue et son avis de sécurité (cités au journal) et demande les siens ; un avis ou un `reviewed` arrivés pendant cet envoi sont refusés jusqu'à son retour. Les boutons « ◆ Revue du groupe » et « ⛨ Revue de sécurité » posent la marque de l'auto. Un `/code-review` lancé ici ne marque relus que les groupes finis ici.

### Corrigé
- **Valeurs relues du fichier de parcours** : les ids de parcours, de groupe et de session, la branche par défaut, les titres, la raison d'une fermeture et les ids de questions n'entrent plus bruts dans les textes soumis ni dans les réponses de l'outil : forme vérifiée, échappés ou neutralisés ; hors forme, rien ne part.
- **Traces de retrait** : pour un parcours dont l'auto est allumé d'une discussion, seules les traces « ↻ Renvoyer » et « répondue » qu'elle a écrites retirent une marque ou une question, et son entrée d'une question l'emporte : une copie forgée ou rejouée ne fait rien repartir ni ne libère une question.
- **Trace de suppression** : mal formée ou datée à plus d'une minute dans le futur, elle n'efface plus un parcours vivant.
- **Lecture ratée du fichier de parcours** : elle éteint l'auto au lieu d'écraser le fichier avec une copie où il est allumé.

---

## 0.73.0 — 2026-10-31

Les pistes d'une rétro se découpent en tickets depuis le tableau de bord ; le relais garde ce qu'envoie une session liée ; durcissement des revues, des ids et de la fermeture.

### Ajouté
- **Découpage des pistes d'une rétro** : le bouton « ✂ Découper N pistes en tickets » met une demande de découpage dans le prompt (1 à 3 pistes voisines par ticket, une piste sensible seule, 5 tickets par groupe, un seul groupe permis, validation à boutons, un seul appel) et n'enregistre rien ; étape « Découpage » de la Rétro.
- **Un fichier de relais par session liée** : chaque session écrit le sien (l'ancien fichier commun est encore lu, plus jamais réécrit), effacé avec le parcours ; une discussion restée sur une version d'avant ne voit pas les sessions lancées ou rechargées après la mise à jour.

### Modifié
- **Consignes de `/to-tickets`** : un ticket dont le texte fait lancer une commande à Claude ou construire un chemin se déclare « Logique : oui » ; l'exemple d'un ticket sans logique n'est plus « des règles ».
- **Fin d'un groupe** : elle compte les tickets que le plan lui rattache ; tant que l'un est ouvert, le groupe n'est ni dû à sa revue, ni relu, ni clos, ni fermé ; `reviewed`, `closed` et `app` sont refusés en le nommant ; un avis `security` sans groupe, quand aucun n'est fini, est refusé.
- **Ids** : un id de piste hors forme reçoit un id dérivé de lui (« p » + empreinte en base 36), retrouvé tant que la piste garde son libellé ; la forme d'un id de groupe est une seule règle, contrôlée partout ; un id hors forme se montre échappé et n'accepte que `stopped`.
- **Valeurs mises dans le prompt** : titre, ids, libellés et noms y sont neutralisés (contrôles, invisibles, crochets et sosies de guillemets par catégories Unicode) ; le début du titre des sessions liées perd les mêmes caractères (une session lancée avant sous un tel titre n'est plus reconnue par lui) ; citation PowerShell pour « ↺ Rouvrir » sous Windows.

### Corrigé
- **Relais** : ce qu'une session liée envoie avec `delegate` (compte rendu, choix, comptes de revue) n'est plus jeté en silence ; la réponse de l'outil dit ce qui n'a pas été gardé et pourquoi.
- **Lot pas lancé** : un Triage ou un parcours « Santé du code » qui finit avec un lot pas lancé passe en pause au lieu de « terminé » ; retirer un lot ouvert rend l'Implémentation facultative.
- **Revues** : « revu » ne s'affiche plus pour une date illisible ; une seule règle lit la date de revue ; la revue d'un groupe perd `--fix` dès qu'un ticket sensible lui est rattaché, aussi pour un groupe rendu lancé depuis le panneau.
- **Fermeture** : elle s'arrête sur un id de groupe hors forme, avec git comme sans, et ne demande rien à une session encore active ; la suppression des branches garde celle d'un tel groupe.
- **Rétro d'avant** : une rétro qui suit encore l'ancienne session des pistes garde son étape et ses consignes ; une piste ne se coche plus pendant un envoi sans session.

### Retiré
- **Lien unique des pistes** : le tableau de bord ne crée plus de session liée unique pour les pistes ; les liens existants restent suivis, relancés et fermés.

---

## 0.72.0 — 2026-10-30

Une rétro porte des tickets et va jusqu'à l'implémentation ; un groupe sans logique ni zone sensible n'a plus de revue du groupe ni de revue de sécurité.

### Ajouté
- **Rétro en tickets** : une rétro suit la séquence du tri (Rétro, Implémentation facultative, compte rendu s'il y a du code, Version, PR). Un seul appel de l'outil, avec les pistes jugées, les tickets, les groupes et `complete`, enregistre le tout et finit la Rétro ; la carte « Ensuite » propose alors le premier groupe. Une rétro garde un plan d'un seul groupe ; un plan refusé (id de groupe hors forme, ticket inconnu, aucun groupe) n'enregistre rien de l'appel. Une Rétro finie sans tickets clôt le parcours. Les worktrees de groupe d'une rétro portent son sujet (`groupe-retro-<sujet>-<id>`).
- **Rétros d'avant** : un parcours de rétro pas fini, dont la Rétro est la dernière phase, reçoit à sa lecture la séquence d'une rétro neuve, les phases seulement ajoutées. Si sa session des pistes n'est pas encore fermée, il garde sa phase unique jusqu'à cette fermeture, et un découpage en tickets est refusé en entier, avec ce qui ferme la session.
- **Revues allégées** : un groupe dont chaque ticket est dit ni sensible ni avec logique (des règles, des documents, une icône) est relu par les revues de ses tickets seules, quelle que soit sa taille. Le tableau de bord le montre « revu par ses tickets » et sa sécurité tranchée, et il est clos sans attendre. Un ticket avec logique, sensible, muet sur l'un des deux ou ajouté au groupe après coup rend dues la revue du groupe et l'avis de sécurité.

### Modifié
- **Correctifs d'une passe « bogues »** : dans la procédure d'un groupe (étape 5), les correctifs de la passe « bogues » d'un ticket sensible ont une seule nouvelle passe, en effort high, limitée à leur diff ; ce qu'elle trouve sans violer l'invariant va au compte rendu, sous « Pistes ».

### Corrigé
- **Marque de suppression des branches** : la validation du compte rendu marque les fermetures visées aussi quand le moteur rend un message entré avec `drop: undefined` ; « ↺ Rouvrir » disparaît alors bien.
- **Publications d'une rétro** : les issues qu'ouvre `/retro` sur un autre dépôt restent des tâches trouvées, plus des tickets du lot, et n'empêchent plus une rétro sans tickets de finir.
- **`/security-review` tapé à la main** : il marque d'abord les groupes finis qui attendent un avis de sécurité ; un groupe sans logique ni ticket sensible ne l'est que s'il est le seul fini.
- **Feuille de route d'une rétro au terminal** : elle montre ses phases, plus ses étapes.

---

## 0.71.0 — 2026-10-29

Les pistes de la rétro du parcours « Fermeture auto des sessions liées » : une procédure de groupe qui n'attend plus, des revues mieux cadrées, et des outils qui évitent les scripts jetables.

### Ajouté
- **Nouvelle zone sensible** : une commande ou un chemin construit à partir d'une valeur lue ailleurs (fichier partagé, autre session, compte rendu). Le ticket qui en construit une passe par la passe « bogues ».
- **Gabarit du prompt du relecteur unique** (`reference/prompt-relecteur.md`), cité par la procédure : les axes Standards et Spec dans un seul sous-agent, sans recomposer le prompt à chaque ticket.
- **Instantané d'un ticket sensible en une commande** (`scripts/snapshot.mjs`), au lieu de cinq appels : la liste des fichiers vérifiée, le hash imprimé.
- **Rappels de l'outil** : chaque réponse rappelle les tickets bloqués et leur raison, un ticket passé « fait » sans revue, et un `reviewed` encore à envoyer ; champs `bugs` et `group` dans `review` (au journal du parcours).
- **Rétro d'un parcours à sessions liées** : chaque session fille se retrouve d'abord par son fichier de relais, puis par ListAgents, qui ne liste plus une session fermée.
- **Tests** : un corpus hostile commun à tous les gardes de forme (sosies, caractères de contrôle, séparateurs de ligne, signe Kelvin…), chaque champ du lien d'un groupe sur chaque chemin qui le réécrit ou le fusionne, et l'exécution réelle des commandes de « ↺ Rouvrir » dans un dépôt git temporaire (POSIX ; PowerShell seulement si `pwsh` est là).

### Modifié
- **Procédure d'une session de groupe** : les questions sensibles se posent en une passe « ce qui viole l'invariant » avant le premier ticket, et la session avance pendant l'attente ; une question née en cours de ticket part tout de suite à la discussion principale ; un choix qui change qui écrit, fusionne ou efface une donnée est une question ; un constat de passe « bogues » qui ne viole pas l'invariant va aux pistes, sans question ; du code écrit après la passe « bogues » repasse en revue ; décisions citées par le titre de leur entrée ; fusion d'une branche de travail qui a bougé par un commit de fusion ; pas d'appel final à l'advisor ; réglages du poste relevés à un essai ; « relancer un relecteur après 10 à 15 min » et « par l'outil Edit, sans script » retirés.
- **Consigne des relecteurs** : un constat sur du code antérieur qui viole l'invariant est Important ; l'absence d'un choix dans `DECISIONS.md` n'est pas un constat ; une description rendue fausse par le diff est Important ; chercher les tests voisins du même observable.
- **Revue de sécurité** : vérifications en `high`, `xhigh` pour la recherche seulement ; périmètre figé au commit du lancement ; scénario décrit par garde, trou, source et effet.
- **Texte de lancement** : la confiance d'un dossier se lit par une commande qui n'affiche qu'elle, jamais le reste de `~/.claude.json` ; le paragraphe ListAgents n'est plus que dans la réponse à `delegate`.
- **Compte rendu de fin de parcours** : 60 lignes au plus, « Trouvé » regroupé par thème.
- **README** : le paragraphe « Cycle de vie » découpé en sous-sections.

### Corrigé
- **Neutralisation des textes relayés** : les tabulations verticales et sauts de page sont retirés aussi.

---

## 0.70.1 — 2026-10-29

La suppression des branches à la validation du compte rendu, durcie après ses revues : « ↺ Rouvrir » ne disparaît plus que pour une session dont la consigne est vraiment partie, et la consigne ne laisse plus de place au doute.

### Modifié
- **« ↺ Rouvrir » suit une marque par fermeture** : chaque fermeture dont la consigne visait la branche reçoit une marque (`cleanupAt`), posée seulement une fois le message de « ✓ Valider le rapport » entré dans la session (un message refusé par un hook, `{ drop }`, ne marque rien). Le bouton ne disparaît que pour elle, plus d'après le statut du compte rendu : un retour en arrière de phase ou un renommage du parcours ne le fait plus revenir, un parcours validé en 0.70.0 garde ses boutons. La marque tient à la fusion de deux copies et part si la fermeture est renvoyée avec une autre branche notée.
- **Bilan des branches gardées** : sans branche à supprimer, le message dit quand même quelles branches restent et pourquoi, sans aucune commande.
- **Consigne** : chaque commande passe par `git -C '<dossier du parcours>'`, quel que soit le dossier courant de Claude, et s'écrit entre « » ; le titre du parcours n'est plus dans un message qui porte des commandes ; `show-ref` distingue une branche absente (code 1, déjà supprimée) d'une erreur de git (branche gardée) ; une commande que le garde-fou refuse ne se réécrit pas. La consigne et la liste des branches à marquer sortent d'un même calcul.

### Corrigé
- **Formes refusées** : un dossier du parcours avec guillemets « » ou leurs sosies, chevrons ou un « \\ » hors d'un chemin Windows ne fait rien supprimer, et le bilan le dit ; un suffixe de branche d'app fait seulement de chiffres n'est plus admis ; une entrée du tableau de bord qui n'est pas un objet est ignorée ; une consigne qui ne s'écrit pas laisse partir la validation, avec une phrase qui le dit.

---

## 0.70.0 — 2026-10-29

Les boutons disent ce qu'ils font, sans la commande ; le bandeau porte le bouton de l'étape suivante ; les branches des sessions liées fermées partent à la validation du compte rendu.

### Ajouté
- **Bouton de l'étape suivante au bandeau** : le même que le premier bouton de la carte « Ensuite », tiré du même calcul (lancement d'un groupe, suite principale une fois l'étape en cours finie, « ✓ Clore le parcours »), juste avant « ▸ Ouvrir ». Il tient plus longtemps que la feuille de route et le titre quand la largeur manque, et prend le style « principal » sur l'ordinateur.
- **Suppression des branches à la validation du compte rendu** : dans un dépôt git, le message de « ✓ Valider le rapport » porte une consigne écrite par `branchCleanupText` (`closing.ts`). Elle ne vise que les branches notées sur une fermeture `closed` du parcours (groupes, envois précédents, pistes d'une rétro), sous un nom que flow-board donne à cette session, chacune vérifiée sortie par aucun worktree et contenue dans la branche de travail, puis supprimée par `git branch -d` sans autre option. Toute autre branche est gardée, et nommée avec sa raison. « ↺ Rouvrir » disparaît pour les sessions fermées avant la validation.

### Modifié
- **Boutons sans commande** : le bouton principal de la carte « Ensuite » dit seulement l'étape (« ▶ Implémentation », « ▶ Compte rendu »), comme « ◆ Revue du groupe », « ▶ Tout implémenter ici », « ▶ Implémenter N tickets » et le bouton de synchro (« Préparer la synchro », « Préparer la synchro avec la base », « Préparer l'avance rapide ») ; le bouton d'ouverture du bandeau devient « ▸ Ouvrir ». Ce que le bouton met dans le prompt ne change pas ; le texte gris et la carte de phase gardent la commande.

### Corrigé
- **Place du bandeau** : les pastilles (tickets, sessions liées, agents, choix à relire) ne rétrécissent plus pour le bouton de l'étape suivante, qui n'apparaît qu'une fois leur place gardée ; la feuille de route et le titre ne prennent plus la place d'un bouton qui ne tient pas encore.

---

## 0.69.0 — 2026-10-29

Une session liée close se ferme d'office : session arrêtée, worktree retiré, branche et conversation gardées, sans rien forcer.

### Ajouté
- **Fermeture d'office d'un groupe clos** : un groupe rendu, relu, à la sécurité tranchée et sans question en attente est listé « Close now » dans chaque réponse de l'outil, avec sa procédure de fermeture ; Claude le ferme dans le même mouvement que son retour et rend le résultat par le nouveau champ `closed` (`closed`, `app` : à archiver dans l'app, `stopped` : arrêtée, avec sa raison). Un groupe rendu pas encore clos a une ligne « Not closed yet … lacks » ; une session encore active après son compte rendu remet la fermeture. Les groupes déjà rendus d'un parcours en cours sont listés au premier appel.
- **Procédure de fermeture partagée** (`closing.ts`) : vérifier d'abord (branche retrouvée par `git worktree list`, entièrement dans la branche de travail ; arbre sans fichier modifié ni non suivi ; fichiers ignorés lus un par un et tous de la liste jetable : liens symboliques, `__pycache__/`, `.show-your-work/`, caches d'outils, `node_modules/`, types générés identiques à ceux du clone principal ; instantanés de revue ; session au repos par `claude agents --json`), puis arrêter la session, revérifier, `git worktree unlock` si besoin, `git worktree remove` sans option et `claude rm` sans option, qui garde la conversation. Une session de l'app s'archive par l'outil de l'app, sinon le geste est écrit à la personne. Chaque compte rendu dit que les commits sont dans la branche de travail. Rien n'est forcé : ce qui n'est pas sûr arrête la fermeture et se dit.
- **Failles laissées** : `security.dismissed` compte les failles gardées que la personne décide de ne pas corriger ; la sécurité d'un groupe est tranchée quand elle est jugée inutile ou que chaque faille est corrigée ou laissée. Un `dismissed` relayé par une session liée n'est qu'une proposition ; une nouvelle revue sans `dismissed` le remet à 0.
- **« ↺ Rouvrir »** sur une session fermée : copie une commande qui vérifie la branche gardée, recrée le worktree sur elle et reprend la conversation (`claude --resume <sessionId>`) ; variante PowerShell sous Windows ; pour l'app, la commande du worktree seule et la consigne de désarchiver dans le toast.
- **Sessions de pistes d'une rétro et session de bug** : la session de pistes se ferme comme un groupe une fois ses pistes jugées, et un nouvel envoi attend sa fermeture ; le texte du bug fait arrêter la session à la fin, ou après un échec.

### Modifié
- **Bouton de fermeture** : « ✕ Fermer la session et le worktree » disparaît ; seul « ↻ Relancer la fermeture » reste, sur une fermeture arrêtée. La ligne du groupe dit « ✕ session et worktree fermés », « à archiver dans l'app » ou « fermeture arrêtée : <raison> ».
- **Envois numérotés** : le premier envoi d'un groupe garde `groupe-<parcours>-<id>`, les suivants prennent `-2`, `-3`… (titre « Groupe A (envoi 2) · »), d'un compteur qui ne recule pas ; un groupe re-confié garde sa session précédente à fermer. Le worktree des pistes est numéroté aussi (`pistes-<parcours>-<n°>`).
- **Ids de groupe** : un plan qui porte un id hors `[A-Za-z0-9]{1,12}` est refusé en entier ; un groupe à l'id hors forme déjà enregistré ne se lance plus. La commande `claude --bg` cite `-w` et le titre.
- **Plan et pistes renvoyés** : un id se retrouve sans tenir compte de la casse ; un groupe confié, rendu ou fermé omis du plan est gardé (un groupe fermé cède ses tickets) ; une piste en cours omise reste en cours.

### Corrigé
- **Textes relayés** : les comptes rendus et les choix déclarés d'une session liée sont neutralisés et ne peuvent plus imiter une section de la réponse.
- **Relecture** : une valeur abîmée du relais ou du tableau de bord ne fait plus tomber une réponse et ne rend jamais un groupe tranché, clos ou à fermer ; les comptes de sécurité sont des entiers de 0 à 10 000 ; un id de groupe inconnu dans `security` est refusé au lieu d'aller en silence au dernier groupe fini.
- **Garde-fous de la fermeture** : forme de chaque branche, chemin, pid et id vérifiée et citée pour le shell ; `core.fsmonitor` vérifié avant toute commande git ; un worktree n'est dit retiré que si son dossier a disparu, et un worktree trouvé déjà retiré ne fait pas lancer `claude rm`.
- **Fichier commun** : la clé `delegate` d'une session liée n'y est plus écrite.
- **Texte de la fermeture** : il disait « jamais claude rm, qui l'efface » ; `claude rm` garde la conversation.

---

## 0.68.0 — 2026-10-28

La version se pose en fin de parcours, avec un aperçu dans la carte « Ensuite » ; des sessions liées qui lisent moins et recopient moins.

### Ajouté
- **Aperçu de la version** : sous les boutons Version et Push de la carte « Ensuite », une ligne par partie versionnée changée, « <nom> <ancienne> → <nouvelle> · <montée> : <commits> » (trois au plus, puis « + N autres »), calculée d'après les commits depuis son dernier changement de version, sans les fusions, avec les règles de `/project:version` (sous la 1.0.0, un `feat` ou un changement cassant monte la mineure). Ce n'est qu'un aperçu : `/project:version` décide.
- **Gabarit des consignes de revue** : `reference/consignes-revue.md`, à compléter pour chaque revue ; le point 7 de la procédure d'une session liée y renvoie.
- **Question du cadrage** : la consigne de `/to-spec` demande si un texte écrit à un moment est lu plus tard, et ce qu'il dit si la valeur a changé entre-temps.

### Modifié
- **Ordre de Version et Push** : version pas encore posée, Version en tête et Push à côté ; version déjà posée, Push en tête avec « déjà posée : <ancienne> → <nouvelle> » ; projet sans fichier de version, Push en tête et Version à côté.
- **La version passe par `/project:version`** : le découpage ne crée plus de ticket de version ; une session liée ne touche ni aux versions ni aux CHANGELOG et liste dans son compte rendu ce que le CHANGELOG devra dire.
- **Brief des sessions liées** : dans un projet qui contient la source de flow-board, il cite la procédure et les fichiers de méthode du dépôt avant les chemins installés ; il fait lire chaque fichier à part, et de la spec les seules sections que cite le ticket.
- **Ligne `Status:` d'un ticket** : « fait » sans hash, dans le commit du ticket ou celui des correctifs de sa revue, jamais dans un commit de statut seul.
- **Tests** : une aide partagée pour le flux `turn.step`, et un test qui vérifie que la règle d'effort xhigh et la relecture du fond et de la forme disent la même chose dans chaque texte qui les recopie.

---

## 0.67.1 — 2026-10-28

Des noms courts aussi pour les étapes, sur la frise du terminal.

### Corrigé
- **Frise d'un parcours à une seule phase** : ses stations sont ses étapes, qui gardaient leur nom entier coupé à la largeur d'une station (« Guide de style Lire la sessio Pistes (7 axes Par sévérité Modifications » pour la rétro). Les étapes ont maintenant un nom court, comme les phases depuis la 0.65.0 : « Style », « Lecture », « Pistes », « Tri », « Appliquer » pour la rétro, et de même pour le grilling seul, le prototype, l'assistant guidé, le design de module, le domaine, la passation, l'apprentissage et la configuration. La carte de la phase et le desktop gardent les noms entiers. Un test vérifie que chaque station de chaque parcours tient en 9 caractères ; les parcours à plusieurs phases y tenaient déjà.

---

## 0.67.0 — 2026-10-28

Lancer un groupe en xhigh, et relire un document pour celui qui le lira.

### Ajouté
- **« ✓ Valider le rapport » prévient Claude** : le clic envoie un message au nom du mod (« J'ai validé le compte rendu du parcours « … » depuis le tableau de bord »), qui ouvre un tour dès que la discussion est libre. Avant, Claude attendait la validation sans en être averti. « ✎ À reprendre » ne change pas : il prépare la réponse dans le prompt, sans rien envoyer.
- **Bouton `↗ xhigh`** : discret, juste après « ↗ Session liée » sur la ligne d'un groupe qui peut être confié et après « ↗ Groupe <id> · session liée » dans la carte « Ensuite » (jamais sur le lot parallèle). Il met dans le prompt la même demande avec l'effort xhigh imposé : Claude ne pose aucune question sur l'effort. Son message de confirmation dit « Session liée pour <id> en xhigh : la demande est dans le prompt, Entrée pour la lancer ». La note d'aide sous les groupes dit ce qu'il fait.
- **Suggestion de xhigh** : avec le bouton normal ou le lot parallèle, la règle d'effort garde medium et high, puis Claude propose xhigh, sans jamais le choisir seul, quand un ticket du groupe est une tâche de jugement (un jugement sur un existant, ou un objectif ouvert) : une question à boutons « xhigh (Recommandé) / high » par groupe concerné, quatre au plus par encadré, avec une ligne qui nomme le ticket et la sorte de jugement. Jamais pour une tâche d'exécution ; un ticket sensible qui demande du jugement sur un existant en relève aussi.
- **Session autonome** : une session lancée en xhigh tranche elle-même ses choix de conception hors zone sensible, après l'advisor (sans lui, en relisant son choix), et les déclare dans `decided` ; un choix sensible, ou dont la sensibilité est douteuse, reste une question. Ses revues gardent leur effort. Nouvelle section 10 « Session autonome » de `reference/procedure-groupe.md`, que le prompt de la session cite par son chemin.
- **Plafond de l'app** : dans l'app, `start_session` ne donne pas à une session un effort plus haut que celui de la discussion. Quand l'effort retenu est xhigh, la demande donne à Claude l'effort relevé de la discussion (daté de l'écriture de la demande) et lui fait demander de la passer en xhigh avant de lancer, puis rappeler qu'elle peut redescendre une fois la session lancée. Sur la surface desktop, quand l'effort relevé est low, medium ou high, le message de confirmation de `↗ xhigh` dit aussi de la passer en xhigh avant Entrée (rien au terminal, ni sans effort relevé). Que ce plafond existe encore dans l'app actuelle reste à confirmer.
- **Relecture du fond et de la forme** : au découpage, un ticket dont le livrable est un document lu par d'autres porte une ligne « Lecteur : <qui> ». Sa revue lance aussi, dans le même message et sur la même cible, une relecture par un sous-agent Opus en effort high, en lecture seule, qui suit la méthode fixe `reference/relecture-fond-forme.md` (le lecteur, le fond, la forme, des constats numérotés avec une correction proposée). Ce que Claude en retient part dans le commit des correctifs de la revue, avant le cochage du ticket ; ses constats comptent avec l'axe Spec. Un ticket ancien sans cette ligne mais dont le livrable est clairement un document pour d'autres est relu aussi, le lecteur nommé par Claude et déclaré. Dans la discussion principale (consigne d'`/implement`) comme dans une session liée de groupe (procédure, et chemin de la méthode dans le texte de délégation).

### Modifié
- **Règles communes** : `config/rules/flow-board.md` dit quand une session liée de groupe passe en xhigh (sur proposition acceptée ou par `↗ xhigh`, en session autonome, avec le plafond de l'app) et permet la question d'effort « xhigh (Recommandé) / high » malgré « Pas de question à boutons en doublon du tableau de bord », le bouton cliqué ne l'ayant pas fixé ; sa ligne « Revue » ajoute la relecture du fond et de la forme, dont `config/reference/revues.md` fixe l'effort (`high`).
- **Plafond de longueur du texte de délégation** relevé de 9 000 à 12 000 signes (test `brief-sessions-liees`) : la règle de suggestion de xhigh et ses exemples l'allongent d'environ 3 000 signes.

---

## 0.66.0 — 2026-10-28

L'onglet Agents plus lisible : l'effort des sessions liées et des sous-agents, des noms de revue courts et standard, et le coût de l'advisor juste.

### Ajouté
- **Effort sous le nom** : une session liée (sa piste dans la frise de l'orchestrateur, et sa propre piste quand on la choisit) et chaque sous-agent montrent l'effort relevé de leurs requêtes (`high`, `xhigh`…), à côté du modèle. L'orchestrateur, non.
- **Noms standard des revues** : une exécution de `/code-review`, nommée par le moteur d'après sa commande coupée (« /code-review high refs/worktree/flow-board/120000… »), s'affiche sous un nom tiré de sa cible : « Passe bogues · E2 », « Revue du groupe E », « Revue · <plage> » ou « Revue de code ». La carte garde la commande entière. Au lancement, le mod garde les arguments entiers de l'appel Skill en cours du même lanceur dont la commande prolonge la description coupée, pour retrouver le ticket de la cible. La consigne d'`/implement` donne aussi un nom standard aux relecteurs que Claude lance (« Standards+Spec · E2 », « Sécurité · groupe E »), et la méthode de sécurité à ses sous-tâches (« Sécurité : recherche », « Sécurité : vérification <n> »).

### Corrigé
- **« coût inconnu » pour l'advisor** : un appel posé après des outils de la session dans la même réponse n'a jamais de réponse (ni résultat ni entrée d'usage dans le transcript). Relu, il comptait comme un appel sans prix et toute la ligne passait en « coût inconnu ». Il est maintenant marqué sans réponse, seulement dans une réponse qui appelle des outils de la session et une fois une ligne écrite après lui (un appel encore en vol ne se lit pas : il se recherche plus tard, trois fois au plus, une minute d'écart) : il ne coûte rien, ne se montre plus, et l'attente « consulte l'advisor » posée en direct sur la piste de l'appelant s'efface. Des chiffres arrivés ensuite lèvent la marque. Une réponse interrompue pendant l'advisor, sans outil de la session, reste un appel sans prix. Un appel déjà relu sans chiffres se relit pour prendre cette marque.
- **Coût de l'advisor d'une session liée jamais affiché** : ses propres appels ne se relisaient que dans son onglet Agents, qu'elle n'ouvre presque jamais. Ils se relisent maintenant dans son transcript quand on la choisit depuis l'orchestrateur, et vont dans son fichier à part (le sien n'est jamais touché).

---

## 0.65.1 — 2026-10-28

### Corrigé
- **Étape Push close après un push** : un `git push` lancé dans la même commande qu'un `git fetch` et un `git merge-base` (la vérification de `/project:push`) n'était pas vu. Seul le premier segment git d'une commande comptait, et `git merge-base` passait pour un merge : la phase « Version et push » restait sur « Push : reste à commiter » et attendait encore `/project:push`. Chaque segment git d'une commande compte maintenant (un commit puis un push dans le même appel aussi), et `git merge-base` ne compte plus comme un merge.
- **CHANGELOG** : les lignes `---` manquaient avant les entrées 0.53.0, 0.52.0 et 0.51.0.

---

## 0.65.0 — 2026-10-28

La fin de parcours plus directe : clore à côté du push et de la PR, la version toujours à côté du push, une feuille de route lisible au terminal.

### Ajouté
- **« ✓ Clore le parcours » à côté du push et de la PR** : pendant la phase « Version et push », la carte « Ensuite » propose la clôture à côté de `/project:push`, puis de `/project:pr` une fois poussé. Avant, il fallait que la phase soit close. La réponse de l'outil qui attend le push le dit aussi à Claude.
- **Noms courts sur la feuille de route du terminal** : Code, Rapport, Push, PR, Diag, Proto, Archi, Sécurité… à la place des noms tronqués (« Implémenta », « Compte ren », « Version et », « Pull reque »). Le desktop garde les noms entiers.

### Modifié
- **`/project:version` toujours à côté de `/project:push`** : il n'est plus retiré quand la version est déjà posée (le push passe en tête et la carte le dit encore), et il reste proposé pendant la phase, version faite et push à venir.

---

## 0.64.1 — 2026-10-28

### Corrigé
- **README** : « Implémentation de spec » et `/implement-spec` n'y sont plus cités comme s'ils existaient encore (phases du bouton 🐞 Bug et des détours, limite « une discussion par parcours ») ; la 0.63.0 les a retirés.
- **Rétro dans une session liée de groupe** : un test couvre la consigne de transcript ajoutée seule à `/retro`, sans bloc du tableau de bord.

---

## 0.64.0 — 2026-10-28

La compaction pendant un parcours : quand compacter, quoi garder, et une rétro qui relit le transcript.

### Ajouté
- **`/compact` proposé après `/to-tickets`** dans un parcours à groupes : en gris à la fin de chaque tour, et par « ⇣ Compacter d'abord » dans la carte « Ensuite », tant qu'aucun groupe n'est lancé et que la discussion ne s'est pas compactée depuis. Rien pour un lot fait dans la discussion, ni dans une session liée.
- **Consignes de compaction** : à chaque compaction de la discussion (tapée, automatique, ou calculée à l'avance), flow-board ajoute après le texte tapé ce que le résumé doit garder. L'orchestrateur garde des renvois (parcours, phase, groupes, sessions liées, chemins des décisions et de la spec, questions ouvertes, transcript pour la rétro) ; une session liée de groupe garde de quoi reprendre son ticket et joindre l'orchestrateur. Rien pour la compaction d'un sous-agent ni pour une discussion sans parcours.
- **Questions à boutons pour valider** : les étapes « Accord partagé » des grillings, « Publier » de `/to-spec` et « Découpage validé » de `/to-tickets` demandent une validation par question à boutons (`AskUserQuestion`), avec une phrase sur ce qui est à valider et où le lire, puis « Valider (Recommandé) » et « À reprendre » ; aucune dans une session liée, dont la validation remonte à la discussion principale. L'étape « Ta validation » du compte rendu renvoie au bouton « ✓ Valider le rapport », jamais à une question à boutons. Règles communes associées dans `config/rules/` (`general.md`, `flow-board.md`, `project.md`).
- **Rétro d'une discussion compactée** : `/retro` reçoit une consigne de transcript ; un sous-agent en lecture seule relit le transcript jusqu'à la dernière compaction, la discussion fait la suite. Sans compaction vue par flow-board, Claude vérifie d'abord par grep si le transcript porte une marque `compact_boundary` (une discussion reprise après une compaction n'a pas de repère). Un transcript qui continue un autre fichier est suivi jusqu'à lui, règle aussi transmise aux lecteurs des sessions liées par le bouton Rétro. Le skill `/retro` (copie de l'amont) ne change pas.

### Changé
- **Liens Asana au terminal** : le lien « Asana ↗ » d'un ticket, d'une décision attendue ou d'une trouvaille (« Issue ↗ » pour une issue GitHub) écrivait son adresse entière sur la ligne. Au terminal, il devient un bouton « ⧉ Asana » (ou « ⧉ Issue ») qui copie l'adresse, avec un toast « Lien Asana copié », ou l'adresse elle-même si la copie échoue. Desktop, VS Code et mobile gardent le lien.

### Corrigé
- **Repère ⇣ de compaction** : il ne se pose plus pour un résumé calculé à l'avance (qui n'installe rien), pour la compaction d'un sous-agent, ni pour une compaction refusée par un autre hook.

---

## 0.63.0 — 2026-10-28

`/implement-spec` et `/wayfinder` quittent la copie `mattpocock-skills` (1.3.1-mathis.1) : jamais lancés (aucune commande, aucune phase dans les parcours enregistrés), le premier couvert par les groupes en sessions liées, le second sans place pour un tracker Asana.

### Retiré
- **`/implement-spec`** : le bouton « ⇉ En parallèle · /implement-spec » d'une sélection de tickets (qui reste « ▶ Implémenter N tickets · /implement »), sa commande dans « Construire », son parcours « Implémentation de spec » et ses étapes, son suivi (branche, worktree, merge, `gh pr ready`, sous-agents implementers et merger), sa consigne de sécurité, l'alternative de la phase Implémentation, et la mesure `isRepo` qui ne servait qu'à lui.
- **`/wayfinder`** : le lanceur « Explorer un grand chantier », son parcours « Grand chantier » et ses étapes, le suivi de ses tickets de décision (`gh issue create`, fichiers `.scratch/<chantier>/issues/`) et de sa carte (`map.md`), sa place parmi les suites de `/setup-matt-pocock-skills` et les skills qui publient le lot.

### Modifié
- **Anciens parcours** : au chargement, une phase ou un départ `/implement-spec` devient `/implement`, une phase ou un départ `/wayfinder` devient `/grill-with-docs` (éléments gardés, étapes faites si la phase l'était), et l'ancienne alternative `implement-spec` disparaît. Sans cela, le panneau ne dessinait plus un parcours qui les citait.

---

---

## 0.62.0 — 2026-10-28

### Modifié
- **Raccourcis de la frise des agents en ZQSD** : `z` zoome (`＋`), `s` dézoome (`−`), `q` décale vers la gauche (`◀`) et `d` vers la droite (`▶`), à la place de `i`, `o`, `h` et `l` ; `t` (« tout ») ne change pas. Les flèches ne sont pas possibles : le moteur n'accepte comme raccourci de bouton qu'une lettre ou un chiffre, et s'en sert déjà pour passer d'un bouton à l'autre dans le volet.

---

## 0.61.1 — 2026-10-28

### Corrigé
- **Frise des agents vide au terminal** : l'onglet Agents n'y montrait que les noms des pistes et la légende, sans règle graduée ni pistes (l'app desktop, elle, les dessinait). La table de `$.ui.resolve(e)` porte tous les éléments, même ceux que la surface ne dessine pas : au terminal (Claude Code 2.1.312), `Svg` y rend une boîte vide, et le mod, qui choisissait le SVG dès que la table avait un `Svg`, dessinait des SVG invisibles. Il choisit maintenant d'après la surface, comme git-board et stats-board : cases (`Raster`) ou barres en blocs au terminal, SVG ailleurs. L'anneau, la feuille de route et les barres du panneau et du bandeau suivent le même choix.

---

## 0.61.0 — 2026-10-28

Les pistes de la rétro du parcours « Frise, groupes et titres ».

### Ajouté
- **Procédure d'une session liée de groupe** dans `reference/procedure-groupe.md` : questions sensibles, chaque ticket (TDD, contrôles, revue, passe « bogues », instantané, commit), règles de travail, revue du groupe, revue de sécurité, compte rendu, consigne des relecteurs, fichier des choix, cas sans git. Le texte de délégation la cite par son chemin installé au lieu de la recopier (environ 8 000 signes au lieu de 15 000) et ne garde que ce qui varie ; « Revue du groupe · session liée » cite aussi la consigne des relecteurs par ce chemin.
- **Termes retirés** (`termes-retires.txt`, une version et un terme par ligne) : les boutons de lancement d'un groupe dans la discussion et l'ancien nom des niveaux d'attente, retirés en 0.60.0, sont refusés par `scripts/check.py` dans le README, les consignes et les entrées plus récentes du CHANGELOG.

- **CODING_STANDARDS.md cité par le mod** : quand il existe à la racine du projet, les consignes d'`/implement` (« Project judgement rules ») et le texte de délégation en donnent le chemin, à écrire dans le fichier de consignes de chaque revue ; sinon elles disent qu'il n'y en a pas. Laissé à la session, il manquait aux six fichiers de consignes d'un groupe.
- **Critères cochés avant le commit** : l'étape « Commit et suivi » (et la procédure des sessions liées) demande de cocher chaque critère du fichier de ticket et de nommer le test qui le couvre.
- **Critères des tickets déjà faits** : le fichier de consignes de la revue d'un ticket recopie ceux des tickets faits du groupe qui touchent les mêmes fichiers (3 des 7 constats d'une revue de groupe étaient la règle d'un ticket non appliquée dans un autre).
- **Champ persisté = zone sensible** : la consigne de `/to-tickets` dit qu'un ticket qui ajoute un champ à des données persistées (fichier ou registre gardé, enregistrement partagé entre discussions, clé du store) est en zone sensible (effacement ou concurrence), nomme les chemins qui effacent et fusionnent ce champ, et porte un invariant.
- **Après le compte rendu d'une session liée** : un correctif qu'elle applique ensuite suit la procédure du ticket (passe « bogues » s'il est sensible) ; une question du compte rendu se tranche dans la discussion principale, qui lit la branche de la session avant d'appliquer un correctif qu'elle a proposé.
- **Lecture d'une décision non sensible** : la session liée la code, la déclare dans `decided` et continue ; seules les questions sensibles ou de conception attendent la réponse.

- **Index du README** : « concept → fichier et fonction » près de l'arbre « Architecture » (titre et renommage, plan de groupes, lancements, titres des sessions liées, revues, fermeture, frise, registre, effacement, rattrapage) ; `index-readme.test.mjs` vérifie que chaque fonction citée existe.
- **Tests** : `champs-persistes.test.mjs` exige que chaque champ de `SessionRegistry`, `AgentLane` et `Rebuilt` soit traité par l'effacement (`erase.ts`), l'historique (`history.ts`) et le rattrapage (`catch-up.ts`), ou y porte une exception motivée (il échoue si l'on retire l'advisor d'`erase.ts`) ; la frise du terminal se teste par ses cases (`laneCells`, `rulerCells`) et l'onglet Agents n'y émet aucun `Svg` ; les teintes des attentes (gris, ambre, bleu, or) restent à ΔE76 ≥ 10 en teintes pleines et ≥ 15 en motifs (hachures, pointillés de l'advisor) fondus sur fond foncé et sur fond blanc.

### Modifié
- **Règle des revues** : les consignes citent `config/rules/agents.md` et son détail `config/reference/revues.md`, où la section des revues a déménagé (elle n'est plus chargée dans chaque session).
- **Version et push côte à côte en fin de lot** : une fois le compte rendu validé, la carte propose `/project:version` et `/project:push`, au choix. Quand chaque plugin ou paquet changé face à la branche distante a déjà une nouvelle version dans son manifeste (`.claude-plugin/plugin.json`, `package.json`, `pyproject.toml`, `Cargo.toml` ; dans un dépôt de marketplace, ceux de ses plugins publiés), `/project:push` passe en tête, `/project:version` n'est plus proposé et la carte dit « version déjà posée ».
- **Séparateur « > »** dans le titre des sessions liées (« Boutique > Groupe A · … ») : l'app affichait « ' » à la place de « › ». Les anciens titres (« › », « ' » entre deux espaces, « â€º ») se relient encore à leur groupe ; les demandes qui cherchent une session par son titre (revue d'un groupe rendu, fermeture, rétro) citent les deux formes.
- **Lancement depuis l'app avec `branch_name`** « groupe-<parcours>-<id> » ; la fermeture d'un groupe prend la branche dans la liste des sessions liées (ou la note de fin) et reconnaît aussi `claude/groupe-…-<suffixe>`.
- **Fermeture d'une session de l'app** : la demande dit de l'archiver dans l'app, `stop_session` n'interrompant qu'un tour en cours, et attend la confirmation avant toute commande (plus de « à confirmer »).
- **Choix déclarés et relecteurs** : un relecteur ne défait pas un choix déclaré par préférence, mais signale tout cas où il produit un défaut, avec son scénario (consigne des relecteurs, fichier des choix, consignes des revues).
- **Règles de travail des sessions liées** : elles disent ce que le garde-fou d'un worktree refuse vraiment (une boucle, un calcul `$((…))`, une suite de commandes où paraît le mot git) au lieu d'imposer Read et Edit ; pas de `cd` dans un sous-dossier ; `timeout` n'existe pas sur macOS, et un script de contrôles qui a son propre délai n'en a pas besoin.
- Les plus petits et plus grands nombres d'une liste se prennent par une boucle (`minOf`, `maxOf`) : `Math.min(...liste)` lève une erreur au-delà de 100 000 éléments. Six blocs de documentation détachés retrouvent leur déclaration.

---

## 0.60.0 — 2026-10-27

Le parcours « Frise, groupes et titres » : la frise des agents se zoome et montre l'advisor, ses pauses se compressent dès une minute, sa légende s'explique ; un groupe ne se lance plus qu'en session liée, un lot d'un seul groupe n'en a pas, une vague veut dire « en parallèle » ; un parcours prend un titre réfléchi, que sa discussion prend aussi.

### Ajouté
- **Zoom et navigation dans la frise** : boutons `−` / `＋` (diviser ou doubler la fenêtre), `◀` / `▶` (décaler d'une demi-fenêtre), « dernière heure » et « tout », avec les raccourcis `o`, `i`, `h`, `l` et `t` (volet en focus). Le zoom porte sur l'axe affiché, pauses déjà compressées, d'une minute à tout ; une fenêtre qui finit à « maintenant » suit le direct, décalée dans le passé elle se fige. Une règle graduée (hh:mm) court au-dessus des pistes et s'interrompt aux pauses. La fenêtre repart de « tout » à l'ouverture de l'onglet ou du volet, et au changement de session liée ou d'historique.
- **Ligne advisor** : une seule ligne par discussion, sous l'orchestrateur, en or, avec le glyphe ✦ et le nom « advisor · relecteur », barres cerclées (`▭` au terminal). Chaque appel y paraît à la fin de l'étape qui l'a fait ; sur la ligne de l'appelant, une attente or en pointillés « consulte l'advisor ». Le modèle, les tokens et le coût arrivent au rattrapage par le transcript (`usage.iterations` de type `advisor_message`, jamais le contenu chiffré de la réponse) ; le coût est compté une fois, sur sa ligne, et à part dans les totaux ; la carte d'un appelant dit « advisor : N appels, ≈ x $ » sans l'ajouter à son total ; sans prix connu, « coût inconnu » avec les tokens. La ligne existe aussi dans l'historique et la frise d'une session liée ; « Supprimer » un parcours ou « Oublier » une discussion efface aussi ses appels advisor et leur coût, même après un rattrapage.
- **Légende détaillée**, repliée par défaut (« ▸ légende détaillée ») : chaque glyphe d'outil avec ses outils, chaque type d'agent, chaque repère et l'advisor.
- **« ▶ Tout implémenter ici · /implement »** pour un lot sans groupe qui a des tickets ouverts, hors du découpage : `/implement` sur tous ses tickets ouverts, dans l'ordre du lot.
- **Discussion de naissance d'un parcours** (`bornIn`), posée à sa création et jamais effacée, et le premier lancement d'une session liée (`linkedAt`). Le titre qu'une discussion doit encore prendre est gardé pour elle seule (`$.store`, clé `discussion-title:<session>`), hors du board partagé.

### Modifié
- **Compression des pauses dès une minute** (au lieu de 5) : tout intervalle où aucune ligne affichée ne travaille. Attendre ta réponse ou ton prochain message est une pause ; un sous-agent compte par ses segments, plus par toute sa période (sauf tout juste lancé, sans segment). Un bord de frise sans activité devient une pause compressée.
- **Attente et pause se distinguent** : les attentes restent des barres hachurées nommées (« attend un sous-agent », « attend ta réponse », « attend une tâche de fond »), et « consulte l'advisor » en pointillés or ; la pause compressée devient une coupure du rail, `┊ 2 h ┊`, légendée « pause : personne ne travaillait ». Une attente de ta réponse compressée garde ses hachures ambre.
- **Un groupe ne se lance qu'en session liée** : « ▶ Lancer X ici », « ▶ Lancer le prêt », le lancement de groupes par `/implement-spec` et le champ `continuesHere` (avec son « ↩ cette discussion ») disparaissent ; « ↗ Session liée » devient le bouton principal d'un groupe prêt, et la carte « Ensuite » ne propose que la session liée du prochain groupe ou les sessions liées du lot. Les tickets choisis à la main gardent `/implement` et `/implement-spec`.
- **Pas de groupe seul** : un plan qui, une fois ses tickets rangés, ne compte qu'un groupe (un groupe plus des tickets restés hors de lui compris) est ignoré avant d'être enregistré, et la réponse le dit à Claude (la cause d'abord quand des ids inconnus font tomber le compte) ; un plan en place n'est jamais remplacé par cette règle, et un ticket ajouté dans le même appel rejoint quand même le groupe en cours. La consigne de `/to-tickets` dit de ne pas envoyer de groupes dans ce cas.
- **Une vague veut dire « en parallèle »** : les titres « Vague N » ne s'affichent que si au moins un niveau d'attente a deux groupes qui peuvent avancer ensemble (sans fichier ni ressource en commun, hors attente circulaire et groupe « Autres ») ; sinon les groupes se suivent, chacun avec son « attend A ».
- **Titre réfléchi** : un parcours ne prend plus son titre dans les arguments de la commande ; la consigne du premier appel demande à Claude un titre court qui résume tout le chantier, jamais ton message lui-même.
- **Renommage automatique de la discussion** : à son premier titre, la discussion où le parcours est né prend le même nom, sauf si un autre parcours y est déjà né, si c'est une session liée ou si une session liée a déjà été demandée par le parcours. Claude la renomme tout de suite par l'outil de l'app quand il l'a ; sinon le mod renvoie le titre au moteur (`sessionTitle`) au prochain message ou à la reprise, une fois, et seulement si elle ne le porte pas déjà (essai du 27/10/2026 au terminal et dans l'app desktop pour le prochain message ; la reprise reste à confirmer sur un vrai moteur). `/flow rename` et `fix.title` suivent aux mêmes conditions (« Annuler » une demande avant le lancement la libère).

### Retiré
- Les consignes qui demandaient de renommer la discussion à la main (début d'`/implement`, première session liée).

---

## 0.59.1 — 2026-10-27

### Corrigé
- **« Main a N nouveaux commits · /project:sync » à tort dans un dépôt qui code dans un worktree** : le retard se mesurait toujours dans la racine du projet, le dossier principal resté sur `main` (en retard jusqu'à son `git pull --ff-only`), jamais dans le worktree où l'on code. L'encadré mesure désormais le worktree de la session quand il diffère de la racine, et le refus avant une modification de code se juge sur le worktree du fichier modifié (`git rev-parse --show-toplevel` depuis son dossier, en remontant pour un dossier pas encore créé), par une mesure locale sans fetch. Un worktree qui contient déjà `origin/main` ne déclenche plus ni avis ni refus.
- **Dossier sur la branche principale, seulement en retard** (aucun commit local en avance, mesuré par `origin/main..HEAD`) : le conseil devient une mise à jour en avance rapide, `git pull --ff-only` dans ce dossier, au lieu de `/project:sync` ; le bouton « Préparer git pull --ff-only » met dans le prompt une demande à Claude, et le refus lui dit de la proposer et d'attendre l'accord. Avance inconnue : `/project:sync`, comme avant.
- Le retard est remesuré aussi après un `git -C <dossier> pull` (ou fetch, rebase, merge).

---

## 0.59.0 — 2026-10-27

Les pistes de la rétro du parcours « Onglet Agents flow-board » et celles de flow-board de la rétro « Durée des requêtes » (réponses de Mathis dans le dépôt privé).

### Modifié
- **Revue du groupe sans sous-agent qui l'enveloppe** : la session lance elle-même `/code-review high --fix <base>..HEAD consignes : <chemin>` par l'outil Skill (exécution dérivée, à l'effort de son niveau), trie ses constats et commite ses correctifs ; le sous-agent relecteur refaisait l'analyse (38 à 46 % du coût d'une passe). Plus d'exception « sous-agent qui écrit » dans le brief des sessions liées. Seule une session qui ne tourne pas sur Opus la confie encore à un relecteur Opus.
- **Revue de sécurité économe** : la recherche part d'abord, sans relecture préalable du diff ; seuls les candidats de gravité moyenne ou haute sont vérifiés ; pas de seconde passe sur les correctifs de la revue du groupe, sauf zone coûteuse ou plus de 150 lignes hors tests, et alors une seule passe high sans vérifications (`reference/revue-securite.md`, section 7).
- **Un seul relecteur Standards+Spec pour tout ticket**, quelle que soit la taille du diff (plus de seuil des 100 lignes) : il lit `CODING_STANDARDS.md` en plus du `CLAUDE.md` et rend ses Mineurs en un compte.
- **Niveau de la passe « bogues » selon le ticket** : `xhigh` si le ticket supprime des données ou touche la concurrence, sinon `high` ou `xhigh` selon le critère d'effort de la méthode de sécurité (l'enjeu, la taille). Un essai sur un même diff d'effacement a trouvé 11 défauts importants en xhigh contre 6 en high, pour environ 4 fois le temps.
- **Instantané avant la passe « bogues »** d'un ticket sensible : `git add` de ses fichiers (index vérifié), `git write-tree`, `git commit-tree -p HEAD`, `git update-ref refs/worktree/flow-board/<ticket>` (propre au worktree) ; ses revues relisent `<ref>^..<ref>`, la session avance ce qui ne touche aucun fichier du ticket ; le vrai commit reste après la revue, fichiers ré-ajoutés.
- **Brief des sessions liées** : avancer pendant une revue en arrière-plan et poser tout de suite une question prête ; lire chaque document par l'outil Read ; envoyer `review` après chaque revue et `security` après la revue de sécurité ; la version du dépôt des règles communes (`config/rules`) fait foi sur celle installée ; la référence de la discussion principale se relit par l'outil flow, sinon se cherche par le nom du parcours.
- **Worktree d'un groupe nommé d'après son parcours** : `groupe-<nom court du parcours>-<id>` (le préfixe `groupe-` reste, pour `/stats-board:recap --worktrees`).
- **Découpage** : un groupe compte 5 tickets au plus (mesure du contexte dans la consigne), un ticket sensible ne passe en tête que s'il bloque le suivant, une écriture hors du dépôt se décide avant le lancement ; cadrage d'un ticket sensible : cas à trancher (effacements qui se chevauchent, reprise, état après `/reload-plugins`, message d'échec) et invariant, recopié par la passe « bogues » ; une spec qui s'appuie sur un skill dit « charger le skill X ».
- **Revue limitée aux chemins du parcours** (pathspec) quand d'autres parcours commitent sur la branche ; la consigne de la revue du groupe donne sa commande exacte, plage comprise.
- `register.tsx` scindé : le registre des agents (`registry-file.ts`), le rattrapage (`catch-up.ts`) et l'effacement (`erase-run.ts`) vivent à part, sans changement de comportement.

### Ajouté
- **Référence de la discussion principale qui suit ses redémarrages** : `{"resume": "<id>", "main": "[<ref>]"}` l'écrit à côté du relais (`<parcours>.main.json`) ; une session liée la relit à chaque appel de l'outil flow et la réponse dit la nouvelle.
- **Compte rendu entier** : une session liée écrit son compte rendu complet à côté du relais (`<parcours>.<session>.report.md`) ; le relais en garde 8 000 caractères et dit la coupe, avec le fichier.
- **`review` et `security` en session liée** : relayés, puis comptés au retour du groupe (statistiques de l'implémentation, revue de sécurité du groupe).
- **`withdrawn`** : retirer ou remplacer un choix déclaré, avec sa raison ; le fichier des choix et le panneau ne montrent que les choix en vigueur.
- **Coût d'un sous-agent avec ses descendants** dans sa carte de détail (un relecteur et ses chercheurs).
- **Contrôles du dessin** : `tests/dessin.test.mjs` (node --test) refuse deux espaces ordinaires de suite dans un texte, `gap` et une prop à `undefined` ; `noUnusedLocals` dans le `tsconfig.json`.
- **Test de propriétés du masque de secrets** (600 cas générés) ; il a trouvé un trou, corrigé : `"client_secret": valeur` sans guillemets autour de la valeur.

### Corrigé
- Une rétro lancée pendant le parcours de la discussion reprenait un autre parcours en pause qui avait une phase Rétro : elle ouvre maintenant son parcours, titré « Rétrospective · <parcours> ».
- `/implement` lancé pour un groupe ou des tickets du parcours, une fois son implémentation passée, en ouvrait un second : il revient à l'implémentation de ce parcours (nouveau tour), et son compte rendu est à refaire.
- Deux tests lents ont 15 s : sous la charge d'une passe complète, ils dépassaient les 5 s par défaut.

---

## 0.58.0 — 2026-10-26

Parcours « Onglet Agents flow-board » (spec et décisions de Mathis dans le dépôt privé) : un suivi complet, fiable et visuel de l'orchestrateur, de ses sessions liées et de leurs sous-agents, pendant un parcours comme sans, et après l'archivage.

### Ajouté
- **Onglet « Agents »** (après Parcours), qui remplace l'encadré « Sous-agents » de l'onglet Parcours (une ligne de résumé « ◉ N agents au travail · ▸ Agents » y mène). En tête, un sélecteur d'historique (« Ici, maintenant », les parcours archivés compris, puis les discussions sans parcours du projet qui ont lancé des agents) et une pastille par session liée avec son état (au travail, rendue, échouée, fermée), « ◆ Orchestrateur » par défaut. Puis un résumé (agents, durée, gain par rapport à une exécution en série, coût estimé « ≈ ») et la frise.
- **Frise** : une piste pour l'orchestrateur, une par session liée (départ et retour), une par sous-agent, sans limite ; segments de réflexion, rédaction, appel d'outil (glyphe de sa famille) et trois attentes hachurées (sous-agent, toi, tâche de fond) ; repères d'échec, d'interruption, de relais, de compaction, de message, de commit et de tests ; pauses compressées (« ⫽ 2 h ») et réglage « dernière heure / tout ». SVG sur le desktop, VS Code et le mobile ; grille de cases au terminal.
- **9 types de sous-agents** (exploration, recherche, implémentation, relecture, sécurité, fusion, plan, transcripts, autre), chacun sa couleur et son glyphe ; enfants en retrait sous leur parent ; Workflow repliés en une piste.
- **Carte de détail** d'une piste : prompt, tokens par sorte, outils par famille avec leurs arguments, lignes modifiées, coût estimé (prix tirés de ccusage), modèles, effort, période, « ↗ Ouvrir la transcription ».
- **Registre des agents** : un fichier par session dans `~/.claude/flow-board/agents/`, écrit par elle seule, relu et fusionné à chaque écriture (une même discussion dans deux processus) ; découpé en morceaux au-delà de 3 Mo ; lecture validée entrée par entrée ; secrets masqués dans les arguments courts et les prompts ; dossier fermé aux autres comptes (`chmod 700`, sauf Windows).
- **Rattrapage par transcripts** : à l'ouverture de l'onglet et à la fin d'un sous-agent sans chiffres, les transcripts de Claude Code complètent fins manquées, tokens et durées ; un registre illisible se reconstruit ; les parcours existants retrouvent leur frise une fois.
- **« ◆ Agents »** sur chaque parcours de l'onglet Historique, archivés compris.
- **« ✗ Oublier »** une discussion passée, avec une confirmation qui dit combien de sessions et de sous-agents partent.
- **Méthode fixe de la revue de sécurité**, `reference/revue-securite.md`, que toutes les consignes de sécurité du mod citent par son chemin (avis après la revue d'un groupe ou du lot, brief des sessions liées, bouton « ⛨ Revue de sécurité ») : celle de `/security-review` (catégories, exclusions, une recherche puis une vérification par faille, seuil 8/10, rapport détaillé), sans exclure les dépendances ni les données sensibles sur disque, avec la plage exacte du groupe, le contexte du projet, les choix déclarés et la lecture seule. L'effort, `high` ou `xhigh`, suit un critère (l'enjeu, la taille) au lieu de `xhigh` d'office ; chaque faille gardée arrive avec un correctif prêt (« corrige F1 et F3 » suffit) ; les failles notées 5 à 7 ou de gravité basse vont dans une liste « à surveiller », et `findings` ne compte plus que les failles gardées.

### Modifié
- **Supprimer un parcours** efface aussi ses agents, ses sessions liées, son relais (`relais/`) et ses choix (`choix/`) : réécrits vides puis supprimés ; une trace (id et date) empêche le rattrapage de les faire revenir. Une session encore ouverte n'est jamais touchée par une autre : elle se compacte elle-même.
- Le parcours n'enregistre plus ses sous-agents (12 au plus) : ses anciennes lignes sont recopiées dans le registre, puis son champ est vidé.
- ccusage se lance en version fixe (20.0.30), depuis le dossier du mod, avec le registre npm officiel, au plus une fois par jour.
- La lecture de transcripts prend le vert anis (le bleu était celui des hachures « attente d'une tâche de fond »), et les pistes des sessions liées le mauve, plus loin du violet de l'orchestrateur.

### Corrigé (suites de la revue)
- Un sous-agent retrouvé dans un transcript de la discussion se rattache au parcours qu'elle portait à son départ : il apparaît dans la vue du parcours et part avec « Supprimer ». Pour s'en souvenir une fois le parcours fini, l'en-tête du registre garde les ids des parcours que la discussion a portés.
- « ✗ Oublier » pose aussi une trace par sous-agent : un sous-agent de fond qui se réveille après ne revient pas dans l'historique.
- Le compte rendu du parcours compte aussi les sous-agents en échec de ses sessions liées.
- Un transcript n'est lu que sous `<dossier de Claude>/projects/`, un fichier de sous-agent n'a qu'un nom strict (`agent-<id>.jsonl`), et sa lecture en flux a un délai ; sous Windows, `type` a la même garde des caractères spéciaux de `cmd.exe` que `del`, étendue pour les deux aux séparateurs `;`, `,` et `=`.
- Un effacement dont une trace ne s'écrit pas retire celles qu'il venait de poser et le dit (« Effacement annulé ») ; comme une session ouverte a pu se compacter d'après elles entre-temps, le message ne promet plus que rien n'a été effacé ; si aucune n'avait été posée, il dit « rien n'a été effacé » ; si le retrait échoue aussi, il dit « effacement partiel ». Pendant un effacement, du début à la fin, les onglets Agents et Historique de la discussion qui efface disent « ⏳ Effacement en cours du parcours (de la discussion) « … » », une ligne par effacement ; un second effacement du même parcours ou de la même discussion pendant le premier ne fait rien. Tenue en mémoire, la ligne ne peut pas rester après un rechargement du mod.
- Une trace d'effacement s'écrit dans un fichier à elle, un par id et par date (`<id>.<date>.erased.json`), et n'est jamais réécrite : un disque plein ne peut plus en perdre une en la remplaçant. La lecture réunit ces fichiers et prend la plus récente ; les traces d'avant (`<id>.erased.json`) se lisent toujours.
- La garde des transcripts exige un chemin absolu et ne convertit les `\` en `/` que sous Windows (reconnu au seul dossier de Claude, lettre de lecteur, UNC ou chemin long) : sur Mac, un chemin relatif ou qui contient `\` est refusé.
- Les parcours portés gardent aussi, dans l'en-tête du registre, les périodes où la discussion les portait (des dates seulement ; une nouvelle quand elle le reprend après plus de 10 min sans le porter, ce qu'une écriture faite entre-temps sans lui atteste ; 20 au plus). Un sous-agent rattrapé ne rejoint un parcours que la discussion a porté puis rendu que dans une de ces périodes (marge d'1 min avant, 10 min après), dans le rattrapage comme dans la reprise des anciens parcours ; à chaque rattrapage, une entrée rattrapée plus tôt sans parcours est rattachée de même (une entrée suivie en direct sans parcours le reste).
- « Supprimer » relit d'abord les transcripts des discussions qui ont porté le parcours : un sous-agent manqué de leur période part aussi, au lieu de revenir ensuite sans parcours (sauf s'il est rangé dans un autre parcours) ; un transcript qui ne se relit pas n'arrête rien, et le message le dit (« N transcripts non relus » : discussion sans transcript connu, chemin refusé, dossier illisible, fichier trop gros ou délai dépassé ; un fichier disparu ne compte pas, un fichier plus ancien que le parcours n'est pas relu). Une discussion fermée qui portait le parcours, même sans sous-agent de lui, est réécrite tout de suite sans lui.
- Méthode de la revue de sécurité : l'exclusion des expressions régulières ne vise plus que le déni de service ; une entrée qui change ce qu'une expression vise (un id non échappé) se rapporte.
- Le masquage des secrets couvre aussi les valeurs entre guillemets (en entier), `nom: valeur` (`token:`, `client_secret:`), `curl -u`, `mysql -p`, `Cookie:`, les clés `sk_live_` et `hf_`, les blocs PEM (même coupés) et `Bearer x` seul ; une valeur entre guillemets qui ne se ferme pas sur la ligne en 400 signes (jeton long, guillemet ouvert, plusieurs lignes) reste masquée au moins sur son premier mot.
- Le `chmod 700` du registre n'est noté fait qu'une fois réussi ; un en-tête de registre qui se dit d'une autre session que son fichier est refusé ; les ids sont échappés dans l'effacement ; « même projet » ne compte que le projet et ses worktrees (`.claude/worktrees/<nom>`).
- Types : `tsc` passe sur le mod et ses tests (`allowImportingTsExtensions`, et les types des serveurs MCP connectés au poste ne sont plus lus : ils changent d'un poste à l'autre) ; une comparaison à `PowerShell`, outil absent de certains builds, ne casse plus le typage.
- Tests : une écriture du registre coûtait une seconde de temps réel sous l'horloge simulée (une minuterie annulée depuis le rappel d'une autre), ce qui faisait passer trois tests près de leur délai de 5 s et en échouer parfois.

### Retiré
- L'encadré « Sous-agents » de l'onglet Parcours.

---

## 0.57.1 — 2026-10-26

### Corrigé
- **Une session liée dont les tickets sont des fichiers locaux** (`…/issues/<NN>-<nom>.md`, le tracker de `/to-tickets` sans Asana) **relaie maintenant leurs statuts** : le tableau de bord de la discussion principale ne voyait que ses commits, et le groupe restait à « 0 fait » jusqu'à son retour. Signalé par Mathis sur le groupe B du parcours « Durée des requêtes » : « flow board pour le groupe B ne s'update pas en live, pourquoi ? Corrige ». Le statut se lit dans la ligne `**Status:**` (ou « Statut : ») du fichier, après un Edit ou un Write, ou une commande shell qui nomme le fichier (un `sed`, par exemple) ; « en attente (porteur) » reste « en cours ».
- Conséquence du même défaut : sans ticket « en cours » relayé, la passe « bogues » d'un ticket en zone sensible était prise pour la revue du groupe. Un ticket qui passe « en cours » efface maintenant une revue du groupe relayée avant lui.

---

## 0.57.0 — 2026-10-26

D'après l'article « How the Claude Code team does code review » (26/10/2026) : pour un auteur agent, une remarque mineure coûte un commit et un nouveau tour de revue, là où un humain l'écarte en une seconde.

### Modifié
- **Constats de revue triés** : la consigne des relecteurs (`REVIEWER_BRIEF`, et sa version française donnée aux sessions liées) leur fait étiqueter chaque constat « Important », « Nit » (mineur) ou « Pre-existing » (code antérieur au lot, déjà classé à part). Seuls les importants sont corrigés ; les remarques mineures (style, nommage, nettoyage sans effet sur le comportement) sont listées sans être corrigées. Pour un défaut, le relecteur nomme sa classe, pour que toutes ses occurrences soient corrigées et non la seule ligne relevée.

---

## 0.56.0 — 2026-10-26

Constaté le 26/10/2026 dans la rétro d'un parcours à 22 tickets et 7 sessions liées : `/code-review` tourne en exécution dérivée et ne reçoit que ses arguments, si bien qu'une revue `--fix` a modifié une route que le brief réservait au porteur, qu'une autre a relu un seul commit (un hash seul lui avait été donné), que des relecteurs ont relancé des tests et que l'un a modifié l'arbre de travail pour tenter une preuve rouge.

### Ajouté
- **Zone sensible et logique de chaque ticket** : la consigne de `/to-tickets` fait écrire à chaque ticket « Zone sensible : oui/non (pourquoi) » et « Logique : oui/non », envoyés à l'outil (`sensitive`, `logic`) et gardés avec le ticket ; un seul ticket sur quinze le disait, et l'avis « zone sensible » avait été suivi par un groupe et ignoré par un autre.
- **Étape « Conséquences sensibles »** au cadrage (`/to-spec`, grilling) : ce qu'un changement ou un retrait laisse derrière lui en zone sensible (fichiers en clair, journaux qui dépendent d'un mode, données gardées), chaque point devenant une question.
- **Fermer la session et le worktree d'un groupe rendu** : un bouton « ✕ Fermer la session et le worktree » sur la ligne d'un groupe rendu met dans le prompt une demande à Claude : `claude stop <id>` (une session de l'app se ferme à la main), puis `git worktree remove` sans rien forcer, seulement si l'arbre est propre et la branche fusionnée ; la branche reste. Des sessions de groupe restaient ouvertes après leur fusion. Le mod n'a pas d'API pour arrêter une session.

### Modifié
- **Commit avant la revue d'un ticket hors zone sensible** (choix de Mathis, « Non sensible seulement ») : la consigne du commit le fait passer dès les contrôles, avant la revue, pour que le ticket suivant démarre pendant qu'elle tourne ; ses correctifs arrivent dans un commit à part. Un ticket sensible garde sa revue avant son commit. Sans git, rien ne change.
- **Bouton « ◆ Revue du groupe » sans `--fix` pour un groupe sensible** (choix de Mathis, « Sans --fix si sensible ») : il mettait toujours `/code-review high --fix`. Il met `/code-review high` quand un ticket du groupe est sensible ou ne l'a pas dit (dans le doute, sensible), comme la carte « Ensuite » et la suggestion du prompt. Le commit avant la revue ne vaut que pour un ticket dit non sensible.
- **Rechargement du mod** : la première réponse de l'outil après un rechargement dit l'état retrouvé (tickets, groupes, phase, ou la délégation) et qu'il n'y a rien à renvoyer ; la description de l'outil le dit aussi. La pause au redémarrage ne change pas.
- **Groupe confié en cours** : « ↗ en cours · session liée » dès que l'id de sa session est relevé, et compté au bandeau avant le premier signal relayé.
- **Plus de filet `notify_when_idle`** : il avait réveillé la discussion principale cinq fois pendant un groupe, dont quatre pour rien ; le message final de la session suffit, le relais rattrape un message perdu.
- **Exposition vérifiée avant une question de confidentialité** : la consigne des skills de cadrage fait vérifier l'exposition réelle par un sous-agent en lecture seule ; sans cette vérification, la question la dit « à confirmer ».
- **`CLAUDE.md` hors des tickets de groupe** : la consigne de `/to-tickets` garde une écriture de `CLAUDE.md` hors du « Fini quand » d'un ticket de groupe (un ticket était resté 19 heures en attente) ; c'est un geste de la discussion principale.
- **Documents communs hors du parallélisme** : `README.md`, `DECISIONS.md` et la carte du code (`carte-du-code.md`, `CODEMAP.md`) n'empêchent plus deux groupes de tourner ensemble, et `/to-tickets` les laisse hors de `files`.
- **Groupe d'un seul ticket sans logique** : un groupe d'un seul ticket ni sensible ni avec logique n'attend plus de revue du groupe (« ✓ revu par son ticket ») ; un groupe d'une icône avait eu quatre revues Opus en cascade.
- **Seuil de taille** : les « moins de 100 lignes » qui font relire les deux axes par un seul relecteur se comptent par `git diff --numstat`, sans les fichiers générés ni les binaires (346 lignes de SVG généré avaient compté).
- **Sécurité avec la revue du groupe** : la revue de sécurité, en lecture seule, part dans le même message que la revue du groupe, puis relit seulement le diff des correctifs ; la carte affiche « Revue du groupe ∥ Revue de sécurité ».
- **Constats sur du code antérieur au lot** : la consigne des relecteurs les fait classer à part, sans les corriger ; ils sont proposés en fin de lot comme un groupe « durcissement » (6 tickets sur 22 en venaient, traités au fil de l'eau).
- **Brief des sessions liées** : installation du worktree déclarée par le projet en première commande, avant toute lecture ; discussion principale désignée par sa seule référence `[ref]`, résolue par `ListAgents` (aussi dans `main` de `delegate`, et dans la réponse de l'outil à la session) ; compte rendu complet au relais seulement, une ligne de renvoi par SendMessage et en réponse finale (il était écrit trois fois) ; questions sensibles avant le premier ticket ; relecteur sans nouvelles depuis 10 à 15 minutes relancé ; sous-agent attendu par sa notification, sans Monitor ; `/tdd` sauté pour un ticket sans comportement testable ; Edit pour une modification unique ; visuel à valider : planche, intégration réversible, choix déclaré, validation au retour.
- **Sécurité corrigée après coup** : au retour d'un groupe, la discussion principale renvoie `security` avec les failles corrigées après coup ; le tableau de bord affichait « 0 corrigé » pour deux constats corrigés ensuite.
- **Consignes de revue par un fichier** : chaque revue reçoit ses consignes (périmètre, chemin du fichier des choix, points réservés au porteur, interdits, consigne des relecteurs) dans un fichier du dossier temporaire, dont le chemin suit la cible : `/code-review <niveau> <base>..HEAD consignes : <chemin>` ; un relecteur lancé par l'outil Agent le reçoit dans son prompt. Forme essayée avec Claude Code 2.1.310 (niveaux `low` et `high`, avec et sans `--fix`) : le fichier est lu d'abord et ne devient pas la cible. Consignes d'`/implement`, des revues, brief des sessions liées, revue d'un groupe rendu, revues de sécurité.
- **Cible en plage** : la revue d'un groupe vise `<base>..HEAD` (le repli « lui donner le nom de la branche » disparaît) ; celle d'un groupe rendu, la plage de ses commits, jamais un hash seul.
- **Zone sensible sans `--fix`** : quand un ticket du groupe touche une zone sensible, la revue du groupe tourne sans `--fix` et son relecteur n'applique que les constats qu'il retient.
- **Consigne des relecteurs** : un relecteur n'écrit jamais dans l'arbre de travail, même un instant ; la preuve rouge reste à la session ; seules les revues de groupe écrivent leurs correctifs.
- **Renvois à la règle des revues** : le tableau des revues du README renvoie à la section « Revues dans un sous-agent Opus » de `config/rules/agents.md` au lieu de redire modèle et effort.

### Corrigé
- **Délégation gardée** : dans une session liée, `delegate` est gardé par session (trois jours au plus, jamais sur un parcours fini) et revient quand le mod recharge le tableau de bord ; il se perdait.

---

## 0.55.0 — 2026-10-26

### Modifié
- **Effort de la session de diagnostic de bug** : « 🐞 Bug · session liée » ne laisse plus la session prendre l'effort de la discussion. La demande dit à Claude de la lancer en high pour une première tentative, en xhigh pour une deuxième quand une session de bug du parcours a déjà essayé de corriger ce même bug et qu'il est toujours là (son brief donne alors ce que la première a trouvé et essayé), de le passer à `start_session` (`effort`) ou à `claude --bg` (`--effort`) et de te le dire en une ligne. Pas de troisième session après un second échec : on replanifie ensemble. À la note de fin, si le bug est toujours là, Claude te le dit et propose la deuxième tentative au lieu de reprendre le parcours.

---

## 0.54.0 — 2026-10-22

Constaté le 22/10/2026 dans la rétro d'un parcours à quatre sessions liées : la discussion principale a changé de nom et de référence trois fois (redémarrages, renommages), le compte rendu d'un groupe n'est jamais arrivé et le premier envoi d'un autre a échoué ; les briefs recopiaient les règles du projet et l'effort des revues, et une copie s'est périmée (`xhigh` imposé alors que la règle venait de passer à `high`) ; la liste des choix déclarés, recopiée à la main dans sept ou huit consignes de revue par session, n'a pas empêché une passe `--fix` d'appliquer un correctif exclu, et un relecteur a rendu son rapport sans attendre le second axe ; deux sessions ont rendu la main en attendant une commande de tests sans délai maximal qui ne finissait pas ; `claude logs` rendait une sortie illisible.

### Ajouté
- **Compte rendu déposé au relais** : une session liée envoie son compte rendu final par SendMessage et le dépose aussi par l'outil (`{"report": "…"}`), dans le relais du parcours (`~/.claude/flow-board/relais/<id du parcours>.json`). Dans la discussion principale, chaque réponse de l'outil cite les comptes rendus déposés par les sessions des groupes pas encore rendus, : en entier la première fois et à chaque reprise (`resume`, ou discussion redémarrée), puis en une ligne qui renvoie au relais. Une session redémarrée sous un autre id ne masque pas le compte rendu de la précédente.
- **Fichier des choix déclarés** : la discussion principale tient `~/.claude/flow-board/choix/<id du parcours>.md` d'après le parcours et le relais (ses choix et ceux des sessions liées), réécrit à chaque changement. Les briefs, la revue d'un groupe rendu, les consignes d'`/implement`, d'`/implement-spec` et des revues citent son chemin au lieu de recopier la liste.
- **Consigne des relecteurs**, donnée telle quelle à chaque relecteur : attendre tous les axes d'une revue (Standards et Spec) avant de rendre son rapport, sans en relancer un ; ne pas relancer les tests ni les contrôles ; ne rien signaler ni appliquer de ce que la spec, le ticket ou le fichier des choix laisse à un autre groupe ; ne pas resignaler ni défaire les choix du fichier.
- **Renommer la discussion avant la première session liée** : la demande de lancement de la première session liée d'un parcours fait d'abord demander à la personne de renommer la discussion de son nom définitif ; la consigne d'`/implement` le rappelle au début de l'implémentation quand le parcours a plusieurs groupes.

### Modifié
- **Background par renvoi** : la consigne « Rédige toi-même le background » (groupes et pistes de rétro) ne fait plus recopier les règles (écritures permises, gestes réservés, dépôt public, modèle et effort des revues) : le background cite le document du projet pour les sessions déléguées, son `CLAUDE.md` et les règles communes par leur chemin, et ne garde que ce qui varie (tickets, autres sessions, décisions par renvoi, fichier des choix).
- **Commandes longues** : les règles de travail des sessions de groupe demandent un délai maximal pour chaque commande longue et interdisent de rendre la main en attendant un processus d'arrière-plan qui n'en a pas (le surveiller par Monitor ou l'arrêter).
- **Suivi sans `claude logs`** : la discussion principale suit une session liée par l'état git de son worktree, le tracker et `ListAgents` ; « ↻ Reprendre les pistes » et la rétro globale lisent le transcript `.jsonl` au besoin, plus `claude logs`.
- **Choix sensible jamais déclaré** : la description de `decided`, la réponse donnée aux sessions liées et une consigne ajoutée aux skills de cadrage (`grilling`, `grill-with-docs`, `grill-me`, `to-questionnaire`, `to-spec`, `to-tickets`, `domain-modeling`) font d'un choix qui touche une zone sensible une question à la personne ; une entrée de décision recopie la question et la réponse acceptées au lieu de les résumer.
- **Rétro et autres dépôts** : la consigne de `/retro`, la rétro globale et la demande de session liée des pistes gardent hors des items les pistes qui touchent un autre dépôt (plugins, config commune) et les rendent en une liste de corrections prête à confier à un agent de ce dépôt ; seules les pistes du dépôt courant vont à une session liée.

---

## 0.53.0 — 2026-10-20

Décidé le 20/10/2026 : les sessions liées d'un groupe prenaient l'effort de la discussion principale (high), alors que leurs tickets sont cadrés par une spec et que leurs revues tournent dans des sous-agents à l'effort explicite depuis la 0.52.0. L'outil `start_session` de l'app Desktop accepte un `effort` (sans jamais en donner un plus haut que celui de la discussion), et `claude --bg` accepte `--effort`.

### Modifié
- **Effort des sessions de groupe** : la demande de lancement dit à Claude de choisir l'effort de chaque session, medium par défaut, high si le groupe a un ticket qui touche une zone sensible (confidentialité, suppression de données, chiffrement, concurrence), s'il reste des choix de conception ou s'il touche plusieurs modules, de le passer à `start_session` (`effort`) ou à `claude --bg` (`--effort`) et de te le dire en une ligne. Les sessions de diagnostic de bug et de pistes de rétro gardent l'effort de la discussion.

---

## 0.52.0 — 2026-10-20

Décidé le 20/10/2026, après une recherche sur les forums et les comparaisons publiées : aucune ne montre qu'un effort `xhigh` relise mieux qu'un effort `high`, et la revue d'un groupe repasse déjà sur ce que chaque ticket a pu laisser. Par ailleurs, `/code-review` de Claude Code partait sans niveau : sans argument, il reprend le dernier niveau tapé, et le nombre de constats variait d'une revue à l'autre.

### Modifié
- **Revue d'un groupe en effort `high`** : son sous-agent relecteur passe d'Opus `xhigh` à Opus `high`, dans la discussion comme dans le brief des sessions liées.
- **Niveau de `/code-review` toujours passé** : `/code-review high --fix` pour la revue d'un groupe (bouton « ◆ Revue du groupe », brief des sessions liées, consignes) et `/code-review xhigh` pour la passe « bogues » d'un ticket qui touche une zone sensible. Ce niveau fixe le nombre de constats, pas l'effort de raisonnement.
- La revue de sécurité reste confiée à un sous-agent Opus `xhigh`.

---

## 0.51.0 — 2026-10-19

Constaté le 19/10/2026 dans une rétro de 18 pistes : 17 pistes envoyées « à une session liée » depuis le tableau de bord ont été enregistrées comme confiées (journal « 17 pistes confiés à une session liée », étape « Modifications en cours » ouverte, pistes « en cours ») alors qu'aucune session n'a été lancée. Le tableau de bord enregistrait l'envoi au clic, avant même que Claude reçoive la demande, et n'avait aucun moyen de voir qu'aucune session ne la prenait. Le message de « ↻ Reprendre les pistes » supposait ensuite une session lancée par le CLI (« claude agents, puis claude logs ») et demandait de rendre chaque piste faite ou écartée, puis de clore : appliqué à une session jamais lancée, il aurait clos la rétro en abandonnant les 17 pistes.

### Modifié
- **Pistes en cours au lancement seulement** : le clic sur « ↗ Traiter N pistes · session liée » met la demande dans le prompt et note « Session liée demandée pour N pistes » ; les pistes passent « en cours » et l'étape « Modifications en cours » s'ouvre quand la session est lancée (id relevé dans la réponse de `start_session` ou la sortie de `claude --bg`). D'ici là, elles portent ↗ dans la liste. Des pistes ajoutées à un envoi encore sans session le rejoignent, et la demande les liste toutes.
- **Pas de nouvel envoi pendant qu'une session a des pistes** : il aurait lancé une seconde session que le tableau de bord ne pouvait pas suivre, et ses pistes seraient restées « en cours » sans personne. Tant qu'elle travaille, chaque réponse de l'outil rappelle à Claude de garder ses pistes « doing » dans une liste renvoyée en route.
- **Message de reprise neutre et sans abandon** : « ↻ Reprendre les pistes » vaut pour l'app Desktop comme pour le CLI (outils de session de l'app, `claude agents` et `claude logs`, ou le transcript). Sans id de session relevé, Claude cherche d'abord la session ; s'il n'y en a aucune, il ne rend aucune piste et ne clôt pas la rétro.
- **Pistes pas faites rendues au choix** : à la note de fin, une piste que la session n'a pas faite revient « à faire » et à ton choix au lieu d'être écartée ; « écartée » est réservé aux pistes auxquelles tu renonces. Rendre des pistes au choix et clore dans le même appel est refusé. La demande de lancement, l'étape de la rétro et le refus de clôture le disent aussi.
- **Lancement impossible** : la demande de lancement dit à Claude de signaler un lancement impossible (outil absent, refus, erreur) au lieu de rendre les pistes ; le refus de clôture d'un envoi jamais lancé lui dit de ne les marquer ni faites ni écartées.

### Ajouté
- **« ⚠ Aucun lancement relevé »** : quand le tour qui suit ton message se finit sans session lancée, la carte le dit, avec « ↻ Redemander » et « Annuler » (les pistes reviennent au choix). Un tour ouvert par une notification ou une autre session ne compte pas. Le lancement, même plus tard, efface la marque.
- **« ↻ Redemander »**, grisé dès l'envoi et mis en avant après un tour sans lancement : la demande revient dans le prompt, précédée d'une consigne de vérifier d'abord qu'aucune session n'est partie sans que son id soit relevé.

### Corrigé
- Une session lancée pour un groupe ou un bug (« … › Groupe A · », « … › Bug · », même avec « › » et « · » déformés par la page de code du CLI Windows) pendant qu'un envoi de pistes attend n'est plus prise pour la session des pistes.
- « Annuler » sur un envoi fait avant cette version (étape déjà ouverte, pistes déjà « en cours ») remet toujours les pistes au choix et l'étape d'avant.

---

## 0.50.0 — 2026-10-19

Constaté le 19/10/2026 : une spec écrite par `/to-spec` a été relue, avant d'être montrée, par un sous-agent Opus en effort xhigh. La règle « un texte soumis à l'accord passe la revue » avait hérité du sous-agent des revues de code, alors que l'advisor, qui voit toute la discussion, est le contrôle voulu pour une spec.

### Modifié
- **Spec relue par l'advisor** : l'étape « Rédiger la spec » de `/to-spec` demande de consulter l'advisor avant de montrer ou de publier la spec, pas un sous-agent de revue ; sans outil `advisor`, Claude la relit lui-même dans la discussion.

---

## 0.49.0 — 2026-10-19

Constaté le 19/10/2026 dans une session liée : la règle des revues (toute revue dans un sous-agent Opus, effort xhigh) et le brief (« sans sous-agents qui écrivent », puis `/code-review --fix` lancée par la session) se contredisaient, et aucun texte ne disait comment s'applique `--fix` quand la revue est confiée à un sous-agent. La session a fait relire le groupe en lecture seule, puis a écrit elle-même les correctifs : avec son modèle et son effort, et sans que le relecteur les relise.

### Modifié
- **Revue du groupe dans un sous-agent relecteur qui écrit ses correctifs** : `/code-review --fix` tourne dans un sous-agent (general-purpose, Opus, effort xhigh) qui lance la revue et applique lui-même ses correctifs ; Claude relit ensuite le diff de ces correctifs, relance les contrôles et les commite. Même consigne partout : brief des sessions liées (point 4, et le point 3 nomme ce relecteur comme seule exception à « sans sous-agents qui écrivent »), demande de revue d'un groupe rendu sans revue, étapes d'`/implement` et note ajoutée à `/code-review` dans la discussion principale (qui dit aussi de passer ses consignes au sous-agent : il ne les reçoit pas). L'interdiction venait d'une suggestion d'une session de rétro, pour un travail en séquence ; un relecteur seul, lancé une fois les tickets commités, ne la contredit pas (lecture de Claude, la raison n'était pas écrite).
- **Revue de sécurité en effort xhigh** : le sous-agent relecteur reçoit `effort xhigh` en plus du modèle Opus (brief, bouton, avis), comme le veut la règle des revues : sans effort, il prenait celui du poste.

---

## 0.48.1 — 2026-10-16

### Documentation
- Commandes de développement en chemins relatifs au dépôt (`plugins/<plugin>`), quel que soit l'emplacement du clone.

---

## 0.48.0 — 2026-10-16

Rétro d'un parcours du 16/10/2026, pistes validées par Mathis.

### Modifié
- **Délégation à une session liée, `notify_when_idle` réservé au CLI** : dans l'app Desktop, l'avis d'inactivité est inopérant ; la demande ne l'y fait plus envoyer (lancement d'un groupe, revue d'un groupe revenu sans revue). `wake_when_done` et le compte rendu par `SendMessage` suffisent.
- **Décisions relayées par renvoi** : le background d'une session liée renvoie au fichier de décisions du projet et aux commentaires « mise à jour du porteur » au lieu de recopier des réglages ; une décision prise dans la discussion principale s'y écrit avant d'être relayée, avec la phrase exacte de Mathis ; une décision qui remplace un geste humain (accord, validation, ok de dépense) se confirme par Mathis directement dans la session liée. La session relit ces décisions et commentaires avant chaque ticket.
- **Geste de Mathis prévu par le groupe** : il ne bloque pas le ticket au tableau de bord ; le ticket reste « en cours », ligne « Statut : en attente (porteur) ».
- **Pause au redémarrage** : si l'app ou la discussion redémarre, le parcours passe en pause et ne reçoit plus les relais ; la demande dit de le reprendre par `{"resume": "<id>"}` avant toute autre écriture, puis de rendre les statuts faits entre-temps d'après le tracker ; une session liée qui trouve le parcours en pause continue ses tickets et le signale.

---

## 0.47.1 — 2026-10-16

### Changé
- **Couleur renommée et licence** : la clé de palette de cette teinte (`#E8913A`) s'appelle désormais `tangerine`, sans changement à l'écran ; licence MIT déclarée.
- **mattpocock-skills fourni par la marketplace** : une copie figée de la 1.3.1 est dans `plugins/mattpocock-skills`, installée sous le même nom ; une mise à jour de l'amont ne peut plus casser le catalogue. L'en-tête de `catalog.ts` le dit.

### Tests
- Exemples neutres : le cas de découpage en groupes et les parcours d'exemple ne reprennent plus de vrais projets.

---

## 0.47.0 — 2026-10-16

Demandé par Mathis : l'outil `flow` se veut une tenue de compte silencieuse, mais chaque appel restait dans la conversation avec son JSON et sa réponse ; et la commande suivante du parcours peut se proposer d'elle-même dans le prompt.

### Ajouté
- **Ligne compacte des appels de l'outil `flow`** : la ligne de l'appel (`ToolUse`) devient une seule ligne grisée qui dit ce qu'il enregistre, lue sur son entrée (« flow-board · étape review », « flow-board · 2 tickets faits », « flow-board · 1 décision »…) ; son résultat (`ToolResult`) ne dessine plus rien. Un appel en erreur ou interrompu garde le dessin de Claude Code, comme les autres outils.
- **Suggestion grisée de la suite** : à la fin d'un tour de la discussion principale, la commande du bouton principal de la carte « Ensuite » se propose dans le prompt vide (`$.prompt.suggest`), `/flow-board:compte-rendu` une fois tous les tickets faits et relus. Rien quand une question attend la personne (question du grilling, réponse qui finit par « ? »), dans une session liée, quand la suite n'est pas une commande (lancer un groupe, attendre une session liée, revue sur la ligne d'un groupe) ni pour la rétro d'un parcours à sessions liées. Un second essai part 300 ms plus tard si le premier tombe encore dans le tour.
- **Pas de push suggéré en cours de parcours** : tant qu'un parcours est actif, la suggestion de git-board (`/project:push`) est écartée ; elle revient hors parcours.

### Corrigé
- La ligne « Version actuelle » du README, restée à 0.46.0.

---

## 0.46.1 — 2026-10-16

Constaté dans un projet sans git (dossier synchronisé dans le cloud) : les consignes de revue disaient « point fixe : le commit d'avant le ticket », qui n'existe pas hors d'un dépôt. Les sessions improvisaient : l'une relisait des fichiers entiers d'après la liste des fichiers modifiés (la revue du groupe relisait alors en entier ce que chaque revue de ticket avait déjà relu), une autre gardait une copie des versions d'avant chaque ticket et relisait de vraies différences. Ce correctif fait de la seconde méthode la règle.

### Corrigé
- **Point fixe des revues sans git : la copie d'avant le ticket.** Quand le projet n'est pas un dépôt git, avant de toucher au premier fichier d'un ticket, Claude copie les fichiers qu'il va modifier dans le dossier temporaire de la session (chemin absolu), un sous-dossier par ticket qui garde le chemin dans le projet. Le point fixe d'un ticket est sa copie ; celui d'un groupe est, fichier par fichier, la plus ancienne copie parmi ses tickets (un fichier touché seulement par un ticket suivant n'a pas de copie du premier). Les revues comparent la copie au fichier actuel (diff unifié ; `git diff --no-index` marche hors d'un dépôt) au lieu de relire les fichiers entiers ; un fichier créé par le ticket se lit en entier. La règle est écrite partout où un point fixe est donné : étapes « Revue du ticket » et « Revue du groupe » envoyées avec `/implement` (champ `noGitHint` des étapes du catalogue), passe « bogues », consigne de la revue d'un groupe, avis de sécurité, reprise d'un ticket interrompu, brief des sessions liées (tickets, revue du groupe, sécurité), demande de revue d'un groupe rendu sans revue, et bouton « ⛨ Revue de sécurité ». Dans un dépôt git, le texte ne change pas.
- La consigne envoyée avec un skill mesure le dépôt au moment où elle part, comme le brief des sessions liées (une seule fonction, `measureRepo`) ; le bouton « ⛨ Revue de sécurité » le mesure aussi, et ne donne plus `git diff <base>..HEAD` dans un projet sans git.

---

## 0.46.0 — 2026-10-15

Demandé par Mathis : la règle des revues vit dans flow-board (le `CLAUDE.md` global n'y renvoie plus que par une ligne), le tableau de bord montre leur ordre, et Claude lance lui-même la revue de sécurité.

### Ajouté
- **Ordre des étapes et des revues sur la carte de l'Implémentation** : deux lignes grisées, « Par ticket : Lire spec et ticket › Boucle TDD › Contrôles › Revue du ticket › Commit et suivi » et « Par groupe, ses tickets faits : Revue du groupe › Revue de sécurité › Rendu du groupe ». Les étapes d'un groupe (`groupSteps` du catalogue) ne sont pas suivies : les revues restent des événements marqués sur la ligne du groupe.
- **Consignes de revue dans les étapes** : la consigne de « Revue du ticket » (axes Standards et Spec, point fixe ; passe « bogues » `/code-review` dans le même message pour une zone sensible, avec la liste des choix déclarés) et celles de chaque groupe partent vers Claude avec `/implement`. La revue d'un groupe lancée par la personne reçoit aussi sa consigne : interactions entre les tickets, choix déclarés à ne pas resignaler, et un conflit entre la spec et une consigne qu'elle ne tranche pas mais remonte. Le brief des sessions liées le dit aussi.

### Modifié
- **Revue de sécurité lancée par Claude, partout** (décision de Mathis du 15/10/2026) : après la revue du groupe, Claude juge si elle vaut la peine et, si oui, lance lui-même un sous-agent relecteur (general-purpose, Opus, lecture seule) limité à `git diff <base du groupe>..HEAD`, sans corriger ce qu'il trouve ; les failles vont à la personne, qui décide. Plus de `/security-review` (il relit toute la branche face à la branche par défaut) : le bouton du groupe devient « ⛨ Revue de sécurité · sous-agent relecteur » et met cette demande dans le prompt ; la commande quitte l'onglet Commandes. Le champ `security` de l'outil garde son rôle (avis, puis constats et corrigés).
- Étapes renommées : « Vérifications » devient « Contrôles », « Revue de code » « Revue du ticket », « Commit » « Commit et suivi » (ids inchangés).

### Corrigé
- **La passe « bogues » ne marque plus un groupe relu** : un `/code-review` chargé pendant qu'un ticket est en cours dans la discussion, à son étape Contrôles ou Revue du ticket (ou qu'un ticket relayé l'est, dans une session liée) est la passe « bogues » de ce ticket. Il marquait relus les groupes finis (et, relayé, tout le groupe de la session), si bien que le bouton de la revue du groupe disparaissait sans revue. Il ne laisse plus qu'une ligne au journal, et sa consigne est celle d'une passe « bogues ». Le brief demande à la session de passer chaque ticket « en cours » dans le tracker en le commençant : c'est ce statut relayé qui fait reconnaître la passe.

---

## 0.45.1 — 2026-10-15

Rétrospective d'un parcours en sessions liées : revues en double ou hors périmètre, règle shell peu suivie.

### Modifié
- **Revue de sécurité d'un groupe par un sous-agent relecteur** : le brief ne fait plus lancer `/security-review`, qui ignore la base qu'on lui donne et calcule son diff contre la branche par défaut (les fichiers des autres groupes y passaient). La session confie la revue à un sous-agent relecteur (general-purpose, Opus, lecture seule) avec pour seul périmètre `git diff <base>..HEAD` (sans git : les changements du groupe ; groupe rendu sans revue : ses commits) et les critères de `/security-review`. Les failles vont toujours au compte rendu, sans correction. Le relais ne voit plus cette revue par lui-même (il relevait le lancement de `/security-review`) : l'état de sécurité du groupe vient du `{"security": …}` que la discussion principale envoie d'après le compte rendu.
- **Passe « bogues » en même temps que la revue du ticket** : pour un ticket qui touche une zone sensible, `/code-review` de Claude Code part dans le même message que `/mattpocock-skills:code-review`, sur le même périmètre (point fixe : le commit d'avant le ticket), avec la liste des choix déjà déclarés (`decided`) à ne pas resignaler.
- **Revue du groupe ciblée** : `/code-review --fix` reçoit la liste des choix déjà déclarés et se concentre sur les interactions entre les tickets, chacun ayant eu sa revue. Même consigne pour la revue d'un groupe rendu sans revue.
- **Règle shell en une ligne positive** : « écrire le script par Write, puis le lancer par une commande simple » ; le dossier temporaire se désigne par son chemin absolu, lu une fois (`printenv CLAUDE_JOB_DIR`, seule dans sa commande), puis écrit en clair, au lieu d'une variable d'environnement que la garde du worktree refusait dans une commande composée.
- La description de l'outil `flow` le dit aussi.

---

## 0.45.0 — 2026-10-15

Rétrospective d'un parcours en sessions liées : une session fille a envoyé son compte rendu au nom de la discussion mère, renommée entre-temps ; le message est parti nulle part (« No agent named … is reachable »).

### Ajouté
- **Adresse stable de la discussion principale** : le brief demande à la mère de lire dans `ListAgents` son nom et sa référence entre crochets (« <nom> [ref] » : le nom peut changer, la référence non) et de les donner à chaque session. Si le nom ne répond plus, la session relit `ListAgents`, trouve la ligne de cette référence et envoie à « <nom du moment> [ref] » tel que la liste l'affiche (SendMessage ne résout une référence que lue à l'instant dans une liste) ; sinon elle le dit en tête de son message final.
- **Champ `main` de l'outil** : la session le passe avec `delegate` ; il est gardé avec la délégation (`Board.delegate.main`) et chaque réponse de l'outil dans la session rappelle comment joindre la discussion principale. Sans `main`, la réponse renvoie au nom et à la référence du brief : flow-board ne connaît ni le nom ni la référence de la mère par lui-même.

---

## 0.44.4 — 2026-10-15

Signalé par Mathis : la ligne qui décrit un groupe s'étalait sur plusieurs lignes avec tous les chemins de ses fichiers.

### Modifié
- **Fichiers d'un groupe résumés** : la ligne d'un groupe montre le nombre de ses fichiers (« 7 fichiers ») au lieu de leurs chemins complets. Les chemins restent enregistrés et servent toujours à décider quels groupes peuvent tourner en parallèle.

---

## 0.44.3 — 2026-10-15

Signalé par Mathis : des sous-agents finis depuis longtemps restaient « en cours » (39 h) dans la carte Sous-agents.

### Corrigé
- **Sous-agent rendu fini** : un appel Agent sans `run_in_background` était pris pour un lancement en fond ; quand il rendait un sous-agent déjà fini (`completed`), son SubagentStop était passé avant que son id soit connu, et la ligne restait « en cours » pour toujours. Le statut rendu par l'appel fait maintenant foi.
- **Fins manquées rattrapées** : au début et à la fin de chaque tour de la boucle principale, les sous-agents encore « en cours » sont confrontés à `$.agent.list()`. Un sous-agent fini, échoué ou arrêté, ou absent de la liste, passe fini (ou échoué, ou annulé), sans durée affichée puisque sa fin réelle n'est pas connue. La fin du tour d'un sous-agent le marque aussi fini.

---

## 0.44.2 — 2026-10-15

Demandé par Mathis après la 0.44.1 : corriger les autres endroits du tableau de bord où une partie du contenu restait invisible.

### Corrigé
- **Éléments d'une phase** : jusqu'à 60 gardés au lieu de 30 ; au-delà de 30, les suivants étaient perdus à l'enregistrement.
- **Livrables** : au-delà de 14, un bouton « ▸ tout voir (N) » / « ▾ réduire » ; les suivants n'étaient signalés nulle part.
- **Sous-agents** : au-delà des 3 derniers terminés, « ▸ tous les terminés (N) » montre les autres (le parcours garde 12 sous-agents au plus, en cours compris).
- **Tickets et journal** : « tout voir » montre tout ce qui est gardé (150 tickets, 80 entrées), au lieu de s'arrêter à 60.
- **Textes coupés** : dans le panneau, les libellés d'éléments, les noms de tickets, les « après : » et « attend : », les décisions à prendre, la ligne d'un groupe, les noms de sous-agents, le détail d'un livrable et les entrées du journal passent à la ligne au lieu de finir en « … ». Les titres et le bandeau restent sur une ligne. Les textes sont gardés jusqu'à 300 caractères (120 ou 160 avant).

---

## 0.44.1 — 2026-10-15

Signalé par Mathis : au-delà de 14 éléments (décisions d'un grilling, hypothèses d'une chasse au bug…), la liste finissait par « +7 » sans moyen de voir le reste.

### Corrigé
- **Liste des éléments dépliable** : le « +N » muet devient un bouton « ▸ tout voir (21) », qui affiche tous les éléments, puis « ▾ réduire ». Vaut aussi pour la liste d'un détour.

---

## 0.44.0 — 2026-10-15

Pistes de la rétro du parcours « Tickets lots, espace privé, prompts » (qwen-image-local), transmises par la session de cadrage.

### Ajouté
- **Choix d'une session liée relayés aussitôt** : en mode `delegate`, l'outil accepte `decided` en plus de `set` et `note`. Le choix part au relais ; la discussion principale le montre tout de suite dans « ⚑ Décidé sans toi », marqué de son groupe (« ↗ Groupe A »), et le compte dans le bandeau. « ✓ Relu » l'enregistre relu ; sinon il s'enregistre au retour du groupe. Avant, une session liée ne pouvait donner ses choix que dans son compte rendu final.
- **Règles de travail dans le brief d'une session liée** (« Confie ce groupe à une session liée ») : écrire un script par Write puis le lancer par une commande simple (sans heredoc, `cd` ni variable de chemin) ; ne pas attendre par `sleep` ; un commentaire daté « mise à jour du porteur » sur un ticket quand Mathis change d'avis ; citer un nombre de tests d'après la ligne de résumé de la sortie. Dans un dépôt git, `/security-review` reçoit la base de la branche, sans laquelle elle relisait tous les groupes depuis le début.

---

## 0.43.0 — 2026-10-15

Demandé par Mathis : le bouton Rétro doit faire faire la rétro dans la session mère et dans les sessions filles, avec un compte rendu global dans la mère ; et pas de bouton de revue pour un groupe déjà relu. Pour les sessions filles, Mathis a choisi des sous-agents qui relisent leurs transcripts plutôt qu'une demande envoyée à chaque session.

### Ajouté
- **Rétro d'un parcours à sessions liées** : le bouton Rétro (carte « Ensuite », « Autres commandes ») met `/retro` dans le prompt avec une demande à Claude : un sous-agent par session fille, en parallèle, fait la rétro de sa session sur son transcript (étapes du skill transmises) ; la mère fait la sienne, puis un compte rendu global, pistes fusionnées par sévérité avec leurs sessions d'origine. Sans session fille, `/retro` seul.

### Corrigé
- Un groupe relu dans sa session liée sans que le relais le voie revenait avec le bouton « Revue du groupe · session liée ». La demande de délégation dit désormais d'envoyer `reviewed` avec `returned` quand le compte rendu de la session confirme la revue, et l'outil l'accepte dans le même appel : le groupe revient relu, sans bouton. La réponse à un `returned` sans revue le rappelle.

---

## 0.42.0 — 2026-10-14

Demandé par Mathis : dans l'Implémentation, la carte « Ensuite » proposait « Revue du groupe · /code-review --fix », alors que les sessions liées relisent leur groupe ; elle doit recommander quoi lancer.

### Modifié
- **Carte « Ensuite » d'un parcours à groupes, pendant l'Implémentation** : elle recommande le lot de groupes en parallèle (sessions liées, ou `/implement-spec`), sinon le prochain groupe prêt (session liée, ou ici), le groupe commencé ici d'abord ; un groupe gardé pour la discussion du découpage (« cette discussion ») propose d'abord « Lancer ici ». Elle dit quand un ticket est en cours ici, quand il ne reste qu'à attendre des groupes en session liée, puis quels groupes attendent leur revue. Plus de bouton `/implement` ni `/code-review` dans la carte ; la Rétro reste. Sans groupes, rien ne change (la revue du lot reste dans la carte).
- La revue d'un groupe ne se propose plus que sur sa ligne.

### Corrigé
- Un groupe rendu par sa session liée avant la 0.39.0 n'avait pas de trace `delegated` : sa ligne proposait `/code-review --fix` ici, sur une branche déjà fusionnée. Elle est retrouvée dans le journal du parcours, et le bouton devient « Revue du groupe · session liée ».

---

## 0.41.0 — 2026-10-14

Demandé par Mathis : le mod ne lance plus `/anthropic-skills:renommer-discussion`.

### Retiré
- **Titre de la discussion en fin d'exécution** : quand une exécution de tickets (file lancée depuis le panneau, ou tickets passés « en cours ») se terminait, le mod lançait `/anthropic-skills:renommer-discussion`. Il ne le fait plus ; le skill reste disponible à la main.

---

## 0.40.0 — 2026-10-14

Demandé par Mathis en regardant un parcours dont le groupe A tourne en session liée : compteurs figés, « fait ↗ à vérifier », « ↩ cette discussion » à côté de « session liée au travail », une ligne d'avancement en double, un état « À toi de jouer » faux, et un bandeau trop chargé.

### Ajouté
- **Tickets relayés comptés à l'affichage** : compteur du haut, du groupe et du bandeau. Un ticket fait dans la session lève ses dépendances dans son groupe, pas dans les autres (autre branche). Le parcours enregistré n'avance toujours qu'au retour du groupe. Tant qu'un groupe est confié, ni le compte rendu ni la livraison ne sont proposés, même tous ses tickets relayés faits.
- L'en-tête dit « Session liée au travail » tant qu'un groupe confié a sa session en cours.
- Un ticket en cours porté par une autre discussion le dit sur sa ligne (« ⇆ autre discussion »).

### Modifié
- Ticket fait : coche verte et titre grisé, sans libellé (« fait », « fait ↗ à vérifier »).
- Un groupe confié montre tous ses tickets et ne dit plus « ↩ cette discussion » ; son en-tête passe en ambre (« session terminée il y a … ») si la session s'arrête avec des tickets ouverts. Il reste au travail tant qu'il n'est pas rendu, même tous ses tickets relayés faits.
- Carte de l'Implémentation : plus de suivi ticket par ticket (ticket en cours, étapes) ; les vagues et les groupes suffisent.
- Bandeau sur une ligne : parcours, feuille de route, phase, tickets, groupes en session liée, sous-agents, « ⚑ à relire ». Plus d'état de la session, d'étape, de pourcentage ni de ligne des tickets en cours.

### Retiré
- La ligne bleue « ↗ il y a … · 1/4 faits · … » d'un groupe confié.

---

## 0.39.0 — 2026-10-14

Demandé par Mathis : le bouton « Revue du groupe » reste-t-il utile maintenant que la session liée relit son groupe ? Oui pour un groupe fait dans la discussion ; pour un groupe fait en session liée et rendu sans revue, il lançait `/code-review` sur une branche déjà fusionnée, sans rien à lire, et marquait pourtant le groupe relu.

### Ajouté
- **« ◆ Revue du groupe · session liée »** sur un groupe fini, fait par une session liée et rendu sans revue : la demande va dans le prompt, et Claude fait faire la revue par la session (branche remise au niveau de la branche principale, `/code-review --fix` sur les commits du groupe, correctifs commités, `/security-review` si utile).
- Champ `reviewed` de l'outil : marque relus des groupes finis dont la revue a tourné ailleurs (leur session liée).
- Un groupe rendu garde la trace de sa session liée (`delegated`), y compris quand le plan des groupes est renvoyé.

### Modifié
- La carte « Ensuite » ne propose plus `/code-review --fix` quand les seuls groupes à relire ont été faits par une session liée ; la livraison attend toujours leur revue.

---

## 0.38.0 — 2026-10-14

Demandé par Mathis après la relecture du groupe A de qwen-image-local, fusionné et poussé sans revue du groupe : un groupe confié à une session liée n'avait aucun endroit où sa revue marchait.

### Ajouté
- **La session liée relit son groupe elle-même** : une fois ses tickets commités, elle lance `/code-review --fix`, relit et commite ses correctifs, puis `/security-review` si elle la juge utile (sans en corriger les failles, qui vont dans son compte rendu).
- **Les revues passent par le relais** : leur chargement dans la session liée s'y inscrit (`reviewedAt`, `securedAt`), la ligne du groupe affiche « ◆ revu » et « ⛨ sécurité relue », et un groupe rendu (`returned`) garde ces revues : il est relu, et « Version et push » n'attend plus.

### Modifié
- La demande de lancement écrit en clair les étapes d'`/implement` (`/mattpocock-skills:tdd`, contrôles, `/mattpocock-skills:code-review` par ticket même pour un petit diff, commit) : `/mattpocock-skills:implement` est réservé à l'utilisateur et la session ne pouvait pas le lancer.
- La discussion principale ne fusionne la branche qu'une fois la revue du groupe faite d'après le compte rendu de la session, et envoie l'avis et les constats de sécurité de la session (`security`). Un groupe rendu sans revue relayée le fait dire dans la réponse de l'outil, pour que Claude le signale.
- La description de l'outil fait une exception, pour les sessions liées, à « la personne lance /security-review, jamais Claude ».

---

## 0.37.0 — 2026-10-14

Demandé par Mathis après les groupes A et B de qwen-image-local : voir dans la liste des discussions que les sessions filles viennent de la même discussion mère.

### Ajouté
- **Titre des sessions liées préfixé par le parcours** : « <parcours> › Groupe A · File d'attente », et de même « <parcours> › Bug · … » et « <parcours> › Pistes · … ». Le titre du parcours est coupé à 28 caractères (« … » au-delà) et perd ses guillemets, `$`, `\` et accents graves, puisqu'il passe aussi dans `claude --bg -n "…"`.

### Modifié
- Le groupe d'une session liée se lit dans son titre après le dernier « › » : le titre du parcours, en tête, peut lui-même nommer un groupe.

---

## 0.36.0 — 2026-10-14

Demandé par Mathis après la 0.35.1 : voir avancer un groupe confié à une session liée, pas seulement à la fin.

### Ajouté
- **Avancement en direct des sessions liées.** La session liée relaie, dans `~/.claude/flow-board/relais/<id du parcours>.json` (une entrée par session, repli sur `$.store`), les statuts de ses tickets d'après ses mises à jour Asana, ses commits, ses tests et sa fin de session. La discussion principale le relit toutes les 5 secondes tant qu'un groupe est confié, et l'affiche sur le groupe (ligne « ↗ il y a … · 1/4 faits · en cours : … »), sur ses tickets (« en cours ↗ », « fait ↗ à vérifier ») et dans le bandeau (« ↗A 1/4 »).
- `delegate` accepte `group` (l'id du groupe), que la demande de lancement donne à la session.

### Modifié
- Une session liée peut encore envoyer `set` (un statut changé sans mise à jour Asana) et `note` : ils vont au relais. Le reste d'un appel de l'outil reste refusé, et la réponse ne dit plus « ne plus appeler l'outil ».
- Les statuts relayés restent un affichage : les tickets du parcours n'avancent qu'au compte rendu final (`set` + `returned`), après vérification et fusion.

---

## 0.35.1 — 2026-10-14

Constaté sur le groupe A de qwen-image-local, confié à une session liée depuis le CLI : la discussion principale restait sur Tickets et la session liée affichait « Aucun workflow sélectionné ».

### Corrigé
- **Confier un groupe ouvre la phase Implémentation** : le parcours restait sur la phase d'avant (Tickets), puisque seul le chargement de `/implement` changeait de phase, et la discussion principale ne le charge pas.
- **Un push avant l'implémentation ne la ferme plus** : `/project:push` des documents du découpage sautait Implémentation et Compte rendu pour aller à Version et push, et le parcours ne pouvait plus y revenir (un `/implement` ouvrait même un nouveau parcours). Lancer `/implement` ou confier un groupe revient maintenant à la phase sautée, quand rien n'a été fait depuis hors livraison ; la livraison redevient à faire.
- **Id de la session lancée par `claude --bg` après un brief en heredoc** : les apostrophes du brief ouvraient une fausse chaîne qui cachait le `claude --bg` de la ligne suivante, et le groupe restait « session liée à lancer ». Le corps d'un heredoc est maintenant sauté au découpage de la commande.
- **Bandeau de la session liée** : il disait « Aucun workflow sélectionné » ; il dit « ↗ Session liée · « <parcours> » », comme le panneau, sans proposer de reprise.

---

## 0.35.0 — 2026-10-14

Les sessions liées supposaient l'app Desktop : les demandes dictaient `start_session`, que le CLI n'a pas, et la « note de fin » qui relance la discussion principale vient de l'app. Constaté en comparant Desktop et CLI le 14/10.

### Ajouté
- **Sessions liées depuis le CLI.** Les demandes des trois boutons (« ↗ Session liée » et « ⇉ … · sessions liées » sur les groupes, « 🐞 Bug · session liée », « ↗ Traiter N pistes ») valent dans les deux : Claude choisit selon ses outils, pas selon la surface (une session du CLI ouverte dans VS Code n'a pas `start_session` non plus). Dans le CLI : `ListAgents` pour connaître le nom de la discussion principale, `claude --bg -n "<titre>"` (avec `-w` dans un dépôt git), puis la fille envoie son compte rendu final par `SendMessage`, ce qui réveille la discussion principale même inactive (vérifié le 14/10) ; `notify_when_idle` sert de filet.
- **Id des sessions lancées par `claude --bg`** relevé dans sa sortie (« backgrounded · <id> · <titre> ») : la session va au groupe que son titre nomme, comme avec `start_session`. Seul un vrai lancement compte (un segment de commande qui commence par `claude … --bg`), pas une sortie relue.

### Corrigé
- **Session liée dans un worktree** : sa racine est celle du worktree, donc son fichier de parcours n'est pas celui du projet. `delegate` y répondait « No workflow » sans la mettre à part, et ses skills pouvaient ouvrir un parcours. `delegate` accepte maintenant un parcours absent d'ici et lit son titre, en lecture seule, dans le board du dépôt principal ; le panneau d'un board vide dit « ↗ Session liée du parcours « … » » au lieu de l'accueil.
- **Diagnostic de bug en session liée** : la session reprend le parcours (`resume`), elle doit donc lire le même fichier. La demande dit maintenant de rester dans ce dossier (`use_worktree false`, pas de `-w`) ; avant, l'app pouvait la lancer dans un worktree.
- **« ↻ Reprendre les pistes »** s'affiche dès que des pistes sont chez une session, même si son id n'a pas été relevé.

### Modifié
- Les comptes rendus demandés aux sessions dans un dépôt git donnent leur branche, que la discussion principale fusionne.

---

## 0.34.2 — 2026-10-14

### Corrigé
- **`weight` et `tabular` retirés** (adoptés en 0.34.1) : l'app desktop embarque son propre Claude Code (2.1.295 sur le Mac le 14/10), qui les refuse (« Text prop "tabular" is not allowed ») et dessine alors à la place du board, qui disparaît. Le gras repasse par `bold`, au même rendu. Le correctif des tours de sous-agents de la 0.34.1 reste.

---

## 0.34.1 — 2026-10-14

### Corrigé
- **Le bandeau ne dit plus « Claude travaille » quand un sous-agent de fond démarre** pendant que la main est à la personne. Depuis Claude Code 2.1.299, `turn.start` se déclenche aussi pour les tours des sous-agents ; seul le fil principal compte désormais.

### Modifié
- **Durée de l'état en direct en chiffres de largeur fixe** (`tabular`) : sur desktop, elle ne bouge plus d'une seconde à l'autre.
- **Gras au nouveau format** : le gras passe par `weight: 'semibold'`, et non plus par `bold`, déprécié depuis Claude Code 2.1.299. Le rendu ne change pas (`bold` y était lu comme `semibold`).

---

## 0.34.0 — 2026-10-14

Revue du parcours d'une session du 13/10 : le bouton « ⇉ A ∥ D ∥ E · /implement-spec » y était proposé à tort (A et D modifient la même page, un seul PowerBI peut être piloté, pas de git), C n'expliquait pas pourquoi il restait hors du lot, l'export qui attendait le retour d'un expert restait caché dans un groupe en attente, et le groupe « ↩ cette discussion » ne pouvait pas partir en session liée.

### Ajouté
- **Ressources exclusives** (`groups[].resources`) : ce qu'un groupe ne partage pas avec un autre qui travaille en même temps (une application pilotée à l'écran comme « PowerBI Desktop », une base, un appareil, un compte). Deux groupes qui en partagent une ne vont pas dans le même lot, même sans fichier commun. Les noms se comparent sans casse ni espaces doublés.
- **Fichiers par ticket** (`tickets[].files`), lus dans ses critères d'acceptation : ils s'ajoutent à ceux de son groupe tant que le ticket est ouvert. La réponse de l'outil signale un groupe qui déclare un dossier contenant un fichier nommé par un autre groupe.
- **Raisons et autres lots** : un groupe prêt resté hors du lot dit pourquoi (« ∦ A : tables », le groupe et le fichier ou la ressource en commun), y compris face à un groupe en session liée ou en cours ici. Chaque groupe écarté ouvre un autre lot possible (trois au plus, « Autres lots possibles »).
- **Tickets prêts d'un groupe qui attend** : « ▶ Lancer le prêt » (ou « les N prêts ») lance avec `/implement` les tickets sans bloqueur ouvert d'un groupe dont d'autres tickets attendent.
- **Lots en sessions liées** : « ⇉ A ∥ B en parallèle · sessions liées » confie chaque groupe du lot à sa session liée. La demande fait régler d'abord avec la personne ce dont les sessions auront besoin, lancer une session par groupe avec un titre « Groupe <id> · … » (le mod relie ainsi chaque id de session à son groupe), et rédiger le brief : `{"delegate": "<id du parcours>"}` d'abord, puis `/implement`, le `CLAUDE.md` du projet, pas de sous-agents qui écrivent, un compte rendu par ticket.
- **Mode `delegate`** de l'outil : la session liée se déclare ; ses skills n'ouvrent ni ne reprennent aucun parcours (avant, un `/implement` lancé dans une session liée pouvait reprendre le parcours de la discussion principale restée inactive plus de 30 minutes), l'outil n'y enregistre rien, et son panneau dit « ↗ Session liée du parcours « … » ».
- **`returned`** : à la note de fin d'une session liée, Claude envoie les statuts de ses tickets dans `set` avec `{"returned": ["<id du groupe>"]}`, qui rend le groupe au tableau de bord. Un groupe confié reste hors des lots et des lancements, mais ses fichiers et ressources retiennent ceux qui les partagent ; « Annuler » le rend tant que sa session n'est pas lancée.

### Modifié
- **« ↗ Session liée » sur un groupe** confie le groupe à une session liée qui travaille pour la discussion principale, au lieu de lui faire reprendre le parcours (`resume`) : plusieurs groupes peuvent ainsi avancer en même temps, chacun dans sa session, avec un seul écrivain sur le parcours. Le bouton est proposé sur tout groupe prêt, celui qui « continue ici » compris. Le diagnostic de bug en session liée garde `resume`.
- **`/implement-spec` seulement dans un dépôt git** : hors d'un dépôt, ni le bouton du lot ni celui de la sélection ne le proposent, et un lancement est refusé (le skill a besoin d'une branche d'intégration et de worktrees). Le mod relève la présence du dépôt au démarrage (`sync.isRepo`).
- La demande à `/implement-spec` lève la contradiction avec le skill : un implémenteur par groupe, à la place d'un par ticket (étape 4), dans son worktree, un commit par ticket, le merger fusionnant la branche du groupe une fois fini ; le reste du skill s'applique.
- **« ↩ cette discussion »** n'est dit que dans la discussion qui a envoyé le plan (le mod la retient, `continuesIn`) ; vu d'ailleurs, « ↩ discussion de découpage ». Pas de lien cliquable : le mod ne connaît que l'id de transcription d'une discussion.
- La consigne de `/to-tickets` demande les fichiers de chaque ticket, les ressources de chaque groupe (en renvoyant au `CLAUDE.md` du projet pour les trouver), et conseille de sortir dans un groupe à part un ticket qui peut partir tout de suite (un export, une requête). Un plan renvoyé garde les sessions liées de ses groupes.

---

## 0.33.0 — 2026-10-13

### Ajouté
- **Pistes de la rétro traitées dans une session liée** : une case par piste (○ / ●) et « Tout sélectionner » dans la carte de la rétro, puis « ↗ Traiter N pistes · session liée ». Les pistes choisies passent en cours, la nouvelle étape « Modifications en cours » s'ouvre, et la demande va dans le prompt pour Claude. Le parcours reste dans la discussion principale : la session liée ne le reprend pas ; Claude la suit, rend le statut de chaque piste à sa note de fin, puis clôt la rétro, qui refuse de se clore tant que des pistes sont chez la session.
- La demande fait rédiger le brief par Claude dans la discussion principale, qui connaît la session étudiée : d'abord régler avec la personne les pistes qui attendent son information ou sa décision ; `start_session` en `context` « fresh », `wake_when_done`, un worktree (ou le dossier s'il n'a pas de git) ; un background (projet, session étudiée, décisions, contraintes), une section par piste (problème, correction, fichiers, critère de fin), un travail en séquence sans sous-agents qui écrivent, les contrôles du projet, un compte rendu final par piste. Suggestions d'une session qui avait fait l'exercice à la main.
- Suivi de la session dans la carte : « ↗ Session liée à lancer » (avec « Annuler »), « ↗ Session liée au travail · N pistes en cours » une fois son id relevé dans la réponse de `start_session`, « ✓ Session liée terminée » ; l'en-tête dit « Session liée au travail ». « ↻ Reprendre les pistes » demande à Claude de vérifier une session arrêtée sans note de fin et de rendre ses pistes.
- **Supprimer un parcours archivé** : « ✗ Supprimer » dans « Archivés », après une confirmation. La suppression laisse une trace pour que les autres discussions du projet l'oublient aussi.

### Modifié
- **L'en-tête ne montre que le parcours choisi dans la discussion** : sans parcours choisi (aucun, mis de côté, en pause ou suivi ailleurs), il dit « Aucun parcours sélectionné ». Avant, il montrait le dernier parcours touché. La carte de l'onglet Parcours nomme ce dernier parcours (« Le dernier parcours, « … », est mis de côté. »).

---

## 0.32.0 — 2026-10-13

### Ajouté
- **Claude ouvre un parcours sans skill** (outil `flow`, champ `open` : `{"title", "entry"}`), même quand un autre est actif dans la discussion : l'autre passe en pause tel quel, et tout le reste de l'appel (tickets, groupes…) va au nouveau. `entry` fixe ses phases (un skill de départ, `implement` par défaut ; un nom qui n'en est pas un y retombe, et la réponse le dit). Constat du 13/10/2026 dans un projet : trois tickets indépendants avaient atterri dans le parcours actif, terminé, et il avait fallu les retirer.
- **Claude corrige un parcours** (champ `fix` : `title`, `phase`, `step`) : un titre déjà posé, la phase en cours en arrière (les phases d'après redeviennent à faire) ou en avant (un compte rendu non validé passe « sauté », jamais « fait »), l'étape en arrière comprise. Un `title` simple reste sans effet sur un titre posé.
- La description de l'outil réserve `open` et `fix` à la demande de la personne ou à la réparation d'une erreur ; sans parcours actif, la réponse de l'outil rappelle que `open` n'est qu'à sa demande et donne l'id de chaque parcours à reprendre.
- **Mettre de côté le parcours en cours** : « ‖ Mettre de côté » dans l'onglet Parcours, ou `/flow pause`. Le parcours passe en pause tel quel, sans être clos même si tout est fait, ni archivé ; la discussion peut en ouvrir un autre. Seuls « Reprendre » et le champ `resume` le rouvrent, dans le même état : relancer un de ses skills ouvre un nouveau parcours. Il s'affiche « ‖ mis de côté » dans l'Historique et le panneau, « set aside by the user » pour Claude.
- **Plusieurs tickets en cours à la fois** : la carte de la phase les liste tous (« ◉ N tickets en cours en parallèle »), chacun avec son groupe et la discussion qui le porte (« ici » ou « ⇆ autre discussion ») ; le bandeau les nomme avec leur groupe (« 2 en cours : A·…, B·… »). Un ticket retient la discussion qui l'a passé en cours (`by`). Avant, seul le premier ticket en cours s'affichait.

### Modifié
- Un ticket qui passe en cours pendant qu'un autre l'est déjà ne remet plus les étapes de l'Implémentation à zéro ; un ticket qui suit un ticket fini, si.
- La ligne des tickets en cours s'affiche dans toutes les phases, plus seulement dans l'Implémentation.

---

## 0.31.1 — 2026-10-12

### Corrigé
- **`rename <titre>` dans l'aide de `/flow`** : la description et l'indication d'arguments de la commande enregistrée au démarrage la listaient sans `rename` (seul `commands/flow.md` était à jour).

---

## 0.31.0 — 2026-10-12

### Ajouté
- **`/flow rename <titre>`** renomme le parcours en cours. Le titre d'un parcours est fixé à son lancement (texte tapé après la commande, ou premier titre envoyé par Claude) et un titre envoyé ensuite ne l'écrase pas : il n'y avait jusqu'ici aucun moyen de le corriger. Le nouveau titre (70 caractères au plus, espaces réduites) reste posé, une ligne « ✎ Parcours renommé » s'ajoute au journal et un toast le confirme. Listée dans l'onglet Commandes et dans l'aide de `/flow-board:flow`.

---

## 0.30.0 — 2026-10-12

### Modifié
- **Grand chantier (`/wayfinder`) et Santé du code (`/improve-codebase-architecture`) finissent comme les autres parcours qui codent** : Implémentation, puis Compte rendu, Version et push et Pull request (ces deux dernières facultatives). Avant, ils s'arrêtaient à l'Implémentation : pas de rapport à valider ni de livraison proposée, et le parcours pouvait se clore sans compte rendu.
- **Compte rendu conditionnel** dans ces deux parcours et dans le Triage : facultatif tant qu'on n'a pas codé, obligatoire dès que l'Implémentation (ou `/implement-spec`) démarre. Un triage ou une carte arrêtés sans code se clôturent ; le Triage restait jusqu'ici en pause faute de compte rendu. Les parcours déjà ouverts gardent leurs phases.

---

## 0.29.0 — 2026-10-12

### Ajouté
- **« ✦ Tester une idée »** (`/prototype`) dans « À tout moment », famille « Comprendre », après Recherche : une question de conception réglée par du code jetable, souvent pendant le cadrage. C'est un détour : la phase en cours continue ; sans parcours, il ouvre le sien. L'assistant guidé (`/wizard`) reste dans l'onglet Commandes.

---

## 0.28.0 — 2026-10-12

### Ajouté
- **Parcours « Relecture de branche »** : `/code-review` de Claude Code lancé sans parcours actif dans la discussion l'ouvre (Relecture → Compte rendu → Version et push → Pull request, les deux derniers facultatifs). Pendant un parcours, la commande reste la revue du groupe. Claude reçoit la consigne : la cible et les options sont dans les arguments, sinon la branche courante contre sa base.
- **Avis sécurité pour un parcours sans groupes** : après la Relecture de branche, la revue Claude Code d'un lot sans groupes, et la phase Revue (le `/code-review` de Matt) de Chasse au bug, TDD ou Revue de code, Claude dit si `/security-review` vaut la peine pour tout le lot (`security` sans `group`). Le bouton « ⛨ Revue de sécurité » et l'état « ⛨ sécurité relue » s'affichent dans la carte de la phase. Avant, cet avis n'existait que sous un groupe.

### Modifié
- **« Relire une branche ou une PR »** du lanceur met `/code-review` de Claude Code dans le prompt (sans `--fix` : ajouter la cible, `--fix` ou `--comment`), au lieu du `/code-review` de Matt, qui revient dans l'onglet Commandes (Qualité). Le lanceur affiche la commande réelle de chaque entrée.

---

## 0.27.1 — 2026-10-12

### Modifié
- **« § Terme ou décision » devient « § Préciser un terme »** et rejoint « S'orienter » ; la famille « Consigner » disparaît. `/domain-modeling` questionne avant d'écrire (termes flous, cas limites, écarts avec le code) : l'ancien libellé laissait croire à une simple prise de notes.

---

## 0.27.0 — 2026-10-12

### Modifié
- **« Démarrer un parcours » revu**, dans l'ordre du flux puis les autres points d'entrée : Cadrer une fonctionnalité, **Rédiger la spec de ce qu'on a discuté** (`/to-spec`), **Découper un plan en tickets** (`/to-tickets`), Implémenter un ticket, Diagnostiquer un bug, **Relire une branche ou une PR** (`/code-review` de Matt), Trier les issues, Explorer un grand chantier, Santé de l'architecture. Sortis vers l'onglet Commandes : Écrire en TDD (`/implement` fait déjà le TDD) et Apprendre un sujet (une leçon, pas un parcours de travail). « Je ne sais pas par où commencer » devient « Et maintenant ? » dans « À tout moment ».
- Onglet Commandes : chaque skill y reste une fois, lanceur compris (`/tdd`, `/ask-matt` et `/teach` y reviennent ; `/to-spec`, `/to-tickets` et `/code-review` passent au lanceur).

### Ajouté
- **« À tout moment » : deux familles**, entre « Comprendre » et « Contexte ». « S'orienter » : ✱ **Et maintenant ?** (`/ask-matt`, prérempli avec le parcours, la phase, l'étape et le détour en cours, ou « par où commencer ? » sans parcours) et ◇ **Challenger** (`/grilling`). « Consigner » : § **Terme ou décision** (`/domain-modeling`). Tous restent des détours ou des événements : la phase en cours continue.
- Un outil de la barre peut remplacer le libellé et le glyphe de son skill (`label`, `glyph`), et préremplir sa question avec l'état du parcours (`withState`).

---

## 0.26.0 — 2026-10-12

### Ajouté
- **« 🐞 Bug · session liée »** dans la barre « À tout moment », famille « Déléguer ». Il s'affiche seulement quand le parcours actif ici est en Implémentation, Implémentation de spec, TDD, Revue ou Compte rendu. Il met dans le prompt une demande à Claude, terminée par « Bug : » à compléter : lancer une session liée qui reprend le parcours (`resume`), lance `/diagnosing-bugs` avec la description, corrige selon le `CLAUDE.md` du projet, propose en tâche ce qui reste ouvert, puis clôt le détour (`complete`). À sa note de fin, Claude vérifie le travail et reprend le parcours dans la discussion principale.

### Modifié
- **`/diagnosing-bugs` pendant une phase de code ou de revue devient un détour** de la phase en cours, au lieu d'ouvrir une « Chasse au bug » et de mettre le lot en pause. Le bug reste ainsi rattaché au lot qui l'a fait apparaître. Ailleurs (cadrage, spec, tickets…), comme sans parcours, il ouvre toujours sa « Chasse au bug ». Nouveau champ `detourIn` du catalogue : la liste de ces phases, lue aussi par le bouton.

---

## 0.25.0 — 2026-10-12

### Ajouté
- **« ↗ Session liée » sur un groupe « ↗ nouvelle discussion »**, à côté de « ▶ Lancer » (qui reste, pour lancer le groupe depuis la discussion où l'on est). Le bouton enregistre la file du groupe et met dans le prompt une demande à Claude : lancer le groupe dans une session liée (une vraie discussion de l'application, visible dans la barre latérale), avec le brief : reprendre le parcours, puis `/implement` avec les tickets du groupe dans l'ordre, en suivant le `CLAUDE.md` du projet. À la note de fin de la session, Claude vérifie son travail et reprend le parcours dans la discussion principale. L'astuce « Groupe suivant dans une nouvelle discussion » cite le bouton.
- **Champ `resume` de l'outil `flow`** : l'id d'un parcours du projet à reprendre dans cette discussion avant le reste du rapport, comme « ↻ Reprendre ici ». Une session liée n'a pas de bouton à cliquer ; sans ce champ, le tableau de bord refusait d'y enregistrer l'avancement. Avant la reprise, la discussion relit ce que les autres ont enregistré. Un id inconnu n'écrit rien et le dit à Claude.

---

## 0.24.0 — 2026-10-12

### Ajouté
- **Barre « À tout moment » en bas de l'onglet Parcours**, pendant un parcours comme sans parcours : cinq boutons en deux familles, dans l'ordre d'usage. « Comprendre » : ? Reformulation (`/wait-what`), ✧ Recherche (`/research`), ≡ Questionnaire (`/to-questionnaire`). « Contexte » : ⇣ Compact (`/compact`, commande de Claude Code), ➜ Passation (`/handoff`). Chaque bouton met la commande dans le prompt ; seule Reformulation part telle quelle, les autres attendent un sujet ou des consignes. Aucun ne clôt la phase en cours.
- Action `fillCommand` : met une commande de Claude Code dans le prompt, hors du catalogue des skills.

---

## 0.23.0 — 2026-10-08

### Ajouté
- **Revue de sécurité facultative par groupe.** Une fois `/code-review` passé sur un groupe fini, Claude juge si `/security-review` (Claude Code) en vaut la peine et envoie son avis au tableau de bord (`security` : `advised`, `why`). Sous le groupe : « ⛨ Revue de sécurité · /security-review » avec la raison, ou « sécurité jugée inutile » et « La lancer quand même ». Lancée, elle marque le groupe ; Claude en rend les constats (`findings`, `fixed`) et le groupe passe « ⛨ sécurité relue ». Elle ne bloque jamais la livraison, n'est jamais la suite proposée, et Claude ne la lance jamais lui-même.
- Le compte rendu dit, groupe par groupe, si la revue de sécurité a été faite (et ce qu'elle a trouvé), conseillée sans être lancée, ou jugée inutile.
- `/security-review` dans l'onglet Commandes, famille « Qualité ».
- `/code-review` reçoit désormais les consignes du tableau de bord (l'avis de sécurité à donner), sans `complete` : une revue ne clôt pas l'Implémentation.

### Corrigé
- `/flow reset` est décrit comme « archive » dans l'onglet Commandes (il archive depuis la 0.22.0).

---

## 0.22.0 — 2026-10-07

### Modifié
- **Archiver au lieu de supprimer.** Dans l'Historique, « Supprimer » devient « ▣ Archiver » ; `/flow reset` archive aussi le parcours en cours au lieu de l'effacer. Les archivés sont cachés par défaut, sous « ▸ Archivés (N) », et « ▢ Désarchiver » les remet dans l'historique tels qu'ils étaient. Ils ne comptent pas dans les 15 parcours d'un projet (100 archivés gardés au plus), ne sont ni proposés à la reprise ni repris par un skill ; « Reprendre » sur un archivé le désarchive.
- Une trace de suppression n'efface plus un parcours touché après elle : la copie plus récente survit à la fusion, et la trace tombe. Avant, une trace effaçait toute copie, ce qui empêchait de restaurer un parcours supprimé.

---

## 0.21.0 — 2026-10-07

### Modifié
- **Un seul stockage pour le desktop et le CLI.** Les parcours vivent dans `~/.claude/flow-board/parcours/<projet>.json`, lu et écrit par `$.fs`, au lieu de `$.store`, que Claude Code range selon la façon dont le mod est chargé : `inline` dans le desktop, `mods-locaux` dans le CLI. Un parcours créé dans le CLI n'apparaissait pas dans le desktop, et l'inverse. `$.store` reste le secours si le fichier commun est hors d'atteinte.
- Au premier démarrage de chaque mode de chargement, l'ancien `$.store` du projet est fusionné dans le fichier commun (le plus récent par parcours, traces de suppression comprises) ; une marque dans `$.store` évite de le refaire.

---

## 0.20.0 — 2026-10-06

### Ajouté
- **L'état du compte rendu dans chaque réponse de l'outil `flow`** (et de `/flow`), dès que le parcours a une phase « Compte rendu » : « rapport : validé (AAAA-MM-JJ HH:MM UTC) », « rapport : en attente de validation », « rapport : non validé (sauté) » ou « rapport : pas encore rédigé ». Claude n'avait aucun moyen de lire la validation faite au panneau (« ✓ Valider le rapport ») : constaté dans polepredict, où il a écrit « compte rendu validé » dans un fichier par déduction. L'état se lit dans la phase elle-même, sans nouveau champ stocké.

---

## 0.19.6 — 2026-10-06

### Modifié
- La pull request se lance avec `--auto` : les boutons du panneau mettent `/project:pr --auto` dans le prompt, depuis la carte « Ensuite » comme depuis l'onglet Commandes.

---

## 0.19.5 — 2026-10-06

### Corrigé
- La fin de `/project:version` closait toute la phase « Version et push » : Claude envoyait « terminé », et le push, pas encore fait, passait « sauté ». La phase reste maintenant ouverte jusqu'au push ; l'outil dit à Claude d'annoncer `/project:push`, et la carte « Ensuite » propose `/project:push` sans proposer la pull request avant. Une phase close ainsi par une version antérieure (version faite, étapes du push toutes sautées) est rouverte au chargement.

---

## 0.19.4 — 2026-10-06

### Ajouté
- « Trouvé en route » se masque entièrement (« × masquer ») : il ne reste que le titre et ses comptes, tâches qui attendent la personne comprises ; « ▸ afficher » rouvre la liste.

---

## 0.19.3 — 2026-10-06

### Ajouté
- **Rubrique « Documentation » au compte rendu**, avant « Ce que la livraison enverra » : une ligne par document que le projet tient (d'après son `CLAUDE.md`) : à jour, complété avant le rapport, rien à changer, ou à faire. Le skill fait vérifier chaque document par `git log` depuis le début du parcours et compléter ce qui manque avant d'écrire, pour ne laisser « à faire » que ce qui demande une décision de la personne. Constaté dans polepredict : deux décisions de conception manquaient dans `DECISIONS.md` sans que le rapport le dise.

---

## 0.19.2 — 2026-10-06

### Corrigé
- Le compte rendu d'un parcours mené en plusieurs discussions (un groupe par discussion) ne relisait que le fichier de suivi de la discussion en cours : le groupe A, fait ailleurs, risquait d'être résumé de mémoire ou oublié. Les fichiers `travail/tasks/…` deviennent des livrables « Suivi », rattachés au groupe en cours. Le compte rendu reçoit l'état de chaque groupe et la liste de ces fichiers, et le skill demande de les relire tous et d'écrire « Fait » groupe par groupe.

---

## 0.19.1 — 2026-10-06

### Modifié
- La revue du groupe se lance avec `--fix` : les boutons « ◆ Revue du groupe » et « ▶ Revue du groupe » mettent `/code-review --fix` dans le prompt, pour que les correctifs trouvés soient appliqués à la copie de travail. Un skill du catalogue peut maintenant porter des arguments (`args`), ajoutés à sa commande par le panneau.

---

## 0.19.0 — 2026-10-06

### Modifié
- **Revue comptée par Claude.** Les chiffres de revue ne sont plus lus dans le texte des réponses : Claude les envoie après chaque revue (champ `review` : constats Standards, Spec, corrigés). La carte affiche le nombre de revues et les totaux de la phase. Avant, le mod ne comptait que les puces de la première section `## Standards` d'une seule réponse, sous-points et « rien à signaler » compris (« Standards 6 · Spec 2 » dans polepredict, venus de la revue des tickets 1 et 2 seulement). Ces anciens chiffres sont effacés au chargement.
- **Panneau allégé.** « Décidé sans toi » plie les choix relus en une ligne (« ▸ voir »), sans heure par ligne ; il avait son pliage lié au « tout voir » du journal. « Trouvé en route » met en tête ce qui t'attend, montre l'état par le glyphe de tête et plie au-delà de 4 lignes (« ▸ N de plus »). L'astuce « nouvelle discussion » tient en une ligne.
- Un ticket ajouté au lot pendant qu'un groupe s'exécute rejoint ce groupe, à sa place dans la chaîne, au lieu d'aller dans « Autres ».

### Corrigé
- Un groupe fini ne se dépliait plus : « tout voir » montre maintenant aussi ses tickets.
- Un commit fait après la clôture d'une phase y rallumait l'étape « Commit » (« Commit · 7 h » sur une Implémentation « ✓ fait »). Une phase finie ne bouge plus sur un signal déduit.
- Une Implémentation close à la fin d'un groupe par une version antérieure, avec des tickets encore ouverts, redevient « en cours » au chargement.

---

## 0.18.3 — 2026-10-06

### Corrigé
- Claude pouvait clore l'Implémentation à la fin d'un groupe alors que d'autres tickets du lot restaient ouverts, puis proposer le compte rendu et la livraison. Dans polepredict, il l'a fait à la fin du groupe A, avec le groupe B encore à faire. La phase `/implement` ou `/implement-spec` reste maintenant ouverte tant qu'un ticket du lot l'est, et l'outil dit à Claude d'annoncer le groupe suivant (▶ Lancer), pas le compte rendu. Sa consigne le dit aussi dès le chargement du skill.
- La description de l'outil précise que « Décidé sans toi » n'est pas pour les propositions soumises à la personne.

---

## 0.18.2 — 2026-10-05

### Corrigé
- La barre des tickets comptait en ambre un ticket « bloqué » sans raison qui n'attendait qu'un ticket encore ouvert, alors que sa ligne l'affichait « ⏸ en attente » (le ticket 4 de polepredict). Seuls les vrais blocages, hors du lot, sont ambre ; une attente reste grise, comme un ticket à faire.

---

## 0.18.1 — 2026-10-05

### Corrigé
- Un ticket ajouté au lot en cours de route, sans groupe, restait dans « Autres » même quand il faisait partie de la chaîne d'un groupe. Dans polepredict, le rattrapage et le recalage retenaient le dernier ticket du groupe A, qui passait alors en vague 2. Il rejoint maintenant le groupe des tickets qu'il retient, placé avant le premier, sinon celui des tickets qu'il attend. Le rattachement est calculé à l'affichage, sans toucher au plan enregistré, et un ticket rattaché ne rend pas un groupe « commencé ». La description de l'outil demande aussi à Claude de renvoyer les groupes quand il ajoute un ticket.
- Dans « Trouvé en route », un nom de tâche long poussait le lien Asana hors du panneau sur le desktop : le nom passe à la ligne, sans l'étiquette `[code]` du début.
- Un parcours déjà terminé ne reçoit plus de phase « Compte rendu » à son chargement.

---

## 0.18.0 — 2026-10-05

### Ajouté
- **Phase « Compte rendu »** (`/flow-board:compte-rendu`, réservé à la personne), entre l'implémentation et « Version et push » dans tous les parcours qui livrent. Claude écrit un rapport court, en sections fixes (En bref, Fait, Décidé sans toi, Ce qui s'est mal passé, Bloqué par moi, Trouvé, Ce que la livraison enverra), à partir des faits du tableau de bord qu'il vérifie par git et le tracker. La personne le valide dans le panneau (« ✓ Valider le rapport » ou « ✎ À reprendre ») ; Claude ne peut pas clore la phase.

### Modifié
- La livraison n'est plus proposée avant la validation du rapport, ni le rapport avant la fin des tickets et de leur revue. Lancer `/project:version` sans rapport validé saute le compte rendu et l'écrit au journal.
- Les parcours existants reçoivent la phase au chargement, avant leur « Version et push » à venir.

---

## 0.17.0 — 2026-10-05

### Ajouté
- **Décidé sans toi** : Claude signale chaque choix qu'il fait sans que tu l'aies demandé ni validé (ticket traité hors de la file, approche choisie parmi plusieurs, travail reporté, périmètre changé, correctif au-delà du ticket), avec sa raison, par le champ `decided` de l'outil. La règle est dans la description de l'outil. La carte de la phase les affiche en haut, le bandeau compte « ⚑ N à relire », et « ✓ Relu » les replie ; le journal les garde.

---

## 0.16.0 — 2026-10-05

### Ajouté
- **Trouvé en route** : une tâche créée dans le tracker pendant le parcours (constat de revue hors du ticket, anomalie découverte, action pour la personne) s'affiche sous les tickets, à part du lot. Elle a son statut, la raison d'un blocage, « pour toi » quand elle est assignée et son lien Asana. Elle ne compte pas dans la barre des tickets et ne retient pas la livraison. Le mod lit les `create_tasks` d'Asana et les `gh issue create`, sauf pendant les skills qui publient le lot (`/to-tickets`, `/to-spec`, `/triage`, `/wayfinder`). Claude fait entrer dans le lot celles dont le lot dépend, en les envoyant dans `tickets`.
- **Raison d'un blocage** : `tickets` et `set` acceptent `why`, affiché sous le ticket (« ! attend : ton accord sur le plan »). La ligne « Statut : » d'Asana (en attente, à trancher, à confirmer) donne aussi la raison. Elle disparaît quand le ticket n'est plus bloqué.
- **Plans dans les livrables** : un fichier de `docs/plans/` devient un livrable « Plan · <sujet> », rattaché au ticket que le plan cite en tête.

### Modifié
- La description de l'outil porte les règles des statuts et des trouvailles. Claude les a même quand aucun skill n'a apporté sa consigne : c'était le cas d'une discussion où `/mattpocock-skills:implement`, écrit au milieu d'un message, n'avait pas été lancé.
- Une issue créée par `gh issue create` hors des skills qui publient le lot va dans « Trouvé en route » ; avant, elle entrait dans le lot et retenait la livraison.

### Corrigé
- Les tâches créées pendant `/implement` n'apparaissaient pas : le mod ne lisait que les modifications de tâches Asana, et Claude n'envoyait au panneau que celles qui retenaient le ticket en cours. Dans polepredict, quatre tâches sur six manquaient.
- Un ticket qui n'attendait qu'un autre ticket, mis « bloqué » par Claude, s'affichait « ! bloqué » au lieu de « ⏸ en attente ». Un ticket bloqué par une décision, dont les tickets requis étaient faits, montrait seulement « après : … ✓ » sans dire ce qu'il attendait ; il dit maintenant sa raison, ou « raison non précisée ».

---

## 0.15.0 — 2026-10-05

### Modifié
- **Deux façons d'exécuter les groupes** : un groupe se fait en séquence avec `/implement` ; des groupes indépendants partent ensemble avec `/implement-spec`. Le lot parallèle réunit les groupes prêts (aucun bloqueur encore ouvert) et pas encore commencés, chacun retenu s'il ne partage aucun fichier avec ceux déjà retenus. Une dépendance levée ne compte plus : les groupes d'une vague suivante deviennent parallélisables une fois la précédente finie.
- **Un groupe à la fois** : tant qu'un groupe est commencé et pas fini, aucun lot ne part, et le panneau dit pourquoi (« ⇉ B ∥ C en parallèle une fois A fini »). L'astuce « nouvelle discussion » précise qu'elle démarre une fois le groupe en cours fini.
- « ⇉ … en parallèle » ne lance plus tout le plan, vagues comprises : seulement le lot, et la file ne contient que ses tickets.
- La consigne de `/to-tickets` décrit les deux sortes d'exécution, accepte un groupe d'un seul ticket quand son contexte lui est propre, et demande les fichiers touchés par chaque groupe.

### Corrigé
- Le README affichait « Version actuelle : 0.8.1 » depuis sa création ; il suit maintenant la version, et décrit la règle « une discussion par parcours » et la limite de 12 groupes.
- Trois groupes dont deux partagent un fichier (A et B) et un troisième indépendant (C) partaient tous ensemble, A et B compris : le lot ne retient plus que A et C.

---

## 0.14.5 — 2026-10-05

### Corrigé
- **Reprise après une interruption** : la file transmise à Claude au chargement d'`/implement` ou d'`/implement-spec` porte l'état de chaque ticket. Un ticket fait est marqué « commité, à sauter » ; un ticket en cours, « du travail non commité peut déjà être dans la copie de travail ». Une ligne de plus demande à Claude de regarder `git status` et `git diff` et de reprendre ce travail plutôt que de repartir de zéro. Avant, la file listait tous les tickets sans leur état, et une discussion reprise pouvait refaire des tickets déjà commités.

---

## 0.14.4 — 2026-10-05

### Modifié
- **Étiquette d'outil** alignée sur git-board 0.2.3 et asana-board 0.2.4 : une barre « ▍ » violette suivie de « Flow », au lieu de la pastille « FLOW ». La ligne 2 reprend la barre, colonne vide, pour rester alignée. Aussi dans le bandeau d'accueil.

### Supprimé
- Le trait de séparation entre bandeaux empilés : sur le desktop, un « ─ » est plus large qu'une cellule, la ligne débordait et un bout de trait passait à la ligne. L'empilement redevient le bandeau du dessous, puis celui de flow-board.

---

## 0.14.3 — 2026-10-05

### Modifié
- **Étiquette « FLOW »** en tête de la ligne 1 du bandeau, avant le glyphe du parcours, aussi dans le bandeau d'accueil : la même pastille de 7 cellules que git-board 0.2.2 et asana-board 0.2.3. La ligne 2 est décalée d'autant pour rester alignée.

### Corrigé
- Le trait de séparation n'affiche plus « … » au bout de la ligne sur le desktop, où un « ─ » est un peu plus large qu'une cellule : la ligne est rognée par sa boîte (une ligne de haut) au lieu d'être tronquée.

---

## 0.14.2 — 2026-10-05

### Modifié
- **Trait de séparation** entre le bandeau de flow-board et celui d'un autre mod empilé au-dessus (git-board, asana-board…) : une ligne de « ─ » atténuée sur toute la largeur, comme ces deux mods. Seul au-dessus du prompt, le bandeau n'en a pas.

---

## 0.14.1 — 2026-10-05

### Corrigé
- **Sans distant `origin`**, l'encadré « ✓ À jour avec le distant » n'est plus affiché : le `git fetch` échouait sans bruit, et le mod concluait à tort que tout était à jour. Aucun fetch n'est plus tenté.
- **Sans GitHub**, la phase « Pull request » (`/project:pr`) disparaît de la feuille de route, du bandeau et de la carte « Ensuite », et la suite annoncée en fin de « Version et push » ne la cite plus. Le mod lit l'adresse de `origin` : seule une adresse github.com garde la PR. Le parcours stocké n'est pas modifié.

---

## 0.14.0 — 2026-10-05

### Ajouté
- **Bandeau d'accueil** dès le début d'une discussion, sans parcours actif : « Aucun workflow sélectionné », « ▸ /flow » et « x ». Si le projet a un parcours en pause ou suivi dans une autre discussion, le plus récent est proposé (glyphe, titre tronqué, « ↻ Reprendre », qui passe par la reprise habituelle). Dès qu'un parcours est actif, le bandeau normal reprend sa place. Le masquage (« x », `/flow hide`) vaut pour les deux, et l'empilement avec les bandeaux des autres mods est inchangé.

---

## 0.13.1 — 2026-10-05

### Modifié
- **Revue par groupe** au lieu d'une revue finale : la phase « Revue finale » de la 0.13.0 disparaît de la feuille de route, y compris des parcours déjà mis à niveau. Quand tous les tickets d'un groupe sont faits, son en-tête affiche « ◆ Revue du groupe · /code-review », et la carte « Ensuite » la propose. Lancer `/code-review` (Claude Code) marque le groupe « ✓ revu ». Sans groupes, la revue porte sur le lot entier, une fois ses tickets faits.
- « Version et push » n'est proposé qu'une fois les groupes faits et relus.
- Un plan de groupes renvoyé par Claude garde les revues déjà faites.

---

## 0.13.0 — 2026-10-05

### Ajouté
- **Phase « Revue finale »** entre Implémentation et Version et push, dans les parcours qui implémentent : `/code-review` de Claude Code sur tout le diff de la campagne, lancé par la personne une fois tous les tickets faits. Elle apparaît dans la feuille de route, le bandeau et la carte « Ensuite » (« ▶ Revue finale · /code-review »). Les anciens parcours la reçoivent à leur chargement.

### Modifié
- **Revue par ticket** : la consigne d'`/implement` demande à Claude `/mattpocock-skills:code-review` sur les changements de chaque ticket, avant son commit, et de ne pas lancer lui-même `/code-review`. Un commit sans revue du ticket marque l'étape « sautée » ; la revue n'est plus différée à la fin du lot.
- Les commandes affichées suivent la commande réelle d'un skill (`/code-review` pour la revue finale).

---

## 0.12.2 — 2026-10-05

### Corrigé
- **Étapes ticket par ticket** : pendant `/implement`, quand un ticket passe en cours après un autre, les étapes repartent de « Lire spec et ticket ». Le ticket en cours est nommé au-dessus des étapes, avec sa place dans la file.
- **Vérifications reconnues** : un lint ou un typecheck au vert, ou la suite de tests complète au vert, mènent à l'étape « Vérifications ». Elle était toujours marquée sautée au commit, même quand les contrôles avaient tourné.
- **La revue attend la fin du lot** : le commit d'un ticket ne marque plus « Revue de code » comme sautée tant que d'autres tickets restent ; le skill demande un `/code-review` après le dernier.
- Les tests lancés par le python d'un environnement virtuel (`.venv/Scripts/python -m pytest`) ou par une variable posée dans la commande (`PY=…; $PY -m pytest`) sont reconnus.
- Avec une file de plusieurs tickets, la consigne d'`/implement` demande à Claude de signaler les étapes pour chaque ticket, et la revue une seule fois à la fin.

---

## 0.12.1 — 2026-10-05

### Modifié
- **Le titre de la discussion suit la fin d'une exécution de tickets**, et non plus « Version et push ». Le renommage part quand tous les tickets de la file lancée depuis le panneau (un ticket, un groupe, une sélection) sont faits, ou, sans file, quand les tickets passés « en cours » sont tous faits. Un ticket remis à faire ne déclenche rien ; une reprise sur une file déjà finie non plus.

---

## 0.12.0 — 2026-10-05

### Ajouté
- **Titre de la discussion à la livraison** : quand `/project:version` ouvre la phase « Version et push » (ou `/project:push` lancé seul), le mod lance `/anthropic-skills:renommer-discussion` comme si la personne l'avait tapé, dans la file des commandes, une fois le tour en cours fini. Une fois par livraison ; ignoré quand le skill n'est pas dans la session.

---

## 0.11.0 — 2026-10-05

### Ajouté
- **Retrait de tickets** (`remove`) dans l'outil : un ticket envoyé par erreur quitte le parcours, ses groupes, la file et les dépendances des autres tickets. Le retrait est daté et l'emporte donc à la fusion, sans retouche du stockage à la main.

### Modifié
- **Pas de lot fantôme** : une discussion sans parcours actif n'enregistre rien tant que le projet a un parcours en pause ou suivi dans une autre discussion. L'outil répond à Claude avec la liste de ces parcours et lui demande de faire reprendre le bon.
- `/flow` sans parcours actif nomme les parcours à reprendre, au lieu de « aucun parcours en cours ».

### Corrigé
- Une date d'activité dans le futur (stockage retouché à la main, autre horloge) n'annule plus les reprises : elle est ramenée à la dernière activité réelle du parcours à chaque lecture du stockage.

---

## 0.10.1 — 2026-10-05

### Modifié
- **La rétro n'est plus une phase** des parcours : elle n'apparaît plus dans la feuille de route ni dans le bandeau, mais reste proposée à tout moment dans la carte « Ensuite ».
- **La livraison attend les tickets** : tant qu'un ticket du parcours reste ouvert pendant une phase à tickets, « Version et push », « Pull request » et « Corps de PR » ne sont plus proposés.

### Corrigé
- **Anciens parcours mis à niveau** au chargement et à chaque relecture du stockage : la rétro à venir disparaît, et un « Corps de PR » à venir devient « Version et push » puis « Pull request ». Ce qui est fait ou en cours n'est pas touché.
- Un sous-agent dont le lancement est refusé ou interrompu s'affiche « ⊘ annulé », et non plus « ✗ » comme un échec. Un vrai échec porte désormais la mention « échoué ».

---

## 0.10.0 — 2026-10-05

### Ajouté
- **Groupes de tickets** (`groups`), envoyés par Claude à la fin de `/to-tickets` : les tickets qui partagent leur contexte (mêmes fichiers, chaîne de dépendances) se font dans une même discussion, les autres dans une nouvelle. Chaque groupe a sa raison et ses fichiers ; un seul peut porter « ↩ cette discussion ».
- **Vagues et parallélisme**, calculés par le mod : un groupe attend ceux qui détiennent ses bloqueurs ouverts ; deux groupes d'une même vague, sans attente ni fichier commun, sont marqués ∥. Une attente circulaire est signalée « ⚠ ordre à revoir » sans bloquer le calcul.
- Boutons « ▶ Lancer A » (`/implement` avec les tickets du groupe, dans l'ordre) et « ⇉ A ∥ B en parallèle » (`/implement-spec`, un sous-agent par groupe, vague par vague).
- Les ids de tickets inconnus cités dans un groupe sont signalés à Claude dans la réponse de l'outil.

### Modifié
- `/implement-spec` est aussi proposé sans spec, dès que deux groupes prêts peuvent avancer en parallèle ; le prompt lui précise alors que les tickets et leurs dépendances suffisent.

---

## 0.9.1 — 2026-10-05

### Modifié
- `/flow` n'apparaît plus dans le menu des commandes : `/flow-board:flow` y est seule, du premier message à la fin de la discussion. `/flow` tapée en entier fonctionne toujours.

---

## 0.9.0 — 2026-10-05

### Ajouté
- **`/flow-board:flow`**, déclarée par `commands/flow.md` : disponible dès le premier message d'une discussion, alors que `/flow` n'existe qu'une fois le mod démarré (sur le desktop, à l'envoi du premier message). Mêmes arguments que `/flow` ; le mod y répond sans passer par le modèle.

---

## 0.8.1 — 2026-10-05

### Modifié
- **Synchronisation** : quand la branche distante a bougé, seul `/project:sync` est proposé, même si main est aussi en avance. `/project:sync base` ne vient qu'ensuite, si main a encore des commits d'avance après ce premier sync. C'est le cas courant d'une branche remise sur main après chaque fusion, comme `dev` dans polepredict.

---

## 0.8.0 — 2026-10-05

### Ajouté
- **Dépendances externes** (`externals`) : tâches hors du lot dont un ticket dépend, de type décision ou tâche. Elles bloquent leurs tickets jusqu'à être cochées dans Asana, et leur levée est notée dans le journal.
- **Décisions** : une dépendance de type décision, ou une tâche Asana dont le statut passe « à trancher » ou « à confirmer », s'affiche « ⚖ Décision à prendre » avec son lien Asana.
- Consigne de `/to-tickets` : vérifier les dépendances vers des tâches hors du lot, ajouter les tickets de code au lot et déclarer les autres comme externes.

### Modifié
- Un bloqueur inconnu du parcours s'affiche « (inconnu) » et bloque par prudence.
- Une mise à jour d'une dépendance externe sans type précisé garde son étiquette « décision ».

---

## 0.7.0 — 2026-10-05

### Ajouté
- **Sélection des tickets** dans l'onglet Parcours, dans l'ordre voulu (①, ②, ③…). Un ticket bloqué n'est sélectionnable que si ses bloqueurs sont faits ou choisis avant lui. Retirer un bloqueur retire aussi les tickets qui ne tenaient que grâce à lui.
- **Lancement de la sélection** : « ▶ Implémenter N tickets » met `/mattpocock-skills:implement` dans le prompt, avec la liste ordonnée. La file est enregistrée dans le parcours et transmise à Claude.
- **`/implement-spec` en parallèle**, proposé seulement quand les phases Spec et Tickets du parcours sont faites.
- **Dépendances entre tickets** (`blockedBy`), demandées à Claude à la fin de `/to-tickets` et affichées « ⛓ après : … ».
- **Lien Asana** sur les tickets identifiés par un GID.

---

## 0.6.0 — 2026-10-05

### Modifié
- **`/project:sync` n'est demandé que si le distant a avancé.**
  - Le mod lance `git fetch` en arrière-plan : au démarrage, au début d'une phase qui touche au code, puis toutes les 5 minutes.
  - Il compte les commits de `origin/main` et de la branche suivie qui manquent à la branche locale.
  - La demande est faite une fois par avancée du distant.
  - `/project:sync base` est proposé hors de main.
- L'encadré du parcours affiche « ✓ À jour avec origin/main » ou le retard mesuré.

---

## 0.5.1 — 2026-10-05

### Corrigé
- Une liste de tickets envoyée par Claude **ajoute ou met à jour** des tickets au lieu de remplacer toute la liste. Une discussion qui n'implémentait que 2 tickets d'un lot effaçait les autres.

---

## 0.5.0 — 2026-10-05

### Ajouté
- **Phase « Version et push »** avant la pull request : `/project:version` puis `/project:push`, combinés en 8 étapes. Lancer `/project:push` seul marque les étapes de version comme sautées.
- **Phase « Pull request »** sur `/project:pr`, à la place de `/mattpocock-skills:pr`, qui sert désormais à rédiger le corps.
- Famille « Livrer (plugin project) » dans l'onglet Commandes.
- Demande de `/project:sync` avant la première modification de code d'une phase qui touche au code (remplacée par la mesure git en 0.6.0).

### Modifié
- Les commandes `/project:*` n'ouvrent jamais de parcours à elles seules.

---

## 0.4.0 — 2026-10-05

### Ajouté
- **Onglet Commandes** : « Démarrer un parcours », les 18 autres skills groupés par famille avec leur description, et les commandes `/flow`.
- `/flow commands`.

### Modifié
- L'Historique ne montre plus que les parcours. L'onglet Parcours garde le lanceur quand aucun parcours n'est en cours.

---

## 0.3.0 — 2026-10-05

### Ajouté
- **Plusieurs discussions sur un même projet** :
  - sauvegarde par fusion (la version la plus récente de chaque parcours l'emporte) ;
  - mémoire des suppressions ;
  - relecture du stockage toutes les 5 secondes.
- Chaque discussion a son propre parcours en cours : « ⇆ autre discussion » et « Reprendre ici ».
- À la fin d'une discussion, son parcours passe en pause, sauf après un `/clear`.

### Corrigé
- La dernière discussion à enregistrer effaçait les parcours des autres.
- Le démarrage du mod continue même si l'enregistrement de l'outil ou de la commande échoue.

---

## 0.2.2 — 2026-10-05

### Corrigé
- Reprendre un parcours en pause sur sa phase en cours garde ses étapes et son tour.
- Lancer une suite proposée clôt la phase en cours, même quand elle ouvre un autre parcours.
- Un titre déjà posé n'est plus écrasé par un titre envoyé ensuite.

---

## 0.2.1 — 2026-10-04

### Corrigé
- Un saut d'étape déduit d'un signal (commit, tests, sous-skill) marque les étapes enjambées comme sautées, et non comme faites. Une étape annoncée par Claude garde les étapes d'avant comme faites.
- L'Historique ne répète plus le nom de la phase quand c'est celui du parcours.

---

## 0.2.0 — 2026-10-04

### Corrigé
- À la clôture d'une phase, les étapes jamais atteintes sont sautées (grisées et barrées), plus cochées.
- Les commandes shell sont lues segment par segment : `grep "git commit"` n'est plus un commit. Un test suivi d'un `|` ou d'un `;` est jugé sur sa sortie.
- Les fichiers écrits hors du projet ne comptent plus, sauf la passation et le rapport d'architecture.
- Au chargement d'une nouvelle discussion, le parcours resté actif passe en pause.
- Les boutons de la carte « Prochaine étape » mettent la commande dans le prompt au lieu de la lancer.
- Les termes de glossaire en liste simple (`- Terme : définition`) sont comptés.
- Le passage d'un ticket « en cours » est noté dans le journal, et les libellés sont accordés (« Spec terminée »).

---

## 0.1.1 — 2026-10-04

### Corrigé
- Les dessins SVG sont affichés en image : plus de fond blanc ni de clignotement sur le desktop.
- Les durées sont redessinées toutes les 5 secondes pendant le travail et toutes les 30 secondes au repos, au lieu de chaque seconde.

---

## 0.1.0 — 2026-10-04

Première version. Elle remplace le mod `ticket-board`, qui ne suivait que la phase d'implémentation.

### Ajouté
- **Parcours adapté au skill de départ**, pour les 27 skills mattpocock : phases, étapes internes, détours, pause et reprise.
- **Panneau** à onglets Parcours, Activité et Historique, avec en-tête, anneau de progression et feuille de route animée.
- **Carte de phase** : étapes, éléments suivis, tickets, tests et revue.
- **Bandeau** au-dessus du prompt, avec mini feuille de route et état en direct.
- **Outil `mcp__flow-board__flow`** pour les comptes rendus de Claude, guidé par une note ajoutée au texte de chaque skill.
- **Suivi automatique** : sous-agents, tests (cycles rouge → vert), commits, branches, merges, `gh issue` et `gh pr`, livrables du workflow, tâches Asana, questions du grilling, synthèse de revue.
- **Parcours gardés par projet**, entre les sessions.
- Commande `/flow` : `history`, `activity`, `hide`, `show`, `done`, `reset`.
