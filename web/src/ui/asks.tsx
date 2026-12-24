// Open questions left by sync, as lines to tap.
import { GitFork } from "lucide-react";
import type { Library } from "../core/library";
import { go } from "../core/nav";
import type { Conflict, Place } from "../model.gen";
import { fieldName } from "../sync/edits";
import { recordName } from "./words";

/** Questions about a place, or about something that belongs to it. */
export const about = (lib: Library, p: Place): Conflict[] => lib.questions.filter((q) => q.recordId === p.id || (lib.record(q.collection, q.recordId) as { placeId?: string } | undefined)?.placeId === p.id);
const line = (lib: Library, q: Conflict) => (q.kind === "delete" ? `${recordName(lib, q.collection, q.recordId)}: delete or keep?` : `${recordName(lib, q.collection, q.recordId)}: two versions of the ${fieldName(q.field)}`);
export const Ask = ({ lib, q }: { lib: Library; q: Conflict }) => <button className="ask" onClick={() => go({ view: "question", question: q.id })}><GitFork size={19} /><span>{line(lib, q)}</span><b>Choose</b></button>;
export const Asks = ({ lib, place }: { lib: Library; place: Place }) => { const list = about(lib, place); return list.length ? <div className="asks">{list.map((q) => <Ask key={q.id} lib={lib} q={q} />)}</div> : null; };
export const Asking = ({ lib, place }: { lib: Library; place: Place }) => (about(lib, place).length ? <span className="asking" role="img" aria-label="Has a question"><GitFork size={16} /></span> : null);
