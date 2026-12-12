import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

function vacancy(id, title) {
  return {
    id, title, opportunity_type: "junior", experience_required: false,
    salary_min: "1000.00", salary_max: "2000.00", salary_currency: "USD",
    city: "Almaty", country: "Kazakhstan", work_format: "hybrid",
    employment_type: "full_time", application_deadline: null,
    english_requirement: "intermediate", position_count: 1,
    company: { id: 20, name: "Northstar Systems" },
  };
}

test("browser: public vacancy filtering, pagination, detail/back state, empty, invalid, network and not-found states", async (t) => {
  const executable = await browserPath();
  if (!executable) return t.skip("No Chromium executable is installed; set CHROME_BIN to enable public browsing interactions.");

  const directory = await mkdtemp(path.join(tmpdir(), "internradar-public-browser-"));
  const previewPort = 4179 + Math.floor(Math.random() * 400);
  let browser;
  let previewServer;
  let socket;
  try {
    const { build } = await import("vite");
    await build({
      configFile: path.join(frontendRoot, "vite.config.ts"),
      root: frontendRoot,
      build: { outDir: path.join(directory, "build"), emptyOutDir: true },
    });
    const { preview: startPreview } = await import("vite");
    try {
      previewServer = await startPreview({
        configFile: path.join(frontendRoot, "vite.config.ts"),
        root: frontendRoot,
        build: { outDir: path.join(directory, "build"), emptyOutDir: true },
        preview: { host: "127.0.0.1", port: previewPort, strictPort: true },
      });
    } catch (error) {
      if (error?.code === "EPERM") return t.skip("Sandbox blocks the local preview server; run with local network permission to enable browser interactions.");
      throw error;
    }
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${previewPort}/vacancies/`);
        if (response.ok) { ready = true; break; }
      } catch {}
      await delay(100);
    }
    assert.ok(ready, "Vite preview should serve the public route");

    browser = spawn(executable, [
      "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
      "--remote-debugging-port=0", `--user-data-dir=${path.join(directory, "chrome-profile")}`,
      "about:blank",
    ], { stdio: "ignore" });
    browser.on("error", () => {});
    const activePortFile = path.join(directory, "chrome-profile", "DevToolsActivePort");
    let debugPort;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try { debugPort = Number((await readFile(activePortFile, "utf8")).split("\n")[0]); break; } catch {}
      if (browser.exitCode !== null) break;
      await delay(100);
    }
    if (!debugPort) return t.skip("Chromium could not start in this environment.");
    let targets;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      try { targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); break; } catch { await delay(100); }
    }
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
    const mockApi = `window.__mockFlag = true; window.__favoriteIds = new Set(); window.__documents = [{id:31,filename:"resume.pdf",content_type:"application/pdf",size:100,created_at:"2026-12-13",updated_at:"2026-12-13"},{id:32,filename:"certificate.docx",content_type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",size:200,created_at:"2026-12-13",updated_at:"2026-12-13"}]; window.__applications = []; window.fetch = async (input, options = {}) => { try {
      const url = new URL(typeof input === "string" ? input : input.url, location.href);
      const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers:{"Content-Type":"application/json"}});
      const item = (id, title) => ({id,title,opportunity_type:"junior",experience_required:false,salary_min:"1000.00",salary_max:"2000.00",salary_currency:"USD",city:"Almaty",country:"Kazakhstan",work_format:"hybrid",employment_type:"full_time",application_deadline:null,english_requirement:"intermediate",position_count:1,company:{id:20,name:"Northstar Systems"}});
      const company = {id:20,name:"Northstar Systems",description:"A public company profile.",website:"https://northstar.example",size:"11-50",headquarters_city:"Almaty",headquarters_country:"Kazakhstan",locations:[{city:"Astana",country:"Kazakhstan"}]};
      if (url.pathname === "/api/auth/me/") return json({authenticated:true,user:{id:7,email:"candidate@example.com",role:"candidate"}});
      if (url.pathname === "/api/auth/csrf/") return json({csrfToken:"browser-csrf"});
      if (url.pathname === "/api/candidate/favorites/") {
        if (options.method === "POST") { const body = JSON.parse(options.body); window.__favoriteIds.add(body.vacancy_id); return json({created_at:"2026-12-13T00:00:00Z",vacancy:item(body.vacancy_id,"Platform role " + body.vacancy_id)},201); }
        return json({count:window.__favoriteIds.size,results:[...window.__favoriteIds].map(id=>({created_at:"2026-12-13T00:00:00Z",vacancy:item(id,"Platform role " + id)}))});
      }
      const favoriteMatch = url.pathname.match(/^\\/api\\/candidate\\/favorites\\/(\\d+)\\/$/);
      if (favoriteMatch && options.method === "DELETE") { window.__favoriteIds.delete(Number(favoriteMatch[1])); return new Response(null,{status:204}); }
      if (url.pathname === "/api/candidate/documents/") return json(window.__documents);
      if (url.pathname.startsWith("/api/candidate/applications/")) {
        if (options.method === "POST") {
          const body = JSON.parse(options.body);
          const cv = window.__documents.find(document => document.id === body.cv_document_id);
          const application = {id:window.__applications.length+1,status:"applied",submitted_at:"2026-12-13T00:00:00Z",vacancy:{...item(body.vacancy_id,"Platform role " + body.vacancy_id),company:{id:20,name:"Northstar Systems"}},cv_document:{id:cv.id,filename:cv.filename,content_type:cv.content_type,size:cv.size},portfolio_links:body.portfolio_links,supporting_documents:window.__documents.filter(document=>body.supporting_document_ids.includes(document.id)),status_history:[{previous_status:"",new_status:"applied",created_at:"2026-12-13T00:00:00Z"}]};
          window.__applications.push(application); return json(application,201);
        }
        const applicationDetail = url.pathname.match(/^\\/api\\/candidate\\/applications\\/(\\d+)\\/$/);
        if (applicationDetail) return window.__applications.find(application=>application.id===Number(applicationDetail[1])) ? json(window.__applications.find(application=>application.id===Number(applicationDetail[1]))) : json({detail:"Not found."},404);
        const page = Number(url.searchParams.get("page") || 1);
        const result = window.__applications[0];
        const results = page === 1 ? window.__applications : result ? [{...result,id:22,vacancy:{...result.vacancy,id:22,title:"Earlier platform role"}}] : [];
        return json({count:21,page,page_size:20,next:page === 1 ? 2 : null,previous:page === 2 ? 1 : null,results});
      }
      if (url.pathname === "/api/vacancies/") {
        const q = url.searchParams.get("q") || "";
        if (q.length > 100) return json({q:["Ensure this value has no more than 100 characters."]},400);
        if (q === "empty") return json({count:0,page:1,page_size:20,next:null,previous:null,results:[]});
        if (q === "network") return json({detail:"Temporary failure."},503);
        const page = Number(url.searchParams.get("page") || 1);
        return json({count:21,page,page_size:20,next:page === 1 ? 2 : null,previous:page === 2 ? 1 : null,results:[page === 2 ? item(2,"Platform role 2") : item(1,"Platform role 1")]});
      }
      const vacancyMatch = url.pathname.match(/^\\/api\\/vacancies\\/(\\d+)\\/$/);
      if (vacancyMatch) {
        const id = Number(vacancyMatch[1]);
        if (id === 999) return json({detail:"Not found."},404);
        return json({...item(id,"Platform role " + id),company_id:20,description:"Build useful public software.",required_skills:["Python","Django"],company});
      }
      if (url.pathname === "/api/companies/20/") return json(company);
      return json({detail:"Unexpected API route."},500);
    } catch (error) { window.__fetchError = String(error); throw error; } };`;
    await command("Page.addScriptToEvaluateOnNewDocument", { source: mockApi });
    await command("Page.navigate", { url: `http://127.0.0.1:${previewPort}/vacancies/?page=1` });
    async function evaluate(expression) {
      const reply = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (reply.result.exceptionDetails) throw new Error(reply.result.exceptionDetails.text);
      return reply.result.result.value;
    }
    async function waitFor(expression) {
      for (let attempt = 0; attempt < 80; attempt += 1) {
        const value = await evaluate(expression);
        if (value) return value;
        await delay(100);
      }
      const diagnostic = await evaluate("JSON.stringify({url:location.href,body:document.body.innerText,errors:[...document.querySelectorAll('[role=alert]')].map(x=>x.textContent),mock:window.fetch.toString().slice(0,100),mockFlag:window.__mockFlag,fetchError:window.__fetchError})");
      throw new Error(`Timed out waiting for browser condition: ${expression}; page=${diagnostic}`);
    }
    await waitFor("document.querySelector('#public-vacancies-title') && document.querySelector('.public-vacancy-card')");
    await waitFor("document.querySelector('.public-favorite-button')?.textContent.includes('Save vacancy')");
    await evaluate("document.querySelector('.public-favorite-button').click()");
    await waitFor("document.querySelector('.public-favorite-button')?.textContent.includes('Saved')");
    await evaluate(`(() => {
      const input = document.querySelector('#public-q');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'platform'); input.dispatchEvent(new Event('input', {bubbles:true}));
      document.querySelector('.public-filters').requestSubmit();
    })()`);
    await waitFor("location.search.includes('q=platform') && document.querySelector('.public-result-count')?.textContent.includes('21')");
    await evaluate("document.querySelector('.public-pagination button:last-child').click()");
    await waitFor("location.search.includes('page=2') && document.querySelector('.public-vacancy-card a')?.textContent === 'Platform role 2'");
    await evaluate("document.querySelector('.public-vacancy-card a').click()");
    await waitFor("location.pathname === '/vacancies/2/' && document.querySelector('#vacancy-detail-title')?.textContent === 'Platform role 2'");
    await waitFor("document.querySelector('.public-detail .public-favorite-button')?.textContent.includes('Save vacancy')");
    await evaluate("document.querySelector('.public-detail .public-favorite-button').click()");
    await waitFor("document.querySelector('.public-detail .public-favorite-button')?.textContent.includes('Saved')");
    await waitFor("document.querySelector('#application-cv option[value=\"31\"]')");
    await evaluate(`(() => {
      const cv = document.querySelector('#application-cv'); cv.value = '31'; cv.dispatchEvent(new Event('change', {bubbles:true}));
      const link = document.querySelector('#application-portfolios');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(link, 'https://portfolio.example'); link.dispatchEvent(new Event('input', {bubbles:true}));
      document.querySelector('.application-supporting-documents input').click();
      document.querySelector('.application-form form').requestSubmit();
    })()`);
    await waitFor("document.querySelector('.application-form [role=status]')?.textContent.includes('Application submitted')");
    await evaluate("history.pushState({}, '', '/applications/'); window.dispatchEvent(new PopStateEvent('popstate'))");
    await waitFor("document.querySelector('#candidate-applications-title') && document.querySelector('.public-vacancy-card')?.textContent.includes('Status: applied')");
    await evaluate("document.querySelector('.public-pagination button:last-child').click()");
    await waitFor("document.querySelector('.public-pagination span')?.textContent.includes('2') && document.querySelector('.public-vacancy-card')?.textContent.includes('Earlier platform role')");
    await evaluate("document.querySelector('.public-pagination button:first-child').click()");
    await waitFor("document.querySelector('.public-pagination span')?.textContent.includes('1') && document.querySelector('.public-vacancy-card')?.textContent.includes('Platform role 2')");
    await evaluate("history.pushState({}, '', '/applications/1/'); window.dispatchEvent(new PopStateEvent('popstate'))");
    await waitFor("document.querySelector('#candidate-application-detail-title')?.textContent === 'Platform role 2' && document.querySelector('.application-status-history li')?.textContent.includes('applied')");
    await evaluate("history.pushState({}, '', '/vacancies/2/?q=platform&page=2'); window.dispatchEvent(new PopStateEvent('popstate'))");
    await waitFor("document.querySelector('#vacancy-detail-title')?.textContent === 'Platform role 2'");
    assert.match(await evaluate("document.body.innerText"), /About the role/);
    await evaluate("document.querySelector('.public-detail .public-back').click()");
    await waitFor("location.pathname === '/vacancies/' && location.search.includes('q=platform') && location.search.includes('page=2') && document.querySelector('#public-q')?.value === 'platform' && document.querySelector('.public-vacancy-card .public-favorite-button')?.textContent.includes('Saved')");

    await evaluate("document.querySelector('.public-vacancy-card a').click()");
    await waitFor("location.pathname === '/vacancies/2/'");
    await evaluate("document.querySelector('.public-company-card button').click()");
    await waitFor("location.pathname === '/companies/20/' && document.querySelector('#public-company-title')?.textContent === 'Northstar Systems'");
    await evaluate("document.querySelector('.public-detail .public-back').click()");
    await waitFor("location.pathname === '/vacancies/2/' && document.querySelector('#vacancy-detail-title')");
    await evaluate("document.querySelector('.public-detail .public-back').click()");
    await waitFor("location.pathname === '/vacancies/' && document.querySelector('#public-q')");

    await evaluate(`(() => {
      const input = document.querySelector('#public-q');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'x'.repeat(101)); input.dispatchEvent(new Event('input', {bubbles:true}));
      document.querySelector('.public-filters').requestSubmit();
    })()`);
    await waitFor("document.querySelector('#error-q')?.textContent && document.querySelector('#public-q')?.getAttribute('aria-invalid') === 'true'");

    await evaluate("document.querySelector('.public-filter-actions button:last-child').click()");
    await waitFor("location.search.includes('page=1') && document.querySelector('.public-vacancy-card')");
    await evaluate(`(() => {
      const input = document.querySelector('#public-q');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'empty'); input.dispatchEvent(new Event('input', {bubbles:true}));
      document.querySelector('.public-filters').requestSubmit();
    })()`);
    await waitFor("document.querySelector('.public-empty')?.textContent.includes('No vacancies match')");
    await evaluate(`(() => {
      const input = document.querySelector('#public-q');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'network'); input.dispatchEvent(new Event('input', {bubbles:true}));
      document.querySelector('.public-filters').requestSubmit();
    })()`);
    await waitFor("document.querySelector('[role=alert]')?.textContent.includes('could not load') && !document.querySelector('.public-vacancy-card')");
    await evaluate("history.pushState({}, '', '/vacancies/999/'); window.dispatchEvent(new PopStateEvent('popstate'))");
    await waitFor("document.querySelector('#vacancy-detail-title')?.textContent === 'Vacancy not found'");
  } finally {
    socket?.close();
    browser?.kill("SIGKILL");
    previewServer?.httpServer.close();
    await rm(directory, { recursive: true, force: true });
  }
});
