"""Tests de la suite Python ciblée au hook pre-commit (scripts/check.py, `python_targets`, `python_tests`
avec une liste) : hors d'une fusion, le hook ne lance que les fichiers de test indexés et ceux du script
changé, en un seul lancement ; sans fichier choisi, le commit passe et le dit ; à une fusion, la suite
entière. python3 -m unittest discover -s scripts/tests."""

import io
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import check  # noqa: E402

GREEN = "import unittest\n\n\nclass Vert(unittest.TestCase):\n    def test_vert(self):\n        self.assertTrue(True)\n"
# Un test qui importe un fichier voisin de `scripts/tests` par son nom nu, comme `test_check_staged_node.py`.
NEIGHBOUR = ("import unittest\n\nfrom test_voisin_aide import VALEUR\n\n\n"
             "class Voisin(unittest.TestCase):\n    def test_voisin(self):\n        self.assertEqual(VALEUR, 3)\n")
NONE = ("→ suite Python : aucun test ciblé face à l'index (la suite entière tourne à la fin du groupe ou du lot ; "
        "hors d'une mission, scripts/check.sh scripts avant le push)")


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True).stdout.strip()


def write(root, rel, text):
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class PythonTargetsTest(unittest.TestCase):
    """Le choix des fichiers de la suite Python pour une copie de l'index et ses chemins indexés."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.tree = Path(self.dir.name)
        for name in ("test_check.py", "test_check_quick.py", "test_checkup.py", "test_patch.py", "test_refuse_cd.py",
                     "test_refuse_commit.py", "test_autre.py", check.TICKETS_TEST):
            write(self.tree, f"scripts/tests/{name}", GREEN)
        write(self.tree, "scripts/tests/test_refuse_commit.py", "# lance scripts/hooks/refuse-cd.py\n" + GREEN)
        write(self.tree, "scripts/tests/test_autre.py", "# x-refuse-cd.py, my_refuse-cd.py, arefuse-cd.py\n" + GREEN)

    def tearDown(self):
        self.dir.cleanup()

    def targets(self, *paths):
        return check.python_targets(self.tree, list(paths))

    def test_un_fichier_de_test_indexe_est_choisi(self):
        self.assertEqual(self.targets("scripts/tests/test_autre.py"), ["test_autre.py"])

    def test_un_script_choisit_les_tests_qui_commencent_par_son_nom(self):
        self.assertEqual(self.targets("scripts/check.py"), ["test_check.py", "test_check_quick.py", check.TICKETS_TEST, "test_checkup.py"])

    def test_un_tiret_se_lit_comme_un_souligne_et_le_texte_qui_nomme_le_fichier_compte(self):
        self.assertEqual(self.targets("scripts/hooks/refuse-cd.py"), ["test_refuse_cd.py", "test_refuse_commit.py"])

    def test_le_nom_precede_d_une_lettre_d_un_tiret_ou_d_un_souligne_ne_compte_pas(self):
        self.assertNotIn("test_autre.py", self.targets("scripts/hooks/refuse-cd.py"))

    def test_decoupage_ajoute_le_test_des_tickets(self):
        self.assertEqual(self.targets("plugins/flow-board/hooks/decoupage.ts", "scripts/patch.py"),
                         [check.TICKETS_TEST, "test_patch.py"])

    def test_un_fichier_absent_de_la_copie_sort_de_la_liste(self):
        self.assertEqual(self.targets("scripts/tests/test_retire.py"), [])
        (self.tree / "scripts" / "tests" / check.TICKETS_TEST).unlink()
        self.assertEqual(self.targets("plugins/flow-board/hooks/decoupage.ts"), [])

    def test_un_script_sans_test_a_son_nom_ne_choisit_rien(self):
        self.assertEqual(self.targets("scripts/inconnu.py", "README.md", "plugins/x/hooks/a.ts"), [])


class PythonListTest(unittest.TestCase):
    """`python_tests` avec une liste : les seuls fichiers nommés, en un lancement, dans l'environnement de la
    suite entière (un import d'un voisin par son nom nu passe)."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = Path(self.dir.name)
        write(self.root, "scripts/tests/test_voisin_aide.py", "VALEUR = 3\n")
        write(self.root, "scripts/tests/test_voisin.py", NEIGHBOUR)
        write(self.root, "scripts/tests/test_vert.py", GREEN)
        write(self.root, "scripts/tests/test_rouge.py", GREEN.replace("assertTrue(True)", "assertTrue(False)"))

    def tearDown(self):
        self.dir.cleanup()

    def test_la_liste_lance_ses_seuls_fichiers_en_un_lancement(self):
        launched = []
        original = subprocess.run

        def counted(args, *a, **k):
            launched.append(args)
            return original(args, *a, **k)
        out = io.StringIO()
        with mock.patch.object(check.subprocess, "run", counted), redirect_stdout(out):
            check.python_tests(self.root, ["test_voisin.py", "test_vert.py"])
        self.assertEqual(len(launched), 1)
        self.assertIn("Ran 2 tests", out.getvalue())

    def test_un_fichier_rouge_de_la_liste_fait_echouer_et_se_nomme(self):
        with redirect_stdout(io.StringIO()), self.assertRaises(check.Failed) as err:
            check.python_tests(self.root, ["test_rouge.py"])
        self.assertIn("test_vert (test_rouge.Vert)", str(err.exception))

    def test_un_module_casse_fait_echouer_la_liste_mais_pas_un_fichier_decouvert_seul(self):
        # La liste passe par la découverte entière (un module cassé échoue, choisi ou non) ; `only`, le cas d'une
        # fusion où `decoupage.ts` est seul déclencheur, ne découvre que son fichier, comme avant le ciblage.
        write(self.root, "scripts/tests/test_casse.py", "import module_introuvable_ici  # noqa\n")
        with redirect_stdout(io.StringIO()), self.assertRaises(check.Failed):
            check.python_tests(self.root, ["test_vert.py"])
        with redirect_stdout(io.StringIO()) as out:
            check.python_tests(self.root, only="test_vert.py")
        self.assertIn("Ran 1 test", out.getvalue())

    def test_sans_liste_la_suite_entiere(self):
        with redirect_stdout(io.StringIO()), self.assertRaises(check.Failed) as err:
            check.python_tests(self.root)
        self.assertIn("test_rouge", str(err.exception))


class StagedTargetsTest(unittest.TestCase):
    """Le hook sur un dépôt d'essai : la suite Python ciblée hors d'une fusion, entière à une fusion."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.repo = Path(self.dir.name)
        git(self.repo, "init", "-q", "-b", "main")
        git(self.repo, "config", "user.name", "essai")
        git(self.repo, "config", "user.email", "essai@localhost")
        git(self.repo, "config", "commit.gpgsign", "false")
        write(self.repo, "README.md", "# Essai\n")
        write(self.repo, "scripts/valeur.py", "VALEUR = 1\n")
        write(self.repo, "scripts/autre.py", "AUTRE = 1\n")
        write(self.repo, "scripts/tests/test_valeur.py", GREEN)
        write(self.repo, "scripts/tests/test_valeur_bis.py", GREEN)
        write(self.repo, "scripts/tests/test_tout.py", GREEN)
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "base")
        self.saved = (check.REPO, check.run.__defaults__, check.validate, check.tool)
        check.REPO = self.repo
        check.run.__defaults__ = (self.repo, None)
        check.validate = lambda *args, **kwargs: None
        check.tool = lambda name: name
        self.runs = []
        patcher = mock.patch.object(check, "python_tests", lambda root, names=None, only=None: self.runs.append(only or names))
        patcher.start()
        self.addCleanup(patcher.stop)

    def tearDown(self):
        check.REPO, check.run.__defaults__, check.validate, check.tool = self.saved
        self.dir.cleanup()

    def staged(self, merging=False):
        with redirect_stdout(io.StringIO()) as out:
            check.staged(merging)
        return out.getvalue()

    def test_zero_fichier_le_commit_passe_sans_lancement_et_le_dit(self):
        write(self.repo, "scripts/autre.py", "AUTRE = 2\n")
        git(self.repo, "add", ".")
        out = self.staged()
        self.assertEqual(self.runs, [])
        self.assertIn(NONE + "\n", out)

    def test_un_fichier(self):
        write(self.repo, "scripts/tests/test_tout.py", GREEN + "# relu\n")
        git(self.repo, "add", ".")
        out = self.staged()
        self.assertEqual(self.runs, [["test_tout.py"]])
        self.assertIn("→ suite Python : tests ciblés face à l'index : test_tout.py\n", out)

    def test_plusieurs_fichiers_en_un_lancement(self):
        write(self.repo, "scripts/valeur.py", "VALEUR = 2\n")
        git(self.repo, "add", ".")
        out = self.staged()
        self.assertEqual(self.runs, [["test_valeur.py", "test_valeur_bis.py"]])
        self.assertIn("→ suite Python : tests ciblés face à l'index : test_valeur.py, test_valeur_bis.py\n", out)

    def test_un_test_retire_par_le_commit_sort_de_la_liste(self):
        git(self.repo, "rm", "-q", "scripts/tests/test_tout.py")
        out = self.staged()
        self.assertEqual(self.runs, [])
        self.assertIn(NONE, out)

    def test_a_une_fusion_la_suite_entiere(self):
        write(self.repo, "scripts/valeur.py", "VALEUR = 2\n")
        git(self.repo, "add", ".")
        out = self.staged(merging=True)
        self.assertEqual(self.runs, [None])
        self.assertNotIn("tests ciblés", out)

    def test_a_une_fusion_decoupage_seul_garde_son_test_ou_la_suite_entiere(self):
        write(self.repo, f"scripts/tests/{check.TICKETS_TEST}", GREEN)
        write(self.repo, "plugins/flow-board/hooks/decoupage.ts", "export const register = 1\n")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "decoupage")
        write(self.repo, "plugins/flow-board/hooks/decoupage.ts", "export const register = 2\n")
        git(self.repo, "add", ".")
        with mock.patch.object(check, "staged_code"):
            self.staged(merging=True)
            git(self.repo, "rm", "-q", f"scripts/tests/{check.TICKETS_TEST}")
            self.staged(merging=True)
        # Le test des tickets découvert seul (`only`, `-p`), comme avant le ciblage ; sans lui, la suite entière.
        self.assertEqual(self.runs, [check.TICKETS_TEST, None])

    def test_l_empreinte_d_un_passage_vert_saute_le_lancement(self):
        write(self.repo, "scripts/valeur.py", "VALEUR = 2\n")
        git(self.repo, "add", ".")
        with mock.patch.object(check, "suite_passed_already", lambda: True):
            self.staged()
        self.assertEqual(self.runs, [])

    def test_un_passage_cible_vert_n_ecrit_pas_d_empreinte(self):
        write(self.repo, "scripts/valeur.py", "VALEUR = 2\n")
        git(self.repo, "add", ".")
        with mock.patch.object(check, "write_suite_marks", side_effect=AssertionError("empreinte écrite")):
            self.staged()
        self.assertEqual(len(self.runs), 1)
        path = check.suite_passed_path()
        self.assertFalse(path is not None and path.exists())


if __name__ == "__main__":
    unittest.main()
