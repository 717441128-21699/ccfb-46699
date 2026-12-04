/* 真实浏览器巡检：启动本机 Chrome，登录三种角色，逐页渲染+关键交互，截图并收集报错 */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8850';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SHOT_DIR = path.resolve(import.meta.dirname, 'shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const errors = [];
const check = [];
function ok(cond, msg) { check.push({ ok: !!cond, msg }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); }

async function clickText(page, selector, text) {
  await page.$$eval(selector, (els, t) => {
    const el = [...els].find((e) => (e.textContent || '').includes(t));
    if (!el) throw new Error('点击目标未找到: ' + t);
    el.click();
  }, text);
}

async function login(page, username, password) {
  await page.goto(BASE + '/login', { waitUntil: 'networkidle2' });
  return page.evaluate(async ({ u, p }) => {
    const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u, password: p }) });
    const j = await r.json();
    if (!j.token) throw new Error('login failed: ' + JSON.stringify(j));
    localStorage.setItem('tea_token_v1', j.token);
    localStorage.setItem('tea_user_v1', JSON.stringify(j.user));
    return j.user.role;
  }, { u: username, p: password });
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--window-size=1440,900'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('requestfailed', (r) => { if (!r.url().includes('favicon')) errors.push('requestfailed: ' + r.url() + ' ' + (r.failure()?.errorText || '')); });

