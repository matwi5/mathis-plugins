"""La barre d'état (config/statusline.py) montre la part du quota hebdomadaire de Fable après le total (📅).

La charge de Claude Code n'a que rate_limits.seven_day : la part de Fable vient de l'endpoint d'usage de claude.ai
(entrée « weekly_scoped » de scope_key « fable » dans « limits »), gardée en cache 5 minutes dans
~/.claude/cache/statusline-usage.json. Aucun test n'appelle le vrai endpoint : le rendu part d'un cache posé dans un
HOME temporaire, et l'appel est remplacé par une fonction ou un serveur local.
"""

import http.server
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

STATUSLINE = Path(__file__).resolve().parents[2] / 'config' / 'statusline.py'

# Forme réelle de la réponse (19/12/2026), réduite aux champs utiles.
USAGE = {
    'five_hour': None,
    'seven_day': {'utilization': 10.0, 'utilization_precise': 9.8},
    'seven_day_opus': None,
    'limits': [
        {'kind': 'weekly_all', 'group': 'weekly', 'percent': 10, 'scope': None, 'percent_precise': 9.8},
        {'kind': 'weekly_scoped', 'group': 'weekly', 'percent': 13,
         'scope': {'model': {'id': None, 'display_name': 'Fable'}, 'surface': None},
         'is_active': True, 'percent_precise': 13.0, 'scope_key': 'fable'},
    ],
}


def load_module():
    spec = importlib.util.spec_from_file_location('statusline_sous_test', STATUSLINE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def run(home: Path) -> str:
    env = {**os.environ, 'HOME': str(home), 'USERPROFILE': str(home)}
    payload = {'workspace': {'current_dir': '/x/projet'}, 'model': {'id': 'claude-opus-5-5', 'display_name': 'Opus 5.5'},
               'rate_limits': {'seven_day': {'used_percentage': 8}}}
    out = subprocess.run([sys.executable, '-I', str(STATUSLINE)], input=json.dumps(payload), capture_output=True,
                         text=True, encoding='utf-8', env=env, timeout=20)
    return out.stdout


def write_cache(home: Path, cache) -> Path:
    path = home / '.claude' / 'cache' / 'statusline-usage.json'
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(cache if isinstance(cache, str) else json.dumps(cache), encoding='utf-8')
    return path


def write_credentials(home: Path, token='jeton-factice', expires_ms=None):
    oauth = {'accessToken': token}
    if expires_ms is not None:
        oauth['expiresAt'] = expires_ms
    path = home / '.claude' / '.credentials.json'
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({'claudeAiOauth': oauth}), encoding='utf-8')


class Rendu(unittest.TestCase):
    def test_fable_apres_le_total(self):
        with tempfile.TemporaryDirectory() as d:
            now = time.time()
            write_cache(Path(d), {'tried_at': now, 'ok_at': now, 'fable': 13.0})
            line = run(Path(d))
        self.assertIn('📅', line)
        self.assertIn('Fable', line)
        self.assertIn('13%', line)
        self.assertLess(line.index('📅'), line.index('Fable'))

    def test_sans_entree_fable(self):
        with tempfile.TemporaryDirectory() as d:
            now = time.time()
            write_cache(Path(d), {'tried_at': now, 'ok_at': now, 'fable': None})
            line = run(Path(d))
        self.assertIn('📅', line)
        self.assertNotIn('Fable', line)

    def test_cache_illisible(self):
        with tempfile.TemporaryDirectory() as d:
            write_cache(Path(d), '{pas du json')
            line = run(Path(d))
        self.assertIn('📅', line)
        self.assertNotIn('Fable', line)

    def test_ni_cache_ni_identifiants(self):
        with tempfile.TemporaryDirectory() as d:
            line = run(Path(d))
            self.assertFalse((Path(d) / '.claude' / 'cache').exists())
        self.assertIn('Opus 5.5', line)
        self.assertIn('📅', line)
        self.assertNotIn('Fable', line)


class Analyse(unittest.TestCase):
    def setUp(self):
        self.mod = load_module()

    def test_reponse_reelle(self):
        self.assertEqual(self.mod.fable_percent(USAGE), 13.0)

    def test_entree_absente_ou_schema_change(self):
        self.assertIsNone(self.mod.fable_percent({'limits': [USAGE['limits'][0]]}))
        self.assertIsNone(self.mod.fable_percent({'limits': None}))
        self.assertIsNone(self.mod.fable_percent([]))
        entry = dict(USAGE['limits'][1], percent_precise=None, percent=True)
        self.assertIsNone(self.mod.fable_percent({'limits': [entry]}))

    def test_percent_sans_precise(self):
        entry = dict(USAGE['limits'][1])
        del entry['percent_precise']
        self.assertEqual(self.mod.fable_percent({'limits': [entry]}), 13.0)


class Jeton(unittest.TestCase):
    def setUp(self):
        self.mod = load_module()

    def test_jeton_valide_expire_absent(self):
        now = 1_800_000_000
        with tempfile.TemporaryDirectory() as d:
            self.assertIsNone(self.mod.read_token(d, now))
            write_credentials(Path(d), expires_ms=(now + 60) * 1000)
            self.assertEqual(self.mod.read_token(d, now), 'jeton-factice')
            write_credentials(Path(d), expires_ms=(now - 60) * 1000)
            self.assertIsNone(self.mod.read_token(d, now))
            write_credentials(Path(d), token='')
            self.assertIsNone(self.mod.read_token(d, now))


