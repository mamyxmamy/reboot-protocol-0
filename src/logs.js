// src/logs.js
// Tone B narrative log system (sterile -> glitch & ego corruption).

import { getErosionPercent } from './mutation.js';

export function corruptText(text, erosion, glitchChars = '█▓▒░#@%!?/\\') {
  if (erosion < 35) return text;
  const rate = Math.min(0.16, (erosion - 30) / 480);
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== ' ' && ch !== '　' && Math.random() < rate) {
      out += glitchChars[Math.floor(Math.random() * glitchChars.length)];
    } else {
      out += ch;
    }
  }
  return out;
}

function formatTemplate(text, vars = {}) {
  return text.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
}

export function addLog(state, data, tag, message, type = 'sys', onUpdate = null) {
  const erosion = getErosionPercent(state);
  const glitchChars = data.logs?.glitchChars || '█▓▒░#@%!?/\\';
  const finalMsg = type === 'corrupt' ? corruptText(message, Math.max(45, erosion), glitchChars) : message;
  const entry = {
    floor: state.floor,
    tag,
    text: finalMsg,
    type,
    ts: Date.now()
  };
  state.logs.unshift(entry);
  if (state.logs.length > 80) state.logs.pop();
  if (typeof onUpdate === 'function') onUpdate(entry);
  return entry;
}

export function fireLogTrigger(state, data, triggerKey, vars = {}, once = true, onUpdate = null) {
  if (once && state.flags?.[triggerKey]) return;
  const items = data.logs?.triggers?.[triggerKey];
  if (!Array.isArray(items) || !items.length) return;
  if (once) state.flags[triggerKey] = true;
  for (const item of items) {
    addLog(state, data, item.tag, formatTemplate(item.text, vars), item.type, onUpdate);
  }
}

export function checkNarrativeTriggers(state, data, onUpdate = null) {
  const f = state.floor;
  fireLogTrigger(state, data, 'start', {}, true, onUpdate);
  if (f >= 5) fireLogTrigger(state, data, 'f5', {}, true, onUpdate);
  if (f >= 11) fireLogTrigger(state, data, 'f11', {}, true, onUpdate);
  if (f >= 26) fireLogTrigger(state, data, 'f26', {}, true, onUpdate);
  if (f >= 46) fireLogTrigger(state, data, 'f46', {}, true, onUpdate);
  if (f >= 71) fireLogTrigger(state, data, 'f71', {}, true, onUpdate);
  if (f >= 100) fireLogTrigger(state, data, 'f100', {}, true, onUpdate);
}
