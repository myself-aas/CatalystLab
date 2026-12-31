import type { CompilerQuestion } from '../../agents/compiler';

/**
 * Clarifying-question form shared by the prompt-create and conversation
 * panels (Plan 03). Each question renders as a labelled select; Continue
 * stays disabled until every question has an answer.
 */
export function CompilerQuestions({
  questions,
  answers,
  onAnswer,
  onContinue,
  continueDisabled,
  className = 'studio-prompt-questions',
}: {
  questions: CompilerQuestion[];
  answers: Record<string, string>;
  onAnswer: (id: string, value: string) => void;
  onContinue: () => void;
  continueDisabled: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      {questions.map((question) => (
        <div className="studio-field" key={question.id}>
          <label htmlFor={`studio-compiler-q-${question.id}`}>{question.text}</label>
          <select
            id={`studio-compiler-q-${question.id}`}
            aria-label={question.text}
            value={answers[question.id] ?? ''}
            onChange={(event) => onAnswer(question.id, event.target.value)}
          >
            <option value="">Choose…</option>
            {question.options.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>
      ))}
      <button type="button" disabled={continueDisabled} onClick={onContinue}>
        Continue
      </button>
    </div>
  );
}
