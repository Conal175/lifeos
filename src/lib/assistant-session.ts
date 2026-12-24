import { useSyncExternalStore } from 'react';
import { AI_ACTIVE_OPERATION_TYPES, aiOperationSensitive, type AiOperation } from '../../shared/ai-operations';
import { DEFAULT_GEMINI_MODEL } from '../../shared/ai-settings';
import type { AiOperationOutcome } from '../utils/ai-operations';
import type { AiContextSummary, ChatMessage } from './ai';

export interface OperationHistory { id: number; items: { type: AiOperation['type']; status: 'proposed' | 'dismissed' | AiOperationOutcome['status'] }[] }
export interface AssistantOperationPanelState {
  drafts: AiOperation[];
  selected: number[];
  acknowledged: number[];
  expanded: number[];
  outcomes: Record<number, AiOperationOutcome>;
  notice: string;
  error: string;
  saving: boolean;
  lastTaskTitles: Record<number, string>;
  manualTaskRefs: number[];
}
export interface AssistantSessionState {
  conversationId: string;
  messages: ChatMessage[];
  input: string;
  loading: boolean;
  requestId: string | null;
  error: string;
  status: 'checking' | 'ready' | 'missing' | 'error';
  statusError: string;
  defaultModel: string;
  retryable: boolean;
  timedOut: boolean;
  oneOffModel: string | null;
  usePersonalData: boolean;
  consentBusy: boolean;
  consentError: string;
  contextSummary: AiContextSummary | null;
  operations: AiOperation[];
  operationVersion: number;
  operationHistory: OperationHistory[];
  panel: AssistantOperationPanelState | null;
}

// The in-memory store survives route unmounts; sessionStorage restores this tab, and BroadcastChannel shares live tabs for the same account.
const PREFIX = 'lifeos:assistant:v1:';
const stores = new Map<string, AssistantSessionStore>();
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export const assistantRequestId = () => typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const id = assistantRequestId;
const owner = (userId?: string) => userId || 'anonymous';
const key = (userId: string) => `${PREFIX}${userId}`;
const indexes = (value: unknown, length: number): number[] => Array.isArray(value) ? [...new Set(value.filter((item): item is number => Number.isInteger(item) && item >= 0 && item < length))] : [];
const operation = (value: unknown): value is AiOperation => object(value) && typeof value.type === 'string' && AI_ACTIVE_OPERATION_TYPES.includes(value.type as AiOperation['type']);
const operations = (value: unknown): AiOperation[] => Array.isArray(value) ? value.filter(operation) : [];
const historyStatuses = new Set(['proposed', 'dismissed', 'ready', 'saved', 'skipped', 'error', 'permission']);
const outcomeStatuses = new Set(['ready', 'saved', 'skipped', 'error', 'permission']);

export function createAssistantSession(): AssistantSessionState {
  return { conversationId: id(), messages: [], input: '', loading: false, requestId: null, error: '', status: 'checking', statusError: '', defaultModel: DEFAULT_GEMINI_MODEL, retryable: false, timedOut: false, oneOffModel: null, usePersonalData: true, consentBusy: false, consentError: '', contextSummary: null, operations: [], operationVersion: 0, operationHistory: [], panel: null };
}

export function createAssistantOperationPanel(items: AiOperation[]): AssistantOperationPanelState {
  return { drafts: items.map(item => ({ ...item })), selected: items.flatMap((item, index) => aiOperationSensitive(item) ? [] : [index]), acknowledged: [], expanded: items.slice(0, 2).map((_, index) => index), outcomes: {}, notice: '', error: '', saving: false, lastTaskTitles: {}, manualTaskRefs: [] };
}

