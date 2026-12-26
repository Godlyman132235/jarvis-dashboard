export type SourceStatus = 'ok' | 'not-connected' | 'failed'
export interface MorningEmail {
  sender: string
  topic: string
  reply: boolean
  link: string | null
}
export interface Mailbox {
  status: SourceStatus
  important: MorningEmail[]
  /** newsletters and ads: only how many */
  skipped: number
}
export interface SchoolItem {
  kind: 'post' | 'mark' | 'timetable'
  className: string
  title: string
}
/** morning/latest.json, written by his own Claude's morning routine */
export interface MorningFile {
  v: 1
  /** the Perth day it is for */
  day: string
  written: string
  gmail: Mailbox
  outlook: Mailbox
  reconnect: { status: SourceStatus; items: SchoolItem[] }
}
export const MAX: { sender: number; topic: number; words: number; className: number; link: number; important: number; school: number; skipped: number; bytes: number }
export const STATUSES: SourceStatus[]
export const KINDS: SchoolItem['kind'][]
export function textProblem(value: unknown, max: number, words?: number): string | null
export function linkOk(box: 'gmail' | 'outlook', url: unknown): boolean
export function morningProblems(file: unknown): string[]
