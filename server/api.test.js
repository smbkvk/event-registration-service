import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const port = 31071;
const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port) }, stdio: 'pipe' });
after(() => server.kill());
const request = async (path, method = 'GET', body, session) => {
  const res = await fetch(`http://localhost:${port}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(session ? { Cookie: session } : {}) }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json(), session: res.headers.get('set-cookie')?.split(';')[0] };
};
async function ready() {
  for (let i = 0; i < 50; i++) {
    try { await request('/me'); return; } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  throw new Error('API did not start');
}
test('создание, регистрация, запрет дубля и лимит мест', async () => {
  await ready();
  const suffix = Date.now();
  const owner = await request('/register', 'POST', { name: 'Организатор', email: `owner${suffix}@example.test`, password: 'password123' });
  const guest = await request('/register', 'POST', { name: 'Участник', email: `guest${suffix}@example.test`, password: 'password123' });
  const other = await request('/register', 'POST', { name: 'Другой', email: `other${suffix}@example.test`, password: 'password123' });
  assert.equal(owner.status, 201);
  const event = await request('/events', 'POST', { title: 'Встреча сообщества', description: 'Обсуждаем проекты и знакомимся', location: 'Аудитория 1', startsAt: new Date(Date.now() + 86400000).toISOString(), capacity: 1 }, owner.session);
  assert.equal(event.status, 201);
  const path = `/events/${event.data.id}/register`;
  assert.equal((await request(path, 'POST', undefined, guest.session)).status, 201);
  assert.equal((await request(path, 'POST', undefined, guest.session)).status, 409);
  assert.equal((await request(path, 'POST', undefined, other.session)).status, 400);
  assert.equal((await request(`/events/${event.data.id}/participants`, 'GET', undefined, owner.session)).data.length, 1);
  assert.equal((await request(path, 'DELETE', undefined, guest.session)).status, 200);
  assert.equal((await request(path, 'POST', undefined, other.session)).status, 201);
});
