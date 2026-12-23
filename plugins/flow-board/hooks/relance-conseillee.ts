// La relance que Claude conseille pour un ticket qui bute après trois approches : les deux boutons du groupe, celui du
// rôle « Relance conseillée d'un bug non résolu » en premier. Claude nomme un bouton, que la personne clique : rien ici ne
// lance quoi que ce soit. Module pur : l'appelant lit le réglage au moment où il donne le texte.

import type { RoleChoice, RoleSettings } from './roles.ts'

const BUTTONS: Readonly<Record<RoleChoice, string>> = { xhigh: '« ↗ xhigh »', fable: '« ↗ Fable »' }

/** Le seul bouton conseillé pour un ticket en zone de la revue de sécurité, quel que soit le réglage. */
export const SECURITY_RELAUNCH = BUTTONS.xhigh

/** Les deux boutons, celui du réglage d'abord : « ↗ xhigh » (recommandé) ou « ↗ Fable » au défaut du rôle. */
export const relaunchButtons = (roles: RoleSettings): string => {
  const first = roles['relance-bug'].value.choice
  return `${BUTTONS[first]} (recommandé) ou ${BUTTONS[first === 'fable' ? 'xhigh' : 'fable']}`
}
