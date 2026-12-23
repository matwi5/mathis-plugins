// Les rôles de flow-board (qui fait quoi : COO, manager, workers, revues, spécialistes), le modèle et l'effort de chacun
// par défaut, et la lecture, pure, des deux fichiers qui les changent sur ce poste. Aucun import : la suite Node et le
// moteur lisent ce module tel quel.
// Invariant (fixé par la personne) : une valeur lue dans un fichier n'atteint jamais une commande ni une requête si elle
// n'est pas, mot pour mot, dans une des listes fermées ci-dessous ; fichier absent, illisible ou valeur inconnue : le rôle
// prend son défaut, jamais autre chose, et la page le signale. D'où : ce qui sort d'ici est une constante de ces listes,
// jamais la chaîne lue. Ce qu'un clic change est dans `roles-edit.ts`, le disque dans
// `roles-store.ts`.

/** Les modèles qu'un rôle peut prendre : des noms courts, que le moteur résout lui-même vers leur dernière version. */
export const ROLE_MODELS = ['opus', 'sonnet', 'haiku', 'fable'] as const
/** Les efforts qu'un rôle peut prendre ; `max` n'en est pas. */
export const ROLE_EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const
/** Les deux boutons entre lesquels choisit la relance conseillée, chacun nommé par sa valeur des listes ci-dessus. */
export const ROLE_CHOICES = ['xhigh', 'fable'] as const satisfies readonly (RoleEffort | RoleModel)[]

export type RoleModel = (typeof ROLE_MODELS)[number]
export type RoleEffort = (typeof ROLE_EFFORTS)[number]
export type RoleChoice = (typeof ROLE_CHOICES)[number]

/** Les trois formes d'un rôle : modèle et effort ; effort seul, posé comme un minimum ; choix d'un bouton. */
export type RoleValues = {
  full: { model: RoleModel; effort: RoleEffort }
  floor: { effort: RoleEffort }
  choice: { choice: RoleChoice }
}
export type RoleForm = keyof RoleValues
export type RoleValue = RoleValues[RoleForm]

type RoleRow = { [F in RoleForm]: { id: string; section: string; label: string; form: F; default: RoleValues[F] } }[RoleForm]

const LEAD = 'COO et manager'
const WORKERS = 'Workers'
export const REVIEWS = 'Revues'
export const SPECIALISTS = 'Spécialistes'

