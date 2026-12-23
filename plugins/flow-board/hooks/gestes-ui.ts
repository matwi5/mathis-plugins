/**
 * Les gestes de l'interface et le retard sur le distant, sortis de `register.tsx` : la part des clics du panneau
 * qui ne dépend que des fichiers de la mission et du relais (avance rapide, briefs écrits, texte de la revue de
 * sécurité d'un groupe lié, accord d'archivage), l'effort et le modèle de la session, la mesure du dépôt et son
 * retard sur la branche distante. `actionsFor`, qui relie ces gestes au panneau, reste dans `register.tsx`,
 * avec le lancement d'une rétro ; ce module ne l'importe pas. Chaque atome qu'il lit y est déclaré (le chargeur
 * ne lit un atome que déclaré dans le fichier qui le lit), comme dans les autres modules sortis.
 */

import { read, update, atom } from 'claude-code'
import type { Board, FlowPhase, RemoteState, Run, SentRequest, SessionRegistry, SyncState, VersionUnit } from '../types'
import { PLUGIN, SECURITY_AREAS, SKILLS } from './catalog.ts'
import { type GroupView, type OutsideHold, VERSION_MANIFESTS, groupPlan, isCooDiscussion, touchedManifests, versionSet, EMPTY_SYNC } from './model.ts'
import { groupSendSeq, linkedInFlight } from './link.ts'
import { activeRun, currentPhase, normRoot, shownGroupId } from './basics.ts'
import { lastCompactionAt } from './registry.ts'
import { GROUP_ID_FORM_FR, archiveConsent, asciiJson, briefFileName, consentAt, consentDay, groupTitle, groupWorktree, isGroupId, isNotedWorktree, isSafeId, itemsWorktree, linkedPrefix, missionStarts, neutralInPrompt, withOldTitles, neutralLine, shellQuote, systemTempDir } from './closing.ts'
import { breaksLine, retroTranscriptNote } from './compaction.ts'
import { type QuotaWindow, type RoleSettings, fableStuckModel, isSameModelShown } from './effort.ts'
import { bugLaunch, itemsLaunch, type OffCardLaunch } from './hors-fiche.ts'
import { loadRoles, rolesNow } from './roles-store.ts'
import { reviewAgentFr } from './revues-roles.ts'
import type { RoleModel } from './roles.ts'
import { type NightMorning } from './night.ts'
import { PREVIEW_MAX, type PreviewSince } from './delivery.ts'
import { INSTRUCTIONS_IN_PROMPT_FR, briefText, itemList, launchHow, securityMethodFr } from './decoupage.ts'
import type { BriefParts } from './decoupage.ts'
import { keepLaunchCard } from './approbation.ts'
import { launchCard, launchCardName, launchCardText } from './fiche-lancement.ts'
import { PROCEDURE_FILE, REPORTS_SCRIPT_FILE, SUGGEST_RETRY_MS, noteReferences, quietly, reportsScript, sessionRoot } from './socle-session.ts'
import { nightLogLinesOf, readNight } from './siege-coo.ts'

const boardAtom = atom({ plugin: 'flow-board', key: 'board' } as const, null)
const commandsAtom = atom({ plugin: 'flow-board', key: 'commands' } as const, {})
const syncAtom = atom({ plugin: 'flow-board', key: 'sync' } as const, EMPTY_SYNC)
const registryAtom = atom({ plugin: 'flow-board', key: 'agents' } as const, null)

/** La source de flow-board dans un dépôt qui la contient (le dépôt de ce plugin), depuis sa racine. */
export const MOD_SOURCE = 'plugins/flow-board'

/**
 * Le projet contient la source de flow-board (une mission qui modifie le mod) : la délégation cite
 * alors la procédure et les fichiers de méthode du dépôt, à lire dans le worktree de la session, avant
 * les chemins installés. Une session avait suivi la procédure installée, sans la section qu'un groupe
 * précédent venait d'ajouter dans le dépôt.
 */
export async function hasModSource($: any): Promise<boolean> {
  const root = (await read($, boardAtom))?.root || (await sessionRoot($))
  if (!root) return false
  let isThere = false
  await quietly(async () => {
    isThere = (await $.fs.exists(`${normRoot(root)}/${MOD_SOURCE}/${PROCEDURE_FILE}`)) === true
  })
  return isThere
}

/** Le projet est un dépôt git (mesuré à l'appel) ; faux quand la mesure échoue. */
export async function measureRepo($: any): Promise<boolean> {
  let isRepo = false
  await quietly(async () => {
    isRepo = (await $.session.repo()) !== null
  })
  return isRepo
}

export async function commandFor($: any, skill: string): Promise<string> {
  if (skill.includes(':')) return skill
  const own = SKILLS[skill]?.command
  if (own) return own
  const commands = await read($, commandsAtom)
  return commands[skill] ?? `${PLUGIN}:${skill}`
}

/** Une commande de Claude Code (`/compact`) dans le prompt : la personne ajoute ses consignes si elle veut, puis Entrée. */
export async function fillCommand($: any, command: string, toast?: string) {
  const text = `/${command} `
  let isFilled = false
  await quietly(async () => {
    isFilled = (await $.prompt.fill({ text, mode: 'replace' })).isFilled === true
  })
  await quietly(() => $.ui.toast(isFilled ? (toast ?? `${text.trim()} est dans le prompt : ajoute des consignes si tu veux, puis Entrée`) : `Tape ${text.trim()} dans le prompt`))
}

/**
 * La demande d'avance rapide mise dans la saisie : le dossier en prose reste lisible et exact, celui de
 * la commande est cité pour le shell (entre apostrophes : ni `$`, ni accent grave, ni `"` n'y sont lus).
 * Un dossier qui ouvrirait une ligne ou retournerait l'affichage (`breaksLine` : fin de ligne, contrôle,
 * forçage bidirectionnel) n'entre pas dans une commande : la prose le montre neutralisé, et la demande
 * dit de vérifier le chemin, sans rien que Claude lancerait tel quel.
 */
export const fastForwardText = (dir: string | null): string => {
  if (!dir) return 'Mets à jour la branche en avance rapide : git pull --ff-only'
  if (breaksLine(dir)) return `Mets à jour ${neutralLine(dir)} en avance rapide : git pull --ff-only dans ce dossier, dont le nom porte des fins de ligne ou des caractères invisibles (vérifie son chemin exact avant de lancer)`
  return `Mets à jour ${dir} en avance rapide : git -C ${shellQuote(dir)} pull --ff-only`
}

/** L'avance rapide d'un dossier en retard sur origin : une demande à Claude dans le prompt, Entrée la lance. */
export async function askFastForward($: any, dir: string | null) {
  const text = fastForwardText(dir)
  let isFilled = false
  await quietly(async () => {
    isFilled = (await $.prompt.fill({ text, mode: 'replace' })).isFilled === true
  })
  await quietly(() => $.ui.toast(isFilled ? 'La demande de mise à jour est dans le prompt : Entrée pour la lancer' : `Tape dans le prompt : ${text}`))
}

/** La réponse finit sur une question : la personne a à répondre, pas à lancer la suite. */
export const endsWithQuestion = (answer: unknown): boolean => typeof answer === 'string' && /\?[\s*_)"»]*$/.test(answer.trim())

/** Une commande grisée dans le prompt vide. */
export async function showSuggestion($: any, text: string) {
  let isShown = false
  await quietly(async () => {
    isShown = (await $.prompt.suggest({ text })).isShown === true
  })
  // Le tour n'est peut-être pas encore tout à fait fini : un second essai, juste après.
  if (!isShown) $.clock.after(SUGGEST_RETRY_MS, () => void quietly(() => $.prompt.suggest({ text })))
}

/**
 * La consigne de transcript de `/retro` : affirmative quand le registre porte une compaction, sinon
 * une vérification d'abord (une discussion reprise après une compaction n'a pas de repère ici).
 */
export async function retroTail($: any): Promise<string> {
  let reg: SessionRegistry | null = null
  await quietly(async () => {
    reg = await read($, registryAtom)
  })
  const self = reg as SessionRegistry | null
  let session: string | undefined = self?.session
  if (session === undefined) await quietly(async () => {
    session = (await read($, boardAtom))?.session
  })
  // Le script des rapports des spécialistes : celui du dépôt quand le projet contient la source du mod, l'installé en repli.
  noteReferences($)
  const reports = (await hasModSource($)) ? { script: `${MOD_SOURCE}/${REPORTS_SCRIPT_FILE}`, fallback: reportsScript } : { script: reportsScript }
  return retroTranscriptNote(self?.transcript, session, lastCompactionAt(self) !== null, reports)
}

