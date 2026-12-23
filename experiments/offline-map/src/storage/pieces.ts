/** Where an interrupted download goes on: after the last piece that was stored completely. */
export function resumeOffset(stored: number, piece: number, total: number): number {
  if (stored >= total) return stored === total ? total : 0;
  return Math.floor(stored / piece) * piece;
}

export async function sha256(data: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
