#!/usr/bin/env python3
"""Relit les renvois `chemin:ligne` d'une spec ou d'un ticket contre le code du dépôt.

    python3 scripts/renvois.py <fichier>...
    python3 scripts/renvois.py --fix [--essai] <fichier>...

Un renvoi est un chemin qui porte un `/` ou finit par une extension, suivi de `:<ligne>` (ou de
`:<ligne>-<ligne>`), le chemin entre accents graves ou non (« `chemin`:<ligne> » compte aussi) ; l'hôte
d'une adresse (`https://hôte:8080`) n'en est pas un. Chaque renvoi des fichiers nommés se juge ainsi :
- un chemin absolu, avec un segment « .. », qui sort du dépôt (lien symbolique compris) ou qui n'est
  pas dans `git ls-files` (chemin comparé tel qu'écrit, et le fichier qu'il vise aussi) : « refusé,
  non lu », sans échec ;
- un nom de fichier nu (sans « / » ni « \\ », qui finit par une extension de fichier connue : `.py`, `.ts`,
  `.md`, `.json`… ; un hôte et son port, `example.com:8080`, reste « refusé, non lu ») que git ne suit pas
  tel quel : quand un seul chemin suivi
  a exactement ce nom pour dernier segment, le renvoi est relu contre lui (avec les mêmes gardes), une
  ligne « nom nu résolu en <chemin> ; écris le chemin entier » le dit, et un constat sur lui porte
  « (nom nu résolu en <chemin>) » ; quand aucun ou plusieurs le portent, « chemin incomplet » (les
  candidats nommés, cinq au plus), sans rien ouvrir. Un nom de la racine non suivi (un `.env` ignoré,
  comparé en chaîne exacte à la liste de la racine) reste « refusé, non lu », sans échec ; absent de la
  copie relue (un worktree n'a pas le `.env` du clone principal), il sort « chemin incomplet » ;
- une ligne (la première ou la dernière d'une plage) au-delà de la fin du fichier : « hors fichier » ;
- sinon, le nom entre accents graves le plus proche du renvoi dans la même phrase (un identifiant, pas
  un chemin ni un nom de fichier ; la distance se compte du bord du renvoi, avant ou après lui ; à
  égalité, celui d'avant) : présent à 3 lignes au plus de la plage citée, le renvoi est juste ; présent
  ailleurs dans le fichier, « décalé : <nom> est ligne <n> », sauf quand la plage tient tout entière
  dans la déclaration de premier niveau de ce nom (de sa première à sa dernière ligne, lue comme
  `scripts/show.py --decl`), loin de son mot-clé : juste aussi. Cette lecture des déclarations ne se fait
  que pour un renvoi qui serait « décalé », et la règle des 3 lignes reste seule pour un nom qualifié, un
  nom déclaré zéro ou plusieurs fois, une déclaration peut-être coupée ou un fichier dont les
  déclarations ne se lisent pas ; absent du fichier, « absent ». Un nom
  qualifié (`Type.membre`) se cherche entier, sinon par son dernier membre (`membre`), qu'un fichier
  déclare seul ;
- sans nom dans la phrase, le renvoi est juste si la ligne existe.

Une phrase va jusqu'à « . », « ! », « ? » ou « ; » suivis d'un blanc (pas après « cf. », « ex. » ni
« p. »), à travers les retours à la ligne d'un paragraphe ; une ligne vide, ou une ligne qui commence
une rangée de tableau, une puce, un titre, une citation ou un point numéroté (`|`, `-`, `*`, `+`, `#`,
`>`, `1.`), commence un autre paragraphe. Un bloc de code (entre « ``` » ou « ~~~ ») n'est pas relu :
une sortie de commande qu'il cite garde les numéros de son temps. Une ligne par renvoi faux ou refusé (son fichier et sa
ligne), puis le compte.

Les citations de décisions se relisent aussi, comptées à part : « <id> de `<chemin>/DECISIONS.md` » et
« série <n> de `<chemin>/DECISIONS.md` » (le chemin entre accents graves, juste après « de » ; un
`DECISIONS.md` nu, sans dossier, n'est pas contrôlé, ni deviné). Un id est une à six majuscules suivies
d'un à trois chiffres (S10, Q9) ou une à six majuscules, un tiret et une à six majuscules ou chiffres
(INV-09, CR-AUTO). L'id doit paraître en mot entier dans le fichier, la série y avoir son titre
« ## Série <n> », sinon « absent : <id ou série> n'est pas dans <fichier> » ; une phrase entre guillemets
français qui suit directement la citation après deux-points (« série 2 de `…` : « … » », guillemets
imbriqués gardés) doit se trouver mot pour mot, blancs réduits, dans la série citée (de son titre au
titre « ## Série » suivant, ses sous-titres de niveau 2 compris, comme dans `decisions.py`) ou, pour un id,
dans le fichier, sinon « citation absente ». Le fichier cité passe par les mêmes gardes qu'un renvoi (refusé,
non lu, sans échec) et se lit sous la racine de ce dépôt seulement : dans un worktree, une série écrite au
clone principal après le départ de la branche y manque. Le bloc des tickets se relit aussi : un en-tête
« Décisions, mot pour mot (`<chemin>/DECISIONS.md`) : » en fin de paragraphe, puis sa liste de puces
« - Série <n>[, <suite>] : « … » » (la suite, « , Q3 point 3 (accepté, série 5) » par exemple, guillemets
appariés permis, va jusqu'au deux-points qui ouvre la phrase), chacune jugée comme « série <n> de
`<chemin>` : « … » », le chemin hérité de l'en-tête, avec chaque phrase qui suit la première (« « … » ;
« … » ») ; une puce qui commence par une citation de son propre fichier (« - Série 5 de `<chemin>` :
« … » ») se juge contre lui, une fois ; une puce d'une autre forme (une paraphrase, sans phrase citée juste après le deux-points)
est dite « non relue » avec sa ligne, sans échec. La liste finit au premier paragraphe qui n'est pas une
puce, à un bloc de code en colonne 0, ou après une puce relue suivie d'une ligne collée sans retrait (une
ligne de suite d'une puce est en retrait) ; une phrase qui ne se ferme pas est dite aussi « non relue ». Quand rien n'est vérifié (aucune citation, ou toutes refusées), une ligne à part dit « aucune
citation relue ». Le pre-commit (`check.py --staged`) lance ce
contrôle sur les lignes qu'un commit ajoute aux tickets, specs et fichiers de décisions de `travail/`, le
fichier cité lu alors dans l'index, et une citation fausse que `HEAD` portait déjà n'y compte pas ; une
citation fausse y refuse le commit d'un ticket ou d'une spec, et n'avertit que dans un fichier de décisions.

Les noms cités avec leur fichier se relisent aussi, comptés à part : une paire « `nom` (`chemin`) » dont
le second terme a l'air d'un chemin (un `/` ou une extension de fichier, sans « :<ligne> », la forme d'un
renvoi ; un autre second terme, `objet.champ` par exemple, est ignoré) passe par les mêmes gardes (refusé : « non lu », sans échec), puis le nom
doit paraître en mot entier dans le fichier (un nom qualifié, sinon par son dernier membre), sinon
« absent ». Les recherches citées de même : sur une ligne qui commence par « Recherche : » ou « Tests qui
lisent la fonction : » (en gras ou suivie d'une précision, comme la lit `check.py` ; jusqu'à la ligne
suivante de cette forme ou à la fin de son paragraphe), chaque `grep -c [-E|-F] "<motif>" <fichiers>` suivi
de « — <n> » (un compte par fichier : « — <n> et <m> ») est recompté par le script lui-même, sans lancer
aucune commande : chaque fichier passe par les mêmes gardes, le motif se lit comme `grep` le lirait
(simple, l'alternative en `\\|` ; étendu ; littéral), et un compte qui diffère est dit « compte différent :
écrit <n>, lu <m> ; à relancer, le fichier a peut-être changé depuis » (une recherche citée est un fait
daté). Un motif ne se relit que dans une liste de formes admises (`search_expression`) : signes ordinaires,
`.`, ancres (en mode simple, `^` en tête et `$` en fin seulement), classes entre crochets, alternatives et
groupes, jamais de répétition (`*` ; en mode étendu `+`, `?`, `{` ; en mode simple `\\+`, `\\?`, `\\{`),
au plus 1 000 chemins (les alternatives de ses groupes multipliées), et ses chemins par la longueur de la
plus longue ligne du fichier à 20 millions au plus, compté d'avance : le temps d'un recompte reste ainsi
borné. Toute autre forme (`-r`, un tube, un joker, une option inconnue, un `$` suivi d'un signe, une
commande coupée sur plusieurs lignes, une répétition, une barre oblique inverse suivie d'une lettre, d'un
chiffre ou d'un signe que les `grep` lisent autrement (`\\<`, `\\>`), une classe POSIX, un fichier refusé),
un motif de plus de 300 signes, un fichier de plus de 5 Mo (sa taille lue avant lui sur le disque, après
lui dans l'index) ou un recompte qui dépasse 2 secondes est « non relue », dite, sans échec. Le pre-commit
recompte, contre l'index, les seules recherches qui touchent une ligne qu'un commit ajoute ou change (pas
une ligne qui borde une suppression) aux tickets, specs et fichiers de décisions de `travail/` : un compte
qui diffère y est un « compte faux » qui refuse le commit d'un ticket ou d'une spec (un fichier de
décisions n'avertit que) ; une ligne déjà commitée n'y est jamais recomptée, ni une recherche que `HEAD`
portait déjà (même commande, mêmes comptes) sur une ligne qui change autour d'elle (un renvoi renuméroté). Le compte final a une ligne
par famille (renvois, noms, recherches, citations), et une famille dont rien n'est vérifié le dit à part
(« <famille> : aucun relu », « aucune citation relue »).

Code 1 dès qu'un renvoi est décalé, absent, hors fichier ou à chemin incomplet, qu'une citation est fausse, qu'un nom est
absent ou qu'un compte diffère ; 2 quand un
fichier nommé est illisible (les autres sont relus quand même) ou que `git ls-files` échoue (rien
n'est relu). Un fichier cité admis mais illisible est refusé, non lu. Les fichiers nommés
se lisent tels quels, suivis par git ou non (un ticket se relit avant sa publication) ; parmi les
chemins qu'ils citent, le script n'ouvre que des fichiers suivis par git sous la racine du dépôt,
nommés par un chemin relatif sans « .. », par le chemin résolu qu'il a contrôlé (fichiers de décisions
cités compris). Sans `--fix`, il n'écrit rien, et sa seule commande, `git ls-files`, ne reçoit aucun
texte lu dans un ticket ou une spec.

Avec `--fix`, il réécrit dans les fichiers nommés le numéro de chaque renvoi « décalé » dont le nom est
une déclaration de premier niveau unique du fichier cité (lue comme `scripts/show.py --decl` : fonction ou
classe d'un fichier Python ; fonction, classe, constante, type… d'un fichier JavaScript ou TypeScript ;
pas une constante Python) : le numéro devient la ligne de son
mot-clé, une plage `a-b` garde sa longueur, et rien d'autre ne change, à l'octet près (fins de ligne
comprises). Une ligne « corrigé : <constat> → <numéro> » par renvoi réécrit ; il laisse, avec la raison,
un renvoi dont le nom n'est pas une déclaration unique (absente, déclarée plusieurs fois, ou d'une lecture
que `show.py` dit incertaine), dont le nom est qualifié (`Type.membre` : un membre), dont la phrase nomme
aussi une autre déclaration du fichier cité (le renvoi la visait peut-être), dont la plage décalée sortirait
du fichier, un renvoi « absent », « hors
fichier » ou « chemin incomplet », un renvoi dont le chemin est un nom nu résolu (ni son chemin ni son
numéro ne sont réécrits : « nom nu : écris le chemin entier, puis relance ») (les renvois refusés restent sur leur ligne « refusé, non lu », hors du compte des laissés) ; il
n'écrit pas, et le dit (« non écrit »), un fichier nommé qui est un lien symbolique, hors du dépôt, non
suivi par git, nommé par un chemin qui passe par un dossier lien symbolique sous la racine, aux fins de
ligne en retour chariot seul (relu alors comme en texte, mais pas réécrit), ou changé entre sa lecture et
l'écriture (relu juste avant) ; l'écriture passe par un
fichier voisin neuf mis à sa place, et ratée, elle laisse le fichier d'avant. Relancé sur un fichier
corrigé, il ne change rien. Le code de sortie reste 1 tant qu'un renvoi faux demeure. `--fix --essai`
montre ce qui changerait (« corrigerait : … ») sans rien écrire, et les fichiers que `--fix` n'écrirait pas
(« non écrit », pour les mêmes raisons, sauf un changement pendant le passage) ; `--essai` seul est refusé
(code 2). Les renvois de
ligne se périment dès qu'une autre mission touche le fichier : un ticket nomme plutôt une déclaration
par son nom (`scripts/show.py --decl <fichier> <nom>`), et un renvoi cite son chemin depuis la racine
du dépôt (un nom de fichier seul n'est relu que s'il désigne un seul fichier suivi ; sinon il échoue, sauf
un nom refusé pour une autre raison ou un nom de la racine non suivi, refusés, non lus, comme plus haut).
"""

