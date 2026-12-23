// Le réglage « modèle et effort par rôle » de ce poste, commun à tous les projets (les rôles et la forme : `roles.ts`).
// Deux fichiers sous `<dossier de Claude>/flow-board/`, chacun avec un seul genre d'écrivain : celui des clics de la page
// « Réglages », et celui que `scripts/sync.py` recalcule en rapprochant ce poste et les autres, que flow-board lit sans y toucher. Aucun
// autre module ne lit ces fichiers, et leur chemin ne dépend d'aucune valeur lue.
// Invariant de l'écriture (fixé par la personne) : « Un clic ne change jamais que ce qu'il vise : un rôle, ou tous les rôles
// pour « Tout remettre au défaut ». Le fichier est relu sous verrou juste avant l'écriture. Une écriture interrompue ne laisse
// jamais un fichier illisible ni à moitié écrit. Une lecture ratée donne les défauts, jamais un réglage partiel. » Les COO de
// plusieurs projets écrivent ce fichier : un seul chemin d'écriture, `writeRoles`.

import { isSettingMissing } from './relais-choix.ts'
import { EMPTY_ROLES, changedEntries, rewriteRoles, type RoleChange } from './roles-edit.ts'
import { ROLES_FILE_MAX, parseRolesFile, settleRoles, unreadRoles, withoutFable, type RoleId, type RoleSetting, type RoleValue, type RoleValueOf, type RolesFile, type RolesRead, type RolesStored } from './roles.ts'
import { claudeHome } from './socle-session.ts'

const HERE_NAME = 'modeles-par-role.json'
const RECEIVED_NAME = 'modeles-par-role.recu.json'

/** Le fichier des clics de ce poste et celui que la synchro reçoit, sous le dossier de Claude. */
export const rolesPaths = (home: string): { here: string; received: string } => ({ here: `${home}/flow-board/${HERE_NAME}`, received: `${home}/flow-board/${RECEIVED_NAME}` })

/** Ce que la mémoire garde d'un fichier : son contenu et la marque du disque à laquelle il a été lu (null : absent). */
type Kept = { mark: string | null; file: RolesFile }
const kept = new Map<string, Kept>()

/**
 * Un fichier changé il y a moins que cela n'est pas gardé en mémoire : deux écritures de même taille dans le même tic de
 * l'horloge du disque auraient la même marque.
 */
const SETTLED_MS = 2_000

/** L'erreur du moteur pour un nom absent finit par ces mots, jamais pour un refus. */
const isMissingError = (error: unknown): boolean => /failed: ENOENT\s*$/.test(String(error))

/**
 * Un des deux fichiers, tel que le disque le rend, de `size` octets (NaN quand rien ne le dit). Une lecture qui lève ne vaut
 * « absent » que si la liste du dossier le confirme.
 */
async function readStored($: any, home: string, path: string, size: number): Promise<RolesStored> {
  if (size > ROLES_FILE_MAX) return { kind: 'huge' }
  try {
    return { kind: 'text', text: String(await $.fs.read(path)) }
  } catch {
    return { kind: (await isSettingMissing($, home, path)) ? 'absent' : 'unread' }
  }
}

/**
 * Un des deux fichiers, relu seulement quand le disque dit qu'il a changé : sa `version` (absente avant Claude Code
 * 2.1.333), sa date ou sa taille. Les trois comptent : la `version` d'un lien symbolique est celle du lien, pas du fichier
 * où il mène, que seules la date et la taille décrivent. Une absence, une fois confirmée, tient tant que le disque répond
 * « absent » ; une lecture ratée n'est jamais gardée.
 */
async function loadFile($: any, home: string, path: string, now: number): Promise<RolesFile> {
  const held = kept.get(path)
  let mark: string | null = null
  let size = NaN
  let isSettled = false
  try {
    const stat = await $.fs.stat(path)
    size = Number(stat.size)
    mark = `${stat.version}:${stat.mtimeMs}:${stat.size}`
    isSettled = now - Number(stat.mtimeMs) > SETTLED_MS
  } catch (error) {
    if (held?.file.state === 'absent' && isMissingError(error)) return held.file
  }
  if (held && mark !== null && held.mark === mark) return held.file
  kept.delete(path)
  const stored = await readStored($, home, path, size)
  const file = parseRolesFile(stored)
  if (stored.kind === 'absent') kept.set(path, { mark: null, file })
  else if (stored.kind !== 'unread' && isSettled) kept.set(path, { mark, file })
  return file
}

