'use strict';
// Constantes compartidas: rutas del proyecto, dirección local, herramientas que editan archivos y tipos de reunión.
// NO guarda estado ni lee variables de entorno.
const path = require('path');

const HOST = '127.0.0.1'; // solo tu equipo: los eventos incluyen tus prompts
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

// ------------------------------------------------------------------ reuniones
const MEETING_TYPES = {
  daily: { name: 'Daily', hours: 24, tpl: '' },
  planning: { name: 'Planificación', hours: 168, tpl: '🎯 Objetivo de esta etapa:\n\n' },
  review: { name: 'Revisión', hours: 168, tpl: '✅ Qué se entregó:\n\n🔍 Qué hay que corregir:\n\n' },
  retro: { name: 'Retrospectiva', hours: 168, tpl: '👍 Qué salió bien:\n\n👎 Qué mejorar:\n\n➡️ Qué probamos la próxima vez:\n' },
};

module.exports = { EDIT_TOOLS, HOST, MEETING_TYPES, PUBLIC, ROOT };
