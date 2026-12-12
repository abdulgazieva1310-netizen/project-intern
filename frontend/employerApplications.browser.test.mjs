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

test("browser: company reviewer filters applicants and downloads the attached CV through the API", async (t) => {
  const executable = await browserPath();
  if (!executable) return t.skip("No Chromium executable is installed; set CHROME_BIN to enable reviewer browser checks.");
  const directory = await mkdtemp(path.join(tmpdir(), "internradar-employer-review-"));
  let browser;
  let socket;
  try {
    const { build } = await import("vite");
    await build({ configFile: path.join(frontendRoot, "vite.config.ts"), root: frontendRoot, build: { outDir: path.join(directory, "build"), emptyOutDir: true } });
    const buildDir = path.join(directory, "build");
    const html = await readFile(path.join(buildDir, "index.html"), "utf8");
    const scriptPath = html.match(/<script[^>]+src="([^"]+\.js)"/)[1];
    const script = await readFile(path.join(buildDir, scriptPath.replace(/^\//, "")), "utf8");
    const cssPaths = [...html.matchAll(/href="([^"]+\.css)"/g)].map((match) => match[1]);
    const css = await Promise.all(cssPaths.map((href) => readFile(path.join(buildDir, href.replace(/^\//, "")), "utf8")));
    const testHtml = path.join(directory, "employer-review.html");
    const harness = `<!doctype html><html><head><meta charset="utf-8"><style>${css.join("\n")}</style></head><body><div id="root"></div><script>${`window.__reviewCalls=[]; window.__downloadClicks=0; const nativeClick=HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click=function(){if(this.download){window.__downloadClicks++;return;}nativeClick.call(this);}; window.fetch=async(url,options={})=>{const path=new URL(typeof url==="string"?url:url.url,location.href); const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}}); if(path.pathname==="/api/auth/me/")return json({authenticated:true,user:{id:4,email:"reviewer@example.test",role:"employer"}}); if(path.pathname==="/api/employer/companies/")return json([{id:5,name:"Northstar Systems",description:"",website:"",size:"",headquarters_city:"",headquarters_country:"",locations:[],membership_role:"recruiter",can_manage:false,verification_status:"verified",approval_status:"approved"}]); if(path.pathname==="/api/employer/companies/5/vacancies/")return json([]); if(path.pathname==="/api/employer/companies/5/applications/"){window.__reviewCalls.push(path.search);return json({count:1,page:1,page_size:20,next:null,previous:null,results:[{id:88,status:path.searchParams.get("status")||"applied",submitted_at:"2026-12-13T00:00:00Z",vacancy:{id:12,title:"Junior Engineer",opportunity_type:"junior",city:"Almaty",country:"Kazakhstan"},candidate_profile:{skills:["Python"]},cv_document:{id:21,filename:"resume.pdf",content_type:"application/pdf",size:512},portfolio_links:[],supporting_documents:[]}]});} if(path.pathname==="/api/employer/companies/5/applications/88/cv/"){window.__cvRequested=true;return new Response("private CV bytes",{headers:{"Content-Type":"application/pdf"}});} return json({detail:"Unexpected API route."},500);};`}</script><script type="module">${script}</script></body></html>`;
    await writeFile(testHtml, harness);
    browser = spawn(executable, ["--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--allow-file-access-from-files", "--remote-debugging-port=0", `--user-data-dir=${path.join(directory, "chrome-profile")}`, "about:blank"], { stdio: "ignore" });
    browser.on("error", () => {});
    const activePortFile = path.join(directory, "chrome-profile", "DevToolsActivePort");
    let debugPort;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try { debugPort = Number((await readFile(activePortFile, "utf8")).split("\n")[0]); break; } catch {}
      if (browser.exitCode !== null) break;
      await delay(100);
    }
    if (!debugPort) return t.skip("Chromium could not start in this environment.");
    const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    assert.ok(targets?.[0]?.webSocketDebuggerUrl);
    socket = new WebSocket(targets[0].webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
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
    const mock = `window.__reviewCalls=[]; window.__downloadClicks=0; const nativeClick=HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click=function(){if(this.download){window.__downloadClicks++;return;}nativeClick.call(this);}; window.fetch=async(url,options={})=>{const path=new URL(typeof url==="string"?url:url.url,location.href); const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}}); if(path.pathname==="/api/auth/me/")return json({authenticated:true,user:{id:4,email:"reviewer@example.test",role:"employer"}}); if(path.pathname==="/api/employer/companies/")return json([{id:5,name:"Northstar Systems",description:"",website:"",size:"",headquarters_city:"",headquarters_country:"",locations:[],membership_role:"recruiter",can_manage:false,verification_status:"verified",approval_status:"approved"}]); if(path.pathname==="/api/employer/companies/5/vacancies/")return json([]); if(path.pathname==="/api/employer/companies/5/applications/"){window.__reviewCalls.push(path.search);return json({count:1,page:1,page_size:20,next:null,previous:null,results:[{id:88,status:path.searchParams.get("status")||"applied",submitted_at:"2026-12-13T00:00:00Z",vacancy:{id:12,title:"Junior Engineer",opportunity_type:"junior",city:"Almaty",country:"Kazakhstan"},candidate_profile:{skills:["Python"]},cv_document:{id:21,filename:"resume.pdf",content_type:"application/pdf",size:512},portfolio_links:[],supporting_documents:[]}]});} if(path.pathname==="/api/employer/companies/5/applications/88/cv/"){window.__cvRequested=true;return new Response("private CV bytes",{headers:{"Content-Type":"application/pdf"}});} return json({detail:"Unexpected API route."},500);};`;
    await command("Page.addScriptToEvaluateOnNewDocument", { source: mock });
    await command("Page.navigate", { url: pathToFileURL(testHtml).href });
    async function evaluate(expression) {
      const reply = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (reply.error) throw new Error(reply.error.message);
      if (!reply.result?.result) throw new Error(JSON.stringify(reply));
      if (reply.result.exceptionDetails) throw new Error(reply.result.exceptionDetails.text);
      return reply.result.result.value;
    }
    async function waitFor(expression) {
      let lastError = "";
      for (let attempt = 0; attempt < 80; attempt += 1) {
        try { if (await evaluate(expression)) return; } catch (error) { lastError = String(error); }
        await delay(100);
      }
      throw new Error(`Timed out waiting for ${expression}; ${lastError}; ${await evaluate("document.body.innerText")}`);
    }
    await waitFor("Boolean(document.querySelector('#employer-applications-title') && document.querySelector('.employer-application-card'))");
    assert.match(await evaluate("document.querySelector('.employer-application-card').innerText"), /Python/);
    await evaluate("document.querySelector('#employer-application-status').value='interview'; document.querySelector('#employer-application-status').dispatchEvent(new Event('change',{bubbles:true}))");
    await waitFor("window.__reviewCalls.some(query=>query.includes('status=interview')) && document.querySelector('.employer-application-card')?.textContent.includes('interview')");
    await evaluate("document.querySelector('.employer-application-card button').click()");
    await waitFor("window.__cvRequested && window.__downloadClicks === 1");
  } finally {
    socket?.close();
    browser?.kill("SIGKILL");
    await rm(directory, { recursive: true, force: true });
  }
});
