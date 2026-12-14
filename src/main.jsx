import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

async function api(path, options = {}) {
  const response = await fetch('/api' + path, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Ошибка запроса');
  return data;
}
const empty = { title: '', description: '', location: '', startsAt: '', capacity: 20 };
function App() {
  const [user, setUser] = useState(null), [events, setEvents] = useState([]), [mine, setMine] = useState([]);
  const [joined, setJoined] = useState([]), [tab, setTab] = useState('catalog'), [mode, setMode] = useState('login');
  const [form, setForm] = useState(empty), [editing, setEditing] = useState(null), [participants, setParticipants] = useState(null);
  const [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  async function refresh() {
    setEvents(await api('/events'));
    const me = await api('/me'); setUser(me);
    if (me) { setMine(await api('/my-events')); setJoined(await api('/my-registrations')); }
    else { setMine([]); setJoined([]); }
  }
  useEffect(() => { refresh().catch(e => setNotice(e.message)); }, []);
  async function run(fn) { setBusy(true); setNotice(''); try { await fn(); await refresh(); } catch (e) { setNotice(e.message); } finally { setBusy(false); } }
  async function sign(e) {
    e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget));
    await run(async () => { await api('/' + mode, { method: 'POST', body: JSON.stringify(data) }); setTab('catalog'); });
  }
  async function save(e) {
    e.preventDefault();
    await run(async () => { await api(editing ? `/events/${editing}` : '/events', { method: editing ? 'PUT' : 'POST', body: JSON.stringify({ ...form, startsAt: new Date(form.startsAt).toISOString() }) }); setForm(empty); setEditing(null); setTab('owned'); });
  }
  const cards = tab === 'owned' ? mine : tab === 'joined' ? joined : events;
  return <div className="app">
    <header><div className="brand">● <span>События рядом</span></div><nav><button onClick={() => setTab('catalog')}>Афиша</button>{user && <><button onClick={() => setTab('joined')}>Мои записи</button><button onClick={() => setTab('owned')}>Организую</button></>}</nav><div>{user ? <><span className="username">{user.name}</span><button onClick={() => run(() => api('/logout', { method: 'POST' }))}>Выйти</button></> : <button onClick={() => setTab('auth')}>Войти</button>}</div></header>
    <main><div className="intro"><div className="eyebrow">Встречайтесь и открывайте новое</div><h1>{tab === 'catalog' ? 'Найдите событие для себя' : tab === 'owned' ? 'Ваши мероприятия' : tab === 'joined' ? 'Ваши записи' : 'Добро пожаловать'}</h1><p>Создавайте встречи, собирайте участников и будьте там, где интересно.</p></div>
    {notice && <div className="notice" role="alert">{notice}<button onClick={() => setNotice('')}>×</button></div>}
    {tab === 'auth' && <section className="panel auth"><h2>{mode === 'login' ? 'Вход' : 'Регистрация'}</h2><form onSubmit={sign}>{mode === 'register' && <label>Имя<input name="name" required minLength="2" /></label>}<label>Почта<input name="email" type="email" required /></label><label>Пароль<input name="password" type="password" minLength="8" required /></label><button className="primary" disabled={busy}>{mode === 'login' ? 'Войти' : 'Создать аккаунт'}</button></form><button className="text" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}</button></section>}
    {tab === 'owned' && <section className="panel editor"><h2>{editing ? 'Изменить мероприятие' : 'Создать мероприятие'}</h2><form onSubmit={save}><label>Название<input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} minLength="3" required /></label><label>Описание<textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} minLength="10" required /></label><div className="grid"><label>Место<input value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} required /></label><label>Дата и время<input type="datetime-local" value={form.startsAt} onChange={e => setForm({ ...form, startsAt: e.target.value })} required /></label><label>Количество мест<input type="number" min="1" value={form.capacity} onChange={e => setForm({ ...form, capacity: Number(e.target.value) })} required /></label></div><button className="primary" disabled={busy}>Сохранить</button>{editing && <button type="button" onClick={() => { setEditing(null); setForm(empty); }}>Отменить редактирование</button>}</form></section>}
    {tab !== 'auth' && <><div className="section-title"><h2>{tab === 'catalog' ? 'Ближайшие события' : tab === 'joined' ? 'Вы зарегистрированы' : 'Созданные вами'}</h2><span>{cards.length} событий</span></div><div className="cards">{cards.map(event => <article className="card" key={event.id}><div className="date">{new Date(event.startsAt).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' })}</div><h3>{event.title}</h3><p>{event.description}</p><div className="meta"><span>⌖ {event.location}</span><span>◯ {event.count}/{event.capacity}</span></div>{event.canceled && <strong>Отменено</strong>}<div className="actions">{tab === 'catalog' && user && event.ownerId !== user.id && <button disabled={busy || (!event.registered && event.count >= event.capacity)} onClick={() => run(() => api(`/events/${event.id}/register`, { method: event.registered ? 'DELETE' : 'POST' }))}>{event.registered ? 'Отменить запись' : event.count >= event.capacity ? 'Мест нет' : 'Записаться'}</button>}{tab === 'catalog' && !user && <button onClick={() => setTab('auth')}>Войти для записи</button>}{tab === 'joined' && <button onClick={() => run(() => api(`/events/${event.id}/register`, { method: 'DELETE' }))}>Отменить запись</button>}{tab === 'owned' && <><button onClick={() => { setEditing(event.id); setForm({ title: event.title, description: event.description, location: event.location, capacity: event.capacity, startsAt: new Date(event.startsAt).toISOString().slice(0, 16) }); window.scrollTo(0, 0); }}>Изменить</button><button onClick={() => run(async () => setParticipants({ title: event.title, list: await api(`/events/${event.id}/participants`) }))}>Участники</button>{!event.canceled && <button onClick={() => run(() => api(`/events/${event.id}/cancel`, { method: 'POST' }))}>Отменить событие</button>}</>}</div></article>)}</div>{!cards.length && <div className="empty">Пока здесь нет мероприятий.</div>}</>}
    {participants && <div className="overlay" onClick={() => setParticipants(null)}><div className="panel modal" onClick={e => e.stopPropagation()}><button className="close" onClick={() => setParticipants(null)}>×</button><h2>Участники: {participants.title}</h2>{participants.list.length ? <ul>{participants.list.map(p => <li key={p.id}>{p.name} · {p.email}</li>)}</ul> : <p>Пока никто не записался.</p>}</div></div>}
    </main><footer>Сервис мероприятий · учебный проект</footer>
  </div>;
}
createRoot(document.getElementById('root')).render(<App />);
