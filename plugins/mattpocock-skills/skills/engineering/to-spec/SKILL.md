---
name: to-spec
description: "Turn the current conversation into a spec and publish it to the project issue tracker: no interview, just synthesis of what you've already discussed."
disable-model-invocation: true
---

This skill takes the current conversation context and codebase understanding and produces a spec. Do NOT interview the user; just synthesize what you already know.

The issue tracker and triage label vocabulary should have been provided to you. If not, tell the user to run `/setup-matt-pocock-skills`.

## Process

1. Explore the repo to understand the current state of the codebase, if you haven't already. Use the project's domain glossary vocabulary throughout the spec, and respect any ADRs in the area you're touching. A reading across several files, or several ranges of a large file, goes to a read-only subagent that returns a summary, instead of pouring those ranges into this conversation (a delegated search comes back with its command and its raw result, which the spec quotes); the session rereads itself only the functions a change in a sensitive area names.

2. Sketch out the seams at which you're going to test the feature. Existing seams should be preferred to new ones. Use the highest seam possible. If new seams are needed, propose them at the highest point you can. The fewer seams across the codebase, the better - the ideal number is one.

Check with the user that these seams match their expectations.

For a change in a sensitive area, the spec is written from the code too: read each function it names before writing a decision or an option offered to the user, quote the search that lists the paths writing, merging, erasing its data or reading it to make a decision (the command and its result): it names the function that writes the data and lists every one of its callers, never only the gesture that calls it, and it counts among the readers the instructions (`skills/`, `reference/`, `commands/`) that interpret an output of the code; a pitfall an explorer reports on these paths goes into the spec, or becomes a question for the user; ask the lifecycle question (the name at the second send, who writes the data, when it goes stale, how what gets deleted is designated; for a persisted field, also a failed read, a failed write, its bounds (empty, too long, a date in the future or the past), the erasure of what must be kept, a forged copy, and each transition of the object that carries a mark (sent, cancelled, sent again, back, refused), with what the mark becomes at each one, and what becomes of a value already kept out of form when a new one arrives), and leave no « à confirmer »: it is a question for the user now. A change that modifies an attachment predicate (what decides which object a value read back belongs to: a session to a group, a count to a relay) carries the table of the forms that predicate receives: absent, template not filled in, old id (out of form), valid but unknown to the plan, valid but its carrier archived, deleted or created again (does the table ever lose a row?); for each form, the table gives its fate and the test that fixes it, and a sensitive question that sorts values repeats that table under each of its options.

**A new meaning for an existing text form has its writers found.** When a change gives a new meaning to an existing text form (a prefix, a status, a fixed word), search that form in the instructions (`skills/`, `reference/`, `commands/`) and in the texts the code has an agent write, and cite each writer found, with the search (the command and its result): three writers of such a form, two skills and an instruction of the code, had been missed until the implementation.

**What the spec displays is fixed in one go**, before the spec is validated, so that one experience question covers it instead of one per ticket during the implementation (workers had waited hours for display questions the framing could have asked). A spec drawn from an interface mockup carries the inventory of the kinds of rows of the current view, read in the code (place, badge, colour, order): a kind absent from the mockup becomes a question for the user now. The experience question lists each text the spec has displayed (toasts, card details, stop and failure messages), so that the user fixes them all at once. A mockup put up for validation also shows the states that depend on the data (zero, one, several, no data measured, partial measurement, failed read), following the display rules of the standards file of the project, when it has one.

3. Write the spec using the template below, then publish it to the project issue tracker. Apply the `ready-for-agent` triage label - no need for additional triage. Then tell the user the next step is theirs: « tape /mattpocock-skills:to-tickets » (a skill only the user launches: never offer to launch it yourself, nor a button that promises it).

<spec-template>

## Problem Statement

The problem that the user is facing, from the user's perspective.

## Solution

The solution to the problem, from the user's perspective.

## User Stories

A LONG, numbered list of user stories. Each user story should be in the format of:

1. As an <actor>, I want a <feature>, so that <benefit>

<user-story-example>
1. As a mobile bank customer, I want to see balance on my accounts, so that I can make better informed decisions about my spending
</user-story-example>

This list of user stories should be extremely extensive and cover all aspects of the feature.

## Implementation Decisions

A list of implementation decisions that were made. This can include:

- The modules that will be built/modified
- The interfaces of those modules that will be modified
- Technical clarifications from the developer
- Architectural decisions
- Schema changes
- API contracts
- Specific interactions

Do NOT include specific file paths or code snippets. They may end up being outdated very quickly.

A spec names a declaration, not a line number: a function, a constant or a type by its name, with the command the project gives to show a declaration when it has one (its CLAUDE.md names it). The `path:line` references that remain are checked against the code before the validation, by the project's check for them when it has one.

Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it within the relevant decision and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.

When the project keeps a decisions file, the spec refers to it as a whole, without bounding its series (never « series 1 to N »): a later series then needs no edit of the spec. A series number of a decisions file is quoted only as read in the output of the command that assigned it (the project's command, when it has one: its CLAUDE.md names it); before that, the series is quoted by its title.

## Testing Decisions

A list of testing decisions that were made. Include:

- A description of what makes a good test (only test external behavior, not implementation details)
- Which modules will be tested
- Prior art for the tests (i.e. similar types of tests in the codebase)

## Out of Scope

A description of the things that are out of scope for this spec.

## Further Notes

Any further notes about the feature.

</spec-template>
