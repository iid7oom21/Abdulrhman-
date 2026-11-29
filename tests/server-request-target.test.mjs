import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function startServer(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.ts'], {
      cwd: root,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${output}`)), 15_000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.includes('RAVEN server listening')) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on('data', chunk => { output += chunk; });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`server exited with code ${code}:\n${output}`));
    });
  });
}

function request(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, headers }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

function alive(child) {
  return child.exitCode === null && child.signalCode === null;
}

test('a malformed request target is answered and the server keeps serving', async () => {
  const port = 3800 + Math.floor(Math.random() * 200);
  const child = await startServer(port);
  try {
    assert.equal(await request(port, '/api/health'), 200);

    const probes = [
      ['/raven/%E0%A4%A', {}],
      ['/raven/%', {}],
      ['/api/health', { Host: 'preview local' }],
    ];
    for (const [path, headers] of probes) {
      assert.equal(await request(port, path, headers), 400, `expected 400 for ${JSON.stringify(path)} with ${JSON.stringify(headers)}`);
      assert.ok(alive(child), `server exited after ${JSON.stringify(path)}`);
      assert.equal(await request(port, '/api/health'), 200);
    }
  } finally {
    if (alive(child)) child.kill();
  }
});

test('valid request targets keep their current answers', async () => {
  const port = 4000 + Math.floor(Math.random() * 200);
  const child = await startServer(port);
  try {
    assert.equal(await request(port, '/'), 302);
    assert.equal(await request(port, '/api/health'), 200);
    assert.equal(await request(port, '/dialogue'), 200);
    assert.equal(await request(port, '/does-not-exist'), 404);
  } finally {
    if (alive(child)) child.kill();
  }
});
