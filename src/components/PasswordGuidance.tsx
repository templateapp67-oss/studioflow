import { passwordMinimum } from '../lib/ownerSignupPassword';

type PasswordGuidanceProps = { passwordLength: number };

export function PasswordGuidance({ passwordLength }: PasswordGuidanceProps) {
  return (
    <div className="mt-2 space-y-1 text-xs leading-relaxed text-slate-600">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="font-semibold text-slate-700">8-character minimum:</span>
        <span data-testid="auth-password-count">{passwordLength} / {passwordMinimum} characters minimum</span>
      </div>
      <p>Use 8 or more characters. Combine uppercase and lowercase letters, numbers, and a symbol.</p>
      <p>Examples: Cedar#48 · Moon!7Rx</p>
    </div>
  );
}
