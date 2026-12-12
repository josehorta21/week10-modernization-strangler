const $ = id => document.getElementById(id);
const paths = ['users', 'orders', 'inventory'];
const names = { legacy: 'Legacy monolith', inventory: 'Inventory service' };
const snapshots = new Map();
let selected = 'inventory';
let view = 'body';
let busy = false;
let displayed = '';
$('host').textContent = $('gateway-host').textContent = location.host;

function showPage() {
  const plan = location.hash === '#migration';
  $('results').hidden = $('actions').hidden = plan;
  $('migration').hidden = !plan;
  $('title').textContent = plan ? 'Ticketing migration plan' : 'Gateway console';
  $('subtitle').textContent = plan
    ? 'Extract seat availability first. Keep checkout and account management on the existing system.'
    : 'Inspect ticketing requests through a single public endpoint.';
  $(plan ? 'migration-link' : 'overview-link').setAttribute('aria-current', 'page');
  $(plan ? 'overview-link' : 'migration-link').removeAttribute('aria-current');
  $('notice').hidden = true;
}
window.addEventListener('hashchange', showPage);
showPage();

function notify(text, error = false) {
  $('notice').className = error ? 'error' : '';
  $('notice').textContent = text;
  $('notice').hidden = false;
}

function formatJSON(data) {
  const box = $('response');
  box.replaceChildren();
  displayed = JSON.stringify(data, null, 2);
  const token = /"(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?/g;
  let pos = 0;
  for (const match of displayed.matchAll(token)) {
    box.append(displayed.slice(pos, match.index));
    const span = document.createElement('span');
    const val = match[0];
    pos = match.index + val.length;
    span.className = displayed[pos] === ':' ? 'key' : val.startsWith('"') ? 'string' : 'number';
    span.textContent = val;
    box.append(span);
  }
  box.append(displayed.slice(pos));
  box.scrollTop = 0;
}
function inspect(name) {
  selected = name;
  for (const item of paths) {
    $(item).classList.toggle('selected', name === item);
    $(item).querySelector('.endpoint').setAttribute('aria-pressed', String(item === name));
  }
  $('path').textContent = '/api/' + selected;
  const data = snapshots.get(selected);
  $('response-status').textContent = data ? data.code + ' · ' + data.latency : '';
  formatJSON(data ? data[view] : { status: 'Waiting for response' });
}
for (const mode of ['body', 'headers']) {
  $(mode + '-tab').onclick = () => {
    view = mode;
    for (const button of document.querySelectorAll('.tabs button')) {
      button.setAttribute('aria-pressed', String(button.id === mode + '-tab'));
    }
    inspect(selected);
  };
}
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(displayed);
    notify('Copied response to the clipboard.');
  } catch {
    const range = document.createRange();
    range.selectNodeContents($('response'));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    notify('Response selected. Use your keyboard to copy it.');
  }
};

function renderFlow() {
  let ok = 0;
  const target = snapshots.get('inventory')?.target;
  const old = target === 'legacy';
  document.querySelector('.map').classList.toggle('standby', old);
  $('legacy-paths').textContent = old ? 'Users, orders & stock' : 'Users & orders';
  $('inventory-paths').textContent = old ? 'No active route' : 'Seat availability';
  for (const provider of ['legacy', 'inventory']) {
    const calls = [...snapshots.values()].filter(row => row.target === provider);
    const failed = calls.find(row => row.code !== 200);
    const status = $(provider + '-status');
    status.className = 'signal' + (failed ? ' fail' : calls.length ? ' ok' : '');
    status.textContent = failed ? String(failed.code) : calls.length ? '200 OK' : (old ? 'Standby' : '—');
    $(provider + '-node').classList.toggle('failed', Boolean(failed));
  }
  for (const item of paths) {
    const data = snapshots.get(item);
    if (!data) continue;
    const row = $(item);
    const tag = row.querySelector('.tag');
    tag.className = 'tag ' + data.target;
    tag.querySelector('use').setAttribute('href', data.target === 'legacy' ? '#i-server' : '#i-cube');
    tag.querySelector('span').textContent = data.target === 'inventory' ? 'Modern' : data.target === 'legacy' ? 'Legacy' : 'Unknown';
    row.querySelector('.http').className = data.code === 200 ? 'http' : 'http fail';
    row.querySelector('.http').textContent = data.code;
    row.querySelector('.duration').textContent = data.latency;
    if (data.code === 200) ok++;
  }
  $('summary').textContent = ok + ' of 3 passed';
  $('summary').classList.toggle('fail', ok !== 3);
  $('updated').textContent = 'Last check ' + new Date().toLocaleTimeString('en-US');
}

