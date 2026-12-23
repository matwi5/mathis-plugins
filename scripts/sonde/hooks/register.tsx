// Sonde des événements du moteur : journalise ceux qui servent à suivre une requête (prompt,
// tours, appels, agents, arrêts et leurs tâches de fond, compactions, skills chargés, commandes, changements
// de modèle, fin de session) dans `<SONDE_JOURNAUX>/<heure d'ouverture>.jsonl` (le dossier que `scripts/sonde.py` crée hors
// du dépôt ; à défaut, `journaux/` sous le dossier de la sonde), un fichier par processus,
// chaque ligne avec l'identifiant de session du moment. Jamais livrée : chargée par `--plugin-dir`
// (scripts/sonde.py). Mode d'emploi et résultats : docs/evenements-moteur.md.
//
// Elle porte aussi un déclencheur d'envoi : `/sonde-envoi [<s>] [--commande] <texte>` envoie le texte
// au nom du mod (sans `asUser`), par `$.prompt.submit` ou, avec `--commande`, par `$.command.run`,
// tout de suite ou après <s> secondes. Et les essais du COO de flow-board : `/sonde-envoyer-a` (un message à
// une autre discussion, `$.session.send`), `/sonde-compacte` (`$.session.compact`), et, réglés par
// l'environnement, une note ajoutée au contexte de chaque message (`SONDE_CONTEXTE`) et l'effort de chaque
// requête réécrit (`SONDE_EFFORT`), ou une note d'une taille donnée (`SONDE_CONTEXTE_SIGNES`). `/sonde-modele <alias>` envoie les requêtes suivantes du fil principal sur
// ce modèle, `/sonde-modele` seul les ramène sur celui de la session (essai de Fable 5.2).
// Sous l'id de la session qui l'a lancée (`SONDE_LANCEUR`, posé par `scripts/sonde.py`), la sonde refuse
// `/sonde-envoi` (avec ou sans `--commande`), `/sonde-envoyer-a`, `/sonde-compacte`, le modèle imposé par
// `/sonde-modele` et son titre (`launcherRefusal`) ; `/sonde-envoyer-a` refuse aussi l'id du lanceur pour
// cible. La note de `SONDE_CONTEXTE` et l'effort de `SONDE_EFFORT` ne sont pas gardés.
//
// Les essais du réglage « modèle et effort par rôle » (`SONDE_AGENT`, `SONDE_LECTURES`, `SONDE_ETAT`, `/sonde-fs`,
// `/sonde-etat`) sont dans `essais.ts`.
//
// La sonde fait elle-même des `await` dans ses hooks : l'ordre qu'elle note entre deux événements
// très proches (moins d'une milliseconde) peut différer de celui d'un plugin sans attente.
import { agentEssaiOf, FS_USAGE, noteKept, runFs, setKept, timeReads } from "./essais.ts";

const lines: string[] = [];
let t0 = 0;
// Le chemin du journal, posé au premier événement en même temps que t0 : une promesse, pour qu'aucun
// `await` ne sépare le test de t0 de l'affectation (un événement voisin écrirait sinon sans chemin).
let file: Promise<string> | null = null;

async function log($: any, ev: string, data: object) {
  const now = await $.clock.now();
  if (!t0) {
    t0 = now;
    // Le dossier des journaux : celui que `scripts/sonde.py` crée hors du dépôt (SONDE_JOURNAUX) ; sans
    // lui (la sonde chargée à la main), `journaux/` sous le dossier de la sonde, ignoré par git.
    const stamp = new Date(now).toISOString().replace(/[:.]/g, "-");
    file = $.env.get("SONDE_JOURNAUX").then((dir: string | undefined) => `${dir || `${$.plugin.root}/journaux`}/${stamp}.jsonl`);
  }
  // Le chrono de session-tools tel qu'il est à cet instant (début relatif, fin posée ou non), s'il est installé.
  let chrono: unknown = null;
  try {
    const { value } = await $.state.get({ plugin: "session-tools", key: "responseTimer" });
    chrono = value ? { s: value.startedAt - t0, e: value.endedAt === null ? null : value.endedAt - t0 } : null;
  } catch {
    // session-tools absent
  }
  // L'identifiant de la session à cet instant : il dit si `/clear` en change.
  let sid: string | null = null;
  try {
    sid = await $.session.id();
  } catch {
    // pas d'identifiant
  }
  lines.push(JSON.stringify({ t: now - t0, at: new Date(now).toISOString().slice(11, 23), ev, sid, chrono, ...data }));
  await $.fs.write(await file!, lines.join("\n") + "\n");
}

