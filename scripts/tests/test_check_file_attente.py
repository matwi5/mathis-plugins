"""Tests de la file d'attente des suites complètes (scripts/check.py, `plugin_tests`, `take_turn`) : une
seule suite complète du moteur à la fois sur le poste. python3 -m unittest discover -s scripts/tests.

Les vrais processus passent par un pilote (`DRIVER`) qui importe `check`, pose `QUEUE_LOCK` sur un fichier
du dossier temporaire du test (jamais le fichier réel du poste, `~/.claude/check-suites.lock`), raccourcit
les délais et remplace le lanceur `step` par un faux qui note la suite lancée."""

import importlib.util
import io
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPTS))
import check  # noqa: E402

POSIX = os.name == "posix"
REPO = str(check.REPO)

# Le pilote : arguments, le dossier des scripts, le fichier du tour, l'attente au plus, l'intervalle des
# lignes d'attente, le plugin, puis ce que fait la suite : dormir <n> s, « jusqu-a:<fichier> » (attendre que le
# test pose ce fichier, 60 s au plus), ou « enfant:<fichier> » (une vraie commande lancée par `check.run`, qui
# écrit son pid dans ce fichier et dort 60 s). Un marqueur posé
# pendant la suite fait dire « deux suites en même temps » à une seconde qui partirait à côté.
DRIVER = r'''
import os, sys, time
from pathlib import Path
scripts, lock, wait, report, plugin, hold = sys.argv[1:7]
sys.path.insert(0, scripts)
import check
check.QUEUE_LOCK = Path(lock)
check.QUEUE_WAIT = float(wait)
check.QUEUE_REPORT = float(report)
check.QUEUE_POLL = 0.05
busy = Path(lock).parent / "suite-en-cours"
CHILD = "import os, sys, time\nwith open(sys.argv[1], 'w') as f:\n    f.write(str(os.getpid()))\ntime.sleep(60)\n"

def fake_step(title, args, timeout, *rest, **kw):
    try:
        os.close(os.open(busy, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
    except FileExistsError:
        print("deux suites en même temps", flush=True)
    print("suite lancée", flush=True)
    if hold.startswith("enfant:"):
        check.run([sys.executable, "-c", CHILD, hold[len("enfant:"):]], 120)
    elif hold.startswith("jusqu-a:"):
        release = Path(hold[len("jusqu-a:"):])
        deadline = time.monotonic() + 60
        while not release.exists() and time.monotonic() < deadline:
            time.sleep(0.05)
    else:
        time.sleep(float(hold))
    busy.unlink()

check.step = fake_step
try:
    check.plugin_tests(Path(plugin), "claude", "essai")
except check.Failed as err:
    print("ÉCHEC : " + str(err), flush=True)
    sys.exit(1)
print("fini", flush=True)
'''

# Un tenant brut : il prend le verrou sans écrire de ligne (la ligne du fichier reste celle que le test y a mise).
RAW_HOLDER = ("import fcntl, sys, time\n"
              "f = open(sys.argv[1], 'a+')\n"
              "fcntl.flock(f, fcntl.LOCK_EX)\n"
              "print('tenu', flush=True)\n"
              "time.sleep(60)\n")

WAITING = "→ file d'attente des suites complètes : tenue par "
CONTROL = re.compile(r"[\x00-\x09\x0b-\x1f\x7f-\x9f]")


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


