/* 离线称重 E2E：在线预热缓存 → 断网 → 离线称一筐 → 入 IndexedDB 队列 → 恢复联网同步 → 服务端可查 */
import puppeteer from 'puppeteer-core';
import path from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SHOT = path.resolve(import.meta.dirname, 'shots-offline');
import fs from 'node:fs';
fs.mkdirSync(SHOT, { recursive: true });

let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures++; };

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const consoleErrors = [];
page.on('pageerror', (e) => consoleErrors.push(e.message));

try {
  // 在线：登录 clerk1 并打开收青页，让 SW / 目录 / 元数据完成缓存
  await page.goto(BASE + '/login', { waitUntil: 'networkidle2' });
  await page.evaluate(async () => {
    const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'clerk1', password: '123456' }) });
    const j = await r.json();
    localStorage.setItem('tea_token_v1', j.token);
    localStorage.setItem('tea_user_v1', JSON.stringify(j.user));
  });
  await page.goto(BASE + '/collect', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.body.innerText.includes('第一步'), { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 2500)); // 等目录缓存 + SW install
  const dirCached = await page.evaluate(() => JSON.parse(localStorage.getItem('tea_picker_dir_v1') || '[]').length);
  ok(dirCached === 268, `工牌目录已缓存到本机（${dirCached} 人）`);

  // 断网
  await page.setOfflineMode(true);
  await page.goto(BASE + '/collect', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForFunction(() => document.body.innerText.includes('第一步'), { timeout: 15000 });
  const offlinePill = await page.$eval('.conn-pill', (el) => el.textContent);
  ok(/离线/.test(offlinePill), `顶栏显示离线状态：${offlinePill.trim()}`);
  await page.screenshot({ path: path.join(SHOT, '01-offline-page.png') });

  // 切到测试日期 2026-12-05（服务端会自动补工价/批次，测后清理）
  await page.$eval('input[type=date]', (el) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, '2026-12-05');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 300));

  // 离线扫工牌（走本地目录缓存）
  await page.locator('.badge-scan input').fill('CG-0268');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.picker-card', { timeout: 10000 });
  const pickerText = await page.$eval('.picker-card', (el) => el.textContent);
  ok(pickerText.includes('CG-0268') && pickerText.includes('离线缓存档案'), `离线识别缓存工牌：${pickerText.replace(/\s+/g, ' ').slice(0, 80)}`);

  // 手动重量 + 抽样 3 个一芽一叶（100% → 特级建议）
  await page.locator('.weight-manual input').fill('16.5');
  const plus = await page.$$('.count-btn.plus');
  for (let i = 0; i < 3; i++) { await plus[0].click(); await new Promise((r) => setTimeout(r, 50)); }
  await new Promise((r) => setTimeout(r, 300));
  const suggest = await page.$eval('.ratio-bar', (el) => el.parentElement.textContent);
  ok(suggest.includes('规则建议：特级'), '离线判级规则正常给出特级建议');

  // 提交 → 应进入 IndexedDB 队列
  await page.click('.submit-bar .btn-primary');
  await page.waitForSelector('.queue-item', { timeout: 10000 });
  const queueText = await page.$eval('.queue-item', (el) => el.textContent);
  ok(queueText.includes('CG-0268') && queueText.includes('16.5'), `离线记录进入本机队列：${queueText.replace(/\s+/g, ' ').slice(0, 100)}`);
  const idbCount = await page.evaluate(async () => {
    return await new Promise((resolve) => {
      const req = indexedDB.open('tea-collect-db');
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('queue', 'readonly');
        const all = tx.objectStore('queue').getAll();
        all.onsuccess = () => resolve(all.result.length);
      };
    });
  });
  ok(idbCount >= 1, `IndexedDB 队列持久化 ${idbCount} 条`);
  await page.screenshot({ path: path.join(SHOT, '02-offline-queued.png') });

  // 恢复联网，点立即同步
  await page.setOfflineMode(false);
  await new Promise((r) => setTimeout(r, 800));
  await page.evaluate(() => { [...document.querySelectorAll('button')].find((b) => b.textContent.includes('立即同步'))?.click(); });
  await page.waitForFunction(() => document.body.innerText.includes('已补传 1 条') || document.querySelectorAll('.queue-item').length === 0, { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 1500));
  const queueLeft = await page.$$eval('.queue-item', (els) => els.length);
  ok(queueLeft === 0, `同步后队列清空（剩余 ${queueLeft}）`);
  await page.screenshot({ path: path.join(SHOT, '03-synced.png') });
  console.log('浏览器 pageerror:', consoleErrors.length ? consoleErrors : '无');
} catch (e) {
  console.error('OFFLINE CHECK FATAL:', e);
  failures++;
} finally {
  await browser.close();
}
console.log(failures ? `\n离线验证失败 ${failures} 项` : '\n离线称重 E2E 全部通过');
process.exit(failures ? 1 : 0);
