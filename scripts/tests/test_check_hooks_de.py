"""Tests de `check.sh --test <fichiers> --hooks-de <dossier> <plugin>` (scripts/check.py, `single_test`,
`hooks_dir`) : les tests du plugin tournent contre un `hooks/` pris dans un dossier de travail, sous la
racine du dépôt ou sous `CLAUDE_JOB_DIR`, dans la copie temporaire de `--test`, sans rien écrire dans
l'arbre, l'index ni le dossier donné ; les formes refusées le sont avant toute copie et tout lancement.
python3 -m unittest discover -s scripts/tests."""

import io
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import types
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import check  # noqa: E402
from test_check_contre import RefRepo, git  # noqa: E402  (le dépôt jetable de --contre)


class HooksDirTest(RefRepo):
    def setUp(self):
        super().setUp()
        self.job = Path(tempfile.mkdtemp(prefix="test-hooks-de-job-")).resolve()
        self.addCleanup(shutil.rmtree, self.job, True)
        self.sonde = self.dir_with(self.repo / "travail" / "sonde" / "hooks",
                                   {"model.ts": "sonde\n", "sous/aide.ts": "aide sonde\n"})

    def dir_with(self, root, files):
        for rel, text in files.items():
            path = root / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        return root

    def listing(self, root):
        """Le contenu d'un dossier (fichiers, liens, textes), pour prouver que rien n'y a été écrit."""
        return sorted((p.relative_to(root).as_posix(), p.is_symlink(), p.read_bytes() if p.is_file() and not p.is_symlink() else None)
                      for p in root.rglob("*"))

    def hooks_run(self, names, folder, job=None):
        """`single_test` avec `--hooks-de` et `claude` simulé : rend (échec ou None, ce que chaque
        `claude plugin test` a vu de sa copie)."""
        seen = []
        real_run = check.run

        def fake_run(args, timeout, cwd=None, env=None, **kw):
            if args[0] == "claude":
                return 0, "9.9.9 (Claude Code)"
            return real_run(args, timeout, cwd=cwd or self.repo, env=env)

        def fake_step(title, argv, *_, **__):
            if argv[0] != "claude":
                seen.append((title, None))
                return
            copy = Path(argv[-1])
            seen.append((title, {p.relative_to(copy).as_posix(): p.read_text(encoding="utf-8")
                                 for p in copy.rglob("*") if p.is_file()}))
        env = {"CLAUDE_JOB_DIR": str(job if job is not None else self.job)}
        real_copy = check.plugin_copy
        self.copies = []

        def spy_copy(*args, **kw):
            self.copies.append(args[1])
            return real_copy(*args, **kw)
        with mock.patch.object(check, "run", fake_run), mock.patch.object(check, "step", fake_step), \
                mock.patch.object(check, "plugin_copy", spy_copy), \
                mock.patch.dict(os.environ, env), redirect_stdout(io.StringIO()):
            try:
                check.single_test(self.plugin, names, None, str(folder))
            except check.Failed as err:
                return str(err), seen
        return None, seen

    def refused(self, folder, why, names=("tests/essai.test.ts",), job=None):
        before = self.state()
        failure, seen = self.hooks_run(list(names), folder, job)
        self.assertIsNotNone(failure, "refus attendu")
        self.assertIn("--hooks-de", failure)
        self.assertIn(why, failure)
        self.assertEqual(seen, [], "aucun test lancé")
        self.assertEqual(self.copies, [], "aucune copie du plugin")
        self.assertEqual(self.state(), before)

    def test_un_dossier_sous_le_depot_remplace_hooks_dans_la_copie(self):
        before, given = self.state(), self.listing(self.sonde)
        failure, [(title, files)] = self.hooks_run(["tests/essai.test.ts"], self.sonde)
        self.assertIsNone(failure)
        self.assertIn("hooks de travail/sonde/hooks", title)
        hooks = {k: v for k, v in files.items() if k.startswith("hooks/")}
        self.assertEqual(hooks, {"hooks/model.ts": "sonde\n", "hooks/sous/aide.ts": "aide sonde\n"})
        self.assertEqual(files["tests/essai.test.ts"], "test de l'arbre\n")
        # Rien n'a bougé dans l'arbre de travail, l'index ni le dossier donné.
        self.assertEqual(self.state(), before)
        self.assertEqual(self.listing(self.sonde), given)
        self.assertEqual((self.plugin / "hooks" / "model.ts").read_text(encoding="utf-8"), "v3\n")

    def test_un_chemin_relatif_se_lit_depuis_la_racine_du_depot(self):
        failure, [(_, files)] = self.hooks_run(["tests/essai.test.ts"], "travail/sonde/hooks")
        self.assertIsNone(failure)
        self.assertEqual(files["hooks/model.ts"], "sonde\n")

    def test_un_dossier_sous_claude_job_dir_est_accepte(self):
        folder = self.dir_with(self.job / "tmp" / "candidat", {"model.ts": "candidat\n"})
        failure, [(title, files)] = self.hooks_run(["tests/essai.test.ts"], folder)
        self.assertIsNone(failure)
        self.assertIn("hooks de ", title)
        self.assertEqual(files["hooks/model.ts"], "candidat\n")
        self.assertNotIn("hooks/sous/aide.ts", files)

    def test_un_dossier_hors_des_deux_racines_est_refuse(self):
        dehors = Path(tempfile.mkdtemp(prefix="test-hooks-de-dehors-")).resolve()
        self.addCleanup(shutil.rmtree, dehors, True)
        self.dir_with(dehors, {"model.ts": "dehors\n"})
        self.refused(dehors, "hors de la racine du dépôt et de CLAUDE_JOB_DIR")
        # Sans CLAUDE_JOB_DIR, seule la racine du dépôt compte.
        self.refused(self.dir_with(self.job / "x", {"model.ts": "x\n"}), "hors de la racine du dépôt", job="")
        # La racine du dépôt elle-même n'est pas un dossier de hooks.
        self.refused(self.repo, "hors de la racine du dépôt")

    def test_un_claude_job_dir_relatif_n_ouvre_aucune_racine(self):
        folder = self.dir_with(self.job / "rel", {"model.ts": "x\n"})
        # Relative, la valeur désignerait bien ce dossier depuis le dossier courant : elle est ignorée quand même.
        try:
            relative = os.path.relpath(self.job, os.getcwd())
        except ValueError:
            self.skipTest("dossier temporaire et dossier courant sur deux lecteurs : pas de chemin relatif entre eux")
        self.refused(folder, "hors de la racine du dépôt", job=relative)

    def test_la_relance_en_store_prend_le_meme_dossier(self):
        self.write("tests/essai.test.ts", f"// {check.BOTH_STORAGES}\n")
        failure, seen = self.hooks_run(["tests/essai.test.ts"], self.sonde)
        self.assertIsNone(failure)
        self.assertEqual(len(seen), 2)
        self.assertIn("stockage $.store", seen[1][0])
        self.assertIn("hooks de travail/sonde/hooks", seen[1][0])
        self.assertEqual(seen[1][1]["hooks/model.ts"], "sonde\n")

    def test_un_echec_du_moteur_garde_la_forme_de_la_ligne_echec(self):
        real_run = check.run
        out = "\ntests/essai.test.ts:\n(fail) the file did not load\n  Export named 'x' not found in module '/t/hooks/model.ts'.\n"

        def fake_run(args, timeout, cwd=None, env=None, **kw):
            if args[0] == "claude" and "--version" in args:
                return 0, "9.9.9 (Claude Code)"
            if args[0] == "claude":
                return 1, out
            return real_run(args, timeout, cwd=cwd or self.repo, env=env)
        with mock.patch.object(check, "run", fake_run), mock.patch.object(check, "keep_log", lambda title, out: None), \
                mock.patch.dict(os.environ, {"CLAUDE_JOB_DIR": str(self.job)}), redirect_stdout(io.StringIO()):
            with self.assertRaises(check.Failed) as caught:
                check.single_test(self.plugin, ["tests/essai.test.ts"], None, str(self.sonde))
        message = str(caught.exception)
        self.assertIn("hooks de travail/sonde/hooks", message)
        self.assertIn("échec (code 1) ; tests en échec : (fail) the file did not load", message)
        self.assertNotIn("\n", message)

    def test_un_dossier_absent_ou_vide_est_refuse(self):
        self.refused(self.repo / "travail" / "absent", "absent")
        vide = self.repo / "travail" / "vide"
        (vide / "sous").mkdir(parents=True)
        self.refused(vide, "vide")
        fichier = self.repo / "travail" / "sonde" / "seul.ts"
        fichier.write_text("x\n", encoding="utf-8")
        self.refused(fichier, "pas un dossier")
        # Un chemin qui passe par un fichier ordinaire n'existe pas : « absent », comme avant.
        self.refused(fichier / "hooks", "absent")

    @unittest.skipIf(os.name == "nt", "liens symboliques : mode développeur requis sous Windows")
    def test_un_dossier_qui_est_un_lien_est_refuse(self):
        lien = self.repo / "travail" / "lien-hooks"
        lien.symlink_to(self.sonde, target_is_directory=True)
        self.refused(lien, "lien symbolique")

    @unittest.skipIf(os.name == "nt", "liens symboliques : mode développeur requis sous Windows")
    def test_un_lien_a_l_interieur_est_refuse(self):
        dehors = Path(tempfile.mkdtemp(prefix="test-hooks-de-cible-")).resolve()
        self.addCleanup(shutil.rmtree, dehors, True)
        (dehors / "secret.ts").write_text("secret\n", encoding="utf-8")
        (self.sonde / "evade.ts").symlink_to(dehors / "secret.ts")
        self.refused(self.sonde, "lien symbolique")
        (self.sonde / "evade.ts").unlink()
        # Un dossier lié qui sort, ou un lien qui reste dedans : refusés aussi (seuls des fichiers ordinaires).
        (self.sonde / "sous-lie").symlink_to(dehors, target_is_directory=True)
        self.refused(self.sonde, "lien symbolique")
        (self.sonde / "sous-lie").unlink()
        (self.sonde / "interne.ts").symlink_to(self.sonde / "model.ts")
        self.refused(self.sonde, "lien symbolique")

    @unittest.skipUnless(hasattr(os, "mkfifo"), "pas de mkfifo sur ce poste")
    def test_un_fichier_qui_n_est_pas_ordinaire_est_refuse(self):
        os.mkfifo(self.sonde / "tube.ts")
        self.refused(self.sonde, "pas un fichier ordinaire")

    @unittest.skipIf(os.name == "nt" or (hasattr(os, "geteuid") and os.geteuid() == 0), "droits POSIX d'un compte ordinaire requis")
    def test_un_sous_dossier_illisible_est_refuse(self):
        sous = self.sonde / "sous"
        sous.chmod(0)
        try:
            self.refused(self.sonde, "sous illisible")
        finally:
            sous.chmod(0o755)

    def faked_stat(self, special):
        """`entry_stat` simulé : le vrai `lstat`, sauf pour les entrées de `special` (nom → fonction du vrai
        résultat qui rend le faux, ou lève)."""
        real_stat = check.entry_stat

        def fake(path):
            st = real_stat(path)
            return special[Path(path).name](st) if Path(path).name in special else st
        return mock.patch.object(check, "entry_stat", fake)

    def test_une_jonction_windows_est_refusee_comme_un_lien(self):
        # Un point de reparse (jonction `mklink /J`) a le mode d'un dossier ; seul son attribut le dit.
        # Non vérifiable sur ce poste : simulé par le résultat de `lstat`, le vrai essai se fait sur le PC.
        MOUNT_POINT, CLOUD = 0xA0000003, 0x9000001A  # IO_REPARSE_TAG_MOUNT_POINT, IO_REPARSE_TAG_CLOUD_A (OneDrive)

        def junction(st):
            return types.SimpleNamespace(st_mode=st.st_mode, st_file_attributes=check.REPARSE_POINT, st_reparse_tag=MOUNT_POINT)

        def cloud(st):
            return types.SimpleNamespace(st_mode=st.st_mode, st_file_attributes=check.REPARSE_POINT | 0x20, st_reparse_tag=CLOUD)
        directory = stat.S_IFDIR | 0o755
        self.assertTrue(check.link_like(types.SimpleNamespace(st_mode=directory, st_file_attributes=check.REPARSE_POINT, st_reparse_tag=MOUNT_POINT)))
        self.assertFalse(check.link_like(types.SimpleNamespace(st_mode=directory, st_file_attributes=0x10)))
        # Un fichier OneDrive porte l'attribut sans renvoyer à un autre chemin : il passe.
        self.assertFalse(check.link_like(types.SimpleNamespace(st_mode=stat.S_IFREG | 0o644, st_file_attributes=check.REPARSE_POINT, st_reparse_tag=CLOUD)))
        with self.faked_stat({"model.ts": cloud}):
            failure, [(_, files)] = self.hooks_run(["tests/essai.test.ts"], self.sonde)
            self.assertIsNone(failure)
            self.assertEqual(files["hooks/model.ts"], "sonde\n")
        with self.faked_stat({"sous": junction}):
            self.refused(self.sonde, "sous est un lien symbolique ou un point de reparse")
        with self.faked_stat({"hooks": junction}):
            self.refused(self.sonde, "un lien symbolique ou un point de reparse, refusé (un dossier ordinaire)")

    def test_une_entree_qui_ne_se_relit_pas_est_refusee_sans_trace(self):
        def vanished(st):
            raise FileNotFoundError(2, "No such file or directory")
        with self.faked_stat({"model.ts": vanished}):
            self.refused(self.sonde, "model.ts illisible (No such file or directory), refusé")

    def test_un_dossier_qui_contient_le_dossier_temporaire_est_refuse(self):
        # La copie et les journaux gardés s'écrivent sous le dossier temporaire du poste : jamais dans le dossier donné.
        with mock.patch.object(check.tempfile, "gettempdir", lambda: str(self.sonde / "sous")):
            self.refused(self.sonde, "dossier temporaire du poste")

    def test_un_test_mjs_est_refuse(self):
        self.write("tests/lecture.test.mjs", "// node\n")
        self.refused(self.sonde, ".test.mjs", names=("tests/lecture.test.mjs",))

    def test_les_invisibles_se_cherchent_dans_le_dossier_donne(self):
        (self.sonde / "model.ts").write_text("sonde" + chr(0x2028) + "\n", encoding="utf-8")
        failure, seen = self.hooks_run(["tests/essai.test.ts"], self.sonde)
        self.assertIn("U+2028", failure)
        self.assertIn("travail/sonde/hooks/model.ts", failure)
        self.assertEqual(seen, [])
        # L'inverse : un séparateur brut dans hooks/ du plugin, remplacé dans la copie, ne bloque pas.
        (self.sonde / "model.ts").write_text("sonde\n", encoding="utf-8")
        self.write("hooks/model.ts", "v3" + chr(0x2028) + "\n")
        failure, [(_, files)] = self.hooks_run(["tests/essai.test.ts"], self.sonde)
        self.assertIsNone(failure)
        self.assertEqual(files["hooks/model.ts"], "sonde\n")


class HooksDirOptionTest(unittest.TestCase):
    def cli(self, *args):
        return subprocess.run([sys.executable, str(Path(check.__file__)), *args], capture_output=True, text=True, encoding="utf-8")

    def test_avec_contre_est_refuse(self):
        out = self.cli("--test", "tests/a.test.ts", "--contre", "HEAD", "--hooks-de", "travail/x", "flow-board")
        self.assertEqual(out.returncode, 2)
        self.assertIn("--hooks-de ou --contre, pas les deux", out.stderr)

    def test_sans_test_est_refuse(self):
        out = self.cli("--hooks-de", "travail/x", "flow-board")
        self.assertEqual(out.returncode, 2)
        self.assertIn("--hooks-de ne va qu'avec --test", out.stderr)


if __name__ == "__main__":
    unittest.main()
