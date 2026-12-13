import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInChallenge } from '../testing/challenge-utils';
import { makeDetail, makeSummary } from '../testing/challengeFixtures';
import type { ChallengeStatus, MemberRole } from '../types/challenges';
import { ChallengeSettingsPage } from './ChallengeSettingsPage';

vi.mock('../data/challenges', () => ({
  getChallenge: vi.fn(),
  updateChallengeConfig: vi.fn(),
  setChallengeScoringEngine: vi.fn(),
  setChallengeStatus: vi.fn(),
  deleteChallenge: vi.fn(),
}));

vi.mock('../data/tags', () => ({
  listTags: vi.fn(),
  setTags: vi.fn(),
}));

import {
  deleteChallenge,
  getChallenge,
  setChallengeScoringEngine,
  setChallengeStatus,
  updateChallengeConfig,
} from '../data/challenges';
import { listTags, setTags } from '../data/tags';

const updateMock = vi.mocked(updateChallengeConfig);
const statusMock = vi.mocked(setChallengeStatus);
const deleteMock = vi.mocked(deleteChallenge);
const getMock = vi.mocked(getChallenge);
const engineMock = vi.mocked(setChallengeScoringEngine);
const listTagsMock = vi.mocked(listTags);
const setTagsMock = vi.mocked(setTags);

/** Three saved tags, so a cap of 3 clears the activation guard. */
const SAVED = ['Debut', 'Mystery', 'Translated'];

const tagsOf = (labels: string[]) => ({
  tags: labels.map((label, index) => ({ id: `tag-${index + 1}`, label })),
});

beforeEach(() => {
  updateMock.mockReset();
  updateMock.mockResolvedValue(undefined);
  statusMock.mockReset();
  statusMock.mockResolvedValue(undefined);
  deleteMock.mockReset();
  deleteMock.mockResolvedValue(undefined);
  engineMock.mockReset();
  engineMock.mockResolvedValue(undefined);
  getMock.mockReset();
  getMock.mockResolvedValue(makeDetail());
  listTagsMock.mockReset();
  listTagsMock.mockResolvedValue(tagsOf(SAVED));
  setTagsMock.mockReset();
  setTagsMock.mockResolvedValue(tagsOf(SAVED));
});

function renderSettings(
  status: ChallengeStatus,
  role: MemberRole = 'admin',
  tagCap = 3,
) {
  const active = makeSummary(
    { id: 'ch-main', name: '2026 Book Bingo', tagCap, status },
    { role },
  );
  getMock.mockResolvedValue(makeDetail({ challenge: active.challenge }));
  const user = userEvent.setup();
  renderInChallenge(<ChallengeSettingsPage />, {
    challenges: [active],
    active,
  });
  return { user };
}

const name = () => screen.getByLabelText('Name');
const cap = () => screen.getByLabelText('Tags per book');
const save = () => screen.getByRole('button', { name: 'Save changes' });
const saveTags = () => screen.getByRole('button', { name: 'Save tags' });

