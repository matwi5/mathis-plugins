import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeColors, ThemeSetArgs, Timer } from 'claude-code'

import type { Dressing } from '../types'
import { FRISSONS, PARIS, TEAMS, WHATSAPP } from './palettes.js'
import { CAST as FRISSONS_CAST, SCENE as FRISSONS_SVG } from './scene-frissons.js'
import {
  AMBIENT,
  CSS_DAY,
  CSS_NIGHT,
  LOOP_CLASSES,
  LOOP_SECONDS,
  RAT_AT,
  RAT_BODY,
  RAT_CSS,
  STILL_BODY,
  SVG_BODY,
  SVG_END,
  SVG_OPEN,
} from './scene-paris.js'

// Deux décors en pixel art animé, derrière la conversation de l'app :
// « Morkie à Paris », un petit chien sur un quai de Seine (le jour en mode
// clair, la nuit en mode sombre), et « Frissons 80 », une nuit des années 80.

const PLUGIN = 'decors-pixel'
const COMMAND = 'decor'

// Les décors à scène, et les thèmes d'app : des décors sans voile et sans mouvement, qui
// ne posent que des couleurs, une image de fond immobile et la forme des messages.
type SceneDecor = 'paris' | 'frissons'
type AppTheme = 'whatsapp' | 'teams'
type Decor = SceneDecor | AppTheme
type Variant = 'auto' | 'jour' | 'nuit' | 'heure'
type ParisScene = Exclude<Variant, 'heure'>

const PARIS_SCENES: Record<ParisScene, string> = {
  auto: 'paris-auto',
  jour: 'paris-jour',
  nuit: 'paris-nuit',
}
const FRISSONS_SCENE = 'frissons-80'

// Le voile et le flou se règlent par lumière : chaque décor à scène, en clair (jour) et
// en sombre (nuit). Un thème clair et un thème sombre ne demandent pas le même voile.
// Un thème d'app n'a ni voile ni flou, donc pas de lumière.
type Light = `${SceneDecor}-${'jour' | 'nuit'}`

// Le voile (en %) et le flou de départ de chaque lumière ; chacune garde les siens.
// Paris de nuit sans flou : ses pixels restent nets derrière les panneaux.
// Frissons 80 en clair : son décor reste de nuit, et un voile clair posé sur du
// sombre vire au gris ; il le faut épais pour que les panneaux soient vraiment clairs.
// Le décor reste entier de part et d'autre de la colonne du texte.
const GLASS: Record<Light, { veil: number; blur: number }> = {
  'paris-jour': { veil: 60, blur: 5 },
  'paris-nuit': { veil: 60, blur: 0 },
  'frissons-jour': { veil: 90, blur: 4 },
  'frissons-nuit': { veil: 50, blur: 2 },
}
// Le voile de plus sous les bandeaux, en %, au départ : aucun.
const BAND_VEIL: Record<Light, number> = { 'paris-jour': 0, 'paris-nuit': 0, 'frissons-jour': 0, 'frissons-nuit': 0 }
// À 0, les panneaux de l'app sont tout à fait transparents : le texte est posé sur le décor.
const VEIL_MIN = 0
const VEIL_MAX = 95
const BLUR_MAX = 16
// Mode « heure » : le jour de 8 h à 21 h, la nuit le reste du temps.
const DAY_FROM = 8
const DAY_UNTIL = 21
const CHECK_EVERY_MS = 60_000

// Le mouvement du décor. Un décor qui bouge se redessine en entier à chaque pas de ses
// animations, et l'app en est moins fluide : figé, Paris n'est redessiné qu'une fois
// par minute, pour l'horloge, et Frissons 80 une seule fois.
// - fixe : figé, toujours ; « /decor rat » joue quand même la poursuite demandée.
// - moments : figé, sauf la poursuite du rat à la demie et, la nuit, les cinq minutes
//   du scintillement de la tour à l'heure pile. Frissons 80 n'a pas de moment : figé.
// - anime : tout bouge, tout le temps, comme avant.
type Motion = 'fixe' | 'moments' | 'anime'
const MOTION_START: Motion = 'fixe'
// Un décor figé a sa scène, du nom de la scène animée suivi de cette marque (un nom
// de scène n'a que des lettres, des chiffres, « _ » et « - »). Pour Paris, l'heure et
// la minute la suivent : un nouveau nom chaque minute, pour que l'app redessine
// l'horloge.
const STILL_MARK = '_fige'
// Figé : tout reste à l'image que donnent les décalages de chaque animation.
const PAUSED = '*{animation-play-state:paused!important}'
// Le chien et le chat figés à ce moment de leur boucle : assis côte à côte, entre le
// panneau du métro et l'arbre, hors de la colonne du texte. Le rat, immobile, les
// guette de loin, à gauche (`STILL_BODY`).
const STILL_LOOP_AT = 90
const STILL_ALT = ' Un rat les guette de loin, sous un réverbère.'
// Frissons 80 figé à ce moment de la rencontre : les enfants à la lisière, la bête
// dressée devant la faille, comme l'aperçu du README.
const FRISSONS_STILL_AT = 31
// La tour scintille les cinq premières minutes de chaque heure.
const SPARKLE_SECONDS = 300

type Drawing = { source: string; alt: string }

const PARIS_ALT =
  'Pixel art : un Morkie crème et un chat gris jouent sur un quai de Seine, devant la tour Eiffel ; une horloge de rue donne l\'heure.'
const PARIS_NIGHT_ALT =
  'Pixel art : un Morkie crème et un chat gris jouent la nuit sur un quai de Seine, devant la tour Eiffel illuminée ; une horloge de rue donne l\'heure.'

