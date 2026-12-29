// The line a skater was listed on before the game (Vincent, 2026-12-29). A stored game's `line` is the line as played
// (forwards by ice time, `numberAsPlayed` in slot-fit.js); `listed` is the one the lineup read gave him. Whatever stands
// beside tonight's posted line, or grades a pre-game read, takes this one. Rows stored before the column fall back to
// `line`, which was the listed line then. Pure, no imports: the panel's modules read it.
export const listedLine = (r) => r?.listed ?? r?.line ?? null;
