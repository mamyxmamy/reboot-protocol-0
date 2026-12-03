// src/main.js
// Entry point: loads relative JSON data files, initializes modules, wires events, and runs the loop.

import {
  safeNum,
  getBulkUpgradePurchase,
  getProtocolCost,
  getRebootCoreGain,
  getInitDataAmount
} from './economy.js';
import { getMutationInfo } from './mutation.js';
import {
  toggleEquipModule,
  buyPassive
} from './abilities.js';
import { fireLogTrigger, checkNarrativeTriggers } from './logs.js';
import {
  createDefaultState,
  loadGame,
  saveGame,
  exportSaveString,
  importSaveString,
  calculateOfflineReward,
  checkAchievements,
  recordArchiveSpec
} from './state.js';
import { AudioFX } from './audio.js';
import { createBattleEngine } from './battle.js';
import { createUI } from './ui.js';

async function loadGameData() {
  const files = {
    upgrades: './data/upgrades.json',
    abilities: './data/abilities.json',
    rebootProtocols: './data/reboot_protocols.json',
    areas: './data/areas.json',
    logs: './data/logs.json'
  };
  const entries = await Promise.all(
    Object.entries(files).map(async ([key, path]) => {
      const res = await fetch(path);
      if (!res.ok) throw new Error(`Failed to load ${path}: HTTP ${res.status}`);
      return [key, await res.json()];
    })
  );
  return Object.fromEntries(entries);
}

