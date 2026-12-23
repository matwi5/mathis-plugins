"""Tests des tests du moteur au hook pre-commit (scripts/check.py, `staged_code`) : hors d'une fusion, le
hook ne lance plus la suite entière d'un plugin, mais les seuls fichiers de test choisis face à l'index
(`select_tests`), par `engine_subset`, après les tests Node ; sans fichier choisi, le commit passe et le
dit ; à une fusion, rien ne change. python3 -m unittest discover -s scripts/tests."""

import io
import subprocess
import sys
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import check  # noqa: E402
from test_check_staged_regles import CODE, HOOK, USES, StagedRepo  # noqa: E402  (le dépôt d'essai du hook)

NONE = ("→ plugins/flow-board : aucun test ciblé face à l'index (la suite complète tourne à la fin du groupe ou du lot ; "
        "hors d'une mission, scripts/check.sh flow-board avant le push)")
LONG = "// une phrase de commentaire assez longue pour être épinglée par un test\n"


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True).stdout.strip()


class TargetedStagedTest(StagedRepo):
    """`tsc`, la suite du moteur et `engine_subset` sont remplacés par un relevé des appels ; les tests Node
    aussi (le plugin d'essai n'en a pas)."""

    def setUp(self):
        super().setUp()
        self.calls = []
        for name in ("typecheck", "plugin_tests", "engine_subset", "node_tests"):
            patcher = mock.patch.object(check, name, lambda *args, _n=name, **kw: self.calls.append((_n, args)))
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = mock.patch.object(check, "EXPORT_DENYLIST", self.repo / "absente.txt")
        patcher.start()
        self.addCleanup(patcher.stop)

    def ran(self):
        return [name for name, _ in self.calls]

    def subset(self):
        found = [args for name, args in self.calls if name == "engine_subset"]
        self.assertEqual(len(found), 1, self.calls)
        return found[0]

    def staged(self, merging=False):
        with redirect_stdout(io.StringIO()) as out:
            check.staged(merging)
        return out.getvalue()

    def commit(self, rel, text):
        self.write(rel, text)
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", rel)

    # --- hors fusion -----------------------------------------------------------------------------

    def test_sans_fichier_choisi_le_commit_passe_sans_suite_et_le_dit(self):
        out = self.staged_after(HOOK, CODE.replace("Parcours", "Mission"))
        self.assertNotIn("plugin_tests", self.ran())
        self.assertNotIn("engine_subset", self.ran())
        self.assertIn(NONE + "\n", out)
        self.assertNotIn("tests ciblés face à l'index :", out)

    def test_un_fichier_de_test_indexe_tourne_seul_apres_les_tests_node(self):
        self.stage("plugins/flow-board/tests/a.test.ts", "// un test\n")
        out = self.staged_after(HOOK, CODE.replace("Parcours", "Mission"))
        self.assertNotIn("plugin_tests", self.ran())
        self.assertEqual([n for n in self.ran() if n in ("node_tests", "engine_subset")], ["node_tests", "engine_subset"])
        plugin, targets = self.subset()[:2]
        self.assertEqual(targets, {Path("tests/a.test.ts")})
        self.assertNotEqual(plugin, check.PLUGINS / "flow-board")
        self.assertIn("→ plugins/flow-board : tests ciblés face à l'index : 1 fichier(s)\n"
                      "→ tests modifiés dans l'index : a.test.ts\n", out)
        self.assertNotIn("aucun test ciblé", out)

    def test_plusieurs_fichiers_choisis_pour_des_raisons_differentes_sont_annonces_par_raison(self):
        self.commit("plugins/flow-board/tests/titre.test.ts", "titre(run);\n")
        self.commit("plugins/flow-board/tests/autre.test.ts", "titre(run); // aussi\n")
        self.commit(HOOK, LONG + CODE)
        self.commit("plugins/flow-board/tests/epingle.test.ts", LONG)
        self.stage("plugins/flow-board/tests/a.test.ts", "// un test\n")
        out = self.staged_after(HOOK, CODE.replace("Parcours", "Mission"))
        self.assertEqual(self.subset()[1], {Path("tests/a.test.ts"), Path("tests/autre.test.ts"),
                                            Path("tests/epingle.test.ts"), Path("tests/titre.test.ts")})
        self.assertIn("→ plugins/flow-board : tests ciblés face à l'index : 4 fichier(s)\n"
                      "→ tests modifiés dans l'index : a.test.ts\n"
                      "→ tests qui nomment une fonction modifiée : autre.test.ts (titre), titre.test.ts (titre)\n"
                      "→ tests qui épinglent un texte retiré : epingle.test.ts (« ",
                      out)

    def test_un_changement_reste_dans_l_arbre_ne_choisit_rien(self):
        self.commit("plugins/flow-board/tests/titre.test.ts", "titre(run);\n")
        # L'arbre porte un test neuf, un test retouché et un changement de `titre` ; l'index, un module sans export.
        self.write("plugins/flow-board/tests/a.test.ts", "// pas indexé\n")
        self.write("plugins/flow-board/tests/titre.test.ts", "titre(run); // retouché\n")
        self.stage(USES, "import { titre } from './model'\nconst vue = titre\n")
        self.write(HOOK, CODE.replace("Parcours", "Mission"))
        out = self.staged()
        self.assertNotIn("engine_subset", self.ran())
        self.assertNotIn("plugin_tests", self.ran())
        self.assertIn(NONE, out)

    def test_le_chemin_commentaires_seuls_garde_sa_ligne_et_son_choix(self):
        self.commit(HOOK, LONG + CODE)
        self.commit("plugins/flow-board/tests/epingle.test.ts", LONG)
        out = self.staged_after(HOOK, "// une autre phrase\n" + CODE)
        self.assertNotIn("plugin_tests", self.ran())
        self.assertEqual(self.subset()[1], {Path("tests/epingle.test.ts")})
        self.assertIn("commentaires seuls dans hooks/, suite du plugin sautée ; tests qui épinglent un texte retiré", out)
        self.assertNotIn("tests ciblés face à l'index", out)

    def test_l_empreinte_d_un_passage_vert_saute_toujours_les_controles(self):
        self.stage("plugins/flow-board/tests/a.test.ts", "// un test\n")
        with mock.patch.object(check, "passed_already", lambda plugin: True):
            out = self.staged_after(HOOK, CODE.replace("Parcours", "Mission"))
        self.assertEqual(self.ran(), [])
        self.assertIn("identique au dernier check.sh vert", out)

    # --- à une fusion ----------------------------------------------------------------------------

    def test_a_une_fusion_sans_empreinte_la_suite_entiere_tourne(self):
        self.stage("plugins/flow-board/tests/a.test.ts", "// un test\n")
        self.stage(HOOK, CODE.replace("Parcours", "Mission"))
        out = self.staged(merging=True)
        self.assertIn("plugin_tests", self.ran())
        self.assertNotIn("engine_subset", self.ran())
        self.assertNotIn("tests ciblés face à l'index", out)

    def test_a_une_fusion_le_chemin_commentaires_seuls_reste(self):
        self.commit(HOOK, LONG + CODE)
        self.commit("plugins/flow-board/tests/epingle.test.ts", LONG)
        self.stage(HOOK, "// une autre phrase\n" + CODE)
        out = self.staged(merging=True)
        self.assertNotIn("plugin_tests", self.ran())
        self.assertEqual(self.subset()[1], {Path("tests/epingle.test.ts")})
        self.assertIn("commentaires seuls dans hooks/, suite du plugin sautée", out)

    def test_a_une_fusion_l_empreinte_saute_la_suite(self):
        self.stage(HOOK, CODE.replace("Parcours", "Mission"))
        with mock.patch.object(check, "passed_already", lambda plugin: True):
            self.staged(merging=True)
        self.assertNotIn("plugin_tests", self.ran())

    def staged_after(self, rel, text):
        self.stage(rel, text)
        return self.staged()


