"""Tests du choix des tests du moteur pour une aide de `tests/` changée (scripts/check.py, `imported_tests`) :
un fichier de `tests/` sans `.test.` dans son nom choisit les fichiers de test du moteur qui l'importent,
directement ou par une autre aide, face à l'arbre de travail (`--quick`) comme face à l'index (le hook).
python3 -m unittest discover -s scripts/tests."""

import io
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import check  # noqa: E402


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True).stdout.strip()


class HelperImportTest(unittest.TestCase):
    """Un dépôt d'essai : des aides de `tests/` (`monde.ts`, `horloge.ts` qui importe `monde.ts`, `a.ts` et
    `b.ts` qui s'importent l'une l'autre, `donnees.json` lue sur le disque) et des fichiers de test qui les
    importent sous chaque forme."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.repo = Path(self.dir.name)
        git(self.repo, "init", "-q", "-b", "main")
        git(self.repo, "config", "user.name", "essai")
        git(self.repo, "config", "user.email", "essai@localhost")
        git(self.repo, "config", "commit.gpgsign", "false")
        self.plugin = self.repo / "plugins" / "essai"
        self.write("hooks/mod.ts", "export const x = 1;\n")
        self.write("tests/monde.ts", "export const monde = 1;\n")
        self.write("tests/horloge.ts", 'import { monde } from "./monde.ts";\nexport const horloge = monde;\n')
        self.write("tests/a.ts", "import { b } from './b';\nexport const a = 1;\n")
        self.write("tests/b.ts", "import { a } from './a';\nexport const b = 2;\n")
        self.write("tests/donnees.json", "{}\n")
        self.write("tests/statique.test.ts", "import { monde } from './monde.ts';\nmonde;\n")
        self.write("tests/sans-extension.test.tsx", 'import { monde } from "./monde";\n')
        self.write("tests/reexport.test.ts", "export { monde } from './monde.ts';\n")
        self.write("tests/dynamique.test.ts", "const m = await import('./monde.ts');\n")
        self.write("tests/par-horloge.test.ts", "import { horloge } from './horloge.ts';\n")
        self.write("tests/par-a.test.ts", "import { a } from './a.ts';\n")
        self.write("tests/lit-donnees.test.ts", "readFileSync(new URL('./donnees.json', import.meta.url));\n")
        self.write("tests/node.test.mjs", "import { monde } from './monde.ts';\n")
        self.write("tests/autre.test.ts", "// n'importe rien\n")
        self.write("tests/sous/profond.test.ts", "import { monde } from '../monde.ts';\n")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "base")
        self.saved = (check.REPO, check.run.__defaults__)
        check.REPO = self.repo
        check.run.__defaults__ = (self.repo, None)
        self.copies = []

    def tearDown(self):
        check.REPO, check.run.__defaults__ = self.saved
        for copy in self.copies:
            shutil.rmtree(copy, ignore_errors=True)
        self.dir.cleanup()

    def write(self, rel, text):
        path = self.plugin / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def index_copy(self):
        tree = check.export_index()
        self.copies.append(tree)
        return tree / "plugins" / "essai"

    def test_une_aide_changee_choisit_les_tests_qui_l_importent_sous_chaque_forme(self):
        self.write("tests/monde.ts", "export const monde = 2;\n")
        found = check.imported_tests(self.plugin)
        for test in ("tests/statique.test.ts", "tests/sans-extension.test.tsx", "tests/reexport.test.ts",
                     "tests/dynamique.test.ts", "tests/sous/profond.test.ts"):
            self.assertEqual(found.get(test), ["tests/monde.ts"], test)

    def test_de_proche_en_proche_par_une_autre_aide(self):
        self.write("tests/monde.ts", "export const monde = 2;\n")
        self.assertEqual(check.imported_tests(self.plugin).get("tests/par-horloge.test.ts"), ["tests/monde.ts"])

    def test_deux_aides_qui_s_importent_ne_font_pas_boucler(self):
        self.write("tests/b.ts", "import { a } from './a';\nexport const b = 3;\n")
        self.assertEqual(check.imported_tests(self.plugin), {"tests/par-a.test.ts": ["tests/b.ts"]})

    def test_une_aide_retiree_choisit_les_tests_qui_l_importent_encore(self):
        (self.plugin / "tests" / "horloge.ts").unlink()
        self.assertEqual(check.imported_tests(self.plugin), {"tests/par-horloge.test.ts": ["tests/horloge.ts"]})
        git(self.repo, "add", "-A")
        self.assertEqual(check.imported_tests(self.index_copy(), cached=True),
                         {"tests/par-horloge.test.ts": ["tests/horloge.ts"]})

    def test_les_tests_node_ne_sont_pas_choisis(self):
        self.write("tests/monde.ts", "export const monde = 2;\n")
        self.assertNotIn("tests/node.test.mjs", check.imported_tests(self.plugin))

    def test_une_donnee_lue_sur_le_disque_ne_choisit_rien(self):
        self.write("tests/donnees.json", '{"a": 1}\n')
        self.assertEqual(check.imported_tests(self.plugin), {})

    def test_une_aide_non_suivie_compte_face_a_l_arbre_et_pas_face_a_l_index(self):
        self.write("tests/neuve.ts", "export const n = 1;\n")
        self.write("tests/autre.test.ts", "import { n } from './neuve.ts';\n")
        git(self.repo, "add", str(self.plugin / "tests" / "autre.test.ts"))
        self.assertEqual(check.imported_tests(self.plugin), {"tests/autre.test.ts": ["tests/neuve.ts"]})
        self.assertEqual(check.imported_tests(self.index_copy(), cached=True), {})

    def test_le_choix_est_le_meme_face_a_l_index_et_face_a_l_arbre(self):
        self.write("tests/monde.ts", "export const monde = 2;\n")
        in_tree = check.select_tests(self.plugin)
        git(self.repo, "add", ".")
        in_index = check.select_tests(self.index_copy(), cached=True)
        self.assertEqual(sorted(in_tree.imported), ["tests/dynamique.test.ts", "tests/par-horloge.test.ts",
                                                    "tests/reexport.test.ts", "tests/sans-extension.test.tsx",
                                                    "tests/sous/profond.test.ts", "tests/statique.test.ts"])
        self.assertEqual(in_index, in_tree)

    def test_la_ligne_a_part_sans_repeter_un_fichier_deja_choisi(self):
        self.write("tests/monde.ts", "export const monde = 2;\n")
        self.write("tests/statique.test.ts", "import { monde } from './monde.ts';\nmonde; // retouché\n")
        git(self.repo, "add", ".")
        launched = []
        out = io.StringIO()
        with mock.patch.object(check, "engine_subset", lambda plugin, targets, *a, **k: launched.append(targets)), \
                redirect_stdout(out):
            check.staged_targets(self.index_copy(), "claude")
        text = out.getvalue()
        self.assertIn("→ tests modifiés dans l'index : statique.test.ts\n", text)
        self.assertIn("→ tests qui importent une aide modifiée : dynamique.test.ts (monde.ts), par-horloge.test.ts (monde.ts), "
                      "reexport.test.ts (monde.ts), sans-extension.test.tsx (monde.ts), profond.test.ts (monde.ts)\n", text)
        self.assertNotIn("statique.test.ts (monde.ts)", text)
        self.assertIn("tests ciblés face à l'index : 6 fichier(s)", text)
        self.assertEqual(len(launched), 1)
        self.assertIn(Path("tests/sous/profond.test.ts"), launched[0])

    def test_quick_annonce_la_meme_ligne(self):
        self.write("tests/b.ts", "import { a } from './a';\nexport const b = 3;\n")
        calls = []
        out = io.StringIO()
        with mock.patch.object(check, "static_checks", lambda plugin, every=False: []), \
                mock.patch.object(check, "typecheck", lambda plugin: None), \
                mock.patch.object(check, "node_tests", lambda plugin: None), \
                mock.patch.object(check, "single_test", lambda plugin, names: calls.append(list(names))), \
                mock.patch.object(check, "REREAD", []), redirect_stdout(out):
            check.quick_check(self.plugin)
        self.assertIn("→ tests qui importent une aide modifiée : par-a.test.ts (b.ts)\n", out.getvalue())
        self.assertEqual(calls, [["tests/par-a.test.ts"]])


if __name__ == "__main__":
    unittest.main()
