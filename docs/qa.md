# Verification record

## Docker Compose regression test

**[Container run 48925354432](https://github.com/josehorta21/week10-modernization-strangler/actions/runs/48925354432)** · code revision `1722e13` · **passed**. The Ubuntu runner built all three images, checked the live cutover, stopped the legacy container and restored it without restarting the gateway.

The [first container test](https://github.com/josehorta21/week10-modernization-strangler/actions/runs/48925198362) caught a failure that loopback tests missed. Both legacy requests hit the 1.5-second deadline, then a healthy inventory request also received 502. The shared name lookup path was a likely coupling point. Node documents how [OS DNS lookup consumes worker threads](https://nodejs.org/api/dns.html#implementation-considerations).

The gateway now uses a separate asynchronous IPv4 DNS resolver for each Docker hostname lookup with a 400 ms query timeout and a single attempt. The overall 1.5-second upstream deadline still applies. To test the fix, the suite also overlaps eight requests to each side during the outage. This exercises Docker service discovery even when the stopped name is unavailable. The local process tests use numeric addresses.

### Docker Compose output from the passing run

```text
users • 200 via legacy in 53 ms
orders • 200 via legacy in 8 ms
inventory • 1/1 HTTP 200, same stock, max 22 ms
80/80 inventory reads returned HTTP 200 • modern → legacy → modern • zero stock differences
 Container turnstile-week10-legacy-1 Stopping
 Container turnstile-week10-legacy-1 Stopped
NAME                           IMAGE                        COMMAND                  SERVICE     CREATED         STATUS                              PORTS
turnstile-week10-gateway-1     turnstile-week10-gateway     "docker-entrypoint.s…"   gateway     7 seconds ago   Up 6 seconds (healthy)              127.0.0.1:8080->8080/tcp
turnstile-week10-inventory-1   turnstile-week10-inventory   "docker-entrypoint.s…"   inventory   7 seconds ago   Up 6 seconds (healthy)
turnstile-week10-legacy-1      turnstile-week10-legacy      "docker-entrypoint.s…"   legacy      7 seconds ago   Exited (0) Less than a second ago
users • 502 via gateway in 31 ms
orders • 502 via gateway in 3 ms
Parallel outage • 8/8 legacy 502, 8/8 inventory 200 • max inventory 26 ms
inventory • 30/30 HTTP 200, same stock, max 4 ms
 Container turnstile-week10-legacy-1 Starting
 Container turnstile-week10-legacy-1 Started
users • 200 via legacy in 35 ms
orders • 200 via legacy in 4 ms
inventory • 1/1 HTTP 200, same stock, max 3 ms
PASS • recovered without restarting the gateway
```

## Local integration and browser results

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
| Compose validation | Docker Compose v2.39.4 accepted `config --quiet`. A config check validates the definition only. See the separate container run above. |

The sample proves response continuity for these requests. It cannot prove a future availability percentage or guarantee identical latency under production load. Times are measurements from one run.

## Reproduce the tests

- Run `node --test --test-concurrency=1 tests/*.test.mjs` from the project root. These tests start and stop their own processes on temporary ports.
- With Docker Desktop running and a fresh lab, run `sh tests/compose.sh`. It builds, waits, checks both providers, exercises cutover, stops the legacy container and brings it back. The script leaves the lab running. To remove this project's containers and networks, run `docker compose down`.
- For a browser check, start the gateway on port 8080 with the modern route active and both services running. From a Python 3 virtual environment, run `python -m pip install playwright`, `python -m playwright install chromium` and `python tests/browser.py`. If you have a Chromium executable, set `CHROMIUM_PATH` instead of downloading one. Set `SCREEN_DIR=test-results` to retain screenshots locally.
- In the browser, open Network, select Fetch/XHR, then run all checks. Inspect Request URL, Status, X-Served-By, X-Route-Target and X-Schema-Version. Filter Console for unexpected exceptions. A deliberate upstream failure should create visible HTTP 502 entries.

## Selected raw output

### Node integration suite • Node.js v24.24.0

```text
legacy listening on 37755
inventory listening on 46019
gateway listening on 42185
users • 200 via legacy in 45 ms
orders • 200 via legacy in 5 ms
inventory • 1/1 HTTP 200, same stock, max 13 ms
✔ single ingress identifies legacy and modern payloads and headers (407.169852ms)
legacy listening on 36065
inventory listening on 40571
gateway listening on 34259
✔ exact paths, method restrictions, query forwarding and switching boundary (358.556163ms)
legacy listening on 40621
inventory listening on 43561
gateway listening on 44391
80/80 inventory reads returned HTTP 200 • modern → legacy → modern • zero stock differences
✔ uninterrupted reads during live rollback and promotion (844.602841ms)
legacy listening on 34035
inventory listening on 41159
gateway listening on 39099
users • 200 via legacy in 25 ms
orders • 200 via legacy in 4 ms
inventory • 1/1 HTTP 200, same stock, max 13 ms
users • 502 via gateway in 3 ms
orders • 502 via gateway in 2 ms
Parallel outage • 8/8 legacy 502, 8/8 inventory 200 • max inventory 22 ms
inventory • 30/30 HTTP 200, same stock, max 2 ms
legacy listening on 34035
users • 200 via legacy in 6 ms
orders • 200 via legacy in 3 ms
inventory • 1/1 HTTP 200, same stock, max 1 ms
✔ real legacy stop, graceful 502, modern independence and recovery (392.288454ms)
legacy listening on 43111
inventory listening on 32947
gateway listening on 40941
✔ inventory failure does not break orders or trigger a stale fallback (261.961589ms)
legacy listening on 34025
gateway listening on 45205
✔ a mismatched projection blocks the change without mutating the route (251.376374ms)
legacy listening on 41567
gateway listening on 45411
✔ a stalled provider is bounded by the gateway deadline (1659.199035ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 4294.85968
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
Requests across a live legacy shutdown: [('/api/users', 200), ('/api/orders', 200), ('/api/inventory', 200), ('/api/users', 502), ('/api/orders', 502), ('/api/inventory', 200), ('/api/users', 502), ('/api/inventory', 200)]
Origin: 127.0.0.1:8080 • uncaught JS exceptions: 0
Expected HTTP failures: legacy routes only. Error JSON and stock JSON both visible.
```
