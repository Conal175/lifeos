import { describe, expect, it } from 'vitest';
import { AI_MODELS, DEFAULT_AI_PREFERENCES, DEFAULT_AI_WRITE_ACCESS, MAX_AI_INSTRUCTIONS, aiModelName, aiThinkingOptions, normalizeAiDataAccess, normalizeAiModel, normalizeAiPreferences, normalizeAiWriteAccess, sameAiWriteAccess, validateAiPreferences } from '../shared/ai-settings';

describe('AI preferences', () => {
  it('uses safe defaults and normalizes user model IDs', () => {
    expect(validateAiPreferences(undefined)).toEqual(DEFAULT_AI_PREFERENCES);
    expect(normalizeAiModel(' models/gemini-helium ')).toBe('gemini-helium');
    expect(normalizeAiModel('default')).toBe('default');
    expect(normalizeAiModel('https://example.test/model')).toBeNull();
    expect(normalizeAiModel('other-model')).toBeNull();
    expect(aiModelName('default')).toBe('Gemini 3.5 Flash-Lite');
  });

  it('validates settings and bounds custom instructions', () => {
    expect(validateAiPreferences({ model: 'gemini-3.8-flash', thinking: 'minimal' })).toBeNull();
    expect(validateAiPreferences({ customInstructions: 'a'.repeat(MAX_AI_INSTRUCTIONS + 1) })).toBeNull();
    expect(validateAiPreferences({ tone: 'invalid' })).toBeNull();
    expect(validateAiPreferences({ askQuestions: 'true' })).toBeNull();
    expect(normalizeAiPreferences({ model: 'invalid' })).toEqual(DEFAULT_AI_PREFERENCES);
    expect(validateAiPreferences({ model: 'gemini-helium', thinking: 'minimal', customInstructions: '  Prefer VND.  ' })).toMatchObject({ model: 'gemini-helium', thinking: 'minimal', customInstructions: 'Prefer VND.' });
  });

  it('keeps personal data access off unless a supported explicit consent is stored', () => {
    expect(normalizeAiDataAccess(undefined)).toBe('off');
    expect(normalizeAiDataAccess(true)).toBe('off');
    expect(normalizeAiDataAccess('unknown')).toBe('off');
    expect(normalizeAiDataAccess('all')).toBe('all');
    expect(normalizeAiDataAccess('all_including_locked')).toBe('all_including_locked');
  });

  it('separates write access from read access and keeps sensitive groups off by default', () => {
    expect(normalizeAiWriteAccess(undefined)).toEqual(DEFAULT_AI_WRITE_ACCESS);
    expect(normalizeAiWriteAccess({ journal: false, lockedJournal: true, finance: 'true', tasks: false })).toEqual({ ...DEFAULT_AI_WRITE_ACCESS, tasks: false, journal: false, lockedJournal: false, finance: false });
    expect(sameAiWriteAccess(normalizeAiWriteAccess({ finance: true }), { ...DEFAULT_AI_WRITE_ACCESS, finance: true })).toBe(true);
    expect(normalizeAiDataAccess(undefined)).toBe('off');
  });

  it('offers model-specific thinking levels and keeps unknown models on auto', () => {
    expect(aiThinkingOptions('gemini-3.8-flash')).not.toContain('minimal');
    expect(aiThinkingOptions('gemini-3.5-flash-lite')).toContain('minimal');
    expect(aiThinkingOptions('gemini-helium')).toContain('minimal');
    expect(aiThinkingOptions('gemini-custom')).toEqual(['auto']);
    expect(AI_MODELS.some(option => option.id === 'gemini-3.5-flash-lite')).toBe(true);
  });
});
