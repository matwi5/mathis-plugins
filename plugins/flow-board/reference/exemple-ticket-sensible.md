# Exemple de ticket sensible (flow-board)

Un ticket inventé pour l'exemple, court, qui montre dans leur forme exacte les lignes que la consigne du découpage demande à un ticket sensible. Le projet, son module et ses fonctions n'existent pas : seule la forme des lignes compte. Les lignes se lisent en tête de ligne, sans puce devant (le contrôle des tickets du pre-commit refuse une ligne « Recherche » derrière une puce), et le bloc de code ci-dessous n'est qu'un cadre : le ticket s'écrit sans lui, dans son propre fichier.

- « Pistes : » est facultative : seul un ticket né des pistes d'une rétro la porte, avec les ids de ses pistes.
- « Zone sensible : » dit « oui » ou « non », puis pourquoi, d'après les trois questions du classement ; « très sensible » s'écrit sur cette ligne quand le ticket écrit des données gardées que d'autres discussions écrivent aussi, ou supprime des données.
- « **Invariant :** » porte une seule phrase entre guillemets : ce que la chose touchée ne doit jamais faire ou devenir, bornée à ce que le ticket change, jamais à un module entier.
- « Invariant relu : » n'est exigée que d'un ticket très sensible : contre quelles recommandations déjà prises et quels critères l'invariant a été relu, et quand.
- « Recherche : » et « Tests qui lisent la fonction : » citent la commande, puis son résultat après un tiret long.

```markdown
# 07: Le nettoyage des brouillons garde ceux d'une session ouverte

**What to build:** Le nettoyage du soir ne retire plus le brouillon d'une session encore ouverte : il ne retire que les brouillons des sessions fermées depuis plus d'un jour.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

Pistes : `abcd1234-ef56/P3`
Zone sensible : oui, très sensible (il supprime des données : les brouillons ; aucune commande construite à partir d'une valeur lue ailleurs)
Logique : oui
Jugement : non
Design : non

**Invariant :** « Le nettoyage ne retire jamais le brouillon d'une session ouverte, ni un brouillon dont la session ne se lit pas ; il ne retire rien hors du dossier des brouillons. »
Invariant relu : le 21/12/2026, contre les recommandations déjà prises du cadrage (le seuil d'un jour, le dossier des brouillons seul) et les deux critères ci-dessous.

Recherche : `grep -rn "removeDraft" src` — 2 résultats : la déclaration dans `src/brouillons.ts`, et son seul appelant, `nettoyerLeSoir` dans `src/nettoyage.ts`.
Tests qui lisent la fonction : `grep -rln "nettoyerLeSoir" tests` — `tests/nettoyage.test.ts` seul.

- [ ] Un brouillon dont la session est ouverte, ou dont la session ne se lit pas, reste après le nettoyage ; un test le prouve pour chacun des deux cas.
- [ ] Un brouillon d'une session fermée depuis plus d'un jour est retiré ; les tests d'avant passent sans changer leurs attendus.
```
