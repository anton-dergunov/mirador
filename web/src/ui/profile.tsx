// The ups and downs of the shown variant or stage. A finger, the mouse or the arrow keys pick a spot on it, which the map
// then shows (`pointed`).
import { scaleLinear, type ScaleLinear } from "d3-scale";      // ISC, as d3-shape
import { area, line } from "d3-shape";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { heightsOf, spotAt, type Step, type Walk } from "../core/route";
import { pointed } from "./pointed";

/** The heights stand in the room on the left, out of the way of the line. */
const TOP = 18, PLOT = 104, FOOT = 20, LEFT = 52, RIGHT = 9, LABEL = 48;
/** The axis covers at least this many metres, so that a flat walk looks flat. */
const LEAST = 100;
const metres = (m: number) => `${Math.round(m).toLocaleString("en-GB")} m`;
/** More exact than elsewhere, because it moves with the finger. */
const far = (km: number, whole: number) => `${km.toFixed(whole < 100 ? 1 : 0)} km`;

/** The kilometres that have room for their label below the axis. d3 takes the number of them as a wish, and can give half as many again. */
function fitting(x: ScaleLinear<number, number>, width: number) {
  for (let n = 8; ; n--) { const all = x.ticks(n).filter((k) => x(k) <= width - LABEL / 2); if (n === 1 || all.length < 2 || x(all[1]) - x(all[0]) >= LABEL + 8) return all; }
}

/** `numbered`: the lines are stages, with the numbers that they have in the list and on the map. */
export function Profile({ walk, numbered }: { walk: Walk; numbered: boolean }) {
  const box = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0), [at, set] = useState<number>(), heights = useMemo(() => heightsOf(walk), [walk]);
  useLayoutEffect(() => { const b = box.current; if (!b) return; const measure = () => setWidth(b.clientWidth); measure(); const o = new ResizeObserver(measure); o.observe(b); return () => o.disconnect(); }, [!heights]);
  // Another variant or stage, and leaving the page, take the spot off the map.
  useEffect(() => { set(undefined); return () => pointed.set(undefined); }, [walk]);
  const drawn = useMemo(() => {
    if (!heights || !width || !walk.km) return undefined;
    const spare = Math.max(0, LEAST - (heights.high - heights.low)) / 2, low = heights.low >= 0 && heights.low < spare ? 0 : heights.low - spare, y = scaleLinear().domain([low, Math.max(heights.high + spare, low + LEAST)]).nice(3).range([TOP + PLOT, TOP]), x = scaleLinear().domain([0, walk.km]).range([LEFT, width - RIGHT]);
    const over = line<Step>((p) => x(p.km), (p) => y(p.height!)), under = area<Step>((p) => x(p.km), TOP + PLOT, (p) => y(p.height!));
    return { x, y, over: walk.pieces.map((s) => over(s)).join(""), under: walk.pieces.map((s) => under(s)).join(""), across: fitting(x, width), up: y.ticks(3) };
  }, [walk, heights, width]);
  if (!heights || !walk.km) return null;
  const spot = at === undefined ? undefined : spotAt(walk, at);
  const point = (km: number, follow: boolean) => { const p = spotAt(walk, km); if (!p) return; set(p.km); pointed.set({ at: p.at, follow }); }, clear = () => { set(undefined); pointed.set(undefined); };
  const under = (e: PointerEvent) => drawn!.x.invert(e.clientX - box.current!.getBoundingClientRect().left);
  const key = (e: KeyboardEvent) => {
    const step = walk.km / (e.shiftKey ? 10 : 100), from = at ?? 0, to = { ArrowRight: at === undefined ? 0 : from + step, ArrowUp: from + step, ArrowLeft: from - step, ArrowDown: from - step, Home: 0, End: walk.km }[e.key];
    if (e.key === "Escape" && at !== undefined) { e.stopPropagation(); clear(); } else if (to !== undefined) { e.preventDefault(); point(to, true); }
  };
  return <div className="profile" ref={box}>
    <p className="profile-says" aria-hidden>{spot ? <><b>{metres(spot.height!)}</b> at {far(spot.km, walk.km)}</> : <>From {metres(heights.low)} to {metres(heights.high)}</>}</p>
    {drawn && <svg width={width} height={TOP + PLOT + FOOT} role="slider" tabIndex={0} aria-label="Profile of the route" aria-valuemin={0} aria-valuemax={+walk.km.toFixed(1)} aria-valuenow={+(at ?? 0).toFixed(1)} aria-valuetext={spot ? `${metres(spot.height!)} at ${far(spot.km, walk.km)}` : `From ${metres(heights.low)} to ${metres(heights.high)}`} onKeyDown={key}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); point(under(e), true); }} onPointerMove={(e) => { if (e.pointerType === "mouse" || e.buttons) point(under(e), e.buttons > 0); }} onPointerLeave={(e) => { if (e.pointerType === "mouse" && !e.buttons) clear(); }}>
      {drawn.up.map((h) => <line className="grid" key={h} x1={LEFT} x2={width - RIGHT} y1={drawn.y(h)} y2={drawn.y(h)} />)}
      <path className="under" d={drawn.under} /><path className="over" d={drawn.over} />
      {walk.starts.length > 1 && walk.starts.map((s, i) => { const x = drawn.x(s), room = drawn.x(walk.starts[i + 1] ?? walk.km) - x; return <g key={i}>{i > 0 && <line className="border" x1={x} x2={x} y1={TOP - 4} y2={TOP + PLOT} />}{numbered && room > 14 && <text className="stage-n" x={x + room / 2} y={11}>{i + 1}</text>}</g>; })}
      {drawn.up.map((h) => <text className="height-of" key={h} x={LEFT - 6} y={drawn.y(h) + 4}>{metres(h)}</text>)}
      {drawn.across.map((k) => <text className="far-of" key={k} x={drawn.x(k)} y={TOP + PLOT + 15}>{k ? `${k} km` : "0"}</text>)}
      {spot && <><line className="cross" x1={drawn.x(spot.km)} x2={drawn.x(spot.km)} y1={TOP} y2={TOP + PLOT} /><circle className="here" cx={drawn.x(spot.km)} cy={drawn.y(spot.height!)} r={5.5} /></>}
    </svg>}</div>;
}
