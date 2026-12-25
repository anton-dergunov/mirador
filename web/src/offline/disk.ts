// The map files on this device.
import type { Ask, Told } from "./download.worker";
import { Stopped, type Job } from "./pieces";

export interface Disk {
  /** Every file and its size. */
  list(): Promise<Map<string, number>>;
  open(name: string): Promise<Blob>;
  remove(name: string): Promise<void>;
  download(job: Job, told: (stored: number) => void, signal: AbortSignal): Promise<void>;
}
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("maps", { create: true });

let worker: Worker | undefined; const waiting = new Map<string, (t: Told) => void>();
function start() {
  if (worker) return worker;
  worker = new Worker(new URL("./download.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }: MessageEvent<Told>) => waiting.get(data.name)?.(data);
  worker.onerror = () => { worker = undefined; for (const [name, tell] of waiting) tell({ name, stopped: "offline" }); };
  return worker;
}
export const disk: Disk = {
  async list() {
    const sizes = new Map<string, number>();
    for await (const [name, handle] of (await folder()) as unknown as AsyncIterable<[string, FileSystemFileHandle]>) if (handle.kind === "file") sizes.set(name, (await handle.getFile()).size);
    return sizes;
  },
  open: async (name) => (await (await folder()).getFileHandle(name)).getFile(),
  remove: async (name) => (await folder()).removeEntry(name),
  download: (job, told, signal) => new Promise((done, fail) => {
    const ask = (a: Ask) => start().postMessage(a), stop = () => ask({ stop: job.name }), end = () => { waiting.delete(job.name); signal.removeEventListener("abort", stop); };
    waiting.set(job.name, (t) => { if (t.stored !== undefined) told(t.stored); if (t.done) { end(); done(); } if (t.stopped) { end(); fail(new Stopped(t.stopped)); } });
    signal.addEventListener("abort", stop); ask({ start: job });
  }),
};
