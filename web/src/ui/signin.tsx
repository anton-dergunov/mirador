// The first screen of a new device: a short code, once.
import { useState } from "react";
import { engine } from "../app";
import { go } from "../core/nav";
import { installed, isApple } from "../pwa";
import { ServerError } from "../sync/server";
import { useAction } from "./pieces";

const fromLink = () => (location.pathname === "/pair" ? (new URLSearchParams(location.search).get("code") ?? "") : "").replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 6);
const spaced = (code: string) => (code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);

export function SignInForm() {
  const [code, setCode] = useState(fromLink), { busy, run, problem } = useAction();
  const send = () => run(async () => {
    try { await engine.signIn(code); } catch (e) {
      if (e instanceof ServerError && e.status === 403) throw new Error("This code is unknown or has expired. Ask for a new one with: mirador device add NAME");
      throw e instanceof ServerError ? e : new Error("The server can't be reached. Is Tailscale connected on this device?");
    }
    history.replaceState(null, "", "/"); go({}, "replace");
  });
  return <form className="signin" onSubmit={(e) => { e.preventDefault(); void send(); }}><label>Code<input value={spaced(code)} onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 6))} placeholder="ABC 234" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} /></label>
    {problem}<button className="btn main" disabled={busy || code.length < 6}>{busy ? "Signing in…" : "Sign in"}</button></form>;
}

export function SignIn() {
  const [here, setHere] = useState(!isApple() || installed()), code = fromLink();
  return <main className="welcome"><img src="/icon.svg" width="88" height="88" alt="" /><h1>Mirador</h1>
    {here ? <><p>To sign in this device, run <code>mirador device add NAME</code> on the laptop and type the code it shows.</p><SignInForm /></>
      : <><p>Install it first. The installed app keeps its own data, and a code works only once.</p><ol><li>Tap Share, then <b>Add to Home Screen</b>.</li><li>Open Mirador from the home screen.</li><li>Type the code{code ? <> <b className="code">{spaced(code)}</b></> : ""} there.</li></ol><button className="plain" onClick={() => setHere(true)}>Use it in the browser instead</button></>}</main>;
}
