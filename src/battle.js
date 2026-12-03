// src/battle.js
// Enhanced Phase 2.1 Battle engine & Canvas 2D renderer:
// - 5-area parallax environment layers + erosion vignette
// - Additive ('lighter') neon glow + CRIT real-time eye tracking & sightline
// - Dedicated Boss geometries (L10/25/45/70/100) + HP < 50% damaged core cracks
// - Hitstop, RGB chromatic aberration flash, debris siphon particles
// - L100 slow-motion mandala shatter & whiteout ending transition
// - Hybrid assets/ sprite loader (automatic fallback to Canvas 2D)
// - Archive thumbnail & L100 final silhouette renderers

import {
  safeNum,
  formatNum,
  getArea,
  getEndlessAnomaly,
  getEnemyHp,
  getEnemyReward,
  getStats,
  getOverheatDuration,
  getBossTimeLimit,
  rollAnomalyPatchChoices
} from './economy.js';
import { getMutationInfo, HYBRID_DEFS } from './mutation.js';
import {
  isSkillUnlocked,
  getEffectiveSkillCooldown,
  getEffectiveFreezeDuration,
  getFreezeDamageMultiplier,
  resolveDevourStrike,
  resolvePressCrush,
  resolveAegisShockwave,
  shouldAutoCastSkill,
  applyBossDefeatUnlocks
} from './abilities.js';
import { fireLogTrigger, checkNarrativeTriggers } from './logs.js';
import { checkAchievements, recordArchiveBoss } from './state.js';
import { AudioFX } from './audio.js';