async function request(name) {
  const start = performance.now();
  let data;
  try {
    const response = await fetch('/api/' + name, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    data = {
      target: response.headers.get('x-route-target'),
      code: response.status, body: await response.json(),
      headers: Object.fromEntries(response.headers.entries())
    };
  } catch {
    data = { target: null, code: 'ERR', body: { error: 'Cannot reach gateway' }, headers: {} };
  }
  data.latency = Math.round(performance.now() - start) + ' ms';
  snapshots.set(name, data);
  const node = $(data.target + '-node');
  if (node?.getAnimations) {
    node.classList.remove('testing');
    void node.offsetWidth;
    node.classList.add('testing');
  }
}
function lock(value) {
  busy = value;
  document.querySelectorAll('#run, .send').forEach(button => button.disabled = value);
  $('switch').disabled = value || !snapshots.get('inventory')?.target;
}
async function run(items, choose = selected, keepNotice = false) {
  if (busy) return;
  lock(true);
  if (!keepNotice) $('notice').hidden = true;
  $('updated').textContent = 'Checking routes…';
  try {
    await Promise.all(items.map(request));
    renderFlow();
    inspect(choose);
  } finally { lock(false); }
}
for (const name of paths) {
  const row = document.createElement('div');
  row.id = name;
  row.className = 'row';
  row.innerHTML = '<button class="endpoint"><b>GET</b>/api/' + name + '</button>' +
    '<span class="tag"><svg><use href="#i-server"/></svg><span>—</span></span>' +
    '<span class="http">…</span><span class="duration">—</span>' +
    '<button class="send" aria-label="Send GET /api/' + name + '">Send<svg><use href="#i-arrow"/></svg></button>';
  function choose() {
    inspect(name);
    if (matchMedia('(max-width: 1000px)').matches) document.querySelector('.inspect').scrollIntoView({ block: 'nearest' });
  }
  row.onclick = choose;
  row.querySelector('.send').onclick = async event => {
    event.stopPropagation();
    await run([name], name);
    choose();
  };
  $('rows').append(row);
}
$('run').onclick = () => run(paths);

let destination;
$('switch').onclick = () => {
  const active = snapshots.get('inventory').target;
  destination = active === 'inventory' ? 'legacy' : 'inventory';
  $('from').textContent = names[active];
  $('to').textContent = names[destination];
  $('dialog').showModal();
};
$('cancel').onclick = () => $('dialog').close();
$('confirm').onclick = async () => {
  $('dialog').close();
  lock(true);
  try {
    const res = await fetch('/control/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Turnstile-Action': 'switch' },
      body: JSON.stringify({ target: destination }), signal: AbortSignal.timeout(5000)
    });
    const result = await res.json();
    if (!res.ok) notify(result.error, true);
    else if (!result.changed) notify('Inventory was already on ' + names[result.active] + '.');
    else notify(result.matched + ' events matched. Inventory now routes to ' + names[result.active] + '.');
  } catch { notify('Switch result unavailable. Check the current route before retrying.', true); }
  finally { lock(false); }
  await run(paths, 'inventory', true);
};
inspect(selected);
run(paths);
