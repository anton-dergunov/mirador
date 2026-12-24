// Icons from Lucide (ISC licence). One per category, found by the category's name, and a colour per broad group.
import * as L from "lucide-react";
import type { LucideIcon, LucideProps } from "lucide-react";
import type { Category, Link } from "../model.gen";

type LinkKind = NonNullable<Link["kind"]>;

const icons: [RegExp, LucideIcon][] = [
  [/^country/i, L.Globe], [/^region/i, L.MapPinned], [/^city/i, L.Building2], [/^group/i, L.FolderOpen], [/castle/i, L.Castle], [/museum/i, L.Landmark],
  [/^landmark/i, L.Binoculars], [/street/i, L.Signpost], [/temple|church/i, L.Church], [/ruin|ancient/i, L.Columns3], [/village/i, L.House], [/theme park|attraction/i, L.FerrisWheel],
  [/garden|park/i, L.Flower2], [/landscape/i, L.MountainSnow], [/beach/i, L.Umbrella], [/wildlife/i, L.PawPrint], [/^walk/i, L.Footprints], [/trail/i, L.Route], [/cycl/i, L.Bike],
  [/train/i, L.TrainFront], [/^cafe/i, L.CupSoda], [/coffee/i, L.Coffee], [/tea/i, L.Leaf], [/restaurant/i, L.Utensils], [/market/i, L.Store], [/shop/i, L.ShoppingBag],
  [/theatre/i, L.Drama], [/cinema/i, L.Clapperboard], [/concert/i, L.Music], [/activit/i, L.Sailboat], [/class/i, L.GraduationCap], [/swim/i, L.Waves], [/season/i, L.Sprout],
  [/experience/i, L.PartyPopper], [/photo/i, L.Camera], [/work/i, L.Laptop], [/vegan/i, L.Vegan], [/stay/i, L.BedDouble],
];
export const iconOf = (c?: Category): LucideIcon => icons.find(([r]) => c && r.test(c.name))?.[1] ?? L.MapPin;
export function CategoryIcon({ category, ...rest }: { category?: Category } & LucideProps) { const I = iconOf(category); return <I size={18} strokeWidth={1.8} aria-hidden {...rest} />; }

const colours: Record<string, [string, string]> = {
  Areas: ["#5a6472", "#a3adba"], Sights: ["#9c4a2f", "#e0987c"], Nature: ["#3f7a45", "#8cc48f"], "On the move": ["#2f6690", "#86b8de"], "Food & drink": ["#a8700f", "#e2b45c"],
  Shopping: ["#8a4a7d", "#d29ac6"], "Going out": ["#6a4fa3", "#b7a1e6"], Activities: ["#17777a", "#6fc2c2"], "Good for": ["#566b1f", "#b3c672"], Staying: ["#6b5a48", "#c3ac93"],
};
export const groupColour = (group?: string, dark = false) => (colours[group ?? ""] ?? colours.Areas)[dark ? 1 : 0];

export const linkIcon: Record<LinkKind, LucideIcon> = {
  official: L.Globe, programme: L.CalendarDays, article: L.Newspaper, video: L.Play, social: L.Clapperboard, map: L.Map, booking: L.Ticket, other: L.Link,
};
export const linkKind: Record<LinkKind, string> = { official: "Official site", programme: "What's on", article: "Article", video: "Video", social: "Reel", map: "Map", booking: "Booking", other: "Link" };