// Une fois par heure, à la demie, un rat traverse la rue de Paris, et le chien et le
// chat le prennent en chasse : ce tour remplace un tour de leur boucle. Il a sa scène,
// du nom de celle de Paris suivi de cette marque ; quand « /decor rat » le rejoue,
// la seconde de son départ suit la marque. C'est le changement de nom de la scène
// qui fait redessiner le décor par l'app, au début du tour puis à sa fin.
const RAT_MARK = '-rat'
const RAT_ALT = ' Un rat traverse la rue, le chien et le chat à ses trousses.'

const secondsOf = (now: Date) => Math.floor(now.getTime() / 1000)
const inHourOf = (now: Date) => now.getMinutes() * 60 + now.getSeconds()

// Le tour du rat en cours à cet instant, comme la fin d'un nom de scène : rien, la
// marque seule (le tour de la demie), ou la marque et la seconde où on l'a rejoué.
// Un décor fixe n'a pas le tour de la demie, seulement celui qu'on rejoue.
function chaseOf(now: Date, replay: number | undefined, motion: Motion): string {
  if (replay !== undefined && secondsOf(now) - replay < LOOP_SECONDS) {
    return `${RAT_MARK}-${replay}`
  }
  if (motion === 'fixe') {
    return ''
  }
  const inHour = inHourOf(now)

  return inHour >= RAT_AT && inHour < RAT_AT + LOOP_SECONDS ? RAT_MARK : ''
}

// Dans combien de millisecondes la scène change d'elle-même : au début du prochain
// tour du rat, ou à la fin de celui qui se joue ; et, hors du décor animé, à la
// minute suivante, qui met l'horloge figée à l'heure et ouvre ou ferme le
// scintillement de la tour.
function untilNextTurn(now: Date, replay: number | undefined, motion: Motion): number {
  const inHour = inHourOf(now) + now.getMilliseconds() / 1000
  const hourly =
    inHour < RAT_AT
      ? RAT_AT - inHour
      : inHour < RAT_AT + LOOP_SECONDS
        ? RAT_AT + LOOP_SECONDS - inHour
        : 3600 - inHour + RAT_AT
  const replayed = replay === undefined ? hourly : replay + LOOP_SECONDS - now.getTime() / 1000
  const minute = motion === 'anime' ? hourly : 60 - (inHour % 60)

  // un rien après l'heure dite : la scène se relit à la seconde entière
  return Math.ceil(Math.max(0, Math.min(hourly, replayed, minute)) * 1000) + 50
}

// Ce que l'heure du poste règle dans la scène de Paris, à chaque dessin : chaque
// animation part d'autant de secondes qu'il s'en est écoulé, pour qu'un dessin refait
// reprenne là où le précédent en était. La boucle du chien et du chat (`loopAt`
// secondes après son début), ce qui dérive lentement (nuages, bateau, oiseaux,
// feuilles), puis l'horloge de rue, dont une aiguille tourne en une heure et l'autre
// en douze, et la tour, qui scintille cinq minutes à chaque heure pile.
function timingCss(now: Date, loopAt: number): string {
  const inHour = inHourOf(now)
  const inHalfDay = (now.getHours() % 12) * 3600 + inHour
  const seconds = secondsOf(now)
  const drift = AMBIENT.map(([name, period, phase]) => {
    const at = ((seconds % period) + phase * period) % period

    return `.${name}{animation-delay:-${Math.round(at * 10) / 10}s}`
  }).join('')

  return `${LOOP_CLASSES}{animation-delay:-${loopAt}s}${drift}.hM{animation-delay:-${inHour}s}.hH{animation-delay:-${inHalfDay}s}.sk{animation-delay:-${inHour}s}`
}

// Le dessin d'une scène, par son nom. Paris a le même dessin le jour et la
// nuit : seules les couleurs changent, et « auto » suit le mode de l'app. Une scène
// figée (`STILL_MARK`) est le même dessin, arrêté sur une image. La scène d'un thème
// d'app est son image, la même à toute heure.
function drawingOf(scene: string, now: Date): Drawing | undefined {
  // la scène d'un thème d'app : son image, la même à toute heure
  const app = Object.values(APP_THEMES).find(theme => theme.scene === scene)

  if (app !== undefined) {
    return app.drawing
  }
  const still = scene.indexOf(STILL_MARK)
  const name = still < 0 ? scene : scene.slice(0, still)

  if (name === FRISSONS_SCENE) {
    const frozen = `${FRISSONS_CAST}{animation-delay:-${FRISSONS_STILL_AT}s}${PAUSED}</style>`

    return {
      source: still < 0 ? FRISSONS_SVG : FRISSONS_SVG.replace('</style>', frozen),
      alt: 'Pixel art, une nuit des années 80 : des enfants à vélo au bord d\'une forêt, une bête à crâne de cerf sortie d\'une faille rouge, un orage, une maison à la guirlande.',
    }
  }
  const mark = still < 0 ? name.indexOf(RAT_MARK) : -1
  const paris = mark < 0 ? name : name.slice(0, mark)
  let colors: string

  if (paris === PARIS_SCENES.auto) {
    colors = `${CSS_DAY}@media (prefers-color-scheme:dark){${CSS_NIGHT}}`
  } else if (paris === PARIS_SCENES.jour) {
    colors = CSS_DAY
  } else if (paris === PARIS_SCENES.nuit) {
    colors = CSS_DAY + CSS_NIGHT
  } else {
    return undefined
  }
  const alt = paris === PARIS_SCENES.nuit ? PARIS_NIGHT_ALT : PARIS_ALT

  if (still >= 0) {
    // l'heure à la minute près : le même dessin toute la minute, horloge comprise
    const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000)

    return {
      source: SVG_OPEN + colors + timingCss(minute, STILL_LOOP_AT) + PAUSED + SVG_BODY + STILL_BODY + SVG_END,
      alt: alt + STILL_ALT,
    }
  }
  if (mark < 0) {
    return { source: SVG_OPEN + colors + timingCss(now, inHourOf(now) % LOOP_SECONDS) + SVG_BODY + SVG_END, alt }
  }
  // Le tour du rat : commencé à la demie, ou à la seconde que porte le nom de la scène.
  // Il ne se joue qu'une fois : passé sa durée, le dessin reste sur sa dernière image.
  const from = scene.slice(mark + RAT_MARK.length + 1)
  const since = from === '' ? inHourOf(now) - RAT_AT : secondsOf(now) - Number(from)
  const loopAt = since >= 0 && since < LOOP_SECONDS ? since : LOOP_SECONDS

  return {
    source: SVG_OPEN + colors + RAT_CSS + timingCss(now, loopAt) + SVG_BODY + RAT_BODY + SVG_END,
    alt: alt + RAT_ALT,
  }
}