class Cache(unittest.TestCase):
    def setUp(self):
        self.mod = load_module()
        self.calls = []

    def fetch_ok(self, token):
        self.calls.append(token)
        return USAGE

    def fetch_ko(self, token):
        self.calls.append(token)
        return None

    def test_appel_puis_cache(self):
        now = 1_800_000_000
        with tempfile.TemporaryDirectory() as d:
            write_credentials(Path(d))
            self.assertEqual(self.mod.fable_weekly(d, now, self.fetch_ok), 13.0)
            self.assertEqual(self.mod.fable_weekly(d, now + 60, self.fetch_ok), 13.0)
            self.assertEqual(self.calls, ['jeton-factice'])
            self.mod.fable_weekly(d, now + self.mod.USAGE_TTL, self.fetch_ok)
            self.assertEqual(len(self.calls), 2)
            leftovers = [p for p in os.listdir(Path(d) / '.claude' / 'cache') if p != 'statusline-usage.json']
            self.assertEqual(leftovers, [])

    def test_echec_note_et_derniere_valeur_gardee(self):
        now = 1_800_000_000
        with tempfile.TemporaryDirectory() as d:
            write_credentials(Path(d))
            self.mod.fable_weekly(d, now, self.fetch_ok)
            later = now + self.mod.USAGE_TTL
            self.assertEqual(self.mod.fable_weekly(d, later, self.fetch_ko), 13.0)
            # L'échec est noté : pas de nouvel appel dans les 5 minutes qui suivent.
            self.assertEqual(self.mod.fable_weekly(d, later + 60, self.fetch_ko), 13.0)
            self.assertEqual(len(self.calls), 2)
            # Au-delà de 30 minutes sans réponse, plus rien.
            self.assertIsNone(self.mod.fable_weekly(d, now + self.mod.USAGE_MAX_AGE, self.fetch_ko))

    def test_reservation_impossible_aucun_appel(self):
        # ~/.claude/cache est un fichier : la réservation ne s'écrit pas, et rien n'appelle l'endpoint.
        with tempfile.TemporaryDirectory() as d:
            write_credentials(Path(d))
            (Path(d) / '.claude' / 'cache').write_text('', encoding='utf-8')
            self.assertIsNone(self.mod.fable_weekly(d, 1_800_000_000, self.fetch_ok))
        self.assertEqual(self.calls, [])

    def test_reservation_avant_l_appel(self):
        now = 1_800_000_000
        with tempfile.TemporaryDirectory() as d:
            write_credentials(Path(d))
            booked = {}

            def fetch(token):
                path = Path(d) / '.claude' / 'cache' / 'statusline-usage.json'
                booked.update(json.loads(path.read_text(encoding='utf-8')))
                return USAGE

            self.mod.fable_weekly(d, now, fetch)
        self.assertEqual(booked.get('tried_at'), now)

    def test_sans_jeton_aucun_appel(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertIsNone(self.mod.fable_weekly(d, 1_800_000_000, self.fetch_ok))
        self.assertEqual(self.calls, [])


class Appel(unittest.TestCase):
    def test_en_tetes_et_lecture(self):
        seen = {}

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                seen['auth'] = self.headers.get('Authorization')
                seen['beta'] = self.headers.get('anthropic-beta')
                body = json.dumps(USAGE).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = http.server.HTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=server.handle_request, daemon=True).start()
        try:
            url = f'http://127.0.0.1:{server.server_port}/api/oauth/usage'
            usage = load_module().fetch_usage('jeton-factice', url=url, timeout=5)
        finally:
            server.server_close()
        self.assertEqual(seen, {'auth': 'Bearer jeton-factice', 'beta': 'oauth-2025-04-20'})
        self.assertEqual(load_module().fable_percent(usage), 13.0)

    def test_redirection_jamais_suivie(self):
        hits = []

        class Target(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                hits.append(self.headers.get('Authorization'))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps(USAGE).encode())

            def log_message(self, *args):
                pass

        target = http.server.HTTPServer(('127.0.0.1', 0), Target)

        class Redirect(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(302)
                self.send_header('Location', f'http://127.0.0.1:{target.server_port}/ailleurs')
                self.end_headers()

            def log_message(self, *args):
                pass

        server = http.server.HTTPServer(('127.0.0.1', 0), Redirect)
        threading.Thread(target=server.handle_request, daemon=True).start()
        target.timeout = 2
        threading.Thread(target=target.handle_request, daemon=True).start()
        try:
            url = f'http://127.0.0.1:{server.server_port}/api/oauth/usage'
            usage = load_module().fetch_usage('jeton-factice', url=url, timeout=5)
        finally:
            server.server_close()
            target.server_close()
        self.assertIsNone(usage)
        self.assertEqual(hits, [])

    def test_echec_rend_none(self):
        self.assertIsNone(load_module().fetch_usage('jeton-factice', url='http://127.0.0.1:9/', timeout=1))


if __name__ == '__main__':
    unittest.main()
