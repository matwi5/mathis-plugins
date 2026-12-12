import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { FRISSONS, PARIS, TEAMS, WHATSAPP } from '../hooks/palettes.js'
import { CAST } from '../hooks/scene-frissons.js'
import { LOOP_CLASSES, LOOP_SECONDS, STILL_BODY } from '../hooks/scene-paris.js'

const BACKDROP = {
  plugin: 'decors-pixel',
  component: 'Backdrop',
  requestId: 'backdrop',
  props: { scene: 'paris-auto', plugin: 'decors-pixel', glass: { blur: 0, opacity: 0.62 } },
} as const

// La limite d'un Svg : au-delà, la scène entière est refusée.
const SVG_LIMIT = 131072

// Les scènes de Paris, celles du tour du rat (les plus longues) et Frissons 80.
const SCENES = ['paris-auto', 'paris-jour', 'paris-nuit', 'paris-auto-rat', 'paris-jour-rat', 'paris-nuit-rat', 'frissons-80']

test('chaque scène est un Svg complet, sous la limite de taille', async ($, on) => {
  on('clock.now', () => ({ value: new Date(2026, 10, 16, 12, 0).getTime() }))
  for (const scene of SCENES) {
    const ui = await $.ui.mount({ ...BACKDROP, props: { ...BACKDROP.props, scene }, surface: 'desktop' })
    const svg = await ui.find({ type: 'Svg' })
    const source = String(svg?.props.source ?? '')

    expect(source.startsWith('<svg')).toBe(true)
    expect(source.endsWith('</svg>')).toBe(true)
    expect(source.length < SVG_LIMIT).toBe(true)
    // une image, pas un cadre interactif, qui se redessine sans cesse
    expect(svg?.props.isInteractive).toBeUndefined()
    // Paris : la nuit n'arrive par le mode sombre qu'en « auto »
    expect(source.includes('prefers-color-scheme')).toBe(scene.startsWith('paris-auto'))
    await ui.unmount()
  }
})

const sourceOf = async ($: Parameters<TestBody>[0], scene: string) => {
  const ui = await $.ui.mount({ ...BACKDROP, props: { ...BACKDROP.props, scene }, surface: 'desktop' })
  const source = String((await ui.find({ type: 'Svg' }))?.props.source ?? '')

  await ui.unmount()

  return source
}

test("l'horloge de Paris est mise à l'heure du poste", async ($, on) => {
  // 15 h 30 min 20 s : 1 820 s dans l'heure, 12 620 s depuis midi
  on('clock.now', () => ({ value: new Date(2026, 10, 16, 15, 30, 20).getTime() }))
  for (const scene of ['paris-auto', 'paris-jour', 'paris-nuit']) {
    const ui = await $.ui.mount({ ...BACKDROP, props: { ...BACKDROP.props, scene }, surface: 'desktop' })
    const source = String((await ui.find({ type: 'Svg' }))?.props.source ?? '')

    // l'horloge, et le scintillement de la tour, calé sur l'heure pile
    expect(source.includes('.hM{animation-delay:-1820s}.hH{animation-delay:-12620s}.sk{animation-delay:-1820s}</style>')).toBe(
      true,
    )
    expect(source.includes('.sk{animation:sk 3600s step-end infinite}')).toBe(true)
    // la boucle du chien et du chat, calée de même : 1 820 s, soit 20 s dans son tour
    expect(LOOP_SECONDS).toBe(150)
    expect(source.includes(`${LOOP_CLASSES}{animation-delay:-20s}`)).toBe(true)
    // et ce qui dérive (ici un nuage), pour qu'un dessin refait reprenne où il en était
    expect(/\.x0\{animation-delay:-[0-9.]+s\}/.test(source)).toBe(true)
    await ui.unmount()
  }
})

test('le tour du rat est une scène de Paris de plus, jouée une fois depuis la demie', async ($, on) => {
  // 12 h 30 min 40 s : la poursuite a commencé depuis 40 s
  const now = new Date(2026, 10, 16, 12, 30, 40).getTime()

  on('clock.now', () => ({ value: now }))
  for (const scene of ['paris-auto-rat', 'paris-jour-rat', 'paris-nuit-rat']) {
    const source = await sourceOf($, scene)

    // le rat et ses images clés, la poursuite à sa 40e seconde, jouée une seule fois
    expect(source.includes('@keyframes RX{')).toBe(true)
    expect(source.includes('<g class="RX">')).toBe(true)
    expect(source.includes(`${LOOP_CLASSES}{animation-delay:-40s}`)).toBe(true)
    expect(source.includes(`${LOOP_CLASSES}{animation-iteration-count:1;animation-fill-mode:forwards}`)).toBe(true)
    expect(source.length < SVG_LIMIT).toBe(true)
  }
  // la scène ordinaire, au même instant, n'a pas le rat
  expect((await sourceOf($, 'paris-nuit')).includes('@keyframes RX{')).toBe(false)
  // rejouée : la seconde de son départ est dans le nom de la scène
  const seconds = Math.floor(now / 1000)

  expect((await sourceOf($, `paris-nuit-rat-${seconds - 25}`)).includes(`${LOOP_CLASSES}{animation-delay:-25s}`)).toBe(true)
  // passé sa durée, le dessin reste sur sa dernière image : tout le monde hors champ
  expect((await sourceOf($, `paris-nuit-rat-${seconds - 500}`)).includes(`${LOOP_CLASSES}{animation-delay:-150s}`)).toBe(true)
  expect((await sourceOf($, 'paris-nuit-rat-hier')).includes(`${LOOP_CLASSES}{animation-delay:-150s}`)).toBe(true)
})

test('le téléphone reçoit les mêmes scènes', async ($, on) => {
  on('clock.now', () => ({ value: new Date(2026, 10, 16, 12, 0).getTime() }))
  for (const scene of ['paris-auto', 'frissons-80']) {
    const ui = await $.ui.mount({ ...BACKDROP, props: { ...BACKDROP.props, scene }, surface: 'mobile' })

    expect((await ui.find({ type: 'Svg' }))?.type).toBe('Svg')
    await ui.unmount()
  }
})

