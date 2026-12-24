import type { Stage } from './stages.js';
import type { LeadInput } from './validate.js';

export type Lead = LeadInput & {
  id: number;
  createdAt: Date;
  stage: Stage;
  stageChangedAt: Date | null;
  stageChangedBy: string;
  telegramMessageId: number | null;
  remindedAt: Date | null;
  note: string;
};

export type StageEvent = {
  leadId: number;
  at: Date;
  from: Stage | null;
  to: Stage;
  by: string;
};

export type InlineKeyboard = {
  inline_keyboard: { text: string; callback_data: string }[][];
};
