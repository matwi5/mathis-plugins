#!/usr/bin/env node
// Récap d'usage de la discussion et de la journée, ou d'une mission, pour le skill /stats-board:recap.
// - Lancé par Claude : `node recap.mjs [<id de la discussion>]`. Écrit le récap en Markdown sur stdout.
// - Récap d'une mission : `node recap.mjs --parcours "<préfixe de titre, ou numéro court seul « M51 »>" | --worktrees <dossier du projet>
//   [<id du manager>] [--since AAAA-MM-JJ] [--until AAAA-MM-JJ]` (60 jours par défaut).
//   Ou désignée par ses discussions : `node recap.mjs --discussions <rôle>:<id>,… [--since …] [--until …]`
//   (rôle manager, diagnostic ou worker-<groupe> ; id uuid ou ses 8 premiers chiffres). Il finit par le bloc
//   « Contexte et coût » : le contexte de chaque session (départ, maximum, fin, compactions), lu dans son
//   transcript (types, dates et nombres seulement, jamais le texte d'un message, en lecture seule).
// - Les chiffres viennent de ccusage (`npx ccusage@latest claude daily|session|blocks --json`),
//   comme le panneau ; les autres postes, de `~/.claude/claude-usage/machines/*.json`, et les noms
//   d'affichage des projets, de `~/.claude/claude-usage/names.json`.
// - Les durées (temps actif, temps API, requêtes) viennent des fichiers de relevé des requêtes de ce
//   poste (`~/.claude/stats-board/requetes/*.json`, écrits par le mod depuis la 0.10.0). Le temps
//   actif est l'union des intervalles des requêtes, sans double compte, comme `activeMs` de
//   `hooks/requests.ts`, sans leurs attentes de l'utilisateur (`netSpans`) ; le temps cumulé, la
//   somme des temps actifs de chaque discussion, plus ce que ses spécialistes de fond ont travaillé en
//   même temps qu'un autre de ses fils (`parallelPieces`) ; le temps gagné, l'écart des deux. Un fichier illisible (en cours d'écriture par sa session) est omis et signalé.
// - Script autonome, sans dépendance : les formats français, les niveaux de rythme et la lecture des noms
//   d'affichage reprennent ceux de `hooks/model.ts` (fmtCost, fmtTokens, fmtSeconds, RATE_LEVELS, parseLabels et
//   LABEL_MAX), et les durées ceux de `hooks/durations.ts` (spanOfRecord, lanesOf) et de `hooks/requests.ts` (activeMs, netSpans, parallelPieces),
//   à garder alignés à la main.

import { execFile } from 'node:child_process'
import { readFileSync, readdirSync, statSync, openSync, readSync, closeSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const NB = ' '

/** `Math.min(...values)` et `Math.max(...values)` par une boucle : au-delà de 100 000 éléments, l'étalement lève une erreur. */
const minOf = (values) => values.reduce((min, v) => (v < min ? v : min), Infinity)
const maxOf = (values) => values.reduce((max, v) => (v > max ? v : max), -Infinity)

// ─── Formats (copie de model.ts) ────────────────────────────────────────────

export function fmtInt(n) {
  const s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, NB)
  return n < 0 ? `−${s}` : s
}

const dec = (n, digits) => n.toFixed(digits).replace('.', ',').replace(/,0+$/, '')

export function fmtTokens(n) {
  const a = Math.abs(n)
  const unit = a >= 1e9 ? [1e9, 'Md'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'k'] : null
  if (!unit) return String(Math.round(n))
  const v = n / unit[0]
  return `${dec(v, Math.abs(v) < 100 ? 1 : 0)}${NB}${unit[1]}`
}

export function fmtCost(n) {
  const a = Math.abs(n)
  if (a === 0) return `0${NB}$`
  if (a < 0.01) return `<${NB}0,01${NB}$`
  if (a < 100) return `${n.toFixed(2).replace('.', ',')}${NB}$`
  return `${fmtInt(n)}${NB}$`
}

export function fmtPct(ratio) {
  const p = ratio * 100
  if (p > 0 && p < 1) return `<${NB}1${NB}%`
  return `${dec(p, p < 10 && p % 1 !== 0 ? 1 : 0)}${NB}%`
}

export function fmtDuration(ms) {
  const min = Math.round(ms / 60_000)
  if (min < 1) return `<${NB}1${NB}min`
  if (min < 60) return `${min}${NB}min`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}${NB}h${NB}${String(min % 60).padStart(2, '0')}`
  return `${Math.floor(h / 24)}${NB}j${NB}${h % 24}${NB}h`
}

/** À la seconde, pour une durée de requête : « 42 s », « 3 min 05 », « 1 h 02 » (`fmtSeconds` de model.ts). */
export function fmtSeconds(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}${NB}s`
  const min = Math.floor(s / 60)
  if (min < 60) return `${min}${NB}min${NB}${String(s % 60).padStart(2, '0')}`
  return `${Math.floor(min / 60)}${NB}h${NB}${String(min % 60).padStart(2, '0')}`
}

/** Les seuils de `RATE_LEVELS` (model.ts), en $/h. */
const RATE_LEVELS = [7, 14, 22, 32]
const HEATS = ['calme', 'posé', 'soutenu', 'intense', 'en feu']
export const heatOf = (perHour) => HEATS[RATE_LEVELS.filter((t) => perHour >= t).length]

/** « claude-opus-5-5 » → « Opus 5.5 », « claude-sonnet-4-5-20250929 » → « Sonnet 4.5 ». */
export function modelName(id) {
  const m = String(id).replace(/^claude-/, '').replace(/-\d{8}$/, '').match(/^([a-z]+)-([\d-]+)$/)
  if (!m) return String(id)
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2].replace(/-/g, '.')}`
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0)

// ─── Lecture des rapports ccusage ───────────────────────────────────────────

/** Le jour local « AAAA-MM-JJ » d'une date, dans le fuseau donné. */
export const localDay = (date, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)

const clock = (ms, tz) => new Intl.DateTimeFormat('fr-FR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(ms))

/** Une session (`ccusage claude session`) et ses spécialistes, rattachés comme dans `sessionsOf` (model.ts). */
export function sessionInfo(row) {
  const path = String(row.projectPath ?? '').split(/[\\/]/)
  return {
    id: String(row.sessionId ?? ''),
    project: path[0] || '?',
    parent: path[2] === 'subagents' && path[1] ? path[1] : null,
    first: Date.parse(row.firstActivity) || Date.parse(row.lastActivity),
    last: Date.parse(row.lastActivity),
    cost: num(row.totalCost),
    tokens: num(row.totalTokens),
    cacheRead: num(row.cacheReadTokens),
    output: num(row.outputTokens),
    models: (Array.isArray(row.modelBreakdowns) ? row.modelBreakdowns : []).map((b) => ({ model: String(b.modelName), cost: num(b.cost) })),
  }
}

/** Les coûts par modèle d'une liste de ventilations, du plus cher au moins cher. */
function byModel(breakdowns) {
  const out = new Map()
  for (const b of breakdowns) if (b.model !== '<synthetic>') out.set(b.model, (out.get(b.model) ?? 0) + b.cost)
  return [...out].sort((a, b) => b[1] - a[1])
}

const modelLine = (pairs, total) => pairs.filter(([, c]) => c > 0).map(([m, c]) => `${modelName(m)} ${fmtCost(c)}${total > 0 ? ` (${fmtPct(c / total)})` : ''}`).join(' · ') || '—'

// ─── Durées des fichiers de relevé ──────────────────────────────────────────

const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000

/** La session d'un fichier de relevé, d'après son nom : `<session>_<heure d'ouverture>.json`. */
const sessionOfFile = (name) => name.replace(/_\d+\.json$/, '')

/**
 * L'avertissement des fichiers de relevé illisibles qui comptent pour ce récap (ceux de `isRelevant`) :
 * en cours d'écriture par leur session, ils sont relus au récap suivant.
 */
function unreadableLine(names, isRelevant) {
  const n = (names ?? []).filter(isRelevant).length
  return n ? `⚠ ${plural(n, 'fichier de relevé illisible', 'fichiers de relevé illisibles')} (en cours d'écriture ?), omis : relancer le récap.` : null
}

/** Les durées quand rien n'est relevé : « — », jamais 0. */
const noTimes = (why) => `- Temps actif — · temps API — (${why})`

/** L'intervalle [envoi, fin] d'une requête relevée (comme `spanOfRecord` de `hooks/durations.ts`). */
const spanOf = (r) => [num(r.sentAt), num(r.sentAt) + Math.max(num(r.realMs), num(r.endedAt ?? r.sentAt) - num(r.sentAt))]

/**
 * Les morceaux actifs d'une requête relevée : son intervalle sans ses attentes de l'utilisateur, sauf
 * les appels de ses spécialistes pendant ces attentes (`netSpans` de `hooks/requests.ts`).
 */
function activeSpansOf(r) {
  const [start, end] = spanOf(r)
  let pieces = end > start ? [[start, end]] : []
  for (const [from, to] of r.waits ?? []) {
    const [a, b] = [from, to ?? end]
    if (b <= a) continue
    pieces = pieces.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]].filter(([p, q]) => q > p)))
  }
  const kept = (r.busy ?? []).map(([a, b]) => [Math.max(a, start), Math.min(b, end)]).filter(([a, b]) => b > a)
  return [...pieces, ...kept]
}

/** La durée de l'union des intervalles : les chevauchements comptés une fois (`activeMs` de `hooks/requests.ts`). */
export function unionMs(spans) {
  let total = 0
  let end = -Infinity
  for (const [a, b] of spans.filter(([x, y]) => y > x).sort((x, y) => x[0] - y[0])) {
    if (b <= end) continue
    total += b - Math.max(a, end)
    end = b
  }
  return total
}

/**
 * Les moments où plusieurs fils d'une discussion travaillent en même temps, coupés à ses morceaux actifs :
 * [début, fin, fils en plus] (`parallelPieces` de `hooks/requests.ts`). Les fils : les tours du fil
 * principal, sans les attentes de leur requête, et ceux de ses spécialistes de fond.
 */
