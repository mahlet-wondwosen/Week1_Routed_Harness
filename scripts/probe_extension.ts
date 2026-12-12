// Probe: after the first LLM call, request MODEL_TO. Logs requested vs sent vs provider-reported model per call.
import { appendFileSync } from "node:fs";
export default function (pi: any) {
  const variant = process.env.PROBE_VARIANT ?? "setmodel"; const to = process.env.PROBE_TO!; const log = process.env.PROBE_LOG!;
  let calls = 0, wantSwitch = false;
  const w = (o: any) => appendFileSync(log, JSON.stringify({ variant, t: Date.now(), ...o }) + "\n");
  pi.on("message_end", async (ev: any, ctx: any) => {
    const m = ev?.message; if (m?.role !== "assistant") return;
    calls++; w({ call: calls, event: "assistant_message", reportedByProvider: `${m.provider ?? "?"}/${m.model ?? "?"}` });
    if (calls === 1) {
      wantSwitch = true;
      if (variant === "setmodel") { const [p, ...r] = to.split("/"); const mm = ctx.modelRegistry.find(p, r.join("/")); w({ call: calls, event: "setModel", found: !!mm, ok: mm ? await pi.setModel(mm) : false }); }
    }
  });
  pi.on("before_provider_request", (ev: any) => {
    w({ call: calls + 1, event: "request", sent: ev?.payload?.model });
    if (variant === "payload" && wantSwitch) { w({ call: calls + 1, event: "rewrite", to: to.split("/").slice(1).join("/") }); return { ...ev.payload, model: to.split("/").slice(1).join("/") }; }
  });
}
