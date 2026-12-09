import { spawn as nodeSpawn } from 'node:child_process';

export function runProcess(binary, args, { timeoutMs = 30000, spawn = nodeSpawn } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${binary} timed out after ${timeoutMs} ms.`));
    }, timeoutMs);
    child.stdout.on('data', (data) => { stdout += data; });
    child.stderr.on('data', (data) => { stderr = (stderr + data).slice(-4000); });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(new Error(`${binary} failed to start: ${error.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim().split('\n').pop() || `${binary} exited with code ${code}`));
    });
  });
}
