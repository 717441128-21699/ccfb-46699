import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, NavLink, useNavigate, Outlet } from 'react-router-dom';
import { useAuth } from './auth-context';
import { useOnline, useQueueCount } from './components/ui';
import LoginPage from './pages/LoginPage';
import CollectPage from './pages/CollectPage';
import PricingPage from './pages/PricingPage';
import SettlementPage from './pages/SettlementPage';
import ReviewPage from './pages/ReviewPage';
import AuditPage from './pages/AuditPage';
import PickerPage from './pages/PickerPage';

const ROLE_LABEL: Record<string, string> = { admin: '厂部管理员', clerk: '收青员', picker: '采茶工' };

function StaffLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const online = useOnline();
  const { count, errorCount } = useQueueCount();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'admin' && user.role !== 'clerk') {
    return (
      <div className="login-wrap">
        <div className="card card-pad" style={{ maxWidth: 460, textAlign: 'center' }}>
          <div style={{ fontSize: 44 }}>🔒</div>
          <h2 style={{ margin: '10px 0 6px' }}>该页面需要收青员或厂部账号</h2>
          <p className="muted small" style={{ marginBottom: 18 }}>当前登录的是采茶工「{user.name}」，请使用收青员账号登录称重/结算页面。</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <button className="btn btn-primary" onClick={() => { logout(); navigate('/login'); }}>切换账号登录</button>
          </div>
        </div>
      </div>
    );
  }
  const nav = [
    { to: '/collect', label: '收青称重', icon: '⚖️' },
    { to: '/pricing', label: '工价设置', icon: '💰' },
    { to: '/settlement', label: '结算汇总', icon: '📊' },
    { to: '/review', label: '申诉核对', icon: '📝' },
    { to: '/audit', label: '改账痕迹', icon: '🧾' },
  ];
  return (
    <>
      <header className="app-header">
        <div className="bar">
          <div className="brand">
            <span className="logo">🍃</span>
            <span>
              云雾岭茶厂
              <span className="sub" style={{ display: 'block' }}>春茶收青称重结算系统</span>
            </span>
          </div>
          <nav className="main-nav">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive ? 'active' : '')}>
                <span>{n.icon}</span>{n.label}
                {n.to === '/review' && <ReviewBadge />}
              </NavLink>
            ))}
          </nav>
          <div className="header-spacer" />
          <span className={`conn-pill ${online ? '' : 'offline'} ${count > 0 ? 'queue' : ''}`} title={online ? '网络正常' : '当前离线，记录保存在本机'}>
            <span className="dot" />
            {online ? '在线' : '离线'}
            {count > 0 && <span>· 待传 {count}{errorCount ? `（${errorCount} 异常）` : ''}</span>}
          </span>
          <div className="user-chip">
            <span className="avatar">{user.name.slice(0, 1)}</span>
            <span className="uname">{user.name} · {ROLE_LABEL[user.role]}</span>
            <button className="btn btn-ghost btn-sm" style={{ color: '#fff', padding: '3px 8px' }} onClick={() => { logout(); navigate('/login'); }}>退出</button>
          </div>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}

function ReviewBadge() {
  // 轻量轮询待处理申诉数
  const [n, setN] = useStateLocalPending();
  if (!n) return null;
  return <span className="badge badge-red" style={{ padding: '0 7px', fontSize: 11 }}>{n}</span>;
}
function useStateLocalPending(): [number, (n: number) => void] {
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => fetch('/api/appeals?status=pending&pageSize=1', { headers: { Authorization: 'Bearer ' + localStorage.getItem('tea_token_v1') } })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j) setN(j.total || 0); }).catch(() => undefined);
    load();
    const t = setInterval(load, 15000);
    window.addEventListener('tea-appeal-changed', load);
    return () => { alive = false; clearInterval(t); window.removeEventListener('tea-appeal-changed', load); };
  }, []);
  return [n, setN];
}

function HomeRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'picker') return <Navigate to="/picker" replace />;
  if (user.role === 'clerk') return <Navigate to="/collect" replace />;
  return <Navigate to="/settlement" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/picker" element={<PickerPage />} />
      <Route element={<StaffLayout />}>
        <Route path="/collect" element={<CollectPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/settlement" element={<SettlementPage />} />
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/audit" element={<AuditPage />} />
      </Route>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
