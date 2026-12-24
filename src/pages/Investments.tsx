import { useState } from 'react';
import { useIsMobile } from '../hooks/useIsMobile';
import { useApp } from '../context/AppContext';
import { useTableData } from '../hooks/useData';
import { Investment } from '../types';
import { DollarSign, TrendingUp, TrendingDown, Plus, Trash2, Edit2, PieChart, BarChart3, CalendarClock, Banknote } from 'lucide-react';
import { DataFeedback } from '../components/DataFeedback';
import { AiActionPanel } from '../components/AiActionPanel';
import { getInvestmentTypeInfo, InterestReceivedForm, InvestmentForm, investmentMoney, investmentNumber } from '../components/InvestmentForm';
import { investmentMetrics, investmentTypeLabel, isInterestInvestment, summarizeInvestments } from '../../shared/investments';
import { getLocalDateString } from '../utils/date';

interface InvestmentsProps { embedded?: boolean; openCreateOnMount?: boolean; onCreateClose?: () => void }

export function Investments({ embedded = false, openCreateOnMount = false, onCreateClose }: InvestmentsProps = {}) {
  const { user } = useApp();
  const { data: investments = [], isLoading, addRecord, updateRecord, deleteRecord, error, refetch, mutationError, isSaving } = useTableData<Investment>('investments');
  
  const [showModal, setShowModal] = useState(openCreateOnMount);
  const closeModal = () => { setShowModal(false); onCreateClose?.(); };
  const Heading = embedded ? 'h2' : 'h1';
  const [editing, setEditing] = useState<Investment | null>(null);
  const [interestAsset, setInterestAsset] = useState<Investment | null>(null);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [priceError, setPriceError] = useState('');
  const [filter, setFilter] = useState<'all' | 'market' | 'interest'>('all');
  const mobile = useIsMobile();
  const today = getLocalDateString();
  const totals = summarizeInvestments(investments, today);
  const totalCapital = totals.capital; const totalValue = totals.value; const totalPnL = totals.pnl; const pnlPercent = totals.pnlPercent;
  const interestInvestments = investments.filter(investment => isInterestInvestment(investment.type));
  const visibleInvestments = investments.filter(investment => filter === 'all' || (filter === 'interest' ? isInterestInvestment(investment.type) : !isInterestInvestment(investment.type)));
  const maturities = interestInvestments.filter(investment => investment.maturityDate && investmentMetrics(investment, today).daysUntil !== null && investmentMetrics(investment, today).daysUntil! <= 30).sort((a, b) => (a.maturityDate || '').localeCompare(b.maturityDate || ''));
  const byType = investments.reduce((acc, inv) => {
    const val = investmentMetrics(inv, today).value;
    acc[inv.type] = (acc[inv.type] || 0) + val;
    return acc;
  }, {} as Record<string, number>);

  const openCreate = () => { setEditing(null); setShowModal(true); };
  const openEdit = (investment: Investment) => { setEditing(investment); setShowModal(true); };
  const typeInfo = (type: string) => getInvestmentTypeInfo(type);
  const dateLabel = (date: string) => date.split('T')[0].split('-').reverse().join('/');
  const maturityLabel = (investment: Investment) => {
    const days = investmentMetrics(investment, today).daysUntil;
    if (days === null) return '';
    return days < 0 ? `Quá ngày đáo hạn ${Math.abs(days)} ngày` : days === 0 ? 'Đáo hạn hôm nay' : `Còn ${days} ngày đến đáo hạn`;
  };

  const savePrice = async (investment: Investment) => {
    const raw = priceDrafts[investment.id]; if (raw === undefined) return;
    const price = Number(raw);
    if (!raw.trim() || !Number.isFinite(price) || price < 0 || price >= 1e12 || Math.abs(price * 1e8 - Math.round(price * 1e8)) > Math.max(0.000001, Math.abs(price) * 1e-12)) { setPriceError('Giá hiện tại phải từ 0 và tối đa 8 chữ số thập phân.'); return; }
    setPriceError('');
    if (await updateRecord({ id: investment.id, data: { currentPrice: price } })) setPriceDrafts(previous => { const next = { ...previous }; delete next[investment.id]; return next; });
  };
  const priceEditor = (investment: Investment) => <div className="flex items-center justify-end gap-2"><input type="number" min="0" step="any" aria-label={`Giá hiện tại: ${investment.name}`} value={priceDrafts[investment.id] ?? investment.currentPrice} onChange={event => setPriceDrafts(previous => ({ ...previous, [investment.id]: event.target.value }))} className="w-28 rounded-lg border px-2 py-1.5 text-right text-sm focus:ring-2 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white" /><button type="button" aria-label={`Lưu giá: ${investment.name}`} disabled={isSaving || priceDrafts[investment.id] === undefined || priceDrafts[investment.id] === String(investment.currentPrice)} onClick={() => void savePrice(investment)} className="rounded-lg bg-indigo-600 px-2 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">Lưu</button></div>;

  const saveAsset = async (data: Record<string, unknown>) => editing ? updateRecord({ id: editing.id, data }) : addRecord({ ...data, userId: user?.id });
  const saveInterest = async (amount: number) => interestAsset ? updateRecord({ id: interestAsset.id, data: { interestReceived: amount } }) : false;

  if (isLoading) return <div className="p-6 flex justify-center"><div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>;

  return (
    <div className={embedded ? 'space-y-6' : 'p-6 space-y-6'}>
      <DataFeedback error={error} mutationError={showModal || interestAsset ? priceError : mutationError || priceError} onRetry={refetch} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Heading className={`${embedded ? 'text-xl' : 'text-2xl'} font-bold text-gray-900 dark:text-white`}>💹 Quản lý Đầu tư</Heading>
          <p className="text-gray-500 dark:text-gray-400 mt-1">Theo dõi chứng khoán, quỹ, tiền gửi, sổ tiết kiệm và lãi ngân hàng.</p>
        </div>
        <button onClick={openCreate} className="flex items-center gap-2 bg-gradient-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 text-white px-4 py-2 rounded-xl font-medium transition-all shadow-lg shadow-indigo-500/25">
          <Plus className="w-5 h-5" /> Thêm tài sản
        </button>
      </div>

      <AiActionPanel actions={['investment_explain']} title="AI giải thích danh mục đầu tư" description="Chỉ dữ liệu bạn chọn được gửi. Không khuyến nghị mua/bán, không giao dịch và không tự cập nhật giá." optionLabel="Chọn danh mục hoặc tài sản" options={[{ id: 'portfolio', label: 'Tổng danh mục', value: `Vốn ${totalCapital} ₫; giá trị hiện tại ${totalValue} ₫; lãi/lỗ ${totalPnL} ₫; tỷ lệ ${pnlPercent.toFixed(2)}%; lãi ngân hàng đã nhận ${totals.received} ₫; lãi ước tính chưa nhận ${totals.pendingAccrued} ₫.` }, ...investments.slice(0, 19).map(investment => { const metrics = investmentMetrics(investment, today); return { id: investment.id, label: investment.name, value: isInterestInvestment(investment.type) ? `${investmentTypeLabel(investment.type)}; tiền gửi ${metrics.capital} ₫; lãi đã nhận ${metrics.received} ₫; lãi ước tính chưa nhận ${metrics.pendingAccrued} ₫; lãi suất ${investment.annualRate ?? 'chưa nhập'}%/năm; ngày đáo hạn ${investment.maturityDate || 'không có'}.` : `${investmentTypeLabel(investment.type)}; số lượng ${investment.quantity}; giá trung bình ${investment.avgPrice} ₫; giá hiện tại người dùng nhập ${investment.currentPrice} ₫.` }; })]} />

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-gray-800 rounded-xl p-5 shadow-sm border dark:border-gray-700">
          <div className="flex items-center justify-between">
            <div><p className="text-sm text-gray-500 dark:text-gray-400">Tổng vốn đầu tư</p><p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{totalCapital.toLocaleString('vi-VN')} ₫</p></div>
            <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 rounded-xl flex items-center justify-center"><DollarSign className="w-6 h-6 text-blue-600 dark:text-blue-400" /></div>
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl p-5 shadow-sm border dark:border-gray-700">
          <div className="flex items-center justify-between">
            <div><p className="text-sm text-gray-500 dark:text-gray-400">Giá trị hiện tại</p><p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{totalValue.toLocaleString('vi-VN')} ₫</p></div>
            <div className="w-12 h-12 bg-indigo-100 dark:bg-indigo-900/30 rounded-xl flex items-center justify-center"><BarChart3 className="w-6 h-6 text-indigo-600 dark:text-indigo-400" /></div>
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl p-5 shadow-sm border dark:border-gray-700">
          <div className="flex items-center justify-between">
            <div><p className="text-sm text-gray-500 dark:text-gray-400">Lợi nhuận / Lỗ</p><p className={`text-2xl font-bold mt-1 ${totalPnL >= 0 ? 'text-green-600' : 'text-red-600'}`}>{totalPnL >= 0 ? '+' : ''}{totalPnL.toLocaleString('vi-VN')} ₫</p></div>
            <div className={`w-12 h-12 ${totalPnL >= 0 ? 'bg-green-100 dark:bg-green-900/30' : 'bg-red-100 dark:bg-red-900/30'} rounded-xl flex items-center justify-center`}>{totalPnL >= 0 ? <TrendingUp className="w-6 h-6 text-green-600 dark:text-green-400" /> : <TrendingDown className="w-6 h-6 text-red-600 dark:text-red-400" />}</div>
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl p-5 shadow-sm border dark:border-gray-700">
          <div className="flex items-center justify-between">
            <div><p className="text-sm text-gray-500 dark:text-gray-400">Tỷ lệ lợi nhuận</p><p className={`text-2xl font-bold mt-1 ${pnlPercent >= 0 ? 'text-green-600' : 'text-red-600'}`}>{pnlPercent >= 0 ? '+' : ''}{pnlPercent.toFixed(2)}%</p></div>
            <div className="w-12 h-12 bg-purple-100 dark:bg-purple-900/30 rounded-xl flex items-center justify-center"><PieChart className="w-6 h-6 text-purple-600 dark:text-purple-400" /></div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25"><p className="flex items-center gap-2 text-sm font-medium text-emerald-800 dark:text-emerald-300"><Banknote className="h-4 w-4" /> Lãi ngân hàng đã nhận</p><p className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-300">{investmentMoney(totals.received)} ₫</p><p className="mt-1 text-xs text-emerald-800/80 dark:text-emerald-300/80">Chỉ cộng lãi bạn đã ghi nhận; không tự tạo giao dịch thu.</p></div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/25"><p className="flex items-center gap-2 text-sm font-medium text-indigo-800 dark:text-indigo-300"><CalendarClock className="h-4 w-4" /> Lãi ước tính chưa nhận</p><p className="mt-1 text-xl font-bold text-indigo-700 dark:text-indigo-300">{investmentMoney(totals.pendingAccrued)} ₫ <span className="text-xs font-normal">đến hôm nay</span></p><p className="mt-1 text-xs text-indigo-800/80 dark:text-indigo-300/80">Dự kiến đến đáo hạn: {investmentMoney(totals.pendingProjected)} ₫. Tính lãi đơn theo số ngày thực tế / 365; chưa gồm thuế/phí.</p></div>
      </div>

      {maturities.length > 0 && <section aria-label="Lịch đáo hạn" className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/25"><h3 className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300"><CalendarClock className="h-5 w-5" /> Sổ đến hạn trong 30 ngày / đã đến hạn</h3><ul className="mt-3 space-y-2">{maturities.slice(0, 6).map(investment => <li key={investment.id} className="flex flex-wrap items-center justify-between gap-2 text-sm text-amber-900 dark:text-amber-200"><span>{investment.name} · {investment.maturityDate && dateLabel(investment.maturityDate)}</span><span className="font-medium">{maturityLabel(investment)}</span></li>)}</ul>{maturities.length > 6 && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Và {maturities.length - 6} sổ khác.</p>}</section>}

      {investments.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-5 shadow-sm border dark:border-gray-700">
            <h3 className="font-semibold text-gray-900 dark:text-white mb-4">📊 Phân bổ danh mục</h3>
            <div className="space-y-3">
              {Object.entries(byType).map(([type, value]) => {
                const pct = totalValue > 0 ? (value / totalValue) * 100 : 0;
                const info = typeInfo(type);
                return (
                  <div key={type}>
                    <div className="flex items-center justify-between text-sm mb-1"><span className="flex items-center gap-2"><span>{info.emoji}</span><span className="text-gray-700 dark:text-gray-300">{investmentTypeLabel(type)}</span></span><span className="text-gray-500 dark:text-gray-400">{pct.toFixed(1)}%</span></div>
                    <div className="h-2 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all" style={{ width: `${pct}%` }} /></div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="bg-white dark:bg-gray-800 rounded-xl p-5 shadow-sm border dark:border-gray-700">
            <h3 className="font-semibold text-gray-900 dark:text-white mb-4">🏆 Top lợi nhuận</h3>
            <div className="space-y-3">
              {[...investments].sort((a, b) => investmentMetrics(b, today).pnlPercent - investmentMetrics(a, today).pnlPercent).slice(0, 5).map(inv => {
                const pnlPct = investmentMetrics(inv, today).pnlPercent;
                return (
                  <div key={inv.id} className="flex items-center justify-between p-2 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                    <div className="flex items-center gap-2"><span>{typeInfo(inv.type).emoji}</span><span className="font-medium text-gray-900 dark:text-white">{inv.name}</span></div>
                    <span className={`font-semibold ${pnlPct >= 0 ? 'text-green-600' : 'text-red-600'}`}>{pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(1)}%</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="bg-white dark:bg-gray-800 rounded-xl p-5 shadow-sm border dark:border-gray-700">
            <h3 className="font-semibold text-gray-900 dark:text-white mb-4">💰 Giá trị tài sản</h3>
            <div className="space-y-3">
              {[...investments].sort((a, b) => investmentMetrics(b, today).value - investmentMetrics(a, today).value).slice(0, 5).map(inv => (
                <div key={inv.id} className="flex items-center justify-between p-2 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                  <div className="flex items-center gap-2"><span>{typeInfo(inv.type).emoji}</span><span className="font-medium text-gray-900 dark:text-white">{inv.name}</span></div>
                  <span className="font-semibold text-gray-900 dark:text-white">{investmentMoney(investmentMetrics(inv, today).value)} ₫</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border dark:border-gray-700 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-700/50"><h3 className="font-semibold text-gray-900 dark:text-white">📋 Danh sách tài sản</h3><div className="flex flex-wrap gap-2" aria-label="Lọc tài sản">{([{ id: 'all', label: 'Tất cả' }, { id: 'market', label: 'Chứng khoán & tài sản' }, { id: 'interest', label: 'Ngân hàng & sổ tiết kiệm' }] as const).map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${filter === item.id ? 'bg-indigo-600 text-white' : 'border border-gray-200 text-gray-600 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700'}`}>{item.label}</button>)}</div></div>
        {mobile ? <div className="space-y-3 p-3" role="list" aria-label="Tài sản trên điện thoại">{visibleInvestments.map(investment => { const info = typeInfo(investment.type); const metrics = investmentMetrics(investment, today); const interest = isInterestInvestment(investment.type); return <article key={investment.id} role="listitem" className="rounded-xl border border-gray-200 p-3 dark:border-gray-700"><div className="flex items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><span className="text-xl">{info.emoji}</span><div className="min-w-0"><h4 className="truncate font-semibold text-gray-900 dark:text-white">{investment.name}</h4><p className="text-xs text-gray-500">{investmentTypeLabel(investment.type)} · {interest ? `${investment.annualRate ?? 0}%/năm` : investmentNumber(investment.quantity)}</p>{investment.institution && <p className="text-xs text-gray-500">{investment.institution}</p>}</div></div><div className="flex gap-1"><button type="button" aria-label={`Sửa tài sản: ${investment.name}`} onClick={() => openEdit(investment)} className="rounded-lg p-2 text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/30"><Edit2 className="h-4 w-4" /></button><button type="button" aria-label={`Xóa tài sản: ${investment.name}`} onClick={() => deleteRecord(investment.id)} className="rounded-lg p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30"><Trash2 className="h-4 w-4" /></button></div></div><div className="mt-2 flex items-center justify-between gap-2 text-xs"><span className="text-gray-500">{interest ? 'Tiền gửi' : 'Giá vốn'}: {investmentMoney(interest ? metrics.capital : investment.avgPrice)} ₫</span><span className={`font-semibold ${metrics.pnl >= 0 ? 'text-green-600' : 'text-red-600'}`}>{metrics.pnl >= 0 ? '+' : ''}{investmentMoney(metrics.pnl)} ₫</span></div>{interest ? <div className="mt-3 space-y-2 text-xs text-gray-600 dark:text-gray-300"><p>Lãi đã nhận: {investmentMoney(metrics.received)} ₫ · Lãi ước tính chưa nhận: {investmentMoney(metrics.pendingAccrued)} ₫</p>{investment.maturityDate && <p>Đáo hạn: {dateLabel(investment.maturityDate)} · {maturityLabel(investment)}</p>}<button type="button" onClick={() => setInterestAsset(investment)} className="rounded-lg bg-emerald-600 px-2 py-1.5 font-semibold text-white hover:bg-emerald-700">Ghi lãi đã nhận</button></div> : <div className="mt-3 flex items-center justify-between gap-2"><span className="text-xs text-gray-500">Giá hiện tại</span>{priceEditor(investment)}</div>}</article>; })}</div> : <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-700">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Tài sản</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Loại</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Số lượng</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Giá vốn</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Giá / lãi suất</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Tổng vốn</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Giá trị</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Lãi/Lỗ</th>
                <th className="px-4 py-3 text-center text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-gray-700">
              {visibleInvestments.map(inv => {
                const { capital, value, pnl, pnlPercent: pnlPct } = investmentMetrics(inv, today);
                const info = typeInfo(inv.type); const interest = isInterestInvestment(inv.type);
                return (
                  <tr key={inv.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                    <td className="px-4 py-4"><div className="flex items-center gap-3"><div className="w-10 h-10 bg-gray-100 dark:bg-gray-700 rounded-xl flex items-center justify-center text-xl">{info.emoji}</div><div><span className="font-semibold text-gray-900 dark:text-white">{inv.name}</span>{inv.institution && <p className="text-xs text-gray-500">{inv.institution}</p>}{inv.maturityDate && <p className="text-xs text-gray-500">Đáo hạn: {dateLabel(inv.maturityDate)}</p>}</div></div></td>
                    <td className="px-4 py-4"><span className={`px-2 py-1 rounded-lg text-xs font-medium ${info.color}`}>{investmentTypeLabel(inv.type)}</span></td>
                    <td className="px-4 py-4 text-right font-medium text-gray-900 dark:text-white">{interest ? '—' : investmentNumber(inv.quantity)}</td>
                    <td className="px-4 py-4 text-right text-gray-600 dark:text-gray-400">{interest ? '—' : `${investmentNumber(inv.avgPrice)} ₫`}</td>
                    <td className="px-4 py-4 text-right">{interest ? <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{inv.annualRate !== undefined && inv.annualRate !== null ? `${investmentNumber(inv.annualRate)}%/năm` : '—'}</span> : priceEditor(inv)}</td>
                    <td className="px-4 py-4 text-right text-gray-600 dark:text-gray-400">{investmentMoney(capital)} ₫</td>
                    <td className="px-4 py-4 text-right font-semibold text-gray-900 dark:text-white">{investmentMoney(value)} ₫</td>
                    <td className="px-4 py-4 text-right"><div className={`font-semibold ${pnl >= 0 ? 'text-green-600' : 'text-red-600'}`}>{pnl >= 0 ? '+' : ''}{investmentMoney(pnl)} ₫</div><div className={`text-xs ${pnl >= 0 ? 'text-green-500' : 'text-red-500'}`}>{pnlPct >= 0 ? '↑' : '↓'} {Math.abs(pnlPct).toFixed(2)}%</div></td>
                    <td className="px-4 py-4"><div className="flex items-center justify-center gap-1">{interest && <button type="button" aria-label={`Ghi lãi đã nhận: ${inv.name}`} title="Ghi lãi đã nhận" onClick={() => setInterestAsset(inv)} className="rounded-lg p-2 text-emerald-600 hover:bg-emerald-100 dark:hover:bg-emerald-900/30"><Banknote className="h-4 w-4" /></button>}<button type="button" aria-label={`Sửa tài sản: ${inv.name}`} onClick={() => openEdit(inv)} className="p-2 hover:bg-indigo-100 dark:hover:bg-indigo-900/30 rounded-lg transition-colors"><Edit2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" /></button><button type="button" aria-label={`Xóa tài sản: ${inv.name}`} onClick={() => deleteRecord(inv.id)} className="p-2 hover:bg-red-100 dark:hover:bg-red-900/30 rounded-lg transition-colors"><Trash2 className="w-4 h-4 text-red-500" /></button></div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>}
          {visibleInvestments.length === 0 && !error && (
            <div className="p-12 text-center">
              <div className="w-16 h-16 bg-gray-100 dark:bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-4"><DollarSign className="w-8 h-8 text-gray-400" /></div>
              <h3 className="font-semibold text-gray-900 dark:text-white mb-2">{investments.length ? 'Không có tài sản trong nhóm này' : 'Chưa có tài sản đầu tư'}</h3>
              <button onClick={openCreate} className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg mt-4"><Plus className="w-4 h-4" /> Thêm tài sản đầu tiên</button>
            </div>
          )}
      </div>

      {showModal && <InvestmentForm key={editing?.id || 'new'} investment={editing} isSaving={isSaving} mutationError={mutationError} onClose={closeModal} onSave={saveAsset} />}
      {interestAsset && <InterestReceivedForm key={interestAsset.id} investment={interestAsset} isSaving={isSaving} mutationError={mutationError} onClose={() => setInterestAsset(null)} onSave={saveInterest} />}
    </div>
  );
}
