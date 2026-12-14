import { sleep } from 'k6';
import { get, send, signIn, signOut } from './api.js';
import { thinkSeconds } from './config.js';

const CANDIDATES = Number(__ENV.SEED_CANDIDATES || 2000);
const EMPLOYERS = Number(__ENV.SEED_COMPANIES || 200);
const SKILLS = ['Python', 'Django', 'SQL', 'JavaScript', 'React', 'Go', 'Java', 'Docker', 'Figma'];
const CITIES = ['Almaty', 'Astana', 'Shymkent', 'Bishkek', 'Tashkent'];
const FORMATS = ['remote', 'hybrid', 'on_site'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const think = () => sleep(thinkSeconds());

function vacancyIds(res) {
  try { return res.json('results').map((v) => v.id); } catch (e) { return []; }
}

function randomSearch() {
  const params = [`page_size=20`];
  if (Math.random() < 0.6) params.push(`skills=${pick(SKILLS)}`);
  if (Math.random() < 0.5) params.push(`city=${pick(CITIES)}`);
  if (Math.random() < 0.4) params.push(`work_format=${pick(FORMATS)}`);
  if (Math.random() < 0.3) params.push('experience_required=false');
  if (Math.random() < 0.3) params.push('salary_min=200000&salary_currency=KZT');
  if (Math.random() < 0.2) params.push(`q=${pick(['intern', 'junior', 'developer', 'analyst'])}`);
  return `/api/vacancies/?${params.join('&')}`;
}

// 60%: reads the feed, opens a few vacancies and a company page.
export function browse() {
  get('/api/auth/me/', 'auth me');
  let ids = vacancyIds(get('/api/vacancies/?page=1', 'vacancies list'));
  think();
  for (let i = 0; i < 3 && ids.length; i += 1) {
    const detail = get(`/api/vacancies/${pick(ids)}/`, 'vacancy detail');
    think();
    if (i === 1 && detail.status === 200) {
      get(`/api/companies/${detail.json('company.id')}/`, 'company detail');
      think();
    }
  }
  ids = vacancyIds(get(`/api/vacancies/?page=${2 + Math.floor(Math.random() * 5)}`, 'vacancies list'));
  think();
  if (ids.length) get(`/api/vacancies/${pick(ids)}/`, 'vacancy detail');
}

// 10%: filters a lot, paginates, saves nothing.
export function search() {
  for (let i = 0; i < 8; i += 1) {
    const ids = vacancyIds(get(randomSearch(), 'vacancies search'));
    sleep(thinkSeconds() / 2);
    if (ids.length && i % 3 === 0) {
      get(`/api/vacancies/${pick(ids)}/`, 'vacancy detail');
      sleep(thinkSeconds() / 2);
    }
  }
}

// 25%: a candidate signs in, applies, edits the profile, saves a search, checks the tracker.
export function apply() {
  const token = signIn(`candidate${Math.floor(Math.random() * CANDIDATES)}@load.internradar.test`);
  if (!token) return;
  const docs = get('/api/candidate/documents/', 'candidate documents');
  const cvId = docs.status === 200 && docs.json().length ? docs.json()[0].id : null;
  think();
  const ids = vacancyIds(get(randomSearch(), 'vacancies search'));
  think();
  if (ids.length && cvId) {
    const vacancyId = pick(ids);
    get(`/api/vacancies/${vacancyId}/`, 'vacancy detail');
    think();
    // "Check my fit": AI skills match (OpenAI, or the fake provider in chaos drills).
    // Skipped unless MATCH=1, so ordinary load runs never call a metered API.
    if (__ENV.MATCH === '1') {
      send('POST', `/api/candidate/vacancies/${vacancyId}/match/`, {}, token, 'skills match');
      think();
    }
    // 409 = already applied earlier in the run; that is a valid answer, not an error.
    send('POST', '/api/candidate/applications/', { vacancy_id: vacancyId, cv_document_id: cvId },
      token, 'application create', [201, 409]);
    think();
  }
  send('PATCH', '/api/candidate/profile/', { city: pick(CITIES), skills: [pick(SKILLS), pick(SKILLS)] },
    token, 'profile update');
  think();
  if (Math.random() < 0.3) {
    send('POST', '/api/candidate/saved-searches/',
      { name: `k6 ${Date.now()}`, criteria: { skills: [pick(SKILLS)], work_format: pick(FORMATS) } },
      token, 'saved search create');
  }
  get('/api/candidate/applications/', 'applications list');
  think();
  get('/api/notifications/', 'notifications list');
  signOut(token);
}

// 5%: an employer reviews new applications. Every status change writes a notification
// and queues an e-mail on Celery, so this persona drives the async path.
export function employer() {
  const token = signIn(`employer${Math.floor(Math.random() * EMPLOYERS)}@load.internradar.test`);
  if (!token) return;
  const companies = get('/api/employer/companies/', 'employer companies');
  if (companies.status !== 200 || !companies.json().length) return;
  const companyId = companies.json()[0].id;
  think();
  const list = get(`/api/employer/companies/${companyId}/applications/?page_size=20`, 'employer applications');
  think();
  let results = [];
  try { results = list.json('results') || []; } catch (e) { results = []; }
  const fresh = results.filter((a) => a.status === 'applied').slice(0, 2);
  for (const application of fresh) {
    send('POST', `/api/employer/companies/${companyId}/applications/${application.id}/status/`,
      { status: 'under_review' }, token, 'application status');
    think();
  }
  get(`/api/employer/companies/${companyId}/vacancies/`, 'employer vacancies');
  signOut(token);
}
