"use client";

import { FormEvent, useId, useState } from "react";
import { FpButton } from "@/components/ui/FpButton";
import { teamTextInputClassName } from "@/components/team/styles";
import { SegmentedChoice } from "@/components/ui/primitives/SegmentedChoice";
import { ALL_SPORTS, DEFAULT_SPORT, type Sport } from "@/domain/sport";

interface TeamNameFormProps {
  initialValue?: string;
  mode: "create" | "edit";
  label: string;
  placeholder: string;
  submitLabel: string;
  cancelLabel?: string;
  validationMessage: string;
  /** SPORT-01: with `sportChoice`, the second argument is the chosen sport. */
  onSubmit: (name: string, sport: Sport) => void | boolean | Promise<void | boolean>;
  onCancel?: () => void;
  /** SPORT-01: create forms ask for the sport (football preselected). */
  sportChoice?: { label: string; optionLabels: Record<Sport, string> };
  /** SPORT-01: the sport the choice starts at (an edit form: the team's own). */
  initialSport?: Sport;
}

export function TeamNameForm({
  initialValue = "",
  mode,
  label,
  placeholder,
  submitLabel,
  cancelLabel,
  validationMessage,
  onSubmit,
  onCancel,
  sportChoice,
  initialSport = DEFAULT_SPORT,
}: TeamNameFormProps) {
  const [name, setName] = useState(initialValue);
  const [sport, setSport] = useState<Sport>(initialSport);
  const [error, setError] = useState<string | null>(null);
  // Create and rename forms can be on the page at once; ids must stay unique.
  const inputId = useId();
  const errorId = useId();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const trimmedName = name.trim();

    if (!trimmedName) {
      setError(validationMessage);
      return;
    }

    setError(null);
    // A create that fails (it returns false) keeps the name and the sport,
    // so the coach can try again without typing it all again.
    const result = await onSubmit(trimmedName, sport);

    if (mode === "create" && result !== false) {
      setName("");
      setSport(initialSport);
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <label className="sr-only" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        value={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => {
          setName(event.target.value);
          if (error) {
            setError(null);
          }
        }}
        placeholder={placeholder}
        className={teamTextInputClassName}
      />
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-fp-danger-text">
          {error}
        </p>
      ) : null}
      {sportChoice ? (
        <SegmentedChoice<Sport>
          label={sportChoice.label}
          options={ALL_SPORTS.map((value) => ({ value, label: sportChoice.optionLabels[value] }))}
          value={sport}
          onValueChange={setSport}
          testId="team-sport-choice"
        />
      ) : null}
      <div className="flex items-center gap-2">
        <FpButton type="submit" variant="primary" size="md" className="tap-target">
          {submitLabel}
        </FpButton>
        {onCancel && cancelLabel && (
          <FpButton
            type="button"
            variant="ghost"
            size="md"
            className="tap-target"
            onClick={onCancel}
          >
            {cancelLabel}
          </FpButton>
        )}
      </div>
    </form>
  );
}