// Le fond de WhatsApp : une tuile de petits dessins au trait, répétée. Dessins
// originaux, faits pour ce mod : une tasse, une étoile, un cœur, un avion en papier, un
// nuage, des notes, une feuille, une boule, une lune et des points.
const DOODLES = [
  'M30 30h28v22a10 10 0 0 1-10 10h-8a10 10 0 0 1-10-10z M58 36h6a7 7 0 0 1 0 14h-6',
  'M120 22l5 12 13 1-10 8 3 13-11-7-11 7 3-13-10-8 13-1z',
  'M196 40c-8-12-24-4-18 8 4 8 18 16 18 16s14-8 18-16c6-12-10-20-18-8z',
  'M24 110l44-16-14 40-8-16z M46 118l22-24',
  'M110 130a12 12 0 0 1 2-24 16 16 0 0 1 30 4 10 10 0 0 1 2 20z',
  'M190 132v-34l22-6v32 M190 132a7 7 0 1 1-7-7 M212 124a7 7 0 1 1-7-7',
  'M30 210c0-24 16-40 40-40 0 24-16 40-40 40z M30 210l28-28',
  'M112 196a10 10 0 1 1 20 0 10 10 0 0 1-20 0z M132 196h28v8 M150 196v6',
  'M206 176a20 20 0 1 0 14 34 16 16 0 0 1-14-34z',
  'M84 78a3 3 0 1 0 6 0 3 3 0 0 0-6 0z M160 84a3 3 0 1 0 6 0 3 3 0 0 0-6 0z M88 164a3 3 0 1 0 6 0 3 3 0 0 0-6 0z M168 228a3 3 0 1 0 6 0 3 3 0 0 0-6 0z',
]
// La scène de WhatsApp : une image immobile, la tuile répétée sur toute la fenêtre, aux
// couleurs relevées du fond de la conversation et de ses dessins (en sombre, un blanc à
// 10 % aplati sur le fond). Elles suivent le mode que l'app affiche, « auto » compris.
const WHATSAPP_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1200" preserveAspectRatio="xMidYMid slice">' +
  '<style>.b{fill:#f5f1eb}.d{stroke:#eae0d3}@media (prefers-color-scheme:dark){.b{fill:#161717}.d{stroke:#2d2e2e}}</style>' +
  '<defs><pattern id="p" width="240" height="240" patternUnits="userSpaceOnUse">' +
  DOODLES.map(d => `<path class="d" fill="none" stroke-width="1.5" d="${d}"/>`).join('') +
  '</pattern></defs><rect class="b" width="1920" height="1200"/><rect fill="url(#p)" width="1920" height="1200"/></svg>'
// La scène de Teams : le fond de la conversation en thème sombre, uni.
const TEAMS_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9" preserveAspectRatio="none"><rect fill="#1f1f1f" width="16" height="9"/></svg>'
// Sous un thème d'app, les panneaux de l'app sont transparents : ni voile ni flou. Un
// fond fixe (sans scène) ne se voile pas, et le panneau des bandeaux, au-dessus de la
// saisie, y gardait sa couleur pleine : un rectangle gris posé sur le fond.
const APP_GLASS = { blur: 0, opacity: 0 }

// Les bulles de WhatsApp : un dessin découpé en neuf (coins dessinés une fois, bords
// étirés), arrondi de 8, la queue dans un coin du haut, à droite pour la personne, à
// gauche pour Claude ; le fond plein de la même couleur sous le texte. Le texte de
// l'app en 14 sur 19.
const BUBBLE_SHADOW = { y: 1, blur: 1, color: 'rgba(11, 20, 26, 0.13)' }
const WHATSAPP_STYLE = {
  Text: { fontFamily: ['sans'], fontSize: 14, lineHeight: 19 },
  UserMessage: {
    backgroundColor: 'bg-user-message',
    color: 'text-user-message',
    paddingLeft: 9,
    paddingRight: 17,
    paddingY: 6,
    shadow: BUBBLE_SHADOW,
    fill: {
      vector: {
        viewBox: 48,
        slice: 16,
        paths: [{ d: 'M8 0H48L40 9V40a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8V8a8 8 0 0 1 8-8z', color: 'bg-user-message' }],
      },
    },
  },
  AssistantMessage: {
    backgroundColor: 'bg-assistant-message',
    color: 'text-assistant-message',
    paddingLeft: 17,
    paddingRight: 9,
    paddingY: 6,
    shadow: BUBBLE_SHADOW,
    fill: {
      vector: {
        viewBox: 48,
        slice: 16,
        paths: [{ d: 'M0 0H40a8 8 0 0 1 8 8V40a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8V9z', color: 'bg-assistant-message' }],
      },
    },
  },
  ToolUse: { backgroundColor: 'surface-1', radius: 8, paddingX: 8 },
} as const

