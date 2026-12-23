---
name: grilling
description: Grill the user relentlessly about a plan, decision, or idea. Use when the user wants to stress-test their thinking, or uses any 'grill' trigger phrases.
---

Interview the user relentlessly until you reach a shared understanding. Map this as a **design tree**: every decision branches into the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: the questions you can ask _now_ without guessing at answers you haven't heard yet. Ask the frontier in one round: number each question and give your recommended answer. Then wait for the user's answers before the next round.

When a message from the user arrives during a round without answering its questions (a remark, another request), answer it, then end your reply with the open round given again in full, in its format (the table, then each question still unanswered with your recommended answer), not with a pointer to a message above: questions already answered do not come back. That round given again stays the same round: no new question joins it, and the bound of 4 questions and about 400 words holds for it, the answer to the message not counted. The user had to ask "give me all the questions again" after such a message.

When a sub-agent's report arrives while a round is open, give a short note of what the report brings to the open questions. Give the round again, in full and in its format, only when the report changes it: a question added, removed or reworded, or a recommendation changed. Otherwise, one line recalls that the open round still waits for its answers. The whole round had been given again at each report, three copies of the same questions.

A round holds **4 questions at most, and about 400 words**: rounds of 750 to 1,050 words went unread. When the frontier holds more, ask first the questions whose answers unblock the most others; the rest of the frontier waits for the next round.

Format a round like so: a two-column table first, the question in a few words and your recommended answer in one line, then the detail of each question under it.

```
| Question | Recommended |
|---|---|
| 1. <question in a few words> | <your recommended answer, one line> |
| 2. <question in a few words> | <your recommended answer, one line> |

❓ **Q1** - **<question title>**: <the fact it rests on, one sentence>. <question body, a few lines at most, including multiple choices>

➡️ <your recommended answer>

---

❓ **Q2** - **<question title>**: <the fact it rests on, one sentence>. <question body, a few lines at most, including multiple choices>

➡️ <your recommended answer>

Answer each question by its number, for example "1: a, 2: <name>, 3: b".
```

End every round with that line: it asks for one answer per question and gives its form, with the numbers of the table. An answer that does not say which question it answers ("yes to 3", when 3 may name a question or an option) is not guessed: ask again, for the questions left without a sure answer only. A single "ok" or "yes" to the whole round accepts every recommended answer of it, except for a question that contradicts a decision already taken: that one stays open until its own answer. A piece of information only the user holds (a text to paste, a fact out of reach of your tools) is a numbered question of the round's table, never a request on the side: a request made outside the table had stayed unanswered.

In a project whose `CLAUDE.md` forbids labels such as "Q<n>" or "Round <n>", the subject of the question replaces "Q<n>" in the detail of each question (❓ **<question title>**: …); the table keeps its simple numbers, and the answer uses them.

Word each question so "yes" accepts your recommended answer. Each question reads on its own: it restates in one or two sentences the fact or the finding it rests on, instead of pointing to a report the user may not have read. In a round, that fact holds in one sentence, under the table, at the head of its question; the body of a question stays within a few lines. A question uses the user's own words first (their « lines to force »), then the code's term, defined at its first use (« retained lines, the ones the dashboard keeps waiting »), never a code term alone that the user never said. A question that proposes an invariant, or a « never » rule, first quotes the exceptions that touch the same object in the rules loaded in every session of the project (its CLAUDE.md, its rule files, the common rules) and in the mission rules of flow-board, when that plugin is installed, and the invariants already written that name it in its decision files, with the search (the command and its result): a contradiction found goes into the question to the user, with the rule or the invariant quoted.

Each round the user answers reshapes the tree: settled decisions push the frontier outward and unblock questions that depended on them. Recompute the frontier and ask the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round, not this one. When the user imposes a mechanism (a tool, a format, an approach), the next round's first question is about the mechanism itself; its settings wait for the round after, since they fall if the mechanism changes.

Finding _facts_ is your job, never the user's. When a frontier question needs a fact from the environment (filesystem, tools, etc.), dispatch a sub-agent to find it; don't ask the user for anything you could look up yourself. Don't block on it: a running exploration is an unsettled prerequisite, so only the questions downstream of it wait for the sub-agent to report; ask the rest of the frontier now, within the round's bound of 4 questions. The _decisions_ are the user's: put each to them and wait.

The session is done when the frontier is empty: every branch of the design tree visited, nothing left silently assumed. Do not act on it until the user confirms you have reached a shared understanding.
