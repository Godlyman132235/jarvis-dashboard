// Which headlines are economic news (the map's Economic news layer). Plain headline text, no network.
import { describe, expect, it } from 'vitest'
import { economicTopic, economicWhy } from './economic'
import type { Article, Story } from './core'

const art = (headline: string, i = 0): Article => ({ outlet: 'reuters', url: `https://reuters.example/${i}`, time: '2026-12-17T01:00:00Z', headline })
const story = (...heads: string[]) => ({ articles: heads.map((h, i) => art(h, i)) })

describe('economicTopic: not economic news', () => {
  it.each([
    "Sydney Sweeney's $13.5M house gets a makeover",
    'Houston house fire kills several animals',
    'IPL 2027 auction full squads, complete list of sold and unsold players',
    'Rohit takes charge with 179 as India bounce back to level series in Bengaluru',
    'Jensen Huang admitted to sex with more foreign women: Report',
    'Sean McVay shares positive update on Davante Adams',
    'MacKenzie Scott donates $1 billion to Feeding America, her largest publicly disclosed gift',
    'What is at stake in Gaza talks',
  ])('"%s" is not economic', (headline) => {
    expect(economicTopic(headline)).toBeNull()
  })
})

describe('economicTopic: economic news and its subject', () => {
  it.each([
    ['Unemployment falls unexpectedly as Australia adds 17,900 jobs', 'jobs and growth'],
    ['Vietnam Rushes Trump Tower Deal to Avoid Massive Tariffs', 'trade'],
    ["India-EU FTA signed: What does 'mother of trade deals' mean for India?", 'trade'],
    ['China government bonds set to smash records after yields dip below 1.5%', 'markets and money'],
    ['Jobs slowdown could trigger start of interest rate cuts', 'prices and interest rates'],
    ['APAR Industries to acquire joint control of Belgian firm Lessius for EUR 60 million', 'company business'],
  ])('"%s" is about %s', (headline, subject) => {
    expect(economicTopic(headline)).toBe(subject)
  })
})

describe('economicWhy: at least half the headlines must be economic', () => {
  it('1 of 2 economic is enough', () => {
    expect(economicWhy(story('Unemployment falls unexpectedly as Australia adds 17,900 jobs', 'What is at stake in Gaza talks'))).toBe('jobs and growth')
  })
  it('1 of 3 economic is not enough', () => {
    expect(economicWhy(story('Unemployment falls unexpectedly as Australia adds 17,900 jobs', 'What is at stake in Gaza talks', 'Houston house fire kills several animals'))).toBeNull()
  })
  it('no economic headline at all gives null', () => {
    expect(economicWhy(story('What is at stake in Gaza talks', 'Houston house fire kills several animals'))).toBeNull()
  })
  it('no articles gives null', () => {
    expect(economicWhy({ articles: [] })).toBeNull()
  })
  it('a finance story with tickers but no economic headline gives null', () => {
    const s = { ...story('Sean McVay shares positive update on Davante Adams'), id: 'x', title: 'x', section: 'finance', tickers: ['NVDA'] }
    expect(economicWhy(s as Pick<Story, 'articles'>)).toBeNull()
  })
  it('the most common subject wins', () => {
    expect(economicWhy(story(
      'Vietnam Rushes Trump Tower Deal to Avoid Massive Tariffs',
      "India-EU FTA signed: What does 'mother of trade deals' mean for India?",
      'China government bonds set to smash records after yields dip below 1.5%',
      'Unemployment falls unexpectedly as Australia adds 17,900 jobs',
    ))).toBe('trade')
  })
})