/** Les trente et un rôles, dans l'ordre de la page « Réglages » : id stable (la clé des fichiers), titre, libellé, forme, défaut. */
export const ROLES = [
  { id: 'coo', section: LEAD, label: 'COO', form: 'full', default: { model: 'opus', effort: 'medium' } },
  { id: 'cadrage-manuel', section: LEAD, label: 'Manager, cadrage d\'une mission en manuel', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'cadrage-auto', section: LEAD, label: 'Manager, cadrage d\'une mission en auto', form: 'full', default: { model: 'opus', effort: 'xhigh' } },
  { id: 'suivi-groupes', section: LEAD, label: 'Manager, suivi des groupes', form: 'full', default: { model: 'opus', effort: 'medium' } },
  { id: 'manager-autres', section: LEAD, label: 'Manager, autres phases', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'worker-ordinaire', section: WORKERS, label: 'Worker de groupe', form: 'full', default: { model: 'opus', effort: 'medium' } },
  { id: 'worker-conception', section: WORKERS, label: 'Worker de groupe, choix de conception ou plusieurs modules', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'worker-sans-logique', section: WORKERS, label: 'Worker d\'un groupe sans logique', form: 'full', default: { model: 'opus', effort: 'medium' } },
  { id: 'relance-xhigh', section: WORKERS, label: 'Groupe relancé par « ↗ xhigh »', form: 'full', default: { model: 'opus', effort: 'xhigh' } },
  { id: 'relance-fable', section: WORKERS, label: 'Groupe relancé par « ↗ Fable »', form: 'full', default: { model: 'fable', effort: 'high' } },
  { id: 'diagnostic', section: WORKERS, label: 'Worker de diagnostic de bug', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'diagnostic-2', section: WORKERS, label: 'Worker de diagnostic, seconde tentative', form: 'full', default: { model: 'opus', effort: 'xhigh' } },
  { id: 'retro-pistes', section: WORKERS, label: 'Worker de rétro ou de pistes', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'ticket-sensible', section: WORKERS, label: 'Pendant un ticket en zone sensible', form: 'floor', default: { effort: 'high' } },
  { id: 'ticket-jugement', section: WORKERS, label: 'Pendant un ticket de jugement', form: 'floor', default: { effort: 'xhigh' } },
  { id: 'ticket-design', section: WORKERS, label: 'Pendant un ticket de design', form: 'floor', default: { effort: 'high' } },
  { id: 'relance-bug', section: WORKERS, label: 'Relance conseillée d\'un bug non résolu', form: 'choice', default: { choice: 'xhigh' } },
  { id: 'relecteur-ticket', section: REVIEWS, label: 'Relecteur d\'un ticket hors zone sensible', form: 'full', default: { model: 'opus', effort: 'medium' } },
  { id: 'relecteur-sensible', section: REVIEWS, label: 'Relecteur d\'un ticket sensible (axe Spec)', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'passe-bogues', section: REVIEWS, label: 'Passe « bogues »', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'revue-groupe', section: REVIEWS, label: 'Revue de groupe', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'relecture-fond-forme', section: REVIEWS, label: 'Relecture du fond et de la forme', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'revue-securite', section: REVIEWS, label: 'Revue de sécurité', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'consultant', section: SPECIALISTS, label: 'Consultant', form: 'full', default: { model: 'fable', effort: 'medium' } },
  { id: 'consultant-sonnet', section: SPECIALISTS, label: 'Consultant, depuis une discussion sur Sonnet', form: 'full', default: { model: 'opus', effort: 'high' } },
  { id: 'explorateur', section: SPECIALISTS, label: 'Explorateur', form: 'full', default: { model: 'sonnet', effort: 'medium' } },
  { id: 'explorateur-liens', section: SPECIALISTS, label: 'Explorateur, quand il a manqué des liens entre modules', form: 'full', default: { model: 'sonnet', effort: 'high' } },
  { id: 'recherche', section: SPECIALISTS, label: 'Recherche de documentation', form: 'full', default: { model: 'sonnet', effort: 'medium' } },
  { id: 'guide-claude-code', section: SPECIALISTS, label: 'Questions sur Claude Code', form: 'full', default: { model: 'sonnet', effort: 'medium' } },
  { id: 'implementation', section: SPECIALISTS, label: 'Implémentation déléguée', form: 'full', default: { model: 'opus', effort: 'medium' } },
  { id: 'implementation-difficile', section: SPECIALISTS, label: 'Implémentation déléguée, bug difficile ou tests qui échouent', form: 'full', default: { model: 'opus', effort: 'high' } },
] as const satisfies readonly RoleRow[]

export type Role = (typeof ROLES)[number]
export type RoleId = Role['id']
/** La valeur d'un rôle, dans sa forme : `RoleValueOf<'coo'>` a un modèle et un effort, `RoleValueOf<'ticket-design'>` un effort seul. */
export type RoleValueOf<I extends RoleId> = RoleValues[Extract<Role, { id: I }>['form']]

/** La seule version que le code sait lire et écrire. */
export const ROLES_VERSION = 1
/** La taille d'un fichier au-delà de laquelle il n'est pas lu : celle que le moteur refuse de rendre en une lecture. */
export const ROLES_FILE_MAX = 4 * 1024 * 1024
/** Une date qui dépasse l'heure du poste de plus que cela est écartée : forgée, ou d'une horloge déréglée. */
const FUTURE_MAX_MS = 86_400_000

/** Ce qu'a rendu le disque : rien (absence confirmée), une lecture ratée, un fichier trop gros pour être lu, ou son texte. */
export type RolesStored = { kind: 'absent' } | { kind: 'unread' } | { kind: 'huge' } | { kind: 'text'; text: string }

/**
 * Un des deux fichiers, lu : `absent` ; `read`, ses entrées telles que `JSON.parse` les rend, pas encore jugées ;
 * `form`, un texte hors forme ; `unread`, une lecture ratée ; `newer`, écrit par une version plus récente.
 */
export type RolesFile = { state: 'absent' | 'form' | 'unread' | 'newer' } | { state: 'read'; entries: Record<string, unknown> }

export const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** Lit un des deux fichiers d'après ce qu'a rendu le disque : une seule forme vaut, chaque entrée se juge ensuite. */
export const parseRolesFile = (stored: RolesStored): RolesFile => {
  if (stored.kind === 'huge') return { state: 'form' }
  if (stored.kind !== 'text') return { state: stored.kind }
  if (stored.text.length > ROLES_FILE_MAX) return { state: 'form' }
  let raw: unknown
  try {
    raw = JSON.parse(stored.text)
  } catch {
    return { state: 'form' }
  }
  if (!isObject(raw)) return { state: 'form' }
  if (typeof raw.v === 'number' && raw.v > ROLES_VERSION) return { state: 'newer' }
  if (raw.v !== ROLES_VERSION || !isObject(raw.roles)) return { state: 'form' }
  return { state: 'read', entries: raw.roles }
}

