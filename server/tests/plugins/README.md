# Plugin integration checks

[简体中文](README.zh-CN.md)

Run `node tests/plugins/run.mjs` on a dedicated test Swarm manager. The runner builds the bundled echo example and controlled plugin host, creates uniquely named services and volumes, and removes only its own resources. Third-party containers have no Docker socket or host directories; only the trusted plugin host has a read-only Docker socket mount.

Checks cover package import, confirmation and Worker persistence, independent services, Unix RPC lifecycle and actions, permissions after restart, host capabilities, cross-instance rejection, resource ownership, revocation and rollback after an unstartable image. Images are built locally; no example image is published to a public registry.

Run `node tests/plugins/run-installer.mjs` for the complete installation path, including SSH, uploads, image digests, Worker execution, actions, permission changes, stopping, configuration while stopped, failed-upgrade recovery and uninstall. The failed version writes a test file before rejecting configuration; rollback must restore the old data and working action.

The installation runner uses a temporary privileged Docker-in-Docker container with its own daemon, SSH server and registry. It mounts neither the outer host directory nor its Docker socket. SSH uses a temporary key, listens on loopback and restricts commands to this test instance. Containers, anonymous volumes and images are removed on completion.

The fixed Docker image lacks curl, so a narrow fixture implements the installer's Unix HTTP RPC arguments. These checks exercise real SSH and Unix HTTP transport, but not system curl installation, a public image registry, browser iframe isolation or third-party data migrations.
