import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { filesForTile, tileBox } from "./map/areas";
import { metresBetween, writeGpx, type TrackPoint } from "./map/gpx";
import { findGaps, segments, summary, type LogEvent } from "./recorder/log";
import { deleteRecording, listRecordings, loadRecording, saveEvent, savePoint, saveRecording } from "./recorder/store";
import { resumeOffset, sha256 } from "./storage/pieces";

const at = (seconds: number, extra: Partial<TrackPoint> = {}): TrackPoint => ({ t: seconds * 1000, lat: 51.25 + seconds * 1e-5, lng: -0.31, accuracy: 5, altitude: null, ...extra });
const event = (seconds: number, type: LogEvent["type"], value?: number): LogEvent => ({ t: seconds * 1000, type, value });

describe("finding a tile across areas", () => {
  const west = { id: "west", minzoom: 0, maxzoom: 15, bbox: [0, 50, 1, 51] as [number, number, number, number] };
  const east = { id: "east", minzoom: 0, maxzoom: 13, bbox: [1, 50, 2, 51] as [number, number, number, number] };
  const world = { id: "world", minzoom: 0, maxzoom: 6 };
  const tileAt = (z: number, lng: number, lat: number): [number, number, number] => {
    const r = (lat * Math.PI) / 180;
    return [z, Math.floor(((lng + 180) / 360) * 2 ** z), Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** z)];
  };
  const ids = (...tile: [number, number, number]) => filesForTile([west, east, world], ...tile).map((f) => f.id);

  it("gives the box of a tile", () => expect(tileBox(1, 1, 0).map(Math.round)).toEqual([0, 0, 180, 85]));
  it("finds the one area that has it", () => expect(ids(...tileAt(12, 0.5, 50.5))).toEqual(["west"]));
  it("finds both areas for a large tile", () => expect(ids(...tileAt(5, 0.5, 50.5))).toEqual(["west", "east", "world"]));
  it("respects the zoom levels a file has", () => expect(ids(...tileAt(14, 1.5, 50.5))).toEqual([]));
  it("finds nothing elsewhere", () => expect(ids(...tileAt(12, 10, 10))).toEqual([]));
});

describe("resuming a download", () => {
  it("goes on after the last whole piece", () => {
    expect(resumeOffset(0, 4, 10)).toBe(0);
    expect(resumeOffset(3, 4, 10)).toBe(0);
    expect(resumeOffset(4, 4, 10)).toBe(4);
    expect(resumeOffset(9, 4, 10)).toBe(8);
    expect(resumeOffset(10, 4, 10)).toBe(10);
  });
  it("starts again when there is more than the file should have", () => expect(resumeOffset(12, 4, 10)).toBe(0));
  it("computes the usual checksum", async () =>
    expect(await sha256(new TextEncoder().encode("abc").buffer as ArrayBuffer)).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
});

describe("gaps in a recording", () => {
  it("sees none in a steady walk", () => expect(findGaps([at(1), at(2), at(9)], [event(0, "start"), event(10, "stop")])).toEqual([]));
  it("explains a locked screen", () =>
    expect(findGaps([at(1), at(301)], [event(0, "start"), event(2, "hidden"), event(303, "asleep", 298), event(301, "visible"), event(305, "stop")]))
      .toEqual([{ from: 1000, seconds: 300, reasons: ["another app in front, or the screen locked", "the device had stopped the app"] }]));
  it("counts silence until the end", () =>
    expect(findGaps([at(1)], [event(0, "start"), event(1, "refused"), event(61, "stop")])[0]).toMatchObject({ seconds: 60, reasons: ["location was refused"] }));
  it("doesn't count a gap as distance", () => {
    const points = [at(0), at(1), at(1001), at(1002)];
    expect(segments(points).map((s) => s.length)).toEqual([2, 2]);
    const s = summary(points, [event(0, "start"), event(0, "battery", 80), event(1002, "battery", 78), event(1002, "stop")]);
    expect(s).toMatchObject({ points: 4, metres: 2, covered: 0, battery: { from: 80, to: 78 }, accuracy: 5 });
  });
});

describe("GPX", () => {
  it("writes one segment per stretch, with times and heights", () => {
    const gpx = writeGpx("Up & down", [[at(0, { altitude: 12.34 }), at(1)], [], [at(100)]]);
    expect(gpx.match(/<trkseg>/g)).toHaveLength(2);
    expect(gpx).toContain("<name>Up &amp; down</name>");
    expect(gpx).toContain('<trkpt lat="51.250000" lon="-0.310000"><ele>12.3</ele><time>1970-01-01T00:00:00.000Z</time></trkpt>');
  });
  it("measures distances", () => expect(metresBetween([0, 0], [1, 0])).toBeCloseTo(111195, -1));
});

describe("stored recordings", () => {
  it("keeps points in order, and deletes only its own", async () => {
    for (const id of ["a", "b"]) {
      await saveRecording({ id, label: id, started: 1, finished: false });
      await savePoint(id, at(2));
      await savePoint(id, at(1));
      await saveEvent(id, event(0, "start"));
    }
    expect((await loadRecording("a")).points.map((p) => p.t)).toEqual([1000, 2000]);
    await deleteRecording("a");
    expect((await listRecordings()).map((r) => r.id)).toEqual(["b"]);
    expect((await loadRecording("a")).points).toEqual([]);
    expect((await loadRecording("b")).points).toHaveLength(2);
  });
});
