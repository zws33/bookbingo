/**
 * `--name value` and `--name=value` both. A value that looks like another flag
 * is rejected rather than consumed, so a forgotten argument fails loudly
 * instead of silently swallowing the next option.
 */
export function flagValue(
  args: readonly string[],
  name: string,
): string | undefined {
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  if (inline) {
    const value = inline.slice(name.length + 1);
    if (!value) throw new Error(`${name}= was given no value.`);
    return value;
  }

  const i = args.indexOf(name);
  if (i === -1) return undefined;

  const value = args[i + 1];
  if (value === undefined || value.startsWith('-')) {
    throw new Error(`${name} was given no value.`);
  }
  return value;
}

export function hasFlag(args: readonly string[], name: string): boolean {
  return args.includes(name) || args.some((arg) => arg.startsWith(`${name}=`));
}

/**
 * For a flag whose value is optional, where bare `--name` is itself the answer.
 * Only the `--name=value` form carries a value, because a following bare word
 * is ambiguous: it could be this flag's value or the next argument.
 */
export function optionalFlagValue(
  args: readonly string[],
  name: string,
): { present: boolean; value: string | undefined } {
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  if (inline) {
    const value = inline.slice(name.length + 1);
    if (!value) throw new Error(`${name}= was given no value.`);
    return { present: true, value };
  }
  return { present: args.includes(name), value: undefined };
}
