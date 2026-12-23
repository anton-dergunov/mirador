import { metresBetween, type TrackPoint } from "../map/gpx";

/** What the test recorded besides points: why there may be none. */
export interface LogEvent {
  t: number;
  type: "start" | "stop" | "resumed" | "hidden" | "visible" | "asleep" | "refused" | "no-position" | "screen-lock-on" | "screen-lock-off" | "battery";
  /** Seconds asleep, or the battery in percent. */
  value?: number;
}
export interface Gap { from: number; seconds: number; reasons: string[] }

/** Positions normally arrive every second or so; a longer silence than this counts as a gap. */
export const GAP_SECONDS = 15;

const REASONS: Partial<Record<LogEvent["type"], string>> = {
  hidden: "another app in front, or the screen locked",
  asleep: "the device had stopped the app",
  refused: "location was refused",
  "no-position": "the device found no position",
  resumed: "the app was closed and opened again",
};

/** Finds the silences in a recording, the ones at its start and end included, and what happened during them. */
export function findGaps(points: TrackPoint[], events: LogEvent[]): Gap[] {
  const start = events.find((e) => e.type === "start")?.t;
  const stop = events.findLast((e) => e.type === "stop")?.t;
  const times = [start, ...points.map((p) => p.t), stop].filter((t) => t !== undefined);
  const gaps: Gap[] = [];
  for (let i = 1; i < times.length; i++) {
    const [from, to] = [times[i - 1], times[i]];
    if (to - from <= GAP_SECONDS * 1000) continue;
    const reasons = new Set<string>();
    for (const event of events) {
      // "Asleep" is noticed only on waking up, which may be just after the first new position.
      const slack = event.type === "asleep" ? 10_000 : 1000;
      if (event.t >= from - 1000 && event.t <= to + slack && REASONS[event.type]) reasons.add(REASONS[event.type]!);
    }
    gaps.push({ from, seconds: Math.round((to - from) / 1000), reasons: [...reasons] });
  }
  return gaps;
}

/** Cuts the points at every gap, for the map and for GPX. */
export function segments(points: TrackPoint[]): TrackPoint[][] {
  const result: TrackPoint[][] = [];
  points.forEach((point, i) => {
    if (i === 0 || point.t - points[i - 1].t > GAP_SECONDS * 1000) result.push([]);
    result.at(-1)!.push(point);
  });
  return result;
}

export function summary(points: TrackPoint[], events: LogEvent[]) {
  const start = events.find((e) => e.type === "start")?.t ?? points[0]?.t ?? 0;
  const end = events.findLast((e) => e.type === "stop")?.t ?? points.at(-1)?.t ?? start;
  const gaps = findGaps(points, events);
  const battery = events.filter((e) => e.type === "battery").map((e) => e.value!);
  const accuracies = points.map((p) => p.accuracy).sort((a, b) => a - b);
  const seconds = Math.round((end - start) / 1000);
  const lost = gaps.reduce((sum, gap) => sum + gap.seconds, 0);
  return {
    seconds,
    points: points.length,
    metres: Math.round(segments(points).reduce((sum, s) =>
      sum + s.slice(1).reduce((n, p, i) => n + metresBetween([s[i].lng, s[i].lat], [p.lng, p.lat]), 0), 0)),
    accuracy: accuracies.length ? Math.round(accuracies[Math.floor(accuracies.length / 2)]) : null,
    covered: seconds ? Math.max(0, Math.round(100 * (1 - lost / seconds))) : 100,
    gaps,
    battery: battery.length > 1 ? { from: battery[0], to: battery.at(-1)! } : null,
  };
}
