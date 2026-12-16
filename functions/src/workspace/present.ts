import type { Book } from '../books/store.js';
import { toReadingDTO, type ReadingDTO } from '../readings/present.js';
import type { Reading } from '../readings/store.js';
import type { ScoreDTO } from '../scoring/present.js';
import type { Tag } from '../tags/store.js';

/**
 * One member's whole position in a challenge: every reading with both tag
 * sets, the vocabulary to choose from, the cap each selection answers to, and
 * what the current selection scores. Private to the member it describes.
 */
export interface WorkspaceDTO {
  challengeId: string;
  tagCap: number;
  tags: Tag[];
  freebieReadingId: string | null;
  readings: ReadingDTO[];
  score: ScoreDTO;
}

export function toWorkspaceDTO({
  challengeId,
  tagCap,
  tags,
  readings,
  score,
}: {
  challengeId: string;
  tagCap: number;
  tags: Tag[];
  readings: (Reading & { book: Book })[];
  score: ScoreDTO;
}): WorkspaceDTO {
  return {
    challengeId,
    tagCap,
    tags,
    freebieReadingId: readings.find((reading) => reading.isFreebie)?.id ?? null,
    readings: readings.map((reading) => toReadingDTO(reading, tagCap)),
    score,
  };
}
