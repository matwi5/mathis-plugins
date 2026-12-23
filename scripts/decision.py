#!/usr/bin/env python3
"""Ajoute une série à un fichier de décisions partagé (`travail/<sujet>/DECISIONS.md`) et ne commite qu'elle ;
crée ce fichier dans le clone principal quand il n'existe pas encore.

Le fichier de la série : sa première ligne est le titre, nu, sans « ## Série <n> — » et sans date (le script
pose les deux) ; puis le corps, lignes vides de bord retirées, sans ligne qui serait un titre de série. Par
exemple :

    Réponses du cadrage

    **Q1** : « oui, l'option 1 ».

Un fichier mal formé est refusé avant tout verrou et toute écriture, toutes ses erreurs dites en une fois. Une
série qui dit « aujourd'hui » (casse ignorée) hors bloc de code et hors ligne citée (« > »), sans aucun renvoi
au code que relit `renvois.py` (paire « `nom` (`chemin`) » ou renvoi `chemin:ligne`), est écrite et commitée comme les autres, puis un
avertissement nomme ses lignes et la forme attendue ; le code de sortie ne change pas.

    python3 scripts/decision.py <DECISIONS.md> <fichier de la série> -m <message>
    python3 scripts/decision.py <DECISIONS.md> <fichier de la série> -F <fichier du message>
    python3 scripts/decision.py <DECISIONS.md> <fichier de la série> -m <message> --index "<tickets ou sujets régis>"

`--index "<texte>"` ajoute aussi la ligne « - Série <n> — <titre> (<texte>) » à la fin de la liste de l'index
« Décisions en vigueur », avant la première série : sous le titre `## Décisions en vigueur` (après un éventuel
texte d'introduction ; la section va jusqu'au titre suivant) ou sous la ligne `**Décisions en vigueur**`
(index vide, sous la ligne en gras comme sous le titre sans introduction : la ligne va juste sous elle ou
lui), après le dernier élément « - … » de premier niveau de la liste (ses lignes de suite indentées et les
lignes vides entre deux éléments en font partie), dans le fichier de travail et dans le blob commité, sous le
même verrou et dans le même commit que la série ; aucun autre octet ne change. Il refuse avant toute écriture
un texte vide, de plus de 300 signes, sur plusieurs lignes ou qui porte un caractère non imprimable (code 2),
un fichier de travail ou un HEAD sans bloc d'index ou avec plusieurs, et un index dont la fin n'est pas sûre
(rien n'est deviné) : sous la ligne en gras, une première ligne qui n'est pas un élément « - … » ; sous le
titre, une introduction sans liste ou un contenu après la liste ; une ligne non indentée collée à la liste
qui n'en est pas un élément. Le script n'insère jamais de bloc dans un fichier qui existe : l'y ajouter s'il
manque au fichier de travail (par exemple le titre `## Décisions en vigueur` avant la première série), puis
le commiter d'abord dans le clone principal, le seul bloc indexé par un patch (`git apply --cached <patch>` :
le fichier peut porter les séries non commitées d'une autre discussion) et commité par l'index tel quel, sans
`-- <chemin>`, avec la marque « # index vérifié » que demande le hook du dépôt, puis relancer ; le message du
refus le dit, seulement avant l'écriture de la série (après, une relance l'écrirait deux fois). La relance
sans `--index` écrit la série comme avant. Un fichier que le script crée (étape 2 bis) porte ce bloc dès sa
création, sous le titre `## Décisions en vigueur`, entre le titre du fichier et la série 1 : avec `--index`,
la ligne de la série 1 y est, dans le même commit ; sans, sa liste est vide. Un HEAD qui avance pendant le
commit et n'a plus un tel index arrête en code 3 (étape 6). Une ligne périmée se retouche à la main : le
script n'en retire aucune.

Plusieurs discussions écrivent dans le même fichier de décisions : le numéro d'une série se prenait à
la main, et le commit devait isoler ses lignes des ajouts non commités d'une autre discussion. Le
script fait tout le geste, et ne rend la main qu'avec la série commitée, ou le dit :

1. il prend un verrou exclusif, `decisions.lock` dans le dossier git commun du dépôt (celui de tous ses
   worktrees) : un verrou du système (`flock`, `msvcrt.locking` sous Windows), que le système relâche
   à la mort du processus, ce qui reprend un verrou laissé par un lancement tué ; le pid de celui qui
   le tient y est écrit, pour le message. Un second lancement attend au plus 10 s (la variable
   d'environnement `DECISION_ATTENTE` change ce délai, en secondes), puis abandonne sans rien écrire ;
2. il refuse, sans rien écrire, un fichier de décisions d'un worktree lié (son dossier git n'est pas le
   dossier git commun : le worktree a son propre fichier et son propre HEAD, et une série y prendrait le
   numéro qu'une autre prend dans le clone principal), avant le verrou ; le dépôt se lit depuis le
   chemin du fichier, quel que soit le dossier courant, et le message donne le chemin du même fichier
   dans le clone principal, où les séries s'écrivent, et sa branche ; sans chemin à relancer quand la
   racine du clone principal est introuvable (dépôt nu, `--separate-git-dir`, sous-module), ou quand le
   worktree porte des numéros de série qu'il n'a pas (« les amener d'abord ») : une relance y reprendrait
   un numéro déjà pris. Quand le clone principal n'a ce fichier ni dans son arbre ni dans son HEAD, il
   le crée là (étape 2 bis), jamais dans le worktree. Il refuse aussi un index qui porte déjà quelque
   chose (il liste ces fichiers), une fusion, un rebase, un cherry-pick ou un revert en cours, un fichier
   présent mais pas suivi dans HEAD, ou suivi dans HEAD mais retiré de l'arbre, un lien symbolique, un
   chemin qui n'est pas un fichier de décisions d'un chantier (`DECISIONS_FILE` de `check.py`), un git
   plus ancien que 2.36 (sans `git hook run`), et un fichier de travail qui n'a plus toutes les séries
   de HEAD (lu pendant qu'un autre l'écrivait) ;
2 bis. la création : un fichier de décisions n'existe qu'à un seul endroit, le clone principal. Absent
   de son arbre et de son HEAD, lus sous le verrou (deux lancements avec le chemin du clone principal
   sur le même fichier absent : le premier le crée, le second y ajoute la série 2 ; lancé avec le chemin
   d'un worktree lié, le choix entre créer et renvoyer au clone principal se fait avant le verrou), il est
   créé quand rien d'autre dans le dépôt ne le porte, à la casse près (l'arbre, l'index ou le HEAD d'un
   worktree, une branche locale, même sans worktree, ou distante relevée, `refs/remotes` : sinon refus,
   « l'amener d'abord dans le clone principal » ; une lecture de git ratée refuse aussi), quand le sujet
   du chantier n'a que des lettres et des chiffres ASCII, `.`, `_` et `-` (`SUBJECT`, sans point final),
   sans chantier du même nom à la casse près, et quand le chemin ne
   passe par aucun lien symbolique qui mène dans le dépôt ou s'y trouve : le dossier `travail/<sujet>/` au
   besoin, puis le fichier, titré `# Décisions — <sujet>`, suivi du bloc d'index `## Décisions en vigueur`
   (sa liste vide, ou la ligne de la série 1 avec `--index`) et de la série 1, par un fichier voisin lié
   à son nom (`os.link`, qui n'écrase jamais un fichier posé entre-temps), commité comme à l'étape 5, sur
   un HEAD relu juste avant qui ne le suit toujours pas ; la sortie dit « créé » et donne son chemin. Une
   création ratée avant le commit (écriture impossible, hook en échec, interruption) retire le fichier,
   s'il porte encore les seuls octets écrits par ce lancement et que ni HEAD ni l'index ne le suivent, et
   les dossiers créés par ce lancement, s'ils sont vides (code 4) ; sinon elle le laisse et dit ce qui
   reste (code 3), et si un commit d'une autre discussion a pris la série 1 de ce lancement, qu'elle est
   commitée et qu'il ne faut pas relancer ;
3. il prend le premier numéro libre au moment d'écrire : le plus grand numéro de série (`SERIES_TITLE`
   de `check.py`) de l'arbre de travail et de HEAD, plus un ; les séries non commitées d'une autre
   discussion comptent donc ;
4. il ajoute la série à la fin du fichier, titrée `## Série <n> — <titre> (<jj/mm/aaaa>)`, après une
   ligne vide : le titre est la première ligne du fichier de la série, le corps ce qui suit (lignes
   vides de bord retirées). Le titre s'écrit sans date : le script pose la sienne, et refuse un titre qui
   finit par une date entre parenthèses (« (14/11/2026) »), avant tout verrou et toute écriture. Un titre
   vide, un corps vide, ou une ligne du corps qui serait un titre de série sont refusés. L'écriture passe par un fichier voisin, renommé sur l'ancien (pas de fichier
   tronqué) ; un fichier changé entre la lecture et le renommage (un Edit d'une autre discussion) fait
   recommencer la lecture, trois fois au plus ;
5. il commite son seul ajout, sans passer par l'index partagé, que d'autres discussions indexent
   pendant ce temps : un index privé, construit du commit HEAD lu sous le verrou, reçoit le blob de ce
   commit suivi de la série (`git hash-object`, `git update-index --add --cacheinfo`) ; le hook pre-commit
   tourne sur cet index (`git hook run pre-commit`, `GIT_INDEX_FILE`), puis l'arbre (`git write-tree`)
   doit ne changer que ce fichier, au blob de la série ; le commit (`git commit-tree -p <HEAD lu>`,
   avec le message donné par `-m` ou `-F`) est fait ;
6. il remplace HEAD et l'index partagé ensemble, comme `git commit` : il prend `index.lock` (le verrou
   de l'index de git, qui arrête les `git add` et les commits des autres pendant ce temps), vérifie
   que l'entrée du fichier porte encore le blob de HEAD, ou qu'il n'en a toujours pas pour une création
   (sinon une autre discussion l'a indexée pendant le hook : il s'arrête sans commiter), écrit l'index
   où le fichier vaut le blob commité, remplace
   HEAD s'il n'a pas bougé (`git update-ref HEAD <nouveau> <ancien>`), puis installe cet index. Un
   HEAD qui a bougé fait recommencer sur le nouveau, trois fois au plus, sauf si le nouveau porte déjà
   le numéro pris, ou, pour une création, s'il suit maintenant le fichier, ou, avec `--index`, s'il n'a plus
   un seul bloc d'index où poser la ligne (code 3). L'ajout non commité d'une autre discussion reste dans l'arbre, et ce
   qu'elle indexe hors de ce fichier reste dans l'index partagé ;
7. il rend « Série <n> : commit <hash> » sur la sortie, le hash étant celui qu'imprime `git commit-tree`
   (aussi quand le commit est fait avec un reste à vérifier, code 3), suivi pour une création de
   « (fichier créé : <chemin dans le clone principal>) ».

`git commit-tree` ne fait pas tout ce que fait `git commit` : seul le hook pre-commit tourne (le dépôt
n'en a pas d'autre), le commit n'est pas signé, et le message est pris tel quel, sans nettoyage ; le
journal de HEAD reçoit « commit: <sujet> ». Un hook en échec laisse la série écrite dans le fichier,
non commitée, et l'index partagé tel qu'avant : le message le dit (code 3). Jamais `git reset`,
`restore` ni `checkout`, qui effaceraient l'index ou l'arbre des autres. Les variables `GIT_*` de
l'environnement sont retirées des appels git (sous un hook, elles viseraient un autre index), et les
chemins des appels du script sont lus littéralement (`GIT_LITERAL_PATHSPECS`, pas pour le hook).
Codes : 0 série commitée, 1 refus sans rien écrire, 2 mauvais arguments, 3 à vérifier avant toute
relance, ce que dit le message : série écrite mais non commitée, commitée avec un reste à vérifier, ou
création défaite dont le fichier a été remplacé par un autre ; 4 création ratée et défaite (fichier
retiré, et les dossiers créés par ce lancement s'ils sont vides). Sans dépendance hors de la
bibliothèque standard.
"""

