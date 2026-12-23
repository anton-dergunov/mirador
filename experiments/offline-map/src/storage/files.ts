import { catalog, downloadUrl, PIECE, storedName, type MapFile } from "./catalog";
import type { DownloadMessage, DownloadRequest } from "./download.worker";
import { sha256 } from "./pieces";

export interface FileState { file: MapFile; stored: number; status: "none" | "partial" | "loading" | "ready"; problem?: string }

const worker = new Worker(new URL("./download.worker.ts", import.meta.url), { type: "module" });
const states = new Map<string, FileState>(catalog.map((file) => [file.id, { file, stored: 0, status: "none" }]));
/** Downloads the user started and didn't pause. They go on by themselves when the app or the network is back. */
const wanted = new Set<string>(JSON.parse(localStorage.getItem("wanted-downloads") ?? "[]") as string[]);
const listeners = new Set<(ready?: MapFile) => void>();

export const fileStates = () => [...states.values()];
export const onFilesChange = (listener: (ready?: MapFile) => void) => void listeners.add(listener);
const changed = (ready?: MapFile) => listeners.forEach((listener) => listener(ready));
const saveWanted = () => localStorage.setItem("wanted-downloads", JSON.stringify([...wanted]));

/** Reads what is on the device. The size alone tells, since only checked pieces are ever stored. */
export async function loadFileStates() {
  const directory = await navigator.storage.getDirectory();
  for (const state of states.values()) {
    if (state.status === "loading") continue;
    try {
      state.stored = (await (await directory.getFileHandle(storedName(state.file))).getFile()).size;
      state.status = state.stored === state.file.bytes ? "ready" : state.stored > 0 ? "partial" : "none";
    } catch {
      state.stored = 0;
      state.status = "none";
    }
  }
  changed();
}

export async function openFile(file: MapFile): Promise<File> {
  const directory = await navigator.storage.getDirectory();
  return (await directory.getFileHandle(storedName(file))).getFile();
}

export function startDownload(id: string) {
  const state = states.get(id)!;
  if (state.status === "loading" || state.status === "ready") return;
  wanted.add(id);
  saveWanted();
  state.status = "loading";
  state.problem = undefined;
  const { file } = state;
  const start: DownloadRequest = { id, url: downloadUrl(file), name: storedName(file), bytes: file.bytes, piece: PIECE, hashes: file.pieces };
  worker.postMessage({ start });
  changed();
}

export function pauseDownload(id: string) {
  wanted.delete(id);
  saveWanted();
  worker.postMessage({ stop: id });
}

export async function deleteFile(id: string) {
  const state = states.get(id)!;
  await (await navigator.storage.getDirectory()).removeEntry(storedName(state.file)).catch(() => {});
  wanted.delete(id);
  saveWanted();
  Object.assign(state, { stored: 0, status: "none", problem: undefined });
  changed();
}

worker.onmessage = ({ data }: MessageEvent<DownloadMessage>) => {
  const state = states.get(data.id)!;
  if (data.type === "progress") state.stored = data.stored;
  if (data.type === "done") {
    state.status = "ready";
    wanted.delete(data.id);
    saveWanted();
  }
  if (data.type === "stopped") {
    state.status = state.stored > 0 ? "partial" : "none";
    state.problem = data.reason === "paused" ? undefined : data.reason;
  }
  changed(data.type === "done" ? state.file : undefined);
};

export function resumeWanted() {
  if (navigator.onLine && document.visibilityState === "visible") for (const id of wanted) startDownload(id);
}
addEventListener("online", resumeWanted);
document.addEventListener("visibilitychange", resumeWanted);

/** Reads every stored file again and compares it with the original's checksums. */
export async function checkFiles(): Promise<Record<string, "intact" | "damaged">> {
  const result: Record<string, "intact" | "damaged"> = {};
  for (const { file, status } of states.values()) {
    if (status !== "ready") continue;
    const stored = await openFile(file);
    let intact = true;
    for (let i = 0; i < file.pieces.length && intact; i++)
      intact = (await sha256(await stored.slice(i * PIECE, (i + 1) * PIECE).arrayBuffer())) === file.pieces[i];
    result[file.id] = intact ? "intact" : "damaged";
  }
  return result;
}
