import http from 'k6/http';
import { check, fail } from 'k6';

export const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8000').replace(/\/$/, '');
const PASSWORD = __ENV.LOAD_TEST_PASSWORD;

function params(name, extra = {}) {
  return { tags: { name }, headers: { 'Content-Type': 'application/json', ...extra } };
}

export function get(path, name) {
  const res = http.get(`${BASE_URL}${path}`, params(name || path));
  check(res, { [`${name || path} ok`]: (r) => r.status >= 200 && r.status < 400 });
  return res;
}

export function csrf() {
  const res = http.get(`${BASE_URL}/api/auth/csrf/`, params('auth csrf'));
  return res.json('csrfToken');
}

export function send(method, path, body, token, name, okStatuses = [200, 201, 204]) {
  const res = http.request(method, `${BASE_URL}${path}`, body === null ? null : JSON.stringify(body),
    params(name || path, { 'X-CSRFToken': token, Referer: `${BASE_URL}/` }));
  check(res, { [`${name || path} ok`]: (r) => okStatuses.includes(r.status) });
  return res;
}

// Signs a seeded user in and returns a fresh CSRF token for the session.
export function signIn(email) {
  if (!PASSWORD) fail('Set LOAD_TEST_PASSWORD to the password used by manage.py seed_load_test');
  const res = send('POST', '/api/auth/sign-in/', { email, password: PASSWORD }, csrf(), 'auth sign-in');
  if (res.status !== 200) return null;
  return csrf(); // Django rotates the token on login
}

export function signOut(token) {
  send('POST', '/api/auth/sign-out/', null, token, 'auth sign-out');
  http.cookieJar().clear(BASE_URL);
}