import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

try:
    import fcntl
except ImportError:  # Windows
    fcntl = None
    import msvcrt

# `check.py`, à côté de ce script, donne la forme d'un fichier de décisions et d'un titre de série :
# chemin ajouté à la main (un lancement par `python3 -I` n'ajoute pas le dossier du script).
sys.path.insert(0, str(Path(__file__).resolve().parent))
from check import DECISIONS_FILE, SERIES_TITLE  # noqa: E402
from renvois import has_reference, paragraphs  # noqa: E402

USAGE = [line.strip() for line in __doc__.splitlines() if line.strip().startswith("python3 scripts/")]
LOCK_NAME = "decisions.lock"
# L'octet verrouillé sous Windows (`msvcrt.locking` verrouille une plage d'octets, de façon impérative) :
# loin après le pid écrit en tête, qui se lit donc encore quand un autre tient le verrou.
LOCK_OFFSET = 4096
DEFAULT_WAIT = 10.0
# Les essais d'écriture quand le fichier change entre la lecture et le renommage, et les essais du
# commit quand HEAD bouge entre sa lecture et son remplacement.
WRITE_TRIES = 3
COMMIT_TRIES = 3
# Les essais de prise de `index.lock` quand un autre git le tient, à 0,1 s d'intervalle.
INDEX_TRIES = 50
# Le premier git qui a `git hook run`.
HOOK_RUN_SINCE = (2, 36)
# Ce qui dit qu'une opération est en cours dans le dépôt, par `git rev-parse --git-path`.
IN_PROGRESS = ("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply")
WRITTEN = " ; rien n'est écrit"
# Le sujet d'un chantier que le script crée (`travail/<sujet>/`) : il entre dans un chemin et dans le titre
# du fichier, où un saut de ligne glisserait un faux titre de série ; liste blanche ASCII, 100 signes au plus,
# sans point final (Windows le retire d'un nom de dossier : `x.` y serait le chantier `x`).
SUBJECT = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9_-])?", re.ASCII)
# Le titre d'un fichier créé ; `check_creation` le fait suivre du bloc de l'index (`INDEX_FORMS[0]`), sa liste
# vide, que `--index` remplit dès la série 1.
CREATED_TITLE = "# Décisions — {}"
# Le mode d'un fichier de décisions créé, dans l'arbre de git.
CREATED_MODE = "100644"
# Le code d'une création ratée et défaite : fichier retiré, et dossiers créés par ce lancement s'ils sont vides.
UNDONE = 4


# Une phrase qui décrit le comportement d'aujourd'hui : le mot « aujourd'hui » (apostrophe droite ou
# typographique, casse ignorée), reconnu à sa forme, sans juger son sens ; ni un bloc de code ni une ligne citée
# (« > ») ne sont lus (`unreferenced_today`).
TODAY = re.compile(r"aujourd['’]hui", re.I)
TODAY_WARNING = ("Avertissement : la série décrit le comportement d'aujourd'hui sans renvoi au code ({lines} du "
                 "fichier de la série) : nommer la fonction et son fichier, relus dans le code, par la paire "
                 "« `nom` (`chemin`) » (conseillée : un numéro de ligne se périme), ou par un renvoi "
                 "`chemin:ligne` ; la série est écrite et commitée telle quelle.")


def unreferenced_today(path):
    """Les numéros, dans le fichier de la série, des lignes de son corps qui portent « aujourd'hui » hors bloc de
    code et hors ligne citée (« > »), quand ce corps ne porte, hors de ces mêmes blocs et lignes, aucun renvoi
    que `renvois.py` relit (`has_reference` : un renvoi `chemin:ligne` qui n'est pas l'hôte d'une adresse, ou
    une paire « `nom` (`chemin`) » au second terme en forme de chemin ; les blocs de code lus par sa
    `paragraphs`, une paire coupée par une fin de ligne comprise) ; vide sinon, et vide pour un fichier qui ne
    se lit pas : l'avertissement ne change rien à ce qui est écrit. Deux faits faux, écrits de mémoire dans une
    série et dans un critère, avaient fait reprendre une décision."""
    try:
        lines = Path(path).read_text(encoding="utf-8").replace("\r\n", "\n").split("\n")
    except (OSError, UnicodeDecodeError):
        return []
    # Le titre (ligne 1) et les lignes citées deviennent vides : les numéros des autres lignes ne bougent pas.
    body = "\n".join([""] + ["" if line.lstrip().startswith(">") else line for line in lines[1:]])
    if has_reference(body):
        return []
    return [start + k for start, block in paragraphs(body)
            for k, line in enumerate(block.split("\n")) if TODAY.search(line)]


class DecisionError(Exception):
    """Un refus avant toute écriture (code 1, ou 2 pour de mauvais arguments), ou, avec `code=3`, une
    série écrite mais non commitée, ou commitée avec un reste à vérifier (`commit` porte alors son hash)."""

    def __init__(self, message, code=1, commit=None):
        super().__init__(message)
        self.code = code
        self.commit = commit
        self.number = None


