import { openDB, type DBSchema } from "idb";
import type { TrackPoint } from "../map/gpx";
import type { LogEvent } from "./log";

export interface Recording { id: string; label: string; started: number; finished: boolean }

interface Schema extends DBSchema {
  recordings: { key: string; value: Recording };
  points: { key: number; value: TrackPoint & { recording: string }; indexes: { recording: string } };
  events: { key: number; value: LogEvent & { recording: string }; indexes: { recording: string } };
}

const database = openDB<Schema>("recordings", 1, {
  upgrade(db) {
    db.createObjectStore("recordings", { keyPath: "id" });
    for (const name of ["points", "events"] as const)
      db.createObjectStore(name, { autoIncrement: true }).createIndex("recording", "recording");
  },
});

export const saveRecording = async (recording: Recording) => void (await (await database).put("recordings", recording));
export const listRecordings = async () => (await (await database).getAll("recordings")).sort((a, b) => b.started - a.started);
/** "strict" asks the browser to write to the disk before it confirms, so a crash loses at most the last point. */
export async function savePoint(recording: string, point: TrackPoint) {
  const tx = (await database).transaction("points", "readwrite", { durability: "strict" });
  await Promise.all([tx.store.add({ ...point, recording }), tx.done]);
}
export async function saveEvent(recording: string, event: LogEvent) {
  await (await database).add("events", { ...event, recording });
}
export async function loadRecording(id: string) {
  const db = await database;
  const [points, events] = await Promise.all([db.getAllFromIndex("points", "recording", id), db.getAllFromIndex("events", "recording", id)]);
  return { points: points.sort((a, b) => a.t - b.t), events: events.sort((a, b) => a.t - b.t) };
}
export async function deleteRecording(id: string) {
  const tx = (await database).transaction(["recordings", "points", "events"], "readwrite");
  for (const name of ["points", "events"] as const)
    for (const key of await tx.objectStore(name).index("recording").getAllKeys(id)) void tx.objectStore(name).delete(key);
  void tx.objectStore("recordings").delete(id);
  await tx.done;
}