test("le décor d'un autre mod est laissé à son auteur", async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>autre</Text>
  })
  const ui = await $.ui.mount({
    ...BACKDROP,
    props: { ...BACKDROP.props, plugin: 'un-autre-mod', scene: 'frissons-80' },
    surface: 'desktop',
  })

  expect((await ui.find({ type: 'Text', text: /autre/ }))?.text).toBe('autre')
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  await ui.unmount()
})

// Un faux moteur, sans l'heure : le rangement en mémoire et les thèmes posés. `seed` :
// ce qui est déjà rangé ; par défaut le décor animé, celui que ces tests ont connu
// avant le réglage du mouvement (au départ, le décor est fixe).
const ANIMATED = { mouvement: 'anime' }

function shelves(on: Parameters<TestBody>[1], seed: Record<string, unknown> = ANIMATED) {
  const kept = new Map<string, unknown>(Object.entries(seed))
  const themes: Record<string, unknown>[] = []

  on('store.get', (_, e) => ({ value: kept.get(e.key) }))
  on('store.set', (_, e) => {
    kept.set(e.key, e.value)

    return { value: undefined }
  })
  on('theme.set', (_, e) => {
    themes.push(e)

    return { value: { isDrawn: true, requestId: 'backdrop' } }
  })
  const scenes = () => themes.map(theme => (theme.backdrop as { scene?: string }).scene)

  return { kept, themes, scenes }
}

// Le même, à une heure du poste que le test change : dix minutes après l'heure, hors
// du tour du rat.
function world(on: Parameters<TestBody>[1], clock: { hour: number }, seed?: Record<string, unknown>) {
  on('clock.now', () => ({ value: new Date(2026, 10, 16, clock.hour, 10).getTime() }))

  return shelves(on, seed)
}

// Une session ouverte sur une horloge que le test avance : ses minuteries tournent.
async function session($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], now: Date, seed?: Record<string, unknown>) {
  const time = mock.clock(on, { now: now.getTime() })
  const kept = shelves(on, seed)

  on('session.start', (_, e) => ({ cwd: e.cwd }) as never)
  on('command.register', () => ({ value: {} }) as never)
  await $.session.start({ surface: 'desktop', isInteractive: true, cwd: 'C:/w' } as never)
  await time.settle()

  return { time, ...kept }
}

test('à la demie, la scène de Paris passe au tour du rat, puis revient', async ($, on) => {
  const { time, scenes } = await session($, on, new Date(2026, 10, 16, 12, 29, 30))

  expect(scenes()).toEqual(['paris-auto'])
  // 12 h 30 min 1 s : le rat entre
  await time.advance(31_000)
  expect(scenes()).toEqual(['paris-auto', 'paris-auto-rat'])
  // la poursuite finie, la scène ordinaire revient, et rien d'autre ne bouge jusqu'à la demie suivante
  await time.advance(LOOP_SECONDS * 1000)
  expect(scenes()).toEqual(['paris-auto', 'paris-auto-rat', 'paris-auto'])
  await time.advance(50 * 60_000)
  expect(scenes()).toEqual(['paris-auto', 'paris-auto-rat', 'paris-auto'])
  await time.advance(8 * 60_000)
  expect(scenes().at(-1)).toBe('paris-auto-rat')
})

test('/decor rat rejoue la poursuite tout de suite, dans Paris seulement', async ($, on) => {
  const { time, scenes } = await session($, on, new Date(2026, 10, 16, 12, 10))
  const from = Math.floor(time.now() / 1000)
  const ran = await run($, 'nuit rat')

  expect(String(ran.text)).toContain('Un rat traverse la rue : la poursuite se joue maintenant, pendant 2 min 30 s.')
  expect(scenes().at(-1)).toBe(`paris-nuit-rat-${from}`)
  // 40 s plus tard, un dessin refait en est à la 40e seconde de la poursuite
  await time.advance(40_000)
  expect((await sourceOf($, `paris-nuit-rat-${from}`)).includes(`${LOOP_CLASSES}{animation-delay:-40s}`)).toBe(true)
  // un autre réglage, pendant la poursuite, ne l'arrête pas
  await run($, 'voile 30')
  expect(scenes().at(-1)).toBe(`paris-nuit-rat-${from}`)
  // à sa fin, la scène ordinaire revient d'elle-même
  await time.advance((LOOP_SECONDS - 40) * 1000 + 1000)
  expect(scenes().at(-1)).toBe('paris-nuit')
  // Frissons 80 n'a pas de rat
  const refused = await run($, 'frissons rat')

  expect(String(refused.text)).toContain('Le rat ne passe que dans Paris')
  expect(scenes().at(-1)).toBe('frissons-80')
})

test('Frissons 80 ne change pas à la demie', async ($, on) => {
  const { time, scenes } = await session($, on, new Date(2026, 10, 16, 12, 29, 30))

  await run($, 'frissons')
  const before = scenes().length

  await time.advance(5 * 60_000)
  expect(scenes()).toHaveLength(before)
  expect(scenes().at(-1)).toBe('frissons-80')
})

function run($: Parameters<TestBody>[0], args: string) {
  return $.command.run({
    command: 'decor',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 80 },
  })
}

test('la commande retient la scène de Paris, son voile et son flou', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 })
  const ran = await run($, 'nuit voile 80 flou 3')

  expect(String(ran.text)).toContain('nuit')
  expect(kept.get('variant')).toBe('nuit')
  expect(kept.get('voile-paris-nuit')).toBe(80)
  expect(kept.get('flou-paris-nuit')).toBe(3)
  expect(themes).toHaveLength(1)
  expect(themes[0]).toMatchObject({
    overrideColorScheme: 'dark',
    backdrop: { scene: 'paris-nuit', glass: { blur: 3, opacity: 0.8 } },
  })
})

