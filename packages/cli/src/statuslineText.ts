/**
 * Message catalog of `ctxmedic statusline` (ADR-050). It lives apart from `@ctxmedic/clinical`'s catalogs because
 * loading those pulls in every package, which breaks the statusline's 100 ms budget. Same rule: one entry per language.
 */
export const statuslineText = {
  en: {
    noCheckup: "🩺 no checkup yet: ctxmedic checkup",
    urgent: (n: number) => `${n} urgent`,
    today: (usd: string) => `today ${usd}`,
  },
};
export type StatuslineLang = keyof typeof statuslineText;