// `extra` : les champs propres à l'événement (le modèle d'avant et d'après d'un `classic.PostModelSwitch`).
async function logClassic($: any, name: string, e: any, extra: object = {}) {
  let agents: unknown = null;
  try {
    agents = (await $.agent.list()).map((a: any) => ({ id: a.id, status: a.status, parentId: a.parentId }));
  } catch {
    // pas de liste
  }
  await log($, name, {
    agent_id: e.agent_id,
    effort: e.effort,
    hasBg: "background_tasks" in e,
    background_tasks: e.background_tasks?.map((t: any) => ({ id: t.id, type: t.type, status: t.status, d: String(t.description).slice(0, 30) })),
    crons: e.session_crons?.length,
    agents,
    ...extra,
  });
}

const ENVOI = "sonde-envoi";
// Les minuteries d'envoi programmées (`$.clock.after` rend une minuterie, pas une promesse).
const timers: unknown[] = [];

export type Envoi = { delayS: number; viaCommand: boolean; text: string };

// `[<secondes>] [--commande] <texte>` : le délai (0 sans nombre en tête), la voie (`$.command.run` avec
// `--commande`, sinon `$.prompt.submit`) et le texte à envoyer.
export function parseEnvoi(args: string): Envoi {
  let rest = args.trim();
  let delayS = 0;
  const m = /^(\d+(?:\.\d+)?)\s+(\S[\s\S]*)$/.exec(rest);
  if (m) {
    delayS = Number(m[1]);
    rest = m[2] ?? "";
  }
  const viaCommand = /^--commande(\s|$)/.test(rest);
  if (viaCommand) rest = rest.slice("--commande".length).trim();
  return { delayS, viaCommand, text: rest };
}

// `/nom arguments` en ce que prend `$.command.run` ; le nom sans sa barre.
export function splitCommand(text: string): { command: string; args: string } {
  const m = /^\/?(\S+)\s*([\s\S]*)$/.exec(text.trim());
  return { command: m?.[1] ?? "", args: m?.[2] ?? "" };
}

// La garde du lanceur (le 02/11/2026, un `/rename` envoyé par la sonde a renommé la discussion qui
// l'avait lancée). `scripts/sonde.py` passe l'id de la session qui la lance dans `SONDE_LANCEUR` ; quand la
// sonde tourne sous cet id, elle n'envoie rien à cette session : ni message, ni commande, ni compaction, ni
// changement de modèle, ni titre. L'id de la sonde se relit à chaque appel (`/clear` et `/resume` le
// changent) ; lanceur connu et id illisible : refus. Rend la raison du refus, ou null.
let lanceur: Promise<string | null> | null = null;
async function launcherRefusal($: any, what: string): Promise<string | null> {
  if (!lanceur) {
    lanceur = $.env.get("SONDE_LANCEUR").then((v: string | undefined) => (typeof v === "string" && SESSION_ID.test(v) ? v.toLowerCase() : null));
  }
  const launcher = await lanceur;
  if (!launcher) return null;
  let sid: unknown = null;
  try {
    sid = await $.session.id();
  } catch {
    // illisible : refus ci-dessous
  }
  const own = typeof sid === "string" && SESSION_ID.test(sid) ? sid.toLowerCase() : null;
  if (own !== null && own !== launcher) return null;
  const why = own === null ? "id de la sonde illisible, lanceur connu" : "la sonde tourne sous l'id de la session qui l'a lancée";
  await log($, "lanceur:refus", { what, why });
  return `sonde : ${what} refusé (${why} : rien n'est envoyé à la session qui l'a lancée)`;
}

