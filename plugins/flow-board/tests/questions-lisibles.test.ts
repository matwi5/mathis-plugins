// Des questions qu'on comprend du premier coup : huit questions dispersées dans deux longs messages, puis
// « 8 questions attendent » ; une question qui parlait d'un numéro de série sans le cas ; un « a » pour toutes
// qui couvrait une question contraire à une décision déjà prise. Le bloc du mode auto dit la forme d'une
// question bloquante, pour chaque phase ; la règle commune « Style de communication » dit de même.

import { expect, test } from 'claude-code/testing'

import { AUTO_QUESTION_FORM, autoNote } from '../hooks/auto-consignes.ts'
import { newRun } from '../hooks/model.ts'

test('le bloc du mode auto dit la forme d’une question bloquante : toutes redonnées, un cas concret, aucun id dans le corps, une contradiction citée', () => {
  for (const id of ['grill-with-docs', 'to-tickets', 'implement']) {
    const lines = autoNote(id, newRun(id, 1_000, 'Lot'))
    expect(lines).toContain(AUTO_QUESTION_FORM)
  }
  expect(AUTO_QUESTION_FORM).toContain('a message that says questions are waiting gives them all again, whole, in that same message')
  expect(AUTO_QUESTION_FORM).toContain('the message that follows a notification « N question(s) t\'attendent » gives the N questions again')
  expect(AUTO_QUESTION_FORM).toContain('each question starts from a concrete case (what happens today, then what happens with each option)')
  expect(AUTO_QUESTION_FORM).toContain('no id of a decision, a series or a ticket in its body (it goes at the end of the line, in brackets)')
  expect(AUTO_QUESTION_FORM).toContain('a question that contradicts a decision already taken quotes that decision, with its file, and is never covered by a global answer: it asks for its own answer')
})

// Deux faits faux, écrits de mémoire dans une série et dans un critère, avaient fait reprendre une décision : à côté
// de sa consigne sur l'écriture d'une série, le bloc du mode auto fait nommer la fonction et son fichier.
test('le bloc du mode auto fait nommer la fonction et son fichier dans une phrase qui dit ce que fait le code aujourd’hui', () => {
  const phrase = 'A sentence of the series, or of a question, that describes what the code does today names the function and its file, reread in the code before writing: the pair « `name` (`path`) », which a project check of references can reread, rather than a line number, which goes stale.'
  for (const id of ['grill-with-docs', 'implement']) {
    const lines = autoNote(id, newRun(id, 1_000, 'Lot'))
    expect(lines.some(l => l.includes('When you write a sensitive decision you settle yourself as a series of the decision file') && l.includes(phrase))).toBe(true)
  }
  // Le bloc du cadrage, qui écrit lui aussi ses séries, porte la même phrase.
  expect(autoNote('grill-with-docs', newRun('grill-with-docs', 1_000, 'Lot')).some(l => l.startsWith('- Framing in auto mode') && l.includes(phrase))).toBe(true)
})
