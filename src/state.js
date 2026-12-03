// src/state.js
// Persistent state, localStorage, Base64 save import/export, offline rewards, achievements, archive.

import { safeNum, getEnemyHp, getEnemyReward, getStats } from './economy.js';
import { getMutationInfo } from './mutation.js';

export function createDefaultState() {
  return {
    version: 3,
    floor: 1,
    maxFloorThisRun: 1,
    highestFloorEver: 1,
    mobsDefeatedOnFloor: 0,
    bossFailedFloor: null,
    data: 0,
    core: 0,
    totalReboots: 0,
    totalKills: 0,
    runKills: 0,
    runAttackCount: 0,
    totalOverdrives: 0,
    totalSkillsUsed: 0,
    totalPlaySeconds: 0,
    l100Cleared: false,
    endlessUnlocked: false,
    buyMult: '1',
    sfxEnabled: true,
    sfxVolume: 0.7,
    bgmEnabled: true,
    bgmVolume: 0.45,
    hapticsEnabled: true,
    autoBossRetry: false,
    modulePresets: { p1: [], p2: [] },
    renderMode: 'hybrid', // 'hybrid' (assets/ PNG + Canvas FX) or 'canvas' (pure Canvas 2D)

    upgrades: { atk: 0, spd: 0, crit: 0, gain: 0 },

    passives: {
      overkill: false,
      glitchEcho: false,
      critResonance: false,
      remnantAssimilation: false
    },

    protocols: {
      coreAtk: 0,
      initData: 0,
      coreBoost: 0,
      thermalMastery: 0,
      autoOverdrive: 0,
      autoSkills: 0,
      moduleSlot: 0
    },

    unlocks: {
      erosionTab: false,
      rebootTab: false,
      skills: { devour: false, freeze: false }
    },

    unlockedModules: {
      press: false,
      clock: false,
      aegis: false,
      seraph: false
    },
    equippedModules: [],

    skillCooldowns: { devour: 0, freeze: 0 },
    skillEffects: { freezeTimer: 0 },
    autoSkillEnabled: { devour: false, freeze: false },

    overdriveGauge: 0,
    overdriveTimer: 0,
    overheatTimer: 0,
    overclockLevel: 0,
    ghostUnit: null,
    runPatches: {},
    pendingHackChoices: null,

    // Erosion Archive (discovered mutation specs & defeated bosses)
    archive: {
      specs: { scrap: true },
      bosses: {}
    },

    achievements: {},
    flags: {},
    logs: [],
    lastSpecKey: 'scrap',
    lastTier: 0,
    lastSavedAt: Date.now()
  };
}

