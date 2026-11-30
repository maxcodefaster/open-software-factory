import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const kubeconfig = process.env["KUBECONFIG"] ?? resolve(".factory/local-cluster.kubeconfig");
const namespace = process.env["FACTORY_LOCAL_NAMESPACE"] ?? "factory-local";
const release = process.env["FACTORY_LOCAL_DEPLOYMENT"] ?? "factory";
const baseURL = process.env["FACTORY_LOCAL_URL"] ?? "https://factory.local";
const kenv = { ...process.env, KUBECONFIG: kubeconfig };

async function run(command: string[], allowFailure = false) {
  const proc = Bun.spawn(command, {
    env: kenv,
    stdin: "inherit",
    stdout: "pipe",
    stderr: "inherit",
  });
  const stdout = await new Response(proc.stdout).text();
  const code = await proc.exited;
  if (code !== 0 && !allowFailure) {
    throw new Error(`Command failed (${code}): ${command.join(" ")}`);
  }
  return stdout.trim();
}

async function runStreaming(command: string[]) {
  const proc = Bun.spawn(command, {
    env: kenv,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await proc.exited;
  if (code !== 0) {
    throw new Error(`Command failed (${code}): ${command.join(" ")}`);
  }
}

const startedAt = Date.now();
const workDir = await mkdtemp(join(tmpdir(), "factory-local-reset-"));
try {
  console.log(`[local-reset] Saving Helm values for ${namespace}/${release}…`);
  const values = await run(["helm", "-n", namespace, "get", "values", release, "-o", "yaml"]);
  const valuesFile = join(workDir, "values.yaml");
  await writeFile(valuesFile, values);

  console.log("[local-reset] Uninstalling release and clearing stateful application PVCs…");
  await run(
    [
      "kubectl",
      "-n",
      namespace,
      "delete",
      "job",
      "-l",
      `app.kubernetes.io/instance=${release}`,
      "--ignore-not-found",
    ],
    true,
  );
  await runStreaming(["helm", "uninstall", release, "-n", namespace, "--wait"]);
  await run(
    [
      "kubectl",
      "-n",
      namespace,
      "delete",
      "pvc",
      `data-${release}-postgres-0`,
      `data-${release}-zero-0`,
      `data-${release}-forgejo-0`,
      `config-${release}-forgejo-0`,
      `data-${release}-openbao-0`,
      `${release}-objects`,
      `${release}-state`,
      "--ignore-not-found",
      "--wait=true",
      "--timeout=90s",
    ],
    true,
  );
  await run(
    [
      "kubectl",
      "-n",
      namespace,
      "delete",
      "secret",
      `${release}-backup-openbao`,
      "--ignore-not-found",
    ],
    true,
  );

  console.log(
    "[local-reset] Installing fresh Greenfield release (preserving voice cache & TLS/Substrate secrets)…",
  );
  await runStreaming([
    "helm",
    "install",
    release,
    "deploy/helm/factory",
    "-n",
    namespace,
    "-f",
    valuesFile,
    "--wait",
    "--timeout",
    "5m",
  ]);
  await runStreaming(["helm", "test", release, "-n", namespace]);
  console.log(
    `[local-reset] Fresh Greenfield install ready in ${((Date.now() - startedAt) / 1000).toFixed(1)}s — ${baseURL}`,
  );
} finally {
  await rm(workDir, { recursive: true, force: true });
}
