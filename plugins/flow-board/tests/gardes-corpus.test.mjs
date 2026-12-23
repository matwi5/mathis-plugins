// Chaque garde de forme exporté par un module de hooks/ passe le corpus hostile commun
// (CODING_STANDARDS.md, « Un garde de forme passe le corpus hostile commun ») : un garde absent de
// corpus-hostile.test.ts n'avait été vu qu'à la revue d'un ticket, et `breaksLine` (compaction.ts)
// avait échappé à ce test, qui ne lisait que closing.ts et model.ts et les seuls noms `is…` et `neutral…`.
//
// Un test Node (node --test, lancé par scripts/check.sh) : il lit toutes les sources par l'aide commune.
// Il se trompe du côté du faux rouge (CODING_STANDARDS.md) : tout export dont le nom a un préfixe
// verbal de prédicat (`is…`, `neutral…`, `has…`, `breaks…`, `opens…`…) ou dont la première ligne de
// déclaration dit un booléen (« ): boolean », « : (…) => boolean », un prédicat de type « v is X ») est
// un garde de forme, sauf les exports nommés un par un ci-dessous, chacun avec sa raison. Un garde de forme a sa
// clé dans la table de sa classe de corpus-hostile.test.ts (`FORM_GUARDS`, `NEUTRALIZERS` ou
// `LINE_SAFE`), qui fait passer à chaque clé le corpus ou les familles de sa classe. Le motif ne voit
// pas un export au nom sans préfixe dont le booléen n'est dit ni sur cette première ligne (signature sur
// plusieurs lignes, retour inféré, `Promise<boolean>`) ni nulle part (`export { a as fitsLine }`).

import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { hookSources } from './sources.mjs'

/** Les raisons, une par sorte d'export qui n'est pas un garde de forme. */
const ON_MISSION = 'prédicat sur la mission, un groupe, un ticket, le tableau de bord ou une entrée relue déjà en forme : ne décide d’aucune valeur citée dans une commande ou un texte'
const STRUCTURE = 'garde de structure d’un fichier ou d’un enregistrement entier : ne décide d’aucune valeur citée dans une commande ou un texte (ses champs de texte passent par les gardes éprouvés)'
const NUMBER = 'garde d’un nombre (date, compte, numéro de série) : il accepte 42 par contrat, et ne reçoit jamais de texte cité'
const COMPARE = 'compare deux valeurs ou deux états déjà relus : ne juge la forme d’aucune des deux'
const MEANING = 'lit le sens d’un texte (un préfixe, une section, une question, un séparateur de titre) pour décider d’un affichage ou d’une suite : ne laisse entrer aucune valeur dans une commande ou un texte cité'
const ORIGIN = 'prédicat sur l’origine d’un tour du moteur (un objet du moteur), pas sur un texte'
const NOT_A_PREDICATE = 'pas un prédicat sur une valeur (il rend une liste, un état ou un texte) : le motif le prend pour son nom, ou pour un booléen ou un prédicat de type écrit dans le corps de sa déclaration'

