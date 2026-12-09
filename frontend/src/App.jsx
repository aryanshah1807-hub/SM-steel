import React, { useEffect, useMemo, useState } from 'react';
import api from './api';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, CartesianGrid, Legend
} from 'recharts';
import {
  LayoutDashboard, ArrowDownToLine, ArrowUpFromLine, Boxes, History,
  Download, AlertTriangle, CheckCircle2, XCircle, LogOut, Search,
  Sun, Moon, ChevronLeft, ChevronRight, X, Undo2, Edit3, RotateCcw
} from 'lucide-react';

const formatDateDMY = (iso) => {
  if (!iso) return '—';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return d && m && y ? `${d}-${m}-${y}` : iso;
};

const SMWordmark = ({ light = true }) => (
  <div className="flex items-center gap-2.5 select-none">
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="24" height="24" rx="4" fill="#E8590C" />
      <path d="M7 18.5L11.5 9.5H14.5L10 18.5H7ZM13.5 18.5L18 9.5H21L16.5 18.5H13.5Z" fill="#FFFFFF" />
    </svg>
    <div className="leading-none">
      <div className={`font-heading font-bold text-base tracking-wide ${light ? 'text-white' : 'text-[#16191D]'}`}>SM STEELS</div>
    </div>
  </div>
);

