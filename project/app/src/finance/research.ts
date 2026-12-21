// One-time watchlist research run, 26 Nov 2026 (refresh every 3 months, B7).
// Method, so every row can be checked:
// - Listed US names: industry from the company's SEC industry (SIC) code; listing year from
//   Yahoo's first-trade date; market cap = SEC cover-page shares × Yahoo price on 26 Nov 2026,
//   given only where the share count was under 400 days old.
// - "Major" = the largest names checked in the industry; "emerging" = listed since 2019 or
//   under US$10B. ASX rows: listing year from Yahoo; no free industry code, so the industry was
//   set by this research run (said so on the row).
// - Private rows: not in SEC's list of listed companies on 26 Nov 2026 → news-only, no price.
import type { WatchItem } from '../lib/watchlist'
import { watchId } from '../lib/watchlist'

const DAY = '2026-11-26'
type Row = Omit<WatchItem, 'updated' | 'id'>

const us = (ticker: string, name: string, industry: WatchItem['industry'], tier: Row['tier'], sic: string, since: string, mcap?: number, note: string | null = null): Row => ({
  ticker,
  name,
  industry,
  listed: true,
  tier,
  note,
  source: `SEC industry code: ${sic}. Listed since ${since} (Yahoo)${mcap ? `. Market cap ≈ US$${mcap >= 1000 ? (mcap / 1000).toFixed(2) + 'T' : mcap.toFixed(1) + 'B'} (SEC shares × Yahoo price, ${DAY})` : ''}`,
  sourceUrl: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(ticker)}`,
  ipo: null,
  asOf: DAY,
  researched: DAY,
})
const asx = (ticker: string, name: string, industry: WatchItem['industry'], tier: Row['tier'], since: string): Row => ({
  ticker,
  name,
  industry,
  listed: true,
  tier,
  note: null,
  source: `ASX-listed since ${since} (Yahoo). No free industry code for ASX: industry set by the research run`,
  sourceUrl: `https://www.asx.com.au/markets/company/${ticker.replace(/\.AX$/, '')}`,
  ipo: null,
  asOf: DAY,
  researched: DAY,
})
const priv = (name: string, industry: WatchItem['industry'], tier: Row['tier'], extra = ''): Row => ({
  ticker: null,
  name,
  industry,
  listed: false,
  tier,
  note: null,
  source: `Not in SEC's list of listed companies, checked ${DAY}${extra}`,
  sourceUrl: null,
  ipo: `no IPO filing found in SEC EDGAR as of ${DAY}`,
  asOf: DAY,
  researched: DAY,
})