function panelState(value: unknown, items: AiOperation[], live: boolean): AssistantOperationPanelState {
  const initial = createAssistantOperationPanel(items);
  if (!object(value)) return initial;
  const drafts = Array.isArray(value.drafts) && value.drafts.length === items.length && value.drafts.every((item, index) => operation(item) && item.type === items[index].type) ? value.drafts as AiOperation[] : initial.drafts;
  const outcomes: Record<number, AiOperationOutcome> = {};
  if (object(value.outcomes)) for (const [index, outcome] of Object.entries(value.outcomes)) {
    const position = Number(index);
    if (!Number.isInteger(position) || position < 0 || position >= items.length || !object(outcome) || !outcomeStatuses.has(String(outcome.status))) continue;
    outcomes[position] = { index: position, status: outcome.status as AiOperationOutcome['status'], ...(typeof outcome.message === 'string' ? { message: outcome.message } : {}), ...(typeof outcome.targetId === 'string' ? { targetId: outcome.targetId } : {}) };
  }
  const lastTaskTitles: Record<number, string> = {};
  if (object(value.lastTaskTitles)) for (const [index, title] of Object.entries(value.lastTaskTitles)) if (Number.isInteger(Number(index)) && Number(index) >= 0 && Number(index) < items.length && typeof title === 'string') lastTaskTitles[Number(index)] = title;
  return { drafts, selected: Array.isArray(value.selected) ? indexes(value.selected, items.length) : initial.selected, acknowledged: indexes(value.acknowledged, items.length), expanded: Array.isArray(value.expanded) ? indexes(value.expanded, items.length) : initial.expanded, outcomes, notice: typeof value.notice === 'string' ? value.notice : '', error: typeof value.error === 'string' ? value.error : '', saving: live && value.saving === true, lastTaskTitles, manualTaskRefs: indexes(value.manualTaskRefs, items.length) };
}

