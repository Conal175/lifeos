import { useRef, useState, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import { Plus, Trash2, X, DollarSign, AlertCircle, Edit2, Wallet, RefreshCw, CheckCircle } from 'lucide-react';
import { format, subDays } from 'date-fns';
import { Budget, Debt, Transaction } from '../types';
import { getLocalDateString, parseLocalDate } from '../utils/date';
import { getBudgetSpent, getDebtPaid, getDebtRemaining, debtPaymentBalance, parsePositiveAmount, roundMoney } from '../utils/finance';
import { deleteDebtRecord, recordDebtPayment, undoDebtPayment } from '../lib/supabase';
import { generateId } from '../utils/storage';
import { DataFeedback } from '../components/DataFeedback';
import { AiActionPanel } from '../components/AiActionPanel';

export function Budgets() {
  const { user } = useApp();
  const queryClient = useQueryClient();
  const { data: budgets = [], isLoading: loadB, addRecord: addB, updateRecord: updateB, deleteRecord: delB, error: budgetError, mutationError: budgetMutationError, isSaving: savingBudget, refetch: refetchBudgets } = useTableData<Budget>('budgets');
  const { data: debts = [], isLoading: loadD, addRecord: addD, updateRecord: updateD, error: debtError, mutationError: debtMutationError, isSaving: savingDebt, refetch: refetchDebts } = useTableData<Debt>('debts');
  const { data: transactions = [], error: transactionError, refetch: refetchTransactions } = useTableData<Transaction>('transactions', 'date', 365);
  const [actionError, setActionError] = useState<unknown>(null);
  const [actionPending, setActionPending] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const paymentRequest = useRef<string | null>(null);
  
  const isLoading = loadB || loadD;
  const financeUnavailable = Boolean(transactionError && transactions.length === 0);

  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [showDebtModal, setShowDebtModal] = useState(false);
  const [showCompleteDebtModal, setShowCompleteDebtModal] = useState(false);
  const [selectedDebtForComplete, setSelectedDebtForComplete] = useState<Debt | null>(null);
  const [createDebtTransaction, setCreateDebtTransaction] = useState(true);
  const [editingBudget, setEditingBudget] = useState<string | null>(null);
  const [editingDebt, setEditingDebt] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'budgets' | 'debts'>(() => new URLSearchParams(window.location.search).get('tab') === 'debts' ? 'debts' : 'budgets');
  
  const [budgetForm, setBudgetForm] = useState({ name: '', category: '', limit: '', period: 'month' as 'week' | 'month', startDate: getLocalDateString() });
  const [debtForm, setDebtForm] = useState({ type: 'owe' as 'owe' | 'owed', amount: '', person: '', description: '', dueDate: getLocalDateString() });

  const budgetsWithCalculatedSpent = useMemo(() => budgets.map(budget => {
    const { start, end, spent } = getBudgetSpent(budget, transactions);
    return { ...budget, spent, currentCycleStart: start, currentCycleEnd: end };
  }), [budgets, transactions]);

  // Tổng tiền còn lại của tất cả khoản nợ, tách theo hướng để không gộp lẫn hai chiều.
  const debtSummary = useMemo(() => debts.reduce((summary, debt) => {
    const remaining = getDebtRemaining(debt);
    return {
      remaining: roundMoney(summary.remaining + remaining),
      owe: roundMoney(summary.owe + (debt.type === 'owe' ? remaining : 0)),
      owed: roundMoney(summary.owed + (debt.type === 'owed' ? remaining : 0)),
    };
  }, { remaining: 0, owe: 0, owed: 0 }), [debts]);

  const resetBudgetForm = () => { setBudgetForm({ name: '', category: '', limit: '', period: 'month', startDate: getLocalDateString() }); setEditingBudget(null); };
  const resetDebtForm = () => { setDebtForm({ type: 'owe', amount: '', person: '', description: '', dueDate: getLocalDateString() }); setEditingDebt(null); };

  // Sau khi RPC ghi xong trên máy chủ: cập nhật số dư nợ ngay trên bộ nhớ đệm (không chờ tải lại),
  // rồi đồng bộ các truy vấn liên quan ở chế độ nền để lỗi mạng không làm thất bại thao tác đã ghi.
  const syncLinkedFinance = () => {
    void queryClient.invalidateQueries({ queryKey: ['transactions', user?.id] });
    void queryClient.invalidateQueries({ queryKey: ['debt_payments', user?.id] });
  };
  const applyDebtPatch = (id: string, values: Partial<Debt>) => {
    queryClient.setQueriesData<Debt[]>({ queryKey: ['debts', user?.id] }, current => Array.isArray(current) ? current.map(item => item.id === id ? { ...item, ...values } : item) : current);
  };
  const removeDebtFromCache = (id: string) => {
    queryClient.setQueriesData<Debt[]>({ queryKey: ['debts', user?.id] }, current => Array.isArray(current) ? current.filter(item => item.id !== id) : current);
  };
  const openPayment = (debt: Debt) => { setSelectedDebtForComplete(debt); setPaymentAmount(String(getDebtRemaining(debt))); paymentRequest.current = null; setActionError(null); setShowCompleteDebtModal(true); };
  const undoDebt = async (id: string) => {
    setActionPending(true); setActionError(null);
    try {
      await undoDebtPayment(id);
      // RPC hoàn tác không trả số liệu nên phải tải lại danh sách; lỗi đồng bộ chỉ làm mới dữ liệu, không báo thất bại thao tác.
      await refetchDebts().catch(() => {});
      syncLinkedFinance();
    } catch (error) { setActionError(error); } finally { setActionPending(false); }
  };
  const deleteDebt = async (id: string) => {
    setActionPending(true); setActionError(null);
    try { await deleteDebtRecord(id); removeDebtFromCache(id); syncLinkedFinance(); } catch (error) { setActionError(error); } finally { setActionPending(false); }
  };

  const handleEditBudget = (budget: typeof budgets[0]) => { 
    setActionError(null);
    setBudgetForm({ name: budget.name, category: budget.category || '', limit: budget.limit.toString(), period: budget.period, startDate: budget.startDate.split('T')[0] }); 
    setEditingBudget(budget.id); 
    setShowBudgetModal(true); 
  };
  const handleEditDebt = (debt: typeof debts[0]) => { 
    setActionError(null);
    setDebtForm({ type: debt.type, amount: debt.amount.toString(), person: debt.person, description: debt.description || '', dueDate: debt.dueDate ? debt.dueDate.split('T')[0] : getLocalDateString() });
    setEditingDebt(debt.id); 
    setShowDebtModal(true); 
  };

  const handleAddBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const limit = parsePositiveAmount(budgetForm.limit);
    if (limit === null) { setActionError('Giới hạn phải lớn hơn 0.'); return; }
    setActionError(null);
    const fields = { name: budgetForm.name, category: budgetForm.category || budgetForm.name, limit, period: budgetForm.period, startDate: budgetForm.startDate };
    const saved = editingBudget ? await updateB({ id: editingBudget, data: fields }) : await addB({ ...fields, spent: 0, userId: user?.id });
    if (saved) { resetBudgetForm(); setShowBudgetModal(false); }
  };

  const handleAddDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parsePositiveAmount(debtForm.amount);
    if (amount === null) { setActionError('Số tiền phải lớn hơn 0.'); return; }
    const current = debts.find(d => d.id === editingDebt);
    if (current && amount < getDebtPaid(current)) { setActionError('Không thể giảm khoản nợ xuống dưới số tiền đã thanh toán.'); return; }
    if (current && getDebtPaid(current) > 0 && current.type !== debtForm.type) { setActionError('Không thể đổi loại khoản nợ đã thanh toán.'); return; }
    setActionError(null);
    const fields = { type: debtForm.type, amount, person: debtForm.person, description: debtForm.description, dueDate: debtForm.dueDate };
    const saved = editingDebt ? await updateD({ id: editingDebt, data: fields }) : await addD({ ...fields, completed: false, paidAmount: 0, userId: user?.id });
    if (saved) { resetDebtForm(); setShowDebtModal(false); }
  };

  const handleConfirmCompleteDebt = async () => {
    if (!selectedDebtForComplete || actionPending) return;
    const amount = parsePositiveAmount(paymentAmount);
    if (amount === null || amount > getDebtRemaining(selectedDebtForComplete)) { setActionError('Số tiền phải lớn hơn 0 và không vượt quá phần nợ còn lại.'); return; }
    setActionPending(true); setActionError(null);
    const request = paymentRequest.current || (paymentRequest.current = generateId());
    let recorded = false;
    try {
      await recordDebtPayment(selectedDebtForComplete.id, amount, createDebtTransaction, getLocalDateString(), request);
      recorded = true;
    } catch (error) { setActionError(error); }
    if (recorded) {
      // Thanh toán đã ghi thành công: số dư nợ đổi ngay trên thẻ, không chờ tải lại từ máy chủ.
      applyDebtPatch(selectedDebtForComplete.id, debtPaymentBalance(selectedDebtForComplete, amount));
      syncLinkedFinance();
      setShowCompleteDebtModal(false); setSelectedDebtForComplete(null); paymentRequest.current = null;
    }
    setActionPending(false);
  };

  if (isLoading) return <div className="p-6 flex justify-center"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>;

  return (
    <div className="p-4 md:p-6 space-y-6">
      <DataFeedback error={budgetError || debtError || transactionError} mutationError={budgetMutationError || debtMutationError || actionError} onRetry={() => { if (budgetError) refetchBudgets(); if (debtError) refetchDebts(); if (transactionError) refetchTransactions(); }} />
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div><h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2"><Wallet className="w-7 h-7 text-indigo-600" /> Ngân sách & Quản lý Nợ</h1></div>
        <button onClick={() => { setActionError(null); if (activeTab === 'budgets') { resetBudgetForm(); setShowBudgetModal(true); } else { resetDebtForm(); setShowDebtModal(true); } }} className="flex items-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 text-white px-5 py-2.5 rounded-xl font-medium"><Plus className="w-5 h-5" /> {activeTab === 'budgets' ? 'Thêm ngân sách' : 'Thêm khoản nợ'}</button>
      </div>

      <AiActionPanel actions={['finance_explain', 'finance_scenario']} title="AI cho ngân sách & nợ" description="Chọn dữ liệu để giải thích hoặc tính kịch bản. AI không tự sửa ngân sách, giao dịch hay thanh toán." optionLabel="Chọn ngân sách hoặc khoản nợ" options={[...budgetsWithCalculatedSpent.map(budget => ({ id: budget.id, label: `Ngân sách: ${budget.name}`, value: `Hạn mức ${budget.limit} ₫; đã chi ${budget.spent} ₫; chu kỳ ${budget.period}; từ ${budget.currentCycleStart} đến ${budget.currentCycleEnd}.`, actions: ['finance_explain'] as const })), ...debts.map(debt => ({ id: debt.id, label: `Khoản nợ: ${debt.person}`, value: `${debt.type === 'owe' ? 'Tôi nợ' : 'Người khác nợ tôi'}; tổng ${debt.amount} ₫; còn ${getDebtRemaining(debt)} ₫; hạn ${debt.dueDate || 'chưa có'}.`, actions: (debt.type === 'owe' ? ['finance_explain', 'finance_scenario'] : ['finance_explain']) as ('finance_explain' | 'finance_scenario')[], scenario: { kind: 'debt' as const, remaining: getDebtRemaining(debt), monthly: 0, deadline: debt.dueDate || undefined } }))].map(option => ({ ...option, actions: [...option.actions] }))} scenarioKind="debt" />

      <div className="flex gap-1 p-1 bg-gray-100 dark:bg-gray-800 rounded-xl w-fit">
        <button onClick={() => setActiveTab('budgets')} className={`px-5 py-2.5 rounded-lg font-medium ${activeTab === 'budgets' ? 'bg-white dark:bg-gray-700 text-indigo-600 shadow-sm' : 'text-gray-500'}`}>💰 Ngân sách ({budgets.length})</button>
        <button onClick={() => setActiveTab('debts')} className={`px-5 py-2.5 rounded-lg font-medium ${activeTab === 'debts' ? 'bg-white dark:bg-gray-700 text-indigo-600 shadow-sm' : 'text-gray-500'}`}>📋 Quản lý Nợ ({debts.length})</button>
      </div>

      {activeTab === 'budgets' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {budgetsWithCalculatedSpent.map(budget => {
            const percentage = budget.limit > 0 ? Math.min((budget.spent / budget.limit) * 100, 100) : 0;
            const colors = percentage >= 100 ? { bg: 'bg-red-500', text: 'text-red-600' } : percentage >= 80 ? { bg: 'bg-yellow-500', text: 'text-yellow-600' } : { bg: 'bg-green-500', text: 'text-green-600' };
            
            return (
              <div key={budget.id} className="bg-white dark:bg-gray-800 rounded-2xl overflow-hidden border dark:border-gray-700 shadow-sm">
                <div className={`h-2 ${colors.bg}`} />
                <div className="p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h3 className="font-bold text-gray-900 dark:text-white text-lg">{budget.name}</h3>
                      {/* HIỂN THỊ CHU KỲ TỰ ĐỘNG GIA HẠN */}
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 flex items-center gap-1">
                        <RefreshCw className="w-3 h-3 text-indigo-500" /> 
                        Chu kỳ: {format(parseLocalDate(budget.currentCycleStart), 'dd/MM')} - {format(subDays(parseLocalDate(budget.currentCycleEnd), 1), 'dd/MM/yyyy')}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      <button onClick={() => handleEditBudget(budget)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><Edit2 className="w-4 h-4 text-gray-500" /></button>
                      <button onClick={() => delB(budget.id)} className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"><Trash2 className="w-4 h-4 text-red-500" /></button>
                    </div>
                  </div>
                  <div className="mb-2">
                    <div className="flex justify-between text-sm mb-2"><span className="text-gray-500 dark:text-gray-400">Đã chi</span><span className={`font-bold ${colors.text}`}>{financeUnavailable ? '—' : `${percentage.toFixed(0)}%`}</span></div>
                    <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-3"><div className={`h-3 rounded-full transition-all duration-500 ${colors.bg}`} style={{ width: `${percentage}%` }} /></div>
                    <div className="flex justify-between text-sm mt-2">
                      <span className="text-gray-600 dark:text-gray-400 font-medium">{financeUnavailable ? '—' : `${budget.spent.toLocaleString('vi-VN')} ₫`}</span>
                      <span className="text-gray-900 dark:text-white font-medium">{budget.limit.toLocaleString('vi-VN')} ₫</span>
                    </div>
                    <p className={`mt-2 text-sm font-semibold ${budget.limit - budget.spent < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{financeUnavailable ? 'Chưa có dữ liệu để tính số còn lại.' : `${budget.limit - budget.spent < 0 ? 'Vượt hạn mức' : 'Còn lại'}: ${Math.abs(budget.limit - budget.spent).toLocaleString('vi-VN')} ₫`}</p>
                  </div>
                </div>
              </div>
            );
          })}
          {budgets.length === 0 && !budgetError && <div className="col-span-full py-12 text-center text-gray-500">Chưa có ngân sách nào. Hãy tạo ngân sách đầu tiên!</div>}
        </div>
      )}

      {/* CÁC PHẦN NỢ VÀ MODAL DƯỚI ĐÂY GIỮ NGUYÊN (LƯỢC BỚT ĐỂ BẠN DỄ COPY) */}
      {activeTab === 'debts' && (
        <div className="space-y-3">
          {debts.length > 0 && (
            <div className="bg-white dark:bg-gray-800 rounded-2xl p-4 border dark:border-gray-700 shadow-sm flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Tổng tiền còn lại</p>
                <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">{debtSummary.remaining.toLocaleString('vi-VN')} ₫</p>
              </div>
              <p className="text-sm font-semibold text-gray-600 dark:text-gray-300">Tôi đang nợ: {debtSummary.owe.toLocaleString('vi-VN')} ₫ • Người khác nợ tôi: {debtSummary.owed.toLocaleString('vi-VN')} ₫</p>
            </div>
          )}
          {debts.map(debt => (
            <div key={debt.id} className={`bg-white dark:bg-gray-800 rounded-2xl p-4 border dark:border-gray-700 shadow-sm transition-all ${debt.completed ? 'opacity-60 bg-gray-50 dark:bg-gray-800/50' : ''}`}>
              <div className="flex flex-col md:flex-row justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className={`w-14 h-14 rounded-2xl flex items-center justify-center flex-shrink-0 ${debt.type === 'owe' ? 'bg-red-100 dark:bg-red-900/30' : 'bg-green-100 dark:bg-green-900/30'}`}>
                    {debt.type === 'owe' ? <AlertCircle className="w-7 h-7 text-red-600 dark:text-red-400" /> : <DollarSign className="w-7 h-7 text-green-600 dark:text-green-400" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-gray-900 dark:text-white text-lg truncate">{debt.person} <span className="text-sm font-normal text-gray-500 dark:text-gray-400">({debt.type === 'owe' ? 'Tôi đang nợ' : 'Người khác nợ tôi'})</span></h3>
                    <p className={`font-bold text-lg mt-0.5 ${debt.type === 'owe' ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}>{debt.completed ? 'Đã tất toán' : 'Còn lại'} {getDebtRemaining(debt).toLocaleString('vi-VN')} ₫</p>
                    <p className="mt-1 text-xs font-semibold text-gray-600 dark:text-gray-300">Tổng: {debt.amount.toLocaleString('vi-VN')} ₫ • Đã thanh toán: {getDebtPaid(debt).toLocaleString('vi-VN')} ₫</p>
                    {debt.dueDate && <p className="mt-1 text-xs text-gray-500">Hạn: {format(parseLocalDate(debt.dueDate), 'dd/MM/yyyy')}</p>}
                    {debt.description && <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 truncate">{debt.description}</p>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!debt.completed && <button onClick={() => openPayment(debt)} className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-xl text-sm font-medium transition-colors whitespace-nowrap">Thanh toán</button>}
                  {(debt.completed || getDebtPaid(debt) > 0) && <button onClick={() => undoDebt(debt.id)} disabled={actionPending} className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600 rounded-xl text-sm font-medium transition-colors whitespace-nowrap">Hoàn tác lần cuối</button>}
                  <button onClick={() => handleEditDebt(debt)} aria-label={`Sửa khoản nợ: ${debt.person}`} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"><Edit2 className="w-5 h-5 text-gray-500" /></button>
                  <button onClick={() => deleteDebt(debt.id)} disabled={actionPending} className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"><Trash2 className="w-5 h-5 text-red-500" /></button>
                </div>
              </div>
            </div>
          ))}
          {debts.length === 0 && !debtError && <div className="py-12 text-center text-gray-500">Tuyệt vời! Bạn không có khoản nợ nào.</div>}
        </div>
      )}

      {/* Modal Ngân sách */}
      {showBudgetModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md p-5 shadow-2xl animate-fadeIn">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold dark:text-white">{editingBudget ? 'Sửa ngân sách' : 'Thêm ngân sách mới'}</h2>
              <button onClick={() => setShowBudgetModal(false)} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><X className="w-5 h-5 text-gray-500"/></button>
            </div>
            <form onSubmit={handleAddBudget} className="space-y-4">
              <DataFeedback mutationError={budgetMutationError || actionError} />
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tên danh mục (VD: Ăn uống, Mua sắm) *</label>
                <input type="text" value={budgetForm.name} onChange={e => setBudgetForm({ ...budgetForm, name: e.target.value })} className="w-full p-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white focus:ring-2 focus:ring-indigo-500" required placeholder="Nhập tên danh mục..." />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Giới hạn chi tiêu (VNĐ) *</label>
                <input type="number" value={budgetForm.limit} onChange={e => setBudgetForm({ ...budgetForm, limit: e.target.value })} className="w-full p-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white focus:ring-2 focus:ring-indigo-500" required placeholder="VD: 5000000" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Chu kỳ</label>
                  <select value={budgetForm.period} onChange={e => setBudgetForm({ ...budgetForm, period: e.target.value as 'week' | 'month' })} className="w-full p-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white">
                    <option value="month">Hàng tháng</option>
                    <option value="week">Hàng tuần</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Ngày bắt đầu kỳ</label>
                  <input type="date" value={budgetForm.startDate} onChange={e => setBudgetForm({ ...budgetForm, startDate: e.target.value })} className="w-full p-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" required />
                </div>
              </div>
              <button type="submit" disabled={savingBudget} className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold transition-colors mt-2 disabled:opacity-50">Lưu ngân sách</button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nợ */}
      {showDebtModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md p-5 shadow-2xl animate-fadeIn">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold dark:text-white">{editingDebt ? 'Sửa khoản nợ' : 'Thêm khoản nợ mới'}</h2>
              <button onClick={() => setShowDebtModal(false)} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><X className="w-5 h-5 text-gray-500"/></button>
            </div>
            <form onSubmit={handleAddDebt} className="space-y-4">
              <DataFeedback mutationError={debtMutationError || actionError} />
              <div className="flex gap-2 bg-gray-100 dark:bg-gray-700 p-1 rounded-xl">
                <button type="button" onClick={() => setDebtForm({ ...debtForm, type: 'owe' })} className={`flex-1 py-2 rounded-lg font-medium transition-all ${debtForm.type === 'owe' ? 'bg-white dark:bg-gray-600 text-red-600 shadow-sm' : 'text-gray-500'}`}>Tôi đang nợ</button>
                <button type="button" onClick={() => setDebtForm({ ...debtForm, type: 'owed' })} className={`flex-1 py-2 rounded-lg font-medium transition-all ${debtForm.type === 'owed' ? 'bg-white dark:bg-gray-600 text-green-600 shadow-sm' : 'text-gray-500'}`}>Họ nợ tôi</button>
              </div>
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tên người liên quan *</label><input type="text" value={debtForm.person} onChange={e => setDebtForm({ ...debtForm, person: e.target.value })} className="w-full p-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" required /></div>
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Số tiền (VNĐ) *</label><input type="number" value={debtForm.amount} onChange={e => setDebtForm({ ...debtForm, amount: e.target.value })} className="w-full p-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" required /></div>
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Hạn trả / thu</label><input type="date" value={debtForm.dueDate} onChange={e => setDebtForm({ ...debtForm, dueDate: e.target.value })} className="w-full p-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" required /></div>
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Ghi chú thêm</label><input type="text" value={debtForm.description} onChange={e => setDebtForm({ ...debtForm, description: e.target.value })} className="w-full p-2.5 border dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" /></div>
              <button type="submit" disabled={savingDebt} className="w-full py-3 bg-indigo-600 text-white rounded-lg font-semibold disabled:opacity-50">Lưu khoản nợ</button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Xác nhận trả nợ */}
      {showCompleteDebtModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md p-6 shadow-2xl animate-fadeIn">
            <div className="flex items-center gap-3 mb-4"><div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center"><CheckCircle className="w-6 h-6 text-green-600" /></div><h2 className="text-xl font-bold dark:text-white">Ghi nhận thanh toán</h2></div>
            <p className="text-gray-600 dark:text-gray-300 mb-4">Khoản nợ của <strong>{selectedDebtForComplete?.person}</strong>. Có thể trả/thu từng phần.</p>
            <DataFeedback mutationError={actionError} />
            <label className="block text-sm dark:text-white mb-2">Số tiền thanh toán (còn {selectedDebtForComplete ? getDebtRemaining(selectedDebtForComplete).toLocaleString('vi-VN') : 0} ₫)</label>
            <input type="number" min="0.01" step="0.01" value={paymentAmount} onChange={e => { paymentRequest.current = null; setPaymentAmount(e.target.value); }} className="w-full mb-4 p-2 border rounded dark:bg-gray-700 dark:text-white" />
            <label className="flex items-start gap-3 mb-6 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-xl cursor-pointer"><input type="checkbox" checked={createDebtTransaction} onChange={e => { paymentRequest.current = null; setCreateDebtTransaction(e.target.checked); }} className="w-5 h-5 rounded text-indigo-600 mt-0.5" /><div><span className="block font-medium dark:text-white">Tự động tạo giao dịch liên kết</span><span className="block text-sm text-gray-500">Thu nợ được cộng vào Tổng thu, trả nợ được trừ vào Tổng chi; hoàn tác sẽ xóa giao dịch.</span></div></label>
            <div className="flex gap-3"><button onClick={() => setShowCompleteDebtModal(false)} className="flex-1 py-2.5 border dark:border-gray-600 rounded-xl font-medium dark:text-gray-300">Hủy</button><button onClick={handleConfirmCompleteDebt} disabled={actionPending} className="flex-1 py-2.5 bg-green-600 text-white rounded-xl font-medium disabled:opacity-50">Xác nhận</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
