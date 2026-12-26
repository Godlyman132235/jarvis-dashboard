// Works out the what-if fan away from the page, so a phone keeps scrolling while 10,000 paths are drawn up.
import { whatIfs } from './maths'

export interface Job {
  id: number
  args: Parameters<typeof whatIfs>
}
export interface Done {
  id: number
  result: ReturnType<typeof whatIfs>
}
const scope = self as unknown as { onmessage: (e: MessageEvent<Job>) => void; postMessage: (d: Done) => void }
scope.onmessage = (e) => scope.postMessage({ id: e.data.id, result: whatIfs(...e.data.args) })
