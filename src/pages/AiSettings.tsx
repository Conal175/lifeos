import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bot, Brain, CheckCircle2, ChevronRight, Feather, Gauge, Info, LoaderCircle, RotateCcw, Save, Settings2, ShieldCheck, Sparkles, WandSparkles, Zap } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { checkAiModel, getAiStatus, type AiDiagnostic, type AiStatus } from '../lib/ai';
import { AI_LANGUAGES, AI_LENGTHS, AI_MODELS, AI_THINKING, AI_TONES, AI_WRITE_ACCESS_KEYS, DEFAULT_AI_PREFERENCES, DEFAULT_AI_WRITE_ACCESS, DEFAULT_GEMINI_MODEL, MAX_AI_INSTRUCTIONS, aiModelName, aiThinkingOptions, isKnownAiModel, normalizeAiDataAccess, normalizeAiModel, normalizeAiPreferences, normalizeAiWriteAccess, sameAiPreferences, sameAiWriteAccess, validateAiPreferences, type AiDataAccess, type AiPreferences, type AiWriteAccess } from '../../shared/ai-settings';
import { AI_OPERATION_GROUPS } from '../../shared/ai-operations';
import { getErrorMessage } from '../utils/errors';

const modelIcons = { 'gemini-3.5-flash-lite': Zap, 'gemini-3.8-flash': Brain, 'gemini-3.6-flash': Gauge, 'gemini-helium': Sparkles, 'gemini-2.5-flash-lite': Feather, 'gemini-4-neon': Brain };

function modelIcon(model: string) { return modelIcons[model as keyof typeof modelIcons] || Bot; }

