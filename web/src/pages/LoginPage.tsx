import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth-context';
import { useToast } from '../components/ui';
import { api } from '../api';

const DEMO = [
  { role: '厂部管理员', username: 'admin', password: 'admin123', desc: '工价 · 结算 · 申诉 · 痕迹' },
  { role: '收青员（平板）', username: 'clerk1', password: '123456', desc: '云雾岭收青点 · 离线称重' },
  { role: '采茶工（手机）', username: 'CG-0001', password: '123456', desc: '查账 · 退回照片 · 申诉' },
];

export default function LoginPage() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  if (user) {
    const to = user.role === 'picker' ? '/picker' : user.role === 'clerk' ? '/collect' : '/settlement';
    navigate(to, { replace: true });
  }

  const doLogin = async (u?: string, p?: string) => {
    const uname = (u || username).trim();
    const pw = p || password;
    if (!uname || !pw) { setErr('请输入账号和密码'); return; }
    setLoading(true); setErr('');
    try {
      const u2 = await login(uname, pw);
      toast(`欢迎回来，${u2.name}`, 'ok');
      navigate(u2.role === 'picker' ? '/picker' : u2.role === 'clerk' ? '/collect' : '/settlement', { replace: true });
    } catch (e: any) {
      setErr(e.message || '登录失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-hero">
          <div className="logo-row"><span className="logo">🍃</span>云雾岭茶厂 · 春茶季</div>
          <h2>从山上收青<br />到厂里结算，一套打通</h2>
          <ul>
            <li>平板连电子秤，<b style={{ color: '#bbf7d0' }}>离线也能称</b>，有网自动补传，工牌一扫即记</li>
            <li>一芽一叶 / 一芽两叶 / 对夹叶抽把判级，特级比例阈值可调，发热红芽整筐退回带照片</li>
            <li>按当天品级工价、制茶批次、高山/低山汇总结算，重复筐自动预警</li>
            <li>采茶工手机查每筐账与工钱，异议一键申诉，核对改账全程留痕</li>
          </ul>
          <div className="foot">数据为 2026 春茶季演示数据：268 名采茶工 · 30 个采茶日 · 约 1.7 万筐记录</div>
        </div>
        <div className="login-form">
          <h1>登录系统</h1>
          <p className="muted small">收青员 / 厂部用账号登录；采茶工用工牌号登录</p>
          {err && <div className="login-error">⚠️ {err}</div>}
          <form onSubmit={(e) => { e.preventDefault(); void doLogin(); }} style={{ marginTop: 18 }}>
            <div className="field">
              <label>账号 / 工牌号</label>
              <input className="input input-lg" style={{ fontSize: 17 }} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="如 admin / clerk1 / CG-0001" autoComplete="username" />
            </div>
            <div className="field">
              <label>密码</label>
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="请输入密码" autoComplete="current-password" />
            </div>
            <button className="btn btn-primary btn-lg btn-block" disabled={loading}>{loading ? '登录中…' : '登 录'}</button>
          </form>
          <div className="small muted" style={{ margin: '18px 0 4px', fontWeight: 700 }}>演示账号（点击自动填充）</div>
          <div className="demo-accounts">
            {DEMO.map((d) => (
              <button key={d.username} type="button" className="demo-acc" onClick={() => { setUsername(d.username); setPassword(d.password); void doLogin(d.username, d.password); }}>
                <b>{d.role}</b>
                {d.username} / {d.password}
                <div className="muted" style={{ marginTop: 3 }}>{d.desc}</div>
              </button>
            ))}
          </div>
          <p className="small muted" style={{ marginTop: 14 }}>
            离线称重说明：首次请在有网时打开收青页，浏览器会缓存应用；山上断网时记录保存在平板本机，恢复信号后自动传回厂里。
          </p>
          <div style={{ marginTop: 12 }}>
            <button className="btn btn-ghost btn-sm" onClick={async () => { try { await api.get('/api/health'); toast('后端连接正常', 'ok'); } catch { toast('后端未连接，请先启动服务', 'err'); } }}>
              检测后端连接
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
