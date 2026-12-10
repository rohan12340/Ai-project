// Background worker Lambda: runs AI agent jobs asynchronously (invoked with InvocationType=Event).
import { loadConfig } from "./_config.js";
import { executeRun } from "./_agents.js";
import { executeWorkflow } from "./_workflowEngine.js";

export async function handler(event) {
  await loadConfig();
  if (event?.kind === "agent-run" && typeof event.u === "string" && typeof event.runSk === "string" && event.runSk.startsWith("RUN#")) {
    await executeRun(event.u, event.runSk);
    return { ok: true };
  }
  if (event?.kind === "workflow-run" && typeof event.u === "string" && typeof event.execSk === "string" && event.execSk.startsWith("WFX#")) {
    await executeWorkflow(event.u, event.execSk);
    return { ok: true };
  }
  console.warn("[worker] ignored event", JSON.stringify(event).slice(0, 200));
  return { ok: false };
}
