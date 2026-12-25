// What a place that was found most likely is, and where it belongs: rules on the device, without asking anybody. A guess is
// only a start: the card shows it, and one tap changes it. Where nothing is certain, nothing is said.
import type { Found, Region } from "../lookup";
import type { Category, Place } from "../model.gen";
import { distance, plain, type Library } from "./library";

type Kind = NonNullable<Category["builtIn"]>;
/** OpenStreetMap's type, and the category it means: a built-in one, or one found by its name, as its icon is. */
const types: [RegExp, RegExp | Kind][] = [
  [/^place:country$/, "country"], [/^(place:(state|region|county|province|district)|boundary:administrative)$/, "region"], [/^place:(city|town|municipality)$/, "city"], [/^place:(village|hamlet|isolated_dwelling)$/, /village/i],
  [/^(place:(square|suburb|quarter|neighbourhood)|highway:(pedestrian|living_street))$/, /street|quarter/i], [/^place:(island|islet|archipelago)$/, /landscape/i],
  [/^(historic|building):(castle|palace|fort|fortress|manor)$/, /castle|palace/i], [/^tourism:(museum|gallery)$/, /museum/i], [/^(historic|tourism):(ruins|archaeological_site)$|^historic:(roman_\w+|city_gate|megalith|tomb)$/, /ruin|ancient/i],
  [/^(amenity:place_of_worship|amenity:monastery|historic:(church|monastery|wayside_shrine)|building:(church|cathedral|chapel|temple|mosque|synagogue|shrine|monastery|basilica))$/, /temple|church/i],
  [/^(tourism:(viewpoint|artwork)|historic:(monument|memorial)|man_made:(tower|lighthouse|bridge|obelisk|observatory|windmill|watermill)|building:(tower|bridge))$/, /landmark/i],
  [/^(tourism:theme_park|leisure:(water_park|amusement_arcade|miniature_golf))$/, /theme park|attraction/i], [/^tourism:(zoo|aquarium)$|^leisure:(wildlife_hide|bird_hide)$/, /wildlife|zoo/i],
  [/^leisure:(park|garden)$/, /garden|park/i], [/^natural:beach$|^leisure:beach_resort$/, /beach/i], [/^natural:hot_spring$|^leisure:(swimming_pool|swimming_area|sauna)$|^amenity:(public_bath|spa)$/, /swim|spa/i],
  [/^(natural:(?!tree)\w+|waterway:\w+|leisure:nature_reserve|boundary:(national_park|protected_area)|landuse:(forest|vineyard)|geological:\w+)$/, /landscape/i],
  [/^(route:(hiking|foot|walking)|highway:(path|footway|track))$/, /^walk/i], [/^(route:bicycle|highway:cycleway)$/, /cycl/i], [/^(aerialway:\w+|railway:(funicular|narrow_gauge|preserved|rack)|route:(ferry|train|railway))$/, /train/i],
  [/^shop:(coffee)$/, /coffee/i], [/^(shop:tea|amenity:teahouse|cuisine:tea)$/, /tea/i], [/^amenity:cafe$/, /^cafe/i], [/^amenity:(restaurant|fast_food|food_court)$/, /restaurant/i], [/^amenity:marketplace$/, /market/i], [/^shop:\w+$/, /^shop/i],
  [/^amenity:(theatre|arts_centre)$/, /theatre/i], [/^amenity:cinema$/, /cinema/i], [/^amenity:(nightclub|music_venue|concert_hall)$/, /concert/i], [/^tourism:(hotel|hostel|guest_house|motel|apartment|chalet|alpine_hut|camp_site|caravan_site|wilderness_hut)$/, /stay/i],
];
/** Types that say little: an attraction can be a castle, and a castle's ground may be entered as a residential area. */
const vague = /^(tourism:(attraction|yes)|building:(yes|public|civic|commercial|retail|historic|residential)|historic:(yes|building|heritage)|landuse:(?!forest|vineyard)\w+|place:(locality|house|farm)|leisure:(yes|outdoor_seating))$/;
const names: [RegExp, RegExp][] = [
  [/\b(castle|palace|fortress|fort|chateau|schloss|burg|festung|palazzo|castello|castillo|alcazar|slott|zamek)\b/, /castle|palace/i], [/\b(museum|musee|museo|gallery|galerie|galleria)\b/, /museum/i],
  [/\b(church|cathedral|abbey|chapel|basilica|temple|mosque|synagogue|shrine|monastery|minster|pagoda)\b/, /temple|church/i], [/\b(ruins?|amphitheat(re|er)|roman)\b/, /ruin|ancient/i],
  [/\b(gardens?|park|jardin|arboretum)\b/, /garden|park/i], [/\b(beach|playa|plage)\b/, /beach/i], [/\b(waterfalls?|falls|canyon|gorge|lake|cliffs?|caves?|glacier|mount|valley)\b/, /landscape/i], [/\b(market)\b/, /market/i], [/\b(zoo|aquarium|safari)\b/, /wildlife|zoo/i],
];
export function guessCategory(lib: Library, { kind, name }: Pick<Found, "kind" | "name">): Category | undefined {
  const all = [...lib.categories.values()], called = (r: RegExp) => all.find((c) => !c.builtIn && r.test(c.name));
  if (vague.test(kind)) { const said = plain(name), meant = names.find(([r]) => r.test(said))?.[1]; return meant ? called(meant) : kind.startsWith("tourism:") ? called(/landmark/i) : undefined; }
  const meant = types.find(([r]) => r.test(kind))?.[1]; if (!meant) return undefined;
  return meant instanceof RegExp ? called(meant) : all.find((c) => c.builtIn === meant);
}