export function parallelPieces(requests, active) {
  const lanes = []
  for (const r of requests) {
    for (const span of r.turnSpans ?? []) lanes.push(...cutWaits(span, r.waits ?? []))
    for (const [a, b] of r.agentSpans ?? []) lanes.push([a, b])
  }
  const events = lanes.filter(([a, b]) => b > a).flatMap(([a, b]) => [[a, 1], [b, -1]]).sort((x, y) => x[0] - y[0] || x[1] - y[1])
  const crowded = []
  let count = 0
  let from = 0
  for (const [at, step] of events) {
    if (count >= 2 && at > from) crowded.push([from, at, count - 1])
    count += step
    from = at
  }
  const within = unionOf(active)
  const out = []
  for (const [a, b, extra] of crowded) {
    for (const [x0, y0] of within) {
      const [x, y] = [Math.max(a, x0), Math.min(b, y0)]
      if (y > x) out.push([x, y, extra])
    }
  }
  return out
}

/** Le temps gagné, entre parenthèses après le temps cumulé ; rien sous une seconde. */
const gainNote = (cumul, active) => (cumul - active >= 1000 ? ` (gagné ${fmtSeconds(cumul - active)} en parallèle)` : '')

/** Le temps gagné de morceaux parallèles : chaque fil en plus compte sa durée (`extraMs` de `hooks/requests.ts`). */
const extraMs = (pieces) => sum(pieces, ([a, b, extra]) => (b - a) * extra)

/** Un intervalle sans les attentes (fin null : jusqu'au bout). */
function cutWaits([a, b], waits) {
  let pieces = b > a ? [[a, b]] : []
  for (const [from, to] of waits) {
    const end = to ?? Infinity
    if (end <= from) continue
    pieces = pieces.flatMap(([x, y]) => (end <= x || from >= y ? [[x, y]] : [[x, from], [end, y]].filter(([p, q]) => q > p)))
  }
  return pieces
}

/** Des intervalles fusionnés, triés (`union` de `hooks/requests.ts`). */
function unionOf(spans) {
  const out = []
  for (const [a, b] of spans.filter(([x, y]) => y > x).sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1]
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

/** Le temps gagné du jour `day` d'une discussion (ses relevés `logs`) : ses morceaux parallèles coupés aux heures du jour. */
function dayExtraMs(logs, day, tz) {
  const requests = logs.flatMap((l) => l.requests ?? [])
  return sum(parallelPieces(requests, requests.flatMap(activeSpansOf)), ([a, b, extra]) => extra * sum(piecesOfDay([[a, b]], day, tz), ([x, y]) => y - x))
}

/** Les morceaux d'intervalles du jour `day` (dans le fuseau `tz`), coupés à chaque heure pile. */
function piecesOfDay(spans, day, tz) {
  const out = []
  for (const [a, b] of spans) {
    for (let start = a; start < b; ) {
      const end = Math.min(b, (Math.floor(start / HOUR_MS) + 1) * HOUR_MS)
      if (localDay(new Date(start), tz) === day) out.push([start, end])
      start = end
    }
  }
  return out
}

const requestCost = (r) => Object.values(r.models ?? {}).reduce((n, m) => n + num(m.cost), 0)
const isEstimated = (r) => Object.values(r.models ?? {}).some((m) => m.isEstimated)

/**
 * Les durées d'une liste de relevés : temps actif sans double compte, temps cumulé (la somme des temps
 * actifs de chaque discussion et de ce que ses spécialistes de fond ont travaillé en même temps), temps
 * API, requêtes, la plus chère.
 */
function durationsOf(logs) {
  const requests = logs.flatMap((l) => l.requests ?? [])
  const top = requests.reduce((best, r) => (!best || requestCost(r) > requestCost(best) ? r : best), null)
  const bySession = new Map()
  for (const l of logs) bySession.set(l.session, [...(bySession.get(l.session) ?? []), ...(l.requests ?? [])])
  const cumulMs = sum([...bySession.values()], (list) => {
    const spans = list.flatMap(activeSpansOf)
    return unionMs(spans) + extraMs(parallelPieces(list, spans))
  })
  return { activeMs: unionMs(requests.flatMap(activeSpansOf)), cumulMs, apiMs: sum(requests, (r) => num(r.apiMs)), requests: requests.length, top }
}

const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`

// ─── Rendu ──────────────────────────────────────────────────────────────────

/**
 * Le récap en Markdown, à partir des rapports déjà lus.
 * data : { now, tz, today, sessionId, isGuessed, version, isOffline, daily, sessions, blocks, projectNames, machine, others,
 *          requestLogs (fichiers de relevé lus), unreadable (noms des fichiers de relevé illisibles) }
 */
export function render(data) {
  const { now, tz, today } = data
  const names = data.projectNames ?? {}
  // Les brouillons du desktop (`scratch-workspaces`) sont réunis sous un seul nom, comme dans le panneau.
  const nameOf = (key) => (/scratch-workspaces/i.test(key) ? 'brouillons du desktop' : names[key] ?? key)
  const out = []
  const dateLabel = new Intl.DateTimeFormat('fr-FR', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(now))
  out.push(`## Récap d'usage · ${dateLabel}, ${clock(now, tz)}`)
  out.push('')
  out.push(`Coût équivalent API d'après ccusage${data.version ? ` ${data.version}` : ''}${data.isOffline ? ', prix hors ligne' : ''}. Le 💬 du bandeau vient du moteur (\`/cost\`) et peut différer un peu.`)

  // La discussion : sa ligne et celles de ses spécialistes.
  const rows = (data.sessions ?? []).map(sessionInfo)
  const logs = data.requestLogs ?? []
  // Ceux de cette discussion, et ceux du jour (la fenêtre de lecture : modifiés depuis deux jours).
  const warning = unreadableLine(data.unreadable, () => true)
  if (warning) out.push('', warning)
  const own = rows.find((r) => r.id === data.sessionId && !r.parent)
  const subs = rows.filter((r) => r.parent === data.sessionId)
  out.push('', '### Cette discussion', '')
  if (!data.sessionId) out.push('- Discussion introuvable : pas d\'identifiant de session.')
  else if (!own && !subs.length) out.push('- Pas encore d\'appel enregistré par ccusage pour cette discussion.')
  else {
    const all = [own, ...subs].filter(Boolean)
    const cost = sum(all, (r) => r.cost)
    const tokens = sum(all, (r) => r.tokens)
    const cacheRead = sum(all, (r) => r.cacheRead)
    const first = minOf(all.map((r) => r.first))
    const last = maxOf(all.map((r) => r.last))
    out.push(`- **${fmtCost(cost)}** · ${fmtTokens(tokens)} tokens${tokens > 0 ? `, dont ${fmtPct(cacheRead / tokens)} lus en cache` : ''} · sortie ${fmtTokens(sum(all, (r) => r.output))}`)
    out.push(`- ${clock(first, tz)} → ${clock(last, tz)} (${fmtDuration(last - first)}) · projet ${nameOf((own ?? subs[0]).project)}`)
    out.push(`- Modèles : ${modelLine(byModel(all.flatMap((r) => r.models)), cost)}`)
    if (subs.length) out.push(`- Dont ${subs.length} spécialiste${subs.length > 1 ? 's' : ''} de workflow : ${fmtCost(sum(subs, (r) => r.cost))}`)
    out.push(discussionTimes(logs.filter((l) => l.session === data.sessionId), tz))
    if (data.isGuessed) out.push('- ⚠ Discussion devinée (la plus récente du dossier) : l\'identifiant de session manquait.')
  }

  // Le jour sur ce poste.
  const day = []
  for (const list of Object.values(data.daily?.projects ?? {})) for (const r of Array.isArray(list) ? list : []) if (r.date === today) day.push(r)
  const dayCost = sum(day, (r) => num(r.totalCost))
  const dayTokens = sum(day, (r) => num(r.totalTokens))
  // Les durées du jour : les morceaux de requêtes de ce jour-là ; temps API et requêtes au jour de l'envoi.
  const dayLogs = logs.filter((l) => (l.requests ?? []).some((r) => piecesOfDay([spanOf(r)], today, tz).length || localDay(new Date(num(r.sentAt)), tz) === today))
  const sentToday = dayLogs.flatMap((l) => (l.requests ?? []).filter((r) => localDay(new Date(num(r.sentAt)), tz) === today))
  const dayActiveOf = (list) => unionMs(piecesOfDay(list.flatMap((l) => (l.requests ?? []).flatMap(activeSpansOf)), today, tz))
  // Le temps cumulé : la somme des temps actifs du jour de chaque discussion, avec ses spécialistes de fond en même temps.
  const dayCumulOf = (list) =>
    sum([...new Set(list.map((l) => l.session))], (session) => {
      const own = list.filter((l) => l.session === session)
      return dayActiveOf(own) + dayExtraMs(own, today, tz)
    })
  const dayTimes = dayLogs.length
    ? `- Temps actif ${fmtSeconds(dayActiveOf(dayLogs))} · temps cumulé ${fmtSeconds(dayCumulOf(dayLogs))}${gainNote(dayCumulOf(dayLogs), dayActiveOf(dayLogs))} · temps API ${fmtSeconds(sum(sentToday, (r) => num(r.apiMs)))} · ${plural(sentToday.length, 'requête')}`
    : noTimes("aucune requête relevée aujourd'hui")
  out.push('', `### Aujourd'hui${data.machine ? ` sur ${data.machine}` : ''}`, '')
  if (!day.length) out.push('- Aucun usage enregistré aujourd\'hui.')
  else {
    out.push(`- **${fmtCost(dayCost)}** · ${fmtTokens(dayTokens)} tokens`)
    out.push(dayTimes)
    out.push(`- Modèles : ${modelLine(byModel(day.flatMap((r) => (r.modelBreakdowns ?? []).map((b) => ({ model: String(b.modelName), cost: num(b.cost) })))), dayCost)}`)
    out.push('', '| Projet | Coût | Part | Tokens | Temps actif | Temps cumulé |', '|---|---:|---:|---:|---:|---:|')
    const projects = new Map()
    for (const r of day) {
      const p = projects.get(r.project) ?? { cost: 0, tokens: 0 }
      p.cost += num(r.totalCost)
      p.tokens += num(r.totalTokens)
      projects.set(r.project, p)
    }
    for (const [key, p] of [...projects].sort((a, b) => b[1].cost - a[1].cost)) {
      const projectLogs = dayLogs.filter((l) => l.project === key)
      out.push(`| ${nameOf(key)} | ${fmtCost(p.cost)} | ${dayCost > 0 ? fmtPct(p.cost / dayCost) : '—'} | ${fmtTokens(p.tokens)} | ${projectLogs.length ? fmtSeconds(dayActiveOf(projectLogs)) : '—'} | ${projectLogs.length ? fmtSeconds(dayCumulOf(projectLogs)) : '—'} |`)
    }
  }

  // Les discussions actives aujourd'hui (spécialistes rattachés à leur discussion).
  const activeToday = rows.filter((r) => localDay(new Date(r.last), tz) === today)
  const parents = new Map()
  for (const r of activeToday) {
    const id = r.parent ?? r.id
    const p = parents.get(id) ?? { id, project: r.project, first: r.first, last: r.last, cost: 0 }
    p.cost += r.cost
    p.first = Math.min(p.first, r.first)
    p.last = Math.max(p.last, r.last)
    parents.set(id, p)
  }
  const discussions = [...parents.values()].sort((a, b) => b.cost - a.cost)
  if (discussions.length) {
    out.push('', `Discussions actives aujourd'hui : ${discussions.length} (coût total de chacune, jours précédents compris)`, '')
    out.push('| Projet | Heures | Coût |', '|---|---|---:|')
    for (const d of discussions.slice(0, 5)) out.push(`| ${nameOf(d.project)}${d.id === data.sessionId ? ' (celle-ci)' : ''} | ${clock(d.first, tz)}–${clock(d.last, tz)} | ${fmtCost(d.cost)} |`)
    if (discussions.length > 5) out.push(`| … ${discussions.length - 5} autres | | ${fmtCost(sum(discussions.slice(5), (d) => d.cost))} |`)
  }

  // Le bloc de 5 h en cours.
  const block = (data.blocks?.blocks ?? []).find((b) => b.isActive && !b.isGap)
  if (block) {
    const rate = num(block.burnRate?.costPerHour)
    const end = Date.parse(block.endTime)
    const proj = block.projection ? ` · projection ${fmtCost(num(block.projection.totalCost))} à ${clock(end, tz)}` : ''
    out.push('', `Bloc de 5 h en cours (depuis ${clock(Date.parse(block.startTime), tz)}) : ${fmtCost(num(block.costUSD))} · rythme ${fmtCost(rate)}/h, ${heatOf(rate)}${proj}`)
  }

  // Les autres postes, d'après leur dernier fichier publié.
  const others = (data.others ?? []).filter((o) => o.cost > 0 || o.tokens > 0)
  if (others.length) {
    out.push('', '### Autres postes aujourd\'hui', '')
    for (const o of others) out.push(`- ${o.machine} : ${fmtCost(o.cost)} · ${fmtTokens(o.tokens)} tokens (publié à ${clock(o.updatedAt, tz)})`)
    out.push(`- **Tous les postes : ${fmtCost(dayCost + sum(others, (o) => o.cost))}** · ${fmtTokens(dayTokens + sum(others, (o) => o.tokens))} tokens`)
  }
  return out.join('\n')
}

