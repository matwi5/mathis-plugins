// Les essais du réglage « modèle et effort par rôle » : ce que le moteur permet à un mod sur l'appel d'un
// spécialiste, sur les fichiers, sur une valeur gardée avec la conversation et sur le coût d'une lecture par
// requête. Réglés par l'environnement (`scripts/sonde.py --env`) ou par deux commandes de la sonde :
//   SONDE_AGENT=<voie>,<modèle|->,<effort|->   voie `appel` (l'appel de l'outil Agent réécrit par `tool.call`),
//                                              `spawn` (le modèle par `agent.spawn`) ou `etape` (les deux par
//                                              `turn.step`, sur les requêtes qui portent un `agentId`)
//   SONDE_FS=<dossier absolu>                  le dossier des fichiers de `/sonde-fs` et de SONDE_LECTURES (sans
//                                              lui, celui de la session) ; deux sondes peuvent le partager
//   SONDE_LECTURES=<nom>,<nom>                 lit ces fichiers et leurs dates avant chaque requête du fil principal,
//                                              et note le temps de chacun
//   SONDE_ETAT=1                               note la valeur gardée à chaque événement où un mod peut la lire
//   /sonde-fs <opération> …                    `FS_USAGE` plus bas
//   /sonde-etat [<valeur>]                     garde la valeur (`lasts: "transcript"`) et un témoin sans `lasts`
// Mode d'emploi et résultats : docs/evenements-moteur.md.

type Log = (ev: string, data: object) => Promise<void>;

export type AgentEssai = { voie: "appel" | "spawn" | "etape"; model?: string; effort?: string };

/** `SONDE_AGENT` lu : null quand il manque ou n'a pas sa forme. */
export function parseAgent(text: string | undefined): AgentEssai | null {
  const m = /^(appel|spawn|etape),(-|[A-Za-z0-9._[\]-]+),(-|[a-z]+)$/.exec(text ?? "");
  if (!m) return null;
  return {
    voie: m[1] as AgentEssai["voie"],
    ...(m[2] === "-" ? {} : { model: m[2] }),
    ...(m[3] === "-" ? {} : { effort: m[3] }),
  };
}

/** Un nom de fichier seul : `/sonde-fs` n'écrit et ne retire rien hors du dossier d'essai. */
export function isFsName(name: string | undefined): name is string {
  return typeof name === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(name);
}

export const FS_USAGE =
  "stat <nom> | lire <nom> | ecrire <nom> <version|-> <texte> | retirer <nom> <version|-> | renommer <nom> <nom>" +
  " | course <préfixe> <n> | boucle <nom> <n> | compte <nom> <n>";

export type FsOrder = { op: string; names: string[]; version?: number; text: string; n: number };

/** Les arguments de `/sonde-fs`, ou null hors de leur forme. */
export function parseFs(args: string): FsOrder | null {
  const words = args.trim().split(/\s+/);
  const [op = "", a, b, ...rest] = words;
  if (!isFsName(a)) return null;
  const order: FsOrder = { op, names: [a], text: "", n: 0 };
  if (op === "stat" || op === "lire") return b === undefined ? order : null;
  if (op === "ecrire" || op === "retirer") {
    if (b === undefined || !/^(-|\d{1,16})$/.test(b)) return null;
    if (op === "retirer" && rest.length) return null;
    return { ...order, ...(b === "-" ? {} : { version: Number(b) }), text: rest.join(" ") };
  }
  if (op === "renommer") return isFsName(b) && !rest.length ? { ...order, names: [a, b] } : null;
  if (op === "course" || op === "boucle" || op === "compte") {
    return b !== undefined && /^[1-9]\d{0,3}$/.test(b) && !rest.length ? { ...order, n: Number(b) } : null;
  }
  return null;
}

let agentEssai: Promise<AgentEssai | null> | null = null;
export function agentEssaiOf($: any): Promise<AgentEssai | null> {
  agentEssai ??= $.env.get("SONDE_AGENT").then(parseAgent) as Promise<AgentEssai | null>;
  return agentEssai;
}

