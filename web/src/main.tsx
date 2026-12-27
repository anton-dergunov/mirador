import "@fontsource-variable/literata/opsz.css";
import "@fontsource-variable/literata/opsz-italic.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "./styles/tokens.css";
import "./styles/shared.css";
import "./styles/app.css";
import "./styles/sync.css";
import "./styles/edit.css";
import "./styles/trip.css";
import { createRoot } from "react-dom/client";
import { engine, replica } from "./app";
import { applyTheme } from "./core/prefs";
import { go } from "./core/nav";
import { startMaps } from "./offline";
import { startPictures } from "./offline/pictures";
import { startRoutes } from "./offline/routes";
import { startUpdates } from "./pwa";
import { takeShared } from "./ui/carrying";
import { Shell } from "./ui/shell";

applyTheme();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
const root = document.getElementById("app")!;
// First what is on the device, then the network.
replica.load().then(() => { if (takeShared()) go({ view: "add" }, "replace"); createRoot(root).render(<Shell />); engine.start(); startMaps(); startPictures(); startRoutes(); }, (e) => {
  root.innerHTML = '<main class="welcome"><h1>Mirador</h1><p></p><button class="btn main">Try again</button></main>';
  root.querySelector("p")!.textContent = `${e instanceof Error ? e.message : e} In a private window, Mirador can't keep its data.`;
  root.querySelector("button")!.onclick = () => location.reload();
});
startUpdates();
