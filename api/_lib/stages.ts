export const STAGES = ['yangi', 'qongiroq', 'sinov', 'keldi', 'yozildi', 'rad'] as const;

export type Stage = (typeof STAGES)[number];

export const STAGE_BUTTON: Record<Stage, string> = {
  // `yangi` has no button; its label only names the stage.
  yangi: '🆕 Yangi',
  qongiroq: "📞 Qo'ng'iroq qilindi",
  sinov: '🗓 Sinov darsiga yozildi',
  keldi: '✅ Keldi',
  yozildi: "🎓 O'qishga yozildi",
  rad: '✖️ Rad',
};

/** Position in the funnel. `rad` is outside it. */
export const STAGE_ORDER: Record<Stage, number> = {
  yangi: 0,
  qongiroq: 1,
  sinov: 2,
  keldi: 3,
  yozildi: 4,
  rad: -1,
};

export function isStage(x: unknown): x is Stage {
  return (STAGES as readonly unknown[]).includes(x);
}

export const COURSES: Record<string, string> = {
  cyber: 'Kiber Xavfsizlik',
  web: 'Web dasturlash',
  itkids: 'IT Kids',
  ai: "AI (Sun'iy intellekt)",
  bilmayman: 'Maslahat kerak',
};

export const SOURCES: Record<string, string> = {
  instagram: 'Instagram',
  telegram: 'Telegram',
  tanish: 'Tanish-bilish',
  google: 'Google',
  boshqa: 'Boshqa',
};
