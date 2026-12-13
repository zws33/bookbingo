import { useState, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  validateLabels,
  validateName,
  validateTagCap,
} from '../challenge/challengeValidation';
import { createChallenge } from '../data/challenges';
import { setTags } from '../data/tags';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/ToastContext';
import { ScoringEngineSelect } from '../components/ScoringEngineSelect';
import { TagVocabularyEditor } from '../components/TagVocabularyEditor';
import { Button } from '../components/ui/Button.js';
import { Input } from '../components/ui/Input.js';
import { Label } from '../components/ui/Label.js';
import type { ScoringEngine } from '../types/challenges';

interface FieldErrors {
  nameError?: string;
  capError?: string;
  tagsError?: string;
}

type Validation =
  | { ok: true; name: string; tagCap: number; labels: string[] }
  | ({ ok: false } & FieldErrors);

function validate(name: string, tagCap: string, labels: string[]): Validation {
  const nameError = validateName(name);
  if (nameError) return { ok: false, nameError };

  const capError = validateTagCap(tagCap);
  if (capError) return { ok: false, capError };

  // An empty list is allowed here and nowhere else: the owner may create the
  // challenge first and fill the vocabulary from the draft checklist.
  const trimmed = labels.map((label) => label.trim());
  if (trimmed.length > 0) {
    const tagsError = validateLabels(trimmed);
    if (tagsError) return { ok: false, tagsError };

    const cap = Number(tagCap);
    if (cap > trimmed.length) {
      return {
        ok: false,
        capError: `Tags per book cannot exceed the ${trimmed.length} tags you listed.`,
      };
    }
  }

  return {
    ok: true,
    name: name.trim(),
    tagCap: Number(tagCap),
    labels: trimmed,
  };
}

export function CreateChallengePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showError, showSuccess } = useToast();
  const [name, setName] = useState('');
  const [tagCap, setTagCap] = useState('3');
  const [labels, setLabels] = useState<string[]>([]);
  const [engine, setEngine] = useState<ScoringEngine>('SHIFTED_HARMONIC');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    const result = validate(name, tagCap, labels);
    if (!result.ok) {
      setErrors(result);
      return;
    }

    setErrors({});
    setIsSubmitting(true);
    let challengeId: string;
    try {
      ({ challengeId } = await createChallenge({
        name: result.name,
        tagCap: result.tagCap,
        scoringEngine: engine,
      }));
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : 'Could not create the challenge.',
      );
      setIsSubmitting(false);
      return;
    }

    // A second call, because `createChallenge` writes no tags. The challenge
    // exists either way, so a failure here routes to it with an empty
    // vocabulary and the draft checklist says so — it does not strand the
    // owner on this form with a challenge already created.
    if (result.labels.length > 0) {
      try {
        await setTags({ challengeId, labels: result.labels });
      } catch (error) {
        showError(
          error instanceof Error
            ? `Challenge created, but its tags were not saved: ${error.message}`
            : 'Challenge created, but its tags were not saved.',
        );
      }
    }

    await queryClient.invalidateQueries({ queryKey: queryKeys.myChallenges });
    showSuccess('Challenge created. Invite players, then start it.');
    navigate(`/c/${challengeId}/settings`, { replace: true });
  };

  return (
    <div className="max-w-md">
      <h2 className="font-display text-headline-sm text-on-surface mb-1">
        Create a challenge
      </h2>
      <p className="text-body-sm text-on-surface-variant mb-6">
        You start as its owner. It stays in draft — invisible to scores and
        closed to readings — until you start it.
      </p>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="challenge-name">Name</Label>
          <Input
            id="challenge-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="2026 Book Bingo"
            error={errors.nameError}
            className="mt-1"
            autoFocus
          />
          {errors.nameError && (
            <p className="mt-1 text-body-sm text-error">{errors.nameError}</p>
          )}
        </div>

        <div>
          <Label htmlFor="challenge-tag-cap">Tags per book</Label>
          <Input
            id="challenge-tag-cap"
            type="number"
            min={1}
            value={tagCap}
            onChange={(event) => setTagCap(event.target.value)}
            error={errors.capError}
            className="mt-1"
          />
          <p className="mt-1 text-body-sm text-on-surface-variant">
            Scores depend on this, so it locks once the challenge starts.
          </p>
          {errors.capError && (
            <p className="mt-1 text-body-sm text-error">{errors.capError}</p>
          )}
        </div>

        <ScoringEngineSelect
          id="challenge-engine"
          value={engine}
          onChange={setEngine}
        />

        <div className="border-t border-outline-variant pt-4">
          <TagVocabularyEditor labels={labels} onChange={setLabels} />
          {errors.tagsError && (
            <p className="mt-1 text-sm text-error">{errors.tagsError}</p>
          )}
          <p className="mt-2 text-sm text-on-surface-variant">
            You can leave this empty and fill it in before you start.
          </p>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <Button type="submit" loading={isSubmitting}>
            Create
          </Button>
          <Link
            to="/challenges"
            className="text-body-sm text-on-surface-variant hover:text-on-surface"
          >
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
