import { useEffect, useState, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import { Transaction, Budget } from '../types';
import { Plus, Search, Trash2, Edit2, X, Filter } from 'lucide-react';
import { format, startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfYear, endOfYear, parseISO } from 'date-fns';
import { DataFeedback } from '../components/DataFeedback';
import { AiActionPanel, type AiApplySelection } from '../components/AiActionPanel';
import { calendarDate, getLocalDateString, parseLocalDate, todayDate } from '../utils/date';
import { isLinkedTransaction, parsePositiveAmount, summarizeTransactions } from '../utils/finance';

type DateFilterType = 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';

export function Finance() {
  const { user } = useApp();
  const { data: transactions = [], isLoading: loadT, addRecord, updateRecord, deleteRecord, error: transactionError, mutationError, isSaving, refetch } = useTableData<Transaction>('transactions');
  const { data: budgets = [], isLoading: loadB, error: budgetError, refetch: refetchBudgets } = useTableData<Budget>('budgets');
  const [validationError, setValidationError] = useState('');
  const isLoading = loadT || loadB;

  const categories = useMemo(() => {
    const budgetCategories = budgets.map(b => b.category || b.name).filter(Boolean);
    const historical = transactions.map(transaction => transaction.category).filter(Boolean);
    const base = budgetCategories.length ? budgetCategories : ['Chưa phân loại'];
    return Array.from(new Set([...base, ...historical, 'Lãi ngân hàng']));
  }, [budgets, transactions]);

  const [showModal, setShowModal] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilterType>('all');
  const [customDateFrom, setCustomDateFrom] = useState('');
  const [customDateTo, setCustomDateTo] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<'date' | 'amount'>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [formData, setFormData] = useState({
    type: 'expense' as 'income' | 'expense' | 'transfer',
    amount: '', category: categories[0] || 'Chưa phân loại', description: '', tags: '',
    date: getLocalDateString()
  });

  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    transactions.forEach(t => t.tags?.forEach(tag => tagSet.add(tag)));
    return Array.from(tagSet);
  }, [transactions]);

  const getDateRange = (filterType: DateFilterType): { start?: Date; end?: Date } | null => {
    const now = todayDate();
    switch (filterType) {
      case 'today': return { start: startOfDay(now), end: endOfDay(now) };
      case 'week': return { start: startOfWeek(now, { weekStartsOn: 1 }), end: endOfWeek(now, { weekStartsOn: 1 }) };
      case 'month': return { start: startOfMonth(now), end: endOfMonth(now) };
      case 'year': return { start: startOfYear(now), end: endOfYear(now) };
      case 'custom': return customDateFrom || customDateTo ? { ...(customDateFrom ? { start: startOfDay(parseISO(customDateFrom)) } : {}), ...(customDateTo ? { end: endOfDay(parseISO(customDateTo)) } : {}) } : null;
      default: return null;
    }
  };

  const filteredTransactions = useMemo(() => {
    let result = transactions;
    if (typeFilter !== 'all') result = result.filter(t => t.type === typeFilter);
    if (searchTerm.trim()) {
      const fold = (value: string) => value.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
      const term = fold(searchTerm.trim());
      result = result.filter(t => fold(t.description || '').includes(term) || fold(t.category).includes(term) || fold(String(t.amount)).includes(term) || t.tags?.some(tag => fold(tag).includes(term)));
    }
    const dateRange = getDateRange(dateFilter);
    if (dateFilter === 'custom' && (!dateRange || customDateFrom && customDateTo && customDateFrom > customDateTo)) return [];
    if (dateRange) result = result.filter(t => { const date = parseLocalDate(t.date); return (!dateRange.start || date >= dateRange.start) && (!dateRange.end || date <= dateRange.end); });
    if (selectedCategories.length > 0) result = result.filter(t => selectedCategories.includes(t.category));
    if (selectedTags.length > 0) result = result.filter(t => t.tags?.some(tag => selectedTags.includes(tag)));
    
    return [...result].sort((a, b) => {
      const comparison = sortBy === 'date' ? parseLocalDate(a.date).getTime() - parseLocalDate(b.date).getTime() : a.amount - b.amount;
      return comparison ? (sortOrder === 'desc' ? -comparison : comparison) : a.id.localeCompare(b.id);
    });
  }, [transactions, typeFilter, searchTerm, dateFilter, customDateFrom, customDateTo, selectedCategories, selectedTags, sortBy, sortOrder]);

  const { net: filteredBalance, income: totalIncome, expense: totalExpense, transfer: totalTransfer } = summarizeTransactions(filteredTransactions);
  const unavailable = Boolean(transactionError && transactions.length === 0);
  const totalPages = Math.max(1, Math.ceil(filteredTransactions.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visibleTransactions = filteredTransactions.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const invalidDateRange = dateFilter === 'custom' && Boolean(customDateFrom && customDateTo && customDateFrom > customDateTo);
  useEffect(() => { setPage(1); }, [typeFilter, searchTerm, dateFilter, customDateFrom, customDateTo, selectedCategories, selectedTags, sortBy, sortOrder]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parsePositiveAmount(formData.amount);
    if (amount === null) { setValidationError('Số tiền phải lớn hơn 0 và tối đa 2 chữ số thập phân.'); return; }
    setValidationError('');
    const tagsArray = formData.tags.split(',').map(t => t.trim()).filter(t => t);
    const txData = { type: formData.type, amount, category: editingTransaction || categories.includes(formData.category) ? formData.category : categories[0], description: formData.description, tags: tagsArray, date: formData.date };
    const saved = editingTransaction ? await updateRecord({ id: editingTransaction, data: txData }) : await addRecord({ ...txData, userId: user?.id });
    if (saved) { resetForm(); setShowModal(false); }
  };

  const resetForm = () => {
    setFormData({ type: 'expense', amount: '', category: categories[0] || 'Chưa phân loại', description: '', tags: '', date: getLocalDateString() });
    setEditingTransaction(null); setValidationError('');
  };

  const resetFilters = () => {
    setTypeFilter('all'); setSearchTerm(''); setDateFilter('all'); setCustomDateFrom(''); setCustomDateTo(''); setSelectedCategories([]); setSelectedTags([]); setSortBy('date'); setSortOrder('desc');
  };

  const handleEdit = (transaction: Transaction) => {
    if (isLinkedTransaction(transaction)) return;
    setFormData({ type: transaction.type, amount: transaction.amount.toString(), category: transaction.category, description: transaction.description || '', tags: transaction.tags?.join(', ') || '', date: calendarDate(transaction.date) });
    setEditingTransaction(transaction.id); setShowModal(true);
  };

  const activeFiltersCount = [typeFilter !== 'all', dateFilter !== 'all', selectedCategories.length > 0, selectedTags.length > 0].filter(Boolean).length;
  const applyCategory = async (selection: AiApplySelection) => {
    const category = selection.categories?.[0];
    if (!category || !categories.includes(category)) throw new Error('Danh mục không có trong ngân sách hiện tại. Vui lòng chọn danh mục khác.');
    setFormData(previous => ({ ...previous, category }));
    return `Đã chọn danh mục “${category}” trong biểu mẫu; giao dịch chưa được lưu.`;
  };

  if (isLoading) return <div className="p-6 flex justify-center"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>;

  return (
    <div className="p-4 md:p-6 space-y-6">
      <DataFeedback error={transactionError || budgetError} mutationError={mutationError || validationError} onRetry={() => { if (transactionError) refetch(); if (budgetError) refetchBudgets(); }} />
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">💰 Giao dịch Thu - Chi</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Quản lý và theo dõi các giao dịch tài chính của bạn</p>
        </div>
        <button onClick={() => { resetForm(); setShowModal(true); }} className="flex items-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white px-5 py-2.5 rounded-xl transition-all shadow-lg font-medium">
          <Plus className="w-5 h-5" /> Thêm giao dịch
        </button>
      </div>

      <AiActionPanel actions={['finance_explain']} title="AI giải thích thu – chi" description="Chọn dữ liệu bạn muốn gửi. AI chỉ giải thích; không tự sửa giao dịch hay thanh toán." optionLabel="Chọn phạm vi hoặc giao dịch (tối đa 20 mục)" options={[{ id: 'totals', label: 'Tổng thu/chi theo bộ lọc', value: `Tổng thu ${totalIncome} ₫; tổng chi ${totalExpense} ₫; chênh lệch ${filteredBalance} ₫; ${filteredTransactions.length} giao dịch theo bộ lọc; chuyển tiền nội bộ ${totalTransfer} ₫ không tính vào thu/chi.` }, ...filteredTransactions.slice(0, 19).map(transaction => ({ id: transaction.id, label: `${transaction.category} · ${transaction.amount.toLocaleString('vi-VN')} ₫`, value: `${transaction.type}; ${transaction.amount} ₫; ${transaction.category}; ${transaction.date}${transaction.description ? `; ${transaction.description.slice(0, 180)}` : ''}` }))]} />

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm border dark:border-gray-700">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Thu – chi trong kỳ (theo lọc)</p>
          <p className="text-xs text-gray-500 mb-1">Toàn bộ lịch sử; không có số dư đầu kỳ/tài khoản.</p>
          <p className={`text-2xl font-bold ${filteredBalance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>{unavailable ? '—' : `${filteredBalance >= 0 ? '+' : ''}${filteredBalance.toLocaleString('vi-VN')} ₫`}</p>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm border dark:border-gray-700">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Tổng thu</p>
          <p className="text-2xl font-bold text-green-600 dark:text-green-400">{unavailable ? '—' : `+${totalIncome.toLocaleString('vi-VN')} ₫`}</p>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm border dark:border-gray-700">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Tổng chi</p>
          <p className="text-2xl font-bold text-red-600 dark:text-red-400">{unavailable ? '—' : `-${totalExpense.toLocaleString('vi-VN')} ₫`}</p>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm border dark:border-gray-700">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Chuyển tiền nội bộ</p>
          <p className="text-2xl font-bold text-blue-600 dark:text-blue-400">{unavailable ? '—' : `${totalTransfer.toLocaleString('vi-VN')} ₫`}</p>
          <p className="text-xs text-gray-500 mt-1">Không tính vào thu/chi.</p>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input type="text" placeholder="Tìm kiếm..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="w-full pl-10 pr-4 py-3 border dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-gray-800 dark:text-white" />
        </div>
        <button onClick={() => setShowFilters(!showFilters)} className={`flex items-center gap-2 px-4 py-3 rounded-xl font-medium transition-all ${showFilters || activeFiltersCount > 0 ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-gray-800 border dark:border-gray-600 text-gray-700 dark:text-gray-300'}`}>
          <Filter className="w-5 h-5" /> Bộ lọc nâng cao {activeFiltersCount > 0 && <span className="bg-white text-indigo-600 px-2 py-0.5 rounded-full text-xs font-bold">{activeFiltersCount}</span>}
        </button>
      </div>

      {showFilters && <div className="bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-xl p-4 flex flex-wrap gap-3 text-sm">
        <select aria-label="Loại giao dịch" value={typeFilter} onChange={e => setTypeFilter(e.target.value as typeof typeFilter)} className="border rounded-lg p-2 dark:bg-gray-700 dark:text-white"><option value="all">Tất cả loại</option><option value="income">Thu</option><option value="expense">Chi</option><option value="transfer">Chuyển tiền</option></select>
        <select aria-label="Khoảng ngày" value={dateFilter} onChange={e => setDateFilter(e.target.value as DateFilterType)} className="border rounded-lg p-2 dark:bg-gray-700 dark:text-white"><option value="all">Tất cả ngày</option><option value="today">Hôm nay</option><option value="week">Tuần này</option><option value="month">Tháng này</option><option value="year">Năm này</option><option value="custom">Tùy chọn</option></select>
        {dateFilter === 'custom' && <><input aria-label="Từ ngày" type="date" value={customDateFrom} onChange={e => setCustomDateFrom(e.target.value)} className="border rounded p-2 dark:bg-gray-700 dark:text-white" /><input aria-label="Đến ngày" type="date" value={customDateTo} onChange={e => setCustomDateTo(e.target.value)} className="border rounded p-2 dark:bg-gray-700 dark:text-white" /></>}
        <select aria-label="Danh mục" value={selectedCategories[0] || ''} onChange={e => setSelectedCategories(e.target.value ? [e.target.value] : [])} className="border rounded-lg p-2 dark:bg-gray-700 dark:text-white"><option value="">Tất cả danh mục</option>{Array.from(new Set([...categories, ...transactions.map(t => t.category)])).map(category => <option key={category} value={category}>{category}</option>)}</select>
        <select aria-label="Thẻ" value={selectedTags[0] || ''} onChange={e => setSelectedTags(e.target.value ? [e.target.value] : [])} className="border rounded-lg p-2 dark:bg-gray-700 dark:text-white"><option value="">Tất cả thẻ</option>{allTags.map(tag => <option key={tag} value={tag}>{tag}</option>)}</select>
        <select aria-label="Sắp xếp" value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)} className="border rounded-lg p-2 dark:bg-gray-700 dark:text-white"><option value="date">Ngày</option><option value="amount">Số tiền</option></select>
        <button onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')} className="border rounded-lg px-3">{sortOrder === 'desc' ? 'Giảm dần' : 'Tăng dần'}</button><button onClick={resetFilters} className="text-indigo-600">Đặt lại</button>
        {invalidDateRange && <p role="alert" className="w-full text-sm text-red-600 dark:text-red-400">Ngày bắt đầu không được sau ngày kết thúc.</p>}
        {dateFilter === 'custom' && !customDateFrom && !customDateTo && <p className="w-full text-xs text-gray-500">Chọn ít nhất một ngày để lọc.</p>}
      </div>}

      {/* Transactions List */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border dark:border-gray-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th className="px-4 py-3 text-left text-sm font-semibold text-gray-600 dark:text-gray-300">Ngày</th>
                <th className="px-4 py-3 text-left text-sm font-semibold text-gray-600 dark:text-gray-300">Loại</th>
                <th className="px-4 py-3 text-left text-sm font-semibold text-gray-600 dark:text-gray-300">Danh mục</th>
                <th className="px-4 py-3 text-left text-sm font-semibold text-gray-600 dark:text-gray-300">Mô tả</th>
                <th className="px-4 py-3 text-left text-sm font-semibold text-gray-600 dark:text-gray-300">Tags</th>
                <th className="px-4 py-3 text-right text-sm font-semibold text-gray-600 dark:text-gray-300">Số tiền</th>
                <th className="px-4 py-3 text-right text-sm font-semibold text-gray-600 dark:text-gray-300">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-gray-700">
              {filteredTransactions.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-12 text-center text-gray-500">{transactionError ? 'Không thể hiển thị giao dịch. Vui lòng thử lại.' : invalidDateRange ? 'Khoảng ngày không hợp lệ.' : dateFilter === 'custom' && !customDateFrom && !customDateTo ? 'Chọn ít nhất một ngày để lọc.' : 'Không có giao dịch nào'}</td></tr>
              ) : (
                visibleTransactions.map(t => (
                  <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                    <td className="px-4 py-3 text-sm font-medium dark:text-white">{format(parseLocalDate(t.date), 'dd/MM/yyyy')}</td>
                    <td className="px-4 py-3"><span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-semibold ${t.type === 'income' ? 'bg-green-100 text-green-700' : t.type === 'transfer' ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'}`}>{t.type === 'income' ? 'Thu' : t.type === 'transfer' ? 'Chuyển tiền' : 'Chi'}</span></td>
                    <td className="px-4 py-3 text-sm dark:text-white">{t.category}</td>
                    <td className="px-4 py-3 text-sm dark:text-white truncate max-w-[200px]">{t.description || '-'}</td>
                    <td className="px-4 py-3 flex gap-1 flex-wrap">{t.tags?.map((tag, i) => <span key={i} className="px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded text-xs">#{tag}</span>)}</td>
                    <td className={`px-4 py-3 text-sm font-bold text-right ${t.type === 'income' ? 'text-green-600' : t.type === 'transfer' ? 'text-blue-600' : 'text-red-600'}`}>{t.type === 'transfer' ? '' : t.type === 'income' ? '+' : '-'}{t.amount.toLocaleString('vi-VN')} ₫</td>
                    <td className="px-4 py-3 text-right">
                      {isLinkedTransaction(t) ? <span className="text-xs text-gray-500">Từ quỹ/nợ</span> : <><button type="button" aria-label={`Sửa giao dịch: ${t.description || t.category}`} onClick={() => handleEdit(t)} className="p-2 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg"><Edit2 className="w-4 h-4 text-gray-500" /></button><button type="button" aria-label={`Xóa giao dịch: ${t.description || t.category}`} onClick={() => deleteRecord(t.id)} className="p-2 hover:bg-red-100 rounded-lg"><Trash2 className="w-4 h-4 text-red-500" /></button></>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {filteredTransactions.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm text-gray-600 dark:border-gray-700 dark:text-gray-300"><span>Hiển thị {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredTransactions.length)} / {filteredTransactions.length} giao dịch</span><div className="flex items-center gap-2"><button type="button" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1} className="rounded-lg border px-3 py-1.5 disabled:opacity-40 dark:border-gray-600">Trước</button><span>Trang {currentPage}/{totalPages}</span><button type="button" onClick={() => setPage(currentPage + 1)} disabled={currentPage === totalPages} className="rounded-lg border px-3 py-1.5 disabled:opacity-40 dark:border-gray-600">Sau</button></div></div>}
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="sticky top-0 bg-white dark:bg-gray-800 p-4 border-b dark:border-gray-700 flex justify-between rounded-t-2xl">
              <h2 className="text-lg font-bold dark:text-white">{editingTransaction ? 'Chỉnh sửa' : 'Thêm mới'}</h2>
              <button onClick={() => { setShowModal(false); resetForm(); }}><X className="w-5 h-5 text-gray-500" /></button>
            </div>
            <form onSubmit={handleSubmit} className="p-4 space-y-4">
              <DataFeedback mutationError={mutationError || validationError} />
              <div><label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Số tiền (₫) *</label><input aria-label="Số tiền" type="number" inputMode="decimal" step="0.01" min="0.01" required value={formData.amount} onChange={e => setFormData({ ...formData, amount: e.target.value })} placeholder="Số tiền *" className="w-full px-4 py-3 border dark:border-gray-600 rounded-xl dark:bg-gray-700 dark:text-white text-lg font-semibold" /></div>
              <div className="flex gap-2" aria-label="Loại giao dịch">
                <button type="button" onClick={() => setFormData({ ...formData, type: 'income' })} className={`flex-1 py-3 rounded-xl font-medium ${formData.type === 'income' ? 'bg-green-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400'}`}>Thu nhập</button>
                <button type="button" onClick={() => setFormData({ ...formData, type: 'expense' })} className={`flex-1 py-3 rounded-xl font-medium ${formData.type === 'expense' ? 'bg-red-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400'}`}>Chi tiêu</button>
                <button type="button" onClick={() => setFormData({ ...formData, type: 'transfer' })} className={`flex-1 py-3 rounded-xl font-medium ${formData.type === 'transfer' ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400'}`}>Chuyển tiền</button>
              </div>
              <div><label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Danh mục</label><select aria-label="Danh mục giao dịch" value={editingTransaction || categories.includes(formData.category) ? formData.category : categories[0]} onChange={e => setFormData({ ...formData, category: e.target.value })} className="w-full px-4 py-3 border dark:border-gray-600 rounded-xl dark:bg-gray-700 dark:text-white">{editingTransaction && !categories.includes(formData.category) && <option value={formData.category}>{formData.category}</option>}{categories.map((cat, i) => <option key={i} value={cat}>{cat}</option>)}</select></div>
              <AiActionPanel actions={['transaction_category']} title="AI gợi ý danh mục" triggerLabel="Gợi ý danh mục bằng AI" description="Chỉ nội dung bạn nhập được gửi; danh mục chỉ áp dụng vào biểu mẫu sau khi xác nhận." textLabel="Nội dung giao dịch" initialText={formData.description} categories={categories} onApply={applyCategory} applyLabel="Áp dụng danh mục" />
              <details open={editingTransaction ? true : undefined} className="rounded-xl border border-gray-200 p-3 dark:border-gray-700"><summary className="cursor-pointer text-sm font-medium text-indigo-600 dark:text-indigo-400">Chi tiết (mô tả, thẻ, ngày)</summary><div className="mt-3 space-y-3">
                <input type="text" aria-label="Mô tả giao dịch" value={formData.description} onChange={e => setFormData({ ...formData, description: e.target.value })} placeholder="Mô tả..." className="w-full px-4 py-3 border dark:border-gray-600 rounded-xl dark:bg-gray-700 dark:text-white" />
                <input type="text" aria-label="Thẻ giao dịch" value={formData.tags} onChange={e => setFormData({ ...formData, tags: e.target.value })} placeholder="Tags (phẩy cách nhau)..." className="w-full px-4 py-3 border dark:border-gray-600 rounded-xl dark:bg-gray-700 dark:text-white" />
                <input type="date" aria-label="Ngày giao dịch" required value={formData.date} onChange={e => setFormData({ ...formData, date: e.target.value })} className="w-full px-4 py-3 border dark:border-gray-600 rounded-xl dark:bg-gray-700 dark:text-white" />
              </div></details>
              <button type="submit" disabled={isSaving} className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-3 rounded-xl font-semibold transition-colors disabled:opacity-50">{editingTransaction ? 'Cập nhật' : 'Thêm giao dịch'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
