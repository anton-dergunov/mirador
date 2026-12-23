// Downloads one map file piece by piece into the browser's private file system (OPFS).
// This runs in a worker because Safari before 26 can write to that storage only from a worker.
import { resumeOffset, sha256 } from "./pieces";

export interface DownloadRequest { id: string; url: string; name: string; bytes: number; piece: number; hashes: string[] }
export type DownloadMessage =
  | { type: "progress"; id: string; stored: number }
  | { type: "done"; id: string }
  | { type: "stopped"; id: string; reason: string };

const post = (message: DownloadMessage) => postMessage(message);
const stops = new Map<string, AbortController>();

onmessage = async ({ data }: MessageEvent<{ start: DownloadRequest } | { stop: string }>) => {
  if ("stop" in data) return stops.get(data.stop)?.abort();
  const job = data.start;
  if (stops.has(job.id)) return;
  const abort = new AbortController();
  stops.set(job.id, abort);
  try {
    await download(job, abort.signal);
    post({ type: "done", id: job.id });
  } catch (error) {
    post({ type: "stopped", id: job.id, reason: abort.signal.aborted ? "paused" : String(error) });
  } finally {
    stops.delete(job.id);
  }
};

async function download(job: DownloadRequest, signal: AbortSignal) {
  const directory = await navigator.storage.getDirectory();
  const handle = await directory.getFileHandle(job.name, { create: true });
  const file = await handle.createSyncAccessHandle();
  try {
    let at = resumeOffset(file.getSize(), job.piece, job.bytes);
    file.truncate(at);
    post({ type: "progress", id: job.id, stored: at });
    while (at < job.bytes) {
      const end = Math.min(at + job.piece, job.bytes);
      const response = await fetch(job.url, { headers: { Range: `bytes=${at}-${end - 1}` }, signal, cache: "no-store" });
      if (response.status !== 206) throw new Error(`the server answered ${response.status} instead of a part of the file`);
      const data = await response.arrayBuffer();
      if (data.byteLength !== end - at || (await sha256(data)) !== job.hashes[at / job.piece])
        throw new Error("a piece arrived damaged");
      const written = file.write(data, { at });
      if (written !== data.byteLength) throw new Error("the device's storage is full");
      file.flush();
      at = end;
      post({ type: "progress", id: job.id, stored: at });
    }
  } finally {
    file.close();
  }
}
