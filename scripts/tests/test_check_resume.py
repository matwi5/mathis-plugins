"""Tests de `check.sh --resume` (scripts/check.py, `main`, `log`, `report_failure`) : les mêmes contrôles, mais
seulement le verdict, la ligne « ÉCHEC : … » (tests en échec et journal gardé compris), les avertissements et
le relevé « à relire avant commit » ; le code de sortie inchangé : python3 -m unittest discover -s scripts/tests."""

import io
import sys
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import check  # noqa: E402


def fake_test(fail):
    """Un `single_test` qui imprime ses étapes comme le vrai, pose un avertissement et un relevé, et échoue au
    besoin avec le message que fabrique `step` (tests en échec, journal gardé)."""
    def run(*args, **kwargs):
        check.log("→ tests du moteur")
        check.log("  (fail) un test > rend la carte")
        check.log("  sortie entière : /tmp/check-tests.log")
        check.warn("hooks/model.ts : 1 000 000 octets, à 48 576 du plafond")
        check.REREAD.append(("essai", "  hooks/model.ts : lireRegistre (commentaire de tête)"))
        if fail:
            check.STEP_FAILED = True  # comme `step`, dont ce faux imite l'échec
            raise check.Failed("tests du moteur : échec (code 1) ; tests en échec : (fail) un test > rend la carte"
                               "\nsortie entière : /tmp/check-tests.log")
    return run


class ResumeTest(unittest.TestCase):
    def launch(self, *argv, fail):
        out = io.StringIO()
        code = 0
        with mock.patch.object(check, "WARNINGS", []), mock.patch.object(check, "DEFERRED", []), \
                mock.patch.object(check, "REREAD", []), mock.patch.object(check, "RESUME", False), \
                mock.patch.object(check, "FINAL", False), mock.patch.object(check, "STEP_FAILED", False), \
                mock.patch.object(check, "CAPTURED", []), mock.patch.object(check, "FAILED_DETAILS", []), \
                mock.patch.object(check, "single_test", fake_test(fail)), \
                mock.patch.object(check, "target", lambda name: name), \
                mock.patch.object(sys, "argv", ["check.py", *argv]), redirect_stdout(out):
            try:
                check.main()
            except SystemExit as exit_:
                code = exit_.code
        return code, out.getvalue()

    def test_sur_un_echec_seules_les_lignes_de_fin_restent_et_le_code_est_le_meme(self):
        code, text = self.launch("--resume", "--test", "a.test.ts", "flow-board", fail=True)
        full_code, full = self.launch("--test", "a.test.ts", "flow-board", fail=True)
        self.assertEqual(code, 1)
        self.assertEqual(full_code, 1)
        self.assertNotIn("→ tests du moteur", text)
        self.assertNotIn("  (fail) un test", text)
        self.assertIn("ÉCHEC : tests du moteur : échec (code 1) ; tests en échec : (fail) un test > rend la carte", text)
        self.assertIn("\nsortie entière : /tmp/check-tests.log", text)
        self.assertIn("AVERTISSEMENT : hooks/model.ts", text)
        self.assertIn("→ à relire avant commit", text)
        self.assertIn("lireRegistre", text)
        # Sans --resume, tout est là, et la fin est la même.
        self.assertIn("→ tests du moteur", full)
        self.assertTrue(full.endswith(text.lstrip("\n")), (full, text))

    def test_sur_un_succes_seuls_le_verdict_les_avertissements_et_le_releve_restent(self):
        code, text = self.launch("--resume", "--test", "a.test.ts", "flow-board", fail=False)
        self.assertEqual(code, 0)
        self.assertNotIn("→ tests du moteur", text)
        self.assertIn("Le test est passé.", text)
        self.assertIn("AVERTISSEMENT : hooks/model.ts", text)
        self.assertIn("→ à relire avant commit", text)
        self.assertEqual([line for line in text.splitlines() if line.strip()][0], "Le test est passé.")

    def test_un_plugin_inconnu_donne_son_echec_sous_resume(self):
        code, text = self.launch("--resume", "inconnu", fail=False)
        self.assertEqual(code, 1)
        self.assertIn("ÉCHEC : plugin inconnu : inconnu", text)