// Les bulles de Teams, mesurées dans le client en thème sombre : arrondi de 6 avec un
// coin carré (en haut à droite pour la personne, en bas à gauche pour Claude), marges
// de 6 en haut, 15 sur les côtés et 8 en bas, sans ombre ; le texte en 14 sur 20.
const TEAMS_BUBBLE = { paddingTop: 6, paddingX: 15, paddingBottom: 8, shadow: 'none' } as const
const TEAMS_STYLE = {
  Text: { fontFamily: ['sans'], fontSize: 14, lineHeight: 20 },
  UserMessage: { ...TEAMS_BUBBLE, backgroundColor: 'bg-user-message', color: 'text-user-message', radius: [6, 0, 6, 6] },
  AssistantMessage: {
    ...TEAMS_BUBBLE,
    backgroundColor: 'bg-assistant-message',
    color: 'text-assistant-message',
    radius: [6, 6, 6, 0],
  },
  ToolUse: { backgroundColor: 'surface-2', radius: 6, paddingX: 8 },
} as const

// Chaque thème d'app : son nom affiché, ses couleurs, sa scène (son nom et son dessin,
// une image immobile), la forme de ses messages et, pour un thème d'un seul mode, ce
// mode. La forme n'est pas typée par `ThemeSetArgs` : un Claude Code qui ne la connaît
// pas (2.1.325) n'en a pas le type, et refuse le thème qui la porte (`show`).
type AppLook = {
  label: string
  colors: ThemeColors
  scene: string
  drawing: Drawing
  style: object
  only?: 'dark'
}
const APP_THEMES: Record<AppTheme, AppLook> = {
  whatsapp: {
    label: 'WhatsApp',
    colors: WHATSAPP,
    scene: 'theme-whatsapp',
    drawing: { source: WHATSAPP_SVG, alt: 'Un fond de messagerie semé de petits dessins au trait.' },
    style: WHATSAPP_STYLE,
  },
  // Teams : sombre seul, quel que soit le mode de l'app.
  teams: {
    label: 'Teams',
    colors: TEAMS,
    scene: 'theme-teams',
    drawing: { source: TEAMS_SVG, alt: 'Un fond uni, gris très sombre.' },
    style: TEAMS_STYLE,
    only: 'dark',
  },
}

function isAppTheme(value: unknown): value is AppTheme {
  return value === 'whatsapp' || value === 'teams'
}

// Le mode que garde toujours un thème d'app d'un seul mode, ou rien.
function onlyMode(decor: Decor): 'dark' | undefined {
  return isAppTheme(decor) ? APP_THEMES[decor].only : undefined
}

function isDecor(value: unknown): value is Decor {
  return value === 'paris' || value === 'frissons' || isAppTheme(value)
}

function isVariant(value: unknown): value is Variant {
  return value === 'auto' || value === 'jour' || value === 'nuit' || value === 'heure'
}

function isMotion(value: unknown): value is Motion {
  return value === 'fixe' || value === 'moments' || value === 'anime'
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number.NaN

  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback
}

// Le décor choisi, la scène de Paris, son mouvement, la lumière affichée, son voile,
// son flou, et le voile de plus sous les bandeaux.
// Un thème d'app n'a pas de lumière (`light` absente) : ni voile, ni flou, ni fond.
type Settings = {
  decor: Decor
  variant: Variant
  motion: Motion
  light: Light | undefined
  veil: number
  blur: number
  bandVeil: number
}

// Le jour, la nuit, ou « auto » : en mode « heure », l'heure locale du poste décide.
// Pour Paris, c'est la scène et le thème de l'app ; pour Frissons 80, le thème seul
// (clair ou sombre), son décor restant de nuit.
function phaseOf(variant: Variant, hour: number): ParisScene {
  if (variant !== 'heure') {
    return variant
  }

  return hour >= DAY_FROM && hour < DAY_UNTIL ? 'jour' : 'nuit'
}

// La lumière dont on prend le voile et le flou. « auto » suit le mode de l'app, que
// le mod ne voit pas : il prend les réglages de la nuit. Un thème d'app n'en a pas.
function lightOf(decor: Decor, variant: Variant, hour: number): Light | undefined {
  if (isAppTheme(decor)) {
    return undefined
  }

  return `${decor}-${phaseOf(variant, hour) === 'jour' ? 'jour' : 'nuit'}`
}

async function readGlass(
  $: EngineInterface,
  light: Light | undefined,
): Promise<Pick<Settings, 'light' | 'veil' | 'blur' | 'bandVeil'>> {
  // un thème d'app : rien à lire, et aucun voile sous les bandeaux
  if (light === undefined) {
    return { light, veil: 0, blur: 0, bandVeil: 0 }
  }

  return {
    light,
    veil: clamp(await $.store.get(`voile-${light}`), VEIL_MIN, VEIL_MAX, GLASS[light].veil),
    blur: clamp(await $.store.get(`flou-${light}`), 0, BLUR_MAX, GLASS[light].blur),
    bandVeil: clamp(await $.store.get(`fond-${light}`), 0, VEIL_MAX, BAND_VEIL[light]),
  }
}

async function readSettings($: EngineInterface, hour: number): Promise<Settings> {
  const kept = await $.store.get('decor')
  const scene = await $.store.get('variant')
  const moving = await $.store.get('mouvement')
  const decor: Decor = isDecor(kept) ? kept : 'paris'
  const variant: Variant = isVariant(scene) ? scene : 'auto'
  const motion: Motion = isMotion(moving) ? moving : MOTION_START

  return { decor, variant, motion, ...(await readGlass($, lightOf(decor, variant, hour))) }
}

