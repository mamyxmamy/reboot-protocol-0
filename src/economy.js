export const ANOMALY_PATCHES = [
  { id: 'backflow', name: '[BUG: 排熱逆流]', color: '#ff7b3b', desc: '過熱(OH)中の速度低下を無効化し、OH中の攻撃力 ×2.4' },
  { id: 'glass_cannon', name: '[BUG: 背水出力]', color: '#ff2e55', desc: 'ボス制限時間 -3.5秒の代わりに、全攻撃力 ×1.75' },
  { id: 'chain_nova', name: '[BUG: 連鎖崩壊]', color: '#ffd76a', desc: '敵撃破時、次の敵へ ATK×2.5 の崩壊衝撃波' },
  { id: 'blood_siphon', name: '[BUG: 貪食回路]', color: '#50ff9e', desc: '獲得DATA ×1.55 ＆ 撃破ごとに暴走ゲージ +4%' },
  { id: 'crit_overload', name: '[BUG: 致命演算]', color: '#ff4d7d', desc: '会心率 +15% ＆ 会心ダメージ倍率 +1.2' },
  { id: 'hyper_clock', name: '[BUG: 違法クロック]', color: '#38e8ff', desc: '攻撃速度 +35% ＆ アクティブスキルCT -20%' },
  { id: 'ghost_amp', name: '[BUG: 亡霊共鳴]', color: '#c8a6ff', desc: '残骸ゴースト火力 ×2.2（不在時は自機ATK ×1.35）' },
  { id: 'oc_safety', name: '[BUG: 暴走延長]', color: '#ff9900', desc: 'OVERDRIVE持続 +3.0秒 ＆ 二重解除(OC)過熱半減' },
  { id: 'boss_killer', name: '[BUG: 対中枢特効]', color: '#ff3b6b', desc: 'ボス戦中のみ攻撃力 ×1.85' }
];

export function rollAnomalyPatchChoices(state) {
  const owned = state.runPatches || {};
  const pool = [...ANOMALY_PATCHES];
  const fresh = pool.filter(p => !owned[p.id]);
  const src = fresh.length >= 3 ? fresh : pool.filter(p => (owned[p.id] || 0) < 3);
  const picks = (src.length >= 3 ? src : pool).sort(() => Math.random() - 0.5).slice(0, 3);
  return picks.map(p => p.id);
}

// src/economy.js
// Safe big-number math, formatting, cost formulas, endless anomalies, and stat aggregation.

export const MAX_SAFE_FINITE = 1e300;

export function safeNum(n, fallback = 0) {
  if (typeof n !== 'number' || Number.isNaN(n)) return fallback;
  if (!Number.isFinite(n)) return n > 0 ? MAX_SAFE_FINITE : -MAX_SAFE_FINITE;
  if (n > MAX_SAFE_FINITE) return MAX_SAFE_FINITE;
  if (n < -MAX_SAFE_FINITE) return -MAX_SAFE_FINITE;
  return n;
}

export function safePow(base, exp) {
  if (!Number.isFinite(base) || !Number.isFinite(exp)) return 1;
  if (base <= 0) return 0;
  const logVal = exp * Math.log10(base);
  if (logVal >= 300) return MAX_SAFE_FINITE;
  if (logVal <= -300) return 0;
  return safeNum(Math.pow(base, exp), 1);
}

const UNITS = [
  '', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc',
  'No', 'Dc', 'Ud', 'Dd', 'Td', 'Qad', 'Qid', 'Sxd', 'Spd', 'Ocd'
];

