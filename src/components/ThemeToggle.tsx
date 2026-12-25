import React from 'react';
import { Moon, Sun } from 'lucide-react';

interface ThemeToggleProps {
  isDark: boolean;
  onToggle: () => void;
  className?: string;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  isDark,
  onToggle,
  className = '',
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={onToggle}
      className={`relative inline-flex h-8 w-[58px] shrink-0 items-center rounded-full border transition-colors duration-300 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#b8004d] focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#0f1320] ${
        isDark
          ? 'bg-[#1f2540] border-white/15'
          : 'bg-[#eef0f7] border-[#d9deec]'
      } ${className}`}
    >
      <span className="sr-only">{isDark ? 'Light mode' : 'Dark mode'}</span>

      {/* Background track icons */}
      <Sun
        className={`absolute left-1.5 h-3.5 w-3.5 transition-opacity duration-300 ${
          isDark ? 'opacity-45 text-slate-400' : 'opacity-0 text-amber-500'
        }`}
        aria-hidden="true"
      />
      <Moon
        className={`absolute right-1.5 h-3.5 w-3.5 transition-opacity duration-300 ${
          isDark ? 'opacity-0 text-indigo-300' : 'opacity-45 text-slate-500'
        }`}
        aria-hidden="true"
      />

      {/* Sliding knob */}
      <span
        className={`pointer-events-none inline-flex h-6 w-6 items-center justify-center rounded-full shadow-sm transition-all duration-300 ease-out ${
          isDark
            ? 'translate-x-[30px] bg-[#0c0f1a] text-indigo-300 ring-1 ring-white/15'
            : 'translate-x-1 bg-white text-amber-500 ring-1 ring-black/5'
        }`}
      >
        {isDark ? (
          <Moon className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Sun className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </span>
    </button>
  );
};
