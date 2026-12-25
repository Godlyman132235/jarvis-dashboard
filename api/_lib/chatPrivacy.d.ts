export const HIDDEN: string
export const VIA: string
export const GENERAL_TOOLS: string[]
export const PRIVATE_TOOLS: string[]
export function hideAmounts(text: string): string
export function cleanTool(name: string, text: string): string
export function isGeneral(questions: string[]): boolean
export function toolsFor(general: boolean): string[]
