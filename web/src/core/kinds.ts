// What a category means, worked out from its name. Its icon and the guess for a new place (guess.ts) both depend on it, so
// it is said once, here. The order of the categories never matters, because it can be changed by hand.
import type { Category } from "../model.gen";

/** The first that fits is the meaning: "Attractions & theme parks" is no park. */
const meanings = [
  ["castle", /castle|palace/i], ["museum", /museum/i], ["landmark", /^landmark/i], ["street", /street|quarter/i], ["church", /temple|church/i], ["ruin", /ruin|ancient/i], ["village", /village/i],
  ["attraction", /theme park|attraction/i], ["garden", /garden|park/i], ["landscape", /landscape/i], ["beach", /beach/i], ["wildlife", /wildlife|zoo/i], ["walk", /^walk/i], ["trail", /trail/i], ["motorcycle", /motor(cycl|bik)/i], ["car", /^cars?\b/i], ["cycling", /cycl/i],
  ["train", /train/i], ["cafe", /^cafe/i], ["coffee", /coffee/i], ["theatre", /theatre/i], ["tea", /\btea/i], ["restaurant", /restaurant/i], ["market", /market/i], ["class", /class|workshop/i], ["shop", /shop/i],
  ["cinema", /cinema/i], ["concert", /concert/i], ["activity", /activit/i], ["swimming", /swim|\bspas?\b/i], ["season", /season/i], ["experience", /experience/i], ["photo", /photo/i], ["work", /work/i],
  ["vegan", /vegan/i], ["stay", /stay/i],
] as const satisfies [string, RegExp][];
export type Meaning = (typeof meanings)[number][0];

export const meaningOf = (name: string): Meaning | undefined => meanings.find(([, r]) => r.test(name))?.[0];
/** The category that means this. One that is called so now comes before one that was called so once, or took one in that was. */
export function meant(all: Category[], meaning: Meaning): Category | undefined {
  const own = all.filter((c) => !c.builtIn);
  return own.find((c) => meaningOf(c.name) === meaning) ?? own.find((c) => c.otherNames?.some((n) => meaningOf(n) === meaning));
}