export function formatNum(n) {
  const val = safeNum(n, 0);
  if (val < 0) return '-' + formatNum(-val);
  if (val < 1000) return Math.floor(val).toString();
  const tier = Math.floor(Math.log10(val) / 3);
  if (tier >= UNITS.length) {
    return val.toExponential(2).replace('+', '');
  }
  const scaled = val / Math.pow(10, tier * 3);
  const decimals = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return scaled.toFixed(decimals) + UNITS[tier];
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(safeNum(seconds, 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}時間${String(m).padStart(2, '0')}分`;
  if (m > 0) return `${m}分${String(sec).padStart(2, '0')}秒`;
  return `${sec}秒`;
}

export function getArea(floor, data) {
  const areas = data.areas.areas;
  for (const a of areas) {
    if (floor >= a.min && floor <= a.max) return a;
  }
  return areas[areas.length - 1];
}

export function getEndlessAnomaly(floor, data) {
  const endingFloor = data.upgrades?.economy?.endingFloor ?? 100;
  if (floor <= endingFloor) return null;
  const list = data.areas?.endlessAnomalies || [];
  if (!list.length) return null;
  const idx = Math.floor((floor - (endingFloor + 1)) / 10) % list.length;
  return list[idx];
}

export function getEnemyHp(floor, isBoss, data) {
  const eco = data.upgrades.economy;
  const base = safeNum(eco.enemyHpBase * safePow(eco.enemyHpGrowth, Math.max(0, floor - 1)), 18);
  const hp = isBoss ? base * eco.bossHpMultiplier : base;
  return Math.max(1, Math.floor(safeNum(hp, 18)));
}

export function getEnemyReward(floor, isBoss, data) {
  const eco = data.upgrades.economy;
  const base = safeNum(eco.enemyRewardBase * safePow(eco.enemyRewardGrowth, Math.max(0, floor - 1)), 6);
  const reward = isBoss ? base * eco.bossRewardMultiplier : base;
  return Math.max(1, Math.floor(safeNum(reward, 1)));
}

export function getAchievementBonuses(state, data) {
  let atkMult = 1;
  let dataMult = 1;
  let coreMult = 1;
  const unlocked = state.achievements || {};
  const list = data.rebootProtocols.achievements || [];
  for (const ach of list) {
    if (!unlocked[ach.id]) continue;
    if (ach.bonusType === 'atk') atkMult += ach.bonusValue;
    if (ach.bonusType === 'data') dataMult += ach.bonusValue;
    if (ach.bonusType === 'core') coreMult += ach.bonusValue;
  }
  return { atkMult, dataMult, coreMult };
}

export function getRebootCoreGain(state, data) {
  const unlockFloor = data.upgrades.economy.rebootUnlockFloor;
  if (state.maxFloorThisRun < unlockFloor) return 0;
  const formula = data.rebootProtocols.coreFormula;
  const raw = safePow(state.maxFloorThisRun - (unlockFloor - 1), formula.exponent);
  const boostLv = state.protocols.coreBoost || 0;
  const ach = getAchievementBonuses(state, data);
  const mult = (1 + boostLv * formula.boostPerLv) * ach.coreMult;
  return Math.max(1, Math.floor(safeNum(raw * mult, 1)));
}

export function getUpgradeCost(up, lv) {
  return Math.max(1, Math.floor(safeNum(up.baseCost * safePow(up.costGrowth, Math.max(0, lv)), up.baseCost)));
}

export function getBulkUpgradePurchase(up, state, data) {
  const curLv = state.upgrades[up.id] || 0;
  const maxBulk = data.upgrades.economy.maxBulkPurchase || 200;
  if (state.buyMult === '1') {
    const cost = getUpgradeCost(up, curLv);
    return { count: 1, cost, canAfford: state.data >= cost };
  }
  if (state.buyMult === '10') {
    let cost = 0;
    for (let i = 0; i < 10; i++) {
      cost = safeNum(cost + getUpgradeCost(up, curLv + i));
    }
    return { count: 10, cost, canAfford: state.data >= cost };
  }
  let count = 0;
  let cost = 0;
  let next = getUpgradeCost(up, curLv);
  while (state.data >= cost + next && count < maxBulk) {
    cost = safeNum(cost + next);
    count++;
    next = getUpgradeCost(up, curLv + count);
  }
  if (count === 0) return { count: 1, cost: next, canAfford: false };
  return { count, cost, canAfford: true };
}

export function getProtocolCost(proto, lv) {
  return Math.max(1, Math.floor(safeNum(proto.baseCost * safePow(proto.costGrowth, Math.max(0, lv)), proto.baseCost)));
}

export function getInitDataAmount(initDataLv, data) {
  if (initDataLv <= 0) return 0;
  const proto = data.rebootProtocols.protocols.find(p => p.id === 'initData');
  const base = proto?.baseInitData ?? 50;
  const growth = proto?.initDataGrowth ?? 2.75;
  return Math.floor(safeNum(base * safePow(growth, initDataLv - 1), 0));
}

export function getOverheatDuration(state, data) {
  const eco = data.upgrades.economy;
  const proto = data.rebootProtocols.protocols.find(p => p.id === 'thermalMastery');
  const reducePerLv = proto?.ohReducePerLv ?? 0.55;
  const minOh = proto?.minOhDuration ?? 1.2;
  const lv = state.protocols.thermalMastery || 0;
  return Math.max(minOh, eco.overheatBaseDuration - lv * reducePerLv);
}

export function getBossTimeLimit(state, data) {
  const base = data.upgrades.economy.bossTimeLimit;
  const hasClock = (state.equippedModules || []).includes('clock');
  const mod = data.abilities.bossModules.find(m => m.id === 'clock');
  const bonus = hasClock ? (mod?.bossTimerBonusSec ?? 8) : 0;
  const glassPenalty = (state.runPatches?.glass_cannon || 0) * 3.5;
  return Math.max(10, base + bonus - glassPenalty);
}

export function getStats(state, data, mut) {
  const u = state.upgrades;
  const p = state.protocols;
  const ach = getAchievementBonuses(state, data);
  const anomaly = getEndlessAnomaly(state.floor, data);
  const isOD = state.overdriveTimer > 0;
  const isOH = state.overheatTimer > 0;
  const equipped = state.equippedModules || [];
  const hasAegis = equipped.includes('aegis');
  const hasSeraph = equipped.includes('seraph');
  const seraphMod = data.abilities.bossModules.find(m => m.id === 'seraph');
  const crossRatio = hasSeraph ? (seraphMod?.crossSpecRatio ?? 0.5) : 0;

  // ATK
  const coreAtkProto = data.rebootProtocols.protocols.find(pr => pr.id === 'coreAtk');
  const atkMultPerLv = coreAtkProto?.atkMultPerLv ?? 1.85;
  const coreAtkMult = safePow(atkMultPerLv, p.coreAtk || 0);

  let remnantMult = 1;
  if (state.passives?.remnantAssimilation) {
    const pDef = data.abilities.mutationPassives.find(x => x.id === 'remnantAssimilation');
    remnantMult = 1 + (state.runKills || 0) * (pDef?.atkBonusPerKill ?? 0.015);
  }

  const eco = data.upgrades.economy;
  const atkBase = eco.atkBase ?? 4;
  const atkPerLv = eco.atkPerLv ?? 3.0;
  const atkGrowth = eco.atkGrowth ?? 1.036;
  let atk = safeNum((atkBase + u.atk * atkPerLv * safePow(atkGrowth, u.atk)) * coreAtkMult * remnantMult * ach.atkMult, 4);
  const axes = mut.activeAxes || [];
  const hasAtkOd = mut.spec === 'atk' || mut.spec === 'composite' || axes.includes('atk') || u.atk >= 60;
  const hasSpdOd = mut.spec === 'spd' || mut.spec === 'composite' || axes.includes('spd') || u.spd >= 60;
  const hasCritOd = mut.spec === 'crit' || mut.spec === 'composite' || axes.includes('crit') || u.crit >= 60;
  const hasGainOd = mut.spec === 'gain' || mut.spec === 'composite' || axes.includes('gain') || u.gain >= 60;

  if (isOD) {
    if (hasAtkOd) {
      atk = safeNum(atk * 3.0);
    } else {
      const baseOd = 1.75;
      const bonus = hasSeraph ? (3.0 - baseOd) * crossRatio : 0;
      atk = safeNum(atk * (baseOd + bonus));
    }
    const ocMult = [1.0, 1.5, 2.1, 3.0][state.overclockLevel || 0] || 1.0;
    atk = safeNum(atk * ocMult);
  }
  const rp = state.runPatches || {};
  if (rp.glass_cannon) atk = safeNum(atk * safePow(1.75, rp.glass_cannon));
  if (rp.backflow && isOH) atk = safeNum(atk * safePow(2.4, rp.backflow));
  if (rp.ghost_amp && !state.ghostUnit) atk = safeNum(atk * safePow(1.35, rp.ghost_amp));
  if (rp.boss_killer && (state.floor % (eco.bossInterval || 5) === 0) && state.bossFailedFloor !== state.floor) {
    atk = safeNum(atk * safePow(1.85, rp.boss_killer));
  }

  // SPD (excess speed beyond frame cap converts into multi-hit ATK power so leveling SPD never stalls)
  let spd = 1.15 + u.spd * 0.22;
  if (isOD) {
    if (hasSpdOd) {
      spd *= 2.8;
    } else {
      const baseOd = 1.45;
      const bonus = hasSeraph ? (2.8 - baseOd) * crossRatio : 0;
      spd *= (baseOd + bonus);
    }
  }
  if (rp.hyper_clock) spd *= safePow(1.35, rp.hyper_clock);
  if (isOH && !rp.backflow) {
    let penalty = Math.max(0.18, 0.55 - (p.thermalMastery || 0) * 0.06);
    if (hasAegis) {
      const aegisMod = data.abilities.bossModules.find(m => m.id === 'aegis');
      penalty *= (aegisMod?.overheatPenaltyMult ?? 0.5);
    }
    spd *= (1 - penalty);
  }
  const spdCap = isOD ? 28 : 16;
  const rawSpd = Math.max(0.4, safeNum(spd, 1.15));
  if (rawSpd > spdCap) {
    const excessRatio = (rawSpd - spdCap) / spdCap;
    atk = safeNum(atk * (1 + excessRatio * 0.5));
  }
  spd = Math.min(spdCap, rawSpd);

  // CRIT
  let critRate = Math.min(0.95, 0.05 + u.crit * 0.032 + (rp.crit_overload || 0) * 0.15);
  let critMult = 1.8 + u.crit * 0.16 + (anomaly?.critMultBonus ?? 0) + (rp.crit_overload || 0) * 1.2;
  if (isOD) {
    if (hasCritOd) {
      const overflow = Math.max(0, (0.05 + u.crit * 0.032) - 0.5);
      critRate = 1.0;
      critMult += 1.2 + overflow * 4.0;
    } else if (hasSeraph) {
      const overflow = Math.max(0, (0.05 + u.crit * 0.032) - 0.5);
      critRate = Math.min(1.0, critRate + (1.0 - critRate) * crossRatio);
      critMult += (1.2 + overflow * 4.0) * crossRatio;
    }
  }

  // GAIN
  const gainPerLv = eco.gainPerLv ?? 0.3;
  const gainGrowth = eco.gainGrowth ?? 1.015;
  let gainMult = safeNum((1 + u.gain * gainPerLv * safePow(gainGrowth, u.gain)) * ach.dataMult * (rp.blood_siphon ? safePow(1.55, rp.blood_siphon) : 1), 1);
  if (isOD) {
    if (hasGainOd) {
      gainMult = safeNum(gainMult * 3.2);
    } else {
      const baseOd = 1.4;
      const bonus = hasSeraph ? (3.2 - baseOd) * crossRatio : 0;
      gainMult = safeNum(gainMult * (baseOd + bonus));
    }
  }

  const echoDef = data.abilities.mutationPassives.find(x => x.id === 'glitchEcho');
  const echoFactor = state.passives?.glitchEcho
    ? 1 + (echoDef?.procChance ?? 0.2) * (echoDef?.echoDamageRatio ?? 0.65)
    : 1;

  const expectedDps = safeNum(atk * spd * (1 + critRate * (critMult - 1)) * echoFactor, 1);

  return {
    atk,
    spd,
    critRate,
    critMult,
    gainMult,
    remnantMult,
    expectedDps,
    anomaly,
    mut
  };
}
