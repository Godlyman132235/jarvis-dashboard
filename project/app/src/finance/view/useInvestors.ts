// The app's copy of research/investors.json (written daily by jobs/investors.ts).
import { feedFile } from '../feedFile'
import type { InvestorFile } from '../investors'

export const useInvestors = feedFile<InvestorFile>('research/investors.json', 'jarvis.investors.v1', 'big investors').use
