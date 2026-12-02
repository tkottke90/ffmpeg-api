import { ZodError } from 'zod';

export interface FormattedZodError {
  /** Summary line with the number of failed fields */
  message: string;
  /** Failed field name -> its messages */
  fields: Record<string, string[]>;
}

/**
 * Turns a Zod v3 error into a count summary plus per-field messages.
 * Issues without a path are filed under `defaultField`.
 */
export function formatZodError(
  error: ZodError,
  defaultField = 'body'
): FormattedZodError {
  const fields: Record<string, string[]> = {};

  for (const issue of error.issues) {
    const field = issue.path.join('.') || defaultField;
    (fields[field] ??= []).push(issue.message);
  }

  const count = Object.keys(fields).length;
  return {
    message: `Validation Failed: ${count} ${
      count === 1 ? 'value' : 'values'
    } failed validation, see details`,
    fields
  };
}
