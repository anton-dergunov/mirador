// A link and a name out of what was pasted or shared. Apps put them together in many ways: the link in the text, the name in
// the title, or all of it in one.
import type { Link } from "../model.gen";
import { parseSpot } from "./spot";

export interface Shared { /** What to look for: a name, or a link that says where the place is. */ text: string; /** To keep with the place. */ link?: string }
const web = /(?:https?:\/\/|\bwww\.)[^\s<>"]+/i, LONG = 80;

export function read(...parts: (string | null | undefined)[]): Shared {
  const all = parts.map((p) => p?.trim()).filter((p): p is string => !!p), whole = all.join("\n"), found = web.exec(whole)?.[0].replace(/[).,;:!?\]]+$/, "");
  if (!found) return { text: whole };
  if (parseSpot(found)) return { text: found };
  // The first line that isn't the link. A long one is a caption, and no name.
  const name = all.flatMap((p) => p.split("\n")).map((l) => l.replace(new RegExp(web, "gi"), "").replace(/^[\s)\].,:;–-]+|[\s(\[:;,–-]+$/g, "")).find(Boolean) ?? "";
  return { text: name.length > LONG ? "" : name, link: /^www\./i.test(found) ? `https://${found}` : found };
}

const tracking = /^(utm_\w+|igshid|igsh|fbclid|gclid|si)$/i;
/** The same page, however it was shared. */
const page = (url: string) => { try { const u = new URL(url); for (const k of [...u.searchParams.keys()]) if (tracking.test(k)) u.searchParams.delete(k); return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}?${u.searchParams}`; } catch { return url; } };
export const samePage = (a: string, b: string) => page(a) === page(b);

type Kind = NonNullable<Link["kind"]>;
const known: [RegExp, Kind][] = [[/(^|\.)(instagram|tiktok|facebook|threads|pinterest|twitter)\.|^x\.com$/, "social"], [/(^|\.)(youtube|vimeo)\.|^youtu\.be$/, "video"], [/^maps\.|^goo\.gl$|\.goo\.gl$|openstreetmap\.org$/, "map"], [/(^|\.)(booking|getyourguide|viator|eventbrite|ticketmaster)\./, "booking"], [/wikipedia\.org$|(^|\.)(guardian|nytimes|bbc|timeout|atlasobscura|tripadvisor|medium|substack)\./, "article"]];
/** What a link most likely is, from its address. */
export function kindOf(url: string): Kind { try { const u = new URL(url), host = u.hostname.replace(/^www\./, ""); return /^google\./.test(host) && u.pathname.startsWith("/maps") ? "map" : (known.find(([r]) => r.test(host))?.[1] ?? "other"); } catch { return "other"; } }
