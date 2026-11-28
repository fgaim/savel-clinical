/** Draft registers and translation languages (E144), shared by the pipeline and the UI. */
export const TONES = { DIPLOMATIC: 'Diplomatic / legal', ACADEMIC: 'Academic / data', SOCIAL: 'Concise social' } as const;
export type Tone = keyof typeof TONES;
export const LANGUAGES = { ti: 'Tigrinya', am: 'Amharic', ar: 'Arabic', en: 'English' } as const;
export type Language = keyof typeof LANGUAGES;
