#!/usr/bin/env python3
"""Ajoute une entrée en tête du journal de `ETAT_DU_PROJET.md` (sous « ## Journal ») et ne commite qu'elle.

Le fichier de l'entrée : sa première ligne est le titre, nu, sans « ### » et sans date (le script pose
« ### <AAAA-MM-JJ> — <titre> », date du jour) ; puis le corps, lignes vides de bord retirées, 200 lignes au
plus, sans ligne de titre (`#` à `######`, jusqu'à trois espaces devant, suivi d'une espace ou en fin de ligne).
Par exemple :

    Mission « Essai » : 2 tickets faits

    - Ce qui a été fait.

    python3 scripts/journal.py <fichier de l'entrée> -m <message>
    python3 scripts/journal.py <fichier de l'entrée> -F <fichier du message>

Plusieurs discussions écrivent ce journal en même temps : un `git commit -- ETAT_DU_PROJET.md` reprenait
le fichier entier depuis le disque, entrée non commitée d'une autre discussion comprise, et le hook du dépôt
le refuse. Le script fait le geste sur le modèle de `scripts/decision.py`, dont il reprend le code du verrou
et du commit (ses fonctions, importées) :

1. il refuse, avant le verrou et sans rien écrire, une entrée mal formée (titre vide, en « # », qui
   commence par une date ; corps vide, de plus de 200 lignes, qui porte
   une ligne de titre, même précédée de trois espaces ; titre ou corps qui porte un caractère de contrôle
   autre que la tabulation, ou un séparateur de ligne ou de paragraphe ; un BOM en tête du fichier est
   ignoré), et un
   lancement hors du clone principal : le dépôt est celui du dossier courant, et dans un worktree lié le
   message donne le clone principal, où le journal se tient sur la branche de travail ;
2. il prend le verrou de `decision.py` (`decisions.lock`, dans le dossier git commun : les deux scripts
   remplacent HEAD et l'index, un seul verrou les sérialise ; `DECISION_ATTENTE` change son délai), puis
   refuse un index qui porte déjà quelque chose, une opération git en cours, et un `ETAT_DU_PROJET.md`
   absent, non suivi dans HEAD, retiré de l'index ou lien symbolique ;
3. il refuse, sans rien écrire, un fichier (de l'arbre de travail ou de HEAD) qui n'a pas exactement une
   ligne « ## Journal », un fichier de l'arbre de travail qui a moins de lignes « ### » que HEAD ou n'a plus
   sa dernière ligne non vide (lu pendant qu'une autre discussion l'écrivait), et une entrée dont la ligne de
   titre, à n'importe quelle
   date, est déjà dans l'un ou l'autre : c'est ce qui interdit le doublon, à une relance comme après un
   code 3, même un autre jour ; une entrée restée dans l'arbre seulement se commite alors à la main (le
   message dit comment) ;
4. il insère l'entrée dans le fichier de l'arbre de travail, juste sous « ## Journal » et sa ligne vide,
   suivie d'une ligne vide ; les lignes non commitées d'une autre discussion restent où elles sont.
   L'écriture passe par un fichier voisin renommé, recommencée (trois fois au plus) si le fichier change
   entre la lecture et le renommage ;
5. il commite le texte de HEAD où la même entrée est insérée au même endroit, par un index privé où le hook
   pre-commit tourne, puis remplace HEAD et l'index partagé ensemble (`commit_tree` et
   `swap_head_and_index` de `decision.py`). Un HEAD qui a bougé fait reposer l'entrée sur le nouveau, trois
   fois au plus, sauf s'il n'a plus un seul « ## Journal », ou s'il porte déjà son titre (code 3) : quand il
   porte le bloc entier de ce lancement (sa ligne de titre du jour, la ligne vide et le corps), le commit d'une
   autre discussion a pris l'entrée écrite sur le disque, elle est commitée et le message dit de ne pas
   relancer (« commit <hash> » de ce HEAD sur la sortie) ; sinon l'entrée reste écrite dans l'arbre, non
   commitée, à vérifier ;
6. il rend « commit <hash> », le hash court du commit que `git commit-tree` a fait.

Jamais `git commit`, `reset`, `restore` ni `checkout`. Codes : 0 entrée commitée, 1 refus sans rien
écrire, 2 mauvais arguments, 3 à vérifier avant toute relance (entrée écrite mais non commitée, ou
commitée avec un reste à vérifier : le message le dit). Sans dépendance hors de la bibliothèque standard.
"""

