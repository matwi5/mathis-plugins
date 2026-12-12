// Stockage : les deux modes (scripts/check.py relance ce fichier dans le mode qu'il n'a pas eu : tests/stockage.ts).

import { expect, mock, test } from 'claude-code/testing'

import { relayFileSlug } from '../hooks/closing.ts'
import { REPORT_LINES_MAX, UNCOUNTED_SECTIONS, reportLineCount, reportTooLongText } from '../hooks/depot-manager.ts'
import { missionReportKey } from '../hooks/missions-coo.ts'
import { TOOL, settle, start, stored, world, type World } from './monde-coordination.ts'

// Le rapport d'une mission tient ses 60 lignes : l'outil flow les compte (lignes non vides, titres compris, hors
// « Entrées triées » et « Contexte et coût ») et refuse au-delà, en disant le compte ; un rapport refusé n'est pas gardé.

const T0 = 420_000_000

/** Un rapport de `n` lignes comptées : un titre, puis `n - 1` points, une ligne vide entre les deux (non comptée). */
const reportOf = (n: number, extra = ''): string => ['# Compte rendu : Ma mission', '', ...Array.from({ length: n - 1 }, (_, i) => `- point ${i + 1}`), extra].join('\n')

const keptOf = (w: World, runId: string): unknown => {
  const path = Object.keys(w.files).find(p => p.endsWith(`/flow-board/rapports/${relayFileSlug(runId)}.md`))
  const body = path ? w.files[path] : w.mem[missionReportKey(runId)]
  return typeof body === 'string' ? body.replace(/^<!-- flow-board report round [0-9.]+ -->\n/, '') : body
}

const atReport = async ($: any, clock: any, w: World): Promise<string> => {
  await start($)
  await $.skill.prompt({ skill: 'mattpocock-skills:implement', text: 'x' })
  await $.tool.call({ tool: TOOL, title: 'Ma mission', complete: true } as any)
  await $.skill.prompt({ skill: 'flow-board:compte-rendu', text: 'r' })
  await settle(clock, 1)
  return stored(w).activeId!
}

const say = async ($: any, input: Record<string, unknown>): Promise<string> => String(((await $.tool.call({ tool: TOOL, ...input } as any)) as any).result)

test('le compte : lignes non vides, titres compris, hors « Entrées triées » et « Contexte et coût »', () => {
  expect(REPORT_LINES_MAX).toBe(60)
  expect(reportLineCount(reportOf(60))).toBe(60)
  expect(reportLineCount(reportOf(61))).toBe(61)
  const sorted = ['', '## Entrées triées', '- R1 : faite', '- R2 : faite', '- R3 : écartée', '- R4 : renvoyée', '', '## Pistes', 'Rien.'].join('\n')
  // Le titre « Pistes » et sa ligne comptent, pas les 5 lignes de « Entrées triées ».
  expect(reportLineCount(reportOf(59, sorted))).toBe(61)
  const cost = ['', '## Contexte et coût', 'Coût équivalent API.', '| a | b |', '|---|---|', '| x | y |', '', '## Documentation', 'Rien.'].join('\n')
  expect(reportLineCount(reportOf(59, cost))).toBe(61)
  // Un titre de niveau plus bas reste dans la section ; un « # » dans un bloc de code n'est pas un titre.
  expect(reportLineCount(['## Entrées triées', '### Sous-titre', '- R1', '## Fait', '- a'].join('\n'))).toBe(2)
  expect(reportLineCount(['## Fait', '```', '## Entrées triées', '```', '- a'].join('\n'))).toBe(5)
})

// Le skill et le README disent la même règle : compte-rendu-skill.test.mjs les compare aux constantes de depot-manager.ts.
test('le refus nomme la borne et chaque section qui ne compte pas, tirées des constantes', () => {
  for (const s of UNCOUNTED_SECTIONS) expect(reportTooLongText(reportOf(REPORT_LINES_MAX + 1))).toContain(`« ${s} »`)
  expect(reportTooLongText(reportOf(REPORT_LINES_MAX + 1))).toContain(`over the ${REPORT_LINES_MAX} lines`)
})

test('le refus dit le compte et la borne ; rien au-dessous', () => {
  expect(reportTooLongText(reportOf(60))).toBeNull()
  const refused = reportTooLongText(reportOf(61))
  expect(refused).toContain('61 lines')
  expect(refused).toContain('60 lines')
  expect(refused).toContain('group more')
})

test('le mod : 60 lignes gardées ; 61 refusées, le rapport d’avant intact ; 61 dont 5 sous « Entrées triées » gardées', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const runId = await atReport($, clock, w)
  expect(await say($, { report: reportOf(60) })).toMatch(/report is kept/i)
  expect(keptOf(w, runId)).toBe(reportOf(60).trim())
  const refused = await say($, { report: reportOf(61) })
  expect(refused).toContain('"report" not kept: 61 lines')
  expect(keptOf(w, runId)).toBe(reportOf(60).trim())
  const sorted = ['', '## Entrées triées', '- R1', '- R2', '- R3', '- R4'].join('\n')
  // 60 lignes comptées, plus les 5 de « Entrées triées » (titre compris) : gardé ; de même sous « Contexte et coût ».
  expect(await say($, { report: reportOf(60, sorted) })).toMatch(/report is kept/i)
  expect(keptOf(w, runId)).toBe(reportOf(60, sorted).trim())
  const cost = ['', '## Contexte et coût', 'Coût.', '| a | b |', '|---|---|', '| x | y |'].join('\n')
  expect(await say($, { report: reportOf(60, cost) })).toMatch(/report is kept/i)
  expect(keptOf(w, runId)).toBe(reportOf(60, cost).trim())
})

test('un rapport refusé (trop long, ou par un chemin refusé) ne fait pas avancer {"step": "validate"} du même appel ; gardé, si', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: T0 })
  const w = world(on)
  const runId = await atReport($, clock, w)
  // Le board se lit une fois écrit (la sauvegarde suit l'appel) ; l'étape « Ta validation » en cours ou non.
  const validateOf = async (): Promise<string | undefined> => {
    await settle(clock, 2)
    return stored(w).runs.find(r => r.id === runId)!.phases.find(p => p.skill === 'compte-rendu')!.steps.find(s => s.id === 'validate')?.status
  }
  const before = await validateOf()
  expect(before).not.toBe('active')
  const long = await say($, { report: reportOf(61), step: 'validate' })
  expect(long).toContain('"report" not kept: 61 lines')
  expect(long).toContain('"step": "validate" not applied: the report was not kept')
  expect(await validateOf()).toBe(before)
  const byPath = await say($, { reportPath: '/elsewhere/rapport.md', step: 'validate' })
  expect(byPath).toContain('"step": "validate" not applied')
  expect(await validateOf()).toBe(before)
  expect(keptOf(w, runId)).toBeUndefined()
  // Gardé : l'étape avance, comme avant.
  expect(await say($, { report: reportOf(60), step: 'validate' })).toMatch(/report is kept/i)
  expect(await validateOf()).toBe('active')
})
