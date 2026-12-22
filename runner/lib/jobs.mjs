// The runner's queue: one job at a time, in arrival order, persisted so a restart neither loses a
// result nor reruns a job. A job still running when the process died is failed, never retried:
// the run costs the developer's quota.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

export function createJobs({ file, run, onFinished = () => {}, keep = 100, now = () => new Date().toISOString() }) {
  let jobs = [];
  try { jobs = JSON.parse(readFileSync(file, "utf8")); } catch { jobs = []; }
  for (const j of jobs) if (j.status === "running" || j.status === "queued") Object.assign(j, { status: "failed", error: "Interrompu par un redémarrage du runner", endedAt: now() });
  let busy = false;

  const save = () => {
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file + ".tmp", JSON.stringify(jobs));
    renameSync(file + ".tmp", file);
  };
  const queued = () => jobs.filter((j) => j.status === "queued");
  const view = (j) => j && { ...j, request: undefined, position: j.status === "queued" ? queued().indexOf(j) : 0 };

  async function pump() {
    if (busy) return;
    const job = queued()[0];
    if (!job) return;
    busy = true;
    Object.assign(job, { status: "running", startedAt: now() });
    save();
    try {
      job.result = await run(job.request);
      job.status = "done";
    } catch (e) {
      job.status = "failed";
      job.error = String(e?.message || e);
      job.usage = e?.usage || null;
      job.limits = e?.limits || null;
    }
    job.endedAt = now();
    try { onFinished(job); } catch (e) { console.error(`ledger: ${e.message}`); }
    const finished = jobs.filter((j) => j.status === "done" || j.status === "failed");
    if (finished.length > keep) jobs = jobs.filter((j) => !finished.slice(0, finished.length - keep).includes(j));
    save();
    busy = false;
    pump();
  }

  return {
    add(request) {
      const job = { id: `j_${randomUUID()}`, caller: request.caller || null, status: "queued", createdAt: now(), result: null, error: null, request };
      jobs.push(job);
      save();
      setImmediate(pump);
      return view(job);
    },
    get: (id) => view(jobs.find((j) => j.id === id)),
    list: () => jobs.map(view),
  };
}
