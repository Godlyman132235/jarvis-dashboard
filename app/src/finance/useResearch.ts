// The app's copy of research/stocks.json (written daily by jobs/research.ts).
import { feedFile } from './feedFile'
import type { ResearchFile } from './stockResearch'

const feed = feedFile<ResearchFile>('research/stocks.json', 'jarvis.research.v1', 'research')
export const loadResearch = feed.load
export const useResearch = feed.use
