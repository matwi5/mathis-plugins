#!/usr/bin/env python3
"""Affiche une plage d'un fichier, à partir de la première ligne qui contient un motif ; ou chaque
occurrence du motif, avec un extrait borné ; ou une déclaration de premier niveau entière ; ou chaque
emploi d'un nom, avec la déclaration qui l'englobe.

    python3 scripts/show.py <fichier> <motif> [+N]
    python3 scripts/show.py --liste <fichier> <motif>
    python3 scripts/show.py --decl <fichier> <nom>
    python3 scripts/show.py --appelants <fichier> <nom>
    python3 scripts/show.py --phrase <fichier> <motif>

Le motif est un texte littéral (ni expression régulière, ni joker) : la plage commence à la première
ligne qui le contient et compte N lignes de plus (30 sans `+N`), chacune précédée de son numéro et
d'une tabulation, comme l'outil Read. Les autres lignes qui le contiennent sont citées à la fin. Pour
lire une plage sans `grep -n` suivi d'un `sed -n` au numéro recopié, ni valeur calculée dans la
commande, que le garde-fou d'un worktree refuse. `-N` est refusé : seul `+N` passe. Un motif absent : rien n'est affiché, code 1, et le
message donne la ligne la plus proche du motif (son numéro et son texte, borné autour du passage
proche), pour corriger le motif sans relire le fichier.

`--liste` donne une ligne par occurrence du motif (plusieurs pour une ligne qui le porte plusieurs
fois) : son numéro, une tabulation, et un extrait de 100 caractères au plus de part et d'autre du
motif, « … » marquant une coupure. Pour chercher dans un fichier aux lignes de plusieurs milliers de
caractères (le README) sans `grep -n … | cut -c1-300`, qui coupe l'extrait avant le motif.

`--decl` affiche la déclaration de premier niveau qui porte ce nom (dans un fichier JavaScript ou
TypeScript, les mots-clés que reconnaît `DECL`
de `deplace.py`, que ce script importe : exportée ou non), numérotée comme Read, avec les lignes de
commentaire collées au-dessus d'elle (`/** */`, `//`), jusqu'à l'instruction de premier niveau suivante
(sans son commentaire de tête, ni les lignes vides ou de commentaire qui la précèdent). Pour lire une
fonction entière d'un gros module sans deviner un nombre de lignes. Une instruction de premier niveau
commence par un mot (ou `@`) en colonne 0, hors d'un littéral : le lecteur de `deplace.py` (son masque,
qui saute commentaires, chaînes, gabarits et expressions régulières) les trouve. Du JSX, il ne lit que
les balises fermantes et auto-fermantes (pas le texte entre deux balises : une apostrophe y ouvre une
chaîne) : sur un fichier qu'il ne lit pas sans littéral laissé ouvert (un `.tsx`, souvent), la
lecture se fait par lignes, toute ligne en colonne 0 qui commence par un mot ouvrant une instruction ;
une ligne d'un gabarit qui commence ainsi la couperait, et le message prévient quand la déclaration
affichée porte un nombre impair d'accents graves hors de ses lignes de commentaire. Un nom absent (le
message cite les noms déclarés les plus proches) ou déclaré plusieurs fois au premier niveau (le
message donne ses lignes) : rien n'est affiché, code 1.
Sur un fichier `.py`, `--decl` rend une fonction (`def`, `async def`) ou une classe (`class`) déclarée
en colonne 0, avec ses décorateurs et les lignes de commentaire `#` en colonne 0 collées au-dessus,
jusqu'à sa dernière ligne : la dernière qui n'est ni vide ni un commentaire `#` en colonne 0 avant
l'instruction de premier niveau suivante (et son commentaire de tête), jamais avant la fin de son
corps. Les instructions de premier niveau viennent de `ast` ; un fichier qui ne se lit pas en Python
(erreur de syntaxe) se lit par lignes, toute ligne en colonne 0 qui commence par un mot ou `@` en
ouvrant une, et le message prévient que la déclaration est peut-être coupée. Les noms proches d'un
nom absent sont pris parmi ses `def` et `class`. Les fichiers JavaScript et TypeScript se reconnaissent
à leur extension (`.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`, `.cts`), sans la casse, comme
`.py` ; une autre extension est refusée (code 2), le message renvoyant à la lecture d'une plage par
motif. Une marque d'ordre des octets en tête d'un `.py` ne l'empêche pas de se lire en Python, et un
octet nul le fait lire par lignes, comme une erreur de syntaxe.

`--appelants` donne chaque emploi du nom dans ce fichier, hors de sa propre déclaration de premier niveau
(quand il en a une ici) : une ligne par ligne qui l'emploie, son numéro, une tabulation, « dans <nom> (ligne
<n>) », la déclaration de premier niveau qui l'englobe et la ligne de son mot-clé (« au premier niveau »
hors de toute déclaration : un import, par exemple), une tabulation, puis la ligne elle-même. Pour savoir
qui appelle une fonction, et depuis quelle déclaration, sans boucle écrite à la main. Les déclarations
sont celles de `--decl`, et un emploi est le nom entier (ni `launchCards` pour `launchCard`) : dans un
fichier JavaScript ou TypeScript, lu dans le masque de `deplace.py` (ni commentaire, ni chaîne, ni texte
d'un gabarit, mais ses `${…}`), sinon (un littéral laissé ouvert) dans les lignes qui ne sont pas de
commentaire ; dans un fichier `.py`, un nom (`Name`), un attribut (`.nom`, à la ligne qui le porte) ou un nom importé (ou son alias) de l'arbre syntaxique, sinon
(erreur de syntaxe) dans les lignes qui ne commencent pas par `#`. Seul ce fichier est lu : les appelants
d'un autre module se cherchent dans ce module. Un nom sans emploi le dit, en code 0.

`--phrase` donne, pour chaque occurrence du motif littéral, la phrase entière qui le porte : son numéro de
ligne, une tabulation, puis la phrase, du début de la ligne ou de la fin de la phrase d'avant jusqu'au
point, point d'interrogation, point d'exclamation ou point-virgule suivi d'un blanc qui la finit, ou la fin
de la ligne ; une phrase qui porte le motif plusieurs fois ne se donne qu'une fois. Un signe dans un texte
entre accents graves ou dans une citation entre guillemets français (« … »), un point d'un nombre (`0.91.0`, sans blanc après) ou un point suivi d'un blanc puis
d'une minuscule (une abréviation : « cf. la », « p. ex. »), ne finit pas la phrase. Une phrase de plus
de 2 000 signes est coupée autour du motif, « … » marquant la coupure, et la ligne finit par « (phrase
coupée : <n> signes) ». Pour lire une phrase d'une ligne de plusieurs milliers de signes (le README) sans
`sed -n <ligne>p … | grep -o` à fenêtre. Un motif absent le dit, en code 0.
Sans dépendance hors de la bibliothèque standard.
"""