/** Le texte d'un skill, suivi d'une consigne (vide : tel quel). */
export const withTail = <R extends { text: string }>(result: R, tail: string): R => (tail === '' ? result : { ...result, text: `${result.text}${tail}` })

/** Le toast du repli, dit une fois. */
export const FABLE_OFF_TOAST = 'Fable indisponible : retour au défaut du rôle jusqu’à la fin de la discussion'

/** Le message que le mod renvoie à une discussion arrêtée par le repli, à la fin du tour : un worker Fable, un diagnostic de bug (`isResumedAfterFable`). */
export const FABLE_RESUME_TEXT = 'Fable indisponible : reprends là où tu t’es arrêté'

/** Le toast quand ce message n'entre pas (refus d'un hook, Stop qui tient, limite de l'hôte) : la discussion reste arrêtée. */
export const FABLE_RESUME_REFUSED_TOAST = 'Fable indisponible : le message de reprise n’est pas entré, le worker reste arrêté ; dis-lui de reprendre'

/** Le dernier silence signalé ici pour chaque groupe (clé mission et groupe ; valeur, la date du dernier signal), en mémoire du mod. */
export const notifiedSilences = new Map<string, number>()

/**
 * La marque de ce processus sur ses relevés (`SentRequest.by`) : à la fusion avec le fichier, son propre relevé en
 * mémoire l'emporte toujours sur celui qu'il y a écrit avant, même sous une horloge recalée en arrière.
 */
export const SENT_MARK = `p${Math.random().toString(36).slice(2, 10)}`

/** Deux relevés que la barre d'état montre pareil : même modèle montré (`isSameModelShown`), même effort, même réglage. */
export const isSameShown = (a: SentRequest | undefined, b: SentRequest): boolean =>
  a !== undefined &&
  isSameModelShown(a.model, b.model) &&
  a.effort === b.effort &&
  a.session.model === b.session.model &&
  a.session.effort === b.session.effort

/**
 * La requête nomme le modèle de la session (`$.session.model()`, l'id complet, comme `e.model`) : seule une telle
 * requête se réécrit vers le modèle du rôle ; une requête que le moteur a repliée (filtre de sécurité vers un Opus plus ancien) part
 * telle quelle. Un modèle de la session illisible : non, la requête garde le sien.
 */
export async function isSessionModel($: any, model: string): Promise<boolean> {
  try {
    return (await $.session.model()) === model
  } catch {
    return false
  }
}

/**
 * Chez un manager (ni worker, ni le COO), en cadrage ou au suivi de ses groupes, la session restée sur un modèle Fable
 * (`fableStuckModel`) : le modèle de son rôle, que le bandeau dit de taper (« tape /model opus » ; les requêtes du fil principal reviennent seules sur le modèle de leur rôle, pas les forks ni
 * les agents sans modèle propre, qui suivent la session). Le modèle de la session se relit à
 * chaque appel (un `/model` tapé vers un autre modèle l'éteint sans attendre une requête) ; illisible : null.
 */
export async function fableStuckHere($: any, board: Board | null, isAutoHere: boolean, roles: RoleSettings): Promise<RoleModel | null> {
  if (!board || board.delegate || isCooDiscussion(board, await $.clock.now())) return null
  const run = activeRun(board)
  if (!run) return null
  let model: unknown
  try {
    model = await $.session.model()
  } catch {
    return null
  }
  return fableStuckModel(run, model, { isAutoHere }, roles)
}

/**
 * L'effort de la session de cette discussion : celui du dernier relevé de sa piste (`main.sent`, une requête partie ou
 * un réglage changé, sans effort quand il n'est pas connu), sinon l'effort relevé ; inconnu avant sa première réponse.
 */
export async function sessionEffort($: any): Promise<string | undefined> {
  const lane = ((await read($, registryAtom)) as SessionRegistry | null)?.main
  return lane?.sent ? lane.sent.session.effort : lane?.effort
}

/**
 * Les fenêtres de quota de la discussion (`$.session.usage().rateLimits`) ; vide quand le moteur n'en donne pas
 * (hors abonnement, avant la première réponse) ou que la lecture échoue : rien ne s'affiche ni ne se cite alors.
 */
export async function quotaWindows($: any): Promise<readonly QuotaWindow[]> {
  let limits: unknown
  await quietly(async () => {
    limits = (await $.session.usage())?.rateLimits
  })
  return Array.isArray(limits) ? (limits as QuotaWindow[]) : []
}

/** Comment le manager suit un worker : `claude logs` rend une sortie de terminal illisible. */
export const FOLLOW = (isRepo: boolean): string =>
  `pour savoir où en est une session, lire ${isRepo ? "l'état git de son worktree (git -C <worktree> log --oneline et git -C <worktree> status)" : 'les fichiers modifiés dans ce dossier'}, le tracker (statuts des tickets) et ListAgents (la session est-elle encore là), jamais claude logs (illisible)`

/** Ce qui sert de note de fin au manager, selon que la session a été lancée par l'app ou par le CLI. */
export const atEnd = (whose: string): string => `À la note de fin de ${whose} (dans le CLI : son message reçu par SendMessage)`

/** Une faille corrigée après le retour d'un groupe : sans nouvel envoi, le tableau de bord gardait « 0 corrigé ». */
const fixedLater = (isAuto: boolean): string =>
  `une faille corrigée après coup${isAuto ? '' : ' (avec mon accord)'} se renvoie aussi, avec "fixed" mis à jour, sinon le tableau de bord garde « 0 corrigé » ; une faille laissée, sur ma confirmation, par "dismissed" (le total, à jour avec "findings" et "fixed")`

export const FIXED_LATER = fixedLater(false)

/** La même consigne en mode auto, où une faille se corrige d'office, sans accord à demander. */
export const FIXED_LATER_AUTO = fixedLater(true)

export const LINKED_NO_GIT_GROUP_POINT =
  "point fixe : pour chaque fichier, la plus ancienne copie parmi les tickets du groupe (un fichier touché seulement par un ticket suivant n'a pas de copie du premier), comparée au fichier actuel, les fichiers nouveaux en entier ; lui donner la liste des copies et des fichiers"

/**
 * Une demande que le mod ne construit pas : une valeur relue du fichier de mission partagée (que tout
 * processus de la session peut réécrire) n'a pas sa forme. Invariant : un texte que le mod soumet ou
 * rend à Claude n'insère jamais une valeur relue du fichier partagé sans l'avoir contrôlée (forme d'id,
 * de branche) ou échappée. `unsafe` : ce qui est hors forme, en mots, sans la valeur elle-même.
 */
export type Unsafe = { unsafe: string }

export const isUnsafe = (x: unknown): x is Unsafe => x !== null && typeof x === 'object' && 'unsafe' in x

/** Le toast d'un bouton dont la demande ne s'écrit pas : la valeur hors forme n'y est pas recopiée. */
export const unsafeToast = (u: Unsafe): string => `Rien n’est mis dans le prompt : ${u.unsafe} est hors forme dans le fichier de mission (relu, peut-être retouché).`

/**
 * Écrit un fichier neuf (le brief d'un groupe, sa fiche de lancement) dans le dossier temporaire du système
 * (`dir`, déjà résolu), sous un nom déjà en forme : rend son chemin, ou null quand il ne s'écrit pas (un fichier
 * ou un lien déjà à ce nom, écriture refusée, relecture différente). Un fichier ou un lien déjà là au contrôle n'est
 * pas réécrit ; `$.fs.write` n'a pas de création exclusive : un lien posé entre le contrôle et
 * l'écriture, par un processus du même compte (le dossier temporaire de macOS et de Windows est propre
 * au compte), serait suivi, et seule la relecture le voit (repli, rien de supprimé).
 */
async function writeFresh($: any, dir: string, name: string, text: string): Promise<string | null> {
  const path = `${dir}/${name}`
  try {
    if ((await $.fs.exists(path)) !== false) return null
  } catch {
    return null
  }
  // Un lien qui ne mène nulle part n'« existe » pas : `stat` le voit encore, et rien ne s'écrit à travers lui.
  let isTaken = true
  try {
    await $.fs.stat(path)
  } catch {
    isTaken = false
  }
  if (isTaken) return null
  try {
    await $.fs.write(path, text)
    // Relu après l'écriture : un vrai fichier (pas un lien posé entre-temps), à ce nom sous le dossier
    // résolu, et le texte écrit ; sinon la demande sans brief (rien n'est supprimé).
    const own = await $.fs.stat(path, { resolve: true })
    const real = typeof own?.realPath === 'string' ? own.realPath.replace(/\\/g, '/') : ''
    if (own?.kind !== 'file' || own.isLink === true || real !== path) return null
    return String(await $.fs.read(path)) === text ? path : null
  } catch {
    return null
  }
}

