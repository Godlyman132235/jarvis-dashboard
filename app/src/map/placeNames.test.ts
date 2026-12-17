// Names that look like places (people, organisations, nationalities) must not put a dot on the map.
// Real gazetteer, no network.
import { describe, expect, it } from 'vitest'
import gaz from '../../../jobs/gazetteer.json'
import { geocode, type Place } from './core'

const places = gaz.places as Place[]
const where = (raw: string) => geocode(raw, places)

describe('names that are not places give no dot', () => {
  it.each([
    "Sydney Sweeney's $13.5M house gets a makeover",
    'Two women to sue Isaac Heeney, Chad Warner and the Sydney Swans for $1 million',
    'Denzel Washington wins award',
    'Atlanta Electricals bags order for 127 power transformers',
    'Jio Credit gets nod for Bank of America investment',
    'Two Indian-origin men arrested over chip theft',
    "Sydney Sweeney's house gets a makeover. Sydney's new kitchen cost a fortune",
  ])('"%s" → no dot', (headline) => {
    expect(where(headline)).toBeNull()
  })
})

describe('real places still get a dot', () => {
  it('Sydney, the city, in a headline about prices', () => {
    expect(where('House prices climb in Sydney')?.name).toBe('Sydney')
  })
  it('Sydney Airport is still Sydney', () => {
    expect(where('Sydney Airport traffic hits record')?.name).toBe('Sydney')
  })
  it('Mumbai Police is still Mumbai', () => {
    expect(where('Mumbai Police arrest two')?.name).toBe('Mumbai')
  })
  it('New York Stock Exchange is still New York', () => {
    expect(where('New York Stock Exchange opens late')?.name).toBe('New York')
  })
  it('Tokyo stocks are still Tokyo', () => {
    expect(where('Tokyo stocks rally as Japan exports rise')?.name).toBe('Tokyo')
  })
  it('Chad the country is still a country dot', () => {
    expect(where('Chad declares emergency')).toMatchObject({ name: 'Chad', precision: 'country' })
  })
  it('Mexico City is a place in Mexico', () => {
    const g = where('Mexico City metro reopens')
    expect(g?.name).toBe('Mexico City')
    expect(g?.lat).toBeCloseTo(19.4, 0)
    expect(g?.lon).toBeCloseTo(-99.1, 0)
  })
})
