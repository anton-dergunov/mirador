// The border between text and map: drag it, or double-tap it to put it back. As in Carrel, both sides follow the finger.
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { setPref, usePrefs } from "../core/prefs";
import { START, shareAt, track, type Way } from "../core/split";

export function Divider({ way }: { way: Way }) {
  const { split } = usePrefs(), line = useRef<HTMLDivElement>(null), drag = useRef<{ from: number; grip: number; share?: number; frame: number }>(undefined);
  const shell = () => line.current!.closest<HTMLElement>(".shell")!, along = (e: PointerEvent) => (way === "wide" ? e.clientX : e.clientY);
  const keep = (share?: number) => setPref("split", { ...split, [way]: share });
  /** Where the first side starts, where the border is, and how much there is to divide. */
  const room = () => {
    const all = shell().getBoundingClientRect(), map = line.current!.parentElement!.getBoundingClientRect();
    return way === "wide" ? { start: all.left, border: map.left, size: all.width } : { start: map.top, border: map.bottom, size: all.height };
  };
  const down = (e: PointerEvent) => {
    if (e.button) return;
    e.preventDefault(); line.current!.setPointerCapture(e.pointerId); line.current!.focus({ preventScroll: true });
    drag.current = { from: along(e), grip: along(e) - room().border, frame: 0 };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current; if (!d) return;
    if (d.share === undefined && Math.abs(along(e) - d.from) < 4) return;      // A tap isn't a drag.
    const { start, size } = room(); d.share = shareAt(way, along(e) - d.grip - start, size); shell().classList.add("dragging");
    d.frame ||= requestAnimationFrame(() => { d.frame = 0; shell().style.setProperty("--split", track(way, d.share)!); });
  };
  const up = () => {
    const d = drag.current; if (!d) return;
    drag.current = undefined; cancelAnimationFrame(d.frame); shell().classList.remove("dragging");
    if (d.share !== undefined) { shell().style.setProperty("--split", track(way, d.share)!); keep(d.share); }
  };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (e.key === "Enter") keep(undefined); else if (by) { const { start, border, size } = room(); keep(shareAt(way, border - start + by * size * 0.03, size)); } else return;
    e.preventDefault();
  };
  return <div ref={line} className="divider" role="separator" tabIndex={0} aria-label="Border between text and map" aria-orientation={way === "wide" ? "vertical" : "horizontal"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((split[way] ?? START[way]) * 100)}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={() => keep(undefined)} onKeyDown={key} />;
}