/** La ligne des durées d'une discussion : temps actif, temps cumulé et gagné, temps API, requêtes et la plus chère ; « — » sans relevé. */
function discussionTimes(logs, tz) {
  if (!logs.length) return noTimes("pas de relevé : discussion d'avant la 0.10.0")
  const d = durationsOf(logs)
  // L'attente de la réponse de l'utilisateur (questions, plans), hors temps actif.
  const waited = sum(logs.flatMap((l) => l.requests ?? []), (r) => spanOf(r)[1] - spanOf(r)[0] - unionMs(activeSpansOf(r)))
  const top = d.top ? ` · la plus chère : ${clock(num(d.top.sentAt), tz)}, ${isEstimated(d.top) ? '≈' : ''}${fmtCost(requestCost(d.top))}` : ''
  return `- Temps actif ${fmtSeconds(d.activeMs)}${gainNote(d.cumulMs, d.activeMs) ? ` · temps cumulé ${fmtSeconds(d.cumulMs)}${gainNote(d.cumulMs, d.activeMs)}` : ''}${waited > 0 ? ` · attente de ta réponse ${fmtSeconds(waited)}` : ''} · temps API ${fmtSeconds(d.apiMs)} · ${plural(d.requests, 'requête')}${top}`
}

// ─── Récap d'une mission ────────────────────────────────────────────────────

const TITLE_LINE = /"type":"(custom|ai)-title","(?:customTitle|aiTitle)":"((?:[^"\\]|\\.)*)"/g

/** Les derniers titres d'un texte : `custom-title` (donné ou renommé) et `ai-title` (titre automatique). */
function titlesIn(text) {
  const last = { custom: null, ai: null }
  for (const m of String(text).matchAll(TITLE_LINE)) last[m[1]] = m[2]
  const decode = (s) => (s === null ? null : JSON.parse(`"${s}"`))
  return { custom: decode(last.custom), ai: decode(last.ai) }
}

/**
 * Le titre d'une session : la dernière ligne `custom-title` de sa transcription (un renommage en ajoute une),
 * sinon la dernière `ai-title`, le titre automatique qu'affiche Claude Code à une session jamais renommée.
 */
export function titleOf(text) {
  const t = titlesIn(text)
  return t.custom ?? t.ai
}

// ─── Mesure d'un transcript ─────────────────────────────────────────────────

/**
 * Le seuil de compaction d'un worker (`WORKER_COMPACT_TOKENS` de `plugins/flow-board/hooks/compaction.ts`),
 * repère « hors norme » d'un worker : à garder aligné à la main.
 */
export const WORKER_CONTEXT_TOKENS = 450_000

/** Plafond d'une taille de contexte plausible : au-delà, la valeur lue est écartée (fichier abîmé). */
const MAX_CONTEXT_TOKENS = 100_000_000

/** Les entrées qui suivent une borne de compaction où chercher la commande `/compact` (relevé du 21/11/2026). */
const COMPACT_COMMAND_WINDOW = 7

const COMPACT_COMMAND = '<command-name>/compact</command-name>'

/** Un nombre de tokens lu d'un transcript : fini, positif ou nul et plausible, sinon `null`. */
const tokensOf = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_CONTEXT_TOKENS ? v : null)

/** La taille du contexte d'une réponse du fil principal : entrée + cache lu + cache écrit ; `null` si écartée. */
function contextOf(entry) {
  if (entry.type !== 'assistant' || entry.isSidechain === true) return null
  const whole = entry.message?.usage
  if (!whole || typeof whole !== 'object') return null
  // Une réponse en plusieurs passes (un appel de l'advisor entre deux) somme leurs usages : la taille du
  // contexte est celle de sa dernière passe du fil principal (`type` « message »), pas leur somme.
  const passes = Array.isArray(whole.iterations) ? whole.iterations.filter((p) => p && typeof p === 'object' && p.type === 'message') : []
  const usage = passes.length ? passes[passes.length - 1] : whole
  const parts = [usage.input_tokens, usage.cache_read_input_tokens, usage.cache_creation_input_tokens].map((v) => (v === undefined ? 0 : tokensOf(v)))
  if (parts.some((v) => v === null)) return null
  const total = parts[0] + parts[1] + parts[2]
  return total > 0 && total <= MAX_CONTEXT_TOKENS ? total : null
}

/**
 * Une entrée de la commande `/compact` (tapée, ou envoyée par flow-board à un manager) : une entrée `user` dont
 * le texte commence par la balise de la commande. Un texte qui ne fait que la citer (le résumé de la compaction,
 * un message collé) n'en est pas une.
 */
function isCompactCommand(entry) {
  if (entry.type !== 'user' || entry.isCompactSummary === true) return false
  const content = entry.message?.content
  const text = typeof content === 'string' ? content : Array.isArray(content) && typeof content[0]?.text === 'string' ? content[0].text : ''
  return text.trimStart().startsWith(COMPACT_COMMAND)
}

/**
 * La mesure du contexte d'une discussion, d'après les lignes de son transcript (un itérable de chaînes) :
 * `{ start, max, end, compactions: [{ before, after, kind }] }`, des nombres de tokens et des genres seulement,
 * jamais le texte d'un message. La taille d'une réponse du fil principal est entrée + cache lu + cache écrit
 * (réponses des spécialistes et réponses à zéro écartées) ; départ, la première ; fin, la dernière ; maximum,
 * la plus grande, tailles « avant » des compactions comprises. Sans réponse retenue, `start`, `max` et `end`
 * valent `null` (transcript vide). Genre d'une compaction : « automatique » (déclencheur `auto`), « plugin »
 * (`manual` sans entrée de commande `/compact` dans les 7 entrées qui suivent : flow-board compacte un worker
 * sans la commande), « voulue » sinon (commande tapée, ou envoyée par flow-board à un manager, ou déclencheur
 * illisible). Une ligne illisible (la dernière d'un transcript en cours d'écriture) est sautée.
 */