import ast
import difflib
import re
import sys
from pathlib import Path

# `deplace.py`, à côté de ce script, donne l'expression d'une déclaration de premier niveau et son
# lecteur : importés par `--decl` et `--appelants` d'un fichier JavaScript ou TypeScript seulement (`declarations`,
# `uses`), pour que la plage, `--liste` et les
# messages que `patch.py` importe d'ici marchent même quand `deplace.py` ne se charge pas ; chemin ajouté
# à la main (un lancement par `python3 -I` n'ajoute pas le dossier du script).
sys.path.insert(0, str(Path(__file__).resolve().parent))

DEFAULT_AFTER = 30
# Les formes de la commande, lues dans la docstring, dans son ordre : la plage, `--liste`, `--decl`, `--appelants`,
# puis `--phrase`.
USAGE = [line.strip() for line in __doc__.splitlines() if line.strip().startswith("python3 scripts/")]
# Les caractères gardés de part et d'autre du motif dans un extrait de `--liste`.
AROUND = 100
# Les caractères comparés au plus d'un texte cherché, pour la ligne la plus proche, et les caractères
# du texte de cette ligne gardés de part et d'autre du passage proche, dans le message.
NEAR_NEEDLE = 200
NEAR_SHOWN = 80
# Une instruction de premier niveau, à la lecture par lignes : une ligne qui commence en colonne 0 par
# un mot (ou `@`), la règle de `Module.statements` (deplace.py) sans le masque.
STATEMENT = re.compile(r"[A-Za-z_$@]")
# Le groupe de `DECL` (deplace.py) qui porte le nom déclaré.
DECL_NAME = 4
COMMENT = ("//", "/*", "*")
# Les extensions que lisent `--decl` et `--appelants` : JavaScript et TypeScript par le lecteur de deplace.py, Python par `ast`.
JS_SUFFIXES = {".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"}
PY_SUFFIXES = {".py"}
# La marque d'ordre des octets qu'un éditeur Windows met en tête d'un fichier UTF-8.
BOM = chr(0xFEFF)
# Une fonction ou une classe Python, à la lecture par lignes ; le groupe 1 porte son nom.
PY_DECL = re.compile(r"(?:async\s+def|def|class)\s+([A-Za-z_]\w*)")
# Les numéros de ligne cités au plus dans un message (« lignes 3, 8, … »), le compte restant entier.
SHOWN_LINES = 10


