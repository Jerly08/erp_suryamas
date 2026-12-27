'use client';

import React from 'react';
import { useTheme } from '@/contexts/SimpleThemeContext';
import { useTranslation } from '@/hooks/useTranslation';

interface SimpleThemeToggleProps {
  className?: string;
}

const SimpleThemeToggle: React.FC<SimpleThemeToggleProps> = ({ className = '' }) => {
  const { theme, toggleTheme, mounted } = useTheme();
  const { t } = useTranslation();

  const handleToggle = () => {
    toggleTheme();
  };

  const toggleLabel = theme === 'dark'
    ? t('common.theme.switchToLight')
    : t('common.theme.switchToDark');

  if (!mounted) {
    return (
      <button
        className={`btn btn-ghost ${className}`}
        disabled
      >
        🌙
      </button>
    );
  }

  return (
    <button
      onClick={handleToggle}
      className={`btn btn-ghost theme-toggle-icon ${className}`}
      title={toggleLabel}
      aria-label={toggleLabel}
    >
      {theme === 'dark' ? '🌞' : '🌙'}
    </button>
  );
};

export default SimpleThemeToggle;
