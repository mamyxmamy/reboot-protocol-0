// src/abilities.js
// Resolves all 10 abilities: 2 active skills, 4 mutation passives, 4 boss predator modules,
// plus Endless Depths anomaly modifiers.

import { safeNum, getEndlessAnomaly } from './economy.js';

export function isSkillUnlocked(state, skillId) {
  return Boolean(state.unlocks?.skills?.[skillId]);
}

export function isErosionTabUnlocked(state) {
  return Boolean(state.unlocks?.erosionTab);
}

export function isRebootTabUnlocked(state) {
  return Boolean(state.unlocks?.rebootTab);
}

export function getMaxModuleSlots(state, data) {
  const base = data.abilities.baseModuleSlots ?? 2;
  const max = data.abilities.maxModuleSlots ?? 3;
  const extra = state.protocols?.moduleSlot || 0;
  return Math.min(max, base + extra);
}

export function isModuleEquipped(state, moduleId) {
  return (state.equippedModules || []).includes(moduleId);
}

export function toggleEquipModule(state, moduleId, data) {
  if (!state.unlockedModules?.[moduleId]) return { changed: false, reason: 'locked' };
  const equipped = state.equippedModules || [];
  const idx = equipped.indexOf(moduleId);
  if (idx >= 0) {
    equipped.splice(idx, 1);
    return { changed: true, equipped: false };
  }
  const maxSlots = getMaxModuleSlots(state, data);
  if (equipped.length >= maxSlots) {
    return { changed: false, reason: 'slots_full', maxSlots };
  }
  equipped.push(moduleId);
  return { changed: true, equipped: true };
}

export function canBuyPassive(state, passiveDef) {
  if (state.passives?.[passiveDef.id]) return { canBuy: false, reason: 'owned' };
  const statLv = state.upgrades?.[passiveDef.linkedStat] || 0;
  if (statLv < passiveDef.unlockStatLv) {
    return { canBuy: false, reason: 'stat_locked', reqLv: passiveDef.unlockStatLv };
  }
  if (state.data < passiveDef.cost) {
    return { canBuy: false, reason: 'cost' };
  }
  return { canBuy: true };
}

export function buyPassive(state, passiveId, data) {
  const def = data.abilities.mutationPassives.find(p => p.id === passiveId);
  if (!def) return false;
  const check = canBuyPassive(state, def);
  if (!check.canBuy) return false;
  state.data = safeNum(state.data - def.cost);
  state.passives[passiveId] = true;
  return true;
}

export function getEffectiveSkillCooldown(state, skillId, data) {
  const def = data.abilities.activeSkills.find(s => s.id === skillId);
  if (!def) return 20;
  let cd = def.cooldown;
  if (isModuleEquipped(state, 'clock')) {
    const mod = data.abilities.bossModules.find(m => m.id === 'clock');
    cd *= (1 - (mod?.cooldownReduction ?? 0.35));
  }
  const anomaly = getEndlessAnomaly(state.floor, data);
  if (anomaly?.skillCdMult) {
    cd *= anomaly.skillCdMult;
  }
  return Math.max(2, cd);
}

export function getEffectiveFreezeDuration(state, data) {
  const def = data.abilities.activeSkills.find(s => s.id === 'freeze');
  const anomaly = getEndlessAnomaly(state.floor, data);
  return (def?.duration ?? 5.0) + (anomaly?.freezeBonusSec ?? 0);
}

export function getFreezeDamageMultiplier(state, data) {
  if ((state.skillEffects?.freezeTimer || 0) <= 0) return 1;
  const def = data.abilities.activeSkills.find(s => s.id === 'freeze');
  return def?.damageTakenMult ?? 1.5;
}

export function resolveDevourStrike(state, enemy, stats, data) {
  const def = data.abilities.activeSkills.find(s => s.id === 'devour');
  const anomaly = getEndlessAnomaly(state.floor, data);
  const hpRatio = enemy.maxHp > 0 ? enemy.hp / enemy.maxHp : 1;
  const threshold = (enemy.isBoss ? def.executeBossRatio : def.executeMobRatio) + (anomaly?.executeBonus ?? 0);

  if (hpRatio <= threshold) {
    return {
      executed: true,
      damage: Math.max(1, Math.ceil(enemy.hp)),
      dataBonus: def.executeDataBonus,
      gaugeGain: def.executeGaugeGain
    };
  }

  const isCrit = Math.random() < stats.critRate;
  const freezeMult = getFreezeDamageMultiplier(state, data);
  const rawDmg = stats.atk * def.damageMult * (isCrit ? stats.critMult : 1) * freezeMult;
  return {
    executed: false,
    isCrit,
    damage: Math.max(1, Math.floor(safeNum(rawDmg, 1))),
    dataBonus: 0,
    gaugeGain: 0
  };
}