/** Le réglage de chaque rôle à l'instant, d'après les deux fichiers. Jamais d'écriture ; ce qui lève vaut une lecture ratée. */
export async function loadRoles($: any): Promise<RolesRead> {
  const home = claudeHome($)
  if (home === null) return unreadRoles('nowhere')
  try {
    const paths = rolesPaths(home)
    const now = Number(await $.clock.now())
    // Sans heure, une date trop loin dans le futur ne se verrait pas : rien ne se juge.
    if (!Number.isFinite(now)) return unreadRoles('here')
    return settleRoles(await loadFile($, home, paths.here, now), await loadFile($, home, paths.received, now), now)
  } catch {
    return unreadRoles('here')
  }
}

/**
 * Fable indisponible pour cette discussion (un échec de limite ou de facturation juste après une requête partie sur
 * Fable) : jusqu'à sa fin (`session.end`, `/clear` et `/resume` compris). En mémoire du mod seulement, rien sur le
 * disque : un rechargement du mod rend Fable.
 */
let isFableOff = false
export const turnFableOff = (): void => {
  isFableOff = true
}
export const turnFableOn = (): void => {
  isFableOff = false
}
export const isFableTurnedOff = (): boolean => isFableOff

/**
 * Le réglage en vigueur dans cette discussion : celui de `loadRoles`, sauf un rôle qui vaut Fable quand il y est
 * indisponible (`withoutFable`). Lu par le fil principal (sa règle, son bandeau, la note des rôles que Claude applique
 * lui-même) et par le remplissage d'un appel de l'outil Agent, qu'un spécialiste peut lancer aussi ; la page
 * « Réglages », qui montre et écrit ce que gardent les fichiers, lit `loadRoles`, et une demande de lancement choisit la
 * sienne.
 */
export async function rolesNow($: any): Promise<RolesRead['settings']> {
  const { settings } = await loadRoles($)
  return isFableOff ? withoutFable(settings) : settings
}

/** Le réglage en vigueur d'un rôle dans cette discussion, et d'où il vient. */
export async function roleSetting<I extends RoleId>($: any, id: I): Promise<RoleSetting<RoleValueOf<I>>> {
  return (await rolesNow($))[id]
}

// L'écriture d'un clic.

/** Les essais pour prendre le verrou, et l'attente entre deux. */
const LOCK_TRIES = 5
const LOCK_WAIT_MS = 200
/** L'âge au-delà duquel un verrou est celui d'une écriture morte : il se retire. */
const LOCK_OLD_MS = 30_000
/** La durée au-delà de laquelle une écriture abandonne son propre verrou : un autre va pouvoir le retirer. */
const LOCK_HOLD_MS = 20_000
/** Les essais du renommage, refusé sous Windows tant qu'un autre programme lit le fichier, et l'attente entre deux. */
const RENAME_TRIES = 3
const RENAME_WAIT_MS = 300
/** Les essais du retrait d'un fichier de cette écriture, et l'attente entre deux. */
const DROP_TRIES = 3
const DROP_WAIT_MS = 200
/** L'âge au-delà duquel un fichier temporaire est celui d'une écriture morte. */
const TEMP_OLD_MS = 86_400_000

/** Une marque tirée au sort pour une écriture, pas pour le processus : après un rechargement, deux copies du mod y vivent. */
const MARK_LENGTH = 20
const newMark = (): string => Array.from({ length: MARK_LENGTH }, () => Math.floor(Math.random() * 36).toString(36)).join('')
/** Le nom du fichier temporaire d'une écriture ; `TEMP_NAME` n'en reconnaît aucun autre. */
const tempPath = (here: string, mark: string): string => `${here}.${mark}.tmp`
const TEMP_NAME = new RegExp(`^modeles-par-role\\.json\\.[0-9a-z]{${MARK_LENGTH}}\\.tmp$`)

