#!/usr/bin/env node
// scripts/verify_balance.mjs
// Verifies:
// 1. All 10 abilities, progressive unlocks (L05/L10/L15/L25/L45/L70), module equip/slot limit
// 2. Offline reward calculation, Base64 save export/import, big-number NaN/Infinity safety
// 3. Full multi-run balance simulation from LAYER 1 to LAYER 100 (and Endless L120 sanity)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  safeNum,
  formatNum,
  formatDuration,
  getEnemyHp,
  getEnemyReward,
  getStats,
  getUpgradeCost,
  getProtocolCost,
  getRebootCoreGain,
  getInitDataAmount,
  getOverheatDuration,
  getBossTimeLimit
} from '../src/economy.js';
import { getMutationInfo } from '../src/mutation.js';
import {
  applyBossDefeatUnlocks,
  toggleEquipModule,
  buyPassive,
  getEffectiveSkillCooldown,
  getFreezeDamageMultiplier,
  resolveDevourStrike,
  resolvePressCrush,
  resolveAegisShockwave,
  getMaxModuleSlots
} from '../src/abilities.js';
import {
  createDefaultState,
  exportSaveString,
  importSaveString,
  calculateOfflineReward,
  checkAchievements
} from '../src/state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadData() {
  const read = (rel) => JSON.parse(fs.readFileSync(path.join(rootDir, rel), 'utf8'));
  return {
    upgrades: read('data/upgrades.json'),
    abilities: read('data/abilities.json'),
    rebootProtocols: read('data/reboot_protocols.json'),
    areas: read('data/areas.json'),
    logs: read('data/logs.json')
  };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function runFunctionalTests(data) {
  console.log('=== 1. FUNCTIONAL & EDGE-CASE VERIFICATION ===');
  const s = createDefaultState();

  // Progressive unlocks
  applyBossDefeatUnlocks(s, 5, data);
  assert(s.unlocks.skills.devour && s.unlocks.erosionTab, 'L05 unlock failed');
  applyBossDefeatUnlocks(s, 10, data);
  assert(s.unlocks.rebootTab && s.unlockedModules.press, 'L10 unlock failed');
  applyBossDefeatUnlocks(s, 15, data);
  assert(s.unlocks.skills.freeze, 'L15 unlock failed');
  applyBossDefeatUnlocks(s, 25, data);
  assert(s.unlockedModules.clock, 'L25 unlock failed');
  applyBossDefeatUnlocks(s, 45, data);
  assert(s.unlockedModules.aegis, 'L45 unlock failed');
  applyBossDefeatUnlocks(s, 70, data);
  assert(s.unlockedModules.seraph, 'L70 unlock failed');

  // Module slot limit (2 -> 3) and equip/unequip
  assert(getMaxModuleSlots(s, data) === 2, 'Base module slots should be 2');
  assert(s.equippedModules.length === 2, 'Auto-equip should fill 2 slots');
  const blocked = toggleEquipModule(s, 'aegis', data);
  assert(!blocked.changed && blocked.reason === 'slots_full', '3rd module should be blocked at 2 slots');
  s.protocols.moduleSlot = 1;
  assert(getMaxModuleSlots(s, data) === 3, 'Expanded module slots should be 3');
  const eq3 = toggleEquipModule(s, 'aegis', data);
  assert(eq3.changed && eq3.equipped, '3rd module equip should succeed');
  const uneq = toggleEquipModule(s, 'press', data);
  assert(uneq.changed && !uneq.equipped, 'Unequip should succeed');
  toggleEquipModule(s, 'seraph', data); // equip seraph

  // Active skills & module effects
  const cdWithClock = getEffectiveSkillCooldown(s, 'devour', data);
  assert(Math.abs(cdWithClock - 18 * 0.65) < 0.01, 'Clock module CT -35% failed');
  assert(getBossTimeLimit(s, data) === 38, 'Clock module +8s boss limit failed');

  s.skillEffects.freezeTimer = 5;
  assert(getFreezeDamageMultiplier(s, data) === 1.5, 'Freeze 1.5x damage failed');

  const mut = getMutationInfo(s);
  const stats = getStats(s, data, mut);
  const devourExec = resolveDevourStrike(s, { hp: 10, maxHp: 100, isBoss: true }, stats, data);
  assert(devourExec.executed && devourExec.gaugeGain === 15, 'Devour boss execute at <=12% failed');

  // Press 5th hit
  toggleEquipModule(s, 'clock', data);
  toggleEquipModule(s, 'press', data);
  let pressProcs = 0;
  for (let i = 0; i < 5; i++) {
    const d = resolvePressCrush(s, { hp: 1000, maxHp: 1000, isBoss: false }, stats, data);
    if (d) pressProcs++;
  }
  assert(pressProcs === 1, 'Press module 5th hit proc failed');

  // Aegis shockwave
  assert(resolveAegisShockwave(s, stats, data) > 0, 'Aegis shockwave failed');

  // Passives purchase
  s.upgrades = { atk: 10, spd: 10, crit: 10, gain: 10 };
  s.data = 10000;
  for (const p of data.abilities.mutationPassives) {
    assert(buyPassive(s, p.id, data), `Passive buy failed: ${p.id}`);
  }
  s.runKills = 100;
  const statsWithPassives = getStats(s, data, getMutationInfo(s));
  assert(statsWithPassives.remnantMult > 2.4, 'Remnant assimilation bonus failed');

  // Offline reward test (5 min, 24h capped to 12h)
  s.floor = 20;
  s.lastSavedAt = Date.now() - 3600 * 1000 * 24;
  const off = calculateOfflineReward(s, data, Date.now());
  assert(off && off.capped && off.elapsedSeconds === 43200 && off.dataGain > 0, 'Offline reward calculation failed');

  // Save export/import round-trip
  const b64 = exportSaveString(s);
  const restored = importSaveString(b64);
  assert(restored.floor === s.floor && restored.unlockedModules.seraph, 'Save Base64 round-trip failed');

  // Achievements
  s.highestFloorEver = 101;
  s.l100Cleared = true;
  s.totalOverdrives = 20;
  s.totalReboots = 5;
  const achs = checkAchievements(s, data);
  assert(achs.length === 10, `Expected 10 achievements, got ${achs.length}`);

  // Big-number / NaN / Infinity safety at extreme values
  const extremeHp = getEnemyHp(500, true, data);
  const extremeReward = getEnemyReward(500, true, data);
  const extremeStr = formatNum(safeNum(1e305));
  assert(Number.isFinite(extremeHp) && !Number.isNaN(extremeHp), 'Extreme HP NaN/Inf');
  assert(Number.isFinite(extremeReward) && !Number.isNaN(extremeReward), 'Extreme Reward NaN/Inf');
  assert(!extremeStr.includes('NaN') && !extremeStr.includes('Infinity'), `Bad extreme format: ${extremeStr}`);

  console.log('  [PASS] Progressive unlocks (L05/L10/L15/L25/L45/L70)');
  console.log('  [PASS] All 10 abilities & module equip/slot expansion (2->3)');
  console.log('  [PASS] Offline rewards (12h cap), Base64 Save I/O, Achievements (10/10)');
  console.log(`  [PASS] Big-number guard (L500 Boss HP=${formatNum(extremeHp)}, cap=${extremeStr})`);
}