/** Les exports que le motif retient et qui ne sont pas des gardes de forme, chacun avec sa raison. */
const NOT_FORM_GUARDS = {
  isOpenPending: MEANING,
  activityCadence: 'rend la cadence du signal d’activité d’un worker (une date comparée à la précédente) : ne juge la forme d’aucune valeur citée dans une commande ou un texte',
  loginExpiryGate: 'rend le verrou d’une notification par expiration du login (un drapeau du processus) : ne juge la forme d’aucune valeur',
  isAutoOffEntry: 'dit si une entrée du journal est un arrêt du mode auto écrit par le mod (son glyphe et le début de son texte) : ne juge la forme d’aucune valeur citée dans une commande ou un texte',
  isAutoOnEntry: 'dit si une entrée du journal est un allumage ou une reprise du mode auto écrit par le mod (son glyphe et le début de son texte) : ne juge la forme d’aucune valeur citée dans une commande ou un texte',
  workedAt: 'rend les dates des entrées du journal, hors arrêts de l’auto : ne juge la forme d’aucune valeur',
  isUnlitBetween: 'dit si des journaux prouvent qu’aucun allumage de l’auto ne sépare deux dates : ne juge la forme d’aucune valeur',
  isNothingLeftOfCard: ON_MISSION,
  isNothingLeftAfterDrops: ON_MISSION,
  isDropClick: 'dit si un clic de la vue Coordination est un des trois de la question « Écarter cette piste ? » (son genre, une constante du mod) : il ne juge la forme d’aucune valeur citée dans une commande ou un texte',
  isAdviceOp: 'dit si un élément de la clé pistes porte une des deux opérations de l’avis (son op, comparé à deux constantes du mod) pour l’aiguiller : la forme de l’élément est jugée ensuite par parseAdviceOp, et rien n’entre dans une commande',
  isWaitlistOverSize: 'mesure la taille de la liste d’attente déjà relue contre sa borne : ne juge la forme d’aucune valeur',
  appSessionOf: NOT_A_PREDICATE,
  isTitleSearchable: 'compare le titre brut d’une mission à son titre déjà cité par neutralInPrompt (neutralQuoted, closingTitle) : il ne juge la forme d’aucune valeur ; le titre n’entre jamais dans une commande, et dans le texte seulement sous sa forme citée',
  isAppDoubted: 'état du module (les lancements dont la discussion du COO doute), lu pour un id de lancement déjà en forme : ne juge la forme d’aucune valeur',
  isGleanDue: ON_MISSION,
  isFileLiftable: ON_MISSION,
  isLotTicketId: ON_MISSION,
  isRolesNoteWhole: ON_MISSION,
  isDeferredWaveLinked: ON_MISSION,
  deferredWaveDue: ON_MISSION,
  isTicketAtAhead: NUMBER,
  isTicketReadHeld: 'état du module (une relecture des tickets nommés en cours), sans argument : ne juge aucune valeur',
  needsTitle: MEANING,
  sameRoadmapTitle: 'compare deux titres de mission sous la forme que le relevé du COO montre (pour « rattachée à » et le titre partagé) : il ne juge la forme d’aucune valeur, et rien de ce qu’il compare n’entre dans une commande ni dans un texte cité',
  isOwnBranch: 'compare une branche relue à celle que la fermeture attend (isSafeBranch, éprouvé, juge sa forme)',
  hasSendName: 'compose isGroupId et isNotedWorktree, éprouvés par la table, et les marques worktreeClash et sessionClash, sur un lien relu : un nom absent y vaut le recalcul depuis le titre, comme avant la note, et n’est donc pas un refus',
  isBackgroundLaunch: 'dit si une commande que Claude vient de lancer est un claude --bg ou la commande du script de lancement au chemin posé (isLaunchScriptPath, éprouvé par le corpus), pour signaler une sortie sans ligne « backgrounded » : il ne laisse passer aucune valeur dans une commande ni dans un texte (l’id noté passe par relayShortId, éprouvé par le corpus)',
  isSettingMissing: 'dit si un fichier du poste est vraiment absent (le plus proche dossier listable sous celui de Claude ne le porte pas) : il ne juge la forme d’aucune valeur, et rien de ce qu’il lit n’entre dans une commande ni dans un texte cité',
  isOldCopied: 'lit la marque « copié » de l’ancien état des cartes de la discussion (un booléen de son état) : il ne juge la forme d’aucune valeur, et rien de ce qu’il lit n’entre dans une commande ni dans un texte cité',
  isUnnamed: 'lit la marque « discussion nommée » de cette discussion dans son magasin (absente ou non) : il ne juge la forme d’aucune valeur, et rien de ce qu’il lit n’entre dans une commande ni dans un texte cité',
  isTakenOver: 'compare deux copies d’une même mission (statut, titulaire, date, prise relue par soundClaim ; testé par reprise-relance.test.ts et mission-discussion.test.ts) pour dire si elle est reprise ailleurs : il ne juge la forme d’aucune valeur, et rien de ce qu’il lit n’entre dans une commande ni dans un texte cité',
  isCardTitle: 'compare le titre relevé de la discussion au titre d’une carte déjà relu (soundRecord) : ne juge la forme d’aucun des deux, et aucun n’entre dans une commande ni un chemin',
  isIntentMissing: 'dit si le tour d’intention d’une carte manque (la présence de travail/<dossier>/demande.md et celle de travail/) : le dossier y passe d’abord isFolderName, éprouvé, et rien de ce qu’il lit n’entre dans une commande ni dans un texte cité',
  isTranscriptPath: 'garde de confinement d’un chemin que le mod lit lui-même (sous <claude>/projects/, sans « .. ») : il n’entre dans aucune commande ni aucun texte cité, et un nom de dossier y garde tout caractère',
  ...Object.fromEntries(['isBoard', 'isRegistry', 'isRelay'].map(name => [name, STRUCTURE])),
  ...Object.fromEntries(['isTime', 'isSecurityCount', 'isBugCount', 'isSeries', 'isShortNumber'].map(name => [name, NUMBER])),
  ...Object.fromEntries(
    ['sameTicket', 'sameReason', 'sameLabel', 'sameFolder', 'sameChoice', 'isSameRelayedChoice', 'isSameProject', 'isMainRefNewer', 'isSeatAhead', 'isSeatBehind', 'isOwnReleasedSeat', 'keepsItems', 'keepsEntries', 'keepsPistes', 'keepsPluginPistes', 'keepsOps', 'keepsNumbers', 'keepsCards', 'keepsAllButRanks', 'holdsWaitlist', 'unitsOverlap', 'isShortLaunch', 'isLaunchReceived'].map(name => [name, COMPARE]),
  ),
  ...Object.fromEntries(['isModQuestion', 'isExperienceSetting', 'hasSettingChoice', 'isSettingDecision', 'hasSeparator', 'isRoleOnly', 'wentWrong', 'answerAwaitsPerson', 'isFableModelId', 'isFableModel', 'isFixedReason'].map(name => [name, MEANING])),
  ...Object.fromEntries(['isModOrigin', 'isPersonOrigin', 'isTypedOrigin'].map(name => [name, ORIGIN])),
  autonomyClick: 'gestionnaire du clic d’une case d’autonomie : il rend void ; le `() => boolean` de sa signature est un paramètre (le tour ouvert), pas son retour',
  isFramingSubSkill: 'dit si un skill chargé comme sous-skill d’une phase de cadrage reçoit les règles de cadrage (sorti de register.tsx, exporté pour lui) : il compare des ids à une liste fixe, et rien de ce qu’il lit n’entre dans une commande ni dans un texte cité',
  // Sortis de register.tsx par sa découpe en modules, exportés pour lui : aucun ne juge la forme d’une valeur citée.
  hasModSource: 'dit si le projet porte la source de flow-board (un fichier de procédure sous sa racine) : il ne juge la forme d’aucune valeur, et rien de ce qu’il lit n’entre dans une commande ni dans un texte cité',
  isBareAsk: 'reconnaît le verdict du moteur que l’approbation du script de lancement peut recouvrir (un objet du moteur : un « ask » sans règle, hook, réglage, plugin ni plafond) : il ne juge la forme d’aucune valeur citée ; la commande approuvée passe par launchWords et isPlainPath, éprouvés par le corpus',
  isTypedByPerson: ORIGIN,
  isEffortTyped: 'dit si un `/effort` vient de la personne (l’origine, un objet du moteur) et si son argument change l’effort (vide, `auto` ou un niveau connu) : l’argument n’entre dans aucune commande ni aucun texte cité',
  isModelTyped: 'compare la source d’un changement de modèle, donnée par le moteur, à deux mots : elle n’entre dans aucune commande ni aucun texte cité',
  isResumedAfterFable: 'dit si la discussion que la limite de Fable vient d’arrêter reçoit le message de reprise (sa délégation, sa phase, l’auto) : ne juge la forme d’aucune valeur',
  isFableTurnedOff: 'état du module (Fable indisponible pour cette discussion), sans argument : ne juge aucune valeur',
  isObject: 'dit si une valeur lue du réglage des rôles est un objet, avant qu’on en lise les champs : chacun est jugé ensuite par readEntry et entryDate, et rien n’entre dans une commande ni dans un texte cité',
  isUnsafe: 'reconnaît le refus rendu par la construction d’une demande (un objet qui porte la clé unsafe, écrit par le mod) : il ne juge la forme d’aucune valeur citée',
  isCodeFile: 'classe un chemin relevé d’un fichier modifié (code, ou documentation et notes) pour le compte des fichiers d’une étape : il ne laisse entrer aucune valeur dans une commande ni dans un texte cité',
  hasNoRemote: 'lit la présence du dépôt distant dans l’état de la mesure (une des quatre valeurs que le mod écrit) : il ne juge la forme d’aucune valeur, et rien de ce qu’il lit n’entre dans une commande ni dans un texte cité',
  isBoxesDueNow: 'dit si les déclarations des managers sont dues sans attendre une livraison, d’après la mesure du dépôt distant et la case « Livrer sans dépôt distant » relue : il ne juge la forme d’aucune valeur, et rien de ce qu’il lit n’entre dans une commande ni dans un texte cité',
  isReadOnlyCommand: 'dit si une commande que Claude vient de lancer ne fait que lire, pour ne relayer aucun fichier de ticket qu’elle nomme (le doute compte comme écrire) : il ne laisse entrer aucune valeur dans une commande ni dans un texte cité',
  isAtReportHere: 'dit si la discussion porte une mission à son compte rendu en cours (reportRoundOf) : il ne juge la forme d’aucune valeur, et rien de ce qu’il lit n’entre dans une commande ni dans un texte cité',
  ...Object.fromEntries(['isOwnBoard', 'isBoardOf'].map(name => [name, STRUCTURE])),
  ...Object.fromEntries(['sameRoot', 'samePath', 'sameSide', 'isSameShown', 'isSameModelShown', 'isSessionModel'].map(name => [name, COMPARE])),
  endsWithQuestion: MEANING,
  ...Object.fromEntries(['logNight', 'sessionIdsOf'].map(name => [name, NOT_A_PREDICATE])),
  ...Object.fromEntries(
    ['isMarkedFor', 'isReopenLogged', 'isRunningLogged', 'isDeliveryWaiting', 'isCloseApplied', 'isCloseOver', 'isDeliveringHere', 'isPushed', 'isContradictionAnswered'].map(name => [name, ON_MISSION]),
  ),
  ...Object.fromEntries(['isCardInLaunch', 'finishPlanHolds', 'backCardTaken', 'orphanCardHolds', 'isPairDead', 'isSingleTicketLot', 'isAutoReopenProposed', 'isStillActive'].map(name => [name, ON_MISSION])),
  ...Object.fromEntries(['seenAfter', 'setStep', 'needsRebuild', 'withoutGone', 'liveEntries', 'markClosesDone', 'stripRunAgents', 'markAutoStarted', 'projectPlan', 'closeOpen', 'parseSecuritySetting', 'parseAutonomySetting', 'parseDefaultMode', 'parseNoRemote', 'withoutRefusedSettings', 'orphanCardPlans', 'clearLiveness', 'clearCooAgents', 'parseCardsOrder'].map(name => [name, NOT_A_PREDICATE])),
  ...Object.fromEntries(
    [
      'isCooDiscussion', 'isRunComplete', 'isPhaseOptional', 'isRetroRun', 'isNoLogicGroup', 'isTicketReviewEnough', 'isGroupReviewed',
      'isSensitiveGroup', 'isLotReviewEnough', 'isLotToReview', 'isLotAdviceCurrent', 'isLotAdvicePrevious', 'isLotSecuritySettled',
      'isLotSecurityDue', 'isClosedTurnedOff', 'isBugPass', 'isWaitingTicket', 'isDelegable', 'isCloseCandidate', 'isStoredPause', 'isAutoOn', 'isAutoMission',
      'isAutoLitBy', 'isAutoPauseStored', 'isEndedPause', 'isRelaunchPause', 'isGroupDone', 'isCutDue', 'isAutoResumed', 'isGroupLotStuck', 'isBlocked', 'isPickable', 'isLotUnderway', 'isKeptForReport',
      'isDeliveredRun', 'isAwaitingArchive', 'isCloseDone', 'isDeliveryOver', 'isReportShipped', 'isOtherDiscussions', 'isWaitlistRetro',
      'needsReview', 'versionSet', 'hasWaitlistStep', 'hasUnsoundTombstones', 'canResumeStuck', 'isStuckResumable', 'relaunchStillDue',
      'isBeforeImplPhase', 'isAllDone', 'hasGroupReview', 'isSecuritySettled', 'isAdvisedUnrun', 'isSecuritySettledFor', 'hasUnreadableCounts', 'hasBeenAuto', 'isHandOpenedNeverAuto', 'isAutoButtonLead', 'isReportValidated',
      'suggestsCompaction', 'isOpenMission', 'isRetroCardRemovable', 'isEntryGone', 'isReleasedMark', 'isCutDated', 'isPlanUnreadFor', 'isPlanEntry', 'isInstructReceived', 'isInstructSent',
      'isDelivered', 'isShipped', 'isClaudeStepLeft', 'armStepper', 'isCompacting', 'isPromptPending', 'isTurnComing', 'promptPassed', 'jalonsProven', 'turnStarting', 'isDeliveryOpen', 'isClosedSession', 'isPistesCard', 'isOrdinaryCard', 'isManualOnly', 'hasIntentTurn', 'isRecordStale', 'isRetroRequestStale', 'isRetroResumeUseful', 'holdsItemsSession', 'isResentInFlight', 'isSentGroup', 'isKeptGroup', 'isHoldingGroup',
      'isClosedLink', 'isRetried', 'isRetriedSince', 'isItemsCloseCandidate', 'hasLaunchedLinked', 'isSureLink', 'isSeatGap', 'isNightWakeDue', 'hasWaitCycle', 'isAdvisorUnsettled',
      'isRepeatedReview', 'hasRetro', 'isRetroCardDue', 'isClosedAwaitingArchive', 'isArchivable', 'holdsPick', 'holdsHead', 'isAwaitingSession', 'isJudgmentTicket', 'isDesignTicket', 'isWakeable', 'isUnitFinished', 'isHeldByRun', 'isReopened', 'mayBeReopened', 'isAwayGroup',
    ].map(name => [name, ON_MISSION]),
  ),
}