def git_env(index=None, literal=True):
    """L'environnement d'un appel git : sans les variables GIT_* (sous un hook, elles viseraient un autre
    index), les chemins lus littéralement (sauf pour le hook, dont les commandes gardent leurs motifs),
    et l'index privé `index` quand il est donné."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    if literal:
        env["GIT_LITERAL_PATHSPECS"] = "1"
    if index is not None:
        env["GIT_INDEX_FILE"] = str(index)
    return env


def git(cwd, *args, data=None, check=True, index=None, literal=True):
    """Lance git dans `cwd` ; rend le résultat (octets). Un échec, avec `check`, est un refus (code 1) :
    après l'écriture, `add_series` le redit en code 3."""
    result = subprocess.run(["git", *args], cwd=cwd, input=data, capture_output=True,
                            env=git_env(index, literal))
    if check and result.returncode != 0:
        raise DecisionError(f"git {' '.join(args[:2])} a échoué : {result.stderr.decode('utf-8', 'replace').strip()}"
                            f"{WRITTEN}")
    return result


def out(cwd, *args, index=None):
    return git(cwd, *args, index=index).stdout.decode("utf-8").strip()


# Une date entre parenthèses en fin de titre (« (14/11/2026) », « ( 4/1/2026 ) ») : le script pose la sienne.
TITLE_DATE = re.compile(r"\(\s*\d{1,2}/\d{1,2}/\d{4}\s*\)\s*$")


def read_series(path):
    """Le titre et le corps d'un fichier de série ; DecisionError s'il est mal formé, qui dit toutes ses erreurs
    de format en un seul refus, une ligne par erreur avec son remède (un titre qui finit par une date compris :
    le script la pose lui-même)."""
    path = Path(path)
    if not path.is_file():
        raise DecisionError(f"fichier de la série introuvable : {path}")
    lines = path.read_text(encoding="utf-8").replace("\r\n", "\n").split("\n")
    title = lines[0].strip() if lines else ""
    # Le numéro de ligne, dans le fichier, de la première ligne du corps (lignes vides de tête retirées).
    first = 2
    body = lines[1:]
    while body and not body[0].strip():
        body.pop(0)
        first += 1
    while body and not body[-1].strip():
        body.pop()
    errors = []
    if not title:
        errors.append("la première ligne, le titre de la série, est vide : y écrire le titre")
    if SERIES_TITLE.search(title) or title.startswith("#"):
        errors.append("le titre se donne nu (« Réponses du cadrage »), le script le met en « ## Série <n> — … » : "
                      "retirer ce préfixe")
    dated = TITLE_DATE.search(title)
    if dated:
        errors.append(f"le titre finit par une date, alors que le script pose la date lui-même : "
                      f"retirer « {dated[0].strip()} » du titre")
    if not body:
        errors.append("le corps de la série est vide : l'écrire après le titre")
    errors += [f"la ligne {n} du corps est un titre de série (« ## Série N ») : elle fausserait le numéro ; "
               f"la changer (« ### … », ou sans « ## »)"
               for n, line in enumerate(body, first) if SERIES_TITLE.match(line)]
    if len(errors) == 1:
        raise DecisionError(f"{path} : {errors[0]}{WRITTEN}")
    if errors:
        listed = "".join(f"\n  - {error}" for error in errors)
        raise DecisionError(f"{path} : {len(errors)} erreurs de format du fichier de la série :{listed}\n{WRITTEN.lstrip(' ;')}")
    return title, body


# Le titre du bloc de l'index « Décisions en vigueur », sous ses deux formes, avant la première série : un titre
# de section (une introduction peut précéder la liste ; la section va jusqu'au titre suivant), ou une ligne en
# gras suivie directement de la liste, après d'éventuelles lignes vides (`with_index_line`).
INDEX_FORMS = ("## Décisions en vigueur", "**Décisions en vigueur**")
INDEX_HELP = ("le titre « ## Décisions en vigueur » (une introduction, puis la liste « - … » ; rien après elle "
              "jusqu'au titre suivant) ou la ligne « **Décisions en vigueur** » suivie de la liste « - … », avant la "
              "première série")
HEADING = re.compile(r"#{1,6} ")
INDEX_TEXT_MAX = 300


def index_line(n, title, index):
    """La ligne d'index de la série `n` : « - Série <n> — <titre> (<texte de --index>) »."""
    return f"- Série {n} — {title} ({index})"


def with_index_line(text, line, where, before_writing=True):
    """`text` où `line` s'insère après le dernier élément de la liste de l'index (`INDEX_FORMS`) : ses éléments
    « - … » de premier niveau, leurs lignes de suite indentées et les lignes vides entre deux éléments ; sous la
    ligne en gras sans liste, ou sous le titre sans introduction ni liste (le bloc d'un fichier créé), juste sous
    elle ou lui. À ses fins de ligne ; seul autre changement, la fin de ligne
    ajoutée à ce dernier élément quand il finit le texte sans en avoir. DecisionError (code 1) sans bloc, avec
    plusieurs, ou quand la fin de l'index n'est pas sûre (rien n'est deviné) ; `where` nomme le texte lu. Le
    message conseille la relance sans --index seulement `before_writing` : après l'écriture de la série, elle
    l'écrirait une seconde fois."""
    retry = " ; relancer sans --index écrit la série sans ligne d'index" if before_writing else ""
    newline = "\r\n" if "\r\n" in text else "\n"
    parts = text.split("\n")
    rows = [part + "\n" for part in parts[:-1]] + ([parts[-1]] if parts[-1] else [])
    bare = [row.rstrip("\n").rstrip("\r").rstrip() for row in rows]
    # L'index précède la première série : un titre d'index plus bas est dans le corps d'une série commitée, que la
    # ligne changerait.
    first = next((k for k, row in enumerate(bare) if SERIES_TITLE.match(row)), len(bare))
    heads = [k for k, row in enumerate(bare[:first]) if row in INDEX_FORMS]
    if len(heads) != 1:
        found = "aucun bloc d'index avant la première série" if not heads else \
            f"{len(heads)} blocs d'index (lignes {', '.join(str(k + 1) for k in heads)})"
        # Le script ne crée un bloc qu'avec le fichier : dans un fichier qui existe, l'ajout se commite d'abord.
        # Seulement avant l'écriture de la série : après, la série est écrite et non commitée, et ce conseil suivi
        # d'une relance l'écrirait une seconde fois.
        add = "" if heads or not before_writing else (
            " ; le script n'insère pas de bloc dans un fichier qui existe : l'y ajouter s'il manque au fichier de "
            "travail, puis le commiter d'abord dans le clone principal (le seul bloc dans un patch, puis git apply "
            "--cached <patch> : le fichier peut porter les séries non commitées d'une autre discussion ; puis "
            "commiter l'index tel quel, sans -- <chemin>, avec la marque « # index vérifié » que demande le hook du "
            "dépôt)")
        raise DecisionError(f"{where} : {found}, alors que --index en demande un seul, sous {INDEX_HELP}{add}{retry}"
                            f"{WRITTEN}")
    start = end = heads[0]
    bold = bare[start].startswith("**")
    # La zone du bloc : jusqu'au titre suivant (ou à la première série). La liste de l'index commence à la première
    # ligne non blanche sous le titre, et suit ses éléments « - » de premier niveau, leurs lignes de suite indentées
    # et les lignes vides entre deux éléments ; tout autre contenu à la place de la liste, collé à elle ou (sous un
    # titre de section) après elle, refuse : la fin de l'index n'est pas sûre, rien n'est deviné.
    region = next((k for k in range(start + 1, first) if HEADING.match(bare[k])), first)
    item = lambda k: bare[k].startswith("- ")
    k = start + 1
    # Sous un titre de section, un texte d'introduction peut précéder la liste ; sous la ligne en gras, non.
    while k < region and (not bare[k].strip() or (not bold and not item(k))):
        k += 1
    intro = [j for j in range(start + 1, k) if bare[j].strip()]
    if (k < region and not item(k)) or (k == region and intro):
        where_line = k + 1 if k < region else intro[0] + 1
        raise DecisionError(f"{where} : sous le titre de l'index, la ligne {where_line} n'est pas un élément de liste "
                            f"« - … », et aucune liste ne la suit : la ligne de la série ne s'y ajoute pas{retry}{WRITTEN}")
    while k < region:
        if item(k) or (bare[k].strip() and rows[k][:1] in " \t"):
            end, k = k, k + 1
            continue
        if bare[k].strip():
            raise DecisionError(f"{where} : la ligne {k + 1}, collée à la liste de l'index, n'en est pas un élément « - … » : "
                                f"la fin de l'index n'est pas sûre{retry}{WRITTEN}")
        after = k
        while after < region and not bare[after].strip():
            after += 1
        if after < region and item(after):
            k = after
            continue
        break
    rest = [j for j in range(k, region) if bare[j].strip()]
    if rest and not bold:
        raise DecisionError(f"{where} : la section de l'index porte, après sa liste, la ligne {rest[0] + 1}, qui n'en est "
                            f"pas un élément : la fin de l'index n'est pas sûre{retry}{WRITTEN}")
    if not rows[end].endswith("\n"):
        rows[end] += newline
    return "".join(rows[:end + 1]) + line + newline + "".join(rows[end + 1:])


