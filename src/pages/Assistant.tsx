import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Send, Sparkles, Plus, RotateCcw, ShieldCheck, ListChecks, Wallet, Target, FileText, ArrowUpRight, Settings2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getAiStatus, sendAiMessage, type ChatMessage } from '../lib/ai';
import { DEFAULT_GEMINI_MODEL, aiModelName, normalizeAiPreferences } from '../../shared/ai-settings';
import { getErrorMessage } from '../utils/errors';

const prompts = [
  { icon: ListChecks, title: 'Lập kế hoạch hôm nay', text: 'Giúp tôi chọn 3 việc quan trọng nhất hôm nay và sắp xếp theo mức ưu tiên.' },
  { icon: Wallet, title: 'Quản lý chi tiêu', text: 'Gợi ý cách theo dõi chi tiêu tháng này và đặt ngân sách hợp lý. Hãy hỏi tôi các số liệu cần thiết.' },
  { icon: Target, title: 'Chia nhỏ mục tiêu', text: 'Giúp tôi chia một mục tiêu lớn thành các bước nhỏ có thể làm trong 4 tuần.' },
  { icon: FileText, title: 'Cải thiện nội dung', text: 'Giúp tôi làm rõ và cải thiện nội dung tôi sẽ nhập, giữ đúng ý chính.' },
];

