import { registerFieldDeskTools } from "./field-desk.js";
import { MCPServer } from "mcp-use";
import { registerCitiBikeTools } from "./citibike.js";
import { registerDelphiTool } from "./delphi.js";
import { inspectStreetCamera, registerCameraTools } from "./cameras.js";
import { createAttendanceHandler, registerAttendanceTool } from "./attendance.js";
import { systemMap, slides, attendanceAssets } from "./web-assets.generated.js";

const server = new MCPServer({ name: "nyc-field", title: "Kenny", version: "0.1.0" });
registerCitiBikeTools(server);
registerDelphiTool(server);
registerFieldDeskTools(server);
registerCameraTools(server);
registerAttendanceTool(server);
const attendance = createAttendanceHandler({ assets: attendanceAssets });

Bun.serve({
  port: Number(Bun.env.PORT || 8080),
  idleTimeout: 90,
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    const attendanceResponse = await attendance(request);
    if (attendanceResponse) return attendanceResponse;
    if (["/", "/slides", "/slides/"].includes(path) && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(request.method === "HEAD" ? null : (path === "/" ? systemMap : slides), {
        headers: { "Content-Type": "text/html; charset=utf-8", "X-Content-Type-Options": "nosniff" },
      });
    }
    if (path === "/health") return Response.json({ service: "nyc-field", status: "ready" });
    if (path === "/vision/flatiron.jpg" && request.method === "GET") {
      try {
        const {image} = await inspectStreetCamera("3486cafa-aab2-418a-baa4-89dcc438e8c9");
        return new Response(image, {headers:{"Content-Type":"image/jpeg","Cache-Control":"public, max-age=20"}});
      } catch {
        return new Response("The Flatiron frame is unavailable. Please retry shortly.", {status:503,headers:{"Retry-After":"15"}});
      }
    }
    if (path === "/mcp") return server.fetch(request);
    return new Response("Not found", { status: 404 });
  },
});
