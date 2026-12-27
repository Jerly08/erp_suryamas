'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import idTranslations from '../translations/id.json';
import enTranslations from '../translations/en.json';
// Translation files updated: 2026-02-19

export type Language = 'id' | 'en';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string, interpolations?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

interface LanguageProviderProps {
  children: ReactNode;
}

// Pre-load all translations
const translationsMap = {
  id: idTranslations,
  en: enTranslations
};

const getTranslationValue = (source: unknown, key: string): unknown => {
  return key.split('.').reduce<unknown>((value, segment) => {
    if (value && typeof value === 'object' && segment in value) {
      return (value as Record<string, unknown>)[segment];
    }
    return undefined;
  }, source);
};

export const LanguageProvider: React.FC<LanguageProviderProps> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>('id');
  const [translations, setTranslations] = useState<any>(translationsMap['id']);

  // Load saved language preference from localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedLanguage = localStorage.getItem('preferredLanguage') as Language;
      if (savedLanguage && (savedLanguage === 'id' || savedLanguage === 'en')) {
        setLanguageState(savedLanguage);
        setTranslations(translationsMap[savedLanguage]);
      }
    }
  }, []);

  // Update translations when language changes
  useEffect(() => {
    setTranslations(translationsMap[language]);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    if (typeof window !== 'undefined') {
      localStorage.setItem('preferredLanguage', lang);
    }
  };

  // Translation function with interpolation support
  const t = (key: string, interpolations?: Record<string, string | number>): string => {
    const value = getTranslationValue(translations, key);
    const fallbackLanguage: Language = language === 'id' ? 'en' : 'id';
    const fallbackValue = getTranslationValue(translationsMap[fallbackLanguage], key);
    const result = typeof value === 'string'
      ? value
      : typeof fallbackValue === 'string'
        ? fallbackValue
        : key;

    if (result === key) {
      console.warn(`Translation not found for key: ${key}`);
    }

    // Apply interpolations if provided
    let translated = result;
    if (interpolations) {
      Object.entries(interpolations).forEach(([placeholder, replacement]) => {
        translated = translated.replace(new RegExp(`{{${placeholder}}}`, 'g'), String(replacement));
      });
    }

    return translated;
  };

  const value: LanguageContextType = {
    language,
    setLanguage,
    t
  };

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = (): LanguageContextType => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
