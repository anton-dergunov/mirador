// Writes map files into the browser's private file system (OPFS). In a worker, because Safari before 26 can write there
// only from one.
import { download, Stopped, type Job, type Reason, type Target } from "./pieces";

export type Ask = { start: Job } | { stop: string };
export type Told = { name: string; stored?: number; done?: true; stopped?: Reason };
const FOLDER = "maps";
/** Only workers have it, and the types of this project are those of a page. */
type Writable = FileSystemFileHandle & { createSyncAccessHandle(): Promise<Target & { close(): void }> };
const running = new Map<string, AbortController>(), tell = (t: Told) => postMessage(t);

onmessage = async ({ data }: MessageEvent<Ask>) => {
  if ("stop" in data) return running.get(data.stop)?.abort();
  const { name } = data.start; if (running.has(name)) return;
  const abort = new AbortController(); running.set(name, abort);
  try {
    let file: Target & { close(): void };
    try {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true });
      file = await ((await folder.getFileHandle(name, { create: true })) as Writable).createSyncAccessHandle();
    } catch (e) {
      // Another window of the app is writing it, or there is no room, or Safari's private windows, which store no files.
      const { name: why } = e as Error; throw new Stopped(why === "NoModificationAllowedError" || why === "InvalidStateError" ? "elsewhere" : why === "QuotaExceededError" ? "full" : "storage");
    }
    try { await download(data.start, file, (stored) => tell({ name, stored }), abort.signal); } finally { file.close(); }
    tell({ name, done: true });
  } catch (e) { tell({ name, stopped: e instanceof Stopped ? e.reason : "offline" }); } finally { running.delete(name); }
};
