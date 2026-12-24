// References: what kind each is, and where it leads.
import { useState } from "react";
import { host } from "../core/format";
import type { Link } from "../model.gen";
import { linkIcon, linkKind } from "./icons";

/** The first few, and the rest on request. `about` names what a link is about, where that isn't clear from where it stands. */
export function Links({ links, few = 5, about }: { links: Link[]; few?: number; about?: (l: Link) => string | undefined }) {
  const [all, set] = useState(false), shown = all || links.length === few + 1 ? links : links.slice(0, few);
  return <ul className="links">{shown.map((l) => {
    const kind = l.kind ?? "other", I = linkIcon[kind], plain = kind === "other";
    return <li key={l.id}><a href={l.url} target="_blank" rel="noreferrer" className={kind}><I size={18} /><span><b>{l.title ?? (plain ? host(l.url) : linkKind[kind])}</b>
      <small>{[about?.(l), l.title && !plain && linkKind[kind], (l.title || !plain) && host(l.url), l.note].filter(Boolean).join(" · ")}</small></span></a></li>;
  })}{shown.length < links.length && <li><button className="plain" onClick={() => set(true)}>{links.length - shown.length} more</button></li>}</ul>;
}