// Le décor reste-t-il figé à cet instant ? `chase` : le tour du rat en cours, qui se
// joue toujours ; Frissons 80 n'a ni rat ni moment.
function isStill(settings: Settings, now: Date, chase: string): boolean {
  if (settings.motion === 'anime') {
    return false
  }
  if (settings.decor === 'frissons') {
    return true
  }
  if (chase !== '') {
    return false
  }
  if (settings.motion === 'fixe') {
    return true
  }

  // « moments » : la tour ne scintille que la nuit (en « auto », peut-être la nuit)
  return phaseOf(settings.variant, now.getHours()) === 'jour' || inHourOf(now) >= SPARKLE_SECONDS
}

const twoDigits = (n: number) => String(n).padStart(2, '0')

// Le nom de la scène affichée pour ces réglages, à cet instant ; `chase` : le tour du
// rat en cours (`chaseOf`), que seul Paris connaît. Paris figé porte l'heure et la
// minute : l'app le redessine à chaque minute, horloge à l'heure.
function sceneOf(settings: Settings, now: Date, chase: string): string {
  const still = isStill(settings, now, chase)

  if (settings.decor === 'frissons') {
    return still ? FRISSONS_SCENE + STILL_MARK : FRISSONS_SCENE
  }
  const paris = PARIS_SCENES[phaseOf(settings.variant, now.getHours())]

  return still ? `${paris}${STILL_MARK}-${twoDigits(now.getHours())}${twoDigits(now.getMinutes())}` : paris + chase
}

// Le mode que le thème impose à l'app : clair le jour, sombre la nuit, aucun en « auto » ;
// toujours sombre pour un thème d'app sombre seul (Teams).
function schemeOf(settings: Settings, now: Date): Pick<ThemeSetArgs, 'overrideColorScheme'> {
  // un thème d'un seul mode le garde, quoi que demandent auto, jour, nuit et heure
  if (onlyMode(settings.decor) === 'dark') {
    return { overrideColorScheme: 'dark' }
  }
  const phase = phaseOf(settings.variant, now.getHours())

  return phase === 'jour' ? { overrideColorScheme: 'light' } : phase === 'nuit' ? { overrideColorScheme: 'dark' } : {}
}

function look(settings: Settings, now: Date, chase: string): ThemeSetArgs {
  // Un thème d'app : ses couleurs, sa scène immobile et la forme de ses messages, qui
  // suivent le mode de l'app en « auto », sauf un thème d'un seul mode (Teams), toujours
  // sombre. Les panneaux de l'app y sont transparents : ni voile ni flou.
  if (isAppTheme(settings.decor)) {
    const { colors, scene, style } = APP_THEMES[settings.decor]

    return { colors, backdrop: { scene, glass: APP_GLASS }, style, ...schemeOf(settings, now) } as ThemeSetArgs
  }
  // Le voile prend la couleur des panneaux de l'app, claire ou sombre.
  const backdrop = {
    scene: sceneOf(settings, now, chase),
    glass: { blur: settings.blur, opacity: settings.veil / 100 },
  }

  const colors = settings.decor === 'frissons' ? FRISSONS : PARIS
  const phase = phaseOf(settings.variant, now.getHours())

  if (phase === 'jour') {
    return { colors, overrideColorScheme: 'light', backdrop }
  }
  if (phase === 'nuit') {
    return { colors, overrideColorScheme: 'dark', backdrop }
  }

  // « auto » : l'app garde son mode, et prend la moitié des couleurs qui lui va.
  return { colors, backdrop }
}

function describeMotion(settings: Settings): string {
  if (isAppTheme(settings.decor)) {
    return 'Mouvement : sans objet, ce thème ne bouge pas.'
  }
  if (settings.motion === 'anime') {
    return 'Mouvement : animé, tout le temps (le plus gourmand en processeur).'
  }
  if (settings.motion === 'fixe' || settings.decor === 'frissons') {
    return `Mouvement : ${settings.motion === 'fixe' ? 'fixe' : 'moments (Frissons 80 n\'en a pas : fixe)'}, le décor ne bouge pas.`
  }

  return 'Mouvement : moments, le décor ne bouge que pour la poursuite du rat, à la demie, et le scintillement de la tour, la nuit à l\'heure pile.'
}

// Le thème clair ou sombre que les mots auto, jour, nuit et heure demandent.
function themeWords(variant: Variant): string {
  return variant === 'auto'
    ? "celui de l'app"
    : variant === 'heure'
      ? `selon l'heure (clair de ${DAY_FROM} h à ${DAY_UNTIL} h, sombre ensuite)`
      : variant === 'jour'
        ? 'clair'
        : 'sombre'
}

function describe(settings: Settings): string {
  if (isAppTheme(settings.decor)) {
    const mode =
      onlyMode(settings.decor) === 'dark'
        ? 'toujours sombre (auto, jour, nuit et heure n\'y changent rien)'
        : themeWords(settings.variant)

    return `Thème ${APP_THEMES[settings.decor].label} : ${mode}, sans voile ni animation.`
  }
  const of = settings.light?.endsWith('-jour') ? ' (réglages du jour)' : ' (réglages de la nuit)'
  const glass = `voile ${settings.veil} %, flou ${settings.blur}${of}`
  const hours = `de ${DAY_FROM} h à ${DAY_UNTIL} h`

  if (settings.decor === 'frissons') {
    return `Décor Frissons 80 : thème ${themeWords(settings.variant)}, ${glass}.`
  }
  const scene =
    settings.variant === 'auto'
      ? 'automatique (jour en mode clair, nuit en mode sombre)'
      : settings.variant === 'heure'
        ? `selon l'heure (jour ${hours}, nuit ensuite)`
        : settings.variant

  return `Décor Morkie à Paris : scène ${scene}, ${glass}.`
}

