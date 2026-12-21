export function handlePtr(request: Request, o?: { fetchPdf?: (url: string) => Promise<Uint8Array>; now?: () => Date }): Promise<Response>
