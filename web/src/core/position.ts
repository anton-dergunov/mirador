// My position: asked for only after a tap, never again by itself, and only a real position or a real error is trusted
// (see "Location in an installed app on iPhone" in docs/references.md).
import { useSyncExternalStore } from "react";

export interface Here { at: [lon: number, lat: number]; accuracy: number; time: number }
let last: Here | undefined;
const listeners = new Set<() => void>();

/** The map's locate button and "near me" both tell where I am; each shows the newest. */
export function tellPosition(c: GeolocationCoordinates) {
  last = { at: [+c.longitude.toFixed(6), +c.latitude.toFixed(6)], accuracy: c.accuracy, time: Date.now() };
  listeners.forEach((f) => f());
}
export const usePosition = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => last);

export const positionProblem = (e: GeolocationPositionError) => e.code === 1 ? "Mirador may not see the position. It can be allowed in the device's settings."
  : "The position wasn't found. Outside, or with Wi-Fi on, it may work.";

export const myPosition = () => new Promise<{ lat: number; lon: number }>((done, fail) => {
  if (!navigator.geolocation) return fail(new Error("This device doesn't tell its position."));
  navigator.geolocation.getCurrentPosition((p) => { tellPosition(p.coords); done({ lat: +p.coords.latitude.toFixed(6), lon: +p.coords.longitude.toFixed(6) }); },
    (e) => fail(new Error(positionProblem(e))), { enableHighAccuracy: true, timeout: 20_000, maximumAge: 10_000 });
});
