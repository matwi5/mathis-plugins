// Le mode par défaut des missions d'un projet, gardé sur le poste : la forme de son fichier, sa lecture, et le bouton qu'il
// met en tête d'une carte de lancement (`leadModeOf`) ou colore sur une mission (`isAutoButtonLead`), purs.
// Invariant (fixé par la personne) : le mode par défaut n'allume jamais l'auto d'une mission ; il ne change que le bouton
// mis en avant. Absent, il ne change rien ; illisible ou mal lu, il vaut manuel ; seul le clic de la page « Réglages »
// l'écrit. Un projet sans endroit où le garder (hors git, dossier personnel introuvable) vaut « absent ».
// D'où : une seule forme vaut, et tout écart (texte vide, JSON abîmé, valeur qui n'est pas un objet, version inconnue,
// racine absente ou d'un autre projet, mode qui n'est ni `auto` ni `manual`) rend l'état illisible ; un champ inconnu du
// code est gardé pour la réécriture ; la date du clic n'influe jamais sur l'état. La lecture sur le disque et la seule
// écriture du fichier vivent dans `default-mode-store.ts`.

import type { Run } from '../types'
import { hasBeenAuto } from './basics.ts'
import { isManualOnly, isOrdinaryCard, type LaunchCard } from './launch.ts'

/** Les deux modes qu'un clic peut garder. */
export type DefaultMode = 'auto' | 'manual'

/** La seule version que le code lit et écrit. */
const DEFAULT_MODE_VERSION = 1

/**
 * Ce que donne une lecture : `never`, aucun fichier (pas encore choisi) ; `read`, un fichier en forme, son mode et ses
 * champs inconnus du code (`extra`, gardés tels quels à la réécriture) ; `unread`, illisible, qui vaut manuel, avec sa
 * raison : `form`, un texte hors forme (`text`, à mettre de côté avant d'écrire) ; `read`, une lecture du fichier ou du
 * dépôt qui lève (moteur muet compris) ; `nowhere`, aucun endroit où garder le réglage (projet hors git, dossier personnel
 * introuvable, sa lecture qui lève comprise), qui a l'effet de « pas encore choisi ».
 */
export type DefaultModeRead =
  | { state: 'never'; extra: Record<string, unknown> }
  | { state: 'read'; mode: DefaultMode; extra: Record<string, unknown> }
  | { state: 'unread'; why: 'form'; text: string }
  | { state: 'unread'; why: 'read' }
  | { state: 'nowhere' }

/** Ce qu'a rendu le disque : rien (fichier absent) ou le texte du fichier. */
export type DefaultModeStored = { kind: 'absent' } | { kind: 'text'; text: string }

/** Les champs que le code lit et écrit ; tout autre est gardé tel quel. */
const KNOWN = new Set(['v', 'root', 'mode', 'at'])

/**
 * Lit le réglage d'après ce qu'a rendu le disque. `isOwnRoot` dit si la racine écrite est celle du projet. Un fichier
 * absent : pas encore choisi ; tout écart à la forme : illisible, avec le texte lu.
 */
export const parseDefaultMode = (stored: DefaultModeStored, isOwnRoot: (root: string) => boolean): DefaultModeRead => {
  if (stored.kind === 'absent') return { state: 'never', extra: {} }
  const text = stored.text
  const unread: DefaultModeRead = { state: 'unread', why: 'form', text }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return unread
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return unread
  const x = raw as Record<string, unknown>
  if (x.v !== DEFAULT_MODE_VERSION) return unread
  if (typeof x.root !== 'string' || !isOwnRoot(x.root)) return unread
  if (x.mode !== 'auto' && x.mode !== 'manual') return unread
  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(x)) {
    // Une clé « __proto__ » ne se garde pas : posée, elle changerait le prototype de l'objet gardé.
    if (key === '__proto__' || KNOWN.has(key)) continue
    extra[key] = value
  }
  return { state: 'read', mode: x.mode, extra }
}

/** Ce que l'écriture pose : la valeur entière, les champs inconnus du code d'abord, les connus ensuite (ils l'emportent). */
export const defaultModeRecord = (root: string, mode: DefaultMode, extra: Record<string, unknown>, at: number) => ({
  ...extra,
  v: DEFAULT_MODE_VERSION,
  root,
  mode,
  at,
})

/**
 * L'état du réglage que le relevé du COO porte, sans le texte d'un fichier hors forme : `never` (pas encore choisi),
 * `auto`, `manual`, `unread-form` (texte hors forme : un clic le met de côté puis écrit), `unread-read` (lecture
 * ratée : un clic n'écrit rien), `nowhere` (aucun endroit où le garder). Les deux `unread-…` valent manuel.
 */
export type DefaultModeState = 'never' | DefaultMode | 'unread-form' | 'unread-read' | 'nowhere'

/** L'état d'une lecture, pour le relevé et la vue. */
export const defaultModeStateOf = (r: DefaultModeRead): DefaultModeState => (r.state === 'read' ? r.mode : r.state === 'unread' ? (r.why === 'form' ? 'unread-form' : 'unread-read') : r.state)

/**
 * Le mode mis en tête d'une carte de lancement prête, d'après l'état du réglage, dans cet ordre : une carte du COO en xhigh,
 * manuel (son seul bouton) ; un réglage illisible, manuel ; pas encore choisi ou sans endroit, le mode gardé de la carte ;
 * une carte du COO gardée en manuel (sa raison l'emporte), manuel ; toute autre carte (carte du COO gardée en auto, carte
 * de rétro, carte « Pistes de rétro »), le réglage. Un relevé sans l'état (`undefined`, les lignes pures d'un test) rend
 * le mode gardé, comme avant le réglage. Ne change que l'ordre et la couleur des boutons : le clic garde le mode du bouton.
 */
export const leadModeOf = (state: DefaultModeState | undefined, card: Pick<LaunchCard, 'id' | 'start' | 'folder' | 'of' | 'mode' | 'effort'>): DefaultMode => {
  if (isManualOnly(card)) return 'manual'
  if (state === 'unread-form' || state === 'unread-read') return 'manual'
  if (state === undefined || state === 'never' || state === 'nowhere') return card.mode
  if (isOrdinaryCard(card) && card.mode === 'manual') return 'manual'
  return state
}

/**
 * Le bouton « ⚡ Auto » d'une mission est-il mis en avant (coloré) ? Seulement quand le réglage se lit « auto » et que la
 * mission a été ouverte à la main sans que son auto ait jamais été allumé : ni marque de lancement (`Run.launch`, même
 * perdue ou hors forme), ni état auto (`Run.auto`, même abîmé), lus sur le champ brut pour échouer fermé. Après un
 * allumage (coupé ou en pause), la mission porte un état auto : le bouton redevient ordinaire. Ne change que la couleur :
 * « ⚡ Auto » puis « Confirmer » restent les deux clics qui allument.
 */
export const isAutoButtonLead = (state: DefaultModeState | undefined, run: Run): boolean => state === 'auto' && isHandOpenedNeverAuto(run)

/** Une mission sans marque de lancement ni état auto, sur le champ brut : ouverte à la main, son auto jamais allumé. */
export const isHandOpenedNeverAuto = (run: Run): boolean => run.launch === undefined && !hasBeenAuto(run)
