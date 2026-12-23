"""Tests de l'arrêt de `check.py` sur un signal (scripts/check.py, `on_stop`, `run`, `stop_command`) : à un
signal d'arrêt comme au dépassement du délai d'une commande `claude plugin test`, la commande reçoit SIGTERM,
puis SIGKILL après une attente bornée, et rien d'autre n'est lancé. python3 -m unittest discover -s scripts/tests.

Les vrais processus passent par un pilote (`DRIVER`) qui importe `check`, pose ses gestionnaires de signaux
comme le lancement du script (bloc `__main__`), raccourcit l'attente bornée et lance des commandes par le vrai `step` : un faux `claude` (`FAKE`)
qui lance un enfant et l'arrête à SIGTERM, comme le vrai (mesure de la série 5 de la mission), ou qui ignore
SIGTERM (« sourd »)."""

import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPTS))
import check  # noqa: E402

POSIX = os.name == "posix"

# Le faux `claude` : `<faux> plugin test <dossier d'état> <mode>`. Il note dans le dossier d'état le pid de
# son enfant (une ligne par lancement) et, pour un second lancement, si l'enfant du premier vivait encore ;
# à SIGTERM, il arrête son enfant et finit, sauf en mode « sourd », qui ignore SIGTERM.
FAKE = r'''
import os, signal, sys, time
state, mode, child = sys.argv[3], sys.argv[4], None

def stop(*_):
    if child is not None:
        child.terminate()
        child.wait()
    sys.exit(143)

# Le gestionnaire d'abord : un SIGTERM arrivé pendant le démarrage arrête quand même proprement.
signal.signal(signal.SIGTERM, signal.SIG_IGN if mode == "sourd" else stop)
import subprocess
from pathlib import Path
state = Path(state)
children = state / "enfants"
before = [int(p) for p in children.read_text().split()] if children.exists() else []
for pid in before:
    try:
        os.kill(pid, 0)
        verdict = "précédent vivant"
    except ProcessLookupError:
        verdict = "précédent mort"
    with open(state / "relances", "a") as f:
        f.write(verdict + "\n")
child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"])
with open(state / "claudes", "a") as f:
    f.write(f"{os.getpid()}\n")
with open(children, "a") as f:
    f.write(f"{child.pid}\n")
print("lancé", flush=True)
time.sleep(120)
'''

# Le pilote : `<dossier des scripts> <faux claude> <dossier d'état> <mode> <délai> <attente bornée> [<fichier du tour>]`.
# Il lance par le vrai `step` le faux `claude`, puis une seconde commande (« seconde commande ») qui ne doit
# jamais partir après un arrêt ; avec un fichier du tour, il prend d'abord le tour de la file d'attente.
DRIVER = r'''
import sys
from pathlib import Path
scripts, fake, state, mode, timeout, wait = sys.argv[1:7]
OTHER = ("import os, sys, time\n"
         "with open(sys.argv[1] + '/enfants', 'a') as f:\n"
         "    f.write(str(os.getpid()) + '\\n')\n"
         "time.sleep(120)\n")
sys.path.insert(0, scripts)
import check
check.STOP_WAIT = float(wait)
check.install_stop()
try:
    if len(sys.argv) > 7:
        check.QUEUE_LOCK, check.QUEUE_POLL = Path(sys.argv[7]), 0.05
        print("attente du tour", flush=True)
        check.take_turn()
        print("tour pris", flush=True)
    if mode == "autre":
        # Une autre commande que `claude plugin test` : arrêtée comme par une interruption clavier.
        check.step("autre commande", [sys.executable, "-c", OTHER, state], float(timeout))
    else:
        check.step("claude plugin test essai", [fake, "plugin", "test", state, mode], float(timeout))
    check.step("seconde commande", [sys.executable, "-c", "pass"], 30)
except check.Failed as err:
    print("ÉCHEC : " + str(err), flush=True)
    sys.exit(1)
except check.Stopped as stop:
    sys.exit(check.report_stop(stop))
print("fini", flush=True)
'''

