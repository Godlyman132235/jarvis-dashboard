// Where a story happened. Real place list, no network. Headlines and addresses are real ones from 16-17 Dec 2026.
import { describe, expect, it } from 'vitest'
import list from '../../../jobs/where-places.json'
import type { Article } from './core'
import { findPlace, placeLabel, placeStory, type WherePlace } from './where'

const places = list.places as WherePlace[]
const art = (headline: string, p: Partial<Article> = {}): Article => ({ outlet: 'x', url: 'https://x.example/1', time: '2026-12-17T01:00:00Z', headline, ...p })
const at = (headline: string, p: Partial<Article> = {}) => placeStory([art(headline, p)], places)

describe('the stories Sahaj caught', () => {
  const sweeney = art("Sydney Sweeney's $13.5M house gets a makeover", {
    url: 'https://economictimes.indiatimes.com/news/international/world-news/sydney-sweeneys-13-5-million-florida-mansion-gets-a-festive-makeover-with-giant-gingerbread-house-lavish-christmas-decorations-infinity-pool-and-stunning-waterfront-views/articleshow/136795140.cms',
  })
  it('Sydney Sweeney’s house is in Florida, as the article’s address says', () => {
    expect(placeStory([sweeney], places)).toMatchObject({ name: 'Florida', precision: 'state', iso2: 'US', by: 'words', why: 'named in the web address' })
  })
  it('with nothing but her name there is no dot, and never one in Sydney', () => {
    expect(at(sweeney.headline)).toBeNull()
    expect(at(sweeney.headline, { url: 'https://x.example/sydney-sweeneys-house-gets-a-makeover' })).toBeNull()
    expect(at("Sydney Sweeney's house gets a makeover. Sydney's new kitchen cost a fortune")).toBeNull()
  })
  it('stolen chips in California, with Indian suspects, are in California', () => {
    expect(placeStory([art('2 Indian men steal Nvidia chips worth $200 million in California; arrested'), art('Two Indian-Origin Men Arrested in US Over Alleged $200 Million Nvidia Chip Theft')], places)).toMatchObject({ iso2: 'US' })
    expect(at('2 Indian men steal Nvidia chips worth $200 million in California; arrested')?.name).toBe('California')
  })
  it('a rescue team from Australia does not move a mine blast in Bengal', () => {
    expect(at('Bengal mine blast: 18 dead, search for 40 continues', { description: 'A specialised team from Australia was expected to arrive on Wednesday to help with the rescue operation.' })).toMatchObject({ name: 'West Bengal', iso2: 'IN' })
  })
})

describe('names that are not places', () => {
  it.each([
    'Two women to sue Isaac Heeney, Chad Warner and the Sydney Swans for $1 million', 'Denzel Washington wins award', 'Atlanta Electricals bags order for 127 power transformers',
    'Credit firm gets nod for Bank of America investment', 'Two Indian-origin men arrested over chip theft', 'Central banks: what Bank of England did',
  ])('"%s" → no dot', (h) => expect(at(h)).toBeNull())
  it('nor in the address', () => {
    expect(at('Chad Warner and the Sydney Swans to be sued', { url: 'https://x.example/chad-warner-sydney-swans-sued' })).toBeNull()
    expect(at('Central banks follow the Fed', { url: 'https://x.example/ecb-bank-of-england-fed-rates' })).toBeNull()
  })
})

