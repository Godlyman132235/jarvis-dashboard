import { describe, expect, it } from 'vitest'
import { mostActive, parseHouseIndex, unzipXml, usDate } from './houseIndex'

const XML = `﻿<?xml version="1.0" encoding="utf-8"?><FinancialDisclosure>
<Member><Prefix /><Last>Hern</Last><First>Kevin</First><Suffix /><FilingType>P</FilingType><StateDst>OK01</StateDst><Year>2026</Year><FilingDate>11/24/2026</FilingDate><DocID>20036875</DocID></Member>
<Member><Prefix>Hon.</Prefix><Last>Case</Last><First>Ed</First><Suffix /><FilingType>P</FilingType><StateDst>HI01</StateDst><Year>2026</Year><FilingDate>11/21/2026</FilingDate><DocID>8221</DocID></Member>
<Member><Prefix /><Last>Aaron</Last><First>Richard</First><Suffix /><FilingType>W</FilingType><StateDst>MI04</StateDst><Year>2026</Year><FilingDate>4/15/2026</FilingDate><DocID>8068</DocID></Member>
<Member><Prefix /><Last>Hern</Last><First>Kevin</First><Suffix /><FilingType>P</FilingType><StateDst>OK01</StateDst><Year>2026</Year><FilingDate>9/2/2026</FilingDate><DocID>20031111</DocID></Member>
</FinancialDisclosure>`

/** A one-file ZIP, deflated, the way the House builds it. */
async function zip(name: string, text: string): Promise<Uint8Array> {
  const plain = new TextEncoder().encode(text)
  const stream = new Blob([plain]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  const data = new Uint8Array(await new Response(stream).arrayBuffer())
  const n = new TextEncoder().encode(name)
  const out = new Uint8Array(30 + n.length + data.length)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, 0x04034b50, true)
  dv.setUint16(4, 20, true)
  dv.setUint16(8, 8, true) // deflate
  dv.setUint32(18, data.length, true)
  dv.setUint32(22, plain.length, true)
  dv.setUint16(26, n.length, true)
  out.set(n, 30)
  out.set(data, 30 + n.length)
  return out
}

describe('House trade-report index', () => {
  it('keeps only trade reports (type P), newest first, with the official PDF link', () => {
    const f = parseHouseIndex(XML)
    expect(f.map((x) => x.docId)).toEqual(['20036875', '8221', '20031111'])
    expect(f[0]).toMatchObject({ name: 'Kevin Hern', district: 'OK01', state: 'OK', filed: '2026-11-24', electronic: true })
    expect(f[0].url).toBe('https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/20036875.pdf')
    expect(f[1]).toMatchObject({ name: 'Hon. Ed Case', electronic: false })
  })
  it('US dates', () => {
    expect(usDate('9/2/2026')).toBe('2026-09-02')
    expect(usDate('2026-09-02')).toBeNull()
  })
  it('reads the XML out of the ZIP', async () => {
    const xml = await unzipXml(await zip('2026FD.xml', XML))
    expect(parseHouseIndex(xml)).toHaveLength(3)
  })
  it('most active filers in the last 90 days', () => {
    const a = mostActive(parseHouseIndex(XML), '2026-11-26')
    expect(a[0]).toMatchObject({ name: 'Kevin Hern', count: 2, last: '2026-11-24' })
  })
})
