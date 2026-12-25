import { useEffect, useRef, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Bot, Send, Sparkles, Plus, RotateCcw, ShieldCheck, ListChecks, Wallet, Target, FileText, Settings2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getAiStatus, sendAiMessage, type ChatMessage } from '../lib/ai';
import { assistantRequestId, clearAssistantSession, createAssistantOperationPanel, useAssistantSession, type AssistantOperationPanelState, type OperationHistory } from '../lib/assistant-session';
import { DEFAULT_GEMINI_MODEL, aiModelName, normalizeAiDataAccess, normalizeAiPreferences } from '../../shared/ai-settings';
import { getErrorMessage } from '../utils/errors';
import { AI_OPERATION_LABELS, wantsAiOperations, type AiOperation } from '../../shared/ai-operations';
import { AiOperationsPanel } from '../components/AiOperationsPanel';
import { aiOperationTable, type AiOperationOutcome } from '../utils/ai-operations';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';

const historyStatus = { proposed: 'Đề xuất', dismissed: 'Đã bỏ qua', ready: 'Sẵn sàng', saved: 'Đã lưu', skipped: 'Đã có', error: 'Lỗi', permission: 'Thiếu quyền' };

// AI replies are Markdown; render them instead of showing raw ** and # characters.
const markdownComponents: Components = {
  p: ({ children }) => <p className="my-1 first:mt-0 last:mb-0">{children}</p>,
  h1: ({ children }) => <p className="mt-2 mb-1 text-base font-semibold first:mt-0">{children}</p>,
  h2: ({ children }) => <p className="mt-2 mb-1 text-sm font-semibold first:mt-0">{children}</p>,
  h3: ({ children }) => <p className="mt-1.5 mb-1 font-semibold first:mt-0">{children}</p>,
  h4: ({ children }) => <p className="mt-1.5 mb-1 font-semibold first:mt-0">{children}</p>,
  h5: ({ children }) => <p className="mt-1 mb-1 font-semibold first:mt-0">{children}</p>,
  h6: ({ children }) => <p className="mt-1 mb-1 font-semibold first:mt-0">{children}</p>,
  ul: ({ children }) => <ul className="my-1 list-disc space-y-0.5 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-1 list-decimal space-y-0.5 pl-5">{children}</ol>,
  li: ({ children }) => <li className="marker:text-slate-400">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  code: ({ className, children }) => <code className={className || 'rounded bg-slate-200 px-1 py-0.5 text-xs dark:bg-slate-600'}>{children}</code>,
  pre: ({ children }) => <pre className="my-1 overflow-x-auto rounded-lg bg-slate-900 p-2.5 text-xs text-slate-100">{children}</pre>,
  a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">{children}</a>,
  blockquote: ({ children }) => <blockquote className="my-1 border-l-2 border-slate-300 pl-2.5 italic dark:border-slate-500">{children}</blockquote>,
  hr: () => <hr className="my-2 border-slate-200 dark:border-slate-600" />,
  table: ({ children }) => <div className="my-1 overflow-x-auto"><table className="w-full border-collapse text-xs">{children}</table></div>,
  th: ({ children }) => <th className="border border-slate-300 bg-slate-200 px-2 py-1 text-left font-semibold dark:border-slate-600 dark:bg-slate-600">{children}</th>,
  td: ({ children }) => <td className="border border-slate-300 px-2 py-1 dark:border-slate-600">{children}</td>,
};
const prompts = [
  { icon: ListChecks, title: 'Lập kế hoạch hôm nay', text: 'Giúp tôi chọn 3 việc quan trọng nhất hôm nay, chia bước nhỏ và đề xuất công việc để tôi xác nhận và lưu.' },
  { icon: ListChecks, title: 'Tạo công việc từ kế hoạch', text: 'Hãy biến kế hoạch chúng ta vừa trao đổi thành các công việc cụ thể, có bước nhỏ; cho tôi xem trước để xác nhận trước khi lưu.' },
  { icon: Wallet, title: 'Quản lý chi tiêu', text: 'Gợi ý cách theo dõi chi tiêu tháng này và đặt ngân sách hợp lý. Hãy hỏi tôi các số liệu cần thiết.' },
  { icon: Target, title: 'Chia nhỏ mục tiêu', text: 'Giúp tôi chia một mục tiêu lớn thành các bước nhỏ có thể làm trong 4 tuần.' },
  { icon: FileText, title: 'Cải thiện nội dung', text: 'Giúp tôi làm rõ và cải thiện nội dung tôi sẽ nhập, giữ đúng ý chính.' },
];