/** La constante d'une liste fermée égale, mot pour mot, à une valeur lue ; undefined pour toute autre valeur. */
const constantOf = <T extends string>(list: readonly T[], value: unknown): T | undefined => list.find(item => item === value)

/** La date d'une entrée en millisecondes, dans la seule forme `AAAA-MM-JJTHH:MM:SS.mmmZ` ; null sinon. */
const dateOf = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null
  const at = Date.parse(value)
  // Un jour ou une heure qui n'existent pas (le 30 février) se liraient comme une autre date.
  return Number.isFinite(at) && new Date(at).toISOString() === value ? at : null
}

const isTooFar = (at: number, now: number): boolean => at > now + FUTURE_MAX_MS

/**
 * La date d'une entrée brute qu'un clic doit dépasser : null quand elle ne se lit pas ou qu'elle est écartée, trop loin
 * dans le futur.
 */
export const entryDate = (raw: unknown, now: number): number | null => {
  const at = isObject(raw) ? dateOf(raw.at) : null
  return at === null || isTooFar(at, now) ? null : at
}

/** Une entrée jugée : retour au défaut (`value` null) ou valeur du rôle, avec sa date ; ou écartée, avec sa raison. */
export type RoleEntry = { at: number; value: RoleValue | null } | { flaw: RoleFlaw }
/** Pourquoi une entrée est écartée : une valeur, une forme ou une date qui ne se lit pas ; une date trop loin dans le futur. */
export type RoleFlaw = 'value' | 'future'

/** Juge une entrée brute d'un rôle : exactement les champs de sa forme, chaque valeur dans sa liste ; ce qui sort est une constante. */
export const readEntry = (role: Role, raw: unknown, now: number): RoleEntry => {
  const flaw: RoleEntry = { flaw: 'value' }
  if (!isObject(raw)) return flaw
  const at = dateOf(raw.at)
  if (at === null) return flaw
  const has = (...keys: string[]): boolean => Object.keys(raw).length === keys.length + 1 && keys.every(key => Object.hasOwn(raw, key))
  const model = constantOf(ROLE_MODELS, raw.model)
  const effort = constantOf(ROLE_EFFORTS, raw.effort)
  const choice = constantOf(ROLE_CHOICES, raw.choice)
  let value: RoleValue | null
  if (has('default') && raw.default === true) value = null
  else if (role.form === 'full' && has('model', 'effort') && model && effort) value = { model, effort }
  else if (role.form === 'floor' && has('effort') && effort) value = { effort }
  else if (role.form === 'choice' && has('choice') && choice) value = { choice }
  else return flaw
  return isTooFar(at, now) ? { flaw: 'future' } : { at, value }
}

/** Le texte d'une entrée qui départage deux entrées de même date : ses clés triées, sans espace. */
const entryText = (raw: unknown): string => JSON.stringify(raw, Object.keys(raw as object).sort())

/** Des deux entrées d'un rôle (chacune absente ou brute), celle qui vaut : son côté et sa valeur ; ou la raison du défaut. */
export type RoleWinner = { side: 'here' | 'received'; at: number; value: RoleValue | null } | { flaw: RoleFlaw } | null

/**
 * Le rapprochement des deux entrées d'un rôle, celle du poste et celle reçue de la synchro : la plus récente gagne ; à
 * date égale, un retour au défaut, sinon l'entrée dont le texte vient en premier : le même départage sur tous les postes
 * (ses cas, `tests/rapprochement-roles.json`, sont écrits pour être rejoués par tout programme qui rapproche ces fichiers). Une entrée écartée, d'un côté ou de
 * l'autre, met le rôle au défaut, l'autre entrée fût-elle valide : « valeur inconnue : le rôle prend son défaut ».
 */
export const pickEntry = (role: Role, here: unknown, received: unknown, now: number): RoleWinner => {
  const a = here === undefined ? null : readEntry(role, here, now)
  const b = received === undefined ? null : readEntry(role, received, now)
  if (a && 'flaw' in a) return a
  if (b && 'flaw' in b) return b
  if (!b) return a && { side: 'here', ...a }
  if (!a) return { side: 'received', ...b }
  const isHere = a.at !== b.at ? a.at > b.at : (a.value === null) !== (b.value === null) ? a.value === null : entryText(here) <= entryText(received)
  return isHere ? { side: 'here', ...a } : { side: 'received', ...b }
}

