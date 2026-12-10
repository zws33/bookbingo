import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInChallenge } from '../testing/challenge-utils';
import { CreateChallengePage } from './CreateChallengePage';

vi.mock('../data/challenges', () => ({
  createChallenge: vi.fn(),
}));

vi.mock('../data/tags', () => ({
  setTags: vi.fn(),
}));

import { createChallenge } from '../data/challenges';
import { setTags } from '../data/tags';

const createMock = vi.mocked(createChallenge);
const setTagsMock = vi.mocked(setTags);

beforeEach(() => {
  createMock.mockReset();
  createMock.mockResolvedValue({
    challengeId: 'ch-new',
    joinCode: 'BNG02026',
  });
  setTagsMock.mockReset();
  setTagsMock.mockResolvedValue({ tags: [] });
});

function renderPage() {
  const user = userEvent.setup();
  renderInChallenge(<CreateChallengePage />, { route: '/challenges/new' });
  return { user };
}

const name = () => screen.getByLabelText('Name');
const cap = () => screen.getByLabelText('Tags per book');
const create = () => screen.getByRole('button', { name: 'Create' });

async function loadPreset(user: ReturnType<typeof userEvent.setup>) {
  await user.selectOptions(
    screen.getByLabelText('Start from a preset'),
    'book-bingo-2026',
  );
}

describe('CreateChallengePage', () => {
  it('refuses a whitespace-only name', async () => {
    const { user } = renderPage();

    await user.type(name(), '   ');
    await user.click(create());

    expect(
      await screen.findByText('Give the challenge a name.'),
    ).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('refuses a tag cap below one', async () => {
    const { user } = renderPage();

    await user.type(name(), '2026 Book Bingo');
    await user.clear(cap());
    await user.type(cap(), '0');
    await user.click(create());

    expect(
      await screen.findByText(
        'The tag cap has to be a whole number of at least 1.',
      ),
    ).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('trims the name and sends the chosen engine', async () => {
    const { user } = renderPage();

    await user.type(name(), '  2026 Book Bingo  ');
    await user.click(create());

    expect(createMock).toHaveBeenCalledWith({
      name: '2026 Book Bingo',
      tagCap: 3,
      scoringEngine: 'SHIFTED_HARMONIC',
    });
  });

  it('creates a challenge with no tags, leaving them for the draft checklist', async () => {
    const { user } = renderPage();

    await user.type(name(), '2026 Book Bingo');
    await user.click(create());

    expect(createMock).toHaveBeenCalled();
    expect(setTagsMock).not.toHaveBeenCalled();
  });

  it('loads the 49-label preset and saves it against the new challenge', async () => {
    const { user } = renderPage();

    await user.type(name(), '2026 Book Bingo');
    await loadPreset(user);

    expect(screen.getByText('49 of 200')).toBeInTheDocument();

    await user.click(create());

    expect(setTagsMock).toHaveBeenCalledTimes(1);
    const [payload] = setTagsMock.mock.calls[0] ?? [];
    expect(payload?.challengeId).toBe('ch-new');
    expect(payload?.labels).toHaveLength(49);
    expect(payload?.labels[0]).toBe('unfinished reread');
  });

  it('adds a tag typed into the add field', async () => {
    const { user } = renderPage();

    await user.type(name(), '2026 Book Bingo');
    await user.clear(cap());
    await user.type(cap(), '2');
    await user.type(screen.getByLabelText('Add a tag'), 'translated{Enter}');
    await user.type(screen.getByLabelText('Add a tag'), 'debut{Enter}');
    await user.click(create());

    expect(setTagsMock).toHaveBeenCalledWith({
      challengeId: 'ch-new',
      labels: ['translated', 'debut'],
    });
  });

  it('does not submit the form when Enter adds a tag', async () => {
    const { user } = renderPage();

    // A cap of 1 and two tags: the form would otherwise submit cleanly, so a
    // create here would mean Enter reached the form rather than the field.
    await user.type(name(), '2026 Book Bingo');
    await user.clear(cap());
    await user.type(cap(), '1');
    await user.type(screen.getByLabelText('Add a tag'), 'translated{Enter}');
    await user.type(screen.getByLabelText('Add a tag'), 'debut{Enter}');

    expect(screen.getByText('2 of 200')).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('removes a tag from the list', async () => {
    const { user } = renderPage();

    await user.type(name(), '2026 Book Bingo');
    await user.type(screen.getByLabelText('Add a tag'), 'translated{Enter}');
    await user.type(screen.getByLabelText('Add a tag'), 'debut{Enter}');
    await user.click(screen.getByRole('button', { name: 'Remove debut' }));

    expect(screen.getByText('1 of 200')).toBeInTheDocument();
  });

  it('refuses two tags differing only in case', async () => {
    const { user } = renderPage();

    await user.type(name(), '2026 Book Bingo');
    await user.type(screen.getByLabelText('Add a tag'), 'Debut{Enter}');
    await user.type(screen.getByLabelText('Add a tag'), 'DEBUT{Enter}');

    expect(
      await screen.findByText(
        '“DEBUT” is listed twice. Tags differing only in case are the same tag.',
      ),
    ).toBeInTheDocument();

    await user.click(create());
    expect(createMock).not.toHaveBeenCalled();
  });

  it('refuses a cap above the number of tags listed', async () => {
    const { user } = renderPage();

    await user.type(name(), '2026 Book Bingo');
    await user.type(screen.getByLabelText('Add a tag'), 'translated{Enter}');
    await user.type(screen.getByLabelText('Add a tag'), 'debut{Enter}');
    await user.click(create());

    expect(
      await screen.findByText(
        'Tags per book cannot exceed the 2 tags you listed.',
      ),
    ).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('keeps the challenge when its tags fail to save', async () => {
    setTagsMock.mockRejectedValue(new Error('Something went wrong.'));
    const { user } = renderPage();

    await user.type(name(), '2026 Book Bingo');
    await loadPreset(user);
    await user.click(create());

    expect(
      await screen.findByText(
        'Challenge created, but its tags were not saved: Something went wrong.',
      ),
    ).toBeInTheDocument();
  });

  it('surfaces a failed create without calling setTags', async () => {
    createMock.mockRejectedValue(new Error('Could not reach the server.'));
    const { user } = renderPage();

    await user.type(name(), '2026 Book Bingo');
    await loadPreset(user);
    await user.click(create());

    expect(
      await screen.findByText('Could not reach the server.'),
    ).toBeInTheDocument();
    expect(setTagsMock).not.toHaveBeenCalled();
  });
});
