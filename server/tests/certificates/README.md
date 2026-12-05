# Certificate integration checks

[简体中文](README.zh-CN.md)

Run `node tests/certificates/run.mjs` from `server`. Go, Node.js and Docker Engine are required. The runner creates an isolated bridge network, volumes and two digest-pinned Traefik containers. It does not require Swarm, publish host ports or modify existing containers and certificates.

Two independent Tiny SLB and certificate-plugin processes communicate through real TCP, TLS 1.3 and authenticated relay bindings. A temporary HTTPS ACME server validates matching challenge responses at both entries before issuing test certificates. Keys exist only in temporary volumes, which are removed on completion.

The checks cover adoption of existing ACME-shaped material without changing fingerprints, challenge distribution, issuance, owner conflicts, persisted identity after restart, renewal and rollback when a gateway rejects certificate validation. Renewal is triggered by changing test expiry metadata, not the system clock. Results are JSON; failed assertions return a nonzero exit code.

This does not replace public ACME staging, SSH Worker adoption, removal of an existing resolver or physical network-partition testing. Query parameters are sent through both entries, but the test does not separately assert the responder's received query string. Daemons are independent processes in one runner container; the gateways use separate containers.
