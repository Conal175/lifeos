import { useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import { Note, Task } from '../types';
import { Plus, Search, Pin, Trash2, X, Edit2, Sparkles } from 'lucide-react';
import { formatLocalDateTime } from '../utils/date';
import { DataFeedback } from '../components/DataFeedback';
import { AiActionPanel, aiScope, type AiApplySelection } from '../components/AiActionPanel';
import { aiRecordId, aiSubtaskId, normalizeAiTitle, uniqueAiTitles } from '../utils/ai-planning';

const noteColors = ['#fef3c7', '#dcfce7', '#dbeafe', '#fce7f3', '#f3e8ff', '#fef9c3', '#e0f2fe', '#ffe4e6'];

export function Notes() {
  const { user } = useApp();
  const { data: notes = [], isLoading, addRecord, updateRecord, deleteRecord, error, refetch, mutationError, isSaving } = useTableData<Note>('notes');
  const { data: tasks = [], addRecord: addTask, refetch: refetchTasks } = useTableData<Task>('tasks');
  
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [quickNote, setQuickNote] = useState('');
  const [aiNote, setAiNote] = useState<Note | null>(null);
  const [aiToken, setAiToken] = useState(0);
  const quickBusy = useRef(false);
  const [form, setForm] = useState({ title: '', content: '', color: noteColors[0], pinned: false });

  const filtered = notes
    .filter(n => n.title.toLowerCase().includes(search.toLowerCase()) || n.content.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const saved = editId ? await updateRecord({ id: editId, data: { ...form, updatedAt: now } }) : await addRecord({ ...form, userId: user?.id, createdAt: now, updatedAt: now });
    if (saved) { setForm({ title: '', content: '', color: noteColors[0], pinned: false }); setEditId(null); setShowModal(false); }
  };

  const handleEdit = (note: Note) => {
    setForm({ title: note.title, content: note.content, color: note.color, pinned: note.pinned });
    setEditId(note.id);
    setShowModal(true);
  };

  const addQuickNote = async (event: React.FormEvent) => {
    event.preventDefault(); const content = quickNote.trim(); if (!content || quickBusy.current) return;
    quickBusy.current = true;
    try { const now = new Date().toISOString(); const saved = await addRecord({ title: content.split('\n')[0].slice(0, 80), content, color: noteColors[0], pinned: false, createdAt: now, updatedAt: now }); if (saved) setQuickNote(''); }
    finally { quickBusy.current = false; }
  };

  const askAboutNote = (note: Note) => { setAiNote(note); setAiToken(value => value + 1); };

  const togglePinNote = (id: string) => {
    const note = notes.find(n => n.id === id);
    if (note) updateRecord({ id, data: { pinned: !note.pinned, updatedAt: new Date().toISOString() } });
  };

  const saveAiTasks = async (selection: AiApplySelection) => {
    if (!selection.tasks?.length) return;
    const latest = await refetchTasks?.();
    if (latest?.error) throw new Error('Không thể kiểm tra công việc hiện có. Vui lòng thử lại.');
    const current = [...(latest?.data || tasks)];
    const source = selection.sourceId || 'manual-note';
    const sourceNote = notes.find(note => note.id === source);
    const scope = aiScope(user?.id, source, 'note_tasks', '');
    let saved = 0; let skipped = 0;
    for (const task of selection.tasks) {
      if (current.some(item => normalizeAiTitle(item.title) === normalizeAiTitle(task.title))) { skipped++; continue; }
      const id = aiRecordId(`${scope}|${normalizeAiTitle(task.title)}`);
      const steps = uniqueAiTitles(task.steps || []);
      const success = await addTask({ id, title: task.title.trim(), description: sourceNote ? `Từ ghi chú: ${sourceNote.title}` : 'Gợi ý từ ghi chú', priority: task.priority || 'medium', dueDate: task.dueDate || null, category: 'Công việc', status: 'todo', completed: false, createdAt: new Date().toISOString(), subtasks: steps.map(title => ({ id: aiSubtaskId(id, title), title, completed: false, status: 'todo', priority: 'medium', ...(task.dueDate ? { dueDate: task.dueDate } : {}) })) });
      if (!success) throw new Error('Không thể lưu một công việc. Các mục đã lưu sẽ không bị tạo lại khi thử lại.');
      current.push({ id, title: task.title.trim() } as Task); saved++;
    }
    return `Đã lưu ${saved} công việc${skipped ? `; bỏ qua ${skipped} công việc đã có` : ''}.`;
  };

  if (isLoading) return <div className="p-6 flex justify-center"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>;

  return (
    <div className="p-6 space-y-6">
      <DataFeedback error={error} mutationError={mutationError} onRetry={refetch} />
      <div className="flex items-center justify-between flex-wrap gap-4">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">📝 Ghi chú</h1>
        <button onClick={() => { setEditId(null); setForm({ title: '', content: '', color: noteColors[0], pinned: false }); setShowModal(true); }}
          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg transition-colors">
          <Plus className="w-5 h-5" /> Ghi chú mới
        </button>
      </div>

      <form onSubmit={addQuickNote} className="flex gap-2 rounded-xl border border-indigo-200 bg-white p-2 dark:border-indigo-800 dark:bg-gray-800"><input aria-label="Ghi nhanh" placeholder="Ghi nhanh… (Enter để lưu)" value={quickNote} onChange={event => setQuickNote(event.target.value)} className="min-w-0 flex-1 rounded-lg border-0 bg-transparent px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-indigo-400 dark:text-white" /><button type="submit" disabled={isSaving || !quickNote.trim()} className="shrink-0 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">Ghi nhanh</button></form>

      <AiActionPanel actions={['note_summary', 'note_tasks']} title="AI cho ghi chú" description="Chọn một ghi chú, xem hoặc bôi đen đoạn muốn gửi; công việc chỉ được lưu sau khi bạn xác nhận." optionLabel="Chọn ghi chú (không tự gửi)" options={notes.map(note => ({ id: note.id, label: note.title, value: note.content, text: note.content }))} textLabel="Đoạn ghi chú muốn gửi" initialText={aiNote?.content} openToken={aiToken} sourceKey={aiNote?.id || 'manual-note'} onApply={saveAiTasks} />

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
        <input type="text" aria-label="Tìm kiếm ghi chú" placeholder="Tìm kiếm ghi chú..." value={search} onChange={e => setSearch(e.target.value)}
          className="w-full pl-10 pr-4 py-2 border dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {filtered.length === 0 ? (
          <div className="col-span-full text-center py-12 text-gray-500 dark:text-gray-400">{error ? 'Không thể hiển thị ghi chú. Vui lòng thử lại.' : 'Không tìm thấy ghi chú'}</div>
        ) : filtered.map(note => (
          <div key={note.id} className="rounded-xl p-4 shadow-sm border dark:border-gray-700 relative group animate-fadeIn"
            style={{ backgroundColor: note.color + '40' }}>
            <button type="button" onClick={() => handleEdit(note)} aria-label={`Mở ghi chú: ${note.title}`} className="block w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"><h3 className="mb-2 truncate pr-28 font-semibold text-gray-900 dark:text-white">{note.title}</h3>{note.pinned && <span className="mb-2 block text-xs">📌 Đã ghim</span>}<p className="line-clamp-6 whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{note.content}</p><p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{formatLocalDateTime(note.updatedAt)}</p></button>
            <div className="absolute right-3 top-3 flex gap-1 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
              <button type="button" aria-label={`Hỏi AI về ghi chú: ${note.title}`} onClick={() => askAboutNote(note)} className="rounded p-1 text-indigo-500 hover:bg-indigo-100 dark:hover:bg-indigo-900/30"><Sparkles className="h-4 w-4" /></button>
              <button type="button" aria-label={`${note.pinned ? 'Bỏ ghim' : 'Ghim'}: ${note.title}`} onClick={() => togglePinNote(note.id)} className={`p-1 rounded ${note.pinned ? 'text-indigo-600' : 'text-gray-400 hover:text-gray-600'}`}><Pin className="w-4 h-4" /></button>
              <button type="button" aria-label={`Sửa ghi chú: ${note.title}`} onClick={() => handleEdit(note)} className="p-1 rounded text-gray-400 hover:text-gray-600"><Edit2 className="w-4 h-4" /></button>
              <button type="button" aria-label={`Xóa ghi chú: ${note.title}`} onClick={() => deleteRecord(note.id)} className="p-1 rounded text-gray-400 hover:text-red-500"><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>
        ))}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white animate-fadeIn dark:bg-gray-800">
            <div className="p-4 border-b dark:border-gray-700 flex justify-between items-center">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{editId ? 'Chỉnh sửa' : 'Ghi chú mới'}</h2>
              <button onClick={() => setShowModal(false)}><X className="w-5 h-5 text-gray-500" /></button>
            </div>
            <form onSubmit={handleSubmit} className="p-4 space-y-4">
              <DataFeedback mutationError={mutationError} />
              <input type="text" placeholder="Tiêu đề *" required value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" />
              <textarea placeholder="Nội dung" value={form.content} onChange={e => setForm({ ...form, content: e.target.value })} className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white resize-none" rows={8} />
              <AiActionPanel actions={['note_summary', 'note_tasks']} title="AI cho ghi chú đang viết" triggerLabel="Hỏi AI về ghi chú này" textLabel="Đoạn ghi chú muốn gửi" initialText={form.content} sourceKey={editId || form.title || 'manual-note'} onApply={saveAiTasks} />
              <div className="flex gap-2 flex-wrap">
                {noteColors.map(c => <button key={c} type="button" onClick={() => setForm({ ...form, color: c })} className={`w-8 h-8 rounded-lg transition-all ${form.color === c ? 'ring-2 ring-offset-2 ring-gray-400 scale-110' : ''}`} style={{ backgroundColor: c }} />)}
              </div>
              <label className="flex items-center gap-2 cursor-pointer dark:text-white">
                <input type="checkbox" checked={form.pinned} onChange={e => setForm({ ...form, pinned: e.target.checked })} className="w-4 h-4 rounded text-indigo-600" />
                📌 Ghim lên đầu
              </label>
              <button type="submit" disabled={isSaving} className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-2 rounded-lg font-medium disabled:opacity-50">{editId ? 'Cập nhật' : 'Tạo ghi chú'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