test('Frissons 80 a son voile et son flou, sans toucher à ceux de Paris', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 })

  await run($, 'voile 40')
  // sans réglage : le voile et le flou de départ de Frissons 80
  await run($, 'frissons')
  expect(themes[1]).toMatchObject({ backdrop: { scene: 'frissons-80', glass: { blur: 2, opacity: 0.5 } } })
  // en « auto », l'app garde son mode : le thème ne lui en impose aucun
  expect(themes[1]?.overrideColorScheme).toBeUndefined()
  const ran = await run($, 'voile 35 flou 6')

  expect(String(ran.text)).toContain("Décor Frissons 80 : thème celui de l'app")
  expect(kept.get('decor')).toBe('frissons')
  expect(kept.get('voile-frissons-nuit')).toBe(35)
  expect(kept.get('flou-frissons-nuit')).toBe(6)
  expect(themes[2]).toMatchObject({ backdrop: { scene: 'frissons-80', glass: { blur: 6, opacity: 0.35 } } })
  // le retour à Paris retrouve son voile (en « auto », celui de la nuit)
  await run($, 'paris')
  expect(kept.get('voile-paris-nuit')).toBe(40)
  expect(themes[3]).toMatchObject({ backdrop: { scene: 'paris-auto', glass: { blur: 0, opacity: 0.4 } } })
})

test('Frissons 80 a un thème clair et un thème sombre, sous le même décor', async ($, on) => {
  const clock = { hour: 12 }
  const { themes } = world(on, clock)
  const colors = () => Object.keys((themes.at(-1)?.colors as typeof FRISSONS).inputs).sort()

  // jour : le thème clair, son voile et son flou ; le décor reste celui de la nuit
  expect(String((await run($, 'frissons jour')).text)).toContain('Décor Frissons 80 : thème clair, voile 90 %, flou 4')
  expect(themes.at(-1)).toMatchObject({
    overrideColorScheme: 'light',
    backdrop: { scene: 'frissons-80', glass: { blur: 4, opacity: 0.9 } },
  })
  expect(colors()).toEqual(['dark', 'light'])
  // nuit : le thème sombre, le même décor
  await run($, 'nuit')
  expect(themes.at(-1)).toMatchObject({
    overrideColorScheme: 'dark',
    backdrop: { scene: 'frissons-80', glass: { blur: 2, opacity: 0.5 } },
  })
  // heure : clair de 8 h à 21 h, sombre ensuite
  await run($, 'heure')
  expect(themes.at(-1)).toMatchObject({ overrideColorScheme: 'light', backdrop: { scene: 'frissons-80' } })
  clock.hour = 22
  await run($, 'heure')
  expect(themes.at(-1)).toMatchObject({ overrideColorScheme: 'dark', backdrop: { scene: 'frissons-80' } })
})

test('Paris a un voile et un flou pour le jour, et d\'autres pour la nuit', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 })

  // au départ : le même voile, du flou le jour, net la nuit
  await run($, 'jour')
  expect(themes[0]).toMatchObject({ backdrop: { scene: 'paris-jour', glass: { blur: 5, opacity: 0.6 } } })
  await run($, 'nuit')
  expect(themes[1]).toMatchObject({ backdrop: { scene: 'paris-nuit', glass: { blur: 0, opacity: 0.6 } } })
  // un réglage vaut pour la lumière affichée, sans toucher à l'autre
  const ran = await run($, 'jour voile 35')

  expect(String(ran.text)).toContain('voile 35 %, flou 5 (réglages du jour)')
  expect(kept.get('voile-paris-jour')).toBe(35)
  expect(kept.get('voile-paris-nuit')).toBeUndefined()
  await run($, 'nuit')
  expect(themes[3]).toMatchObject({ backdrop: { scene: 'paris-nuit', glass: { blur: 0, opacity: 0.6 } } })
})

test('un mot inconnu ne change rien', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 })
  // « voile » sans nombre n'est pas compris, et « frissons », avant lui, n'est pas appliqué
  const ran = await run($, 'frissons voile beaucoup')

  expect(String(ran.text)).toContain('« voile »')
  expect([...kept.keys()]).toEqual(['mouvement'])
  expect(themes).toHaveLength(0)
})

test("en mode heure, la scène de Paris suit l'heure du poste : jour de 8 h à 21 h", async ($, on) => {
  const clock = { hour: 12 }
  const { kept, themes } = world(on, clock)

  for (const hour of [12, 20, 21, 7, 8]) {
    clock.hour = hour
    await run($, 'heure')
  }
  expect(kept.get('variant')).toBe('heure')
  expect(themes.map(theme => (theme.backdrop as { scene?: string }).scene)).toEqual([
    'paris-jour',
    'paris-jour',
    'paris-nuit',
    'paris-nuit',
    'paris-jour',
  ])
})