export function resolvePressCrush(state, enemy, stats, data) {
  if (!isModuleEquipped(state, 'press')) return null;
  const mod = data.abilities.bossModules.find(m => m.id === 'press');
  const n = mod?.everyNHits ?? 5;
  state.runAttackCount = (state.runAttackCount || 0) + 1;
  if (state.runAttackCount % n !== 0) return null;

  let pctDmg = enemy.hp * (mod?.currentHpDamageRatio ?? 0.08);
  if (enemy.isBoss && mod?.bossMaxAtkMult) {
    pctDmg = Math.min(pctDmg, stats.atk * mod.bossMaxAtkMult);
  }
  const minDmg = stats.atk * (mod?.minAtkMult ?? 1.5);
  const freezeMult = getFreezeDamageMultiplier(state, data);
  return Math.max(1, Math.floor(safeNum(Math.max(pctDmg, minDmg) * freezeMult, 1)));
}

export function resolveAegisShockwave(state, stats, data) {
  if (!isModuleEquipped(state, 'aegis')) return 0;
  const mod = data.abilities.bossModules.find(m => m.id === 'aegis');
  const anomaly = getEndlessAnomaly(state.floor, data);
  const mult = (mod?.shockwaveAtkMult ?? 12.0) * (anomaly?.thermalMult ?? 1.0);
  const freezeMult = getFreezeDamageMultiplier(state, data);
  return Math.max(1, Math.floor(safeNum(stats.atk * mult * freezeMult, 1)));
}

export function shouldAutoCastSkill(state, skillId, enemy, data) {
  if ((state.protocols?.autoSkills || 0) < 1) return false;
  if (!state.autoSkillEnabled?.[skillId]) return false;
  if (!isSkillUnlocked(state, skillId)) return false;
  if ((state.skillCooldowns?.[skillId] || 0) > 0) return false;
  if (!enemy || enemy.hp <= 0) return false;

  if (skillId === 'devour') {
    const def = data.abilities.activeSkills.find(s => s.id === 'devour');
    const anomaly = getEndlessAnomaly(state.floor, data);
    const hpRatio = enemy.maxHp > 0 ? enemy.hp / enemy.maxHp : 1;
    const threshold = (enemy.isBoss ? def.executeBossRatio : def.executeMobRatio) + (anomaly?.executeBonus ?? 0);
    return hpRatio <= threshold || (enemy.isBoss && hpRatio >= 0.6);
  }
  if (skillId === 'freeze') {
    return enemy.isBoss || state.overdriveTimer > 0;
  }
  return false;
}

export function applyBossDefeatUnlocks(state, defeatedFloor, data) {
  const newlyUnlocked = [];
  if (!state.unlocks) {
    state.unlocks = { erosionTab: false, rebootTab: false, skills: { devour: false, freeze: false } };
  }
  if (!state.unlockedModules) state.unlockedModules = {};
  if (!Array.isArray(state.equippedModules)) state.equippedModules = [];

  if (defeatedFloor >= 5 && !state.unlocks.skills.devour) {
    state.unlocks.skills.devour = true;
    state.unlocks.erosionTab = true;
    newlyUnlocked.push({ type: 'l05', trigger: 'unlock_l05', banner: '⚠ 解放: スキル『強制捕食』＆『侵食』タブ' });
  }

  if (defeatedFloor >= 10 && !state.unlocks.rebootTab) {
    state.unlocks.rebootTab = true;
    state.unlockedModules.press = true;
    autoEquipIfRoom(state, 'press', data);
    newlyUnlocked.push({ type: 'l10', trigger: 'unlock_l10', banner: '⚠ 奪取: 廃材圧縮プレス ＆ 再起動解放' });
  }

  if (defeatedFloor >= 15 && !state.unlocks.skills.freeze) {
    state.unlocks.skills.freeze = true;
    newlyUnlocked.push({ type: 'l15', trigger: 'unlock_l15', banner: '⚠ 解放: スキル『クロック停止』' });
  }

  const modMilestones = [
    { floor: 25, id: 'clock', trigger: 'unlock_l25', banner: '⚠ 奪取: クロック改竄回路' },
    { floor: 45, id: 'aegis', trigger: 'unlock_l45', banner: '⚠ 奪取: 反転イージス炉' },
    { floor: 70, id: 'seraph', trigger: 'unlock_l70', banner: '⚠ 奪取: 堕天の残滓' }
  ];

  for (const m of modMilestones) {
    if (defeatedFloor >= m.floor && !state.unlockedModules[m.id]) {
      state.unlockedModules[m.id] = true;
      autoEquipIfRoom(state, m.id, data);
      newlyUnlocked.push({ type: `mod_${m.id}`, trigger: m.trigger, banner: m.banner });
    }
  }

  return newlyUnlocked;
}

function autoEquipIfRoom(state, moduleId, data) {
  const maxSlots = getMaxModuleSlots(state, data);
  if (!state.equippedModules.includes(moduleId) && state.equippedModules.length < maxSlots) {
    state.equippedModules.push(moduleId);
  }
}
