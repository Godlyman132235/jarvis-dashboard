export const MAX_STEPS: number
export const PAID_MOST: number
export function handleChat(request: Request, env: Record<string, string | undefined>, fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>): Promise<Response>
export function clearChatMemory(): void
export function safeDetail(status: number | string | undefined, message: unknown): string