describe('ChallengeSettingsPage', () => {
  it('leaves both fields editable while the challenge is a draft', () => {
    renderSettings('draft');

    expect(name()).toBeEnabled();
    expect(cap()).toBeEnabled();
  });

  it('locks the tag cap once the challenge starts but keeps the name editable', () => {
    renderSettings('active');

    expect(name()).toBeEnabled();
    expect(cap()).toBeDisabled();
    expect(
      screen.getByText(
        'Scores already depend on the cap, so it is locked once the challenge starts.',
      ),
    ).toBeInTheDocument();
  });

  it('locks both fields on a finished challenge', () => {
    renderSettings('complete');

    expect(name()).toBeDisabled();
    expect(cap()).toBeDisabled();
  });

  it('locks both fields for a plain member', () => {
    renderSettings('draft', 'member');

    expect(name()).toBeDisabled();
    expect(cap()).toBeDisabled();
  });

  it('disables saving until something changes', async () => {
    const { user } = renderSettings('draft');
    expect(save()).toBeDisabled();

    await user.type(name(), '!');

    expect(save()).toBeEnabled();
  });

  it('sends only the changed field, trimmed', async () => {
    const { user } = renderSettings('active');

    await user.clear(name());
    await user.type(name(), '  2027 Book Bingo  ');
    await user.click(save());

    expect(updateMock).toHaveBeenCalledWith({
      challengeId: 'ch-main',
      name: '2027 Book Bingo',
    });
  });

  it('refuses an empty name without calling the server', async () => {
    const { user } = renderSettings('active');

    await user.clear(name());
    await user.type(name(), '   ');
    await user.click(save());

    expect(
      await screen.findByText('A name is 1 to 100 characters.'),
    ).toBeInTheDocument();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('offers a finished challenge no further step, but still a delete', () => {
    renderSettings('complete', 'owner');

    expect(screen.queryByText('Lifecycle')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Delete challenge' }),
    ).toBeInTheDocument();
  });

  it('keeps delete away from an admin', () => {
    renderSettings('draft', 'admin');

    expect(
      screen.queryByRole('button', { name: 'Delete challenge' }),
    ).not.toBeInTheDocument();
  });

  it('asks for the next status when finishing an active challenge', async () => {
    const { user } = renderSettings('active', 'owner');

    await user.click(screen.getByRole('button', { name: 'Finish challenge' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Finish challenge',
      }),
    );

    expect(statusMock).toHaveBeenCalledWith({
      challengeId: 'ch-main',
      status: 'complete',
    });
    expect(await screen.findByText('Challenge finished.')).toBeInTheDocument();
  });

  it('deletes only after the confirmation is accepted', async () => {
    const { user } = renderSettings('active', 'owner');

    await user.click(screen.getByRole('button', { name: 'Delete challenge' }));
    expect(deleteMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(deleteMock).toHaveBeenCalledWith({ challengeId: 'ch-main' });
  });

  it('surfaces the refusal when a challenge still holds books', async () => {
    deleteMock.mockRejectedValue(
      new Error('Delete the books in this challenge first.'),
    );
    const { user } = renderSettings('active', 'owner');

    await user.click(screen.getByRole('button', { name: 'Delete challenge' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(
      await screen.findByText('Delete the books in this challenge first.'),
    ).toBeInTheDocument();
  });
});

describe('ChallengeSettingsPage tag vocabulary', () => {
  it('loads the saved vocabulary into the editor', async () => {
    renderSettings('draft');

    expect(await screen.findByDisplayValue('Debut')).toBeInTheDocument();
    expect(screen.getByText('3 of 200')).toBeInTheDocument();
  });

  it('disables saving tags until the list changes', async () => {
    const { user } = renderSettings('draft');
    await screen.findByDisplayValue('Debut');

    expect(saveTags()).toBeDisabled();

    await user.type(screen.getByLabelText('Add a tag'), 'Poetry{Enter}');

    expect(saveTags()).toBeEnabled();
  });

  it('sends the whole list, trimmed, on save', async () => {
    const { user } = renderSettings('draft');
    await screen.findByDisplayValue('Debut');

    await user.type(screen.getByLabelText('Add a tag'), '  Poetry  {Enter}');
    await user.click(saveTags());

    expect(setTagsMock).toHaveBeenCalledWith({
      challengeId: 'ch-main',
      labels: [...SAVED, 'Poetry'],
    });
    expect(await screen.findByText('Tags saved.')).toBeInTheDocument();
  });

  it('discards local edits back to what is saved', async () => {
    const { user } = renderSettings('draft');
    await screen.findByDisplayValue('Debut');

    await user.type(screen.getByLabelText('Add a tag'), 'Poetry{Enter}');
    expect(screen.getByText('4 of 200')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Discard' }));

    expect(screen.getByText('3 of 200')).toBeInTheDocument();
  });

  it('refuses a list below the floor without calling the server', async () => {
    const { user } = renderSettings('draft');
    await screen.findByDisplayValue('Debut');

    for (const label of SAVED.slice(1)) {
      await user.click(screen.getByRole('button', { name: `Remove ${label}` }));
    }
    await user.click(saveTags());

    // Twice over: under the editor as the list is typed, and in the toast the
    // blocked save raised.
    expect(
      await screen.findAllByText('A challenge needs at least 2 tags.'),
    ).toHaveLength(2);
    expect(setTagsMock).not.toHaveBeenCalled();
  });

  it('replaces the whole list from a preset', async () => {
    const { user } = renderSettings('draft');
    await screen.findByDisplayValue('Debut');

    await user.selectOptions(
      screen.getByLabelText('Start from a preset'),
      'book-bingo-2026',
    );

    expect(screen.getByText('49 of 200')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Debut')).not.toBeInTheDocument();
  });

  it('is read-only once the challenge is active, with no save button', async () => {
    renderSettings('active');
    await screen.findByDisplayValue('Debut');

    expect(screen.getByLabelText('Tag 1')).toBeDisabled();
    expect(
      screen.queryByLabelText('Start from a preset'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Save tags' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Scores already depend on the tag set, so it is locked once the challenge starts.',
      ),
    ).toBeInTheDocument();
  });

  it('surfaces a refusal from the server', async () => {
    setTagsMock.mockRejectedValue(
      new Error('That tag cannot be deleted while readings are logged.'),
    );
    const { user } = renderSettings('draft');
    await screen.findByDisplayValue('Debut');

    await user.type(screen.getByLabelText('Add a tag'), 'Poetry{Enter}');
    await user.click(saveTags());

    expect(
      await screen.findByText(
        'That tag cannot be deleted while readings are logged.',
      ),
    ).toBeInTheDocument();
  });
});

describe('ChallengeSettingsPage scoring engine', () => {
  it('shows the engine the server resolved', async () => {
    renderSettings('draft');

    expect(await screen.findByLabelText('Scoring')).toHaveValue(
      'SHIFTED_HARMONIC',
    );
  });

  it('disables saving the engine until it changes', async () => {
    renderSettings('draft');
    await screen.findByLabelText('Scoring');

    expect(screen.getByRole('button', { name: 'Save scoring' })).toBeDisabled();
  });

  it('is read-only once the challenge is active', async () => {
    renderSettings('active');

    expect(await screen.findByLabelText('Scoring')).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Save scoring' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Scores already depend on the engine, so it is locked once the challenge starts.',
      ),
    ).toBeInTheDocument();
  });
});

describe('ChallengeSettingsPage draft checklist', () => {
  it('is mounted only while the challenge is a draft', async () => {
    renderSettings('draft');
    expect(await screen.findByText('Before you start')).toBeInTheDocument();
  });

  it('is absent once the challenge is active', () => {
    renderSettings('active');
    expect(screen.queryByText('Before you start')).not.toBeInTheDocument();
  });

  it('reports the saved tag count and the join code', async () => {
    renderSettings('draft', 'owner');

    expect(await screen.findByText('3 tags saved.')).toBeInTheDocument();
    expect(screen.getByText('BNG0 2026')).toBeInTheDocument();
  });

  it('offers an owner the start button once the vocabulary allows it', async () => {
    const { user } = renderSettings('draft', 'owner');

    // The button renders disabled until the tag count has loaded.
    await screen.findByText('3 tags saved.');
    const start = screen.getByRole('button', { name: 'Start challenge' });
    expect(start).toBeEnabled();

    await user.click(start);
    expect(statusMock).not.toHaveBeenCalled();

    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Start challenge',
      }),
    );

    expect(statusMock).toHaveBeenCalledWith({
      challengeId: 'ch-main',
      status: 'active',
    });
    expect(await screen.findByText('Challenge started.')).toBeInTheDocument();
  });

  it('refuses to start a challenge below the tag floor, and says why', async () => {
    listTagsMock.mockResolvedValue(tagsOf(['Debut']));
    renderSettings('draft', 'owner', 1);

    expect(
      await screen.findByText(
        'Add at least 2 tags first — this challenge has 1.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Start challenge' }),
    ).toBeDisabled();
  });

  it('refuses to start a challenge whose cap exceeds its vocabulary', async () => {
    renderSettings('draft', 'owner', 4);

    expect(
      await screen.findByText(
        'Tags per book is 4, but the vocabulary holds only 3 tags.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Start challenge' }),
    ).toBeDisabled();
  });

  it('keeps the start button away from an admin', async () => {
    renderSettings('draft', 'admin');
    await screen.findByText('3 tags saved.');

    expect(
      screen.queryByRole('button', { name: 'Start challenge' }),
    ).not.toBeInTheDocument();
  });
});