async function clockNow($: any): Promise<number> {
  return Math.floor(Number(await $.clock.now()))
}

/** Ce que ce Claude Code permet : écrire sous condition et renommer ; `old`, il est trop ancien ; null, pas encore su. */
let engine: 'able' | 'old' | null = null

/**
 * Dit si ce Claude Code sait écrire le réglage sans risque, sans rien changer sur le disque : un Claude Code d'avant 2.1.333
 * perd la condition d'une écriture sans le dire, et le verrou n'en serait plus un. Le retrait sous condition d'un nom absent,
 * arrivé avec elle, le révèle. `unknown` : la question n'a pas eu de réponse, et se reposera.
 */
export async function rolesEngine($: any): Promise<'able' | 'old' | 'unknown'> {
  const home = claudeHome($)
  if (engine !== null || home === null) return engine ?? 'unknown'
  try {
    const probe = await $.fs.remove(`${rolesPaths(home).here}.${newMark()}.sonde`, { ifVersion: 1 })
    if (probe?.isDeleted === false) engine = 'able'
  } catch (error) {
    if ((error as Error | undefined)?.name === 'TypeError') engine = 'old'
  }
  return engine ?? 'unknown'
}

/**
 * Retire un fichier ordinaire que `isDoomed` condamne d'après son âge, à la version où il a été jugé : changé entre-temps, il
 * reste. Rend vrai quand il est retiré ; sans version, rien ne se retire.
 */
async function removeFile($: any, path: string, isDoomed: (age: number) => boolean): Promise<boolean> {
  try {
    const stat = await $.fs.stat(path)
    if (stat.kind !== 'file' || stat.isLink || typeof stat.version !== 'number' || !isDoomed((await clockNow($)) - Number(stat.mtimeMs))) return false
    return (await $.fs.remove(path, { ifVersion: stat.version }))?.isDeleted === true
  } catch {
    return false
  }
}

/** Le verrou d'une écriture : son fichier, sa marque, la version de sa création et l'heure d'avant elle. */
type Lock = { path: string; mark: string; version: number | undefined; at: number }

/**
 * Prend le verrou : un fichier que le moteur ne crée que s'il n'existe pas. Présent, même vide ou à moitié écrit, il est
 * tenu ; vieux de plus de 30 secondes, il est retiré, une seule fois, puis la création est retentée une seule fois. Daté dans
 * le futur, il n'est pas vieux.
 */
async function takeLock($: any, path: string, mark: string): Promise<Lock | 'busy' | 'failed'> {
  let isReaped = false
  for (let n = 1; ; n++) {
    const lock: Lock = { path, mark, version: undefined, at: await clockNow($) }
    try {
      const made = await $.fs.write(path, mark, { ifVersion: 0 })
      if (made?.isSet === true) return { ...lock, version: made.version }
      if (made?.isSet !== false) {
        await releaseLock($, lock)
        return 'failed'
      }
    } catch (error) {
      // Le moteur fait attendre son tour à une écriture du même nom, et la refuse par ces deux erreurs.
      if (!/\b(ELOCKED|EBUSY)\b/.test(String(error))) {
        await releaseLock($, lock)
        return 'failed'
      }
    }
    if (isReaped) return 'busy'
    isReaped = await removeFile($, path, age => age > LOCK_OLD_MS)
    if (isReaped) continue
    if (n >= LOCK_TRIES) return 'busy'
    await $.clock.sleep(LOCK_WAIT_MS)
  }
}

/** Le verrou est encore à cette écriture : pris depuis peu, et son fichier porte sa marque. */
async function isStillHeld($: any, lock: Lock): Promise<boolean> {
  return (await clockNow($)) - lock.at <= LOCK_HOLD_MS && String(await $.fs.read(lock.path)) === lock.mark
}

/**
 * Retire un fichier que cette écriture a créé : trois essais, car un autre programme peut le tenir un instant. Avec `mark`, il
 * ne part que s'il la porte encore : sa version se lit avant son texte, pour qu'un verrou repris entre les deux par une autre
 * écriture ne soit jamais retiré. `made` : la version de sa création, quand le disque n'en dit pas.
 */