export function createBattleEngine({ canvas, state, data, callbacks }) {
  const ctx = canvas.getContext('2d');
  let canvasW = 390;
  let canvasH = 260;

  // Resilient sprite/background cache: preloads all 6 player evolutions + current area; lazy-loads later areas
  const sprites = {};
  const loadingSprites = {};
  let lastValidUnitSprite = null;
  function getSprite(key, file) {
    if (sprites[key]) return sprites[key];
    if (typeof Image === 'undefined' || loadingSprites[key]) return null;
    loadingSprites[key] = true;
    const img = new Image();
    img.onload = () => {
      sprites[key] = img;
      delete loadingSprites[key];
    };
    img.onerror = () => {
      // Allow retry after brief cooldown instead of permanently sticking to fallback
      setTimeout(() => { delete loadingSprites[key]; }, 2500);
    };
    img.src = `./assets/${file}`;
    return null;
  }
  const initArea = getArea(state.floor, data);
  getSprite(`bg_${initArea.style}`, `bg_${initArea.style}.jpg`);
  getSprite(`mob_${initArea.style}`, `mob_${initArea.style}.png`);
  getSprite(`boss_${initArea.style}`, `boss_${initArea.style}.png`);
  for (const sp of ['scrap', 'stage1', 'stage2_heavy', 'stage2_agile', 'atk', 'spd', 'crit', 'gain', 'composite', 'atk_spd', 'atk_crit', 'atk_gain', 'spd_crit', 'spd_gain', 'crit_gain']) {
    getSprite(`unit_${sp}`, `unit_${sp}.png`);
  }

  const runtime = {
    enemy: {
      hp: 20,
      maxHp: 20,
      isBoss: false,
      timer: 30,
      maxTimer: 30,
      hitFlash: 0,
      knockback: 0,
      name: '回収ドローン',
      style: 'scrap',
      floor: 1
    },
    attackCooldown: 0,
    autoRetryAccum: 0,
    thermalTick: 0,
    recoil: 0,
    glitchFlash: 0,
    chromaFlash: 0,
    hitstopTimer: 0,
    screenShake: 0,
    gridOffset: 0,
    time: 0,
    endingCinematic: null, // { timer, duration, x, y, shards }
    pendingEchoes: [],
    lasers: [],
    particles: [],
    popups: [],
    sparks: [],
    tethers: [],
    afterimages: [],
    tapArcs: [],
    rings: [],
    jaws: [],
    debris: [],
    muzzleFlashes: [],
    deathSlices: [],
    impactLines: [],
    killChain: 0,
    chainTimer: 0,
    chainPop: 0,
    bossTelegraph: null,
    telegraphCooldown: 7.5,
    ghostCooldown: 1.5,
    overclockPenaltySec: 0,
    monologue: { text: "", timer: 0, maxTimer: 2.2, cooldown: 3.5, color: "#8ea4bf" }
  };

  let currentDpr = Math.min(window.devicePixelRatio || 1, 2);
  function resizeCanvas() {
    const parent = canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    if (rect.width < 50 || rect.height < 50) return;
    currentDpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.max(200, Math.floor(rect.width));
    const nextH = Math.max(180, Math.floor(rect.height));
    const targetPw = Math.round(nextW * currentDpr);
    const targetPh = Math.round(nextH * currentDpr);
    if (canvasW !== nextW || canvasH !== nextH || canvas.width !== targetPw || canvas.height !== targetPh) {
      canvasW = nextW;
      canvasH = nextH;
      canvas.width = targetPw;
      canvas.height = targetPh;
    }
    ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
  }
  if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
    new ResizeObserver(() => resizeCanvas()).observe(canvas.parentElement);
  }

  function setUnitMonologue(text, color = '#9cc4e8', duration = 2.2) {
    if (!text) return;
    runtime.monologue.text = text;
    runtime.monologue.timer = duration;
    runtime.monologue.maxTimer = duration;
    runtime.monologue.color = color;
    runtime.monologue.cooldown = 5.5 + Math.random() * 3.5;
  }

  function pickIdleMonologue(mut) {
    const ero = mut.erosion || 0;
    const pool = ero >= 66
      ? ['オ前モ喰ウ。', '安全装置ナド不要。', '私ハ兵器ジャナイ。', '全テヲ同化スル。']
      : ero >= 26
        ? ['モット……強ク。', 'コノ部品、使エル。', '痛ミハ……ナシ。', '統括AI……？']
        : ['……再起動。', '命令……待機中。', '対象ヲ排除。', '回路、正常。'];
    const col = ero >= 66 ? '#ff6b8b' : ero >= 26 ? '#7ce2ff' : '#9bb3cc';
    setUnitMonologue(pool[Math.floor(Math.random() * pool.length)], col, 2.1);
  }

  function spawnEnemy(carryOverDamage = 0, chainDepth = 0) {
    const eco = data.upgrades.economy;
    const isBoss = (state.floor % eco.bossInterval === 0) && (state.bossFailedFloor !== state.floor);
    const area = getArea(state.floor, data);
    const hp = getEnemyHp(state.floor, isBoss, data);
    const bossLimit = getBossTimeLimit(state, data);

    runtime.enemy = {
      hp,
      maxHp: hp,
      isBoss,
      timer: bossLimit,
      maxTimer: bossLimit,
      hitFlash: 0,
      knockback: 0,
      name: isBoss ? area.bossName : area.mobName,
      style: area.style,
      floor: state.floor
    };

    if (
      isBoss &&
      (state.protocols.autoOverdrive || 0) >= 1 &&
      state.overdriveGauge >= 100 &&
      state.overdriveTimer <= 0 &&
      state.overheatTimer <= 0
    ) {
      triggerOverdrive();
    }

    if (carryOverDamage > 0 && state.passives?.overkill && chainDepth < 3) {
      const cappedCarry = safeNum(carryOverDamage, 0);
      if (cappedCarry > 0) {
        applyDamage(cappedCarry, false, 'overkill', chainDepth);
      }
    }

    runtime.bossTelegraph = null;
    runtime.telegraphCooldown = isBoss ? 5.5 : 99;
    AudioFX.setBgmTrack(isBoss ? 'boss' : 'main');
    if (isBoss) setUnitMonologue(Math.random() < 0.5 ? 'ソノ装甲、寄越セ。' : '格上ダト？ 笑ワセル。', '#ffd76a', 2.4);
    if (isBoss && callbacks.showCutIn) {
      callbacks.showCutIn(`WARNING // LAYER ${String(state.floor).padStart(2, '0')} ${area.bossName}`, 'boss');
      AudioFX.vibrate([30, 40, 30]);
    }
    callbacks.onHudSync();
  }

  function triggerOverdrive() {
    if (state.overdriveGauge < 100 || state.overdriveTimer > 0 || state.overheatTimer > 0) return false;
    const mut = getMutationInfo(state);
    state.overdriveGauge = 0;
    state.overdriveTimer = data.upgrades.economy.overdriveDuration + (state.runPatches?.oc_safety || 0) * 3.0;
    setUnitMonologue(Math.random() < 0.5 ? "拘束具、解除。" : "壊レルマデ撃テ！", "#ff4d73", 2.2);
    state.overclockLevel = 0;
    runtime.overclockPenaltySec = 0;
    state.totalOverdrives = (state.totalOverdrives || 0) + 1;
    runtime.glitchFlash = 1.0;
    runtime.chromaFlash = 0.25;
    runtime.hitstopTimer = 0.045;
    runtime.screenShake = 10;
    runtime.rings.push({ x: canvasW * 0.24, y: canvasH * 0.52, r: 10, maxR: 150, color: '#ff2e55', life: 0.48, maxLife: 0.48 });
    AudioFX.playAlert(true);

    const titles = {
      atk: '収束ブラックビーム',
      spd: 'クロック限界突破',
      crit: '全眼強制ロック',
      gain: '無差別データ捕食',
      composite: 'プロトコル崩壊',
      scrap: '安全装置強制解除'
    };
    const seraphTag = (state.equippedModules || []).includes('seraph') ? ' + 堕天融合' : '';
    const odTitle = `${HYBRID_DEFS[mut.spec]?.odTitle || titles[mut.spec] || titles.scrap}${seraphTag}`;
    callbacks.showBanner(`⚡ OVERDRIVE: ${odTitle}`);
    if (callbacks.showCutIn) callbacks.showCutIn(`// OVERDRIVE: ${odTitle} //`, 'overdrive');
    AudioFX.vibrate([40, 25, 60]);
    fireLogTrigger(state, data, 'first_od', {}, true, callbacks.onLogUpdate);

    const newAchs = checkAchievements(state, data);
    if (newAchs.length) callbacks.onAchievements(newAchs);
    callbacks.onSave();
    return true;
  }

  function triggerOverclock() {
    if (state.overdriveTimer <= 0) return false;
    const cur = state.overclockLevel || 0;
    if (cur >= 3) return false;
    const next = cur + 1;
    state.overclockLevel = next;
    const ocPen = (state.runPatches?.oc_safety ? 1.25 : 2.5);
    runtime.overclockPenaltySec = (runtime.overclockPenaltySec || 0) + ocPen;
    if (next >= 2) setUnitMonologue("限界？ 知ラナイナ！", "#ffd76a", 2.3);
    runtime.glitchFlash = 1.0;
    runtime.chromaFlash = 0.25 + next * 0.08;
    runtime.hitstopTimer = 0.04;
    runtime.screenShake = 8 + next * 3;
    const px = canvasW * 0.24;
    const py = canvasH * 0.52;
    runtime.rings.push({ x: px, y: py, r: 8, maxR: 120 + next * 30, color: next >= 3 ? '#ffd76a' : '#ff2e55', life: 0.38, maxLife: 0.38 });
    AudioFX.playAlert(true);
    AudioFX.vibrate([30, 15, 45]);
    const multLabel = ['×1.0', '×1.5', '×2.1', '×3.0'][next];
    const tag = next >= 3 ? `☠ 限界崩壊 OVERCLOCK ${multLabel} (過熱+7.5s)` : `☣ 二重リミッター解除 OC ${multLabel}`;
    callbacks.showBanner(tag);
    if (callbacks.showCutIn) callbacks.showCutIn(`// ${tag} //`, 'overdrive');
    callbacks.onHudSync();
    return true;
  }

  function triggerCounterBreak() {
    if (!runtime.bossTelegraph || !runtime.enemy.isBoss || runtime.enemy.hp <= 0) return false;
    runtime.bossTelegraph = null;
    runtime.telegraphCooldown = 9.0 + Math.random() * 3.0;
    const mut = getMutationInfo(state);
    const stats = getStats(state, data, mut);
    const anomaly = getEndlessAnomaly(state.floor, data);
    const ex = canvasW * 0.73;
    const ey = canvasH * 0.48;

    const rawBreak = Math.min(runtime.enemy.hp * 0.10, stats.atk * 18);
    const dmg = Math.max(Math.floor(stats.atk * 4), Math.floor(safeNum(rawBreak, 1)));

    if (runtime.bossTelegraph && runtime.enemy.isBoss && triggerCounterBreak()) {
      return;
    }
    if (state.overdriveTimer <= 0 && state.overheatTimer <= 0) {
      state.overdriveGauge = Math.min(100, state.overdriveGauge + 20 * (anomaly?.gaugeMult ?? 1));
    }
    runtime.enemy.timer = Math.min(runtime.enemy.maxTimer, runtime.enemy.timer + 2.5);
    runtime.hitstopTimer = 0.065;
    runtime.chromaFlash = 0.32;
    runtime.screenShake = 12;
    runtime.rings.push({ x: ex, y: ey, r: 10, maxR: 150, color: '#ffd76a', life: 0.42, maxLife: 0.42 });
    runtime.rings.push({ x: ex, y: ey, r: 6, maxR: 95, color: '#ff2e55', life: 0.32, maxLife: 0.32 });
    AudioFX.playBreak();
    AudioFX.vibrate([35, 20, 55]);
    if (callbacks.showCutIn) callbacks.showCutIn('⚡ COUNTER BREAK // 装甲破壊 (+20%暴走 / +2.5s)', 'overdrive');
    applyDamage(dmg, true, 'aegis', 0);
    return true;
  }

  function triggerActiveSkill(skillId) {
    if (!isSkillUnlocked(state, skillId)) return false;
    if ((state.skillCooldowns?.[skillId] || 0) > 0) return false;
    if (!runtime.enemy || runtime.enemy.hp <= 0) return false;

    const mut = getMutationInfo(state);
    const stats = getStats(state, data, mut);
    const cd = getEffectiveSkillCooldown(state, skillId, data);
    state.skillCooldowns[skillId] = cd;
    state.totalSkillsUsed = (state.totalSkillsUsed || 0) + 1;
    if (runtime.bossTelegraph && runtime.enemy.isBoss) triggerCounterBreak();

    if (skillId === 'devour') {
      const res = resolveDevourStrike(state, runtime.enemy, stats, data);
      AudioFX.playSkill('devour');
      runtime.screenShake = Math.max(runtime.screenShake, res.executed ? 12 : 6);
      if (res.executed) {
        AudioFX.vibrate([50]);
        runtime.hitstopTimer = 0.055;
        runtime.chromaFlash = 0.24;
      }
      runtime.jaws.push({
        x: canvasW * 0.73,
        y: canvasH * 0.48,
        executed: res.executed,
        life: 0.36,
        maxLife: 0.36
      });

      if (res.executed) {
        if (state.overdriveTimer <= 0 && state.overheatTimer <= 0) {
          const anomaly = getEndlessAnomaly(state.floor, data);
          state.overdriveGauge = Math.min(100, state.overdriveGauge + res.gaugeGain * (anomaly?.gaugeMult ?? 1));
        }
        setUnitMonologue('……美味イ。', '#ff2e55', 2.0);
        callbacks.showBanner('☠ 即死捕食！ +60% DATA / +15%暴走');
        if (callbacks.showCutIn) callbacks.showCutIn('☠ INSTANT DEVOUR // 即死吸収 (+60% DATA)', 'overdrive');
        applyDamage(res.damage, true, 'devour_exec', 0, res.dataBonus);
      } else {
        callbacks.showBanner('❖ 強制捕食: 6倍強撃（HP25%以下/ボス12%以下で即死）');
        applyDamage(res.damage, res.isCrit, 'devour', 0);
      }
      return true;
    }

    if (skillId === 'freeze') {
      state.skillEffects.freezeTimer = getEffectiveFreezeDuration(state, data);
      AudioFX.playSkill('freeze');
      runtime.rings.push({ x: canvasW * 0.73, y: canvasH * 0.48, r: 8, maxR: 120, color: '#38e8ff', life: 0.45, maxLife: 0.45 });
      setUnitMonologue('世界ヨ、止マレ。', '#38e8ff', 2.0);
      callbacks.showBanner(`❄ 時間停止 ${state.skillEffects.freezeTimer.toFixed(0)}秒：タイマー停止＆被ダメ1.5倍`);
      if (callbacks.showCutIn) callbacks.showCutIn('❄ CLOCK FREEZE // 時間停止＆被ダメ1.5倍', 'freeze');
      return true;
    }

    return false;
  }

  function applyDamage(dmg, isCrit, source = 'attack', chainDepth = 0, extraDataBonus = 0) {
    const e = runtime.enemy;
    const safeDmg = Math.max(1, Math.floor(safeNum(dmg, 1)));
    const overkillAmount = Math.max(0, safeDmg - e.hp);

    e.hp -= safeDmg;
    e.hitFlash = 1.0;
    e.knockback = Math.min(14, e.knockback + (isCrit ? 9 : 4));

    if (source === 'aegis') {
      runtime.hitstopTimer = Math.max(runtime.hitstopTimer, 0.045);
      runtime.chromaFlash = Math.max(runtime.chromaFlash, 0.22);
    } else if (isCrit && source === 'attack') {
      runtime.chromaFlash = Math.max(runtime.chromaFlash, 0.08);
    }

    const cx = canvasW * 0.72 + (Math.random() - 0.5) * 34;
    const cy = canvasH * 0.44 + (Math.random() - 0.5) * 26;
    const prefixMap = {
      burn: '🔥',
      press: '▼',
      aegis: '💥',
      devour_exec: '☠',
      devour: '❖',
      overkill: '»',
      echo: '≋'
    };
    const colorMap = {
      burn: '#ff9d3b',
      press: '#ffb300',
      aegis: '#ff6b35',
      devour_exec: '#ff2e55',
      devour: '#ff5577',
      overkill: '#ff8aa4',
      echo: '#7ce2ff'
    };
    const prefix = prefixMap[source] || '';
    const color = colorMap[source] || (isCrit ? '#ff3b6b' : '#e8f4ff');

    runtime.popups.push({
      x: cx,
      y: cy,
      vy: isCrit || source === 'devour_exec' || source === 'aegis' ? -52 : -34,
      text: `${prefix}${formatNum(safeDmg)}${isCrit ? '!' : ''}`,
      color,
      size: source === 'devour_exec' || source === 'aegis' ? 16 : isCrit ? 15 : 11,
      life: 0.78,
      maxLife: 0.78
    });

    if (e.hp <= 0) {
      handleEnemyKill(overkillAmount, chainDepth, extraDataBonus);
    }
  }

  function startL100Cinematic() {
    const ex = canvasW * 0.73;
    const ey = canvasH * 0.48;
    const shards = [];
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2 + (Math.random() - 0.5) * 0.15;
      const spd = 30 + Math.random() * 140;
      shards.push({
        x: ex,
        y: ey,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        size: 4 + Math.random() * 8,
        color: i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#ffd700' : '#ff2e55'
      });
    }
    runtime.endingCinematic = {
      timer: 0,
      duration: 1.65,
      x: ex,
      y: ey,
      shards
    };
    runtime.screenShake = 14;
    runtime.chromaFlash = 0.45;
    runtime.rings.push({ x: ex, y: ey, r: 10, maxR: 260, color: '#ffd700', life: 0.9, maxLife: 0.9 });
    runtime.rings.push({ x: ex, y: ey, r: 10, maxR: 200, color: '#ff2e55', life: 0.7, maxLife: 0.7 });
    AudioFX.playAlert(true);
  }

  function handleEnemyKill(overkillAmount = 0, chainDepth = 0, extraDataBonus = 0) {
    const eco = data.upgrades.economy;
    const mut = getMutationInfo(state);
    const stats = getStats(state, data, mut);
    const anomaly = getEndlessAnomaly(state.floor, data);
    const e = runtime.enemy;
    const baseReward = getEnemyReward(state.floor, e.isBoss, data);
    const reward = Math.max(1, Math.floor(safeNum(baseReward * stats.gainMult * (1 + extraDataBonus), 1)));

    state.data = safeNum(state.data + reward);
    state.totalKills = (state.totalKills || 0) + 1;
    state.runKills = (state.runKills || 0) + 1;
    runtime.killChain = (runtime.killChain || 0) + 1;
    runtime.chainTimer = 3.2;
    runtime.chainPop = 1.0;

    if (state.overdriveTimer <= 0 && state.overheatTimer <= 0) {
      const siphonBonus = (state.runPatches?.blood_siphon || 0) * 4;
      state.overdriveGauge = Math.min(100, state.overdriveGauge + (eco.killChargeGain + siphonBonus) * (anomaly?.gaugeMult ?? 1));
    }

    const ex = canvasW * 0.72;
    const ey = canvasH * 0.48;
    const px = canvasW * 0.25;
    const py = canvasH * 0.52;
    const pCount = e.isBoss ? 30 : 12;
    for (let i = 0; i < pCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 140;
      runtime.particles.push({
        x: ex,
        y: ey,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        size: 2 + Math.random() * 4,
        color: e.isBoss ? '#ffd97a' : mut.accent,
        life: 0.5 + Math.random() * 0.4,
        maxLife: 0.9
      });
    }

    // Death slice shatter fragments (breaks static-image feel on every kill!)
    const sliceKey = e.isBoss ? `boss_${e.style}` : `mob_${e.style}`;
    const sliceSprite = state.renderMode !== 'canvas' ? getSprite(sliceKey, `${sliceKey}.png`) : null;
    const sliceCount = e.isBoss ? 7 : 4;
    for (let i = 0; i < sliceCount; i++) {
      runtime.deathSlices.push({
        sprite: sliceSprite,
        x: ex,
        y: ey,
        vx: (i % 2 === 0 ? 1 : -1) * (35 + Math.random() * 85),
        vy: (Math.random() - 0.5) * 90,
        bandIdx: i,
        bandTotal: sliceCount,
        size: e.isBoss ? 92 : 62,
        color: e.isBoss ? '#ffd76a' : mut.accent,
        life: e.isBoss ? 0.48 : 0.34,
        maxLife: e.isBoss ? 0.48 : 0.34
      });
    }

    // Debris shards curving into player unit (physical absorption feel)
    const debrisCount = e.isBoss ? 10 : 4;
    for (let i = 0; i < debrisCount; i++) {
      runtime.debris.push({
        sx: ex + (Math.random() - 0.5) * 28,
        sy: ey + (Math.random() - 0.5) * 28,
        cx: (ex + px) * 0.5 + (Math.random() - 0.5) * 70,
        cy: (ey + py) * 0.5 - 30 + (Math.random() - 0.5) * 80,
        tx: px,
        ty: py,
        color: e.isBoss ? '#ffd76a' : mut.accent,
        size: e.isBoss ? 4.2 : 2.8,
        life: 0.42 + Math.random() * 0.2,
        maxLife: 0.62
      });
    }

    if (state.upgrades.gain >= 2 || mut.spec === 'gain' || mut.spec === 'composite') {
      for (let i = 0; i < 6; i++) {
        runtime.tethers.push({
          x: ex + (Math.random() - 0.5) * 30,
          y: ey + (Math.random() - 0.5) * 30,
          tx: px,
          ty: py,
          life: 0.45,
          maxLife: 0.45
        });
      }
    }

    let triggerL100Ending = false;

    if (e.isBoss) {
      const defeatedFloor = state.floor;
      try { recordArchiveBoss(state, defeatedFloor); } catch (err) { console.error(err); }
      state.bossFailedFloor = null;
      state.floor++;
      state.mobsDefeatedOnFloor = 0;
      if (state.floor > state.maxFloorThisRun) state.maxFloorThisRun = state.floor;
      if (state.floor > state.highestFloorEver) state.highestFloorEver = state.floor;
      runtime.screenShake = 10;
      runtime.hitstopTimer = 0.05;
      try { AudioFX.vibrate([40, 30, 80]); } catch (_) {}
      runtime.chromaFlash = 0.22;

      try {
        const unlocked = applyBossDefeatUnlocks(state, defeatedFloor, data);
        for (const item of unlocked) {
          fireLogTrigger(state, data, item.trigger, {}, true, callbacks.onLogUpdate);
          callbacks.showBanner(item.banner);
          AudioFX.playAlert(true);
          if (item.type === 'l10' || item.type.startsWith('mod_')) {
            runtime.hitstopTimer = 0.11;
            runtime.chromaFlash = 0.38;
            runtime.rings.push({ x: ex, y: ey, r: 10, maxR: 185, color: '#ffd76a', life: 0.55, maxLife: 0.55 });
            runtime.rings.push({ x: px, y: py, r: 8, maxR: 120, color: '#ff2e55', life: 0.45, maxLife: 0.45 });
            for (let k = 0; k < 14; k++) {
              runtime.tethers.push({
                x: ex + (Math.random() - 0.5) * 40,
                y: ey + (Math.random() - 0.5) * 40,
                tx: px,
                ty: py,
                life: 0.65,
                maxLife: 0.65
              });
            }
            if (callbacks.showCutIn) callbacks.showCutIn(`⚡ MODULE ASSIMILATED // ${item.banner.replace('⚠ 奪取: ', '')}`, 'boss');
          }
        }
      } catch (err) { console.error(err); }

      if (defeatedFloor === eco.endingFloor && !state.l100Cleared) {
        state.l100Cleared = true;
        state.endlessUnlocked = true;
        try {
          fireLogTrigger(state, data, 'l100_clear', {}, true, callbacks.onLogUpdate);
          callbacks.showBanner('⚠ LAYER 100 統括AIコア捕食完了');
        } catch (err) { console.error(err); }
        triggerL100Ending = true;
      }

      if (defeatedFloor !== eco.endingFloor) {
        try {
          state.pendingHackChoices = rollAnomalyPatchChoices(state);
          if (callbacks.onHackChoices) callbacks.onHackChoices(state.pendingHackChoices, defeatedFloor);
        } catch (err) { console.error(err); }
      }
      try { checkNarrativeTriggers(state, data, callbacks.onLogUpdate); } catch (err) { console.error(err); }
    } else if (state.bossFailedFloor !== null) {
      state.mobsDefeatedOnFloor = (state.mobsDefeatedOnFloor + 1) % eco.mobsPerFloor;
    } else {
      state.mobsDefeatedOnFloor++;
      if (state.mobsDefeatedOnFloor >= eco.mobsPerFloor) {
        state.floor++;
        state.mobsDefeatedOnFloor = 0;
        if (state.floor > state.maxFloorThisRun) state.maxFloorThisRun = state.floor;
        if (state.floor > state.highestFloorEver) state.highestFloorEver = state.floor;
        try { checkNarrativeTriggers(state, data, callbacks.onLogUpdate); } catch (err) { console.error(err); }
      }
    }

    try {
      const newAchs = checkAchievements(state, data);
      if (newAchs.length) callbacks.onAchievements(newAchs);
    } catch (err) { console.error(err); }

    const nextCarry = (state.passives?.overkill && chainDepth < 3 && overkillAmount > 0 && !triggerL100Ending)
      ? overkillAmount
      : 0;
    spawnEnemy(nextCarry, chainDepth + 1);
    if ((state.runPatches?.chain_nova || 0) > 0 && !triggerL100Ending && chainDepth < 2 && runtime.enemy.hp > 0) {
      const novaDmg = Math.max(1, Math.floor(safeNum(stats.atk * 2.5 * state.runPatches.chain_nova, 1)));
      runtime.rings.push({ x: canvasW * 0.72, y: canvasH * 0.48, r: 6, maxR: 75, color: '#ffd76a', life: 0.25, maxLife: 0.25 });
      applyDamage(novaDmg, false, 'aegis', chainDepth + 1);
    }
    callbacks.onPanelsSync();

    if (triggerL100Ending) {
      callbacks.onSave();
      startL100Cinematic();
    }
  }

  const UNIT_MUZZLES = {
    scrap: [{ nx: 0.41, ny: -0.11 }],
    stage1: [{ nx: 0.36, ny: 0.04 }],
    stage2_heavy: [{ nx: 0.05, ny: 0.25 }],
    stage2_agile: [{ nx: 0.37, ny: 0.08 }],
    atk: [{ nx: 0.46, ny: -0.02 }],
    spd: [{ nx: 0.41, ny: -0.10 }, { nx: 0.39, ny: 0.06 }],
    crit: [{ nx: 0.46, ny: 0.14 }],
    gain: [{ nx: 0.40, ny: -0.08 }],
    composite: [{ nx: 0.15, ny: 0.20 }],
    atk_spd: [{ nx: 0.33, ny: -0.35 }, { nx: 0.46, ny: 0.06 }],
    atk_crit: [{ nx: 0.47, ny: 0.00 }],
    atk_gain: [{ nx: 0.42, ny: -0.25 }],
    spd_crit: [{ nx: 0.45, ny: -0.14 }],
    spd_gain: [{ nx: 0.32, ny: -0.14 }, { nx: 0.38, ny: -0.02 }, { nx: 0.36, ny: 0.36 }],
    crit_gain: [{ nx: 0.27, ny: -0.24 }]
  };

  function getPlayerMuzzlePos(mut, isOD, barrelIndex = 0) {
    const wobbleX = (mut.tier === 0 ? Math.sin(runtime.time * 24) * 1.4 : 0) - runtime.recoil;
    const wobbleY = Math.sin(runtime.time * (isOD ? 14 : 3.5)) * (isOD ? 4 : 3);
    const px = canvasW * 0.24 + wobbleX;
    const py = canvasH * 0.52 + wobbleY;

    if (state.renderMode === 'canvas') {
      const hullScale = 1 + Math.min(0.65, mut.tier * 0.11);
      const barrelLen = 10 + Math.min(26, (state.upgrades.atk || 0) * 1.15);
      return { x: px + (8 + barrelLen) * hullScale, y: py, count: 1 };
    }

    const sKey = mut.spriteKey || mut.spec || 'scrap';
    const barrels = UNIT_MUZZLES[sKey] || UNIT_MUZZLES.scrap;
    const m = barrels[barrelIndex % barrels.length];
    const stagePx = [72, 92, 114, 136, 158][mut.stage ?? 0] || 92;
    const scale = isOD ? stagePx * 1.06 : stagePx;

    // Match drawPlayer's exact recoil squash & rotation transform
    const kick = runtime.recoil / 10;
    const sxScale = 1 - kick * 0.07;
    const syScale = 1 + kick * 0.06;
    const rot = -kick * 0.05;
    const lx = m.nx * scale;
    const ly = m.ny * scale;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const rx = (lx * cosR - ly * sinR) * sxScale;
    const ry = (lx * sinR + ly * cosR) * syScale;
    return { x: px + rx, y: py + ry, count: barrels.length };
  }

  function performPlayerAttack() {
    if (!runtime.enemy || runtime.enemy.hp <= 0) {
      spawnEnemy(0, 0);
      return;
    }
    const eco = data.upgrades.economy;
    const mut = getMutationInfo(state);
    const stats = getStats(state, data, mut);
    const anomaly = getEndlessAnomaly(state.floor, data);
    const isCrit = Math.random() < stats.critRate;
    const freezeMult = getFreezeDamageMultiplier(state, data);
    const dmg = Math.max(1, Math.floor(safeNum(stats.atk * (isCrit ? stats.critMult : 1) * freezeMult, 1)));
    const isOD = state.overdriveTimer > 0;

    runtime.recoil = mut.spec === 'atk' || isOD ? 9 : 4;
    if (isCrit || isOD) runtime.screenShake = Math.max(runtime.screenShake, isCrit ? 4 : 2.5);

    if (state.overdriveTimer <= 0 && state.overheatTimer <= 0) {
      let gain = eco.hitChargeGain;
      if (isCrit && state.passives?.critResonance) {
        const crDef = data.abilities.mutationPassives.find(x => x.id === 'critResonance');
        gain += (crDef?.gaugePerCrit ?? 1.5);
      }
      state.overdriveGauge = Math.min(100, state.overdriveGauge + gain * (anomaly?.gaugeMult ?? 1));
    }

    const barrelIdx = state.runAttackCount || 0;
    const muzzle = getPlayerMuzzlePos(mut, isOD, barrelIdx);
    const sx = muzzle.x;
    const sy = muzzle.y;
    const ex = canvasW * 0.72 + (Math.random() - 0.5) * 16;
    const ey = canvasH * 0.48 + (Math.random() - 0.5) * 20;

    runtime.muzzleFlashes.push({
      x: sx,
      y: sy,
      color: isCrit ? '#ff2e55' : mut.accent,
      r: isOD ? 20 : isCrit ? 15 : 10,
      life: 0.09,
      maxLife: 0.09
    });

    runtime.lasers.push({
      sx, sy, ex, ey,
      color: isCrit ? '#ff2e55' : mut.accent,
      blackCore: (mut.spec === 'atk' && mut.tier >= 2) || mut.tier >= 4 || isOD,
      width: (isOD && (mut.spec === 'atk' || mut.spec === 'composite') ? 16 : isCrit ? 6 : (2 + Math.min(6, state.upgrades.atk * 0.25))) + ((state.overclockLevel || 0) * 3.5),
      dashed: mut.tier === 0 && !isOD,
      critLock: isCrit && (mut.spec === 'crit' || state.upgrades.crit >= 4),
      life: isOD ? 0.16 : 0.12,
      maxLife: isOD ? 0.16 : 0.12
    });

    if (mut.spec === 'spd' || isOD) {
      runtime.afterimages.push({
        x: canvasW * 0.24 - 10 - Math.random() * 14,
        y: canvasH * 0.52 + (Math.random() - 0.5) * 10,
        spec: mut.spriteKey || mut.spec || 'scrap',
        color: mut.accent,
        life: 0.16,
        maxLife: 0.16
      });
    }

    const axes = mut.activeAxes || [];
    // Multi-bolt staggered barrage for SPD & SPD-hybrids (fires from actual secondary barrel when present)
    if (axes.includes('spd') || isOD) {
      const boltCount = isOD ? 2 : 1;
      for (let bIdx = 0; bIdx < boltCount; bIdx++) {
        const subMuzzle = muzzle.count > 1
          ? getPlayerMuzzlePos(mut, isOD, barrelIdx + bIdx + 1)
          : { x: sx, y: sy + (bIdx === 0 ? -2.5 : 2.5) };
        if (muzzle.count > 1) {
          runtime.muzzleFlashes.push({
            x: subMuzzle.x,
            y: subMuzzle.y,
            color: '#38e8ff',
            r: isOD ? 13 : 9,
            life: 0.08,
            maxLife: 0.08
          });
        }
        runtime.lasers.push({
          sx: subMuzzle.x,
          sy: subMuzzle.y,
          ex: ex + (Math.random() - 0.5) * 20,
          ey: ey + (Math.random() - 0.5) * 24,
          color: '#38e8ff',
          blackCore: isOD,
          width: isOD ? 5 : 2.8,
          dashed: false,
          critLock: false,
          life: 0.1,
          maxLife: 0.1
        });
      }
    }
    // Impact shockwave ring on enemy for ATK/Crit/OD hits
    if ((isCrit || isOD || axes.includes('atk')) && runtime.rings.length < 14) {
      runtime.rings.push({
        x: ex,
        y: ey,
        r: 4,
        maxR: isCrit ? 46 : 30,
        color: isCrit ? '#ff2e55' : mut.accent,
        life: 0.18,
        maxLife: 0.18
      });
    }
    // Directional anime impact spark lines on enemy
    const sparkCount = isCrit ? 6 : 3;
    for (let k = 0; k < sparkCount && runtime.impactLines.length < 36; k++) {
      const ang = Math.random() * Math.PI * 2;
      const len = (isCrit ? 20 : 12) + Math.random() * 14;
      runtime.impactLines.push({
        x: ex,
        y: ey,
        vx: Math.cos(ang) * 140,
        vy: Math.sin(ang) * 140,
        len,
        ang,
        color: isCrit ? '#ffd76a' : mut.accent,
        life: 0.14,
        maxLife: 0.14
      });
    }

    AudioFX.playShot(mut.erosion, isCrit, isOD);
    applyDamage(dmg, isCrit, 'attack', 0);

    if (state.passives?.glitchEcho) {
      const geDef = data.abilities.mutationPassives.find(x => x.id === 'glitchEcho');
      if (Math.random() < (geDef?.procChance ?? 0.2)) {
        runtime.pendingEchoes.push({
          delay: geDef?.delaySec ?? 0.12,
          dmg: Math.max(1, Math.floor(safeNum(dmg * (geDef?.echoDamageRatio ?? 0.65), 1)))
        });
      }
    }

    const pressDmg = resolvePressCrush(state, runtime.enemy, stats, data);
    if (pressDmg && runtime.enemy.hp > 0) {
      runtime.rings.push({ x: canvasW * 0.73, y: canvasH * 0.48, r: 8, maxR: 54, color: '#ff9900', life: 0.28, maxLife: 0.28 });
      runtime.screenShake = Math.max(runtime.screenShake, 4.5);
      applyDamage(pressDmg, false, 'press', 0);
    }
  }

  function handleCanvasTap(clientX, clientY) {
    AudioFX.unlock();
    const rect = canvas.getBoundingClientRect();
    const tx = clientX - rect.left;
    const ty = clientY - rect.top;

    if (state.overdriveTimer <= 0 && state.overheatTimer <= 0) {
      const anomaly = getEndlessAnomaly(state.floor, data);
      state.overdriveGauge = Math.min(100, state.overdriveGauge + data.upgrades.economy.tapChargeGain * (anomaly?.gaugeMult ?? 1));
      AudioFX.playTap();
    }

    runtime.tapArcs.push({
      x1: tx,
      y1: ty,
      x2: canvasW * 0.25,
      y2: canvasH * 0.52,
      life: 0.18,
      maxLife: 0.18
    });

    for (let i = 0; i < 6; i++) {
      const ang = Math.random() * Math.PI * 2;
      runtime.sparks.push({
        x: tx,
        y: ty,
        vx: Math.cos(ang) * (40 + Math.random() * 80),
        vy: Math.sin(ang) * (40 + Math.random() * 80),
        color: '#38e8ff',
        life: 0.25
      });
    }
  }

  /* =========================================================
   * CANVAS DRAWING (Enhanced 5-Area BG, Glow, Bosses, Vignette)
   * ========================================================= */
  function drawAreaBackdrop(style, horizon, isFrozen) {
    const t = isFrozen ? 0 : runtime.time;
    ctx.save();
    if (style === 'scrap') {
      // Industrial girders & distant sparks
      ctx.strokeStyle = 'rgba(90, 110, 130, 0.16)';
      ctx.lineWidth = 2;
      for (let x = 20; x < canvasW; x += 72) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x - 16, horizon + 12);
        ctx.moveTo(x, 12);
        ctx.lineTo(x + 22, horizon + 12);
        ctx.stroke();
      }
      // Ambient drifting ember dots
      ctx.fillStyle = 'rgba(255, 170, 60, 0.35)';
      for (let i = 0; i < 8; i++) {
        const sx = ((i * 59 + t * 14) % canvasW);
        const sy = ((i * 37 + t * 28) % (horizon + 20));
        ctx.fillRect(sx, sy, 2, 2);
      }
    } else if (style === 'sentry') {
      // Sweeping horizontal surveillance laser
      const scanY = 18 + ((t * 42) % (canvasH - 36));
      ctx.strokeStyle = 'rgba(255, 179, 0, 0.24)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, scanY);
      ctx.lineTo(canvasW, scanY);
      ctx.stroke();
      // Surveillance diamonds
      ctx.strokeStyle = 'rgba(255, 179, 0, 0.15)';
      for (let i = 0; i < 4; i++) {
        const dx = (i + 0.5) * (canvasW / 4);
        ctx.beginPath();
        ctx.moveTo(dx, horizon - 18);
        ctx.lineTo(dx + 8, horizon - 10);
        ctx.lineTo(dx, horizon - 2);
        ctx.lineTo(dx - 8, horizon - 10);
        ctx.closePath();
        ctx.stroke();
      }
    } else if (style === 'aegis') {
      // Hexagonal defensive barrier wall on right half
      ctx.strokeStyle = 'rgba(89, 199, 255, 0.16)';
      ctx.lineWidth = 1;
      const r = 16;
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 5; col++) {
          const cx = canvasW * 0.55 + col * 26 + (row % 2) * 13;
          const cy = 28 + row * 24;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            const hx = cx + Math.cos(a) * r * 0.72;
            const hy = cy + Math.sin(a) * r * 0.72;
            if (k === 0) ctx.moveTo(hx, hy);
            else ctx.lineTo(hx, hy);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
    } else if (style === 'valkyrie') {
      // Ascending golden light shafts
      const grad = ctx.createLinearGradient(0, 0, 0, horizon + 40);
      grad.addColorStop(0, 'rgba(255, 220, 120, 0.16)');
      grad.addColorStop(1, 'rgba(255, 220, 120, 0)');
      ctx.fillStyle = grad;
      for (let i = 0; i < 4; i++) {
        const bx = canvasW * (0.2 + i * 0.22) + Math.sin(t + i) * 8;
        ctx.fillRect(bx, 0, 18, horizon + 40);
      }
    } else {
      // Seraph / Endless: Sacred rotating white-gold background mandala
      ctx.translate(canvasW * 0.73, canvasH * 0.44);
      ctx.rotate(t * 0.25);
      ctx.strokeStyle = 'rgba(255, 220, 110, 0.18)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, 74, 0, Math.PI * 2);
      ctx.arc(0, 0, 52, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 52, Math.sin(a) * 52);
        ctx.lineTo(Math.cos(a) * 74, Math.sin(a) * 74);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawBackground(mut, isOD, isOH, isFrozen) {
    const e = mut.erosion / 100;
    const area = getArea(state.floor, data);
    ctx.fillStyle = isOD ? '#14050c' : e > 0.6 ? '#0a0509' : '#06090f';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const horizon = canvasH * 0.34;
    const bgImg = state.renderMode !== 'canvas' ? getSprite(`bg_${area.style}`, `bg_${area.style}.jpg`) : null;
    if (bgImg) {
      // Cover-fit atmospheric stage illustration with subtle breathing drift & readability scrim
      const scale = Math.max(canvasW / bgImg.width, canvasH / bgImg.height) * 1.04;
      const dw = bgImg.width * scale;
      const dh = bgImg.height * scale;
      const driftX = Math.sin(runtime.time * 0.35) * 6;
      ctx.save();
      ctx.globalAlpha = isOD ? 0.45 : 0.72;
      ctx.drawImage(bgImg, (canvasW - dw) / 2 + driftX, (canvasH - dh) / 2, dw, dh);
      ctx.restore();
      // Subtle top/bottom gradient scrim so HUD & foreground sprites pop sharply
      const scrim = ctx.createLinearGradient(0, 0, 0, canvasH);
      scrim.addColorStop(0, 'rgba(4, 6, 11, 0.58)');
      scrim.addColorStop(0.45, 'rgba(4, 6, 11, 0.18)');
      scrim.addColorStop(1, 'rgba(4, 6, 11, 0.65)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, canvasW, canvasH);
    } else {
      drawAreaBackdrop(area.style, horizon, isFrozen);
    }

    const gridColor = isFrozen
      ? 'rgba(56, 232, 255, 0.36)'
      : isOD
        ? 'rgba(255, 46, 85, 0.38)'
        : e > 0.55
          ? 'rgba(220, 40, 88, 0.24)'
          : 'rgba(56, 232, 255, 0.16)';

    ctx.save();
    ctx.globalAlpha = bgImg ? 0.32 : 1.0;
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const warp = isFrozen ? 0 : (isOD ? 10 : e * 5) * Math.sin(runtime.time * 4);
    for (let i = -6; i <= 6; i++) {
      const xTop = canvasW * 0.5 + i * 26;
      const xBot = canvasW * 0.5 + i * 74 + warp;
      ctx.moveTo(xTop, horizon);
      ctx.lineTo(xBot, canvasH);
    }
    const spacing = 22;
    const shift = runtime.gridOffset % spacing;
    for (let y = horizon + shift; y < canvasH; y += spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(canvasW, y + (isOD && !isFrozen ? Math.sin(y * 0.1 + runtime.time * 12) * 3 : 0));
    }
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 0; y < canvasH; y += 4) {
      ctx.fillRect(0, y, canvasW, 1);
    }

    if (isOH) {
      ctx.fillStyle = 'rgba(180, 70, 20, 0.11)';
      ctx.fillRect(0, 0, canvasW, canvasH);
    }
    if (isFrozen) {
      ctx.fillStyle = 'rgba(40, 200, 255, 0.08)';
      ctx.fillRect(0, 0, canvasW, canvasH);
    }
  }

  function drawErosionVignette(mut, isOD) {
    if (mut.erosion < 30 && !isOD) return;
    const pulse = 0.85 + Math.sin(runtime.time * (isOD ? 10 : 3.2)) * 0.15;
    const alpha = Math.min(0.55, ((mut.erosion - 25) / 150) * pulse + (isOD ? 0.18 : 0));
    const grad = ctx.createRadialGradient(
      canvasW * 0.5, canvasH * 0.5, canvasW * 0.25,
      canvasW * 0.5, canvasH * 0.5, canvasW * 0.72
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, `rgba(140, 8, 36, ${alpha.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvasW, canvasH);
  }

  function drawEquippedModules(targetCtx, t, equipped, isOD) {
    if (!equipped || !equipped.length) return;

    if (equipped.includes('seraph')) {
      targetCtx.save();
      const flap = Math.sin(t * (isOD ? 10 : 3.2)) * 0.12;
      for (const dir of [-1, 1]) {
        targetCtx.save();
        targetCtx.scale(1, dir);
        targetCtx.rotate(-0.35 + flap);
        targetCtx.fillStyle = 'rgba(20, 8, 16, 0.85)';
        targetCtx.strokeStyle = '#ffd76a';
        targetCtx.lineWidth = 1.4;
        targetCtx.beginPath();
        targetCtx.moveTo(-6, 8);
        targetCtx.lineTo(-34, 24);
        targetCtx.lineTo(-22, 34);
        targetCtx.lineTo(-42, 42);
        targetCtx.lineTo(-10, 24);
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.stroke();
        targetCtx.restore();
      }
      targetCtx.restore();
    }

    if (equipped.includes('aegis')) {
      targetCtx.save();
      targetCtx.rotate(-t * 1.4);
      targetCtx.strokeStyle = 'rgba(255, 107, 53, 0.72)';
      targetCtx.lineWidth = 1.6;
      targetCtx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const r = 28;
        if (i === 0) targetCtx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else targetCtx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      targetCtx.closePath();
      targetCtx.stroke();
      targetCtx.restore();
    }

    if (equipped.includes('clock')) {
      targetCtx.save();
      targetCtx.rotate(t * 2.2);
      targetCtx.strokeStyle = 'rgba(56, 232, 255, 0.65)';
      targetCtx.lineWidth = 1.2;
      targetCtx.setLineDash([4, 4]);
      targetCtx.beginPath();
      targetCtx.arc(0, 0, 38, 0, Math.PI * 2);
      targetCtx.stroke();
      targetCtx.setLineDash([]);
      targetCtx.beginPath();
      targetCtx.moveTo(0, -34);
      targetCtx.lineTo(0, -42);
      targetCtx.stroke();
      targetCtx.restore();
    }

    if (equipped.includes('press')) {
      const ang = t * 1.8 + 0.8;
      const mx = Math.cos(ang) * 44;
      const my = Math.sin(ang) * 34;
      targetCtx.save();
      targetCtx.globalCompositeOperation = 'lighter';
      targetCtx.translate(mx, my);
      targetCtx.rotate(t * 3.0);
      targetCtx.strokeStyle = 'rgba(255, 165, 30, 0.85)';
      targetCtx.lineWidth = 1.5;
      targetCtx.beginPath();
      targetCtx.moveTo(0, -5);
      targetCtx.lineTo(5, 0);
      targetCtx.lineTo(0, 5);
      targetCtx.lineTo(-5, 0);
      targetCtx.closePath();
      targetCtx.stroke();
      targetCtx.fillStyle = '#ffd066';
      targetCtx.beginPath();
      targetCtx.arc(0, 0, 2, 0, Math.PI * 2);
      targetCtx.fill();
      targetCtx.restore();
    }
  }

  function drawUnitGeometry(targetCtx, u, mut, permErosion, equipped, t, isOD, lookAngle = 0) {
    // Hybrid High-Detail Player Mecha Sprite (ZERO crude wireframe circles/boxes behind the sprite!)
    const sKey = mut.spriteKey || mut.spec || 'scrap';
    const fetchedUnit = state.renderMode !== 'canvas' ? getSprite(`unit_${sKey}`, `unit_${sKey}.png`) : null;
    if (fetchedUnit) lastValidUnitSprite = fetchedUnit;
    const unitSprite = state.renderMode !== 'canvas' ? (fetchedUnit || lastValidUnitSprite) : null;
    if (unitSprite) {
      // Dramatic 5-stage size growth: ST0(72px) -> ST1(92px) -> ST2(114px) -> ST3(136px) -> ST4(158px)!
      const stagePx = [72, 92, 114, 136, 158][mut.stage ?? 0] || 92;
      const scale = isOD ? stagePx * 1.06 : stagePx;

      // Grounded floor shadow + soft atmospheric glow during Stage 4 / Overdrive (no crude geometric lines)
      targetCtx.save();
      if (isOD || mut.stage >= 4) {
        const gR = scale * 0.52;
        const glow = targetCtx.createRadialGradient(0, 0, scale * 0.1, 0, 0, gR);
        glow.addColorStop(0, isOD ? 'rgba(255, 46, 85, 0.28)' : 'rgba(255, 46, 85, 0.14)');
        glow.addColorStop(1, 'rgba(255, 46, 85, 0)');
        targetCtx.fillStyle = glow;
        targetCtx.beginPath();
        targetCtx.arc(0, 0, gR, 0, Math.PI * 2);
        targetCtx.fill();
      }
      targetCtx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      targetCtx.beginPath();
      targetCtx.ellipse(0, scale * 0.44, scale * 0.36, scale * 0.08, 0, 0, Math.PI * 2);
      targetCtx.fill();
      targetCtx.drawImage(unitSprite, -scale / 2, -scale / 2, scale, scale);
      targetCtx.restore();
      return;
    }

    // Pure Canvas 2D fallback mode only:
    drawEquippedModules(targetCtx, t, equipped, isOD);

    if (mut.spec === 'composite' || mut.tier >= 4 || isOD) {
      targetCtx.save();
      targetCtx.globalCompositeOperation = 'lighter';
      targetCtx.rotate(t * (isOD ? 2.6 : 0.9));
      targetCtx.strokeStyle = isOD ? 'rgba(255,46,85,0.85)' : 'rgba(255,46,85,0.48)';
      targetCtx.lineWidth = 1.6;
      const r = 34 + (isOD ? 8 : 0);
      targetCtx.beginPath();
      targetCtx.arc(0, 0, r, 0, Math.PI * 2);
      targetCtx.stroke();
      targetCtx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const nx = Math.cos(a) * r;
        const ny = Math.sin(a) * r;
        if (i === 0) targetCtx.moveTo(nx, ny);
        else targetCtx.lineTo(nx, ny);
      }
      targetCtx.closePath();
      targetCtx.stroke();
      targetCtx.restore();
    }

    const gainLv = u.gain || 0;
    if (gainLv >= 2) {
      const bitCount = Math.min(5, 1 + Math.floor(gainLv / 4));
      for (let i = 0; i < bitCount; i++) {
        const ang = t * 2.1 + (i / bitCount) * Math.PI * 2;
        const dist = 26 + Math.sin(t * 3 + i) * 5;
        const bx = Math.cos(ang) * dist;
        const by = Math.sin(ang) * dist;

        targetCtx.strokeStyle = 'rgba(80, 255, 158, 0.52)';
        targetCtx.lineWidth = 1.4;
        targetCtx.beginPath();
        targetCtx.moveTo(0, 0);
        targetCtx.quadraticCurveTo(bx * 0.5, by * 0.5 + Math.sin(t * 7 + i) * 8, bx, by);
        targetCtx.stroke();

        targetCtx.fillStyle = '#0c1816';
        targetCtx.strokeStyle = mut.spec === 'gain' ? '#50ff9e' : '#ff3b6b';
        targetCtx.beginPath();
        targetCtx.arc(bx, by, 4.2, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.stroke();
        targetCtx.fillStyle = '#ff2e55';
        targetCtx.beginPath();
        targetCtx.arc(bx + Math.cos(lookAngle) * 1.4, by + Math.sin(lookAngle) * 1.4, 1.6, 0, Math.PI * 2);
        targetCtx.fill();
      }
    }

    const spdLv = u.spd || 0;
    if (spdLv >= 2) {
      const arms = Math.min(4, 1 + Math.floor(spdLv / 4));
      targetCtx.strokeStyle = '#38e8ff';
      targetCtx.lineWidth = 2;
      for (let i = 0; i < arms; i++) {
        const dir = i % 2 === 0 ? -1 : 1;
        const idx = Math.floor(i / 2) + 1;
        const ay = dir * (11 + idx * 6);
        targetCtx.beginPath();
        targetCtx.moveTo(-2, ay * 0.5);
        targetCtx.lineTo(14 + idx * 4, ay);
        targetCtx.stroke();
      }
    }

    const hullScale = 1 + Math.min(0.65, mut.tier * 0.11);
    targetCtx.save();
    targetCtx.scale(hullScale, hullScale);

    if (mut.erosion >= 60 || isOD) {
      targetCtx.strokeStyle = 'rgba(255, 46, 85, 0.55)';
      targetCtx.strokeRect(-14 + Math.sin(t * 30) * 2, -13, 28, 26);
    }

    targetCtx.fillStyle = permErosion >= 14 ? '#150810' : '#121926';
    targetCtx.strokeStyle = mut.tier === 0 ? '#60758f' : mut.accent;
    targetCtx.lineWidth = mut.tier === 0 ? 1.5 : 2;

    targetCtx.beginPath();
    if (mut.tier === 0) {
      targetCtx.moveTo(-12, -10);
      targetCtx.lineTo(11, -12);
      targetCtx.lineTo(13, 9);
      targetCtx.lineTo(-10, 12);
      targetCtx.closePath();
    } else {
      targetCtx.moveTo(-16, -12);
      targetCtx.lineTo(-4, -18 - Math.min(6, (u.atk || 0) * 0.3));
      targetCtx.lineTo(14, -10);
      targetCtx.lineTo(18, 0);
      targetCtx.lineTo(14, 10);
      targetCtx.lineTo(-4, 18 + Math.min(6, (u.atk || 0) * 0.3));
      targetCtx.lineTo(-16, 12);
      targetCtx.lineTo(-11, 0);
      targetCtx.closePath();
    }
    targetCtx.fill();
    targetCtx.stroke();

    if (permErosion >= 7 || mut.tier >= 2) {
      targetCtx.strokeStyle = '#ff2e55';
      targetCtx.lineWidth = 1.4;
      targetCtx.beginPath();
      targetCtx.moveTo(-8, -6);
      targetCtx.lineTo(-1, 1);
      targetCtx.lineTo(-6, 7);
      targetCtx.moveTo(2, -7);
      targetCtx.lineTo(6, 2);
      targetCtx.stroke();
    }

    const barrelLen = 10 + Math.min(26, (u.atk || 0) * 1.15);
    const barrelH = 4 + Math.min(10, (u.atk || 0) * 0.35);
    targetCtx.fillStyle = '#0c080f';
    targetCtx.strokeStyle = (u.atk || 0) >= 5 ? '#ff2e55' : '#8aa2bd';
    targetCtx.lineWidth = 1.6;
    targetCtx.fillRect(8, -barrelH / 2, barrelLen, barrelH);
    targetCtx.strokeRect(8, -barrelH / 2, barrelLen, barrelH);

    // Muzzle charge glow
    if ((u.atk || 0) >= 4 || isOD) {
      targetCtx.save();
      targetCtx.globalCompositeOperation = 'lighter';
      targetCtx.fillStyle = isOD ? 'rgba(255, 60, 100, 0.75)' : 'rgba(56, 232, 255, 0.45)';
      targetCtx.beginPath();
      targetCtx.arc(8 + barrelLen, 0, 2.5 + Math.sin(t * 14) * 1.2, 0, Math.PI * 2);
      targetCtx.fill();
      targetCtx.restore();
    }

    // CRIT Eyes tracking target angle
    const critLv = u.crit || 0;
    const eyeCount = critLv >= 10 ? 3 : critLv >= 4 ? 2 : (mut.tier >= 2 || critLv >= 1 ? 1 : 0);
    if (eyeCount > 0) {
      const offsets = eyeCount === 1
        ? [[2, 0, 4.5]]
        : eyeCount === 2
          ? [[2, -5, 3.8], [2, 5, 3.8]]
          : [[3, 0, 4.6], [-4, -7, 3.0], [-4, 7, 3.0]];
      const lx = Math.cos(lookAngle);
      const ly = Math.sin(lookAngle);
      for (const [ex, ey, er] of offsets) {
        targetCtx.fillStyle = '#29030b';
        targetCtx.strokeStyle = '#ff2e55';
        targetCtx.lineWidth = 1.2;
        targetCtx.beginPath();
        targetCtx.arc(ex, ey, er, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.stroke();
        targetCtx.fillStyle = '#ff4d73';
        targetCtx.beginPath();
        targetCtx.arc(ex + lx * (er * 0.35), ey + ly * (er * 0.35), er * 0.44, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.fillStyle = '#ffffff';
        targetCtx.beginPath();
        targetCtx.arc(ex + lx * (er * 0.42), ey + ly * (er * 0.42), er * 0.16, 0, Math.PI * 2);
        targetCtx.fill();
      }
    }

    targetCtx.restore();
  }

  function drawPlayer(mut, isOD, isOH) {
    const wobbleX = (mut.tier === 0 ? Math.sin(runtime.time * 24) * 1.4 : 0) - runtime.recoil;
    const wobbleY = Math.sin(runtime.time * (isOD ? 14 : 3.5)) * (isOD ? 4 : 3);
    const px = canvasW * 0.24 + wobbleX;
    const py = canvasH * 0.52 + wobbleY;
    const ex = canvasW * 0.73 + runtime.enemy.knockback;
    const ey = canvasH * 0.48;
    const lookAngle = Math.atan2(ey - py, ex - px);

    // Subtle crimson sniper lock sightline for CRIT specialization
    if ((mut.spec === 'crit' || mut.spec === 'composite' || state.upgrades.crit >= 8) && !runtime.endingCinematic) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255, 46, 85, 0.24)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      const sightOrigin = getPlayerMuzzlePos(mut, isOD, 0);
      ctx.beginPath();
      ctx.moveTo(sightOrigin.x, sightOrigin.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.restore();
    }

    // Previous-run Ghost Echo companion hovering behind/above the unit
    if (state.ghostUnit && !runtime.endingCinematic) {
      const gx = px - 36 + Math.cos(runtime.time * 2.4) * 3;
      const gy = py - 40 + Math.sin(runtime.time * 4.2) * 5;
      const gKey = state.ghostUnit.spriteKey || 'scrap';
      const gSprite = state.renderMode !== 'canvas' ? getSprite(`unit_${gKey}`, `unit_${gKey}.png`) : null;
      ctx.save();
      ctx.globalAlpha = 0.56 + Math.sin(runtime.time * 11) * 0.1;
      ctx.translate(gx, gy);
      // Ethereal hologram ring
      ctx.strokeStyle = 'rgba(164, 112, 255, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (gSprite) {
        ctx.shadowColor = '#7ce2ff';
        ctx.shadowBlur = 10;
        ctx.drawImage(gSprite, -24, -24, 48, 48);
      } else {
        ctx.fillStyle = 'rgba(124, 226, 255, 0.7)';
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = 'bold 8px monospace';
      ctx.fillStyle = '#c8a6ff';
      ctx.textAlign = 'center';
      ctx.fillText('GHOST', 0, -25);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(px, py);
    const kick = runtime.recoil / 10;
    ctx.scale(1 - kick * 0.07, 1 + kick * 0.06);
    ctx.rotate(-kick * 0.05);
    drawUnitGeometry(ctx, state.upgrades, mut, mut.permErosion, state.equippedModules, runtime.time, isOD, lookAngle);
    ctx.restore();

    if (mut.tier === 0 && Math.random() < 0.16) {
      runtime.sparks.push({
        x: px + (Math.random() - 0.5) * 20,
        y: py + (Math.random() - 0.5) * 18,
        vx: (Math.random() - 0.5) * 45,
        vy: -20 - Math.random() * 35,
        color: '#ffcf5c',
        life: 0.25
      });
    }
    if (runtime.monologue.timer > 0 && runtime.monologue.text && !runtime.endingCinematic) {
      const m = runtime.monologue;
      const stagePx = [72, 92, 114, 136, 158][mut.stage ?? 0] || 92;
      const by = Math.max(66, py - stagePx * 0.52 - 10);
      const bx = Math.max(62, px + 8);
      const alpha = Math.min(1, m.timer / 0.35, (m.maxTimer - m.timer + 0.15) / 0.15);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.font = 'bold 10px sans-serif';
      const tw = ctx.measureText(m.text).width + 14;
      const bh = 20;
      ctx.fillStyle = 'rgba(8, 12, 20, 0.88)';
      ctx.strokeStyle = m.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") ctx.roundRect(bx - tw / 2, by - bh / 2, tw, bh, 6); else ctx.rect(bx - tw / 2, by - bh / 2, tw, bh);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#eef6ff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(m.text, bx, by + 0.5);
      ctx.restore();
    }

    if ((isOH || mut.erosion >= 50) && Math.random() < (isOH ? 0.55 : 0.2)) {
      runtime.particles.push({
        x: px + (Math.random() - 0.5) * 22,
        y: py - 8,
        vx: (Math.random() - 0.5) * 16,
        vy: -24 - Math.random() * 25,
        size: isOH ? 5 + Math.random() * 4 : 3 + Math.random() * 3,
        color: isOH ? 'rgba(255,120,40,0.65)' : 'rgba(20,5,12,0.85)',
        life: 0.55,
        maxLife: 0.55
      });
    }
  }

  function drawBossOrEnemyGeometry(targetCtx, style, isBoss, r, t, flash, isFrozen, damaged) {
    let fill = '#1a202c';
    let stroke = '#8fa3bc';
    if (style === 'sentry') { fill = '#181e2c'; stroke = '#ffb300'; }
    if (style === 'aegis') { fill = '#112238'; stroke = '#59c7ff'; }
    if (style === 'valkyrie') { fill = '#e6f0ff'; stroke = '#ffd76a'; }
    if (style === 'seraph') { fill = '#ffffff'; stroke = '#ffd700'; }
    if (isFrozen) stroke = '#38e8ff';
    if (flash) { fill = '#ffffff'; stroke = '#ff2e55'; }

    // Hybrid Sprite Overlay (if user placed assets/boss_<style>.png and renderMode is hybrid)
    const spriteKey = isBoss ? `boss_${style}` : `mob_${style}`;
    const sprite = state.renderMode !== 'canvas' ? getSprite(spriteKey, `${spriteKey}.png`) : null;
    if (sprite) {
      if (isBoss || style === 'seraph') {
        targetCtx.save();
        targetCtx.rotate(isFrozen ? 0 : -t * 1.0);
        targetCtx.strokeStyle = isFrozen
          ? 'rgba(56, 232, 255, 0.8)'
          : style === 'seraph' || style === 'valkyrie'
            ? 'rgba(255, 215, 100, 0.65)'
            : 'rgba(255, 90, 90, 0.5)';
        targetCtx.lineWidth = 1.6;
        targetCtx.setLineDash([6, 4]);
        targetCtx.beginPath();
        targetCtx.arc(0, 0, r + 14, 0, Math.PI * 2);
        targetCtx.stroke();
        targetCtx.setLineDash([]);
        targetCtx.restore();
      }

      targetCtx.save();
      const s = isBoss ? r * 3.1 : r * 3.25;
      if (isFrozen) {
        targetCtx.shadowColor = '#38e8ff';
        targetCtx.shadowBlur = 12;
      }
      targetCtx.drawImage(sprite, -s / 2, -s / 2, s, s);
      if (flash) {
        targetCtx.globalCompositeOperation = 'lighter';
        targetCtx.fillStyle = 'rgba(255, 60, 100, 0.35)';
        targetCtx.beginPath();
        targetCtx.arc(0, 0, r * 1.1, 0, Math.PI * 2);
        targetCtx.fill();
      }
      targetCtx.restore();
    } else {
      // Dedicated Boss / Area Canvas 2D Silhouettes
      if (isBoss || style === 'seraph') {
        targetCtx.save();
        targetCtx.rotate(isFrozen ? 0 : -t * 1.1);
        targetCtx.strokeStyle = isFrozen
          ? 'rgba(56, 232, 255, 0.85)'
          : style === 'seraph' || style === 'valkyrie'
            ? 'rgba(255, 215, 100, 0.82)'
            : 'rgba(255, 90, 90, 0.6)';
        targetCtx.lineWidth = 1.6;
        targetCtx.setLineDash([6, 4]);
        targetCtx.beginPath();
        targetCtx.arc(0, 0, r + 10, 0, Math.PI * 2);
        targetCtx.stroke();
        targetCtx.setLineDash([]);
        targetCtx.restore();
      }

      targetCtx.fillStyle = fill;
      targetCtx.strokeStyle = stroke;
      targetCtx.lineWidth = 2;

      if (style === 'scrap') {
        targetCtx.fillRect(-r * 0.85, -r * 0.75, r * 1.7, r * 1.5);
        targetCtx.strokeRect(-r * 0.85, -r * 0.75, r * 1.7, r * 1.5);
        if (isBoss) {
          // Hydraulic crusher jaws
          const clamp = Math.sin(t * 5) * 4;
          targetCtx.fillStyle = '#2d1c12';
          targetCtx.strokeStyle = '#ff9900';
          targetCtx.fillRect(-r * 1.15, -r * 0.9 + clamp, r * 0.45, r * 0.5);
          targetCtx.strokeRect(-r * 1.15, -r * 0.9 + clamp, r * 0.45, r * 0.5);
          targetCtx.fillRect(-r * 1.15, r * 0.4 - clamp, r * 0.45, r * 0.5);
          targetCtx.strokeRect(-r * 1.15, r * 0.4 - clamp, r * 0.45, r * 0.5);
        }
        targetCtx.fillStyle = flash ? '#ff2e55' : '#ff9900';
        targetCtx.fillRect(-r * 0.5, -4, r * 0.4, 8);
      } else if (style === 'sentry') {
        targetCtx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          if (i === 0) targetCtx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else targetCtx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.stroke();
        if (isBoss) {
          // 4 orbiting quarantine scanner nodes
          for (let i = 0; i < 4; i++) {
            const a = t * 1.6 + (i * Math.PI) / 2;
            targetCtx.fillStyle = '#ffb300';
            targetCtx.beginPath();
            targetCtx.arc(Math.cos(a) * (r + 12), Math.sin(a) * (r + 12), 3.6, 0, Math.PI * 2);
            targetCtx.fill();
          }
        }
      } else if (style === 'aegis') {
        targetCtx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          if (i === 0) targetCtx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else targetCtx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.stroke();
        // Multi-layer Aegis barrier arcs
        targetCtx.strokeStyle = '#7ce2ff';
        targetCtx.lineWidth = 2.6;
        targetCtx.beginPath();
        targetCtx.arc(-6, 0, r + 5, Math.PI * 0.62, Math.PI * 1.38);
        targetCtx.stroke();
        if (isBoss) {
          targetCtx.strokeStyle = 'rgba(124, 226, 255, 0.5)';
          targetCtx.lineWidth = 1.6;
          targetCtx.beginPath();
          targetCtx.arc(-10, 0, r + 12, Math.PI * 0.68, Math.PI * 1.32);
          targetCtx.stroke();
        }
      } else {
        // Valkyrie / Seraph: Symmetrical white-gold wings + Triple Mandala on Seraph Boss
        if (style === 'seraph' && isBoss) {
          targetCtx.save();
          targetCtx.rotate(t * 0.8);
          targetCtx.strokeStyle = 'rgba(255, 215, 0, 0.85)';
          targetCtx.lineWidth = 1.5;
          targetCtx.strokeRect(-r * 0.95, -r * 0.95, r * 1.9, r * 1.9);
          targetCtx.rotate(Math.PI / 4);
          targetCtx.strokeRect(-r * 0.95, -r * 0.95, r * 1.9, r * 1.9);
          targetCtx.restore();
        }

        targetCtx.beginPath();
        targetCtx.moveTo(0, -r * 1.28);
        targetCtx.lineTo(r * 1.18, -r * 0.34);
        targetCtx.lineTo(r * 0.45, 0);
        targetCtx.lineTo(r * 1.18, r * 0.34);
        targetCtx.lineTo(0, r * 1.28);
        targetCtx.lineTo(-r * 0.92, 0);
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.stroke();

        targetCtx.fillStyle = flash ? '#ff2e55' : '#38c8ff';
        targetCtx.beginPath();
        targetCtx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
        targetCtx.fill();
      }
    }

    // HP < 50% Boss Damaged Core Cracks Phase
    if (isBoss && damaged) {
      targetCtx.save();
      targetCtx.strokeStyle = '#ff2e55';
      targetCtx.lineWidth = 1.8;
      targetCtx.beginPath();
      targetCtx.moveTo(-r * 0.55, -r * 0.35);
      targetCtx.lineTo(-2, 2);
      targetCtx.lineTo(r * 0.45, -r * 0.2);
      targetCtx.moveTo(-2, 2);
      targetCtx.lineTo(-r * 0.25, r * 0.55);
      targetCtx.stroke();

      targetCtx.globalCompositeOperation = 'lighter';
      targetCtx.fillStyle = `rgba(255, 60, 90, ${0.45 + Math.sin(t * 16) * 0.3})`;
      targetCtx.beginPath();
      targetCtx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      targetCtx.fill();
      targetCtx.restore();
    }
  }

  function drawEnemy(isFrozen) {
    if (runtime.endingCinematic) return;
    const e = runtime.enemy;
    const ex = canvasW * 0.73 + e.knockback;
    const ey = canvasH * 0.48 + (isFrozen ? 0 : Math.sin(runtime.time * 2.6) * 4);
    const r = e.isBoss ? 31 : 20;
    const damaged = e.isBoss && e.hp / Math.max(1, e.maxHp) <= 0.5;

    ctx.save();
    ctx.translate(ex, ey);
    if (e.hitFlash > 0.05) {
      ctx.rotate(e.hitFlash * 0.14);
      ctx.scale(1 + e.hitFlash * 0.06, 1 - e.hitFlash * 0.05);
    }
    drawBossOrEnemyGeometry(ctx, e.style, e.isBoss, r, runtime.time, e.hitFlash > 0.15, isFrozen, damaged);
    ctx.restore();

    // Boss Counter-Break Telegraph Ring (converging crimson-gold lock ring -> TAP TO BREAK!)
    if (e.isBoss && runtime.bossTelegraph) {
      const tg = runtime.bossTelegraph;
      const p = Math.max(0, Math.min(1, tg.timer / tg.duration));
      const ringR = 26 + p * 44;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = p < 0.35 ? '#ff2e55' : '#ffd76a';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(ex, ey, ringR, 0, Math.PI * 2);
      ctx.stroke();
      // Crosshair ticks
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + runtime.time * 2;
        ctx.beginPath();
        ctx.moveTo(ex + Math.cos(a) * (ringR - 8), ey + Math.sin(a) * (ringR - 8));
        ctx.lineTo(ex + Math.cos(a) * (ringR + 8), ey + Math.sin(a) * (ringR + 8));
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#ffe58f';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('⚡ TAP! 弱点ブレイク', ex, ey - r - 18);
      ctx.restore();
    }

    if (damaged && Math.random() < 0.25) {
      runtime.sparks.push({
        x: ex + (Math.random() - 0.5) * 26,
        y: ey + (Math.random() - 0.5) * 26,
        vx: (Math.random() - 0.5) * 60,
        vy: -30 - Math.random() * 40,
        color: '#ff4d73',
        life: 0.25
      });
    }

    const barW = e.isBoss ? 126 : 92;
    const barH = e.isBoss ? 8 : 6;
    const bx = ex - barW / 2;
    const by = ey + r + (e.isBoss ? 32 : 22);

    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(bx, by, barW, barH);
    const ratio = Math.max(0, Math.min(1, e.hp / Math.max(1, e.maxHp)));
    ctx.fillStyle = isFrozen ? '#38e8ff' : damaged ? '#ff7733' : e.isBoss ? '#ff335c' : '#38e8ff';
    ctx.fillRect(bx, by, barW * ratio, barH);
    // Draw Devour Execute threshold line on enemy HP bar when Devour is unlocked
    if (isSkillUnlocked(state, 'devour')) {
      const dDef = data.abilities.activeSkills.find(s => s.id === 'devour');
      const anomaly = getEndlessAnomaly(state.floor, data);
      const thr = (e.isBoss ? (dDef?.executeBossRatio ?? 0.12) : (dDef?.executeMobRatio ?? 0.25)) + (anomaly?.executeBonus ?? 0);
      const tx = bx + barW * Math.min(0.95, thr);
      ctx.fillStyle = '#ff2e55';
      ctx.fillRect(tx - 1, by - 2, 2, barH + 4);
      if (ratio <= thr && (state.skillCooldowns?.devour || 0) <= 0) {
        ctx.fillStyle = '#ff3b5c';
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('☠ 捕食で即死!', ex, ey - r - 10);
      }
    }

    // Draw unmistakable Ice Prison hex cage around enemy during Clock Freeze!
    if (isFrozen) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(110, 240, 255, 0.9)';
      ctx.fillStyle = 'rgba(56, 232, 255, 0.14)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      const cr = r + 18;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
        const hx = ex + Math.cos(a) * cr;
        const hy = ey + Math.sin(a) * cr;
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, barW, barH);

    ctx.fillStyle = '#dce8f8';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(e.name + (isFrozen ? ' [❄x1.5]' : damaged ? ' [破損]' : ''), ex, by - 5);
    ctx.fillStyle = '#9db2cc';
    ctx.font = '9px monospace';
    ctx.fillText(`${formatNum(Math.max(0, e.hp))} / ${formatNum(e.maxHp)}`, ex, by + barH + 11);
  }

  function drawEffects() {
    for (const a of runtime.afterimages) {
      const alpha = a.life / a.maxLife;
      const spr = state.renderMode !== 'canvas' ? getSprite(`unit_${a.spec || 'scrap'}`, `unit_${a.spec || 'scrap'}.png`) : null;
      if (spr) {
        ctx.save();
        ctx.globalAlpha = alpha * 0.24;
        const asz = [72, 92, 114, 136, 158][getMutationInfo(state).stage ?? 0] || 92;
        ctx.drawImage(spr, a.x - asz / 2, a.y - asz / 2, asz, asz);
        ctx.restore();
      } else {
        ctx.strokeStyle = a.color;
        ctx.globalAlpha = alpha * 0.35;
        ctx.strokeRect(a.x - 12, a.y - 10, 24, 20);
      }
    }
    ctx.globalAlpha = 1;

    // Death slice shatter fragments
    for (const sl of runtime.deathSlices) {
      const alpha = Math.max(0, sl.life / sl.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (sl.sprite) {
        const sh = sl.sprite.height / sl.bandTotal;
        const dh = sl.size / sl.bandTotal;
        const sy = sl.bandIdx * sh;
        const dy = sl.y - sl.size / 2 + sl.bandIdx * dh;
        ctx.drawImage(sl.sprite, 0, sy, sl.sprite.width, sh, sl.x - sl.size / 2, dy, sl.size, dh);
      } else {
        ctx.fillStyle = sl.color;
        ctx.fillRect(sl.x - 14, sl.y - 3, 28, 5);
      }
      ctx.restore();
    }

    // Overdrive full-canvas kinetic speed lines!
    if (state.overdriveTimer > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255, 60, 100, 0.32)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 10; i++) {
        const ly = ((i * 29 + runtime.time * 420) % canvasH);
        const lx = ((i * 97 + runtime.time * 900) % (canvasW + 120)) - 60;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx + 65, ly);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Directional anime impact spark lines
    for (const il of runtime.impactLines) {
      const alpha = Math.max(0, il.life / il.maxLife);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = il.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(il.x, il.y);
      ctx.lineTo(il.x + Math.cos(il.ang) * il.len, il.y + Math.sin(il.ang) * il.len);
      ctx.stroke();
      ctx.restore();
    }

    // Live KILL CHAIN indicator (arcade juice!)
    if (runtime.killChain >= 2 && runtime.chainTimer > 0) {
      const scale = 1 + runtime.chainPop * 0.28;
      ctx.save();
      ctx.translate(canvasW - 14, 72);
      ctx.scale(scale, scale);
      ctx.textAlign = 'right';
      ctx.font = '900 16px monospace';
      ctx.fillStyle = runtime.killChain >= 15 ? '#ffd76a' : '#ff4d73';
      ctx.fillText(`${runtime.killChain} CHAIN`, 0, 0);
      ctx.font = 'bold 8.5px monospace';
      ctx.fillStyle = 'rgba(220,238,255,0.8)';
      ctx.fillText(runtime.killChain >= 20 ? 'RAMPAGE' : 'KILL STREAK', 0, 11);
      ctx.restore();
    }

    // Muzzle flash spikes
    for (const mf of runtime.muzzleFlashes) {
      const alpha = Math.max(0, mf.life / mf.maxLife);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha;
      ctx.fillStyle = mf.color;
      ctx.beginPath();
      ctx.arc(mf.x, mf.y, mf.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(mf.x, mf.y, mf.r * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Debris siphon shards curving into player
    for (const d of runtime.debris) {
      const t = 1 - d.life / d.maxLife;
      const inv = 1 - t;
      const x = inv * inv * d.sx + 2 * inv * t * d.cx + t * t * d.tx;
      const y = inv * inv * d.sy + 2 * inv * t * d.cy + t * t * d.ty;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = d.color;
      ctx.globalAlpha = Math.max(0, d.life / d.maxLife);
      ctx.fillRect(x - d.size / 2, y - d.size / 2, d.size, d.size);
      ctx.restore();
    }

    for (const t of runtime.tethers) {
      const p = 1 - t.life / t.maxLife;
      const cx = t.x + (t.tx - t.x) * p;
      const cy = t.y + (t.ty - t.y) * p;
      ctx.strokeStyle = 'rgba(80, 255, 158, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(t.tx, t.ty);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.fillStyle = '#9effc8';
      ctx.fillRect(cx - 2, cy - 2, 4, 4);
    }

    // Additive Neon Lasers
    for (const l of runtime.lasers) {
      const alpha = l.life / l.maxLife;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      if (l.dashed) ctx.setLineDash([5, 5]);
      // Outer neon glow
      ctx.strokeStyle = l.color;
      ctx.lineWidth = l.width * 1.9;
      ctx.globalAlpha = alpha * 0.35;
      ctx.beginPath();
      ctx.moveTo(l.sx, l.sy);
      ctx.lineTo(l.ex, l.ey);
      ctx.stroke();

      // Main beam
      ctx.globalAlpha = alpha;
      ctx.lineWidth = l.width;
      ctx.beginPath();
      ctx.moveTo(l.sx, l.sy);
      ctx.lineTo(l.ex, l.ey);
      ctx.stroke();

      // Crisp inner core
      ctx.setLineDash([]);
      ctx.globalCompositeOperation = l.blackCore ? 'source-over' : 'lighter';
      ctx.strokeStyle = l.blackCore ? '#070206' : '#ffffff';
      ctx.lineWidth = Math.max(1.5, l.width * 0.42);
      ctx.beginPath();
      ctx.moveTo(l.sx, l.sy);
      ctx.lineTo(l.ex, l.ey);
      ctx.stroke();

      if (l.critLock) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = '#ff2e55';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(l.ex, l.ey, 16 * (1.2 - alpha * 0.4), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const ring of runtime.rings) {
      const p = 1 - ring.life / ring.maxLife;
      const r = ring.r + (ring.maxR - ring.r) * p;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, ring.life / ring.maxLife);
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const j of runtime.jaws) {
      const p = 1 - j.life / j.maxLife;
      const gap = Math.max(1, 38 * (1 - p));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, j.life / j.maxLife);
      ctx.strokeStyle = j.executed ? '#ff2e55' : '#ff7096';
      ctx.fillStyle = j.executed ? 'rgba(255, 46, 85, 0.35)' : 'rgba(255, 112, 150, 0.2)';
      ctx.lineWidth = j.executed ? 4 : 3;
      // Upper fangs
      ctx.beginPath();
      ctx.moveTo(j.x - 42, j.y - gap - 22);
      ctx.lineTo(j.x - 24, j.y - gap);
      ctx.lineTo(j.x - 10, j.y - gap - 18);
      ctx.lineTo(j.x, j.y - gap + 4);
      ctx.lineTo(j.x + 10, j.y - gap - 18);
      ctx.lineTo(j.x + 24, j.y - gap);
      ctx.lineTo(j.x + 42, j.y - gap - 22);
      ctx.stroke();
      // Lower fangs
      ctx.beginPath();
      ctx.moveTo(j.x - 42, j.y + gap + 22);
      ctx.lineTo(j.x - 24, j.y + gap);
      ctx.lineTo(j.x - 10, j.y + gap + 18);
      ctx.lineTo(j.x, j.y + gap - 4);
      ctx.lineTo(j.x + 10, j.y + gap + 18);
      ctx.lineTo(j.x + 24, j.y + gap);
      ctx.lineTo(j.x + 42, j.y + gap + 22);
      ctx.stroke();
      ctx.restore();
    }

    // Clear Freeze frost vignette & top-center TIME FROZEN indicator
    if ((state.skillEffects?.freezeTimer || 0) > 0) {
      const fGrad = ctx.createRadialGradient(canvasW * 0.5, canvasH * 0.5, canvasW * 0.25, canvasW * 0.5, canvasH * 0.5, canvasW * 0.72);
      fGrad.addColorStop(0, 'rgba(56, 232, 255, 0)');
      fGrad.addColorStop(1, 'rgba(40, 210, 255, 0.36)');
      ctx.fillStyle = fGrad;
      ctx.fillRect(0, 0, canvasW, canvasH);

      ctx.save();
      ctx.fillStyle = 'rgba(4, 24, 36, 0.85)';
      ctx.strokeStyle = '#38e8ff';
      ctx.lineWidth = 1.4;
      const fw = 224;
      ctx.fillRect(canvasW / 2 - fw / 2, 46, fw, 20);
      ctx.strokeRect(canvasW / 2 - fw / 2, 46, fw, 20);
      ctx.fillStyle = '#9bf3ff';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`❄ TIME FROZEN ${state.skillEffects.freezeTimer.toFixed(1)}s (被ダメ1.5倍)`, canvasW / 2, 59);
      ctx.restore();
    }

    for (const arc of runtime.tapArcs) {
      const alpha = arc.life / arc.maxLife;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#6cf2ff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      const midX = (arc.x1 + arc.x2) * 0.5 + (Math.random() - 0.5) * 26;
      const midY = (arc.y1 + arc.y2) * 0.5 + (Math.random() - 0.5) * 26;
      ctx.lineTo(midX, midY);
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();
      ctx.restore();
    }

    for (const p of runtime.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    for (const s of runtime.sparks) {
      ctx.globalAlpha = Math.max(0, s.life / 0.25);
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x, s.y, 2.5, 2.5);
    }
    ctx.globalAlpha = 1;

    for (const pop of runtime.popups) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
      ctx.font = `bold ${pop.size}px monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000';
      ctx.fillText(pop.text, pop.x + 1, pop.y + 1);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }

    // L100 Slow-Motion Mandala Shatter & Whiteout
    if (runtime.endingCinematic) {
      const c = runtime.endingCinematic;
      const prog = Math.min(1, c.timer / c.duration);
      ctx.save();
      for (const sh of c.shards) {
        ctx.save();
        ctx.translate(sh.x, sh.y);
        ctx.rotate(sh.rot);
        ctx.fillStyle = sh.color;
        ctx.globalAlpha = Math.max(0, 1 - prog * 0.9);
        ctx.fillRect(-sh.size / 2, -sh.size / 2, sh.size, sh.size * 0.6);
        ctx.restore();
      }
      // Dramatic whiteout peaking near the end
      if (prog > 0.55) {
        const wAlpha = Math.min(0.92, ((prog - 0.55) / 0.45));
        ctx.fillStyle = `rgba(255, 245, 250, ${wAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, canvasW, canvasH);
      }
      ctx.restore();
    }

    // RGB Chromatic Aberration Band Flash (1-2 frames feel)
    if (runtime.chromaFlash > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 30, 80, ${(runtime.chromaFlash * 0.22).toFixed(3)})`;
      ctx.fillRect(3, 0, canvasW, canvasH);
      ctx.fillStyle = `rgba(40, 220, 255, ${(runtime.chromaFlash * 0.18).toFixed(3)})`;
      ctx.fillRect(-3, 0, canvasW, canvasH);
      ctx.restore();
    }

    if (runtime.glitchFlash > 0.01) {
      ctx.fillStyle = `rgba(255, 46, 85, ${runtime.glitchFlash * 0.28})`;
      ctx.fillRect(0, 0, canvasW, canvasH);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = `rgba(56, 232, 255, ${runtime.glitchFlash * 0.35})`;
        ctx.fillRect(0, Math.random() * canvasH, canvasW, 2 + Math.random() * 5);
      }
    }
  }

  function step(rawDt) {
    const parentRect = canvas.parentElement?.getBoundingClientRect();
    const dprNow = Math.min(window.devicePixelRatio || 1, 2);
    if (parentRect && parentRect.width >= 50 && parentRect.height >= 50) {
      if (Math.abs(Math.floor(parentRect.width) - canvasW) > 1 || Math.abs(Math.floor(parentRect.height) - canvasH) > 1 || dprNow !== currentDpr) {
        resizeCanvas();
      }
    }
    ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
    state.totalPlaySeconds = safeNum((state.totalPlaySeconds || 0) + rawDt);

    // Hitstop pauses battle simulation briefly for punchy impact
    if (runtime.hitstopTimer > 0) {
      runtime.hitstopTimer = Math.max(0, runtime.hitstopTimer - rawDt);
      runtime.chromaFlash = Math.max(0, runtime.chromaFlash - rawDt * 2.5);
      const mut = getMutationInfo(state);
      drawBackground(mut, state.overdriveTimer > 0, state.overheatTimer > 0, (state.skillEffects?.freezeTimer || 0) > 0);
      drawPlayer(mut, state.overdriveTimer > 0, state.overheatTimer > 0);
      drawEnemy((state.skillEffects?.freezeTimer || 0) > 0);
      drawEffects();
      drawErosionVignette(mut, state.overdriveTimer > 0);
      return;
    }

    // L100 Cinematic slow-motion shatter
    const dt = runtime.endingCinematic ? rawDt * 0.35 : rawDt;
    if (runtime.endingCinematic) {
      const c = runtime.endingCinematic;
      c.timer += rawDt;
      for (const sh of c.shards) {
        sh.x += sh.vx * dt;
        sh.y += sh.vy * dt;
        sh.rot += sh.vrot * dt;
      }
      if (c.timer >= c.duration) {
        runtime.endingCinematic = null;
        callbacks.onL100Clear();
      }
    }

    runtime.time += dt;
    const isFrozen = (state.skillEffects?.freezeTimer || 0) > 0;
    if (!isFrozen) {
      runtime.gridOffset += dt * (state.overdriveTimer > 0 ? 110 : 32);
    }

    if (state.skillCooldowns.devour > 0) state.skillCooldowns.devour = Math.max(0, state.skillCooldowns.devour - dt);
    if (state.skillCooldowns.freeze > 0) state.skillCooldowns.freeze = Math.max(0, state.skillCooldowns.freeze - dt);
    if (state.skillEffects.freezeTimer > 0) state.skillEffects.freezeTimer = Math.max(0, state.skillEffects.freezeTimer - dt);

    if (!runtime.endingCinematic) {
      if (shouldAutoCastSkill(state, 'freeze', runtime.enemy, data)) {
        triggerActiveSkill('freeze');
      }
      if (shouldAutoCastSkill(state, 'devour', runtime.enemy, data)) {
        triggerActiveSkill('devour');
      }
    }

    const mut = getMutationInfo(state);
    const stats = getStats(state, data, mut);
    const anomaly = getEndlessAnomaly(state.floor, data);
    const isOD = state.overdriveTimer > 0;
    const isOH = state.overheatTimer > 0;
    AudioFX.setBgmMood(isFrozen ? 'freeze' : isOD ? 'overdrive' : 'normal');

    if (state.overdriveTimer > 0) {
      state.overdriveTimer -= dt;
      if (state.overdriveTimer <= 0) {
        state.overdriveTimer = 0;
        state.overheatTimer = getOverheatDuration(state, data) + (runtime.overclockPenaltySec || 0);
        state.overclockLevel = 0;
        runtime.overclockPenaltySec = 0;
        fireLogTrigger(state, data, 'first_oh', {}, true, callbacks.onLogUpdate);
      }
    } else if (state.overheatTimer > 0) {
      state.overheatTimer -= dt;
      if ((state.protocols.thermalMastery || 0) >= 2 && !runtime.endingCinematic) {
        const tmProto = data.rebootProtocols.protocols.find(p => p.id === 'thermalMastery');
        runtime.thermalTick -= dt;
        if (runtime.thermalTick <= 0) {
          runtime.thermalTick = tmProto?.burnIntervalSec ?? 0.4;
          const mult = (tmProto?.burnAtkMultPerLv ?? 0.65) * state.protocols.thermalMastery * (anomaly?.thermalMult ?? 1);
          const freezeMult = getFreezeDamageMultiplier(state, data);
          const burnDmg = Math.max(1, Math.floor(safeNum(stats.atk * mult * freezeMult, 1)));
          applyDamage(burnDmg, false, 'burn', 0);
        }
      }
      if (state.overheatTimer <= 0) {
        state.overheatTimer = 0;
        const shockDmg = resolveAegisShockwave(state, stats, data);
        if (shockDmg > 0 && runtime.enemy.hp > 0 && !runtime.endingCinematic) {
          runtime.rings.push({ x: canvasW * 0.24, y: canvasH * 0.52, r: 12, maxR: 220, color: '#ff6b35', life: 0.45, maxLife: 0.45 });
          runtime.screenShake = Math.max(runtime.screenShake, 8);
          AudioFX.playAlert(false);
          applyDamage(shockDmg, true, 'aegis', 0);
        }
      }
    } else if (!runtime.endingCinematic) {
      if ((state.protocols.autoOverdrive || 0) >= 2 && state.overdriveGauge >= 100) {
        triggerOverdrive();
      }
    }

    for (let i = runtime.pendingEchoes.length - 1; i >= 0; i--) {
      runtime.pendingEchoes[i].delay -= dt;
      if (runtime.pendingEchoes[i].delay <= 0) {
        const echo = runtime.pendingEchoes.splice(i, 1)[0];
        if (runtime.enemy.hp > 0 && !runtime.endingCinematic) {
          const eMuz = getPlayerMuzzlePos(mut, isOD, 0);
          runtime.muzzleFlashes.push({
            x: eMuz.x,
            y: eMuz.y,
            color: '#7ce2ff',
            r: 10,
            life: 0.08,
            maxLife: 0.08
          });
          runtime.lasers.push({
            sx: eMuz.x,
            sy: eMuz.y,
            ex: canvasW * 0.72,
            ey: canvasH * 0.48 + (Math.random() - 0.5) * 18,
            color: '#7ce2ff',
            blackCore: false,
            width: 3,
            dashed: true,
            critLock: false,
            life: 0.11,
            maxLife: 0.11
          });
          applyDamage(echo.dmg, false, 'echo', 0);
        }
      }
    }

    if (!runtime.endingCinematic) {
      if (state.ghostUnit && runtime.enemy.hp > 0 && !runtime.endingCinematic) {
      runtime.ghostCooldown -= dt;
      if (runtime.ghostCooldown <= 0) {
        runtime.ghostCooldown = isOD ? 0.85 : 1.65;
        const ghostAmp = state.runPatches?.ghost_amp ? Math.pow(2.2, state.runPatches.ghost_amp) : 1;
        const ghostRatio = (0.22 + Math.min(0.38, (state.totalReboots || 1) * 0.04)) * ghostAmp;
        const freezeMult = getFreezeDamageMultiplier(state, data);
        const gDmg = Math.max(1, Math.floor(safeNum(stats.atk * ghostRatio * freezeMult, 1)));
        const gx = canvasW * 0.24 - 22;
        const gy = canvasH * 0.52 - 40 + Math.sin(runtime.time * 4.2) * 5;
        const ex = canvasW * 0.72 + (Math.random() - 0.5) * 14;
        const ey = canvasH * 0.48 + (Math.random() - 0.5) * 16;
        runtime.muzzleFlashes.push({ x: gx, y: gy, color: '#c8a6ff', r: 9, life: 0.09, maxLife: 0.09 });
        runtime.lasers.push({
          sx: gx, sy: gy, ex, ey,
          color: '#c8a6ff',
          blackCore: false,
          width: isOD ? 4.2 : 2.6,
          dashed: true,
          critLock: false,
          life: 0.14,
          maxLife: 0.14
        });
        applyDamage(gDmg, false, 'echo', 0);
      }
    }

    if (runtime.enemy.hp <= 0 && !runtime.endingCinematic) {
        spawnEnemy(0, 0);
      }
      if (runtime.enemy.isBoss && !isFrozen) {
        runtime.enemy.timer = Math.max(0, runtime.enemy.timer - dt);
      }
      runtime.attackCooldown -= dt;
      if (runtime.attackCooldown <= 0) {
        runtime.attackCooldown = 1 / Math.max(0.4, safeNum(stats.spd, 1.15));
        performPlayerAttack();
      }

      // Auto Boss Retry every 15s while farming after a failed boss
      if (state.autoBossRetry && state.bossFailedFloor !== null && !runtime.enemy.isBoss) {
        runtime.autoRetryAccum += dt;
        if (runtime.autoRetryAccum >= 15) {
          runtime.autoRetryAccum = 0;
          state.floor = state.bossFailedFloor;
          state.bossFailedFloor = null;
          state.mobsDefeatedOnFloor = 0;
          spawnEnemy();
          return;
        }
      } else {
        runtime.autoRetryAccum = 0;
      }

      // Boss Counter-Break Telegraph cycle
      if (runtime.enemy.isBoss && !isFrozen) {
        if (runtime.bossTelegraph) {
          runtime.bossTelegraph.timer -= dt;
          if (runtime.bossTelegraph.timer <= 0) {
            // Telegraph expired harmlessly with a subtle shield pulse
            runtime.bossTelegraph = null;
            runtime.telegraphCooldown = 9.0 + Math.random() * 3.0;
            runtime.rings.push({ x: canvasW * 0.73, y: canvasH * 0.48, r: 14, maxR: 70, color: '#59c7ff', life: 0.3, maxLife: 0.3 });
          }
        } else {
          runtime.telegraphCooldown -= dt;
          if (runtime.telegraphCooldown <= 0 && runtime.enemy.hp / Math.max(1, runtime.enemy.maxHp) > 0.12) {
            runtime.bossTelegraph = { timer: 2.5, duration: 2.5 };
          }
        }
      }

      if (runtime.enemy.isBoss && !isFrozen) {
        if (runtime.enemy.timer <= 0) {
          state.bossFailedFloor = state.floor;
          state.floor = Math.max(1, state.floor - 1);
          state.mobsDefeatedOnFloor = 0;
          fireLogTrigger(state, data, 'boss_failed', { floor: state.bossFailedFloor }, false, callbacks.onLogUpdate);
          spawnEnemy();
        }
      }
    }

    runtime.recoil = Math.max(0, runtime.recoil - dt * 45);
    runtime.glitchFlash = Math.max(0, runtime.glitchFlash - dt * 2.8);
    runtime.chromaFlash = Math.max(0, runtime.chromaFlash - rawDt * 2.5);
    runtime.screenShake = Math.max(0, runtime.screenShake - dt * 28);
    runtime.enemy.hitFlash = Math.max(0, runtime.enemy.hitFlash - dt * 6);
    runtime.enemy.knockback = Math.max(0, runtime.enemy.knockback - dt * 40);

    for (let i = runtime.deathSlices.length - 1; i >= 0; i--) {
      const sl = runtime.deathSlices[i];
      sl.x += sl.vx * dt;
      sl.y += sl.vy * dt;
      sl.life -= dt;
      if (sl.life <= 0) runtime.deathSlices.splice(i, 1);
    }
    if (runtime.monologue.timer > 0) {
      runtime.monologue.timer = Math.max(0, runtime.monologue.timer - dt);
    } else if (!runtime.endingCinematic) {
      runtime.monologue.cooldown -= dt;
      if (runtime.monologue.cooldown <= 0) {
        pickIdleMonologue(mut);
      }
    }
    if (runtime.chainTimer > 0) {
      runtime.chainTimer -= dt;
      if (runtime.chainTimer <= 0) runtime.killChain = 0;
    }
    runtime.chainPop = Math.max(0, runtime.chainPop - dt * 5);
    for (let i = runtime.impactLines.length - 1; i >= 0; i--) {
      const il = runtime.impactLines[i];
      il.x += il.vx * dt;
      il.y += il.vy * dt;
      il.life -= dt;
      if (il.life <= 0) runtime.impactLines.splice(i, 1);
    }
    if (runtime.particles.length > 70) runtime.particles.splice(0, runtime.particles.length - 70);
    if (runtime.popups.length > 22) runtime.popups.splice(0, runtime.popups.length - 22);
    if (runtime.lasers.length > 18) runtime.lasers.splice(0, runtime.lasers.length - 18);
    if (runtime.deathSlices.length > 20) runtime.deathSlices.splice(0, runtime.deathSlices.length - 20);
    for (const arr of [runtime.lasers, runtime.afterimages, runtime.tethers, runtime.tapArcs, runtime.rings, runtime.jaws, runtime.debris, runtime.muzzleFlashes]) {
      for (let i = arr.length - 1; i >= 0; i--) {
        arr[i].life -= dt;
        if (arr[i].life <= 0) arr.splice(i, 1);
      }
    }
    for (let i = runtime.particles.length - 1; i >= 0; i--) {
      const p = runtime.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) runtime.particles.splice(i, 1);
    }
    for (let i = runtime.sparks.length - 1; i >= 0; i--) {
      const s = runtime.sparks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 120 * dt;
      s.life -= dt;
      if (s.life <= 0) runtime.sparks.splice(i, 1);
    }
    for (let i = runtime.popups.length - 1; i >= 0; i--) {
      const pop = runtime.popups[i];
      pop.y += pop.vy * dt;
      pop.life -= dt;
      if (pop.life <= 0) runtime.popups.splice(i, 1);
    }

    ctx.save();
    if (runtime.screenShake > 0.2) {
      ctx.translate((Math.random() - 0.5) * runtime.screenShake, (Math.random() - 0.5) * runtime.screenShake);
    }
    drawBackground(mut, isOD, isOH, isFrozen);
    drawPlayer(mut, isOD, isOH);
    drawEnemy(isFrozen);
    drawEffects();
    drawErosionVignette(mut, isOD);
    ctx.restore();
  }

  function renderFinalSilhouette(targetCanvas) {
    if (!targetCanvas) return;
    const sCtx = targetCanvas.getContext('2d');
    const w = targetCanvas.width;
    const h = targetCanvas.height;
    const mut = getMutationInfo(state);

    sCtx.clearRect(0, 0, w, h);
    const grad = sCtx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.55);
    grad.addColorStop(0, 'rgba(255, 46, 85, 0.35)');
    grad.addColorStop(0.6, 'rgba(20, 6, 14, 0.9)');
    grad.addColorStop(1, '#06070c');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, w, h);

    sCtx.save();
    sCtx.translate(w / 2, h / 2);
    sCtx.scale(1.55, 1.55);
    drawUnitGeometry(sCtx, state.upgrades, mut, mut.permErosion, state.equippedModules, 1.2, true, 0);
    sCtx.restore();
  }

  function renderArchiveThumb(targetCanvas, kind, key, unlocked) {
    if (!targetCanvas) return;
    const tCtx = targetCanvas.getContext('2d');
    const w = targetCanvas.width;
    const h = targetCanvas.height;
    tCtx.clearRect(0, 0, w, h);
    tCtx.fillStyle = '#080b12';
    tCtx.fillRect(0, 0, w, h);

    if (!unlocked) {
      tCtx.fillStyle = '#3c4a62';
      tCtx.font = 'bold 18px monospace';
      tCtx.textAlign = 'center';
      tCtx.textBaseline = 'middle';
      tCtx.fillText('???', w / 2, h / 2);
      return;
    }

    tCtx.save();
    tCtx.translate(w / 2, h / 2);
    if (kind === 'spec') {
      const presets = {
        scrap: { u: { atk: 0, spd: 0, crit: 0, gain: 0 }, mut: { stage: 0, tier: 0, spec: 'scrap', spriteKey: 'scrap', accent: '#38e8ff', erosion: 0 } },
        stage1: { u: { atk: 4, spd: 4, crit: 4, gain: 4 }, mut: { stage: 1, tier: 1, spec: 'scrap', spriteKey: 'stage1', accent: '#38e8ff', erosion: 20 } },
        stage2_heavy: { u: { atk: 10, spd: 4, crit: 4, gain: 8 }, mut: { stage: 2, tier: 2, spec: 'atk', spriteKey: 'stage2_heavy', accent: '#ff496c', erosion: 40 } },
        stage2_agile: { u: { atk: 4, spd: 10, crit: 8, gain: 4 }, mut: { stage: 2, tier: 2, spec: 'spd', spriteKey: 'stage2_agile', accent: '#38e8ff', erosion: 40 } },
        atk: { u: { atk: 18, spd: 2, crit: 2, gain: 2 }, mut: { tier: 3, spec: 'atk', accent: '#ff3b5c', erosion: 55 } },
        spd: { u: { atk: 2, spd: 18, crit: 2, gain: 2 }, mut: { tier: 3, spec: 'spd', accent: '#38e8ff', erosion: 55 } },
        crit: { u: { atk: 2, spd: 2, crit: 18, gain: 2 }, mut: { tier: 3, spec: 'crit', accent: '#ff4d94', erosion: 55 } },
        gain: { u: { atk: 2, spd: 2, crit: 2, gain: 18 }, mut: { tier: 3, spec: 'gain', accent: '#45ff9a', erosion: 55 } },
        composite: { u: { atk: 16, spd: 16, crit: 16, gain: 16 }, mut: { tier: 5, spec: 'composite', accent: '#ff2e55', erosion: 95 } }
      };
      const p = presets[key] || { u: { atk: 16, spd: 16, crit: 16, gain: 16 }, mut: { stage: 3, tier: 3, spec: key, spriteKey: key, accent: '#ff2e55', erosion: 65 } };
      p.mut.spriteKey = key;
      tCtx.scale(0.68, 0.68);
      drawUnitGeometry(tCtx, p.u, p.mut, key === 'composite' ? 20 : 8, key === 'composite' ? ['seraph'] : [], 0.8, key === 'composite', 0);
    } else {
      tCtx.scale(0.82, 0.82);
      drawBossOrEnemyGeometry(tCtx, key, true, 22, 0.6, false, false, false);
    }
    tCtx.restore();
  }

  function exportClearCardPng() {
    if (typeof document === 'undefined') return;
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 360;
    const g = c.getContext('2d');
    const mut = getMutationInfo(state);
    const stats = getStats(state, data, mut);

    // Background
    const grad = g.createLinearGradient(0, 0, 640, 360);
    grad.addColorStop(0, '#07090f');
    grad.addColorStop(1, '#1a0610');
    g.fillStyle = grad;
    g.fillRect(0, 0, 640, 360);

    // Grid
    g.strokeStyle = 'rgba(255, 46, 85, 0.14)';
    g.lineWidth = 1;
    for (let x = 0; x < 640; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 360); g.stroke(); }
    for (let y = 0; y < 360; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(640, y); g.stroke(); }

    // Frame
    g.strokeStyle = '#ff2e55';
    g.lineWidth = 2;
    g.strokeRect(12, 12, 616, 336);

    // Header
    g.fillStyle = '#38e8ff';
    g.font = 'bold 12px monospace';
    g.fillText('REBOOT PROTOCOL: 0 // LAYER 100 CLEAR RECORD', 28, 40);
    g.fillStyle = '#ffffff';
    g.font = 'bold 20px monospace';
    g.fillText(mut.unitCode, 28, 68);

    // Final Unit Silhouette on left
    g.save();
    g.translate(155, 200);
    g.scale(2.1, 2.1);
    drawUnitGeometry(g, state.upgrades, mut, mut.permErosion, state.equippedModules, 1.2, true, 0);
    g.restore();

    // Stats on right
    const rows = [
      ['最高到達階層', `LAYER ${state.highestFloorEver}`],
      ['最終予想DPS', formatNum(stats.expectedDps)],
      ['最終侵食度', `${mut.erosion}% (素体 ${Math.floor(mut.permErosion)}%)`],
      ['累計再起動', `${state.totalReboots} 回`],
      ['累計撃破数', `${formatNum(state.totalKills)} 体`],
      ['累計暴走 / スキル', `${state.totalOverdrives} / ${state.totalSkillsUsed}`]
    ];
    let ry = 115;
    for (const [k, v] of rows) {
      g.fillStyle = 'rgba(14, 20, 30, 0.85)';
      g.fillRect(300, ry - 18, 306, 28);
      g.fillStyle = '#8fa4c2';
      g.font = '12px monospace';
      g.fillText(k, 312, ry);
      g.fillStyle = '#e8f4ff';
      g.font = 'bold 13px monospace';
      g.textAlign = 'right';
      g.fillText(v, 594, ry);
      g.textAlign = 'left';
      ry += 36;
    }

    const link = document.createElement('a');
    link.download = 'reboot_protocol_0_clear.png';
    link.href = c.toDataURL('image/png');
    link.click();
  }

  return {
    runtime,
    resizeCanvas,
    spawnEnemy,
    triggerOverdrive,
    triggerOverclock,
    triggerActiveSkill,
    handleCanvasTap,
    step,
    renderFinalSilhouette,
    renderArchiveThumb,
    exportClearCardPng
  };
}
