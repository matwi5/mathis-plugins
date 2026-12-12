// Calcule les couleurs de l'app sous chaque décor et les écrit dans
// hooks/palettes.js (et son .d.ts), que le mod lit tel quel.
//   node plugins/decors-pixel/dessin/couleurs.mjs <chemin de make-colors.js>
// make-colors.js tire une palette entière (une centaine de couleurs par mode,
// aux noms du système de design de l'app) de quelques teintes. Il est fourni par
// le skill plugin-authoring de Claude Code, qui affiche son dossier en se
// chargeant ; il change avec les versions et n'est pas dans ce dépôt. À relancer
// quand une teinte change ici, ou après une mise à jour de Claude Code.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const source = process.argv[2]
if (!source) throw new Error('usage : node couleurs.mjs <chemin de make-colors.js>')
const { makeColors } = await import(pathToFileURL(path.resolve(source)).href)

const DEFINITIONS = {
  // Paris : pierre de taille et zinc le jour, nuit bleue et or de la tour la nuit.
  PARIS: {
    label: 'Morkie à Paris',
    roles: { accent: '#3d6a99', danger: '#c0392f', success: '#2f7a52', warning: '#b9791a', pro: '#7a5aa6' },
    light: {
      gray: {
        anchors: {
          'surface-0': '#f0e8d9',
          'surface-1': '#f5efe3',
          'surface-2': '#fbf7ef',
          'text-primary': '#27242b',
          'text-secondary': '#4d4750',
          'text-muted': '#655d62',
        },
      },
    },
    dark: {
      roles: { accent: '#e9b949', warning: '#e88b2e', danger: '#e2575c', success: '#58b98a', pro: '#a78be0' },
      gray: {
        anchors: {
          'surface-0': '#141a2e',
          'surface-1': '#1a2138',
          'surface-2': '#212942',
          'surface-3': '#252d46',
          'text-primary': '#f4ecdc',
          'text-secondary': '#cfc8c0',
          'text-muted': '#a9a5ab',
        },
      },
    },
  },
  // Frissons 80 : les rôles aux couleurs des ampoules de la guirlande. L'accent est
  // un rouge néon tiré vers le carmin, l'erreur un rouge tiré vers le feu, pour qu'on
  // ne les confonde pas. En sombre, fonds nuit violet-noir et texte crème d'écran
  // cathodique ; en clair, papier lilas pâle et encre aubergine. Le décor, lui,
  // reste de nuit sous les deux.
  FRISSONS: {
    label: 'Frissons 80',
    roles: { accent: '#ff2d5f', danger: '#ff6b35', success: '#45e06a', warning: '#ffc23f', pro: '#4a9bff' },
    light: {
      roles: { accent: '#c2183f', danger: '#c2410c', success: '#1f8a3b', warning: '#a66a00', pro: '#2563c9' },
      gray: {
        anchors: {
          'surface-0': '#ebe5ee',
          'surface-1': '#f2edf4',
          'surface-2': '#f9f6fa',
          'text-primary': '#1d1626',
          'text-secondary': '#44394f',
          'text-muted': '#5e536b',
        },
      },
    },
    dark: {
      gray: {
        anchors: {
          'surface-0': '#0b0910',
          'surface-1': '#110e18',
          'surface-2': '#17131f',
          'surface-3': '#1e1927',
          'text-primary': '#f5ecdc',
          'text-secondary': '#dacdbb',
          'text-muted': '#ab9f91',
        },
      },
    },
  },
  // WhatsApp : thème d'app, relevé dans les feuilles de style de WhatsApp Web le
  // 09/12/2026 (jetons --WDS-…). Page : le fond de la
  // conversation ; cartes : surface-emphasized ; panneaux : surface-default (clair) ou
  // surface-elevated-emphasized (sombre). Le texte discret de l'app est un noir ou un
  // blanc à 60 % : la palette ne prend que de l'hexadécimal, il est donc aplati sur le
  // fond qu'il recouvre (clair : 0,6 × 0 + 0,4 × 255 = 102, #666666 sur blanc ;
  // sombre : 0,6 × 255 + 0,4 × 22,5 ≈ 162, #a2a2a2 sur #161717).
  WHATSAPP: {
    label: 'WhatsApp',
    // Les bulles, aux couleurs relevées : ajoutées à chaque mode après la génération,
    // sous les quatre noms de message que lit l'app desktop.
    messages: {
      light: { 'bg-user-message': '#d9fdd3', 'text-user-message': '#0a0a0a', 'bg-assistant-message': '#ffffff', 'text-assistant-message': '#0a0a0a' },
      dark: { 'bg-user-message': '#144d37', 'text-user-message': '#fafafa', 'bg-assistant-message': '#242626', 'text-assistant-message': '#fafafa' },
    },
    light: {
      roles: { accent: '#1daa61', danger: '#ea0038', success: '#1daa61', warning: '#ffb938' },
      gray: {
        anchors: {
          'surface-0': '#f5f1eb',
          'surface-1': '#f7f5f3',
          'surface-2': '#ffffff',
          'text-primary': '#0a0a0a',
          'text-secondary': '#666666',
          'text-muted': '#666666',
        },
      },
    },
    dark: {
      roles: { accent: '#21c063', danger: '#fb5061', success: '#71eb85', warning: '#ffd279' },
      gray: {
        anchors: {
          'surface-0': '#161717',
          'surface-1': '#1d1f1f',
          'surface-2': '#242626',
          'surface-3': '#242626',
          'text-primary': '#fafafa',
          'text-secondary': '#a2a2a2',
          'text-muted': '#a2a2a2',
        },
      },
    },
  },
  // Teams : thème d'app sombre seul, relevé le 09/12/2026 dans le client Teams en thème
  // sombre et dans les jetons publiés de Microsoft (Fluent, jeu de marque brandTeams).
  // Page : le fond de la conversation (colorNeutralBackground3) ; cartes, panneaux et
  // menus : colorNeutralBackground2, 1 et 6.
  TEAMS: {
    label: 'Teams',
    only: 'dark',
    messages: {
      dark: { 'bg-user-message': '#2b2b40', 'text-user-message': '#ffffff', 'bg-assistant-message': '#292929', 'text-assistant-message': '#ffffff' },
    },
    dark: {
      roles: { accent: '#7f85f5', danger: '#dc626d', success: '#54b054', warning: '#faa06b' },
      gray: {
        anchors: {
          'surface-0': '#1f1f1f',
          'surface-1': '#242424',
          'surface-2': '#292929',
          'surface-3': '#333333',
          'text-primary': '#ffffff',
          'text-secondary': '#d6d6d6',
          'text-muted': '#adadad',
        },
      },
    },
  },
}

let js = '// Généré par dessin/couleurs.mjs : ne pas modifier à la main.\n'
let dts = "import type { ThemeColors } from 'claude-code'\n\n"
for (const [name, { messages, ...definition }] of Object.entries(DEFINITIONS)) {
  const { theme, problems } = makeColors(definition)
  // Les couleurs des messages, que l'outil ne prend pas : posées telles quelles, par mode.
  for (const [mode, colors] of Object.entries(messages ?? {})) {
    theme.inputs[mode] = { ...theme.inputs[mode], ...colors }
  }
  // Une ligne qui commence ainsi fait ignorer la palette entière par l'app, sans rien dire.
  const refused = problems.filter(line => line.startsWith("Desktop won't paint"))
  if (refused.length) throw new Error(`${name} : ${refused.join('\n')}`)
  js += `export const ${name} = ${JSON.stringify(theme)}\n`
  dts += `export const ${name}: ThemeColors\n`
  console.log(`${name} : ${Object.keys(theme.inputs).join(' + ')}, ${problems.length} remarque(s) de contraste sans refus`)
}
const hooks = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks')
fs.writeFileSync(path.join(hooks, 'palettes.js'), js)
fs.writeFileSync(path.join(hooks, 'palettes.d.ts'), dts)
