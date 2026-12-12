# Turnstile · Strangler Fig migration

**AD371 Application Architecture · Week 10**  
**José Antonio Horta Herrera**

A concert box office needs to change how fans check available seats without redeploying checkout. Turnstile extracts the inventory read path first. One gateway serves the dashboard and all three API routes. Stop the monolith and the inventory service still answers.

[Start the lab](#run-locally) · [Live failure test](#stop-the-monolith) · [Test evidence](docs/qa.md) · [AI design review](docs/audit.md) · [Prompt log](docs/prompts.md)

## Architecture

```mermaid
flowchart TD
    C["Browser or curl"] -->|"HTTP • 127.0.0.1:8080"| G["Node.js gateway"]
    G -->|"GET /api/users and /api/orders"| L["Legacy monolith • v1"]
    G -->|"GET /api/inventory"| I["Inventory service • v2"]
    G -.->|"Inventory rollback only"| L
    L --> A[("Private box office snapshot")]
    I --> B[("Private inventory projection")]
```

In the original system, profile data, orders and inventory lived in one codebase and one database. A stock display change could put purchases at risk. The demo models each backend with its own read-only JSON file. Each Docker image contains only its own service and shared HTTP utilities. Separate internal networks connect the gateway to each backend. Only the gateway has a published port.

**Scope.** These are synthetic read snapshots. The lab makes real network requests and switches the actual provider in memory. It does not implement payments, authentication, database replication or cloud provisioning. Seat counts are examples, and checkout remains responsible for confirming a seat. The console shows the most recent response for each route, including round-trip time measured in the browser.

## Run locally

Start Docker Desktop or Docker Engine with a current Compose v2+ plugin. The first build downloads the Node 24 Alpine base image. From the project directory, run the following commands.

```bash
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps
```

Open **[the console](http://127.0.0.1:8080/)** or **[the architecture and audit](http://127.0.0.1:8080/#migration)**. For foreground logs, use `docker compose up --build` instead and run the other commands in a second terminal. There is no npm installation step.

| Browser request | Default target | Expected result |
| --- | --- | --- |
| `GET /api/users` | Legacy monolith | 200, `X-Served-By: legacy`, uppercase user fields |
| `GET /api/orders` | Legacy monolith | 200, legacy order numbers and quantities |
| `GET /api/inventory` | Inventory service | 200, `X-Served-By: inventory`, `X-Schema-Version: v2` |
| `GET /api/inventory?event=EV-204` | Current stock provider | 200, one event with 42 seats |
| `GET /api/inventory-old` | Gateway | 404, no prefix match |

```bash
curl -i http://127.0.0.1:8080/api/users
curl -i http://127.0.0.1:8080/api/orders
curl -i 'http://127.0.0.1:8080/api/inventory?event=EV-204'
```

### Change providers without changing clients

1. Select **Run all checks**. Choose **Send** on users, then inventory. Compare the response body and the **Headers** tab. The browser only talks to port 8080.
2. Choose **Switch inventory** and **Verify & switch**. The gateway reads both snapshots and compares the sorted event IDs and available seats. A discrepancy returns 409. An unavailable provider returns 502. Either failure leaves the target unchanged.
3. Send the same inventory request. The legacy adapter derives availability from capacity minus sold seats. The business fields stay the same while provider metadata changes.
4. Switch back to **Inventory service** before the negative test. A gateway restart also restores this default. Run `node tests/probe.mjs cutover` with Node 22+ to observe a stream of 80 reads across a rollback and promotion.

A normal GET captures one provider before awaiting the upstream. The gateway swaps the in-memory target only after both checks pass. No process restarts and no request depends on two providers in the normal read path. The control endpoint is for a local, single-gateway lab. It requires a local host, JSON, a custom header and a matching browser origin. A production rollout needs authenticated operator access, audit logs and consistent, durable routing configuration across replicas.

### Stop the monolith

Keep the console open. In DevTools select **Network → Fetch/XHR**, then click **Run all checks** for a healthy baseline. In the same project directory, run the following live.

```bash
docker compose stop legacy
docker compose ps -a
curl -i http://127.0.0.1:8080/api/users
curl -i http://127.0.0.1:8080/api/orders
curl -i http://127.0.0.1:8080/api/inventory
```

Run the checks again. The gateway returns JSON with **502 Bad Gateway** for the two legacy paths. Inventory returns **200 OK** with its own data. The gateway has a 1.5-second upstream deadline. A failed request never silently switches to an older source. The 502 network entries are intentional. Check for uncaught JavaScript exceptions separately.

```bash
docker compose start legacy
docker compose ps
curl -i http://127.0.0.1:8080/api/users
```

Allow the process to start and rerun all checks. Expect three 200 responses. When finished, run `docker compose down`. If the host port is occupied, stop the application already using it before starting this lab.

### Repeatable QA

Node 22+ is needed on the host for the automated probes, but the dashboard and manual curl demo run with Docker alone. For a non-container rehearsal, `node local.mjs` starts the same three processes on loopback. Stop that rehearsal with Ctrl+C before starting Compose.

```bash
node --test --test-concurrency=1 tests/*.test.mjs
sh tests/compose.sh
```

| Completed QA check | Result | Scope |
| --- | --- | --- |
| [Docker Compose with a real container stop](https://github.com/josehorta21/week10-modernization-strangler/actions/runs/48925354432) | Pass | Built all three images, checked concurrent faults and recovered without restarting the gateway |
| Transparent routing | Pass | Three 200s and distinct headers on a single public origin |
| Live change and rollback | Pass | 80/80 reads succeeded across both changes, identical inventory |
| Failure isolation and recovery | Pass | Stopped legacy process, two clean 502s and 30/30 modern 200s, then recovery |
| Desktop and mobile layout | Pass | Six Chromium viewports from 320 to 1920 px wide |
| Browser health | Pass | 40 healthy API requests through one origin, no uncaught exceptions |
| Invalid routes and data | Pass | Rejected bad paths and queries, blocked one-seat mismatch and bounded a stall |

[Observed results and commands](docs/qa.md) distinguish Node process tests from Compose checks. Run the container stop live for the video. The samples do not establish a production uptime guarantee.

## Migration roadmap

The following is a production plan for an on-premises MySQL deployment. The local exercise demonstrates the proxy, contract adapter, route switch and isolated reads.

| Phase | Change | Exit condition |
| --- | --- | --- |
| 1. Assessment | Map callers, cookies, joins, scheduled exports and every writer. Capture checkout p95, errors, seat discrepancies and deployment lead time. | Baselines, test cases, owners and rollback steps are agreed. |
| 2. Strangler proxy | Put a replicated gateway in front of existing routes. Preserve public paths and compare sample responses, identity checks and status codes. | Existing clients work through the gateway and rollback has been rehearsed. |
| 3. Extract inventory reads | Seed a private read model, then consume committed stock changes. Shadow read-only requests. Compare availability for the same source position. | No unexplained differences. Replication lag remains inside the freshness budget. |
| 4. Cut over | Send stable cohorts of 5%, 25%, then 100% to inventory. Keep checkout as the sole writer. | Advance only while latency, freshness and errors meet agreed limits. Revert reads on breach. |
| 5. Retire deliberately | Remove obsolete reads after a full ticket-sale cycle with no callers. Migrate the next capability only when it delivers a customer outcome. | Decommission the monolith after remaining writers, exports, sessions and restore obligations have owners. |

**Data ownership and recovery.** For a compatible source, enable row-based MySQL binary logs and retain enough history to recover a delayed consumer. Start a full load plus change data capture (CDC) to a separate target. Apply stock updates in order and reject duplicate or older versions when building the projection. Compare row counts, keys and per-event availability at a common checkpoint. For example, pause promotion if lag exceeds five seconds or even one unexplained mismatch remains. These are proposed release criteria. For stale reads, send traffic back to the verified source. If that source is unavailable, mark inventory unavailable once its freshness limit expires. Never sell from the projection.

**Writes and sessions.** One checkout transaction remains authoritative throughout this phase. Avoid uncoordinated writes to two databases. A later writer handoff needs a write fence, drained transactions, a final replicated checkpoint, reconciliation and an explicit change of ownership. After new writes, replay them safely before any reverse handoff. Keep the existing cookie scope, validate sessions at ingress, move server-local sessions to a shared store with expiry and enforce authorization in each service. Shadow only safe reads. Test logout and expiry across both routes.

**Business decision.** Release the availability feature alongside the extraction. Compare the next on-sale event with the baseline using checkout success, wrong seat counts, p95 and time to release a stock change. Pause further extraction if reliability deteriorates or the next domain has no measurable customer benefit.

## Tool choices

| Tool | Role | Constraint |
| --- | --- | --- |
| [Docker Compose](https://docs.docker.com/compose/how-tos/networking/) | Reproduce three isolated services, name-based discovery and a repeatable stop test. | Containers alone cannot remove a shared table dependency. This lab uses two separate [internal networks](https://docs.docker.com/reference/compose-file/networks/). |
| [AWS DMS](https://docs.aws.amazon.com/dms/latest/userguide/CHAP_Task.CDC.html) | For the proposed MySQL migration, use full load plus ongoing log capture. Check [source](https://docs.aws.amazon.com/dms/latest/userguide/CHAP_Source.MySQL.html) and [target](https://docs.aws.amazon.com/dms/latest/userguide/CHAP_Target.MySQL.html) support first. | CDC has variable latency. [Data validation](https://docs.aws.amazon.com/dms/latest/userguide/CHAP_Validating.html) consumes resources and must be complemented by business-level checks. DMS cannot extract business logic. |
| Node.js HTTP gateway | Explicitly route each path, adapt v1 stock and bound failed upstream calls. | The single local instance is a failure point. Replicate it and move route changes to a secure control plane before production. |

Pattern reference: [AWS Prescriptive Guidance on Strangler Fig](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/strangler-fig.html).

## AI disclosure and prompt appendix

**Tool used:** OpenAI ChatGPT (Codex). The [initial draft](docs/initial-draft.md) correctly separated ingress from the two service roles and proposed incremental delivery. It incorrectly relied on shared tables and an overly broad URL prefix. The revised code uses private snapshots, explicit routes, an adapter, a deadline and a parity check. The [audit](docs/audit.md) records the reasoning and the remaining production work. The design, revisions, tests and documentation were AI-assisted.

The [verbatim technical prompt log](docs/prompts.md) includes the review checklist. The initial prompt from the uploaded Week 10 brief is reproduced here.

<details>
<summary>Show the original architecture prompt</summary>

```text
Act as an Enterprise Cloud Architect and Application Modernization specialist. I need to modernize a legacy on-premise monolithic web application using the Strangler Fig Pattern and containerized microservices.



The Legacy Context:

\- Monolithic backend running user management, product catalog, and order processing in a single codebase with a shared database.

\- High deployment risk: deploying a small fix to the catalog risks breaking order checkout.



The Assignment Deliverables:

1. Modernization & Migration Assessment:

   - A phased modernization roadmap (Phase 1: Ingress proxy setup, Phase 2: Domain extraction, Phase 3: Monolith decommissioning).

   - Evaluation of at least two migration tools (e.g., AWS DMS / Debezium for database sync, AWS Application Migration Service / Docker for containerization).

2. Working Strangler Fig Prototype (Node.js, Python, or Go via Docker Compose):

   - Service A (Legacy Monolith): Serves /api/users and /api/orders (legacy implementation with simulated legacy response format).

   - Service B (Modern Microservice): Serves modernized, optimized endpoints (e.g., /api/orders v2 or /api/inventory with faster response times and updated JSON schema).

   - Service C (API Gateway / Reverse Proxy): An Nginx, Traefik, or lightweight gateway listening on a single public port (e.g., :8080) that transparently routes legacy traffic to Service A and migrated domain paths to Service B.

3. Minimal Frontend or Dashboard:

   - A web dashboard or client page that issues requests to the single gateway and displays whether each response was served by the 'Legacy Monolith' or the 'Modernized Microservice', including response latency.



Provide the Docker Compose file, API gateway configuration, application source code for both services, and step-by-step setup commands.
```

</details>