import os
import re
import signal
import sys
import time
from pathlib import Path

# `decision.py`, à côté de ce script, porte le verrou et le commit : chemin ajouté à la main (un lancement par
# `python3 -I` n'ajoute pas le dossier du script).
sys.path.insert(0, str(Path(__file__).resolve().parent))
from decision import (COMMIT_TRIES, IN_PROGRESS, WRITE_TRIES, WRITTEN, DecisionError,  # noqa: E402
                      check_git_version, commit_tree, git, head_state, main_clone, out, release,
                      staged_names, swap_head_and_index, take_lock, wait_from_env, write_if_unchanged)

USAGE = [line.strip() for line in __doc__.splitlines() if line.strip().startswith("python3 scripts/")]
NAME = "ETAT_DU_PROJET.md"
JOURNAL = "## Journal"
MAX_BODY = 200
WHAT = "l'entrée"
# Une ligne de titre Markdown (jusqu'à trois espaces devant) : dans le corps, elle couperait l'entrée ou
# doublerait « ## Journal ».
HEADING = re.compile(r" {0,3}#{1,6}(\s|$)")
# Un titre qui commence par une date : le script pose la sienne.
DATED = re.compile(r"\d{4}-\d{2}-\d{2}")
# La ligne de titre d'une entrée du journal, à n'importe quelle date : « ### <AAAA-MM-JJ> — <titre> ».
ENTRY_LINE = re.compile(r"### \d{4}-\d{2}-\d{2} — (.*)")
# Les caractères refusés dans le titre et le corps : ceux de contrôle (sauf la tabulation ; un retour chariot isolé
# compris) et les séparateurs de ligne ou de paragraphe, que `str.splitlines` ou un lecteur Markdown coupent et que
# la recherche d'un doublon ne verrait pas. Les espaces (insécables comprises) passent.
BAD_BODY = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029]")


def read_entry(path):
    """(titre, lignes du corps) du fichier de l'entrée ; DecisionError (code 1) s'il est mal formé."""
    try:
        # Lu en octets : `read_text` changerait un retour chariot isolé en fin de ligne.
        text = Path(path).read_bytes().decode("utf-8-sig")
    except (OSError, UnicodeDecodeError) as err:
        raise DecisionError(f"fichier de l'entrée illisible ({path}) : {err}{WRITTEN}")
    lines = text.replace("\r\n", "\n").split("\n")
    while lines and not lines[0].strip():
        lines.pop(0)
    title = lines.pop(0).strip() if lines else ""
    while lines and not lines[0].strip():
        lines.pop(0)
    while lines and not lines[-1].strip():
        lines.pop()
    errors = []
    if not title:
        errors.append("titre vide (la première ligne du fichier)")
    elif title.startswith("#"):
        errors.append("le titre s'écrit nu, sans « ### » : le script pose « ### <date> — »")
    elif DATED.match(title):
        errors.append("le titre s'écrit sans date : le script pose celle du jour")
    elif BAD_BODY.search(title):
        errors.append("le titre porte un caractère de contrôle ou un séparateur de ligne")
    if not lines:
        errors.append("corps vide")
    elif len(lines) > MAX_BODY:
        errors.append(f"corps de {len(lines)} lignes, plus de {MAX_BODY}")
    headings = [line for line in lines if HEADING.match(line)]
    if headings:
        errors.append(f"ligne de titre dans le corps : « {headings[0]} »")
    if any(BAD_BODY.search(line) for line in lines):
        errors.append("le corps porte un caractère de contrôle ou un séparateur de ligne")
    if errors:
        raise DecisionError("entrée refusée : " + " ; ".join(errors) + WRITTEN)
    return title, lines