import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
from collections import Counter
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
except Exception:
    pass

REPO = Path(__file__).resolve().parent.parent
# Un renvoi : un chemin qui porte un `/` ou finit par une extension, au besoin fermé par un accent grave,
# `:`, une ligne, et au besoin `-` et une autre ligne (un mot seul sans extension, « ligne:3 », n'en est
# pas un).
REF = re.compile(r"(?<![\w./~\\-])((?:[\w.~\\-]*/)+[\w.~\\-]+|[\w./~\\-]*\.[A-Za-z]\w*)`?:(\d+)(?:-(\d+))?(?![\w-])")
NAME = re.compile(r"`([A-Za-z_$][\w$.]*)(?:\(\))?`")
# Un nom de fichier n'est pas un nom de déclaration à chercher.
# Des extensions qu'un nom de membre ne prend pas (`self.cfg`, `this.lock` restent des noms).
FILE_NAME = re.compile(r"\.(?:py|pyi|ts|tsx|mts|cts|js|mjs|cjs|jsx|md|json|jsonl|sh|cmd|ps1|txt|ya?ml|toml|"
                       r"css|html|svg|png)$")
# Une fin de phrase, sauf après « cf. », « ex. » ou « p. » (« p. ex. »).
SENTENCE_END = re.compile(r"(?<!\bcf\.)(?<!\bex\.)(?<!\bp\.)(?<=[.!?;])\s+")
# Une ligne qui commence un autre paragraphe : rangée de tableau, puce, titre, citation, point numéroté.
BLOCK_START = re.compile(r"^\s*(?:[|*+#>]|-\s|\d+[.)]\s)")
WINDOW = 3
# Un id de décision : une à six majuscules suivies d'un à trois chiffres (S10, Q9, R80, T6), ou une à six
# majuscules, un tiret et une à six majuscules ou chiffres (INV-09, FERM-0, CR-AUTO) ; jamais un mot
# capitalisé ordinaire. Les bornes de `DECISION_ID` de `decisions.py` (ni lettre, chiffre, `_` ni tiret de
# part et d'autre), mais plus de formes que lui (une seule majuscule et des chiffres).
DECISION_ID = r"(?<![\w-])(?:[A-Z]{1,6}\d{1,3}|[A-Z]{1,6}-[A-Z0-9]{1,6})(?![\w-])"
# Une citation de décision : « <id> de `<chemin>/DECISIONS.md` » ou « série <n> de `<chemin>/DECISIONS.md` »,
# l'id au besoin entre accents graves, le chemin toujours, quel qu'il soit (absolu compris : `admitted` le
# refuse ensuite) ; un `DECISIONS.md` nu, sans dossier, n'est pas contrôlé.
CITATION = re.compile(r"(?:`?(?P<id>" + DECISION_ID + r")`?|(?<![\w-])[Ss]érie\s+(?P<serie>\d+))\s+de\s+"
                      r"`(?P<path>[^`\s]*[/\\]DECISIONS\.md)`")
# Ce qui sépare une citation de la phrase qu'elle cite : deux-points, puis un guillemet ouvrant.
QUOTE_START = re.compile(r"\s*:\s*«")
# Le titre d'une série d'un fichier de décisions (« ## Série <n> — <titre> (<date>) ») ; seul le titre de la
# série suivante la clôt, comme dans `decisions.py` : ses sous-titres de niveau 2 (« ## Tranché en auto »)
# en font partie.
SERIES_TITLE = re.compile(r"^##\s+Série\s+(\d+)(?!\d)", re.M)
# L'en-tête du bloc des tickets, en fin de paragraphe : « Décisions, mot pour mot (`<chemin>/DECISIONS.md`) : » ;
# les puces qui le suivent citent ce fichier.
BLOCK_HEAD = re.compile(r"Décisions, mot pour mot \(`(?P<path>[^`\s]*[/\\]DECISIONS\.md)`\)\s*:\s*\Z")
# Une puce, et une puce relue du bloc : « - Série <n>[, <suite>] : « … » », la suite (« , Q3 point 3 (accepté,
# série 5) », « (réponse de Mathis, « a ») ») allant jusqu'au deux-points qui ouvre la phrase citée, ses
# guillemets appariés.
BULLET = re.compile(r"\s*-\s")
BLOCK_ITEM = re.compile(r"\s*-\s+Série\s+(?P<serie>\d+)(?!\d)(?:[,\s(](?:[^«»\n]|«[^«»\n]*»)*?)?(?=\s*:\s*«)")
# Ce qui sépare deux phrases citées d'une même puce : « « … » ; « … » », « « … », « … » » ou « « … » et « … » ».
NEXT_QUOTE = re.compile(r"\s*(?:[;,]|et)\s*«")
# Les marques d'un bloc de code (« ``` » ou « ~~~ »), que `paragraphs` saute.
FENCE = ("```", "~~~")