test('les palettes générées sont entières, en clair et en sombre', () => {
  const modes = (palette: typeof PARIS) => Object.keys(palette.inputs).sort()

  expect(modes(PARIS)).toEqual(['dark', 'light'])
  expect(modes(FRISSONS)).toEqual(['dark', 'light'])
  expect(modes(WHATSAPP)).toEqual(['dark', 'light'])
  for (const inputs of [
    PARIS.inputs.light,
    PARIS.inputs.dark,
    FRISSONS.inputs.light,
    FRISSONS.inputs.dark,
    WHATSAPP.inputs.light,
    WHATSAPP.inputs.dark,
  ]) {
    const colors = Object.values(inputs ?? {})

    // une centaine de couleurs par mode, chacune en hexadécimal à six chiffres
    expect(colors.length > 90).toBe(true)
    expect(colors.filter(color => !/^#[0-9a-f]{6}$/i.test(color))).toEqual([])
  }
})

test('les bandeaux ont un voile à eux, aucun au départ, que /decor fond règle', async ($, on) => {
  const { kept } = world(on, { hour: 12 })
  const row = (plugin: string) => ({ plugin, tree: { type: 'Text', props: {}, children: [plugin] } }) as never
  const props = { ...BANDS.props, rows: [row('git-board'), row('stats-board')] }
  const fills = async () => {
    const ui = await $.ui.mount({ ...BANDS, props, surface: 'desktop' })
    const found = (await ui.findAll({ type: 'Box' })).map(box => box.props.backgroundColor)

    await ui.unmount()

    return found.filter(fill => fill !== undefined)
  }

  // aucun au départ ; de jour, il est clair
  expect(String((await run($, 'jour')).text)).toContain('Bandeaux : aérés, sans fond.')
  expect(await fills()).toEqual([])
  // réglé pour le jour seulement
  await run($, 'fond 80')
  expect(kept.get('fond-paris-jour')).toBe(80)
  expect(await fills()).toEqual(['rgba(252, 249, 243, 0.8)'])
  // la nuit : aucun au départ, sombre quand on en demande un
  expect(String((await run($, 'nuit')).text)).toContain('Bandeaux : aérés, sans fond.')
  expect(await fills()).toEqual([])
  await run($, 'fond 40')
  expect(await fills()).toEqual(['rgba(11, 13, 26, 0.4)'])
  // en « auto », le mod ne voit pas le mode de l'app : pas de voile, et la commande le dit
  expect(String((await run($, 'auto')).text)).toContain('qui ne se pose pas en « auto »')
  expect(await fills()).toEqual([])
})

const BANDS = {
  plugin: 'decors-pixel',
  component: 'AbovePromptList',
  requestId: 'bandeaux',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 6,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 6 },
    view: {},
  },
} as const

test('quand session-tools a caché tous les bandeaux, ni espace ni voile ne restent à leur place', async ($, on) => {
  const state = { hidden: false }

  world(on, { hour: 12 })
  // la valeur de session-tools, lue seulement
  on('state.get', (_, e, next) =>
    e.plugin === 'session-tools' && e.key === 'areBandsHidden' ? { value: { value: state.hidden, version: 0 } } : next(e),
  )
  const row = (plugin: string) => ({ plugin, tree: { type: 'Text', props: {}, children: [plugin] } }) as never
  const props = { ...BANDS.props, rows: [row('git-board'), row('stats-board')] }
  const boxes = async () => {
    const ui = await $.ui.mount({ ...BANDS, props, surface: 'desktop' })
    const found = (await ui.findAll({ type: 'Box' })).filter(box => box.props.rowGap !== undefined || box.props.backgroundColor !== undefined)

    await ui.unmount()

    return found.length
  }

  // de nuit, avec un voile sous les bandeaux : la boîte du mod est là
  await run($, 'nuit fond 40')
  expect(await boxes()).toBe(1)
  state.hidden = true
  expect(await boxes()).toBe(0)
})

test("les bandeaux sont aérés ligne par ligne, sans fond, tant qu'on ne le coupe pas", async ($, on) => {
  const { kept } = world(on, { hour: 12 })
  // Une ligne par mod, telle que le moteur la passe : il les empile lui-même.
  const row = (plugin: string) => ({ plugin, tree: { type: 'Text', props: {}, children: [plugin] } }) as never
  const props = { ...BANDS.props, rows: [row('git-board'), row('flow-board'), row('stats-board')] }
  const ui = await $.ui.mount({ ...BANDS, props, surface: 'desktop' })

  // les lignes, dans l'ordre, réunies dans une boîte qui les espace, sans couleur de fond
  expect((await ui.findAll({ type: 'Text' })).map(found => found.text)).toEqual(['git-board', 'flow-board', 'stats-board'])
  const spaced = (await ui.findAll({ type: 'Box' })).filter(found => found.props.rowGap !== undefined)

  expect(spaced).toHaveLength(1)
  expect(spaced[0]?.props).toEqual({ flexDirection: 'column', rowGap: 'sm' })
  expect(spaced[0]?.children).toHaveLength(3)
  await ui.unmount()

  // coupé : le moteur empile tout d'un coup, comme sans le mod (le singulier est compris aussi)
  expect(String((await run($, 'bandeau non')).text)).toContain('Bandeaux : serrés, sans fond.')
  expect(kept.get('bandeaux')).toBe(false)
  const plain = await $.ui.mount({ ...BANDS, props, surface: 'desktop' })

  expect((await plain.findAll({ type: 'Text' })).map(found => found.text)).toEqual(['git-board', 'flow-board', 'stats-board'])
  expect((await plain.findAll({ type: 'Box' })).filter(found => found.props.rowGap !== undefined)).toHaveLength(0)
  await plain.unmount()
})

test('au départ, le décor est fixe : une scène figée par minute, sans le rat de la demie', async ($, on) => {
  const { time, scenes } = await session($, on, new Date(2026, 10, 16, 12, 29, 30), {})

  expect(scenes()).toEqual(['paris-auto_fige-1229'])
  // 12 h 30 min 1 s : la minute change, le rat ne passe pas
  await time.advance(31_000)
  expect(scenes()).toEqual(['paris-auto_fige-1229', 'paris-auto_fige-1230'])
  await time.advance(5 * 60_000)
  expect(scenes().at(-1)).toBe('paris-auto_fige-1235')
  expect(scenes().filter(scene => !scene?.includes('_fige'))).toEqual([])
})

