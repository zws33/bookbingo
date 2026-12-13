/**
 * The name, tag-cap and vocabulary rules, mirroring the server's schemas so a
 * bad value fails without a round trip. The server rejects the same values; a
 * client that gets this wrong shows a message instead of a failed call.
 */
export const MAX_NAME_LENGTH = 100;
export const MAX_LABEL_LENGTH = 100;

/** Mirrors `MIN_TAGS_PER_CHALLENGE` / `MAX_TAGS_PER_CHALLENGE`. */
export const MIN_TAGS = 2;
export const MAX_TAGS = 200;

export function validateName(name: string): string | undefined {
  const trimmed = name.trim();
  if (trimmed.length === 0) return 'Give the challenge a name.';
  if (trimmed.length > MAX_NAME_LENGTH) {
    return `Keep the name under ${MAX_NAME_LENGTH} characters.`;
  }
  return undefined;
}

export function validateTagCap(tagCap: string): string | undefined {
  const cap = Number(tagCap);
  if (!Number.isInteger(cap) || cap < 1) {
    return 'The tag cap has to be a whole number of at least 1.';
  }
  return undefined;
}

/**
 * The first problem only. The editor shows one message under the list, and a
 * list of every fault at once is harder to act on than the next one to fix.
 */
export function validateLabels(labels: string[]): string | undefined {
  const trimmed = labels.map((label) => label.trim());

  if (trimmed.some((label) => label.length === 0)) {
    return 'Remove the blank lines, or fill them in.';
  }
  const tooLong = trimmed.find((label) => label.length > MAX_LABEL_LENGTH);
  if (tooLong !== undefined) {
    return `“${tooLong.slice(0, 20)}…” is over ${MAX_LABEL_LENGTH} characters.`;
  }

  const seen = new Set<string>();
  for (const label of trimmed) {
    const key = label.toLowerCase();
    if (seen.has(key)) {
      return `“${label}” is listed twice. Tags differing only in case are the same tag.`;
    }
    seen.add(key);
  }

  if (trimmed.length < MIN_TAGS) {
    return `A challenge needs at least ${MIN_TAGS} tags.`;
  }
  if (trimmed.length > MAX_TAGS) {
    return `A challenge holds at most ${MAX_TAGS} tags.`;
  }
  return undefined;
}
