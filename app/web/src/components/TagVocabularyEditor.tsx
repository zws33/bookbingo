import { useId, useState } from 'react';
import {
  MAX_LABEL_LENGTH,
  MAX_TAGS,
  validateLabels,
} from '../challenge/challengeValidation';
import { TAG_PRESETS, findPreset } from '../challenge/tagPresets';
import { Button } from './ui/Button.js';
import { Input } from './ui/Input.js';
import { Label } from './ui/Label.js';

interface Props {
  labels: string[];
  onChange: (labels: string[]) => void;
  disabled?: boolean;
  /** Shown instead of the controls when the lifecycle has locked the set. */
  lockedReason?: string;
  /**
   * Distinguishes an empty list from one not yet read: without it a loading
   * editor says the challenge has no tags.
   */
  loading?: boolean;
}

/**
 * A line editor over `labels`, which the parent owns: the create page submits
 * them with the challenge, settings sends them through `setTags`. Validation
 * here mirrors the server's so a bad list fails before the call, and the same
 * check runs again on submit.
 */
export function TagVocabularyEditor({
  labels,
  onChange,
  disabled = false,
  lockedReason,
  loading = false,
}: Props) {
  const [draft, setDraft] = useState('');
  const presetId = useId();
  const addId = useId();

  const problem =
    loading || labels.length === 0 ? undefined : validateLabels(labels);
  const locked = disabled || loading || lockedReason !== undefined;

  const replaceAt = (index: number, label: string) => {
    onChange(labels.map((existing, at) => (at === index ? label : existing)));
  };

  const removeAt = (index: number) => {
    onChange(labels.filter((_unused, at) => at !== index));
  };

  const add = () => {
    const trimmed = draft.trim();
    if (trimmed.length === 0) return;
    onChange([...labels, trimmed]);
    setDraft('');
  };

  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium text-on-surface">Tags</h3>
        {!loading && (
          <p className="text-sm text-on-surface-variant">
            {labels.length} of {MAX_TAGS}
          </p>
        )}
      </div>
      <p className="mt-1 text-sm text-on-surface-variant">
        Every board tile, logged book and reading-list entry draws from this
        list. It locks once the challenge starts.
      </p>

      {lockedReason !== undefined && (
        <p className="mt-2 text-sm text-on-surface-variant">{lockedReason}</p>
      )}

      {!locked && (
        <div className="mt-4">
          <Label htmlFor={presetId}>Start from a preset</Label>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <select
              id={presetId}
              className="rounded-lg border border-outline bg-surface-container-lowest px-3 py-2 text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
              defaultValue=""
              onChange={(event) => {
                const preset = findPreset(event.target.value);
                if (preset) onChange([...preset.labels]);
                event.target.value = '';
              }}
            >
              <option value="" disabled>
                Choose a preset…
              </option>
              {TAG_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name} ({preset.labels.length})
                </option>
              ))}
            </select>
            {labels.length > 0 && (
              <Button
                variant="ghost"
                className="text-sm"
                onClick={() => onChange([])}
              >
                Clear all
              </Button>
            )}
          </div>
          <p className="mt-1 text-sm text-on-surface-variant">
            A preset replaces the whole list. Edit it freely afterwards.
          </p>
        </div>
      )}

      {labels.length === 0 ? (
        <p className="mt-4 rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3 text-sm text-on-surface-variant">
          {loading
            ? 'Loading the tags…'
            : 'No tags yet. Load a preset or add them one at a time.'}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-outline-variant rounded-lg border border-outline-variant">
          {labels.map((label, index) => (
            // The index is the identity: labels are not unique while being
            // edited, and a key on the text remounts the field on every
            // keystroke, taking focus with it.
            <li key={index} className="flex items-center gap-2 px-2 py-1.5">
              <span className="w-7 shrink-0 text-right text-xs text-on-surface-variant">
                {index + 1}
              </span>
              <Input
                aria-label={`Tag ${index + 1}`}
                value={label}
                maxLength={MAX_LABEL_LENGTH}
                disabled={locked}
                onChange={(event) => replaceAt(index, event.target.value)}
                className="border-transparent bg-transparent"
              />
              {!locked && (
                <Button
                  variant="ghost"
                  className="shrink-0 px-2 text-sm"
                  aria-label={`Remove ${label}`}
                  onClick={() => removeAt(index)}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {!locked && labels.length < MAX_TAGS && (
        <div className="mt-3">
          <Label htmlFor={addId}>Add a tag</Label>
          <div className="mt-1 flex items-center gap-2">
            <Input
              id={addId}
              value={draft}
              maxLength={MAX_LABEL_LENGTH}
              placeholder="translated to english"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  // The editor sits inside a form on the create page, where
                  // Enter would submit the challenge instead of the line.
                  event.preventDefault();
                  add();
                }
              }}
            />
            <Button
              variant="outline"
              className="shrink-0"
              disabled={draft.trim().length === 0}
              onClick={add}
            >
              Add
            </Button>
          </div>
        </div>
      )}

      {problem !== undefined && (
        <p className="mt-2 text-sm text-error">{problem}</p>
      )}
    </section>
  );
}
