export function log(label: string, message: string): void {
  console.log(`${label.padEnd(10)} ${message}`);
}

export function elapsed(since: number): string {
  const ms = Date.now() - since;
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

/** pg puts the part that identifies a constraint or syntax error on the error, not in its message. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);

  const { code, detail, hint, position, where } = error as Error & {
    code?: string;
    detail?: string;
    hint?: string;
    position?: string;
    where?: string;
  };

  return [
    code ? `${error.message} [SQLSTATE ${code}]` : error.message,
    detail && `detail: ${detail}`,
    hint && `hint: ${hint}`,
    position && `at character ${position}`,
    where && `where: ${where}`,
  ]
    .filter(Boolean)
    .join('\n  ');
}

/** The top-level message, then its cause indented beneath. Every script's catch ends here. */
export function reportFailure(error: unknown): void {
  console.error(error instanceof Error ? error.message : String(error));
  if (error instanceof Error && error.cause) {
    console.error(`  ${describeError(error.cause)}`);
  }
}
