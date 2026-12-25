// Pictures one place after another: those that have none, and those that have a small one. A tap goes on at once, and the
// server fetches the picture meanwhile.
import { ArrowRight, Check } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { replica } from "../app";
import type { Library } from "../core/library";
import { go } from "../core/nav";
import { ahead } from "../lookup/pictures";
import type { Place } from "../model.gen";
import { album, useAlbum } from "../offline/pictures";
import { keepSmall } from "../sync/edits";
import { Chooser, takeFor } from "./fields/picture";
import { lasting } from "./lists";
import { PictureShown, unformatted } from "./pieces";
import { pathLine } from "./places";
import { say } from "./toast";

/** What is on its way, what was left for later, and what couldn't be had. It stays while the app is open. */
const going = lasting<string[]>([]), skipped = lasting<string[]>([]), failed = lasting<Record<string, string>>({});
let now = { going: [] as string[], skipped: [] as string[], failed: {} as Record<string, string> };
const put = (x: Partial<typeof now>) => { now = { ...now, ...x }; going.set(now.going); skipped.set(now.skipped); failed.set(now.failed); };

export function PicturesPage({ lib, area, small }: { lib: Library; area?: Place; small?: boolean }) {
  const onWay = going.use(), later = skipped.use(), problems = failed.use(), { busy, held } = useAlbum(), [last, setLast] = useState<string>();
  const all = useMemo(() => (small ? lib.smallPictures(album.size) : lib.withoutPicture(area)), [lib, area, small, busy, held]);
  const open = all.filter((p) => !onWay.includes(p.id)), queue = open.filter((p) => !later.includes(p.id));
  // The place that is being looked at stays, whatever else happens. After it comes what failed, then the next one.
  const place = queue.find((p) => p.id === last) ?? queue.find((p) => problems[p.id]) ?? queue[0], next = queue.find((p) => p !== place), file = (p?: Place) => (small && p ? lib.cover(p)?.file : undefined);
  useEffect(() => { setLast(place?.id); }, [place?.id]);
  useEffect(() => { if (next) ahead(lib, next, file(next)); }, [next?.id]);
  const start = (p: Place, id: string) => {
    const { [p.id]: _, ...others } = now.failed; put({ going: [...now.going, p.id], failed: others });
    void takeFor(p, { id }).catch((e: Error) => { put({ failed: { ...now.failed, [p.id]: e.message } }); say(`${p.name}: ${e.message}`); }).finally(() => put({ going: now.going.filter((x) => x !== p.id) }));
    return Promise.resolve();
  };
  const title = small ? "Small pictures" : area ? `Pictures in ${area.name}` : "Pictures to choose";
  if (!place) return <div className="page place"><h1>{title}</h1><p>{onWay.length ? "The last ones are being fetched." : open.length ? "That was all, except for what you skipped." : small ? "No small pictures are left." : "Everything here has a picture."}</p>
    {open.length > 0 && <div className="actions"><button className="btn main" onClick={() => put({ skipped: [] })}>Look at the {open.length} skipped again</button></div>}</div>;
  const picture = small ? lib.cover(place) : undefined, about = unformatted(place.summary ?? place.note ?? "");
  return <div className="page place picking" key={place.id}><h1>{title}</h1><p className="under" role="status">{open.length} left{onWay.length > 0 && `, ${onWay.length} on the way`}</p>
    <section className="pick-for"><div className="for-whom"><h2><button onClick={() => go({ place: place.id })}>{place.name}</button></h2><p className="under">{[pathLine(lib, place), lib.category(place)?.name].filter(Boolean).join(" · ")}</p>{about && <p className="about-it">{about}</p>}</div>
      {picture && <figure><PictureShown file={picture.file} /><figcaption className="quiet small">The present one</figcaption></figure>}</section>
    {problems[place.id] && <p className="problem" role="alert">{problems[place.id]}. Choose another one.</p>}
    <Chooser lib={lib} place={place} like={picture?.file} none={!small} choose={(f) => start(place, f.id)} done={() => setLast(undefined)}
      extra={<>{picture && <button type="button" className="chip" onClick={() => void keepSmall(replica, place, picture)}><Check size={16} />Keep it</button>}<button type="button" className="chip" onClick={() => put({ skipped: [...now.skipped, place.id] })}><ArrowRight size={16} />Skip</button></>} /></div>;
}
