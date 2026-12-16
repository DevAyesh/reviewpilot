import { spawn } from "node:child_process";
const commands = [
  ["exec", "node", "--import", "tsx", "--watch", "apps/api/src/index.ts"],
  ["exec", "node", "--import", "tsx", "--watch", "apps/worker/src/index.ts"],
  ["--filter", "@reviewpilot/web", "dev"],
];
const children = commands.map((args) =>
  spawn("pnpm", args, { stdio: "inherit" }),
);
function stop(code = 0) {
  for (const child of children) child.kill("SIGTERM");
  process.exitCode = code;
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop());
for (const child of children) child.once("exit", (code) => stop(code ?? 0));
