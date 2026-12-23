import { addProtocol } from "maplibre-gl";

type Pack = { index: Record<string, [offset: number, length: number]>; data: ArrayBuffer };
const packs = new Map<string, Promise<Pack>>();

async function loadPack(font: string): Promise<Pack> {
  const response = await fetch(new URL(`fonts/${font.replaceAll(" ", "-")}.pack`, document.baseURI));
  if (!response.ok) throw new Error(`the font ${font} is missing`);
  const all = await response.arrayBuffer();
  const length = new DataView(all).getUint32(0, true);
  return { index: JSON.parse(new TextDecoder().decode(all.slice(4, 4 + length))), data: all.slice(4 + length) };
}

const REGULAR = "Noto Sans Regular";

async function letters(font: string, range: string): Promise<ArrayBuffer> {
  if (!packs.has(font)) packs.set(font, loadPack(font));
  const { index, data } = await packs.get(font)!;
  const place = index[range];
  if (place) return data.slice(place[0], place[0] + place[1]);
  return font.includes("Devanagari") ? letters(REGULAR, range) : new ArrayBuffer(0);
}

/** Serves the letters of the map's labels from one packed file per font. */
export function setUpFonts() {
  addProtocol("fonts", async ({ url }) => {
    const [stack, range] = decodeURIComponent(url.replace("fonts://", "")).split("/");
    return { data: await letters(stack.split(",")[0], range) };
  });
}