RAW_HOLDER = ("import fcntl, sys, time\n"
              "f = open(sys.argv[1], 'a+')\n"
              "fcntl.flock(f, fcntl.LOCK_EX)\n"
              "print('tenu', flush=True)\n"
              "time.sleep(60)\n")


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


@unittest.skipUnless(POSIX, "signaux POSIX (SIGTERM, SIGHUP) et faux claude : l'arrêt propre n'est pas couvert sous Windows")
class StopTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="test-arret-")).resolve()
        self.state = self.tmp / "etat"
        self.state.mkdir()
        self.fake = self.tmp / "faux-claude.py"
        # Lancé directement (`<faux> plugin test …`), comme le vrai `claude`, pour que `run` le reconnaisse.
        self.fake.write_text(f"#!{sys.executable}\n" + FAKE, encoding="utf-8")
        self.fake.chmod(0o755)
        self.procs = []
        self.addCleanup(self.cleanup)

    def cleanup(self):
        for pid in self.children():
            if alive(pid):
                os.kill(pid, signal.SIGKILL)
        for proc in self.procs:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            if proc.stdout:
                proc.stdout.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def children(self):
        path = self.state / "enfants"
        return [int(p) for p in path.read_text().split()] if path.exists() else []

    def start(self, mode="poli", timeout="60", wait="10", lock=None):
        proc = subprocess.Popen([sys.executable, "-c", DRIVER, str(SCRIPTS), str(self.fake), str(self.state), mode,
                                 timeout, wait] + ([str(lock)] if lock else []),
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8")
        self.procs.append(proc)
        return proc

    def wait_children(self, count=1):
        deadline = time.monotonic() + 30
        while len(self.children()) < count and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertEqual(len(self.children()), count)

    def finish(self, proc, timeout=60):
        out, _ = proc.communicate(timeout=timeout)
        return proc.returncode, out

    def test_un_signal_d_arret_arrete_la_commande_et_son_enfant_puis_rien_d_autre(self):
        for name in ("SIGTERM", "SIGINT", "SIGHUP"):
            with self.subTest(signal=name):
                (self.state / "enfants").unlink(missing_ok=True)
                driver = self.start()
                self.wait_children()
                [child] = self.children()
                driver.send_signal(getattr(signal, name))
                code, out = self.finish(driver)
                self.assertNotEqual(code, 0, out)
                self.assertEqual(code, 128 + getattr(signal, name), out)
                self.assertIn(f"check.py : arrêt demandé ({name}) ; commande en cours arrêtée, rien d'autre lancé", out)
                self.assertNotIn("Traceback", out)
                self.assertNotIn("seconde commande", out)
                self.assertFalse(alive(child))
                # Le faux claude lui-même a fini (`run` l'a attendu), et n'a été lancé qu'une fois.
                [claude] = [int(p) for p in (self.state / "claudes").read_text().split()]
                self.assertFalse(alive(claude))
                (self.state / "claudes").unlink()

    def test_un_signal_pendant_une_autre_commande_l_arrete_et_rien_d_autre(self):
        driver = self.start(mode="autre")
        self.wait_children()
        [other] = self.children()
        driver.send_signal(signal.SIGTERM)
        code, out = self.finish(driver)
        self.assertEqual(code, 128 + signal.SIGTERM, out)
        self.assertIn("check.py : arrêt demandé (SIGTERM) ; commande en cours arrêtée, rien d'autre lancé", out)
        self.assertNotIn("Traceback", out)
        self.assertNotIn("seconde commande", out)
        self.assertFalse(alive(other))

    def test_au_depassement_du_delai_l_enfant_de_la_premiere_commande_est_mort_avant_la_relance(self):
        code, out = self.finish(self.start(timeout="3"))
        self.assertEqual(code, 1, out)
        self.assertIn("pas fini en 3.0 s", out)
        self.assertIn("deux dépassements de délai", out)
        self.assertEqual((self.state / "relances").read_text(), "précédent mort\n")
        self.assertFalse(any(alive(pid) for pid in self.children()))

    def test_une_commande_sourde_a_sigterm_est_tuee_apres_l_attente_bornee(self):
        driver = self.start(mode="sourd", wait="0.5")
        self.wait_children()
        started = time.monotonic()
        driver.send_signal(signal.SIGTERM)
        code, out = self.finish(driver)
        self.assertLess(time.monotonic() - started, 10)
        self.assertEqual(code, 128 + signal.SIGTERM, out)
        self.assertIn("commande en cours arrêtée, rien d'autre lancé", out)
        self.assertNotIn("Traceback", out)
        # Tuée net, la commande laisse son enfant (limite connue) : il vit encore, le nettoyage le tue.
        [child] = self.children()
        self.assertTrue(alive(child))

    def test_un_signal_pendant_l_attente_du_tour_ne_lance_rien(self):
        lock = self.tmp / "check-suites.lock"
        holder = subprocess.Popen([sys.executable, "-c", RAW_HOLDER, str(lock)], stdout=subprocess.PIPE, text=True)
        self.procs.append(holder)
        self.assertEqual(holder.stdout.readline().strip(), "tenu")
        driver = self.start(lock=lock)
        self.assertEqual(driver.stdout.readline().strip(), "attente du tour")
        time.sleep(0.3)
        driver.send_signal(signal.SIGTERM)
        code, out = self.finish(driver)
        self.assertEqual(code, 128 + signal.SIGTERM, out)
        self.assertIn("check.py : arrêt demandé (SIGTERM) ; rien d'autre lancé", out)
        self.assertNotIn("tour pris", out)
        self.assertNotIn("Traceback", out)
        self.assertEqual(self.children(), [])


class LaunchEdgesTest(unittest.TestCase):
    """Les bords du lancement d'une commande `claude plugin test` (`gentle_run`), dans ce processus, `Popen` remplacé."""

    def setUp(self):
        patcher = mock.patch.object(check, "STOP", None)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_un_signal_differe_pendant_un_lancement_rate_n_est_pas_perdu(self):
        def failing_popen(*args, **kwargs):
            # Le gestionnaire, pendant `Popen`, n'a fait que noter le signal (`LAUNCHING`).
            self.assertTrue(check.LAUNCHING)
            check.STOP = "SIGTERM"
            raise FileNotFoundError(2, "No such file or directory", "claude")
        with mock.patch.object(check.subprocess, "Popen", failing_popen), self.assertRaises(check.Stopped) as raised:
            check.run(["claude", "plugin", "test", "dossier"], 5)
        self.assertEqual(raised.exception.name, "SIGTERM")
        self.assertFalse(check.LAUNCHING)

    def fake(self, answers):
        """Un faux `Popen` dont chaque `communicate` joue la réponse suivante (une exception à lever, ou une
        fonction à appeler), puis rend des tubes vides ; il note les signaux reçus dans `self.sent`."""
        self.sent, test = [], self

        class Proc:
            stdout = stderr = None
            returncode = None

            def poll(self):
                return self.returncode

            def communicate(self, timeout=None):
                answer = answers.pop(0) if answers else None
                if isinstance(answer, BaseException):
                    raise answer
                if callable(answer):
                    answer()
                self.returncode = 0
                return "", ""

            def terminate(self):
                test.sent.append("SIGTERM")

            def kill(self):
                test.sent.append("SIGKILL")

            def wait(self):
                self.returncode = -9
        return lambda *a, **k: Proc()

    def test_une_erreur_de_lecture_des_tubes_reste_un_echec_ordinaire(self):
        # Une fois, puis à chaque lecture : la commande est arrêtée (SIGTERM, puis SIGKILL) et l'échec rend 127.
        for answers in ([OSError(5, "Input/output error")], [OSError(5, "Input/output error")] * 3):
            with self.subTest(errors=len(answers)), mock.patch.object(check.subprocess, "Popen", self.fake(answers)):
                code, out = check.run(["claude", "plugin", "test", "dossier"], 5)
                self.assertEqual((code, out), (127, "[Errno 5] Input/output error"))
                self.assertEqual(self.sent[0], "SIGTERM")
        self.assertEqual(self.sent, ["SIGTERM", "SIGKILL"])
        # Sans `plugin test`, `run` reste celui d'avant : une commande absente rend 127.
        self.assertEqual(check.run(["commande-absente-du-poste"], 5)[0], 127)

    def test_un_signal_pendant_l_arret_d_une_commande_n_empeche_pas_sigkill(self):
        def signal_now():
            # Le gestionnaire, pendant l'attente bornée de l'arrêt : il note le signal et lève.
            check.STOP = "SIGINT"
            raise check.Stopped("SIGINT")
        answers = [OSError(5, "Input/output error"), signal_now, subprocess.TimeoutExpired("claude", 0.1)]
        with mock.patch.object(check.subprocess, "Popen", self.fake(answers)), \
                mock.patch.object(check, "STOP_WAIT", 0.1), self.assertRaises(check.Stopped) as raised:
            check.run(["claude", "plugin", "test", "dossier"], 5)
        self.assertEqual(self.sent, ["SIGTERM", "SIGKILL"])
        self.assertTrue(raised.exception.command)

class CleanupTest(unittest.TestCase):
    """Le dossier temporaire d'une copie (`temp_dir`) s'efface entier, même quand le signal d'arrêt tombe
    pendant son effacement : rien ne reste sur le disque, et l'arrêt suit son cours."""

    def setUp(self):
        patcher = mock.patch.object(check, "STOP", None)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_un_signal_pendant_l_effacement_d_une_copie_ne_la_laisse_pas_sur_le_disque(self):
        real_rmtree, calls = shutil.rmtree, []

        def signalled_rmtree(path, *args, **kwargs):
            calls.append(path)
            if len(calls) == 1:
                # Le premier fichier effacé, puis le gestionnaire, qui note le signal et lève.
                next(Path(path).iterdir()).unlink()
                check.STOP = "SIGTERM"
                raise check.Stopped("SIGTERM")
            return real_rmtree(path, *args, **kwargs)
        patcher = mock.patch.object(check.shutil, "rmtree", signalled_rmtree)
        try:
            with self.assertRaises(check.Stopped) as raised:
                with check.temp_dir("check-essai-") as tmp:
                    for name in ("a", "b", "c"):
                        (tmp / name).write_text(name)
                    patcher.start()
        finally:
            patcher.stop()
        self.assertEqual(len(calls), 2)
        self.assertEqual(raised.exception.name, "SIGTERM")
        self.assertFalse(tmp.exists(), "la copie est restée sur le disque")

    def test_un_signal_pendant_la_copie_l_efface_aussi(self):
        with self.assertRaises(check.Stopped):
            with check.temp_dir("check-essai-") as tmp:
                (tmp / "a").write_text("a")
                check.STOP = "SIGINT"
                raise check.Stopped("SIGINT")
        self.assertFalse(tmp.exists(), "la copie est restée sur le disque")


class SignatureTest(unittest.TestCase):
    def test_un_signal_ignore_reste_ignore(self):
        # Un `check.py` lancé avec SIGHUP ignoré (nohup) le garde ignoré.
        if not POSIX:
            self.skipTest("SIGHUP : POSIX seulement")
        saved = {name: signal.getsignal(getattr(signal, name)) for name in check.STOP_SIGNALS}
        try:
            signal.signal(signal.SIGHUP, signal.SIG_IGN)
            check.install_stop()
            self.assertIs(signal.getsignal(signal.SIGHUP), signal.SIG_IGN)
            self.assertIs(signal.getsignal(signal.SIGTERM), check.on_stop)
        finally:
            for name, handler in saved.items():
                signal.signal(getattr(signal, name), handler)


if __name__ == "__main__":
    unittest.main()
