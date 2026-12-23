import "@fontsource-variable/literata/opsz.css";
import "@fontsource-variable/literata/opsz-italic.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource-variable/onest/index.css";
import "@fontsource-variable/source-sans-3/index.css";
import "./styles/tokens.css";
import "./styles/shared.css";
import "./styles/directions.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { useWhere } from "./core/nav";
import { load, useLibrary } from "./core/store";
import { useSwitches } from "./core/switches";
import { MapFirst } from "./directions/MapFirst";
import { Outline } from "./directions/Outline";
import { Pictures } from "./directions/Pictures";
import { Bench } from "./ui/bench";
import { IconPage } from "./ui/iconpage";
import { Toast } from "./ui/pieces";
import { QuickAdd } from "./ui/tasks";

function App() {
  const lib = useLibrary(), { d } = useSwitches(), { view } = useWhere(); const [adding, setAdding] = useState(false);
  const D = d === "pictures" ? Pictures : d === "map" ? MapFirst : Outline;
  return <>{view === "icons" ? <IconPage /> : <D lib={lib} add={() => setAdding(true)} />}{adding && <QuickAdd lib={lib} close={() => setAdding(false)} />}<Toast /><Bench /></>;
}
const root = document.getElementById("app")!;
load().then(() => createRoot(root).render(<App />)).catch((e) => { root.textContent = `The mockup couldn't load its places: ${e}`; });