class ResumeOtherCheckTest(unittest.TestCase):
    """Un contrôle lancé hors de `static_checks` (les renvois de `--test`, les termes de l'export) garde son détail
    sous `--resume` ; l'extrait d'une commande en échec (`step`) ne se réimprime pas : la ligne « ÉCHEC : … » porte
    ses tests et son journal."""

    def launch(self, fake):
        out = io.StringIO()
        with mock.patch.object(check, "WARNINGS", []), mock.patch.object(check, "DEFERRED", []), \
                mock.patch.object(check, "REREAD", []), mock.patch.object(check, "RESUME", False), \
                mock.patch.object(check, "FINAL", False), mock.patch.object(check, "CAPTURED", []), \
                mock.patch.object(check, "FAILED_DETAILS", []), mock.patch.object(check, "STEP_FAILED", False), \
                mock.patch.object(check, "single_test", fake), mock.patch.object(check, "target", lambda name: name), \
                mock.patch.object(sys, "argv", ["check.py", "--resume", "--test", "x.test.ts", "flow-board"]), \
                redirect_stdout(out):
            with self.assertRaises(SystemExit):
                check.main()
        return out.getvalue()

    def test_les_renvois_de_test_gardent_leurs_lignes(self):
        def fake(*args, **kwargs):
            check.log("→ invisibles")
            check.log("  ok")
            check.log("→ renvois aux tickets et aux dossiers de travail")
            check.log("  flow-board/tests/x.test.ts:12 : travail/sujet/spec.md")
            raise check.Failed("flow-board : 1 renvoi(s) aux tickets ou aux dossiers de travail")
        text = self.launch(fake)
        self.assertIn("flow-board/tests/x.test.ts:12", text)
        self.assertNotIn("→ invisibles", text)

    def test_l_extrait_d_une_commande_en_echec_ne_revient_pas(self):
        def fake(*args, **kwargs):
            with mock.patch.object(check, "run", lambda *a, **k: (1, "(fail) un test > rend la carte\nlong détail")), \
                    mock.patch.object(check, "keep_log", lambda title, out: "/tmp/check-x.log"):
                check.step("tests du moteur", ["claude"], 60)
        text = self.launch(fake)
        self.assertIn("ÉCHEC : tests du moteur : échec (code 1)", text)
        self.assertIn("sortie entière : /tmp/check-x.log", text)
        self.assertNotIn("long détail", text)


from test_check_verdict_unique import StaticPlugin  # noqa: E402


class ResumeStaticTest(StaticPlugin):
    """Sous `--resume`, le détail d'un contrôle statique en échec (ses lignes `fichier:ligne`) et celui de l'arbre
    « Architecture » restent : sans eux, la ligne « ÉCHEC : … » ne dirait pas où corriger."""

    def quick(self):
        out = io.StringIO()
        heavy = mock.Mock()
        with mock.patch.object(check, "PLUGINS", self.dir / "plugins"), mock.patch.object(check, "WARNINGS", []), \
                mock.patch.object(check, "DEFERRED", []), mock.patch.object(check, "REREAD", []), \
                mock.patch.object(check, "RESUME", False), mock.patch.object(check, "FINAL", False), \
                mock.patch.object(check, "CAPTURED", []), mock.patch.object(check, "FAILED_DETAILS", []), \
                mock.patch.object(check, "typecheck", heavy), mock.patch.object(check, "node_tests", heavy), \
                mock.patch.object(check, "single_test", heavy), mock.patch.object(check, "engine_subset", heavy), \
                mock.patch.object(check, "touched_tests", lambda plugin: []), \
                mock.patch.object(check, "named_tests", lambda plugin: {}), \
                mock.patch.object(check, "reread_list", lambda plugin: ""), \
                mock.patch.object(sys, "argv", ["check.py", "--resume", "--quick", "essai"]), redirect_stdout(out):
            with self.assertRaises(SystemExit) as exit_:
                check.main()
        return exit_.exception.code, out.getvalue()

    def test_le_detail_d_un_controle_statique_en_echec_reste(self):
        self.two_defects()
        code, text = self.quick()
        self.assertEqual(code, 1)
        self.assertIn("essai/hooks/model.ts:2", text)
        self.assertIn("travail/sujet", text)
        self.assertIn("ÉCHEC : ", text)
        # Le reste de la sortie (les contrôles passés) n'y est pas.
        self.assertNotIn("forme du CHANGELOG", text)

    def test_le_detail_de_l_arbre_architecture_reste(self):
        self.write("tests/b.test.ts", "// b\n")
        code, text = self.quick()
        self.assertEqual(code, 1)
        self.assertIn("tests/b.test.ts", text)
        self.assertIn("ÉCHEC : 1 défaut(s) de l'arbre « Architecture »", text)


if __name__ == "__main__":
    unittest.main()
