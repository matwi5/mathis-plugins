#!/usr/bin/env python3
"""Contrôles d'un plugin du dépôt, dans l'ordre, arrêtés au premier échec (sauf l'arbre « Architecture », et
les contrôles statiques de --quick, tous passés avant un seul verdict).

    scripts/check.sh <plugin>...           tous les contrôles des plugins nommés (scripts\\check.cmd sous Windows)
    scripts/check.sh --all                 tous les plugins (et la sonde, et la suite Python du dépôt)
    scripts/check.sh sonde                 la sonde des événements du moteur (scripts/sonde/) : export, API, tsc, tests
    scripts/check.sh scripts               la suite Python du dépôt (scripts/tests, unittest), sans l'app desktop,
                                           sur une copie de l'arbre commitée ; verte, son empreinte (le pre-commit la saute)
    scripts/check.sh <plugin> --no-desktop sans le Claude Code de l'app desktop (poste sans l'app)
    scripts/check.sh --staged              le hook pre-commit : les plugins dont un fichier est indexé
    scripts/check.sh --fix <plugin>...     réécrit l'arbre « Architecture » du README (conflit de fusion dans son bloc résolu par
                                           l'union des deux côtés, lignes en double retirées ; refus, README inchangé, quand deux
                                           commentaires diffèrent, qu'une ligne hors de hooks/ et de tests/ n'est que d'un côté
                                           ou que des marques sont mal appariées, procédure à la main de docs/check-sh.md) et
                                           retire les blocs /** */ détachés (sauf un ajout glissé sous un
                                           commentaire de HEAD, qu'il signale), sans rien contrôler
    scripts/check.sh --test <fichier>... <plugin>  ces seuls fichiers de test (nom nu ou chemin), terminal seulement,
                                           après la règle des caractères invisibles sur le plugin et ces fichiers,
                                           et celle des renvois aux tickets sur ceux de ces fichiers qui sont dans le plugin
    scripts/check.sh --test <fichier>... --contre <ref> <plugin>  ces tests contre hooks/ du plugin à <ref>, sans toucher à l'arbre
    scripts/check.sh --test <fichier>... --hooks-de <dossier> <plugin>  ces tests contre un hooks/ pris dans un dossier de
                                           travail (sous la racine du dépôt ou CLAUDE_JOB_DIR, fichiers ordinaires seulement),
                                           sans rien écrire dans l'arbre, l'index ni le dossier
    scripts/check.sh --quick <plugin>...   pré-contrôle rapide : contrôles statiques (tous passés avant un seul verdict qui
                                           nomme chaque échec), tsc, tests Node et fichiers de test touchés face à HEAD
    scripts/check.sh --tsc <plugin>...     le seul `tsc` des plugins (types du moteur copiés dans un worktree)
    scripts/check.sh --resume [--quick|--test …] <plugin>...  les mêmes contrôles, sortie courte : le verdict, la ligne
                                           « ÉCHEC : … » (tests en échec, journal gardé), les avertissements et le relevé
                                           « à relire avant commit » ; même code de sortie (au lieu d'un tube, que le hook refuse) ;
                                           les lignes de la file d'attente des suites complètes s'impriment quand même tout de suite

Les contrôles d'un plugin, chacun seulement s'il s'applique :
1. pas de renvoi aux tickets ni aux dossiers de travail (`travail/`, absent de la version publique) ;
2. l'arbre « Architecture » du README cite chaque fichier de `hooks/` et de `tests/` (`--fix` l'écrit,
   en gardant le commentaire de chaque ligne existante), chaque ligne de `hooks/` avec un commentaire,
   et chaque ligne de `tests/` que le README à HEAD n'avait pas sans commentaire aussi : un fichier
   absent ou une telle ligne nue est signalé sans couper les contrôles suivants, et la commande échoue
   à la fin ;
   les termes retirés du plugin (`termes-retires.txt`, une version et un terme par ligne) sont absents
   de son README, de ses consignes (`hooks/`, `skills/`, `commands/`, `reference/`, hors fichiers de
   test), de ses types (`types/*.d.ts`), de sa règle (`config/rules/<plugin>.md`) et des entrées de son
   CHANGELOG plus récentes que la version qui les a retirés, au-delà des sites gardés exprès, admis
   fichier par fichier (`scripts/termes-retires-admis.json`) ;
   un renvoi « section « X » de `<fichier>.md` » de ses fichiers (hors tests et CHANGELOG) et de sa
   règle vers les règles et les références communes (`config/rules/`, `config/reference/`, un nom nu
   lu à côté du fichier qui renvoie ou parmi elles ; depuis une règle commune, un nom nu disparu est
   introuvable) vise un fichier qui existe et un titre X qu'il a ;
   ses fichiers (tests compris) passent les termes de l'export public (`scripts/export_public.py` :
   adresses mail hors de la liste permise, dossiers personnels, termes de la liste privée), contrôle
   sans objet sans ce script ;
   le code (hors `tests/`) n'étale pas une liste dans `Math.min` ou `Math.max` (au-delà de 100 000
   éléments, l'étalement lève une erreur) et n'a pas de bloc `/** */` suivi directement d'un autre
   (le premier ne documente plus rien ; `--fix` le retire et garde le second) ; une ligne `//` d'un `.ts` ou
   `.tsx` (tests compris) absente de `HEAD` ne porte pas de « \\n » littéral suivi d'un blanc et d'un autre
   signe (un texte passé à `patch.py` en argument) ; aucune source `.ts`, `.tsx` ou `.mjs` (tests compris) n'a de
   caractère invisible ou séparateur brut (U+0085, U+2028, U+2029, U+200B à U+200F, U+202A à U+202E,
   U+2060 à U+2069, U+FEFF) : seulement son échappement ; les hooks de flow-board n'insèrent pas
   dans un texte une valeur relue du parcours brute (`${run.title}`, `${run.id}`, `${g.id}`,
   `${…why}`) hors d'une fonction de neutralisation, au-delà des sites admis fichier par fichier
   (`scripts/interpolations-admises.json`) ; un module de `hooks/` n'exporte pas de valeur
   (`function`, `const`, `let`, `class`, `enum`, pas un type) qu'aucun autre fichier de code du
   plugin ne nomme, hors l'entrée `register` de `hooks/register.tsx`, au-delà des exports admis
   fichier par fichier (`scripts/exports-admis.json`) ;
   la taille, en octets, de chaque fichier de code de `hooks/` : en échec au-delà de 1 048 576 octets,
   le plafond du moteur (« is over 1048576 bytes and was not read » : le mod ne se charge plus), en
   avertissement sous 65 536 octets de marge (une ligne « AVERTISSEMENT : … » après le verdict d'une
   réussite, juste avant la ligne « ÉCHEC : … » d'un échec, sans changer le code de sortie) ; le
   pre-commit la mesure sur la version indexée ;
   la forme du CHANGELOG : chaque entrée (`## <version> — <date>`) précédée d'une ligne `---`, versions
   uniques, de la plus récente à la plus ancienne, la première égale à la version de `plugin.json`
   (un séparateur perdu au déplacement d'une entrée n'avait été vu qu'au compte rendu) ;
   la version : une version que la branche a changée (face au point où elle part de `main`, puis
   de `origin/main`) est strictement plus grande que celle de cette référence (une autre discussion
   avait publié le même numéro) ; aucun marqueur « 0.xx.0 » du README écrit avant la dernière montée
   de version (`scripts/bump-version.py` les remplace) ;
   les appels `$.<espace>.<membre>` des hooks existent dans le Claude Code de l'app (les types qu'il
   embarque, décompressés par `zstd`) : une API qu'il ne connaît pas efface le mod dans l'app, et le
   faux moteur des tests ne la voit pas ; sauté avec un avertissement sans l'app ou sans `zstd` ;
3. types : `tsc` d'une version fixée de TypeScript, par npx (aucune installation globale). Les types
   du moteur (`.claude-plugin/types/`, ignorés par git) manquent dans un worktree : ils sont copiés
   depuis le clone principal ;
4. `node --test` des tests Node des skills et du plugin (`skills/**/*.test.mjs`, `tests/**/*.test.mjs` :
   ceux qui lisent les sources, ce que `claude plugin test` ne permet pas) ;
5. `claude plugin test` avec le Claude Code du terminal, puis avec le binaire le plus récent de
   l'app desktop, trouvé ici (Mac et Windows) ; chacun (et celui de --test, --quick et du hook)
   tourne d'abord dans le mode de stockage de flow-board de l'usage réel, le fichier commun des
   missions (en place dans un worktree, sinon sur une copie posée sous un dossier `.claude/`), puis
   relance en `$.store`, sur une copie posée hors de `.claude/`, les fichiers de test qui portent
   « Stockage : les deux modes » (`other_storage_tests`) ; la suite complète prend d'abord le tour de
   la file d'attente du poste (`take_turn` : une seule suite complète à la fois, tous clones et
   worktrees confondus, 60 minutes d'attente au plus, docs/check-sh.md), que les tests ciblés et la
   suite Python ne prennent pas ; à son délai comme à un signal d'arrêt (SIGINT, SIGTERM, SIGHUP, sur POSIX),
   une commande `claude plugin test` reçoit SIGTERM, puis SIGKILL si elle vit encore 10 s après ; après un signal d'arrêt,
   plus rien n'est lancé (« check.py : arrêt demandé (<signal>) ; … », code 128 + le numéro du signal) ;
6.`claude plugin validate` du plugin, puis du dépôt ;
7. les versions des plugins contrôlés citées dans la liste « État » d'ETAT_DU_PROJET.md (fichier
   personnel, lu seulement ; contrôle sans objet sans lui) égales à celles de leur `plugin.json` ;
8. les règles du dépôt, que --quick relit aussi : pas de prénom (« Mathis » seul) dans `config/rules/*.md` ni
   `config/reference/*.md`, un en-tête `paths:` non vide dans chaque `.claude/rules/*.md`, les exceptions
   `!/.claude/settings.json` et `!/.claude/rules/` dans `.gitignore`, un saut Windows sur chaque test de
   `scripts/tests/*.py` qui crée un lien symbolique.

--staged (hook pre-commit, décision « Hook »), tout sur une copie de l'index : d'abord, même pour un commit de
documentation seule, dans un worktree et hors d'une fusion, un avertissement (sans refus, affiché une fois tous
les contrôles passés) pour un fichier indexé qu'un instantané de ticket (`refs/worktree/flow-board/<id>`) porte à
une autre version, avec la commande de repose ; un fichier de décisions indexé (`travail/<sujet>/DECISIONS.md`) changé hors de la branche
principale est refusé (il ne s'écrit que dans le clone principal, par `scripts/decision.py`), sauf une fusion ou une
version égale à celle de la branche principale ; puis les numéros de série de chaque
fichier de décisions indexé, même pour un commit de documentation seule : un titre
« ## Série N » ajouté (face à `HEAD`) avec un numéro déjà pris dans le fichier est refusé, les doublons déjà commités
passent ; puis chaque ticket indexé (`travail/<sujet>/issues/*.md`) qui dit « Zone sensible : oui » porte une
ligne « Recherche » avec une commande et son résultat (sur la ligne, ou dans le bloc de code qui la suit),
sauf un ticket que `HEAD` portait déjà sensible sans elle, et n'a aucune case mal formée hors bloc de code
(seules `- [ ] ` et `- [x] ` sont des cases : `- [x ]`, `- [ x]`, `- []` sont refusées) ; un ticket indexé neuf
(absent de `HEAD` à son chemin et pas renommé, une copie comptant comme neuve ; pendant une fusion arrêtée, un
ticket que la branche fusionnée portait déjà passe ; le hook pre-merge-commit d'une fusion propre ne juge pas ce
point) n'est pas écrit comme fait : ni `Status:` « fait » ou « done », ni case
`- [x] ` hors bloc de code (« Status: ready-for-agent », cases vides), et, s'il dit « très sensible » sur sa
ligne « Zone sensible : oui », il porte une ligne « Invariant relu : … » hors bloc de code ;
puis, même pour un commit de documentation seule et hors d'une fusion, les citations de décisions
(« <id> de `<chemin>/DECISIONS.md` », « série <n> de `…` », et la phrase citée après deux-points ; les
puces « - Série <n> : « … » » d'un bloc « Décisions, mot pour mot (`<chemin>`) : », relues dès que leur
ligne, leur en-tête ou une ligne entre eux change) des
tickets, specs et fichiers de décisions indexés de `travail/` qui touchent une ligne ajoutée ou changée
face à `HEAD` (ou qui borde une ligne retirée) se relisent par `renvois.check_citations` (`citations_added`), le fichier cité lu dans
l'index : une fausse est refusée dans un ticket ou une spec, avertie sans refus dans un fichier de
décisions, sauf une que `HEAD` portait déjà (même citation, même phrase citée entière), même quand sa
ligne change (un critère coché) ; de même, chaque `grep -c … — <n>` d'une ligne « Recherche : » ou
« Tests qui lisent la fonction : » qui touche une ligne que le commit ajoute ou change (pas une ligne qui
borde une suppression) est recompté contre l'index par
`renvois.check_searches` (`searches_added`), sans lancer de commande : un compte faux refuse le commit d'un
ticket ou d'une spec, avertit dans un fichier de décisions, et une ligne déjà commitée n'est jamais recomptée, ni
une recherche que `HEAD` portait déjà (même commande, mêmes comptes) sur une ligne qui change autour d'elle ;
puis, même pour un commit de documentation seule, la version indexée d'une règle ou d'une référence commune,
d'une règle de projet (`.claude/rules/*.md`), de `.gitignore` ou d'un test de `scripts/tests` passe les contrôles
des règles du dépôt (point 8) ;
puis, même pour un commit de documentation seule, une liste d'admis indexée (`scripts/renvois-admis.json`,
`scripts/interpolations-admises.json`, `scripts/termes-retires-admis.json`, `scripts/exports-admis.json`) qui augmente un compte face à `HEAD` (une clé nouvelle comprise) est
refusée, et chaque plugin dont la règle (`config/rules/<plugin>.md`) est indexée, ou dont une liste d'admis
indexée change un compte, passe sur la copie de l'index les contrôles statiques qui les lisent (termes
retirés, renvois admis, valeurs relues brutes, exports morts, renvois de section ; ni `tsc` ni tests) : un commit de la règle seule passait
comme de la documentation ; une règle ou une référence commune indexée (`config/rules/`, `config/reference/`)
fait relire les renvois de section de chaque plugin, son titre ayant pu changer sous eux ; une liste de termes retirés indexée (`plugins/<plugin>/termes-retires.txt`) fait
passer son plugin par ces mêmes contrôles statiques, et rien de plus (ni `validate`, ni `tsc`, ni tests)
quand le commit n'a pas d'autre fichier hors documentation ;
puis la forme du CHANGELOG, la version et
la liste « État » de chaque plugin dont le CHANGELOG ou le `plugin.json` est indexé, même
pour un commit de documentation seule ; puis rien de
plus pour un commit de documentation seule ; sinon, sur une copie de l'index (`git checkout-index`, le
contenu qui part, pas l'arbre de travail), `validate` du dépôt, puis `validate`, `tsc` (pour un plugin qui a un `tsconfig.json`), tests Node
(`node --test` des `*.test.mjs` de `skills/` et `tests/`, qui relisent les sources) et tests du moteur
(terminal seulement) des plugins touchés, hors d'une fusion les seuls fichiers de test choisis face à
l'index (`staged_targets`, aucun quand rien n'est choisi), à une fusion la suite entière : 39 erreurs de types étaient passées inaperçues sur trois
groupes quand le hook ne lançait que `validate` et les tests ; un plugin dont le commit ne change que
des commentaires de `hooks/` (`staged_comment_only`) ne lance de ses tests du moteur que ceux qui
épinglent un texte retiré (ses tests Node tournent tous). Enfin, quand un fichier indexé est sous
`scripts/` (documentation comprise) ou est `plugins/flow-board/hooks/decoupage.ts`, et seulement alors,
la suite Python du dépôt tourne sur la copie de l'index : hors d'une fusion, ses seuls fichiers de test
indexés et ceux du fichier changé (`python_targets`), en un lancement, aucun quand rien n'est choisi ; à
une fusion, `scripts/tests` entier (`decoupage.ts` seul déclencheur, `test_check_tickets.py` seul) ; la
copie est devenue un dépôt git jetable
commité tel quel, sans les variables `GIT_*` du hook ; un test en échec refuse le commit et se nomme ; elle se
saute quand l'index porte exactement les déclencheurs et le contexte d'un passage vert (`check.sh scripts`
ou `--all`, qui tourne sur une copie de l'arbre commitée de même ; empreinte `check-ok/suite-python` :
`suite_passed_already`). Le test avec l'app desktop reste à
`check.sh <plugin>`, avant le push. Un plugin dont tous les contrôles viennent de passer garde
l'empreinte de son dossier (arbre de travail, fichiers ignorés exclus), et celle de son contexte (le
dépôt hors `travail/` et `ETAT_DU_PROJET.md`, les versions de Claude Code et des types du moteur),
chacune seulement si elle n'a pas changé pendant les contrôles ; le hook saute ses contrôles quand
l'index à commiter porte exactement la première (un commit juste après `check.sh`), ou les deux d'un
autre worktree présent du dépôt, lues sans jamais les écrire (la fusion d'un worktree déjà testé vert).
Le hook pre-merge-commit lance `--staged --merge` à la fusion d'une branche qui crée son commit.

Une commande en échec affiche ses lignes d'échec (tests, erreurs de types) avec un peu de contexte,
puis sa fin ; sa sortie entière est écrite dans un fichier temporaire dont le chemin s'affiche. La
ligne « ÉCHEC : … » nomme les tests en échec, et la ligne juste après, ce fichier : les deux dernières lignes de
la sortie, sauf en `--quick`, dont le relevé « à relire avant commit » vient après elles.

Sans dépendance hors de la bibliothèque standard ; Python 3.9 ou plus récent.
"""

import argparse
import ast
import contextlib
import difflib
import errno
import hashlib
import json
import os
import posixpath
import re
import shlex
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
import unicodedata
from collections import Counter
from pathlib import Path
from typing import NamedTuple

try:
    import fcntl
except ImportError:  # Windows
    fcntl = None
    import msvcrt

# Le marqueur « 0.xx.0 » d'une version pas encore connue dans un README, et les lignes dont
# `scripts/bump-version.py` le remplace : une seule règle pour les deux scripts.
from placeholders import PLACEHOLDER, git_show, replaced_lines
import commentaires
# La normalisation et le seuil de `scripts/epingles.py` : un test épingle une phrase qu'il recopie sur
# 30 signes et plus, échappements retirés et blancs comptés pour un (pré-contrôle rapide, `pinned_tests`).
from epingles import MIN as PIN_MIN, fragment as pin_fragment, normal as pin_normal
# Le contrôle des citations de décisions de `scripts/renvois.py`, que le hook lance sur les lignes ajoutées
# des tickets, des specs et des fichiers de décisions (`citations_added`).
import renvois

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
except Exception:
    pass

REPO = Path(__file__).resolve().parent.parent
PLUGINS = REPO / "plugins"
TYPESCRIPT = "typescript@5.9.3"
# Les modules du dépôt hors de la marketplace, contrôlés par leur nom comme un plugin (`tsc` et tests).
TOOLS = {"sonde": REPO / "scripts" / "sonde"}
# Dossiers de l'app desktop qui gardent ses Claude Code embarqués, un sous-dossier par version.
DESKTOP_DIRS = {
    "darwin": Path.home() / "Library" / "Application Support" / "Claude" / "claude-code",
    "win32": Path(os.environ.get("APPDATA", "")) / "Claude" / "claude-code",
}
# Renvois au suivi d'un parcours (tickets numérotés, questions de revue, dossiers de travail) : ils
# pointent vers `travail/`, qui ne part pas dans la version publique. Nommer la décision à la place.
TICKET_REFS = re.compile(r"\btickets?\s+(?:n°\s*)?\d{2}\b|\bQ\d+ de la revue\b|\btravail/(?!tasks/)[\w-]+/", re.I)
# Renvois aux décisions d'un parcours (« Q3 », « S15 », « série 19 ») : leur fichier de décisions est
# dans `travail/` aussi. Ceux relevés le 29/10/2026 restent admis, fichier par fichier, à leur nombre
# de ce jour (`scripts/renvois-admis.json`), jusqu'à ce qu'on les nettoie : un renvoi de plus échoue.
DECISION_REFS = re.compile(r"(?<![\w-])(?:Q\d+(?:\.\d+)?|S\d{1,3})(?![\w-])|\b[Ss]éries?\s+\d+\b")
ADMITTED_REFS = Path(__file__).resolve().parent / "renvois-admis.json"
CODE_SUFFIXES = {".ts", ".tsx", ".js", ".mjs", ".cjs", ".py", ".sh"}
# Les valeurs relues du parcours (titre, id, raison) insérées brutes dans un texte des hooks de
# flow-board, hors des fonctions de neutralisation : celles du 01/11/2026 restent admises, fichier par
# fichier, à leur nombre de ce jour (`scripts/interpolations-admises.json`), à nettoyer, jamais à augmenter.
INTERPOLATION_PLUGINS = {"flow-board"}
INTERPOLATION = re.compile(r"\$\{\s*([^{}]*?)\s*\}")
# Un chemin de membres (`a.b`, `a?.b`, `a!.b`, `a!`), les paires de membres qui lisent une valeur
# relue, l'appel d'une fonction de neutralisation juste avant un argument, et une condition après.
RUN_CHAIN = re.compile(r"(?<![\w$.])[A-Za-z_$][\w$]*(?:(?:\?\.|!\.|\.)[A-Za-z_$][\w$]*)*!?")
RUN_VALUES = {("run", "title"), ("run", "id"), ("g", "id")}
NEUTRAL_CALL = re.compile(r"(?<![\w$.])(?:shown\w*|neutral\w*|asciiJson)\(\s*$")
CONDITION_AFTER = re.compile(r"\s*(?:\?(?![.?])|===|!==|==|!=)")
ADMITTED_INTERPOLATIONS = Path(__file__).resolve().parent / "interpolations-admises.json"
# Une valeur exportée par un module de `hooks/` (pas un type) : son nom, en tête de ligne.
EXPORTED_VALUE = re.compile(r"^export\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?"
                            r"(?:function\s*\*?|const\s+enum|const|let|var|abstract\s+class|class|enum)\s+([A-Za-z_$][\w$]*)")
EXPORT_READERS = {".ts", ".tsx", ".mts", ".js", ".mjs", ".cjs"}
# Le début d'une déclaration de premier niveau, exportée ou non, de toute sorte : la fin de la plage
# de la déclaration d'avant, pour le pré-contrôle rapide (`changed_declarations`, que lisent
# `changed_exports` et `reread_list`).
TOP_LEVEL = re.compile(r"^(?:export\s+)?(?:declare\s+)?(?:default\s+)?(?:async\s+)?"
                       r"(?:function\b|const\b|let\b|var\b|abstract\s+class\b|class\b|enum\b|type\b|interface\b|namespace\b)")
# Le nom d'une déclaration de premier niveau, exportée ou non, de toute sorte (`TOP_LEVEL` avec un
# nom) : le relevé « à relire avant commit » du pré-contrôle rapide (`reread_list`).
DECLARED_NAME = re.compile(r"^(?:export\s+)?(?:declare\s+)?(?:default\s+)?(?:async\s+)?"
                           r"(?:function\s*\*?|const\s+enum|const|let|var|abstract\s+class|class|enum|type|interface|namespace)"
                           r"\s+([A-Za-z_$][\w$]*)")
# L'en-tête d'un bloc de `git diff -U0`, côté nouveau : sa ligne de début et son nombre de lignes.
HUNK = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@")
# L'entrée du mod, que le moteur charge sans qu'aucun fichier l'importe.
MOD_ENTRY = ("hooks/register.tsx", "register")
ADMITTED_EXPORTS = Path(__file__).resolve().parent / "exports-admis.json"
# Contrôles 1 et 2 pas encore tenus par un plugin : signalés sans échec, jusqu'à leur reprise.
PENDING = {}
# Les défauts signalés sans couper les contrôles (fichiers absents de l'arbre « Architecture », lignes
# de l'arbre sans commentaire) :
# ils font échouer la commande à la fin, ou s'affichent avec l'échec d'un autre contrôle.
DEFERRED = []
# Les avertissements, qui n'échouent jamais : imprimés en lignes « AVERTISSEMENT : … » après le verdict
# (avant la ligne « ÉCHEC : … » sur un échec), le code de sortie inchangé (`warn`).
WARNINGS = []
# `--resume` : `log` n'imprime rien tant que la fin n'est pas atteinte (`FINAL`, posé par `verdict`,
# `report_failure` et la fin de `main`) ; seuls le verdict, les contrôles signalés, le détail d'un contrôle
# statique en échec (ses lignes `fichier:ligne`, gardées par `static_checks` et `fail_deferred` dans
# `FAILED_DETAILS`, ou, pour un contrôle lancé hors d'eux, l'étape en cours que `report_failure` reprend), les avertissements, la ligne « ÉCHEC : … » (tests en échec et journal gardé compris) et le
# relevé « à relire avant commit » restent ; les lignes de la file d'attente des suites complètes
# (`queue_log`) s'impriment quand même tout de suite. Une session filtrait sinon la sortie par un tube, que le
# hook du dépôt refuse.
RESUME = False
FINAL = False
# Sous `--resume`, les lignes que `log` n'a pas imprimées, et celles qu'un échec fait réimprimer à la fin.
CAPTURED = []
FAILED_DETAILS = []
# Sous `--resume`, vrai quand l'échec vient d'une commande lancée par `step` : la ligne « ÉCHEC : … » porte déjà
# ses tests en échec et son journal gardé, et son extrait ne se réimprime pas.
STEP_FAILED = False
# Le plafond du moteur : il ne lit pas un module de hooks de plus de 1 048 576 octets (« is over 1048576
# bytes and was not read ») et le mod ne se charge plus ; sous 65 536 octets de marge, un avertissement,
# assez tôt pour qu'un découpage du module ait le temps de s'organiser.
MODULE_CEILING = 1_048_576
MODULE_MARGIN = 65_536
MODULE_SUFFIXES = {".ts", ".tsx", ".js", ".mjs", ".cjs"}
# Les lignes qui disent un échec dans la sortie d'une commande : `(fail)` de `claude plugin test`,
# `not ok` et `✖` de `node --test`, `error TS` de `tsc`. Une sortie coupée à sa fin les cachait :
# « 466 pass / 2 fail » sans aucun nom de test.
FAIL_LINE = re.compile(r"\(fail\)|^\s*not ok\b|✖|\berror TS\d+")
FAIL_CONTEXT = 2
# Après un `(fail)`, l'attendu et le reçu du test : le `Received:` cherché dans ces lignes, et son
# reçu (un objet sur plusieurs lignes) montré jusqu'à ce nombre de lignes.
RECEIVED_WITHIN = 30
RECEIVED_MAX = 40
RECEIVED_FIRST = 5
# Les lignes de journal d'un mod, retirées de l'extrait.
LOG_LINE = re.compile(r"^\s*\[flow-board\]")
FAIL_MAX = 40
# La dernière ligne d'un échec nomme au plus tant de tests en échec, chacun coupé à tant de signes : elle
# doit survivre à un `| tail`, qui avait coupé l'extrait d'échec et fait relire le journal cinq fois.
FAILING_NAMED = 5
FAIL_SUMMARY = re.compile(r"^\s*✖ failing tests:")
FAILING_WIDTH = 160
TAIL = 60
# La liste des termes retirés d'un plugin, à sa racine.
RETIRED_FILE = "termes-retires.txt"
# Les termes retirés gardés exprès, fichier par fichier, à leur nombre : des valeurs enregistrées que
# relisent des copies plus anciennes d'un mod, une décision, des identifiants du code (jamais renommés).
# Comme les autres listes d'admis, jamais à augmenter (le pre-commit le refuse).
ADMITTED_RETIRED = Path(__file__).resolve().parent / "termes-retires-admis.json"
# Les dossiers des consignes d'un plugin (le texte que Claude lit), où un terme retiré ne revient pas.
INSTRUCTION_DIRS = ("hooks", "skills", "commands", "reference")
# Un renvoi à une section d'un fichier (« section « X » de `<fichier>.md` », ou par un lien markdown
# dont le texte est ce chemin) : le titre X doit exister dans les règles communes et les références
# (`config/rules/`, `config/reference/`) ; un titre renommé laissait des renvois vers rien. Un titre qui
# porte lui-même « » (« Le mode « auto » ») se lit en entier, guillemets imbriqués compris.
SECTION_REF = re.compile(r"section « ((?:[^«»]|«[^«»]*»)+) » de \[?`([^`\s]+\.md)`")
# Le chemin installé d'une règle ou d'une référence commune (`~/.claude/plugins/marketplaces/<nom>/config/…`) :
# il vise le même fichier que `config/…` du dépôt.
INSTALLED_CONFIG = re.compile(r".*/(config/(?:rules|reference)/[^/]+\.md)")
SECTION_HOMES = ("config/rules", "config/reference")
# Les règles du dépôt que gardent check.sh et le pre-commit. Une règle ou une référence commune part
# dans la version publique, où elle s'adresse à tout utilisateur : un prénom y avait été écrit, vu par la
# seule revue du ticket (le nom du dépôt, « mathis-plugins », passe). Une règle de projet ne se charge
# que par la liste `paths:` de son en-tête, et `.claude/rules/` n'est suivi que par une exception de
# `.gitignore` : aucun contrôle ne gardait l'une ni l'autre.
COMMON_RULE_FILE = re.compile(r"config/(?:rules|reference)/[^/]+\.md")
FIRST_NAME = re.compile(r"\bmathis\b(?!-plugins)", re.I)
PROJECT_RULE_FILE = re.compile(r"\.claude/rules/[^/]+\.md")
FRONT_MATTER = re.compile(r"\A---[ \t]*\n(.*?)\n---[ \t]*(?:\n|\Z)", re.S)
GITIGNORE_FILE = ".gitignore"
# Un fichier que `.gitignore` doit laisser suivre, et l'exception qui le garde.
GITIGNORE_KEPT = {".claude/settings.json": "!/.claude/settings.json", ".claude/rules/regle.md": "!/.claude/rules/"}
# Un test de la suite Python qui crée un lien symbolique échoue sous Windows sans le mode développeur,
# et la suite tourne au pre-commit : six tests sans saut auraient fait refuser sur le PC chaque commit
# qui touche `scripts/`. Un appel `symlink_to(` ou `os.symlink(` y doit être sous un saut qui écarte
# Windows : un décorateur `skipIf`/`skipUnless` de sa méthode ou de sa classe, ou un `if` qui l'englobe,
# dont la condition, évaluée comme sous Windows (`os.name`, `sys.platform`, constantes du fichier tirées
# d'eux), écarte l'appel.
SCRIPT_TEST_FILE = re.compile(r"scripts/tests/[^/]+\.py")
SYMLINK_SKIP = '@unittest.skipIf(os.name == "nt", "liens symboliques : mode développeur requis sous Windows")'
# La liste privée des termes que la version publique refuse (absente de celle-ci, comme le script
# d'export : le contrôle ne garde alors que les adresses et les dossiers personnels, ou se saute).
EXPORT_DENYLIST = REPO / "config" / "personal" / "public-denylist.txt"
MINMAX_CALL = re.compile(r"\bMath\.(min|max)\(")
# Les caractères invisibles et séparateurs qu'une source de plugin n'écrit jamais bruts, seulement
# échappés : un U+2028 brut, écrit par l'outil Write à la place de son échappement, avait coupé une
# ligne de JavaScript, et un invisible brut dans une classe d'expression régulière ne casse aucun test.
# Donnés par leur point de code : un échappement écrit ici deviendrait lui-même le caractère brut.
INVISIBLE_CODES = (0x85, 0x2028, 0x2029, *range(0x200B, 0x2010), *range(0x202A, 0x202F), *range(0x2060, 0x206A), 0xFEFF)
INVISIBLE = re.compile("[" + "".join(map(chr, INVISIBLE_CODES)) + "]")
INVISIBLE_SUFFIXES = {".ts", ".tsx", ".mjs"}
# Le titre d'une entrée de CHANGELOG. `-mathis.<n>` (mattpocock-skills) est un écart local sur la
# version de l'amont, rangé après elle (README de ce plugin), au contraire d'une pré-version SemVer.
CHANGELOG_ENTRY = re.compile(r"^## (\d+)\.(\d+)\.(\d+)(?:-mathis\.(\d+))?(?=\s|$)")
VERSION = re.compile(r"(\d+)\.(\d+)\.(\d+)(?:-mathis\.(\d+))?")
# Les références face auxquelles une version posée doit avancer : une autre discussion avait publié
# sur `main` la même 0.66.0 qu'un groupe, vue seulement au conflit de la fusion.
VERSION_REFS = ("main", "origin/main")
# Les plugins d'une liste « `nom` X.Y.Z » de la section « État » d'ETAT_DU_PROJET.md (fichier personnel,
# absent de la version publique : lu seulement).
STATE_FILE = "ETAT_DU_PROJET.md"
STATE_ENTRY = re.compile(r"`([\w-]+)` (\d+\.\d+\.\d+(?:-mathis\.\d+)?)(?![\w.-])")
# Les appels de l'API du moteur dans les hooks d'un mod, et le début d'un bloc zstd (les types que le
# Claude Code de l'app embarque y sont compressés).
API_CALL = re.compile(r"\$\.([A-Za-z_]\w*)\.([A-Za-z_]\w*)")
ZSTD_MAGIC = b"\x28\xb5\x2f\xfd"
ENGINE_INTERFACE = "export interface CoreEngineInterface {"
# Les fichiers de décisions d'un chantier, et leurs titres de série : deux discussions avaient pris les
# mêmes numéros (« ## Série 19 » à 21) dans un même fichier.
DECISIONS_FILE = re.compile(r"travail/[^/]+/DECISIONS\.md")
SERIES_TITLE = re.compile(r"^## Série (\d+)\b", re.M)
# Les tickets d'un chantier, et ce qui dit qu'un ticket est sensible (« Zone sensible : oui », en gras
# ou non) et qu'il cite sa recherche (une ligne « Recherche … », en gras ou non, avec une commande et
# son résultat : sur la ligne, `<commande>` suivi d'un texte ; ou dans le bloc de code qui la suit,
# au moins deux lignes) : deux tickets sensibles sans recherche citée avaient fait refaire la
# recherche à la session qui les codait.
TICKET_FILE = re.compile(r"travail/[^/]+/issues/[^/]+\.md")
# Les textes de `travail/` dont le hook relit les citations de décisions ajoutées : tickets, spec, décisions.
CITING_FILE = re.compile(r"travail/[^/]+/(?:issues/[^/]+\.md|spec\.md|DECISIONS\.md)")
SENSITIVE_LINE = re.compile(r"^\*{0,2}Zone sensible\s*:\s*\*{0,2}\s*oui\b", re.M | re.I)
SEARCH_LINE = re.compile(r"^\*{0,2}Recherche\b")
# Sur la ligne : une commande (un bout entre accents graves qui porte une espace : un nom et ses
# arguments, pas un hash seul) suivie d'un texte, son résultat, accents graves permis.
INLINE_SEARCH = re.compile(r"`[^`\n]*\S [^`\n]*\S[^`\n]*`\s*\S")
# Une case de liste d'un ticket (`- [x]`, `- [ ]`, et leurs formes mal écrites `- [x ]`, `- []`, `* [X]`…),
# et les deux seules formes bien écrites, suivies d'une espace ; `- [x](lien)` est un lien dont le texte
# est `x`, pas une case.
CHECKBOX = re.compile(r"^\s*[-*+]\s*\[[\sxX]*\]")
CHECKBOX_OK = re.compile(r"^\s*- \[[ x]\] ")
CHECKBOX_LINK = re.compile(r"^\s*[-*+]\s*\[[ x]\]\(")
# Une clôture de bloc de code : trois accents graves ou trois tildes au moins, en tête de ligne.
FENCE = re.compile(r"^\s*(`{3,}|~{3,})")
# La règle d'un plugin et les listes d'admis : un commit qui ne touchait qu'elles passait le hook comme
# de la documentation, sans les contrôles de `check.sh <plugin>` qui les lisent.
RULE_FILE = re.compile(r"config/rules/([\w-]+)\.md")
ADMITTED_FILE = re.compile(r"scripts/[\w-]+-admi(?:s|ses)\.json")
# La liste des termes retirés d'un plugin : seuls les contrôles statiques qui la lisent la concernent ; un
# commit qui ne changeait qu'elle relançait `validate`, `tsc` et les tests du plugin.
RETIRED_LIST_FILE = re.compile(r"plugins/([\w-]+)/" + re.escape(RETIRED_FILE))
# La suite Python du dépôt (`scripts/tests`, unittest), contrôlée par ce nom (`check.sh scripts`) : elle
# n'était lancée par rien, et une régression d'un script du dépôt passait inaperçue.
SCRIPTS = "scripts"
SCRIPTS_TIMEOUT = 600
# Les fichiers indexés qui font lancer la suite au pre-commit : tout fichier sous `scripts/` (hors d'une
# fusion, ses seuls tests, `python_targets` ; à une fusion, la suite entière), et `decoupage.ts` de
# flow-board (`test_check_tickets.py` relit la ligne « Recherche » de la consigne du cadrage, sortie de
# `register.tsx`) : il fait lancer ce test (`TICKETS_TEST`), seul à une fusion quand il est le seul
# déclencheur. D'autres tests lisent d'autres fichiers du dépôt (`.claude/settings.json`, `.gitignore`, des
# références de flow-board, tous les plugins pour les termes de l'export) sans les faire lancer : la
# suite ne tourne pas à chaque commit ; un tel changement se vérifie par `check.sh scripts`.
SCRIPTS_TRIGGERS = ("scripts/", "plugins/flow-board/hooks/decoupage.ts")
TICKETS_TEST = "test_check_tickets.py"
# Une ligne de test en échec dans la sortie d'unittest : `FAIL: <test> (<classe>)` ou `ERROR: …`.
UNITTEST_FAILURE = re.compile(r"^(?:FAIL|ERROR): (.+)$", re.M)