// L'envoi au nom du mod, sans `asUser`, et ce que le moteur en a fait (entré, mis en file, retiré, refusé).
async function submit($: any, envoi: Envoi) {
  // Relu à l'échéance : l'id a pu changer depuis la commande.
  if (await launcherRefusal($, envoi.viaCommand ? "envoi --commande (à l'échéance)" : "envoi (à l'échéance)")) return;
  await log($, "envoi", { viaCommand: envoi.viaCommand, text: short(envoi.text) });
  try {
    if (envoi.viaCommand) {
      const r = await $.command.run(splitCommand(envoi.text));
      await log($, "envoi:résultat", { text: short(r?.text), context: r?.context?.length });
    } else {
      const r = await $.prompt.submit({ text: envoi.text });
      await log($, "envoi:résultat", { drop: r?.drop, text: short(r?.text), origin: r?.origin });
    }
  } catch (err) {
    await log($, "envoi:erreur", { error: String(err).slice(0, 300) });
  }
}

function short(s: unknown) {
  return typeof s === "string" ? s.slice(0, 60) : s;
}

/** La fin d'un texte reçu (ses 200 derniers signes) et sa longueur : le corps d'un message d'une autre session, que `short` coupe. */
function tail(s: unknown) {
  return typeof s === "string" ? { fin: s.slice(-200), longueur: s.length } : {};
}

// Les essais du COO, réglés par l'environnement (`scripts/sonde.py --env`) : `SONDE_CONTEXTE` ajoute une
// note au contexte de chaque message (le modèle la lit-il au tour même ?), `SONDE_EFFORT` réécrit
// l'effort de chaque requête du fil principal (`turn.step`). Lus une fois par processus.
// `SONDE_CONTEXTE_SIGNES=<n>` ajoute à la place une note d'exactement <n> signes (`noteDeTaille`) : jusqu'à quelle
// taille le moteur montre-t-il entier un contexte joint par un mod ? `SONDE_CONTEXTE_LETTRE=<un signe>` remplit
// la note de ce signe au lieu de « x » (un « é » de deux octets distingue un seuil en signes d'un seuil en octets).
type Essais = { contexte?: string; effort?: string; signes?: number; lettre?: string };
let essais: Promise<Essais> | null = null;
function essaisOf($: any): Promise<Essais> {
  if (!essais) {
    essais = Promise.all([$.env.get("SONDE_CONTEXTE"), $.env.get("SONDE_EFFORT"), $.env.get("SONDE_CONTEXTE_SIGNES"), $.env.get("SONDE_CONTEXTE_LETTRE")]).then(([contexte, effort, signes, lettre]: (string | undefined)[]) => ({
      contexte: contexte || undefined,
      effort: effort || undefined,
      signes: signes && /^[1-9][0-9]{0,6}$/.test(signes) ? Number(signes) : undefined,
      // Un seul signe du plan de base, ni espace ni contrôle : la note garde sa taille en signes.
      lettre: lettre && /^[^\s\p{C}]$/u.test(lettre) && lettre.length === 1 ? lettre : undefined,
    }));
  }
  return essais;
}

// Une note d'exactement `n` signes, faite de lignes de 1 000 signes : la ligne k commence par « REPERE <k> »
// (k × 1 000 signes lus avant sa fin), et la note finit par « FIN <n> ». Le plus grand repère et la fin que le
// modèle dit lire montrent jusqu'où le moteur lui a donné la note.
export function noteDeTaille(n: number, lettre = "x"): string {
  const fin = `FIN ${n}`;
  if (n <= fin.length) return fin.slice(0, n);
  const corps = n - fin.length;
  const lignes: string[] = [];
  let taille = 0;
  for (let k = 1; taille + 1000 <= corps; k++) {
    const tete = `REPERE ${k} `;
    lignes.push(tete + lettre.repeat(999 - tete.length) + "\n");
    taille += 1000;
  }
  return lignes.join("") + lettre.repeat(corps - taille) + fin;
}

