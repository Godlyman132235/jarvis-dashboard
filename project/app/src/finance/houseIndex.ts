// US House periodic transaction reports (PTRs): the official index from the House Clerk.
// Members must report each stock trade within 45 days. The index gives who filed and when;
// the trade lines (ticker, buy/sell, amount range) are inside each report's PDF.

export interface Filing {
  name: string
  first: string
  last: string
  district: string // e.g. "VA04"
  state: string
  filed: string // YYYY-MM-DD
  docId: string
  url: string
  /** reports typed into the House's e-filing system (searchable PDF) vs scanned paper */
  electronic: boolean
}

const tag = (src: string, name: string) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(src)
  return m ? m[1].trim() : ''
}

/** "11/24/2026" → "2026-11-24" */
export function usDate(d: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(d.trim())
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null
}

/** House FD index XML → PTR filings, newest first. */
export function parseHouseIndex(xml: string): Filing[] {
  const out: Filing[] = []
  for (const m of xml.match(/<Member>[\s\S]*?<\/Member>/g) ?? []) {
    if (tag(m, 'FilingType') !== 'P') continue
    const filed = usDate(tag(m, 'FilingDate'))
    const docId = tag(m, 'DocID')
    const year = tag(m, 'Year')
    if (!filed || !/^\d+$/.test(docId) || !/^\d{4}$/.test(year)) continue
    const first = tag(m, 'First')
    const last = tag(m, 'Last')
    const district = tag(m, 'StateDst')
    out.push({
      name: [tag(m, 'Prefix'), first, last, tag(m, 'Suffix')].filter(Boolean).join(' '),
      first,
      last,
      district,
      state: district.slice(0, 2),
      filed,
      docId,
      url: `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/${year}/${docId}.pdf`,
      electronic: docId.startsWith('2'),
    })
  }
  return out.sort((a, b) => (a.filed < b.filed ? 1 : a.filed > b.filed ? -1 : 0))
}

/** Read the first .xml file out of a ZIP (stored or deflated), with the platform's own decompressor. */
export async function unzipXml(bytes: Uint8Array): Promise<string> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let i = 0
  while (i + 30 <= bytes.length && dv.getUint32(i, true) === 0x04034b50) {
    const method = dv.getUint16(i + 8, true)
    const flags = dv.getUint16(i + 6, true)
    let size = dv.getUint32(i + 18, true)
    const nameLen = dv.getUint16(i + 26, true)
    const extraLen = dv.getUint16(i + 28, true)
    const name = new TextDecoder().decode(bytes.subarray(i + 30, i + 30 + nameLen))
    const start = i + 30 + nameLen + extraLen
    if (flags & 0x08 && size === 0) {
      // size is in the central directory: find this entry there
      const cd = findCentral(bytes, dv, name)
      if (cd === null) throw new Error('zip: entry size not found')
      size = cd
    }
    const data = bytes.subarray(start, start + size)
    if (name.toLowerCase().endsWith('.xml')) {
      const raw = method === 0 ? data : method === 8 ? await inflateRaw(data) : null
      if (!raw) throw new Error(`zip: unsupported compression ${method}`)
      return new TextDecoder('utf-8').decode(raw).replace(/^﻿/, '')
    }
    i = start + size + (flags & 0x08 ? 16 : 0)
  }
  throw new Error('zip: no XML file inside')
}

function findCentral(bytes: Uint8Array, dv: DataView, name: string): number | null {
  for (let j = bytes.length - 22; j >= 0; j--) {
    if (dv.getUint32(j, true) !== 0x06054b50) continue
    let p = dv.getUint32(j + 16, true)
    const n = dv.getUint16(j + 10, true)
    for (let k = 0; k < n; k++) {
      const nl = dv.getUint16(p + 28, true)
      const el = dv.getUint16(p + 30, true)
      const cl = dv.getUint16(p + 32, true)
      if (new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl)) === name) return dv.getUint32(p + 20, true)
      p += 46 + nl + el + cl
    }
    return null
  }
  return null
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Who filed most reports in the last `days` days (a sign of trading activity, not of size). */
export function mostActive(filings: Filing[], today: string, days = 90): { name: string; district: string; count: number; last: string }[] {
  const from = new Date(Date.parse(today) - days * 86400000).toISOString().slice(0, 10)
  const m = new Map<string, { name: string; district: string; count: number; last: string }>()
  for (const f of filings) {
    if (f.filed < from) continue
    const k = `${f.name}|${f.district}`
    const cur = m.get(k) ?? { name: f.name, district: f.district, count: 0, last: f.filed }
    cur.count++
    if (f.filed > cur.last) cur.last = f.filed
    m.set(k, cur)
  }
  return [...m.values()].sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : -1))
}
