# Verification record

These observations come from HTTP and browser runs against separate Node processes. The services used the same entry points and fixture files as the Docker images. No upstream was replaced by a mock in the failure or cutover run. The drift and stall tests intentionally use a controlled test provider.

## Observed outcomes

| Test | Observation |
| --- | --- |
| Normal ingress | Both legacy routes returned v1 and 200. The modern route returned v2 and 200. |
| Switching while reading | 80 of 80 inventory GETs returned 200. Both providers served traffic during the test. The same two event IDs and seat counts appeared before, during and after both changes. |
| Legacy process stopped | Users and orders returned a bounded 502. All 30 independent inventory requests returned 200 with 42 and 18 seats. The gateway rejected an attempted switch to the unavailable provider. |
| Restart | The original gateway served all three routes again. |
| Reverse failure | With the inventory process stopped, the orders check passed. The inventory call failed without a silent fallback. |
| Stale snapshot | A one-seat discrepancy produced 409. The target stayed unchanged. |
| Stalled provider | The 1.5 s timeout produced 502 inside the 3 s test limit. |
| Desktop and mobile | Six Chromium viewport sizes passed overflow checks, including 1920 × 1080 and 390 × 844. Inspected the response and switched providers at both sizes. |
| DevTools equivalents | The healthy run saw one origin, 40 API calls, no network failures and no console or page exceptions. During a separate live process stop the expected HTTP errors appeared, with zero uncaught JavaScript exceptions. |
| Compose validation | Docker Compose v2.39.4 accepted `config --quiet`. A config check validates the definition only. For container evidence, use the separate Compose test or an observed CI run. |

The sample proves response continuity for these requests. It cannot prove a future availability percentage or guarantee identical latency under production load. Times are measurements from one run.

## Reproduce the tests

- Run `node --test --test-concurrency=1 tests/*.test.mjs` from the project root. These tests start and stop their own processes on temporary ports.
- With Docker Desktop running and a fresh lab, run `sh tests/compose.sh`. It builds, waits, checks both providers, exercises cutover, stops the legacy container and brings it back. The script leaves the lab running. To remove this project's containers and networks, run `docker compose down`.
- For a browser check, start the gateway on port 8080 with the modern route active and both services running. From a Python 3 virtual environment, run `python -m pip install playwright`, `python -m playwright install chromium` and `python tests/browser.py`. If you have a Chromium executable, set `CHROMIUM_PATH` instead of downloading one. Set `SCREEN_DIR=test-results` to retain screenshots locally.
- In the browser, open Network, select Fetch/XHR, then run all checks. Inspect Request URL, Status, X-Served-By, X-Route-Target and X-Schema-Version. Filter Console for unexpected exceptions. A deliberate upstream failure should create visible HTTP 502 entries.

## Selected raw output

### Node integration suite • Node.js v24.24.0

```text
legacy listening on 45033
inventory listening on 33197
gateway listening on 41629
users • 200 via legacy in 43 ms
orders • 200 via legacy in 5 ms
inventory • 1/1 HTTP 200, same stock, max 14 ms
✔ single ingress identifies legacy and modern payloads and headers (407.441986ms)
legacy listening on 34753
inventory listening on 35721
gateway listening on 37337
✔ exact paths, method restrictions, query forwarding and switching boundary (326.032524ms)
legacy listening on 38553
inventory listening on 42969
gateway listening on 37709
80/80 inventory reads returned HTTP 200 • modern → legacy → modern • zero stock differences
✔ uninterrupted reads during live rollback and promotion (762.658179ms)
legacy listening on 42403
inventory listening on 33875
gateway listening on 44043
users • 200 via legacy in 27 ms
orders • 200 via legacy in 3 ms
inventory • 1/1 HTTP 200, same stock, max 13 ms
users • 502 via gateway in 3 ms
orders • 502 via gateway in 2 ms
inventory • 30/30 HTTP 200, same stock, max 3 ms
legacy listening on 42403
users • 200 via legacy in 6 ms
orders • 200 via legacy in 1 ms
inventory • 1/1 HTTP 200, same stock, max 1 ms
✔ real legacy stop, graceful 502, modern independence and recovery (393.98365ms)
legacy listening on 43903
inventory listening on 42613
gateway listening on 34229
✔ inventory failure does not break orders or trigger a stale fallback (204.455207ms)
legacy listening on 44193
gateway listening on 40373
✔ a mismatched projection blocks the change without mutating the route (196.294035ms)
legacy listening on 44907
gateway listening on 33777
✔ a stalled provider is bounded by the gateway deadline (1649.383501ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 4062.874807
```

### Browser run and independent fault run

```text
Chromium 149.0.7827.0
PASS 1920 x 1080 • status, source, latency, no horizontal overflow
PASS 1440 x 900 • status, source, latency, no horizontal overflow
PASS 1024 x 768 • status, source, latency, no horizontal overflow
PASS 768 x 1024 • status, source, latency, no horizontal overflow
PASS 390 x 844 • status, source, latency, no horizontal overflow
PASS 320 x 700 • status, source, latency, no horizontal overflow
One origin: http://127.0.0.1:8080 • 40 API requests • 0 page/console/network errors
PASS desktop and mobile • request buttons, headers, rollback, promotion, plan
Requests across a live legacy shutdown: [('/api/inventory', 200), ('/api/users', 200), ('/api/orders', 200), ('/api/users', 502), ('/api/orders', 502), ('/api/inventory', 200), ('/api/users', 502), ('/api/inventory', 200)]
Origin: 127.0.0.1:8080 • uncaught JS exceptions: 0
Expected HTTP failures: legacy routes only. Error JSON and stock JSON both visible.
```
