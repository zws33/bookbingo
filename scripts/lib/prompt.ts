/**
 * The streams `promptSecret` needs, narrowed so a test can supply a plain
 * object. `process.stdin` and `process.stderr` satisfy them structurally.
 */
export interface SecretInputStream {
  isTTY?: boolean | undefined;
  setRawMode?(mode: boolean): unknown;
  setEncoding(encoding: 'utf8'): unknown;
  resume(): unknown;
  pause(): unknown;
  on(event: 'data', listener: (chunk: string) => void): unknown;
  removeListener(event: 'data', listener: (chunk: string) => void): unknown;
}

export interface SecretOutputStream {
  write(chunk: string): unknown;
}

const CANCEL = ['\u0003', '\u0004'];
const ERASE = ['\u0008', '\u007f'];

/**
 * Reads a secret with the terminal's echo off, so it reaches no scrollback and
 * no log. The prompt goes to stderr, leaving stdout free to be piped.
 *
 * A non-TTY stdin is refused rather than read: reading a secret from a pipe
 * would take whatever the pipe held, including a previous command's output.
 */
export function promptSecret(
  label: string,
  streams: {
    input?: SecretInputStream;
    output?: SecretOutputStream;
  } = {},
): Promise<string> {
  const input = streams.input ?? process.stdin;
  const output = streams.output ?? process.stderr;

  if (input.isTTY !== true) {
    return Promise.reject(
      new Error(
        `${label} must be typed at a terminal. Run the script directly rather than through a pipe.`,
      ),
    );
  }

  return new Promise<string>((resolve, reject) => {
    let typed = '';

    const settle = (finish: () => void) => {
      input.removeListener('data', onData);
      input.setRawMode?.(false);
      input.pause();
      output.write('\n');
      typed = '';
      finish();
    };

    function onData(chunk: string): void {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          const value = typed;
          settle(() => resolve(value));
          return;
        }
        if (CANCEL.includes(char)) {
          settle(() => reject(new Error(`${label} was cancelled.`)));
          return;
        }
        if (ERASE.includes(char)) {
          typed = typed.slice(0, -1);
          continue;
        }
        typed += char;
      }
    }

    output.write(`${label}: `);
    input.setEncoding('utf8');
    input.setRawMode?.(true);
    input.resume();
    input.on('data', onData);
  });
}
