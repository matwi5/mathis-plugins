// flow-board : le tableau de bord du workflow mattpocock-skills.
//
// - Suit les skills du plugin dès qu'ils se chargent (commande slash, outil Skill) : le
//   skill de départ fixe la forme de la mission, les suivants le font avancer, les autres
//   s'y greffent en détours.
// - Claude complète par l'outil `flow` (étapes, éléments, tickets) : une courte note
//   ajoutée au texte de chaque skill lui donne les ids d'étapes à signaler.
// - Le reste est relevé seul : spécialistes, tests, commits, issues et PR, fichiers du
//   workflow (glossaire, ADR, specs, tickets locaux…), tâches Asana, questions du grilling.
// - Les missions sont gardées par projet dans un fichier commun, `~/.claude/flow-board/parcours/`
//   (`$.store` en secours) : un workflow mattpocock s'étale sur plusieurs sessions (`/clear` entre
//   deux tickets), et le desktop comme le CLI doivent voir les mêmes.
// - Le registre des agents (`registry-file.ts`), son rattrapage par les transcripts
//   (`catch-up.ts`) et l'effacement (`erase-run.ts`) vivent à part : ce fichier n'en garde que
//   les hooks qui les appellent.

import { atom, read, update } from 'claude-code'
import type { Register, ToolCallInput } from 'claude-code'

import type { WaitsUser } from '../types'
import type { Suspension, AgentLane, AgentMark, AgentsWindow, AgentSegment, AgentType, Board, Relay, Run, SentRequest, SessionRegistry, SyncState, Tab } from '../types'
import {
  CODE_SKILLS,
  PLUGIN,
  SECURITY_AREAS,
  SECURITY_OFF_REPLY,
  SKILLS,
  argsAt,
  skillIdOf,
  slashOf,
} from './catalog.ts'
import {
  activeDetour,
  applyAgentStart,
  applyAnswer,
  applyAsana,
  askCloseLinkedGroup,
  groupReportOf,
  reloadText,
  restoreDelegate,
  applyCommand,
  applyCreatedTasks,
  markDecisionsSeen,
  validateReport,
  applyFileChange,
  applyReport, noteShortNumber,
  applySkill,
  stripRunAgents,
  applyAgentActivity,
  applyUserAnswer,
  backgroundLaunches,
  backgroundLaunchCount,
  isBackgroundLaunch,
  commandSignals,
  archiveAwaiting,
  archiveRetroEnd,
  retroEndOf,
  archiveRun,
  paneArchiveMark,
  closeDelivered,
  closeIdleRun,
  isDeliveryOver,
  isReportShipped,
  poseContradiction,
  withdrawOpposition,
  OPPOSITION_PREFIX,
  setAsidePistes,
  isWaitlistRetro,
  deliveredText,
  type DeliveredResult,
  clearWaitsUser,
  nextLaunchFor,
  setWaitsUser,
  markEndWaiting,
  type EndMark,
  soundWaitsUser,
  forceHold,
  isLotUnderway,
  unitsOfTickets,
  holdMapOf,
  LOT_KEY,
  outsideHolds,
  type ForcedPair,
  type OutsideHold,
  dropRun,
  startLinkedGroups,
  type GroupView,
  renameRun,
  unarchiveRun,
  emptyBoard,
  finishActive,
  flowCallLabel,
  focusOf,
  clampFuture,
  groupPlan,
  settledNameText,
  groupTicketsOf,
  groupReviewArgs,
  noActiveFrench,
  withoutPullRequest,
  isBoard,
  detachOnLoad,
  isCooDiscussion,
  COO_NO_MISSION,
  mergeBoards,
  openHandoff,
  isOtherDiscussions,
  nextCommandSkill,
  parkActive,
  resumeRun,
  setAsideActive,
  stopAutoUnread,
  foreignForm,
  unreadCause,
  unreadableCause,
  type UnreadForm,
  AUTO_STOPS,
  autoDecision,
  awaitedExternals,
  externalOf,
  markAutoSent,
  markAutoStarted,
  nextAutoOnAt,
  pendingAutoMarks,
  raiseStaleAutoSends,
  resendAutoMark,
  raiseRelaunchQuestions,
  STALE_PREFIX,
  RELAUNCH_PREFIX,
  stopActiveAuto,
  unmarkAutoSent,
  deferredMarkState,
  isDeferredWaveLinked,
  cancelDeferredWave,
  deferredWaveDue,
  type DeferredWave,
  isAutoMission,
  isAutoOn,
  hasSettingChoice,
  isExperienceSetting,
  withoutRefusedSettings,
  autoResumedAt,
  autoResumedLabel,
  AUTO_RESUMED_RELAUNCH,
  isAutoLitBy,
  addOwnTraces,
  writtenTraces,
  hasUnsoundTombstones,
  isGroupLotStuck,
  markAutoLaunched,
  linkedReviewMark,
  securityReviewMark,
  hereReviewMark,
  type OwnTraces,
  type AutoAction,
  autoNotices,
  autoStateOf,
  switchOffAuto,
  cutAutoOf,
  autoOnAtOf,
  autoDatesOf,
  autoPauseWhy,
  canResumeStuck,
  relaunchStillDue,
  relaunchVerdict,
  autoOnByOf,
  retakenPaused,
  autoTurnedOffOnLoad,
  relaunchPauseNotice,
  isTakenOver,
  isRunComplete,
  type RelaunchVerdict,
  isAutoResumed,
  isStuckResumable,
  resumableQuestions,
  soundStuckResume,
  type StuckResume,
  isAutoPauseStored,
  isRelaunchPause,
  blockingQuestions,
  isCutDue,
  switchOnAuto,
  setQueue,
  togglePick,
  summaryOf,
  syncAdvice,
  commandArgsOf,
  isNoLogicGroup,
  archiveMarkOf,
  EMPTY_SYNC,
  EMPTY_UI,
  heldWaveText,
} from './model.ts'
import {
  askCloseLinkedItems,
  markCleanupSent,
  cancelLinked,
  cancelLinkedGroup,
  earlierOf,
  linkGroupSession,
  linkRelaySessions,
  unnotedLaunchNotice,
  linkSession,
  linkedSessionsOf,
  noteUnlaunched,
  offRequestLaunches,
  retryLinked,
  linkedInFlight,
  pickableItems,
} from './link.ts'
import {
  applyRelayEntry,
  asanaChanges,
  ticketFilesIn,
  ticketFilesNow,
  isReadOnlyCommand,
  ticketMarksOf,
  writtenTicketChanges,
  type TicketFileRead,
  LOCAL_TICKET_FILE,
  unsureTicketFilesIn,
  unsureTicketNotice,
  reportedReport,
  relayedReportKeys,
  relayedPartsOf,
  relayedSentence,
  reportedChanges,
  reportedCounts,
  reportedWithdrawals,
  nextRelayTime,
  parseRelayEntryFile,
  relayRefusal,
  isRepeatedReview,
  isRelay,
  workerStopText,
  loginNotice,
  loginExpiryGate,
  WORKER_RESUME_STOP_TEXT,
  parseMainRef,
  updateDelegateMain,
  isMainRefNewer,
  mainRefAsk,
  mainRefAskText,
  ownRefIn,
  WORKER_REF_ASK,
  WORKER_REF_ASKS,
  workerRefSessions,
  type MainRef,
  experienceChoiceNotice,
  reportedDecisions,
  type RelayEvent,
  type RelayLoss,
  type RelayPart,
  reportKeptText,
} from './relay.ts'
import { liftableTickets, liftByTickets, readNamedTicketsWithin } from './externes.ts'
import {
  activeRun,
  countTickets,
  currentPhase,
  clip,
  log as logEntry,
  isJudgmentTicket,
  isReportValidated,
  shownGroupId,
  noFx,
  isTime,
  sameTicket,
  str,
  type Effects,
  type Outcome,
  normRoot,
} from './basics.ts'
import type { FableFirst, LiveAgent } from './model.ts'
import {
  emptyRegistry,
  endCall as endRegistryCall,
  failedAgentsOf,
  parseOwnRegistry,
  noteLaunch,
  rowsFromRun,
  reconcileAgents as reconcileRegistry,
  spawnAgent as spawnRegistryAgent,
  startCall as startRegistryCall,
  stopAgent as stopRegistryAgent,
  runningOf,
  withHeader,
  MAIN,
  addMark as addRegistryMark,
  lastCompactionAt,
  closeSegment,
  closeToolCall,
  closeOpen,
  openSegment,
  addLines,
  addUsage,
  noteSent,
  addAdvisorCalls,
  linesOf,
  type ServerToolUse,
  type StepUsage,
} from './registry.ts'
import type { LinkedLaunch } from '../types'
import { isSameProject, linkedSessions, type JobInfo, type LinkedSession } from './linked.ts'
import { laneFromTranscript } from './transcript.ts'
import { launchScriptPath, missionSessions, missionStarts, withOldTitles, POSTPONED_STATE, isTitleSearchable, archiveConsent, asciiJson, mergeMovedText, seenClosings, forgetClosings, closingRepo, isSessionId, plainArgs, closedHint, closingProcedure, shownRelayPath, groupWorktreeTemplate, hasSendName, sendRefusalFr, isGroupId, isSafeBranch, isSafeId, missionSessionsArchiveText, unmarkedAskText, neutralInPrompt, neutralLine, neutralRelayed, linkedPrefix, linkedTitles, shellQuote, type ReopenText, lateBranchCleanup, lateCleanupKeys, reportValidated } from './closing.ts'
import {
  COMPACT_FIRST_TOAST,
  COO_COMPACT_TOKENS,
  ORIGIN_FILE_RULE,
  WORKER_COMPACT_TOKENS,
  closureStep,
  answerAwaitsPerson,
  compactionInstructions,
  compactionMoment,
  specCompactionMoment,
  compactionRoleOf,
  resumeAfterDrop,
  suggestsCompaction,
  withCompactionInstructions,
  workerCompactNotice,
  workerCompactStep,
  workerResumeText,
  workerNudgeOf,
  workerNudgeText,
  type CompactionRole,
} from './compaction.ts'
import { applyTraces } from './erase.ts'
import { applyOrphanCards, applyPistesFinish, backCardTaken, finishedLinesOf, isCardInLaunch, orphanCardHolds, orphanCardPlans, orphanLinesOf, pistesFinishCandidates, pistesMissionEnd, finishPlanHolds, planPistesFinish, type PistesFinishResult } from './pistes-fin.ts'
import { deliveredClosePending, holdsPick, retroClosesDue, pickedOf, picksPrint, retroCommandArgs, retroRequestRefusal, retroTarget, retroTranscripts, isRetroRequestStale, isRetroResumeUseful, retroResumeUntil, type RetroRequestRefusal } from './retro-coo.ts'
import { NEW_MAX, contradictionQuestion, contradictionQuestionId, markSeen, newDecisionsOf, seriesOf, type NewDecision, relayMessage } from './oppositions.ts'
import { DELIVERY_COMMAND, DELIVERY_FR, DELIVERY_KEYS, TIDY_STEP, abandonDelivery, checkNote, deliveryWaits, previewSince, failSentStep, failedStep, type StepLaunch, finishUntidied, isClaudeStepLeft, isDelivered, isDeliveryOpen, isShipped, newDelivery, nextStep, noRemoteNote, originNote, recordedNote, reportStep, retryStep, runningStep, startStep, type Delivery, type DeliveryKey, type DeliveryStep } from './delivery.ts'
import { REPORT_CHANGED, REPORT_PAUSED, cooStatement, holdsHead, roadmapEntriesOf, sameRoadmapTitle, cutStateWhere, failedPlaceWrite, wherePlaceRefusal, isModQuestion, nightViewsOf, isRetroCardRemovable, readyRetroOf, isOpenMission, isSha, retroWaitlistText, pistesWaitingOf, outsideCommitCounts, parseLoggedCommits, statementText, watchedGroups, watchedKey, type LoggedCommit, type OutsideCommits, type CooDecisions, type CooRetroPicks, type CooDelivery, type CooReport, type CooRoadmap, type CooSetAside, type CooStatement, type CooWaitlist } from './coo.ts'
import type { CooDo, CooShow } from './coo-view.tsx'
import { ASK_MISSED, INTENT_SENT, PISTES_ADVICE_ASK, PISTES_ADVICE_SENT, PROPOSE_ASK, PROPOSE_SENT, intentAskFor, intentKey, liftAllAsks, noteTurnEnded, noteTurnStarting, sendMarkedAsk, turnStarting } from './coo-asks.ts'
import { RETRO_START, appSessionOf, LAUNCH_GRACE_MS, LAUNCH_TTL_MS, CLOCK_SKEW_MS, isManualOnly, isOrdinaryCard, isPistesCard, soundRunLaunch, LAUNCH_CLAIM_SETTLE_MS, LAUNCH_STALE, LAUNCH_STARTS, cardStateOf, consumeRefusal, liveLaunchOf, otherCarrierOf, runOfCard, sameFolder, isLaunchId, isRecordStale, launchKey, newLaunchId, autoOnKey, autoOnRefusal, soundAutoOnRecord, type AutoOnRecord, parseCard, runOfLaunch, soundRecord, type LaunchCard, type LaunchMode, type LaunchRecord, type LaunchStart, retroOf, withEntries, entriesToCheck, entriesRefusal, entriesCitedElsewhere, LAUNCH_ASK_START, launchText } from './launch.ts'
import { awaitNumber, claimName, claimNumber, isCardTitle, isUnnamed, markNamed, numberOfTitle, numberedTitle } from './named-mark.ts'
import { cardWriteWhy, cardWriteWhyEn, orderWriteWhyEn, parseCardsOrder } from './cards-list.ts'
import { cardsCtx, cardsHere, cardsOrNull, isOldCopied, offerDueRetros, surveyCards, offerRetros, orphanCardsOf, readCards, readCardsAt, writeCards, noteLaunchApp, isAppDoubted, newPistesCards } from './cards-store.ts'
import { assignNumbers, cardNumberOf, emptyNumberTable, freshNumberTable, keepsNumbers, numberToNote, numbersView, type CooNumbers, type NumberRead } from './numbers.ts'
import { numberHead, shortNumberOf } from './noted-number.ts'
import { PLUGIN_CALL_MAX, type PluginPiste, type PluginPistesFile, type PluginRefusal, type PluginSeat, applyPluginPistes, forgetPluginPistes, lastSentPluginPistes, markPluginSent, pendingPluginPistes, pluginDepositOps, pluginPendingHere, pluginPendingText, pluginPickOf, pluginPistesNow, pluginProjectName, pluginPromptBatch, pluginPromptBlock, prunePluginBox, retroPluginState, splitPluginChanges, trustedPluginPistes, writePluginBox } from './pistes-plugins.ts'
import { COO_AUTHOR, applyBoxedOps, releaseCardPistes, validatePistes, type Piste, type PisteMoveState, type PistePick, emptyWaitlist, keepsPistes, viaTicketOf, chainsOf, missingSeen, newPisteOpId, opMark, parsePisteChange, pisteMoves, pistesOf, type TicketLink, releasableMarks, seenAfter, soundPisteOp, withoutApplied, missionChangeRefusal, missionDropsSaid, isNothingLeftOfCard, isNothingLeftAfterDrops, type BoxedOp, type PisteAuthor, type PisteMove, type PisteOp, type PisteOutcome, type Waitlist, type WaitlistRead, WAITLIST_REPO_FILE, WAITLIST_REPO_ROOT, holdsWaitlist, type WaitlistWhere } from './pistes.ts'
import { pistesBriefText } from './pistes-brief.ts'
import { attachLaunch, DAY_LIFTED_TEXT, DAY_WOKEN_TEXT, factsRelayOf, cooLiftsOf, isHeldByRun, isUnitFinished, isWakeable, liftTargets, managerReachOf, reopenNotice, wakeTargets, isEndedPause, type ManagerReach, RETRO_REFUSED_TEXT, noteRetroRefused, noteAutoHold, untitledStepRefusal, FABLE_WORKER_TEXT, isFableMark, isRetroRun, autoMarksOf, isDelegable, liveWaits, loseLaunch, openQuestions, planHolds, projectUnits, questionPrint, unitsNamedInArgs, unitsOverlap, type ProjectUnit } from './model.ts'
import { hasWaitCycle, projectPlan, waitsKey, type PlanWait, type ProjectPlan } from './plan-projet.ts'
import { RELAY_PENDING_MS, WAVE_TTL_MS, isOneLine, PICK_MAX, type CoordCompatible, type CoordContradiction, entryRun, isDecisionsPath, isPlanEntry, isPlanUnreadFor, isPrint, isQuestionRef, isReportPrint, isSeries, isCutDated, pendingCutsFor, pendingRelaysFor, pendingWavesFor, pendingInstructsFor, isInstructReceived, isInstructSent, instructOpenSince, instructOriginClash, soundInstructed, planWaitsOf, type CoordInstruct, type CoordAnswer, type CoordGesture, type CoordRelay, type CoordValidate } from './coordination.ts'
import type { CooPlan, CooPluginPistes, CooWave } from './coo.ts'
import { dueTasks, freshOf, gleanAnswer, gleanVerdicts, isGleanDue, recordedOf, taskText, tidyUpOf, toCopyOf, type Due, type GleanDue, type HeadFresh, type RangementState, type TidyUp } from './rangement.ts'
import { armStepper, compactionStarted, decisionKey, deliveryWaiting, disarmStepper, dueLeft, isCompacting, isPromptPending, isTurnComing, jalonsProven, judged, promptDropped, promptEntered, promptPassed, promptQueued, promptsFreed, promptStarted, sendCancelled, sendResult, stepAt, stepDue, stepLabel, stepMissing, stepperNow, stepTaskOf, stepVerdict, stopStepper, turnEnded, type StepPick } from './pas-a-pas.ts'
import { headedNow, headSnapshot, holdSeat, judgeHead, liftPostponed, noteTidyUp, postponedNow, postponeMission, postponeSessions, tidyUpShown, type HeadSnapshot, withTidyUp } from './rangement-memoire.ts'
import { clearLiveness, isAutoReopenProposed, livenessNowOf, livenessOf, noteAutoReopens, refreshLiveness } from './coo-liveness.ts'
import { clearCooAgents, cooAgentInfoOf, refreshCooAgents } from './coo-agents.ts'
import { ownerVerdictOf, workerRefVerdicts } from './liveness.ts'
import type { Liveness } from '../types'
import type { RunLaunch } from '../types'
import { parseRoadmap, partialSeen, unionSeen, watchRoadmap, type Roadmap, type RoadmapSeen } from './roadmap.ts'
import { type SecurityReview } from './security-setting.ts'
import { autonomyCasesNow, autonomyClick, autonomyView, dropAutonomyAsk } from './autonomy-store.ts'
import { autoLeadNow, defaultModeClick, defaultModeNow } from './default-mode-store.ts'
import type { DefaultModeState } from './default-mode-setting.ts'
import { deliveryWayNow, isBoxesDueNow, noRemoteClick, noRemoteNow, type DeliveryWay } from './no-remote-store.ts'
import { closeRoles, rolesClick, rolesView } from './roles-view.tsx'
import { closeDropAsk, dropAskOf, isDropClick, pisteDropClick } from './pistes-ecart.ts'
import { adviceRun, dropAdviceAsk, isAdviceOp, keepAdviceAsk, parseAdviceOp, type AdviceChange } from './pistes-avis.ts'
import { approveLaunch, launchCommand, noteLaunchScript, peekMissions } from './approbation.ts'
import { AUTO_GROUP_EFFORT, DESIGN_EFFORT, EFFORT_LEVELS, GROUP_EFFORT, cooSetting, effortSent, fableWorkerRequest, groupLaunchNote, groupLaunchSetting, isFableModel, isResumedAfterFable, launchedWords, leadRequest, leadSetting, quotaText, sentNote, workerRequest, workerTicketEffort, type ImposedEffort, type LeadEffort, type LeadStep, type RoleSettings } from './effort.ts'
import type { RoleEffort } from './roles.ts'
import { filledAgentCall, forgetRolesNote, isRolesNoteWhole, rolesNoteEntered, rolesNoteForMessage, withRolesNote } from './roles-note.ts'
import { isFableTurnedOff, loadRoles, rolesNow, turnFableOff, turnFableOn } from './roles-store.ts'
import { forgetSuspension, isEffortTyped, isModelTyped, noteCommand, resumeRole, settleSuspension, suspendRole, suspensionHere, type RoleNow } from './suspension.ts'
import { DISCUSSION_STATES, sameLabel, soundEntry, takenFor, takenLabels, unreadTakenFor, type CoordTaken, type DiscussionState } from './coordination.ts'
import { UNMARKED_ANSWERS, UNMARKED_MAX, discussionsToClose, type AppOf, type ToClose, type UnmarkedAnswer } from './discussions.ts'
import { TOOL_DESCRIPTION, TOOL_SCHEMA, unparsedCallText } from './tool-schema.ts'
import { partialTitles, planTitles, TITLES_MAX, untitledIds, type RoadmapTitles } from './titles.ts'
import { SET_ASIDE_SOURCE_MAX, SET_ASIDE_TEXT_MAX, SET_ASIDE_UNWRITTEN, copiedIn, copiesOf, roadmapText, newSetAsideId, setAsideTargetLine, soundSetAside, withoutCopied, type SetAside } from './a-reprendre.ts'
import { CLOSE_KIND, COORD_MAX, COORD_UNREAD, DAY_LIFT_TEXT, DAY_WAKE_TEXT, WAKE_TEXT, wakeTarget, copiedDecls, gleanedRuns, isReleasedMark, isEntryGone, keepsEntries, liveEntries, forcesFor, markClosesDone, newEntryId, pendingFor, pendingNightFor, refOf, withoutGone, type CoordEntry, type CoordNight, type CoordRetro } from './coordination.ts'
import { NIGHT_DEAD_MS, NIGHT_MS, NIGHT_WAKE_TEXT, nightCutsWritten, nightLogOf, reopenCommand, retroResumeCommand, type NightReopen, nightLogEntries, isNightWakeDue, withNightWake, type NightWakes, isSeatGap, isModOrigin, isPersonOrigin, isTypedOrigin, newNightId, newNightWatch, nightBlocks, nightBlocksPrint, nightOff, nightValidity, parseNightLog, type NightBlock, type NightMissionView, type NightLogLine, type NightRead, type NightStop, type NightWatch } from './night.ts'
import { SEAT_REFRESH_MS, SEAT_UNREAD, isOwnReleasedSeat, isSeatBehind, mergeSeat, refreshSeat, seatState, soundSeat, takeSeat } from './seat.ts'
import { agentsOfRun, applyRebuilt, carriedRunAt, clipLane, historyEntries, runFileId, runRegistry, runWindow, unionRebuilt, withRun, type HistoryEntry } from './history.ts'
import { minOf, shortArg, toolFamily } from './timeline.ts'
import { pricesFromCcusage, type UnitPrices } from './cost.ts'
import { drawBand, drawPane, drawWelcomeBand, kitOf, type Actions, type Caps, type View } from './view.tsx'
import { commitRegistry, ensureRegistry, ownAgent, readPiece, readRegistry, registryDir, registryKey, registryQueue, registrySaveTimer, saveRegistryNow } from './registry-file.ts'
import { catchUpAgent, catchUpOwn, catchUpShown, claudeDir, needsRebuild, readRebuilt, readTranscript, transcriptAgents, updateRebuilt } from './catch-up.ts'
import { eraseFile, eraseRun, erasedRuns, erasingNow, forgetSession, readTraces, reconcileErased, reportFilesOf } from './erase-run.ts'
import { type Deposit, depositTarget, managerReportSession, reportTooLongText, withDeposit } from './depot-manager.ts'
import { activityCadence, alreadyAlerted, groupQuestions, keepSilenceTrace, silenceKey, silenceNote, silentWorkers, soundSilenceTrace } from './silence.ts'
import { autoBriefInTurn, autoOnNotice, AUTO_BRIEF_HEAD, autoBriefText, tickedBoxes } from './auto-consignes.ts'
import { autonomyChangeNotice, markAutonomySaid } from './autonomy-notice.ts'
import { TOOL, projectName, SECURITY_METHOD_FILE, READING_METHOD_FILE, securityMethod, readingMethod, SENSITIVE_AREAS_FR, linkedSecurityReview, designBrief, decidedList, linkedGroupReview, isFramingSubSkill, framingSubSkillNote, REVIEW_NOTES, coachingNote, ticketList, launchHow, DIRECT_LAUNCH_TOAST, BACKGROUND, itemList, splitRequest, adviceText, type LaunchParts, isLaunchReceived, isShortLaunch, shortLaunchHow, SHORT_LAUNCH_FOLLOW, lotAdviceText } from './decoupage.ts'
import type { GroupWay, LotProcedure } from './decoupage.ts'
import { roadmapAsk, roadmapMoveAsk } from './roadmap-asks.ts'
import { PANE, SELF, PANE_TITLE, GIT_BOARD, START_SESSION, STATIC_FLOW, CANCELLED, isMarkedFor, FABLE_MARK_NOT_SET, storeKey, sessionRoot, sessionId, freshHereId, claudeHome, PROCEDURE_FILE, EFFORT_FILE, procedurePath, effortPath, noteReferences, manifestVersion, installedVersion, unknownFieldsText, sharedPath, readShared, sharedCopy, writeShared, legacyRead, isOwnBoard, migrated, migrationKey, sameRoot, MAIN_UNREAD, missionRoot, saveStored, delegateKey, quietly } from './socle-session.ts'
import { runSlug, relayDirOpt, reportPath, mainRefPath, mainRefKey, readReportPath, readManagerReportPath, DEPOSIT_BUSY_MS, mainRefWritten, mainRefFailures, mainRefKnown, MAIN_REF_TRIES, MAIN_REF_WRITE_MS, readMainRef, decidedPath, writeDecidedFile, seenReports, relayEntryPath, relayEntryKey, readJsonFile, readRelay, readOwnEntry, writeOwnEntry, pullRelay, carried, notifyAll, relayReadNow } from './relais-choix.ts'
import type { MainRefOutcome, RelayOutcome } from './relais-choix.ts'
import { mainRepoRun, readRootRun } from './mission-principale.ts'
import { COO_SKILL, NIGHT_SKILL, seatContext, RETAKE_ARG, SEAT_SETTLE_MS, cooHereKey, cooHereChecked, markNamedOnLoad, keepCooHere, coordinationName, roadmapStatePath, roadmapStoreKey, mainRepoRoot, loadSecuritySetting, securityToggle, fileExists, roadmapAsides, submitCooAsk, coordinationPath, coordinationStoreKey, READ_FAILED, readCoordination, numbersPath, numbersStoreKey, readNumbers, putNumbers, numbersKept, readNight, nightQueued, putNight, logNight, readNightLogText, readNightResults, writeNightResult, shownNightRefusal, NIGHT_ACTS_ASKED, reopenedHere, appRefusedHere, NIGHT_APP_MORNING, NIGHT_RUNNING, isReopenLogged, isRunningLogged, runningHere, nightLogLinesOf, NIGHT_STOP_FR, deadSinceOf, NIGHT_STOP_TOAST, hhmmOf, isDeliveryWaiting, isCloseApplied, archiveOpenOf, isCloseOver, readApplied, noteApplied, modSends, modSubmit, otherMissionFiles, inFlightFor, readDelivery } from './siege-coo.ts'
import type { SeatWrite, RoadmapState, CoordState, NightStopOut, CoordWrite, CoordSeen } from './siege-coo.ts'
import { WAITED_KEY, waitedHere, retroItems, PLAN_UNREAD, unitName, holdLine, LIFTED_TRIES, readBox, writeBox, readAllBoxes, waitlistPath, waitlistStoreKey, waitlistRepoPath, waitlistWherePath, waitlistWhereKey, saveWaitlistWhere, loadWaitlistSeen, saveWaitlistSeen, readWaitlistAt, readPisteBox, writePisteBox, readAllPisteBoxes, formerWaitlist, waitlistAside, keepWaitlistAside, WAITLIST_STALE_MS, PISTE_PRUNE_MS, pisteMarksSeenAt, pistesWarned, pistesCut, pistesToWarn, pistesRefusedMoves, readLotLinks, namedTicketsText, takePistesWarnings, pisteOutcomeText, neutralQuoted, dayWoken, dayWakeHeard, dayWakesDue, dayLifted, dayLiftKey, savedHolds, type DayWake, type DayWakeNote, pushDayWakeNote, takeDayWakeNoteList, takeDayWakeNotes, closable, unmarkedNamed, sessionIdsOf, planStamp, projectFileExists, unnoteApplied, missionReportPath, missionReportKey, withReportLock, MISSION_REPORT_MAX, reportRoundOf, isAtReportHere, validatedRoundOf, keptPrint, readMissionReport, reportsNow, openReports, toggleReport, watchReports, reportRedoFill, instructsRelayed, instructTraceDue, instructKey, instructMessage, withDeliveryLock, writeDelivery, isDeliveringHere, isPushed, deliveryHeldIds, OUTSIDE_MAX, cooReportedOf, seatKeyOf, deliveredResultOf, decisionsSeenKey, decisionsFailed, NOTHING_TO_ASK, readDecisionsSeen, EARLIER_MAX, EARLIER_TEXT_MAX, isContradictionAnswered, sameSide, opposedSide, coordWriteWhy, retroTicks, pistesTicks, refusedText, pistesFinishedKey, onFinishedLines, finishedLinesNow, retroSkillPath, ARCHIVE_LIST_CHANGED, unaskedText, retroBoxesOf, retroCloses, launchingNow, removingNow, newCardId, launchRecords, pruneLaunches, launchIdsIn, LAUNCH_FILL_WAIT_MS, RETRO_QUEUE_LOST_MS, releaseRetroClaim, RETRO_BUSY_FR, retroTakenSaid, retroTakenText, RETRO_CLAIM_WAIT_MS, retroFallbackSaid, retroDraftSaid, retroFallbackText, LAUNCH_EXPIRED, askMattPath } from './missions-coo.ts'
import type { WaitlistAt, WaitlistNow, WaitlistClickCtx, WaitlistClick, KeptReport, DeliveryGesture, ArchiveOut } from './missions-coo.ts'
import { MOD_SOURCE, hasModSource, measureRepo, commandFor, fillCommand, askFastForward, endsWithQuestion, showSuggestion, retroTail, withTail, FABLE_OFF_TOAST, FABLE_RESUME_TEXT, FABLE_RESUME_REFUSED_TOAST, notifiedSilences, SENT_MARK, isSameShown, isSessionModel, fableStuckHere, sessionEffort, quotaWindows, FOLLOW, atEnd, FIXED_LATER, FIXED_LATER_AUTO, LINKED_NO_GIT_GROUP_POINT, isUnsafe, unsafeToast, writeBriefs, withNotedGroups, resentWorktrees, resentFindings, unsafeGroupToast, AUTO_FINDINGS_FR, securityReviewText, lotAt, bugLaunchHow, itemsRequest, fillRequest, recoverLinked, copyWithToast, REOPEN_TOAST_MS, isCodeFile, runGit, samePath, worktreeOfFile, measureIn, checkRemote, scheduleCheck, askedRemote, originHold, ORIGIN_UNREAD, type PreviewLog, remotePreview, sincePreview, watchRemote, remoteState, hasNoRemote, morningDue, loadArchiveConsent, runArchiveConsent, toggleArchiveConsent } from './gestes-ui.ts'
import type { Unsafe } from './gestes-ui.ts'

const boardAtom = atom({ plugin: 'flow-board', key: 'board' } as const, null)
const liveAtom = atom({ plugin: 'flow-board', key: 'live' } as const, { mode: 'idle', since: 0, ask: null })
const uiAtom = atom({ plugin: 'flow-board', key: 'ui' } as const, EMPTY_UI)
const commandsAtom = atom({ plugin: 'flow-board', key: 'commands' } as const, {})
const syncAtom = atom({ plugin: 'flow-board', key: 'sync' } as const, EMPTY_SYNC)
const relayAtom = atom({ plugin: 'flow-board', key: 'relay' } as const, null)
const registryAtom = atom({ plugin: 'flow-board', key: 'agents' } as const, null)
const ownAtom = atom({ plugin: 'flow-board', key: 'agentsOwn' } as const, [] as string[])
const registryAlertAtom = atom({ plugin: 'flow-board', key: 'agentsAlert' } as const, false as boolean | 'lost')

/** Le terminal seul ne dessine pas les SVG (sa table porte quand même un `Svg`, qui rend une boîte vide). */
const capsOf = (surface: string): Caps => ({ hasSvg: surface !== 'terminal' })

const BOARD_REF = { plugin: 'flow-board', key: 'board' } as const

// État du module, perdu au rechargement : de simples corrélations et minuteries.
/** Appels de l'outil Skill en cours : `skill.prompt` ne dit pas quel agent charge le skill. */
let pendingSkills: { skill: string; agentId?: string; args?: string }[] = []
/** Dernière commande slash d'un skill : `command.run` précède `skill.prompt` et porte les arguments. */
let lastCommand: { id: string; args: string; at: number } | null = null
/** La même commande, pour l'auto : elle n'explique que le premier chargement de son skill (Claude prévenu de l'allumage). */
let typedCommand: { id: string; at: number } | null = null
let saveTimer: { cancel: () => void } | null = null
let ticks = 0
/** Le mod vient d'être rechargé (le board était déjà là au démarrage) : la réponse suivante de l'outil le dit. */
let isReloadToAnnounce = false
/** La session précédente a fini par un /clear : le board reste en mémoire sans que le mod ait été rechargé. */
let isAfterClear = false
/** La délégation écrite pour cette session (JSON), pour ne pas réécrire `$.store` à chaque appel ; aucune au départ. */
let keptDelegate = 'null'
/**
 * Le verrou du premier appel `delegate`, pour la marque « worker Fable » (`FableFirst`) : `open` seulement quand le
 * premier chargement du board de ce processus a lu la clé `delegate:<session>` vide (sans erreur, sans valeur) et
 * que rien ne l'a fermé depuis. Un appel `delegate` du fil principal le prend (`pending`) à son entrée, ou juste
 * après le chargement qu'il fait, sans attente entre le test et la prise : un appel parallèle le trouve pris, donc
 * sans marque. Il se ferme, sans jamais se rouvrir, à l'instant où un appel `delegate` (du fil principal ou d'un
 * spécialiste) écrit sa délégation dans l'état, à un chargement qui lit la clé non vide ou illisible, quand le
 * board quitte une délégation en mémoire pour une autre racine, et au rechargement du mod (`session.start` avec un
 * board déjà en mémoire). Un appel qui l'a pris sans rien écrire (tableau de bord indisponible, état qui bouge
 * encore, appel refusé ou sans changement) le rend ouvert, s'il est encore `pending` : rien n'étant enregistré,
 * l'appel suivant est encore le premier. `unset` : aucun chargement n'a encore lu la clé ; dans le doute, pas de
 * marque.
 */
let fableFirstLatch: 'unset' | 'open' | 'pending' | 'closed' = 'unset'

/** Prend le verrou du premier appel quand il est ouvert : vrai si cet appel le tient. Sans attente. */
const claimFableFirst = (isDelegateCall: boolean, isMainLoop: boolean): boolean => {
  if (!isDelegateCall || !isMainLoop || fableFirstLatch !== 'open') return false
  fableFirstLatch = 'pending'
  return true
}

/** Ferme le verrou du premier appel, à l'instant où une délégation s'écrit dans l'état (ou dans le doute). */
const closeFableFirst = (): void => {
  fableFirstLatch = 'closed'
}

/**
 * Rend le verrou à la fin d'un appel qui le tenait sans rien écrire, s'il est encore à lui (une écriture ou un
 * chargement a pu le fermer entre-temps) : l'appel suivant est encore le premier.
 */
const releaseFableFirst = (isClaimed: boolean, isWritten: boolean): void => {
  if (isClaimed && !isWritten && fableFirstLatch === 'pending') fableFirstLatch = 'open'
}

// ─── Board : chargement, écriture, persistance ────────────────────────────

/**
 * Dernier message de la personne (ms) : le tour qui le traite peut lancer un worker demandé
 * avant lui. Les tours d'une notification ou d'une autre session ne comptent pas : ils n'ont pas vu la demande.
 */
let submitAt: number | null = null

/**
 * L'id de la discussion du moment, pour le mode auto (« allumé par ») : un `/clear` en donne un nouveau
 * sans recharger le mod (docs/evenements-moteur.md), que `sessionId` ne relit pas. Relu après chaque
 * `session.start`, `session.end` et `classic.SessionStart` ; sans id du moteur, celui de `sessionId`.
 */
let hereCache: string | null = null
export async function hereId($: any): Promise<string> {
  if (hereCache !== null) return hereCache
  hereCache = await freshHereId($)
  return hereCache
}

// ─── Fichier commun des missions ──────────────────────────────────────────
//
// `$.store` range ses données selon la façon dont le mod est chargé : `inline` dans le desktop
// (plugins passés par l'application), `mods-locaux` dans le CLI (plugin installé). Les deux ne se
// voyaient pas. Les missions vivent donc dans un fichier à nous, au même endroit pour tous.


const legacyGet = async ($: any, root: string): Promise<unknown> => (await legacyRead($, root)).value


/**
 * Le board enregistré du projet : le fichier commun, sinon `$.store`. Une seule fois par mode de
 * chargement, l'ancien `$.store` est fusionné dans le fichier commun : le desktop y apporte son
 * historique, le CLI le sien. `isUnread` : le stockage ne s'est pas lu (fichier commun connu mais
 * illisible, `$.store` en échec quand il est le stockage, ou une valeur qui n'est pas le board du
 * projet) ; un stockage vide se lit bien. Le mode auto s'éteint alors : une lecture ratée ne le
 * laisse jamais allumé.
 */
const loadStored = async ($: any, root: string): Promise<{ value: unknown; isUnread: boolean; form: UnreadForm }> => {
  const shared = await readShared($, root)
  if (!shared.ok) {
    const legacy = await legacyRead($, root)
    const isUnread = sharedPath($, root) !== null || !legacy.ok || (legacy.value !== undefined && !isOwnBoard(legacy.value, root))
    return { value: legacy.value, isUnread, form: sharedPath($, root) !== null ? 'file' : !legacy.ok ? 'store' : foreignForm(legacy.value) }
  }
  const isUnread = shared.value !== undefined && !isOwnBoard(shared.value, root)
  const form = foreignForm(shared.value)
  const key = storeKey(root)
  if (migrated.has(key)) return { value: shared.value, isUnread, form }
  let isDone = false
  try {
    isDone = (await $.store.get(migrationKey(root))) === true
  } catch {
    isDone = false
  }
  if (isDone) {
    migrated.add(key)
    return { value: shared.value, isUnread, form }
  }
  const legacy = await legacyGet($, root)
  if (!isOwnBoard(legacy, root)) {
    migrated.add(key)
    return { value: shared.value, isUnread, form }
  }
  // Les deux copies ramenées à maintenant, comme à toute lecture : une trace de suppression future ne s'applique pas.
  const at = await $.clock.now()
  const fused = isBoard(shared.value) ? mergeBoards(clampFuture(shared.value, at), clampFuture(legacy, at)) : clampFuture(legacy, at)
  // Le fichier commun ne se lisait pas comme un board : le versement l'écrase, mode auto éteint.
  const value = isUnread ? (stopAutoUnread(fused, at, await hereId($), unreadCause('import', form)) ?? fused) : fused
  if (await writeShared($, root, sharedCopy(value))) {
    migrated.add(key)
    try {
      await $.store.set(migrationKey(root), true)
    } catch {
      // Le versement sera refait au prochain chargement ; la fusion le rend sans effet.
    }
  }
  return { value, isUnread, form }
}

/**
 * La mission que relit un worker pour dire la référence de son manager (`managerReachOf`), à chaque appel : dans le
 * fichier commun de sa racine, relu à l'instant, sinon dans celui du dépôt principal (`mainRepoRun`, mission-principale.ts).
 * Un fichier commun qui ne se lit pas, même relu une fois, ne se remplace jamais par une copie peut-être périmée
 * (`$.store`, le board en mémoire) : rien n'est rendu, et la réponse dit la mission illisible. Sans fichier commun (mode
 * `$.store`, ou fichier absent confirmé, ici comme dans le dépôt principal), la copie de `$.store` ou le board en mémoire
 * de cette discussion ; le fichier d'ici absent sans confirmation : sa copie ne se lit pas, le dépôt principal oui.
 * Lecture seule.
 */
const reachRunOf = async ($: any, board: Board, runId: string): Promise<Run | undefined> => {
  if (sharedPath($, board.root) === null) return board.runs.find(r => r.id === runId) ?? (await mainRepoRun($, runId, board.root))
  const here = await readRootRun($, runId, board.root)
  if (here.kind === 'unread') return undefined
  return (here.kind === 'read' ? here.run : undefined) ?? (await mainRepoRun($, runId, board.root))
}

/** Le titre d'une mission absente du board d'ici, lu dans celui du dépôt principal (`mainRepoRun`). */
const mainRepoTitle = async ($: any, runId: string): Promise<string | undefined> => {
  const board = await read($, boardAtom)
  if (!board || board.runs.some(r => r.id === runId)) return undefined
  return (await mainRepoRun($, runId, board.root))?.title
}

/**
 * Le dernier chargement n'a pas pu lire le fichier des missions du dépôt principal depuis un worktree :
 * la réponse de l'outil le dit. Seulement pour ce message : la règle elle-même se déduit à chaque chargement.
 */
let mainUnread = false

// ─── Relais des workers ────────────────────────────────────────────
//
// Un fichier par worker, à côté des missions (`<parcours>.<session>.entry.json`) : chacun n'écrit
// que le sien, le manager les lit et les réunit, avec l'ancien fichier commun de la mission,
// plus jamais réécrit (un fichier par worker). Ils ne dépendent pas de la racine : une session dans un worktree
// (autre racine, autre fichier de mission) écrit au même endroit que si elle était dans le dossier.

/**
 * Les comptes rendus entiers des workers d'une mission, dits à Claude (`<id>` : l'id de la
 * session). L'id de la mission n'y entre que réduit à [a-z0-9-] (runSlug), comme le nom des fichiers du relais.
 */
const relayReportsPattern = ($: any, runId: string): string => `${claudeHome($) ?? '~/.claude'}/flow-board/relais/${runSlug(runId)}.<id>.report.md`

/** Écrit le compte rendu entier d'un worker ; faux quand il n'a pas pu s'écrire. */
const writeReportFile = async ($: any, runId: string, session: string, text: string): Promise<boolean> => {
  const path = reportPath($, runId, session)
  if (!path) return false
  // Une mission effacée (S23) : rien ne s'écrit plus pour elle, son compte rendu non plus.
  await quietly(() => readTraces($))
  if (erasedRuns.has(runId)) return false
  try {
    await $.fs.write(path, text)
    return true
  } catch {
    return false
  }
}


/**
 * Le dépôt du compte rendu d'un groupe par le manager (`{"reportPath", "group"}`, depot-manager.ts) : gardes de
 * `depositTarget` (relais relu en entier), fichier lu sous le seul worktree noté de l'envoi, texte entier écrit dans un
 * fichier neuf du relais (jamais sur un fichier qui existe, jamais pour une mission effacée). La marque se pose
 * ensuite, dans l'écriture du board (`withDeposit`) ; refusé, rien n'est écrit.
 */
const depositCall = async ($: any, rawPath: unknown, rawGroup: unknown, now: number): Promise<{ deposit?: Deposit; text: string }> => {
  const refused = (why: string) => ({ text: ` · "reportPath" with "group" refused: ${neutralInPrompt(why)}; nothing was deposited.` })
  // Relu d'abord : une reprise de la mission par une autre discussion se voit avant le dépôt.
  if (!(await pull($))) return refused('the missions file could not be re-read')
  const board: Board | null = await read($, boardAtom)
  const run = activeRun(board)
  // Menée ici : la mission active de cette discussion, qu'elle tient (une autre discussion qui l'a reprise la mène).
  if (!board || board.delegate || !run || run.owner !== board.session) return refused('no mission is led in this discussion')
  // Aucun segment « . » ou « .. » : le chemin ne remonte jamais hors du worktree, quel que soit le chemin résolu que rend le moteur.
  if (typeof rawPath === 'string' && rawPath.replace(/\\/g, '/').split('/').some(part => part === '.' || part === '..')) return refused('a path with a . or .. segment is not read')
  const gaps = { count: 0 }
  const relay = await readRelay($, run.id, gaps)
  // La racine du dépôt principal, telle que le moteur la donne, sinon (aucune, ou « error » quand le moteur lève) celle du board.
  const repo = await mainRepoRoot($)
  const target = depositTarget(run, rawGroup, isRelay(relay, run.id) ? relay : null, gaps.count === 0, typeof repo === 'string' && repo !== 'error' ? repo : board.root)
  if ('why' in target) return refused(target.why)
  const outcome = await readReportPath($, rawPath, target.worktree)
  if ('why' in outcome) return refused(outcome.why)
  const session = managerReportSession(target.group.id, now)
  const path = reportPath($, run.id, session)
  if (!path) return refused('the Claude folder is unknown, so the whole report could not be kept')
  let isThere = true
  try {
    isThere = await $.fs.exists(path)
  } catch {
    // Dans le doute, le fichier est là : rien ne le remplace.
  }
  if (isThere) return refused('a deposit file of that name already exists, and nothing replaces it')
  if (!(await writeReportFile($, run.id, session, outcome.text))) return refused('the mission was erased, or the whole report could not be written')
  return { deposit: { runId: run.id, groupId: target.group.id, linkAt: target.link.at, worktreeName: String(target.link.worktreeName), mark: { at: now, length: outcome.text.length }, read: outcome.real }, text: '' }
}

/** Le dépôt en cours dans ce processus (son jeton et sa date ; null : aucun) ; passé ce délai, un appel resté en route ne bloque plus. */
let depositBusy: { at: number } | null = null

/**
 * Après l'écriture du board : la marque posée par cette écriture (`isWritten`, l'issue de la boucle d'écriture, jamais
 * une relecture), la réponse le dit ; sinon, le fichier écrit pour elle s'efface, rien n'est déposé.
 */
const depositOutcome = async ($: any, d: Deposit, isWritten: boolean): Promise<string> => {
  const run = ((await read($, boardAtom)) as Board | null)?.runs.find(r => r.id === d.runId)
  const g = run?.groups?.find(x => x.id === d.groupId)
  const link = [g?.linked, g?.delegated, ...earlierOf(g?.delegated)].find(l => l?.at === d.linkAt)
  // Le chemin que le mod calcule (`reportPath`), jamais la forme courte `~/.claude/…`, qui nommerait un autre fichier.
  const file = shownRelayPath(reportPath($, d.runId, managerReportSession(d.groupId, d.mark.at)))
  if (isWritten) {
    // La fermeture ne le compte qu'avec une session du CLI notée pour l'envoi, comme un compte rendu du worker.
    const isCounted = run !== undefined && g !== undefined && link !== undefined && groupReportOf(null, g, run.groups, link) !== undefined
    return ` · final report of group ${shownGroupId(d.groupId)} deposited by you (the manager) for its worker, which lacked the flow tool: kept with its send, whole in ${file ?? 'its relay file (a path this answer cannot show as is)'}; ${isCounted ? 'its closing counts it' : 'its closing does not count it (no CLI session noted for this send): it keeps the session'}, and a report its worker leaves later prevails. Now, only if git status in its worktree shows it untracked, delete the file it was read from, ${JSON.stringify(neutralInPrompt(d.read))} (its text is kept): an untracked file there stops the closing; a committed one stays.`
  }
  // Le fichier n'est effacé que s'il n'est pas celui d'une marque posée (un autre dépôt du même instant).
  if (link?.managerReport?.at !== d.mark.at) await eraseFile($, reportPath($, d.runId, managerReportSession(d.groupId, d.mark.at)))
  return ` · "reportPath" with "group": nothing was deposited (the send of group ${shownGroupId(d.groupId)} changed, or another deposit arrived, while it was recorded); send it again.`
}

/** Dans un worker : sa référence lue dans un ListAgents et gardée au relais depuis ce démarrage, rechargement ou /clear. */
let workerRefSeen = false
/** Combien de tours ont demandé ce ListAgents depuis (`WORKER_REF_ASKS` au plus). */
let workerRefAsks = 0
/** La délégation (mission et groupe) pour laquelle valent les deux précédents : une autre les remet à zéro. */
let workerRefFor = ''

/**
 * Les parties communes de la dernière demande entière de lancement écrite (`launchOffered`), et celles que Claude a
 * reçues (`launchReceived`, posées au début du tour dont le texte les porte) : la demande suivante aux mêmes parties
 * prend la forme courte (`isShortLaunch`). En mémoire seulement : `session.start` (démarrage, rechargement, /clear)
 * et toute compaction les effacent, et la demande entière revient.
 */
let launchOffered: LaunchParts | null = null

/**
 * La dernière demande de lancement d'un groupe a pris `claude --bg` directement, le chemin du script de lancement ou
 * celui d'un brief ne s'écrivant pas tel quel dans une commande : le toast du clic le redit (un second toast cacherait
 * le premier). Posé par `delegationText` à chaque demande.
 */
let isDirectLaunch = false
let launchReceived: LaunchParts | null = null

/** `pull` qui rend faux quand il lève : le fichier des missions ne s'est pas relu. */
const pullOk = async ($: any): Promise<boolean> => {
  try {
    return await pull($)
  } catch {
    return false
  }
}

/**
 * Dans le manager, à la reprise : sa référence du moment, que les workers relisent. Seulement par la
 * discussion qui porte la mission (relue juste avant : active ici, `owner` cette discussion, pas un
 * worker, pas effacée), et seulement plus récente que celle en place. Écrite dans le fichier et dans
 * `$.store` : une écriture coupée de l'un laisse l'autre lisible, et la lecture prend la plus récente.
 * Rend `written`, `older` (une plus récente est en place), `failed` (aucune des deux ne s'est écrite) ou
 * `refused` (cette discussion ne porte pas la mission), `unread` (le fichier des missions ne s'est pas relu). Les
 * écritures se suivent une à une (`mainRefChain`) : deux appels qui se chevauchent ne lisent jamais la même
 * référence en place, et le plus ancien ne recouvre pas le plus récent. Une écriture qui ne rend pas la main
 * dans `MAIN_REF_WRITE_MS` (une lecture du moteur suspendue) compte comme ratée : ni l'outil ni la file ne
 * l'attendent plus.
 */
const writeMainRef = ($: any, ref: MainRef): Promise<MainRefOutcome> => {
  const late = new Promise<MainRefOutcome>(resolve => $.clock.after(MAIN_REF_WRITE_MS, () => resolve('failed')))
  const next = Promise.race([mainRefChain.then(() => writeMainRefNow($, ref)), late])
  mainRefChain = next.catch(() => undefined)
  return next
}

/** La file des écritures de la référence du manager : une à la fois. */
let mainRefChain: Promise<unknown> = Promise.resolve()

const writeMainRefNow = async ($: any, ref: MainRef): Promise<MainRefOutcome> => {
  if (!(await pullOk($))) return 'unread'
  const board: Board | null = await read($, boardAtom)
  const run = activeRun(board)
  await quietly(() => readTraces($))
  // L'id qui pose `owner` (`board.session`, celui de `sessionId`), pas `hereId` : un /clear change le second, pas le premier.
  if (!board || board.delegate || run?.id !== ref.run || run.owner !== board.session || erasedRuns.has(ref.run)) return 'refused'
  if (!isMainRefNewer(await readMainRef($, ref.run), ref)) return 'older'
  let isWritten = false
  const path = mainRefPath($, ref.run)
  if (path) {
    try {
      await $.fs.write(path, JSON.stringify(ref))
      isWritten = true
    } catch {
      // L'autre copie reste.
    }
  }
  try {
    await $.store.set(mainRefKey(ref.run), ref)
    isWritten = true
  } catch {
    // L'autre copie reste.
  }
  return isWritten ? 'written' : 'failed'
}

// ─── Fichier des choix déjà déclarés ──────────────────────────────────────
//
// Un fichier Markdown par mission, à côté du relais, écrit par le seul manager
// d'après la mission et le relais : les briefs et les consignes de revue citent son chemin au
// lieu de recopier la liste des choix, qui se périmait d'une consigne à l'autre.

/** Les signaux de cette session, un à la fois : deux crochets en même temps ne relisent pas la même entrée. */
let relayQueue: Promise<unknown> = Promise.resolve()

/**
 * Dans un worker : un signal (ticket, commit, tests, choix, revue, compte rendu, fin) part à
 * l'entrée de cette session dans le relais, son fichier à elle (un fichier par worker), puis l'entrée est
 * relue. Invariant : un signal est gardé, ou l'outil répond qu'il ne l'a pas gardé et
 * pourquoi ; aucune écriture ne touche l'entrée d'une autre session, ni ne réécrit un contenu illisible.
 * Un ticket qui passe « doing » réarme le rappel de `workerStartNotice`. `isStillDue` : relu dans la file, après la
 * date du signal prise et juste avant l'écriture de l'entrée ; faux, rien ne s'écrit (la note d'arrêt d'un worker qui
 * s'est remis au travail entre-temps). Un tour ouvert après cette relecture commence donc à la date de la note ou
 * après elle, et sa fin réussie la remplace par « worker reparti », quel que soit l'ordre des deux signaux dans la file.
 */
const relaySignal = ($: any, event: RelayEvent, isStillDue?: () => Promise<boolean>): Promise<RelayOutcome> => {
  if (event.kind === 'tickets' && event.changes.some(c => c.status === 'doing')) workerStartReminded = null
  const done = relayQueue.then(() => relaySignalNow($, event, isStillDue))
  relayQueue = done.catch(() => undefined)
  return done
}

const relaySignalNow = async ($: any, event: RelayEvent, isStillDue?: () => Promise<boolean>): Promise<RelayOutcome> => {
  const board: Board | null = await read($, boardAtom)
  const runId = board?.delegate?.run
  if (!runId) return { isKept: false, why: 'this session works for no mission: no "delegate" call is recorded here' }
  // Une mission effacée (S23) : le worker la lâche, son relais ne revient pas.
  await quietly(() => readTraces($))
  if (erasedRuns.has(runId)) return { isKept: false, why: 'the mission was erased' }
  const session = await sessionId($)
  const own = await readOwnEntry($, runId, session)
  if ('why' in own) return { isKept: false, why: own.why }
  // La même revue renvoyée (mêmes comptes, pas d'autre ticket relu) sans changement de statut ni revue lancée depuis :
  // déjà comptée, elle est laissée de côté (jamais comptée deux fois pour un même envoi), avant tout refus : la raison
  // d'un refus ferait renvoyer autrement, ou redonner au compte rendu, une revue déjà comptée. Une revue de sécurité
  // du même appel part seule, et seule elle peut être refusée.
  const counts = event.kind === 'counts' ? event : null
  const isRepeated = counts !== null && isRepeatedReview(own.entry, counts.review)
  const repeated = isRepeated ? { isRepeated: true as const } : {}
  if (isRepeated && !counts?.security) return { isKept: true, ...repeated }
  const sent: RelayEvent = isRepeated && counts ? { kind: 'counts', security: counts.security } : event
  const refusal = relayRefusal(own.entry, sent)
  if (refusal !== null) return { isKept: false, why: refusal.why, isFinal: true, ...(refusal.isReview ? { isReview: true as const } : {}), ...(refusal.isSecurity ? { isSecurity: true as const } : {}), ...repeated }
  // Toujours après l'entrée relue : à la lecture, la plus récente l'emporte, jamais une égalité.
  const now = nextRelayTime(own.entry, await $.clock.now())
  const entry = applyRelayEntry(own.entry, runId, session, sent, now)
  // Rien de neuf (le même compte rendu, un choix déjà gardé) : il est déjà au relais.
  if (!entry) return { isKept: true, ...repeated }
  if (isStillDue && !(await isStillDue())) return { isKept: false, why: 'no longer due' }
  const where = await writeOwnEntry($, { v: 1, run: runId, session, entry })
  if (!where) return { isKept: false, why: 'the relay could not be written, neither its file nor the store', ...repeated }
  // Relue là où elle vient de s'écrire : un disque qui n'a rien gardé se dit.
  const path = relayEntryPath($, runId, session)
  let back: unknown
  await quietly(async () => {
    if (where === 'file' && path) {
      const found = await readJsonFile($, path)
      back = found?.state === 'read' ? found.value : undefined
    } else back = await $.store.get(relayEntryKey(runId, session))
  })
  // Écrite, mais pas relue : ne pas la faire renvoyer (des comptes s'ajouteraient deux fois).
  if (parseRelayEntryFile(back, runId)?.entry.at !== now)
    return { isKept: false, why: 'it was written, but its relay entry could not be read back to confirm it: do not send it again before the manager checks the relay', isFinal: true, ...repeated }
  // Le fichier voulu ne s'est pas écrit : le store de cette session n'est pas celui d'une discussion
  // principale lancée dans l'autre application (desktop ou CLI), qui ne le lit donc pas.
  // Les tickets que ce signal fait passer « done » depuis un autre statut déjà relayé par cette session : la clôture
  // d'un de ses tickets (un ticket déjà fait, ou d'un autre groupe, qu'une commande ou un fichier relu redit, n'en est pas une).
  // Seulement ceux que l'entrée a vraiment pris (`marks` peut en écarter).
  const closed = event.kind === 'tickets' ? event.changes.filter(c => { const before = own.entry?.tickets?.[c.id]?.status; return c.status === 'done' && before !== undefined && before !== 'done' && entry.tickets[c.id]?.status === 'done' && entry.tickets[c.id]?.at === now }).map(c => c.id) : []
  if (where === 'store' && path) return { isKept: true, note: 'kept only in the store of this session, its relay file could not be written: a manager running in the other app (desktop or CLI) does not read it', ...(closed.length > 0 ? { closed } : {}), ...repeated }
  return { isKept: true, ...(closed.length > 0 ? { closed } : {}), ...repeated }
}

/**
 * Dans un worker, rien ne s'écrit sur la mission : ses mises à jour Asana (tickets), ses
 * commits et ses tests partent au relais, que le manager affiche ; un fichier de ticket ne se relaie que si l'outil a
 * changé sa ligne de statut (lue avant et après lui, `ticketsBefore`), et avant le commit de la même commande. Au
 * résultat de l'outil s'ajoutent l'annonce de compaction d'un ticket clos (`workerClosureNotice` ; au commit qui suit
 * pour un ticket clos par son fichier, `closureStep`), le rappel du ticket en cours
 * (`workerStartNotice`) et les fichiers de tickets nommés par un chemin relatif dans une commande qui peut changer de
 * dossier ou dans celle d'un spécialiste, non relayés (`unsureTicketNotice`). Un ListAgents du fil principal garde la
 * référence et l'adresse de la session (`ownRefIn`), pour la réponse du manager.
 */
const relayTool = async ($: any, e: any, next: (e: any) => Promise<any>) => {
  const command = String(e.command ?? '')
  const isShell = e.tool === 'Bash' || e.tool === 'PowerShell'
  const isFileTool = (e.tool === 'Edit' || e.tool === 'Write' || e.tool === 'MultiEdit') && typeof e.file_path === 'string'
  // Les fichiers de tickets que l'outil peut écrire, lus avant lui : seul un changement de leur ligne de statut se relaie.
  // Un spécialiste travaille peut-être dans un autre dossier (son worktree) : seuls ses chemins absolus se relisent.
  // Une commande de lecture seule (`isReadOnlyCommand`) ne relaie jamais un fichier de ticket : rien ne prouve qu'elle l'a écrit.
  const before = await ticketsBefore($, isShell ? (isReadOnlyCommand(command) ? [] : ticketFilesIn(command, e.agentId === undefined)) : isFileTool ? [e.file_path] : [])
  const ran = await next(e)
  if (ran.deny !== undefined) return ran
  const isOk = ran.isError !== true
  // Des fichiers de tickets nommés par un chemin relatif dans une commande qui peut changer de dossier, ou d'un spécialiste
  // (peut-être dans son worktree) : rien de relayé pour eux, dit dans le résultat de l'outil (un calcul pur, avant tout
  // relais : dit même si le relais lève).
  const unsure = isOk && (e.tool === 'Bash' || e.tool === 'PowerShell') ? unsureTicketNotice(unsureTicketFilesIn(command, e.agentId === undefined)) : ''
  try {
    // Les tickets que cet outil a fait passer « done » au relais.
    let closed: readonly string[] = []
    // Ceux que l'écriture de leur fichier a fait passer « done », et un commit du fil principal relayé par cet outil.
    let closedByFile: readonly string[] = []
    let isMainCommit = false
    if (isShell) {
      const record = ran.result as { stdout?: unknown; backgroundTaskId?: unknown } | undefined
      // Une commande en arrière-plan n'a pas encore écrit : rien de relayé pour ses fichiers ni ses signaux.
      if (typeof record?.backgroundTaskId !== 'string') {
        // Les fichiers d'abord, même d'une commande en échec qui a changé leur ligne : le commit de la même commande porte ce statut.
        if (before) closedByFile = await relayTicketFiles($, before, await ticketFilesNow($, [...before.files.keys()]))
        const out = typeof record?.stdout === 'string' ? record.stdout : typeof ran.text === 'string' ? ran.text : ''
        const signals = commandSignals(String(e.command ?? ''), isOk, out)
        // Ni commit ni tests : pas de lecture du relais pour rien.
        if (signals.commit !== undefined || signals.test !== undefined) {
          const kept = await relaySignal($, { kind: 'command', ...signals })
          isMainCommit = signals.commit !== undefined && kept.isKept && e.agentId === undefined
        }
      }
    } else if (String(e.tool).endsWith('__update_tasks') && isOk) {
      const kept = await relaySignal($, { kind: 'tickets', changes: asanaChanges(e.tasks) })
      if (kept.isKept) closed = kept.closed ?? []
    } else if (e.tool === 'ListAgents' && isOk && e.agentId === undefined) {
      // Sa propre référence et son adresse, sur la première ligne : gardées dans son entrée de relais, pour le manager.
      const own = ownRefIn(ran.result, ran.text)
      if (own !== null && (await relaySignal($, { kind: 'ref', ref: own.ref, address: own.address })).isKept) {
        workerRefSeen = true
        // Vue pour la délégation d'à présent : une autre la redemandera (`prompt.submit`).
        const b: Board | null = await read($, boardAtom)
        workerRefFor = b?.delegate ? JSON.stringify([b.delegate.run, b.delegate.group ?? '']) : ''
      }
    } else if (isFileTool && isOk && before) {
      // Write porte le texte entier : pas de relecture du fichier.
      const after: Map<string, TicketFileRead> = e.tool === 'Write' && typeof e.content === 'string' ? new Map([[e.file_path, { state: 'read', text: e.content }]]) : await ticketFilesNow($, [e.file_path])
      closedByFile = await relayTicketFiles($, before, after)
    }
    // Un ticket clos par son fichier attend le commit qui porte son statut ; le fil principal seul (`closureStep`).
    if (e.agentId === undefined) {
      const step = closureStep(closurePending, closedByFile, isMainCommit)
      closurePending = step.pending
      closed = [...closed, ...step.announce]
    }
    // Un ticket clos au-delà du seuil de compaction d'un worker : Claude le lit après le résultat de l'outil
    // (pas un spécialiste : l'annonce ne vaut que pour le fil principal du worker).
    const notice = closed.length > 0 && e.agentId === undefined ? await workerClosureNotice($, closed) : ''
    // Un fichier du projet modifié sans ticket « en cours » au relais : le rappel de passer le suivant en cours.
    let start = ''
    if ((e.tool === 'Edit' || e.tool === 'Write' || e.tool === 'MultiEdit') && isOk && typeof e.file_path === 'string' && e.agentId === undefined)
      await quietly(async () => {
        start = await workerStartNotice($, e.file_path)
      })
    const notices = [notice, start, unsure].filter(n => n !== '')
    if (notices.length > 0) return { ...ran, context: [...(ran.context ?? []), ...notices] }
  } catch {
    // Un signal mal lu ne doit jamais gêner l'outil ; les fichiers non relayés se disent quand même.
    if (unsure !== '') return { ...ran, context: [...(ran.context ?? []), unsure] }
  }
  return ran
}


/**
 * Dans un worker, un tracker en fichiers locaux (`…/issues/<NN>-<nom>.md`) n'a pas d'appel
 * Asana à relayer : le statut part au relais quand un outil (Edit, Write, ou une commande shell qui le nomme) a
 * changé la ligne de statut du fichier d'un ticket, lu avant l'outil (`before`, `ticketsBefore`) et après lui
 * (`after`) ; une simple lecture ne relaie rien (`writtenTicketChanges`), et un statut relayé pendant l'outil garde
 * le sien (les dates de `before.marks`).
 */
const relayTicketFiles = async ($: any, before: TicketsBefore, after: ReadonlyMap<string, TicketFileRead>): Promise<string[]> => {
  const changes = writtenTicketChanges(before.files, after)
  if (changes.length === 0) return []
  // Rend les tickets passés « done » par ce signal (pour la compaction d'un worker à la clôture d'un ticket).
  const kept = await relaySignal($, { kind: 'tickets', changes, marks: before.marks })
  return kept.isKept ? (kept.closed ?? []) : []
}

/** Les fichiers de tickets lus avant un outil, et les dates des tickets de l'entrée de relais à ce moment. */
type TicketsBefore = { files: ReadonlyMap<string, TicketFileRead>; marks: Readonly<Record<string, number>> }

/**
 * Avant un outil qui peut écrire des fichiers de tickets locaux, dans un worker : leur lecture et les dates de son
 * entrée de relais (`ticketMarksOf`). Null sans fichier de ticket, hors d'un worker ou sur une entrée illisible :
 * rien ne se relaie alors pour ces fichiers. Ne lève jamais.
 */
async function ticketsBefore($: any, paths: readonly string[]): Promise<TicketsBefore | null> {
  const named = paths.filter(path => LOCAL_TICKET_FILE.test(path))
  if (named.length === 0) return null
  try {
    const board: Board | null = await read($, boardAtom)
    const runId = board?.delegate?.run
    if (!runId) return null
    const own = await readOwnEntry($, runId, await sessionId($))
    if ('why' in own) return null
    return { files: await ticketFilesNow($, named), marks: ticketMarksOf(own.entry) }
  } catch {
    return null
  }
}

/** Les tickets clos par l'écriture de leur fichier, dont l'annonce de compaction attend le commit (`closureStep`). */
let closurePending: string[] = []

/**
 * Dans un worker : une référence du manager plus récente que celle connue
 * (écrite par elle à sa reprise) remplace celle du brief. Rend la phrase qui le dit, ou rien.
 */
const followMainRef = async ($: any): Promise<string | undefined> => {
  const { value, version } = await $.state.get(BOARD_REF)
  const runId = value?.delegate?.run
  if (!runId) return undefined
  const next = updateDelegateMain(value, await readMainRef($, runId))
  if (!next) return undefined
  const written = await $.state.set(BOARD_REF, next, { ifVersion: version })
  if (!written.isSet) return undefined
  // Relue d'un fichier à côté du relais : échappée, elle se recopie exacte sans rien glisser dans la réponse.
  return `The manager restarted: its reference is now ${asciiJson(next.delegate!.main)} (written by it next to the relay; the one in your brief is out of date). Send your messages there.`
}

/**
 * Dans le manager : un envoi de groupe dont la sortie du lancement n'a pas été lue reçoit la session que son
 * worker a déclarée au relais par son appel `delegate` (`linkRelaySessions`). Jamais dans un worker.
 */
const noteRelaySessions = async ($: any) => {
  const board: Board | null = await read($, boardAtom)
  if (!board || board.delegate) return
  const relay: Relay | null = await read($, relayAtom)
  if (!relay) return
  const now = await $.clock.now()
  await commit($, b => (b.delegate ? null : linkRelaySessions(b, relay, now)))
}

/**
 * Le board du projet de la session : celui de l'état, sinon celui du stockage, sinon un neuf. La racine
 * dont il se charge vient de `missionRoot` : dans un worktree, la discussion garde le board du dépôt principal
 * quand elle y porte la mission active. Null, rien n'étant chargé ni écrit : le fichier du dépôt principal
 * ne se lit pas, une sauvegarde attend encore, ou l'état bouge encore après 3 essais. `isWorker` : l'appel
 * déclare une délégation.
 */
const ensureBoard = async ($: any, isWorker = false, attempt = 0): Promise<Board | null> => {
  const current = await read($, boardAtom)
  const here = await sessionRoot($)
  if (current && (here === '' || normRoot(current.root) === normRoot(here))) return current
  const target = await missionRoot($, here, current, isWorker)
  mainUnread = target === 'unread'
  if (target === 'keep' && current) return current
  if (target === 'unread' || target === 'keep') return null
  // Une délégation en mémoire que le board quitte : aucun appel suivant ne sera plus le premier de la session.
  if (current?.delegate) fableFirstLatch = 'closed'
  // Avant de quitter le board d'une racine pour celui d'une autre : chaque sauvegarde en attente part dans son
  // propre fichier, y compris celle qu'un changement pendant la précédente a programmée. L'état pris ensuite :
  // un commit ou une autre bascule qui le change pendant le chargement n'est pas écrasé.
  let version = (await $.state.get(BOARD_REF)).version
  for (let turn = 0; current && saveTimer !== null && turn < 3; turn++) {
    saveTimer.cancel()
    await saveNow($)
    version = (await $.state.get(BOARD_REF)).version
  }
  // Une sauvegarde attend encore : pas de bascule tant qu'elle n'est pas partie.
  if (current && saveTimer !== null) return null
  const root = target
  const { value: stored, isUnread, form } = await loadStored($, root)
  const session = await sessionId($)
  // Une seule horloge pour le chargement et le contrôle des traces de suppression qui suit.
  const loadedAt = await $.clock.now()
  // L'id de ce processus : il signe les prises de mission (`Run.claim`) de cette copie.
  const boot = await read($, bootAtom)
  // Le premier chargement de ce processus rend le verdict de la reprise à la relance, sur le fichier lu avant toute
  // écriture ; une lecture ratée ou une autre racine : pas de reprise. Gardé une fois le board posé.
  const verdict: RelaunchVerdict | null = (await read($, relaunchAtom)) !== null ? null : !isUnread && isOwnBoard(stored, root) ? relaunchVerdict(stored, loadedAt, session, boot) : { kind: 'none' }
  const detached =
    isOwnBoard(stored, root)
      ? detachOnLoad(stored, loadedAt, session, boot)
      : { ...emptyBoard(root, root ? projectName(root) : 'projet'), session, deleted: [], ...(boot ? { boot } : {}) }
  // Un stockage illisible : la copie chargée peut être périmée, son mode auto s'éteint.
  const loaded = isUnread ? (stopAutoUnread(detached, await $.clock.now(), await hereId($), unreadCause('load', form)) ?? detached) : detached
  // L'auto allumé par cette discussion que ce chargement vient d'éteindre (la pause « discussion arrêtée ») : dit si
  // aucune reprise n'est due.
  const turnedOff = verdict !== null && !isUnread && isOwnBoard(stored, root) ? autoTurnedOffOnLoad(stored, detached, session) : null
  // Un worker retrouve sa délégation, propre à lui et jamais dans le stockage partagé.
  let kept: unknown
  let isKeyRead = false
  await quietly(async () => {
    kept = await $.store.get(delegateKey(session))
    isKeyRead = true
  })
  // Lue sans erreur et vide, avant tout écart (mission finie, délégation ancienne) : sinon un appel suivant pourrait remarquer une délégation perdue.
  const isKeyEmpty = isKeyRead && (kept === null || kept === undefined)
  // Dans un worktree, la mission déléguée vit dans le board du dépôt principal : lue finie là-bas, la délégation ne revient
  // pas ; un fichier commun illisible ne décide rien, elle revient (jamais la copie de `$.store` quand ce fichier existe).
  const keptRun = kept !== null && typeof kept === 'object' ? (kept as { run?: unknown }).run : undefined
  if (typeof keptRun === 'string' && !loaded.runs.some(r => r.id === keptRun) && (await mainRepoRun($, keptRun, loaded.root))?.status === 'done') kept = null
  // Un stockage illisible (`isUnread`) : la mission qu'il dit finie ne retire pas la délégation ; lu, une mission finie
  // se confirme dans le fichier relu (`readRootRun`) : chargée d'une copie de `$.store` sur une absence non confirmée,
  // elle ne la retire pas non plus.
  const isDoneHere = typeof keptRun === 'string' && loaded.runs.some(r => r.id === keptRun && r.status === 'done')
  const fresh = !isUnread && isDoneHere && typeof keptRun === 'string' ? await readRootRun($, keptRun, loaded.root) : null
  const board = restoreDelegate(loaded, kept, await $.clock.now(), isUnread || (fresh !== null && !(fresh.kind === 'read' && fresh.run?.status === 'done')))
  if (!(await $.state.set(BOARD_REF, board, { ifVersion: version })).isSet) {
    // L'état a bougé pendant le chargement (un commit, une autre bascule) : on repart de lui.
    // Toujours en mouvement après 3 essais : rien plutôt que le board d'une autre racine.
    return attempt < 3 ? ensureBoard($, isWorker, attempt + 1) : null
  }
  keptDelegate = JSON.stringify(board.delegate ?? null)
  if (verdict !== null) await quietly(() => setRelaunchVerdict($, verdict, turnedOff))
  // Le premier chargement ouvre le verrou sur une clé lue vide ; un chargement suivant ne peut que le fermer.
  if (!isKeyEmpty) fableFirstLatch = 'closed'
  else if (fableFirstLatch === 'unset') fableFirstLatch = 'open'
  // Une trace de suppression tombée au chargement (mal formée ou future), lue du fichier commun (pas d'une
  // copie de secours) : le fichier se réécrit sans elle.
  if (!isUnread && isOwnBoard(stored, root) && hasUnsoundTombstones(stored, loadedAt)) scheduleSave($)
  // Une pause que le chargement pose (une active sans titulaire, un doublon de cette discussion) part dans ce
  // fichier : dans un worktree, celui du dépôt principal pris pour la reprise.
  if (!isUnread && here !== '' && !sameRoot(root, here) && isOwnBoard(stored, root) && JSON.stringify(stored.runs.map(r => r.status)) !== JSON.stringify(loaded.runs.map(r => r.status))) scheduleSave($)
  // La mission que cette discussion tenait lui revient (relancée sous son id) : son auto éteint et la prise de ce
  // processus (`Run.claim`) partent au fichier, pour qu'un autre processus de la même discussion la lui laisse. Sur une lecture
  // ratée, rien ne s'écrit d'ici. Sa reprise, quand le verdict la dit due, se tente juste après le chargement
  // (`tryRelaunchResume`) ; une pause que la relance laisse (pas de reprise, allumage raté, reprise encore due à la
  // première relecture) se dit après le chargement, jamais pendant lui (`watchRelaunchPause`).
  const keptId = loaded.activeId
  if (!isUnread && isOwnBoard(stored, root) && keptId !== null && JSON.stringify(stored.runs.find(r => r.id === keptId)) !== JSON.stringify(loaded.runs.find(r => r.id === keptId))) scheduleSave($)
  return board
}

/** Garde la délégation de cette session (ou son absence) pour la retrouver après un rechargement du mod. */
const keepDelegate = async ($: any) => {
  const board: Board | null = await read($, boardAtom)
  const value = JSON.stringify(board?.delegate ?? null)
  if (!board || value === keptDelegate) return
  await quietly(async () => {
    await $.store.set(delegateKey(await sessionId($)), board.delegate ?? null)
    keptDelegate = value
  })
}

/**
 * Le board enregistré, et si le stockage ne s'est pas lu (`isUnread`, voir `loadStored`) ;
 * `isTrimmed` : une trace de suppression y est tombée à la lecture (mal formée ou future), le fichier
 * est à réécrire sans elle ; `form` : la forme de l'échec, à ne lire que si `isUnread`.
 */
const readStored = async ($: any, root: string): Promise<{ board: Board | null; isUnread: boolean; isTrimmed: boolean; form: UnreadForm }> => {
  const { value, isUnread, form } = await loadStored($, root)
  if (!isOwnBoard(value, root)) return { board: null, isUnread, isTrimmed: false, form }
  const now = await $.clock.now()
  // Seulement lue du fichier commun : une copie de secours ne fait pas réécrire un fichier qui ne s'est pas lu.
  return { board: clampFuture(value, now), isUnread, isTrimmed: !isUnread && hasUnsoundTombstones(value, now), form }
}

/**
 * La copie du fichier des missions relue (la fin de la discussion, avant de garer sa mission), sans rien y écrire sauf
 * le versement unique de l'ancien `$.store` encore dû (`loadStored`) ;
 * null quand rien n'est en mémoire, que le fichier ne s'est pas lu ou que la lecture lève : dans le doute, rien de relu.
 */
const rereadStored = async ($: any): Promise<Board | null> => {
  try {
    const { value } = await $.state.get(BOARD_REF)
    if (!value) return null
    const seen = await readStored($, value.root)
    return seen.isUnread ? null : seen.board
  } catch {
    return null
  }
}

/**
 * Le stockage est partagé par toutes les discussions du projet : on y fusionne sa copie au lieu
 * de l'écraser, et la discussion récupère au passage les missions des autres. `mark` : la pause de la relance que la fin
 * de la discussion dira, jugée sur la copie fusionnée qui s'écrit (`markEndWaiting`) ; `said.isSaid` dit si son signal
 * « t'attend » est écrit dans le fichier.
 */
const saveOnce = async ($: any, mark: EndMark | null = null, said: { isSaid: boolean } = { isSaid: false }): Promise<boolean> => {
  saveTimer = null
  const { value, version } = await $.state.get(BOARD_REF)
  if (!value) return false
  const { board: stored, isUnread, form } = await readStored($, value.root)
  // Le stockage ne s'est pas lu : ce qui s'écrit (fusionné, peut-être avec une copie de secours
  // périmée) a son mode auto éteint, puisque l'écriture remplace un fichier qu'on n'a pas lu.
  // La copie d'ici est ramenée à maintenant comme la copie relue : une date future de l'auto, prise
  // avant un recalage de l'horloge, gagnerait sinon la fusion sur une coupure posée après elle.
  const now = await $.clock.now()
  const local = clampFuture(value, now)
  // Pour chaque mission dont l'auto est allumé d'ici (`isAutoLitBy`), seules les traces écrites ici retirent une marque ou une question.
  const fused = stored ? mergeBoards(local, stored, await ownTracesFor($, value)) : local
  const unmarked = isUnread ? (stopAutoUnread(fused, now, await hereId($), unreadCause('save', form)) ?? fused) : fused
  const marked = mark !== null && !isUnread ? markEndWaiting(unmarked, mark, now) : null
  const kept = marked ?? unmarked
  // Le titulaire du siège du COO se montre à chaque écriture, sur le siège relu à l'instant (jamais sur un fichier illisible),
  // sauf après un silence de plus de 10 minutes (`isSeatGap`) : seule la veille du siège le rafraîchit alors, une fois sa
  // surveillance de nuit arrêtée (sans péremption du siège, une sauvegarde la réanimerait sinon).
  const shown = isUnread || kept.cooHere === undefined || isSeatGap(kept.coo, now) || nightHold ? null : refreshSeat(kept.coo, await hereId($), now)
  const merged = shown ? { ...kept, coo: shown } : kept
  const isDurable = await saveStored($, value.root, merged)
  if (isDurable) noteSavedHolds(merged, now)
  // Dite seulement une fois écrite dans le fichier, sur la copie qu'il garde.
  said.isSaid = marked !== null && isDurable
  await writeDecidedFile($, merged)
  // Si l'état a bougé entre-temps, la prochaine sauvegarde refusionnera, et notifiera alors.
  const isSet = merged === value || (await $.state.set(BOARD_REF, merged, { ifVersion: version })).isSet
  // Une pause que l'écriture pose (lecture ratée, copie abîmée) sur la mission portée ici, notifiée une fois écrite.
  if (isSet) await afterAuto($, value, merged, true)
  return isDurable && !isUnread
}

/**
 * Les sauvegardes, une à la fois et dans l'ordre : une sauvegarde partie avant la marque d'un envoi de
 * l'auto (lue avant elle) n'écrit plus le fichier après la sienne, ce qui l'en retirerait.
 */
let saveChain: Promise<unknown> = Promise.resolve()
const saveNow = ($: any, mark: EndMark | null = null, said: { isSaid: boolean } = { isSaid: false }): Promise<boolean> => {
  const next = saveChain.then(
    () => saveOnce($, mark, said),
    () => saveOnce($, mark, said),
  )
  saveChain = next.catch(() => undefined)
  return next
}

/**
 * Lit ce que les autres discussions ont enregistré, sans rien écrire dans le stockage (sauf une
 * sauvegarde programmée quand une trace de suppression y est tombée à la lecture) ; rejoué si
 * l'état a bougé entre la lecture et l'écriture. Faux quand le stockage ne se lit pas (l'auto s'éteint
 * alors ici ; la relecture avant un envoi de l'auto n'envoie rien), ou après cinq conflits de version de l'état du
 * mod. L'enveloppe booléenne de `pullState`.
 */
const pull = async ($: any): Promise<boolean> => (await pullState($)) === 'read'

/**
 * La relecture de `pull`, avec son issue : `read` (relu), `unread` (pas de board en mémoire, ou un fichier qui ne
 * s'est pas lu à un essai au moins) ou `conflict` (cinq conflits de version de l'état du mod, le fichier lu chaque
 * fois, rien d'écrit). Seule la tentative de reprise à la relance distingue le conflit, qui la fait réessayer.
 */
const pullState = async ($: any): Promise<'read' | 'unread' | 'conflict'> => {
  let sawUnread = false
  for (let attempt = 0; attempt < 5; attempt++) {
    const { value, version } = await $.state.get(BOARD_REF)
    if (!value) return 'unread'
    const { board: stored, isUnread, isTrimmed, form } = await readStored($, value.root)
    if (isUnread) sawUnread = true
    // Une trace de suppression tombée à la lecture : le fichier se réécrit sans elle, sinon une lecture
    // plus tardive, l'horloge rattrapant sa date, l'appliquerait.
    if (isTrimmed) scheduleSave($)
    // Rien de relu et une lecture ratée : l'auto s'éteint quand même ici, comme à la sauvegarde.
    if (!stored && !isUnread) return 'read'
    // Relu d'un stockage de secours, peut-être périmé, quand le fichier ne se lit pas : l'auto s'éteint.
    const now = await $.clock.now()
    const fused = stored ? mergeBoards(clampFuture(value, now), stored, await ownTracesFor($, value)) : value
    const merged = isUnread ? (stopAutoUnread(fused, now, await hereId($), unreadCause('poll', form)) ?? fused) : fused
    // Le siège du COO tenu ici manque au fichier (une écriture croisée l'a recouvert d'une prise plus
    // ancienne) : il s'y réécrit tout de suite, sinon l'ancien titulaire se croirait encore au siège.
    if (!isUnread && stored && merged.cooHere !== undefined && seatState(merged.coo, await hereId($), now) === 'mine' && isSeatBehind(stored.coo, merged.coo)) await saveNow($)
    if (JSON.stringify(merged) === JSON.stringify(value)) return isUnread ? 'unread' : 'read'
    if ((await $.state.set(BOARD_REF, merged, { ifVersion: version })).isSet) {
      await afterAuto($, value, merged, true)
      return isUnread ? 'unread' : 'read'
    }
  }
  return sawUnread ? 'unread' : 'conflict'
}
const scheduleSave = ($: any) => {
  saveTimer?.cancel()
  saveTimer = $.clock.after(600, () => void saveNow($))
}

/** Applique une transition pure au board, avec une écriture conditionnelle (rejouée si l'état a bougé). */
export async function commit($: any, change: (board: Board) => Outcome): Promise<Effects | null> {
  if (!(await ensureBoard($))) return null
  for (let attempt = 0; attempt < 5; attempt++) {
    const { value, version } = await $.state.get(BOARD_REF)
    if (!value) return null
    const out = change(value)
    if (!out) return null
    const written = await $.state.set(BOARD_REF, out.board, { ifVersion: version })
    if (written.isSet) {
      await afterChange($, out.fx, out.board)
      // Avant `afterAuto` : un arrêt de l'auto dans ce même changement oublie aussi ces traces.
      await quietly(() => recordOwnTraces($, value, out.board))
      await afterAuto($, value, out.board)
      await quietly(() => wakeWaiting($, value, out.board))
      return out.fx
    }
  }
  return null
}

// ─── Siège du COO ─────────────────────────────────────────────────────────
//
// Une discussion devient le COO du projet par `/flow-board:coo` (ou « ◆ COO » au bandeau d'accueil) :
// elle prend le siège, un champ du fichier des missions (`hooks/seat.ts`). Chaque écriture du siège
// relit d'abord le fichier : une discussion qui l'a perdu n'écrit plus rien comme COO.


/**
 * Écrit le siège du COO, relu juste avant dans le fichier des missions, jamais depuis la mémoire :
 * rien quand le fichier ne se lit pas (`unread`), ni quand le siège n'est plus à cette discussion
 * (rafraîchissement) ou qu'une autre le tient (prise sans « Reprendre ici »). Rend l'état
 * du siège vu d'ici après l'écriture.
 */
export const writeSeat = async ($: any, kind: SeatWrite): Promise<{ isWritten: boolean; state: 'mine' | 'other' | 'free' | 'unread' }> => {
  const board = await ensureBoard($)
  if (!board) return { isWritten: false, state: 'unread' }
  const { board: stored, isUnread } = await readStored($, board.root)
  if (isUnread) return { isWritten: false, state: 'unread' }
  const now = await $.clock.now()
  const here = await hereId($)
  const local: Board | null = await read($, boardAtom)
  const current = mergeSeat(local?.coo, stored?.coo)
  const state = seatState(current, here, now)
  // `own` : la reprise d'un siège libéré au nom d'ici par une version d'avant, revérifiée sur le siège relu à l'instant
  // (jamais un siège libre libéré au nom d'une autre discussion). Un siège déjà ici, muet plus de 10 minutes ou dont
  // l'arrêt de la nuit reste dû (`nightHold`), ne se rafraîchit que par la veille, une fois la nuit arrêtée.
  // `renew` : une prise neuve au même id (nouvelle date de prise), quand l'arrêt de la nuit n'a pas pu s'écrire à la fin de
  // la discussion : la surveillance, allumée sous l'ancienne prise, ne vaut alors plus nulle part (`seat-retaken`).
  const isShowHeld = kind !== 'refresh' && (isSeatGap(current, now) || nightHold)
  const next =
    kind === 'renew'
      ? state === 'mine'
        ? takeSeat(here, now)
        : null
      : kind === 'refresh' || state === 'mine'
      ? isShowHeld
        ? (soundSeat(current) ?? null)
        : refreshSeat(current, here, now)
      : kind === 'own'
        ? isOwnReleasedSeat(current, here)
          ? takeSeat(here, now)
          : null
        : kind === 'retake' || state === 'free'
          ? takeSeat(here, now)
          : null
  // Une prise refusée (siège tenu ailleurs) note quand même la demande d'ici : le bandeau propose « ↻ Reprendre ici ».
  if (!next) {
    if (kind === 'take') {
      await commit($, b => (b.cooHere === here ? null : { board: { ...b, cooHere: here }, fx: noFx() }))
      await keepCooHere($, here)
    }
    return { isWritten: false, state }
  }
  await commit($, b => ({ board: { ...b, coo: mergeSeat(mergeSeat(b.coo, current), next), cooHere: here }, fx: noFx() }))
  await keepCooHere($, here)
  const isSaved = await saveNow($)
  const after: Board | null = await read($, boardAtom)
  const seen = seatState(after?.coo, here, await $.clock.now())
  if (seen === 'mine') seatWasMine = true
  return { isWritten: isSaved, state: isSaved ? seen : 'unread' }
}

/** Le siège était à cette discussion à la dernière relecture : sa perte se dit une fois. */
let seatWasMine = false

/**
 * Toutes les 5 s, après la relecture du fichier (`isRead` : elle a réussi) : le titulaire se montre au
 * moins toutes les 5 minutes ; une discussion qui vient de perdre le siège le dit une fois et n'écrit plus
 * rien comme COO. Après un redémarrage, une discussion qui tient encore le siège (même id,
 * `--continue`) le retrouve : sa fin ne l'a pas libéré ; libéré à son nom par une version d'avant du mod, elle le
 * reprend (`retakeOwnSeat`). Le titulaire y relit aussi la feuille de route et la table des numéros courts, où il
 * attribue ce qui manque ; hors du siège, la table gardée en mémoire s'oublie.
 */
const watchSeat = async ($: any, isRead: boolean) => {
  await restoreCooHere($)
  if (isRead) await retakeOwnSeat($)
  if (isRead) await quietly(() => markNamedOnLoad($))
  const board: Board | null = await read($, boardAtom)
  if (!board || board.delegate) {
    numbersNow = null
    if (clearSeatReads()) $.ui.invalidate('ui.render')
    return
  }
  const now = await $.clock.now()
  const here = await hereId($)
  const state = seatState(board.coo, here, now)
  if (state === 'mine') {
    if (board.cooHere !== here) await commit($, b => ({ board: { ...b, cooHere: here }, fx: noFx() }))
    seatWasMine = true
    const seat = soundSeat(board.coo)
    // Muet plus de 10 minutes (plantage puis reprise, mise en veille) : sa surveillance de nuit ne reprend pas avec le siège rafraîchi.
    // Un arrêt qui n'a pas pu s'écrire laisse le siège sans rafraîchissement : il se réessaie, et le siège reste muet (toujours ici),
    // ce qui garde la surveillance refusée (`seat-stale` de `nightValidity`) plutôt que réanimée.
    const isGapHeld = (isRead && (await isNightStopDue($, here))) || (isRead && seat !== undefined && isSeatGap(seat, now) && !isNightStopDone(await stopNight($, 'gap').catch(() => 'failed' as const)))
    if (isRead && seat && !isGapHeld && now - seat.seenAt >= SEAT_REFRESH_MS) await writeSeat($, 'refresh')
    // La feuille de route relue toutes les 5 s par le titulaire (siège relu après son rafraîchissement) : une disparition paraît dans la vue.
    const fresh: Board | null = isRead ? await read($, boardAtom) : null
    if (fresh !== null && seatState(fresh.coo, here, await $.clock.now()) === 'mine' && !activeRun(fresh)) {
      const before = JSON.stringify(roadmapNowCache)
      roadmapNowCache = await readRoadmap($, fresh, true)
      // La table des numéros relue, et ce qui y manque attribué : à la même veille, par le seul titulaire.
      const numbersBefore = JSON.stringify(numbersNow)
      await quietly(() => attributeNumbers($, fresh))
      // La date de fin des workers qui retiennent, relue au relais comme la nuit : la marque « à forcer » et ses minutes.
      const deadBefore = deadPrint
      await readDeadSince($, fresh)
      // Le signal de vie de chaque mission ouverte, relu à la même veille (la marque « discussion arrêtée »).
      const isLivenessChanged = await refreshLiveness($, claudeHome($), fresh, await $.clock.now())
      // Les registres de la liste des agents, relus à la même veille, sous les seuls noms du dossier (`coo-agents.ts`).
      const isAgentsChanged = await refreshCooAgents($, fresh).catch(() => false)
      if (JSON.stringify(roadmapNowCache) !== before || JSON.stringify(numbersNow) !== numbersBefore || deadPrint !== deadBefore || isLivenessChanged || isAgentsChanged) $.ui.invalidate('ui.render')
    } else if (clearSeatReads()) $.ui.invalidate('ui.render')
    return
  }
  numbersNow = null
  // Sans relecture, une date gardée vieillirait jusqu'à « à forcer » : le siège perdu ou le fichier illisible l'effacent.
  if (clearSeatReads()) $.ui.invalidate('ui.render')
  // Sans le siège, une confirmation de « Changer l'endroit » ou d'une case d'autonomie ne reste jamais en attente.
  whereAsk = false
  dropAutonomyAsk()
  closeRoles()
  closeDropAsk()
  dropAdviceAsk()
  // Une mission ouverte ici alors que le siège est ailleurs : la discussion ne demande plus le siège.
  if (board.cooHere !== undefined && activeRun(board)) await leaveCooHere($)
  if (!seatWasMine) return
  seatWasMine = false
  $.ui.toast(state === 'other' ? '◆ Le siège du COO n’est plus tenu par cette discussion : elle n’écrit plus rien comme COO (↻ Reprendre ici).' : '◆ Le siège du COO est libre : cette discussion n’écrit plus rien comme COO (↻ Reprendre ici).')
  $.ui.invalidate('ui.render')
}

let isRetakeArmed = false
/** Le tour de `/flow-board:coo` en cours d'entrée est envoyé par le mod (« ◆ COO », « ↻ Reprendre ici ») : sans tâche en tête du relevé. */
let isOpenedByMod = false

/**
 * Relancée sous son id, une discussion qui a demandé le siège le reprend quand une version d'avant du mod l'a
 * libéré à son nom à sa fin (`isOwnReleasedSeat`) : une prise neuve (`writeSeat`, qui relit le fichier et ne prend
 * jamais un siège tenu par une autre), dont la nouvelle date de prise laisse éteinte la surveillance de nuit d'avant.
 */
const retakeOwnSeat = async ($: any) => {
  const board: Board | null = await read($, boardAtom)
  if (!board || board.delegate || activeRun(board) || board.cooHere === undefined) return
  if (!isOwnReleasedSeat(board.coo, await hereId($))) return
  await writeSeat($, 'own')
}

/** La clé gardée par discussion d'un arrêt de sa surveillance de nuit qui n'a pas pu s'écrire à sa fin : refait à sa relance. */
const nightStopDueKey = (session: string): string => `coo-night-stop-due:${session}`

/** Les discussions dont l'arrêt de nuit dû à leur fin a déjà été relu, dans ce processus. */
const nightStopChecked = new Set<string>()

/**
 * L'arrêt de la surveillance de nuit que la fin de cette discussion n'a pas pu écrire reste dû : tant qu'il l'est, rien ne
 * rafraîchit le siège (ni la veille, ni une sauvegarde, ni un chargement de `/flow-board:coo`), et la vue comme le réveil
 * la tiennent pour éteinte ; la surveillance reste refusée par le silence du siège plutôt que réanimée.
 */
let nightHold = false

/** Un arrêt de la nuit fait : elle est éteinte (`stopped`), ou aucune surveillance d'ici n'était allumée (`none`). Illisible ou raté : dû. */
const isNightStopDone = (out: string): boolean => out === 'stopped' || out === 'none'

/**
 * Relancée sous son id, la discussion du COO relit l'arrêt de nuit dû à sa fin (`$.store`) et le refait avant tout
 * rafraîchissement de son siège : vrai tant qu'il reste dû, ou que la clé ne se relit pas.
 */
const isNightStopDue = async ($: any, here: string): Promise<boolean> => {
  if (!nightStopChecked.has(here)) {
    let due: unknown
    try {
      due = await $.store.get(nightStopDueKey(here))
    } catch {
      return true
    }
    nightStopChecked.add(here)
    if (due === true) nightHold = true
  }
  if (!nightHold) return false
  if (!isNightStopDone(await stopNight($, 'closed').catch(() => 'failed' as const))) return true
  nightHold = false
  await quietly(() => $.store.set(nightStopDueKey(here), false))
  return false
}


/** Après un redémarrage, une discussion qui avait demandé le siège le retrouve : elle saura dire qu'elle l'a perdu. */
const restoreCooHere = async ($: any) => {
  const board: Board | null = await read($, boardAtom)
  if (!board || board.delegate || board.cooHere !== undefined) return
  const here = await hereId($)
  if (cooHereChecked.has(here)) return
  cooHereChecked.add(here)
  let kept: unknown
  await quietly(async () => {
    kept = await $.store.get(cooHereKey(here))
  })
  if (kept === true) await commit($, b => (b.cooHere !== undefined ? null : { board: { ...b, cooHere: here }, fx: noFx() }))
}

/**
 * Cette discussion ne demande plus le siège (« Laisser », ou une mission ouverte ici alors qu'elle ne le
 * tient pas) : elle redevient une discussion ordinaire ; le siège, tenu ailleurs ou libre, n'est pas touché.
 */
const leaveCooHere = async ($: any) => {
  const board: Board | null = await read($, boardAtom)
  const here = await hereId($)
  if (!board || board.cooHere === undefined || seatState(board.coo, here, await $.clock.now()) === 'mine') return
  const asked = board.cooHere
  await commit($, b => (b.cooHere === undefined ? null : { board: (({ cooHere: _gone, ...rest }) => rest)(b) as Board, fx: noFx() }))
  for (const id of new Set([asked, here])) await quietly(() => $.store.set(cooHereKey(id), false))
  $.ui.invalidate('ui.render')
}

// ─── Feuille de route du COO ──────────────────────────────────────────────
//
// Le Claude du COO l'écrit ; le mod ne l'écrit jamais (il n'écrit dans aucun projet). Il la relit, garde
// chaque entrée vue avec sa dernière version (jamais effacée) et montre en alerte une entrée qui
// disparaît. Invariant : « La feuille de route ne perd jamais une entrée sans ta décision ; une
// disparition est montrée et se répare. » Ce qu'il en garde (où elle vit, les entrées vues) est dans un
// fichier du poste, partagé par l'app et le terminal ; à défaut (dossier de Claude inconnu), `$.store`.


/**
 * Relit ce qui est gardé : `unread` quand la lecture rate (rien ne s'écrit alors par-dessus) ; `broken`,
 * avec le texte relu, quand il ne se lit pas comme un état de ce projet (une écriture coupée, un fichier
 * vide, une retouche, une autre racine) : le titulaire le met de côté tel quel et repart d'un état neuf, qui
 * garde seulement l'endroit encore lisible en tête d'un texte coupé (`where`, `cutStateWhere`) ; `aside`,
 * quand une partie seulement est hors forme : les entrées en forme et le choix restent, et le texte
 * entier est mis de côté.
 */
const loadRoadmapState = async ($: any, root: string): Promise<(RoadmapState & { aside?: string }) | 'unread' | { broken: string; where?: 'repo' | 'poste' }> => {
  let raw: unknown
  let text = ''
  try {
    const path = roadmapStatePath($, root)
    if (path) {
      if (!(await $.fs.exists(path))) return { seen: {} }
      text = String(await $.fs.read(path))
      // Un fichier vide (vidé puis jamais réécrit) est une écriture coupée, pas un état jamais écrit : il part de côté.
      if (text === '') return { broken: '' }
    } else raw = await $.store.get(roadmapStoreKey(root))
  } catch {
    return 'unread'
  }
  if (text !== '') {
    try {
      raw = JSON.parse(text)
    } catch {
      // Coupé : l'endroit encore lisible en tête, exactement comme écrit, est gardé ; le texte part de côté quand même.
      const where = cutStateWhere(text, normRoot(root))
      return { broken: text, ...(where ? { where } : {}) }
    }
  }
  // Un fichier qui ne porte que « null » ne porte aucun état : une écriture coupée ou vidée, mise de côté comme un fichier vide.
  if (raw === null && text !== '') return { broken: text }
  if (raw === undefined || raw === null) return { seen: {} }
  const x = raw as { root?: unknown; where?: unknown; seen?: unknown; gleanedAt?: unknown; unmarkedAt?: unknown; titles?: unknown }
  const isOwn = typeof raw === 'object' && !Array.isArray(raw) && (x.root === undefined || (typeof x.root === 'string' && normRoot(x.root) === normRoot(root)))
  if (!isOwn) return { broken: text || JSON.stringify(raw) }
  const { seen, isWhole } = partialSeen(x.seen)
  // Un titre hors forme est écarté, comme une entrée vue hors forme : l'état entier se met de côté, les titres en forme restent.
  const titled = partialTitles(x.titles)
  const isWhereSound = x.where === undefined || x.where === 'repo' || x.where === 'poste'
  return {
    ...(x.where === 'repo' || x.where === 'poste' ? { where: x.where } : {}),
    seen,
    ...(typeof x.gleanedAt === 'number' && Number.isFinite(x.gleanedAt) && x.gleanedAt >= 0 ? { gleanedAt: x.gleanedAt } : {}),
    // Le repère de la demande unique : un nombre fini positif ; hors forme, il se lit absent (la demande revient) ; une date future se lit posée.
    ...(typeof x.unmarkedAt === 'number' && Number.isFinite(x.unmarkedAt) && x.unmarkedAt > 0 ? { unmarkedAt: x.unmarkedAt } : {}),
    ...(Object.keys(titled.titles).length > 0 ? { titles: titled.titles } : {}),
    ...(isWhole && isWhereSound && titled.isWhole ? {} : { aside: text || JSON.stringify(raw) }),
  }
}

/** Les écritures de ce qui est gardé, une à la fois et dans l'ordre : chacune relit la précédente. */
let roadmapSaveChain: Promise<unknown> = Promise.resolve()

/**
 * Écrit ce qui est gardé, relu juste avant : les entrées vues s'unissent (rien n'est jamais retiré), le
 * choix ne change que s'il est donné, les titres gardés passent à travers chaque écriture (un titre donné
 * remplace celui du même id). Un état hors forme est d'abord mis de côté, copié tel quel à côté
 * (jamais effacé), puis l'écriture repart d'un état neuf, avec l'endroit encore lisible en tête d'un texte coupé.
 */
const saveRoadmapState = ($: any, root: string, change: { seen?: RoadmapSeen; where?: 'repo' | 'poste'; gleanedAt?: number; unmarkedAt?: number; titles?: RoadmapTitles }): Promise<boolean> => {
  const run = async (): Promise<boolean> => {
    const loaded = await loadRoadmapState($, root)
    if (loaded === 'unread') return false
    const path = roadmapStatePath($, root)
    const kept = 'broken' in loaded ? loaded.broken : loaded.aside
    if (kept !== undefined) {
      const aside = path ? `${path}.illisible-${await $.clock.now()}` : null
      try {
        if (aside) await $.fs.write(aside, kept)
        else await $.store.set(`${roadmapStoreKey(root)}:illisible:${await $.clock.now()}`, kept)
      } catch {
        return false
      }
    }
    const now: RoadmapState = 'broken' in loaded ? { ...(loaded.where ? { where: loaded.where } : {}), seen: {} } : { ...(loaded.where ? { where: loaded.where } : {}), seen: loaded.seen, ...(loaded.gleanedAt !== undefined ? { gleanedAt: loaded.gleanedAt } : {}), ...(loaded.unmarkedAt !== undefined ? { unmarkedAt: loaded.unmarkedAt } : {}), ...(loaded.titles ? { titles: loaded.titles } : {}) }
    const where = change.where ?? now.where
    const titles = { ...(now.titles ?? {}), ...(change.titles ?? {}) }
    // Le relevé de l'existant et la demande unique, faits une fois : leur date se garde (la plus ancienne).
    const gleanedAt = now.gleanedAt ?? change.gleanedAt
    const unmarkedAt = now.unmarkedAt ?? change.unmarkedAt
    const next = { v: 1, root: normRoot(root), ...(where ? { where } : {}), seen: change.seen ? unionSeen(now.seen, change.seen) : now.seen, ...(gleanedAt !== undefined ? { gleanedAt } : {}), ...(unmarkedAt !== undefined ? { unmarkedAt } : {}), ...(Object.keys(titles).length > 0 ? { titles } : {}) }
    try {
      if (path) await $.fs.write(path, JSON.stringify(next))
      else await $.store.set(roadmapStoreKey(root), next)
      return true
    } catch {
      return false
    }
  }
  const next = roadmapSaveChain.then(run, run)
  roadmapSaveChain = next.catch(() => undefined)
  return next
}

// ─── Réglage « revue de sécurité » du projet ──────────────────────────────
//
// Gardé sur le poste, à part du fichier des missions (aucune fusion, reconstruction ni effacement de
// mission n'y touche), sous la racine du dépôt principal : un worker lit la même valeur que son manager.
// Seul le clic de la bascule l'écrit ; il se relit à chaque rendu et avant chaque décision, sans valeur gardée.
// Son dossier est celui du dossier personnel de la personne (`securityHome`), jamais celui de l'emplacement du
// mod ni `$.store` : toutes ses discussions sur ce poste lisent le même fichier, quel que soit le mod qui le lit
// (installé, chargé par `--plugin-dir` depuis un worktree, autre `CLAUDE_CONFIG_DIR`), et un réglage absent y
// vaut donc partout « désactivée » (le défaut) sans qu'une activation faite ailleurs passe inaperçue.


/** L'état du réglage pour une décision ou un dessin : `unread` vaut « activée ». */
const securityReviewNow = async ($: any): Promise<SecurityReview> => (await loadSecuritySetting($)).review

/** Le chemin de la feuille de route : sous `travail/` du projet si la personne l'a choisi, sinon sur ce poste. */
const roadmapPath = ($: any, root: string, where: CooRoadmap['where']): string | null => {
  if (where === 'repo') return root === '' ? null : `${root.replace(/[\\/]+$/, '')}/travail/feuille-de-route.md`
  const home = claudeHome($)
  return home ? `${home}/flow-board/coordination/${coordinationName(root)}.feuille-de-route.md` : null
}

/** La feuille de route relue à l'instant, et ses disparitions face aux entrées déjà vues. */
let roadmapNowCache: CooRoadmap | null = null
/** La date de fin du worker de chaque groupe qui retient, relue à la veille du siège (`readDeadSince`), jamais à un dessin. */
let deadSinceNow: (mission: string, group: string) => number | undefined = () => undefined
/** Ce que la vue en montre (les minutes écoulées de chaque retenue datée) : un changement redessine. */
let deadPrint = ''
/**
 * Relit les dates de fin des workers qui retiennent, par la lecture de la nuit (`deadSinceOf`), pour toutes les missions
 * attendues, en mode strict (un fichier de relais qui ne se lit pas : aucune date pour sa mission) ; une lecture ratée les efface.
 */
const readDeadSince = async ($: any, board: Board) => {
  try {
    const views = nightViewsOf(board, { waveDue: () => [], forces: id => forcesFor(coordLive, id), plans: id => planWaitsOf(coordLive, id) })
    // Chaque mission attendue, ouverte ou non : le relevé porte la date de chaque retenue ; la marque exige « ouverte nulle part ».
    const dead = await deadSinceOf($, board, views.flatMap(v => v.holds.map(h => h.mission)), true)
    const now = await $.clock.now()
    deadSinceNow = dead
    deadPrint = JSON.stringify(views.flatMap(v => v.holds.map(h => dead(h.mission, h.group))).map(at => (at === undefined ? null : Math.floor((now - at) / 60_000))))
  } catch {
    clearDeadSince()
  }
}

/** Efface les dates de fin et les verdicts du signal de vie gardés pour la vue ; vrai quand il y en avait. */
const clearSeatReads = (): boolean => {
  const hadDead = clearDeadSince()
  const hadAgents = clearCooAgents()
  return clearLiveness() || hadDead || hadAgents
}

/** Efface les dates gardées ; vrai quand il y en avait. */
const clearDeadSince = (): boolean => {
  const had = deadPrint !== ''
  deadSinceNow = () => undefined
  deadPrint = ''
  return had
}

/**
 * Relit la feuille de route : lecture, comparaison avec les entrées vues, et ajout de celles-ci, seulement
 * depuis une lecture bien formée et par le titulaire du siège (`isMine`, relu par l'appelant juste avant).
 * Une lecture ratée (le fichier, ou ce qui est gardé) ne montre rien et n'écrit rien ; un état gardé hors
 * forme est mis de côté par le titulaire, et la surveillance repart.
 */
const readRoadmap = async ($: any, board: Board, isMine: boolean): Promise<CooRoadmap> => {
  const roadmap = await readRoadmapFile($, board, isMine)
  // Relues après la mise de côté qu'a pu faire cette lecture : la copie neuve se signale tout de suite.
  const asides = await roadmapAsides($, board.root)
  return asides.length > 0 ? { ...roadmap, asides } : roadmap
}

const readRoadmapFile = async ($: any, board: Board, isMine: boolean): Promise<CooRoadmap> => {
  let loaded = await loadRoadmapState($, board.root)
  if (loaded !== 'unread' && ('broken' in loaded || loaded.aside !== undefined) && isMine && (await saveRoadmapState($, board.root, {}))) loaded = await loadRoadmapState($, board.root)
  if (loaded === 'unread' || 'broken' in loaded) return { where: 'unasked', path: '', read: 'unread', gone: [] }
  const state = loaded
  const where: CooRoadmap['where'] = state.where ?? 'unasked'
  const path = roadmapPath($, board.root, where)
  // Nulle part où la garder sur ce poste (dossier de Claude inconnu) : la question de l'endroit reste posée.
  if (path === null) return { where, path: '', read: null, gone: [] }
  const isThere = await fileExists($, path)
  if (isThere === null) return { where, path, read: 'unread', gone: [] }
  let read: Roadmap | null = null
  if (isThere) {
    try {
      read = parseRoadmap(String(await $.fs.read(path)))
    } catch {
      return { where, path, read: 'unread', gone: [] }
    }
  }
  // L'autre endroit a un fichier : l'ancien après un changement choisi (à recopier si le nouveau manque),
  // ou, sans choix ici, une feuille de route déjà commitée dans le projet (choisie sur un autre poste).
  const other = roadmapPath($, board.root, where === 'repo' ? 'poste' : 'repo')
  const isOtherThere = other !== null && other !== path && (await fileExists($, other)) === true
  const previous = isOtherThere && read === null && where !== 'unasked' ? other : undefined
  const committed = isOtherThere && where === 'unasked' && other === roadmapPath($, board.root, 'repo') ? other : undefined
  // Gardée sur le poste alors qu'un fichier existe dans travail/ du projet (un retour du dépôt, ou un fichier commité
  // depuis un autre poste) : la page « Réglages » le dit.
  const isRepoLeft = isOtherThere && where === 'poste'
  const watched = watchRoadmap(state.seen, read ?? { ok: true, entries: [] }, await $.clock.now())
  if (isMine && read !== null && read.ok && JSON.stringify(watched.seen) !== JSON.stringify(state.seen)) await saveRoadmapState($, board.root, { seen: watched.seen })
  const known = read !== null && !read.ok ? Object.entries(state.seen).map(([id, v]) => ({ id, line: v.line, section: v.section, seenAt: v.seenAt })) : undefined
  return { where, path, read, gone: watched.gone, ...(watched.goneTexts.length > 0 ? { goneTexts: watched.goneTexts } : {}), ...(known ? { known } : {}), ...(previous ? { previous } : {}), ...(committed ? { committed } : {}), ...(isRepoLeft ? { isRepoLeft } : {}), ...(state.titles ? { titles: state.titles } : {}) }
}

/** La garde du siège d'un clic de réglage, relue à l'instant : null quand cette discussion le tient, sinon le toast du refus. */
const seatRefusal = async ($: any): Promise<string | null> => {
  const isRead = await pull($)
  const board: Board | null = await read($, boardAtom)
  return isRead && board && seatState(board.coo, await hereId($), await $.clock.now()) === 'mine' ? null : `◆ ${isRead ? 'Cette discussion ne tient plus le siège du COO : rien n’est fait.' : SEAT_UNREAD}`
}

/**
 * Un geste de la vue Coordination, par le seul titulaire du siège, relu juste avant ; seulement quand Claude est au repos.
 * Les trois clics de la question « Écarter cette piste ? » passent d'abord à `pisteDropClick` ; tout autre clic la referme.
 */
const cooDo = async ($: any, d: CooDo) => {
  // La question « Écarter cette piste ? » : ses trois clics passent par son module ; tout autre clic la referme, même refusé ensuite.
  if (isDropClick(d.kind))
    return pisteDropClick($, d as Extract<CooDo, { kind: typeof d.kind }>, {
      isTurnOpen: () => isTurnOpen,
      seatRefusal: () => seatRefusal($),
      mayWrite: async () => (await seatForWrite($)).ok,
      shownPistes: () => cooWaitlistOf()?.pistes,
      writeList: click => applyWaitlist($, click),
      // La preuve de l'écriture relit la liste sans exiger le siège : perdu juste après l'écriture, il ne la fait pas dire ratée.
      rereadList: async () => {
        const board = await ensureBoard($)
        const got = board ? await readWaitlist($, board.root) : null
        return got?.state === 'read' ? got.list : null
      },
      ticks: pistesTicks,
    })
  // Redessinée tout de suite : un clic refusé ensuite (tour, siège) ne redessine pas.
  const wasAsking = dropAskOf() !== null
  closeDropAsk()
  if (wasAsking) $.ui.invalidate('ui.render')
  const refusal = () => seatRefusal($)
  const mayWrite = async () => (await seatForWrite($)).ok
  // Les cases d'autonomie : décocher vaut pendant un tour, cocher non ; un clic qui ouvre ou écrit relit le siège (autonomy-store.ts).
  if (d.kind === 'autonomy-ask' || d.kind === 'autonomy-confirm' || d.kind === 'autonomy-off' || d.kind === 'autonomy-cancel') return autonomyClick($, d, () => isTurnOpen, refusal, mayWrite)
  // Le mode par défaut et les rôles : un clic vaut pendant un tour ; le siège se relit au clic et à l'écriture.
  if (d.kind === 'roles') return rolesClick($, d.do, refusal, mayWrite)
  if (d.kind === 'default-mode-auto' || d.kind === 'default-mode-manual') return defaultModeClick($, d.kind === 'default-mode-auto' ? 'auto' : 'manual', refusal, mayWrite)
  // La case « Livrer sans dépôt distant » : de même (no-remote-store.ts).
  if (d.kind === 'no-remote-on' || d.kind === 'no-remote-off') {
    await noRemoteClick($, d.kind === 'no-remote-on', refusal, mayWrite)
    // Ce que la case change au rangement dû se voit tout de suite, sur une relecture qui n'écrit rien ; ratée, l'affichage reste.
    const got = await freshNow($, postponedNow()).catch(() => null)
    if (got === null || got === 'unread' || got.tidy === null) return
    noteTidyUp(got.tidy, await $.clock.now())
    return $.ui.invalidate('ui.render')
  }
  // La bascule de la revue de sécurité n'écrit que son réglage : ni tour fermé ni siège requis.
  if (d.kind === 'security') {
    await securityToggle($, d.to)
    return
  }
  // « Arrêter » la surveillance de nuit ne fait qu'éteindre : il vaut aussi pendant un tour, et le siège se relit dans l'arrêt.
  if (d.kind === 'night-stop') {
    $.ui.toast(NIGHT_STOP_TOAST[await stopNight($, 'button')])
    $.ui.invalidate('ui.render')
    return
  }
  // « ✕ Finir sans ranger » vaut aussi pendant un tour : le rangement se désarme aussitôt, la livraison finit à la fin du tour.
  if (d.kind === 'deliver-finish') {
    $.ui.toast(await finishTidy($))
    $.ui.invalidate('ui.render')
    return
  }
  if (isTurnOpen) {
    $.ui.toast('◆ Claude travaille : reclique quand il a fini son tour.')
    return
  }
  // Le board relu pour le siège est celui des gestes qui suivent.
  const isRead = await pull($)
  const board: Board | null = await read($, boardAtom)
  if (!isRead || !board || seatState(board.coo, await hereId($), await $.clock.now()) !== 'mine') {
    $.ui.toast(`◆ ${isRead ? 'Cette discussion ne tient plus le siège du COO : rien n’est fait.' : SEAT_UNREAD}`)
    return
  }
  if (d.kind === 'force') {
    const out = await requestForce($, d)
    $.ui.toast(out)
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'wave') {
    $.ui.toast(await launchWave($, d.key))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'gesture') {
    $.ui.toast(await requestGesture($, d))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'cut-auto') {
    $.ui.toast(await requestCutClick($, d.mission))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'night-ask') {
    // Le premier clic (ou « Annuler ») : rien ne s'écrit, la vue montre « Confirmer » et « Annuler », ou les retire.
    nightAsk = !nightAsk
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'night-confirm') {
    // Le second clic ne vaut qu'après le premier.
    const asked = nightAsk
    nightAsk = false
    if (asked) $.ui.toast(nightClickToast(await startNight($, 'click')))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'where-ask' || d.kind === 'where-cancel') {
    // Le premier clic, ou « Annuler » : rien ne s'écrit, la page montre « Confirmer » et « Annuler », ou les retire (deux
    // gestes distincts : un double clic ou un dessin périmé ne retourne jamais l'état).
    whereAsk = d.kind === 'where-ask'
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'auto-ask') {
    // Le premier clic (ou « Annuler ») : rien ne s'écrit, la ligne montre « Confirmer » et « Annuler », ou les retire.
    cooAutoAsk = cooAutoAsk === d.mission ? null : d.mission
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'auto-confirm') {
    // Le second clic ne vaut que pour la mission dont le premier a montré « Confirmer ».
    const asked = cooAutoAsk
    cooAutoAsk = null
    if (asked === d.mission) $.ui.toast(await requestAutoOn($, d.mission))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'answer-fill') {
    const run = board.runs.find(r => r.id === d.mission)
    const title = neutralInPrompt(clip(run?.title ?? '', 60))
    // L'empreinte du texte affiché et l'id de la mission voyagent avec la réponse : le Claude du COO les renvoie tels quels.
    await fillRequest($, `Réponse à la question ${asciiJson(d.question)} de la mission « ${title} » (id ${asciiJson(d.mission)}, texte lu ${isPrint(d.print) ? d.print : 'inconnu'}) : `, '◆ Écris ta réponse, puis Entrée : le COO l’écrira dans le DECISIONS.md de la mission.', '◆ Écris ta réponse au COO : il l’écrira dans le DECISIONS.md de la mission.')
    return
  }
  if (d.kind === 'deliver' || d.kind === 'deliver-step' || d.kind === 'deliver-drop') {
    const out = d.kind === 'deliver' ? await requestDelivery($, d.key) : d.kind === 'deliver-drop' ? await dropDelivery($) : await deliveryGesture($, d.gesture)
    // Une étape à lancer : l'envoi part une fois le verrou rendu, sans que le clic l'attende ; il dit lui-même son issue.
    if (typeof out !== 'string') sendStep($, out)
    else if (out !== '') $.ui.toast(out)
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'report-read') {
    toggleReport(d.mission, d.print)
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'report-validate') {
    $.ui.toast(await requestValidate($, d.mission, d.print))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'report-redo') {
    const run = board.runs.find(r => r.id === d.mission)
    await fillRequest($, reportRedoFill(d.mission, run?.title ?? ''), '◆ Dis ce qui ne va pas dans le rapport, puis Entrée : le COO l’écrira dans le DECISIONS.md de la mission.', '◆ Écris au COO ce qui ne va pas dans le rapport : il l’écrira dans le DECISIONS.md de la mission.')
    return
  }
  if (d.kind === 'plan-validate') {
    $.ui.toast(await validatePlan($, d.key))
    $.ui.invalidate('ui.render')
    return
  }
  // La liste des cartes illisible : un clic sur une carte ou un découpage ne fait rien, et le dit (C3, C8).
  if ((d.kind === 'launch' || d.kind === 'card-start' || d.kind === 'card-remove' || d.kind === 'pistes-cut' || d.kind === 'propose') && !(await cardsOrNull($))) return void $.ui.toast('◆ Rien n’est fait : la liste des cartes ne se lit pas.')
  if (d.kind === 'propose') return void $.ui.toast(await sendSeatedAsk($, 'propose', PROPOSE_ASK, PROPOSE_SENT))
  if (d.kind === 'pistes-advice') return void $.ui.toast(await sendAdviceAsk($))
  if (d.kind === 'launch') {
    $.ui.toast(await launchCard($, d.card, d.mode, d.at))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'card-start') {
    $.ui.toast(await changeCardStart($, d.card, d.start))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'card-remove') {
    const card = (await cardsHere($)).find(c => c.id === d.card)
    $.ui.toast(card && isPistesCard(card) ? await removePistesCard($, d.card) : card && isOrdinaryCard(card) ? await removeLaunchCard($, d.card, d.at) : await removeRetroCard($, d.card))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'piste-tick') {
    // Seulement une piste « pas encore validée » de la liste relue : la case d'une autre ne se coche pas.
    const piste = cooWaitlistOf()?.pistes.find(p => p.id === d.piste)
    // Cochée sous le texte montré, elle se décoche ; une coche d'un texte changé depuis (montrée vide) se refait sur le texte montré.
    if (piste && pistesTicks.get(d.piste) === piste.history.length) pistesTicks.delete(d.piste)
    else if (piste?.state === 'pending') pistesTicks.set(d.piste, piste.history.length)
    else pistesTicks.delete(d.piste)
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'pistes-tick-all') {
    // Comme un clic sur chaque case vide montrée, sans rien décocher : seulement une piste « pas encore validée » de la liste relue.
    for (const id of d.pistes) {
      const piste = cooWaitlistOf()?.pistes.find(p => p.id === id)
      if (piste?.state === 'pending') pistesTicks.set(id, piste.history.length)
    }
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'pistes-cut') {
    $.ui.toast(await cutPistes($, d.print))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'plugin-pistes') {
    const said = await sendPluginPistes($, board.root)
    if (said !== null) $.ui.toast(said)
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'pistes-where') {
    $.ui.toast(await chooseWaitlistWhere($, d.where))
    // Relue tout de suite à son nouvel endroit : la vue et le relevé suivent le choix.
    await quietly(() => applyWaitlist($))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'archive') {
    $.ui.toast(await archiveDelivered($, d.ids, d.print))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'retro-tick' || d.kind === 'retro-tick-all') {
    const p = cooRetroPicksOf(board).find(x => x.retro === d.retro)
    const ticks = new Set(retroTicks.get(d.retro) ?? [])
    if (d.kind === 'retro-tick-all') for (const i of p?.items ?? []) ticks.add(i.id)
    else if (ticks.has(d.item)) ticks.delete(d.item)
    else if (p?.items.some(i => i.id === d.item)) ticks.add(d.item)
    retroTicks.set(d.retro, ticks)
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'retro-pick') {
    $.ui.toast(await recordPick($, d.retro, d.print))
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'coord-fresh') {
    const out = await writeCoordination($, () => [], true)
    $.ui.toast(out === 'ok' ? '◆ Fichier de coordination neuf : la copie de l’ancien reste à côté.' : out === 'none' ? '◆ Le fichier de coordination se lit de nouveau : rien n’est changé.' : `◆ Rien n’est fait : ${coordWriteWhy(out)}`)
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'numbers-fresh') {
    const out = await freshNumbers($)
    $.ui.toast(out === 'ok' ? '◆ Table des numéros neuve : la copie de l’ancienne reste à côté ; des missions peuvent avoir changé de numéro.' : out === 'none' ? '◆ La table des numéros n’est plus hors forme : rien n’est changé.' : out === 'not-seat' ? '◆ Cette discussion ne tient plus le siège du COO : rien n’est fait.' : out === 'board-unread' ? `◆ ${SEAT_UNREAD}` : '◆ Rien n’est fait : la copie de l’ancienne table ou la table neuve n’a pas pu s’écrire, réessaie.')
    $.ui.invalidate('ui.render')
    return
  }
  if (d.kind === 'where' || d.kind === 'where-confirm') {
    // Le premier choix (page « Vue d'ensemble ») reste à un clic, et seulement lui ; un changement ne vaut qu'au second clic,
    // « Confirmer » après « Changer l'endroit », et vers l'autre endroit. Une lecture ou une écriture ratée laisse la
    // confirmation en attente ; elle ne se consomme qu'au changement fait ou refusé. Un seul choix à la fois : deux clics
    // en vol décidaient tous deux sur le même état d'avant.
    if (whereBusy) {
      $.ui.toast('◆ Un choix d’endroit est déjà en cours : rien de plus n’est changé.')
      return
    }
    whereBusy = true
    try {
      await placeChoice($, board, d)
    } finally {
      whereBusy = false
    }
    return
  }
  const text = roadmapAsk(d, roadmapNowCache)
  if (text === null) {
    $.ui.toast('◆ Rien à demander : relis la vue.')
    return
  }
  submitCooAsk($, text)
}

/**
 * Une demande au COO gardée contre un second clic (`coo-asks.ts`) : le siège et la garde du tour se relisent juste avant
 * l'envoi, les lectures d'avant (celles de `cooDo`, de `launchCard`) ayant pu durer. Rend le message à montrer.
 */
const sendSeatedAsk = async ($: any, key: string, text: string, sent: string): Promise<string> => {
  const isRead = await pull($)
  const fresh: Board | null = isRead ? await read($, boardAtom) : null
  const here = await hereId($)
  const now = await $.clock.now()
  if (!fresh || seatState(fresh.coo, here, now) !== 'mine') return `◆ ${isRead ? 'Cette discussion ne tient plus le siège du COO : rien n’est fait.' : SEAT_UNREAD}`
  return sendMarkedAsk($, key, text, sent, () => isTurnOpen, now)
}

/** Le choix d'endroit de la feuille de route, un seul à la fois (`whereBusy`) : sa garde, son écriture, la demande de recopie. */
const placeChoice = async ($: any, board: Board, d: { kind: 'where' | 'where-confirm'; where: 'repo' | 'poste' }) => {
  const isAsked = whereAsk
  const before = await readRoadmap($, board, true)
  if (before.read === 'unread') {
    $.ui.toast('◆ La feuille de route ne se lit pas : rien n’est changé, réessaie.')
    $.ui.invalidate('ui.render')
    return
  }
  const refusal = wherePlaceRefusal(d.kind, isAsked, before.where, d.where)
  if (refusal !== null) {
    // Un premier choix périmé refusé ne retire pas une confirmation en attente qu'il ne visait pas.
    if (d.kind === 'where-confirm') whereAsk = false
    $.ui.toast(refusal === 'same' ? '◆ Rien n’est changé : la feuille de route est déjà à cet endroit ; relis la page.' : '◆ Rien n’est changé : l’endroit se change depuis la page « Réglages », par « Changer l’endroit » puis « Confirmer ».')
    $.ui.invalidate('ui.render')
    return
  }
  // Une écriture qui lève a pu écrire sa tête : l'état relu (sans rien écrire ni mettre de côté ici) dit ce qui a changé.
  if (!(await saveRoadmapState($, board.root, { where: d.where }))) {
    const again = await loadRoadmapState($, board.root)
    const outcome = failedPlaceWrite(again === 'unread' ? 'unread' : again.where, d.where, before.where)
    if (outcome !== 'changed') {
      $.ui.toast(outcome === 'lost' ? '◆ L’écriture a été coupée et l’endroit choisi s’est perdu : choisis-le de nouveau.' : '◆ La feuille de route ne se lit pas : rien n’est changé, réessaie.')
      $.ui.invalidate('ui.render')
      return
    }
  }
  whereAsk = false
  roadmapNowCache = await readRoadmap($, board, true)
  // Revenue sur le poste après le dépôt, elle a été commitée : le message ne dit plus « jamais commitée ».
  $.ui.toast(d.where === 'repo' ? '◆ Feuille de route : elle vivra sous travail/ de ce projet.' : before.where === 'repo' ? '◆ Feuille de route : gardée sur ce poste ; le fichier de travail/ et son historique git restent.' : '◆ Feuille de route : gardée sur ce poste, jamais commitée.')
  $.ui.invalidate('ui.render')
  // L'ancien fichier existe : le Claude du COO le recopie, ou l'unit au nouveau qui existe déjà (l'ancien reste). L'endroit
  // est déjà changé : une demande qui n'entre pas ne se reclique pas (un clic de plus ramènerait l'endroit d'avant).
  if (before.read !== null && before.path !== '' && roadmapNowCache.path !== '' && before.path !== roadmapNowCache.path) {
    submitCooAsk($, roadmapMoveAsk(before.path, roadmapNowCache.path, roadmapNowCache.read !== null, d.where), '◆ L’endroit est changé, mais la demande de recopie n’est pas partie : ne reclique pas, demande au COO dans le chat de recopier la feuille de route à son nouvel endroit.')
  }
}

/** Le texte que reçoit Claude au chargement de `/flow-board:coo`, après la prise (ou le refus) du siège. */
const cooOpening = async ($: any): Promise<string> => {
  const isModTurn = isOpenedByMod
  isOpenedByMod = false
  const board = await ensureBoard($)
  if (!board) return 'COO seat: the dashboard is unavailable, nothing was taken. Tell the user to try again.'
  if (board.delegate) return 'This discussion is a worker of a mission: it cannot be the COO, nothing was taken. Tell the user to open the COO in another discussion.'
  const run = activeRun(board)
  if (run) return `This discussion carries the mission ${neutralInPrompt(run.title)}: the COO never carries a mission, nothing was taken. Tell the user to open the COO in a discussion without a mission (« ◆ COO » in its band), or to set this mission aside first (/flow pause).`
  // La racine de la session, pas celle du board : une discussion qui garde dans un worktree le fichier du dépôt principal n'y est pas à sa racine.
  if (await isOutsideProjectRoot($, (await sessionRoot($)) || board.root)) return 'This discussion does not run at the root of the main working tree of the project (a worktree, or a subfolder): the COO opens there only, so that the project has one seat. Nothing was taken. Tell the user to open it there.'
  const isRetake = isRetakeArmed
  isRetakeArmed = false
  const out = await writeSeat($, isRetake ? 'retake' : 'take')
  if (out.state === 'unread') return `COO seat: ${SEAT_UNREAD} Tell the user so, in these words, and act as COO only once the seat is taken.`
  if (out.state === 'other') return 'COO seat: held by another discussion of this project, nothing was taken. Do not act as COO here. Tell the user that « ↻ Reprendre ici » in the band takes the seat (the other discussion then stops writing as COO).'
  if (out.state !== 'mine') return 'COO seat: it could not be taken (the dashboard changed meanwhile). Do not act as COO here; tell the user to run /flow-board:coo again.'
  // Une prise d'une autre discussion presque en même temps : relue deux fois un peu après (le temps que
  // l'autre relise et réécrive sa prise), la plus récente l'emporte.
  let isRead = true
  for (let round = 0; round < 2; round++) {
    await $.clock.sleep(SEAT_SETTLE_MS)
    isRead = (await pull($)) && isRead
  }
  const settled: Board | null = await read($, boardAtom)
  if (!isRead) return 'COO seat: written, but the missions file could not be read again to confirm it. Do not act as COO yet: the seat line of the next message says whether this discussion holds it.'
  if (seatState(settled?.coo, await hereId($), await $.clock.now()) !== 'mine') return 'COO seat: another discussion took it at the same moment and holds it now. Do not act as COO here. Tell the user that « ↻ Reprendre ici » in the band takes it.'
  return `COO seat: held by this discussion. You are now the COO of this project.\n\n${await cooStatementFor($, settled!, false, isModTurn && 'opening')}`
}

// ─── Fichier de coordination ──────────────────────────────────────────────
//
// Le canal du COO vers les managers (`hooks/coordination.ts`) : un fichier du poste par projet, écrit
// par le seul titulaire du siège, relu juste avant chaque écriture ; le mod de chaque manager le relit
// toutes les 5 s et applique lui-même ce qui vise sa mission, une fois (ids notés dans `$.store`).
// Une entrée part avec sa mission : sa trace d'effacement (`run:<id>`, posée par « Supprimer ») ou sa
// pierre tombale, la mission absente du fichier des missions bien relu.


/** Les missions effacées, vues à l'instant : leur trace (`run:<id>`) ou leur pierre tombale. */
const erasedRunsOf = async ($: any, boards: readonly (Board | null | undefined)[]): Promise<Set<string>> => {
  const out = new Set<string>()
  await quietly(async () => {
    for (const t of await readTraces($)) if (t.id.startsWith('run:')) out.add(t.id.slice(4))
  })
  for (const b of boards) for (const t of b?.deleted ?? []) out.add(t.id)
  return out
}

/**
 * Le siège relu pour l'écrivain des pistes pour mathis-plugins (`applyPluginPistes`) : l'auteur d'une opération est
 * prouvé quand sa boîte à part est celle de la discussion qui porte la rétro qui la signe (son `owner` ou son `bornIn`),
 * d'après les deux copies du fichier des missions ; une rétro effacée et absente des deux ne reviendra pas.
 */
const pluginSeatOf = async ($: any): Promise<PluginSeat> => {
  const seat = await seatForWrite($)
  if (!seat.ok) return { ok: false }
  const runs = [...seat.local.runs, ...(seat.stored?.runs ?? [])]
  const erased = await erasedRunsOf($, [seat.local, seat.stored])
  return { ok: true, isAuthorOf: (by, session) => runs.some(r => r.id === by && isRetroRun(r) && (r.owner === session || r.bornIn === session)), isGone: by => erased.has(by) && !runs.some(r => r.id === by) }
}

/** L'écrivain des pistes pour mathis-plugins de ce projet, avec le siège relu à chaque appel. */
const applyPluginPistesHere = ($: any, root: string, click?: (file: PluginPistesFile, now: number) => PluginPistesFile) => applyPluginPistes($, root, () => pluginSeatOf($), click)

/** Au plus autant de refus et d'opérations retenues des pistes pour mathis-plugins dits au relevé du COO, les derniers. */
const PLUGIN_REFUSED_LINES = 5

/** Ce que l'écrivain des pistes pour mathis-plugins a lu à sa dernière application, pour le relevé et la vue (rien relu ici). */
const cooPluginPistesOf = (): CooPluginPistes | undefined => {
  const seen = pluginPistesNow
  if (!seen || seen.state === 'nohome') return undefined
  const boxes = seen.boxesUnread.length > 0 ? { boxesUnread: seen.boxesUnread.length } : {}
  if (seen.state === 'unread')
    return { state: 'unread', ...(seen.lost ? { cause: 'lost' as const } : seen.traceUnread ? { cause: 'trace' as const, trace: seen.traceUnread } : {}), ...(seen.aside ? { aside: seen.aside } : {}), ...boxes }
  if (!seen.file) return { state: 'read', pending: 0, ...boxes }
  const pending = pendingPluginPistes(seen.file)
  const tooLong = pending.length > 0 ? pluginPromptBatch(pending, pluginProjectName(seen.file.root)).held.length : 0
  const refusal = (r: PluginRefusal) => ({ piste: r.piste, by: r.by, why: r.why })
  return {
    state: 'read',
    pending: pending.length,
    ...(tooLong > 0 ? { tooLong } : {}),
    ...(seen.file.held.length > 0 ? { held: seen.file.held.slice(-PLUGIN_REFUSED_LINES).map(refusal) } : {}),
    ...(seen.file.refused.length > 0 ? { refused: seen.file.refused.slice(-PLUGIN_REFUSED_LINES).map(refusal) } : {}),
    ...boxes,
  }
}

/**
 * La consigne fixe qui précède le prompt des pistes pour mathis-plugins, au clic comme dans la réponse de l'outil ; le
 * prompt la suit dans son bloc de code, clôturé par le mod (`pluginPromptBlock`).
 */
const PLUGIN_PROMPT_SHOW =
  'Show the code block below to the user exactly as it is, its fences included, so they can copy it whole; do not summarize, translate or answer it: it is for the COO of mathis-plugins, not for you.'
/** Les textes du clic « 📋 Pistes pour mathis-plugins (N) », tels que la personne les a acceptés. */
const PLUGIN_ASKED = (n: number): string => `Pistes pour mathis-plugins : prompt demandé au COO (${n})`
const PLUGIN_UNREAD = "Pistes pour mathis-plugins : fichier illisible, rien n'est transmis"
const PLUGIN_MISSED = "Pistes pour mathis-plugins : le COO n'a pas reçu la demande, réessaie"
/** Des pistes trop longues pour un prompt, même seules : elles restent « à transmettre », le relevé du COO les dit. */
const PLUGIN_HELD = (n: number): string => `Pistes pour mathis-plugins : ${n} trop longue(s) pour un prompt, gardée(s) à transmettre`

/**
 * Le lot du prompt (`pluginPromptBatch` : les premières pistes choisies, sous la borne du prompt) et le nombre de celles
 * qui attendent le prompt suivant, d'après le fichier relu à l'instant ; null : fichier illisible ou perdu.
 */
const pluginPromptNow = async ($: any, root: string, pick: (file: PluginPistesFile) => PluginPiste[]): Promise<{ pistes: PluginPiste[]; prompt: string | null; left: number; held: number } | null> => {
  const file = await trustedPluginPistes($, root)
  if (!file) return null
  const all = pick(file)
  const batch = pluginPromptBatch(all, pluginProjectName(root))
  return { pistes: batch.pistes, prompt: batch.prompt, left: all.length - batch.pistes.length - batch.held.length, held: batch.held.length }
}

/**
 * Le clic « ✦ Avis du COO » (le siège et le tour vérifiés par `cooDo`) : la liste relue juste avant l'envoi, la demande
 * fixe envoyée au Claude du COO, puis, l'envoi parti seulement, la demande d'avis gardée en mémoire (chaque piste « pas
 * encore validée » de cette lecture, avec son nombre de textes précédents, et le rang du tour tapé à cet instant), qui
 * remplace celle d'avant ; une liste illisible la garde vide. Un envoi qui n'est pas parti laisse celle d'avant.
 */
const sendAdviceAsk = async ($: any): Promise<string> => {
  const seat = await seatForWrite($)
  const got = seat.ok ? await readWaitlist($, seat.local.root) : null
  const said = await sendSeatedAsk($, 'pistes-advice', PISTES_ADVICE_ASK, PISTES_ADVICE_SENT)
  if (said === PISTES_ADVICE_SENT) keepAdviceAsk(got?.state === 'read' ? pistesOf(got.list) : [], typedTurnNo)
  return said
}

/**
 * Le clic « 📋 Pistes pour mathis-plugins (N) » (le siège et le tour vérifiés par `cooDo`) : le fichier relu à l'instant,
 * le prompt de ses pistes à transmettre envoyé au Claude du COO derrière une consigne fixe, puis, l'envoi entré seulement,
 * ces pistes, et elles seules, passées à « transmise » par l'écrivain (une piste modifiée depuis le prompt reste à
 * transmettre). Rend le texte à montrer ; des pistes trop longues pour tout prompt, le dire (aussi après un envoi) ;
 * aucune piste à transmettre : rien.
 */
const sendPluginPistes = async ($: any, root: string): Promise<string | null> => {
  const now = await pluginPromptNow($, root, pendingPluginPistes)
  if (!now) return PLUGIN_UNREAD
  if (!now.prompt) return now.held > 0 ? PLUGIN_HELD(now.held) : null
  const said = await sendSeatedAsk($, 'plugin-pistes', `${PLUGIN_PROMPT_SHOW}\n\n${pluginPromptBlock(now.prompt)}`, PLUGIN_ASKED(now.pistes.length))
  if (said === ASK_MISSED) return PLUGIN_MISSED
  if (said !== PLUGIN_ASKED(now.pistes.length)) return said
  const picks = now.pistes.map(pluginPickOf)
  await quietly(() => applyPluginPistesHere($, root, (file, at) => markPluginSent(file, picks, at).file))
  return now.held > 0 ? `${said} ; ${PLUGIN_HELD(now.held).replace('Pistes pour mathis-plugins : ', '')}` : said
}

/**
 * La clé `coordinate.pluginPistes` du COO qui tient le siège : « prompt », le prompt du clic par le même chemin (ses
 * pistes passent à « transmise », la réponse le porte) ; « last », le prompt du dernier lot transmis, recomposé de ses
 * pistes, sans rien changer.
 */
const pluginPistesCall = async ($: any, what: unknown, isAgent: boolean): Promise<string> => {
  if (what !== 'prompt' && what !== 'last') return 'Refused: "pluginPistes" is "prompt" (the prompt of the pistes for mathis-plugins waiting to be handed over) or "last" (the prompt of the last batch handed over, again).'
  if (isAgent) return 'Refused: "pluginPistes" is sent only by the COO discussion itself, never by a specialist; nothing was handed over.'
  const board = await ensureBoard($)
  if (!board || !(await seatForWrite($)).ok) return 'Refused: this discussion does not hold the COO seat, or the missions file could not be read; nothing was handed over.'
  const now = await pluginPromptNow($, board.root, what === 'last' ? lastSentPluginPistes : pendingPluginPistes)
  if (!now) return 'The file of the pistes for mathis-plugins could not be read (or is of another project): nothing was handed over.'
  if (!now.prompt) return what === 'last' ? 'No batch of pistes for mathis-plugins was handed over yet: there is no last prompt.' : now.held > 0 ? `No prompt: the ${now.held} piste(s) for mathis-plugins waiting are each too long for a prompt once neutralized; they stay « à transmettre »; tell the user.` : 'No piste for mathis-plugins waits to be handed over.'
  if (what === 'last') return `${PLUGIN_PROMPT_SHOW}\n\n${pluginPromptBlock(now.prompt)}`
  const picks = now.pistes.map(pluginPickOf)
  const out = await applyPluginPistesHere($, board.root, (file, at) => markPluginSent(file, picks, at).file).catch(() => null)
  const kept = out?.status === 'written' ? '' : ' Their state could not be written: they stay « à transmettre », and the button still shows them.'
  // Le prompt suivant ne vient qu'une fois celui-ci écrit « transmis » : sinon, le même revient.
  const more = now.left > 0 && out?.status === 'written' ? ` ${now.left} more piste(s) for mathis-plugins wait beyond this prompt: once the user has it, send {"coordinate": {"pluginPistes": "prompt"}} again, alone in its call, for the next one.` : ''
  const held = now.held > 0 ? ` ${now.held} piste(s) for mathis-plugins are too long for any prompt once neutralized: they stay « à transmettre »; tell the user.` : ''
  return `${PLUGIN_PROMPT_SHOW}${kept}${more}${held}\n\n${pluginPromptBlock(now.prompt)}`
}

let coordNow: CoordState | null = null
/** Les entrées vivantes que le COO a relues à l'instant (ses forçages comptent dans les retenues qu'il montre). */
let coordLive: CoordEntry[] = []

/**
 * La copie d'un fichier illisible, gardée à côté et jamais supprimée : une par texte relu, sur le poste
 * (`.illisible-<date>`), ou dans `$.store` sans dossier de Claude (clé `…:illisible:<date>`). Rend où elle
 * est, ou undefined quand ce texte n'a pas pu être copié (rien de relu, écriture ratée).
 */
const keepCoordAside = async ($: any, root: string, text: string | undefined): Promise<string | undefined> => {
  if (text === undefined) return undefined
  if (coordAside?.text === text) return coordAside.place
  const now = await $.clock.now()
  const path = coordinationPath($, root)
  const place = path ? `${path}.illisible-${now}` : `${coordinationStoreKey(root)}:illisible:${now}`
  try {
    if (path) await $.fs.write(place, text)
    else await $.store.set(place, text)
  } catch {
    return undefined
  }
  coordAside = { text, place }
  return place
}
let coordAside: { text: string; place: string } | null = null

/** Le siège relu juste avant une écriture du COO : le fichier des missions, avec la copie d'ici ; jamais depuis la mémoire seule. */
export async function seatForWrite($: any): Promise<{ ok: true; local: Board; stored: Board | null } | { ok: false; why: 'unread' | 'not-seat' }> {
  const local = await ensureBoard($)
  if (!local) return { ok: false, why: 'unread' }
  const { board: stored, isUnread } = await readStored($, local.root)
  if (isUnread) return { ok: false, why: 'unread' }
  if (seatState(mergeSeat(local.coo, stored?.coo), await hereId($), await $.clock.now()) !== 'mine') return { ok: false, why: 'not-seat' }
  return { ok: true, local, stored }
}

// ─── Table des numéros courts ─────────────────────────────────────────────
//
// La table des numéros du COO (`hooks/numbers.ts`) : un fichier du poste à côté du fichier de coordination
// (à défaut `$.store`), écrit par le seul titulaire du siège, le siège relu avant et après, une écriture à la
// fois, chacune relisant la table juste avant ; elle ne fait que s'allonger. Le titulaire y attribue à chaque
// veille de son siège, et le dessin comme le relevé lisent la table gardée en mémoire (`numbersNow`), qui
// n'avance que sur une lecture ou une écriture réussie : un numéro n'est montré que s'il est écrit.


/** La table telle que le titulaire l'a relue ou écrite en dernier ; null hors du siège ou avant la première veille. */
let numbersNow: NumberRead | null = null
let numbersChain: Promise<unknown> = Promise.resolve()

/**
 * À la veille du siège du titulaire (`fresh`, le fichier des missions qu'elle vient de relire) : la table relue (gardée
 * en mémoire), puis, s'il manque des numéros aux cartes d'ici ou aux missions de cette relecture, une écriture par le
 * seul titulaire : le siège relu, la table relue juste avant, l'attribution refaite sur elle et sur les deux copies du
 * fichier des missions, le siège relu encore juste avant l'écriture (une mission que seule la copie du fichier porte
 * se numérote dès que la relecture de la veille la fusionne). Une table illisible ou hors forme n'est jamais réécrite ; une écriture
 * ratée laisse en mémoire la table relue, sans les nouvelles attributions, qui se refont à la veille suivante.
 */
const attributeNumbers = ($: any, fresh: Board): Promise<'ok' | 'none' | 'not-seat' | 'board-unread' | 'refused' | 'failed'> => {
  const run = async () => {
    const got = await readNumbers($, fresh.root)
    numbersNow = numbersKept(got)
    if (got.state === 'unread' || got.state === 'bad') return 'none' as const
    // La liste des cartes illisible : aucun numéro n'est attribué (une mission lancée prendrait un autre que sa carte).
    const cards = await cardsOrNull($)
    if (!cards) return 'none' as const
    const now = await $.clock.now()
    // Rien ne manque d'après la relecture de cette veille : ni le siège ni la table ne se relisent.
    if (assignNumbers(got.state === 'read' ? got.table : emptyNumberTable(normRoot(fresh.root)), cards, fresh.runs, now) === null) return 'none' as const
    const seat = await seatForWrite($)
    if (!seat.ok) return seat.why === 'unread' ? ('board-unread' as const) : ('not-seat' as const)
    const root = seat.local.root
    const again = await readNumbers($, root)
    numbersNow = numbersKept(again)
    if (again.state === 'unread' || again.state === 'bad') return 'none' as const
    const before = again.state === 'read' ? again.table : emptyNumberTable(normRoot(root))
    const runs = [...seat.local.runs, ...(seat.stored?.runs ?? []).filter(r => !seat.local.runs.some(x => x.id === r.id))]
    // Les cartes et l'horloge relues au moment d'écrire : une carte lancée ou une grâce passée pendant l'attente du siège compte.
    const cards2 = await cardsOrNull($)
    const after = cards2 && assignNumbers(before, cards2, runs, await $.clock.now())
    if (!after) return 'none' as const
    if (!keepsNumbers(before, after)) return 'refused' as const
    const last = await seatForWrite($)
    if (!last.ok) return last.why === 'unread' ? ('board-unread' as const) : ('not-seat' as const)
    if (!(await putNumbers($, root, after))) return 'failed' as const
    numbersNow = { state: 'read', table: after }
    return 'ok' as const
  }
  const next = numbersChain.then(run, run)
  numbersChain = next.catch(() => undefined)
  return next
}

/**
 * « Repartir d'une table neuve », le clic de la personne chez le titulaire du siège, hors d'un tour : seulement sur une
 * table encore hors forme à l'instant ; son texte est d'abord copié tel quel à côté (`.illisible-<date>`, jamais
 * effacé ; une copie ratée arrête tout), puis une table vide s'écrit, son prochain numéro après le plus grand
 * entier lisible de la copie.
 */
const freshNumbers = ($: any): Promise<'ok' | 'none' | 'not-seat' | 'board-unread' | 'failed'> => {
  const run = async () => {
    const seat = await seatForWrite($)
    if (!seat.ok) return seat.why === 'unread' ? ('board-unread' as const) : ('not-seat' as const)
    const root = seat.local.root
    const got = await readNumbers($, root)
    if (got.state !== 'bad' || got.text === undefined) {
      numbersNow = numbersKept(got)
      return 'none' as const
    }
    const now = await $.clock.now()
    const path = numbersPath($, root)
    const place = path ? `${path}.illisible-${now}` : `${numbersStoreKey(root)}:illisible:${now}`
    try {
      if (path) await $.fs.write(place, got.text)
      else await $.store.set(place, got.text)
    } catch {
      return 'failed' as const
    }
    const table = freshNumberTable(got.text, normRoot(root))
    const last = await seatForWrite($)
    if (!last.ok) return last.why === 'unread' ? ('board-unread' as const) : ('not-seat' as const)
    if (!(await putNumbers($, root, table))) return 'failed' as const
    numbersNow = { state: 'read', table }
    return 'ok' as const
  }
  const next = numbersChain.then(run, run)
  numbersChain = next.catch(() => undefined)
  return next
}

/** Ce que la vue et le relevé reçoivent de la table gardée en mémoire (avec les cartes d'ici) ; rien avant la première relecture. */
const numbersCtx = async ($: any): Promise<{ numbers?: CooNumbers }> => (numbersNow ? { numbers: numbersView(numbersNow, await cardsHere($)) } : {})

// ─── Surveillance de nuit ─────────────────────────────────────────────────
//
// L'enregistrement de la surveillance (`hooks/night.ts`) : un fichier du poste à côté du fichier de
// coordination, commun à l'app et au terminal (à défaut `$.store`), écrit par le seul titulaire du siège, relu
// avant chaque écriture ; une lecture ratée vaut éteinte. Le moteur n'efface pas de fichier : l'arrêt le
// réécrit « éteinte ». Le journal des gestes de la nuit, à côté, une ligne JSON par geste, écrit par le seul
// mod du COO, borné.


/** La surveillance vue par le COO à sa dernière relecture (la vue et le bandeau) ; null hors du siège. */
let nightNow: NightRead | null = null
/** « 🌙 Surveillance de nuit » vient d'être cliqué : la vue montre « Confirmer » et « Annuler ». Retiré à tout allumage et à tout arrêt. */
let nightAsk = false
/**
 * « Changer l'endroit » de la feuille de route vient d'être cliqué : la page « Réglages » montre « Confirmer » et « Annuler ».
 * En mémoire de la discussion seulement (un rechargement la perd : il faut recliquer) ; « Confirmer » la consomme, sauf
 * une lecture ou une écriture ratée ; le siège perdu la retire.
 */
let whereAsk = false
/** Un choix d'endroit en cours d'application (posé avant toute attente) : un second clic pendant ce temps n'écrit rien. */
let whereBusy = false
/**
 * Le tour ouvert par `/flow-board:nuit` tapé par la personne : seul ce tour peut allumer la surveillance par
 * l'outil. Posé à son `prompt.submit` (`submitted`), chargé au `skill.prompt` de ce skill (`loaded`), démarré au
 * `turn.start` du fil principal qui suit (`started`) ; retiré à la fin de ce tour, à tout autre `turn.start` avant
 * le chargement, à tout autre message de la personne, et perdu au rechargement du mod. Le `turn.start` d'une commande
 * tapée ne porte pas le texte de son `prompt.submit` : le tour se reconnaît au chargement de son skill.
 */
let nightArm: { phase: 'submitted' | 'loaded' | 'started' } | null = null
/**
 * Le tour ouvert par un message tapé par la personne (`composer`, `bridge`, `sdk`) : posé à son `prompt.submit`
 * avec son texte (`submitted`), confirmé au `turn.start` du fil principal au même texte (`started`) ; retiré à tout
 * autre `turn.start`, à tout message d'une autre origine, à la fin de ce tour, et perdu au rechargement du mod.
 * Seul ce tour peut transmettre une consigne au nom de la personne (`coordinate.instruct`, origine `user`).
 */
let typedTurn: { text: string; phase: 'submitted' | 'started' } | null = null
/** Le nombre de messages tapés par la personne depuis le chargement du mod : le rang du tour tapé en cours. */
let typedTurnNo = 0
/**
 * La demande unique pour les discussions des missions archivées sans marque (`cooUnmarkedText`) : le rang du tour tapé
 * en cours quand elle a paru pour la première fois depuis le chargement du mod (null : pas encore paru), et le tour
 * tapé dont le oui a été enregistré (`coordinate.unmarked`). Seul un oui d'un tour tapé après sa première parution
 * s'enregistre ; pendant ce seul tour (le même objet `typedTurn`), le contrôle et le compte rendu des discussions à
 * fermer comptent aussi ces missions sans marque.
 */
let unmarkedAskedNo: number | null = null
let unmarkedYesTurn: { text: string; phase: 'submitted' | 'started' } | null = null

// ─── Gestes de nuit ───────────────────────────────────────────────────────
//
// Le Claude du COO écrit un geste de nuit (`coordinate.night`) pendant une surveillance valide ; le mod de la
// mission l'applique une fois, comme son bouton, après avoir revérifié la surveillance et les conditions du
// geste ; son résultat passe par un fichier de la mission, que le mod du COO recopie au journal.


/**
 * Les coupures de nuit écrites (une ligne « cutAuto » écrite du journal, avec l'id de son entrée) qu'une mission a
 * prises depuis : son auto éteint, raison « coupé par le COO », après la coupure. Notées « applied » au journal, une fois.
 */
const logNightCuts = async ($: any, board: Board) => {
  // Aucune coupure du COO au fichier de coordination : rien à relire.
  if (!coordLive.some(e => e.kind === 'cutAuto' && e.by === 'coo')) return
  let lines: string[]
  try {
    const got = parseNightLog(await readNightLogText($, board.root))
    if (got.state !== 'read') return
    lines = got.lines
  } catch {
    return
  }
  const logged = nightLogEntries(lines)
  for (const l of nightCutsWritten(lines)) {
    if (logged.has(`${l.entry}:applied`)) continue
    const run = board.runs.find(r => r.id === l.mission)
    const off = run ? autoDatesOf(run).offAt : undefined
    if (!run || isAutoOn(run) || autoPauseWhy(run) !== AUTO_STOPS.coo || off === undefined || off < l.at) continue
    await logNight($, board.root, { at: off, watch: l.watch, act: 'cutAuto', mission: l.mission!, why: 'auto coupé par le tableau de bord de la mission', result: 'applied', entry: l.entry! })
  }
}

/** Le mod du COO recopie au journal, une fois par entrée, les résultats des gestes de nuit que les missions ont écrits. */
const copyNightResults = async ($: any, board: Board) => {
  const runs = [...new Set(coordLive.flatMap(e => (e.kind === 'night' ? [e.run] : [])))]
  if (runs.length === 0) return
  let logged: Set<string>
  try {
    const got = parseNightLog(await readNightLogText($, board.root))
    // Un journal illisible n'est jamais réécrit : rien ne s'y recopie.
    if (got.state === 'unread') return
    logged = got.state === 'read' ? nightLogEntries(got.lines) : new Set()
  } catch {
    return
  }
  for (const run of runs) {
    const got = await readNightResults($, board.root, run)
    if (got.state !== 'read') continue
    for (const r of got.results) {
      if (logged.has(`${r.entry}:${r.result}`)) continue
      if ((await logNight($, board.root, { at: r.at, watch: r.watch, act: r.act, mission: run, ...(r.group !== undefined ? { group: r.group } : {}), why: r.why, result: r.result, entry: r.entry })) === 'written') logged.add(`${r.entry}:${r.result}`)
    }
  }
}

/**
 * La dernière surface qui a dessiné cette discussion (`terminal`, `vscode`, `desktop`, `mobile`) ; inconnue avant
 * le premier dessin. Seuls le terminal et VS Code sont le CLI, où `claude --bg` part la nuit (décision R31).
 */
let lastSurface: string | undefined
const isCliHere = (): boolean => lastSurface === 'terminal' || lastSurface === 'vscode'


/**
 * Pour chaque mission à rouvrir, ce que le relevé en dit : la commande composée par le mod et l'id de la discussion
 * dont le texte fait d'abord chercher le `pid` (CLI), pour le matin (app, surface inconnue, sa session trouvée en
 * marche pendant cette surveillance), déjà rouverte pendant cette surveillance (journal), sans commande (id hors
 * forme, journal illisible, discussion qui tient une autre mission).
 */
const nightReopensNow = async ($: any, board: Board, blocks: readonly NightBlock[], root: string, watch: string): Promise<Record<string, NightReopen>> => {
  const asked = blocks.filter(b => b.act === 'reopen')
  if (asked.length === 0) return {}
  const lines = await nightLogLinesOf($, root, watch)
  // La discussion du COO, qui tourne : jamais relancée sous elle-même.
  const here = await hereId($)
  const out: Record<string, NightReopen> = {}
  for (const b of asked) {
    // La discussion de la mission : celle qui la tient, sinon celle où elle est née (relue du fichier, contrôlée par `reopenCommand`).
    const run = board.runs.find(r => r.id === b.mission)
    const session = run?.owner ?? run?.bornIn
    const command = reopenCommand(b.mission, session)
    // Cette discussion tient une autre mission (la reprendre la mettrait en pause, sans geste de la personne), ou c'est
    // celle du COO, qui tourne.
    const isBusy = session !== undefined && (session === here || board.runs.some(r => r.id !== b.mission && r.status === 'active' && r.owner === session))
    // Une mission en auto proposée sur « arrêtée » : toute ligne de réouverture de la surveillance, refusée comprise
    // (une note refusée après un /reload-plugins qui a vidé la mémoire), suffit : jamais une seconde commande ; sauf les
    // refus « sa session tourne encore » et « pour le matin » de l'app, que leurs propres cas disent plus bas.
    const isAutoTried =
      b.isAuto === true && lines !== null && lines.some(l => l.act === 'reopen' && l.mission === b.mission && l.why !== NIGHT_RUNNING && l.why !== NIGHT_APP_MORNING)
    const isDone = reopenedHere.has(`${watch}:${b.mission}`) || (lines !== null && isReopenLogged(lines, b.mission, false)) || isAutoTried
    // Sa session tournait encore quand le Claude du COO l'a vérifiée : plus reproposée pendant cette surveillance.
    const isRunning = runningHere.has(`${watch}:${b.mission}`) || (lines !== null && isRunningLogged(lines, b.mission))
    out[b.mission] =
      command === null || session === undefined
        ? { how: 'unsafe' }
        : isDone
          ? { how: 'done' }
          : isRunning
            ? { how: 'running' }
            : isBusy
              ? { how: 'busy' }
              : lines === null
                ? { how: 'unread' }
                : lastSurface === undefined
                  ? { how: 'unseen' }
                  : isCliHere()
                    ? { how: 'cli', command, session }
                    : { how: 'app' }
  }
  return out
}

/**
 * `coordinate.night` avec `reopen` (décision R38) : le Claude du COO a lancé la commande du relevé ; le mod le note
 * au journal, une fois par surveillance et mission, seulement dans le CLI et pour une mission présente, pas
 * archivée, en pause du mod (pas coupée par le COO) : un blocage relevé (ouverte nulle part, ou en pause « discussion
 * fermée »), ou tout juste rouverte (son auto déjà reparti de lui-même, d'une pause « discussion fermée », depuis l'allumage de la surveillance compris) ;
 * ou une mission en auto, sans pause, que ce mod du COO a proposée « à rouvrir » pendant cette surveillance sur une
 * discussion dite arrêtée (`isAutoReopenProposed`). Le blocage s'y relit sans le verdict : la note ne refuse jamais sur lui. Avec `running` (le Claude du COO a trouvé sa session en marche) : refusée, pour
 * le matin, notée une fois et plus reproposée de la surveillance. Dans l'app : refusée, pour le matin. Rien d'autre ne
 * s'écrit : la mission rouverte voit son auto repartir de lui-même quand sa reprise à la relance vaut encore, sinon
 * elle reste en manuel ; le COO ne l'allume jamais.
 */
const recordReopen = async ($: any, o: { root: string; now: number; watch: string; watchAt: number; mission: string; board: Board; name: string; title: string; isRunning: boolean }): Promise<string> => {
  const line = (result: string, why: string): NightLogLine => ({ at: o.now, watch: o.watch, act: 'reopen', mission: o.mission, why, result })
  const refuse = async (why: string, said: string, isTaken?: (lines: readonly string[]) => boolean) => {
    await logNight($, o.root, line('refused', why), isTaken)
    return `Night gesture ${o.name} for mission ${o.title} refused: ${said} Nothing written.`
  }
  const run = o.board.runs.find(r => r.id === o.mission)
  if (!run || run.archivedAt !== undefined || run.status === 'done') return refuse('mission absente, archivée ou close', 'the mission is absent, archived or done.')
  if (reopenedHere.has(`${o.watch}:${o.mission}`)) return refuse('déjà rouverte pendant cette surveillance', 'already reopened during this night watch (once per mission).')
  const isPaused = isAutoPauseStored(run) && autoPauseWhy(run) !== AUTO_STOPS.coo
  // Ouverte nulle part (le blocage que montre la section « Nuit »), ou reprise depuis l'allumage de la surveillance (pas
  // seulement notée ouverte au nom d'une discussion qui s'est fermée depuis, `isEndedPause`).
  const isJustReopened = isOpenMission(run) && !isEndedPause(run) && run.updatedAt >= o.watchAt
  // Rouverte, et son auto déjà reparti de lui-même depuis l'allumage de la surveillance, d'une pause « discussion
  // fermée » (le blocage « à rouvrir », la reprise à la relance : la discussion relancée a pu reprendre avant cet
  // appel) : la réouverture se note aussi ; rien ne s'allume ici.
  const isJustResumed = isJustReopened && isAutoOn(run) && (autoResumedAt(run) ?? -1) >= o.watchAt && autoResumedLabel(run) === AUTO_RESUMED_RELAUNCH
  // Le blocage sans le verdict : la discussion relancée a déjà son fichier de session quand la note arrive.
  const isBlock = !isJustReopened && (await nightBlocksNow($, o.board, o.now, false, true)).some(b => b.mission === o.mission && b.act === 'reopen')
  // Une mission en auto que ce mod a proposée « à rouvrir » pendant cette surveillance, sur une discussion dite arrêtée,
  // et dont l'auto est encore allumé, sans coupure du COO depuis.
  const isProposed = isAutoReopenProposed(o.watch, o.mission) && isAutoOn(run) && !(isAutoPauseStored(run) && autoPauseWhy(run) === AUTO_STOPS.coo)
  if (!isJustResumed && !isProposed && (!isPaused || (!isBlock && !isJustReopened)))
    return refuse('pas une mission à rouvrir', 'it is not a mission in auto paused by its dashboard with open groups, nor a mission in auto proposed for reopening during this night watch because its background discussion no longer ran.')
  // Le Claude du COO a trouvé sa session encore en marche (un « pid ») : rien n'est lancé ; un seul refus au journal par
  // surveillance et mission, et le relevé ne la repropose plus de la surveillance.
  if (o.isRunning) {
    runningHere.add(`${o.watch}:${o.mission}`)
    return refuse(NIGHT_RUNNING, 'its session still runs; it stays for the morning.', lines => isRunningLogged(nightLogOf(lines, o.watch), o.mission))
  }
  // Trouvée en marche plus tôt pendant cette surveillance : plus de réouverture de la nuit, sans ligne de plus.
  const logged = await nightLogLinesOf($, o.root, o.watch)
  if (runningHere.has(`${o.watch}:${o.mission}`) || (logged !== null && isRunningLogged(logged, o.mission)))
    return `Night gesture ${o.name} for mission ${o.title} refused: its session still ran when checked during this night watch; it stays for the morning. Nothing written.`
  // Hors du CLI : un seul refus « pour le matin » par surveillance et mission au journal, quel que soit le nombre d'appels.
  if (!isCliHere()) return refuse(NIGHT_APP_MORNING, 'in the app, a reopen does not leave at night; it stays for the morning.', lines => isReopenLogged(nightLogOf(lines, o.watch), o.mission, true))
  // Relu et écrit dans la file du journal : deux appels ne notent jamais deux réouvertures ; retenue ici même si la ligne ne s'écrit pas.
  const out = await logNight($, o.root, line('written', 'commande de réouverture lancée par le COO : mission rouverte'), lines => isReopenLogged(nightLogOf(lines, o.watch), o.mission, false))
  if (out === 'taken') return refuse('déjà rouverte pendant cette surveillance', 'already reopened during this night watch (once per mission).')
  reopenedHere.add(`${o.watch}:${o.mission}`)
  if (out === 'failed') return `Night gesture ${o.name} for mission ${o.title}: the night journal could not be written (unreadable, or the write failed); no second reopen will be given tonight; tell the user in the morning that this mission was reopened.`
  return `Night gesture ${o.name} recorded for mission ${o.title}: reopened; its auto resumes by itself when its resume still holds, otherwise the user switches it on from the Coordination view; never switch it on yourself; the morning summary tells the user which.`
}

/**
 * `coordinate.night` : un geste de nuit du Claude du COO, seulement chez le titulaire du siège, pendant la
 * surveillance valide qu'il nomme (relue à l'instant), et seulement sur un blocage que le mod relève à cet instant
 * (`nightBlocksNow`) ; une fois par surveillance, mission, geste et groupe. `cutAuto` passe par l'entrée de coupure
 * (`coordinate.cutAuto`). Chaque geste, écrit ou refusé, va au journal.
 */
const recordNight = async ($: any, one: unknown): Promise<string> => {
  const x = one !== null && typeof one === 'object' && !Array.isArray(one) ? (one as Record<string, unknown>) : {}
  const { mission, act, group } = x
  const name = typeof act === 'string' ? neutralQuoted(clip(act, 40)) : '(none)'
  if (!isSafeId(mission)) return 'A night gesture without a well-formed mission id was refused.'
  const seat = await seatForWrite($)
  if (!seat.ok) return `Night gesture ${name} refused: ${seat.why === 'unread' ? SEAT_UNREAD : 'this discussion does not hold the COO seat.'} Nothing written.`
  const root = seat.local.root
  const now = await $.clock.now()
  const v = nightValidity(await readNight($, root), mergeSeat(seat.local.coo, seat.stored?.coo), now, typeof x.watch === 'string' ? x.watch : '')
  if (!v.ok) return `Night gesture ${name} refused: ${shownNightRefusal(v.why)}. Nothing written.`
  const watch = v.watch.id
  // Au journal, le geste tel que nommé quand il se lit (des lettres, 40 au plus), sinon « unknown ».
  const logged = typeof act === 'string' && /^[A-Za-z]{1,40}$/.test(act) ? act : 'unknown'
  const log = (result: string, why: string) => logNight($, root, { at: now, watch, act: logged, mission, ...(isGroupId(group) ? { group } : {}), why, result })
  if (typeof act !== 'string' || !NIGHT_ACTS_ASKED.includes(act)) {
    await log('refused', 'geste hors de la liste de nuit')
    return `Night gesture ${name} refused: at night only "wave", "resend", "relaunch", "force", "reopen" and "cutAuto"; never answer a blocking question, validate a plan or a report, deliver, or switch auto on. Nothing written.`
  }
  if (group !== undefined && !isGroupId(group)) {
    await log('refused', 'groupe hors forme')
    return `Night gesture ${name} refused: "group" is not a group id. Nothing written.`
  }
  if (act === 'reopen') {
    const board = seat.stored ?? seat.local
    return recordReopen($, { root, now, watch, watchAt: v.watch.at, mission, board, name, title: neutralQuoted(board.runs.find(r => r.id === mission)?.title ?? mission), isRunning: x.running === true })
  }
  if (act === 'cutAuto') {
    const { said, entry } = await recordCutWith($, { mission })
    // Écrite : l'id de son entrée suit au journal, où sa prise par la mission se note ensuite (`logNightCuts`).
    await logNight($, root, { at: now, watch, act: 'cutAuto', mission, why: 'coupure de l’auto demandée par le COO', result: entry !== undefined ? 'written' : 'refused', ...(entry !== undefined ? { entry } : {}) })
    return said
  }
  const board = seat.stored ?? seat.local
  const title = neutralQuoted(board.runs.find(r => r.id === mission)?.title ?? mission)
  // Le blocage que nomme l'appel ; à défaut, un « resend » sans groupe désigne celui d'un groupe, quand il est seul pour la mission.
  // Un geste autre que la réouverture (traitée plus haut) : son blocage ne dépend pas du verdict, qui ne se lit pas.
  const all = (await nightBlocksNow($, board, now, false, true)).filter(b => b.mission === mission && b.act === act)
  const exact = all.filter(b => b.group === group)
  const blocks = exact.length > 0 || act !== 'resend' || group !== undefined ? exact : all
  if (blocks.length !== 1) {
    await log('refused', blocks.length === 0 ? 'pas un blocage relevé à cet instant' : 'plusieurs blocages : geste ambigu')
    return `Night gesture ${name} for mission ${title} refused: ${blocks.length === 0 ? 'it does not match a blockage of the « Nuit » section right now (each line names its gesture and group)' : 'several blockages match it; name the group'}. Nothing written.`
  }
  const b = blocks[0]!
  const entryId = newEntryId(now, Math.random())
  // Le doublon se dit par lui-même : une écriture qui ne fait que retirer les entrées d'une mission effacée rend aussi « ok ».
  let isTwice = false
  const written = await writeCoordination($, entries =>
    // Une fois par surveillance, mission, geste et groupe ; un « resend », une fois par question (une relance, une fois par groupe : sa question change d'id à chaque retour).
    (isTwice = liveEntries(entries, () => false).some(e => e.kind === 'night' && e.watch === watch && e.run === mission && e.act === act && e.group === b.group && (act !== 'resend' || e.question === b.question)))
      ? null
      : [...entries, { id: entryId, kind: 'night', run: mission, at: now, watch, act, ...(b.group !== undefined ? { group: b.group } : {}), ...(b.question !== undefined && act === 'resend' ? { question: b.question } : {}), ...(b.awaited ? { awaited: b.awaited.map(a => ({ run: a.mission, group: a.group, ...(a.on ? { on: a.on } : {}) })) } : {}) }],
  )
  if (isTwice) {
    await log('refused', 'déjà demandé pendant cette surveillance')
    return `Night gesture ${name} for mission ${title} refused: already asked during this night watch (once per mission, gesture and group; for "resend", once per question). Nothing written.`
  }
  if (written !== 'ok') {
    await log('refused', written === 'full' ? 'fichier de coordination plein (2 000 entrées)' : 'écriture ratée')
    return `Night gesture ${name} for mission ${title} refused: ${coordWriteWhy(written)} Nothing else is removed to make room.`
  }
  await log('written', 'geste écrit, à appliquer par le tableau de bord de la mission')
  return `Night gesture ${name} recorded for mission ${title}: its dashboard applies it once, if the night watch and its conditions still hold then${isOpenMission(board.runs.find(r => r.id === mission) ?? ({} as Run)) ? '' : ' (it is open in no discussion: the gesture waits for it to be resumed)'}; the night journal keeps its result.`
}

/**
 * Les gestes de nuit qui visent la mission portée ici, chacun une fois, dans l'ordre du fichier ; jamais pendant
 * un tour ni pendant un autre envoi du mod.
 */
const applyNight = async ($: any, runId: string, entries: readonly CoordEntry[], applied: ReadonlySet<string>) => {
  if (isApplyingWave || isTurnOpen || isAutoDeciding || isAutoCompacting) return
  const list = pendingNightFor(entries, runId, applied, await $.clock.now())
  if (list.length === 0) return
  isApplyingWave = true
  try {
    // Un geste à réessayer n'arrête pas les suivants : chacun se réessaie à la relecture suivante.
    for (const e of list) await applyNightOne($, e)
  } finally {
    isApplyingWave = false
    // L'auto, retenu pendant l'envoi, décide de nouveau.
    scheduleAutoTurn($)
  }
}

/**
 * Un geste de nuit pour la mission portée ici, appliqué comme son bouton après avoir revérifié, à cet instant, la
 * surveillance (`nightValidity` : le même id, avant sa fin, le siège de qui l'a allumée), la fenêtre du geste,
 * l'auto allumé et les conditions du geste ; sinon consommé sans effet. Une lecture ratée de la surveillance
 * n'applique rien et ne note rien (l'entrée périme avec elle). Une seule fois, d'une surface à l'autre : un
 * groupe parti depuis le geste, un envoi déjà repris valent appliqués.
 */
const applyNightOne = async ($: any, e: CoordNight): Promise<'retry' | 'done'> => {
  const board: Board | null = await read($, boardAtom)
  const run = board ? activeRun(board) : null
  if (!board || !run || run.id !== e.run) return 'retry'
  const now = await $.clock.now()
  const root = board.root
  const settle = async (result: string, why: string): Promise<'done'> => {
    await noteApplied($, run.id, e.id)
    await quietly(() => writeNightResult($, root, run.id, e, result, why))
    return 'done'
  }
  if (now - e.at > NIGHT_MS) return settle('refused', 'geste périmé (plus de 12 heures)')
  const got = await readNight($, root)
  if (got.state === 'unread') return 'retry'
  const v = nightValidity(got, board.coo, now, e.watch)
  if (!v.ok) return settle('refused', `surveillance qui ne vaut pas (${shownNightRefusal(v.why)})`)
  if (e.at < v.watch.at || e.at > v.watch.until) return settle('refused', 'geste hors de la fenêtre de la surveillance')
  // Allumé ; pour une relance seulement, aussi dans la pause d'un groupe revenu trop de fois (jamais une autre pause).
  if (!isAutoOn(run) && !(e.act === 'relaunch' && isRelaunchPause(run))) return settle('refused', 'auto éteint')
  if (e.act === 'resend') {
    if (!openQuestions(run).some(q => q.id === e.question)) return settle('refused', 'envoi déjà repris')
    if (!(await commit($, b => resendAutoMark(b, run.id, e.question!.slice(STALE_PREFIX.length), now)))) return settle('refused', 'envoi qui n’attend plus son démarrage')
    return settle('applied', 'envoi resté sans suite renvoyé')
  }
  const group = run.groups?.find(g => g.id === e.group)
  if (!group || e.group === undefined) return settle('refused', 'groupe absent du plan')
  // Une question qui t'attend (pas une question du mod) bloque le groupe : la nuit ne la contourne jamais.
  if (blockingQuestions(run, { kind: 'group', id: e.group }).some(q => !isModQuestion(q.id))) return settle('refused', 'une question qui t’attend bloque le groupe')
  if ([group.linked, group.delegated].some(l => l !== undefined && l !== null && typeof l === 'object' && isTime((l as { at?: unknown }).at) && (l as { at: number }).at >= e.at)) return settle('refused', 'groupe déjà parti depuis le geste')
  if (e.act === 'relaunch') {
    if (!openQuestions(run).some(q => q.id.startsWith(`${RELAUNCH_PREFIX}${e.group}#`))) return settle('refused', 'question « relance: » déjà levée')
    // Une fois par groupe et par surveillance : une relance déjà partie (son résultat gardé par cette mission) suffit,
    // même si le groupe, revenu de nouveau, porte une nouvelle question. Illisible : rien ne part, réessayé.
    const done = await readNightResults($, root, run.id)
    if (done.state !== 'read') return 'retry'
    if (done.results.some(r => r.watch === e.watch && r.act === 'relaunch' && r.group === e.group && r.result === 'applied')) return settle('refused', 'groupe déjà relancé pendant cette surveillance')
  }
  const extra: ForcedPair[] = []
  if (e.act === 'force') {
    // Chaque retenue du groupe, revérifiée à cet instant : toutes levées pour ce seul lancement, ou rien.
    const pairs = e.awaited ?? []
    const dead = await deadSinceOf($, board, pairs.map(a => a.run))
    const holds = holdsHere(board).filter(h => h.held === e.group)
    for (const a of pairs) {
      const holder = board.runs.find(r => r.id === a.run)
      if (!holder || holder.archivedAt !== undefined || isOpenMission(holder)) return settle('refused', 'mission qui retient ouverte quelque part, ou absente')
      const since = dead(a.run, a.group)
      if (since === undefined || now - since <= NIGHT_DEAD_MS) return settle('refused', 'worker qui retient sans signe sûr de fin depuis plus de 30 minutes')
      extra.push({ held: e.group, run: a.run, group: a.group, ...(a.on ? { on: a.on } : {}) })
    }
    // Une retenue que le geste ne nomme pas (née depuis) : rien ne part ; aucune retenue nommée encore là : déjà levée.
    if (holds.some(h => !pairs.some(a => a.run === h.run && a.group === h.group))) return settle('refused', 'une autre retenue tient le groupe')
    if (!holds.some(h => pairs.some(a => a.run === h.run && a.group === h.group))) return settle('refused', 'retenue déjà levée')
  }
  // Revérifiée juste avant l'envoi : une surveillance arrêtée pendant la préparation n'envoie rien.
  const isStillOnNow = async (): Promise<boolean | null> => {
    const again: Board | null = await read($, boardAtom)
    const read2 = await readNight($, root)
    // Une lecture ratée ne dit rien : rien ne part, rien ne se note, la relecture suivante réessaie.
    if (again === null || read2.state === 'unread') return null
    return nightValidity(read2, again.coo, await $.clock.now(), e.watch).ok
  }
  // Une relecture qui lève vaut une lecture ratée (null) : sans cela, l'exception passerait par l'annulation des liens de
  // `launchCooGroups`, qui note l'entrée, et le geste serait consommé au lieu d'être réessayé.
  const isStillOn = async (): Promise<boolean | null> => {
    try {
      return await isStillOnNow()
    } catch {
      return null
    }
  }
  const out = await launchCooGroups($, run.id, [e.group], () => noteApplied($, run.id, e.id), extra, { root, run: run.id, entry: e }, isStillOn)
  if (out === 'retry') return 'retry'
  const why = out === 'sent' ? 'groupe lancé' : out === 'none' ? 'le plan ou une retenue ne le fait plus partir' : out === 'stopped' ? 'surveillance arrêtée avant l’envoi' : 'texte non entré'
  await quietly(() => writeNightResult($, root, run.id, e, out === 'sent' ? 'applied' : 'refused', why))
  return 'done'
}

/**
 * Allume la surveillance, par le seul titulaire du siège : un clic « Confirmer », ou l'appel de l'outil dans le
 * tour de `/flow-board:nuit`. Une surveillance encore valide n'est pas remplacée ; un enregistrement illisible
 * n'est jamais écrit par-dessus ; une écriture ratée n'allume rien.
 */
const startNight = ($: any, how: NightWatch['how']): Promise<{ out: 'on' | 'already' | 'unread' | 'not-seat' | 'board-unread' | 'failed'; until?: number }> =>
  nightQueued(
    $,
    async () => {
      nightAsk = false
      const seat = await seatForWrite($)
      if (!seat.ok) return { out: seat.why === 'unread' ? ('board-unread' as const) : ('not-seat' as const) }
      const root = seat.local.root
      const got = await readNight($, root)
      nightNow = got
      if (got.state === 'unread') return { out: 'unread' as const }
      const now = await $.clock.now()
      const merged = mergeSeat(seat.local.coo, seat.stored?.coo)
      if (got.state === 'read' && nightValidity(got, merged, now).ok) return { out: 'already' as const, until: got.watch.until }
      // Un siège muet depuis plus de 10 minutes (le poste sort de veille) : la surveillance s'arrêterait aussitôt.
      if (isSeatGap(merged, now)) return { out: 'failed' as const }
      const here = await hereId($)
      const watch = newNightWatch(newNightId(now, Math.random()), normRoot(root), here, soundSeat(merged)!.at, now, how)
      if (!(await putNight($, root, watch))) return { out: 'failed' as const }
      // Relue : seule une surveillance qui s'est écrite telle quelle vaut allumée.
      const back = await readNight($, root)
      nightNow = back
      if (back.state !== 'read' || back.watch.id !== watch.id) return { out: 'failed' as const }
      await logNight($, root, { at: now, watch: watch.id, act: 'start', why: how === 'click' ? 'clic « Confirmer »' : `/${NIGHT_SKILL} tapé`, result: `allumée jusqu’à ${hhmmOf(watch.until)}` })
      return { out: 'on' as const, until: watch.until }
    },
    { out: 'failed' as const },
  )

/**
 * Arrête la surveillance allumée par cette discussion, par le seul titulaire du siège : l'enregistrement est
 * réécrit « éteinte », et le journal le note. Sans siège, rien ne s'écrit : la surveillance ne vaut plus chez qui
 * la lit (la validité y est vérifiée). Rend `stopped` (elle vient de s'arrêter), `none` (aucune surveillance
 * allumée par cette discussion, ou le siège n'est plus à elle : sa surveillance ne vaut plus), `unread`
 * (l'enregistrement ne se lit pas : il vaut éteinte, rien ne s'écrit par-dessus) ou `failed` (l'arrêt n'a pas pu
 * s'écrire : fichier des missions illisible, écriture ratée, délai dépassé).
 */
const stopNight = ($: any, why: NightStop): Promise<NightStopOut> =>
  nightQueued(
    $,
    async () => {
      nightAsk = false
      const seat = await seatForWrite($)
      if (!seat.ok) return seat.why === 'unread' ? ('failed' as const) : ('none' as const)
      const root = seat.local.root
      const got = await readNight($, root)
      nightNow = got
      if (got.state === 'unread') return 'unread' as const
      if (got.state !== 'read' || got.watch.by !== (await hereId($))) return 'none' as const
      const now = await $.clock.now()
      // Passée (heure de fin), l'arrêt garde sa vraie cause.
      const cause: NightStop = now >= got.watch.until ? 'ended' : why
      if (!(await putNight($, root, nightOff(normRoot(root), got.watch.id, now, cause)))) return 'failed' as const
      nightNow = await readNight($, root)
      await logNight($, root, { at: now, watch: got.watch.id, act: 'stop', why: NIGHT_STOP_FR[cause], result: 'arrêtée' })
      $.ui.invalidate('ui.render')
      return 'stopped' as const
    },
    'failed' as const,
  )

/**
 * Les groupes que la vague d'une mission propose (`cooWaveOf`), chacun avec l'heure où ce poste l'a vu proposé la
 * première fois ; un groupe qui part ou n'est plus proposé en sort.
 */
let nightWaveSeen: { run: string; group: string; at: number }[] = []

/**
 * Les groupes de la vague en cours qui ne partent pas : proposés depuis 10 minutes sans départ, comme un groupe
 * « pas parti » d'une vague lancée (`WAVE_TTL_MS`) ; un groupe tout juste proposé part d'ordinaire de lui-même.
 */
const nightWaveDue = (board: Board, now: number, isTick: boolean): ((runId: string) => string[]) => {
  const seen = cooWaveOf(board, now).next.flatMap(m => m.groups.map(group => ({ run: m.id, group, at: nightWaveSeen.find(x => x.run === m.id && x.group === group)?.at ?? now })))
  // Seule la relecture de 5 s tient la mémoire : un relevé ou un appel sur une autre copie du fichier ne la remet pas à zéro.
  if (isTick) nightWaveSeen = seen
  return runId => seen.filter(x => x.run === runId && now - x.at >= WAVE_TTL_MS).map(x => x.group)
}

/**
 * Le dernier signe sûr qu'a laissé au relais le worker de chaque groupe des missions ouvertes nulle part qui
 * retiennent un groupe : la fin de sa session, ou son compte rendu final, le plus récent des deux. Un relais
 * illisible ne donne aucun signe : rien ne se force sur une supposition.
 */
const nightDeadSince = ($: any, board: Board, views: readonly NightMissionView[]): Promise<(mission: string, group: string) => number | undefined> =>
  deadSinceOf($, board, views.flatMap(v => v.holds.map(h => h.mission)).filter(id => views.some(v => v.id === id && !v.isOpen)))

/**
 * Les blocages des missions en auto relevés à l'instant, chacun avec le geste de nuit qui le lève ; le verdict du
 * signal de vie de chaque mission lu à l'instant (`livenessNowOf`), sauf `isBlind` (la note d'une réouverture, qui ne
 * refuse jamais sur le verdict : les blocages d'avant le signal de vie).
 */
const nightBlocksNow = async ($: any, board: Board, now: number, isTick = false, isBlind = false): Promise<NightBlock[]> => {
  const liveness = isBlind ? undefined : await livenessNowOf($, claudeHome($), board, now)
  const views = nightViewsOf(board, { waveDue: nightWaveDue(board, now, isTick), forces: id => forcesFor(coordLive, id), plans: id => planWaitsOf(coordLive, id), ...(liveness ? { liveness } : {}) })
  return nightBlocks(views, await nightDeadSince($, board, views), now)
}

/** Les réveils de nuit envoyés d'ici : leur surveillance, les ensembles de blocages signalés, l'heure du dernier. */
let nightWake: NightWakes | null = null

/**
 * Le COO relit sa surveillance toutes les 5 s, pour la vue et le bandeau ; arrivée à son heure de fin, allumée
 * ici, il l'arrête. Hors du siège, rien n'est relu ni écrit. Pendant une surveillance valide, il réveille sa
 * discussion par le texte fixe du réveil quand il voit un ensemble de blocages nouveau (`isNightWakeDue`).
 */
const watchNight = async ($: any, board: Board) => {
  const now = await $.clock.now()
  const here = await hereId($)
  if (board.delegate || activeRun(board) || seatState(board.coo, here, now) !== 'mine') {
    if (nightNow !== null) $.ui.invalidate('ui.render')
    nightNow = null
    return
  }
  if (personStopDue && (await stopNight($, 'person')) !== 'failed') personStopDue = false
  const before = JSON.stringify(nightNow)
  const got = await readNight($, board.root)
  nightNow = got
  if (got.state === 'read' && got.watch.by === here && now >= got.watch.until) await stopNight($, 'ended')
  if (JSON.stringify(nightNow) !== before) $.ui.invalidate('ui.render')
  await quietly(() => copyNightResults($, board))
  await quietly(() => logNightCuts($, board))
  const watch = nightNow?.state === 'read' && nightShown(board, now) ? nightNow.watch.id : null
  // Hors surveillance, la mémoire de la vague s'efface : une surveillance suivante recompte ses 10 minutes.
  if (watch === null) nightWaveSeen = []
  if (watch === null || isTurnOpen) return
  const blocks = await nightBlocksNow($, board, now, true)
  noteAutoReopens(watch, blocks)
  // Dans l'app (une surface vue, hors du CLI), une mission à rouvrir reste pour le matin : le journal le note, une
  // fois par surveillance et mission, pour le résumé du matin. Avant tout dessin, la surface n'est pas connue : rien.
  if (lastSurface !== undefined && !isCliHere()) {
    for (const b of blocks.filter(x => x.act === 'reopen' && !appRefusedHere.has(`${watch}:${x.mission}`))) {
      const out = await logNight($, board.root, { at: now, watch, act: 'reopen', mission: b.mission, why: NIGHT_APP_MORNING, result: 'refused' }, lines => isReopenLogged(nightLogOf(lines, watch), b.mission, true))
      if (out !== 'failed') appRefusedHere.add(`${watch}:${b.mission}`)
    }
  }
  // Une réouverture que cette discussion ne peut pas lancer (hors du CLI) ne la réveille pas.
  const print = nightBlocksPrint(isCliHere() ? blocks : blocks.filter(b => b.act !== 'reopen'))
  if (!isNightWakeDue({ watch, isTurnOpen, print, last: nightWake, now })) return
  // Noté avant l'envoi (une relecture qui repasse pendant l'envoi ne le refait pas), retiré s'il n'est pas entré.
  const wakes = nightWake
  nightWake = withNightWake(wakes, watch, print, now)
  let isIn = false
  await quietly(async () => {
    const r = await modSubmit($, { text: NIGHT_WAKE_TEXT })
    isIn = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
  })
  if (!isIn) nightWake = wakes
}

/** Un message de la personne a demandé l'arrêt, qui n'a pas pu s'écrire : il se refait, et la surveillance ne vaut plus ici. */
let personStopDue = false

/** La surveillance que montrent la vue et le bandeau : allumée et encore valide d'après le siège d'ici. */
const nightShown = (board: Board, now: number): { until: number } | undefined => {
  if (nightNow?.state !== 'read' || personStopDue || nightHold) return undefined
  return nightValidity(nightNow, board.coo, now).ok ? { until: nightNow.watch.until } : undefined
}

/** `coordinate.nightOn` : seulement dans le tour ouvert par `/flow-board:nuit` tapé par la personne. */
const recordNightOn = async ($: any): Promise<string> => {
  if (nightArm?.phase !== 'started') return `Refused: the night watch can be switched on only in the turn opened by /${NIGHT_SKILL} typed by the user (or by « 🌙 Surveillance de nuit » in the Coordination view); nothing written.`
  const { out, until } = await startNight($, 'command')
  if (out === 'on') return `Night watch on until ${hhmmOf(until!)} (local time); the user's next message here stops it. Tell the user so.`
  if (out === 'already') return `The night watch is already on, until ${hhmmOf(until!)} (local time): nothing replaced.`
  if (out === 'unread') return 'Not switched on: the night watch record could not be read; nothing is written over it.'
  if (out === 'not-seat') return 'Not switched on: this discussion does not hold the COO seat.'
  if (out === 'board-unread') return `Not switched on: ${SEAT_UNREAD}`
  return 'Not switched on: the night watch could not be written; the user can click « 🌙 Surveillance de nuit » again.'
}

/** Le toast d'un allumage par « Confirmer ». */
const nightClickToast = (out: Awaited<ReturnType<typeof startNight>>): string => {
  if (out.out === 'on') return `🌙 Surveillance de nuit allumée jusqu’à ${hhmmOf(out.until!)}.`
  if (out.out === 'already') return `🌙 Surveillance de nuit déjà allumée, jusqu’à ${hhmmOf(out.until!)}.`
  if (out.out === 'unread') return '🌙 Surveillance de nuit illisible : rien n’est allumé ni écrit par-dessus.'
  if (out.out === 'not-seat') return '◆ Cette discussion ne tient plus le siège du COO : rien n’est fait.'
  if (out.out === 'board-unread') return `◆ ${SEAT_UNREAD}`
  return '🌙 Surveillance de nuit non allumée : l’écriture a échoué, reclique.'
}


/** Les écritures du COO, une à la fois et dans l'ordre : chacune relit le fichier que la précédente a écrit. */
let coordChain: Promise<unknown> = Promise.resolve()

/**
 * Écrit le fichier de coordination, par le seul titulaire du siège, relu juste avant (et relu encore
 * juste avant l'écriture elle-même). Le fichier est relu d'abord : illisible, rien ne s'écrit (sa copie
 * est gardée) ; les entrées des missions effacées partent ; `change` ajoute (null : rien à ajouter) ; une
 * écriture qui perdrait une autre entrée est refusée. `fresh` : la personne a cliqué « Repartir d'un
 * fichier neuf » sur un fichier illisible ; seulement s'il l'est encore.
 */
const writeCoordination = ($: any, change: (entries: unknown[], stored: Board | null) => unknown[] | null, fresh = false, isReleased: (raw: unknown) => boolean = () => false): Promise<CoordWrite> => {
  const run = async (): Promise<CoordWrite> => {
    const seat = await seatForWrite($)
    if (!seat.ok) return seat.why === 'unread' ? 'board-unread' : 'not-seat'
    const root = seat.local.root
    const got = await readCoordination($, root)
    if (got.state === 'unread' && !fresh) {
      const aside = await keepCoordAside($, root, got.text)
      coordNow = { state: 'unread', ...((aside ?? coordAside?.place) ? { aside: aside ?? coordAside?.place } : {}), count: 0 }
      return 'unread'
    }
    if (fresh && got.state !== 'unread') return 'none'
    // Repartir de zéro seulement sur un texte relu à l'instant, et une fois sa copie gardée à côté (sur le poste ou dans `$.store`).
    if (fresh && (await keepCoordAside($, root, got.text)) === undefined) return 'failed'
    const before = got.state === 'read' ? got.file.entries : []
    const erased = await erasedRunsOf($, [seat.local, seat.stored])
    const present = new Set([...seat.local.runs, ...(seat.stored?.runs ?? [])].map(r => r.id))
    const isGone = (id: string): boolean => erased.has(id) && !present.has(id)
    const base = withoutGone(before, isGone)
    const added = change(base, seat.stored)
    if (added === null && base.length === before.length && !fresh) return 'none'
    const after = added ?? base
    if (!fresh && !keepsEntries(before, after, isGone, isReleased)) return 'refused'
    if (after.length > COORD_MAX && after.length > base.length) return 'full'
    // Le siège relu une dernière fois : une reprise faite pendant la relecture arrête l'écriture.
    const last = await seatForWrite($)
    if (!last.ok) return last.why === 'unread' ? 'board-unread' : 'not-seat'
    const file = { v: 1, root: normRoot(root), entries: after }
    try {
      const path = coordinationPath($, root)
      if (path) await $.fs.write(path, JSON.stringify(file))
      else await $.store.set(coordinationStoreKey(root), file)
    } catch {
      return 'failed'
    }
    coordNow = { state: 'read', count: after.length }
    return 'ok'
  }
  const next = coordChain.then(run, run)
  coordChain = next.catch(() => undefined)
  return next
}

/** Le COO relit son fichier toutes les 5 s : sa lecture pour la vue et le relevé ; les entrées des missions effacées en partent. */
const watchCoordination = async ($: any, board: Board, isTick = false) => {
  if (seatState(board.coo, await hereId($), await $.clock.now()) !== 'mine') {
    coordNow = null
    // La liste relue pendant le siège ne sert plus : rien ne se fonde sur une copie figée (vue, coches, relevé).
    waitlistNow = null
    waitlistWhereNow = null
    forgetPluginPistes()
    return
  }
  // Les missions qui attendent la personne : une notification par attente, que le fichier de coordination se lise ou non.
  await quietly(() => notifyWaiting($, board))
  // La liste d'attente des rétros ne dépend pas du fichier de coordination : appliquée même quand il ne se lit pas.
  await quietly(() => applyWaitlist($))
  // Les pistes pour mathis-plugins, dans leur fichier à part, par leur seul écrivain (la liste d'attente n'y touche pas).
  await quietly(() => applyPluginPistesHere($, board.root))
  // L'ancien état des cartes de cette discussion copié dans la liste avant toute pose de carte du relevé (D2).
  const isCopied = isTick && (await surveyCards($).catch(() => 'failed')) === 'ok'
  // Les pistes des missions « Pistes de rétro » finies : après les boîtes, sur la liste qu'elles viennent d'écrire.
  if (isCopied) await quietly(() => finishPistesMissions($))
  // La carte de rétro de chaque mission close qui y a droit, livrée ou non : sur le fichier des missions relu (le tick
  // n'appelle ce relevé qu'après une lecture réussie), sans dépendre du fichier de coordination.
  if (isCopied) await quietly(() => offerDueRetros($, board))
  // La fin des rétros lancées par leur carte : après l'application des boîtes (les marques relues dans la liste).
  if (isTick) await quietly(() => finishRetros($, board))
  // La présence du dépôt distant, avant ce qui en dépend (les boîtes dues, la carte de livraison) : le COO n'a pas de mission dont la minuterie la relirait.
  await quietly(() => watchRemote($))
  const got = await readCoordination($, board.root)
  if (got.state === 'unread') {
    const aside = await keepCoordAside($, board.root, got.text)
    coordNow = { state: 'unread', ...((aside ?? coordAside?.place) ? { aside: aside ?? coordAside?.place } : {}), count: 0 }
    // Illisible : aucun forçage ne s'applique, comme chez les managers.
    coordLive = []
    return
  }
  const entries = got.state === 'read' ? got.file.entries : []
  coordNow = { state: got.state, count: entries.length }
  // Relu de nouveau : la copie d'un illisible d'avant ne se montre plus.
  coordAside = null
  const erased = await erasedRunsOf($, [board])
  coordLive = liveEntries(entries, id => erased.has(id))
  coordRawNow = entries
  coordPlanBad = entries.some(e => isPlanEntry(e) && soundEntry(e) === null)
  // Les rapports à valider, relus avec le fichier : la vue montre la version que ce clic validera.
  await quietly(() => watchReports($, board))
  // Les décisions nouvelles des missions, que le Claude du COO compare ; une opposition dont la mission est close ou archivée passe à l'autre.
  await quietly(() => watchDecisions($, board))
  await quietly(() => carryContradictions($, board))
  // La livraison : ce que la carte dira avant le clic, puis l'étape suivante d'une livraison armée ici.
  await quietly(() => measureDeliveryPreview($, board))
  // Les commits hors mission sur les fichiers des groupes en cours (décision R6 (a) de la rétro « Coordinateur de parcours »).
  await quietly(() => measureOutsideCommits($, board))
  if (isTick) await quietly(() => continueDelivery($))

  // Son contexte lourd et rien n'attend la personne : le COO se compacte, sur le fichier relu à l'instant (illisible,
  // on ne sait pas si une vague se lance : jamais) ; seulement à la relecture des 5 s, jamais pendant l'envoi d'un
  // message (le tour n'est pas encore ouvert, Claude n'est déjà plus au repos).
  if (isTick) await quietly(() => watchCooCompaction($, board))
  // Le plan du projet, d'office pour les missions en auto.
  await quietly(() => applyPlanToAuto($, board))
  // Les boîtes « À reprendre » : marques des déclarations recopiées, libération de celles qu'aucune boîte ne porte plus.
  await quietly(async () => {
    boxesNow = await watchBoxes($, board, coordLive)
    boxesNowAt = await $.clock.now()
  })
  // Le pas à pas du rangement, au repos, sur les boîtes relues juste avant : la tâche suivante, ou le jugement de la précédente relu de nouveau.
  if (isTick) void quietly(() => stepNow($))
  // Les clôtures ratées de la dernière livraison poussée : reprises à chaque relevé, jusqu'à ce qu'elles tiennent.
  await quietly(() => withDeliveryLock(() => catchUpCloses($, board)))
  if (entries.length === 0) return
  const present = new Set(board.runs.map(r => r.id))
  // Une demande de clôture dont la mission est passée en pause ou close entre-temps : le COO la clôt lui-même,
  // sans l'archiver ni la marquer livrée sans livraison. D'après le fichier des missions relu
  // (pas la copie d'ici : une clôture dont l'écriture a raté s'y réécrit).
  const { board: stored, isUnread } = await readStored($, board.root)
  if (isUnread) return
  for (const e of liveEntries(entries, id => erased.has(id))) {
    if (e.kind !== 'close') continue
    const run = (stored ?? board).runs.find(r => r.id === e.run)
    if (e.doneAt !== undefined || !run || run.archivedAt !== undefined || run.status === 'active' || isCloseApplied(run, e)) continue
    const out = await closeIdle($, e.run, e.delivered, e.report)
    if (out === 'unwritten' || out === 'not-seat') return
  }
  // Les demandes faites sont notées : seulement d'après le fichier des missions relu à l'instant (une clôture
  // restée dans la mémoire d'ici, son écriture ratée, ne lève jamais la demande) ; elles ne s'appliquent plus,
  // même à une mission reprise ensuite.
  const local = ((await read($, boardAtom)) as Board | null)?.runs ?? []
  const now = await $.clock.now()
  const isDue = entries.some(e => isEntryGone(e, id => erased.has(id) && !present.has(id))) || markClosesDone(entries, e => isCloseOver(local, e), now) !== null
  if (isDue) await writeCoordination($, (base, stored) => markClosesDone(base, e => isCloseOver(stored?.runs ?? [], e), now))
}

/**
 * Le rattrapage des clôtures d'une livraison, à chaque relevé du COO : les missions de la dernière livraison
 * poussée (son état gardé, qui survit à `/reload-plugins`), sur leur rapport livré, dont la livraison a encore
 * quelque chose à clore et qui ne sont pas archivées, se closent comme livrées (invariant des missions livrées,
 * qui tient ainsi après une écriture ratée, un fichier illisible ou une discussion morte avant d'appliquer son
 * entrée) : active nulle part, par le mod du COO sur le fichier relu à l'instant ; active ailleurs, par une
 * entrée `close`, réécrite seulement quand aucune n'attend encore (une seule). Une clôture ratée en fin de
 * livraison laisse aussi son entrée, que le relevé reprend même une fois une autre livraison partie. Une mission livrée puis reprise,
 * ou dont le travail a été relancé depuis (en cours ou fini : `isReportShipped`), n'est jamais reprise ; une
 * mission reprise avant que sa clôture ait tenu l'est (invariant : « qu'elle soit ouverte, en pause ou reprise »). Rien ne
 * s'écrit pour une mission dont la livraison n'a plus rien à clore : deux relevés de suite n'écrivent rien au second.
 */
const catchUpCloses = async ($: any, board: Board) => {
  const last = await readDelivery($, board.root ?? '')
  if (!last || last === 'unread' || !isPushed(last)) return
  const { board: stored, isUnread } = await readStored($, board.root)
  if (isUnread) return
  const runs = (stored ?? board).runs
  const result = deliveredResultOf(last)
  for (const m of last.missions) {
    const run = runs.find(r => r.id === m.id)
    if (!run || run.archivedAt !== undefined || isDeliveryOver(run) || !isReportShipped(run, m.validatedAt)) continue
    if (run.status !== 'active') {
      const out = await closeIdle($, run.id, result, m.validatedAt)
      if (out === 'unwritten' || out === 'not-seat') return
      continue
    }
    if (isDeliveryWaiting(coordLive, run)) continue
    const now = await $.clock.now()
    const written = await writeCoordination($, entries => (isDeliveryWaiting(entries, run) ? null : [...entries, { id: newEntryId(now, Math.random()), kind: CLOSE_KIND, run: run.id, at: now, delivered: result, report: m.validatedAt }]))
    if (written === 'ok') await wakeManager($, run.id)
  }
}

/**
 * Les missions qu'une clôture demandée (une entrée `close` du fichier de coordination pas encore faite) ou la livraison
 * visent encore (`ArchiveScope.held`) : la livraison ouverte, ou la dernière poussée dont la clôture comme livrée n'est
 * pas encore écrite (`isDeliveryOver` faux), sauf une mission relancée depuis le rapport livré, que cette livraison ne
 * vise plus (`deliveryHeldIds`). « ✓ Archiver » ne les archive pas sans livraison : archivée, une mission
 * n'est plus close comme livrée (le rattrapage et `closeIdle` la sautent). `isFresh` : le fichier de coordination relu
 * à l'instant (au clic), sinon la dernière lecture du relevé (l'affichage ; une entrée écrite depuis fait différer
 * l'empreinte, et le clic n'archive rien). La mission que montre la discussion du COO y est aussi (jamais archivée par
 * ces boutons). Dans le doute (l'état de la livraison ou le fichier de coordination illisibles, ou pas encore lus),
 * toutes les missions du board.
 */
const archiveHeldOf = async ($: any, board: Board, isFresh = false): Promise<Set<string>> => {
  const all = new Set(board.runs.map(r => r.id))
  const d = await readDelivery($, board.root ?? '')
  if (d === 'unread') return all
  let entries: readonly unknown[]
  if (isFresh) {
    const got = await readCoordination($, board.root ?? '')
    if (got.state === 'unread') return all
    entries = got.state === 'read' ? got.file.entries : []
  } else {
    if (coordNow === null || coordNow.state === 'unread') return all
    entries = coordLive
  }
  const closes = liveEntries(entries, () => false).flatMap(e => (e.kind === 'close' && e.doneAt === undefined ? [e.run] : []))
  // La mission que montre la discussion du COO : `archiveAwaiting` ne l'archive jamais, la vue ne la montre donc pas.
  const shown = board.activeId ? [board.activeId] : []
  return new Set([...closes, ...deliveryHeldIds(d, board.runs), ...shown])
}

/**
 * Clôt, par le mod du COO, une mission qui n'est active nulle part (en pause, ou close sans sa livraison
 * marquée) : comme livrée avec le résultat d'une livraison (`closeDelivered`), sinon close seule (`closeIdleRun`,
 * sans marque de livraison) ; jamais archivée (invariant des missions livrées). Sur le fichier des missions relu à l'instant et fusionné
 * (jamais sur la seule copie d'ici, qui pourrait la croire encore en pause), le siège relu juste avant ; une
 * mission redevenue active sur ce fichier n'est pas touchée (pas d'écritures croisées) : elle passe par l'entrée
 * `close`. Rend ce qui s'est passé ; `closed` seulement une fois le fichier écrit.
 */
const closeIdle = async ($: any, id: string, delivered?: DeliveredResult, report?: number): Promise<'closed' | 'already' | 'stale' | 'active' | 'absent' | 'unwritten' | 'not-seat'> => {
  if (!(await pull($))) return 'unwritten'
  if (!(await seatForWrite($)).ok) return 'not-seat'
  const now = await $.clock.now()
  let seen = 'absent' as 'closed' | 'already' | 'stale' | 'active' | 'absent'
  await commit($, b => {
    const r = b.runs.find(x => x.id === id)
    // `stale` : du travail relancé depuis la livraison, que sa clôture ne marque pas livré.
    seen = !r ? 'absent' : delivered && !isReportShipped(r, report) ? 'stale' : r.archivedAt !== undefined || isCloseApplied(r, { delivered, report }) ? 'already' : r.status === 'active' ? 'active' : 'closed'
    return seen !== 'closed' ? null : delivered ? closeDelivered(b, id, now, delivered) : closeIdleRun(b, id, now)
  })
  if (seen === 'active' || seen === 'absent' || seen === 'stale') return seen
  // Déjà close ici (une écriture d'avant a raté) : la sauvegarde la porte au fichier.
  return (await saveNow($)) ? seen : 'unwritten'
}


let coordSeen: CoordSeen | null = null

/**
 * Relit le fichier de coordination pour la mission portée ici. Devenu illisible : la personne le voit
 * (toast, bandeau) ; relu de nouveau : l'auto, retenu pendant ce temps, décide de nouveau.
 */
const refreshCoordSeen = async ($: any, board: Board): Promise<CoordSeen> => {
  const got = await readCoordination($, board.root)
  const was = coordSeen?.state
  if (got.state === 'unread') {
    // Le fichier existe et ne se lit pas comme le fichier de ce projet (écriture coupée, retouche) : un plan y était peut-être.
    coordSeen = { state: 'unread', isThere: got.why !== READ_FAILED }
    if (was !== 'unread') {
      $.ui.toast(`◆ ${COORD_UNREAD}`)
      $.ui.invalidate('ui.render')
    }
    return coordSeen
  }
  const erased = await erasedRunsOf($, [board])
  const wasPlanBad = isPlanUnreadHere(board)
  coordSeen = { state: 'read', entries: got.state === 'read' ? liveEntries(got.file.entries, id => erased.has(id)) : [], raw: got.state === 'read' ? got.file.entries : [] }
  // Le plan du projet de nouveau lisible (son entrée hors forme réparée) : l'auto, retenu pendant ce temps, décide de nouveau.
  if (!wasPlanBad && isPlanUnreadHere(board)) $.ui.invalidate('ui.render')
  if (was !== 'unread' && wasPlanBad && !isPlanUnreadHere(board)) {
    $.ui.invalidate('ui.render')
    scheduleAutoTurn($)
  }
  if (was === 'unread') {
    $.ui.invalidate('ui.render')
    scheduleAutoTurn($)
  }
  return coordSeen
}


/**
 * Les coupures de l'auto (`cutAuto`) qui visent la mission portée ici, appliquées une fois chacune dans cette
 * discussion : l'auto s'éteint (`cutAutoOf`), raison « coupé par toi » ou « coupé par le COO ». Une coupure sans
 * effet (auto déjà éteint, ou rallumé après elle) se note appliquée ; une coupure qui ne s'est pas écrite ici se
 * réessaie à la relecture suivante. Une coupure ne fait qu'éteindre : aucun chemin d'ici n'allume l'auto.
 * Rend vrai quand l'auto de la mission vient d'être coupé.
 */
const applyCuts = async ($: any, runId: string, entries: readonly CoordEntry[], applied: ReadonlySet<string>): Promise<boolean> => {
  let isCut = false
  for (const e of pendingCutsFor(entries, runId, applied, await $.clock.now())) {
    const now = await $.clock.now()
    const why = e.by === 'coo' ? AUTO_STOPS.coo : AUTO_STOPS.click
    const fx = await commit($, b => cutAutoOf(b, e.run, why, e.at, now))
    const after = ((await read($, boardAtom)) as Board | null)?.runs.find(r => r.id === e.run)
    // Toujours à couper (l'écriture d'ici n'a pas abouti) : la relecture suivante réessaie.
    if (after && isCutDue(after, why, e.at)) continue
    // Un clic (« coupé par toi ») est un geste, comme « Couper l'auto » dans la mission : aucun signal ; une coupure du COO
    // est une pause, et la mission t'attend, comme après toute pause posée par le mod.
    if (fx) {
      isCut = true
      if (e.by === 'coo') await afterAutoPause($, fx)
      await saveNow($)
    }
    await noteApplied($, runId, e.id)
  }
  return isCut
}

/**
 * Le manager relit le fichier toutes les 5 s et applique, une fois, ce qui vise la mission portée ici.
 * Une lecture ratée n'applique rien et ne lève rien.
 */
const applyCoordination = async ($: any, board: Board) => {
  const run = board.delegate ? null : activeRun(board)
  // Les traces de consignes reçues qui restent à écrire, de toute mission (sortie d'ici, ou une autre devenue active) : une trace n'envoie rien.
  if (instructTraceDue.size > 0) await quietly(() => writeInstructTraces($))
  if (!run) {
    coordSeen = null
    return
  }
  const seen = await refreshCoordSeen($, board)
  if (seen.state === 'unread') return
  const entries = seen.entries
  const applied = await readApplied($, run.id)
  if (!applied) return
  // Les coupures de l'auto demandées chez le COO, d'abord : rien ne part d'après un auto qu'on a coupé.
  await quietly(() => applyCuts($, run.id, entries, applied))
  // Les vagues lancées chez le COO : ce mod lance lui-même ses groupes, une fois, s'ils partent toujours.
  // Un seul message du mod par relecture : le suivant attend la prochaine, une fois le tour du premier ouvert.
  const sends = modSends
  await quietly(() => applyWaves($, run.id, entries, applied))
  // Les gestes de nuit du COO : chacun revérifié ici avant de partir.
  if (modSends === sends) await quietly(() => applyNight($, run.id, entries, applied))
  // Les réponses et les gestes relayés par le COO : une fois chacun, sur la question au même texte.
  if (modSends === sends) await quietly(() => applyRelays($, run.id, entries, applied))
  // Les consignes transmises par le COO : une fois chacune, par un message que compose le mod.
  if (modSends === sends) await quietly(() => applyInstructs($, run.id, entries, applied))
  else await quietly(() => writeInstructTraces($))
  // Les oppositions relevées par le COO dont cette mission a décidé en second : une question bloquante, une fois.
  await quietly(() => applyContradictions($, run.id, entries, applied))
  if (modSends === sends) await quietly(() => applyPicks($, run.id, entries, applied))
  for (const entry of pendingFor(entries, run.id, applied)) {
    if (entry.kind === 'close') {
      const now = await $.clock.now()
      // Avec le résultat d'une livraison : close comme livrée ; sans lui (le geste « clore » du COO) : close seule,
      // par `finishActive`. Jamais archivée (invariant des missions livrées).
      const delivered = entry.delivered
      await commit($, b => {
        const target = b.runs.find(r => r.id === entry.run)
        if (b.activeId !== entry.run || !target || isCloseApplied(target, entry)) return null
        return delivered ? closeDelivered(b, entry.run, now, delivered) : finishActive(b, now)
      })
      const after: Board | null = await read($, boardAtom)
      const target = after?.runs.find(r => r.id === entry.run)
      // Notée appliquée une fois faite ici (ou déjà faite, ou la mission archivée entre-temps) : l'écriture du
      // fichier des missions suit, et se refait à chaque sauvegarde tant qu'elle rate ; la mission n'étant plus
      // active ici, l'entrée ne se rejoue pas.
      if (!target || target.archivedAt !== undefined || isCloseApplied(target, entry)) {
        await noteApplied($, run.id, entry.id)
        await saveNow($)
      }
    }
  }
}

/** Une vague lancée chez le COO en cours d'application ici : la relecture des 5 s suivante attend. */
let isApplyingWave = false

/**
 * Lance d'ici, en envoyant le texte (comme l'auto), les groupes `groups` de la mission portée ici que le plan et
 * les retenues font toujours partir, relus juste avant (`extra` : une paire levée pour ce seul calcul) ; `mark`
 * note l'entrée appliquée, avant l'envoi. Rend `retry` (rien n'est fait ni noté : la relecture suivante
 * réessaie), `none` (aucun ne part plus, ou un texte refusé : noté), `sent` (parti), `stopped` (un geste de nuit
 * dont la surveillance ne vaut plus juste avant l'envoi, `isStillOn` : noté, rien ne part) ou `{ dropped }` (noté,
 * mais le moteur n'a pas fait entrer le texte, ou la préparation a levé une exception : les liens que cet appel a posés
 * sont annulés ; ceux qu'une annulation n'a pas défaits, dans `stuck`). `night` : le geste de nuit d'où il part, que l'app Desktop peut refuser (`refusedLaunch`).
 */
const launchCooGroups = async (
  $: any,
  runId: string,
  groups: readonly string[],
  mark: () => Promise<unknown>,
  extra: readonly ForcedPair[] = [],
  night?: NonNullable<typeof autoLaunch>['night'],
  isStillOn?: () => Promise<boolean | null>,
): Promise<'retry' | 'none' | 'sent' | 'stopped' | { dropped: string[]; stuck?: StuckLinks; unread?: string[] }> => {
  // Le plan illisible ici : rien ne part, sans un mot (personne n'a cliqué ici ; la carte « Ensuite » le dit déjà),
  // et la relecture suivante réessaie.
  if (isPlanUnreadHere(await read($, boardAtom))) return 'retry'
  // Le plan et les retenues relus juste avant ; illisibles, rien ne part, et la relecture suivante réessaie.
  const held = await launchHolds($, groups, true, true)
  if (held === null || isTurnOpen) return 'retry'
  const board: Board | null = await read($, boardAtom)
  const run = board ? activeRun(board) : null
  if (!board || !run || run.id !== runId || !isSafeId(run.id)) return 'retry'
  // Ce que la carte « Ensuite » proposerait maintenant (plan, retenues, groupes déjà partis de la mission compris) :
  // seuls les groupes demandés qu'elle propose encore partent.
  const outside = holdMapOf(holdsHere(board, extra))
  const rec = nextLaunchFor(run, outside)
  const allowed = rec?.kind === 'parallel' ? rec.groups : rec?.kind === 'group' && rec.isDelegable ? [rec.group] : []
  const plan = groupPlan(run, outside)
  const ready = plan ? plan.groups.filter(g => groups.includes(g.group.id) && allowed.includes(g.group.id) && isGroupId(g.group.id) && isDelegable(g) && g.open.length > 0) : []
  if (ready.length === 0) {
    await mark()
    return 'none'
  }
  const now = await $.clock.now()
  const ids = ready.map(g => g.group.id)
  // L'entrée notée appliquée une seule fois, même quand une exception suit `mark`.
  let isMarked = false
  const markOnce = async () => {
    if (isMarked) return
    isMarked = true
    await mark()
  }
  let text: string | undefined
  // Une exception de la préparation (une lecture d'état, un appel du moteur), pose des liens comprise : les liens que
  // cet appel a posés (sa date `now`, un lien d'un autre envoi reste) s'annulent, l'entrée est notée appliquée, une
  // fois, et rien ne part : la vague le dit par son toast, le geste de nuit par son résultat.
  try {
    // Une autre mission devenue active avant la note n'est pas touchée : rien n'est lié, et la relecture suivante réessaie.
    const noted = await linkGroups($, runId, ids, now)
    if (!noted) return 'retry'
    // Un groupe lié entre-temps (l'auto, « ↗ Worker ») ferait deux sessions : seuls partent les groupes que ce lien a posés,
    // tous ; sinon les liens posés ici s'annulent, et la relecture suivante recalcule sans lui.
    const linkedNow = (noted.groups ?? []).filter(g => ids.includes(g.id) && g.linked?.at === now).map(g => g.id)
    if (linkedNow.length !== ids.length) {
      // Chaque annulation sous `quietly` : un chemin « réessayé » ne tombe jamais dans le `catch`, qui note l'entrée.
      for (const id of linkedNow) await quietly(() => cancelNotedLink($, runId, id, now))
      return 'retry'
    }
    // Le texte d'après la mission écrite par la note de l'envoi : le gabarit et les noms du brief sont ceux que la fermeture cherchera.
    const built = await delegationText($, noted, withNotedGroups(ready, noted, now), await writeDecidedFile($, await read($, boardAtom)), undefined, await isAutoHere($, await read($, boardAtom)))
    if (isUnsafe(built)) {
      for (const id of ids) await quietly(() => cancelNotedLink($, runId, id, now))
      await markOnce()
      return 'none'
    }
    text = built
    // Un message de la personne arrivé pendant la préparation : rien ne part derrière lui, les liens s'annulent, et la
    // relecture suivante réessaie.
    if (isTurnOpen) {
      for (const id of ids) await quietly(() => cancelNotedLink($, runId, id, now))
      return 'retry'
    }
    // Un geste de nuit dont la surveillance s'est arrêtée pendant la préparation : rien ne part, les liens s'annulent ;
    // une lecture ratée, ou un message de la personne arrivé pendant cette relecture : rien ne part, réessayé.
    const still = isStillOn ? await isStillOn() : true
    if (still !== true || isTurnOpen) {
      for (const id of ids) await quietly(() => cancelNotedLink($, runId, id, now))
      if (still !== false) return 'retry'
      await markOnce()
      return 'stopped'
    }
    // Notée appliquée et le lien écrit avant l'envoi : une relecture qui repasse pendant l'envoi ne la rejoue pas.
    await markOnce()
    await saveNow($)
  } catch {
    // Chaque annulation à part : l'échec de l'une n'empêche pas les autres.
    for (const id of ids) await quietly(() => cancelNotedLink($, runId, id, now))
    if (text !== undefined && autoLaunch?.text === text) autoLaunch = null
    await quietly(markOnce)
    return droppedOf(await stuckLinksOf($, runId, ids, now), ids)
  }
  if (text === undefined) return 'retry'
  let isIn = false
  // Gardée avant l'envoi, comme une vague de l'auto : l'app Desktop refuse `start_session` sur un tour envoyé au nom
  // du mod, et ce refus remet alors la même demande dans la saisie (`refusedLaunch`).
  autoLaunch = { text, turnText: text, isStarted: false, isFilled: null, ...(night ? { night } : {}) }
  await quietly(async () => {
    const r = await modSubmit($, { text })
    isIn = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
    // Le tour de la vague se reconnaît aussi au texte que le moteur a fait entrer.
    if (isIn && autoLaunch?.text === text && !autoLaunch.isStarted) autoLaunch.turnText = r.text
  })
  if (isIn) return 'sent'
  if (autoLaunch?.text === text) autoLaunch = null
  // Chaque annulation à part, comme après une exception : l'échec de l'une n'empêche pas les autres ni le message.
  for (const id of ids) await quietly(() => cancelNotedLink($, runId, id, now))
  return droppedOf(await stuckLinksOf($, runId, ids, now), ids)
}

/**
 * Les groupes d'un lancement qui n'est pas parti, relus après ses annulations : à lancer (sans lien), ou encore liés
 * par lui (une annulation qui n'a rien écrit) ; un groupe lié par un autre envoi n'est ni l'un ni l'autre. La mission
 * relue illisible : ses groupes ne se disent ni à lancer ni liés (`unread`, `unreadLinksText`).
 */
const droppedOf = (left: StuckLinks, ids: readonly string[]): { dropped: string[]; stuck?: StuckLinks; unread?: string[] } =>
  !left.isRead ? { dropped: [], unread: [...ids] } : { dropped: [...left.free], ...(left.stuck.length > 0 ? { stuck: left } : {}) }

/**
 * Des groupes d'un lancement qui n'est pas parti, relus : ceux restés liés par lui (`stuck`), ceux sans lien (`free`),
 * le titre de leur mission, si elle est l'active ici, et si la relecture a réussi (`isRead` ; ratée, rien d'autre).
 */
type StuckLinks = { stuck: string[]; free: string[]; title: string; isActive: boolean; isRead: boolean }

/**
 * Les groupes `ids` de la mission `runId` qui portent encore le lien daté `linkedAt` après ses annulations (une
 * annulation qui n'a rien écrit : une autre mission devenue active, ou un état qui n'a pas pu s'écrire), relus à
 * l'instant, et ceux qui n'ont plus de lien ; une relecture ratée : `isRead` faux, aucun groupe.
 */
async function stuckLinksOf($: any, runId: string, ids: readonly string[], linkedAt: number): Promise<StuckLinks> {
  let out: StuckLinks = { stuck: [], free: [], title: '', isActive: false, isRead: false }
  await quietly(async () => {
    const board: Board | null = await read($, boardAtom)
    const run = board?.runs.find(r => r.id === runId)
    if (!board || !run) return
    const linkOf = (id: string) => run.groups?.find(g => g.id === id)?.linked
    out = { stuck: ids.filter(id => linkOf(id)?.at === linkedAt), free: ids.filter(id => linkOf(id) === undefined), title: run.title, isActive: activeRun(board)?.id === runId, isRead: true }
  })
  return out
}

/** Les groupes d'un lancement qui n'est pas parti, dont la mission n'a pas pu être relue après les annulations. */
const unreadLinksText = (ids: readonly string[]): string =>
  ids.length === 0 ? '' : `La mission n’a pas pu être relue : ${ids.join(', ')} sont peut-être encore liés (« Annuler » ou « ↗ Worker » sur leur ligne).`

/**
 * Ce que dit un toast des groupes restés liés sans demande : « Annuler » sur leur ligne quand leur mission est l'active
 * ici ; sinon leur mission nommée, et « Annuler » seulement une fois elle reprise (la ligne d'un même id dans la mission
 * active est celle d'un autre envoi).
 */
const stuckLinksText = (s: StuckLinks): string =>
  s.stuck.length === 0
    ? ''
    : s.isActive
      ? `Rien n'est parti : ${s.stuck.join(', ')} restent liés sans demande (« Annuler » sur leur ligne).`
      : `Rien n'est parti : ${s.stuck.join(', ')} de « ${neutralInPrompt(s.title)} » restent liés sans demande (« Annuler » une fois cette mission reprise ici).`

/**
 * Une vague lancée chez le COO (« ⇉ Lancer la vague ») pour la mission portée ici : ce mod lance lui-même
 * ses groupes, comme « ↗ Worker » mais en envoyant le texte (comme l'auto), à l'effort de la règle des
 * workers. Seulement la discussion au repos (sinon il réessaie à la relecture suivante, dans les 10 minutes
 * du clic), et seulement les groupes que le plan et les retenues font toujours partir, relus juste avant ;
 * notée appliquée avant l'envoi : jamais deux fois. Un groupe qui ne part plus ne part pas, et le COO le dit.
 */
const applyWaves = async ($: any, runId: string, entries: readonly CoordEntry[], applied: ReadonlySet<string>) => {
  // Ni pendant une évaluation de l'auto, ni pendant sa compaction : les envois du mod ne se croisent jamais.
  if (isApplyingWave || isTurnOpen || isAutoDeciding || isAutoCompacting) return
  const waves = pendingWavesFor(entries, runId, applied, await $.clock.now())
  if (waves.length === 0) return
  isApplyingWave = true
  try {
    for (const wave of waves) {
      const out = await launchCooGroups($, runId, wave.groups, () => noteApplied($, runId, wave.id))
      if (out === 'retry') return
      if (typeof out === 'object') {
        const said = [out.dropped.length > 0 ? `⇉ La vague du COO n’est pas partie : ${out.dropped.join(', ')} restent à lancer (« ↗ Worker » sur leur ligne).` : '⇉ La vague du COO n’est pas partie.', out.stuck ? stuckLinksText(out.stuck) : '', unreadLinksText(out.unread ?? [])]
        await quietly(() => $.ui.toast(said.filter(x => x !== '').join(' ')))
      }
    }
  } finally {
    isApplyingWave = false
    // L'auto, retenu pendant l'envoi de la vague, décide de nouveau (sans effet dans une mission en manuel).
    scheduleAutoTurn($)
  }
}

// ─── Pistes prises ailleurs ───────────────────────────────────────────────
//
// Une piste d'une rétro que le COO a vue déjà choisie par une autre mission : une entrée « taken » du
// fichier de coordination. Le mod de la rétro la montre ainsi et la retire de ce qu'on peut découper.
// Invariant : « Une piste marquée déjà prise ailleurs n'entre jamais dans un découpage ; une marque relue
// de travers la laisse découpable et le dit, jamais l'inverse. »

// ─── Signal « t'attend » ──────────────────────────────────────────────────
//
// Une mission en manuel, ou en auto mis en pause, dont le tour est fini et dont la suite demande la
// personne. Invariant : « Un signal "t'attend" ne survit jamais à la reprise du travail de la mission, ni à
// sa pause, sa clôture, son archivage ou sa suppression ; une attente n'est notifiée qu'une fois. »

/** Ce que la mission attend de la personne à la fin d'un tour, d'après la même détection que la suggestion grisée ; null : rien. */
const waitingKind = (answer: unknown, ask: string | null, board: Board | null, sync: Pick<SyncState, 'isGitHub' | 'isVersionSet'>, security: SecurityReview): WaitsUser['kind'] | null => {
  const run = board && !board.delegate ? activeRun(board) : null
  if (!run) return null
  if (ask !== null || endsWithQuestion(answer)) return 'question'
  if (currentPhase(run).skill === 'compte-rendu' && !isReportValidated(run)) return 'report'
  const holds = holdMapOf(holdsHere(board))
  const rec = nextLaunchFor(run, holds)
  if (rec !== null && (rec.kind === 'group' || rec.kind === 'parallel')) return 'step'
  // Sa suite est un groupe retenu, ou son lot sans groupes retenu : rien à faire avant qu'il parte, pas d'« étape suivante ».
  if (rec?.kind === 'held' || (rec === null && (run.groups ?? []).length === 0 && holds.has(LOT_KEY))) return null
  return nextCommandSkill(run, { hasPullRequests: sync.isGitHub !== false, isVersionSet: sync.isVersionSet, security, nothingToCut: pistesCut.nothingToCut }, holds) !== null || currentPhase(run).status === 'done' ? 'step' : null
}

/**
 * Pose le signal sur la mission portée ici, seulement hors de l'auto actif (l'auto envoie lui-même la
 * suite). `isTurnEnd` : posé pour un tour fini, il ne se pose plus si le tour suivant a déjà commencé
 * (un message en file, une commande d'un bouton), vérifié au moment même de l'écriture.
 */
const markWaiting = async ($: any, detected: WaitsUser['kind'] | null, isTurnEnd: boolean) => {
  const board: Board | null = await read($, boardAtom)
  const run = board && !board.delegate ? activeRun(board) : null
  if (!board || !run) return
  const here = await hereId($)
  const auto = autoStateOf(run, board, here, await confirmedAtFor($, run, here)).kind
  if (auto === 'on') return
  // L'auto mis en pause : la suite revient à la personne, même quand le tour ne propose rien.
  const kind = detected ?? (auto === 'paused' ? 'step' : null)
  if (kind === null) return
  const now = await $.clock.now()
  // Revérifié au moment de l'écriture : la même mission, l'auto pas rallumé entre-temps, et (fin de tour) pas de tour suivant commencé.
  const onAt = run.auto?.onAt
  const isStill = (b: Board) => activeRun(b)?.id === run.id && activeRun(b)?.auto?.onAt === onAt
  if (await commit($, b => ((isTurnEnd && isTurnOpen) || !isStill(b) ? null : setWaitsUser(b, kind, now)))) scheduleSave($)
}

/**
 * L'auto vient de se mettre en pause (`paused` : ce que l'écriture a rendu) hors d'un tour : la suite
 * revient à la personne, la mission l'attend (l'étape suivante).
 */
const afterAutoPause = async ($: any, paused: unknown) => {
  if (paused && !isTurnOpen) await quietly(() => markWaiting($, 'step', true))
}

/** Les passages de la notification, l'un après l'autre : deux relevés à la fois ne notifient pas deux fois. */
let waitChain: Promise<void> = Promise.resolve()

/**
 * Le COO notifie chaque mission qui l'attend, une fois par valeur de `since` ; une mission en auto
 * actif garde seule la notification de ses questions bloquantes.
 */
const notifyWaiting = ($: any, board: Board): Promise<void> => {
  const pass = waitChain.then(() => notifyWaitingNow($, board))
  waitChain = pass.catch(() => undefined)
  return pass
}

const notifyWaitingNow = async ($: any, board: Board) => {
  if (seatState(board.coo, await hereId($), await $.clock.now()) !== 'mine') return
  const live = board.runs.filter(r => r.status === 'active' && r.archivedAt === undefined && isSafeId(r.id))
  let seen: Record<string, number> = {}
  await quietly(async () => {
    const got = await $.store.get(WAITED_KEY)
    if (got && typeof got === 'object' && !Array.isArray(got)) seen = got as Record<string, number>
  })
  const kept: Record<string, number> = {}
  const due: Run[] = []
  for (const run of live) {
    const w = soundWaitsUser(run.waitsUser)
    // La plus récente des attentes notifiées, d'ici ou d'ailleurs (le siège a pu passer) : une attente
    // qui n'est pas plus récente l'a déjà été, même relue sur un board d'avant.
    const marks = [waitedHere.get(run.id), seen[run.id]].filter((at): at is number => typeof at === 'number' && Number.isFinite(at))
    const before = marks.length > 0 ? Math.max(marks[0]!, marks[1] ?? marks[0]!) : undefined
    if (before !== undefined) kept[run.id] = before
    if (!w || (before !== undefined && w.since <= before)) continue
    kept[run.id] = w.since
    waitedHere.set(run.id, w.since)
    due.push(run)
  }
  for (const id of [...waitedHere.keys()]) if (!live.some(r => r.id === id)) waitedHere.delete(id)
  const isSame = Object.keys(kept).length === Object.keys(seen).length && Object.entries(kept).every(([id, at]) => seen[id] === at)
  if (!isSame) await quietly(() => $.store.set(WAITED_KEY, kept))
  if (due.length > 0) await notifyAll($, due.map(run => `Mission ${clip(neutralInPrompt(run.title), 80)} : elle t'attend`))
}

/**
 * Les pistes de la mission portée ici (ou de `target`, la mission que l'appel reprend) déjà prises
 * ailleurs, d'après la dernière relecture ; et ce qui ne s'est pas lu.
 */
const takenHere = (board: Board | null, target?: Run | null): { taken: Map<string, { run: string; ticket: string }>; unread: 'file' | number | null } => {
  const run = target !== undefined ? target : board && !board.delegate ? activeRun(board) : null
  if (!run || coordSeen === null) return { taken: new Map(), unread: null }
  if (coordSeen.state === 'unread') return { taken: new Map(), unread: 'file' }
  const taken = takenFor(coordSeen.entries, run.id, retroItems(run))
  const bad = unreadTakenFor(coordSeen.raw, run.id) + (taken.lost ?? 0)
  return { taken, unread: bad > 0 ? bad : null }
}

/**
 * L'appel de l'outil ferait avancer (`items`, « en cours » ou « faite ») une piste marquée prise ailleurs :
 * sous son id marqué, ou sous un autre id avec le libellé jugé. Rend le refus de tout l'appel, ou ''.
 */
const takenMoves = (input: Readonly<Record<string, unknown>>, board: Board | null): string => {
  if (!Array.isArray(input.items)) return ''
  // La mission que l'appel fait avancer : celle qu'il reprend (`resume`), aucune s'il en ouvre une nouvelle (`open`), sinon l'active.
  const resumed = typeof input.resume === 'string' ? input.resume.trim() : ''
  const isOpen = input.open !== undefined && input.open !== null
  const run = !board || board.delegate || isOpen ? null : resumed !== '' ? (board.runs.find(r => r.id === resumed) ?? null) : activeRun(board)
  if (!run || coordSeen?.state !== 'read') return ''
  const taken = takenHere(board, run).taken
  const labels = takenLabels(coordSeen.entries, run.id)
  const moved = input.items.flatMap(raw => {
    const x = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    if (x.status !== 'doing' && x.status !== 'done') return []
    const label = typeof x.label === 'string' ? x.label : undefined
    const isTaken = (typeof x.id === 'string' && taken.has(x.id) && (label === undefined || retroItems(run).some(i => i.id === x.id && sameLabel(i.label, label)))) || (label !== undefined && labels.some(l => sameLabel(l, label)))
    return isTaken ? [typeof x.id === 'string' ? x.id : '?'] : []
  })
  if (moved.length === 0) return ''
  return `Refused, nothing of this call was recorded: ${moved.map(id => `piste ${neutralInPrompt(clip(id, 40))}`).join(', ')} ${moved.length > 1 ? 'are' : 'is'} marked taken elsewhere by the COO and never enters a cut. Send the call again with ${moved.length > 1 ? 'these pistes' : 'this piste'} left « todo », without any ticket for ${moved.length > 1 ? 'them' : 'it'}.`
}

/** Les pistes prises ailleurs, pour la vue : chacune avec le titre de la mission qui la porte (relu) et son ticket. */
const takenView = (board: Board | null): { taken: { item: string; title: string; ticket: string }[]; takenNote?: string } => {
  const here = takenHere(board)
  const taken = [...here.taken].map(([item, by]) => ({ item, title: board?.runs.find(r => r.id === by.run)?.title ?? by.run, ticket: by.ticket }))
  const takenNote =
    here.unread === 'file'
      ? 'Fichier de coordination illisible : les pistes déjà prises ailleurs ne se voient pas, toutes restent découpables.'
      : typeof here.unread === 'number'
        ? `${here.unread} marque${here.unread > 1 ? 's' : ''} de piste illisible${here.unread > 1 ? 's' : ''} : ${here.unread > 1 ? 'leurs pistes restent découpables' : 'sa piste reste découpable'}.`
        : undefined
  return { taken, ...(takenNote ? { takenNote } : {}) }
}

/**
 * En auto, chaque piste que le COO a marquée prise ailleurs se déclare dans « Décidé sans toi », une fois
 * (l'id de la marque noté dans le stockage, comme une consigne appliquée).
 */
const declareTaken = async ($: any, board: Board) => {
  const run = activeRun(board)
  if (!run || board.delegate || !isAutoOn(run) || coordSeen?.state !== 'read') return
  const applied = await readApplied($, run.id)
  if (!applied) return
  const onAt = run.auto?.onAt ?? Number.POSITIVE_INFINITY
  const declared = new Set<string>()
  for (const e of coordSeen.entries) {
    // Une marque posée pendant l'auto, sur une piste encore « à faire », une fois par piste.
    if (e.kind !== 'taken' || e.run !== run.id || applied.has(e.id) || e.at < onAt) continue
    const pisteId = [...takenFor([e], run.id, retroItems(run)).keys()][0]
    const piste = retroItems(run).find(i => i.id === pisteId)
    const isDeclared = declared.has(piste?.id ?? '') || (run.decided ?? []).some(d => typeof d.what === 'string' && d.what.startsWith(`Piste ${piste?.id} déjà prise`))
    if (!piste || piste.status !== 'todo' || isDeclared) {
      await noteApplied($, run.id, e.id)
      continue
    }
    declared.add(piste.id)
    const title = board.runs.find(r => r.id === e.by.run)?.title ?? e.by.run
    const now = await $.clock.now()
    const what = `Piste ${piste.id} déjà prise par « ${neutralLine(clip(title, 60))} », ticket ${e.by.ticket} : retirée du découpage`
    const fx = await commit($, b => {
      const live = activeRun(b)
      if (!live || live.id !== run.id) return null
      const next = JSON.parse(JSON.stringify(b)) as Board
      const r = activeRun(next)!
      r.decided = [...(r.decided ?? []), { at: now, what, why: 'Marque du COO (piste prise ailleurs)', origin: 'recommendation' }]
      r.updatedAt = now
      return { board: next, fx: noFx() }
    })
    if (fx) await noteApplied($, run.id, e.id)
  }
}

// ─── Retenues entre missions ──────────────────────────────────────────────
//
// Calculées par chaque lecteur sur le fichier des missions (`outsideHolds`), jamais enregistrées ; les
// forçages viennent de la mission (`forced`) et du fichier de coordination (relu à la dernière relecture :
// illisible, aucun forçage ne s'applique, et toute retenue reste).

/** Les forçages du fichier de coordination pour la mission `runId`. */
const coordForces = (runId: string): ForcedPair[] => (coordSeen?.state === 'read' ? forcesFor(coordSeen.entries, runId) : [])

/**
 * Les retenues de la mission portée ici, sur ce board : celles des fichiers et des ressources, puis les
 * attentes du plan des vagues du projet validé (relues du fichier de coordination) ; aucune dans un worker
 * ou sans mission. `extra` : une paire levée pour ce seul calcul (le forçage d'un geste de nuit), jamais écrite.
 */
const holdsHere = (board: Board | null, extra: readonly ForcedPair[] = []): OutsideHold[] => {
  const run = board && !board.delegate ? activeRun(board) : null
  if (!board || !run) return []
  const forces = [...coordForces(run.id), ...extra]
  const plan = coordSeen?.state === 'read' ? planHolds(board, run.id, planWaitsOf(coordSeen.entries, run.id), forces) : []
  return [...outsideHolds(board, run.id, forces), ...plan]
}

/**
 * Le plan du projet ne se lit pas pour la mission portée ici : le fichier de coordination est illisible,
 * ou une de ses entrées de plan qui la vise (ou ne vise aucune mission lisible) est hors forme. Rien ne
 * part alors (invariant du plan) ; tout repart à la relecture réussie.
 */
const isPlanUnreadHere = (board: Board | null): boolean => {
  const run = board && !board.delegate ? activeRun(board) : null
  if (!board || !run || coordSeen === null) return false
  // Seul un projet qui a un COO (un siège, même libre ou hors forme, dans le fichier des missions) a un fichier de
  // coordination, donc un plan : un siège présent suffit, sa forme ne compte pas.
  if (coordSeen.state === 'unread') return coordSeen.isThere === true || (board.coo !== undefined && board.coo !== null)
  return isPlanUnreadFor(coordSeen.raw, run.id)
}

/**
 * Juste avant un lancement (un groupe, un lot parallèle, le lot sans groupes) : le fichier des missions et
 * celui de coordination relus. Null quand le fichier des missions ne se lit pas (rien ne part) ; sinon les
 * retenues des unités nommées, dites par un toast. `isBackground` : un départ que personne n'a demandé ici
 * (une vague lancée chez le COO, relue toutes les 5 s) ne dit rien et ne change pas la carte « Ensuite ».
 */
const launchHolds = async ($: any, units: readonly string[], isQuiet = false, isBackground = false): Promise<OutsideHold[] | null> => {
  if (!(await pull($))) {
    if (isBackground) return null
    launchUnread = true
    await quietly(() => $.ui.toast('⏸ Fichier des missions illisible : rien ne part, réessaie.'))
    $.ui.invalidate('ui.render')
    return null
  }
  if (!isBackground) launchUnread = false
  const board: Board | null = await read($, boardAtom)
  if (board && activeRun(board)) await refreshCoordSeen($, board)
  // Le plan du projet illisible (le fichier de coordination, ou une entrée de plan) : rien ne part, même à la main.
  if (isPlanUnreadHere(board)) {
    if (!isBackground) await quietly(() => $.ui.toast(`⏸ ${PLAN_UNREAD}`))
    return null
  }
  const held = holdsHere(board).filter(h => units.includes(h.held))
  if (held.length > 0 && !isQuiet) await quietly(() => $.ui.toast(`⏸ Retenu : ${held.map(holdLine).join(' ; ')}. « ⇥ Forcer » sur sa ligne le lance quand même.`))
  return held
}

/** Les retenues vues à la dernière relecture, pour relancer l'auto quand l'une tombe. */
let heldSeen = ''

/** Les tâches externes que l'auto attendait au dernier passage du guet, avec leur mission. */
let awaitedSeen: { run: string; ids: string[] } | null = null

/** Une levée vue par le guet, gardée jusqu'à ce que l'auto ait pu décider tour fermé : sa mission et les relances déjà tentées. */
let liftedPending: { run: string; tries: number } | null = null

/**
 * Toutes les 5 s : une tâche externe que l'auto attendait, marquée faite depuis (par l'outil flow, ou une
 * mise à jour Asana faite par Claude ; même dans un tour interrompu, qui ne relance rien), relance la
 * décision de l'auto. La levée reste en attente tant que l'auto aurait encore un envoi à faire : elle ne
 * relance que tour fermé (pendant un tour, l'auto ne décide pas), au plus `LIFTED_TRIES` fois. Ne fait que
 * relancer : le guet n'éteint ni n'allume rien lui-même ; la décision qu'il relance est celle d'une fin de
 * tour (elle peut mettre l'auto en pause sur une question ouverte) ; une action déjà marquée ne repart pas.
 */
const watchAwaited = async ($: any, board: Board) => {
  const run = activeRun(board)
  if (!run || !isAutoOn(run)) {
    awaitedSeen = null
    liftedPending = null
    return
  }
  const outside = holdMapOf(holdsHere(board))
  // Les tâches attendues se gardent d'un passage à l'autre jusqu'à leur levée : un passage où l'auto n'attend
  // rien un instant (une marque posée, une question ouverte) ne les oublie pas.
  const kept = awaitedSeen?.run === run.id ? awaitedSeen.ids : []
  const lifted = kept.filter(id => externalOf(run, id)?.status === 'done')
  const still = kept.filter(id => externalOf(run, id) !== undefined && !lifted.includes(id))
  awaitedSeen = { run: run.id, ids: [...new Set([...still, ...awaitedExternals(run, false, outside, await securityReviewNow($)).map(x => x.id)])] }
  if (liftedPending !== null && liftedPending.run !== run.id) liftedPending = null
  if (lifted.length > 0) liftedPending = { run: run.id, tries: 0 }
  // Pendant un tour, ou une évaluation empêchée (décision en cours, vague ou consigne en envoi, compaction) : on attend, sans compter d'essai.
  if (liftedPending === null || isTurnOpen || isAutoDeciding || isAutoCompacting || isApplyingWave || isApplyingRelay) return
  // La décision que prendrait l'auto lui-même (ses options, le travail de fond, les retenues entre missions).
  const decision = autoDecision(run, await autoOpts($), hasBackgroundWork, outside)
  // Rien à décider (ni envoi, ni relance, ni pause sur une question ouverte) : la levée est faite.
  if ((decision.kind === 'none' && decision.relaunch.length === 0) || liftedPending.tries >= LIFTED_TRIES || !(await isAutoHere($, board))) {
    liftedPending = null
    return
  }
  liftedPending = { ...liftedPending, tries: liftedPending.tries + 1 }
  scheduleAutoTurn($)
}
/** Le dernier lancement n'a pas pu relire le fichier des missions : la carte « Ensuite » le dit jusqu'à la relecture suivante réussie. */
let launchUnread = false

/** Toutes les 5 s : une retenue tombée (le groupe attendu clos ou annulé, un forçage) relance la décision de l'auto. */
const watchHolds = async ($: any, board: Board) => {
  const key = holdsHere(board)
    .map(h => `${h.held}>${h.run}/${h.group}`)
    .sort()
    .join(',')
  const was = heldSeen
  heldSeen = key
  if (was === key || was === '') return
  $.ui.invalidate('ui.render')
  const run = activeRun(board)
  if (run && (await isAutoHere($, board))) scheduleAutoTurn($)
}

/** « ⇥ Forcer » sur la ligne d'un groupe retenu : la seule paire nommée, écrite dans la mission par sa discussion. */
const forceHere = async ($: any, pair: ForcedPair) => {
  const now = await $.clock.now()
  const fx = await commit($, b => forceHold(b, pair, now))
  if (!fx) return
  await saveNow($)
  $.ui.toast(`⇥ Forcé : ${unitName(pair.held)} part sans attendre ${unitName(pair.group)} de l'autre mission (cette paire seulement${pair.on === 'plan' ? ', pour le plan du projet ; une retenue de fichier reste' : ''}).`)
  if (await isAutoHere($, await read($, boardAtom))) scheduleAutoTurn($, true)
}

// ─── Boîte « À reprendre » ────────────────────────────────────────────────
//
// Ce qu'un manager met de côté (`hooks/a-reprendre.ts`) : une boîte par discussion, écrite par elle seule,
// lue par le COO. Le mod du COO note une déclaration recopiée quand il la voit dans la section « À
// reprendre » de la feuille de route ; le mod de la discussion déclarante la retire alors de sa boîte, et
// seulement elle. Supprimer une mission ne touche aucune boîte.


/** Le champ `setAside` de l'outil `flow` : un manager déclare ce qu'il met de côté ; la réponse le dit. */
const setAsideCall = async ($: any, input: unknown, isDelegating = false): Promise<string> => {
  const board: Board | null = await read($, boardAtom)
  if (!board || board.delegate || isDelegating) return 'Not recorded: a worker reports what it sets aside in its final report (its manager declares it).'
  if (board.cooHere !== undefined && !activeRun(board)) return 'Not recorded: the COO copies set-aside things into the roadmap itself; "setAside" is for a manager.'
  const run = activeRun(board)
  const list = Array.isArray(input) ? input : []
  const now = await $.clock.now()
  const items: SetAside[] = []
  // Ce qui n'entre pas se dit, un par un : rien ne se perd en silence.
  const refused: string[] = []
  if (list.length > 20) refused.push(`items ${21}-${list.length} (20 per call at most: send them again in another call)`)
  for (const [i, one] of list.slice(0, 20).entries()) {
    const x = one !== null && typeof one === 'object' && !Array.isArray(one) ? (one as Record<string, unknown>) : null
    const text = typeof x?.text === 'string' ? x.text.trim() : ''
    const source = typeof x?.source === 'string' ? x.source.trim().replace(/\s+/g, ' ') : ''
    if (text === '' || text.length > SET_ASIDE_TEXT_MAX) {
      refused.push(`item ${i + 1} (${x === null ? 'not an object {"text", "source"}' : text === '' ? 'empty text' : `${text.length} characters, ${SET_ASIDE_TEXT_MAX} at most: split it`})`)
      continue
    }
    items.push({ id: newSetAsideId(now, Math.random()), text, source: clip(source !== '' ? source : run ? `mission ${neutralLine(run.title)}` : 'discussion', SET_ASIDE_SOURCE_MAX), ...(run && isSafeId(run.id) ? { run: run.id } : {}), at: now })
  }
  const notKept = refused.length > 0 ? ` NOT recorded: ${refused.join('; ')}.` : ''
  if (items.length === 0) return `Nothing set aside: "setAside" takes [{"text": "<as written>", "source": "<where it comes from>"}].${notKept}`
  const out = await writeBox($, board.root, await hereId($), before => [...before, ...items], new Set(), true)
  if (out !== 'ok') return `${SET_ASIDE_UNWRITTEN} (${out === 'full' ? 'the box of this discussion is full' : out === 'unread' ? 'the box of this discussion could not be read' : 'it could not be written'})${notKept}`
  // La boîte écrite, l'entrée que vise chaque tête « R49: » se dit (lecture seule, sans rien refuser ni retarder).
  const isHeaded = items.some(i => setAsideTargetLine(i.text, 'unread', undefined) !== '')
  const roadmap = isHeaded ? await readRoadmapFile($, board, false).catch(() => undefined) : undefined
  const roadmapRead = roadmap === undefined || roadmap.path === '' ? undefined : roadmap.read
  const targets = items.map(i => setAsideTargetLine(i.text, roadmapRead, roadmap?.titles)).join('')
  return `Set aside for the COO's « À reprendre » list: ${items.length} (${items.map(i => i.id).join(', ')}); it stays in the box of this discussion until the COO has copied it into the roadmap.${notKept}${targets}`
}

/** Toutes les 5 s, la discussion déclarante retire de sa boîte ce que le COO a noté recopié, et seulement cela. */
const pruneOwnBox = async ($: any, board: Board) => {
  if (board.delegate) return
  const session = await hereId($)
  const got = await readBox($, board.root, session)
  if (got.state !== 'read' || got.box.items.length === 0) return
  const coord = await readCoordination($, board.root)
  if (coord.state !== 'read') return
  const copied = copiedDecls(liveEntries(coord.file.entries, () => false))
  if (!got.box.items.some(raw => copied.has(soundSetAside(raw)?.id ?? ''))) return
  await writeBox($, board.root, session, items => withoutCopied(items, copied), copied)
}

/**
 * Le COO, toutes les 5 s : note recopiée chaque déclaration qu'il voit dans la section « À reprendre » de
 * la feuille de route lue, et libère la marque d'une déclaration qu'aucune boîte ne porte plus (toutes
 * les boîtes bien relues). Rend les déclarations encore à recopier, pour le relevé.
 */
const watchBoxes = async ($: any, board: Board, entries: readonly CoordEntry[]): Promise<(SetAside & { session: string; fixEntry?: string })[]> => {
  const boxes = await readAllBoxes($, board.root)
  const roadmap = roadmapNowCache?.read
  const inRoadmap = roadmap && roadmap !== 'unread' && roadmap.ok ? copiedIn(roadmap.entries, new Map(boxes.items.map(d => [d.id, d.text]))) : new Set<string>()
  const marked = copiedDecls(entries)
  const toMark = boxes.items.filter(d => inRoadmap.has(d.id) && !marked.has(d.id))
  const ids = new Set(boxes.items.map(d => d.id))
  const isReleased = (raw: unknown) => boxes.isWhole && isReleasedMark(raw, ids)
  const toRelease = boxes.isWhole && entries.some(e => e.kind === 'copied' && !ids.has(e.decl))
  if (toMark.length > 0 || toRelease) {
    const now = await $.clock.now()
    const fresh = toMark.map((d, i) => ({ id: newEntryId(now + i, Math.random()), kind: 'copied', decl: d.id, at: now }))
    await writeCoordination(
      $,
      base => {
        const kept = base.filter(raw => !isReleased(raw))
        const already = copiedDecls(liveEntries(kept, () => false))
        return [...kept, ...fresh.filter(f => !already.has(f.decl))]
      },
      false,
      isReleased,
    )
  }
  boxesUnread = boxes.unread
  boxesAside = boxes.asides
  // Ni vue dans la feuille de route, ni notée recopiée (`toCopyOf`, la règle que le jugement de fin de tour relit aussi) ;
  // déjà recopiée sous un autre texte, l'entrée se corrige (le relevé le dit) au lieu d'en ajouter une autre.
  const copies = roadmap && roadmap !== 'unread' && roadmap.ok ? copiesOf(roadmap.entries) : new Map<string, { entry?: string; text: string }>()
  return toCopyOf(boxes.items, roadmap && roadmap !== 'unread' && roadmap.ok ? roadmap.entries : null, marked).map(d => ({ ...d, ...(copies.get(d.id)?.entry ? { fixEntry: copies.get(d.id)!.entry } : {}) }))
}

/** Les copies des boîtes illisibles, gardées à côté, vues à la dernière relecture du COO. */
let boxesAside: string[] = []

/** Les boîtes qui ne se lisent pas, vues à la dernière relecture du COO : leurs déclarations n'arrivent pas, le relevé le dit. */
let boxesUnread: string[] = []

/**
 * Les comptes rendus de workers d'une mission que le COO n'a pas encore relevés (ni la mission notée
 * relevée dans le fichier de coordination) : ce que « Supprimer » emporterait sans relevé.
 */
const ungleanedReports = async ($: any, board: Board, runId: string): Promise<number> => {
  if (!isSafeId(runId) || !board.runs.some(r => r.id === runId)) return 0
  const coord = await readCoordination($, board.root)
  const run = board.runs.find(r => r.id === runId)!
  // Relevée seulement close, et après sa dernière clôture (une mission reprise depuis ne l'est plus).
  if (coord.state === 'read' && run.status === 'done' && (gleanedRuns(liveEntries(coord.file.entries, () => false)).get(runId) ?? -1) >= (run.finishedAt ?? Number.POSITIVE_INFINITY)) return 0
  return (await reportFilesOf($, runId)).length
}

/** Les déclarations encore à recopier, vues à la dernière relecture du COO. */
let boxesNow: (SetAside & { session: string; fixEntry?: string })[] = []
/** L'heure de la dernière surveillance des boîtes (`boxesNow`) : la ligne « Rangement » de la vue la compare au dernier jugement. */
let boxesNowAt = 0

// ─── Liste d'attente des rétros ───────────────────────────────────────────
//
// Les pistes de toutes les rétros d'un projet (`hooks/pistes.ts`) : un fichier du poste, écrit par le seul
// mod de la discussion qui tient le siège du COO, relu avant chaque écriture. Chaque discussion dépose ses
// opérations dans sa propre boîte (un fichier par discussion, écrit par elle seule) ; le mod du COO les
// applique, une fois chacune, et note leur marque dans la liste, dans la même écriture que leur effet ; la
// discussion déposante retire de sa boîte une opération dont elle voit la marque depuis 2 minutes. Supprimer
// une mission ne touche ni la liste ni les boîtes.


/**
 * Relit le choix de l'endroit : null quand la lecture rate (la liste ne se lit alors nulle part, rien ne
 * s'écrit) ; absent, hors forme ou d'un autre projet : pas de choix, la liste vit sur le poste et la question
 * revient, sauf un choix présent mais hors forme quand le projet a déjà sa liste : null aussi (le fichier du
 * choix se nomme alors dans le relevé, `waitlistChoiceBroken`, pour que la personne le retire à la main).
 */
const loadWaitlistWhere = async ($: any, root: string): Promise<WaitlistWhere | null> => {
  let raw: unknown
  try {
    const path = waitlistWherePath($, root)
    if (path) {
      if (!(await $.fs.exists(path))) return 'unasked'
      const text = String(await $.fs.read(path))
      try {
        raw = JSON.parse(text)
      } catch {
        raw = text
      }
    } else raw = await $.store.get(waitlistWhereKey(root))
  } catch {
    return null
  }
  const x = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { v?: unknown; root?: unknown; where?: unknown }) : null
  if (x && x.v === 1 && x.root === normRoot(root) && (x.where === 'repo' || x.where === 'poste')) return x.where
  // Un choix présent mais hors forme alors que le projet a déjà sa liste : peut-être un choix « repo » abîmé ; la
  // copie du poste, peut-être périmée, ne se lit ni ne s'écrit alors (la liste est illisible, le relevé le dit).
  if (raw !== undefined && raw !== null && (await fileExists($, waitlistRepoPath(root))) !== false) {
    waitlistChoiceBroken = waitlistWherePath($, root) ?? waitlistWhereKey(root)
    return null
  }
  return 'unasked'
}
/** Le fichier (ou la clé) d'un choix hors forme qui rend la liste illisible, à la dernière relecture : le relevé le nomme. */
let waitlistChoiceBroken: string | undefined

const waitlistAt = ($: any, root: string, where: WaitlistWhere): WaitlistAt =>
  where === 'repo' ? { where, path: waitlistRepoPath(root), root: WAITLIST_REPO_ROOT } : { where, path: waitlistPath($, root), root: normRoot(root) }


/**
 * Relit la liste là où le choix relu la met (dans le projet, ou sur le poste) ; `unread` quand le choix ou la
 * liste ne se lisent pas, ou que le texte n'est pas la liste de ce projet. `at` : l'endroit lu, où s'écrit la suite.
 */
const readWaitlist = async ($: any, root: string): Promise<WaitlistRead & { text?: string; at?: WaitlistAt }> => {
  const where = await loadWaitlistWhere($, root)
  if (where === null) return { state: 'unread' }
  const at = waitlistAt($, root, where)
  return { ...(await readWaitlistAt($, at)), at }
}

let waitlistNow: WaitlistNow | null = null
/**
 * Où vit la liste, à la dernière relecture du COO, la copie du poste laissée derrière un passage au projet, et
 * (sans choix ici) une liste déjà commitée dans le projet depuis un autre poste.
 */
let waitlistWhereNow: { where: WaitlistWhere; path?: string | null; former?: string; committed?: true } | null = null
/**
 * Les commandes du shell (Bash, PowerShell) qui tournent dans cette discussion, spécialistes compris : tant qu'il y en
 * a une, le mod n'écrit pas la liste dans le projet (un `git pull` ou un commit du COO ne croise jamais une écriture).
 */
let shellRunning = 0



/** Les écritures de la liste, une à la fois : chacune relit la précédente. */
let waitlistChain: Promise<unknown> = Promise.resolve()


/**
 * Le COO applique les opérations des boîtes à la liste, par le seul titulaire du siège, relu juste avant et
 * juste avant l'écriture. La liste illisible, ou qui ne porte plus une piste déjà vue, n'est jamais écrite
 * (sa copie est gardée à côté, le relevé le dit) ; l'auteur de chaque opération est vérifié contre sa boîte
 * (« coo » : la boîte de cette discussion ; une mission : celle dont cette discussion est l'owner ou le
 * bornIn, d'après le fichier des missions relu), sa nature et sa carte donnés (`authorOf`, `cardOf`) ; une écriture qui perdrait une piste est refusée ; l'horloge
 * qui a sauté depuis la relecture l'abandonne. Rend les résultats par marque d'opération (vide : rien d'appliqué).
 * `click` : le changement d'un clic de la vue Coordination (le découpage, une carte retirée), appliqué après les
 * opérations des boîtes, sous les mêmes gardes et dans la même écriture ; son effet se prouve en relisant la liste.
 * Il reçoit aussi les deux copies des missions relues, les opérations des boîtes, les missions effacées et l'endroit de la liste relue, et peut
 * rendre, avec la liste, les pistes que sa garde admet d'en exécution à validée (`viaTicket`) et une condition
 * revérifiée sur les missions relues juste avant l'écriture (`still` : fausse, rien ne s'écrit).
 */
const applyWaitlist = ($: any, click?: (list: Waitlist, now: number, ctx: WaitlistClickCtx) => Waitlist | WaitlistClick): Promise<Map<string, PisteOutcome>> => {
  const run = async (): Promise<Map<string, PisteOutcome>> => {
    const none = new Map<string, PisteOutcome>()
    const seat = await seatForWrite($)
    if (!seat.ok) return none
    const root = seat.local.root
    const started = await $.clock.now()
    const boxes = await readAllPisteBoxes($, root)
    waitlistChoiceBroken = undefined
    const got = await readWaitlist($, root)
    waitlistWhereNow = got.at ? { where: got.at.where, path: got.at.path, ...(got.at.where === 'repo' ? { former: await formerWaitlist($, root) } : {}), ...(got.at.where === 'unasked' && (await fileExists($, waitlistRepoPath(root))) === true ? { committed: true as const } : {}) } : null
    if (got.state === 'unread' || !got.at) {
      const aside = await keepWaitlistAside($, root, got.text)
      waitlistNow = { state: 'unread', ...((aside ?? waitlistAside?.place) ? { aside: aside ?? waitlistAside?.place } : {}), boxesUnread: boxes.unread }
      return none
    }
    const seenRead = await loadWaitlistSeen($, root)
    // Ce que le COO a vu ne se relit pas : il n'écrit rien, faute de pouvoir dire si une piste a disparu, et le relevé le dit.
    if (seenRead === null) {
      waitlistNow = { state: got.state === 'read' ? 'read' : 'absent', ...(got.state === 'read' ? { list: got.list } : {}), boxesUnread: boxes.unread, seenUnread: true }
      return none
    }
    let seen = seenRead
    const at = got.at
    const list = got.state === 'read' ? got.list : emptyWaitlist(at.root)
    const missing = missingSeen(list, seen)
    if (missing.length > 0) {
      const aside = got.state === 'read' ? await keepWaitlistAside($, root, got.text) : undefined
      waitlistNow = { state: 'missing', list, missing, ...(aside ? { aside } : {}), boxesUnread: boxes.unread }
      return none
    }
    // Chaque liste bien relue s'ajoute aux pistes vues, même sans écriture : une liste ramenée en arrière ensuite se voit.
    const seenNow = seenAfter(seen, list)
    if (seenNow.length !== seen.length) {
      if (!(await saveWaitlistSeen($, root, seenNow))) {
        waitlistNow = { state: got.state === 'read' ? 'read' : 'absent', list, boxesUnread: boxes.unread, seenUnread: true }
        return none
      }
      seen = seenNow
    }
    const here = await hereId($)
    const runs = [...seat.local.runs, ...(seat.stored?.runs ?? [])]
    const isAuthorOf = (by: string, session: string): boolean => (by === COO_AUTHOR ? session === here : runs.some(r => r.id === by && (r.owner === session || r.bornIn === session)))
    // Une mission supprimée (sa trace ou sa pierre tombale, absente du fichier des missions) ne reviendra pas : ses
    // opérations sont refusées et marquées, pour que sa boîte s'en vide.
    const erased = await erasedRunsOf($, [seat.local, seat.stored])
    const isGone = (by: string): boolean => by !== COO_AUTHOR && erased.has(by) && !runs.some(r => r.id === by)
    // La carte du lancement vivant de la mission auteure : pour une transition d'état, et toute opération d'une autre mission.
    const cardOf = (by: string): string | undefined => {
      const r = runs.find(x => x.id === by)
      return r ? (liveLaunchOf(r)?.card ?? undefined) : undefined
    }
    // La nature de l'auteur, donnée à l'application : tout ce qui n'est ni le COO ni une rétro est une autre mission.
    const authorOf = (by: string): PisteAuthor => (by === COO_AUTHOR ? 'coo' : runs.some(r => r.id === by && isRetroRun(r)) ? 'retro' : 'other')
    const ops: BoxedOp[] = boxes.ops.flatMap(({ raw, session }) => {
      const op = soundPisteOp(raw)
      if (!op) return []
      const author = authorOf(op.by)
      const card = op.op === 'state' || author === 'other' ? cardOf(op.by) : undefined
      return [{ op, session, by: isAuthorOf(op.by, session) ? op.by : null, author, ...(isGone(op.by) ? { gone: true as const } : {}), ...(card !== undefined ? { card } : {}) }]
    })
    const now = await $.clock.now()
    const applied = applyBoxedOps(list, ops, now, boxes.isWhole)
    const clickOut = click ? click(applied.list, now, { copies: [seat.local.runs, seat.stored?.runs ?? []], ops, isWhole: boxes.isWhole, erased, where: got.at?.where }) : applied.list
    const clickRes: WaitlistClick = 'pistes' in clickOut ? { list: clickOut } : clickOut
    const clicked = clickRes.list
    const unproven = ops.filter(o => o.by === null && !o.gone && !list.applied.includes(opMark(o.session, o.op.id))).length
    // Une marque se libère quand aucune boîte, toutes bien relues, ne porte plus son opération.
    const live = new Set(ops.map(o => opMark(o.session, o.op.id)))
    // Dans le projet, la liste porte aussi les marques des discussions de l'autre poste, dont les boîtes ne sont pas
    // ici : seule une marque d'une discussion dont la boîte est sur ce poste se libère (jamais une opération rejouée là-bas).
    const isHere = (mark: string): boolean => at.where !== 'repo' || boxes.sessions.has(mark.slice(0, mark.indexOf('/')))
    const released = boxes.isWhole ? new Set([...releasableMarks(clicked.applied, live)].filter(isHere)) : new Set<string>()
    const next: Waitlist = { ...clicked, applied: clicked.applied.filter(m => !released.has(m)) }
    const unmarked = ops.filter(o => !clicked.applied.includes(opMark(o.session, o.op.id)))
    const pendingBy = [...new Set(unmarked.map(o => o.op.by))]
    const pendingPistes = [...new Set(unmarked.map(o => o.op.piste))]
    waitlistNow = { state: got.state === 'read' ? 'read' : 'absent', list, boxesUnread: boxes.unread, unproven, pendingBy, pendingPistes, isWhole: boxes.isWhole }
    if (JSON.stringify(next) === JSON.stringify(list)) return applied.outcomes
    if (!keepsPistes(list, next, released, new Set([...viaTicketOf(ops, applied.outcomes), ...(clickRes.viaTicket ?? [])]))) return none
    if ((await $.clock.now()) - started > WAITLIST_STALE_MS) return none
    const last = await seatForWrite($)
    if (!last.ok) return none
    if (clickRes.still && !clickRes.still([last.local.runs, last.stored?.runs ?? []])) return none
    // Relue juste avant l'écriture, au même endroit : changée entre-temps (un `git pull`, une autre main), rien ne
    // s'écrit, et la relecture suivante repart d'elle.
    const again = await readWaitlist($, root)
    if (again.at?.where !== at.where || again.state !== got.state || again.text !== got.text) return none
    // Une commande du shell de cette discussion en cours (le `git pull` ou le commit du COO) : rien ne s'écrit dans
    // le projet pendant qu'elle tourne (vérifié sans `await` jusqu'à l'écriture ; la commande, elle, attend l'écriture en cours).
    if (at.where === 'repo' && shellRunning > 0) return none
    try {
      if (at.path) await $.fs.write(at.path, JSON.stringify(next))
      else await $.store.set(waitlistStoreKey(root), next)
    } catch {
      return none
    }
    await saveWaitlistSeen($, root, seenAfter(seen, next))
    waitlistNow = { state: 'read', list: next, boxesUnread: boxes.unread, unproven, pendingBy, pendingPistes, isWhole: boxes.isWhole }
    return applied.outcomes
  }
  const next = waitlistChain.then(run, run)
  waitlistChain = next.catch(() => undefined)
  return next
}

/**
 * Le clic « Commiter dans travail/ » ou « Garder sur le poste » de la vue Coordination : le choix de l'endroit
 * de la liste, par le seul titulaire du siège, une fois (rien ne le défait depuis la vue), dans la file des
 * écritures de la liste. Vers le projet : la liste du poste y est recopiée quand le projet n'en a pas (racine
 * fixe, la copie relue avant que le choix s'écrive), et la copie du poste reste ; le projet qui a déjà la sienne
 * (commitée depuis un autre poste) n'est pris que s'il porte chaque piste et chaque marque d'ici telles quelles,
 * sinon rien ne change (jamais une liste écrasée ni unie en silence). Rend le texte du toast.
 */
const chooseWaitlistWhere = ($: any, where: 'repo' | 'poste'): Promise<string> => {
  const run = async (): Promise<string> => {
    const seat = await seatForWrite($)
    if (!seat.ok) return '◆ Rien n’est changé : cette discussion ne tient plus le siège du COO.'
    const root = seat.local.root
    const now = await loadWaitlistWhere($, root)
    if (now === null) return '◆ Rien n’est changé : le choix de l’endroit de la liste ne se lit pas, réessaie.'
    if (now !== 'unasked') return '◆ Rien n’est changé : l’endroit de la liste d’attente est déjà choisi.'
    if (where === 'repo') {
      const local = await readWaitlistAt($, waitlistAt($, root, 'poste'))
      if (local.state === 'unread') return '◆ Rien n’est changé : la liste d’attente de ce poste ne se lit pas.'
    // Une liste du poste qui a perdu une piste déjà vue ne part jamais dans le projet : elle y deviendrait la liste de référence.
    const seen = await loadWaitlistSeen($, root)
    if (seen === null) return '◆ Rien n’est changé : les pistes déjà vues de ce poste ne se lisent pas.'
    if (local.state === 'read' && missingSeen(local.list, seen).length > 0) return '◆ Rien n’est changé : la liste d’attente de ce poste a perdu des pistes déjà vues ; elle ne part pas dans le projet.'
      const at = waitlistAt($, root, 'repo')
      const there = await readWaitlistAt($, at)
      if (there.state === 'unread') return `◆ Rien n’est changé : la liste du projet (${WAITLIST_REPO_FILE}) ne se lit pas.`
      if (there.state === 'read') {
        if (local.state === 'read' && !holdsWaitlist(there.list, { ...local.list, root: WAITLIST_REPO_ROOT })) return `◆ Rien n’est changé : la liste du projet (${WAITLIST_REPO_FILE}) ne porte pas chaque piste de ce poste telle quelle ; demande à Claude de les comparer.`
      } else if (local.state === 'read') {
        const copy = JSON.stringify({ ...local.list, root: WAITLIST_REPO_ROOT })
        if (shellRunning > 0) return '◆ Rien n’est changé : une commande du shell tourne dans cette discussion ; reclique quand elle a fini.'
        try {
          await $.fs.write(at.path!, copy)
        } catch {
          return '◆ Rien n’est changé : la liste n’a pas pu s’écrire dans le projet, réessaie.'
        }
        const back = await readWaitlistAt($, at)
        if (back.state !== 'read' || back.text !== copy) return `◆ Choix non fait : la copie écrite dans le projet (${WAITLIST_REPO_FILE}) ne se relit pas telle qu’écrite. Elle y reste : ne la commite pas ; retire-la à la main, puis reclique.`
      }
    }
    if (!(await saveWaitlistWhere($, root, where)))
      return where === 'repo' ? `◆ Choix non fait : il n’a pas pu s’écrire. La liste recopiée reste dans le projet (${WAITLIST_REPO_FILE}) : ne la commite pas ; reclique (elle sera reprise si la liste de ce poste n’a pas changé), ou retire-la à la main.` : '◆ Rien n’est changé : le choix n’a pas pu s’écrire, réessaie.'
    return where === 'repo' ? `◆ Liste d’attente des rétros : elle vivra sous travail/ de ce projet (${WAITLIST_REPO_FILE}) ; la copie de ce poste reste.` : '◆ Liste d’attente des rétros : gardée sur ce poste, jamais commitée.'
  }
  const next = waitlistChain.then(run, run)
  waitlistChain = next.catch(() => undefined)
  return next
}

/**
 * Toutes les 5 s, chaque discussion retire de sa boîte de pistes les opérations dont elle voit la marque dans
 * la liste depuis au moins 2 minutes, et seulement elles ; une liste qui ne se lit pas ne retire rien.
 */
const prunePisteBox = async ($: any, board: Board) => {
  if (board.delegate) return
  const session = await hereId($)
  const got = await readPisteBox($, board.root, session)
  if (got.state !== 'read' || got.box.ops.length === 0) return
  const list = await readWaitlist($, board.root)
  if (list.state !== 'read') return
  const marks = new Set(list.list.applied)
  const now = await $.clock.now()
  const ripe = new Set<string>()
  for (const raw of got.box.ops) {
    const op = soundPisteOp(raw)
    if (!op) continue
    const mark = opMark(session, op.id)
    if (!marks.has(mark)) {
      pisteMarksSeenAt.delete(mark)
      continue
    }
    const since = pisteMarksSeenAt.get(mark) ?? now
    pisteMarksSeenAt.set(mark, since)
    if (now - since >= PISTE_PRUNE_MS) ripe.add(op.id)
  }
  if (ripe.size === 0) return
  const out = await writePisteBox($, board.root, session, ops => withoutApplied(ops, ripe), ripe)
  if (out === 'ok') for (const id of ripe) pisteMarksSeenAt.delete(opMark(session, id))
}

/** La liste d'attente pour le relevé et la vue du COO ; rien tant qu'elle n'existe pas et que toutes les boîtes se lisent. */
const cooWaitlistOf = (): CooWaitlist | undefined => {
  const w = waitlistNow
  if (!w || (w.state === 'absent' && w.boxesUnread.length === 0 && !w.seenUnread && !waitlistWhereNow?.committed)) return undefined
  const where = waitlistWhereNow
  const broken = waitlistChoiceBroken
  return { ...(broken ? { choiceBroken: broken } : {}), state: w.state, pistes: w.list ? pistesOf(w.list) : [], refused: w.list?.refused ?? [], ...(w.aside ? { aside: w.aside } : {}), ...(w.missing ? { missing: w.missing } : {}), boxesUnread: w.boxesUnread, ...(w.unproven ? { unproven: w.unproven } : {}), ...(w.seenUnread ? { seenUnread: true as const } : {}), ...(where ? { where: where.where, ...(where.path !== undefined ? { path: where.path } : {}), ...(where.former ? { former: where.former } : {}), ...(where.committed ? { committed: true as const } : {}) } : {}), ...(pistesLeftNow.length > 0 ? { left: pistesLeftNow } : {}) }
}


/**
 * Toutes les 5 s, dans la discussion qui porte la mission : le fichier du ticket que nomme un bloqueur externe à faire
 * (`readNamedTickets`, sous la racine de la mission), et « fait » le lève, revérifié sur le board à l'instant d'écrire
 * (`liftByTickets`). Le seul moment où le fichier lève un bloqueur ; la réponse d'un appel qui envoie un ticket nommé
 * relit aussi sa ligne `Status:`, sans rien lever (`namedTicketsText`).
 */
const liftNamedTickets = async ($: any, board: Board) => {
  const run = activeRun(board)
  const tickets = liftableTickets(board)
  if (!run || tickets.length === 0) return
  const reads = await readNamedTicketsWithin($, board.root, tickets)
  if (reads === null) return
  const now = await $.clock.now()
  await commit($, b => liftByTickets(b, run.id, reads, now))
}

/**
 * Toutes les 5 s, dans la discussion qui porte une mission « Pistes de rétro » (une mission dont le lancement
 * vivant porte une carte que des pistes de la liste portent aussi) : relit ses fichiers de tickets
 * (`travail/<son dossier de lancement>/issues/<NN>-*.md`, le dossier contrôlé à la relecture du lancement),
 * leur ligne « Pistes : », ses tickets et ses groupes, et dépose dans sa boîte les transitions de ses pistes
 * (en ticket, en exécution, faite, revenue à validée), toute la chaîne d'une piste en une fois et dans l'ordre,
 * une fois chacune tant qu'elle attend dans la boîte.
 * Une ligne qui ne rattache rien se dit au manager. Une liste ou un dossier qui ne se lit pas ne dépose rien.
 */
const watchPistesMission = async ($: any, board: Board) => {
  // Le fait « plus rien à découper » se refait à chaque passage, posé en une fois : il retombe dès qu'une condition cesse.
  if (board.delegate) return void (pistesCut.nothingToCut = null)
  const run = activeRun(board)
  const launch = run ? liveLaunchOf(run) : null
  if (!run || !launch) return void (pistesCut.nothingToCut = null)
  const got = await readWaitlist($, board.root)
  if (got.state !== 'read') return void (pistesCut.nothingToCut = null)
  const pistes = pistesOf(got.list)
  const isCardOfPistes = isPistesCard({ id: launch.card, start: launch.start as LaunchStart, folder: launch.folder, ...(launch.of ? { of: launch.of } : {}) })
  pistesCut.nothingToCut = isCardOfPistes && isNothingLeftOfCard(pistes, launch.card) ? run.id : null
  if (!pistes.some(p => p.card === launch.card)) return
  const read = await readLotLinks($, board.root, launch.folder)
  if (!read) return
  const { links, isComplete } = read
  const { moves, warnings } = pisteMoves(pistes, {
    card: launch.card,
    mission: run.id,
    links,
    tickets: run.tickets.map(t => ({ id: t.id, status: t.status })),
    // Les tickets de chaque groupe tels que le plan les range (ceux qu'il rattache compris), comme le panneau et le worker.
    groups: (run.groups ?? []).map(g => ({ id: g.id, tickets: [...(groupTicketsOf(run).get(g.id) ?? g.tickets)], isOut: g.linked !== undefined })),
    isComplete,
    sameTicket,
  })
  for (const w of warnings) {
    const key = JSON.stringify([run.id, w])
    if (pistesWarned.has(key)) continue
    pistesWarned.add(key)
    pistesToWarn.push(w)
  }
  const session = await hereId($)
  const marked = new Set(got.list.applied)
  // Une transition que le COO a refusée ne se redépose pas tant que la piste reste dans l'état où elle l'a été (pas
  // de boucle de refus) ; la piste changée d'état depuis, elle se retente.
  const stateNow = new Map(pistes.map(p => [p.id, p.state] as const))
  const moveKey = (piste: string, state: string, group: string | undefined) => JSON.stringify([run.id, piste, state, group ?? ''])
  const refusedMarks = new Set(got.list.refused.map(r => r.op))
  if (refusedMarks.size > 0) {
    const own = await readPisteBox($, board.root, session)
    if (own.state === 'read')
      for (const raw of own.box.ops) {
        const o = soundPisteOp(raw)
        if (o && o.op === 'state' && refusedMarks.has(opMark(session, o.id))) pistesRefusedMoves.set(moveKey(o.piste, o.state!, o.group), stateNow.get(o.piste) ?? '')
      }
  }
  // Un pas retenu retient aussi les pas suivants de sa chaîne : déposés seuls, ils seraient refusés pour rien.
  const held = new Set<string>()
  const wanted = moves.filter(m => {
    if (held.has(m.piste)) return false
    if (pistesRefusedMoves.get(moveKey(m.piste, m.state, m.group)) !== stateNow.get(m.piste)) return true
    held.add(m.piste)
    return false
  })
  const now = await $.clock.now()
  await writePisteBox(
    $,
    board.root,
    session,
    before => {
      // La dernière chaîne déjà déposée et pas encore appliquée, par piste (`chainsOf`, la règle du COO) : la même ne
      // se redépose pas ; une autre (la cible a changé) se redépose entière, et le COO n'applique que la dernière.
      const sig = (m: { state?: string; group?: string; to?: string; toGroup?: string }) => JSON.stringify([m.state, m.group ?? '', m.to ?? '', m.toGroup ?? ''])
      const waiting = chainsOf(before.flatMap(raw => {
        const o = soundPisteOp(raw)
        return o && o.op === 'state' && o.by === run.id && !marked.has(opMark(session, o.id)) ? [o] : []
      })).last
      const sigsOf = (chain: readonly PisteMove[] | readonly PisteOp[] | undefined) => JSON.stringify((chain ?? []).map(sig))
      const changed = new Set([...chainsOf(wanted).last].filter(([piste, chain]) => sigsOf(chain) !== sigsOf(waiting.get(piste))).map(([piste]) => piste))
      // Une chaîne en attente vers « faite » que la mission ne veut plus (plus aucun pas pour sa piste : le ticket ne la
      // nomme plus, ou rouvert) : un pas vers l'état d'aujourd'hui la remplace, sans effet chez le COO (« faite » ne revient jamais).
      const undo = [...waiting]
        .filter(([piste, chain]) => chain.at(-1)?.state === 'done' && !wanted.some(m => m.piste === piste) && ['validated', 'ticket', 'running'].includes(stateNow.get(piste) ?? ''))
        .map(([piste]) => ({ piste, state: stateNow.get(piste) as PisteMoveState, group: pistes.find(p => p.id === piste)?.group }))
      const fresh: { piste: string; state: PisteMoveState; group?: string; to?: PisteMoveState; toGroup?: string }[] = [...wanted.filter(m => changed.has(m.piste)), ...undo]
      if (fresh.length === 0) return null
      // Les pas d'une chaîne, dans l'ordre : la même date, et un id dont le début (la date plus le rang) suit cet ordre,
      // que le COO suit à l'application (une date future ramenée à maintenant ne le change pas).
      return [
        ...before,
        ...fresh.map((m, i) => ({
          id: newPisteOpId(now + i, Math.random()),
          op: 'state',
          piste: m.piste,
          by: run.id,
          at: now,
          state: m.state,
          ...(m.group !== undefined ? { group: m.group } : {}),
          ...(m.to !== undefined ? { to: m.to } : {}),
          ...(m.toGroup !== undefined ? { toGroup: m.toGroup } : {}),
        })),
      ]
    },
    new Set(),
  )
}

/**
 * La clé `pistes` de l'outil `flow` : le Claude du COO (le siège à cette discussion) modifie, commente ou
 * écarte des pistes de la liste ; une rétro y dépose aussi les siennes, et une mission « Pistes de rétro » ses
 * écarts (`missionChangeRefusal`, refait à l'application). Chaque changement part dans la boîte
 * de cette discussion ; chez le COO, son mod l'applique aussitôt et la réponse dit le résultat de chacun. Une rétro y
 * dépose aussi ses pistes pour mathis-plugins, marquées `forPlugins` : elles vont à part (`depositPluginPistes`).
 * Exception : les opérations de l'avis (`avis-keep`, `avis-drop`) ne passent jamais par une boîte ; lues à part, elles
 * s'écrivent par le clic de l'écrivain de la liste (`waitlistPistesCall`). `isAgent` : l'appel vient d'un spécialiste,
 * que les opérations de l'avis refusent.
 */
const pistesCall = async ($: any, input: unknown, isAgent: boolean): Promise<string> => {
  // Les éléments marqués pour mathis-plugins vont à part (leur boîte, leur fichier) ; sans eux, le chemin d'avant tel quel.
  // Vingt éléments par appel, toutes sortes confondues ; chaque refus garde le rang de son élément dans l'appel.
  const list = Array.isArray(input) ? input : []
  const { plugin, rest } = splitPluginChanges(list.slice(0, PLUGIN_CALL_MAX))
  if (plugin.length === 0) return waitlistPistesCall($, input, undefined, isAgent)
  const board = await ensureBoard($)
  if (!board || board.delegate) return 'Refused: "pistes" is for the COO discussion or a retro, never a worker.'
  const over = list.length > PLUGIN_CALL_MAX ? ` NOT recorded: changes ${PLUGIN_CALL_MAX + 1}-${list.length} (${PLUGIN_CALL_MAX} per call at most: send them again in another call).` : ''
  const said = await depositPluginPistes($, plugin)
  if (rest.length === 0) return `${said}${over}`
  const others = await waitlistPistesCall($, rest.map(r => r.raw), rest.map(r => r.index), isAgent)
  return `${said} ${others}${over}`
}

/**
 * Le dépôt de pistes pour mathis-plugins par la clé `pistes` (éléments marqués `forPlugins`) : seulement d'une rétro
 * qui relit la liste d'attente (le projet a un COO), jamais d'un worker, du COO ni d'une autre mission ; chaque élément
 * contrôlé part dans la boîte à part de cette discussion, que l'écrivain du fichier applique (`applyPluginPistes`),
 * appliqué aussitôt quand cette discussion tient le siège, sinon au relevé suivant du COO.
 */
const depositPluginPistes = async ($: any, items: readonly { raw: unknown; index: number }[]): Promise<string> => {
  const board = await ensureBoard($)
  if (!board || board.delegate) return 'Refused: "pistes" is for the COO discussion or a retro, never a worker.'
  const run = activeRun(board)
  if (!run || !isRetroRun(run)) return 'Refused: a piste for mathis-plugins ("forPlugins": true) is deposited only by a retro; nothing was recorded for it.'
  if (!isWaitlistRetro(run)) return 'Refused: this retro has no COO to hand its pistes for mathis-plugins to (the project had no COO when it started): write them in full in a « Pistes pour mathis-plugins » section of your report; nothing was recorded for them.'
  const { ops, refused } = pluginDepositOps(items, run.id, await $.clock.now(), Math.random, newPisteOpId)
  const notKept = refused.length > 0 ? ` NOT recorded: ${refused.join('; ')}.` : ''
  if (ops.length === 0) return `Nothing recorded for mathis-plugins.${notKept}`
  const out = await writePluginBox($, board.root, await hereId($), before => [...before, ...ops], new Set())
  if (out !== 'ok') return `Not recorded for mathis-plugins: ${out === 'nohome' ? 'this computer has no Claude folder for their file: write them in full in a « Pistes pour mathis-plugins » section of your report' : out === 'full' ? 'the side box of this discussion is full (the COO writes its changes first)' : out === 'unread' ? 'the side box of this discussion could not be read (it is never replaced)' : 'it could not be written'}; send it again later.${notKept}`
  await quietly(() => applyPluginPistesHere($, board.root))
  return `Deposited for mathis-plugins: ${ops.length} change(s) (${ops.map(o => `${o.op} ${neutralInPrompt(o.piste)}`).join(', ')}), apart from the retro waitlist; the COO's dashboard writes them in their own file, a piste already handed over refusing any change.${notKept}`
}

/**
 * Le chemin de la liste d'attente de la clé `pistes` (sans élément marqué pour mathis-plugins) ; `ranks` : le rang de
 * chaque élément dans l'appel d'origine quand les éléments marqués en ont été retirés, pour numéroter ses refus.
 * Les opérations de l'avis (`avis-keep`, `avis-drop`) se lisent à part, refusées hors du COO, et ne passent jamais par
 * une boîte : chez le COO, leurs écritures vont au clic de l'écrivain de la liste (`adviceRun`, `pistes-avis.ts`), dans
 * la même écriture que les boîtes ; `isAgent`, un spécialiste, les fait refuser.
 */
const waitlistPistesCall = async ($: any, input: unknown, ranks?: readonly number[], isAgent = false): Promise<string> => {
  const board = await ensureBoard($)
  if (!board || board.delegate) return 'Refused: "pistes" is for the COO discussion or a retro, never a worker.'
  const run = activeRun(board)
  const isCoo = board.cooHere !== undefined && !run
  // Une mission « Pistes de rétro » : les pistes « validée » de sa carte, relues à l'instant (illisible : null).
  const l = run && !isRetroRun(run) ? liveLaunchOf(run) : null
  const ofCard = l && isPistesCard({ id: l.card, start: l.start as LaunchStart, folder: l.folder, ...(l.of ? { of: l.of } : {}) }) ? await validatedOfCard($, board.root, l.card) : undefined
  if (!isCoo && !(run && isRetroRun(run)) && ofCard === undefined) return 'Refused: "pistes" is for the COO discussion or a retro mission; nothing was recorded.'
  if (ofCard === null) return 'Refused: the retro waitlist could not be read; nothing was recorded: send it again later.'
  // Une rétro dépose seulement dans un projet qui a un COO, celle qui relit la liste (étape « attente », née avec lui).
  if (!isCoo && !ofCard && !isWaitlistRetro(run!)) return 'Refused: this retro has no waitlist step (the project had no COO when it started): its unticked pistes go to « À reprendre » as before; nothing was recorded.'
  if (isCoo && !(await seatForWrite($)).ok) return 'Refused: this discussion does not hold the COO seat, or the missions file could not be read; nothing was recorded.'
  const by = isCoo ? COO_AUTHOR : run!.id
  const list = Array.isArray(input) ? input : []
  if (list.length === 0) return 'Nothing recorded: "pistes" takes [{"op": "add|edit|comment|drop", "piste": "<retro mission id>/<piste id>", "text", "files", "reason"}].'
  const now = await $.clock.now()
  const refused: string[] = []
  if (list.length > 20) refused.push(`changes ${21}-${list.length} (20 per call at most: send them again in another call)`)
  const ops: PisteOp[] = []
  const advice: AdviceChange[] = []
  const rank = (i: number): number => (ranks?.[i] ?? i) + 1
  for (const [i, one] of list.slice(0, 20).entries()) {
    // Une opération de l'avis : lue à part, jamais rangée avec les ordinaires ni déposée dans une boîte.
    if (isAdviceOp(one)) {
      const read = isCoo ? parseAdviceOp(one, rank(i)) : { rank: rank(i), why: 'the advice operations "avis-keep" and "avis-drop" are for the COO discussion only' }
      if ('why' in read) refused.push(`change ${read.rank} (${neutralInPrompt(read.why)})`)
      else advice.push(read)
      continue
    }
    const change = parsePisteChange(one)
    if ('why' in change) {
      refused.push(`change ${rank(i)} (${neutralInPrompt(change.why)})`)
      continue
    }
    const why = ofCard ? missionChangeRefusal(change, ofCard) : null
    if (why !== null) {
      refused.push(`change ${rank(i)} (${neutralInPrompt(why)})`)
      continue
    }
    if (isCoo && change.op === 'add') {
      refused.push(`change ${rank(i)} (the COO does not add pistes: a retro adds its own)`)
      continue
    }
    if (!isCoo && change.op === 'add' && !change.piste.startsWith(run!.id + '/')) {
      refused.push(`change ${rank(i)} (a retro adds only its own pistes, ${asciiJson(run!.id + '/<item id>')})`)
      continue
    }
    ops.push({ id: newPisteOpId(now + i, Math.random()), by, at: now, ...change })
  }
  const notKept = refused.length > 0 ? ` NOT recorded: ${refused.join('; ')}.` : ''
  if (ops.length === 0 && advice.length === 0) return `Nothing recorded.${notKept}`
  const session = await hereId($)
  const out = ops.length > 0 ? await writePisteBox($, board.root, session, before => [...before, ...ops], new Set()) : 'ok'
  const boxFailed = out !== 'ok' ? `Not recorded: ${out === 'full' ? 'the box of this discussion is full (its changes are applied by the COO first)' : out === 'unread' ? 'the box of this discussion could not be read (it is never replaced)' : 'it could not be written'}; send it again later.` : null
  if (boxFailed !== null && advice.length === 0) return `${boxFailed}${notKept}`
  if (ofCard) {
    // Plus rien à découper une fois ces écarts appliqués : la règle du bouton, sur la liste relue (sans ticket seulement).
    const got = run!.tickets.length === 0 ? await readWaitlist($, board.root) : null
    return `${missionDropsSaid(ops.map(o => o.piste), got?.state === 'read' && isNothingLeftAfterDrops(pistesOf(got.list), l!.card, ops.map(o => o.piste)))}${notKept}`
  }
  if (!isCoo) return `Deposited for the COO's dashboard: ${ops.length} change(s) (${ops.map(o => `${o.op} ${neutralInPrompt(o.piste)}`).join(', ')}); it applies them once each, a piste « en exécution » or « faite » refusing any change.${notKept}`
  // L'avis : ses écritures par le clic de l'écrivain, dans la même écriture que les opérations des boîtes.
  const adv =
    advice.length === 0
      ? null
      : adviceRun(advice, {
          isAgent,
          typedTurn: () => (typedTurn?.phase === 'started' ? typedTurn : null),
          typedNo: () => typedTurnNo,
          mayWrite: async () => (await seatForWrite($)).ok,
          rereadList: async () => {
            const got = await readWaitlist($, board.root)
            return got.state === 'read' ? got.list : null
          },
          shownIds: list => new Set(pistesWaitingOf(pistesOf(list), [], null, new Map()).rows.map(r => r.id)),
          ticks: pistesTicks,
        })
  const outcomes = await applyWaitlist($, adv?.click)
  const adviceSaid = adv ? ` Advice: ${await adv.said()}.` : ''
  if (adv) $.ui.invalidate('ui.render')
  if (boxFailed !== null) return `${boxFailed}${adviceSaid}${notKept}`
  if (ops.length === 0) return `${adviceSaid.trim()}${notKept}`
  // Une opération appliquée par le relevé des 5 s, entre son dépôt et cet appel : sa marque est déjà dans la liste.
  const relisted = await readWaitlist($, board.root)
  const marked = new Set(relisted.state === 'read' ? relisted.list.applied : [])
  const said = (o: PisteOp): string => {
    const mark = opMark(session, o.id)
    if (outcomes.has(mark) || !marked.has(mark)) return pisteOutcomeText(outcomes.get(mark))
    // Traitée par le relevé des 5 s : refusée si un refus porte sa marque, sinon appliquée (ou sans effet).
    const refusal = relisted.state === 'read' ? relisted.list.refused.find(r => r.op === mark) : undefined
    return refusal ? `refused: ${neutralInPrompt(refusal.why)}` : 'already handled by the dashboard (applied, or nothing to change; do not send it again)'
  }
  return `Waitlist: ${ops.map(o => `${o.op} ${neutralInPrompt(o.piste)}: ${said(o)}`).join('; ')}.${adviceSaid}${notKept}`
}

/**
 * La liste d'attente donnée à une rétro quand son étape `attente` commence : relue à l'instant, ses pistes
 * ouvertes citées comme des données, et les changements de cette discussion encore dans sa boîte, puis le compte de ses
 * pistes pour mathis-plugins encore dans sa boîte à part (pas encore écrites dans leur fichier).
 */
const attenteText = async ($: any, board: Board, run: Run): Promise<string> => {
  const got = await readWaitlist($, board.root)
  const session = await hereId($)
  const own = await readPisteBox($, board.root, session)
  // Pas encore appliqués : sans marque dans la liste relue (une liste illisible n'en prouve aucun).
  const applied = new Set(got.state === 'read' ? got.list.applied : [])
  const pending = own.state === 'read' ? own.box.ops.filter(o => { const op = soundPisteOp(o); return op !== null && !applied.has(opMark(session, op.id)) }).length : 0
  const said = retroWaitlistText(got.state, got.state === 'read' ? pistesOf(got.list) : [], run.id, pending)
  return said + pluginPendingText(await pluginPendingHere($, board.root, session))
}

/** L'adresse du réveil d'une mission, relue au moment de l'envoi : l'id de la discussion qui la porte, la référence du manager, et, pour la retrouver par son titre, celui de la mission et le numéro court qu'elle a noté. */
const wakeAddress = async ($: any, runId: string): Promise<{ owner: string | null; ref: string | null; title: string; n?: number }> => {
  await pull($)
  const run = ((await read($, boardAtom)) as Board | null)?.runs.find(r => r.id === runId)
  const owner = run && run.status === 'active' && isSafeId(run.owner) ? run.owner : null
  const ref = refOf((await readMainRef($, runId))?.main)
  return { owner, ref, title: run?.title ?? '', n: run && shortNumberOf(run) }
}

/**
 * Réveille le manager d'une mission (son Claude relit le tableau de bord) : texte fixe, adresse relue à
 * l'instant et contrôlée. Par le mod (`$.session.send`), sinon la phrase que Claude envoie par SendMessage
 * (refusé par le moteur quand cette discussion tourne en « auto mode » de Claude Code).
 */
const wakeManager = async ($: any, runId: string): Promise<string> => {
  const to = await wakeAddress($, runId)
  if (to.owner === null) return 'No wake-up sent: the mission is not open in any discussion. Once it is paused, the dashboard of this discussion closes it by itself, without archiving it.'
  let reason = 'not tried'
  try {
    const sent = await $.session.send({ to: { sessionId: to.owner }, text: WAKE_TEXT })
    if (sent?.isDelivered === true) return 'Its manager was woken up by the dashboard.'
    reason = String(sent?.reason ?? 'refused')
  } catch {
    reason = 'the engine refused the send'
  }
  return `The dashboard could not wake its manager (${neutralInPrompt(clip(reason, 120))}): send with SendMessage, to ${wakeTarget(to)}, exactly this text and nothing else: « ${WAKE_TEXT} ». If no session matches either way, or the send is refused, tell the user the mission waits until its discussion is opened.`
}

// ─── Réveil de jour ───────────────────────────────────────────────────────
//
// La discussion d'une mission dont une unité vient de finir, par sa propre
// écriture (`commit`, l'appel de l'outil flow, la fin de la discussion), réveille chaque mission en auto qui
// l'attendait (`wakeTargets` de `model.ts`). Invariant : « Le réveil ne part que vers la discussion qui tient la
// mission réveillée, avec un texte fixe ; il n'écrit rien dans cette mission et ne lance aucune commande. »


/**
 * Réveille la discussion qui tient la mission `runId` : adresse relue à l'instant et contrôlée (`wakeAddress`),
 * mission encore réveillable sur le board relu, texte fixe (`DAY_WAKE_TEXT`, ou `DAY_LIFT_TEXT` pour un second
 * réveil, `lift`). Envoi refusé ou non livré : rend la
 * consigne de repli pour Claude (SendMessage, puis « à rouvrir » par PushNotification), avec le titre relu ; livré :
 * '' ; rien d'envoyé (plus de titulaire, ou la mission relue n'est plus réveillable) : null.
 */
const wakeWaitingRun = async ($: any, runId: string, lift?: DayWake['lift']): Promise<DayWakeNote | '' | null> => {
  const said = lift ? DAY_LIFT_TEXT : DAY_WAKE_TEXT
  const to = await wakeAddress($, runId)
  if (to.owner === null) return null
  const run = ((await read($, boardAtom)) as Board | null)?.runs.find(r => r.id === runId)
  if (!run || !isWakeable(run, await $.clock.now())) return null
  let reason = 'not tried'
  try {
    const sent = await $.session.send({ to: { sessionId: to.owner }, text: said })
    if (sent?.isDelivered === true) return ''
    reason = String(sent?.reason ?? 'refused')
  } catch {
    reason = 'the engine refused the send'
  }
  const text = `The dashboard could not wake the manager of mission ${neutralQuoted(to.title)}, ${lift === 'coo' ? 'which a closed or archived mission held until now' : lift ? 'which a group of your mission held until now' : 'which waited for a group of your mission that just finished'} (${neutralInPrompt(clip(reason, 120))}): send with SendMessage, to ${wakeTarget(to)}, exactly this text and nothing else: « ${said} ». If no session matches either way, or the send is refused, send one PushNotification (a deferred tool: load it with ToolSearch, select:PushNotification) with exactly this text and nothing else: « ${reopenNotice(to.title)} ». Launch nothing else for that mission.`
  return { text, title: to.title }
}

/**
 * Après une sauvegarde tenue de `board` dans le fichier des missions : les missions réveillables que la mission tenue
 * ici y retenait (`savedHolds`), pour que leur levée compte même si la copie levée s'écrit avant que `wakeWaiting` relise.
 */
const noteSavedHolds = (board: Board, now: number) => {
  const writer = activeRun(board)
  if (!writer || board.delegate) return
  const entries = coordSeen?.state === 'read' ? coordSeen.entries : []
  for (const b of board.runs) if (b.id !== writer.id && isWakeable(b, now) && isHeldByRun(board, b.id, writer.id, planWaitsOf(entries, b.id), coordForces(b.id))) savedHolds.add(dayLiftKey(writer.id, b.id))
}

/**
 * Après une écriture de cette discussion (`before` → `after`) : réveille les missions qui attendaient une unité que
 * cette écriture a finie dans la mission tenue ici (active ici avant l'écriture). Rien dans un worker ; sans mission
 * tenue ici (le COO, une mission mise de côté), jamais le « terminé » : les réveils encore dus se retentent, et la
 * discussion qui tient le siège du COO envoie le second texte quand son écriture lève la dernière retenue d'une
 * mission close ou archivée (`cooLiftsOf`) ; une relecture ou une
 * sauvegarde après fusion ne passe pas par ici. Le réveil ne part qu'une fois
 * la fin de l'unité tenue dans le fichier des missions (`saveNow` vrai) : sinon il reste dû (`dayWakesDue`), et se
 * retente à la prochaine écriture d'ici qui tient, si son unité est encore finie sur le board d'après. Une paire envoyée
 * (livrée, ou sa consigne de repli gardée) ne repart plus de ce processus. Le second réveil (`liftTargets`, texte
 * `DAY_LIFT_TEXT`) suit le même chemin : dû, il tombe quand la mission réveillée est de nouveau retenue par la mission
 * qui écrit ; sa marque (`dayLifted`) tombe quand le board d'avant ou d'après montre la mission de nouveau retenue par
 * elle. Une mission qui reçoit le « terminé » dans cette écriture ne reçoit pas le second texte, envoyé une fois par
 * mission et par écriture.
 */
const wakeWaiting = async ($: any, before: Board, after: Board) => {
  if (before.delegate || after.delegate) return
  const writer = activeRun(before)
  const entries = coordSeen?.state === 'read' ? coordSeen.entries : []
  const now = await $.clock.now()
  const waitsOf = (id: string) => planWaitsOf(entries, id)
  const forcesOf = (id: string) => coordForces(id)
  const isHeldAgain = (w: { writer: string; run: string }) => isHeldByRun(after, w.run, w.writer, waitsOf(w.run), forcesOf(w.run))
  // Une mission de nouveau retenue par la mission qui l'avait libérée, sur le board d'avant (retenue par une relecture
  // ou une écriture d'une autre discussion, sans écriture d'ici entre-temps) ou d'après : une nouvelle levée la
  // réveillera encore.
  for (const [key, mark] of dayLifted) if (isHeldAgain(mark) || isHeldByRun(before, mark.run, mark.writer, waitsOf(mark.run), forcesOf(mark.run))) dayLifted.delete(key)
  const targets = writer ? wakeTargets(before, after, writer.id, now, waitsOf, forcesOf) : []
  const fresh = new Map<string, DayWake>()
  for (const t of targets) {
    const key = `${writer!.id}/${t.group}>${t.run}`
    if (!dayWoken.has(key)) fresh.set(key, { writer: writer!.id, group: t.group, run: t.run })
  }
  for (const run of writer ? liftTargets(before, after, writer.id, now, waitsOf, forcesOf) : []) {
    const key = dayLiftKey(writer!.id, run)
    if (!dayLifted.has(key)) fresh.set(key, { writer: writer!.id, group: '', run, lift: 'writer' })
  }
  // Sans mission tenue ici, avant comme après (le COO) : les retenues qu'une mission close ou archivée par cette écriture
  // levait. Le réveil ne part que d'une discussion qui tient le siège du COO, relu avant l'envoi.
  for (const l of !writer && !activeRun(after) ? cooLiftsOf(before, after, now, waitsOf, forcesOf) : []) {
    const key = dayLiftKey(l.writer, l.run)
    if (!dayLifted.has(key)) fresh.set(key, { writer: l.writer, group: '', run: l.run, lift: 'coo' })
  }
  // Une levée neuve de la mission tenue ici ne compte que si la retenue a été dans le fichier des missions : la mission
  // retenue ne la connaît que par lui (un lien posé puis annulé par une même tentative ratée, jamais sauvegardé, ne
  // réveille personne). Une copie écrite par ce processus qui la portait (`savedHolds`, quel que soit l'ordre des
  // sauvegardes), ou le fichier relu qui la montre encore ; illisible ou absent : elle compte (un réveil en double plutôt
  // qu'un réveil manqué). Une levée du COO n'y passe pas, par choix : ses écritures se font d'ordinaire sur le fichier
  // relu à l'instant, mais `savedHolds` ne note rien sans mission tenue et l'ordre des sauvegardes n'est pas garanti ; un
  // réveil en double (une copie d'ici jamais sauvegardée, désarchivée puis archivée aussitôt) plutôt qu'un réveil manqué.
  if ([...fresh].some(([key, w]) => w.lift === 'writer' && !savedHolds.has(key))) {
    // Une relecture qui lève vaut un fichier illisible : les levées comptent.
    const { board: saved, isUnread } = await readStored($, after.root).catch(() => ({ board: null, isUnread: true }))
    if (!isUnread && saved) for (const [key, w] of fresh) if (w.lift === 'writer' && !savedHolds.has(key) && !isHeldByRun(saved, w.run, w.writer, waitsOf(w.run), forcesOf(w.run))) fresh.delete(key)
  }
  if (fresh.size === 0 && dayWakesDue.size === 0) return
  // La fin de l'unité écrite dans le fichier avant le réveil : la mission réveillée la relit tout de suite. Une
  // écriture qui n'a pas tenu ne réveille pas (la mission réveillée y relirait la retenue) : le réveil reste dû.
  if (!(await saveNow($))) {
    for (const [key, wake] of fresh) dayWakesDue.set(key, wake)
    return
  }
  // Les réveils dus pris d'un coup, avant toute attente : un appel parallèle ne les reprend pas.
  const due = [...dayWakesDue]
  dayWakesDue.clear()
  const alive = [...due.filter(([, w]) => (w.lift ? !isHeldAgain(w) : isUnitFinished(after, w.writer, w.group))), ...fresh]
  // Les « terminé » d'abord : une mission qui en reçoit un dans cette écriture ne reçoit pas le second texte.
  const pending = new Map<string, DayWake>([...alive.filter(([, w]) => !w.lift), ...alive.filter(([, w]) => w.lift)])
  const sentTo = new Set<string>()
  for (const [key, wake] of pending) {
    if (wake.lift ? dayLifted.has(key) : dayWoken.has(key)) continue
    if (wake.lift && sentTo.has(wake.run)) {
      dayLifted.set(key, { writer: wake.writer, run: wake.run })
      savedHolds.delete(key)
      continue
    }
    // Le siège du COO relu juste avant chaque réveil du COO qui partirait : perdu, ce réveil tombe ; le fichier
    // illisible, il reste dû.
    if (wake.lift === 'coo') {
      // Une relecture qui lève vaut un fichier illisible : le réveil reste dû.
      const seat = await seatForWrite($).catch(() => ({ ok: false as const, why: 'unread' as const }))
      if (!seat.ok) {
        if (seat.why === 'unread') dayWakesDue.set(key, wake)
        continue
      }
    }
    let note: DayWakeNote | '' | null
    try {
      note = await wakeWaitingRun($, wake.run, wake.lift)
    } catch {
      // Une relecture qui lève : ce réveil reste dû, jamais perdu, et les suivants se tentent quand même.
      dayWakesDue.set(key, wake)
      continue
    }
    if (note === null) continue
    sentTo.add(wake.run)
    if (wake.lift) {
      dayLifted.set(key, { writer: wake.writer, run: wake.run })
      savedHolds.delete(key)
    } else dayWoken.add(key)
    if (note !== '') pushDayWakeNote(note)
  }
}

/**
 * La clé `titles` de `coordinate` (le Claude du COO, chez le titulaire du siège) : 50 titres au plus par appel, chacun
 * avec l'id de son entrée « À reprendre ». La feuille de route se relit à l'instant et le mod prend lui-même l'empreinte
 * du texte de chaque entrée ; l'envoi n'écrit que si la feuille de route et l'état gardé se lisent, tout ou rien. Le
 * fichier de la feuille de route n'est jamais réécrit pour un titre.
 */
const recordTitles = async ($: any, raw: unknown): Promise<string> => {
  if (!Array.isArray(raw)) return 'Titles refused, nothing recorded: "titles" takes a list [{"id": "<entry id>", "title": "<short title>"}].'
  if (raw.length > TITLES_MAX) return `Titles refused, nothing recorded: ${TITLES_MAX} titles per call at most; send them in several calls.`
  const seat = await seatForWrite($)
  if (!seat.ok) return 'Titles refused, nothing recorded: this discussion does not hold the COO seat, or the missions file could not be read.'
  const r = await readRoadmap($, seat.local, true)
  if (r.read === null || r.read === 'unread' || !r.read.ok) return 'Titles refused, nothing recorded: the roadmap, or what the dashboard keeps of it, could not be read, or the roadmap is out of format; try again once it reads.'
  const plan = planTitles(raw, r.read.entries)
  const refused = plan.refused.length > 0 ? ` Refused: ${plan.refused.map(x => `${neutralInPrompt(x.id)} (${neutralInPrompt(x.why)})`).join(', ')}.` : ''
  const leftLine = (titles: RoadmapTitles | undefined): string => {
    const n = untitledIds((r.read as Roadmap & { ok: true }).entries, titles).length
    return ` ${n} « À reprendre » entr${n === 1 ? 'y to title (open, or a complement) has' : 'ies to title (open, or a complement) have'} no title yet.`
  }
  if (Object.keys(plan.kept).length === 0) return `No title recorded.${refused}${leftLine(r.titles)}`
  if (!(await saveRoadmapState($, seat.local.root, { titles: plan.kept }))) return 'Titles refused, nothing recorded: the roadmap state could not be read or written; try again.'
  roadmapNowCache = await readRoadmap($, seat.local, true)
  $.ui.invalidate('ui.render')
  // Le reste se compte sur les titres relus après l'écriture (un état reparti de neuf entre-temps en a perdu) ; une relecture
  // ratée ne dit rien d'eux : le compte part alors de ce qui était gardé, plus ce qui vient de s'écrire.
  const after = roadmapNowCache.read === 'unread' ? { ...(r.titles ?? {}), ...plan.kept } : roadmapNowCache.titles
  return `Titles recorded: ${Object.keys(plan.kept).join(', ')}.${refused}${leftLine(after)}`
}

/**
 * L'ordre de priorité des cartes prêtes, envoyé par le COO (`coordinate.order`, seul dans son appel) : le rang 1 à n des
 * cartes nommées, retiré de toute autre carte, en une écriture de la liste des cartes qui ne change rien d'autre ; tout
 * l'envoi refusé sur un id en cause (`parseCardsOrder`), ou quand une carte nommée est lancée ou retirée entre la lecture
 * et l'écriture. Une carte en lancement se range comme une carte prête.
 */
const orderCall = async ($: any, raw: unknown): Promise<string> => {
  const seat = await seatForWrite($)
  if (!seat.ok) return `Nothing is written: ${cardWriteWhyEn(seat.why === 'unread' ? 'board-unread' : 'not-seat')}`
  const now = await $.clock.now()
  const runs = [...seat.local.runs, ...(seat.stored?.runs ?? [])]
  const got = await readCards($)
  if (got.state === 'unread') return `Nothing is written: ${cardWriteWhyEn('unread')}`
  const isLaunched = (c: LaunchCard, among: readonly Run[]) => cardStateOf(c, among, now).kind === 'launched'
  const order = parseCardsOrder(raw, got.cards, c => isLaunched(c, runs))
  if ('refused' in order) return `Order refused: ${order.refused}.`
  const out = await writeCards($, { kind: 'rank', ids: order.ids, expect: (fresh, among) => order.ids.every(id => fresh.some(c => c.id === id && !isLaunched(c, among))) })
  if (out.state === 'stale') return 'Nothing is written: a card of the order was launched or removed meanwhile; send the order again.'
  if (out.state !== 'ok' && out.state !== 'none') return `Nothing is written: ${orderWriteWhyEn(out.state)}`
  $.ui.invalidate('ui.render')
  const unranked = got.cards.filter(c => isOrdinaryCard(c) && !order.ids.includes(c.id) && !isLaunched(c, runs)).map(c => c.id)
  return `Order of the launch cards ${out.state === 'ok' ? 'written' : 'unchanged'}: ${order.ids.map((id, i) => `${i + 1} ${id}`).join(', ')}.${unranked.length > 0 ? ` Without a rank now: ${unranked.join(', ')}.` : ''}`
}

/**
 * Le champ `coordinate` de l'outil `flow`, dans la discussion du COO seulement : les consignes qu'il
 * écrit. `close` : demander la clôture d'une mission, sans archivage ni marque de livraison ; une mission en
 * pause est close tout de suite par le mod du COO, une mission ouverte reçoit une entrée et un réveil. `toClose`
 * (le contrôle à l'instant des discussions à fermer, refusé à un spécialiste), `discussionsClosed` (leur compte rendu, de même) et `order` (l'ordre des cartes, `orderCall`) vont chacun seul. `titles` : les
 * titres des entrées « À reprendre » (`recordTitles`).
 */
const coordinateCall = async ($: any, input: unknown, isAgent = false): Promise<string> => {
  const board = await ensureBoard($)
  if (!board || board.delegate || activeRun(board) || board.cooHere === undefined) return 'Refused: "coordinate" is for the COO discussion only.'
  const x = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  const close = Array.isArray(x.close) ? x.close : []
  const cuts = Array.isArray(x.cutAuto) ? x.cutAuto.slice(0, 20) : []
  const gleaned: unknown[] = Array.isArray(x.gleaned) ? x.gleaned.slice(0, 20) : []
  const isExisting = x.gleanedExisting === true
  const isTitles = x.titles !== undefined
  const taken = Array.isArray(x.taken) ? x.taken.slice(0, 40) : []
  const answers = Array.isArray(x.answer) ? x.answer.slice(0, 20) : []
  const redos = Array.isArray(x.redo) ? x.redo.slice(0, 20) : []
  const instructs = Array.isArray(x.instruct) ? x.instruct.slice(0, 20) : []
  const oppositions = Array.isArray(x.contradiction) ? x.contradiction.slice(0, 20) : []
  const compatibles = Array.isArray(x.compatible) ? x.compatible.slice(0, 20) : []
  // Une opposition hors liste, ou au-delà de 20 : rien ne se marque vu (elle passerait sans question).
  const notTaken = [
    ...(x.contradiction !== undefined && !Array.isArray(x.contradiction) ? ['"contradiction" must be a list [{"first", "second", "subject"}]'] : []),
    ...(Array.isArray(x.contradiction) && x.contradiction.length > 20 ? [`contradictions ${21}-${x.contradiction.length} were not read (20 per call at most)`] : []),
    ...(x.compatible !== undefined && !Array.isArray(x.compatible) ? ['"compatible" must be a list [{"missions", "subject"}]'] : []),
    ...(Array.isArray(x.compatible) && x.compatible.length > 20 ? [`compatible subjects ${21}-${x.compatible.length} were not read (20 per call at most)`] : []),
  ]
  const isSeenAsked = x.decisionsSeen === true
  const isNightOn = x.nightOn === true
  const nights = Array.isArray(x.night) ? x.night.slice(0, 20) : []
  const toClose = sessionIdsOf(x.toClose)
  const closedDiscussions = Array.isArray(x.discussionsClosed) ? x.discussionsClosed : []
  if (x.toClose !== undefined || x.discussionsClosed !== undefined) {
    // Seuls dans leur appel : le contrôle d'abord, le compte rendu ensuite, jamais mêlés à une autre consigne (refusée
    // en entier, jamais une partie appliquée en silence).
    // Une liste vide aussi : elle a sa réponse (« none of these », « Nothing is written »), jamais le chemin des autres clés.
    if (Object.keys(x).some(k => k !== 'toClose' && k !== 'discussionsClosed') || (x.toClose !== undefined && x.discussionsClosed !== undefined))
      return 'Refused, nothing of this call applied: send "toClose" first, alone in its call, then "discussionsClosed", alone in another call; send any other instruction in a call of its own.'
    // Seul le fil principal du COO contrôle et trace une fermeture : un spécialiste n'a ni ids rendus, ni trace, ni remise.
    if (isAgent) return 'Refused: "toClose" and "discussionsClosed" are sent only by the COO discussion itself, never by a specialist; nothing recorded, close nothing.'
    return x.toClose !== undefined ? await checkToClose($, toClose, isAgent) : await recordClosed($, closedDiscussions, isAgent)
  }
  // L'ordre des cartes : seul dans son appel, une écriture de la liste des cartes faite ou refusée en entier.
  if (x.order !== undefined) {
    if (Object.keys(x).some(k => k !== 'order')) return 'Refused, nothing of this call applied: send "order" alone in its call; send any other instruction in a call of its own.'
    return await orderCall($, x.order)
  }
  // Le prompt des pistes pour mathis-plugins, à la demande de la personne : seul dans son appel.
  if (x.pluginPistes !== undefined) {
    if (Object.keys(x).some(k => k !== 'pluginPistes')) return 'Refused, nothing of this call applied: send "pluginPistes" alone in its call; send any other instruction in a call of its own.'
    return await pluginPistesCall($, x.pluginPistes, isAgent)
  }
  // La fin de la demande unique : seule dans son appel, comme le contrôle.
  if (x.unmarked !== undefined) {
    if (Object.keys(x).some(k => k !== 'unmarked')) return 'Refused, nothing of this call applied: send "unmarked" alone in its call; send any other instruction in a call of its own.'
    return await recordUnmarked($, x.unmarked, isAgent)
  }
  if (!isNightOn && nights.length === 0 && close.length === 0 && cuts.length === 0 && gleaned.length === 0 && !isExisting && !isTitles && taken.length === 0 && answers.length === 0 && redos.length === 0 && instructs.length === 0 && oppositions.length === 0 && compatibles.length === 0 && !isSeenAsked && notTaken.length === 0)
    return 'Nothing to coordinate: "coordinate" takes {"close": [{"mission": "<mission id>"}]}, {"cutAuto": [{"mission": "<mission id>"}]}, {"gleaned": [{"mission", "added", "attached"}]}, {"gleanedExisting": true}, {"titles": [{"id", "title"}]}, {"taken": [{"mission", "item", "by": {"mission", "ticket"}}]}, {"answer": [{"mission", "question", "seen", "file", "series"}]}, {"redo": [{"mission", "file", "series"}]}, {"instruct": [{"mission", "file", "series", "origin"}]}, {"contradiction": [{"first", "second", "subject"}]}, {"compatible": [{"missions", "subject"}]}, {"night": [{"mission", "watch", "act", "group"}]}, {"toClose": ["<session id>"]}, {"discussionsClosed": [{"session", "state", "why"}]}, {"unmarked": "yes" | "no" | "none"}, {"order": ["<card id>", …]} or {"decisionsSeen": true}.'
  const out: string[] = []
  if (isNightOn) out.push(await recordNightOn($))
  for (const one of nights) out.push(await recordNight($, one))
  for (const one of cuts) out.push(await recordCut($, one))
  for (const one of answers) out.push(await recordAnswer($, one))
  for (const one of redos) out.push(await recordRedo($, one))
  for (const one of instructs) out.push(await recordInstruct($, one, isAgent))
  // Un champ illisible ne se rattache à aucune opposition : il bloque jusqu'au relevé suivant.
  if (notTaken.length > 0) {
    out.push(`Not read: ${notTaken.join('; ')}.`)
    decisionsFailed.add('*')
  }
  // « Rien à demander » (les deux missions closes, ou l'une partie) compte comme traité : le redemander ne changerait rien.
  const isSettled = (said: string) => said.startsWith('Opposition recorded') || said.startsWith('Already recorded') || said.startsWith(NOTHING_TO_ASK)
  // Chaque opposition et chaque sujet compatible ratés restent notés, par leur contenu, jusqu'à ce qu'ils soient écrits.
  const keyOf = (one: unknown) => JSON.stringify(one ?? null)
  for (const one of oppositions) {
    const said = await recordContradiction($, one)
    if (isSettled(said)) decisionsFailed.delete(keyOf(one))
    else decisionsFailed.add(keyOf(one))
    out.push(said)
  }
  for (const one of compatibles) {
    const said = await recordCompatible($, one)
    if (said.startsWith('Noted as compatible') || said.startsWith('Already noted') || said.startsWith(NOTHING_TO_ASK)) decisionsFailed.delete(keyOf(one))
    else decisionsFailed.add(keyOf(one))
    out.push(said)
  }
  // Le relevé jugé ne se marque vu que si ce qu'il a fait relever est écrit depuis le dernier relevé : sinon ses décisions
  // reviendraient sans question.
  if (isSeenAsked) out.push(decisionsFailed.size === 0 ? await markReviewedDecisions($) : 'Not marked as reviewed: an opposition or a compatible subject was not recorded since your last statement; send each of them again (the same content), then {"decisionsSeen": true}.')
  if (taken.length > 0) out.push(await markTaken($, taken))
  if (gleaned.length > 0) out.push(await markGleaned($, gleaned, (x.gleaned as unknown[]).length, x.postponed !== undefined))
  if (isExisting) {
    const seat = await seatForWrite($)
    out.push(!seat.ok ? 'The first gleaning was not recorded: this discussion does not hold the COO seat, or the missions file could not be read.' : (await saveRoadmapState($, seat.local.root, { gleanedAt: await $.clock.now() })) ? 'The first gleaning of the existing journal and reports is recorded: it is not asked again.' : 'The first gleaning could not be recorded (what the dashboard keeps could not be read or written); send it again.')
  }
  if (isTitles) out.push(await recordTitles($, x.titles))
  for (const one of close.slice(0, 20)) {
    const id = one !== null && typeof one === 'object' ? (one as Record<string, unknown>).mission : undefined
    if (!isSafeId(id)) {
      out.push('A "close" without a well-formed mission id was refused.')
      continue
    }
    out.push(await requestClose($, id))
  }
  return out.join(' ')
}

/**
 * « ⇥ Forcer » chez le COO : une entrée du fichier de coordination pour la seule paire nommée (le groupe
 * retenu d'une mission, le groupe attendu d'une autre), lue par le mod du manager à sa relecture suivante.
 */
const requestForce = async ($: any, d: { mission: string; held: string; run: string; group: string; on?: 'plan' }): Promise<string> => {
  const board: Board | null = await read($, boardAtom)
  const mission = board?.runs.find(r => r.id === d.mission)
  if (!mission || !board?.runs.some(r => r.id === d.run)) return '◆ Rien n’est forcé : la mission n’est plus dans le fichier des missions.'
  const now = await $.clock.now()
  const id = newEntryId(now, Math.random())
  const isAlready = (entries: readonly unknown[]) => forcesFor(liveEntries(entries, () => false), d.mission).some(f => f.held === d.held && f.run === d.run && f.group === d.group && f.on === d.on)
  const written = await writeCoordination($, entries => (isAlready(entries) ? null : [...entries, { id, kind: 'force', run: d.mission, at: now, held: d.held, awaited: { run: d.run, group: d.group }, ...(d.on === 'plan' ? { on: 'plan' } : {}) }]))
  if (written === 'none') return '◆ Déjà forcé.'
  if (written !== 'ok') return `◆ Rien n’est forcé : ${coordWriteWhy(written)}`
  return `◆ Forcé : ${unitName(d.held)} de « ${neutralLine(clip(mission.title, 60))} » part sans attendre (cette paire seulement).`
}

/**
 * Des pistes de rétro déjà prises ailleurs, marquées par le COO : une entrée « taken » chacune, contrôlée
 * (la rétro porte la piste, l'autre mission existe et n'est pas la même, le ticket a la forme d'un id).
 */
const markTaken = async ($: any, list: readonly unknown[]): Promise<string> => {
  const board: Board | null = await read($, boardAtom)
  const now = await $.clock.now()
  const fresh: CoordTaken[] = []
  const refused: string[] = []
  for (const [i, one] of list.entries()) {
    const x = one !== null && typeof one === 'object' && !Array.isArray(one) ? (one as Record<string, unknown>) : {}
    const by = x.by !== null && typeof x.by === 'object' && !Array.isArray(x.by) ? (x.by as Record<string, unknown>) : {}
    const retro = board?.runs.find(r => r.id === x.mission)
    const other = board?.runs.find(r => r.id === by.mission)
    // Seulement une piste de sa rétro encore « à faire » : une piste déjà découpée ou finie ne se marque plus
    // (la marque bloquerait ensuite sa fin dans la rétro).
    const item = retro ? retroItems(retro).find(it => it.id === x.item) : undefined
    const hasItem = item?.status === 'todo'
    // La marque garde le libellé jugé : une rétro qui renumérote ses pistes ne la déplace pas sur une autre.
    const label = item?.label
    const entry = { id: newEntryId(now + i, Math.random()), kind: 'taken' as const, run: String(x.mission), at: now, item: String(x.item), ...(label !== undefined ? { label } : {}), by: { run: String(by.mission), ticket: String(by.ticket) } }
    if (!retro || !other || !hasItem || soundEntry(entry) === null) refused.push(`item ${i + 1}`)
    else if (!fresh.some(f => f.run === entry.run && f.item === entry.item)) fresh.push(entry)
  }
  if (fresh.length === 0) return `No piste marked taken${refused.length > 0 ? ` (refused: ${refused.join(', ')}: unknown mission, piste not « todo » in its retro, or a ticket id out of form)` : ''}.`
  const written = await writeCoordination($, entries => {
    const live = liveEntries(entries, () => false)
    // Déjà marquée : la piste que les marques existantes désignent aujourd'hui (par leur libellé), pas leur ancien id.
    const missing = fresh.filter(f => { const r = board?.runs.find(x => x.id === f.run); return !takenFor(live, f.run, r ? retroItems(r) : undefined).has(f.item) })
    return missing.length === 0 ? null : [...entries, ...missing]
  })
  if (written !== 'ok' && written !== 'none') return `Pistes not marked taken: ${coordWriteWhy(written)}`
  return `Marked taken elsewhere: ${fresh.length} piste(s); the retro shows them so and leaves them out of its cut.${refused.length > 0 ? ` Refused: ${refused.join(', ')} (unknown mission, piste not « todo » in its retro, or a ticket id out of form).` : ''}`
}

/**
 * Des missions closes relevées par le COO : une entrée « gleaned » chacune (partie avec sa mission), seulement sur une
 * déclaration prouvée (`gleanVerdict`) contre la feuille de route relue à l'instant, sans rien écrire de ce qu'elle garde ;
 * une déclaration refusée ou remise n'écrit rien (une remise contrôlée se note en mémoire : la mission quitte la tête du
 * relevé, `postponeMission`). `total` : combien l'appel en portait (20 lues au plus).
 * `isStrayPostponed` : un « postponed » envoyé à côté de « gleaned », hors des éléments : la remise voulue ne se lit pas,
 * chaque élément est refusé et rien n'est écrit.
 */
const markGleaned = async ($: any, items: readonly unknown[], total: number, isStrayPostponed: boolean): Promise<string> => {
  // Le fichier des missions relu d'abord : une mission reprise puis close de nouveau depuis le relevé n'est pas notée relevée.
  if (!(await pull($))) return `Gleaned missions not recorded: ${SEAT_UNREAD}`
  const board: Board | null = await read($, boardAtom)
  if (!board) return `Gleaned missions not recorded: ${SEAT_UNREAD}`
  // Les entrées vues gardées avant cet appel, puis la feuille de route relue sans rien écrire (`isMine` faux).
  const state = await loadRoadmapState($, board.root)
  // Un état gardé en partie mis de côté (`aside`) a perdu des entrées vues : il ne prouve plus qu'une entrée est neuve.
  const seen = state === 'unread' || 'broken' in state || state.aside !== undefined ? null : state.seen
  const roadmap = await readRoadmapFile($, board, false)
  const statement = cooStatement(board, { now: await $.clock.now(), roadmap, ...(await numbersCtx($)) })
  const verdicts = gleanVerdicts(items, { statement, seen, runs: board.runs }, isStrayPostponed)
  // Un relevé remis, contrôlé comme une déclaration juste : rien n'est noté, la mission sort de la tête du relevé (en mémoire).
  for (const v of verdicts) if (v.kind === 'postponed') postponeMission(v.mission)
  // Seulement une mission close : relevée à sa clôture (une mission reprise puis close de nouveau se relève encore).
  const known = recordedOf(verdicts)
  if (known.length === 0) return gleanAnswer(verdicts, total, null)
  const now = await $.clock.now()
  const written = await writeCoordination($, entries => {
    const already = gleanedRuns(liveEntries(entries, () => false))
    const fresh = known.filter(id => (already.get(id) ?? -1) < (board?.runs.find(r => r.id === id)?.finishedAt ?? 0))
    return fresh.length === 0 ? null : [...entries, ...fresh.map((run, i) => ({ id: newEntryId(now + i, Math.random()), kind: 'gleaned', run, at: now }))]
  })
  return gleanAnswer(verdicts, total, written === 'ok' || written === 'none' ? null : coordWriteWhy(written))
}


/**
 * Les discussions de managers encore à fermer, recalculées à l'instant (`discussionsToCloseBoth`) : le fichier des
 * missions relu et fusionné, la copie d'ici et celle du fichier d'accord, le siège tenu ici, le fichier de coordination
 * relu (absent : aucune trace). null quand l'un ne se relit pas ou que le siège n'est pas ici : alors rien n'est à fermer.
 */
const toCloseNow = async ($: any, isAgent: boolean): Promise<{ list: ToClose[]; root: string } | null> => {
  if (!(await pull($))) return null
  const seat = await seatForWrite($)
  if (!seat.ok || !seat.stored) return null
  const root = seat.local.root
  const list = await toCloseFrom($, root, seat.local.runs, seat.stored.runs, undefined, isUnmarkedTurn(isAgent))
  return list === null ? null : { list, root }
}

/**
 * Le tour en cours est celui du oui à la demande unique (`unmarkedYesTurn`, le même tour tapé, encore ouvert), et l'appel
 * vient du fil principal : alors seulement les missions archivées sans marque comptent parmi les discussions à fermer.
 */
const isUnmarkedTurn = (isAgent: boolean): boolean => !isAgent && unmarkedYesTurn !== null && unmarkedYesTurn === typedTurn && typedTurn?.phase === 'started'

/**
 * Les discussions à fermer, sans plafond (le plafond ne borne que le texte du relevé : un contrôle ne refuse jamais une
 * discussion parce que d'autres l'attendent avant elle), vues d'ici : la copie d'ici `local` et celle du fichier commun
 * `stored` (`discussionsToCloseBoth` ; null : la copie d'ici seule, pour le seul compte d'un toast quand l'archivage n'est
 * pas sûr d'être écrit), le fichier de coordination relu (absent : aucune trace) ; `only` : ces missions seules. null
 * quand le fichier de coordination ne se relit pas. `withUnmarked` : aussi les missions archivées sans marque (`closable`).
 * `appOf` : l'id d'app des missions (`appOfNow`), pour les textes de fermeture ; le contrôle et le compte rendu s'en passent.
 */
const toCloseFrom = async ($: any, root: string, local: readonly Run[], stored: readonly Run[] | null, only?: ReadonlySet<string>, withUnmarked = false, appOf?: AppOf): Promise<ToClose[] | null> => {
  const got = await readCoordination($, root)
  if (got.state === 'unread') return null
  const entries = got.state === 'read' ? got.file.entries.flatMap(raw => soundEntry(raw) ?? []) : []
  return closable(local, stored, entries, await hereId($), only, withUnmarked, appOf)
}

/**
 * L'id d'app de chaque mission, lu sur la liste des cartes relue (`appSessionOf`) ; liste illisible : aucun ; un
 * lancement dont cette discussion doute (`isAppDoubted`, sa marque peut-être pas encore écrite) : aucun.
 */
const appOfNow = async ($: any): Promise<AppOf | undefined> => {
  const got = await readCards($)
  if (got.state === 'unread') return undefined
  const cards = got.cards
  return run => appSessionOf(run, cards, isAppDoubted)
}

/**
 * `coordinate.toClose` : le contrôle à l'instant, avant tout arrêt. Rend, parmi les ids demandés, ceux qui sont encore à
 * fermer d'après `toCloseNow`, et eux seuls ; hors du siège ou sans relecture sûre : aucun.
 */
const checkToClose = async ($: any, asked: readonly string[], isAgent: boolean): Promise<string> => {
  const now = await toCloseNow($, isAgent)
  if (!now) return 'Discussions still to close: none (the missions file or the coordination file could not be read, or this discussion does not hold the COO seat); close nothing.'
  const live = new Set(now.list.map(d => d.session))
  const still = asked.filter((id, i) => live.has(id) && asked.indexOf(id) === i)
  return still.length === 0 ? 'Discussions still to close: none of these; close nothing, and send no report for them.' : `Discussions still to close: ${still.map(id => `"${id}"`).join(', ')}; close these only, never another id of your list.`
}

/**
 * `coordinate.discussionsClosed` : le compte rendu du Claude du COO. Chaque discussion encore à fermer à l'instant
 * (`toCloseNow`) et rendue avec un état connu reçoit une trace par mission qui la désigne ; un état hors liste, ou un
 * id que le contrôle ne rendrait pas, est refusé et rien ne s'écrit pour lui. Écriture refusée : rien n'est écrit, la
 * discussion revient au relevé suivant. L'état « remise » (`POSTPONED_STATE`) n'écrit aucune trace : la discussion
 * reste à fermer, notée remise en mémoire (`postponeSessions`), hors de la tête du relevé.
 */
const recordClosed = async ($: any, items: readonly unknown[], isAgent: boolean): Promise<string> => {
  // Le tour du oui à la demande unique, jugé à l'entrée pour le tour d'écriture (le contrôle, `toCloseNow`, le rejuge après
  // ses attentes : un tour fini entre-temps y fait refuser les discussions sans marque, jamais l'inverse).
  const withUnmarked = isUnmarkedTurn(isAgent)
  const now = await toCloseNow($, isAgent)
  if (!now) return 'Nothing is written: the missions file or the coordination file could not be read, or this discussion does not hold the COO seat; these discussions come back at the next statement.'
  const refused: string[] = []
  const traced: { run: string; session: string; state: DiscussionState }[] = []
  const later: string[] = []
  const seen = new Set<string>()
  for (const raw of items.slice(0, UNMARKED_MAX)) {
    const x = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    const session = x.session
    const state = x.state
    const found = typeof session === 'string' ? now.list.find(d => d.session === session) : undefined
    if (found && seen.has(found.session)) {
      refused.push(`"${found.session}" (sent twice: the first one counts)`)
      continue
    }
    // Remise : jamais une trace (un état hors `DISCUSSION_STATES` rendrait l'entrée mal formée), la discussion reste due.
    if (found && state === POSTPONED_STATE) {
      seen.add(found.session)
      later.push(found.session)
      continue
    }
    if (!found || !DISCUSSION_STATES.includes(state as DiscussionState)) {
      refused.push(typeof session === 'string' && isSessionId(session) ? `"${session}"` : 'an id out of form')
      continue
    }
    seen.add(found.session)
    for (const r of found.runs) traced.push({ run: r.id, session: found.session, state: state as DiscussionState })
  }
  // Au-delà du plafond d'un appel : dit, jamais tu (ces discussions reviennent par un autre compte rendu).
  const unread = items.length > UNMARKED_MAX ? ` Not read: entries ${UNMARKED_MAX + 1}-${items.length} (${UNMARKED_MAX} per call at most); send them in another call.` : ''
  postponeSessions(later)
  const laterTail = later.length > 0 ? ` Postponed, nothing written: ${later.map(s => `"${s}"`).join(', ')}; each stays to close, out of the head of your statement until the user's next message.` : ''
  const tail = `${laterTail}${refused.length > 0 ? ` Refused, nothing written for them (a state outside ${[...DISCUSSION_STATES, POSTPONED_STATE].join(', ')}, a discussion that is not to close any more, or one sent twice): ${refused.join(', ')}.` : ''}${unread}`
  if (traced.length === 0) return `Nothing is written.${tail}`
  const clock = await $.clock.now()
  const here = await hereId($)
  const local = (await read($, boardAtom))?.runs ?? null
  let kept: string[] = []
  let isUnread = false
  const written = await writeCoordination($, (entries, stored) => {
    // Rejugé dans le tour d'écriture, sur le fichier relu à l'instant et la copie d'ici : une discussion qui n'est plus à
    // fermer (mission reprise, désarchivée, déjà tracée) n'y reçoit rien.
    if (!stored || !local) {
      isUnread = true
      return null
    }
    // La date de l'archivage relue ici : une trace datée au plus tôt de lui, pour qu'une horloge en retard ne la rende pas inopérante.
    const live = new Map(closable(local, stored.runs, entries.flatMap(raw => soundEntry(raw) ?? []), here, undefined, withUnmarked).flatMap(d => d.runs.map(r => [`${d.session} ${r.id}`, r.at] as const)))
    const fresh = traced.filter(t => live.has(`${t.session} ${t.run}`))
    kept = [...new Set(fresh.map(t => t.session))]
    if (fresh.length === 0) return null
    return [...entries, ...fresh.map((t, i) => { const at = Math.max(clock, live.get(`${t.session} ${t.run}`) ?? 0); return { id: newEntryId(at + i, Math.random()), kind: 'discussion', run: t.run, at, session: t.session, state: t.state } })]
  })
  // Les discussions rendues que le tour d'écriture a écartées : dites, jamais tues.
  const dropped = [...new Set(traced.map(t => t.session))].filter(s => !kept.includes(s))
  const droppedTail = dropped.length > 0 && written !== 'ok' ? '' : dropped.length > 0 ? ` Not recorded, no longer to close at the time of writing (a mission resumed, unarchived, or already traced): ${dropped.map(s => `"${s}"`).join(', ')}; tell the user.` : ''
  if (isUnread) return `Nothing is written: the missions file could not be read at the time of writing; these discussions come back at the next statement.${tail}`
  if (written === 'none' || (written === 'ok' && kept.length === 0)) return `Nothing is written: these discussions are not to close any more at the time of writing (a mission resumed, unarchived, or already traced); tell the user.${tail}`
  if (written !== 'ok') return `Nothing is written: ${coordWriteWhy(written)} These discussions come back at the next statement.${tail}`
  return `Recorded: ${kept.length} discussion(s); they are not listed again.${droppedTail}${tail}`
}

/**
 * Le relevé du siège : toutes les discussions encore à fermer, sans plafond (`headedNow` plafonne celles du texte de la
 * tâche, après les remises), sur le fichier relu au relevé, jamais celle d'ici ; null quand le fichier de coordination
 * n'est pas bien relu. Un seul appel par relevé : deux lectures de `coordNow` pourraient se contredire.
 */
const cooToCloseList = async ($: any, board: Board): Promise<ToClose[] | null> =>
  coordNow?.state !== 'read' && coordNow?.state !== 'absent' ? null : discussionsToClose(board.runs, coordLive, await hereId($), false, undefined, Number.POSITIVE_INFINITY, await appOfNow($))
/**
 * Le relevé du siège : la demande unique pour les discussions des missions archivées sans marque, tant que son repère
 * n'est pas posé (`RoadmapState.unmarkedAt`). Ce que le mod garde illisible, ou le fichier de coordination pas bien relu :
 * rien n'est demandé ni posé. Aucune telle discussion, sur la copie d'ici comme sur le fichier commun relus avec le siège
 * vérifié : le repère est posé sans rien demander. Sa première parution depuis le chargement du mod note le rang du tour
 * tapé en cours (`unmarkedAskedNo`) : seul un oui tapé après elle s'enregistre.
 */
const cooUnmarkedText = async ($: any, board: Board): Promise<string | null> => {
  const state = await loadRoadmapState($, board.root)
  if (state === 'unread' || 'broken' in state || state.unmarkedAt !== undefined) return null
  if (coordNow?.state !== 'read' && coordNow?.state !== 'absent') return null
  const here = await hereId($)
  const shown = unmarkedNamed(board.runs, coordLive, here, await appOfNow($))
  if (shown.length === 0) {
    // « Aucune » ne se conclut que sur les deux copies relues, le siège vérifié, et seulement quand aucune mission archivée
    // sans marque n'a de discussion notée, même tenue pour un temps par une autre mission (elle serait nommée plus tard) :
    // le repère posé ne se reprend jamais.
    const seat = await seatForWrite($)
    if (!seat.ok || !seat.stored) return null
    const entries = (await readCoordination($, seat.local.root))
    if (entries.state === 'unread') return null
    const sound = entries.state === 'read' ? entries.file.entries.flatMap(raw => soundEntry(raw) ?? []) : []
    const isPending = (runs: readonly Run[]) =>
      runs.some(r => isTime(r.archivedAt) && archiveMarkOf(r) === undefined && (isSessionId(r.bornIn) || isSessionId(r.owner)) && !sound.some(e => e.kind === 'discussion' && e.run === r.id && e.at >= (r.archivedAt as number)))
    if (isPending(seat.local.runs) || isPending(seat.stored.runs)) return null
    await saveRoadmapState($, seat.local.root, { unmarkedAt: await $.clock.now() })
    return null
  }
  const text = unmarkedAskText(
    shown.flatMap(d => d.runs.map(r => ({ title: neutralQuoted(r.title), id: d.session, ...(r.app !== undefined ? { app: r.app } : {}), ...(isTitleSearchable(r, neutralQuoted(r.title)) ? { byTitle: true } : {}), ...(r.n !== undefined ? { n: r.n } : {}) }))),
    closingRepo(board.root),
    (shown.total ?? shown.length) - shown.length,
  )
  if (text !== null && unmarkedAskedNo === null) unmarkedAskedNo = typedTurnNo
  return text
}

/**
 * `coordinate.unmarked` : la fin de la demande unique (`yes`, `no` ou `none`), qui pose son repère avec ce que le mod
 * garde de la feuille de route. Refusée sans demande parue ici depuis le chargement du mod, hors du siège, ce qui est
 * gardé illisible, ou le repère déjà posé (sauf le même oui renvoyé dans son tour, qui dit la fenêtre encore ouverte).
 * Un oui ne s'enregistre que du fil principal, dans un tour tapé par la personne après la première parution de la
 * demande, ce tour encore en cours juste avant l'écriture du repère ; il ouvre la fermeture des discussions sans marque
 * pour ce seul tour.
 */
const recordUnmarked = async ($: any, value: unknown, isAgent: boolean): Promise<string> => {
  if (!UNMARKED_ANSWERS.includes(value as UnmarkedAnswer)) return `Refused: "unmarked" takes ${UNMARKED_ANSWERS.map(a => `"${a}"`).join(', ')}; nothing recorded, close nothing.`
  // Un spécialiste ne tranche jamais la demande, ni par un oui ni par un non : elle revient alors à la discussion du COO.
  if (isAgent) return 'Refused: "unmarked" is sent only by the COO discussion itself, never by a specialist; nothing recorded, close nothing.'
  if (unmarkedAskedNo === null) return 'Refused: no one-time request about these discussions was shown in this discussion since the dashboard loaded; nothing recorded, close nothing.'
  if (value === 'yes' && (isAgent || typedTurn?.phase !== 'started' || typedTurnNo <= unmarkedAskedNo))
    return 'Refused: a "yes" is recorded only from you, in the turn of a message the user typed after the request was shown; close nothing, and ask the user again.'
  const yesOpen = 'Recorded: the one-time request is settled; it does not come back. In this turn only, the control {"coordinate": {"toClose": [...]}} also returns these discussions: follow the procedure now, in this turn.'
  // Le même oui renvoyé dans le tour où il est enregistré (une réponse perdue) : la fenêtre reste ouverte, dit tel quel.
  if (value === 'yes' && isUnmarkedTurn(isAgent)) return yesOpen
  // Le tour vérifié ici, gardé avant les attentes : la fenêtre ne s'ouvre que s'il est encore le tour en cours à la fin.
  const turn = typedTurn
  const seat = await seatForWrite($)
  if (!seat.ok) return 'Not recorded: this discussion does not hold the COO seat, or the missions file could not be read; close nothing.'
  const state = await loadRoadmapState($, seat.local.root)
  if (state === 'unread' || 'broken' in state) return 'Not recorded: what the dashboard keeps could not be read; close nothing, and send it again.'
  if (state.unmarkedAt !== undefined) return 'Not recorded: the one-time request was already settled; close nothing for it.'
  // Le oui ne se consomme jamais pour un autre tour : un tour changé pendant les relectures ne pose rien.
  if (value === 'yes' && typedTurn !== turn) return 'Not recorded: the turn of the yes changed meanwhile (a new message, or an interruption); close nothing, and ask the user again.'
  if (!(await saveRoadmapState($, seat.local.root, { unmarkedAt: await $.clock.now() }))) return 'Not recorded: what the dashboard keeps could not be written; close nothing, and send it again.'
  if (value !== 'yes') return 'Recorded: the one-time request is settled; it does not come back.'
  if (typedTurn !== turn) return 'Recorded, but the turn of the yes changed during the write: the one-time request is settled and these discussions are not closed; tell the user, in one line, that they stay open (to close by hand if they want).'
  unmarkedYesTurn = turn
  return yesOpen
}

/**
 * Ce que le relevé du COO ajoute pour « À reprendre » : les déclarations à recopier, les missions closes à relever (toutes,
 * chacune avec l'heure de sa clôture), le relevé unique de l'existant.
 */
const cooSetAsideCtx = async ($: any, board: Board): Promise<{ setAside: CooSetAside[]; boxesUnread: string[]; toGlean: GleanDue[]; existingGleaned: boolean | null; isRead: boolean }> => {
  const state = await loadRoadmapState($, board.root)
  const isRead = state !== 'unread' && !('broken' in state)
  const since = isRead ? (state.gleanedAt ?? 0) : 0
  // Sans fichier de coordination bien relu, on ne sait ni ce qui est recopié ni ce qui est relevé : rien n'est redemandé.
  if (coordNow?.state !== 'read' && coordNow?.state !== 'absent') return { setAside: [], boxesUnread: [...boxesUnread, ...boxesAside], toGlean: [], existingGleaned: isRead ? state.gleanedAt !== undefined : null, isRead: false }
  const gleaned = gleanedRuns(coordLive)
  const toGlean: GleanDue[] = []
  // L'état gardé de la feuille de route illisible : aucune mission à relever (le contrôle refuserait toute déclaration).
  for (const run of isRead ? board.runs : []) {
    if (!isGleanDue(run, gleaned, since)) continue
    const reports = await reportFilesOf($, run.id)
    const markedAway = takenFor(coordLive, run.id, retroItems(run))
    // Une piste d'une rétro qui relit la liste, relue dans la liste d'attente, y vit déjà : pas recopiée dans « À reprendre ».
    const waitlisted = new Set(isWaitlistRetro(run) ? (cooWaitlistOf()?.pistes ?? []).filter(p => p.retro === run.id).map(p => p.id) : [])
    const untaken = run.phases.filter(p => p.skill === 'retro').flatMap(p => p.items.filter(i => i.status === 'todo' && !markedAway.has(i.id) && !waitlisted.has(run.id + '/' + i.id)).map(i => ({ id: i.id, label: i.label })))
    const own = missionReportPath($, run.id)
    // Une présence qui ne se relit pas retient la mission (`reportUnread`), comme un rapport illisible : jamais « pas de rapport ».
    let hasOwn: boolean | 'unread' = false
    if (own)
      try {
        hasOwn = (await $.fs.exists(own)) === true
      } catch {
        hasOwn = 'unread'
      }
    // La validation du compte rendu se relit ici (`isReportValidated`), et le fichier doit porter le tour validé : un
    // rapport réécrit après la validation ne vaut pas. Seule source des états « faite : » au relevé.
    const round = own && hasOwn === true ? validatedRoundOf(run) : null
    const kept = round ? await readMissionReport($, run.id) : null
    const titleShared = board.runs.some(r => r.id !== run.id && sameRoadmapTitle(r.title, run.title))
    // Validé, mais le fichier ne se relit pas ou ne porte pas ce tour : dit tel quel, jamais « pas validé ».
    const fileState = hasOwn === 'unread' || (isReportValidated(run) && kept === 'unread') ? { reportUnread: true } : !isReportValidated(run) ? {} : round === null || kept === null || kept === 'unread' || kept.round !== round ? { reportOtherRound: true } : {}
    // Le titre partagé vaut aussi sans compte rendu propre : la tâche donne alors les entrées rattachées que le contrôle compare.
    toGlean.push({ id: run.id, title: run.title, reports, untaken, closedAt: run.finishedAt ?? run.updatedAt, ...(titleShared ? { titleShared } : {}), ...(own && hasOwn ? { report: own, reportValidated: round !== null && kept !== null && kept !== 'unread' && kept.round === round, ...(round ? { reportRound: round } : {}), ...fileState } : {}) })
  }
  // L'état gardé de la feuille de route illisible : le relevé se compose comme avant, mais rien n'en est noté en mémoire.
  return { setAside: boxesNow.map(d => ({ id: d.id, source: d.source, text: roadmapText(d.text), ...(d.fixEntry ? { fixEntry: d.fixEntry } : {}) })), boxesUnread: [...boxesUnread, ...boxesAside.map(p => `${p} (copy of an unreadable box, kept)`)], toGlean, existingGleaned: isRead ? state.gleanedAt !== undefined : null, isRead }
}

/**
 * La fin d'un tour du COO : la tête du dernier relevé bien relu (`snap`, copiée à l'entrée du tour fini avec les remises
 * de ce moment ; un relevé à la lecture ratée n'en note aucune), jugée sur une relecture fraîche, sans rien écrire ni
 * envoyer : le fichier des missions relu sans le réenregistrer (`readStored`, jamais `pull`, qui peut le réécrire), le
 * fichier de coordination, la feuille de route sans garder ses entrées vues, les boîtes ; les listes sans plafond, sur
 * les deux copies du fichier des missions (`freshOf` : due dès qu'une copie la montre due). Une lecture ratée : pas de
 * jugement. Le siège perdu, ou pris entre-temps par une autre discussion (vu dans la copie d'ici ou dans le fichier
 * relu) : rien.
 */
const judgeHeadNow = async ($: any, snap: HeadSnapshot): Promise<void> => {
  const got = await freshNow($, snap.postponed)
  if (got === 'unread') return void judgeHead(snap, { toCopy: null, toClose: null, toGlean: null }, null)
  if (got !== null) judgeHead(snap, got.fresh, got.tidy, await $.clock.now())
}

/**
 * La relecture fraîche de la fin d'un tour (`judgeHeadNow`, le pas à pas) et du clic de la case « Livrer sans dépôt
 * distant », sans rien écrire : null quand le siège est perdu ou pris entre-temps, `unread` quand une lecture rate ;
 * `local` : la copie d'ici du fichier des missions.
 */
const freshNow = async ($: any, postponed: RangementState['postponed']): Promise<{ fresh: HeadFresh; tidy: TidyUp | null; local: Board } | 'unread' | null> => {
  const local: Board | null = (await $.state.get(BOARD_REF)).value ?? null
  const here = await hereId($)
  const now = await $.clock.now()
  if (!local || seatState(local.coo, here, now) !== 'mine') return null
  const { board: stored, isUnread } = await readStored($, local.root)
  if (isUnread) return 'unread'
  const seat = mergeSeat(local.coo, stored?.coo)
  if (seatState(seat, here, now) !== 'mine') return null
  holdSeat(`${seat?.by}@${seat?.at}`)
  const coord = await readCoordination($, local.root)
  const entries = coord.state === 'read' ? coord.file.entries.flatMap(raw => soundEntry(raw) ?? []) : coord.state === 'absent' ? [] : null
  if (entries === null) return 'unread'
  const roadmapRead = roadmapEntriesOf({ roadmap: await readRoadmapFile($, local, false) })
  const boxes = await readAllBoxes($, local.root)
  const state = await loadRoadmapState($, local.root)
  const since = state !== 'unread' && !('broken' in state) ? (state.gleanedAt ?? 0) : null
  const toCopy = roadmapRead === null || !boxes.isWhole ? null : toCopyOf(boxes.items, roadmapRead, copiedDecls(entries))
  const copies = stored === null ? [local.runs] : [local.runs, stored.runs]
  return { ...freshOf({ copies, entries, here, gleaned: gleanedRuns(entries), since, toCopy, isBoxesNow: await isBoxesNowOf($) }, postponed), local }
}

/**
 * Les boîtes sont dues sans attendre seulement dans un projet qui ne peut pas livrer (`isBoxesDueNow`) ; ailleurs, présence
 * pas encore lue comprise, elles attendent l'étape « rangement » de la livraison.
 */
const isBoxesNowOf = async ($: any): Promise<boolean> => isBoxesDueNow($, remoteState(await read($, syncAtom)))

/** Le rangement dû hors d'une livraison, d'après les listes que la surveillance tient à jour ; null quand le fichier de coordination ou l'état de la feuille de route ne se relit pas. */
const tidyUpLive = async ($: any, board: Board): Promise<TidyUp | null> => {
  if (coordNow?.state !== 'read' && coordNow?.state !== 'absent') return null
  const state = await loadRoadmapState($, board.root)
  if (state === 'unread' || 'broken' in state) return null
  const gleaned = gleanedRuns(coordLive)
  return tidyUpOf({ boxes: boxesNow, isBoxesNow: await isBoxesNowOf($), toClose: discussionsToClose(board.runs, coordLive, await hereId($), false, undefined, Number.POSITIVE_INFINITY), toGlean: board.runs.filter(r => isGleanDue(r, gleaned, state.gleanedAt ?? 0)), postponed: postponedNow() })
}

// ─── Plan des vagues du projet, chez le COO ───────────────────────────────
//
// Calculé par le code (`hooks/plan-projet.ts`) sur toutes les missions non archivées, recalculé seulement
// à la fin d'un découpage, à la clôture d'un groupe et à une livraison, et proposé quand il change l'ordre
// validé. Validé (le clic de la personne, ou d'office pour une mission en auto), il s'écrit dans le fichier
// de coordination, une entrée « plan » par attente ; le plan suivant validé remplace celles qu'il couvre.

/** Le dernier plan calculé, et ce qui l'a fait calculer : il ne change qu'aux trois moments du recalcul. */
let planCache: { stamp: string; computed: ProjectPlan } | null = null

/** Le plan vu du COO, sur le board relu ; le fichier de coordination illisible : aucun plan ne vaut. */
const cooPlanOf = (board: Board): CooPlan => {
  if (coordNow?.state === 'unread') return { computed: { waves: [], waits: [], delivery: [] }, key: '', isValidated: true, unread: true }
  const units = projectUnits(board)
  const stamp = planStamp(board, units)
  if (!planCache || planCache.stamp !== stamp) planCache = { stamp, computed: projectPlan(units, unitsOverlap) }
  const computed = planCache.computed
  const key = waitsKey(liveWaits(board, computed.waits))
  // Une entrée de plan hors forme : le plan n'est pas validé tel quel, et « ✓ Valider le plan » la remplace.
  return { computed, key, isValidated: !coordPlanBad && key === waitsKey(liveWaits(board, planWaitsOf(coordLive))) }
}

/** Le fichier de coordination relu par le COO porte une entrée de plan hors forme. */
let coordPlanBad = false
/** Les entrées relues à l'instant par le COO, telles quelles (hors forme comprises). */
let coordRawNow: unknown[] = []

/**
 * Écrit le plan validé dans le fichier de coordination, par le seul titulaire du siège : les attentes de
 * `runs` (null : toutes les missions) remplacent en entier les entrées « plan » de ces missions (une entrée
 * hors forme comprise, quand c'est tout le plan) ; rien quand elles sont déjà les mêmes.
 */
const writePlan = async ($: any, waits: readonly PlanWait[], runs: ReadonlySet<string> | null): Promise<CoordWrite> => {
  const now = await $.clock.now()
  const isCovered = (raw: unknown): boolean => isPlanEntry(raw) && (runs === null || runs.has(entryRun(raw) ?? ''))
  const wanted = waits.filter(w => runs === null || runs.has(w.run))
  return writeCoordination(
    $,
    entries => {
      const before = planWaitsOf(liveEntries(entries.filter(isCovered), () => false))
      if (waitsKey(before) === waitsKey(wanted) && !entries.some(e => isCovered(e) && soundEntry(e) === null)) return null
      return [...entries.filter(e => !isCovered(e)), ...wanted.map((w, i) => ({ id: newEntryId(now + i, Math.random()), kind: 'plan', run: w.run, at: now, held: w.group, awaited: { run: w.awaited.run, group: w.awaited.group } }))]
    },
    false,
    isCovered,
  )
}

/** « ✓ Valider le plan » chez le COO : seulement le plan affiché (sa clé), qui devient l'ordre de départ. */
const validatePlan = async ($: any, key: string): Promise<string> => {
  const board: Board | null = await read($, boardAtom)
  if (!board) return '◆ Rien n’est validé : le tableau de bord ne se lit pas.'
  const plan = cooPlanOf(board)
  if (plan.unread) return `◆ Rien n’est validé : ${COORD_UNREAD}`
  if (plan.key !== key) return '◆ Rien n’est validé : le plan vient de changer ; relis-le, puis reclique.'
  const out = await writePlan($, liveWaits(board, plan.computed.waits), null)
  // Relu tout de suite : la vue ne propose plus ce qui vient d'être validé.
  if (out === 'ok') await quietly(() => refreshCooPlanRead($, board))
  return out === 'ok' ? '◆ Plan du projet validé : les missions le suivent.' : out === 'none' ? '◆ Ce plan est déjà celui du projet.' : `◆ Rien n’est validé : ${coordWriteWhy(out)}`
}

/** Relit le fichier de coordination sans rien appliquer (après une validation du plan, avant un pas du rangement). */
const refreshCooPlanRead = async ($: any, board: Board) => {
  const got = await readCoordination($, board.root)
  if (got.state !== 'read') return
  const erased = await erasedRunsOf($, [board])
  coordLive = liveEntries(got.file.entries, id => erased.has(id))
  coordRawNow = got.file.entries
  coordPlanBad = got.file.entries.some(e => isPlanEntry(e) && soundEntry(e) === null)
}

/** D'office, pour les missions en auto : le plan calculé s'écrit pour elles quand il change ce qu'il leur fait attendre. */
const applyPlanToAuto = async ($: any, board: Board) => {
  const plan = cooPlanOf(board)
  if (plan.unread) return
  const autoRuns = new Set(board.runs.filter(r => r.archivedAt === undefined && isAutoOn(r)).map(r => r.id))
  if (autoRuns.size === 0) return
  const live = liveWaits(board, plan.computed.waits)
  const want = waitsKey(live.filter(w => autoRuns.has(w.run)))
  const have = waitsKey(liveWaits(board, planWaitsOf(coordLive)).filter(w => autoRuns.has(w.run)))
  // Une entrée de plan hors forme qui vise une mission en auto la bloque : réécrite d'office, comme un plan changé.
  // (Une entrée sans mission lisible vise toutes les missions : seul le clic « ✓ Valider le plan » la remplace.)
  const isBadHere = coordRawNow.some(e => isPlanEntry(e) && soundEntry(e) === null && autoRuns.has(entryRun(e) ?? ''))
  if (want === have && !isBadHere) return
  // Jamais d'attente croisée : les attentes nouvelles des missions en auto, avec celles des autres missions gardées
  // telles qu'elles sont validées, ne doivent former aucun cycle ; sinon le plan reste proposé, à valider d'un clic.
  const kept = liveWaits(board, planWaitsOf(coordLive)).filter(w => !autoRuns.has(w.run))
  if (hasWaitCycle([...kept, ...live.filter(w => autoRuns.has(w.run))])) return
  await writePlan($, live, autoRuns)
}

/**
 * La prochaine vague du projet vue du COO : pour chaque mission ouverte ici ou ailleurs (une discussion la
 * porte), les groupes que sa carte « Ensuite » propose maintenant, plan du projet et retenues compris, sans
 * deux groupes de missions différentes sur un même fichier ; et ce que sont devenues les vagues lancées depuis
 * moins de 20 minutes (parti, en attente, retenu, pas parti).
 */
const cooWaveOf = (board: Board, now: number): CooWave => {
  // Le fichier de coordination illisible chez le COO : aucun plan ne vaut, aucune vague ne se propose.
  const isUnread = coordNow?.state === 'unread'
  // Ce que la carte « Ensuite » de chaque mission ouverte propose maintenant.
  const proposals: { run: Run; groups: string[] }[] = []
  for (const run of isUnread ? [] : board.runs) {
    if (run.archivedAt !== undefined || run.status !== 'active' || !isSafeId(run.owner) || !isSafeId(run.id)) continue
    // Une entrée de plan hors forme qui vise la mission (ou aucune mission lisible) : sa carte « Ensuite » ne propose rien.
    if (isPlanUnreadFor(coordRawNow, run.id)) continue
    const forces = forcesFor(coordLive, run.id)
    const holds = [...outsideHolds(board, run.id, forces), ...planHolds(board, run.id, planWaitsOf(coordLive, run.id), forces)]
    const rec = nextLaunchFor(run, holdMapOf(holds))
    const groups = (rec?.kind === 'parallel' ? rec.groups : rec?.kind === 'group' && rec.isDelegable ? [rec.group] : []).filter(isGroupId)
    if (groups.length > 0) proposals.push({ run, groups })
  }
  const proposedOf = (id: string): string[] => proposals.find(p => p.run.id === id)?.groups ?? []
  const units = projectUnits(board)
  const unitOf = (run: string, group: string) => units.find(u => u.run === run && u.group === group)
  // Les groupes d'une vague encore en cours de lancement (pas partis, toujours proposés) gardent leurs fichiers :
  // une nouvelle vague n'y met aucun groupe d'une autre mission qui les touche.
  const taken: ProjectUnit[] = []
  for (const e of coordLive) {
    if (e.kind !== 'wave' || now - e.at >= WAVE_TTL_MS) continue
    const group = (g: string) => board.runs.find(r => r.id === e.run)?.groups?.find(x => x.id === g)
    for (const g of e.groups) {
      const unit = unitOf(e.run, g)
      if (unit && proposedOf(e.run).includes(g) && group(g)?.linked === undefined) taken.push(unit)
    }
  }
  // Deux groupes de missions différentes qui touchent un même fichier (ou une même ressource) ne partent jamais
  // dans la même vague, ni pendant qu'une vague lance l'un d'eux : le premier proposé garde sa place.
  const next: CooWave['next'] = []
  for (const { run, groups: proposed } of proposals) {
    const groups = proposed.filter(g => {
      const unit = unitOf(run.id, g)
      if (!unit || taken.some(t => t.run !== run.id && unitsOverlap(t, unit))) return false
      taken.push(unit)
      return true
    })
    if (groups.length > 0) next.push({ id: run.id, title: run.title, groups })
  }
  const report: CooWave['report'] = []
  for (const e of coordLive) {
    if (e.kind !== 'wave' || now - e.at >= 2 * WAVE_TTL_MS) continue
    const run = board.runs.find(r => r.id === e.run)
    const isOpen = run !== undefined && run.archivedAt === undefined && run.status === 'active' && isSafeId(run.owner)
    // Ce que la mission propose elle-même (sans le tri entre missions de la prochaine vague) : son groupe d'une vague
    // en cours y reste « en attente » tant qu'elle le propose.
    const proposed = proposedOf(e.run)
    for (const g of e.groups) {
      const group = run?.groups?.find(x => x.id === g)
      // Parti : lancé depuis le clic (un groupe rendu par son worker avant le clic n'est pas parti avec la vague).
      const isGone = group !== undefined && [group.linked, group.delegated].some(l => l !== undefined && l.at >= e.at)
      // Retenu : la mission est ouverte mais le plan ou une retenue ne le fait plus partir ; en attente : elle le propose
      // toujours (sa discussion occupée) ; pas parti : la mission n'est plus ouverte, ou 10 minutes ont passé sans départ.
      const state = isGone ? 'launched' : !isOpen ? 'missed' : !proposed.includes(g) ? 'held' : now - e.at < WAVE_TTL_MS ? 'pending' : 'missed'
      report.push({ wave: e.wave, mission: run?.title ?? e.run, group: g, at: e.at, state })
    }
  }
  return { next, key: next.map(m => `${m.id}:${m.groups.join('+')}`).join(','), isLaunching: report.some(r => r.state === 'pending'), report }
}

/** Un clic « ⇉ Lancer la vague » en cours d'écriture : un second clic pendant ce temps ne fait rien. */
let isWaveLaunching = false

/**
 * « ⇉ Lancer la vague » chez le COO : une entrée « wave » par mission, avec les seuls groupes affichés au
 * clic (`key`), écrite par le seul titulaire du siège ; le mod de chaque manager lance lui-même les siens.
 * Rien quand la vague a changé depuis l'affichage, ou qu'une vague est encore en cours de lancement.
 */
const launchWave = async ($: any, key: string): Promise<string> => {
  if (isWaveLaunching) return '◆ Lancement en cours : rien de plus.'
  isWaveLaunching = true
  try {
    const board: Board | null = await read($, boardAtom)
    if (!board) return '◆ Rien n’est lancé : le tableau de bord ne se lit pas.'
    const now = await $.clock.now()
    const wave = cooWaveOf(board, now)
    if (wave.isLaunching) return '◆ Une vague est encore en cours de lancement : rien de plus.'
    if (wave.key !== key || wave.next.length === 0) return '◆ Rien n’est lancé : la prochaine vague vient de changer ; relis-la, puis reclique.'
    const waveId = newEntryId(now, Math.random())
    const written = await writeCoordination($, entries => [...entries, ...wave.next.map((m, i) => ({ id: newEntryId(now + i + 1, Math.random()), kind: 'wave', run: m.id, at: now, wave: waveId, groups: m.groups }))])
    if (written !== 'ok') return `◆ Rien n’est lancé : ${coordWriteWhy(written)}`
    await quietly(() => refreshCooPlanRead($, board))
    return `⇉ Vague lancée : chaque manager lance lui-même ses groupes (${wave.next.map(m => `« ${neutralLine(clip(m.title, 40))} » : ${m.groups.join(', ')}`).join(' · ')}).`
  } finally {
    isWaveLaunching = false
  }
}

/**
 * Une coupure de l'auto d'une mission, par le seul titulaire du siège : d'un clic « ✋ Couper l'auto » sur sa
 * ligne (`click`, sur un auto allumé), ou par son Claude (`coo`, aussi sur une pause posée par le mod, pour
 * qu'elle ne reprenne pas). Une entrée `cutAuto` que le mod de la mission applique dans sa discussion ; le COO
 * n'écrit jamais l'état auto lui-même, et aucune entrée ne peut l'allumer. Une coupure déjà demandée depuis le
 * dernier allumage ne s'écrit pas deux fois.
 */
const requestCut = async ($: any, id: string, by: 'click' | 'coo'): Promise<{ out: 'ok' | 'gone' | 'off' | 'already' | CoordWrite; title: string; isOpen: boolean; entryId: string }> => {
  const local: Board | null = await read($, boardAtom)
  const now = await $.clock.now()
  const entryId = newEntryId(now, Math.random())
  let why: 'gone' | 'off' | 'already' | null = null
  let title = ''
  let isOpen = false
  const written = await writeCoordination($, (entries, stored) => {
    const run = (stored ?? local)?.runs.find(r => r.id === id && r.archivedAt === undefined)
    title = run?.title ?? ''
    isOpen = run !== undefined && isOpenMission(run)
    const isCuttable = run !== undefined && (isAutoOn(run) || (by === 'coo' && isAutoPauseStored(run)))
    why = !run ? 'gone' : !isCuttable ? 'off' : null
    // Bornée par le modèle (`autoOnAtOf`) ; une coupure datée dans le futur ne compte pas (elle ne s'applique pas encore).
    const onAt = run ? (autoOnAtOf(run) ?? -1) : -1
    if (why === null && liveEntries(entries, () => false).some(e => e.kind === 'cutAuto' && e.run === id && e.at >= onAt && isCutDated(e, now))) why = 'already'
    return why === null ? [...entries, { id: entryId, kind: 'cutAuto', run: id, at: now, by }] : null
  })
  return { out: why ?? written, title, isOpen, entryId }
}

/** Le bouton « ✋ Couper l'auto » d'une ligne de mission chez le COO : un toast qui dit ce qui s'est passé. */
const requestCutClick = async ($: any, mission: string): Promise<string> => {
  if (!isSafeId(mission)) return '◆ Rien n’est fait : ce bouton ne se lit pas ; relis la vue.'
  const { out, title, isOpen } = await requestCut($, mission, 'click')
  const name = `« ${neutralLine(clip(title, 60))} »`
  if (out === 'gone') return '◆ Rien n’est fait : la mission n’est plus dans le fichier des missions.'
  if (out === 'off') return `◆ Rien n’est fait : l’auto de ${name} est déjà éteint.`
  if (out === 'already') return `◆ Coupure déjà notée : ${name} coupe son auto d’elle-même.`
  if (out !== 'ok') return `◆ Rien n’est fait : ${coordWriteWhy(out)}`
  return isOpen ? `◆ Coupure notée : ${name} coupe son auto d’elle-même.` : `◆ Coupure notée, mais ${name} n’est ouverte dans aucune discussion : son auto n’envoie rien, et la coupure s’applique à sa reprise.`
}

/** `coordinate.cutAuto` : le Claude du COO coupe l'auto d'une mission qui part de travers ; il ne peut jamais l'allumer. */
const recordCut = async ($: any, one: unknown): Promise<string> => (await recordCutWith($, one)).said

/** `recordCut`, avec l'id de l'entrée de coupure écrite (absent sans écriture) : le journal de la nuit le garde. */
const recordCutWith = async ($: any, one: unknown): Promise<{ said: string; entry?: string }> => {
  const mission = one !== null && typeof one === 'object' && !Array.isArray(one) ? (one as Record<string, unknown>).mission : undefined
  if (!isSafeId(mission)) return { said: 'A "cutAuto" without a well-formed mission id was refused.' }
  const { out, title, isOpen, entryId } = await requestCut($, mission, 'coo')
  const name = neutralQuoted(title)
  if (out === 'gone') return { said: `Mission ${neutralQuoted(mission)} is not in the missions file: nothing written.` }
  if (out === 'off') return { said: `Mission ${name}: its auto mode is already off (switched off by the user or the mission is over): nothing written.` }
  if (out === 'already') return { said: `Mission ${name}: a cut of its auto mode is already recorded since it was last switched on: nothing written.` }
  if (out !== 'ok') return { said: `Nothing written for mission ${name}: ${coordWriteWhy(out)}` }
  return {
    said: `Auto cut recorded for mission ${name}: ${isOpen ? 'its dashboard switches its auto mode off by itself, reason « coupé par le COO »' : 'it is open in no discussion, so its auto sends nothing; the cut applies when it is resumed'}. Tell the user, in your next message, that you cut it and why. You can never switch auto on: only the user does, by a click.`,
    entry: entryId,
  }
}

/**
 * Le geste « clore » du COO hors livraison (`coordinate.close`) : la mission se clôt sans marque de
 * livraison et sans archivage ; en pause, par le mod du COO ; ouverte, par une entrée « close » sans résultat.
 */
const requestClose = async ($: any, id: string): Promise<string> => {
  const seat = await seatForWrite($)
  if (!seat.ok) return seat.why === 'unread' ? `Nothing written: ${SEAT_UNREAD}` : 'Nothing written: this discussion does not hold the COO seat.'
  const run = (seat.stored ?? seat.local).runs.find(r => r.id === id)
  if (!run) return `Mission ${neutralQuoted(id)} is not in the missions file: nothing written.`
  if (run.archivedAt !== undefined) return `Mission ${neutralQuoted(run.title)} is already archived.`
  if (run.status === 'done') return `Mission ${neutralQuoted(run.title)} is already closed: nothing changed (it is not archived).`
  if (run.status !== 'active') {
    const out = await closeIdle($, id)
    if (out === 'closed' || out === 'already' || out === 'stale') return `Mission ${neutralQuoted(run.title)} was paused: the dashboard closed it, without archiving it and without marking it delivered.`
    if (out === 'unwritten') return `Mission ${neutralQuoted(run.title)}: the missions file could not be read or written just now; if it was closed here, the next save writes it. Check the COO statement of the next message before asking again.`
    if (out !== 'active') return `Mission ${neutralQuoted(run.title)} could not be closed (${out === 'not-seat' ? 'this discussion does not hold the COO seat' : 'it is no longer in the missions file'}): nothing changed.`
  }
  const now = await $.clock.now()
  const entryId = newEntryId(now, Math.random())
  const written = await writeCoordination($, entries => [...entries, { id: entryId, kind: CLOSE_KIND, run: id, at: now }])
  if (written !== 'ok') return `Nothing written for mission ${neutralQuoted(run.title)}: ${coordWriteWhy(written)}`
  return `Close requested for mission ${neutralQuoted(run.title)} (without archiving it). ${await wakeManager($, id)}`
}

// ─── Questions et gestes chez le COO ──────────────────────────────────────
//
// Les questions bloquantes des missions en auto paraissent chez le COO. Un geste (autoriser une dépense ou
// une action externe, laisser une faille sans correctif) se fait d'un clic : une entrée « gesture » avec
// l'empreinte du texte affiché. Une décision écrite passe par le `DECISIONS.md` de la mission, que le Claude
// du COO écrit et commite, puis une entrée « answer ». Le mod de la mission applique l'une ou l'autre une
// fois, seulement si la question n'a pas changé. Invariant : « Un geste n'est appliqué que sur le texte de
// question que l'utilisateur a vu ; une question changée depuis le clic n'est pas répondue. »

/** Les gestes et les réponses écrites relus à l'instant par le COO. */
const relaysLive = (): (CoordGesture | CoordAnswer)[] => coordLive.filter((e): e is CoordGesture | CoordAnswer => e.kind === 'gesture' || e.kind === 'answer')

const isOpenRun = isOpenMission

/**
 * Note une réponse sur une question bloquante, par le seul titulaire du siège : seulement sur la question
 * encore ouverte, au texte dont l'empreinte est celle que la personne a lue (relue du fichier des missions au
 * moment d'écrire), et une seule fois par texte. Rend ce qui s'est passé.
 */
const writeRelay = async ($: any, mission: string, question: string, print: string, entry: (id: string, now: number) => CoordGesture | CoordAnswer): Promise<{ out: 'ok' | 'changed' | 'gone' | 'already' | 'kind' | CoordWrite; title: string; isOpen: boolean }> => {
  const local: Board | null = await read($, boardAtom)
  const now = await $.clock.now()
  const id = newEntryId(now, Math.random())
  let why: 'changed' | 'gone' | 'already' | 'kind' | null = null
  let title = ''
  let isOpen = false
  const kind = entry(id, now).kind
  const written = await writeCoordination($, (entries, stored) => {
    const run = (stored ?? local)?.runs.find(r => r.id === mission && r.archivedAt === undefined)
    const q = run ? openQuestions(run).find(x => x.id === question) : undefined
    title = run?.title ?? ''
    isOpen = run !== undefined && isOpenRun(run)
    why = !q ? 'gone' : questionPrint(q) !== print ? 'changed' : null
    // Un geste ne se fait que d'un clic, sur une question qui le porte ; une réponse écrite ne vise ni un geste
    // (le message d'une autre session n'en tient jamais lieu) ni une question du mod lui-même.
    if (why === null && q && (kind === 'gesture' ? !q.gesture : q.gesture !== undefined || isModQuestion(q.id))) why = 'kind'
    // Déjà répondu sur ce texte, il y a moins de deux minutes ; passé ce délai, une nouvelle réponse s'écrit.
    if (why === null && liveEntries(entries, () => false).some(e => (e.kind === 'gesture' || e.kind === 'answer') && e.run === mission && e.question === question && e.print === print && now - e.at < RELAY_PENDING_MS)) why = 'already'
    return why === null ? [...entries, entry(id, now)] : null
  })
  if (local) await quietly(() => refreshCooPlanRead($, local))
  return { out: why ?? written, title, isOpen }
}

/** Un bouton de geste chez le COO : l'entrée porte l'empreinte du texte affiché au clic. */
const requestGesture = async ($: any, d: { mission: string; question: string; print: string; answer: 'yes' | 'no' }): Promise<string> => {
  if (!isSafeId(d.mission) || !isQuestionRef(d.question) || !isPrint(d.print) || (d.answer !== 'yes' && d.answer !== 'no')) return '◆ Rien n’est fait : ce bouton ne se lit pas ; relis la vue.'
  const { out, title, isOpen } = await writeRelay($, d.mission, d.question, d.print, (id, now) => ({ id, kind: 'gesture', run: d.mission, at: now, question: d.question, print: d.print, answer: d.answer }))
  const name = `« ${neutralLine(clip(title, 60))} »`
  if (out === 'changed') return `◆ Rien n’est fait : la question de ${name} a changé depuis ; relis-la, puis reclique.`
  if (out === 'gone') return '◆ Rien n’est fait : la question n’est plus ouverte.'
  if (out === 'kind') return '◆ Rien n’est fait : cette question ne porte pas ce geste ; relis la vue.'
  if (out === 'already') return '◆ Déjà répondu sur ce texte : la mission l’applique.'
  if (out !== 'ok') return `◆ Rien n’est fait : ${coordWriteWhy(out)}`
  return isOpen ? `◆ Réponse notée : ${name} l’applique d’elle-même.` : `◆ Réponse notée, mais ${name} n’est ouverte dans aucune discussion : reprends-la pour que la réponse s’applique.`
}

/**
 * Une décision écrite, relayée par le Claude du COO (`coordinate.answer`) : la question et l'empreinte du
 * texte que la personne a lu, le `DECISIONS.md` de la mission (un fichier qui existe sous `travail/`, nommé
 * ainsi, sans `..`) et le numéro de la série qu'il y a écrite.
 */
const recordAnswer = async ($: any, one: unknown): Promise<string> => {
  const x = one !== null && typeof one === 'object' && !Array.isArray(one) ? (one as Record<string, unknown>) : {}
  if (!isSafeId(x.mission) || !isQuestionRef(x.question) || !isPrint(x.seen) || !isSeries(x.series)) return 'An "answer" was refused: it needs "mission" (a mission id), "question" (the question id), "seen" (the text print the statement gave) and "series" (a whole number).'
  if (!isDecisionsPath(x.file)) return 'An "answer" was refused: "file" must be the path, from the project root, of an existing DECISIONS.md under travail/ (no « .. »); ask the user where to write when the mission has none.'
  const file = x.file
  if (!(await projectFileExists($, file))) return `An "answer" was refused: ${asciiJson(file)} does not exist in the project; ask the user where to write.`
  const mission = x.mission
  const question = x.question
  const seen = x.seen
  const series = x.series
  const { out, title, isOpen } = await writeRelay($, mission, question, seen, (id, now) => ({ id, kind: 'answer', run: mission, at: now, question, print: seen, file, series }))
  const name = neutralQuoted(title)
  if (out === 'changed') return `Not recorded: question ${neutralQuoted(question)} of mission ${name} changed since the user read it. Show them its new text (the next statement gives it) and ask again.`
  if (out === 'gone') return `Not recorded: question ${neutralQuoted(question)} is no longer open in that mission.`
  if (out === 'kind') return `Not recorded: question ${neutralQuoted(question)} is a gesture (answered only by the user's click on its buttons in the Coordination view, never by a written answer) or a question of the dashboard itself (answered in its mission).`
  if (out === 'already') return 'Already recorded for this text of the question.'
  if (out !== 'ok') return `Not recorded: ${coordWriteWhy(out)}`
  return `Answer to question ${neutralQuoted(question)} of mission ${name} recorded: ${isOpen ? 'its dashboard relays it to its manager, which withdraws the question.' : "that mission is not open in any discussion: tell the user to resume it so that the answer applies (« reprends-la pour que la réponse s'applique »)."}`
}

/** Une réponse en cours d'application ici : la relecture suivante attend. */
let isApplyingRelay = false

/**
 * La validation ou la reprise du rapport relayée par le COO, pour la mission portée ici. Une validation ne
 * s'applique que sur la version que la personne a lue (le rapport relu à l'instant, même empreinte) et
 * seulement pendant le compte rendu : c'est alors la validation d'aujourd'hui (phase close, choix relus,
 * message de nettoyage des branches à son Claude) ; sinon l'entrée se consomme sans rien valider. Une
 * reprise part à son Claude dans un message composé par le mod. Rend faux pour réessayer à la relecture suivante.
 */
const applyReportRelay = async ($: any, run: Run, e: CoordValidate | Extract<CoordRelay, { kind: 'redo' }>): Promise<boolean> => {
  if (e.kind === 'validate') {
    return withReportLock(async () => {
      const kept = await readMissionReport($, run.id)
      if (kept === 'unread') return false
      await noteApplied($, run.id, e.id)
      // Une autre version que celle lue chez le COO (texte ou tour du compte rendu), ou plus de compte rendu en cours : rien n'est validé.
      if (!kept || keptPrint(kept) !== e.print) return true
      // Relu sur le board de l'écriture : le même tour du compte rendu, toujours en cours et pas encore validé.
      const isAtReport = (r: Run): boolean => r.id === run.id && reportRoundOf(r) === kept.round
      if (await validateHere($, isAtReport)) return true
      // Rien d'écrit alors que le compte rendu est toujours en cours (l'écriture a raté) : la relecture suivante réessaie.
      const still = activeRun(await read($, boardAtom))
      if (still && isAtReport(still)) {
        await unnoteApplied($, run.id, e.id)
        return false
      }
      return true
    })
  }
  if (isTurnOpen) return false
  await noteApplied($, run.id, e.id)
  // Une reprise d'un autre tour du compte rendu, ou d'un rapport déjà validé : rien n'est redemandé.
  if (reportRoundOf(run) !== e.round) return true
  let isIn = false
  await quietly(async () => {
    const r = await modSubmit($, {
      text: `Le COO a écrit dans ${e.file}, série ${e.series}, ce que je veux changer dans le rapport (ma phrase exacte). Relis cette série, réécris le rapport en entier, redonne-le par l'outil flow ({"report": "<le rapport entier>"}), puis envoie {"step": "validate"} : je le relirai chez le COO.`,
    })
    isIn = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
  })
  if (!isIn) await unnoteApplied($, run.id, e.id)
  return isIn
}

/**
 * Le manager applique, une fois, les réponses que le COO relaie pour la mission portée ici : seulement sur
 * la question encore ouverte au même texte (une question changée ou retirée depuis consomme l'entrée sans
 * rien faire). Une faille laissée s'applique comme un envoi de cette discussion (`security.dismissed`, la
 * question retirée) ; le reste part à son Claude dans un message composé par le mod, Claude au repos.
 */
const applyRelays = async ($: any, runId: string, entries: readonly CoordEntry[], applied: ReadonlySet<string>) => {
  if (isApplyingRelay || isApplyingWave || isTurnOpen || isAutoDeciding || isAutoCompacting) return
  const pending = pendingRelaysFor(entries, runId, applied)
  if (pending.length === 0) return
  isApplyingRelay = true
  // Une question au même texte déjà relayée (un second clic, une seconde réponse après le délai de 2 minutes) : sans effet.
  const relayed = new Set(entries.flatMap(x => ((x.kind === 'gesture' || x.kind === 'answer') && x.run === runId && applied.has(x.id) ? [`${x.question}|${x.print}`] : [])))
  try {
    for (const e of pending) {
      const run = activeRun(await read($, boardAtom))
      if (!run || run.id !== runId) return
      if ((e.kind === 'gesture' || e.kind === 'answer') && relayed.has(`${e.question}|${e.print}`)) {
        await noteApplied($, runId, e.id)
        continue
      }
      if (e.kind === 'gesture' || e.kind === 'answer') relayed.add(`${e.question}|${e.print}`)
      if (e.kind === 'validate' || e.kind === 'redo') {
        if (!(await applyReportRelay($, run, e))) return
        continue
      }
      const q = openQuestions(run).find(x => x.id === e.question)
      if (!q || questionPrint(q) !== e.print || (e.kind === 'answer' && (q.gesture !== undefined || isModQuestion(q.id))) || (e.kind === 'gesture' && !q.gesture)) {
        await noteApplied($, runId, e.id)
        continue
      }
      const gesture = q.gesture
      if (e.kind === 'gesture' && gesture?.kind === 'flaw' && e.answer === 'yes') {
        const now = await $.clock.now()
        const group = q.blocks?.kind === 'group' ? q.blocks.id : undefined
        const security = { ...(group ? { group } : {}), dismissed: gesture.dismissed }
        // La décision d'abord, comme un envoi de cette discussion ; la question ne se retire qu'une fois elle écrite.
        // La question se relit sur le board de l'écriture : changée depuis (un tour de Claude, une fusion), rien ne s'applique.
        let refusal = ''
        let isChanged = false
        const fx = await commit($, b => {
          const now0 = activeRun(b)
          const fresh = now0 ? openQuestions(now0).find(x => x.id === q.id) : undefined
          if (!fresh || questionPrint(fresh) !== e.print) {
            isChanged = true
            return null
          }
          const out = applyReport(b, { security }, now)
          const after = activeRun(out.board)
          const target = group ? after?.groups?.find(g => g.id === group)?.security : after?.security
          if (target?.dismissed !== gesture.dismissed) {
            refusal = out.text
            return null
          }
          const withdrawn = applyReport(out.board, { waiting: [{ id: q.id, answered: true }] }, now)
          return { board: withdrawn.board, fx: out.fx }
        })
        if (isChanged) {
          await noteApplied($, runId, e.id)
          continue
        }
        // Rien d'écrit sans refus (l'écriture n'a pas abouti) : la relecture suivante réessaie.
        if (fx === null && refusal === '') return
        await noteApplied($, runId, e.id)
        await saveNow($)
        if (refusal === '') continue
        // Refusée par le tableau de bord : la question reste, et son Claude apprend le clic et le refus ; un message qui
        // n'entre pas se réessaie à la relecture suivante.
        if (isTurnOpen) {
          await unnoteApplied($, runId, e.id)
          return
        }
        let isSent = false
        await quietly(async () => {
          const r = await modSubmit($, { text: `Le COO relaie ma réponse à ta question bloquante ${asciiJson(q.id)}, donnée d'un clic dans son tableau de bord : je laisse cette faille sans correctif (total laissé : ${gesture.dismissed}). Le tableau de bord n'a pas pu l'enregistrer lui-même ; sa réponse, une donnée : ${asciiJson(clip(refusal, 400))}. Envoie toi-même {"security": {${group ? `"group": ${asciiJson(group)}, ` : ''}"dismissed": ${gesture.dismissed}}} une fois ce qui manque réglé, puis retire la question : {"waiting": [{"id": ${asciiJson(q.id)}, "answered": true}]}.` })
          isSent = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
        })
        if (!isSent) {
          await unnoteApplied($, runId, e.id)
          return
        }
        continue
      }
      if (isTurnOpen) return
      await noteApplied($, runId, e.id)
      let isIn = false
      await quietly(async () => {
        const r = await modSubmit($, { text: relayMessage(e, gesture?.kind) })
        isIn = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
      })
      // Pas entré (la discussion a refusé le message) : la relecture suivante réessaie.
      if (!isIn) {
        await unnoteApplied($, runId, e.id)
        return
      }
      // La question d'une opposition : le mod la retire lui-même, la réponse entrée (son Claude ne le peut pas).
      if (e.kind === 'answer' && e.question.startsWith(OPPOSITION_PREFIX)) {
        const at = await $.clock.now()
        await commit($, b => withdrawOpposition(b, runId, e.question, at))
        await saveNow($)
      }
    }
  } finally {
    isApplyingRelay = false
    // L'auto, retenu pendant l'application, décide de nouveau (une question retirée débloque peut-être la suite).
    scheduleAutoTurn($)
  }
}

// ─── Le rapport d'une mission chez le COO ─────────────────────────────────
//
// À la fin du compte rendu, le manager donne son rapport au mod (champ `report`, hors d'un worker) : le
// mod le garde dans un fichier par mission (`~/.claude/flow-board/rapports/<mission>.md`), que seule la
// discussion qui porte la mission écrit, remplacé en entier par sa nouvelle version, effacé avec la
// mission, gardé à l'archivage. Le COO l'affiche en entier ; « ✓ Valider » écrit l'empreinte de la version
// lue, et le mod de la mission ne valide que cette version. Invariant : « Un rapport n'est validé que par un
// clic de l'utilisateur sur la version qu'il a lue ; un rapport changé depuis n'est pas validé. »



/** Garde le rapport de la mission portée ici, en entier, avec son tour ; faux quand il n'a pas pu s'écrire. */
const writeMissionReport = async ($: any, runId: string, kept: KeptReport): Promise<boolean> => {
  await quietly(() => readTraces($))
  if (erasedRuns.has(runId)) return false
  const path = missionReportPath($, runId)
  const body = `<!-- flow-board report round ${kept.round} -->\n${kept.text}`
  try {
    if (path) await $.fs.write(path, body)
    else await $.store.set(missionReportKey(runId), body)
    return true
  } catch {
    return false
  }
}

/** Le champ `report` d'un manager : gardé seulement pendant le compte rendu en cours, avant sa validation, et dans sa borne de lignes. */
const keepMissionReport = async ($: any, input: Readonly<Record<string, unknown>>): Promise<string> => {
  const text = typeof input.report === 'string' ? input.report.trim() : ''
  if (text === '') return ''
  if (text.length > MISSION_REPORT_MAX) return `"report" not kept: ${MISSION_REPORT_MAX} characters at most.`
  // La borne en lignes (`reportLineCount`) : au-delà, rien n'est gardé, le rapport d'avant reste.
  const tooLong = reportTooLongText(text)
  if (tooLong !== null) return tooLong
  return withReportLock(async () => {
    // Relu sous le verrou : une validation appliquée juste avant ferme le tour, et la version d'après n'est plus gardée.
    const board: Board | null = await read($, boardAtom)
    const run = board && !board.delegate ? activeRun(board) : null
    if (!run || !isSafeId(run.id)) return '"report" not kept: no mission is carried by this discussion.'
    const round = reportRoundOf(run)
    if (round === null) return isReportValidated(run) ? '"report" not kept: the report of this round is already validated.' : '"report" not kept: the mission is not at its report (phase « Compte rendu »).'
    if (!(await writeMissionReport($, run.id, { round, text }))) return '"report" not kept: the file could not be written; send it again.'
    return 'Report is kept for the COO, which shows it in full and lets the user validate this version; after any change, give it again in full.'
  })
}


/** Les rapports vus du COO : la version relue, ouverte ou non, et ce que ses validations en disent. */
const cooReportsOf = (board: Board, now: number): CooReport[] =>
  reportsNow.flatMap(r => {
    const run = board.runs.find(x => x.id === r.missionId)
    if (!run) return []
    const sent = coordLive.filter((e): e is CoordValidate => e.kind === 'validate' && e.run === r.missionId)
    // « En cours d'application » les deux premières minutes seulement, comme un geste : une validation consommée sans
    // effet (rapport réécrit puis revenu au même texte, écriture refusée) ne bloque jamais le bouton.
    // Ouvert sur une autre version que celle relue : la personne n'a pas lu celle-ci, elle la relit avant de valider.
    const opened = openReports.get(r.missionId)
    const state: CooReport['state'] =
      opened !== undefined && opened !== r.print ? 'stale' : sent.some(e => e.print === r.print && now - e.at < RELAY_PENDING_MS) ? 'validating' : sent.some(e => e.print !== r.print) ? 'changed' : 'ready'
    const launch = liveLaunchOf(run)
    return [{ missionId: r.missionId, mission: run.title, print: r.print, text: r.text, isOpen: opened !== undefined, isMissionOpen: isOpenRun(run), state, ...(launch ? { decisions: `travail/${launch.folder}/DECISIONS.md` } : {}) }]
  })

/** « ✓ Valider » chez le COO : seulement sur la version affichée, relue juste avant ; jamais deux fois la même. */
const requestValidate = async ($: any, mission: string, print: string): Promise<string> => {
  if (!isSafeId(mission) || !isReportPrint(print)) return '◆ Rien n’est fait : ce bouton ne se lit pas ; relis la vue.'
  // La version ouverte par la personne, et celle-là seulement.
  if (openReports.get(mission) !== print) return `◆ ${REPORT_CHANGED}.`
  const kept = await readMissionReport($, mission)
  if (kept === 'unread') return '◆ Rien n’est validé : le rapport ne se lit pas ; reclique.'
  if (!kept || keptPrint(kept) !== print) return `◆ ${REPORT_CHANGED}.`
  const local: Board | null = await read($, boardAtom)
  const now = await $.clock.now()
  const id = newEntryId(now, Math.random())
  let why: 'paused' | 'already' | 'gone' | null = null
  const written = await writeCoordination($, (entries, stored) => {
    const run = (stored ?? local)?.runs.find(r => r.id === mission && r.archivedAt === undefined)
    why = !run || reportRoundOf(run) !== kept.round ? 'gone' : !isOpenRun(run) ? 'paused' : null
    if (why === null && liveEntries(entries, () => false).some(e => e.kind === 'validate' && e.run === mission && e.print === print && now - e.at < RELAY_PENDING_MS)) why = 'already'
    return why === null ? [...entries, { id, kind: 'validate', run: mission, at: now, print }] : null
  })
  if (local) await quietly(() => refreshCooPlanRead($, local))
  if (why === 'paused') return `◆ ${REPORT_PAUSED}.`
  if (why === 'gone') return '◆ Rien n’est validé : la mission n’est plus à son compte rendu.'
  if (why === 'already') return '◆ Déjà validé : la mission l’applique.'
  if (written !== 'ok') return `◆ Rien n’est validé : ${coordWriteWhy(written)}`
  return '◆ Rapport validé : la mission l’applique d’elle-même (nettoyage des branches compris).'
}


/**
 * Note dans la mission les consignes reçues dont la trace reste à écrire, qu'elle soit encore active ici ou non
 * (une trace n'envoie rien : elle ne passe derrière aucune garde d'envoi) ; rend vrai quand il n'en reste plus.
 */
const writeInstructTrace = async ($: any, runId: string): Promise<boolean> => {
  const due = instructTraceDue.get(runId)
  if (!due || due.size === 0) return true
  const ids = [...due]
  await quietly(() =>
    commit($, b => {
      const run = b.runs.find(r => r.id === runId)
      if (!run) return null
      const before = soundInstructed(run.instructed)
      if (ids.every(i => before.includes(i))) return null
      const instructed = soundInstructed([...before, ...ids])
      return { board: { ...b, runs: b.runs.map(r => (r.id === runId ? { ...r, instructed } : r)) }, fx: noFx() }
    }),
  )
  const board = (await read($, boardAtom)) as Board | null
  // Le fichier des missions illisible : la trace attend la relecture suivante, jamais perdue.
  if (!board) return false
  const after = board.runs.find(r => r.id === runId)
  // La mission effacée entre-temps : sa trace part avec elle, plus rien à écrire.
  if (!after) {
    if (instructTraceDue.get(runId) === due) instructTraceDue.delete(runId)
    return true
  }
  const kept = soundInstructed(after.instructed)
  for (const i of ids) if (kept.includes(i)) due.delete(i)
  if (due.size > 0) return false
  // Retirée seulement si c'est encore le même ensemble, vide : une consigne notée entre-temps (un autre appel) reste due.
  if (instructTraceDue.get(runId) === due) instructTraceDue.delete(runId)
  await quietly(() => saveNow($))
  return true
}

/** Toutes les traces de consignes reçues qui restent à écrire, à chaque relecture, mission active ici ou non. */
const writeInstructTraces = async ($: any) => {
  for (const runId of [...instructTraceDue.keys()]) await writeInstructTrace($, runId)
}

/**
 * Le manager relaie, une fois, les consignes que le COO transmet à la mission portée ici : hors d'un tour, une
 * à la fois, par un message que compose le mod. Une consigne déjà reçue (sa trace, ou un renvoi de la même déjà
 * relayé ici) se consomme sans message. La marque « appliquée » se pose avant l'envoi (sans elle, rien ne part),
 * se retire sur un refus visible du message (`drop`) ou un appel qui échoue (la relecture suivante réessaie) ;
 * entré, la trace le note.
 */
const applyInstructs = async ($: any, runId: string, entries: readonly CoordEntry[], applied: ReadonlySet<string>) => {
  if (isApplyingRelay || isApplyingWave || isTurnOpen || isAutoDeciding || isAutoCompacting) {
    await writeInstructTrace($, runId)
    return
  }
  // Posé avant tout `await` : une relecture suivante qui chevauche celle-ci ne relaie rien en même temps.
  isApplyingRelay = true
  try {
    await writeInstructTrace($, runId)
    const now = await $.clock.now()
    const pending = pendingInstructsFor(entries, runId, applied, now)
    for (const e of pending) {
      const run = activeRun(await read($, boardAtom))
      if (!run || run.id !== runId) return
      const received = new Set([...soundInstructed(run.instructed), ...(instructTraceDue.get(runId) ?? [])])
      if (instructsRelayed.has(instructKey(e)) || isInstructReceived(e, entries, received)) {
        await noteApplied($, runId, e.id)
        continue
      }
      // Le fichier des missions relu juste avant l'envoi : une autre discussion (ou un autre processus de celle-ci)
      // qui a pris la mission ou noté la consigne reçue l'emporte, et rien ne part d'ici.
      if (!(await pull($))) return
      const fresh = activeRun(await read($, boardAtom))
      if (!fresh || fresh.id !== runId || isInstructReceived(e, entries, new Set(soundInstructed(fresh.instructed)))) return
      const marks = await readApplied($, runId)
      if (!marks || marks.has(e.id)) return
      if (isTurnOpen) return
      if (!(await noteApplied($, runId, e.id))) return
      // Entré, sauf un refus visible (`drop`) ou un appel qui échoue : dans le doute, rien ne se renvoie (au plus une fois).
      let isIn = true
      try {
        const r = await modSubmit($, { text: instructMessage(e) })
        if (r !== null && typeof r === 'object' && (r as { drop?: unknown }).drop !== undefined) isIn = false
      } catch {
        isIn = false
      }
      if (!isIn) {
        await unnoteApplied($, runId, e.id)
        return
      }
      instructsRelayed.add(instructKey(e))
      // Ajoutée à l'ensemble en place (jamais remplacé) : un appel de trace en cours sur lui ne la retire pas.
      const due = instructTraceDue.get(runId) ?? new Set<string>()
      due.add(e.id)
      instructTraceDue.set(runId, due)
      await writeInstructTrace($, runId)
      // Un seul message du mod par relecture : la consigne suivante attend la prochaine.
      return
    }
  } finally {
    isApplyingRelay = false
  }
}

/** Une reprise du rapport relayée par le Claude du COO (`coordinate.redo`) : le `DECISIONS.md` de la mission et la série écrite. */
const recordRedo = async ($: any, one: unknown): Promise<string> => {
  const x = one !== null && typeof one === 'object' && !Array.isArray(one) ? (one as Record<string, unknown>) : {}
  if (!isSafeId(x.mission) || !isSeries(x.series)) return 'A "redo" was refused: it needs "mission" (a mission id) and "series" (a whole number).'
  if (!isDecisionsPath(x.file)) return 'A "redo" was refused: "file" must be the path, from the project root, of an existing DECISIONS.md under travail/ (no « .. »); ask the user where to write when the mission has none.'
  if (!(await projectFileExists($, x.file))) return `A "redo" was refused: ${asciiJson(x.file)} does not exist in the project; ask the user where to write.`
  const mission = x.mission
  const file = x.file
  const series = x.series
  const local: Board | null = await read($, boardAtom)
  const now = await $.clock.now()
  const id = newEntryId(now, Math.random())
  let title = ''
  let isGone = false
  let isOpen = false
  let round: string | null = null
  const written = await writeCoordination($, (entries, stored) => {
    const run = (stored ?? local)?.runs.find(r => r.id === mission && r.archivedAt === undefined)
    title = run?.title ?? ''
    isGone = !run
    isOpen = run !== undefined && isOpenRun(run)
    round = run ? reportRoundOf(run) : null
    return run && round !== null ? [...entries, { id, kind: 'redo', run: mission, at: now, file, series, round }] : null
  })
  if (isGone) return 'Not recorded: no such mission in the missions file.'
  if (written !== 'ok' && written !== 'none') return `Not recorded: ${coordWriteWhy(written)}`
  if (round === null) return `Not recorded: mission ${neutralQuoted(title)} is not at its report, or its report is already validated.`
  if (written !== 'ok') return `Not recorded: ${coordWriteWhy(written)}`
  if (!isOpen) return `Rework of the report of mission ${neutralQuoted(title)} recorded, but that mission is open in no discussion: tell the user « Reprends-la pour que la reprise s’applique » ; its dashboard relays it to its manager once resumed.`
  return `Rework of the report of mission ${neutralQuoted(title)} recorded: its dashboard relays it to its manager, which rewrites the report.`
}

/**
 * Une consigne transmise par le Claude du COO (`coordinate.instruct`) : la série qu'il a écrite dans le
 * `DECISIONS.md` de la mission (un fichier qui existe sous `travail/`, sans `..`), et son origine. L'origine
 * `user` (la phrase de la personne) n'est acceptée que dans un tour ouvert par un message qu'elle a tapé. Une
 * consigne déjà transmise (même mission, même fichier, même série), reçue ou en attente de relais, est refusée ;
 * une consigne « non reçue » au relevé se renvoie par une nouvelle entrée.
 */
const recordInstruct = async ($: any, one: unknown, isAgent: boolean): Promise<string> => {
  const x = one !== null && typeof one === 'object' && !Array.isArray(one) ? (one as Record<string, unknown>) : {}
  if (!isSafeId(x.mission) || !isSeries(x.series)) return 'An "instruct" was refused: it needs "mission" (a mission id) and "series" (a whole number).'
  if (x.origin !== 'user' && x.origin !== 'coo') return 'An "instruct" was refused: "origin" must be "user" (the user\'s sentence) or "coo" (your own initiative).'
  // Un spécialiste n'écrit jamais au nom de la personne, même pendant le tour de son message.
  if (x.origin === 'user' && (isAgent || typedTurn?.phase !== 'started')) return 'An "instruct" was refused: origin "user" is accepted only from you, in a turn opened by a message the user typed. A new instruction of yours goes with origin "coo"; to resend one of theirs, wait for their next message.'
  if (!isDecisionsPath(x.file)) return 'An "instruct" was refused: "file" must be the path, from the project root, of an existing DECISIONS.md under travail/ (no « .. »); ask the user where to write when the mission has none.'
  if (!(await projectFileExists($, x.file))) return `An "instruct" was refused: ${asciiJson(x.file)} does not exist in the project; ask the user where to write.`
  const mission = x.mission
  const file = x.file
  const series = x.series
  const origin = x.origin
  const local: Board | null = await read($, boardAtom)
  const now = await $.clock.now()
  const id = newEntryId(now, Math.random())
  let title = ''
  let isGone = false
  let isClosed = false
  let isOpen = false
  let isSent = false
  let otherOrigin: 'user' | 'coo' | null = null
  const written = await writeCoordination($, (entries, stored) => {
    const run = (stored ?? local)?.runs.find(r => r.id === mission && r.archivedAt === undefined)
    title = run?.title ?? ''
    isGone = !run
    // Une mission close (livrée, ou close par le COO) ne relaiera jamais : refusée, au lieu d'une consigne en attente pour toujours.
    isClosed = run?.status === 'done'
    isOpen = run !== undefined && isOpenRun(run)
    if (!run || isClosed) return null
    const entry: CoordInstruct = { id, kind: 'instruct', run: mission, at: now, file, series, origin }
    const sound = entries.flatMap(raw => soundEntry(raw) ?? [])
    otherOrigin = instructOriginClash(entry, sound, now)
    if (otherOrigin !== null) return null
    isSent = isInstructSent(entry, sound, new Set(soundInstructed(run.instructed)), instructOpenSince(run), now)
    return isSent ? null : [...entries, entry]
  })
  if (isGone) return 'Not recorded: no such mission in the missions file.'
  if (isClosed) return `Not recorded: mission ${neutralQuoted(title)} is closed, it relays nothing; an instruction for that work goes to a new mission (a launch card).`
  if (otherOrigin !== null) return `Not recorded: this instruction (${file}, series ${series}) was first sent with origin "${otherOrigin}"; a resend keeps that origin.`
  if (isSent) return `Not recorded: this instruction (${file}, series ${series}) was already sent to mission ${neutralQuoted(title)}, and it is received or waiting to be relayed; resend it only when the COO statement shows it « non reçue ».`
  if (written !== 'ok') return `Not recorded: ${coordWriteWhy(written)}`
  if (!isOpen) return `Instruction to mission ${neutralQuoted(title)} recorded, but that mission is open in no discussion: its dashboard relays it to its manager once resumed; tell the user « reprends-la pour que la consigne s'applique ».`
  return `Instruction to mission ${neutralQuoted(title)} recorded: its dashboard relays it once to its manager; tell the user what you sent (mission, file, series).`
}

// ─── La livraison chez le COO (« ▶ Livrer ») ──────────────────────────────
//
// Une fois un rapport validé, la carte « ▶ Livrer » du COO dit ce qui partira (ou, quand ce bouton ne pourrait que refuser,
// ce qu'il y a à faire à sa place, sans lui) ; le clic de la personne lance,
// dans la discussion du COO, l'une après l'autre : `/project:version`, `/project:push`, `/project:pr` (projet
// sur GitHub, hors de sa branche par défaut), puis les étapes que le `CLAUDE.md` du projet ajoute après une
// livraison. Claude rend l'issue de chaque étape par le champ `delivery` de l'outil flow ; le mod ne lance la
// suivante que sur une réussite, et seulement dans le processus où la personne a cliqué (`chainArmed`) : après
// un rechargement, la carte dit où elle en était et propose de reprendre. Livrée, chaque mission reçoit une
// entrée de clôture avec le résultat. Chaque geste de la livraison passe par un verrou : deux clics ne se
// croisent jamais. Invariant : « Rien n'est poussé sans un clic "▶ Livrer" de l'utilisateur ; une étape de la
// livraison ne part que si la précédente a réussi ; une seule livraison à la fois. »

/** La livraison que ce processus enchaîne, armée par un clic (« ▶ Livrer », « ↻ Réessayer », « ▶ Reprendre ») ; un rechargement la désarme. */
let chainArmed: string | null = null


/**
 * Les missions à livrer : rapport validé, ni close ni archivée, pas en train de livrer dans leur discussion,
 * sans clôture demandée depuis leur validation, et pas déjà livrées par la dernière livraison finie sur ce même
 * rapport (une trace durable, gardée avec la livraison, que le fichier de coordination soit lisible ou non).
 */
const deliverables = (board: Board, last: Delivery | null): Run[] =>
  board.runs.filter(
    r =>
      r.archivedAt === undefined &&
      r.status !== 'done' &&
      isReportValidated(r) &&
      isSafeId(r.id) &&
      !isDeliveringHere(r) &&
      !coordLive.some(e => e.kind === 'close' && e.run === r.id && e.at >= (r.reportValidatedAt ?? 0)) &&
      !(last !== null && isPushed(last) && last.missions.some(m => m.id === r.id && m.validatedAt === r.reportValidatedAt)),
  )

/** Ce que la carte dit avant le clic : les commits non poussés, par mission quand on sait les situer, et les missions pas finies à attendre ; `way`, la façon de livrer d'après laquelle il a été mesuré. */
let deliveryPreview: { key: string; way: DeliveryWay; commits: { mission: string | null; lines: string[] }[]; waitFor: string[]; waitCommits: string[]; more: number; since?: string } | null = null

/** Les commits relevés pour l'aperçu, gardés d'une veille à l'autre (`remotePreview`, `sincePreview`). */
let previewLog: PreviewLog | null = null

/**
 * Les commits que la livraison enverra (ceux de la branche absents du distant ; sans distant, la livraison déclarée, ceux
 * faits depuis le début de la plus ancienne mission à livrer), rangés par mission d'après la fenêtre de temps de chaque
 * mission (un commit dans une seule fenêtre lui revient, sinon « hors mission »), et les missions pas finies dont des groupes sont déjà fusionnés ou dont des commits partent (`deliveryWaits`) :
 * la carte recommande alors d'attendre. Les commits ne se relisent que quand HEAD, la base ou cette mission changent ; leur
 * rangement et les missions à attendre se recalculent à chaque fois, d'après les missions du moment.
 * Rien à relever sans mission à livrer, ni pendant une livraison ouverte.
 */
const measureDeliveryPreview = async ($: any, board: Board): Promise<void> => {
  const root = board.root ?? ''
  const last = await readDelivery($, root)
  if (root === '' || last === 'unread' || isDeliveryOpen(last) || deliverables(board, last).length === 0) {
    deliveryPreview = null
    return
  }
  // Sans distant et la livraison déclarée : les commits depuis le début de la plus ancienne mission à livrer, faute de base.
  const way = await deliveryWayNow($, remoteState(await read($, syncAtom)))
  const isDeclared = way === 'declared'
  const oldest = isDeclared ? previewSince(deliverables(board, last)) : null
  const { logKey, log, isSince } = isDeclared ? await sincePreview($, root, oldest, previewLog) : { ...(await remotePreview($, root, previewLog)), isSince: false }
  const since = isSince ? oldest : null
  previewLog = log
  const groups = new Map<string | null, string[]>()
  const windows = board.runs.filter(r => r.archivedAt === undefined).map(r => ({ title: r.title, from: r.startedAt, to: r.finishedAt ?? Number.MAX_SAFE_INTEGER }))
  for (const { line, at } of log.entries) {
    const inside = windows.filter(w => at >= w.from && at <= w.to)
    const mission = inside.length === 1 ? inside[0]!.title : null
    groups.set(mission, [...(groups.get(mission) ?? []), line])
  }
  // Une mission qui livre déjà elle-même pousse ses propres commits : rien à attendre d'elle (comme `deliverables`).
  const waits = deliveryWaits(board.runs.filter(r => !isDeliveringHere(r)), log.entries.map(e => e.at), log.more === 0, since ? since.seconds * 1000 : undefined)
  // La clé dit ce que montre la carte (la façon de livrer, la branche relevée et les missions à attendre) : le clic « ▶ Livrer » ne vaut que pour elle.
  const key = `${way}|${logKey}|${waits.groups.join('\u0001')}|${waits.commits.join('\u0001')}`
  deliveryPreview = { key, way, commits: [...groups.entries()].map(([mission, lines]) => ({ mission, lines })), waitFor: waits.groups, waitCommits: waits.commits, more: log.more, ...(since ? { since: since.title } : {}) }
}

/** Les commits de la branche de travail depuis le départ du plus ancien groupe en cours, et ceux de la branche du worker de chaque groupe ; relus quand HEAD, ce départ ou la pointe d'une de ces branches changent. */
let outsideLog: { key: string; commits: LoggedCommit[]; own: Map<string, Set<string>> } | null = null

/**
 * Relit les commits de la première lignée de la branche de travail depuis le départ du plus ancien groupe en cours,
 * avec leurs fichiers (une fusion face à son premier parent : un commit hors mission arrivé par une fusion se voit,
 * une fusion d'un manager est excusée par son journal), et les commits de la branche du worker de chaque groupe
 * (une fusion en avance rapide les met dans la première lignée). Aucune valeur du fichier des missions n'entre dans
 * une commande, hors la date, un entier : les chemins des groupes ne servent qu'à comparer, et une branche de worker
 * se reconnaît dans la liste que git rend, puis passe par son sha. Une commande ratée ne montre rien.
 */
const measureOutsideCommits = async ($: any, board: Board): Promise<void> => {
  const root = board.root ?? ''
  const groups = watchedGroups(board)
  const since = Math.floor(groups.reduce((min, g) => (g.since < min ? g.since : min), Number.POSITIVE_INFINITY) / 1000)
  if (root === '' || groups.length === 0 || !Number.isSafeInteger(since) || since <= 0) {
    outsideLog = null
    return
  }
  const head = await runGit($, root, ['rev-parse', 'HEAD'], 5000)
  const refs = await runGit($, root, ['for-each-ref', '--format=%(refname)%1f%(objectname)', 'refs/heads/'], 5000)
  if (head.exitCode !== 0 || !isSha(head.stdout) || refs.exitCode !== 0) {
    outsideLog = null
    return
  }
  const tips = new Map<string, string>()
  for (const line of refs.stdout.split('\n')) {
    const [name, sha] = line.split('\u001f')
    if (name?.startsWith('refs/heads/') && isSha(sha)) tips.set(name.slice('refs/heads/'.length), sha)
  }
  const mine = groups.flatMap(g => [...tips].filter(([name]) => g.isBranch(name)).map(([, tip]) => ({ key: watchedKey(g), tip })))
  const key = `${head.stdout}|${since}|${mine.map(m => `${m.key}@${m.tip}`).join(',')}`
  if (outsideLog?.key === key) return
  const log = await runGit($, root, ['-c', 'log.showSignature=false', 'log', '--first-parent', '--diff-merges=first-parent', '--no-renames', `--since=@${since}`, `--max-count=${OUTSIDE_MAX}`, '--format=%x1e%H%x1f%ct%x1f%P%x1f%s', '--name-only', head.stdout], 10_000)
  if (log.exitCode !== 0) {
    outsideLog = null
    return
  }
  const own = new Map<string, Set<string>>()
  for (const m of mine) {
    const list = await runGit($, root, ['rev-list', `--since=@${since}`, `--max-count=${OUTSIDE_MAX}`, m.tip], 10_000)
    // La branche d'un worker qui ne se relit pas : rien de compté pour son groupe plutôt que ses propres commits.
    if (list.exitCode !== 0) {
      outsideLog = null
      return
    }
    own.set(m.key, new Set([...(own.get(m.key) ?? []), ...list.stdout.split('\n').filter(isSha)]))
  }
  outsideLog = { key, commits: parseLoggedCommits(log.stdout), own }
}

/** Ce que la vue et le relevé disent des commits hors mission : rien sans relecture réussie. */
const cooOutsideOf = (board: Board): OutsideCommits[] => (outsideLog ? outsideCommitCounts(watchedGroups(board), outsideLog.commits, board, outsideLog.own) : [])


/** Ce que la carte montrait au clic « ▶ Livrer » : ses missions (et leur validation) et la branche relevée. */
const deliveryCardKey = (ready: readonly Run[]): string => `${ready.map(r => `${r.id}@${r.reportValidatedAt ?? 0}`).join(',')}|${deliveryPreview?.key ?? ''}`

/** La carte de livraison vue du COO. */
const cooDeliveryOf = async ($: any, board: Board): Promise<CooDelivery | undefined> => {
  const d = await readDelivery($, board.root ?? '')
  if (d === 'unread') return { state: 'unread', missions: [], commits: [], waitFor: [], waitCommits: [], isArmed: false }
  if (d && isDeliveryOpen(d)) {
    const failed = failedStep(d)
    const running = runningStep(d)
    const next = nextStep(d)
    const isTidy = (failed ?? running ?? next)?.key === TIDY_STEP
    const st = stepperNow()
    const tidyAt = st?.owner === d.id && st.label !== '' ? st.label : null
    return {
      state: failed ? 'failed' : running ? 'running' : 'paused',
      missions: d.missions.map(m => m.title),
      commits: [],
      waitFor: [],
      waitCommits: [],
      // Le rangement en cours dit où il en est : la tâche du pas à pas (« boîtes », « relevé de « M » (2 sur 7) »).
      steps: d.steps.map(s => ({ label: DELIVERY_FR[s.key], status: s.status, ...(s.key === TIDY_STEP && s.status === 'running' && tidyAt ? { detail: tidyAt } : s.detail ? { detail: s.detail } : {}) })),
      ...(failed ? { step: DELIVERY_FR[failed.key] } : running ? { step: DELIVERY_FR[running.key] } : next ? { step: DELIVERY_FR[next.key] } : {}),
      ...(isTidy ? { isTidy: true } : {}),
      // La mesure gardée, relue à chaque veille : aucune commande git pendant l'affichage.
      ...(d.isNoRemote ? { isNoRemote: true, ...(isClaudeStepLeft(d) && remoteState(await read($, syncAtom)) === 'remote' ? { isOriginBack: true } : {}) } : {}),
      // Le rangement mené par le pas à pas, ou sur le point de partir (l'étape du projet tout juste rendue, la chaîne armée).
      isArmed: isTidy ? stepperNow()?.owner === d.id || (!running && !failed && chainArmed === d.id) : chainArmed === d.id,
    }
  }
  // Sans fichier de coordination lisible, on ne sait pas quelles missions ont déjà leur clôture : rien n'est proposé.
  if (coordNow?.state === 'unread') return undefined
  const ready = deliverables(board, d)
  if (ready.length === 0) return undefined
  const way = await deliveryWayNow($, remoteState(await read($, syncAtom)))
  if (way === 'by-hand' || way === 'no-git') return { state: way, missions: ready.map(r => r.title), commits: [], waitFor: [], waitCommits: [], isArmed: false }
  return { state: 'ready', ...(way === 'declared' ? { isNoRemote: true } : {}), missions: ready.map(r => r.title), commits: deliveryPreview?.commits ?? [], waitFor: deliveryPreview?.waitFor ?? [], waitCommits: deliveryPreview?.waitCommits ?? [], ...(deliveryPreview && deliveryPreview.more > 0 ? { more: deliveryPreview.more } : {}), ...(deliveryPreview?.since !== undefined ? { since: deliveryPreview.since } : {}), key: deliveryCardKey(ready), isArmed: false }
}

/**
 * L'envoi d'une étape de la livraison, à faire une fois le verrou rendu (`sendStep`) : la commande, ou le message des
 * étapes du projet, avec le lancement noté (la livraison, l'étape, son `at`) ; `isNoRemote`, celui d'une livraison sans distant.
 */
type StepSend = StepLaunch & { command?: string; text?: string; isNoRemote?: true }

/**
 * Le lancement dont la commande vient d'être envoyée par `sendStep`, gardé en mémoire avant l'envoi ; et celui dont la
 * commande est entrée dans cette session (son skill chargé, hook `skill.prompt`, reconnu par son nom de commande sans
 * rien relire : une lecture ratée de l'état ne fait jamais passer une commande entrée pour refusée).
 */
let stepPending: StepLaunch | null = null
let stepEntered: StepLaunch | null = null

/**
 * Les commandes d'une livraison sans distant envoyées d'ici et pas encore chargées, dans l'ordre des envois (deux à la fois
 * quand « ↻ Réessayer » relance une étape dont la première commande attend encore) : la phrase de la personne se joint au
 * premier chargement de chacune sans rien relire, et à lui seul (une commande tapée plus tard passe par la livraison relue) ;
 * un envoi refusé retire la sienne. `isReported` : l'issue rendue avant ce chargement ; l'étape ne se refait que si un envoi
 * plus récent (un réessai) attend encore la sienne.
 */
let noRemoteAwaited: (StepLaunch & { isReported: boolean })[] = []

/** Une étape que Claude mène d'une livraison sans distant : elle ne part qu'`origin` relu, et reconnu absent. */
const isOriginGuarded = (d: Delivery, step: DeliveryStep): boolean => d.isNoRemote === true && step.key !== TIDY_STEP

const DELIVERY_BUSY = '◆ Claude travaille : reclique à la fin de son tour.'
const DELIVERY_MOVED = '◆ Rien ne part : la livraison a changé depuis l’affichage ; relis la carte.'
const CARD_MOVED = '◆ Rien ne part : ce qui partira a changé depuis l’affichage ; relis la carte, puis reclique.'

/**
 * L'étape prête à partir de la livraison armée ici, tout relu : siège, état, Claude au repos, la précédente réussie ; sinon le
 * texte à dire, vide quand rien n'est à faire. Un message envoyé pendant la relecture d'`origin` n'a pas encore ouvert son
 * tour (son relevé attend ce verrou) : une étape sans distant attend aussi un tour sur le point de s'ouvrir. `isRetry` :
 * l'étape échouée comptée « à faire », sans l'écrire, et la raison d'un arrêt toujours dite.
 */
const stepToLaunch = async ($: any, isRetry: boolean): Promise<string | { root: string; d: Delivery; step: DeliveryStep }> => {
  const seat = await seatForWrite($)
  if (!seat.ok) return seat.why === 'unread' ? '◆ Rien ne part : le fichier des missions ne se lit pas ; reclique dans un instant.' : '◆ Rien ne part : cette discussion ne tient plus le siège du COO.'
  const root = seat.local.root ?? ''
  const kept = await readDelivery($, root)
  if (kept === 'unread') return '◆ Rien ne part : l’état de la livraison ne se lit pas.'
  const d = kept && isRetry ? retryStep(kept) : kept
  const step = d && isDeliveryOpen(d) && chainArmed === d.id ? nextStep(d) : null
  if (!d || !step) return isRetry ? DELIVERY_MOVED : ''
  if (isOriginGuarded(d, step) ? isTurnNear(await $.clock.now()) : isTurnOpen) return isRetry ? DELIVERY_BUSY : ''
  return { root, d, step }
}

/**
 * Lance l'étape suivante de la livraison armée ici (`stepToLaunch`) ; l'étape notée lancée avant de partir. Rend l'envoi à
 * faire (`StepSend`), que son appelant fait une fois le verrou rendu (`sendStep`) : une commande ou un message mis en file
 * attendent la fin d'un tour, et le verrou ne se garde pas jusque-là ; un envoi que le moteur refuse rend l'étape échouée,
 * sans rien relancer. Sinon le texte à dire, vide quand rien n'est à faire. Sous le verrou.
 * Une livraison sans distant relit d'abord `origin` (`originHold`), pour une étape que Claude mène : là, ou pas relu, rien
 * n'est ni écrit ni envoyé, et l'enchaînement se désarme. La lecture dure jusqu'à ses délais : tout se relit après elle.
 * `isRetry` : l'étape échouée d'une livraison sans distant passe « lancée » en une seule écriture, après ce contrôle ;
 * arrêtée, elle reste échouée, avec son détail, et l'enchaînement se désarme.
 */
const launchNextStep = async ($: any, isRetry = false): Promise<string | StepSend> => {
  let ready = await stepToLaunch($, isRetry)
  if (typeof ready !== 'string' && isOriginGuarded(ready.d, ready.step)) {
    const hold = await originHold($)
    if (hold !== '') {
      chainArmed = null
      // La carte passe « à reprendre », même à l'enchaînement, sans clic pour la redessiner.
      await quietly(() => $.ui.invalidate('ui.render'))
      return hold
    }
    ready = await stepToLaunch($, isRetry)
  }
  if (typeof ready === 'string') {
    if (isRetry) chainArmed = null
    return ready
  }
  const { root, d, step } = ready
  const now = await $.clock.now()
  const started = startStep(d, step.key, now)
  // L'étape notée lancée avant de partir : un rechargement ne la relance jamais d'elle-même.
  if (!started || !(await writeDelivery($, root, started))) {
    if (isRetry) chainArmed = null
    return '◆ Rien ne part : l’état de la livraison ne s’écrit pas.'
  }
  // Le rangement : mené par le tableau de bord lui-même, qui en rend l'issue.
  if (step.key === TIDY_STEP) return tidyStep($, root, started)
  const command = DELIVERY_COMMAND[step.key]
  const launch = { id: started.id, key: step.key, at: now, ...(started.isNoRemote ? { isNoRemote: true as const } : {}) }
  if (command) return { ...launch, command }
  return {
    ...launch,
    text: `Livraison lancée chez le COO, dernière étape que tu mènes : fais les étapes que le CLAUDE.md de ce projet ajoute après une livraison (lis-le ; il dit lesquelles et ce qu'il réserve à l'utilisateur), l'une après l'autre, chacune seulement si la précédente a réussi, et laisse-moi ce que le projet me réserve en me le disant. Puis rends l'issue par l'outil flow : {"delivery": {"step": "project", "ok": true ou false, "detail": "<ce qui est fait, ou ce qui a échoué>"}} (ok true s'il n'y a rien à faire).${started.isNoRemote ? `\n\n${noRemoteNote(step.key)}` : ''}`,
  }
}

/**
 * Fait l'envoi d'une étape, hors du verrou et sans que l'appelant l'attende (un envoi mis en file derrière un tour ne
 * se résout qu'à sa fin) : entré (la commande résolue, le message rendu sans `drop`), « ◆ Livraison : … lancé. » ;
 * refusé (la commande rejetée, le message rendu `drop` ou rejeté), l'étape rendue échouée par `failRefusedStep`, sans
 * rien relancer. L'envoi part en premier, sans attente avant lui.
 */
const sendStep = ($: any, s: StepSend): void => {
  void (async () => {
    let isEntered = false
    try {
      if (s.command !== undefined) {
        stepPending = { id: s.id, key: s.key, at: s.at }
        if (s.isNoRemote) noRemoteAwaited.push({ ...stepPending, isReported: false })
        await $.command.run({ command: s.command, args: commandArgsOf(null, s.command) })
        isEntered = true
      } else {
        const r = await $.prompt.submit({ text: s.text })
        // Entré : un texte rendu, sans `drop` (lu comme `sendAutoAction` et `stepNow`).
        isEntered = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
      }
    } catch {
      isEntered = false
    }
    if (isEntered) {
      await quietly(() => $.ui.toast(`◆ Livraison : ${DELIVERY_FR[s.key]} lancé.`))
      return
    }
    // Refusée, elle ne se chargera pas : sa phrase ne va à aucune autre, siège tenu ou non.
    noRemoteAwaited = noRemoteAwaited.filter(x => x.id !== s.id || x.key !== s.key || x.at !== s.at)
    let toast = ''
    try {
      toast = await withDeliveryLock(() => failRefusedStep($, s))
    } catch {
      toast = ''
    }
    if (toast !== '') await quietly(() => $.ui.toast(toast))
  })()
}

/**
 * Un envoi d'étape refusé par le moteur, sous le verrou : siège et état relus, l'étape rendue échouée (`failSentStep`)
 * et écrite seulement si c'est encore la même livraison et que cette étape est encore celle lancée au même `at`, et que
 * sa commande n'est pas entrée avant le rejet (`stepEntered`) ; l'enchaînement se désarme s'il était armé pour elle.
 * Siège perdu, état illisible ou écriture ratée : rien n'est écrit, l'étape reste « en cours », et le texte de ce cas
 * se dit. Rend le texte à dire, vide sinon.
 */
const failRefusedStep = async ($: any, s: StepLaunch): Promise<string> => {
  const seat = await seatForWrite($)
  if (!seat.ok) return seat.why === 'unread' ? '◆ Rien ne part : le fichier des missions ne se lit pas ; reclique dans un instant.' : '◆ Rien ne part : cette discussion ne tient plus le siège du COO.'
  const root = seat.local.root ?? ''
  const d = await readDelivery($, root)
  if (d === 'unread') return '◆ Rien ne part : l’état de la livraison ne se lit pas.'
  const out = d ? failSentStep(d, s.id, s.key, s.at, await $.clock.now(), stepEntered) : null
  if (!out) return ''
  if (!(await writeDelivery($, root, out))) return '◆ Rien ne part : l’état de la livraison ne s’écrit pas.'
  if (chainArmed === s.id) chainArmed = null
  await quietly(() => $.ui.invalidate('ui.render'))
  return ''
}

/**
 * Ce qui est dû au rangement d'une livraison (`dueTasks`, moment `delivery`), d'après les listes que la relecture du COO
 * tient à jour, la ligne « Jalons » quand `jalons` porte le résultat à noter ; null quand le fichier de coordination ou
 * l'état gardé de la feuille de route ne se relisent pas.
 */
const tidyDueNow = async ($: any, board: Board, jalons: { result: string } | null): Promise<Due | null> => {
  const toClose = await cooToCloseList($, board)
  const { setAside, toGlean, isRead } = await cooSetAsideCtx($, board)
  if (toClose === null || !isRead) return null
  return dueTasks({ boxes: setAside, isBoxesNow: true, decisions: cooDecisionsOf(board), toClose, toGlean, postponed: postponedNow(), ...(jalons ? { delivered: jalons } : {}) }, 'delivery')
}

/**
 * L'étape « rangement » d'une livraison, notée en cours (`d`) : rien de dû (ou seulement des choses remises, ou des missions
 * dont le compte rendu ne se lit pas, nommées dans son détail), aucune mission de la livraison encore à clore, le tableau
 * de bord la rend faite lui-même, et la livraison finit ; sinon elle reste en cours et le pas à pas du rangement s'arme
 * (`armStepper`), que la surveillance mène au repos (`stepLocked`) jusqu'à l'issue. Sous le verrou.
 */
const tidyStep = async ($: any, root: string, d: Delivery): Promise<string> => {
  chainArmed = null
  const seat = await seatForWrite($)
  const board = seat.ok ? seat.local : null
  const due = board && isShipped(d) ? await tidyDueNow($, board, await jalonsDue($, board, d)) : null
  if (due === null || due.tasks.length > 0 || deliveryWaiting(board!.runs, d.missions).length > 0) {
    // Le pas à pas des tâches dues, mené au repos par la surveillance (`stepNow`), qui rend l'issue de l'étape.
    if (seat.ok && isShipped(d)) armStepper('delivery', d.id, seatKeyOf(seat))
    return '◆ Livraison : rangement en cours.'
  }
  const out = reportStep(d, TIDY_STEP, true, dueLeft(due) || 'rien à ranger', await $.clock.now())
  if (!out || !(await writeDelivery($, root, out))) return '◆ Rien ne part : l’état de la livraison ne s’écrit pas.'
  return '◆ Livraison finie : rangement fait.'
}

/** Claude pas au repos pour le pas à pas : un tour ouvert ou en train de commencer, ou une compaction en cours à l'heure `now`. */
const isBusyAt = (now: number): boolean => isTurnOpen || turnStarting() || isPromptPending(now) || isCompacting(now)

/** Les messages en attente libérés (fin d'un tour, d'une compaction), sans attente : dès avant l'heure lue. */
const freePrompts = ($: any): void => {
  promptsFreed(null)
  void quietly(async () => promptsFreed(await $.clock.now()))
}

/** Un tour ouvert, en train de commencer ou sur le point de l'être : son relevé a pu donner une tâche de rangement, « ▶ Livrer » attend sa fin. */
const isTurnNear = (now: number): boolean => isTurnOpen || turnStarting() || isTurnComing(now)

/**
 * Le pas à pas du rangement au repos (`pas-a-pas.ts`) : sous le verrou de la livraison, siège relu, Claude au repos, hors
 * d'une compaction, il juge la tâche dont le tour est fini, ou choisit la suivante d'après ce qui est dû à l'instant (un
 * clic d'archivage ou une fin de rétro : les fermetures seules ; une livraison : tout, ses missions encore à clore attendues, bornées) et
 * rend son texte, que l'appelant envoie hors du verrou ; plus rien de dû, ou arrêté, il se désarme, et pour une
 * livraison rend l'issue de son étape « rangement » (`endTidy`). Il ne ferme ni n'archive rien lui-même.
 */
const stepLocked = async ($: any): Promise<{ text: string | null; toast: string; decisions?: NewDecision[] }> => {
  const none = { text: null, toast: '' }
  const st = stepperNow()
  if (st === null || isBusyAt(await $.clock.now())) return none
  const seat = await seatForWrite($)
  // La livraison de ce pas à pas, relue : finie, changée ou ailleurs qu'à son rangement, il se désarme.
  // Le fichier des missions qui ne se relit pas une fois : le pas suivant réessaie, rien ne se désarme.
  if (!seat.ok && seat.why === 'unread') return none
  const root = seat.ok ? (seat.local.root ?? '') : ''
  const d = st.source === 'delivery' && seat.ok ? await readDelivery($, root) : null
  if (d === 'unread') return none
  if (st.source === 'delivery' && (!d || d.id !== st.owner || runningStep(d)?.key !== TIDY_STEP)) {
    disarmStepper()
    return none
  }
  // Arrêté : l'issue d'abord, sans dépendre des lectures qui suivent.
  if (st.phase === 'stopped') return { text: null, toast: d ? await endTidy($, root, d, false, st.why) : stoppedToast(st.why) }
  if (!seat.ok || seatKeyOf(seat) !== st.seat) {
    disarmStepper()
    return none
  }
  if (st.phase === 'ended') {
    await judgeStepNow($)
    return none
  }
  const board = seat.local
  // Le fichier de coordination relu à l'instant : un clic ou une fin de tour avant le tick ne redonne pas une discussion déjà fermée.
  await quietly(() => refreshCooPlanRead($, board))
  // Un clic d'archivage ou une fin de rétro : les fermetures seules, qui ne dépendent pas de l'état de la feuille de route. Une liste qui ne
  // se relit pas désarme le clic : rien n'est dit, la tête du relevé porte ce qui reste dû une fois le fichier relu ; une
  // livraison attend la relecture suivante.
  const toClose = st.source === 'archive' ? await cooToCloseList($, board) : null
  const due = st.source === 'archive' ? (toClose === null ? null : dueTasks({ boxes: [], isBoxesNow: false, toClose, toGlean: [], postponed: postponedNow() }, 'now')) : await tidyDueNow($, board, d ? await jalonsDue($, board, d) : null)
  if (due === null) {
    if (st.source === 'archive') disarmStepper()
    return none
  }
  // Les décisions que le texte de leur tâche montre, prises avec lui (`cooDecisionsOf` de `tidyDueNow`).
  const shown = decisionsNow.items
  const tasks = due.tasks.filter(t => st.source !== 'archive' || t.kind === 'close')
  // La feuille de route relue sans rien en garder (`isMine` faux) : le pas à pas n'écrit rien.
  const ctx = { ...cooStatement(board, { now: await $.clock.now(), roadmap: await readRoadmap($, board, false), ...(await numbersCtx($)) }), root: board.root }
  const gleans = tasks.filter(t => t.kind === 'glean').length
  let pick: StepPick | null = null
  let skipped = ''
  for (const due of tasks) {
    const t = stepDue(due)
    const text = taskText(t, ctx)
    const task = stepTaskOf(t, roadmapEntriesOf(ctx))
    const label = stepLabel(task, t.kind === 'glean' ? t.mission.title : '', st.gleaned + 1, st.gleaned + gleans)
    if (text === null) {
      skipped ||= label
      continue
    }
    pick = { task, text, label }
    break
  }
  // Des tâches dues dont aucun texte ne se compose : jamais « rien à ranger », l'arrêt le dit (rendu au pas suivant).
  if (pick === null && skipped !== '') {
    stopStepper(`tâche « ${skipped} » : son texte ne se compose pas`)
    return none
  }
  // Le repos relu juste avant le pas : un tour ou une compaction a pu commencer pendant les lectures.
  const now = await $.clock.now()
  if (isBusyAt(now)) return none
  const act = stepAt(pick, d ? deliveryWaiting(board.runs, d.missions) : [], dueLeft(due), now)
  if (act.kind === 'send') return { text: act.text, toast: '', ...(pick?.task.kind === 'decisions' ? { decisions: shown } : {}) }
  if (act.kind !== 'done' && act.kind !== 'stop') return none
  if (d) return { text: null, toast: await endTidy($, root, d, act.kind === 'done', act.why) }
  disarmStepper()
  return { text: null, toast: act.kind === 'stop' ? stoppedToast(act.why) : '' }
}

/** Le toast d'un pas à pas arrêté : sa raison, et où reste ce qui est dû. */
const stoppedToast = (why: string): string => {
  disarmStepper()
  return `◆ Rangement arrêté : ${clip(neutralLine(why), 300)}. « Rangement » dans le bloc « Projet » garde ce qui reste dû.`
}

/**
 * L'issue de l'étape « rangement » d'une livraison, rendue par le tableau de bord (sous le verrou) : faite, son détail
 * nomme ce qui reste (choses remises, missions à relever) ; arrêtée, la tâche et ce qui manque ; le pas à pas se désarme.
 */
const endTidy = async ($: any, root: string, d: Delivery, ok: boolean, why: string): Promise<string> => {
  disarmStepper()
  const out = reportStep(d, TIDY_STEP, ok, why || 'rien à ranger', await $.clock.now())
  if (!out || !(await writeDelivery($, root, out))) return '◆ Rien ne part : l’état de la livraison ne s’écrit pas.'
  return ok ? '◆ Livraison finie : rangement fait.' : `◆ Rangement arrêté : ${clip(neutralLine(why), 300)}. La carte de livraison propose « ↻ Réessayer » ou « ✕ Finir sans ranger ».`
}

/**
 * La tâche « Jalons » d'une livraison, due tant qu'aucune entrée de la section « Jalons » n'a été vue pour la première
 * fois, ou changée, depuis son début (`jalonsProven`) : son résultat, ou null quand elle est faite.
 */
const jalonsDue = async ($: any, board: Board, d: Delivery): Promise<{ result: string } | null> =>
  (await jalonsProof($, board, d)) === true ? null : { result: deliveredText(deliveredResultOf(d)) }

/** La preuve de la ligne « Jalons » d'une livraison, sur la feuille de route et son état gardé relus sans rien écrire ; null : pas relue. */
const jalonsProof = async ($: any, board: Board, d: Delivery): Promise<boolean | null> => {
  const roadmap = await readRoadmap($, board, false)
  // Nulle part où garder une feuille de route sur ce poste : rien à écrire, la tâche n'a pas lieu d'être.
  if (roadmap.path === '' && roadmap.read !== 'unread') return true
  // Pas de feuille de route : aucune entrée, la ligne n'est pas écrite ; illisible ou hors format : pas relue.
  const entries = roadmap.read === null ? [] : roadmapEntriesOf({ roadmap })
  const state = await loadRoadmapState($, board.root ?? '')
  return entries === null || state === 'unread' || 'broken' in state ? null : jalonsProven(entries, state.seen, d.startedAt)
}

/** Le pas à pas au repos : son pas sous le verrou, puis l'envoi de la tâche, dont le résultat est lu (refusé : réessayé au repos). */
const stepNow = async ($: any): Promise<'in' | 'refused' | 'none'> => {
  const out = await withDeliveryLock(() => stepLocked($))
  if (out.toast !== '') await quietly(() => $.ui.toast(out.toast))
  if (out.text === null) return 'none'
  // Le repos et la compaction relus juste avant l'envoi, sans attente entre la garde et l'envoi : les lectures du pas ont
  // pu laisser commencer un tour ou une compaction.
  const now = await $.clock.now()
  if (isBusyAt(now)) {
    sendCancelled()
    return 'none'
  }
  let isIn = false
  await quietly(async () => {
    const r = await $.prompt.submit({ text: out.text })
    isIn = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
  })
  sendResult(isIn)
  // Pas parti : aucun tour ne vient, le repos ne l'attend pas.
  if (!isIn) promptEntered(null)
  // La liste des décisions montrées par la tâche, notée une fois son message entré : la réponse marque celle-là vue.
  if (isIn && out.decisions) {
    decisionsShown = out.decisions
    decisionsFailed.clear()
  }
  return isIn ? 'in' : 'refused'
}

/**
 * La tâche du pas à pas dont le tour vient de finir, jugée sur une relecture fraîche (`freshNow`, les décisions relevées
 * de nouveau, la preuve des « Jalons »), sans rien écrire.
 */
const judgeStepNow = async ($: any): Promise<void> => {
  const st = stepperNow()
  if (st === null || st.phase !== 'ended' || st.task === null) return
  const got = await freshNow($, postponedNow())
  if (got === null) return disarmStepper()
  if (got === 'unread') return judged(null, '', await $.clock.now())
  // Les décisions relevées de nouveau (la réponse les a marquées vues) ; la preuve des « Jalons » relue ; null : pas relues.
  let decisions: number | null = null
  // Les décisions que la tâche a montrées encore nouvelles, elles seules (une décision arrivée depuis n'y compte pas).
  if (st.task.kind === 'decisions') {
    const keys = new Set(st.task.keys)
    await quietly(() => watchDecisions($, got.local))
    decisions = decisionsNow.unread ? null : decisionsNow.items.filter(x => keys.has(decisionKey(x))).length
  }
  const d = st.task.kind === 'jalons' ? await readDelivery($, got.local.root ?? '') : null
  const fresh = { ...got.fresh, decisions, jalons: d && d !== 'unread' && d.id === st.owner ? await jalonsProof($, got.local, d) : null }
  judged(stepVerdict(st.task, fresh, postponedNow()), stepMissing(st.task, fresh, postponedNow()), await $.clock.now())
}

/** La livraison à finir sans ranger à la fin du tour en cours (« ✕ Finir sans ranger » cliqué pendant un tour). */
let finishAfterTurn: string | null = null

/**
 * « ✕ Finir sans ranger » : les étapes qui livrent faites, la livraison se finit sans le rangement, rien de livré ne
 * change (`finishUntidied`). Accepté pendant un tour : le rangement se désarme aussitôt, et la livraison finit à la fin du
 * tour (`at` : l'id de la livraison cliquée, revérifié sous le verrou avec la marque, qu'un geste accepté entre-temps a
 * pu retirer ; la marque tombe à chaque appel, et ne se repose que si un nouveau tour est déjà ouvert).
 */
const finishTidy = ($: any, at: string | null = null): Promise<string> =>
  withDeliveryLock(async () => {
    if (at !== null && finishAfterTurn !== at) return ''
    finishAfterTurn = null
    const seat = await seatForWrite($)
    if (!seat.ok) return '◆ Rien n’est fait : cette discussion ne tient plus le siège du COO, ou le fichier des missions ne se lit pas.'
    const root = seat.local.root ?? ''
    const d = await readDelivery($, root)
    const out = d && d !== 'unread' && (at === null || d.id === at) ? finishUntidied(d, await $.clock.now()) : null
    if (!out) return '◆ Rien à finir : la livraison a changé depuis l’affichage ; relis la carte.'
    chainArmed = null
    // Son rangement se désarme aussitôt : plus rien ne part, même avant la fin du tour.
    if (stepperNow()?.owner === out.id) disarmStepper()
    finishAfterTurn = isTurnOpen ? out.id : null
    if (isTurnOpen) return '◆ Rangement arrêté : la livraison finit à la fin du tour de Claude.'
    if (!(await writeDelivery($, root, out))) return '◆ Rien n’est fait : l’état de la livraison ne s’écrit pas.'
    return '◆ Livraison finie sans ranger : ce qui reste dû revient en tête du relevé.'
  })

const DELIVER_BUSY = '◆ Rien ne part : Claude travaille ; reclique à la fin de son tour.'

/** « ▶ Livrer » : la livraison naît de ce clic seul, sur la carte que la personne a vue, une à la fois, et sa première étape part. */
const requestDelivery = ($: any, key: string): Promise<string | StepSend> =>
  withDeliveryLock(async () => {
    // Le dépôt distant relu d'abord : la lecture peut durer jusqu'à ses délais, et les contrôles qui suivent jugent ce qui est vrai après elle.
    const seen = await askedRemote($)
    const seat = await seatForWrite($)
    if (!seat.ok) return seat.why === 'unread' ? '◆ Rien ne part : le fichier des missions ne se lit pas ; reclique dans un instant.' : '◆ Rien ne part : cette discussion ne tient plus le siège du COO.'
    if (isTurnNear(await $.clock.now())) return DELIVER_BUSY
    const root = seat.local.root ?? ''
    const d = await readDelivery($, root)
    if (d === 'unread') return '◆ Rien ne part : l’état de la livraison ne se lit pas.'
    if (isDeliveryOpen(d)) return '◆ Une livraison est déjà en cours : une seule à la fois.'
    if (coordNow?.state === 'unread') return '◆ Rien ne part : le fichier de coordination ne se lit pas.'
    const ready = deliverables(seat.stored ?? seat.local, d)
    if (ready.length === 0) return '◆ Rien à livrer : aucun rapport validé.'
    // La carte a changé depuis l'affichage (une mission validée de plus, des commits arrivés) : jugé ici, avec l'aperçu de
    // cette carte, avant les lectures qui suivent, pendant lesquelles une veille peut en poser un autre.
    const shownWay = deliveryPreview?.way
    const isCardMoved = deliveryCardKey(ready) !== key
    const now = await $.clock.now()
    const sync = await read($, syncAtom)
    // Sans dépôt distant, ou sans git, rien à pousser ; « pas lu » laisse partir, /project:push s'arrêterait de lui-même.
    // Sans dépôt distant, la case « Livrer sans dépôt distant » cochée, relue ici : la livraison part, marquée, sur une
    // lecture d'`origin` faite à ce clic et réussie ; ratée, rien ne naît de l'ancienne valeur.
    const isNoRemote = hasNoRemote(sync)
    if (isNoRemote) {
      if (remoteState(sync) !== 'none' || (await noRemoteNow($)) !== 'on') return '◆ Rien ne part : ce projet n’a pas de dépôt distant.'
      if (seen !== 'none') return ORIGIN_UNREAD
    }
    // Rien ne part non plus quand le projet ne livre plus comme cet aperçu l'a mesuré (`origin` ajouté ou retiré, la case
    // cochée depuis la dernière veille) : la carte ne dit pas ce qui partirait. La veille suivante la refait.
    if (isCardMoved || (shownWay !== undefined && shownWay !== (isNoRemote ? 'declared' : 'usual'))) return CARD_MOVED
    // La pull request seulement sur GitHub mesuré, hors de la branche par défaut (sur elle, /project:pr refuse).
    const hasPr = sync.checkedAt !== null && sync.isGitHub === true && sync.isOnMain === false
    const fresh = newDelivery(newEntryId(now, Math.random()), ready.map(r => ({ id: r.id, title: r.title, validatedAt: r.reportValidatedAt ?? 0 })), hasPr, now, isNoRemote)
    // Un message a pu entrer pendant les lectures, et son relevé donner une tâche de rangement : la garde se rejuge juste
    // avant l'écriture. Entré après elle, son relevé attend ce verrou (`watchCoordination`) et lit la livraison ouverte.
    if (isTurnNear(await $.clock.now())) return DELIVER_BUSY
    if (!(await writeDelivery($, root, fresh))) return '◆ Rien ne part : l’état de la livraison ne s’écrit pas.'
    chainArmed = fresh.id
    return launchNextStep($)
  })

/**
 * « ↻ Réessayer » (une étape échouée : elle seule), « ▶ Reprendre » (après un rechargement, ou un arrêt sur `origin` d'une
 * livraison sans distant : l'étape suivante), « ↻ Demander l'issue » (une étape lancée sans issue revenue : Claude la
 * vérifie, sans la refaire ni armer la suite).
 */
const deliveryGesture = ($: any, gesture: DeliveryGesture): Promise<string | StepSend> =>
  withDeliveryLock(async () => {
    const seat = await seatForWrite($)
    if (!seat.ok) return '◆ Rien ne part : cette discussion ne tient plus le siège du COO, ou le fichier des missions ne se lit pas.'
    if (isTurnOpen) return DELIVERY_BUSY
    const root = seat.local.root ?? ''
    const d = await readDelivery($, root)
    if (d === 'unread' || !d || !isDeliveryOpen(d)) return '◆ Aucune livraison en cours.'
    const failed = failedStep(d)
    const running = runningStep(d)
    if (gesture === 'check') {
      // Le rangement : le tableau de bord en rend l'issue, jamais Claude.
      if (!running || running.key === TIDY_STEP) return '◆ Rien n’est fait : l’étape a rendu son issue depuis ; relis la carte.'
      // Une vérification seulement : l'enchaînement se désarme, et l'étape suivante attend « ▶ Reprendre ».
      chainArmed = null
      void quietly(() =>
        $.prompt.submit({
          text: checkNote(d, running.key),
        }),
      )
      return `◆ Claude vérifie l’issue de ${DELIVERY_FR[running.key]}.`
    }
    // « ▶ Reprendre à rangement » vaut aussi sur le rangement en cours (interrompu par un rechargement) : son état ne change pas.
    const isTidyRunning = gesture === 'resume' && running?.key === TIDY_STEP && isShipped(d)
    if (gesture === 'retry' ? !failed : failed || (running && !isTidyRunning)) return DELIVERY_MOVED
    // Un geste accepté après la sortie demandée pendant un tour : la personne a changé d'avis, la marque tombe.
    finishAfterTurn = null
    // Sans distant, l'étape que Claude mène ne redevient « à faire » qu'une fois `origin` relu, en partant.
    if (gesture === 'retry' && d.isNoRemote && failed?.key !== TIDY_STEP) {
      chainArmed = d.id
      return launchNextStep($, true)
    }
    const again = gesture === 'retry' ? retryStep(d) : d
    if (!again || (again !== d && !(await writeDelivery($, root, again)))) return '◆ Rien ne part : l’état de la livraison ne s’écrit pas.'
    chainArmed = again.id
    return isTidyRunning ? tidyStep($, root, again) : launchNextStep($)
  })

/** « ✕ Abandonner » une livraison arrêtée : elle se ferme, sans clore aucune mission. */
const dropDelivery = ($: any): Promise<string> =>
  withDeliveryLock(async () => {
    const seat = await seatForWrite($)
    if (!seat.ok) return '◆ Rien n’est fait : cette discussion ne tient plus le siège du COO, ou le fichier des missions ne se lit pas.'
    const root = seat.local.root ?? ''
    const d = await readDelivery($, root)
    const out = d && d !== 'unread' ? abandonDelivery(d, await $.clock.now()) : null
    if (!out || !(await writeDelivery($, root, out))) return '◆ Rien à abandonner.'
    chainArmed = null
    if (!isPushed(out)) return '◆ Livraison abandonnée : les missions restent à livrer.'
    // Le push a réussi : le code est parti, les missions se closent avec ce qui est fait, et ne se relivrent pas.
    const result = deliveredResultOf(out)
    for (const m of out.missions) await requestDeliveredClose($, m.id, result, m.validatedAt)
    const offered = await offerRetros($, out.missions.map(m => m.id))
    return `◆ Livraison arrêtée après le push : les missions sont closes avec ce qui est fait.${offered > 0 ? ` La rétro des missions livrées qui ne sont pas des rétros est proposée sous « Au départ », page « Vue d'ensemble ».` : ''}`
  })

/**
 * Le champ `delivery` de l'outil flow, dans la discussion du COO : l'issue de l'étape lancée. Faite, la suivante
 * part à la fin du tour si la livraison est armée ici ; la dernière faite, chaque mission livrée reçoit sa clôture.
 */
const deliveryCall = ($: any, raw: unknown): Promise<string> =>
  withDeliveryLock(async () => {
    const x = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    const key = x.step
    if (key === TIDY_STEP) return '"delivery" refused: the « rangement » step is run by the dashboard itself, which renders its outcome; never report it.'
    if (typeof key !== 'string' || !(DELIVERY_KEYS as readonly string[]).includes(key) || typeof x.ok !== 'boolean') return '"delivery" refused: it needs "step" (version, push, pr or project) and "ok" (true or false).'
    const seat = await seatForWrite($)
    if (!seat.ok) return '"delivery" refused: this discussion does not hold the COO seat.'
    const root = seat.local.root ?? ''
    const d = await readDelivery($, root)
    if (d === 'unread' || !d) return '"delivery" refused: no delivery is under way.'
    const now = await $.clock.now()
    const out = reportStep(d, key as DeliveryKey, x.ok, typeof x.detail === 'string' ? x.detail : '', now)
    if (!out) return `"delivery" refused: step ${key} is not the one under way${runningStep(d) ? ` (${runningStep(d)!.key})` : ''}.`
    if (!(await writeDelivery($, root, out))) return '"delivery" not recorded: the delivery state could not be written; send it again.'
    // Rendue avant que sa commande se charge (un message passé devant elle) : la commande le dira au lieu de faire refaire l'étape.
    for (const x of noRemoteAwaited) if (x.id === out.id && x.key === key) x.isReported = true
    if (!x.ok) chainArmed = null
    // Sans distant : `origin` relu une fois l'issue notée, telle quelle. Là, ou pas relu, l'étape suivante que Claude mène ne
    // part pas ; le rangement, lui, garde son enchaînement.
    const seen = out.isNoRemote ? await askedRemote($) : 'none'
    const origin = originNote(out, seen === 'none' ? false : seen === 'remote' ? true : null)
    if (!x.ok) return `Delivery stopped at ${DELIVERY_FR[key as DeliveryKey]}: nothing after it runs. Tell the user which step failed and why; the delivery card offers « ↻ Réessayer » (this step only) or « ✕ Abandonner ».${origin}`
    if (!isShipped(out) && origin !== '') {
      chainArmed = null
      await quietly(() => $.ui.invalidate('ui.render'))
      return `Step ${key} recorded as done.${origin}`
    }
    if (!isShipped(out))
      return chainArmed === out.id
        ? `Step ${key} recorded as done; the dashboard runs the next one (${DELIVERY_FR[nextStep(out)!.key]}) at the end of this turn.`
        : `Step ${key} recorded as done; the next one (${DELIVERY_FR[nextStep(out)!.key]}) waits for the user's « ▶ Reprendre » on the delivery card.`
    // Les étapes qui livrent faites : les clôtures et les cartes de rétro partent, sans attendre le rangement qui suit.
    if (isDelivered(out)) chainArmed = null
    // Une livraison gardée d'avant l'étape « rangement » : la ligne « Jalons » se demande ici, comme avant.
    const tidy = isDelivered(out) ? ' Add a « Jalons » line to the roadmap with this result.' : `${chainArmed === out.id ? ' Its last step, « rangement », is run by the dashboard itself from the end of this turn: it sends you its tasks one at a time (boxes, decisions, the « Jalons » line with this result, closes, gleaning of each closed mission), each checked at the end of your turn; do each fully, and never report its outcome.' : ' Its last step, « rangement », waits for the user’s « ▶ Reprendre à rangement » on the delivery card; never report its outcome.'} Until that step is over (done, or the user’s « ✕ Finir sans ranger »), the delivery stays open: « ✓ Archiver » of its missions shows only then.`
    const result = deliveredResultOf(out)
    const notes: string[] = []
    for (const m of out.missions) notes.push(await requestDeliveredClose($, m.id, result, m.validatedAt))
    const offered = await offerRetros($, out.missions.map(m => m.id))
    return `Delivery done (${deliveredText(result)}).${origin} ${notes.join(' ')}${tidy}${offered > 0 ? ` The Coordination view now offers the retro of each delivered mission that is not itself a retro (${offered} card(s) « Rétrospective · … »; a delivered retro gets none, only its « livrée » line and « ✓ Archiver »; recommended or not, launched by the user's click, which also archives the mission it studies, or « ✓ Archiver », which archives the mission without a retro): tell the user, never launch one yourself.` : ''}`
  })

/**
 * La clôture d'une mission livrée, sans archivage (invariant des missions livrées) :
 * ouverte dans une discussion, une entrée « close » avec le résultat, que son mod inscrit puis applique ; active
 * nulle part, le COO la clôt lui-même comme livrée (redevenue active sur le fichier relu : l'entrée).
 * Rien pour une mission archivée ou dont la clôture est déjà faite, ni pour une mission où du travail a été relancé
 * depuis le départ de la livraison (`isReportShipped` : `report`, la date du rapport emporté, va dans l'entrée).
 */
const requestDeliveredClose = async ($: any, id: string, result: DeliveredResult, report: number | undefined): Promise<string> => {
  const seat = await seatForWrite($)
  if (!seat.ok) return `Mission ${neutralQuoted(id)}: not closed (${seat.why === 'unread' ? 'missions file unread: the dashboard retries by itself at its next statements, until it holds' : 'seat lost'}).`
  const run = (seat.stored ?? seat.local).runs.find(r => r.id === id)
  if (!run || run.archivedAt !== undefined || isDeliveryOver(run)) return ''
  // Un travail relancé pendant la livraison (son rapport rouvert ou changé) n'est pas parti : rien ne le clôt.
  if (!isReportShipped(run, report)) return `Mission ${neutralQuoted(run.title)}: not closed, work was relaunched in it since the delivery started: a later delivery takes it.`
  let isFailed = false
  if (!isOpenRun(run)) {
    const out = await closeIdle($, id, result, report)
    if (out === 'stale') return `Mission ${neutralQuoted(run.title)}: not closed, work was relaunched in it since the delivery started: a later delivery takes it.`
    if (out === 'closed' || out === 'already') return `Mission ${neutralQuoted(run.title)} (open nowhere) closed as delivered by the dashboard, not archived.`
    if (out === 'absent') return `Mission ${neutralQuoted(run.title)} is no longer in the missions file: nothing closed.`
    // Ratée (écriture, siège) : l'entrée garde la clôture à faire, que le relevé reprend même une fois une autre
    // livraison partie (le rattrapage ne suit que la dernière).
    isFailed = out !== 'active'
  }
  const now = await $.clock.now()
  const entryId = newEntryId(now, Math.random())
  const written = await writeCoordination($, entries => (isDeliveryWaiting(entries, run) ? null : [...entries, { id: entryId, kind: CLOSE_KIND, run: id, at: now, delivered: result, ...(report !== undefined ? { report } : {}) }]))
  if (written === 'none') return `Mission ${neutralQuoted(run.title)}: its close is already requested; the dashboard applies it, or retries by itself, until it holds.`
  if (isFailed) return `Mission ${neutralQuoted(run.title)} could not be closed just now: the dashboard retries by itself at its next statements, until it holds${written === 'ok' ? ' (its close entry is written)' : ''}.`
  if (written !== 'ok') return `Mission ${neutralQuoted(run.title)}: close not written (${coordWriteWhy(written)}); the dashboard retries by itself at its next statements, until it holds.`
  return `Mission ${neutralQuoted(run.title)}: close requested with the result. ${await wakeManager($, id)}`
}

/** Le dernier refus dit par l'enchaînement : un refus qui dure ne se redit pas à chaque relecture. */
let lastChainToast = ''

/** À la relecture du COO : la livraison armée ici lance son étape suivante, une fois la précédente faite ; chaque départ se dit, un refus une fois. */
const continueDelivery = async ($: any) => {
  if (chainArmed === null) return
  const out = await withDeliveryLock(() => launchNextStep($))
  // Un départ : l'envoi se fait hors du verrou, sans l'attendre, et dit lui-même son issue.
  if (typeof out !== 'string') {
    lastChainToast = `◆ Livraison : ${DELIVERY_FR[out.key]} lancé.`
    sendStep($, out)
    return
  }
  const toast = out
  // Un arrêt de l'enchaînement (désarmé) n'arrive qu'une fois : il se dit même s'il répète le dernier refus.
  if (toast === '' || (chainArmed !== null && !toast.startsWith('◆ Livraison :') && toast === lastChainToast)) return
  lastChainToast = toast
  await quietly(() => $.ui.toast(toast))
}

// ─── Décisions opposées entre missions ────────────────────────────────────
//
// Le COO relève, par le code, les décisions nouvelles de chaque mission non archivée depuis son relevé précédent
// (les séries de son `DECISIONS.md`, ses choix « décidé sans toi ») ; son Claude juge si deux s'opposent et
// l'écrit : une entrée « contradiction », que le mod de la mission qui a décidé en second applique en posant une
// question bloquante sur sa phase en cours, ou une entrée « compatible », une ligne chez le COO. Invariant :
// « Deux décisions opposées de deux missions ne passent jamais sans question à l'utilisateur ; une décision
// n'est marquée "remplacée" que sur sa réponse. »

/** Le dernier relevé : les décisions montrées et les séries lues par mission, que « decisionsSeen » marque vues. */
let decisionsNow: { items: NewDecision[]; more: number; unread: boolean; earlier: CooDecisions['earlier'] } = { items: [], more: 0, unread: false, earlier: [] }

/** Les décisions que le dernier relevé donné à Claude a montrées : « decisionsSeen » ne marque vu que celles-là. */
let decisionsShown: NewDecision[] = []

/** Le `DECISIONS.md` d'une mission née d'une carte : son dossier de lancement. */
const missionDecisionsPath = (run: Run): string | null => {
  const launch = liveLaunchOf(run)
  return launch ? `travail/${launch.folder}/DECISIONS.md` : null
}

/** Le COO relève les décisions nouvelles des missions non archivées : séries jamais vues, choix déclarés plus récents. */
const watchDecisions = async ($: any, board: Board) => {
  const root = (board.root ?? '').replace(/[\\/]+$/, '')
  const seen = await readDecisionsSeen($, root)
  const items: NewDecision[] = []
  const earlier: CooDecisions['earlier'] = []
  for (const run of board.runs) {
    if (run.archivedAt !== undefined || !isSafeId(run.id)) continue
    const file = missionDecisionsPath(run)
    let text = ''
    if (file && isDecisionsPath(file))
      await quietly(async () => {
        const path = root === '' ? file : `${root}/${file}`
        if ((await $.fs.exists(path)) === true) text = String(await $.fs.read(path))
      })
    const found = seriesOf(text)
    const fresh = newDecisionsOf(run, file, found, seen === 'unread' ? undefined : seen[run.id])
    items.push(...fresh)
    // Ce que Claude compare aux nouvelles : le DECISIONS.md de chaque mission et ses choix déjà vus (le relevé ne les redonne pas).
    const all = (Array.isArray(run.decided) ? run.decided : []).filter(d => typeof d?.what === 'string' && !fresh.some(f => f.at === d.at && f.text === d.what))
    const old = all.slice(-EARLIER_MAX)
    const choices = all.length > old.length || old.some(d => d.what.length > EARLIER_TEXT_MAX) ? decidedPath($, run.id) : null
    if ((file && found.length > 0) || old.length > 0) earlier.push({ mission: run.id, title: run.title, ...(file && found.length > 0 ? { file } : {}), decided: old.map(d => clip(d.what, EARLIER_TEXT_MAX)), ...(choices ? { choices } : {}) })
  }
  decisionsNow = { items: items.slice(0, NEW_MAX), more: Math.max(0, items.length - NEW_MAX), unread: seen === 'unread', earlier }
}


/** Les décisions et leurs oppositions vues du COO. */
const cooDecisionsOf = (board: Board, isStatement = false): CooDecisions => {
  const title = (id: string) => board.runs.find(r => r.id === id)?.title ?? id
  const contradictions = coordLive
    .filter((e): e is CoordContradiction => e.kind === 'contradiction')
    .flatMap(e => {
      const run = board.runs.find(r => r.id === e.run)
      // Close ou archivée : la question est passée à l'autre mission (`carryContradictions`), ou ne bloque plus rien.
      if (!run || run.archivedAt !== undefined || run.status === 'done' || isContradictionAnswered(run, e.id)) return []
      const other = board.runs.find(r => r.id === e.other)
      // L'empreinte de la question ouverte : la réponse écrite (`coordinate.answer`) la cite, mission en auto ou non.
      const q = openQuestions(run).find(x => x.id === contradictionQuestionId(e.id))
      return [{ question: contradictionQuestionId(e.id), mission: run.title, missionId: run.id, other: title(e.other), subject: e.subject, isOtherArchived: other?.archivedAt !== undefined, isOpen: q !== undefined, ...(q ? { print: questionPrint(q) } : {}), ...(missionDecisionsPath(run) ? { file: missionDecisionsPath(run)! } : {}), ...(other && missionDecisionsPath(other) ? { otherFile: missionDecisionsPath(other)! } : {}) }]
    })
  const isLive = (id: string) => board.runs.some(r => r.id === id && r.archivedAt === undefined)
  const compatibles = coordLive.filter((e): e is CoordCompatible => e.kind === 'compatible' && isLive(e.run) && isLive(e.other)).map(e => ({ a: title(e.run), b: title(e.other), subject: e.subject }))
  // Donné à Claude : ce relevé devient celui que « decisionsSeen » marquera vu.
  if (isStatement) {
    decisionsShown = decisionsNow.items
    decisionsFailed.clear()
  }
  const shown = decisionsNow.items.map(d => ({ mission: d.mission, title: d.title, ref: d.ref, text: d.text }))
  return { items: shown, more: decisionsNow.more, ...(decisionsNow.unread ? { unread: true } : {}), earlier: decisionsNow.earlier, contradictions, compatibles }
}

/**
 * Le COO : une opposition dont la mission qui portait la question a été close (une livraison ne l'archive plus) ou archivée avant la réponse passe à
 * l'autre mission, encore ouverte : la question y est posée à son tour (une entrée inverse, une fois).
 */
const carryContradictions = async ($: any, board: Board) => {
  for (const e of coordLive) {
    if (e.kind !== 'contradiction') continue
    const run = board.runs.find(r => r.id === e.run)
    const other = board.runs.find(r => r.id === e.other)
    if (!run || (run.archivedAt === undefined && run.status !== 'done') || !other || other.archivedAt !== undefined || other.status === 'done' || isContradictionAnswered(run, e.id)) continue
    if (coordLive.some(x => x.kind === 'contradiction' && x.run === e.other && x.other === e.run && sameSide(x.mine, e.theirs) && sameSide(x.theirs, e.mine))) continue
    const now = await $.clock.now()
    const id = newEntryId(now, Math.random())
    await writeCoordination($, entries =>
      liveEntries(entries, () => false).some(x => x.kind === 'contradiction' && x.run === e.other && x.other === e.run && sameSide(x.mine, e.theirs) && sameSide(x.theirs, e.mine))
        ? null
        : [...entries, { id, kind: 'contradiction', run: e.other, at: now, other: e.run, mine: e.theirs, theirs: e.mine, subject: e.subject }],
    )
  }
}

/**
 * `coordinate.contradiction` : deux décisions opposées (ou un doute) ; la mission qui a décidé en second pose
 * la question. Les deux missions existent, non archivées ; une même opposition ne s'écrit pas deux fois.
 */
const recordContradiction = async ($: any, one: unknown): Promise<string> => {
  const x = one !== null && typeof one === 'object' && !Array.isArray(one) ? (one as Record<string, unknown>) : {}
  const first = opposedSide(x.first)
  const second = opposedSide(x.second)
  if (!first || !second || first.mission === second.mission || !isOneLine(x.subject, 200))
    return 'A "contradiction" was refused: it needs "first" and "second" ({"mission": "<id>", "ref": "<source, one line>", "text": "<the decision word for word, one line>"}, two different missions) and "subject" (one line).'
  const subject = x.subject
  const local: Board | null = await read($, boardAtom)
  const now = await $.clock.now()
  const id = newEntryId(now, Math.random())
  let why: 'unknown' | 'already' | 'closed' | null = null
  let title = ''
  let isSwapped = false
  const written = await writeCoordination($, (entries, stored) => {
    const runs = (stored ?? local)?.runs ?? []
    const a = runs.find(r => r.id === first.mission)
    const b = runs.find(r => r.id === second.mission)
    why = !a || !b ? 'unknown' : null
    if (!a || !b) return null
    // La question va à la mission qui a décidé en second ; close ou archivée, elle va à l'autre, encore en cours :
    // jamais à une mission où elle ne bloque rien. Une décision d'une mission archivée vaut toujours.
    const isWorking = (r: Run) => r.archivedAt === undefined && r.status !== 'done'
    if (!isWorking(a) && !isWorking(b)) {
      why = 'closed'
      return null
    }
    isSwapped = !isWorking(b)
    const [asker, theirs, mine] = isSwapped ? [a, second, first] : [b, first, second]
    title = asker.title
    if (why === null && liveEntries(entries, () => false).some(e => e.kind === 'contradiction' && ((e.run === asker.id && sameSide(e.mine, mine) && sameSide(e.theirs, theirs)) || (e.other === asker.id && sameSide(e.mine, theirs) && sameSide(e.theirs, mine))))) why = 'already'
    return why === null ? [...entries, { id, kind: 'contradiction', run: asker.id, at: now, other: asker.id === b.id ? a.id : b.id, mine: { ref: mine.ref, text: mine.text }, theirs: { ref: theirs.ref, text: theirs.text }, subject }] : null
  })
  if (why === 'unknown') return 'Not recorded: one of the two missions is not in the missions file (check its id in your statement).'
  if (why === 'closed') return `${NOTHING_TO_ASK} both missions are closed or archived; tell the user both decisions word for word, who decides whether one of them reopens.`
  if (why === 'already') return 'Already recorded: its question is posed (or will be, once that mission is open).'
  if (written !== 'ok') return `Not recorded: ${coordWriteWhy(written)}`
  return `Opposition recorded: mission ${neutralQuoted(title)} ${isSwapped ? '(the one that decided second is closed or archived, so this one)' : '(decided second)'} gets the blocking question on its current phase. Show the user both decisions word for word with their source; their answer goes in both DECISIONS.md.`
}

/** `coordinate.compatible` : deux missions qui décident sur un même sujet, compatibles ; une ligne chez le COO. */
const recordCompatible = async ($: any, one: unknown): Promise<string> => {
  const x = one !== null && typeof one === 'object' && !Array.isArray(one) ? (one as Record<string, unknown>) : {}
  const ids = Array.isArray(x.missions) ? x.missions : []
  const a = ids[0]
  const b = ids[1]
  if (ids.length !== 2 || !isSafeId(a) || !isSafeId(b) || a === b || !isOneLine(x.subject, 200)) return 'A "compatible" was refused: it needs "missions" (two different mission ids) and "subject" (one line).'
  const subject = x.subject
  const local: Board | null = await read($, boardAtom)
  const now = await $.clock.now()
  const id = newEntryId(now, Math.random())
  let why: 'unknown' | 'gone' | 'already' | null = null
  const written = await writeCoordination($, (entries, stored) => {
    const runs = (stored ?? local)?.runs ?? []
    why = !runs.some(r => r.id === a) || !runs.some(r => r.id === b) ? 'unknown' : !runs.some(r => r.id === a && r.archivedAt === undefined) || !runs.some(r => r.id === b && r.archivedAt === undefined) ? 'gone' : null
    if (why === null && liveEntries(entries, () => false).some(e => e.kind === 'compatible' && ((e.run === a && e.other === b) || (e.run === b && e.other === a)) && e.subject === subject)) why = 'already'
    return why === null ? [...entries, { id, kind: 'compatible', run: a, at: now, other: b, subject }] : null
  })
  if (why === 'unknown') return 'Not recorded: one of the two missions is not in the missions file (check its id in your statement).'
  if (why === 'gone') return `${NOTHING_TO_ASK} one of the two missions is archived.`
  if (why === 'already') return 'Already noted.'
  if (written !== 'ok') return `Not recorded: ${coordWriteWhy(written)}`
  return 'Noted as compatible: a line in the Coordination view says so.'
}

/** `coordinate.decisionsSeen` : le dernier relevé est jugé ; ses décisions ne reviennent plus. */
const markReviewedDecisions = async ($: any): Promise<string> => {
  const board: Board | null = await read($, boardAtom)
  const root = (board?.root ?? '').replace(/[\\/]+$/, '')
  const seen = await readDecisionsSeen($, root)
  const next = markSeen(seen === 'unread' ? {} : seen, decisionsShown)
  try {
    await $.store.set(decisionsSeenKey(root), next)
  } catch {
    return 'Not recorded: the record of reviewed decisions could not be written; send it again.'
  }
  const count = decisionsShown.length
  decisionsShown = []
  return `Reviewed: ${count} decision(s) marked as seen.`
}

/**
 * Le manager : chaque opposition relevée par le COO dont sa mission a décidé en second devient, une fois, une
 * question bloquante sur sa phase en cours, au texte composé ici (titres et textes neutralisés).
 */
const applyContradictions = async ($: any, runId: string, entries: readonly CoordEntry[], applied: ReadonlySet<string>) => {
  // Une réponse relayée (notée appliquée) dont le retrait a raté : la question encore ouverte, au même texte, se retire ici ;
  // jamais pendant un relais (sa marque posée avant l'envoi se retire si le message n'entre pas).
  for (const e of isApplyingRelay ? [] : entries) {
    if (e.kind !== 'answer' || e.run !== runId || !applied.has(e.id) || !e.question.startsWith(OPPOSITION_PREFIX)) continue
    const run = activeRun(await read($, boardAtom))
    const q = run?.id === runId ? openQuestions(run).find(x => x.id === e.question) : undefined
    if (!q || questionPrint(q) !== e.print) continue
    const now = await $.clock.now()
    if (await commit($, b => withdrawOpposition(b, runId, e.question, now))) await saveNow($)
  }
  for (const e of entries) {
    if (e.kind !== 'contradiction' || e.run !== runId || applied.has(e.id)) continue
    const board: Board | null = await read($, boardAtom)
    const other = board?.runs.find(r => r.id === e.other)
    const text = contradictionQuestion({ mission: e.run, ...e.mine }, { mission: e.other, title: other?.title ?? 'une autre mission', ...e.theirs }, e.subject)
    const now = await $.clock.now()
    const fx = await commit($, b => poseContradiction(b, runId, contradictionQuestionId(e.id), text, now))
    const after = activeRun(await read($, boardAtom))
    const isPosed = after?.id === runId && (openQuestions(after).some(q => q.id === contradictionQuestionId(e.id)) || (after.answered ?? []).some((t: { id?: unknown }) => t?.id === contradictionQuestionId(e.id)))
    // Notée appliquée seulement une fois la question posée (ou déjà posée) : une écriture ratée se réessaie.
    if (fx || isPosed) {
      await noteApplied($, runId, e.id)
      await saveNow($)
    }
  }
}

// ─── Cartes de lancement du COO ───────────────────────────────────────────
//
// Le Claude du COO propose une carte (champ `card`) ; la personne clique ; le mod écrit l'enregistrement
// de lancement dans son stockage (`$.store`, `coo-launch:<id>`) et met dans le prompt du COO le texte qui
// fait lancer la nouvelle discussion ; celle-ci le consomme à son premier appel de l'outil (`launch`).
// Invariant : « Une carte ne lance qu'une mission ; un enregistrement de lancement n'est consommé qu'une
// fois, par une seule discussion, dans les 10 minutes. » (sa garde : `hooks/launch.ts`).

// Les cartes vivent dans la liste des cartes du projet : sa lecture et sa seule écriture sont dans `hooks/cards-store.ts`.

// ─── La rétro d'une mission livrée ────────────────────────────────────────
//
// À la livraison, le mod du COO pose la carte de rétro de chaque mission livrée ; la rétro lancée garde l'id
// de la mission close et lit ses transcripts ; ses pistes se cochent chez le COO, et la sélection va à son mod
// par une entrée « pick », qui met d'abord les non cochées dans « À reprendre » (celles d'une rétro qui relit la
// liste d'attente et qui y sont, « pas encore validée », y restent), puis fait découper les cochées.
// Invariant : « Une piste de la rétro n'est découpée que si l'utilisateur l'a cochée ; une piste non cochée
// part dans À reprendre, jamais nulle part. » Depuis la liste d'attente (R11 de coo-autonome) : ou reste dans
// la liste, « pas encore validée », relue là ; jamais nulle part.

// ─── Les pistes en attente : découpage et carte « Pistes de rétro » ───────
//
// Au clic « ✂ Découper la sélection » de la section « Pistes en attente », le mod du COO pose d'abord la carte
// « Pistes de rétro » (ici, sans rien de plus que ses champs connus, R39), puis passe les pistes cochées encore
// « pas encore validée » (et au texte inchangé) à « validée » avec l'id de la carte, dans l'écriture de la liste,
// sous ses gardes ; une carte qu'aucune piste ne porte, relue, repart aussitôt. La mission lancée par la carte
// relit ses pistes dans la liste. La carte retirée rend ses pistes encore « validée » à « pas encore validée »,
// seulement si aucune mission ni aucun lancement ne la porte, toutes les lectures réussies.
// Invariant de la liste d'attente : « Une écriture d'une rétro ou du COO n'efface ni ne change jamais en silence la piste d'une
// autre ; une piste ne quitte jamais le fichier, et une piste en exécution ne change plus. »

/** Un découpage de pistes en cours : un second clic ne fait rien. */
let isCuttingPistes = false

/** Les pistes de la liste relue à l'instant qui portent la carte `card` encore « validée » ; null quand la liste ne se lit pas. */
const validatedOfCard = async ($: any, root: string, card: string): Promise<Piste[] | null> => {
  const got = await readWaitlist($, root)
  if (got.state === 'unread') return null
  return got.state === 'read' ? pistesOf(got.list).filter(p => p.card === card && p.state === 'validated') : []
}

/**
 * « ✂ Découper la sélection » : les pistes cochées, telles que la vue les montrait (`print`), passent « validée »
 * avec la carte « Pistes de rétro » posée par le mod ; une piste changée d'état ou de texte depuis est refusée, décochée,
 * et le toast le dit. La carte pas écrite dans la liste des cartes : rien n'est découpé. Aucune piste validée sur la
 * liste relue (siège perdu, écriture abandonnée, toutes refusées) : la carte repart (si elle ne le peut pas, le toast
 * dit de la retirer) ; une relecture ratée la garde (l'écriture a peut-être eu lieu) et décoche toute la sélection.
 */
const cutPistes = async ($: any, print: string): Promise<string> => {
  if (isCuttingPistes) return '◆ Découpage en cours : rien de plus.'
  isCuttingPistes = true
  try {
    const seat = await seatForWrite($)
    if (!seat.ok) return '◆ Rien n’est découpé : ce COO ne tient plus le siège, ou le fichier des missions ne se lit pas.'
    const shown = pistesWaitingOf(cooWaitlistOf()?.pistes ?? [], seat.local.runs, await cardsHere($), pistesTicks)
    if (shown.print !== print) return '◆ Rien n’est découpé : les pistes ont changé depuis ton affichage ; relis-les, puis reclique.'
    const picks: PistePick[] = shown.rows.filter(r => r.isTicked).map(r => ({ id: r.id, texts: r.texts }))
    if (picks.length === 0) return '◆ Rien n’est découpé : coche d’abord des pistes « pas encore validée ».'
    const now = await $.clock.now()
    const card = (await newPistesCards($, [newCardId(now)], now))[0]!
    // La carte d'abord : une carte sans piste ne perd rien et repart ; des pistes sans carte resteraient « validée ».
    // Tenue pendant le découpage : ni « Lancer » ni « ✕ Retirer » ne s'y entrelacent.
    launchingNow.add(card.id)
    try {
    // La carte pas écrite (siège, liste illisible ou changée, écriture ratée) : aucune piste ne passe « validée ».
    const posted = await writeCards($, { kind: 'add', cards: [card] })
    if (posted.state !== 'ok') return `◆ Rien n’est découpé : ${cardWriteWhy(posted.state)}.`
    let refused: { id: string; why: string }[] = []
    await applyWaitlist($, (list, at) => {
      const out = validatePistes(list, picks, card.id, at)
      refused = out.refused
      return out.list
    })
    const held = await validatedOfCard($, seat.local.root, card.id)
    // Une piste refusée quitte la sélection : elle ne repart pas au clic suivant avec un texte que tu n'as pas revu.
    for (const r of refused) pistesTicks.delete(r.id)
    // Relue ratée : l'écriture a peut-être eu lieu ; la carte reste (une carte sans piste ne perd rien, des pistes sans carte si).
    if (held === null) {
      for (const p of picks) pistesTicks.delete(p.id)
      return `◆ La liste d’attente ne se relit pas : la carte « ${neutralLine(card.title)} » reste sous « Au départ », page « Vue d'ensemble » ; si aucune piste ne la porte, retire-la.`
    }
    if (held.length === 0) {
      const gone = await writeCards($, { kind: 'remove', which: c => c.id === card.id })
      const accepted = picks.length - refused.length
      const said = `${refused.length > 0 ? ` Refusées : ${refusedText(refused)}.` : ''}${accepted > 0 ? ' La liste n’a pas pu s’écrire (siège, lecture ou écriture) ; reclique dans un instant.' : ''}`
      // La carte n'a pas pu repartir : elle reste, sans piste (elle ne se lance pas), et se retire d'un clic.
      const stays = gone.state === 'ok' || gone.state === 'none' ? '' : ` La carte « ${neutralLine(card.title)} » reste sous « Au départ », page « Vue d'ensemble » (${cardWriteWhy(gone.state)}) : aucune piste ne la porte, retire-la.`
      return '◆ Rien n’est découpé.' + said + stays
    }
    for (const p of held) pistesTicks.delete(p.id)
    const shownRefused = refused.filter(r => !held.some(p => p.id === r.id))
    return `✂ ${held.length} piste(s) validée(s), portée(s) par la carte « ${neutralLine(card.title)} » sous « Au départ », page « Vue d'ensemble » : lance-la d’un clic.${shownRefused.length > 0 ? ` Retirées de la sélection : ${refusedText(shownRefused)}.` : ''}`
    } finally {
      launchingNow.delete(card.id)
    }
  } finally {
    isCuttingPistes = false
  }
}

/**
 * « ✕ Retirer » sur une carte « Pistes de rétro » prête : ses pistes encore « validée » redeviennent « pas encore
 * validée », puis la carte part. Seulement si, relus à l'instant, aucune mission (fichier des missions compris,
 * archivées comprises) ne porte la carte ou son dossier et aucun lancement gardé encore valable (pas périmé) ne la
 * nomme, toutes les lectures réussies ; sinon rien ne change. La carte qui ne part pas ensuite (liste des cartes pas
 * écrite) reste prête, sans piste : elle ne se lance pas, et le clic suivant la retire. Appelée seulement par `cooDo`,
 * qui vérifie que Claude est au repos, puis le siège du COO.
 */
const removePistesCard = async ($: any, id: string): Promise<string> => {
  if (launchingNow.has(id)) return '◆ Rien n’est retiré : la carte est en train de partir ; relis-la.'
  launchingNow.add(id)
  try {
    const seat = await seatForWrite($)
    if (!seat.ok) return '◆ Rien n’est retiré : ce COO ne tient plus le siège, ou le fichier des missions ne se lit pas.'
    const now = await $.clock.now()
    const runs = [...seat.local.runs, ...(seat.stored?.runs ?? [])]
    const card = (await cardsHere($)).find(c => c.id === id)
    if (!card || !isPistesCard(card) || cardStateOf(card, runs, now).kind !== 'ready' || runOfCard(runs, card.id, card.folder)) return '◆ Rien n’est retiré : la carte est lancée ou en lancement ; relis-la.'
    const live = await launchRecords($)
    if (live.unread > 0) return '◆ Rien n’est retiré : un lancement gardé ne se lit pas ; réessaie.'
    if (isCardInLaunch(live.records, id, card.folder, now)) return '◆ Rien n’est retiré : un lancement de cette carte est en cours.'
    await applyWaitlist($, (list, at) => releaseCardPistes(list, id, at).list)
    const left = await validatedOfCard($, seat.local.root, id)
    if (left === null || left.length > 0) return '◆ Rien n’est retiré : ses pistes n’ont pas pu redevenir « pas encore validée » (liste illisible ou pas écrite) ; reclique dans un instant.'
    // Les pistes rendues d'abord ; la carte qui ne part pas reste prête, sans piste (elle ne se lance pas), et se retire au clic suivant.
    const out = await writeCards($, { kind: 'remove', which: c => c.id === id })
    if (out.state !== 'ok' && out.state !== 'none') return `◆ Ses pistes sont de nouveau « pas encore validée », mais la carte « ${neutralLine(card.title)} » reste (${cardWriteWhy(out.state)}) : reclique « ✕ Retirer ».`
    return `◆ Carte « ${neutralLine(card.title)} » retirée : ses pistes encore « validée » sont de nouveau « pas encore validée », à cocher.`
  } finally {
    launchingNow.delete(id)
  }
}

/** Ce que le relevé laisse et pourquoi, recalculé à chaque passage du siège qui relit tout. */
let pistesLeftNow: string[] = []
let isFinishingPistes = false
/** Les lignes que le stockage n'a pas pu garder (lecture ou écriture ratée) : gardées ici jusqu'au relevé. */
let pistesFinishedMem: string[] = []
/** Les lignes gardées pour le relevé, les plus anciennes d'abord (20 par relevé, les autres au suivant). */
const peekFinishedLines = (root: string, $: any): Promise<string[]> => onFinishedLines(async () => [...((await finishedLinesNow($, root)) ?? []), ...pistesFinishedMem].slice(0, 20))
/** Retire les lignes dites (celles-là seulement : une ligne ajoutée entre-temps reste pour le relevé suivant). */
const dropFinishedLines = (root: string, $: any, said: readonly string[]): Promise<unknown> =>
  said.length === 0
    ? Promise.resolve()
    : onFinishedLines(async () => {
        pistesFinishedMem = pistesFinishedMem.filter(l => !said.includes(l))
        const kept = await finishedLinesNow($, root)
        if (kept !== null) await quietly(() => $.store.set(pistesFinishedKey(root), kept.filter(l => !said.includes(l))))
      })
/** Ajoute des lignes ; une lecture ou une écriture ratée les garde en mémoire, jamais par-dessus les lignes d'avant. */
const addFinishedLines = (root: string, $: any, lines: readonly string[]): Promise<unknown> =>
  onFinishedLines(async () => {
    const kept = await finishedLinesNow($, root)
    let isSaved = false
    if (kept !== null)
      await quietly(async () => {
        await $.store.set(pistesFinishedKey(root), [...kept, ...lines].slice(-200))
        isSaved = true
      })
    if (!isSaved) pistesFinishedMem = [...pistesFinishedMem, ...lines]
  })

/**
 * Au relevé du siège (tick), les pistes des missions « Pistes de rétro » finies (`hooks/pistes-fin.ts`) : les
 * missions candidates (`pistesFinishCandidates`), leur fin lue d'abord sans les traces (seule une mission finie ou
 * absente des deux copies demande les autres lectures), puis les traces, les lancements gardés et les fichiers de
 * tickets de chaque mission finie, lus en dernier ; le plan (`planPistesFinish`) ; la carte de chaque plan posée
 * d'abord sous « Au départ » ; puis, dans la même écriture que les boîtes, appliquées d'abord, les plans revérifiés
 * (`applyPistesFinish`, et `finishPlanHolds` sur le fichier relu juste avant l'écriture). Le relevé dit une fois ce qui a
 * changé, et à chaque relevé ce qui reste et pourquoi. Une carte posée qu'aucune piste ne porte après l'écriture repart ;
 * son retrait pas écrit, ou la liste d'attente pas relue, elle reste, et le relevé dit de la retirer.
 * De même, une nouvelle carte pour des pistes « validée » dont la carte a disparu (`orphanCardPlans`).
 */
const finishPistesMissions = async ($: any): Promise<void> => {
  if (isFinishingPistes) return
  const now0 = waitlistNow
  const before = now0?.state === 'read' && now0.list ? now0.list : undefined
  // Une liste qui ne se lit pas, ou le siège perdu : ce qui restait ne se dit plus (il se redira au relevé qui relit tout).
  if (!before || !now0) return void (pistesLeftNow = [])
  isFinishingPistes = true
  try {
    const pistes = pistesOf(before)
    const seat = await seatForWrite($)
    // L'ancien état des cartes pas encore copié : aucune carte posée, ni de plan, ni de remplacement (D2).
    if (!seat.ok || !(await isOldCopied($))) return void (pistesLeftNow = [])
    const root = seat.local.root
    const copies = [seat.local.runs, seat.stored?.runs ?? []]
    const runs = copies.flat()
    const candidates = pistesFinishCandidates(pistes, runs)
    const isWhole = now0.isWhole === true && now0.pendingBy !== undefined
    // La liste des cartes ne se lit pas : une carte dite disparue y est peut-être ; aucune carte posée, aucune piste déplacée.
    const cardsRead = await readCardsAt($, root)
    if (cardsRead.state === 'unread') return void (pistesLeftNow = [])
    const orphanCtx = { pistes, cards: orphanCardsOf(cardsRead), runs, where: waitlistWhereNow?.where, isWhole, isSeatOld: (await $.clock.now()) - (mergeSeat(seat.local.coo, seat.stored?.coo)?.at ?? Infinity) > LAUNCH_TTL_MS + LAUNCH_GRACE_MS + CLOCK_SKEW_MS }
    const due = orphanCardPlans({ ...orphanCtx, isTaken: card => backCardTaken(runs, [], card, 0) })
    if (due.plans.length + due.left.length === 0 && !candidates.some(id => ['finished', 'unknown'].includes(pistesMissionEnd(id, copies, new Set())))) {
      pistesLeftNow = []
      return
    }
    const erased = await erasedRunsOf($, [seat.local, seat.stored])
    const live = await launchRecords($)
    if (live.unread > 0) {
      pistesLeftNow = ['A kept launch could not be read: the dashboard finished no « Pistes de rétro » mission and gave no piste a new card this time (it retries at each reading). Tell the user if it lasts.']
      return
    }
    const now = await $.clock.now()
    // Les fichiers de tickets en dernier, juste avant l'écriture.
    const lots = new Map<string, { links: TicketLink[]; isComplete: boolean } | null>()
    for (const id of candidates) {
      if (pistesMissionEnd(id, copies, erased) !== 'finished') continue
      const launch = liveLaunchOf(runs.find(r => r.id === id)!)
      if (launch) lots.set(id, await readLotLinks($, root, launch.folder))
    }
    const isTaken = (card: string) => backCardTaken(runs, live.records, card, now) || launchingNow.has(card)
    const { plans, left } = planPistesFinish({ pistes, copies, erased, candidates, lots, pendingBy: now0.pendingBy ?? [], isWhole, isTaken })
    const orphans = orphanCardPlans({ ...orphanCtx, erased, pending: now0.pendingPistes ?? [], isTaken })
    pistesLeftNow = [...left, ...orphans.left]
    if (plans.length + orphans.plans.length === 0) return
    // Les cartes d'abord : une carte sans piste ne perd rien et repart ; des pistes sans carte resteraient sans sortie.
    const relisted = await readCardsAt($, root)
    if (relisted.state === 'unread') return
    const have = new Set(relisted.cards.map(c => c.id))
    const all = [...plans.filter(p => !p.isCardless), ...orphans.plans].map(p => p.card)
    const posted = all.filter(c => !have.has(c))
    const holds = all.filter(c => !launchingNow.has(c))
    for (const c of holds) launchingNow.add(c)
    try {
      // Les cartes pas écrites : aucune piste ne passe sur elles (le relevé suivant réessaie).
      if (posted.length > 0) {
        const out = await writeCards($, { kind: 'add', cards: await newPistesCards($, posted, now) })
        if (out.state !== 'ok' || posted.some(id => !out.changed.includes(id))) return
      }
      let results = new Map<string, PistesFinishResult>()
      let moved = new Map<string, string[]>()
      let oLeft: string[] = []
      await applyWaitlist($, (list, at, ctx) => {
        const out = applyPistesFinish(list, plans, at, ctx)
        // Revérifié sur les missions relues par l'écriture ; les cartes tenues ici par ce relevé ne comptent pas comme prises.
        const o = applyOrphanCards(out.list, orphans.plans, at, { ...orphanCtx, ...ctx, isTaken: c => backCardTaken(ctx.copies.flat(), live.records, c, now) || (launchingNow.has(c) && !holds.includes(c)) })
        results = out.results
        moved = o.moved
        oLeft = o.left
        return { list: o.list, viaTicket: out.viaTicket, still: copies2 => plans.every(p => !out.results.has(p.mission) || finishPlanHolds(p, copies2, erased)) && orphans.plans.every(p => !o.moved.has(p.card) || orphanCardHolds(p, copies2)) }
      })
      // L'effet se prouve en relisant la liste écrite.
      const after = waitlistNow?.state === 'read' && waitlistNow.list ? pistesOf(waitlistNow.list) : null
      const lines = [...finishedLinesOf(plans, results, after), ...orphanLinesOf(orphans.plans, moved, after)]
      pistesLeftNow = [...pistesLeftNow, ...oLeft]
      if (lines.length > 0) await addFinishedLines(root, $, lines)
      // Une carte posée ici qu'aucune piste ne porte (écriture abandonnée, rien à rendre) repart. Son retrait pas écrit
      // (déjà partie : rien), ou la liste d'attente pas relue : elle reste, et le relevé dit de la retirer si aucune piste
      // ne la porte (le relevé suivant ne la revoit pas : elle est dans la liste).
      const stuck: string[] = []
      for (const card of posted) {
        const kept = await validatedOfCard($, root, card)
        if (kept !== null && kept.length > 0) continue
        const out = kept === null ? null : await writeCards($, { kind: 'remove', which: c => c.id === card })
        if (out?.state !== 'ok' && out?.state !== 'none') stuck.push(card)
      }
      if (stuck.length > 0) await addFinishedLines(root, $, [`Launch cards « Pistes de rétro » ${stuck.map(c => `« ${c} »`).join(', ')}, posted by this statement, may carry no piste and could not be removed: tell the user in one line to remove each that carries no piste with « ✕ Retirer » (« Au départ », page « Vue d'ensemble »).`])
      $.ui.invalidate('ui.render')
    } finally {
      for (const c of holds) launchingNow.delete(c)
    }
  } finally {
    isFinishingPistes = false
  }
}

/** Le brief de la mission lancée par une carte « Pistes de rétro », d'après la liste relue à l'instant (`pistesBriefText`). */
const pistesBrief = async ($: any, root: string, card: string, isAuto = false): Promise<string> => pistesBriefText(await readWaitlist($, root), card, await retroSkillPath($), isAuto)

/**
 * « ✓ Archiver » et « ✓ Tout archiver (n) » : par le mod du COO, sur le fichier des missions relu à l'instant et
 * fusionné, le siège relu juste avant (comme `closeIdle`) ; seulement si la liste des missions qui attendent
 * « ✓ Archiver » (livrées, ou closes sans livraison avec leur carte de rétro prête ici et que ni une clôture demandée
 * ni la livraison ne visent, `archiveHeldOf`) est encore celle de l'affichage (`print`) et que chaque id montré en
 * fait partie (`archiveAwaiting`) :
 * une mission archivée, reprise, redevenue active ou ajoutée depuis n'archive rien (invariant des missions livrées :
 * aucune mission n'est archivée sans le choix de la personne). Puis les cartes de rétro encore prêtes des missions
 * archivées quittent la vue. Chaque mission archivée porte la marque « clic » (l'accord de la personne pour fermer
 * sa discussion). Rend les missions archivées (vide sinon), le toast et la procédure de fermeture de leurs discussions
 * remise au Claude du COO (`ask`, `missionSessionsArchiveText` ; null quand aucune ne se nomme), formée sur le fichier relu,
 * pour les discussions de ces missions que la liste des discussions à fermer rend (`discussionsToCloseBoth`).
 */
const archiveShown = async ($: any, ids: readonly string[], print: string): Promise<ArchiveOut> => {
  if (!(await pull($))) return { archived: [], toast: '◆ Rien n’est archivé : le fichier des missions ne se lit pas ; reclique dans un instant.' }
  const seat = await seatForWrite($)
  if (!seat.ok) return seat.why === 'unread' ? { archived: [], toast: '◆ Rien n’est archivé : le fichier des missions ne se lit pas ; reclique dans un instant.' } : { archived: [], toast: '◆ Rien n’est archivé : cette discussion ne tient plus le siège du COO.' }
  const now = await $.clock.now()
  // Ce que seul le COO sait d'une mission close sans livraison, relu à l'instant comme pour l'affichage : sa carte de
  // rétro prête ici (l'état de la carte jugé sur le fichier fusionné), et la clôture ou la livraison qui la visent.
  const cards = await cardsHere($)
  const pulled: Board | null = await read($, boardAtom)
  // Sans board relu (`pulled` null) : dans le doute, toutes les missions retenues.
  const heldIds = pulled ? await archiveHeldOf($, pulled, true) : null
  const openIds = pulled ? await archiveOpenOf($, pulled) : null
  let archived: Run[] = []
  const fx = await commit($, b => {
    const scope = { carded: readyRetroOf(cards.map(c => ({ ...(c.of !== undefined ? { of: c.of } : {}), state: cardStateOf(c, b.runs, now) }))), held: heldIds ?? new Set(b.runs.map(r => r.id)), open: openIds ?? new Set(b.runs.map(r => r.id)), shown: b.activeId }
    const out = archiveAwaiting(b, ids, print, now, undefined, 'clic', scope)
    archived = out ? out.board.runs.filter(r => ids.includes(r.id)) : []
    return out
  })
  if (fx === null || archived.length === 0) return { archived: [], toast: ARCHIVE_LIST_CHANGED }
  // Pas sûr d'être écrit (écriture ratée, ou fichier illisible) : la sauvegarde suivante réessaie ; rien ne se fonde dessus
  // (ni carte retirée, ni discussion à archiver) tant que le fichier relu ne le porte pas. Sinon, relu du fichier commun
  // après la sauvegarde (jamais la seule copie d'ici) : seules les missions qui y sont bien archivées comptent ; une autre
  // discussion qui en a repris une entre-temps garde sa copie, plus récente. Relu introuvable ou illisible : rien ne se
  // fonde sur la copie d'ici, comme pour une sauvegarde pas sûre.
  const reread = (await saveNow($)) ? await readStored($, seat.local.root ?? '') : null
  if (reread === null || reread.isUnread || reread.board === null) {
    // Les discussions que la liste des discussions à fermer rend pour ces missions, d'après la copie d'ici : le toast dit
    // que le COO fermera celles-là à son prochain tour (la section du relevé, calculée sur la copie d'ici, les porte ; le
    // contrôle ne les rend qu'une fois l'archivage écrit dans le fichier commun).
    const local: Board | null = await read($, boardAtom)
    const unasked = local ? ((await toCloseFrom($, seat.local.root, local.runs, null, new Set(ids))) ?? []).length : 0
    return { archived: [], unasked, toast: `◆ L’archivage n’est peut-être pas encore écrit dans le fichier des missions : le tableau de bord réessaie à sa prochaine sauvegarde ; regarde la vue de nouveau dans un instant.${unaskedText(unasked)}` }
  }
  const board: Board = reread.board
  const held = (board?.runs ?? []).filter(r => ids.includes(r.id) && r.archivedAt !== undefined)
  const missed = (board?.runs ?? []).filter(r => ids.includes(r.id) && r.archivedAt === undefined)
  if (held.length === 0) return { archived: [], toast: ARCHIVE_LIST_CHANGED }
  const gone = new Set(held.map(r => r.id))
  await quietly(() => writeCards($, { kind: 'remove', which: s => s.of !== undefined && gone.has(s.of) && cardStateOf(s, board.runs, now).kind === 'ready' }))
  $.ui.invalidate('ui.render')
  const named = (runs: Run[]) => runs.map(r => `« ${neutralLine(clip(r.title, 60))} »`).join(', ')
  // Les discussions de ces missions que la liste des discussions à fermer rend (les deux copies du fichier des missions,
  // le fichier de coordination relu : illisible, rien n'est demandé ici, le relevé suivant la reprend).
  const local: Board | null = await read($, boardAtom)
  const list = local ? ((await toCloseFrom($, seat.local.root, local.runs, board.runs, gone, false, await appOfNow($))) ?? []) : []
  const sessions = list.flatMap(d => d.runs.map(r => ({ title: neutralQuoted(r.title), id: d.session, ...(r.by === 'retro' ? { byRetro: true } : {}), ...(r.app !== undefined ? { app: r.app } : {}), ...(isTitleSearchable(r, neutralQuoted(r.title)) ? { byTitle: true } : {}), ...(r.n !== undefined ? { n: r.n } : {}) })))
  return {
    archived: held,
    toast: `▣ Archivée${held.length > 1 ? 's' : ''} : ${named(held)}.${missed.length > 0 ? ` Pas archivée${missed.length > 1 ? 's' : ''} (reprise${missed.length > 1 ? 's' : ''} ailleurs entre-temps) : ${named(missed)}.` : ''}`,
    ask: missionSessionsArchiveText(sessions, closingRepo(board.root)),
    unasked: list.length,
  }
}

/**
 * « ✕ Retirer » : la carte de rétro encore prête d'une mission qui n'attend pas « ✓ Archiver » et n'a plus droit à sa carte (`isRetroCardRemovable`)
 * quitte la vue, sans rien écrire sur la mission ; rien quand la carte n'est plus prête, que sa mission attend
 * « ✓ Archiver » sur le board d'ici (le bouton qui archive la mission et retire la carte) ou qu'elle a encore droit à
 * sa carte (retirée, elle reviendrait au relevé suivant) ; rien non plus quand la liste des cartes ne s'écrit pas (le
 * siège repris ailleurs depuis le dessin, la liste changée ou pas écrite), et le toast dit pourquoi. Appelée seulement
 * par `cooDo`, qui vérifie que Claude est au repos, puis le siège du COO.
 */
const removeRetroCard = async ($: any, id: string): Promise<string> => {
  const board: Board | null = await read($, boardAtom)
  const now = await $.clock.now()
  const card = (await cardsHere($)).find(c => c.id === id)
  if (!card || !board || !isRetroCardRemovable(card.of, board.runs) || cardStateOf(card, board.runs, now).kind !== 'ready') return '◆ Rien n’est retiré : relis la carte.'
  // Le siège relu juste avant l'écriture : repris ailleurs depuis le dessin, rien n'est écrit, et le message le dit.
  const out = await writeCards($, { kind: 'remove', which: s => s.id === id && cardStateOf(s, board.runs, now).kind === 'ready' })
  if (out.state === 'ok') return `◆ Carte retirée : « ${neutralLine(clip(card.title, 60))} ».`
  return out.state === 'none' ? '◆ Rien n’est retiré : relis la carte.' : `◆ Rien n’est retiré : ${cardWriteWhy(out.state)}.`
}

/**
 * « ✕ Retirer » d'une carte de lancement ordinaire (ni de rétro, ni « Pistes de rétro ») : relue au clic, elle quitte la vue
 * seulement si elle est encore prête, ordinaire et dans la version que le clic montrait (`shownAt`, sa date : une carte
 * reproposée par le Claude du COO garde son id), qu'aucun clic de lancement ni autre retrait ne la tient à l'instant
 * (`launchingNow`, `removingNow` : ce dernier, pris pendant le retrait, fait refuser un clic de lancement avec son propre
 * message) et qu'aucun lancement gardé encore valable ne la nomme, les lancements relus (un lancement gardé illisible :
 * rien) ; sinon rien. Rien n'est écrit sur la feuille de route : l'idée que portait la carte garde son statut.
 * Appelée seulement par `cooDo`, qui vérifie que Claude est au repos, puis le siège du COO.
 */
const removeLaunchCard = async ($: any, id: string, shownAt: number | undefined): Promise<string> => {
  const late = '◆ Rien n’est retiré : relis la carte.'
  if (shownAt === undefined || launchingNow.has(id) || removingNow.has(id)) return late
  removingNow.add(id)
  try {
    const board: Board | null = await read($, boardAtom)
    const now = await $.clock.now()
    const card = (await cardsHere($)).find(c => c.id === id)
    if (!card || !board || !isOrdinaryCard(card) || card.at !== shownAt || cardStateOf(card, board.runs, now).kind !== 'ready') return late
    const live = await launchRecords($)
    // Seulement les lancements de ce projet : un dossier du même nom ailleurs ne retient pas la carte (comme `launchCard`).
    if (live.unread > 0 || isCardInLaunch(live.records.filter(r => r.root === normRoot(board.root)), id, card.folder, now)) return late
    // Calculé sur la liste relue à l'écriture : ce qui a changé dit si la carte est partie.
    const out = await writeCards($, { kind: 'remove', which: s => s.id === id && s.at === shownAt && isOrdinaryCard(s) && cardStateOf(s, board.runs, now).kind === 'ready' })
    if (out.state === 'ok') return `◆ Carte retirée : « ${neutralLine(clip(card.title, 60))} ».`
    return out.state === 'none' ? late : `◆ Rien n’est retiré : ${cardWriteWhy(out.state)}.`
  } finally {
    removingNow.delete(id)
  }
}

/** La liste d'attente (ses marques) et toutes les boîtes de pistes du projet, relues à l'instant ; null quand la liste ne se relit pas. */
const retroMarksOf = async ($: any, root: string): Promise<{ all: { isWhole: boolean; ops: { raw: unknown; session: string }[] }; applied: ReadonlySet<string> } | null> => {
  const list = await readWaitlist($, root)
  if (list.state === 'unread') return null
  return { all: await readAllPisteBoxes($, root), applied: new Set(list.state === 'read' ? list.list.applied : []) }
}

/**
 * À chaque relevé du siège, après l'application des boîtes à la liste d'attente : chaque rétro lancée par sa carte,
 * close et pas archivée, dont toutes les opérations sont écrites dans la liste (`retroBoxesOf`), et toutes ses pistes pour
 * mathis-plugins dans leur fichier (`retroPluginState`, relu au premier tri puis juste avant d'écrire), s'archive avec la
 * mission qu'elle étudie (`archiveRetroEnd`, marque « retro »), sans clic, par les gardes du chemin de « ✓ Archiver » :
 * liste d'attente et boîtes relues juste avant, fichier des missions relu et fusionné, siège revérifié, la rétro toujours
 * close à la date du relevé (reprise puis reclose entre-temps, elle a pu déposer une piste que ces boîtes n'ont pas vue),
 * fichier de coordination relu à l'instant, conditions rejugées sur le fichier fusionné, sauvegarde. Seule une
 * sauvegarde réussie note la rétro pour la fermeture de sa discussion (`armRetroCloses`) ; rien d'autre (ni toast, ni
 * carte) : pas de relecture après la sauvegarde, et une écriture pas sûre se refait à la sauvegarde suivante (l'archivage
 * reste dans la copie d'ici, sans note : la tête du relevé porte la fermeture). Une liste ou une boîte
 * illisible : rien, le relevé suivant réessaie. Une `/retro` tapée à la main (sans lancement) n'est pas concernée.
 */
const finishRetros = async ($: any, board: Board): Promise<void> => {
  await armRetroCloses($)
  const candidates = board.runs.filter(r => r.status === 'done' && r.archivedAt === undefined && retroOf(r) !== null)
  if (candidates.length === 0) return
  // La liste telle que le relevé vient de l'appliquer : illisible, privée de pistes déjà vues, ou les pistes vues
  // illisibles, c'est un doute (son écrivain la refuse aussi) ; puis relue pour ses marques.
  if (waitlistNow === null || waitlistNow.state === 'unread' || waitlistNow.state === 'missing' || waitlistNow.seenUnread) return
  const seen = await retroMarksOf($, board.root)
  if (!seen) return
  // Jugé d'abord sur le fichier du relevé, sans rien tirer : une rétro qui ne peut pas finir ne coûte rien de plus, et
  // les retenues ne se lisent qu'une fois par relevé, seulement pour une rétro dont toutes les pistes sont écrites (celles
  // de la liste d'attente, et ses pistes pour mathis-plugins dans leur fichier : un doute, c'est attendre).
  const ready: Run[] = []
  for (const r of candidates) if (retroBoxesOf(seen.all, r, seen.applied) === 'none' && (await retroPluginState($, board.root, r.id)) === 'none') ready.push(r)
  if (ready.length === 0) return
  const heldSeen = await archiveHeldOf($, board)
  for (const retro of ready) {
    if (!retroEndOf(board, retro.id, 'none', heldSeen)) continue
    // Ce qui a décidé, relu juste avant de tirer le fichier des missions : marques et boîtes.
    const fresh = await retroMarksOf($, board.root)
    if (!fresh) return
    const boxes = retroBoxesOf(fresh.all, retro, fresh.applied)
    if ((await retroPluginState($, board.root, retro.id)) !== 'none') continue
    if (!(await pull($))) return
    const seat = await seatForWrite($)
    if (!seat.ok) return
    const pulled: Board | null = await read($, boardAtom)
    if (!pulled) return
    // Reprise puis reclose depuis le relevé (sa date de fin a changé), la rétro a pu déposer une piste que ces boîtes
    // n'ont pas vue : rien, le relevé suivant la rejuge.
    if (pulled.runs.find(r => r.id === retro.id)?.finishedAt !== retro.finishedAt) continue
    // Le fichier de coordination relu à l'instant, comme au clic.
    const held = await archiveHeldOf($, pulled, true)
    const now = await $.clock.now()
    const fx = await commit($, b => archiveRetroEnd(b, retro.id, boxes, held, now))
    if (fx === null) continue
    // Pas sûr d'être écrit : l'archivage reste dans la copie d'ici, et la sauvegarde suivante l'écrit.
    if (!(await saveNow($))) return
    retroCloses.set(retro.id, retro.finishedAt ?? now)
  }
}

/**
 * La fermeture des discussions à la fin d'une rétro (choix de Mathis du 24/11/2026) : `RETRO_CLOSE_DELAY_MS`
 * après sa fin, au repos, siège relu, le pas à pas des fermetures s'arme comme au clic « ✓ Archiver », sans remplacer un
 * pas à pas armé, qui fait attendre la note ; la tâche part par l'envoi du tick. Un armement par rétro.
 */
const armRetroCloses = async ($: any): Promise<void> => {
  const now = await $.clock.now()
  const due = retroClosesDue(retroCloses, now)
  if (due.length === 0 || isBusyAt(now)) return
  const seat = await seatForWrite($)
  if (!seat.ok) return
  // Un pas à pas arrêté rend d'abord son issue (`stepNow`, plus loin dans le relevé), un pas à pas armé finit le sien :
  // la note attend qu'il soit désarmé ; jugé sous le verrou, sans attente avant l'armement.
  const isArmed = await withDeliveryLock(async () => stepperNow()?.phase !== 'stopped' && armStepper('archive', 'archive', seatKeyOf(seat)))
  if (isArmed) for (const id of due) retroCloses.delete(id)
}

/** Le clic « ✓ Archiver » ou « ✓ Tout archiver (n) » de la vue Coordination. */
const archiveDelivered = async ($: any, ids: readonly string[], print: string): Promise<string> => {
  // Le clic de la personne : la marque « clic » part avec la date (son accord pour fermer la discussion de la mission).
  const out = await archiveShown($, ids, print)
  // Le pas à pas des fermetures, aussitôt (`cooDo` a vérifié que Claude est au repos) : un seul à la fois, et sa tâche
  // envoyée est vérifiée à la fin du tour. Refusée à l'envoi, elle est réessayée au repos ; le toast le dit, sans « reclique ».
  const seat = out.ask ? await seatForWrite($) : null
  // Armé sous le verrou du pas : un pas en cours (qui désarme un pas à pas arrêté) ne retire jamais celui du clic.
  const arm = (): Promise<boolean> => withDeliveryLock(async () => seat?.ok === true && armStepper('archive', 'archive', seatKeyOf(seat)))
  let isArmed = await arm()
  let sent = seat?.ok ? await stepNow($) : 'none'
  // Refusé par un rangement de livraison arrêté, dont ce pas vient de rendre l'issue : le clic s'arme alors à sa place.
  if (seat?.ok && !isArmed && stepperNow() === null && (isArmed = await arm())) sent = await stepNow($)
  // Le toast ne parle que de la demande du clic, jamais d'une tâche du rangement d'une livraison.
  if (isArmed && sent === 'refused') await quietly(() => $.ui.toast(`◆ La demande de fermer ${(out.unasked ?? 0) > 1 ? 'leurs discussions' : 'sa discussion'} n’est pas partie.${unaskedText(out.unasked ?? 0)}`))
  return out.toast
}

/** Les pistes des rétros lancées par le COO, à cocher chez lui : celles encore à faire, celles prises ailleurs, ce qui est coché. */
const cooRetroPicksOf = (board: Board): CooRetroPicks[] =>
  board.runs.flatMap(r => {
    if (!retroOf(r) || r.archivedAt !== undefined || r.status === 'done' || currentPhase(r).skill !== 'retro') return []
    const phase = currentPhase(r)
    const taken = takenFor(coordLive, r.id, retroItems(r))
    // Les pistes d'une sélection déjà envoyée (encore valable) ne se recochent pas : cochées ou non, elles sont tranchées.
    const sent = new Set(coordLive.flatMap(e => (e.kind === 'pick' && e.run === r.id && holdsPick(e, phase.items) ? [...e.picked, ...e.left] : [])))
    // Une rétro qui relit la liste d'attente : ses pistes relues dans la liste se cochent dans « Pistes en attente » ;
    // seules celles qui n'y sont pas (jamais déposées, ajout refusé ou pas encore appliqué, liste illisible) gardent sa section.
    const listed = isWaitlistRetro(r) ? new Set((cooWaitlistOf()?.pistes ?? []).filter(p => p.retro === r.id).map(p => p.id)) : new Set<string>()
    const items = phase.items.filter(i => i.status === 'todo' && !taken.has(i.id) && !sent.has(i.id) && !listed.has(`${r.id}/${i.id}`))
    const isSent = items.length === 0 && phase.items.some(i => i.status === 'todo' && sent.has(i.id))
    if (items.length === 0 && !isSent) return []
    const print = picksPrint(items)
    const ticks = retroTicks.get(r.id) ?? new Set<string>()
    const takenRows = phase.items.filter(i => taken.has(i.id)).map(i => ({ id: i.id, label: i.label, by: board.runs.find(x => x.id === taken.get(i.id)!.run)?.title ?? taken.get(i.id)!.run }))
    return [{ retro: r.id, title: r.title, items: items.map(i => ({ id: i.id, label: i.label, isTicked: ticks.has(i.id) })), taken: takenRows, print, ...(isSent ? { isSent: true } : {}) }]
  })

/** « ✂ Découper la sélection » : la sélection s'écrit dans le fichier de coordination, sur les pistes affichées au clic. */
const recordPick = async ($: any, retro: string, print: string): Promise<string> => {
  const seat = await seatForWrite($)
  if (!seat.ok) return '◆ Rien n’est envoyé : ce COO ne tient plus le siège, ou le fichier des missions ne se lit pas.'
  const board: Board | null = await read($, boardAtom)
  const p = board ? cooRetroPicksOf(board).find(x => x.retro === retro) : undefined
  if (!p || p.print !== print) return '◆ Rien n’est envoyé : les pistes ont changé depuis ton affichage ; relis-les, puis reclique.'
  if (p.items.length === 0) return '◆ Sélection déjà envoyée : la rétro l’applique dès qu’elle est ouverte.'
  if (p.items.some(i => !isGroupId(i.id))) return '◆ Rien n’est envoyé : une piste de cette rétro a un id hors forme ; demande à la rétro de le corriger.'
  if (p.items.length > PICK_MAX) return `◆ Rien n’est envoyé : ${p.items.length} pistes, ${PICK_MAX} au plus par sélection ; demande à la rétro d’en regrouper.`
  const picked = p.items.filter(i => i.isTicked).map(i => i.id)
  const left = p.items.filter(i => !i.isTicked).map(i => i.id)
  const now = await $.clock.now()
  const id = newEntryId(now, Math.random())
  const written = await writeCoordination($, entries => (liveEntries(entries, () => false).some(e => e.kind === 'pick' && e.run === retro && e.print === print) ? null : [...entries, { id, kind: 'pick', run: retro, at: now, picked, left, print }]))
  if (written === 'none') return '◆ Sélection déjà envoyée : la rétro l’applique dès qu’elle est ouverte.'
  if (written !== 'ok') return `◆ Rien n’est envoyé : ${coordWriteWhy(written)}`
  retroTicks.delete(retro)
  return `✂ Sélection envoyée à « ${neutralLine(clip(p.title, 60))} » : ${picked.length} à découper, ${left.length} vers À reprendre.`
}

/**
 * Le mod de la rétro applique une sélection du COO, une fois, sur les mêmes pistes seulement : les non cochées
 * s'écrivent d'abord dans la boîte « À reprendre » de cette discussion (sauf celles relues « pas encore validée »
 * dans la liste d'attente d'une rétro qui la relit, qui y restent), puis s'écartent ; ensuite seulement la
 * demande de découpage des cochées part (en auto) ou va dans la saisie (en manuel). Changées depuis : sans effet.
 */
const applyPicks = async ($: any, runId: string, entries: readonly CoordEntry[], applied: ReadonlySet<string>) => {
  if (isApplyingRelay || isApplyingWave || isTurnOpen || isAutoDeciding || isAutoCompacting) return
  if (!entries.some(e => e.kind === 'pick' && e.run === runId && !applied.has(e.id))) return
  isApplyingRelay = true
  try {
    await applyPicksNow($, runId, entries, applied)
  } finally {
    isApplyingRelay = false
    // L'auto, retenu pendant l'application, décide de nouveau.
    scheduleAutoTurn($)
  }
}
/**
 * Les pistes de la rétro `runId` relues « pas encore validée » dans la liste d'attente des rétros : seule preuve
 * qu'une non cochée n'a pas à partir dans « À reprendre » (une piste écartée, validée ou plus loin n'attend plus
 * un choix : elle y part aussi, au pire aux deux endroits). Une liste absente ou illisible n'en prouve aucune.
 */
const waitlistedItems = async ($: any, root: string, runId: string): Promise<Set<string>> => {
  const got = await readWaitlist($, root)
  if (got.state !== 'read') return new Set()
  const prefix = `${runId}/`
  return new Set(pistesOf(got.list).flatMap(p => (p.id.startsWith(prefix) && p.state === 'pending' ? [p.id.slice(prefix.length)] : [])))
}

const applyPicksNow = async ($: any, runId: string, entries: readonly CoordEntry[], applied: ReadonlySet<string>) => {
  for (const e of entries) {
    if (e.kind !== 'pick' || e.run !== runId || applied.has(e.id)) continue
    const board: Board | null = await read($, boardAtom)
    const run = board && !board.delegate ? activeRun(board) : null
    if (!board || !run || run.id !== runId || run.status !== 'active' || isTurnOpen) return
    const phase = currentPhase(run)
    const shown = phase.skill === 'retro' ? pickedOf(e, phase.items) : null
    const isSame = shown !== null && shown.every(i => (e.picked.includes(i.id) ? i.status === 'todo' : i.status === 'todo' || i.status === 'dropped'))
    if (!shown || !isSame) {
      await noteApplied($, runId, e.id)
      await quietly(() => $.ui.toast('◆ La sélection du COO ne vaut plus : les pistes de la rétro ont changé ; recoche-les chez le COO.'))
      continue
    }
    const now = await $.clock.now()
    // Les marques « prise ailleurs » relues à l'instant : une telle piste n'est ni découpée, ni recopiée dans « À reprendre ».
    const taken = takenFor(entries, runId, retroItems(run))
    const unticked = shown.filter(i => e.left.includes(i.id) && i.status === 'todo' && !taken.has(i.id))
    // Une rétro qui relit la liste d'attente : ses non cochées relues dans la liste y restent, « pas encore validée » ;
    // les autres (jamais déposées, ajout refusé ou pas encore appliqué, liste illisible) vont dans « À reprendre ».
    const listed = isWaitlistRetro(run) ? await waitlistedItems($, board.root, runId) : new Set<string>()
    const kept = unticked.filter(i => listed.has(i.id))
    const away = unticked.filter(i => !listed.has(i.id))
    if (kept.length > 0) {
      if (!(await commit($, b => setAsidePistes(b, runId, kept.map(i => i.id), now, 'waitlist')))) return
      await saveNow($)
    }
    if (away.length > 0) {
      const items: SetAside[] = away.map((i, k) => ({ id: newSetAsideId(now + k, Math.random()), text: clip(`Piste non cochée de la rétro « ${neutralLine(run.title)} » : ${i.label}`, SET_ASIDE_TEXT_MAX), source: clip(`rétro ${neutralLine(run.title)}, piste ${i.id}`, SET_ASIDE_SOURCE_MAX), ...(isSafeId(run.id) ? { run: run.id } : {}), at: now }))
      // Écrites d'abord : une boîte qui refuse laisse tout tel quel, et la relecture suivante réessaie.
      // Une piste déjà dans la boîte (une application reprise après un écart raté) ne s'y ajoute pas deux fois.
      const box = await writeBox($, board.root, await hereId($), before => { const fresh = items.filter(i => !before.some(b => { const x = soundSetAside(b); return x?.run === runId && x.source === i.source })); return fresh.length > 0 ? [...before, ...fresh] : null }, new Set(), true)
      if (box !== 'ok' && box !== 'none') return
      // Écartées ensuite ; une écriture ratée se réessaie à la relecture suivante (la boîte, elle, ne change plus).
      if (!(await commit($, b => setAsidePistes(b, runId, away.map(i => i.id), now)))) return
      await saveNow($)
    }
    await noteApplied($, runId, e.id)
    // Une piste cochée puis marquée prise ailleurs ne se découpe pas : elle reste, montrée prise.
    const picked = shown.filter(i => e.picked.includes(i.id) && !taken.has(i.id))
    if (picked.length === 0) {
      await quietly(() => $.ui.toast(`◆ COO : aucune piste cochée à découper ; ${away.length} partie(s) dans « À reprendre »${kept.length > 0 ? `, ${kept.length} restée(s) dans la liste d’attente` : ''}.`))
      continue
    }
    const folder = soundRunLaunch(run.launch)?.folder
    const where = folder ? `de travail/${folder}/DECISIONS.md` : 'du DECISIONS.md du dossier de cette mission'
    const text =
      `◆ COO : j'ai coché chez le COO ${picked.length} piste(s) de cette rétro. ` +
      `${kept.length > 0 ? `Restées dans la liste d'attente des rétros, « pas encore validée » (écartées ici) : ${itemList(kept)}. ` : ''}` +
      `${away.length > 0 ? `Mises de côté dans « À reprendre » (écartées ici) : ${itemList(away)}. ` : ''}` +
      `${shown.some(i => taken.has(i.id)) ? `Prises ailleurs entre-temps, ni découpées ni mises de côté : ${itemList(shown.filter(i => taken.has(i.id)))}. ` : ''}` +
      `Écris d'abord cette sélection en série neuve ${where} : les pistes cochées (listées plus bas) et celles mises de côté, avec leur id et leur libellé tels que listés ici, et la mention « cochées chez le COO » ; commite-la par son chemin. Puis : ` +
      splitRequest(run, phase, picked, otherMissionFiles(board, run.id), await rolesNow($))
    if (isAutoOn(run)) {
      let isIn = false
      await quietly(async () => {
        const r = await modSubmit($, { text })
        isIn = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
      })
      // Pas entrée : la relecture suivante la renvoie (les non cochées, déjà mises de côté, ne s'écrivent pas deux fois).
      if (!isIn) await unnoteApplied($, runId, e.id)
      return
    }
    await fillRequest($, text, `Découpage des ${picked.length} piste(s) cochées chez le COO : la demande est dans le prompt, Entrée pour l’envoyer à Claude`, 'Demande à taper : découpe en tickets les pistes cochées chez le COO')
    return
  }
}


/** Le champ `card` : une carte de lancement proposée par le Claude du COO, montrée dans la vue Coordination. */
const cardCall = async ($: any, input: unknown): Promise<string> => {
  const board = await ensureBoard($)
  if (!board || board.delegate || activeRun(board) || board.cooHere === undefined) return 'Refused: "card" is for the COO discussion only.'
  const seat = await seatForWrite($)
  if (!seat.ok) return seat.why === 'unread' ? `No card shown: ${SEAT_UNREAD}` : 'No card shown: this discussion does not hold the COO seat.'
  const now = await $.clock.now()
  const runs = [...seat.local.runs, ...(seat.stored?.runs ?? [])]
  const got = await readCards($)
  if (got.state === 'unread') return `No card shown: ${cardWriteWhyEn('unread')}`
  const cards = got.cards
  const folder = input !== null && typeof input === 'object' ? (input as Record<string, unknown>).folder : undefined
  const same = cards.find(c => typeof folder === 'string' && sameFolder(c.folder, folder))
  if (same && cardStateOf(same, runs, now).kind !== 'ready') return `No card shown: the card for travail/${neutralInPrompt(same.folder)}/ is ${cardStateOf(same, runs, now).kind === 'launched' ? 'already launched' : 'being launched'}; a card launches only once (another mission needs another folder).`
  // Le dossier d'une carte prête du tableau de bord (rétro, « Pistes de rétro ») : la carte de Claude la remplacerait sous
  // son id, et la carte prête quitterait la vue sans clic. Refusée : une autre mission a besoin d'un autre dossier.
  const dashboardCard = cards.find(c => typeof folder === 'string' && sameFolder(c.folder, folder) && !isOrdinaryCard(c) && cardStateOf(c, runs, now).kind === 'ready')
  if (dashboardCard) return `No card shown: travail/${neutralInPrompt(dashboardCard.folder)}/ is the folder of a card the dashboard shows (a retro or a « Pistes de rétro » card); a card of yours needs another folder.`
  const parsed = parseCard(input, now, same?.id ?? newCardId(now))
  if ('refused' in parsed) return `No card shown: ${parsed.refused}.`
  // Reproposée sous le même id, elle prend une date plus récente que la carte remplacée, même si l'horloge recule ou se
  // répète : un clic sur un dessin d'avant (lancement, « ✕ Retirer ») se reconnaît à sa date et ne vise pas la nouvelle.
  if (same && parsed.card.at <= same.at) parsed.card = { ...parsed.card, at: same.at + 1 }
  // Ses entrées : celles de l'envoi, sinon celles de la carte d'avant (invariant B2 : seul un envoi qui la vise les change).
  parsed.card = withEntries(parsed.card, input, same)
  // Les entrées que l'envoi donne : ouvertes dans la feuille de route relue à l'instant, citées par aucune autre carte
  // prête ou en lancement ; ce dernier contrôle est rejugé sur la liste relue à l'écriture. Rien à contrôler sans elles.
  const toCheck = entriesToCheck(input)
  const others = (list: readonly LaunchCard[]) => list.filter(c => c.id !== parsed.card.id && cardStateOf(c, runs, now).kind !== 'launched')
  if (toCheck.length > 0) {
    const why = entriesRefusal(toCheck, (await readRoadmapFile($, seat.local, false)).read, others(cards))
    if (why) return `No card shown: ${why}.`
  }
  // Une mission lancée par une carte porte déjà ce dossier (carte d'origine retirée depuis, ou perdue avec l'ancien état
  // d'une discussion) : la carte serait lancée
  // dès sa pose, donc cachée de la vue ; refusée comme la carte gardée d'un dossier lancé.
  if (!same && cardStateOf(parsed.card, runs, now).kind === 'launched') return `No card shown: the card for travail/${neutralInPrompt(parsed.card.folder)}/ is already launched; a card launches only once (another mission needs another folder).`
  // Plus de plafond : la carte remplace seulement sa version d'avant (même id) et aucune autre ne part. Les entrées hors
  // forme de la liste restent telles quelles : rien ne s'efface sur un doute. Les cartes de ce dossier, relues à
  // l'écriture, doivent être celles que ce refus ou ce remplacement a jugées (version et marque de lancement comprises) :
  // sinon rien n'est écrit (un clic de lancement entre-temps ne perd pas sa marque).
  const onFolder = (list: readonly LaunchCard[]): string => JSON.stringify(list.filter(c => sameFolder(c.folder, parsed.card.folder)).map(c => [c.id, c.at, c.launch?.id ?? null]))
  const judged = onFolder(cards)
  const out = await writeCards($, { kind: 'put', cards: [parsed.card], expect: fresh => onFolder(fresh) === judged && entriesCitedElsewhere(toCheck, others(fresh)).length === 0 })
  if (out.state !== 'ok') return `No card shown: ${cardWriteWhyEn(out.state)}`
  $.ui.invalidate('ui.render')
  return `Launch card ${parsed.card.id} ${same ? 'updated' : 'shown'} in the Coordination view: « ${neutralInPrompt(parsed.card.title)} », /${parsed.card.start}, ${parsed.card.mode}, ${parsed.card.effort}, travail/${parsed.card.folder}/${parsed.card.entries ? `, covering ${parsed.card.entries.length} ${parsed.card.entries.length > 1 ? 'entries' : 'entry'} of the roadmap` : ''}. The user launches it with its button; never launch a mission without that click.`
}

/**
 * « → /<départ> » sur une carte prête : un autre départ, choisi par la personne avant de lancer. Appelée seulement par
 * `cooDo`, qui vérifie que Claude est au repos, puis le siège du COO.
 */
const changeCardStart = async ($: any, id: string, start: LaunchStart): Promise<string> => {
  const board: Board | null = await read($, boardAtom)
  const now = await $.clock.now()
  const card = (await cardsHere($)).find(c => c.id === id)
  const unchanged = '◆ Rien n’est changé : relis la carte.'
  if (!card || !board || removingNow.has(id) || card.start === RETRO_START || cardStateOf(card, board.runs, now).kind !== 'ready' || !card.alts.includes(start)) return unchanged
  // Une nouvelle date : un clic sur un dessin d'avant ce changement ne lance pas un départ qu'il ne montrait pas.
  const moved: LaunchCard = { ...card, start, alts: [card.start as LaunchStart, ...card.alts.filter(a => a !== start)], at: Math.max(now, card.at + 1) }
  // Une carte retirée, reproposée ou cliquée entre-temps n'est plus celle-ci, relue à l'écriture : rien n'est changé, et le
  // message le dit ; le siège repris ailleurs depuis le dessin : rien non plus.
  const isStill = (c: LaunchCard) => c.id === id && c.at === card.at && cardStateOf(c, board.runs, now).kind === 'ready'
  const out = await writeCards($, { kind: 'set', id, card: moved, expect: fresh => fresh.some(isStill) })
  if (out.state === 'ok') return `◆ Départ de « ${neutralLine(clip(card.title, 60))} » : /${start}.`
  return out.state === 'none' || out.state === 'stale' ? unchanged : `◆ Rien n’est changé : ${cardWriteWhy(out.state)}.`
}


/**
 * Le bouton « Lancer en manuel » (ou en auto) d'une carte prête : l'enregistrement de lancement s'écrit, puis le
 * texte de lancement va dans le prompt du COO ; pour une carte de rétro dont la discussion du manager se désigne
 * (`retroTarget`), une demande de rétro va à sa place dans le fichier de coordination (sans prise, le repli vient
 * ensuite : `watchRetroAsked`) ; en auto, pour une carte dont le tour d'intention manque (`intentAskFor`), rien ne
 * s'écrit ni ne va dans le prompt : la demande du tour d'intention part au COO (`sendSeatedAsk`). Rien quand la carte n'est plus
 * prête (un second clic, une mission déjà lancée) ou que l'écriture rate. Appelée seulement par `cooDo`, qui vérifie
 * que Claude est au repos, puis le siège du COO.
 */
const launchCard = async ($: any, id: string, mode: LaunchMode, shownAt: number): Promise<string> => {
  if (removingNow.has(id)) return '◆ Rien n’est lancé : la carte est en train d’être retirée ; relis-la.'
  if (launchingNow.has(id)) return '◆ Lancement en cours : rien de plus.'
  launchingNow.add(id)
  try {
    const board: Board | null = await read($, boardAtom)
    const now = await $.clock.now()
    // La carte relue dans la liste, en forme : le texte de lancement est bâti sur elle, jamais sur la carte affichée.
    const got = await readCards($)
    if (got.state === 'unread') return `◆ Rien n’est lancé : ${cardWriteWhy('unread')}.`
    const card = got.cards.find(c => c.id === id)
    if (!board || !card) return '◆ Rien n’est lancé : la carte n’est plus là.'
    // Le clic prend la carte telle qu'elle était affichée : renvoyée entre-temps par Claude, elle se relit d'abord.
    if (card.at !== shownAt) return '◆ Rien n’est lancé : la carte vient de changer ; relis-la, puis reclique.'
    const state = cardStateOf(card, board.runs, now)
    if (state.kind === 'launched') {
      const shownTitle = neutralLine(clip(state.run.title, 60))
      return `◆ Déjà lancée : « ${shownTitle} ».`
    }
    if (state.kind === 'launching') return '◆ Lancement en cours : rien de plus.'
    if (mode === 'auto' && isManualOnly(card)) return '◆ Rien n’est lancé : une mission en auto ne tourne jamais en xhigh.'
    // Une carte « Pistes de rétro » ne part qu'avec au moins une piste qui la porte encore « validée », relue à l'instant.
    if (isPistesCard(card)) {
      const held = await validatedOfCard($, board.root, card.id)
      if (held === null) return '◆ Rien n’est lancé : la liste d’attente ne se lit pas ; réessaie.'
      if (held.length === 0) return '◆ Rien n’est lancé : plus aucune piste ne porte cette carte ; retire-la.'
    }
    // Un lancement encore valable pour ce dossier (une carte perdue avec l'ancien état d'une discussion, ou lancée d'un autre poste, puis reproposée) : pas un second.
    const live = await launchRecords($, true)
    if (live.unread > 0) return '◆ Rien n’est lancé : un lancement gardé ne se lit pas ; réessaie.'
    if (live.records.some(r => r.root === normRoot(board.root) && sameFolder(r.folder, card.folder))) return '◆ Rien n’est lancé : un lancement de ce dossier est déjà en cours (valable 10 minutes depuis son clic).'
    // En auto, le tour d'intention absent (`intentAskFor`) : rien n'est marqué ni gardé, la demande part au COO.
    const intent = await intentAskFor($, board.root, card, mode)
    if (intent !== null) return await sendSeatedAsk($, intentKey(card.id), intent, INTENT_SENT)
    const here = await hereId($)
    // Une carte de rétro : la discussion du manager de la mission étudiée, désignée sur le fichier relu à l'instant.
    const target = card.of === undefined ? null : await retroTargetNow($, card.of, here)
    const launch = newLaunchId(now, Math.random())
    const record: LaunchRecord = { v: 1, id: launch, card: card.id, root: normRoot(board.root), title: card.title, start: card.start, ...(card.of ? { of: card.of } : {}), mode, effort: card.effort, folder: card.folder, at: now, by: here }
    // La carte passe d'abord « en lancement » : un second clic ne trouve plus de carte prête, même si l'écriture suit.
    // Seulement la carte relue à l'écriture encore prête et dans cette version ; sinon (ou le siège repris ailleurs, la
    // liste pas écrite) rien n'est lancé, et aucun lancement n'est gardé.
    const marked = await writeCards($, { kind: 'set', id, card: { ...card, launch: { id: launch, at: now, mode } }, expect: fresh => fresh.some(c => c.id === id && c.at === card.at && cardStateOf(c, board.runs, now).kind === 'ready') })
    if (marked.state !== 'ok') return `◆ Rien n’est lancé : ${marked.state === 'none' || marked.state === 'stale' ? 'la carte vient de changer ; relis-la, puis reclique' : cardWriteWhy(marked.state)}.`
    // Le retrait de la marque : seulement si la carte relue porte encore celle de ce lancement ; raté, elle redevient prête après 11 minutes.
    const unmark = { kind: 'set' as const, id, card, expect: (fresh: readonly LaunchCard[]) => fresh.some(c => c.id === id && c.launch?.id === launch) }
    try {
      await $.store.set(launchKey(launch), record)
    } catch {
      await quietly(() => writeCards($, unmark))
      return '◆ Rien n’est lancé : le stockage du tableau de bord refuse l’écriture ; réessaie.'
    }
    // La rétro part chez le manager : une demande dans le fichier de coordination, la saisie du COO n'est pas remplie.
    // Écriture refusée : le lancement gardé est retiré et la carte redevient prête.
    if (card.of !== undefined && target !== null) {
      const of = card.of
      const wrote = await writeCoordination($, entries => [...entries, { id: newEntryId(now, Math.random()), kind: 'retro', run: of, at: now, launch, session: target }])
      if (wrote !== 'ok') {
        await quietly(() => $.store.delete(launchKey(launch)))
        await quietly(() => writeCards($, unmark))
        return '◆ Rien n’est lancé : la demande de rétro ne s’écrit pas dans le fichier de coordination ; réessaie.'
      }
      const asked = neutralLine(clip(card.title, 60))
      return `▶ Rétro « ${asked} » : demandée à la discussion du manager de la mission étudiée, où l’effort de la carte ne joue pas (lancement ${launch}, valable 10 minutes) ; le tableau de bord attend qu’elle la prenne, sinon la demande de repli viendra dans le prompt.`
    }
    const text = await missionLaunchText($, board.root, card, launch, mode)
    const { isFilled, isQueued } = await fillLaunchAsk($, launch, text)
    const shown = neutralLine(clip(card.title, 60))
    // Le lancement d'une rétro n'archive rien : la mission étudiée et la rétro s'archivent à la fin de la rétro (`finishRetros`).
    if (!isFilled) return `▶ Demande à taper : lance la mission « ${shown} » (lancement ${launch}, valable 10 minutes).`
    return isQueued ? `▶ Lancement de « ${shown} » : la demande s'ajoute à celle qui attend dans le prompt, Entrée lance les deux (valable 10 minutes).` : `▶ Lancement de « ${shown} » : la demande est dans le prompt, Entrée pour la lancer (valable 10 minutes).`
  } finally {
    launchingNow.delete(id)
  }
}

/** Le tour des clics de cartes sur le prompt du COO : chacun lit puis remplit le prompt après le précédent. */
let launchFillTurn: Promise<unknown> = Promise.resolve()

/**
 * La demande de lancement `text` (lancement `launch`) mise dans le prompt du COO, à son tour dans la file des clics de
 * cartes (`launchFillTurn`), et le repli d'une rétro que personne n'a prise passe par la même file.
 * La demande d'une autre carte, dont le lancement vaut encore, attend dans le prompt (deux cartes cliquées coup sur
 * coup) : celle-ci s'ajoute à sa suite, jamais à sa place, sans quoi la première carte restait « en lancement » sans
 * demande. Une demande périmée (son lancement n'est plus gardé) est remplacée, jamais renvoyée. Un tour précédent resté
 * sans réponse au-delà de quelques secondes ne retient pas celui-ci, qui ne remplit alors rien. Rien ne se remplit non
 * plus quand le prompt porte une demande et que les lancements gardés ne se relisent pas, ou qu'il mêle une demande
 * périmée et une valable : la demande à taper, avec son id, ne perd ni ne renvoie rien. `keepDraft` (le repli, qui
 * arrive sans geste de la personne) : une saisie qui porte autre chose qu'une demande de lancement valable n'est pas
 * remplacée, et rend `isDraft` ; une lecture ratée rend `isUnread`.
 */
const fillLaunchAsk = async ($: any, launch: string, text: string, keepDraft = false): Promise<{ isFilled: boolean; isQueued: boolean; isDraft: boolean; isUnread: boolean }> => {
  let isQueued = false
  let isFilled = false
  let isHeld = false
  let isDraft = false
  let isUnread = false
  const previous = launchFillTurn
  const turn = (async () => {
    let timer: { cancel: () => void } | null = null
    const isOnTime = await Promise.race([previous.then(() => true), new Promise<boolean>(resolve => (timer = $.clock.after(LAUNCH_FILL_WAIT_MS, () => resolve(false))))])
    ;(timer as { cancel: () => void } | null)?.cancel()
    if (!isOnTime) {
      isHeld = true
      return
    }
    // Le repli (`keepDraft`) : une lecture qui rate retient le remplissage (`isUnread`), jamais un brouillon remplacé à l'aveugle.
    if (keepDraft) isUnread = isHeld = true
    await quietly(async () => {
      // Les lancements valables relus dans le tour, leur péremption à l'heure de maintenant : un clic presque
      // simultané sur une autre carte a écrit le sien avant.
      const read = await launchRecords($, false)
      const at = await $.clock.now()
      const box = String((await $.prompt.read())?.text ?? '')
      isUnread = isHeld = false
      if (!box.includes(LAUNCH_ASK_START)) {
        if (keepDraft && box.trim() !== '') isDraft = isHeld = true
        return
      }
      const ids = launchIdsIn(box).filter(x => x !== launch)
      const valid = ids.filter(x => read.records.some(r => r.id === x && !isRecordStale(r, at)))
      // Une demande dont l'id ne se lit plus (ligne retouchée) : rien n'est remplacé, la demande est à taper.
      if (read.unread > 0 || ids.length === 0 || (valid.length > 0 && valid.length < ids.length)) isHeld = true
      else isQueued = valid.length > 0
      // Le repli ne remplace jamais une saisie : une demande périmée peut voisiner avec un texte tapé par la personne.
      if (keepDraft && !isHeld && !isQueued) isDraft = isHeld = true
    })
    if (isHeld) return
    await quietly(async () => {
      isFilled = (await $.prompt.fill(isQueued ? { text: `\n\n${text}`, mode: 'append' } : { text, mode: 'replace' })).isFilled === true
    })
  })()
  // Le tour suivant attend aussi le précédent : un clic qui a renoncé à l'attendre ne libère pas la file pendant
  // que son remplissage peut encore arriver (en `replace`) par-dessus la demande d'un clic plus tardif.
  launchFillTurn = Promise.all([previous, turn]).catch(() => undefined)
  await turn
  return { isFilled, isQueued, isDraft, isUnread }
}

/**
 * Le texte qui fait lancer la nouvelle discussion par le Claude du COO : son premier message (le skill de
 * départ, le sujet, la ligne qui porte le seul id du lancement), puis comment la lancer dans l'app et dans
 * le CLI, à l'effort de la carte. Le titre, le dossier et le départ viennent de la carte (contrôlés à sa
 * pose) ; le mode n'y est pas : la nouvelle discussion le lit dans l'enregistrement. Le numéro de la carte vient de la
 * table des numéros du projet (`root`), relue ici : hors d'une table lue, ou sans numéro, les titres n'en portent pas.
 */
const missionLaunchText = async ($: any, root: string, card: LaunchCard, launch: string, mode: LaunchMode): Promise<string> => {
  const got = await readNumbers($, root)
  return launchText(card, launch, mode, `/${await commandFor($, card.start)}`, got.state === 'read' ? cardNumberOf(got.table, card.folder) : undefined)
}

// ─── Rétro dans la discussion du manager ──────────────────────────────────
//
// Au clic « Lancer » d'une carte de rétro, le mod du COO écrit le lancement gardé d'aujourd'hui, puis une demande de
// rétro (`retro`) dans le fichier de coordination quand la discussion du manager de la mission étudiée se désigne
// (`retroTarget`). Le mod de cette discussion la voit à sa relecture de 5 s, même sans mission en cours, la
// revérifie (`retroRequestRefusal`), prend le lancement à son nom, relit la prise, puis lance la commande de rétro.
// Invariant : « Une demande de rétro n'est jamais appliquée deux fois, ni dans une discussion qui tient une mission
// en cours ou qui n'est pas celle de la mission étudiée. » La prise du lancement, posée une seule fois, en est la
// garde : la nouvelle discussion du repli la trouve prise et reçoit le refus d'aujourd'hui.

/** `retroTarget` sur le fichier des missions (illisible : null, le chemin d'aujourd'hui) et le fichier de coordination relus à l'instant. */
const retroTargetNow = async ($: any, of: string, here: string): Promise<string | null> => {
  if (!(await pull($))) return null
  const board: Board | null = await read($, boardAtom)
  const studied = board?.runs.find(r => r.id === of)
  if (!board || !studied) return null
  const got = await readCoordination($, board.root)
  return retroTarget(studied, board.runs, here, deliveredClosePending(board.runs, liveEntries(got.state === 'read' ? got.file.entries : [], () => false)))
}


/**
 * La commande de rétro que ce mod a mise en file (son lancement, ses arguments, la date de sa prise) : son propre hook
 * `command.run` ne la voit pas, et `skill.prompt` en reprend les arguments quand elle se charge, sans délai (elle peut
 * attendre derrière un tour).
 */
let retroQueued: { launch: string; args: string; claimAt: number; until: number } | null = null

/** Une application de demande de rétro en cours dans ce processus : une à la fois, sans retenir la relecture de 5 s. */
let isApplyingRetro = false

/**
 * Les demandes de rétro qui désignent cette discussion, relues à chaque relecture de 5 s, avec ou sans mission en
 * cours ici (l'application des autres entrées s'arrête sans mission) ; une à la fois. Une demande appliquée se note
 * dans les entrées appliquées de la mission étudiée (`coo-applied:<mission>`) avant que la commande parte : rejouée
 * (relecture suivante, `/reload-plugins`, discussion relancée), elle ne relance rien.
 */
const applyRetroRequests = async ($: any, board: Board) => {
  if (board.delegate) return
  // La discussion qui tient le siège du COO n'ouvre aucune mission (`applySkill`) : la prise y serait perdue.
  if (isCooDiscussion(board, await $.clock.now())) return
  const here = await hereId($)
  // La discussion qui pose `owner` (`board.session`) et celle d'aujourd'hui diffèrent (un /clear) : dans le doute, rien.
  if (board.session !== undefined && board.session !== here) return
  const got = await readCoordination($, board.root)
  if (got.state !== 'read') return
  const erased = await erasedRunsOf($, [board])
  const now = await $.clock.now()
  // Une commande de rétro encore en file ici : aucune autre demande ne s'applique avant son chargement (ses arguments
  // n'ont qu'une place), même après la péremption de son lancement ; une heure après, elle se tient pour perdue.
  if (retroQueued !== null && now >= retroQueued.until + RETRO_QUEUE_LOST_MS) retroQueued = null
  if (retroQueued !== null) return
  // Une demande périmée ne s'essaie plus (les entrées ne quittent le fichier qu'avec leur mission) : elle ne retient pas les suivantes.
  const live = liveEntries(got.file.entries, id => erased.has(id))
  const mine = live.filter((e): e is CoordRetro => e.kind === 'retro' && e.session === here && !isRetroRequestStale(e, now))
  for (const entry of mine) {
    const applied = await readApplied($, entry.run)
    if (!applied || applied.has(entry.id)) continue
    const out = await applyRetroRequest($, entry, here, live)
    // Une commande partie, ou un tour ouvert ici : la suivante attend la relecture suivante ; un refus passe à la suivante.
    if (out !== 'skip') return
  }
}

/**
 * Une demande de rétro revérifiée à l'instant, sur le fichier des missions relu et le lancement gardé relu : prise du
 * lancement à son nom, relue après le délai d'aujourd'hui (la même marque, à la même date), tout revérifié une dernière
 * fois, notée appliquée, puis la commande de rétro en file (`$.command.run`). Un refus du moteur rend la prise et se dit
 * au journal de la mission étudiée. Rend `sent` (la commande partie), `wait` (un tour ouvert ici) ou `skip` (pas
 * appliquée ; une mission archivée, reprise ou qui a déjà sa rétro la fait noter vue, sans retour).
 */
const applyRetroRequest = async ($: any, entry: CoordRetro, here: string, entries: readonly CoordEntry[]): Promise<'sent' | 'wait' | 'skip'> => {
  // Le dernier refus de `check`, lu après lui.
  const last: { why: RetroRequestRefusal | null } = { why: null }
  const check = async (claimAt?: number): Promise<LaunchRecord | null> => {
    last.why = null
    if (!(await pull($))) return null
    const board: Board | null = await read($, boardAtom)
    if (!board || board.delegate || isCooDiscussion(board, await $.clock.now())) return null
    let record: LaunchRecord | null = null
    let isRead = false
    await quietly(async () => {
      record = soundRecord(await $.store.get(launchKey(entry.launch)))
      isRead = true
    })
    if (!isRead) return null
    const rec = record as LaunchRecord | null
    // Après la prise, la sienne seulement (son nom et sa date : un second processus de la même discussion a une autre
    // date) ; elle se juge à part, le reste comme avant.
    if (claimAt !== undefined && (rec?.claim?.by !== here || rec.claim.at !== claimAt)) return null
    const seen = claimAt !== undefined && rec ? (({ claim: _claim, ...free }) => free)(rec) : rec
    last.why = retroRequestRefusal({ entry, runs: board.runs, here, root: normRoot(board.root), record: seen, isTurnOpen, now: await $.clock.now(), pendingClose: deliveredClosePending(board.runs, entries) })
    return last.why === null ? rec : null
  }
  const first = await check()
  if (!first) {
    if (last.why === 'turn') return 'wait'
    // La mission étudiée archivée, reprise ou qui a déjà sa rétro : la demande notée vue, elle ne se relit plus.
    if (last.why === 'state') await noteApplied($, entry.run, entry.id)
    return 'skip'
  }
  const claimAt = await $.clock.now()
  try {
    await $.store.set(launchKey(first.id), { ...first, claim: { by: here, at: claimAt } })
  } catch {
    return 'skip'
  }
  // Relu un peu après : une autre discussion (la nouvelle du repli) qui l'a prise en même temps a écrit son nom.
  await $.clock.sleep(LAUNCH_CLAIM_SETTLE_MS)
  const kept = await check(claimAt)
  if (!kept || !(await noteApplied($, entry.run, entry.id))) {
    await releaseRetroClaim($, entry.launch, here, claimAt)
    return last.why === 'turn' ? 'wait' : 'skip'
  }
  const command = await commandFor($, RETRO_START)
  const args = retroCommandArgs(kept)
  // Le hook `command.run` du mod ne voit pas une commande que le mod lance lui-même : ses arguments (la ligne du
  // lancement, qui fait ouvrir une mission neuve, jamais reprendre une mission en pause) se gardent ici pour `skill.prompt`.
  retroQueued = { launch: entry.launch, args, claimAt, until: kept.at + LAUNCH_TTL_MS }
  // Sans l'attendre : la commande part quand la discussion est au repos, et sa rétro peut durer.
  void (async () => {
    try {
      await $.command.run({ command, args })
    } catch {
      if (retroQueued?.launch === entry.launch) retroQueued = null
      await releaseRetroClaim($, entry.launch, here, claimAt)
      // Le fichier des missions relu d'abord : un archivage fait ailleurs entre-temps n'est jamais défait par cette ligne.
      let isLogged = false
      await quietly(async () => {
        if (!(await pull($))) return
        const now = await $.clock.now()
        isLogged = (await commit($, b => noteRetroRefused(b, entry.run, now))) !== null
        if (isLogged) await saveNow($)
      })
      // Le journal pas écrit (fichier des missions illisible) : la personne l'apprend quand même.
      if (!isLogged) $.ui.toast(`◆ ${RETRO_REFUSED_TEXT}.`)
    }
  })()
  return 'sent'
}

/**
 * Chez le COO, à chaque relecture : les demandes de rétro encore valables du fichier de coordination relu (rien n'est
 * gardé en mémoire que le toast déjà dit). La prise ne se dit, d'un toast et une fois, qu'une fois le lancement porté
 * par une mission née dans la discussion désignée : une marque de prise seule peut encore être rendue (refus du moteur,
 * tour ouvert pendant sa relecture). Sans prise passé `RETRO_CLAIM_WAIT_MS`, le repli (`offerRetroFallback`).
 */
const watchRetroAsked = async ($: any, board: Board) => {
  const now = await $.clock.now()
  if (seatState(board.coo, await hereId($), now) !== 'mine') return
  const asks = coordLive.filter((e): e is CoordRetro => e.kind === 'retro' && !isRetroRequestStale(e, now, LAUNCH_GRACE_MS))
  for (const ask of asks) {
    const carrier = runOfLaunch(board.runs, ask.launch)
    const isCarried = carrier !== undefined && (carrier.bornIn === ask.session || carrier.owner === ask.session)
    if (isCarried && !retroTakenSaid.has(ask.launch)) {
      retroTakenSaid.add(ask.launch)
      const studied = board.runs.find(r => r.id === ask.run)
      $.ui.toast(retroTakenText(neutralLine(clip(`Rétrospective · ${studied?.title ?? ''}`, 60))))
    }
    // Portée par une mission (ici ou ailleurs : le lancement est consommé), ou le repli déjà proposé : rien de plus.
    if (carrier !== undefined || retroFallbackSaid.has(ask.launch)) continue
    // Sans prise au bout du délai, le repli ; un à la fois, hors de la relecture (il attend la file des
    // clics de cartes sur le prompt). La surface pas encore connue (le mod rechargé, la vue pas encore dessinée) : il attend.
    if (now - ask.at < RETRO_CLAIM_WAIT_MS || isFillingRetroFallback || lastSurface === undefined) continue
    isFillingRetroFallback = true
    void quietly(() => offerRetroFallback($, ask)).finally(() => {
      isFillingRetroFallback = false
    })
  }
}

/** Un repli de rétro en cours de remplissage : un à la fois, sans retenir la relecture. */
let isFillingRetroFallback = false

/**
 * Le repli d'une demande de rétro que personne n'a prise : le lancement gardé relu à l'instant, encore valable, sans
 * prise (jamais prise, ou rendue avant sa péremption) ; alors la demande de lancement d'aujourd'hui (nouvelle
 * discussion), composée d'après le lancement gardé, et au terminal précédée de la reprise de la discussion du manager
 * (`retroFallbackText`) sauf pour une demande déjà notée appliquée chez lui (rouvert, il ne la reprendrait pas), dans
 * le prompt du COO, par la file des clics de cartes. Une prise lue, un lancement absent
 * (consommé, ou gardé dans le stockage de l'autre surface) ou périmé (la carte redevient prête) : rien. La reprise
 * n'est proposée que si elle peut servir (`isRetroResumeUseful`), avec l'heure au-delà de laquelle elle ne sert plus.
 * Un brouillon dans la saisie (autre chose qu'une demande de lancement) n'est jamais remplacé : un toast le dit une
 * fois, et le repli attend les relectures suivantes.
 */
const offerRetroFallback = async ($: any, ask: CoordRetro): Promise<void> => {
  let record: LaunchRecord | null = null
  let isRead = false
  await quietly(async () => {
    record = soundRecord(await $.store.get(launchKey(ask.launch)))
    isRead = true
  })
  // Illisible : la relecture suivante réessaie.
  if (!isRead) return
  const rec = record as LaunchRecord | null
  if (!rec || rec.of !== ask.run || isRecordStale(rec, await $.clock.now())) return
  if (rec.claim !== undefined) return
  // Le repli déjà dans le prompt (un rechargement du mod depuis) : pas une seconde fois.
  const box = String((await $.prompt.read())?.text ?? '')
  if (launchIdsIn(box).includes(rec.id)) {
    retroFallbackSaid.add(ask.launch)
    return
  }
  // La demande déjà notée appliquée chez le manager (sa prise rendue ensuite : refus du moteur, mission ouverte
  // entre-temps) : rouverte, cette discussion ne la reprendrait pas ; pas de reprise (`isRetroResumeUseful`).
  // Les entrées appliquées ou le fichier des missions illisibles : pas de reprise, la demande d'aujourd'hui seule.
  // Lus seulement au terminal (dans l'app, le repli n'en dépend pas).
  const isCli = isCliHere()
  const applied = isCli ? await readApplied($, ask.run) : null
  const board: Board | null = isCli ? await read($, boardAtom) : null
  const card: LaunchCard = { id: rec.card, title: rec.title, start: rec.start, ...(rec.of !== undefined ? { of: rec.of } : {}), askMatt: '', alts: [], mode: rec.mode, modeWhy: '', effort: rec.effort, effortWhy: '', folder: rec.folder, at: rec.at }
  const plain = await missionLaunchText($, rec.root, card, rec.id, rec.mode)
  const isUseful = applied !== null && board !== null && isRetroResumeUseful({ ask, runs: board.runs, here: await hereId($), applied, record: rec, now: await $.clock.now(), pendingClose: deliveredClosePending(board.runs, coordLive) })
  const command = isUseful ? retroResumeCommand(ask.run, ask.session) : null
  const text = command === null ? plain : retroFallbackText({ plain, command, session: ask.session, until: Math.floor(retroResumeUntil(rec) / 1000) })
  const { isFilled, isQueued, isDraft, isUnread } = await fillLaunchAsk($, rec.id, text, true)
  // Le lancement gardé ou la saisie ne se relisent pas : rien n'est dit, la relecture suivante réessaie.
  if (isUnread) return
  const shown = neutralLine(clip(rec.title, 60))
  // Un brouillon dans la saisie : gardé ; le repli attend qu'elle se vide (relectures suivantes), dit une fois.
  if (isDraft) {
    if (!retroDraftSaid.has(ask.launch)) {
      retroDraftSaid.add(ask.launch)
      $.ui.toast(`◆ La discussion du manager n’a pas pris la rétro « ${shown} » : la demande de repli attend que la saisie du COO soit vide (ton brouillon est gardé).`)
    }
    return
  }
  retroFallbackSaid.add(ask.launch)
  if (!isFilled) $.ui.toast(`▶ Demande à taper : la discussion du manager n’a pas pris la rétro « ${shown} » ; lance-la dans une nouvelle discussion (lancement ${rec.id}, valable 10 minutes depuis le clic).`)
  else $.ui.toast(`▶ La discussion du manager n’a pas pris la rétro « ${shown} » : la demande de repli ${isQueued ? 's’ajoute à celle qui attend dans le prompt' : 'est dans le prompt'}, Entrée pour la lancer (valable 10 minutes depuis le clic).`)
}

/**
 * Le champ `launch` d'un appel, avant que son titre décide du nom : l'enregistrement de lancement relu (le même que
 * `consumeLaunch` relit), en forme, dont le titre est celui que les hooks ont relevé pour la discussion
 * (`hookTitle`, sous une des formes de `isCardTitle`, numéro devant ou non) pose la marque « discussion nommée » avec ce
 * titre, sans numéro : la discussion porte déjà le titre de la carte, que le lancement se consomme ou non ensuite. Titre relevé
 * différent ou inconnu, id hors forme, enregistrement absent ou lecture ratée : rien ; le premier titre de la mission
 * la nommera, une fois. Un titre relevé qui porte déjà un numéro pose aussi la clé « numéro déjà mis » : ôté par la
 * personne, il ne revient pas. Le titre n'est que comparé, jamais écrit dans un chemin ni une commande.
 */
const markFromLaunch = async ($: any, raw: unknown, session: string) => {
  const seen = hookTitle
  if (!isLaunchId(raw) || session === '' || seen === undefined) return
  let record: LaunchRecord | null = null
  await quietly(async () => {
    record = soundRecord(await $.store.get(launchKey(raw)))
  })
  const rec = record as LaunchRecord | null
  if (!rec || !isCardTitle(seen, rec.title)) return
  const now = await $.clock.now()
  await markNamed($, session, rec.title, now)
  const n = numberOfTitle(seen)
  if (n !== undefined) await claimNumber($, session, n, now)
}

/**
 * Le champ `launch` d'une mission lancée par le COO : l'enregistrement relu, contrôlé (forme, projet,
 * péremption, déjà porté par une mission, sa carte ou son dossier, mission créée après le clic), pris au
 * nom de cette discussion, relu 1,5 s plus tard ; puis la mission se rattache à sa carte, s'écrit, et le
 * fichier des missions se relit : une autre mission qui porte le même lancement, la même carte ou le même
 * dossier, ou une écriture ou une relecture ratée, fait marquer ce rattachement perdu (sens unique : au
 * pire les deux perdent). L'enregistrement ne s'efface qu'à la fin. Une lecture ratée avant le
 * rattachement ne consomme rien (Claude renvoie l'id) ; un refus laisse la mission en manuel et le dit.
 */
const consumeLaunch = async ($: any, raw: unknown): Promise<string> => {
  // La raison est un texte fixe d'ici (`reasons`), jamais une valeur relue.
  const refused = (fixed: string): string => `Launch: ${fixed} This mission is not attached to a launch card and stays in manual; tell the user, in these words: « ${LAUNCH_STALE} »`
  if (!isLaunchId(raw)) return 'Launch: its id is out of form, so it was not looked up and nothing was consumed: send "launch" again with the id exactly as the first message of this discussion gives it.'
  const board: Board | null = await read($, boardAtom)
  const run = board && !board.delegate ? activeRun(board) : null
  if (!run) return 'Launch: no mission is open in this discussion yet, so the launch was not consumed: send "launch" again once the skill has opened the mission (it stays valid for 10 minutes from the click).'
  if (!(await pull($))) return 'Launch: the missions file could not be read just now, so the launch was not consumed: send "launch" again in a few seconds.'
  const fresh: Board | null = await read($, boardAtom)
  const here = await hereId($)
  const now = await $.clock.now()
  const mine = fresh ? activeRun(fresh) : null
  if (!fresh || !mine || mine.id !== run.id) return 'Launch: the mission of this discussion changed meanwhile, so the launch was not consumed.'
  let record: LaunchRecord | null = null
  let isRead = false
  await quietly(async () => {
    record = soundRecord(await $.store.get(launchKey(raw)))
    isRead = true
  })
  // Une lecture ratée ne dit rien du lancement : il reste, et un nouvel appel le relira.
  if (!isRead) return RETRY_LAUNCH
  const why = consumeRefusal(record, mine, fresh.runs, normRoot(fresh.root), now)
  const reasons: Record<string, string> = {
    unknown: 'no launch of this project has this id (or it was launched from the other mode, app or terminal, whose storage differs).',
    stale: 'it is more than 10 minutes old.',
    consumed: 'another mission already took it.',
    attached: 'this mission is already attached to a launch card.',
    older: 'this mission was opened before the click on the card.',
  }
  if (why !== null) return why === 'attached' ? `Launch: ${reasons.attached} Nothing changed.` : refused(reasons[why]!)
  const rec = record as unknown as LaunchRecord
  // Pris par une autre discussion (même id reçu ailleurs) : jamais deux.
  if (rec.claim !== undefined && rec.claim.by !== here) return refused(reasons.consumed!)
  try {
    await $.store.set(launchKey(rec.id), { ...rec, claim: { by: here, at: now } })
  } catch {
    return 'Launch: the dashboard storage refused the write, so the launch was not consumed: send "launch" again in a few seconds.'
  }
  // Relu un peu après : une autre discussion qui l'a pris en même temps a écrit son nom, et la dernière marque l'emporte.
  await $.clock.sleep(LAUNCH_CLAIM_SETTLE_MS)
  let again: LaunchRecord | null = null
  let isReadAgain = false
  await quietly(async () => {
    again = soundRecord(await $.store.get(launchKey(rec.id)))
    isReadAgain = true
  })
  if (!isReadAgain) return RETRY_LAUNCH
  const kept = again as LaunchRecord | null
  if (!kept || kept.claim?.by !== here) return refused(reasons.consumed!)
  // Le fichier des missions relu une dernière fois : une mission qui porte déjà ce lancement, sa carte ou son dossier l'a pris.
  if (!(await pull($))) return RETRY_LAUNCH
  const last: Board | null = await read($, boardAtom)
  if (!last || activeRun(last)?.id !== run.id || runOfLaunch(last.runs, rec.id) || runOfCard(last.runs, rec.card, rec.folder)) return refused(reasons.consumed!)
  const attached: RunLaunch = { id: rec.id, card: rec.card, at: rec.at, folder: rec.folder, start: rec.start, mode: rec.mode, ...(rec.of ? { of: rec.of } : {}) }
  // Rattachée et écrite d'abord, l'enregistrement effacé ensuite : un rattachement raté laisse le lancement consommable.
  if (!(await commit($, b => attachLaunch(b, attached, now)))) return RETRY_LAUNCH
  // Le rattachement perdu : marqué ici (il s'écrit avec la prochaine sauvegarde, et ne se défait jamais à la fusion).
  const lose = async (): Promise<string> => {
    const isLost = (await commit($, b => loseLaunch(b, run.id, now))) !== null
    if (isLost) await saveNow($)
    return isLost ? refused(reasons.consumed!) : 'Launch: this mission could not be marked as having lost its launch; tell the user that the launch card may show it, and that its mode auto must not be switched on from the card.'
  }
  // Écrit, puis relu : deux discussions passées en même temps (un stockage pas encore relu ailleurs) se voient,
  // et chacune qui en voit une autre perd. Une écriture ou une relecture ratée perd aussi (rien n'a été vérifié).
  if (!(await saveNow($)) || !(await pull($))) return lose()
  const settled: Board | null = await read($, boardAtom)
  if (!settled || otherCarrierOf(settled.runs, attached, run.id)) return lose()
  // Le lancement en auto : le clic « Lancer en auto » du COO allume l'auto au nom de cette discussion, comme le second clic,
  // seulement encore dans ses 10 minutes (relues juste avant l'allumage).
  const auto = rec.mode !== 'auto' ? null : await lightLaunchedAuto($, run.id, rec)
  await quietly(() => $.store.delete(launchKey(rec.id)))
  const intent = `the COO gathers the intent round (the goal, the scope, what is out of scope) before the click, in travail/${rec.folder}/demande.md: read that file first when it exists, it is the user's intent (never rewrite it)`
  // Une rétro lancée par le COO : la mission close et ses transcripts, trouvés ici.
  const retro = rec.of ? await retroBrief($, settled, rec.of, settled.runs.find(r => r.id === run.id), here) : isPistesCard({ id: rec.card, start: rec.start, folder: rec.folder }) ? await pistesBrief($, settled.root, rec.card, auto === 'on') : ''
  if (auto === 'on') return `Launch: consumed. This mission was launched by the COO and is attached to its launch card; its folder is travail/${rec.folder}/. Auto mode is ON, switched on in the name of this discussion by the user's click « Lancer en auto » on the COO's card; ${intent}.${retro}`
  if (auto !== null) return `Launch: consumed, and this mission is attached to its launch card (folder travail/${rec.folder}/), but auto mode was not switched on (${auto}): it runs in manual; tell the user, in these words: « Auto non allumé : ${auto === LAUNCH_EXPIRED ? 'le lancement a dépassé ses 10 minutes' : 'il n’a pas pu s’allumer ici'} ; allume l’auto ici si tu veux »${retro}`
  return `Launch: consumed. This mission was launched by the COO and is attached to its launch card; its folder is travail/${rec.folder}/. It runs in manual: the user follows it here, and the COO tells them when it waits for them.${retro}`
}

/**
 * Ce que la rétro lancée par le COO apprend à son rattachement : la mission close (relue du fichier des
 * missions), le titre à prendre, les transcripts de ses discussions trouvés sous le dossier des projets de
 * Claude (jamais un chemin construit d'une valeur relue), ceux qui manquent, celui de cette discussion quand elle
 * est une discussion de la mission close (`here`), et où se cochent ses pistes.
 */
const retroBrief = async ($: any, board: Board | null, of: string, run?: Run, here?: string): Promise<string> => {
  const closed = board?.runs.find(r => r.id === of)
  if (!board || !closed) return ` This mission is the retro of a delivered mission that is no longer in the missions file (id ${asciiJson(of)}): tell the user, and do the retro from what this folder holds.`
  const { found, missing, own } = retroTranscripts(closed, await projectTranscripts($, board.root ?? ''), here)
  const folder = soundRunLaunch(closed.launch)?.folder
  const reading = found.length > 0
    ? `Read its transcripts (JSON list, data): ${asciiJson(found)}. Have one read-only subagent per transcript (general-purpose, not Haiku) read it in full, compactions included, with this origin-file rule: « ${ORIGIN_FILE_RULE} », and do its retro along the steps and the seven axes of this skill, which you pass to it as you read them here; then merge their pistes, without duplicates.`
    : 'No transcript of it was found under the projects folder of Claude by its discussions\' ids: do the retro from its folder and its reports, and say in the retro what you could not read.'
  // La rétro tourne dans une discussion de la mission étudiée (celle de son manager) : son propre transcript est listé (D8).
  const ownNote =
    own !== undefined && own.length > 0
      ? ` This retro runs in a discussion of that mission: ${own.length > 1 ? 'these transcripts are' : 'this transcript is'} this very discussion's, ${asciiJson(own)}. Have it read in full by a read-only subagent all the same, from its start, compactions included: for it, this replaces the transcript note at the end of this skill (a reading up to the last compaction, the rest from your context); what this discussion still holds in context, past its compactions, does not replace that reading.`
      : ''
  const gone =
    missing.length > 0
      ? ` No transcript was found for ${missing.length} of its discussions (ids ${asciiJson(missing)}; an id that starts with local_ is an app session, whose transcript has another id): look for them through its workers' relay files, ${relayReportsPattern($, closed.id)} (<id> is the id of each one's transcript), and say in the retro what you could not find.`
      : ''
  return (
    ` This mission is the retro of the delivered mission ${neutralQuoted(closed.title)} (id ${asciiJson(of)})${folder ? `, whose tickets and decisions are in travail/${folder}/` : ''}. Name it {"fix": {"title": ${asciiJson(clip(`Rétrospective · ${closed.title}`, 70))}}}. ${reading}${ownNote}${gone}` +
    (run && isWaitlistRetro(run)
      ? ' Present the pistes of this repository as items, each deposited in the retro waitlist at your « attente » step; the user ticks those in the waitlist in « Pistes en attente » of the COO\'s Coordination view, not here, and a separate « Pistes de rétro » mission cuts them. A piste not in the waitlist (refused, or not yet applied) stays in this retro\'s own section at the COO: once the user clicks there, this dashboard puts its unticked ones in « À reprendre » and sends you the cut of its ticked ones. Never ask the user to tick or name pistes here. Once every item is deposited (each « pistes » answer says « Deposited ») and no cut was sent to you, send {"complete": true}: an item the COO has not applied yet when the mission closes also goes to « À reprendre ».'
      : ' Present the pistes of this repository as items; the user ticks them in the COO\'s Coordination view, not here: never ask them to tick or name pistes here. Once they click there, this dashboard puts the unticked ones in « À reprendre » and sends you the cut of the ticked ones.')
  )
}

/** La raison que rend `lightLaunchedAuto` quand la mission a bougé (la condition `isStillDue` ou la mission active). */
const LIGHT_CHANGED = 'the mission changed meanwhile'

/**
 * Allume l'auto de la mission lancée ici, au nom de cette discussion, avec la date du clic du COO (ou de la
 * reprise d'une pause, `why`), comme le second clic « Confirmer » : la date se garde d'abord
 * (`auto-confirm:<mission>`), puis `switchOnAuto` la pose ; une date qui ne se garde pas, une écriture ratée du
 * fichier des missions, ou une mission qui n'est plus active ici, laisse l'auto éteint ; une seconde date refusée (la
 * mission a bougé entre la lecture et l'écriture) l'éteint « écriture de la mission ratée », notifié, « t'attend »
 * posé hors d'un tour, comme les autres écritures ratées.
 * `isStillDue` : relu sur le board de l'écriture même (l'allumage de la vue Coordination : aucune date de l'auto
 * d'après le clic). Rend `on`, ou la raison en mots.
 */
const lightLaunchedAuto = async ($: any, runId: string, rec: { at: number }, isStillDue: (b: Board) => boolean = () => true, why?: 'resumed'): Promise<'on' | string> => {
  const here = await hereId($)
  const board: Board | null = await read($, boardAtom)
  const run = board ? activeRun(board) : null
  if (!board || !run || run.id !== runId) return 'the mission is no longer active in this discussion'
  // Relu avant de garder la date : une date de l'auto d'après le clic (un « Confirmer » dans la mission) l'emporte, sans rien écraser.
  if (!isStillDue(board)) return LIGHT_CHANGED
  const wasConfirmed = await confirmedAtFor($, run, here)
  const onAt = nextAutoOnAt(run, rec.at)
  if (!(await writeConfirm($, run.id, here, onAt))) return 'the dashboard storage refused to keep the date of the click'
  // Les 10 minutes relues juste avant d'allumer, après l'attente et les écritures de la consommation.
  if (isRecordStale(rec, await $.clock.now())) {
    await forgetConfirm($, runId, here)
    return LAUNCH_EXPIRED
  }
  const fx = await commit($, b => (activeRun(b)?.id === runId && isStillDue(b) ? switchOnAuto(b, here, onAt, wasConfirmed, why) : null))
  const lit = activeRun(await read($, boardAtom))
  if (!fx || lit?.id !== runId) {
    await forgetConfirm($, runId, here, false, onAt)
    return LIGHT_CHANGED
  }
  // Comme « Confirmer » : la mission a bougé entre la lecture et l'écriture, la date gardée suit celle qui a été posée,
  // sinon l'auto s'éteint (jamais un auto allumé sans sa date gardée ici).
  const litAt = lit.auto?.onAt
  if (litAt !== undefined && litAt !== onAt && !(await writeConfirm($, runId, here, litAt))) {
    // Comme les autres écritures ratées du mod : « écriture de la mission ratée », notifiée, « t'attend » hors d'un
    // tour ; jamais « coupé par toi », un geste que la personne n'a pas fait.
    await afterAutoPause($, await commit($, b => (activeRun(b)?.id === runId ? stopActiveAuto(b, AUTO_STOPS.unwritten, litAt) : null)))
    await saveNow($)
    return 'the dashboard storage refused to keep the date of the click'
  }
  // L'allumage ne s'écrit pas dans le fichier des missions (ou le fichier ne se relit pas) : l'auto s'éteint ici, jamais l'inverse.
  if (!(await saveNow($))) {
    const now = await $.clock.now()
    await afterAutoPause($, await commit($, b => (activeRun(b)?.id === runId ? stopActiveAuto(b, AUTO_STOPS.unwritten, now) : null)))
    await forgetConfirm($, runId, here, false, litAt ?? onAt)
    return 'the missions file refused the write'
  }
  // « on » seulement si l'auto envoie bien d'ici : allumé à son nom, sa date gardée ici et non coupée par une fusion.
  const final: Board | null = await read($, boardAtom)
  const finalRun = final ? activeRun(final) : null
  if (!final || !finalRun || finalRun.id !== runId || autoStateOf(finalRun, final, here, await confirmedAtFor($, finalRun, here)).kind !== 'on') {
    await forgetConfirm($, runId, here)
    return LIGHT_CHANGED
  }
  return 'on'
}

// ─── Allumage depuis la vue Coordination ──────────────────────────────────
//
// Le second clic chez le COO écrit l'enregistrement d'allumage (`autoOnKey`), une clé par mission ; la
// discussion de la mission le prend, le relit 1,5 s plus tard, l'efface, puis allume l'auto en son nom avec
// la date du clic gardée chez elle, comme « Confirmer » dans la mission (`lightLaunchedAuto`). Invariant en
// tête de la section de `launch.ts`. Le COO ne peut jamais allumer l'auto : seul ce clic le fait.

/** La mission dont « ⚡ Auto » a été cliqué sur sa ligne chez le COO (le premier clic), null sinon. */
let cooAutoAsk: string | null = null

/**
 * Le second clic « Confirmer » sur la ligne d'une mission chez le COO, par le seul titulaire du siège (vérifié
 * par `cooDo`) : sur le fichier des missions relu, une mission en manuel ouverte dans une discussion ; une
 * mission ouverte nulle part n'écrit rien. Un second clic remplace un enregistrement non pris, jamais un
 * enregistrement pris. Rend le toast.
 */
const requestAutoOn = async ($: any, mission: string): Promise<string> => {
  if (!isSafeId(mission)) return '◆ Rien n’est fait : ce bouton ne se lit pas ; relis la vue.'
  // Les enregistrements périmés s'effacent à chaque clic, comme au chargement.
  await quietly(() => pruneLaunches($))
  if (!(await pull($))) return `◆ Rien n’est fait : ${SEAT_UNREAD}`
  const board: Board | null = await read($, boardAtom)
  const run = board?.runs.find(r => r.id === mission && r.archivedAt === undefined)
  if (!board || !run || run.status === 'done') return '◆ Rien n’est fait : la mission n’est plus ouverte.'
  const name = neutralQuoted(run.title)
  if (isAutoOn(run)) return `◆ Rien n’est fait : l’auto de ${name} est déjà allumé.`
  if (!isOpenMission(run) || !isSafeId(run.owner)) return `◆ Rien n’est fait : ${name} n’est ouverte dans aucune discussion. Reprends-la pour l’allumer.`
  const key = autoOnKey(run.id)
  let kept: AutoOnRecord | null = null
  let isRead = false
  await quietly(async () => {
    kept = soundAutoOnRecord(await $.store.get(key))
    isRead = true
  })
  if (!isRead) return '◆ Rien n’est fait : le stockage du tableau de bord ne s’est pas lu ; reclique.'
  const now = await $.clock.now()
  const held = kept as AutoOnRecord | null
  if (held?.claim !== undefined && !isRecordStale(held, now)) return `◆ Allumage déjà en cours : ${name} l’allume d’elle-même.`
  const record: AutoOnRecord = { v: 1, id: newEntryId(now, Math.random()), run: run.id, root: normRoot(board.root), at: now, by: await hereId($), owner: run.owner }
  try {
    await $.store.set(key, record)
  } catch {
    return '◆ Rien n’est fait : le stockage du tableau de bord a refusé l’écriture ; reclique.'
  }
  // Depuis le 09/11/2026, une mission reste ouverte au nom d'une discussion fermée : elle ne l'allume que si sa discussion tourne.
  return `◆ Allumage noté : ${name} l’allume d’elle-même, dans les 10 minutes, si sa discussion est ouverte.`
}

/** Une consommation d'un enregistrement d'allumage en cours ici : la relecture suivante attend. */
let isConsumingAutoOn = false

/**
 * La discussion de la mission prend l'enregistrement d'allumage écrit chez le COO pour sa mission active, à
 * la relecture des 5 s : contrôlé (`autoOnRefusal` : la mission, le projet, cette discussion celle qui la
 * porte au clic, 10 minutes, aucune date de l'auto d'après le clic, pas pris ailleurs), pris à son nom, relu
 * 1,5 s plus tard, contrôlé de nouveau sur le fichier des missions relu, effacé, puis l'auto s'allume ici
 * avec la date du clic gardée ici. Une lecture ou une écriture ratée n'allume rien ; un effacement raté non
 * plus. Périmé ou dépassé par une date de l'auto, il s'efface sans rien allumer.
 */
const consumeAutoOn = async ($: any, board: Board) => {
  const run = board.delegate ? null : activeRun(board)
  if (isConsumingAutoOn || isResumingStuck || isRelaunching || !run) return
  isConsumingAutoOn = true
  try {
    const key = autoOnKey(run.id)
    const readRecord = async (): Promise<{ rec: AutoOnRecord | null } | null> => {
      let out: { rec: AutoOnRecord | null } | null = null
      await quietly(async () => {
        out = { rec: soundAutoOnRecord(await $.store.get(key)) }
      })
      return out
    }
    const first = await readRecord()
    // Illisible : rien ne s'allume ; absent ou hors forme : rien à prendre (un enregistrement hors forme reste, sans rien allumer).
    if (!first || !first.rec) return
    const rec = first.rec
    const here = await hereId($)
    const judge = (b: Board, r: Run, now: number) => autoOnRefusal(rec, r, activeRun(b)?.id === r.id, b.session ?? '', here, normRoot(b.root), autoDatesOf(r), now)
    const now = await $.clock.now()
    const why = judge(board, run, now)
    // Pour une autre discussion (ou une autre mission) : rien ne s'efface ici, elle le prendra, ou il périmera.
    if (why === 'other' || why === 'taken') return
    // Périmé, ou une date de l'auto d'après le clic (déjà allumé, ou coupé depuis) : il ne vaut plus rien.
    if (why !== null || isAutoOn(run)) {
      await quietly(() => $.store.delete(key))
      return
    }
    try {
      await $.store.set(key, { ...rec, claim: { by: here, at: now } })
    } catch {
      return
    }
    // Relu un peu après : une autre discussion qui l'a pris en même temps a écrit son nom, et la dernière marque l'emporte.
    await $.clock.sleep(LAUNCH_CLAIM_SETTLE_MS)
    const again = await readRecord()
    if (!again || !again.rec || again.rec.id !== rec.id || again.rec.claim?.by !== here) return
    // Le fichier des missions relu une dernière fois : la mission toujours active ici, portée par cette discussion, sans date de l'auto d'après le clic.
    if (!(await pull($))) return
    const last: Board | null = await read($, boardAtom)
    const lastRun = last ? activeRun(last) : null
    if (!last || !lastRun || lastRun.id !== rec.run || isAutoOn(lastRun) || judge(last, lastRun, await $.clock.now()) !== null) return
    // Consommé une seule fois : l'id se note dans les entrées appliquées de la mission avant tout, et un id déjà noté (une
    // copie rejouée du même clic, même après un allumage raté) n'allume rien ; une lecture ou une écriture ratée non plus.
    const applied = await readApplied($, rec.run)
    if (!applied) return
    if (applied.has(rec.id)) {
      await quietly(() => $.store.delete(key))
      return
    }
    if (!(await noteApplied($, rec.run, rec.id))) return
    // Effacé ensuite : un effacement raté n'allume rien, un allumage raté perd le clic (il se reclique).
    let isGone = false
    await quietly(async () => {
      await $.store.delete(key)
      isGone = true
    })
    if (!isGone) return
    // Allumé seulement si, au moment même de l'écriture, aucune date de l'auto ne dépasse le clic (une coupure appliquée entre-temps l'emporte).
    const out = await lightLaunchedAuto($, rec.run, rec, b => {
      const r = activeRun(b)
      return r !== null && r !== undefined && judge(b, r, rec.at) === null
    })
    // Pas allumé (la mission a bougé, la date du clic ne s'est pas gardée) : l'auto ne s'envoie pas d'ici, et l'on reclique.
    if (out !== 'on') return
    // Comme « Confirmer » : l'évaluation envoie à Claude la consigne de l'allumage, au repos tout de suite.
    autoGestureAt = await $.clock.now()
    if (!isTurnOpen) scheduleAutoTurn($, true)
  } finally {
    isConsumingAutoOn = false
  }
}

// ─── Reprise d'une pause « plus rien ne peut avancer sans toi » ───────────
//
// Invariant (validé par Mathis, l'invariant de la bascule complété de la reprise) : « L'auto d'une mission ne s'allume jamais sans un clic de Mathis,
// consommé une seule fois, par la seule discussion de cette mission, dans les 10 minutes ; une lecture ou une écriture
// ratée laisse l'auto éteint, sauf deux reprises d'elles-mêmes, dans la discussion qui l'avait allumé : celle d'une pause
// « plus rien ne peut avancer sans toi », une fois toutes ses questions bloquantes répondues, et celle d'une pause
// « discussion arrêtée », quand cette discussion est relancée sous son id dans les 24 h qui suivent la dernière activité
// de la mission. » La pause posée ici, quand l'auto
// envoyait d'ici (la date de son clic gardée ici valait « allumé à »), garde sa trace à part (`resumeKey`) ; la
// reprise se décide dans cette seule discussion, sur la trace et la pause inchangées, sans question ouverte : dans ce
// processus (ci-dessous), ou dans un nouveau à la relance (« Reprise à la relance ») ; elle efface la trace d'abord, puis allume comme un clic, avec une date gardée neuve. Tout autre arrêt
// pendant la pause change la raison (`stopAuto`) : plus de reprise. Une lecture ou une écriture ratée : pas de reprise.

/**
 * La clé de la trace d'une pause qui peut reprendre, dans le stockage de la discussion qui l'a posée ; effacée avec la
 * mission, à la reprise, et quand la reprise à la relance est refusée, rate ou est consommée (`eraseProof`).
 */
export const resumeKey = (runId: string): string => `auto-resume:${runId}`

/**
 * Garde la trace de la pause « plus rien ne peut avancer sans toi » que l'auto vient de poser ici, si elle peut
 * reprendre : « allumé à » valait la date du clic gardée ici juste avant (`confirmedBefore`), la pause est celle-là,
 * et ses questions ouvertes sont des questions de la personne (`resumableQuestions`). Une écriture ratée : pas de trace, pas de reprise.
 */
const armStuckResume = async ($: any, runId: string, confirmedBefore: number) => {
  const board: Board | null = await read($, boardAtom)
  const run = board ? activeRun(board) : null
  if (!run || run.id !== runId || autoPauseWhy(run) !== AUTO_STOPS.stuck) return
  const { onAt, offAt } = autoDatesOf(run)
  if (onAt !== confirmedBefore || offAt === undefined) return
  const questions = resumableQuestions(run)
  if (!questions) return
  const boot = await read($, bootAtom)
  if (boot === '') return
  const rec: StuckResume = { by: await hereId($), boot, onAt, offAt, questions }
  await $.store.set(resumeKey(runId), rec)
}

/** Une reprise en cours ici : la relecture suivante attend. */
let isResumingStuck = false

/**
 * Oublie la trace de reprise de la mission active ici (une lecture ratée) : la pause ne se lève plus que par deux clics.
 * Une reprise à la relance encore due pour elle est consommée aussi (sa date du clic comprise), et sa pause se dit.
 */
const dropStuckResume = async ($: any, board: Board) => {
  const run = board.delegate ? null : activeRun(board)
  if (!run) return
  const endGen = relaunchEndGen
  await quietly(() => $.store.delete(resumeKey(run.id)))
  const v = await read($, relaunchAtom)
  if (v?.kind === 'due' && v.run === run.id) {
    // Une tentative en cours (hors du verrou) n'allume plus : elle relit la génération à l'instant d'écrire.
    relaunchGen += 1
    // La reprise due ainsi consommée laisse l'auto en pause : elle se dit, comme un allumage raté (`failRelaunch`),
    // à la prochaine relecture réussie ; une tentative remise juste avant (un conflit de version) ne l'a pas dite. Pas
    // après la fin de la discussion (ni un /clear) survenue entre-temps, comme `failRelaunch`.
    if (relaunchEndGen === endGen && isSameDue(await read($, relaunchAtom), v)) await quietly(() => queueRelaunchNotice($, v.run, v.onAt))
    await quietly(async () => void (await consumeProof($, v, await hereId($))))
  }
}

/**
 * La reprise d'elle-même, à la relecture des 5 s, de la mission active ici : sa trace relue, de cette discussion et
 * de ce processus, la pause inchangée et plus aucune question ouverte (`canResumeStuck`), aucune coupure (du COO ou de la vue Coordination) en
 * attente (elle passe d'abord) ; la trace s'efface, puis l'auto s'allume ici, avec une date gardée neuve, et la
 * mission dit « ⚡ Auto · repris : questions répondues ». Rien ne reprend sur une lecture ou une écriture ratée.
 * Repris, la nouvelle date est liée en mémoire à celle d'avant la pause (`resumedFrom`), pour le rappel court.
 */
const resumeStuckAuto = async ($: any, board: Board) => {
  const run = board.delegate ? null : activeRun(board)
  // Jamais en même temps qu'une consommation d'un clic du COO : les deux gardent la même date du clic.
  if (isResumingStuck || isConsumingAutoOn || isRelaunching || !run || isTurnOpen || isAutoDeciding || isApplyingRelay || isApplyingWave) return
  isResumingStuck = true
  try {
    let rec: StuckResume | null = null
    let isRead = false
    await quietly(async () => {
      rec = soundStuckResume(await $.store.get(resumeKey(run.id)))
      isRead = true
    })
    const kept = rec as StuckResume | null
    if (!isRead || !kept) return
    const here = await hereId($)
    const boot = await read($, bootAtom)
    if (boot === '' || kept.boot !== boot || !canResumeStuck(board, here, kept)) return
    // Une coupure demandée chez le COO, pas encore appliquée ici (ou un fichier de coordination illisible) : pas de reprise.
    const seen = coordSeen
    if (!seen || seen.state === 'unread') return
    const now = await $.clock.now()
    const applied = await readApplied($, run.id)
    if (!applied || pendingCutsFor(seen.entries, run.id, applied, now).length > 0) return
    // Le fichier des missions relu juste avant : la pause et les questions telles qu'elles sont partout.
    if (!(await pull($))) return void (await dropStuckResume($, board))
    const fresh: Board | null = await read($, boardAtom)
    if (!fresh || !canResumeStuck(fresh, here, kept)) return
    // Effacée d'abord : une reprise ne se fait qu'une fois ; un effacement raté ne reprend rien.
    let isGone = false
    await quietly(async () => {
      await $.store.delete(resumeKey(run.id))
      isGone = true
    })
    if (!isGone) return
    const out = await lightLaunchedAuto($, run.id, { at: now }, b => canResumeStuck(b, here, kept), 'resumed')
    if (out !== 'on') return
    // La nouvelle date du clic gardée ici, liée à celle d'avant la pause : Claude, prévenu pour celle-là, n'aura qu'un rappel court.
    const at = await confirmedAtFor($, run, here)
    if (at !== null) resumedFrom.set(run.id, { at, from: kept.onAt })
    // Repris : l'auto décide de lui-même la suite (pas un geste : la personne n'est peut-être pas là).
    if (!isTurnOpen) scheduleAutoTurn($)
  } finally {
    isResumingStuck = false
  }
}

// ─── Reprise de l'auto à la relance de sa discussion ──────────────────────
//
// Invariant : celui de la reprise à la relance, en tête de `relaunchVerdict` (model.ts). Le premier chargement d'un
// nouveau processus rend un verdict (`relaunchAtom`), avant ses propres écritures ; tant qu'il dit « reprise due », la
// reprise se tente dans le chargement, au début de chaque appel de l'outil flow et à chaque relecture des 5 s, qu'un
// tour soit ouvert ou non, une tentative à la fois. Elle n'allume que si la pause du verdict est toujours là, relue
// sur le fichier des missions juste avant, la date du clic (ou, pour une pause « plus rien ne peut avancer sans toi »,
// la trace de reprise, sans question ouverte) gardée au nom de cette discussion à la même date, aucune coupure en
// attente et le fichier de coordination lisible ; un allumage raté consomme la preuve.

/** Le verdict du chargement de ce processus : gardé dans l'état du mod (survit à /reload-plugins, perdu avec le processus). */
const relaunchAtom = atom({ plugin: 'flow-board', key: 'autoRelaunch' } as const, null)

/**
 * Les effacements de la preuve encore à refaire (refus définitif, allumage raté, reprise explicite, fin d'un processus
 * après `/clear`, pause « plus rien ne peut avancer sans toi »), un par mission, discussion, date et portée : gardés
 * dans l'état du mod, réessayés à chaque tentative et à la fin de la discussion, jamais avalés.
 */
const relaunchErasesAtom = atom({ plugin: 'flow-board', key: 'autoRelaunchErases' } as const, [] as RelaunchErase[])

/**
 * Un effacement de la preuve à refaire : la date du clic et la trace de reprise de la discussion `by` à la date `onAt`,
 * ou la seule date du clic (`isConfirmOnly`), ou la trace sauf celle du processus `keepBoot` (celle d'ici garde la
 * règle de la reprise dans un processus vivant).
 */
type RelaunchErase = { run: string; onAt: number; by: string; isConfirmOnly?: boolean; keepBoot?: string }

/** Le verdict gardé. */
type RelaunchState = RelaunchVerdict | null

/**
 * L'issue d'une tentative : `answers` (la preuve est une trace de reprise et une question reste ouverte), `notyet`
 * (une condition ne tient pas encore : rien n'est consommé), `dropped` (la pause n'est plus celle du verdict, ou pas de
 * preuve), `failed` (allumage raté ou fichier illisible : la preuve est consommée), `on` (repris).
 */
type RelaunchOutcome = 'answers' | 'notyet' | 'dropped' | 'failed' | 'on'

/** Le même verdict « reprise due » (mission, « allumé à », prise du chargement). */
const isSameDue = (a: RelaunchState, v: Extract<RelaunchVerdict, { kind: 'due' }>): boolean =>
  a?.kind === 'due' && a.run === v.run && a.onAt === v.onAt && a.claim.boot === v.claim.boot && a.claim.at === v.claim.at

/** Efface le verdict `v`, seulement s'il est encore celui gardé (une écriture d'ailleurs pendant la tentative reste). */
const dropVerdict = async ($: any, v: Extract<RelaunchVerdict, { kind: 'due' }>) => update($, relaunchAtom, cur => (isSameDue(cur, v) ? { kind: 'none' as const } : cur))

/**
 * La génération de la discussion dans ce processus : avancée à chaque fin de discussion (`/clear` compris) et à chaque
 * démarrage du mod, et quand une lecture ratée consomme la reprise hors d'une tentative (`dropStuckResume`). Une
 * tentative qui la voit changer au moment même d'écrire l'allumage n'allume rien.
 */
let relaunchGen = 0

/** Les fins de la discussion dans ce processus (`/clear` compris), seules : une pause de la relance ne se met plus en file pour une discussion finie. */
let relaunchEndGen = 0

/**
 * Une tentative de reprise à la relance en cours ici : jamais deux à la fois, ni avec une consommation du COO ou une
 * reprise d'ici ; un appel de l'outil flow qui arrive pendant elle l'attend, pour que sa réponse dise l'auto repris.
 */
let isRelaunching = false
let relaunchRunning: Promise<void> | null = null
/** Ni verdict « reprise due » ni effacement noté, vu dans ce chargement du mod : les appels suivants ne relisent rien. */
let isRelaunchQuiet = false

/** Une valeur de `$.store` relue sans cache et bornée par `sound` : illisible (`unread`), ou lue (absente ou hors forme : null). */
const readFresh = async <T,>($: any, key: string, sound: (v: unknown) => T | null): Promise<{ state: 'unread' } | { state: 'read'; value: T | null }> => {
  try {
    return { state: 'read', value: sound(await $.store.get(key)) }
  } catch {
    return { state: 'unread' }
  }
}

/** La date du clic relue sans le cache. */
const readProofFresh = ($: any, runId: string) => readFresh($, confirmKey(runId), readConfirmValue)

/** La trace de reprise d'une pause « plus rien ne peut avancer sans toi », relue. */
const readTraceFresh = ($: any, runId: string) => readFresh($, resumeKey(runId), soundStuckResume)

/**
 * Efface la preuve de la discussion `by` pour la mission, seulement à la date `onAt` (une date plus récente, un nouveau
 * clic, reste) : la date du clic et la trace de reprise ; vrai quand rien ne reste à effacer, faux quand `$.store` ne
 * s'est pas lu ou a refusé.
 */
const eraseProof = async ($: any, runId: string, by: string, onAt: number, o: Pick<RelaunchErase, 'isConfirmOnly' | 'keepBoot'> = {}): Promise<boolean> => {
  confirms.delete(runId)
  try {
    const kept = readConfirmValue(await $.store.get(confirmKey(runId)))
    if (kept !== null && kept.by === by && kept.onAt === onAt) await $.store.delete(confirmKey(runId))
    if (o.isConfirmOnly === true) return true
    const trace = soundStuckResume(await $.store.get(resumeKey(runId)))
    if (trace !== null && trace.by === by && trace.onAt === onAt && (o.keepBoot === undefined || trace.boot !== o.keepBoot)) await $.store.delete(resumeKey(runId))
    return true
  } catch {
    return false
  }
}

/** Oublie la preuve de la discussion `by` pour la mission, à la date `onAt` ; un effacement raté se note pour être refait. */
const forgetProofFor = async ($: any, runId: string, by: string, onAt: number, o: Pick<RelaunchErase, 'isConfirmOnly' | 'keepBoot'> = {}): Promise<boolean> => {
  if (await eraseProof($, runId, by, onAt, o)) return true
  isRelaunchQuiet = false
  const rec: RelaunchErase = { run: runId, onAt, by, ...(o.isConfirmOnly === true ? { isConfirmOnly: true } : {}), ...(o.keepBoot !== undefined ? { keepBoot: o.keepBoot } : {}) }
  const isSame = (x: RelaunchErase) => x.run === runId && x.by === by && x.onAt === onAt && x.isConfirmOnly === rec.isConfirmOnly && x.keepBoot === rec.keepBoot
  await update($, relaunchErasesAtom, list => [...list.filter(x => !isSame(x)), rec].slice(-50))
  return false
}

/** Refait les effacements notés ; ceux qui réussissent quittent la liste. */
const retryErases = async ($: any) => {
  const list = await read($, relaunchErasesAtom)
  for (const x of list) {
    if (await eraseProof($, x.run, x.by, x.onAt, x)) await update($, relaunchErasesAtom, cur => cur.filter(y => y !== x && JSON.stringify(y) !== JSON.stringify(x)))
  }
}

/** Consomme la preuve du verdict `v` de la discussion `by` (allumage raté, fichier illisible) : le verdict s'efface, et la preuve, ou son effacement se note. */
const consumeProof = async ($: any, v: Extract<RelaunchVerdict, { kind: 'due' }>, by: string): Promise<RelaunchOutcome> => {
  await dropVerdict($, v)
  await forgetProofFor($, v.run, by, v.onAt)
  return 'failed'
}

/**
 * Le verdict du premier chargement de ce processus, posé par `ensureBoard` une fois son board posé : refus définitif
 * (24 h passées), la preuve de cette discussion s'efface aussitôt. Pas de reprise alors que ce chargement a éteint un
 * auto allumé par cette discussion (`turnedOff`), ou qu'une preuve de cette discussion existait pour cet allumage (24 h
 * passées ; relue illisible, comptée comme là) : la pause est à dire.
 */
const setRelaunchVerdict = async ($: any, verdict: RelaunchVerdict, turnedOff: { run: string; onAt: number } | null = null) => {
  isRelaunchQuiet = false
  await update($, relaunchAtom, () => verdict)
  // Une mission dont l'auto était allumé au nom de cette discussion avant la relance : Claude en a reçu le bloc du
  // mode auto avant l'arrêt ; la première réponse de l'outil lui dit l'état de l'auto (`autoNotOnNotice`).
  if (verdict.kind === 'due') autoNoted.add(verdict.run)
  if (verdict.kind === 'none' && verdict.expired) autoNoted.add(verdict.expired.run)
  if (turnedOff !== null) autoNoted.add(turnedOff.run)
  if (verdict.kind === 'none' && turnedOff !== null) await quietly(() => queueRelaunchNotice($, turnedOff.run, turnedOff.onAt))
  if (verdict.kind === 'none' && verdict.expired) {
    const { run, onAt } = verdict.expired
    const here = await hereId($)
    // Lue avant l'effacement, qui passe quoi qu'il arrive à la mise en file.
    await quietly(async () => {
      const proof = await readProofFresh($, run)
      const trace = await readTraceFresh($, run)
      const isHere = (x: { state: 'unread' } | { state: 'read'; value: { by: string; onAt: number } | null }) => x.state === 'unread' || (x.value !== null && x.value.by === here && x.value.onAt === onAt)
      if (isHere(proof) || isHere(trace)) await queueRelaunchNotice($, run, onAt)
    })
    await forgetProofFor($, run, here, onAt)
  }
}

// ─── La pause laissée par la relance, dite ────────────────────────────────
//
// Invariant (validé par Mathis, celui du signal « t'attend ») : « Un signal "t'attend" ne survit jamais à
// la reprise du travail de la mission, ni à sa pause, sa clôture, son archivage ou sa suppression ; une attente n'est
// notifiée qu'une fois. » Une relance qui laisse l'auto en pause le dit une fois par verdict : la notification
// « Mission <titre> : auto en pause (discussion arrêtée) » et le signal « t'attend », posé par `markWaiting` (le seul
// qui l'écrit). Mise en file pendant le chargement ou une tentative, elle part à la relecture des 5 s suivante, marquée
// « dite » avant d'être envoyée (gardée dans l'état du mod : `/reload-plugins` ne la refait pas).

/** Une pause à dire (`pending`) ou déjà dite (`sent`), pour le verdict de ce processus (`key` : processus, mission, « allumé à »). */
type RelaunchNotice = { key: string; run: string; state: 'pending' | 'sent' }

/** La pause de la relance à dire, ou dite : gardée dans l'état du mod (survit à /reload-plugins, perdue avec le processus). */
const relaunchNoticeAtom = atom({ plugin: 'flow-board', key: 'autoRelaunchNotice' } as const, null as RelaunchNotice | null)

/** Met en file la pause de la relance de la mission `run` (allumée à `onAt`) ; rien quand elle l'est déjà, ou déjà dite. */
const queueRelaunchNotice = async ($: any, run: string, onAt: number) => {
  const key = `${await read($, bootAtom)}:${run}:${onAt}`
  await update($, relaunchNoticeAtom, cur => (cur?.key === key ? cur : { key, run, state: 'pending' as const }))
}

/** La première relecture qui suit le chargement a jugé la reprise encore due (une fois par démarrage du mod). */
let isFirstRelaunchChecked = false

/** L'issue de la dernière tentative de reprise à la relance de ce démarrage du mod (null : aucune encore). */
let lastRelaunchOutcome: RelaunchOutcome | null = null

/**
 * À chaque relecture des 5 s, après la tentative de reprise : à la première qui suit le chargement, une reprise
 * encore due avec la date du clic de cette discussion à la date du verdict (relue illisible : comptée là) se met en
 * file, jamais sur une trace de reprise à cette date (la mission n'attend que des réponses) ; puis la pause en file se
 * dit, si la mission est toujours active ici, en pause « discussion arrêtée » (ou « plus rien ne peut avancer sans
 * toi », laissée par un processus tué, dont la reprise est refusée) : la notification, et le signal « t'attend » tout
 * de suite hors d'un tour (à la fin du tour sinon, comme toute pause de l'auto). Une pause d'une autre raison depuis
 * (une coupure, ou une écriture ratée pendant l'allumage, déjà notifiée par `autoNotices`) ne se redit pas. Une
 * notification non envoyée ne retient rien.
 */
const watchRelaunchPause = async ($: any) => {
  if (!isFirstRelaunchChecked) {
    const v = await read($, relaunchAtom)
    if (v?.kind === 'due' && lastRelaunchOutcome === null) return
    isFirstRelaunchChecked = true
    if (v?.kind === 'due' && v.stuck !== true && lastRelaunchOutcome !== 'answers' && lastRelaunchOutcome !== 'on') {
      const here = await hereId($)
      const trace = await readTraceFresh($, v.run)
      const proof = await readProofFresh($, v.run)
      // Une trace relue illisible : dans le doute, la mission n'attend peut-être que des réponses, rien ne se dit.
      const isTrace = trace.state === 'unread' || (trace.value !== null && trace.value.by === here && trace.value.onAt === v.onAt)
      const isClick = proof.state === 'unread' || (proof.value !== null && proof.value.by === here && proof.value.onAt === v.onAt)
      // La mémoire du mod illisible en entier (date du clic et trace) : la pause se dit (S4).
      const isUnreadable = trace.state === 'unread' && proof.state === 'unread'
      if (isUnreadable || (!isTrace && isClick)) await queueRelaunchNotice($, v.run, v.onAt)
    }
  }
  const n = await read($, relaunchNoticeAtom)
  if (n?.state !== 'pending') return
  let isMarked = false
  await update($, relaunchNoticeAtom, cur => {
    // Remis à faux à chaque passage : l'écriture peut se refaire après une version manquée.
    isMarked = false
    // Une fin de la discussion commencée juge elle-même la pause en file (`relaunchPauseAtEnd`).
    if (cur?.key !== n.key || cur.state !== 'pending' || isRelaunchEnding) return cur
    isMarked = true
    return { ...cur, state: 'sent' as const }
  })
  if (!isMarked) return
  const board: Board | null = await read($, boardAtom)
  const run = board?.runs.find(r => r.id === n.run)
  // Toujours en pause par la relance, la mission active ici ; une pause d'une autre raison depuis (une coupure, une
  // écriture ratée, que `autoNotices` a déjà dite) : rien.
  const why = run ? autoPauseWhy(run) : undefined
  if (!board || !run || board.delegate || activeRun(board)?.id !== run.id || run.status !== 'active' || isAutoOn(run) || (why !== AUTO_STOPS.ended && why !== AUTO_STOPS.stuck)) return
  await notifyAll($, [relaunchPauseNotice(run)])
  if (!isTurnOpen) await quietly(() => markWaiting($, 'step', false))
}

/**
 * À la fin de la discussion (hors `/clear`) : la pause de la relance encore en file (le fichier des missions ne s'était
 * pas relu depuis) se dit une fois, si la relecture de la fin a réussi (`reread`), que la mission n'y est pas reprise
 * ailleurs (`isTakenOver`) et que la copie d'ici comme la copie relue la montrent tenue ici, auto éteint, en pause
 * « discussion arrêtée » ou « plus rien ne peut avancer sans toi » (sur la copie relue : allumée par cette discussion ;
 * la prise de ce processus se juge à la dernière sauvegarde, sur la copie fusionnée), et pas close par cette fin (ses phases requises faites, `parkActive` la clôt) : marquée dite
 * d'abord, et rendue (sa mission, son titulaire, ce processus, l'allumage, son texte) pour la dernière sauvegarde de la
 * fin, qui pose le signal « t'attend » sur la copie fusionnée qu'elle écrit (`markEndWaiting` : une clôture, une reprise
 * ou une suppression écrite ailleurs entre-temps l'emporte), et pour l'envoi de la fin, qui ne la dit qu'une fois ce
 * signal écrit. Sinon, rien ne se dit, et la pause en file s'efface comme avant. À appeler avant `parkActive`, qui
 * retire la mission de la discussion.
 */
const relaunchPauseAtEnd = async ($: any, reread: Board | null): Promise<{ mark: EndMark; text: string } | null> => {
  const n = await read($, relaunchNoticeAtom)
  if (n?.state !== 'pending') return null
  const drop = () => update($, relaunchNoticeAtom, cur => (cur?.key === n.key && cur.state === 'pending' ? null : cur))
  const board: Board | null = await read($, boardAtom)
  const run = board?.runs.find(r => r.id === n.run)
  const seen = reread?.runs.find(r => r.id === n.run)
  const here = await freshHereId($)
  const boot = await read($, bootAtom)
  const isPausedWhy = (r: Run): boolean => {
    const why = autoPauseWhy(r)
    return r.status === 'active' && !isAutoOn(r) && (why === AUTO_STOPS.ended || why === AUTO_STOPS.stuck)
  }
  const isHeldHere = board !== null && run !== undefined && !board.delegate && activeRun(board)?.id === run.id && isPausedWhy(run)
  // La prise relue n'est pas exigée de ce processus : une prise jamais écrite (toutes ses sauvegardes ratées) laisse celle
  // d'un processus mort ; une prise plus récente d'un autre processus, c'est `isTakenOver`, et la dernière sauvegarde
  // rejuge la prise sur la copie fusionnée (`markEndWaiting`).
  const isSeenHere = seen !== undefined && isPausedWhy(seen) && seen.owner === here && boot !== '' && autoOnByOf(seen) === here
  if (!reread || !board || !run || !isHeldHere || !isSeenHere || isRunComplete(run) || isTakenOver(board, run, seen)) {
    await drop()
    return null
  }
  let isMarked = false
  await update($, relaunchNoticeAtom, cur => {
    // Remis à faux à chaque passage : l'écriture peut se refaire après une version manquée.
    isMarked = false
    if (cur?.key !== n.key || cur.state !== 'pending') return cur
    isMarked = true
    return { ...cur, state: 'sent' as const }
  })
  if (!isMarked) return null
  return { mark: { run: run.id, owner: here, boot, onAt: run.auto?.onAt }, text: relaunchPauseNotice(run) }
}

/**
 * La fin de la discussion a commencé : la relecture des 5 s ne dit plus la pause de la relance en file. Remis à faux à la
 * fin du traitement de la fin, quoi qu'il arrive, et au démarrage du mod.
 */
let isRelaunchEnding = false

/** Une tentative qui échoue (allumage raté, fichier illisible) : la pause se dit, puis la preuve se consomme. */
const failRelaunch = async ($: any, v: Extract<RelaunchVerdict, { kind: 'due' }>, by: string, endGen: number): Promise<RelaunchOutcome> => {
  // Pas après la fin de la discussion (ni un /clear) pendant la tentative : la discussion du verdict n'est plus là ; un
  // /reload-plugins, lui, n'empêche pas de la dire.
  // Ni après une consommation par une lecture ratée pendant la tentative (`dropStuckResume` a effacé le verdict).
  if (relaunchEndGen === endGen && isSameDue(await read($, relaunchAtom), v)) await quietly(() => queueRelaunchNotice($, v.run, v.onAt))
  return consumeProof($, v, by)
}

/**
 * Une tentative de reprise à la relance (voir l'en-tête de la section). Une condition qui ne tient pas encore (mémoire
 * du mod ou coordination illisible, coupure en attente, question encore ouverte sous une trace de reprise) ne
 * consomme rien ; une pause qui n'est plus celle du verdict l'efface ; une preuve absente, hors forme, d'une autre
 * discussion ou d'une autre date est un refus ; un allumage qui ne rend pas « on », ou un fichier des missions
 * illisible, consomme la preuve, sauf deux cas qui réessaient sans rien consommer : une relecture du fichier qui ne
 * bute que sur des conflits de version, et une question ouverte au dernier moment sous une trace de reprise quand
 * l'allumage rend seulement que la mission a bougé (la trace se remet, la reprise attend la dernière réponse). Repris, l'auto décide de lui-même la suite, tout de suite hors d'un tour, à la fin du
 * tour sinon. Les effacements notés se refont d'abord.
 */
const tryRelaunchResume = async ($: any): Promise<void> => {
  if (relaunchRunning) return relaunchRunning
  if (isRelaunchQuiet) return
  const v = await read($, relaunchAtom)
  const erases = await read($, relaunchErasesAtom)
  if (v?.kind !== 'due' && erases.length === 0) {
    // Rien à tenter dans ce chargement du mod tant qu'aucun verdict ni effacement ne s'écrit (`setRelaunchVerdict`, `forgetProofFor`).
    if (v !== null) isRelaunchQuiet = true
    return
  }
  // Relu après les lectures, sans attente avant la prise : une consommation du COO ou un autre appel qui arrive ensuite voit le verrou.
  if (relaunchRunning) return relaunchRunning
  if (isRelaunching || isConsumingAutoOn || isResumingStuck) return
  isRelaunching = true
  const running: Promise<void> = (async () => {
    if (erases.length > 0) await retryErases($)
    const due = await read($, relaunchAtom)
    if (due?.kind === 'due') lastRelaunchOutcome = await attemptRelaunch($, due)
  })().finally(() => {
    // Relâché seulement par la tentative qui le tient (un démarrage du mod a pu le relâcher et en lancer une autre).
    if (relaunchRunning !== running) return
    isRelaunching = false
    relaunchRunning = null
  })
  relaunchRunning = running
  return running
}

/** Plus aucune question ouverte sur la mission active de `b`. */
const hasNoOpenQuestion = (b: Board): boolean => {
  const run = activeRun(b)
  return run !== null && run !== undefined && openQuestions(run).length === 0
}

/**
 * Après un allumage qui n'a pas rendu « on » : la copie d'ici relue montre la même génération, la pause du verdict
 * encore due et une question ouverte (ouverte entre le contrôle des réponses et l'écriture de l'allumage).
 */
const isAnswersAtLastMoment = async ($: any, v: Extract<RelaunchVerdict, { kind: 'due' }>, here: string, gen: number): Promise<boolean> => {
  const after: Board | null = await read($, boardAtom)
  return relaunchGen === gen && after !== null && relaunchStillDue(after, here, v) && !hasNoOpenQuestion(after)
}

/**
 * Remet la trace de reprise `value` (celle que la tentative a relue, puis effacée), seulement sur une clé relue
 * absente ; vrai aussi quand la clé porte déjà cette valeur. Une clé illisible, une autre valeur ou une écriture
 * refusée : faux, rien n'est écrit par-dessus.
 */
const restoreTrace = async ($: any, runId: string, value: StuckResume): Promise<boolean> => {
  try {
    const cur: unknown = await $.store.get(resumeKey(runId))
    if (cur !== undefined && cur !== null) return JSON.stringify(soundStuckResume(cur)) === JSON.stringify(value)
    await $.store.set(resumeKey(runId), value)
    return JSON.stringify(soundStuckResume(await $.store.get(resumeKey(runId)))) === JSON.stringify(value)
  } catch {
    return false
  }
}

/** Retire une trace remise qui ne vaut plus (la tentative a changé pendant la remise), seulement si elle porte encore `value`. */
const unrestoreTrace = async ($: any, runId: string, value: StuckResume): Promise<void> => {
  if (JSON.stringify(soundStuckResume(await $.store.get(resumeKey(runId)))) === JSON.stringify(value)) await $.store.delete(resumeKey(runId))
}

/**
 * Le corps d'une tentative (`tryRelaunchResume`), sur le verdict `v` lu juste avant. La preuve : la date du clic, ou la
 * trace de reprise d'une pause « plus rien ne peut avancer sans toi » ; quand la trace est là, sa règle vaut (plus
 * aucune question ouverte), même avec la date du clic. Une relecture du fichier des missions qui ne bute que sur des
 * conflits de version rend « notyet » (rien de consommé) ; une question ouverte entre le contrôle et l'écriture de
 * l'allumage, quand celui-ci rend seulement que la mission a bougé (`LIGHT_CHANGED`), remet la trace effacée et rend
 * « answers » (une date neuve refusée, une remise ratée ou une tentative changée pendant elle consomment la preuve,
 * comme un allumage raté).
 */
const attemptRelaunch = async ($: any, v: Extract<RelaunchVerdict, { kind: 'due' }>): Promise<RelaunchOutcome> => {
  const gen = relaunchGen
  const endGen = relaunchEndGen
  const board: Board | null = await read($, boardAtom)
  // La discussion du verdict, gardée pour toute la tentative : un /clear pendant elle n'en fait jamais une autre.
  const here = await hereId($)
  if (!board || !relaunchStillDue(board, here, v)) return (await dropVerdict($, v), 'dropped')
  // La preuve relue sans cache ; une lecture ratée de l'une ou l'autre : on réessaie (jamais l'une à la place de l'autre).
  const proof = await readProofFresh($, v.run)
  const trace = await readTraceFresh($, v.run)
  if (proof.state === 'unread' || trace.state === 'unread') return 'notyet'
  const isTrace = trace.value !== null && trace.value.by === here && trace.value.onAt === v.onAt
  const isClick = proof.value !== null && proof.value.by === here && proof.value.onAt === v.onAt
  // Une pause « plus rien ne peut avancer sans toi » lue telle quelle au chargement : sa trace seule la prouve.
  if (!isTrace && (!isClick || v.stuck === true)) {
    // Pas de preuve alors que ce chargement a éteint l'auto allumé : la pause se dit.
    if (v.wasOn && relaunchEndGen === endGen) await quietly(() => queueRelaunchNotice($, v.run, v.onAt))
    return (await dropVerdict($, v), 'dropped')
  }
  // Une trace de reprise : la reprise attend la dernière réponse, sans rien consommer.
  if (isTrace && !hasNoOpenQuestion(board)) return 'answers'
  // Une coupure demandée pendant l'arrêt passe d'abord (la relecture des 5 s l'applique) ; un fichier de coordination illisible : on réessaie.
  const seen = await refreshCoordSeen($, board)
  if (seen.state === 'unread') return 'notyet'
  const applied = await readApplied($, v.run)
  if (!applied || pendingCutsFor(seen.entries, v.run, applied, await $.clock.now()).length > 0) return 'notyet'
  // Deux processus de la même discussion : la prise de ce chargement écrite, puis relue un peu après ; seul celui qui la tient encore allume.
  // Une relecture qui ne bute que sur des conflits de version (le fichier s'est lu) : rien n'est consommé, on réessaie ;
  // un fichier illisible, une sauvegarde ratée ou plus de board en mémoire consomment la preuve.
  if (!(await saveNow($))) return failRelaunch($, v, here, endGen)
  const first = await pullState($)
  if (first === 'conflict') return 'notyet'
  if (first !== 'read') return failRelaunch($, v, here, endGen)
  await $.clock.sleep(LAUNCH_CLAIM_SETTLE_MS)
  const second = await pullState($)
  if (second === 'conflict') return 'notyet'
  if (second !== 'read') return failRelaunch($, v, here, endGen)
  const fresh: Board | null = await read($, boardAtom)
  if (!fresh || !relaunchStillDue(fresh, here, v)) return (await dropVerdict($, v), 'dropped')
  if (isTrace && !hasNoOpenQuestion(fresh)) return 'answers'
  // Pendant l'attente, la discussion a pu finir ou être vidée (`/clear` : un autre id) : le verdict relu doit être
  // encore celui-ci, la discussion la même, et sa génération aussi, relue au moment même d'écrire l'allumage.
  if (!isSameDue(await read($, relaunchAtom), v) || (await freshHereId($)) !== here || relaunchGen !== gen) return 'notyet'
  // La trace s'efface d'abord, comme pour la reprise dans un processus vivant : une reprise ne se fait qu'une fois, et
  // un effacement raté n'allume rien (on réessaie).
  if (isTrace) {
    let isGone = false
    await quietly(async () => {
      await $.store.delete(resumeKey(v.run))
      isGone = true
    })
    if (!isGone) return 'notyet'
  }
  const out = await lightLaunchedAuto($, v.run, { at: await $.clock.now() }, b => relaunchGen === gen && relaunchStillDue(b, here, v) && (!isTrace || hasNoOpenQuestion(b)), 'resumed')
  // Une question ouverte au dernier moment (une relecture des 5 s a fusionné celle d'un autre processus de la
  // discussion) : la trace effacée se remet, telle que relue par cette tentative, et la reprise attend la dernière
  // réponse, comme si la question avait été là au contrôle ; une remise ratée suit le chemin de l'allumage raté.
  if (out === LIGHT_CHANGED && isTrace && trace.value !== null && (await isAnswersAtLastMoment($, v, here, gen))) {
    if (await restoreTrace($, v.run, trace.value)) {
      // Relu après la remise : une lecture ratée (`dropStuckResume`) ou une autre écriture pendant elle l'annule.
      if (isSameDue(await read($, relaunchAtom), v) && (await isAnswersAtLastMoment($, v, here, gen))) return 'answers'
      await quietly(() => unrestoreTrace($, v.run, trace.value!))
    }
  }
  if (out !== 'on') return failRelaunch($, v, here, endGen)
  await dropVerdict($, v)
  if (!isTurnOpen) scheduleAutoTurn($)
  return 'on'
}

/** Une lecture ratée pendant la consommation : rien n'est consommé, et le lancement reste valable. */
const RETRY_LAUNCH = 'Launch: something could not be read or written just now, so the launch was not consumed: send "launch" again in a few seconds (it stays valid for 10 minutes from the click).'


/**
 * La discussion ne tourne pas à la racine du dossier principal du dépôt (un worktree, ou un sous-dossier) :
 * le fichier des missions, et donc le siège, y serait un autre. Faux hors d'un dépôt, sans racine ou sans réponse.
 */
const isOutsideProjectRoot = async ($: any, root: string): Promise<boolean> => {
  if (root === '') return false
  let repoRoot = ''
  let isAnswered = false
  await quietly(async () => {
    repoRoot = String((await $.session.repo())?.root ?? '')
    isAnswered = true
  })
  if (repoRoot !== '') return normRoot(repoRoot).toLowerCase() !== normRoot(root).toLowerCase()
  // Sans réponse du moteur : au moins un worktree se reconnaît à son `.git`, un fichier et non un dossier.
  if (isAnswered) return false
  try {
    return (await $.fs.stat(`${root.replace(/[\\/]+$/, '')}/.git`))?.kind === 'file'
  } catch {
    return false
  }
}

/** Les appels Agent pas encore rendus (clé : tool_use_id) : leur id de spécialiste n'est pas connu. */
export const agentCalls = new Set<string>()

/** Confronte les spécialistes « en cours » à ceux de la session ; une liste indisponible ne change rien. */
const reconcileAgents = async ($: any) => {
  try {
    const live = (await $.agent.list()) as LiveAgent[]
    // Les appels en vol tels qu'au moment de la liste : un appel rendu pendant l'attente de la file
    // n'en sort pas avant que son retour soit passé.
    const inFlight = new Set(agentCalls)
    const now = await $.clock.now()
    const own = new Set(await read($, ownAtom))
    await quietly(() => commitRegistry($, reg => reconcileRegistry(reg, live, inFlight, own, now)))
  } catch {
    // Pas de liste (version de Claude Code sans `agent.list`) : on garde les lignes telles quelles.
  }
}

// ─── Workers de l'onglet Agents ────────────────────────────────────
//
// Le manager relève ses lancements (`start_session`, `claude --bg`) dans son registre, avec ou
// sans mission, puis lit, toutes les 5 s, les fichiers des sessions qu'il a lancées ou que sa
// mission déclare. Il ne les écrit jamais (Q7). Un fichier lu à moitié écrit est ignoré jusqu'à
// la relecture suivante.

/** Les workers vus à la dernière relecture, avec leur registre (null : pas encore lisible). */
const linkedAtom = atom({ plugin: 'flow-board', key: 'agentsLinked' } as const, [] as LinkedSession[])
/**
 * Ce qui a été lu des autres sessions, par id, avec la date du fichier : l'en-tête (premier
 * morceau) de chaque fichier récent, pour les reconnaître ; le registre entier des seuls
 * workers. Relus seulement quand la date change ; oubliés quand ils ne servent plus.
 */
export const otherHeads = new Map<string, { mtime: number; head: SessionRegistry }>()
export const otherRegistries = new Map<string, { mtime: number; reg: SessionRegistry; traces?: string }>()
/** Les jobs de `claude --bg` finis : leur `state.json` ne change plus. */
const endedJobs = new Map<string, JobInfo>()

/** Une relecture a trouvé le registre d'un worker changé : l'onglet se redessine. */
let isOtherChanged = false

/** Les fichiers du dossier du registre (`<session>.json`), avec leur date ; `$.store` quand le dossier ne se lit pas (date -1). */
export async function registryFiles($: any): Promise<{ session: string; mtime: number }[]> {
  const dir = registryDir($)
  if (dir) {
    try {
      const entries = (await $.fs.list(dir)) as { name: string; kind: string; mtimeMs: number }[]
      return entries.filter(x => x.kind === 'file' && /^[a-z0-9_-]+\.json$/.test(x.name)).map(x => ({ session: x.name.replace(/\.json$/, ''), mtime: x.mtimeMs }))
    } catch {
      // Dossier absent ou hors d'atteinte : l'ancien stockage.
    }
  }
  try {
    const head = registryKey('')
    return ((await $.store.keys()) as string[]).filter(k => k.startsWith(head) && !k.slice(head.length).includes(':')).map(k => ({ session: k.slice(head.length), mtime: -1 }))
  } catch {
    return []
  }
}

/**
 * Les en-têtes des autres sessions du dossier, modifiés depuis `since` (le premier morceau seul).
 * Lu à moitié écrit, un en-tête garde la lecture d'avant jusqu'à la suivante.
 */
const readOtherHeads = async ($: any, self: string, since: number): Promise<SessionRegistry[]> => {
  const files = (await registryFiles($)).filter(f => f.session !== self && (f.mtime < 0 || f.mtime >= since))
  const seen = new Set(files.map(f => f.session))
  for (const id of [...otherHeads.keys()]) if (!seen.has(id)) otherHeads.delete(id)
  for (const { session, mtime } of files) {
    const kept = otherHeads.get(session)
    if (kept && mtime >= 0 && kept.mtime === mtime) continue
    const piece = await readPiece($, session, 0)
    const head = piece.ok ? parseOwnRegistry(piece.value, session) : null
    if (head) otherHeads.set(session, { mtime, head })
  }
  const traces = await readTraces($)
  return [...otherHeads.values()].map(x => applyTraces(x.head, traces) ?? x.head)
}

/**
 * Le registre entier des workers (tous ses morceaux). Un morceau lu à moitié écrit garde
 * la lecture d'avant jusqu'à la suivante ; un registre qui ne sert plus est oublié.
 */
const readLinkedRegistries = async ($: any, ids: ReadonlySet<string>) => {
  for (const id of [...otherRegistries.keys()]) if (!ids.has(id)) otherRegistries.delete(id)
  const traces = await readTraces($)
  const tracesKey = traces.map(t => `${t.id}@${t.at}`).sort().join(',')
  for (const id of ids) {
    const mtime = otherHeads.get(id)?.mtime ?? -1
    const kept = otherRegistries.get(id)
    // Une nouvelle trace change ce qui se montre sans changer la date du fichier.
    if (kept && mtime >= 0 && kept.mtime === mtime && kept.traces === tracesKey) continue
    const got = await readRegistry($, id)
    if (!got.ok || !got.value || !got.isWhole) continue
    // Ce que le rattrapage a reconstruit à part (S13) complète le fichier de la session.
    const rebuiltValue = applyRebuilt(got.value, await readRebuilt($, id), await $.clock.now())
    const value = applyTraces(rebuiltValue, traces) ?? rebuiltValue
    if (JSON.stringify(value) !== JSON.stringify(kept?.reg)) isOtherChanged = true
    otherRegistries.set(id, { mtime, reg: value, traces: tracesKey })
  }
}

/** Ce que `~/.claude/jobs/<id court>/state.json` dit d'une session de `claude --bg` ; un job fini n'est plus relu. */
const readJob = async ($: any, id: string): Promise<JobInfo | null> => {
  const ended = endedJobs.get(id)
  if (ended) return ended
  const home = claudeHome($)
  if (!home || !/^[0-9a-f]{8,}$/i.test(id)) return null
  try {
    const raw = JSON.parse(String(await $.fs.read(`${home}/jobs/${id}/state.json`))) as Record<string, unknown>
    const text = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string) : undefined)
    const updatedAt = Date.parse(text('updatedAt') ?? '')
    const job: JobInfo = { sessionId: text('sessionId'), name: text('name'), state: text('state'), ...(Number.isFinite(updatedAt) ? { updatedAt } : {}) }
    if (job.state !== undefined && /done|finished|exited|stopped|fail|error|crash/i.test(job.state)) endedJobs.set(id, job)
    return job
  } catch {
    return null
  }
}

/**
 * Relit les workers de cette discussion, une relecture à la fois (demandée pendant qu'une
 * autre tourne, elle la suit). Rien à lire sans mission ni lancement : pas de worker.
 */
let linkedReading: Promise<void> | null = null
let isLinkedReadAgain = false
export async function refreshLinked($: any): Promise<void> {
  if (linkedReading) {
    isLinkedReadAgain = true
    return linkedReading
  }
  linkedReading = (async () => {
    do {
      isLinkedReadAgain = false
      await refreshLinkedOnce($)
    } while (isLinkedReadAgain)
  })().finally(() => {
    linkedReading = null
  })
  return linkedReading
}

const refreshLinkedOnce = async ($: any) => {
  const self: SessionRegistry | null = await read($, registryAtom)
  if (!self) return
  const board: Board | null = await read($, boardAtom)
  const run = board?.delegate ? null : activeRun(board)
  const launches = self.linked ?? []
  if (!run && launches.length === 0) {
    otherHeads.clear()
    otherRegistries.clear()
    if ((await read($, linkedAtom)).length > 0) await update($, linkedAtom, () => [])
    return
  }
  // Un worker écrit son fichier après son lancement : les fichiers plus anciens sont d'autres sessions.
  const since = minOf(launches.map(l => l.at), run?.startedAt ?? Infinity) - 60_000
  const heads = await readOtherHeads($, self.session, since)
  const stored = run ? await readRelay($, run.id) : undefined
  const relay = stored !== null && typeof stored === 'object' && (stored as Relay).run === run?.id && typeof (stored as Relay).sessions === 'object' ? (stored as Relay) : null
  const jobs: Record<string, JobInfo> = {}
  for (const l of launches) {
    if (l.via !== 'bg') continue
    const job = await readJob($, l.id)
    if (job) jobs[l.id] = job
  }
  const sessions = linkedSessions({ self, ...(run ? { run: run.id } : {}), relay, others: heads, jobs, now: await $.clock.now() })
  await readLinkedRegistries($, new Set(sessions.flatMap(l => (l.session !== undefined ? [l.session] : []))))
  const isSame = JSON.stringify(sessions) === JSON.stringify(await read($, linkedAtom))
  if (isSame && !isOtherChanged) return
  isOtherChanged = false
  if (!isSame) await update($, linkedAtom, () => sessions)
  $.ui.invalidate('ui.render')
}

/** Les lancements hors de la demande déjà dits dans une réponse de l'outil, une fois chacun (`<mission>:<lancement>`). */
const offRequestTold = new Set<string>()

/**
 * Un groupe lancé ici par une commande à part, hors de la demande du mod (signalé, jamais rattaché d'après son titre) : la réponse de l'outil
 * le dit une fois par session lancée, d'après le registre d'ici et les workers de la dernière relecture.
 */
const offRequestNotice = async ($: any, run: Run): Promise<string> => {
  const self: SessionRegistry | null = await read($, registryAtom)
  let text = ''
  for (const o of offRequestLaunches(run, self?.linked ?? [], await read($, linkedAtom))) {
    const key = [run.id, o.launch].join(':')
    if (offRequestTold.has(key)) continue
    offRequestTold.add(key)
    // Un id relu hors forme n'entre dans aucune commande dictée (comme à la fermeture) : la personne l'arrête elle-même.
    const stop = isSafeId(o.launch)
      ? `stop it only with their agreement and only once it is idle (CLI: claude stop ${shellQuote(o.launch)} once claude agents --json shows it "status": "idle"; app: archive it with archive_session after the user agrees for this session)`
      : 'its session id is out of form, so no command is given for it: the user stops it themselves'
    text += ` · Group ${o.group} was launched outside its launch request (session ${isSafeId(o.launch) ? o.launch : 'id de session hors forme'}): the dashboard does not tie it to the group and does not see its work. Tell the user, and ${stop}; then relaunch the group from its launch request (« ↗ Worker »): a separate launch is not seen.`
  }
  return text
}

/** Le registre lu d'un worker, pour l'onglet ; null tant qu'il ne se lit pas. */
const linkedRegistryOf = (session: string | undefined): SessionRegistry | null => (session !== undefined ? (otherRegistries.get(session)?.reg ?? null) : null)

/**
 * Un worker vient d'être lancé (`start_session`, `claude --bg`) : son lancement va dans le
 * registre d'ici, avec un départ sur la piste du manager. Dans toute session, avec ou sans
 * mission. La relecture des workers part sans être attendue (la durée de l'outil n'en dépend pas).
 */
const noteLinkedLaunches = async ($: any, e: any, ran: any) => {
  if (!ran || ran.deny !== undefined || ran.isError === true) return
  const launches: Omit<LinkedLaunch, 'at'>[] = []
  if (e.tool === START_SESSION) {
    const id = /\blocal_[A-Za-z0-9_-]+/.exec(JSON.stringify(ran.result ?? ran.text ?? ''))?.[0]
    const asked = e as { title?: unknown; name?: unknown }
    const title = String(asked.title ?? asked.name ?? '').trim()
    if (id) launches.push({ id, via: 'desktop', ...(title !== '' ? { title } : {}) })
  } else if (e.tool === 'Bash' || (e.tool as string) === 'PowerShell') {
    const record = ran.result as { stdout?: unknown; backgroundTaskId?: unknown } | undefined
    if (typeof record?.backgroundTaskId === 'string') return
    const out = typeof record?.stdout === 'string' ? record.stdout : typeof ran.text === 'string' ? ran.text : ''
    for (const l of backgroundLaunches(String(e.command ?? ''), out)) launches.push({ id: l.id, via: 'bg', ...(l.title.trim() !== '' ? { title: l.title.trim() } : {}) })
  }
  if (launches.length === 0) return
  const at = await $.clock.now()
  for (const l of launches) {
    const isKnown = ((await read($, registryAtom)) as SessionRegistry | null)?.linked?.some(x => x.id === l.id) === true
    if (isKnown) continue
    await quietly(() => commitRegistry($, reg => noteLaunch(reg, { ...l, at }, at)))
    await markLane($, MAIN, { k: 'relay', at, to: `session:${l.id}` })
  }
  void quietly(() => refreshLinked($))
}

/**
 * Ce que flow-board a lui-même demandé au moment d'un lancement (Q9, deuxième source du type) :
 * d'après la phase ou le détour en cours de la mission active ici. Rien hors mission.
 */
const askedTypeOf = (board: Board | null): AgentType | undefined => {
  const run = board?.delegate ? null : activeRun(board)
  if (!run) return undefined
  const { phase, detour } = focusOf(run)
  const target = detour ?? phase
  // Une phase de revue l'est tout entière ; ailleurs, c'est l'étape en cours qui dit ce qui est demandé.
  const bySkill: Record<string, AgentType> = { 'security-review': 'security', 'final-review': 'review', 'code-review': 'review', 'branch-review': 'review', 'codebase-design': 'plan', research: 'research', 'improve-codebase-architecture': 'explore' }
  if (bySkill[target.skill] !== undefined) return bySkill[target.skill]
  const step = target.steps.find(st => st.status === 'active')?.id
  if (step === undefined) return undefined
  if (target.skill === 'retro') return step === 'read' ? 'transcripts' : undefined
  const byStep: Record<string, AgentType> = { security: 'security', review: 'review', 'group-review': 'review', implementers: 'implement', merge: 'merge', graph: 'explore', explore: 'explore' }
  return byStep[step]
}

/** La mission à laquelle rattacher un spécialiste qui part : l'active ici, ou celle que sert le worker ; jamais une mission effacée (S23). */
const agentRunOf = (board: Board | null): string | undefined => {
  const run = board?.delegate?.run ?? activeRun(board)?.id
  return run !== undefined && !erasedRuns.has(run) ? run : undefined
}

/**
 * Un appel Agent, dans toute session (mission active, worker, ou aucune mission) : le
 * registre le suit, et la mission active d'ici garde ses étapes (implementers, relecteurs…). Chez un worker de groupe,
 * un lancement par son fil principal, au premier plan comme en fond, rafraîchit aussi la date de son entrée de relais
 * dès l'appel (événement `agent`) : le silence que mesure son manager repart de ce lancement. Un suivi en échec ne gêne
 * jamais l'appel.
 */
const trackAgentCall = async ($: any, e: any, next: (e: any) => Promise<any>) => {
  const key = String(e.tool_use_id)
  const startedAt = await $.clock.now()
  const isBackground = e.run_in_background !== false
  const board0: Board | null = await read($, boardAtom)
  const isRunHere = !board0?.delegate && activeRun(board0) !== null
  // Un worker relit les traces : une mission effacée ne reçoit plus ses spécialistes (S23).
  if (board0?.delegate) await quietly(() => readTraces($))
  agentCalls.add(key)
  await quietly(async () => {
    await ownAgent($, key)
    await commitRegistry($, reg =>
      startRegistryCall(
        reg,
        {
          key,
          name: String(e.description ?? ''),
          model: typeof e.model === 'string' ? e.model : undefined,
          subagentType: typeof e.subagent_type === 'string' ? e.subagent_type : undefined,
          prompt: typeof e.prompt === 'string' ? e.prompt : undefined,
          isBackground,
          parent: typeof e.agentId === 'string' ? e.agentId : undefined,
          run: agentRunOf(board0),
          asked: askedTypeOf(board0),
        },
        startedAt,
      ),
    )
  })
  await markLane($, laneOfLoop(e.agentId), { k: 'relay', at: startedAt, to: key })
  if (isRunHere) await commit($, board => applyAgentStart(board, { key, name: e.description, model: e.model, type: e.subagent_type, isBackground }, startedAt))
  // Un spécialiste lancé par le fil principal d'un worker : un signal au relais dès l'appel (sa date seule avance), au
  // premier plan comme en fond, pour que le manager ne le croie pas silencieux pendant la revue qu'il vient de lancer
  // (`silentWorkers`) ; sans attendre l'écriture, qui ne retarde pas le lancement.
  if (board0?.delegate && e.agentId === undefined) void quietly(() => relaySignal($, { kind: 'agent' }))
  const ran = await Promise.resolve(next(e)).finally(() => agentCalls.delete(key))
  const failed = ran.deny !== undefined || ran.isError === true
  // Un lancement refusé (par la personne ou un hook) ou interrompu n'est pas un échec du spécialiste.
  const isCancelled = ran.deny !== undefined || (ran.isError === true && CANCELLED.test(String(ran.text ?? ran.result ?? '')))
  const record = failed ? undefined : (ran.result as { agentId?: string; resolvedModel?: string; status?: string } | undefined)
  // Un spécialiste rendu `completed` est fini, même demandé en fond : son SubagentStop est passé
  // avant que son id soit connu, et ne le marquera plus.
  const isFinished = record?.status === 'completed' || (record?.status === undefined && !isBackground)
  const end = { agentId: record?.agentId, model: record?.resolvedModel, isFailed: failed, isFinished, isCancelled }
  const endedAt = await $.clock.now()
  await quietly(() => commitRegistry($, reg => endRegistryCall(reg, key, end, endedAt)))
  if (isRunHere) await commit($, board => applyAgentActivity(board, endedAt))
  // Annulé ou échoué au lancement : le repère va sur la piste du lanceur ; rendu fini, le retour aussi.
  if (isCancelled || failed) await markLane($, laneOfLoop(e.agentId), { k: isCancelled ? 'stop' : 'fail', at: endedAt, to: key })
  else if (isFinished) await markLane($, laneOfLoop(e.agentId), { k: 'back', at: endedAt, to: key })
  return ran
}

/** Une fin de tour de spécialiste (SubagentStop, `turn.complete` avec son id), dans toute session. */
const stopAgentHere = async ($: any, agentId: string) => {
  const now = await $.clock.now()
  await commit($, board => applyAgentActivity(board, now))
  // Fini (jusqu'à un éventuel réveil) : tous ses segments encore ouverts se ferment avec lui.
  await quietly(() =>
    commitRegistry($, reg => {
      const stopped = stopRegistryAgent(reg, agentId, now)
      return closeOpen(stopped ?? reg, agentId, now) ?? stopped
    }),
  )
  // Lancé par un spécialiste : son rapport revient au lanceur sans message du fil principal ; le
  // retour se pose sur la piste du lanceur à sa première fin (essai, point 6).
  const launcher = await launcherOf($, agentId)
  if (launcher && launcher.lane !== MAIN) {
    const parentLane = ((await read($, registryAtom)) as SessionRegistry | null)?.agents.find(a => a.agentId === launcher.lane)
    if (!(parentLane?.marks ?? []).some(m => m.k === 'back' && m.to === launcher.key)) await markLane($, launcher.lane, { k: 'back', at: now, to: launcher.key })
  }
}

/**
 * Le retour d'un spécialiste au fil principal (essai, point 6) : son message (`<agent-message
 * from="<id>">`) ou sa notification (`<task-id><id></task-id>`) ; l'id du spécialiste, ou null.
 */
const returnedAgentOf = (text: string): string | null =>
  /^\s*<agent-message\s+from="([^"]+)"/.exec(text)?.[1] ?? /<task-notification>[\s\S]*?<task-id>([^<]+)<\/task-id>/.exec(text)?.[1] ?? null

/**
 * Le dernier titre de la discussion que les hooks classiques ont porté (`session_title`), dans ce processus ;
 * inconnu tant qu'aucun ne l'a porté. Jamais le titre de la mission en repli (celui du registre l'est) : seul
 * ce relevé dit le titre que la discussion porte, comparé au titre d'une carte au rattachement.
 */
let hookTitle: string | undefined

/** Le chemin du transcript de la session, tel que les hooks classiques le donnent. */
const noteTranscript = async ($: any, e: any) => {
  const transcript = typeof e?.transcript_path === 'string' ? e.transcript_path : undefined
  // Le titre de la discussion, quand le hook le porte (SessionStart, UserPromptSubmit).
  const title = typeof e?.session_title === 'string' && e.session_title.trim() !== '' ? e.session_title.trim() : undefined
  if (title !== undefined) hookTitle = title
  if (transcript === undefined && title === undefined) return
  await quietly(() => commitRegistry($, reg => withHeader(reg, { transcript, title })))
  if (needsRebuild && transcript !== undefined) await quietly(() => catchUpOwn($, true))
}

/** La clé du titre qu'une discussion doit encore prendre : à elle seule, hors du board partagé (série 5, Q2). */
export const discussionTitleKey = (session: string): string => `discussion-title:${session}`

/** L'outil de l'app qui renomme une session : Claude l'appelle lui-même, le mod ne lance pas /rename. */
const SET_TITLE_TOOL = 'mcp__ccd_session__set_session_title'

/** Le délai entre la fin d'un tour et `/rename` : le hook de fin de tour a rendu la main, le moteur est au repos. */
const RENAME_DELAY_MS = 300

/**
 * Le titre que la discussion doit prendre, posé dès la fin du tour où il est né, par `/rename` (le CLI le
 * connaît ; décision de Mathis du 02/11/2026 : tout parcours renomme la discussion dès son début) au lieu d'attendre le
 * message suivant, quand la session liste `/rename`. Pas dans l'app, où Claude a l'outil `set_session_title` et le titre attend aussi le
 * message suivant en filet. Renommée, la discussion n'a plus de titre en attente ; `/rename` refusé, le
 * message suivant le pose comme avant. Le titre perd ses fins de ligne et ses caractères de contrôle. Jamais en même
 * temps qu'un événement qui pose un titre (`titling`).
 */
const renameNow = async ($: any) => {
  const session = await freshHereId($)
  if (session === '') return
  const key = discussionTitleKey(session)
  const pending = await $.store.get(key)
  if (typeof pending !== 'string' || pending.trim() === '') return
  // Seulement quand la session connaît /rename et dit ses outils : sinon, le message suivant pose le titre.
  const commands: readonly { name?: unknown }[] | null = await $.command.list().catch(() => null)
  if (!commands?.some(c => c.name === 'rename' && (c as { source?: unknown }).source === 'builtin')) return
  const tools: readonly { name?: unknown }[] | null = await $.tool.list().catch(() => null)
  if (tools === null || tools.some(t => t.name === SET_TITLE_TOOL)) return
  const title = plainArgs(pending)
  if (title === '' || titling !== null) return
  titling = 'rename'
  try {
    // Un message parti pendant ces lectures a déjà envoyé ce titre, peut-être avec son numéro devant : /rename l'ôterait.
    if ((await $.store.get(key)) !== pending) return
    await $.command.run({ command: 'rename', args: title })
    if ((await $.store.get(key)) === pending) await $.store.delete(key)
  } finally {
    titling = null
  }
}

/**
 * Qui pose un titre en ce moment dans ce processus : `/rename` (`renameNow`) ou un événement (`withDiscussionTitle`).
 * Un `/rename <titre>` exécuté après « M51 <titre> » ôterait le numéro : `/rename` ne part pas pendant un événement ; un
 * événement pendant `/rename` n'envoie que le titre du premier nommage, le même, et le numéro attend le message d'après ;
 * un événement pendant un autre ne fait rien et n'efface rien.
 */
let titling: 'rename' | 'event' | null = null

/**
 * Le titre que la discussion doit prendre (mission née ici, série 1 Q14) part une fois au moteur,
 * dans `sessionTitle` du prochain message ou de la reprise ; rien quand elle le porte déjà (Claude
 * l'a renommée par l'outil de l'app), ni dans un worker. Le titre en attente s'efface qu'il parte ou
 * non. Le numéro qui attend de se mettre devant le titre de la discussion se juge au même événement (`numberedTitle`),
 * sauf pendant un `/rename` de `renameNow` (`titling`) : un seul titre rendu, les deux ensemble quand les deux
 * attendent. Les deux attentes se lisent sous l'id que porte l'événement : celles d'une autre
 * discussion de ce processus (un /resume, un /clear) restent. Sans le board : `classic.SessionStart` suit
 * `session.start` dans la même milliseconde (mesuré le 28/10/2026, docs/evenements-moteur.md), trop tôt pour compter
 * sur ce qu'il charge, et un worker n'a jamais de titre en attente (`nameDiscussion` le refuse).
 */
const withDiscussionTitle = async ($: any, e: any, result: any) => {
  if (titling === 'event') return result
  const isRenaming = titling === 'rename'
  if (!isRenaming) titling = 'event'
  let title: string | null = null
  await quietly(async () => {
    const session = typeof e?.session_id === 'string' && e.session_id !== '' ? e.session_id : await freshHereId($)
    if (session === '') return
    const key = discussionTitleKey(session)
    const pending = await $.store.get(key)
    const current = typeof e?.session_title === 'string' ? e.session_title.trim() : ''
    if (pending !== undefined) {
      await $.store.delete(key)
      if (typeof pending === 'string' && pending !== '' && pending !== current) title = pending
    }
    if (!isRenaming) title = (await numberedTitle($, session, current, title ?? undefined)) ?? title
  })
  if (!isRenaming) titling = null
  return title !== null ? { ...result, sessionTitle: title } : result
}

// ─── Historique de l'onglet Agents ────────────────────────────────────────
//
// Le sélecteur liste le dossier du registre et lit les en-têtes (relus quand leur date change),
// sans index commun écrit par plusieurs sessions. Une mission passée se montre d'après les
// registres des discussions qui l'ont portée, leurs fichiers à part et celui de la mission.

/** Les en-têtes de tout le dossier, par id, avec la date du fichier lu. */
export const historyHeads = new Map<string, { mtime: number; head: SessionRegistry }>()

/** Les en-têtes de toutes les autres sessions du dossier ; lu à moitié écrit, un en-tête garde la lecture d'avant. */
export async function readAllHeads($: any, self: string): Promise<SessionRegistry[]> {
  const files = (await registryFiles($)).filter(f => f.session !== self)
  const seen = new Set(files.map(f => f.session))
  for (const id of [...historyHeads.keys()]) if (!seen.has(id)) historyHeads.delete(id)
  for (const { session, mtime } of files) {
    const kept = historyHeads.get(session)
    if (kept && mtime >= 0 && kept.mtime === mtime) continue
    const piece = await readPiece($, session, 0)
    const head = piece.ok ? parseOwnRegistry(piece.value, session) : null
    if (head) historyHeads.set(session, { mtime, head })
  }
  const traces = await readTraces($)
  return [...historyHeads.values()].map(x => applyTraces(x.head, traces) ?? x.head)
}

/** Les ids des fichiers à part du dossier (`<id>.rebuilt.json`), ou de leurs clés de `$.store`. */
export async function rebuiltIds($: any): Promise<string[]> {
  const dir = registryDir($)
  if (dir) {
    try {
      const entries = (await $.fs.list(dir)) as { name: string; kind: string }[]
      return entries.flatMap(x => (x.kind === 'file' ? (/^([a-z0-9_-]+)\.rebuilt\.json$/.exec(x.name)?.slice(1, 2) ?? []) : []))
    } catch {
      // Dossier absent : l'ancien stockage.
    }
  }
  try {
    return ((await $.store.keys()) as string[]).flatMap(k => /^agents:([^:]+):rebuilt$/.exec(k)?.slice(1, 2) ?? [])
  } catch {
    return []
  }
}

/**
 * Q-c : les spécialistes en échec d'une mission, dans le registre de cette discussion et dans ceux
 * de ses workers (ceux que leur fichier déclare, et ceux du relais), relus entiers.
 */
const failedOfRun = async ($: any, run: Run): Promise<number> => {
  const self: SessionRegistry | null = await read($, registryAtom)
  const regs: (SessionRegistry | null)[] = [self]
  try {
    const heads = await readAllHeads($, self?.session ?? '')
    const stored = await readRelay($, run.id)
    const relayIds = stored !== null && typeof stored === 'object' && typeof (stored as Relay).sessions === 'object' ? Object.keys((stored as Relay).sessions) : []
    const ids = new Set([...heads.filter(h => h.run === run.id).map(h => h.session), ...relayIds])
    if (self) ids.delete(self.session)
    for (const id of ids) regs.push(await fullRegistry($, id))
  } catch {
    // Les autres registres hors d'atteinte : celui de cette discussion seul.
  }
  return failedAgentsOf(run.id, regs)
}

/** Le registre d'une session complété par son fichier à part ; null quand ni l'un ni l'autre ne se lit. */
const fullRegistry = async ($: any, id: string): Promise<SessionRegistry | null> => {
  const got = await readRegistry($, id)
  const rebuilt = await readRebuilt($, id)
  if (!got.value && !rebuilt) return null
  const full = applyRebuilt(got.value ?? emptyRegistry(id, '', 0), rebuilt, await $.clock.now())
  return applyTraces(full, await readTraces($)) ?? full
}

/** Ce que montre une entrée du sélecteur : sa vue de manager, ses workers, son titre. */
export type HistoryShown = { key: string; title: string; self: SessionRegistry; linked: { session: LinkedSession; reg: SessionRegistry | null }[] }

/** Le sélecteur de l'onglet ; la vue de l'entrée choisie vit à côté (`historyShown`), trop grosse pour l'état. */
const historyAtom = atom({ plugin: 'flow-board', key: 'agentsHistory' } as const, [] as HistoryEntry[])
export let historyShown: HistoryShown | null = null
/** L'effacement (`erase-run.ts`) oublie la vue choisie : `historyShown` ne s'écrit que d'ici. */
export const clearHistoryShown = () => {
  historyShown = null
}

/** La vue d'une entrée passée : une mission, ou une discussion sans mission. */
export async function buildShown($: any, key: string, board: Board | null, heads: readonly SessionRegistry[]): Promise<HistoryShown | null> {
  const now = await $.clock.now()
  const linkedOf = async (self: SessionRegistry, run: string | undefined, others: readonly SessionRegistry[]) => {
    const stored = run !== undefined ? await readRelay($, run) : undefined
    const relay = stored !== null && typeof stored === 'object' && (stored as Relay).run === run && typeof (stored as Relay).sessions === 'object' ? (stored as Relay) : null
    const sessions = linkedSessions({ self, ...(run !== undefined ? { run } : {}), relay, others, now })
    const out: HistoryShown['linked'] = []
    for (const session of sessions) out.push({ session, reg: session.session !== undefined ? await fullRegistry($, session.session) : null })
    return out
  }
  if (key.startsWith('run:')) {
    const run = board?.runs.find(r => r.id === key.slice(4))
    if (!run) return null
    // Les discussions qui l'ont portée : leurs spécialistes de cette mission, ou leur fichier à part qui la reprend.
    // Ses workers ont leur pastille : ils ne se fondent pas dans le manager.
    const stored = await readRelay($, run.id)
    const relayIds = stored !== null && typeof stored === 'object' && typeof (stored as Relay).sessions === 'object' ? Object.keys((stored as Relay).sessions) : []
    const linkedIds = new Set([...heads.filter(h => h.run === run.id).map(h => h.session), ...relayIds])
    const self: SessionRegistry | null = await read($, registryAtom)
    if (self?.run === run.id) linkedIds.add(self.session)
    // Un registre en morceaux peut tenir les spécialistes de la mission ailleurs que dans son en-tête.
    const isMaybe = (h: SessionRegistry) => (h.parts ?? 1) > 1 && h.updatedAt >= run.startedAt && self !== null && isSameProject(self.root, h.root)
    const carriers = heads.filter(h => !linkedIds.has(h.session) && (h.agents.some(a => a.run === run.id) || isMaybe(h))).map(h => h.session)
    for (const id of await rebuiltIds($)) {
      if (id.startsWith('run-') || carriers.includes(id) || linkedIds.has(id)) continue
      if ((await readRebuilt($, id))?.runs?.includes(run.id)) carriers.push(id)
    }
    const regs: SessionRegistry[] = []
    // Cette discussion, quand elle l'a portée (et n'en est pas un worker) : son registre tel qu'il est maintenant.
    if (self && !linkedIds.has(self.session) && self.agents.some(a => a.run === run.id)) regs.push(self)
    for (const id of carriers) {
      const reg = await fullRegistry($, id)
      if (reg) regs.push(reg)
    }
    const view = runRegistry(run, regs, await readRebuilt($, runFileId(run.id), `run:${run.id}`), now)
    const linkedHeads = [...heads.filter(h => h.run === run.id), ...(self?.run === run.id ? [self] : [])]
    return { key, title: run.title, self: view, linked: await linkedOf(view, run.id, linkedHeads) }
  }
  if (key.startsWith('session:')) {
    const self = await fullRegistry($, key.slice(8))
    if (!self) return null
    return { key, title: self.title ?? self.session.slice(0, 8), self, linked: await linkedOf(self, undefined, heads) }
  }
  return null
}

/** Relit le sélecteur, et la vue de l'entrée choisie s'il y en a une. */
export async function refreshHistory($: any) {
  const self: SessionRegistry | null = await read($, registryAtom)
  if (!self) return
  const board: Board | null = await read($, boardAtom)
  const heads = await readAllHeads($, self.session)
  const entries = historyEntries(board, self, heads)
  if (JSON.stringify(entries) !== JSON.stringify(await read($, historyAtom))) await update($, historyAtom, () => entries)
  const key = (await read($, uiAtom)).agentsHistory
  const found = key !== undefined && key !== 'now' ? await buildShown($, key, board, heads) : null
  const shown = found ?? (key !== undefined && key !== 'now' ? { key, title: 'introuvable', self: emptyRegistry(key, '', 0), linked: [] } : null)
  if (JSON.stringify(shown) !== JSON.stringify(historyShown)) {
    historyShown = shown
    $.ui.invalidate('ui.render')
  }
}

/**
 * S1, S18 et S21 : les lignes de l'ancien champ des spécialistes d'une mission vont dans le fichier
 * de la mission, puis le champ se vide dans le board (liste vide : une version d'avant qui le lirait
 * ne casse pas). Rien n'est vidé tant que la copie relue ne tient pas toutes ses lignes.
 */
const migrateRunAgents = async ($: any) => {
  const board: Board | null = await read($, boardAtom)
  const legacy = (board?.runs ?? []).filter(r => (r.agents?.length ?? 0) > 0)
  if (legacy.length === 0) return
  for (const run of legacy) {
    const rows = rowsFromRun(run)
    if (rows.length === 0) continue
    // Un fichier de la mission qui ne se relit pas n'est pas réécrit : cette mission attend.
    await updateRebuilt($, runFileId(run.id), `run:${run.id}`, before => unionRebuilt(before, { v: 1, session: `run:${run.id}`, agents: [], rows, runs: [run.id] }))
  }
  // Ce que le fichier de chaque mission tient, relu après l'écriture : seule une mission dont toutes
  // les lignes y sont perd les siennes (une fusion a pu en apporter d'autres entre-temps).
  const copied = new Map<string, Set<string>>()
  for (const run of legacy) copied.set(run.id, new Set(((await readRebuilt($, runFileId(run.id), `run:${run.id}`))?.rows ?? []).map(r => r.key)))
  await commit($, b => {
    const next = stripRunAgents(b, run => rowsFromRun(run).every(r => copied.get(run.id)?.has(r.key) === true))
    return next ? { board: next, fx: { toasts: [], openPane: false, note: 'none' as const } } : null
  })
}

/** Les missions déjà reprises depuis les transcripts (Q14), sur ce poste : une fois chacune. */
const REBUILT_RUNS_KEY = 'agentsRebuiltRuns'
let isRebuildingRuns = false
let isRunsRebuildDone = false

/** Le nom de dossier que Claude Code donne aux transcripts d'un projet : sa racine, chaque signe non alphanumérique en tiret. */
const projectSlug = (root: string): string => root.replace(/[^A-Za-z0-9]/g, '-')

/** Les transcripts de session du projet (et de ses worktrees) : chemin, date. */
const projectTranscripts = async ($: any, root: string): Promise<{ path: string; id: string; mtime: number }[]> => {
  // Le même dossier que la garde de lecture (F4) : rien n'est listé qu'elle refuserait ensuite.
  const home = await claudeDir($)
  if (!home || root === '') return []
  const slug = projectSlug(root)
  const out: { path: string; id: string; mtime: number }[] = []
  try {
    for (const dir of (await $.fs.list(`${home}/projects`)) as { name: string; kind: string }[]) {
      // Le projet, ou un de ses worktrees (`<racine>/.claude/worktrees/…`) ; pas un voisin au même début.
      if (dir.kind !== 'dir' || (dir.name !== slug && !dir.name.startsWith(`${slug}--claude-worktrees-`))) continue
      for (const f of (await $.fs.list(`${home}/projects/${dir.name}`)) as { name: string; kind: string; mtimeMs: number }[]) {
        const id = /^([0-9a-f-]{8,})\.jsonl$/i.exec(f.name)?.[1]
        if (f.kind === 'file' && id) out.push({ path: `${home}/projects/${dir.name}/${f.name}`, id, mtime: f.mtimeMs })
      }
    }
  } catch {
    // Dossier des transcripts hors d'atteinte : rien à reprendre.
  }
  return out
}

/**
 * Q14 : au premier affichage de l'onglet, les missions existantes (en cours et archivées) retrouvent
 * leur frise depuis les transcripts, une fois chacune, et seulement celles d'avant la première reprise
 * sur ce poste (les suivantes sont suivies en direct). Les discussions d'une mission : celle qui la
 * tient, ses workers (relais), les registres qui la citent, les tickets passés « en cours »,
 * et celles dont le transcript contient un appel de ses anciennes lignes. Ce qui est reconstruit
 * va dans leur fichier à part (S13, S20) ; pour cette discussion, dans son propre registre. Une
 * ligne retrouvée, une fois sa copie relue, quitte le fichier de la mission (S18).
 */
const rebuildPastRuns = async ($: any) => {
  if (isRebuildingRuns || isRunsRebuildDone) return
  isRebuildingRuns = true
  try {
    const board: Board | null = await read($, boardAtom)
    const self: SessionRegistry | null = await read($, registryAtom)
    if (!board || !self) return
    // `since` : la première reprise sur ce poste ; les missions nées après sont suivies en direct.
    let done: string[] = []
    let since = await $.clock.now()
    try {
      const kept = (await $.store.get(REBUILT_RUNS_KEY)) as { since?: unknown; done?: unknown } | undefined
      if (kept && typeof kept.since === 'number') since = kept.since
      if (kept && Array.isArray(kept.done)) done = kept.done.filter((x): x is string => typeof x === 'string')
    } catch {
      return
    }
    const save = () => quietly(() => $.store.set(REBUILT_RUNS_KEY, { since, done }))
    // Une mission dont l'ancien champ n'est pas encore recopié attend la migration.
    const todo = board.runs.filter(r => !done.includes(r.id) && r.startedAt <= since && (r.agents?.length ?? 0) === 0)
    if (todo.length === 0) {
      await save()
      isRunsRebuildDone = true
      return
    }
    const now = await $.clock.now()
    const heads = await readAllHeads($, self.session)
    const transcripts = await projectTranscripts($, self.root || board.root)
    // Les anciennes lignes encore sans session, de toutes les missions à reprendre : un seul passage
    // sur les transcripts du projet, chaque clé retrouvée sortant de la recherche.
    const looseRuns = new Map<string, string>()
    for (const run of todo) for (const r of (await readRebuilt($, runFileId(run.id), `run:${run.id}`))?.rows ?? []) looseRuns.set(r.key, run.id)
    const keyHolders = new Map<string, Set<string>>()
    const oldest = minOf(todo.map(r => runWindow(r).s))
    for (const t of transcripts) {
      if (looseRuns.size === 0) break
      if (t.mtime < oldest) continue
      const text = await readTranscript($, t.path)
      if (text === null) continue
      for (const [key, runId] of [...looseRuns]) {
        if (!text.includes(key)) continue
        looseRuns.delete(key)
        const holders = keyHolders.get(runId) ?? new Set<string>()
        holders.add(t.id)
        keyHolders.set(runId, holders)
      }
    }
    // La piste d'une session, relue une fois pour toutes ses missions.
    const mainLanes = new Map<string, AgentLane | null>()
    const mainOf = async (path: string): Promise<AgentLane | null> => {
      if (!mainLanes.has(path)) {
        const text = await readTranscript($, path)
        mainLanes.set(path, text !== null ? laneFromTranscript(text, true) : null)
      }
      return mainLanes.get(path) ?? null
    }
    for (const run of todo) {
      const w = runWindow(run)
      const ids = new Set<string>(keyHolders.get(run.id) ?? [])
      if (run.owner) ids.add(run.owner)
      const stored = await readRelay($, run.id)
      if (stored !== null && typeof stored === 'object' && typeof (stored as Relay).sessions === 'object') for (const id of Object.keys((stored as Relay).sessions)) ids.add(id)
      for (const h of heads) if (h.run === run.id || h.agents.some(a => a.run === run.id)) ids.add(h.session)
      for (const t of run.tickets) if (t.by) ids.add(t.by)
      const found = new Set<string>()
      let isComplete = true
      for (const id of ids) {
        const transcript = id === self.session ? self.transcript : (heads.find(h => h.session === id)?.transcript ?? transcripts.find(t => t.id === id)?.path)
        if (!transcript) continue
        // R3 (S31) : une discussion qui a porté la mission puis l'a rendue ne lui donne que les spécialistes de sa période.
        const holder = id === self.session ? self : heads.find(h => h.session === id)
        const agents = agentsOfRun(await transcriptAgents($, transcript), run, board.runs).filter(a => !holder || carriedRunAt([run], holder, a.lane.startedAt!) === run.id)
        const whole = await mainOf(transcript)
        const main = whole ? clipLane(whole, w) : null
        if (agents.length === 0 && (main?.segments ?? []).length === 0) continue
        if (id === self.session) {
          // Cette discussion se rattrape elle-même, dans son propre registre (jamais de fichier à part pour elle).
          // Comme catchUpOwn : les appels en vol ne se closent pas, et rien de ce que les traces couvrent ne revient.
          const inFlight = new Set(agentCalls)
          const traces = await readTraces($)
          await commitRegistry($, r => {
            const rebuilt = applyRebuilt(r, { v: 1, session: r.session, agents, ...(main ? { main } : {}) }, now, inFlight)
            const next = applyTraces(rebuilt, traces) ?? rebuilt
            return next === r ? null : next
          })
        } else if (!(await updateRebuilt($, id, id, before => withRun(before, id, run, agents, main)))) {
          isComplete = false
          continue
        }
        // La copie relue : seuls les appels qui y sont vraiment comptent comme retrouvés.
        const kept = id === self.session ? ((await read($, registryAtom)) as SessionRegistry | null)?.agents.map(a => a.key) ?? [] : ((await readRebuilt($, id))?.agents ?? []).map(a => a.meta.toolUseId)
        for (const a of agents) if (a.meta.toolUseId && kept.includes(a.meta.toolUseId)) found.add(a.meta.toolUseId)
      }
      // S18 : une ligne retrouvée dans le transcript de sa session quitte le fichier de la mission.
      if (found.size > 0) {
        const isOut = await updateRebuilt($, runFileId(run.id), `run:${run.id}`, before => (before?.rows?.some(r => found.has(r.key)) ? { ...before, rows: before.rows.filter(r => !found.has(r.key)) } : null))
        if (!isOut) isComplete = false
      }
      // Une écriture refusée : la mission se reprendra à la prochaine ouverture.
      if (!isComplete) continue
      done.push(run.id)
      await save()
    }
    isRunsRebuildDone = todo.every(r => done.includes(r.id))
    await refreshHistory($)
  } finally {
    isRebuildingRuns = false
  }
}

// ─── Prix des modèles (coût estimé des spécialistes) ───────────────────────
//
// Q15 : les prix de ccusage, comme stats-board, repris ici pour que les deux plugins restent
// indépendants. Relevés au plus une fois par jour, essai raté compris, gardés dans `$.store`
// d'une session à l'autre. Sans npx, sans `$.process.run` ou en échec : pas de prix, et la carte
// dit « coût indisponible ». F1 : une version exacte de ccusage, lancée depuis le dossier du mod
// (jamais celui du projet, dont un `.npmrc` détournerait le téléchargement), le registre npm
// officiel imposé.

const PRICES_KEY = 'agentPrices'
const DAY_MS = 86_400_000
/** Les discussions des 60 derniers jours suffisent à tirer les prix des modèles en usage. */
const PRICES_SINCE_MS = 60 * DAY_MS
/** La version de ccusage lancée (F1) : publiée depuis plus de deux semaines, essayée sur ce poste. */
const CCUSAGE = 'ccusage@20.0.30'
const NPM_REGISTRY = 'https://registry.npmjs.org/'
/** `at` : le relevé des prix ; `triedAt` : le dernier essai, réussi ou non (au plus un par jour). */
type KeptPrices = { at: number; prices: Record<string, UnitPrices>; triedAt?: number }
const pricesAtom = atom({ plugin: 'flow-board', key: 'agentPrices' } as const, null as KeptPrices | null)
let isPricing = false
/** Le lanceur de npx qui a marché (Windows en a plusieurs) ; le premier essai les parcourt. */
let npxLauncher: string[] | null = null

const runNpx = async ($: any, args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> => {
  const tries = npxLauncher ? [npxLauncher] : [['npx'], ['npx.cmd'], ['cmd.exe', '/d', '/s', '/c', 'npx']]
  let first: unknown = null
  for (const l of tries) {
    try {
      const res = await $.process.run([...l, ...args], {
        timeoutMs: 240_000,
        cwd: String($.plugin.root),
        env: { NO_COLOR: '1', FORCE_COLOR: '0', npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_registry: NPM_REGISTRY },
      })
      npxLauncher = l
      return { exitCode: res.exitCode, stdout: String(res.stdout ?? ''), stderr: String(res.stderr ?? '') }
    } catch (err) {
      first ??= err
      // Lancé mais trop lent : un autre lanceur ne ferait pas mieux.
      if (/time|still running|délai/i.test(String(err))) break
    }
  }
  throw first ?? new Error('npx introuvable')
}

/** `AAAAMMJJ` d'un instant, pour `--since` de ccusage. */
const ymd = (ms: number): string => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '')

/**
 * Relève les prix des modèles par ccusage (`claude session --json`), au plus une fois par jour ;
 * second essai `--offline` si le barème en ligne échoue. Hors d'un hook d'outil : ccusage prend
 * quelques secondes. Un échec garde les prix d'avant (ou aucun) jusqu'au lendemain.
 */
const refreshPrices = async ($: any) => {
  if (isPricing) return
  isPricing = true
  try {
    const now = await $.clock.now()
    let kept: KeptPrices | null = await read($, pricesAtom)
    let isKnown = kept !== null
    if (kept === null) {
      await quietly(async () => {
        const stored = (await $.store.get(PRICES_KEY)) as KeptPrices | undefined
        isKnown = true
        if (stored && typeof stored.at === 'number' && stored.prices && typeof stored.prices === 'object') kept = stored
      })
    }
    if (kept !== null && now - (kept.triedAt ?? kept.at) < DAY_MS) {
      await update($, pricesAtom, () => kept)
      return
    }
    // L'essai compte avant même d'aboutir : un échec ne se retente que le lendemain.
    const tried: KeptPrices = { at: kept?.at ?? 0, prices: kept?.prices ?? {}, triedAt: now }
    await update($, pricesAtom, () => tried)
    // Des prix gardés qu'on n'a pas pu relire ne s'écrasent pas.
    if (isKnown) await quietly(() => $.store.set(PRICES_KEY, tried))
    const args = ['-y', CCUSAGE, 'claude', 'session', '--json', '--since', ymd(now - PRICES_SINCE_MS)]
    const once = async (offline: boolean): Promise<unknown> => {
      const res = await runNpx($, offline ? [...args, '--offline'] : args)
      if (res.exitCode !== 0) throw new Error(res.stderr.split('\n')[0] || `code ${res.exitCode}`)
      // Ce qui précède la première accolade (messages de npx) est ignoré, comme dans stats-board.
      const start = res.stdout.indexOf('{')
      const end = res.stdout.lastIndexOf('}')
      if (start < 0 || end < start) throw new Error('sortie illisible (pas de JSON)')
      return JSON.parse(res.stdout.slice(start, end + 1))
    }
    let json: unknown
    try {
      json = await once(false)
    } catch {
      json = await once(true)
    }
    const value: KeptPrices = { at: now, prices: pricesFromCcusage(json), triedAt: now }
    await update($, pricesAtom, () => value)
    await quietly(() => $.store.set(PRICES_KEY, value))
    $.ui.invalidate('ui.render')
  } catch {
    // ccusage absent ou en échec : « coût indisponible », sans erreur.
  } finally {
    isPricing = false
  }
}

// ─── Frise : segments et repères en direct ────────────────────────────────
//
// Chaque requête au modèle et chaque appel d'outil devient un segment daté de sa piste : celle
// du spécialiste qui le fait (`agentId`), ou celle de la session (MAIN). Règles de l'essai du
// Frise : Réflexion du début de la requête au premier morceau de texte ou d'outil,
// Rédaction le temps d'un bloc de texte, l'appel d'outil dès que le modèle l'écrit.

/** La piste d'une boucle : celle du spécialiste, ou celle de la session (fil principal). */
const laneOfLoop = (agentId: unknown): string => (typeof agentId === 'string' && agentId !== '' ? agentId : MAIN)

/** Les appels dont le modèle a commencé l'écriture (morceau `tool`) : leur segment part de là. */
const toolWritten = new Map<string, number>()
/** Une demande d'autorisation en cours, par piste et par outil : le début de l'attente de la personne. */
const permissionAt = new Map<string, number>()
/** La durée hors autorisation de chaque appel (`classic.PostToolUse`). */
const toolDurations = new Map<string, number>()
/** Le dernier `classic.Stop` listait des tâches de fond : le repos qui suit est une attente. */
let hasBackgroundWork = false

/** Le dernier `classic.Stop` portait sa liste de tâches de fond (une version qui ne la donne pas : repli sur `$.agent.list()`). */
let hasBackgroundList = false

const isModelSegment = (s: AgentSegment): boolean => s.k === 'think' || s.k === 'write'

/** Un repère sur une piste ; un suivi raté ne gêne rien. */
const markLane = ($: any, lane: string, mark: AgentMark) => quietly(() => commitRegistry($, reg => addRegistryMark(reg, lane, mark, mark.at)))

/** La piste du lanceur d'un spécialiste (son parent, ou la session) et sa clé. */
const launcherOf = async ($: any, agentId: string): Promise<{ lane: string; key: string } | null> => {
  const reg: SessionRegistry | null = await read($, registryAtom)
  const agent = reg?.agents.find(a => a.agentId === agentId)
  return agent ? { lane: agent.parent ?? MAIN, key: agent.key } : null
}

/**
 * Un appel d'outil devient un segment de sa piste : ouvert à son écriture par le modèle (ou à son
 * départ), fermé à son retour. Une question posée est une attente de la personne ; une
 * autorisation demandée coupe le segment par une attente de la personne (essai, point 5).
 */
const timedTool = async ($: any, e: any, inner: () => Promise<any>) => {
  const lane = laneOfLoop(e.agentId)
  const id = String(e.tool_use_id ?? '')
  const tool = String(e.tool)
  const written = toolWritten.get(id)
  toolWritten.delete(id)
  const startedAt = written ?? (await $.clock.now())
  const arg = shortArg(tool, e as Record<string, unknown>)
  const seg: AgentSegment = { k: tool === 'AskUserQuestion' ? 'waitPerson' : 'tool', s: startedAt, f: toolFamily(tool), t: tool }
  if (arg !== undefined) seg.a = arg
  await quietly(() => commitRegistry($, reg => openSegment(reg, lane, seg, startedAt)))
  let ran: any
  try {
    ran = await inner()
    return ran
  } finally {
    await quietly(async () => {
      const end = await $.clock.now()
      const permission = permissionAt.get(`${lane}|${tool}`)
      permissionAt.delete(`${lane}|${tool}`)
      const execMs = toolDurations.get(id)
      toolDurations.delete(id)
      const isError = ran === undefined || ran.isError === true || ran.deny !== undefined
      // Un spécialiste rendu `completed` dans l'appel : le lanceur l'a attendu au premier plan.
      const isForeground = tool === 'Agent' && (ran?.result as { status?: string } | undefined)?.status === 'completed'
      const patch: Partial<AgentSegment> = {}
      if (isError) patch.x = true
      if (isForeground) patch.k = 'waitAgent'
      await commitRegistry($, reg =>
        closeToolCall(reg, lane, tool, { end, patch, start: startedAt, ...(permission !== undefined && execMs !== undefined ? { permission: { at: permission, execMs } } : {}) }),
      )
      if (isError && ran?.deny === undefined) await markLane($, lane, { k: 'fail', at: end })
      if (!isError) {
        const lines = linesOf(tool, e as Record<string, unknown>)
        await commitRegistry($, reg => addLines(reg, lane, lines.added, lines.removed, end))
      }
      // Sur le manager : les commits et les verdicts de tests, d'où qu'ils viennent.
      if ((tool === 'Bash' || tool === 'PowerShell') && ran !== undefined && ran.deny === undefined) {
        const record = ran.result as { stdout?: unknown } | undefined
        const out = typeof record?.stdout === 'string' ? record.stdout : typeof ran.text === 'string' ? ran.text : ''
        const signals = commandSignals(String(e.command ?? ''), ran.isError !== true, out)
        if (signals.commit !== undefined) await markLane($, MAIN, { k: 'commit', at: end })
        if (signals.test !== undefined) await markLane($, MAIN, { k: 'test', at: end, ok: signals.test })
      }
    })
  }
}

/**
 * Rend l'issue du nom décidé (`fx.discussionTitle`) quand il n'a pas été posé tel quel, et la réponse de l'outil le dit
 * alors : `refused` (la discussion garde le sien), `unnumbered` (posé sans son numéro, `fx.discussionNumber`).
 */
const afterChange = async ($: any, fx: Effects, board: Board): Promise<'refused' | 'unnumbered' | undefined> => {
  scheduleSave($)
  let named: 'refused' | 'unnumbered' | undefined
  if (fx.discussionTitle !== undefined && board.session) {
    const title = fx.discussionTitle
    const n = fx.discussionNumber
    const now = await $.clock.now()
    // Le nom décidé, revérifié dans la file des poses de la marque, qui le retient : une marque posée entre-temps (un
    // lancement, un appel parallèle) ou une lecture ratée l'emporte, et la discussion garde son nom. La marque est celle
    // de la discussion à l'écran, qui reçoit le titre : après un /clear ou un /resume dans ce processus, ce n'est plus
    // celle du tableau, et flow-board l'a peut-être déjà nommée.
    const here = await freshHereId($)
    if (await claimName($, here, title, now)) {
      // Le numéro déjà noté ne se met devant le titre qu'une fois la clé « numéro déjà mis » posée, et jamais dans une
      // autre discussion que celle du tableau, où la mission est née ; la marque, elle, garde le titre seul.
      const isNumbered = n !== undefined && here === board.session && (await claimNumber($, board.session, n, now))
      if (n !== undefined && !isNumbered) named = 'unnumbered'
      await quietly(() => $.store.set(discussionTitleKey(here), isNumbered ? `${numberHead(n)}${title}` : title))
    } else named = 'refused'
  }
  for (const text of fx.toasts.slice(0, 2)) await quietly(() => $.ui.toast(text))
  if (fx.openPane) await quietly(() => openUnasked($))
  await quietly(() => syncStatus($, board))
  return named
}

// ─── Date du second clic, gardée à part ───────────────────────────────────
//
// Le second clic (« Confirmer ») garde sa date dans `$.store`, une entrée par mission (la discussion
// du clic, sa date, et l'id du processus qui l'a gardée), réécrite à chaque clic : l'auto n'envoie d'ici
// que si l'« allumé à » fusionné la vaut, qu'elle vient de cette discussion et de ce processus. Un
// fichier de mission seul, forgé ou rejoué, ne rallume donc rien, même avec une date restée d'avant un
// redémarrage. L'entrée s'efface dès que cette discussion voit l'auto de cette mission éteint après ce
// clic (coupure, mise de côté, clôture, archivage, rapport prêt, pause du mod), mais pas par la fin de la
// discussion (elle prouve alors l'allumage à la relance : `relaunchVerdict`). Elle s'efface aussi quand cette
// discussion reprend explicitement la mission en pause « discussion fermée » (`retakenPaused`), à la fin d'un processus
// qui l'avait gardée sous un id qu'il n'a plus (après un `/clear`), quand la reprise à la relance est refusée pour de
// bon ou rate, et à l'effacement de la mission. Si `$.store` refuse l'écriture au clic, l'auto ne s'allume pas.

/** La date du clic gardée pour une mission : la discussion du clic, son « allumé à » et le processus qui l'a gardée. */
type AutoConfirm = { by: string; onAt: number; boot: string }

const confirmKey = (runId: string): string => `auto-confirm:${runId}`

/** L'id de ce processus (`autoBoot` de l'état de la session) : gardé après /reload-plugins, neuf après un redémarrage. */
const bootAtom = atom({ plugin: 'flow-board', key: 'autoBoot' } as const, '')

/** Pose l'id de ce processus au premier chargement du mod ; un rechargement le garde. */
const ensureBoot = async ($: any): Promise<string> => {
  const kept = await read($, bootAtom)
  if (kept !== '') return kept
  const boot = `${await $.clock.now()}-${Math.random().toString(36).slice(2)}`
  await update($, bootAtom, was => (was === '' ? boot : was))
  return read($, bootAtom)
}

/** Une date du clic relue : bornée ici (un id de discussion, une date lisible, un id de processus), sinon aucune. */
const readConfirmValue = (value: unknown): AutoConfirm | null => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const x = value as Record<string, unknown>
  const isDate = typeof x.onAt === 'number' && Number.isFinite(x.onAt) && x.onAt >= 0
  const isId = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= 200
  return isId(x.by) && isId(x.boot) && isDate ? { by: x.by, onAt: x.onAt as number, boot: x.boot } : null
}

/** Les dates du clic lues depuis le chargement du mod, par mission (null : aucune) ; une lecture ratée ne s'y garde pas. */
const confirms = new Map<string, AutoConfirm | null>()

const readConfirm = async ($: any, runId: string): Promise<AutoConfirm | null> => {
  if (confirms.has(runId)) return confirms.get(runId)!
  try {
    const value = readConfirmValue(await $.store.get(confirmKey(runId)))
    confirms.set(runId, value)
    return value
  } catch {
    // Illisible ce coup-ci : aucune date, donc aucun envoi, et on relira.
    return null
  }
}

/** Garde la date d'un clic de cette discussion, pour ce processus ; faux quand `$.store` refuse l'écriture. */
const writeConfirm = async ($: any, runId: string, by: string, onAt: number): Promise<boolean> => {
  const value: AutoConfirm = { by, onAt, boot: await ensureBoot($) }
  try {
    await $.store.set(confirmKey(runId), value)
    confirms.set(runId, value)
    return true
  } catch {
    return false
  }
}

/**
 * Oublie la date du clic d'une mission : d'abord ici (rien n'envoie plus d'ici), puis dans `$.store`,
 * l'entrée de cette discussion, relue juste avant : celle d'une autre discussion (un nouveau clic
 * là-bas) reste, et son auto se juge là-bas ; sauf pour une mission effacée (`isErased`), dont l'entrée
 * part quelle que soit sa discussion.
 */
const forgetConfirm = async ($: any, runId: string, here: string, isErased = false, onlyAt?: number) => {
  confirms.set(runId, null)
  await quietly(async () => {
    // Une mission effacée emporte l'entrée de n'importe quelle discussion : il n'y a plus d'auto à juger.
    const kept = isErased ? null : readConfirmValue(await $.store.get(confirmKey(runId)))
    // `onlyAt` : seulement la date que cet appel a gardée ; une autre (un clic « Confirmer » arrivé entre-temps) reste, relue ensuite.
    if (onlyAt !== undefined && kept !== null && kept.onAt !== onlyAt) {
      confirms.delete(runId)
      return
    }
    if (isErased || (kept !== null && kept.by === here)) await $.store.delete(confirmKey(runId))
  })
}

/** La date du clic que cette discussion (`here`) garde pour cette mission dans ce processus, null sinon. */
const confirmedAtFor = async ($: any, run: Run, here: string): Promise<number | null> => {
  const kept = await readConfirm($, run.id)
  // Lecture seule (un dessin peut l'appeler) : l'id du processus se pose au démarrage du mod ; vide, rien ne vaut.
  const boot = await read($, bootAtom)
  return kept !== null && boot !== '' && kept.by === here && kept.boot === boot ? kept.onAt : null
}

/**
 * Les dates du clic à oublier après un changement du board : celles d'une mission dont l'auto était
 * allumé et ne l'est plus, sauf quand il s'éteint par la fin de la discussion (la raison enregistrée « discussion
 * fermée » : la date prouve l'allumage à la relance), ou qui a quitté le board (effacée) ; et celles d'une mission que
 * cette discussion vient de prendre de nouveau explicitement, son auto en pause « discussion fermée » ou « plus rien ne
 * peut avancer sans toi » (`retakenPaused`) : pour la seconde, avec la trace de reprise d'un autre processus, celle de
 * ce processus gardant la règle de la reprise dans un processus vivant (relue illisible : rien n'est effacé, et
 * l'effacement se refait plus tard). Une pause « plus rien ne peut avancer sans toi » efface la date du clic pour de bon.
 * Les traces de retrait gardées s'oublient pour tout auto éteint, la fin de la discussion comprise.
 */
const pruneConfirms = async ($: any, before: Board, after: Board) => {
  const gone = before.runs.filter(run => {
    const now = after.runs.find(r => r.id === run.id)
    return !now || (isAutoOn(run) && !isAutoOn(now))
  })
  // La prise d'une mission en pause « discussion fermée » ou « plus rien ne peut avancer sans toi » : lue seulement quand une mission de `after` en a une.
  const mayRetake = after.runs.some(r => r.status === 'active' && (autoPauseWhy(r) === AUTO_STOPS.ended || autoPauseWhy(r) === AUTO_STOPS.stuck))
  const boot = mayRetake ? await read($, bootAtom) : ''
  const retaken = mayRetake ? retakenPaused(before, after, boot).filter(id => !gone.some(r => r.id === id)) : []
  if (gone.length === 0 && retaken.length === 0) return
  // Relu sans le garder : appelée aussi pendant une fin de discussion, après que `session.end` a vidé le cache.
  const here = await freshHereId($)
  for (const run of gone) {
    const left = after.runs.find(r => r.id === run.id)
    const isErased = left === undefined
    if (isErased || autoPauseWhy(left) !== AUTO_STOPS.ended) await forgetConfirm($, run.id, here, isErased)
    // Une pause « plus rien ne peut avancer sans toi » : sa trace seule doit la prouver à la relance, et la date du
    // clic s'efface pour de bon (un effacement refusé se note et se refait).
    const onAt = autoDatesOf(run).onAt
    if (!isErased && autoPauseWhy(left) === AUTO_STOPS.stuck && onAt !== undefined) await forgetProofFor($, run.id, here, onAt, { isConfirmOnly: true })
    await forgetOwnTraces($, run.id, here, isErased)
  }
  for (const id of retaken) {
    const run = after.runs.find(r => r.id === id)!
    const onAt = autoDatesOf(run).onAt
    // « Plus rien ne peut avancer sans toi » : la date du clic à son « allumé à », et la trace d'un autre processus ;
    // celle de ce processus reste (la reprise dans le processus qui a posé la pause garde sa règle).
    if (autoPauseWhy(run) === AUTO_STOPS.stuck && onAt !== undefined) await forgetProofFor($, id, here, onAt, { keepBoot: boot })
    else if (onAt === undefined) await forgetConfirm($, id, here)
    else await forgetProofFor($, id, here, onAt)
  }
}

// ─── Traces de retrait écrites ici, gardées à part ────────────────────────
//
// Les traces « ↻ Renvoyer » et « répondue » que cette discussion écrit se gardent aussi dans `$.store`,
// une entrée par mission, avec la discussion et le processus, comme la date du clic : tant que l'auto
// d'une mission est allumé au nom de cette discussion, la date du clic gardée ici (même mis en pause par
// l'ouverture d'une autre mission), la fusion ne lui applique qu'elles (`mergeBoards`, `own`), et une
// trace forgée ou rejouée ne retire rien ici. Écrites au moment du retrait, par un changement fait ici (jamais par une fusion) ;
// effacées quand l'auto s'éteint (la fin de la discussion comprise, qui garde pourtant la date du clic) et à
// l'effacement de la mission ; un nouveau processus ne lit jamais celles d'un processus d'avant ; les 100 plus récentes de
// chaque sorte. Reconnues après /reload-plugins, pas après un redémarrage (l'auto est alors en pause
// « allumage non confirmé ici »).

/** Les traces gardées pour une mission : la discussion qui les a écrites, le processus, et les traces. */
type StoredTraces = { by: string; boot: string; traces: OwnTraces }

const tracesKey = (runId: string): string => `auto-traces:${runId}`

/** Des traces gardées relues : bornées ici (un id de discussion et de processus, des traces lisibles, 100 de chaque sorte), sinon aucune. */
const readTracesValue = (value: unknown, runId: string): StoredTraces | null => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const x = value as Record<string, unknown>
  const isId = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= 200
  if (!isId(x.by) || !isId(x.boot)) return null
  const list = (v: unknown) => (Array.isArray(v) ? v : []) as OwnTraces['resent'] & OwnTraces['answered']
  return { by: x.by, boot: x.boot, traces: addOwnTraces({ runId, resent: [], answered: [] }, { runId, resent: list(x.resent), answered: list(x.answered) }) }
}

/** Les traces gardées lues depuis le chargement du mod, par mission (null : aucune) ; une lecture ratée ne s'y garde pas. */
const ownTraceCache = new Map<string, StoredTraces | null>()

const readOwnTraces = async ($: any, runId: string): Promise<StoredTraces | null> => {
  if (ownTraceCache.has(runId)) return ownTraceCache.get(runId)!
  try {
    const value = readTracesValue(await $.store.get(tracesKey(runId)), runId)
    ownTraceCache.set(runId, value)
    return value
  } catch {
    // Illisibles ce coup-ci : aucune trace d'ici ne retire rien (sens sûr), et on relira.
    return null
  }
}

/**
 * Les traces que cette discussion (`here`) a écrites pour cette mission, dans ce processus ; aucune sinon.
 * Une trace datée à plus d'une minute dans le futur est ramenée à maintenant, comme celles de la mission
 * (`clampFuture`) ; la fusion ne la compte en plus jamais plus tard que la trace de la mission de même clé.
 */
const ownTracesHere = async ($: any, runId: string, here: string): Promise<OwnTraces> => {
  const kept = await readOwnTraces($, runId)
  const boot = await read($, bootAtom)
  if (kept === null || boot === '' || kept.by !== here || kept.boot !== boot) return { runId, resent: [], answered: [] }
  const now = await $.clock.now()
  const atMost = <T extends { at: number }>(t: T): T => (t.at > now + 60_000 ? { ...t, at: now } : t)
  return { runId, resent: kept.traces.resent.map(atMost), answered: kept.traces.answered.map(atMost) }
}

/**
 * Pour la fusion : les traces écrites ici, pour chaque mission dont l'auto est allumé au nom de cette
 * discussion avec la date du clic gardée ici (`isAutoLitBy`), qu'il envoie d'ici ou y reprenne sans
 * nouveau clic (mis en pause par l'ouverture d'une autre mission) ; les autres missions reçoivent
 * l'union. L'id de la discussion est relu sans le garder : la sauvegarde d'une fin de discussion passe
 * par ici, après que `session.end` a vidé le cache.
 */
const ownTracesFor = async ($: any, board: Board | null): Promise<OwnTraces[]> => {
  if (board === null || board.delegate) return []
  const here = await freshHereId($)
  const out: OwnTraces[] = []
  for (const run of board.runs) {
    const at = await confirmedAtFor($, run, here)
    // Une date du clic qui ne s'est pas lue (`readConfirm` ne garde pas l'échec) : dans le doute, allumé d'ici.
    if (isAutoLitBy(run, here, at === null && !confirms.has(run.id) ? 'unread' : at)) out.push(await ownTracesHere($, run.id, here))
  }
  return out
}

/** Les écritures et oublis des traces gardées, un à la fois et dans l'ordre. */
let tracesChain: Promise<unknown> = Promise.resolve()

const inTracesChain = async (work: () => Promise<void>) => {
  const next = tracesChain.then(work, work)
  tracesChain = next.catch(() => undefined)
  await next
}

/**
 * Garde les traces qu'un changement fait ici (une transition du board, pas une fusion) vient d'écrire
 * sur la mission active. Gardées d'abord pour ce chargement du mod : une écriture que `$.store` refuse
 * ne les perd qu'au rechargement (une copie en retard ramène alors une marque ou une question : elle
 * bloque, rien ne repart).
 */
const recordOwnTraces = async ($: any, before: Board, after: Board) => {
  const written = writtenTraces(before, after)
  if (!written || (written.resent.length === 0 && written.answered.length === 0)) return
  await keepOwnTraces($, written)
}

/** Garde les traces écrites ici sur une mission (`recordOwnTraces`, ou une mission qui n'est plus active ici : `cancelDeferredHere`). */
const keepOwnTraces = async ($: any, written: OwnTraces) => {
  await inTracesChain(async () => {
    // Relu sans le garder, comme pour la fusion : jamais l'id d'avant un /clear remis dans le cache.
    const here = await freshHereId($)
    const boot = await ensureBoot($)
    const traces = addOwnTraces(await ownTracesHere($, written.runId, here), written)
    ownTraceCache.set(written.runId, { by: here, boot, traces })
    await quietly(() => $.store.set(tracesKey(written.runId), { by: here, boot, resent: traces.resent, answered: traces.answered }))
  })
}

/** Oublie les traces gardées d'une mission, comme la date du clic (`forgetConfirm`) : l'entrée de cette discussion, ou toute entrée d'une mission effacée. */
const forgetOwnTraces = async ($: any, runId: string, here: string, isErased = false) =>
  inTracesChain(async () => {
    ownTraceCache.set(runId, null)
    await quietly(async () => {
      const kept = isErased ? null : readTracesValue(await $.store.get(tracesKey(runId)), runId)
      if (isErased || (kept !== null && kept.by === here)) await $.store.delete(tracesKey(runId))
    })
  })

/** Après un changement du board : les notifications de l'auto (`isCarried` : de la seule mission portée ici) et l'oubli des dates du clic d'un auto éteint. */
const afterAuto = async ($: any, before: Board, after: Board, isCarried = false) => {
  await notifyAll($, autoNotices(isCarried ? carried(before) : before, isCarried ? carried(after) : after))
  await pruneConfirms($, before, after)
}

/** Ouvre le panneau de lui-même, sauf si la personne l'a fermé pendant la session. */
const openUnasked = async ($: any) => {
  const ui = await read($, uiAtom)
  if (ui.isPaneDismissed) return
  const panes = await $.ui.panes()
  if (panes.some((p: { id: string }) => p.id === PANE)) return
  await $.ui.open({ id: PANE, title: PANE_TITLE })
}

/** La ligne d'état sous le prompt ne sert que quand le bandeau est masqué. */
const syncStatus = async ($: any, board: Board | null) => {
  const ui = await read($, uiAtom)
  const run = activeRun(board)
  if (!run || !ui.isBandHidden) {
    await quietly(() => $.ui.status(undefined))
    return
  }
  const { skill } = focusOf(run)
  const t = countTickets(run.tickets)
  await quietly(() => $.ui.status(`${skill.glyph} ${skill.label}${t.total > 0 ? ` ${t.done}/${t.total}` : ''} · ${run.title}`))
}

const setLive = async ($: any, mode: 'idle' | 'working' | 'waiting' | 'agents', ask?: string | null) => {
  const now = await $.clock.now()
  await update($, liveAtom, live => ({
    mode,
    since: live.mode === mode && live.since > 0 ? live.since : now,
    ask: ask === undefined ? (mode === 'waiting' ? live.ask : null) : ask,
  }))
}

/**
 * Le `CODING_STANDARDS.md` à la racine du projet, s'il existe : les consignes des revues en écrivent
 * le chemin elles-mêmes. Laissé à la session, il manquait aux six fichiers de consignes d'un groupe.
 */
const standardsPath = async ($: any): Promise<string | null> => {
  const root = (await read($, boardAtom))?.root || (await sessionRoot($))
  if (!root) return null
  const path = `${normRoot(root)}/CODING_STANDARDS.md`
  let isThere = false
  await quietly(async () => {
    isThere = (await $.fs.exists(path)) === true
  })
  return isThere ? path : null
}

/**
 * Dans le dépôt de flow-board, la phrase des deux versions quand elles diffèrent (celle du mod installé,
 * qui tourne, et celle du dépôt) ; vide quand elles sont égales ou que l'une ne se lit pas. Le worker du
 * groupe B avait suivi la procédure du dépôt, qui citait un champ que le mod installé ne connaissait pas.
 */
const modVersionsNote = async ($: any): Promise<string> => {
  const root = (await read($, boardAtom))?.root || (await sessionRoot($))
  if (!root) return ''
  const installed = await installedVersion($)
  const source = await manifestVersion($, `${normRoot(root)}/${MOD_SOURCE}/.claude-plugin/plugin.json`)
  return installed && source && installed !== source ? `flow-board installé : ${installed} ; dépôt : ${source} : le mod qui tourne est l'installé. ` : ''
}

/**
 * La procédure et ses fichiers de méthode pour un lot sans groupes, cités comme dans la délégation
 * (`delegationText`) : ceux du dépôt quand le projet contient la source de flow-board, sinon les installés.
 */
const lotProcedure = async ($: any): Promise<LotProcedure> => {
  noteReferences($)
  const isSource = await hasModSource($)
  const cite = (installed: string, file: string): string => (isSource ? `${MOD_SOURCE}/${file} of the working folder (the repository's source, which prevails; else ${installed})` : installed)
  return {
    procedure: cite(procedurePath, PROCEDURE_FILE),
    tdd: `/${await commandFor($, 'tdd')}`,
    ticketReview: `/${await commandFor($, 'code-review')}`,
    securityMethod: cite(securityMethod, SECURITY_METHOD_FILE),
    readingMethod: cite(readingMethod, READING_METHOD_FILE),
  }
}

// ─── Note ajoutée au texte des skills ─────────────────────────────────────

/**
 * Le point 4 de la demande de revue renvoyée à un worker, la revue de sécurité désactivée pour le projet
 * (réglage relu à l'écriture de la demande) : l'avis se juge et se rend, sans relecteur.
 */
const LINKED_SECURITY_OFF_FR =
  "ne lancer aucun relecteur : la revue de sécurité est désactivée pour ce projet (réglage du tableau de bord) ; l'avis se donne quand même et se note au compte rendu : « revue de sécurité désactivée pour ce projet ; le groupe touchait : <zone> »"

/** Une revue de groupe en zone sensible n'applique rien seule : la session trie les constats. */
const SENSITIVE_NO_FIX_FR = `si un ticket du groupe touche une zone sensible (${SENSITIVE_AREAS_FR}), sans --fix : la session applique elle-même les seuls constats qu'elle retient`

/** Ce qu'une passe `/code-review --fix` fait d'un conflit entre la spec et une consigne. */
const NO_ARBITRATION = "elle ne tranche pas un conflit entre la spec et une consigne (CLAUDE.md, une demande de ma part) : elle ne corrige pas ce point et me le remonte"


// ─── Consignes du mode auto ───────────────────────────────────────────────
//
// Une mission en auto (il envoie d'ici : `isAutoHere`) reçoit, à la fin de la consigne de chaque skill,
// ce que Claude fait sans la personne : un bloc commun (l'accord du second clic, les choix déclarés avec
// leur origine, la question sensible tranchée seule à sa condition, les six catégories qui restent des
// questions bloquantes, la notification), puis le bloc
// de sa phase. Hors auto, la consigne est inchangée. Les six catégories sont celles que montre le
// premier clic sur « ⚡ Auto » (`AUTO_BLOCKS` de view.tsx) ; `consignes-coherentes.test.mjs` les compare.

/**
 * Les missions dont une consigne a porté le bloc du mode auto, depuis le chargement du mod, et celles dont l'auto était
 * allumé au nom de cette discussion avant sa relance (`setRelaunchVerdict`) : coupé ou en
 * pause ensuite, la réponse suivante de l'outil le dit une fois, selon l'état (`autoNotOnNotice`), sinon
 * Claude suivrait encore le bloc ; une pause dite « reprend d'elle-même » qui change ensuite sans reprendre
 * est redite une fois (`resumingSaid`).
 */
const autoNoted = new Set<string>()

/**
 * Les missions dont la réponse de l'outil a dit la pause qui reprend d'elle-même (`AUTO_PAUSED_RESUMING_NOTICE`) :
 * si la pause change ensuite sans reprendre (une coupure, la trace perdue), la réponse suivante le redit une fois.
 */
const resumingSaid = new Set<string>()

/**
 * Ce que la réponse de l'outil dit quand l'auto d'une mission dont la consigne portait le bloc est éteint par un
 * geste de la personne ou la fin de la mission, ou allumé ailleurs : les règles habituelles reviennent.
 */
export const AUTO_OFF_NOTICE =
  ' · Auto mode is OFF for this mission now (cut or stopped): the auto mode block of the skill instructions no longer applies; from now on, ask the user for every validation (button question) and every tracker write, as without the auto mode.'

/**
 * La pause « plus rien ne peut avancer sans toi » qui reprendra d'elle-même ici (sa trace gardée, la pause en place) :
 * ce n'est pas un arrêt ; rien ne part, et Claude ne demande pas ce que l'auto saute.
 */
const AUTO_PAUSED_RESUMING_NOTICE =
  ' · Auto mode is PAUSED for this mission now, not stopped: nothing more can go on without the user, whose blocking questions wait. It resumes by itself here once they are all answered. Until then nothing of the auto mode is sent: go on only with what those questions do not block; ask no button question for a validation the auto mode skips, and declare no validation skipped.'

/** La même pause, plus aucune question ouverte quand l'avis part (la reprise d'elle-même n'a pas encore eu lieu) : elle suit sous peu, rien à demander d'ici là. */
const AUTO_PAUSED_ANSWERED_NOTICE =
  ' · Auto mode is PAUSED for this mission now, not stopped: its blocking questions are all answered, and it resumes by itself here shortly. Until then nothing of the auto mode is sent: ask no button question for a validation the auto mode skips, and declare no validation skipped.'

/**
 * Toute autre pause (la raison, bornée par `autoStateOf` : une de `AUTO_STOPS` ou de `AUTO_PAUSES` ; neutralisée
 * quand même, son « · » d'une pause qui nomme la suite ne devient pas une section de la réponse) : elle ne reprend
 * pas d'elle-même, et les règles habituelles reviennent d'ici là.
 */
const autoPausedNotice = (why: string): string =>
  ` · Auto mode is PAUSED for this mission now (${neutralRelayed(why)}): it does not resume by itself; the user lights it again or cuts it. Until then nothing of the auto mode is sent, and the auto mode block of the skill instructions no longer applies: ask the user for every validation (button question) and every tracker write, as without the auto mode.`

/**
 * La pause « plus rien ne peut avancer sans toi » de `run` reprendra d'elle-même ici : sa trace gardée ici relue
 * (`resumeKey`), de ce processus, et la pause toujours en place (`isStuckResumable`), questions ouvertes ou non.
 * Ou, après une relance : le verdict gardé dit la reprise due pour `run`, la pause est encore celle du verdict
 * (`relaunchStillDue`) et une trace de cette discussion à la date du verdict se relit (la reprise attend les réponses).
 * Une lecture ratée : non (l'avis sans reprise, le sens sûr).
 */
const isResumingHere = async ($: any, board: Board, here: string, run: Run): Promise<boolean> => {
  let rec: StuckResume | null = null
  await quietly(async () => {
    rec = soundStuckResume(await $.store.get(resumeKey(run.id)))
  })
  const kept = rec as StuckResume | null
  if (kept === null) return false
  const boot = await read($, bootAtom)
  if (boot !== '' && kept.boot === boot && isStuckResumable(board, here, kept)) return true
  const v = await read($, relaunchAtom)
  return v?.kind === 'due' && v.run === run.id && kept.by === here && kept.onAt === v.onAt && relaunchStillDue(board, here, v)
}

/**
 * L'avis de la réponse de l'outil quand l'auto de `run` n'envoie plus d'ici, selon son état : éteint ou allumé
 * ailleurs (`AUTO_OFF_NOTICE`), la pause qui reprend d'elle-même, ou une autre pause, avec sa raison.
 */
const autoNotOnNotice = async ($: any, board: Board, run: Run): Promise<{ text: string; isResuming: boolean }> => {
  const here = await hereId($)
  const view = autoStateOf(run, board, here, await confirmedAtFor($, run, here))
  if (view.kind !== 'paused') return { text: AUTO_OFF_NOTICE, isResuming: false }
  if (await isResumingHere($, board, here, run)) return { text: openQuestions(run).length > 0 ? AUTO_PAUSED_RESUMING_NOTICE : AUTO_PAUSED_ANSWERED_NOTICE, isResuming: true }
  return { text: autoPausedNotice(view.why), isResuming: false }
}

/** La mission active ici est en auto et envoie d'ici : sa consigne porte le bloc du mode auto. */
const isAutoHere = async ($: any, board: Board | null): Promise<boolean> => {
  const run = activeRun(board)
  if (run === null || board === null) return false
  const here = await hereId($)
  return autoStateOf(run, board, here, await confirmedAtFor($, run, here)).kind === 'on'
}

/** La date du clic gardée ici pour la mission active, pour le dessin ; null sans mission ni clic gardé. */
const autoConfirmedHere = async ($: any, board: Board | null): Promise<number | null> => {
  const run = activeRun(board)
  return run ? await confirmedAtFor($, run, await hereId($)) : null
}

// ─── Claude prévenu de l'allumage ─────────────────────────────────────────
//
// Invariant : aucune étape de l'auto ne part d'un allumage avant que Claude en ait reçu la consigne
// dans cette discussion ; une consigne qui ne passe pas laisse l'auto en pause, jamais en envoi.
// Claude est prévenu par la consigne d'un skill qui porte le bloc du mode auto, ou par l'avis
// « auto allumé » d'une réponse de l'outil, donné une fois par allumage. L'état vit en mémoire du mod
// seulement : après `/reload-plugins` ou un redémarrage, Claude est prévenu une fois de plus.
// La reprise d'elle-même d'une pause « plus rien ne peut avancer sans toi » est un nouvel allumage : Claude
// en est prévenu par un rappel court (`autoAgainNotice`, `autoAgainText`) au lieu du bloc entier, seulement
// quand il a reçu le bloc pour l'allumage d'avant la pause, dans ce processus, et que la discussion n'a pas
// été compactée depuis (`canRemind`) ; sinon, le bloc entier, comme pour tout allumage.

/**
 * Les missions dont Claude a reçu la consigne du mode auto : l'id de la mission, et la date du clic gardée
 * ici (`confirmedAtFor`) de l'allumage pour lequel il l'a reçue. Un nouvel allumage a une autre date :
 * Claude repart non prévenu.
 */
const briefedAt = new Map<string, number>()

/** Claude a reçu la consigne de l'allumage en cours de la mission `run` (une date du clic gardée ici, la même). */
const isBriefed = async ($: any, run: Run): Promise<boolean> => {
  const at = await confirmedAtFor($, run, await hereId($))
  return at !== null && briefedAt.get(run.id) === at
}

/**
 * L'heure (horloge du mod) où Claude a reçu le bloc entier du mode auto de chaque mission, dans ce processus, et la
 * phase en cours alors : une compaction depuis l'a peut-être résumé, une autre phase a un autre bloc, et le rappel
 * court ne suffit plus.
 */
const blockAt = new Map<string, { at: number; phase: string }>()

/**
 * Les reprises d'elles-mêmes faites ici : l'id de la mission → la date du clic gardée pour la reprise (`at`) et celle
 * de l'allumage d'avant la pause (`from`), que la trace gardait.
 */
const resumedFrom = new Map<string, { at: number; from: number }>()

/**
 * Claude vient de recevoir la consigne du mode auto de `run` : la coupure ou la pause suivante lui sera dite
 * (`autoNoted`, `autoNotOnNotice`), et il est prévenu pour l'allumage en cours, seulement s'il est
 * celui que la consigne visait (`expectedAt`, la date du clic de son envoi, quand elle est connue).
 * `isBlock` : la consigne portait le bloc entier de la phase en cours (son heure et sa phase sont gardées), pas le rappel
 * court d'une reprise ni la consigne d'un autre skill déjà prévenu.
 */
const noteBriefed = async ($: any, run: Run, expectedAt?: number, isBlock = true) => {
  autoNoted.add(run.id)
  const at = await confirmedAtFor($, run, await hereId($))
  if (at === null || (expectedAt !== undefined && at !== expectedAt)) return
  briefedAt.set(run.id, at)
  if (isBlock) blockAt.set(run.id, { at: await $.clock.now(), phase: currentPhase(run).skill })
}

/**
 * L'allumage en cours de `run` est la reprise d'elle-même faite ici d'une pause dont Claude avait reçu le bloc
 * (`briefedAt` vaut la date d'avant la pause), dans ce processus, sans compaction de la discussion depuis l'heure de
 * ce bloc, et dans la même phase (une phase passée pendant la pause a un autre bloc, que sa consigne n'a pas porté en
 * pause) : un rappel court suffit. Dans le doute (registre illisible, compaction à la même heure), non : le bloc entier.
 */
const canRemind = async ($: any, run: Run): Promise<boolean> => {
  const resumed = resumedFrom.get(run.id)
  const block = blockAt.get(run.id)
  if (!resumed || block === undefined || block.phase !== currentPhase(run).skill || !isAutoResumed(run) || briefedAt.get(run.id) !== resumed.from) return false
  const blockedAt = block.at
  if ((await confirmedAtFor($, run, await hereId($))) !== resumed.at) return false
  let compactedAt: number | null | undefined
  await quietly(async () => {
    compactedAt = lastCompactionAt(await read($, registryAtom))
  })
  return compactedAt === null || (compactedAt !== undefined && compactedAt < blockedAt)
}

/** Le rappel court d'une reprise d'elle-même : le bloc reçu avant la pause vaut de nouveau. */
const AUTO_AGAIN =
  'Auto mode is ON again for this mission: it resumed by itself here, its blocking questions all answered, in this same discussion and without a compaction since you received its instructions. The auto mode block you received before the pause applies again, as it was.'

/** Le rappel court dans la réponse de l'outil, donné en plein tour. */
const autoAgainNotice = (): string => ['', '', '---', `${AUTO_AGAIN} Go on with the current phase: never launch the next step yourself, flow-board sends it at the end of a turn once the phase is complete and nothing waits.`].join('\n')

/** Le rappel court d'une reprise d'elle-même, dans le message du mod au repos. */
const autoAgainText = (): string => [AUTO_BRIEF_HEAD, `${AUTO_AGAIN} End your turn, unless the current phase still has work for you, which you go on with: never launch the next step yourself, flow-board sends it at the end of a turn once the phase is complete and nothing waits.`].join('\n')

/** Le message de consigne en cours, soumis et pas encore revenu : l'id de la mission → la date du clic qu'il prévient. */
const briefingAt = new Map<string, number>()

/**
 * Le message de consigne refusé : l'id de la mission → la date du clic. Plus aucun message pour cet
 * allumage, même si la pause ne s'est pas écrite : un refus met en pause, il ne se réessaie pas (décision de Mathis).
 */
const refusedAt = new Map<string, number>()

/** Le message parti d'un geste et entré : l'id de la mission → la date du clic ; la décision qui suit son tour vaut geste. */
const gestureBriefAt = new Map<string, number>()

/**
 * Au repos (ou à la fin d'un tour où Claude n'a pas été prévenu), le mod envoie lui-même la consigne de
 * l'allumage en cours, sans l'attendre : un message par allumage et par processus (le bloc entier, ou le
 * rappel court d'une reprise d'elle-même quand `canRemind` le permet). Entré, Claude est
 * prévenu pour cet allumage, et la fin du tour de ce message fait décider l'auto, comme tout tour
 * répondu. Refusé, l'auto se met en pause « Claude pas prévenu » ; rien n'est marqué, rien ne part.
 * Le message se reconnaît par la date posée avant l'appel, jamais par son texte.
 */
const sendBrief = ($: any, run: Run, at: number, isGesture: boolean) => {
  if (briefingAt.get(run.id) === at || refusedAt.get(run.id) === at) return
  // Un tour ouvert depuis la décision (un message de la personne) : rien ne part derrière lui, sa fin réévalue.
  if (isTurnOpen) return
  briefingAt.set(run.id, at)
  void (async () => {
    let isEntered = false
    // Le rappel court d'une reprise d'elle-même, sinon le bloc entier (décidé avant l'envoi : c'est ce que Claude reçoit).
    // Une lecture ratée : le bloc entier (le sens sûr), jamais un refus du message.
    let isReminder = false
    await quietly(async () => {
      isReminder = await canRemind($, run)
    })
    try {
      const cases = await autonomyCasesNow($)
      const result = await $.prompt.submit({ text: isReminder ? autoAgainText() : autoBriefText(run, cases, await rolesNow($)) })
      // Entré : un texte rendu, sans `drop` (absent ou `undefined`, que le type permet à un message entré).
      isEntered = result !== null && typeof result === 'object' && typeof result.text === 'string' && result.drop === undefined
      if (isEntered && !isReminder) markAutonomySaid(run.id, cases)
    } catch {
      isEntered = false
    }
    if (briefingAt.get(run.id) === at) briefingAt.delete(run.id)
    if (isEntered) {
      // Coupé ou rallumé pendant que le message attendait : il ne prévient pas l'allumage d'après.
      await noteBriefed($, run, at, !isReminder)
      // Parti d'un geste (le second clic, « ↻ Renvoyer ») : la décision qui suit son tour garde le sens
      // du geste, et ne pose pas la pause « plus rien ne peut avancer sans toi » (la personne est là).
      if (isGesture && briefedAt.get(run.id) === at) gestureBriefAt.set(run.id, at)
      return
    }
    refusedAt.set(run.id, at)
    // La pause ne vise que l'allumage que le message devait prévenir : coupé ou rallumé entre-temps, rien.
    const now = await $.clock.now()
    const isSameLighting = (await confirmedAtFor($, run, await hereId($))) === at
    if (isSameLighting) await quietly(async () => afterAutoPause($, await commit($, b => (activeRun(b)?.id === run.id ? stopActiveAuto(b, AUTO_STOPS.unbriefed, now) : null))))
  })()
}

// ─── Envoi du mode auto ───────────────────────────────────────────────────
//
// À la fin d'un tour de la discussion qui porte la mission (ni un spécialiste, ni un tour interrompu),
// l'auto relit le fichier de mission, choisit la suite (`autoDecision`), pose sa marque « envoyée »
// dans le fichier, puis l'envoie : une commande par `$.command.run` (jamais `$.prompt.submit`, que le
// moteur refuse pour un texte en « / »), hors du hook qui l'a décidé et sans l'attendre. Invariant :
// une même action auto n'est jamais envoyée deux fois. Une lecture ratée n'envoie rien et éteint
// l'auto ; une écriture ratée de la marque n'envoie rien, retire la marque et le met en pause.

/** Le délai entre la fin d'un tour et l'envoi : le hook de fin de tour a rendu la main, le moteur est au repos. */
const AUTO_SEND_DELAY_MS = 300

/** Un envoi de l'auto se décide à la fois, jamais deux en même temps. */
let isAutoDeciding = false
/** Une évaluation demandée pendant qu'une autre tournait : à refaire après elle (`gesture` : un geste l'a demandée). */
let autoAgain: 'turn' | 'gesture' | null = null
let autoTimer: { cancel: () => void } | null = null

/**
 * Un tour du fil principal est ouvert (de `turn.start` à `turn.complete`) : rien ne part pendant ce tour,
 * même quand la discussion attend la réponse à une question à boutons (`live` dit alors « waiting »).
 */
let isTurnOpen = false

/**
 * Une vague de l'auto que seul un tour ouvert a arrêtée, sa marque et sa note déjà écrites (`autoTurn`) : ni l'une ni
 * l'autre ne se défait, et la vague part à la fin de ce tour, une fois, sous le même numéro d'envoi, ou s'annule comme
 * avant si une condition du départ ne tient plus (`settleDeferredWave`). `confirmedAt` : la date du clic d'allumage
 * relue à la marque (un nouvel allumage pendant le tour l'annule). En mémoire : perdue au redémarrage ou au
 * rechargement du mod, la marque restée suit le chemin « envoi resté sans suite » (`watchAutoSends`).
 */
let deferredWave: (DeferredWave & { action: Extract<AutoAction, { kind: 'groups' }>; confirmedAt: number | null }) | null = null

/** Les tours du fil principal finis interrompus ou en erreur depuis le chargement du mod : une vague en cours de départ qui voit ce compte bouger s'annule (`settleDeferredWave`). En mémoire. */
let abortedTurns = 0

/** Le dernier tour du fil principal dont le mod a vu le début : son id et l'heure de son début (la reprise d'un worker, `workerTurnSignal`). */
let mainTurnSeen: { id: string; at: number } | null = null
/** Le nombre de tours du fil principal commencés dans ce processus, compté avant toute attente (`depositResumeStop`). */
let mainTurnStarts = 0
/** La relance de ce worker (`revive`) a été gardée par le relais depuis le chargement du mod : plus besoin de la renvoyer. */
let isRevived = false

/**
 * La demande de lancement d'une vague que l'auto vient de soumettre au nom du mod, gardée pour son tour :
 * l'app Desktop compte ce tour comme un événement automatique et y refuse `start_session` (« Start
 * sessions only on the user's own words to you here »). Un refus dans ce tour remet la même demande
 * dans la saisie, une fois (`isFilled`), pour que la personne la lance d'un Entrée, un tour à elle.
 * `isStarted` : le tour de la demande a commencé, reconnu à son texte (`text`, ou `turnText`, celui que
 * le moteur a fait entrer), pas au premier tour venu : un message d'une autre session ou une
 * notification peut ouvrir un tour avant elle, et le `prompt.submit` du mod attend alors sa fin. La fin
 * du tour de la demande efface l'entrée.
 */
let autoLaunch: { text: string; turnText: string; isStarted: boolean; isFilled: boolean | null; night?: { root: string; run: string; entry: CoordNight } } | null = null

/** Ce que Claude lit après un `start_session` refusé dans le tour d'une vague de l'auto. */
const refusedLaunchContext = (isFilled: boolean): string =>
  'flow-board : ce lancement n’a pas démarré. L’app Desktop refuse de lancer une session sur un tour que flow-board a envoyé lui-même (une vague du mode auto, ou une vague lancée chez le COO) : elle ne compte que les messages que la personne tape. ' +
  (isFilled
    ? 'La même demande de lancement est dans la saisie : la personne n’a qu’à appuyer sur Entrée. '
    : 'La saisie n’a pas pu être remplie : la personne relance par le bouton « ↗ Worker » du groupe. ') +
  'Ne relance rien toi-même : ni dans ce tour, ni plus tard sur un message qui ne demande pas ce lancement, et ne lui demande pas de taper un message pour cela. Dis-le-lui en une ligne, puis rends la main.'

/**
 * Un `start_session` refusé dans le tour d'une vague de l'auto : la demande gardée revient dans la
 * saisie, une fois par tour (plusieurs groupes, plusieurs refus), et Claude lit la consigne après l'erreur.
 */
const refusedLaunch = async ($: any, ran: any) => {
  const kept = autoLaunch
  if (kept === null) return ran
  // Un lancement d'un geste de nuit : l'app l'a refusé, il reste pour le matin (jamais de contournement par le shell).
  if (kept.isFilled === null && kept.night) await quietly(() => writeNightResult($, kept.night!.root, kept.night!.run, kept.night!.entry, 'refused', "refusé par l'app : pour le matin", true))
  if (kept.isFilled === null) {
    let isFilled = false
    await quietly(async () => {
      isFilled = (await $.prompt.fill({ text: kept.text, mode: 'replace' })).isFilled === true
    })
    kept.isFilled = isFilled
    await quietly(() => $.ui.toast(isFilled ? 'Lancement refusé par l’app : la demande est dans le prompt, Entrée pour la lancer' : 'Lancement refusé par l’app : relance le groupe par « ↗ Worker »'))
  }
  return { ...ran, context: [...(ran.context ?? []), refusedLaunchContext(kept.isFilled)] }
}

/**
 * L'évaluation de l'auto, un peu après la fin d'un tour, ou après un geste au repos (`isGesture` : deux
 * clics sur « ⚡ Auto », « ↻ Renvoyer ») ; un geste n'envoie que ce qui peut partir, sans poser la pause
 * « plus rien ne peut avancer sans toi » (la personne est là, et va répondre).
 */
const scheduleAutoTurn = ($: any, isGesture = false) => {
  autoTimer?.cancel()
  autoTimer = $.clock.after(AUTO_SEND_DELAY_MS, () => void quietly(() => autoTurn($, isGesture)))
}

/** Ce que l'auto choisit d'après la mission : la carte « Ensuite » du moment (GitHub, versions). */
const autoOpts = async ($: any) => {
  const sync: SyncState = await read($, syncAtom)
  // Le réglage « revue de sécurité » relu juste avant chaque décision de l'auto : une lecture ratée vaut « activée ».
  return { hasPullRequests: sync.isGitHub !== false, isVersionSet: sync.isVersionSet, security: await securityReviewNow($), nothingToCut: pistesCut.nothingToCut }
}


/**
 * L'envoi d'une action marquée, sans l'attendre : une commande par `$.command.run`, un texte (vague,
 * revue du groupe, revue de sécurité) par `$.prompt.submit`, au nom du mod. Partie, sa marque démarre ;
 * refusée (nom inconnu, limite de l'hôte, message que le moteur n'a pas fait entrer), elle reste, et
 * devient tout de suite la question « envoi resté sans suite ». Une tenue de compte ratée après l'envoi
 * ne la fait jamais passer pour refusée.
 */
const sendAutoAction = ($: any, action: AutoAction, run: Run, text: string) => {
  void (async () => {
    let isRefused = false
    try {
      if (action.kind === 'command') {
        const command = await commandFor($, action.skill)
        await $.command.run({ command, args: argsAt(action.skill, commandArgsOf(run, action.skill), await rolesNow($)) })
      } else {
        // Gardée avant l'envoi : `prompt.submit` rend la main avant `turn.start` du tour qu'il ouvre.
        if (action.kind === 'groups') autoLaunch = { text, turnText: text, isStarted: false, isFilled: null }
        const result = await $.prompt.submit({ text })
        // Entré : un texte rendu, sans `drop` (absent ou `undefined`, que le type permet à un message entré).
        isRefused = !(result !== null && typeof result === 'object' && typeof result.text === 'string' && result.drop === undefined)
        if (isRefused && autoLaunch?.text === text) autoLaunch = null
        else if (autoLaunch?.text === text && !autoLaunch.isStarted) autoLaunch.turnText = result.text
      }
    } catch {
      isRefused = true
      if (autoLaunch?.text === text) autoLaunch = null
    }
    const at = await $.clock.now()
    if (isRefused) await quietly(() => commit($, board => raiseStaleAutoSends(board, at, true)))
    else await quietly(() => commit($, board => markAutoStarted(board, m => m.key === action.key, at)))
  })()
}

/**
 * Le texte d'une action de l'auto, construit à l'instant de l'envoi comme le bouton l'aurait mis dans
 * le prompt : les groupes d'une vague (« ⇉ en parallèle », « ↗ Worker », en mode auto), la revue
 * d'un groupe rendu (« ◆ Revue du groupe · worker »), sa revue de sécurité (« ⛨ Revue de
 * sécurité »), l'avis de sécurité d'un lot d'un seul ticket (`lotAdviceText`). Vide pour une commande, et quand il n'y a rien à demander (rien ne part alors) ;
 * `Unsafe` quand une valeur relue du fichier partagé qu'il porterait est hors forme (l'auto se met
 * alors en pause « lecture de la mission ratée »).
 */
const autoActionText = async ($: any, run: Run, action: AutoAction): Promise<string | Unsafe> => {
  if (action.kind === 'command') return ''
  if (action.kind === 'review') return (await linkedReviewText($, run, action.group)) ?? ''
  if (action.kind === 'security') return (await securityReviewText($, run, action.group)) ?? ''
  if (action.kind === 'advice') return lotAdviceText((await securityReviewNow($)) === 'off')
  if (action.kind === 'compact') return ''
  const checked = waveCheck(run, action)
  if (!Array.isArray(checked)) return checked
  return delegationText($, run, checked, await writeDecidedFile($, await read($, boardAtom)), undefined, true)
}

/**
 * Les vues d'une vague (ses groupes qui ont un ticket ouvert), ou ce qui l'arrête, sans rien écrire : vide quand aucun
 * n'a de ticket ouvert, hors forme pour un id de mission ou de groupe que le texte refuserait (`delegationText`).
 * Le même contrôle avant la marque (`autoTurn`, rien d'écrit) et au calcul du texte, d'après la mission de la note.
 */
const waveCheck = (run: Run, action: Extract<AutoAction, { kind: 'groups' }>): GroupView[] | '' | Unsafe => {
  const plan = groupPlan(run)
  const views = plan ? plan.groups.filter(g => action.groups.includes(g.group.id) && g.open.length > 0) : []
  if (views.length === 0) return ''
  // Refusé avant d'écrire le fichier des choix : un id hors forme ne fait rien écrire.
  if (!isSafeId(run.id)) return { unsafe: 'l’id de la mission' }
  if (!views.every(v => isGroupId(v.group.id))) return { unsafe: 'l’id d’un groupe' }
  return views
}

/** Le contrôle d'une vague avant sa marque : `waveCheck`, une valeur non vide (qui ne part jamais) quand elle peut partir. */
const autoGroupsGate = (run: Run, action: Extract<AutoAction, { kind: 'groups' }>): string | Unsafe => {
  const checked = waveCheck(run, action)
  return Array.isArray(checked) ? 'ok' : checked
}

/** L'auto en pause sur une valeur relue hors forme, rien n'étant parti, et le toast qui dit laquelle. */
const pauseUnsafe = async ($: any, text: Unsafe, now: number) => {
  await afterAutoPause($, await commit($, b => stopActiveAuto(b, AUTO_STOPS.unreadable, now, `${text.unsafe} hors forme`)))
  await quietly(() => $.ui.toast(`⚡ Auto en pause : ${text.unsafe} est hors forme dans le fichier de mission (relu, peut-être retouché) ; rien n’est parti.`))
}

/**
 * Pose la marque « envoyée » d'une action ; pour une vague, ses groupes passent « worker à
 * lancer » dans la même écriture (comme au clic sur « ↗ Worker »), pour qu'aucun ne reparte.
 */
const markAutoAction = (board: Board, action: AutoAction, now: number): Outcome => {
  if (action.kind !== 'groups') return markAutoSent(board, action, now)
  const linked = startLinkedGroups(board, action.groups, now)
  // Chacun des groupes du texte, lié par cette écriture même : un groupe lié entre-temps (un bouton) ferait deux sessions.
  const run = linked ? activeRun(linked.board) : null
  const isWhole = run !== null && action.groups.every(id => run.groups?.find(g => g.id === id)?.linked?.at === now)
  const marked = linked && isWhole ? markAutoSent(linked.board, action, now) : null
  return linked && marked ? { board: marked.board, fx: linked.fx } : null
}

/** Défait la marque d'une action qui n'est pas partie ; pour une vague, ses groupes reviennent à lancer. */
const unmarkAutoAction = async ($: any, action: AutoAction, at: number, runId: string, linkedAt: number) => {
  await commit($, b => unmarkAutoSent(b, action.key, at))
  if (action.kind === 'groups') for (const id of action.groups) await cancelNotedLink($, runId, id, linkedAt, at)
}

/**
 * Annule le lien d'un groupe que la note de `linkedAt` a posé sur la mission `runId` (« worker à lancer » redevient
 * « à lancer »), relu à l'instant d'écrire : rien quand une autre mission est devenue active, ni pour un lien d'un
 * autre envoi (une autre date), qu'un worker attend peut-être déjà. `at` date la ligne du journal.
 */
async function cancelNotedLink($: any, runId: string, id: string, linkedAt: number, at: number = linkedAt): Promise<void> {
  await commit($, b => {
    const run = activeRun(b)
    return run?.id === runId && run.groups?.find(g => g.id === id)?.linked?.at === linkedAt ? cancelLinkedGroup(b, id, at) : null
  })
}

/**
 * « ↗ Worker » dont la préparation a levé avant que la demande soit dans la saisie : les liens que ce clic a posés sur la
 * mission `runId` (sa date `linkedAt` ; un lien d'un autre envoi reste) s'annulent, chacun à part (l'échec de l'un
 * n'empêche pas les autres), puis un toast le dit, après le refus du clic s'il y en a un : parmi les groupes que le clic
 * lançait (`shown`, ceux du plan qui ont un ticket ouvert), ceux sans lien redeviennent à lancer, et ceux qui gardent le
 * lien de ce clic (une annulation ratée, ou une autre mission devenue active) se disent liés, avec « Annuler ». La
 * mission relue illisible : les groupes du clic se disent peut-être encore liés (`unreadLinksText`), jamais à lancer.
 */
async function dropClickLinks($: any, runId: string, ids: readonly string[], shown: readonly string[], linkedAt: number, refusal: string): Promise<void> {
  for (const id of ids) await quietly(() => cancelNotedLink($, runId, id, linkedAt))
  const left = await stuckLinksOf($, runId, shown, linkedAt)
  const free = left.isActive ? left.free : []
  const said = [free.length > 0 ? `Rien n'est parti : ${free.join(', ')} restent à lancer (« ↗ Worker » sur leur ligne).` : '', stuckLinksText(left), left.isRead ? '' : unreadLinksText(shown)]
  const text = [refusal, ...said].filter(x => x !== '').join(' — ')
  if (text) await quietly(() => $.ui.toast(text))
}

/**
 * Annule une vague différée comme avant, sur sa mission, active ici ou non (`cancelDeferredWave` de `model.ts`). Pour une
 * mission qui n'est plus active ici (une autre ouverte pendant le tour), la trace du retrait de sa marque est gardée comme
 * écrite ici (`keepOwnTraces`) : `commit` ne garde que celles de la mission active, et la fusion d'une mission dont l'auto
 * est allumé d'ici ne retient que les traces écrites ici ; sans elle, la marque reviendrait du fichier.
 */
const cancelDeferredHere = async ($: any, d: NonNullable<typeof deferredWave>, at: number) => {
  if ((await commit($, b => cancelDeferredWave(b, d, at))) === null) return
  const board: Board | null = await read($, boardAtom)
  if (activeRun(board)?.id === d.runId) return
  const raw = board?.runs.find(r => r.id === d.runId)?.autoResent
  const trace = (Array.isArray(raw) ? raw : []).find(t => t !== null && typeof t === 'object' && t.key === d.key)
  if (trace && typeof trace.at === 'number' && trace.at > d.markAt) await quietly(() => keepOwnTraces($, { runId: d.runId, resent: [{ key: d.key, at: trace.at }], answered: [] }))
}

/**
 * La reprise d'une vague différée, à la fin du tour qui l'a arrêtée : toutes les conditions du départ rejugées sur le
 * fichier relu. Toutes tenues, elle part (`sendAutoAction`, le seul envoi), une fois, son texte recalculé sur la
 * mission relue (mêmes noms : le numéro de l'envoi en cours tient tant que le lien existe) ; un tour de nouveau ouvert
 * la diffère encore (`kept`). Sa marque devenue « envoi resté sans suite » : rien n'est envoyé ni défait, « ↻ Renvoyer »
 * la refait (`left`). Un texte en échec (une écriture ratée) l'annule et met l'auto en pause, comme avant (`paused`).
 * Sinon (auto ailleurs ou rallumé, relecture ratée, coupure, coordination ou plan illisibles, marque perdue, mission
 * plus active ici, un groupe lié autrement ou lancé, une vague que l'auto n'enverrait plus telle quelle : une question
 * ouverte pendant le tour, une retenue neuve, un groupe sans ticket ouvert, `deferredWaveDue` ; texte vide ou hors
 * forme), elle s'annule comme avant (`cancelled`), numéro gardé, et l'évaluation de l'auto continue.
 */
const settleDeferredWave = async ($: any, d: NonNullable<typeof deferredWave>): Promise<'sent' | 'kept' | 'left' | 'paused' | 'cancelled'> => {
  // Un tour du fil principal fini interrompu ou en erreur pendant ces lectures (`abortedTurns` a bougé) : il annule la
  // vague, comme s'il était arrivé avant, même si elle n'était plus notée en attente à sa fin.
  const aborts = abortedTurns
  const cancel = async (): Promise<'cancelled'> => {
    await cancelDeferredHere($, d, await $.clock.now())
    return 'cancelled'
  }
  if (!(await isAutoHere($, await read($, boardAtom))) || !(await pull($))) return cancel()
  const lit: Board | null = await read($, boardAtom)
  const run = activeRun(lit)
  const state = deferredMarkState(run, d)
  if (state === 'stale') return 'left'
  if (!run || state === 'gone' || !(await isAutoHere($, lit))) return cancel()
  // Une coupure demandée chez le COO, appliquée ou due, l'annule ; le fichier de coordination ou le plan illisibles aussi.
  const seen = await refreshCoordSeen($, lit!)
  if (seen.state === 'unread' || isPlanUnreadHere(lit)) return cancel()
  const applied = await readApplied($, run.id)
  if (!applied || (await applyCuts($, run.id, seen.entries, applied))) return cancel()
  if (pendingCutsFor(seen.entries, run.id, applied, await $.clock.now()).some(e => isCutDue(run, e.by === 'coo' ? AUTO_STOPS.coo : AUTO_STOPS.click, e.at))) return cancel()
  // Le même allumage, sa consigne reçue : un nouvel allumage pendant le tour l'annule.
  if (!(await isBriefed($, run)) || (await confirmedAtFor($, run, await hereId($))) !== d.confirmedAt) return cancel()
  // Encore la vague que l'auto enverrait, décidée sur la mission d'avant sa marque : les mêmes groupes, ni plus ni moins.
  if (!isDeferredWaveLinked(run, d) || !deferredWaveDue(run, d, holdMapOf(holdsHere(lit)), await securityReviewNow($))) return cancel()
  let text: string | Unsafe = ''
  try {
    text = await autoActionText($, run, d.action)
  } catch {
    // Un texte qui lève (une écriture du fichier des choix ou d'un brief) : la marque se retire et l'auto se met en pause
    // (« écriture ratée »), comme avant ; sans la pause, la décision qui suit consommerait un numéro d'envoi en silence.
    const at = await $.clock.now()
    await cancelDeferredHere($, d, at)
    await afterAutoPause($, await commit($, b => stopActiveAuto(b, AUTO_STOPS.unwritten, at)))
    return 'paused'
  }
  if (isUnsafe(text) || text === '') return cancel()
  // Relu juste avant l'envoi, sans attente entre les deux : un tour rouvert la diffère encore, la marque toujours là.
  const now: Board | null = await read($, boardAtom)
  const fresh = activeRun(now)
  const freshState = deferredMarkState(fresh, d)
  if (freshState === 'stale') return 'left'
  if (freshState !== 'pending' || !isDeferredWaveLinked(fresh!, d)) return cancel()
  if (abortedTurns !== aborts) return cancel()
  if (isTurnOpen) {
    deferredWave = d
    return 'kept'
  }
  sendAutoAction($, d.action, fresh!, text)
  return 'sent'
}

/**
 * L'auto, à la fin d'un tour : rien hors auto ici ; sinon relire le fichier, puis, Claude pas encore
 * prévenu de l'allumage, lui envoyer la consigne et s'arrêter là ; prévenu, décider, marquer, écrire,
 * vérifier, envoyer. Une fin de tour qu'un nouveau tour a déjà suivie (un message de la personne) attend
 * la fin de celui-ci. Une vague qu'un tour ouvert arrête après sa marque, seule cause d'arrêt, garde sa marque et
 * sa note et part à la fin de ce tour (`deferredWave`, `settleDeferredWave`) ; toute autre action, et toute autre
 * cause, retire la marque comme avant.
 */
const autoTurn = async ($: any, isGesture = false) => {
  // Une évaluation déjà en cours : celle-ci repart après elle, sur l'état d'alors (un geste n'est jamais perdu).
  if (isAutoDeciding) {
    autoAgain = autoAgain === 'gesture' || isGesture ? 'gesture' : 'turn'
    return
  }
  isAutoDeciding = true
  try {
    // Une compaction de l'auto ou une vague du COO en cours d'envoi : rien d'autre ne part (la fin de l'une relance l'auto).
    if (isTurnOpen || isAutoCompacting || isApplyingWave || isApplyingRelay) return
    // Une vague différée par le tour qui vient de finir : elle part, ou s'annule, avant toute autre décision (sa marque
    // en attente retient la décision). Annulée, l'évaluation continue comme après l'annulation d'avant.
    if (deferredWave !== null) {
      const deferred = deferredWave
      deferredWave = null
      if ((await settleDeferredWave($, deferred)) !== 'cancelled') return
    }
    if (!(await isAutoHere($, await read($, boardAtom)))) return
    // Relu juste avant : une lecture ratée éteint l'auto ici, et rien ne part, consigne comprise.
    if (!(await pull($))) return
    // Claude pas encore prévenu de cet allumage : rien ne part, ni marque, ni pause (invariant ci-dessus) ;
    // le mod lui envoie la consigne, sur la mission relue, et la fin du tour de ce message fait décider l'auto.
    const lit: Board | null = await read($, boardAtom)
    const litRun = activeRun(lit)
    if (!litRun || !(await isAutoHere($, lit))) return
    // Le fichier de coordination relu une fois, juste avant. Une coupure demandée chez le COO s'applique d'abord, avant la
    // consigne de l'allumage et toute décision : une mission reprise ici avant la relecture des 5 s ne repart pas.
    const seen = await refreshCoordSeen($, lit!)
    if (seen.state !== 'unread') {
      const applied = await readApplied($, litRun.id)
      if (!applied || (await applyCuts($, litRun.id, seen.entries, applied))) return
      if (pendingCutsFor(seen.entries, litRun.id, applied, await $.clock.now()).some(e => isCutDue(litRun, e.by === 'coo' ? AUTO_STOPS.coo : AUTO_STOPS.click, e.at))) return
    }
    if (!(await isBriefed($, litRun))) {
      const at = await confirmedAtFor($, litRun, await hereId($))
      if (at !== null) sendBrief($, litRun, at, isGesture)
      return
    }
    // Illisible (ou le plan du projet qu'il porte), l'auto ne lance rien, et reprend à la relecture réussie.
    if (seen.state === 'unread' || isPlanUnreadHere(lit)) return
    // La première décision après un message parti d'un geste vaut geste : elle n'envoie que ce qui peut partir.
    const gestureAt = gestureBriefAt.get(litRun.id)
    gestureBriefAt.delete(litRun.id)
    const isGestureNow = isGesture || (gestureAt !== undefined && gestureAt === briefedAt.get(litRun.id))
    const now = await $.clock.now()
    // Après le découpage d'une mission à groupes (ou d'une rétro), avant sa première vague, et à la fin de la spec, avant
    // l'envoi de /to-tickets : une compaction, une fois chacune.
    if (await autoCompact($, now)) return
    const decide = async () => {
      const board: Board | null = await read($, boardAtom)
      const run = activeRun(board)
      // Les retenues entre missions, sur le fichier des missions relu juste avant : seule la branche retenue attend.
      if (!run || !board || !(await isAutoHere($, board))) return null
      const opts = await autoOpts($)
      return { run, decision: autoDecision(run, opts, hasBackgroundWork, holdMapOf(holdsHere(board))), cause: unreadableCause(run, opts.security) }
    }
    let decided = await decide()
    if (!decided) return
    // Un groupe revenu trop de fois pour repartir seul : sa question d'abord, puis la décision, qui la voit.
    if (decided.decision.relaunch.length > 0) {
      const units = decided.decision.relaunch
      const own = (await ownTracesFor($, await read($, boardAtom))).find(o => o.runId === decided!.run.id)
      if (await commit($, b => raiseRelaunchQuestions(b, units, now, own))) decided = await decide()
      if (!decided) return
    }
    const { run, decision, cause } = decided
    // Un geste (deux clics, « ↻ Renvoyer ») n'envoie que ce qui peut partir : la personne est là, et va répondre.
    if (decision.kind === 'stop' && !(isGestureNow && decision.why !== AUTO_STOPS.unreadable)) {
      // La date du clic gardée ici, lue avant la pause (la pause l'oublie) : la reprise d'elle-même en part.
      const confirmedBefore = decision.why === AUTO_STOPS.stuck ? await confirmedAtFor($, run, await hereId($)) : null
      const paused = await commit($, b => stopActiveAuto(b, decision.why, now, decision.why === AUTO_STOPS.unreadable ? (cause ?? '') : ''))
      await afterAutoPause($, paused)
      if (paused && confirmedBefore !== null) await quietly(() => armStuckResume($, run.id, confirmedBefore))
    }
    // Une retenue que la décision explique (l'Implémentation sans ticket) : une ligne au journal, une fois.
    if (decision.kind === 'none' && decision.note !== undefined) await commit($, b => noteAutoHold(b, decision.note!, now))
    if (decision.kind !== 'send') return
    const action = decision.action
    // Le texte d'abord, sur la mission telle qu'elle est ; pour une vague, son seul contrôle ici (rien d'écrit) : son
    // texte se calcule sur la mission écrite par la note de l'envoi, plus bas.
    const text = action.kind === 'groups' ? autoGroupsGate(run, action) : await autoActionText($, run, action)
    // Une valeur relue hors forme n'entre pas dans le texte : rien ne part, l'auto se met en pause, et un toast dit laquelle.
    if (isUnsafe(text)) {
      await pauseUnsafe($, text, now)
      return
    }
    if (action.kind !== 'command' && text === '') return
    // La mission telle que la marque l'a écrite : pour une vague, avec le nom de worktree noté à l'envoi de chaque groupe.
    // Seulement sur la mission décidée, relue à l'instant d'écrire : une autre devenue active entre-temps n'est pas touchée.
    const noted = await commitRun($, run.id, b => markAutoAction(b, action, now))
    if (!noted) return
    // Le texte d'une vague, d'après cette mission-là : le brief donne le gabarit et les noms de cette note, jamais ceux
    // d'un titre lu avant elle. Hors forme ou vide : rien ne part, la marque se retire.
    // Un texte qui lève (une écriture du fichier des choix ou d'un brief) : la marque se retire et l'auto se met en pause
    // (« écriture ratée »), sans quoi chaque nouvel essai consommerait un numéro d'envoi en silence.
    let sent: string | Unsafe = text
    let isThrown = false
    if (action.kind === 'groups') {
      try {
        sent = await autoActionText($, noted, action)
      } catch {
        sent = ''
        isThrown = true
      }
    }
    if (isUnsafe(sent) || (action.kind === 'groups' && sent === '')) {
      const at = await $.clock.now()
      await unmarkAutoAction($, action, at, run.id, now)
      if (isUnsafe(sent)) await pauseUnsafe($, sent, now)
      else if (isThrown) await afterAutoPause($, await commit($, b => stopActiveAuto(b, AUTO_STOPS.unwritten, at)))
      return
    }
    // La marque est dans le fichier avant l'envoi : une reprise après un plantage ne le refait pas.
    saveTimer?.cancel()
    const isWritten = await saveNow($)
    const after: Board | null = await read($, boardAtom)
    const marked = activeRun(after)
    // La marque doit avoir passé la fusion de la sauvegarde : sans elle, l'action repartirait au tour suivant.
    const isStillMarked = marked !== null && pendingAutoMarks(marked).some(m => m.key === action.key)
    // Le plan du projet relu illisible entre-temps (une relecture des 5 s) : rien ne part, la marque se retire.
    const isOtherwiseSound = isWritten && marked !== null && isStillMarked && coordSeen?.state !== 'unread' && !isPlanUnreadHere(after) && (await isAutoHere($, after))
    // Lue avant la garde du tour, pour qu'aucune attente ne sépare cette garde de l'envoi différé (une fin de tour
    // interrompue l'annule : elle doit le voir).
    const confirmedAt = isOtherwiseSound && action.kind === 'groups' ? await confirmedAtFor($, marked!, await hereId($)) : null
    // Un tour ouvert entre-temps (le réveil d'une autre session, un message) : rien ne part derrière lui. Pour une vague,
    // seule cause d'arrêt, ni la marque ni la note ne se défont : elle part à la fin de ce tour, sous son numéro.
    if (isOtherwiseSound && isTurnOpen && action.kind === 'groups') {
      // La date de la marque que cette note a posée (seule de sa clé avant la sauvegarde), jamais celle d'une copie fusionnée.
      const markAt = (pendingAutoMarks(noted).find(m => m.key === action.key) ?? pendingAutoMarks(marked!).find(m => m.key === action.key))!.at
      deferredWave = { runId: run.id, key: action.key, markAt, linkedAt: now, groups: action.groups, action, confirmedAt }
      return
    }
    if (!isOtherwiseSound || isTurnOpen) {
      const at = await $.clock.now()
      await unmarkAutoAction($, action, at, run.id, now)
      if (!isWritten) await afterAutoPause($, await commit($, b => stopActiveAuto(b, AUTO_STOPS.unwritten, at)))
      return
    }
    sendAutoAction($, action, marked, sent)
  } finally {
    isAutoDeciding = false
    const again = autoAgain
    autoAgain = null
    if (again !== null) scheduleAutoTurn($, again === 'gesture')
  }
}
/**
 * La compaction stratégique d'un manager en auto : au moment où `/compact` se propose en manuel (le découpage
 * fini, aucun groupe lancé, la discussion pas compactée depuis), que l'auto ait été allumé avant ou après ce
 * découpage, et à la fin de la spec quand la suite de l'auto est `/to-tickets` (`specCompactionMoment`, sans pendant
 * manuel), le mod envoie lui-même `/compact`, une seule fois par moment, sa marque posée et écrite
 * avant l'envoi (comme toute action de l'auto) ; les consignes du rôle s'y ajoutent (hook de compaction). La
 * fin de la compaction ne fait pas de tour : l'auto reprend quand sa promesse se résout, et lance la
 * vague (ou `/to-tickets`). Sa marque démarre dès l'envoi, sans attendre son issue : une compaction
 * longue n'est jamais un envoi resté sans suite, que « ↻ Renvoyer » referait. Une compaction refusée ou ratée ne
 * se retente pas, et l'auto continue ; une écriture ratée de la marque met l'auto en pause, comme pour toute action.
 */
const autoCompact = async ($: any, now: number): Promise<boolean> => {
  // Les options lues avant la mission : leur attente n'élargit plus l'écart entre la lecture de la mission et
  // l'écriture de la marque (le registre se lit encore entre les deux ; `markAutoSent` refuse une clé déjà marquée).
  const opts = await autoOpts($)
  const board: Board | null = await read($, boardAtom)
  const run = activeRun(board)
  if (!board || !run) return false
  // Après le découpage d'une mission à groupes, ou (en auto) à la fin de la spec, avant l'envoi de /to-tickets.
  const moment = ((run.groups ?? []).length > 0 ? compactionMoment(run) : null) ?? specCompactionMoment(run, opts, holdMapOf(holdsHere(board)))
  if (moment === null || autoMarksOf(run).some(m => m.key === moment.key)) return false
  // L'auto allumé avant ou après ce découpage (la suggestion grisée proposée en manuel n'a pas compacté), ou la spec
  // finie ; pas une discussion déjà compactée depuis ce moment (à la main, ou au seuil).
  const compactedAt = lastCompactionAt(await read($, registryAtom))
  if (compactedAt !== null && compactedAt >= moment.at) return false
  const action: AutoAction = { kind: 'compact', key: moment.key, what: '/compact', blocks: { kind: 'phase', id: currentPhase(run).skill } }
  if (!(await commit($, b => markAutoSent(b, action, now)))) return false
  saveTimer?.cancel()
  const isWritten = await saveNow($)
  const after: Board | null = await read($, boardAtom)
  const marked = activeRun(after)
  if (!isWritten || !marked || !pendingAutoMarks(marked).some(m => m.key === action.key) || isTurnOpen || !(await isAutoHere($, after))) {
    await commit($, b => unmarkAutoSent(b, action.key, now))
    if (!isWritten) await afterAutoPause($, await commit($, b => stopActiveAuto(b, AUTO_STOPS.unwritten, now)))
    return true
  }
  // Rien d'autre de l'auto ne part pendant la compaction (une vague partirait dans un contexte en train d'être résumé).
  isAutoCompacting = true
  const done = quietly(() => $.command.run({ command: 'compact', args: '' }))
  // Démarrée dès l'envoi : jamais « restée sans suite », donc jamais renvoyée pendant qu'elle tourne.
  await quietly(() => commit($, b => markAutoStarted(b, m => m.key === action.key, now)))
  void (async () => {
    await done
    isAutoCompacting = false
    // Pas de tour après une compaction : l'auto reprend ici, et lance la première vague (ou, après la spec, /to-tickets).
    scheduleAutoTurn($)
  })()
  return true
}

/** Une compaction envoyée par l'auto tourne : l'auto ne décide rien d'autre jusqu'à sa fin. */
let isAutoCompacting = false

// ─── Compaction du COO ────────────────────────────────────────────────────

/** Une compaction du COO ne se retente pas avant ce délai. */
const COO_COMPACT_RETRY_MS = 30 * 60_000

/** Une vérification de la compaction du COO en cours (la relecture des 5 s et un message peuvent se croiser). */
let isCooCompactChecking = false

/** La dernière réponse de cette discussion pose une question à la personne (`answerAwaitsPerson`) : elle attend sa réponse. */
let isAnswerAsking = false

/** La date de la dernière compaction du COO lancée par le mod, gardée dans `$.store` (un rechargement ne l'efface pas). */
const cooCompactKey = (session: string): string => `coo-compact:${session}`

/**
 * Le COO se compacte lui-même : la discussion tient le siège, Claude est au repos, aucune question (la sienne,
 * une question de sa dernière réponse (`answerAwaitsPerson`), ou celle d'une mission) ni mission n'attend la personne, aucun lancement (carte, vague) ni livraison n'est en cours, et son contexte dépasse
 * `COO_COMPACT_TOKENS` (450 000 tokens) ; jamais deux fois en 30 minutes. Les consignes du rôle COO s'y ajoutent (hook de compaction).
 */
const watchCooCompaction = async ($: any, board: Board) => {
  if (isCooCompactChecking) return
  isCooCompactChecking = true
  try {
    await cooCompactIfDue($, board)
  } finally {
    isCooCompactChecking = false
  }
}

const cooCompactIfDue = async ($: any, board: Board) => {
  const now = await $.clock.now()
  const here = await hereId($)
  // Jamais pendant un pas à pas du rangement : sa tâche suivante attend la fin d'une compaction.
  if (isTurnOpen || isAnswerAsking || stepperNow() !== null || board.delegate || activeRun(board) || !isSafeId(here) || seatState(board.coo, here, now) !== 'mine') return
  const last = await $.store.get(cooCompactKey(here))
  if (typeof last === 'number' && now - last < COO_COMPACT_RETRY_MS) return
  const usage = await $.session.usage()
  const tokens = usage?.context?.tokens
  if (typeof tokens !== 'number' || tokens <= COO_COMPACT_TOKENS) return
  const statement = cooStatement(board, { now, forces: id => forcesFor(coordLive, id), plans: id => planWaitsOf(coordLive, id) })
  if (statement.waits.length + statement.waiting.length > 0) return
  // La liste des cartes ne se lit pas : un lancement peut être en cours, pas de compaction.
  const cardsRead = await readCards($)
  if (cardsRead.state === 'unread') return
  if (cardsRead.cards.some(c => cardStateOf(c, board.runs, now).kind === 'launching') || cooWaveOf(board, now).isLaunching) return
  // Une livraison en cours (une mission ouverte dans sa phase « Version et push ») : pas maintenant.
  if (board.runs.some(r => r.archivedAt === undefined && r.status === 'active' && currentPhase(r).skill === 'project:version')) return
  if (isTurnOpen) return
  // Posée avant l'envoi : un rechargement ou une relecture pendant la compaction ne la relance pas.
  await $.store.set(cooCompactKey(here), now)
  void quietly(() => $.command.run({ command: 'compact', args: '' }))
}

// ─── Compaction d'un worker entre deux tickets ────────────────────────────
//
// Un ticket du groupe passe « done » (revue rendue, correctifs commités) quand le contexte du worker dépasse
// 450 000 tokens, aucun autre ticket commencé : la réponse de l'outil lui dit de finir son tour avant le ticket
// suivant ; au repos (tour fermé, aucune revue ni tâche de fond, aucun ticket « doing »), le mod pose sa marque
// dans `$.store`, compacte une fois (`$.session.compact`, qui refuse pendant un tour), puis relance le worker.
// En manuel comme en auto. Invariant : une même action n'est jamais envoyée deux fois, et jamais pendant un
// ticket en cours ni pendant une revue qui tourne.

/**
 * Le ticket clos qui attend la compaction de ce worker, annoncée à Claude (`at` : depuis quand elle attend un repos
 * libre ; `isCompacted` : déjà faite, la relance seule reste à envoyer) ; null sans annonce.
 */
let workerCompactAsk: { run: string; ticket: string; at?: number; isCompacted?: boolean } | null = null

/** La clé de la dernière relance d'un worker en fin de tour (`workerNudgeOf`) : une par état. En mémoire. */
let lastWorkerNudge: string | null = null

/** Une compaction annoncée qui attend encore une tâche de fond au-delà de ce délai y renonce, et le worker est relancé. */
const WORKER_COMPACT_WAIT_MS = 10 * 60_000

/** Une attente (tâche de fond) se revérifie à ce rythme : aucune fin de tour ne viendra si le worker s'est arrêté. */
const WORKER_COMPACT_RECHECK_MS = 60_000

/** Une vérification au repos en cours (compaction comprise) : deux fins de tour rapprochées n'en lancent qu'une. */
let isWorkerCompactChecking = false

/** Une compaction de worker qui ne rend jamais la main est abandonnée au bout de ce délai, et le worker relancé. */
const WORKER_COMPACT_TIMEOUT_MS = 15 * 60_000

/** La marque d'une compaction de worker : une par session, mission et ticket clos, posée avant l'envoi. */
const workerCompactKey = (session: string, run: string, ticket: string): string => `worker-compact:${session}:${run}:${ticket}`

/** La marque relue : vraie aussi quand elle ne se lit pas (dans le doute, le ticket compte déjà compacté). */
const isWorkerCompactMarked = async ($: any, session: string, run: string, ticket: string): Promise<boolean> => {
  try {
    return (await $.store.get(workerCompactKey(session, run, ticket))) !== undefined
  } catch {
    return true
  }
}

/** Le remplissage du contexte de la discussion, en tokens ; undefined quand il ne se lit pas (avant la première réponse). */
const contextTokens = async ($: any): Promise<number | undefined> => {
  let tokens: unknown
  await quietly(async () => {
    tokens = (await $.session.usage())?.context?.tokens
  })
  return typeof tokens === 'number' ? tokens : undefined
}

/**
 * La mission du worker, relue à l'instant comme la relit sa référence du manager (`reachRunOf`) : dans le fichier commun
 * d'ici, sinon dans celui du dépôt principal (un worker tourne dans un worktree) ; un fichier qui ne se lit pas rend la
 * mission inconnue, jamais la copie chargée d'un stockage illisible. Sans fichier commun (mode `$.store`), le board en mémoire.
 */
const workerMission = async ($: any, board: Board, run: string): Promise<Run | undefined> => reachRunOf($, board, run)

/**
 * Le ticket suivant du groupe : le premier de ses tickets qui peut commencer, ni fait ni bloqué (dans la mission ou
 * au relais de la session), et dont chaque ticket attendu (`blockedBy`) est fait.
 */
const nextGroupTicket = (mission: Run | undefined, group: string, relayed: Record<string, { status: string }>, done: string): string | undefined => {
  const isDone = (id: string) => id === done || relayed[id]?.status === 'done' || mission?.tickets.find(t => t.id === id)?.status === 'done'
  const isBlocked = (id: string) => relayed[id]?.status === 'blocked' || mission?.tickets.find(t => t.id === id)?.status === 'blocked'
  return (mission?.groups?.find(g => g.id === group)?.tickets ?? []).find(
    id => isSafeId(id) && !isDone(id) && !isBlocked(id) && (mission?.tickets.find(t => t.id === id)?.blockedBy ?? []).every(isDone),
  )
}

/**
 * Des tickets viennent de passer « done » au relais (`ids`, pas ceux qui l'étaient déjà ; ou, passés par leur fichier,
 * au commit qui suit, s'ils sont encore « done »), dans le fil principal
 * d'un worker de groupe : au-delà du seuil, le dernier sûr et pas encore compacté s'annonce, si aucun autre
 * ticket n'est commencé et que ce n'est pas le dernier du groupe ; l'annonce est gardée et son texte rendu.
 */
const workerClosureNotice = async ($: any, ids: readonly string[]): Promise<string> => {
  const closed = ids.filter(id => isSafeId(id)).at(-1)
  if (!closed) return ''
  const board: Board | null = await read($, boardAtom)
  const delegate = board?.delegate
  if (!board || !delegate?.group || !isSafeId(delegate.run)) return ''
  const session = await sessionId($)
  if (!isSafeId(session) || (await isWorkerCompactMarked($, session, delegate.run, closed))) return ''
  const tokens = await contextTokens($)
  if (tokens === undefined || tokens < WORKER_COMPACT_TOKENS) return ''
  // Un autre ticket déjà commencé (le suivant, lancé pendant la revue de celui-ci) : le moment est passé, rien ne
  // s'annonce (l'annonce le ferait s'arrêter en plein ticket) ; ses statuts illisibles : rien non plus.
  const own = await readOwnEntry($, delegate.run, session)
  // Le ticket lui-même rouvert depuis (un ticket clos par son fichier attend le commit) : rien non plus.
  if ('why' in own || own.entry?.tickets?.[closed]?.status !== 'done' || Object.entries(own.entry?.tickets ?? {}).some(([id, t]) => id !== closed && t.status === 'doing')) return ''
  // Le dernier ticket du groupe, quand la mission est connue : pas « entre deux tickets », rien ne s'annonce.
  const mission = await workerMission($, board, delegate.run)
  if (mission?.groups?.some(g => g.id === delegate.group) && nextGroupTicket(mission, delegate.group, own.entry?.tickets ?? {}, closed) === undefined) return ''
  workerCompactAsk = { run: delegate.run, ticket: closed }
  return workerCompactNotice(closed, tokens)
}

/**
 * La mission pour laquelle le rappel de `workerStartNotice` est déjà parti, en mémoire du mod : il ne repart
 * qu'après un ticket passé « doing » (`relaySignal`), ou une fois de plus après `/reload-plugins`.
 */
let workerStartReminded: string | null = null

/**
 * Le chemin d'un fichier relatif au dossier de travail de la session, ou null quand il n'est pas dessous
 * (dossier inconnu, chemin absolu ailleurs, segment « .. »). Barres obliques inverses lues comme des barres ;
 * un chemin Windows se compare sans la casse.
 */
const projectRelativePath = (cwd: string, path: string): string | null => {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
  const base = norm(cwd)
  const file = norm(path)
  if (base === '' || file === '') return null
  let rel = file.replace(/^\.\//, '')
  if (/^(?:\/|[A-Za-z]:\/)/.test(file)) {
    const isWindows = /^[A-Za-z]:\//.test(base)
    const head = `${base}/`
    if (!(isWindows ? file.toLowerCase().startsWith(head.toLowerCase()) : file.startsWith(head))) return null
    rel = file.slice(head.length)
  }
  if (rel === '' || rel.split('/').some(s => s === '..')) return null
  return rel
}

/**
 * Le fil principal d'un worker de groupe vient de modifier un fichier du projet (Edit, Write ou MultiEdit, sous le
 * dossier de travail de la session, hors de `travail/` et d'un fichier de ticket local, `…/issues/<NN>-<nom>.md`
 * où qu'il soit, dont l'écriture change justement un statut) alors que son relais ne
 * porte aucun ticket « doing » : le rappel de passer en cours le premier ticket ouvert de son groupe, une fois
 * jusqu'au prochain ticket passé « doing ». Sans ticket en cours, ni le tableau de bord du manager ni la règle
 * d'effort du worker (`workerEffortRule`) ne voient le ticket. Rien dans le doute : dossier de travail, relais ou
 * mission illisibles, groupe absent du plan, plus aucun ticket ouvert. Les écritures par Bash n'y passent pas.
 */
const workerStartNotice = async ($: any, filePath: string): Promise<string> => {
  const board: Board | null = await read($, boardAtom)
  const delegate = board?.delegate
  if (!board || !delegate?.group || !isSafeId(delegate.run) || workerStartReminded === delegate.run) return ''
  const rel = projectRelativePath(String((await $.session.cwd()) ?? ''), filePath)
  if (rel === null || rel === 'travail' || rel.startsWith('travail/') || LOCAL_TICKET_FILE.test(rel)) return ''
  const own = await readOwnEntry($, delegate.run, await sessionId($))
  if ('why' in own) return ''
  const relayed = own.entry?.tickets ?? {}
  if (Object.values(relayed).some(t => t.status === 'doing')) return ''
  const mission = await workerMission($, board, delegate.run)
  if (!mission?.groups?.some(g => g.id === delegate.group)) return ''
  const next = nextGroupTicket(mission, delegate.group, relayed, '')
  if (next === undefined) return ''
  workerStartReminded = delegate.run
  return `flow-board: you changed a project file while your relay shows no ticket of your group in progress. Set ticket ${next} in progress now (the Status line of its ticket file, or its tracker task), before going on: the manager's dashboard and your effort rule only see a ticket in progress.`
}

/**
 * Relance le worker une fois sa compaction faite (ou pas faite), par un message simple, jamais en `/` ; un refus se dit.
 * Un tour ouvert entre-temps (un message de la personne) : le worker travaille déjà, rien ne part derrière ce tour.
 * Un refus (le message n'entre pas, ou l'envoi lève) : le dépôt d'une note d'arrêt à sa propre entrée du relais
 * (`depositResumeStop`), mis en file avant le toast d'aujourd'hui, sans l'attendre ; les deux sont indépendants, un
 * dépôt raté ne lève pas.
 */
const resumeWorker = async ($: any, ask: { run: string; ticket: string }, next: string | null | undefined, isCompacted: boolean) => {
  // Un tour ouvert : rien derrière lui ; l'annonce reste, et la fin de ce tour relance (le worker attend ce message).
  if (isTurnOpen) {
    workerCompactAsk = { run: ask.run, ticket: ask.ticket, isCompacted }
    return
  }
  const done = ask.ticket
  let isIn = false
  await quietly(async () => {
    const sent = await $.prompt.submit({ text: workerResumeText(done, next, isCompacted) })
    isIn = typeof sent?.text === 'string' && sent.drop === undefined
  })
  if (isIn) return
  const deposit = quietly(() => depositResumeStop($, ask.run))
  await quietly(() => $.ui.toast('flow-board : la relance du worker après la compaction n’est pas entrée ; écris-lui de continuer.'))
  await deposit
}

/**
 * Le worker de groupe de la mission `run`, au repos : ni tour ouvert ou qui démarre, ni message en attente, ni
 * compaction (`isBusyAt`), ni tâche de fond, ni spécialiste vivant.
 */
async function isWorkerIdleFor($: any, run: string): Promise<boolean> {
  const board: Board | null = await read($, boardAtom)
  if (!board?.delegate?.group || board.delegate.run !== run) return false
  if (hasBackgroundWork || (await hasLiveAgent($))) return false
  // En dernier, après la liste des spécialistes : un tour ouvert pendant qu'elle se lisait se voit encore.
  return !isBusyAt(await $.clock.now()) && !hasBackgroundWork
}

/**
 * La note d'arrêt d'un worker que la relance après compaction n'a pas fait repartir (`WORKER_RESUME_STOP_TEXT`), à sa
 * propre entrée du relais, par le signal de note existant (`relaySignal`) : le manager la montre en rouge sur la ligne
 * du groupe et la notifie, comme un arrêt sur erreur, et la fin du premier tour réussi qui suit la remplace par
 * « worker reparti ». Invariant : jamais quand le worker travaille ; le repos, pour cette mission seulement, et
 * l'absence de tout tour commencé depuis le refus (`mainTurnStarts`, même un tour déjà fini) se relisent dans la file,
 * la date de la note prise, juste avant l'écriture de l'entrée (`isStillDue` de `relaySignal`) ; rien hors d'un
 * worker de groupe. La mise en file est synchrone : elle précède le toast de `resumeWorker`.
 */
function depositResumeStop($: any, run: string): Promise<RelayOutcome> {
  // Un tour commencé depuis le refus (fini ou non, même si la file a attendu derrière une écriture lente) : plus dû.
  const starts = mainTurnStarts
  return relaySignal($, { kind: 'note', text: WORKER_RESUME_STOP_TEXT }, async () => mainTurnStarts === starts && (await isWorkerIdleFor($, run)) && mainTurnStarts === starts)
}

/** Au repos, un peu après la fin d'un tour : la compaction annoncée part, une fois, si rien ne s'y oppose. */
const scheduleWorkerCompact = ($: any) => {
  if (workerCompactAsk === null) return
  $.clock.after(AUTO_SEND_DELAY_MS, () => void quietly(() => workerCompactCheck($)))
}

/**
 * À la fin d'un tour répondu du fil principal d'un worker de groupe, sans compaction annoncée (qui garde son chemin) : le
 * mod relance son worker quand il lui reste un ticket ouvert, sans tâche de fond ni spécialiste vivant, sans question
 * ouverte sur son groupe ou un de ses tickets, et que sa dernière réponse n'attend pas la personne ; une fois par état
 * (`workerNudgeOf`, `workerNudgeText` de `compaction.ts`). Rien dans le doute : relais, entrée ou mission illisibles.
 */
const scheduleWorkerNudge = ($: any, isAnswerAsking: boolean) => {
  if (workerCompactAsk !== null) return
  $.clock.after(AUTO_SEND_DELAY_MS, () => void quietly(() => workerNudgeCheck($, isAnswerAsking)))
}

const workerNudgeCheck = async ($: any, isAnswerAsking: boolean) => {
  if (isTurnOpen || workerCompactAsk !== null) return
  const board: Board | null = await read($, boardAtom)
  const delegate = board?.delegate
  if (!board || !delegate?.group || !isSafeId(delegate.run)) return
  const session = await sessionId($)
  if (!isSafeId(session)) return
  const own = await readOwnEntry($, delegate.run, session)
  if ('why' in own || !own.entry) return
  const entry = own.entry
  const relayed = entry.tickets ?? {}
  const mission = await workerMission($, board, delegate.run)
  if (!mission) return
  const nudge = workerNudgeOf({
    isTurnOpen,
    isBusy: hasBackgroundWork || (await hasLiveAgent($)),
    isAnswerAsking,
    doing: Object.entries(relayed).filter(([id, t]) => t.status === 'doing' && isSafeId(id)).map(([id]) => id),
    next: nextGroupTicket(mission, delegate.group, relayed, ''),
    hasReport: entry.report !== undefined,
    hasQuestion: groupQuestions(mission, delegate.group) > 0,
    lastSignalAt: isTime(entry.last?.at) ? Math.max(entry.at, entry.last!.at) : entry.at,
    lastKey: lastWorkerNudge,
  })
  // Un tour ouvert, qui démarre, un message en attente de son tour (la réponse du manager) ou une compaction pendant ces
  // lectures : le worker travaille déjà, ou va lire ce message, rien ne part.
  if (nudge === null || isBusyAt(await $.clock.now())) return
  lastWorkerNudge = nudge.key
  let isIn = false
  await quietly(async () => {
    const sent = await $.prompt.submit({ text: workerNudgeText(nudge.tickets, nudge.isDoing) })
    isIn = typeof sent?.text === 'string' && sent.drop === undefined
  })
  if (!isIn) await quietly(() => $.ui.toast('flow-board : la relance du worker en fin de tour n’est pas entrée ; écris-lui de continuer.'))
}

/** Un spécialiste encore au travail d'après le moteur : seulement en repli, quand `classic.Stop` ne liste pas les tâches de fond. */
const hasLiveAgent = async ($: any): Promise<boolean> => {
  if (hasBackgroundList) return false
  let isLive = false
  await quietly(async () => {
    const agents = (await $.agent.list()) as { status?: unknown }[]
    isLive = agents.some(a => a.status === 'running' || a.status === 'pending' || a.status === 'waiting')
  })
  return isLive
}

const workerCompactCheck = async ($: any) => {
  const ask = workerCompactAsk
  if (ask === null || isWorkerCompactChecking) return
  isWorkerCompactChecking = true
  try {
    const board: Board | null = await read($, boardAtom)
    const delegate = board?.delegate
    // La session ne travaille plus pour cette mission : l'annonce tombe.
    if (!board || !delegate?.group || delegate.run !== ask.run) {
      workerCompactAsk = null
      return
    }
    const session = await sessionId($)
    const own = isSafeId(session) ? await readOwnEntry($, ask.run, session) : { why: 'unsafe session id' }
    const relayed = 'why' in own ? null : (own.entry?.tickets ?? {})
    const doing = relayed === null ? null : Object.entries(relayed).filter(([, t]) => t.status === 'doing').map(([id]) => id)
    const isBusy = hasBackgroundWork || (await hasLiveAgent($))
    const isMarked = await isWorkerCompactMarked($, session, ask.run, ask.ticket)
    const now = await $.clock.now()
    let step = workerCompactStep({ tokens: await contextTokens($), isTurnOpen, hasBackgroundWork: isBusy, doing, isMarked })
    let isTimedOut = false
    // Une tâche de fond qui dure : revérifié au repos sans attendre de tour (le worker s'est arrêté), puis abandonné.
    if (step === 'wait' && !isTurnOpen) {
      const since = ask.at ?? now
      if (now - since < WORKER_COMPACT_WAIT_MS) {
        workerCompactAsk = { ...ask, at: since }
        $.clock.after(WORKER_COMPACT_RECHECK_MS, () => void quietly(() => workerCompactCheck($)))
        return
      }
      step = 'drop'
      isTimedOut = true
    }
    if (step === 'wait') return
    workerCompactAsk = null
    const mission = await workerMission($, board, ask.run)
    const next = nextGroupTicket(mission, delegate.group, relayed ?? {}, ask.ticket)
    // Pas de compaction : un tour fini sans tâche de fond attend un message ; un ticket « en cours » se reprend là où il
    // en est (au 18/11, un ticket remis en cours après l'annonce l'avait laissé au repos). Une tâche de fond encore là au
    // bout de l'attente, avec un ticket « en cours » : rien ne part, sa notification réveillera le worker.
    if (step === 'drop') {
      const target = resumeAfterDrop(doing, next, isTimedOut)
      if (target !== false) await resumeWorker($, ask, target, ask.isCompacted === true)
      return
    }
    // La marque avant l'envoi : écrite, puis relue ; sinon rien ne part.
    let isWritten = false
    await quietly(async () => {
      await $.store.set(workerCompactKey(session, ask.run, ask.ticket), await $.clock.now())
      isWritten = (await $.store.get(workerCompactKey(session, ask.run, ask.ticket))) !== undefined
    })
    if (!isWritten) {
      await resumeWorker($, ask, next, false)
      return
    }
    // Un tour ouvert pendant ces lectures (un message) : la marque reste, rien ne part ; l'annonce reste, et la fin de
    // ce tour relance le worker (sa marque posée, la vérification suivante y renonce et le relance).
    if (isTurnOpen) {
      workerCompactAsk = ask
      return
    }
    // Les consignes du rôle « groupe » entre deux tickets, données à l'appel : `$.session.compact` saute le hook de
    // compaction de ce mod, et refuse pendant un tour (rien ne se met en file derrière un tour qui commencerait un ticket).
    const role = compactionRoleOf(board, await read($, registryAtom), await $.clock.now(), { done: ask.ticket, ...(next ? { next } : {}) })
    // `$.session.compact` saute le hook de compaction : la demande entière de lancement reçue plus haut revient, et
    // les blocs de fermeture déjà donnés et la note des rôles aussi.
    launchReceived = null
    forgetClosings()
    forgetRolesNote()
    let isCompacted = false
    let timer: { cancel: () => void } | null = null
    try {
      const result = await Promise.race([
        $.session.compact(role ? { instructions: compactionInstructions(role) } : {}),
        new Promise(resolve => {
          timer = $.clock.after(WORKER_COMPACT_TIMEOUT_MS, () => resolve(null))
        }),
      ])
      isCompacted = result !== null && typeof result === 'object' && Array.isArray((result as { messages?: unknown }).messages)
    } catch {
      // Refusée (un tour ouvert) ou ratée : pas de nouvel essai pour ce ticket (sa marque reste).
    } finally {
      ;(timer as { cancel: () => void } | null)?.cancel()
    }
    if (isCompacted) await markLane($, MAIN, { k: 'compact', at: await $.clock.now() })
    await resumeWorker($, ask, next, isCompacted)
  } finally {
    isWorkerCompactChecking = false
  }
}
/** Le tour d'une commande que l'auto a envoyée commence : sa marque passe « démarrée ». */
const noteAutoStart = async ($: any, skill: string | null) => {
  if (!skill) return
  const now = await $.clock.now()
  // Reconnue par la commande partie (`what`) comme par sa clé : une phase peut partir par un skill de rechange.
  await quietly(() => commit($, board => markAutoStarted(board, m => m.key.startsWith('phase:') && (m.what === `/${skill}` || m.key.startsWith(`phase:${skill}#`)), now)))
}

/** Une marque « envoyée » sans démarrage, la discussion au repos depuis un moment : la question « envoi resté sans suite ». */
const AUTO_IDLE_MS = 30_000

/** Le dernier geste sur l'auto (deux clics, « ↻ Renvoyer ») : la personne est là, le guet ne pose pas la pause d'un lot bloqué juste après. */
let autoGestureAt = -Infinity

const watchAutoSends = async ($: any) => {
  const live = await read($, liveAtom)
  const now = await $.clock.now()
  if (live.mode === 'working' || now - live.since < AUTO_IDLE_MS) return
  const board: Board | null = await read($, boardAtom)
  const run = activeRun(board)
  if (!run) return
  if (pendingAutoMarks(run).length > 0) {
    // La marque d'une vague différée attend la fin de son tour, même quand une question à boutons met la discussion
    // « en attente » en plein tour : elle ne devient pas « sans suite » avant.
    if (deferredWave !== null && isTurnOpen && deferredWave.runId === run.id) return
    await commit($, b => raiseStaleAutoSends(b, now))
    return
  }
  // Un lot à groupes que plus rien ne fait avancer sans un geste : l'auto se met en pause et le notifie,
  // au lieu d'attendre en silence ; au repos seulement, car Claude envoie parfois l'avis au tour suivant.
  const review = await securityReviewNow($)
  if (isTurnOpen || isAutoDeciding || now - autoGestureAt < AUTO_IDLE_MS || !isGroupLotStuck(run, hasBackgroundWork, review) || !(await isAutoHere($, board))) return
  // Revérifié sur le board du moment de l'écriture : un tour ouvert ou un avis arrivé entre-temps l'emporte.
  const paused = await commit($, b => {
    const fresh = activeRun(b)
    return fresh && !isTurnOpen && isGroupLotStuck(fresh, hasBackgroundWork, review) ? stopActiveAuto(b, AUTO_STOPS.stuck, now) : null
  })
  await afterAutoPause($, paused)
}

// ─── Gestes de l'interface ────────────────────────────────────────────────

/** Met la commande du skill dans le prompt : la personne ajoute le sujet et valide. */
const prepare = async ($: any, skill: string, given = '') => {
  if (skill === 'retro' && given === '' && (await launchRetro($))) return
  const command = await commandFor($, skill)
  // Les arguments propres au skill (`--auto` pour /project:pr) passent avant ceux du bouton.
  const args = argsAt(skill, [SKILLS[skill]?.args ?? '', given].filter(Boolean).join(' '), await rolesNow($))
  const text = args ? `/${command} ${args}` : `/${command} `
  let isFilled = false
  await quietly(async () => {
    isFilled = (await $.prompt.fill({ text, mode: 'replace' })).isFilled === true
  })
  const hint = args ? 'Entrée pour lancer' : 'ajoute le sujet, puis Entrée'
  await quietly(() => $.ui.toast(isFilled ? `${text.trim()} est dans le prompt : ${hint}` : `Tape ${text.trim()} dans le prompt`))
}

/** La suite de la mission : la commande va dans le prompt, Entrée la lance (rien ne part sans toi). */
const launch = async ($: any, skill: string, given?: string) => {
  if (skill === 'retro' && (await launchRetro($))) return
  // Le lot sans groupes d'une mission, lancé par sa phase de code : relu et retenu comme un groupe.
  const here = activeRun(await read($, boardAtom))
  if (here && CODE_SKILLS.has(skill) && (here.groups ?? []).length === 0) {
    const held = await launchHolds($, [LOT_KEY])
    if (held === null || held.length > 0) return
  }
  // « ◆ Revue du groupe » (le /code-review des groupes finis ici) lancé à la main : la marque de l'auto,
  // démarrée, pour qu'il ne redemande pas cette revue (mission qui a été en auto).
  if (skill === 'final-review') {
    const run = activeRun(await read($, boardAtom))
    const now = await $.clock.now()
    if (run) await commit($, b => markAutoLaunched(b, hereReviewMark(run), now))
  }
  const args = argsAt(skill, given ?? commandArgsOf(activeRun(await read($, boardAtom)), skill), await rolesNow($))
  const command = `${await commandFor($, skill)}${args ? ` ${args}` : ''}`
  let isFilled = false
  await quietly(async () => {
    isFilled = (await $.prompt.fill({ text: `/${command}`, mode: 'replace' })).isFilled === true
  })
  await quietly(() => $.ui.toast(isFilled ? `/${command} est dans le prompt : Entrée pour lancer` : `Tape /${command} dans le prompt`))
}

/**
 * Fin d'un tour principal : la commande de la suite (celle de la carte « Ensuite ») se propose,
 * grisée, dans le prompt vide ; Tab la prend, rien ne part sans la personne. Rien quand une
 * question attend la personne, dans un worker, ou quand la suite n'est pas une commande.
 */
const suggestNext = async ($: any, answer: unknown, ask: string | null) => {
  if (ask !== null || endsWithQuestion(answer)) return
  const board: Board | null = await read($, boardAtom)
  const run = activeRun(board)
  if (!run || board?.delegate) return
  // Après /to-tickets, avant les groupes : alléger le manager (la suite n'est pas une commande).
  if (suggestsCompaction(board, await read($, registryAtom))) return showSuggestion($, '/compact')
  const sync = await read($, syncAtom)
  // Un groupe retenu par une autre mission : rien n'est suggéré (la suite attend le groupe attendu, ou un forçage).
  const skill = nextCommandSkill(run, { hasPullRequests: sync.isGitHub !== false, isVersionSet: sync.isVersionSet, security: await securityReviewNow($), nothingToCut: pistesCut.nothingToCut }, holdMapOf(holdsHere(board)))
  // La rétro d'une mission à workers part avec sa consigne (bouton), pas en commande seule.
  if (skill === null || (skill === 'retro' && linkedSessionsOf(run).count > 0)) return
  const args = argsAt(skill, commandArgsOf(run, skill), await rolesNow($))
  await showSuggestion($, `/${await commandFor($, skill)}${args ? ` ${args}` : ''}`)
}

/**
 * La rétro d'une mission qui a eu des workers : le manager (la session mère)
 * fait la sienne, et un spécialiste par session fille fait celle de sa session sur son transcript,
 * qui ne dépend pas de la session encore ouverte ; elle en tire un compte rendu global. Rend faux
 * sans session fille : /retro seul suffit.
 */
const launchRetro = async ($: any): Promise<boolean> => {
  const run = activeRun(await read($, boardAtom))
  const daughters = run ? linkedSessionsOf(run) : null
  if (!run || !daughters || daughters.count === 0) return false
  const who = `${missionSessions(run)}${daughters.ids.length > 0 ? ` (ids relevés : ${daughters.ids.join(', ')})` : ''}`
  // Une session fermée d'office (archivée, ou retirée par claude rm) n'est plus dans ListAgents : son relais reste.
  const reports = relayReportsPattern($, run.id)
  const text =
    `/${await commandFor($, 'retro')} Rétro globale de la mission « ${neutralInPrompt(run.title)} » : cette discussion (la session mère) et ses sessions filles, ${who}, à retrouver d'abord par leurs fichiers de relais, ${reports} (un par session qui a déposé son compte rendu ; <id> est celui de son transcript, <id>.jsonl sous ~/.claude/projects/), puis par ListAgents, qui ne liste plus une session archivée ou retirée par claude rm. ` +
    `1) D'abord, lance un spécialiste par session fille, tous en parallèle et en lecture seule (general-purpose, pas Haiku) : chacun lit le transcript de sa session, son fichier .jsonl sous ~/.claude/projects/ (pas claude logs, dont la sortie de terminal est illisible), en entier, compactions comprises, avec cette règle du fichier d'origine : « ${ORIGIN_FILE_RULE} », et en fait la rétro selon les étapes et les sept axes de ce skill, que tu lui transmets tels que tu les lis ici ; il ne modifie rien et rend ses pistes par sévérité, une par ligne « axe : correction », chacune avec ce qui l'a révélée dans la session. ` +
    `2) Pendant ce temps, fais la rétro de cette discussion. ` +
    `3) Une fois tous les spécialistes revenus, fais le compte rendu global : les pistes de toutes les sessions, fusionnées et sans doublon, par sévérité, chacune avec la ou les sessions où elle est apparue ; seules les pistes de ce dépôt vont dans les items de l'outil flow (donc, au choix, à leur découpage en tickets) ; celles qui touchent un autre dépôt (plugins, config commune, autre projet) n'y vont pas : rends-les à part, en une liste de corrections prête à confier à un agent de ce dépôt, un point par piste, le constat puis la correction attendue.`
  let isFilled = false
  await quietly(async () => {
    isFilled = (await $.prompt.fill({ text, mode: 'replace' })).isFilled === true
  })
  const n = daughters.count
  await quietly(() =>
    $.ui.toast(
      isFilled
        ? `Rétro de cette discussion et de ${n > 1 ? `ses ${n} sessions filles` : 'sa session fille'} : la demande est dans le prompt, Entrée pour la lancer`
        : 'Demande à taper : rétro de cette discussion et de ses sessions filles',
    ),
  )
  return true
}

/**
 * Lance la sélection : la file est enregistrée dans la mission (visible des autres discussions),
 * et la commande va dans le prompt avec les tickets dans l'ordre choisi ; Entrée la lance.
 */
const launchPicks = async ($: any) => {
  const run = activeRun(await read($, boardAtom))
  const selection = (await read($, uiAtom)).selection ?? []
  if (!run || selection.length === 0) return
  await launchQueue($, run, selection)
}

/** Enregistre la file, vide la sélection et met /implement dans le prompt, tickets dans l'ordre. */
const launchQueue = async ($: any, run: Run, ids: readonly string[]) => {
  // Un lot sans groupes compte comme un groupe ; des tickets choisis dans une mission à groupes partent avec
  // leurs groupes : retenus par une autre mission, ils ne partent pas.
  const held = await launchHolds($, unitsOfTickets(run, ids))
  if (held === null || held.length > 0) return
  const now = await $.clock.now()
  await commit($, b => setQueue(b, ids, now))
  const list = ticketList(run, ids)
  const args = `Tickets à traiter, un par un et dans cet ordre : ${list}`
  await update($, uiAtom, ui => ({ ...ui, selection: [] }))
  await prepare($, 'implement', args)
}

/** « ▶ Tout implémenter ici » : un lot sans groupe se fait dans cette discussion, tickets ouverts dans l'ordre du lot. */
const launchAll = async ($: any) => {
  const run = activeRun(await read($, boardAtom))
  const ids = (run?.tickets ?? []).filter(t => t.status !== 'done').map(t => t.id)
  if (!run || ids.length === 0) return
  await launchQueue($, run, ids)
}

/**
 * La règle d'un worker pour une requête donnée, d'après ce que sa dernière requête a lu de ses tickets et des rôles : son
 * bandeau la relit sous ce que la personne vient de taper ou de lever. null hors d'un worker ou avant sa première requête.
 */
let workerRuleNow: ((step: LeadStep) => LeadEffort | null) | null = null

/**
 * La règle d'effort d'un worker de groupe à cette requête (`workerTicketEffort`) : ses tickets « doing »
 * d'après sa propre entrée du relais (illisible : null) et, parmi eux, le dernier passé « doing » (son ticket en
 * cours), puis, s'il en a, leurs drapeaux « Jugement » et « Design » et leur sensibilité dans la mission
 * pour laquelle il travaille (`workerMission` : le board d'ici, sinon celui du dépôt principal ; une
 * lecture ratée la laisse absente). Rien n'est lu dans la mission sans ticket en cours.
 */
const workerEffortRule = async ($: any, board: Board, run: string, roles: RoleSettings): Promise<LeadEffort | null> => {
  // Une lecture qui lève (l'id de session compris) vaut un relais illisible.
  const own = await (async () => readOwnEntry($, run, await sessionId($)))().catch((): { why: string } => ({ why: 'not read' }))
  if ('why' in own) return workerTicketEffort(null, undefined, null, roles)
  const entries = Object.entries(own.entry?.tickets ?? {}).filter(([, t]) => t.status === 'doing')
  if (entries.length === 0) return null
  // Le ticket en cours : le dernier passé « doing », ex aequo compris (un ticket fini mais en attente de sa revue
  // reste « doing » pendant le suivant).
  const startedAt = (t: { at?: unknown }): number => (typeof t.at === 'number' ? t.at : 0)
  const latest = entries.reduce((max, [, t]) => Math.max(max, startedAt(t)), 0)
  let mission: Run | undefined
  await quietly(async () => {
    mission = await workerMission($, board, run)
  })
  return workerTicketEffort(entries.map(([id]) => id), mission, entries.filter(([, t]) => startedAt(t) === latest).map(([id]) => id), roles)
}

/** La dernière requête du fil principal est partie sur Fable : seul un échec qui la suit éteint Fable. */
let isLastStepFable = false

/** Le signal d'activité du fil principal d'un worker, au plus un par 5 minutes ; et la notification d'un login expiré d'un manager en auto, une par expiration. */
const activityDue = activityCadence()
const loginGate = loginExpiryGate()

/** Le message de reprise d'une discussion arrêtée par le repli (`isResumedAfterFable`) : envoyé une seule fois par discussion. */
let isFableResumeSent = false

/**
 * Un worker de groupe (`delegate`) dont le tour échoue sur une erreur de la liste fermée (`workerStopText`) : le dépôt
 * d'une note à sa propre entrée du relais, mis en file avant le toast au même texte (l'ordre avec la reprise du même
 * tour n'est pas garanti, et n'a pas d'effet : une note du tour n'est pas plus ancienne que lui), par le signal de note existant, que le manager
 * montre sur la ligne du groupe et notifie (`notifyWorkerStops`). Les deux sont indépendants : un dépôt refusé ou raté
 * n'empêche pas le toast, ne lève pas et n'écrit rien d'autre. Le texte ne porte que le nom de l'erreur, jamais son
 * détail (`error_details`). Rien hors d'un worker, ni pour une erreur hors de la liste.
 */
const workerStopped = async ($: any, error: unknown, isResumed: boolean): Promise<void> => {
  const text = workerStopText(error, isResumed)
  if (text === null) return
  const board: Board | null = await read($, boardAtom)
  if (!board?.delegate) return
  const deposit = quietly(() => relaySignal($, { kind: 'note', text }))
  await quietly(() => $.ui.toast(text))
  await deposit
}

/**
 * Un signal de tour d'un worker (`delegate`), par la file des signaux : la relance au début d'un tour du fil principal
 * (sa fin gardée retirée), la reprise à la fin normale d'un tour dont le mod a vu le début (sa note d'arrêt plus
 * ancienne que ce tour remplacée) ; `applyRelay` décide. La reprise part à chaque tour, sans mémoire ; la relance, jusqu'à
 * ce que le relais l'ait gardée, réarmée à chaque fin de session (`isRevived`). Sans effet, refusé ou raté, il ne dit rien. Hors d'un worker, rien. Rend vrai quand le relais l'a gardé (écrit, ou rien à changer).
 */
const workerTurnSignal = async ($: any, event: Extract<RelayEvent, { kind: 'resume' | 'revive' }>): Promise<boolean> => {
  const board: Board | null = await read($, boardAtom)
  return board?.delegate ? (await relaySignal($, event)).isKept : false
}

/**
 * Chez le manager qui tient la mission active, toutes les 5 s, hors du retour anticipé de `pullRelay` (un relais qui se
 * tait ne change plus) : les groupes dont le worker se tait depuis 30 minutes sans compte rendu (`silentWorkers`)
 * reçoivent une note, une fois par silence (un nouveau signal du worker la réarme). Rien ne part pendant un tour ouvert ;
 * une note qui n'entre pas ne marque pas le silence, la relecture suivante la renvoie. Le silence signalé se marque en
 * mémoire (`notifiedSilences`) et, après l'envoi réussi, dans la trace de la mission du magasin du plugin
 * (`silence-alert:<mission>`, `keepSilenceTrace` de `silence.ts`) : la discussion relancée sous le même id ne redonne pas
 * une alerte déjà donnée. La trace ne se relit que quand un silence s'annonce que la mémoire n'a pas vu ; illisible, hors
 * forme, d'une autre mission ou d'une autre discussion, l'alerte part. Elle ne s'écrit que si le fichier des missions
 * s'est bien relu à ce passage (`isRead`), que cette discussion est celle qui pose `owner` (pas après un /clear) et que
 * la mission est encore active ici et pas effacée (ses traces d'effacement relues avant et après l'écriture).
 */
const watchSilentWorkers = async ($: any, isRead: boolean): Promise<void> => {
  if (isTurnOpen) return
  const board: Board | null = await read($, boardAtom)
  const run = board ? activeRun(board) : undefined
  if (!board || !run || board.delegate || run.owner !== board.session) return
  // La lecture de `pullRelay` à ce passage : un relais lu en partie (une entrée illisible peut être celle d'un worker qui
  // signale) ne mesure rien ; aucun relais (des workers sans outil flow) vaut un relais vide, la session notée mesurant
  // alors depuis l'envoi.
  const got = relayReadNow
  if (got === null || got.run !== run.id || got.gaps > 0) return
  const relay: Relay | null = got.isAbsent ? factsRelayOf(undefined, 0, run.id) : await read($, relayAtom)
  const key = (s: { group: string }) => [run.id, s.group].join(':')
  const now = await $.clock.now()
  const fresh = silentWorkers(run, relay, now).filter(s => notifiedSilences.get(key(s)) !== s.lastAt)
  if (fresh.length === 0) return
  // La trace gardée, relue sans cache seulement ici : un silence qu'elle porte déjà (même groupe, envoi et dernier
  // signal) ne repart pas, et se marque en mémoire pour ne plus la relire ; illisible ou hors forme, l'alerte part.
  const here = await hereId($)
  const trace = await readFresh($, silenceKey(run.id), raw => soundSilenceTrace(raw, run, here, now))
  const done = alreadyAlerted(trace.state === 'read' ? trace.value : null, run, fresh)
  for (const s of done) notifiedSilences.set(key(s), s.lastAt)
  const silent = fresh.filter(s => !done.includes(s))
  if (silent.length === 0) return
  const isAuto = await isAutoHere($, board)
  // Un tour ouvert, qui démarre, un message envoyé dont le tour n'a pas commencé ou une compaction, venus pendant ces
  // lectures : la note se mettrait en file derrière eux, et la trace la dirait donnée sans qu'elle soit lue ; rien ne
  // part, la relecture suivante la renvoie. Aucune attente entre cette garde et l'envoi.
  if (isBusyAt(await $.clock.now())) return
  let isIn = false
  await quietly(async () => {
    const r = await modSubmit($, { text: silenceNote(silent, isAuto, run) })
    isIn = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
  })
  if (!isIn) return
  for (const s of silent) notifiedSilences.set(key(s), s.lastAt)
  // La trace ne s'écrit que si le fichier des missions s'est bien relu à ce passage (sinon le board d'ici, peut-être
  // périmé, dirait encore la mission tenue ici) et depuis la discussion qui pose `owner`.
  if (!isRead || board.session !== here) return
  // La mission effacée, vue à l'instant : les traces d'effacement relues (posées par « Supprimer », dans toute discussion,
  // avant le retrait du board et des clés ; une trace encore en cours d'écriture n'est pas vue, la relecture d'après
  // l'écriture la revoit), l'effacement en cours ici, ou la mission absente du board d'ici.
  const isGone = async (): Promise<boolean> => {
    const erased = new Set((await readTraces($)).filter(t => t.id.startsWith('run:')).map(t => t.id.slice(4)))
    const b: Board | null = await read($, boardAtom)
    return !b || !b.runs.some(r => r.id === run.id) || erased.has(run.id) || erasedRuns.has(run.id) || erasingNow.has(['run', run.id].join(':'))
  }
  const isHeld = async () => {
    const b: Board | null = await read($, boardAtom)
    const r = b ? activeRun(b) : undefined
    return !!b && !b.delegate && r?.id === run.id && r.owner === b.session && b.session === here && !(await isGone())
  }
  // Après l'écriture : la mission effacée entre-temps, la clé repart avec elle.
  await quietly(() => keepSilenceTrace($, { run, relay, by: here, signaled: silent, now, isHeld, isGone }))
}

/**
 * Envoie à la discussion arrêtée par le repli (`isResumedAfterFable`) son message de reprise, en file derrière le tour : noté envoyé
 * seulement une fois entré (un résultat sans `drop`) ; refusé, un toast le dit : la personne la relance. Un
 * `billing_error` du fil principal (`stopError`, undefined pour celui d'un spécialiste) dont la reprise n'entre pas
 * laisse le worker arrêté : sa note d'arrêt part alors (`workerStopped`).
 */
const sendFableResume = async ($: any, stopError: unknown): Promise<void> => {
  let isIn = false
  await quietly(async () => {
    const r = await modSubmit($, { text: FABLE_RESUME_TEXT })
    isIn = r !== null && typeof r === 'object' && typeof r.text === 'string' && r.drop === undefined
  })
  if (isIn) return
  isFableResumeSent = false
  await quietly(() => $.ui.toast(FABLE_RESUME_REFUSED_TOAST))
  await quietly(() => workerStopped($, stopError, false))
}

/**
 * La dernière requête du fil principal, telle que le moteur l'a donnée : son modèle, et si elle nommait celui de la
 * session. Le bandeau en tire ce que `leadRequest` fait d'elle ; null avant la première requête : aucun modèle ne se dit.
 */
let lastRequest: { model: unknown; isSession: boolean } | null = null

/** Une requête du fil principal, pour `leadRequest`, sous ce que la personne a tapé ici (`held`, `suspension.ts`). */
const stepOf = (request: typeof lastRequest, held: Suspension): LeadStep => ({ model: request?.model, isRewritable: request?.isSession === true && !held.model, isPinned: held.model, isEffortHeld: held.effort })

/**
 * Relève ce qui part au fil principal (`noteSent`) et, quand la barre d'état le montrerait autrement que le relevé du
 * registre de cette session, l'écrit tout de suite dans son fichier, que la barre relit : sans attendre l'écriture
 * différée.
 */
const recordSentNow = async ($: any, record: SentRequest): Promise<void> => {
  const before = ((await read($, registryAtom)) as SessionRegistry | null)?.main?.sent
  await quietly(() => commitRegistry($, reg => noteSent(reg, record, record.at)))
  if (!isSameShown(before, record)) await quietly(() => saveRegistryNow($))
}

/**
 * Le réglage de la session vient de changer (`/model`, `/effort`, une bascule de modèle) : un relevé sans effort
 * envoyé, sous ce modèle (et l'effort tapé avec `/effort <niveau>`, `typedEffort`, qui devient celui de la piste ;
 * aucun sinon), remplace celui de la dernière requête ; la barre d'état montre le réglage de la session, et l'onglet
 * Agents l'effort tapé ou aucun, jusqu'à la requête suivante.
 */
const recordSettingNow = async ($: any, model: unknown, typedEffort?: string): Promise<void> => {
  if (typeof model !== 'string' || model === '') return
  await recordSentNow($, { model, session: { model, ...(typedEffort !== undefined ? { effort: typedEffort } : {}) }, at: await $.clock.now(), by: SENT_MARK })
}

/**
 * Ce que le mod impose à une requête du fil principal de cette discussion (`step`), selon son rôle et sa phase : son
 * effort, le modèle quand il change (`model`) et la règle elle-même (`rule`, pour la note à Claude). Le réglage des rôles
 * se relit à chaque requête (`rolesNow`). Dans un worker, les planchers de son ticket en cours (`workerEffortRule`,
 * `workerRequest`) ; pour la discussion qui tient le siège du COO, `cooSetting` ; sinon, le rôle du manager de la mission
 * active ici (`leadSetting`), rien sans elle ; le modèle se décide dans `leadRequest`. Dans un worker, la règle trouvée
 * devient celle que montre le bandeau (`workerRuleNow`), sauf avec `isDry` : le calcul de la note à Claude
 * (`sentNoteHere`) ne change rien de ce que voit la personne.
 */
const leadEffortHere = async <E extends string | number>($: any, current: E, step: LeadStep, isDry = false): Promise<{ effort: E | RoleEffort; model?: string; rule: LeadEffort } | null> => {
  const board: Board | null = await read($, boardAtom)
  if (!board) return null
  const roles = await rolesNow($)
  let rule: LeadEffort | null
  let ruleOf: typeof workerRuleNow = null
  if (board.delegate) {
    // Un worker Fable, seulement sous une marque valide (`isFableMark`) ; sans elle, ou quand `fableWorkerRequest` ne dit
    // rien, la règle d'un worker.
    const tickets = await workerEffortRule($, board, board.delegate.run, roles)
    const isMarked = isFableMark(board.delegate.model)
    ruleOf = s => (isMarked ? fableWorkerRequest(roles, s, isFableTurnedOff(), tickets) : null) ?? workerRequest(tickets, s)
    rule = ruleOf(step)
  } else rule = leadRequest(isCooDiscussion(board, await $.clock.now()) ? cooSetting(roles) : leadSetting(activeRun(board), { isAutoHere: await isAutoHere($, board) }, roles), step)
  if (!isDry) workerRuleNow = ruleOf
  return rule ? { effort: effortSent(rule, current), ...(rule.model ? { model: rule.model } : {}), rule } : null
}

/**
 * La dernière note sur ce qui part, donnée à Claude (au contexte d'un message ou dans la réponse de l'outil flow) ;
 * null : aucune, ou plus rien d'imposé. Remise à null au rechargement du mod.
 */
let lastSentNote: string | null = null

/** Ce que le mod imposera à la prochaine requête du fil principal, sur la session telle qu'elle est (`model`, et son effort relevé), sans rien changer du bandeau. */
const nextLeadHere = async ($: any, model: unknown) => {
  const current = await sessionEffort($)
  return { current, lead: await leadEffortHere($, current ?? '', stepOf({ model, isSession: typeof model === 'string' }, await suspensionHere($, await hereId($))), true) }
}

/** `nextLeadHere`, pour `resumeRole` : un modèle de session illisible laisse la règle du rôle se lire. */
const roleNowHere = async ($: any): Promise<RoleNow> => {
  const { current, lead } = await nextLeadHere($, await Promise.resolve($.session.model()).catch(() => undefined))
  return { rule: lead?.rule ?? null, effort: current }
}

/**
 * Ce que le mod dit à Claude de la prochaine requête du fil principal (`sentNote`), calculé comme `turn.step` le
 * ferait sur le réglage de la session : son modèle (`$.session.model()`) et son effort relevé (`sessionEffort`). Un
 * modèle illisible : rien.
 */
const sentNoteHere = async ($: any): Promise<{ note: string | null; reset: string | null; isUnknown?: true }> => {
  let model: unknown
  try {
    model = await $.session.model()
  } catch {
    return { note: null, reset: null, isUnknown: true }
  }
  const { current, lead } = await nextLeadHere($, model)
  // Un effort de session inconnu (après un `/model` ou un `/effort` sans niveau, ou sur un modèle sans effort, que
  // `turn.step` ne réécrit pas) sous une règle : le mod ne sait pas ce qui part, il ne dit rien de neuf.
  if (current === undefined && lead !== null) return { note: null, reset: null, isUnknown: true }
  const sentEffort = lead === null || lead.effort === '' ? current : String(lead.effort)
  return sentNote(lead?.rule ?? null, { model, effort: current }, { model: lead?.model ?? model, effort: sentEffort })
}

/**
 * La réponse de l'outil flow, avec la note sur ce qui part quand l'appel l'a changée (une phase de cadrage qui
 * commence ou finit, un ticket en cours) : la nouvelle note, ou celle du retour au réglage quand plus rien n'est imposé.
 */
const withSentChange = async ($: any, result: string): Promise<string> => {
  const { note, reset, isUnknown } = await sentNoteHere($).catch(() => ({ note: null, reset: null, isUnknown: true as const }))
  if (isUnknown || note === lastSentNote) return result
  const told = note ?? reset
  lastSentNote = note
  return told === null ? result : `${result}\n\n${told}`
}


/**
 * La demande à Claude pour confier des groupes à des workers, une par groupe. La mission
 * reste ici (un seul écrivain) : chaque session se déclare (`delegate`), suit la procédure de
 * `reference/procedure-groupe.md` (citée par son chemin, jamais recopiée) selon le CLAUDE.md du
 * projet, puis rend compte ; Claude rend les statuts ici. Le prompt ne porte que ce qui varie. Hors
 * forme, l'id de la mission ou d'un groupe n'y entre pas : la demande ne s'écrit pas (`Unsafe`). Ses parties communes déjà
 * reçues à l'identique dans cette discussion se remplacent par un renvoi à la demande entière (`isShortLaunch`).
 */
const delegationText = async ($: any, run: Run, views: readonly GroupView[], decidedAt: string | null = null, imposed?: ImposedEffort, isAuto = false): Promise<string | Unsafe> => {
  if (!isSafeId(run.id)) return { unsafe: 'l’id de la mission' }
  if (!views.every(v => isGroupId(v.group.id))) return { unsafe: 'l’id d’un groupe' }
  noteReferences($)
  // Sans git, pas de worktree possible : les sessions travaillent dans ce dossier.
  const isRepo = await measureRepo($)
  const implement = `/${await commandFor($, 'implement')}`
  const tdd = `/${await commandFor($, 'tdd')}`
  const ticketReview = `/${await commandFor($, 'code-review')}`
  const standards = await standardsPath($)
  const many = views.length > 1
  // L'appel delegate du point 1, écrit une fois : le groupe en clair dans un brief, « <id du groupe> » dans une demande pour plusieurs.
  // Le worker Fable porte la marque dans ce même appel : `"model": "fable"`, le seul champ qui la pose (son premier appel delegate).
  const delegateCall = (groupId: string, isFable = false): string => `{"delegate": ${asciiJson(run.id)}, "group": ${asciiJson(groupId)}, "main": "[<ref>]"${isFable ? ', "model": "fable"' : ''}}`
  // Chaque ligne porte le modèle et l'effort du réglage de son rôle : Claude les lit au lieu de refaire la règle.
  // Un groupe qui porte un ticket ouvert « Jugement : oui » (`isJudgmentTicket`) : son mod relève son effort le temps
  // du ticket, sa ligne le dit, et son worker est autonome.
  const hasJudgment = (v: GroupView): boolean => v.open.some(isJudgmentTicket)
  // Un groupe sans logique a son rôle (option fusion), sauf sous un bouton et sauf s'il porte un ticket de jugement.
  const isNoLogic = (v: GroupView): boolean => !imposed && isNoLogicGroup(run, v.group) && !hasJudgment(v)
  // Le réglage tel que les fichiers le gardent, lu une fois pour toute la demande : la session est une autre discussion,
  // où Fable, indisponible ici, se retente et a son propre repli.
  const { settings: roles } = await loadRoles($)
  const launchOf = (v: GroupView) => groupLaunchSetting(v.open, v.group.files ?? [], imposed, isNoLogic(v), roles)
  const launches = views.map(launchOf)
  // Un seul brief par groupe : le Fable quand son rôle de lancement vaut Fable, l'ordinaire sinon.
  const fables = views.filter((_, i) => launches[i]!.isFable)
  const isAllFable = fables.length === views.length
  const groups = views.map(v => `Groupe ${v.group.id} (${neutralInPrompt(v.group.name)}) : ${ticketList(run, v.open.map(t => t.id))}${groupLaunchNote(v.open, v.group.files ?? [], imposed, isNoLogic(v), roles)}`).join(' ∥ ')
  const prefix = linkedPrefix(run)
  // Dans le dépôt de flow-board, ses fichiers à jour sont ceux du dépôt, pas ceux installés ; les
  // fichiers de méthode, à côté de la procédure, se retrouvent sans répéter leur chemin installé.
  const isSource = await hasModSource($)
  const procedure = isSource ? `${MOD_SOURCE}/${PROCEDURE_FILE} du dossier de travail (source du dépôt, qui fait foi ; sinon ${procedurePath})` : procedurePath
  // Le chemin seul de l'annexe de la section 11, pour la consigne d'effort qui y renvoie.
  const effortFile = isSource ? `${MOD_SOURCE}/${EFFORT_FILE}` : effortPath
  const cite = (installed: string, file: string): string =>
    isSource ? `${MOD_SOURCE}/${file} (dossier de travail, sinon à côté de la procédure installée)` : installed
  const autonomous = "qu'elle est un worker autonome : elle applique la section « Worker autonome » de la procédure (procedure-groupe-autonome.md)"
  const fableWorker =
    "qu'elle est un worker Fable (son mod passe ses requêtes sur Fable, la réponse de l'outil flow le lui dit ; chacune de ses revues garde le modèle de son rôle, section 3 de la procédure) et un worker autonome : elle applique la section « Worker autonome » de la procédure (procedure-groupe-autonome.md)"
  // Dans le dépôt de flow-board : l'index du README (aucun worker ne l'ouvrait), et le mod qui tourne n'est pas celui du dépôt.
  const sourceBody = `l'« Index : concept → fichier et fonction » de ${MOD_SOURCE}/README.md d'abord, puis les fichiers lus par fonction ; le mod qui tourne est sa version installée, pas celle du dépôt. `
  const sourceNote = isSource ? `Le prompt dit aussi : ${sourceBody}` : ''
  // Dans le dépôt de flow-board, les deux versions quand elles diffèrent : un correctif du dépôt n'agit pas dans la session.
  const versionsNote = isSource ? await modVersionsNote($) : ''
  // Les trois points du prompt de la session, écrits une fois : `here` désigne la discussion principale
  // (« ici », « cette discussion » dans la demande ; « la discussion principale » dans le brief).
  // `judged` : le groupe porte un ticket ouvert « Jugement : oui » (null : la consigne vaut pour plusieurs groupes).
  const steps = (call: string, isBrief: boolean, isFable = false, judged: boolean | null = null): string => {
    const here = isBrief ? 'dans la discussion principale' : 'ici'
    const back = isBrief ? 'à la discussion principale' : 'à cette discussion'
    return (
      `1) d'abord, appeler une seule fois l'outil flow de flow-board avec ${call} : la mission reste ${here}, et l'avancement de la session (statuts Asana des tickets, commits, tests) est relayé tout seul au tableau de bord ${isBrief ? 'de la discussion principale' : "d'ici"} ; ` +
      `2) puis lire la procédure d'un worker de groupe, ${procedure}, et la suivre jusqu'au bout : questions sensibles d'abord, puis chaque section dans l'ordre jusqu'au compte rendu déposé au relais puis une ligne ${back} ; chaque fichier lu à part, et de la spec les seules sections que cite le ticket ; ` +
      `3) ce qui varie, que la procédure attend du prompt : les commandes de ce poste (TDD : ${tdd} ; revue du ticket : ${ticketReview} ; ${implement} est réservé à l'utilisateur), le fichier de méthode de la revue de sécurité, ${cite(securityMethod, SECURITY_METHOD_FILE)}, le fichier de méthode de la relecture du fond et de la forme, ${cite(readingMethod, READING_METHOD_FILE)}, ${decidedAt ? `le fichier des choix déjà déclarés de la mission, ${decidedAt}` : 'la liste des choix déjà déclarés (leur fichier est hors d\'atteinte : section 8 de la procédure)'}, ${standards ? 'que le projet a un CODING_STANDARDS.md à sa racine (son chemin, à la racine du dossier de travail de la session, va dans le fichier de consignes de chaque revue)' : "que le projet n'a pas de CODING_STANDARDS.md à sa racine"}, ${isRepo ? 'que son dossier est un dépôt git' : "que son dossier n'a pas de git (section 9 de la procédure)"}, ${isFable ? `et ${fableWorker}` : isAuto ? `et qu'elle est un worker autonome quel que soit son effort (la mission est en mode auto${imposed || fables.length > 0 ? '' : ', jamais sur Fable'}) : elle applique la section « Worker autonome » de la procédure (procedure-groupe-autonome.md)` : imposed ? `et ${autonomous}` : judged === true ? `et ${autonomous} (son groupe porte un ticket « Jugement : oui »)` : judged === false ? "et qu'elle n'est pas un worker autonome (aucun ticket « Jugement : oui » dans son groupe)" : `et, si son groupe porte un ticket « Jugement : oui », ${autonomous}`}. `
    )
  }
  const head =
    `${many ? 'Confie chacun de ces groupes à son worker, en parallèle,' : 'Confie ce groupe à un worker,'} pour la mission « ${neutralInPrompt(run.title)} » : ${groups}. ${heldWaveText(run, views.map(v => v.group.id), holdMapOf(holdsHere((await read($, boardAtom)) as Board | null)))}` +
    (isAuto
      ? `Avant de lancer : ce dont ${many ? 'une session aura' : 'la session aura'} besoin de ma part (une décision, un accès, un geste qui m'est réservé), déclare-le en question bloquante sur son groupe ("waiting") et ne lance ce groupe qu'une fois ma réponse donnée${many ? ' ; lance les autres tout de suite' : ''}. `
      : `Avant de lancer : repère ce dont ${many ? 'les sessions auront' : 'la session aura'} besoin de ma part (une décision, un accès, un geste qui m'est réservé) et règle-le d'abord avec moi ici, sinon ${many ? 'elles y buteront' : 'elle y butera'}. `) +
    `Puis lance ${many ? 'une session par groupe' : 'la session'}, avec un titre qui commence par « ${prefix}Groupe <id> · » : le début dit de quelle discussion ${many ? 'elles viennent' : 'elle vient'}, et « Groupe <id> » relie la session à son groupe au tableau de bord. ` +
    `Lance ${many ? 'chaque' : 'le'} worker seulement depuis cette demande : un lancement à part n'est pas vu. `
  // La relance conseillée, elle, suit la même lecture que la note des rôles (`rolesNow`), Fable éteint ici compris : deux
  // textes donnés à la même discussion ne nomment pas deux boutons.
  // Le quota ne se cite que sous un xhigh imposé : rien à lire sinon.
  const quota = imposed && !launches[0]!.isFable && launches[0]!.effort === 'xhigh' ? quotaText(await quotaWindows($), await $.clock.now()) : null
  const effort = isAuto && !imposed ? AUTO_GROUP_EFFORT(many, effortFile, launches) : GROUP_EFFORT(many, imposed, effortFile, quota, launches, await rolesNow($))
  const how = { many, isRepo, ownFolder: true, trustInProcedure: true, title: `${prefix}Groupe <id> · <thème>`, starts: missionStarts(run), worktree: groupWorktreeTemplate(run), effort: effort.trimEnd(), ref: mainRefKnown.get(run.id) ?? null }
  const designEffort = (isByScript: boolean): string => DESIGN_EFFORT(views.map(v => v.group.id), launches, imposed, isByScript)
  const resent = (isRepo ? resentWorktrees(run, views) : '') + (isAuto ? resentFindings(views) : '')
  const root = await sessionRoot($)
  // Le chemin posé du script de lancement, passé par sa garde ; sans lui, la commande `claude --bg` directe.
  const script = launchScriptPath()
  // Le brief de chaque groupe, écrit par flow-board dans le dossier temporaire du système : Claude le
  // passe tel quel. Un seul qui ne s'écrit pas, et la demande sans brief revient pour tous, en le disant.
  const briefs = await writeBriefs($, run, views, {
    root,
    isRepo,
    isAuto,
    decidedAt,
    steps: (groupId: string, isFable: boolean) => steps(delegateCall(groupId, isFable), true, isFable, views.some(v => v.group.id === groupId && hasJudgment(v))),
    sourceNote: isSource ? `Dans ce dépôt : ${sourceBody}` : '',
    launch: launchOf,
  })
  const managerPart =
    `Ici : garder la mission (pas de nouvelle mission) et suivre ${many ? 'les sessions sans les ' : "la session sans l'"}attendre activement : ${FOLLOW(isRepo)}. ` +
    `Le compte rendu complet d'une session est dans le relais, son message n'en porte qu'une ligne. ` +
    `Si l'app ou cette discussion redémarre, la mission reste à cette discussion et lui revient seule (flow-board redemande alors ta référence du moment, que les workers relisent par leur outil flow) ; si le tableau de bord la dit suivie dans une autre discussion, ne pas la reprendre : me le dire. Puis rendre les statuts des tickets faits pendant l'arrêt d'après le suivi des tickets. ` +
    `${atEnd(many ? 'chacune' : 'la session')}, vérifier son travail ; avant d'appliquer ici un correctif que son compte rendu propose, lire ${isRepo ? 'sa branche (git log et git diff de son worktree)' : 'ses fichiers'} : elle l'a peut-être déjà fait ; une question de son compte rendu se tranche ici, et la session n'applique rien d'autre sans un message d'ici ; vérifier aussi, dans son compte rendu, que la revue du groupe a tourné (sinon, la lui demander par SendMessage avant tout ; pas de revue du groupe pour un groupe d'un seul ticket ; ni revue du groupe ni revue de sécurité sans logique ni zone sensible)${isRepo ? `, fusionner sa branche (${mergeMovedText()})` : ''}, puis envoyer à l'outil flow les statuts de ses tickets dans "set"${isAuto ? " (un ticket dont les contrôles ont échoué reste à faire, en todo : l'auto renvoie le groupe une fois)" : ''}, avec {"returned": ["<id du groupe>"]} et, si son compte rendu dit que la revue du groupe a tourné, {"reviewed": ["<id du groupe>"]} (le tableau de bord ne la voit pas toujours : sans cela, il la proposerait encore), ` +
    `et, d'après son compte rendu, {"security": {"group": "<id du groupe>", "advised": true|false, "why": "<raison>"}}, avec "findings" et "fixed" si la revue de sécurité a tourné ; ${isAuto ? AUTO_FINDINGS_FR : 'me dire les failles trouvées : je décide de leur correction'} ; ${isAuto ? FIXED_LATER_AUTO : FIXED_LATER}. ` +
    `Enfin, un groupe clos (« Close now » dans la réponse de l’outil) se ferme selon sa procédure, puis {"closed": [...]}.`
  isDirectLaunch = false
  if (briefs.paths) {
    // La commande du script de lancement, une par groupe (un seul brief par groupe), telle que le hook d'approbation la lit ; une seule qui ne s'écrit pas telle quelle (le chemin du script
    // ou celui d'un brief hors forme), et tous les groupes prennent `claude --bg` directement, en le disant.
    const commands = briefs.paths.map(b => launchCommand(script, b.path))
    const byScript = script !== null && commands.every(c => c !== null)
    const way: GroupWay = byScript ? { script } : { script: null, cause: 'unsafe' }
    const list = byScript
      ? briefs.paths.map((b, i) => `groupe ${b.group}${b.isFable ? ' (brief Fable)' : ''} : ${commands[i]!.command}`).join(' ; ')
      : briefs.paths.map(b => `${b.isFable ? 'brief Fable' : 'brief'} du groupe ${b.group} : ${shellQuote(b.path)}`).join(' ; ')
    if (!byScript) {
      isDirectLaunch = true
      await quietly(() => $.ui.toast(DIRECT_LAUNCH_TOAST))
    }
    // Les parties communes déjà reçues à l'identique dans cette discussion : la forme courte, qui y renvoie.
    const parts: LaunchParts = { how: launchHow({ ...how, brief: true, way }), follow: managerPart }
    const isShort = isShortLaunch(launchReceived, parts)
    if (!isShort) launchOffered = parts
    return (
      head +
      versionsNote +
      (isShort ? shortLaunchHow(many) : parts.how) +
      resent +
      (byScript
        ? `Commandes de lancement écrites par flow-board (une par groupe, à lancer telle quelle, son fichier d'ajout écrit d'abord) : ${list}. ${designEffort(true)}`
        : `Briefs écrits par flow-board (un par groupe, à passer tels quels) : ${list}. ${designEffort(false)}`) +
      (decidedAt ? '' : "Ajoute aussi à ce qui varie la liste des choix déjà déclarés (ceux envoyés dans decided) : leur fichier est hors d'atteinte. ") +
      (isShort ? SHORT_LAUNCH_FOLLOW : managerPart)
    )
  }
  // Dit là où commence ce que Claude rédige : le début de la demande reste celui d'avant.
  const fallback = `Le brief n'a pas pu être écrit par flow-board (${neutralInPrompt(briefs.why)}) : rédige-le toi-même, comme suit. `
  return (
    head +
    versionsNote +
    launchHow({ ...how, way: { script: null, cause: 'no-brief' } }) +
    designEffort(false) +
    resent +
    fallback +
    `${BACKGROUND(many, root)}${decidedAt ? `le fichier des choix déjà déclarés de la mission se cite par son chemin, ${decidedAt}` : 'les choix déjà déclarés (ceux envoyés dans decided) se donnent en liste : leur fichier est hors d\'atteinte'}. ` +
    `Le prompt de ${many ? 'chaque session' : 'la session'} : ${steps(delegateCall(many ? '<id du groupe>' : views[0]!.group.id, isAllFable), false, isAllFable, many ? null : hasJudgment(views[0]!))}` +
    views.map(v => ({ id: v.group.id, text: designBrief(run, v.open.map(t => t.id)) })).filter(d => d.text !== '').map(d => `Le prompt du groupe ${d.id} dit aussi : « ${d.text} » `).join('') +
    (fables.length > 0 && !isAllFable ? `Seul${fables.length > 1 ? 's les groupes dont la ligne nomme Fable portent' : ' le groupe dont la ligne nomme Fable porte'} la marque dans l'appel du point 1, écrit ici en entier : ${fables.map(v => `groupe ${v.group.id}, ${delegateCall(v.group.id, true)}`).join(' ; ')} ; leur prompt dit ${fableWorker}. ` : '') +
    sourceNote +
    managerPart
  )
}

/**
 * Lie les groupes `ids` (« worker à lancer »), et rend la mission telle que cette écriture l'a posée, avec le nom de
 * worktree noté à l'envoi de chacun ; null quand rien n'est écrit. Le brief se calcule d'après elle, jamais d'après la
 * mission lue avant la note : un titre changé entre-temps donnerait un autre nom que celui que la fermeture cherchera.
 */
async function linkGroups($: any, runId: string, ids: readonly string[], now: number): Promise<Run | null> {
  return commitRun($, runId, b => startLinkedGroups(b, ids, now))
}

/**
 * Applique `change` (comme `commit`) seulement quand la mission active, relue à l'instant d'écrire, est `runId`, et rend
 * cette mission telle que l'écriture réussie l'a posée ; null quand rien n'est écrit (une autre mission devenue active
 * entre-temps n'est jamais touchée). Chaque nouvel essai de `commit` repart du board relu et remplace la mission rendue.
 */
async function commitRun($: any, runId: string, change: (board: Board) => Outcome): Promise<Run | null> {
  const written: { run: Run | null } = { run: null }
  const isWritten = await commit($, b => {
    if (activeRun(b)?.id !== runId) return null
    const out = change(b)
    written.run = out ? activeRun(out.board) : null
    return out
  })
  return isWritten ? written.run : null
}

/**
 * Confie des groupes prêts à des workers : ils passent « worker à lancer », la demande
 * va dans le prompt. `imposed` : l'effort fixé par le bouton. Une exception de la préparation, avant que la
 * demande soit dans le prompt, annule les liens que ce clic a posés et le dit (`dropClickLinks`).
 */
const delegateGroups = async ($: any, ids0: readonly string[], imposed?: ImposedEffort) => {
  // Juste avant de lancer, le fichier des missions relu : une lecture ratée ne lance rien ; un groupe retenu par une autre mission reste.
  const held = await launchHolds($, ids0, true)
  if (held === null) return
  const ids = ids0.filter(id => !held.some(h => h.held === id))
  // Les groupes retenus se disent dans le seul toast de l'action : un second le cacherait.
  const heldNote = held.length > 0 ? `⏸ Retenu : ${held.map(holdLine).join(' ; ')}` : ''
  if (ids.length === 0) {
    if (heldNote) await quietly(() => $.ui.toast(`${heldNote}. « ⇥ Forcer » sur sa ligne le lance quand même.`))
    return
  }
  const run = activeRun(await read($, boardAtom))
  const plan = run ? groupPlan(run) : null
  if (!run || !plan) return
  // L'id de la mission, relu du fichier partagé, entre dans le brief : hors forme, rien n'est lié ni mis dans le prompt.
  if (!isSafeId(run.id)) {
    await quietly(() => $.ui.toast(unsafeToast({ unsafe: 'l’id de la mission' })))
    return
  }
  const now = await $.clock.now()
  // Un id hors forme (d'avant la règle) ne se lance pas : il faut d'abord renommer le groupe. Le
  // refus va dans le seul toast de l'action, après le lancement des autres : un second toast le cacherait.
  const bad = ids.filter(id => !isGroupId(id))
  const refusal = [heldNote, bad.length > 0 ? unsafeGroupToast(bad) : ''].filter(x => x !== '').join(' — ')
  const fine = ids.filter(id => isGroupId(id))
  // Une autre mission devenue active entre la lecture et la note n'est pas touchée : rien n'est lié, rien ne part.
  let views: GroupView[] = []
  let text = ''
  let names = ''
  let how = ''
  // Une exception de la préparation, pose du lien comprise, avant que la demande soit dans la saisie : les liens que cet
  // appel a posés (sa date `now`, sur cette mission ; un lien d'un autre envoi reste) s'annulent, et un toast le dit.
  try {
    const noted = fine.length > 0 ? await linkGroups($, run.id, fine, now) : null
    if (!noted) {
      if (refusal) await quietly(() => $.ui.toast(refusal))
      return
    }
    views = withNotedGroups(
      plan.groups.filter(g => fine.includes(g.group.id) && g.open.length > 0),
      noted,
      now,
    )
    if (views.length === 0) {
      if (refusal) await quietly(() => $.ui.toast(refusal))
      return
    }
    await update($, uiAtom, ui => ({ ...ui, selection: [] }))
    // Le brief cite le fichier des choix : il existe avant que la session le lise, sinon le brief n'en cite pas le chemin.
    const decidedAt = await writeDecidedFile($, await read($, boardAtom))
    // Dans une mission en auto, le bouton confie le groupe avec la demande du mode auto (worker autonome, sans question xhigh).
    // La mission écrite par la note de l'envoi : le gabarit et les noms du brief sont ceux que la fermeture cherchera.
    const built = await delegationText($, noted, views, decidedAt, imposed, await isAutoHere($, await read($, boardAtom)))
    // Contrôlés avant le lien : ce cas ne se voit pas ; s'il se voyait, les groupes redeviennent à lancer.
    if (isUnsafe(built)) {
      // Les seuls liens que cette note a posés, sur cette mission : un lien d'un autre envoi reste.
      for (const v of views) await quietly(() => cancelNotedLink($, run.id, v.group.id, now))
      await quietly(() => $.ui.toast(unsafeToast(built)))
      return
    }
    text = built
    names = views.map(v => v.group.id).join(', ')
    if (imposed) {
      const x = groupLaunchSetting([], [], imposed, false, (await loadRoles($)).settings)
      how = x.isFable ? ` sur ${launchedWords(x)}` : ` en ${x.effort}`
    }
  } catch {
    const shown = plan.groups.filter(g => fine.includes(g.group.id) && g.open.length > 0).map(g => g.group.id)
    await dropClickLinks($, run.id, fine, shown, now, refusal)
    return
  }
  let isFilled = false
  await quietly(async () => {
    isFilled = (await $.prompt.fill({ text, mode: 'replace' })).isFilled === true
  })
  await quietly(() =>
    // Le refus d'abord : à la fin d'un long toast, il serait coupé (barre de notification sur une ligne).
    $.ui.toast(`${refusal ? `${refusal} — ` : ''}${isFilled ? `Worker${views.length > 1 ? 's' : ''} pour ${names}${how} : la demande est dans le prompt, Entrée pour la lancer${isDirectLaunch ? ` — ${DIRECT_LAUNCH_TOAST}` : ''}` : `Demande à taper : confie ${names} à des workers${how}`}`),
  )
}

/**
 * La demande de revue d'un groupe rendu par son worker sans revue : ici, sa branche est fusionnée
 * et `/code-review` n'aurait rien à lire ; Claude la fait faire à la session, sur les commits du groupe
 * lus sur le code actuel, puis marque le groupe relu. Null quand le groupe n'a pas été rendu par une
 * worker. `isAuto` : envoyée par le mode auto. L'id du groupe et celui de sa session, relus du
 * fichier partagé, hors forme : la demande ne s'écrit pas (`Unsafe`) ; la branche par défaut du
 * distant, hors forme ou inconnue : la demande la nomme « la branche principale », sans commande.
 */
const linkedReviewText = async ($: any, run: Run, groupId: string, isAuto = true): Promise<string | null | Unsafe> => {
  const group = run.groups?.find(g => g.id === groupId)
  if (!group?.delegated) return null
  if (!isGroupId(group.id)) return { unsafe: 'l’id du groupe' }
  const sessionId: unknown = group.delegated.session
  if (sessionId !== undefined && sessionId !== '' && !isSafeId(sessionId)) return { unsafe: `l’id de la session du groupe ${group.id}` }
  noteReferences($)
  const isRepo = await measureRepo($)
  const main = (await read($, syncAtom)).main
  const session = isSafeId(sessionId) ? ` (id ${sessionId})` : ''
  // Les arguments de sa revue suivent sa sensibilité : sans --fix pour un groupe sensible, comme depuis le panneau.
  // Au réglage que gardent les fichiers : la revue tourne dans une autre discussion, où un Fable éteint ici ne compte pas.
  const { settings: roles } = await loadRoles($)
  const args = argsAt('final-review', groupReviewArgs(run, group), roles)
  return (
    `Fais faire la revue du groupe ${group.id} (${neutralInPrompt(group.name)}) de la mission « ${neutralInPrompt(run.title)} » par son worker : le groupe est revenu sans revue, et ici sa branche est déjà fusionnée. ` +
    `Sa session a un titre qui commence par ${linkedTitles(run, group.id)}${session} : retrouve-la par ListAgents. ` +
    `Envoie-lui par SendMessage : ` +
    (isRepo
      ? isSafeBranch(main)
        ? `1) remettre sa branche au niveau de ${main} par une avance rapide (git merge --ff-only ${main}), pour que les correctifs portent sur le code actuel ; `
        : '1) remettre sa branche au niveau de la branche principale par une avance rapide, pour que les correctifs portent sur le code actuel ; '
      : '1) travailler sur le code actuel ; ') +
    `2) lancer elle-même la revue, ${linkedGroupReview(roles)} ; la revue est /${slashOf('final-review')} ${args} (outil Skill « ${slashOf('final-review')} », arguments « ${args} ${isRepo ? '<plage> ' : ''}consignes : <chemin> ») ${isRepo ? "sur les seuls commits du groupe, lus sur le code actuel, avec pour cible leur plage <commit d'avant le premier du groupe>..<dernier commit du groupe> (une revue sans cible n'y verrait aucun changement, et un hash seul ne relirait qu'un commit)" : `sur les seuls changements du groupe, lus sur le code actuel (${LINKED_NO_GIT_GROUP_POINT} : sa session a pris ces copies dans son dossier temporaire)`}, en lui donnant ${decidedList(await writeDecidedFile($, await read($, boardAtom)))} et la consigne des relecteurs (section 7 de la procédure des workers de groupe, ${procedurePath}), par son fichier de consignes, et en lui demandant de se concentrer sur les interactions entre les tickets ; ${SENSITIVE_NO_FIX_FR} ; ${NO_ARBITRATION} ; ` +
    `3) au retour de la revue, relire le diff de ses correctifs, relancer les contrôles du projet, suite complète comprise, et commiter ; un correctif qui contredit une série en vigueur du fichier de décisions se défait avant le commit et devient une question (--fix l'a appliqué avant toute recherche) ; ` +
    `4) juger si une revue de sécurité vaut la peine (les changements du groupe touchent : ${SECURITY_AREAS}) et, si oui, ${(await securityReviewNow($)) === 'off' ? LINKED_SECURITY_OFF_FR : linkedSecurityReview(isRepo ? 'les commits du groupe' : `les changements du groupe (${LINKED_NO_GIT_GROUP_POINT})`, roles)} ; ` +
    `5) envoyer son compte rendu par SendMessage : constats et corrigés, commits, contrôles, avis et failles de sécurité. ` +
    `Si la session n'existe plus ou si l'outil Skill refuse la revue, ${isAuto ? 'déclare-le en question bloquante sur le groupe ("waiting")' : 'dis-le-moi'} : je la lancerai moi-même. ` +
    `Au compte rendu : vérifier son travail${isRepo ? `, fusionner sa branche (${mergeMovedText()})` : ''}, puis envoyer à l'outil flow {"reviewed": [${asciiJson(group.id)}]} et {"security": {"group": ${asciiJson(group.id)}, "advised": true|false, "why": "<raison>"}}, avec "findings" et "fixed" si la revue de sécurité a tourné ; ${isAuto ? AUTO_FINDINGS_FR : 'me dire les failles trouvées : je décide de leur correction'} ; ${isAuto ? FIXED_LATER_AUTO : FIXED_LATER}.`
  )
}

/** « ◆ Revue du groupe · worker » : la demande va dans le prompt, Entrée la lance. */
const reviewLinkedGroup = async ($: any, groupId: string) => {
  const run = activeRun(await read($, boardAtom))
  const text = run ? await linkedReviewText($, run, groupId, await isAutoHere($, await read($, boardAtom))) : null
  if (!text) return
  if (isUnsafe(text)) {
    await quietly(() => $.ui.toast(unsafeToast(text)))
    return
  }
  // Lancée à la main : la marque de l'auto, démarrée, pour qu'il ne la redemande pas (mission qui a été en auto).
  const now = await $.clock.now()
  await commit($, b => markAutoLaunched(b, run ? linkedReviewMark(run, groupId) : null, now))
  let isFilled = false
  await quietly(async () => {
    isFilled = (await $.prompt.fill({ text, mode: 'replace' })).isFilled === true
  })
  await quietly(() =>
    $.ui.toast(isFilled ? `Revue de ${groupId} par son worker : la demande est dans le prompt, Entrée pour la lancer` : `Demande à taper : fais relire ${groupId} par son worker`),
  )
}

/**
 * « ⛨ Revue de sécurité » sur un groupe relu (ou sur le lot sans groupes) : la demande va dans le
 * prompt, Entrée la lance.
 */
const securityReview = async ($: any, id: string) => {
  const run = activeRun(await read($, boardAtom))
  const text = run ? await securityReviewText($, run, id, await isAutoHere($, await read($, boardAtom))) : null
  if (!run || !text) return
  if (isUnsafe(text)) {
    await quietly(() => $.ui.toast(unsafeToast(text)))
    return
  }
  const group = id === 'lot' ? undefined : run.groups?.find(g => g.id === id)
  const what = group ? `du groupe ${group.id} (${neutralInPrompt(group.name)})` : 'de cette mission'
  // Lancée à la main : la marque de l'auto, démarrée, pour qu'il ne la redemande pas (mission qui a été en auto).
  const now = await $.clock.now()
  // Le lot seulement sans groupes : avec des groupes, « lot » nommerait un groupe de ce nom, dont la demande n'est pas partie.
  const mark = group ? securityReviewMark(run, group.id) : (run.groups ?? []).length === 0 ? securityReviewMark(run, 'lot') : null
  await commit($, b => markAutoLaunched(b, mark, now))
  let isFilled = false
  await quietly(async () => {
    isFilled = (await $.prompt.fill({ text, mode: 'replace' })).isFilled === true
  })
  await quietly(() => $.ui.toast(isFilled ? `Revue de sécurité ${what} : la demande est dans le prompt, Entrée pour la lancer` : `Demande à taper : revue de sécurité ${what}`))
}

/** « ↗ Worker » sur un groupe prêt : un worker le fait, la mission reste ici. */
const launchGroupLinked = ($: any, groupId: string) => delegateGroups($, [groupId])

/** « ↗ xhigh » sur un groupe prêt : le même worker, en xhigh imposé, sans question sur l'effort. */
const launchGroupLinkedXhigh = ($: any, groupId: string) => delegateGroups($, [groupId], 'xhigh')

/** « ↗ Fable » sur un groupe prêt : le worker Fable, le seul brief Fable, sans question sur l'effort. */
const launchGroupLinkedFable = ($: any, groupId: string) => delegateGroups($, [groupId], 'fable')

/**
 * « ↻ Relancer la fermeture » sur un groupe rendu dont la fermeture s'est arrêtée (elle part sinon
 * d'office, par la réponse de l'outil) : la cause réglée, la demande va dans le prompt, avec la
 * procédure partagée de `closing.ts` (vérifier d'abord, rien de forcé, la branche gardée).
 */
const closeLinkedGroup = async ($: any, groupId: string) => {
  const board = await read($, boardAtom)
  const run = activeRun(board)
  const group = run?.groups?.find(g => g.id === groupId)
  if (!run || !group?.delegated) return
  const now = await $.clock.now()
  if (!(await commit($, b => askCloseLinkedGroup(b, groupId, now)))) return
  const isRepo = await measureRepo($)
  const target = { kind: 'group', id: group.id, name: group.name } as const
  // Le compte rendu de sa session, relu au relais à l'instant, ou, sans aucun compte rendu de lui au relais, le dépôt du
  // manager pour cet envoi : absent des deux, pas de claude rm (session gardée) ; relais lu en partie ou illisible, le dépôt
  // ne compte pas (une entrée illisible peut cacher le compte rendu du worker).
  // Sa fenêtre s'arrête au nouvel envoi du groupe, s'il y en a un : le compte rendu de la nouvelle session ne vaut pas pour elle.
  const gaps = { count: 0 }
  const stored = await readRelay($, run.id, gaps)
  const relay = isRelay(stored, run.id) ? stored : null
  const report = groupReportOf(relay, group, run.groups, group.delegated, group.linked?.at ?? Infinity, gaps.count === 0)
  const hasReport = report !== undefined
  const text = `${closingProcedure({ run, target, isRepo, folder: closingRepo(board?.root), ...(group.delegated.session ? { session: group.delegated.session } : {}), ...(group.delegated.seq !== undefined ? { seq: group.delegated.seq } : {}), hasReport, isReportByManager: report?.isByManager === true, noted: group.delegated.closing, send: group.delegated, ...relayDirOpt($) })} ${closedHint(target, undefined, group.delegated)}`
  await fillRequest(
    $,
    text,
    // Un id ou un nom de worktree noté hors forme (ou en conflit), ou un id de session non noté sûrement : la demande est un refus ; le toast ne propose jamais de fermer à la main.
    !isGroupId(group.id)
      ? 'Fermeture refusée : l’id du groupe est hors forme ; la demande le dit à Claude, Entrée pour l’envoyer'
      : !hasSendName(group.id, group.delegated.seq, group.delegated)
        ? `Fermeture de ${group.id} refusée : ${sendRefusalFr(group.delegated)} ; la demande le dit à Claude, Entrée pour l’envoyer`
        : `Fermeture de ${group.id} : la demande est dans le prompt, Entrée pour la lancer`,
    !isGroupId(group.id)
      ? 'Fermeture refusée : l’id du groupe est hors forme, aucune session ni aucun worktree ne se ferme d’ici'
      : !hasSendName(group.id, group.delegated.seq, group.delegated)
        ? `Fermeture de ${group.id} refusée : ${sendRefusalFr(group.delegated)}, aucune session ni aucun worktree ne se ferme d’ici`
        : `Demande à taper : ferme la session et le worktree de ${group.id}, en vérifiant d'abord, sans rien forcer, seulement propre et fusionné, la branche gardée`,
  )
}

/**
 * « ↻ Relancer la fermeture » sur la session des éléments de la phase (les pistes d'une rétro),
 * arrêtée : la demande va dans le prompt, avec la même procédure que la réponse de l'outil.
 */
const closeLinkedItems = async ($: any) => {
  const board = await read($, boardAtom)
  const run = activeRun(board)
  const phase = run ? currentPhase(run) : undefined
  const session = phase?.linked?.session
  if (!run || !phase || !session) return
  const now = await $.clock.now()
  if (!(await commit($, b => askCloseLinkedItems(b, now)))) return
  const isRepo = await measureRepo($)
  const target = { kind: 'items', skill: phase.skill } as const
  const label = SKILLS[phase.skill]?.items?.label.toLowerCase() ?? 'éléments'
  const seq = phase.linked?.seq
  await fillRequest(
    $,
    `${closingProcedure({ run, target, isRepo, folder: closingRepo(board?.root), session, ...(seq !== undefined ? { seq } : {}), hasReport: false })} ${closedHint(target)}`,
    `Fermeture de la session des ${label} : la demande est dans le prompt, Entrée pour la lancer`,
    `Demande à taper : ferme la session des ${label} et son worktree, en vérifiant d'abord, sans rien forcer, la branche gardée`,
  )
}

/** Annule l'envoi d'un groupe à un worker qui n'a pas été lancée. */
const cancelGroupLinked = async ($: any, groupId: string) => {
  const now = await $.clock.now()
  await commit($, b => cancelLinkedGroup(b, groupId, now))
}

/** « ⇉ … en parallèle · workers » : un worker par groupe du lot. */
const launchParallelLinked = async ($: any, at = 0) => {
  const board: Board | null = await read($, boardAtom)
  const run = activeRun(board)
  const lot = run ? lotAt(run, at, holdMapOf(holdsHere(board))) : []
  if (lot.length < 2) return
  await delegateGroups($, lot)
}

/**
 * Fait diagnostiquer un bug par un worker, en détour de la phase de code ou de revue en
 * cours : la demande va dans le prompt, et la personne décrit le bug à la fin, après « Bug : ».
 */
const launchBugLinked = async ($: any) => {
  const run = activeRun(await read($, boardAtom))
  if (!run) return
  // Le passage de la mission à la session de diagnostic, ouvert par ce clic : elle la prend par `resume`, une fois, dans l'heure.
  const now = await $.clock.now()
  await commit($, board => (activeRun(board)?.id === run.id ? openHandoff(board, now) : null))
  const phase = SKILLS[currentPhase(run).skill]?.label ?? neutralInPrompt(String(currentPhase(run).skill))
  // L'id de la mission, relu du fichier partagé, échappé en JSON : il se recopie exact sans rien glisser dans le brief.
  const resume = `{"resume": ${asciiJson(run.id)}}`
  const prefix = linkedPrefix(run)
  const text =
    `Lance un diagnostic de bug dans un worker, pour la mission « ${neutralInPrompt(run.title)} » (phase ${phase}), avec un titre qui commence par « ${prefix}Bug · ». ` +
    // Elle reprend la mission (`resume`) : il faut qu'elle lise le même fichier, donc ce dossier, pas un worktree.
    (await bugLaunchHow($, run)) +
    `Brief de la session : 1) d'abord, appeler l'outil flow de flow-board avec ${resume}, pour reprendre la mission dans la session (dans l'heure : le passage ouvert par mon clic ne vaut qu'une fois) ; ` +
    `2) puis lancer /${await commandFor($, 'diagnosing-bugs')} avec la description du bug ci-dessous : le diagnostic s'affiche en détour de la phase en cours ; ` +
    `3) corriger en suivant le CLAUDE.md du projet (contrôles, revue et commit) et proposer en tâche ce qui reste ouvert ; ` +
    `4) à la fin, envoyer {"complete": true} pour clore le détour. ` +
    `Ici, ne rien enregistrer sur cette mission tant que la session travaille ; ${atEnd('la session').replace(/^À/, 'à')}, vérifier son travail, puis, dans les deux cas, reprendre d'abord la mission ici avec ${resume} (la session la tient jusque-là) ; si le bug est toujours là, arrêter la session (ci-dessous), puis me le dire et me proposer la deuxième tentative (règle d'effort ci-dessus), que je lance par un nouveau clic sur « 🐞 Bug · worker » (le passage ne sert qu'une fois) ; sinon, poursuivre la mission. Dans les deux cas, arrêter la session, seulement si elle ne travaille plus (claude agents --json : "status": "idle", pas "state": "working" ; ListAgents pour une session de l’app) et qu’aucune question de sa part n’attend : claude stop <id> (sa conversation est gardée) ; dans l’app, me demander mon accord pour cette session, puis l’archiver par l’outil archive_session (l’accord donné d’avance par /flow archive on ne vaut que pour la fermeture d’un groupe ou des pistes, relue à chaque fois), sinon me dire le geste ; pas de worktree ici ; après un échec, avant de me proposer la deuxième tentative (une nouvelle session ; le transcript de la première reste) ou de replanifier ; après un correctif vérifié et commité, une fois la mission reprise ici. ` +
    `Bug : `
  let isFilled = false
  await quietly(async () => {
    isFilled = (await $.prompt.fill({ text, mode: 'replace' })).isFilled === true
  })
  await quietly(() => $.ui.toast(isFilled ? 'Bug dans un worker : décris-le après « Bug : », puis Entrée' : 'Demande à taper : lance un diagnostic de bug dans un worker'))
}

/**
 * Valide le compte rendu de la mission portée ici, comme « ✓ Valider le rapport » : la phase close, les choix
 * relus, puis le message de validation à son Claude (nettoyage des branches des workers compris).
 * `isAllowed` se relit sur le board de l'écriture (la validation relayée par le COO y vérifie la version lue) ;
 * rend vrai quand la validation s'est écrite.
 */
const validateHere = async ($: any, isAllowed: (run: Run) => boolean = () => true): Promise<boolean> => {
  const now = await $.clock.now()
  const isRepo = await measureRepo($)
  // La consigne part de la mission tel que la transition l'a validé (l'écriture rejouée comprise), pas d'une copie lue avant.
  let run: Run | undefined
  let root: unknown
  const fx = await commit($, board => {
    const run0 = activeRun(board)
    if (!run0 || !isAllowed(run0)) return null
    const out = validateReport(board, now)
    run = out ? (activeRun(out.board) ?? undefined) : undefined
    root = out?.board.root
    return out
  })
  if (!fx) return false
  // Le clic vaut réponse : sans message, Claude attendait sans savoir que le rapport était validé.
  // Il part au nom du mod (jamais `asUser`), et ne retient pas le bouton pendant le tour qu'il ouvre.
  const { text, branches, held } = reportValidated(run, isRepo, root, run ? busyBranches(run.id) : new Set())
  // Une fermeture laissée de côté parce qu'un envoi en cours tient sa branche : sa consigne attend la fin du tour.
  if (run) pendLateCleanup(run.id, held)
  void quietly(() => sendCleanup($, run?.id, text, branches))
  return true
}

/**
 * Les branches d'une consigne de suppression en cours d'envoi, par mission, chacune avec le nombre d'envois qui la
 * tiennent (en mémoire, perdues au rechargement, où rien ne repart seul) : ni la validation ni la consigne d'une
 * fermeture notée après elle n'en visent une (`busyBranches`).
 */
const cleanupInFlight = new Map<string, Map<string, number>>()

/** Les branches de la mission `runId` qu'un envoi en cours tient encore. */
const busyBranches = (runId: string): Set<string> => new Set([...(cleanupInFlight.get(runId) ?? new Map<string, number>())].filter(([, n]) => n > 0).map(([b]) => b))

/**
 * Envoie à Claude un message qui porte une consigne de suppression des branches (`branches`, vide : aucune), sans
 * l'attendre là où on l'appelle ; chaque branche reste tenue (`cleanupInFlight`, un compte par envoi) jusqu'à la fin de
 * cet envoi, réussi ou non. Le message entré dans la session (ni refusé, ni retiré : `drop` absent ou `undefined`, que le
 * type permet à un message entré), chaque fermeture visée se marque (série 24) : un envoi raté ne marque rien. L'heure se
 * relit : l'envoi a pu attendre (mis en file derrière un tour ouvert). Rend vrai quand le message est entré.
 */
const sendCleanup = async ($: any, runId: string | undefined, text: string, branches: readonly string[]): Promise<boolean> => {
  const counts = runId !== undefined && branches.length > 0 ? (cleanupInFlight.get(runId) ?? new Map<string, number>()) : undefined
  if (counts && runId !== undefined) {
    for (const b of branches) counts.set(b, (counts.get(b) ?? 0) + 1)
    cleanupInFlight.set(runId, counts)
  }
  try {
    const result = await $.prompt.submit({ text })
    const isEntered = result !== null && typeof result === 'object' && typeof result.text === 'string' && result.drop === undefined
    if (!isEntered || runId === undefined || branches.length === 0) return isEntered
    const at = await $.clock.now()
    await commit($, board => markCleanupSent(board, runId, branches, at))
    return true
  } finally {
    if (counts && runId !== undefined) {
      for (const b of branches) {
        const n = (counts.get(b) ?? 1) - 1
        if (n > 0) counts.set(b, n)
        else counts.delete(b)
      }
      if (counts.size === 0) cleanupInFlight.delete(runId)
    }
  }
}

/**
 * Les fermetures notées « closed » par un appel de l'outil, en attente de la fin du tour (`lateCleanupKeys`), par mission
 * (en mémoire : perdues au rechargement, où rien ne repart seul ; un `closed` renvoyé les note de nouveau).
 */
const lateCleanupPending = new Map<string, Map<string, string>>()

/** Ajoute des clés à attendre pour la mission `runId`, chacune avec la branche notée quand elle a été prise. */
const pendLateCleanup = (runId: string, keys: ReadonlyMap<string, string>): void => {
  const all = new Map([...(lateCleanupPending.get(runId) ?? []), ...keys])
  if (all.size > 0) lateCleanupPending.set(runId, all)
}

/**
 * Les fermetures dont le seul bilan (aucune branche à supprimer) est déjà parti, par mission, clé et branche notée : un
 * `closed` renvoyé ne le redit pas (en mémoire, perdu au rechargement).
 */
const lateSummarized = new Map<string, Set<string>>()

/** Après l'écriture d'un appel qui a noté des fermetures, le rapport déjà validé : leurs clés, gardées pour la fin du tour ; jamais chez un worker. */
const noteLateCleanup = (before: Board, after: Board, at: number): void => {
  if (after.delegate) return
  const run = activeRun(after)
  // Le rapport pas encore validé quand la fermeture se note : rien (la validation le fera).
  if (!run || !isReportValidated(run)) return
  pendLateCleanup(run.id, lateCleanupKeys({ run, before: before.runs.find(r => r.id === run.id), at }))
}

/**
 * À la fin d'un tour répondu du fil principal : pour chaque mission dont un appel a noté des fermetures, la consigne de
 * suppression de leurs seules branches, relue sur la mission du moment (`lateBranchCleanup`, closing.ts) : le rapport
 * validé, chaque fermeture encore « closed » et pas encore marquée ; celles dont la branche est tenue par un envoi en
 * cours attendent le tour suivant. Une consigne qui ne s'écrit pas (un tableau de bord mal formé) le dit, sans rien
 * supprimer, et ne retient pas les autres missions.
 */
const sendLateCleanups = async ($: any): Promise<void> => {
  if (lateCleanupPending.size === 0) return
  const pending = [...lateCleanupPending]
  // Les clés ne se retirent qu'une fois la mission et le dépôt relus : une lecture ratée les garde pour le tour suivant.
  let board: Board | null
  let isRepo: boolean
  try {
    board = (await read($, boardAtom)) as Board | null
    isRepo = await measureRepo($)
  } catch {
    return
  }
  if (!board || board.delegate) return
  lateCleanupPending.clear()
  for (const [runId, keys] of pending) {
    const run = board.runs.find(r => r.id === runId)
    if (!run) continue
    let late: ReturnType<typeof lateBranchCleanup>
    try {
      late = lateBranchCleanup({ run, isRepo, root: board.root, keys, isValidated: isReportValidated(run), busy: busyBranches(runId) })
    } catch {
      void quietly(() => $.prompt.submit({ text: 'La consigne de suppression de la branche d’une fermeture notée après la validation du compte rendu n’a pas pu s’écrire : aucune branche n’est supprimée ; dis-le-moi.' }))
      continue
    }
    pendLateCleanup(runId, late.held)
    const cleanup = late.cleanup
    if (!cleanup) continue
    // Un bilan seul (aucune branche à supprimer) ne se redit pas pour les mêmes fermetures, une fois entré.
    const marks = [...late.used].map(([key, branch]) => `${key} ${branch}`)
    const seen = lateSummarized.get(runId) ?? new Set<string>()
    if (cleanup.branches.length === 0 && marks.every(m => seen.has(m))) continue
    void quietly(async () => {
      const isEntered = await sendCleanup($, runId, cleanup.text, cleanup.branches)
      if (!isEntered || cleanup.branches.length > 0) return
      for (const m of marks) seen.add(m)
      lateSummarized.set(runId, seen)
    })
  }
}

/**
 * « ✂ Découper » : les éléments choisis de la phase (les pistes d'une rétro) partent dans une demande
 * de découpage en tickets, mise dans le prompt. Rien n'est enregistré au tableau de bord : seule la
 * sélection se vide ; l'appel du découpage, validé par la personne, enregistre tout d'un coup.
 */
const splitItems = async ($: any) => {
  const run = activeRun(await read($, boardAtom))
  if (!run || run.status !== 'active') return
  const phase = currentPhase(run)
  const def = SKILLS[phase.skill]
  const picked = (await read($, uiAtom)).itemSelection ?? []
  // Le fichier de coordination relu juste avant : une piste marquée déjà prise ailleurs n'entre jamais dans le découpage.
  const board: Board | null = await read($, boardAtom)
  if (board) await refreshCoordSeen($, board)
  const items = pickableItems(phase, new Set(takenHere(board).taken.keys())).filter(i => picked.includes(i.id))
  if (!def?.items?.linkedStep || items.length === 0) return
  await update($, uiAtom, ui => ({ ...ui, itemSelection: [] }))
  const label = def.items.label.toLowerCase()
  await fillRequest($, splitRequest(run, phase, items, otherMissionFiles(board, run.id), await rolesNow($)), `Découpage de ${items.length} ${label} : la demande est dans le prompt, Entrée pour l’envoyer à Claude`, `Demande à taper : découpe en tickets les ${label} choisies`)
}

/** « Redemander » : aucune session n'a pris les éléments ; la même demande revient dans le prompt. */
const relaunchLinked = async ($: any) => {
  const run = activeRun(await read($, boardAtom))
  const phase = run ? currentPhase(run) : null
  const def = phase ? SKILLS[phase.skill] : undefined
  if (!run || !phase || !def?.items) return
  const ids = linkedInFlight(phase).map(i => i.id)
  const now = await $.clock.now()
  if (!(await commit($, b => retryLinked(b, now)))) return
  const label = def.items.label.toLowerCase()
  // Une session a pu partir sans que son id soit relevé : la vérifier avant d'en lancer une seconde.
  const check =
    `D'abord, vérifie qu'aucune session n'a déjà été lancée pour ces ${label} : dans cette discussion (un appel de lancement), puis par ListAgents ou claude agents --json --all (seule forme qui répond hors d'un terminal interactif ; un titre qui commence par ${withOldTitles(run, `${def.items.label} · `)}). ` +
    `Si tu en trouves une, ne lance rien : dis-le-moi, avec son id, et suis-la comme ci-dessous. Sinon : `
  const text = check + (await itemsRequest($, run, phase, ids))
  await fillRequest($, text, `Worker redemandé pour ${ids.length} ${label} : Entrée pour l'envoyer à Claude`, `Demande à taper : traite les ${label} confiées dans un worker`)
}

/**
 * « Et maintenant ? » : /ask-matt dans le prompt, avec l'endroit de la mission où l'on est (phase,
 * étape, détour), pour qu'il réponde sur la suite au lieu de repartir de zéro.
 */
const askNext = async ($: any) => {
  const run = activeRun(await read($, boardAtom))
  if (!run) return prepare($, 'ask-matt', 'Aucune mission en cours : par où commencer ?')
  const phase = currentPhase(run)
  const def = SKILLS[phase.skill]
  const stepId = phase.steps.find(s => s.status === 'active')?.id
  const step = def?.steps.find(s => s.id === stepId)?.label
  const detour = activeDetour(phase)
  const where = [
    `mission « ${neutralInPrompt(run.title)} »`,
    `phase ${def?.label ?? neutralInPrompt(String(phase.skill))}${phase.status === 'done' ? ' (terminée)' : ''}`,
    step ? `étape ${step}` : '',
    detour ? `détour ${SKILLS[detour.skill]?.label ?? neutralInPrompt(String(detour.skill))}` : '',
  ]
    .filter(Boolean)
    .join(', ')
  await prepare($, 'ask-matt', `Je suis dans la ${where} : quelle est la suite ?`)
}

const actionsFor = ($: any): Actions => ({
  setTab: async (tab: Tab) => {
    // Un changement d'onglet referme la question « Écarter cette piste ? », comme un geste d'affichage.
    closeDropAsk()
    closeRoles()
    // La fenêtre de la frise repart de « tout » à chaque ouverture de l'onglet Agents.
    await update($, uiAtom, ui => ({ ...ui, tab, ...(tab === 'agents' && ui.tab !== 'agents' ? { agentsWindow: undefined } : {}) }))
    // L'onglet Agents s'ouvre : le rattrapage de la session affichée, l'historique et, la première
    // fois, la reprise des missions existants (Q14), sans attendre.
    if (tab === 'agents') {
      void quietly(() => catchUpShown($))
      void quietly(() => refreshHistory($))
      void quietly(() => rebuildPastRuns($))
    }
  },
  toggleAgentsHistory: () => update($, uiAtom, ui => ({ ...ui, isAgentsHistoryOpen: ui.isAgentsHistoryOpen !== true })),
  chooseAgentsHistory: async (key: string) => {
    await update($, uiAtom, ui => ({ ...ui, agentsHistory: key === 'now' ? undefined : key, isAgentsHistoryOpen: false, agentsSession: undefined, agentCard: undefined, isPromptOpen: false, confirmForget: undefined, agentsWindow: undefined }))
    await quietly(() => refreshHistory($))
  },
  openAgentsOf: async (runId: string) => {
    await update($, uiAtom, ui => ({ ...ui, tab: 'agents' as const, agentsHistory: `run:${runId}`, isAgentsHistoryOpen: false, agentsSession: undefined, agentCard: undefined, isPromptOpen: false, agentsWindow: undefined }))
    await quietly(() => refreshHistory($))
    void quietly(() => rebuildPastRuns($))
  },
  launch: (skill: string, args?: string) => launch($, skill, args),
  prepare: (skill: string, args?: string) => prepare($, skill, args),
  fillCommand: (command: string) => fillCommand($, command),
  compactFirst: () => fillCommand($, 'compact', COMPACT_FIRST_TOAST),
  askFastForward: (dir: string | null) => askFastForward($, dir),
  finish: async () => {
    const now = await $.clock.now()
    await commit($, board => finishActive(board, now))
  },
  setAside: async () => {
    const now = await $.clock.now()
    await commit($, board => setAsideActive(board, now))
  },
  // Le mode auto, jamais allumé sans le second clic : un premier clic montre ce que l'activation
  // vaut, « Confirmer » l'allume pour la discussion du moment ; un clic le coupe.
  askAuto: async () => {
    const run = activeRun(await read($, boardAtom))
    await update($, uiAtom, ui => ({ ...ui, confirmAuto: run && ui.confirmAuto !== run.id ? run.id : undefined }))
  },
  confirmAuto: async () => {
    const asked = (await read($, uiAtom)).confirmAuto
    await update($, uiAtom, ui => ({ ...ui, confirmAuto: undefined }))
    const now = await $.clock.now()
    const here = await hereId($)
    // Le second clic vaut seulement pour la mission dont le premier a montré le texte.
    const run = activeRun(await read($, boardAtom))
    if (!run || run.id !== asked) return
    // Sa date se garde à part d'abord : sans elle, l'auto ne s'allume pas (il n'enverrait jamais d'ici).
    const wasConfirmed = await confirmedAtFor($, run, here)
    // Déjà allumé d'ici, son clic gardé (un double clic, un panneau pas encore redessiné) : rien à refaire.
    const board0: Board | null = await read($, boardAtom)
    if (board0 && autoStateOf(run, board0, here, wasConfirmed).kind === 'on') return
    const onAt = nextAutoOnAt(run, now)
    if (!(await writeConfirm($, run.id, here, onAt))) {
      await quietly(() => $.ui.toast('⚡ Auto non allumé : le stockage du mod a refusé de garder la date du clic'))
      return
    }
    const fx = await commit($, board => (activeRun(board)?.id === asked ? switchOnAuto(board, here, onAt, wasConfirmed) : null))
    const lit = activeRun(await read($, boardAtom))
    const litAt = lit?.id === run.id ? lit.auto?.onAt : undefined
    if (!fx) await forgetConfirm($, run.id, here)
    // La mission a bougé entre la lecture et l'écriture : la date gardée suit celle qui a été posée.
    // Une seconde date refusée : l'auto s'éteint « écriture de la mission ratée », notifié, avec « t'attend » hors d'un tour.
    else if (litAt !== undefined && litAt !== onAt && !(await writeConfirm($, run.id, here, litAt))) await afterAutoPause($, await commit($, board => (activeRun(board)?.id === asked ? stopActiveAuto(board, AUTO_STOPS.unwritten, litAt) : null)))
    // Allumé au repos : l'évaluation envoie à Claude la consigne de l'allumage (`sendBrief`), et la fin du tour
    // de ce message fait décider la suite ; pendant un tour, la fin de ce tour le fait.
    if (fx) autoGestureAt = now
    if (fx && !isTurnOpen) scheduleAutoTurn($, true)
  },
  resendAuto: async (runId: string, key: string) => {
    const now = await $.clock.now()
    if (!(await commit($, board => resendAutoMark(board, runId, key, now)))) return
    autoGestureAt = now
    // Au repos, l'auto renvoie tout de suite, ou d'abord la consigne si Claude n'a pas reçu celle de
    // l'allumage (`sendBrief`) ; pendant un tour, à sa fin.
    if (!isTurnOpen) scheduleAutoTurn($, true)
  },
  stopAuto: async () => {
    const now = await $.clock.now()
    await commit($, board => switchOffAuto(board, now))
  },
  // La mission d'une autre discussion se reprend ici en secours seulement : un premier clic demande « Confirmer
  // (secours) », le second la reprend (choix de Mathis du 09/11/2026 : une mission ne vit que dans sa discussion).
  resume: async (id: string) => {
    const now = await $.clock.now()
    const isConfirmed = (await read($, uiAtom)).confirmResume === id
    // Jugé sur le fichier des missions relu juste avant d'écrire : une mission passée à une autre discussion entre
    // l'affichage et le clic demande encore la confirmation. Une relecture ratée ne reprend rien.
    if (!(await pull($))) {
      await update($, uiAtom, ui => ({ ...ui, confirmResume: undefined }))
      $.ui.toast('◆ Le fichier des missions ne se relit pas : rien n’est repris ; reclique dans un instant.')
      return
    }
    let isAsked = false
    await commit($, board => {
      const target = board.runs.find(r => r.id === id)
      isAsked = target !== undefined && isOtherDiscussions(target, board.session) && !isConfirmed
      return isAsked ? null : resumeRun(board, id, now)
    })
    await update($, uiAtom, ui => ({ ...ui, confirmResume: isAsked ? id : undefined }))
    if (isAsked) return
    // Reprise ici : la référence du moment se redemande au tour suivant (une autre discussion a pu l'écrire entre-temps).
    mainRefWritten.delete(id)
    mainRefFailures.delete(id)
    mainRefKnown.delete(id)
    await update($, uiAtom, ui => ({ ...ui, tab: 'flow' as const }))
  },
  cancelResume: async () => {
    await update($, uiAtom, ui => ({ ...ui, confirmResume: undefined }))
  },
  drop: async (id: string) => {
    const now = await $.clock.now()
    const run = ((await read($, boardAtom)) as Board | null)?.runs.find(r => r.id === id)
    await update($, uiAtom, ui => ({ ...ui, confirmDrop: undefined, ...(ui.agentsHistory === `run:${id}` ? { agentsHistory: undefined } : {}) }))
    // « Définitivement » : ses agents, ses workers, son relais et ses choix (Q6 a1, S3) ; les
    // traces d'abord, et la mission ne quitte le board qu'une fois elles posées (S24).
    if (run) await quietly(() => eraseRun($, run))
    else await commit($, board => dropRun(board, id, now))
  },
  askForget: (key: string) => update($, uiAtom, ui => ({ ...ui, confirmForget: ui.confirmForget === key ? undefined : key })),
  forget: (id: string) => quietly(() => forgetSession($, id)),
  archive: async (id: string) => {
    // Relu d'abord : la marque « clic » ne se pose que sur la mission telle que le fichier la porte à l'instant, et une
    // mission en cours (reprise ailleurs depuis l'affichage : la vue n'offre jamais « ▣ » pour une mission en cours)
    // n'est jamais archivée, avec ou sans marque. Une relecture ratée archive sans marque, comme avant : rien ne se
    // fermera d'office sur un doute, et une reprise ailleurs que la copie d'ici ignore l'emporte à la fusion
    // (`mergeBoards`, une copie en cours ailleurs contre une copie archivée ici).
    const isRead = await pull($)
    const now = await $.clock.now()
    // Refusé par la mission elle-même (absente, reprise, déjà archivée), pas par une écriture ratée : le toast le dit.
    let isRefused = false
    await commit($, board => {
      const run = board.runs.find(r => r.id === id)
      const out = run ? archiveRun(board, id, now, undefined, isRead ? paneArchiveMark(board, run) : undefined) : null
      isRefused = out === null
      return out
    })
    if (isRefused) $.ui.toast('◆ Rien n’est archivé : la mission a changé depuis l’affichage (reprise ailleurs, ou déjà archivée) ; regarde-la de nouveau.')
  },
  unarchive: async (id: string) => {
    const now = await $.clock.now()
    await commit($, board => unarchiveRun(board, id, now))
  },
  toggleArchived: () => update($, uiAtom, ui => ({ ...ui, showArchived: !ui.showArchived })),
  toggleTickets: () => update($, uiAtom, ui => ({ ...ui, showAllTickets: !ui.showAllTickets })),
  pick: async (id: string) => {
    const run = activeRun(await read($, boardAtom))
    if (run) await update($, uiAtom, ui => ({ ...ui, selection: togglePick(run, ui.selection ?? [], id) }))
  },
  clearPicks: () => update($, uiAtom, ui => ({ ...ui, selection: [] })),
  launchPicks: () => launchPicks($),
  launchAll: () => launchAll($),
  launchGroupLinked: (id: string) => launchGroupLinked($, id),
  launchGroupLinkedXhigh: (id: string) => launchGroupLinkedXhigh($, id),
  launchGroupLinkedFable: (id: string) => launchGroupLinkedFable($, id),
  cancelGroupLinked: (id: string) => cancelGroupLinked($, id),
  reviewLinkedGroup: (id: string) => reviewLinkedGroup($, id),
  closeLinkedGroup: (id: string) => closeLinkedGroup($, id),
  closeLinkedItems: () => closeLinkedItems($),
  securityReview: (id: string) => securityReview($, id),
  launchBugLinked: () => launchBugLinked($),
  pickItem: (id: string) =>
    update($, uiAtom, ui => {
      const picked = ui.itemSelection ?? []
      return { ...ui, itemSelection: picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id] }
    }),
  pickAllItems: async () => {
    const run = activeRun(await read($, boardAtom))
    if (!run) return
    const all = pickableItems(currentPhase(run), new Set(takenHere(await read($, boardAtom)).taken.keys())).map(i => i.id)
    await update($, uiAtom, ui => ({ ...ui, itemSelection: all.every(id => (ui.itemSelection ?? []).includes(id)) ? [] : all }))
  },
  clearItemPicks: () => update($, uiAtom, ui => ({ ...ui, itemSelection: [] })),
  splitItems: () => splitItems($),
  recoverLinked: () => recoverLinked($),
  relaunchLinked: () => relaunchLinked($),
  cancelLinked: async () => {
    const now = await $.clock.now()
    await commit($, board => cancelLinked(board, now))
  },
  askDrop: (id: string) => update($, uiAtom, ui => ({ ...ui, confirmDrop: ui.confirmDrop === id ? undefined : id })),
  askNext: () => askNext($),
  launchParallelLinked: (at?: number) => launchParallelLinked($, at),
  toggleLog: () => update($, uiAtom, ui => ({ ...ui, showAllLog: !ui.showAllLog })),
  toggleItems: () => update($, uiAtom, ui => ({ ...ui, showAllItems: !ui.showAllItems })),
  toggleArtifacts: () => update($, uiAtom, ui => ({ ...ui, showAllArtifacts: !ui.showAllArtifacts })),
  toggleDecided: () => update($, uiAtom, ui => ({ ...ui, showDecided: !ui.showDecided })),
  toggleFound: () => update($, uiAtom, ui => ({ ...ui, showFound: !ui.showFound })),
  toggleHideFound: () => update($, uiAtom, ui => ({ ...ui, hideFound: !ui.hideFound })),
  validateReport: () => withReportLock(() => validateHere($)),
  redoReport: async () => {
    let isFilled = false
    await quietly(async () => {
      isFilled = (await $.prompt.fill({ text: 'Rapport non validé : ', mode: 'replace' })).isFilled === true
    })
    await quietly(() => $.ui.toast(isFilled ? 'Dis à Claude ce qui ne va pas dans le rapport, puis Entrée' : 'Écris à Claude ce qui ne va pas dans le rapport'))
  },
  seeDecisions: async () => {
    const now = await $.clock.now()
    // Les choix relayés par les workers sont relus avec les autres.
    const run = activeRun(await read($, boardAtom))
    const relay = run ? await readRelay($, run.id) : undefined
    await commit($, board => markDecisionsSeen(board, now, relay))
  },
  hideBand: async () => {
    await update($, uiAtom, ui => ({ ...ui, isBandHidden: true }))
    await syncStatus($, await read($, boardAtom))
    await quietly(() => $.ui.toast('Bandeau masqué : /flow show pour le réafficher'))
  },
  setAgentsWindow: (win: AgentsWindow | null) => update($, uiAtom, ui => ({ ...ui, agentsWindow: win ?? undefined })),
  selectAgentsSession: async (key: string | null) => {
    await update($, uiAtom, ui => ({ ...ui, agentsSession: key ?? undefined, agentCard: undefined, isPromptOpen: false, agentsWindow: undefined }))
    void quietly(() => catchUpShown($))
  },
  toggleAgentCard: (key: string) => update($, uiAtom, ui => ({ ...ui, agentCard: ui.agentCard === key ? undefined : key, isPromptOpen: false })),
  togglePrompt: () => update($, uiAtom, ui => ({ ...ui, isPromptOpen: ui.isPromptOpen !== true })),
  toggleLegend: () => update($, uiAtom, ui => ({ ...ui, isLegendOpen: ui.isLegendOpen !== true })),
  toggleWorkflow: (id: string) =>
    update($, uiAtom, ui => {
      const open = ui.openWorkflows ?? []
      return { ...ui, openWorkflows: open.includes(id) ? open.filter(x => x !== id) : [...open, id] }
    }),
  openAgentTranscript: (agentId: string) => quietly(() => $.ui.view({ agentId })),
  // Le skill du COO se lance comme si la personne l'avait tapé : il prend le siège à son chargement.
  cooOpen: () => quietly(() => $.command.run({ command: COO_SKILL, args: '' })),
  cooTake: () => quietly(() => $.command.run({ command: COO_SKILL, args: RETAKE_ARG })),
  cooDo: (d: CooDo) => cooDo($, d),
  // Un geste d'affichage (changer de page, déplier une entrée ou une liste) : l'état d'affichage seul, sans les gardes des
  // gestes du COO (il marche pendant un tour) ; déplier une entrée replie celle qui l'était.
  cooShow: (d: CooShow) => {
    closeDropAsk()
    if (d.page !== undefined) closeRoles()
    return update($, uiAtom, ui => ({
      ...ui,
      ...(d.page !== undefined ? { cooPage: d.page } : {}),
      ...(d.open !== undefined ? { cooOpen: d.open ?? undefined } : {}),
      ...(d.isAllPending !== undefined ? { cooAllPending: d.isAllPending } : {}),
      ...(d.isLaterOpen !== undefined ? { cooLaterOpen: d.isLaterOpen } : {}),
    }))
  },
  securityToggle: (to: 'on' | 'off') => securityToggle($, to),
  forceHold: (pair: ForcedPair) => forceHere($, pair),
  cooLeave: () => leaveCooHere($),
  resumeRole: async () => resumeRole($, await hereId($), () => roleNowHere($)),
  openPane: async () => {
    await update($, uiAtom, ui => ({ ...ui, isPaneDismissed: false, agentsWindow: undefined }))
    await quietly(() => $.ui.open({ id: PANE, title: PANE_TITLE }))
  },
  copyLink: (url: string, what: string, surface?: string) => copyWithToast($, url, `Lien ${what} copié`, `Copie impossible : ${url}`, surface),
  // Rouvrir ne change rien d'enregistré : la commande copiée recrée le worktree, Claude n'y est pour rien.
  reopenSession: (reopen: ReopenText, surface?: string) => copyWithToast($, reopen.text, reopen.copied, reopen.uncopied, surface, REOPEN_TOAST_MS),
  toggleArchiveConsent: () => toggleArchiveConsent($),
})

// ─── Retard sur le distant ────────────────────────────────────────────────

/** /project:sync chargé : la mesure est refaite à la fin du tour, une fois le sync fait. */
let isRecheckAfterTurn = false

/**
 * La raison du refus quand le distant a avancé et que la mise à jour n'a pas encore été demandée
 * pour ces commits-là, sinon null. Une fois par avancée du distant : si la personne s'en passe,
 * la même modification passe au second essai, et rien n'est redemandé avant la prochaine fusion.
 * Le retard est celui du worktree du fichier : la dernière vérification (minuterie) quand c'est le
 * dossier qu'elle a mesuré, sinon une mesure locale de ce worktree, sans fetch.
 */
const syncGate = async ($: any, path: string): Promise<string | null> => {
  const sync: SyncState = await read($, syncAtom)
  if (sync.checkedAt === null || remoteState(sync) !== 'remote') return null
  const board = await read($, boardAtom)
  if (!board || !isCodeFile(path, board.root)) return null
  const tree = sync.dir ? await worktreeOfFile($, board.root, path) : null
  const state: SyncState = tree !== null && !samePath(tree, sync.dir ?? '') ? { ...sync, ...(await measureIn($, tree, sync.main ?? '')) } : sync
  const advice = syncAdvice(state)
  const key = state.remoteKey
  if (!advice || key === null || sync.askedFor === key) return null
  const now = await $.clock.now()
  const isSkill = advice.commands.every(c => !('shell' in c))
  const commands = adviceText(advice, ' puis ', 'dans')
  await update($, syncAtom, s => ({ ...s, askedFor: key }))
  await commit($, b => {
    if (!activeRun(b)) return null
    const next = JSON.parse(JSON.stringify(b)) as Board
    const live = activeRun(next)!
    logEntry(live, now, '⟳', `${commands} demandé : ${advice.reason}`, 'warn')
    live.updatedAt = now
    return { board: next, fx: { toasts: [], openPane: false, note: 'none' as const } }
  })
  const ask = isSkill
    ? `demande à l'utilisateur de lancer ${commands} (commande réservée à l'utilisateur) et attends qu'il l'ait fait. `
    : `propose à l'utilisateur une mise à jour en avance rapide (la branche n'a aucun commit local en avance) : ${commands}, et attends son accord. `
  return `flow-board : le dépôt distant a avancé (${advice.reason}). Avant de modifier le code, ${ask}` + "S'il préfère s'en passer, refais simplement cette modification : elle passera."
}

/** La mission dont la suppression attend confirmation : ses comptes rendus pas encore relevés par le COO. */
const dropNote = async ($: any, board: Board | null): Promise<{ dropUngleaned?: number }> => {
  const ui = await read($, uiAtom)
  return ui.confirmDrop !== undefined && board ? { dropUngleaned: await ungleanedReports($, board, ui.confirmDrop) } : {}
}

const readView = async ($: any): Promise<View> => {
  const board: Board | null = await read($, boardAtom)
  const sync: SyncState = await read($, syncAtom)
  const roles = await rolesNow($)
  const suspension = await suspensionHere($, await hereId($))
  return {
    board: board && sync.isGitHub === false ? { ...board, runs: board.runs.map(withoutPullRequest) } : board,
    live: await read($, liveAtom),
    ui: await read($, uiAtom),
    sync,
    now: await $.clock.now(),
    here: await hereId($),
    autoConfirmedAt: await autoConfirmedHere($, board),
    autoTicked: (await read($, uiAtom)).confirmAuto !== undefined ? tickedBoxes(await autonomyCasesNow($)) : [],
    isAutoLead: await autoLeadNow($, board),
    relay: await read($, relayAtom),
    agents: await read($, registryAtom),
    workerEffort: board?.delegate ? (workerRuleNow?.(stepOf(lastRequest, suspension)) ?? null) : null,
    roles,
    leadStep: stepOf(lastRequest, suspension),
    suspension,
    fableStuck: await fableStuckHere($, board, await isAutoHere($, board), roles),
    linked: (await read($, linkedAtom)).map(session => ({ session, reg: linkedRegistryOf(session.session) })),
    history: { entries: await read($, historyAtom), shown: historyShown },
    agentsAlert: await read($, registryAlertAtom),
    security: await securityReviewNow($),
    nothingToCut: pistesCut.nothingToCut,
    erasing: [...erasingNow].map(([key, title]) => ({ key, title })),
    agentPrices: (await read($, pricesAtom))?.prices ?? null,
    quota: await quotaWindows($),
    coo: board ? await cooView($, board) : null,
    coordUnread: coordSeen?.state === 'unread',
    planUnread: isPlanUnreadHere(board),
    holds: holdsHere(board),
    ...takenView(board),
    launchUnread,
    ...(await dropNote($, board)),
  }
}

/** Le relevé que montre la vue Coordination : seulement dans la discussion qui tient le siège du COO, sans mission ici ; le rangement dû (`tidyUpLive`, ou le dernier jugement quand il est plus récent : `tidyUpShown`) ; le mode par défaut relu à chaque rendu, toujours posé (son type l'exige : sans lui, la page « Réglages » n'aurait pas sa section) ; la déclaration « Livrer sans dépôt distant », relue de même, quand la mesure dit « sans distant ». */
const cooView = async ($: any, board: Board): Promise<(CooStatement & { defaultMode: DefaultModeState }) | null> => {
  if (board.delegate || activeRun(board)) return null
  const now = await $.clock.now()
  if (seatState(board.coo, await hereId($), now) !== 'mine') return null
  // Le quota de la discussion, montré sous une carte prête en xhigh.
  const quota = quotaText(await quotaWindows($), now)
  const night = nightShown(board, now)
  return { ...cooStatement(board, { now, ...(await numbersCtx($)), ...(await cooReportedOf($, board)), ...(roadmapNowCache ? { roadmap: roadmapNowCache } : {}), ...(coordNow ? { coordination: coordNow } : {}), forces: id => forcesFor(coordLive, id), deadSince: deadSinceNow, liveness: livenessOf, agents: cooAgentInfoOf, plans: id => planWaitsOf(coordLive, id), plan: cooPlanOf(board), wave: cooWaveOf(board, now), ...(await cardsCtx($)), archiveHeld: await archiveHeldOf($, board), archiveOpen: await archiveOpenOf($, board), relays: relaysLive(), entries: coordLive, reports: cooReportsOf(board, now), delivery: await cooDeliveryOf($, board), decisions: cooDecisionsOf(board), retroPicks: cooRetroPicksOf(board), outside: cooOutsideOf(board), ...(cooWaitlistOf() ? { waitlist: cooWaitlistOf(), pistesTicks, ...(dropAskOf() ? { pisteDropAsk: dropAskOf()! } : {}) } : {}), ...(cooPluginPistesOf() ? { pluginPistes: cooPluginPistesOf() } : {}) }), ...withTidyUp(tidyUpShown(await tidyUpLive($, board), boxesNowAt)), ...(quota ? { quota } : {}), ...(cooAutoAsk !== null && board.runs.some(r => r.id === cooAutoAsk) ? { autoAsk: cooAutoAsk } : {}), ...(night ? { night } : nightAsk ? { nightAsk: true as const } : {}), ...(whereAsk ? { whereAsk: true as const } : {}), autonomy: await autonomyView($), roles: await rolesView($), defaultMode: await defaultModeNow($), ...(remoteState(await read($, syncAtom)) === 'none' ? { noRemote: await noRemoteNow($) } : {}) }
}


/**
 * Le relevé d'état que lit le Claude du COO, recalculé à chaque tour : la tâche de rangement due en tête (`headedNow`,
 * qui la note pour le jugement de fin de tour, oublie les remises plus dues, et lève les remises après un message tapé
 * par la personne), missions, attentes, effort actif, `BRIEF.md`, l'état du mode par défaut des missions (relu ici, jamais gardé).
 * `isPerson` : un message de la personne, le seul qui porte le résumé de la nuit. `isModTurn` : un tour envoyé par un mod
 * (le pas à pas d'un clic ; `'opening'`, l'ouverture du COO par un bouton) ; lui, comme tout tour pendant une livraison ouverte ou illisible (`holdsHead`), n'a pas de tâche en tête.
 */
const cooStatementFor = async ($: any, board: Board, isPerson = false, isModTurn: boolean | 'opening' = false): Promise<string> => {
  let hasBrief: boolean | null = null
  if (board.root !== '') {
    await quietly(async () => {
      hasBrief = Boolean(await $.fs.exists(`${board.root.replace(/[\\/]+$/, '')}/BRIEF.md`))
    })
  }
  // La feuille de route relue à l'instant, par le titulaire du siège (seul à garder ses entrées vues).
  const roadmap = await readRoadmap($, board, seatState(board.coo, await hereId($), await $.clock.now()) === 'mine')
  roadmapNowCache = roadmap
  await quietly(() => watchCoordination($, board))
  // Les dates de fin relues pour ce relevé aussi (après les forçages et attentes du plan) : le premier relevé du siège
  // n'attend pas la veille ; la vue se redessine si elles changent (la veille suivante n'y verrait plus de changement).
  const deadBefore = deadPrint
  await readDeadSince($, board)
  const isLivenessChanged = await refreshLiveness($, claudeHome($), board, await $.clock.now())
  if (deadPrint !== deadBefore || isLivenessChanged) $.ui.invalidate('ui.render')
  // L'accord d'archivage relu à l'instant ; une lecture ratée le laisse « pas relu », jamais deviné.
  let archive: number | null | undefined
  try {
    await loadArchiveConsent($)
    archive = archiveConsent.at
  } catch {
    archive = undefined
  }
  // La surveillance valide d'après la dernière relecture du siège, et ses blocages : la section « Nuit ».
  const nightAt = await $.clock.now()
  const shown = nightShown(board, nightAt)
  const blocks = shown && nightNow?.state === 'read' ? await nightBlocksNow($, board, nightAt) : []
  if (nightNow?.state === 'read') noteAutoReopens(nightNow.watch.id, blocks)
  const night = shown && nightNow?.state === 'read' ? { until: shown.until, id: nightNow.watch.id, blocks, reopens: await nightReopensNow($, board, blocks, board.root, nightNow.watch.id) } : undefined
  // Le résumé de la nuit, au premier message de la personne qui suit l'arrêt.
  const morning = isPerson && !night ? await morningDue($, board.root) : null
  // Les pistes rendues par le relevé (mission finie), dites une fois : retirées du stockage une fois le relevé composé.
  const finished = await peekFinishedLines(board.root, $)
  const waitlist = cooWaitlistOf()
  const { setAside, toGlean, isRead, ...aside } = await cooSetAsideCtx($, board)
  const toClose = await cooToCloseList($, board)
  const delivery = await cooDeliveryOf($, board)
  // Le mode par défaut relu à l'instant, son état seul : le relevé dit ce qu'il fait au bouton en tête des cartes.
  const defaultMode: DefaultModeState = await defaultModeNow($)
  // Un autre siège depuis la mémoire (une autre discussion l'a pris entre-temps) : elle repart à vide. Un message tapé par
  // la personne : sa réponse attendue a pu arriver, les choses remises reviennent en tête.
  holdSeat(`${board.coo?.by}@${board.coo?.at}`)
  if (isPerson) liftPostponed()
  // La tâche de rangement due sans attendre, en tête (`headedNow`, notée pour la fin du tour) ; les boîtes n'attendent pas de livraison tant que la livraison ne les prend pas.
  // La livraison relue en tout dernier : ouverte pendant ce calcul (un clic « ▶ Livrer »), elle retient déjà la tête.
  const said = statementText(headedNow({ ...cooStatement(board, { ...(night ? { night } : {}), ...(morning ? { morning } : {}), now: await $.clock.now(), ...(await cooReportedOf($, board)), ...(archive !== undefined ? { archive } : {}), ...(await numbersCtx($)), ...(await cardsCtx($)), archiveHeld: await archiveHeldOf($, board), archiveOpen: await archiveOpenOf($, board), askMatt: await askMattPath($), plans: id => planWaitsOf(coordLive, id), plan: cooPlanOf(board), wave: cooWaveOf(board, await $.clock.now()), effort: (await sessionEffort($)) ?? null, hasBrief, roadmap, ...(coordNow ? { coordination: coordNow } : {}), forces: id => forcesFor(coordLive, id), deadSince: deadSinceNow, liveness: livenessOf, taken: id => { const r = board.runs.find(x => x.id === id); return new Set(takenFor(coordLive, id, r ? retroItems(r) : undefined).keys()) }, relays: relaysLive(), entries: coordLive, reports: cooReportsOf(board, await $.clock.now()), delivery, decisions: cooDecisionsOf(board, true), retroPicks: cooRetroPicksOf(board), outside: cooOutsideOf(board), ...(waitlist || finished.length > 0 ? { waitlist: { ...(waitlist ?? { state: 'absent' as const, pistes: [], refused: [], boxesUnread: [] }), ...(finished.length > 0 ? { finished } : {}), retroSkill: await retroSkillPath($) }, pistesTicks } : {}), ...aside, unmarked: await cooUnmarkedText($, board), ...(cooPluginPistesOf() ? { pluginPistes: cooPluginPistesOf() } : {}) }), defaultMode, cooRule: leadRequest(cooSetting(await rolesNow($)), stepOf(null, await suspensionHere($, await hereId($))))! }, { boxes: setAside, isBoxesNow: await isBoxesNowOf($), toClose: toClose ?? [], toGlean }, board.root, isRead && toClose !== null, await $.clock.now(), holdsHead(delivery) || holdsHead(await cooDeliveryOf($, board)) || isModTurn).statement)
  await dropFinishedLines(board.root, $, finished)
  return said
}

/** Redessine pour faire avancer les durées affichées. */
const tick = async ($: any) => {
  ticks += 1
  const board = await read($, boardAtom)
  if (!board) {
    if (ticks % 5 === 0) await ensureBoard($)
    return
  }
  // Toutes les 5 s, les missions des autres discussions du projet.
  if (ticks % 5 === 0) {
    const isRead = await pull($)
    await quietly(() => watchSeat($, isRead))
    // Le fichier de coordination : le COO le relit (et en retire les entrées des missions effacées), le manager applique ce qui vise sa mission.
    // Le fichier des missions illisible : les forçages relus par le COO ne comptent plus, comme chez les managers.
    if (!isRead) coordLive = []
    // Une lecture ratée du fichier des missions pendant une pause qui pouvait reprendre : plus de reprise d'elle-même.
    if (!isRead) await quietly(() => dropStuckResume($, board))
    if (isRead && launchUnread) {
      launchUnread = false
      $.ui.invalidate('ui.render')
    }
    if (isRead) {
      const fresh: Board = (await read($, boardAtom)) ?? board
      await quietly(() => watchCoordination($, fresh, true))
      await quietly(() => watchNight($, fresh))
      await quietly(() => applyCoordination($, fresh))
      // Les demandes de rétro qui désignent cette discussion : avec ou sans mission en cours ici ; une application à la
      // fois, sans retenir la relecture (sa prise attend 1,5 s).
      if (!isApplyingRetro) {
        isApplyingRetro = true
        void quietly(() => applyRetroRequests($, fresh)).finally(() => {
          isApplyingRetro = false
        })
      }
      await quietly(() => watchRetroAsked($, fresh))
      // L'une après l'autre, jamais ensemble : les deux gardent la date du clic de la même mission.
      void quietly(async () => {
        await quietly(() => consumeAutoOn($, fresh))
        await quietly(() => resumeStuckAuto($, fresh))
        await quietly(() => tryRelaunchResume($))
        // Après la tentative : la pause que la relance laisse se dit (`watchRelaunchPause`).
        await quietly(() => watchRelaunchPause($))
      })
      await quietly(() => watchHolds($, fresh))
      await quietly(() => declareTaken($, fresh))
      await quietly(() => pruneOwnBox($, fresh))
      await quietly(() => prunePisteBox($, fresh))
      if (!fresh.delegate) await quietly(async () => prunePluginBox($, fresh.root, await hereId($)))
      await quietly(() => watchPistesMission($, fresh))
      await quietly(() => liftNamedTickets($, fresh))
    }
    await pullRelay($, (await read($, boardAtom)) ?? board)
    // Hors du retour anticipé de pullRelay (relais inchangé) : un envoi peut attendre sa session alors que le relais ne bouge plus.
    await quietly(() => noteRelaySessions($))
    await quietly(() => watchSilentWorkers($, isRead))
    await quietly(async () => watchAwaited($, (await read($, boardAtom)) ?? board))
    await quietly(() => loadArchiveConsent($))
    await quietly(() => refreshLinked($))
    await quietly(() => migrateRunAgents($))
    await quietly(() => watchAutoSends($))
    const ui = await read($, uiAtom)
    if (ui.tab === 'agents' && ui.agentsHistory !== undefined) await quietly(() => refreshHistory($))
    if (ui.tab === 'agents') await quietly(() => reconcileErased($))
  }
  const run = activeRun(board)
  // Un worker au travail fait aussi avancer les durées de l'onglet Agents.
  const hasAgentsAtWork = runningOf(await read($, registryAtom)).length > 0 || (await read($, linkedAtom)).some(l => l.state === 'working')
  if (!run) {
    // Sans mission, l'onglet Agents garde ses durées vivantes tant qu'un spécialiste travaille.
    if (hasAgentsAtWork && ticks % 5 === 0) $.ui.invalidate('ui.render')
    return
  }
  if (ticks % 300 === 0 && CODE_SKILLS.has(currentPhase(run).skill)) void checkRemote($, true)
  const live = await read($, liveAtom)
  // Durées vivantes : toutes les 5 s pendant le travail, toutes les 30 s au repos.
  const isBusy = live.mode === 'working' || hasAgentsAtWork
  if (ticks % (isBusy ? 5 : 30) === 0) $.ui.invalidate('ui.render')
}

// `/flow` n'existe qu'après le démarrage du mod ; `/flow-board:flow`, déclaré par
// `commands/flow.md`, est connu dès le premier message. Les deux reçoivent la même réponse.
const runFlow = async ($: any, e: { args: string; origin?: { kind?: string } }) => {
  const arg = e.args.trim().toLowerCase()
  const now = await $.clock.now()
  // L'accord d'archivage d'office : un geste de la personne, jamais d'un plugin (flow-board compris).
  const archive = /^archive(?:\s+(on|off))?$/.exec(arg)
  if (archive) return runArchiveConsent($, archive[1], e.origin?.kind, now)
  const board = await ensureBoard($)
  // Depuis un worktree, le fichier du dépôt principal illisible : rien n'est chargé, rien ne s'enregistre.
  if (!board) return { text: mainUnread ? 'Fichier des missions du dépôt principal illisible depuis ce worktree : rien n’est chargé ni enregistré. Réessaie dans quelques secondes.' : 'Tableau de bord indisponible.' }
  // `rename <titre>` : le titre garde sa casse, d'où la lecture de `e.args` et non de `arg`.
  const renamed = /^rename(?:\s+([\s\S]*))?$/i.exec(e.args.trim())
  if (renamed) {
    const title = (renamed[1] ?? '').trim()
    if (!title) return { text: 'Usage : /flow rename <titre>' }
    const run = activeRun(board)
    if (!run) return { text: 'Aucune mission en cours.' }
    const fx = await commit($, b => renameRun(b, run.id, title, now))
    return { text: fx ? `Mission renommée : ${clip(title.replace(/\s+/g, ' '), 70)}` : 'Aucune mission en cours.' }
  }
  if (arg === 'hide') {
    await update($, uiAtom, ui => ({ ...ui, isBandHidden: true }))
    await syncStatus($, board)
    return { text: 'Bandeau de la mission masqué (/flow show pour le réafficher).' }
  }
  if (arg === 'done') {
    const fx = await commit($, b => finishActive(b, now))
    return { text: fx ? 'Mission close.' : 'Aucune mission en cours.' }
  }
  if (arg === 'pause') {
    const run = activeRun(board)
    const fx = await commit($, b => setAsideActive(b, now))
    return { text: fx && run ? `Mission mise de côté : ${neutralInPrompt(run.title)} (Historique, « Reprendre », pour la rouvrir telle quelle).` : 'Aucune mission en cours.' }
  }
  if (arg === 'reset') {
    const run = activeRun(board)
    if (!run) return { text: 'Aucune mission en cours.' }
    // On n'efface plus : la mission abandonnée part aux archives, d'où elle peut revenir.
    // Reprise ailleurs entre-temps (la mission n'est plus tenue ici) : `archiveRun` refuse, et la réponse le dit ; une
    // écriture ratée se dit autrement.
    let isRefused = false
    const fx = await commit($, b => {
      const out = archiveRun(b, run.id, now)
      isRefused = out === null
      return out
    })
    if (isRefused) return { text: `Rien n’est archivé : « ${neutralInPrompt(run.title)} » n’est plus la mission de cette discussion (reprise ailleurs entre-temps).` }
    if (fx === null) return { text: `Rien n’est archivé : l’écriture de « ${neutralInPrompt(run.title)} » a échoué ; relance /flow reset dans un instant.` }
    return { text: `Mission archivée : ${neutralInPrompt(run.title)} (Historique, « Archivées », pour la rouvrir).` }
  }
  const tab: Tab = arg === 'history' ? 'history' : arg === 'activity' ? 'activity' : arg === 'commands' ? 'commands' : 'flow'
  await update($, uiAtom, ui => ({ ...ui, tab, isPaneDismissed: false, isBandHidden: arg === 'show' ? false : ui.isBandHidden }))
  await syncStatus($, board)
  await quietly(() => $.ui.open({ id: PANE, title: PANE_TITLE }))
  const run = activeRun(board)
  return { text: run ? summaryOf(run).replace(/^Dashboard: /, 'Mission : ') : noActiveFrench((board ?? (await read($, boardAtom)))!) }
}

// `/flow` reste utilisable tapée en entier, mais sort du menu : `/flow-board:flow`, déjà là
// avant le premier message, y suffit et le doublon disparaît.
const hideFlow = async ($: any, e: any, next: any) => ({ ...(await next(e)), isHidden: true })

// ─── Hooks ────────────────────────────────────────────────────────────────

/**
 * Le corps de l'outil flow. `fable` : le verrou du premier appel tenu par cet appel (`isClaimed`, pris aussi après
 * le chargement que fait cet appel, qui peut l'ouvrir) et, rempli ici, si sa délégation s'est écrite (`isWritten`).
 */
const flowCall = async ($: any, e: ToolCallInput, isDelegateCall: boolean, isMainLoop: boolean, fable: { isClaimed: boolean; isWritten: boolean }): Promise<{ result: string }> => {
  // Un appel que le moteur n'a pas pu lire : rien n'en est appliqué, et la réponse ne dit que cela.
  const unparsed = unparsedCallText(e as unknown as Readonly<Record<string, unknown>>)
  if (unparsed !== '') return { result: unparsed }
  const now = await $.clock.now()
  // Les clés que le schéma ne connaît pas : dites à la fin de chaque réponse (sauf l'appel illisible, rendu juste
  // au-dessus), après le reste de l'appel lu comme avant.
  const unknownTail = await unknownFieldsText($, e as unknown as Readonly<Record<string, unknown>>)
  // Un appel qui déclare une délégation vient d'un worker : il garde le fichier de son worktree.
  if (!(await ensureBoard($, typeof (e as { delegate?: unknown }).delegate === 'string'))) return { result: `${mainUnread ? MAIN_UNREAD : 'Dashboard unavailable.'}${unknownTail}` }
  // Le premier chargement du board, fait par cet appel, a pu ouvrir le verrou (une clé lue vide) : il le prend alors,
  // sans attente entre le test et la prise.
  if (!fable.isClaimed) fable.isClaimed = claimFableFirst(isDelegateCall, isMainLoop)
  // La reprise à la relance se tente au début de chaque appel (après la prise du verrou ci-dessus), avant sa réponse,
  // qui dit alors l'auto allumé.
  await quietly(() => tryRelaunchResume($))
  const fableFirst: FableFirst = e.agentId !== undefined ? 'subagent' : fable.isClaimed ? 'yes' : 'unknown'
  let text = 'Dashboard unavailable.'
  let input = e as unknown as Readonly<Record<string, unknown>>
  // Une piste marquée prise ailleurs n'entre jamais dans un découpage : l'appel qui la ferait avancer est refusé en entier
  // (tickets, groupes et fin de phase compris), le fichier de coordination relu juste avant.
  const cutBoard = (await read($, boardAtom)) as Board | null
  if (Array.isArray(input.items) && cutBoard && activeRun(cutBoard)) await quietly(() => refreshCoordSeen($, cutBoard))
  const cut = takenMoves(input, cutBoard)
  if (cut !== '') return { result: `${cut}${unknownTail}` }
  // Une étape sans titre sur une mission qui n'en a pas : refusée en entier, avant le lancement, la mise de côté ou la reprise qu'elle porterait.
  const untitled = untitledStepRefusal(cutBoard, input)
  if (untitled !== '') return { result: `${untitled}${unknownTail}` }
  // Après un rechargement, l'état retrouvé se dit tel qu'il était, avant ce que l'appel change.
  const found = isReloadToAnnounce ? reloadText((await read($, boardAtom)) ?? emptyBoard('', '')) : ''
  isReloadToAnnounce = false
  // Les consignes du COO (`coordinate`) : seulement dans sa discussion, rien d'autre de l'appel n'est lu.
  if (input.coordinate !== undefined && input.coordinate !== null && (typeof input.coordinate !== 'object' || Array.isArray(input.coordinate))) {
    return { result: `${found}${found === '' ? '' : ' '}Refused: "coordinate" must be a JSON object, {"close": [{"mission": "<mission id>"}]}, alone in its call; nothing of this call was recorded.${unknownTail}` }
  }
  // Une carte de lancement du COO (`card`) : seulement dans sa discussion, seule dans son appel.
  if (input.card !== undefined && input.card !== null) {
    const others = Object.keys(input).filter(k => k !== 'card' && k !== 'tool' && input[k] !== undefined && input[k] !== null)
    const ignored = others.length > 0 ? ` The rest of this call was not read (${others.slice(0, 8).map(k => neutralInPrompt(clip(k, 30))).join(', ')}): "card" goes alone in its call.` : ''
    return { result: `${found}${found === '' ? '' : ' '}${await cardCall($, input.card)}${ignored}${unknownTail}` }
  }
  // L'issue d'une étape de la livraison (`delivery`) : seulement chez le COO, seule dans son appel.
  if (input.delivery !== undefined && input.delivery !== null) {
    const others = Object.keys(input).filter(k => k !== 'delivery' && k !== 'tool' && input[k] !== undefined && input[k] !== null)
    const ignored = others.length > 0 ? ` The rest of this call was not read (${others.slice(0, 8).map(k => neutralInPrompt(clip(k, 30))).join(', ')}): "delivery" goes alone in its call.` : ''
    return { result: `${found}${found === '' ? '' : ' '}${await deliveryCall($, input.delivery)}${ignored}${unknownTail}` }
  }
  // La liste d'attente des rétros (`pistes`) : seule dans son appel.
  if (input.pistes !== undefined && input.pistes !== null) {
    const others = Object.keys(input).filter(k => k !== 'pistes' && k !== 'tool' && input[k] !== undefined && input[k] !== null)
    const ignored = others.length > 0 ? ` The rest of this call was not read (${others.slice(0, 8).map(k => neutralInPrompt(clip(k, 30))).join(', ')}): "pistes" goes alone in its call.` : ''
    return { result: `${found}${found === '' ? '' : ' '}${await pistesCall($, input.pistes, e.agentId !== undefined)}${ignored}${unknownTail}` }
  }
  if (input.coordinate !== null && typeof input.coordinate === 'object' && !Array.isArray(input.coordinate)) {
    const others = Object.keys(input).filter(k => k !== 'coordinate' && k !== 'tool' && input[k] !== undefined && input[k] !== null)
    const ignored = others.length > 0 ? ` The rest of this call was not read (${others.slice(0, 8).map(k => neutralInPrompt(clip(k, 30))).join(', ')}): "coordinate" goes alone in its call.` : ''
    return { result: `${found}${found === '' ? '' : ' '}${await coordinateCall($, input.coordinate, e.agentId !== undefined)}${ignored}${unknownTail}` }
  }

  // Un compte rendu donné par son chemin (`reportPath`), dans le fil principal d'un worker (ou celui du manager, pour le
  // rapport de la mission pendant le compte rendu) : lu une fois, il suit ensuite le chemin de `report` (fichier du
  // relais, extrait, avis au manager ; `keepMissionReport` pour le rapport de la mission). Refusé, ou envoyé avec `report`
  // (partout : worker, spécialiste, manager), rien du compte rendu ne part.
  let reportPathText = ''
  // Le rapport de la mission refusé dans cet appel (chemin refusé, envoyé avec `report`) : `{"step": "validate"}` n'y avance pas.
  let isMissionReportRefused = false
  // Le dépôt du compte rendu d'un groupe par le manager (`reportPath` avec `group`), lu et gardé avant l'écriture du board ;
  // un seul à la fois dans ce processus (deux appels parallèles écriraient le même fichier).
  let deposit: Deposit | undefined
  let isDepositWritten = false
  let depositToken: { at: number } | null = null
  if (input.reportPath !== undefined && input.reportPath !== null) {
    const isWorker = Boolean(cutBoard?.delegate) || typeof input.delegate === 'string'
    const { reportPath: _path, ...rest } = input
    if (input.report !== undefined && input.report !== null) {
      const { report: _report, ...others } = rest
      input = others
      reportPathText = ' · "report" and "reportPath" came together: neither was read, nothing of your report was relayed; send one of them.'
      isMissionReportRefused = true
    } else if (!isWorker && e.agentId === undefined && input.group !== undefined && input.group !== null) {
      const { group: _group, ...others } = rest
      input = others
      // L'âge du verrou se juge à l'horloge relue maintenant ; seul l'appel qui l'a pris le rend (son jeton).
      const lockAt = await $.clock.now()
      if (depositBusy !== null && lockAt - depositBusy.at < DEPOSIT_BUSY_MS) reportPathText = ' · "reportPath" with "group" refused: another deposit is being recorded in this discussion; nothing was deposited: send it again once it answered.'
      else {
        depositToken = { at: lockAt }
        depositBusy = depositToken
        const outcome = await depositCall($, _path, _group, now)
        deposit = outcome.deposit
        reportPathText = outcome.text
      }
    } else if (!isWorker && e.agentId === undefined && isAtReportHere(cutBoard)) {
      // Le rapport de la mission, déjà écrit dans un fichier du dossier temporaire du manager : lu une fois, il suit le
      // chemin de `report` (`keepMissionReport`) ; refusé, rien n'est gardé. Limite : la phase se lit sur la mission d'avant
      // l'appel ; un appel qui ouvre lui-même le compte rendu n'y lit pas son chemin (le refus hors de la phase le dit).
      const outcome = await readManagerReportPath($, _path)
      input = 'text' in outcome ? { ...rest, report: outcome.text } : rest
      // Sans racine admise ici, un autre chemin serait refusé de même : seul `report` reste à proposer.
      if ('why' in outcome) {
        reportPathText = ` · "reportPath" refused: ${neutralInPrompt(outcome.why)}; nothing of your report was kept: send it again, ${outcome.isRootless ? 'by "report" (no path can be read here for the report of the mission)' : 'by "report" or by "reportPath" (a .md or .txt file under your temporary folder, CLAUDE_JOB_DIR)'}.`
        isMissionReportRefused = true
      }
    } else if (!isWorker || e.agentId !== undefined) {
      // Hors du fil principal d'un worker, le chemin n'est jamais lu ; le reste de l'appel suit son cours.
      input = rest
      reportPathText = ` · "reportPath" not read: ${!isWorker ? 'only the worker of a group gives its final report by a path (here, a path is read only with "group": the report of a worker that lacks the flow tool, deposited for its group); your own report goes by "report" (by a path too, but only once the mission is at « Compte rendu »)' : 'a subagent does not send the final report: the worker does'}.`
    } else {
      const outcome = await readReportPath($, input.reportPath)
      if ('text' in outcome) input = { ...rest, report: outcome.text }
      else {
        input = rest
        reportPathText = ` · "reportPath" refused: ${neutralInPrompt(outcome.why)}; nothing of your report was relayed: send it again, by "report" or by "reportPath" (a .md or .txt file under your worktree or your temporary folder, CLAUDE_JOB_DIR).`
      }
    }
  }
  // Le rapport de la mission que `keepMissionReport` refusera (trop long : signes ou lignes) l'est d'avance ici : refusé,
  // `{"step": "validate"}` n'avance pas, sans quoi l'auto s'arrêterait sur « rapport prêt » sans rapport gardé.
  if (!(Boolean(cutBoard?.delegate) || typeof input.delegate === 'string') && e.agentId === undefined && typeof input.report === 'string') {
    const text = input.report.trim()
    if (text.length > MISSION_REPORT_MAX || reportTooLongText(text) !== null) isMissionReportRefused = true
  }
  if (isMissionReportRefused && input.step === 'validate') {
    const { step: _refusedStep, ...withoutStep } = input
    input = withoutStep
    reportPathText += ' · "step": "validate" not applied: the report was not kept; give it again, then the step.'
  }

  // Avant une reprise, l'état d'ici rattrape ce que l'autre discussion a enregistré ; de même avant une question
  // posée ou mise à jour (`waiting` sans `answered`), hors d'un worker (qui n'en enregistre pas) : une réponse donnée
  // ailleurs (sa trace) fait refuser le renvoi de son id ici, au lieu de rouvrir la question. Le fichier ne se relit
  // pas : les questions posées ne s'enregistrent pas (une réponse donnée ailleurs n'y serait pas vue), les retraits si.
  const asked: unknown[] = Array.isArray(input.waiting) ? input.waiting : input.waiting === undefined || input.waiting === null ? [] : [input.waiting]
  const isAnswer = (w: unknown) => w !== null && typeof w === 'object' && !Array.isArray(w) && (w as Record<string, unknown>).answered === true
  const isAsking = asked.some(w => !isAnswer(w))
  const isResuming = typeof input.resume === 'string' && input.resume.trim() !== ''
  const isWorkerCall = Boolean(cutBoard?.delegate) || typeof input.delegate === 'string'
  const isPulled = isResuming || (isAsking && !isWorkerCall) ? await pull($) : true
  let waitingUnreadText = ''
  if (isAsking && !isWorkerCall && !isPulled) {
    const answers = asked.filter(isAnswer)
    const { waiting: _waiting, ...others } = input
    input = answers.length > 0 ? { ...others, waiting: answers } : others
    waitingUnreadText = ' · waiting refused: the missions file could not be re-read to check the answers given in other discussions; nothing recorded for the questions asked: send them again'
  }
  const delegateTitle = typeof input.delegate === 'string' ? await mainRepoTitle($, input.delegate.trim()) : undefined
  // Le relais de la mission reprise ou actif : un groupe rendu y trouve les revues relayées par sa
  // session, et la réponse y cite les comptes rendus finals déposés (un SendMessage peut se perdre).
  // Un worker relit d'abord la référence du manager : elle change à son redémarrage.
  let moved: string | undefined
  await quietly(async () => {
    moved = await followMainRef($)
  })
  const board0: Board | null = await read($, boardAtom)
  // Un worker relit à chaque appel la mission de son manager, ici ou dans le dépôt principal, sans rien écrire : ce que
  // la réponse dit de sa référence (`managerReachOf`), avec le signal de vie de son titulaire (`ownerVerdictOf`). Une
  // lecture qui lève : rien de relu, la réponse le traite ainsi.
  // La mission que l'appel déclare passe avant une délégation déjà gardée : la réponse décrit celle de l'appel.
  const reachRunId = (typeof input.delegate === 'string' ? input.delegate.trim() : '') || (board0?.delegate?.run ?? '')
  let managerReach: ManagerReach | undefined
  // La même mission relue dit aussi si le worker travaille pour une mission en auto (`experienceChoiceNotice`).
  let isReachAuto = false
  let isReachOn = false
  if (board0 && reachRunId !== '') {
    await quietly(async () => {
      const run = await reachRunOf($, board0, reachRunId)
      isReachAuto = run !== undefined && isAutoMission(run)
      isReachOn = run !== undefined && isAutoOn(run)
      managerReach = managerReachOf(run, await ownerVerdictOf($, claudeHome($), run, now))
    })
  }
  // Un worker : ses choix « Réglage : » refusés tombent avant le relais (cases relues à cet appel, auto de sa mission).
  let settingText = ''
  if ((board0?.delegate || typeof input.delegate === 'string') && hasSettingChoice(input)) ({ input, text: settingText } = withoutRefusedSettings(input, await autonomyCasesNow($), isReachOn, true))
  const relayRun = board0?.delegate ? '' : typeof input.resume === 'string' && input.resume.trim() !== '' ? input.resume.trim() : (activeRun(board0)?.id ?? '')
  const relayGaps = { count: 0 }
  const relay = relayRun !== '' ? await readRelay($, relayRun, relayGaps) : undefined
  // `{"step": "facts"}` pendant le compte rendu (redemandé après une compaction) : ce que les faits lisent hors de l'appel.
  const factsRun = !board0?.delegate && input.step === 'facts' ? activeRun(board0) : undefined
  const facts = factsRun && currentPhase(factsRun).skill === 'compte-rendu' ? { failedAgents: await failedOfRun($, factsRun), decidedFile: await writeDecidedFile($, board0), relay: factsRelayOf(relay, relayGaps.count, factsRun.id), roles: await rolesNow($) } : null
  // Le signal de vie des workers dont la réponse donne l'adresse gardée (`workerRefsText`) ; une lecture qui lève : rien de prouvé.
  let workerVerdicts: ReadonlyMap<string, Liveness> | undefined
  if (relay) await quietly(async () => { workerVerdicts = await workerRefVerdicts($, claudeHome($), workerRefSessions(board0?.runs, relay), now) })
  // La procédure de fermeture d'un groupe clos dépend du dépôt : sans git, l'arrêt seul.
  const isRepo = await measureRepo($)
  // Une mission lancée par le COO. La discussion qui porte déjà le titre de la carte compte comme nommée : la marque
  // se pose d'après l'enregistrement relu, avant que le titre de l'appel décide du nom, que le lancement se consomme
  // ou non (refus, nouvel essai). Puis le lancement se consomme avant l'écriture, seulement quand une mission est déjà
  // ouverte ici et que l'appel ne change pas de mission active : sans mission, ou avec `open` ou `resume` dans le même
  // appel, après l'écriture, comme avant (la carte va à la mission ouverte ou reprise).
  const hasLaunch = input.launch !== undefined && input.launch !== null && e.agentId === undefined
  const namedSession = board0 && !board0.delegate ? (board0.session ?? '') : ''
  if (hasLaunch) await markFromLaunch($, input.launch, namedSession)
  const isMissionChange = (input.open !== undefined && input.open !== null && input.open !== false) || (typeof input.resume === 'string' && input.resume.trim() !== '')
  const isLaunchFirst = hasLaunch && board0 !== null && !board0.delegate && activeRun(board0) !== null && !isMissionChange
  const launchFirstText = isLaunchFirst ? await consumeLaunch($, input.launch) : ''
  // La marque relue ensuite : présente, illisible ou hors forme, la discussion garde son nom. Seulement pour un appel
  // qui peut nommer (une ouverture, ou un titre pour une mission encore sans titre) : les autres ne lisent rien de plus.
  const isOpening = input.open !== undefined && input.open !== null && input.open !== false
  // La mission que le titre vise : celle que l'appel reprend, sinon l'active.
  const resumeId = typeof input.resume === 'string' ? input.resume.trim() : ''
  const titledRun = resumeId !== '' ? board0?.runs.find(r => r.id === resumeId) : activeRun(board0)
  const canName = isOpening || (input.title !== undefined && input.title !== null && titledRun?.isTitled !== true)
  const isNamed = !canName || namedSession === '' ? true : !(await isUnnamed($, namedSession))

  // La table des numéros courts, relue en lecture seule tant que la mission que cet appel porte (la reprise, ou l'active)
  // n'a pas noté le sien : `noteShortNumber` le note dans la même écriture. Une lecture ratée ne note rien. La table donne
  // un numéro : le fichier des missions se relit avant de le noter, car une autre discussion a pu reprendre la mission
  // depuis la dernière relecture, et la fusion garderait la note d'une copie dépassée ; pas relu, rien ne se note.
  const isNumberDue = isMainLoop && !isWorkerCall && titledRun !== undefined && titledRun !== null && shortNumberOf(titledRun) === undefined
  const table = isNumberDue && board0 ? await readNumbers($, board0.root) : undefined
  const numbers = table && titledRun && numberToNote(table, titledRun.id) !== undefined && (await pullOk($)) ? table : undefined

  // À la reprise, un compte rendu déjà cité en entier par cette discussion (jeu vidé à la fin de chaque discussion,
  // `session.end`) ne l'est plus : la ligne courte donne le
  // chemin de son fichier de relais (une des causes possibles de recopies répétées). Ses blocs de fermeture,
  // eux, s'oublient avant la réponse de la reprise (refusée, ils reviennent entiers une fois : le cas prudent).
  if (relayRun !== '' && typeof input.resume === 'string' && input.resume.trim() !== '') forgetClosings(input.resume.trim())
  // Comment l'écriture a fini : écrite, rien à écrire (l'appel ne change rien, ou il est refusé), l'état parti, ou
  // l'état qui bougeait encore au cinquième essai.
  let fate: 'written' | 'same' | 'gone' | 'conflict' = 'conflict'
  // Les blocs « Close now » que porte la réponse rendue (celle du dernier essai), notés après la boucle.
  let closingShown: ReadonlyMap<string, string> | undefined
  for (let attempt = 0; attempt < 5; attempt++) {
    const { value, version } = await $.state.get(BOARD_REF)
    if (!value) {
      fate = 'gone'
      break
    }
    // Le réglage « revue de sécurité », relu à chaque essai d'écriture : la marque d'un avis et la fermeture
    // « désactivée » ne se posent que sur ce qu'il dit à l'instant de l'écriture.
    const security = await securityReviewNow($)
    // Les cases d'autonomie, relues à chaque essai : un choix « Réglage : » ne se garde que sur ce qu'elles disent à l'instant.
    const autonomy = hasSettingChoice(input) ? await autonomyCasesNow($) : null
    // La marque du dépôt posée avant le reste de l'appel : la fermeture que la réponse décrit la compte déjà.
    const deposited = deposit ? withDeposit(value, deposit, now) : null
    const base = deposited ?? value
    const reported = applyReport(base, input, now, { hasPullRequests: (await read($, syncAtom)).isGitHub !== false, isVersionSet: (await read($, syncAtom)).isVersionSet, nothingToCut: pistesCut.nothingToCut, delegateTitle, fableFirst, relay, seenReports, seenClosings, isRepo, security, autonomy, isNamed, isRelayWhole: relayGaps.count === 0, managerReach, workerVerdicts, holds: { list: b => holdsHere(b), isPlanUnread: isPlanUnreadHere(deposited ?? value), isWoken: e.agentId === undefined && !value.delegate && dayWakeHeard.is, isLifted: dayWakeHeard.isLifted }, relayDir: relayDirOpt($).relayDir ?? null, facts })
    // Un appel refusé rend le tableau tel quel, et sa réponse dit que rien n'est enregistré : il ne note rien. La note
    // porte l'heure de cet essai, lue après le tableau, jamais celle du début de l'appel : elle départage
    // deux numéros à la fusion de deux copies de la mission (`keepShortNumber`).
    const notedAt = numbers !== undefined ? await $.clock.now() : now
    const out = reported.board === base ? reported : { ...reported, board: noteShortNumber(reported.board, numbers, notedAt) }
    text = out.text
    closingShown = out.closingShown
    const shown = activeRun(out.board)
    if (shown && !out.board.delegate && relay !== null && typeof relay === 'object' && (relay as Relay).run === shown.id) for (const key of relayedReportKeys(shown, relay as Relay)) seenReports.add(key)
    if (out.board === value) {
      fate = 'same'
      break
    }
    const written = await $.state.set(BOARD_REF, out.board, { ifVersion: version })
    if (written.isSet) {
      fate = 'written'
      isDepositWritten = deposited !== null
      // La délégation de cet appel écrite dans l'état : le verrou du premier appel se ferme tout de suite, avant
      // toute attente, pour qu'aucun appel parallèle ne le trouve encore ouvert.
      if (isDelegateCall && out.board.delegate) {
        fable.isWritten = true
        closeFableFirst()
      }
      // Le nom refusé au moment de l'écrire (une marque posée entre-temps, une lecture ratée) : la réponse ne demande
      // pas à Claude de renommer la discussion, elle dit qu'elle garde son nom ; posé sans son numéro, elle dit le titre seul.
      const issue = await afterChange($, out.fx, out.board)
      if (issue !== undefined) text = settledNameText(text, out.fx, issue)
      // Le numéro que cet appel vient de noter se met devant le titre de la discussion, une fois : décidé ici, le premier
      // nommage du même appel posé (sa marque est lue), jamais sur un essai d'écriture en conflit.
      const numbered = out.board === reported.board ? null : activeRun(out.board)
      if (numbered) await awaitNumber($, out.board, numbered, await freshHereId($), await $.clock.now())
      // Une question retirée par Claude ici : sa trace est gardée ici.
      await quietly(() => recordOwnTraces($, value, out.board))
      await afterAuto($, value, out.board)
      await quietly(() => wakeWaiting($, value, out.board))
      // Une fermeture notée après la validation du compte rendu : la consigne de sa seule branche part à la fin du tour
      // (rien sans "closed" ; l'outil ne peut pas envoyer de message pendant son appel).
      if (input.closed !== undefined) await quietly(() => noteLateCleanup(value, out.board, now))
      break
    }
  }

  // Seul le fil principal de la discussion note les blocs donnés, ceux de la réponse qu'il reçoit (jamais un spécialiste,
  // qui ne les lui transmet pas) : le suivant, sans changement, se réduit à une ligne.
  if (e.agentId === undefined) for (const [key, mark] of closingShown ?? []) seenClosings.set(key, mark)
  if (deposit) reportPathText = await depositOutcome($, deposit, isDepositWritten)
  if (depositToken !== null && depositBusy === depositToken) depositBusy = null
  // Un appel `delegate` dont rien ne s'est écrit (l'état a bougé à chaque essai, ou n'est plus là) et sans délégation
  // en mémoire : sa réponse ne dit ni une délégation ni une marque, qui ne sont pas enregistrées. Avec une délégation
  // en mémoire, sa réponse reste (ce qui est parti au relais n'est pas à renvoyer) ; l'outil dit la marque non posée.
  if (isDelegateCall && (fate === 'gone' || fate === 'conflict') && !(await read($, boardAtom))?.delegate) {
    text = `Nothing of this "delegate" call was recorded (the dashboard state ${fate === 'gone' ? 'is gone' : 'kept changing'}): send it again.`
  }
  // Ce qu'un manager met de côté (`setAside`) : dans sa boîte, une fois la reprise ou l'ouverture de l'appel faite
  // (la déclaration prend la mission active d'après l'appel) ; la réponse le dit à la fin.
  const asideText = input.setAside !== undefined && input.setAside !== null ? await setAsideCall($, input.setAside, typeof input.delegate === 'string') : ''
  // Une mission lancée par le COO : son lancement, consommé une fois, la rattache à sa carte.
  const launchText = !hasLaunch ? '' : isLaunchFirst ? launchFirstText : await consumeLaunch($, input.launch)
  const resumed = typeof input.resume === 'string' ? input.resume.trim() : ''
  // Ce que la réponse dit de la référence du moment envoyée avec `resume` (vide sans `main`).
  let mainRefText = ''
  // Seulement une reprise faite, ici : un id mal recopié ou ignoré (avec "open") n'écrit rien.
  const after: Board | null = await read($, boardAtom)
  // Une reprise sans référence (la mission reprise ici) : la référence se redemande au tour suivant.
  // Jamais d'un spécialiste ni d'un worker : seule la discussion qui porte la mission, la reprise faite ici.
  const isResumedHere = resumed !== '' && e.agentId === undefined && !after?.delegate && activeRun(after)?.id === resumed
  if (isResumedHere && (typeof input.main !== 'string' || input.main.trim() === '')) {
    mainRefWritten.delete(resumed)
    mainRefFailures.delete(resumed)
    mainRefKnown.delete(resumed)
  }
  if (isResumedHere && typeof input.main === 'string' && input.main.trim() !== '') {
    const ref = parseMainRef({ run: resumed, main: input.main, at: now }, resumed)
    let outcome: MainRefOutcome | 'thrown' = 'thrown'
    if (ref) {
      try {
        outcome = await writeMainRef($, ref)
      } catch {
        // Une lecture du moteur qui lève : rien d'écrit, la réponse le dit.
      }
      // Écrite, une plus récente en place, ou un refus : la demande s'arrête. Une tentative ratée la laisse, jusqu'à
      // trois : au-delà, chaque tour la referait, et chaque reprise recite les comptes rendus.
      const failures = outcome === 'written' || outcome === 'older' || outcome === 'refused' ? 0 : (mainRefFailures.get(resumed) ?? 0) + 1
      mainRefFailures.set(resumed, failures)
      if (failures === 0 || failures >= MAIN_REF_TRIES) mainRefWritten.add(resumed)
      // La référence que la demande de lancement donne : seulement celle que ce processus vient d'écrire.
      const known = outcome === 'written' ? refOf(ref.main) : null
      if (known) mainRefKnown.set(resumed, known)
      else mainRefKnown.delete(resumed)
    }
    mainRefText = !ref
      ? ` Your reference was not written: "main" must end with your [ref] as ListAgents shows it (4 to 12 lowercase letters or digits between brackets), not ${asciiJson(clip(input.main, 40))}.`
      : outcome === 'written'
        ? ' Your reference of the moment is written next to the relay: each worker follows it at its next call.'
        : outcome === 'older'
          ? ' Your reference was not written: a newer one is already next to the relay.'
          : outcome === 'refused'
            ? ' Your reference was not written: this discussion does not carry this mission.'
            : outcome === 'unread'
              ? ' Your reference was not written: the missions file could not be re-read just before; send it again later.'
              : ' Your reference could not be written next to the relay (file and storage out of reach): your workers keep the one of their brief; send it again later.'
  }
  // Ce que le relais garde se dit une fois les écritures faites : la phrase que le modèle a écrite
  // d'avance (`relayedSentence(input)`) est remplacée par celle des pertes, ou ajoutée si elle manque.
  // Un compte de bogues hors forme : la phrase dit sa raison à lui, d'après l'appel, et remplace celle
  // qu'une perte d'ici lui aurait donnée (une déclaration ratée) ; dans une revue refusée en entier pour
  // ses autres comptes (`refusedRelayText`), seul le refus de la revue se dit.
  const lost: RelayLoss[] = []
  // Une revue déjà reçue, laissée de côté : la réponse le dit à la place de « relayée ».
  let isReviewRepeated = false
  const notes = new Set<string>()
  let startText = ''
  // Un ticket clos au-delà du seuil de compaction d'un worker : la réponse le dit à la fin.
  let closureText = ''
  if ((await read($, boardAtom))?.delegate) {
    if (typeof input.delegate === 'string') {
      // Le worker vient de se déclarer : son entrée de relais dit quel groupe elle fait.
      const started = await relaySignal($, { kind: 'start', ...(typeof input.group === 'string' && input.group.trim() !== '' ? { group: input.group.trim() } : {}) })
      if (started.isKept && started.note) notes.add(started.note)
      if (!started.isKept)
        startText = ` · NOT kept in the relay: the declaration of this session (${started.why}); without it, what it relays next is not tied to its group: call again with "delegate", "group" and "main", and send your final report by SendMessage too.`
    }
    // Ses `set`, ses choix faits sans la personne, ses comptes, son compte rendu et sa note partent au
    // relais, pas sur la mission, qu'ils arrivent seuls ou avec "delegate" (la session du groupe C le
    // renvoyait à chaque appel, et tout le reste se perdait). Ce que le relais ne garde pas se dit.
    const send = async (parts: RelayPart[], event: RelayEvent): Promise<RelayOutcome> => {
      const outcome = await relaySignal($, event)
      if (outcome.isRepeated) isReviewRepeated = true
      if (outcome.isKept && outcome.note) notes.add(outcome.note)
      if (!outcome.isKept) for (const part of parts) if (!(outcome.isRepeated && part === 'review')) lost.push({ part, why: outcome.why, ...(outcome.isFinal ? { isFinal: true as const } : {}) })
      return outcome
    }
    const changes = reportedChanges(input)
    if (changes.length > 0) {
      const kept = await send(['set'], { kind: 'tickets', changes })
      if (kept.isKept && e.agentId === undefined) closureText = await workerClosureNotice($, kept.closed ?? [])
    }
    const decided = reportedDecisions(input)
    const isDecidedKept = decided.length > 0 && (await send(['decided'], { kind: 'decided', items: decided })).isKept
    const withdrawn = reportedWithdrawals(input)
    const isWithdrawnKept = withdrawn.length > 0 && (await send(['withdrawn'], { kind: 'withdrawn', items: withdrawn })).isKept
    // Les choix gardés par le relais, remplaçants (`replacedBy`) compris : le rappel des choix d'expérience les lit.
    const replacing = isWithdrawnKept ? withdrawn.flatMap(w => (w.replacedBy ? [{ what: w.replacedBy }] : [])) : []
    if (isReachAuto) text += experienceChoiceNotice([...(isDecidedKept ? decided : []), ...replacing].filter(d => !isExperienceSetting(d.what)), true)
    const counts = reportedCounts(input)
    if (counts.review && !counts.security) await send(['review'], counts)
    else if (counts.security && !counts.review) await send(['security'], counts)
    else if (counts.review && counts.security) {
      // Une revue refusée pour ses comptes (`relayRefusal`, bogues compris) n'emporte pas la revue de sécurité : elle part seule ;
      // de même, un avis refusé pour un compte de sécurité gardé illisible n'emporte pas la revue.
      const outcome = await relaySignal($, counts)
      if (outcome.isRepeated) isReviewRepeated = true
      if (outcome.isKept && outcome.note) notes.add(outcome.note)
      // La revue déjà reçue est laissée de côté : seul l'avis de sécurité a pu se perdre.
      if (!outcome.isKept && outcome.isRepeated) lost.push({ part: 'security', why: outcome.why, ...(outcome.isFinal ? { isFinal: true as const } : {}) })
      else if (!outcome.isKept && outcome.isReview) {
        lost.push({ part: 'review', why: outcome.why, isFinal: true })
        await send(['security'], { kind: 'counts', security: counts.security })
      } else if (!outcome.isKept && outcome.isSecurity) {
        lost.push({ part: 'security', why: outcome.why, isFinal: true })
        await send(['review'], { kind: 'counts', review: counts.review })
      } else if (!outcome.isKept) for (const part of ['review', 'security'] as const) lost.push({ part, why: outcome.why, ...(outcome.isFinal ? { isFinal: true as const } : {}) })
    }
    // Un avis « conseillée » d'un worker, la revue de sécurité désactivée pour le projet : son mod relit le
    // même réglage que le manager (la racine du dépôt principal) et le lui dit, avant qu'il lance un relecteur.
    // Seulement un avis gardé au relais, sans comptes d'une revue déjà faite.
    const isAdviceKept = counts.security?.advised === true && counts.security.findings === undefined && !lost.some(l => l.part === 'security')
    if (isAdviceKept && (await securityReviewNow($)) === 'off') text = `${text} · ${SECURITY_OFF_REPLY.replace('<unit>', 'le groupe')}`
    const report = reportedReport(input)
    if (report !== '') {
      const runId = (await read($, boardAtom))?.delegate?.run ?? ''
      // Le fichier garde le texte tel qu'envoyé, sauts de ligne compris (le relais le met sur une ligne).
      const reporter = await sessionId($)
      const isWhole = runId !== '' && (await writeReportFile($, runId, reporter, String(input.report).trim()))
      const sent = await send(['report'], { kind: 'report', text: report, ...(isWhole ? { isWhole } : {}) })
      // Le chemin que le mod vient d'écrire, à citer dans le message final (piste relai1) ; au worker seul, pas à un spécialiste.
      if (e.agentId === undefined) text = `${text}${reportKeptText(isWhole ? reportPath($, runId, reporter) : null, isWhole, sent.isKept, String(input.report).trim().length)}`
    }
    if (typeof input.note === 'string' && input.note.trim() !== '') await send(['note'], { kind: 'note', text: input.note.trim() })
  } else if (typeof input.delegate === 'string') {
    // La déclaration n'a pas pu s'enregistrer (l'état du tableau de bord ne s'est pas écrit) : rien n'est parti.
    for (const part of relayedPartsOf(input)) lost.push({ part, why: 'this session could not record its "delegate" declaration, so nothing was sent' })
  } else if (e.agentId === undefined && input.report !== undefined) {
    // Le rapport du compte rendu, donné par la discussion qui porte la mission : gardé pour le COO.
    const kept = await keepMissionReport($, input)
    if (kept !== '') text = `${text} · ${kept}`
  }
  const sentence = relayedSentence(input)
  if ((lost.length > 0 || isReviewRepeated) && sentence !== '') {
    const told = relayedSentence(input, lost, isReviewRepeated)
    text = text.includes(sentence) ? text.replace(sentence, told) : `${text} · ${told}`
  }
  // Le refus d'un choix de réglage se dit dans toutes les branches, déclaration du worker gardée ou non.
  text += settingText + startText + reportPathText + waitingUnreadText
  // Coupé ou en pause depuis une consigne qui portait le bloc du mode auto : la réponse le dit une fois.
  // Seulement à Claude, le fil principal : l'appel d'un spécialiste ne prévient pas Claude, ni ne consomme l'avis.
  const shown: Board | null = await read($, boardAtom)
  const shownRun = shown?.delegate || !isMainLoop ? null : activeRun(shown)
  const isShownAuto = shownRun !== null && (await isAutoHere($, shown))
  // L'avis suit l'état : éteint, la pause qui reprend d'elle-même, ou une autre pause ; une pause dite « reprend
  // d'elle-même » qui change ensuite sans reprendre (une coupure, la trace perdue) est redite une fois.
  if (shownRun && shown && !isShownAuto && (autoNoted.has(shownRun.id) || resumingSaid.has(shownRun.id))) {
    const notice = await autoNotOnNotice($, shown, shownRun)
    if (autoNoted.has(shownRun.id) || !notice.isResuming) {
      autoNoted.delete(shownRun.id)
      resumingSaid.delete(shownRun.id)
      if (notice.isResuming) resumingSaid.add(shownRun.id)
      text += notice.text
    }
  }
  if (shownRun && isShownAuto) resumingSaid.delete(shownRun.id)
  // Allumé en cours de phase, Claude pas encore prévenu : la réponse lui donne la consigne, une fois ; après la
  // reprise d'elle-même d'une pause dont il avait reçu le bloc, un rappel court (`canRemind`).
  const shownAt = shownRun ? await confirmedAtFor($, shownRun, await hereId($)) : null
  if (shownRun && isShownAuto && !(await isBriefed($, shownRun)) && briefingAt.get(shownRun.id) !== shownAt) {
    const isReminder = await canRemind($, shownRun)
    // L'avis d'abord : un texte qui ne se construit pas (un titre relu qui n'est pas un texte) ne laisse pas Claude compté prévenu.
    const cases = await autonomyCasesNow($)
    const notice = isReminder ? autoAgainNotice() : autoOnNotice(shownRun, cases, await rolesNow($))
    await noteBriefed($, shownRun, undefined, !isReminder)
    if (!isReminder) markAutonomySaid(shownRun.id, cases)
    text += notice
  }
  // Les cases d'autonomie changées depuis le dernier état dit : au manager d'une mission en auto, au worker d'une telle mission.
  if (shownRun && isShownAuto) text += autonomyChangeNotice(shownRun.id, await autonomyCasesNow($))
  else if (isMainLoop && isReachOn && (board0?.delegate || isDelegateCall)) text += autonomyChangeNotice(reachRunId, await autonomyCasesNow($))
  for (const note of notes) text += ` · Relayed, but ${note}: send your final report by SendMessage too.`
  if (moved !== undefined) text = `${moved} ${text}`
  await keepDelegate($)
  if (found !== '') text = `${found} ${text}`
  if (asideText !== '') text = `${text} · ${asideText}`
  if (launchText !== '') text = `${text} · ${launchText}`
  if (mainRefText !== '') text = `${text}${mainRefText}`
  if (closureText !== '') text = `${text} · ${closureText}`
  // Au fil principal du manager seulement : un spécialiste ne consomme jamais ces avertissements.
  if (e.agentId === undefined && !(await read($, boardAtom))?.delegate) text += takePistesWarnings() + takeDayWakeNotes()
  // Le réveil reçu, dit par cette réponse : oublié (l'appel suivant ne le répète pas).
  if (e.agentId === undefined && (text.includes(DAY_WOKEN_TEXT) || text.includes(DAY_LIFTED_TEXT))) dayWakeHeard.is = false
  // L'étape « attente » d'une rétro qui commence : la liste d'attente relue, au fil principal seulement.
  if (shownRun && shown && input.step === 'attente' && currentPhase(shownRun).steps.find(s => s.status === 'active')?.id === 'attente') text += await attenteText($, shown, shownRun)
  // Un groupe lancé hors de la demande : dit une fois par session lancée, à Claude seulement (fil principal du manager).
  if (shownRun) text += await offRequestNotice($, shownRun)
  // `model` hors d'un appel `delegate` : connu du schéma, il n'est pas lu, et la réponse le dit.
  if (input.model !== undefined && input.model !== null && !isDelegateCall) text += ' · "model" ignored: it is read only with "delegate" (the Fable mark of a worker\'s first call).'
  if (e.agentId === undefined && input.externals !== undefined) await quietly(async () => (text += await namedTicketsText($, input.externals)))

  return { result: text + unknownTail }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // Une fin de la discussion arrêtée en route (une écriture qui lève) ne retient plus la pause de la relance en file.
    isRelaunchEnding = false
    // Le titre relevé par les hooks se relève de nouveau dans cette discussion : remis à zéro avant toute attente, pour
    // ne pas effacer celui qu'un SessionStart classique arrivé pendant ce démarrage a déjà porté.
    hookTitle = undefined
    // Un enregistrement refusé ne doit pas empêcher la minuterie (durées, relecture du stockage).
    await quietly(() => $.tool.register({ name: 'flow', description: TOOL_DESCRIPTION, inputSchema: TOOL_SCHEMA }))
    await quietly(() => loadArchiveConsent($))
    // Les chemins des références et du script de fermeture, cités dès la première réponse de l'outil.
    noteReferences($)
    // Le texte du script de lancement, lu une fois par chargement : l'approbation de sa commande le recompare.
    await quietly(() => noteLaunchScript($))
    await quietly(() => $.command.register({
      name: 'flow',
      description: 'Tableau de bord du workflow mattpocock : /flow [activity | history | commands | hide | show | pause | done | reset | rename <titre> | archive on|off]',
      argumentHint: '[activity|history|commands|hide|show|pause|done|reset|rename <titre>|archive on|off]',
    }))
    try {
      const map: Record<string, string> = {}
      for (const command of await $.command.list()) {
        const id = skillIdOf(command.name)
        if (id && command.name.startsWith(`${PLUGIN}:`)) map[id] = command.name
      }
      await update($, commandsAtom, () => map)
    } catch {
      // Liste indisponible : les boutons retombent sur `mattpocock-skills:<skill>`.
    }
    // Un board déjà là au démarrage, hors d'un /clear : le mod a été rechargé (/reload-plugins), son état est intact.
    isReloadToAnnounce = !isAfterClear && (await read($, boardAtom)) !== null
    // Un rechargement : le verrou repart de zéro alors que la session a pu déjà faire son premier appel `delegate`
    // (sans que sa clé s'écrive) ; dans le doute, plus aucun appel n'est le premier, et la session garde le modèle de son lancement.
    if (isReloadToAnnounce) closeFableFirst()
    // Démarrage ou rechargement : la référence « [ref] » de la discussion a pu changer ; chaque mission portée
    // ici avec des groupes confiés la redemande à Claude (`mainRefAsk`).
    mainRefWritten.clear()
    mainRefFailures.clear()
    mainRefKnown.clear()
    // De même la référence d'un worker, que le mod lit dans un ListAgents (`WORKER_REF_ASK`).
    workerRefSeen = false
    workerRefAsks = 0
    // La demande entière de lancement reçue plus haut n'est plus sûre d'être dans la conversation : elle revient.
    launchOffered = null
    launchReceived = null
    // Les blocs de fermeture déjà donnés ne sont plus dans la conversation : ils reviennent entiers.
    forgetClosings()
    // Une écriture restée en suspens (une lecture du moteur qui ne rend jamais la main) ne bloque pas les suivantes.
    mainRefChain = Promise.resolve()
    isAfterClear = false
    hereCache = null
    // Les traces gardées ici se relisent de `$.store` : après /reload-plugins, comme un mod rechargé.
    ownTraceCache.clear()
    // Claude prévenu de l'allumage : rien ne survit à un rechargement, il est prévenu une fois de plus (le sens sûr).
    briefedAt.clear()
    // Ni rappel court : après un rechargement, une reprise d'elle-même redonne le bloc entier.
    blockAt.clear()
    resumedFrom.clear()
    briefingAt.clear()
    refusedAt.clear()
    gestureBriefAt.clear()
    // Une tentative de reprise à la relance d'avant ce démarrage (un /clear, un moteur qui ne rend plus la main) ne retient
    // rien : son verrou se relâche, et sa génération passée lui interdit d'allumer.
    relaunchGen += 1
    relaunchRunning = null
    isRelaunching = false
    isRelaunchQuiet = false
    isFirstRelaunchChecked = false
    lastRelaunchOutcome = null
    // L'id de ce processus pour la date du clic de l'auto, hors d'un dessin (où l'état ne s'écrit pas).
    await quietly(() => ensureBoot($))
    // Les enregistrements de lancement périmés s'effacent au chargement.
    await quietly(() => pruneLaunches($))
    await ensureBoard($)
    // La reprise à la relance, dans le chargement même, sans retenir le démarrage (elle attend 1,5 s sa prise relue).
    void quietly(() => tryRelaunchResume($))
    await quietly(() => ensureRegistry($))
    // S1 : les anciens spécialistes des missions rejoignent le registre, puis quittent le board.
    await quietly(() => migrateRunAgents($))
    $.clock.every(1000, () => void tick($))
    scheduleCheck($, true)
    // Les prix des modèles, hors du démarrage : ccusage prend quelques secondes.
    $.clock.after(1000, () => void refreshPrices($))
    return next(e)
  })

  // L'outil de Claude : toujours dans la liste (pas derrière ToolSearch) et sans demande d'accord.
  on('tool.describe', { tool: TOOL }, async ($, e, next) => ({ ...(await next(e)), isDeferred: false }))
  on('tool.check', { tool: TOOL }, () => ({ decision: 'allow' as const }))
  // La commande du script de lancement d'un envoi qui attend sa session, et rien d'autre (`approbation.ts`).
  on('tool.check', { tool: 'Bash' }, async ($, e, next) => approveLaunch($, e, next, { board: () => read($, boardAtom), stored: async () => peekMissions($, ((await read($, boardAtom)) as Board | null)?.root), here: () => hereId($) }))

  on('tool.call', { tool: TOOL }, async ($, e) => {
    // La marque « worker Fable » : seulement du premier appel `delegate` du processus qui écrit sa délégation, au fil
    // principal, le verrou ouvert ; pris sans attente entre le test et la prise, pour qu'aucun autre appel (parallèle)
    // ne passe pour le premier, fermé à l'écriture et rendu à la fin d'un appel qui n'a rien écrit.
    const delegateId = str((e as { delegate?: unknown }).delegate)
    const isDelegateCall = delegateId !== ''
    const isMainLoop = e.agentId === undefined
    const fable = { isClaimed: claimFableFirst(isDelegateCall, isMainLoop), isWritten: false }
    try {
      const { result: answer } = await flowCall($, e, isDelegateCall, isMainLoop, fable)
      // Au fil principal, la note sur ce qui part et celle du réglage des rôles, quand l'appel les a changées.
      const result = isMainLoop ? await withRolesNote($, await withSentChange($, answer), isRolesNoteWhole(await read($, boardAtom))) : answer
      if (!isDelegateCall) return { result }
      // Quelle que soit la sortie de l'appel (tableau de bord indisponible, refus, état qui bouge), la réponse ne dit
      // « worker Fable » que sous une délégation en mémoire marquée pour sa mission, et dit la marque non posée quand
      // l'appel portait `"model"` sans qu'elle le soit.
      const isMarked = isMarkedFor(await read($, boardAtom), delegateId)
      const model = (e as { model?: unknown }).model
      const isModelSent = isMainLoop && model !== undefined && model !== null
      const told = isMarked ? result : result.split(FABLE_WORKER_TEXT).join('')
      return { result: isModelSent && !isMarked && !fable.isWritten && !told.includes(FABLE_MARK_NOT_SET) ? `${told}${FABLE_MARK_NOT_SET}` : told }
    } finally {
      releaseFableFirst(fable.isClaimed, fable.isWritten)
    }
  })

  // Corrélation : l'outil Skill porte l'agent et les arguments, `skill.prompt` non.
  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    const entry = { skill: String(e.skill ?? ''), agentId: e.agentId, args: typeof e.args === 'string' ? e.args : undefined }
    pendingSkills.push(entry)
    // Un skill lancé par le fil principal d'un worker (une revue `/code-review`, qu'il lance par l'outil Skill) : un signal
    // au relais dès l'appel, comme le lancement d'un spécialiste (`trackAgentCall`).
    if (e.agentId === undefined)
      void quietly(async () => {
        const board: Board | null = await read($, boardAtom)
        if (board?.delegate) await relaySignal($, { kind: 'agent' })
      })
    try {
      return await next(e)
    } finally {
      pendingSkills = pendingSkills.filter(p => p !== entry)
    }
  })

  on('command.run', async ($, e, next) => {
    noteCommand(e.command, e.origin)
    const id = e.command === 'flow' ? null : skillIdOf(e.command)
    if (id) lastCommand = { id, args: e.args, at: await $.clock.now() }
    if (id) typedCommand = { id, at: lastCommand!.at }
    // `/effort` ou `/model` (leur sélecteur compris, qui peut changer l'effort sans changer de modèle) : le relevé de la
    // dernière requête ne vaut plus, avant même le choix ; un niveau tapé avec `/effort` devient l'effort de la session.
    if (e.command === 'effort' || e.command === 'model') {
      const result = await next(e)
      if (e.command === 'effort' && isEffortTyped(e.origin, e.args)) await quietly(async () => suspendRole($, await hereId($), 'effort'))
      const level = e.command === 'effort' && typeof e.args === 'string' ? e.args.trim().toLowerCase() : ''
      await quietly(async () => recordSettingNow($, await $.session.model(), EFFORT_LEVELS.has(level) ? level : undefined))
      return result
    }
    return next(e)
  })

  // Un skill du plugin se charge : la mission démarre, avance ou prend un détour, et Claude
  // reçoit, à la fin du texte du skill, les ids des étapes à signaler.
  on('skill.prompt', async ($, e, next) => {
    // `/flow-board:nuit` tapé : son skill se charge, le tour qui suit peut allumer la surveillance (posé avant `next` : le
    // `turn.start` de ce tour peut arriver avant qu'il rende la main).
    if (e.skill === NIGHT_SKILL && nightArm?.phase === 'submitted') nightArm = { phase: 'loaded' }
    const result = await next(e)
    // `/flow-board:coo` : la discussion prend le siège du COO (ou apprend qu'une autre le tient).
    if (e.skill === COO_SKILL) return { ...result, text: `${result.text}\n\n${await cooOpening($)}` }
    if (e.skill === NIGHT_SKILL) return result
    const id = skillIdOf(e.skill)
    if (!id) return result
    // La commande d'une étape de livraison envoyée ici est entrée : un rejet qui viendrait ensuite (un Stop) ne la rend
    // pas échouée (`failRefusedStep`). Reconnue en mémoire, sans relire l'état.
    if (stepPending !== null && DELIVERY_COMMAND[stepPending.key] === id) stepEntered = stepPending
    // Un skill de départ d'une mission dans la discussion du COO : rien ne s'ouvre, et Claude le lit.
    const cooBoard: Board | null = await read($, boardAtom)
    if (SKILLS[id]?.role === 'flow' && cooBoard && !cooBoard.delegate && isCooDiscussion(cooBoard, await $.clock.now())) {
      // Le skill de départ devient une carte de lancement : la personne lance la mission d'un clic.
      const asCard = (LAUNCH_STARTS as readonly string[]).includes(id)
        ? ` Do not run this skill here: propose instead a launch card for this mission with "card" of the flow tool (start "${id}" unless ask-matt points elsewhere, its subject from the user's words), and tell the user to launch it from the card.`
        : ' Do not run this skill here.'
      return { ...result, text: `${result.text}\n\n${COO_NO_MISSION}${asCard}` }
    }
    // Une étape de la livraison lancée chez le COO (« ▶ Livrer ») : Claude la fait, rend son issue, et ne lance rien d'autre.
    const deliveryStep = (DELIVERY_KEYS as readonly DeliveryKey[]).find(k => DELIVERY_COMMAND[k] === id)
    if (deliveryStep) {
      // Une étape sans distant envoyée d'ici se reconnaît en mémoire à son premier chargement, avant toute relecture : sa
      // phrase ne manque jamais sur une lecture ratée ou un siège qui vient de changer. La même commande tapée à la main avant
      // elle (seule une commande tapée passe par `command.run` ici) reçoit le même texte sans prendre sa place ; sans envoi qui
      // attende son issue, elle passe par la livraison relue. La plus ancienne part de la file, mais son issue rendue ne dit
      // « rien à refaire » que si aucun envoi plus récent n'attend la sienne : une commande perdue ne bloque pas un réessai.
      const loadedAt = await $.clock.now()
      const isTypedLoad = typedCommand !== null && typedCommand.id === id && loadedAt - typedCommand.at < 60_000
      const sent = noRemoteAwaited.filter(x => x.key === deliveryStep)
      const isDue = sent.some(x => !x.isReported)
      const awaited = isTypedLoad && !isDue ? undefined : sent[0]
      if (awaited && !isTypedLoad) noRemoteAwaited = noRemoteAwaited.filter(x => x !== awaited)
      if (awaited && !isDue) return { ...result, text: `${result.text}\n\n${recordedNote(deliveryStep)}` }
      const d = !awaited && cooBoard && !cooBoard.delegate && isCooDiscussion(cooBoard, await $.clock.now()) ? await readDelivery($, cooBoard.root ?? '') : null
      const isRunning = d !== null && d !== 'unread' && runningStep(d)?.key === deliveryStep
      if (awaited || isRunning) {
        // Une frappe ne vaut que pour son propre chargement : gardée, elle passerait pour celle d'un « ↻ Réessayer » qui suit.
        if (isTypedLoad) typedCommand = null
        return {
          ...result,
          text: `${result.text}\n\nflow-board: this is step ${DELIVERY_FR[deliveryStep]} of the delivery the user started with « ▶ Livrer » in the COO. Do this step only, then report its outcome with the flow tool, alone in its call: {"delivery": {"step": "${deliveryStep}", "ok": true or false, "detail": "<what it did, or why it failed>"}}. Never run the next step yourself: the dashboard runs it only on success.${awaited || (isRunning && d.isNoRemote) ? ` ${noRemoteNote(deliveryStep)}` : ''}`,
        }
      }
    }
    const call = pendingSkills.find(p => p.skill === e.skill || skillIdOf(p.skill) === id)
    const isMain = call ? call.agentId === undefined : true
    const now = await $.clock.now()
    // La commande de rétro que ce mod a mise en file (sa prise du lancement) : ses arguments à elle, sans le délai de
    // `lastCommand`, jusqu'à son chargement même après la péremption de son lancement (la garde d'une mission en cours
    // ici joue alors encore), et jamais à la place d'un `/retro` tapé après elle.
    const isTypedAfter = lastCommand !== null && lastCommand.id === id && retroQueued !== null && lastCommand.at > retroQueued.claimAt
    const queued = id === 'retro' && isMain && call === undefined && !isTypedAfter ? retroQueued : null
    // Un `/retro` tapé après elle : ses arguments à lui ; la demande du COO n'a plus de commande à elle, sa prise est
    // rendue (le COO propose alors son repli), et rien ne la confond avec la rétro tapée.
    if (id === 'retro' && isMain && call === undefined && isTypedAfter && retroQueued !== null) {
      const dropped = retroQueued
      retroQueued = null
      await releaseRetroClaim($, dropped.launch, await hereId($), dropped.claimAt)
    }
    const args =
      call?.args ?? queued?.args ?? (lastCommand !== null && lastCommand.id === id && now - lastCommand.at < 60_000 ? lastCommand.args : undefined)
    // La commande tapée n'explique, pour l'auto, que le premier chargement de son skill, même sans consigne.
    const isTyped = typedCommand !== null && typedCommand.id === id && now - typedCommand.at < 60_000
    if (isTyped) typedCommand = null
    if (id === 'project:sync' && isMain) isRecheckAfterTurn = true
    // La rétro relit le transcript de la discussion si elle a été compactée, avec ou sans mission.
    const tail = id === 'retro' && isMain ? await retroTail($) : ''
    // Un worker lance lui-même les revues de son groupe : le tableau de bord d'ici l'apprend par le relais.
    if ((await read($, boardAtom))?.delegate) {
      if (id === 'final-review') await relaySignal($, { kind: 'review' })
      if (id === 'security-review') await relaySignal($, { kind: 'security' })
      return withTail(result, tail)
    }
    // La phase de code d'un lot sans groupes, quel que soit son départ (suggestion, onglet Commandes, commande
    // tapée) : relu et retenu comme un groupe ; retenu ou illisible, rien ne démarre et Claude le lit.
    const lotHere = activeRun(await read($, boardAtom))
    if (isMain && CODE_SKILLS.has(id) && lotHere && (lotHere.groups ?? []).length === 0 && lotHere.tickets.some(t => t.status !== 'done') && !isLotUnderway(lotHere)) {
      const held = await launchHolds($, [LOT_KEY], true)
      if (held === null) return { ...result, text: `${result.text}\n\nflow-board: the missions file or the plan of the project could not be read just now, so this lot does not start. Do not follow this skill: tell the user to try again in a few seconds.` }
      if (held.length > 0)
        return {
          ...result,
          text: `${result.text}\n\nflow-board: this lot is held by another mission (${held.map(h => `${h.group === LOT_KEY ? 'its lot' : `group ${neutralInPrompt(h.group)}`} of mission « ${neutralInPrompt(clip(h.title, 60))} », ${h.on === 'plan' ? 'by the validated plan of the project' : `${h.on === 'file' ? 'a file' : 'a resource'} in common: « ${neutralInPrompt(clip(h.shared, 40))} »`}`).join('; ')}). Do not follow this skill: tell the user that the lot starts once that work is closed, or right away with « ⇥ Forcer » on the « Ensuite » card.`,
        }
    }
    // Le premier message d'une mission lancée par le COO porte l'id du lancement : sa mission s'ouvre neuve, jamais une mission en pause reprise.
    const launchArg = typeof args === 'string' ? /"launch"\s*:\s*"([^"]{1,40})"/.exec(args)?.[1] : undefined
    const isLaunched = isMain && isLaunchId(launchArg) && !activeRun(await read($, boardAtom))
    if (queued !== null && queued.launch === launchArg) {
      retroQueued = null
      // Un tour de la personne a ouvert une mission ici pendant que la rétro attendait en file : rien ne s'ouvre, la
      // mission en cours reste telle quelle, et la prise du lancement est rendue (le COO le voit sans prise).
      if (!isLaunched) {
        await releaseRetroClaim($, queued.launch, await hereId($), queued.claimAt)
        return { ...result, text: `${result.text}\n\nflow-board: a mission is in progress in this discussion, so the retro the COO asked for does not open here, and its launch is handed back. Do not follow this skill: tell the user, in these words: « ${RETRO_BUSY_FR} »` }
      }
    }
    // La phase de code d'une mission à groupes, lancée sur des tickets nommés (commande tapée, Skill) : leurs groupes passent
    // par les retenues et le plan du projet, comme un lancement du panneau.
    const groupsHere = activeRun(await read($, boardAtom))
    if (isMain && (id === 'implement' || id === 'tdd') && groupsHere && (groupsHere.groups ?? []).length > 0 && typeof args === 'string') {
      const units = unitsNamedInArgs(groupsHere, args)
      if (units.length > 0) {
        const held = await launchHolds($, units, true)
        if (held === null || held.length > 0)
          return { ...result, text: `${result.text}\n\nflow-board: ${held === null ? 'the missions file or the plan of the project could not be read just now' : 'these tickets belong to a group held by another mission or by the plan of the project'}, so they do not start. Do not follow this skill: tell the user (« ⇥ Forcer » on the group's line launches it anyway).` }
      }
    }
    const fx = await commit($, board => applySkill(board, e.skill, { now, isMain, args, isLaunched }))
    // Depuis un worktree, le fichier du dépôt principal illisible : rien ne s'est chargé, Claude le lit.
    if (!fx && isMain && mainUnread) return { ...result, text: `${result.text}\n\nflow-board: ${MAIN_UNREAD}${tail}` }
    // Le skill d'une phase que l'auto a envoyée se charge : sa marque passe « démarrée ».
    if (isMain) await noteAutoStart($, id)
    // Un sous-skill de cadrage (`/grilling` pendant un tri) : les seules règles du cadrage, sans les étapes ni le bloc auto du skill.
    if (fx && fx.note === 'none' && isFramingSubSkill(id, fx.usedBy)) {
      const board = await read($, boardAtom)
      return withTail({ ...result, text: `${result.text}${framingSubSkillNote(await isAutoHere($, board))}` }, tail)
    }
    // Les revues du groupe et de sécurité ne changent pas de phase, mais leurs consignes comptent.
    if (!fx || (fx.note === 'none' && id !== 'final-review' && id !== 'security-review')) return withTail(result, tail)
    const run = activeRun(await read($, boardAtom))
    // Une phase qui touche au code commence : on regarde tout de suite si le distant a avancé.
    if (run && CODE_SKILLS.has(currentPhase(run).skill)) scheduleCheck($, true)
    // `/code-review` qui vient d'ouvrir (ou de relancer) une relecture de branche en reçoit la consigne.
    const noteId = id === 'final-review' && run && currentPhase(run).skill === 'branch-review' ? 'branch-review' : id
    // Les spécialistes de cette mission en échec, d'après les registres (S1 : plus dans la mission) :
    // celui de cette discussion et ceux de ses workers (Q-c), pour le seul compte rendu.
    const failedAgents = run && noteId === 'compte-rendu' ? await failedOfRun($, run) : 0
    noteReferences($)
    const isAuto = await isAutoHere($, await read($, boardAtom))
    // Claude n'est prévenu que par un texte qui reste dans le fil principal : un skill appelé par Claude
    // lui-même (Skill, sans spécialiste) ou tapé par la personne, jamais un skill forké (`context: fork`,
    // ou intégré à Claude Code comme /code-review, dont le moteur ne donne pas l'en-tête) ni un skill
    // qu'aucun appel d'ici n'explique (préchargé dans un spécialiste).
    const isForked = e.source === 'built-in' || e.frontmatter.context === 'fork'
    const isInMainLoop = isMain && !isForked && (call !== undefined || isTyped)
    // Le skill qui prévient Claude porte aussi la consigne de l'allumage : relire son dernier message,
    // déclarer ses questions ouvertes, et le bloc de la phase en cours (pas seulement celui de ce skill).
    let brief = ''
    // Les cases d'autonomie, relues pour le bloc « mode auto » seulement (hors auto, elles n'ont aucun effet).
    const cases = isAuto && run ? await autonomyCasesNow($) : null
    if (isAuto && run && isInMainLoop) {
      // Le bloc porte la phrase des cases relues : leur état compte comme dit, seulement quand Claude le reçoit.
      markAutonomySaid(run.id, cases)
      // Le skill de la phase en cours porte déjà son bloc : il n'y manque que la consigne de relecture.
      const wasBriefed = await isBriefed($, run)
      if (!wasBriefed) brief = noteId === currentPhase(run).skill ? `\n${autoBriefInTurn(cases)}` : autoOnNotice(run, cases, await rolesNow($))
      // Le bloc de la phase en cours n'est reçu que par l'avis ou par la consigne du skill de cette phase : la consigne
      // d'un autre skill (`/code-review` en cours de lot) ne déplace pas l'heure du bloc que `canRemind` compare à la compaction.
      await noteBriefed($, run, undefined, !wasBriefed || noteId === currentPhase(run).skill)
    } else if (isAuto && run) autoNoted.add(run.id)
    // Un lot sans groupes : la procédure d'un worker, ses fichiers de méthode et les commandes de ce poste.
    const lot = run && noteId === 'implement' && (run.groups ?? []).length === 0 ? await lotProcedure($) : null
    // Le compte rendu d'une mission à groupes : les fichiers où les workers ont déposé le leur.
    const reports = run && noteId === 'compte-rendu' && (run.groups ?? []).length > 0 ? relayReportsPattern($, run.id) : null
    // Le compte rendu : le relais entier, pour les totaux de revue de chaque groupe (lu en partie : inconnus).
    const factsGaps = { count: 0 }
    const factsRelay = run && noteId === 'compte-rendu' ? factsRelayOf(await readRelay($, run.id, factsGaps), factsGaps.count, run.id) : undefined
    // Une phase de code : les groupes en cours des autres missions, que le travail d'ici pourrait recouper.
    const inFlight = run ? await inFlightFor($, noteId, run.id) : null
    return run ? { text: `${result.text}${coachingNote(noteId, run, await read($, syncAtom), await measureRepo($), (await read($, boardAtom))?.session, await writeDecidedFile($, await read($, boardAtom)), failedAgents, REVIEW_NOTES.has(noteId) ? await standardsPath($) : null, isAuto, lot, reports, noteId === 'to-tickets' ? otherMissionFiles(await read($, boardAtom), run.id) : [], inFlight, SKILLS[noteId]?.isGrilling ? await askMattPath($) : null, await securityReviewNow($), factsRelay, cases, await rolesNow($))}${brief}${tail}` } : withTail(result, tail)
  })

  // Ce qui se passe pendant une mission : spécialistes, fichiers, commandes, Asana, questions.
  on('tool.call', async ($, e, next) =>
    timedTool($, e, async () => {
      if (e.tool === TOOL || e.tool === 'Skill') return next(e)
      // Les spécialistes d'abord, dans toute session : avant la sortie vers le relais d'un
      // worker et celle de l'absence de mission.
      if (e.tool === 'Agent') return trackAgentCall($, await filledAgentCall($, e), next)
      // Les workers lancés ici, dans toute session : avant les mêmes sorties.
      const isLaunch = e.tool === START_SESSION || e.tool === 'Bash' || (e.tool as string) === 'PowerShell'
      const nextNoting = isLaunch
        ? async (ev: any) => {
            const ran = await next(ev)
            await quietly(() => noteLinkedLaunches($, e, ran))
            // Chez le COO, l'id d'app de la discussion qu'ouvre le lancement d'une carte, gardé sur la carte (appel réussi du fil
            // principal ; un appel d'un spécialiste, ou en erreur, qui a peut-être ouvert une discussion, met le lancement en
            // doute ; un appel refusé n'a pas tourné).
            // Un appel refusé ou interrompu par la personne n'a ouvert aucune discussion : il ne met pas le lancement en doute.
            if (e.tool === START_SESSION && ran && ran.deny === undefined && !(ran.isError === true && CANCELLED.test(String(ran.text ?? ran.result ?? '')))) await quietly(() => noteLaunchApp($, (e as { prompt?: unknown }).prompt, ran.result ?? ran.text, e.agentId === undefined, ran.isError === true))
            return ran
          }
        : next
      const board0: Board | null = await read($, boardAtom)
      // Le fil principal d'un worker travaille : sa date au relais avance, au plus une fois par 5 minutes, sans attendre l'écriture.
      if (board0?.delegate && e.agentId === undefined && activityDue(await $.clock.now())) void quietly(() => relaySignal($, { kind: 'activity' }))
      if (board0?.delegate) return relayTool($, e, nextNoting)
      if (!activeRun(board0)) return nextNoting(e)

      // Avant de modifier le code : /project:sync, demandé une fois quand le distant a avancé.
      if ((e.tool === 'Write' || e.tool === 'Edit' || e.tool === 'NotebookEdit') && e.agentId === undefined) {
        const path = String((e as { file_path?: unknown; notebook_path?: unknown }).file_path ?? (e as { notebook_path?: unknown }).notebook_path ?? '')
        const reason = await syncGate($, path)
        if (reason) return { deny: reason }
      }

      // Un worker lancé pendant que des éléments ou des groupes lui sont confiés : son id est
      // gardé, et va au groupe que son titre nomme (« Groupe A · … »).
      if (e.tool === START_SESSION) {
        const ran = await nextNoting(e)
        // Un lancement que la personne a refusé ou interrompu (Échap) n'est pas un refus de l'app.
        if (ran.isError === true && e.agentId === undefined && autoLaunch?.isStarted === true && !CANCELLED.test(String(ran.text ?? ran.result ?? ''))) return refusedLaunch($, ran)
        if (ran.deny !== undefined || ran.isError === true) return ran
        const session = /\blocal_[A-Za-z0-9_-]+/.exec(JSON.stringify(ran.result ?? ran.text ?? ''))?.[0]
        if (session) {
          const now = await $.clock.now()
          const asked = e as { title?: unknown; name?: unknown }
          const title = `${String(asked.title ?? '')} ${String(asked.name ?? '')}`
          // Une session prise par un groupe n'est pas celle des éléments confiés.
          if (!(await commit($, board => linkGroupSession(board, title, session, now)))) await commit($, board => linkSession(board, session, now, title))
        }
        return ran
      }

      if (e.tool === 'AskUserQuestion') {
        await setLive($, 'waiting', null)
        const ran = await next(e)
        await setLive($, 'working', null)
        const answeredAt = await $.clock.now()
        await commit($, board => applyUserAnswer(board, answeredAt))
        return ran
      }

      const ran = await nextNoting(e)
      if (ran.deny !== undefined) return ran
      // Un lancement `claude --bg` dont la sortie n'a pas de ligne « backgrounded » : la réponse au tour le dit.
      let launchNotice = ''
      try {
        const now = await $.clock.now()
        const isOk = ran.isError !== true
        if (e.tool === 'Write' && isOk) {
          await commit($, board => applyFileChange(board, { path: e.file_path, content: e.content }, now))
        } else if (e.tool === 'Edit' && isOk) {
          await commit($, board => applyFileChange(board, { path: e.file_path, before: e.old_string, after: e.new_string }, now))
        } else if (e.tool === 'Bash' || (e.tool as string) === 'PowerShell') {
          // PowerShell n'existe pas dans tous les builds : sa commande se lit sans le type de l'outil.
          const command = String((e as { command?: unknown }).command ?? '')
          // Après un fetch, pull, rebase ou merge (le travail de /project:sync), le retard est remesuré.
          if (/\bgit\s+(?:-C\s+(?:"[^"]*"|'[^']*'|\S+)\s+)?(?:fetch|pull|rebase|merge)\b/.test(command)) scheduleCheck($, false)
          const record = ran.result as { stdout?: unknown; backgroundTaskId?: unknown } | undefined
          if (typeof record?.backgroundTaskId !== 'string') {
            const out = typeof record?.stdout === 'string' ? record.stdout : typeof ran.text === 'string' ? ran.text : ''
            await commit($, board => applyCommand(board, command, isOk, out, now))
            // Le CLI lance ses workers par `claude --bg` : leur id va au groupe que leur titre nomme.
            const launches = backgroundLaunches(command, out)
            for (const launched of launches) {
              if (!(await commit($, board => linkGroupSession(board, launched.title, launched.id, now)))) await commit($, board => linkSession(board, launched.id, now, launched.title))
            }
            // Moins de lignes « backgrounded » que de lancements : des envois restent sans session après ce lancement.
            if (launches.length < backgroundLaunchCount(command)) launchNotice = unnotedLaunchNotice(activeRun(await read($, boardAtom)), 'filtered')
          } else if (isBackgroundLaunch(command)) {
            launchNotice = unnotedLaunchNotice(activeRun(await read($, boardAtom)), 'background')
          }
        } else if (e.tool.endsWith('__update_tasks') && isOk) {
          await commit($, board => applyAsana(board, (e as unknown as { tasks?: unknown }).tasks, now))
        } else if (e.tool.endsWith('__create_tasks') && isOk) {
          // Les tâches créées en route : « Trouvé en route », hors du lot. `text` (ce que lit le
          // modèle) est toujours là depuis le cœur ; `result` a la forme propre à chaque outil.
          await commit($, board => applyCreatedTasks(board, (e as unknown as { tasks?: unknown }).tasks, ran.text ?? ran.result, now))
        }
      } catch {
        // Un signal mal lu ne doit jamais gêner l'outil.
      }
      return launchNotice !== '' ? { ...ran, context: [...(ran.context ?? []), launchNotice] } : ran
    }),
  )

  on('classic.SubagentStop', async ($, e, next) => {
    await stopAgentHere($, e.agent_id)
    await quietly(() => catchUpAgent($, e.agent_id, (e as unknown as { agent_transcript_path?: unknown }).agent_transcript_path))
    await noteTranscript($, e)
    return next(e)
  })

  // Le premier lancement d'un id donne son identité ; un suivant le réveille (notification d'une
  // de ses tâches de fond) : il repasse au travail.
  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    const agentId = (result as { agentId?: unknown } | undefined)?.agentId
    if (typeof agentId !== 'string' || agentId === '') return result
    await quietly(async () => {
      const now = await $.clock.now()
      const spawned = e as unknown as Record<string, unknown>
      const text = (k: string): string | undefined => (typeof spawned[k] === 'string' && spawned[k] !== '' ? (spawned[k] as string) : undefined)
      const run = agentRunOf(await read($, boardAtom))
      // Un agent de Workflow : `workflow` est `{ runId, agentIndex }`, et son `tool_use_id` est celui du Workflow.
      const workflow = spawned.workflow as { runId?: unknown } | undefined
      const workflowRun = workflow && typeof workflow === 'object' ? String(workflow.runId ?? '') || 'workflow' : undefined
      const resolved = (result as { model?: unknown }).model
      // Une exécution de /code-review : le moteur la nomme d'après sa commande, coupée vers 50
      // caractères ; l'appel Skill en cours en a les arguments entiers (l'id du ticket de sa cible).
      const described = text('description')
      // Seul l'appel du même lanceur dont la commande prolonge la description coupée : deux
      // /code-review peuvent être en vol.
      const shown = described?.replace(/…$/, '').trimEnd()
      const launcher = text('parentAgentId')
      const fork = shown?.startsWith('/code-review')
        ? pendingSkills.find(p => p.skill.replace(/^\//, '') === 'code-review' && p.args !== undefined && p.args !== '' && `/code-review ${p.args}`.startsWith(shown) && (p.agentId === undefined || launcher === undefined || p.agentId === launcher))
        : undefined
      await commitRegistry($, reg =>
        spawnRegistryAgent(
          reg,
          {
            agentId,
            callKey: workflowRun === undefined ? text('tool_use_id') : undefined,
            parent: text('parentAgentId'),
            name: fork ? `/code-review ${fork.args}` : described,
            subagentType: text('subagentType'),
            model: text('model') ?? (typeof resolved === 'string' ? resolved : undefined),
            isBackground: spawned.background !== false,
            workflow: workflowRun,
            run,
            isTeammate: spawned.teammate === true,
          },
          agentCalls,
          now,
        ),
      )
      // Lancé dans ce processus : la liste du moteur pourra le clore (S9).
      const entry = (await read($, registryAtom))?.agents.find(a => a.agentId === agentId)
      if (entry) await ownAgent($, entry.key)
    })
    return result
  })

  // Le chemin du transcript de la session, relevé tel quel pour l'en-tête du registre.
  on('classic.Stop', async ($, e, next) => {
    await noteTranscript($, e)
    // Un tour réussi : la prochaine expiration du login se notifie de nouveau.
    loginGate.succeeded()
    // Des tâches de fond encore en cours à la fin du tour : le repos qui suit est une attente.
    const tasks = (e as unknown as { background_tasks?: unknown }).background_tasks
    hasBackgroundWork = Array.isArray(tasks) && tasks.length > 0
    hasBackgroundList = Array.isArray(tasks)
    return next(e)
  })

  // Une requête au modèle, de la session ou d'un spécialiste : Réflexion jusqu'au premier morceau
  // de texte ou d'outil, Rédaction le temps d'un bloc de texte ; l'écriture d'un appel d'outil
  // ouvre son segment (essai de la frise en direct : moins d'une milliseconde par réponse).
  on('turn.step', async function* ($, e, next) {
    const lane = laneOfLoop(e.agentId)
    const startedAt = await $.clock.now()
    await quietly(() => commitRegistry($, reg => openSegment(reg, lane, { k: 'think', s: startedAt }, startedAt)))
    let phase: 'think' | 'write' | 'tool' = 'think'
    // Chaque requête du fil principal part au réglage de son rôle (`leadEffortHere`) : l'effort, et le modèle si elle
    // nomme celui de la session, ou si elle partait sur Fable sans que rien ne le veuille ; ce que la personne a tapé
    // l'emporte (`settleSuspension`). Jamais un spécialiste ni un fork (`agentId`).
    const isMain = e.agentId === undefined && e.effort !== undefined
    if (isMain) lastRequest = { model: e.model, isSession: await isSessionModel($, e.model) }
    const lead = isMain ? await leadEffortHere($, e.effort!, stepOf(lastRequest, await settleSuspension($, await hereId($)))) : null
    const sent = lead === null ? e : { ...e, ...(lead.effort !== e.effort ? { effort: lead.effort } : {}), ...(lead.model ? { model: lead.model } : {}) }
    // Le repli « Fable indisponible » ne joue que sur un échec qui suit une requête partie sur Fable.
    // Sous le nom court, ou l'id de la session ; jamais dans une discussion où aucun rôle ne joue.
    if (isMain) isLastStepFable = lead !== null && isFableModel(sent.model)
    // Au fil principal, effort relevé ou non, la requête telle qu'elle part (l'effort envoyé) et le réglage de la
    // session sous lequel elle part : relevée avant son envoi, pour que la barre d'état et l'onglet la montrent
    // pendant qu'elle tourne, puis précisée à sa fin du modèle qui a répondu.
    // Une requête sans effort ne compte que sur le modèle de la session (un modèle sans niveau d'effort) : une requête
    // annexe du moteur, sur un autre modèle, ne remplace pas le relevé.
    // Seule une requête du fil principal avec un effort se relève, comme seule elle se réécrit (`isMain`) : une requête
    // sans effort (annexe, ou sur un modèle sans niveau d'effort) laisse le relevé, celui d'un `/model` y compris.
    const isMainThread = isMain
    const effort = e.effort === undefined ? undefined : String(e.effort)
    const sentAs = (model: string, at: number): SentRequest => ({
      model,
      ...(sent.effort !== undefined ? { effort: String(sent.effort) } : {}),
      session: { model: String(e.model), ...(effort !== undefined ? { effort } : {}) },
      at,
      by: SENT_MARK,
    })
    if (isMainThread) await recordSentNow($, sentAs(String(sent.model), startedAt))
    const stream = next(sent.effort !== e.effort || sent.model !== e.model ? sent : e)
    let result: any
    try {
      for await (const chunk of stream) {
        if (chunk.kind === 'text' && phase !== 'write') {
          const at = await $.clock.now()
          await quietly(() => commitRegistry($, reg => openSegment(closeSegment(reg, lane, isModelSegment, at) ?? reg, lane, { k: 'write', s: at }, at)))
          phase = 'write'
        } else if (chunk.kind === 'tool') {
          const at = await $.clock.now()
          toolWritten.set(chunk.id, at)
          if (phase !== 'tool') await quietly(() => commitRegistry($, reg => closeSegment(reg, lane, isModelSegment, at)))
          phase = 'tool'
        }
        yield chunk
      }
      result = await stream.result
    } finally {
      // Fin normale, interruption ou erreur : la réflexion ou la rédaction se ferme ; les tokens
      // de la réponse, son modèle et l'effort demandé s'ajoutent à la piste.
      const endedAt = await $.clock.now()
      // Les appels à l'advisor ne se voient qu'ici, dans le résultat de l'étape (`serverToolUses`) :
      // posés après coup, avec leurs vraies heures.
      const served = (result?.serverToolUses ?? []) as readonly ServerToolUse[]
      // Au fil principal, le relevé précisé du modèle qui a répondu (sinon celui envoyé).
      const answered = ((result?.usage ?? null) as StepUsage | null)?.model
      const sentRequest: SentRequest | null = isMainThread ? sentAs(typeof answered === 'string' && answered !== '' ? answered : String(sent.model), endedAt) : null
      await quietly(() =>
        commitRegistry($, reg => {
          const closed = closeSegment(reg, lane, isModelSegment, endedAt) ?? reg
          const used = addUsage(closed, lane, (result?.usage ?? null) as StepUsage | null, effort, endedAt) ?? closed
          const advised = addAdvisorCalls(used, lane, served, endedAt) ?? used
          // Un réglage changé pendant la requête (`/model`, `/effort` : un relevé plus récent que son départ) garde son
          // relevé : celui de la fin de la requête le dirait d'un réglage qui n'est plus en place.
          const isSettingSince = (advised.main?.sent?.at ?? startedAt) > startedAt
          const noted = sentRequest && !isSettingSince ? (noteSent(advised, sentRequest, endedAt) ?? advised) : advised
          return noted === reg ? null : noted
        }),
      )
    }
    return result
  })

  // Le début d'une demande d'autorisation, et la durée d'un outil hors autorisation.
  on('classic.PermissionRequest', async ($, e, next) => {
    const at = await $.clock.now()
    const input = e as unknown as { tool_name?: unknown; agent_id?: unknown }
    permissionAt.set(`${laneOfLoop(input.agent_id)}|${String(input.tool_name ?? '')}`, at)
    return next(e)
  })
  on('classic.PostToolUse', async ($, e, next) => {
    const input = e as unknown as { tool_use_id?: unknown; duration_ms?: unknown }
    if (typeof input.tool_use_id === 'string' && typeof input.duration_ms === 'number') toolDurations.set(input.tool_use_id, input.duration_ms)
    return next(e)
  })

  // La compaction se voit en direct (essai, point 9) : un repère sur le manager, pour une
  // compaction de la discussion elle-même ; un calcul à l'avance n'installe rien, et celle d'un
  // spécialiste n'est pas la sienne.
  // Les consignes de compaction (selon le rôle de la discussion) suivent le texte reçu, pour toute
  // compaction de la discussion, calcul à l'avance compris : la compaction suivante le réutilise.
  // Le repère suit le résultat : une compaction refusée (`skip`) ou ratée n'en pose pas.
  on('session.compact', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    // Une compaction de la discussion, dès l'entrée du hook (avant toute attente) jusqu'à sa fin : le pas à pas du
    // rangement n'envoie rien pendant elle ; l'heure de début est précisée une fois l'horloge relue.
    const isCompaction = e.trigger !== 'precompute'
    if (isCompaction) compactionStarted(Number.MAX_SAFE_INTEGER)
    // Une compaction (même rejetée, dans le doute) : la demande entière de lancement reçue plus haut revient, et les
    // blocs de fermeture déjà donnés aussi.
    launchReceived = null
    forgetClosings()
    // Un calcul à l'avance n'ôte rien du contexte : la note y est encore.
    if (isCompaction) forgetRolesNote()
    // Chaque lecture à part : un registre illisible ne retire que le chemin du transcript.
    let board: Board | null = null
    let reg: SessionRegistry | null = null
    await quietly(async () => {
      board = await read($, boardAtom)
    })
    await quietly(async () => {
      reg = await read($, registryAtom)
    })
    let now: number | undefined
    await quietly(async () => {
      now = await $.clock.now()
    })
    // Une heure illisible ne lève pas la garde : la compaction compte en cours jusqu'à sa fin vue (le `finally` la lève
    // toujours, même sur une erreur).
    if (isCompaction && now !== undefined) compactionStarted(now)
    let result: any
    try {
      const role: CompactionRole | null = compactionRoleOf(board, reg, now)
      result = await next(role ? { ...e, instructions: withCompactionInstructions(e.instructions, compactionInstructions(role)) } : e)
    } finally {
      if (isCompaction) compactionStarted(null)
      // Un message entré pendant elle ouvre son tour aussitôt (en plein tour, c'est la fin de ce tour qui le libère).
      if (isCompaction && !isTurnOpen) freePrompts($)
    }
    if (e.trigger !== 'precompute' && result.messages !== undefined) await markLane($, MAIN, { k: 'compact', at: await $.clock.now() })
    return result
  })
  on('classic.UserPromptSubmit', async ($, e, next) => {
    await noteTranscript($, e)
    return withDiscussionTitle($, e, await next(e))
  })
  on('classic.SessionStart', async ($, e, next) => {
    // Après un /clear, la discussion a un nouvel id : le mode auto le relit.
    hereCache = null
    // La demande du siège du COO passe au nouvel id : le siège, tenu par l'ancien, se reprend par « ↻ Reprendre ici ».
    // Un /resume vers une autre conversation, dans ce même processus : la demande du siège de l'ancienne ne vaut pas ici
    // (elle reste gardée à son id) ; celle du nouvel id se relit (`restoreCooHere`).
    if ((e as { source?: unknown }).source === 'resume') {
      const here = await hereId($)
      const before: Board | null = await read($, boardAtom)
      if (before?.cooHere !== undefined && before.cooHere !== here) await quietly(() => commit($, b => (b.cooHere === undefined || b.cooHere === here ? null : { board: (({ cooHere: _gone, ...rest }) => rest)(b) as Board, fx: noFx() })))
      // Revenue plus tard à une discussion déjà vue dans ce processus : sa demande du siège se relit.
      cooHereChecked.delete(here)
    }
    if ((e as { source?: unknown }).source === 'clear') {
      const here = await hereId($)
      const before: Board | null = await read($, boardAtom)
      if (before?.cooHere !== undefined && before.cooHere !== here) {
        await quietly(() => commit($, b => (b.cooHere === undefined || b.cooHere === here ? null : { board: { ...b, cooHere: here }, fx: noFx() })))
        await keepCooHere($, here)
      }
    }
    await noteTranscript($, e)
    const result = await next(e)
    // Un titre rendu ici ne s'applique qu'à l'ouverture et à la reprise : après une compaction, le moteur l'ignore
    // (mesuré, docs/evenements-moteur.md), et une attente consommée serait perdue. Elle part alors au message suivant.
    const source = (e as { source?: unknown }).source
    return source === 'startup' || source === 'resume' ? withDiscussionTitle($, e, result) : result
  })

  // Le tour d'un spécialiste (`agentId`) ne rend pas la main à Claude : seul le fil principal compte.
  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    // Avant toute attente : un clic pendant les écritures qui suivent ne part pas (`sendMarkedAsk`).
    noteTurnStarting()
    mainTurnStarts += 1
    promptStarted(e.text ?? '')
    // Fin de l'attente d'une tâche de fond, s'il y en avait une.
    const at = await $.clock.now()
    await quietly(() => commitRegistry($, reg => closeSegment(reg, MAIN, s => s.k === 'waitBg', at)))
    await setLive($, 'working', null)
    isTurnOpen = true
    // Dans le même bloc que la garde du tour : la marque « demande envoyée » ne tombe qu'une fois cette garde posée.
    liftAllAsks()
    mainTurnSeen = { id: e.turnId, at }
    // Un worker arrêté, relancé après sa fin, travaille de nouveau : sa fin gardée au relais est retirée, sans l'attendre,
    // jusqu'à ce que le relais l'ait gardée, puis plus jusqu'à la fin de session suivante (seule elle en pose une).
    if (!isRevived) void quietly(async () => {
      if (await workerTurnSignal($, { kind: 'revive' })) isRevived = true
    })
    // Le tour de `/flow-board:nuit` commence (son skill chargé) : lui seul peut allumer la surveillance ; un autre tour l'annule.
    if (nightArm !== null) nightArm = nightArm.phase === 'loaded' ? { phase: 'started' } : null
    // Le tour du message tapé commence (même texte) ; tout autre tour l'annule.
    typedTurn = typedTurn?.phase === 'submitted' && e.text === typedTurn.text ? { text: typedTurn.text, phase: 'started' } : null
    // Le tour de la vague que l'auto vient de soumettre commence : sa fin effacera la demande gardée.
    if (e.agentId === undefined && autoLaunch !== null && !autoLaunch.isStarted && (e.text === autoLaunch.text || e.text === autoLaunch.turnText)) autoLaunch.isStarted = true
    // Le tour qui porte la dernière demande entière de lancement : Claude l'a reçue, la suivante peut être courte.
    if (isLaunchReceived(e.text, launchOffered)) launchReceived = launchOffered
    // Le travail de la mission reprend : elle n'attend plus la personne.
    await quietly(() => commit($, b => (b.delegate ? null : clearWaitsUser(b, at))))
    await reconcileAgents($)
    return next(e)
  })

  // Une commande du shell compte toujours (quel que soit l'endroit que la vue croit) : le mod n'écrit pas la liste
  // dans le projet tant qu'elle tourne ; la liste vivant dans le projet, elle attend aussi l'écriture en cours.
  // Le `git pull` ou le commit du COO ne croise jamais une écriture du mod dans le projet.
  const shellApart = async (run: () => Promise<any>) => {
    shellRunning++
    try {
      // Toujours après l'écriture en cours de la liste (la copie d'un clic vers le projet comprise).
      await waitlistChain.catch(() => undefined)
      return await run()
    } finally {
      shellRunning--
    }
  }
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => shellApart(() => next(e)))
  on('tool.call', { tool: 'PowerShell' } as any, async ($: any, e: any, next: any) => shellApart(() => next(e)))
  // Une question à boutons posée pendant un tour : la mission attend la validation de la personne, le temps qu'elle réponde.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    if (e.agentId === undefined) await quietly(() => markWaiting($, 'validation', false))
    try {
      return await next(e)
    } finally {
      if (e.agentId === undefined) {
        const at = await $.clock.now()
        await quietly(async () => commit($, b => (b.delegate ? null : clearWaitsUser(b, at))))
      }
    }
  })

  // Fin d'un tour de la boucle principale : la main revient à la personne. La réponse dit
  // s'il reste des questions (grilling) ou si une revue vient de rendre.
  on('turn.complete', async ($, e, next) => {
    // Lu à l'entrée : un message en file peut ouvrir le tour suivant pendant ce traitement.
    const askedAt = submitAt
    // La tâche en tête du dernier relevé bien relu, copiée à l'entrée pour la même raison : jugée après le tour (fil principal seul).
    const headTask = e.agentId === undefined ? headSnapshot() : null
    // Fermé à l'entrée, pour la même raison : le `turn.start` d'un tour suivant, pendant ce traitement, le rouvre.
    // Une vague différée par ce tour, fini interrompu ou en erreur (l'auto ne décide pas après lui) : prise ici, dans le
    // même bloc que la fermeture du tour, pour qu'aucune évaluation lancée pendant ce traitement ne l'envoie, et que
    // l'annulation plus bas ne vise jamais une vague différée par un tour suivant.
    if (e.agentId === undefined && (e.isAborted || e.reason !== 'answer')) abortedTurns += 1
    const abortedWave = e.agentId === undefined && (e.isAborted || e.reason !== 'answer') ? deferredWave : null
    if (abortedWave !== null) deferredWave = null
    if (e.agentId === undefined) {
      isTurnOpen = false
      noteTurnEnded()
      // Le tour du message de tâche du pas à pas : à juger.
      turnEnded(e.isAborted)
      // Un message entré pendant ce tour peut ouvrir le suivant aussitôt : « ▶ Livrer » l'attend, dès avant l'heure lue.
      freePrompts($)
    }
    // La fin normale d'un tour du fil principal dont le mod a vu le début : la reprise d'un worker, sans l'attendre.
    const seenAt = e.agentId === undefined && mainTurnSeen?.id === e.turnId ? mainTurnSeen.at : null
    if (seenAt !== null) mainTurnSeen = null
    if (seenAt !== null && !e.isAborted && e.reason === 'answer') void quietly(() => workerTurnSignal($, { kind: 'resume', turnAt: seenAt }))
    // Le tour de `/flow-board:nuit` fini : la surveillance ne s'allume plus par l'outil.
    if (e.agentId === undefined && nightArm?.phase === 'started') nightArm = null
    // Le tour du message tapé fini : plus de consigne au nom de la personne.
    if (e.agentId === undefined && typedTurn?.phase === 'started') typedTurn = null
    // Une réponse qui pose une question (finie sur « ? », sur une ligne « needs input », ou un « ? » de question ailleurs hors code) : la personne la lit, le COO ne se compacte pas avant sa réponse (posé avec
    // la fermeture du tour, pour qu'aucune relecture ne voie le tour fermé sans elle).
    if (e.agentId === undefined) isAnswerAsking = !e.isAborted && answerAwaitsPerson(e.answer)
    if (e.agentId === undefined && autoLaunch?.isStarted === true) autoLaunch = null
    const result = await next(e)
    // La fin du tour d'un spécialiste : sa réponse est rendue, il a fini.
    if (e.agentId !== undefined) {
      if (e.isAborted) await markLane($, e.agentId, { k: 'stop', at: await $.clock.now() })
      await stopAgentHere($, e.agentId)
      return result
    }
    // Le tour de la session est fini : ce qui restait ouvert se ferme ; interrompu, un repère ;
    // des tâches de fond restent, une attente.
    const endedAt = await $.clock.now()
    await quietly(() => commitRegistry($, reg => closeOpen(reg, MAIN, endedAt, s => s.k === 'waitBg')))
    if (e.isAborted) await markLane($, MAIN, { k: 'stop', at: endedAt })
    if (hasBackgroundWork && !e.isAborted) await quietly(() => commitRegistry($, reg => openSegment(reg, MAIN, { k: 'waitBg', s: endedAt }, endedAt)))
    await reconcileAgents($)
    // La tâche donnée en tête du relevé : jugée sur une relecture fraîche, sans rien écrire ni envoyer.
    if (headTask !== null) await quietly(() => judgeHeadNow($, headTask))
    // La tâche du pas à pas dont le tour vient de finir : jugée sur une relecture fraîche ; la suivante part au repos.
    if (stepperNow()?.phase === 'ended') await quietly(() => judgeStepNow($))
    // « ✕ Finir sans ranger » cliqué pendant ce tour : la livraison finit maintenant.
    if (finishAfterTurn !== null)
      await quietly(async () => {
        const toast = await finishTidy($, finishAfterTurn)
        if (toast !== '') $.ui.toast(toast)
      })
    // Un message de la personne envoyé après la demande d'un worker, et le tour fini sans la lancer : le panneau le dit.
    if (askedAt !== null) {
      const ended = await $.clock.now()
      await commit($, board => noteUnlaunched(board, askedAt, ended))
    }
    // Un titre né pendant ce tour : la discussion le prend tout de suite, hors du hook (le moteur refuse une commande que le tour attend).
    if (!e.isAborted) $.clock.after(RENAME_DELAY_MS, () => void quietly(() => renameNow($)))
    if (isRecheckAfterTurn) {
      isRecheckAfterTurn = false
      scheduleCheck($, false)
    }
    const now = await $.clock.now()
    let ask: string | null = null
    if (e.answer) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { value, version } = await $.state.get(BOARD_REF)
        if (!value) break
        const out = applyAnswer(value, e.answer, now)
        if (!out) break
        const written = await $.state.set(BOARD_REF, out.board, { ifVersion: version })
        if (written.isSet) {
          ask = out.ask
          scheduleSave($)
          break
        }
      }
    }
    await setLive($, 'waiting', ask)
    await suggestNext($, e.answer, ask)
    // Le tour fini demande la personne (une question, le rapport, l'étape suivante) : le signal « t'attend », hors de l'auto actif.
    // Un tour fini en erreur (quota) : seule la pause de l'auto qu'il a posée fait attendre la personne.
    if (!e.isAborted && e.reason === 'answer') await quietly(async () => markWaiting($, waitingKind(e.answer, ask, (await read($, boardAtom)) as Board | null, await read($, syncAtom), await securityReviewNow($)), true))
    else if (!e.isAborted && e.reason === 'error') await quietly(() => markWaiting($, null, true))
    // L'auto décide de la suite à la fin d'un tour répondu de la discussion, pas d'un tour interrompu ni en erreur.
    // Une levée de tâche externe vue par le guet pendant ce tour ne relance plus rien après un tour fini (répondu :
    // la décision de fin de tour la couvre ; en erreur : l'auto ne décide pas) ; seul un tour interrompu la garde.
    if (!e.isAborted) liftedPending = null
    if (!e.isAborted && e.reason === 'answer') scheduleAutoTurn($)
    // Une fermeture notée après la validation du compte rendu pendant ce tour : la consigne de sa branche, maintenant.
    if (!e.isAborted && e.reason === 'answer') await quietly(() => sendLateCleanups($))
    // La vague différée par ce tour, fini interrompu ou en erreur, prise à l'entrée : annulée comme avant, numéro gardé,
    // plutôt que laissée à la question « envoi resté sans suite ».
    if (abortedWave !== null) await quietly(async () => cancelDeferredHere($, abortedWave, await $.clock.now()))
    // Un worker dont un ticket vient de se clore au-delà du seuil : sa compaction, au repos ; sinon, avec un ticket
    // encore ouvert et rien qui le retienne, sa relance.
    if (!e.isAborted && e.reason === 'answer') {
      scheduleWorkerNudge($, answerAwaitsPerson(e.answer))
      scheduleWorkerCompact($)
    }
    return result
  })

  // Un `/model` tapé (ou choisi au sélecteur) suspend le modèle du rôle (`suspension.ts`) ; un changement automatique
  // (repli du moteur, reprise) ou lancé par un plugin, non.
  on('classic.PostModelSwitch', async ($, e, next) => {
    const source = (e as unknown as { source?: unknown }).source
    if (isModelTyped(source)) await quietly(async () => suspendRole($, await hereId($), 'model'))
    // Le bandeau dit le modèle que prendra la requête suivante, d'après celui de la session, sans attendre qu'elle parte.
    if (lastRequest !== null) lastRequest = { model: (e as unknown as { to_model?: unknown }).to_model, isSession: true }
    // Le bandeau relit le modèle de la session (« tape /model opus ») : redessiné tout de suite, sans attendre une requête.
    $.ui.invalidate('ui.render')
    // Le relevé de la dernière requête ne vaut plus : la barre d'état et l'onglet montrent le nouveau réglage.
    // L'effort de la session sous le nouveau modèle n'est pas connu (un modèle peut ne pas en avoir) : aucun.
    await quietly(() => recordSettingNow($, (e as unknown as { to_model?: unknown }).to_model))
    return next(e)
  })

  // Une erreur de quota en fin de tour met l'auto en pause (« quota atteint ») ; un nouveau clic le relance. Un worker
  // arrêté par une erreur que réessayer ne résout pas le dit, chez lui et au relais (`workerStopped`).
  on('classic.StopFailure', async ($, e, next) => {
    const error = (e as unknown as { error?: unknown }).error
    // L'échec du tour d'un spécialiste (`agent_id`) n'arrête pas le worker : pas de note d'arrêt pour lui.
    const isMainThread = (e as unknown as { agent_id?: unknown }).agent_id === undefined
    // Fable indisponible (limite atteinte juste après une requête partie sur Fable) : retour au défaut du rôle
    // jusqu'à la fin de la discussion, dit une fois ; un worker Fable ou un diagnostic, arrêté avec son tour, reçoit une
    // seule fois un message de reprise, en file derrière le tour (un nouvel échec, hors de Fable, ne relance rien).
    // Le tour que le repli Fable va reprendre (un message de reprise programmé par cet échec) : pas encore un worker
    // arrêté ; si ce message n'entre pas, `sendFableResume` dépose la note d'arrêt d'un `billing_error`.
    let isResumed = false
    if ((error === 'rate_limit' || error === 'billing_error') && isLastStepFable && !isFableTurnedOff()) {
      turnFableOff()
      isLastStepFable = false
      await quietly(() => $.ui.toast(FABLE_OFF_TOAST))
      const board: Board | null = await read($, boardAtom)
      if (!isFableResumeSent && isResumedAfterFable(board, await $.clock.now(), await isAutoHere($, board), isMainThread)) {
        isFableResumeSent = true
        isResumed = true
        // Seul l'échec du fil principal arrête le worker : celui d'un spécialiste ne dépose pas de note d'arrêt.
        $.clock.after(300, () => void sendFableResume($, isMainThread ? error : undefined))
      }
      $.ui.invalidate('ui.render')
    }
    // Un worker arrêté par une erreur que réessayer ne résout pas : il le dit, chez lui et au manager.
    // Sans l'attendre : un signal du relais resté en file ne doit jamais retenir `next(e)` ni la pause de l'auto.
    if (isMainThread) void quietly(() => workerStopped($, error, isResumed))
    // Le login d'un manager en auto expiré : une notification par expiration (jusqu'au prochain tour réussi).
    if (isMainThread && error === 'authentication_failed') {
      const board: Board | null = await read($, boardAtom)
      const run = activeRun(board)
      if (run && !board?.delegate && (await isAutoHere($, board)) && loginGate.failed()) void quietly(() => notifyAll($, [loginNotice(run.title)]))
    }
    if ((error === 'rate_limit' || error === 'billing_error') && (await isAutoHere($, await read($, boardAtom)))) {
      const now = await $.clock.now()
      await quietly(async () => afterAutoPause($, await commit($, board => stopActiveAuto(board, AUTO_STOPS.quota, now))))
    }
    return next(e)
  })

  // Pas de push en cours de mission : la suggestion `/project:push` de git-board s'écarte tant
  // qu'une mission est active ; elle revient hors mission.
  on('prompt.suggest', async ($, e, next) => {
    if (e.origin.kind === 'plugin' && e.origin.name === GIT_BOARD && activeRun(await read($, boardAtom))) return { isShown: false }
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    // Avant toute attente : un tour va commencer, le pas à pas du rangement n'envoie rien d'ici là.
    const enteredAt = await $.clock.now()
    promptEntered(enteredAt)
    const queued = promptQueued(enteredAt, e.text, e.command !== undefined)
    const kind = e.origin.kind
    // Un message d'une autre session (pas le rapport d'un spécialiste) : un repère sur le manager.
    if ((kind === 'peer' && !e.text.trimStart().startsWith('<agent-message')) || kind === 'peer-send-message') await markLane($, MAIN, { k: 'msg', at: await $.clock.now() })
    // Le message de réveil de jour d'une autre session (envoyé par son mod, ou par Claude en repli), au fil principal
    // hors worker : la prochaine réponse de l'outil le dira (jamais le rapport d'un spécialiste qui le citerait) ; le
    // second texte (ce qui la retenait est levé) se dit à part.
    const heard = e.text.includes(DAY_LIFT_TEXT) ? 'lifted' : e.text.includes(DAY_WAKE_TEXT) ? 'finished' : null
    if (heard !== null && ((kind === 'peer' && !e.text.trimStart().startsWith('<agent-message')) || kind === 'peer-send-message') && !(await read($, boardAtom))?.delegate) {
      dayWakeHeard.is = true
      dayWakeHeard.isLifted = heard === 'lifted'
    }
    // Le retour d'un spécialiste au fil principal : sur la piste de son lanceur.
    const returned = kind === 'peer' || kind === 'task-notification' ? returnedAgentOf(e.text) : null
    const launcher = returned !== null ? await launcherOf($, returned) : null
    if (launcher) await markLane($, launcher.lane, { k: 'back', at: await $.clock.now(), to: launcher.key })
    if (kind === 'composer' || kind === 'bridge' || kind === 'sdk') submitAt = await $.clock.now()
    // Le tour d'un message tapé par la personne : lui seul transmet une consigne en son nom ; tout autre message l'annule.
    typedTurn = isTypedOrigin(e.origin) ? { text: e.text, phase: 'submitted' } : null
    if (isTypedOrigin(e.origin)) typedTurnNo++
    // Un message de la personne désarme le pas à pas du rangement ; celui d'une livraison attend alors « ▶ Reprendre à rangement ».
    if (isPersonOrigin(e.origin) && stepperNow() !== null) {
      if (stepperNow()!.source === 'delivery') chainArmed = null
      disarmStepper()
    }
    // La surveillance de nuit : `/flow-board:nuit` tapé ouvre le seul tour qui peut l'allumer ; tout autre message
    // de la personne l'arrête (et annule ce tour), jamais un tour d'un mod, d'une autre session ou une notification.
    if (e.command?.name === NIGHT_SKILL && isTypedOrigin(e.origin)) nightArm = { phase: 'submitted' }
    else if (isPersonOrigin(e.origin)) {
      nightArm = null
      // Le siège du COO d'avant un redémarrage, retrouvé avant l'arrêt : sinon le premier message d'une discussion relancée
      // ne l'arrêterait pas.
      await quietly(() => restoreCooHere($))
      await quietly(() => retakeOwnSeat($))
      if ((await read($, boardAtom))?.cooHere !== undefined) {
        // Un arrêt raté reste dû : la surveillance ne vaut plus ici (relevé, réveil), et la relecture le refait.
        const out = await stopNight($, 'person').catch(() => 'failed' as const)
        personStopDue = out === 'failed'
      }
    }
    // Le tour d'une commande que l'auto a envoyée (`$.command.run` de ce mod) : sa marque passe « démarrée ».
    if (kind === 'plugin' && (e.origin as { name?: unknown }).name === SELF && e.command) await noteAutoStart($, skillIdOf(e.command.name))
    if ((kind === 'composer' || kind === 'bridge' || kind === 'sdk') && !e.text.trimStart().startsWith('/')) {
      const now = await $.clock.now()
      await commit($, board => applyUserAnswer(board, now))
    }
    // Le siège du COO d'avant un redémarrage, retrouvé avant la note : la règle du COO en dépend.
    await quietly(() => restoreCooHere($))
    await quietly(() => retakeOwnSeat($))
    // Chaque tour du fil principal (message, notification, message d'une autre discussion, tour de `/flow-board:coo`),
    // pas seulement un message tapé. Ce qui part vraiment, quand le mod envoie autre chose que le réglage de la
    // session : une note au contexte ; quand plus rien n'est imposé après une note, celle du retour au réglage.
    const told = await sentNoteHere($).catch(() => ({ note: null, reset: null, isUnknown: true as const }))
    const sentNow = told.isUnknown ? null : (told.note ?? (lastSentNote !== null ? told.reset : null))
    if (!told.isUnknown) lastSentNote = told.note
    const rolesSaid = await rolesNoteForMessage($, isRolesNoteWhole(await read($, boardAtom)), e.command !== undefined)
    // Les consignes de repli d'un réveil de jour encore en attente : au contexte de ce tour du fil principal, une fois
    // (jamais dans un worker, ni au tour d'une commande : ce qu'un contexte joint à une commande atteint n'est pas mesuré,
    // elles attendent alors le tour suivant ou l'appel de l'outil). Prises au moment où le tour part, et remises en
    // attente quand le moteur ne le prend pas (`drop`) ou que son passage lève : jamais perdues en silence.
    const mayTakeNotes = e.command === undefined && !(await read($, boardAtom))?.delegate
    const pass = async (ev: typeof e) => {
      const taken = mayTakeNotes ? takeDayWakeNoteList() : []
      const joined = [...[sentNow, rolesSaid].filter(n => n !== null), ...taken.map(n => n.text)]
      try {
        // Le tour qui le retenait a fini pendant la composition : les secondes de « ▶ Livrer » repartent d'ici.
        if (promptPassed(queued)) freePrompts($)
        const ran = await next(joined.length === 0 ? ev : { ...ev, context: [...(ev.context ?? []), ...joined] })
        if (ran?.drop !== undefined) {
          promptDropped(queued)
          forgetRolesNote()
          for (const n of taken) pushDayWakeNote(n)
        } else {
          await rolesNoteEntered($, rolesSaid, e.command !== undefined)
        }
        return ran
      } catch (err) {
        forgetRolesNote()
        for (const n of taken) pushDayWakeNote(n)
        throw err
      }
    }
    // Dans une discussion qui a demandé le siège du COO, chaque message de la personne dit à Claude s'il le
    // tient encore, relu du fichier juste avant.
    // Le tour de `/flow-board:coo` : sa reprise armée si « ↻ Reprendre ici » l'a lancé ; son chargement dit le siège lui-même.
    if (e.command?.name === COO_SKILL) {
      isRetakeArmed = e.command.args.trim() === RETAKE_ARG
      isOpenedByMod = isModOrigin(e.origin)
      return pass(e)
    }
    const asked: Board | null = await read($, boardAtom)
    if (asked?.cooHere !== undefined) {
      const isRead = await pull($)
      const fresh: Board | null = await read($, boardAtom)
      const note = fresh ? seatContext(fresh, await hereId($), await $.clock.now(), isRead) : null
      // Au titulaire, le relevé d'état suit la ligne du siège : il ne parle de l'état qu'à partir de lui.
      const isHeld = isRead && fresh !== null && seatState(fresh.coo, await hereId($), await $.clock.now()) === 'mine'
      const statement = isHeld && fresh && note !== null ? await cooStatementFor($, fresh, isPersonOrigin(e.origin), isModOrigin(e.origin)) : null
      if (note !== null) return pass({ ...e, context: [...(e.context ?? []), note, ...(statement !== null ? [statement] : [])] })
    }
    // Dans un worker, sa référence pas encore lue depuis ce démarrage, ce rechargement ou ce /clear, ou pour cette
    // délégation (une autre mission ou un autre groupe a sa propre entrée de relais) : un ListAgents la donne.
    const refFor = asked?.delegate ? JSON.stringify([asked.delegate.run, asked.delegate.group ?? '']) : ''
    if (refFor !== workerRefFor) {
      workerRefFor = refFor
      workerRefSeen = false
      workerRefAsks = 0
    }
    if (asked?.delegate && !workerRefSeen && workerRefAsks < WORKER_REF_ASKS) {
      workerRefAsks += 1
      return pass({ ...e, context: [...(e.context ?? []), WORKER_REF_ASK] })
    }
    // La mission portée ici avec des groupes confiés, sa référence pas encore envoyée depuis ce démarrage ou cette
    // reprise : Claude la relit et l'envoie. Jugé sur le fichier des missions relu : une mission reprise ailleurs
    // entre-temps ne se demande pas (l'appel la reprendrait).
    if (mainRefAsk(asked, asked?.session ?? '', mainRefWritten)) {
      const fresh: Board | null = (await pullOk($)) ? await read($, boardAtom) : null
      const askedRun = mainRefAsk(fresh, fresh?.session ?? '', mainRefWritten)
      if (askedRun) return pass({ ...e, context: [...(e.context ?? []), mainRefAskText(askedRun)] })
    }
    return pass(e)
  })

  on('session.end', async ($, e, next) => {
    saveTimer?.cancel()
    hereCache = null
    hookTitle = undefined
    isAfterClear = e.reason === 'clear'
    // Le repli finit avec la discussion, et avec lui ce qui n'a joué qu'une fois : un second repli relance le worker.
    turnFableOn()
    isLastStepFable = false
    isFableResumeSent = false
    forgetSuspension()
    forgetRolesNote()
    // Une autre discussion commence dans ce processus (un /clear, un /resume, une fin) : rien de ce que celle-ci a vu
    // n'est dans son contexte, les comptes rendus du relais s'y citent de nouveau en entier.
    seenReports.clear()
    // Le verdict de la reprise à la relance ne survit pas à la fin de la discussion (ni à un /clear) : le même processus
    // revenu à sa discussion n'en a aucun ; un effacement de la preuve encore à refaire reste.
    relaunchGen += 1
    relaunchEndGen += 1
    isRelaunchEnding = true
    await quietly(() => update($, relaunchAtom, v => (v?.kind === 'due' ? { kind: 'none' as const } : v)))
    // Après un /clear, une pause de la relance pas encore dite ne se dit plus (la discussion qu'elle concernait est
    // vidée) ; à une vraie fin, elle se juge après la relecture du fichier des missions (`relaunchPauseAtEnd`).
    if (e.reason === 'clear') await quietly(() => update($, relaunchNoticeAtom, n => (n?.state === 'pending' ? null : n)))
    // Les effacements de preuve encore à refaire, avant que la fin renomme une pause (la date du clic d'une pause « plus
    // rien ne peut avancer sans toi » ne doit jamais prouver sa relance).
    await quietly(() => retryErases($))
    // Une vraie fin de ce processus après un /clear : la date du clic que ce processus a gardée au nom d'un id qu'il
    // n'a plus ne prouve plus rien (jamais de reprise après /clear) ; le même processus revenu à cet id avant sa fin
    // (un /resume, qui finit la discussion vidée sous la raison « resume ») la garde, et son auto avec. Seules les
    // missions dont l'auto est allumé ou en pause qui peut reprendre à la relance se relisent.
    if (e.reason !== 'clear' && e.reason !== 'resume') {
      await quietly(async () => {
        const here = await freshHereId($)
        const boot = await read($, bootAtom)
        for (const run of (await read($, boardAtom))?.runs ?? []) {
          const by = autoOnByOf(run)
          if (by === undefined || by === here || boot === '') continue
          if (!isAutoOn(run) && autoPauseWhy(run) !== AUTO_STOPS.ended && autoPauseWhy(run) !== AUTO_STOPS.stuck) continue
          const proof = await readProofFresh($, run.id)
          if (proof.state === 'read' && proof.value !== null && proof.value.by === by && proof.value.boot === boot) await forgetProofFor($, run.id, by, proof.value.onAt)
          const trace = await readTraceFresh($, run.id)
          if (trace.state === 'read' && trace.value !== null && trace.value.by === by && trace.value.boot === boot) await forgetProofFor($, run.id, by, trace.value.onAt)
        }
      })
    }
    // La fin ou le vidage de la discussion du COO arrête sa surveillance de nuit ; le siège, lui, reste à la discussion.
    nightArm = null
    // Un arrêt qui n'a pas pu s'écrire à la fin (pas à un /clear, dont le nouvel id ne tient pas le siège) est gardé par
    // discussion : sa relance le refait avant de rafraîchir le siège (`isNightStopDue`).
    if ((await read($, boardAtom))?.cooHere !== undefined) {
      const stopped = await stopNight($, e.reason === 'clear' ? 'clear' : 'closed').catch(() => 'failed' as const)
      if (!isNightStopDone(stopped) && e.reason !== 'clear') {
        const ended = await freshHereId($)
        nightStopChecked.delete(ended)
        nightHold = true
        await quietly(async () => $.store.set(nightStopDueKey(ended), true))
        // Seconde barrière, comme l'était la libération du siège : une prise neuve au même id rend la surveillance
        // invalide chez toutes les missions dès maintenant, sans attendre 10 minutes de silence.
        await quietly(() => writeSeat($, 'renew'))
      }
    }
    let notices: string[] = []
    // La pause de la relance encore en file que cette fin dira, une fois écrite par sa sauvegarde (`relaunchPauseAtEnd`).
    let pause = null as { mark: EndMark; text: string } | null
    // Une vraie fin (pas un /clear) éteint l'auto de la mission ; elle reste active au nom de cette discussion, qui la retrouve relancée sous son id.
    if (e.reason !== 'clear') {
      // Le siège du COO n'est pas libéré : relancée sous son id, la discussion le tient encore ; une autre ne le
      // prend que par « ↻ Reprendre ici ». Un /clear le laisse à l'ancien id (le nouveau propose « ↻ Reprendre ici »).
      await quietly(() => relaySignal($, { kind: 'end' }))
      // Une fin vient d'être posée : un tour suivant (session relancée dans ce processus) la retirera de nouveau.
      isRevived = false
      const now = await $.clock.now()
      // Le fichier des missions relu (sans y écrire, sauf un versement de l'ancien `$.store` encore dû), juste avant
      // de garer la mission : reprise ailleurs (l'app pendant que le terminal se ferme, une autre discussion), cette fin
      // ne la touche pas ; illisible, comme avant.
      const reread = await rereadStored($)
      // Une pause de la relance encore en file (le fichier ne s'était pas relu depuis) se dit à cette fin, une fois,
      // quand la relecture a réussi et montre la mission tenue ici, en pause ; sinon (ou si son jugement lève) elle
      // s'efface, comme avant. Avant `parkActive`, qui retire la mission de la discussion.
      await quietly(async () => {
        pause = await relaunchPauseAtEnd($, reread)
      })
      await quietly(() => update($, relaunchNoticeAtom, n => (n?.state === 'pending' ? null : n)))
      // Rejouée si l'état a bougé entre la lecture et l'écriture (une relecture du stockage) : sinon l'« éteint à »
      // de l'auto, ou la clôture d'une mission finie, se perdraient.
      for (let attempt = 0; attempt < 5; attempt++) {
        const { value, version } = await $.state.get(BOARD_REF)
        const parked = value ? parkActive(value, now, { stored: reread }) : null
        if (!parked) break
        if ((await $.state.set(BOARD_REF, parked.board, { ifVersion: version })).isSet) {
          notices = autoNotices(value!, parked.board)
          await pruneConfirms($, value!, parked.board)
          // Une mission close par la fin de sa discussion (ses phases requises faites) réveille celles qui l'attendaient.
          await quietly(() => wakeWaiting($, value!, parked.board))
          break
        }
      }
    }
    let isSaved = false
    // Une sauvegarde différée armée pendant la fin (une écriture de la fin, une relecture des 5 s) ne survit pas à la dernière.
    saveTimer?.cancel()
    const said = { isSaid: false }
    try {
      isSaved = await saveNow($, pause?.mark ?? null, said)
    } catch (err) {
      // Une sauvegarde qui lève arrête la fin comme avant ; seules les « à rouvrir » en attente partent d'abord.
      if (e.reason !== 'clear') await quietly(() => notifyAll($, takeDayWakeNoteList().map(n => reopenNotice(n.title))))
      throw err
    }
    // La pause de la relance encore en file, seulement une fois son signal écrit dans le fichier par cette sauvegarde, sur
    // la copie qu'il garde (pas close, reprise ni supprimée entre-temps), et jamais deux fois le même texte : la
    // notification propre de la fin et elle se comparent.
    if (pause !== null && said.isSaid && !notices.includes(pause.text)) notices = [...notices, pause.text]
    // Une vraie fin dont la dernière écriture a tenu : les réveils encore dus (une écriture ratée plus tôt, ou dans cette
    // fin) se retentent une dernière fois, la fin de leur unité étant maintenant dans le fichier ; ils disparaissent sinon avec le processus.
    if (e.reason !== 'clear' && isSaved && dayWakesDue.size > 0) {
      // Les avis de l'auto d'abord, à leur place d'avant : la reprise prend du temps sur la borne de la fin.
      await notifyAll($, notices)
      notices = []
      await quietly(async () => {
        const { value } = await $.state.get(BOARD_REF)
        if (value) await wakeWaiting($, value, value)
      })
    }
    // Une vraie fin : les consignes de repli d'un réveil de jour encore en attente (nées dans cette fin comprises) n'ont
    // plus de tour pour sortir ; le mod lève lui-même leur notification « à rouvrir », au titre relu au réveil.
    if (e.reason !== 'clear') notices = [...notices, ...takeDayWakeNoteList().map(n => reopenNotice(n.title))]
    // Après la dernière sauvegarde, que l'« éteint à » soit écrit avant : la discussion se ferme, la
    // notification peut ne plus trouver de terminal, et elle ne bloque rien.
    await notifyAll($, notices)
    registrySaveTimer?.cancel()
    // Les changements encore dans la file passent d'abord, puis la dernière écriture (R2).
    await registryQueue
    await quietly(() => saveRegistryNow($))
    // Le registre est celui de cette discussion : après un /clear, la suivante charge le sien.
    await update($, registryAtom, () => null)
    await update($, ownAtom, () => [])
    await update($, registryAlertAtom, () => false)
    await update($, linkedAtom, () => [])
    otherHeads.clear()
    otherRegistries.clear()
    isRelaunchEnding = false
    return next(e)
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE && e.origin.kind === 'person') await update($, uiAtom, ui => ({ ...ui, isPaneDismissed: true }))
    return next(e)
  })

  on('command.run', { command: 'flow' }, runFlow)
  on('command.describe', { command: 'flow' }, hideFlow)
  on('command.run', { command: STATIC_FLOW }, runFlow)

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    lastSurface = e.surface
    const view = await readView($)
    const kit = kitOf($.ui.resolve(e) as unknown as Record<string, unknown>, e.props.bodyColumns, capsOf(e.surface))
    return drawPane(kit, view, actionsFor($)) as any
  })

  // Les appels de l'outil `flow` sont une tenue de compte : une ligne grisée dit ce qu'ils ont
  // enregistré, à la place du JSON de l'appel et de sa réponse. Une erreur garde le dessin du moteur.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (e.props.tool !== TOOL || e.props.isErrored || e.props.isInterrupted) return next(e)
    const { Text } = $.ui.resolve(e) as unknown as Record<string, any>
    if (typeof Text !== 'function') return next(e)
    return (
      <Text dimColor={true} wrap="truncate-end">
        {flowCallLabel(e.props.input)}
      </Text>
    )
  })
  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if (e.props.tool !== TOOL || e.props.isErrored) return next(e)
    const { Box } = $.ui.resolve(e) as unknown as Record<string, any>
    // Une boîte vide : la ligne de l'appel dit déjà tout.
    return typeof Box === 'function' ? <Box /> : next(e)
  })

  // Le bandeau se compose avec celui du dessous (la météo du contexte de mods-mathis…) :
  // le leur reste au-dessus, la mission dessous. Sans mission active, un bandeau d'accueil.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    lastSurface = e.surface
    if (e.props.hasSurvey) return next(e)
    const view = await readView($)
    if (view.ui.isBandHidden) return next(e)
    const below = await next(e)
    const kit = kitOf($.ui.resolve(e) as unknown as Record<string, unknown>, e.props.bodyColumns, capsOf(e.surface))
    const draw = view.board && activeRun(view.board) ? drawBand : drawWelcomeBand
    const own = draw(kit, view, actionsFor($)) as any
    if (!own) return below
    if (below.type === 'engine') return own
    const { Box } = kit
    return (
      <Box flexDirection="column" width={e.props.bodyColumns}>
        {below}
        {own}
      </Box>
    )
  })
}
