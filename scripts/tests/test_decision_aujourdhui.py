"""Tests de l'avertissement de scripts/decision.py sur une série qui décrit le comportement d'aujourd'hui sans
aucun renvoi au code : python3 -m unittest discover -s scripts/tests.

Deux faits faux, écrits de mémoire dans une série et dans un critère, avaient fait reprendre une décision : une
phrase « aujourd'hui, telle fonction fait ceci » nomme la fonction et son fichier, et le script avertit quand une
série qui porte « aujourd'hui » n'en a aucun. L'avertissement ne change ni le code de sortie, ni ce qui est
écrit, ni l'ordre des écritures. Les dépôts jetables et le lancement du script sont ceux de test_decision.py."""

import unittest

import test_decision as base

WARNING = "Avertissement : la série décrit le comportement d'aujourd'hui sans renvoi au code"


class TodayWarningTest(unittest.TestCase):
    setUp = base.DecisionTest.setUp
    tearDown = base.DecisionTest.tearDown
    series = base.DecisionTest.series
    run_script = base.DecisionTest.run_script
    committed = base.DecisionTest.committed

    def written(self, body):
        """Lance le script sur une série de ce corps : (sa sortie, le texte commité attendu à la fin)."""
        out = self.run_script(self.file, self.series("s.md", "Constat", body), "-m", "docs: series 2")
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertIn("Série 2 : commit ", out.stdout)
        self.assertTrue(self.committed().endswith(f"{body}\n"), self.committed())
        return out

    def test_aujourd_hui_sans_renvoi_est_averti_code_0_serie_commitee(self):
        out = self.written("Le titre est lu tel quel.\n\nAujourd'hui, le mod garde la clé à chaque envoi.")
        self.assertIn(WARNING, out.stdout)
        # La ligne du fichier de la série (titre en ligne 1, ligne vide, puis le corps) et la forme attendue.
        self.assertIn("ligne 5", out.stdout)
        self.assertIn("« `nom` (`chemin`) »", out.stdout)
        self.assertIn("`chemin:ligne`", out.stdout)
        # L'avertissement suit la ligne du commit : rien n'est écrit après lui.
        self.assertLess(out.stdout.index("Série 2 : commit "), out.stdout.index(WARNING))

    def test_l_apostrophe_typographique_et_la_casse_comptent_aussi(self):
        out = self.written("AUJOURD’HUI, rien n'est gardé.")
        self.assertIn(WARNING, out.stdout)

    def test_une_paire_nom_chemin_ou_un_renvoi_chemin_ligne_fait_taire_l_avertissement(self):
        for body in ("Aujourd'hui, `mergeRun` (`hooks/model.ts`) garde la clé.",
                     "Aujourd'hui, le mod garde la clé (`hooks/model.ts:120`)."):
            with self.subTest(body=body):
                self.tearDown()
                self.setUp()
                out = self.written(body)
                self.assertNotIn(WARNING, out.stdout)

    def test_sans_aujourd_hui_ou_seulement_dans_une_citation_ou_un_bloc_de_code_rien(self):
        for body in ("Le mod garde la clé.",
                     "> « Aujourd'hui, ça marche », dit Mathis.\n\nRéponse acceptée.",
                     "La sortie :\n\n```\naujourd'hui : 3 entrées\n```\n\nRien d'autre."):
            with self.subTest(body=body):
                self.tearDown()
                self.setUp()
                out = self.written(body)
                self.assertNotIn(WARNING, out.stdout)

    def test_ce_que_renvois_py_ne_relit_pas_ne_fait_pas_taire_l_avertissement(self):
        # L'hôte d'une adresse et une paire au second terme `objet.champ` : renvois.py ne les relit pas.
        for body in ("Aujourd'hui, le serveur répond sur http://localhost:8080.",
                     "Aujourd'hui, `run` (`this.lock`) est pris."):
            with self.subTest(body=body):
                self.tearDown()
                self.setUp()
                out = self.written(body)
                self.assertIn(WARNING, out.stdout)

    def test_une_paire_coupee_par_une_fin_de_ligne_compte_comme_renvois_py_la_lit(self):
        out = self.written("Aujourd'hui, `mergeRun`\n(`hooks/model.ts`) garde la clé.")
        self.assertNotIn(WARNING, out.stdout)

    def test_un_renvoi_dans_un_bloc_de_code_ne_compte_pas(self):
        out = self.written("Aujourd'hui, le mod garde la clé.\n\n```\nhooks/model.ts:120\n```")
        self.assertIn(WARNING, out.stdout)

    def test_une_serie_refusee_pour_sa_forme_garde_son_refus_sans_avertissement(self):
        out = self.run_script(self.file, self.series("s.md", "## Série 2 — Constat", "Aujourd'hui, rien."), "-m", "docs: x")
        self.assertEqual(out.returncode, 1)
        self.assertIn("ÉCHEC", out.stderr)
        self.assertNotIn("Avertissement", out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
