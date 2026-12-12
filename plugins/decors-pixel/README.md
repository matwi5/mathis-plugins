# decors-pixel

Deux décors en pixel art pour l'app desktop de Claude Code, figés ou animés au choix : le fond de la fenêtre devient une petite scène derrière la conversation, et les couleurs de l'app s'accordent avec elle.

Et deux **thèmes d'app**, sans pixel art ni animation : l'app prend l'allure d'une messagerie connue, ses couleurs, son fond et la forme de ses messages. Ils sont inspirés de WhatsApp et de Microsoft Teams, sans lien avec eux ni avec leurs éditeurs ; aucun logo, aucun dessin ni police n'en est repris.

- **Morkie à Paris** : un petit chien crème aux oreilles caramel et un chat gris-bleu aux yeux ambre se rencontrent sur un quai de Seine. Ils se flairent, sautillent, se courent après dans un sens puis dans l'autre, s'assoient côte à côte, et repartent chacun de son côté. Une fois par heure, à la demie, un rat traverse la rue : le chat puis le chien l'aperçoivent, sursautent et le prennent en chasse d'un bout à l'autre du quai, avant de s'asseoir, bredouilles. Derrière eux, la tour Eiffel, des immeubles haussmanniens, un café, des réverbères, un bateau-mouche, et une horloge de rue qui donne l'heure du poste. Le jour en mode clair, la nuit en mode sombre : la tour et les fenêtres s'allument, et la tour scintille cinq minutes à chaque heure pile, comme la vraie.
- **Frissons 80** : la lisière d'une petite ville, une nuit de novembre des années 80, dans l'esprit des films d'aventure et d'épouvante de l'époque. Quatre enfants à vélo, lampes allumées, roulent jusqu'à la forêt, tombent sur une bête à crâne de cerf sortie d'une faille rouge, et s'enfuient se regrouper devant une maison à la guirlande clignotante. Autour d'eux : un orage rouge et ses éclairs (l'un d'eux découpe une silhouette immense derrière la colline), un laboratoire et son projecteur, une antenne, des spores qui montent, de la brume, un écran cathodique par-dessus. Le décor reste de nuit ; le thème de l'app, lui, est clair ou sombre.
- **WhatsApp** (thème d'app) : les couleurs de WhatsApp, en clair et en sombre, un fond semé de petits dessins au trait (dessinés pour ce plugin, dans l'esprit d'un papier peint de messagerie), et des bulles à queue : vertes pour les messages de la personne, blanches (en clair) ou gris foncé (en sombre) pour ceux de Claude.
- **Teams** (thème d'app) : les couleurs de Teams en thème sombre, toujours, un fond gris très sombre et ses bulles violet sombre et grises, au coin carré.

Version actuelle : **0.3.1**. Historique des versions : [CHANGELOG.md](CHANGELOG.md).

| Paris, le jour | Paris, la nuit |
|---|---|
| ![Morkie à Paris, le jour](apercu/jour.png) | ![Morkie à Paris, la nuit](apercu/nuit.png) |

![Frissons 80](apercu/frissons.png)

## Installation

```bash
claude plugin install decors-pixel@mathis-plugins
```

Le plugin n'est pas activé d'office : il s'installe sur les postes où on veut le décor. Il demande un Claude Code qui connaît les thèmes (essayé avec la version 2.1.325, dans l'app et au terminal ; 2.1.335 pour les bulles des thèmes d'app) ; avec une version plus ancienne, le mod ne se charge pas et le dit au démarrage de la session.

Le décor se voit dans l'app desktop et l'app mobile. Le terminal et les éditeurs ne dessinent pas de thème : la commande y répond, sans rien changer à l'écran.

## Utilisation

La commande `/decor` choisit le décor et le règle. Sans mot, elle dit où en sont les réglages.

| Commande | Effet |
|---|---|
| `/decor paris` | passe au décor Morkie à Paris (celui du départ) |
| `/decor frissons` | passe au décor Frissons 80 |
| `/decor whatsapp` | passe au thème d'app WhatsApp |
| `/decor teams` | passe au thème d'app Teams, toujours sombre |
| `/decor auto` | le décor suit le mode de l'app, clair ou sombre (réglage de départ) |
| `/decor jour`, `/decor nuit` | le jour ou la nuit, quel que soit le mode de l'app |
| `/decor heure` | selon l'heure du poste : jour de 8 h à 21 h, nuit ensuite |
| `/decor voile 30` | règle le voile posé entre le décor et le texte, de 0 à 95 % : plus il est bas, plus le décor se voit ; à 0, les panneaux de l'app sont transparents |
| `/decor flou 2` | adoucit le décor derrière les panneaux, de 0 (pixels nets) à 16 |
| `/decor fixe` | le décor ne bouge pas (réglage de départ) |
| `/decor moments` | le décor ne bouge que pour la poursuite du rat, à la demie, et le scintillement de la tour, la nuit à l'heure pile |
| `/decor anime` | tout bouge, tout le temps |
| `/decor bandeaux non`, `/decor bandeaux oui` | resserre ou aère les lignes des bandeaux, au-dessus de la saisie |
| `/decor fond 55` | règle un voile de plus sous les bandeaux seuls, de 0 (aucun) à 95 % |
| `/decor rat` | rejoue tout de suite la poursuite du rat dans Paris, sans attendre la demie |

Le jour et la nuit ne veulent pas dire la même chose pour les deux décors. Pour Paris, ils changent la scène (le soleil ou la lune, la tour éteinte ou illuminée) et le thème de l'app avec elle. Pour Frissons 80, le décor reste de nuit : ils ne changent que le thème de l'app, clair ou sombre.

Sous un thème d'app, `auto`, `jour`, `nuit` et `heure` choisissent la version claire ou sombre de WhatsApp, comme pour Frissons 80 ; Teams reste en sombre quoi qu'ils demandent. Un thème d'app n'a ni voile, ni flou, ni mouvement, et son fond est une image immobile : sous lui, `voile`, `flou`, `fond`, `rat`, `fixe`, `moments` et `anime` sont sans effet, la commande le dit, et les réglages des deux décors restent tels quels. `bandeaux oui` et `bandeaux non` gardent leur effet.

Plusieurs mots se suivent sur une ligne, lus dans l'ordre : `/decor frissons voile 40 flou 3`. Un mot inconnu annule toute la ligne.

Le mouvement est gardé d'une session à l'autre, pour les deux décors. Un décor qui bouge se redessine en entier à chaque pas de ses animations, et l'app en est moins fluide ; d'où le décor fixe au départ. Figé, Paris montre le chien et le chat assis côte à côte, à droite du panneau du métro, et le rat qui les guette de loin, à gauche, sous un réverbère ; son horloge est redessinée chaque minute. `/decor rat` joue la poursuite même en `fixe`. Frissons 80 n'a pas de moment : en `moments`, il reste figé, sur les enfants à la lisière et la bête dressée.

Le voile et le flou se règlent par lumière (chaque décor, de jour et de nuit), et chacune garde les siens d'une session à l'autre. Au départ : 60 % et un flou de 5 pour Paris de jour, 60 % sans flou pour Paris de nuit, 90 % et un flou de 4 pour Frissons 80 en clair (son décor reste de nuit : un voile clair plus mince vire au gris), 50 % et un flou de 2 en sombre. `/decor voile` et `/decor flou` changent ceux de la lumière affichée. En `auto`, le mod ne sait pas si l'app est en clair ou en sombre : il prend les réglages de la nuit.

Les bandeaux des autres mods, au-dessus de la saisie, sont aérés : un peu d'espace entre leurs lignes, pour qu'elles se détachent par-dessus le décor. `/decor bandeaux non` les resserre.

Ils peuvent aussi recevoir un voile à eux seuls, par-dessus celui de la fenêtre : `/decor fond`, gardé par lumière comme le voile et le flou. Au départ, aucun. Ce voile éclaircit ou assombrit la zone des bandeaux sans la flouter : le flou, lui, vaut pour toute la fenêtre, car le moteur ne sait pas flouter une zone plus qu'une autre.

## Ce que les thèmes d'app reproduisent

Ils visent la plus grande fidélité que le moteur de thèmes de Claude Code permet. Leurs couleurs ont été relevées le 09/12/2026, dans les feuilles de style de WhatsApp Web et dans le client Teams en thème sombre (et les jetons de design que publie Microsoft) : ils reproduisent les apps à cette date.

| Détail de la vraie app | Reproduit ? |
|---|---|
| Couleurs des fonds, du texte, des accents | Oui pour les teintes principales ; les nuances intermédiaires de l'app sont calculées à partir d'elles |
| Bulles : couleur, arrondi, marges, et la queue et l'ombre de celles de WhatsApp | Oui, dans l'app desktop |
| Taille et interligne du texte des messages | Oui |
| Fond de la conversation | Oui : uni pour Teams, un motif répété pour WhatsApp |
| Polices de l'app | Non : une police sans empattement générique |
| Barre latérale d'une couleur à part | Non : elle prend une teinte de la palette |
| Avatars, noms, heures, coches de lecture, réactions | Non |
| Zone de saisie, blocs de code, fenêtres de permission | Non : ils gardent l'apparence de l'app |
| Bulles sur l'app mobile | Non : seuls les couleurs et le fond y passent |

Les bulles demandent un Claude Code qui connaît la forme des messages : constaté le 09/12/2026, la version 2.1.335 la connaît, la 2.1.325 non (les versions entre les deux n'ont pas été essayées). Sans elle, le thème garde ses couleurs et son fond, sans bulles, et la réponse de `/decor` le dit : c'est le moyen de savoir où en est le Claude Code du poste.

## Limites connues

- `/decor jour`, `/decor nuit` et `/decor heure` demandent à l'app son thème clair ou sombre ; une app qui ne suit pas cette demande garde ses panneaux dans son propre mode. `/decor auto` les remet d'accord.
- Les fenêtres de permission gardent l'apparence de l'app.
- Quand un panneau s'ouvre à droite (un tableau de bord), l'app décale le texte de la discussion vers la gauche, mais pas le panneau voilé et flouté qu'elle pose dessous : une partie du texte se retrouve à nu sur le décor. C'est le dessin de l'app ; le thème ne règle ni la place ni la taille de ce panneau.
- Le voile et le flou valent pour tous les panneaux de l'app à la fois : le thème ne peut pas rendre transparente, ni flouter, une seule zone (la barre de saisie, par exemple).

- En clair, les bandeaux des autres mods restent pâles : ils portent des couleurs pensées pour un fond sombre.
- Le voile des bandeaux prend la teinte des panneaux de l'app, claire ou sombre. En `auto`, le mod ne sait pas quel mode l'app affiche : ce voile ne se pose pas.
- Un seul thème tient à la fois dans une session : un autre mod qui pose le sien remplace celui-ci.
- Sous un thème d'app, les panneaux de l'app sont transparents (celui des bandeaux, au-dessus de la saisie, compris) : leur texte est posé directement sur le fond, sans voile réglable.
- Les thèmes d'app ne reprennent ni les polices des apps, ni une barre latérale d'une couleur à part, et leurs bulles ne s'affichent pas sur l'app mobile : le tableau de la section précédente détaille ce qu'ils reproduisent.
- Une session restée sur une version de ce plugin d'avant les thèmes d'app affiche Paris quand le choix gardé est un thème d'app ; ses réglages de voile, de flou et de mouvement sont alors ceux de Paris. Taper `/reload-plugins` dans cette session la remet d'accord.
- Sous un thème d'app, l'accent et les couleurs d'erreur, de succès et d'avertissement gardent la teinte de l'app imitée, mais Claude Code en règle lui-même la clarté pour garder le texte lisible : ils s'écartent un peu des vrais, le plus souvent en plus sombre.

## Architecture

```
decors-pixel/
├── .claude-plugin/plugin.json   manifeste (nom, version, contrat de types)
├── .claude-plugin/types/        types du moteur, pour tsconfig.json
├── hooks/
│   ├── hooks.json               déclare le module register.tsx
│   ├── register.tsx             le seul à parler au moteur : thème posé au démarrage, commande /decor, réglages gardés, mouvement (fixe, moments, anime), dessin du fond en image, thèmes d'app (scène immobile aux panneaux transparents, forme des messages et repli sans elle), bandeaux aérés et leur voile
│   ├── palettes.js              généré : les couleurs de l'app sous chaque décor et thème d'app, bulles comprises
│   ├── palettes.d.ts            généré : les types de palettes.js
│   ├── scene-paris.js           généré : le dessin de Paris (SVG) et ses couleurs de jour et de nuit
│   ├── scene-paris.d.ts         généré : les types de scene-paris.js
│   ├── scene-frissons.js        généré : le dessin de Frissons 80 (SVG) et les classes de ses acteurs, pour le figer
│   └── scene-frissons.d.ts      généré : les types de scene-frissons.js
├── dessin/                      l'atelier des deux décors, hors du mod : rien d'ici n'est chargé par Claude Code
│   ├── build.mjs                assemble Paris, écrit hooks/scene-paris.js et ses aperçus
│   ├── frissons-build.mjs       assemble Frissons 80, écrit hooks/scene-frissons.js et son aperçu
│   ├── frissons-scene.mjs       Frissons 80, le décor : ciel, orage, collines, maison, forêt, route
│   ├── frissons-actors.mjs      Frissons 80, les acteurs : les enfants à vélo, la bête
│   ├── frissons-palette.mjs     Frissons 80, les couleurs du dessin
│   ├── couleurs.mjs             calcule les palettes (décors et thèmes d'app, couleurs des bulles comprises), écrit hooks/palettes.js
│   ├── engine.mjs               grille de pixels, encodage SVG compact, export PNG
│   ├── palette.mjs              les couleurs du dessin, de jour et de nuit
│   ├── scene.mjs                le décor : ciel, tour, immeubles, quai, café, mobilier
│   ├── dog.mjs                  le chien : marche, course, arrêt, pose assise
│   ├── cat.mjs                  le chat : les mêmes poses, et le cœur
│   ├── rat.mjs                  le rat de la poursuite, et le point d'exclamation de qui l'aperçoit
│   ├── planche.mjs              planche de relecture des deux animaux, toutes poses en gros plan
│   └── emit.mjs                 écrit le module de scène
├── apercu/                      les images de ce README, écrites par les deux build
├── types/index.d.ts             contrat de l'état de session (`PluginState`) : l'habillage
├── tsconfig.json
└── tests/                       `claude plugin test`
    └── decors.test.tsx          les scènes, la commande, les réglages par décor, le mode heure, les palettes, l'horloge, le tour du rat (à la demie, et rejoué), le mouvement (figé par minute, moments, animé), les bandeaux aérés et leur voile
```

- **Un dessin, deux lumières.** La scène de Paris est dessinée une fois sur une grille de 480 × 270 pixels ; chaque couleur est une classe CSS. Le jour et la nuit ne changent que ces couleurs, plus quelques calques propres à l'un ou à l'autre (soleil, lune, étoiles, halos). En `auto`, une règle `prefers-color-scheme` choisit seule.
- **Sous la limite.** Un `Svg` de plus de 131 072 caractères est refusé en entier par le moteur. `dessin/build.mjs` encode un chemin par couleur, en déplacements relatifs, mesure le résultat et échoue au-delà de 126 000.
- **Deux scènes, hors de la colonne du texte.** L'app pose la conversation et la saisie au milieu de la fenêtre : le chien et le chat ne s'arrêtent et ne jouent que devant le café, à gauche, et entre le panneau du métro et l'arbre, à droite. Entre les deux, ils ne font que passer.
- **Une image, figée par défaut.** `register.tsx` dessine le décor en image (un `Svg` sans `isInteractive`) : dans un cadre interactif, l'app le redessinait sans cesse, même figé (mesuré le 09/12/2026 au repos, rendu et GPU de l'app : un cœur et demi de processeur pour Paris figé dans le cadre, un quart en image). Figé, le décor est le même dessin, les animations calées comme au dessin (`timingCss`) puis arrêtées (`animation-play-state: paused`) ; sa scène porte la marque `_fige`, et pour Paris l'heure et la minute, qui changent son nom chaque minute et le font redessiner, horloge à l'heure. Paris figé y ajoute un rat immobile (`STILL_BODY`, écrit par `dessin/build.mjs`). Frissons 80 figé avance sa rencontre jusqu'au moment de son aperçu (`CAST`, écrit par `dessin/frissons-build.mjs`). En `moments`, une minuterie armée sur chaque minute rend le mouvement à la poursuite du rat et au scintillement de la tour, puis le reprend.
- **Aucun script.** Tout bouge par des animations CSS en `steps()`, pixel par pixel. Les décalages de chaque élément passent par des classes, jamais par un style en attribut.
- **L'heure sans script.** Les aiguilles de l'horloge sont deux traits qui tournent par une animation CSS, l'un en une heure, l'autre en douze. En dessinant le fond, `register.tsx` lit l'heure du poste et fait partir chaque animation d'autant de secondes qu'il s'en est écoulé (`timingCss`) : l'horloge reste juste tant que le fond n'est pas redessiné, et se remet à l'heure quand il l'est. Le scintillement de la tour est calé de même : une animation d'une heure, visible ses cinq premières minutes. La boucle du chien et du chat l'est aussi, comme ce qui dérive lentement (nuages, bateau, oiseaux, feuilles) : un fond redessiné reprend là où le précédent en était.
- **Une rencontre écrite à l'avance.** Le chien et le chat suivent chacun un scénario de 150 secondes, en boucle (`DOG_SCRIPT` et `CAT_SCRIPT` de `dessin/build.mjs`) : une suite de scènes qui donnent l'instant, le trajet, l'allure (marche, course, arrêt, assis) et le sens. `build.mjs` en tire les animations et refuse un trajet dont la durée ne colle pas à l'allure.
- **Un rat, une fois par heure.** La boucle dure 150 secondes, un diviseur de l'heure : calée sur l'heure du poste, elle commence un tour à chaque demie. Ce tour-là est remplacé par la poursuite (`DOG_RAT`, `CAT_RAT` et `RAT_SCRIPT` de `dessin/build.mjs`), qui commence et finit comme les autres, le chien hors champ à gauche et le chat à droite. Le rat et les images clés de la poursuite ne sont pas dans la scène ordinaire : `register.tsx` les y glisse le temps de ce tour, sous un nom de scène à lui (`paris-nuit-rat`), car c'est le changement de nom de la scène qui fait redessiner le fond par l'app. Une minuterie armée sur la demie pose ce nom, puis le retire à la fin du tour ; la poursuite ne se joue qu'une fois et s'arrête sur sa dernière image, la rue vide. `/decor rat` la rejoue aussitôt : le nom de la scène porte alors la seconde de son départ.
- **Les couleurs de l'app.** Une palette compte une centaine de couleurs par mode, aux noms du système de design de l'app. `dessin/couleurs.mjs` les tire de quelques teintes et refuse une palette que l'app ne peindrait pas. Pour un thème d'app, il ajoute à chaque mode les quatre couleurs des messages (la bulle et le texte de la personne et de Claude), que l'outil ne prend pas : elles restent celles du relevé. Les palettes de Paris et de Frissons 80 de `hooks/palettes.js` datent d'une version plus ancienne de l'outil : le relancer tel quel en change une cinquantaine de nuances par mode.

## Développement

```bash
scripts/check.sh --quick decors-pixel   # pendant le travail
scripts/check.sh decors-pixel           # avant le push
```

Après un changement du dessin de Paris (`dessin/scene.mjs`, `dog.mjs`, `cat.mjs`, `palette.mjs`) ou du scénario de la rencontre :

```bash
node plugins/decors-pixel/dessin/build.mjs
node plugins/decors-pixel/dessin/build.mjs --relecture <dossier>   # aussi : gros plans PNG, et SVG à ouvrir dans un navigateur (les trois scènes, et la rencontre avancée à ses moments clés)
node plugins/decors-pixel/dessin/planche.mjs <dossier>             # les poses des deux animaux, en gros plan
```

Après un changement du dessin de Frissons 80 (`dessin/frissons-*.mjs`) ou de son scénario :

```bash
node plugins/decors-pixel/dessin/frissons-build.mjs
node plugins/decors-pixel/dessin/frissons-build.mjs --relecture <dossier>   # aussi : gros plans PNG, et SVG de la rencontre à ses moments clés
```

Après un changement d'une teinte de l'app, ou une mise à jour de Claude Code :

```bash
node plugins/decors-pixel/dessin/couleurs.mjs <chemin de make-colors.js>
```

`make-colors.js` est fourni par le skill `plugin-authoring` de Claude Code, qui affiche son dossier en se chargeant. Il change avec les versions et n'est pas dans ce dépôt.

Les fichiers générés de `hooks/` se commitent avec leur source.
