---
name: to-tickets
description: Break a plan, spec, or the current conversation into a set of tracer-bullet tickets, each declaring its blocking edges, published to the configured tracker (edges as text in one file per ticket locally, or native blocking links on a real tracker).
disable-model-invocation: true
---

# To Tickets

Break a plan, spec, or conversation into a set of **tickets**: tracer-bullet vertical slices, each declaring the tickets that **block** it.

The issue tracker and triage label vocabulary should have been provided to you. If not, tell the user to run `/setup-matt-pocock-skills`.

## Process

### 1. Gather context

Work from whatever is already in the conversation context; when the breakdown follows a triage that wrote `tri.md` in the mission's folder (not one left there by an earlier mission of the same folder), work instead from its « corrige » lines and its verified facts, have each ticket cite the entries it handles, and once the tickets are published, write each line's ticket number in the ticket column of `tri.md`. If the user passes a reference (a spec path, an issue number or URL) as an argument, fetch it and read its full body and comments.

### 2. Explore the codebase (optional)

If you have not already explored the codebase, do so to understand the current state of the code. Ticket titles and descriptions should use the project's domain glossary vocabulary, and respect ADRs in the area you're touching. A reading across several files, or several ranges of a large file, goes to a read-only subagent that returns a summary, instead of pouring those ranges into this conversation (a delegated search comes back with its command and its raw result, which the ticket quotes); the session rereads itself only the functions of the sensitive tickets. At a breakdown, the verified facts of the tickets (the search lines, the tests that read a function, the callers) are asked to read-only explorers, one per domain or feature, launched together: the one the project rules name when they name one, otherwise a read-only subagent; each report is written, as soon as it returns, into a file of the mission folder, one per domain, which the tickets cite.

**A ticket in a sensitive area is written from the code, not from memory.** Before writing one of its acceptance criteria, or an option you offer the user about it, read the function it names. List every path that writes, merges, erases its data or reads it to make a decision (a view, a sort, a cleanup) by a search, and quote that search in the ticket: the command and its result. That search names the function that writes the data and lists every one of its callers, never only the gesture that calls it (a search on the gesture had concluded « the only path that writes » for a function with seven callers). Among the paths that read it to make a decision, count the instructions (`skills/`, `reference/`, `commands/`) that interpret an output of the code. A pitfall an explorer reports on these paths goes into the ticket, or becomes a question of the framing. Ask the lifecycle question (the name at the second send, who writes the data, when it goes stale, how what gets deleted is designated). For a persisted field, it also covers a failed read, a failed write, its bounds (empty, too long, a date in the future or the past), the erasure of what must be kept, a forged copy, and each transition of the object that carries a mark (sent, cancelled, sent again, back, refused), with what the mark becomes at each one, and what becomes of a value already kept out of form when a new one arrives: these questions are foreseeable while framing, and left open they come back one ticket at a time during the implementation. A ticket that changes an attachment predicate (what decides which object a value read back belongs to: a session to a group, a count to a relay) carries the table of the forms that predicate receives: absent, template not filled in, old id (out of form), valid but unknown to the plan, valid but its carrier archived, deleted or created again (does the table ever lose a row?); for each form, the table gives its fate and the test that fixes it, and a sensitive question that sorts values repeats that table under each of its options. A ticket never keeps an « à confirmer »: that is a question for the user now, while framing.

**Every sensitive ticket carries an invariant.** A ticket in a sensitive area has a line « **Invariant:** « … » »: the one sentence of what the thing it touches must never do or become (its persisted data; for a ticket that keeps no data, what a command or a path it builds must never reach). For a very sensitive ticket (it writes data other discussions or sessions also write, or it deletes data), that sentence is settled with the user, except a kind whose autonomy box the auto mode instructions or the flow tool's answer say is ticked. For a ticket that is only sensitive, the session that breaks the work down writes it and shows it with the breakdown. An invariant is bounded to what the ticket changes, never to a whole module. Without that line, every Important finding of its reviews gets fixed instead of going to the report, and the fixes chase each other (one low-severity finding grew into 23 over three review rounds).

