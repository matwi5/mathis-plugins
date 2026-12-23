// La section « Modèles et efforts » de la page « Réglages » du COO : ses lignes, ce qu'elle garde ouvert, et ses clics. Elle
// montre ce que rend le lecteur de `roles-store.ts` et n'écrit que par `writeRoles`, son seul écrivain. Textes validés par la
// personne.

import { C } from './catalog.ts'
import type { CooAction, CooPart, CooRow } from './coo-view.tsx'
import { SEAT_LOST } from './default-mode-store.ts'
import { ROLES, ROLE_CHOICES, ROLE_EFFORTS, ROLE_MODELS, type Role, type RoleId, type RoleModel, type RoleValue, type RolesRead, type RolesState } from './roles.ts'
import type { RoleChange } from './roles-edit.ts'
import { loadRoles, rolesEngine, writeRoles, type RolesWritten } from './roles-store.ts'

/** Une demande qui attend « Confirmer » : tout remettre au défaut, ou réparer le fichier du poste. */
type RolesAsk = 'all' | 'repair'

/** Ce que montre la section : le réglage relu à l'instant, un Claude Code trop ancien pour écrire, la ligne ouverte et la demande qui valent encore. */
export type CooRoles = { read: RolesRead; isOld: boolean; open?: RoleId; ask?: RolesAsk }

/** Un clic de la section ; `set` ne porte que le champ cliqué. */
export type RolesDo =
  | { kind: 'open'; role: RoleId }
  | { kind: 'close'; role: RoleId }
  | Extract<RoleChange, { kind: 'set' | 'default' }>
  | { kind: 'ask'; ask: RolesAsk }
  | { kind: 'confirm'; ask: RolesAsk }
  | { kind: 'cancel' }

const MODEL_FR: Record<RoleModel, string> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' }
const CHOICE_FR = { xhigh: '↗ xhigh', fable: '↗ Fable' } as const
const FLAW_FR = { value: 'valeur inconnue dans le fichier : défaut', future: 'date dans le futur dans le fichier : défaut' } as const
/** Ce que dit la section quand le réglage ne se lit pas ou n'a pas d'endroit. */
const STATE_FR: Record<Exclude<RolesState, 'ok'>, string> = {
  here: 'Réglage des modèles illisible : défauts partout.',
  received: "Réglage reçu d'un autre poste illisible : défauts partout. La prochaine synchro le réécrit.",
  newer: "Réglage écrit par une version plus récente de flow-board : défauts partout, rien ne s'écrit d'ici.",
  nowhere: "Ce poste n'a pas d'endroit où garder ce réglage.",
}
const OLD_FR = 'Ce Claude Code ne sait pas écrire ce réglage sans risque : mets-le à jour.'

const valueText = (v: RoleValue): string => ('choice' in v ? CHOICE_FR[v.choice] : 'model' in v ? `${MODEL_FR[v.model]} · ${v.effort}` : `${v.effort} au moins`)

/** Les rôles changés, sur ce poste ou un autre : ceux qui portent « modifié » et que compte la demande de tout remettre. */
const changedCount = (read: RolesRead): number => ROLES.filter(role => ['here', 'received'].includes(read.settings[role.id].from)).length

const button = (key: string, label: string, act: RolesDo, isPrimary = false): CooAction => ({ key: `coo-roles-${key}`, label, act: { kind: 'roles', do: act }, ...(isPrimary ? { isPrimary: true as const } : {}) })
const line = (key: string, parts: CooPart[], over: Partial<CooRow> = {}): CooRow => ({ key: `coo-roles-${key}`, kind: 'line', parts, ...over })
const confirmRow = (ask: RolesAsk, text: string): CooRow =>
  line(`ask-${ask}`, [{ text }], { actions: [button(`confirm-${ask}`, 'Confirmer', { kind: 'confirm', ask }, true), button('cancel', 'Annuler', { kind: 'cancel' })] })