def split_lines(text):
    """Les lignes de `text`, fins de ligne gardées, coupées sur « \\n » seulement (pas sur les séparateurs que
    coupe `str.splitlines`), et les mêmes lignes nues."""
    lines = [line + "\n" for line in text.split("\n")]
    lines[-1] = lines[-1][:-1]
    if not lines[-1]:
        lines.pop()
    return lines, [line.rstrip("\n").rstrip("\r").rstrip() for line in lines]


def on_disk(real, heading):
    """Vrai si le fichier de l'arbre porte une ligne de titre de l'entrée, ou ne se lit pas (dans le doute,
    elle est écrite)."""
    try:
        return ENTRY_LINE.fullmatch(heading).group(1) in titles(real.read_bytes().decode("utf-8", "replace"))
    except OSError:
        return True


def entries(text):
    """Le nombre de lignes « ### » de `text`."""
    return sum(line.startswith("### ") for line in split_lines(text)[1])


def titles(text):
    """Les titres (sans la date) des lignes « ### <date> — <titre> » de `text`."""
    return {m.group(1) for line in split_lines(text)[1] if (m := ENTRY_LINE.fullmatch(line))}


def inserted(text, heading, body, where, in_tree=False):
    """`text` où l'entrée (sa ligne de titre, une ligne vide, son corps, puis une ligne vide quand une suite
    vient après) est insérée juste sous la ligne « ## Journal » et sa ligne vide, à la fin de ligne de cette
    ligne (CRLF ou LF) ; aucun autre octet ne change. DecisionError (code 1) si le texte n'a pas exactement une
    ligne « ## Journal », ou s'il porte déjà une ligne de titre de l'entrée, à n'importe quelle date ; avec
    `in_tree` (le fichier de l'arbre de travail), le message dit comment commiter l'entrée restée là."""
    lines, bare = split_lines(text)
    found = [k for k, line in enumerate(bare) if line == JOURNAL]
    if len(found) != 1:
        raise DecisionError(f"{where} porte {len(found)} ligne(s) « {JOURNAL} » au lieu d'une : l'entrée n'a pas de "
                            f"place sûre{WRITTEN}")
    title = ENTRY_LINE.fullmatch(heading).group(1)
    if title in titles(text):
        remedy = (" ; si elle y est restée d'un lancement en code 3 sans être dans HEAD, la commiter à la main : son "
                  "seul morceau indexé (git add -p, ou un patch et git apply --cached), puis git commit -F <fichier> "
                  "avec la marque « # index vérifié »") if in_tree else ""
        raise DecisionError(f"{where} porte déjà une entrée « ### <date> — {title} » (commitée, ou écrite par un "
                            f"lancement d'avant resté en code 3) : à vérifier, elle n'est pas écrite une seconde "
                            f"fois{remedy}{WRITTEN}")
    ending = lines[found[0]]
    # La fin de ligne de « ## Journal » ; en dernière ligne sans fin de ligne, celle du texte.
    newline = "\r\n" if ending.endswith("\r\n") or (not ending.endswith("\n") and "\r\n" in text) else "\n"
    k = found[0] + 1
    if k < len(lines) and not bare[k]:
        k += 1
    head = "".join(lines[:k])
    if not head.endswith("\n"):
        # « ## Journal » en dernière ligne, sans fin de ligne.
        head += newline
    if k == found[0] + 1:
        # Pas de ligne vide sous le titre : l'entrée en reçoit une.
        head += newline
    rest = "".join(lines[k:])
    return head + newline.join([heading, "", *body]) + newline + (newline if rest else "") + rest


def repository():
    """La racine du clone principal où le script tourne (le dossier courant) ; DecisionError ailleurs."""
    found = git(None, "rev-parse", "--show-toplevel", check=False)
    if found.returncode != 0:
        raise DecisionError(f"le dossier courant n'est pas dans un dépôt git{WRITTEN}")
    top = Path(found.stdout.decode("utf-8").strip()).resolve()
    git_dir = Path(out(top, "rev-parse", "--absolute-git-dir")).resolve()
    common = Path(out(top, "rev-parse", "--path-format=absolute", "--git-common-dir")).resolve()
    if git_dir != common:
        root = main_clone(common)
        where = (f"relancer depuis le clone principal, {root}" if root is not None
                 else "racine du clone principal introuvable")
        raise DecisionError(f"{top} est un worktree lié : le journal de {NAME} se tient dans le clone principal, sur "
                            f"la branche de travail ; {where}{WRITTEN}")
    return top