let fsDir: Promise<string | undefined> | null = null;
async function inFsDir($: any, name: string): Promise<string> {
  fsDir ??= $.env.get("SONDE_FS") as Promise<string | undefined>;
  const dir = await fsDir;
  return dir ? `${dir}/${name}` : name;
}

const said = (err: unknown) => String(err).slice(0, 300);

/** Une marque propre à une écriture, sans hasard de sécurité : elle ne sert qu'à reconnaître la sienne. */
const mark = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// Le protocole d'écriture prévu pour le fichier de réglage : verrou créé seulement s'il est absent, relecture,
// fichier temporaire à soi, renommage, verrou retiré à la version que sa création a rendue.
async function addOne($: any, target: string, tally: { tenu: number; erreurs: string[] }): Promise<boolean> {
  const own = mark();
  const lock = `${target}.verrou`;
  let version: number | undefined;
  for (let i = 0; i < 400 && version === undefined; i++) {
    try {
      const claim = await $.fs.write(lock, own, { ifVersion: 0 });
      if (claim.isSet) version = claim.version;
    } catch (err) {
      tally.erreurs.push(`verrou : ${said(err)}`);
    }
    if (version === undefined) {
      tally.tenu++;
      await $.clock.sleep(5);
    }
  }
  if (version === undefined) return false;
  try {
    const before = Number(await $.fs.read(target));
    const temp = `${target}.${own}.tmp`;
    await $.fs.write(temp, String(before + 1));
    await $.fs.rename(temp, target);
    return true;
  } catch (err) {
    tally.erreurs.push(`écriture : ${said(err)}`);
    return false;
  } finally {
    try {
      const gone = await $.fs.remove(lock, { ifVersion: version });
      if (!gone.isDeleted) tally.erreurs.push(`verrou non retiré, version ${gone.version}`);
    } catch (err) {
      tally.erreurs.push(`retrait : ${said(err)}`);
    }
  }
}

/** Une opération de `/sonde-fs`, son résultat (ou ce qu'elle a levé) au journal. Rend la ligne à afficher. */
export async function runFs($: any, log: Log, args: string): Promise<string> {
  const order = parseFs(args);
  if (!order) return `usage : /sonde-fs ${FS_USAGE}`;
  const paths: string[] = [];
  for (const name of order.names) paths.push(await inFsDir($, name));
  const [path = "", to = ""] = paths;
  const condition = order.version === undefined ? undefined : { ifVersion: order.version };
  let result: unknown;
  try {
    if (order.op === "stat") result = await $.fs.stat(path);
    else if (order.op === "lire") result = String(await $.fs.read(path)).slice(0, 100);
    else if (order.op === "ecrire") result = condition ? await $.fs.write(path, order.text, condition) : await $.fs.write(path, order.text);
    else if (order.op === "retirer") result = condition ? await $.fs.remove(path, condition) : await $.fs.remove(path);
    else if (order.op === "renommer") result = await $.fs.rename(path, to);
    else if (order.op === "course") {
      // Un autre processus, réveillé par `<préfixe>-top-<i>`, crée le même nom au même moment : un seul gagnant.
      const won: number[] = [];
      const errors: string[] = [];
      for (let i = 0; i < order.n; i++) {
        try {
          await $.fs.write(`${path}-top-${i}`, "");
          if ((await $.fs.write(`${path}-${i}`, "mod", { ifVersion: 0 })).isSet) won.push(i);
        } catch (err) {
          errors.push(said(err));
        }
      }
      result = { gagnes: won.length, liste: won, erreurs: errors.length, premiere: errors[0] };
    } else if (order.op === "boucle") {
      // Un autre processus lit la cible sans arrêt : il ne doit jamais la voir absente ni à moitié écrite.
      for (let i = 0; i < order.n; i++) {
        const temp = `${path}.${mark()}.tmp`;
        await $.fs.write(temp, `debut ${String(i % 10).repeat(1000 + (i % 7) * 3000)} fin`);
        await $.fs.rename(temp, path);
      }
      result = { renommages: order.n };
    } else {
      const tally = { tenu: 0, erreurs: [] as string[] };
      let done = 0;
      for (let i = 0; i < order.n; i++) if (await addOne($, path, tally)) done++;
      result = { ajouts: done, attentes: tally.tenu, erreurs: tally.erreurs.length, premieres: tally.erreurs.slice(0, 5) };
    }
  } catch (err) {
    await log(`fs:${order.op}`, { args: args.trim().slice(0, 100), leve: said(err) });
    return `sonde : ${order.op} a levé : ${said(err)}`;
  }
  await log(`fs:${order.op}`, { args: args.trim().slice(0, 100), rendu: result === undefined ? "undefined" : result });
  return `sonde : ${order.op} : ${result === undefined ? "undefined" : JSON.stringify(result).slice(0, 300)}`;
}

