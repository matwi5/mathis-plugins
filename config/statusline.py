"""Claude Code statusLine renderer.

Reads the JSON payload Claude Code pipes on stdin and prints a compact
one-line status: dir | model (effort) | exp | ctx % | 5h % | wk % | Fable wk %.

exp is the server-side experiment ID that Claude Code caches per model in
~/.claude.json (clientDataCacheSlots[].data.atis) and forwards as the
x-cc-atis request header: its first 3 characters in yellow, or "exp:none"
dimmed when the newest CLI slot of the model has none. Nothing shows when the
file, the slot or a field is missing.

The 5-hour quota shows only from 1 % used. The Ultra plan has no 5-hour limit:
Claude Code then omits the window or reports it near 0 %, and neither the payload nor
~/.claude.json names an Ultra plan (checked on Claude Code 2.1.316). Pro and
Max, which keep the limit, see it again as soon as it reaches 1 %.

model (effort) is what the main-thread request in flight, or the last one,
really used when the flow-board mod rewrote it (a framing sent on Fable 5.2
medium from an Opus 5.5 high session): the mod records it in its session
registry, ~/.claude/flow-board/agents/<session>.json, under main.sent, with
the session setting it was sent under, as the request starts. It shows only
while the payload's model.id and effort.level are still that setting, the
model name only when it differs from the session's or the payload has no
display name (the display name, such as "Opus 5.5 (1M context)", stays
otherwise); a /model or /effort typed
since (the mod then records the new setting without an effort), an
unreadable or missing record, an effort that is not a known level, or a
record of another session shows the session setting, as before.

Fable shows its own weekly quota after the all-models one (📅): the payload
has only seven_day, so the share comes from the claude.ai usage endpoint that
/usage reads (undocumented, checked on 19/12/2026), in its "limits" list: the
"weekly_scoped" entry whose scope_key is "fable". The OAuth access token is
read from ~/.claude/.credentials.json, never written nor refreshed, and the
call is skipped when the file says it has expired, and no redirect is
followed, so the token goes nowhere else (no Keychain fallback:
the Keychain entry returned nothing on the Mac, and tests must not reach it). Every
session renders this bar each minute, so the answer is kept in
~/.claude/cache/statusline-usage.json: one call at most every 5 minutes,
failures included, booked in the file before the call (no call when it
cannot be written), a 2-second timeout, and the last value shown while it is
under 30 minutes old. Nothing shows without a token, an answer or the entry.
"""

import json
import os
import re
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timedelta, timezone

# Force UTF-8 on stdout (Windows defaults to cp1252 which chokes on block chars).
try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def dig(obj, path, default=None):
    for key in path:
        if not isinstance(obj, dict) or key not in obj or obj[key] is None:
            return default
        obj = obj[key]
    return obj


FULL = "█"
EMPTY = "░"

RESET = "\033[0m"


def _color(v):
    if v is None:
        return "\033[90m"  # grey
    if v < 50:
        return "\033[32m"  # green
    if v < 80:
        return "\033[33m"  # yellow
    return "\033[31m"      # red


