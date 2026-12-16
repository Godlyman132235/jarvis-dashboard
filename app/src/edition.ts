// Which copy of the app this build is. One code base, two websites (docs/friend-edition.md):
//   jarvis     Sahaj's own app (the default: his Vercel project sets nothing)
//   dashboard  the friend's copy: no "Jarvis" anywhere, no Ask bar or anything Claude writes,
//              no Discord, no phone widget, no Status board, no built-in routine (Sahaj's sleep,
//              school, Muay Thai and work), and no data repo filled in for him.
// Set at build time by the Vercel project's environment variable VITE_EDITION=dashboard.
// New features are Jarvis-only unless featuresOf() in editionCore.ts turns them on for the dashboard too.

import { appNameOf, editionOf, featuresOf, type Edition, type Features } from './editionCore'
export { appNameOf, editionOf, featuresOf, type Edition, type Features }

// vite.config.ts writes VITE_EDITION into __APP_EDITION__ at build time. jobs/ and jarvis-mcp also load
// app code under Node, where it is not defined (typeof is safe there): they get Jarvis.
declare const __APP_EDITION__: string | undefined
export const EDITION: Edition = editionOf(typeof __APP_EDITION__ === 'string' ? __APP_EDITION__ : undefined)
export const IS_JARVIS = EDITION === 'jarvis'
export const APP_NAME = appNameOf(EDITION)
/** The word at the top of the home screen: the same on the Mac and on phones, whichever edition (Sahaj, 16 Dec 2026). */
export const HEADER_NAME = 'Dashboard'
export const FEATURES: Features = featuresOf(EDITION)

/** How the app names the data repo in messages: Sahaj's jarvis-data, or the friend's own. */
export const DATA_REPO_WORD = IS_JARVIS ? 'jarvis-data' : 'your data repo'
