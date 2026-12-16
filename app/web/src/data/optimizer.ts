import { createCallable } from '../lib/callable';
import {
  TagPlanSchema,
  WorkspaceSchema,
  type TagPlan,
  type TagPlanEntry,
  type Workspace,
} from '../types/schemas';

/** Writes nothing. The member keeps the plan, edits it, or discards it. */
export const recommendTagPlan = createCallable<
  { challengeId: string },
  TagPlan
>('recommendTagPlan', TagPlanSchema);

/**
 * Applies a plan across the collection in one transaction and answers with the
 * workspace it produced, so the caller replaces its cache rather than refetching.
 */
export const applyTagPlan = createCallable<
  {
    challengeId: string;
    entries: TagPlanEntry[];
    freebieReadingId: string | null;
  },
  Workspace
>('applyTagPlan', WorkspaceSchema);
