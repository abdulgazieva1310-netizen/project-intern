import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";

const frontendRoot = path.dirname(fileURLToPath(import.meta.url));
const browserCandidates = [
  process.env.CHROME_BIN,
  "/home/user/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome",
  "/home/user/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].filter(Boolean);

async function browserPath() {
  for (const candidate of browserCandidates) {
    try { await readFile(candidate); return candidate; } catch {}
  }
  return null;
}

test("browser: candidate profile save success and failure preserve rendered form edits", async (t) => {
  const executable = await browserPath();
  if (!executable) return t.skip("No Chromium executable is installed; set CHROME_BIN to enable browser interaction tests.");

  const directory = await mkdtemp(path.join(tmpdir(), "internradar-profile-browser-"));
  let browser;
  let socket;
  try {
    const { build } = await import("vite");
    await build({
      configFile: path.join(frontendRoot, "vite.config.ts"),
      root: frontendRoot,
      build: { outDir: path.join(directory, "build"), emptyOutDir: true },
    });
    const buildDir = path.join(directory, "build");
    const html = await readFile(path.join(buildDir, "index.html"), "utf8");
    const jsMatch = html.match(/<script[^>]+src="([^"]+\.js)"[^>]*><\/script>/);
    assert.ok(jsMatch, "production HTML should reference the application bundle");
    const jsFile = path.join(buildDir, jsMatch[1].replace(/^\//, ""));
    const script = await readFile(jsFile, "utf8");
    const cssFiles = (html.match(/href="([^"]+\.css)"/g) || []).map((match) => match.match(/href="([^"]+)"/)[1]);
    const css = await Promise.all(cssFiles.map((href) => readFile(path.join(buildDir, href.replace(/^\//, "")), "utf8")));
    const harness = `<!doctype html><html><head><meta charset="utf-8"><style>${css.join("\n")}</style></head><body><div id="root"></div><script>
      window.__profile = {first_name:"",last_name:"",headline:"Original",biography:"",city:"",country:"",skills:[],education:[],experience:[],links:[],visible_to_employers:false,employer_visible_sections:[]};
      window.__failProfileSave = false;
      window.fetch = async (url, options = {}) => {
        if (url === "/api/auth/me/") return new Response(JSON.stringify({authenticated:true,user:{id:1,email:"candidate@example.test",role:"candidate"}}), {headers:{"Content-Type":"application/json"}});
        if (url === "/api/auth/csrf/") return new Response(JSON.stringify({csrfToken:"browser-test-token"}), {headers:{"Content-Type":"application/json"}});
        if (url === "/api/candidate/profile/" && options.method === "PATCH") {
          if (window.__failProfileSave) return new Response(JSON.stringify({headline:["Rejected for browser test."]}), {status:400,headers:{"Content-Type":"application/json"}});
          Object.assign(window.__profile, JSON.parse(options.body));
        }
        return new Response(JSON.stringify(window.__profile), {headers:{"Content-Type":"application/json"}});
      };
    </script><script type="module">${script}</script></body></html>`;
    const testHtml = path.join(directory, "profile-form.html");
    await writeFile(testHtml, harness);

    browser = spawn(executable, [
      "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
      "--allow-file-access-from-files", "--remote-debugging-port=0",
      `--user-data-dir=${path.join(directory, "chrome-profile")}`, "about:blank",
    ], { stdio: "ignore" });
    browser.on("error", () => {});
    const activePortFile = path.join(directory, "chrome-profile", "DevToolsActivePort");
    let port;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try { port = Number((await readFile(activePortFile, "utf8")).split("\n")[0]); break; } catch {}
      if (browser.exitCode !== null) break;
      await delay(100);
    }
    if (!port) return t.skip("Chromium could not start in this environment; run the browser test with browser execution permission.");
    let targets;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); break; } catch { await delay(100); }
    }
    assert.ok(targets?.[0]?.webSocketDebuggerUrl, "Chromium should expose a DevTools page target");
    socket = new WebSocket(targets[0].webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
    let nextId = 0;
    const pending = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      const waiting = pending.get(message.id);
      if (waiting) { pending.delete(message.id); waiting.resolve(message); }
    });
    const command = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    await command("Page.enable");
    await command("Runtime.enable");
    await command("Page.navigate", { url: pathToFileURL(testHtml).href });
    async function evaluate(expression) {
      const reply = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (reply.result.exceptionDetails) throw new Error(reply.result.exceptionDetails.text);
      return reply.result.result.value;
    }
    async function waitFor(expression) {
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const value = await evaluate(expression);
        if (value) return value;
        await delay(100);
      }
      throw new Error(`Timed out waiting for browser condition: ${expression}`);
    }
    await waitFor("document.querySelector('#headline') && document.querySelector('#headline').value === 'Original'");

    const submitHeadline = async (value, fail) => evaluate(`(async () => {
      window.__failProfileSave = ${fail};
      const input = document.querySelector('#headline');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', {bubbles:true}));
      await new Promise(resolve => setTimeout(resolve, 30));
      document.querySelector('button[type="submit"]').click();
      await new Promise(resolve => setTimeout(resolve, 100));
      return {value:document.querySelector('#headline').value, success:document.querySelector('[role="status"]')?.textContent || '', error:document.querySelector('[role="alert"]')?.textContent || '', saved:window.__profile.headline};
    })()`);

    const success = await submitHeadline("Saved from browser", false);
    assert.equal(success.success, "Profile saved.");
    assert.equal(success.saved, "Saved from browser");
    const failure = await submitHeadline("Keep this unsaved edit", true);
    assert.match(failure.error, /headline: Rejected for browser test\./);
    assert.equal(failure.value, "Keep this unsaved edit");
    assert.equal(failure.saved, "Saved from browser");
  } finally {
    socket?.close();
    browser?.kill("SIGKILL");
    await rm(directory, { recursive: true, force: true });
  }
});
