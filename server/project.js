'use strict';
// A qué proyecto (carpeta real) pertenece cada cosa, para no mezclar proyectos en CLAUDE.md, ia-reports ni en el contexto.
// NO toca el estado ni escribe en disco.
// En cada tarea, idea o hallazgo: `dir` = ruta real; undefined = todavía sin carpeta; null = antiguo y desconocido (nunca se adivina).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { inside } = require('./utils');

const WORKTREE_RE = /[\\/]\.claude[\\/]worktrees[\\/].*$/; // la copia aparte de un subagente es el mismo proyecto
// Ruta real de una carpeta que existe; '' si no se sabe
function projDir(cwd) {
  try {
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return '';
    const real = fs.realpathSync.native(cwd.replace(WORKTREE_RE, ''));
    return fs.statSync(real).isDirectory() ? real : '';
  } catch { return ''; }
}
// ¿`dir` es la carpeta `root` o una subcarpeta suya? Solo se heredan subcarpetas dentro de un MISMO repositorio git:
// sin git se exige la misma carpeta, una subcarpeta con su propio .git es otro proyecto y tu carpeta personal nunca es «padre».
function within(dir, root) {
  if (!dir || !root || !inside(dir, root)) return false;
  if (dir === root) return true;
  const home = projDir(os.homedir());
  if (home && inside(home, root)) return false;
  for (let d = dir; d !== root && d !== path.dirname(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, '.git'))) return false;
  for (let d = root; d !== home && d !== path.dirname(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, '.git'))) return true;
  return false;
}
const related = (a, b) => within(a, b) || within(b, a);
// ¿Se puede juntar esto con lo de la carpeta `dir`? Lo que no tiene carpeta no estorba.
const fits = (item, dir) => !item.dir || related(item.dir, dir);
const withDir = (dir) => (dir ? { dir } : {});

module.exports = { fits, projDir, related, withDir, within };
