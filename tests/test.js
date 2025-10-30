#!/usr/bin/env node
"use strict";

const http = require("http");
const { spawn } = require("child_process");
const assert = require("assert");

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const { url, method } = req;
      if (method !== "GET") {
        res.statusCode = 405;
        res.end("Method Not Allowed");
        return;
      }
      if (url === "/script1.js") {
        res.setHeader("content-type", "application/javascript");
        res.end(
          'var l=document.createElement("link");l.rel="stylesheet";l.href="bar.css";document.head.appendChild(l);\n' +
            'fetch("/ok");\n',
        );
        return;
      }
      if (url === "/script2.js") {
        res.setHeader("content-type", "application/javascript");
        res.end(
          'var l=document.createElement("link");l.rel="stylesheet";l.href="/ok-"+window.ContainerizeMenuObject+".css";document.head.appendChild(l);\n',
        );
        return;
      }
      if (url === "/ok" || url.startsWith("/ok-")) {
        res.setHeader("content-type", "text/plain");
        res.end("OK");
        return;
      }
      if (url === "/bar.css") {
        res.setHeader("content-type", "text/css");
        res.end("body{}");
        return;
      }
      res.statusCode = 404;
      res.end("not found");
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({ server, port: address.port });
    });
  });
}

function runCollector(args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["bin/collect-urls.js", ...args], {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("close", (code) => {
      if (code !== 0 && !stdout)
        return reject(new Error("collector failed: " + stderr));
      resolve({ code, stdout, stderr });
    });
  });
}

(async () => {
  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  try {
    // Test 1: basic collection (fetch + link)
    const res1 = await runCollector(["--timeout", "500", `${base}/script1.js`]);
    const urls1 = res1.stdout.trim().split(/\r?\n/).filter(Boolean);
    assert(urls1.includes(`${base}/ok`), "should include /ok fetch");
    assert(urls1.includes(`${base}/bar.css`), "should include bar.css");

    // Test 2: venture-and-lang injection
    const res2 = await runCollector([
      "--timeout",
      "500",
      "--venture-and-lang",
      "foo-en",
      `${base}/script2.js`,
    ]);
    const urls2 = res2.stdout.trim().split(/\r?\n/).filter(Boolean);
    assert(
      urls2.includes(`${base}/ok-foo-en.css`),
      "should include ok-foo-en.css",
    );

    console.log("All tests passed");
    process.exit(0);
  } catch (e) {
    console.error("Test failure:", e && e.message ? e.message : e);
    process.exit(1);
  } finally {
    server.close();
  }
})();
