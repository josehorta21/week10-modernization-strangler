# AI disclosure and prompt log

**Tool used** • OpenAI ChatGPT (Codex). The input for this assignment was an uploaded Week 10 Markdown brief. The architecture prompt and review checklist below are reproduced verbatim from that input, including its Markdown escapes. They were supplied together. They are not separate messages or a reconstructed conversation. The sample domain was adapted to ticket sales in the implementation.

The brief also specified the QA demonstration, deliverable format, timing and grading criteria. This log quotes the actual technical prompts. It excludes the grading table, submission template and administrative messages.

## 1. Architecture and prototype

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

## 2. Review instructions in the same input

```text
- **The "Big Bang" Hallucination:** Did the AI propose shutting down the legacy system and rewriting everything simultaneously?
  - *Correction:* Reject this approach. Verify that the proposal uses an incremental pattern (e.g., Strangler Fig) where legacy and modernized components coexist.
- **Unified Ingress Boundary:** Does the client interact with a single API Gateway endpoint, or did the AI require the client to change its base URLs to hit the new service directly?
  - *Correction:* The API Gateway must shield clients from internal architectural refactoring. The public interface should remain consistent.
- **Dual-Write / Data Decoupling Blind Spot:** Did the AI address how data is synchronized between the legacy database and the newly extracted microservice database, or did it assume both services share the exact same legacy database tables indefinitely?
- **Tool Viability:** Are the evaluated migration tools (e.g., AWS DMS, Azure Migrate, Docker, Debezium) used in scenarios matching their actual design, or did the AI hallucinate their capabilities (e.g., claiming a block-level server migrator can automatically extract business logic)?
```

## Outputs and scope

The assistant drafted the [initial design and proxy sketch](initial-draft.md), checked it before execution, then helped implement the revised services, tests, dashboard and documentation. The [review record](audit.md) identifies the defects and the relevant fixes. These checks were AI-assisted. The live Docker stop, narration and webcam demonstration are presenter tasks.