/** Les préfixes verbaux d'un nom de prédicat : un nom qui commence par l'un d'eux, suivi d'une majuscule, est retenu. */
const PREDICATE_NAME = /^(?:is|neutral|has|breaks|opens|keeps|holds|same|needs|can|should|suggests|went)[A-Z]\w*$/
/** Une déclaration qui dit un booléen : un retour `: boolean`, un type de fonction `=> boolean`, un prédicat de type `x is T`. */
const BOOLEAN_DECL = /\)\s*:\s*(?:boolean\b|\w+\s+is\s)|:\s*\([^)]*\)\s*=>\s*boolean\b/

/** Tout export retenu par le motif dans un texte de module : par son nom, quelle que soit sa forme, ou par la première ligne de sa déclaration. */
const exportedGuards = text => [
  ...[...text.matchAll(/^export\s+(?:const|let|var|function\*?|async\s+function)\s+(\w+)([^\n]*)/gm)].filter(m => PREDICATE_NAME.test(m[1]) || BOOLEAN_DECL.test(m[2])).map(m => m[1]),
  // Les listes d'export (`export { isFoo }`, `export { a as isFoo } from …`) : le nom exporté.
  ...[...text.matchAll(/^export\s*(?:type\s*)?\{([^}]*)\}/gm)].flatMap(m => m[1].split(',').map(part => part.trim().split(/\s+as\s+/).pop()).filter(name => PREDICATE_NAME.test(name))),
]