/** Les choix d'une ligne ouverte, la valeur en place colorée. */
const choiceRows = (role: Role, now: RoleValue): CooRow[] => {
  const choices = (field: 'model' | 'effort' | 'choice', title: string, buttons: CooAction[]): CooRow => line(`${role.id}-${field}`, [{ text: title, dim: true }], { layout: 'choice', actions: buttons })
  if ('choice' in now) return [choices('choice', 'Bouton :', ROLE_CHOICES.map(choice => button(`${role.id}-choice-${choice}`, CHOICE_FR[choice], { kind: 'set', role: role.id, value: { choice } }, now.choice === choice)))]
  const efforts = choices('effort', 'Effort :', ROLE_EFFORTS.map(effort => button(`${role.id}-effort-${effort}`, effort, { kind: 'set', role: role.id, value: { effort } }, now.effort === effort)))
  if (!('model' in now)) return [efforts]
  return [choices('model', 'Modèle :', ROLE_MODELS.map(model => button(`${role.id}-model-${model}`, MODEL_FR[model], { kind: 'set', role: role.id, value: { model } }, now.model === model))), efforts]
}

/** La ligne d'un rôle, et ses choix sous elle quand elle est ouverte ; sans bouton quand rien ne peut s'écrire. */
const roleRows = (role: Role, r: CooRoles, canWrite: boolean): CooRow[] => {
  const { value, from, flaw } = r.read.settings[role.id]
  const isChanged = from === 'here' || from === 'received'
  const isOpen = r.open === role.id
  const row = line(role.id, [{ text: role.label }], {
    layout: 'columns',
    aside: [
      { text: valueText(value), bold: true },
      ...(isChanged ? [{ text: 'modifié', color: C.blue }] : []),
      ...(flaw ? [{ text: `⚠ ${FLAW_FR[flaw]}`, color: C.amber }] : []),
    ],
    ...(canWrite
      ? {
          actions: [
            ...(isChanged || flaw ? [button(`${role.id}-default`, 'Défaut', { kind: 'default', role: role.id })] : []),
            isOpen ? button(`${role.id}-close`, 'Fermer', { kind: 'close', role: role.id }) : button(`${role.id}-open`, 'Changer', { kind: 'open', role: role.id }),
          ],
        }
      : {}),
  })
  return [row, ...(isOpen && canWrite ? choiceRows(role, value) : [])]
}

/** L'état du réglage quand il y a lieu, et « Réparer » ou sa demande quand c'est le fichier de ce poste qui ne se lit pas. */
const stateRows = ({ read: { state }, isOld, ask }: CooRoles): CooRow[] => {
  const rows: CooRow[] = []
  if (state === 'nowhere') return [line('state', [{ text: STATE_FR.nowhere, dim: true }])]
  if (state !== 'ok') {
    const canRepair = state === 'here' && !isOld
    rows.push(line('state', [{ text: '⚠', color: C.amber, bold: true }, { text: STATE_FR[state], color: C.amber }], canRepair && ask !== 'repair' ? { actions: [button('repair', 'Réparer', { kind: 'ask', ask: 'repair' })] } : {}))
    if (canRepair && ask === 'repair') rows.push(confirmRow('repair', "Réparer ? L'ancien fichier est gardé à côté ; les réglages déjà passés par une synchro reviennent, les autres repartent du défaut."))
  }
  if (isOld) rows.push(line('old', [{ text: OLD_FR, dim: true }]))
  return rows
}

/** Les lignes de la section, dans son rectangle : gris, ambre quand le réglage ne se lit pas. Rien sans relevé. */
export const rolesRows = (r: CooRoles | undefined): CooRow[] => {
  if (!r) return []
  const canWrite = r.read.state === 'ok' && !r.isOld
  const changed = changedCount(r.read)
  const rows: CooRow[] = [
    { key: 'coo-roles', kind: 'heading', parts: [{ text: 'Modèles et efforts', bold: true }] },
    line('why', [{ text: 'Un seul réglage pour ce poste, tous projets confondus. Un changement vaut tout de suite :', dim: true }]),
    line('when', [{ text: 'discussions ouvertes à leur requête suivante, workers et spécialistes à leur prochain lancement.', dim: true }]),
    ...stateRows(r),
    ...ROLES.flatMap((role, i): CooRow[] => [
      ...(role.section !== ROLES[i - 1]?.section ? [line(`section-${role.id}`, [{ text: role.section, bold: true }], { layout: 'title' })] : []),
      ...roleRows(role, r, canWrite),
    ]),
  ]
  if (canWrite && changed > 0)
    rows.push(
      r.ask === 'all'
        ? confirmRow('all', changed === 1 ? 'Remettre le rôle modifié au défaut ?' : `Remettre les ${changed} rôles modifiés au défaut ?`)
        : line('all', [], { layout: 'columns', actions: [button('all', 'Tout remettre au défaut', { kind: 'ask', ask: 'all' })] }),
    )
  const frame = { id: 'roles', color: ['ok', 'nowhere'].includes(r.read.state) ? C.gray : C.amber }
  return rows.map(row => ({ ...row, frame }))
}