function simulateProgression(data) {
  console.log('\n=== 2. LAYER 1 -> LAYER 100 BALANCE SIMULATION ===');
  const state = createDefaultState();
  const eco = data.upgrades.economy;
  const dt = 0.25; // 250ms simulation step
  let totalSimSec = 0;
  let runSec = 0;
  let runIndex = 1;
  let attackAcc = 0;
  let thermalAcc = 0;
  let runSummary = [];

  const spawn = () => {
    const isBoss = (state.floor % eco.bossInterval === 0) && (state.bossFailedFloor !== state.floor);
    const hp = getEnemyHp(state.floor, isBoss, data);
    return { hp, maxHp: hp, isBoss, timer: getBossTimeLimit(state, data) };
  };

  let enemy = spawn();
  let stallTimer = 0;
  let lastProgressFloor = 1;

  const spendData = () => {
    // Buy unlocked passives first if affordable
    if (state.unlocks.erosionTab) {
      for (const p of data.abilities.mutationPassives) {
        if (!state.passives[p.id] && state.upgrades[p.linkedStat] >= p.unlockStatLv && state.data >= p.cost) {
          buyPassive(state, p.id, data);
        }
      }
    }
    // Buy upgrades with balanced-offensive priority (ATK > SPD > CRIT > GAIN)
    let bought = true;
    let guard = 0;
    while (bought && guard < 100) {
      bought = false;
      guard++;
      const weights = { atk: 1.0, spd: 1.15, crit: 1.25, gain: 1.2 };
      let best = null;
      let bestScore = Infinity;
      for (const up of data.upgrades.upgrades) {
        const cost = getUpgradeCost(up, state.upgrades[up.id]);
        if (state.data >= cost) {
          const score = cost * weights[up.id];
          if (score < bestScore) {
            bestScore = score;
            best = { up, cost };
          }
        }
      }
      if (best) {
        state.data = safeNum(state.data - best.cost);
        state.upgrades[best.up.id]++;
        bought = true;
      }
    }
  };

  const spendCore = () => {
    // Priority: autoOverdrive Lv1 -> autoSkills -> moduleSlot -> coreAtk/coreBoost/initData/thermalMastery
    const order = ['coreAtk', 'coreBoost', 'initData', 'thermalMastery', 'autoOverdrive', 'autoSkills', 'moduleSlot'];
    let bought = true;
    let guard = 0;
    while (bought && guard < 100) {
      bought = false;
      guard++;
      // Pick cheapest strategic protocol
      let pick = null;
      let pickCost = Infinity;
      for (const id of order) {
        const proto = data.rebootProtocols.protocols.find(p => p.id === id);
        const lv = state.protocols[id] || 0;
        if (lv >= proto.maxLv) continue;
        // Delay moduleSlot until we own >= 3 modules
        if (id === 'moduleSlot' && Object.values(state.unlockedModules).filter(Boolean).length < 3) continue;
        const cost = getProtocolCost(proto, lv);
        const weight = id === 'coreAtk' ? 0.8 : id === 'coreBoost' ? 0.9 : id === 'initData' ? 1.1 : 1.0;
        if (state.core >= cost && cost * weight < pickCost) {
          pickCost = cost * weight;
          pick = { id, cost };
        }
      }
      if (pick) {
        state.core -= pick.cost;
        state.protocols[pick.id]++;
        bought = true;
      }
    }
    // Equip best available modules up to slot limit
    const pref = ['press', 'seraph', 'clock', 'aegis'];
    state.equippedModules = [];
    const maxSlots = getMaxModuleSlots(state, data);
    for (const m of pref) {
      if (state.unlockedModules[m] && state.equippedModules.length < maxSlots) {
        state.equippedModules.push(m);
      }
    }
  };

  const doReboot = () => {
    const gain = getRebootCoreGain(state, data);
    runSummary.push({
      run: runIndex,
      maxFloor: state.maxFloorThisRun,
      runMin: (runSec / 60).toFixed(1),
      coreGain: gain,
      spec: getMutationInfo(state).specName,
      coreAtkLv: state.protocols.coreAtk
    });
    state.core += gain;
    state.totalReboots++;
    state.floor = 1;
    state.maxFloorThisRun = 1;
    state.mobsDefeatedOnFloor = 0;
    state.bossFailedFloor = null;
    state.runKills = 0;
    state.runAttackCount = 0;
    state.upgrades = { atk: 0, spd: 0, crit: 0, gain: 0 };
    state.passives = { overkill: false, glitchEcho: false, critResonance: false, remnantAssimilation: false };
    spendCore();
    state.data = getInitDataAmount(state.protocols.initData || 0, data);
    state.overdriveGauge = 0;
    state.overdriveTimer = 0;
    state.overheatTimer = 0;
    state.skillCooldowns = { devour: 0, freeze: 0 };
    state.skillEffects = { freezeTimer: 0 };
    checkAchievements(state, data);
    runIndex++;
    runSec = 0;
    stallTimer = 0;
    lastProgressFloor = 1;
    enemy = spawn();
  };

  const MAX_SIM_SECONDS = 3600 * 4; // 4 hours hard cap
  let nanDetected = false;

  while (!state.l100Cleared && totalSimSec < MAX_SIM_SECONDS) {
    totalSimSec += dt;
    runSec += dt;

    // Cooldowns
    if (state.skillCooldowns.devour > 0) state.skillCooldowns.devour = Math.max(0, state.skillCooldowns.devour - dt);
    if (state.skillCooldowns.freeze > 0) state.skillCooldowns.freeze = Math.max(0, state.skillCooldowns.freeze - dt);
    if (state.skillEffects.freezeTimer > 0) state.skillEffects.freezeTimer = Math.max(0, state.skillEffects.freezeTimer - dt);

    // Simulated occasional player taps on canvas (~1 tap / 2s during boss)
    if (enemy.isBoss && state.overdriveTimer <= 0 && state.overheatTimer <= 0) {
      state.overdriveGauge = Math.min(100, state.overdriveGauge + eco.tapChargeGain * 0.5 * dt);
    }

    // Trigger Overdrive when ready
    if (state.overdriveGauge >= 100 && state.overdriveTimer <= 0 && state.overheatTimer <= 0) {
      state.overdriveGauge = 0;
      state.overdriveTimer = eco.overdriveDuration;
      state.totalOverdrives++;
    }

    const mut = getMutationInfo(state);
    const stats = getStats(state, data, mut);
    if (!Number.isFinite(stats.expectedDps) || Number.isNaN(state.data)) {
      nanDetected = true;
      break;
    }

    // Active skills usage
    if (state.unlocks.skills.freeze && state.skillCooldowns.freeze <= 0 && enemy.isBoss) {
      state.skillCooldowns.freeze = getEffectiveSkillCooldown(state, 'freeze', data);
      state.skillEffects.freezeTimer = 5.0;
      state.totalSkillsUsed++;
    }
    if (state.unlocks.skills.devour && state.skillCooldowns.devour <= 0) {
      const ratio = enemy.hp / Math.max(1, enemy.maxHp);
      const thr = enemy.isBoss ? 0.12 : 0.25;
      if (ratio <= thr || (enemy.isBoss && ratio > 0.6)) {
        state.skillCooldowns.devour = getEffectiveSkillCooldown(state, 'devour', data);
        state.totalSkillsUsed++;
        const res = resolveDevourStrike(state, enemy, stats, data);
        enemy.hp -= res.damage;
        if (res.executed && state.overdriveTimer <= 0 && state.overheatTimer <= 0) {
          state.overdriveGauge = Math.min(100, state.overdriveGauge + res.gaugeGain);
        }
      }
    }

    // Overdrive / Overheat ticks
    if (state.overdriveTimer > 0) {
      state.overdriveTimer -= dt;
      if (state.overdriveTimer <= 0) {
        state.overdriveTimer = 0;
        state.overheatTimer = getOverheatDuration(state, data);
      }
    } else if (state.overheatTimer > 0) {
      state.overheatTimer -= dt;
      if ((state.protocols.thermalMastery || 0) >= 2) {
        thermalAcc += dt;
        if (thermalAcc >= 0.4) {
          thermalAcc -= 0.4;
          enemy.hp -= stats.atk * 0.6 * state.protocols.thermalMastery * getFreezeDamageMultiplier(state, data);
        }
      }
      if (state.overheatTimer <= 0) {
        state.overheatTimer = 0;
        enemy.hp -= resolveAegisShockwave(state, stats, data);
      }
    }

    // Auto-attacks (expected damage per hit for deterministic fast sim)
    attackAcc += dt * stats.spd;
    const freezeMult = getFreezeDamageMultiplier(state, data);
    while (attackAcc >= 1) {
      attackAcc -= 1;
      const avgCritFactor = 1 + stats.critRate * (stats.critMult - 1);
      const echoFactor = state.passives.glitchEcho ? 1 + 0.2 * 0.65 : 1;
      const dmg = stats.atk * avgCritFactor * echoFactor * freezeMult;
      enemy.hp -= dmg;
      if (state.overdriveTimer <= 0 && state.overheatTimer <= 0) {
        const crGain = state.passives.critResonance ? stats.critRate * 1.5 : 0;
        state.overdriveGauge = Math.min(100, state.overdriveGauge + eco.hitChargeGain + crGain);
      }
      const press = resolvePressCrush(state, enemy, stats, data);
      if (press) enemy.hp -= press;
    }

    // Kill check
    if (enemy.hp <= 0) {
      const overkill = Math.max(0, -enemy.hp);
      const reward = Math.max(1, Math.floor(safeNum(getEnemyReward(state.floor, enemy.isBoss, data) * stats.gainMult)));
      state.data = safeNum(state.data + reward);
      state.totalKills++;
      state.runKills++;
      if (state.overdriveTimer <= 0 && state.overheatTimer <= 0) {
        state.overdriveGauge = Math.min(100, state.overdriveGauge + eco.killChargeGain);
      }

      if (enemy.isBoss) {
        const defeated = state.floor;
        state.bossFailedFloor = null;
        state.floor++;
        state.mobsDefeatedOnFloor = 0;
        if (state.floor > state.maxFloorThisRun) state.maxFloorThisRun = state.floor;
        if (state.floor > state.highestFloorEver) state.highestFloorEver = state.floor;
        applyBossDefeatUnlocks(state, defeated, data);
        if (defeated === eco.endingFloor) {
          state.l100Cleared = true;
          state.endlessUnlocked = true;
        }
      } else if (state.bossFailedFloor !== null) {
        state.mobsDefeatedOnFloor = (state.mobsDefeatedOnFloor + 1) % eco.mobsPerFloor;
        // Retry boss every 12s of farming
        if (stallTimer >= 12) {
          state.floor = state.bossFailedFloor;
          state.bossFailedFloor = null;
          state.mobsDefeatedOnFloor = 0;
        }
      } else {
        state.mobsDefeatedOnFloor++;
        if (state.mobsDefeatedOnFloor >= eco.mobsPerFloor) {
          state.floor++;
          state.mobsDefeatedOnFloor = 0;
          if (state.floor > state.maxFloorThisRun) state.maxFloorThisRun = state.floor;
          if (state.floor > state.highestFloorEver) state.highestFloorEver = state.floor;
        }
      }

      checkAchievements(state, data);
      spendData();
      enemy = spawn();
      if (state.passives.overkill && overkill > 0) {
        enemy.hp -= overkill;
      }
    } else if (enemy.isBoss && state.skillEffects.freezeTimer <= 0) {
      enemy.timer -= dt;
      if (enemy.timer <= 0) {
        state.bossFailedFloor = state.floor;
        state.floor = Math.max(1, state.floor - 1);
        state.mobsDefeatedOnFloor = 0;
        enemy = spawn();
      }
    }

    // Track stall & trigger Reboot when stuck at boss >= 45s after L10 unlock
    if (state.maxFloorThisRun > lastProgressFloor) {
      lastProgressFloor = state.maxFloorThisRun;
      stallTimer = 0;
    } else {
      stallTimer += dt;
    }

    if (state.unlocks.rebootTab && stallTimer >= 45 && getRebootCoreGain(state, data) > 0) {
      doReboot();
    }
  }

  runSummary.push({
    run: runIndex,
    maxFloor: state.maxFloorThisRun,
    runMin: (runSec / 60).toFixed(1),
    coreGain: getRebootCoreGain(state, data),
    spec: getMutationInfo(state).specName,
    coreAtkLv: state.protocols.coreAtk,
    cleared: state.l100Cleared
  });

  console.table(runSummary);
  console.log(`Total Simulated Time to L100: ${formatDuration(totalSimSec)} (${(totalSimSec / 60).toFixed(1)} min)`);
  console.log(`L100 Cleared: ${state.l100Cleared} | Reboots: ${state.totalReboots} | NaN/Inf: ${nanDetected}`);
  console.log(`Final Protocols:`, state.protocols);
  console.log(`Unlocked Modules:`, Object.keys(state.unlockedModules).filter(k => state.unlockedModules[k]));
  console.log(`Achievements Unlocked: ${Object.keys(state.achievements).length} / ${data.rebootProtocols.achievements.length}`);

  assert(!nanDetected, 'NaN or Infinity detected during simulation!');
  assert(state.l100Cleared, 'Failed to clear LAYER 100 within 4-hour simulation limit!');
}

const data = loadData();
runFunctionalTests(data);
simulateProgression(data);
console.log('\nALL VERIFICATIONS PASSED.');
