// The service worker keeps the app itself on the device. A new version downloads quietly and waits for a tap.
import { useSyncExternalStore } from "react";
import { registerSW } from "virtual:pwa-register";

let ready = false, apply: ((reload: boolean) => Promise<void>) | undefined, registration: ServiceWorkerRegistration | undefined;
const listeners = new Set<() => void>();
const HOUR = 3_600_000;

export function startUpdates() {
  apply = registerSW({
    onNeedRefresh() { ready = true; listeners.forEach((f) => f()); },
    onRegisteredSW(_url, r) {
      registration = r;
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkForUpdate(); });
      setInterval(checkForUpdate, HOUR);
    },
  });
}
export const checkForUpdate = () => void registration?.update().catch(() => {});
/** Switches to the new version and reloads. `after` is a sync that may be under way. */
export async function update(after?: Promise<unknown>) { await after?.catch(() => {}); await apply?.(true); }
export const useUpdateReady = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => ready);

export const installed = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
/** An iPad says that it is a Mac; only the touch points tell them apart. */
export const isApple = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
