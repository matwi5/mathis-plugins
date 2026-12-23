"""Tests de scripts/journal.py, l'ajout d'une entrée au journal de `ETAT_DU_PROJET.md` :
python3 -m unittest discover -s scripts/tests.

Chaque test tourne dans un dépôt git jetable, toutes les variables GIT_* retirées de l'environnement :
sous un hook git, elles viseraient l'index réel du clone."""

import os
import re
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "journal.py"
NAME = "ETAT_DU_PROJET.md"
OLD = "### 2026-11-01 — Une entrée d'avant\n\n- Fait.\n"
BASE = f"# État du projet — essai\n\n## État\n\nRien.\n\n## Journal\n\n{OLD}"
LOCK_HOLDER = ("import fcntl, os, sys, time\n"
               "f = open(sys.argv[1], 'a+')\n"
               "fcntl.flock(f, fcntl.LOCK_EX)\n"
               "f.seek(0); f.truncate(); f.write(str(os.getpid())); f.flush()\n"
               "print('tenu', flush=True)\n"
               "time.sleep(60)\n")
POSIX = os.name == "posix"


def clean_env(**extra):
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(extra)
    return env


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8", check=True,
                          env=clean_env()).stdout.strip()


class JournalTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.repo = Path(self.dir.name) / "depot"
        self.repo.mkdir()
        git(self.repo, "init", "-q", "-b", "main")
        git(self.repo, "config", "user.name", "essai")
        git(self.repo, "config", "user.email", "essai@localhost")
        git(self.repo, "config", "commit.gpgsign", "false")
        self.hooks = Path(self.dir.name) / "hooks"
        self.hooks.mkdir()
        git(self.repo, "config", "core.hooksPath", str(self.hooks))
        self.file = self.repo / NAME
        self.file.write_text(BASE, encoding="utf-8")
        (self.repo / "autre.txt").write_text("autre\n", encoding="utf-8")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "base")
        self.base_head = git(self.repo, "rev-parse", "HEAD")
        self.today = time.strftime("%Y-%m-%d")

    def tearDown(self):
        self.dir.cleanup()

    def entry(self, title="Mission « Essai » : 2 tickets faits", body="- Premier point.\n- Second point.", name="e.md"):
        path = Path(self.dir.name) / name
        path.write_text(f"{title}\n\n{body}\n", encoding="utf-8")
        return path

    def run_script(self, *args, wait="10", cwd=None):
        return subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True, text=True,
                              encoding="utf-8", env=clean_env(DECISION_ATTENTE=wait), cwd=cwd or self.repo)

    def hook(self, text):
        hook = self.hooks / "pre-commit"
        hook.write_text("#!/bin/sh\n" + text + "\n", encoding="utf-8")
        hook.chmod(0o755)

    def committed(self):
        return git(self.repo, "show", f"HEAD:{NAME}") + "\n"

    def expected(self, before=BASE, title="Mission « Essai » : 2 tickets faits"):
        block = f"### {self.today} — {title}\n\n- Premier point.\n- Second point.\n\n"
        return before.replace("## Journal\n\n", "## Journal\n\n" + block, 1)

    def assert_untouched(self):
        self.assertEqual(self.file.read_text(encoding="utf-8"), BASE)
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), self.base_head)

    def test_ajoute_l_entree_en_tete_du_journal_et_ne_commite_qu_elle(self):
        out = self.run_script(self.entry(), "-m", "docs: journal entry")
        self.assertEqual(out.returncode, 0, out.stderr)
        sha = re.fullmatch(r"commit ([0-9a-f]{7,40})", out.stdout.strip())
        self.assertIsNotNone(sha, out.stdout)
        self.assertTrue(git(self.repo, "rev-parse", "HEAD").startswith(sha[1]))
        self.assertEqual(git(self.repo, "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"), NAME)
        self.assertEqual(self.committed(), self.expected())
        self.assertEqual(self.file.read_text(encoding="utf-8"), self.expected())
        self.assertEqual(git(self.repo, "status", "--porcelain"), "")
        self.assertEqual(git(self.repo, "log", "-1", "--format=%s"), "docs: journal entry")
        self.assertEqual(git(self.repo, "rev-parse", "HEAD^"), self.base_head)

    def test_le_message_se_lit_aussi_dans_un_fichier(self):
        message = Path(self.dir.name) / "message.txt"
        message.write_text("docs: from file\n\nBody.\n", encoding="utf-8")
        out = self.run_script(self.entry(), "-F", message)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(git(self.repo, "log", "-1", "--format=%s"), "docs: from file")

    def test_les_lignes_non_commitees_d_une_autre_discussion_restent_dans_l_arbre_hors_du_commit(self):
        other = "### 2026-11-20 — Celle d'une autre discussion\n\n- Pas encore commitée.\n\n"
        mid = "\n- Une ligne ajoutée plus bas par l'autre discussion.\n"
        on_disk = BASE.replace("## Journal\n\n", "## Journal\n\n" + other) + mid
        self.file.write_text(on_disk, encoding="utf-8")
        out = self.run_script(self.entry(), "-m", "docs: mine")
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(self.committed(), self.expected())
        self.assertEqual(self.file.read_text(encoding="utf-8"), self.expected(on_disk))
        diff = git(self.repo, "diff", "--", NAME)
        self.assertIn("+### 2026-11-20 — Celle d'une autre discussion", diff)
        self.assertIn("+- Une ligne ajoutée plus bas", diff)
        self.assertNotIn("+- Premier point", diff)
        self.assertNotIn(f"+### {self.today}", diff)
        self.assertEqual(git(self.repo, "diff", "--cached", "--name-only"), "")

    def test_un_index_plein_d_une_autre_discussion_est_refuse_index_intact(self):
        (self.repo / "autre.txt").write_text("changé\n", encoding="utf-8")
        git(self.repo, "add", "autre.txt")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertIn("autre.txt", out.stderr)
        self.assert_untouched()
        self.assertEqual(git(self.repo, "diff", "--cached", "--name-only"), "autre.txt")

    def test_la_meme_entree_deux_fois_est_refusee(self):
        self.assertEqual(self.run_script(self.entry(), "-m", "x").returncode, 0)
        head = git(self.repo, "rev-parse", "HEAD")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertIn("déjà", out.stderr)
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), head)
        self.assertEqual(self.file.read_text(encoding="utf-8").count("Premier point"), 1)

    def test_une_entree_ecrite_dans_l_arbre_mais_pas_commitee_n_est_pas_ecrite_une_seconde_fois(self):
        # Une relance après un code 3 (écrite, non commitée) : la ligne de titre est dans l'arbre, pas dans HEAD.
        on_disk = self.expected()
        self.file.write_text(on_disk, encoding="utf-8")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertIn("déjà", out.stderr)
        self.assertEqual(self.file.read_text(encoding="utf-8"), on_disk)
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), self.base_head)

    def test_un_fichier_sans_titre_journal_ou_qui_le_porte_deux_fois_est_refuse(self):
        for text in (BASE.replace("## Journal", "## Historique"), BASE + "\n## Journal\n\nEncore.\n"):
            with self.subTest(text=text[-30:]):
                self.file.write_text(text, encoding="utf-8")
                git(self.repo, "commit", "-q", "-am", "forme")
                head = git(self.repo, "rev-parse", "HEAD")
                out = self.run_script(self.entry(), "-m", "x")
                self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
                self.assertIn("## Journal", out.stderr)
                self.assertEqual(self.file.read_text(encoding="utf-8"), text)
                self.assertEqual(git(self.repo, "rev-parse", "HEAD"), head)

    def test_un_fichier_absent_ou_non_suivi_est_refuse(self):
        git(self.repo, "rm", "-q", NAME)
        git(self.repo, "commit", "-q", "-m", "retrait")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertFalse(self.file.exists())
        self.file.write_text(BASE, encoding="utf-8")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertEqual(self.file.read_text(encoding="utf-8"), BASE)

    def test_une_entree_mal_formee_est_refusee_sans_rien_ecrire(self):
        cases = {
            "vide": "",
            "sans corps": "Un titre\n\n",
            "titre en ###": "### Un titre\n\n- Corps.\n",
            "titre daté": "2026-11-25 — Un titre\n\n- Corps.\n",
            "ligne de titre dans le corps": "Un titre\n\n- Corps.\n## Journal\n",
            "trop longue": "Un titre\n\n" + "- ligne\n" * 201,
        }
        for label, text in cases.items():
            with self.subTest(label):
                path = Path(self.dir.name) / "mal.md"
                path.write_text(text, encoding="utf-8")
                out = self.run_script(path, "-m", "x")
                self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
                self.assert_untouched()

    def test_un_titre_ou_un_corps_qui_porte_un_separateur_ou_un_caractere_de_controle_est_refuse(self):
        # Corpus hostile : `str.splitlines` coupe sur ces caractères ; un doublon ou un second « ## Journal »
        # passerait sinon inaperçu.
        bad = ["\u2028", "\u2029", "\x85", "\x0b", "\x0c", "\x1c", "\x1d", "\x1e", "\x00", "\x1b", "\x7f", "\r"]
        for char in bad:
            for where in ("titre", "corps"):
                with self.subTest(char=repr(char), where=where):
                    text = (f"Mission{char}suite\n\n- Corps.\n" if where == "titre"
                            else f"Un titre\n\n- a{char}## Journal\n")
                    path = Path(self.dir.name) / "hostile.md"
                    path.write_text(text, encoding="utf-8")
                    out = self.run_script(path, "-m", "x")
                    self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
                    self.assert_untouched()
        # Les espaces insécables de la typographie française et un titre très long passent.
        for title in ("Mission\u00a0« Essai\u202f»", "x" * 2000):
            with self.subTest(title=title[:20]):
                path = Path(self.dir.name) / "hostile.md"
                path.write_text(f"{title}\n\n- Corps.\n", encoding="utf-8")
                out = self.run_script(path, "-m", "x")
                self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
                self.assertIn(f"### {self.today} — {title}\n", self.committed())
                git(self.repo, "reset", "-q", "--hard", self.base_head)

    def test_un_bom_en_tete_du_fichier_de_l_entree_est_ignore(self):
        path = Path(self.dir.name) / "bom.md"
        path.write_text("\ufeff2026-11-25 — Titre daté\n\n- Corps.\n", encoding="utf-8")
        self.assertEqual(self.run_script(path, "-m", "x").returncode, 1)
        path.write_text("\ufeffMission « Essai » : 2 tickets faits\n\n- Premier point.\n- Second point.\n", encoding="utf-8")
        out = self.run_script(path, "-m", "x")
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(self.committed(), self.expected())

    def test_un_titre_indente_dans_le_corps_est_refuse(self):
        path = self.entry(body="- a\n   ## Journal")
        out = self.run_script(path, "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assert_untouched()

    def test_la_meme_entree_un_autre_jour_est_refusee_et_le_message_dit_comment_commiter_celle_de_l_arbre(self):
        # Une relance le lendemain d'un code 3 : l'entrée d'hier est dans l'arbre, pas dans HEAD.
        yesterday = "### 2026-11-24 — Mission « Essai » : 2 tickets faits\n\n- Premier point.\n- Second point.\n\n"
        on_disk = BASE.replace("## Journal\n\n", "## Journal\n\n" + yesterday)
        self.file.write_text(on_disk, encoding="utf-8")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertIn("déjà", out.stderr)
        self.assertIn("# index vérifié", out.stderr)
        self.assertEqual(self.file.read_text(encoding="utf-8"), on_disk)
        # Commitée un autre jour : refusée aussi, sans le remède de l'arbre.
        git(self.repo, "commit", "-q", "-am", "hier")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertIn("dans HEAD", out.stderr)

    def test_une_lecture_coupee_masquee_par_une_entree_non_commitee_est_refusee(self):
        # Une entrée non commitée en tête compense, dans le compte, la dernière entrée coupée en bas.
        theirs = "### 2026-11-20 — Celle d'une autre discussion\n\n- Pas encore commitée.\n\n"
        torn = BASE.replace("## Journal\n\n", "## Journal\n\n" + theirs).replace("- Fait.\n", "")
        self.file.write_text(torn, encoding="utf-8")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertIn("n'a plus sa dernière ligne", out.stderr)
        self.assertEqual(self.file.read_text(encoding="utf-8"), torn)

    def test_un_fichier_de_l_arbre_illisible_est_refuse_sans_trace(self):
        self.file.write_bytes(BASE.encode("utf-8") + b"\xc3")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertIn("ÉCHEC", out.stderr)
        self.assertNotIn("Traceback", out.stderr)

    def test_un_head_qui_avance_avec_le_meme_titre_mais_un_autre_corps_ne_dit_pas_l_entree_commitee(self):
        marker = Path(self.dir.name) / "deja-fait"
        script = Path(self.dir.name) / "autre.py"
        theirs = "### 2026-11-21 — Mission « Essai » : 2 tickets faits\n\n- Un autre corps.\n\n"
        script.write_text(
            "import subprocess\n"
            f"head = subprocess.run(['git', 'show', 'HEAD:{NAME}'], capture_output=True, encoding='utf-8', check=True).stdout\n"
            f"new = head.replace('## Journal\\n\\n', '## Journal\\n\\n' + {theirs!r}, 1)\n"
            "blob = subprocess.run(['git', 'hash-object', '-w', '--stdin'], input=new, capture_output=True, encoding='utf-8',"
            " check=True).stdout.strip()\n"
            f"subprocess.run(['git', 'update-index', '--cacheinfo', '100644,' + blob + ',{NAME}'], check=True)\n"
            "subprocess.run(['git', 'commit', '-q', '--no-verify', '-m', 'autre'], check=True)\n", encoding="utf-8")
        self.hook(f'[ -e "{marker}" ] && exit 0\ntouch "{marker}"\nunset GIT_INDEX_FILE\ncd "{self.repo}"\n'
                  f'"{sys.executable}" "{script}"')
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 3, out.stdout + out.stderr)
        self.assertNotIn("ne pas relancer", out.stderr)
        self.assertIn("non commitée", out.stderr)
        self.assertEqual(out.stdout.strip(), "")
        self.assertIn("Premier point", self.file.read_text(encoding="utf-8"))

    def test_un_fichier_de_l_arbre_qui_n_a_plus_toutes_les_entrees_de_head_est_refuse(self):
        # Une lecture déchirée : le fichier lu pendant qu'une autre discussion le récrivait.
        torn = BASE.replace(OLD, "")
        self.file.write_text(torn, encoding="utf-8")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertIn("moins de lignes « ### » que dans HEAD", out.stderr)
        self.assertEqual(self.file.read_text(encoding="utf-8"), torn)
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), self.base_head)

    def test_un_titre_d_entree_retouche_dans_l_arbre_sans_commit_ne_fait_pas_refuser(self):
        retouched = BASE.replace("Une entrée d'avant", "Une entrée d'avant, retouchée")
        self.file.write_text(retouched, encoding="utf-8")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertEqual(self.committed(), self.expected())
        self.assertEqual(self.file.read_text(encoding="utf-8"), self.expected(retouched))

    def test_l_entree_prend_la_fin_de_ligne_de_la_ligne_journal(self):
        # Une ligne CRLF non commitée ailleurs dans le fichier ne change pas la fin de ligne de l'entrée.
        on_disk = BASE + "- ligne d'une autre discussion\r\n"
        self.file.write_bytes(on_disk.encode("utf-8"))
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(self.file.read_bytes().decode("utf-8"), self.expected(on_disk))
        crlf = BASE.replace("\n", "\r\n")
        self.file.write_bytes(crlf.encode("utf-8"))
        git(self.repo, "commit", "-q", "-am", "crlf")
        out = self.run_script(self.entry(title="Une autre"), "-m", "x")
        self.assertEqual(out.returncode, 0, out.stderr)
        block = f"### {self.today} — Une autre\r\n\r\n- Premier point.\r\n- Second point.\r\n\r\n"
        self.assertEqual(self.file.read_bytes().decode("utf-8"), crlf.replace("## Journal\r\n\r\n", "## Journal\r\n\r\n" + block))

    @unittest.skipUnless(POSIX, "verrou fcntl : POSIX seulement")
    def test_un_verrou_tenu_au_dela_du_delai_fait_abandonner_sans_ecrire(self):
        lock = Path(git(self.repo, "rev-parse", "--path-format=absolute", "--git-common-dir")) / "decisions.lock"
        holder = subprocess.Popen([sys.executable, "-c", LOCK_HOLDER, str(lock)], stdout=subprocess.PIPE, text=True)
        try:
            self.assertEqual(holder.stdout.readline().strip(), "tenu")
            started = time.monotonic()
            out = self.run_script(self.entry(), "-m", "x", wait="1")
            self.assertGreaterEqual(time.monotonic() - started, 1)
            self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
            self.assertIn(str(holder.pid), out.stderr)
            self.assert_untouched()
        finally:
            holder.send_signal(signal.SIGKILL)
            holder.wait()
            holder.stdout.close()

    def test_head_qui_avance_entre_temps_repose_l_entree_sur_le_nouveau(self):
        # Une autre discussion commite pendant le hook une entrée du même fichier, par l'index partagé.
        marker = Path(self.dir.name) / "deja-fait"
        theirs = "### 2026-11-21 — Celle commitée entre-temps\n\n- Commitée.\n\n"
        script = Path(self.dir.name) / "autre.py"
        script.write_text(
            "import pathlib, subprocess, sys\n"
            f"p = pathlib.Path({str(self.file)!r})\n"
            f"head = subprocess.run(['git', 'show', 'HEAD:{NAME}'], capture_output=True, encoding='utf-8', check=True).stdout\n"
            f"new = head.replace('## Journal\\n\\n', '## Journal\\n\\n' + {theirs!r}, 1)\n"
            "blob = subprocess.run(['git', 'hash-object', '-w', '--stdin'], input=new, capture_output=True, encoding='utf-8',"
            " check=True).stdout.strip()\n"
            f"subprocess.run(['git', 'update-index', '--cacheinfo', '100644,' + blob + ',{NAME}'], check=True)\n"
            "subprocess.run(['git', 'commit', '-q', '--no-verify', '-m', 'autre'], check=True)\n"
            "on_disk = p.read_text(encoding='utf-8')\n"
            f"p.write_text(on_disk.replace({OLD!r}, {theirs!r} + {OLD!r}, 1), encoding='utf-8')\n",
            encoding="utf-8")
        self.hook(f'[ -e "{marker}" ] && exit 0\ntouch "{marker}"\nunset GIT_INDEX_FILE\ncd "{self.repo}"\n'
                  f'"{sys.executable}" "{script}"')
        out = self.run_script(self.entry(), "-m", "docs: mine")
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertEqual(git(self.repo, "log", "-1", "--format=%s", "HEAD^"), "autre")
        committed = self.committed()
        self.assertEqual(committed.count("Premier point"), 1)
        self.assertEqual(committed.count("Celle commitée entre-temps"), 1)
        self.assertEqual(committed.count(OLD), 1)
        self.assertLess(committed.index("Premier point"), committed.index("Celle commitée entre-temps"))
        self.assertEqual(git(self.repo, "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"), NAME)
        self.assertEqual(git(self.repo, "status", "--porcelain"), "")

    def test_un_commit_d_autrui_qui_prend_l_entree_ecrite_dit_qu_elle_est_commitee(self):
        # Une autre discussion indexe tout le fichier pendant le hook, l'entrée de ce lancement comprise.
        marker = Path(self.dir.name) / "deja-fait"
        self.hook(f'[ -e "{marker}" ] && exit 0\ntouch "{marker}"\nunset GIT_INDEX_FILE\ncd "{self.repo}"\n'
                  f'git add {NAME} && git commit -q --no-verify -m prise')
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 3, out.stdout + out.stderr)
        self.assertIn("elle est commitée, ne pas relancer", out.stderr)
        self.assertNotIn("non commitée", out.stderr)
        head = git(self.repo, "rev-parse", "HEAD")
        self.assertEqual(out.stdout.strip(), f"commit {head[:12]} (reste à vérifier : voir le message d'échec)")
        self.assertEqual(git(self.repo, "log", "-1", "--format=%s"), "prise")
        self.assertEqual(self.committed(), self.expected())
        self.assertEqual(self.file.read_text(encoding="utf-8"), self.expected())

    def test_un_hook_en_echec_laisse_l_entree_ecrite_non_commitee_en_code_3(self):
        self.hook("echo refusé >&2\nexit 1")
        out = self.run_script(self.entry(), "-m", "x")
        self.assertEqual(out.returncode, 3, out.stdout + out.stderr)
        self.assertIn("à vérifier avant toute relance", out.stderr)
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), self.base_head)
        self.assertEqual(self.file.read_text(encoding="utf-8"), self.expected())
        self.assertEqual(git(self.repo, "diff", "--cached", "--name-only"), "")

    def test_lance_d_un_worktree_lie_il_refuse_et_nomme_le_clone_principal(self):
        linked = Path(self.dir.name) / "lie"
        git(self.repo, "worktree", "add", "-q", "-b", "lie", str(linked))
        head = git(linked, "rev-parse", "HEAD")
        out = self.run_script(self.entry(), "-m", "x", cwd=linked)
        self.assertEqual(out.returncode, 1, out.stdout + out.stderr)
        self.assertIn("worktree lié", out.stderr)
        self.assertIn(str(self.repo.resolve()), out.stderr)
        self.assertEqual((linked / NAME).read_text(encoding="utf-8"), BASE)
        self.assertEqual(git(linked, "rev-parse", "HEAD"), head)
        self.assert_untouched()

    def test_de_mauvais_arguments_rendent_le_code_2(self):
        for args in ((), (self.entry(),), (self.entry(), "-m"), (self.entry(), "-m", "")):
            with self.subTest(args=args):
                out = self.run_script(*args)
                self.assertEqual(out.returncode, 2, out.stdout + out.stderr)
                self.assert_untouched()


if __name__ == "__main__":
    unittest.main()
