// Are Discord pings on in this copy? Sahaj's Jarvis: always. The friend's Dashboard: once he has set up his own
// Discord and sent Sahaj his details (Settings → Alerts → Set up Discord), because Sahaj's timers send his pings.
import { IS_JARVIS } from '../edition'
import type { AlertSettings } from './alerts'
import { useStore } from './store'

export const pingsOn = (s: AlertSettings | null | undefined): boolean => IS_JARVIS || !!s?.discordSetUp
export const usePingsOn = (): boolean => useStore((s) => pingsOn(s.alertSettings))