# Une paire « `nom` (`chemin`) » : un nom entre accents graves suivi, entre parenthèses, d'un second terme
# entre accents graves.
NAME_PAIR = re.compile(r"`(?P<name>[A-Za-z_$][\w$.]*)(?:\(\))?`\s*\(`(?P<path>[^`\s]+)`\)")
# Un second terme qui a l'air d'un chemin (un `/`, ou une extension de fichier de `FILE_NAME` : `objet.champ`
# n'en est pas un) ; suivi de « :<ligne> », c'est un renvoi.
PATH_SHAPED = re.compile(r"[^`\s]*/[^`\s]*|[^`\s/]*\.[A-Za-z]\w*")
LINE_SUFFIX = re.compile(r":\d+(?:-\d+)?$")
# Une ligne qui cite des recherches : elle commence par « Recherche : » ou « Tests qui lisent la fonction : »
# (en gras ou suivie d'une précision, « **Recherche** (03/11/2026) : », comme la lit `check.py`) ; elle va
# jusqu'à la ligne suivante de cette forme ou à la fin de son paragraphe.
SEARCH_LINE = re.compile(r"\s*(?:[-*]\s+)?\*{0,2}(?:Recherche|Tests qui lisent la fonction)\b[^:\n]{0,80}:")
# Une commande entre accents graves qui commence par `grep`, suivie du compte écrit : « — <n> », « — <n> et
# <m> » ou « — <a>, <b> et <c> » ; une commande sans compte écrit ne se relit pas.
SEARCH = re.compile(r"`(?P<cmd>grep\s[^`]*)`\s*—\s*(?P<counts>\d+(?:\s*(?:,|et)\s*\d+)*)")
# Les options admises d'une recherche relue : `-c`, et au plus un mode, étendu (`-E`) ou littéral (`-F`).
SEARCH_OPTIONS = {"-c", "-E", "-F"}
# Les signes qui, dans un nom de fichier d'une recherche, disent une forme que le script ne relit pas (un
# joker, un tube, une redirection, une substitution, une option).
SEARCH_UNSAFE = re.compile(r"[|;&<>$`*?\[\]{}~()\\]|^-")
# Les bornes du recompte : un motif plus long, un motif aux chemins plus nombreux (les alternatives de ses
# groupes multipliées), un fichier plus gros, ou un recompte plus long, ne se relisent pas.
SEARCH_PATTERN_MAX = 300
SEARCH_PATHS_MAX = 1000
# Le travail au plus d'un recompte, compté d'avance : ses chemins par le nombre de signes de sa plus longue
# ligne (une expression sans répétition essaie chaque chemin à chaque place d'une ligne).
SEARCH_WORK_MAX = 20_000_000
# Les signes qu'une barre oblique inverse rend ordinaires, que `grep` et Python lisent pareil (`\<`, `\>`,
# `\'`, une lettre ou un chiffre sont refusés), et en mode simple les signes de groupe et d'alternative
# (`\(`, `\)`, `\|`) ; en mode étendu, ceux-ci et ceux de répétition deviennent des signes ordinaires.
SEARCH_ESCAPED_BASIC = ".[]*^$\\/-|()"
SEARCH_ESCAPED_E = SEARCH_ESCAPED_BASIC + "{}+?"
SEARCH_FILE_MAX = 5_000_000
SEARCH_SECONDS = 2.0


def tracked(root):
    """Les chemins suivis par git sous `root` (index compris), tels que `git ls-files` les écrit ; None
    quand git échoue."""
    try:
        out = subprocess.run(["git", "ls-files", "-z"], cwd=root, capture_output=True, text=True,
                             encoding="utf-8", errors="replace", timeout=60)
    except (OSError, subprocess.TimeoutExpired) as err:
        print(f"ÉCHEC : git ls-files : {err}")
        return None
    if out.returncode != 0:
        print(f"ÉCHEC : git ls-files : {out.stderr.strip()}")
        return None
    return {p for p in out.stdout.split("\0") if p}


def admitted(path, root, known):
    """(le chemin résolu à ouvrir, None) pour un chemin cité qui peut l'être, sinon (None, la raison de
    ne pas l'ouvrir)."""
    if path.startswith(("/", "~", "\\")) or re.match(r"^[A-Za-z]:", path):
        return None, "chemin absolu"
    if ".." in re.split(r"[/\\]", path):
        return None, "segment « .. »"
    if path not in known:
        return None, "non suivi par git"
    target, top = (root / path).resolve(), root.resolve()
    if not target.is_relative_to(top):
        return None, "hors du dépôt"
    # Un lien symbolique suivi vers un fichier non suivi du dépôt (`.git/config`, un `.env`) : refusé aussi.
    if target.relative_to(top).as_posix() not in known:
        return None, "vise un fichier non suivi"
    if not target.is_file():
        return None, "pas un fichier"
    return target, None


def name_near(sentence, start, end):
    """Le nom entre accents graves de la phrase le plus proche du renvoi qui va de `start` à `end`, la
    distance comptée du bord du renvoi, avant ou après lui (à égalité, celui d'avant) ; None sans nom."""
    best = None
    for m in NAME.finditer(sentence):
        name = m.group(1)
        if FILE_NAME.search(name) or start < m.end() and m.start() < end:
            continue
        distance = start - m.end() if m.end() <= start else m.start() - end
        if best is None or distance < best[0]:
            best = (distance, name)
    return best[1] if best else None


def lines_with(lines, name):
    """Les numéros (à partir de 1) des lignes où le nom paraît comme mot entier."""
    word = re.compile(rf"(?<![\w$]){re.escape(name)}(?![\w$])")
    return [n for n, line in enumerate(lines, 1) if word.search(line)]


def read_cited(target):
    """Les lignes d'un fichier cité, par le chemin résolu qu'`admitted` a contrôlé : la seule lecture d'un
    chemin tiré d'un texte."""
    lines = target.read_text(encoding="utf-8", errors="replace").split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    return lines


def resolved(lines, name):
    """Le nom cherché et ses lignes : le nom entier, ou, absent du fichier, le dernier membre d'un nom
    qualifié (`Type.membre` → `membre`)."""
    found = lines_with(lines, name)
    if not found and "." in name.strip("."):
        name = name.strip(".").rsplit(".", 1)[1]
        found = lines_with(lines, name)
    return name, found


# Les déclarations lues de chaque fichier cité pendant un passage (--fix, ou un renvoi qui serait « décalé »),
# par (chemin, lignes lues) : un fichier n'est lu qu'une fois, quel que soit le nombre de ses renvois et de
# noms de leurs phrases.
DECLARATIONS = {}


def declarations_of(target, lines):
    """(les déclarations de premier niveau du fichier cité, None) lues comme `scripts/show.py --decl`, ou
    (None, la raison de ne pas s'y fier)."""
    key = (str(target), hash("\n".join(lines)))
    if key in DECLARATIONS:
        return DECLARATIONS[key]
    # Chargé seulement pour --fix ou un renvoi qui serait « décalé » (il charge deplace.py), depuis le dossier de ce script même lancé par
    # `python3 -I`, qui ne l'ajoute pas au chemin des modules ; ajouté une fois.
    here = str(Path(__file__).resolve().parent)
    if here not in sys.path:
        sys.path.insert(0, here)
    suffix, warning, found = target.suffix.lower(), None, None
    try:
        import show

        if suffix in show.PY_SUFFIXES:
            decls, warning = show.py_declarations(lines)
        elif suffix in show.JS_SUFFIXES:
            decls = show.declarations(target, lines)
        else:
            found = (None, "fichier ni Python, ni JavaScript, ni TypeScript : pas de déclaration à lire")
    except Exception as err:  # un lecteur qui déraille laisse le renvoi, sans arrêter le passage
        found = (None, f"déclarations illisibles : {err}")
    if found is None:
        found = (None, "lecture des déclarations incertaine (le fichier ne se lit pas en Python)") if warning \
            else (decls, None)
    DECLARATIONS[key] = found
    return found


def declaration_line(target, lines, name):
    """(la ligne du mot-clé de la déclaration de premier niveau `name` du fichier cité, None) quand il la
    déclare une seule fois au premier niveau (lecture de `scripts/show.py --decl`), sinon (None, la raison
    de ne pas corriger)."""
    decls, why = declarations_of(target, lines)
    if decls is None:
        return None, why
    mine = [d[2] for d in decls if d[0] == name]
    if not mine:
        return None, f"{name} n'est pas une déclaration de premier niveau"
    if len(mine) > 1:
        return None, f"{name} est déclaré {len(mine)} fois au premier niveau"
    if [d for d in decls if d[0] == name][0][4]:
        return None, f"{name} est peut-être coupé dans un gabarit (lecture par lignes)"
    return mine[0], None


