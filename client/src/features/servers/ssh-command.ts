import type { Server } from "@/contracts/types";

function quoteArgument(value: string) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

type SshTarget = Pick<Server, "port" | "publicHost" | "sshUser">;

export function sshEndpoint(server: SshTarget) {
  return { port: server.port ?? 22, user: server.sshUser ?? "root", host: server.publicHost };
}

/** 展示与复制共用转义后的参数，避免对含空格或引号的命令作二次拆分。 */
export function sshCommandParts(server: SshTarget) {
  const { host, user, port } = sshEndpoint(server);
  return [
    { kind: "command", text: "ssh" },
    { kind: "option", text: " -p " },
    { kind: "port", text: quoteArgument(String(port)) },
    { kind: "option", text: " -l " },
    { kind: "user", text: quoteArgument(user) },
    { kind: "option", text: " -- " },
    { kind: "host", text: quoteArgument(host) },
  ];
}

export function sshConnectCommand(server: SshTarget) {
  return sshCommandParts(server)
    .map(({ text }) => text)
    .join("");
}
