// Serves the map's tiles from the stored files: the world overview, all detailed areas as one source,
// and all height files as one source.
import { DemSource, LocalDemManager } from "./contour";
import { addProtocol, type AddProtocolAction } from "maplibre-gl";
import { PMTiles, type RangeResponse, type Source } from "pmtiles";
import type { MapFile } from "../storage/catalog";
import { openFile } from "../storage/files";
import { filesForTile } from "./areas";

class StoredSource implements Source {
  constructor(private readonly key: string, private readonly file: File) {}
  getKey = () => this.key;
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: await this.file.slice(offset, offset + length).arrayBuffer() };
  }
}

type OpenFile = MapFile & { archive: PMTiles };
const open: Record<MapFile["kind"], OpenFile[]> = { world: [], detail: [], terrain: [] };
export const tileTimes: number[] = [];

export async function addMapFile(file: MapFile) {
  if (open[file.kind].some((f) => f.id === file.id)) return;
  open[file.kind].push({ ...file, archive: new PMTiles(new StoredSource(file.id, await openFile(file))) });
}

export function removeMapFile(file: MapFile) {
  open[file.kind] = open[file.kind].filter((f) => f.id !== file.id);
}

export const hasFiles = (kind: MapFile["kind"]) => open[kind].length > 0;

async function readTile(kind: MapFile["kind"], z: number, x: number, y: number): Promise<ArrayBuffer | undefined> {
  const started = performance.now();
  for (const file of filesForTile(open[kind], z, x, y)) {
    const tile = await file.archive.getZxy(z, x, y);
    if (tile) {
      tileTimes.push(performance.now() - started);
      return tile.data;
    }
  }
}

const notStored = (what: string) => Object.assign(new Error(`${what} is not on this device`), { status: 404 });

const tileProtocol: AddProtocolAction = async ({ url }) => {
  const [kind, z, x, y] = url.replace("stored://", "").split("/");
  const data = await readTile(kind as MapFile["kind"], +z, +x, +y);
  // Outside the stored areas a detailed tile is simply empty, and the world overview shows through.
  if (!data && kind === "terrain") throw notStored(url);
  return { data: data ?? new ArrayBuffer(0) };
};

/** Height lines are drawn on the device from the same height files as the shading. */
export const heights = new DemSource({ url: "terrain/{z}/{x}/{y}", encoding: "terrarium", minzoom: 8, maxzoom: 12, sparse: true, worker: false });

export function setUpTiles() {
  addProtocol("stored", tileProtocol);
  (heights.manager as InstanceType<typeof LocalDemManager>).getTile = async (url: string) => {
    const [, z, x, y] = url.split("/");
    const data = await readTile("terrain", +z, +x, +y);
    if (!data) throw notStored(url);
    return { data: new Blob([data], { type: "image/webp" }), expires: undefined, cacheControl: undefined };
  };
  heights.setupMaplibre({ addProtocol } as Parameters<typeof heights.setupMaplibre>[0]);
}
