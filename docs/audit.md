# Pre-run architecture review

Scope: the [original proposal](initial-draft.md) and its sample router. The sketch was reviewed before running the application. The code under `src/` implements the revisions below.

| Review question | Finding in the first draft | Decision and verification |
| --- | --- | --- |
| Would checkout need a wholesale rewrite? | No. Inventory reads were identified as a separate first release. | Keep both upstreams live. Test users and orders while changing only the inventory target. |
| Is the ingress boundary transparent? | The public port was correct. A prefix match also sent `/api/inventory-old` to inventory, and any unknown path fell through to legacy. | Allow only three read paths. Preserve stable response fields, validate the query and contract-test both providers. Unknown routes get 404. |
| Can the new service survive a database failure? | **No.** The first design queried the same tables. Stopping the old HTTP service alone would leave the hidden database dependency untested. | Give each service a private, differently shaped fixture. The new process reads independently. Production requires snapshot, CDC, lag checks, reconciliation and one authorized writer. A disconnected demo snapshot cannot sell seats. |
| Can we safely reverse the cutover? | “When the service is running” said nothing about readiness, parity or rollback. | Check both providers before switching the route in memory. Keep the old route if either check fails. Drain in-flight reads on the previously selected provider. Never silently reroute to a possibly stale source on a failed request. |
| How are faults and identity handled? | The code had no deadline or error handling. The plan left sessions unspecified. | Bound total upstream time and return a structured 502. Limit the demo to synthetic public reads. For real accounts, validate identity at ingress, share session state during transition and authorize inside each service. |
| Are the tools appropriate? | Docker can run the services. “Use DMS later” skipped source prerequisites, delay and ownership. | Use Compose for local isolation. For a compatible production database, configure log capture and validation before cutover. Engineers still implement domain logic and schema mapping. |

### What would change a release decision?

Block promotion on a contract mismatch, a stale read model, authorization differences or excess errors. After a writer migration, a pointer change by itself is unsafe. Fence the new writer, replay and verify outstanding changes on the old side, and only then consider switching write ownership back. Prefer a forward fix if reconciliation cannot be demonstrated.