class Failed(Exception):
    pass


class DeferredFailed(Failed):
    """L'échec de fin des défauts signalés sans couper les contrôles."""


def log(msg=""):
    """Imprime une ligne, sauf sous `--resume` avant la fin (`FINAL`), où elle est gardée dans `CAPTURED`."""
    if RESUME and not FINAL:
        CAPTURED.append(msg)
        return
    print(msg, flush=True)


def verdict(msg):
    """Imprime le verdict d'une réussite : la fin de la sortie, que `--resume` garde (`FINAL`)."""
    global FINAL
    FINAL = True
    log(msg)


def warn(msg):
    """Un avertissement, sans échec : gardé, puis imprimé par `report_warnings` après le verdict d'une
    réussite, ou juste avant la ligne « ÉCHEC : … » d'un échec."""
    WARNINGS.append(msg)


def report_warnings():
    """Les avertissements gardés, une ligne « AVERTISSEMENT : … » chacun, puis la liste vidée."""
    if WARNINGS:
        log("")
        for msg in WARNINGS:
            log(f"AVERTISSEMENT : {msg}")
        WARNINGS.clear()


TIMED_OUT = 124  # le code que `run` rend pour une commande qui n'a pas fini dans son délai

# L'arrêt sur un signal : sur POSIX, SIGINT, SIGTERM et SIGHUP (une interruption, une fin demandée, un terminal
# fermé) deviennent `Stopped` (`install_stop`, posé au lancement du script, bloc `__main__`), qui remonte jusqu'à `main` ; la commande en
# cours est arrêtée en route (`run`, `launched`) et plus rien n'est lancé ensuite. Une commande
# `claude plugin test` reçoit d'abord SIGTERM, qui arrête aussi ses processus de test, et SIGKILL seulement
# après `STOP_WAIT` secondes sans effet (`stop_command`), de même au dépassement de son délai ; tuée net, elle
# laisserait ses processus de test tourner à côté de la suite suivante. Aucun signal ne part ailleurs qu'au
# processus que `check.py` a lancé lui-même. Sous Windows, aucun gestionnaire : l'interruption clavier reste
# `KeyboardInterrupt`, qui tue la commande lancée, comme avant.
STOP_SIGNALS = ("SIGINT", "SIGTERM", "SIGHUP")
STOP_WAIT = 10  # secondes laissées à une commande `claude plugin test` après SIGTERM, avant SIGKILL
STOP = None  # le nom du signal d'arrêt reçu : plus rien ne se lance
# Vrai pendant le lancement d'une commande `claude plugin test` (`Popen`) : un signal reçu là ne lève rien
# (le numéro du processus serait perdu, la commande tournerait seule) ; `gentle_run` le lève juste après.
LAUNCHING = False


class Stopped(BaseException):
    """Un signal d'arrêt reçu ; `command` dit qu'une commande lancée a été arrêtée en route (posé par
    `launched` et `gentle_run`). Hors d'`Exception`, pour qu'aucun `except Exception` ni `except OSError`
    ne l'arrête en route."""

    def __init__(self, name):
        super().__init__(name)
        self.name, self.command = name, False


def on_stop(signum, _frame):
    """Le gestionnaire des signaux d'arrêt : le premier lève `Stopped`, sauf pendant le lancement d'une
    commande (`LAUNCHING`) ; les suivants ne lèvent plus rien, pour qu'aucun ne coupe l'arrêt en cours
    (l'attente bornée de `stop_command` comprise)."""
    global STOP
    if STOP is not None:
        return
    STOP = signal.Signals(signum).name
    if not LAUNCHING:
        raise Stopped(STOP)


def install_stop():
    """Pose `on_stop` sur les signaux d'arrêt, sur POSIX seulement ; un signal reçu ignoré (SIGHUP sous
    `nohup`) le reste."""
    if os.name != "posix":
        return
    for name in STOP_SIGNALS:
        sig = getattr(signal, name, None)
        if sig is not None and signal.getsignal(sig) is not signal.SIG_IGN:
            signal.signal(sig, on_stop)


def report_stop(stop):
    """La ligne d'un arrêt, imprimée tout de suite (même sous `--resume`) ; rend le code de sortie, 128 + le
    numéro du signal."""
    what = "commande en cours arrêtée, rien d'autre lancé" if stop.command else "rien d'autre lancé"
    print(f"check.py : arrêt demandé ({stop.name}) ; {what}", flush=True)
    return 128 + getattr(signal, stop.name)


def launched(*args, **kwargs):
    """`subprocess.run`, jamais lancé après un signal d'arrêt ; sur `Stopped`, `subprocess.run` tue la
    commande et l'attend, comme sur une interruption clavier, et l'arrêt le dit."""
    if STOP is not None:
        raise Stopped(STOP)
    try:
        return subprocess.run(*args, **kwargs)
    except Stopped as stop:
        stop.command = True
        raise


def stop_command(proc):
    """Arrête une commande `claude plugin test` lancée par `gentle_run` : SIGTERM, puis SIGKILL si elle vit
    encore après `STOP_WAIT` secondes. `Popen` ne signale jamais un processus déjà attendu (son numéro a pu
    être repris) ; une commande déjà finie n'est plus attendue. Un signal d'arrêt reçu pendant l'attente
    n'arrête pas celle-ci : elle va jusqu'au bout (le signal suivant ne lève plus rien), puis `Stopped`
    remonte, la commande arrêtée."""
    if proc.poll() is not None:
        return
    received = None
    proc.terminate()
    deadline = time.monotonic() + STOP_WAIT
    ended = False
    while True:
        try:
            proc.communicate(timeout=max(0.0, deadline - time.monotonic()))
            ended = True
            break
        except Stopped as stop:
            received = stop
        except (subprocess.TimeoutExpired, OSError):
            # Le délai passé, ou les tubes illisibles : la fin se force.
            break
    if not ended:
        # Encore vivante (ou finie, mais un de ses processus de test tient les tubes) : SIGKILL, que `Popen`
        # n'envoie pas à un processus déjà attendu, puis la fin attendue sans plus lire les tubes, qu'un
        # processus de test orphelin peut tenir ouverts sans fin.
        proc.kill()
        while True:
            try:
                proc.wait()
                break
            except Stopped as stop:
                received = stop
        for pipe in (proc.stdout, proc.stderr):
            if pipe:
                pipe.close()
    if received is not None:
        received.command = True
        raise received


def gentle_run(argv, timeout, cwd, env):
    """Une commande `claude plugin test`, lancée comme par `subprocess.run` (mêmes tubes, même groupe de
    processus, même entrée standard), mais arrêtée par `stop_command` à son délai comme à un signal d'arrêt
    ou à une interruption clavier (sans gestionnaire, sous Windows : `terminate` y tue aussitôt)."""
    global LAUNCHING
    if STOP is not None:
        raise Stopped(STOP)
    LAUNCHING = True
    try:
        proc = subprocess.Popen(argv, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                encoding="utf-8", errors="replace", env=env)
    except OSError as err:
        LAUNCHING = False
        # Un signal reçu pendant ce lancement raté n'est pas perdu.
        if STOP is not None:
            raise Stopped(STOP)
        return 127, str(err)
    except BaseException:
        LAUNCHING = False
        if STOP is not None:
            raise Stopped(STOP)
        raise
    try:
        LAUNCHING = False
        # Un signal reçu pendant le lancement : la commande lancée s'arrête aussitôt.
        if STOP is not None:
            raise Stopped(STOP)
        try:
            out, errs = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            stop_command(proc)
            return TIMED_OUT, f"pas fini en {timeout} s"
    except BaseException as err:
        # Pendant la commande, ou pendant l'arrêt d'un dépassement de délai : `STOP` posé, aucun second signal
        # ne coupe celui-ci.
        stop_command(proc)
        if isinstance(err, Stopped):
            err.command = True
            raise
        if STOP is not None:
            stop = Stopped(STOP)
            stop.command = True
            raise stop from err
        # Une erreur de lecture des tubes : un échec ordinaire (127), comme avec `subprocess.run`.
        if isinstance(err, OSError):
            return 127, str(err)
        raise
    return proc.returncode, (out or "") + (errs or "")


def is_plugin_test(argv):
    """Vrai pour une commande `claude plugin test` (le Claude Code du terminal ou de l'app)."""
    return argv[1:3] == ["plugin", "test"]


def run(args, timeout, cwd=REPO, env=None, *, base=None):
    """Lance une commande, rend (code, sortie) ; une commande qui ne finit pas compte comme un échec.
    `env` s'ajoute à l'environnement de la session, ou à `base` quand il est donné (un environnement de
    remplacement : `without_git_env()` pour un lanceur de tests au pre-commit). Une commande
    `claude plugin test` s'arrête par SIGTERM puis SIGKILL, à son délai comme à un signal d'arrêt
    (`gentle_run`) ; les autres, comme avant. Rien ne se lance après un signal d'arrêt."""
    start = os.environ if base is None else base
    argv = [str(a) for a in args]
    full = {**start, **(env or {})} if env or base is not None else None
    if is_plugin_test(argv):
        return gentle_run(argv, timeout, str(cwd), full)
    try:
        res = launched(argv, cwd=str(cwd), capture_output=True, text=True, encoding="utf-8", errors="replace",
                       timeout=timeout, env=full)
    except subprocess.TimeoutExpired:
        return TIMED_OUT, f"pas fini en {timeout} s"
    except OSError as err:
        return 127, str(err)
    return res.returncode, (res.stdout or "") + (res.stderr or "")


def failure_end(lines, i):
    """La dernière ligne à montrer après la ligne d'échec `i` : pour un `(fail)` de `claude plugin test`
    suivi de son `Received:` (dans les `RECEIVED_WITHIN` lignes, avant le test suivant), la fin du reçu
    (ses lignes indentées qui suivent, jusqu'à une ligne vide ou une ligne de test en colonne 0 comme
    `(pass)`, `RECEIVED_MAX` lignes au plus) ; sinon `FAIL_CONTEXT` lignes plus loin.
    La session ouvrait le journal entier pour lire l'attendu et le reçu d'un test."""
    end = min(len(lines) - 1, i + FAIL_CONTEXT)
    if "(fail)" not in lines[i]:
        return end
    for j in range(i + 1, min(len(lines), i + 1 + RECEIVED_WITHIN)):
        if FAIL_LINE.search(lines[j]) or lines[j].startswith("(pass)"):
            break
        if lines[j].lstrip().startswith("Received:"):
            k = j
            while k + 1 < len(lines) and k + 1 - j < RECEIVED_MAX and lines[k + 1].strip() and lines[k + 1][:1].isspace():
                k += 1
            return max(end, k)
    return end


def failure_excerpt(out):
    """Les lignes d'échec d'une sortie, chacune avec quelques lignes autour (l'attendu et le reçu d'un
    test en échec), puis sa fin ; sans les lignes de journal du mod (`[flow-board]`), que 21 commandes
    d'une session filtraient à la main (la sortie entière les garde)."""
    lines = [line for line in out.rstrip().splitlines() if not LOG_LINE.match(line)]
    hits = [i for i, line in enumerate(lines) if FAIL_LINE.search(line)][:FAIL_MAX]
    tail_from = max(0, len(lines) - TAIL)
    # Les lignes d'échec que la fin de la sortie montre déjà ne se répètent pas.
    # L'attendu et le reçu des `RECEIVED_FIRST` premiers échecs seulement : 40 reçus sur plusieurs
    # lignes feraient des milliers de lignes, que la sortie entière garde.
    shown = sorted({j for n, i in enumerate(hits)
                    for j in range(max(0, i - FAIL_CONTEXT), (failure_end(lines, i) if n < RECEIVED_FIRST else min(len(lines) - 1, i + FAIL_CONTEXT)) + 1)
                    if j < tail_from})
    excerpt = []
    if shown:
        excerpt.append(f"  lignes d'échec ({len(hits)}{' au moins' if len(hits) == FAIL_MAX else ''}), avant la fin de la sortie :")
        for n, j in enumerate(shown):
            if n > 0 and j > shown[n - 1] + 1:
                excerpt.append("  …")
            excerpt.append(lines[j])
        excerpt.append(f"  fin de la sortie ({len(lines) - tail_from} dernières lignes) :")
    excerpt.extend(lines[tail_from:])
    return "\n".join(excerpt)


def keep_log(title, out):
    """Écrit la sortie entière dans un fichier temporaire et rend son chemin (None si l'écriture échoue)."""
    slug = re.sub(r"[^\w.-]+", "-", title)[:40].strip("-") or "commande"
    try:
        fd, path = tempfile.mkstemp(prefix=f"check-{slug}-", suffix=".log")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(out)
        return path
    except OSError:
        return None


def failing_tests(out):
    """Les tests en échec d'une sortie (les lignes que `FAIL_LINE` reconnaît, sans doublon, bornées à
    `FAILING_NAMED`), pour la dernière ligne d'un échec : « ; tests en échec : … », ou rien ; l'en-tête
    du résumé de `node --test` (« ✖ failing tests: ») n'est pas un test."""
    return named_failures(line.strip() for line in out.splitlines()
                          if FAIL_LINE.search(line) and not LOG_LINE.match(line) and not FAIL_SUMMARY.match(line))


def named_failures(found):
    """« ; tests en échec : … » pour ces tests (sans doublon, chacun coupé à `FAILING_WIDTH` signes, les
    `FAILING_NAMED` premiers puis le nombre des autres), ou rien."""
    names = list(dict.fromkeys(name[:FAILING_WIDTH] for name in found))
    if not names:
        return ""
    more = len(names) - FAILING_NAMED
    return " ; tests en échec : " + ", ".join(names[:FAILING_NAMED]) + (f" et {more} autre(s)" if more > 0 else "")


def kept_log(path):
    """La suite de la dernière ligne d'un échec : le journal gardé, sur la ligne suivante, ou rien."""
    return f"\nsortie entière : {path}" if path else ""


RETRIED = "relancé une fois après un dépassement de délai"


def retried_once(launch):
    """Lance `launch()` (qui rend (code, sortie)) et, sur un dépassement de délai (`TIMED_OUT`), le relance
    une fois, avec le même délai : une machine chargée fait dépasser son délai à une commande sans lien
    avec le commit, et `check.py` ne sait pas quel fichier de test a dépassé, d'où la commande entière.
    Rend (code, sortie, mention à ajouter au message d'échec : vide sans relance)."""
    code, out = launch()
    if code != TIMED_OUT:
        return code, out, ""
    log(f"  {out} : {RETRIED}")
    code, out = launch()
    if code == TIMED_OUT:
        return code, out, f" (deux dépassements de délai : {RETRIED}, puis encore {out})"
    return code, out, f" ({RETRIED})"


# Les mesures qu'un test écrit pour qu'on les lise même quand il passe (la longueur du brief d'un worker
# face à son plafond, `tests/brief-sessions-liees.test.ts` de flow-board) : imprimées sous l'étape verte.
MEASURES = re.compile(r"^brief .+ : -?\d+ signes, marge -?\d+$", re.M)


def step(title, args, timeout, summary=None, base=None, explain=None):
    """Lance une commande et lève `Failed` sur son échec ; `explain(sortie)` ajoute au message d'échec ce
    qu'il sait dire de plus (`not_loaded_hint` sous `--contre`), avant le chemin du journal gardé."""
    log(f"→ {title}")
    code, out, retried = retried_once(lambda: run(args, timeout) if base is None else run(args, timeout, base=base))
    if code != 0:
        global STEP_FAILED
        STEP_FAILED = True
        log(failure_excerpt(out))
        path = keep_log(title, out)
        if path:
            log(f"  sortie entière : {path}")
        hint = explain(out) if explain else ""
        raise Failed(f"{title} : échec (code {code})" + retried + failing_tests(out) + hint + kept_log(path))
    found = re.findall(summary, out) if summary else []
    log(f"  ok{' (' + found[-1] + ')' if found else ''}")
    for line in MEASURES.findall(out):
        log(f"  {line}")


# Un fichier de test que le moteur n'a pas pu charger : `claude plugin test` imprime son nom seul sur une
# ligne (« tests/x.test.ts: »), puis « (fail) the file did not load », puis, indentée, la raison quand il
# la donne (« Export named 'X' not found in module '<copie>/hooks/model.ts'. », vu avec Claude Code 2.1.332).
TEST_FILE_LINE = re.compile(r"^(\S[^:]*\.test\.tsx?):\s*$")
NOT_LOADED = "(fail) the file did not load"
COPY_MODULE = re.compile(r"'[^']*/(hooks/[^']+)'")
# La raison d'un export absent : la seule pour qui le conseil nomme « cet export » (une erreur de syntaxe à la
# référence n'en a pas).
MISSING_EXPORT = re.compile(r"^Export named '[^']+' not found\b")


def not_loaded(out):
    """Les fichiers de test qu'une sortie de `claude plugin test` dit non chargés : (fichier, raison), la
    raison étant la ligne indentée qui suit, chemin de la copie temporaire réduit à `hooks/…`, ou None
    quand la sortie n'en porte pas ; un fichier sans nom lisible au-dessus vaut « un fichier de test »."""
    lines = out.splitlines()
    found = []
    for i, line in enumerate(lines):
        if line.strip() != NOT_LOADED:
            continue
        name = next((m.group(1) for m in (TEST_FILE_LINE.match(lines[j]) for j in range(i - 1, -1, -1)) if m), "un fichier de test")
        nxt = lines[i + 1] if i + 1 < len(lines) else ""
        reason = COPY_MODULE.sub(r"'\1'", nxt.strip()) if nxt[:1].isspace() and nxt.strip() else None
        found.append((name, reason))
    return found


def not_loaded_hint(sha):
    """Le complément du message d'échec sous `--contre` (`explain` de `step`) : pour chaque fichier non
    chargé à `sha`, ce fait en clair, la raison du moteur quand sa sortie la porte (sans en inventer une),
    et le conseil de mettre à part les tests qui n'en dépendent pas : un test qui ne se chargeait pas sur
    l'ancien code avait été coché comme preuve, sans preuve du rouge."""
    def explain(out):
        parts = []
        for name, reason in not_loaded(out):
            if reason and MISSING_EXPORT.search(reason):
                parts.append(f"{name} ne s'est pas chargé contre hooks/ à {sha[:8]} : {reason.rstrip('.')} ; "
                             "mettre les tests qui ne dépendent pas de cet export dans un fichier à part, prouvable par --contre")
            elif reason:
                parts.append(f"{name} ne s'est pas chargé contre hooks/ à {sha[:8]} : {reason.rstrip('.')} ; "
                             "mettre les tests qui ne dépendent pas de ce qui manque à cette référence dans un fichier à part, prouvable par --contre")
            else:
                parts.append(f"{name} ne s'est pas chargé contre hooks/ à {sha[:8]} (la sortie du moteur n'en donne pas la raison) ; "
                             "mettre les tests qui ne dépendent pas de ce qui manque à cette référence dans un fichier à part, prouvable par --contre")
        return "".join(f" ; {p}" for p in parts)
    return explain


def tool(name):
    path = shutil.which(name)
    if not path:
        raise Failed(f"{name} introuvable : voir les prérequis du README")
    return path


def version_of(text):
    m = re.search(r"\d+(?:\.\d+)+", text)
    return tuple(int(n) for n in m.group(0).split(".")) if m else None


def version_key(version):
    """La clé de tri d'une version X.Y.Z, `-mathis.<n>` rangé après X.Y.Z ; None hors de cette forme."""
    m = VERSION.fullmatch(version or "")
    return (int(m[1]), int(m[2]), int(m[3]), 0 if m[4] is None else 1, int(m[4] or 0)) if m else None


def git(args, timeout=30):
    """La sortie d'une commande git, sans blancs autour ; None en échec."""
    code, out = run(["git", *args], timeout)
    return out.strip() if code == 0 else None


def desktop_claude():
    """Le Claude Code embarqué par l'app desktop dans sa version la plus récente, et cette version
    (le nom de son dossier) ; None sans l'app."""
    root = DESKTOP_DIRS.get(sys.platform)
    if not root or not root.is_dir():
        return None
    versions = sorted((v, d) for d in root.iterdir() if d.is_dir() for v in [version_of(d.name)] if v)
    for _, folder in reversed(versions):
        if sys.platform == "win32":
            found = sorted(folder.rglob("claude.exe"))
        else:
            found = sorted(folder.glob("*/claude.app/Contents/MacOS/claude"))
        if found:
            return found[0], folder.name
    return None


# --- contrôles statiques ------------------------------------------------------


def files_of(plugin):
    for path in sorted(plugin.rglob("*")):
        rel = path.relative_to(plugin).as_posix()
        if path.is_file() and not rel.startswith(".claude-plugin/types/") and "node_modules" not in path.parts:
            yield path, rel


def comment_of(line, suffix):
    """La partie commentaire d'une ligne de code ; tout le texte d'un document."""
    if suffix not in CODE_SUFFIXES:
        return line
    m = re.search(r"(?:^|\s)(//|/\*|\*|#)", line) if suffix in {".py", ".sh"} else re.search(r"(?:^|\s)(//|/\*|\*)", line)
    return line[m.start():] if m else ""


def admitted_counts(path):
    """Une liste d'admis fichier par fichier (`{"files": {"<plugin>/<chemin>": nombre}}`) ; vide sans elle."""
    if not path.is_file():
        return {}
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as err:
        raise Failed(f"{path.name} illisible : {err}")
    return admitted_from(text, path.name)


def admitted_from(text, name):
    """Les comptes d'une liste d'admis, lus dans son texte ; vide sans texte."""
    if text is None:
        return {}
    try:
        data = json.loads(text)
    except ValueError as err:
        raise Failed(f"{name} illisible : {err}")
    files = data.get("files") if isinstance(data, dict) else None
    if not isinstance(files, dict):
        raise Failed(f"{name} : pas d'objet « files »")
    return {k: v for k, v in files.items() if isinstance(v, int)}


def ticket_refs(plugin, admitted_path=None, only=None):
    """Les renvois aux tickets et aux décisions d'un plugin au-delà des admis (`renvois-admis.json`,
    ou la liste `admitted_path`, celle de la copie de l'index au hook pre-commit) ; avec `only` (des
    chemins), dans ces seuls fichiers du plugin (les fichiers nommés de `--test`)."""
    problems = []
    admitted = admitted_counts(admitted_path or ADMITTED_REFS)
    kept = None if only is None else {Path(p).resolve() for p in only}
    for path, rel in files_of(plugin):
        if path.suffix not in CODE_SUFFIXES | {".md"}:
            continue
        if kept is not None and path.resolve() not in kept:
            continue
        found = []
        for n, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            text = comment_of(line, path.suffix)
            m = TICKET_REFS.search(text)
            if m:
                problems.append(f"{plugin.name}/{rel}:{n} : « {m.group(0)} »")
            found += [f"{n} « {d.group(0)} »" for d in DECISION_REFS.finditer(text)]
        allowed = admitted.get(f"{plugin.name}/{rel}", 0)
        if len(found) > allowed:
            problems.append(f"{plugin.name}/{rel} : {len(found)} renvois aux décisions d'un parcours (« Q3 », « S15 », « série N »), "
                            f"{allowed} admis ({ADMITTED_REFS.name}) ; nommer la décision à la place : lignes {', '.join(found[:8])}"
                            f"{' …' if len(found) > 8 else ''}")
    return problems