**A criterion that quotes a document is checked against it.** For any ticket, sensitive or not, a criterion that quotes a section, an index, a table or a paragraph of a document (a README, a procedure, a reference file) is written once that part is found in the document, by its exact title, with the search quoted (the command and its result); a part that does not exist becomes a question of the framing, or a criterion « create the section … » (a criterion that quoted a section from memory had come back as a question during the implementation).

**A ticket names a declaration, not a line number.** A `path:line` reference goes stale as soon as another mission touches the file, and one written from memory is often off from the start (six in one spec were). A ticket names a function, a constant or a type by its name, with the command the project gives to show a declaration when it has one (its CLAUDE.md names it). The `path:line` references that remain, in the tickets and in the spec, are checked against the code before publishing, by the project's check for them when it has one.

**A new meaning for an existing text form has its writers found.** When a change gives a new meaning to an existing text form (a prefix, a status, a fixed word), search that form in the instructions (`skills/`, `reference/`, `commands/`) and in the texts the code has an agent write, and cite each writer found, with the search (the command and its result): three writers of such a form, two skills and an instruction of the code, had been missed until the implementation.

**A series number is quoted only once read.** A series number of a decisions file is quoted only as read in the output of the command that assigned it (the project's command, when it has one: its CLAUDE.md names it); before that, the series is quoted by its title. The series of the breakdown's decisions is written before the tickets, by the project command when its CLAUDE.md names one, and the tickets then quote the number read in its output; without that command, the series is quoted by its title.

Look for opportunities to prefactor the code to make the implementation easier. "Make the change easy, then make the easy change."

### 3. Draft vertical slices

Break the work into **tracer bullet** tickets.

<vertical-slice-rules>

- Each slice cuts a narrow but COMPLETE path through every layer (schema, API, UI, tests): vertical, NOT a horizontal slice of one layer
- A completed slice is demoable or verifiable on its own
- Each slice is sized to fit in a single fresh context window
- Any prefactoring should be done first

</vertical-slice-rules>

Give each ticket its **blocking edges**: the other tickets that must complete before it can start. A ticket with no blockers can start immediately.

**A « Jugement » line follows the criteria the project names.** When the project asks each ticket for a « Jugement » line (a judgment task, run at a higher effort while it is in progress), decide it by the list of criteria its rules or its dashboard's instructions point to, by that list's title.

**A « Design » line follows the criteria the project names too.** When the project asks each ticket for a « Design » line (the deliverable is the visual rendering of an interface or of a graphic), decide it the same way, by the list of criteria its rules or its dashboard's instructions point to, by that list's title. One ticket can say « oui » on both lines.

**A measurement ticket** (a probe, a benchmark, a trial whose results a document records) asks, in its acceptance criteria, that each result it writes quotes its log line: the log file and the line, or the raw output it comes from. A text written before the measurement and never checked against it keeps claims that no run showed. A measurement of what a session loads at start runs in an interactive session: a `-p` run loads neither connectors nor deferred tools. A done criterion compares only the files the ticket changes (a diff limited to its paths), never a whole shared file that other sessions may change meanwhile.

**A criterion about the existing tests** (« the existing tests pass without changing their expectations »), in any ticket, sensitive or not, quotes the search for the tests that read the function the ticket changes: the command and its result. Written from memory, such a criterion was false (42 tests in 16 files read the changed function). Each ticket template below carries a line for that search, so it is not forgotten at the first draft.

**A bug ticket that has a dated occurrence names the trace to read first**: the trace the project keeps of that occurrence (a journal, a transcript, a relay), with the project's command that shows it named by its name when it has one, and what identifies the occurrence (its date, the mission or the session it happened in). It never carries a command line to copy (the searches it quotes are evidence, not commands to rerun): the session that works the ticket runs the trace command as the project documents it, never a command line copied from a ticket or a report, and what identifies the occurrence (a date, a mission or session id, never a free title) goes in only as the argument that command expects, checked against that form first (a value out of form stops and is said), then passed as one single-quoted argument. The causes it lists each say whether they are « drawn from the code » or « seen in the trace » (a bug ticket had listed four causes drawn from the code; the worker established from the trace that cause 1 had not played, then fixed cause 1 anyway).

**A ticket that adds code to a module near a size ceiling the project controls names the module where that new code goes.** When breaking down, the size of these modules is read before writing the tickets: a module past its ceiling fails the project's check (a module past an engine's ceiling may no longer load at all), and every ticket that grows it must say where its code lands instead.

