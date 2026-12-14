import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { randomBytes, createHash } from 'node:crypto';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';

const db = new PrismaClient();
const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', credentials: true }));
const safe = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const publicUser = (u) => u && ({ id: u.id, name: u.name, email: u.email });
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

app.use(safe(async (req, _res, next) => {
  const token = req.cookies.session;
  if (token) {
    const session = await db.session.findUnique({ where: { id: tokenHash(token) }, include: { user: true } });
    if (session?.expiresAt > new Date()) req.user = session.user;
  }
  next();
}));
const auth = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Войдите в аккаунт' });
const cookie = (res, token) => res.cookie('session', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 86400000 });
const issueSession = async (res, user) => {
  const token = randomBytes(32).toString('hex');
  await db.session.create({ data: { id: tokenHash(token), userId: user.id, expiresAt: new Date(Date.now() + 7 * 86400000) } });
  cookie(res, token);
};

app.post('/api/register', safe(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (name.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) return res.status(400).json({ error: 'Укажите имя, почту и пароль от 8 символов' });
  if (await db.user.findUnique({ where: { email } })) return res.status(409).json({ error: 'Почта уже занята' });
  const user = await db.user.create({ data: { name, email, passwordHash: await bcrypt.hash(password, 12) } });
  await issueSession(res, user);
  res.status(201).json(publicUser(user));
}));
app.post('/api/login', safe(async (req, res) => {
  const user = await db.user.findUnique({ where: { email: String(req.body.email || '').trim().toLowerCase() } });
  if (!user || !(await bcrypt.compare(String(req.body.password || ''), user.passwordHash))) return res.status(401).json({ error: 'Неверная почта или пароль' });
  await issueSession(res, user);
  res.json(publicUser(user));
}));
app.post('/api/logout', safe(async (req, res) => {
  if (req.cookies.session) await db.session.deleteMany({ where: { id: tokenHash(req.cookies.session) } });
  res.clearCookie('session').json({ ok: true });
}));
app.get('/api/me', (req, res) => res.json(publicUser(req.user) || null));
const eventView = (event, user) => ({ ...event, count: event._count.registrations, registered: event.registrations.some(r => r.userId === user?.id), registrations: undefined, _count: undefined });
const eventInclude = { _count: { select: { registrations: true } }, registrations: { select: { userId: true } } };
app.get('/api/events', safe(async (req, res) => {
  const events = await db.event.findMany({ where: { canceled: false, startsAt: { gt: new Date() } }, include: eventInclude, orderBy: { startsAt: 'asc' } });
  res.json(events.map(e => eventView(e, req.user)));
}));
app.get('/api/my-events', auth, safe(async (req, res) => {
  const events = await db.event.findMany({ where: { ownerId: req.user.id }, include: eventInclude, orderBy: { startsAt: 'asc' } });
  res.json(events.map(e => eventView(e, req.user)));
}));
app.get('/api/my-registrations', auth, safe(async (req, res) => {
  const registrations = await db.registration.findMany({ where: { userId: req.user.id }, include: { event: { include: eventInclude } } });
  res.json(registrations.map(r => eventView(r.event, req.user)));
}));
const eventInput = (body) => {
  const title = String(body.title || '').trim(), description = String(body.description || '').trim(), location = String(body.location || '').trim();
  const startsAt = new Date(body.startsAt), capacity = Number(body.capacity);
  if (title.length < 3 || description.length < 10 || !location || !Number.isInteger(capacity) || capacity < 1 || capacity > 100000 || !Number.isFinite(startsAt.getTime()) || startsAt <= new Date()) return null;
  return { title, description, location, startsAt, capacity };
};
app.post('/api/events', auth, safe(async (req, res) => {
  const data = eventInput(req.body);
  if (!data) return res.status(400).json({ error: 'Проверьте поля и будущую дату мероприятия' });
  res.status(201).json(await db.event.create({ data: { ...data, ownerId: req.user.id } }));
}));
app.put('/api/events/:id', auth, safe(async (req, res) => {
  const current = await db.event.findUnique({ where: { id: req.params.id }, include: { _count: { select: { registrations: true } } } });
  if (!current || current.ownerId !== req.user.id) return res.status(404).json({ error: 'Мероприятие не найдено' });
  const data = eventInput(req.body);
  if (!data || data.capacity < current._count.registrations) return res.status(400).json({ error: 'Некорректные данные или лимит меньше числа записей' });
  res.json(await db.event.update({ where: { id: current.id }, data }));
}));
app.post('/api/events/:id/cancel', auth, safe(async (req, res) => {
  const event = await db.event.findUnique({ where: { id: req.params.id } });
  if (!event || event.ownerId !== req.user.id) return res.status(404).json({ error: 'Мероприятие не найдено' });
  res.json(await db.event.update({ where: { id: event.id }, data: { canceled: true } }));
}));
app.get('/api/events/:id/participants', auth, safe(async (req, res) => {
  const event = await db.event.findUnique({ where: { id: req.params.id } });
  if (!event || event.ownerId !== req.user.id) return res.status(404).json({ error: 'Мероприятие не найдено' });
  const list = await db.registration.findMany({ where: { eventId: event.id }, include: { user: true }, orderBy: { createdAt: 'asc' } });
  res.json(list.map(r => ({ ...publicUser(r.user), registeredAt: r.createdAt })));
}));
app.post('/api/events/:id/register', auth, safe(async (req, res) => {
  try {
    const registration = await db.$transaction(async tx => {
      const event = await tx.event.findUnique({ where: { id: req.params.id }, include: { _count: { select: { registrations: true } } } });
      if (!event || event.canceled || event.startsAt <= new Date()) throw new Error('Недоступное мероприятие');
      if (event.ownerId === req.user.id) throw new Error('Автор уже участвует как организатор');
      if (event._count.registrations >= event.capacity) throw new Error('Мест больше нет');
      return tx.registration.create({ data: { eventId: event.id, userId: req.user.id } });
    });
    res.status(201).json(registration);
  } catch (error) {
    if (error.code === 'P2002') return res.status(409).json({ error: 'Вы уже записаны' });
    if (error.message === 'Transaction API error' || error.code === 'P2034') return res.status(409).json({ error: 'Попробуйте записаться ещё раз' });
    res.status(400).json({ error: error.message });
  }
}));
app.delete('/api/events/:id/register', auth, safe(async (req, res) => {
  await db.registration.deleteMany({ where: { eventId: req.params.id, userId: req.user.id } });
  res.json({ ok: true });
}));
app.use(express.static(join(process.cwd(), 'dist')));
app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(process.cwd(), 'dist', 'index.html')));
app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({ error: 'Ошибка сервера' }); });
app.listen(process.env.PORT || 3001, () => console.log('API ready'));
