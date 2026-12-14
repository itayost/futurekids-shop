import type { ReactNode } from 'react';

interface EditorFieldProps {
  /** The id of the control the label belongs to. */
  controlId: string;
  label: string;
  /** Id that the control points to with aria-describedby when there are problems. */
  problemsId?: string;
  problems: string[];
  hint?: ReactNode;
  children: ReactNode;
}

/** A labelled control with its problems underneath, tied to it by problemsId. */
export function EditorField({ controlId, label, problemsId, problems, hint, children }: EditorFieldProps) {
  return (
    <div className="space-y-1">
      <label htmlFor={controlId} className="block font-black">
        {label}
      </label>
      {children}
      {hint}
      {problems.length > 0 && problemsId && (
        <div id={problemsId} className="space-y-0.5">
          {problems.map((text) => (
            <p key={text} className="text-sm font-bold text-red-600">
              {text}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