export function sanitizeState(raw) {
  const def = createDefaultState();
  if (!raw || typeof raw !== 'object') return def;

  const s = Object.assign(def, raw);
  s.floor = Math.max(1, Math.floor(safeNum(s.floor, 1)));
  s.maxFloorThisRun = Math.max(s.floor, Math.floor(safeNum(s.maxFloorThisRun, 1)));
  s.highestFloorEver = Math.max(s.maxFloorThisRun, Math.floor(safeNum(s.highestFloorEver, 1)));
  s.mobsDefeatedOnFloor = Math.max(0, Math.floor(safeNum(s.mobsDefeatedOnFloor, 0)));
  s.data = Math.max(0, safeNum(s.data, 0));
  s.core = Math.max(0, Math.floor(safeNum(s.core, 0)));
  s.totalReboots = Math.max(0, Math.floor(safeNum(s.totalReboots, 0)));
  s.totalKills = Math.max(0, Math.floor(safeNum(s.totalKills, 0)));
  s.runKills = Math.max(0, Math.floor(safeNum(s.runKills, 0)));
  s.runAttackCount = Math.max(0, Math.floor(safeNum(s.runAttackCount, 0)));
  s.totalOverdrives = Math.max(0, Math.floor(safeNum(s.totalOverdrives, 0)));
  s.totalSkillsUsed = Math.max(0, Math.floor(safeNum(s.totalSkillsUsed, 0)));
  s.totalPlaySeconds = Math.max(0, safeNum(s.totalPlaySeconds, 0));
  s.sfxVolume = Math.min(1, Math.max(0, safeNum(s.sfxVolume, 0.7)));
  s.sfxEnabled = s.sfxEnabled !== false;
  s.bgmEnabled = raw.bgmEnabled !== false;
  s.bgmVolume = Math.min(1, Math.max(0, safeNum(raw.bgmVolume, 0.45)));
  s.hapticsEnabled = raw.hapticsEnabled !== false;
  s.autoBossRetry = Boolean(raw.autoBossRetry);
  const validP = ['press', 'clock', 'aegis', 'seraph'];
  s.modulePresets = {
    p1: Array.isArray(raw.modulePresets?.p1) ? raw.modulePresets.p1.filter(id => validP.includes(id)) : [],
    p2: Array.isArray(raw.modulePresets?.p2) ? raw.modulePresets.p2.filter(id => validP.includes(id)) : []
  };
  s.renderMode = raw.renderMode === 'canvas' ? 'canvas' : 'hybrid';
  s.overdriveGauge = Math.min(100, Math.max(0, safeNum(s.overdriveGauge, 0)));
  s.overdriveTimer = Math.max(0, safeNum(s.overdriveTimer, 0));
  s.overclockLevel = Math.max(0, Math.min(3, Math.floor(safeNum(s.overclockLevel, 0))));
  if (!s.ghostUnit || typeof s.ghostUnit !== "object") s.ghostUnit = null;
  if (!s.runPatches || typeof s.runPatches !== "object") s.runPatches = {};
  if (!Array.isArray(s.pendingHackChoices)) s.pendingHackChoices = null;
  s.overheatTimer = Math.max(0, safeNum(s.overheatTimer, 0));

  s.upgrades = Object.assign(createDefaultState().upgrades, raw.upgrades || {});
  for (const k of Object.keys(s.upgrades)) {
    s.upgrades[k] = Math.max(0, Math.floor(safeNum(s.upgrades[k], 0)));
  }

  s.passives = Object.assign(createDefaultState().passives, raw.passives || {});
  s.protocols = Object.assign(createDefaultState().protocols, raw.protocols || {});
  for (const k of Object.keys(s.protocols)) {
    s.protocols[k] = Math.max(0, Math.floor(safeNum(s.protocols[k], 0)));
  }

  s.unlocks = {
    erosionTab: Boolean(raw.unlocks?.erosionTab),
    rebootTab: Boolean(raw.unlocks?.rebootTab),
    skills: {
      devour: Boolean(raw.unlocks?.skills?.devour),
      freeze: Boolean(raw.unlocks?.skills?.freeze)
    }
  };

  s.unlockedModules = Object.assign(createDefaultState().unlockedModules, raw.unlockedModules || {});
  const validMods = ['press', 'clock', 'aegis', 'seraph'];
  s.equippedModules = Array.isArray(raw.equippedModules)
    ? raw.equippedModules.filter(id => validMods.includes(id) && s.unlockedModules[id])
    : [];

  s.skillCooldowns = {
    devour: Math.max(0, safeNum(raw.skillCooldowns?.devour, 0)),
    freeze: Math.max(0, safeNum(raw.skillCooldowns?.freeze, 0))
  };
  s.skillEffects = {
    freezeTimer: Math.max(0, safeNum(raw.skillEffects?.freezeTimer, 0))
  };
  s.autoSkillEnabled = {
    devour: Boolean(raw.autoSkillEnabled?.devour),
    freeze: Boolean(raw.autoSkillEnabled?.freeze)
  };

  s.archive = {
    specs: Object.assign({ scrap: true }, raw.archive?.specs || {}),
    bosses: Object.assign({}, raw.archive?.bosses || {})
  };

  s.achievements = raw.achievements && typeof raw.achievements === 'object' ? { ...raw.achievements } : {};
  s.flags = raw.flags && typeof raw.flags === 'object' ? { ...raw.flags } : {};
  s.logs = Array.isArray(raw.logs) ? raw.logs.slice(0, 80) : [];
  s.lastSavedAt = safeNum(raw.lastSavedAt, Date.now());

  return s;
}

export function recordArchiveSpec(state, specKey) {
  if (!state.archive) state.archive = { specs: { scrap: true }, bosses: {} };
  if (!state.archive.specs) state.archive.specs = { scrap: true };
  state.archive.specs[specKey] = true;
}

