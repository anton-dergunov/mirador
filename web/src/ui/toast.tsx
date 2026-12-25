// What was just changed, and the way back.
import { Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { replica } from "../app";
import type { Change } from "../sync/types";
import { undo } from "../sync/undo";

const STAYS = 10_000;
let tell: ((text: string) => void) | undefined;
/** One line about something that goes on by itself. */
export const say = (text: string) => tell?.(text);
export function Toast() {
  const [now, set] = useState<{ change?: Change; text: string }>();
  // Answers to questions and settings have their own screens, where the choice can be made again.
  useEffect(() => { replica.onCommit = (change) => { if (!change.ops.some((op) => op.collection === "conflicts" || op.collection === "settings")) set({ change, text: change.message }); }; return () => { replica.onCommit = undefined; }; }, []);
  useEffect(() => { tell = (text) => set({ text }); return () => { tell = undefined; }; }, []);
  useEffect(() => { if (!now) return; const t = setTimeout(() => set(undefined), STAYS); return () => clearTimeout(t); }, [now]);
  const { change, text } = now ?? {}, undone = text?.startsWith("Undone: ");
  return <div className="toasts" role="status">{now && <div className="toast"><span>{text}</span>{change && <button onClick={() => undo(replica, change).catch((e: Error) => set({ text: e.message }))}><Undo2 size={17} />{undone ? "Redo" : "Undo"}</button>}</div>}</div>;
}
