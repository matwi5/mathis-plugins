// Les valeurs que la sonde garde dans `$.state`, pour l'essai de `lasts: "transcript"` (`/sonde-etat`).
declare module 'claude-code' {
  interface PluginState {
    'sonde-evenements': {
      /** La valeur posée, gardée avec la conversation. */
      essai: string
      /** La même, posée sans `lasts` : le témoin de ce que le moteur perd. */
      temoin: string
    }
  }
}