export function Assistant() {
  const { user, updateUser } = useApp();
  const queryClient = useQueryClient();
  const [session, updateSession] = useAssistantSession(user?.id);
  const { conversationId, messages, input, loading, error, status, statusError, defaultModel, retryable, timedOut, oneOffModel, usePersonalData, consentBusy, consentError, contextSummary, operations, operationVersion, operationHistory, panel } = session;
  const chatRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const operationPosition = useRef({ conversationId, version: operationVersion });

  const preferences = user?.settings?.ai ? normalizeAiPreferences(user.settings.ai) : undefined;
  const access = normalizeAiDataAccess(user?.settings?.aiDataAccess);
  const personalEnabled = access !== 'off' && usePersonalData;
  const activeModel = oneOffModel || (preferences?.model && preferences.model !== 'default' ? preferences.model : defaultModel);

  const checkStatus = async (manual = false) => {
    if (manual) updateSession(state => ({ ...state, status: 'checking', statusError: '' }));
    try {
      const result = await getAiStatus();
      const nextStatus = result.configured ? 'ready' : 'missing';
      updateSession(state => state.status === nextStatus && !state.statusError && (!result.model || state.defaultModel === result.model) ? state : { ...state, status: nextStatus, statusError: '', defaultModel: result.model || state.defaultModel });
    } catch (error) {
      const message = getErrorMessage(error) || 'Không thể kết nối dịch vụ AI. Vui lòng thử lại.';
      updateSession(state => state.status === 'error' && state.statusError === message ? state : { ...state, status: 'error', statusError: message });
    }
  };

  useEffect(() => { void checkStatus(); }, [user?.id]);
  useEffect(() => {
    const chat = chatRef.current;
    if (chat && (messages.length > 0 || loading)) chat.scrollTop = chat.scrollHeight;
  }, [messages, loading]);
  useEffect(() => {
    const previous = operationPosition.current;
    operationPosition.current = { conversationId, version: operationVersion };
    if (operations.length && previous.conversationId === conversationId && previous.version !== operationVersion) document.querySelector('[aria-label="Đề xuất thao tác AI"]')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [operationVersion, conversationId, operations.length]);

  const enablePersonalData = async () => {
    if (!user || consentBusy) return;
    const currentConversation = conversationId;
    updateSession({ consentBusy: true, consentError: '' });
    try {
      const saved = await updateUser({ settings: { ...user.settings, aiDataAccess: 'all' } });
      if (!saved) throw new Error('Không thể lưu quyền đọc dữ liệu. Vui lòng thử lại.');
      updateSession(state => ({ ...state, usePersonalData: true }));
    } catch (reason) { const message = getErrorMessage(reason) || 'Không thể lưu quyền đọc dữ liệu. Vui lòng thử lại.'; updateSession(state => state.conversationId === currentConversation ? { ...state, consentError: message } : state); }
    finally { updateSession({ consentBusy: false }); }
  };

  const requestReply = async (history: ChatMessage[], modelOverride?: string) => {
    const currentConversation = conversationId;
    const requestId = assistantRequestId();
    const isCurrent = (state: typeof session) => state.conversationId === currentConversation && state.requestId === requestId;
    updateSession(state => state.conversationId === currentConversation ? { ...state, loading: true, requestId, error: '', retryable: false, timedOut: false, contextSummary: null } : state);
    try {
      const effectivePreferences = modelOverride ? { ...(preferences || normalizeAiPreferences(undefined)), model: modelOverride, thinking: 'auto' as const } : preferences;
      const latest = history[history.length - 1]?.content || '';
      const mode = wantsAiOperations(latest, history.slice(0, -1));
      const options = mode || personalEnabled ? { ...(personalEnabled ? { includePersonalData: true, onContext: (summary: NonNullable<typeof contextSummary>) => updateSession(state => isCurrent(state) ? { ...state, contextSummary: summary } : state) } : {}), ...(mode ? { operations: true, onOperations: (items: AiOperation[]) => {
        updateSession(state => {
          if (!isCurrent(state)) return state;
          const id = state.operationVersion + 1;
          const updated = state.operationHistory.map(batch => batch.id === id - 1 ? { ...batch, items: batch.items.map(item => item.status === 'proposed' || item.status === 'ready' ? { ...item, status: 'dismissed' as const } : item) } : batch);
          const operationHistory: OperationHistory[] = items.length ? [...updated, { id, items: items.map(item => ({ type: item.type, status: 'proposed' as const })) }].slice(-10) : updated;
          return { ...state, operations: items, operationVersion: id, operationHistory, panel: items.length ? createAssistantOperationPanel(items) : null };
        });
      } } : {}) } : undefined;
      const reply = options ? await sendAiMessage(history, effectivePreferences, options) : effectivePreferences ? await sendAiMessage(history, effectivePreferences) : await sendAiMessage(history);
      updateSession(state => isCurrent(state) ? { ...state, messages: [...history, { role: 'assistant', content: reply }] } : state);
    } catch (err) { const message = getErrorMessage(err); updateSession(state => isCurrent(state) ? { ...state, error: message, retryable: true, timedOut: /\bAI_(?:CLIENT_TIMEOUT|PROVIDER_TIMEOUT|TIMEOUT)\b/.test(message) } : state); }
    finally { updateSession(state => isCurrent(state) ? { ...state, loading: false, requestId: null } : state); }
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const text = input.trim();
    if (!text || loading || status === 'missing') return;
    const history = [...messages, { role: 'user' as const, content: text }];
    updateSession({ messages: history, input: '', oneOffModel: null }); void requestReply(history);
  };

  const retry = (fast = false) => {
    if (loading || messages[messages.length - 1]?.role !== 'user') return;
    const model = fast ? DEFAULT_GEMINI_MODEL : oneOffModel || undefined;
    if (fast) updateSession({ oneOffModel: DEFAULT_GEMINI_MODEL });
    void requestReply(messages, model);
  };
  const reset = () => { clearAssistantSession(user?.id, true); inputRef.current?.focus(); };
  const dismissOperations = () => updateSession(state => state.conversationId === conversationId ? { ...state, operations: [], panel: null, operationHistory: state.operationHistory.map(batch => batch.id === operationVersion ? { ...batch, items: batch.items.map(item => item.status === 'proposed' || item.status === 'ready' ? { ...item, status: 'dismissed' } : item) } : batch) } : state);
  const recordOutcomes = (results: AiOperationOutcome[]) => updateSession(state => state.conversationId === conversationId ? { ...state, operationHistory: state.operationHistory.map(batch => batch.id === operationVersion ? { ...batch, items: batch.items.map((item, index) => { const result = results.find(outcome => outcome.index === index); return result ? { ...item, status: result.status } : item; }) } : batch) } : state);
  const updatePanel = (change: (previous: AssistantOperationPanelState) => AssistantOperationPanelState) => updateSession(state => state.conversationId === conversationId && state.operationVersion === operationVersion && state.panel ? { ...state, panel: change(state.panel) } : state);
  const invalidateOperations = (items: AiOperation[]) => {
    if (!user) return;
    const tables = new Set(items.map(aiOperationTable).filter((table): table is string => Boolean(table)));
    if (items.some(item => item.type === 'savings.movement' || item.type === 'debt.payment' || item.type === 'savings.delete' || item.type === 'debt.delete')) { tables.add('transactions'); tables.add('savings_movements'); tables.add('debt_payments'); }
    for (const table of tables) void queryClient.invalidateQueries({ queryKey: [table, user.id] });
  };

  return (
    <div className="lifeos-page space-y-6 p-4 sm:p-6 lg:p-8">
      <section className="lifeos-ai-hero relative overflow-hidden rounded-2xl p-4 text-white sm:p-5">
        <div className="absolute -right-16 -top-24 h-64 w-64 rounded-full bg-white/10 blur-3xl" aria-hidden="true" />
        <div className="absolute -bottom-28 right-12 h-72 w-72 rounded-full bg-fuchsia-400/20 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide"><Sparkles className="h-3.5 w-3.5" /> TRỢ LÝ CÁ NHÂN</span>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Một ý tưởng tốt bắt đầu từ một câu hỏi.</h1>
            <p className="mt-1 max-w-2xl text-sm text-indigo-100">Khi AI lập kế hoạch, bạn có thể chọn công việc để lưu vào Life OS sau khi xác nhận. {personalEnabled ? 'Bạn đã cho phép AI đọc dữ liệu Life OS để cá nhân hóa kế hoạch.' : 'AI chỉ nhận nội dung bạn chủ động nhập khi chưa bật quyền đọc dữ liệu.'}</p>
          </div>
          <div className="flex flex-col gap-2 self-start sm:items-end"><div className="flex flex-wrap gap-2"><button type="button" onClick={reset} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-sm font-semibold backdrop-blur hover:bg-white/20 disabled:opacity-50"><Plus className="h-4 w-4" /> Cuộc trò chuyện mới</button>{access === 'off' && <button type="button" onClick={enablePersonalData} disabled={!user || consentBusy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"><ShieldCheck className="h-4 w-4" />{consentBusy ? 'Đang lưu quyền…' : 'Cho phép AI đọc dữ liệu'}</button>}</div>{consentError && <p role="alert" className="max-w-xs text-xs text-rose-100">{consentError}</p>}</div>
        </div>
      </section>

      {status === 'missing' && <div role="status" className="lifeos-panel flex flex-col gap-3 border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"><span>Gemini chưa được cấu hình trên máy chủ. Quản trị viên cần thiết lập <code className="font-semibold">GEMINI_API_KEY</code>; khóa không được đặt trong frontend.</span><button type="button" onClick={() => void checkStatus(true)} className="font-semibold underline">Kiểm tra lại</button></div>}
      {status === 'error' && <div role="alert" className="lifeos-panel flex flex-col gap-3 border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200 sm:flex-row sm:items-center sm:justify-between"><span>{statusError || 'Không thể kết nối dịch vụ AI. Vui lòng thử lại.'}</span><button type="button" onClick={() => void checkStatus(true)} className="font-semibold underline">Thử lại</button></div>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
        <section className="lifeos-panel flex min-h-[560px] flex-col overflow-hidden" aria-label="Trò chuyện với AI">
          <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-700/70">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300"><Bot className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1"><h2 className="font-semibold text-slate-900 dark:text-white">Life OS AI · Gemini</h2><p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400"><span>{status === 'ready' ? 'Đã cấu hình Gemini' : status === 'checking' ? 'Đang kiểm tra dịch vụ' : 'Chưa sẵn sàng'}</span><span className="truncate" title={activeModel}>{aiModelName(activeModel)}{oneOffModel ? ' · chỉ lần này' : ''}</span></p></div>
            <Link to="/assistant/settings" aria-label="Cài đặt trợ lý AI" title="Cài đặt trợ lý AI" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-600 dark:text-slate-300 dark:hover:border-indigo-500 dark:hover:text-indigo-300"><Settings2 className="h-4 w-4" /></Link>
          </div>
          <div ref={chatRef} className="h-[400px] space-y-4 overflow-y-auto p-5 sm:h-[460px] lg:h-[500px]" aria-live="polite">
            {messages.length === 0 && <div className="mx-auto flex h-full min-h-72 max-w-md flex-col items-center justify-center text-center"><div className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-white shadow-lg shadow-indigo-500/25"><Sparkles className="h-7 w-7" /></div><h3 className="text-lg font-semibold text-slate-900 dark:text-white">Bạn muốn bắt đầu từ đâu?</h3><p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{personalEnabled ? 'Chọn một gợi ý hoặc nhập câu hỏi. AI có thể dùng dữ liệu Life OS bạn đã cho phép.' : 'Chọn một gợi ý hoặc nhập câu hỏi của bạn. Trợ lý không tự đọc dữ liệu cá nhân.'}</p></div>}
            {messages.map((message, index) => { const assistant = message.role === 'assistant'; return <div key={`${index}-${message.role}`} className={`flex ${assistant ? 'justify-start' : 'justify-end'}`}><div className={`min-w-0 max-w-[90%] break-words rounded-2xl px-4 py-3 text-sm leading-6 sm:max-w-[80%] ${assistant ? 'rounded-bl-md bg-slate-100 text-slate-800 dark:bg-slate-700/70 dark:text-slate-100' : 'whitespace-pre-wrap rounded-br-md bg-indigo-600 text-white'}`}>{assistant ? <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={markdownComponents}>{message.content}</ReactMarkdown> : message.content}</div></div>; })}
            {loading && <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400"><span className="h-2 w-2 animate-pulse rounded-full bg-indigo-500" /> Gemini đang suy nghĩ…</div>}
          </div>
          {error && <div role="alert" className="mx-5 mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200"><div>{error}</div>{retryable && <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2"><button type="button" onClick={() => retry()} disabled={loading} className="inline-flex items-center gap-1 font-semibold underline disabled:opacity-50"><RotateCcw className="h-3.5 w-3.5" /> Thử lại</button>{timedOut && activeModel !== DEFAULT_GEMINI_MODEL && <button type="button" onClick={() => retry(true)} disabled={loading} className="inline-flex items-center gap-1 font-semibold text-indigo-700 underline disabled:opacity-50 dark:text-indigo-300">Thử với {aiModelName(DEFAULT_GEMINI_MODEL)}</button>}</div>}{timedOut && activeModel !== DEFAULT_GEMINI_MODEL && <p className="mt-2 text-xs">Model nhanh chỉ dùng cho lần thử này; không thay đổi cài đặt đã lưu.</p>}</div>}
          <form onSubmit={submit} className="border-t border-slate-100 p-4 dark:border-slate-700/70">
            <div className="mb-3 flex flex-wrap gap-2" aria-label="Gợi ý nhanh">{prompts.map(prompt => { const Icon = prompt.icon; return <button key={prompt.title} type="button" onClick={() => { updateSession({ input: prompt.text }); inputRef.current?.focus(); }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-700 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/30"><Icon className="h-3.5 w-3.5 text-indigo-500" />{prompt.title}</button>; })}</div>
            <div className="flex items-end gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-2 focus-within:border-indigo-400 dark:border-slate-700 dark:bg-slate-900/60">
              <textarea ref={inputRef} value={input} onChange={event => updateSession({ input: event.target.value })} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); submit(); } }} placeholder="Nhập câu hỏi hoặc ý tưởng…" aria-label="Tin nhắn cho trợ lý AI" rows={2} className="min-h-12 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white" />
              <button type="submit" aria-label="Gửi tin nhắn" disabled={loading || !input.trim() || status === 'missing'} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"><Send className="h-4 w-4" /></button>
            </div>
            <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">Enter để gửi • Shift + Enter để xuống dòng • Công việc AI đề xuất chỉ lưu sau khi bạn xác nhận.</p>
          </form>
        </section>
        {operations.length > 0 && <AiOperationsPanel key={`${conversationId}-${operationVersion}`} operations={operations} user={user} updateUser={updateUser} onDismiss={dismissOperations} onApplied={invalidateOperations} onOutcomes={recordOutcomes} sessionState={panel} onSessionChange={updatePanel} />}
        </div>

        <aside className="space-y-4">
          {operationHistory.length > 0 && <details className="lifeos-panel p-5" aria-label="Lịch sử thao tác trong phiên"><summary className="cursor-pointer text-sm font-semibold text-slate-900 dark:text-white">Lịch sử thao tác trong phiên</summary><p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">Lịch sử chỉ lưu loại và trạng thái trong phiên, không lưu nội dung nhạy cảm.</p><div className="mt-3 space-y-3">{operationHistory.slice().reverse().map(batch => <div key={batch.id}><p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Đề xuất #{batch.id}</p><ul className="mt-1 space-y-1">{batch.items.map((item, index) => <li key={index} className="flex items-start justify-between gap-2 text-xs text-slate-700 dark:text-slate-200"><span>{AI_OPERATION_LABELS[item.type]}</span><span className={item.status === 'saved' ? 'text-emerald-600 dark:text-emerald-400' : item.status === 'error' || item.status === 'permission' ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'}>{historyStatus[item.status]}</span></li>)}</ul></div>)}</div></details>}
          <div className="lifeos-panel p-5"><div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><ShieldCheck className="h-4 w-4 text-emerald-500" /> Quyền riêng tư</div><p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">{access === 'off' ? 'Mặc định chỉ gửi nội dung bạn nhập và hướng dẫn AI. Bạn có thể cho phép đọc dữ liệu Life OS để nhận kế hoạch cá nhân hóa.' : access === 'all_including_locked' ? 'Bạn đã cho phép đọc dữ liệu Life OS, bao gồm nhật ký khóa. Có thể tắt quyền trong Cài đặt AI.' : 'Bạn đã cho phép đọc dữ liệu Life OS; nhật ký khóa vẫn không được gửi. Có thể tắt quyền trong Cài đặt AI.'} Lịch sử chat được giữ trong phiên trình duyệt khi bạn đổi trang hoặc tab, và không được lưu vào Supabase.</p>
            {access === 'off' ? <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">Dữ liệu sẽ được gửi tới Gemini khi bạn gửi tin nhắn. Nhật ký khóa không được gửi trừ khi bạn bật riêng trong Cài đặt AI.</p> : <label className="mt-3 flex items-center justify-between gap-3 text-sm font-medium text-slate-800 dark:text-slate-200"><span>Dùng dữ liệu cho cuộc trò chuyện này</span><input type="checkbox" role="switch" aria-label="Dùng dữ liệu cho cuộc trò chuyện này" checked={usePersonalData} onChange={event => updateSession({ usePersonalData: event.target.checked, contextSummary: null })} disabled={loading} className="h-5 w-5 shrink-0 accent-indigo-600" /></label>}
            <Link to="/assistant/settings" className="mt-3 inline-flex text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Quản lý quyền trong Cài đặt AI</Link>
          </div>
          {contextSummary && <div role="status" className="lifeos-panel p-5 text-sm text-slate-600 dark:text-slate-300"><p className="font-semibold text-slate-900 dark:text-white">Đã dùng dữ liệu Life OS cho phản hồi này</p><p className="mt-1">{contextSummary.categories.length} nhóm có dữ liệu · {contextSummary.records.toLocaleString('vi-VN')} bản ghi đã đọc.</p>{contextSummary.truncated && <p className="mt-1 text-xs">Một số chi tiết được rút gọn; hãy hỏi cụ thể nếu cần dữ liệu cũ hơn.</p>}{contextSummary.incomplete && <p className="mt-1 text-xs">Một nhóm đạt giới hạn đọc; hãy hỏi riêng nhóm đó để tiếp tục.</p>}{contextSummary.unavailable.length > 0 && <p className="mt-1 text-xs">Lịch sử quỹ/nợ chưa có trong cơ sở dữ liệu nếu chưa áp dụng migration tương ứng.</p>}</div>}
        </aside>
      </div>
    </div>
  );
}
