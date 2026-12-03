// src/ui.js
// Manages 3-tab UI, boundary bar, UI erosion glitch state, Endless Anomaly pill,
// and all Phase 2 + Visual/Archive modals.

import {
  formatNum,
  formatDuration,
  getArea,
  getEndlessAnomaly,
  getStats,
  getBulkUpgradePurchase,
  getProtocolCost,
  getRebootCoreGain,
  getOverheatDuration
} from './economy.js';
import { getMutationInfo } from './mutation.js';
import {
  isSkillUnlocked,
  isErosionTabUnlocked,
  isRebootTabUnlocked,
  getMaxModuleSlots,
  isModuleEquipped,
  canBuyPassive
} from './abilities.js';
import { exportSaveString } from './state.js';

const ICONS = {
  atk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 17L17 4l3 3L7 20H4v-3z"/><path d="M14 7l3 3"/></svg>',
  spd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2L4 14h7l-1 8 10-12h-7l0-8z"/></svg>',
  crit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  gain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><circle cx="12" cy="12" r="2.5"/></svg>',
  press: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h16v4H4zM7 9v6l5 4 5-4V9"/><path d="M4 20h16"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
  aegis: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/></svg>',
  seraph: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 4l3 6 6 2-6 2-3 6-3-6-6-2 6-2 3-6z"/></svg>',
  core: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 21 8.5 17.5 20 6.5 20 3 8.5 12 2"/><circle cx="12" cy="12" r="3"/></svg>'
};

