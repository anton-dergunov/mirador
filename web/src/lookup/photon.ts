// Photon by komoot: OpenStreetMap's data, made for searching while typing, free and without a key. It answers any web app,
// and refuses (503) when requests come too fast: see docs/references.md.
import { distance, plain } from "../core/library";
import { Unreachable, type Around, type Found, type Region, type Service } from "./index";

const ADDRESS = "https://photon.komoot.io", WAIT = 8000, AGAIN = 1000;
interface Feature { geometry: { coordinates: [number, number] }; properties: { osm_type?: string; osm_id?: number; osm_key: string; osm_value: string; name?: string; housenumber?: string; street?: string; city?: string; county?: string; state?: string; country?: string; countrycode?: string } }

/** Things that carry a name, or that of what they belong to, and are never what somebody looks for. */
const clutter = new Set(["shop:ticket", ...["vending_machine", "parking", "parking_entrance", "parking_space", "bicycle_parking", "bicycle_rental", "bench", "waste_basket", "recycling", "atm", "charging_station", "post_box", "toilets"].map((x) => `amenity:${x}`), "highway:bus_stop", "highway:crossing", "highway:street_lamp", "tourism:information", "information:guidepost", "information:board"]);

/** Asks once more after a refusal; everything else that fails is "not reachable now". */
async function ask(path: string, values: Record<string, string | number | undefined>, signal?: AbortSignal): Promise<Feature[]> {
  const url = `${ADDRESS}${path}?${new URLSearchParams(Object.entries({ ...values, lang: "en" }).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])))}`;
  for (let left = 1; ; left--) {
    let r: Response | undefined;
    try { const time = AbortSignal.timeout(WAIT); r = await fetch(url, { signal: signal ? AbortSignal.any([signal, time]) : time, credentials: "omit", referrerPolicy: "no-referrer" }); if (r.ok) return ((await r.json()) as { features?: Feature[] }).features ?? []; } catch { signal?.throwIfAborted(); throw new Unreachable(); }
    if (!left || (r.status !== 503 && r.status !== 429)) throw new Unreachable();
    await new Promise((go) => setTimeout(go, AGAIN)); signal?.throwIfAborted();
  }
}

const region = ({ properties: p }: Feature): Region => ({ ...(p.countrycode && { countryCode: p.countrycode.toUpperCase() }), ...(p.country && { country: p.country }), ...(p.state && { state: p.state }), ...(p.county && { county: p.county }), ...(p.city && { city: p.city }) });
/** The address counts only with its house number: a street's name alone says less than the point on the map. */
function read(f: Feature): Found | undefined {
  const p = f.properties, [lon, lat] = f.geometry.coordinates, house = p.street && p.housenumber ? `${p.street} ${p.housenumber}` : undefined, name = p.name ?? house, kind = `${p.osm_key}:${p.osm_value}`;
  if (!name || clutter.has(kind)) return undefined;
  return { id: `${p.osm_type ?? ""}${p.osm_id ?? `${lon},${lat}`}`, name, kind, at: [+lon.toFixed(6), +lat.toFixed(6)], ...region(f), ...(house && { address: [house, p.city].filter(Boolean).join(", ") }) };
}
/** OpenStreetMap often has a building and what is in it as two entries. The first is the more important one. */
const distinct = (list: Found[]) => list.filter((x, i) => !list.slice(0, i).some((y) => plain(y.name) === plain(x.name) && distance(x.at, y.at) < 0.1));
const readAll = (features: Feature[]) => distinct(features.flatMap((f) => read(f) ?? []));

export const photon: Service = {
  source: "OpenStreetMap",
  search: async (text, near, signal) => readAll(await ask("/api/", { q: text, limit: 12, lon: near?.[0], lat: near?.[1], zoom: near && 10 }, signal)).slice(0, 8),
  async reverse([lon, lat], signal): Promise<Around> {
    const close = await ask("/reverse", { lon, lat, radius: 0.2, limit: 15 }, signal), any = close.length ? close : await ask("/reverse", { lon, lat, radius: 20, limit: 1 }, signal);
    return { region: any[0] && region(any[0]), found: readAll(close).filter((x) => !x.kind.startsWith("highway:") || x.kind === "highway:pedestrian").slice(0, 8) };
  },
};