test("le décor figé est arrêté sur une image : horloge à l'heure, chien et chat assis", async ($, on) => {
  // 15 h 30 min 20 s ; figé, l'horloge est à la minute : 1 800 s dans l'heure, 12 600 s depuis midi
  on('clock.now', () => ({ value: new Date(2026, 10, 16, 15, 30, 20).getTime() }))
  const still = await sourceOf($, 'paris-nuit_fige-1530')

  expect(still.includes('*{animation-play-state:paused!important}')).toBe(true)
  // la boucle arrêtée à sa 90e seconde, quand ils sont assis côte à côte
  expect(still.includes(`${LOOP_CLASSES}{animation-delay:-90s}`)).toBe(true)
  expect(still.includes('.hM{animation-delay:-1800s}.hH{animation-delay:-12600s}')).toBe(true)
  expect(still.includes('@keyframes RX{')).toBe(false)
  // le rat, immobile, les guette de loin, à gauche
  expect(still.includes(STILL_BODY)).toBe(true)
  expect(still.endsWith('</svg>')).toBe(true)
  expect(still.length < SVG_LIMIT).toBe(true)
  // l'animé ne s'arrête pas, et n'a pas ce rat-là
  const moving = await sourceOf($, 'paris-nuit')

  expect(moving.includes('animation-play-state')).toBe(false)
  expect(moving.includes(STILL_BODY)).toBe(false)
  // Frissons 80 figé : la rencontre avancée au moment de l'aperçu, puis arrêtée
  const frissons = await sourceOf($, 'frissons-80_fige')

  expect(frissons.includes(`${CAST}{animation-delay:-31s}*{animation-play-state:paused!important}</style>`)).toBe(true)
  expect(frissons.length < SVG_LIMIT).toBe(true)
  expect((await sourceOf($, 'frissons-80')).includes('animation-play-state')).toBe(false)
})

test('en moments, Paris ne bouge que pour le rat de la demie et le scintillement de la tour', async ($, on) => {
  const { time, scenes } = await session($, on, new Date(2026, 10, 16, 12, 29, 30), { mouvement: 'moments' })

  expect(scenes()).toEqual(['paris-auto_fige-1229'])
  // 12 h 30 min 1 s : le rat entre, animé
  await time.advance(31_000)
  expect(scenes().at(-1)).toBe('paris-auto-rat')
  // la poursuite finie, le décor se fige de nouveau
  await time.advance(LOOP_SECONDS * 1000)
  expect(scenes().at(-1)).toBe('paris-auto_fige-1232')
  // 13 h pile : la tour scintille (en « auto », c'est peut-être la nuit), cinq minutes
  await time.advance(28 * 60_000)
  expect(scenes().at(-1)).toBe('paris-auto')
  await time.advance(5 * 60_000)
  expect(scenes().at(-1)).toBe('paris-auto_fige-1305')
})

test('en moments, Paris de jour reste figé à l\'heure pile : la tour ne scintille que la nuit', async ($, on) => {
  const { time, scenes } = await session($, on, new Date(2026, 10, 16, 12, 59, 30), { mouvement: 'moments', variant: 'jour' })

  await time.advance(31_000)
  expect(scenes()).toEqual(['paris-jour_fige-1259', 'paris-jour_fige-1300'])
})

test('fixe, /decor rat joue quand même la poursuite, puis le décor se fige', async ($, on) => {
  const { time, scenes } = await session($, on, new Date(2026, 10, 16, 12, 10), {})
  const from = Math.floor(time.now() / 1000)

  await run($, 'nuit rat')
  expect(scenes().at(-1)).toBe(`paris-nuit-rat-${from}`)
  await time.advance(LOOP_SECONDS * 1000 + 1000)
  expect(scenes().at(-1)).toBe('paris-nuit_fige-1212')
})

test('la commande règle le mouvement, le garde et le dit', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 }, {})

  expect(String((await run($, '')).text)).toContain('Mouvement : fixe, le décor ne bouge pas.')
  const ran = await run($, 'nuit anime')

  expect(kept.get('mouvement')).toBe('anime')
  expect(String(ran.text)).toContain('Mouvement : animé')
  expect(themes.at(-1)).toMatchObject({ backdrop: { scene: 'paris-nuit' } })
  await run($, 'fixe')
  expect(themes.at(-1)).toMatchObject({ backdrop: { scene: 'paris-nuit_fige-1210' } })
  // Frissons 80 n'a pas de moment : figé
  expect(String((await run($, 'frissons moments')).text)).toContain("moments (Frissons 80 n'en a pas : fixe)")
  expect(themes.at(-1)).toMatchObject({ backdrop: { scene: 'frissons-80_fige' } })
})

test('/decor whatsapp pose les couleurs de WhatsApp sur une scène immobile, aux panneaux transparents', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 })
  const ran = await run($, 'whatsapp')

  expect(kept.get('decor')).toBe('whatsapp')
  expect(themes).toHaveLength(1)
  expect(themes[0]?.colors).toEqual(WHATSAPP)
  // une scène immobile sous des panneaux transparents : aucun rectangle sous les bandeaux
  expect(themes[0]).toMatchObject({ backdrop: { scene: 'theme-whatsapp', glass: { blur: 0, opacity: 0 } } })
  expect(themes[0]?.overrideColorScheme).toBeUndefined()
  expect(String(ran.text)).toContain('Thème WhatsApp')
})

test('sous WhatsApp, auto laisse son mode à l\'app, jour et nuit le forcent, heure bascule à 8 h et à 21 h', async ($, on) => {
  const clock = { hour: 12 }
  const { themes } = world(on, clock)

  expect(String((await run($, 'whatsapp jour')).text)).toContain('Thème WhatsApp : clair')
  expect(themes.at(-1)).toMatchObject({ overrideColorScheme: 'light', backdrop: { scene: 'theme-whatsapp', glass: { blur: 0, opacity: 0 } } })
  await run($, 'nuit')
  expect(themes.at(-1)).toMatchObject({ overrideColorScheme: 'dark', backdrop: { scene: 'theme-whatsapp', glass: { blur: 0, opacity: 0 } } })
  await run($, 'auto')
  expect(themes.at(-1)?.overrideColorScheme).toBeUndefined()
  await run($, 'heure')
  expect(themes.at(-1)?.overrideColorScheme).toBe('light')
  clock.hour = 22
  await run($, 'heure')
  expect(themes.at(-1)?.overrideColorScheme).toBe('dark')
})

