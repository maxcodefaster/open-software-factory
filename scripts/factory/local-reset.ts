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

  // Release any Substrate Actors owned by this installation before wiping Postgres,
  // so old actors never remain pinned on worker pods and exhaust compute capacity.
  console.log("[local-reset] Cleaning up owned Substrate Actors before uninstall…");
  const actorRows = await run(
    [
      "kubectl",
      "-n",
      namespace,
      "exec",
      `${release}-postgres-0`,
      "--",
      "psql",
      "-U",
      "factory",
      "-d",
      "factory",
      "-tAc",
      "SELECT atespace || '|' || actor_name FROM factory.runtime_attempt WHERE atespace IS NOT NULL AND actor_name IS NOT NULL AND deleted_at IS NULL;",
    ],
    true,
  );
  for (const line of actorRows
    .split("\n")
    .map((row) => row.trim())
    .filter(Boolean)) {
    const [atespace, actorName] = line.split("|");
    if (!atespace || !actorName) continue;
    const controlReq = (method: string, request: Record<string, unknown>) =>
      `${JSON.stringify({
        endpoint: "api.ate-system.svc:443",
        serverName: "api.ate-system.svc",
        caFile: "/run/factory/substrate-control/ca.pem",
        tokenFile: "/run/factory/substrate-control/token",
        method,
        request,
      })}\n`;
    const getProc = Bun.spawn(
      [
        "kubectl",
        "-n",
        namespace,
        "exec",
        "-i",
        `deployment/${release}`,
        "-c",
        "factory",
        "--",
        "/usr/local/bin/factory-substrate-control",
      ],
      {
        env: kenv,
        stdin: new TextEncoder().encode(
          controlReq("GetActor", { actor: { atespace, name: actorName } }),
        ),
        stdout: "pipe",
        stderr: "ignore",
      },
    );
    const metaText = await new Response(getProc.stdout).text();
    if ((await getProc.exited) !== 0) continue;
    try {
      const parsed = JSON.parse(metaText) as {
        metadata?: { uid?: string; version?: string | number };
      };
      const uid = parsed.metadata?.uid;
      const version = parsed.metadata?.version;
      if (!uid || !version) continue;
      const delProc = Bun.spawn(
        [
          "kubectl",
          "-n",
          namespace,
          "exec",
          "-i",
          `deployment/${release}`,
          "-c",
          "factory",
          "--",
          "/usr/local/bin/factory-substrate-control",
        ],
        {
          env: kenv,
          stdin: new TextEncoder().encode(
            controlReq("DeleteActor", {
              actor: { atespace, name: actorName },
              options: { uid, version: String(version) },
            }),
          ),
          stdout: "ignore",
          stderr: "ignore",
        },
      );
      await delProc.exited;
    } catch {
      /* Actor already deleted or unreachable; continue reset. */
    }
  }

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