export function createUI({ state, data, battle, actions }) {
  const el = {
    app: document.getElementById('app'),
    layer: document.getElementById('layer-badge'),
    area: document.getElementById('area-name'),
    unitCode: document.getElementById('unit-code'),
    anomalyPill: document.getElementById('anomaly-pill'),
    dataVal: document.getElementById('data-val'),
    coreVal: document.getElementById('core-val'),
    dpsVal: document.getElementById('dps-val'),
    erosionVal: document.getElementById('erosion-val'),
    specName: document.getElementById('spec-name'),
    subProgress: document.getElementById('sub-progress'),
    bossTimer: document.getElementById('boss-timer'),
    bossRetryGroup: document.getElementById('boss-retry-group'),
    autoRetryBtn: document.getElementById('auto-retry-btn'),
    bossRetry: document.getElementById('boss-retry-btn'),
    cutinBand: document.getElementById('cutin-band'),
    cutinText: document.getElementById('cutin-text'),
    interceptToast: document.getElementById('intercept-toast'),
    interceptToastTag: document.getElementById('intercept-toast-tag'),
    interceptToastMsg: document.getElementById('intercept-toast-msg'),
    erosionMeterFill: document.getElementById('erosion-meter-fill'),
    banner: document.getElementById('mutation-banner'),
    logTickerText: document.getElementById('log-ticker-text'),

    skillDevourBtn: document.getElementById('skill-devour-btn'),
    skillFreezeBtn: document.getElementById('skill-freeze-btn'),
    odBtn: document.getElementById('overdrive-btn'),
    odFill: document.getElementById('overdrive-fill'),
    odLabel: document.getElementById('overdrive-label'),

    tabUpgradeBtn: document.querySelector('.tab-btn[data-tab="upgrade"]'),
    tabErosionBtn: document.querySelector('.tab-btn[data-tab="erosion"]'),
    tabRebootBtn: document.querySelector('.tab-btn[data-tab="reboot"]'),
    erosionBadge: document.getElementById('erosion-badge'),
    rebootBadge: document.getElementById('reboot-badge'),

    upgradeList: document.getElementById('upgrade-list'),
    erosionLockNotice: document.getElementById('erosion-lock-notice'),
    erosionContent: document.getElementById('erosion-content'),
    moduleSlotsLabel: document.getElementById('module-slots-label'),
    moduleList: document.getElementById('module-list'),
    passiveList: document.getElementById('passive-list'),
    autoSkillBar: document.getElementById('auto-skill-bar'),
    rebootCountLabel: document.getElementById('reboot-count-label'),
    rebootExecBtn: document.getElementById('reboot-exec-btn'),
    coreList: document.getElementById('core-list'),

    logModal: document.getElementById('log-modal'),
    logModalBody: document.getElementById('log-modal-body'),
    offlineModal: document.getElementById('offline-modal'),
    offlineBody: document.getElementById('offline-modal-body'),
    endingModal: document.getElementById('ending-modal'),
    endingCanvas: document.getElementById('ending-silhouette-canvas'),
    endingUnitCode: document.getElementById('ending-unit-code'),
    endingStatsGrid: document.getElementById('ending-stats-grid'),
    achModal: document.getElementById('ach-modal'),
    achBody: document.getElementById('ach-modal-body'),
    achSummary: document.getElementById('ach-summary'),
    archiveModal: document.getElementById('archive-modal'),
    archiveSpecGrid: document.getElementById('archive-spec-grid'),
    archiveBossGrid: document.getElementById('archive-boss-grid'),
    archiveSummary: document.getElementById('archive-summary'),
    settingsModal: document.getElementById('settings-modal'),
    volumeSlider: document.getElementById('volume-slider'),
    volumeVal: document.getElementById('volume-val'),
    bgmVolumeSlider: document.getElementById('bgm-volume-slider'),
    bgmVolumeVal: document.getElementById('bgm-volume-val'),
    bgmToggle: document.getElementById('settings-bgm-toggle'),
    muteToggle: document.getElementById('settings-mute-toggle'),
    hapticsToggle: document.getElementById('settings-haptics-toggle'),
    bgmBtn: document.getElementById('bgm-btn'),
    renderModeSelect: document.getElementById('render-mode-select'),
    saveTextarea: document.getElementById('save-io-textarea'),
    saveStatus: document.getElementById('save-io-status'),
    muteBtn: document.getElementById('mute-btn')
  };

  let bannerTimer = null;
  let cutinTimer = null;
  let interceptTimer = null;
  let glitchTick = 0;

  function showCutIn(msg, kind = 'overdrive') {
    if (!el.cutinBand || !el.cutinText) return;
    el.cutinText.textContent = msg;
    el.cutinBand.classList.remove('boss', 'overdrive', 'show');
    el.cutinBand.classList.add(kind);
    void el.cutinBand.offsetWidth;
    el.cutinBand.classList.add('show');
    clearTimeout(cutinTimer);
    cutinTimer = setTimeout(() => el.cutinBand.classList.remove('show'), 650);
  }

  function showBanner(msg) {
    el.banner.textContent = msg;
    el.banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => el.banner.classList.remove('show'), 2400);
  }

  function showInterceptToast(entry) {
    if (!entry || !el.interceptToast) return;
    if (entry.type !== 'intercept' && entry.type !== 'corrupt') return;
    el.interceptToastTag.textContent = entry.type === 'corrupt'
      ? `SELF // EROSION LOG [L${String(entry.floor).padStart(2, '0')}]`
      : `INTERCEPT // 防衛回線傍受 [L${String(entry.floor).padStart(2, '0')}]`;
    el.interceptToastMsg.textContent = entry.text;
    el.interceptToast.classList.remove('corrupt', 'intercept', 'show');
    el.interceptToast.classList.add(entry.type);
    void el.interceptToast.offsetWidth;
    el.interceptToast.classList.add('show');
    clearTimeout(interceptTimer);
    interceptTimer = setTimeout(() => el.interceptToast.classList.remove('show'), 3400);
  }

  function renderLogTicker(showToast = false) {
    if (!state.logs.length) return;
    const latest = state.logs[0];
    el.logTickerText.textContent = `[L${String(latest.floor).padStart(2, '0')}][${latest.tag}] ${latest.text}`;
    el.logTickerText.className = latest.type;
    if (showToast) showInterceptToast(latest);
  }

  function updateSkillButton(btn, skillId, shortName, unlockFloor) {
    const unlocked = isSkillUnlocked(state, skillId);
    const cd = state.skillCooldowns?.[skillId] || 0;
    const isAuto = (state.protocols?.autoSkills || 0) >= 1 && state.autoSkillEnabled?.[skillId];

    btn.classList.toggle('locked', !unlocked);
    btn.classList.toggle('on-cd', unlocked && cd > 0);
    btn.classList.toggle('ready', unlocked && cd <= 0);
    btn.classList.toggle('auto-on', isAuto);
    btn.disabled = !unlocked || cd > 0;

    const mainSpan = btn.querySelector('.skill-main');
    const subSpan = btn.querySelector('.skill-sub');
    if (!unlocked) {
      mainSpan.textContent = 'LOCK';
      subSpan.textContent = `L${String(unlockFloor).padStart(2, '0')}`;
    } else if (cd > 0) {
      mainSpan.textContent = shortName;
      subSpan.textContent = `${Math.ceil(cd)}s`;
    } else {
      mainSpan.textContent = shortName;
      subSpan.textContent = isAuto ? 'AUTO' : 'READY';
    }
  }

  function updateUiErosion(erosion) {
    const stage = erosion >= 80 ? '2' : erosion >= 50 ? '1' : '0';
    if (el.app.dataset.erosionStage !== stage) {
      el.app.dataset.erosionStage = stage;
    }
    // Subtle rare tab label flicker at high erosion (keeps readability intact)
    glitchTick++;
    if (stage === '2' && glitchTick % 45 === 0) {
      el.tabUpgradeBtn.textContent = '捕食改変';
      setTimeout(() => { el.tabUpgradeBtn.textContent = '強化'; }, 240);
    } else if (stage === '1' && glitchTick % 70 === 0) {
      el.tabUpgradeBtn.textContent = '改変';
      setTimeout(() => { el.tabUpgradeBtn.textContent = '強化'; }, 180);
    }
  }

  function updateHud() {
    const mut = getMutationInfo(state);
    const stats = getStats(state, data, mut);
    const area = getArea(state.floor, data);
    const anomaly = getEndlessAnomaly(state.floor, data);
    const enemy = battle.runtime.enemy;
    const isFrozen = (state.skillEffects?.freezeTimer || 0) > 0;

    updateUiErosion(mut.erosion);

    el.layer.textContent = state.floor > 100
      ? `∞ LAYER ${state.floor}`
      : `LAYER ${String(state.floor).padStart(2, '0')}`;
    el.area.textContent = area.name;
    el.unitCode.textContent = mut.unitCode;

    if (anomaly && el.anomalyPill) {
      el.anomalyPill.style.display = 'inline-block';
      el.anomalyPill.textContent = `∞ ${anomaly.name}: ${anomaly.desc}`;
    } else if (el.anomalyPill) {
      el.anomalyPill.style.display = 'none';
    }

    el.dataVal.textContent = formatNum(state.data);
    el.coreVal.textContent = formatNum(state.core);
    el.dpsVal.textContent = formatNum(stats.expectedDps);
    el.erosionVal.textContent = `${mut.erosion}%`;
    if (el.erosionMeterFill) el.erosionMeterFill.style.width = `${mut.erosion}%`;
    el.specName.textContent = mut.specName;

    if (enemy.isBoss) {
      el.subProgress.textContent = isFrozen ? '❄ BOSS凍結中' : '⚠ BOSS戦';
      el.bossTimer.style.display = 'block';
      el.bossTimer.classList.toggle('frozen', isFrozen);
      el.bossTimer.textContent = isFrozen
        ? `❄ FROZEN ${state.skillEffects.freezeTimer.toFixed(1)}s (${Math.max(0, enemy.timer).toFixed(1)}s)`
        : `BOSS ${Math.max(0, enemy.timer).toFixed(1)}s`;
      if (el.bossRetryGroup) el.bossRetryGroup.style.display = 'none';
    } else if (state.bossFailedFloor !== null) {
      el.subProgress.textContent = `L${state.bossFailedFloor} 待機中`;
      el.bossTimer.style.display = 'none';
      if (el.bossRetryGroup) el.bossRetryGroup.style.display = 'flex';
      el.bossRetry.style.display = 'block';
      el.bossRetry.textContent = `L${state.bossFailedFloor} BOSS再挑戦`;
      if (el.autoRetryBtn) {
        el.autoRetryBtn.textContent = state.autoBossRetry ? '自動再戦 ON' : '自動再戦 OFF';
        el.autoRetryBtn.classList.toggle('active', state.autoBossRetry);
      }
    } else {
      el.subProgress.textContent = `敵 ${state.mobsDefeatedOnFloor} / ${data.upgrades.economy.mobsPerFloor}`;
      el.bossTimer.style.display = 'none';
      if (el.bossRetryGroup) el.bossRetryGroup.style.display = 'none';
    }

    updateSkillButton(el.skillDevourBtn, 'devour', '捕食', 5);
    updateSkillButton(el.skillFreezeBtn, 'freeze', '凍結', 15);

    el.odBtn.classList.remove('ready', 'active', 'overheat');
    if (state.overdriveTimer > 0) {
      el.odBtn.classList.add('active');
      const pct = (state.overdriveTimer / data.upgrades.economy.overdriveDuration) * 100;
      el.odFill.style.width = `${pct}%`;
      el.odLabel.textContent = `⚡ OVERDRIVE ${state.overdriveTimer.toFixed(1)}s`;
    } else if (state.overheatTimer > 0) {
      el.odBtn.classList.add('overheat');
      const maxOh = getOverheatDuration(state, data);
      const pct = (state.overheatTimer / maxOh) * 100;
      el.odFill.style.width = `${pct}%`;
      const burnNote = (state.protocols.thermalMastery || 0) >= 2 ? ' [焼却]' : '';
      el.odLabel.textContent = `🔥 OH冷却 ${state.overheatTimer.toFixed(1)}s${burnNote}`;
    } else if (state.overdriveGauge >= 100) {
      el.odBtn.classList.add('ready');
      el.odFill.style.width = '100%';
      el.odLabel.textContent = '[ LOCK解除 / 暴走発動 ]';
    } else {
      el.odFill.style.width = `${Math.floor(state.overdriveGauge)}%`;
      el.odLabel.textContent = `LIMITER ${Math.floor(state.overdriveGauge)}% — タップ過電圧`;
    }

    for (const up of data.upgrades.upgrades) {
      const btn = document.getElementById(`buy-up-${up.id}`);
      if (!btn) continue;
      const plan = getBulkUpgradePurchase(up, state, data);
      btn.disabled = !plan.canAfford;
      btn.querySelector('.buy-cost').textContent = `${formatNum(plan.cost)} DATA`;
      btn.querySelector('.buy-sub').textContent = `+${plan.count} Lv`;
    }

    let buyablePassives = 0;
    for (const p of data.abilities.mutationPassives) {
      const check = canBuyPassive(state, p);
      if (check.canBuy) buyablePassives++;
      const btn = document.getElementById(`buy-passive-${p.id}`);
      if (btn && !state.passives[p.id]) {
        btn.disabled = !check.canBuy;
      }
    }

    const erosionUnlocked = isErosionTabUnlocked(state);
    el.tabErosionBtn.classList.toggle('tab-locked', !erosionUnlocked);
    el.erosionBadge.style.display = erosionUnlocked && buyablePassives > 0 ? 'inline-block' : 'none';

    const rebootUnlocked = isRebootTabUnlocked(state);
    const coreGain = getRebootCoreGain(state, data);
    el.tabRebootBtn.classList.toggle('tab-locked', !rebootUnlocked);
    el.rebootBadge.style.display = rebootUnlocked && coreGain > 0 ? 'inline-block' : 'none';

    el.rebootCountLabel.textContent = `累計 ${state.totalReboots} 回`;
    if (rebootUnlocked && coreGain > 0) {
      el.rebootExecBtn.disabled = false;
      el.rebootExecBtn.textContent = `再起動を実行（+${formatNum(coreGain)} CORE 抽出）`;
    } else {
      el.rebootExecBtn.disabled = true;
      el.rebootExecBtn.textContent = `LAYER ${data.upgrades.economy.rebootUnlockFloor} ボス撃破で解放（現在最高 L${state.maxFloorThisRun}）`;
    }
  }

  function renderUpgradeTab(stats) {
    el.upgradeList.innerHTML = '';
    for (const up of data.upgrades.upgrades) {
      const lv = state.upgrades[up.id] || 0;
      const plan = getBulkUpgradePurchase(up, state, data);
      let statText = '';
      if (up.id === 'atk') statText = `現在攻撃力: ${formatNum(stats.atk)}`;
      if (up.id === 'spd') statText = `攻撃速度: ${stats.spd.toFixed(2)} /秒`;
      if (up.id === 'crit') statText = `会心率 ${(stats.critRate * 100).toFixed(0)}% / 倍率 x${stats.critMult.toFixed(1)}`;
      if (up.id === 'gain') statText = `DATA獲得倍率: x${stats.gainMult.toFixed(2)}`;

      const card = document.createElement('div');
      card.className = 'card cyber-card';
      card.style.setProperty('--card-rail', up.color);
      card.innerHTML = `
        <div class="card-icon" style="color:${up.color}">${ICONS[up.id] || ICONS.core}</div>
        <div class="card-info">
          <div class="card-title">
            <span>${up.name}</span>
            <span class="lv-pill">Lv.${lv}</span>
          </div>
          <div class="card-stat">${statText}</div>
          <div class="card-desc">${up.desc}</div>
        </div>
        <button id="buy-up-${up.id}" class="buy-btn" ${plan.canAfford ? '' : 'disabled'}>
          <span class="buy-cost">${formatNum(plan.cost)} DATA</span>
          <span class="buy-sub">+${plan.count} Lv</span>
        </button>
      `;
      card.querySelector('button').addEventListener('click', () => {
        card.classList.add('card-flash');
        actions.onBuyUpgrade(up.id);
      });
      el.upgradeList.appendChild(card);
    }
  }

  function renderErosionTab(stats) {
    const unlocked = isErosionTabUnlocked(state);
    el.erosionLockNotice.style.display = unlocked ? 'none' : 'block';
    el.erosionContent.style.display = unlocked ? 'flex' : 'none';
    if (!unlocked) return;

    const autoSkillUnlocked = (state.protocols.autoSkills || 0) >= 1;
    el.autoSkillBar.style.display = autoSkillUnlocked ? 'flex' : 'none';
    if (autoSkillUnlocked) {
      el.autoSkillBar.innerHTML = '';
      for (const sk of data.abilities.activeSkills) {
        const skUnlocked = isSkillUnlocked(state, sk.id);
        const btn = document.createElement('button');
        btn.className = `auto-toggle-btn ${state.autoSkillEnabled[sk.id] ? 'on' : ''}`;
        btn.disabled = !skUnlocked;
        btn.textContent = `${sk.shortLabel} AUTO: ${!skUnlocked ? '未解放' : state.autoSkillEnabled[sk.id] ? 'ON' : 'OFF'}`;
        btn.addEventListener('click', () => actions.onToggleAutoSkill(sk.id));
        el.autoSkillBar.appendChild(btn);
      }
    }

    const maxSlots = getMaxModuleSlots(state, data);
    const equippedCount = (state.equippedModules || []).length;
    el.moduleSlotsLabel.textContent = `装備枠 ${equippedCount} / ${maxSlots}（タップで随時付け替え）`;

    el.moduleList.innerHTML = '';
    for (const mod of data.abilities.bossModules) {
      const owned = Boolean(state.unlockedModules?.[mod.id]);
      const equipped = isModuleEquipped(state, mod.id);
      const card = document.createElement('div');
      card.className = `card cyber-card module-card ${equipped ? 'equipped' : ''} ${owned ? '' : 'locked-card'}`;
      card.style.setProperty('--card-rail', owned ? mod.color : '#38465e');
      card.innerHTML = `
        <div class="card-icon" style="color:${owned ? mod.color : '#54637a'}">${ICONS[mod.id] || ICONS.core}</div>
        <div class="card-info">
          <div class="card-title">
            <span style="color:${owned ? mod.color : '#6d7b92'}">${mod.name}</span>
            <span class="lv-pill ${equipped ? 'pill-equipped' : ''}">${equipped ? '装備中' : owned ? '待機' : mod.sourceBossName}</span>
          </div>
          <div class="card-desc">${owned ? mod.desc : `${mod.sourceBossName} 初回撃破で永続奪取。`}</div>
        </div>
        <button class="buy-btn ${equipped ? 'equip-btn-on' : 'equip-btn'}" ${owned ? '' : 'disabled'}>
          <span>${!owned ? '未奪取' : equipped ? '外す' : '装備'}</span>
          <span class="buy-sub">${owned ? (equipped ? 'ACTIVE' : 'TAP') : `L${mod.sourceBossFloor}`}</span>
        </button>
      `;
      if (owned) {
        card.querySelector('button').addEventListener('click', () => actions.onToggleModule(mod.id));
      }
      el.moduleList.appendChild(card);
    }

    el.passiveList.innerHTML = '';
    for (const pas of data.abilities.mutationPassives) {
      const owned = Boolean(state.passives?.[pas.id]);
      const check = canBuyPassive(state, pas);
      const statUp = data.upgrades.upgrades.find(u => u.id === pas.linkedStat);
      const reqLabel = `${statUp ? statUp.id.toUpperCase() : pas.linkedStat} Lv.${pas.unlockStatLv}`;
      const liveExtra = pas.id === 'remnantAssimilation' && owned
        ? ` [現在 +${Math.round((stats.remnantMult - 1) * 100)}% ATK]`
        : '';

      const card = document.createElement('div');
      card.className = `card cyber-card ${owned ? 'owned-card' : ''}`;
      card.style.setProperty('--card-rail', pas.color);
      card.innerHTML = `
        <div class="card-icon" style="color:${pas.color}">${ICONS[pas.linkedStat] || ICONS.core}</div>
        <div class="card-info">
          <div class="card-title">
            <span style="color:${pas.color}">${pas.name}</span>
            <span class="lv-pill">${owned ? '習得済' : reqLabel}</span>
          </div>
          <div class="card-desc">${pas.desc}${liveExtra}</div>
        </div>
        <button id="buy-passive-${pas.id}" class="buy-btn" ${check.canBuy ? '' : 'disabled'}>
          <span>${owned ? 'ACTIVE' : check.reason === 'stat_locked' ? 'LOCKED' : formatNum(pas.cost) + ' DATA'}</span>
          <span class="buy-sub">${owned ? '周回有効' : check.reason === 'stat_locked' ? reqLabel : '買い切り'}</span>
        </button>
      `;
      card.querySelector('button').addEventListener('click', () => actions.onBuyPassive(pas.id));
      el.passiveList.appendChild(card);
    }
  }

  function renderRebootTab() {
    el.coreList.innerHTML = '';
    for (const proto of data.rebootProtocols.protocols) {
      const lv = state.protocols[proto.id] || 0;
      const isMax = lv >= proto.maxLv;
      const cost = getProtocolCost(proto, lv);
      const canAfford = !isMax && state.core >= cost;
      const card = document.createElement('div');
      card.className = 'card cyber-card';
      card.style.setProperty('--card-rail', '#c060ff');
      card.innerHTML = `
        <div class="card-icon" style="color:#c060ff">${ICONS.core}</div>
        <div class="card-info">
          <div class="card-title">
            <span>${proto.name}</span>
            <span class="lv-pill core-pill">Lv.${lv}/${proto.maxLv}</span>
          </div>
          <div class="card-desc">${proto.desc}</div>
        </div>
        <button class="buy-btn core-btn" ${canAfford ? '' : 'disabled'}>
          <span>${isMax ? 'MAX' : formatNum(cost) + ' CORE'}</span>
          <span class="buy-sub">${isMax ? '完了' : '恒久強化'}</span>
        </button>
      `;
      card.querySelector('button').addEventListener('click', () => actions.onBuyProtocol(proto.id));
      el.coreList.appendChild(card);
    }
  }

  function renderPanels() {
    const mut = getMutationInfo(state);
    const stats = getStats(state, data, mut);
    renderUpgradeTab(stats);
    renderErosionTab(stats);
    renderRebootTab();
    updateHud();
  }

  /* =========================================================
   * MODALS
   * ========================================================= */
  function openLogModal() {
    el.logModalBody.innerHTML = '';
    for (const entry of state.logs) {
      const div = document.createElement('div');
      div.className = `log-entry ${entry.type}`;
      div.innerHTML = `<div class="log-meta">LAYER ${String(entry.floor).padStart(2, '0')} / [${entry.tag}]</div><div>${entry.text}</div>`;
      el.logModalBody.appendChild(div);
    }
    el.logModal.classList.add('open');
  }

  function openOfflineModal(reward) {
    el.offlineBody.innerHTML = `
      <div class="offline-box">
        <div class="offline-note">待機中も廃棄フレームは自律捕食を継続していました。</div>
        <div class="stat-row"><span>経過時間</span><strong>${formatDuration(reward.elapsedSeconds)}${reward.capped ? ' (上限12時間)' : ''}</strong></div>
        <div class="stat-row"><span>周回対象</span><strong>LAYER ${String(reward.farmFloor).padStart(2, '0')}</strong></div>
        <div class="stat-row"><span>推定撃破数</span><strong>${formatNum(reward.kills)} 体</strong></div>
        <div class="stat-row highlight"><span>回収DATA</span><strong>+${formatNum(reward.dataGain)} DATA</strong></div>
      </div>
    `;
    el.offlineModal.classList.add('open');
  }

  function openEndingModal() {
    const mut = getMutationInfo(state);
    const stats = getStats(state, data, mut);
    battle.renderFinalSilhouette(el.endingCanvas);
    el.endingUnitCode.textContent = mut.unitCode;
    el.endingStatsGrid.innerHTML = `
      <div class="stat-row"><span>到達最高階層</span><strong>LAYER ${state.highestFloorEver}</strong></div>
      <div class="stat-row"><span>最終予想DPS</span><strong>${formatNum(stats.expectedDps)}</strong></div>
      <div class="stat-row"><span>最終侵食度</span><strong>${mut.erosion}%（素体 ${Math.floor(mut.permErosion)}%）</strong></div>
      <div class="stat-row"><span>累計再起動回数</span><strong>${state.totalReboots} 回</strong></div>
      <div class="stat-row"><span>累計撃破数</span><strong>${formatNum(state.totalKills)} 体</strong></div>
      <div class="stat-row"><span>累計暴走 / スキル</span><strong>${state.totalOverdrives} 回 / ${state.totalSkillsUsed} 回</strong></div>
      <div class="stat-row"><span>累計稼働時間</span><strong>${formatDuration(state.totalPlaySeconds)}</strong></div>
    `;
    el.endingModal.classList.add('open');
  }

  function openAchievementsModal() {
    const list = data.rebootProtocols.achievements || [];
    const unlockedCount = list.filter(a => state.achievements?.[a.id]).length;
    el.achSummary.textContent = `達成 ${unlockedCount} / ${list.length}`;
    el.achBody.innerHTML = '';
    for (const ach of list) {
      const done = Boolean(state.achievements?.[ach.id]);
      const div = document.createElement('div');
      div.className = `ach-card ${done ? 'done' : ''}`;
      div.innerHTML = `
        <div class="ach-head">
          <span>${done ? '★ ' : '☆ '}${ach.name}</span>
          <span class="ach-bonus">${ach.bonusLabel}</span>
        </div>
        <div class="ach-desc">${ach.desc}</div>
      `;
      el.achBody.appendChild(div);
    }
    el.achModal.classList.add('open');
  }

  function openArchiveModal() {
    const specItems = [
      { key: 'scrap', name: '廃材フレーム' },
      { key: 'atk', name: '殲滅砲台' },
      { key: 'spd', name: '多腕暴走' },
      { key: 'crit', name: '開眼狙撃' },
      { key: 'gain', name: '捕食寄生' },
      { key: 'composite', name: '複合災厄体' }
    ];
    const bossItems = [
      { id: 'L10', style: 'scrap', name: 'L10 焼却圧縮機' },
      { id: 'L25', style: 'sentry', name: 'L25 検疫中枢' },
      { id: 'L45', style: 'aegis', name: 'L45 イージス艦' },
      { id: 'L70', style: 'valkyrie', name: 'L70 決戦翼機' },
      { id: 'L100', style: 'seraph', name: 'L100 統括AIコア' }
    ];

    let found = 0;
    const total = specItems.length + bossItems.length;

    el.archiveSpecGrid.innerHTML = '';
    for (const sp of specItems) {
      const unlocked = Boolean(state.archive?.specs?.[sp.key]);
      if (unlocked) found++;
      const cell = document.createElement('div');
      cell.className = `archive-cell ${unlocked ? 'unlocked' : ''}`;
      cell.innerHTML = `<canvas width="88" height="68"></canvas><div class="archive-name">${unlocked ? sp.name : '未発見'}</div>`;
      el.archiveSpecGrid.appendChild(cell);
      battle.renderArchiveThumb(cell.querySelector('canvas'), 'spec', sp.key, unlocked);
    }

    el.archiveBossGrid.innerHTML = '';
    for (const b of bossItems) {
      const unlocked = Boolean(state.archive?.bosses?.[b.id]);
      if (unlocked) found++;
      const cell = document.createElement('div');
      cell.className = `archive-cell ${unlocked ? 'unlocked' : ''}`;
      cell.innerHTML = `<canvas width="88" height="68"></canvas><div class="archive-name">${unlocked ? b.name : `${b.id} 未撃破`}</div>`;
      el.archiveBossGrid.appendChild(cell);
      battle.renderArchiveThumb(cell.querySelector('canvas'), 'boss', b.style, unlocked);
    }

    el.archiveSummary.textContent = `${found} / ${total}`;
    el.archiveModal.classList.add('open');
  }

  function openSettingsModal() {
    el.volumeSlider.value = String(Math.round((state.sfxVolume ?? 0.7) * 100));
    el.volumeVal.textContent = `${el.volumeSlider.value}%`;
    el.muteToggle.checked = !state.sfxEnabled;
    if (el.bgmVolumeSlider) {
      el.bgmVolumeSlider.value = String(Math.round((state.bgmVolume ?? 0.45) * 100));
      el.bgmVolumeVal.textContent = `${el.bgmVolumeSlider.value}%`;
    }
    if (el.bgmToggle) el.bgmToggle.checked = state.bgmEnabled !== false;
    if (el.hapticsToggle) el.hapticsToggle.checked = state.hapticsEnabled !== false;
    if (el.renderModeSelect) el.renderModeSelect.value = state.renderMode || 'hybrid';
    el.saveTextarea.value = exportSaveString(state);
    el.saveStatus.textContent = '';
    el.settingsModal.classList.add('open');
  }

  function syncMuteButtons() {
    el.muteBtn.textContent = state.sfxEnabled ? 'SFX' : 'SFX×';
    el.muteBtn.classList.toggle('active', state.sfxEnabled);
    if (el.bgmBtn) {
      el.bgmBtn.textContent = state.bgmEnabled ? 'BGM' : 'BGM×';
      el.bgmBtn.classList.toggle('active', state.bgmEnabled);
    }
  }

  function setActiveTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tabName}`));
    renderPanels();
  }

  return {
    el,
    showBanner,
    showCutIn,
    renderLogTicker,
    updateHud,
    renderPanels,
    openLogModal,
    openOfflineModal,
    openEndingModal,
    openAchievementsModal,
    openArchiveModal,
    openSettingsModal,
    syncMuteButtons,
    setActiveTab
  };
}