async function dropOwn($: any, path: string, made: number | undefined, mark?: string): Promise<void> {
  for (let n = 1; n <= DROP_TRIES; n++) {
    try {
      if (n > 1) await $.clock.sleep(DROP_WAIT_MS)
      const version = (await $.fs.stat(path)).version ?? made
      if (typeof version !== 'number' || (mark !== undefined && String(await $.fs.read(path)) !== mark)) return
      if ((await $.fs.remove(path, { ifVersion: version }))?.isDeleted === true) return
    } catch (error) {
      if (isMissingError(error)) return
    }
  }
}

/** Rend le verrou. Resté malgré tout, il se retire au premier clic d'après les 30 secondes. */
async function releaseLock($: any, lock: Lock): Promise<void> {
  await dropOwn($, lock.path, lock.version, lock.mark)
}

/** Copie le fichier hors forme à côté, sous un nom libre : la copie n'est jamais effacée. Rend faux quand elle n'est pas entière. */
async function setAside($: any, here: string, now: number): Promise<boolean> {
  const { size } = await $.fs.stat(here)
  let aside = `${here}.illisible-${now}`
  for (let n = 2; await $.fs.exists(aside); n++) {
    if (n > 20) return false
    aside = `${here}.illisible-${now}-${n}`
  }
  await $.fs.copy(here, aside)
  return (await $.fs.stat(aside)).size === size
}

/**
 * Met `text` à la place du fichier en un seul coup : écrit à côté dans un fichier temporaire, relu, puis renommé. Avant
 * chaque essai, le siège puis le verrou se relisent ; il reste, entre cette relecture et le renommage, un instant où une
 * écriture figée plus de 30 secondes peut croiser celle qui a repris son verrou : un clic est alors perdu, sans fichier abîmé.
 */
async function putInPlace($: any, here: string, lock: Lock, text: string, mayWrite: () => Promise<boolean>): Promise<RolesWrite> {
  const temp = tempPath(here, lock.mark)
  let made: number | undefined
  let isMoved = false
  try {
    const written = await $.fs.write(temp, text, { ifVersion: 0 })
    if (written?.isSet !== true) return 'failed'
    made = written.version
    // Un fichier trop gros ne se relirait pas.
    if (Number((await $.fs.stat(temp)).size) > ROLES_FILE_MAX || String(await $.fs.read(temp)) !== text) return 'failed'
    for (let n = 1; n <= RENAME_TRIES; n++) {
      if (n > 1) await $.clock.sleep(RENAME_WAIT_MS)
      if (!(await mayWrite())) return 'seat'
      if (!(await isStillHeld($, lock))) return 'busy'
      try {
        await $.fs.rename(temp, here)
        isMoved = true
        return 'written'
      } catch {
        // Refusé : un autre essai, puis l'échec se dit.
      }
    }
    return 'failed'
  } finally {
    if (!isMoved) await dropOwn($, temp, made)
  }
}

/** Le geste, sous le verrou : les deux fichiers relus sans la mémoire, puis la seule écriture que le geste demande. */
async function writeUnderLock($: any, home: string, lock: Lock, change: RoleChange, mayWrite: () => Promise<boolean>): Promise<RolesWrite | RolesWritten> {
  const { here, received } = rolesPaths(home)
  const readNow = async (path: string): Promise<RolesStored> => readStored($, home, path, await $.fs.stat(path).then((stat: any) => Number(stat.size), () => NaN))
  const stored = await readNow(here)
  const mine = parseRolesFile(stored)
  const theirs = parseRolesFile(await readNow(received))
  const now = await clockNow($)
  if (!Number.isFinite(now)) return 'failed'
  if (mine.state === 'newer' || theirs.state === 'newer') return 'newer'
  if (change.kind === 'repair') {
    // Seul un fichier encore hors forme se répare : une lecture ratée passagère, ou un fichier réparé entre-temps par une
    // autre discussion, ne vide jamais un réglage sain.
    if (mine.state !== 'form') return mine.state === 'unread' ? 'unread' : 'same'
    if (!(await mayWrite())) return 'seat'
    return (await setAside($, here, now)) ? putInPlace($, here, lock, EMPTY_ROLES, mayWrite) : 'failed'
  }
  if ([mine, theirs].some(file => file.state === 'form' || file.state === 'unread')) return 'unread'
  const entries = changedEntries(change, mine, theirs, now)
  if (typeof entries === 'string') return entries
  const text = rewriteRoles(stored.kind === 'text' ? stored.text : null, entries)
  const out = text === null ? 'failed' : await putInPlace($, here, lock, text, mayWrite)
  if (out !== 'written' || change.kind !== 'set') return out
  const { at: _, ...value } = entries.get(change.role) as { at: string } & RoleValue
  return { out, value }
}

