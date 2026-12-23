"""Tests du choix des fichiers de test du moteur lu face à l'index (scripts/check.py, `select_tests` avec
`cached`) : le même code que le pré-contrôle rapide, lu sur la copie de l'index du hook, ne voit que ce
qui est indexé. python3 -m unittest discover -s scripts/tests."""

import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import check  # noqa: E402

HOOKS = """export function applySkill(a: number) {
  return a + 1;
}

export const PHRASE = "Le groupe attend sa revue avant de partir chez le manager.";

export async function closeRun() {
  return 4;
}
"""


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True).stdout.strip()


class SelectionTest(unittest.TestCase):
    """Un dépôt d'essai : un plugin dont `hooks/mod.ts` porte trois valeurs exportées, et des fichiers de
    test qui en nomment une, ou qui épinglent la phrase de `PHRASE`."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.repo = Path(self.dir.name)
        git(self.repo, "init", "-q", "-b", "main")
        git(self.repo, "config", "user.name", "essai")
        git(self.repo, "config", "user.email", "essai@localhost")
        git(self.repo, "config", "commit.gpgsign", "false")
        self.plugin = self.repo / "plugins" / "essai"
        self.write("hooks/mod.ts", HOOKS)
        self.write("tests/apply.test.ts", "applySkill(1);\n")
        self.write("tests/close.test.ts", "closeRun();\n")
        self.write("tests/phrase.test.ts", 'expect(text).toContain("Le groupe attend sa revue avant de partir");\n')
        self.write("tests/autre.test.ts", "// rien\n")
        self.write("tests/lit-source.test.mjs", "applySkill\n")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "base")
        # Les commandes git de check.py tournent dans REPO, valeur par défaut de `run` : le dépôt d'essai la remplace.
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

    def edit(self, old, new):
        path = self.plugin / "hooks" / "mod.ts"
        path.write_text(path.read_text(encoding="utf-8").replace(old, new), encoding="utf-8")

    def index_copy(self):
        """Le plugin dans une copie de l'index, comme le hook la pose (`export_index`)."""
        tree = check.export_index()
        self.copies.append(tree)
        return tree / "plugins" / "essai"

    def from_index(self):
        return as_reasons(check.select_tests(self.index_copy(), cached=True))

    def from_tree(self):
        return as_reasons(check.select_tests(self.plugin))

    # --- chaque raison, face à l'index ---------------------------------------------------------

    def test_un_fichier_de_test_indexe_est_choisi_face_a_l_index(self):
        self.write("tests/close.test.ts", "closeRun(); closeRun();\n")
        git(self.repo, "add", ".")
        self.assertEqual(self.from_index(), {"tests/close.test.ts": "changé"})

    def test_une_valeur_exportee_changee_et_indexee_choisit_les_tests_qui_la_nomment(self):
        self.edit("return a + 1;", "return a + 2;")
        git(self.repo, "add", ".")
        self.assertEqual(self.from_index(), {"tests/apply.test.ts": "nomme applySkill"})

    def test_un_texte_retire_et_indexe_choisit_les_tests_qui_l_epinglent(self):
        self.edit("Le groupe attend sa revue avant de partir chez le manager.", "Le groupe part.")
        git(self.repo, "add", ".")
        self.assertEqual(self.from_index(), {"tests/phrase.test.ts": "épingle"})

    # --- ce qui reste hors de l'index ne compte pas --------------------------------------------

    def test_un_changement_de_l_arbre_hors_de_l_index_ne_choisit_rien_face_a_l_index(self):
        self.edit("return a + 1;", "return a + 2;")
        self.write("tests/close.test.ts", "closeRun(); closeRun();\n")
        self.edit("Le groupe attend sa revue avant de partir chez le manager.", "Le groupe part.")
        self.assertEqual(self.from_index(), {})
        # L'arbre de travail, lui, les voit tous.
        self.assertEqual(self.from_tree(), {"tests/apply.test.ts": "nomme applySkill", "tests/close.test.ts": "changé",
                                            "tests/phrase.test.ts": "épingle"})

    def test_un_fichier_non_suivi_ne_choisit_rien_face_a_l_index(self):
        self.write("tests/neuf.test.ts", "applySkill();\n")
        self.write("hooks/neuf.ts", "export function closeRun() {}\n")
        self.assertEqual(self.from_index(), {})
        self.assertEqual(self.from_tree(), {"tests/close.test.ts": "nomme closeRun", "tests/neuf.test.ts": "changé"})

    def test_un_module_de_hooks_neuf_et_indexe_compte_toutes_ses_valeurs_exportees(self):
        self.write("hooks/neuf.ts", "export function closeRun() {}\n")
        git(self.repo, "add", ".")
        self.assertEqual(self.from_index(), {"tests/close.test.ts": "nomme closeRun"})

    def test_un_fichier_de_test_indexe_puis_retouche_est_lu_dans_sa_version_indexee(self):
        self.edit("return 4;", "return 8;")
        # Indexé, autre.test.ts nomme closeRun ; retouché dans l'arbre, il ne le nomme plus.
        self.write("tests/autre.test.ts", "closeRun();\n")
        git(self.repo, "add", ".")
        self.write("tests/autre.test.ts", "// plus rien\n")
        self.assertEqual(check.select_tests(self.index_copy(), cached=True).touched, ["tests/autre.test.ts"])
        self.assertEqual(check.named_tests(self.index_copy(), cached=True),
                         {"tests/autre.test.ts": ["closeRun"], "tests/close.test.ts": ["closeRun"]})
        self.assertEqual(check.named_tests(self.plugin), {"tests/close.test.ts": ["closeRun"]})

    # --- les deux lectures choisissent les mêmes fichiers --------------------------------------

    def test_un_meme_changement_choisit_les_memes_fichiers_indexe_ou_laisse_dans_l_arbre(self):
        cases = {
            "changé": lambda: self.write("tests/close.test.ts", "closeRun(); closeRun();\n"),
            "nomme": lambda: self.edit("return a + 1;", "return a + 2;"),
            "épingle": lambda: self.edit("Le groupe attend sa revue avant de partir chez le manager.", "Le groupe part."),
        }
        for reason, change in cases.items():
            with self.subTest(raison=reason):
                git(self.repo, "reset", "-q", "--hard", "HEAD")
                change()
                in_tree = self.from_tree()
                git(self.repo, "add", ".")
                in_index = self.from_index()
                self.assertTrue(in_tree)
                self.assertEqual(in_index, in_tree)

    def test_un_fichier_choisi_l_est_pour_une_seule_raison_la_premiere(self):
        self.edit("return a + 1;", "return a + 2;")
        self.write("tests/apply.test.ts", "applySkill(2);\n")
        git(self.repo, "add", ".")
        self.assertEqual(self.from_index(), {"tests/apply.test.ts": "changé"})

    def test_un_nom_accentue_se_lit_comme_un_chemin_du_plugin(self):
        # Sans `core.quotePath=false`, git le rendait entre guillemets et en octal : le hook s'arrêtait.
        self.write("tests/réglages.test.ts", "applySkill();\n")
        self.write("tests/données.ts", "export const d = 1;\n")
        self.write("tests/autre.test.ts", "import { d } from './données.ts';\n")
        self.write("hooks/état.ts", "export function closeRun() {}\n")
        self.assertEqual(self.from_tree(), {"tests/autre.test.ts": "changé", "tests/close.test.ts": "nomme closeRun",
                                            "tests/réglages.test.ts": "changé"})
        git(self.repo, "add", ".")
        self.assertEqual(self.from_index(), self.from_tree())
        self.assertEqual(check.imported_tests(self.index_copy(), cached=True), {"tests/autre.test.ts": ["tests/données.ts"]})

    def test_un_module_js_de_hooks_choisit_les_tests_qui_nomment_ses_valeurs(self):
        self.write("hooks/palettes.js", "export const PARIS = 1;\n")
        self.write("tests/decors.test.tsx", "import { PARIS } from '../hooks/palettes.js';\n")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "palettes")
        self.write("hooks/palettes.js", "export const PARIS = 2;\n")
        git(self.repo, "add", ".")
        self.assertEqual(self.from_index(), {"tests/decors.test.tsx": "nomme PARIS"})
        self.assertEqual(self.from_tree(), self.from_index())

    def test_les_tests_node_ne_sont_pas_choisis(self):
        self.write("tests/lit-source.test.mjs", "applySkill\nclose\n")
        git(self.repo, "add", ".")
        self.assertEqual(self.from_index(), {})


def as_reasons(selection):
    """La sélection en {fichier : raison}, une raison par fichier : « changé », « nomme <noms> », « épingle »."""
    found = {t: "changé" for t in selection.touched}
    found.update({t: "nomme " + ", ".join(names) for t, names in selection.named.items()})
    found.update({t: "épingle" for t in selection.pinned})
    return found


if __name__ == "__main__":
    unittest.main()
