// Asks for the device's position. On iPhones an installed app is sometimes refused although Safari isn't, and
// the browser's permission status can be wrong, so only a real position or a real error counts here.
// The first request always comes from a tap, and a refusal is never retried by itself.

export interface LocationTry { t: number; result: "position" | "refused" | "unavailable" | "timeout"; seconds: number; accuracy?: number; status: string; installed: boolean }
export type LocationProblem = Exclude<LocationTry["result"], "position">;

export const isInstalled = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

export const locationTries: LocationTry[] = JSON.parse(localStorage.getItem("location-tries") ?? "[]");
const PROBLEMS: Record<number, LocationProblem> = { 1: "refused", 2: "unavailable", 3: "timeout" };
export const PROBLEM_TEXT: Record<LocationProblem, string> = {
  refused: "The device refused to give this app the location.",
  unavailable: "The device can't find its position right now.",
  timeout: "No position after 30 seconds. Outdoors it may take longer the first time.",
};

type Listener = { position: (p: GeolocationPosition) => void; problem: (p: LocationProblem) => void };
const listeners = new Set<Listener>();
let watch: number | undefined;
export let lastPosition: GeolocationPosition | undefined;
export const onLocation = (listener: Listener) => void listeners.add(listener);
export const isWatching = () => watch !== undefined;

async function permissionStatus(): Promise<string> {
  try {
    return (await navigator.permissions.query({ name: "geolocation" })).state;
  } catch {
    return "unknown";
  }
}

const options: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 };

function arrived(position: GeolocationPosition) {
  lastPosition = position;
  listeners.forEach((l) => l.position(position));
}
function failed(error: GeolocationPositionError) {
  const problem = PROBLEMS[error.code] ?? "unavailable";
  if (problem === "refused") stopLocation();
  listeners.forEach((l) => l.problem(problem));
}

export function stopLocation() {
  if (watch !== undefined) navigator.geolocation.clearWatch(watch);
  watch = undefined;
}

/** One position first; continuous updates only after that worked. Call this from a tap. */
export async function startLocation(): Promise<LocationTry["result"]> {
  const started = performance.now();
  const first = await new Promise<GeolocationPosition | GeolocationPositionError>((resolve) =>
    navigator.geolocation.getCurrentPosition(resolve, resolve, options));
  const result = "coords" in first ? "position" : (PROBLEMS[first.code] ?? "unavailable");
  locationTries.push({
    t: Date.now(), result, seconds: Math.round((performance.now() - started) / 100) / 10,
    accuracy: "coords" in first ? Math.round(first.coords.accuracy) : undefined,
    status: await permissionStatus(), installed: isInstalled(),
  });
  localStorage.setItem("location-tries", JSON.stringify(locationTries.slice(-50)));
  if ("coords" in first) {
    arrived(first);
    if (watch === undefined) watch = navigator.geolocation.watchPosition(arrived, failed, options);
  } else failed(first);
  return result;
}