def check_state(top, real):
    """Sous le verrou : refuse un index non vide, une opération en cours, un fichier absent, lien, non suivi
    dans HEAD ou retiré de l'index ; rend (mode, HEAD, blob, texte de HEAD)."""
    staged = staged_names(top)
    if staged:
        raise DecisionError("l'index porte déjà des changements, qu'un commit d'autrui prendrait avec l'entrée : "
                            f"{', '.join(staged)}{WRITTEN}")
    for name in IN_PROGRESS:
        if Path(out(top, "rev-parse", "--path-format=absolute", "--git-path", name)).exists():
            raise DecisionError(f"une opération git est en cours ({name}){WRITTEN}")
    if real.is_symlink() or not real.is_file():
        raise DecisionError(f"{real} n'est pas un fichier ordinaire présent dans l'arbre{WRITTEN}")
    state = head_state(top, NAME)
    if state is None:
        raise DecisionError(f"{NAME} n'est pas suivi dans HEAD : le commiter d'abord{WRITTEN}")
    entry = out(top, "ls-files", "-s", "--", NAME).split()
    if not entry:
        raise DecisionError(f"{NAME} n'est plus dans l'index (retiré par une autre discussion ?){WRITTEN}")
    return (entry[0], *state)


def commit_entry(top, mode, head, head_blob, head_text, heading, body, message_args, subject, phase):
    """Commite l'entrée sur HEAD, sans l'index partagé, puis remplace HEAD et l'index ensemble ; reprend sur
    un HEAD qui a bougé. Rend le hash court, lu sous la phase « commitée » (un échec de sa lecture se redit en
    code 3, le commit nommé)."""
    for _ in range(COMMIT_TRIES):
        base = inserted(head_text, heading, body, f"{NAME} dans HEAD ({head[:12]})")
        blob = git(top, "hash-object", "-w", "--no-filters", "--stdin",
                   data=base.encode("utf-8")).stdout.decode("utf-8").strip()
        tree = commit_tree(top, NAME, mode, head, blob, phase, WHAT)
        new = out(top, "commit-tree", tree, "-p", head, *message_args)
        if swap_head_and_index(top, NAME, mode, head, head_blob, blob, new, subject, phase, WHAT):
            phase["text"] = f"l'entrée est commitée ({new[:12]}), mais sa vérification a échoué : à vérifier"
            return out(top, "rev-parse", "--short", new)
        state = head_state(top, NAME)
        if state is None:
            raise DecisionError(f"{NAME} n'est plus suivi dans le nouveau HEAD ; {phase['text']}", code=3)
        head, head_blob, head_text = state
        title = ENTRY_LINE.fullmatch(heading).group(1)
        if title in titles(head_text):
            block = "\n".join([heading, "", *body])
            if block in head_text.replace("\r\n", "\n"):
                # Le commit d'une autre discussion a pris l'entrée écrite sur le disque : elle est commitée.
                raise DecisionError(f"HEAD a avancé pendant le commit ({head[:12]}) et porte déjà l'entrée « {heading} » "
                                    f"de ce lancement, prise par le commit d'une autre discussion : elle est commitée, ne "
                                    f"pas relancer", code=3, commit=head)
            raise DecisionError(f"HEAD a avancé pendant le commit ({head[:12]}) et porte une entrée « ### <date> — {title} » "
                                f"qui n'est pas celle de ce lancement ; {phase['text']}", code=3)
    raise DecisionError(f"HEAD a bougé à chaque essai ({COMMIT_TRIES}) ; {phase['text']}", code=3)


