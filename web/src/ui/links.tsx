// References: what kind each is, and where it leads.
import { useState } from "react";
import { host } from "../core/format";
import type { Library } from "../core/library";
import type { Link, Place } from "../model.gen";
import { usePage, Part } from "./fields/part";
import { LinkField } from "./fields/place";
import { linkIcon, linkKind } from "./icons";

/** The first few, and the rest on request. `about` names what a link is about, where that isn't clear from where it stands.
 *  With `of`, the place they belong to, they can be edited where they stand, and then all of them are there. */
export function Links({ links, few = 5, about, of }: { links: Link[]; few?: number; about?: (l: Link) => string | undefined; of?: { lib: Library; place: Place } }) {
  const { on } = usePage(), [all, set] = useState(false), shown = all || (on && of) || links.length === few + 1 ? links : links.slice(0, few);
  return <ul className="links">{shown.map((l) => {
    const kind = l.kind ?? "other", I = linkIcon[kind], plain = kind === "other";
    const link = <a href={l.url} target="_blank" rel="noreferrer" className={kind}><I size={18} /><span><b>{l.title ?? (plain ? host(l.url) : linkKind[kind])}</b>
      <small>{[about?.(l), l.title && !plain && linkKind[kind], (l.title || !plain) && host(l.url), l.note].filter(Boolean).join(" · ")}</small></span></a>;
    return <li key={l.id}>{of ? <Part id={`link:${l.id}`} label={`the link ${l.title ?? host(l.url)}`} field={(close) => <LinkField {...of} close={close} link={l} />}>{link}</Part> : link}</li>;
  })}{shown.length < links.length && <li><button className="plain" onClick={() => set(true)}>{links.length - shown.length} more</button></li>}</ul>;
}