const ROWS: Row[] = [
  // Defence
  us('RTX', 'RTX Corporation', 'defence', 'major', 'Aircraft Engines & Engine Parts', '1962', 264.7),
  us('LMT', 'Lockheed Martin', 'defence', 'major', 'Guided Missiles & Space Vehicles & Parts', '1962', 138.4),
  us('BA', 'Boeing', 'defence', 'major', 'Aircraft', '1962', 130.4),
  us('GD', 'General Dynamics', 'defence', 'major', 'Ship & Boat Building & Repairing', '1962', 97.4),
  us('NOC', 'Northrop Grumman', 'defence', 'major', 'Search, Detection, Navigation, Guidance, Aeronautical Sys', '1981', 79.0),
  us('RKLB', 'Rocket Lab', 'defence', 'emerging', 'Guided Missiles & Space Vehicles & Parts', '2020', 29.7),
  us('KTOS', 'Kratos Defense & Security Solutions', 'defence', 'emerging', 'Guided Missiles & Space Vehicles & Parts', '1999', 5.5, 'Emerging by size (under US$10B)'),
  asx('DRO.AX', 'DroneShield', 'defence', 'emerging', '2016'),
  priv('Anduril Industries', 'defence', 'emerging'),
  priv('Shield AI', 'defence', 'emerging'),

  // Energy
  us('XOM', 'ExxonMobil', 'energy', 'major', 'Petroleum Refining', '1962', 644.8),
  us('CVX', 'Chevron', 'energy', 'major', 'Petroleum Refining', '1962', 414.6),
  us('COP', 'ConocoPhillips', 'energy', 'major', 'Petroleum Refining', '1981', 159.6),
  us('EOG', 'EOG Resources', 'energy', 'major', 'Crude Petroleum & Natural Gas', '1989', 76.9),
  asx('WDS.AX', 'Woodside Energy', 'energy', 'major', '1988'),
  us('OKLO', 'Oklo', 'energy', 'emerging', 'Electric Services', '2021', 3.8),
  us('SMR', 'NuScale Power', 'energy', 'emerging', 'Fabricated Plate Work (Boiler Shops)', '2022'),
  us('NXE', 'NexGen Energy', 'energy', 'emerging', 'Miscellaneous Metal Ores', '2013', 4.6, 'Uranium developer. Emerging by size (under US$10B)'),
  priv('Commonwealth Fusion Systems', 'energy', 'emerging'),
  priv('Helion Energy', 'energy', 'emerging'),

  // Banking & fintech
  us('JPM', 'JPMorgan Chase', 'banking-fintech', 'major', 'National Commercial Banks', '1980', 841.1),
  us('BAC', 'Bank of America', 'banking-fintech', 'major', 'National Commercial Banks', '1973', 334.9),
  us('V', 'Visa', 'banking-fintech', 'major', 'Services-Business Services, NEC', '2008'),
  us('MA', 'Mastercard', 'banking-fintech', 'major', 'Services-Business Services, NEC', '2006'),
  asx('CBA.AX', 'Commonwealth Bank of Australia', 'banking-fintech', 'major', '1991'),
  us('HOOD', 'Robinhood Markets', 'banking-fintech', 'emerging', 'Security Brokers, Dealers & Flotation Companies', '2021'),
  us('SOFI', 'SoFi Technologies', 'banking-fintech', 'emerging', 'Finance Services', '2021', 17.0),
  us('AFRM', 'Affirm Holdings', 'banking-fintech', 'emerging', 'Personal Credit Institutions', '2021'),
  priv('Stripe', 'banking-fintech', 'emerging'),
  priv('Revolut', 'banking-fintech', 'emerging'),

  // AI & tech
  us('MSFT', 'Microsoft', 'ai-tech', 'major', 'Services-Prepackaged Software', '1986', 3638.3),
  us('NVDA', 'NVIDIA', 'ai-tech', 'major', 'Semiconductors & Related Devices', '1999', 3598.1),
  us('AVGO', 'Broadcom', 'ai-tech', 'major', 'Semiconductors & Related Devices', '2009', 1436.2),
  us('GOOGL', 'Alphabet', 'ai-tech', 'major', 'Services-Computer Programming, Data Processing, Etc.', '2004'),
  asx('WTC.AX', 'WiseTech Global', 'ai-tech', 'major', '2016'),
  {
    ...us('ANT', 'Anthropic', 'ai-tech', 'emerging', 'Services-Prepackaged Software', '2026'),
    note: 'Listed on Nasdaq 19 Nov 2026 (SEC 424B4 prospectus filed 19 Nov 2026)',
    ipo: 'IPO done: Nasdaq, 19 Nov 2026 (SEC 424B4)',
  },
  us('CRWV', 'CoreWeave', 'ai-tech', 'emerging', 'Services-Prepackaged Software', '2025'),
  us('SOUN', 'SoundHound AI', 'ai-tech', 'emerging', 'Services-Prepackaged Software', '2022'),
  priv('OpenAI', 'ai-tech', 'emerging'),
  priv('Databricks', 'ai-tech', 'emerging'),

  // Healthcare
  us('LLY', 'Eli Lilly', 'healthcare', 'major', 'Pharmaceutical Preparations', '1972', 1309.7),
  us('JNJ', 'Johnson & Johnson', 'healthcare', 'major', 'Pharmaceutical Preparations', '1962', 659.5),
  us('ABBV', 'AbbVie', 'healthcare', 'major', 'Pharmaceutical Preparations', '2013', 520.5),
  us('UNH', 'UnitedHealth Group', 'healthcare', 'major', 'Hospital & Medical Service Plans', '1984', 310.2),
  asx('CSL.AX', 'CSL', 'healthcare', 'major', '1994'),
  us('TEM', 'Tempus AI', 'healthcare', 'emerging', 'Services-Computer Programming, Data Processing, Etc.', '2024'),
  us('HIMS', 'Hims & Hers Health', 'healthcare', 'emerging', 'Services-Offices & Clinics of Doctors of Medicine', '2019'),
  us('RXRX', 'Recursion Pharmaceuticals', 'healthcare', 'emerging', 'Biological Products, (No Diagnostic Substances)', '2021', 1.6),

  // Entertainment
  us('NFLX', 'Netflix', 'entertainment', 'major', 'Services-Video Tape Rental', '2002', 244.0),
  us('DIS', 'Walt Disney', 'entertainment', 'major', 'Services-Miscellaneous Amusement & Recreation', '1962', 214.5),
  us('CMCSA', 'Comcast', 'entertainment', 'major', 'Cable & Other Pay Television Services', '1980'),
  us('LYV', 'Live Nation Entertainment', 'entertainment', 'major', 'Services-Amusement & Recreation Services', '2005', 42.8),
  us('TKO', 'TKO Group (UFC, WWE)', 'entertainment', 'major', 'Services-Amusement & Recreation Services', '1999'),
  us('RDDT', 'Reddit', 'entertainment', 'emerging', 'Services-Computer Processing & Data Preparation', '2024'),
  us('RBLX', 'Roblox', 'entertainment', 'emerging', 'Services-Prepackaged Software', '2021'),
  { ...us('WBD', 'Warner Bros. Discovery', 'entertainment', 'emerging', 'see SEC filings', '2026'), source: `Listed since 2026 under this name (Yahoo first trade date 17 Jul 2026), checked ${DAY}` },

  // Other
  us('TSLA', 'Tesla', 'other', 'major', 'Motor Vehicles & Passenger Car Bodies', '2010', 1502.6),
  us('WMT', 'Walmart', 'other', 'major', 'Retail-Variety Stores', '1972', 1046.8),
  us('COST', 'Costco', 'other', 'major', 'Retail-Variety Stores', '1986', 481.6),
  us('BRK-B', 'Berkshire Hathaway', 'other', 'major', 'Fire, Marine & Casualty Insurance', '1996'),
  asx('BHP.AX', 'BHP Group', 'other', 'major', '1988'),
  us('CAVA', 'CAVA Group', 'other', 'emerging', 'Retail-Eating Places', '2023', 6.5),
  us('ONON', 'On Holding', 'other', 'emerging', 'Rubber & Plastics Footwear', '2021'),
  priv('Canva', 'other', 'emerging', ' (ASX not checked)'),
  priv('SpaceX', 'other', 'emerging'),
]

export const RESEARCH: Omit<WatchItem, 'updated'>[] = ROWS.map((r) => ({ ...r, id: watchId(r.ticker, r.name) }))
