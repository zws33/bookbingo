import { SCORING_ENGINES, type ScoringEngine } from '../types/challenges';
import { Label } from './ui/Label.js';

/**
 * Display names for the registered engines. Exhaustive over `SCORING_ENGINES`,
 * so adding an engine without a name fails to compile.
 */
const ENGINE_NAMES: Record<ScoringEngine, string> = {
  SHIFTED_HARMONIC: 'Shifted harmonic',
};

const ENGINE_HINT =
  'How variety and volume are weighed against each other. Scores depend on it, so it locks once the challenge starts.';

interface Props {
  id: string;
  value: ScoringEngine;
  onChange: (engine: ScoringEngine) => void;
  disabled?: boolean;
  lockedReason?: string;
}

export function ScoringEngineSelect({
  id,
  value,
  onChange,
  disabled = false,
  lockedReason,
}: Props) {
  const locked = disabled || lockedReason !== undefined;

  return (
    <div>
      <Label htmlFor={id}>Scoring</Label>
      <select
        id={id}
        value={value}
        disabled={locked}
        onChange={(event) => onChange(event.target.value as ScoringEngine)}
        className="mt-1 w-full rounded-lg border border-outline bg-surface-container-lowest px-3 py-2 text-on-surface focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
      >
        {SCORING_ENGINES.map((engine) => (
          <option key={engine} value={engine}>
            {ENGINE_NAMES[engine]}
          </option>
        ))}
      </select>
      <p className="mt-1 text-sm text-on-surface-variant">
        {lockedReason ?? ENGINE_HINT}
      </p>
    </div>
  );
}
