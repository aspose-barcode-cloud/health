#!/usr/bin/env node
"use strict";

const { JSDOM, ResourceLoader, VirtualConsole } = require("jsdom");
const { URL } = require("url");

// Simple CLI arg parsing
function parseArgs(argv) {
  const out = { url: null, ventureAndLang: null, timeout: null, debug: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") break;
    if (a === "--venture-and-lang") {
      out.ventureAndLang = argv[++i];
      continue;
    }
    if (a.startsWith("--venture-and-lang=")) {
      out.ventureAndLang = a.split("=")[1];
      continue;
    }
    if (a === "--timeout" || a === "-t") {
      out.timeout = Number(argv[++i]);
      continue;
    }
    if (a.startsWith("--timeout=")) {
      out.timeout = Number(a.split("=")[1]);
      continue;
    }
    if (a === "--debug") {
      out.debug = true;
      continue;
    }
    if (!a.startsWith("-") && !out.url) {
      out.url = a;
      continue;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.url) {
  console.error(
    "Usage: collect-urls [--venture-and-lang <venture-lang>] [--timeout <ms>] [--debug] <js-url>",
  );
  process.exit(1);
}

let normalizedInputUrl;
try {
  normalizedInputUrl = new URL(args.url).href;
} catch {
  console.error("Invalid URL:", args.url);
  process.exit(1);
}

const urls = new Set();
const DEBUG =
  args.debug ||
  process.env.DEBUG_COLLECTOR === "1" ||
  process.env.DEBUG === "collector";
const dlog = (...args) => {
  if (DEBUG) console.error("[collector]", ...args);
};

class TrackingResourceLoader extends ResourceLoader {
  fetch(url, options) {
    try {
      const abs = new URL(url).href;
      urls.add(abs);
      dlog(
        "resource fetch:",
        abs,
        options && options.element
          ? `via <${options.element.tagName.toLowerCase()}>`
          : "",
      );
    } catch {
      urls.add(url);
    }
    return super.fetch(url, options);
  }
}

const virtualConsole = new VirtualConsole();
virtualConsole.on("jsdomError", (e) => {
  console.error("[jsdomError]", e && e.stack ? e.stack : e);
});
for (const level of ["error", "warn", "info", "dir", "log"]) {
  virtualConsole.on(level, (...args) => {
    // Route all console from the page to stderr to keep stdout clean
    console.error(`[vc:${level}]`, ...args);
  });
}

const baseDocUrl = (() => {
  const u = new URL(normalizedInputUrl);
  u.pathname = u.pathname.replace(/[^/]*$/, "");
  return u.href;
})();

const dom = new JSDOM('<!doctype html><meta charset="utf-8">', {
  url: baseDocUrl,
  runScripts: "dangerously",
  resources: new TrackingResourceLoader(),
  pretendToBeVisual: true,
  virtualConsole,
  beforeParse(window) {
    // Optional config injection for scripts expecting globals
    const cliMenu = args.ventureAndLang;
    const envMenu = process.env.CONTAINERIZE_MENU_OBJECT;
    if (cliMenu) {
      window.ContainerizeMenuObject = cliMenu;
      dlog("set window.ContainerizeMenuObject (cli) =", cliMenu);
    } else if (envMenu) {
      window.ContainerizeMenuObject = envMenu;
      dlog("set window.ContainerizeMenuObject (env) =", envMenu);
    } else if (typeof window.ContainerizeMenuObject === "undefined") {
      // Default to empty string to trigger the script's hostname fallback
      window.ContainerizeMenuObject = "";
      dlog('set window.ContainerizeMenuObject (default) = ""');
    }
    const add = (u) => {
      try {
        const abs = new URL(u, window.location.href).href;
        urls.add(abs);
        dlog("add url:", abs);
      } catch {}
    };

    // Fetch instrumentation and polyfill
    const origFetch = window.fetch && window.fetch.bind(window);
    if (origFetch) {
      window.fetch = (...args) => {
        const input = args[0];
        const u = typeof input === "string" ? input : input && input.url;
        if (u) {
          dlog("fetch called with:", u);
          add(u);
        }
        return origFetch(...args);
      };
    } else if (typeof globalThis.fetch === "function") {
      window.fetch = (input, init) => {
        const u = typeof input === "string" ? input : input && input.url;
        if (u) {
          dlog("fetch (polyfill) called with:", u);
          add(u);
        }
        let abs;
        try {
          abs = new URL(u, window.location.href).href;
        } catch {
          abs = u;
        }
        return globalThis.fetch(abs, init);
      };
    }

    // XHR instrumentation
    if (window.XMLHttpRequest) {
      const proto = window.XMLHttpRequest.prototype;
      const open = proto.open;
      const send = proto.send;
      proto.open = function (method, url, ...rest) {
        try {
          this.__track_url = new URL(url, window.location.href).href;
          dlog("xhr open:", method, this.__track_url);
        } catch {}
        return open.call(this, method, url, ...rest);
      };
      proto.send = function (body) {
        if (this.__track_url) {
          urls.add(this.__track_url);
          dlog("xhr send ->", this.__track_url);
        }
        return send.call(this, body);
      };
    }

    // Element attribute instrumentation
    const patchSetter = (proto, prop) => {
      const desc = Object.getOwnPropertyDescriptor(proto, prop);
      if (!desc || !desc.set) return;
      Object.defineProperty(proto, prop, {
        configurable: true,
        enumerable: desc.enumerable,
        get: desc.get,
        set(value) {
          try {
            const abs = new URL(value, window.location.href).href;
            urls.add(abs);
            if (
              String(value).toLowerCase() === "null" ||
              /\/null(\?|$)/.test(abs)
            ) {
              const stack = new Error("setter trace").stack;
              console.error(
                "[suspect href/src assignment]",
                prop,
                "value=",
                value,
                "abs=",
                abs,
                "\n",
                stack,
              );
            } else {
              dlog(`element ${prop} set:`, value, "->", abs);
            }
          } catch (e) {
            console.error(
              "[setter error]",
              prop,
              "value=",
              value,
              e && e.message,
            );
          }
          return desc.set.call(this, value);
        },
      });
    };
    if (window.HTMLScriptElement)
      patchSetter(window.HTMLScriptElement.prototype, "src");
    if (window.HTMLImageElement)
      patchSetter(window.HTMLImageElement.prototype, "src");
    if (window.HTMLLinkElement)
      patchSetter(window.HTMLLinkElement.prototype, "href");

    // sendBeacon
    if (window.navigator && typeof window.navigator.sendBeacon === "function") {
      const orig = window.navigator.sendBeacon.bind(window.navigator);
      window.navigator.sendBeacon = (u, data) => {
        add(u);
        return orig(u, data);
      };
    }

    // Global error handlers for better diagnostics
    window.addEventListener("error", (ev) => {
      try {
        const err = ev.error || ev.message || ev;
        console.error("[window.error]", err && err.stack ? err.stack : err);
      } catch {}
    });
    window.addEventListener("unhandledrejection", (ev) => {
      try {
        const reason = ev.reason || ev;
        console.error(
          "[unhandledrejection]",
          reason && reason.stack ? reason.stack : reason,
        );
      } catch {}
    });
  },
});

const { window } = dom;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const s = window.document.createElement("script");
  s.src = normalizedInputUrl;
  const loaded = new Promise((resolve, reject) => {
    s.addEventListener("load", resolve);
    s.addEventListener("error", () =>
      reject(new Error(`Failed to load ${normalizedInputUrl}`)),
    );
  });
  window.document.head.appendChild(s);

  try {
    await loaded;
  } catch (e) {
    console.error(e.message);
    // Exit on exception
    process.exit(2);
  }

  const timeoutMs = Number(args.timeout || process.env.TRACK_TIMEOUT || "5000");
  dlog("waiting for network settle", timeoutMs, "ms");
  await sleep(timeoutMs);

  urls.delete(normalizedInputUrl);
  const lines = Array.from(urls).sort();
  process.stdout.write(lines.join("\n") + (lines.length ? "\n" : ""));
  dom.window.close();
})();