// Un id de session (le nom du transcript) : un UUID ; tout autre premier mot est un nom, tel que
// l'outil SendMessage l'écrit (ListAgents).
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseEnvoiA(args: string): { to: string | { sessionId: string }; text: string } {
  const m = /^(\S+)\s+([\s\S]+)$/.exec(args.trim());
  if (!m) return { to: "", text: "" };
  const head = m[1] ?? "";
  return { to: SESSION_ID.test(head) ? { sessionId: head } : head, text: (m[2] ?? "").trim() };
}

const ENVOI_A = "sonde-envoyer-a";
const COMPACTE = "sonde-compacte";
const MODELE = "sonde-modele";
const FICHIERS = "sonde-fs";
const ETAT = "sonde-etat";
// Le modèle imposé aux requêtes du fil principal (`/sonde-modele <alias>`), ou null : elles gardent le leur.
// Une variable du module : un rechargement de la sonde l'éteint.
let modele: string | null = null;
// Avec un nombre après le modèle, seules les étapes d'index plus petit sont réécrites : la suite du tour
// repart sur le modèle de la session (un changement de modèle en plein tour, après un appel d'outil).
let modelePas: number | null = null;
// Avec « +<n> » après le modèle, seules les étapes d'index <n> ou plus sont réécrites : le début du tour part
// sur le modèle de la session, la suite sur le modèle imposé (l'ouverture d'un cadrage, Opus puis Fable).
let modeleDes: number | null = null;

// La compaction lancée par le mod (`$.session.compact`), et ce que le moteur en a fait.
async function compacte($: any, instructions: string) {
  // Relu à l'échéance : l'id a pu changer depuis la commande.
  if (await launcherRefusal($, "compaction (à l'échéance)")) return;
  await log($, "compacte", { instructions: short(instructions) });
  try {
    const r = await $.session.compact(instructions ? { instructions } : {});
    await log($, "compacte:résultat", { skip: r?.skip, messages: r?.messages?.length, tokensBefore: r?.tokensBefore, tokensAfter: r?.tokensAfter });
  } catch (err) {
    await log($, "compacte:erreur", { error: String(err).slice(0, 300) });
  }
}

// Le remplissage du contexte tel que le mod le lit (`$.session.usage()`).
async function logUsage($: any, ev: string) {
  try {
    const u = await $.session.usage();
    await log($, ev, { tokens: u?.context?.tokens, window: u?.context?.window, percent: u?.context?.percent });
  } catch (err) {
    await log($, `${ev}:erreur`, { error: String(err).slice(0, 300) });
  }
}