def inside_declaration(target, lines, name, first, last):
    """Vrai quand la plage citée (`first` à `last`) tient tout entière entre la première et la dernière ligne
    de la déclaration de premier niveau `name` du fichier cité, lue comme `scripts/show.py --decl` : un
    renvoi vers le corps d'une fonction, loin de son mot-clé. Faux pour un nom qualifié (`Type.membre`), un
    nom déclaré zéro ou plusieurs fois au premier niveau, une déclaration peut-être coupée, ou un fichier
    dont les déclarations ne se lisent pas (sa lecture incertaine comprise) : la règle des 3 lignes reste."""
    if "." in name.strip("."):
        return False
    decls, _ = declarations_of(target, lines)
    mine = [d for d in decls or [] if d[0] == name]
    if len(mine) != 1 or mine[0][4]:
        return False
    low, high = min(first, last), max(first, last)
    return mine[0][1] <= low and high <= mine[0][3]


def fix_line(target, lines, name, sentence, start, end):
    """(la ligne où --fix récrit un renvoi « décalé » qui va de `start` à `end` dans `sentence`, None), ou
    (None, la raison de le laisser) : le nom qu'a choisi `name_near` doit être, tel qu'écrit, une
    déclaration de premier niveau unique du fichier cité (un nom qualifié réduit à son dernier membre, qui
    désigne un membre, ne l'est pas), et aucun autre nom de la phrase ne doit en être une aussi (l'auteur
    visait peut-être celui-là)."""
    short = resolved(lines, name)[0]
    if short != name:
        return None, f"nom qualifié : {name} n'est pas une déclaration de premier niveau"
    line, why = declaration_line(target, lines, name)
    if not line:
        return None, why
    # Les autres renvois de la phrase : un nom plus proche de l'un d'eux que de celui-ci est le sien.
    others = [(r.start(), r.end()) for r in REF.finditer(sentence)
              if not r.group(1).startswith("//") and (r.start(), r.end()) != (start, end)]

    def gap(m, a, b):
        return a - m.end() if m.end() <= a else m.start() - b

    for m in NAME.finditer(sentence):
        other = m.group(1)
        if other == name or FILE_NAME.search(other) or start < m.end() and m.start() < end:
            continue
        if any(gap(m, a, b) < gap(m, start, end) for a, b in others):
            continue
        if declaration_line(target, lines, other)[0]:
            return None, f"la phrase nomme aussi {other}, déclaré dans le fichier cité : le renvoi visait peut-être lui"
    return line, None


def judge(path, lines, first, last, name):
    """Le sort d'un renvoi ouvrable : None s'il est juste, sinon le texte de son défaut. Un nom qualifié
    absent du fichier se cherche par son dernier membre."""
    low, high = min(first, last), max(first, last)
    if high > len(lines) or low < 1:
        return f"hors fichier ({path} a {len(lines)} lignes)"
    if name is None:
        return None
    name, found = resolved(lines, name)
    if any(low - WINDOW <= n <= high + WINDOW for n in found):
        return None
    if found:
        near = min(found, key=lambda n: abs(n - low))
        return f"décalé : {name} est ligne {near}"
    return f"absent : {name} n'est pas dans {path}"


def paragraphs(text):
    """Les paragraphes d'un texte (lignes non vides qui se suivent, une ligne de `BLOCK_START` en commençant
    un autre, un titre restant seul, les blocs de code entre « ``` » ou « ~~~ » sautés comme des lignes
    vides) : (numéro de leur première ligne, leur texte, lignes jointes par « \\n »)."""
    out, block, start, fence = [], [], None, None
    for n, line in enumerate(text.split("\n"), 1):
        mark = line.lstrip()[:3]
        if fence or mark in FENCE:
            fence = None if fence == mark else (fence or mark)
            line = ""
        if block and (not line.strip() or BLOCK_START.match(line) or block[-1].lstrip().startswith("#")):
            out.append((start, "\n".join(block)))
            block = []
        if line.strip():
            if not block:
                start = n
            block.append(line)
    if block:
        out.append((start, "\n".join(block)))
    return out


def bare_name(path, root, known, root_names):
    """Pour un chemin cité sans « / » ni « \\ » que git ne suit pas tel quel (un nom nu, « model.ts ») :
    (l'unique chemin suivi dont le dernier segment est exactement ce nom, None), ou (None, le constat
    « chemin incomplet … ») quand aucun ou plusieurs chemins suivis le portent. None pour tout autre chemin,
    jugé comme aujourd'hui par `admitted` : un chemin qui porte un « / », un chemin suivi, un chemin
    qu'`admitted` refuse pour une autre raison (absolu, « .. »), ou un nom de la racine du dépôt qui n'est
    pas suivi (un `.env` ignoré par git), comparé en chaîne exacte à `root_names` (les noms de la racine, lus
    une fois) : aucun chemin n'est bâti depuis le texte relu. Rien n'est ouvert ici : seul `known` est lu,
    et le chemin rendu passe ensuite par `admitted` comme tout autre."""
    if "/" in path or "\\" in path or admitted(path, root, known)[1] != "non suivi par git":
        return None
    # Un hôte et son port (`proxy.local:3128`, `example.com:8080`) a la forme d'un nom nu : seul un nom qui
    # finit par une extension de fichier connue (`FILE_NAME`) est résolu, les autres restent refusés.
    if not FILE_NAME.search(path) or path in root_names:
        return None
    found = sorted(p for p in known if p.rsplit("/", 1)[-1] == path)
    if len(found) == 1:
        return found[0], None
    if not found:
        return None, "chemin incomplet : aucun fichier suivi ne porte ce nom ; écris le chemin depuis la racine du dépôt"
    shown = ", ".join(found[:5]) + (f" et {len(found) - 5} autre(s)" if len(found) > 5 else "")
    return None, f"chemin incomplet : {len(found)} fichiers suivis portent ce nom ({shown}) ; écris le chemin entier"


def check_text(text, label, root, known, cache, fixes=None, resolved=None):
    """Les constats d'un texte : (faux, refusés, relus), chaque constat « <label>:<n> : `<renvoi>` : … ».
    Un nom nu (`bare_name`) est relu contre l'unique chemin suivi qui le porte, son constat suivi de « (nom nu
    résolu en <chemin>) », et `resolved` (une liste) reçoit une ligne qui le dit ; sinon c'est un renvoi faux,
    « chemin incomplet ». `cache` garde, par chemin cité, ce qu'`admitted` en a dit, les lignes lues et le
    chemin résolu, et, sous la clé (« nom nu », <nom>), ce que `bare_name` en a dit. Avec
    `fixes` (une liste, pour --fix), chaque renvoi « décalé » y ajoute sa correction : (constat, None,
    [(début, fin, chiffres)…] : la place dans `text` des chiffres de chaque numéro et leur nouvelle valeur)
    quand son nom est une déclaration de premier niveau unique du fichier cité, sa plage gardant sa
    longueur ; sinon (constat, raison de le laisser, [])."""
    wrong, skipped, seen = [], [], 0
    # La place de chaque ligne dans le texte : un paragraphe garde ses lignes telles quelles.
    line_at = [0]
    for line in text.split("\n"):
        line_at.append(line_at[-1] + len(line) + 1)
    for start, block in paragraphs(text):
        offset = 0
        for sentence in SENTENCE_END.split(block):
            at = block.index(sentence, offset)
            offset = at + len(sentence)
            for m in REF.finditer(sentence):
                path, first = m.group(1), int(m.group(2))
                if not is_file_ref(path):
                    continue
                seen += 1
                last = int(m.group(3)) if m.group(3) else first
                n = start + block.count("\n", 0, at + m.start())
                where = f"{label}:{n} : `{m.group(0)}`"
                # Un nom nu (« model.ts ») : relu contre l'unique chemin suivi qui porte ce nom, sinon « chemin
                # incomplet ». Sa résolution se garde à part dans `cache`, sous une clé qui n'est pas un chemin :
                # `cited_lines` (noms et recherches cités) ne la voit jamais, et garde son refus d'aujourd'hui.
                bare_key = ("nom nu", path)
                if bare_key not in cache:
                    if ("racine",) not in cache:
                        try:
                            cache[("racine",)] = set(os.listdir(root))
                        except OSError:
                            cache[("racine",)] = set()
                    cache[bare_key] = bare_name(path, root, known, cache[("racine",)])
                bare = cache[bare_key]
                if bare and bare[1]:
                    wrong.append(f"{where} : {bare[1]}")
                    if fixes is not None:
                        fixes.append((wrong[-1], None, []))
                    continue
                note = ""
                if bare:
                    path, note = bare[0], f" (nom nu résolu en {bare[0]})"
                    if resolved is not None:
                        resolved.append(f"{where} : nom nu résolu en {path} ; écris le chemin entier")
                if path not in cache:
                    target, reason = admitted(path, root, known)
                    lines = None
                    if target:
                        try:
                            lines = read_cited(target)
                        except OSError as err:
                            reason = f"illisible : {err.strerror or err}"
                    cache[path] = (reason, lines, target)
                reason, lines, target = cache[path]
                if reason:
                    skipped.append(f"{where} : refusé, non lu ({reason})")
                    continue
                name = name_near(sentence, m.start(), m.end())
                said = judge(path, lines, first, last, name)
                if said and said.startswith("décalé") and inside_declaration(target, lines, name, first, last):
                    said = None
                if not said:
                    continue
                wrong.append(f"{where} : {said}{note}")
                if fixes is None:
                    continue
                if not said.startswith("décalé"):
                    fixes.append((wrong[-1], None, []))
                    continue
                # Un nom nu résolu n'est jamais réécrit, ni son numéro : le fichier n'est choisi que par son nom.
                if note:
                    fixes.append((wrong[-1], "nom nu : écris le chemin entier, puis relance", []))
                    continue
                line, why = fix_line(target, lines, name, sentence, m.start(), m.end())
                shift = line - first if line else 0
                if line and not 1 <= last + shift <= len(lines):
                    line, why = None, f"la plage décalée sortirait du fichier ({len(lines)} lignes)"
                if not line:
                    fixes.append((wrong[-1], why, []))
                    continue
                base = line_at[start - 1] + at
                edits = [(base + m.start(2), base + m.end(2), str(first + shift))]
                if m.group(3):
                    edits.append((base + m.start(3), base + m.end(3), str(last + shift)))
                fixes.append((wrong[-1], None, edits))
    return wrong, skipped, seen