/** Les clés des tables `FORM_GUARDS`, `LINE_SAFE` et `NEUTRALIZERS` d'un fichier de test. */
const tableKeys = testText => {
  // Le texte de la table, de l'accolade qui suit son « = » à `end` : « \n} » pour une table sur plusieurs lignes, « } » pour une table sur une ligne.
  const block = (name, end) => {
    const at = testText.indexOf(`const ${name}`)
    if (at < 0) return ''
    const open = testText.indexOf('{', testText.indexOf('=', at))
    return testText.slice(open + 1, testText.indexOf(end, open))
  }
  const keyed = name => [...block(name, '\n}').matchAll(/^\s+(\w+)(?::|,)/gm)].map(m => m[1])
  const neutralizers = block('NEUTRALIZERS', '}').split(',').map(word => word.trim()).filter(word => /^\w+$/.test(word))
  return new Set([...keyed('FORM_GUARDS'), ...keyed('LINE_SAFE'), ...neutralizers])
}

/** Les gardes exportés qui n'ont ni leur clé dans ces tables, ni leur place dans la liste des exports nommés. */
const missingFromCorpus = (guards, testText) => {
  const keys = tableKeys(testText)
  return guards.filter(name => !(name in NOT_FORM_GUARDS) && !keys.has(name))
}

