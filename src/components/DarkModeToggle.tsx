import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

interface DarkModeToggleProps {
  className?: string;
  showLabel?: boolean;
}

function getInitialDarkPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = localStorage.getItem('darkMode');
    if (saved !== null) return saved === 'true';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export const DarkModeToggle: React.FC<DarkModeToggleProps> = ({
  className = '',
  showLabel = false,
}) => {
  const [isDark, setIsDark] = useState<boolean>(getInitialDarkPreference);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('darkMode', String(isDark));
    } catch {
      // Ignore storage quota errors
    }
    window.dispatchEvent(new CustomEvent('angia-theme-change', { detail: { isDark } }));
  }, [isDark]);

  return (
    <button
      type="button"
      onClick={() => setIsDark((prev) => !prev)}
      aria-label={isDark ? 'Chuyển sang giao diện Sáng (Trắng)' : 'Chuyển sang giao diện Tối (Dark mode)'}
      title={isDark ? 'Giao diện Sáng' : 'Dark mode'}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${className}`}
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-[#D4A853]" />
      ) : (
        <Moon className="w-4 h-4 text-slate-700" />
      )}
      {showLabel && <span>{isDark ? 'Sáng' : 'Tối'}</span>}
    </button>
  );
};