export interface NewCountry { name: string; countryCode: string }
/** The area to start with, others that may be meant, and the country if the collection doesn't have it yet. */
export interface AreaGuess { area?: Place; others: Place[]; country?: NewCountry }
const CLOSE = 25;
export function guessArea(lib: Library, found: Region & { at: [number, number]; kind?: string }, open?: Place): AreaGuess {
  if (found.kind === "place:country") return { others: [] };
  const home = [...lib.places.values()].find((p) => !p.state && !!found.countryCode && p.countryCode === found.countryCode), opened = open && lib.country(open);
  const inside = (root: Place) => (p: Place) => p !== root && lib.path(p).includes(root), called = (root: Place, name?: string) => (name ? [...lib.places.values()].find((p) => !p.state && lib.holds(p) && inside(root)(p) && [p.name, ...(p.otherNames ?? [])].some((n) => plain(n) === plain(name))) : undefined);
  /** The area that most of my nearest places are in; the nearest ones count more. */
  const around = (root: Place) => {
    const votes = new Map<Place, number>();
    for (const { place, km } of lib.nearTo(found.at, { count: 40 }).filter((x) => x.km <= CLOSE && inside(root)(x.place)).slice(0, 5)) { const area = lib.path(place).findLast((p) => lib.isArea(p)); if (area) votes.set(area, (votes.get(area) ?? 0) + 1 / (km + 1)); }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0]; return best === root || (best && !inside(root)(best)) ? undefined : best;
  };
  const within = (root: Place) => { const city = called(root, found.city), near = around(root); return { best: near && (!city || inside(city)(near)) ? near : (city ?? called(root, found.county) ?? called(root, found.state) ?? root), city }; };
  // An area that belongs to no country, such as "Cruises", was opened for a reason: nothing says that it is wrong.
  const same = open && (!opened || !found.countryCode || opened.countryCode === found.countryCode);
  // The place says itself that it is in another of my areas: Scotland, while London is open.
  const said = home && opened && (called(home, found.city) ?? called(home, found.county) ?? called(home, found.state)), apart = said && open && said !== open && !inside(said)(open) && !inside(open)(said), start = same && !apart ? open : home;
  if (!start) return { others: open ? [open] : [], ...(found.countryCode && found.country && !home && { country: { name: found.country, countryCode: found.countryCode } }) };
  const { best } = within(start), wide = home && within(home), others = [wide?.best, wide?.city, start, same ? open : undefined, home].filter((p): p is Place => !!p && p !== best);
  return { area: best, others: [...new Set(others)].slice(0, 2) };
}

/** One of my places that is the same thing: the same name at the same spot. A town is large, so its spot may differ more. */
export function already(lib: Library, found: Found): Place | undefined {
  const name = plain(found.name), reach = /^place:/.test(found.kind) ? 10 : 0.15;
  return [...lib.places.values()].find((p) => !p.state && (found.kind === "place:country" ? !!found.countryCode && p.countryCode === found.countryCode : [p.name, ...(p.otherNames ?? [])].some((n) => plain(n) === name) && lib.at(p) !== undefined && distance(lib.at(p)!, found.at) <= reach));
}
/** What a search should prefer: where I am, if that is known and in the open area, or no area is open; otherwise the area. */
export function searchNear(lib: Library, area?: Place, me?: [number, number]): [number, number] | undefined {
  const middle = area && (lib.middle(lib.below(area.id)) ?? lib.at(area)); return me && (!middle || distance(me, middle) < 50) ? me : middle;
}