/**
 * Écrit le brief de chaque groupe lancé (`briefText`), un par groupe (`o.launch` : le Fable quand son rôle de lancement
 * vaut Fable), et à côté de lui sa fiche de lancement (`launchCard` : le même nom, `.json` à la place de `.md`),
 * avec les mêmes vérifications : rend leurs chemins, ou la raison, en mots, pour laquelle l'un d'eux ne s'est pas
 * écrit (sans la valeur hors forme) ; la demande sans brief revient alors, pour tous (la commande `claude --bg` directe). Un groupe sans envoi noté en
 * forme n'a pas de fiche : son brief ne s'écrit pas non plus. Une fiche dont l'écriture rate laisse son brief, déjà
 * écrit, sans fiche, et les briefs et fiches des groupes d'avant restent aussi (rien n'est supprimé) : le script de
 * lancement refuse un brief sans fiche. Le texte d'une fiche écrite se garde dans l'état de la session, à la place de celui
 * d'un envoi précédent du groupe (`keepLaunchCard`) : l'approbation n'accepte que lui. L'envoi se lit dans `run`, pas dans les vues.
 */
export async function writeBriefs($: any, run: Run, views: readonly GroupView[], o: BriefParts): Promise<{ paths: { group: string; path: string; isFable: boolean }[]; why?: undefined } | { paths: null; why: string }> {
  const dir = await systemTempDir($)
  if (!dir) return { paths: null, why: 'dossier temporaire du système introuvable ou hors forme' }
  let hasRules = false
  if (o.root) {
    await quietly(async () => {
      hasRules = (await $.fs.exists(`${normRoot(o.root)}/config/rules`)) === true
    })
  }
  const at = await $.clock.now()
  const paths: { group: string; path: string; isFable: boolean }[] = []
  for (const view of views) {
    const launch = o.launch(view)
    const { isFable } = launch
    const name = briefFileName(run.id, view.group.id, at, isFable)
    const cardName = launchCardName(name)
    // La fiche d'abord composée : sans elle, aucun brief ne s'écrit pour ce groupe.
    const card = launchCard(run, view.group.id, launch, o.isRepo)
    if (!card) return { paths: null, why: `fiche de lancement du groupe ${shownGroupId(view.group.id)} impossible à composer (envoi non noté ou valeur hors forme)` }
    const path = name ? await writeFresh($, dir, name, briefText(run, view, views, hasRules, o, isFable)) : null
    if (!path) return { paths: null, why: `écriture du brief${isFable ? ' Fable' : ''} du groupe ${shownGroupId(view.group.id)} refusée dans le dossier temporaire` }
    const text = launchCardText(card)
    // L'approbation compare la fiche du disque à ce texte, gardé une fois la fiche écrite et relue.
    await keepLaunchCard($, card, null)
    if (!cardName || !(await writeFresh($, dir, cardName, text))) return { paths: null, why: `écriture de la fiche de lancement du groupe ${shownGroupId(view.group.id)} refusée dans le dossier temporaire` }
    await keepLaunchCard($, card, text)
    paths.push({ group: view.group.id, path, isFable })
  }
  return { paths }
}

/**
 * Les vues d'avant la note réduites aux groupes que cette note a liés, chacune avec son groupe tel qu'elle l'a écrit
 * (son lien, son nom noté) : un groupe qu'elle n'a pas lié (lié avant elle par un autre envoi, ou plus délégable) ne
 * part pas dans le brief, où il aurait un autre nom que celui noté à son envoi en cours, et une seconde session.
 */
export const withNotedGroups = (views: readonly GroupView[], run: Run, now: number): GroupView[] =>
  views.flatMap(v => {
    const g = run.groups?.find(x => x.id === v.group.id)
    return g && g.linked?.at === now ? [{ ...v, group: g }] : []
  })

/**
 * Un groupe confié de nouveau a son worktree à lui, numéroté (`-2`, `-3`…) : la branche gardée d'un
 * envoi précédent porte le nom sans numéro : le nom noté à cet envoi (`linked.worktreeName`) quand il est en forme,
 * sinon le nom calculé depuis le titre, comme avant. Rien pour un premier envoi.
 */
export const resentWorktrees = (run: Run, views: readonly GroupView[]): string =>
  views
    .map(v => ({ id: v.group.id, seq: groupSendSeq(v.group), noted: v.group.linked?.worktreeName }))
    // Un id hors forme n'a pas de nom de worktree (`groupWorktree` rend null) : rien ne se lance pour lui.
    .filter(x => x.seq > 1 && isGroupId(x.id))
    // Le nom noté à cet envoi, celui que la fermeture cherchera, quand il est en forme ; sinon le nom calculé, comme avant.
    .map(x => `Worktree et branche de cet envoi : ${isNotedWorktree(x.noted, x.id, x.seq) ? x.noted : (groupWorktree(run, x.id, x.seq) ?? '')} (${x.seq}e envoi du groupe ${x.id} : les noms des envois précédents restent pris), à la place de ${groupWorktree(run, x.id) ?? ''} ; titre : « ${linkedPrefix(run)}${groupTitle(x.id, x.seq)}<thème> », qui le distingue de la session précédente. `)
    .join('')

/**
 * En mode auto, un groupe renvoyé (deuxième envoi, revenu avec des tickets ouverts) repart avec ce que
 * la session précédente a trouvé. Rien pour un premier envoi.
 */
export const resentFindings = (views: readonly GroupView[]): string =>
  views
    .filter(v => v.group.delegated !== undefined)
    .map(v => `Le groupe ${v.group.id} repart après un envoi revenu avec des tickets ouverts : donne à sa session ce que la précédente a trouvé (son compte rendu au relais, sa branche), pour qu'elle reprenne là où elle s'est arrêtée. `)
    .join('')

/** Le refus de lancer un groupe à l'id hors forme : ce qu'il faut faire pour le lancer. */
export const unsafeGroupToast = (ids: readonly string[]): string =>
  `Pas de worker pour ${ids.map(id => `« ${neutralInPrompt(String(id))} »`).join(', ')} : un id de groupe n’a que des ${GROUP_ID_FORM_FR}, sinon sa session ne se fermerait jamais d’office. Renomme le groupe dans le plan (demande à Claude de renvoyer les groupes avec un id en forme), puis lance-le.`

/**
 * Ce qu'une demande de revue dit des failles en mode auto : la règle de l'auto (toutes corrigées d'office),
 * à la place de « je décide de leur correction ».
 */
export const AUTO_FINDINGS_FR =
  "la mission est en mode auto : corrige d'office chaque faille gardée (applique, teste, commite, puis renvoie \"fixed\") ; seule la décision d'en laisser une sans correctif me revient, en question bloquante sur son groupe"

/**
 * La demande de revue de sécurité d'un groupe relu (ou du lot sans groupes, `id` « lot ») : Claude la
 * lance d'ordinaire lui-même après la revue ; le bouton, ou le mode auto pour une revue conseillée, la
 * lui demande. Jamais `/security-review`, qui relit la branche face à la branche par défaut. Null pour
 * un groupe inconnu. `isAuto` : envoyée par le mode auto. L'id du groupe, relu du fichier partagé,
 * hors forme : la demande ne s'écrit pas (`Unsafe`).
 */
