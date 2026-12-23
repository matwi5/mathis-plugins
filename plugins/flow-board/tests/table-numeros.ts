import { emptyNumberTable, type NumberTable } from '../hooks/numbers.ts'
import { coordinationName } from '../hooks/siege-coo.ts'
import type { World } from './monde-coordination.ts'

// La table des numéros courts dans le faux moteur : celle que le COO écrit, posée là où le mod la lit.

/** La clé de la table dans `$.store`, là où il n'y a pas de dossier de Claude. */
export const NUMBERS_KEY = 'coo-numbers:'
const NUMBERS_FILE = `flow-board/coordination/${coordinationName('')}.numeros.json`

/** Un chemin ou une clé de la table des numéros. */
export const isNumbers = (place: string): boolean => place === NUMBERS_KEY || place.endsWith('.numeros.json')

/** Une table en forme qui donne ces numéros à ces missions. */
export const numberTable = (runs: NumberTable['runs'], over: Partial<NumberTable> = {}): NumberTable => ({ ...emptyNumberTable(''), next: 100_000, runs, ...over })

/** Pose la table là où le mod la lit : au fichier, et dans `$.store`. */
export const putTable = (w: World, value: unknown): void => {
  w.mem[NUMBERS_KEY] = value
  w.files[NUMBERS_FILE] = JSON.stringify(value)
}
