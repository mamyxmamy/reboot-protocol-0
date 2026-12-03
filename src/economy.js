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
  if (!hasClock) return base;
  const mod = data.abilities.bossModules.find(m => m.id === 'clock');
  return base + (mod?.bossTimerBonusSec ?? 8);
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
  if (isOD) {
    if (mut.spec === 'atk' || mut.spec === 'composite' || (mut.activeAxes || []).includes('atk')) {
      atk = safeNum(atk * 3.0);
    } else {
      const baseOd = 1.75;
      const bonus = hasSeraph ? (3.0 - baseOd) * crossRatio : 0;
      atk = safeNum(atk * (baseOd + bonus));
    }
  }

  // SPD
  let spd = 1.15 + u.spd * 0.22;
  if (isOD) {
    if (mut.spec === 'spd' || mut.spec === 'composite' || (mut.activeAxes || []).includes('spd')) {
      spd *= 2.8;
    } else {
      const baseOd = 1.45;
      const bonus = hasSeraph ? (2.8 - baseOd) * crossRatio : 0;
      spd *= (baseOd + bonus);
    }
  }
  if (isOH) {
    let penalty = Math.max(0.18, 0.55 - (p.thermalMastery || 0) * 0.06);
    if (hasAegis) {
      const aegisMod = data.abilities.bossModules.find(m => m.id === 'aegis');
      penalty *= (aegisMod?.overheatPenaltyMult ?? 0.5);
    }
    spd *= (1 - penalty);
  }
  spd = Math.min(isOD ? 26 : 14, Math.max(0.4, spd));

  // CRIT
  let critRate = Math.min(0.85, 0.05 + u.crit * 0.032);
  let critMult = 1.8 + u.crit * 0.16 + (anomaly?.critMultBonus ?? 0);
  if (isOD) {
    if (mut.spec === 'crit' || mut.spec === 'composite' || (mut.activeAxes || []).includes('crit')) {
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
  let gainMult = safeNum((1 + u.gain * gainPerLv * safePow(gainGrowth, u.gain)) * ach.dataMult, 1);
  if (isOD) {
    if (mut.spec === 'gain' || mut.spec === 'composite' || (mut.activeAxes || []).includes('gain')) {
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
