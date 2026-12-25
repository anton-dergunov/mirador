// Downloading one file in pieces. Each piece is checked against its own checksum before it counts, so an interrupted
// download goes on after the last good one, and the size alone tells whether a file is complete.
export interface Job { name: string; url: string; token: string; bytes: number; piece: number; pieces: string[] }
/** The part of the browser's file handle that is needed here. */
export interface Target { getSize(): number; truncate(size: number): void; write(data: ArrayBuffer, options: { at: number }): number; flush(): void }

/** Why a download stopped. `offline`: nothing is wrong, it goes on later. */
export type Reason = "stopped" | "offline" | "gone" | "signed out" | "damaged" | "full" | "elsewhere" | "storage";
export class Stopped extends Error { constructor(readonly reason: Reason) { super(reason); } }

/** Where an interrupted download goes on: after the last piece that was stored completely. */
export const resumeAt = (stored: number, piece: number, total: number) => stored >= total ? (stored === total ? total : 0) : Math.floor(stored / piece) * piece;
export async function sha256(data: ArrayBuffer) { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (b) => b.toString(16).padStart(2, "0")).join(""); }

export async function download(job: Job, file: Target, told: (stored: number) => void, signal: AbortSignal, get: typeof fetch = fetch) {
  let at = resumeAt(file.getSize(), job.piece, job.bytes), again = false;
  file.truncate(at); told(at);
  while (at < job.bytes) {
    const end = Math.min(at + job.piece, job.bytes); let data: ArrayBuffer;
    try {
      const r = await get(job.url, { headers: { Range: `bytes=${at}-${end - 1}`, Authorization: `Bearer ${job.token}` }, signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]), cache: "no-store" });
      if (r.status !== 206) throw new Stopped(r.status === 404 ? "gone" : r.status === 401 ? "signed out" : "offline");
      data = await r.arrayBuffer();
    } catch (e) { throw signal.aborted ? new Stopped("stopped") : e instanceof Stopped ? e : new Stopped("offline"); }
    if (data.byteLength !== end - at || (await sha256(data)) !== job.pieces[at / job.piece]) { if (again) throw new Stopped("damaged"); again = true; continue; }
    let written = 0;
    try { written = file.write(data, { at }); file.flush(); } catch { /* no room */ }
    if (written !== end - at) { file.truncate(at); throw new Stopped("full"); }
    at = end; again = false; told(at);
  }
}
