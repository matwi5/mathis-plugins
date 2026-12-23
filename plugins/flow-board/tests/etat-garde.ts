// Aide des tests : un état que le mod garde avec la conversation (`$.state`, `lasts: "transcript"`).

/**
 * La valeur gardée sous `key`, comme le moteur la tient : à chaque écriture une version de plus, et ce que `lasts` dit de
 * sa durée.
 */
export const keptState = (on: any, key: string) => {
  const at: { value: unknown; version: number; lasts?: string; isUnreadable?: boolean } = { value: undefined, version: 0 }
  on('state.get', (_$: unknown, e: any, next: any) => {
    if (e.key !== key) return next(e)
    if (at.isUnreadable) throw new Error('EIO')
    return { value: { value: at.value, version: at.version } }
  })
  on('state.set', (_$: unknown, e: any, next: any) => {
    if (e.key !== key) return next(e)
    if (e.ifVersion !== undefined && e.ifVersion !== at.version) return { value: { isSet: false, version: at.version } }
    Object.assign(at, { value: e.value, version: at.version + 1, lasts: e.lasts })
    return { value: { isSet: true, version: at.version } }
  })
  return {
    at,
    /** Le moteur pose une valeur (un retour en arrière, un fichier modifié à la main). */
    put: (value: unknown) => void Object.assign(at, { value, version: at.version + 1 }),
    /** Un autre processus reprend la conversation : seul revient ce qui était gardé avec elle. */
    reopen: () => void Object.assign(at, { value: at.lasts === 'transcript' ? at.value : undefined, version: 1 }),
  }
}