export function recordArchiveBoss(state, floor) {
  if (!state.archive) state.archive = { specs: { scrap: true }, bosses: {} };
  if (!state.archive.bosses) state.archive.bosses = {};
  if ([10, 25, 45, 70, 100].includes(floor)) {
    state.archive.bosses[`L${floor}`] = true;
  }
}

export function saveGame(state, data) {
  if (typeof localStorage === 'undefined') return;
  try {
    state.lastSavedAt = Date.now();
    localStorage.setItem(data.upgrades.economy.saveKey, JSON.stringify(state));
  } catch (_) {}
}

export function loadGame(data) {
  if (typeof localStorage === 'undefined') return createDefaultState();
  try {
    const raw = localStorage.getItem(data.upgrades.economy.saveKey);
    if (!raw) return createDefaultState();
    return sanitizeState(JSON.parse(raw));
  } catch (_) {
    return createDefaultState();
  }
}

export function exportSaveString(state) {
  const payload = JSON.stringify({ ...state, lastSavedAt: Date.now() });
  if (typeof TextEncoder !== 'undefined' && typeof btoa !== 'undefined') {
    const bytes = new TextEncoder().encode(payload);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  return Buffer.from(payload, 'utf8').toString('base64');
}

export function importSaveString(str) {
  if (typeof str !== 'string' || !str.trim()) {
    throw new Error('セーブ文字列が空です。');
  }
  let jsonStr = '';
  const cleaned = str.trim();
  if (typeof TextDecoder !== 'undefined' && typeof atob !== 'undefined') {
    const bin = atob(cleaned);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    jsonStr = new TextDecoder().decode(bytes);
  } else {
    jsonStr = Buffer.from(cleaned, 'base64').toString('utf8');
  }
  const parsed = JSON.parse(jsonStr);
  if (!parsed || typeof parsed !== 'object' || typeof parsed.floor !== 'number') {
    throw new Error('無効なセーブデータ形式です。');
  }
  return sanitizeState(parsed);
}

export function calculateOfflineReward(state, data, nowMs = Date.now()) {
  const eco = data.upgrades.economy;
  const elapsedRaw = Math.floor((nowMs - (state.lastSavedAt || nowMs)) / 1000);
  if (elapsedRaw < eco.offlineMinSeconds) return null;

  const elapsed = Math.min(eco.offlineMaxSeconds, elapsedRaw);
  const mut = getMutationInfo(state);
  const snap = { ...state, overdriveTimer: 0, overheatTimer: 0 };
  const stats = getStats(snap, data, mut);
  const farmFloor = Math.max(1, state.bossFailedFloor ? state.floor : Math.max(1, state.floor - 1));
  const mobHp = getEnemyHp(farmFloor, false, data);
  const mobReward = getEnemyReward(farmFloor, false, data);

  const timePerKill = Math.max(0.35, mobHp / Math.max(1, stats.expectedDps));
  const kills = Math.max(1, Math.floor((elapsed / timePerKill) * eco.offlineEfficiency));
  const dataGain = Math.max(1, Math.floor(safeNum(kills * mobReward * stats.gainMult, 1)));

  return {
    elapsedSeconds: elapsed,
    capped: elapsedRaw > eco.offlineMaxSeconds,
    farmFloor,
    kills,
    dataGain
  };
}

export function checkAchievements(state, data) {
  const newly = [];
  const mut = getMutationInfo(state);
  const modCount = Object.values(state.unlockedModules || {}).filter(Boolean).length;

  const checks = {
    ach_l10: state.highestFloorEver >= 11 || state.unlockedModules?.press,
    ach_l25: state.highestFloorEver >= 26 || state.unlockedModules?.clock,
    ach_l45: state.highestFloorEver >= 46 || state.unlockedModules?.aegis,
    ach_l70: state.highestFloorEver >= 71 || state.unlockedModules?.seraph,
    ach_l100: Boolean(state.l100Cleared),
    ach_od10: (state.totalOverdrives || 0) >= 10,
    ach_reboot1: (state.totalReboots || 0) >= 1,
    ach_reboot5: (state.totalReboots || 0) >= 5,
    ach_all_modules: modCount >= 4,
    ach_composite: mut.spec === 'composite'
  };

  for (const ach of (data.rebootProtocols.achievements || [])) {
    if (!state.achievements[ach.id] && checks[ach.id]) {
      state.achievements[ach.id] = true;
      newly.push(ach);
    }
  }
  return newly;
}
