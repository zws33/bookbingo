import z from 'zod/v4';

export const TITLE_MAX_LENGTH = 200;
export const DESCRIPTION_MAX_LENGTH = 2000;

// Postgres rejects NUL in text.
const text = (maxLength: number) =>
  z
    .string()
    .transform((value) => value.replaceAll('\0', '').trim())
    .pipe(z.string().min(1).max(maxLength));

export const SubmitFeedbackRequestSchema = z.object({
  type: z.enum(['bug', 'feature']),
  title: text(TITLE_MAX_LENGTH),
  description: text(DESCRIPTION_MAX_LENGTH),
});

export type FeedbackReport = z.infer<typeof SubmitFeedbackRequestSchema>;
