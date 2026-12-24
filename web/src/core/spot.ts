// Coordinates from what somebody types or pastes: numbers, or a link from a map.
export interface Spot { lat: number; lon: number; name?: string }

const real = (lat: number, lon: number): Spot | undefined => (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : undefined);
const N = "(-?\\d{1,3}(?:\\.\\d+)?)", pair = new RegExp(`^${N}\\s*[,; ]\\s*${N}$`);
const first = (text: string, ...patterns: RegExp[]) => { for (const r of patterns) { const m = r.exec(text), at = m && real(+m[1], +m[2]); if (at) return at; } };

function fromLink(text: string): Spot | undefined {
  let url: URL; try { url = new URL(text); } catch { return undefined; }
  let whole = text; try { whole = decodeURIComponent(text); } catch { /* a stray % */ }
  const named = /\/maps\/place\/([^/@]+)/.exec(url.pathname)?.[1];
  // Google: !3d and !4d are the place itself, @ is only the middle of the screen.
  const at = first(whole, new RegExp(`!3d${N}!4d${N}`)) ?? ["query", "q", "ll", "coordinate", "destination", "center"].map((k) => first(url.searchParams.get(k) ?? "", pair)).find(Boolean)
    ?? real(parseFloat(url.searchParams.get("mlat") ?? ""), parseFloat(url.searchParams.get("mlon") ?? "")) ?? first(whole, new RegExp(`/@${N},${N}`), new RegExp(`#map=[\\d.]+/${N}/${N}`), new RegExp(`^geo:${N},${N}`));
  if (!at) return undefined;
  let name = named?.replaceAll("+", " "); try { name = name && decodeURIComponent(name); } catch { /* as it is */ }
  return name && !/^[\d.,°'"\sNSEW-]+$/.test(name) ? { ...at, name } : at;
}
/** 60°06'30"N 5°12'E, or 60.1 N, 5.2 E */
function withLetters(text: string): Spot | undefined {
  const one = `(\\d{1,3}(?:\\.\\d+)?)\\s*°?\\s*(?:(\\d{1,2}(?:\\.\\d+)?)\\s*['′’]\\s*)?(?:(\\d{1,2}(?:\\.\\d+)?)\\s*(?:"|″|”|'')\\s*)?`;
  const m = new RegExp(`^${one}([NS])[\\s,;]*${one}([EW])$`, "i").exec(text); if (!m) return undefined;
  const value = (i: number) => (+m[i] + +(m[i + 1] ?? 0) / 60 + +(m[i + 2] ?? 0) / 3600) * (/[SW]/i.test(m[i + 3]) ? -1 : 1);
  return real(+value(1).toFixed(6), +value(5).toFixed(6));
}
export function parseSpot(input: string): Spot | undefined {
  const text = input.trim();
  return first(text, pair) ?? withLetters(text) ?? fromLink(text);
}