export function Assistant() {
  const { user } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'checking' | 'ready' | 'missing' | 'error'>('checking');
  const [statusError, setStatusError] = useState('');
  const [defaultModel, setDefaultModel] = useState(DEFAULT_GEMINI_MODEL);
  const [retryable, setRetryable] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const preferences = user?.settings.ai ? normalizeAiPreferences(user.settings.ai) : undefined;
  const activeModel = preferences?.model && preferences.model !== 'default' ? preferences.model : defaultModel;

  const checkStatus = async () => {
    setStatus('checking'); setStatusError('');
    try { const result = await getAiStatus(); setStatus(result.configured ? 'ready' : 'missing'); if (result.model) setDefaultModel(result.model); }
    catch (error) { setStatus('error'); setStatusError(getErrorMessage(error) || 'Không thể kết nối dịch vụ AI. Vui lòng thử lại.'); }
  };

  useEffect(() => { void checkStatus(); }, []);
  useEffect(() => {
    const chat = chatRef.current;
    if (chat && (messages.length > 0 || loading)) chat.scrollTop = chat.scrollHeight;
  }, [messages, loading]);

  const requestReply = async (history: ChatMessage[]) => {
    setLoading(true); setError(''); setRetryable(false);
    try {
      const reply = preferences ? await sendAiMessage(history, preferences) : await sendAiMessage(history);
      setMessages([...history, { role: 'assistant', content: reply }]);
    } catch (err) { setError(getErrorMessage(err)); setRetryable(true); }
    finally { setLoading(false); }
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const text = input.trim();
    if (!text || loading || status === 'missing') return;
    const history = [...messages, { role: 'user' as const, content: text }];
    setMessages(history); setInput(''); void requestReply(history);
  };

  const retry = () => { if (!loading && messages[messages.length - 1]?.role === 'user') void requestReply(messages); };
  const reset = () => { if (loading) return; setMessages([]); setInput(''); setError(''); setRetryable(false); inputRef.current?.focus(); };

  return (
    <div className="lifeos-page space-y-6 p-4 sm:p-6 lg:p-8">
      <section className="lifeos-ai-hero relative overflow-hidden rounded-3xl p-6 text-white sm:p-8">
        <div className="absolute -right-16 -top-24 h-64 w-64 rounded-full bg-white/10 blur-3xl" aria-hidden="true" />
        <div className="absolute -bottom-28 right-12 h-72 w-72 rounded-full bg-fuchsia-400/20 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide"><Sparkles className="h-3.5 w-3.5" /> TRỢ LÝ CÁ NHÂN</span>
            <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">Một ý tưởng tốt bắt đầu từ một câu hỏi.</h1>
            <p className="mt-2 max-w-2xl text-sm text-indigo-100 sm:text-base">Lập kế hoạch, sắp xếp công việc và tìm góc nhìn mới. AI chỉ nhận nội dung bạn chủ động nhập.</p>
          </div>
          <button type="button" onClick={reset} disabled={loading} className="inline-flex items-center justify-center gap-2 self-start rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-sm font-semibold backdrop-blur hover:bg-white/20 disabled:opacity-50"><Plus className="h-4 w-4" /> Cuộc trò chuyện mới</button>
        </div>
      </section>

      {status === 'missing' && <div role="status" className="lifeos-panel flex flex-col gap-3 border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"><span>Gemini chưa được cấu hình trên máy chủ. Quản trị viên cần thiết lập <code className="font-semibold">GEMINI_API_KEY</code>; khóa không được đặt trong frontend.</span><button type="button" onClick={checkStatus} className="font-semibold underline">Kiểm tra lại</button></div>}
      {status === 'error' && <div role="alert" className="lifeos-panel flex flex-col gap-3 border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200 sm:flex-row sm:items-center sm:justify-between"><span>{statusError || 'Không thể kết nối dịch vụ AI. Vui lòng thử lại.'}</span><button type="button" onClick={checkStatus} className="font-semibold underline">Thử lại</button></div>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="lifeos-panel flex min-h-[560px] flex-col overflow-hidden" aria-label="Trò chuyện với AI">
          <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-700/70">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300"><Bot className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1"><h2 className="font-semibold text-slate-900 dark:text-white">Life OS AI · Gemini</h2><p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400"><span>{status === 'ready' ? 'Đã cấu hình Gemini' : status === 'checking' ? 'Đang kiểm tra dịch vụ' : 'Chưa sẵn sàng'}</span><span className="truncate" title={activeModel}>{aiModelName(activeModel)}</span></p></div>
            <Link to="/assistant/settings" aria-label="Cài đặt trợ lý AI" title="Cài đặt trợ lý AI" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-600 dark:text-slate-300 dark:hover:border-indigo-500 dark:hover:text-indigo-300"><Settings2 className="h-4 w-4" /></Link>
          </div>
          <div ref={chatRef} className="h-[400px] space-y-4 overflow-y-auto p-5 sm:h-[460px] lg:h-[500px]" aria-live="polite">
            {messages.length === 0 && <div className="mx-auto flex h-full min-h-72 max-w-md flex-col items-center justify-center text-center"><div className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-white shadow-lg shadow-indigo-500/25"><Sparkles className="h-7 w-7" /></div><h3 className="text-lg font-semibold text-slate-900 dark:text-white">Bạn muốn bắt đầu từ đâu?</h3><p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Chọn một gợi ý hoặc nhập câu hỏi của bạn. Trợ lý không tự đọc dữ liệu cá nhân.</p></div>}
            {messages.map((message, index) => <div key={`${index}-${message.role}`} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}><div className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-6 sm:max-w-[80%] ${message.role === 'user' ? 'rounded-br-md bg-indigo-600 text-white' : 'rounded-bl-md bg-slate-100 text-slate-800 dark:bg-slate-700/70 dark:text-slate-100'}`}>{message.content}</div></div>)}
            {loading && <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400"><span className="h-2 w-2 animate-pulse rounded-full bg-indigo-500" /> Gemini đang suy nghĩ…</div>}
          </div>
          {error && <div role="alert" className="mx-5 mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200"><div>{error}</div>{retryable && <button type="button" onClick={retry} disabled={loading} className="mt-2 inline-flex items-center gap-1 font-semibold underline disabled:opacity-50"><RotateCcw className="h-3.5 w-3.5" /> Thử lại</button>}</div>}
          <form onSubmit={submit} className="border-t border-slate-100 p-4 dark:border-slate-700/70">
            <div className="flex items-end gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-2 focus-within:border-indigo-400 dark:border-slate-700 dark:bg-slate-900/60">
              <textarea ref={inputRef} value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); submit(); } }} placeholder="Nhập câu hỏi hoặc ý tưởng…" aria-label="Tin nhắn cho trợ lý AI" rows={2} maxLength={2000} className="min-h-12 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white" />
              <button type="submit" aria-label="Gửi tin nhắn" disabled={loading || !input.trim() || status === 'missing'} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"><Send className="h-4 w-4" /></button>
            </div>
            <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">Enter để gửi • Shift + Enter để xuống dòng • Tối đa 2.000 ký tự</p>
          </form>
        </section>

        <aside className="space-y-4">
          <div className="lifeos-panel p-5"><h2 className="font-semibold text-slate-900 dark:text-white">Gợi ý nhanh</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Chọn để điền câu hỏi, sau đó chỉnh sửa nếu cần.</p><div className="mt-4 space-y-2">{prompts.map(prompt => { const Icon = prompt.icon; return <button key={prompt.title} type="button" onClick={() => { setInput(prompt.text); inputRef.current?.focus(); }} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-700 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/30"><Icon className="h-4 w-4 shrink-0 text-indigo-500" /><span className="flex-1 text-sm font-medium text-slate-700 dark:text-slate-200">{prompt.title}</span><ArrowUpRight className="h-4 w-4 text-slate-400" /></button>; })}</div></div>
          <div className="lifeos-panel p-5"><div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><ShieldCheck className="h-4 w-4 text-emerald-500" /> Quyền riêng tư</div><p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">Chỉ nội dung bạn nhập và hướng dẫn AI bạn cấu hình được gửi đến dịch vụ AI. Lịch sử chat chỉ tồn tại trong phiên hiện tại và không được lưu vào Supabase.</p></div>
        </aside>
      </div>
    </div>
  );
}
