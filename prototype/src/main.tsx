import "@fontsource-variable/literata/opsz.css";
import "@fontsource-variable/literata/opsz-italic.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "./styles/tokens.css";
import "./styles/shared.css";
import "./styles/app.css";
import { createRoot } from "react-dom/client";
import { Shell } from "./app/Shell";
import { useWhere } from "./core/nav";
import { load, useLibrary } from "./core/store";
import { Bench } from "./ui/bench";
import { IconPage } from "./ui/iconpage";
import { Toast } from "./ui/pieces";

function App() {
  const lib = useLibrary(), { view } = useWhere();
  return <>{view === "icons" ? <IconPage /> : <Shell lib={lib} />}<Toast /><Bench /></>;
}
const root = document.getElementById("app")!;
load().then(() => createRoot(root).render(<App />)).catch((e) => { root.textContent = `The mockup couldn't load its places: ${e}`; });
