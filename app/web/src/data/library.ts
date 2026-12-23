import { createCallable } from '../lib/callable';
import { GetLibraryResponseSchema, type LibraryBook } from '../types/schemas';

/** Every book read in the challenge, with readers and tags, sorted by title. */
export const getLibrary = createCallable<
  { challengeId: string },
  LibraryBook[]
>('getLibrary', GetLibraryResponseSchema);
