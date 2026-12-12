"""Tests du verdict unique des contrôles statiques de `check.sh --quick` (scripts/check.py, `static_checks`,
`quick_check`, `main`) et du contrôle des renvois aux tickets que `--test` passe sur les fichiers nommés
(`single_test`) : python3 -m unittest discover -s scripts/tests."""

import io
import json
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import check  # noqa: E402

README = "# essai\n\n## Architecture\n\n```\nessai/\n├── hooks/\n│   └── model.ts   modèle\n└── tests/\n    └── a.test.ts   essai a\n```\n"
REFS = "1 renvoi(s) aux tickets ou aux dossiers de travail"
RULES = "terme(s) retiré(s) ou entorse(s) aux règles du code"


class StaticPlugin(unittest.TestCase):
    """Un plugin jetable `essai` sous un dossier `plugins/` temporaire, qui passe tous les contrôles
    statiques ; chaque test y pose ses défauts."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="test-verdict-")).resolve()
        self.plugin = self.dir / "plugins" / "essai"
        (self.plugin / "hooks").mkdir(parents=True)
        (self.plugin / "tests").mkdir()
        (self.plugin / ".claude-plugin").mkdir()
        (self.plugin / ".claude-plugin" / "plugin.json").write_text(json.dumps({"name": "essai", "version": "0.1.0"}), encoding="utf-8")
        (self.plugin / "README.md").write_text(README, encoding="utf-8")
        self.write("hooks/model.ts", "export const a = 1\n")
        self.write("tests/a.test.ts", "// a\n")

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def write(self, rel, text):
        path = self.plugin / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def two_defects(self):
        """Un renvoi à un dossier de travail (premier contrôle) et une entorse aux règles du code (plus loin)."""
        self.write("hooks/model.ts", "// voir travail/sujet/spec.md\nexport const m = Math.max(...xs)\n")


class StaticChecksEveryTest(StaticPlugin):
    def static(self, **kw):
        out = io.StringIO()
        with mock.patch.object(check, "WARNINGS", []), redirect_stdout(out):
            with self.assertRaises(check.Failed) as caught:
                check.static_checks(self.plugin, **kw)
        return str(caught.exception), out.getvalue()

    def test_tous_les_controles_tournent_et_le_verdict_nomme_chaque_echec(self):
        self.two_defects()
        message, out = self.static(every=True)
        self.assertIn(REFS, message)
        self.assertIn(RULES, message)
        self.assertIn("2 contrôles statiques en échec", message)
        self.assertEqual(message.count(" | "), 1)
        self.assertNotIn("\n", message)
        # Le détail de chacun est imprimé sous son étape, et les contrôles d'après ont tourné.
        self.assertIn("travail/sujet/", out)
        self.assertIn("Math.min/max", out)
        self.assertIn("→ forme du CHANGELOG", out)

    def test_sans_le_mode_le_premier_echec_arrete_les_controles(self):
        self.two_defects()
        message, out = self.static()
        self.assertIn(REFS, message)
        self.assertNotIn(RULES, message)
        self.assertNotIn("→ termes retirés", out)

    def test_un_seul_echec_garde_son_message_d_aujourd_hui(self):
        self.write("hooks/model.ts", "export const m = Math.max(...xs)\n")
        every, _ = self.static(every=True)
        alone, _ = self.static()
        self.assertEqual(every, alone)

    def test_l_arbre_architecture_entre_dans_le_verdict_avec_un_autre_echec(self):
        self.write("hooks/model.ts", "export const m = Math.max(...xs)\n")
        self.write("tests/b.test.ts", "// b\n")
        message, _ = self.static(every=True)
        self.assertIn(RULES, message)
        self.assertIn("arbre « Architecture »", message)

    def test_un_arbre_seul_en_defaut_est_rendu_sans_lever(self):
        self.write("tests/b.test.ts", "// b\n")
        with mock.patch.object(check, "WARNINGS", []), redirect_stdout(io.StringIO()):
            deferred = check.static_checks(self.plugin, every=True)
        self.assertEqual(len(deferred), 1)
        self.assertIn("essai/tests/b.test.ts", deferred[0])


class QuickVerdictTest(StaticPlugin):
    def test_quick_rend_une_seule_ligne_echec_sans_lancer_tsc_ni_les_tests(self):
        self.two_defects()
        out = io.StringIO()
        heavy = mock.Mock()
        with mock.patch.object(check, "PLUGINS", self.dir / "plugins"), mock.patch.object(check, "WARNINGS", []), \
                mock.patch.object(check, "DEFERRED", []), mock.patch.object(check, "REREAD", []), \
                mock.patch.object(check, "typecheck", heavy), mock.patch.object(check, "node_tests", heavy), \
                mock.patch.object(check, "single_test", heavy), \
                mock.patch.object(sys, "argv", ["check.py", "--quick", "essai"]), redirect_stdout(out):
            with self.assertRaises(SystemExit) as exit_:
                check.main()
        self.assertEqual(exit_.exception.code, 1)
        heavy.assert_not_called()
        lines = out.getvalue().splitlines()
        verdicts = [line for line in lines if line.startswith("ÉCHEC : ")]
        self.assertEqual(len(verdicts), 1, verdicts)
        self.assertIn(REFS, verdicts[0])
        self.assertIn(RULES, verdicts[0])


class TestRefsTest(StaticPlugin):
    """`--test` passe la règle des renvois aux tickets sur les fichiers nommés du plugin, avant les tests."""

    def single(self, names):
        launched = []
        out = io.StringIO()
        with mock.patch.object(check, "REPO", self.dir), mock.patch.object(check, "tool", lambda name: name), \
                mock.patch.object(check, "run", lambda *a, **k: (0, "9.9.9 (Claude Code)")), \
                mock.patch.object(check, "step", lambda title, *a, **k: launched.append(title)), \
                mock.patch.object(check, "engine_subset", lambda *a, **k: launched.append("engine")), \
                redirect_stdout(out):
            try:
                check.single_test(self.plugin, names)
            except check.Failed as err:
                return str(err), launched, out.getvalue()
        return None, launched, out.getvalue()

    def test_un_renvoi_a_travail_dans_un_fichier_nomme_refuse_avant_les_tests(self):
        self.write("tests/a.test.ts", "// la preuve : travail/sujet/issues/01.md\n")
        failure, launched, out = self.single(["tests/a.test.ts"])
        self.assertEqual(failure, f"essai : {REFS}")
        self.assertEqual(launched, [])
        self.assertIn("essai/tests/a.test.ts:1", out)

    def test_un_test_mjs_nomme_est_relu_aussi(self):
        self.write("tests/lit.test.mjs", "// le ticket 12 le demande\n")
        failure, launched, _ = self.single(["tests/lit.test.mjs"])
        self.assertEqual(failure, f"essai : {REFS}")
        self.assertEqual(launched, [])

    def test_seuls_les_fichiers_nommes_sont_relus(self):
        self.write("tests/b.test.ts", "// travail/sujet/\n")
        self.write("hooks/model.ts", "// travail/sujet/\nexport const a = 1\n")
        failure, launched, _ = self.single(["tests/a.test.ts"])
        self.assertIsNone(failure)
        self.assertEqual(launched, ["engine"])

    def test_la_sonde_n_y_est_pas_tenue(self):
        # La sonde (un module de TOOLS) n'a jamais eu la règle des renvois dans ses autres contrôles.
        self.write("tests/a.test.ts", "// la preuve : travail/sujet/issues/01.md\n")
        with mock.patch.object(check, "TOOLS", {"sonde": self.plugin}):
            failure, launched, _ = self.single(["tests/a.test.ts"])
        self.assertIsNone(failure)
        self.assertEqual(launched, ["engine"])

    def test_un_test_garde_hors_du_plugin_n_est_pas_relu(self):
        outside = self.dir / "travail" / "diag" / "tests" / "diag.test.ts"
        outside.parent.mkdir(parents=True)
        outside.write_text("// gardé dans travail/diag/tests/\n", encoding="utf-8")
        failure, launched, _ = self.single(["travail/diag/tests/diag.test.ts"])
        self.assertIsNone(failure)
        self.assertEqual(launched, ["engine"])


if __name__ == "__main__":
    unittest.main()
