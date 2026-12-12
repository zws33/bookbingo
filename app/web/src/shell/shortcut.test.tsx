import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { usePaletteShortcut } from './shortcut';

function setup() {
  const onToggle = vi.fn();
  renderHook(() => usePaletteShortcut(onToggle));
  return { user: userEvent.setup(), onToggle };
}

describe('usePaletteShortcut', () => {
  for (const [name, keys] of [
    ['Ctrl+K', '{Control>}k{/Control}'],
    ['Cmd+K', '{Meta>}k{/Meta}'],
  ] as const) {
    it(`toggles on ${name}`, async () => {
      const { user, onToggle } = setup();

      await user.keyboard(keys);

      expect(onToggle).toHaveBeenCalledTimes(1);
    });
  }

  it('ignores a bare K and other modified keys', async () => {
    const { user, onToggle } = setup();

    await user.keyboard(
      'k{Control>}j{/Control}{Control>}{Shift>}k{/Shift}{/Control}',
    );

    expect(onToggle).not.toHaveBeenCalled();
  });
});
