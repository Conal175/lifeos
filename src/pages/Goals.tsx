import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import { SavingsGoal, SavingsMovement } from '../types';
import { Plus, Trash2, PiggyBank, Edit2, History, X } from 'lucide-react';
import { format } from 'date-fns';
import { getLocalDateString, parseLocalDate } from '../utils/date';
import { applySavingsMovement, deleteSavingsGoalRecord } from '../lib/supabase';
import { generateId } from '../utils/storage';
import { parsePositiveAmount } from '../utils/finance';
import { DataFeedback } from '../components/DataFeedback';
import { AiActionPanel } from '../components/AiActionPanel';

const goalColors = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#10b981'];

function SavingsHistory({ goal, onClose }: { goal: SavingsGoal; onClose: () => void }) {
  const { data: movements = [], isLoading, error, refetch } = useTableData<SavingsMovement>('savings_movements');
  const history = movements.filter(movement => movement.goalId === goal.id).sort((a, b) => {
    const dateOrder = b.date.localeCompare(a.date);
    return dateOrder || (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="presentation">
      <div role="dialog" aria-modal="true" aria-labelledby="savings-history-title" className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-lg p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 id="savings-history-title" className="text-lg font-bold dark:text-white flex items-center gap-2"><History className="w-5 h-5 text-indigo-600" /> Lịch sử quỹ: {goal.name}</h2>
          <button type="button" onClick={onClose} aria-label="Đóng lịch sử" className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700"><X className="w-5 h-5 text-gray-500" /></button>
        </div>
        <DataFeedback error={error} onRetry={refetch} />
        {isLoading ? <p role="status" className="py-6 text-center text-gray-500">Đang tải lịch sử…</p> : !error && (history.length === 0 ? <p className="py-6 text-center text-gray-500">Chưa có giao dịch nạp/rút được ghi nhận. Số dư có sẵn từ trước có thể không có lịch sử.</p> : (
          <ul className="divide-y dark:divide-gray-700 max-h-[60vh] overflow-y-auto">
            {history.map(movement => <li key={movement.id} className="py-3 flex items-center justify-between gap-3 text-sm">
              <div><p className="font-medium dark:text-white">{movement.direction === 'deposit' ? 'Nạp tiền' : 'Rút tiền'}</p><p className="text-gray-500">{format(parseLocalDate(movement.date), 'dd/MM/yyyy')}</p></div>
              <span className={`font-semibold whitespace-nowrap ${movement.direction === 'deposit' ? 'text-green-600' : 'text-red-600'}`}>{movement.direction === 'deposit' ? '+' : '−'}{movement.amount.toLocaleString('vi-VN')} ₫</span>
            </li>)}
          </ul>
        ))}
      </div>
    </div>
  );
}

interface GoalsProps { embedded?: boolean; openCreateOnMount?: boolean; onCreateClose?: () => void }

export function Goals({ embedded = false, openCreateOnMount = false, onCreateClose }: GoalsProps = {}) {
  const { user } = useApp();
  const queryClient = useQueryClient();
  const { data: savingsGoals = [], isLoading, addRecord: addG, updateRecord: updateG, error, refetch, mutationError, isSaving } = useTableData<SavingsGoal>('savings_goals');
  const [actionError, setActionError] = useState<unknown>(null);
  const [actionPending, setActionPending] = useState(false);
  const movementRequest = useRef<string | null>(null);

  const [showSavingsModal, setShowSavingsModal] = useState(openCreateOnMount);
  const closeSavingsModal = () => { setShowSavingsModal(false); onCreateClose?.(); };
  const Heading = embedded ? 'h2' : 'h1';
  const [historyGoal, setHistoryGoal] = useState<SavingsGoal | null>(null);
  const [editingGoal, setEditingGoal] = useState<string | null>(null);
  const [showAmountModal, setShowAmountModal] = useState<{show: boolean, goalId: string, type: 'deposit' | 'withdraw'} | null>(null);
  const [amountValue, setAmountValue] = useState('');
  const [createTransaction, setCreateTransaction] = useState(true);

  const [savingsForm, setSavingsForm] = useState({ name: '', icon: '💰', target: '', current: '', deadline: getLocalDateString(), color: goalColors[0] });

  const resetForm = () => { setSavingsForm({ name: '', icon: '💰', target: '', current: '', deadline: getLocalDateString(), color: goalColors[0] }); setEditingGoal(null); setActionError(null); };
  const refresh = () => { refetch(); queryClient.invalidateQueries({ queryKey: ['transactions', user?.id] }); queryClient.invalidateQueries({ queryKey: ['savings_movements', user?.id] }); };
  const openAmount = (goalId: string, type: 'deposit' | 'withdraw') => { movementRequest.current = null; setAmountValue(''); setActionError(null); setShowAmountModal({ show: true, goalId, type }); };
  const handleEditGoal = (goal: SavingsGoal) => { setSavingsForm({ name: goal.name, icon: goal.icon, target: goal.target.toString(), current: goal.current.toString(), deadline: goal.deadline ? goal.deadline.split('T')[0] : getLocalDateString(), color: goal.color }); setEditingGoal(goal.id); setShowSavingsModal(true); };

  const handleAddSavingsGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = parsePositiveAmount(savingsForm.target);
    if (target === null) { setActionError('Mục tiêu phải lớn hơn 0.'); return; }
    const fields = { name: savingsForm.name, icon: savingsForm.icon, target, deadline: savingsForm.deadline, color: savingsForm.color };
    const saved = editingGoal ? await updateG({ id: editingGoal, data: fields }) : await addG({ ...fields, current: 0, userId: user?.id });
    if (saved) { resetForm(); closeSavingsModal(); }
  };

  const handleAmountSubmit = async () => {
    if (!showAmountModal || actionPending) return;
    const amount = parsePositiveAmount(amountValue);
    if (amount === null) { setActionError('Số tiền phải lớn hơn 0 và tối đa 2 chữ số thập phân.'); return; }
    const goal = savingsGoals.find(g => g.id === showAmountModal.goalId);
    if (!goal) return;
    if (showAmountModal.type === 'withdraw' && amount > goal.current) { setActionError('Không thể rút nhiều hơn số tiền trong quỹ.'); return; }
    setActionPending(true); setActionError(null);
    const request = movementRequest.current || (movementRequest.current = generateId());
    try {
      await applySavingsMovement(goal.id, amount, showAmountModal.type, createTransaction, getLocalDateString(), request);
      refresh(); setShowAmountModal(null); setAmountValue(''); setCreateTransaction(true); movementRequest.current = null;
    } catch (error) { setActionError(error); } finally { setActionPending(false); }
  };

  const deleteGoal = async (goalId: string) => {
    setActionPending(true); setActionError(null);
    try { await deleteSavingsGoalRecord(goalId); refresh(); } catch (error) { setActionError(error); } finally { setActionPending(false); }
  };

  if (isLoading) return <div className="p-6 flex justify-center"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>;

  return (
    <div className={embedded ? 'space-y-6' : 'p-4 md:p-6 space-y-6'}>
      <DataFeedback error={error} mutationError={mutationError || actionError} onRetry={refetch} />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div><Heading className={`${embedded ? 'text-xl' : 'text-2xl'} font-bold text-gray-900 dark:text-white flex items-center gap-2`}><PiggyBank className="w-7 h-7 text-indigo-600" /> Quỹ tiết kiệm</Heading></div>
        <button onClick={() => { resetForm(); setShowSavingsModal(true); }} className="flex items-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 text-white px-5 py-2.5 rounded-xl font-medium"><Plus className="w-5 h-5" /> Tạo quỹ mới</button>
      </div>

      <AiActionPanel actions={['finance_scenario']} title="AI cho quỹ tiết kiệm" description="Chọn quỹ và nhập số tiền mỗi tháng. Ứng dụng tính kịch bản; AI chỉ giải thích và không tự nạp/rút tiền." optionLabel="Chọn quỹ tiết kiệm" options={savingsGoals.map(goal => ({ id: goal.id, label: goal.name, value: `Mục tiêu ${goal.target} ₫; hiện có ${goal.current} ₫; còn ${Math.max(0, goal.target - goal.current)} ₫; hạn ${goal.deadline || 'chưa có'}.`, scenario: { kind: 'savings' as const, remaining: Math.max(0, goal.target - goal.current), monthly: 0, deadline: goal.deadline || undefined } }))} scenarioKind="savings" />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {savingsGoals.map(goal => {
          const percentage = (goal.current / goal.target) * 100;
          return (
            <div key={goal.id} className="bg-white dark:bg-gray-800 rounded-2xl border dark:border-gray-700 overflow-hidden">
              <div className="p-4 border-b dark:border-gray-700" style={{ backgroundColor: `${goal.color}10` }}>
                <div className="flex justify-between">
                  <div className="flex items-center gap-3"><div className="text-2xl">{goal.icon}</div><h3 className="font-bold dark:text-white">{goal.name}</h3></div>
                  <div className="flex gap-1"><button type="button" aria-label={`Sửa quỹ: ${goal.name}`} onClick={() => handleEditGoal(goal)} className="p-1"><Edit2 className="w-4 h-4 text-gray-500" /></button><button type="button" aria-label={`Xóa quỹ: ${goal.name}`} onClick={() => deleteGoal(goal.id)} disabled={actionPending} className="p-1"><Trash2 className="w-4 h-4 text-red-500" /></button></div>
                </div>
              </div>
              <div className="p-4">
                <div className="flex justify-between mb-2"><span className="text-sm dark:text-gray-400">Tiến độ</span><span className="font-bold" style={{ color: goal.color }}>{percentage.toFixed(1)}%</span></div>
                <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-3 mb-3"><div className="h-3 rounded-full" style={{ width: `${Math.min(percentage, 100)}%`, backgroundColor: goal.color }} /></div>
                <div className="flex justify-between text-sm"><span className="dark:text-gray-400">{goal.current.toLocaleString('vi-VN')} ₫</span><span className="dark:text-white font-medium">{goal.target.toLocaleString('vi-VN')} ₫</span></div>
                <p className="mt-2 text-sm font-semibold text-indigo-600 dark:text-indigo-400">{goal.current >= goal.target ? 'Đã đạt mục tiêu' : `Còn ${Math.max(0, goal.target - goal.current).toLocaleString('vi-VN')} ₫`}</p>
              </div>
              <div className="px-4 pb-4 space-y-2">
                <div className="flex gap-2">
                  <button onClick={() => openAmount(goal.id, 'deposit')} className="flex-1 py-2 bg-green-600 text-white rounded-xl text-sm font-medium">Nạp tiền</button>
                  <button onClick={() => openAmount(goal.id, 'withdraw')} className="flex-1 py-2 bg-gray-200 dark:bg-gray-700 dark:text-white rounded-xl text-sm font-medium">Rút tiền</button>
                </div>
                <button type="button" onClick={() => setHistoryGoal(goal)} className="flex w-full items-center justify-center gap-1.5 py-1.5 text-sm text-indigo-600 dark:text-indigo-400 hover:underline"><History className="w-4 h-4" /> Lịch sử nạp/rút</button>
              </div>
            </div>
          );
        })}
      </div>

      {historyGoal && <SavingsHistory goal={historyGoal} onClose={() => setHistoryGoal(null)} />}

      {showSavingsModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="savings-goal-title" className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md p-4">
            <h2 id="savings-goal-title" className="text-lg font-bold mb-4 dark:text-white">{editingGoal ? 'Sửa quỹ' : 'Tạo quỹ'}</h2>
            <form onSubmit={handleAddSavingsGoal} className="space-y-4">
              <DataFeedback mutationError={mutationError || actionError} />
              <input type="text" value={savingsForm.name} onChange={e => setSavingsForm({ ...savingsForm, name: e.target.value })} className="w-full p-2 border rounded dark:bg-gray-700 dark:text-white" required placeholder="Tên quỹ *" />
              <input type="number" value={savingsForm.target} onChange={e => setSavingsForm({ ...savingsForm, target: e.target.value })} className="w-full p-2 border rounded dark:bg-gray-700 dark:text-white" required placeholder="Mục tiêu (₫) *" />
              <input type="date" value={savingsForm.deadline} onChange={e => setSavingsForm({ ...savingsForm, deadline: e.target.value })} className="w-full p-2 border rounded dark:bg-gray-700 dark:text-white" required />
              <div className="flex gap-2">
                <button type="button" onClick={closeSavingsModal} className="flex-1 p-2 border rounded">Hủy</button>
                <button type="submit" disabled={isSaving} className="flex-1 p-2 bg-indigo-600 text-white rounded disabled:opacity-50">Lưu</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAmountModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-sm p-4">
            <h2 className="text-lg font-bold mb-4 dark:text-white">{showAmountModal.type === 'deposit' ? 'Nạp tiền' : 'Rút tiền'}</h2>
            <DataFeedback mutationError={actionError} />
            <input type="number" aria-label="Số tiền nạp hoặc rút" value={amountValue} onChange={e => { movementRequest.current = null; setAmountValue(e.target.value); }} className="w-full p-2 border rounded dark:bg-gray-700 dark:text-white mb-2" required placeholder="Số tiền" />
            {showAmountModal.type === 'deposit' && (() => { const goal = savingsGoals.find(item => item.id === showAmountModal.goalId); const remaining = goal ? Math.max(0, goal.target - goal.current) : 0; return remaining > 0 ? <button type="button" onClick={() => { movementRequest.current = null; setAmountValue(String(remaining)); }} className="mb-4 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Nạp phần còn lại ({remaining.toLocaleString('vi-VN')} ₫)</button> : null; })()}
            <label className="flex items-center gap-2 mb-4 dark:text-white">
              <input type="checkbox" checked={createTransaction} onChange={e => { movementRequest.current = null; setCreateTransaction(e.target.checked); }} className="w-5 h-5" /> Ghi nhận chuyển tiền (không tính thu/chi)
            </label>
            <div className="flex gap-2">
              <button onClick={() => setShowAmountModal(null)} className="flex-1 p-2 border rounded">Hủy</button>
              <button onClick={handleAmountSubmit} disabled={actionPending} className="flex-1 p-2 bg-indigo-600 text-white rounded disabled:opacity-50">Xác nhận</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