def architecture_tree(text):
    """L'arbre « Architecture » d'un README : (début, fin) de son contenu dans le texte, ou None."""
    section = re.search(r"^## Architecture\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    tree = re.search(r"```[^\n]*\n(.*?)```", section.group(1), re.S) if section else None
    return (section.start(1) + tree.start(1), section.start(1) + tree.end(1)) if tree else None


TREE_ENTRY = re.compile(r"^(?P<lead>(?:│   |    )*)(?P<link>├── |└── )(?P<name>\S+)(?P<rest>.*)$")


TREE_FOLDERS = ("hooks", "tests")
TREE_HAND_FIX = "procédure à la main de docs/check-sh.md, paragraphe « Un conflit dans l'arbre « Architecture » »"


class TreeRefused(Failed):
    """`--fix` ne réécrit pas un arbre qu'il ne sait pas fusionner sans perte : rien n'est écrit."""


def folder_span(lines, folder):
    """(index de la ligne `folder/`, préfixe de ses enfants directs, fin de ses enfants) dans les lignes
    de l'arbre, ou None sans ligne `folder/`. Une ligne vide suivie d'un autre enfant direct (une ligne
    d'arbre au préfixe des enfants) reste dans la liste (une fusion passée avait laissé ainsi un bloc de
    doublons après une ligne vide) : la réécriture la retire ; suivie d'autre chose (une note indentée),
    elle clôt la liste."""
    at = next((i for i, line in enumerate(lines) if (m := TREE_ENTRY.match(line)) and m["name"] == folder + "/"), None)
    if at is None:
        return None
    head = TREE_ENTRY.match(lines[at])
    inner = head["lead"] + ("│   " if head["link"] == "├── " else "    ")
    end = at + 1
    while end < len(lines):
        if lines[end].startswith(inner):
            end += 1
            continue
        after = next((i for i in range(end, len(lines)) if lines[i].strip()), len(lines))
        child = TREE_ENTRY.match(lines[after]) if after < len(lines) else None
        if after > end and child and child["lead"] == inner:
            end = after
            continue
        break
    return at, inner, end


def folder_entries(lines, span):
    """Les enfants directs d'un dossier de l'arbre, dans l'ordre : [(nom, reste de la ligne)]."""
    at, inner, end = span
    return [(m["name"], m["rest"]) for line in lines[at + 1:end]
            if (m := TREE_ENTRY.match(line)) and m["lead"] == inner]


def folder_rows(inner, entries):
    """Les lignes d'une liste d'enfants, le dernier en `└── `."""
    return [f"{inner}{'└── ' if i == len(entries) - 1 else '├── '}{n}{rest}" for i, (n, rest) in enumerate(entries)]


def dedupe_entries(entries, folder):
    """Les enfants sans doublon de nom : de plusieurs lignes d'un même nom reste la première qui a un
    commentaire, sinon la première ; et les problèmes, un par nom qui porte deux commentaires non vides
    différents (rien n'est alors à réécrire)."""
    chosen, comments = {}, {}
    for i, (name, rest) in enumerate(entries):
        note = rest.strip()
        if note:
            comments.setdefault(name, [])
            if note not in comments[name]:
                comments[name].append(note)
        if name not in chosen or (note and not entries[chosen[name]][1].strip()):
            chosen[name] = i
    problems = [f"{folder}/{name} : deux commentaires différents, « {notes[0]} » et « {notes[1]} »"
                for name, notes in comments.items() if len(notes) > 1]
    return [e for i, e in enumerate(entries) if chosen[e[0]] == i], problems


CONFLICT_MARKS = ("<<<<<<<", "|||||||", "=======", ">>>>>>>")
TREE_LIST = "liste"  # marque d'une liste `hooks/` ou `tests/` dans le squelette de `tree_skeleton`


def conflict_mark(line):
    """La marque de conflit qui ouvre la ligne (`<<<<<<<`, `|||||||`, `=======`, `>>>>>>>`), ou None."""
    return next((m for m in CONFLICT_MARKS if line.rstrip() == m or line.startswith(m + " ")), None)


def conflict_sides(lines):
    """(premier côté, second côté) des lignes d'un bloc à marques de conflit, la base d'un diff3 jetée ;
    None sans marque ; lève TreeRefused sur des marques mal appariées."""
    if not any(conflict_mark(line) for line in lines):
        return None
    order = {"<<<<<<<": (None, "a"), "|||||||": ("a", "base"), "=======": ("ab", "b"), ">>>>>>>": ("b", None)}
    first, second, state = [], [], None
    for n, line in enumerate(lines, 1):
        mark = conflict_mark(line)
        if mark:
            expected, state_after = order[mark]
            if not (state == expected or (expected == "ab" and state in ("a", "base"))):
                raise TreeRefused(f"marque {mark} mal appariée (ligne {n} du bloc de l'arbre)")
            state = state_after
            continue
        if state in (None, "a"):
            first.append(line)
        if state in (None, "b"):
            second.append(line)
    if state is not None:
        raise TreeRefused("marque de conflit sans fin (>>>>>>>) dans le bloc de l'arbre")
    return first, second


def tree_skeleton(lines):
    """Les lignes de l'arbre hors des enfants de `hooks/` et de `tests/`, chaque liste remplacée par
    une marque (le tuple `(TREE_LIST, dossier)`, jamais une ligne) ; et ces listes, {dossier: (préfixe, enfants)}."""
    skeleton, lists, cut = list(lines), {}, []
    for folder in TREE_FOLDERS:
        span = folder_span(lines, folder)
        if span:
            lists[folder] = (span[1], folder_entries(lines, span))
            cut.append((span[0] + 1, span[2], folder))
    for start, end, folder in sorted(cut, reverse=True):
        skeleton[start:end] = [(TREE_LIST, folder)]
    return skeleton, lists


def union_entries(first, second, folder):
    """L'union des enfants des deux côtés d'un conflit, chaque nom une fois : triée quand chaque côté
    l'est, sinon l'ordre du premier côté puis les noms du second seul ; un commentaire vide d'un côté
    prend celui de l'autre ; et les problèmes (deux commentaires non vides différents)."""
    first, problems = dedupe_entries(first, folder)
    second, more = dedupe_entries(second, folder)
    problems += more
    notes = dict(first)
    merged = list(first)
    for name, rest in second:
        if name not in notes:
            merged.append((name, rest))
        elif rest.strip() and not notes[name].strip():
            merged[[n for n, _ in merged].index(name)] = (name, rest)
        elif rest.strip() and rest.strip() != notes[name].strip():
            problems.append(f"{folder}/{name} : deux commentaires différents, « {notes[name].strip()} » et « {rest.strip()} »")
    names_a, names_b = [n for n, _ in first], [n for n, _ in second]
    if names_a == sorted(names_a) and names_b == sorted(names_b):
        merged.sort(key=lambda e: e[0])
    return merged, problems


def resolve_tree_conflict(lines):
    """Les lignes de l'arbre, un conflit de fusion résolu par l'union des listes `hooks/` et `tests/` ;
    les mêmes lignes sans marque de conflit. Lève TreeRefused, sans rien résoudre, quand le reste de
    l'arbre diffère d'un côté à l'autre (une ligne d'un seul côté, l'union la remettrait) ou que deux
    commentaires non vides diffèrent pour un même fichier."""
    sides = conflict_sides(lines)
    if sides is None:
        return lines
    (skel_a, lists_a), (skel_b, lists_b) = tree_skeleton(sides[0]), tree_skeleton(sides[1])
    problems = []
    if skel_a != skel_b:
        only_a = [line for line in skel_a if isinstance(line, str) and line not in skel_b]
        only_b = [line for line in skel_b if isinstance(line, str) and line not in skel_a]
        problems += [f"ligne du premier côté seulement, hors de hooks/ et de tests/ : « {line} »" for line in only_a]
        problems += [f"ligne du second côté seulement, hors de hooks/ et de tests/ : « {line} »" for line in only_b]
        if not problems:
            problems.append("lignes hors de hooks/ et de tests/ dans un ordre différent d'un côté à l'autre")
    merged = {}
    for folder in lists_a.keys() & lists_b.keys():
        merged[folder], more = union_entries(lists_a[folder][1], lists_b[folder][1], folder)
        problems += more
    if problems:
        raise TreeRefused("\n".join(problems))
    out = []
    for line in skel_a:
        if isinstance(line, str):
            out.append(line)
        else:
            out += folder_rows(lists_a[line[1]][0], merged[line[1]])
    return out


def rewrite_folder(lines, folder, names):
    """Les lignes de l'arbre où les enfants de `folder/` sont exactement `names` : les lignes existantes
    gardent leur ordre et leur commentaire, une ligne d'un fichier disparu part, une ligne en double
    part (`dedupe_entries` ; deux commentaires différents lèvent TreeRefused), un fichier nouveau entre
    à sa place alphabétique quand la liste est triée, sinon à la fin. None sans ligne `folder/`."""
    span = folder_span(lines, folder)
    if span is None:
        return None
    at, inner, end = span
    kept, problems = dedupe_entries([e for e in folder_entries(lines, span) if e[0] in names], folder)
    if problems:
        raise TreeRefused("\n".join(problems))
    known = [n for n, _ in kept]
    is_sorted = known == sorted(known)
    for name in names:
        if name in known:
            continue
        place = next((i for i, (n, _) in enumerate(kept) if n > name), len(kept)) if is_sorted else len(kept)
        kept.insert(place, (name, ""))
        known.insert(place, name)
    return lines[:at + 1] + folder_rows(inner, kept) + lines[end:]


def fix_architecture(plugin):
    """Réécrit l'arbre « Architecture » du README pour qu'il cite chaque fichier de hooks/ et de tests/,
    une fois chacun : un conflit de fusion dans le bloc se résout par l'union des deux côtés
    (`resolve_tree_conflict`), les lignes en double partent. Lève Failed, sans rien écrire, sur ce qu'il
    ne sait pas fusionner sans perte, avec chaque ligne en cause et la procédure à la main."""
    readme = plugin / "README.md"
    text = readme.read_text(encoding="utf-8") if readme.is_file() else ""
    span = architecture_tree(text)
    if not span:
        log(f"  {plugin.name} : pas d'arbre « Architecture » dans le README, rien à réécrire")
        return
    lines = text[span[0]:span[1]].split("\n")
    try:
        lines = resolve_tree_conflict(lines)
        for folder in TREE_FOLDERS:
            names = sorted(rel[len(folder) + 1:] for _, rel in files_of(plugin) if rel.startswith(folder + "/"))
            if names:
                lines = rewrite_folder(lines, folder, names) or lines
    except TreeRefused as err:
        said = "\n".join(f"    {line}" for line in str(err).split("\n"))
        raise Failed(f"{plugin.name}/README.md : arbre « Architecture » non réécrit, à résoudre à la main "
                     f"({TREE_HAND_FIX}) :\n{said}") from None
    new = text[:span[0]] + "\n".join(lines) + text[span[1]:]
    if new != text:
        with open(readme, "w", encoding="utf-8", newline="\n") as f:
            f.write(new)
        log(f"  {plugin.name}/README.md : arbre « Architecture » réécrit")
    else:
        log(f"  {plugin.name}/README.md : arbre déjà à jour")


def architecture_gaps(plugin):
    """Les fichiers de hooks/ et de tests/ que l'arbre « Architecture » du README ne cite pas."""
    readme = plugin / "README.md"
    text = readme.read_text(encoding="utf-8") if readme.is_file() else ""
    span = architecture_tree(text)
    if not span:
        return None
    tree = re.match(r"(.*)", text[span[0]:span[1]], re.S)
    missing = []
    for folder in ("hooks", "tests"):
        for path, rel in files_of(plugin):
            if rel.startswith(folder + "/") and not re.search(r"(?<![\w.-])" + re.escape(path.name) + r"(?![\w.-])", tree.group(1)):
                missing.append(f"{plugin.name}/{rel}")
    return missing


def bare_tree_names(text, folder):
    """Les noms des enfants de `folder/` sans commentaire dans l'arbre « Architecture » d'un README
    (doublons retirés comme le fait `--fix`) ; vide sans arbre ni dossier."""
    span = architecture_tree(text or "")
    lines = text[span[0]:span[1]].split("\n") if span else []
    folder_at = folder_span(lines, folder)
    if folder_at is None:
        return []
    entries, _ = dedupe_entries(folder_entries(lines, folder_at), folder)
    return [name for name, rest in entries if not rest.strip()]


def architecture_bare(plugin):
    """Les lignes de l'arbre « Architecture » sans commentaire qui ne passent pas : toute ligne de
    `hooks/`, et une ligne de `tests/` que le README à HEAD n'avait pas sans commentaire (une ligne neuve,
    ou un commentaire perdu) ; les lignes nues déjà à HEAD restent permises. Un README absent à HEAD
    (plugin neuf) : toutes ses lignes sont neuves."""
    readme = plugin / "README.md"
    text = readme.read_text(encoding="utf-8") if readme.is_file() else ""
    old = set(bare_tree_names(git_show(REPO, f"HEAD:plugins/{plugin.name}/README.md"), "tests"))
    bare = [f"{plugin.name}/hooks/{name}" for name in bare_tree_names(text, "hooks")]
    bare += [f"{plugin.name}/tests/{name}" for name in bare_tree_names(text, "tests") if name not in old]
    return bare


def retired_list(plugin):
    """Les termes retirés d'un plugin : [(version qui l'a retiré, terme)], vide sans liste."""
    path = plugin / RETIRED_FILE
    if not path.is_file():
        return []
    terms = []
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        version, sep, term = line.partition("\t")
        if not sep or not version_of(version) or not term.strip():
            raise Failed(f"{plugin.name}/{RETIRED_FILE}:{n} : « <version><tabulation><terme> » attendu")
        terms.append((version_of(version), term.strip()))
    return terms


def changelog_versions(lines):
    """La version de l'entrée du CHANGELOG à laquelle appartient chaque ligne (None avant la première)."""
    current = None
    for line in lines:
        if line.startswith("## "):
            current = version_of(line) or current
        yield current


def retired_terms(plugin, admitted_path=None):
    """Les termes retirés encore présents dans le README, les consignes, ou une entrée du CHANGELOG
    plus récente que la version qui les a retirés (les entrées d'avant, et la sienne, les racontent)."""
    terms = retired_list(plugin)
    if not terms:
        return []
    problems = []
    admitted = admitted_counts(admitted_path or ADMITTED_RETIRED)
    # La règle du plugin (`config/rules/<plugin>.md`) aussi : un terme retiré du mod y était resté.
    rule = plugin.parent.parent / "config" / "rules" / f"{plugin.name}.md"
    # Un test rangé à côté de ses consignes (`skills/<skill>/<nom>.test.mjs`) reste libre, comme `tests/` :
    # il peut citer un terme retiré pour vérifier qu'il a disparu.
    sources = [(path, f"{plugin.name}/{rel}", rel == "CHANGELOG.md") for path, rel in files_of(plugin)
               if rel in ("README.md", "CHANGELOG.md")
               or (rel.split("/")[0] in INSTRUCTION_DIRS and ".test." not in path.name)
               # Les types du plugin (`types/*.d.ts`) aussi : six anciens mots y étaient restés.
               or (rel.startswith("types/") and rel.endswith(".d.ts"))]
    if rule.is_file():
        sources.append((rule, f"config/rules/{plugin.name}.md", False))
    for path, where, is_changelog in sources:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        versions = list(changelog_versions(lines)) if is_changelog else [None] * len(lines)
        found = [f"{where}:{n} : terme retiré en {'.'.join(map(str, retired_in))} « {term} »"
                 for n, (line, at) in enumerate(zip(lines, versions), 1) for retired_in, term in terms
                 if term in line and not (is_changelog and (at is None or at <= retired_in))]
        # Une valeur enregistrée ou une décision gardée exprès est admise, fichier par fichier, à son
        # compte : au-delà, chaque occurrence du fichier est montrée, l'admise comprise.
        allowed = admitted.get(where, 0)
        if len(found) > allowed:
            problems += [f"{p} ({allowed} admis dans le fichier, {ADMITTED_RETIRED.name})" if allowed else p for p in found]
    return problems


def headings(path):
    """Les titres markdown d'un fichier (`#` à `######`), sans leurs dièses ni leurs espaces de bord."""
    return {m.group(1).strip() for m in re.finditer(r"^#{1,6}\s+(.+)$", path.read_text(encoding="utf-8", errors="replace"), re.M)}


def section_target(root, source, ref):
    """Le fichier que vise un renvoi de section : depuis le dépôt, à côté du fichier qui renvoie, ou parmi
    les règles et les références communes (un nom nu, `agents.md`) ; None hors de `SECTION_HOMES`. Rend
    (chemin depuis le dépôt, chemin, existe)."""
    homes = [root / home for home in SECTION_HOMES]
    installed = INSTALLED_CONFIG.fullmatch(ref)
    if installed:
        ref = installed.group(1)
    candidates = [root / ref, source.parent / ref] + ([home / ref for home in homes] if "/" not in ref else [])
    for path in candidates:
        if path.is_file() and any(path.resolve().is_relative_to(h.resolve()) for h in homes):
            return path.resolve().relative_to(root.resolve()).as_posix(), path, True
    if ref.split("/")[0] == "config" and "/".join(ref.split("/")[:2]) in SECTION_HOMES:
        return ref, None, False
    # Un nom nu écrit depuis une règle ou une référence commune vise un fichier voisin : disparu, il est
    # introuvable, jamais hors du contrôle.
    beside = source.parent / ref
    if "/" not in ref and any(source.resolve().is_relative_to(h.resolve()) for h in homes):
        return beside.resolve().relative_to(root.resolve()).as_posix(), None, False
    return None


def section_refs(plugin):
    """Les renvois de section du plugin (hors tests et CHANGELOG, qui raconte des titres d'hier) et de sa
    règle (`config/rules/<plugin>.md`) vers un titre absent des règles et des références communes."""
    root = plugin.parent.parent
    rule = root / "config" / "rules" / f"{plugin.name}.md"
    sources = [(path, f"{plugin.name}/{rel}") for path, rel in files_of(plugin)
               if not rel.startswith("tests/") and ".test." not in path.name and rel != "CHANGELOG.md"
               and path.suffix in {".md", ".ts", ".tsx", ".js", ".mjs", ".py", ".txt"}]
    if rule.is_file():
        sources.append((rule, f"config/rules/{plugin.name}.md"))
    problems, titles = [], {}
    for path, where in sources:
        for n, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            for m in SECTION_REF.finditer(line):
                found = section_target(root, path, m.group(2))
                if found is None:
                    continue
                shown, target, exists = found
                if not exists:
                    problems.append(f"{where}:{n} : renvoi à la section « {m.group(1)} » de {shown}, fichier introuvable")
                elif m.group(1).strip() not in titles.setdefault(shown, headings(target)):
                    problems.append(f"{where}:{n} : renvoi à la section « {m.group(1)} » de {shown}, qui n'a pas ce titre")
    return problems


def export_terms(plugin):
    """Ce que l'export public refuserait dans les fichiers du plugin (tests compris) : adresses mail hors
    de la liste permise, dossiers personnels, termes de la liste privée, dans le nom et le contenu de
    chaque fichier (le contenu des binaires excepté, que l'export lit aussi) ; les règles de
    `problems_in` du script d'export. Une adresse de test n'avait été vue qu'à l'export. None sans ce
    script (version publique)."""
    try:
        import export_public
    except ImportError:
        return None
    denylist = []
    if EXPORT_DENYLIST.is_file():
        try:
            denylist = export_public.load_denylist(EXPORT_DENYLIST.read_text(encoding="utf-8"))
        except SystemExit as err:
            raise Failed(str(err))
    # Ce qui partira : les fichiers suivis et les nouveaux non ignorés, pas ceux que git ignore (un
    # réglage local ou un journal de débogage, que l'export ne lit pas). La copie de l'index du hook
    # pre-commit, hors du dépôt, ne porte que des fichiers suivis : tous se lisent.
    inside = plugin.resolve().is_relative_to(REPO.resolve())
    listed = git(["ls-files", "--cached", "--others", "--exclude-standard", "--", plugin.as_posix()], 60) if inside else None
    kept = None if listed is None else {(REPO / p).resolve() for p in listed.splitlines()}
    problems = []
    for path, rel in files_of(plugin):
        if kept is not None and path.resolve() not in kept:
            continue
        found_in = export_public.problems_in(rel, f"{label_of(plugin)}/{rel} (nom)", denylist)
        data = path.read_bytes()
        if b"\0" not in data[:8000]:
            found_in += export_public.problems_in(data.decode("utf-8", "replace"), f"{label_of(plugin)}/{rel}", denylist)
        for where, rule, found in found_in:
            problems.append(f"{where} : {rule} « {found} », refusé par l'export public (scripts/export_public.py)")
    return problems


def check_export_terms(plugin):
    log("→ termes de l'export public (adresses, dossiers personnels, termes interdits)")
    problems = export_terms(plugin)
    if problems is None:
        log("  pas de scripts/export_public.py : contrôle sans objet")
    elif problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{plugin.name} : {len(problems)} terme(s) que l'export public refuserait")
    else:
        log("  ok")


def code_of(line):
    """La partie code d'une ligne JS ou TS : sans commentaire `//`, vide pour une ligne de bloc `/* */`."""
    stripped = line.lstrip()
    if stripped.startswith(("*", "/*", "//")):
        return ""
    m = re.search(r"(?:^|\s)//", line)
    return line[:m.start()] if m else line


def spreads_into_minmax(code):
    """Vrai si un appel `Math.min(` ou `Math.max(` de la ligne étale une liste au premier niveau de ses arguments."""
    for m in MINMAX_CALL.finditer(code):
        depth = 0
        for i in range(m.end(), len(code)):
            c = code[i]
            if c in "([{":
                depth += 1
            elif c in ")]}":
                if depth == 0:
                    break
                depth -= 1
            elif depth == 0 and code.startswith("...", i):
                return True
    return False


def code_files(plugin):
    """Les fichiers de code du plugin hors tests, que relisent les règles du code."""
    for path, rel in files_of(plugin):
        if path.suffix in {".ts", ".tsx", ".js", ".mjs", ".cjs"} and not rel.startswith("tests/") and ".test." not in path.name:
            yield path, rel


def detached_doc_blocks(lines):
    """Les blocs `/** */` suivis directement d'un autre (des lignes vides au plus entre eux) :
    [(première ligne du bloc, sa dernière, première ligne du bloc suivant)], numérotées depuis 1."""
    found = []
    in_doc = False
    start = prev = None
    for n, line in enumerate(lines, 1):
        s = line.strip()
        if not in_doc and s.startswith("/**"):
            if prev is not None:
                found.append((prev[0], prev[1], n))
            start = n
            # Le bloc se ferme sur la ligne où paraît `*/` ; du code après lui (`/** @x */ export …`)
            # fait de la ligne une ligne de code, jamais un bloc détaché que `--fix` effacerait.
            close = s.find("*/", 2)
            in_doc = close < 0
            prev = None if in_doc or s[close + 2:].strip() else (start, n)
        elif in_doc:
            close = s.find("*/")
            if close >= 0:
                in_doc = False
                prev = None if s[close + 2:].strip() else (start, n)
        elif s:
            prev = None
    return found


def code_rules(plugin):
    """Hors tests : pas de liste étalée dans Math.min/max, pas de bloc /** */ suivi directement d'un autre ; tests
    compris, pas de « \\n » littéral dans une ligne `//` ajoutée (`literal_newlines`)."""
    problems = []
    for path, rel in code_files(plugin):
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        found = [(n, "liste étalée dans Math.min/max (une boucle à la place)")
                 for n, line in enumerate(lines, 1) if spreads_into_minmax(code_of(line))]
        blocks = detached_doc_blocks(lines)
        slipped = slipped_blocks(plugin, rel, lines, blocks)
        found += [(nxt, slipped_message(slipped[start]) if start in slipped else
                   f"bloc /** */ suivi directement d'un autre (ligne {end}) : le premier ne documente rien (scripts/check.sh --fix le retire)")
                  for start, end, nxt in blocks]
        problems += [f"{plugin.name}/{rel}:{n} : {what}" for n, what in sorted(found)]
    return problems + literal_newlines(plugin)


# Un « \n » littéral (barre oblique inverse, puis `n`) suivi d'un blanc et d'un autre signe : dans une ligne `//`,
# la trace d'un texte passé à `patch.py` en argument, dont la ligne suivante est restée dans le commentaire (une
# assertion de test commentée ainsi n'avait été vue qu'à la relecture).
LITERAL_NEWLINE = re.compile(r"\\n[ \t]+\S")


def literal_newlines(plugin):
    """Les lignes `//` (hors blancs en tête) d'un `.ts` ou `.tsx` du plugin, tests compris, absentes de `HEAD`
    (ajoutées ou changées), qui portent un « \n » littéral suivi d'un blanc et d'un autre signe ; une ligne déjà
    à `HEAD`, et un « \n » hors d'un commentaire `//` (chaîne, expression régulière), passent."""
    problems = []
    for path, rel in files_of(plugin):
        if path.suffix not in {".ts", ".tsx"}:
            continue
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        candidates = [(n, line) for n, line in enumerate(lines, 1)
                      if line.lstrip().startswith("//") and LITERAL_NEWLINE.search(line)]
        if not candidates:
            continue
        # `HEAD` ne se lit que pour un fichier qui a une ligne candidate : lu pour chaque fichier, il coûtait 4 s
        # à chaque contrôle statique de flow-board.
        head = git_show(REPO, f"HEAD:{shown_dir(plugin)}/{rel}")
        before = set(head.split("\n")) if head is not None else set()
        problems += [f"{plugin.name}/{rel}:{n} : « \\n » littéral suivi d'un blanc dans un commentaire // : le texte a "
                     f"sans doute été passé à patch.py en argument (l'écrire par --lot ou l'outil Edit)"
                     for n, line in candidates if line not in before]
    return problems


def slipped_message(name):
    """Le message d'un bloc glissé (`slipped_blocks`), le même pour `--fix` et la règle du code."""
    return f"ajout glissé entre le commentaire de {name} et sa déclaration : le placer au-dessus"


def slipped_blocks(plugin, rel, lines, blocks):
    """Parmi les blocs détachés `blocks` (`detached_doc_blocks` de `lines`), ceux qu'une déclaration neuve,
    avec son propre commentaire, a séparés de la déclaration qu'ils documentaient dans `HEAD` : le bloc y
    était directement au-dessus d'une ligne de code (ni vide ni un autre bloc), et cette ligne n'est plus
    celle qui suit le bloc suivant mais revient plus bas dans le fichier ; retirer le premier bloc perdrait
    alors un commentaire qui documente du code. Un commentaire réécrit juste sous l'ancien (la même
    déclaration suit le bloc suivant), ou le même bloc au-dessus d'une autre déclaration de `HEAD`, n'en
    est pas un. {première ligne du bloc : le nom de la déclaration (`DECLARED_NAME`), sinon le début de sa
    ligne}. Un fichier absent de `HEAD`, ou hors de git, n'en a aucun."""
    if not blocks:
        return {}
    head = git_show(REPO, f"HEAD:{shown_dir(plugin)}/{rel}")
    if head is None:
        return {}
    old = head.split("\n")
    found = {}
    for start, end, nxt in blocks:
        block = lines[start - 1 : end]
        # La ligne de code qui suit le bloc suivant (et les blocs et lignes vides qui le suivent).
        after = nxt - 1
        while after < len(lines):
            s = lines[after].strip()
            if not s:
                after += 1
            elif s.startswith("/**") or s.startswith("*") or s.endswith("*/"):
                after += 1
            else:
                break
        following = lines[after].strip() if after < len(lines) else ""
        rest = {line.strip() for line in lines[after + 1 :]}
        # Toutes les places du bloc dans `HEAD` : un bloc court répété (« /** Interne. */ ») qui y documentait
        # déjà la déclaration qui le suit encore est un commentaire réécrit, pas un ajout glissé, même si une
        # autre de ses copies documente une déclaration plus bas.
        belows = [old[at + len(block)].strip() for at in range(len(old) - len(block)) if old[at : at + len(block)] == block]
        if following in belows:
            continue
        below = next((b for b in belows if b and not b.startswith("/**") and b in rest), None)
        if below is not None:
            m = DECLARED_NAME.match(below)
            found[start] = m[1] if m else below[:60]
    return found


def fix_detached_docs(plugin):
    """Retire chaque bloc `/** */` suivi directement d'un autre, et les lignes vides qui l'en séparent :
    le dernier d'une suite, qui documente le code, reste. Rend ce qui a été retiré, fichier et lignes. Un
    bloc qui était, dans `HEAD`, directement au-dessus d'une déclaration (`slipped_blocks`) n'est pas
    retiré : un ajout s'est glissé entre lui et sa déclaration, et le message dit de le placer au-dessus."""
    said = []
    for path, rel in code_files(plugin):
        text = path.read_text(encoding="utf-8")
        lines = text.split("\n")
        blocks = detached_doc_blocks(lines)
        if not blocks:
            continue
        slipped = slipped_blocks(plugin, rel, lines, blocks)
        said += [f"{plugin.name}/{rel}:{nxt} : {slipped_message(slipped[start])} (rien de retiré)"
                 for start, _, nxt in blocks if start in slipped]
        blocks = [b for b in blocks if b[0] not in slipped]
        if not blocks:
            continue
        drop = {i for start, _, nxt in blocks for i in range(start, nxt)}
        kept = [line for n, line in enumerate(lines, 1) if n not in drop]
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(kept))
        said += [f"{plugin.name}/{rel}:{start} : bloc /** */ détaché retiré (lignes {start}-{end}), le bloc de la ligne {nxt} gardé"
                 for start, end, nxt in blocks]
    return said


def invisible_chars(plugin):
    """Les caractères invisibles ou séparateurs bruts des sources `.ts`, `.tsx` et `.mjs` du plugin
    (tests compris), avec le fichier, la ligne et l'échappement à écrire. Les lignes se coupent au
    seul `\\n` : `splitlines` couperait aussi à U+2028, U+2029 et U+0085, et les cacherait."""
    return [p for path, rel in files_of(plugin) if path.suffix in INVISIBLE_SUFFIXES
            for p in invisible_in(path, f"{plugin.name}/{rel}")]


def invisible_in(path, label):
    """Les caractères invisibles ou séparateurs bruts d'un fichier, nommé `label` dans les messages."""
    return invisible_in_text(path.read_text(encoding="utf-8", errors="replace"), label)


def invisible_in_text(text, label):
    """Les caractères invisibles ou séparateurs bruts d'un texte, nommé `label` dans les messages."""
    problems = []
    for n, line in enumerate(text.split("\n"), 1):
        for m in INVISIBLE.finditer(line):
            code = ord(m.group(0))
            problems.append(f"{label}:{n} : caractère invisible brut U+{code:04X}, "
                            f"écrire l'échappement \\u{code:04x} à la place")
    return problems


def check_invisibles_before_tests(plugin, paths, hooks_at=None, given=None):
    """`--test` : la règle des caractères invisibles sur les sources du plugin (tests compris) et sur les
    fichiers de test nommés hors du plugin, avant de lancer les tests ; un U+2028 brut ne donnait sinon
    que « (fail) the file did not load ». Avec `hooks_at` (`--contre`), `hooks/` est relu à ce commit,
    et avec `given` (`--hooks-de`), dans le dossier donné : le code que la copie chargera, au lieu de
    celui de l'arbre."""
    log("→ caractères invisibles bruts (sources du plugin et tests nommés)")
    root = plugin.resolve()
    outside = [p for p in paths if root not in p.parents]
    replaced = hooks_at is not None or given is not None
    problems = invisibles_at(plugin, hooks_at) if hooks_at is not None else invisibles_given(given) if given is not None else []
    problems += [p for p in invisible_chars(plugin) if not replaced or not p.startswith(f"{plugin.name}/hooks/")]
    problems += [q for p in outside for q in invisible_in(p, p.as_posix())]
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} caractère(s) invisible(s) brut(s), tests non lancés : " + " ; ".join(problems))
    log("  ok")


def is_run_value(chain):
    """Vrai si un chemin (`a.b!.c?.d`) lit une valeur relue du parcours : il passe par `run.title`,
    `run.id`, `g.id` ou un membre en `…why` (`change.why`, `kept.withdrawnWhy`), suivi ou non d'un
    membre de plus (`state.why.replace`, la valeur reste brute)."""
    parts = [p for p in re.split(r"[?!]*\.", chain.rstrip("!")) if p]
    return any(p.lower().endswith("why") or (k > 0 and (parts[k - 1], p) in RUN_VALUES) for k, p in enumerate(parts))


def raw_values(expression):
    """Les valeurs relues du parcours qu'une expression d'interpolation insère brutes : chaque chemin
    qui en lit une (`is_run_value`), hors appel d'une fonction (`inFlightWhy(g)` calcule son texte), sauf l'argument direct d'une fonction de neutralisation (`shown*(`,
    `neutral*(`, `asciiJson(`) et une condition (suivi de `?` ou d'une comparaison, ou nié par `!`).
    Une expression composée compte aussi : `.map(g => g.id)`, `String(run.title)`, `x.why ?? '—'`."""
    found = []
    for m in RUN_CHAIN.finditer(expression):
        before, after = expression[:m.start()], expression[m.end():]
        chain = m.group(0)
        if re.match(r"\s*\(", after):
            # Un appel : la fonction (`inFlightWhy(g)`) calcule son texte ; une méthode de la valeur
            # (`state.why.replace(…)`) la garde brute.
            chain = re.sub(r"[?!]*\.[^.?!]+!?$", "", chain) if re.search(r"\.[^.?!]+!?$", chain) else ""
        if not chain or not is_run_value(chain) or NEUTRAL_CALL.search(before) or CONDITION_AFTER.match(after) or re.search(r"!\s*$", before):
            continue
        found.append(m.group(0))
    return found


def raw_interpolations(plugin, admitted_path=None):
    """Les fichiers des hooks de flow-board qui insèrent dans un texte plus de valeurs relues brutes
    (`run.title`, `run.id`, `g.id`, `…why` dans un `${…}`, `raw_values`) que n'en admet
    `interpolations-admises.json` : une valeur s'y insère comme argument direct d'une fonction de
    neutralisation (`shown*`, `neutral*`, `asciiJson`) ; des sites bruts ressortaient à chaque tour de
    revue d'un groupe (9 constats à la passe « bogues »). Une interpolation qui contient un gabarit
    imbriqué n'est lue que par ses `${…}` intérieurs. `admitted_path` : une autre liste (celle de la
    copie de l'index au hook pre-commit)."""
    if plugin.name not in INTERPOLATION_PLUGINS:
        return []
    admitted = admitted_counts(admitted_path or ADMITTED_INTERPOLATIONS)
    problems = []
    for path, rel in files_of(plugin):
        if not rel.startswith("hooks/") or path.suffix not in {".ts", ".tsx"} or ".test." in path.name:
            continue
        found = [f"{n} « {value} »"
                 for n, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1)
                 for m in INTERPOLATION.finditer(code_of(line)) for value in raw_values(m.group(1))]
        allowed = admitted.get(f"{plugin.name}/{rel}", 0)
        if len(found) > allowed:
            problems.append(f"{plugin.name}/{rel} : {len(found)} valeur(s) relue(s) insérée(s) brute(s) dans un texte, "
                            f"{allowed} admis ({ADMITTED_INTERPOLATIONS.name}) ; la passer par une fonction de "
                            f"neutralisation (shown*, neutral*, asciiJson) : lignes {', '.join(found[:8])}{' …' if len(found) > 8 else ''}")
    return problems


def dead_exports(plugin, admitted_path=None):
    """Les modules de `hooks/` qui exportent plus de valeurs mortes (`export function`, `const`, `let`,
    `class`, `enum` dont le nom ne paraît dans aucun autre fichier de code du plugin, hooks, tests et
    scripts compris, `.claude-plugin/` exclu) que n'en admet `exports-admis.json` ; l'entrée du mod
    (`register` de `hooks/register.tsx`) ne compte pas. 14 fonctions avaient été exportées sans
    qu'aucun fichier les importe pendant un seul lot. `admitted_path` : une autre liste (celle de la
    copie de l'index au hook pre-commit)."""
    readers = {rel: path.read_text(encoding="utf-8", errors="replace") for path, rel in files_of(plugin)
               if path.suffix in EXPORT_READERS and not rel.startswith(".claude-plugin/")}
    names = {rel: set(re.findall(r"[A-Za-z_$][\w$]*", text)) for rel, text in readers.items()}
    admitted = admitted_counts(admitted_path or ADMITTED_EXPORTS)
    problems = []
    for rel, text in readers.items():
        if not rel.startswith("hooks/") or Path(rel).suffix not in {".ts", ".tsx"} or ".test." in rel:
            continue
        found = []
        for n, line in enumerate(text.splitlines(), 1):
            m = EXPORTED_VALUE.match(line)
            if not m or (rel, m.group(1)) == MOD_ENTRY:
                continue
            if not any(m.group(1) in words for other, words in names.items() if other != rel):
                found.append(f"{n} « {m.group(1)} »")
        allowed = admitted.get(f"{plugin.name}/{rel}", 0)
        if len(found) > allowed:
            problems.append(f"{plugin.name}/{rel} : {len(found)} valeur(s) exportée(s) qu'aucun autre fichier du plugin ne nomme, "
                            f"{allowed} admis ({ADMITTED_EXPORTS.name}) ; retirer le mot « export » ou l'importer là où elle sert : "
                            f"lignes {', '.join(found)}")
    return problems


