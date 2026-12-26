export const COOKIE: string
export function makeToken(env: Record<string, string | undefined>, issuedAt: number): Promise<string>