export async function securityReviewText($: any, run: Run, id: string, isAuto = true): Promise<string | null | Unsafe> {
  const group = id === 'lot' ? undefined : run.groups?.find(g => g.id === id)
  if (id !== 'lot' && !group) return null
  if (group && !isGroupId(group.id)) return { unsafe: 'l’id du groupe' }
  const isRepo = await measureRepo($)
  const scope = !group
    ? 'les changements que la revue de cette mission a relus'
    : !isRepo
      ? `les changements du groupe ${group.id} (pour chaque fichier, la différence entre la plus ancienne copie prise avant ses tickets, dans le dossier temporaire de la session qui les a faits, et le fichier actuel ; les fichiers nouveaux en entier)`
      : group.delegated
        ? `les commits du groupe ${group.id}, lus sur le code actuel`
        : `git diff <base>..<lancement> (<base> : le commit d'avant le premier ticket du groupe ${group.id} ; <lancement> : le hash de HEAD au lancement, écrit en clair dans ses consignes, pour que les correctifs de la revue du groupe se commitent pendant qu'elle tourne sans changer son périmètre)`
  const what = group ? `du groupe ${group.id} (${neutralInPrompt(group.name)})` : 'de cette mission'
  const send = group ? `{"security": {"group": ${asciiJson(group.id)}, "findings": <failles gardées>, "fixed": <corrigées>}}` : '{"security": {"findings": <failles gardées>, "fixed": <corrigées>}}'
  // Le lot : l'avis du passage d'abord, au lancement, seul envoi qui ouvre le passage en cours quand l'avis
  // enregistré est d'avant la dernière fin de ticket ou la dernière revue ; les comptes suivent sans lui, et des comptes arrivés
  // après une nouvelle fin de ticket restent sur l'avis d'avant, sans rien trancher.
  const advise = group || run.tickets.length === 0 ? '' : 'Avant de la lancer, envoie à l\'outil flow {"security": {"advised": true, "why": "<raison>"}} : l\'avis de ce passage. '
  noteReferences($)
  const decide = isAuto ? ` ; ${AUTO_FINDINGS_FR}.` : ', je décide de leur correction ; une réponse comme « corrige F1 et F3 » suffit : applique-les, teste-les, commite-les.'
  return (
    `${advise}Lance la revue de sécurité ${what} : confie-la à un spécialiste relecteur (outil Agent, type general-purpose, description « Sécurité · ${group ? `groupe ${group.id}` : 'lot'} », ${reviewAgentFr(await rolesNow($), 'revue-securite')}, en une seule passe : il cherche et vérifie lui-même, sans lancer d'agent), en lecture seule, avec pour seul périmètre ${scope}, pour critères ${SECURITY_AREAS} et pour méthode ${securityMethodFr().replace('le fichier de méthode', 'le chemin du fichier de méthode')}, ${INSTRUCTIONS_IN_PROMPT_FR} ; ` +
    `pas /security-review, qui relit la branche face à la branche par défaut, donc aussi les autres groupes. Le spécialiste ne corrige rien : chaque faille gardée arrive numérotée (F1, F2…) avec un correctif prêt (ce qu'il change, le choix qu'il implique s'il y en a un)${decide} Puis envoie à l'outil flow ${send} (les failles gardées seulement, pas la liste « à surveiller ») ; ${isAuto ? FIXED_LATER_AUTO : FIXED_LATER}.`
  )
}

/** Le lot n° `at` du plan : 0 pour le lot principal, puis les autres lots. */
export const lotAt = (run: Run, at: number, outside?: ReadonlyMap<string, readonly OutsideHold[]>): string[] => {
  // Le lot affiché : calculé avec les retenues entre missions, comme le panneau et la carte.
  const plan = groupPlan(run, outside)
  if (!plan) return []
  return at === 0 ? plan.parallelBatch : (plan.otherBatches[at - 1] ?? [])
}

/**
 * Le modèle et l'effort d'un worker lancé hors fiche (`hors-fiche.ts`), au réglage que gardent les fichiers : Fable en
 * panne ici ne dit rien de la session lancée, dont le mod a son propre repli. Le modèle de cette discussion, illisible, est tu.
 */
async function offCardLaunch($: any, launchOf: (roles: RoleSettings, here: unknown) => OffCardLaunch): Promise<OffCardLaunch> {
  const { settings } = await loadRoles($)
  let here: unknown
  try {
    here = await $.session.model()
  } catch {
    here = undefined
  }
  return launchOf(settings, here)
}

/** Comment lancer le worker de diagnostic d'un bug : il reste dans ce dossier, où vit la mission qu'il reprend. */
export async function bugLaunchHow($: any, run: Run): Promise<string> {
  return launchHow({ many: false, isRepo: false, ownFolder: false, title: `${linkedPrefix(run)}Bug · <sujet>`, starts: missionStarts(run), worktree: '', launch: await offCardLaunch($, bugLaunch) })
}

/** Comment rendre chaque élément confié à la note de fin de sa session. */
const ITEM_VERDICTS = "done si elle est faite et vérifiée ; todo si elle n'a pas été faite (elle revient à mon choix, sans être écartée) ; dropped seulement si je décide de l'abandonner"

/**
 * La demande à Claude pour lancer un worker sur des éléments de la phase (les pistes d'une
 * rétro). Les éléments ne portent qu'un libellé : c'est la discussion d'ici, qui connaît la session
 * étudiée, qui rédige le brief.
 */
export async function itemsRequest($: any, run: Run, phase: FlowPhase, ids: readonly string[]): Promise<string> {
  const def = SKILLS[phase.skill]!
  const label = def.items!.label.toLowerCase()
  const list = itemList(phase.items.filter(i => ids.includes(i.id)))
  // Sans git, pas de worktree possible : la session travaille dans ce dossier.
  const isRepo = await measureRepo($)
  return (
    `Traite ces ${label} de la phase ${def.label} de la mission « ${neutralInPrompt(run.title)} » dans un worker : ${list}. ` +
    `Avant de la lancer : repère les ${label} qui ont besoin d'une information ou d'une décision de ma part (un accès, un choix entre options) et règle-les d'abord avec moi ici, sinon la session y butera. ` +
    `Puis lance la session, avec un titre qui commence par « ${linkedPrefix(run)}${def.items!.label} · ». ` +
    launchHow({ many: false, isRepo, ownFolder: true, title: `${linkedPrefix(run)}${def.items!.label} · <sujet>`, starts: missionStarts(run), worktree: itemsWorktree(run, label, phase.linked?.seq), launch: await offCardLaunch($, itemsLaunch) }) +
    `Si tu ne peux pas la lancer (outil absent, refus, erreur), dis-le-moi avec la raison et n'envoie rien sur ces ${label} à l'outil flow : le tableau de bord les garde à lancer, avec « Redemander » et « Annuler ». ` +
    `Seules les ${label} de ce dépôt vont à la session : une ${def.items!.label.toLowerCase().replace(/s$/, '')} qui touche un autre dépôt (plugins, config commune, autre projet) ne s'applique pas d'ici : ne la mets pas dans le prompt de la session, donne-la-moi dans une liste de corrections prête à confier à un agent de ce dépôt (le constat, puis la correction attendue), et, une fois la session lancée (son id relevé), rends-la à l'outil flow en todo : elle quitte l'envoi et revient à mon choix. Si aucune de ces ${label} n'est de ce dépôt, ne lance pas de session : donne-moi la liste et dis-moi d'utiliser « Annuler » au tableau de bord. ` +
    `Rédige toi-même le background, sans y reprendre le texte des règles : les règles de travail (écritures permises, gestes qui me sont réservés, dépôt public, contraintes du projet) sont dans le document du projet pour les sessions déléguées s'il en a un (son CLAUDE.md le nomme), sinon dans son CLAUDE.md, et dans mes règles communes ; la session les charge d'elle-même, le background les cite par leur chemin. Il ne garde que ce qui varie : le projet en une phrase, la session étudiée par la rétro, la ressource unique à ne pas partager (une appli ouverte), les décisions déjà prises par renvoi au fichier de décisions du projet. ` +
    `Rédige le prompt avec une section par piste : le problème constaté (une phrase), la correction attendue, les fichiers touchés et un critère de fin vérifiable. ` +
    `Consignes du prompt : travailler en séquence, en regroupant les pistes qui touchent les mêmes fichiers, sans spécialistes qui écrivent (des spécialistes en parallèle seulement pour des recherches en lecture seule et indépendantes) ; suivre le CLAUDE.md du projet et lancer à la fin les contrôles qu'il déclare ; ne pas utiliser l'outil flow de flow-board ni reprendre cette mission, qui reste dans le manager ; finir par un compte rendu avec une ligne par piste (faite, ou pas faite et pourquoi), les fichiers modifiés${isRepo ? ', sa branche' : ''}, les contrôles lancés et leur résultat, et ce qui m'attend. ` +
    `Ici : garder la mission (pas de resume ni de nouvelle mission) et suivre la session sans l'attendre activement : ${FOLLOW(isRepo)}. ` +
    `${atEnd('la session')}, vérifier son travail (diff, commits, contrôles${isRepo ? ', fusion de sa branche' : ''}), puis envoyer à l'outil flow la liste complète des items avec le statut de chacun : ${ITEM_VERDICTS}, puis, si la session est close (la réponse de l’outil la liste « Close now »), la fermer selon la procédure qu’elle donne et envoyer {"closed": [...]}, et enfin {"complete": true} si aucune n'est revenue à todo : la rétro ne se clôt qu'une fois la fermeture de la session tentée.`
  )
}