def target(path):
    """Le fichier de décisions où écrire (résolu, présent ou à créer), la racine de son dépôt et son chemin
    dans le dépôt : pour le fichier d'un worktree lié que le clone principal n'a pas encore, ceux du clone
    principal, où il sera créé ; DecisionError pour un lien symbolique, un dossier, un chemin hors de l'arbre
    de travail ou de `DECISIONS_FILE`, ou le fichier d'un worktree lié que le clone principal a
    (`writer_root`)."""
    path = Path(path)
    if path.is_symlink():
        raise DecisionError(f"{path} est un lien symbolique : donner le fichier lui-même{WRITTEN}")
    if path.exists() and not path.is_file():
        raise DecisionError(f"{path} n'est pas un fichier{WRITTEN}")
    # `realpath` résout aussi un chemin dont la fin n'existe pas encore (le fichier, son dossier de chantier).
    real = Path(os.path.realpath(path))
    anchor = real.parent
    while not anchor.is_dir():
        if anchor.parent == anchor:
            raise DecisionError(f"aucun dossier existant au-dessus de {path}{WRITTEN}")
        anchor = anchor.parent
    top = Path(out(anchor, "rev-parse", "--show-toplevel")).resolve()
    try:
        rel = real.relative_to(top).as_posix()
    except ValueError:
        raise DecisionError(f"{path} n'est pas dans l'arbre de travail de son dépôt ({top}){WRITTEN}")
    if not DECISIONS_FILE.fullmatch(rel):
        raise DecisionError(f"{rel} n'est pas un fichier de décisions d'un chantier (travail/<sujet>/DECISIONS.md)"
                            f"{WRITTEN}")
    if not os.path.lexists(real):
        # Un fichier à créer ne passe par aucun lien symbolique qui mène dans un dossier du dépôt ou qui s'y
        # trouve (un dossier de chantier lié à un autre, ou au chantier d'un autre dépôt) ; ceux d'au-dessus du
        # dépôt (`/var` sous macOS, un raccourci vers la racine du dépôt) ne comptent pas.
        given = Path(os.path.abspath(path))
        links = [a for a in given.parents
                 if a.is_symlink() and (top in Path(os.path.realpath(a)).parents
                                        or (p := Path(os.path.realpath(a.parent))) == top or top in p.parents)]
        if links:
            raise DecisionError(f"{path} passe par un lien symbolique du dépôt ({links[0]}) : il n'est pas créé"
                                f"{WRITTEN}")
    root = writer_root(top, real, rel)
    return root / rel, root, rel


def writer_root(top, real, rel):
    """La racine où la série s'écrit : `top` dans le clone principal ; pour un worktree lié (son dossier git
    n'est pas le dossier git commun), le clone principal quand il n'a ce fichier ni dans son arbre ni dans
    son HEAD (il y sera créé, jamais dans le worktree), sinon DecisionError : chaque worktree a son fichier
    et son HEAD, et deux séries y prendraient le même numéro. Le message donne le chemin du même fichier
    dans le clone principal, où les séries s'écrivent, seulement quand la relance y est sûre : sa racine
    est trouvée, il a ce fichier, et il porte déjà tous les numéros de série du worktree (son fichier et
    son HEAD) ; sinon il dit quoi faire d'abord, sans chemin à relancer."""
    git_dir = Path(out(top, "rev-parse", "--absolute-git-dir")).resolve()
    common = Path(out(top, "rev-parse", "--path-format=absolute", "--git-common-dir")).resolve()
    if git_dir == common:
        return top
    root = main_clone(common)
    main = None if root is None else root / rel
    if root is None:
        # Pas de relance proposée : vers une racine non vérifiée, elle sauterait les contrôles ci-dessous.
        where = ("racine du clone principal introuvable (dépôt nu, `--separate-git-dir`, sous-module) : ce script "
                 "ne peut pas désigner où écrire la série")
    elif not os.path.lexists(main) and head_state(root, rel) is None:
        # Absent du clone principal : il y sera créé, si aucun worktree ne le porte (`check_creation`).
        return root
    elif main.is_symlink() or not main.is_file():
        where = (f"le clone principal a ce chemin ({main}) sans y avoir un fichier ordinaire (lien, dossier, ou "
                 f"suivi dans son HEAD mais retiré de son arbre) : le rétablir d'abord")
    else:
        missing = sorted(series_numbers(top, real, rel) - series_numbers(root, root / rel, rel))
        if missing:
            where = (f"ce worktree porte des séries que le clone principal n'a pas ({', '.join(map(str, missing))}) : "
                     f"les amener d'abord dans le clone principal (chacune par ce script, avec le chemin "
                     f"{root / rel} ; un commit de ce fichier hors de la branche principale est refusé au pre-commit), "
                     f"puis y écrire la série")
        else:
            branch = git(root, "symbolic-ref", "--short", "-q", "HEAD", check=False).stdout.decode("utf-8", "replace")
            where = (f"les séries s'écrivent dans le clone principal, sur sa branche "
                     f"{branch.strip() or '(HEAD détaché)'} : relancer avec {root / rel}")
    raise DecisionError(f"{top} est un worktree lié, dont le fichier et le HEAD sont les siens : ne pas y écrire la "
                        f"série à la main ; {where}{WRITTEN}")


def main_clone(common):
    """La racine du clone principal : le dossier parent du dossier git commun, comme `main_clone` de
    `check.py`, gardé seulement s'il est la racine d'un arbre de travail dont le dossier git est ce
    dossier commun ; None sinon (dépôt nu, `--separate-git-dir`, sous-module)."""
    root = common.parent
    # Lancé hors d'un arbre de travail (dans un dépôt nu), `--show-toplevel` échoue.
    found = git(root, "rev-parse", "--show-toplevel", "--absolute-git-dir", check=False)
    lines = found.stdout.decode("utf-8", "replace").split("\n")
    if found.returncode != 0 or len(lines) < 2 or Path(lines[0]).resolve() != root \
            or Path(lines[1]).resolve() != common:
        return None
    return root


def series_numbers(top, path, rel):
    """Les numéros de série du fichier de décisions de l'arbre de `top` (aucun s'il n'y est pas) et de son
    HEAD ; DecisionError si le fichier ne se lit pas (droits, retiré entre-temps)."""
    try:
        text = path.read_bytes().decode("utf-8", "replace") if os.path.lexists(path) else ""
    except OSError as err:
        raise DecisionError(f"{path} illisible ({err}){WRITTEN}")
    head = git(top, "show", f"HEAD:{rel}", check=False)
    return numbers(text) | numbers(head.stdout.decode("utf-8", "replace") if head.returncode == 0 else "")


def take_lock(top, wait):
    """Le fichier du verrou, verrouillé ; DecisionError si un autre le tient au-delà de `wait` secondes."""
    common = Path(out(top, "rev-parse", "--path-format=absolute", "--git-common-dir"))
    handle = open(common / LOCK_NAME, "a+", encoding="utf-8")
    deadline = time.monotonic() + wait
    while True:
        try:
            if fcntl:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            else:
                handle.seek(LOCK_OFFSET)
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            break
        except OSError:
            if time.monotonic() >= deadline:
                try:
                    handle.seek(0)
                    holder = handle.read(64).strip() or "inconnu"
                except OSError:
                    holder = "inconnu"
                handle.close()
                raise DecisionError(f"verrou {common / LOCK_NAME} tenu par le processus {holder} depuis plus de "
                                    f"{wait:g} s{WRITTEN}")
            time.sleep(0.1)
    handle.seek(0)
    handle.truncate()
    handle.write(f"{os.getpid()}\n")
    handle.flush()
    return handle


def release(handle):
    try:
        if fcntl:
            fcntl.flock(handle, fcntl.LOCK_UN)
        else:
            handle.seek(LOCK_OFFSET)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
    finally:
        handle.close()


def staged_names(top):
    return [n for n in git(top, "diff", "--cached", "--name-only", "-z").stdout.decode("utf-8").split("\0") if n]