export default function App() {
  const [user, setUser] = useState(() => {
    const u = localStorage.getItem('user');
    return u ? JSON.parse(u) : null;
  });
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('darkMode') === 'true');
  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab] = useState('dashboard');
  const [loading, setLoading] = useState(false);

  // Login
  const [loginRole, setLoginRole] = useState('ADMIN');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginErr, setLoginErr] = useState('');

  // Data
  const [kpis, setKpis] = useState(null);
  const [dailyDate, setDailyDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dailyRows, setDailyRows] = useState([]);
  const [dailySearch, setDailySearch] = useState('');
  const [dailyCat, setDailyCat] = useState('');
  const [dailySpec, setDailySpec] = useState('');
  const [alertSearch, setAlertSearch] = useState('');
  const [specChartCat, setSpecChartCat] = useState('');
  const [categories, setCategories] = useState([]);
  const [specs, setSpecs] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [toast, setToast] = useState(null);

  // Global search & Inventory state
  const [globalSearch, setGlobalSearch] = useState('');
  const [invCat, setInvCat] = useState('');
  const [invStatus, setInvStatus] = useState('ALL');
  const [invSort, setInvSort] = useState({ key: 'name', dir: 'asc' });
  const [selectedSpecPanel, setSelectedSpecPanel] = useState(null);
  const [obForm, setObForm] = useState({ new_quantity: '', adjustment_date: new Date().toISOString().slice(0, 10) });
  const [addSteelOpen, setAddSteelOpen] = useState(false);
  const [newSteelForm, setNewSteelForm] = useState({ category_id: '', new_category: '', name: '', initial_stock: '0.000' });

  // Purchase / Sales form
  const defaultTxForm = () => ({
    category_id: '',
    specification_id: '',
    quantity: '',
    transaction_date: new Date().toISOString().slice(0, 10),
    reference_number: '',
    remarks: '',
    override_negative: false,
    override_reason: ''
  });
  const [purchaseForm, setPurchaseForm] = useState(defaultTxForm);
  const [saleForm, setSaleForm] = useState(defaultTxForm);
  const txForm = tab === 'sale' ? saleForm : purchaseForm;
  const setTxForm = tab === 'sale' ? setSaleForm : setPurchaseForm;
  const [steelComboQuery, setSteelComboQuery] = useState('');
  const [steelComboOpen, setSteelComboOpen] = useState(false);

  // History filters & Edit modal
  const [histFilter, setHistFilter] = useState({ type: '', status: '', category_id: '', specification_id: '', date_from: '', date_to: '' });
  const [periodFilter, setPeriodFilter] = useState({
    date_from: '2026-12-05',
    date_to: new Date().toISOString().slice(0, 10),
    category_id: '',
    specification_id: ''
  });
  const [periodRows, setPeriodRows] = useState([]);
  const [editTx, setEditTx] = useState(null);
  const [editForm, setEditForm] = useState({ quantity: '', transaction_date: '', remarks: '', reason: '' });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('darkMode', String(darkMode));
  }, [darkMode]);

  const showToast = (type, text, undoTxId = null) => {
    setToast({ type, text, undoTxId });
    setTimeout(() => setToast(null), 6000);
  };

  const loadData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [kRes, cRes, sRes, tRes] = await Promise.all([
        api.get('/dashboard/kpis'),
        api.get('/categories'),
        api.get('/specifications'),
        api.get('/transactions?limit=100')
      ]);
      setKpis(kRes.data);
      setCategories(cRes.data);
      setSpecs(sRes.data);
      setTransactions(tRes.data);
    } catch (e) {
      showToast('error', 'Failed to load godown data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    api.get(`/stock/daily?date=${dailyDate}`).then(res => setDailyRows(res.data)).catch(() => {});
  }, [user, dailyDate, transactions]);

  useEffect(() => {
    if (!user || tab !== 'history') return;
    const params = new URLSearchParams({ date_from: periodFilter.date_from, date_to: periodFilter.date_to });
    if (periodFilter.category_id) params.append('category_id', periodFilter.category_id);
    if (periodFilter.specification_id) params.append('specification_id', periodFilter.specification_id);
    api.get(`/reports/period-summary?${params.toString()}`).then(res => setPeriodRows(res.data)).catch(() => {});
  }, [user, tab, periodFilter, transactions]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginErr('');
    try {
      const res = await api.post('/auth/login', { username, password });
      localStorage.setItem('token', res.data.access_token);
      localStorage.setItem('user', JSON.stringify(res.data.user));
      setUser(res.data.user);
    } catch (err) {
      setLoginErr(err.response?.data?.detail || 'Invalid username or password.');
    }
  };

  const logout = () => {
    if (!window.confirm('Are you sure you want to log out?')) return;
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  };

  const submitTx = async (type) => {
    if (!txForm.specification_id) return showToast('error', 'Please select a steel specification.');
    const qty = Number(txForm.quantity);
    if (!qty || qty <= 0) return showToast('error', 'Quantity must be greater than 0.');
    try {
      const endpoint = type === 'PURCHASE' ? '/transactions/purchase' : '/transactions/sale';
      const res = await api.post(endpoint, {
        specification_id: Number(txForm.specification_id),
        quantity: qty,
        transaction_date: txForm.transaction_date,
        reference_number: txForm.reference_number || null,
        remarks: txForm.remarks || null,
        override_negative: txForm.override_negative,
        override_reason: txForm.override_reason || null
      }, {
        headers: { 'Idempotency-Key': `${type}-${Date.now()}-${Math.random()}` }
      });
      const label = type === 'PURCHASE' ? 'Stock In' : 'Stock Out';
      showToast('success', `${label} of ${qty.toFixed(3)} recorded.`, res.data?.TransactionID);
      setTxForm({ ...txForm, quantity: '', reference_number: '', remarks: '', override_negative: false, override_reason: '' });
      loadData();
    } catch (err) {
      const detail = err.response?.data?.detail;
      showToast('error', typeof detail === 'object' ? detail.message : (detail || 'Error saving transaction.'));
    }
  };

  const handleReverseRestore = async (tx, customReason = null) => {
    const action = tx.TransactionStatus === 'ACTIVE' ? 'reverse' : 'restore';
    if (action === 'reverse' && !customReason) {
      if (!window.confirm(`Are you sure you want to delete Transaction #${tx.TransactionID}?`)) return;
    }
    const reason = customReason || (action === 'reverse' ? 'Deleted from History' : 'Restored from History');
    try {
      await api.post(`/transactions/${tx.TransactionID}/${action}`, { reason });
      showToast('success', action === 'reverse' ? 'Deleted.' : 'Restored.');
      loadData();
    } catch (err) {
      showToast('error', err.response?.data?.detail?.message || err.response?.data?.detail || 'Action failed.');
    }
  };

  const handlePermanentDelete = async (tx) => {
    if (!window.confirm(`Are you sure you want to permanently remove Transaction #${tx.TransactionID}?`)) return;
    try {
      await api.delete(`/transactions/${tx.TransactionID}`);
      showToast('success', 'Deleted permanently.');
      loadData();
    } catch (err) {
      showToast('error', err.response?.data?.detail || 'Delete failed.');
    }
  };

  const submitEdit = async (e) => {
    e.preventDefault();
    try {
      await api.patch(`/transactions/${editTx.TransactionID}`, {
        quantity: Number(editForm.quantity),
        transaction_date: editForm.transaction_date,
        remarks: editForm.remarks,
        reason: editForm.reason || 'Edited'
      });
      showToast('success', `Transaction #${editTx.TransactionID} updated.`);
      setEditTx(null);
      loadData();
    } catch (err) {
      showToast('error', err.response?.data?.detail?.message || err.response?.data?.detail || 'Edit failed.');
    }
  };

  // Combobox specs for Purchase/Sales
  const comboSpecs = useMemo(() => {
    return specs.filter(s => {
      const matchCat = !txForm.category_id || s.category_id === Number(txForm.category_id);
      const q = steelComboQuery.trim().toLowerCase();
      const matchQ = !q || s.name.toLowerCase().includes(q) || s.category_name.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [specs, txForm.category_id, steelComboQuery]);

  const selectedFormSpec = specs.find(s => s.id === Number(txForm.specification_id));

  // Inventory filtering & sorting
  const invRows = useMemo(() => {
    return specs
      .filter(s => {
        const stk = Number(s.current_stock_tonnes);
        const min = Number(s.min_stock_tonnes);
        const status = stk <= 0 ? 'OUT' : stk <= min ? 'LOW' : 'HEALTHY';
        if (invCat && s.category_id !== Number(invCat)) return false;
        if (invStatus !== 'ALL' && status !== invStatus) return false;
        const q = globalSearch.trim().toLowerCase();
        if (q && !s.name.toLowerCase().includes(q) && !s.category_name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const dir = invSort.dir === 'asc' ? 1 : -1;
        if (invSort.key === 'stock') return (Number(a.current_stock_tonnes) - Number(b.current_stock_tonnes)) * dir;
        return a.name.localeCompare(b.name) * dir;
      });
  }, [specs, invCat, invStatus, globalSearch, invSort]);

  // History filtering
  const filteredHistory = useMemo(() => {
    return transactions.filter(t => {
      if (histFilter.type && t.TransactionType !== histFilter.type) return false;
      if (histFilter.status && t.TransactionStatus !== histFilter.status) return false;
      if (histFilter.date_from && t.TransactionDate < histFilter.date_from) return false;
      if (histFilter.date_to && t.TransactionDate > histFilter.date_to) return false;
      if (histFilter.category_id) {
        const cat = categories.find(c => c.id === Number(histFilter.category_id));
        if (cat && t.category_name !== cat.name) return false;
      }
      if (histFilter.specification_id && t.SpecificationID !== Number(histFilter.specification_id)) return false;
      return true;
    });
  }, [transactions, histFilter, categories]);

  const top10Specs = useMemo(() => {
    return [...specs].sort((a, b) => Number(b.current_stock_tonnes) - Number(a.current_stock_tonnes)).slice(0, 10);
  }, [specs]);

  const alertSpecs = useMemo(() => {
    return specs.filter(s => Number(s.current_stock_tonnes) <= Number(s.min_stock_tonnes));
  }, [specs]);

  if (!user) {
    return (
      <div className="min-h-screen grid grid-cols-1 md:grid-cols-2 bg-[#F4F3EF]">
        <div className="bg-[#14171A] chequered-bg p-10 md:p-14 flex flex-col justify-between text-white">
          <SMWordmark light />
          <div className="my-auto py-12">
            <div className="w-10 h-1 bg-[#E8590C] mb-5" />
            <h1 className="font-heading text-4xl font-bold tracking-tight mb-3">Steel Godown Inventory</h1>
          </div>
          <div />
        </div>
        <div className="flex items-center justify-center p-6 md:p-12">
          <form onSubmit={handleLogin} className="bg-white border border-[#E3E1DA] rounded-lg p-8 w-full max-w-md shadow-sm space-y-5 text-[#16191D]">
            <div>
              <h2 className="font-heading text-2xl font-bold text-[#16191D]">Sign in</h2>
              <p className="text-sm text-[#4B5560] mt-1">Select role and enter your credentials</p>
            </div>
            <div className="grid grid-cols-2 gap-2 p-1 bg-[#F4F3EF] rounded-md border border-[#E3E1DA]">
              <button type="button" onClick={() => setLoginRole('ADMIN')}
                className={`py-1.5 rounded text-xs font-semibold transition ${loginRole === 'ADMIN' ? 'bg-[#14171A] text-white' : 'text-[#4B5560] hover:text-[#16191D]'}`}>
                Admin
              </button>
              <button type="button" onClick={() => setLoginRole('STAFF')}
                className={`py-1.5 rounded text-xs font-semibold transition ${loginRole === 'STAFF' ? 'bg-[#14171A] text-white' : 'text-[#4B5560] hover:text-[#16191D]'}`}>
                Staff
              </button>
            </div>
            {loginErr && (
              <div role="alert" className="p-3 bg-[#C92A2A]/10 border border-[#C92A2A]/30 text-[#C92A2A] rounded-md text-sm">
                {loginErr}
              </div>
            )}
            <div>
              <label htmlFor="login-user" className="block text-sm font-medium text-[#16191D] mb-1">Username</label>
              <input id="login-user" className="w-full border border-[#E3E1DA] bg-white text-[#16191D] rounded-md px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                value={username} onChange={e => setUsername(e.target.value)} required />
            </div>
            <div>
              <label htmlFor="login-pass" className="block text-sm font-medium text-[#16191D] mb-1">Password</label>
              <input id="login-pass" type="password" className="w-full border border-[#E3E1DA] bg-white text-[#16191D] rounded-md px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                value={password} onChange={e => setPassword(e.target.value)} required />
            </div>
            <button type="submit" className="w-full bg-[#E8590C] hover:bg-[#CF4E08] text-white py-2.5 rounded-md font-medium text-sm transition">
              Sign In
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ...(user.role === 'ADMIN' ? [
      { id: 'purchase', label: 'Purchases', icon: ArrowDownToLine },
      { id: 'sale', label: 'Sales', icon: ArrowUpFromLine },
    ] : []),
    { id: 'inventory', label: 'Inventory', icon: Boxes },
    { id: 'history', label: 'History', icon: History },
  ];

  const todayStr = formatDateDMY(new Date().toISOString().slice(0, 10));

  return (
    <div className="min-h-screen flex bg-[var(--bg-app)] text-[var(--text-primary)] pb-16 md:pb-0">
      {/* Desktop Sidebar */}
      <aside className={`hidden md:flex flex-col bg-[#14171A] chequered-bg text-[#C9CED3] border-r border-[#2A3036] transition-all duration-150 ${collapsed ? 'w-16' : 'w-60'}`}>
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#2A3036]">
          {!collapsed && <SMWordmark light />}
          <button onClick={() => setCollapsed(!collapsed)} aria-label="Toggle sidebar" className="p-1.5 rounded hover:bg-[#1E2328] text-[#C9CED3]">
            {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
        </div>
        <nav className="flex-1 py-4 space-y-1">
          {navItems.map(item => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button key={item.id} onClick={() => { setTab(item.id); setSteelComboQuery(''); setSteelComboOpen(false); }}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm transition relative ${active ? 'bg-[#1E2328] text-white font-medium' : 'hover:bg-[#1E2328] text-[#C9CED3]'}`}>
                {active && <span className="absolute left-0 top-0 bottom-0 w-1 bg-[#E8590C]" />}
                <Icon size={18} className={active ? 'text-[#E8590C]' : ''} />
                {!collapsed && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>
        <div className="p-4 border-t border-[#2A3036] flex items-center justify-between text-xs">
          {!collapsed && <span className="truncate">{user.full_name}</span>}
          <button onClick={logout} title="Sign out" className="p-1.5 rounded hover:bg-[#1E2328] text-[#D1453B]"><LogOut size={16} /></button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className={`h-16 bg-[var(--bg-app)] px-4 md:px-6 flex items-center justify-between gap-4 sticky top-0 z-20 ${tab === 'inventory' ? 'border-b border-[var(--border-hairline)]' : ''}`}>
          <div className="relative flex-1 max-w-md">
            {tab === 'inventory' && (
              <>
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  aria-label="Search steel"
                  placeholder="Search steel, e.g. 3X1250"
                  value={globalSearch}
                  onChange={e => { setGlobalSearch(e.target.value); if (tab !== 'inventory' && e.target.value) setTab('inventory'); }}
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                />
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            {tab === 'inventory' && (
              <button onClick={async () => {
                try {
                  const res = await api.get('/reports/export?format=xlsx', { responseType: 'blob' });
                  const url = window.URL.createObjectURL(new Blob([res.data]));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'steel_stock_report.xlsx';
                  a.click();
                  window.URL.revokeObjectURL(url);
                } catch {
                  showToast('error', 'Failed to export Excel.');
                }
              }} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#168A6E] text-white hover:opacity-90 text-xs font-medium">
                <Download size={14} /> Export Excel
              </button>
            )}
            <button onClick={() => setDarkMode(!darkMode)} aria-label="Toggle theme"
              className="p-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-alt)]">
              {darkMode ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </header>

        {/* Toast */}
        {toast && (
          <div role="status" className={`fixed bottom-20 md:bottom-6 right-6 z-50 px-4 py-3 rounded-md shadow-lg border flex items-center gap-3 text-sm bg-[var(--bg-surface)] ${toast.type === 'error' ? 'border-[#C92A2A] text-[#C92A2A]' : 'border-[#168A6E] text-[#168A6E]'}`}>
            <span>{toast.text}</span>
            {toast.undoTxId && (
              <button onClick={() => {
                const tx = transactions.find(t => t.TransactionID === toast.undoTxId);
                if (tx) handleReverseRestore(tx, 'Undo from toast');
              }} className="inline-flex items-center gap-1 font-semibold underline"><Undo2 size={14} /> Undo</button>
            )}
            <button onClick={() => setToast(null)} aria-label="Dismiss"><X size={14} /></button>
          </div>
        )}

        <main className="flex-1 p-4 md:p-6 max-w-7xl w-full mx-auto space-y-6">
          {/* DASHBOARD */}
          {tab === 'dashboard' && (
            <>
              <div className="h-32 rounded-lg bg-[#14171A] chequered-bg border border-[#2A3036] p-6 flex items-center justify-between flex-wrap gap-4 text-white">
                <div>
                  <div className="text-sm font-medium text-[#C9CED3] mb-1">Total stock in godown</div>
                  <div className="font-mono-num text-4xl md:text-5xl font-bold">
                    {kpis ? `${kpis.total_stock.toFixed(3)}` : '—'}
                  </div>
                </div>
                <div className="flex gap-2">
                  {user.role === 'ADMIN' && (
                    <>
                      <button onClick={() => setTab('purchase')} className="px-3.5 py-2 rounded-md bg-[#168A6E] hover:opacity-90 text-white text-xs font-medium">+ Purchases</button>
                      <button onClick={() => setTab('sale')} className="px-3.5 py-2 rounded-md bg-[#D1453B] hover:opacity-90 text-white text-xs font-medium">- Sales</button>
                      <button onClick={() => setAddSteelOpen(true)} className="px-3.5 py-2 rounded-md bg-[#E8590C] hover:bg-[#CF4E08] text-white text-xs font-medium">+ Add New Stock</button>
                    </>
                  )}
                </div>
              </div>

              {loading && !kpis ? (
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                  {[1, 2, 3, 4, 5].map(i => <div key={i} className="h-24 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] animate-pulse" />)}
                </div>
              ) : kpis && (
                <>
                  <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">Showing Purchases & Sales for {formatDateDMY(dailyDate)}</span>
                      <input type="date" style={{ colorScheme: darkMode ? 'dark' : 'light' }}
                        value={dailyDate} onChange={e => setDailyDate(e.target.value)}
                        className="border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] rounded-md px-3 py-1.5 text-xs" />
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4">
                      <div className="text-xs text-[var(--text-secondary)]">Purchases ({formatDateDMY(dailyDate)})</div>
                      <div className="font-mono-num text-2xl font-semibold text-[#168A6E] mt-1">
                        {dailyRows.reduce((acc, r) => acc + Number(r.purchases || 0), 0).toFixed(3)}
                      </div>
                    </div>
                    <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4">
                      <div className="text-xs text-[var(--text-secondary)]">Sales ({formatDateDMY(dailyDate)})</div>
                      <div className="font-mono-num text-2xl font-semibold text-[#D1453B] mt-1">
                        {dailyRows.reduce((acc, r) => acc + Number(r.sales || 0), 0).toFixed(3)}
                      </div>
                    </div>
                    <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4">
                      <div className="text-xs text-[var(--text-secondary)]">Active Specifications</div>
                      <div className="font-mono-num text-2xl font-semibold mt-1">{kpis.active_specs}</div>
                    </div>
                    <div className="bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] rounded-lg p-4">
                      <div className="text-xs text-[var(--text-secondary)]">Out of Stock</div>
                      <div className="font-mono-num text-2xl font-semibold text-[#C92A2A] mt-1">{kpis.out_of_stock_count}</div>
                    </div>
                  </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-5">
                      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2 mb-4">
                        <h2 className="font-heading text-lg font-semibold">Stock by Category</h2>
                        <input type="date" style={{ colorScheme: darkMode ? 'dark' : 'light' }}
                          value={dailyDate} onChange={e => setDailyDate(e.target.value)}
                          className="border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] rounded-md px-2.5 py-1 text-xs" />
                      </div>
                      <div className="space-y-3">
                        {(() => {
                          const catTotals = categories.map(c => ({
                            name: c.name,
                            stock: dailyRows.filter(r => r.category_name === c.name).reduce((a, r) => a + Number(r.closing_stock || 0), 0)
                          })).sort((a, b) => b.stock - a.stock);
                          const total = catTotals.reduce((a, c) => a + c.stock, 0);
                          return catTotals.map(c => {
                            const pct = total > 0 ? (c.stock / total) * 100 : 0;
                            return (
                              <div key={c.name}>
                                <div className="flex justify-between text-xs mb-1">
                                  <span className="font-medium">{c.name}</span>
                                  <span className="font-mono-num text-[var(--text-secondary)]">{c.stock.toFixed(3)} ({pct.toFixed(1)}%)</span>
                                </div>
                                <div className="h-2.5 bg-[var(--bg-surface-alt)] rounded overflow-hidden">
                                  <div className="h-full bg-[#3E5C76]" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
                                </div>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-5 flex flex-col">
                      <h2 className="font-heading text-lg font-semibold border-b border-[var(--border-hairline)] pb-2 mb-4">Purchases vs Sales</h2>
                      {kpis.trend.length === 0 ? (
                        <div className="flex-1 flex items-center justify-center text-sm text-[var(--text-secondary)] py-12 text-center">
                          No stock in/out recorded yet. Entries will appear here from 6 Dec 2026.
                        </div>
                      ) : (
                        <div className="h-64">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={kpis.trend}>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" />
                              <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                              <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                              <Tooltip contentStyle={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--text-primary)' }} labelStyle={{ color: 'var(--text-primary)', fontWeight: 600 }} />
                              <Legend />
                              <Line type="monotone" dataKey="purchases" name="Purchases" stroke="#168A6E" strokeWidth={2} />
                              <Line type="monotone" dataKey="sales" name="Sales" stroke="#D1453B" strokeWidth={2} />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Daily Stock Breakdown by Date */}
                  <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3 mb-4">
                      <h2 className="font-heading text-lg font-semibold">Daily Stock Breakdown</h2>
                      <div className="flex flex-wrap items-center gap-2">
                        <select aria-label="Daily breakdown category" value={dailyCat} onChange={e => { setDailyCat(e.target.value); setDailySpec(''); }}
                          className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs">
                          <option value="">All Categories</option>
                          {categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                        </select>
                        <select aria-label="Daily breakdown specification" value={dailySpec} onChange={e => setDailySpec(e.target.value)}
                          className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs">
                          <option value="">All Specifications</option>
                          {specs.filter(s => !dailyCat || s.category_name === dailyCat).map(s => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                        <input placeholder="Search steel..." value={dailySearch} onChange={e => setDailySearch(e.target.value)}
                          className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-1.5 text-xs w-44" />
                        <input type="date" style={{ colorScheme: darkMode ? 'dark' : 'light' }}
                          value={dailyDate} onChange={e => setDailyDate(e.target.value)}
                          className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-1.5 text-xs" />
                      </div>
                    </div>
                    <div className="overflow-x-auto max-h-80">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[var(--bg-surface-alt)] border-b border-[var(--border-hairline)] sticky top-0">
                          <tr>
                            <th className="p-2.5">Category</th>
                            <th className="p-2.5">Specification</th>
                            <th className="p-2.5 text-right">Opening</th>
                            <th className="p-2.5 text-right text-[#168A6E]">Purchases</th>
                            <th className="p-2.5 text-right text-[#D1453B]">Sales</th>
                            <th className="p-2.5 text-right">Closing</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-hairline)]">
                          {dailyRows.filter(r => (!dailyCat || r.category_name === dailyCat) && (!dailySpec || String(r.specification_id) === dailySpec) && (!dailySearch || r.specification_name.toLowerCase().includes(dailySearch.toLowerCase()) || r.category_name.toLowerCase().includes(dailySearch.toLowerCase()))).map(r => (
                            <tr key={r.specification_id} className="hover:bg-[var(--bg-surface-alt)]">
                              <td className="p-2.5 text-[var(--text-secondary)]">{r.category_name}</td>
                              <td className="p-2.5 font-medium">{r.specification_name}</td>
                              <td className="p-2.5 text-right font-mono-num">{Number(r.opening_stock).toFixed(3)}</td>
                              <td className="p-2.5 text-right font-mono-num text-[#168A6E]">{Number(r.purchases).toFixed(3)}</td>
                              <td className="p-2.5 text-right font-mono-num text-[#D1453B]">{Number(r.sales).toFixed(3)}</td>
                              <td className="p-2.5 text-right font-mono-num font-semibold">{Number(r.closing_stock).toFixed(3)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {/* PURCHASE / SALES ENTRY */}
          {(tab === 'purchase' || tab === 'sale') && (
            <div className="space-y-6">
              <div className="h-24 rounded-lg bg-[#14171A] chequered-bg border border-[#2A3036] px-6 flex items-center justify-between text-white">
                <div>
                  <h1 className="font-heading text-2xl font-bold">{tab === 'purchase' ? 'Purchases' : 'Sales'}</h1>
                  <p className="text-xs text-[#C9CED3]">Record steel movement in tonnes</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-6 space-y-4">
                  <div>
                    <label htmlFor="tx-cat" className="block text-sm font-medium mb-1">Category</label>
                    <select id="tx-cat" className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                      value={txForm.category_id} onChange={e => { setTxForm({ ...txForm, category_id: e.target.value, specification_id: '' }); setSteelComboQuery(''); }}>
                      <option value="">Select category</option>
                      {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>

                  <div className="relative">
                    <label htmlFor="tx-spec-combo" className="block text-sm font-medium mb-1">Specification</label>
                    <input id="tx-spec-combo"
                      placeholder="Type to search, e.g. 3X1250..."
                      value={selectedFormSpec ? selectedFormSpec.name : steelComboQuery}
                      onFocus={() => setSteelComboOpen(true)}
                      onChange={e => { setSteelComboQuery(e.target.value); setTxForm({ ...txForm, specification_id: '' }); setSteelComboOpen(true); }}
                      className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                    />
                    {steelComboOpen && (
                      <div className="absolute z-30 mt-1 w-full max-h-60 overflow-y-auto bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-md shadow-lg">
                        {comboSpecs.length === 0 ? (
                          <div className="p-3 text-xs text-[var(--text-muted)]">No matching specifications.</div>
                        ) : comboSpecs.map(s => (
                          <button key={s.id} type="button"
                            onClick={() => { setTxForm({ ...txForm, specification_id: String(s.id), category_id: String(s.category_id) }); setSteelComboQuery(''); setSteelComboOpen(false); }}
                            className="w-full text-left px-3 py-2 text-sm hover:bg-[var(--bg-surface-alt)] flex justify-between">
                            <span>{s.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="tx-qty" className="block text-sm font-medium mb-1">Quantity</label>
                      <input id="tx-qty" type="text" inputMode="decimal" placeholder="0.000"
                        className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2.5 font-mono-num text-lg focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                        value={txForm.quantity} onChange={e => setTxForm({ ...txForm, quantity: e.target.value })} />
                    </div>
                    <div>
                      <label htmlFor="tx-date" className="block text-sm font-medium mb-1">Date</label>
                      <input id="tx-date" type="date"
                        style={{ colorScheme: darkMode ? 'dark' : 'light' }}
                        className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                        value={txForm.transaction_date} onChange={e => setTxForm({ ...txForm, transaction_date: e.target.value })} />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="tx-ref" className="block text-sm font-medium mb-1">Reference / Invoice (Optional)</label>
                      <input id="tx-ref" className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 text-sm"
                        value={txForm.reference_number} onChange={e => setTxForm({ ...txForm, reference_number: e.target.value })} />
                    </div>
                    <div>
                      <label htmlFor="tx-rem" className="block text-sm font-medium mb-1">Remarks (Optional)</label>
                      <input id="tx-rem" className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 text-sm"
                        value={txForm.remarks} onChange={e => setTxForm({ ...txForm, remarks: e.target.value })} />
                    </div>
                  </div>

                  <button onClick={() => submitTx(tab === 'purchase' ? 'PURCHASE' : 'SALE')}
                    className={`w-full py-3 rounded-md text-white font-medium text-sm transition ${tab === 'purchase' ? 'bg-[#168A6E] hover:opacity-90' : 'bg-[#D1453B] hover:opacity-90'}`}>
                    {tab === 'purchase' ? 'Confirm Purchase' : 'Confirm Sale'}
                  </button>
                </div>

                {/* Live Stock Check Panel */}
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-6 space-y-4 h-fit">
                  <h2 className="font-heading text-lg font-semibold border-b border-[var(--border-hairline)] pb-2">Stock Check</h2>
                  {!selectedFormSpec ? (
                    <p className="text-sm text-[var(--text-muted)]">Select a specification to preview stock impact.</p>
                  ) : (() => {
                    const curr = Number(selectedFormSpec.current_stock_tonnes);
                    const q = Number(txForm.quantity || 0);
                    const after = tab === 'purchase' ? curr + q : curr - q;
                    return (
                      <div className="space-y-3 text-sm">
                        <div>
                          <div className="text-xs text-[var(--text-muted)]">{selectedFormSpec.category_name}</div>
                          <div className="font-semibold">{selectedFormSpec.name}</div>
                        </div>
                        <div className="flex justify-between py-2 border-t border-[var(--border-hairline)]">
                          <span className="text-[var(--text-secondary)]">Current Stock</span>
                          <span className="font-mono-num font-semibold">{curr.toFixed(3)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[var(--text-secondary)]">{tab === 'purchase' ? '+ Entering' : '- Leaving'}</span>
                          <span className="font-mono-num font-semibold">{q.toFixed(3)}</span>
                        </div>
                        <div className="flex justify-between py-2 border-t border-[var(--border-hairline)] text-base">
                          <span className="font-medium">Stock After Entry</span>
                          <span className={`font-mono-num font-bold ${after < 0 ? 'text-[#C92A2A]' : 'text-[#168A6E]'}`}>{after.toFixed(3)}</span>
                        </div>
                        {tab === 'sale' && after < 0 && (
                          <div className="p-3 rounded-md bg-[#C92A2A]/10 border border-[#C92A2A]/30 text-[#C92A2A] text-xs">
                            Warning: Stock will go negative. Blocked unless Admin overrides.
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* INVENTORY */}
          {tab === 'inventory' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setInvCat('')} className={`px-3 py-1.5 rounded-md text-xs font-medium border ${!invCat ? 'bg-[#E8590C] text-white border-[#E8590C]' : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'}`}>
                    All ({specs.length})
                  </button>
                  {categories.map(c => {
                    const cnt = specs.filter(s => s.category_id === c.id).length;
                    return (
                      <button key={c.id} onClick={() => setInvCat(String(c.id))}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium border ${invCat === String(c.id) ? 'bg-[#E8590C] text-white border-[#E8590C]' : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'}`}>
                        {c.name} ({cnt})
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  {user.role === 'ADMIN' && (
                    <button onClick={() => setAddSteelOpen(true)} className="px-3 py-1.5 rounded-md bg-[#E8590C] hover:bg-[#CF4E08] text-white text-xs font-medium">
                      + Add New Stock
                    </button>
                  )}
                  <select aria-label="Filter by status" value={invStatus} onChange={e => setInvStatus(e.target.value)}
                    className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-1.5 text-xs">
                    <option value="ALL">All Status</option>
                    <option value="HEALTHY">Healthy</option>
                    <option value="LOW">Low Stock</option>
                    <option value="OUT">Out of Stock</option>
                  </select>
                </div>
                </div>
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-x-auto">
                  <table className="w-full text-sm text-left">
                  <thead className="bg-[var(--bg-surface-alt)] border-b border-[var(--border-hairline)] sticky top-0">
                    <tr>
                      <th className="p-3 font-medium">Category</th>
                      <th className="p-3 font-medium cursor-pointer" onClick={() => setInvSort({ key: 'name', dir: invSort.dir === 'asc' ? 'desc' : 'asc' })}>Specification</th>
                      <th className="p-3 font-medium text-right cursor-pointer" onClick={() => setInvSort({ key: 'stock', dir: invSort.dir === 'asc' ? 'desc' : 'asc' })}>Current Stock</th>
                      <th className="p-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {invRows.map(s => {
                      const stk = Number(s.current_stock_tonnes);
                      const min = Number(s.min_stock_tonnes);
                      const isOut = stk <= 0;
                      const isLow = !isOut && stk <= min;
                      return (
                        <tr key={s.id} onClick={() => setSelectedSpecPanel(s)} className="hover:bg-[var(--bg-surface-alt)] cursor-pointer">
                          <td className="p-3 text-[var(--text-secondary)]">{s.category_name}</td>
                          <td className="p-3 font-medium">{s.name}</td>
                          <td className="p-3 text-right font-mono-num font-semibold">{stk.toFixed(3)}</td>
                          <td className="p-3">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${isOut ? 'bg-[#C92A2A]/10 text-[#C92A2A]' : isLow ? 'bg-[#E0A100]/15 text-[#E0A100]' : 'bg-[#2F9E44]/10 text-[#2F9E44]'}`}>
                              {isOut ? <XCircle size={12} /> : isLow ? <AlertTriangle size={12} /> : <CheckCircle2 size={12} />}
                              {isOut ? 'Out of Stock' : isLow ? 'Low Stock' : 'Healthy'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </div>
          )}

          {/* TRANSACTION HISTORY */}
          {tab === 'history' && (
            <div className="space-y-6">
              {/* Period Summary & Export */}
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
                  <h2 className="font-heading text-lg font-semibold">Period Summary & Export</h2>
                  <button onClick={async () => {
                    try {
                      const res = await api.get(`/reports/export?format=xlsx&date_from=${periodFilter.date_from}&date_to=${periodFilter.date_to}`, { responseType: 'blob' });
                      const url = window.URL.createObjectURL(new Blob([res.data]));
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `steel_report_${periodFilter.date_from}_to_${periodFilter.date_to}.xlsx`;
                      a.click();
                      window.URL.revokeObjectURL(url);
                    } catch {
                      showToast('error', 'Failed to export period report.');
                    }
                  }} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#168A6E] text-white text-xs font-medium hover:opacity-90">
                    <Download size={14} /> Export Period Excel
                  </button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs text-[var(--text-secondary)] mb-1">From Date</label>
                    <input type="date" style={{ colorScheme: darkMode ? 'dark' : 'light' }} value={periodFilter.date_from}
                      onChange={e => setPeriodFilter({ ...periodFilter, date_from: e.target.value })}
                      className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--text-secondary)] mb-1">To Date</label>
                    <input type="date" style={{ colorScheme: darkMode ? 'dark' : 'light' }} value={periodFilter.date_to}
                      onChange={e => setPeriodFilter({ ...periodFilter, date_to: e.target.value })}
                      className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--text-secondary)] mb-1">Category</label>
                    <select value={periodFilter.category_id} onChange={e => setPeriodFilter({ ...periodFilter, category_id: e.target.value, specification_id: '' })}
                      className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs">
                      <option value="">All Categories</option>
                      {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--text-secondary)] mb-1">Specification</label>
                    <select value={periodFilter.specification_id} onChange={e => setPeriodFilter({ ...periodFilter, specification_id: e.target.value })}
                      className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs">
                      <option value="">All Specifications</option>
                      {specs.filter(s => !periodFilter.category_id || s.category_id === Number(periodFilter.category_id)).map(s => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-1">
                  <div className="p-3 rounded bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)]">
                    <div className="text-xs text-[var(--text-secondary)]">Opening Stock ({formatDateDMY(periodFilter.date_from)})</div>
                    <div className="font-mono-num text-xl font-semibold">
                      {periodRows.reduce((a, r) => a + Number(r.opening_stock || 0), 0).toFixed(3)}
                    </div>
                  </div>
                  <div className="p-3 rounded bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)]">
                    <div className="text-xs text-[var(--text-secondary)]">Total Purchases</div>
                    <div className="font-mono-num text-xl font-semibold text-[#168A6E]">
                      {periodRows.reduce((a, r) => a + Number(r.total_purchases || 0), 0).toFixed(3)}
                    </div>
                  </div>
                  <div className="p-3 rounded bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)]">
                    <div className="text-xs text-[var(--text-secondary)]">Total Sales</div>
                    <div className="font-mono-num text-xl font-semibold text-[#D1453B]">
                      {periodRows.reduce((a, r) => a + Number(r.total_sales || 0), 0).toFixed(3)}
                    </div>
                  </div>
                  <div className="p-3 rounded bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)]">
                    <div className="text-xs text-[var(--text-secondary)]">Closing Stock ({formatDateDMY(periodFilter.date_to)})</div>
                    <div className="font-mono-num text-xl font-semibold">
                      {periodRows.reduce((a, r) => a + Number(r.closing_stock || 0), 0).toFixed(3)}
                    </div>
                  </div>
                </div>
              </div>
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-[var(--border-hairline)]">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-col">
                    <span className="text-[10px] text-[var(--text-muted)] mb-0.5">From Date</span>
                    <input type="date" aria-label="History from date" style={{ colorScheme: darkMode ? 'dark' : 'light' }}
                      value={histFilter.date_from} onChange={e => setHistFilter({ ...histFilter, date_from: e.target.value })}
                      className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] text-[var(--text-muted)] mb-0.5">To Date</span>
                    <input type="date" aria-label="History to date" style={{ colorScheme: darkMode ? 'dark' : 'light' }}
                      value={histFilter.date_to} onChange={e => setHistFilter({ ...histFilter, date_to: e.target.value })}
                      className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] text-[var(--text-muted)] mb-0.5">Category</span>
                    <select aria-label="Filter category" value={histFilter.category_id} onChange={e => setHistFilter({ ...histFilter, category_id: e.target.value, specification_id: '' })}
                      className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs">
                      <option value="">All Categories</option>
                      {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] text-[var(--text-muted)] mb-0.5">Specification</span>
                    <select aria-label="Filter specification" value={histFilter.specification_id} onChange={e => setHistFilter({ ...histFilter, specification_id: e.target.value })}
                      className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs">
                      <option value="">All Specifications</option>
                      {specs.filter(s => !histFilter.category_id || s.category_id === Number(histFilter.category_id)).map(s => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] text-[var(--text-muted)] mb-0.5">Type</span>
                    <select aria-label="Filter type" value={histFilter.type} onChange={e => setHistFilter({ ...histFilter, type: e.target.value })}
                      className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs">
                      <option value="">All Types</option>
                      <option value="PURCHASE">Purchases</option>
                      <option value="SALE">Sales</option>
                      <option value="ADJUSTMENT">Adjustment</option>
                    </select>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] text-[var(--text-muted)] mb-0.5">Status</span>
                    <select aria-label="Filter status" value={histFilter.status} onChange={e => setHistFilter({ ...histFilter, status: e.target.value })}
                      className="border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-2.5 py-1.5 text-xs">
                      <option value="">All Status</option>
                      <option value="ACTIVE">Active</option>
                      <option value="REVERSED">Reversed</option>
                    </select>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-[var(--text-secondary)]">{filteredHistory.length} transactions</span>
                  <button onClick={() => {
                    const header = 'ID,Date,Type,Category,Specification,Qty,Status,By\n';
                    const csv = header + filteredHistory.map(t => `${t.TransactionID},${t.TransactionDate},${t.TransactionType},"${t.category_name}","${t.specification_name}",${Number(t.Quantity).toFixed(3)},${t.TransactionStatus},"${t.created_by_name}"`).join('\n');
                    const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'transaction_history.csv';
                    a.click();
                    window.URL.revokeObjectURL(url);
                  }} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#168A6E] text-white hover:opacity-90 text-xs font-medium">
                    <Download size={12} /> Export History
                  </button>
                </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                  <thead className="bg-[var(--bg-surface-alt)] border-b border-[var(--border-hairline)]">
                    <tr>
                      <th className="p-3">ID</th>
                      <th className="p-3">Date</th>
                      <th className="p-3">Type</th>
                      <th className="p-3">Category</th>
                      <th className="p-3">Specification</th>
                      <th className="p-3 text-right">Qty</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">By</th>
                      <th className="p-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {filteredHistory.length === 0 ? (
                      <tr><td colSpan="8" className="p-8 text-center text-[var(--text-muted)]">No transactions found.</td></tr>
                    ) : filteredHistory.map(t => (
                      <tr key={t.TransactionID} className={`hover:bg-[var(--bg-surface-alt)] ${t.TransactionStatus === 'REVERSED' ? 'opacity-60 line-through' : ''}`}>
                        <td className="p-3 font-mono-num text-xs">#{t.TransactionID}</td>
                        <td className="p-3 font-mono-num text-xs">{formatDateDMY(t.TransactionDate)}</td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded text-xs font-medium ${t.TransactionType === 'PURCHASE' ? 'bg-[#168A6E]/10 text-[#168A6E]' : 'bg-[#D1453B]/10 text-[#D1453B]'}`}>
                            {t.TransactionType === 'PURCHASE' ? 'Purchase' : t.TransactionType === 'SALE' ? 'Sale' : 'Adjustment'}
                          </span>
                        </td>
                        <td className="p-3 text-[var(--text-secondary)]">{t.category_name}</td>
                        <td className="p-3 font-medium">{t.specification_name}</td>
                        <td className="p-3 text-right font-mono-num font-semibold">{Number(t.Quantity).toFixed(3)}</td>
                        <td className="p-3 text-xs">{t.TransactionStatus}</td>
                        <td className="p-3 text-xs">{t.created_by_name}</td>
                        <td className="p-3 flex gap-2">
                          {user.role === 'ADMIN' && t.TransactionStatus === 'ACTIVE' && (
                            <button onClick={() => { setEditTx(t); setEditForm({ quantity: t.Quantity, transaction_date: t.TransactionDate, remarks: t.Remarks || '', reason: '' }); }}
                              className="inline-flex items-center gap-1 text-xs text-[#3E5C76] hover:underline"><Edit3 size={12} /> Edit</button>
                          )}
                          {user.role === 'ADMIN' && (
                            <button onClick={() => handleReverseRestore(t)} className="inline-flex items-center gap-1 text-xs text-[#D1453B] hover:underline">
                              <RotateCcw size={12} /> {t.TransactionStatus === 'ACTIVE' ? 'Delete' : 'Restore'}
                            </button>
                          )}
                          {user.role === 'ADMIN' && t.TransactionStatus === 'REVERSED' && (
                            <button onClick={() => handlePermanentDelete(t)} className="inline-flex items-center gap-1 text-xs text-[#C92A2A] hover:underline">
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-[#14171A] border-t border-[#2A3036] flex justify-around py-2 z-30">
        {navItems.map(item => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button key={item.id} onClick={() => setTab(item.id)} className={`flex flex-col items-center text-[10px] px-2 py-1 ${active ? 'text-[#E8590C]' : 'text-[#C9CED3]'}`}>
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Spec Quick-Lookup Side Panel */}
      {selectedSpecPanel && (
        <div className="fixed inset-0 bg-black/40 z-40 flex justify-end" onClick={() => setSelectedSpecPanel(null)}>
          <div className="bg-[var(--bg-surface)] w-full max-w-sm h-full p-6 shadow-xl border-l border-[var(--border-hairline)] space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
              <div>
                <div className="text-xs text-[var(--text-muted)]">{selectedSpecPanel.category_name}</div>
                <h3 className="font-heading text-xl font-bold">{selectedSpecPanel.name}</h3>
              </div>
              <button onClick={() => setSelectedSpecPanel(null)} aria-label="Close"><X size={18} /></button>
            </div>
            <div className="p-4 rounded-lg bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)]">
              <div className="text-xs text-[var(--text-secondary)]">Current Stock</div>
              <div className="font-mono-num text-3xl font-bold mt-1">{Number(selectedSpecPanel.current_stock_tonnes).toFixed(3)}</div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => { setTxForm({ ...txForm, category_id: String(selectedSpecPanel.category_id), specification_id: String(selectedSpecPanel.id) }); setSelectedSpecPanel(null); setTab('purchase'); }}
                className="flex-1 py-2 rounded-md bg-[#168A6E] text-white text-xs font-medium">+ Purchase</button>
              <button onClick={() => { setTxForm({ ...txForm, category_id: String(selectedSpecPanel.category_id), specification_id: String(selectedSpecPanel.id) }); setSelectedSpecPanel(null); setTab('sale'); }}
                className="flex-1 py-2 rounded-md bg-[#D1453B] text-white text-xs font-medium">- Sale</button>
            </div>
            {user.role === 'ADMIN' && (
              <form onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.post('/adjustments', {
                    specification_id: selectedSpecPanel.id,
                    adjustment_date: obForm.adjustment_date,
                    physical_count: Number(obForm.new_quantity),
                    reason: 'Updated via Inventory'
                  });
                  showToast('success', `Updated stock for ${selectedSpecPanel.name}.`);
                  setObForm({ new_quantity: '', adjustment_date: new Date().toISOString().slice(0, 10) });
                  setSelectedSpecPanel(null);
                  loadData();
                } catch (err) {
                  showToast('error', err.response?.data?.detail || 'Failed to update stock.');
                }
              }} className="pt-4 border-t border-[var(--border-hairline)] space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Updated value</div>
                <input type="text" inputMode="decimal" placeholder="0.000" required
                  className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 text-sm font-mono-num"
                  value={obForm.new_quantity} onChange={e => setObForm({ ...obForm, new_quantity: e.target.value })} />
                <input type="date" style={{ colorScheme: darkMode ? 'dark' : 'light' }} required
                  className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 text-sm"
                  value={obForm.adjustment_date} onChange={e => setObForm({ ...obForm, adjustment_date: e.target.value })} />
                <button type="submit" className="w-full py-2 rounded-md bg-[#E8590C] hover:bg-[#CF4E08] text-white text-xs font-medium">
                  Update
                </button>
              </form>
            )}
            {user.role === 'ADMIN' && (
              <div className="pt-4 border-t border-[var(--border-hairline)]">
                <button onClick={async () => {
                  try {
                    await api.delete(`/specifications/${selectedSpecPanel.id}`);
                    showToast('success', `Deleted ${selectedSpecPanel.name} from database.`);
                    setSelectedSpecPanel(null);
                    loadData();
                  } catch (err) {
                    showToast('error', err.response?.data?.detail || 'Failed to delete steel.');
                  }
                }} className="w-full py-2 rounded-md border border-[#C92A2A] text-[#C92A2A] hover:bg-[#C92A2A]/10 text-xs font-medium">
                  Delete Steel
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add New Steel Modal */}
      {addSteelOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <form onSubmit={async (e) => {
            e.preventDefault();
            try {
              let cid = newSteelForm.category_id ? Number(newSteelForm.category_id) : null;
              if (!cid && newSteelForm.new_category.trim()) {
                const cRes = await api.post('/categories', { name: newSteelForm.new_category.trim() });
                cid = cRes.data.id;
              }
              if (!cid) return showToast('error', 'Select a category or enter a new category name.');
              await api.post('/specifications', {
                category_id: cid,
                name: newSteelForm.name.trim(),
                initial_stock_tonnes: Number(newSteelForm.initial_stock || 0)
              });
              showToast('success', `Added ${newSteelForm.name.trim().toUpperCase()}.`);
              setNewSteelForm({ category_id: '', new_category: '', name: '', initial_stock: '0.000' });
              setAddSteelOpen(false);
              loadData();
            } catch (err) {
              showToast('error', err.response?.data?.detail || 'Failed to add steel.');
            }
          }} className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-6 w-full max-w-md space-y-4 shadow-xl">
            <h3 className="font-heading text-xl font-bold">Add New Stock</h3>
            <div>
              <label className="block text-xs font-medium mb-1">Existing Category (or leave blank to add new)</label>
              <select className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 text-sm"
                value={newSteelForm.category_id} onChange={e => setNewSteelForm({ ...newSteelForm, category_id: e.target.value })}>
                <option value="">-- New Category --</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {!newSteelForm.category_id && (
              <div>
                <label className="block text-xs font-medium mb-1">New Category Name</label>
                <input className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 text-sm"
                  placeholder="e.g. PLATE IMPORT" value={newSteelForm.new_category}
                  onChange={e => setNewSteelForm({ ...newSteelForm, new_category: e.target.value })} />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium mb-1">Specification Name</label>
              <input className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 text-sm"
                placeholder="e.g. PLATE 40X2500X12000" required value={newSteelForm.name}
                onChange={e => setNewSteelForm({ ...newSteelForm, name: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Initial Stock</label>
              <input type="text" inputMode="decimal" className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 text-sm font-mono-num"
                value={newSteelForm.initial_stock} onChange={e => setNewSteelForm({ ...newSteelForm, initial_stock: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAddSteelOpen(false)} className="px-4 py-2 border border-[var(--border-hairline)] rounded-md text-sm">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-[#E8590C] hover:bg-[#CF4E08] text-white rounded-md text-sm font-medium">Add New Stock</button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Modal */}
      {editTx && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <form onSubmit={submitEdit} className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-6 w-full max-w-md space-y-4 shadow-xl">
            <h3 className="font-heading text-xl font-bold">Edit Transaction #{editTx.TransactionID}</h3>
            <div><label className="block text-xs font-medium mb-1">Quantity</label><input type="number" step="0.001" className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2 font-mono-num" value={editForm.quantity} onChange={e => setEditForm({ ...editForm, quantity: e.target.value })} required /></div>
            <div><label className="block text-xs font-medium mb-1">Date</label><input type="date" className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2" value={editForm.transaction_date} onChange={e => setEditForm({ ...editForm, transaction_date: e.target.value })} required /></div>
            <div><label className="block text-xs font-medium mb-1">Remarks</label><input className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2" value={editForm.remarks} onChange={e => setEditForm({ ...editForm, remarks: e.target.value })} /></div>
            <div><label className="block text-xs font-medium mb-1">Reason for Edit (Optional)</label><input className="w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-md px-3 py-2" value={editForm.reason} onChange={e => setEditForm({ ...editForm, reason: e.target.value })} /></div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditTx(null)} className="px-4 py-2 border border-[var(--border-hairline)] rounded-md text-sm">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-[#E8590C] hover:bg-[#CF4E08] text-white rounded-md text-sm font-medium">Save Changes</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
