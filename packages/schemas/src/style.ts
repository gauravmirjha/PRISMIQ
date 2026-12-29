import { z } from "zod";

/** Made by hand in design-knowledge/styles. Each has a working template and two pictures in the studio. */
export const STYLES = {
  machine: {
    name: "The machine", needs: ["3D", "scroll"], suits: "Software, engineering, anything with hidden parts",
    says: "One big object you want to press. Scrolling follows what it sets off.",
    craft: "A single 3D world on a painted wall, one steel-and-gloss object per idea, a ball that travels between them as the page scrolls. Flat strong wall colours, real shadows, words beside the object.",
  },
  pith: {
    name: "Tipped out", needs: ["3D", "physics"], suits: "Food, drink, toys, events",
    says: "The product falls onto the page with real weight. Visitors can throw it around.",
    craft: "Real rigid-body physics: products drop on the first screen, pile up, and can be grabbed and thrown. Enormous heavy type behind them, two hot colours, almost no other text.",
  },
  ferry: {
    name: "Small world", needs: ["3D"], suits: "Places, travel, local services, property",
    says: "A clay model of the place, with a day you can turn from morning to night.",
    craft: "A miniature diorama in soft clay seen through a long lens. One control changes the whole mood at once: sun, sky, haze, windows. Friendly rounded type.",
  },
  signal: {
    name: "After dark", needs: ["shader"], suits: "Music, film, night life, new technology",
    says: "Folds of coloured light that move slowly and lean towards the pointer.",
    craft: "A shader fills the first screen with lit folds, like silk under stage lamps, and stays darker behind the words. Wide heavy type, a hard change to one flat pale colour below.",
  },
  eastroom: {
    name: "Window light", needs: ["shader"], suits: "Care, therapy, hotels, homes, craft",
    says: "Afternoon sun on a plaster wall. Nothing asks for attention.",
    craft: "Realistic light and leaf shadow from a real window shape on a quiet wall, moving slowly. Medium weight type low on the page, one deep muted colour, very few elements.",
  },
  snowline: {
    name: "Full photograph", needs: ["photo"], suits: "Hotels, travel, architecture, food",
    says: "One photograph fills the screen and the headline lives inside it.",
    craft: "One strong photograph edge to edge, with its calm part kept for a very large, light serif headline. Colours are taken from the photograph. The next section is a second photograph beside text on a dark ground.",
  },
  moths: {
    name: "Cut paper", needs: ["pictures"], suits: "Culture, museums, gardens, books, festivals",
    says: "Old engravings cut out by hand and laid over giant letters.",
    craft: "Public-domain engravings cut to their outline with a paper rim and a drop shadow, overlapping giant type and one flat circle. Slight tilts, hard offset shadows on labels, three saturated flat colours.",
  },
  overprint: {
    name: "Two-ink poster", needs: ["type"], suits: "Events, music, shops, campaigns",
    says: "Two inks, one huge shape, and type that fills the screen.",
    craft: "Two inks on paper that multiply where they cross. Condensed capitals fill the screen, one giant simple shape belongs to the subject, no pictures, no rounded corners. Buttons press down onto their shadow.",
  },
  instrument: {
    name: "Working instrument", needs: ["interaction"], suits: "Business software, services, science, finance",
    says: "The first screen is a small tool that proves the point when you touch it.",
    craft: "One saturated flat ground, a precise panel holding a live tool built from the client's own subject, one large result that changes as you drag. Exact alignment, solid offset base, no decoration.",
  },
} as const;
export type StyleId = keyof typeof STYLES;
export const STYLE_IDS = Object.keys(STYLES) as [StyleId, ...StyleId[]];

const choice = <T extends string>(names: Record<T, string>) => names;
export const MOVEMENT = choice({ open: "You decide", still: "Keep it still", gentle: "Gentle", lively: "Lively, with a story on scroll" });
export const DEPTH = choice({ open: "You decide", flat: "Flat", "3d": "3D scene", physics: "3D with real physics" });
export const PICTURES = choice({ open: "You decide", photo: "Photographs", drawn: "Drawings and old prints", none: "Type and colour only" });
const oneOf = <T extends string>(o: Record<T, string>) => z.enum(Object.keys(o) as [T, ...T[]]).default("open" as never);

/** How a person wants their designs, set in the Design section and followed by every design agent. */
export const designTasteSchema = z.object({
  like: z.array(z.enum(STYLE_IDS)).default([]),
  avoid: z.array(z.enum(STYLE_IDS)).default([]),
  movement: oneOf(MOVEMENT), depth: oneOf(DEPTH), pictures: oneOf(PICTURES),
  notes: z.string().trim().max(2000, "Keep it under 2,000 characters").default(""),
}).refine((t) => !t.like.some((s) => t.avoid.includes(s)), "A style cannot be both liked and ruled out");
export type DesignTaste = z.infer<typeof designTasteSchema>;
export const openTaste = (): DesignTaste => designTasteSchema.parse({});
export const hasTaste = (t: DesignTaste) => t.like.length + t.avoid.length > 0 || Boolean(t.notes) || [t.movement, t.depth, t.pictures].some((v) => v !== "open");

/** The taste in full sentences, for an agent. Styles are described, so it can aim for the same level. */
export function tasteForAgents(t: DesignTaste) {
  const style = (id: StyleId) => ({ name: STYLES[id].name, technique: STYLES[id].craft });
  return {
    liked_styles: t.like.map(style), ruled_out_styles: t.avoid.map(style),
    movement: MOVEMENT[t.movement], depth: DEPTH[t.depth], pictures: PICTURES[t.pictures], in_their_own_words: t.notes,
  };
}