def head_commit(top):
    """Le commit HEAD ; None si le dépôt n'en a pas encore."""
    return git(top, "rev-parse", "--verify", "--quiet", "HEAD^{commit}", check=False).stdout.decode("utf-8").strip() \
        or None


def head_state(top, rel):
    """Le commit HEAD, le blob du fichier dans ce commit et son texte ; None si HEAD n'existe pas ou ne
    suit pas le fichier."""
    head = head_commit(top)
    if not head:
        return None
    found = git(top, "rev-parse", "--verify", "--quiet", f"{head}:{rel}", check=False)
    if found.returncode != 0:
        return None
    blob = found.stdout.decode("utf-8").strip()
    return head, blob, git(top, "cat-file", "blob", blob).stdout.decode("utf-8")


def check_git_version():
    """Refuse un git sans `git hook run` (2.36), ou dont la version ne se lit pas : avant tout autre appel,
    car `rev-parse --path-format=absolute` (git 2.31) du refus du worktree lié et du verrou ne se lirait
    pas sur un git plus ancien."""
    version = re.search(r"(\d+)\.(\d+)", out(None, "version"))
    if not version or tuple(map(int, version.groups())) < HOOK_RUN_SINCE:
        raise DecisionError(f"ce git est plus ancien que 2.36 et n'a pas `git hook run`, qui fait tourner le "
                            f"pre-commit{WRITTEN}")


def check_repo(top, rel, real):
    """Refuse un index non vide, une opération en cours, un fichier présent mais non suivi dans HEAD, suivi
    mais retiré de l'arbre, ou un lien symbolique ; rend le mode de l'entrée du fichier, puis `head_state`,
    puis False. Pour un fichier absent de l'arbre et de HEAD, lu ici sous le verrou, rend ceux d'une
    création (`check_creation`) : le mode d'un fichier ordinaire, HEAD, aucun blob, le début du fichier à
    créer (son titre et son bloc d'index vide, `check_creation`), puis True."""
    staged = staged_names(top)
    if staged:
        raise DecisionError("l'index porte déjà des changements, qu'un commit d'autrui prendrait avec la série : "
                            f"{', '.join(staged)}{WRITTEN}")
    for name in IN_PROGRESS:
        if Path(out(top, "rev-parse", "--path-format=absolute", "--git-path", name)).exists():
            raise DecisionError(f"une opération git est en cours ({name}){WRITTEN}")
    state = head_state(top, rel)
    entry = out(top, "ls-files", "-s", "--", rel).split()
    present = os.path.lexists(real)
    if present and real.is_symlink():
        raise DecisionError(f"{real} est un lien symbolique : donner le fichier lui-même{WRITTEN}")
    if state is not None and entry and real.is_file():
        return (entry[0], *state, False)
    if state is None and not entry and not present:
        head = head_commit(top)
        if head is None:
            raise DecisionError(f"le dépôt n'a pas encore de commit : {rel} ne s'y crée pas{WRITTEN}")
        return (CREATED_MODE, head, None, check_creation(top, rel, real), True)
    if state is not None and not present:
        raise DecisionError(f"{rel} est suivi dans HEAD mais retiré de l'arbre : le rétablir d'abord (le script ne "
                            f"le recrée pas par-dessus ses séries){WRITTEN}")
    raise DecisionError(f"{rel} n'est pas suivi dans HEAD : le commiter d'abord{WRITTEN}")


def check_creation(root, rel, real):
    """Avant de créer `rel` dans le clone principal `root` : refuse (DecisionError) un sujet hors de `SUBJECT`,
    un chemin qui passe par un lien symbolique, un chantier du même nom à la casse près dans l'arbre ou le
    HEAD du clone principal (sur un disque qui ignore la casse, le fichier irait dans l'autre dossier), et
    un fichier de décisions de ce chantier, à la casse près, déjà porté ailleurs dans le dépôt : l'arbre ou
    l'index d'un worktree, le HEAD d'un worktree, une branche locale, même sans worktree, ou une branche
    distante relevée (`refs/remotes`, poussée d'un autre poste et pas encore fusionnée) ; un fichier de
    décisions n'existe qu'à un seul endroit. Une lecture qui échoue refuse aussi : dans le doute, rien n'est
    créé. Rend le début du fichier à créer : son titre (`CREATED_TITLE`), une ligne vide, puis le titre du bloc
    d'index (`INDEX_FORMS[0]`), sa liste vide."""
    subject = rel.split("/")[1]
    if not SUBJECT.fullmatch(subject):
        raise DecisionError(f"le sujet « {subject!r} » n'est pas créé : lettres et chiffres ASCII, « . », « _ » et "
                            f"« - » seulement, sans point final, 100 signes au plus{WRITTEN}")
    if Path(os.path.realpath(real)) != real:
        raise DecisionError(f"{real} passe par un lien symbolique : il n'est pas créé{WRITTEN}")
    try:
        names = set(os.listdir(root / "travail")) if (root / "travail").is_dir() else set()
    except OSError as err:
        raise DecisionError(f"{root / 'travail'} ne se lit pas ({err}) : {rel} n'est pas créé{WRITTEN}")
    head = head_commit(root)
    if head:
        listed = git(root, "ls-tree", "--name-only", "-z", head, "--", "travail/").stdout.decode("utf-8", "replace")
        names |= {name.split("/", 1)[1] for name in listed.split("\0") if name.startswith("travail/")}
    twins = sorted(n for n in names if n != subject and n.casefold() == subject.casefold())
    if twins:
        raise DecisionError(f"un chantier du même nom à la casse près existe déjà (travail/{twins[0]}) : {rel} n'est "
                            f"pas créé, utiliser ce chantier{WRITTEN}")
    held, objects = [], []
    for path, wt_head, branch in worktrees(root):
        if path == root:
            continue
        where = []
        if os.path.lexists(path / rel):
            where.append("son arbre")
        if path.is_dir():
            # Le chemin vient de `git worktree list` : sans son fichier `.git`, git y remonterait vers un autre
            # dépôt (dans le doute, l'index est dit illisible, ce qui refuse) ; jamais de programme `core.fsmonitor`.
            index = git(path, "-c", "core.fsmonitor=false", "ls-files", "--cached", "--", rel, check=False) \
                if (path / ".git").is_file() else None
            if index is None or index.returncode != 0:
                where.append("son index, illisible")
            elif index.stdout.strip():
                where.append("son index")
        if where:
            held.append(f"le worktree {path} ({', '.join(where)})")
        if wt_head and not branch:
            # Un HEAD détaché ; celui d'un worktree sur une branche se lit avec les branches.
            objects.append((wt_head, f"le HEAD détaché du worktree {path}"))
    refs = git(root, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes").stdout
    for ref in refs.decode("utf-8", "replace").split():
        if not ref.endswith("/HEAD"):
            objects.append((ref, f"la branche {ref.removeprefix('refs/heads/').removeprefix('refs/')}"))
    folded = rel.casefold()
    for obj, where in objects:
        listed = git(root, "ls-tree", "-r", "--name-only", "-z", obj, "--", "travail/", check=False)
        if listed.returncode != 0:
            raise DecisionError(f"{where} ne se lit pas : {rel} n'est pas créé{WRITTEN}")
        found = [p for p in listed.stdout.decode("utf-8", "replace").split("\0") if p.casefold() == folded]
        if found:
            held.append(f"{where} ({found[0]})")
    if held:
        raise DecisionError(f"le clone principal n'a pas {rel}, mais il existe déjà ailleurs dans le dépôt : "
                            f"{' ; '.join(held)} ; un fichier de décisions n'existe qu'à un seul endroit : l'amener "
                            f"d'abord dans le clone principal (le commiter s'il ne l'est pas, puis fusionner la branche "
                            f"qui le porte), puis y écrire la série{WRITTEN}")
    return f"{CREATED_TITLE.format(subject)}\n\n{INDEX_FORMS[0]}\n"


def worktrees(root):
    """Les worktrees du dépôt (`git worktree list --porcelain -z`), sauf un dépôt nu : chemin résolu, commit
    HEAD (None s'il n'en a pas) et branche (None pour un HEAD détaché)."""
    listed = git(root, "worktree", "list", "--porcelain", "-z").stdout.decode("utf-8", "replace")
    found = []
    for record in listed.split("\0\0"):
        fields = dict(f.split(" ", 1) if " " in f else (f, "") for f in record.split("\0") if f)
        if "worktree" in fields and "bare" not in fields:
            found.append((Path(fields["worktree"]).resolve(), fields.get("HEAD") or None, fields.get("branch") or None))
    return found


def numbers(text):
    return {int(n) for n in SERIES_TITLE.findall(text)}


def appended(text, block_lines):
    """Le texte suivi du bloc, à ses fins de ligne (CRLF s'il en a), après une ligne vide."""
    newline = "\r\n" if "\r\n" in text else "\n"
    if text and not text.endswith("\n"):
        text += newline
    if text.strip() and not text.endswith(newline + newline):
        text += newline
    return text + newline.join(block_lines) + newline


def write_if_unchanged(path, expected, new):
    """Écrit `new` dans `path` par un fichier voisin renommé, si `path` porte encore `expected` juste
    avant le renommage ; rend False sinon, sans rien changer."""
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".decision-", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(new.encode("utf-8"))
            handle.flush()
            os.fsync(handle.fileno())
        shutil.copymode(path, tmp)
        if path.read_bytes() != expected.encode("utf-8"):
            return False
        os.replace(tmp, path)
        tmp = None
        return True
    finally:
        if tmp is not None and os.path.exists(tmp):
            os.unlink(tmp)


def private_path(top, name):
    """Un fichier propre à ce lancement dans le dossier git du worktree, et son `.lock` de git."""
    path = Path(out(top, "rev-parse", "--path-format=absolute", "--git-path", f"{name}-{os.getpid()}"))
    return path, path.with_name(path.name + ".lock")


def commit_tree(top, rel, mode, head, blob, phase, what="la série"):
    """L'arbre du commit : celui de `head` où `rel` vaut `blob`, construit dans un index privé où le hook
    pre-commit tourne ; DecisionError (code 3) si le hook refuse ou si l'arbre change autre chose. `what`
    nomme l'ajout dans les messages (`scripts/journal.py` : « l'entrée »)."""
    index, index_lock = private_path(top, "decision-index")
    try:
        git(top, "read-tree", head, index=index)
        git(top, "update-index", "--add", "--cacheinfo", f"{mode},{blob},{rel}", index=index)
        hook = git(top, "hook", "run", "--ignore-missing", "pre-commit", index=index, literal=False, check=False)
        if hook.returncode != 0:
            text = (hook.stdout + hook.stderr).decode("utf-8", "replace").strip()
            raise DecisionError(f"commit refusé par le hook pre-commit :\n{text}\nL'index partagé n'a pas été touché ; "
                                f"{phase['text']}", code=3)
        tree = out(top, "write-tree", index=index)
    finally:
        for leftover in (index, index_lock):
            if leftover.exists():
                leftover.unlink()
    changed = [n for n in git(top, "diff-tree", "-z", "--name-only", "-r", head, tree).stdout.decode("utf-8")
               .split("\0") if n]
    if changed != [rel] or out(top, "rev-parse", f"{tree}:{rel}") != blob:
        raise DecisionError(f"l'arbre à commiter ne change pas que {rel} au blob de {what} (le hook a-t-il changé "
                            f"l'index ?) : {', '.join(changed)} ; {phase['text']}", code=3)
    return tree


def take_index_lock(top, phase):
    """Le chemin de l'index partagé, celui de son `index.lock` pris par ce lancement (créé exclusif, comme
    le fait git), et son descripteur ; DecisionError (code 3) si un autre git le tient trop longtemps."""
    index = Path(out(top, "rev-parse", "--path-format=absolute", "--git-path", "index"))
    lock = index.with_name(index.name + ".lock")
    for _ in range(INDEX_TRIES):
        try:
            # O_BINARY : sous Windows, un descripteur ouvert sans lui est en mode texte, et chaque octet 0x0A de
            # l'index y devient 0x0D 0x0A, ce qui rend l'index illisible par git (constaté le 09/12/2026).
            return index, lock, os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, "O_BINARY", 0), 0o644)
        except FileExistsError:
            time.sleep(0.1)
    raise DecisionError(f"{lock} est tenu par un autre git depuis plus de {INDEX_TRIES / 10:g} s ; {phase['text']}",
                        code=3)