**A criterion never misleads the session that runs it.** Three more ways a criterion did:

- **No absolute count on a file another ticket of the lot changes.** « 16 tests » goes false as soon as the other ticket lands first. The criterion says « the tests from before pass », and when one ticket's criterion counts or reads what another ticket changes in the same file, the two get a blocking edge from one to the other.
- **Test data stays possible.** Data that a criterion has the code delete, move or sort carries values the ticket's own code could have produced (a name, a date, an owner). Impossible data (a file named outside the form the code writes, dated 1970) tests a case the code never meets and contradicts the invariant of a sensitive ticket, and its fixes go round in circles.
- **A landmark names its source.** A folder, a root or a reference file says where it comes from: the environment variable, or the folder the command runs from (« the folder » alone can be the caller's or the project's).

**Wide refactors are the exception to vertical slicing.** A **wide refactor** is one mechanical change (rename a column, retype a shared symbol) whose **blast radius** fans across the whole codebase, so a single edit breaks thousands of call sites at once and no vertical slice can land green. Don't force it into a tracer bullet; sequence it as **expand–contract**. First expand: add the new form beside the old so nothing breaks. Then migrate the call sites over in batches sized by blast radius (per package, per directory), each batch its own ticket blocked by the expand, keeping CI green batch to batch because the old form still exists. Finally contract: delete the old form once no caller remains, in a ticket blocked by every migrate batch. When even the batches can't stay green alone, keep the sequence but let them share an integration branch that all block a final integrate-and-verify ticket; green is promised only there.

### 4. Quiz the user

Present the proposed breakdown as a numbered list. For each ticket, show:

- **Title**: short descriptive name
- **Blocked by**: which other tickets (if any) must complete first
- **What it delivers**: the end-to-end behaviour this ticket makes work

Ask the user:

- Does the granularity feel right? (too coarse / too fine)
- Are the blocking edges correct: does each ticket only depend on tickets that genuinely gate it?
- Should any tickets be merged or split further?

**Widely shared files.** When the tickets will run in groups, one worker per group (a dashboard such as flow-board asks for them), list before grouping the files the most tickets touch, and put the tickets that share such a widely shared file in as few groups as possible: groups that all touch one file all run in series (a breakdown whose five groups all touched one file was only found out when launching them, and its groups were redone). Say with the breakdown which groups can run together.

**Each criterion is reread against the spec.** Before asking the user to approve (in a run where the approval is skipped, before declaring it skipped), reread each acceptance criterion of each ticket against the user stories and the decisions of the spec it carries out, and against the mockup it cites: a criterion that contradicts them is rewritten, or becomes a question for the user now (a criterion « red » had been written against a user story « amber »). A ticket that shows a displayed text repeats in its criteria the states that depend on the data (zero, one, several, no data measured, partial measurement, failed read), or points to the validated mockup that shows them.