/** Met une demande dans le prompt ; le toast dit si elle y est ou s'il faut la taper. */
export async function fillRequest($: any, text: string, filled: string, typed: string) {
  let isFilled = false
  await quietly(async () => {
    isFilled = (await $.prompt.fill({ text, mode: 'replace' })).isFilled === true
  })
  await quietly(() => $.ui.toast(isFilled ? filled : typed))
}

/**
 * « Reprendre les pistes » : les éléments confiés sont restés en cours ou à lancer (session arrêtée
 * sans note de fin, ou jamais lancée). La demande va dans le prompt pour que Claude retrouve la
 * session, ou constate qu'il n'y en a pas, et rende les éléments sans en abandonner aucun à tort.
 */
export async function recoverLinked($: any) {
  const run = activeRun(await read($, boardAtom))
  const phase = run ? currentPhase(run) : null
  const linked = phase?.linked
  if (!run || !phase || !linked) return
  const def = SKILLS[phase.skill]
  const label = (def?.items?.label ?? 'éléments').toLowerCase()
  const list = itemList(linkedInFlight(phase))
  const title = neutralInPrompt(run.title)
  // Lire une session : l'outil de l'app Desktop, le CLI ou son transcript, qui marche partout.
  const howToRead =
    "avec tes outils de session de l'app Desktop si tu les as, sinon par ListAgents (est-elle encore là), l'état git de son worktree ou de ce dossier (commits, fichiers modifiés), le tracker, et au besoin son transcript, le fichier .jsonl sous ~/.claude/projects/ (pas claude logs, dont la sortie de terminal est illisible)"
  // L'id relevé vient du tableau de bord (un fichier partagé) : recopié seulement en forme, sinon la session se cherche par son titre.
  const session = isSafeId(linked.session) ? linked.session : undefined
  const opening =
    linked.session === undefined
      ? `Aucune session n'a été relevée pour les ${label} de la mission « ${title} » : ${list}.`
      : `L'id de session relevé pour les ${label} de la mission « ${title} » n'a pas une forme sûre : il n'est pas recopié ici. ${list}.`
  const text =
    session !== undefined
      ? `Vérifie l'état du worker (${session}) qui traite les ${label} de la mission « ${title} » : ${list}. Lis-le ${howToRead}. ` +
        `Si elle travaille encore, dis-le-moi et n'envoie rien. Sinon, contrôle son travail (diff, commits, contrôles), puis envoie à l'outil flow la liste complète des items avec le statut de chacun : ${ITEM_VERDICTS} ; enfin {"complete": true} seulement si aucune n'est revenue à todo.`
      : `${opening} Cherche d'abord si une session a été lancée pour elles : un titre qui commence par ${withOldTitles(run, `${def?.items?.label ?? ''} · `)}, ${howToRead}, et cette discussion (un appel de lancement, une erreur). ` +
        `Si tu n'en trouves aucune, le lancement n'a pas eu lieu : n'envoie aucun statut à l'outil flow et ne clos pas la phase ; dis-moi ce qui l'a empêché si tu le vois, je choisis dans le tableau de bord entre « Redemander » et « Annuler » (les ${label} reviennent à mon choix). ` +
        `Si tu en trouves une : contrôle son travail (diff, commits, contrôles), envoie à l'outil flow la liste complète des items, les ${label} faites et vérifiées en done et les autres en todo, sans en clore la phase, et dis-moi celles qui restent : je les rends à mon choix par « Annuler ».`
  await fillRequest($, text, `Reprise des ${label} : la demande est dans le prompt, Entrée pour l'envoyer`, `Demande à taper : vérifie le worker et rends les ${label}`)
}

/** Copie un texte dans le presse-papiers de la surface pressée et le dit ; sans copie, le toast donne le texte à recopier. */
export async function copyWithToast($: any, text: string, copied: string, uncopied: string, surface?: string, timeoutMs?: number) {
  let done: { isCopied?: boolean } | null = null
  try {
    done = await $.ui.copy({ text, ...(surface ? { surface } : {}) })
  } catch {
    // Le toast donne alors le texte à recopier.
  }
  await quietly(() => $.ui.toast(done?.isCopied ? copied : uncopied, ...(timeoutMs !== undefined ? [{ timeoutMs }] : [])))
}

/** Le toast de « ↺ Rouvrir » dit ce qu'il reste à faire (désarchiver dans l'app, avec le titre) : 30 s pour le lire. */
export const REOPEN_TOAST_MS = 30_000

/** Un fichier de code du projet (pas la doc ni les notes de planification du workflow). */
export const isCodeFile = (path: string, root: string): boolean => {
  const norm = path.replace(/\\/g, '/').toLowerCase()
  const base = normRoot(root).toLowerCase()
  if (base === '' || !norm.startsWith(`${base}/`)) return false
  const rel = norm.slice(base.length + 1)
  if (/\.(?:md|mdx|txt|rst)$/.test(rel)) return false
  if (/(?:^|\/)(?:\.scratch|docs\/adr|learning-records|lessons)\//.test(rel)) return false
  return true
}

/** `runGit` avec la sortie d'erreur et des variables d'environnement de plus : la seule lecture qui doit comprendre un message de git. */
async function runGitSaying($: any, cwd: string, args: string[], timeoutMs: number, env: Record<string, string>): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  try {
    const res = await $.process.run(['git', '--no-optional-locks', '-c', 'core.quotepath=off', ...args], {
      cwd,
      timeoutMs,
      env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', ...env },
    })
    return { exitCode: res.exitCode, stdout: String(res.stdout ?? '').trim(), stderr: String(res.stderr ?? '') }
  } catch {
    return { exitCode: -1, stdout: '', stderr: '' }
  }
}

/** git dans le dossier du projet, sans invite d'identifiants ; une erreur ou un délai dépassé devient le code de sortie -1. */
export async function runGit($: any, cwd: string, args: string[], timeoutMs = 20_000): Promise<{ exitCode: number; stdout: string }> {
  const { exitCode, stdout } = await runGitSaying($, cwd, args, timeoutMs, {})
  return { exitCode, stdout }
}

let isChecking = false

export const samePath = (a: string, b: string): boolean => normRoot(a).toLowerCase() === normRoot(b).toLowerCase()

/** La racine du worktree git qui contient `dir`, ou null hors d'un dépôt (ou dossier absent). */
async function toplevel($: any, dir: string): Promise<string | null> {
  const res = await runGit($, dir, ['rev-parse', '--show-toplevel'], 5000)
  return res.exitCode === 0 && res.stdout !== '' ? normRoot(res.stdout) : null
}

/** Le dossier d'un fichier, sans le nom du fichier. */
const parentOf = (path: string): string => normRoot(path).replace(/\/[^/]*$/, '')

/**
 * Le worktree d'un fichier du projet : `git rev-parse --show-toplevel` depuis son dossier, en
 * remontant jusqu'au premier dossier qui existe (un Write peut créer un dossier) sans sortir de `root`.
 */
export async function worktreeOfFile($: any, root: string, path: string): Promise<string | null> {
  const base = normRoot(root).toLowerCase()
  for (let dir = parentOf(path); dir.length >= base.length && dir.toLowerCase().startsWith(base); dir = parentOf(dir)) {
    const top = await toplevel($, dir)
    if (top !== null) return top
    if (dir.toLowerCase() === base) break
  }
  return null
}

