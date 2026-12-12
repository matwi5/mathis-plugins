# Historique des versions

Les versions suivent [SemVer](https://semver.org/lang/fr/) : un correctif monte le dernier chiffre, une fonctionnalité le deuxième.

---

## 0.3.1 — 2026-12-10

### Corrigé
- **Rectangle gris sous les bandeaux des thèmes d'app** : sous WhatsApp et Teams, la zone des bandeaux, au-dessus de la saisie, était un rectangle gris plein. Les deux thèmes posent maintenant leur fond en image immobile, sous des panneaux transparents ; le fond de WhatsApp y prend les couleurs exactes du relevé.
- **Bandeaux cachés par session-tools** : quand son bouton « Bandeaux » cache toutes les lignes, le décor ne laisse plus à leur place ni espace ni voile.

---

## 0.3.0 — 2026-12-10

### Ajouté
- **Thème d'app WhatsApp** : `/decor whatsapp` donne à l'app les couleurs de WhatsApp, en clair et en sombre (relevées sur WhatsApp Web), un fond semé de petits dessins au trait originaux, répétés en tuile, et des bulles à queue : vertes pour la personne, blanches ou gris foncé pour Claude.
- **Thème d'app Teams** : `/decor teams` donne à l'app les couleurs et les bulles de Teams en thème sombre, toujours, quel que soit le mode de l'app (relevées dans le client Teams).
- Sous un thème d'app, `voile`, `flou`, `fond`, `rat` et le mouvement sont sans effet, et `/decor` le dit ; les réglages de Paris et de Frissons 80 restent tels quels.
- Sur un Claude Code qui ne connaît pas encore la forme des messages (2.1.325), un thème d'app garde ses couleurs et son fond, sans bulles, et `/decor` le signale.

### Changé
- La description du plugin nomme les thèmes d'app ; le README dit ce qu'ils reproduisent des vraies apps et ce qu'ils ne peuvent pas reproduire.

---

## 0.2.0 — 2026-12-09

### Ajouté
- **Mouvement du décor** : `/decor fixe` (le décor ne bouge pas, réglage de départ), `/decor moments` (Paris ne bouge que pour la poursuite du rat, à la demie, et, la nuit, le scintillement de la tour à l'heure pile) et `/decor anime` (tout bouge, tout le temps, comme avant). Gardé d'une session à l'autre.
- **Paris figé** : le chien et le chat assis côte à côte à droite du panneau du métro, un rat immobile qui les guette de loin, à gauche, sous un réverbère, et l'horloge de rue redessinée chaque minute. `/decor rat` joue toujours la poursuite.
- **Frissons 80 figé** sur le moment de son aperçu : les enfants à la lisière, la bête dressée devant la faille.

### Corrigé
- **Le décor ralentissait l'app** : il était dessiné dans un cadre interactif, redessiné sans arrêt même immobile (le rendu et le GPU de l'app à un cœur et demi de processeur en continu). Il est maintenant dessiné en image : un quart de cœur au repos, figé.

---

## 0.1.1 — 2026-11-30

### Corrigé
- **Frissons 80 en clair** : le voile de départ passe de 70 % à 90 % et le flou de 3 à 4. Le décor reste une scène de nuit, et un voile clair plus mince donnait des panneaux gris : le thème clair ne se voyait pas. `/decor voile` et `/decor flou` les règlent toujours.

---

## 0.1.0 — 2026-11-16

### Ajouté
- **Décor « Morkie à Paris »** : un petit chien et un chat en pixel art se rencontrent sur un quai de Seine, devant la tour Eiffel (flair, petits sauts, poursuites, pause assis côte à côte) ; scène de jour en mode clair, de nuit en mode sombre, ou selon l'heure du poste (jour de 8 h à 21 h).
- **Horloge de rue** dans le décor de Paris, dont les aiguilles donnent l'heure du poste.
- **Le rat de la demie** : une fois par heure, à la demie, un rat traverse la rue de Paris ; le chien et le chat le voient et le prennent en chasse. `/decor rat` rejoue la poursuite tout de suite.
- **Scintillement de la tour Eiffel**, la nuit : cinq minutes à chaque heure pile, calé sur l'heure du poste.
- **Décor « Frissons 80 »** : la lisière d'une petite ville, une nuit des années 80 : des enfants à vélo, une bête sortie d'une faille, un orage rouge, une maison à la guirlande ; le thème de l'app en clair ou en sombre, ou selon l'heure, sous le même décor de nuit.
- **Commande `/decor`** : choisit le décor (`paris`, `frissons`), la scène de Paris (`auto`, `jour`, `nuit`, `heure`), le voile (0 à 95 %) et le flou (0 à 16) ; chaque décor garde les siens, de jour et de nuit, d'une session à l'autre.
- **Couleurs de l'app** accordées à chaque décor, en clair et en sombre pour Paris, en sombre pour Frissons 80.
- **Bandeaux aérés** : un peu d'espace entre les lignes des bandeaux des autres mods ; `/decor bandeaux non` les resserre.
- **Voile des bandeaux** : `/decor fond` pose un voile de plus sous les bandeaux seuls, gardé par lumière (aucun au départ).