/** Le message d'échec : les gardes manquants et où déclarer chacun (un garde neuf avait coûté un passage de contrôles de plus, faute de savoir où). */
const missingMessage = missing =>
  `Gardes exportés sans place : ${missing.join(', ')}. Pour chacun, un des deux gestes : `
  + 'un garde de forme prend une ligne dans `FORM_GUARDS` de `tests/corpus-hostile.test.ts` (ou dans `LINE_SAFE`, même fichier, pour un garde de ligne sûre) ; '
  + 'un export qui n’est pas un garde de forme prend une entrée « nom : raison » (une raison de plus de 20 signes) dans `NOT_FORM_GUARDS` de `tests/gardes-corpus.test.mjs`. '
  + 'À part : une neutralisation se déclare par un mot de plus dans la liste `NEUTRALIZERS` de `tests/corpus-hostile.test.ts`.'

const corpusTest = readFileSync(new URL('./corpus-hostile.test.ts', import.meta.url), 'utf8')
const guards = hookSources().flatMap(({ text }) => exportedGuards(text))

test('les tables du corpus se lisent : chaque classe y a ses clés, et le motif lit tous les modules', () => {
  const keys = tableKeys(corpusTest)
  for (const name of ['isGroupId', 'isSafeId', 'isSessionId', 'isWorktreePath', 'isLaunchId', 'isRoadmapId', 'neutralLine', 'neutralInPrompt', 'neutralRelayed', 'breaksLine', 'isOneLine', 'isQuestionRef']) assert.ok(keys.has(name), name)
  for (const name of ['isAutoOn', 'breaksLine', 'answerAwaitsPerson', 'unitsOverlap', 'versionSet', 'isBugCount']) assert.ok(guards.includes(name), `${name} n’est pas lu`)
})