async function boot() {
  const data = await loadGameData();
  let state = loadGame(data);
  AudioFX.setConfig(state.sfxEnabled, state.sfxVolume, state.bgmEnabled, state.bgmVolume, state.hapticsEnabled);
  AudioFX.setExternalBgm('./assets/bgm_main.mp3', 'main');
  AudioFX.setExternalBgm('./assets/bgm_boss.mp3', 'boss');

  const canvas = document.getElementById('battle-canvas');
  let ui = null;
  let battle = null;

  function applyStateReference(newState) {
    for (const k of Object.keys(state)) delete state[k];
    Object.assign(state, newState);
  }

  function checkMutationChange() {
    const mut = getMutationInfo(state);
    recordArchiveSpec(state, mut.spriteKey || mut.spec);

    const prevStage = state.lastStage ?? 0;
    if (mut.stage > prevStage) {
      state.lastStage = mut.stage;
      if (ui) ui.showCutIn(`⚡ EVOLUTION STAGE ${mut.stage} // ${mut.unitCode}`, 'overdrive');
    }
    if (mut.tier > state.lastTier || (mut.spec !== state.lastSpecKey && mut.spec !== 'scrap')) {
      const wasScrap = state.lastTier === 0 && mut.tier > 0;
      state.lastTier = Math.max(state.lastTier, mut.tier);
      state.lastSpecKey = mut.spec;
      if (battle) {
        battle.runtime.glitchFlash = 0.85;
        battle.runtime.chromaFlash = 0.2;
      }
      AudioFX.playAlert(false);
      if (ui) ui.showBanner(`⚠ MUTATION: ${mut.unitCode}`);

      if (wasScrap) {
        fireLogTrigger(state, data, 'first_mut', { unitCode: mut.unitCode }, true, () => ui?.renderLogTicker(true));
      } else if (mut.tier >= 3) {
        fireLogTrigger(state, data, 'tier3_mut', {}, true, () => ui?.renderLogTicker(true));
      }
    }
    document.documentElement.style.setProperty('--accent', mut.accent);

    const newAchs = checkAchievements(state, data);
    if (newAchs.length && ui) {
      ui.showBanner(`★ 実績解除: ${newAchs[0].name} (${newAchs[0].bonusLabel})`);
    }
  }

  battle = createBattleEngine({
    canvas,
    state,
    data,
    callbacks: {
      showBanner: (msg) => ui?.showBanner(msg),
      showCutIn: (msg, kind) => ui?.showCutIn(msg, kind),
      onLogUpdate: () => ui?.renderLogTicker(true),
      onHudSync: () => ui?.updateHud(),
      onPanelsSync: () => ui?.renderPanels(),
      onHackChoices: (choices, floor) => {
        if (!ui) return;
        const anyModalOpen = document.querySelector(".modal-backdrop.open");
        if (!anyModalOpen) ui.openHackModal(choices, floor);
        ui.updateHud();
      },
      onSave: () => saveGame(state, data),
      onAchievements: (achs) => {
        if (achs.length) ui?.showBanner(`★ 実績解除: ${achs[0].name} (${achs[0].bonusLabel})`);
      },
      onL100Clear: () => ui?.openEndingModal()
    }
  });

  const actions = {
    onBuyUpgrade(id) {
      AudioFX.unlock();
      const up = data.upgrades.upgrades.find(x => x.id === id);
      if (!up) return;
      const plan = getBulkUpgradePurchase(up, state, data);
      if (!plan.canAfford) return;
      state.data = safeNum(state.data - plan.cost);
      state.upgrades[id] = (state.upgrades[id] || 0) + plan.count;
      AudioFX.playTap();
      checkMutationChange();
      ui.renderPanels();
      saveGame(state, data);
    },

    onBuyPassive(id) {
      AudioFX.unlock();
      if (!buyPassive(state, id, data)) return;
      const def = data.abilities.mutationPassives.find(p => p.id === id);
      AudioFX.playAlert(false);
      if (def) ui.showBanner(`変異パッシブ習得: ${def.name}`);
      ui.renderPanels();
      saveGame(state, data);
    },

    onToggleModule(id) {
      AudioFX.unlock();
      const res = toggleEquipModule(state, id, data);
      if (!res.changed) {
        if (res.reason === 'slots_full') {
          ui.showBanner(`装備枠上限 (${res.maxSlots}) です。先に外してください`);
        }
        return;
      }
      AudioFX.playTap();
      ui.renderPanels();
      saveGame(state, data);
    },

    onToggleAutoSkill(skillId) {
      AudioFX.unlock();
      state.autoSkillEnabled[skillId] = !state.autoSkillEnabled[skillId];
      AudioFX.playTap();
      ui.renderPanels();
      saveGame(state, data);
    },

    onSelectHackPatch(id) {
      AudioFX.unlock();
      if (!state.runPatches) state.runPatches = {};
      state.runPatches[id] = (state.runPatches[id] || 0) + 1;
      state.pendingHackChoices = null;
      ui.closeHackModal();
      AudioFX.playAlert(true);
      ui.showBanner('☣ 異常コードをインストールしました');
      ui.renderPanels();
      ui.updateHud();
      saveGame(state, data);
    },

    onBuyProtocol(id) {
      AudioFX.unlock();
      const proto = data.rebootProtocols.protocols.find(x => x.id === id);
      if (!proto) return;
      const lv = state.protocols[id] || 0;
      if (lv >= proto.maxLv) return;
      const cost = getProtocolCost(proto, lv);
      if (state.core < cost) return;
      state.core -= cost;
      state.protocols[id] = lv + 1;
      AudioFX.playTap();
      checkMutationChange();
      ui.renderPanels();
      saveGame(state, data);
    }
  };

  ui = createUI({ state, data, battle, actions });

  function executeReboot() {
    AudioFX.unlock();
    const gain = getRebootCoreGain(state, data);
    if (gain <= 0) return;

    const prevMut = getMutationInfo(state);
    state.ghostUnit = {
      spriteKey: prevMut.spriteKey || prevMut.spec || 'scrap',
      spec: prevMut.spec || 'scrap',
      name: prevMut.name || '廃棄機体',
      reboots: (state.totalReboots || 0) + 1
    };

    state.core = Math.floor(safeNum(state.core + gain));
    state.totalReboots = (state.totalReboots || 0) + 1;
    state.overclockLevel = 0;
    state.floor = 1;
    state.maxFloorThisRun = 1;
    state.mobsDefeatedOnFloor = 0;
    state.bossFailedFloor = null;
    state.runKills = 0;
    state.runAttackCount = 0;
    state.upgrades = { atk: 0, spd: 0, crit: 0, gain: 0 };
    state.passives = { overkill: false, glitchEcho: false, critResonance: false, remnantAssimilation: false };
    state.runPatches = {};
    state.pendingHackChoices = null;
    state.data = getInitDataAmount(state.protocols.initData || 0, data);
    state.overdriveGauge = 0;
    state.overdriveTimer = 0;
    state.overheatTimer = 0;
    state.skillCooldowns = { devour: 0, freeze: 0 };
    state.skillEffects = { freezeTimer: 0 };
    state.lastSpecKey = 'scrap';
    state.lastTier = 0;
    state.lastStage = 0;

    battle.runtime.glitchFlash = 1.0;
    battle.runtime.chromaFlash = 0.3;
    battle.runtime.screenShake = 10;
    AudioFX.playAlert(true);
    ui.playRebootBiosOverlay({
      rebootNum: state.totalReboots,
      coreGain: gain,
      totalCore: state.core,
      ghostName: state.ghostUnit.name
    });
    ui.showBanner(`REBOOT #${state.totalReboots} — +${gain} CORE / 残骸ゴースト連携`);

    const mut = getMutationInfo(state);
    if (state.totalReboots === 1) {
      fireLogTrigger(state, data, 'reboot_first', {}, true, () => ui.renderLogTicker(true));
    } else {
      fireLogTrigger(
        state,
        data,
        'reboot_repeat',
        { count: state.totalReboots, permErosion: Math.floor(mut.permErosion) },
        false,
        () => ui.renderLogTicker(true)
      );
    }

    checkMutationChange();
    battle.spawnEnemy();
    ui.renderPanels();
    saveGame(state, data);
  }

  /* =========================================================
   * EVENT WIRING
   * ========================================================= */
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => ui.setActiveTab(btn.dataset.tab));
  });

  document.querySelectorAll('.mult-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.buyMult = btn.dataset.mult;
      document.querySelectorAll('.mult-btn').forEach(b => b.classList.toggle('active', b.dataset.mult === state.buyMult));
      ui.renderPanels();
    });
  });

  ui.el.odBtn.addEventListener('click', () => {
    AudioFX.unlock();
    if (state.overdriveTimer > 0) {
      battle.triggerOverclock();
    } else {
      battle.triggerOverdrive();
    }
  });
  if (ui.el.rebootBiosOverlay) {
    ui.el.rebootBiosOverlay.addEventListener('click', () => ui.closeRebootBiosOverlay());
  }
  if (ui.el.hackModalClose) {
    ui.el.hackModalClose.addEventListener('click', () => ui.closeHackModal());
  }
  if (ui.el.patchStrip) {
    ui.el.patchStrip.addEventListener('click', () => {
      if (Array.isArray(state.pendingHackChoices) && state.pendingHackChoices.length) {
        AudioFX.playTap();
        ui.openHackModal(state.pendingHackChoices);
      }
    });
  }

  ui.el.skillDevourBtn.addEventListener('click', () => {
    AudioFX.unlock();
    battle.triggerActiveSkill('devour');
    ui.updateHud();
  });

  ui.el.skillFreezeBtn.addEventListener('click', () => {
    AudioFX.unlock();
    battle.triggerActiveSkill('freeze');
    ui.updateHud();
  });

  ui.el.rebootExecBtn.addEventListener('click', executeReboot);

  if (ui.el.autoRetryBtn) {
    ui.el.autoRetryBtn.addEventListener('click', () => {
      state.autoBossRetry = !state.autoBossRetry;
      AudioFX.playTap();
      ui.updateHud();
      saveGame(state, data);
    });
  }

  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      AudioFX.unlock();
      const key = btn.dataset.preset;
      const act = btn.dataset.act;
      if (act === 'save') {
        state.modulePresets[key] = [...(state.equippedModules || [])];
        ui.showBanner(`${key.toUpperCase()} に現在の装備構成を保存しました`);
      } else {
        const saved = (state.modulePresets?.[key] || []).filter(id => state.unlockedModules?.[id]);
        if (!saved.length) {
          ui.showBanner(`${key.toUpperCase()} は空です（先に保存してください）`);
          return;
        }
        const maxSlots = Math.min(data.abilities.maxModuleSlots ?? 3, (data.abilities.baseModuleSlots ?? 2) + (state.protocols.moduleSlot || 0));
        state.equippedModules = saved.slice(0, maxSlots);
        ui.showBanner(`${key.toUpperCase()} のモジュール構成を読み込みました`);
      }
      AudioFX.playTap();
      ui.renderPanels();
      saveGame(state, data);
    });
  });

  if (ui.el.hapticsToggle) {
    ui.el.hapticsToggle.addEventListener('change', () => {
      state.hapticsEnabled = ui.el.hapticsToggle.checked;
      AudioFX.setConfig(state.sfxEnabled, state.sfxVolume, state.bgmEnabled, state.bgmVolume, state.hapticsEnabled);
      if (state.hapticsEnabled) AudioFX.vibrate(25);
      saveGame(state, data);
    });
  }

  ui.el.bossRetry.addEventListener('click', () => {
    if (state.bossFailedFloor === null) return;
    state.floor = state.bossFailedFloor;
    state.bossFailedFloor = null;
    state.mobsDefeatedOnFloor = 0;
    battle.spawnEnemy();
  });

  canvas.addEventListener('pointerdown', (ev) => {
    battle.handleCanvasTap(ev.clientX, ev.clientY);
  });

  ui.el.muteBtn.addEventListener('click', () => {
    state.sfxEnabled = !state.sfxEnabled;
    AudioFX.setConfig(state.sfxEnabled, state.sfxVolume, state.bgmEnabled, state.bgmVolume, state.hapticsEnabled);
  AudioFX.setExternalBgm('./assets/bgm_main.mp3', 'main');
  AudioFX.setExternalBgm('./assets/bgm_boss.mp3', 'boss');
    if (state.sfxEnabled) AudioFX.unlock();
    ui.syncMuteButtons();
    saveGame(state, data);
  });

  document.getElementById('archive-btn').addEventListener('click', () => ui.openArchiveModal());
  document.getElementById('intro-next-btn').addEventListener('click', () => {
    AudioFX.playTap();
    ui.advanceIntro();
  });
  document.getElementById('intro-skip-btn').addEventListener('click', () => {
    AudioFX.playTap();
    ui.closeIntroOverlay();
  });
  document.getElementById('replay-intro-btn').addEventListener('click', () => {
    ui.el.settingsModal.classList.remove('open');
    ui.openIntroOverlay(null);
  });
  document.getElementById('help-btn').addEventListener('click', () => ui.openContextTutorial());
  if (ui.el.tutorialNavPills) {
    ui.el.tutorialNavPills.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-tut-idx]');
      if (!btn) return;
      AudioFX.playTap();
      ui.openTutorialModal(Number(btn.dataset.tutIdx) || 0);
    });
  }
  if (ui.el.starterMissionBar) {
    ui.el.starterMissionBar.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-mact]');
      if (!btn) return;
      AudioFX.unlock();
      AudioFX.playTap();
      if (ui.handleStarterMissionAction(btn.dataset.mact)) {
        ui.renderPanels();
        saveGame(state, data);
      }
    });
  }
  document.getElementById('tutorial-prev-btn').addEventListener('click', () => ui.stepTutorial(-1));
  document.getElementById('tutorial-next-btn').addEventListener('click', () => {
    if (ui.stepTutorial(1)) saveGame(state, data);
  });
  document.getElementById('tutorial-skip-btn').addEventListener('click', () => {
    ui.el.tutorialModal.classList.remove('open');
    state.flags.tutorialDone = true;
    saveGame(state, data);
  });
  document.getElementById('ach-btn').addEventListener('click', () => ui.openAchievementsModal());
  document.getElementById('settings-btn').addEventListener('click', () => ui.openSettingsModal());

  // Modals close
  document.getElementById('log-ticker').addEventListener('click', () => ui.openLogModal());
  document.getElementById('log-modal-close').addEventListener('click', () => ui.el.logModal.classList.remove('open'));
  ui.el.logModal.addEventListener('click', (e) => {
    if (e.target === ui.el.logModal) ui.el.logModal.classList.remove('open');
  });

  document.getElementById('ach-modal-close').addEventListener('click', () => ui.el.achModal.classList.remove('open'));
  ui.el.achModal.addEventListener('click', (e) => {
    if (e.target === ui.el.achModal) ui.el.achModal.classList.remove('open');
  });

  document.getElementById('archive-modal-close').addEventListener('click', () => ui.el.archiveModal.classList.remove('open'));
  ui.el.archiveModal.addEventListener('click', (e) => {
    if (e.target === ui.el.archiveModal) ui.el.archiveModal.classList.remove('open');
  });

  document.getElementById('ending-continue-btn').addEventListener('click', () => {
    ui.el.endingModal.classList.remove('open');
    ui.showBanner('∞ 無限深層モード突入');
  });

  const elSaveCardBtn = document.getElementById('ending-save-card-btn');
  if (elSaveCardBtn) {
    elSaveCardBtn.addEventListener('click', () => {
      battle.exportClearCardPng();
      ui.showBanner('クリアカードPNGを保存しました');
    });
  }

  const elShareXBtn = document.getElementById('ending-share-x-btn');
  if (elShareXBtn) {
    elShareXBtn.addEventListener('click', () => {
      const mut = getMutationInfo(state);
      const text = `『再起動プロトコル：0』LAYER 100 統括AIコアを捕食完了！\n最終機体: ${mut.unitCode}（侵食度${mut.erosion}%）\n累計再起動: ${state.totalReboots}回 / 最高到達: LAYER ${state.highestFloorEver}\n#再起動プロトコル0 #インディーゲーム`;
      const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    });
  }

  let pendingOfflineReward = calculateOfflineReward(state, data);
  document.getElementById('offline-claim-btn').addEventListener('click', () => {
    if (pendingOfflineReward) {
      state.data = safeNum(state.data + pendingOfflineReward.dataGain);
      state.totalKills = (state.totalKills || 0) + pendingOfflineReward.kills;
      state.runKills = (state.runKills || 0) + pendingOfflineReward.kills;
      pendingOfflineReward = null;
      saveGame(state, data);
      ui.renderPanels();
    }
    ui.el.offlineModal.classList.remove('open');
  });

  document.getElementById('settings-modal-close').addEventListener('click', () => ui.el.settingsModal.classList.remove('open'));
  ui.el.settingsModal.addEventListener('click', (e) => {
    if (e.target === ui.el.settingsModal) ui.el.settingsModal.classList.remove('open');
  });

  ui.el.volumeSlider.addEventListener('input', () => {
    const v = Number(ui.el.volumeSlider.value) / 100;
    state.sfxVolume = v;
    ui.el.volumeVal.textContent = `${ui.el.volumeSlider.value}%`;
    AudioFX.setConfig(state.sfxEnabled, state.sfxVolume, state.bgmEnabled, state.bgmVolume, state.hapticsEnabled);
  AudioFX.setExternalBgm('./assets/bgm_main.mp3', 'main');
  AudioFX.setExternalBgm('./assets/bgm_boss.mp3', 'boss');
    saveGame(state, data);
  });

  ui.el.muteToggle.addEventListener('change', () => {
    state.sfxEnabled = !ui.el.muteToggle.checked;
    AudioFX.setConfig(state.sfxEnabled, state.sfxVolume, state.bgmEnabled, state.bgmVolume, state.hapticsEnabled);
  AudioFX.setExternalBgm('./assets/bgm_main.mp3', 'main');
  AudioFX.setExternalBgm('./assets/bgm_boss.mp3', 'boss');
    ui.syncMuteButtons();
    saveGame(state, data);
  });

  if (ui.el.renderModeSelect) {
    ui.el.renderModeSelect.addEventListener('change', () => {
      state.renderMode = ui.el.renderModeSelect.value === 'canvas' ? 'canvas' : 'hybrid';
      saveGame(state, data);
    });
  }

  document.getElementById('test-sfx-btn').addEventListener('click', () => {
    AudioFX.unlock();
    AudioFX.playAlert(true);
  });

  document.getElementById('save-export-btn').addEventListener('click', async () => {
    const str = exportSaveString(state);
    ui.el.saveTextarea.value = str;
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(str);
      ui.el.saveStatus.textContent = 'セーブ文字列をコピーしました。';
    } catch (_) {
      ui.el.saveStatus.textContent = 'セーブ文字列を生成しました（手動でコピーしてください）。';
    }
  });

  document.getElementById('save-import-btn').addEventListener('click', () => {
    try {
      const imported = importSaveString(ui.el.saveTextarea.value);
      applyStateReference(imported);
      AudioFX.setConfig(state.sfxEnabled, state.sfxVolume, state.bgmEnabled, state.bgmVolume, state.hapticsEnabled);
  AudioFX.setExternalBgm('./assets/bgm_main.mp3', 'main');
  AudioFX.setExternalBgm('./assets/bgm_boss.mp3', 'boss');
      ui.syncMuteButtons();
      checkNarrativeTriggers(state, data, () => ui.renderLogTicker(true));
      checkMutationChange();
      battle.spawnEnemy();
      ui.renderLogTicker();
      ui.renderPanels();
      saveGame(state, data);
      ui.el.saveStatus.textContent = 'セーブデータを正常に読み込みました。';
    } catch (err) {
      ui.el.saveStatus.textContent = `読込エラー: ${err.message}`;
    }
  });

  document.getElementById('hard-reset-btn').addEventListener('click', () => {
    if (!confirm('セーブデータを完全に初期化しますか？')) return;
    localStorage.removeItem(data.upgrades.economy.saveKey);
    applyStateReference(createDefaultState());
    AudioFX.setConfig(state.sfxEnabled, state.sfxVolume, state.bgmEnabled, state.bgmVolume, state.hapticsEnabled);
  AudioFX.setExternalBgm('./assets/bgm_main.mp3', 'main');
  AudioFX.setExternalBgm('./assets/bgm_boss.mp3', 'boss');
    ui.syncMuteButtons();
    checkNarrativeTriggers(state, data, () => ui.renderLogTicker(true));
    checkMutationChange();
    battle.spawnEnemy();
    ui.renderLogTicker();
    ui.renderPanels();
    ui.el.settingsModal.classList.remove('open');
  });

  window.addEventListener('resize', () => battle.resizeCanvas());
  window.addEventListener('pageshow', () => {
    battle.resizeCanvas();
    setTimeout(() => battle.resizeCanvas(), 120);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      battle.resizeCanvas();
      setTimeout(() => battle.resizeCanvas(), 120);
    }
  });
  setInterval(() => saveGame(state, data), 10000);

  window.__RP0__ = { state, data, battle, ui, executeReboot, checkMutationChange };

  ui.syncMuteButtons();
  document.querySelectorAll('.mult-btn').forEach(b => b.classList.toggle('active', b.dataset.mult === state.buyMult));
  battle.resizeCanvas();
  checkNarrativeTriggers(state, data, () => ui.renderLogTicker(true));
  checkMutationChange();
  battle.spawnEnemy();
  ui.renderLogTicker();
  ui.renderPanels();

  // Configure 1-Tap Title Screen overlay (pauses battle until 1 tap, unlocks BGM/SFX cleanly)
  const elTitleOverlay = document.getElementById('title-overlay');
  const elTitleStartBtn = document.getElementById('title-start-btn');
  const elTitleSaveInfo = document.getElementById('title-save-info');
  let started = !elTitleOverlay;

  if (elTitleOverlay && elTitleStartBtn) {
    const hasProgress = state.highestFloorEver > 1 || state.totalKills > 0 || state.totalReboots > 0;
    const mutNow = getMutationInfo(state);
    if (hasProgress) {
      elTitleSaveInfo.textContent = `接続先: LAYER ${String(state.floor).padStart(2, '0')} / 侵食 ${mutNow.erosion}% / 再起動 ${state.totalReboots}回`;
      const lbl = document.getElementById('title-start-label'); if (lbl) lbl.textContent = `▶ 接続再開 / RESUME (L${String(state.floor).padStart(2, '0')})`;
    } else {
      elTitleSaveInfo.textContent = '新規フレーム検出: MK-00 廃材フレーム';
      const lbl = document.getElementById('title-start-label'); if (lbl) lbl.textContent = '▶ 強制起動 / BOOT UNIT #00';
    }

    elTitleStartBtn.addEventListener('click', () => {
      if (started) return;
      AudioFX.unlock();
      AudioFX.playAlert(true);
      elTitleOverlay.classList.add('hidden');
      setTimeout(() => { elTitleOverlay.style.display = 'none'; }, 300);
      if (!state.flags.introSeen && !hasProgress) {
        ui.openIntroOverlay(() => {
          started = true;
          saveGame(state, data);
          if (!state.flags.tutorialDone) ui.openTutorialModal(0);
        });
      } else {
        started = true;
        if (pendingOfflineReward) {
          ui.openOfflineModal(pendingOfflineReward);
        } else if (!state.flags.tutorialDone && !hasProgress) {
          ui.openTutorialModal(0);
        }
      }
    });
  } else if (pendingOfflineReward) {
    ui.openOfflineModal(pendingOfflineReward);
  }

  let lastTs = performance.now();
  let uiSyncAccum = 0;

  function loop(now) {
    requestAnimationFrame(loop);
    try {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      if (started) {
        battle.step(dt);
      }
      uiSyncAccum += dt;
      if (uiSyncAccum >= 0.1) {
        uiSyncAccum = 0;
        ui.updateHud();
      }
    } catch (err) {
      console.error('[REBOOT PROTOCOL: 0] Frame error recovered:', err);
    }
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    let swRefreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (swRefreshing) return;
      swRefreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('./sw.js').then((reg) => reg.update().catch(() => {})).catch(() => {});
  }

  requestAnimationFrame(loop);
}

boot().catch((err) => {
  console.error('[REBOOT PROTOCOL: 0] Boot failed:', err);
  const ticker = document.getElementById('log-ticker-text');
  if (ticker) ticker.textContent = `[ERR] 初期化失敗: ${err.message}`;
});