def _num(data, path):
    v = dig(data, path)
    if v is None:
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def bar(value, step=5):
    """step = percent per block; width = 100/step blocks."""
    width = 100 // step
    if value is None:
        return f"{_color(None)}{EMPTY * width}{RESET}"
    p = max(0.0, min(100.0, float(value)))
    filled = min(int(p // step), width)
    chars = FULL * filled + EMPTY * (width - filled)
    return f"{_color(p)}{chars}{RESET}"


def label(tag, value, step=5):
    pct_str = f"{value:2.0f}%" if value is not None else "--%"
    return f"{tag} {bar(value, step)} {pct_str}"


def last_sunday(year, month):
    if month == 12:
        d = datetime(year, 12, 31, tzinfo=timezone.utc)
    else:
        d = datetime(year, month + 1, 1, tzinfo=timezone.utc) - timedelta(days=1)
    while d.weekday() != 6:
        d -= timedelta(days=1)
    return d


def paris_time_now():
    now_utc = datetime.now(timezone.utc)
    y = now_utc.year
    dst_start = last_sunday(y, 3).replace(hour=1)
    dst_end = last_sunday(y, 10).replace(hour=1)
    offset_h = 2 if dst_start <= now_utc < dst_end else 1
    return (now_utc + timedelta(hours=offset_h)).strftime("%H:%M")


def experiment(model_id):
    """Indicator of the cached experiment ID for this model, or "" if unknown."""
    if not model_id:
        return ""
    if model_id.endswith("[1m]"):
        model_id = model_id[: -len("[1m]")]
    try:
        with open(os.path.join(os.path.expanduser("~"), ".claude.json"), encoding="utf-8") as f:
            conf = json.load(f)
    except Exception:
        return ""
    org = dig(conf, ["oauthAccount", "organizationUuid"])
    slots = conf.get("clientDataCacheSlots") if isinstance(conf, dict) else None
    if isinstance(slots, dict):
        slots = list(slots.values())
    if not org or not isinstance(slots, list):
        return ""
    matching = [
        s for s in slots
        if isinstance(s, dict)
        and s.get("model") == model_id
        and s.get("entrypoint") == "cli"
        and s.get("org") == org
        and isinstance(s.get("at"), (int, float))
    ]
    if not matching:
        return ""
    newest = max(matching, key=lambda s: s["at"])
    atis = dig(newest, ["data", "atis"])
    if isinstance(atis, str) and atis:
        return f"\033[33mexp:{atis[:3]}{RESET}"
    return f"\033[2mexp:none{RESET}"


def model_name(model_id):
    """Display name of a model id: "Fable 5.2" for claude-fable-5-2 (a dated or
    [1m] suffix left out) and for the mod's "fable" alias, "Opus 5.5" for the
    mod's "opus" alias (its return to Opus after the framing; OPUS_APP_ID of
    flow-board's effort.ts, to update with it); None otherwise."""
    if model_id == "fable":
        return "Fable 5.2"
    if model_id == "opus":
        return "Opus 5.5"
    m = re.match(r"^claude-([a-z]+)-(\d{1,2})-(\d{1,2})(?!\d)", model_id) if isinstance(model_id, str) else None
    return f"{m.group(1).capitalize()} {m.group(2)}.{m.group(3)}" if m else None


EFFORT_LEVELS = ("low", "medium", "high", "xhigh", "max")


def sent_setting(data):
    """(model, effort) of the last main-thread request as flow-board sent it,
    or None: no session id, no readable record of this session, or a record
    taken under another setting than the payload's (see the module docstring)."""
    sid = data.get("session_id")
    if not isinstance(sid, str) or not sid:
        return None
    slug = re.sub(r"[^a-z0-9_-]+", "-", sid.lower()).strip("-")
    if not slug:
        return None
    path = os.path.join(os.path.expanduser("~"), ".claude", "flow-board", "agents", f"{slug}.json")
    try:
        with open(path, encoding="utf-8") as f:
            reg = json.load(f)
    except Exception:
        return None
    if not isinstance(reg, dict) or reg.get("session") != sid:
        return None
    sent = dig(reg, ["main", "sent"])
    session = sent.get("session") if isinstance(sent, dict) else None
    if not isinstance(session, dict):
        return None
    if session.get("model") != dig(data, ["model", "id"]) or session.get("effort") != dig(data, ["effort", "level"]):
        return None
    name = model_name(sent.get("model"))
    effort = sent.get("effort")
    if name is None or effort not in EFFORT_LEVELS:
        return None
    return name, effort


USAGE_URL = "https://api.anthropic.com/api/oauth/usage"
USAGE_TTL = 300        # seconds between two calls, failed ones included
USAGE_MAX_AGE = 1800   # seconds a successful answer is still shown
USAGE_TIMEOUT = 2      # seconds


def _number(v):
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    return float(v)


def fable_percent(usage):
    """Fable's share of its weekly quota in a usage answer, or None."""
    limits = usage.get("limits") if isinstance(usage, dict) else None
    if not isinstance(limits, list):
        return None
    for item in limits:
        if isinstance(item, dict) and item.get("kind") == "weekly_scoped" and item.get("scope_key") == "fable":
            v = _number(item.get("percent_precise"))
            return v if v is not None else _number(item.get("percent"))
    return None


def read_token(home, now):
    """The OAuth access token of ~/.claude/.credentials.json, or None when it
    is missing, unreadable or past its expiresAt (milliseconds)."""
    try:
        with open(os.path.join(home, ".claude", ".credentials.json"), encoding="utf-8") as f:
            oauth = json.load(f).get("claudeAiOauth")
    except Exception:
        return None
    if not isinstance(oauth, dict):
        return None
    token = oauth.get("accessToken")
    if not isinstance(token, str) or not token:
        return None
    expires = _number(oauth.get("expiresAt"))
    if expires is not None and expires / 1000 <= now:
        return None
    return token


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """urllib copies the Authorization header into a redirect, whatever its
    host or scheme: a redirect becomes an error, so the token never leaves
    the endpoint."""

    def redirect_request(self, *args, **kwargs):
        return None


def fetch_usage(token, url=USAGE_URL, timeout=USAGE_TIMEOUT):
    """The usage endpoint's answer, or None on any failure, a redirect included."""
    req = urllib.request.Request(url, headers={
        "Authorization": "Bearer " + token,
        "anthropic-beta": "oauth-2025-04-20",
    })
    try:
        with urllib.request.build_opener(_NoRedirect).open(req, timeout=timeout) as resp:
            data = json.load(resp)
    except Exception:
        return None
    return data if isinstance(data, dict) else None


def _write_cache(path, cache):
    """Atomic write: several sessions refresh the same file. True once written."""
    tmp = None
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".statusline-usage-")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(cache, f)
        os.replace(tmp, path)
        tmp = None
        return True
    except Exception:
        return False
    finally:
        if tmp:
            try:
                os.remove(tmp)
            except OSError:
                pass


def fable_weekly(home=None, now=None, fetch=fetch_usage):
    """Fable's weekly quota in percent, from the cache, refreshed when it is
    over USAGE_TTL old and a token is there; None when unknown."""
    home = home or os.path.expanduser("~")
    now = time.time() if now is None else now
    path = os.path.join(home, ".claude", "cache", "statusline-usage.json")
    try:
        with open(path, encoding="utf-8") as f:
            cache = json.load(f)
    except Exception:
        cache = {}
    if not isinstance(cache, dict):
        cache = {}
    tried = _number(cache.get("tried_at"))
    if tried is None or not 0 <= now - tried < USAGE_TTL:
        token = read_token(home, now)
        # The attempt is booked before the call, so that the other sessions
        # skip it meanwhile; no call when the booking cannot be written,
        # or every render of every session would call.
        cache = {"tried_at": now, "ok_at": cache.get("ok_at"), "fable": cache.get("fable")}
        if token and _write_cache(path, cache):
            usage = fetch(token)
            if usage is not None:
                cache = {"tried_at": now, "ok_at": now, "fable": fable_percent(usage)}
                _write_cache(path, cache)
    ok_at = _number(cache.get("ok_at"))
    fable = _number(cache.get("fable"))
    if ok_at is None or fable is None or not 0 <= now - ok_at < USAGE_MAX_AGE:
        return None
    return fable


def main():
    try:
        data = json.load(sys.stdin)
    except Exception:
        data = {}

    cwd = dig(data, ["workspace", "current_dir"]) or data.get("cwd") or ""
    dir_name = os.path.basename(cwd.rstrip("/\\")) if cwd else ""

    model = dig(data, ["model", "display_name"]) or ""
    if model.startswith("Claude "):
        model = model[len("Claude "):]
    effort = dig(data, ["effort", "level"])
    sent = sent_setting(data)
    if sent is not None:
        # The name only when another model was sent: an unchanged one keeps the
        # payload's display name ("Opus 5.5 (1M context)"); the effort apart.
        if not model or sent[0] != model_name(dig(data, ["model", "id"])):
            model = sent[0]
        effort = sent[1]
    if model and effort:
        model = f"{model} ({effort})"

    ctx = _num(data, ["context_window", "used_percentage"])
    five = _num(data, ["rate_limits", "five_hour", "used_percentage"])
    week = _num(data, ["rate_limits", "seven_day", "used_percentage"])
    try:
        fable = fable_weekly()
    except Exception:
        fable = None

    parts = [
        f"\033[1;36m{dir_name}{RESET}" if dir_name else "",
        f"\033[35m{model}{RESET}" if model else "",
        experiment(dig(data, ["model", "id"])),
        label("🧠", ctx, step=5),
        label("⏱️", five, step=10) if five is not None and five >= 1 else "",
        label("📅", week, step=10),
        label("Fable", fable, step=10) if fable is not None else "",
    ]
    print(" | ".join(p for p in parts if p))


if __name__ == "__main__":
    main()