def add_entry(entry, message_args, subject, wait):
    """Le geste entier ; rend le hash court du commit."""
    check_git_version()
    title, body = read_entry(entry)
    top = repository()
    real = top / NAME
    heading = f"### {time.strftime('%Y-%m-%d')} — {title}"
    handle = take_lock(top, wait)
    try:
        mode, head, head_blob, head_text = check_state(top, real)
        # Refus sûrs, avant toute écriture : la forme de HEAD, et l'entrée déjà commitée.
        inserted(head_text, heading, body, f"{NAME} dans HEAD ({head[:12]})")
        # Compter, pas comparer : un titre retouché dans l'arbre sans commit ne fait pas refuser.
        committed = entries(head_text)
        # Et la dernière ligne non vide de HEAD : une lecture coupée perd la fin du fichier, que des entrées non
        # commitées d'une autre discussion, en tête, ne compensent pas.
        last = next((line for line in reversed(split_lines(head_text)[1]) if line), None)
        # Dès l'écriture de l'entrée, toute erreur se redit en code 3, pour qu'une relance ne l'écrive pas deux fois.
        phase = {"text": f"l'entrée reste écrite dans {NAME}, non commitée : à vérifier avant toute relance",
                 "commit": None, "written": False, "writing": False}
        try:
            for _ in range(WRITE_TRIES):
                try:
                    current = real.read_bytes().decode("utf-8")
                except (OSError, UnicodeDecodeError) as err:
                    raise DecisionError(f"{NAME} ne se lit pas ({err}) : lu pendant qu'une autre discussion l'écrivait ?"
                                        f"{WRITTEN}")
                lines = split_lines(current)[1]
                if entries(current) < committed or (last is not None and last not in lines):
                    raise DecisionError(f"{NAME} a moins de lignes « ### » que dans HEAD ({entries(current)} contre "
                                        f"{committed}) ou n'a plus sa dernière ligne : lu pendant qu'une autre "
                                        f"discussion l'écrivait, ou des entrées retirées sans commit ; à vérifier"
                                        f"{WRITTEN}")
                new_text = inserted(current, heading, body, NAME, in_tree=True)
                phase["writing"] = True
                if write_if_unchanged(real, current, new_text):
                    phase["written"] = True
                    break
                phase["writing"] = False
            else:
                raise DecisionError(f"{NAME} a changé à chaque essai entre la lecture et l'écriture{WRITTEN}")
            return commit_entry(top, mode, head, head_blob, head_text, heading, body, message_args, subject, phase)
        except BaseException as err:
            # Un arrêt entre le renommage et la marque : l'entrée sur le disque fait foi (illisible : écrite).
            if not phase["written"] and not (phase["writing"] and on_disk(real, heading)):
                if isinstance(err, (DecisionError, KeyboardInterrupt, SystemExit)):
                    raise
                raise DecisionError(f"{type(err).__name__} : {err}{WRITTEN}") from err
            if not isinstance(err, DecisionError) or err.code != 3:
                if isinstance(err, DecisionError):
                    reason = str(err).removesuffix(WRITTEN)
                elif isinstance(err, (KeyboardInterrupt, SystemExit)):
                    reason = f"interrompu ({type(err).__name__})"
                else:
                    reason = f"{type(err).__name__} : {err}"
                err = DecisionError(f"{reason} ; {phase['text']}", code=3)
            err.commit = err.commit or phase["commit"]
            raise err
    finally:
        release(handle)


def main(argv):
    if argv[:1] in (["--aide"], ["-h"], ["--help"]):
        print(__doc__)
        return 0
    if len(argv) != 3 or argv[1] not in ("-m", "-F"):
        print("\n".join(USAGE), file=sys.stderr)
        return 2
    entry, flag, value = argv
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

    def stop(signum, _frame):
        raise SystemExit(128 + signum)
    for name in ("SIGTERM", "SIGHUP"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), stop)
    try:
        short = add_entry(entry, message_args, subject, wait_from_env())
    except DecisionError as err:
        if err.commit:
            print(f"commit {err.commit[:12]} (reste à vérifier : voir le message d'échec)")
        print(f"ÉCHEC : {err}", file=sys.stderr)
        return err.code
    print(f"commit {short}")
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass
    sys.exit(main(sys.argv[1:]))
