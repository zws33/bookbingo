import { createCallable } from '../lib/callable';
import { SubmitFeedbackResponseSchema } from '../types/schemas';

export const submitFeedback = createCallable<
  { type: 'bug' | 'feature'; title: string; description: string },
  { id: string }
>('submitFeedback', SubmitFeedbackResponseSchema);