// L'habillage du texte par-dessus le décor : les bandeaux des autres mods, au-dessus
// de la saisie, sont aérés (un peu d'espace entre leurs lignes) et peuvent recevoir
// un voile de plus, à eux seuls. Le dessin le lit dans l'état de la session ;
// `$.store` garde les choix d'une session à l'autre.
const DRESSING_START: Dressing = { bands: true, veil: 0, tone: 'auto' }
// La marque change quand les champs changent : elle écarte ce qu'une version d'avant
// a laissé dans l'état de la session, qui survit à un rechargement du mod.
const dressing = atom({ plugin: 'decors-pixel', key: 'dressing' } as const, DRESSING_START, { shape: 'habillage-8' })
// La teinte du voile des bandeaux, celle des panneaux de l'app : papier en clair,
// nuit en sombre. Le moteur ne floute pas une zone plus qu'une autre ; ce voile
// éclaircit ou assombrit la sienne, par-dessus le voile et le flou de la fenêtre.
const BAND_TINT = { light: '252, 249, 243', dark: '11, 13, 26' }

// Les bandeaux sont-ils cachés par le bouton « Bandeaux » de session-tools ? Sa valeur se lit
// seulement (seul session-tools l'écrit) ; faux sans session-tools ou si la lecture échoue.
async function areBandsHidden($: EngineInterface): Promise<boolean> {
  try {
    return (await $.state.get({ plugin: 'session-tools', key: 'areBandsHidden' })).value === true
  } catch {
    return false
  }
}

async function readBands($: EngineInterface): Promise<boolean> {
  return (await $.store.get('bandeaux')) !== false
}

// Le mode de l'app sous ces réglages, quand le mod le connaît : toujours sombre sous un
// thème d'app sombre seul.
function toneOf(settings: Settings, hour: number): Dressing['tone'] {
  if (onlyMode(settings.decor) === 'dark') {
    return 'dark'
  }
  const phase = phaseOf(settings.variant, hour)

  return phase === 'jour' ? 'light' : phase === 'nuit' ? 'dark' : 'auto'
}

function describeBands(bands: boolean, settings: Settings, hour: number): string {
  const veil =
    settings.bandVeil === 0
      ? 'sans fond'
      : toneOf(settings, hour) === 'auto'
        ? `fond ${settings.bandVeil} %, qui ne se pose pas en « auto » (choisir heure, jour ou nuit)`
        : `fond ${settings.bandVeil} %`

  return `Bandeaux : ${bands ? 'aérés' : 'serrés'}, ${veil}.`
}

// Pose le thème de ces réglages et met l'habillage à jour : l'écriture de l'état
// redessine d'elle-même les bandeaux. Appelée par la commande comme par la
// vérification de l'heure : le repli sans forme des messages vaut pour les deux.
async function show($: EngineInterface, settings: Settings, now: Date, chase: string) {
  const bands = await readBands($)
  const tone = toneOf(settings, now.getHours())

  await update($, dressing, () => ({ bands, veil: settings.bandVeil, tone }))
  const theme = look(settings, now, chase)

  try {
    return { set: await $.theme.set(theme), unstyled: false }
  } catch (error) {
    // Un Claude Code qui ne connaît pas la forme des messages refuse le thème entier, et
    // le dit : on le repose sans elle, couleurs et fond seuls. Tout autre refus remonte,
    // pour qu'une forme mal écrite ne fasse pas perdre les bulles sans rien dire.
    if (!('style' in theme) || !String(error).includes('does not know the attribute "style"')) {
      throw error
    }
    const { style: _style, ...plain } = theme as ThemeSetArgs & { style?: unknown }

    return { set: await $.theme.set(plain), unstyled: true }
  }
}

// La durée d'un tour du rat, en clair.
const CHASE_LASTS =
  LOOP_SECONDS % 60 === 0 ? `${LOOP_SECONDS / 60} min` : `${Math.floor(LOOP_SECONDS / 60)} min ${LOOP_SECONDS % 60} s`

const HELP =
  "Usage : /decor paris | frissons pour choisir le décor ; /decor whatsapp ou teams pour un thème d'app (ses couleurs, un fond immobile et ses bulles, sans voile ni animation : voile, flou, fond, rat et mouvement y sont sans effet ; Teams reste toujours sombre) ; /decor auto | jour | nuit | heure pour le jour ou la nuit (Paris : la scène et le thème ; Frissons 80 et WhatsApp : le thème clair ou sombre seul ; heure : jour de 8 h à 21 h) ;" +
  ' /decor voile 0-95 et /decor flou 0-16 pour régler le décor affiché (voile plus bas = décor plus visible) ; /decor bandeaux oui | non pour aérer les lignes des bandeaux et /decor fond 0-95 pour un voile de plus sous eux seuls (0 : aucun) ; /decor rat pour rejouer tout de suite la poursuite du rat, qui passe dans Paris une fois par heure, à la demie ; /decor fixe | moments | anime pour le mouvement (fixe : le décor ne bouge pas, le plus léger ; moments : seulement pour la poursuite du rat et le scintillement de la tour ; anime : tout le temps, le plus gourmand en processeur).'

const isCount = (word: string | undefined): word is string => word !== undefined && /^[0-9]+$/.test(word)

// Ce que demande une ligne de commande, mot par mot ; un mot inconnu annule tout.
type Ask =
  | { decor: Decor }
  | { variant: Variant }
  | { motion: Motion }
  | { veil: number }
  | { blur: number }
  | { bandVeil: number }
  | { bands: boolean }
  | { replay: true }

