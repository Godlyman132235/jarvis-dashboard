# jobs/asx-results.json: how to add to it

Used by the earnings preview page (`app/src/finance/preview.ts`) for ASX companies. No free source carries ASX
half-year figures or past results dates, so they are copied by hand from the companies' own documents.

1. After a company reports a half (February or August), add a row to its `halves` from that report: revenue, profit
   to shareholders and basic earnings per share, each with the same half a year before as printed beside it. Money in
   millions, earnings per share in cents, the statutory (not "underlying") figures. Keep the older rows.
2. Add the release day to `results` (only if released before the market opened) with a link that shows the date.
3. If the company publishes its next results day, put it in `next` with the document and that document's date.
4. Change `checked`. Never fill a figure from a news story or from memory; leave the row out instead.
5. `cd app && npx vitest run src/finance/preview.test.ts` checks the shape.
