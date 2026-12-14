'use strict';
// Rutas de las tarjetas del historial automático.
// NO toca las tareas de las personas.
const { scheduleBroadcast } = require('../broadcast');
const { colOk, upsertCard } = require('../cards');
const { NEXT, send } = require('../http-util');
const { S, save } = require('../state');

module.exports = function (req, res, url, m, p, body) {
  let mm;
  if (m === 'POST' && p === '/api/cards/clear') {
    S.cards = S.cards.filter((c) => c.col !== body.col);
    save('cards.json', S.cards); scheduleBroadcast();
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/cards') {
    const title = String(body.title || '').trim().slice(0, 120);
    if (!title) return send(res, 400, { error: 'falta title' });
    upsertCard(null, { title, col: body.col || 'todo', source: 'manual' });
    scheduleBroadcast();
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/cards\/(.+)$/))) {
    const id = decodeURIComponent(mm[1]);
    if (m === 'PATCH') {
      const c = S.cards.find((x) => x.id === id);
      if (!c) return send(res, 404, { error: 'tarjeta no encontrada' });
      if (body.col) c.col = colOk(body.col);
      if (typeof body.title === 'string' && body.title.trim()) c.title = body.title.trim().slice(0, 120);
      c.updatedAt = Date.now(); save('cards.json', S.cards); scheduleBroadcast();
      return send(res, 200, { ok: true });
    }
    if (m === 'DELETE') {
      S.cards = S.cards.filter((x) => x.id !== id);
      save('cards.json', S.cards); scheduleBroadcast();
      return send(res, 200, { ok: true });
    }
  }
  return NEXT;
};