def quoted_after(block, at):
    """La phrase entre guillemets français qui suit directement la position `at` après deux-points (les
    guillemets imbriqués gardés entiers), et la position de son guillemet fermant ; None sans elle ou
    quand elle ne se ferme pas dans le paragraphe."""
    opening = QUOTE_START.match(block, at)
    return closed_quote(block, opening.end()) if opening else None


def closed_quote(block, start):
    """La phrase qui commence à `start`, juste après un guillemet ouvrant, jusqu'à son guillemet fermant (les
    guillemets imbriqués gardés entiers), et la position de celui-ci ; None quand elle ne se ferme pas."""
    depth = 1
    for k in range(start, len(block)):
        depth += {"«": 1, "»": -1}.get(block[k], 0)
        if depth == 0:
            return block[start:k], k
    return None


def flat(text):
    """Le texte, chaque suite de blancs (retours à la ligne compris) réduite à une espace."""
    return " ".join(text.split())


def series_of(text, number):
    """Le texte de la série `number` d'un fichier de décisions, de son titre « ## Série <n> » au titre
    « ## Série » suivant ou à la fin du fichier (ses sous-titres de niveau 2 compris) ; None quand le
    fichier ne la titre pas (la première, s'il la titre deux fois)."""
    for m in SERIES_TITLE.finditer(text):
        if int(m.group(1)) == number:
            end = SERIES_TITLE.search(text, m.end())
            return text[m.start():end.start() if end else len(text)]
    return None


def judge_citation(path, text, cited_id, number, quote):
    """Le sort d'une citation de décision ouvrable : None si l'id ou la série sont dans le fichier, et la
    phrase citée mot pour mot (blancs réduits) dans la série citée ou, pour un id, dans le fichier ;
    sinon le texte de son défaut."""
    scope = text
    if number is not None:
        scope = series_of(text, number)
        if scope is None:
            return f"absent : série {number} n'est pas dans {path}"
    elif not re.search(rf"(?<![\w-]){re.escape(cited_id)}(?![\w-])", text):
        return f"absent : {cited_id} n'est pas dans {path}"
    if quote is not None and flat(quote) not in flat(scope):
        where = f"la série {number} de {path}" if number is not None else path
        return f"citation absente : « {flat(quote)[:80]} » n'est pas dans {where}"
    return None


def decisions_file(path, root, known, cache, read):
    """(la raison de ne pas lire le fichier de décisions cité, son texte) : `cache` le garde par chemin cité.
    Admis, il se lit sur le disque sous `root` par le chemin résolu qu'`admitted` a contrôlé, ou, avec
    `read` (le hook : le contenu de l'index), par `read(<chemin cité>)`."""
    if path not in cache:
        target, reason = admitted(path, root, known)
        body = None
        if target and read is not None:
            body = read(path)
            reason = None if body is not None else "absent de l'index"
        elif target:
            try:
                body = "\n".join(read_cited(target))
            except OSError as err:
                reason = f"illisible : {err.strerror or err}"
        cache[path] = (reason, body)
    return cache[path]


def list_goes_on(block, at):
    """Vrai quand la liste d'un bloc continue après la puce `block` : aucune ligne qui suit celle de la
    position `at` (la fin de sa dernière phrase citée) ne commence hors retrait (ce serait une ligne qui
    n'est pas une puce, collée à elle)."""
    return all(line[:1].isspace() for line in block[at:].split("\n")[1:] if line)


def block_item(block, start, label, heading, source, unparsed, wrong, skipped):
    """Juge la puce `block` (première ligne `start`) de la liste du bloc `heading` (ligne de l'en-tête,
    chemin cité) : chaque phrase citée qui suit « - Série <n>[, <suite>] : », et celles qui la suivent
    (« « … » ; « … » »), doit être dans la série <n> ; une puce d'une autre forme est dite dans `unparsed`.
    `source` : (racine, fichiers suivis, cache, lecteur de l'index) de `decisions_file`. Rend (le nombre de
    phrases relues, vrai quand la liste continue après la puce, la place où finit sa suite : une citation
    ordinaire avant elle, « - Série 5, reprise de Q3 de `…` : « … » », n'est pas jugée une seconde fois)."""
    head_line, path = heading
    # Une puce qui commence par une citation de son propre fichier, suivie de sa phrase (« - Série 5 de
    # `…/DECISIONS.md` : « … » »), est une citation ordinaire, que `CITATION` relit contre ce fichier pour sa
    # première phrase ; ses phrases suivantes se jugent ici contre le même fichier. Une citation plus loin
    # dans la suite (« - Série 4 (cf. Q2 de `…`) : « … » ») ne compte pas.
    own = CITATION.match(block, BULLET.match(block).end())
    if own and QUOTE_START.match(block, own.end()):
        quotes, cut = quotes_from(block, quoted_after(block, own.end()))
        own_path, own_id = own.group("path"), own.group("id")
        own_number = int(own.group("serie")) if own.group("serie") else None
        if cut and unparsed is not None:
            unparsed.append(f"{label}:{start} : « {flat(block)[:80]} » : non relue (une phrase citée ne se ferme pas)")
        reason, body = decisions_file(own_path, *source)
        for quote, end in quotes[1:]:
            last = start + block.count("\n", 0, end)
            where = f"{label}:{start} : « {flat(own.group(0))} »"
            key = (flat(own.group(0)), flat(quote))
            if reason:
                skipped.append((start, last, f"{where} : refusé, non lu ({reason})", key))
                continue
            said = judge_citation(own_path, body, own_id, own_number, quote)
            if said:
                wrong.append((start, last, f"{where} : {said}", key))
        return len(quotes[1:]), list_goes_on(block, quotes[-1][1]) if quotes else True, 0
    item = BLOCK_ITEM.match(block)
    quotes, cut = quotes_from(block, quoted_after(block, item.end()) if item else None)
    if not quotes or cut:
        if unparsed is not None:
            why = "une phrase citée ne se ferme pas" if cut else "pas de la forme « - Série <n> : « … » »"
            unparsed.append(f"{label}:{start} : « {flat(block)[:80]} » du bloc de `{path}` : non relue ({why})")
    if not quotes:
        # Une paraphrase peut couler sur une ligne sans retrait : la liste continue après elle.
        return 0, True, item.end() if item else 0
    number = int(item.group("serie"))
    where = f"{label}:{start} : « Série {number} » du bloc de `{path}`"
    reason, body = decisions_file(path, *source)
    for quote, end in quotes:
        last = start + block.count("\n", 0, end)
        key = (f"bloc : série {number} de `{path}`", flat(quote))
        if reason:
            skipped.append((head_line, last, f"{where} : refusé, non lu ({reason})", key))
            continue
        said = judge_citation(path, body, None, number, quote)
        if said:
            wrong.append((head_line, last, f"{where} : {said}", key))
    return len(quotes), list_goes_on(block, quotes[-1][1]), item.end()


def quotes_from(block, found):
    """Les phrases citées d'une puce à partir de la première, `found` ((phrase, place de son guillemet
    fermant), ou None), et celles qui la suivent (« « … » ; « … » »), puis vrai quand une phrase suivante
    s'ouvre sans se fermer."""
    quotes, cut = [], False
    while found:
        quotes.append(found)
        following = NEXT_QUOTE.match(block, found[1] + 1)
        found = closed_quote(block, following.end()) if following else None
        cut = bool(following) and found is None
    return quotes, cut


