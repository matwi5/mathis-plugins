# Modèle et effort par rôle : les défauts

Le seul tableau des défauts : quel modèle et quel effort prend chaque rôle tant que personne ne l'a changé. Lu avant de lancer un spécialiste, une revue ou un worker quand flow-board n'est pas là, ou pour savoir d'où vient un défaut (`~/.claude/plugins/marketplaces/mathis-plugins/config/reference/modeles-par-role.md` une fois installé).

**Le réglage en vigueur est celui de la page « Réglages » du COO de flow-board**, section « Modèles et efforts » : il vaut pour tout le poste ; dans une mission, flow-board redit tous les rôles que Claude applique lui-même, ailleurs seulement ceux qui ont changé, et rien si rien n'a changé. Une valeur que flow-board donne l'emporte sur celle de ce tableau.

Le principe : lire et chercher sur le modèle rapide, coder et relire sur le modèle fort, un effort plus haut là où un défaut manqué coûte cher, jamais `max`.

Un modèle est nommé par sa famille : Claude Code prend la dernière version. « high au moins » est un minimum, posé pendant un ticket par-dessus l'effort du worker ; une session déjà plus haut y reste.

## Les défauts

Dans l'ordre de la page. Un test de flow-board compare ce tableau à la table du code, aux en-têtes des spécialistes et aux textes publics qui les citent (README d'agents, README public, descriptions du plugin, catalogue de `/setup:install`) : un défaut se change partout à la fois. Les règles communes (`config/rules/`) et `config/reference/revues.md` ne sont pas comparées.

### COO et manager

| Rôle | Défaut |
|---|---|
| COO | Opus · medium |
| Manager, cadrage d'une mission en manuel | Opus · high |
| Manager, cadrage d'une mission en auto | Opus · xhigh |
| Manager, suivi des groupes | Opus · medium |
| Manager, autres phases | Opus · high |

### Workers

| Rôle | Défaut |
|---|---|
| Worker de groupe | Opus · medium |
| Worker de groupe, choix de conception ou plusieurs modules | Opus · high |
| Worker d'un groupe sans logique | Opus · medium |
| Groupe relancé par « ↗ xhigh » | Opus · xhigh |
| Groupe relancé par « ↗ Fable » | Fable · high |
| Worker de diagnostic de bug | Opus · high |
| Worker de diagnostic, seconde tentative | Opus · xhigh |
| Worker de rétro ou de pistes | Opus · high |
| Pendant un ticket en zone sensible | high au moins |
| Pendant un ticket de jugement | xhigh au moins |
| Pendant un ticket de design | high au moins |
| Relance conseillée d'un bug non résolu | ↗ xhigh |

### Revues

| Rôle | Défaut |
|---|---|
| Relecteur d'un ticket hors zone sensible | Opus · medium |
| Relecteur d'un ticket sensible (axe Spec) | Opus · high |
| Passe « bogues » | Opus · high |
| Revue de groupe | Opus · high |
| Relecture du fond et de la forme | Opus · high |
| Revue de sécurité | Opus · high |

### Spécialistes

| Rôle | Défaut |
|---|---|
| Consultant | Fable · medium |
| Consultant, depuis une discussion sur Sonnet | Opus · high |
| Explorateur | Sonnet · medium |
| Explorateur, quand il a manqué des liens entre modules | Sonnet · high |
| Recherche de documentation | Sonnet · medium |
| Questions sur Claude Code | Sonnet · medium |
| Implémentation déléguée | Opus · medium |
| Implémentation déléguée, bug difficile ou tests qui échouent | Opus · high |

## Les chiffres derrière

Relevés le 21/12/2026, sur Opus 5.6, Sonnet 5.6, Haiku 5.5 et Fable 5.2. À relever de nouveau à la sortie d'un modèle : ces écarts ne se transposent pas d'une version à l'autre.

**Indice d'Artificial Analysis (v5.1), score / coût d'une tâche au prix de l'API** (<https://artificialanalysis.ai/providers/anthropic>) :