export const register = (on: any) => {
  on("prompt.submit", async ($: any, e: any, next: any) => {
    await noteKept($, (ev, data) => log($, ev, data), "prompt.submit");
    await log($, "prompt.submit", { origin: e.origin, turnId: e.turnId, command: e.command, isMeta: e.isMeta, text: short(e.text), ...tail(e.text), context: e.context?.length });
    // Essai 1 : une note ajoutée au contexte d'un message (pas d'une commande), que le modèle doit lire.
    const { contexte, signes, lettre } = await essaisOf($);
    const note = signes ? noteDeTaille(signes, lettre) : contexte ? `Note de la sonde : le mot du jour est « ${contexte} ».` : null;
    const sent = note && !e.command ? { ...e, context: [...(e.context ?? []), note] } : e;
    if (sent !== e) await log($, "contexte:ajouté", signes ? { signes: note!.length } : { mot: contexte });
    const r = await next(sent);
    await log($, "prompt.submit:after", { turnId: e.turnId, drop: r?.drop, text: short(r?.text), context: r?.context?.length });
    return r;
  });
  on("turn.start", async ($: any, e: any, next: any) => {
    await log($, "turn.start", { turnId: e.turnId, agentId: e.agentId, text: short(e.text) });
    return next(e);
  });
  on("turn.step", async function* ($: any, e: any, next: any) {
    if (e.agentId === undefined) {
      await timeReads($, (ev, data) => log($, ev, data), e.index);
      await noteKept($, (ev, data) => log($, ev, data), "turn.step");
    }
    await log($, "turn.step", { turnId: e.turnId, agentId: e.agentId, index: e.index, model: e.model, effort: e.effort });
    // Essai 2 : l'effort de la requête du fil principal réécrit ; la réponse dit s'il a pris (réflexion, tokens).
    const { effort } = await essaisOf($);
    let asked = effort && e.agentId === undefined ? { ...e, effort } : e;
    if (asked !== e) await log($, "effort:réécrit", { de: e.effort, vers: effort, index: e.index });
    // Essai 8 : le modèle de la requête du fil principal réécrit (`/sonde-modele <alias>`) ; jamais celui
    // d'un spécialiste ou d'un fork (`agentId` posé). Le journal dit aussi ce que rend `$.session.model()`.
    if (modele && e.agentId === undefined && (modelePas === null || e.index < modelePas) && (modeleDes === null || e.index >= modeleDes)
      && !(await launcherRefusal($, "modèle imposé"))) {
      asked = { ...asked, model: modele };
      let sessionModel: unknown = null;
      try {
        sessionModel = await $.session.model();
      } catch (err) {
        sessionModel = `erreur : ${String(err).slice(0, 100)}`;
      }
      await log($, "modele:réécrit", { de: e.model, vers: modele, index: e.index, sessionModel });
    }
    // Le modèle et l'effort d'un spécialiste réécrits requête par requête (`SONDE_AGENT`, voie `etape`).
    const agent = e.agentId === undefined ? null : await agentEssaiOf($);
    if (agent?.voie === "etape") {
      asked = { ...asked, ...(agent.model ? { model: agent.model } : {}), ...(agent.effort ? { effort: agent.effort } : {}) };
      await log($, "agent:réécrit", { voie: agent.voie, agentId: e.agentId, index: e.index, de: [e.model, e.effort], vers: [asked.model, asked.effort] });
    }
    const stream = next(asked);
    let first = false;
    let thinking = 0;
    let result: any;
    try {
      for await (const chunk of stream) {
        if (!first) {
          first = true;
          await log($, "turn.step:first", { agentId: e.agentId, index: e.index });
        }
        if (chunk.kind === "thinking") thinking += String(chunk.text ?? "").length;
        if (chunk.kind === "stop") await log($, "turn.step:stop", { agentId: e.agentId, index: e.index, out: chunk.usage?.output_tokens, model: chunk.usage?.model, thinking });
        yield chunk;
      }
      result = await stream.result;
    } catch (err) {
      // Une requête refusée (un 400 au changement de modèle) : notée, puis rendue telle quelle au moteur.
      await log($, "turn.step:erreur", { agentId: e.agentId ?? null, index: e.index, model: asked.model, error: String(err).slice(0, 300) });
      throw err;
    }
    // Le modèle qui a répondu, pourquoi il s'est arrêté (null : aucune réponse, une erreur comme un 400), et
    // les outils que l'API a lancés elle-même dans la requête (l'advisor).
    await log($, "turn.step:result", {
      agentId: e.agentId ?? null,
      index: e.index,
      model: result?.usage?.model ?? null,
      stopReason: result?.stopReason ?? null,
      serverTools: (result?.serverToolUses ?? []).map((u: any) => u.name),
    });
    return result;
  });
  on("turn.complete", async ($: any, e: any, next: any) => {
    await log($, "turn.complete", { turnId: e.turnId, agentId: e.agentId, reason: e.reason, durationMs: e.durationMs, isAborted: e.isAborted, hasUsage: !!e.usage });
    const r = await next(e);
    // Essai 6 : le remplissage du contexte, lu par le mod à la fin de chaque tour du fil principal.
    if (e.agentId === undefined) await logUsage($, "session.usage");
    return r;
  });
  // Essai 4 : l'effort actif tel qu'un hook le lit (`effort.level`), après chaque appel d'outil
  // (`classic.PreToolUse` reçoit l'enveloppe de l'appel, sans `effort`).
  on("classic.PostToolUse", async ($: any, e: any, next: any) => {
    await log($, "classic.PostToolUse", { tool: e.tool_name, effort: e.effort });
    return next(e);
  });
  // Essai 3 : le message d'une autre discussion, tel qu'il arrive.
  on("session.receive", async ($: any, e: any, next: any) => {
    await log($, "session.receive", { origin: e.origin, agentId: e.agentId, text: short(e.text), ...tail(e.text) });
    return next(e);
  });
  // L'appel de l'outil Agent, rempli au modèle et à l'effort de `SONDE_AGENT` (voie `appel`) là où il ne les donne pas.
  on("tool.call", { tool: "Agent" }, async ($: any, e: any, next: any) => {
    const agent = await agentEssaiOf($);
    const filled = agent?.voie === "appel"
      ? { ...e, ...(agent.model && e.model === undefined ? { model: agent.model } : {}), ...(agent.effort && e.effort === undefined ? { effort: agent.effort } : {}) }
      : e;
    await log($, "tool.call:Agent", { type: e.subagent_type, recu: [e.model ?? null, e.effort ?? null], passe: [filled.model ?? null, filled.effort ?? null] });
    return next(filled);
  });
  on("agent.spawn", async ($: any, e: any, next: any) => {
    const agent = await agentEssaiOf($);
    const asked = agent?.voie === "spawn" && agent.model ? { ...e, model: agent.model } : e;
    const r = await next(asked);
    await log($, "agent.spawn", { background: e.background, parentAgentId: e.parentAgentId, subagentType: e.subagentType, agentId: r?.agentId, model: [e.model ?? null, asked.model ?? null, r?.model ?? null], isTeammate: e.isTeammate ?? null, champs: Object.keys(e) });
    return r;
  });
  on("classic.Stop", async ($: any, e: any, next: any) => {
    await logClassic($, "classic.Stop", e);
    return next(e);
  });
  // Un changement de modèle (`/model`, sélecteur, repli, reprise) : ce que la session quitte et prend,
  // ce qui était demandé et d'où il vient ; `scripts/sonde.py` y relit le dernier `/model` pour remettre le
  // modèle par défaut du poste (`last_model_switch`).
  on("classic.PostModelSwitch", async ($: any, e: any, next: any) => {
    await logClassic($, "classic.PostModelSwitch", e, { from_model: e.from_model, to_model: e.to_model, requested_model: e.requested_model, source: e.source });
    return next(e);
  });
  // L'échec d'un tour (erreur d'API : `invalid_request` pour un 400, `rate_limit`, `billing_error`…).
  on("classic.StopFailure", async ($: any, e: any, next: any) => {
    await log($, "classic.StopFailure", { agent_id: e.agent_id, error: e.error, details: typeof e.error_details === "string" ? e.error_details.slice(0, 300) : e.error_details });
    return next(e);
  });
  on("classic.SubagentStop", async ($: any, e: any, next: any) => {
    await logClassic($, "classic.SubagentStop", e);
    return next(e);
  });
  on("classic.SubagentStart", async ($: any, e: any, next: any) => {
    await logClassic($, "classic.SubagentStart", e);
    return next(e);
  });
  // L'ordre de `session.start` et de `classic.SessionStart` (démarrage, reprise, /clear).
  on("session.start", async ($: any, e: any, next: any) => {
    await noteKept($, (ev, data) => log($, ev, data), "session.start");
    await log($, "session.start", { cwd: short(e.cwd), surface: e.surface });
    await $.command.register({ name: FICHIERS, description: `Sonde : un appel de $.fs dans le dossier d'essai (${FS_USAGE})` });
    await $.command.register({ name: ETAT, description: "Sonde : garde une valeur avec la conversation, ou la lit (sans argument)" });
    await $.command.register({ name: ENVOI, description: "Sonde : envoie un texte par $.prompt.submit (par $.command.run avec --commande), après <s> secondes" });
    await $.command.register({ name: ENVOI_A, description: "Sonde : envoie un texte à une autre discussion par $.session.send (<id de session ou nom> <texte>)" });
    await $.command.register({ name: COMPACTE, description: "Sonde : compacte la discussion par $.session.compact après <s> secondes ([<s>] <consignes>)" });
    await $.command.register({ name: MODELE, description: "Sonde : envoie les requêtes suivantes du fil principal sur ce modèle (<alias ou id> [<n> premières étapes de chaque tour | +<n> : à partir de l'étape n]) ; sans argument, les ramène sur celui de la session" });
    // Essai 6 : le remplissage du contexte au démarrage (avant la première réponse : absent).
    await logUsage($, "session.usage");
    return next(e);
  });
  // Essai 3 : un message à une autre discussion, par son id de session ou par un nom.
  on("command.run", { command: ENVOI_A }, async ($: any, e: any) => {
    const { to, text } = parseEnvoiA(e.args);
    if (!text) return { text: `usage : /${ENVOI_A} <id de session ou nom> <texte>` };
    const refused = await launcherRefusal($, `/${ENVOI_A}`);
    if (refused) return { text: refused };
    // Vers l'id du lanceur, quel que soit l'id de la sonde.
    const launcher = await lanceur;
    if (launcher && typeof to === "object" && to.sessionId.toLowerCase() === launcher) {
      await log($, "lanceur:refus", { what: `/${ENVOI_A}`, why: "cible : la session qui a lancé la sonde" });
      return { text: `sonde : /${ENVOI_A} refusé (la cible est la session qui a lancé la sonde)` };
    }
    await log($, "envoi-a", { to, text: short(text) });
    try {
      const r = await $.session.send({ to, text });
      await log($, "envoi-a:résultat", { isDelivered: r?.isDelivered, reason: r?.reason });
      return { text: `sonde : envoi à ${JSON.stringify(to)} : ${r?.isDelivered ? "livré" : `refusé (${r?.reason})`}` };
    } catch (err) {
      await log($, "envoi-a:erreur", { error: String(err).slice(0, 300) });
      return { text: `sonde : envoi à ${JSON.stringify(to)} en erreur : ${String(err).slice(0, 200)}` };
    }
  });
  // Essais 5 et 7 : une compaction lancée par le mod, au repos (après <s> secondes), et ce qui la suit.
  on("command.run", { command: COMPACTE }, async ($: any, e: any) => {
    const { delayS, text } = parseEnvoi(e.args);
    const refused = await launcherRefusal($, `/${COMPACTE}`);
    if (refused) return { text: refused };
    await log($, "compacte:programmé", { delayS, instructions: short(text) });
    timers.push($.clock.after(delayS * 1000, () => void compacte($, text)));
    return { text: `sonde : compaction par $.session.compact dans ${delayS} s` };
  });
  on("command.run", { command: FICHIERS }, async ($: any, e: any) => ({ text: await runFs($, (ev, data) => log($, ev, data), String(e.args ?? "")) }));
  on("command.run", { command: ETAT }, async ($: any, e: any) => ({ text: await setKept($, (ev, data) => log($, ev, data), String(e.args ?? "").trim()) }));
  // La valeur gardée que le moteur rend à la reprise, à la bifurcation ou au retour en arrière.
  on("state.set", async ($: any, e: any, next: any) => {
    if (e.plugin === "sonde-evenements") await log($, "state.set", { key: e.key, value: short(e.value), lasts: e.lasts ?? null, origin: next.origin ?? null });
    return next(e);
  });
  // Essai 8 : bascule la réécriture du modèle du fil principal (`turn.step`).
  on("command.run", { command: MODELE }, async ($: any, e: any) => {
    const [asked, pas] = String(e.args ?? "").trim().split(/\s+/);
    // Ramener les requêtes sur le modèle de la session n'envoie rien : jamais refusé.
    const refused = asked ? await launcherRefusal($, `/${MODELE}`) : null;
    if (refused) return { text: refused };
    modele = asked || null;
    modelePas = modele && pas && /^\d+$/.test(pas) ? Number(pas) : null;
    modeleDes = modele && pas && /^\+\d+$/.test(pas) ? Number(pas.slice(1)) : null;
    await log($, "modele:réglé", { vers: modele, pas: modelePas, des: modeleDes });
    if (!modele) return { text: "sonde : requêtes suivantes sur le modèle de la session" };
    return { text: `sonde : requêtes suivantes du fil principal sur ${modele}${modelePas === null ? "" : `, pour les ${modelePas} premières étapes de chaque tour`}${modeleDes === null ? "" : `, à partir de l'étape ${modeleDes} de chaque tour`}` };
  });
  // `/clear` finit la session (`reason: "clear"`) : l'identifiant d'après se lit sur les lignes suivantes.
  on("session.end", async ($: any, e: any, next: any) => {
    await log($, "session.end", { reason: e.reason, sessionId: e.sessionId });
    return next(e);
  });
  // Le déclencheur d'envoi. Pour tomber en plein tour : un délai, puis un tour long lancé aussitôt.
  on("command.run", { command: ENVOI }, async ($: any, e: any) => {
    const envoi = parseEnvoi(e.args);
    if (!envoi.text) return { text: `usage : /${ENVOI} [<secondes>] [--commande] <texte>` };
    const refused = await launcherRefusal($, envoi.viaCommand ? `/${ENVOI} --commande` : `/${ENVOI}`);
    if (refused) return { text: refused };
    await log($, "envoi:programmé", { delayS: envoi.delayS, viaCommand: envoi.viaCommand, text: short(envoi.text) });
    timers.push($.clock.after(envoi.delayS * 1000, () => void submit($, envoi)));
    return { text: `sonde : « ${short(envoi.text)} » part dans ${envoi.delayS} s par ${envoi.viaCommand ? "$.command.run" : "$.prompt.submit"}` };
  });
  on("command.run", async ($: any, e: any, next: any) => {
    await log($, "command.run", { command: e.command, args: short(e.args), origin: e.origin });
    return next(e);
  });
  // Le skill chargé, et s'il est réservé à l'utilisateur.
  on("skill.prompt", async ($: any, e: any, next: any) => {
    await log($, "skill.prompt", {
      skill: e.skill,
      pluginName: e.pluginName,
      source: e.source,
      disableModelInvocation: e.frontmatter?.["disable-model-invocation"] ?? null,
      text: short(e.text),
    });
    return next(e);
  });
  on("classic.SessionStart", async ($: any, e: any, next: any) => {
    await log($, "classic.SessionStart", { source: e.source, session_title: short(e.session_title) });
    await noteKept($, (ev, data) => log($, ev, data), "classic.SessionStart");
    return titled($, "classic.SessionStart", await next(e));
  });
  // Mode titre (`sonde.py --titre`) : le titre du fichier `titre.txt` de la sonde part dans
  // `sessionTitle` du prochain message ; `session_title` du hook suivant dit s'il a pris.
  on("classic.UserPromptSubmit", async ($: any, e: any, next: any) => {
    await log($, "classic.UserPromptSubmit", { session_title: short(e.session_title) });
    return titled($, "classic.UserPromptSubmit", await next(e));
  });
  // La compaction : son déclencheur (tapée, au seuil, calculée à l'avance), et si une compaction
  // automatique qui réutilise un résumé calculé à l'avance repasse par l'événement.
  on("session.compact", async ($: any, e: any, next: any) => {
    await log($, "session.compact", { trigger: e.trigger, agentId: e.agentId, instructions: short(e.instructions), messages: e.messages?.length });
    const r = await next(e);
    await log($, "session.compact:after", { trigger: e.trigger, skip: r?.skip, messages: r?.messages?.length, tokensBefore: r?.tokensBefore, tokensAfter: r?.tokensAfter, usage: r?.usage ? true : false });
    return r;
  });
};

/** Le titre que la sonde doit renvoyer, lu une fois dans `titre.txt` (écrit par `sonde.py --titre`). */
let pendingTitle: string | null | undefined;
async function titled($: any, ev: string, result: any) {
  if (pendingTitle === undefined) {
    try {
      pendingTitle = String(await $.fs.read(`${$.plugin.root}/titre.txt`)).trim() || null;
    } catch {
      pendingTitle = null;
    }
  }
  if (!pendingTitle) return result;
  // Sous l'id du lanceur, le titre renommerait la session qui a lancé la sonde : gardé pour le hook suivant.
  if (await launcherRefusal($, `titre (${ev})`)) return result;
  const title = pendingTitle;
  pendingTitle = null;
  await log($, `${ev}:sessionTitle`, { title });
  return { ...result, sessionTitle: title };
}