def changelog_shape(plugin):
    """Les défauts de forme du CHANGELOG d'un plugin (fichier, ligne, défaut) ; None sans CHANGELOG."""
    path = plugin / "CHANGELOG.md"
    if not path.is_file():
        return None
    rel = f"plugins/{plugin.name}/CHANGELOG.md"
    try:
        manifest = json.loads((plugin / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8")).get("version")
    except (OSError, ValueError):
        manifest = None
    problems = []
    seen = {}
    previous = None
    is_separated = False
    in_fence = False
    for n, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
        if line.startswith("```"):
            in_fence = not in_fence
        if in_fence:
            continue
        if re.fullmatch(r"---\s*", line):
            is_separated = True
            continue
        if not line.startswith("## "):
            continue
        m = CHANGELOG_ENTRY.match(line)
        if not m:
            problems.append(f"{rel}:{n} : titre d'entrée sans version X.Y.Z en tête : « {line.strip()} »")
            is_separated = False
            continue
        version = line[3:m.end()]
        key = version_key(version)
        if not is_separated:
            problems.append(f"{rel}:{n} : pas de ligne « --- » avant l'entrée {version}")
        if previous is None and manifest is not None and version != manifest:
            problems.append(f"{rel}:{n} : première entrée {version}, mais plugin.json dit {manifest}")
        if key in seen:
            problems.append(f"{rel}:{n} : version {version} en double (déjà ligne {seen[key]})")
        elif previous is not None and key > previous[0]:
            problems.append(f"{rel}:{n} : {version} après {previous[1]} : les versions vont de la plus récente à la plus ancienne")
        seen.setdefault(key, n)
        previous = (key, version)
        is_separated = False
    if previous is None:
        problems.append(f"{rel} : aucune entrée « ## <version> — <date> »")
    return problems


def check_changelog(plugin):
    log("→ forme du CHANGELOG")
    problems = changelog_shape(plugin)
    if problems is None:
        log("  pas de CHANGELOG : contrôle sans objet")
    elif problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{plugin.name} : {len(problems)} défaut(s) de forme du CHANGELOG")
    else:
        log("  ok")


def check_ticket_refs(plugin, refs):
    """Le verdict de la règle des renvois aux tickets et aux dossiers de travail sur les renvois `refs`
    (`ticket_refs`) : leur détail sous l'étape, puis l'échec, ou, pour un plugin de `PENDING`, le seul
    signalement ; la même phrase pour `--quick`, la suite complète et `--test` (`single_test`)."""
    pending = PENDING.get(plugin.name)
    if refs and pending:
        log(f"  {len(refs)} à reprendre, signalés sans échec ({pending}) :")
        for p in refs:
            log(f"    {p}")
    elif refs:
        log("\n".join(f"  {p}" for p in refs))
        raise Failed(f"{plugin.name} : {len(refs)} renvoi(s) aux tickets ou aux dossiers de travail")
    else:
        log("  ok")


def static_checks(plugin, every=False):
    """Les contrôles statiques ; rend les fichiers absents de l'arbre « Architecture » et ses lignes sans
    commentaire (`architecture_bare`), qui ne coupent pas les contrôles suivants (un fichier de test nouveau arrêtait toute la suite) mais échouent à la
    fin (`fail_deferred`). Lève `Failed` au premier contrôle en échec ; avec `every` (`--quick`), tous les
    contrôles tournent d'abord, puis un seul `Failed` nomme chacun de ceux qui ont échoué, l'arbre
    « Architecture » compris (sinon perdu) : un worker relançait `--quick` une fois par échec à découvrir.
    Un seul échec garde son message tel quel."""
    failures = []

    def checked(control):
        start = len(CAPTURED)
        try:
            control()
        except Failed as err:
            # Sous `--resume`, le détail du contrôle en échec (son titre et ses lignes `fichier:ligne`) se
            # réimprime avant la ligne « ÉCHEC : … » (`report_failure`).
            FAILED_DETAILS.extend(CAPTURED[start:])
            if not every:
                raise
            failures.append(str(err))
            log("  en échec : les autres contrôles statiques continuent")

    log("→ renvois aux tickets et aux dossiers de travail")
    checked(lambda: check_ticket_refs(plugin, ticket_refs(plugin)))
    pending = PENDING.get(plugin.name)
    log("→ arbre « Architecture » du README")
    gaps = architecture_gaps(plugin)
    deferred = [f"{g} : absent de l'arbre « Architecture » du README (scripts/check.sh --fix {plugin.name} "
                f"l'ajoute, puis écrire son commentaire)" for g in gaps or []]
    if gaps is not None:
        deferred += [f"{b} : ligne de l'arbre « Architecture » du README sans commentaire (l'écrire, d'après le fichier)"
                     for b in architecture_bare(plugin)]
    if gaps is None:
        log("  pas d'arbre « Architecture » : contrôle sans objet")
    elif deferred and pending:
        log(f"  {len(deferred)} à reprendre, signalés sans échec ({pending}) :")
        for p in deferred:
            log(f"    {p}")
        deferred = []
    elif deferred:
        log("\n".join(f"  {p}" for p in deferred))
        log("  signalé, en échec à la fin (ou avec l'échec d'un autre contrôle statique de --quick) : les autres contrôles continuent")
    else:
        log("  ok")

    def code_rules_check():
        log("→ termes retirés")
        retired = retired_terms(plugin)
        log("→ renvois de section vers les règles et les références communes")
        sections = section_refs(plugin)
        log("→ règles du code (Math.min/max étalé, doc détachée, « \\n » littéral dans un commentaire, caractères invisibles bruts, valeurs relues brutes, exports morts)")
        rules = retired + sections + code_rules(plugin) + invisible_chars(plugin) + raw_interpolations(plugin) + dead_exports(plugin)
        if rules:
            log("\n".join(f"  {p}" for p in rules))
            raise Failed(f"{plugin.name} : {len(rules)} terme(s) retiré(s) ou entorse(s) aux règles du code")
        log("  ok")

    checked(code_rules_check)
    checked(lambda: check_module_sizes(plugin))
    checked(lambda: check_export_terms(plugin))
    checked(lambda: check_changelog(plugin))
    checked(lambda: check_versions(plugin))
    if failures:
        if deferred:
            failures.append(deferred_message(deferred))
        if len(failures) == 1:
            raise Failed(failures[0])
        # « | » entre deux contrôles : un message (celui de la taille des modules) porte déjà des « ; ».
        raise Failed(f"{label_of(plugin)} : {len(failures)} contrôles statiques en échec : " + " | ".join(failures))
    return deferred


def module_sizes(plugin):
    """La taille en octets (jamais en caractères) de chaque fichier de code de `hooks/` du plugin, face au
    plafond du moteur : (au-delà, en échec ; sous la marge, en avertissement), une ligne chacun."""
    over, near = [], []
    for path, rel in files_of(plugin):
        if not rel.startswith("hooks/") or path.suffix not in MODULE_SUFFIXES:
            continue
        size = path.stat().st_size
        where = f"{plugin.name}/{rel} : {size} octets"
        if size > MODULE_CEILING:
            over.append(f"{where}, {size - MODULE_CEILING} au-delà du plafond de {MODULE_CEILING} du moteur, qui ne le lit pas "
                        f"(« is over 1048576 bytes and was not read ») : le mod ne se charge plus ; sortir des déclarations "
                        f"vers un autre module (scripts/deplace.py)")
        elif MODULE_CEILING - size < MODULE_MARGIN:
            near.append(f"{where}, {MODULE_CEILING - size} octets de marge sous le plafond de {MODULE_CEILING} du moteur "
                        f"(moins de {MODULE_MARGIN}) : sortir des déclarations vers un autre module (scripts/deplace.py)")
    return over, near


def check_module_sizes(plugin):
    """Le contrôle de taille des modules de `hooks/` : en échec au-delà du plafond du moteur, en
    avertissement sous la marge (`warn`), sans couper les contrôles."""
    log(f"→ taille des modules de hooks/ (plafond de {MODULE_CEILING} octets du moteur, avertissement sous {MODULE_MARGIN} de marge)")
    over, near = module_sizes(plugin)
    for msg in near:
        warn(msg)
    if over:
        log("\n".join(f"  {p}" for p in over))
        raise Failed(f"{len(over)} module(s) de hooks/ au-delà du plafond de {MODULE_CEILING} octets du moteur : " + " ; ".join(over))
    log(f"  {len(near)} sous la marge, avertissement à la fin" if near else "  ok")


def deferred_message(deferred):
    """Le message d'échec des défauts de l'arbre « Architecture » signalés sans couper la suite."""
    return f"{len(deferred)} défaut(s) de l'arbre « Architecture » (fichier absent, ligne sans commentaire)"


def fail_deferred(deferred):
    """L'échec, en fin de contrôles, des défauts signalés sans couper la suite."""
    if deferred:
        start = len(CAPTURED)
        log("\nSignalés plus haut, sans arrêter les contrôles :")
        log("\n".join(f"  {p}" for p in deferred))
        FAILED_DETAILS.extend(CAPTURED[start:])
        raise DeferredFailed(deferred_message(deferred))


# --- versions -----------------------------------------------------------------


def manifest_rel(plugin):
    return f"plugins/{plugin.name}/.claude-plugin/plugin.json"


def manifest_version(plugin, rev=None):
    """La version de `plugin.json` : dans l'arbre de travail (`rev` None), dans l'index (`rev` vide)
    ou à une révision ; None si le fichier y manque ou ne se lit pas."""
    try:
        if rev is None:
            text = (plugin / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8")
        else:
            text = git(["show", f"{rev}:{manifest_rel(plugin)}"])
            if text is None:
                return None
        version = json.loads(text).get("version")
    except (OSError, ValueError):
        return None
    return version if isinstance(version, str) else None


def version_advance(plugin, rev=None):
    """Une version posée par la branche (différente de celle du point où elle part de la référence)
    doit être strictement plus grande que celle de `main` et de `origin/main` : sinon une autre
    discussion a publié ce numéro, ou un plus grand, entre-temps. Une branche qui n'a pas touché
    à la version ne demande rien, même en retard sur la référence ; pendant une fusion, une version
    qui est celle de la branche fusionnée (`MERGE_HEAD`) vient d'elle, pas de cette branche."""
    current = manifest_version(plugin, rev)
    if current is None:
        return []
    if git(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]) is not None and manifest_version(plugin, "MERGE_HEAD") == current:
        return []
    problems = []
    for ref in VERSION_REFS:
        if git(["rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}"]) is None:
            continue
        base = git(["merge-base", "HEAD", ref])
        before = manifest_version(plugin, base) if base else None
        there = manifest_version(plugin, ref)
        if before is None or there is None or before == current:
            continue
        if version_key(current) is None or version_key(there) is None or version_key(current) <= version_key(there):
            problems.append(f"{manifest_rel(plugin)} : version {current}, qui n'avance pas sur {ref} ({there}) : "
                            "une autre discussion l'a publiée entre-temps ; prendre la suivante (/project:version)")
    return problems


def leftover_placeholders(plugin, rev=None):
    """Les marqueurs « 0.xx.0 » du README restés après la dernière montée de version : une ligne écrite
    avant elle (git blame), ou toute ligne quand la version change dans l'arbre ou l'index (`rev`).
    Un marqueur écrit après la dernière montée attend la prochaine : il passe. Avec `rev` vide (le hook),
    le README lu est celui de l'index, numéros de ligne compris : le marqueur non commité d'une autre
    discussion, que `scripts/bump-version.py` laisse, ne bloque le commit de version que s'il est indexé,
    ce que fait un commit par chemin (`git commit -- <chemin>` reprend le fichier entier du disque) ;
    le message dit alors de retirer cette ligne de l'index, jamais d'y écrire la version."""
    rel = f"plugins/{plugin.name}/README.md"
    if rev == "":
        text = git_show(REPO, f":{rel}")
        if text is None:
            return []
    else:
        readme = plugin / "README.md"
        if not readme.is_file():
            return []
        text = readme.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    marked = [n for n, line in enumerate(lines, 1) if PLACEHOLDER in line]
    if not marked:
        return []
    current = manifest_version(plugin, rev)
    # Les marqueurs que `bump-version.py` remplace : la même règle que lui, celle de `placeholders.py`.
    replaced = replaced_lines(git_show(REPO, f"HEAD:{rel}"), lines)

    def fix(n):
        if n in replaced:
            return f"scripts/bump-version.py {plugin.name} {current} le remplace"
        return ("ligne pas encore commitée, sans doute d'une autre discussion : la retirer de l'index (n'indexer que ses "
                "propres morceaux, piège « Plusieurs discussions commitent… » de CLAUDE.md), sans y écrire la version")

    if current != manifest_version(plugin, "HEAD"):
        return [f"{rel}:{n} : marqueur « {PLACEHOLDER} » alors que la version passe à {current} : {fix(n)}" for n in marked]
    last = git(["log", "-1", "--format=%H", "-G", '"version"[[:space:]]*:', "--", manifest_rel(plugin)], 60)
    if not last:
        return []
    contents = []
    if rev == "":
        # Le blame porte sur les lignes de l'index : leur texte, passé par un fichier temporaire.
        handle, copy = tempfile.mkstemp(prefix="check-readme-", suffix=".md")
        with os.fdopen(handle, "w", encoding="utf-8", newline="") as f:
            f.write(text)
        contents = ["--contents", copy]
    try:
        problems = []
        for n in marked:
            blame = git(["blame", "--porcelain", "-L", f"{n},{n}", *contents, "--", rel], 60)
            sha = blame.split(" ", 1)[0] if blame else ""
            if sha and set(sha) != {"0"} and git(["merge-base", "--is-ancestor", sha, last]) is not None:
                problems.append(f"{rel}:{n} : marqueur « {PLACEHOLDER} » resté après la montée en {current} : {fix(n)}")
        return problems
    finally:
        if contents:
            os.unlink(contents[1])


def check_versions(plugin, rev=None):
    log("→ version face à main et origin/main, marqueurs « 0.xx.0 »")
    problems = version_advance(plugin, rev) + leftover_placeholders(plugin, rev)
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{plugin.name} : {len(problems)} défaut(s) de version")
    log("  ok")


def state_mismatches(names, root=REPO):
    """Les versions de la liste « État » d'ETAT_DU_PROJET.md qui diffèrent de celle de `plugin.json`,
    pour les plugins nommés, dans le dépôt ou dans une copie de son index (`root`) ; rien sans ce
    fichier (version publique)."""
    path = root / STATE_FILE
    if not path.is_file():
        return None
    text = path.read_text(encoding="utf-8", errors="replace")
    section = re.search(r"^## État\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    problems = []
    for m in STATE_ENTRY.finditer(section.group(1) if section else ""):
        name, cited = m.group(1), m.group(2)
        if name not in names:
            continue
        actual = manifest_version(root / "plugins" / name)
        if actual is not None and actual != cited:
            problems.append(f"{STATE_FILE}, section « État » : `{name}` {cited}, mais plugin.json dit {actual}")
    return problems


def has_paths(text):
    """Vrai si l'en-tête d'une règle de projet (entre deux lignes `---`, en tête du fichier) porte une
    clé `paths:` à au moins un motif, en ligne (`paths: ["a"]`) ou en liste (`  - "a"`)."""
    header = FRONT_MATTER.match(text.lstrip("﻿").replace("\r\n", "\n"))
    # Sans commentaire YAML (` # …`) : `paths: # à remplir` est vide.
    lines = [re.sub(r"(^|\s)#.*$", "", line).rstrip() for line in header.group(1).split("\n")] if header else []
    for i, line in enumerate(lines):
        if not line.startswith("paths:"):
            continue
        inline = line[len("paths:"):].strip()
        if inline:
            return inline.strip("[]").strip(" \"',") != ""
        items = []
        for item in lines[i + 1:]:
            if not item.startswith((" ", "\t", "-")):
                break
            if item.strip().startswith("-"):
                items.append(item.strip()[1:].strip(" \"'"))
        return any(items)
    return False


def gitignore_drops(text):
    """Les fichiers gardés du dépôt que ce `.gitignore` ferait ignorer, d'après git lui-même
    (`git check-ignore`, dans un dépôt jetable, sans le fichier d'exclusions global ni les variables `GIT_*` du
    hook, qui feraient viser le dépôt du commit) : une exception retirée, mal placée, ou un dossier `.claude/`
    ignoré en entier. Chacun avec l'exception qui le garde."""
    env = without_git_env()
    with temp_dir("check-gitignore-") as tmp:
        launched(["git", "init", "-q", tmp], env=env, capture_output=True, timeout=30, check=True)
        (Path(tmp) / GITIGNORE_FILE).write_text(text or "", encoding="utf-8")
        res = launched(["git", "-c", f"core.excludesFile={os.devnull}", "check-ignore", "--no-index", *GITIGNORE_KEPT],
                       cwd=tmp, env=env, capture_output=True, text=True, timeout=30)
    if res.returncode not in (0, 1):
        raise Failed(f"git check-ignore : {res.stderr.strip()}")
    ignored = set(res.stdout.split())
    return [(path, rule) for path, rule in GITIGNORE_KEPT.items() if path in ignored]


def rules_problems(files):
    """Ce que refusent les contrôles des règles du dépôt dans les fichiers donnés, (chemin depuis la
    racine, texte ou None pour un fichier absent) : le prénom dans une règle ou une référence commune
    (avec la ligne), une règle de projet sans `paths:` non vide, un `.gitignore` (absent : vide) qui fait
    ignorer `.claude/settings.json` ou les règles de `.claude/rules/`, un test de `scripts/tests` qui crée un
    lien symbolique sans saut Windows (`symlink_problems`)."""
    problems = []
    for rel, text in files:
        if rel == GITIGNORE_FILE:
            problems += [f"{rel} : git y ignore {path} ; l'exception « {rule} » manque ou ne joue pas, et git ne suit plus ce fichier du dépôt"
                         for path, rule in gitignore_drops(text)]
        elif text is None:
            continue
        elif COMMON_RULE_FILE.fullmatch(rel):
            problems += [f"{rel}:{n} : prénom dans une règle commune exportée : écrire « l'utilisateur »"
                         for n, line in enumerate(text.split("\n"), 1) if FIRST_NAME.search(line)]
        elif PROJECT_RULE_FILE.fullmatch(rel) and not has_paths(text):
            problems.append(f"{rel} : pas d'en-tête `paths:` non vide ; une règle de projet ne se charge que par lui")
        elif SCRIPT_TEST_FILE.fullmatch(rel):
            problems += symlink_problems(rel, text)
    return problems


def symlink_problems(rel, text):
    """Les appels `symlink_to(` et `os.symlink(` d'un test de la suite Python (`rel`, son texte) que
    rien n'écarte sous Windows (`SCRIPT_TEST_FILE`) : chacun avec sa ligne et le saut à écrire. Un saut
    compte quand sa condition, évaluée comme sous Windows (`on_windows`), l'écarte : un `skipIf` vrai, un
    `skipUnless` faux sur la méthode ou la classe, un `if` faux autour de l'appel (ou vrai autour de son
    `else`) ; une condition que l'évaluation ne tranche pas ne compte pas. Un fichier que `ast` ne lit
    pas est un problème, pas un fichier sauté."""
    try:
        tree = ast.parse(text, filename=rel)
    except (SyntaxError, ValueError) as err:
        return [f"{rel}:{getattr(err, 'lineno', None) or 1} : illisible par ast ({err.__class__.__name__}) ; "
                "la règle des liens symboliques ne peut pas le relire"]
    # Les constantes du module, dans l'ordre de leurs affectations, évaluées comme sous Windows
    # (`POSIX = os.name == "posix"` vaut faux, `WINDOWS = not POSIX` vrai) ; une affectation que
    # l'évaluation ne tranche pas laisse la constante inconnue.
    consts = {}
    for node in tree.body:
        if isinstance(node, (ast.Assign, ast.AnnAssign)) and node.value is not None:
            value = on_windows(node.value, consts)
            for target in node.targets if isinstance(node, ast.Assign) else [node.target]:
                if isinstance(target, ast.Name):
                    consts[target.id] = value

    def skips_windows(decorator):
        if not isinstance(decorator, ast.Call) or not decorator.args:
            return False
        func = decorator.func
        name = func.attr if isinstance(func, ast.Attribute) else func.id if isinstance(func, ast.Name) else None
        value = on_windows(decorator.args[0], consts)
        return (name == "skipIf" and value is True) or (name == "skipUnless" and value is False)

    problems = []

    def visit(node, guarded):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            guarded = guarded or any(skips_windows(d) for d in node.decorator_list)
        if isinstance(node, ast.If):
            value = on_windows(node.test, consts)
            visit(node.test, guarded)
            for child in node.body:
                visit(child, guarded or value is False)
            for child in node.orelse:
                visit(child, guarded or value is True)
            return
        if isinstance(node, ast.Call) and is_symlink_call(node.func) and not guarded:
            problems.append(f"{rel}:{node.lineno} : lien symbolique sans saut Windows (mode développeur requis) ; "
                            f"écrire {SYMLINK_SKIP} sur sa méthode ou sa classe")
        for child in ast.iter_child_nodes(node):
            visit(child, guarded)

    visit(tree, False)
    return problems


def on_windows(expr, consts):
    """La valeur d'une condition sous Windows (`os.name` vaut "nt", `sys.platform` "win32"), les
    constantes du module prises dans `consts` : True, False, une chaîne, ou None quand l'évaluation ne la
    tranche pas (un appel, un nom inconnu). `and` et `or` coupent comme Python : `POSIX and os.geteuid()`
    vaut faux."""
    if isinstance(expr, ast.Constant) and isinstance(expr.value, (str, bool)):
        return expr.value
    if isinstance(expr, ast.Attribute) and isinstance(expr.value, ast.Name):
        return {("os", "name"): "nt", ("sys", "platform"): "win32"}.get((expr.value.id, expr.attr))
    if isinstance(expr, ast.Name):
        return consts.get(expr.id)
    if isinstance(expr, ast.UnaryOp) and isinstance(expr.op, ast.Not):
        value = on_windows(expr.operand, consts)
        return None if value is None else not value
    if isinstance(expr, ast.BoolOp):
        stop = isinstance(expr.op, ast.Or)
        unknown = False
        for operand in expr.values:
            value = on_windows(operand, consts)
            if value is None:
                unknown = True
            elif bool(value) is stop:
                return stop
        return None if unknown else not stop
    if isinstance(expr, ast.Call) and isinstance(expr.func, ast.Attribute) and expr.func.attr == "startswith" \
            and len(expr.args) == 1 and not expr.keywords:
        subject, prefix = on_windows(expr.func.value, consts), on_windows(expr.args[0], consts)
        return subject.startswith(prefix) if isinstance(subject, str) and isinstance(prefix, str) else None
    if isinstance(expr, ast.Compare) and len(expr.ops) == 1:
        left, right = on_windows(expr.left, consts), on_windows(expr.comparators[0], consts)
        if not isinstance(left, str) or not isinstance(right, str):
            return None
        op = expr.ops[0]
        if isinstance(op, (ast.Eq, ast.NotEq)):
            return (left == right) is isinstance(op, ast.Eq)
    return None


def is_symlink_call(func):
    """Vrai pour `<chemin>.symlink_to` et `os.symlink`."""
    return isinstance(func, ast.Attribute) and (
        func.attr == "symlink_to" or (func.attr == "symlink" and isinstance(func.value, ast.Name) and func.value.id == "os"))


def repo_rules_problems(root=REPO):
    """Les contrôles des règles du dépôt sur ses fichiers (`root`) : règles et références communes,
    règles de projet, `.gitignore`, liens symboliques des tests de la suite Python."""
    rels = sorted([*(p.relative_to(root).as_posix() for home in (*SECTION_HOMES, ".claude/rules")
                     for p in (root / home).glob("*.md")),
                   *(p.relative_to(root).as_posix() for p in (root / "scripts" / "tests").glob("*.py"))])
    paths = [root / rel for rel in [*rels, GITIGNORE_FILE]]
    return rules_problems((path.relative_to(root).as_posix(), path.read_text(encoding="utf-8", errors="replace") if path.is_file() else None)
                          for path in paths)


def check_repo_rules(problems):
    log("→ règles du dépôt (prénom dans les règles communes, `paths:` des règles de projet, exceptions de .gitignore, saut Windows des liens symboliques des tests de scripts/tests)")
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} entorse(s) aux règles du dépôt : " + " ; ".join(problems))
    log("  ok")


def check_state(names, root=REPO):
    log(f"→ versions de la liste « État » de {STATE_FILE}")
    problems = state_mismatches(names, root)
    if problems is None:
        log(f"  pas de {STATE_FILE} : contrôle sans objet")
    elif problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} version(s) de la liste « État » à mettre à jour")
    else:
        log("  ok")


# --- API du moteur dans le Claude Code de l'app -------------------------------


def engine_declarations(binary):
    """Les types de l'API des mods que le Claude Code de l'app embarque (compressés en zstd dans son
    binaire), gardés en cache par binaire ; (texte, None), ou (None, raison) s'ils ne se lisent pas."""
    try:
        stat = binary.stat()
    except OSError as err:
        return None, str(err)
    tag = hashlib.sha256(f"{binary}|{stat.st_size}|{stat.st_mtime_ns}".encode("utf-8")).hexdigest()[:16]
    cache = Path(tempfile.gettempdir()) / f"check-engine-{tag}.d.ts"
    if cache.is_file():
        return cache.read_text(encoding="utf-8"), None
    zstd = shutil.which("zstd")
    if not zstd:
        return None, "zstd introuvable (il décompresse les types embarqués)"
    data = binary.read_bytes()
    marker = ENGINE_INTERFACE.encode("utf-8")
    at = data.find(ZSTD_MAGIC)
    while at >= 0:
        try:
            res = launched([zstd, "-dc", "-q"], input=data[at:at + 8_000_000], capture_output=True, timeout=60)
        except (OSError, subprocess.TimeoutExpired):
            res = None
        if res is not None and marker in res.stdout:
            text = res.stdout.decode("utf-8", errors="replace")
            try:
                cache.write_text(text, encoding="utf-8")
            except OSError:
                pass
            return text, None
        at = data.find(ZSTD_MAGIC, at + 1)
    return None, "types de l'API absents du binaire"


def engine_api(text):
    """{espace: membres} de l'interface du moteur (`$.<espace>.<membre>`), lus à l'indentation des
    types que le moteur écrit : un espace à 6 espaces, ses membres à 10."""
    api = {}
    space = None
    lines = text.splitlines()
    start = next((i for i, line in enumerate(lines) if line.strip() == ENGINE_INTERFACE), None)
    for line in lines[start + 1:] if start is not None else []:
        if line.startswith("  }"):
            break
        top = re.match(r"^      (?:readonly )?(\w+)\??:\s*(\{)?", line)
        if top:
            space = top.group(1)
            api.setdefault(space, set())
            continue
        member = re.match(r"^          (?:readonly )?(\w+)\??\s*[:(<]", line)
        if member and space is not None:
            api[space].add(member.group(1))
    return api


def engine_calls(plugin):
    """Les appels `$.<espace>.<membre>` du code des hooks : [(fichier:ligne, espace, membre)]."""
    calls = []
    for path, rel in files_of(plugin):
        if not rel.startswith("hooks/") or path.suffix not in {".ts", ".tsx", ".js", ".mjs", ".cjs"}:
            continue
        for n, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            for m in API_CALL.finditer(code_of(line)):
                calls.append((f"{label_of(plugin)}/{rel}:{n}", m.group(1), m.group(2)))
    return calls


def check_engine_api(plugin, desktop):
    """Chaque appel de l'API du moteur existe dans le Claude Code de l'app : une API qu'il ne connaît
    pas encore efface le mod dans l'app, alors que le faux moteur des tests ne la voit pas."""
    calls = engine_calls(plugin)
    if not calls:
        return
    log("→ API du moteur dans le Claude Code de l'app")
    if desktop is None:
        log("  avertissement : contrôle sauté, sans le Claude Code de l'app")
        return
    binary, version = desktop
    text, reason = engine_declarations(Path(binary))
    if text is None:
        log(f"  avertissement : contrôle sauté, {reason}")
        return
    api = engine_api(text)
    missing = [f"{where} : $.{space}.{member} inconnu du Claude Code de l'app {version}"
               for where, space, member in calls if member not in api.get(space, ())]
    if missing:
        log("\n".join(f"  {p}" for p in missing))
        raise Failed(f"{plugin.name} : {len(missing)} appel(s) d'une API que l'app ne connaît pas encore")
    log(f"  ok ({len({(s, m) for _, s, m in calls})} appels, app {version})")


# --- types --------------------------------------------------------------------


def main_clone():
    """Le clone principal du dépôt : celui dont un worktree partage le dossier .git."""
    code, out = run(["git", "rev-parse", "--git-common-dir"], 30)
    return (REPO / out.strip()).resolve().parent if code == 0 and out.strip() else REPO


def types_written_by(types):
    head = (types / "claude-code" / "index.d.ts")
    if not head.is_file():
        return None
    with open(head, encoding="utf-8", errors="replace") as f:
        m = re.search(r"Written by Claude Code (\S+?)\.?$", f.readline().strip())
    return m.group(1) if m else None


def ensure_types(plugin):
    """Les types du moteur du plugin ; copiés au besoin depuis le clone principal (le même plugin,
    sinon le plus récent d'un autre : ce sont les types du moteur, pas ceux du plugin)."""
    types = plugin / ".claude-plugin" / "types"
    if (types / "tsconfig.json").is_file():
        return types_written_by(types)
    clone = main_clone()
    # Le même dossier dans le clone principal : `plugins/<nom>`, ou `scripts/sonde` pour la sonde.
    same = clone / shown_dir(plugin) / ".claude-plugin" / "types"
    candidates = [same] if (same / "tsconfig.json").is_file() and same != types else []
    if not candidates:
        others = [d for root in {clone, REPO} for d in (root / "plugins").glob("*/.claude-plugin/types")
                  if (d / "tsconfig.json").is_file() and d != types]
        others.sort(key=lambda d: version_of(types_written_by(d) or "") or (), reverse=True)
        candidates = others[:1]
    if not candidates:
        raise Failed(f"types du moteur absents de {plugin.name} et du clone principal : lancer une fois "
                     f"`claude --plugin-dir {shown_dir(plugin)}` en session interactive, puis quitter")
    shutil.copytree(candidates[0], types)
    log(f"  types du moteur copiés depuis {candidates[0]}")
    return types_written_by(types)


def typecheck(plugin):
    if not (plugin / "tsconfig.json").is_file():
        return
    log(f"→ types ({TYPESCRIPT} par npx)")
    written = ensure_types(plugin)
    log(f"  types écrits par Claude Code {written or '(version inconnue)'}")
    step(f"tsc -p {shown_dir(plugin)}", [tool("npx"), "--yes", "-p", TYPESCRIPT, "tsc", "-p", plugin], 600)


# --- tests et validation ------------------------------------------------------


def node_tests(plugin):
    tests = sorted(t for folder in ("skills", "tests") if (plugin / folder).is_dir() for t in (plugin / folder).rglob("*.test.mjs"))
    if tests:
        # Nommés depuis le dossier qui porte `plugins/` : le dépôt, ou la copie de l'index du pre-commit.
        step("node --test " + " ".join(t.relative_to(plugin.parent.parent).as_posix() for t in tests),
             # Sans les variables `GIT_*` du hook : un test qui fait `git add` dans un dépôt jetable écrirait
             # sinon dans l'index du vrai commit (`without_git_env`).
             [tool("node"), "--test", *tests], 600, r"pass \d+", base=without_git_env())


# La file d'attente des suites complètes : une seule suite du moteur (`plugin_tests`) à la fois sur le
# poste, tous clones et worktrees confondus. Le tour est un verrou du système sur ce fichier (`flock`,
# `msvcrt.locking` sous Windows), sur le modèle de `take_lock` (`scripts/decision.py`), pris une fois par
# processus et tenu par lui seul (le fichier s'ouvre non héritable : aucune commande lancée n'en hérite),
# que le système relâche à sa mort. Le fichier n'est jamais supprimé ; son chemin ne se règle ni par une
# variable d'environnement ni par une option (les tests remplacent la constante).
QUEUE_LOCK = Path.home() / ".claude" / "check-suites.lock"
QUEUE_WAIT = 3600  # l'attente du tour, au plus, en secondes, puis l'échec sans suite lancée
QUEUE_REPORT = 300  # une ligne d'attente à la première attente, puis toutes les 5 minutes
QUEUE_POLL = 1.0  # l'intervalle entre deux essais du verrou
# L'octet verrouillé sous Windows (`msvcrt.locking` verrouille une plage d'octets, de façon impérative) :
# loin après la ligne du tenant, qui se lit donc encore quand un autre tient le tour.
QUEUE_OFFSET = 4096
QUEUE_SHOWN = 200  # la ligne du tenant affichée, au plus, une fois nettoyée
QUEUE_TITLE = "file d'attente des suites complètes"
# La ligne du tenant : « <pid> <HH:MM> <racine du worktree> », chiffres ASCII seulement.
HOLDER_LINE = re.compile(r"([0-9]{1,10}) ([0-9]{2}:[0-9]{2}) (.+)")
QUEUE_HANDLE = None  # le fichier du tour, une fois pris, gardé ouvert jusqu'à la fin du processus


def queue_unusable(err):
    return Failed(f"{QUEUE_TITLE} : fichier de verrou inutilisable ({err}) ; aucune suite lancée")


def try_turn(handle):
    """Un essai du verrou du tour, sans attendre ; lève `OSError` quand il n'est pas pris."""
    if fcntl:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    else:
        handle.seek(QUEUE_OFFSET)
        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)


def turn_busy(err):
    """Vrai quand l'essai a échoué parce qu'un autre processus tient le tour ; toute autre erreur rend le
    fichier inutilisable."""
    if fcntl:
        return isinstance(err, BlockingIOError)
    return err.errno in (errno.EACCES, 36)  # 36 : EDEADLOCK de la bibliothèque C de Windows


def read_holder(handle):
    """La ligne du tenant, pour l'affichage seulement (jamais pour décider du tour ni pour construire un
    chemin ou une commande) : sa première ligne, lue dans les `QUEUE_OFFSET` premiers octets (jamais
    l'octet verrouillé sous Windows : le fichier est ouvert sans tampon), décodée en UTF-8 avec
    remplacement, sans caractère de contrôle ni séparateur de ligne, bornée à `QUEUE_SHOWN` signes,
    rendue en (pid, HH:MM, dossier) ; None quand elle est illisible, vide ou hors forme."""
    try:
        handle.seek(0)
        text = handle.read(QUEUE_OFFSET).decode("utf-8", "replace")
    except (OSError, ValueError):
        return None
    line = "".join(c for c in text.split("\n", 1)[0]
                   if not unicodedata.category(c).startswith("C") and unicodedata.category(c) not in ("Zl", "Zp"))
    found = HOLDER_LINE.fullmatch(line[:QUEUE_SHOWN])
    return found.groups() if found else None


