// La déclaration « Livrer sans dépôt distant » d'un projet, gardée sur le poste : la forme de son fichier et sa lecture, pures.
// Invariant : « La déclaration « Livrer sans dépôt distant » d'un projet n'est écrite que par le clic de sa case, dans la
// discussion qui tient le siège du COO ; absente, illisible ou mal lue, elle vaut décochée ; son fichier n'est jamais effacé
// ni réécrit vide, et un texte hors forme est mis de côté avant d'être remplacé. »
// D'où : une seule forme vaut, et tout écart (texte vide, JSON abîmé, valeur qui n'est pas un objet, version inconnue,
// racine absente ou d'un autre projet, valeur ni vraie ni fausse) rend l'état illisible ; un champ inconnu du code est gardé
// pour la réécriture ; la date du clic n'influe jamais sur l'état. La lecture sur le disque et la seule écriture du fichier
// vivent dans `no-remote-store.ts`.

/** La seule version que le code lit et écrit. */
const NO_REMOTE_VERSION = 1

/**
 * Ce que donne une lecture : `never`, aucun fichier (jamais réglé) ; `read`, un fichier en forme, sa valeur et ses champs
 * inconnus du code (`extra`, gardés tels quels à la réécriture) ; `unread`, illisible, avec sa raison : `form`, un texte hors
 * forme (`text`, à mettre de côté avant d'écrire) ; `read`, une lecture qui lève (le fichier, le dépôt, `HOME` ou
 * `USERPROFILE`, moteur muet compris) ; `nowhere`, aucun endroit où garder la déclaration (projet hors git, dossier personnel introuvable). Seul
 * `read` avec `isOn` vaut cochée.
 */
export type NoRemoteRead =
  | { state: 'never'; extra: Record<string, unknown> }
  | { state: 'read'; isOn: boolean; extra: Record<string, unknown> }
  | { state: 'unread'; why: 'form'; text: string }
  | { state: 'unread'; why: 'read' }
  | { state: 'nowhere' }

/** Ce qu'a rendu le disque : rien (fichier absent) ou le texte du fichier. */
export type NoRemoteStored = { kind: 'absent' } | { kind: 'text'; text: string }

/** Les champs que le code lit et écrit ; tout autre est gardé tel quel. */
const KNOWN = new Set(['v', 'root', 'on', 'at'])

/**
 * Lit la déclaration d'après ce qu'a rendu le disque. `isOwnRoot` dit si la racine écrite est celle du projet. Un fichier
 * absent : jamais réglé ; tout écart à la forme : illisible, avec le texte lu.
 */
export const parseNoRemote = (stored: NoRemoteStored, isOwnRoot: (root: string) => boolean): NoRemoteRead => {
  if (stored.kind === 'absent') return { state: 'never', extra: {} }
  const text = stored.text
  const unread: NoRemoteRead = { state: 'unread', why: 'form', text }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return unread
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return unread
  const x = raw as Record<string, unknown>
  if (x.v !== NO_REMOTE_VERSION) return unread
  if (typeof x.root !== 'string' || !isOwnRoot(x.root)) return unread
  if (typeof x.on !== 'boolean') return unread
  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(x)) {
    // Une clé « __proto__ » ne se garde pas : posée, elle changerait le prototype de l'objet gardé.
    if (key === '__proto__' || KNOWN.has(key)) continue
    extra[key] = value
  }
  return { state: 'read', isOn: x.on, extra }
}

/** Ce que l'écriture pose : la valeur entière, les champs inconnus du code d'abord, les connus ensuite (ils l'emportent). */
export const noRemoteRecord = (root: string, isOn: boolean, extra: Record<string, unknown>, at: number) => ({
  ...extra,
  v: NO_REMOTE_VERSION,
  root,
  on: isOn,
  at,
})

/**
 * L'état de la déclaration sans le texte d'un fichier hors forme : `never` (jamais réglée), `on`, `off`, `unread-form`
 * (texte hors forme : un clic le met de côté puis écrit), `unread-read` (lecture ratée : un clic n'écrit rien), `nowhere`
 * (aucun endroit où la garder). Seul `on` vaut cochée.
 */
export type NoRemoteState = 'never' | 'on' | 'off' | 'unread-form' | 'unread-read' | 'nowhere'

/** L'état d'une lecture, pour la vue et ce qui décide d'après la déclaration. */
export const noRemoteStateOf = (r: NoRemoteRead): NoRemoteState => (r.state === 'read' ? (r.isOn ? 'on' : 'off') : r.state === 'unread' ? (r.why === 'form' ? 'unread-form' : 'unread-read') : r.state)