def check_citations(text, label, root, known, cache, read=None, unparsed=None):
    """Les citations de décisions d'un texte : (fausses, refusées, relues), chaque constat un quadruplet
    (première ligne, dernière ligne, « <label>:<n> : « <citation> » : … », clé), la dernière ligne étant
    celle de la fin de la phrase citée quand il y en a une, la clé la citation et sa phrase citée entière,
    blancs réduits (le hook y reconnaît une citation que `HEAD` portait déjà). Deux formes : « <id> de
    `<chemin>` » ou « série <n> de `<chemin>` » dans une phrase, et chaque puce « - Série <n>[, <suite>] :
    « … » » de la liste qui suit un en-tête « Décisions, mot pour mot (`<chemin>`) : » en fin de paragraphe,
    jusqu'au premier paragraphe qui n'est pas une puce, à un bloc de code en colonne 0, ou après une puce
    relue suivie d'une ligne collée sans retrait (`block_item`, `list_goes_on`) ; chaque phrase citée d'une
    puce relue (« « … » ; « … » ») est un constat à part, qui va de la ligne de l'en-tête (son chemin) à la
    fin de cette phrase, et sa clé porte ce chemin. Une puce qui commence par une citation de son propre
    fichier (« - Série 5 de `<chemin>` : « … » ») se juge contre ce fichier, chacune de ses phrases ; une
    citation dans la suite d'une puce du bloc (« - Série 5, reprise de Q3 de `<chemin>` : « … » ») n'est pas
    jugée une seconde fois. Une puce de la
    liste d'une autre forme, ou dont une phrase ne se ferme pas, n'est pas relue (ou pas en entier) : avec
    `unparsed` (une liste), elle y est dite avec sa ligne, sans échec. `cache` garde, par
    fichier de décisions cité, ce qu'`admitted` en a dit et son texte (`decisions_file`) ; le fichier cité
    ne se lit jamais par une commande qui reçoive son chemin. Dans un worktree, une série écrite au clone
    principal après le départ de la branche y est absente."""
    wrong, skipped, seen = [], [], 0
    heading = None  # (ligne de l'en-tête, chemin cité) du bloc ouvert
    lines, previous_end = text.split("\n"), 0
    for start, block in paragraphs(text):
        # Un bloc de code en colonne 0 entre deux paragraphes clôt la liste (`paragraphs` le saute comme des
        # lignes vides) ; un bloc en retrait fait partie d'une puce.
        if heading and any(line[:3] in FENCE for line in lines[previous_end:start - 1]):
            heading = None
        previous_end = start + block.count("\n")
        suite_end = 0
        if heading and BULLET.match(block):
            read_here, still_open, suite_end = block_item(block, start, label, heading,
                                                          (root, known, cache, read), unparsed, wrong, skipped)
            seen += read_here
            heading = heading if still_open else None
        else:
            heading = None
        for m in CITATION.finditer(block):
            # Une citation dans la suite d'une puce du bloc : sa phrase est celle de la puce, déjà jugée.
            if m.start() < suite_end:
                continue
            seen += 1
            path, cited_id = m.group("path"), m.group("id")
            number = int(m.group("serie")) if m.group("serie") else None
            found = quoted_after(block, m.end())
            quote, end = found if found else (None, m.end())
            first = start + block.count("\n", 0, m.start())
            last = start + block.count("\n", 0, end)
            where = f"{label}:{first} : « {flat(m.group(0))} »"
            reason, body = decisions_file(path, root, known, cache, read)
            key = (flat(m.group(0)), None if quote is None else flat(quote))
            if reason:
                skipped.append((first, last, f"{where} : refusé, non lu ({reason})", key))
                continue
            said = judge_citation(path, body, cited_id, number, quote)
            if said:
                wrong.append((first, last, f"{where} : {said}", key))
        head = BLOCK_HEAD.search(block)
        if head:
            heading = (start + block.count("\n", 0, head.start()), head.group("path"))
    return wrong, skipped, seen


def cited_lines(path, root, known, cache, read=None):
    """(la raison de ne pas lire le fichier cité, ses lignes) : `cache` le garde par chemin cité, dans la forme
    de celui des renvois (raison, lignes, chemin résolu). Admis, il se lit sur le disque par le chemin résolu
    qu'`admitted` a contrôlé, ou, avec `read` (le hook : le contenu de l'index), par `read(<chemin cité>)`."""
    if path not in cache:
        target, reason = admitted(path, root, known)
        lines = None
        if target and read is not None:
            body = read(path)
            reason = None if body is not None else "absent de l'index"
            lines = None if body is None else body.split("\n")
            if lines and lines[-1] == "":
                lines.pop()
        elif target:
            try:
                lines = read_cited(target)
            except OSError as err:
                reason = f"illisible : {err.strerror or err}"
        cache[path] = (reason, lines, target)
    return cache[path][:2]


def is_file_ref(path):
    """Vrai si le chemin d'un renvoi `chemin:ligne` vise un fichier : l'hôte d'une adresse (`//hôte:8080`) n'en
    est pas un."""
    return not path.startswith("//")


def is_read_pair(path, known):
    """Vrai si le second terme d'une paire « `nom` (`chemin`) » se relit : il a l'air d'un chemin (un `/` ou une
    extension de fichier, ou il est dans `known`, les fichiers suivis), sans « :<ligne> » (la forme d'un renvoi)
    et sans être l'hôte d'une adresse ; `objet.champ` n'en est pas un."""
    return not (LINE_SUFFIX.search(path) or not PATH_SHAPED.fullmatch(path) or path.startswith("//")
                or "/" not in path and not FILE_NAME.search(path) and path not in known)


def has_reference(text, known=frozenset()):
    """Vrai si un paragraphe du texte (`paragraphs` : blocs de code sautés) porte un renvoi `chemin:ligne` ou
    une paire « `nom` (`chemin`) » que ce script relit (`is_file_ref`, `is_read_pair`, comme `check_text` et
    `check_names`), sans rien ouvrir ni juger s'il est juste. Lu par `scripts/decision.py`."""
    return any(any(is_file_ref(m.group(1)) for m in REF.finditer(block))
               or any(is_read_pair(m.group("path"), known) for m in NAME_PAIR.finditer(block))
               for _, block in paragraphs(text))


def check_names(text, label, root, known, cache):
    """Les paires « `nom` (`chemin`) » d'un texte : (absentes, non lues, relues). Seul un second terme qui a
    l'air d'un chemin (un `/` ou une extension de fichier, sans « :<ligne> », la forme d'un renvoi) se relit ; il passe
    par `admitted` (refusé : non lu, sans échec), puis le nom doit paraître en mot entier dans le fichier (un
    nom qualifié, sinon par son dernier membre, comme pour un renvoi), sinon « absent »."""
    wrong, skipped, seen = [], [], 0
    for start, block in paragraphs(text):
        for m in NAME_PAIR.finditer(block):
            name, path = m.group("name"), m.group("path")
            if not is_read_pair(path, known):
                continue
            seen += 1
            where = f"{label}:{start + block.count(chr(10), 0, m.start())} : « {m.group(0)} »"
            reason, lines = cited_lines(path, root, known, cache)
            if reason:
                skipped.append(f"{where} : non lu ({reason})")
            elif not resolved(lines, name)[1]:
                wrong.append(f"{where} : absent : {name} n'est pas dans {path}")
    return wrong, skipped, seen


def search_expression(mode, pattern):
    """(l'expression Python du motif de `grep`, None), lu jeton par jeton dans une liste de formes admises, ou
    (None, la raison de ne pas le relire) au premier jeton hors de la liste. Admis, dans les deux modes : un
    signe ordinaire, `.`, une classe entre crochets (sans barre oblique inverse, `[` ni `[:`), une barre
    oblique inverse suivie d'un signe de ponctuation (ce signe), l'alternative et les groupes (en mode simple,
    `\\|` et `\\(` `\\)`, ses `|`, `(`, `)`, `+`, `?`, `{`, `}` étant des signes ordinaires ; en mode étendu,
    `|`, `(` et `)`), `^` en tête et `$` en fin (en mode étendu, partout). Jamais de répétition (`*`, `+`,
    `?`, `{` en mode étendu ; `*`, `\\+`, `\\?`, `\\{` en mode simple) : sans elle, le temps d'une
    expression ne dépend que du nombre de ses chemins (les alternatives de ses groupes multipliées), borné
    à `SEARCH_PATHS_MAX`. Une barre oblique inverse suivie d'un signe hors de `SEARCH_ESCAPED_BASIC` (ou
    `SEARCH_ESCAPED_E`) : une lettre, un chiffre (`\\d`, `\\b`, une référence arrière), `\\<` ou `\\>`, que
    `grep` et Python lisent autrement, est refusée aussi, comme un `^` ou un `$` du mode simple hors de tête
    ou de fin."""
    extended, out, k = mode == "-E", [], 0
    # Une pile de groupes ouverts : [chemins des alternatives finies, chemins de l'alternative en cours].
    stack = [[0, 1]]

    def group_open():
        stack.append([0, 1])
        out.append("(?:")

    def alternative():
        stack[-1][0] += stack[-1][1]
        stack[-1][1] = 1
        out.append("|")

    while k < len(pattern):
        char, following = pattern[k], pattern[k + 1:k + 2]
        if char == "\\":
            if not following:
                return None, "motif qui finit par une barre oblique inverse", 0
            if not extended and following in "+?{}":
                return None, "répétition (ce script ne relit que les motifs sans répétition)", 0
            if following not in (SEARCH_ESCAPED_E if extended else SEARCH_ESCAPED_BASIC):
                return None, f"« \\{following} », que grep et Python lisent autrement", 0
            if not extended and following == "|":
                alternative()
            elif not extended and following == "(":
                group_open()
            elif not extended and following == ")":
                if len(stack) == 1:
                    return None, "groupe fermé sans être ouvert", 0
                done, current = stack.pop()
                stack[-1][1] *= done + current
                out.append(")")
            else:
                out.append(re.escape(following))
            k += 2
            continue
        if char == "[":
            first = k + 1 + (following == "^")
            first += pattern[first:first + 1] == "]"
            close = pattern.find("]", first)
            body = pattern[k:close + 1]
            if close < 0 or "\\" in body or "[" in body[1:]:
                return None, "classe entre crochets que ce script ne lit pas", 0
            out.append(body)
            k = close + 1
            continue
        if char == "*" or extended and char in "+?{":
            return None, "répétition (ce script ne relit que les motifs sans répétition)", 0
        if extended and char == "|":
            alternative()
        elif extended and char == "(":
            group_open()
        elif extended and char == ")":
            if len(stack) == 1:
                return None, "groupe fermé sans être ouvert", 0
            done, current = stack.pop()
            stack[-1][1] *= done + current
            out.append(")")
        elif char == "." or char == "^" and (extended or k == 0) or char == "$" and (extended or k == len(pattern) - 1):
            out.append(char)
        elif char in "^$":
            # En mode simple, un `^` hors de tête ou un `$` hors de fin : ancre ou signe selon le grep.
            return None, f"« {char} » hors de tête ou de fin, que les grep lisent autrement", 0
        else:
            out.append(re.escape(char))
        if stack[-1][1] > SEARCH_PATHS_MAX:
            return None, f"motif de plus de {SEARCH_PATHS_MAX} chemins", 0
        k += 1
    if len(stack) != 1:
        return None, "groupe ouvert sans être fermé", 0
    if stack[0][0] + stack[0][1] > SEARCH_PATHS_MAX:
        return None, f"motif de plus de {SEARCH_PATHS_MAX} chemins", 0
    return "".join(out), None, stack[0][0] + stack[0][1]


