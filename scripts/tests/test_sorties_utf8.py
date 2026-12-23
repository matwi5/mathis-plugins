"""Tests des flux des scripts sur un poste dont la locale est cp1252 (Windows sans mode UTF-8) : ce qu'un script
écrit sur sa sortie et sur sa sortie d'erreur se lit en UTF-8, et le hook `refuse-cd.py` lit son appel en UTF-8.
Avant, la sortie d'erreur partait en cp1252 : un appelant qui la lit en UTF-8 recevait None à la place du texte
(relevé Windows du 21/12/2026 : « argument of type 'NoneType' is not iterable »).
python3 -m unittest discover -s scripts/tests.

`PYTHONIOENCODING=cp1252:surrogateescape` donne sur tout système les flux qu'a Python sous Windows (l'entrée et la
sortie y sont en `surrogateescape`, la sortie d'erreur toujours en `backslashreplace`) ; `PYTHONUTF8=0` éteint le mode
UTF-8 que le poste aurait allumé."""

import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent.parent
ROOT = SCRIPTS.parent


def run(script, *args, **kw):
    """Le script lancé avec des flux en cp1252 ; sorties en octets."""
    env = {**os.environ, "PYTHONIOENCODING": "cp1252:surrogateescape", "PYTHONUTF8": "0", **kw.pop("env", {})}
    return subprocess.run([sys.executable, str(SCRIPTS / script), *args], capture_output=True, cwd=kw.pop("cwd", ROOT),
                          env=env, timeout=60, **kw)


class Utf8StreamsTest(unittest.TestCase):
    def test_la_sortie_d_erreur_se_lit_en_utf8(self):
        cases = {
            "accords.py": (["vague=groupe", "--", "x"], "ÉCHEC : fichier introuvable"),
            "deplace.py": (["a", "b", "c"], "deux modules du même dossier hooks/"),
            "show.py": (["README.md", "« motif » sans égal"], "motif absent : « « motif » sans égal »"),
            # Un refus d'avant la recherche de tmux (Windows n'en a pas) et d'avant tout lancement : des
            # réglages bien formés ouvriraient ici une vraie session.
            "sonde.py": (["--reglages", "{"], "ÉCHEC : --reglages"),
            "tickets.py": ([], "rend tous les résultats"),
        }
        for script, (args, expected) in cases.items():
            with self.subTest(script=script):
                self.assertIn(expected, run(script, *args).stderr.decode("utf-8"))

    def test_la_sortie_d_epingles_se_lit_en_utf8(self):
        out = run("epingles.py", "une phrase " + "que rien n'épingle " * 3)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertIn("aucun test n'épingle cette phrase", out.stdout.decode("utf-8"))

    def test_chaque_script_lance_a_la_main_met_ses_deux_sorties_en_utf8(self):
        # `mesure-depart.py` ne se lance pas sous Windows (tmux).
        missing = []
        for path in sorted([*SCRIPTS.glob("*.py"), *(SCRIPTS / "hooks").glob("*.py")]):
            text = path.read_text(encoding="utf-8")
            if '__name__ == "__main__"' not in text or path.name == "mesure-depart.py":
                continue
            for stream in ("stdout", "stderr"):
                if not re.search(rf'sys\.{stream}\.reconfigure\(encoding="utf-8"|for stream in \(.*sys\.{stream}\b', text):
                    missing.append(f"{path.name} : {stream}")
        self.assertEqual(missing, [])


class HookStreamsTest(unittest.TestCase):
    """`refuse-cd.py` : Claude Code lui passe un JSON en UTF-8 et lit sa réponse et son refus en UTF-8."""

    def hook(self, command):
        with tempfile.TemporaryDirectory() as d:
            root = os.path.realpath(d)
            payload = json.dumps({"tool_name": "Bash", "tool_input": {"command": command}, "cwd": root}, ensure_ascii=False)
            return run("hooks/refuse-cd.py", input=payload.encode("utf-8"),
                       env={"CLAUDE_PROJECT_DIR": root, "SHELL": "/bin/zsh"})

    def test_le_refus_se_lit_en_utf8(self):
        out = self.hook("cat")
        self.assertEqual(out.returncode, 2, out.stderr)
        self.assertIn("Refusé", out.stderr.decode("utf-8"))

    def test_une_commande_accentuee_reecrite_garde_ses_accents(self):
        out = self.hook("grep -rln 'été' --include=*.md .")
        self.assertEqual(out.returncode, 0, out.stderr)
        answer = json.loads(out.stdout.decode("utf-8"))["hookSpecificOutput"]
        self.assertEqual(answer["updatedInput"]["command"], "grep -rln 'été' --include='*.md' .")


if __name__ == "__main__":
    unittest.main()