let lectures: Promise<string[]> | null = null;
/** Avant une requête du fil principal, le temps de lire les fichiers de SONDE_LECTURES l'un après l'autre, et celui de
 *  lire leurs dates (`$.fs.stat`), ce que coûterait un cache relu à chaque changement. Le premier des deux paie le
 *  réveil du disque : l'ordre change d'une requête à l'autre (`premier`). */
export async function timeReads($: any, log: Log, index: number): Promise<void> {
  lectures ??= $.env.get("SONDE_LECTURES").then((text: string | undefined) => (text ?? "").split(",").filter(isFsName)) as Promise<string[]>;
  const paths: string[] = [];
  for (const name of await lectures) paths.push(await inFsDir($, name));
  if (!paths.length) return;
  const texts: string[] = [];
  const timed = async (work: () => Promise<void>) => {
    const start = performance.now();
    await work();
    return Math.round((performance.now() - start) * 1000) / 1000;
  };
  const read = () => timed(async () => {
    for (const path of paths) texts.push(await $.fs.read(path).then(String, (err: unknown) => `erreur : ${said(err)}`));
  });
  const dates = () => timed(async () => {
    for (const path of paths) await $.fs.stat(path).catch(() => undefined);
  });
  const datesFirst = index % 2 === 1;
  const early = datesFirst ? await dates() : undefined;
  const ms = await read();
  const msDates = early ?? await dates();
  await log("lectures", { index, premier: datesFirst ? "dates" : "lecture", ms, msDates, tailles: texts.map(t => t.length), debuts: texts.map(t => t.slice(0, 40)) });
}

const kept = { plugin: "sonde-evenements", key: "essai" } as const;
const witness = { plugin: "sonde-evenements", key: "temoin" } as const;

/** Garde la valeur avec la conversation, et le même texte sans `lasts` à côté ; sans valeur, les lit seulement. */
export async function setKept($: any, log: Log, value: string): Promise<string> {
  if (value) {
    const r = await $.state.set(kept, value, { lasts: "transcript" });
    await $.state.set(witness, value);
    await log("etat:pose", { valeur: value, rendu: r });
  }
  return `sonde : ${JSON.stringify(await readKept($, log, "commande"))}`;
}

async function readKept($: any, log: Log, where: string) {
  const a = await $.state.get(kept);
  const b = await $.state.get(witness);
  const seen = { essai: a.value ?? null, version: a.version, temoin: b.value ?? null };
  await log("etat", { ou: where, ...seen });
  return seen;
}

let watched: Promise<boolean> | null = null;
/** La valeur gardée telle qu'un mod la lit à cet événement (SONDE_ETAT=1). */
export async function noteKept($: any, log: Log, where: string): Promise<void> {
  watched ??= $.env.get("SONDE_ETAT").then((v: string | undefined) => v === "1") as Promise<boolean>;
  if (await watched) await readKept($, log, where);
}