def minutes(seconds):
    return int(seconds // 60)


def queue_log(msg):
    """Une ligne de la file d'attente, imprimée tout de suite, même sous `--resume` (qui garde les autres
    lignes jusqu'à la fin) : qui attend son tour le voit pendant l'attente."""
    print(msg, flush=True)


def take_turn():
    """Prend le tour de la file d'attente des suites complètes, une fois par processus (un second appel ne
    fait rien), et le garde jusqu'à la fin du processus. Attend sans ordre d'arrivée, en le disant à la
    première attente puis toutes les `QUEUE_REPORT` secondes ; lève `Failed` sans rien lancer au-delà de
    `QUEUE_WAIT` secondes, ou quand le fichier ne s'ouvre pas ou ne se verrouille pas (son dossier n'est
    jamais créé). Le tour pris, écrit la ligne du tenant ; une écriture ratée laisse le tour pris."""
    global QUEUE_HANDLE
    if QUEUE_HANDLE is not None:
        return
    try:
        handle = open(QUEUE_LOCK, "a+b", buffering=0)
    except OSError as err:
        raise queue_unusable(err)
    start = time.monotonic()
    reported = None
    while True:
        try:
            try_turn(handle)
            break
        except OSError as err:
            if not turn_busy(err):
                handle.close()
                raise queue_unusable(err)
        waited = time.monotonic() - start
        if waited >= QUEUE_WAIT:
            holder = read_holder(handle)
            handle.close()
            held = f"tenue par le processus {holder[0]}, {holder[2]}, depuis {holder[1]}" if holder else "tenue par inconnu"
            raise Failed(f"{QUEUE_TITLE} : pas de tour en {minutes(QUEUE_WAIT)} min ({held}) ; aucune suite lancée, "
                         "relancer plus tard")
        if reported is None or waited - reported >= QUEUE_REPORT:
            reported = 0.0 if reported is None else reported + QUEUE_REPORT
            holder = read_holder(handle)
            held = f"le processus {holder[0]} ({holder[2]}) depuis {holder[1]}" if holder else "inconnu"
            queue_log(f"→ {QUEUE_TITLE} : tenue par {held} ; en attente depuis {minutes(waited)} min")
        # Un signal d'arrêt finit l'attente (`on_stop` lève `Stopped`) ; ce test-ci couvre une levée perdue en route.
        if STOP is not None:
            raise Stopped(STOP)
        time.sleep(QUEUE_POLL)
    if reported is not None:
        queue_log(f"→ {QUEUE_TITLE} : tour pris après {minutes(time.monotonic() - start)} min")
    # Réécrite en place (jamais un fichier neuf renommé : un autre inode ouvrirait une seconde file).
    try:
        handle.seek(0)
        handle.truncate()
        handle.write(f"{os.getpid()} {time.strftime('%H:%M')} {REPO}\n".encode("utf-8", "replace"))
    except (OSError, ValueError):
        pass  # la ligne n'est qu'une information : le tour reste pris
    QUEUE_HANDLE = handle


def plugin_tests(plugin, claude, label):
    """Les tests du moteur d'un plugin, d'abord en mode fichier (`FIRST_STORAGE`) : en place quand son
    dossier y est déjà (un worktree, sous `.claude/`), sinon sur une copie posée sous un dossier
    `.claude/` (le clone principal, la copie de l'index du pre-commit) ; puis la relance en `$.store`
    des fichiers marqués `BOTH_STORAGES`. Une suite complète : elle prend d'abord le tour de la file
    d'attente (`take_turn`), quel que soit son appelant."""
    if not (plugin / "tests").is_dir():
        return
    take_turn()
    if storage_mode(plugin) == FIRST_STORAGE:
        step(f"claude plugin test {shown_dir(plugin)} ({label}, stockage {FIRST_STORAGE})",
             [claude, "plugin", "test", plugin], 900, r"\d+ pass")
        other_storage_tests(plugin, plugin, claude, label, None)
        return
    with temp_dir("check-fichier-") as tmp:
        copy = mode_copy(plugin, tmp, FIRST_STORAGE, None)
        step(f"claude plugin test {shown_dir(plugin)} ({label}, stockage {FIRST_STORAGE})",
             [claude, "plugin", "test", copy], 900, r"\d+ pass")
        other_storage_tests(plugin, copy, claude, label, None)


# Un fichier de test qui porte cette ligne dépend du mode de stockage de flow-board, que le mod tire de
# l'emplacement de son dossier (`claudeHome` de hooks/socle-session.ts : sous un dossier `.claude/`, le
# fichier commun des missions ; ailleurs, `$.store`) et qu'un test ne peut pas fixer lui-même. Chaque
# lancement de `claude plugin test` le relance donc sur une copie posée dans l'autre mode : un test
# vert dans un mode et rouge dans l'autre s'y voit.
BOTH_STORAGES = "Stockage : les deux modes"

# Le mode de la première passe de `claude plugin test`, partout (suite complète du clone principal ou
# d'un worktree, `--test`, `--quick`, pre-commit) : celui de l'usage réel, le fichier commun des
# missions. Trois tests qui ne servaient pas ce fichier étaient verts au pre-commit et à `--test`
# (copies hors de `.claude/`) et rouges seulement à la suite complète d'un worktree.
FIRST_STORAGE = "fichier"


def storage_mode(folder):
    """Le mode de stockage du mod chargé depuis ce dossier, par la règle de `claudeHome`."""
    return "fichier" if "/.claude/" in Path(folder).resolve().as_posix().lower() else "$.store"


def both_storage_tests(plugin, targets):
    """Les fichiers de test du moteur du plugin (chemins depuis lui) qui portent `BOTH_STORAGES`,
    parmi `targets` (tous quand None), triés."""
    found = sorted(t.relative_to(plugin) for t in (plugin / "tests").rglob("*.test.ts*")
                   if t.name.endswith((".test.ts", ".test.tsx")) and BOTH_STORAGES in t.read_text(encoding="utf-8"))
    return [t for t in found if targets is None or t in targets]


def plugin_copy(plugin, copy, keep):
    """Une copie du plugin dans `copy`, sans ses types du moteur (`.claude-plugin/types/`, qui ne
    servent qu'à `tsc` ; le `types/` du plugin reste) ni `node_modules`, avec les seuls fichiers de
    test `keep` (chemins depuis le plugin ; tous quand None ; les aides de `tests/` sans `.test.` restent)."""
    engine_types = (plugin / ".claude-plugin").resolve()
    shutil.copytree(plugin, copy, ignore=lambda folder, names: [
        n for n in names if n == "node_modules" or (n == "types" and Path(folder).resolve() == engine_types)])
    if keep is None:
        return
    for other in copy.rglob("*.test.*"):
        if other.relative_to(copy) not in keep:
            other.unlink()


def mode_copy(plugin, tmp, want, keep, hooks_at=None, given=None):
    """La copie du plugin (`plugin_copy`, fichiers de test `keep`) posée dans `tmp` pour que le mod y
    prenne le mode de stockage `want` : sous `tmp/.claude/plugins/` pour le mode fichier, `tmp/` pour
    `$.store` ; refusée quand `tmp` lui-même donne l'autre mode. Avec `hooks_at` (un commit résolu par
    `resolve_ref`), son dossier `hooks/` est celui de ce commit (`hooks_from`) ; avec `given` (un
    `HooksDir` de `--hooks-de`), celui de ce dossier (`write_hooks`)."""
    copy = (tmp / plugin.name) if want == "$.store" else (tmp / ".claude" / "plugins" / plugin.name)
    if storage_mode(copy.parent) != want:
        raise Failed(f"copie pour le mode {want} impossible : {copy} donne le mode {storage_mode(copy.parent)}")
    plugin_copy(plugin, copy, keep)
    if hooks_at:
        hooks_from(plugin, copy, hooks_at)
    elif given is not None:
        write_hooks(copy, given)
    return copy


def invisibles_at(plugin, sha):
    """La règle des caractères invisibles sur `hooks/` du plugin au commit `sha` (`--contre`), relu dans
    une copie temporaire par `hooks_from`, les messages nommant `<plugin>/hooks/…@<commit court>`."""
    with temp_dir("check-invisibles-") as tmp:
        hooks_from(plugin, tmp, sha)
        hooks = tmp / "hooks"
        return [p for path in sorted(hooks.rglob("*")) if path.is_file() and path.suffix in INVISIBLE_SUFFIXES
                for p in invisible_in(path, f"{plugin.name}/hooks/{path.relative_to(hooks).as_posix()}@{sha[:8]}")]


def resolve_ref(ref):
    """Le commit que désigne la référence de `--contre`, vérifié avant usage : refusée si elle commence
    par `-` (git la lirait comme une option) ou ne se résout pas en commit. Git la reçoit en liste
    d'arguments, jamais dans une chaîne de shell."""
    if not ref or ref.startswith("-"):
        raise Failed(f"--contre : référence refusée ({ref!r}) : elle ne peut pas être vide ni commencer par « - »")
    code, out = run(["git", "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}"], 30, cwd=REPO)
    sha = out.strip()
    if code != 0 or not re.fullmatch(r"[0-9a-f]{40,64}", sha):
        raise Failed(f"--contre : « {ref} » ne désigne aucun commit de ce dépôt")
    return sha


def hooks_from(plugin, copy, sha):
    """Remplace `hooks/` de la copie par celui du plugin au commit `sha` : ses seuls fichiers (blobs) y
    sont écrits, un fichier absent à ce commit est absent de la copie (et le dossier, s'il n'y existait
    pas). Lit le dépôt par `git ls-tree` et `git cat-file`, n'écrit que dans la copie."""
    shutil.rmtree(copy / "hooks", ignore_errors=True)
    prefix = plugin.resolve().relative_to(REPO.resolve()).as_posix() + "/hooks/"
    code, out = run(["git", "ls-tree", "-r", "-z", "--full-tree", sha, "--", prefix], 60, cwd=REPO)
    if code != 0:
        raise Failed(f"--contre : git ls-tree : {out.strip()}")
    for entry in out.split("\0"):
        if not entry:
            continue
        meta, path = entry.split("\t", 1)
        mode, kind, blob = meta.split()
        rel = path[len(prefix):] if path.startswith(prefix) else None
        if kind != "blob" or mode == "120000" or not rel or any(part in ("", ".", "..") for part in rel.split("/")):
            continue
        res = launched(["git", "cat-file", "blob", blob], cwd=str(REPO), capture_output=True, timeout=60)
        if res.returncode != 0:
            raise Failed(f"--contre : git cat-file {blob} : {res.stderr.decode('utf-8', 'replace').strip()}")
        target = copy / "hooks" / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(res.stdout)


class HooksDir:
    """Un `hooks/` pris dans un dossier de travail (`--hooks-de`), validé par `hooks_dir` : `shown`, le
    dossier tel que les messages le nomment ; `files`, ses fichiers (chemin relatif → octets), lus une
    seule fois à la validation, la copie s'écrivant depuis ce qui a été lu (`write_hooks`)."""

    def __init__(self, shown, files):
        self.shown = shown
        self.files = files


def hooks_roots():
    """Les racines sous lesquelles `--hooks-de` accepte un dossier : celle du dépôt, et `CLAUDE_JOB_DIR`
    (le dossier d'une session de fond) quand il est posé en chemin absolu ; une valeur vide ou relative
    (qui se résoudrait sous le dossier courant) n'en ouvre aucune."""
    roots = [REPO.resolve()]
    job = os.environ.get("CLAUDE_JOB_DIR", "")
    if job and Path(job).is_absolute():
        roots.append(Path(job).resolve())
    return roots


# L'attribut Windows d'un point de reparse (`stat.FILE_ATTRIBUTE_REPARSE_POINT`), et le bit « name surrogate » de son
# étiquette (`st_reparse_tag`), posé sur ceux qui renvoient à un autre chemin (jonction, lien symbolique), pas sur
# un fichier OneDrive ou dédupliqué, qui porte aussi l'attribut.
REPARSE_POINT = 0x400
NAME_SURROGATE = 0x20000000


def link_like(st):
    """Vrai pour le `lstat` d'un lien symbolique ou d'un point de reparse Windows qui renvoie à un autre chemin :
    une jonction (`mklink /J`) a le mode d'un dossier et `os.walk` y descend, mais son attribut et son étiquette
    la trahissent (jamais posés hors de Windows) ; un fichier OneDrive, point de reparse qui ne renvoie nulle
    part, passe."""
    return stat.S_ISLNK(st.st_mode) or bool(getattr(st, "st_file_attributes", 0) & REPARSE_POINT
                                            and getattr(st, "st_reparse_tag", 0) & NAME_SURROGATE)


def entry_stat(path):
    """Le `lstat` d'une entrée du dossier de `--hooks-de` (à part pour que les tests le simulent)."""
    return os.lstat(path)


def read_regular(path, label):
    """Les octets d'un fichier ordinaire, ouvert sans suivre de lien et sans attendre (`O_NOFOLLOW`,
    `O_NONBLOCK` quand le poste les a), son type revérifié sur le descripteur ouvert : un fichier changé
    en lien ou en tube entre le relevé et la lecture est refusé, une erreur de lecture aussi."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    try:
        fd = os.open(path, flags)
    except OSError as err:
        raise Failed(f"{label} : illisible ({err.strerror}), refusé")
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise Failed(f"{label} : pas un fichier ordinaire, refusé")
        chunks = []
        while True:
            chunk = os.read(fd, 1 << 20)
            if not chunk:
                return b"".join(chunks)
            chunks.append(chunk)
    except OSError as err:
        raise Failed(f"{label} : illisible ({err.strerror}), refusé")
    finally:
        os.close(fd)


def hooks_dir(arg):
    """Le dossier de `--hooks-de`, validé avant toute copie : un chemin absolu, ou relatif à la racine du
    dépôt, qui n'est pas un lien, existe, est un dossier et se résout strictement sous une racine de
    `hooks_roots` ; parcouru sans suivre de lien, il ne doit porter que des dossiers et des fichiers
    ordinaires (un lien symbolique ou un point de reparse Windows, même vers l'intérieur, un tube ou un
    dossier illisible est refusé), et au moins un fichier. Rend un `HooksDir` ; lève `Failed` sinon,
    sans rien écrire. Il ne lit que ces fichiers, jamais rien d'autre, et n'écrit jamais dans le dossier
    donné."""
    given = Path(arg)
    path = given if given.is_absolute() else REPO / given
    where = f"--hooks-de {arg}"
    try:
        top = entry_stat(path)
    except (FileNotFoundError, NotADirectoryError):
        raise Failed(f"{where} : absent")
    except OSError as err:
        raise Failed(f"{where} : illisible ({err.strerror}), refusé")
    if link_like(top):
        raise Failed(f"{where} : un lien symbolique ou un point de reparse, refusé (un dossier ordinaire)")
    if not path.exists():
        raise Failed(f"{where} : absent")
    if not path.is_dir():
        raise Failed(f"{where} : pas un dossier")
    real = path.resolve()
    roots = hooks_roots()
    if not any(root in real.parents for root in roots):
        raise Failed(f"{where} : {real} est hors de la racine du dépôt{' et de CLAUDE_JOB_DIR' if len(roots) > 1 else ''}, refusé")
    temp = Path(tempfile.gettempdir()).resolve()
    if temp == real or real in temp.parents:
        # La copie et les journaux gardés s'écrivent sous le dossier temporaire : ils tomberaient dans le dossier donné.
        raise Failed(f"{where} : le dossier temporaire du poste ({temp}) est dans ce dossier, où la copie s'écrirait, refusé")
    repo = REPO.resolve()
    shown = real.relative_to(repo).as_posix() if repo in real.parents else str(real)
    files = {}

    def unreadable(err):
        # Un dossier que le parcours ne peut pas lister se refuse : sauté, il laissait une copie incomplète.
        try:
            name = Path(err.filename).relative_to(real).as_posix() if err.filename else "?"
        except ValueError:
            name = str(err.filename)
        raise Failed(f"{where} : {'le dossier' if name == '.' else name} illisible ({err.strerror}), refusé")
    for folder, dirs, names in os.walk(real, onerror=unreadable, followlinks=False):
        dirs.sort()
        for name in sorted(dirs + names):
            entry = Path(folder) / name
            rel = entry.relative_to(real).as_posix()
            try:
                st = entry_stat(entry)
            except OSError as err:
                raise Failed(f"{where} : {rel} illisible ({err.strerror}), refusé")
            mode = st.st_mode
            if link_like(st):
                raise Failed(f"{where} : {rel} est un lien symbolique ou un point de reparse, refusé (seuls des fichiers ordinaires)")
            if stat.S_ISDIR(mode):
                continue
            if not stat.S_ISREG(mode):
                raise Failed(f"{where} : {rel} n'est pas un fichier ordinaire, refusé")
            files[rel] = read_regular(entry, f"{where} : {rel}")
    if not files:
        raise Failed(f"{where} : vide (aucun fichier), refusé")
    return HooksDir(shown, files)


def write_hooks(copy, given):
    """Remplace `hooks/` de la copie par les fichiers de `given` (un `HooksDir`), écrits depuis les octets
    déjà lus ; n'écrit que dans la copie."""
    shutil.rmtree(copy / "hooks", ignore_errors=True)
    for rel, data in given.files.items():
        target = copy / "hooks" / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)


def invisibles_given(given):
    """La règle des caractères invisibles sur les sources du `HooksDir` `given`, le code que la copie
    chargera, chacune nommée `<dossier>/<fichier>`."""
    return [p for rel, data in sorted(given.files.items()) if Path(rel).suffix in INVISIBLE_SUFFIXES
            for p in invisible_in_text(data.decode("utf-8", errors="replace"), f"{given.shown}/{rel}")]


def other_storage_tests(plugin, ran_at, claude, label, targets, hooks_at=None, outside=(), given=None):
    """Relance les fichiers marqués `BOTH_STORAGES` (parmi `targets`, et parmi les fichiers `outside`
    hors du plugin, copiés dans `tests/` comme à la première passe) sur une copie du plugin dans le
    mode de stockage qu'ils n'ont pas eu à `ran_at`, le dossier d'où ils viennent de tourner (avec
    `hooks_at`, `hooks/` pris à ce commit, avec `given`, celui du dossier de `--hooks-de`, comme la
    première passe)."""
    marked = both_storage_tests(plugin, targets)
    extra = [p for p in outside if BOTH_STORAGES in p.read_text(encoding="utf-8")]
    if not marked and not extra:
        return
    want = "$.store" if storage_mode(ran_at) == "fichier" else "fichier"
    with temp_dir("check-stockage-") as tmp:
        copy = mode_copy(plugin, tmp, want, set(marked), hooks_at, given)
        place_outside(copy, extra)
        rel = " ".join([f"{shown_dir(plugin)}/{t.as_posix()}" for t in marked]
                       + [p.relative_to(REPO.resolve()).as_posix() for p in extra])
        step(f"claude plugin test {rel} ({label}, stockage {want})", [claude, "plugin", "test", copy], 900, r"\d+ pass",
             explain=not_loaded_hint(hooks_at) if hooks_at else None)


def test_file(plugin, name):
    """Le fichier de test que nomme `name` : un chemin depuis le dépôt ou le plugin, ou un nom nu
    cherché dans `tests/` et `skills/` du plugin."""
    for candidate in (REPO / name, plugin / name):
        if candidate.is_file() and ".test." in candidate.name:
            return no_link(candidate, name).resolve()
    found = sorted(t for folder in ("tests", "skills") if (plugin / folder).is_dir()
                   for t in (plugin / folder).rglob(Path(name).name) if t.is_file() and ".test." in t.name)
    if len(found) != 1:
        where = ", ".join(t.relative_to(REPO).as_posix() for t in found) or "aucun"
        raise Failed(f"fichier de test « {name} » dans {shown_dir(plugin)} : {len(found)} trouvé(s) ({where})")
    return no_link(found[0], name)


def no_link(path, name):
    """`path`, le fichier de test que nomme `name`, refusé quand il est un lien symbolique (il pourrait
    désigner un fichier hors du plugin, copié sous un autre nom que celui donné)."""
    if path.is_symlink():
        raise Failed(f"fichier de test « {name} » : un lien symbolique, refusé (un fichier ordinaire du dépôt)")
    return path


def single_test(plugin, names, against=None, hooks_de=None):
    """Les fichiers de test nommés, avec le Claude Code du terminal : les `.test.mjs` par `node --test`
    en place ; les `.test.ts`/`.test.tsx` par `claude plugin test` sur une copie temporaire du plugin
    qui n'a que ces fichiers de test (les aides de `tests/` sans `.test.` restent), faute de filtre,
    posée en mode fichier (`FIRST_STORAGE`), puis la relance des fichiers marqués en `$.store`. Avec
    `against` (`--contre <ref>`), le `hooks/` des deux copies est celui de cette référence (`hooks_from`),
    les tests restant ceux de l'arbre : la preuve d'un test rouge sans écrire dans l'arbre ; un `.test.mjs`
    nommé est alors refusé. Un `.test.ts`/`.test.tsx` hors du plugin (un test de diagnostic gardé dans
    `travail/<sujet>/tests/`, qui casserait le pre-commit des autres discussions posé dans le plugin) est
    copié dans `tests/` de la copie, sous son nom (`outside_tests`). Avec `hooks_de` (`--hooks-de
    <dossier>`), le `hooks/` des deux copies est le contenu de ce dossier de travail, validé par
    `hooks_dir` avant toute copie (sous la racine du dépôt ou `CLAUDE_JOB_DIR`, fichiers ordinaires
    seulement) ; un `.test.mjs` nommé est alors refusé, comme `--contre`, qui ne va pas avec lui."""
    if against is not None and hooks_de is not None:
        raise Failed("--hooks-de ou --contre, pas les deux : chacun remplace hooks/ de la copie")
    paths = list(dict.fromkeys(test_file(plugin, name) for name in names))
    outside = outside_tests(plugin, paths)
    node = [p for p in paths if p.name.endswith(".test.mjs")]
    for option, value in (("--contre", against), ("--hooks-de", hooks_de)):
        if value is not None and node:
            raise Failed(f"{option} ne s'applique qu'aux tests du moteur (.test.ts, .test.tsx) : un .test.mjs tourne en "
                         "place, sans copie du plugin (" + ", ".join(p.name for p in node) + ")")
    sha = resolve_ref(against) if against is not None else None
    given = hooks_dir(hooks_de) if hooks_de is not None else None
    check_invisibles_before_tests(plugin, paths, sha, given)
    if plugin not in TOOLS.values():
        # La sonde (`TOOLS`) n'a jamais eu cette règle dans ses autres contrôles : `--test` ne la lui ajoute pas.
        log("→ renvois aux tickets et aux dossiers de travail (fichiers nommés)")
        check_ticket_refs(plugin, ticket_refs(plugin, only=paths))
    if node:
        # Comme `node_tests` : sans les variables `GIT_*` d'un hook ou d'un alias git qui le lancerait.
        step("node --test " + " ".join(p.relative_to(plugin.parent.parent).as_posix() for p in node),
             [tool("node"), "--test", *node], 600, r"pass \d+", base=without_git_env())
    engine = [p for p in paths if not p.name.endswith(".test.mjs")]
    if not engine:
        return
    claude = tool("claude")
    code, out = run([claude, "--version"], 60)
    version = out.strip().split(" ")[0] if code == 0 else "?"
    label = f"terminal {version}" + (f", hooks à {against}" if sha else "") + (f", hooks de {given.shown}" if given else "")
    engine_subset(plugin, {p.relative_to(plugin) for p in engine if p not in outside}, claude, label, sha, outside, given=given)


def outside_tests(plugin, paths):
    """Les fichiers de test de `paths` (résolus par `test_file`) hors du plugin, après contrôle : un
    `.test.ts`/`.test.tsx` sous la racine du dépôt (jamais un `.test.mjs`, qui importe par des chemins
    relatifs au plugin), dont le nom n'est pas déjà dans `tests/` du plugin (il l'écraserait dans la
    copie), ni celui d'un autre fichier nommé hors du plugin (le même fichier nommé deux fois compte une
    fois) ; lève `Failed` sinon, en disant pourquoi. Les aides sans `.test.` qui l'accompagnent ne sont
    pas copiées."""
    root, repo = plugin.resolve(), REPO.resolve()
    found = []
    for p in dict.fromkeys(paths):
        if root in p.parents:
            continue
        if not p.is_relative_to(repo):
            raise Failed(f"fichier de test {p} : hors du dépôt, refusé")
        rel = p.relative_to(repo).as_posix()
        if p.name.endswith(".test.mjs"):
            raise Failed(f"fichier de test {rel} : un .test.mjs hors du plugin est refusé (il importe par des chemins relatifs au plugin)")
        if not p.name.endswith((".test.ts", ".test.tsx")):
            raise Failed(f"fichier de test {rel} : hors du plugin, seul un .test.ts ou .test.tsx est accepté")
        if (plugin / "tests" / p.name).exists():
            raise Failed(f"fichier de test {rel} : tests/{p.name} existe déjà dans {shown_dir(plugin)}, refusé (il serait écrasé dans la copie)")
        if any(q.name == p.name for q in found):
            raise Failed(f"fichier de test {rel} : un autre fichier nommé hors du plugin porte déjà le nom {p.name}, refusé (l'un écraserait l'autre dans la copie)")
        found.append(p)
    return found


def engine_subset(plugin, targets, claude, label, sha=None, outside=(), given=None):
    """Les seuls fichiers de test du moteur `targets` (chemins depuis le plugin) d'un plugin ou de sa copie
    de l'index, et les fichiers `outside` (hors du plugin, contrôlés par `outside_tests`) copiés dans son
    `tests/` sous leur nom, par `claude plugin test` sur une copie temporaire qui n'a qu'eux (les aides de
    `tests/` sans `.test.` restent), posée en mode fichier (`FIRST_STORAGE`), puis la relance des fichiers
    marqués en `$.store` ; avec `sha`, le `hooks/` des copies est celui de ce commit (`hooks_from`), avec
    `given` (un `HooksDir`), celui du dossier de `--hooks-de` (`write_hooks`)."""
    rel = " ".join([f"{shown_dir(plugin)}/{t.as_posix()}" for t in sorted(targets)]
                   + [p.relative_to(REPO.resolve()).as_posix() for p in outside])
    with temp_dir("check-test-") as tmp:
        copy = mode_copy(plugin, tmp, FIRST_STORAGE, targets, sha, given)
        place_outside(copy, outside)
        step(f"claude plugin test {rel} ({label}, stockage {FIRST_STORAGE})", [claude, "plugin", "test", copy], 900, r"\d+ pass",
             explain=not_loaded_hint(sha) if sha else None)
        other_storage_tests(plugin, copy, claude, label, targets, sha, outside, given)


def place_outside(copy, outside):
    """Copie les fichiers de test hors du plugin dans `tests/` de la copie, sous leur nom."""
    if outside:
        (copy / "tests").mkdir(exist_ok=True)
    for p in outside:
        shutil.copyfile(p, copy / "tests" / p.name)


def split_tests(tests, plugins, known):
    """Les fichiers de `--test` et les plugins : `--test <fichier>… <plugin>` met le plugin au bout de
    la liste des fichiers ; il en sort quand aucun plugin n'est nommé à part et qu'il en nomme un."""
    tests, plugins = list(tests), list(plugins)
    if not plugins and len(tests) > 1 and tests[-1] in known:
        plugins.append(tests.pop())
    return tests, plugins


def plugin_root(plugin):
    """Le dossier qui porte `plugin` sous son chemin `shown_dir` : le dépôt, ou la copie de l'index du
    hook (`export_index`), où les sources se lisent dans leur version indexée."""
    return plugin.parents[len(Path(shown_dir(plugin)).parts) - 1]


# Les chemins que rend git à la sélection des tests, écrits tels quels : sans cela, un nom accentué
# sort entre guillemets et en octal (`core.quotePath`), et ne se lit plus comme un chemin du plugin.
RAW_PATHS = ["-c", "core.quotePath=false"]


def touched_tests(plugin, cached=False):
    """Les fichiers de test du plugin modifiés face à `HEAD` (arbre de travail ou index) ou nouveaux
    (non suivis, fichiers ignorés exclus), en chemins depuis le plugin, triés. Avec `cached`, l'index
    seul (`git diff --cached`), sans les fichiers non suivis : `plugin` est alors sa copie de l'index."""
    rel = shown_dir(plugin)
    found = set()
    commands = [["diff", *(["--cached"] if cached else []), "--name-only", "--diff-filter=d", "HEAD", "--", rel]]
    if not cached:
        commands.append(["ls-files", "--others", "--exclude-standard", "--", rel])
    for args in commands:
        out = git([*RAW_PATHS, *args], 60)
        if out is None:
            raise Failed(f"git {' '.join(args[:2])} : échec")
        found |= {p for p in out.splitlines() if ".test." in Path(p).name}
    return sorted(Path(p).relative_to(rel).as_posix() for p in found)


def diff_hunks(rel, created=None, cached=False):
    """Les blocs de `git diff -U0 HEAD -- <rel>` (arbre de travail ou index ; avec `cached`, l'index
    seul), côté nouveau : {chemin depuis le dépôt : [(première ligne, dernière)]}, un bloc qui ne fait
    que retirer valant sa seule ligne de début ; None quand git échoue. Avec `created` (un ensemble), y
    ajoute les fichiers que `HEAD` n'a pas (« --- /dev/null » : nouveaux et déjà indexés)."""
    out = git([*RAW_PATHS, "diff", *(["--cached"] if cached else []), "-U0", "--no-color", "--no-ext-diff", "HEAD", "--", rel], 60)
    if out is None:
        return None
    hunks = {}
    current = None
    absent = False
    for line in out.splitlines():
        if line.startswith("diff --git "):
            absent = False
        elif line.startswith("--- "):
            absent = line == "--- /dev/null"
        if line.startswith("+++ "):
            current = line[6:] if line.startswith("+++ b/") else None
            if current and absent and created is not None:
                created.add(current)
        elif current and (m := HUNK.match(line)):
            start, count = int(m[1]), int(m[2] if m[2] is not None else 1)
            hunks.setdefault(current, []).append((start, start + max(count, 1) - 1))
    return hunks


def changed_declarations(plugin, cached=False):
    """Les déclarations de premier niveau (motif `TOP_LEVEL`, exportées ou non) des modules de `hooks/`
    (`MODULE_SUFFIXES` : `.ts`, `.tsx`, `.js`, `.mjs`, `.cjs`) dont la plage (de sa ligne de début à la déclaration de premier niveau
    suivante, de toute sorte, dans la version lue) croise un bloc de `git diff -U0 HEAD` côté
    nouveau ; un module nouveau (non suivi, ou indexé sans être dans `HEAD`) les compte toutes. Avec
    `cached`, l'index seul, sans les fichiers non suivis, les sources lues dans la copie de l'index
    qu'est `plugin` (`plugin_root`) ; sinon l'arbre de travail. Une liste de (chemin depuis le dépôt,
    lignes du module, ligne de début, ligne de début de la suivante, blocs du module, module nouveau) ;
    None quand git échoue. Lue par `changed_exports` (les tests à lancer) et `reread_list` (le relevé à
    relire)."""
    hooks = plugin / "hooks"
    if not hooks.is_dir():
        return []
    rel = f"{shown_dir(plugin)}/hooks"
    created = set()
    hunks = diff_hunks(rel, created, cached)
    untracked = "" if cached else git([*RAW_PATHS, "ls-files", "--others", "--exclude-standard", "--", rel], 60)
    if hunks is None or untracked is None:
        return None
    news = set(untracked.splitlines()) | created
    for path in news:
        hunks[path] = [(1, float("inf"))]
    found = []
    root = plugin_root(plugin)
    for path, ranges in hunks.items():
        source = root / path
        if source.suffix not in MODULE_SUFFIXES or ".test." in source.name or not source.is_file():
            continue
        lines = source.read_text(encoding="utf-8", errors="replace").splitlines()
        starts = [n for n, text in enumerate(lines, 1) if TOP_LEVEL.match(text)] + [len(lines) + 1]
        for begin, end in zip(starts, starts[1:]):
            if any(a <= end - 1 and b >= begin for a, b in ranges):
                found.append((path, lines, begin, end, ranges, path in news))
    return found


def changed_exports(plugin, cached=False):
    """Les noms des valeurs exportées de premier niveau des modules de `hooks/` (`MODULE_SUFFIXES`) (motif
    `EXPORTED_VALUE`) dont le corps a changé face à `HEAD` (arbre de travail ou index ; avec `cached`,
    l'index seul, lu dans sa copie) : un bloc de `git diff -U0 HEAD` compte pour chaque déclaration dont
    la plage (de sa ligne de début à la déclaration de premier niveau suivante, de toute sorte, exportée
    ou non, dans la version lue) croise la sienne côté nouveau, un bloc qui ne fait que retirer valant sa
    seule ligne de début ; un module nouveau compte toutes ses valeurs exportées (`changed_declarations`).
    Une déclaration non exportée qui a changé compte pour les valeurs exportées du même module qui la
    nomment, de proche en proche dans ce module (`exports_reaching`) : sans cela, un changement interne ne
    choisissait aucun test, ce que la suite entière du commit rattrapait."""
    found = changed_declarations(plugin, cached)
    if found is None:
        raise Failed(f"git diff ou git ls-files de {shown_dir(plugin)}/hooks : échec")
    names = {m[1] for _, lines, begin, _, _, _ in found if (m := EXPORTED_VALUE.match(lines[begin - 1]))}
    privates = {}
    for path, lines, begin, _, _, _ in found:
        if not lines[begin - 1].startswith("export") and (m := DECLARED_NAME.match(lines[begin - 1])):
            privates.setdefault(path, (lines, set()))[1].add(m[1])
    for lines, changed in privates.values():
        names |= exports_reaching(lines, changed)
    return names


def exports_reaching(lines, changed):
    """Les valeurs exportées (motif `EXPORTED_VALUE`) d'un module, lu en `lines`, dont la plage (de leur
    ligne de début à la déclaration de premier niveau suivante, comme `changed_declarations`) nomme, mot
    entier, une déclaration non exportée de `changed`, ou une déclaration qui en nomme une sans être une
    valeur exportée (une non exportée, ou un type, une interface, un espace de noms exportés), de proche en
    proche ; le parcours ne sort pas du module et ne passe pas par une valeur exportée. Une
    mention dans un commentaire ou une chaîne compte aussi : dans le doute, un test de plus."""
    starts = [n for n, text in enumerate(lines, 1) if TOP_LEVEL.match(text)] + [len(lines) + 1]
    decls = []
    for begin, end in zip(starts, starts[1:]):
        if m := DECLARED_NAME.match(lines[begin - 1]):
            decls.append((m[1], bool(EXPORTED_VALUE.match(lines[begin - 1])), "\n".join(lines[begin - 1:end - 1])))
    reached, seen, todo = set(), set(changed), sorted(changed)
    while todo:
        name = todo.pop()
        word = re.compile(rf"(?<![\w$]){re.escape(name)}(?![\w$])")
        for other, exported, text in decls:
            if other == name or not word.search(text):
                continue
            if exported:
                reached.add(other)
            elif other not in seen:
                seen.add(other)
                todo.append(other)
    return reached


def head_comment(lines, begin):
    """La plage (première ligne, dernière) du commentaire de tête de la déclaration qui commence à la
    ligne `begin` : un bloc `/** */` ou des lignes `//` collés au-dessus d'elle ; None sans commentaire."""
    above = begin - 1
    if above < 1:
        return None
    if lines[above - 1].strip().startswith("//"):
        first = above
        while first > 1 and lines[first - 2].strip().startswith("//"):
            first -= 1
        return first, above
    if lines[above - 1].rstrip().endswith("*/"):
        # Remonter les lignes du bloc (« * … », « */ ») jusqu'à son « /** » ; toute autre ligne (un
        # `/* */` simple, du code fini par `*/`, la fin d'un autre bloc) : pas de commentaire de tête.
        for first in range(above, 0, -1):
            text = lines[first - 1].strip()
            if text.startswith("/**"):
                return first, above
            if not text.startswith("*") or (first < above and text.endswith("*/")):
                return None
    return None


REREAD_MAX = 40