/**
 * Le réglage d'un rôle et sa provenance : `default`, jamais changé ou revenu au défaut ; `here`, changé sur ce poste ;
 * `received`, reçu de la synchro ; `unread`, le défaut faute de valeur lisible (`flaw` : l'entrée écartée de ce rôle ;
 * sans `flaw`, aucun rôle ne se lit, et `RolesState` dit pourquoi) ; `fableOff`, le défaut faute de Fable (`withoutFable`).
 */
export type RoleSetting<V extends RoleValue = RoleValue> = { value: V; from: 'default' | 'here' | 'received' | 'unread' | 'fableOff'; flaw?: RoleFlaw }

/**
 * L'état de la lecture : `ok` ; `here` ou `received`, le fichier qui ne se lit pas (`here` aussi quand l'horloge ne répond
 * pas : aucune date ne se juge) ; `newer`, un des deux fichiers écrit par une version plus récente ; `nowhere`, un poste
 * sans endroit où garder le réglage. Hors de `ok`, tous les rôles sont au défaut.
 */
export type RolesState = 'ok' | 'here' | 'received' | 'newer' | 'nowhere'
/** Le réglage en vigueur de chaque rôle, que l'appelant relit à chaque requête et à chaque consigne. */
export type RoleSettings = { [I in RoleId]: RoleSetting<RoleValueOf<I>> }
export type RolesRead = { state: RolesState; settings: RoleSettings }

/** Chaque rôle avec le réglage que `of` lui donne : la table des rôles, relue en entier. */
const eachRole = (of: (role: Role) => RoleSetting): RoleSettings => Object.fromEntries(ROLES.map(role => [role.id, of(role)])) as RoleSettings

/** Une valeur qui demande Fable, par son modèle ou par le bouton qu'elle choisit. */
const isOnFable = (value: RoleValue): boolean => ('model' in value && value.model === 'fable') || ('choice' in value && value.choice === 'fable')

/**
 * Le réglage quand Fable est indisponible : chaque rôle qui vaut Fable prend son défaut, modèle et effort ;
 * `relance-fable`, dont le défaut est Fable, prend le réglage de `relance-xhigh`, ou le défaut de celui-ci s'il vaut
 * lui-même Fable. Le consultant, l'autre rôle dont le défaut est Fable, garde sa valeur : son lancement raté a sa propre
 * règle. Appliqué deux fois, il rend la même chose.
 */
export const withoutFable = (settings: RoleSettings): RoleSettings => {
  const settled = (role: Role): RoleSetting => {
    const own: RoleSetting = settings[role.id]
    if (!isOnFable(own.value)) return own
    if (!isOnFable(role.default)) return { value: role.default, from: 'fableOff' }
    if (role.id !== 'relance-fable') return own
    const relaunch = ROLES.find(r => r.id === 'relance-xhigh')!
    return { value: settled(relaunch).value, from: 'fableOff' }
  }
  return eachRole(settled)
}

/** L'entrée brute d'un rôle, connu ou non de cette version, dans un des deux fichiers ; undefined quand il n'en a pas. */
export const entryOf = (file: RolesFile, id: string): unknown => (file.state === 'read' && Object.hasOwn(file.entries, id) ? file.entries[id] : undefined)

/** Tous les rôles au défaut, faute de pouvoir lire le réglage. */
export const unreadRoles = (state: Exclude<RolesState, 'ok'>): RolesRead => ({ state, settings: eachRole(role => ({ value: role.default, from: 'unread' })) })

/** Le réglage en vigueur de chaque rôle d'après les deux fichiers et l'heure du poste ; un fichier qui ne se lit pas les met tous au défaut. */
export const settleRoles = (here: RolesFile, received: RolesFile, now: number): RolesRead => {
  if (here.state === 'newer' || received.state === 'newer') return unreadRoles('newer')
  if (here.state === 'form' || here.state === 'unread') return unreadRoles('here')
  if (received.state === 'form' || received.state === 'unread') return unreadRoles('received')
  return {
    state: 'ok',
    settings: eachRole(role => {
      const winner = pickEntry(role, entryOf(here, role.id), entryOf(received, role.id), now)
      if (winner === null) return { value: role.default, from: 'default' }
      if ('flaw' in winner) return { value: role.default, from: 'unread', flaw: winner.flaw }
      return winner.value === null ? { value: role.default, from: 'default' } : { value: winner.value, from: winner.side }
    }),
  }
}

/** Les défauts de la table des rôles : ce que prennent les fonctions du mod sans réglage lu. */
export const DEFAULT_ROLES: RoleSettings = settleRoles({ state: 'absent' }, { state: 'absent' }, 0).settings