def swap_head_and_index(top, rel, mode, head, head_blob, blob, new, subject, phase, what="la série"):
    """Sous `index.lock` : vérifie que l'index partagé porte encore `head_blob` pour `rel` (aucune entrée
    quand `head_blob` est None, pour une création), écrit l'index où `rel` vaut `blob`, remplace HEAD par
    `new` s'il vaut encore `head`, puis installe l'index. Rend False si HEAD a bougé (rien n'est changé) ;
    DecisionError (code 3) si l'index a été touché. `what` nomme l'ajout dans les messages, comme pour
    `commit_tree`."""
    staged_copy, staged_copy_lock = private_path(top, "decision-index-partage")
    index, lock, fd = take_index_lock(top, phase)
    installed = False
    try:
        # HEAD d'abord : un commit d'autrui par l'index partagé y met aussi son blob, que la relance reprend.
        if out(top, "rev-parse", "--verify", "HEAD^{commit}") != head:
            return False
        entry = out(top, "ls-files", "-s", "--", rel).split()
        if entry[1:2] != ([head_blob] if head_blob else []):
            raise DecisionError(f"l'entrée de {rel} dans l'index partagé a changé pendant le hook (une autre discussion "
                                f"l'a indexée) : rien n'est commité, son index est laissé tel quel ; {phase['text']}",
                                code=3)
        shutil.copyfile(index, staged_copy)
        git(top, "update-index", "--add", "--cacheinfo", f"{mode},{blob},{rel}", index=staged_copy)
        moved = git(top, "update-ref", "-m", f"commit: {subject}", "HEAD", new, head, check=False)
        if moved.returncode != 0:
            if out(top, "rev-parse", "--verify", "HEAD^{commit}") != head:
                return False
            raise DecisionError(f"git update-ref a échoué : {moved.stderr.decode('utf-8', 'replace').strip()} ; "
                                f"{phase['text']}", code=3)
        phase["commit"] = new
        phase["text"] = f"{what} est commitée ({new[:12]}), mais l'index partagé n'a pas été mis à jour : il indexe " \
                        f"le retrait de {what} ; pour le réparer : git update-index --add --cacheinfo {mode},{blob},{rel}"
        try:
            os.write(fd, staged_copy.read_bytes())
            os.fsync(fd)
            os.close(fd)
            fd = None
            os.replace(lock, index)
        except OSError as err:
            raise DecisionError(f"installation de l'index refusée ({err}) ; {phase['text']}", code=3)
        installed = True
        return True
    finally:
        if fd is not None:
            os.close(fd)
        if not installed and lock.exists():
            lock.unlink()
        for leftover in (staged_copy, staged_copy_lock):
            if leftover.exists():
                leftover.unlink()


def commit_series(top, rel, mode, head, head_blob, head_text, block, n, message_args, subject, phase, line=None):
    """Commite la série sur HEAD, sans l'index partagé, puis remplace HEAD et l'index ensemble ; rend
    (numéro, hash court, hash complet). Pour une création (`head_blob` None), `head_text` est le début du
    fichier créé (son titre et son bloc d'index, avec la ligne de la série 1 quand `create_with_series` l'y a
    mise), et un nouveau HEAD qui suit maintenant le fichier arrête (code 3). Avec `line`, la ligne d'index
    de la série s'insère aussi dans le texte de HEAD (`with_index_line`), relu à chaque reprise : un HEAD
    sans un seul bloc d'index arrête (DecisionError, que l'appelant redit en code 3)."""
    creating = head_blob is None
    for _ in range(COMMIT_TRIES):
        if creating:
            # Le HEAD sur lequel le commit se construit (lu par `check_repo` en deux appels, puis relu à chaque
            # reprise) ne doit toujours pas suivre le fichier.
            refuse_taken(top, rel, head, appended(head_text, block))
        # Le blob de HEAD suivi de la même série : l'ajout non commité d'une autre discussion n'y est pas.
        base = head_text if line is None else with_index_line(head_text, line, f"{rel} dans HEAD ({head[:12]})",
                                                              before_writing=False)
        blob = git(top, "hash-object", "-w", "--no-filters", "--stdin",
                   data=appended(base, block).encode("utf-8")).stdout.decode("utf-8").strip()
        tree = commit_tree(top, rel, mode, head, blob, phase)
        new = out(top, "commit-tree", tree, "-p", head, *message_args)
        if swap_head_and_index(top, rel, mode, head, head_blob, blob, new, subject, phase):
            phase["text"] = f"la série {n} est commitée ({new[:12]}), mais sa vérification a échoué : à vérifier"
            return n, out(top, "rev-parse", "--short", new), new
        # HEAD a bougé (un commit d'une autre discussion) : recommencer sur le nouveau, s'il n'a pas pris le numéro.
        if creating:
            head = head_commit(top)
            continue
        state = head_state(top, rel)
        if state is None:
            raise DecisionError(f"{rel} n'est plus suivi dans le nouveau HEAD ; {phase['text']}", code=3)
        head, head_blob, head_text = state
        if n in numbers(head_text):
            raise DecisionError(f"HEAD a avancé pendant le commit ({head[:12]}) et porte déjà une série {n} (la vôtre, "
                                f"prise par le commit d'une autre discussion, ou la sienne) ; à vérifier dans {rel} ; "
                                f"{phase['text']}", code=3)
    raise DecisionError(f"HEAD a bougé à chaque essai ({COMMIT_TRIES}) ; {phase['text']}", code=3)