/** La ligne ouverte et la demande en attente, une de chaque au plus, en mémoire de cette discussion. */
let openRole: RoleId | null = null
let openAsk: RolesAsk | null = null
/** Le compte des clics et des fermetures : une demande qu'un autre clic ou une fermeture a devancée ne se pose pas. */
let clicks = 0

/** Referme la ligne ouverte et lâche la demande : à la perte du siège du COO, à un changement de page ou d'onglet. */
export const closeRoles = (): void => {
  openRole = null
  openAsk = null
  clicks += 1
}

/** Le réglage relu pour la page, avec la ligne ouverte et la demande quand elles valent encore. */
export async function rolesView($: any): Promise<CooRoles> {
  const read = await loadRoles($)
  const isOld = (await rolesEngine($)) === 'old'
  const isAsking = !isOld && (openAsk === 'repair' ? read.state === 'here' : read.state === 'ok' && changedCount(read) > 0)
  return { read, isOld, ...(openRole !== null && read.state === 'ok' && !isOld ? { open: openRole } : {}), ...(openAsk !== null && isAsking ? { ask: openAsk } : {}) }
}

/** Ce que dit un clic d'après ce que rend l'écrivain, et `now`, le réglage relu après lui ; null : rien à dire. */
export const rolesClickText = (change: RoleChange, { out, value }: RolesWritten, now: RolesRead): string | null => {
  const role = 'role' in change ? ROLES.find(r => r.id === change.role)! : null
  switch (out) {
    case 'written': {
      if (change.kind === 'all') return 'Modèles : tous les rôles revenus au défaut.'
      if (role === null) return "Modèles : fichier réparé, l'ancien est gardé à côté."
      if (value === undefined) return `Modèles : ${role.label} revenu au défaut (${valueText(role.default)}).`
      const what = 'choice' in value ? `relance conseillée, « ${CHOICE_FR[value.choice]} »` : 'model' in value ? `${role.label} sur ${MODEL_FR[value.model]} ${value.effort}` : `${role.label}, ${value.effort} au moins`
      return `Modèles : ${what}, pour tous les projets de ce poste.`
    }
    case 'same':
      return null
    case 'seat':
      return SEAT_LOST
    case 'busy':
      return 'Réglage non enregistré : une autre écriture est en cours, réessaie.'
    case 'unread':
      return "Le réglage des modèles ne se lit pas : rien n'est changé, réessaie."
    case 'newer':
    case 'nowhere':
      return STATE_FR[out]
    case 'old':
      return OLD_FR
    case 'blocked':
    case 'failed':
      return role === null ? "Réglage non enregistré : rien n'est changé, réessaie." : `Réglage non enregistré : ${role.label} reste sur ${valueText(now.settings[role.id].value)}.`
  }
}

/**
 * Un clic de la section, appelé par `cooDo` avant sa garde de tour : il vaut pendant un tour. Tout clic lâche la demande en
 * attente ; ouvrir, fermer et annuler ne demandent pas le siège, les autres le relisent (`seatRefusal` rend le toast du
 * refus, ou null), puis l'écrivain avant chaque écriture (`mayWrite`). « Confirmer » ne vaut que pour la demande en attente :
 * un dessin périmé n'écrit rien.
 */
export async function rolesClick($: any, d: RolesDo, seatRefusal: () => Promise<string | null>, mayWrite: () => Promise<boolean>): Promise<void> {
  const asked = openAsk
  openAsk = null
  const mine = ++clicks
  try {
    if (d.kind === 'cancel') return
    if (d.kind === 'open') return void (openRole = d.role)
    if (d.kind === 'close') return void (openRole = openRole === d.role ? null : openRole)
    const refusal = await seatRefusal()
    if (refusal !== null) return void $.ui.toast(refusal)
    if (d.kind === 'ask') {
      if (mine === clicks) openAsk = d.ask
      return
    }
    if (d.kind === 'confirm' && d.ask !== asked) return
    const change: RoleChange = d.kind === 'confirm' ? { kind: d.ask } : d
    const text = rolesClickText(change, await writeRoles($, change, mayWrite), await loadRoles($))
    if (text !== null) $.ui.toast(text)
  } finally {
    $.ui.invalidate('ui.render')
  }
}