class Fixture(unittest.TestCase):
    """Un dossier temporaire : le fichier du tour, et un faux plugin posé sous `.claude/` (la suite tourne en
    place, en mode fichier, sans copie)."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="test-file-attente-")).resolve()
        self.lock = self.tmp / "check-suites.lock"
        self.plugin = self.tmp / ".claude" / "p"
        (self.plugin / "tests").mkdir(parents=True)
        (self.plugin / "tests" / "a.test.ts").write_text("// rien\n", encoding="utf-8")
        self.procs = []

    def tearDown(self):
        for proc in self.procs:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            if proc.stdout:
                proc.stdout.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def start(self, hold="0", wait="30", report="300", lock=None):
        proc = subprocess.Popen([sys.executable, "-c", DRIVER, str(SCRIPTS), str(lock or self.lock), wait, report,
                                 str(self.plugin), hold], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, encoding="utf-8")
        self.procs.append(proc)
        return proc

    def raw_holder(self):
        proc = subprocess.Popen([sys.executable, "-c", RAW_HOLDER, str(self.lock)], stdout=subprocess.PIPE, text=True)
        self.procs.append(proc)
        self.assertEqual(proc.stdout.readline().strip(), "tenu")
        return proc

    def finish(self, proc, timeout=60):
        out, _ = proc.communicate(timeout=timeout)
        return proc.returncode, out


@unittest.skipUnless(POSIX, "verrou fcntl et vrais processus : POSIX seulement (la branche Windows : WindowsTurnTest)")
class QueueProcessesTest(Fixture):
    def test_le_second_attend_puis_prend_le_tour_sans_tourner_en_meme_temps(self):
        # Le premier tient le tour jusqu'à ce que le test ait lu deux lignes d'attente du second : rien ne dépend
        # de la vitesse du poste.
        release = self.tmp / "relache"
        first = self.start(hold=f"jusqu-a:{release}")
        self.assertEqual(first.stdout.readline().strip(), "suite lancée")
        second = self.start(report="0.3")
        waits = [second.stdout.readline().rstrip("\n") for _ in range(2)]
        release.touch()
        code, rest = self.finish(second)
        first_code, first_out = self.finish(first)
        out = "\n".join(waits) + "\n" + rest
        self.assertEqual((code, first_code), (0, 0), out + first_out)
        self.assertRegex(waits[0], rf"^→ file d'attente des suites complètes : tenue par le processus {first.pid} "
                                   rf"\({re.escape(REPO)}\) depuis \d\d:\d\d ; en attente depuis 0 min$")
        # Une ligne à la première attente, puis une par intervalle (ici 0,3 s au lieu de 5 min).
        self.assertTrue(waits[1].startswith(WAITING), waits[1])
        self.assertIn("→ file d'attente des suites complètes : tour pris après 0 min", out)
        self.assertLess(out.index("tour pris après"), out.index("suite lancée"))
        self.assertNotIn("deux suites en même temps", out + first_out)

    def test_un_tour_pris_sans_attente_n_affiche_rien(self):
        code, out = self.finish(self.start())
        self.assertEqual((code, out), (0, "suite lancée\nfini\n"))

    def test_apres_une_suite_finie_plus_personne_ne_tient_le_fichier(self):
        import fcntl
        self.assertEqual(self.finish(self.start())[0], 0)
        self.assertRegex(self.lock.read_text(encoding="utf-8"), rf"^\d+ \d\d:\d\d {re.escape(REPO)}\n$")
        with open(self.lock, "a+") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)

    def test_le_tenant_tue_libere_la_file_meme_quand_sa_commande_vit_encore(self):
        pidfile = self.tmp / "enfant.pid"
        first = self.start(hold=f"enfant:{pidfile}")
        self.assertEqual(first.stdout.readline().strip(), "suite lancée")
        deadline = time.monotonic() + 20
        while not (pidfile.is_file() and pidfile.read_text()) and time.monotonic() < deadline:
            time.sleep(0.05)
        child = int(pidfile.read_text())
        try:
            first.send_signal(signal.SIGKILL)
            first.wait()
            # Limite connue : la commande orpheline tourne encore ; seul son marqueur est retiré.
            (self.tmp / "suite-en-cours").unlink()
            code, out = self.finish(self.start())
            self.assertEqual(code, 0, out)
            self.assertIn("suite lancée", out.splitlines())
            # La commande n'a pas hérité du tour : elle vivait quand le second l'a pris.
            self.assertTrue(alive(child))
        finally:
            os.kill(child, signal.SIGKILL)

    def test_l_attente_depassee_echoue_sans_rien_lancer(self):
        first = self.start(hold="30")
        self.assertEqual(first.stdout.readline().strip(), "suite lancée")
        code, out = self.finish(self.start(wait="0.5"))
        self.assertEqual(code, 1, out)
        self.assertRegex(out, rf"ÉCHEC : file d'attente des suites complètes : pas de tour en \d+ min \(tenue par le processus "
                              rf"{first.pid}, {re.escape(REPO)}, depuis \d\d:\d\d\) ; aucune suite lancée, relancer plus tard")
        self.assertNotIn("suite lancée", out.splitlines())

    def test_un_fichier_inutilisable_echoue_sans_rien_lancer(self):
        missing = self.tmp / "absent" / "check-suites.lock"
        folder = self.tmp / "un-dossier"
        folder.mkdir()
        for lock in (missing, folder):
            with self.subTest(lock=lock.name):
                code, out = self.finish(self.start(lock=lock))
                self.assertEqual(code, 1, out)
                self.assertRegex(out, r"ÉCHEC : file d'attente des suites complètes : fichier de verrou inutilisable \(.+\) ; "
                                      r"aucune suite lancée\n")
                self.assertNotIn("suite lancée", out.splitlines())
        # Le script ne crée pas le dossier.
        self.assertFalse(missing.parent.exists())

    def test_une_ligne_du_tenant_illisible_ou_vide_s_affiche_inconnu(self):
        for content in (b"", b"\xff\xfe\x00 du charabia\n", b"12:00 /dossier sans pid\n"):
            with self.subTest(content=content):
                self.lock.write_bytes(content)
                holder = self.raw_holder()
                code, out = self.finish(self.start(wait="0.3"))
                holder.kill()
                holder.wait()
                self.assertEqual(code, 1, out)
                self.assertIn(WAITING + "inconnu ; en attente depuis 0 min", out)
                self.assertIn("pas de tour en 0 min (tenue par inconnu) ; aucune suite lancée", out)

    def test_une_ligne_forgee_s_affiche_nettoyee_et_bornee_sans_changer_qui_a_le_tour(self):
        forged = "4242 12:34 /dossier\x1b[2J\x07\r" + "x" * 10000 + "\x00\n"
        self.lock.write_text(forged, encoding="utf-8")
        self.raw_holder()
        code, out = self.finish(self.start(wait="0.3"))
        # Le tour reste au tenant brut, que la ligne ne nomme pas.
        self.assertEqual(code, 1, out)
        self.assertNotIn("suite lancée", out.splitlines())
        [waiting] = [line for line in out.splitlines() if line.startswith(WAITING)]
        self.assertTrue(waiting.startswith(WAITING + "le processus 4242 (/dossier[2J"), waiting)
        self.assertIsNone(CONTROL.search(out.replace("\n", "")))
        shown = waiting[len(WAITING + "le processus "):]
        # « 4242 12:34 /dossier[2J » puis des x, 200 signes au plus pour toute la ligne nettoyée.
        self.assertLessEqual(shown.count("x") + len("4242 12:34 /dossier[2J"), 200)
        self.assertGreater(shown.count("x"), 100)


@unittest.skipUnless(POSIX, "verrou fcntl : POSIX seulement (la branche Windows : WindowsTurnTest)")
class SameProcessTest(Fixture):
    """Dans ce processus : `QUEUE_LOCK` posé sur le fichier du test, l'état « tour déjà pris » remis à zéro."""

    def setUp(self):
        super().setUp()
        for name, value in (("QUEUE_LOCK", self.lock), ("QUEUE_HANDLE", None), ("QUEUE_POLL", 0.05),
                            ("QUEUE_WAIT", 0.3)):
            patcher = mock.patch.object(check, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.addCleanup(self.drop_turn)
        self.launched = []

    def drop_turn(self):
        if check.QUEUE_HANDLE is not None:
            check.QUEUE_HANDLE.close()
            check.QUEUE_HANDLE = None

    def fake_step(self, title, args, *rest, **kw):
        self.launched.append(title)

    def call(self, function, *args):
        out = io.StringIO()
        with mock.patch.object(check, "step", self.fake_step), redirect_stdout(out):
            function(*args)
        return out.getvalue()

    def test_deux_appels_dans_un_processus_gardent_le_tour_sans_s_attendre(self):
        self.assertEqual(self.call(check.plugin_tests, self.plugin, "claude", "terminal"), "")
        # Entre les deux appels, un autre processus ne prend pas le tour.
        code, out = self.finish(self.start(wait="0.3"))
        self.assertEqual(code, 1, out)
        self.assertIn(f"tenue par le processus {os.getpid()} ", out)
        started = time.monotonic()
        self.assertEqual(self.call(check.plugin_tests, self.plugin, "claude", "desktop"), "")
        self.assertLess(time.monotonic() - started, 0.3)
        self.assertEqual(len(self.launched), 2)

    def test_un_essai_rate_laisse_le_tour_libre_pour_l_appel_suivant(self):
        holder = self.start(hold="30")
        self.assertEqual(holder.stdout.readline().strip(), "suite lancée")
        with self.assertRaisesRegex(check.Failed, "pas de tour en"):
            self.call(check.plugin_tests, self.plugin, "claude", "terminal")
        self.assertIsNone(check.QUEUE_HANDLE)
        self.assertEqual(self.launched, [])
        holder.kill()
        holder.wait()
        self.call(check.plugin_tests, self.plugin, "claude", "terminal")
        self.assertEqual(len(self.launched), 1)

    def test_sous_resume_les_lignes_d_attente_s_impriment_pendant_l_attente(self):
        self.raw_holder()
        with mock.patch.object(check, "RESUME", True), mock.patch.object(check, "FINAL", False), \
                mock.patch.object(check, "CAPTURED", []), self.assertRaises(check.Failed):
            out = io.StringIO()
            with redirect_stdout(out):
                try:
                    check.take_turn()
                finally:
                    captured = list(check.CAPTURED)
        self.assertIn(WAITING + "inconnu ; en attente depuis 0 min", out.getvalue())
        self.assertEqual(captured, [])

    def test_les_tests_cibles_et_la_suite_python_ne_prennent_pas_le_tour(self):
        self.raw_holder()
        self.call(check.engine_subset, self.plugin, {Path("tests/a.test.ts")}, "claude", "terminal")
        self.assertEqual(len(self.launched), 1)
        root = self.tmp / "depot"
        (root / "scripts" / "tests").mkdir(parents=True)
        (root / "scripts" / "tests" / "test_vert.py").write_text(
            "import unittest\n\nclass T(unittest.TestCase):\n    def test_vert(self):\n        pass\n", encoding="utf-8")
        out = self.call(check.python_tests, root)
        self.assertIn("ok (Ran 1 test", out)
        self.assertIsNone(check.QUEUE_HANDLE)


class FakeMsvcrt:
    """Un faux module `msvcrt` : note chaque appel de `locking` (position du fichier, mode, nombre d'octets) ;
    avec `refuse`, chaque prise non bloquante échoue avec cet errno."""
    LK_UNLCK, LK_NBLCK = 0, 2

    def __init__(self, refuse=None):
        self.calls, self.refuse = [], refuse

    def locking(self, fd, mode, nbytes):
        self.calls.append((os.lseek(fd, 0, os.SEEK_CUR), mode, nbytes))
        if self.refuse is not None and mode == self.LK_NBLCK:
            raise OSError(self.refuse, "refusé")


def windows_check(fake):
    """Une copie de check.py chargée comme sous Windows : `import fcntl` échoue, `msvcrt` est le faux."""
    spec = importlib.util.spec_from_file_location("check_windows", SCRIPTS / "check.py")
    module = importlib.util.module_from_spec(spec)
    saved = {name: sys.modules[name] for name in ("fcntl", "msvcrt") if name in sys.modules}
    sys.modules["fcntl"], sys.modules["msvcrt"] = None, fake
    try:
        spec.loader.exec_module(module)
    finally:
        for name in ("fcntl", "msvcrt"):
            if name in saved:
                sys.modules[name] = saved[name]
            else:
                del sys.modules[name]
    return module


class WindowsTurnTest(unittest.TestCase):
    """La branche Windows du tour, sur tout poste, par un faux `msvcrt`."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="test-file-windows-")).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)

    def module(self, fake):
        module = windows_check(fake)
        module.QUEUE_LOCK, module.QUEUE_POLL, module.QUEUE_WAIT = self.tmp / "check-suites.lock", 0.05, 0.3
        self.addCleanup(lambda: module.QUEUE_HANDLE and module.QUEUE_HANDLE.close())
        return module

    def test_le_tour_se_prend_a_l_octet_queue_offset_et_ecrit_la_ligne(self):
        fake = FakeMsvcrt()
        module = self.module(fake)
        self.assertIsNone(module.fcntl)
        module.take_turn()
        module.take_turn()
        self.assertEqual(fake.calls, [(4096, fake.LK_NBLCK, 1)])
        self.assertRegex((self.tmp / "check-suites.lock").read_text(encoding="utf-8"),
                         rf"^{os.getpid()} \d\d:\d\d {re.escape(str(module.REPO))}\n$")

    def test_un_octet_tenu_fait_attendre_puis_echouer(self):
        for refused in (13, 36):
            with self.subTest(errno=refused):
                fake = FakeMsvcrt(refuse=refused)
                module = self.module(fake)
                with redirect_stdout(io.StringIO()) as out, self.assertRaises(module.Failed) as raised:
                    module.take_turn()
                self.assertIn("pas de tour en 0 min", str(raised.exception))
                self.assertIn(WAITING, out.getvalue())
                self.assertGreater(len(fake.calls), 1)

    def test_une_autre_erreur_du_verrou_rend_le_fichier_inutilisable(self):
        module = self.module(FakeMsvcrt(refuse=9))
        with self.assertRaisesRegex(module.Failed, r"fichier de verrou inutilisable \(\[Errno 9\] refusé\) ; aucune suite lancée"):
            module.take_turn()


class QueueRulesTest(unittest.TestCase):
    def test_la_borne_est_de_60_minutes_et_le_fichier_sous_le_dossier_claude(self):
        self.assertEqual(check.QUEUE_WAIT, 3600)
        self.assertEqual(check.QUEUE_REPORT, 300)
        self.assertEqual(check.QUEUE_LOCK, Path.home() / ".claude" / "check-suites.lock")

    def test_aucun_test_n_atteint_le_verrou_reel_du_poste(self):
        # Un fichier de test qui appelle la vraie `plugin_tests`, `check_plugin` ou `check_tool` pose son propre
        # fichier du tour : sans cela, `check.sh --all`, qui garde son tour pendant la suite Python, le ferait
        # attendre 60 minutes.
        calls = ("check.plugin_tests(", "check.check_plugin(", "check.check_tool(")
        offenders = []
        for path in sorted((SCRIPTS / "tests").glob("test_*.py")):
            text = path.read_text(encoding="utf-8")
            if any(call in text for call in calls) and "QUEUE_LOCK" not in text:
                offenders.append(path.name)
        self.assertEqual(offenders, [])


if __name__ == "__main__":
    unittest.main()
