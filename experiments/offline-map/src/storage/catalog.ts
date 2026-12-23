import data from "../data/catalog.json";

export type Box = [west: number, south: number, east: number, north: number];

export interface MapFile {
  id: string;
  name: string;
  kind: "world" | "detail" | "terrain";
  minzoom: number;
  maxzoom: number;
  bbox?: Box;
  bytes: number;
  /** SHA-256 of every piece, in order. */
  pieces: string[];
}

export const PIECE = data.piece;
export const BUILD = data.build;
export const catalog = data.files as MapFile[];

/** The build is part of the name, so a newer map never mixes with pieces of an older one. */
export const storedName = (file: MapFile) => `${file.id}-${BUILD}.pmtiles`;
export const downloadUrl = (file: MapFile) => new URL(`maps/${file.id}.pmtiles?${BUILD}`, document.baseURI).href;