test('sous WhatsApp, voile, flou, fond, rat et le mouvement sont sans effet et n\'écrivent rien', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 })
  const erased: string[] = []

  on('store.delete', (_, e) => {
    erased.push(e.key)

    return { value: undefined }
  })
  await run($, 'whatsapp')
  const before = new Map(kept)
  const ran = String((await run($, 'voile 10 flou 2 fond 20 rat fixe moments anime bandeaux non')).text)

  for (const word of ['voile', 'flou', 'fond', 'rat', 'fixe', 'moments', 'anime']) {
    expect(ran).toContain(`« ${word} » est sans effet sous ce thème.`)
  }
  // seuls les bandeaux, qui valent pour tous les décors, sont écrits
  expect(Object.fromEntries(kept)).toEqual({ ...Object.fromEntries(before), bandeaux: false })
  expect(erased).toEqual([])
  expect(themes.at(-1)).toMatchObject({ backdrop: { scene: 'theme-whatsapp', glass: { blur: 0, opacity: 0 } } })
  expect(ran).not.toContain('Un rat traverse la rue')
})

test('un mot se lit sous le décor en vigueur quand il arrive dans la ligne', async ($, on) => {
  const { kept } = world(on, { hour: 12 })

  // lu sous Paris (en « auto » : la nuit), le voile est celui de Paris, puis WhatsApp est posé
  await run($, 'voile 30 whatsapp')
  expect(kept.get('voile-paris-nuit')).toBe(30)
  expect(kept.get('decor')).toBe('whatsapp')
  // lu sous WhatsApp, le voile n'écrit rien, et la ligne finit sous Paris, son voile inchangé
  const ran = String((await run($, 'whatsapp voile 45 paris')).text)

  expect(ran).toContain('« voile » est sans effet sous ce thème.')
  expect(kept.get('voile-paris-nuit')).toBe(30)
  expect(kept.get('decor')).toBe('paris')
})

test('après WhatsApp, Paris retrouve son voile, son fond et son mouvement', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 }, {})

  await run($, 'paris voile 40 fond 55 anime')
  await run($, 'whatsapp voile 10 fond 20 fixe')
  await run($, 'paris')
  expect(kept.get('voile-paris-nuit')).toBe(40)
  expect(kept.get('fond-paris-nuit')).toBe(55)
  expect(kept.get('mouvement')).toBe('anime')
  expect([...kept.keys()].filter(key => key.includes('whatsapp'))).toEqual([])
  expect(themes.at(-1)).toMatchObject({ backdrop: { scene: 'paris-auto', glass: { opacity: 0.4 } } })
})

test('sous WhatsApp, aucun voile sous les bandeaux, même réglé sous Paris', async ($, on) => {
  world(on, { hour: 12 })
  const row = (plugin: string) => ({ plugin, tree: { type: 'Text', props: {}, children: [plugin] } }) as never
  const props = { ...BANDS.props, rows: [row('git-board'), row('stats-board')] }
  const fills = async () => {
    const ui = await $.ui.mount({ ...BANDS, props, surface: 'desktop' })
    const found = (await ui.findAll({ type: 'Box' })).map(box => box.props.backgroundColor)

    await ui.unmount()

    return found.filter(fill => fill !== undefined)
  }

  await run($, 'nuit fond 55')
  expect(await fills()).toEqual(['rgba(11, 13, 26, 0.55)'])
  expect(String((await run($, 'whatsapp')).text)).toContain('Bandeaux : aérés, sans fond.')
  expect(await fills()).toEqual([])
})

test('sous WhatsApp, le thème ne se repose pas à chaque minute, et le rat de la demie ne passe pas', async ($, on) => {
  const { time, themes } = await session($, on, new Date(2026, 10, 16, 12, 28, 0), { decor: 'whatsapp', mouvement: 'anime' })

  expect(themes).toHaveLength(1)
  expect(themes[0]).toMatchObject({ backdrop: { scene: 'theme-whatsapp', glass: { blur: 0, opacity: 0 } } })
  // la demie passe, puis toute la poursuite : rien ne bouge
  await time.advance(8 * 60_000)
  expect(themes).toHaveLength(1)
})

test('/decor sans mot dit le thème WhatsApp, et une valeur gardée inconnue retombe sur Paris', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 }, { decor: 'whatsapp', variant: 'nuit' })
  const said = String((await run($, '')).text)

  expect(said).toContain('Thème WhatsApp : sombre, sans voile ni animation.')
  expect(said).toContain('whatsapp')
  // une valeur qu'une version plus récente aurait écrite
  kept.set('decor', 'un-theme-a-venir')
  await run($, 'nuit')
  expect(themes.at(-1)).toMatchObject({ backdrop: { scene: 'paris-nuit_fige-1210' } })
})

test('sous WhatsApp en mode heure, la vérification de chaque minute passe au sombre à 21 h', async ($, on) => {
  const { time, themes } = await session($, on, new Date(2026, 10, 16, 20, 59, 0), { decor: 'whatsapp', variant: 'heure' })

  expect(themes).toHaveLength(1)
  expect(themes[0]?.overrideColorScheme).toBe('light')
  await time.advance(2 * 60_000)
  expect(themes).toHaveLength(2)
  expect(themes[1]).toMatchObject({ overrideColorScheme: 'dark', backdrop: { scene: 'theme-whatsapp', glass: { blur: 0, opacity: 0 } } })
})

test("les scènes des thèmes d'app sont des images immobiles, sous la limite de taille", async ($, on) => {
  on('clock.now', () => ({ value: new Date(2026, 10, 16, 12, 0).getTime() }))
  const whatsapp = await sourceOf($, 'theme-whatsapp')
  const teams = await sourceOf($, 'theme-teams')

  for (const source of [whatsapp, teams]) {
    expect(source.startsWith('<svg')).toBe(true)
    expect(source.endsWith('</svg>')).toBe(true)
    expect(source.length < SVG_LIMIT).toBe(true)
    // rien ne bouge
    expect(source.includes('animation')).toBe(false)
  }
  // WhatsApp : une tuile de dessins au trait répétée, aux couleurs relevées, qui suivent
  // le mode que l'app affiche, « auto » compris
  expect(whatsapp.includes('<pattern id="p" width="240" height="240"')).toBe(true)
  expect((whatsapp.match(/<path class="d"/g) ?? []).length > 5).toBe(true)
  expect(whatsapp.includes('.b{fill:#f5f1eb}.d{stroke:#eae0d3}@media (prefers-color-scheme:dark){.b{fill:#161717}')).toBe(true)
  // Teams : le fond de la conversation en sombre, uni
  expect(teams.includes('fill="#1f1f1f"')).toBe(true)
})

