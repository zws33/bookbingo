import { createCallable } from '../lib/callable';
import { WorkspaceSchema, type Workspace } from '../types/schemas';

/**
 * The caller's own collection. Takes no userId: eligible sets are private to
 * the member who wrote them.
 */
export const getWorkspace = createCallable<{ challengeId: string }, Workspace>(
  'getWorkspace',
  WorkspaceSchema,
);
