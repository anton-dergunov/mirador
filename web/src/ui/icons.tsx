// Icons from Lucide (ISC licence). One per category, chosen or suggested by its name, and a colour per broad group.
import * as L from "lucide-react";
import type { LucideIcon, LucideProps } from "lucide-react";
import { meaningOf, type Meaning } from "../core/kinds";
import type { Arrival, Category, Link } from "../model.gen";

type LinkKind = NonNullable<Link["kind"]>;

/** The icons to choose from, by the name that is stored. Those of the first list come first. */
export const icons: Record<string, LucideIcon> = {
  castle: L.Castle, landmark: L.Landmark, binoculars: L.Binoculars, signpost: L.Signpost, church: L.Church, columns: L.Columns3, house: L.House, "ferris-wheel": L.FerrisWheel, flower: L.Flower2, "mountain-snow": L.MountainSnow,
  umbrella: L.Umbrella, "paw-print": L.PawPrint, footprints: L.Footprints, route: L.Route, bike: L.Bike, motorbike: L.Motorbike, train: L.TrainFront, "cup-soda": L.CupSoda, coffee: L.Coffee, leaf: L.Leaf, utensils: L.Utensils, store: L.Store,
  "shopping-bag": L.ShoppingBag, drama: L.Drama, clapperboard: L.Clapperboard, music: L.Music, sailboat: L.Sailboat, "graduation-cap": L.GraduationCap, waves: L.Waves, sprout: L.Sprout, "party-popper": L.PartyPopper,
  camera: L.Camera, laptop: L.Laptop, vegan: L.Vegan, bed: L.BedDouble, mountain: L.Mountain, trees: L.Trees, tree: L.TreePine, palm: L.TreePalm, sun: L.Sun, snowflake: L.Snowflake, droplets: L.Droplets, flame: L.Flame, bird: L.Bird, fish: L.Fish,
  bug: L.Bug, wheat: L.Wheat, grape: L.Grape, apple: L.Apple, cherry: L.Cherry, tent: L.Tent, caravan: L.Caravan, hotel: L.Hotel, compass: L.Compass, anchor: L.Anchor, ship: L.Ship, bus: L.Bus, car: L.Car, plane: L.Plane, "cable-car": L.CableCar,
  tower: L.TowerControl, factory: L.Factory, warehouse: L.Warehouse, school: L.School, university: L.University, "book-open": L.BookOpen, library: L.LibraryBig, palette: L.Palette, frame: L.Frame, gem: L.Gem, crown: L.Crown, swords: L.Swords,
  scroll: L.Scroll, telescope: L.Telescope, rocket: L.Rocket, "ice-cream": L.IceCreamCone, cake: L.CakeSlice, croissant: L.Croissant, pizza: L.Pizza, wine: L.Wine, beer: L.Beer, martini: L.Martini, gift: L.Gift, shirt: L.Shirt, scissors: L.Scissors,
  dumbbell: L.Dumbbell, trophy: L.Trophy, gamepad: L.Gamepad2, ticket: L.Ticket, mic: L.Mic, headphones: L.Headphones, baby: L.Baby, dog: L.Dog, heart: L.Heart, star: L.Star, sparkles: L.Sparkles, pin: L.MapPin,
};
const byMeaning: Record<Meaning, string> = {
  castle: "castle", museum: "landmark", landmark: "binoculars", street: "signpost", church: "church", ruin: "columns", village: "house", attraction: "ferris-wheel", garden: "flower", landscape: "mountain-snow", beach: "umbrella", wildlife: "paw-print",
  walk: "footprints", trail: "route", cycling: "bike", motorcycle: "motorbike", car: "car", train: "train", cafe: "cup-soda", coffee: "coffee", tea: "leaf", restaurant: "utensils", market: "store", shop: "shopping-bag", theatre: "drama", cinema: "clapperboard", concert: "music",
  activity: "sailboat", class: "graduation-cap", swimming: "waves", season: "sprout", experience: "party-popper", photo: "camera", work: "laptop", vegan: "vegan", stay: "bed",
};
const builtIn: Record<NonNullable<Category["builtIn"]>, LucideIcon> = { country: L.Globe, region: L.MapPinned, city: L.Building2, group: L.FolderOpen };
/** The name of a category's icon: the chosen one, or the one that its name suggests. */
export const iconName = (c?: Pick<Category, "name" | "icon">) => { if (c?.icon && icons[c.icon]) return c.icon; const meaning = c && meaningOf(c.name); return meaning ? byMeaning[meaning] : "pin"; };
export const iconOf = (c?: Category): LucideIcon => (c?.builtIn ? builtIn[c.builtIn] : icons[iconName(c)]);
export function CategoryIcon({ category, ...rest }: { category?: Category } & LucideProps) { const I = iconOf(category); return <I size={18} strokeWidth={1.8} aria-hidden {...rest} />; }

const colours: Record<string, [string, string]> = {
  Areas: ["#5a6472", "#a3adba"], Sights: ["#9c4a2f", "#e0987c"], Nature: ["#3f7a45", "#8cc48f"], "On the move": ["#2f6690", "#86b8de"], "Food & drink": ["#a8700f", "#e2b45c"],
  Shopping: ["#8a4a7d", "#d29ac6"], "Going out": ["#6a4fa3", "#b7a1e6"], Activities: ["#17777a", "#6fc2c2"], "Good for": ["#566b1f", "#b3c672"], Staying: ["#6b5a48", "#c3ac93"],
};
/** The broad groups to choose from: each has its own colour. "Areas" holds only what is built in. */
export const broadGroups = Object.keys(colours).filter((g) => g !== "Areas");
export const groupColour = (group?: string, dark = false) => (colours[group ?? ""] ?? colours.Areas)[dark ? 1 : 0];

export const linkIcon: Record<LinkKind, LucideIcon> = {
  official: L.Globe, programme: L.CalendarDays, article: L.Newspaper, video: L.Play, social: L.Clapperboard, map: L.Map, booking: L.Ticket, other: L.Link,
};
export const linkKind: Record<LinkKind, string> = { official: "Official site", programme: "What's on", article: "Article", video: "Video", social: "Reel", map: "Map", booking: "Booking", other: "Link" };
/** The ways to get to a stop. */
export type Way = NonNullable<Arrival["by"]>;
export const ways: Record<Way, { I: LucideIcon; name: string }> = { plane: { I: L.Plane, name: "Flight" }, train: { I: L.TrainFront, name: "Train" }, bus: { I: L.BusFront, name: "Bus" }, car: { I: L.Car, name: "Car" }, boat: { I: L.Ship, name: "Boat" }, bicycle: { I: L.Bike, name: "Bicycle" }, foot: { I: L.Footprints, name: "On foot" }, other: { I: L.Route, name: "Other" } };
