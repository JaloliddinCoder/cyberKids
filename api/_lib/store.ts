import type { Stage } from './stages.js';
import type { Lead, StageEvent } from './types.js';
import type { LeadInput } from './validate.js';

export type LeadPatch = Partial<
  Pick<
    Lead,
    'stage' | 'stageChangedAt' | 'stageChangedBy' | 'telegramMessageId' | 'remindedAt' | 'note'
  >
>;

/** Handlers see storage only through this, so it can be moved without touching them. */
export interface LeadStore {
  appendLead(input: LeadInput, createdAt: Date, stage: Stage): Promise<Lead>;
  getLead(id: number): Promise<Lead | null>;
  /**
   * Keys left out or `undefined` stay as they are; `null` clears the field.
   * Rejects with `lead <id> not found` if there is no such lead.
   */
  updateLead(id: number, patch: LeadPatch): Promise<void>;
  appendEvent(event: StageEvent): Promise<void>;
  listLeads(): Promise<Lead[]>;
  listEvents(): Promise<StageEvent[]>;
}

export const isLeadId = (id: number): boolean => Number.isSafeInteger(id) && id > 0;

export const leadNotFound = (id: number): Error => new Error(`lead ${id} not found`);

// A Record, so that adding a key to LeadPatch without listing it here does not compile.
const PATCHABLE: Record<keyof LeadPatch, true> = {
  stage: true,
  stageChangedAt: true,
  stageChangedBy: true,
  telegramMessageId: true,
  remindedAt: true,
  note: true,
};

/** The fields a patch really changes: only updatable keys that carry a value or `null`. */
export function patchEntries(patch: LeadPatch): [keyof LeadPatch, Date | string | number | null][] {
  return (Object.keys(PATCHABLE) as (keyof LeadPatch)[]).flatMap((key) => {
    const value = patch[key];
    return value === undefined ? [] : [[key, value]];
  });
}

/** In-memory fake for handler tests. Everything goes in and out as a copy. */
export class MemoryStore implements LeadStore {
  #leads: Lead[] = [];
  #events: StageEvent[] = [];

  async appendLead(input: LeadInput, createdAt: Date, stage: Stage): Promise<Lead> {
    const lead: Lead = structuredClone({
      ...input,
      id: this.#leads.length + 1,
      createdAt,
      stage,
      stageChangedAt: null,
      stageChangedBy: '',
      telegramMessageId: null,
      remindedAt: null,
      note: '',
    });
    this.#leads.push(lead);
    return structuredClone(lead);
  }

  async getLead(id: number): Promise<Lead | null> {
    return structuredClone(this.#leads.find((lead) => lead.id === id) ?? null);
  }

  async updateLead(id: number, patch: LeadPatch): Promise<void> {
    if (!isLeadId(id)) throw new Error('invalid lead id');
    const lead = this.#leads.find((item) => item.id === id);
    if (!lead) throw leadNotFound(id);
    Object.assign(lead, structuredClone(Object.fromEntries(patchEntries(patch))));
  }

  async appendEvent(event: StageEvent): Promise<void> {
    this.#events.push(structuredClone(event));
  }

  async listLeads(): Promise<Lead[]> {
    return structuredClone(this.#leads);
  }

  async listEvents(): Promise<StageEvent[]> {
    return structuredClone(this.#events);
  }
}
