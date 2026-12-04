/* 端到端 API 冒烟测试：运行中的服务器 http://127.0.0.1:8787 */
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  PASS', msg); } else { fail++; console.error('  FAIL', msg); } };

async function api(path, opts = {}, token) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(opts.headers || {}) },
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, json };
}

const run = async () => {
  console.log('1) 健康检查');
  const h = await api('/api/health');
  ok(h.status === 200 && h.json.ok, 'health ok');

  console.log('2) 三种角色登录');
  const admin = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'admin123' }) });
  ok(admin.status === 200 && admin.json.token && admin.json.user.role === 'admin', 'admin 登录');
  const clerk = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'clerk1', password: '123456' }) });
  ok(clerk.status === 200 && clerk.json.user.role === 'clerk' && clerk.json.user.stationId === 1, 'clerk1 登录并绑定站点1');
  const picker = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'cg-0001', password: '123456' }) });
  ok(picker.status === 200 && picker.json.user.pickerId === 1, 'CG-0001 小写工牌登录');
  const bad = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'wrong' }) });
  ok(bad.status === 401, '错误密码被拒');
  const noToken = await api('/api/picker/overview');
  ok(noToken.status === 401, '无 token 访问被拒');

  console.log('3) 元数据');
  const meta = await api('/api/meta', {}, admin.json.token);
  ok(meta.json.grades?.length === 4, '4 个品级定义');
  ok(meta.json.gardens?.length === 3 && meta.json.stations?.length === 3, '3 茶园 3 收青点');
  ok(!!meta.json.businessDate, `业务日期 ${meta.json.businessDate}`);
  const badge = await api('/api/pickers/by-badge/CG-0001?date=2026-04-18', {}, clerk.json.token);
  ok(badge.json.picker?.name && typeof badge.json.today?.baskets === 'number', '扫工牌查档案+当日筐数');

  console.log('4) 采茶工查账');
  const ov = await api('/api/picker/overview', {}, picker.json.token);
  ok(ov.status === 200 && ov.json.records.length > 40, `CG-0001 记录 ${ov.json.records?.length} 条`);
  ok(ov.json.daily.length >= 20, `每日汇总 ${ov.json.daily?.length} 天`);
  ok(ov.json.totals.totalAmount > 0, `赛季工钱合计 ${ov.json.totals?.totalAmount} 元`);
  const rej = ov.json.records.filter(r => r.status === 'rejected');
  ok(rej.length >= 1 && rej[0].rejectPhoto, `退回记录 ${rej.length} 条且带照片 URL`);
  const mineAppeals = await api('/api/appeals/mine', {}, picker.json.token);
  ok(mineAppeals.json.items?.length >= 3, `我的申诉 ${mineAppeals.json.items?.length} 条`);

  console.log('5) 结算页数据');
  const st = await api('/api/settlement?date=2026-04-18', {}, admin.json.token);
  ok(st.status === 200, '结算接口 200');
  ok(st.json.batchGroups?.length === 2, `当日 2 个片区批次（实际 ${st.json.batchGroups?.length}）`);
  ok(st.json.pickers?.length > 100, `当日工资表 ${st.json.pickers?.length} 人`);
  ok(st.json.gradeTotals?.length === 4, '品级汇总 4 行');
  ok(st.json.totals.totalAmount > 0, `当日工钱总额 ${st.json.totals?.totalAmount}`);
  const dates = await api('/api/settlement/dates', {}, admin.json.token);
  ok(dates.json.items?.length === 30, `结算日期列表 ${dates.json.items?.length} 天`);
  const csv = await fetch(BASE + '/api/settlement/export.csv?date=2026-04-18', { headers: { Authorization: 'Bearer ' + admin.json.token } }).then(r => r.text());
  ok(csv.includes('工牌号') && csv.includes('CG-'), 'CSV 导出含表头与工号');

  console.log('6) 申诉工作台');
  const ap = await api('/api/appeals?status=pending', {}, admin.json.token);
  ok(ap.json.total >= 20, `待处理申诉 ${ap.json.total} 条`);

  console.log('7) 离线称重幂等 + 重复筐 + 申诉改账全链路（测试日期 2026-12-05，测后清理）');
  const uuid = 'smoke-uuid-' + Date.now();
  const payload = {
    clientUuid: uuid, workDate: '2026-12-05', pickerBadge: 'CG-0268',
    weightJin: 18.6, scaleRawKg: 9.31,
    sample: { c1: 24, c2: 12, c3: 4 }, grade: 'special',
    basketNo: 'SMOKE-BASKET-1', source: 'offline', eventAt: '2026-12-05 09:12:00',
  };
  const c1 = await api('/api/records', { method: 'POST', body: JSON.stringify(payload) }, clerk.json.token);
  ok(c1.status === 201 && c1.json.record?.id, `首次提交入帐 id=${c1.json.record?.id} grade=${c1.json.record?.grade} price=${c1.json.record?.pricePerJin}`);
  ok(c1.json.record?.grade === 'special', '抽样 24/40 一芽一叶 → 特级');
  const c2 = await api('/api/records', { method: 'POST', body: JSON.stringify(payload) }, clerk.json.token);
  ok(c2.status === 200 && c2.json.duplicated === true && c2.json.record.id === c1.json.record.id, '同一 clientUuid 重传幂等返回同一记录');

  // 同筐号第二次提交 → 应被标记疑似重复
  const payload2 = { ...payload, clientUuid: uuid + '-2', weightJin: 18.6, basketNo: 'SMOKE-BASKET-1', eventAt: '2026-12-05 09:18:00' };
  const c3 = await api('/api/records', { method: 'POST', body: JSON.stringify(payload2) }, clerk.json.token);
  ok(c3.json.dup === true && c3.json.record?.dupFlag === true, `同筐号二次过秤被标记重复 dupOf=${c3.json.record?.dupOfId}`);

  // 预检接口
  const dc = await api('/api/records/dup-check', { method: 'POST', body: JSON.stringify({ workDate: '2026-12-05', pickerBadge: 'CG-0268', weightJin: 18.6, basketNo: 'SMOKE-BASKET-1' }) }, clerk.json.token);
  ok(!!dc.json.candidate, 'dup-check 返回候选');

  // 采茶工 CG-0268 登录提交申诉
  const pk268 = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'cg-0268', password: '123456' }) });
  const appeal = await api('/api/appeals', { method: 'POST', body: JSON.stringify({ targetType: 'weight', recordId: c1.json.record.id, content: '冒烟测试：我复称是 20 斤，申请核对重量。', expectedValue: '20 斤' }) }, pk268.json.token);
  ok(appeal.status === 201 && appeal.json.appeal?.appealNo, `采茶工申诉提交 ${appeal.json.appeal?.appealNo}`);
  // 管理员处理申诉并改重 20.0
  const handle = await api(`/api/appeals/${appeal.json.appeal.id}/handle`, {
    method: 'POST', body: JSON.stringify({ reply: '冒烟核对：秤读数无误，录入重量更正为 20.0 斤。', correction: { weightJin: 20 } }),
  }, admin.json.token);
  ok(handle.status === 200 && handle.json.appeal.status === 'adjusted', '申诉处理并联动改账 → adjusted');
  ok(handle.json.corrected?.weightJin === 20 && handle.json.corrected?.amount > 0, `改后重量 ${handle.json.corrected?.weightJin} 金额 ${handle.json.corrected?.amount}`);

  // 重复结论：剔除第二条
  const resolve = await api(`/api/records/${c3.json.record.id}/resolve-dup`, { method: 'POST', body: JSON.stringify({ resolution: 'exclude', reason: '冒烟：确认同一筐' }) }, clerk.json.token);
  ok(resolve.status === 200 && resolve.json.record.status === 'excluded', '重复条剔除');

  // 工价修改 + 审计
  const pr = await api('/api/prices/2026-12-05', { method: 'PUT', body: JSON.stringify({ prices: { special: 13, bud1: 7, bud2: 3.5, duijia: 2 }, reason: '冒烟调价' }) }, admin.json.token);
  ok(pr.status === 200 && pr.json.prices.special === 13, '管理员设置当日工价');
  const audit = await api('/api/audit?pageSize=5', {}, admin.json.token);
  ok(audit.json.items?.some(a => a.action === 'price_update'), '审计日志含改价痕迹');
  const clerkForbidden = await api('/api/prices/2026-12-05', { method: 'PUT', body: JSON.stringify({ prices: { special: 1, bud1: 1, bud2: 1, duijia: 1 } }) }, clerk.json.token);
  ok(clerkForbidden.status === 403, '收青员不能改工价');

  console.log(`\n结果：${pass} 通过，${fail} 失败`);
  if (fail) process.exit(1);
};
run().catch(e => { console.error(e); process.exit(1); });
