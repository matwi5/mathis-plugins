# Pièges de Windows

À lire sous Windows seulement, avant d'écrire un script ou une commande : sur Mac et Linux, rien de ce fichier ne s'applique. Chaque piège dit ce qu'on voit, pourquoi, et la parade ; chaque cause et chaque parade renvoie à la documentation de l'outil ou à un essai dont la sortie est citée.

## 1. Un chemin Windows dans un script Python passé par heredoc

**Ce qu'on voit** : un script Python écrit dans un heredoc (`python <<'EOF' … EOF`) qui porte un chemin Windows entre guillemets donne, selon les lettres qui suivent les barres obliques inverses :

- un avertissement, et le chemin gardé tel quel : `SyntaxWarning: invalid escape sequence '\d'` pour `"C:\dossier\guide.txt"` ;
- aucun message, mais un chemin abîmé : dans `"C:\temp\new\fichier.txt"`, `\t`, `\n` et `\f` deviennent une tabulation, un saut de ligne et un saut de page : le chemin n'est plus celui qui était écrit ;
- une erreur, et rien ne tourne : `SyntaxError: (unicode error) 'unicodeescape' codec can't decode bytes in position 2-3: truncated \UXXXXXXXX escape` pour `"C:\Users\moi\notes.txt"`.

Essai (Python 3.13.16, `repr` du chemin lu ; Python lit les chaînes de la même façon sur tous les systèmes) :

```
--- 1. \d et \g (séquences inconnues)
<stdin>:1: SyntaxWarning: invalid escape sequence '\d'
'C:\\dossier\\guide.txt'
--- 2. \t, \n et \f (séquences reconnues)
'C:\temp\new\x0cichier.txt'
--- 3. \U (Users)
SyntaxError: (unicode error) 'unicodeescape' codec can't decode bytes in position 2-3: truncated \UXXXXXXXX escape
--- 4. parade : chaîne brute et barres obliques
'C:\\temp\\new\\fichier.txt' 'C:/temp/new/fichier.txt'
```

**Pourquoi** : un heredoc dont le délimiteur est entre guillemets passe son texte sans le transformer (manuel de Bash, « Here Documents » : « If any part of word is quoted, […] the lines in the here-document are not expanded », https://www.gnu.org/software/bash/manual/html_node/Redirections.html#Here-Documents) : les barres obliques inverses arrivent telles quelles à Python. Python lit alors dans une chaîne ordinaire les séquences d'échappement (https://docs.python.org/3/reference/lexical_analysis.html#escape-sequences) : `\a`, `\b`, `\f`, `\n`, `\r`, `\t`, `\v` sont des caractères de contrôle ; `\U` demande exactement huit chiffres hexadécimaux (« exactly eight digits are required for `\U` ») ; une séquence inconnue reste dans la chaîne, avec un `SyntaxWarning` depuis Python 3.12 (un `DeprecationWarning` depuis 3.6), et la documentation annonce qu'elle deviendra une erreur (« In a future Python version they will raise a SyntaxError », https://docs.python.org/3/reference/lexical_analysis.html#unrecognized-escape-sequences).

**Parade** : écrire le chemin avec des barres obliques (`"C:/Users/moi/notes.txt"`) : les API de Windows les changent en barres obliques inverses (« All forward slashes (`/`) are converted into the standard Windows separator, the back slash (`\`) », https://learn.microsoft.com/en-us/dotnet/standard/io/file-path-formats, section « Canonicalize separators » ; sauf un chemin qui commence par `\\?\`). Ou en chaîne brute, `r"C:\Users\moi\notes.txt"`, où les barres obliques inverses sont des caractères ordinaires ; une chaîne brute ne peut pas finir par une seule barre oblique inverse (« a raw literal cannot end in a single backslash », https://docs.python.org/3/reference/lexical_analysis.html#raw-string-literals).

## 2. Git Bash qui réécrit un argument

**Ce qu'on voit** : un argument qui ressemble à un chemin Unix arrive changé au programme Windows que Git Bash lance : dans l'exemple de MSYS2, `--dir=/foo` devient `--dir=C:/msys64/foo`, et `--dir=/foo:/bla` une liste séparée par `;`. Une option Windows qui commence par une barre oblique (`/x` de `cmd`, un motif `-L/texte/`) est prise pour un chemin et réécrite de même.

**Pourquoi** : Git Bash repose sur MSYS2, qui convertit en chemin Windows chaque argument qui ressemble à un chemin Unix quand il lance un programme natif (section « Automatic Unix ⟶ Windows Path Conversion », https://www.msys2.org/docs/filesystem-paths/#process-arguments). Les notes de version de Git for Windows le disent dans leurs « Known issues » : « If you specify command-line options starting with a slash, POSIX-to-Windows path conversion will kick in » (https://github.com/git-for-windows/build-extra/blob/main/ReleaseNotes.md).

**Parade**, pour la seule commande en cause :

- `MSYS_NO_PATHCONV=1 <commande>` coupe la conversion dans Git for Windows (depuis Git 2.4.4 : « The POSIX-to-Windows path mangling can now be turned off by setting the `MSYS_NO_PATHCONV` environment variable », mêmes notes de version, exemple `MSYS_NO_PATHCONV=1 cmd /c dir /x`) ;
- doubler la première barre oblique (`//x`) : « Alternatively, you can double the first slash to avoid POSIX-to-Windows path conversion » (mêmes notes, « Known issues ») ;
- `MSYS2_ARG_CONV_EXCL` exclut de la conversion les arguments qui commencent par un des préfixes donnés, séparés par `;`, ou tous avec `*` (page de MSYS2 citée plus haut).

## 3. Accents perdus dans les sorties de Python

**Ce qu'on voit** : les accents d'un texte que Python écrit dans un tube ou dans un fichier sortent abîmés (la sortie est dans la page de code ANSI de Windows, cp1252 là où le piège a été relevé, pas en UTF-8), alors que la même sortie s'affiche bien dans la console.

**Pourquoi** : sous Windows, Python écrit en UTF-8 dans la console, mais dans un tube ou un fichier avec l'encodage de la locale, la page de code ANSI (« On Windows, UTF-8 is used for the console device. Non-character devices such as disk files and pipes use the system locale encoding (i.e. the ANSI codepage) », https://docs.python.org/3/library/sys.html#sys.stdin). De même, `open()` sans `encoding` prend l'encodage de la locale tant que le mode UTF-8 est éteint (https://docs.python.org/3/library/functions.html#open).

**Parade** : la variable `PYTHONUTF8=1` allume le mode UTF-8 de Python (depuis Python 3.7, https://docs.python.org/3/using/cmdline.html#envvar-PYTHONUTF8) : les flux standard et `open()` passent en UTF-8 par défaut (https://docs.python.org/3/library/os.html#python-utf-8-mode). Elle se pose dans la clé `env` de `~/.claude/settings.json` (`"PYTHONUTF8": "1"`). Pour un fichier, `encoding="utf-8"` passé à `open()` reste le plus sûr. `PYTHONIOENCODING=utf-8` ne change que les flux standard, pas `open()` (https://docs.python.org/3/using/cmdline.html#envvar-PYTHONIOENCODING). Python 3.15 allume le mode UTF-8 par défaut (PEP 686, https://peps.python.org/pep-0686/). Un script dont d'autres lisent les sorties les met lui-même en UTF-8, la sortie d'erreur comprise (`sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")`) : un appelant Python qui la lit en UTF-8 par `subprocess.run` reçoit sinon `None` au lieu du texte, l'erreur de décodage restant dans son fil de lecture.