def search_matcher(mode, pattern):
    """(la fonction qui dit si une ligne porte le motif, lu comme `grep` le lirait (`-F` littéral, `-E` étendu,
    sinon simple), None, ses chemins), ou (None, la raison de ne pas le relire, 0) : `search_expression` en
    donne les formes admises ; un motif littéral compte 0 chemin (sa recherche ne revient jamais en arrière)."""
    if len(pattern) > SEARCH_PATTERN_MAX:
        return None, f"motif de plus de {SEARCH_PATTERN_MAX} signes", 0
    if mode == "-F":
        return (lambda line: pattern in line), None, 0
    expression, why, paths = search_expression(mode, pattern)
    if expression is None:
        return None, why, 0
    try:
        compiled = re.compile(expression)
    except re.error as err:
        return None, f"motif illisible : {err}", 0
    return (lambda line: compiled.search(line) is not None), None, paths


def parse_search(cmd):
    """(mode, motif, fichiers) d'une commande `grep -c [-E|-F] "<motif>" <fichiers>` lue sans shell, ou (None,
    la raison de ne pas la relire). Une commande qui porte une substitution (`$nom`, `${`, `$(`), un `\\$` ou une
    barre oblique inverse en fin de ligne, que le shell et `shlex` liraient autrement entre guillemets doubles,
    n'est pas relue ; un `$` suivi d'un blanc, d'un guillemet ou de la fin (`"pass$"`) reste un `$`. Une
    commande coupée sur plusieurs lignes n'est pas relue non plus : le retour à la ligne d'un motif cité
    n'est pas dans le motif que `grep` reçoit."""
    if re.search(r"\\\$|\$(?![\s\"']|$)", cmd) or "\n" in cmd:
        return None, "commande que le shell lirait autrement ($ suivi d'un signe, ou coupée sur plusieurs lignes)"
    try:
        words = shlex.split(cmd)
    except ValueError:
        return None, "commande illisible"
    options = []
    while len(words) > 1 and words[1] in SEARCH_OPTIONS:
        options.append(words.pop(1))
    if words[:1] != ["grep"] or "-c" not in options or len(set(options)) != len(options) \
            or {"-E", "-F"} <= set(options) or len(words) < 3:
        return None, "pas de la forme grep -c [-E|-F] \"<motif>\" <fichiers>"
    pattern, files = words[1], words[2:]
    if pattern.startswith("-"):
        return None, "option que ce script ne lit pas"
    if any(SEARCH_UNSAFE.search(name) for name in files):
        return None, "fichier nommé par un joker, un tube, une option ou une substitution"
    mode = "-E" if "-E" in options else "-F" if "-F" in options else None
    return (mode, pattern, files), None


def recount(lines, matches, deadline):
    """Le nombre de lignes qui portent le motif, ou None passé l'heure `deadline`, regardée à chaque ligne et à
    la fin (le travail d'une ligne est borné d'avance par `SEARCH_WORK_MAX`)."""
    found = 0
    for line in lines:
        if time.monotonic() > deadline:
            return None
        found += matches(line)
    return None if time.monotonic() > deadline else found


def search_segments(block):
    """Les morceaux d'un paragraphe qui citent des recherches : (place de leur début, texte), de chaque ligne
    « Recherche : » ou « Tests qui lisent la fonction : » à la suivante ou à la fin du paragraphe."""
    starts, at = [], 0
    for line in block.split("\n"):
        if SEARCH_LINE.match(line):
            starts.append(at)
        at += len(line) + 1
    return [(a, block[a:b]) for a, b in zip(starts, starts[1:] + [len(block)])]


def file_too_big(target, lines):
    """Vrai quand le fichier cité dépasse `SEARCH_FILE_MAX` octets : la taille sur le disque du chemin résolu
    qu'`admitted` a contrôlé, lue avant le fichier, ou, sans lui, ses lignes lues (dans l'index) comptées en
    octets."""
    if lines is None:
        try:
            return target.stat().st_size > SEARCH_FILE_MAX
        except OSError:
            return False
    return sum(len(line.encode("utf-8")) + 1 for line in lines) > SEARCH_FILE_MAX


def search_key(match):
    """Ce qui fait une recherche citée, d'un `SEARCH` trouvé : sa commande et ses comptes écrits, blancs
    réduits (le hook y reconnaît une recherche que `HEAD` portait déjà, même si sa ligne change autour)."""
    return flat(match.group("cmd")), flat(match.group("counts"))


def search_keys(text):
    """Les recherches citées d'un texte (`search_key` de chacune, avec leur nombre), sans rien recompter."""
    found = Counter()
    for _, block in paragraphs(text or ""):
        for _, segment in search_segments(block):
            found.update(search_key(m) for m in SEARCH.finditer(segment))
    return found


def check_searches(text, label, root, known, cache, read=None, dated=True):
    """Les recherches citées d'un texte : (fausses, non relues, relues), chaque constat (première ligne,
    dernière ligne, texte), de la ligne de la commande à celle de son compte écrit. Chaque `grep -c [-E|-F]
    "<motif>" <fichiers>` suivi de « — <n> » (un compte par fichier) d'une ligne « Recherche : » ou « Tests qui
    lisent la fonction : » (jusqu'à la suivante ou à la fin de son paragraphe) est recompté par le script
    lui-même, sans lancer aucune commande : chaque fichier passe par `admitted` et se lit comme un renvoi (dans
    l'index, avec `read`). Une autre forme, un motif hors des formes admises (`search_expression`), un fichier
    trop gros ou un recompte trop long sont « non relue », sans échec. `dated` (lancement à la main) dit un
    compte différent « à relancer, le fichier a peut-être changé depuis » ; sans lui (le hook, contre
    l'index), c'est un « compte faux »."""
    wrong, skipped, seen = [], [], 0
    for start, block in paragraphs(text):
        for at, segment in search_segments(block):
            for m in SEARCH.finditer(segment):
                first = start + block.count("\n", 0, at + m.start())
                last = start + block.count("\n", 0, at + m.end())
                where = f"{label}:{first} : `{flat(m.group('cmd'))}`"
                written = [int(c) for c in re.findall(r"\d+", m.group("counts"))]
                parsed, why = parse_search(m.group("cmd"))
                if parsed and len(written) != len(parsed[2]):
                    parsed, why = None, f"{len(written)} compte(s) écrit(s) pour {len(parsed[2])} fichier(s)"
                matches, paths = None, 0
                if parsed:
                    matches, why, paths = search_matcher(parsed[0], parsed[1])
                if not matches:
                    skipped.append((first, last, f"{where} : non relue ({why})"))
                    continue
                deadline, said = time.monotonic() + SEARCH_SECONDS, []
                for path, count in zip(parsed[2], written):
                    target, reason = admitted(path, root, known)
                    if not reason and read is None and file_too_big(target, None):
                        reason = f"fichier de plus de {SEARCH_FILE_MAX} octets"
                    lines = None
                    if not reason:
                        reason, lines = cited_lines(path, root, known, cache, read)
                    if not reason and file_too_big(target, lines):
                        reason = f"fichier de plus de {SEARCH_FILE_MAX} octets"
                    # Le travail d'avance : les chemins du motif à chaque place de la plus longue ligne.
                    if not reason and paths * max(map(len, lines), default=0) > SEARCH_WORK_MAX:
                        reason = f"recompte de plus de {SEARCH_WORK_MAX} essais (chemins du motif par longueur de ligne)"
                    found = None if reason else recount(lines, matches, deadline)
                    if found is None:
                        said, why = None, reason or f"recompte de plus de {SEARCH_SECONDS:g} s"
                        break
                    if found != count:
                        said.append(f"{path} : " + (f"compte différent : écrit {count}, lu {found} ; à relancer, le "
                                                    "fichier a peut-être changé depuis" if dated else
                                                    f"compte faux : écrit {count}, lu {found}"))
                if said is None:
                    skipped.append((first, last, f"{where} : non relue ({why})"))
                    continue
                seen += 1
                wrong += [(first, last, f"{where} : {s}", search_key(m)) for s in said]
    return wrong, skipped, seen


