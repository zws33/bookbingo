/** A tag id paired with the name to show for it. */
export interface TileLabel {
  id: string;
  name: string;
}

/** Falls back to the raw id so a badge still renders while the catalog loads. */
export function toTileLabels(
  ids: readonly string[],
  getTileById: (id: string) => { name: string } | undefined,
): TileLabel[] {
  return ids.map((id) => ({ id, name: getTileById(id)?.name ?? id }));
}
