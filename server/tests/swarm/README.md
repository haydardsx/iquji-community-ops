# Gateway Swarm integration checks

[简体中文](README.zh-CN.md)

From `server`, run `node tests/swarm/run.mjs` on a dedicated test Swarm manager with Go, Docker CLI and Docker Engine. The runner does not initialize or leave Swarm and does not modify existing services. It creates its own overlay, volumes and services, then removes only those resources.

Using the current Tiny SLB source and digest-pinned Traefik, the checks exercise continuous HTTP traffic, a 15-second request, WebSocket preservation, rejection of an unready generation, partial-switch rollback, ongoing health removal and recovery, HTTP-01 forwarding and responder failure, real TLS certificate rotation and persisted state after restart. Keys are generated during the test and never committed. Results are JSON; failed checks must not be reported as successful uninterrupted deployment validation.

Scaling adds a delayed-ready second replica and verifies that it receives traffic only after readiness, with total slot weight remaining 7. Shrinking switches to a new generation while both old replicas remain running and an existing WebSocket stays connected. Docker writes require the current test namespace, application and service-slot labels.

For multiple nodes, set `OLD_NODE_ID`, `NEW_NODE_ID` and `BACKEND_IMAGE`. The image must be digest-pinned, built from this directory's `main.go`, support the `BACKEND` environment variable and be pullable on both nodes.

Alternatively, `node tests/swarm/run-dind.mjs` creates two temporary privileged Docker-in-Docker nodes in a dedicated Swarm. It does not mount outer host directories or join the host's Swarm. Old and new generations run on separate nodes. The runner removes both containers and their anonymous volumes afterwards.

These checks do not replace physical-host failures, network partitions, different kernel environments, public ACME staging, Worker recovery, external-plugin installation or desktop-exit validation.