export function measureTranscript(lines) {
  let start = null
  let end = null
  let max = null
  const compactions = []
  // Les compactions dont on cherche encore la commande, avec les entrées qui restent à voir.
  let pending = []
  const settle = (c) => ({ before: c.before, after: c.after, kind: c.kind })
  for (const line of lines) {
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      // Ligne coupée ou abîmée : sautée, sans recopier le message d'erreur (il cite la ligne).
      continue
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    if (pending.length) {
      // Une commande ne règle que la dernière compaction en attente : celle qu'elle a lancée.
      const settled = isCompactCommand(entry) ? pending[pending.length - 1] : null
      if (settled) settled.kind = 'voulue'
      for (const c of pending) c.left -= 1
      pending = pending.filter((c) => c.left > 0 && c !== settled)
    }
    if (entry.type === 'system' && entry.subtype === 'compact_boundary') {
      const meta = entry.compactMetadata && typeof entry.compactMetadata === 'object' ? entry.compactMetadata : {}
      const trigger = meta.trigger === 'auto' || meta.trigger === 'manual' ? meta.trigger : null
      const c = { before: tokensOf(meta.preTokens), after: tokensOf(meta.postTokens), kind: trigger === 'auto' ? 'automatique' : trigger === 'manual' ? 'plugin' : 'voulue', trigger, left: COMPACT_COMMAND_WINDOW }
      compactions.push(c)
      if (trigger === 'manual') pending.push(c)
      if (c.before !== null && (max === null || c.before > max)) max = c.before
      continue
    }
    const size = contextOf(entry)
    if (size === null) continue
    if (start === null) start = size
    end = size
    if (max === null || size > max) max = size
  }
  // Sans réponse retenue, le maximum d'une compaction seule ne fait pas une mesure.
  if (start === null) return { start: null, max: null, end: null, compactions: compactions.map(settle) }
  return { start, max, end, compactions: compactions.map(settle) }
}

/** Taille d'un bloc de lecture d'un transcript. */
const READ_CHUNK = 1 << 20

/**
 * Les lignes d'un fichier, lues par blocs depuis le début, sans charger le fichier entier en une chaîne : une
 * ligne coupée entre deux blocs (ou un caractère sur plusieurs octets) est recollée avant d'être décodée.
 */
function* fileLines(file) {
  const fd = openSync(file, 'r')
  try {
    // Les morceaux de la ligne en cours, recollés à sa fin : une ligne de plusieurs Mo n'est copiée qu'une fois.
    let parts = []
    for (;;) {
      const buf = Buffer.alloc(READ_CHUNK)
      const n = readSync(fd, buf, 0, buf.length, null)
      if (n <= 0) break
      let chunk = buf.subarray(0, n)
      let at
      while ((at = chunk.indexOf(0x0a)) !== -1) {
        parts.push(chunk.subarray(0, at))
        yield Buffer.concat(parts).toString('utf8')
        parts = []
        chunk = chunk.subarray(at + 1)
      }
      if (chunk.length) parts.push(chunk)
    }
    if (parts.length) yield Buffer.concat(parts).toString('utf8')
  } finally {
    closeSync(fd)
  }
}

/** Un nom de dossier de projet ou un id de session de ccusage qui ne sort pas de son dossier : ni séparateur, ni « . », ni « .. ». */
const SAFE_NAME = /^[A-Za-z0-9._-]+$/
const isSafeName = (s) => typeof s === 'string' && SAFE_NAME.test(s) && s !== '.' && s !== '..'

/**
 * Le chemin d'un fichier d'une session sous le dossier des projets, d'après le projet et l'id de sa ligne de
 * ccusage, ou `null` quand l'un d'eux sortirait de ce dossier. Il construit les chemins de la mesure, du dossier
 * `subagents/` et du titre d'une discussion donnée par `--discussions` ; la lecture du titre de la recherche par
 * titre ou par worktrees (comme avant le bloc « Contexte et coût ») ne passe pas par lui, et `projectPath`
 * refuse lui-même une clé de projet hors de cette forme.
 */
export function sessionPath(projectsDir, project, id, ...rest) {
  if (!isSafeName(project) || !isSafeName(id)) return null
  return join(projectsDir, project, ...(rest.length ? [id, ...rest] : [`${id}.jsonl`]))
}

/** La mesure du transcript d'une session (`measureTranscript`), ou `null` s'il est absent ou illisible. */
export function measureSession(projectsDir, info) {
  const file = sessionPath(projectsDir, info.project, info.id)
  if (!file) return null
  try {
    return measureTranscript(fileLines(file))
  } catch {
    return null
  }
}

/** Le nombre de spécialistes d'une session : les transcripts `agent-*.jsonl` de son dossier `subagents/`, listé sans être ouverts. */
export function countSpecialists(projectsDir, info) {
  const dir = sessionPath(projectsDir, info.project, info.id, 'subagents')
  if (!dir) return 0
  try {
    return readdirSync(dir).filter((f) => /^agent-.*\.jsonl$/.test(f)).length
  } catch {
    return 0
  }
}

/**
 * L'id de groupe d'un titre de worker de flow-board, lu sur le titre tel qu'écrit : « … · Groupe X · … », et
 * avant lui « … > Groupe X · … » (« › » ou « ' » avant encore). Un titre dont un ancien séparateur, le dernier,
 * est suivi d'un rôle (« … > Bug · … », « … > Groupe X · … ») est à l'ancienne forme : il se lit comme avant,
 * même quand le titre de la mission, devant, porte « · Groupe B · ». Sinon, un groupe trouvé après un ancien
 * séparateur d'abord, comme avant ; puis le premier « · » du titre (le titre de la mission, en tête, n'en porte
 * pas), suivi de « Groupe X », avec ou sans « (envoi N) », puis de « · », sauf un titre qui commence par un rôle
 * (« Bug · … », « Groupe A · … » : sans préfixe, il se lit en entier, comme flow-board le lit).
 */
