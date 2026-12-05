import { registerFieldDeskTools } from "./field-desk.js";
import { MCPServer } from "mcp-use";
import { registerCitiBikeTools, getCitiBikeObservation, readCitiBikeStation } from "./citibike.js";
import { registerDelphiTool } from "./delphi.js";
import { registerCameraTools } from "./cameras.js";

const server = new MCPServer({ name: "nyc-field", title: "Kenny", version: "0.1.0" });
registerCitiBikeTools(server);
registerDelphiTool(server);
registerFieldDeskTools(server);
registerCameraTools(server);

const enableRunner = process.env.FIELD_ENABLE_RUNNER === "1";
const enableArchil = process.env.FIELD_ENABLE_ARCHIL === "1";
const host = process.env.HOST || "127.0.0.1";
if ((enableRunner || enableArchil) && host !== "127.0.0.1") {
  throw new Error("Runner and evidence tools require a loopback-only server.");
}

let getConsentedRunnerObservation;
if (enableRunner) {
  const runner = await import("./runner.js");
  await runner.registerRunnerTools(server);
  const { registerBuyerTools } = await import("./buyer-agent.js");
  registerBuyerTools(server);
  getConsentedRunnerObservation = runner.getConsentedRunnerObservation;
}
if (enableArchil) {
  const { registerArchilTools } = await import("./archil.js");
  await registerArchilTools(server, { getCitiBikeObservation, readCitiBikeStation, getConsentedRunnerObservation });
  if (process.env.FIELD_MONGODB_URI) {
    const { registerEvidenceHistory } = await import("./evidence-history.js");
    await registerEvidenceHistory(server);
    const { registerWatchEvidence } = await import("./watch-evidence.js");
    registerWatchEvidence(server);
  }
}

const port = Number(process.env.PORT || 39765);
await server.listen(port, { host });