def refuse_taken(top, rel, head, written):
    """Pour une création : DecisionError (code 3) si le commit `head` suit déjà `rel` (un commit d'une autre
    discussion, fait par son propre index ou en prenant le fichier non suivi), en disant si c'est la série 1
    de ce lancement qu'il a prise (elle est alors commitée : ne pas relancer, `commit` porte ce HEAD) ou un
    autre fichier."""
    if head is None:
        raise DecisionError("HEAD n'a plus de commit (une branche neuve prise entre-temps) : à vérifier", code=3)
    found = git(top, "cat-file", "blob", f"{head}:{rel}", check=False)
    if found.returncode != 0:
        if git(top, "cat-file", "-e", head, check=False).returncode != 0:
            raise DecisionError(f"HEAD ({head[:12]}) ne se lit pas : à vérifier", code=3)
        return
    if found.stdout.decode("utf-8", "replace") == written:
        taken = DecisionError(f"HEAD ({head[:12]}) porte déjà {rel} avec la série 1 de ce lancement, prise par le commit "
                              f"d'une autre discussion : elle est commitée, ne pas relancer", code=3, commit=head)
        taken.number = 1
        raise taken
    raise DecisionError(f"HEAD ({head[:12]}) suit maintenant {rel}, créé ailleurs entre-temps : à vérifier avant toute "
                        f"relance", code=3)


def add_series(decisions, series, message_args, subject, wait=DEFAULT_WAIT, index=None):
    """Le geste entier ; rend (numéro, hash court, hash complet, chemin du fichier créé ou None). Avec `index`
    (le texte de --index), la ligne « - Série <n> — <titre> (<index>) » s'ajoute à la fin du bloc de l'index,
    dans le fichier de travail et dans le blob commité, sous le même verrou et dans le même commit que la
    série ; sans un seul bloc d'index dans l'un ou l'autre, refus avant toute écriture, sauf dans un HEAD qui
    avance pendant le commit : arrêt en code 3, la série et sa ligne écrites mais non commitées."""
    check_git_version()
    real, top, rel = target(decisions)
    title, body = read_series(series)
    absent = not os.path.lexists(real) and head_state(top, rel) is None
    if absent:
        # Un refus sûr dès maintenant, sans fichier de verrou ; tout se relit sous le verrou (`check_repo`). Avec ou
        # sans --index : un fichier porté ailleurs dans le dépôt se dit tel quel.
        check_creation(top, rel, real)
    if index is not None and not absent and real.is_file() and not real.is_symlink():
        # Un refus sûr dès maintenant, sans fichier de verrou ; tout se relit sous le verrou. Un fichier à créer
        # reçoit son bloc d'index à la création (`check_creation`).
        with_index_line(real.read_bytes().decode("utf-8", "replace"), "", rel)
    handle = take_lock(top, wait)
    try:
        mode, head, head_blob, head_text, creating = check_repo(top, rel, real)
        if creating:
            return (*create_with_series(top, rel, real, mode, head, head_text, title, body, message_args, subject,
                                        index), real)
        if index is not None:
            with_index_line(head_text, "", f"{rel} dans HEAD ({head[:12]})")
        for _ in range(WRITE_TRIES):
            current = real.read_bytes().decode("utf-8")
            if not numbers(head_text) <= numbers(current):
                raise DecisionError(f"{rel} n'a plus toutes les séries de HEAD (lu pendant qu'une autre discussion "
                                    f"l'écrivait ?){WRITTEN}")
            n = max(numbers(current) | numbers(head_text) | {0}) + 1
            block = [f"## Série {n} — {title} ({time.strftime('%d/%m/%Y')})", "", *body]
            line = None if index is None else index_line(n, title, index)
            base = current if line is None else with_index_line(current, line, rel)
            if write_if_unchanged(real, current, appended(base, block)):
                break
        else:
            raise DecisionError(f"{rel} a changé à chaque essai entre la lecture et l'écriture{WRITTEN}")
        # La série est écrite : une erreur de git (code 1 de `git()`, « rien n'est écrit ») se redit en
        # code 3, avec ce qui est vrai à ce moment, pour qu'une relance n'ajoute pas la série une seconde fois.
        written = "" if line is None else " avec sa ligne d'index"
        phase = {"text": f"la série {n} reste écrite dans {rel}{written}, non commitée", "commit": None}
        try:
            return (*commit_series(top, rel, mode, head, head_blob, head_text, block, n, message_args, subject, phase,
                                   line), None)
        except BaseException as err:
            # Toute erreur, une erreur du système (disque plein, droits) ou de décodage comme une erreur de git
            # ou une interruption (Ctrl-C, SIGTERM et SIGHUP que `main` change en SystemExit), se redit en
            # code 3 : la série est écrite, et le message dit ce qui reste (l'astuce de réparation de l'index
            # quand HEAD a déjà pris la série).
            if not isinstance(err, DecisionError) or err.code != 3:
                if isinstance(err, DecisionError):
                    reason = str(err).removesuffix(WRITTEN)
                elif isinstance(err, (KeyboardInterrupt, SystemExit)):
                    reason = f"interrompu ({type(err).__name__})"
                else:
                    reason = f"{type(err).__name__} : {err}"
                err = DecisionError(f"{reason} ; {phase['text']}", code=3)
            err.commit, err.number = phase["commit"], n
            raise err
    finally:
        release(handle)


def create_with_series(top, rel, real, mode, head, head_text, title, body, message_args, subject, index=None):
    """Sous le verrou : crée `real` (son dossier de chantier au besoin), titré de `head_text` (le titre et le
    bloc d'index vide, `check_creation`) et suivi de la série 1, puis le commite comme une série
    (`commit_series`) ; rend (1, hash court, hash complet). Avec `index` (le texte de --index), la ligne
    « - Série 1 — <titre> (<index>) » est dans le bloc d'index du fichier écrit et du blob commité. Une
    création ratée avant le commit est défaite (`undo_creation`, code 4) quand le fichier porte encore ses
    seuls octets ; sinon code 3, le fichier laissé."""
    block = [f"## Série 1 — {title} ({time.strftime('%d/%m/%Y')})", "", *body]
    if index is not None:
        # Le texte de départ porte déjà la ligne : le fichier écrit, le blob commité et la comparaison de
        # `refuse_taken` et d'`undo_creation` en partent tous.
        head_text = with_index_line(head_text, index_line(1, title, index), rel)
    written = appended(head_text, block)
    made = []
    try:
        make_dirs(top, real.parent, made)
        linked = link_new(real, written)
    except OSError as err:
        raise DecisionError(f"écriture impossible ({type(err).__name__} : {err}) ; {undone_text(rel, made)}",
                            code=UNDONE)
    if not linked:
        kept = remove_dirs(made)
        raise DecisionError(f"{rel} est apparu pendant la création (écrit hors de ce script) : laissé tel quel"
                            f"{' ; dossier gardé : ' + ', '.join(map(str, kept)) if kept else ''}{WRITTEN}")
    # Avant le commit, une erreur défait la création ; après, elle se redit seulement (`phase["commit"]`).
    phase = {"text": f"création de {rel} ratée avant son commit", "commit": None}
    try:
        return commit_series(top, rel, mode, head, None, head_text, block, 1, message_args, subject, phase)
    except BaseException as err:
        # Toute erreur, interruption comprise (Ctrl-C, SIGTERM et SIGHUP que `main` change en SystemExit), finit
        # ici par une DecisionError qui dit ce qui reste : jamais une trace au code 1, « rien n'est écrit ».
        if isinstance(err, DecisionError):
            reason = str(err).removesuffix(WRITTEN)
        elif isinstance(err, (KeyboardInterrupt, SystemExit)):
            reason = f"interrompu ({type(err).__name__})"
        else:
            reason = f"{type(err).__name__} : {err}"
        if isinstance(err, DecisionError) and err.commit:
            # Un commit d'une autre discussion a pris la série 1 de ce lancement : rien à défaire.
            raise err
        if phase["commit"] is not None:
            # Commité : jamais défait (le reste à vérifier est dans le message).
            if not isinstance(err, DecisionError) or err.code != 3:
                err = DecisionError(f"{reason} ; {phase['text']}", code=3)
            err.commit, err.number = phase["commit"], 1
            raise err
        undone, note = undo_creation(top, rel, real, written)
        if not undone:
            failed = DecisionError(f"{reason} ; {note}", code=3)
            failed.number = 1
            raise failed
        raise DecisionError(f"{reason} ; {undone_text(rel, made)}", code=UNDONE)