test("la scène d'un thème d'app est une image, pas un cadre interactif", async ($, on) => {
  on('clock.now', () => ({ value: new Date(2026, 10, 16, 12, 0).getTime() }))
  const ui = await $.ui.mount({ ...BACKDROP, props: { ...BACKDROP.props, scene: 'theme-whatsapp' }, surface: 'desktop' })

  expect((await ui.find({ type: 'Svg' }))?.props.isInteractive).toBeUndefined()
  await ui.unmount()
})

test('sous WhatsApp, les messages sont des bulles à queue, là où le moteur prend leur forme', async ($, on) => {
  const { themes } = world(on, { hour: 12 })

  const ran = String((await run($, 'whatsapp')).text)
  const set = themes.at(-1) as { style?: Record<string, { fill?: { vector: { slice: number; paths: { color: string }[] } } }> }

  expect(themes.at(-1)).toMatchObject({ colors: WHATSAPP, backdrop: { scene: 'theme-whatsapp', glass: { blur: 0, opacity: 0 } } })
  // Un Claude Code qui ne connaît pas la forme des messages (2.1.325) refuse le thème qui
  // la porte avant ce crochet : il n'y voit que le repli, un seul thème, sans elle.
  expect(themes).toHaveLength(1)
  // … et la commande le dit : sans cette phrase, des bulles absentes font échouer le test
  if (set.style === undefined) {
    expect(ran).toContain('Les bulles ne s\'affichent pas')

    return
  }
  expect(ran).not.toContain('Les bulles ne s\'affichent pas')
  // la bulle de la personne et celle de Claude, découpées en neuf, à la couleur de message de la palette
  expect(set.style?.UserMessage?.fill?.vector.slice).toBe(16)
  expect(set.style?.UserMessage?.fill?.vector.paths[0]?.color).toBe('bg-user-message')
  expect(set.style?.AssistantMessage?.fill?.vector.paths[0]?.color).toBe('bg-assistant-message')
  expect(set.style).toMatchObject({
    Text: { fontFamily: ['sans'], fontSize: 14, lineHeight: 19 },
    UserMessage: { backgroundColor: 'bg-user-message', color: 'text-user-message' },
    AssistantMessage: { backgroundColor: 'bg-assistant-message', color: 'text-assistant-message' },
    ToolUse: { backgroundColor: 'surface-1' },
  })
})

test('les couleurs des bulles de WhatsApp sont celles du relevé, dans les deux modes', () => {
  expect(WHATSAPP.inputs.light).toMatchObject({
    'bg-user-message': '#d9fdd3',
    'text-user-message': '#0a0a0a',
    'bg-assistant-message': '#ffffff',
    'text-assistant-message': '#0a0a0a',
  })
  expect(WHATSAPP.inputs.dark).toMatchObject({
    'bg-user-message': '#144d37',
    'text-user-message': '#fafafa',
    'bg-assistant-message': '#242626',
    'text-assistant-message': '#fafafa',
  })
})

test('quand le moteur refuse la forme des messages, WhatsApp garde ses couleurs et son fond', async ($, on) => {
  const kept = new Map<string, unknown>([['mouvement', 'anime']])
  const themes: Record<string, unknown>[] = []

  on('clock.now', () => ({ value: new Date(2026, 10, 16, 12, 10).getTime() }))
  on('store.get', (_, e) => ({ value: kept.get(e.key) }))
  on('store.set', (_, e) => {
    kept.set(e.key, e.value)

    return { value: undefined }
  })
  // un moteur qui refuse tout thème qui porte la forme des messages
  on('theme.set', (_, e) => {
    // le refus d'un moteur qui ne connaît pas la forme des messages, avec son texte
    if ('style' in e) {
      return { deny: 'theme.set does not know the attribute "style"' }
    }
    themes.push(e)

    return { value: { isDrawn: true, requestId: 'backdrop' } }
  })
  const ran = String((await run($, 'whatsapp')).text)

  expect(ran).toContain('Thème WhatsApp')
  expect(themes).toHaveLength(1)
  expect(themes[0]).toMatchObject({ colors: WHATSAPP, backdrop: { scene: 'theme-whatsapp', glass: { blur: 0, opacity: 0 } } })
  expect('style' in (themes[0] ?? {})).toBe(false)
})

test('/decor teams pose un thème sombre seul : les couleurs de Teams, une scène unie et ses bulles', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 })
  const ran = String((await run($, 'teams')).text)

  expect(kept.get('decor')).toBe('teams')
  expect(themes).toHaveLength(1)
  // en « auto » aussi, le thème reste sombre
  expect(themes[0]).toMatchObject({ colors: TEAMS, backdrop: { scene: 'theme-teams', glass: { blur: 0, opacity: 0 } }, overrideColorScheme: 'dark' })
  expect(ran).toContain('Thème Teams : toujours sombre')
  const style = (themes[0] as { style?: Record<string, Record<string, unknown>> }).style

  // un Claude Code qui ne connaît pas la forme des messages n'en voit que le repli, et la
  // commande le dit : sans cette phrase, des bulles absentes font échouer le test
  if (style === undefined) {
    expect(ran).toContain('Les bulles ne s\'affichent pas')

    return
  }
  expect(ran).not.toContain('Les bulles ne s\'affichent pas')
  expect(style).toMatchObject({
    Text: { fontFamily: ['sans'], fontSize: 14, lineHeight: 20 },
    UserMessage: { backgroundColor: 'bg-user-message', color: 'text-user-message', radius: [6, 0, 6, 6] },
    AssistantMessage: { backgroundColor: 'bg-assistant-message', color: 'text-assistant-message', radius: [6, 6, 6, 0] },
  })
  // sans ombre, même là où l'app en poserait une d'elle-même
  for (const bubble of [style.UserMessage, style.AssistantMessage]) {
    expect(bubble).toMatchObject({ paddingTop: 6, paddingX: 15, paddingBottom: 8, shadow: 'none' })
  }
})

