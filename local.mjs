// Development fallback and test harness. Compose runs these same three entry points.
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';

export async function launch(service, env = {}) {
  const child = fork(new URL('./src/' + service + '/server.mjs', import.meta.url), [], {
    env: { ...process.env, BIND: '127.0.0.1', PORT: '0', ...env }
  });
  const address = await new Promise((resolve, reject) => {
    const exit = () => reject(new Error(service + ' exited during startup'));
    child.once('exit', exit);
    child.once('error', reject);
    child.once('message', ({ port }) => {
      child.off('exit', exit);
      resolve('http://127.0.0.1:' + port);
    });
  });
  return {
    child, address,
    async stop() {
      if (child.exitCode !== null || child.signalCode) return;
      const closed = once(child, 'exit');
      child.kill('SIGTERM');
      await closed;
    }
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const children = [];
  let closing = false;
  async function stop() {
    if (closing) return;
    closing = true;
    await Promise.all(children.map(s => s.stop()));
  }
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  try {
    const legacy = await launch('legacy');
    children.push(legacy);
    const modern = await launch('inventory');
    children.push(modern);
    const gateway = await launch('gateway', {
      LEGACY_ORIGIN: legacy.address, INVENTORY_ORIGIN: modern.address, PORT: process.env.PORT ?? '8080'
    });
    children.push(gateway);
    console.log('Turnstile • ' + gateway.address);
    console.log('Legacy PID ' + legacy.child.pid + ' | inventory PID ' + modern.child.pid);
  } catch (error) {
    await stop();
    throw error;
  }
}