def undone_text(rel, made):
    """Ce que dit une création défaite, après le retrait des dossiers créés par ce lancement."""
    kept = remove_dirs(made)
    return f"création défaite : {rel} n'est pas laissé" + (
        f", mais un dossier créé est gardé, il porte autre chose : {', '.join(map(str, kept))}" if kept else "")


def make_dirs(top, folder, made):
    """Crée les dossiers manquants de `folder`, sous `top`, et ajoute à `made` chacun de ceux que ce lancement
    a créés, du plus haut au plus bas, dès sa création (une erreur en route les y laisse ; un dossier créé
    entre-temps par un autre n'en est pas)."""
    missing = []
    while not folder.is_dir() and folder != top and top in folder.parents:
        missing.append(folder)
        folder = folder.parent
    for folder in reversed(missing):
        try:
            folder.mkdir()
        except FileExistsError:
            continue
        made.append(folder)


def remove_dirs(made):
    """Retire les dossiers créés par ce lancement, du plus bas au plus haut, seulement s'ils sont vides
    (`rmdir`) ; rend ceux qui restent, constatés après."""
    for folder in reversed(made):
        try:
            folder.rmdir()
        except OSError:
            pass
    return [folder for folder in made if os.path.lexists(folder)]


def link_new(path, text):
    """Crée `path` avec `text` par un fichier voisin lié à son nom (`os.link`), qui n'écrase jamais un
    fichier ou un lien posé entre-temps : rend False dans ce cas, sans rien changer."""
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".decision-", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(text.encode("utf-8"))
            handle.flush()
            os.fsync(handle.fileno())
        # `mkstemp` crée en 0600 : le fichier prend le mode d'un fichier neuf (0666 moins le umask).
        mask = os.umask(0)
        os.umask(mask)
        os.chmod(tmp, 0o666 & ~mask)
        try:
            os.link(tmp, path)
        except FileExistsError:
            return False
        return True
    finally:
        # Le fichier voisin seul : une erreur ici ne doit pas faire croire que le fichier n'est pas posé.
        try:
            os.unlink(tmp)
        except OSError:
            pass


def undo_creation(top, rel, real, written):
    """Retire le fichier créé par ce lancement, seulement s'il porte encore ses seuls octets (`written`) et
    que ni HEAD ni l'index partagé ne le suivent : mis de côté sous un nom privé, comparé, puis supprimé, ou
    remis à son nom s'il a changé ; rend (retiré, constaté après ; ce qui est laissé, sinon)."""
    try:
        if head_state(top, rel) is not None or out(top, "ls-files", "--", rel):
            return False, f"{rel} est laissé tel quel : HEAD ou l'index le suivent maintenant, à vérifier avant toute relance"
    except DecisionError as err:
        return False, f"{rel} est laissé tel quel : son suivi ne se lit pas ({err}), à vérifier avant toute relance"
    # Un nom neuf, pris par `mkstemp` : le renommage ne remplace que ce fichier vide de ce lancement.
    try:
        fd, aside = tempfile.mkstemp(dir=real.parent, prefix=".decision-retrait-", suffix=".tmp")
        os.close(fd)
        aside = Path(aside)
    except OSError as err:
        return False, f"{rel} est laissé, sa série 1 écrite et non commitée : il ne se met pas de côté ({err})"
    try:
        os.replace(real, aside)
    except OSError as err:
        aside.unlink(missing_ok=True)
        return False, f"{rel} est laissé, sa série 1 écrite et non commitée : il ne se met pas de côté ({err})"
    try:
        same = aside.read_bytes() == written.encode("utf-8")
    except OSError:
        same = False
    if same:
        os.unlink(aside)
        if os.path.lexists(real):
            return False, (f"la série 1 de ce lancement est retirée, mais un autre fichier a pris sa place à {rel} : "
                           f"laissé tel quel, à vérifier")
        return True, ""
    try:
        os.link(aside, real)
        os.unlink(aside)
        return False, (f"{rel} est laissé : il porte autre chose que la série de ce lancement (sa série 1 y reste "
                       f"écrite, non commitée)")
    except OSError as err:
        return False, f"{rel} a changé pendant la création et reste sous {aside} ({err})"


def wait_from_env():
    value = os.environ.get("DECISION_ATTENTE", "")
    try:
        wait = float(value) if value else DEFAULT_WAIT
    except ValueError:
        raise DecisionError(f"DECISION_ATTENTE doit être un nombre de secondes, pas « {value} »", code=2)
    if not 0 <= wait <= 600:
        raise DecisionError(f"DECISION_ATTENTE hors de 0 à 600 s : {value}", code=2)
    return wait


def main(argv):
    if argv[:1] in (["--aide"], ["-h"], ["--help"]):
        print(__doc__)
        return 0
    # Les deux chemins, puis -m ou -F et sa valeur, et --index et son texte, ces deux options dans un ordre
    # quelconque : la valeur d'une option se prend telle quelle, même si elle ressemble à une option.
    positional, options, k = [], {}, 0
    while k < len(argv):
        if len(positional) == 2 and argv[k] in {"-m", "-F", "--index"} and k + 1 < len(argv):
            key = "--index" if argv[k] == "--index" else "message"
            if key in options:
                positional.append(argv[k])
                break
            options[key] = (argv[k], argv[k + 1])
            k += 2
        else:
            positional.append(argv[k])
            k += 1
    if len(positional) != 2 or "message" not in options:
        print("\n".join(USAGE), file=sys.stderr)
        return 2
    decisions, series = positional
    flag, value = options["message"]
    index = options["--index"][1] if "--index" in options else None
    # Le texte entre tel quel dans une ligne du fichier : une ligne imprimable (ni fin ni séparateur de ligne, ni
    # caractère de contrôle ou invisible : `str.isprintable`), 300 signes au plus.
    if index is not None and (not index.strip() or not index.isprintable() or len(index) > INDEX_TEXT_MAX):
        print(f"ÉCHEC : le texte de --index est vide, trop long (plus de {INDEX_TEXT_MAX} signes) ou porte une fin de "
              f"ligne ou un caractère non imprimable : une seule ligne, les tickets ou sujets que la série régit",
              file=sys.stderr)
        return 2
    if flag == "-F":
        message = Path(value)
        try:
            text = message.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as err:
            print(f"ÉCHEC : fichier du message illisible ({value}) : {err}", file=sys.stderr)
            return 2
        message_args = ["-F", str(message.resolve())]
    else:
        text = value
        message_args = ["-m", value]
    if not text.strip():
        print("ÉCHEC : message vide", file=sys.stderr)
        return 2
    subject = next(line.strip() for line in text.splitlines() if line.strip())
    # SIGTERM et SIGHUP (l'arrêt de la commande ou de la session) deviennent SystemExit : une création en
    # cours se défait alors comme sur Ctrl-C, au lieu de laisser un fichier non suivi.
    def stop(signum, _frame):
        raise SystemExit(128 + signum)
    for name in ("SIGTERM", "SIGHUP"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), stop)
    try:
        n, short, _, created = add_series(decisions, series, message_args, subject, wait_from_env(), index)
    except DecisionError as err:
        if err.commit:
            print(f"Série {err.number} : commit {err.commit[:12]} (reste à vérifier : voir le message d'échec)")
        print(f"ÉCHEC : {err}", file=sys.stderr)
        return err.code
    print(f"Série {n} : commit {short}" + (f" (fichier créé : {created})" if created else ""))
    # Après l'écriture et le commit, jamais avant : l'avertissement ne change ni le code de sortie, ni ce qui
    # est écrit, ni l'ordre des écritures.
    unreferenced = unreferenced_today(series)
    if unreferenced:
        listed = ", ".join(str(n) for n in unreferenced)
        print(TODAY_WARNING.format(lines=f"ligne{'s' if len(unreferenced) > 1 else ''} {listed}"))
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass
    sys.exit(main(sys.argv[1:]))