const isYesNo = (word: string | undefined): word is 'oui' | 'non' => word === 'oui' || word === 'non'

function parse(args: string): Ask[] | { unknown: string } {
  const words = args.toLowerCase().split(' ').filter(Boolean)
  const asks: Ask[] = []

  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    const amount = words[i + 1]

    if (isDecor(word)) {
      asks.push({ decor: word })
    } else if (isVariant(word)) {
      asks.push({ variant: word })
    } else if (isMotion(word)) {
      asks.push({ motion: word })
    } else if (word === 'voile' && isCount(amount)) {
      asks.push({ veil: Number(amount) })
      i++
    } else if (word === 'flou' && isCount(amount)) {
      asks.push({ blur: Number(amount) })
      i++
    } else if (word === 'fond' && isCount(amount)) {
      asks.push({ bandVeil: Number(amount) })
      i++
    } else if ((word === 'bandeaux' || word === 'bandeau') && isYesNo(amount)) {
      asks.push({ bands: amount === 'oui' })
      i++
    } else if (word === 'rat') {
      asks.push({ replay: true })
    } else {
      return { unknown: word ?? '' }
    }
  }

  return asks
}

// Ce que le mod retient le temps d'une session ; un rechargement le remet à zéro.
const stage: {
  // Ce que le décor montre (sa scène et sa lumière), pour ne le reposer que s'il change.
  shown: string
  // « /decor rat » : la seconde où la poursuite rejouée a commencé.
  replay: number | undefined
  // La minuterie armée sur le prochain changement de scène.
  wake: Timer | undefined
  // Posée au démarrage de la session : relit l'heure et réarme la minuterie.
  recheck: (() => Promise<void>) | undefined
} = { shown: '', replay: undefined, wake: undefined, recheck: undefined }

function keyOf(settings: Settings, now: Date, chase: string): string {
  if (isAppTheme(settings.decor)) {
    // un thème d'un seul mode ne change jamais : sa clé ne porte pas la phase
    return onlyMode(settings.decor) === undefined ? `${settings.decor} ${phaseOf(settings.variant, now.getHours())}` : settings.decor
  }

  return `${sceneOf(settings, now, chase)} ${settings.light}`
}

// Le tour du rat en cours pour ces réglages : aucun sous un thème d'app.
function chaseFor(settings: Settings, now: Date): string {
  return isAppTheme(settings.decor) ? '' : chaseOf(now, stage.replay, settings.motion)
}