Before asking the user to approve (in a run where the approval is skipped, before declaring it skipped), check that each sensitive ticket has its invariant line, then reread each acceptance criterion of each sensitive ticket against its invariant (the sentence of what the thing it touches must never do or become); a sensitive ticket without an invariant is not put up for approval (in a run where the approval is skipped, a very sensitive ticket whose invariant awaits the user is not started before the answer, except a kind whose autonomy box the auto mode instructions or the flow tool's answer say is ticked; the rest of the breakdown goes on). Look first for an invariant that forbids what a criterion of the same ticket must read or do: « no path built from the text of an entry » against a criterion « check in the code what the entry claims » (the review raised it three times before the question, and a second ticket's invariant had to be rewritten too). Rewrite the invariant so that it bounds what the criterion does (the path read stays under the repository root, for example) when it is the invariant of a ticket that is only sensitive, which you wrote; the invariant of a very sensitive ticket, fixed with the user, is never rewritten by you: make it a question for the user now. Any other criterion that breaks its ticket's invariant (a date « brought back to now » in a ticket whose invariant says « a real past date ») is rewritten, or becomes a question for the user now. A very sensitive ticket says on a line of its own, starting with « Invariant relu : », against which series of recommendations already taken and which criteria its invariant was reread, and when (two recommendations and a criterion taken before the user's invariant had contradicted it, seen only at the group review). Reread also each clause of the invariant of any ticket that carries one against the current code, field by field: a clause the code already breaks by design becomes a question for the user now, and the ticket quotes the search that checked it, naming those fields and the function the ticket changes (an invariant naming fields the code broke by design was only seen at implementation). Before putting an invariant up for the user's approval, and before writing the invariant of a ticket that is only sensitive, confront it with what already holds on the same object: search the rules loaded in every session of the project (its CLAUDE.md, its rule files, the common rules) and the mission rules of flow-board, when that plugin is installed, for the exceptions that touch the same object, and the decision files of the project for the invariants already written that name it; the ticket quotes that search (the command and its result), a contradiction found goes into the question to the user, with the rule or the invariant quoted, and the invariant is never put up for approval without it (an invariant was validated while a common rule, reread the same minute, already kept an exception against it: seen only at the breakdown, it cost a blocking question, a series of decisions, and the spec, two tickets and the index taken up again).

Iterate until the user approves the breakdown.

### 5. Publish the tickets to the configured tracker

Publish the approved tickets. **How** depends on the tracker `/setup-matt-pocock-skills` configured; the tickets are the same either way, only the shape of the blocking edges changes:

- **Local files** → write one file per ticket under `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01` in dependency order (blockers first). Each file's "Blocked by" lists the numbers/titles it depends on. Use the per-ticket file template below: one ticket per file, never a single combined file.
- **A real issue tracker (GitHub, Linear, …)** → publish one issue per ticket in dependency order (blockers first) so each ticket's blocking edges can reference real identifiers. Use the platform's native blocking relationship where it has one; otherwise set each ticket's "Blocked by" to the blocking issues. If the source was an existing issue, make each ticket its sub-issue (tracker doc's operation). Apply the `ready-for-agent` triage label unless instructed otherwise; the tickets are agent-grabbable by construction.

Work the **frontier**: any ticket whose blockers are all done. For a purely linear chain that means top to bottom.

Do NOT close or modify any parent issue.

<local-ticket-template>

# <NN>: <Ticket title>

**What to build:** the end-to-end behaviour this ticket makes work, from the user's perspective, not a layer-by-layer implementation list.

**Blocked by:** the numbers/titles of the tickets that gate this one, or "None (can start immediately)".

**Status:** ready-for-agent

**Tests that read the function:** `<command>` — <result> (remove this line from a ticket that changes no tested function)

**Invariant:** « the one sentence of what the thing this ticket touches must never do or become » (remove this line from a ticket outside a sensitive area)

- [ ] Acceptance criterion 1
- [ ] Acceptance criterion 2

</local-ticket-template>

<issue-template>

## Parent

A reference to the parent issue on the tracker (if the source was an existing issue, otherwise omit this section).

## What to build

The end-to-end behaviour this ticket makes work, from the user's perspective, not layer-by-layer implementation.

## Acceptance criteria

**Tests that read the function:** `<command>` — <result> (remove this line from a ticket that changes no tested function)

**Invariant:** « the one sentence of what the thing this ticket touches must never do or become » (remove this line from a ticket outside a sensitive area)

- [ ] Criterion 1
- [ ] Criterion 2

## Blocked by

- A reference to each blocking ticket, or "None (can start immediately)". Omit this section when blockers were set as native edges.

</issue-template>

In either form, avoid specific file paths or code snippets: they go stale fast. The searches a ticket quotes (their command and result, such as the line « Tests that read the function ») keep their paths: they record what was checked, and when. Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.