def main(argv=None, root=None):
    args = sys.argv[1:] if argv is None else argv
    if not args or any(a in ("-h", "--help") for a in args):
        print(__doc__.strip())
        return 0 if args else 2
    fix, trial = "--fix" in args, "--essai" in args
    args = [a for a in args if a not in ("--fix", "--essai")]
    if trial and not fix or not args or any(a.startswith("--") for a in args):
        print("Usage : python3 scripts/renvois.py [--fix [--essai]] <fichier>...")
        return 2
    root = Path(root or REPO)
    known = tracked(root)
    if known is None:
        return 2
    wrong, skipped, seen, unread, cache = [], [], 0, [], {}
    # Les citations de décisions, comptées à part ; leur cache garde le texte entier des fichiers cités.
    cited_wrong, cited_skipped, cited_seen, cited_cache, cited_unparsed = [], [], 0, {}, []
    # Les noms cités avec leur fichier et les recherches citées, comptés à part.
    names_wrong, names_skipped, names_seen = [], [], 0
    search_wrong, search_skipped, search_seen, search_failed = [], [], 0, 0
    # Avec --fix : ce qui est corrigé (ou le serait, avec --essai), ce qui est laissé, les fichiers non écrits.
    fixed, left, unwritten = [], [], []
    # Les noms nus résolus : une ligne d'information chacun, hors des comptes.
    resolved = []
    for name in args:
        try:
            # Lu en octets puis décodé : les fins de ligne restent telles quelles, et --fix réécrit le reste
            # du fichier à l'octet près.
            raw = Path(name).read_bytes()
            text = raw.decode("utf-8")
        except (OSError, UnicodeDecodeError) as err:
            unread.append(f"ÉCHEC : {name} illisible : {err}")
            continue
        # Un retour chariot seul (fins de ligne d'un vieux Mac) est une fin de ligne, comme à la lecture en
        # texte : le texte se relit alors normalisé, et --fix n'y écrit rien (ses places seraient fausses).
        lone_cr = re.search(r"\r(?!\n)", text) is not None
        if lone_cr:
            text = text.replace("\r\n", "\n").replace("\r", "\n")
        fixes = [] if fix else None
        w, s, n = check_text(text, name, root, known, cache, fixes, resolved)
        skipped += s
        seen += n
        if fix:
            edits = [e for _, why, es in fixes if not why for e in es]
            done = [said for said, why, es in fixes if es]
            refusal = None if not edits else ("retour chariot seul en fin de ligne" if lone_cr else None) \
                or unwritable(Path(name), root, known) or (None if trial else write_fixes(Path(name), raw, text, edits))
            if refusal:
                unwritten.append(f"non écrit : {name} ({refusal})")
            else:
                verb = "corrigerait" if trial else "corrigé"
                fixed += [f"{verb} : {said} → {new}" for said, new in fix_targets(fixes)]
            w = [said for said in w if said not in done or trial or refusal]
            left += [f"laissé : {said}" + (f" ({why})" if why else "") for said, why, es in fixes
                     if not es or refusal]
        wrong += w
        w, s, n = check_citations(text, name, root, known, cited_cache, unparsed=cited_unparsed)
        cited_wrong += [said for _, _, said, _ in w]
        cited_skipped += [said for _, _, said, _ in s]
        cited_seen += n
        # Les noms cités avec leur fichier, et les recherches citées, sur le même cache que les renvois.
        w, s, n = check_names(text, name, root, known, cache)
        names_wrong, names_skipped, names_seen = names_wrong + w, names_skipped + s, names_seen + n
        w, s, n = check_searches(text, name, root, known, cache)
        search_wrong += [said for _, _, said, _ in w]
        search_failed += len({(first, key) for first, _, _, key in w})
        search_skipped += [said for _, _, said in s]
        search_seen += n
    shown = fixed + left + unwritten if fix else wrong
    for line in (shown + names_wrong + search_wrong + cited_wrong + resolved + skipped + names_skipped
                 + search_skipped + cited_skipped + cited_unparsed + unread):
        print(line)
    print(f"{len(wrong)} renvoi(s) faux, {len(skipped)} refusé(s) non lu(s), sur {seen} relu(s)")
    print(f"{len(names_wrong)} nom(s) absent(s), {len(names_skipped)} non lu(s), sur {names_seen} relu(s)")
    print(f"{search_failed} recherche(s) au compte différent, {len(search_skipped)} non relue(s), "
          f"sur {search_seen} relue(s)")
    # Une famille dont rien n'a été vérifié (aucun relu, ou tous refusés) : son « 0 faux » ne vérifie rien.
    for family, total, refused in (("renvois", seen, len(skipped)), ("noms", names_seen, len(names_skipped)),
                                   ("recherches", search_seen, 0)):
        if total == refused:
            print(f"{family} : aucun relu")
    if fix:
        print(f"{len(fixed)} renvoi(s) {'à corriger (essai, rien écrit)' if trial else 'corrigé(s)'}, "
              f"{len(left)} laissé(s), {len(unwritten)} fichier(s) non écrit(s)")
    print(f"{len(cited_wrong)} citation(s) de décisions fausse(s), {len(cited_skipped)} refusée(s) non lue(s), "
          f"sur {cited_seen} relue(s)")
    if cited_unparsed:
        print(f"{len(cited_unparsed)} ligne(s) du bloc des décisions non relue(s)")
    # Rien de vérifié (aucune citation, ou toutes refusées) : un « 0 fausse » ne passe pas pour une vérification.
    if cited_seen == len(cited_skipped):
        print("aucune citation relue : le compte des citations de décisions ne vérifie rien")
    return 2 if unread else 1 if wrong or cited_wrong or names_wrong or search_wrong else 0


def fix_targets(fixes):
    """(constat, renvoi corrigé) de chaque correction : le numéro (ou la plage) qu'elle écrit."""
    return [(said, "-".join(new for _, _, new in es)) for said, why, es in fixes if es]


def unwritable(path, root, known):
    """La raison de ne jamais écrire le fichier nommé `path` (un lien symbolique, un fichier hors du dépôt
    ou non suivi par git, un chemin qui passe par un dossier lien symbolique sous la racine), ou None :
    jugée aussi par `--essai`, qui n'annonce que ce que `--fix` écrirait."""
    if path.is_symlink():
        return "lien symbolique"
    try:
        rel = path.resolve().relative_to(root.resolve()).as_posix()
    except ValueError:
        return "hors du dépôt"
    if rel not in known:
        return "non suivi par git"
    # Aucun dossier du chemin tel que nommé n'est un lien symbolique sous la racine du dépôt (un lien au-dessus
    # d'elle, `/tmp` vers `/private/tmp` par exemple, ne compte pas) : remonter ses dossiers jusqu'à la racine.
    top, folder = root.resolve(), Path(os.path.abspath(path)).parent
    while folder.resolve() != top and folder.parent != folder:
        if folder.is_symlink():
            return "chemin qui passe par un lien symbolique"
        folder = folder.parent
    return None


def write_fixes(path, raw, text, edits):
    """Écrit dans le fichier nommé `path`, qu'`unwritable` a admis, le texte `text` (lu de `raw`) aux
    chiffres remplacés par `edits` ([(début, fin, chiffres)…]), rien d'autre ; None une fois écrit, sinon
    la raison de ne pas l'écrire : changé depuis sa lecture (relu juste avant l'écriture), ou écriture
    ratée. L'écriture passe par un fichier voisin qui le remplace : ratée, elle laisse le fichier d'avant."""
    for start, end, new in sorted(edits, reverse=True):
        if not text[start:end].isdigit():
            return "numéro introuvable à sa place"
        text = text[:start] + new + text[end:]
    try:
        if path.read_bytes() != raw:
            return "changé pendant le passage"
        # Un fichier voisin neuf, créé seul (jamais un fichier existant), puis mis à la place du fichier nommé.
        handle, name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".renvois")
        tmp = Path(name)
        try:
            with os.fdopen(handle, "wb") as out:
                out.write(text.encode("utf-8"))
            shutil.copymode(path, tmp)
            os.replace(tmp, path)
        finally:
            if tmp.exists():
                tmp.unlink()
    except OSError as err:
        return f"écriture ratée : {err.strerror or err}"
    return None


if __name__ == "__main__":
    sys.exit(main())