test('la palette de Teams n\'a que son mode sombre, aux couleurs relevées dans le client', () => {
  expect(Object.keys(TEAMS.inputs)).toEqual(['dark'])
  expect(TEAMS.inputs.dark).toMatchObject({
    'bg-user-message': '#2b2b40',
    'text-user-message': '#ffffff',
    'bg-assistant-message': '#292929',
    'text-assistant-message': '#ffffff',
  })
  const colors = Object.values(TEAMS.inputs.dark ?? {})

  expect(colors.length > 90).toBe(true)
  expect(colors.filter(color => !/^#[0-9a-f]{6}$/i.test(color))).toEqual([])
})

test('sous Teams, auto, jour, nuit et heure gardent leur clé mais le thème reste sombre', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 })

  await run($, 'teams')
  for (const word of ['jour', 'nuit', 'heure', 'auto']) {
    const ran = String((await run($, word)).text)

    expect(kept.get('variant')).toBe(word)
    expect(ran).toContain("auto, jour, nuit et heure n'y changent rien")
  }
  expect(themes.every(theme => theme.overrideColorScheme === 'dark')).toBe(true)
})

test('sous Teams en mode heure, rien ne se repose à 21 h ni à la demie', async ($, on) => {
  const { time, themes } = await session($, on, new Date(2026, 10, 16, 20, 25, 0), { decor: 'teams', variant: 'heure', mouvement: 'anime' })

  expect(themes).toHaveLength(1)
  await time.advance(40 * 60_000)
  expect(themes).toHaveLength(1)
})

test('sous Teams, les mots sans objet n\'écrivent rien, et un mot se lit sous le décor en vigueur', async ($, on) => {
  const { kept } = world(on, { hour: 12 }, {})

  await run($, 'paris voile 40 fond 55 anime')
  const ran = String((await run($, 'teams voile 10 flou 2 fond 20 rat fixe')).text)

  for (const word of ['voile', 'flou', 'fond', 'rat', 'fixe']) {
    expect(ran).toContain(`« ${word} » est sans effet sous ce thème.`)
  }
  expect([...kept.keys()].filter(key => key.includes('teams'))).toEqual([])
  // lu sous Paris, le voile est celui de Paris ; lu sous Teams, il n'écrit rien
  await run($, 'paris voile 30 teams')
  expect(kept.get('voile-paris-nuit')).toBe(30)
  await run($, 'teams voile 45 paris')
  expect(kept.get('voile-paris-nuit')).toBe(30)
  expect(kept.get('fond-paris-nuit')).toBe(55)
  expect(kept.get('mouvement')).toBe('anime')
})

test('de WhatsApp à Teams et retour, puis Frissons 80 avec ses réglages', async ($, on) => {
  const { kept, themes } = world(on, { hour: 12 })

  await run($, 'frissons voile 35')
  await run($, 'whatsapp jour')
  expect(themes.at(-1)).toMatchObject({ colors: WHATSAPP, overrideColorScheme: 'light' })
  await run($, 'teams')
  expect(themes.at(-1)).toMatchObject({ colors: TEAMS, overrideColorScheme: 'dark', backdrop: { scene: 'theme-teams', glass: { blur: 0, opacity: 0 } } })
  await run($, 'whatsapp')
  expect(themes.at(-1)).toMatchObject({ colors: WHATSAPP, overrideColorScheme: 'light' })
  await run($, 'frissons nuit')
  // le faux moteur part du décor animé : la scène de Frissons 80 n'est pas figée
  expect(themes.at(-1)).toMatchObject({ backdrop: { scene: 'frissons-80', glass: { opacity: 0.35 } } })
  expect(kept.get('voile-frissons-nuit')).toBe(35)
  expect(String((await run($, 'teams')).text)).toContain('Mouvement : sans objet')
})

test('quand le moteur refuse la forme des messages, Teams garde ses couleurs et son fond', async ($, on) => {
  const kept = new Map<string, unknown>()
  const themes: Record<string, unknown>[] = []

  on('clock.now', () => ({ value: new Date(2026, 10, 16, 12, 10).getTime() }))
  on('store.get', (_, e) => ({ value: kept.get(e.key) }))
  on('store.set', (_, e) => {
    kept.set(e.key, e.value)

    return { value: undefined }
  })
  on('theme.set', (_, e) => {
    // le refus d'un moteur qui ne connaît pas la forme des messages, avec son texte
    if ('style' in e) {
      return { deny: 'theme.set does not know the attribute "style"' }
    }
    themes.push(e)

    return { value: { isDrawn: true, requestId: 'backdrop' } }
  })
  expect(String((await run($, 'teams')).text)).toContain('Thème Teams')
  expect(themes).toHaveLength(1)
  expect(themes[0]).toMatchObject({ colors: TEAMS, backdrop: { scene: 'theme-teams', glass: { blur: 0, opacity: 0 } }, overrideColorScheme: 'dark' })
})

test('/decor sans mot dit le thème Teams, toujours sombre', async ($, on) => {
  world(on, { hour: 12 }, { decor: 'teams', variant: 'jour' })
  const said = String((await run($, '')).text)

  expect(said).toContain("Thème Teams : toujours sombre (auto, jour, nuit et heure n'y changent rien), sans voile ni animation.")
  expect(said).toContain('/decor whatsapp ou teams')
})