/** Retire les fichiers temporaires de plus d'un jour que des écritures mortes ont laissés, et rien d'autre. */
async function dropDeadTemps($: any, here: string): Promise<void> {
  const dir = here.slice(0, here.lastIndexOf('/'))
  try {
    const names = ((await $.fs.list(dir)) as { name: string }[]).map(x => x.name).filter(name => TEMP_NAME.test(name))
    for (const name of names) await removeFile($, `${dir}/${name}`, age => age > TEMP_OLD_MS)
  } catch {
    // Un reste de plus d'un jour attend l'écriture suivante.
  }
}

/**
 * Ce qu'a donné un geste. `written` : le fichier porte le changement. Tout le reste n'a rien changé au fichier : `same`, il
 * n'y avait rien à changer ; `busy`, une autre écriture est en cours ; `unread`, un des deux fichiers ne se lit pas ;
 * `newer`, l'un d'eux vient d'une version plus récente ; `blocked`, l'entrée reçue de la synchro pour ce rôle est écartée et
 * le tient au défaut ; `seat`, cette discussion ne tient plus le siège du COO ; `old`, ce Claude Code ne sait pas écrire
 * sans risque ; `nowhere`, ce poste n'a pas d'endroit où garder le réglage ; `failed`, l'écriture a raté.
 */
export type RolesWrite = 'written' | 'same' | 'busy' | 'unread' | 'newer' | 'blocked' | 'seat' | 'old' | 'nowhere' | 'failed'

/** Ce que rend l'écrivain : le résultat du geste, et la valeur entière qu'un changement de rôle vient d'écrire. */
export type RolesWritten = { out: RolesWrite; value?: RoleValue }

async function writeOnce($: any, change: RoleChange, mayWrite: () => Promise<boolean>): Promise<RolesWrite | RolesWritten> {
  const home = claudeHome($)
  if (home === null) return 'nowhere'
  if (!(await mayWrite())) return 'seat'
  const able = await rolesEngine($)
  if (able !== 'able') return able === 'old' ? 'old' : 'failed'
  const { here } = rolesPaths(home)
  const lock = await takeLock($, `${here}.verrou`, newMark())
  if (typeof lock === 'string') return lock
  let result: RolesWrite | RolesWritten = 'failed'
  try {
    result = await writeUnderLock($, home, lock, change, mayWrite)
  } finally {
    await releaseLock($, lock)
  }
  if (result === 'written' || typeof result === 'object') await dropDeadTemps($, here)
  return result
}

/** Les écritures du réglage, une à la fois dans cette copie du mod. */
let saveChain: Promise<unknown> = Promise.resolve()

/**
 * Le seul écrivain du réglage de ce poste, pour les quatre gestes de la page. `mayWrite` dit si cette discussion tient
 * encore le siège du COO : relu avant de commencer, puis avant chaque écriture du fichier ou de sa copie. Un verrou
 * (`.verrou`, à côté) tient les autres discussions à l'écart ; tout ce qui rate laisse le fichier d'avant.
 */
export function writeRoles($: any, change: RoleChange, mayWrite: () => Promise<boolean>): Promise<RolesWritten> {
  const next = saveChain
    .then(() => writeOnce($, change, mayWrite))
    .catch((): RolesWrite => 'failed')
    .then(got => (typeof got === 'string' ? { out: got } : got))
  saveChain = next
  return next
}