def reread_list(plugin):
    """Le relevé « à relire avant commit » du pré-contrôle rapide : pour chaque déclaration de
    `changed_declarations` d'un module suivi dont le corps a changé (le commentaire de tête de la
    déclaration suivante, compris dans sa plage, n'y compte pas), son commentaire de tête qu'aucun bloc
    du diff ne touche
    (« <fichier>:<ligne> <nom> : commentaire de tête »), puis chaque ligne du README du plugin qui la
    nomme, mot entier, et qu'aucun bloc du diff ne touche (« README.md:<ligne> : nomme <nom> »). Une
    dizaine de constats de revue portaient sur un commentaire ou une phrase du README que le diff avait
    rendus faux. None quand git échoue : le relevé ne fait jamais échouer le pré-contrôle."""
    found = changed_declarations(plugin)
    readme = plugin / "README.md"
    readme_rel = readme.relative_to(REPO).as_posix()
    readme_hunks = diff_hunks(readme_rel) if readme.is_file() else {}
    if found is None or readme_hunks is None:
        return None
    readme_ranges = readme_hunks.get(readme_rel, [])
    readme_lines = readme.read_text(encoding="utf-8", errors="replace").splitlines() if readme.is_file() else []

    def touched(first, last, ranges):
        return any(a <= last and b >= first for a, b in ranges)

    items = []
    entry = f"{plugin.relative_to(REPO).as_posix()}/{MOD_ENTRY[0]}"
    for path, lines, begin, end, ranges, new in found:
        m = DECLARED_NAME.match(lines[begin - 1])
        if new or not m:
            continue
        # La fonction d'entrée du mod change dès qu'un de ses hooks change, et le README la nomme partout :
        # ses entrées noyaient le relevé (37 entrées, surtout « nomme register »).
        if path == entry and m[1] == MOD_ENTRY[1]:
            continue
        # Le commentaire de tête de la déclaration suivante tombe dans la plage de celle-ci : un bloc
        # du diff qui ne touche que lui ne change pas son corps, et ne la fait pas relever.
        following = head_comment(lines, end) if end <= len(lines) else None
        if following and not touched(begin, following[0] - 1, ranges):
            continue
        name = m[1]
        comment = head_comment(lines, begin)
        if comment and not touched(*comment, ranges):
            items.append(f"{Path(path).relative_to(plugin.relative_to(REPO)).as_posix()}:{comment[0]} {name} : commentaire de tête")
        word = re.compile(rf"(?<![\w$]){re.escape(name)}(?![\w$])")
        items.extend(f"README.md:{n} : nomme {name}" for n, text in enumerate(readme_lines, 1)
                     if word.search(text) and not touched(n, n, readme_ranges))
    return items


def named_tests(plugin, cached=False):
    """Les fichiers de test du moteur du plugin (`tests/**/*.test.ts`, `*.test.tsx`) qui nomment, mot
    entier, une valeur de `changed_exports` : {chemin depuis le plugin : noms triés} ; avec `cached`, les
    changements de l'index seul, `plugin` étant sa copie (fichiers de test lus dans leur version indexée).
    Le pré-contrôle ne lançait que les fichiers de test modifiés, et quatre fichiers qui appelaient une
    fonction changée n'avaient cassé qu'à la suite complète, trois fois."""
    names = sorted(changed_exports(plugin, cached))
    if not names:
        return {}
    words = {name: re.compile(rf"(?<![\w$]){re.escape(name)}(?![\w$])") for name in names}
    found = {}
    for path in engine_tests(plugin):
        text = path.read_text(encoding="utf-8", errors="replace")
        hits = [name for name in names if words[name].search(text)]
        if hits:
            found[path.relative_to(plugin).as_posix()] = hits
    return found


def engine_tests(plugin):
    """Les fichiers de test du moteur du plugin (`tests/**/*.test.ts`, `*.test.tsx`), triés."""
    tests = plugin / "tests"
    if not tests.is_dir():
        return []
    return [p for p in sorted(tests.rglob("*.test.ts*"))
            if p.is_file() and p.name.endswith((".test.ts", ".test.tsx"))]


def pinned_tests(plugin, cached=False):
    """Les fichiers de test du moteur du plugin dont une ligne porte une suite d'au moins 30 signes
    d'une ligne retirée de `hooks/` face à `HEAD` (arbre de travail ou index ; avec `cached`, l'index
    seul, pour la copie de l'index du pre-commit ; lignes « - » de `git diff -U0`), les deux côtés
    normalisés comme le fait `scripts/epingles.py` : {chemin depuis le plugin : un fragment trouvé}. Une
    ligne retirée plus courte, ou qui revient à l'identique parmi les lignes ajoutées (un bloc déplacé),
    ne compte pas. Les suites des lignes retirées sont réunies d'abord : chaque fichier de test se lit
    une fois. Deux pré-contrôles verts avaient été suivis d'un refus du pre-commit, un test épinglant une
    phrase de `hooks/` que le diff venait de changer."""
    hooks = plugin / "hooks"
    if not hooks.is_dir():
        return {}
    rel = f"{shown_dir(plugin)}/hooks"
    out = git(["diff", *(["--cached"] if cached else []), "-U0", "--no-color", "--no-ext-diff", "HEAD", "--", rel], 60)
    if out is None:
        raise Failed(f"git diff ou git ls-files de {rel} : échec")
    removed, added, in_hunk = [], set(), False
    for line in out.splitlines():
        if line.startswith("diff --git "):
            in_hunk = False
        elif line.startswith("@@"):
            in_hunk = True
        elif in_hunk and line[:1] == "-":
            removed.append(pin_normal(line[1:]))
        elif in_hunk and line[:1] == "+":
            added.add(pin_normal(line[1:]))
    phrases = sorted({p for p in removed if len(p) >= PIN_MIN and p not in added})
    if not phrases:
        return {}
    owners = {}
    for index, phrase in enumerate(phrases):
        for i in range(len(phrase) - PIN_MIN + 1):
            owners.setdefault(phrase[i : i + PIN_MIN], index)
    found = {}
    for path in engine_tests(plugin):
        for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = pin_normal(raw)
            hit = next((owners[line[i : i + PIN_MIN]] for i in range(len(line) - PIN_MIN + 1)
                        if line[i : i + PIN_MIN] in owners), None)
            if hit is not None and (piece := pin_fragment(phrases[hit], line, owners)):
                found[path.relative_to(plugin).as_posix()] = piece
                break
    return found


# Un import d'un chemin relatif écrit en chaîne, dans un fichier de `tests/` : `import … from '…'`,
# `export … from '…'`, `import '…'` en tête de ligne, `import('…')`.
IMPORT_SPEC = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s*)(['"])(\.{1,2}/[^'"\n]*)\1""", re.M)
# Les fichiers de `tests/` dont les imports se lisent, et les suffixes qu'un import sans extension peut viser.
IMPORT_SUFFIXES = (".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".jsx")


def import_candidates(source, spec):
    """Les chemins (depuis le plugin) que peut viser l'import `spec` du fichier `source` (lui aussi depuis le
    plugin) : le chemin tel quel, avec chaque suffixe de `IMPORT_SUFFIXES`, son `index`, et pour un `.js`
    (ou `.mjs`, `.cjs`, `.jsx`) les `.ts` qu'il désigne en TypeScript."""
    base = posixpath.normpath(posixpath.join(posixpath.dirname(source), spec))
    stem, ext = posixpath.splitext(base)
    found = {base, *(base + s for s in IMPORT_SUFFIXES), *(posixpath.join(base, "index" + s) for s in IMPORT_SUFFIXES)}
    if ext in (".js", ".mjs", ".cjs", ".jsx"):
        found |= {stem + s for s in (".ts", ".tsx", ".mts", ".cts")}
    return found


def changed_helpers(plugin, cached=False):
    """Les aides de `tests/` du plugin (fichiers sans `.test.` dans leur nom) changées face à `HEAD`,
    retirées comprises (arbre de travail ou index ; avec `cached`, l'index seul) ou nouvelles (non suivies,
    sans `cached`), en chemins depuis le plugin, triés."""
    rel = shown_dir(plugin)
    commands = [["diff", *(["--cached"] if cached else []), "--name-only", "--no-renames", "HEAD", "--", f"{rel}/tests"]]
    if not cached:
        commands.append(["ls-files", "--others", "--exclude-standard", "--", f"{rel}/tests"])
    found = set()
    for args in commands:
        out = git([*RAW_PATHS, *args], 60)
        if out is None:
            raise Failed(f"git {' '.join(args[:2])} : échec")
        # Un avertissement de git (dossier absent) peut se mêler à la sortie : seuls les chemins sous `tests/` comptent.
        found |= {p for p in out.splitlines() if p.startswith(f"{rel}/tests/") and ".test." not in Path(p).name}
    return sorted(Path(p).relative_to(rel).as_posix() for p in found)


def imported_tests(plugin, cached=False):
    """Les fichiers de test du moteur du plugin (`tests/**/*.test.ts`, `*.test.tsx`) qui importent, par un
    chemin relatif écrit en chaîne (`IMPORT_SPEC`), une aide de `changed_helpers`, directement ou par d'autres
    aides, de proche en proche : {chemin depuis le plugin : aides changées, triées}. Les imports se lisent
    dans la version lue (`plugin`, la copie de l'index avec `cached`) : une aide retirée choisit les tests
    qui l'importent encore. Les `.test.mjs` n'y sont jamais (ils tournent tous à part, `node_tests`), et un
    fichier lu sur le disque autrement que par un import ne choisit rien."""
    helpers = changed_helpers(plugin, cached)
    tests = plugin / "tests"
    if not helpers or not tests.is_dir():
        return {}
    imports = {}
    for path in sorted(tests.rglob("*")):
        if path.is_file() and path.suffix in IMPORT_SUFFIXES:
            rel = path.relative_to(plugin).as_posix()
            text = path.read_text(encoding="utf-8", errors="replace")
            imports[rel] = [import_candidates(rel, m[2]) for m in IMPORT_SPEC.finditer(text)]
    carried = {h: {h} for h in helpers}
    todo = list(helpers)
    found = {}
    while todo:
        target = todo.pop()
        for rel, specs in imports.items():
            if rel == target or not any(target in candidates for candidates in specs):
                continue
            name = Path(rel).name
            if name.endswith((".test.ts", ".test.tsx")):
                found.setdefault(rel, set()).update(carried[target])
            elif ".test." not in name and not carried[target] <= carried.setdefault(rel, set()):
                carried[rel] |= carried[target]
                todo.append(rel)
    return {rel: sorted(found[rel]) for rel in sorted(found)}


class Selection(NamedTuple):
    """Les fichiers de test du moteur choisis pour un changement (chemins depuis le plugin), chacun sous
    une seule raison, la première qui le choisit : `touched`, ceux qui ont eux-mêmes changé (liste triée) ;
    `named`, ceux qui nomment une valeur exportée de `hooks/` changée ({fichier : noms}) ; `imported`, ceux
    qui importent une aide de `tests/` changée ({fichier : aides}) ; `pinned`, ceux qui épinglent un texte
    retiré de `hooks/` ({fichier : fragment})."""
    touched: list
    named: dict
    imported: dict
    pinned: dict

    def files(self):
        """Tous les fichiers choisis, triés."""
        return sorted([*self.touched, *self.named, *self.imported, *self.pinned])


def select_tests(plugin, cached=False):
    """Le choix des tests du moteur d'un plugin, en un seul code, celui de `--quick` (`quick_check`) et du
    hook hors d'une fusion (`staged_targets`) : face à l'arbre de travail (`plugin` dans le dépôt, fichiers non suivis compris), ou,
    avec `cached`, face à l'index (`plugin` dans la copie de l'index, `export_index`, où les sources se
    lisent dans leur version indexée ; un changement resté hors de l'index ne choisit rien). Les tests
    Node (`*.test.mjs`) n'y sont jamais : ils tournent tous à part (`node_tests`)."""
    # Sans `cached`, les appels gardent leur forme d'avant (`f(plugin)`) : des tests remplacent ces
    # fonctions par des faux à un seul paramètre.
    read = {"cached": True} if cached else {}
    touched = [t for t in touched_tests(plugin, **read) if not t.endswith(".test.mjs")]
    named = {t: names for t, names in named_tests(plugin, **read).items() if t not in touched}
    imported = {t: helpers for t, helpers in imported_tests(plugin, **read).items() if t not in touched and t not in named}
    pinned = {t: piece for t, piece in pinned_tests(plugin, **read).items()
              if t not in touched and t not in named and t not in imported}
    return Selection(touched, named, imported, pinned)


def log_reasons(chosen, touched=False):
    """Une ligne par raison qui a choisi au moins un fichier de la sélection `chosen` (`select_tests`),
    dans la forme commune à `--quick` et au hook ; la ligne des fichiers de test eux-mêmes changés, avec
    `touched` seulement (le hook : `--quick` ne l'a jamais affichée)."""
    if touched and chosen.touched:
        log("→ tests modifiés dans l'index : " + ", ".join(Path(t).name for t in chosen.touched))
    if chosen.named:
        log("→ tests qui nomment une fonction modifiée : "
            + ", ".join(f"{Path(t).name} ({', '.join(names)})" for t, names in chosen.named.items()))
    if chosen.imported:
        log("→ tests qui importent une aide modifiée : "
            + ", ".join(f"{Path(t).name} ({', '.join(Path(h).name for h in helpers)})" for t, helpers in chosen.imported.items()))
    if chosen.pinned:
        log("→ tests qui épinglent un texte retiré : "
            + ", ".join(f"{Path(t).name} (« {piece[:60]} »)" for t, piece in chosen.pinned.items()))


def quick_check(plugin):
    """Le pré-contrôle rapide d'un plugin : ses contrôles statiques, tous passés avant un seul verdict
    (`static_checks` en mode `every` ; l'arbre « Architecture » seul en défaut signalé dans `DEFERRED`,
    en échec à la fin, ou nommé dans ce verdict quand un autre contrôle statique échoue), `tsc`, tous ses tests Node (`*.test.mjs`, qui relisent les
    sources), puis, en un seul lancement (terminal), les fichiers de test du moteur que choisit
    `select_tests` face à l'arbre de travail : touchés, qui nomment une valeur exportée de `hooks/` changée
    ou qu'atteint une déclaration non exportée changée (`named_tests`), qui importent une aide de `tests/`
    changée (`imported_tests`) et qui épinglent un texte retiré de `hooks/` (`pinned_tests`), annoncés à
    part, sans plafond, puis le relevé « à relire
    avant commit » (`note_reread`), gardé pour être imprimé après le verdict, qui ne fait jamais échouer. Un module hors de la
    marketplace (la sonde) passe par ses propres contrôles statiques, les termes de l'export public.
    Plus de 20 suites complètes avaient échoué sur un contrôle statique que ce pré-contrôle ne voyait pas."""
    log(f"\n=== {label_of(plugin)} (pré-contrôle rapide)")
    if plugin in TOOLS.values():
        check_export_terms(plugin)
    else:
        DEFERRED.extend(static_checks(plugin, every=True))
    typecheck(plugin)
    node_tests(plugin)
    chosen = select_tests(plugin)
    log_reasons(chosen)
    tests = chosen.files()
    try:
        if tests:
            single_test(plugin, tests)
        else:
            log("→ aucun fichier de test du moteur touché face à HEAD")
    finally:
        # Relevé même quand un test échoue (c'est le moment où l'on corrige), imprimé après le verdict.
        note_reread(plugin)


# Le relevé « à relire avant commit » de chaque plugin du pré-contrôle rapide, imprimé par `log_reread`
# après le verdict : imprimé avant, il était coupé par un `| tail` et noyé sous la suite de la sortie.
REREAD = []


def note_reread(plugin):
    """Garde le relevé de `reread_list` du plugin pour `log_reread`, quand il a quelque chose à dire,
    `REREAD_MAX` éléments au plus ; jamais dans `DEFERRED`, jamais en échec. Rien après un signal d'arrêt
    (appelé dans le `finally` de `quick_check`, il lancerait des commandes git)."""
    if STOP is not None:
        return
    items = reread_list(plugin)
    if not items:
        return
    block = [f"  {item}" for item in items[:REREAD_MAX]]
    if len(items) > REREAD_MAX:
        block.append(f"  … et {len(items) - REREAD_MAX} de plus")
    REREAD.append((label_of(plugin), "\n".join(block)))


def log_reread():
    """Imprime les relevés gardés par `note_reread`, en dernier bloc de la sortie, après le verdict (« Pré-contrôle
    passé » ou « ÉCHEC : … ») ; sans relevé, rien. Ses chemins partent du plugin : quand plusieurs plugins ont
    un relevé, l'en-tête de chacun nomme le sien (imprimés loin de leur « === <plugin> »)."""
    if REREAD:
        several = len(REREAD) > 1
        log("\n" + "\n".join(f"→ à relire avant commit{f' ({label})' if several else ''} :\n{block}" for label, block in REREAD))
        REREAD.clear()


def validate(target, claude, label=None):
    name = label or ("." if target == REPO else f"plugins/{target.name}")
    step(f"claude plugin validate {name}", [claude, "plugin", "validate", target], 300)


def check_plugin(plugin, desktop):
    log(f"\n=== {plugin.name}")
    claude = tool("claude")
    deferred = static_checks(plugin)
    DEFERRED.extend(deferred)
    check_engine_api(plugin, desktop)
    typecheck(plugin)
    # Les empreintes de l'arbre avant les tests, une fois les types du moteur copiés par `typecheck` dans un
    # worktree neuf (leur version entre dans le contexte) : retenues à la fin seulement si elles n'ont pas changé.
    before = tree_marks(plugin)
    node_tests(plugin)
    code, out = run([claude, "--version"], 60)
    plugin_tests(plugin, claude, f"terminal {out.strip().split(' ')[0] if code == 0 else '?'}")
    if desktop is not None:
        binary, version = desktop
        plugin_tests(plugin, binary, f"desktop {version}")
    validate(plugin, claude)
    # Un défaut signalé sans couper la suite fait échouer le contrôle : pas d'empreinte « vert ».
    if not deferred:
        remember_passed(plugin, before)


def shown_dir(plugin):
    """Le dossier d'un plugin ou d'un module tel qu'un message le cite : son chemin depuis le dépôt
    (`plugins/<nom>`, `scripts/sonde`) ; `plugins/<nom>` pour la copie de l'index du hook."""
    return plugin.relative_to(REPO).as_posix() if plugin.is_relative_to(REPO) else f"plugins/{plugin.name}"


def label_of(plugin):
    """Le préfixe des fichiers d'un plugin dans un message : son nom (`flow-board/hooks/…`), ou le
    chemin d'un module hors de la marketplace (`scripts/sonde/hooks/…`)."""
    return shown_dir(plugin) if plugin in TOOLS.values() else plugin.name


def target(name):
    """Le dossier que nomme un nom de la ligne de commande : un plugin de `plugins/`, ou un module du
    dépôt hors de la marketplace (`TOOLS`)."""
    return TOOLS.get(name, PLUGINS / name)


def tool_static_checks(module, desktop):
    """Les contrôles d'un module hors de la marketplace avant `tsc` : les termes de l'export public (il
    part dans la version publique) et les appels de l'API du moteur, que le Claude Code de l'app doit
    connaître (la sonde se lance aussi avec lui, et `$: any` cache ses appels à `tsc`)."""
    check_export_terms(module)
    check_engine_api(module, desktop)


def check_tool(module, desktop):
    """Les contrôles d'un module du dépôt hors de la marketplace (la sonde) : les termes de l'export et
    l'API du moteur dans l'app (`tool_static_checks`), `tsc`, puis ses tests avec
    le Claude Code du terminal et celui de l'app ; une erreur de types de la sonde n'avait été vue que
    par un `tsc` lancé à la main."""
    log(f"\n=== {module.relative_to(REPO).as_posix()}")
    claude = tool("claude")
    tool_static_checks(module, desktop)
    typecheck(module)
    code, out = run([claude, "--version"], 60)
    plugin_tests(module, claude, f"terminal {out.strip().split(' ')[0] if code == 0 else '?'}")
    if desktop is not None:
        binary, version = desktop
        plugin_tests(module, binary, f"desktop {version}")


# --- suite Python du dépôt -----------------------------------------------------


def without_git_env():
    """L'environnement de la session sans ses variables `GIT_*` : le hook pre-commit reçoit de git
    `GIT_INDEX_FILE` (l'index du commit en cours), parfois `GIT_DIR` ; transmis aux tests, qui créent
    leurs propres dépôts jetables, chacun de leurs `git add` écrirait dans l'index du vrai commit."""
    return {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}


def python_tests(root, names=None, only=None):
    """La suite Python d'un dépôt ou d'une copie de son index (`<root>/scripts/tests`), par l'interprète
    qui lance ce script, depuis `root`, sans les variables `GIT_*` de la session ; avec `names` (des noms de
    fichiers de test), ces seuls fichiers, en un seul lancement, sous le même délai et la même relance :
    la découverte reste celle de la suite entière (même dossier de départ, mêmes noms de modules, un
    import d'un voisin par son nom nu compris), filtrée par un motif `-k "<module>.*"` par fichier ; un
    module de `scripts/tests` qui ne s'importe pas échoue quand même (`unittest` ne filtre pas son échec).
    Avec `only` (un nom de fichier, à une fusion), ce seul fichier, découvert seul (`-p`), comme avant le
    ciblage. Un test rouge fait échouer, et le message nomme chaque test en échec (FAIL ou ERROR)."""
    if only:
        pattern = ["-p", only]
    else:
        pattern = [arg for name in names for arg in ("-k", f"{Path(name).stem}.*")] if names else []
    title = f"python -m unittest discover -s {SCRIPTS}/tests" + (f" -p {only}" if only else f" ({len(names)} fichier(s) choisi(s))" if names else "")
    log(f"→ {title}")

    def launch():
        try:
            res = launched([sys.executable, "-m", "unittest", "discover", "-s", str(Path(root) / SCRIPTS / "tests"), *pattern],
                           cwd=str(root), capture_output=True, text=True, encoding="utf-8", errors="replace",
                           timeout=SCRIPTS_TIMEOUT, env=without_git_env())
        except subprocess.TimeoutExpired:
            return TIMED_OUT, f"pas fini en {SCRIPTS_TIMEOUT} s"
        return res.returncode, (res.stdout or "") + (res.stderr or "")
    code, out, retried = retried_once(launch)
    if code != 0:
        global STEP_FAILED
        STEP_FAILED = True
        log(failure_excerpt(out))
        path = keep_log(title, out)
        if path:
            log(f"  sortie entière : {path}")
        raise Failed(f"{title} : échec (code {code})" + retried + named_failures(UNITTEST_FAILURE.findall(out)) + kept_log(path))
    found = re.findall(r"^Ran \d+ tests? in [\d.]+s", out, re.M)
    log(f"  ok{' (' + found[-1] + ')' if found else ''}")


def index_suite(tree, names=None, only=None):
    """La suite Python sur une copie : celle de l'index au pre-commit (le contenu qui part, pas l'arbre de
    travail), ou celle de l'arbre de travail figé pour `check.sh scripts` (`suite_and_remember`) ; avec
    `names`, ces seuls fichiers de test (`python_tests`) ; avec `only` (à une fusion, `decoupage.ts` seul
    déclencheur), ce seul fichier, découvert seul comme avant le ciblage, quand la copie l'a (sinon la
    suite entière, jamais une passe vide à une fusion) ; sinon la suite entière. La copie
    devient d'abord un dépôt git jetable, commité tel quel (des tests archivent `HEAD` ou lisent ce
    qu'ignore `.gitignore`), par des appels git bornés à elle (`GIT_DIR` et `GIT_WORK_TREE` fixés, sans
    hook ni fsmonitor ni signature), puis la suite tourne sur ses propres `scripts/`. Une copie sans
    `scripts/tests` n'a pas de suite à lancer."""
    if not (tree / SCRIPTS / "tests").is_dir():
        log(f"→ pas de {SCRIPTS}/tests dans la copie : pas de suite Python")
        return
    env ={**without_git_env(), "GIT_DIR": str(tree / ".git"), "GIT_WORK_TREE": str(tree)}
    settings = ["-c", f"core.hooksPath={(tree / '.git' / 'aucun-hook').as_posix()}", "-c", "core.fsmonitor=false",
                "-c", "commit.gpgsign=false", "-c", "user.name=pre-commit", "-c", "user.email=pre-commit@localhost"]
    for args in (["init", "-q"], ["add", "-A", "-f"], ["commit", "-q", "--allow-empty", "-m", "index"]):
        try:
            res = launched(["git", *settings, *args], cwd=str(tree), capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=300, env=env)
        except subprocess.TimeoutExpired:
            raise Failed(f"git {args[0]} dans la copie pour la suite Python : pas fini en 300 s")
        if res.returncode != 0:
            raise Failed(f"git {args[0]} dans la copie pour la suite Python : {(res.stdout + res.stderr).strip()}")
    if only is not None:
        python_tests(tree, only=only if (tree / SCRIPTS / "tests" / only).is_file() else None)
    else:
        python_tests(tree, names)


def python_targets(tree, paths):
    """Les fichiers de la suite Python qu'un commit hors fusion relance, choisis dans la copie de l'index
    `tree` d'après ses chemins indexés `paths` : les fichiers de test indexés (`scripts/tests/test_*.py`) ;
    pour chaque autre fichier indexé sous `scripts/`, les fichiers de test dont le nom commence par `test_`
    suivi du nom du fichier sans extension, tirets lus comme des soulignés, ou dont le texte porte le nom du
    fichier, non précédé d'une lettre, d'un chiffre, d'un tiret ni d'un souligné ; `TICKETS_TEST` quand
    `decoupage.ts` de flow-board est indexé. Un fichier absent de la copie (retiré par le commit) sort de
    la liste ; noms triés. Limite : un fichier indexé qu'un autre importe ne choisit pas les tests de
    celui-ci, qu'il soit un test (`test_journal_mission.py`, importé par des `test_sonde_*.py`) ou un script
    (`placeholders.py`, `commentaires.py`, `epingles.py`, `renvois.py` importés par `check.py` ;
    `decision.py` par `journal.py`, `decisions.py`, `tickets.py` ; `show.py` par `patch.py`)."""
    folder = tree / SCRIPTS / "tests"
    available = {p.name: p for p in folder.glob("test_*.py")} if folder.is_dir() else {}
    texts = {}
    chosen = set()
    for path in paths:
        if path == SCRIPTS_TRIGGERS[1]:
            chosen.add(TICKETS_TEST)
            continue
        if not path.startswith(SCRIPTS_TRIGGERS[0]):
            continue
        name = posixpath.basename(path)
        if posixpath.dirname(path) == f"{SCRIPTS}/tests" and name.startswith("test_") and name.endswith(".py"):
            chosen.add(name)
            continue
        prefix = "test_" + posixpath.splitext(name)[0].replace("-", "_")
        word = re.compile(rf"(?<![A-Za-z0-9_-]){re.escape(name)}")
        for test, file in available.items():
            if test not in texts:
                texts[test] = file.read_text(encoding="utf-8", errors="replace")
            if test.startswith(prefix) or word.search(texts[test]):
                chosen.add(test)
    return sorted(t for t in chosen if t in available)


# --- empreinte d'un plugin contrôlé -------------------------------------------


def passed_path(plugin):
    """Le fichier où ce worktree garde l'empreinte du dernier `check.sh` vert d'un plugin (dans son
    dossier git, propre à chaque worktree)."""
    code, out = run(["git", "rev-parse", "--git-path", f"check-ok/{plugin.name}"], 30)
    return (REPO / out.strip()) if code == 0 and out.strip() else None


def fingerprint(plugin, env=None):
    """L'empreinte des fichiers du plugin hors documentation, telle que l'index les porte (l'index
    nommé par `env`, sinon celui du commit en cours) : chemin, mode et contenu de chacun."""
    code, out = run(["git", "ls-files", "-s", "--", f"plugins/{plugin.name}"], 60, env=env)
    if code != 0:
        return None
    rows = [line for line in out.splitlines() if "\t" in line and not is_doc(line.split("\t", 1)[1])]
    return hashlib.sha256("\n".join(sorted(rows)).encode("utf-8")).hexdigest() if rows else None


# Ce qu'aucun contrôle d'un plugin ne lit et que la branche principale reçoit sans cesse : les dossiers
# des chantiers et le journal.
CONTEXT_EXCLUDED = ("travail", "ETAT_DU_PROJET.md")


def context_fingerprint(plugin, env=None):
    """L'empreinte de tout ce que les contrôles d'un plugin lisent hors de ses fichiers de code, tel que
    l'index le porte (celui que nomme `env`, sinon celui du commit en cours) : le dépôt entier, sauf
    `CONTEXT_EXCLUDED` (règles et références communes, glossaire, autres plugins, `scripts/check.py`,
    que ses tests lisent aussi), plus ce qui n'est pas dans git : la version du Claude Code du terminal
    qui lance ses tests et celle qui a écrit les types du moteur de son dossier (`tsc`). L'empreinte d'un
    autre worktree ne vaut que si ce contexte est le même."""
    code, out = run(["git", "ls-files", "-s", "--", ".", *(f":(exclude){p}" for p in CONTEXT_EXCLUDED)], 60, env=env)
    rows = sorted(line for line in out.splitlines() if "\t" in line) if code == 0 else []
    if not rows:
        return None
    claude = shutil.which("claude")
    code, out = run([claude, "--version"], 60) if claude else (1, "")
    rows += [f"claude {out.strip() if code == 0 else '?'}",
             f"types {types_written_by(plugin / '.claude-plugin' / 'types') or '?'}"]
    return hashlib.sha256("\n".join(rows).encode("utf-8")).hexdigest()


def tree_marks(plugin):
    """Les empreintes de l'arbre de travail (fichiers ignorés exclus), calculées dans un index temporaire,
    sans toucher à l'index du dépôt : celle du plugin (`fingerprint`) et celle du contexte
    (`context_fingerprint`, None en échec) ; None quand celle du plugin manque."""
    fd, index = tempfile.mkstemp(prefix="check-index-")
    os.close(fd)
    os.unlink(index)
    env = {"GIT_INDEX_FILE": index}
    try:
        code, _ = run(["git", "add", "-A", "--", "."], 300, env=env)
        marks = (fingerprint(plugin, env), context_fingerprint(plugin, env)) if code == 0 else None
    finally:
        if os.path.exists(index):
            os.unlink(index)
    return marks if marks and marks[0] else None


def remember_passed(plugin, before):
    """Après un `check.sh` vert : les empreintes de l'arbre de travail (`tree_marks`), comparées à celles
    d'avant les contrôles (`before`) ; un arbre changé pendant qu'ils tournaient (une autre discussion)
    n'est pas celui qu'ils ont vu passer. Celle du plugin s'écrit si elle n'a pas changé ; celle du
    contexte, qui seule fait compter l'empreinte pour un autre worktree, si elle n'a pas changé non plus."""
    path = passed_path(plugin)
    after = tree_marks(plugin)
    if path is None or before is None or after is None or after[0] != before[0]:
        return
    kept = before if after[1] == before[1] and before[1] else before[:1]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(kept) + "\n", encoding="utf-8")


# Deux empreintes de 64 caractères hexadécimaux et leurs fins de ligne : rien de plus n'est lu.
MARK_MAX_BYTES = 256


def read_marks(path):
    """Les empreintes gardées dans `path` (celle du plugin, puis celle du contexte quand elle y est), ou
    None : absentes, illisibles (dossier, droits, octets qui ne sont pas du texte) ou trop longues pour en
    être. Une lecture ratée ne fait jamais sauter de test."""
    try:
        with open(path, "rb") as f:
            data = f.read(MARK_MAX_BYTES + 1)
        lines = data.decode("utf-8").split()
    except (OSError, UnicodeDecodeError):
        return None
    return lines if len(data) <= MARK_MAX_BYTES and lines else None


def worktree_git_dirs():
    """Le dossier git de chaque worktree du dépôt que `git worktree list --porcelain` liste et dont le
    dossier existe encore (le clone principal compris) : lu dans son fichier `.git` (« gitdir: … », 4 096
    octets au plus), gardé seulement s'il est le dossier git commun ou l'un de ses `worktrees/<nom>`.
    Aucun chemin lu n'entre dans une commande ; un worktree effacé (« prunable ») ou mal formé est ignoré."""
    common = git(["rev-parse", "--path-format=absolute", "--git-common-dir"])
    listed = git(["worktree", "list", "--porcelain", "-z"])
    if not common or listed is None:
        return []
    common = Path(common).resolve()
    found = []
    for entry in listed.split("\0\0"):
        fields = [f for f in entry.split("\0") if f]
        if not fields or not fields[0].startswith("worktree ") or any(f.startswith("prunable") for f in fields):
            continue
        dot_git = Path(fields[0][len("worktree "):]) / ".git"
        try:
            if dot_git.is_dir():
                gitdir = dot_git.resolve()
            elif dot_git.is_file():
                with open(dot_git, "rb") as f:
                    head = f.read(4096).decode("utf-8").strip()
                if not head.startswith("gitdir: ") or "\n" in head:
                    continue
                gitdir = (dot_git.parent / head[len("gitdir: "):].strip()).resolve()
            else:
                continue
        except (OSError, UnicodeDecodeError, ValueError):
            continue
        if gitdir == common or gitdir.parent == common / "worktrees":
            found.append(gitdir)
    return found


def worktree_passed_paths(plugin):
    """Les fichiers d'empreinte `check-ok/<plugin>` des worktrees du dépôt (`worktree_git_dirs`),
    celui de ce worktree compris : des chemins à lire seulement, jamais à écrire."""
    return [gitdir / "check-ok" / plugin.name for gitdir in worktree_git_dirs()]


def passed_already(plugin):
    """Vrai si l'index à commiter porte exactement les fichiers (hors documentation) du dernier
    `check.sh` vert du plugin dans ce worktree, ou s'il porte exactement l'arbre du dernier `check.sh`
    vert du plugin dans un autre worktree présent du dépôt, contexte compris (`context_fingerprint`) :
    la fusion d'un worktree dans la branche principale ne relance pas les tests d'un arbre déjà testé
    vert, mais les relance quand la branche principale a changé entre-temps ce que lisent ses
    contrôles. Chaque worktree n'écrit que les siennes (`remember_passed`) ; celles des autres sont
    lues seulement."""
    mark = fingerprint(plugin)
    if mark is None:
        return False
    own = passed_path(plugin)
    own_marks = read_marks(own) if own is not None else None
    if own_marks and own_marks[0] == mark:
        return True
    context = context_fingerprint(plugin)
    return context is not None and any(
        marks is not None and marks[:2] == [mark, context] for marks in map(read_marks, worktree_passed_paths(plugin)))


# La mémoire du dernier passage vert de la suite Python (`check.sh scripts` ou `--all`), comme celle des
# plugins : sans elle, le pre-commit relançait la suite (25 à 60 s) à chaque commit qui touche `scripts/`,
# sept fois dans un seul groupe. Un nom qu'aucun plugin ne porte, dans le même dossier `check-ok/`.
SUITE_MARK = "suite-python"


def suite_fingerprint(env=None):
    """L'empreinte de ce qui déclenche la suite Python au pre-commit (`SCRIPTS_TRIGGERS`), telle que l'index
    la porte (celui que nomme `env`, sinon celui du commit en cours) : chemin, mode et contenu de chaque
    fichier suivi, documentation comprise ; None sans fichier ou en échec."""
    code, out = run(["git", "ls-files", "-s", "--", *SCRIPTS_TRIGGERS], 60, env=env)
    rows = sorted(line for line in out.splitlines() if "\t" in line) if code == 0 else []
    return hashlib.sha256("\n".join(rows).encode("utf-8")).hexdigest() if rows else None


def suite_context(env=None):
    """L'empreinte de ce que la suite lit hors de ses déclencheurs, exigée pour toute empreinte, de ce
    worktree comme d'un autre (sans elle, un commit partiel sauterait une copie jamais testée) : le dépôt
    entier sauf `CONTEXT_EXCLUDED`, tel que l'index le porte, et la version de l'interprète qui la lance ;
    None en échec."""
    code, out = run(["git", "ls-files", "-s", "--", ".", *(f":(exclude){p}" for p in CONTEXT_EXCLUDED)], 60, env=env)
    rows = sorted(line for line in out.splitlines() if "\t" in line) if code == 0 else []
    if not rows:
        return None
    rows.append(f"python {sys.version}")
    return hashlib.sha256("\n".join(rows).encode("utf-8")).hexdigest()


def suite_passed_path():
    """Le fichier où ce worktree garde l'empreinte du dernier passage vert de la suite (son dossier git)."""
    code, out = run(["git", "rev-parse", "--git-path", f"check-ok/{SUITE_MARK}"], 30)
    return (REPO / out.strip()) if code == 0 and out.strip() else None


def suite_tree():
    """L'arbre de travail figé pour la suite : un index temporaire, amorcé par une copie de l'index du
    dépôt (les entrées gardent leur mode quand `core.filemode` est faux, le cas de Windows), reçoit
    `git add -A` (fichiers ignorés exclus, non suivis compris), puis son contenu est écrit dans un dossier
    temporaire par `git checkout-index`, comme la copie de l'index du pre-commit. Rend (dossier,
    empreintes `suite_fingerprint` et `suite_context` de ce contenu, ou None) ; ni l'index ni l'arbre du
    dépôt ne changent. Lève `Failed` ou `OSError` en échec."""
    fd, index = tempfile.mkstemp(prefix="check-index-")
    os.close(fd)
    tree = None
    try:
        code, out = run(["git", "rev-parse", "--git-path", "index"], 30)
        real = (REPO / out.strip()) if code == 0 and out.strip() else None
        if real is not None and real.is_file():
            # Avec sa date : git s'en sert pour repérer une entrée modifiée dans la même seconde que l'index.
            shutil.copy2(real, index)
        else:
            os.unlink(index)
        env = {"GIT_INDEX_FILE": index}
        code, out = run(["git", "add", "-A", "--", "."], 300, env=env)
        if code != 0:
            raise Failed(f"git add dans un index temporaire : {out.strip()}")
        marks = (suite_fingerprint(env), suite_context(env))
        tree = Path(tempfile.mkdtemp(prefix="check-suite-"))
        code, out = run(["git", "checkout-index", "--all", f"--prefix={tree.as_posix()}/"], 300, env=env)
        if code != 0:
            raise Failed(f"git checkout-index : {out.strip()}")
        result, tree = (tree, marks if marks[0] and marks[1] else None), None
        return result
    finally:
        if os.path.exists(index):
            os.unlink(index)
        if tree is not None:
            remove_tree(tree)


def write_suite_marks(path, marks):
    """Écrit l'empreinte d'un passage vert dans le fichier de ce worktree : à côté, puis mise en place
    d'un coup (`os.replace`) ; dans le clone principal, plusieurs discussions partagent ce dossier git, et
    un lecteur ne doit jamais voir une empreinte à moitié écrite. Une écriture ratée ne fait qu'oublier
    le passage."""
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, temp = tempfile.mkstemp(prefix=f".{SUITE_MARK}-", dir=str(path.parent))
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write("\n".join(marks) + "\n")
            os.replace(temp, path)
        finally:
            if os.path.exists(temp):
                os.unlink(temp)
    except OSError:
        return


def forget_suite_pass(path):
    """Retire l'empreinte de ce worktree avant une nouvelle suite : un passage rouge ne doit pas laisser
    compter le vert d'avant. Seul ce fichier, à son chemin propre au worktree ; un retrait raté rend
    `False` (la suite tourne alors sans mémoire)."""
    try:
        if path.is_file() or path.is_symlink():
            path.unlink()
        return not path.exists()
    except OSError:
        return False


def suite_passed_already():
    """Vrai si l'index à commiter porte exactement les déclencheurs et le contexte (`suite_fingerprint`,
    `suite_context`) d'un passage vert, gardés dans ce worktree ou dans un autre worktree présent du
    dépôt (`worktree_git_dirs`, lus seulement). Une empreinte absente, illisible, vide, hors forme (autre
    chose que ces deux empreintes) ou d'une autre version de Python fait tourner la suite ; une empreinte
    aux mêmes déclencheurs mais à un autre contexte le dit (un fichier lu par la suite hors de l'index, un
    fichier non suivi, un autre Python), pour qu'une suite relancée ne passe pas pour un oubli."""
    mark, context = suite_fingerprint(), suite_context()
    if mark is None or context is None:
        return False
    own = suite_passed_path()
    paths = ([own] if own is not None else []) + [gitdir / "check-ok" / SUITE_MARK for gitdir in worktree_git_dirs()]
    found = [read_marks(path) for path in paths]
    if any(marks == [mark, context] for marks in found):
        return True
    if any(marks and marks[0] == mark for marks in found):
        log("→ suite Python : un passage vert a ces déclencheurs, mais pas le reste du dépôt ou la version de Python "
            "(fichier lu par la suite hors de l'index, fichier non suivi, autre interprète) : la suite tourne")
    return False


def suite_and_remember():
    """`check.sh scripts` (ou `--all`) : la suite tourne sur l'arbre de travail figé (`suite_tree`),
    devenu un dépôt git jetable commité tel quel comme au pre-commit (`index_suite`) ; verte, l'empreinte
    de exactement ce contenu s'écrit (`write_suite_marks`). L'empreinte d'avant est retirée d'abord : un
    échec n'en laisse aucune. Sans copie possible, la suite tourne sur l'arbre, sans mémoire."""
    own = suite_passed_path()
    remember = own is not None and forget_suite_pass(own)
    if own is not None and not remember:
        log(f"→ l'empreinte d'avant ne se retire pas ({own}) : elle reste, et ce passage n'en écrira pas")
    try:
        tree, marks = suite_tree()
    except (Failed, OSError) as err:
        log(f"→ copie de l'arbre pour la suite impossible ({err}) : suite sur l'arbre, sans mémoire")
        python_tests(REPO)
        return
    try:
        index_suite(tree)
    finally:
        remove_tree(tree)
    if remember and marks is not None:
        write_suite_marks(own, marks)


# --- instantanés de tickets pas reposés -----------------------------------------

# Les références que `plugins/flow-board/scripts/snapshot.mjs` pose pour figer ce que relisent les revues
# d'un ticket sensible (une par ticket, propre à chaque worktree), et la forme d'un id de ticket qu'il
# accepte (sa `SAFE_TICKET`, recopiée et comparée par test_check_snapshot.py) : une référence d'un autre
# nom est ignorée et signalée.
SNAPSHOT_REFS = "refs/worktree/flow-board/"
SNAPSHOT_TICKET = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
OBJECT_ID = re.compile(r"[0-9a-f]{40}(?:[0-9a-f]{24})?")
# Un chemin recopié dans le message et dans la commande de repose : liste blanche, ASCII imprimable sans
# « - » en tête (snapshot.mjs refuse un fichier qui commence par « - »), 4 096 signes au plus. Un autre
# chemin (caractère de contrôle, invisible, renversement de texte, octet non UTF-8 rendu U+FFFD) n'est
# jamais recopié : la commande renvoie alors à ses fichiers sans les nommer.
PRINTABLE_PATH = re.compile(r"[\x20-\x2c\x2e-\x7e][\x20-\x7e]{0,4095}")


def git_names(args):
    """Les chemins d'une commande git en `-z`, ou None en échec."""
    code, out = run(["git", *args], 60)
    return [p for p in out.split("\0") if p] if code == 0 else None


def stale_snapshots():
    """Les instantanés de tickets que le commit en cours prend sans les avoir reposés : pour chaque
    référence `SNAPSHOT_REFS<id>` du worktree, les fichiers que l'instantané change face à son parent,
    indexés par ce commit (sans détection des renommages : un fichier renommé compte comme supprimé) à
    une autre version que la figée, alors que `HEAD` ne la porte pas non plus (le ticket n'est pas encore
    commité : sinon l'index porte le travail d'un ticket suivant). Rend (avertissements, références
    ignorées avec leur raison). Seul l'id hexadécimal de chaque instantané entre dans une commande,
    jamais le nom de sa référence ni un chemin lu ; une seule commande sans référence, et rien dans le
    clone principal, dont les références sont communes à ses discussions."""
    out = git(["for-each-ref", "--format=%(objectname) %(objecttype) %(refname)", SNAPSHOT_REFS])
    if not out:
        return [], []
    dirs = git(["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"])
    if not dirs or len(set(dirs.splitlines())) != 2:
        return [], []
    staged_now = git_names(["diff", "--cached", "--no-renames", "--name-only", "-z"])
    if staged_now is None:
        return [], []
    warnings, ignored = [], []
    for line in out.splitlines():
        oid, kind, name = (line.split(" ", 2) + ["", ""])[:3]
        ticket = name[len(SNAPSHOT_REFS):]
        if kind != "commit" or not OBJECT_ID.fullmatch(oid) or not SNAPSHOT_TICKET.fullmatch(ticket):
            ignored.append((name, "hors forme, ou pas un commit"))
            continue
        frozen = git_names(["diff-tree", "-r", "--no-renames", "--name-only", "-z", f"{oid}^", oid])
        changed = git_names(["diff-index", "--cached", "--no-renames", "--name-only", "-z", oid])
        pending = git_names(["diff-tree", "-r", "--no-renames", "--name-only", "-z", oid, "HEAD"])
        if frozen is None or changed is None or pending is None:
            ignored.append((name, "commit sans parent, ou commande git en échec"))
            continue
        stale = [f for f in frozen if f in staged_now and f in changed and f in pending]
        if not stale:
            continue
        # Une fois ce commit défait par `git reset --soft HEAD^`, l'index porte exactement ce qu'il
        # indexait : la repose le fige tel quel (`--staged`, sans rien reprendre de l'arbre de travail),
        # et nomme tous ses fichiers, snapshot.mjs refusant un index qui en porte un qu'on ne lui nomme pas.
        shown = ", ".join(f if PRINTABLE_PATH.fullmatch(f) else ascii(f) for f in stale)
        if all(PRINTABLE_PATH.fullmatch(f) for f in staged_now):
            again = (f"node plugins/flow-board/scripts/snapshot.mjs --staged {ticket} "
                     + " ".join(shlex.quote(f) for f in staged_now))
        else:
            again = (f"node plugins/flow-board/scripts/snapshot.mjs --staged {ticket} <les fichiers indexés> "
                     "(un chemin ne peut pas être recopié tel quel)")
        warnings.append(f"instantané du ticket {ticket} pas reposé : {shown} indexé(s) à une autre version que la figée ; "
                        f"le contrôle ne refuse pas ce commit : si c'est celui du ticket {ticket}, une fois fait, le défaire "
                        f"sans rien perdre (git reset --soft HEAD^, seulement s'il n'a pas été modifié par --amend), reposer "
                        f"l'instantané ({again}), puis recommiter, sans quoi snapshot.mjs --clean {ticket} refusera et la "
                        "référence ne s'effacera qu'à la main ; si c'est le correctif d'un autre ticket dans un fichier "
                        "partagé, rien à faire")
    return warnings, ignored


def report_snapshots(warnings, ignored):
    """Signale, sans refuser le commit, un fichier indexé qu'un instantané de ticket porte à une autre
    version (`stale_snapshots`), et une référence d'instantané ignorée, avec sa raison."""
    if not warnings and not ignored:
        return
    log("→ instantanés de tickets (refs/worktree/flow-board/), sans refuser le commit")
    for w in warnings:
        log(f"  avertissement : {w}")
    for name, why in ignored:
        log(f"  référence ignorée ({why}) : {ascii(name)}")


# --- hook pre-commit ----------------------------------------------------------


def is_doc(path):
    """Un fichier de documentation : un .md hors des composants d'un plugin (skills, commandes,
    agents), que `validate` relit."""
    parts = path.split("/")
    component = len(parts) > 3 and parts[0] == "plugins" and parts[2] in {"skills", "commands", "agents"}
    return path.endswith(".md") and not component


def export_index():
    """Le contenu de l'index, ce que le commit enregistrera, écrit dans un dossier temporaire : le hook
    contrôle ce qui part, pas l'arbre de travail, où le test inachevé d'une autre discussion avait
    bloqué un commit, et où un fichier indexé cassé passait si sa version de l'arbre était bonne."""
    tmp = Path(tempfile.mkdtemp(prefix="check-staged-"))
    try:
        code, out = run(["git", "checkout-index", "--all", f"--prefix={tmp.as_posix()}/"], 300)
        if code != 0:
            raise Failed(f"git checkout-index : {out.strip()}")
    except BaseException:
        remove_tree(tmp)
        raise
    return tmp


def staged_types(plugin, copy):
    """Les types du moteur de la copie d'un plugin (ignorés par git, donc absents de l'index) : ceux
    du plugin dans l'arbre de travail ; à défaut, `typecheck` les cherche dans le clone principal."""
    own = plugin / ".claude-plugin" / "types"
    if (own / "tsconfig.json").is_file():
        shutil.copytree(own, copy / ".claude-plugin" / "types")


def series_numbers(text):
    """Les numéros des titres « ## Série N » d'un fichier de décisions, avec leur nombre d'occurrences."""
    return Counter(int(n) for n in SERIES_TITLE.findall(text or ""))


def staged_moves():
    """Les fichiers indexés renommés (R) ou copiés (C) : {chemin : (lettre, chemin d'origine dans `HEAD`)}."""
    code, out = run(["git", "diff", "--cached", "--name-status", "-M", "-C", "-z"], 60)
    if code != 0:
        raise Failed(f"git diff --cached : {out.strip()}")
    fields, moves, i = out.split("\0"), {}, 0
    while i < len(fields) and fields[i]:
        if fields[i][0] in "RC":
            moves[fields[i + 2]] = (fields[i][0], fields[i + 1])
            i += 3
        else:
            i += 2
    return moves


def staged_sources():
    """Les fichiers indexés renommés ou copiés (`git mv`), avec leur chemin d'origine dans `HEAD`."""
    return {path: source for path, (_, source) in staged_moves().items()}


def duplicate_series(path, source=None):
    """Les titres « ## Série N » qu'un fichier de décisions indexé ajoute (face à `HEAD`, au chemin
    `source` pour un fichier renommé ou copié) avec un numéro déjà pris dans ce fichier : deux
    discussions avaient pris les mêmes numéros, et les renvois devenaient ambigus. Les doublons déjà
    commités ne comptent pas, même après un `git mv`."""
    staged = series_numbers(git_show(REPO, f":{path}"))
    committed = series_numbers(git_show(REPO, f"HEAD:{source or path}"))
    doubled = sorted(n for n, count in staged.items() if count > committed[n] and count > 1)
    if not doubled:
        return []
    free = next(n for n in range(1, len(staged) + 2) if n not in staged)
    return [f"{path} : titre « ## Série {n} » ajouté alors que ce numéro existe déjà ; premier numéro libre : {free}" for n in doubled]


def main_branch():
    """La branche principale du dépôt : celle que vise `origin/HEAD`, sinon `main`."""
    ref = git(["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"])
    return ref.split("/", 1)[1] if ref and "/" in ref else "main"


def decisions_off_main(paths, merging=False):
    """Les fichiers de décisions indexés (`paths`, changés face à `HEAD`) qu'un commit écrirait hors de
    la branche principale : un tel fichier ne s'écrit que dans le clone principal, par
    `scripts/decision.py`, sans quoi deux copies divergent et une série se perd, se renumérote ou
    s'écrit deux fois. Passent : un commit sur la branche principale, une fusion (`merging`, que donne
    le hook pre-merge-commit, qui ne voit pas `MERGE_HEAD` : constaté avec git 2.54 ; ou `MERGE_HEAD`,
    le commit d'une fusion arrêtée par un conflit ou `--no-commit`), et un fichier indexé à la version
    de la branche principale. Une tête détachée est hors de la branche principale."""
    main = main_branch()
    branch = git(["symbolic-ref", "--short", "-q", "HEAD"])
    if merging or branch == main or git(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]) is not None:
        return []
    clone = main_clone()
    problems = []
    for path in [p for p in paths if DECISIONS_FILE.fullmatch(p)]:
        if git(["rev-parse", "--verify", "--quiet", f":{path}"]) == git(["rev-parse", "--verify", "--quiet", f"refs/heads/{main}:{path}"]):
            continue
        # Le chemin recopié dans la commande à lancer : liste blanche, puis cité pour le shell ; un nom de
        # dossier hors forme (`DECISIONS_FILE` en accepte tout nom sans « / ») n'y est jamais recopié.
        target = (clone / path).as_posix()
        target = shlex.quote(target) if PRINTABLE_PATH.fullmatch(target) else "<son chemin dans le clone principal>"
        where = f"la branche « {branch} »" if branch else "une tête détachée"
        problems.append(f"{ascii(path) if not PRINTABLE_PATH.fullmatch(path) else path} : changé sur {where}, hors de "
                        f"la branche principale « {main} » ; un fichier de décisions ne s'écrit que dans le clone "
                        f"principal : python3 scripts/decision.py {target} <fichier de la série> -m <message>")
    return problems


