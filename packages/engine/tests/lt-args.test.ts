import { describe, expect, it } from "vitest";
import { languageToolArgs } from "../src/rules/languagetool.js";

describe("LanguageTool JVM arguments", () => {
  const args = languageToolArgs("/lt/server.jar", "/data/lt.properties", 8731);

  it("disables Nagle so keep-alive replies do not stall on delayed ACKs", () => {
    const flag = args.indexOf("-Dsun.net.httpserver.nodelay=true");
    expect(flag).toBeGreaterThanOrEqual(0);
    // JVM flags only count before the main class.
    expect(flag).toBeLessThan(args.indexOf("org.languagetool.server.HTTPServer"));
  });

  it("passes the heap cap, config and port", () => {
    expect(args).toContain("-Xmx1024m");
    expect(args.slice(-4)).toEqual(["--config", "/data/lt.properties", "--port", "8731"]);
  });
});
