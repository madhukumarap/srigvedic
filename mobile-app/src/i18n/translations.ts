import { Language } from '../types';
export const translate = (lang: Language, en: string, kn: string) => (lang === 'kn' ? kn : en);