def check_decisions(paths, merging=False):
    log("→ fichiers de décisions : écrits sur la branche principale")
    off_main = decisions_off_main(paths, merging)
    if off_main:
        log("\n".join(f"  {p}" for p in off_main))
        raise Failed(f"{len(off_main)} fichier(s) de décisions changé(s) hors de la branche principale")
    log("  ok")
    log("→ numéros de série des fichiers de décisions")
    sources = staged_sources()
    problems = [p for path in paths for p in duplicate_series(path, sources.get(path))]
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} numéro(s) de série en double")
    log("  ok")


def cites_search(text):
    """Vrai si le ticket a une ligne « Recherche … » avec une commande et son résultat : sur la ligne
    même (`<commande>` suivi d'un texte), ou dans un bloc de code qui la suit (deux lignes au moins)."""
    lines = text.split("\n")
    for i, line in enumerate(lines):
        if not SEARCH_LINE.match(line):
            continue
        if INLINE_SEARCH.search(line):
            return True
        if i + 1 < len(lines) and lines[i + 1].startswith("```"):
            body = []
            for inner in lines[i + 2:]:
                if inner.startswith("```"):
                    break
                body.append(inner)
            if len([b for b in body if b.strip()]) >= 2:
                return True
    return False


def lacks_search(text):
    """Vrai pour un ticket « Zone sensible : oui » sans sa recherche citée."""
    return bool(text and SENSITIVE_LINE.search(text) and not cites_search(text))


def tickets_without_search(paths, sources=None):
    """Les tickets indexés sensibles sans leur recherche citée ; un ticket que `HEAD` portait déjà
    sensible et sans elle passe (cocher un critère d'un ancien ticket ne bloque pas le commit), de même,
    pendant une fusion, qu'un ticket que la branche fusionnée (`MERGE_HEAD`) portait ainsi."""
    sources = sources or {}
    merging = git(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]) is not None
    problems = []
    for path in paths:
        before = sources.get(path, path)
        # Pendant une fusion (hook pre-merge-commit), un ticket que la branche fusionnée portait déjà
        # sensible sans recherche passe aussi : il a été commité avant le contrôle.
        if lacks_search(git_show(REPO, f":{path}")) and not lacks_search(git_show(REPO, f"HEAD:{before}")) \
                and not (merging and lacks_search(git_show(REPO, f"MERGE_HEAD:{before}"))):
            problems.append(f"{path} : « Zone sensible : oui » sans ligne « Recherche … : `<commande>` — <résultat> » (ou la ligne « Recherche » suivie d'un bloc de code : la commande, puis son résultat) "
                            "(la recherche des chemins qui écrivent, fusionnent, effacent ses données ou les lisent pour décider, citée avec son résultat)")
    return problems


def lines_outside_code(text):
    """Les lignes d'un texte Markdown hors de ses blocs de code, numérotées : [(n, ligne)]."""
    out = []
    fence = None  # la clôture qui a ouvert le bloc en cours ; il se ferme par la même suite, au moins aussi longue
    for n, line in enumerate((text or "").split("\n"), 1):
        m = FENCE.match(line)
        if m and fence is None:
            fence = m.group(1)
        elif m and m.group(1)[0] == fence[0] and len(m.group(1)) >= len(fence):
            fence = None
        elif fence is None:
            out.append((n, line))
    return out


def malformed_checkboxes(paths):
    """Les cases mal écrites des tickets indexés (`- [x ]`, `- [ x]`, `- []`, `- [X]`…), hors blocs de
    code, avec le fichier et la ligne : seules `- [ ] ` et `- [x] ` sont des cases. Une case `- [x ]`
    était passée inaperçue au cochage d'un ticket."""
    problems = []
    for path in paths:
        for n, line in lines_outside_code(git_show(REPO, f":{path}")):
            if CHECKBOX.match(line) and not CHECKBOX_OK.match(line) and not CHECKBOX_LINK.match(line):
                problems.append(f"{path}:{n} : case mal formée « {line.strip()[:40]} » ; écrire « - [ ] » ou « - [x] », suivi d'une espace")
    return problems


TICKET_DONE_STATUS = re.compile(r"^\s*(?:\*\*)?Status\s*:\s*(?:\*\*)?\s*(?:fait|done)\b", re.I)
TICKET_CHECKED = re.compile(r"^\s*- \[x\] ")


def new_tickets(paths, moves=None):
    """Les tickets indexés neufs : absents de `HEAD` à leur chemin et pas renommés depuis un fichier de `HEAD` (une
    copie compte comme neuve) ; pendant une fusion, un ticket que la branche fusionnée (`MERGE_HEAD`) portait déjà
    n'est pas neuf. Une règle qui ne lit que ces tickets ne refuse aucun commit sur un ticket d'avant."""
    moves = moves or {}
    merging = git(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]) is not None
    return [path for path in paths
            if not (moves.get(path, ("",))[0] == "R" or git_show(REPO, f"HEAD:{path}") is not None
                    or (merging and git_show(REPO, f"MERGE_HEAD:{path}") is not None))]


def new_tickets_written_done(paths, moves=None):
    """Les tickets indexés neufs écrits comme déjà faits : absents de `HEAD` à leur chemin et pas renommés
    depuis un fichier de `HEAD` (une copie compte comme neuve), dont la ligne `Status:` dit fait (« fait »,
    « done », ou une valeur du vocabulaire que le relais lit comme faite, « terminé », sous `Statut :` aussi)
    ou qui portent une case cochée `- [x] ` hors bloc de code. Pendant une fusion, un ticket que
    la branche fusionnée (`MERGE_HEAD`) portait déjà passe. Un manager avait créé un ticket en copiant un
    ticket fait : « Status: fait » et six cases cochées de fausses preuves."""
    problems = []
    for path in new_tickets(paths, moves):
        for n, line in lines_outside_code(git_show(REPO, f":{path}")):
            status = TICKET_STATUS_LINE.match(line)
            relayed_done = status is not None and STATUS_VOCABULARY.get(status_phrase(status.group(1).strip())) == "done"
            if TICKET_DONE_STATUS.match(line) or relayed_done or TICKET_CHECKED.match(line):
                problems.append(f"{path}:{n} : ticket neuf écrit comme déjà fait (« {line.strip()[:60]} ») ; un ticket "
                                f"neuf s'écrit « Status: ready-for-agent », ses cases vides (« - [ ] »)")
    return problems


TICKET_STATUS_LINE = re.compile(r"^\s*(?:\*\*)?Statu[st]\s*:\s*(?:\*\*)?\s*(.*)$", re.I)
# Le vocabulaire de la ligne `Status:` d'un ticket et le statut que chaque valeur relaie au tableau de bord
# (None : admise, sans effet) : celui de `TICKET_STATUS_VOCABULARY` (plugins/flow-board/hooks/relay.ts),
# qu'un test compare à celui-ci, valeurs et ordre.
STATUS_VOCABULARY = {
    "en cours": "doing", "en attente": "doing", "doing": "doing",
    "in progress": "doing", "in-progress": "doing", "in_progress": "doing",
    "fait": "done", "done": "done", "terminé": "done",
    "bloqué": "blocked", "blocked": "blocked",
    "ready-for-agent": "todo", "à faire": "todo", "todo": "todo", "ready": "todo",
    "retiré": None,
}
# Ce qui suit une valeur du vocabulaire : ni lettre, ni chiffre, ni `-`, ni `_` (« faite » n'est pas « fait »).
STATUS_END = re.compile(r"[\w-]")
# Les statuts qui ferment un ticket tout coché : il n'a plus à passer « fait ».
CHECKED_STATUS_OK = {value for value, status in STATUS_VOCABULARY.items() if status in ("done", "blocked", None)}


def status_line(text):
    """La première ligne `Status:` (ou `Statut :`, gras permis) d'un ticket hors de ses blocs de code :
    (son numéro, sa valeur sans blancs autour) ; None sans cette ligne."""
    for n, line in lines_outside_code(text):
        m = TICKET_STATUS_LINE.match(line)
        if m:
            return n, m.group(1).strip()
    return None


# La ligne que lit le relais de flow-board (`localTicketChange` de plugins/flow-board/hooks/relay.ts, même
# motif, qu'un test compare) : la première de tout le texte, blocs de code compris, à l'une de ses formes.
RELAY_STATUS_LINE = re.compile(r"^\s*(?:\*\*Status:\*\*|\*\*Statut\s*:\*\*|Statut\s*:)[ \t]*(.*)$", re.I | re.M)


def relay_status_line(text):
    """La ligne de statut que lit le relais : (son numéro, sa valeur sans blancs autour) ; None sans elle."""
    m = RELAY_STATUS_LINE.search(text)
    return None if m is None else (text.count("\n", 0, m.start(1)) + 1, m.group(1).strip())


def statuses_unread_by_relay(paths):
    """Les tickets indexés dont le relais de flow-board lit une autre ligne de statut que ce contrôle, ou
    aucune : une forme qu'il ne lit pas (`Status:` sans gras, `**Status :**`) ou un exemple dans un bloc de
    code plus haut. Le pre-commit passait, et le tableau de bord ne changeait pas."""
    out = []
    for path in paths:
        text = git_show(REPO, f":{path}")
        ours = status_line(text) if text is not None else None
        if ours is None:
            continue
        theirs = relay_status_line(text)
        if theirs is None or theirs[0] != ours[0]:
            read = f"il lit la ligne {theirs[0]}, « {theirs[1][:40]} »" if theirs else "il n'en lit aucune"
            out.append(f"{path}:{ours[0]} : le relais de flow-board ne lit pas cette ligne Status: ({read}) ; "
                       f"écrire « **Status:** {ours[1][:40]} », hors bloc de code et avant tout exemple")
    return out


def status_phrase(value):
    """La valeur du vocabulaire (`STATUS_VOCABULARY`) par laquelle commence une valeur de `Status:`, casse
    ignorée ; None hors du vocabulaire."""
    value = value.lower()
    for phrase in STATUS_VOCABULARY:
        if value.startswith(phrase) and not STATUS_END.match(value[len(phrase):]):
            return phrase
    return None


def unknown_statuses(paths):
    """Les tickets indexés dont la ligne `Status:` ne commence par aucune valeur du vocabulaire (une ligne
    absente passe) : un worker avait écrit « in-progress », que le relais ne lisait pas, et le ticket était
    resté « à faire » au tableau de bord. Pendant une fusion arrêtée, un ticket que la branche fusionnée
    (`MERGE_HEAD`) portait déjà à la même valeur passe."""
    merging = git(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]) is not None
    problems = []
    for path in paths:
        found = status_line(git_show(REPO, f":{path}"))
        if found is None or status_phrase(found[1]) is not None:
            continue
        theirs = status_line(git_show(REPO, f"MERGE_HEAD:{path}")) if merging else None
        if theirs is not None and theirs[1] == found[1]:
            continue
        problems.append(f"{path}:{found[0]} : Status « {found[1][:40]} » hors du vocabulaire ; écrire une valeur de : "
                        f"{', '.join(STATUS_VOCABULARY)} (suivie au besoin d'une précision)")
    return problems


def checked_not_done(paths):
    """Les tickets indexés, et les tickets indexés du même dossier `issues/`, dont toutes les cases hors
    bloc de code sont cochées (au moins une) et dont la ligne `Status:` manque ou ne commence par aucun mot de
    `CHECKED_STATUS_OK` : un ticket était resté « ready-for-agent » une heure et demie après son commit,
    toutes ses cases cochées. Lus dans l'index ; triés."""
    folders = sorted({path.rsplit("/", 1)[0] for path in paths})
    listed = git(["ls-files", "-z", "--", *folders]) if folders else ""
    tickets = sorted({*paths, *(p for p in (listed or "").split("\0") if TICKET_FILE.fullmatch(p))})
    out = []
    for path in tickets:
        text = git_show(REPO, f":{path}")
        if text is None:
            continue
        boxes = [line for _, line in lines_outside_code(text) if CHECKBOX_OK.match(line)]
        status = status_line(text)
        if boxes and all(TICKET_CHECKED.match(line) for line in boxes) \
                and (status is None or status_phrase(status[1]) not in CHECKED_STATUS_OK):
            out.append(path)
    return out


# La ligne « Zone sensible » d'un ticket très sensible, et la ligne qui dit son invariant relu contre les
# recommandations déjà prises et les critères du ticket (en tête de ligne, en gras ou non, deux-points dans le
# gras ou après lui, non vide). « tres » sans accent compte aussi : un ticket ainsi écrit passait sans la ligne.
VERY_SENSITIVE = re.compile(r"(?<!pas )tr[èe]s sensible", re.I)
INVARIANT_REREAD = re.compile(r"^\*{0,2}Invariant relu\s*\*{0,2}\s*:\s*\*{0,2}\s*[^\s*]")


def new_very_sensitive_without_reread(paths, moves=None):
    """Les tickets indexés neufs (`new_tickets`) dont la ligne « Zone sensible : oui » dit « très sensible »
    sans ligne « Invariant relu : … » hors bloc de code : deux recommandations prises seul et un critère de
    ticket avaient contredit un invariant validé après eux, vus seulement à la revue d'un groupe. Un ticket
    déjà dans `HEAD` n'est jamais refusé pour elle."""
    problems = []
    for path in new_tickets(paths, moves):
        lines = lines_outside_code(git_show(REPO, f":{path}"))
        zone = next(((n, line) for n, line in lines if SENSITIVE_LINE.match(line) and VERY_SENSITIVE.search(line)), None)
        if zone and not any(INVARIANT_REREAD.match(line) for _, line in lines):
            problems.append(f"{path}:{zone[0]} : ticket très sensible sans ligne « Invariant relu : <contre quelles séries "
                            "de recommandations et quels critères, et quand> » (son invariant relu contre les recommandations "
                            "déjà prises et les critères du ticket)")
    return problems


def check_tickets(paths, merging=False):
    """Les contrôles des tickets indexés. `merging` sans `MERGE_HEAD` (le hook pre-merge-commit d'une fusion
    propre, qui ne le voit pas) : la fusion n'apporte que des tickets déjà commités ailleurs, le refus d'un
    ticket neuf écrit comme fait ne la juge pas ; une fusion arrêtée (`MERGE_HEAD`) le garde, un ticket que
    la branche fusionnée portait déjà passant (`new_tickets_written_done`)."""
    log("→ recherche citée des tickets sensibles")
    moves = staged_moves()
    problems = tickets_without_search(paths, {path: source for path, (_, source) in moves.items()})
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} ticket(s) sensible(s) sans recherche citée")
    log("  ok")
    log("→ cases des tickets")
    problems = malformed_checkboxes(paths)
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} case(s) mal formée(s) : " + " ; ".join(problems))
    log("  ok")
    # Un avertissement, jamais un refus : le point 9 de la procédure fait commiter un ticket hors zone
    # sensible cases cochées avant sa revue, sa ligne `Status:` au commit suivant.
    for path in checked_not_done(paths):
        warn(f"{path} : toutes les cases cochées : écrire **Status:** fait")
    for problem in statuses_unread_by_relay(paths):
        warn(problem)
    if merging and git(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]) is None:
        return
    log("→ tickets neufs écrits comme faits")
    problems = new_tickets_written_done(paths, moves)
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} ligne(s) d'un ticket neuf écrit comme fait : " + " ; ".join(problems))
    log("  ok")
    log("→ invariant relu des tickets très sensibles neufs")
    problems = new_very_sensitive_without_reread(paths, moves)
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} ticket(s) très sensible(s) neuf(s) sans ligne « Invariant relu : » : " + " ; ".join(problems))
    log("  ok")
    log("→ vocabulaire de la ligne Status: des tickets")
    problems = unknown_statuses(paths)
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} ligne(s) Status: hors du vocabulaire : " + " ; ".join(problems))
    log("  ok")