try {
  // 0. 登录页
  await page.goto(BASE + '/login', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.body.innerText.includes('登录系统'), { timeout: 10000 });
  ok(true, '登录页渲染');
  await page.screenshot({ path: path.join(SHOT_DIR, '01-login.png') });

  // 1. 管理员：结算
  await login(page, 'admin', 'admin123');
  await page.goto(BASE + '/settlement', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.body.innerText.includes('采茶工当日工资表'), { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 1200));
  const payrollRows = await page.$$eval('table.tbl tbody tr', (trs) => trs.length);
  ok(payrollRows > 80, `结算页工资表渲染 ${payrollRows} 行`);
  await page.screenshot({ path: path.join(SHOT_DIR, '02-settlement.png'), fullPage: false });

  // 2. 工价
  await page.goto(BASE + '/pricing', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.body.innerText.includes('保存当日工价'), { timeout: 15000 });
  const priceCards = await page.$$eval('.price-card', (els) => els.length);
  ok(priceCards === 4, `工价页 4 张品级卡（${priceCards}）`);
  await page.screenshot({ path: path.join(SHOT_DIR, '03-pricing.png') });

  // 3. 申诉核对
  await page.goto(BASE + '/review', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.body.innerText.includes('申诉与核对'), { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 1000));
  const appealCards = await page.$$eval('.card.card-pad', (els) => els.filter((e) => e.textContent.includes('AP2026')).length);
  ok(appealCards >= 20, `申诉工单列表渲染 ${appealCards} 条`);
  await page.screenshot({ path: path.join(SHOT_DIR, '04-review.png') });
  await clickText(page, 'button', '重复筐核对');
  await page.waitForFunction(() => document.body.innerText.includes('系统标记的疑似同一筐'), { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 1000));
  const dupCards = await page.$$eval('.rec-item.flagged', (els) => els.length);
  ok(dupCards >= 5, `重复筐待核对列表 ${dupCards} 条`);
  await page.screenshot({ path: path.join(SHOT_DIR, '05-dups.png') });

  // 4. 审计
  await page.goto(BASE + '/audit', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.body.innerText.includes('改账痕迹'), { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 800));
  const auditRows = await page.$$eval('table.tbl tbody tr', (trs) => trs.length);
  ok(auditRows > 20, `审计页表格 ${auditRows} 行`);
  await page.screenshot({ path: path.join(SHOT_DIR, '06-audit.png') });

  // 5. 管理员进收青页（站点选择器）
  await page.goto(BASE + '/collect', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.body.innerText.includes('第一步'), { timeout: 15000 });
  ok(true, '管理员可打开收青称重页');
  await page.screenshot({ path: path.join(SHOT_DIR, '07-collect-admin.png') });

  // 6. 收青员交互
  await login(page, 'clerk1', '123456');
  await page.goto(BASE + '/collect', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.body.innerText.includes('第一步'), { timeout: 15000 });
  await page.locator('.badge-scan input').fill('CG-0001');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.picker-card', { timeout: 10000 });
  ok(true, '扫工牌识别出采茶工卡片');
  await page.screenshot({ path: path.join(SHOT_DIR, '08-badge.png') });

  await clickText(page, 'button', '使用模拟秤');
  await new Promise((r) => setTimeout(r, 1800));
  const weightShown = await page.$eval('.scale-display .weight', (el) => el.textContent.trim());
  ok(Number(weightShown) > 0, `模拟秤读数驱动重量显示：${weightShown} 斤`);
  await page.screenshot({ path: path.join(SHOT_DIR, '09-scale.png') });

  // 点 5 次一芽一叶 + 2 次一芽两叶
  const plusBtns = await page.$$('.count-btn.plus');
  for (let i = 0; i < 5; i++) { await plusBtns[0].click(); await new Promise((r) => setTimeout(r, 60)); }
  for (let i = 0; i < 2; i++) { await plusBtns[1].click(); await new Promise((r) => setTimeout(r, 60)); }
  await new Promise((r) => setTimeout(r, 400));
  const ratioText = await page.$eval('.ratio-bar', (el) => el.parentElement.textContent);
  ok(ratioText.includes('规则建议'), '抽样计数后出现规则建议级');
  await page.click('.grade-opt');
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: path.join(SHOT_DIR, '10-grade.png') });

  // 退回流程 + 上传照片
  await page.click('label.reject-toggle');
  await page.waitForSelector('.reason-chips', { timeout: 5000 });
  const fileInput = await page.$('input[type=file]');
  await fileInput.uploadFile(path.resolve(import.meta.dirname, '..', 'server', 'uploads', 'photos', 'seed-heat-1.png'));
  await page.waitForSelector('.photo-preview img', { timeout: 10000 });
  ok(true, '退回照片上传/压缩预览成功');
  await page.screenshot({ path: path.join(SHOT_DIR, '11-reject.png') });
  const queueEmpty = await page.evaluate(() => document.body.innerText.includes('队列为空'));
  ok(queueEmpty, '在线状态队列显示为空');

  // 7. 采茶工手机端
  await page.setViewport({ width: 430, height: 932 });
  await login(page, 'CG-0001', '123456');
  await page.goto(BASE + '/picker', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.body.innerText.includes('本季累计工钱'), { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 1200));
  const basketCards = await page.$$eval('.basket-card', (els) => els.length);
  ok(basketCards >= 10, `手机查账当日筐卡渲染 ${basketCards} 张`);
  await page.screenshot({ path: path.join(SHOT_DIR, '12-picker-account.png') });

  await page.click('.phone-tabbar button:nth-child(2)');
  await page.waitForFunction(() => document.body.innerText.includes('被退回的筐'), { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 800));
  const rejectCards = await page.$$eval('.basket-card.rejected', (els) => els.length);
  ok(rejectCards >= 1, `退回页渲染 ${rejectCards} 张退回卡（含照片）`);
  const rejectImgs = await page.$$eval('.reject-photo', (els) => els.length);
  ok(rejectImgs >= 1, `退回照片元素 ${rejectImgs} 个`);
  await page.screenshot({ path: path.join(SHOT_DIR, '13-picker-rejects.png') });

  await page.click('.phone-tabbar button:nth-child(3)');
  await page.waitForFunction(() => document.body.innerText.includes('我的申诉'), { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 800));
  const appealRows = await page.$$eval('.appeal-card', (els) => els.length);
  ok(appealRows >= 3, `申诉页渲染 ${appealRows} 条申诉`);
  await page.screenshot({ path: path.join(SHOT_DIR, '14-picker-appeals.png') });

  await page.click('.phone-tabbar button:nth-child(1)');
  await new Promise((r) => setTimeout(r, 500));
  await clickText(page, 'button', '有异议？申诉');
  await page.waitForSelector('.modal', { timeout: 8000 });
  ok(true, '筐记录申诉弹窗打开');
  await page.screenshot({ path: path.join(SHOT_DIR, '15-picker-appeal-modal.png') });
} catch (e) {
  console.error('UI CHECK FATAL:', e);
  errors.push('fatal: ' + e.message);
} finally {
  await browser.close();
}

console.log('\n===== 浏览器巡检结果 =====');
const failed = check.filter((c) => !c.ok);
console.log(`断言 ${check.length - failed.length}/${check.length} 通过`);
if (errors.length) {
  console.log(`\n控制台/页面错误 ${errors.length} 条：`);
  for (const e of errors.slice(0, 30)) console.log('  -', e);
} else {
  console.log('控制台无错误');
}
console.log('截图目录：', SHOT_DIR);
process.exit(failed.length || errors.length ? 1 : 0);