/** Le nom et la version qu'un manifeste déclare (JSON ou TOML), lus dans son texte ; null sans version. */
const manifestFields = (text: string): { name: string | null; version: string } | null => {
  const version = /"version"\s*:\s*"([^"]+)"/.exec(text)?.[1] ?? /^version\s*=\s*"([^"]+)"/m.exec(text)?.[1]
  if (version === undefined) return null
  const name = /"name"\s*:\s*"([^"]+)"/.exec(text)?.[1] ?? /^name\s*=\s*"([^"]+)"/m.exec(text)?.[1] ?? null
  return { name, version }
}

/** Le motif (`git log -G`) d'une ligne de version d'un manifeste : `"version":` en JSON, `version =` en TOML. */
const versionLinePattern = (manifest: string): string => (manifest.endsWith('.json') ? '"version"[[:space:]]*:' : '^version[[:space:]]*=')

/**
 * Ce que l'aperçu de version dit d'un manifeste changé (Mathis, V2 de la rétro de la mission xhigh) :
 * sa version, et soit celle d'où il part quand elle a déjà changé depuis `fork` (le point où la
 * branche quitte le distant), soit les commits faits depuis son dernier changement de version, hors
 * fusions (le « Merge branch » de chaque groupe ne compte pas). Null s'il ne se lit pas.
 */
async function measureUnit($: any, dir: string, fork: string, manifest: string, isBumped: boolean): Promise<VersionUnit | null> {
  const now = await runGit($, dir, ['show', `HEAD:${manifest}`], 5000)
  const fields = now.exitCode === 0 ? manifestFields(now.stdout) : null
  if (!fields) return null
  const folder = manifest.endsWith('.claude-plugin/plugin.json') ? manifest.slice(0, -'/.claude-plugin/plugin.json'.length) : manifest.replace(/\/?[^/]*$/, '')
  const name = fields.name ?? (folder.split('/').pop() || 'projet')
  if (isBumped) {
    const before = await runGit($, dir, ['show', `${fork}:${manifest}`], 5000)
    const from = before.exitCode === 0 ? manifestFields(before.stdout)?.version : undefined
    return from !== undefined && from !== fields.version ? { name, version: fields.version, from } : { name, version: fields.version }
  }
  const last = await runGit($, dir, ['log', '-1', '--format=%H', '-G', versionLinePattern(manifest), '--', manifest], 10_000)
  const range = last.exitCode === 0 && last.stdout !== '' ? [`${last.stdout}..HEAD`] : ['HEAD']
  const log = await runGit($, dir, ['log', '--no-merges', '--max-count=500', '--format=%x1e%s%x1f%b', ...range, '--', folder === '' ? '.' : folder], 10_000)
  if (log.exitCode !== 0) return null
  const commits = log.stdout
    .split('\x1e')
    .filter(c => c.trim() !== '')
    .map(c => {
      const [subject = '', body = ''] = c.split('\x1f')
      return { subject: subject.trim(), isBreaking: /^BREAKING[ -]CHANGE:/m.test(body) }
    })
  return { name, version: fields.version, commits }
}

/**
 * Les versions déjà posées face au distant (`base` : la branche suivie, sinon origin/main) : les
 * fichiers changés depuis, les manifestes de version du dépôt (ceux que liste la marketplace quand le
 * dépôt en a une : un plugin d'essai non publié ne compte pas) et ceux dont la ligne de version a changé ;
 * puis, pour l'aperçu, chaque manifeste changé (`measureUnit`).
 */
async function measureVersions($: any, dir: string, base: string): Promise<{ isVersionSet: boolean | null; versionUnits: VersionUnit[] | null }> {
  const unknown = { isVersionSet: null, versionUnits: null }
  const changed = await runGit($, dir, ['diff', '--name-only', `${base}...HEAD`], 10_000)
  if (changed.exitCode !== 0) return unknown
  const listed = await runGit($, dir, ['ls-files', ...VERSION_MANIFESTS.flatMap(m => [m, `*/${m}`])], 10_000)
  if (listed.exitCode !== 0) return unknown
  let manifests = listed.stdout.split('\n').filter(Boolean)
  const market = await runGit($, dir, ['show', 'HEAD:.claude-plugin/marketplace.json'], 5000)
  if (market.exitCode === 0) {
    try {
      const sources = (JSON.parse(market.stdout).plugins ?? []).map((p: any) => String(p?.source ?? '').replace(/^\.\//, '').replace(/\/+$/, ''))
      manifests = manifests.filter(m => sources.some((s: string) => m === `${s}/.claude-plugin/plugin.json`))
    } catch {
      // Marketplace illisible : tous les manifestes comptent.
    }
  }
  const files = changed.stdout.split('\n').filter(Boolean)
  const bumped: string[] = []
  for (const m of manifests) {
    if (!files.includes(m)) continue
    const diff = await runGit($, dir, ['diff', '-U0', `${base}...HEAD`, '--', m], 5000)
    if (/^\+\s*("version"\s*:|version\s*=)/m.test(diff.stdout)) bumped.push(m)
  }
  const isVersionSet = versionSet(files, manifests, bumped)
  const fork = (await runGit($, dir, ['merge-base', base, 'HEAD'], 5000)).stdout
  const versionUnits: VersionUnit[] = []
  for (const m of touchedManifests(files, manifests)) {
    const unit = fork ? await measureUnit($, dir, fork, m, bumped.includes(m)) : null
    if (unit) versionUnits.push(unit)
  }
  return { isVersionSet, versionUnits }
}

/**
 * Le retard d'un dossier (racine de son worktree) sur le distant, d'après les références déjà
 * rapportées par le dernier fetch (communes à tous les worktrees du dépôt) : rien de lent ici, sinon
 * quelques `git diff` locaux pour les versions.
 */
export async function measureIn($: any, dir: string, main: string): Promise<Pick<SyncState, 'behindMain' | 'behindUpstream' | 'aheadMain' | 'branch' | 'isOnMain' | 'remoteKey' | 'dir' | 'isVersionSet' | 'versionUnits'>> {
  const branch = (await runGit($, dir, ['rev-parse', '--abbrev-ref', 'HEAD'], 5000)).stdout || null
  const count = async (range: string): Promise<number | null> => {
    const res = await runGit($, dir, ['rev-list', '--count', range], 5000)
    const n = Number(res.stdout)
    return res.exitCode === 0 && res.stdout !== '' && Number.isFinite(n) ? n : null
  }
  const behindMain = main ? await count(`HEAD..origin/${main}`) : null
  const aheadMain = main ? await count(`origin/${main}..HEAD`) : null
  const upstream = await runGit($, dir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], 5000)
  const behindUpstream = upstream.exitCode === 0 && upstream.stdout ? await count('HEAD..@{u}') : null
  const mainSha = main ? (await runGit($, dir, ['rev-parse', `origin/${main}`], 5000)).stdout : ''
  const upSha = upstream.exitCode === 0 ? (await runGit($, dir, ['rev-parse', '@{u}'], 5000)).stdout : ''
  const base = upstream.exitCode === 0 && upstream.stdout ? '@{u}' : main ? `origin/${main}` : ''
  const { isVersionSet, versionUnits } = base ? await measureVersions($, dir, base) : { isVersionSet: null, versionUnits: null }
  return {
    isVersionSet,
    versionUnits,
    behindMain,
    behindUpstream,
    aheadMain,
    branch,
    isOnMain: branch !== null && branch === main,
    remoteKey: mainSha || upSha ? `${mainSha}|${upSha}` : null,
    dir,
  }
}

/** Les commits lus pour l'aperçu d'une livraison ; `isRead` : la liste a été lue ; `total` : leur compte, null quand il ne se lit pas. */
type PreviewRead = { entries: { line: string; at: number }[]; isRead: boolean; total: number | null }

/** Les commits d'une plage, sans les fusions, les plus récents d'abord et `PREVIEW_MAX` au plus, avec leur compte entier. Deux lectures de git. */
async function readPreview($: any, root: string, range: readonly string[]): Promise<PreviewRead> {
  const count = await runGit($, root, ['rev-list', '--no-merges', '--count', ...range], 5000)
  const log = await runGit($, root, ['log', '--no-merges', `--max-count=${PREVIEW_MAX}`, '--format=%h%x1f%ct%x1f%s', ...range], 10_000)
  const entries: PreviewRead['entries'] = []
  for (const line of log.exitCode === 0 ? log.stdout.split('\n') : []) {
    const [sha, ct, subject] = line.split('\u001f')
    if (!sha || !subject) continue
    entries.push({ line: `${sha} ${subject}`, at: Number(ct) * 1000 })
  }
  const total = Number(count.stdout)
  return { entries, isRead: log.exitCode === 0, total: count.exitCode === 0 && Number.isFinite(total) ? total : null }
}

/**
 * Les commits de l'aperçu, avec ce dont ils dépendent (`logKey`), relus seulement quand il change ; `more` : ceux que la liste ne
 * montre pas. `key` : le `logKey` d'une lecture à garder, vide pour une lecture à refaire.
 */
export type PreviewLog = { key: string; entries: PreviewRead['entries']; more: number }

const hidden = ({ entries, total }: PreviewRead): number => (total !== null && total > entries.length ? total - entries.length : 0)

/** L'aperçu face au dépôt distant : les commits de la branche absents de sa branche suivie, sinon de la branche par défaut d'`origin`. */
export async function remotePreview($: any, root: string, kept: PreviewLog | null): Promise<{ logKey: string; log: PreviewLog }> {
  const head = (await runGit($, root, ['rev-parse', 'HEAD'], 5000)).stdout
  const upstream = await runGit($, root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], 5000)
  const base = upstream.exitCode === 0 && upstream.stdout ? '@{u}' : 'origin/HEAD'
  const baseSha = (await runGit($, root, ['rev-parse', base], 5000)).stdout
  const logKey = `${head}|${baseSha}`
  if (kept?.key === logKey) return { logKey, log: kept }
  const got = await readPreview($, root, [`${base}..HEAD`])
  // Une relecture ratée ne se garde pas : la suivante la refait, sinon les missions à attendre resteraient tues jusqu'au prochain commit.
  return { logKey, log: { key: got.isRead ? logKey : '', entries: got.entries, more: hidden(got) } }
}

/**
 * L'aperçu sans dépôt distant : les commits de la branche faits depuis le début de la plus ancienne mission à livrer
 * (`previewSince`, dont seul l'entier entre dans une commande) ; ils peuvent être déjà publiés ailleurs. Une des lectures ratée
 * ne liste rien et se dit dans `logKey` : le clic sur cette carte vide ne vaut plus une fois les commits lus. `since` null
 * (un début hors forme) : aucune lecture de commits, rien de listé. Limite : git remonte la branche et s'arrête au premier commit plus
 * vieux que cette date ; un commit récent posé sous un commit à la date plus ancienne (une horloge déréglée) n'y est pas.
 * D'abord la branche suivie : celle d'un distant d'un autre nom qu'`origin` donne à quoi comparer, et l'aperçu est alors celui
 * de `remotePreview`. Une branche suivie de ce dépôt même n'est pas un distant. git répond 128 sans branche suivie ; tout autre
 * échec ne dit pas s'il y a à quoi comparer, et rien n'est listé. `isSince` : cet aperçu compte bien depuis cette date.
 */
export async function sincePreview($: any, root: string, since: PreviewSince | null, kept: PreviewLog | null): Promise<{ logKey: string; log: PreviewLog; isSince: boolean }> {
  const upstream = await runGit($, root, ['rev-parse', '--symbolic-full-name', '@{u}'], 5000)
  if (upstream.exitCode === 0 && upstream.stdout.startsWith('refs/remotes/')) return { ...(await remotePreview($, root, kept)), isSince: false }
  if (upstream.exitCode !== 0 && upstream.exitCode !== 128) return { logKey: 'branche suivie pas lue', log: { key: '', entries: [], more: 0 }, isSince: false }
  if (since === null) return { logKey: 'depuis ?', log: { key: '', entries: [], more: 0 }, isSince: false }
  const head = await runGit($, root, ['rev-parse', 'HEAD'], 5000)
  const logKey = `${head.stdout}|depuis ${since.id} ${since.seconds}`
  if (kept?.key === logKey) return { logKey, log: kept, isSince: true }
  const got = head.exitCode === 0 ? await readPreview($, root, ['--no-show-signature', `--max-age=${since.seconds}`, 'HEAD', '--']) : null
  if (!got?.isRead || got.total === null) return { logKey: `${logKey} pas lu`, log: { key: '', entries: [], more: 0 }, isSince: true }
  return { logKey, log: { key: logKey, entries: got.entries, more: hidden(got) }, isSince: true }
}

/** La présence du dépôt distant dans l'état gardé ; un état d'avant ce champ vaut « pas lu ». */
export const remoteState = (sync: SyncState): RemoteState => sync.remote ?? 'unread'

/** git a dit que ce projet n'a pas de dépôt distant (pas d'`origin`, ou pas de dépôt) ; « pas lu » ne le dit pas. */
export const hasNoRemote = (sync: SyncState): boolean => remoteState(sync) === 'none' || remoteState(sync) === 'no-git'

/**
 * Le message de git (en anglais, `LC_ALL=C`) quand il a cherché un dépôt jusqu'en haut sans en trouver : « (or any of the
 * parent directories) » ou « (or any parent up to mount point …) ». « not a git repository: <chemin> », sans cette
 * parenthèse, parle du dossier que désigne un fichier `.git` (un worktree dont le dépôt principal manque), pas de celui-ci.
 */
const NO_GIT_MESSAGE = /not a git repository \(or any/

/** « Pas d'`origin` » : le code 2 depuis git 2.30, dans toute langue ; avant, le code 128 et ce message, lu en anglais seulement. */
const saysNoOrigin = (said: { exitCode: number; stderr: string }): boolean => said.exitCode === 2 || (said.exitCode === 128 && /No such remote/.test(said.stderr))

/** Une adresse sur GitHub : elle seule a une étape « pull request ». */
const isGitHubUrl = (url: string): boolean => /github\.com[:/]/i.test(url)

/** Ce que git répond de la présence d'`origin` ; null pour une lecture ratée, qui ne dit rien. */
async function askRemote($: any, root: string): Promise<{ remote: Exclude<RemoteState, 'unread'>; url: string } | null> {
  const inside = await runGitSaying($, root, ['rev-parse', '--is-inside-work-tree'], 5000, { LC_ALL: 'C' })
  if (inside.exitCode === 128 && NO_GIT_MESSAGE.test(inside.stderr)) return { remote: 'no-git', url: '' }
  if (inside.exitCode !== 0 || inside.stdout !== 'true') return null
  const origin = await runGitSaying($, root, ['remote', 'get-url', 'origin'], 5000, {})
  if (saysNoOrigin(origin)) return { remote: 'none', url: '' }
  if (origin.exitCode !== 0 || origin.stdout === '') return null
  return { remote: 'remote', url: origin.stdout }
}

/** Le numéro de la dernière lecture de la présence partie, et de la plus récente gardée. */
let remoteAsked = 0
let remoteKept = 0
/** L'adresse d'`origin` de la lecture gardée (« » sans distant ; null avant la première), et combien de fois elle a changé : jamais écrits dans l'état. */
let remoteUrl: string | null = null
let remoteMoves = 0
/** Les lectures réussies se gardent une à une : chacune juge l'état que la précédente a fini d'écrire. */
let remoteTurn: Promise<unknown> = Promise.resolve()

/**
 * Relit la présence du dépôt distant et l'écrit quand elle a changé : la seule écriture de cette valeur. Une lecture
 * ratée n'écrit rien (la dernière valeur lue reste), ni une lecture partie avant une autre déjà gardée (la veille du COO,
 * le clic « ▶ Livrer » et la mesure entière peuvent lire en même temps). Sans distant, le retard se remet à zéro : surtout
 * pas un « À jour avec le distant ». Rend ce que cette lecture-là a vu (`seen`, « pas lu » pour une lecture ratée, quelle
 * que soit la valeur gardée), et, quand elle a réussi et que l'état dit « distant », le compte des changements d'adresse à
 * ce moment-là (`moves` ; null sinon).
 */
async function lookRemote($: any): Promise<{ seen: RemoteState; moves: number | null }> {
  const root = (await read($, boardAtom))?.root ?? ''
  if (root === '') return { seen: 'unread', moves: null }
  const asked = ++remoteAsked
  const seen = await askRemote($, root)
  if (seen === null) return { seen: 'unread', moves: null }
  const turn = remoteTurn.then(async (): Promise<number | null> => {
    const sync: SyncState = await read($, syncAtom)
    if (asked <= remoteKept) return remoteState(sync) === 'remote' ? remoteMoves : null
    remoteKept = asked
    if (remoteUrl !== seen.url) remoteMoves += 1
    remoteUrl = seen.url
    const isGitHub = isGitHubUrl(seen.url)
    // Un `origin` déjà mesuré qui change d'adresse : la mesure suivante écrit GitHub avec la branche et le retard, comme
    // un tout (`checkRemote`) ; GitHub seul, à côté de la branche de l'ancienne adresse, ferait une étape « pull request » à tort.
    if (remoteState(sync) !== seen.remote || (sync.isGitHub !== isGitHub && sync.checkedAt === null)) {
      const reset = seen.remote === 'remote' ? {} : { behindMain: null, behindUpstream: null, remoteKey: null, checkedAt: null }
      await update($, syncAtom, s => ({ ...s, ...reset, remote: seen.remote, isGitHub }))
      $.ui.invalidate('ui.render')
    }
    return seen.remote === 'remote' ? remoteMoves : null
  })
  remoteTurn = turn.catch(() => undefined)
  return { seen: seen.remote, moves: await turn }
}

/** La présence du dépôt distant relue et gardée (`lookRemote`) : le compte des changements d'adresse quand elle dit « distant », null sinon. */
async function readRemote($: any): Promise<number | null> {
  return (await lookRemote($)).moves
}

/**
 * La présence du dépôt distant relue et gardée, pour un geste de la livraison : ce que git répond maintenant, jamais une
 * valeur plus ancienne. « Distant » aussi quand une lecture plus récente, déjà gardée, l'a vu ; « pas lu » quand git ne
 * répond pas, ou que la lecture lève.
 */
export async function askedRemote($: any): Promise<RemoteState> {
  try {
    const { seen, moves } = await lookRemote($)
    return moves !== null ? 'remote' : seen
  } catch {
    return 'unread'
  }
}

/**
 * Ce qui retient une étape que Claude mène d'une livraison sans distant, `origin` relu à l'instant (textes validés par la
 * personne) : `origin` présent, ou une réponse autre que « pas d'`origin` » (git muet, dépôt disparu en route) ; vide quand
 * l'étape peut partir.
 */
export async function originHold($: any): Promise<string> {
  const seen = await askedRemote($)
  return seen === 'none' ? '' : seen === 'remote' ? '◆ Rien ne part : un dépôt distant « origin » est apparu dans le dossier de travail.' : ORIGIN_UNREAD
}

/** La phrase d'une relecture ratée d'`origin` (texte validé par la personne). */
export const ORIGIN_UNREAD = '◆ Rien ne part : le dépôt distant ne se relit pas ; reclique dans un instant.'

/**
 * La veille du COO : la présence relue, sans `git fetch`. Un distant dont le reste (la branche, le retard) n'est pas
 * mesuré, un `origin` ajouté en route, fait partir la mesure entière, sans `git fetch` non plus : l'étape « pull request »
 * d'une livraison en dépend.
 */
export async function watchRemote($: any) {
  if ((await readRemote($)) !== null && (await read($, syncAtom)).checkedAt === null) scheduleCheck($, false, true)
}

/**
 * Mesure le retard sur le distant, sa présence relue d'abord (`readRemote`) : `git fetch` (sans toucher aux fichiers ni aux branches
 * locales), puis les commits de origin/main et de la branche suivie absents du dossier où l'on code.
 * Ce dossier est le worktree de la session quand elle travaille dans un autre worktree du dépôt que
 * la racine du board (dossier principal resté sur main pour un service, code sur `dev` dans
 * `.claude/worktrees/dev`) ; sinon la racine du board.
 * Toujours lancé hors d'un hook d'outil (minuterie) : le fetch peut prendre quelques secondes.
 * `isWatch` : la mesure vient de la veille du COO (`watchRemote`), sans commande git de Claude avant elle.
 */
export async function checkRemote($: any, isFetching: boolean, isWatch = false) {
  if (isChecking) return
  isChecking = true
  try {
    const moves = await readRemote($)
    if (moves === null) return
    const root = (await read($, boardAtom))?.root ?? ''
    if (isFetching) await runGit($, root, ['fetch', '--quiet', '--prune', 'origin'])
    const head = await runGit($, root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], 5000)
    let main = head.exitCode === 0 && head.stdout.startsWith('origin/') ? head.stdout.slice('origin/'.length) : ''
    if (main === '') {
      for (const name of ['main', 'master']) {
        if ((await runGit($, root, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${name}`], 5000)).exitCode === 0) {
          main = name
          break
        }
      }
    }
    // Un `origin` ajouté en route, dont la branche par défaut n'est pas encore connue ici : « pas sur elle » serait une
    // supposition, et la livraison en tirerait une étape « pull request ». La veille n'écrit rien, la suivante redemande.
    if (main === '' && isWatch) return
    let cwd = ''
    await quietly(async () => {
      cwd = String((await $.session.cwd()) ?? '')
    })
    const here = cwd !== '' ? await toplevel($, cwd) : null
    const dir = here !== null && !samePath(here, root) ? here : normRoot(root)
    const measured = await measureIn($, dir, main)
    const now = await $.clock.now()
    // `origin` retiré ou changé pendant le `git fetch`, d'après une lecture plus récente : cette mesure ne vaut plus.
    await update($, syncAtom, s => (moves === remoteMoves ? { ...s, ...measured, isGitHub: isGitHubUrl(remoteUrl ?? ''), main: main || null, checkedAt: now } : s))
  } finally {
    isChecking = false
  }
}

/** Relance la mesure à la prochaine occasion, hors du hook en cours. */
export function scheduleCheck($: any, isFetching: boolean, isWatch = false) {
  $.clock.after(0, () => void checkRemote($, isFetching, isWatch))
}

/** La clé de la dernière surveillance dont le résumé a été donné, par projet. */
const morningKey = (root: string): string => `coo-night-morning:${normRoot(root)}`

/**
 * Le résumé de la dernière surveillance arrêtée, s'il n'a pas encore été donné (puis noté donné) : ses lignes du
 * journal, ou le journal illisible ; null sans surveillance arrêtée, ou déjà résumée.
 */
export async function morningDue($: any, root: string): Promise<NightMorning | null> {
  const got = await readNight($, root)
  if (got.state !== 'off') return null
  let shown: unknown
  await quietly(async () => {
    shown = await $.store.get(morningKey(root))
  })
  if (shown === got.last.id) return null
  const lines = await nightLogLinesOf($, root, got.last.id)
  await quietly(() => $.store.set(morningKey(root), got.last.id))
  const base = { watch: got.last.id, at: got.last.at, why: got.last.why }
  return lines === null ? { ...base, unread: true } : { ...base, lines }
}

/**
 * Les origines d'un `/flow archive on` reçues comme un geste de la personne : Entrée au prompt
 * (`composer`), un message par Remote Control (`bridge`), le message que l'app Desktop fait entrer (`sdk`).
 */
const CONSENT_ORIGINS: ReadonlySet<string> = new Set(['composer', 'bridge', 'sdk'])

/** La clé de `$.store` de l'accord d'archivage d'office (`{ at }`), commune aux projets de ce poste. */
const ARCHIVE_CONSENT_KEY = 'archive-consent'

/** Relit l'accord d'archivage d'office : une valeur sans date lisible vaut « pas d'accord ». */
export async function loadArchiveConsent($: any) {
  archiveConsent.at = consentAt(await $.store.get(ARCHIVE_CONSENT_KEY), await $.clock.now())
}

/**
 * `/flow archive on|off` : l'accord, donné d'avance, d'archiver les sessions de l'app que la fermeture
 * a vérifiées (décision de Mathis du 02/11/2026 : un réglage d'accord, donné une fois).
 * `on` ne vient que d'un geste de la personne (liste blanche `CONSENT_ORIGINS` ; origine absente, plugin,
 * tâche programmée, autre session : refusé) ; `off`, qui ne fait que retirer l'accord, de partout. Sans
 * argument : l'état.
 */
export async function runArchiveConsent($: any, value: string | undefined, origin: string | undefined, now: number) {
  await quietly(() => loadArchiveConsent($))
  if (value === undefined) return { text: archiveStateText() }
  if (value === 'on' && (origin === undefined || !CONSENT_ORIGINS.has(origin))) return { text: 'Refusé : seul ton propre geste donne l’accord d’archivage (tape /flow archive on).' }
  return { text: await writeArchiveConsent($, value === 'on', now) }
}

/** L'état de l'accord d'archivage d'office, en une phrase (réponse de `/flow archive`, toast de l'interrupteur). */
const archiveStateText = (): string =>
  archiveConsent.at !== null
    ? `Archivage d’office allumé depuis le ${consentDay(archiveConsent.at)} : Claude archive sans redemander les sessions de l’app que la fermeture d’un groupe ou des pistes a vérifiées (/flow archive off pour l’éteindre).`
    : 'Archivage d’office éteint : Claude te demande ton accord avant d’archiver une session de l’app (/flow archive on pour le donner d’avance).'

/** Écrit (`isOn`) ou retire l'accord, puis rend l'état ; une écriture ratée ne change rien. */
async function writeArchiveConsent($: any, isOn: boolean, now: number): Promise<string> {
  try {
    if (isOn) await $.store.set(ARCHIVE_CONSENT_KEY, { at: now })
    else await $.store.delete(ARCHIVE_CONSENT_KEY)
  } catch {
    return 'L’accord n’a pas pu s’écrire : rien n’a changé.'
  }
  archiveConsent.at = isOn ? now : null
  return archiveStateText()
}

/**
 * L'interrupteur de l'onglet Commandes : un clic dans le panneau, ton geste comme `/flow archive` tapé
 * (ni Claude ni un plugin ne cliquent), allume ou éteint l'accord d'après l'état relu juste avant.
 */
export async function toggleArchiveConsent($: any) {
  await quietly(() => loadArchiveConsent($))
  const text = await writeArchiveConsent($, archiveConsent.at === null, await $.clock.now())
  await quietly(() => $.ui.toast(text))
  $.ui.invalidate('ui.render')
}