def added_lines(before, after, borders=True):
    """Les numéros (à partir de 1) des lignes du texte `after` qu'il ajoute ou change face à `before`, et
    celles qui bordent une suppression (la ligne d'avant et celle d'après) : une ligne retirée au milieu
    d'une phrase citée change la citation sans rien ajouter. Sans `borders`, les seules lignes ajoutées ou
    changées (une recherche citée sur une ligne qui borde une suppression n'a pas changé)."""
    old, new = (before or "").split("\n"), (after or "").split("\n")
    added = set()
    for tag, _, _, j1, j2 in difflib.SequenceMatcher(None, old, new, autojunk=False).get_opcodes():
        if tag in ("replace", "insert"):
            added.update(range(j1 + 1, j2 + 1))
        elif tag == "delete" and borders:
            added.update(n for n in (j1, j1 + 1) if 1 <= n <= len(new))
    return added


def index_blobs():
    """Les fichiers ordinaires de l'index (étape 0, ni lien symbolique ni sous-module) et l'empreinte de leur contenu : {chemin : sha}, lus dans la
    sortie de `git ls-files -s -z`, qui ne reçoit aucun chemin ; None quand git échoue."""
    code, out = run(["git", "ls-files", "-s", "-z"], 60)
    if code != 0:
        return None
    blobs = {}
    for entry in out.split("\0"):
        head, _, path = entry.partition("\t")
        fields = head.split(" ")
        # Un fichier ordinaire seulement : le contenu indexé d'un lien symbolique est le texte du lien.
        if path and len(fields) == 3 and fields[2] == "0" and fields[0] in ("100644", "100755"):
            blobs[path] = fields[1]
    return blobs


def head_blobs():
    """Les fichiers ordinaires de `HEAD` et l'empreinte de leur contenu : {chemin : sha}, lus dans la sortie de
    `git ls-tree -r -z HEAD`, qui ne reçoit aucun chemin ; vide sans `HEAD` (premier commit), None quand git
    échoue."""
    if git(["rev-parse", "--verify", "--quiet", "HEAD"]) is None:
        return {}
    code, out = run(["git", "ls-tree", "-r", "-z", "HEAD"], 60)
    if code != 0:
        return None
    blobs = {}
    for entry in out.split("\0"):
        head, _, path = entry.partition("\t")
        fields = head.split(" ")
        if path and len(fields) == 3 and fields[1] == "blob" and fields[0] in ("100644", "100755"):
            blobs[path] = fields[2]
    return blobs


def citations_added(paths, sources=None):
    """Les citations de décisions fausses (`renvois.check_citations`) des textes indexés de `travail/`
    (`CITING_FILE`) qui touchent une ligne que le commit ajoute ou change face à `HEAD` (au chemin
    d'origine d'un fichier renommé ou copié ; une ligne qui borde une suppression compte), phrase citée
    comprise, et que la version de `HEAD` ne portait pas déjà fausse, jugée contre le fichier cité de
    `HEAD` (même citation et même phrase citée entière, blancs réduits, autant de fois) : une
    citation fausse déjà dans `HEAD` ne refuse aucun commit, même quand on coche sa ligne. Les fichiers de
    décisions cités, admis par les gardes de `renvois.admitted`, se lisent dans l'index (ce que le commit
    enregistre) : par l'empreinte de leur contenu, trouvée dans la sortie de `git ls-files -s` à leur
    chemin, jamais par une commande qui reçoive le chemin cité."""
    sources = sources or {}
    if not paths:
        return []
    known, blobs, heads = renvois.tracked(REPO), index_blobs(), head_blobs()
    if known is None or blobs is None or heads is None:
        raise Failed("git ls-files ou git ls-tree a échoué : citations de décisions non relues")

    def read(cited):
        sha = blobs.get(cited)
        return git_show(REPO, sha) if sha else None

    def read_head(cited):
        # La version de HEAD : une citation juste à HEAD que le commit rend fausse n'y est pas « déjà fausse » ;
        # un fichier cité que HEAD n'a pas encore se lit dans l'index, comme avant.
        sha = heads.get(cited) or blobs.get(cited)
        return git_show(REPO, sha) if sha else None

    problems, cache, head_cache = [], {}, {}
    for path in paths:
        text = git_show(REPO, f":{path}")
        if text is None:
            continue
        before = git_show(REPO, f"HEAD:{sources.get(path, path)}")
        added = added_lines(before, text)
        if not added:
            continue
        wrong, _, _ = renvois.check_citations(text, path, REPO, known, cache, read)
        already = Counter(key for _, _, _, key in
                          renvois.check_citations(before or "", path, REPO, known, head_cache, read_head)[0])
        # Les copies que HEAD portait se reconnaissent d'abord parmi les citations hors des lignes ajoutées :
        # une copie neuve insérée au-dessus d'une ancienne reste neuve.
        touched = [(said, key) for first, last, said, key in wrong if added.intersection(range(first, last + 1))]
        for first, last, _, key in wrong:
            if not added.intersection(range(first, last + 1)) and already[key] > 0:
                already[key] -= 1
        for said, key in touched:
            if already[key] > 0:
                already[key] -= 1
            else:
                problems.append(said)
    return problems


def searches_added(paths):
    """Les recherches citées fausses (`renvois.check_searches`) des lignes que le commit ajoute ou change face à
    `HEAD` dans les textes indexés de `travail/` : chaque `grep -c … — <n>` d'une ligne « Recherche : » ou
    « Tests qui lisent la fonction : » ajoutée est recompté contre l'index (ce que le commit enregistre), par
    le script lui-même ; une ligne déjà commitée n'est jamais recomptée, et une recherche que le script ne sait
    pas relire ne refuse rien. Les fichiers cités, admis par les gardes de `renvois.admitted`, se lisent par
    l'empreinte de leur contenu, jamais par une commande qui reçoive leur chemin."""
    if not paths:
        return []
    known, blobs = renvois.tracked(REPO), index_blobs()
    if known is None or blobs is None:
        raise Failed("git ls-files a échoué : recherches citées non relues")

    def read(cited):
        sha = blobs.get(cited)
        return git_show(REPO, sha) if sha else None

    sources, problems, cache = staged_sources(), [], {}
    for path in paths:
        text = git_show(REPO, f":{path}")
        if text is None:
            continue
        before = git_show(REPO, f"HEAD:{sources.get(path, path)}")
        added = added_lines(before, text, borders=False)
        if not added:
            continue
        wrong, _, _ = renvois.check_searches(text, path, REPO, known, cache, read, dated=False)
        # Une recherche va de la ligne de sa commande à celle de son compte écrit ; une recherche que HEAD
        # portait déjà, même commande et mêmes comptes, n'est pas recomptée quand sa ligne change autour d'elle
        # (un renvoi renuméroté, un mot ajouté) : son compte, daté, a pu vieillir sans être faux à l'écriture.
        already, counted = renvois.search_keys(before), set()
        for first, last, said, key in wrong:
            if not added.intersection(range(first, last + 1)):
                continue
            if (first, key) not in counted:
                counted.add((first, key))
                if already[key] > 0:
                    already[key] -= 1
                    counted.add((first, key, "déjà"))
            if (first, key, "déjà") not in counted:
                problems.append(said)
    return problems


def check_citations(paths):
    """Les citations de décisions ajoutées : une fausse refuse le commit dans un ticket ou une spec ; dans un
    fichier de décisions, elle avertit sans refuser (décision du 20/11/2026 : une série recopie mot pour
    mot une question posée, même quand elle citait faux ; `decision.py` ne montre la sortie du hook qu'en
    cas d'échec, et l'avertissement ne s'y voit donc pas)."""
    log("→ citations de décisions ajoutées (tickets, specs, fichiers de décisions)")
    sources = staged_sources()
    recorded = [p for p in paths if DECISIONS_FILE.fullmatch(p)]
    for problem in citations_added(recorded, sources):
        warn(f"{problem} (fichier de décisions : recopié tel quel, pas refusé)")
    problems = citations_added([p for p in paths if p not in recorded], sources)
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} citation(s) de décisions fausse(s) : l'id, la série ou la phrase citée "
                     "n'est pas dans le fichier de décisions nommé (dans un worktree, une série écrite au clone "
                     "principal après le départ de la branche y manque : fusionner la branche principale)")
    log("  ok")
    log("→ recherches citées ajoutées (grep -c … — <n>, recomptées contre l'index)")
    for problem in searches_added(recorded):
        warn(f"{problem} (fichier de décisions : recopié tel quel, pas refusé)")
    problems = searches_added([p for p in paths if p not in recorded])
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{len(problems)} recherche(s) citée(s) au compte faux : le compte écrit n'est pas celui que "
                     "donne la recherche sur les fichiers indexés ; la relancer et recopier son résultat")
    log("  ok")


def admitted_changes(path):
    """Une liste d'admis indexée face à `HEAD` : (ses augmentations, les plugins dont un compte change).
    Une clé nouvelle compte comme une augmentation ; une liste que `HEAD` n'a pas encore n'en a pas (elle
    se relève une fois, avec le contrôle qui la lit)."""
    committed_text = git_show(REPO, f"HEAD:{path}")
    staged_counts = admitted_from(git_show(REPO, f":{path}"), path)
    committed = admitted_from(committed_text, path)
    increases = [] if committed_text is None else [
        f"{path} : « {key} » passe de {committed.get(key, 0)} à {n} admis ; une liste d'admis se nettoie, jamais n'augmente"
        for key, n in sorted(staged_counts.items()) if n > committed.get(key, 0)]
    changed = {key.split("/")[0] for key in set(staged_counts) | set(committed) if staged_counts.get(key) != committed.get(key)}
    return increases, {name for name in changed if is_plugin(name)}


def is_plugin(name):
    """Vrai pour le nom d'un plugin du dépôt (un nom simple, jamais « .. ») : la règle d'un autre sujet
    (`config/rules/general.md`) ou une clé d'admis hors des plugins ne fait copier ni contrôler rien."""
    return bool(re.fullmatch(r"[\w-]+", name)) and (REPO / "plugins" / name / ".claude-plugin" / "plugin.json").is_file()


def ruled_problems(copy, tree):
    """Les défauts que relèvent les contrôles statiques qui lisent la règle d'un plugin et les listes
    d'admis (termes retirés, renvois admis, valeurs relues brutes, exports morts, renvois de section), sur la copie de l'index `tree`."""
    return retired_terms(copy, tree / "scripts" / ADMITTED_RETIRED.name) + ticket_refs(copy, tree / "scripts" / ADMITTED_REFS.name) \
        + raw_interpolations(copy, tree / "scripts" / ADMITTED_INTERPOLATIONS.name) + dead_exports(copy, tree / "scripts" / ADMITTED_EXPORTS.name) \
        + section_refs(copy)


def refuse(name, problems):
    """L'échec du hook sur les défauts d'un plugin, chacun avec son fichier et sa ligne ; « ok » sans défaut."""
    if problems:
        log("\n".join(f"  {p}" for p in problems))
        raise Failed(f"{name} : {len(problems)} défaut(s) : " + " ; ".join(problems))
    log("  ok")


def check_rules(names, tree):
    """Les contrôles statiques qui lisent la règle d'un plugin et les listes d'admis, sur la copie de
    l'index, avec ses listes d'admis."""
    for name in names:
        copy = tree / "plugins" / name
        if not (copy / ".claude-plugin" / "plugin.json").is_file():
            continue
        log(f"→ plugins/{name} : termes retirés, renvois admis, valeurs relues brutes, exports morts, renvois de section (règle ou liste indexée)")
        refuse(name, ruled_problems(copy, tree))


def check_sections(names, tree):
    """Les renvois de section de chaque plugin nommé, sur la copie de l'index : une règle ou une référence
    commune indexée a pu renommer le titre qu'ils visent."""
    log("→ renvois de section de chaque plugin (règle ou référence commune indexée)")
    problems = [p for name in names for p in section_refs(tree / "plugins" / name)]
    refuse("renvois de section", problems)


def check_code(name, tree, ruled):
    """Des contrôles statiques de check.sh sur la copie de l'index d'un plugin dont un fichier de code
    est indexé : ceux de la règle et des listes d'admis (sauf s'ils viennent de tourner, `ruled`), les
    termes de l'export public, les règles du code ; ni l'arbre « Architecture » ni les appels du moteur,
    qui restent à `check.sh`. Quatre commits de code étaient entrés dans `main` avec ce que seul
    `check.sh` relevait."""
    copy = tree / "plugins" / name
    log(f"→ plugins/{name} : renvois, termes retirés, valeurs relues brutes, exports morts, termes de l'export public, règles du code")
    problems = [] if name in ruled else ruled_problems(copy, tree)
    problems += (export_terms(copy) or []) + code_rules(copy) + invisible_chars(copy)
    refuse(name, problems)


# Un module de `hooks/` d'un plugin, `.ts` ou `.tsx` : le seul fichier dont un commit de commentaires seuls
# ne fait lancer au pre-commit que les tests du plugin qui épinglent un texte retiré, à la place de ses
# tests ciblés (à une fusion, de sa suite entière) (`staged_comment_only`).
HOOK_MODULE = re.compile(r"plugins/[\w-]+/hooks/[^\0]+\.tsx?")
DIFF_HUNK = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")


def staged_comment_only(name, code_paths):
    """Vrai quand les seuls fichiers de code indexés du plugin `name` sont des modules de `hooks/`
    (`HOOK_MODULE`), présents à `HEAD` comme dans l'index, dont chaque ligne retirée et ajoutée
    (`git diff --cached -U0`) ne porte aucun code et dont le code est le même jeton pour jeton
    (`commentaires.comment_only`, qui lit chaque ligne dans son contexte : un `//` dans une chaîne, un
    gabarit ou du texte JSX est du code). Faux dans le doute (git en échec, fichier ajouté ou retiré,
    changement de mode, lecture incertaine) : les tests ciblés tournent alors (à une fusion, la suite
    entière)."""
    mine = [p for p in code_paths if p.startswith(f"plugins/{name}/")]
    if not mine or not all(HOOK_MODULE.fullmatch(p) for p in mine):
        return False
    for path in mine:
        old, new = git_show(REPO, f"HEAD:{path}"), git_show(REPO, f":{path}")
        out = git(["diff", "--cached", "-U0", "--no-color", "--no-ext-diff", "--no-textconv", "HEAD", "--", path], 60)
        # Un changement de mode (« old mode » / « new mode ») n'a pas de bloc : il compte comme du code.
        if old is None or new is None or out is None or "\nold mode " in f"\n{out}":
            return False
        removed, added = [], []
        for line in out.splitlines():
            if m := DIFF_HUNK.match(line):
                start, count = int(m[1]), int(m[2] if m[2] is not None else 1)
                removed += range(start, start + count)
                start, count = int(m[3]), int(m[4] if m[4] is not None else 1)
                added += range(start, start + count)
        if not commentaires.comment_only(old, new, removed, added, path.endswith(".tsx")):
            return False
    return True


def staged_code(code_paths, tree, ruled, merging=False):
    """Les contrôles d'un commit qui indexe autre chose que de la documentation, sur la copie de
    l'index : `validate` du dépôt, puis ceux de chaque plugin touché (hors empreinte d'un `check.sh` vert).
    Hors d'une fusion, les tests du moteur d'un plugin sont les seuls fichiers choisis face à l'index
    (`staged_targets`) ; à une fusion (`merging`), sa suite entière (`plugin_tests`). Un plugin dont le
    commit ne change que des commentaires de `hooks/` (`staged_comment_only`) garde ses contrôles
    statiques, `tsc`, ses tests Node et les tests du moteur qui épinglent un texte retiré
    (`pinned_tests`), sans sa suite, fusion comprise. Les tests Node tournent sur la copie de l'index,
    avant les tests du moteur."""
    claude = tool("claude")
    log("pre-commit : contrôles du contenu indexé, sur une copie de l'index (Claude Code du terminal)")
    validate(tree, claude, ".")
    touched = sorted({p.split("/")[1] for p in code_paths if p.startswith("plugins/") and p.count("/") >= 2})
    for name in touched:
        plugin, copy = PLUGINS / name, tree / "plugins" / name
        if not (copy / ".claude-plugin" / "plugin.json").is_file():
            continue
        # La version indexée, celle que le commit enregistre : même quand un check.sh vert a déjà tout relu.
        check_module_sizes(copy)
        if passed_already(plugin):
            log(f"→ plugins/{name} : identique au dernier check.sh vert (de ce worktree ou d'un autre), contrôles sautés")
        else:
            comments = staged_comment_only(name, code_paths)
            check_code(name, tree, ruled)
            staged_types(plugin, copy)
            validate(copy, claude)
            typecheck(copy)
            # Les tests Node relisent les sources (cycles d'imports, gardes du corpus, gabarits) : sur la copie
            # de l'index, avant la suite du moteur, même pour des commentaires seuls (trois casses d'un module
            # neuf de hooks/ n'avaient été vues qu'à la première suite complète du groupe).
            node_tests(copy)
            if not comments:
                if merging:
                    plugin_tests(copy, claude, "terminal")
                else:
                    staged_targets(copy, claude)
                continue
            pinned = pinned_tests(copy, cached=True)
            log(f"→ plugins/{name} : commentaires seuls dans hooks/, suite du plugin sautée"
                + (" ; tests qui épinglent un texte retiré : " + ", ".join(f"{Path(t).name} (« {piece[:60]} »)" for t, piece in pinned.items())
                   if pinned else " (aucun test n'épingle un texte retiré)"))
            if pinned:
                engine_subset(copy, {Path(t) for t in pinned}, claude, "terminal")


def staged_targets(copy, claude):
    """Les tests du moteur d'un commit hors fusion : les seuls fichiers de test que choisit `select_tests`
    face à l'index, sur la copie de l'index du plugin `copy`, par `engine_subset` (relancés en `$.store`
    quand ils portent `BOTH_STORAGES`) ; sans fichier choisi, rien ne tourne et le hook le dit. Jamais de
    repli sur la suite entière : elle tourne à la fin du groupe ou du lot, et avant le push hors d'une
    mission. Les plus de 300 fichiers de test de flow-board tournaient à chaque commit qui touchait son code."""
    name = copy.name
    chosen = select_tests(copy, cached=True)
    files = chosen.files()
    if not files:
        log(f"→ plugins/{name} : aucun test ciblé face à l'index (la suite complète tourne à la fin du groupe ou du lot ; "
            f"hors d'une mission, scripts/check.sh {name} avant le push)")
        return
    log(f"→ plugins/{name} : tests ciblés face à l'index : {len(files)} fichier(s)")
    log_reasons(chosen, touched=True)
    engine_subset(copy, {Path(t) for t in files}, claude, "terminal")


def staged(merging=False):
    """Le hook pre-commit, ou pre-merge-commit quand `merging` (`--merge`) : le commit est une fusion.
    Un instantané de ticket pas reposé se signale, même pour un commit de documentation seule (sa ligne
    Status:), mais seulement une fois tous les contrôles passés : son conseil suppose le commit fait ; pas
    à une fusion, qui n'est le commit d'aucun ticket."""
    # Une fusion : le hook pre-merge-commit le dit (`--merge`) ; celle qu'un conflit ou `--no-commit` a
    # arrêtée passe par le pre-commit, avec MERGE_HEAD.
    merging = merging or git(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]) is not None
    snapshots = None if merging else stale_snapshots()
    staged_checks(merging)
    if snapshots:
        report_snapshots(*snapshots)


def staged_checks(merging):
    """Les contrôles du hook (`staged`) : lève `Failed` pour refuser le commit."""
    code, out = run(["git", "diff", "--cached", "--name-only", "-z"], 60)
    if code != 0:
        raise Failed(f"git diff --cached : {out.strip()}")
    paths = [p for p in out.split("\0") if p]
    decisions = [p for p in paths if DECISIONS_FILE.fullmatch(p)]
    if decisions:
        check_decisions(decisions, merging)
    tickets = [p for p in paths if TICKET_FILE.fullmatch(p)]
    if tickets:
        check_tickets(tickets, merging)
    # Les citations de décisions des lignes ajoutées, même en documentation seule ; pas à une fusion, qui
    # « ajoute » le texte déjà commité d'une autre branche.
    citing = [p for p in paths if CITING_FILE.fullmatch(p)]
    if citing and not merging:
        check_citations(citing)
    # Les règles du dépôt indexées (règle ou référence commune, règle de projet, .gitignore, test de la
    # suite Python), même en documentation seule : leur version indexée, celle que le commit enregistre.
    repo_rules = [p for p in paths if p == GITIGNORE_FILE or COMMON_RULE_FILE.fullmatch(p) or PROJECT_RULE_FILE.fullmatch(p)
                  or SCRIPT_TEST_FILE.fullmatch(p)]
    if repo_rules:
        check_repo_rules(rules_problems((p, git_show(REPO, f":{p}")) for p in repo_rules))
    # La règle d'un plugin et les listes d'admis : leurs contrôles statiques, même en documentation seule,
    # et une liste d'admis qui augmente face à HEAD refusée.
    ruled = {m.group(1) for p in paths if (m := RULE_FILE.fullmatch(p) or RETIRED_LIST_FILE.fullmatch(p)) and is_plugin(m.group(1))}
    lists = [p for p in paths if ADMITTED_FILE.fullmatch(p)]
    if lists:
        log("→ listes d'admis indexées (jamais plus qu'à HEAD)")
        increases = []
        for path in lists:
            more, changed = admitted_changes(path)
            increases += more
            ruled |= changed
        if increases:
            log("\n".join(f"  {p}" for p in increases))
            raise Failed(f"{len(increases)} augmentation(s) d'une liste d'admis : " + " ; ".join(increases))
        log("  ok")
    # Une édition du CHANGELOG seul est de la documentation : sa forme se contrôle quand même.
    shaped = sorted({p.split("/")[1] for p in paths if re.fullmatch(r"plugins/[^/]+/(?:CHANGELOG\.md|\.claude-plugin/plugin\.json)", p)})
    code_paths = [p for p in paths if not is_doc(p) and not RETIRED_LIST_FILE.fullmatch(p)]
    # Une règle ou une référence commune indexée : son titre a pu changer sous les renvois des autres plugins.
    homes_changed = any(p.startswith(home + "/") for p in paths for home in SECTION_HOMES)
    # La suite Python du dépôt, même pour une documentation de `scripts/` seule : elle tourne en dernier,
    # ciblée hors d'une fusion (`python_targets`), entière à une fusion.
    suite = any(p.startswith(SCRIPTS_TRIGGERS[0]) or p == SCRIPTS_TRIGGERS[1] for p in paths)
    # À une fusion, `decoupage.ts` seul déclencheur (rien sous `scripts/`) : le seul test qui le lit.
    only = None if any(p.startswith(SCRIPTS_TRIGGERS[0]) for p in paths) else TICKETS_TEST
    if not shaped and not code_paths and not ruled and not homes_changed and not suite:
        log("pre-commit : documentation seule, pas d'autre contrôle" if decisions or tickets or citing or repo_rules else "pre-commit : documentation seule, pas de contrôle")
        return
    # Tous les contrôles lisent la copie de l'index : ce qui part, jamais l'arbre de travail.
    tree = export_index()
    try:
        check_rules(sorted(ruled), tree)
        if homes_changed:
            check_sections(sorted(p.parent.parent.name for p in (tree / "plugins").glob("*/.claude-plugin/plugin.json")
                                  if p.parent.parent.name not in ruled), tree)
        for name in shaped:
            if (tree / "plugins" / name / ".claude-plugin" / "plugin.json").is_file():
                log(f"pre-commit : plugins/{name}")
                check_changelog(tree / "plugins" / name)
                check_versions(PLUGINS / name, rev="")
        if shaped:
            check_state(shaped, tree)
        if code_paths:
            staged_code(code_paths, tree, ruled, merging)
        elif not suite:
            log("pre-commit : documentation seule, pas d'autre contrôle")
        if suite and suite_passed_already():
            log("pre-commit : suite Python du dépôt identique au dernier passage vert, suite sautée (empreinte de ce worktree ou d'un autre)")
        elif suite and not merging:
            # Hors d'une fusion, les seuls fichiers de la suite que le commit touche ; la suite entière tourne
            # par `check.sh scripts` à la fin du groupe ou du lot (57 fichiers relancés à chaque commit).
            chosen = python_targets(tree, paths)
            if chosen:
                log(f"→ suite Python : tests ciblés face à l'index : {', '.join(chosen)}")
                index_suite(tree, chosen)
            else:
                log("→ suite Python : aucun test ciblé face à l'index (la suite entière tourne à la fin du groupe ou du lot ; "
                    "hors d'une mission, scripts/check.sh scripts avant le push)")
        elif suite and only:
            log(f"pre-commit : {TICKETS_TEST} seul ({SCRIPTS_TRIGGERS[1]}, seul déclencheur indexé, sans fichier sous scripts/), sur la copie de l'index")
            index_suite(tree, only=only)
        elif suite:
            log("pre-commit : suite Python du dépôt (un fichier indexé sous scripts/), sur la copie de l'index")
            index_suite(tree)
    finally:
        remove_tree(tree)


def remove_tree(path):
    """Supprime un dossier temporaire, y compris ses fichiers en lecture seule (les objets du dépôt git
    jetable de `index_suite`, que Windows refuse d'effacer tels quels) ; une erreur restante est ignorée.
    Un signal d'arrêt qui tombe pendant l'effacement ne le coupe pas : l'effacement reprend (un second
    signal ne lève plus, `on_stop`), puis l'arrêt suit son cours."""
    def writable_again(func, target, _info):
        try:
            os.chmod(target, stat.S_IWRITE | stat.S_IREAD)
            func(target)
        except OSError:
            pass
    try:
        shutil.rmtree(path, onerror=writable_again)
    except Stopped:
        shutil.rmtree(path, onerror=writable_again)
        raise


@contextlib.contextmanager
def temp_dir(prefix):
    """Un dossier temporaire, effacé en sortie par `remove_tree`, même sur un échec ou un signal d'arrêt."""
    tmp = None
    try:
        tmp = Path(tempfile.mkdtemp(prefix=prefix))
        yield tmp
    finally:
        if tmp is not None:
            remove_tree(tmp)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("plugins", nargs="*", help="plugins à contrôler (noms des dossiers de plugins/, « sonde » pour scripts/sonde, « scripts » pour la suite Python de scripts/tests)")
    parser.add_argument("--all", action="store_true", help="tous les plugins, la sonde et la suite Python du dépôt")
    parser.add_argument("--no-desktop", action="store_true", help="sans le Claude Code de l'app desktop")
    parser.add_argument("--staged", action="store_true", help="hook pre-commit : les plugins dont un fichier est indexé")
    parser.add_argument("--merge", action="store_true", help="avec --staged, du hook pre-merge-commit : le commit est une fusion")
    parser.add_argument("--fix", action="store_true",
                        help="réécrit l'arbre « Architecture » du README des plugins et retire les blocs /** */ détachés, sans rien contrôler")
    parser.add_argument("--test", metavar="FICHIER", nargs="+", action="extend",
                        help="lance ces seuls fichiers de test du plugin nommé (terminal), sans les autres contrôles")
    parser.add_argument("--quick", action="store_true",
                        help="pré-contrôle rapide : contrôles statiques, tsc, tests Node et seuls fichiers de test du moteur touchés face à HEAD (terminal)")
    parser.add_argument("--tsc", action="store_true", help="le seul tsc des plugins nommés")
    parser.add_argument("--resume", action="store_true",
                        help="les mêmes contrôles, mais seulement le verdict, la ligne « ÉCHEC : … » (tests en échec, journal "
                             "gardé), les avertissements et le relevé « à relire avant commit » ; même code de sortie ; les "
                             "lignes de la file d'attente des suites complètes s'impriment quand même tout de suite")
    parser.add_argument("--contre", metavar="REF",
                        help="avec --test : lance ces tests de l'arbre de travail contre hooks/ du plugin à cette référence, "
                             "dans la copie temporaire, sans toucher à l'arbre")
    parser.add_argument("--hooks-de", metavar="DOSSIER", dest="hooks_de",
                        help="avec --test : lance ces tests contre un hooks/ pris dans ce dossier de travail (sous la racine "
                             "du dépôt ou CLAUDE_JOB_DIR, fichiers ordinaires seulement), dans la copie temporaire, sans "
                             "rien écrire dans l'arbre, l'index ni le dossier")
    args = parser.parse_args()
    global RESUME
    RESUME = args.resume
    if args.contre is not None and not args.test:
        parser.error("--contre ne va qu'avec --test (scripts/check.sh --test <fichiers> --contre <ref> <plugin>)")
    if args.hooks_de is not None and not args.test:
        parser.error("--hooks-de ne va qu'avec --test (scripts/check.sh --test <fichiers> --hooks-de <dossier> <plugin>)")
    if args.hooks_de is not None and args.contre is not None:
        parser.error("--hooks-de ou --contre, pas les deux : chacun remplace hooks/ de la copie")
    known = {p.parent.parent.name for p in PLUGINS.glob("*/.claude-plugin/plugin.json")} | set(TOOLS) | {SCRIPTS}
    if args.test:
        args.test, args.plugins = split_tests(args.test, args.plugins, known)
    failed = False
    try:
        if args.staged:
            staged(args.merge)
            return
        names = sorted(known) if args.all else args.plugins
        if not names:
            parser.error("nommer au moins un plugin, ou --all")
        unknown = [n for n in names if n not in known]
        if unknown:
            raise Failed(f"plugin inconnu : {', '.join(unknown)} (connus : {', '.join(sorted(known))})")
        # La suite Python du dépôt n'a ni tsc, ni tests du moteur, ni arbre « Architecture » : seule sa
        # suite complète (`check.sh scripts`, ou `--all`) la lance ; `--all` avec une de ces options la laisse.
        partial = args.test or args.tsc or args.quick or args.fix
        if args.all and partial:
            names = [n for n in names if n != SCRIPTS]
        if SCRIPTS in names and partial:
            option = "--test" if args.test else "--tsc" if args.tsc else "--quick" if args.quick else "--fix"
            raise Failed(f"{option} ne s'applique pas à « {SCRIPTS} » : lancer scripts/check.sh {SCRIPTS} (toute la suite de {SCRIPTS}/tests)")
        run_suite = SCRIPTS in names
        names = [n for n in names if n != SCRIPTS]
        if run_suite and not names:
            suite_and_remember()
            check_repo_rules(repo_rules_problems())
            verdict("\nTous les contrôles sont passés.")
            return
        if args.test:
            if len(names) != 1:
                parser.error("--test : nommer un seul plugin")
            single_test(target(names[0]), args.test, args.contre, args.hooks_de)
            verdict(f"\n{'Les tests sont passés' if len(args.test) > 1 else 'Le test est passé'}.")
            return
        if args.tsc:
            for name in names:
                log(f"\n=== {name} (tsc seul)")
                typecheck(target(name))
            verdict("\nLes types sont bons.")
            return
        if args.quick:
            for name in names:
                quick_check(target(name))
            check_repo_rules(repo_rules_problems())
            fail_deferred(DEFERRED)
            verdict(f"\nPré-contrôle passé ; la suite complète (scripts/check.sh {' '.join(names)}) tourne à la fin du groupe "
                    "ou du lot, ou avant le push hors d'une mission, pas avant chaque commit.")
            return
        if args.fix:
            refused = []
            for name in names:
                if name not in TOOLS:
                    # Un arbre refusé (README inchangé) n'arrête pas les autres plugins : échec à la fin.
                    try:
                        fix_architecture(PLUGINS / name)
                    except Failed as err:
                        log(f"  {err}")
                        refused.append(name)
                    for said in fix_detached_docs(PLUGINS / name):
                        log(f"  {said}")
            verdict(f"\nRelancer scripts/check.sh {' '.join(names)} pour les contrôles.")
            if refused:
                raise Failed(f"arbre « Architecture » non réécrit ({', '.join(refused)}) : à résoudre à la main, voir plus haut")
            return
        desktop = None
        if not args.no_desktop:
            desktop = desktop_claude()
            if desktop is None:
                raise Failed("Claude Code de l'app desktop introuvable : installer l'app, ou relancer avec --no-desktop")
        for name in names:
            if name in TOOLS:
                check_tool(TOOLS[name], desktop)
            else:
                check_plugin(PLUGINS / name, desktop)
        if run_suite:
            suite_and_remember()
        validate(REPO, tool("claude"))
        check_state(names)
        check_repo_rules(repo_rules_problems())
        fail_deferred(DEFERRED)
        verdict("\nTous les contrôles sont passés.")
    except Failed as err:
        failed = True
        report_failure(err)
        sys.exit(1)
    finally:
        # La fin de la sortie, que `--resume` garde aussi (une sortie par `parser.error` n'en a pas).
        global FINAL
        FINAL = True
        # Après le verdict de chaque chemin réussi ; sur un échec, `report_failure` les a imprimés avant « ÉCHEC : … ».
        if not failed:
            report_warnings()
        # Le relevé « à relire avant commit » de `--quick`, en dernier, après le verdict comme après l'échec.
        log_reread()


def report_failure(err):
    """La fin de la sortie d'un échec : les contrôles signalés sans arrêt, puis la ligne « ÉCHEC : … »,
    suivie au plus du chemin du journal gardé, puis, en `--quick`, du relevé « à relire avant commit »
    (`log_reread`, appelé par `main`) ; sous `--resume`, la fin de la sortie (`FINAL`)."""
    global FINAL
    FINAL = True
    if FAILED_DETAILS:
        log("\n".join(FAILED_DETAILS))
    elif RESUME and not STEP_FAILED:
        # Un contrôle lancé hors de `static_checks` (renvois de `--test`, termes de l'export, API du moteur,
        # règles du dépôt) : son détail est l'étape en cours, de son titre « → … » à l'échec.
        starts = [i for i, line in enumerate(CAPTURED) if str(line).lstrip("\n").startswith("→")]
        if starts:
            log("\n".join(str(line) for line in CAPTURED[starts[-1]:]))
    if DEFERRED and not isinstance(err, DeferredFailed):
        log("\nSignalés plus haut, sans arrêter les contrôles :")
        log("\n".join(f"  {p}" for p in DEFERRED))
    report_warnings()
    log(f"\nÉCHEC : {err}")


if __name__ == "__main__":
    # Un signal d'arrêt, où qu'il tombe dans `main` (son `finally` passé, qui ne lance rien) : une ligne, sans
    # trace Python, et le code 128 + le numéro du signal.
    try:
        install_stop()
        main()
    except Stopped as stop:
        sys.exit(report_stop(stop))