function hydrate(value: unknown, live = false): AssistantSessionState {
  const initial = createAssistantSession();
  if (!object(value)) return initial;
  const messages = Array.isArray(value.messages) ? value.messages.filter((item): item is ChatMessage => object(item) && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string') : [];
  const items = operations(value.operations);
  const operationHistory: OperationHistory[] = Array.isArray(value.operationHistory) ? value.operationHistory.flatMap(item => {
    if (!object(item) || !Number.isInteger(item.id) || !Array.isArray(item.items)) return [];
    const entries = item.items.filter((entry): entry is OperationHistory['items'][number] => object(entry) && typeof entry.type === 'string' && AI_ACTIVE_OPERATION_TYPES.includes(entry.type as AiOperation['type']) && typeof entry.status === 'string' && historyStatuses.has(entry.status));
    return [{ id: Number(item.id), items: entries }];
  }).slice(-10) : [];
  const context = value.contextSummary;
  const contextSummary = object(context) && Array.isArray(context.categories) && context.categories.every(item => typeof item === 'string') && Array.isArray(context.unavailable) && context.unavailable.every(item => typeof item === 'string') && typeof context.records === 'number' && typeof context.scanned === 'number' && typeof context.truncated === 'boolean' && typeof context.incomplete === 'boolean' && (context.lockedJournal === 'excluded' || context.lockedJournal === 'included') ? context as unknown as AiContextSummary : null;
  const interrupted = !live && value.loading === true && messages[messages.length - 1]?.role === 'user';
  const status = value.status === 'ready' || value.status === 'missing' || value.status === 'error' ? value.status : 'checking';
  return { ...initial, conversationId: typeof value.conversationId === 'string' ? value.conversationId : initial.conversationId, messages, input: typeof value.input === 'string' ? value.input : '', loading: live && value.loading === true, requestId: live && value.loading === true && typeof value.requestId === 'string' ? value.requestId : null, error: interrupted ? 'Phản hồi đang chờ bị gián đoạn khi tải lại trang. Hãy thử lại; lịch sử và nội dung đang nhập đã được giữ.' : typeof value.error === 'string' ? value.error : '', status, statusError: typeof value.statusError === 'string' ? value.statusError : '', defaultModel: typeof value.defaultModel === 'string' ? value.defaultModel : DEFAULT_GEMINI_MODEL, retryable: interrupted || value.retryable === true, timedOut: value.timedOut === true, oneOffModel: typeof value.oneOffModel === 'string' ? value.oneOffModel : null, usePersonalData: typeof value.usePersonalData === 'boolean' ? value.usePersonalData : true, consentBusy: live && value.consentBusy === true, consentError: typeof value.consentError === 'string' ? value.consentError : '', contextSummary, operations: items, operationVersion: Number.isInteger(value.operationVersion) && Number(value.operationVersion) >= 0 ? Number(value.operationVersion) : 0, operationHistory, panel: items.length ? panelState(value.panel, items, live) : null };
}

function serializable(state: AssistantSessionState) { return state; }

class AssistantSessionStore {
  private state: AssistantSessionState;
  private revision = 0;
  private revisionSource = '';
  private listeners = new Set<() => void>();
  private channel: BroadcastChannel | null = null;
  private readonly client = id();

  constructor(private userId: string) {
    this.state = createAssistantSession();
    try {
      const raw = typeof window !== 'undefined' ? window.sessionStorage.getItem(key(userId)) : null;
      if (raw) { const stored = JSON.parse(raw); if (object(stored) && stored.version === 1) { this.state = hydrate(stored.state); this.revision = typeof stored.revision === 'number' ? stored.revision : 0; this.revisionSource = typeof stored.source === 'string' ? stored.source : ''; } }
    } catch { /* Keep in-memory state when storage is unavailable. */ }
    if (typeof window !== 'undefined' && typeof window.BroadcastChannel === 'function') {
      try {
        this.channel = new window.BroadcastChannel(key(userId));
        this.channel.onmessage = event => {
          const message = event.data;
          if (!object(message) || message.source === this.client) return;
          if (message.type === 'request') { if (this.revision > 0) this.channel?.postMessage({ type: 'state', source: this.client, revision: this.revision, revisionSource: this.revisionSource, state: serializable(this.state) }); return; }
          if (message.type === 'state' && typeof message.revision === 'number' && typeof message.revisionSource === 'string') {
            const newer = message.revision > this.revision || message.revision === this.revision && message.revisionSource > this.revisionSource;
            const remote = object(message.state) ? message.state : null;
            // A reloaded tab may have the same revision but must regain pending work from another live tab.
            const sameLive = message.revision === this.revision && message.revisionSource === this.revisionSource && remote?.conversationId === this.state.conversationId && (remote.loading === true && !this.state.loading || remote.consentBusy === true && !this.state.consentBusy || object(remote.panel) && remote.panel.saving === true && this.state.panel && !this.state.panel.saving);
            if (newer || sameLive) { this.revision = message.revision; this.revisionSource = message.revisionSource; this.state = hydrate(message.state, true); this.persist(); this.emit(); }
          }
        };
        this.channel.postMessage({ type: 'request', source: this.client });
      } catch { this.channel = null; }
    }
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private emit() { for (const listener of this.listeners) listener(); }
  private persist() { try { if (typeof window !== 'undefined') window.sessionStorage.setItem(key(this.userId), JSON.stringify({ version: 1, revision: this.revision, source: this.revisionSource, state: serializable(this.state) })); } catch { /* Navigation still works in memory if storage is full or blocked. */ } }
  update = (change: Partial<AssistantSessionState> | ((state: AssistantSessionState) => AssistantSessionState)) => {
    const next = typeof change === 'function' ? change(this.state) : { ...this.state, ...change };
    if (next === this.state) return;
    this.state = next; this.revision = Math.max(Date.now(), this.revision + 1); this.revisionSource = this.client; this.persist(); this.emit();
    try { this.channel?.postMessage({ type: 'state', source: this.client, revision: this.revision, revisionSource: this.revisionSource, state: serializable(next) }); } catch { /* Storage and in-memory updates remain available. */ }
  };
  clear = (preservePreferences = false) => { this.update(state => { const next = createAssistantSession(); return preservePreferences ? { ...next, status: state.status, statusError: state.statusError, defaultModel: state.defaultModel, usePersonalData: state.usePersonalData, consentBusy: state.consentBusy, consentError: state.consentError } : next; }); };
}

function getStore(userId?: string) { const account = owner(userId); let store = stores.get(account); if (!store) { store = new AssistantSessionStore(account); stores.set(account, store); } return store; }

export function useAssistantSession(userId?: string) {
  const store = getStore(userId);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return [state, store.update] as const;
}

export function clearAssistantSession(userId?: string, preservePreferences = false) { getStore(userId).clear(preservePreferences); }