test('chaque prédicat exporté par un module de hooks/ est un garde éprouvé par le corpus, ou un export nommé avec sa raison', () => {
  const missing = missingFromCorpus(guards, corpusTest)
  assert.deepEqual(missing, [], missingMessage(missing))
})

test('le message d’échec nomme les gardes manquants, les deux tables où déclarer chacun avec leur fichier, et à part la liste des neutralisations', () => {
  const message = missingMessage(['isNewThing', 'breaksThing'])
  assert.match(message, /isNewThing, breaksThing/)
  assert.match(message, /`FORM_GUARDS` de `tests\/corpus-hostile\.test\.ts`/)
  assert.match(message, /« nom : raison » .*`NOT_FORM_GUARDS` de `tests\/gardes-corpus\.test\.mjs`/)
  assert.match(message, /À part : .*`NEUTRALIZERS` de `tests\/corpus-hostile\.test\.ts`/)
})

test('un garde ajouté sans sa clé dans les tables fait échouer la vérification, retenu par son nom ou par la ligne de sa déclaration', () => {
  for (const [added, name] of [
    ['export const isNewThing = (value: unknown): value is string => true', 'isNewThing'],
    ['export const isNewThing = (value?: unknown) => true', 'isNewThing'],
    ['export const isNewThing: (v: unknown) => boolean = v => true', 'isNewThing'],
    ['export function isNewThing(\n  v: Json,\n) {', 'isNewThing'],
    ['export let isNewThing = (v: string) => true', 'isNewThing'],
    ['const isNewThing = () => true\nexport { isNewThing }', 'isNewThing'],
    ["export { check as isNewThing } from './other.ts'", 'isNewThing'],
    ['export const breaksThing = (text: string): boolean => /x/.test(text)', 'breaksThing'],
    ["export { check as opensThing } from './other.ts'", 'opensThing'],
    ['export const lineFits = (text: string): boolean => text.length < 80', 'lineFits'],
    ['export const fitsLine: (text: string) => boolean = text => true', 'fitsLine'],
    ['export function quoteSafe(text: string): text is string {', 'quoteSafe'],
  ]) {
    assert.deepEqual(missingFromCorpus(exportedGuards(added), corpusTest), [name], added)
  }
  // Nommé ailleurs dans le fichier (un import, un commentaire, un test à part) mais pas dans les tables, il manque toujours.
  assert.deepEqual(missingFromCorpus(['isNewThing'], `import { isNewThing } from '../hooks/closing.ts'\n// isNewThing\nisNewThing('x')\n`), ['isNewThing'])
})

test('chaque export nommé existe encore dans un module de hooks/, avec sa raison', () => {
  for (const [name, why] of Object.entries(NOT_FORM_GUARDS)) {
    assert.ok(guards.includes(name), name)
    assert.ok(why.length > 20, name)
  }
})