const OLD_SEPARATORS = /›|â€º| > | ' /g
const OLD_WORKER_TITLE = /\s[>›']\s+Groupe\s+([A-Za-z0-9]{1,12})(?![A-Za-z0-9])/
const NEW_WORKER_TITLE = /^[^·]*?\sÂ?·\s+Groupe\s+([A-Za-z0-9]{1,12})(?![A-Za-z0-9])\s*(?:\(envoi\s+\d+\)\s*)?Â?·/
const STARTS_WITH_ROLE = /^\s*(?:groupe\s+[^\s·:,()]+(?:\s*\(envoi\s+\d+\))?|bug|pistes)\s*Â?·/i
const workerGroup = (title) => {
  const t = String(title ?? '')
  const old = t.match(OLD_WORKER_TITLE)?.[1]
  const seps = [...t.matchAll(OLD_SEPARATORS)]
  const last = seps.at(-1)
  // Un ancien titre « <mission> > <rôle> · … » : comme avant, quel que soit le titre de la mission.
  if (last !== undefined && STARTS_WITH_ROLE.test(t.slice(last.index + last[0].length))) return old
  if (old !== undefined) return old
  const dotAt = t.search(/Â?·/)
  if (seps.length > 0 && (dotAt < 0 || seps[0].index < dotAt)) return undefined
  return STARTS_WITH_ROLE.test(t) ? undefined : t.match(NEW_WORKER_TITLE)?.[1]
}

/** Le libellé d'un rôle de `--discussions` : « Manager », « Diagnostic », « Worker <id du groupe> ». */
const roleLabel = (role) => (role === 'manager' ? 'Manager' : role === 'diagnostic' ? 'Diagnostic' : `Worker ${String(role).slice('worker-'.length)}`)

/** Le rôle d'une session retrouvée sans liste de discussions : un worker (son worktree `groupe-*` ou son titre), sinon le manager. */
function roleOf(r, title) {
  const group = workerGroup(title)
  if (group) return { label: `Worker ${group}`, isWorker: true }
  if (r.project.includes(GROUP_WORKTREES)) return { label: 'Worker', isWorker: true }
  return { label: 'Manager', isWorker: false }
}

/**
 * Le bloc « Contexte et coût » d'un récap de mission : une ligne par discussion (`lines`, dans l'ordre du temps :
 * `{ label, title, isWorker, isGroupWorker, measure, specialists, cost }` : `isWorker` pour le repère de taille,
 * `isGroupWorker` (par défaut `isWorker`) pour le genre « plugin » ; puis celles d'une discussion donnée mais pas
 * retrouvée, `{ label, missing }` : « non mesurée (<raison>) », sans coût), la ligne Total, puis « Hors norme : … » ou
 * « Rien hors norme. ». `measure` : celle de `measureTranscript`, ou `null` pour un transcript absent ou illisible.
 * Hors d'un worker de groupe (`isGroupWorker`, par défaut `isWorker`), une compaction « plugin » se dit « voulue » :
 * le genre « plugin » n'est sûr que chez un worker de groupe
 * (décision du cadrage de cette mesure). Sans aucune discussion mesurée (transcript absent, illisible ou vide),
 * le total des compactions est « — » quand aucune n'est relevée, et la dernière ligne dit qu'il n'y a rien à juger,
 * sauf une compaction automatique relevée, toujours nommée.
 */
function contextBlock(lines) {
  const cell = (s) => String(s).replace(/\|/g, '\\|')
  const out = ['## Contexte et coût', 'Coût équivalent API, spécialistes compris.', '', '| Discussion | Départ | Maximum | Fin | Compactions | Coût |', '|---|---:|---:|---:|---|---:|']
  const size = (n) => (n === null ? '—' : fmtTokens(n))
  let count = 0
  let measured = 0
  const autos = []
  const big = []
  for (const l of lines) {
    const name = cell(l.title ? `${l.label} · ${l.title}` : l.label)
    if (l.missing) {
      out.push(`| ${name} | non mesurée (${l.missing}) | | | | — |`)
      continue
    }
    const cost = `${fmtCost(l.cost)}${l.specialists ? ` · ${plural(l.specialists, 'spécialiste')}` : ''}`
    const m = l.measure
    if (!m) {
      out.push(`| ${name} | non mesuré | non mesuré | non mesuré | — | ${cost} |`)
      continue
    }
    count += m.compactions.length
    for (const c of m.compactions) if (c.kind === 'automatique') autos.push(`compaction automatique à ${size(c.before)} chez ${l.label}`)
    // « plugin » n'est sûr que chez un worker de groupe, que flow-board compacte sans la commande.
    const kindOf = (c) => (c.kind === 'plugin' && !(l.isGroupWorker ?? l.isWorker) ? 'voulue' : c.kind)
    const compactions = m.compactions.length ? `${m.compactions.length} : ${m.compactions.map((c) => `${size(c.before)} → ${size(c.after)} (${kindOf(c)})`).join(', ')}` : '0'
    if (m.start === null) {
      out.push(`| ${name} | non mesurée (transcript vide) | | | ${compactions} | ${cost} |`)
      continue
    }
    measured += 1
    if (l.isWorker && m.max > WORKER_CONTEXT_TOKENS) big.push(`à ${size(m.max)} chez ${l.label}`)
    out.push(`| ${name} | ${size(m.start)} | ${size(m.max)} | ${size(m.end)} | ${compactions} | ${cost} |`)
  }
  // Sans aucune ligne retrouvée, le coût n'a pas été relevé : « — », jamais « 0 $ ».
  const costs = lines.filter((l) => !l.missing)
  out.push(`| **Total** | | | | ${measured || count ? count : '—'} | ${costs.length ? `**${fmtCost(sum(costs, (l) => l.cost))}**` : '—'} |`, '')
  const notes = [...autos, ...(big.length ? [`contexte ${big.join(' et ')} (repère : ${fmtTokens(WORKER_CONTEXT_TOKENS)} pour un worker)`] : [])]
  // Sans aucune mesure, « Rien hors norme. » dirait vérifié ce qui ne l'a pas été.
  out.push(notes.length ? `Hors norme : ${notes.join(' ; ')}.` : measured ? 'Rien hors norme.' : 'Hors norme : rien à juger, aucune discussion mesurée.')
  return out
}

const dayClock = (ms, tz) => new Intl.DateTimeFormat('fr-FR', { timeZone: tz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ms))

/** Le marqueur des dossiers de projet des worktrees d'un projet : `<clé du projet>--claude-worktrees-<nom>`. */
const WORKTREES = '--claude-worktrees-'

/** Le marqueur des dossiers de projet des worktrees de groupe : `<clé du projet>--claude-worktrees-groupe-<id>`. */
const GROUP_WORKTREES = `${WORKTREES}groupe-`

/** Un titre sans les signes que flow-board retire du titre d'un worker (`missionPrefix` de `hooks/closing.ts`). */
const bareTitle = (s) => String(s ?? '').replace(/["`$\\«»]/g, '').replace(/\s+/g, ' ').trim()

/**
 * Un titre dont « · » (ou sa forme déformée « Â· »), « › », et « ' » ou « > » précédés d'une espace et suivis d'une
 * espace ou de la fin deviennent une espace : flow-board les retire du titre de la mission dans celui d'un worker
 * (`missionPrefix`), à la fin du titre compris (« Foo ' » donne « Foo · Groupe A · … »).
 */
const withoutDot = (s) => s.replace(/Â?·|›/g, ' ').replace(/ ['>](?= |$)/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Le titre `title` relève-t-il de la mission `prefix` ? Il commence par le préfixe, ou c'est celui d'un worker
 * de flow-board, « <titre de la mission coupé à 28 signes>… · Groupe X · … », dont le début coupé
 * commence le préfixe. Le séparateur et la tête coupée se lisent sur le titre tel qu'écrit : « · », et avant lui
 * « > » (« › » jusqu'à flow-board 0.60.0, que l'app affichait « ' »). Puis le début se compare au préfixe une
 * fois « · » remplacé par une espace des deux côtés : flow-board écrit « Foo Bar · Groupe A · … » pour la
 * mission « Foo · Bar », dont les anciens workers s'appelaient « Foo · Bar > Groupe A · … ».
 */
function titleMatches(title, prefix) {
  const t = bareTitle(title)
  const p = bareTitle(prefix)
  if (!p) return false
  if (t.startsWith(p) || withoutDot(t).startsWith(withoutDot(p))) return true
  const head = t.match(/^(.+?)… (?:[>›']|Â?·) /)?.[1]
  return !!head && (p.startsWith(head) || withoutDot(p).startsWith(withoutDot(head)))
}

/** Un numéro court de mission, seul : « M » puis 1 à 5 chiffres (la forme que flow-board met devant ses titres). */
const SHORT_NUMBER = /^M\d{1,5}$/

/**
 * Une session retenue par son titre. Pour un numéro court seul (« M51 »), seulement un titre qui est ce numéro suivi
 * d'une espace (« M51 Titre », « M51 · Groupe A · … », jamais « M510 … » ni « M51 » seul), et seulement du projet
 * courant ou d'un de ses worktrees : deux projets ont chacun leur table des numéros. Le projet se juge deux fois :
 * la clé de la ligne de ccusage (`currentKey`, ou elle suivie de `--claude-worktrees-`), puis la racine du dossier
 * de la discussion (`roots[r.id]`, lue dans son transcript, worktree retiré), égale à `currentRoot` : deux dossiers
 * dont les clés se confondent (« my.app » et « my-app » donnent la même) ne sont jamais pris l'un pour l'autre.
 * Tout autre début se compare comme avant, par `titleMatches`, sans regarder le projet.
 */
function titleRetains(r, title, prefix, { currentKey, currentRoot, roots }) {
  const p = bareTitle(prefix)
  if (!SHORT_NUMBER.test(p)) return titleMatches(title, prefix)
  if (!currentKey || (r.project !== currentKey && !r.project.startsWith(`${currentKey}${WORKTREES}`))) return false
  if (!currentRoot || roots?.[r.id] !== currentRoot) return false
  return bareTitle(title).startsWith(`${p} `)
}

/** Le début donné est-il un numéro court seul (« M51 ») ? */
const isShortNumber = (prefix) => SHORT_NUMBER.test(bareTitle(prefix))

/**
 * La racine du projet d'une discussion : le premier `"cwd"` de son transcript dont la clé est celle de sa ligne de
 * ccusage, worktree retiré ; `null` sans un tel `cwd` (une discussion peut commencer ailleurs, comme `projectPath`).
 */
function rootOf(file, key) {
  let fd
  try {
    fd = openSync(file, 'r')
    const buf = Buffer.alloc(262144)
    const n = readSync(fd, buf, 0, buf.length, 0)
    for (const m of buf.toString('utf8', 0, n).matchAll(/"cwd":"((?:[^"\\]|\\.)*)"/g)) {
      const cwd = JSON.parse(`"${m[1]}"`)
      if (projectKey(cwd) === key) return resolve(cwd).replace(WORKTREE_IN_PATH, '')
    }
  } catch {
    // Transcription effacée ou illisible : pas de racine, la discussion n'est pas retenue par un numéro.
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
  return null
}

/** Une session de la mission : par son titre, ou par son dossier (worktree `groupe-*`, manager). */
const inParcours = (r, title, { prefix, worktreesKey, sessionId, currentKey, currentRoot, roots }) =>
  titleRetains(r, title, prefix, { currentKey, currentRoot, roots }) ||
  (!!worktreesKey && (r.project.startsWith(`${worktreesKey}${GROUP_WORKTREES}`) || r.id === sessionId))

/**
 * Le récap d'une mission en Markdown, spécialistes compris : les sessions dont le titre commence par `prefix`,
 * et celles des worktrees `groupe-*` du projet `worktreesKey` avec le manager `sessionId` ; ou, avec
 * `discussions` (de `attachDiscussions`), les seules lignes rattachées, sous leur rôle donné, puis une ligne
 * « non mesurée (raison) » par discussion donnée mais pas retrouvée.
 * La durée d'une session va de sa première à sa dernière activité ; son temps actif et celui de la mission
 * viennent des fichiers de relevé (`requestLogs`), sans double compte entre sessions qui tournent en même temps.
 * Il finit par le bloc « Contexte et coût » (`contextBlock`), d'après `measures` : sans mesure donnée pour une
 * session, ses colonnes de contexte disent « non mesuré ».
 * data : { tz, since, until (AAAA-MM-JJ, facultatif), prefix, worktreesKey, sessionId, sessions, titles, projectNames, requestLogs,
 *          currentKey, currentRoot (la clé et la racine du projet d'où le récap est lancé, worktree retiré) et roots
 *          ({ [id de session]: racine du projet de son transcript }) : seuls ils retiennent un numéro court seul,
 *          unreadable (noms des fichiers de relevé illisibles),
 *          measures ({ [id de session]: { measure (de `measureTranscript`, ou null), specialists (nombre) } }),
 *          discussions (facultatif : le rattachement de `--discussions`, qui remplace prefix et worktreesKey) }
 */
export function renderParcours(data) {
  const { tz } = data
  const names = data.projectNames ?? {}
  const titles = data.titles ?? {}
  const prefix = String(data.prefix ?? '').trim()
  const wt = !!data.worktreesKey
  const rows = (data.sessions ?? []).map(sessionInfo)
  // Désignée par ses discussions : les seules lignes que le rattachement a rendues, sous leur rôle.
  const given = Array.isArray(data.discussions) ? data.discussions : null
  const roles = new Map((given ?? []).filter((d) => d.row).map((d) => [d.row.id, d.role]))
  const picked = given
    ? rows.filter((r) => !r.parent && roles.has(r.id))
    : rows.filter((r) => !r.parent && inParcours(r, titles[r.id], { prefix, worktreesKey: data.worktreesKey, sessionId: data.sessionId, currentKey: data.currentKey, currentRoot: data.currentRoot, roots: data.roots }))
  const ids = new Set(picked.map((r) => r.id))
  // ccusage 20 compte déjà les spécialistes dans leur session ; une ligne `<projet>/<session>/subagents`
  // (versions plus anciennes) s'ajoute à sa session.
  const subs = rows.filter((r) => r.parent && ids.has(r.parent))
  const all = [...picked, ...subs]
  const cost = sum(all, (r) => r.cost)
  const what = given
    ? plural(given.length, 'discussion donnée', 'discussions données')
    : [prefix && `« ${prefix} »`, wt && `worktrees groupe-* de ${names[data.worktreesKey] ?? data.worktreesKey}`].filter(Boolean).join(' et ')
  const frDate = (d) => String(d).split('-').reverse().join('/')
  const period = data.until ? `du ${frDate(data.since)} au ${frDate(data.until)}` : `depuis le ${frDate(data.since)}`
  const out = [`## Récap de la mission${prefix && !given ? ' ' : ' · '}${what}`, '']
  // Les discussions données que le rattachement n'a pas retrouvées : nommées par leur rôle et le début de leur id.
  const unfound = (given ?? []).filter((d) => !d.row).map((d) => ({ label: `${roleLabel(d.role)} (${d.id.slice(0, 8)})`, missing: d.reason }))
  if (!picked.length) {
    out.push(`Aucune ${given ? 'discussion' : 'session'} retrouvée ${period}.`)
    if (given) out.push('', ...contextBlock(unfound))
    return out.join('\n')
  }
  out.push(`Coût équivalent API d'après ccusage, spécialistes compris, sessions retrouvées ${period}.`, '')
  if (wt && !prefix && !data.sessionId) out.push('- ⚠ Manager non compté : son identifiant manque.')
  out.push(`- **${fmtCost(cost)}** · ${picked.length} session${picked.length > 1 ? 's' : ''} · ${fmtTokens(sum(all, (r) => r.tokens))} tokens`)
  out.push(`- Modèles : ${modelLine(byModel(all.flatMap((r) => r.models)), cost)}`)
  const logs = (data.requestLogs ?? []).filter((l) => ids.has(l.session))
  const times = durationsOf(logs)
  // Des sessions sans relevé (d'avant la 0.10.0) : le total ne les compte pas, et le dit.
  const missing = picked.filter((r) => !logs.some((l) => l.session === r.id)).length
  const partial = missing && logs.length ? `, sans ${plural(missing, 'session')} non relevée${missing > 1 ? 's' : ''}` : ''
  out.push(logs.length ? `- Temps actif ${fmtSeconds(times.activeMs)} (sans double compte entre sessions${partial}) · temps cumulé ${fmtSeconds(times.cumulMs)}${gainNote(times.cumulMs, times.activeMs)} · temps API ${fmtSeconds(times.apiMs)} · ${plural(times.requests, 'requête')}` : noTimes("pas de relevé : sessions d'avant la 0.10.0"))
  // Seuls les fichiers des sessions de la mission comptent.
  const warning = unreadableLine(data.unreadable, (name) => ids.has(sessionOfFile(name)))
  if (warning) out.push(`- ${warning}`)
  out.push('', '| Session | Projet | Heures | Durée | Actif | Coût |', '|---|---|---|---|---:|---:|')
  const cell = (s) => String(s).replace(/\|/g, '\\|')
  for (const r of picked.sort((a, b) => a.first - b.first)) {
    // La session et ses spécialistes : heures et coût d'ensemble, comme pour la discussion du récap du jour.
    const own = [r, ...subs.filter((s) => s.parent === r.id)]
    const first = minOf(own.map((s) => s.first))
    const last = maxOf(own.map((s) => s.last))
    const ownLogs = logs.filter((l) => l.session === r.id)
    out.push(`| ${cell(titles[r.id] ?? '(sans titre)')} | ${cell(names[r.project] ?? r.project)} | ${dayClock(first, tz)} → ${dayClock(last, tz)} | ${fmtDuration(last - first)} | ${ownLogs.length ? fmtSeconds(durationsOf(ownLogs).activeMs) : '—'} | ${fmtCost(sum(own, (s) => s.cost))} |`)
  }
  // Le contexte de chaque session, d'après son transcript (`measures`, lu au lancement), et son coût.
  const measures = data.measures ?? {}
  const lines = picked.map((r) => ({
    ...(given ? { label: roleLabel(roles.get(r.id)), isWorker: roles.get(r.id) !== 'manager', isGroupWorker: roles.get(r.id).startsWith('worker-') } : roleOf(r, titles[r.id])),
    title: titles[r.id] ?? null,
    measure: measures[r.id]?.measure ?? null,
    specialists: measures[r.id]?.specialists ?? 0,
    cost: sum([r, ...subs.filter((s) => s.parent === r.id)], (s) => s.cost),
  }))
  out.push('', ...contextBlock([...lines, ...unfound]))
  return out.join('\n')
}

// ─── Entrées-sorties ────────────────────────────────────────────────────────

function npx(args) {
  return new Promise((resolve) => {
    execFile('npx', ['-y', 'ccusage@latest', ...args], {
      // Sous Windows, npx est un .cmd : il passe par le shell.
      shell: process.platform === 'win32',
      maxBuffer: 256 * 1024 * 1024,
      timeout: 240_000,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', npm_config_update_notifier: 'false', npm_config_fund: 'false' },
    }, (err, stdout, stderr) => resolve({ err, stdout: String(stdout), stderr: String(stderr) }))
  })
}

/** Un rapport ccusage en JSON ; en cas d'échec avec les prix en ligne, un second essai avec les prix embarqués. */
async function ccusage(args) {
  for (const offline of [false, true]) {
    const res = await npx([...args, ...(offline ? ['--offline'] : [])])
    if (res.err) {
      if (offline) throw new Error(`ccusage ${args.slice(0, 2).join(' ')} : ${(res.stderr || res.err.message).trim().split('\n')[0]}`)
      continue
    }
    return { json: JSON.parse(res.stdout || 'null'), isOffline: offline || /embedded pricing|failed to fetch/i.test(res.stderr) }
  }
}

const readJson = (path) => {
  try {
    // Un fichier écrit par PowerShell commence par un BOM, que JSON.parse refuse.
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

/** La transcription la plus récente du dossier courant : la discussion probable quand l'identifiant manque. */
function guessSession(projectsDir, cwd) {
  try {
    const dir = join(projectsDir, cwd.replace(/[^a-zA-Z0-9]/g, '-'))
    const files = readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    files.sort((a, b) => b.t - a.t)
    return files[0] ? files[0].f.replace(/\.jsonl$/, '') : null
  } catch {
    return null
  }
}

const projectKey = (path) => path.replace(/[^a-zA-Z0-9]/g, '-')
const lastSegment = (path) => path.split(/[\\/]/).filter(Boolean).pop() ?? null
/** Un worktree de Claude dans un chemin ; capture son nom (premier segment après `.claude/worktrees/`). */
const WORKTREE_IN_PATH = /[\\/]\.claude[\\/]worktrees[\\/]([^\\/]+).*$/
/** Longueur maximale d'un nom d'affichage de `names.json` (`LABEL_MAX` de `hooks/model.ts`). */
const LABEL_MAX = 60

/**
 * Les noms d'affichage de `names.json` : nom de dossier (sans la casse) → nom affiché, comme `parseLabels`
 * de `hooks/model.ts`.
 */
export function labelsOf(json) {
  const out = {}
  if (!json || typeof json !== 'object' || Array.isArray(json)) return out
  for (const [k, v] of Object.entries(json)) {
    const label = typeof v === 'string' ? v.trim().slice(0, LABEL_MAX) : ''
    if (k.trim() && label) out[k.trim().toLowerCase()] = label
  }
  return out
}

/**
 * Le nom de `names.json` du dossier `path`, ou `null` s'il n'en a pas ; un worktree de Claude d'un projet
 * renommé garde son nom après celui du projet (« Chambre noire · dev »).
 */
export function labelOf(path, labels) {
  const worktree = path.match(WORKTREE_IN_PATH)?.[1]
  const label = labels[(lastSegment(path.replace(WORKTREE_IN_PATH, '')) ?? '').toLowerCase()]
  if (!label) return null
  return worktree ? `${label} · ${worktree}` : label
}

/**
 * Le dossier d'un projet : un `"cwd"` de ses transcriptions dont le chemin redonne la clé. Une discussion peut
 * commencer ailleurs (un brouillon du desktop) : son premier `cwd` seul ne suffit pas.
 */
function projectPath(projectsDir, key) {
  // Une clé qui sortirait du dossier des projets (« .. », un séparateur) n'ouvre rien.
  if (!isSafeName(key)) return null
  try {
    const dir = join(projectsDir, key)
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl')).slice(0, 10)) {
      const fd = openSync(join(dir, f), 'r')
      const buf = Buffer.alloc(262144)
      const n = readSync(fd, buf, 0, buf.length, 0)
      closeSync(fd)
      for (const m of buf.toString('utf8', 0, n).matchAll(/"cwd":"((?:[^"\\]|\\.)*)"/g)) {
        const cwd = JSON.parse(`"${m[1]}"`)
        if (projectKey(cwd) === key) return cwd
      }
    }
  } catch {
    // Dossier effacé : la clé reste.
  }
  return null
}

/**
 * Le dernier titre d'une transcription (comme `titleOf`), lue par blocs depuis la fin : un renommage ajoute
 * une ligne `custom-title`, et les plus longues transcriptions font plusieurs dizaines de Mo.
 */
function readTitle(file) {
  const CHUNK = 1 << 20
  const OVERLAP = 1 << 14
  let fd
  let ai = null
  try {
    fd = openSync(file, 'r')
    const size = statSync(file).size
    const buf = Buffer.alloc(CHUNK + OVERLAP)
    for (let end = size; end > 0; end -= CHUNK) {
      // Chaque bloc déborde sur le suivant, pour ne pas couper une ligne de titre en deux.
      const start = Math.max(0, end - CHUNK)
      const n = readSync(fd, buf, 0, Math.min(end + OVERLAP, size) - start, start)
      const t = titlesIn(buf.toString('utf8', 0, n))
      if (t.custom !== null) return t.custom
      // Le titre automatique ne sert que sans `custom-title` dans toute la transcription.
      ai ??= t.ai
    }
  } catch {
    // Transcription effacée ou illisible : pas de titre.
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
  return ai
}

/** Les noms des projets publiés par ce poste dans claude-usage, et les autres postes du jour. */
function readMachines(usageDir, machine, labels, today) {
  const projectNames = {}
  const others = []
  try {
    for (const f of readdirSync(join(usageDir, 'machines')).filter((x) => x.endsWith('.json'))) {
      const file = readJson(join(usageDir, 'machines', f))
      if (!file) continue
      // Un nom publié n'est repris que si son dossier redonne la clé.
      for (const [key, p] of Object.entries(file.projects ?? {})) if (p?.name && p.path && file.machine === machine && projectKey(p.path) === key) projectNames[key] = labelOf(p.path, labels) ?? p.name
      if (file.machine === machine) continue
      const rows = (file.rows ?? []).filter((r) => r.date === today)
      others.push({ machine: String(file.machine), updatedAt: num(file.updatedAt), cost: sum(rows, (r) => num(r.cost)), tokens: sum(rows, (r) => num(r.input) + num(r.output) + num(r.cacheWrite) + num(r.cacheRead)) })
    }
  } catch {
    // Pas de clone claude-usage : ce poste seul.
  }
  return { projectNames, others }
}

/** Complète `projectNames` pour les clés sans nom publié, d'après les transcriptions. */
function nameMissing(projectNames, keys, projectsDir, labels) {
  for (const key of keys) {
    if (!key || projectNames[key]) continue
    const path = projectPath(projectsDir, key)
    projectNames[key] = (path && (labelOf(path, labels) ?? lastSegment(path))) ?? key
  }
}

/** Bornes d'une requête plausible (`parseRecord` de durations.ts) : envoyée entre 2020 et 2100, 30 jours au plus. */
const FIRST_DATE = Date.UTC(2020, 0, 1)
const LAST_DATE = Date.UTC(2100, 0, 1)
const MAX_REQUEST_MS = 30 * DAY_MS
const isFiniteIn = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

/**
 * Une requête relevée plausible : dates et durées finies et dans les bornes (un fichier édité à la main
 * ou abîmé ne doit pas faire tourner la découpe aux heures des millions de fois). Ses modèles non objets sont écartés.
 */
export function plausibleRequest(r) {
  if (!r || typeof r !== 'object') return null
  if (!isFiniteIn(r.sentAt, FIRST_DATE, LAST_DATE) || !isFiniteIn(r.realMs, 0, MAX_REQUEST_MS) || !isFiniteIn(r.apiMs, 0, Number.MAX_SAFE_INTEGER)) return null
  if (r.endedAt !== null && r.endedAt !== undefined && !isFiniteIn(r.endedAt, r.sentAt, r.sentAt + MAX_REQUEST_MS)) return null
  const models = {}
  for (const [k, m] of Object.entries(r.models && typeof r.models === 'object' ? r.models : {})) if (m && typeof m === 'object' && !Array.isArray(m)) models[k] = m
  // Les attentes et les appels pendant les attentes (`waitsOf` de durations.ts) : un intervalle impossible est écarté.
  const isIn = (v) => isFiniteIn(v, r.sentAt, r.sentAt + MAX_REQUEST_MS)
  const pairs = (v) => (Array.isArray(v) ? v.filter((p) => Array.isArray(p) && p.length === 2) : [])
  const waits = pairs(r.waits).filter(([a, b]) => isIn(a) && (b === null || (isIn(b) && b >= a)))
  const busy = pairs(r.busy).filter(([a, b]) => isIn(a) && isIn(b) && b > a)
  // Les tours du fil principal et des spécialistes de fond (`lanesOf` de durations.ts).
  const turnSpans = pairs(r.turnSpans).filter(([a, b]) => isIn(a) && isIn(b) && b > a)
  const agentSpans = pairs(r.agentSpans).filter(([a, b]) => isIn(a) && isIn(b) && b > a)
  return { ...r, models, waits, busy, turnSpans, agentSpans }
}

/** Un fichier de relevé illisible et inchangé depuis une heure n'est plus en cours d'écriture (`ABANDONED_MS` de durations.ts). */
const ABANDONED_MS = HOUR_MS

/**
 * Les fichiers de relevé des requêtes de ce poste que `wanted(nom, date de modification)` retient, et les
 * noms des fichiers illisibles récents (en cours d'écriture par leur session : relus au récap suivant).
 * Illisible depuis plus d'une heure, un fichier est laissé de côté sans avertissement.
 */
export function readRequestLogs(dir, wanted, now = Date.now()) {
  const logs = []
  const unreadable = []
  let names = []
  try {
    names = readdirSync(dir).filter((f) => f.endsWith('.json'))
  } catch {
    // Pas encore de relevé sur ce poste (avant la 0.10.0).
    return { logs, unreadable }
  }
  for (const name of names) {
    let mtimeMs = 0
    try {
      mtimeMs = statSync(join(dir, name)).mtimeMs
    } catch {
      continue
    }
    if (!wanted(name, mtimeMs)) continue
    const log = readJson(join(dir, name))
    if (log && log.schema === 1 && typeof log.session === 'string' && Array.isArray(log.requests)) logs.push({ ...log, requests: log.requests.map(plausibleRequest).filter(Boolean) })
    else if (now - mtimeMs <= ABANDONED_MS) unreadable.push(name)
  }
  return { logs, unreadable }
}

/** Le dossier de Claude Code : `CLAUDE_CONFIG_DIR` (le premier s'il y en a plusieurs, comme `claudeDir` de register.tsx), sinon `~/.claude`. */
const claudeDir = (home) => process.env.CLAUDE_CONFIG_DIR?.split(',')[0]?.trim() || join(home, '.claude')

/** Le dossier des fichiers de relevé : `stats-board/requetes` du dossier de Claude Code. */
const requestsDir = (home) => join(claudeDir(home), 'stats-board', 'requetes')

const readMachineName = (usageDir) => {
  try {
    return readFileSync(join(usageDir, '.machine'), 'utf8').trim() || null
  } catch {
    // Poste sans nom : pas de partage.
    return null
  }
}

/** La forme d'un couple de `--discussions`, citée par chaque refus. */
const DISCUSSIONS_FORM =
  'attendu : <rôle>:<id>, couples séparés par des virgules sans espace ; rôle manager, diagnostic ou worker-<id du groupe> (1 à 12 lettres ASCII ou chiffres) ; id en forme d\'uuid, ou ses 8 premiers chiffres hexadécimaux'

/** Le rôle d'un couple : `manager`, `diagnostic`, ou `worker-<id du groupe>` (la forme de `isGroupId` de flow-board). */
const DISCUSSION_ROLE = /^(?:manager|diagnostic|worker-[A-Za-z0-9]{1,12})$/

/** L'id d'un couple : un uuid entier, ou ses 8 premiers chiffres hexadécimaux, sans la casse. */
const DISCUSSION_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{8})$/i

/** Un id de session entier, en forme d'uuid. */
const SESSION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Une valeur reçue citée dans un refus, 80 signes au plus : ses caractères de contrôle C0 et C1, ses séparateurs
 * de ligne, ses invisibles et ses caractères de direction échappés en `\uXXXX`.
 */
const quoted = (s) =>
  JSON.stringify(String(s).slice(0, 80)).replace(/[\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

/**
 * La liste de `--discussions` : des couples `<rôle>:<id>` séparés par des virgules, sans espace. Un seul couple
 * hors forme refuse toute la valeur, en le nommant : aucun id hors forme n'entre jamais dans la suite.
 */
function parseDiscussions(value) {
  return value.split(',').map((pair, i) => {
    const parts = pair.split(':')
    if (parts.length !== 2 || !DISCUSSION_ROLE.test(parts[0]) || !DISCUSSION_ID.test(parts[1])) {
      throw new Error(`--discussions : couple ${i + 1} hors forme, ${quoted(pair)} (${DISCUSSIONS_FORM})`)
    }
    return { role: parts[0], id: parts[1].toLowerCase() }
  })
}

/**
 * Les options du récap d'une mission, ou `null` sans `--parcours`, `--worktrees` ni `--discussions` (récap de
 * la discussion). `--discussions` ne se combine ni avec `--parcours`, ni avec `--worktrees`, ni avec un id de
 * manager ; une forme fautive refuse toute la commande, en nommant l'argument, avant tout appel à ccusage.
 */
export function parcoursArgs(argv) {
  const out = { prefix: null, worktrees: null, since: null, until: null, sessionId: null, discussions: null }
  const unknown = []
  let isParcours = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--discussions') {
      // La valeur n'est pas rognée : une espace ou un saut de ligne la rend hors forme.
      const v = argv[++i] ?? ''
      if (!v) throw new Error(`--discussions attend une valeur (${DISCUSSIONS_FORM})`)
      if (out.discussions) throw new Error(`--discussions donnée deux fois : une seule liste (${DISCUSSIONS_FORM})`)
      out.discussions = parseDiscussions(v)
    } else if (a === '--parcours' || a === '--worktrees' || a === '--since' || a === '--until') {
      const v = (argv[++i] ?? '').trim()
      if (!v) throw new Error(`${a} attend une valeur`)
      if (a === '--parcours') out.prefix = v
      else if (a === '--worktrees') out.worktrees = v
      else if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`${a} attend une date AAAA-MM-JJ`)
      else out[a.slice(2)] = v
      if (a === '--parcours' || a === '--worktrees') isParcours = true
    } else if (/^[0-9a-f-]{36}$/i.test(a.trim())) out.sessionId = a.trim()
    else if (a.trim()) unknown.push(a)
  }
  if (out.discussions) {
    const other = out.prefix !== null ? '--parcours' : out.worktrees !== null ? '--worktrees' : out.sessionId !== null ? 'un id de manager' : null
    if (other) throw new Error(`--discussions ne se combine pas avec ${other} : la mission est désignée par ses seules discussions (${DISCUSSIONS_FORM})`)
  } else if (!isParcours) {
    // `--discussions=…` n'est pas l'option : refusé, plutôt que de rendre le récap de la discussion à la place ;
    // avec une autre option de mission, le refus d'un argument inconnu d'avant reste.
    const glued = unknown.find((a) => a.trim().toLowerCase().startsWith('--discussions'))
    if (glued !== undefined) throw new Error(`argument inconnu : ${quoted(glued)} (--discussions suivie d'une espace, puis la liste ; ${DISCUSSIONS_FORM})`)
    return null
  }
  // Un préfixe sans guillemets ou une option mal écrite (`--since=…`) changerait la mission sans rien dire.
  if (unknown.length && out.discussions) throw new Error(`argument inconnu : ${quoted(unknown[0])} (une seule valeur après --discussions ; ${DISCUSSIONS_FORM})`)
  if (unknown.length) throw new Error(`argument inconnu : ${unknown[0]} (préfixe entre guillemets, dates en « --since AAAA-MM-JJ »)`)
  return out
}

/**
 * Le rattachement des discussions données à leurs lignes de ccusage (`rows`, de `sessionInfo`) : pour chaque
 * couple, `{ role, id, row }`, ou `{ role, id, reason }` sans ligne (« id ambigu », « discussion introuvable »).
 * Un id entier désigne la ligne de cet id, un id court la seule ligne qui commence par lui ; une ligne de
 * spécialiste (`subagents`) n'est jamais une discussion. Deux couples qui désignent la même ligne n'en font
 * qu'un, sous le premier rôle donné. Sans ligne, rien n'est à ouvrir : le transcript d'une discussion ne
 * s'ouvre que par le projet et l'id de sa ligne, jamais par l'id reçu.
 */
export function attachDiscussions(discussions, rows) {
  const out = []
  const seen = new Set()
  for (const d of discussions) {
    // Seule une ligne dont l'id a lui-même la forme d'un uuid peut être rattachée : aucun autre id n'entre dans un chemin.
    const found = rows.filter((r) => !r.parent && SESSION_UUID.test(r.id) && (d.id.length === 8 ? r.id.toLowerCase().startsWith(d.id) : r.id.toLowerCase() === d.id))
    if (found.length !== 1) {
      // Deux couples du même id non retrouvé n'en font qu'un, comme deux couples d'une même ligne.
      if (seen.has(d.id)) continue
      seen.add(d.id)
      out.push({ role: d.role, id: d.id, reason: found.length ? 'id ambigu' : 'discussion introuvable' })
      continue
    }
    if (seen.has(found[0].id)) continue
    seen.add(found[0].id)
    out.push({ role: d.role, id: d.id, row: found[0] })
  }
  return out
}

async function mainParcours(opts, { home, projectsDir, tz, now }) {
  // Une mission dure souvent plusieurs semaines : 60 jours par défaut.
  const since = opts.since ?? localDay(new Date(now - 60 * DAY_MS), tz)
  const until = opts.until ? ['--until', opts.until.replace(/-/g, '')] : []
  const report = await ccusage(['claude', 'session', '--since', since.replace(/-/g, ''), ...until, '--json', '--timezone', tz])
  const sessions = report.json?.sessions ?? report.json?.session ?? []
  // La clé du projet, même lancé depuis un de ses worktrees.
  const worktreesKey = opts.worktrees ? projectKey(resolve(opts.worktrees).replace(WORKTREE_IN_PATH, '')) : null
  // Le projet courant, celui du dossier de lancement (un worktree ramené à la racine de son projet) : un numéro
  // court seul ne retient que lui. Un sous-dossier du projet n'est pas ramené à sa racine.
  const currentRoot = resolve(process.cwd()).replace(WORKTREE_IN_PATH, '')
  const currentKey = projectKey(currentRoot)
  // La racine du projet de chaque discussion au titre à numéro, lue dans son transcript (`rootOf`).
  const roots = {}

  const titles = {}
  const match = { prefix: opts.prefix, worktreesKey, sessionId: opts.sessionId, currentKey, currentRoot, roots }
  // Seuls les projets de la mission sont nommés : chaque nom manquant coûte des lectures de transcriptions.
  const keys = new Set(worktreesKey ? [worktreesKey] : [])
  // Le contexte et les spécialistes des seules sessions retenues : leur transcript (mesure) et leur dossier
  // `subagents/` ne s'ouvrent que par le projet et l'id de leur ligne de ccusage, passés par `sessionPath`. Avec
  // `--discussions`, le titre y passe aussi ; la recherche par titre ou par worktrees lit le titre comme avant ce
  // bloc, par le même projet et le même id, sans ce garde.
  const measures = {}
  // Désignée par ses discussions : seules les lignes rattachées sont lues, par leur projet et leur id de ccusage.
  const discussions = opts.discussions ? attachDiscussions(opts.discussions, sessions.map(sessionInfo)) : null
  const attached = new Set((discussions ?? []).filter((d) => d.row).map((d) => d.row.id))
  for (const s of sessions) {
    const info = sessionInfo(s)
    if (info.parent) continue
    if (discussions) {
      if (!attached.has(info.id)) continue
      // Le titre aussi passe par le garde : l'id vient de la ligne de ccusage, jamais de la liste reçue.
      const file = sessionPath(projectsDir, info.project, info.id)
      const title = file ? readTitle(file) : null
      if (title !== null) titles[info.id] = title
      if (file) keys.add(info.project)
      measures[info.id] = { measure: measureSession(projectsDir, info), specialists: countSpecialists(projectsDir, info) }
      continue
    }
    // Sans préfixe, seuls les titres des sessions des worktrees et du manager servent.
    if (!opts.prefix && !inParcours(info, null, match)) continue
    const title = readTitle(join(projectsDir, info.project, `${info.id}.jsonl`))
    if (title !== null) titles[info.id] = title
    // La racine n'est lue que pour une ligne du projet courant ou d'un de ses worktrees : un même id sous un autre
    // projet (une discussion reprise ailleurs) n'écrase jamais celle d'une ligne déjà mesurée.
    const ofCurrent = info.project === currentKey || info.project.startsWith(`${currentKey}${WORKTREES}`)
    if (ofCurrent && isShortNumber(opts.prefix) && title !== null && bareTitle(title).startsWith(`${bareTitle(opts.prefix)} `)) {
      const file = sessionPath(projectsDir, info.project, info.id)
      const root = file ? rootOf(file, info.project) : null
      if (root !== null) roots[info.id] = root
    }
    if (!inParcours(info, title, match)) continue
    keys.add(info.project)
    measures[info.id] = { measure: measureSession(projectsDir, info), specialists: countSpecialists(projectsDir, info) }
  }
  const usageDir = join(home, '.claude', 'claude-usage')
  const labels = labelsOf(readJson(join(usageDir, 'names.json')))
  const { projectNames } = readMachines(usageDir, readMachineName(usageDir), labels, localDay(new Date(now), tz))
  nameMissing(projectNames, keys, projectsDir, labels)

  // Les relevés modifiés depuis le début de la mission : ceux de ses sessions en font partie.
  const from = Date.parse(`${since}T00:00:00Z`) - DAY_MS
  const { logs, unreadable } = readRequestLogs(requestsDir(home), (_, mtimeMs) => mtimeMs >= from)
  process.stdout.write(`${renderParcours({ tz, since, until: opts.until, prefix: opts.prefix, worktreesKey, currentKey, currentRoot, roots, sessionId: opts.sessionId, discussions, sessions, titles, measures, projectNames, requestLogs: logs, unreadable })}\n`)
}

async function main() {
  const home = homedir()
  const projectsDir = join(claudeDir(home), 'projects')
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const now = Date.now()
  const parcours = parcoursArgs(process.argv.slice(2))
  if (parcours) return mainParcours(parcours, { home, projectsDir, tz, now })

  const arg = (process.argv[2] ?? '').trim()
  const today = localDay(new Date(now), tz)
  // Une discussion commencée il y a quelques jours reste trouvée : les sessions sont prises sur 7 jours.
  const since = localDay(new Date(now - 7 * DAY_MS), tz).replace(/-/g, '')
  const base = ['--json', '--timezone', tz]

  const isValid = /^[0-9a-f-]{36}$/i.test(arg)
  const sessionId = isValid ? arg : guessSession(projectsDir, process.cwd())

  // Le premier rapport installe ccusage dans le cache de npx ; les suivants partent ensemble.
  const daily = await ccusage(['claude', 'daily', '--since', today.replace(/-/g, ''), '--instances', '--breakdown', ...base])
  const [sessions, blocks, version] = await Promise.all([
    ccusage(['claude', 'session', '--since', since, ...base]),
    ccusage(['claude', 'blocks', '--active', ...base]).catch(() => null),
    npx(['--version']).then((r) => r.stdout.match(/\d+\.\d+\.\d+/)?.[0] ?? null),
  ])

  // Les noms des projets, et les autres postes publiés dans claude-usage.
  const usageDir = join(home, '.claude', 'claude-usage')
  const machine = readMachineName(usageDir)
  const labels = labelsOf(readJson(join(usageDir, 'names.json')))
  const { projectNames, others } = readMachines(usageDir, machine, labels, today)
  const keys = new Set(Object.keys(daily.json?.projects ?? {}))
  for (const s of sessions.json?.sessions ?? []) keys.add(String(s.projectPath ?? '').split(/[\\/]/)[0])
  nameMissing(projectNames, keys, projectsDir, labels)
  // Les relevés de cette discussion, et ceux modifiés depuis deux jours (la journée en cours).
  const { logs, unreadable } = readRequestLogs(requestsDir(home), (name, mtimeMs) => (!!sessionId && name.startsWith(`${sessionId}_`)) || mtimeMs >= now - 2 * DAY_MS)

  process.stdout.write(`${render({
    now,
    tz,
    today,
    sessionId,
    isGuessed: !isValid && !!sessionId,
    version,
    isOffline: daily.isOffline || sessions.isOffline,
    daily: daily.json,
    sessions: sessions.json?.sessions ?? sessions.json?.session ?? [],
    blocks: blocks?.json,
    projectNames,
    machine,
    others,
    requestLogs: logs,
    unreadable,
  })}\n`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    process.stderr.write(`Récap impossible : ${err?.message ?? err}\n`)
    process.exit(1)
  })
}
