// 同时启动后端（tsx watch）与前端 Vite（带 /api、/uploads 代理）
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const procs = [
  spawn(npmCmd, ['run', 'dev:server'], { stdio: 'inherit', cwd: root, shell: process.platform === 'win32' }),
  spawn(npmCmd, ['run', 'dev:web'], { stdio: 'inherit', cwd: root, shell: process.platform === 'win32' }),
];

const killAll = () => {
  for (const p of procs) {
    try { p.kill(); } catch { /* ignore */ }
  }
  process.exit(0);
};
process.on('SIGINT', killAll);
process.on('SIGTERM', killAll);