| Effort | Opus 5.6 | Sonnet 5.6 | Haiku 5.5 | Fable 5.2 |
|---|---|---|---|---|
| low | 59 / 1,42 $ | 46 / 0,55 $ | 17 / 0,18 $ | 51 / 3,74 $ |
| medium | 59 / ~1,60 $* | 49 / ~0,70 $* | 22 / 0,46 $ | 54 / 4,61 $ |
| high | 61 / ~2,10 $* | 54 / 1,40 $* | 26 / 0,84 $ | 58 / 11,00 $ |
| xhigh | 62 / 3,35 $* | 57 / 2,80 $* | 31 / 1,33 $ | 59 / 18,26 $ |
| max | 65 / 11,37 $ | 59 / 7,82 $ | 34 / 2,28 $ | 62 / 32,63 $ |

\* Coût lu dans une source secondaire. Pour Opus 5.6 et Sonnet 5.6, les coûts de l'indice sont des estimations d'Anthropic.

**Ce que coûte un palier d'effort de plus** (calculé sur ce tableau : points gagnés, coût multiplié) :

| Palier | Opus 5.6 | Sonnet 5.6 | Haiku 5.5 | Fable 5.2 |
|---|---|---|---|---|
| low à medium | +0, x1,13 | +3, x1,27 | +5, x2,56 | +3, x1,23 |
| medium à high | +2, x1,31 | +5, x2,0 | +4, x1,83 | +4, x2,39 |
| high à xhigh | +1, x1,60 | +3, x2,0 | +5, x1,58 | +1, x1,66 |
| xhigh à max | +3, x3,39 | +2, x2,79 | +3, x1,71 | +3, x1,79 |

**Le seuil**, pour choisir un défaut ou l'effort d'un spécialiste sans rôle : on compte au coût à l'abonnement, et on ne monte d'un cran d'effort que s'il rapporte 2 points d'indice ou plus, sauf là où un défaut manqué coûte cher (zone sensible, jugement).

**Coût à l'abonnement, en centimes de dollar par tâche** (relevé le 21/12/2026 sur les mêmes versions, lu sur un graphique, à 5 % près environ ; la page ne dit pas de quel abonnement il s'agit, <https://mypriors.com/builder>) :

| Effort | Opus 5.6 | Sonnet 5.6 | Haiku 5.5 | Fable 5.2 |
|---|---|---|---|---|
| low | 1,2 | 0,65 | 0,20 | 7,6 |
| medium | 1,4 | 0,87 | 0,50 | 9,4 |
| high | 1,9 | 1,7 | 0,90 | 22 |
| xhigh | 2,9 | 3,3 | 1,4 | 37 |
| max | 9,9 | 9,3 | 2,5 | 67 |

**Durée d'un effort plus haut** (un seul essai, le 27/10/2026, sur Opus 5.5) : sur le même changement de code, la passe « bogues » en xhigh a duré 4,4 fois celle en high, pour 1,9 fois les tokens et 11 constats importants contre 6.

**Revue de code, défauts connus retrouvés** (CodeRabbit, éditeur d'un outil de revue, <https://www.coderabbit.ai/blog/claude-opus-sonnet-5-6-code-review>) : Opus 5.6 en retrouve 73,8 % en medium, 75,5 % en high et 74,3 % en xhigh ; Sonnet 5.6, 70,3 % en medium comme en high et 71,6 % en xhigh.

## Ce qu'on en tire

- **Coder et relire : Opus.** Opus medium (59, ~1,60 $) fait mieux que Sonnet xhigh (57, 2,80 $), pour moins cher.
- **Lire et chercher : Sonnet medium.** Sonnet low (46, 0,55 $) dépasse déjà Haiku xhigh (31, 1,33 $) pour moins de la moitié du coût ; passer de medium à high double le coût, d'où high seulement quand l'explorateur a manqué des liens.
- **high** là où un défaut manqué coûte cher : cadrage, choix de conception, zone sensible, revues qui cherchent des défauts. En revue, Opus en xhigh ne retrouve pas plus de défauts qu'en high.
- **xhigh** seulement là où rien ne rattrape une erreur de jugement, ou quand high a déjà échoué : cadrage en auto, ticket de jugement, seconde tentative d'un diagnostic, groupe relancé.
- **Fable** : pour le consultant, comme second avis d'un autre modèle, et par le bouton « ↗ Fable ». Fable high (58, 11,00 $) reste sous Opus low (59, 1,42 $) sur l'indice.
- **Jamais `max`** : sur Opus, 3 points de plus que xhigh pour 3,4 fois son coût.