class BothStoragesStagedTest(StagedRepo):
    """Un fichier choisi marqué « Stockage : les deux modes » tourne dans les deux modes : `engine_subset` pour de
    bon, ses `claude plugin test` remplacés par un relevé de leurs titres."""

    def setUp(self):
        super().setUp()
        self.titles = []
        for name, value in (("typecheck", lambda plugin: None), ("node_tests", lambda plugin: None),
                            ("plugin_tests", lambda *a: self.titles.append("plugin_tests")),
                            ("step", lambda title, *a, **k: self.titles.append(title)),
                            ("EXPORT_DENYLIST", self.repo / "absente.txt")):
            patcher = mock.patch.object(check, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_un_fichier_choisi_marque_des_deux_modes_tourne_dans_les_deux(self):
        self.stage("plugins/flow-board/tests/deux.test.ts", f"// {check.BOTH_STORAGES}\n")
        self.stage("plugins/flow-board/tests/un.test.ts", "// un seul mode\n")
        self.stage(HOOK, CODE.replace("Parcours", "Mission"))
        with redirect_stdout(io.StringIO()):
            check.staged()
        tests = [t for t in self.titles if "plugin test" in t or t == "plugin_tests"]
        self.assertEqual(len(tests), 2, tests)
        self.assertIn("plugins/flow-board/tests/deux.test.ts plugins/flow-board/tests/un.test.ts (terminal, stockage fichier)", tests[0])
        self.assertIn("plugins/flow-board/tests/deux.test.ts (terminal, stockage $.store)", tests[1])


class QuickEndTest(unittest.TestCase):
    """La phrase de fin de `--quick` dit quand tourne la suite complète, que le commit ne relance plus."""

    def test_la_phrase_de_fin_dit_quand_tourne_la_suite_complete(self):
        out = io.StringIO()
        with mock.patch.object(check, "quick_check", lambda plugin: None), mock.patch.object(check, "check_repo_rules"), \
                mock.patch.object(check, "repo_rules_problems", return_value=[]), mock.patch.object(check, "WARNINGS", []), \
                mock.patch.object(check, "DEFERRED", []), mock.patch.object(check, "REREAD", []), \
                mock.patch.object(sys, "argv", ["check.py", "--quick", "flow-board", "agents"]), redirect_stdout(out):
            check.main()
        self.assertIn("\nPré-contrôle passé ; la suite complète (scripts/check.sh flow-board agents) tourne à la fin du groupe "
                      "ou du lot, ou avant le push hors d'une mission, pas avant chaque commit.\n", out.getvalue())


if __name__ == "__main__":
    unittest.main()