// Regarde l'heure et repose le décor s'il doit changer : le jour ou la nuit qui
// tombe en mode « heure », le tour du rat qui commence ou qui finit, la minute du
// décor figé, le scintillement de la tour. Puis s'arme pour le prochain changement,
// sauf sous un thème d'app, qui ne change que de mode, en « heure » (Teams, toujours
// sombre, jamais) : la vérification de chaque minute y suffit.
async function refresh($: EngineInterface): Promise<void> {
  const now = new Date(await $.clock.now())
  const hour = now.getHours()
  // relus à cette heure : le jour et la nuit ont chacun leur voile et leur flou
  const settings = await readSettings($, hour)

  if (stage.replay !== undefined && secondsOf(now) - stage.replay >= LOOP_SECONDS) {
    stage.replay = undefined
  }
  // un thème d'app n'a pas de poursuite : celle qu'on avait rejouée dans Paris s'arrête
  if (isAppTheme(settings.decor)) {
    stage.replay = undefined
  }
  const chase = chaseFor(settings, now)
  const key = keyOf(settings, now, chase)

  if (key !== stage.shown) {
    stage.shown = key
    await show($, settings, now, chase)
  }
  stage.wake?.cancel()
  // Un thème d'app n'a ni rat ni minute à suivre : seul son mode change, en « heure »,
  // à 8 h et à 21 h (sauf Teams, toujours sombre), et la vérification de chaque minute
  // suffit à cette bascule.
  stage.wake = isAppTheme(settings.decor)
    ? undefined
    : $.clock.after(untilNextTurn(now, stage.replay, settings.motion), () => refresh($))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: COMMAND,
      description:
        "Décors de l'app : choisir le décor (paris, frissons) ou un thème d'app (whatsapp, teams), la scène de Paris, le mouvement, le voile, le flou ou les bandeaux aérés",
      argumentHint:
        'paris | frissons | whatsapp | teams | auto | jour | nuit | heure | fixe | moments | anime | voile 0-95 | flou 0-16 | bandeaux oui/non | fond 0-95 | rat',
    })

    // une session qui commence repart de zéro, même sans rechargement du mod
    stage.wake?.cancel()
    stage.shown = ''
    stage.replay = undefined
    stage.recheck = () => refresh($)
    await refresh($)
    // Un filet, chaque minute : la minuterie du prochain changement peut manquer son
    // heure (poste en veille), et un réglage a pu changer depuis une autre session.
    $.clock.every(CHECK_EVERY_MS, () => refresh($))

    return next(e)
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    const asks = parse(e.args)

    if (!Array.isArray(asks)) {
      return { text: `Je ne connais pas « ${asks.unknown} ».\n${HELP}` }
    }
    const now = new Date(await $.clock.now())
    const hour = now.getHours()
    let settings = await readSettings($, hour)
    let bands = await readBands($)
    let wantsChase = false
    // Les mots lus sous un thème d'app qui n'y ont pas de sens : rien n'est écrit.
    const idle: string[] = []

    if (asks.length === 0) {
      return { text: `${describe(settings)}\n${describeMotion(settings)}\n${describeBands(bands, settings, hour)}\n${HELP}` }
    }
    // Dans l'ordre des mots : « frissons voile 40 » règle le voile de Frissons 80,
    // « jour voile 30 » celui du jour.
    for (const ask of asks) {
      if ('decor' in ask) {
        await $.store.set('decor', ask.decor)
        settings = { ...settings, decor: ask.decor, ...(await readGlass($, lightOf(ask.decor, settings.variant, hour))) }
      } else if ('variant' in ask) {
        await $.store.set('variant', ask.variant)
        settings = { ...settings, variant: ask.variant, ...(await readGlass($, lightOf(settings.decor, ask.variant, hour))) }
      } else if ('bands' in ask) {
        bands = ask.bands
        await $.store.set('bandeaux', bands)
      } else if (isAppTheme(settings.decor)) {
        // le décor en vigueur, quand le mot est lu, est un thème d'app
        idle.push('motion' in ask ? ask.motion : 'veil' in ask ? 'voile' : 'blur' in ask ? 'flou' : 'bandVeil' in ask ? 'fond' : 'rat')
      } else if ('motion' in ask) {
        await $.store.set('mouvement', ask.motion)
        settings = { ...settings, motion: ask.motion }
      } else if (settings.light !== undefined && 'veil' in ask) {
        settings = { ...settings, veil: clamp(ask.veil, VEIL_MIN, VEIL_MAX, GLASS[settings.light].veil) }
        await $.store.set(`voile-${settings.light}`, settings.veil)
      } else if (settings.light !== undefined && 'blur' in ask) {
        settings = { ...settings, blur: clamp(ask.blur, 0, BLUR_MAX, GLASS[settings.light].blur) }
        await $.store.set(`flou-${settings.light}`, settings.blur)
      } else if (settings.light !== undefined && 'bandVeil' in ask) {
        settings = { ...settings, bandVeil: clamp(ask.bandVeil, 0, VEIL_MAX, BAND_VEIL[settings.light]) }
        await $.store.set(`fond-${settings.light}`, settings.bandVeil)
      } else {
        wantsChase = true
      }
    }
    // Le rat ne passe que dans Paris : la poursuite part de cette seconde.
    let chased = ''

    if (wantsChase && settings.decor === 'paris') {
      stage.replay = secondsOf(now)
      chased = `\nUn rat traverse la rue : la poursuite se joue maintenant, pendant ${CHASE_LASTS}.`
    } else if (wantsChase) {
      chased = '\nLe rat ne passe que dans Paris : /decor paris rat.'
    }
    const unused = idle.map(word => `\n« ${word} » est sans effet sous ce thème.`).join('')
    const chase = chaseFor(settings, now)

    stage.shown = keyOf(settings, now, chase)
    const { set, unstyled } = await show($, settings, now, chase)
    const note =
      (set.isDrawn ? '' : `\n(Rien ne l'affiche ici : ${set.reason})`) +
      (unstyled ? '\n(Les bulles ne s\'affichent pas : ce Claude Code ne connaît pas la forme des messages ; couleurs et fond seuls.)' : '')

    // la minuterie de la session se règle sur la fin de la poursuite rejouée
    await stage.recheck?.()

    return {
      text: `${describe(settings)}\n${describeMotion(settings)}\n${describeBands(bands, settings, hour)}${unused}${chased}${note}`,
    }
  })


  // Les bandeaux des autres mods : aérés (un peu d'espace entre leurs lignes) et, à
  // la demande, posés sur un voile à eux. Le moteur empile les lignes qu'on lui
  // passe ; pour glisser l'espace entre elles, on les lui passe une à une.
  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    if (e.surface !== 'desktop' && e.surface !== 'mobile') {
      return next(e)
    }
    const dress = await read($, dressing)

    // Le bouton « Bandeaux » de session-tools a tout caché : ni espace ni voile à poser, qui
    // laisseraient une bande vide à la place des lignes.
    if (await areBandsHidden($)) {
      return next(e)
    }
    const isSpaced = dress.bands && e.props.rows.length > 1
    // Paris en « auto » suit le mode de l'app, que le mod ne voit pas : pas de voile.
    const fill =
      dress.veil > 0 && dress.tone !== 'auto' && e.props.rows.length > 0
        ? `rgba(${BAND_TINT[dress.tone]}, ${dress.veil / 100})`
        : undefined

    if (!isSpaced && fill === undefined) {
      return next(e)
    }
    const { Box } = $.ui.resolve(e)
    const lines = []

    if (isSpaced) {
      for (const row of e.props.rows) {
        lines.push(await next({ ...e, props: { ...e.props, rows: [row] } }))
      }
    } else {
      lines.push(await next(e))
    }
    const spaced = isSpaced ? ({ rowGap: 'sm' } as const) : {}
    const veiled = fill === undefined ? {} : ({ backgroundColor: fill, paddingX: 1, paddingY: 'xs' } as const)

    return (
      <Box flexDirection="column" {...spaced} {...veiled}>
        {lines}
      </Box>
    )
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if (e.surface !== 'desktop' && e.surface !== 'mobile') {
      return next(e)
    }
    // Le décor d'un autre mod reste à son auteur.
    if (e.props.plugin !== PLUGIN) {
      return next(e)
    }
    const drawing = drawingOf(e.props.scene, new Date(await $.clock.now()))

    if (drawing === undefined) {
      return next(e)
    }
    const { Svg } = $.ui.resolve(e)

    // Une image, pas un cadre interactif (`isInteractive`) : le décor ne répond ni au
    // survol ni aux clics, et le cadre se redessine sans cesse, même figé. Mesuré le
    // 09/12/2026, rendu et GPU de l'app au repos : un cœur et demi de processeur pour
    // Paris figé dans le cadre, un quart en image.
    return <Svg source={drawing.source} alt={drawing.alt} />
  })
}