def line_list(numbers):
    """Les numéros de ligne d'un message, séparés par des virgules, les SHOWN_LINES premiers seulement,
    « … » marquant la suite (un texte court peut paraître des milliers de fois)."""
    shown = ", ".join(map(str, numbers[:SHOWN_LINES]))
    return shown + (", …" if len(numbers) > SHOWN_LINES else "")


def read_lines(path):
    """Les lignes du fichier, coupées au seul `\\n` comme les compte l'outil Read (`splitlines`
    couperait aussi à U+2028), sans leur `\\r` ni la ligne vide qui suit une fin de ligne finale."""
    text = Path(path).read_text(encoding="utf-8", errors="replace")
    lines = [line.rstrip("\r") for line in text.split("\n")]
    if lines and lines[-1] == "":
        lines.pop()
    return lines


def nearest(lines, needle):
    """La ligne la plus proche du texte cherché, (numéro, extrait), ou None (fichier ou texte vide).

    Le texte cherché est sa première ligne non vide, sans ses blancs de bord, bornée à NEAR_NEEDLE
    caractères : un motif de show.py, ou l'ancien texte de patch.py, est souvent un fragment de ligne.
    Chaque ligne se compare par une fenêtre de la longueur du texte (plus une marge), centrée sur leur
    plus longue sous-chaîne commune : le score est la part du texte retrouvée dans la fenêtre, puis le
    ratio de difflib, puis l'ordre ; une longue ligne n'est donc ni avantagée ni pénalisée par sa
    longueur. L'extrait garde NEAR_SHOWN caractères de part et d'autre de la fenêtre."""
    first = next((part.strip() for part in needle.split("\n") if part.strip()), "")[:NEAR_NEEDLE]
    if not first:
        return None
    size, slack = len(first), max(4, len(first) // 4)
    best = None
    for n, line in enumerate(lines, 1):
        if not line.strip():
            continue
        match = difflib.SequenceMatcher(None, first, line, autojunk=False).find_longest_match(0, size, 0, len(line))
        if match.size == 0:
            continue
        start = max(0, match.b - match.a - slack)
        end = min(len(line), match.b - match.a + size + slack)
        window = difflib.SequenceMatcher(None, first, line[start:end], autojunk=False)
        found = sum(block.size for block in window.get_matching_blocks())
        score = (found / size, window.ratio())
        if best is None or score > best[0]:
            best = (score, n, start, end)
    if best is None:
        return None
    _, n, start, end = best
    line = lines[n - 1]
    a, b = max(0, start - NEAR_SHOWN), min(len(line), end + NEAR_SHOWN)
    return n, ("…" if a else "") + line[a:b] + ("…" if b < len(line) else "")


def nearest_text(lines, needle):
    """La fin d'un message d'absence : « ; ligne la plus proche : <n> : <texte> », ou rien."""
    near = nearest(lines, needle)
    return f" ; ligne la plus proche : {near[0]} : {near[1]}" if near else ""


def show(path, motif, after=DEFAULT_AFTER):
    """Les lignes à afficher (numéro, texte), et les numéros des autres lignes qui contiennent le motif ;
    ValueError si le motif est absent, avec la ligne la plus proche."""
    lines = read_lines(path)
    hits = [n for n, line in enumerate(lines, 1) if motif in line]
    if not hits:
        raise ValueError(f"{path} : motif absent : « {motif} »{nearest_text(lines, motif)}")
    start = hits[0]
    shown = [(n, lines[n - 1]) for n in range(start, min(len(lines), start + after) + 1)]
    return shown, hits[1:]


def occurrences(path, motif, around=AROUND):
    """Chaque occurrence du motif, dans l'ordre : (numéro de ligne, extrait), l'extrait borné à
    `around` caractères de part et d'autre du motif, « … » marquant une coupure ; ValueError si le
    motif est absent, avec la ligne la plus proche."""
    lines = read_lines(path)
    found = []
    for n, line in enumerate(lines, 1):
        at = line.find(motif)
        while at >= 0:
            start, end = max(0, at - around), min(len(line), at + len(motif) + around)
            found.append((n, ("…" if start else "") + line[start:end] + ("…" if end < len(line) else "")))
            at = line.find(motif, at + len(motif))
    if not found:
        raise ValueError(f"{path} : motif absent : « {motif} »{nearest_text(lines, motif)}")
    return found


# Les signes au plus d'une phrase de `--phrase` ; au-delà, elle est coupée autour du motif.
PHRASE_MAX = 2000
# Une fin de phrase possible : un point, point d'interrogation, point d'exclamation ou point-virgule suivi
# d'un blanc, ou de la fin de la ligne.
PHRASE_END = re.compile(r"[.?!;](?=\s|$)")


def phrase_ends(line):
    """Les positions des signes qui finissent une phrase de la ligne : ni dans un texte entre accents
    graves, ni dans une citation entre guillemets français (« … », imbriqués compris), ni un point suivi
    d'un blanc puis d'une minuscule (une abréviation)."""
    quoted, inside, depth, opened = set(), None, 0, None
    for k, char in enumerate(line):
        if char == "`":
            if inside is None:
                inside = k
            else:
                quoted.update(range(inside, k + 1))
                inside = None
        elif inside is None and char == "«":
            opened = k if depth == 0 else opened
            depth += 1
        elif inside is None and char == "»" and depth:
            depth -= 1
            if depth == 0:
                quoted.update(range(opened, k + 1))
    ends = []
    for m in PHRASE_END.finditer(line):
        k = m.start()
        rest = line[k + 1:].lstrip()
        if k in quoted or line[k] == "." and rest[:1].islower():
            continue
        ends.append(k)
    return ends


def phrases(path, motif, longest=PHRASE_MAX):
    """Chaque phrase qui porte le motif, dans l'ordre : (numéro de ligne, phrase), une phrase qui le porte
    plusieurs fois donnée une fois, une phrase de plus de `longest` signes coupée autour du motif."""
    found = []
    for n, line in enumerate(read_lines(path), 1):
        at, ends, seen = line.find(motif), None, set()
        while at >= 0:
            ends = phrase_ends(line) if ends is None else ends
            last = at + len(motif) - 1
            start = max([k + 1 for k in ends if k < at] or [0])
            end = min([k + 1 for k in ends if k >= last] or [len(line)])
            while start < at and line[start].isspace():
                start += 1
            if (start, end) not in seen:
                seen.add((start, end))
                text = line[start:end]
                if len(text) > longest:
                    keep = max(0, (longest - len(motif)) // 2)
                    a, b = max(start, at - keep), min(end, at + len(motif) + keep)
                    text = (("…" if a > start else "") + line[a:b] + ("…" if b < end else "")
                            + f" (phrase coupée : {end - start} signes)")
                found.append((n, text))
            at = line.find(motif, at + len(motif))
    return found


def declarations(path, lines):
    """Les déclarations de premier niveau : [(nom, première ligne, ligne du mot-clé, dernière ligne,
    peut-être coupée)], numérotées depuis 1. Les débuts d'instruction viennent du masque de deplace.py
    quand il lit le fichier sans littéral laissé ouvert, sinon de la lecture par lignes (voir la
    docstring). La première ligne est celle du commentaire collé au-dessus (lignes contiguës qui
    commencent par `//`, `/*` ou `*`) ; la dernière, la dernière ligne qui n'est ni vide ni de
    commentaire avant le commentaire de tête de l'instruction suivante. « Peut-être coupée » : à la
    lecture par lignes, la déclaration porte un nombre impair d'accents graves hors de ses lignes de
    commentaire (un gabarit dont une ligne commence en colonne 0 par un mot)."""
    from deplace import DECL, Module

    module = Module(Path(path), "\n".join(lines) + "\n")
    is_masked = module.unclosed == 0
    starts = module.statements if is_masked else [k for k, line in enumerate(lines) if STATEMENT.match(line)]

    def is_comment(k):
        # Lu par le masque : une ligne non vide que le masque blanchit est un commentaire (`  * facteur`, une
        # suite d'expression, reste du code ; une expression régulière seule sur sa ligne, blanchie elle aussi,
        # en est exclue) ; lu par lignes, celle qui commence par `//`, `/*` ou `*`.
        if is_masked:
            raw = lines[k].lstrip()
            is_regex = raw.startswith("/") and not raw.startswith(("//", "/*"))
            return bool(raw) and not module.mlines[k].strip() and not is_regex
        return lines[k].lstrip().startswith(COMMENT)

    def head(k):
        while k > 0 and lines[k - 1].strip() and is_comment(k - 1):
            k -= 1
        return k

    found = []
    for at, s in enumerate(starts):
        m = DECL.match(lines[s])
        if not m:
            continue
        following = head(starts[at + 1]) if at + 1 < len(starts) else len(lines)
        end = max(k for k in range(s, max(following, s + 1))
                  if k == s or (lines[k].strip() and not is_comment(k)))
        ticks = sum(lines[k].count("`") - lines[k].count("\\`") for k in range(s, end + 1)
                    if not is_comment(k))
        found.append((m.group(DECL_NAME), head(s) + 1, s + 1, end + 1, not is_masked and ticks % 2 == 1))
    return found


def py_declarations(lines):
    """Les fonctions (`def`, `async def`) et classes de premier niveau d'un fichier Python, sous la forme
    de `declarations`, et l'avertissement à afficher (ou None). Les débuts d'instruction de premier niveau
    viennent de `ast` (décorateurs compris, chaînes sur plusieurs lignes sautées) ; un fichier qui ne se
    lit pas en Python se lit par lignes (toute ligne en colonne 0 qui commence par un mot ou `@`), avec un
    avertissement. La première ligne d'une déclaration est celle des lignes `#` en colonne 0 collées
    au-dessus d'elle (ou de son premier décorateur) ; la dernière, la dernière ligne qui n'est ni vide ni
    un commentaire `#` en colonne 0 avant le commentaire de tête de l'instruction suivante, et jamais
    avant la fin de son corps selon `ast` (une chaîne qui finit sur une ligne vide ou en `#`)."""
    warning = None
    # Le texte donné à `ast`, ligne pour ligne celui de `lines` (un `\r` seul y est déjà une fin de ligne :
    # `read_text` lit en fins de ligne universelles, comme `ast`), sans la marque d'ordre des octets de tête,
    # que `ast` refuse dans un texte ; les numéros de ligne restent ceux de `read_lines`.
    source = "\n".join(lines) + "\n"
    try:
        body = ast.parse(source.removeprefix(BOM)).body
        # (première ligne, ligne du mot-clé, nœud), numérotées depuis 0.
        statements = [(min([node.lineno] + [d.lineno for d in getattr(node, "decorator_list", [])]) - 1,
                       node.lineno - 1, node) for node in body]
    except (SyntaxError, ValueError) as err:  # ValueError : un octet nul, avant Python 3.12
        where = f"erreur de syntaxe ligne {err.lineno}" if isinstance(err, SyntaxError) else str(err)
        warning = (f"le fichier ne se lit pas en Python ({where}) : lu par lignes, "
                   f"la déclaration est peut-être coupée dans une chaîne sur plusieurs lignes")
        # Une suite de décorateurs (lignes en `@`) fait une seule instruction avec la ligne qui la suit.
        statements, first = [], None
        for k, line in enumerate(lines):
            if STATEMENT.match(line):
                first = k if first is None else first
                if not line.startswith("@"):
                    statements.append((first, k, None))
                    first = None

    def is_comment(k):
        return lines[k].removeprefix(BOM).startswith("#")

    def head(k, floor):
        # Jamais au-dessus de la fin de l'instruction d'avant : une ligne en `#` qui ferme sa chaîne lui reste.
        while k > floor and is_comment(k - 1):
            k -= 1
        return k

    # La première ligne après chaque instruction, selon `ast` (0 à la lecture par lignes) : le plancher du
    # commentaire de tête de l'instruction qui la suit.
    floors = [0] + [node.end_lineno if node is not None else 0 for _, _, node in statements]
    found = []
    for at, (s, keyword, node) in enumerate(statements):
        if node is not None:
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                continue
            name = node.name
        else:
            m = PY_DECL.match(lines[keyword])
            if not m:
                continue
            name = m.group(1)
        following = head(statements[at + 1][0], floors[at + 1]) if at + 1 < len(statements) else len(lines)
        end = max(k for k in range(s, max(following, s + 1)) if k == s or (lines[k].strip() and not is_comment(k)))
        if node is not None:
            end = max(end, node.end_lineno - 1)
        found.append((name, head(s, floors[at]) + 1, keyword + 1, end + 1, False))
    return found, warning


def declaration(path, name):
    """Les lignes (numéro, texte) de la déclaration de premier niveau `name`, et l'avertissement à afficher
    (ou None) ; ValueError si elle est absente (avec les noms déclarés les plus proches) ou déclarée
    plusieurs fois au premier niveau."""
    lines = read_lines(path)
    if Path(path).suffix.lower() in PY_SUFFIXES:
        decls, warning = py_declarations(lines)
    else:
        decls, warning = declarations(path, lines), None
    mine = [d for d in decls if d[0] == name]
    if not mine:
        close = difflib.get_close_matches(name, sorted({d[0] for d in decls}), n=3, cutoff=0.6)
        hint = f" ; noms proches : {', '.join(close)}" if close else ""
        raise ValueError(f"{path} : aucune déclaration de premier niveau « {name} »{hint}")
    if len(mine) > 1:
        raise ValueError(f"{path} : « {name} » est déclaré {len(mine)} fois au premier niveau, "
                         f"lignes {line_list([d[2] for d in mine])}")
    _, first, _, last, is_cut = mine[0]
    shown = [(n, lines[n - 1]) for n in range(first, last + 1)]
    if is_cut:
        warning = (f"« {name} » porte un nombre impair d'accents graves, et ce fichier se lit par lignes (un "
                   f"littéral que le lecteur ne sait pas fermer) : la déclaration est peut-être coupée à la "
                   f"ligne {last}, dans un gabarit")
    return shown, warning


def decl(argv):
    """`--decl <fichier> <nom>` : la déclaration entière, numérotée comme Read."""
    if len(argv) != 2 or argv[1] == "":
        print(USAGE[2], file=sys.stderr)
        return 2
    path, name = argv
    if not Path(path).is_file():
        print(f"ÉCHEC : fichier introuvable : {path}", file=sys.stderr)
        return 1
    if Path(path).suffix.lower() not in JS_SUFFIXES | PY_SUFFIXES:
        print(f"ÉCHEC : --decl lit les fichiers JavaScript, TypeScript et Python "
              f"({', '.join(sorted(JS_SUFFIXES) + sorted(PY_SUFFIXES))}), pas « {Path(path).suffix or 'sans extension'} » : lire une plage par "
              f'python3 scripts/show.py {path} "<motif>" +N', file=sys.stderr)
        return 2
    try:
        shown, warning = declaration(path, name)
    except ValueError as err:
        print(f"ÉCHEC : {err}", file=sys.stderr)
        return 1
    for n, line in shown:
        print(f"{n}\t{line}")
    if warning:
        print(f"ATTENTION : {warning}", file=sys.stderr)
    return 0


def uses(path, lines, name):
    """Les numéros (depuis 1) des lignes qui emploient `name` en entier, hors commentaires et chaînes
    (voir la docstring : masque de deplace.py ou arbre syntaxique, sinon lecture par lignes)."""
    word = re.compile(rf"(?<![\w$]){re.escape(name)}(?![\w$])")
    if Path(path).suffix.lower() in PY_SUFFIXES:
        try:
            tree = ast.parse("\n".join(lines).removeprefix(BOM) + "\n")
        except (SyntaxError, ValueError):
            return [n for n, line in enumerate(lines, 1) if not line.lstrip().startswith("#") and word.search(line)]
        found = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Name) and node.id == name:
                found.add(node.lineno)
            elif isinstance(node, ast.Attribute) and node.attr == name:
                # Le nom d'un attribut est à la fin de l'expression, peut-être sur une ligne de suite.
                found.add(node.end_lineno)
            elif isinstance(node, (ast.Import, ast.ImportFrom)):
                # `from x import nom`, `import nom`, `import x as nom` : le nom lié, son alias ; `import a.b` ne lie
                # que `a`, `from x import a.b` n'existe pas.
                for alias in node.names:
                    bound = alias.asname or (alias.name if isinstance(node, ast.ImportFrom) else alias.name.split(".")[0])
                    if bound == name:
                        # La ligne de l'alias (Python 3.10 et plus), sinon celle de l'import.
                        found.add(getattr(alias, "lineno", node.lineno))
        return sorted(found)
    from deplace import Module

    module = Module(Path(path), "\n".join(lines) + "\n")
    if module.unclosed == 0:
        return [k + 1 for k in range(len(lines)) if word.search(module.mlines[k])]
    return [n for n, line in enumerate(lines, 1) if not line.lstrip().startswith(COMMENT) and word.search(line)]


def callers(path, name):
    """Chaque emploi de `name` hors de sa propre déclaration de premier niveau : [(ligne, déclaration
    englobante ou None, ligne de son mot-clé ou None, texte de la ligne)]."""
    lines = read_lines(path)
    if Path(path).suffix.lower() in PY_SUFFIXES:
        decls, _ = py_declarations(lines)
    else:
        decls = declarations(path, lines)
    own = [(first, last) for decl_name, first, _, last, _ in decls if decl_name == name]
    found = []
    for n in uses(path, lines, name):
        if any(first <= n <= last for first, last in own):
            continue
        around = next(((d[0], d[2]) for d in decls if d[1] <= n <= d[3]), (None, None))
        found.append((n, around[0], around[1], lines[n - 1]))
    return found


def appelants(argv):
    """`--appelants <fichier> <nom>` : chaque emploi du nom et la déclaration qui l'englobe."""
    if len(argv) != 2 or argv[1] == "":
        print(USAGE[3], file=sys.stderr)
        return 2
    path, name = argv
    if not Path(path).is_file():
        print(f"ÉCHEC : fichier introuvable : {path}", file=sys.stderr)
        return 1
    if Path(path).suffix.lower() not in JS_SUFFIXES | PY_SUFFIXES:
        print(f"ÉCHEC : --appelants lit les fichiers JavaScript, TypeScript et Python "
              f"({', '.join(sorted(JS_SUFFIXES) + sorted(PY_SUFFIXES))}), pas « {Path(path).suffix or 'sans extension'} » : chercher par "
              f'python3 scripts/show.py --liste {path} "<motif>"', file=sys.stderr)
        return 2
    found = callers(path, name)
    if not found:
        print(f"aucun emploi de « {name} » dans {path} hors de sa propre déclaration")
        return 0
    for n, around, at, line in found:
        where = f"dans {around} (ligne {at})" if around is not None else "au premier niveau"
        print(f"{n}\t{where}\t{line}")
    return 0


def liste(argv):
    """`--liste <fichier> <motif>` : une ligne par occurrence, son numéro et son extrait."""
    if len(argv) != 2 or argv[1] == "":
        print(USAGE[1], file=sys.stderr)
        return 2
    path, motif = argv
    if not Path(path).is_file():
        print(f"ÉCHEC : fichier introuvable : {path}", file=sys.stderr)
        return 1
    try:
        found = occurrences(path, motif)
    except ValueError as err:
        print(f"ÉCHEC : {err}", file=sys.stderr)
        return 1
    for n, extract in found:
        print(f"{n}\t{extract}")
    return 0


def phrase(argv):
    """`--phrase <fichier> <motif>` : la phrase entière de chaque occurrence, avec son numéro de ligne."""
    if len(argv) != 2 or argv[1] == "":
        print(USAGE[4], file=sys.stderr)
        return 2
    path, motif = argv
    if not Path(path).is_file():
        print(f"ÉCHEC : fichier introuvable : {path}", file=sys.stderr)
        return 1
    found = phrases(path, motif)
    if not found:
        print(f"aucune phrase ne porte « {motif} » dans {path}{nearest_text(read_lines(path), motif)}")
        return 0
    for n, text in found:
        print(f"{n}\t{text}")
    return 0


def main(argv):
    if argv[:1] == ["--liste"]:
        return liste(argv[1:])
    if argv[:1] == ["--phrase"]:
        return phrase(argv[1:])
    if argv[:1] == ["--decl"]:
        return decl(argv[1:])
    if argv[:1] == ["--appelants"]:
        return appelants(argv[1:])
    after = DEFAULT_AFTER
    if len(argv) == 3 and argv[2].startswith("+") and argv[2][1:].isdigit() and int(argv[2][1:]) > 0:
        after = int(argv[2][1:])
    elif len(argv) == 3 and argv[2].startswith("-") and argv[2][1:].isdigit() and int(argv[2][1:]) > 0:
        print(f"ÉCHEC : « {argv[2]} » refusé : seul +N est accepté (les N lignes qui suivent le motif, +{argv[2][1:]} ici)", file=sys.stderr)
        print(USAGE[0], file=sys.stderr)
        return 2
    elif len(argv) != 2:
        print(USAGE[0], file=sys.stderr)
        return 2
    path, motif = argv[0], argv[1]
    if motif == "":
        print("ÉCHEC : motif vide", file=sys.stderr)
        return 2
    if not Path(path).is_file():
        print(f"ÉCHEC : fichier introuvable : {path}", file=sys.stderr)
        return 1
    try:
        shown, others = show(path, motif, after)
    except ValueError as err:
        print(f"ÉCHEC : {err}", file=sys.stderr)
        return 1
    for n, line in shown:
        print(f"{n}\t{line}")
    if others:
        print(f"(motif aussi ligne{'s' if len(others) > 1 else ''} {', '.join(map(str, others))})")
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
    except Exception:
        pass
    sys.exit(main(sys.argv[1:]))
