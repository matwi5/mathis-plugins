"""Tests du choix des tests du moteur pour une déclaration privée changée de `hooks/` (scripts/check.py,
`changed_exports`) : elle compte pour les valeurs exportées du même module qui la nomment, de proche en
proche dans ce module, face à l'arbre de travail (`--quick`) comme face à l'index (le hook).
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

HOOKS = """import { x } from "./x";

/** Ajoute un. */
export function applySkill(a: number) {
  return helper(a) + 1;
}

function helper(a: number) {
  return deep(a) * 2;
}

const deep = (a: number) => a - 1;

function ping(n: number): number {
  return n > 0 ? pong(n - 1) : 0;
}

function pong(n: number): number {
  return n > 0 ? ping(n - 1) : 1;
}

export const loop = () => ping(3);

function orphan() {
  return 7;
}

export async function closeRun() {
  return 4;
}
"""

OTHER = """import { applySkill } from "./mod";

export function viaOther() {
  return applySkill(1);
}
"""

README = "# Essai\n\n`applySkill` ajoute un ; helper l'aide.\n"


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True).stdout.strip()


class PrivateDeclarationTest(unittest.TestCase):
    """Un dépôt d'essai : `hooks/mod.ts` porte deux valeurs exportées qui appellent des privées (directement,
    par une autre privée, par deux privées qui s'appellent l'une l'autre), une privée qu'aucune ne nomme, et
    `hooks/other.ts` une valeur exportée qui importe `applySkill`."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.repo = Path(self.dir.name)
        git(self.repo, "init", "-q", "-b", "main")
        git(self.repo, "config", "user.name", "essai")
        git(self.repo, "config", "user.email", "essai@localhost")
        git(self.repo, "config", "commit.gpgsign", "false")
        self.plugin = self.repo / "plugins" / "essai"
        self.write("hooks/mod.ts", HOOKS)
        self.write("hooks/other.ts", OTHER)
        self.write("README.md", README)
        self.write("tests/apply.test.ts", "applySkill(1);\n")
        self.write("tests/loop.test.ts", "loop();\n")
        self.write("tests/other.test.ts", "viaOther();\n")
        self.write("tests/close.test.ts", "closeRun();\n")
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

    def edit(self, old, new):
        path = self.plugin / "hooks" / "mod.ts"
        text = path.read_text(encoding="utf-8")
        self.assertIn(old, text)
        path.write_text(text.replace(old, new), encoding="utf-8")

    def index_copy(self):
        tree = check.export_index()
        self.copies.append(tree)
        return tree / "plugins" / "essai"

    def test_une_privee_changee_choisit_les_tests_de_la_valeur_exportee_qui_la_nomme(self):
        self.edit("return deep(a) * 2;", "return deep(a) * 3;")
        self.assertEqual(check.named_tests(self.plugin), {"tests/apply.test.ts": ["applySkill"]})

    def test_de_proche_en_proche_une_privee_nommee_par_une_privee(self):
        self.edit("const deep = (a: number) => a - 1;", "const deep = (a: number) => a - 2;")
        self.assertEqual(check.named_tests(self.plugin), {"tests/apply.test.ts": ["applySkill"]})

    def test_le_parcours_ne_sort_pas_du_module(self):
        self.edit("const deep = (a: number) => a - 1;", "const deep = (a: number) => a - 2;")
        self.assertNotIn("tests/other.test.ts", check.named_tests(self.plugin))

    def test_deux_privees_qui_se_nomment_l_une_l_autre_ne_font_pas_boucler(self):
        self.edit("return n > 0 ? ping(n - 1) : 1;", "return n > 0 ? ping(n - 1) : 2;")
        self.assertEqual(check.named_tests(self.plugin), {"tests/loop.test.ts": ["loop"]})

    def test_une_privee_qu_aucune_valeur_exportee_ne_nomme_ne_choisit_rien(self):
        self.edit("return 7;", "return 8;")
        self.assertEqual(check.named_tests(self.plugin), {})
        self.edit("return 8;", "return 9;")
        git(self.repo, "add", ".")
        launched = []
        out = io.StringIO()
        with mock.patch.object(check, "engine_subset", lambda *a, **k: launched.append(a)), redirect_stdout(out):
            check.staged_targets(self.index_copy(), "claude")
        self.assertEqual(launched, [])
        self.assertIn("→ plugins/essai : aucun test ciblé face à l'index", out.getvalue())

    def test_la_ligne_nomme_la_valeur_exportee_atteinte(self):
        self.edit("return deep(a) * 2;", "return deep(a) * 3;")
        calls = []
        out = io.StringIO()
        with mock.patch.object(check, "static_checks", lambda plugin, every=False: []), \
                mock.patch.object(check, "typecheck", lambda plugin: None), \
                mock.patch.object(check, "node_tests", lambda plugin: None), \
                mock.patch.object(check, "single_test", lambda plugin, names: calls.append(list(names))), \
                mock.patch.object(check, "REREAD", []), redirect_stdout(out):
            check.quick_check(self.plugin)
        self.assertIn("→ tests qui nomment une fonction modifiée : apply.test.ts (applySkill)\n", out.getvalue())
        self.assertEqual(calls, [["tests/apply.test.ts"]])

    def test_le_choix_est_le_meme_face_a_l_index_et_face_a_l_arbre(self):
        self.edit("const deep = (a: number) => a - 1;", "const deep = (a: number) => a - 2;")
        self.edit("return n > 0 ? ping(n - 1) : 1;", "return n > 0 ? ping(n - 1) : 2;")
        in_tree = check.select_tests(self.plugin)
        git(self.repo, "add", ".")
        in_index = check.select_tests(self.index_copy(), cached=True)
        self.assertEqual(in_tree.named, {"tests/apply.test.ts": ["applySkill"], "tests/loop.test.ts": ["loop"]})
        self.assertEqual(in_index, in_tree)

    def test_le_releve_a_relire_porte_sur_la_privee_changee_seule(self):
        self.edit("return deep(a) * 2;", "return deep(a) * 3;")
        self.assertEqual(check.reread_list(self.plugin), ["README.md:3 : nomme helper"])


if __name__ == "__main__":
    unittest.main()
