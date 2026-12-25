// What comes along to the page for adding a place: what was typed in the search on Places, or shared from another app.
import { read } from "../core/shared";
import { lasting } from "./lists";

let text = "";
/** The link that the new place gets. It outlives the ways through that page, and ends with it. */
const link = lasting<string | undefined>(undefined);
export const useLink = link.use, keepLink = link.set;
export const carry = (...parts: (string | null | undefined)[]) => { const x = read(...parts); text = x.text; link.set(x.link); };
export const carried = () => { const t = text; text = ""; return t; };

/** Android's share menu opens /share?title=…&text=…&url=… (share_target in vite.config.ts). True if this was one. */
export function takeShared(): boolean {
  if (location.pathname !== "/share") return false;
  const q = new URLSearchParams(location.search); carry(q.get("title"), q.get("text"), q.get("url"));
  history.replaceState(null, "", "/"); return true;
}