export function AiSettings() {
  const { user, updateUser } = useApp();
  const savedKey = JSON.stringify(normalizeAiPreferences(user?.settings.ai));
  const savedAccess = normalizeAiDataAccess(user?.settings.aiDataAccess);
  const savedWrite = normalizeAiWriteAccess(user?.settings.aiWriteAccess);
  const savedWriteKey = JSON.stringify(savedWrite);
  const [draft, setDraft] = useState<AiPreferences>(() => normalizeAiPreferences(user?.settings.ai));
  const [baseline, setBaseline] = useState<AiPreferences>(() => normalizeAiPreferences(user?.settings.ai));
  const [access, setAccess] = useState<AiDataAccess>(savedAccess);
  const [baselineAccess, setBaselineAccess] = useState<AiDataAccess>(savedAccess);
  const [writeAccess, setWriteAccess] = useState<AiWriteAccess>(savedWrite);
  const [baselineWrite, setBaselineWrite] = useState<AiWriteAccess>(savedWrite);
  const [customModel, setCustomModel] = useState(() => {
    const model = normalizeAiPreferences(user?.settings.ai).model;
    return model !== 'default' && !isKnownAiModel(model) ? model : '';
  });
  const [customMode, setCustomMode] = useState(() => {
    const model = normalizeAiPreferences(user?.settings.ai).model;
    return model !== 'default' && !isKnownAiModel(model);
  });
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [statusError, setStatusError] = useState('');
  const [diagnostic, setDiagnostic] = useState<AiDiagnostic['diagnostic'] | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const saved = normalizeAiPreferences(user?.settings.ai);
    setDraft(saved); setBaseline(saved); setAccess(savedAccess); setBaselineAccess(savedAccess); setWriteAccess(savedWrite); setBaselineWrite(savedWrite);
    const custom = saved.model !== 'default' && !isKnownAiModel(saved.model);
    setCustomMode(custom); if (custom) setCustomModel(saved.model);
  }, [user?.id, savedKey, savedAccess, savedWriteKey]);

  useEffect(() => {
    let active = true;
    getAiStatus().then(result => { if (active) { setStatus(result); setStatusError(''); } }).catch(reason => { if (active) setStatusError(getErrorMessage(reason)); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (draft.model === 'default' && status?.model && draft.thinking !== 'auto' && !aiThinkingOptions(status.model).includes(draft.thinking)) setDraft(current => ({ ...current, thinking: 'auto' }));
  }, [status?.model, draft.model, draft.thinking]);

  const effectiveModel = draft.model === 'default' ? status?.model || DEFAULT_GEMINI_MODEL : draft.model;
  const customSelected = customMode;
  const modelValid = draft.model === 'default' || Boolean(normalizeAiModel(draft.model));
  const thinkingOptions = aiThinkingOptions(effectiveModel);
  const dirty = !sameAiPreferences(draft, baseline) || access !== baselineAccess || !sameAiWriteAccess(writeAccess, baselineWrite);
  const selectedModel = AI_MODELS.find(option => option.id === draft.model);
  const selectedName = aiModelName(draft.model, status?.model || DEFAULT_GEMINI_MODEL);

  const change = <K extends keyof AiPreferences>(key: K, value: AiPreferences[K]) => {
    setDraft(current => ({ ...current, [key]: value })); setError(''); setSuccess('');
  };

  const changeAccess = (value: AiDataAccess) => { setAccess(value); if (value !== 'all_including_locked' && writeAccess.lockedJournal) setWriteAccess(current => ({ ...current, lockedJournal: false })); setError(''); setSuccess(''); };
  const changeWrite = (key: keyof AiWriteAccess, value: boolean) => { setWriteAccess(current => ({ ...current, [key]: value, ...(key === 'journal' && !value ? { lockedJournal: false } : {}) })); setError(''); setSuccess(''); };

  const chooseModel = (model: string) => {
    setCustomMode(model === 'custom');
    const next = model === 'custom' ? customModel : model;
    const actual = next === 'default' ? status?.model || DEFAULT_GEMINI_MODEL : next;
    setDraft(current => ({ ...current, model: next, thinking: current.thinking !== 'auto' && !aiThinkingOptions(actual).includes(current.thinking) ? 'auto' : current.thinking }));
    setDiagnostic(null); setError(''); setSuccess('');
  };

  const changeCustomModel = (value: string) => {
    setCustomModel(value); change('model', value); setDiagnostic(null);
  };

  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!user || saving) return;
    const validated = validateAiPreferences(draft);
    if (!validated) { setError('Vui lòng kiểm tra model và các tùy chọn trước khi lưu.'); setSuccess(''); return; }
    if (validated.thinking !== 'auto' && !aiThinkingOptions(validated.model === 'default' ? status?.model || DEFAULT_GEMINI_MODEL : validated.model).includes(validated.thinking)) { setError('Mức suy luận này không được model đã chọn hỗ trợ.'); return; }
    setSaving(true); setError(''); setSuccess('');
    try {
      const saved = await updateUser({ settings: { ...user.settings, ai: validated, ...(access !== 'off' || user.settings.aiDataAccess !== undefined ? { aiDataAccess: access } : {}), ...(user.settings.aiWriteAccess !== undefined || !sameAiWriteAccess(writeAccess, DEFAULT_AI_WRITE_ACCESS) ? { aiWriteAccess: writeAccess } : {}) } });
      if (!saved) throw new Error('Không thể lưu cài đặt AI. Vui lòng thử lại.');
      const custom = validated.model !== 'default' && !isKnownAiModel(validated.model);
      setDraft(validated); setBaseline(validated); setBaselineAccess(access); setBaselineWrite(writeAccess); setCustomMode(custom); if (custom) setCustomModel(validated.model); setSuccess('Đã lưu cài đặt AI cho tài khoản của bạn.');
    } catch (reason) { setError(getErrorMessage(reason) || 'Không thể lưu cài đặt AI. Vui lòng thử lại.'); }
    finally { setSaving(false); }
  };

  const reset = () => { setDraft({ ...DEFAULT_AI_PREFERENCES }); setCustomModel(''); setCustomMode(false); setDiagnostic(null); setError(''); setSuccess(''); };
  const preset = (value: 'default' | 'quick' | 'deep') => {
    const options = value === 'default' ? { model: 'default', tone: 'friendly', responseLength: 'balanced', thinking: 'auto' } : value === 'quick' ? { model: 'gemini-3.5-flash-lite', tone: 'direct', responseLength: 'short', thinking: 'minimal' } : { model: 'gemini-3.8-flash', tone: 'professional', responseLength: 'detailed', thinking: 'medium' };
    setDraft(current => ({ ...current, ...options } as AiPreferences)); setCustomMode(false); setDiagnostic(null); setError(''); setSuccess('');
  };

  const checkModel = async () => {
    const model = normalizeAiModel(draft.model);
    if (!model) { setError('Nhập ID model Gemini hợp lệ trước khi kiểm tra.'); return; }
    setChecking(true); setDiagnostic(null); setError('');
    try { const result = await checkAiModel(model); setDiagnostic(result.diagnostic); }
    catch (reason) { setDiagnostic({ status: 'error', generationTested: false, message: getErrorMessage(reason) }); }
    finally { setChecking(false); }
  };

  return (
    <div className="lifeos-page space-y-6 p-4 sm:p-6 lg:p-8">
      <section className="lifeos-ai-hero relative overflow-hidden rounded-3xl p-6 text-white sm:p-8">
        <div className="absolute -right-16 -top-24 h-64 w-64 rounded-full bg-white/10 blur-3xl" aria-hidden="true" />
        <div className="absolute -bottom-28 right-12 h-72 w-72 rounded-full bg-fuchsia-400/20 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Link to="/assistant" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-100 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Trợ lý AI <ChevronRight className="h-3 w-3" /> Cài đặt</Link>
            <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">Cài đặt trợ lý AI</h1>
            <p className="mt-2 max-w-2xl text-sm text-indigo-100 sm:text-base">Chọn model Gemini, điều chỉnh cách trợ lý trả lời và quản lý quyền đọc/ghi dữ liệu. Tùy chọn được lưu riêng cho tài khoản của bạn.</p>
          </div>
          <div className="inline-flex items-center gap-2 self-start rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-sm font-semibold"><Settings2 className="h-4 w-4" /> Gemini</div>
        </div>
      </section>

      <form onSubmit={save} className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <section className="lifeos-panel p-5 sm:p-6" aria-labelledby="ai-access-heading">
            <h2 id="ai-access-heading" className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white"><ShieldCheck className="h-5 w-5 text-emerald-500" /> Quyền đọc dữ liệu Life OS</h2>
            <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">Mặc định tắt. Khi bật, AI có thể đọc dữ liệu của tài khoản bạn khi bạn gửi tin nhắn: công việc, lịch, mục tiêu, thói quen, hoạt động, nhật ký không khóa, tài chính, quỹ, đầu tư và thông báo. Dữ liệu liên quan được gửi tới Gemini; quyền đọc không tự cấp quyền ghi.</p>
            <label className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><span><span className="block text-sm font-semibold text-slate-900 dark:text-white">Cho phép AI đọc dữ liệu Life OS</span><span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Chỉ áp dụng cho tài khoản hiện tại và có thể tắt bất kỳ lúc nào.</span></span><input type="checkbox" role="switch" aria-label="Cho phép AI đọc dữ liệu Life OS" checked={access !== 'off'} onChange={event => changeAccess(event.target.checked ? 'all' : 'off')} className="h-5 w-5 shrink-0 accent-indigo-600" /></label>
            <label className={`mt-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700 ${access === 'off' ? 'opacity-60' : ''}`}><span><span className="block text-sm font-semibold text-slate-900 dark:text-white">Bao gồm nhật ký khóa</span><span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Mặc định không gửi. Chỉ bật nếu bạn muốn AI đọc cả nội dung nhật ký đã khóa.</span></span><input type="checkbox" role="switch" aria-label="Bao gồm nhật ký khóa" checked={access === 'all_including_locked'} disabled={access === 'off'} onChange={event => changeAccess(event.target.checked ? 'all_including_locked' : 'all')} className="h-5 w-5 shrink-0 accent-indigo-600" /></label>
            <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">Quyền chỉ có hiệu lực sau khi bạn lưu. “Khôi phục mặc định” bên dưới chỉ đặt lại model và phong cách, không thay đổi quyền đọc hoặc ghi.</p>
          </section>

          <section className="lifeos-panel p-5 sm:p-6" aria-labelledby="ai-write-heading">
            <h2 id="ai-write-heading" className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white"><ShieldCheck className="h-5 w-5 text-indigo-500" /> Quyền ghi theo nhóm</h2>
            <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">Công việc, Lịch và Phát triển bản thân mặc định được đề xuất và lưu sau khi bạn xác nhận. Nhật ký, Tài chính, Thông báo và Cài đặt an toàn mặc định tắt. Quyền đọc và quyền ghi tách riêng; AI không tự lưu.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">{AI_WRITE_ACCESS_KEYS.filter(key => key !== 'lockedJournal' && key !== 'notes').map(key => <label key={key} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><span><span className="block text-sm font-semibold text-slate-900 dark:text-white">{AI_OPERATION_GROUPS[key].label}</span><span className="mt-1 block text-xs leading-5 text-slate-500 dark:text-slate-400">{AI_OPERATION_GROUPS[key].description}</span></span><input type="checkbox" role="switch" aria-label={`Cho phép AI ghi: ${AI_OPERATION_GROUPS[key].label}`} checked={writeAccess[key]} onChange={event => changeWrite(key, event.target.checked)} className="h-5 w-5 shrink-0 accent-indigo-600" /></label>)}</div>
            <label className={`mt-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700 ${!writeAccess.journal || access !== 'all_including_locked' ? 'opacity-60' : ''}`}><span><span className="block text-sm font-semibold text-slate-900 dark:text-white">Cho phép sửa/xóa nhật ký khóa</span><span className="mt-1 block text-xs leading-5 text-slate-500 dark:text-slate-400">Cần bật quyền ghi Nhật ký và quyền đọc “Bao gồm nhật ký khóa”. Tạo bài mới mặc định khóa không cần quyền đọc khóa.</span></span><input type="checkbox" role="switch" aria-label="Cho phép sửa/xóa nhật ký khóa" checked={writeAccess.lockedJournal} disabled={!writeAccess.journal || access !== 'all_including_locked'} onChange={event => changeWrite('lockedJournal', event.target.checked)} className="h-5 w-5 shrink-0 accent-indigo-600" /></label>
          </section>

          <section className="lifeos-panel p-5 sm:p-6" aria-labelledby="ai-model-heading">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 id="ai-model-heading" className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white"><Bot className="h-5 w-5 text-indigo-500" /> Chọn model</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Model được dùng cho tin nhắn mới. Quyền truy cập và quota phụ thuộc dự án Google.</p></div>
              <button type="button" onClick={checkModel} disabled={checking || !modelValid} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:text-indigo-300">{checking ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Gauge className="h-4 w-4" />}{checking ? 'Đang kiểm tra…' : 'Kiểm tra model'}</button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2" aria-label="Cấu hình nhanh"><button type="button" onClick={() => preset('default')} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:text-slate-200">Mặc định</button><button type="button" onClick={() => preset('quick')} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:text-slate-200">Nhanh & ngắn</button><button type="button" onClick={() => preset('deep')} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:text-slate-200">Chi tiết & chuyên nghiệp</button></div>
            <fieldset className="mt-5 grid gap-3 sm:grid-cols-2">
              <legend className="sr-only">Model Gemini</legend>
              <label className={`relative flex cursor-pointer gap-3 rounded-xl border p-4 transition ${draft.model === 'default' ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500 dark:border-indigo-400 dark:bg-indigo-950/30' : 'border-slate-200 hover:border-indigo-300 dark:border-slate-700 dark:hover:border-indigo-500'}`}>
                <input type="radio" name="ai-model" aria-label="Mặc định hệ thống" checked={draft.model === 'default'} onChange={() => chooseModel('default')} className="sr-only" />
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300"><Settings2 className="h-4 w-4" /></div>
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900 dark:text-white">Mặc định hệ thống</p><p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">Hiện dùng: {aiModelName(status?.model || DEFAULT_GEMINI_MODEL)}</p></div>
                {draft.model === 'default' && <CheckCircle2 className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />}
              </label>
              <details open={draft.model !== 'default' ? true : undefined} className="rounded-xl border border-slate-200 p-3 sm:col-span-2 dark:border-slate-700"><summary className="cursor-pointer text-sm font-semibold text-indigo-600 dark:text-indigo-400">Model nâng cao & ID tùy chỉnh</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">
              {AI_MODELS.map(option => {
                const Icon = modelIcon(option.id); const selected = !customMode && draft.model === option.id;
                return <label key={option.id} className={`relative flex cursor-pointer gap-3 rounded-xl border p-4 transition ${selected ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500 dark:border-indigo-400 dark:bg-indigo-950/30' : 'border-slate-200 hover:border-indigo-300 dark:border-slate-700 dark:hover:border-indigo-500'}`}>
                  <input type="radio" name="ai-model" aria-label={option.name} checked={selected} onChange={() => chooseModel(option.id)} className="sr-only" />
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${selected ? 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'}`}><Icon className="h-4 w-4" /></div>
                  <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-slate-900 dark:text-white">{option.name}</p><span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${option.access === 'Chỉ Paid tier' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'}`}>{option.badge}</span></div><p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{option.description}</p><p className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">{option.access}</p></div>
                  {selected && <CheckCircle2 className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />}
                </label>;
              })}
              <label className={`relative flex cursor-pointer gap-3 rounded-xl border p-4 transition sm:col-span-2 ${customSelected ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500 dark:border-indigo-400 dark:bg-indigo-950/30' : 'border-slate-200 hover:border-indigo-300 dark:border-slate-700 dark:hover:border-indigo-500'}`}>
                <input type="radio" name="ai-model" aria-label="Model khác" checked={customSelected} onChange={() => chooseModel('custom')} className="sr-only" />
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300"><WandSparkles className="h-4 w-4" /></div>
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900 dark:text-white">Model khác</p><p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">Nhập ID Gemini sinh văn bản nếu model chưa có trong danh sách.</p></div>
                {customSelected && <CheckCircle2 className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />}
              </label>
              </div></details>
            </fieldset>

            {customSelected && <div className="mt-4"><label htmlFor="custom-ai-model" className="text-sm font-medium text-slate-800 dark:text-slate-200">ID model Gemini</label><input id="custom-ai-model" value={customModel} onChange={event => changeCustomModel(event.target.value)} placeholder="gemini-..." autoComplete="off" spellCheck={false} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-600 dark:bg-slate-900 dark:text-white" /><p className={`mt-1 text-xs ${modelValid ? 'text-slate-500 dark:text-slate-400' : 'text-amber-700 dark:text-amber-300'}`}>{modelValid ? 'Ví dụ: gemini-4-carbon. Không cần tiền tố models/; model tùy chỉnh có thể cần Paid tier.' : 'Nhập ID bắt đầu bằng gemini-; chỉ dùng chữ, số, dấu chấm, gạch ngang hoặc gạch dưới.'}</p></div>}

            {diagnostic && <div role="status" className={`mt-4 rounded-xl border p-3 text-sm ${diagnostic.status === 'reachable' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200' : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200'}`}>{diagnostic.status === 'reachable' ? 'Model có thể truy cập (metadata). Kiểm tra này không tạo câu trả lời.' : diagnostic.status === 'not_configured' ? 'Gemini chưa được cấu hình trên máy chủ.' : diagnostic.status === 'not_tested' ? 'Không kiểm tra model qua proxy tùy chỉnh.' : diagnostic.message || `Không thể xác nhận model${diagnostic.code ? ` (Mã: ${diagnostic.code})` : ''}.`}</div>}
          </section>

          <section className="lifeos-panel p-5 sm:p-6" aria-labelledby="ai-style-heading">
            <h2 id="ai-style-heading" className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white"><WandSparkles className="h-5 w-5 text-indigo-500" /> Phong cách trả lời</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Điều chỉnh giọng điệu, độ dài và cách AI hỗ trợ bạn.</p>
            <fieldset className="mt-5"><legend className="text-sm font-semibold text-slate-800 dark:text-slate-200">Giọng điệu</legend><div className="mt-2 grid gap-2 sm:grid-cols-3">{AI_TONES.map(option => <label key={option.value} className={`cursor-pointer rounded-xl border p-3 transition ${draft.tone === option.value ? 'border-indigo-500 bg-indigo-50 dark:border-indigo-400 dark:bg-indigo-950/30' : 'border-slate-200 hover:border-indigo-300 dark:border-slate-700 dark:hover:border-indigo-500'}`}><input type="radio" name="ai-tone" aria-label={option.label} checked={draft.tone === option.value} onChange={() => change('tone', option.value)} className="sr-only" /><span className="block text-sm font-semibold text-slate-900 dark:text-white">{option.label}</span><span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{option.description}</span></label>)}</div></fieldset>
            <fieldset className="mt-5"><legend className="text-sm font-semibold text-slate-800 dark:text-slate-200">Độ dài phản hồi</legend><div className="mt-2 grid gap-2 sm:grid-cols-3">{AI_LENGTHS.map(option => <label key={option.value} className={`cursor-pointer rounded-xl border p-3 transition ${draft.responseLength === option.value ? 'border-indigo-500 bg-indigo-50 dark:border-indigo-400 dark:bg-indigo-950/30' : 'border-slate-200 hover:border-indigo-300 dark:border-slate-700 dark:hover:border-indigo-500'}`}><input type="radio" name="ai-length" aria-label={option.label} checked={draft.responseLength === option.value} onChange={() => change('responseLength', option.value)} className="sr-only" /><span className="block text-sm font-semibold text-slate-900 dark:text-white">{option.label}</span><span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{option.description}</span></label>)}</div></fieldset>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="ai-language" className="text-sm font-semibold text-slate-800 dark:text-slate-200">Ngôn ngữ trả lời</label><select id="ai-language" value={draft.language} onChange={event => change('language', event.target.value as AiPreferences['language'])} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-600 dark:bg-slate-900 dark:text-white">{AI_LANGUAGES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>
              <details open={draft.thinking !== 'auto' ? true : undefined} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><summary className="cursor-pointer text-sm font-semibold text-indigo-600 dark:text-indigo-400">Mức suy luận (nâng cao)</summary><div className="mt-2"><label htmlFor="ai-thinking" className="text-sm font-semibold text-slate-800 dark:text-slate-200">Mức suy luận</label><select id="ai-thinking" value={draft.thinking} disabled={thinkingOptions.length === 1} onChange={event => change('thinking', event.target.value as AiPreferences['thinking'])} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-400 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900 dark:text-white">{AI_THINKING.filter(option => thinkingOptions.includes(option.value)).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{thinkingOptions.length === 1 ? 'Model tùy chỉnh dùng mức mặc định của Google.' : 'Tự động ưu tiên tốc độ; mức cao có thể chậm hơn và dùng nhiều quota.'}</p></div></details>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><span><span className="block text-sm font-semibold text-slate-900 dark:text-white">Hỏi thêm khi thiếu dữ liệu</span><span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Không tự suy đoán số liệu cá nhân.</span></span><input type="checkbox" role="switch" aria-label="Hỏi thêm khi thiếu dữ liệu" checked={draft.askQuestions} onChange={event => change('askQuestions', event.target.checked)} className="h-5 w-5 shrink-0 accent-indigo-600" /></label>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><span><span className="block text-sm font-semibold text-slate-900 dark:text-white">Ưu tiên bước hành động</span><span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Đưa ra bước cụ thể khi phù hợp.</span></span><input type="checkbox" role="switch" aria-label="Ưu tiên bước hành động" checked={draft.useSteps} onChange={event => change('useSteps', event.target.checked)} className="h-5 w-5 shrink-0 accent-indigo-600" /></label>
            </div>
          </section>

          <section className="lifeos-panel p-5 sm:p-6" aria-labelledby="ai-instructions-heading"><details open={draft.customInstructions ? true : undefined}><summary className="cursor-pointer text-sm font-semibold text-indigo-600 dark:text-indigo-400">Hướng dẫn riêng (nâng cao)</summary>
            <h2 id="ai-instructions-heading" className="mt-3 flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white"><Info className="h-5 w-5 text-indigo-500" /> Hướng dẫn riêng</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Thêm cách bạn muốn trợ lý làm việc. Hướng dẫn này được gửi kèm mỗi tin nhắn; không nhập khóa API, mật khẩu hoặc dữ liệu nhạy cảm.</p>
            <label htmlFor="ai-instructions" className="sr-only">Hướng dẫn riêng cho AI</label>
            <textarea id="ai-instructions" value={draft.customInstructions} onChange={event => change('customInstructions', event.target.value)} maxLength={MAX_AI_INSTRUCTIONS} rows={5} placeholder="Ví dụ: Ưu tiên ví dụ bằng VND; hỏi tôi trước khi đưa ra giả định về thu nhập hoặc chi tiêu." className="mt-4 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-600 dark:bg-slate-900 dark:text-white" />
            <p className="mt-1 text-right text-xs text-slate-500 dark:text-slate-400">{draft.customInstructions.length}/{MAX_AI_INSTRUCTIONS}</p>
          </details></section>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-24">
          <section className="lifeos-panel p-5"><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Sparkles className="h-4 w-4 text-indigo-500" /> Tóm tắt cấu hình</h2><dl className="mt-4 space-y-3 text-sm"><div className="flex items-start justify-between gap-3"><dt className="text-slate-500 dark:text-slate-400">Model</dt><dd className="text-right font-medium text-slate-900 dark:text-white">{selectedName || 'Chưa chọn'}</dd></div><div className="flex items-start justify-between gap-3"><dt className="text-slate-500 dark:text-slate-400">Giọng điệu</dt><dd className="text-right font-medium text-slate-900 dark:text-white">{AI_TONES.find(option => option.value === draft.tone)?.label}</dd></div><div className="flex items-start justify-between gap-3"><dt className="text-slate-500 dark:text-slate-400">Độ dài</dt><dd className="text-right font-medium text-slate-900 dark:text-white">{AI_LENGTHS.find(option => option.value === draft.responseLength)?.label}</dd></div><div className="flex items-start justify-between gap-3"><dt className="text-slate-500 dark:text-slate-400">Ngôn ngữ</dt><dd className="text-right font-medium text-slate-900 dark:text-white">{AI_LANGUAGES.find(option => option.value === draft.language)?.label}</dd></div></dl><p className="mt-4 text-xs leading-5 text-slate-500 dark:text-slate-400">Áp dụng cho tin nhắn mới; không thay đổi lịch sử chat hiện tại.</p>{selectedModel?.access === 'Chỉ Paid tier' && <p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">Model này không có Free tier. Kiểm tra thanh toán và quota trước khi dùng.</p>}</section>
          <section className="lifeos-panel p-5"><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><ShieldCheck className="h-4 w-4 text-emerald-500" /> Quyền riêng tư</h2><p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">Cài đặt được lưu trong hồ sơ Supabase của bạn. Khóa Gemini vẫn chỉ nằm trên máy chủ; trang này không yêu cầu hoặc lưu khóa API. Quyền đọc chỉ áp dụng cho trợ lý chat, không tự mở rộng các nút Hỏi AI theo trang.</p><p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{statusError || (status?.configured === false ? 'Gemini chưa được cấu hình trên máy chủ.' : status?.configured ? 'Gemini đã được cấu hình trên máy chủ.' : 'Đang kiểm tra cấu hình Gemini…')}</p></section>
          <section className="lifeos-panel space-y-3 p-5"><div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200"><span className={`h-2 w-2 rounded-full ${dirty ? 'bg-amber-500' : 'bg-emerald-500'}`} />{dirty ? 'Có thay đổi chưa lưu' : user?.settings.ai || user?.settings.aiDataAccess !== undefined ? 'Đã lưu cho tài khoản' : 'Đang dùng mặc định'}</div>{error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">{error}</p>}{success && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{success}</p>}<button type="submit" disabled={!user || saving || !dirty || !modelValid} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{saving ? 'Đang lưu…' : 'Lưu cài đặt AI'}</button><button type="button" onClick={reset} disabled={saving || sameAiPreferences(draft, DEFAULT_AI_PREFERENCES)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:text-indigo-300"><RotateCcw className="h-4 w-4" /> Khôi phục mặc định</button></section>
        </aside>
      </form>
    </div>
  );
}
