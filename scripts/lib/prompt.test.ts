import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  promptSecret,
  type SecretInputStream,
  type SecretOutputStream,
} from './prompt.js';

function fakeTerminal(isTTY = true) {
  const listeners = new Set<(chunk: string) => void>();
  const written: string[] = [];
  const rawModes: boolean[] = [];
  let resumed = 0;
  let paused = 0;

  const input: SecretInputStream = {
    isTTY,
    setRawMode: (mode) => rawModes.push(mode),
    setEncoding: () => undefined,
    resume: () => (resumed += 1),
    pause: () => (paused += 1),
    on: (_event, listener) => listeners.add(listener),
    removeListener: (_event, listener) => listeners.delete(listener),
  };

  const output: SecretOutputStream = { write: (chunk) => written.push(chunk) };

  return {
    streams: { input, output },
    type: (chunk: string) => {
      for (const listener of [...listeners]) listener(chunk);
    },
    written,
    rawModes,
    get listenerCount() {
      return listeners.size;
    },
    get resumed() {
      return resumed;
    },
    get paused() {
      return paused;
    },
  };
}

test('promptSecret resolves what was typed before the newline', async () => {
  const terminal = fakeTerminal();
  const pending = promptSecret('password', terminal.streams);

  terminal.type('hunter2\r');

  assert.equal(await pending, 'hunter2');
});

test('promptSecret accumulates across chunks', async () => {
  const terminal = fakeTerminal();
  const pending = promptSecret('password', terminal.streams);

  terminal.type('hun');
  terminal.type('ter');
  terminal.type('2');
  terminal.type('\n');

  assert.equal(await pending, 'hunter2');
});

test('promptSecret never echoes what was typed', async () => {
  const terminal = fakeTerminal();
  const pending = promptSecret('password', terminal.streams);

  terminal.type('hunter2\r');
  await pending;

  assert.deepEqual(terminal.written, ['password: ', '\n']);
});

test('promptSecret turns raw mode on and back off', async () => {
  const terminal = fakeTerminal();
  const pending = promptSecret('password', terminal.streams);

  assert.deepEqual(terminal.rawModes, [true]);

  terminal.type('x\r');
  await pending;

  assert.deepEqual(terminal.rawModes, [true, false]);
});

test('promptSecret releases the stream when it resolves', async () => {
  const terminal = fakeTerminal();
  const pending = promptSecret('password', terminal.streams);

  terminal.type('x\r');
  await pending;

  assert.equal(terminal.listenerCount, 0);
  assert.equal(terminal.resumed, 1);
  assert.equal(terminal.paused, 1);
});

test('promptSecret erases on backspace and delete', async () => {
  const terminal = fakeTerminal();
  const pending = promptSecret('password', terminal.streams);

  terminal.type('abc\u007f\u0008d\r');

  assert.equal(await pending, 'ad');
});

test('promptSecret rejects on ctrl-c and restores the terminal', async () => {
  const terminal = fakeTerminal();
  const pending = promptSecret('password', terminal.streams);

  terminal.type('secret\u0003');

  await assert.rejects(pending, /password was cancelled/);
  assert.deepEqual(terminal.rawModes, [true, false]);
  assert.equal(terminal.listenerCount, 0);
});

test('promptSecret refuses a stdin that is not a terminal', async () => {
  const terminal = fakeTerminal(false);

  await assert.rejects(
    promptSecret('password', terminal.streams),
    /must be typed at a terminal/,
  );
  assert.deepEqual(terminal.written, []);
});