describe('real places', () => {
  it.each([
    ['House prices climb in Sydney', 'Sydney'], ['Sydney Airport traffic hits record', 'Sydney'], ['Mumbai Police arrest two', 'Mumbai'], ['New York Stock Exchange opens late', 'New York'],
    ['Tokyo stocks rally as Japan exports rise', 'Tokyo'], ['Chad declares emergency', 'Chad'], ['Mexico City metro reopens', 'Mexico City'], ['Texas approves new chip plant', 'Texas'],
    ['Queensland escalator incident: four children hurt', 'Queensland'], ['Tanker traffic slows in the Strait of Hormuz', 'Strait of Hormuz'], ['Unemployment falls as Australia adds 17,900 jobs', 'Australia'],
    ['Wildfire near Houston, Texas', 'Houston'], ['Singapore exports plunge', 'Singapore'],
  ])('"%s" → %s', (h, name) => expect(at(h)?.name).toBe(name))
  it('two countries equally → no dot, and nothing named → no dot', () => {
    expect(at('France and Germany sign defence pact')).toBeNull()
    expect(at('India-US trade deal announced')).toBeNull()
    expect(at('Markets close higher')).toBeNull()
  })
  it('the country where it happened beats the people it is about', () => {
    expect(at('Senate passes bill banning Chinese automakers in U.S. through at least 2042')).toMatchObject({ iso2: 'US' })
  })
  it('a shared name needs help: Georgia, Birmingham', () => {
    expect(at('Georgia election board meets')).toBeNull()
    expect(at('Georgia election board meets', { tags: ['Georgia', 'United States'] })?.iso2).toBe('US')
    expect(at('Fire in Birmingham, Alabama')).toMatchObject({ name: 'Birmingham', iso2: 'US' })
  })
  it('one article naming a state does not move a national story there', () => {
    expect(placeStory([art('India trade deal opaque, says Congress'), art('India trade deal: what it means'), art('India trade deal protest in Chhattisgarh')], places)?.name).toBe('India')
  })
  it('a state in the headline and a city elsewhere in the text: the country, not a guess', () => {
expect(at('Western Australia keeps its GST deal, angering MP', { description: 'Speaking in Sydney, the backbencher said the deal was unfair.' })).toMatchObject({ name: 'Australia', iso2: 'AU' })
  })
  it('the paper’s own place tags count', () => {
    expect(at('Protests turn violent', { tags: ['Demonstrations', 'Jerusalem (Israel)'] })).toMatchObject({ iso2: 'IL', why: 'named in the tags' })
  })
  it('every dot has coordinates from the list', () => {
    const g = at('House prices climb in Sydney')!
    const p = places.find((x) => x.t === 'city' && x.n === 'Sydney' && x.c === 'AU')!
    expect([g.lat, g.lon]).toEqual([p.lat, p.lon])
  })
})

describe('Claude’s read decides', () => {
  const two = [art('Sydney stocks jump', { url: 'https://x.example/a' }), art('Sydney rally', { url: 'https://x.example/b' })]
  const reads = (...w: (string | null | undefined)[]) => new Map(w.map((where, i) => [two[i].url, where === undefined ? {} : { where }]))
  it('over the words', () => {
    expect(placeStory(two, places, reads('Miami, Florida, US', 'Miami, Florida, US'))).toMatchObject({ name: 'Miami', by: 'claude', why: 'Claude’s read of 2 articles' })
  })
  it('"no single place" means no dot, whatever the words say', () => {
    expect(placeStory(two, places, reads(null, null))).toBeNull()
    expect(placeStory(two, places, reads('US', null))).toBeNull()
  })
  it('reads that disagree on the town keep the country; on the country, no dot', () => {
    expect(placeStory(two, places, reads('Florida, US', 'Texas, US'))?.iso2).toBe('US')
    expect(placeStory(two, places, reads('US', 'IN'))).toBeNull()
  })
  it('older reads without the answer leave it to the words', () => {
    expect(placeStory(two, places, reads(undefined, undefined))).toMatchObject({ name: 'Sydney', by: 'words' })
  })
})

describe('findPlace and placeLabel', () => {
  it('a town not on the list becomes its state, then its country; an unknown country is nothing', () => {
    expect(findPlace('Los Altos, California, US', places)?.n).toBe('California')
    expect(findPlace('Nowhere, KE', places)?.n).toBe('Kenya')
    expect(findPlace('Hyderabad, Telangana, IN', places)).toMatchObject({ n: 'Hyderabad', c: 'IN' })
    expect(findPlace('Sydney', places)).toBeNull()
    expect(findPlace('', places)).toBeNull()
  })
  it('a state or city is shown with its country', () => {
    expect(placeLabel({ name: 'Florida', precision: 'state', iso2: 'US' })).toBe('Florida, United States')
    expect(placeLabel({ name: 'Kenya', precision: 'country', iso2: 'KE' })).toBe('Kenya')
    expect(placeLabel({ name: 'Strait of Hormuz', precision: 'chokepoint', iso2: null })).toBe('Strait of Hormuz')
  })
})
