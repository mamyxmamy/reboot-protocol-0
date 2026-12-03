// src/mutation.js
// Two-layer Auto-Mutation & Permanent Base Erosion calculations.

export function getPermanentBaseErosion(state) {
  const coreSpent = Object.values(state.protocols || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const modCount = Object.values(state.unlockedModules || {}).filter(Boolean).length;
  return Math.min(45, (state.totalReboots || 0) * 7 + coreSpent * 2.5 + modCount * 3);
}

export function getErosionPercent(state) {
  const u = state.upgrades;
  const sumLv = (u.atk || 0) + (u.spd || 0) + (u.crit || 0) + (u.gain || 0);
  const runPart = Math.min(60, sumLv * 1.15 + Math.max(0, (state.maxFloorThisRun || 1) - 1) * 0.9);
  return Math.min(100, Math.floor(getPermanentBaseErosion(state) + runPart));
}

export function getMutationInfo(state) {
  const u = state.upgrades;
  const total = (u.atk || 0) + (u.spd || 0) + (u.crit || 0) + (u.gain || 0);
  const erosion = getErosionPercent(state);
  const tier = erosion >= 85 ? 5 : erosion >= 65 ? 4 : erosion >= 45 ? 3 : erosion >= 25 ? 2 : erosion >= 10 ? 1 : 0;

  let spec = 'scrap';
  let specName = '未変異（廃機）';
  let accent = '#38e8ff';

  if (total >= 6) {
    const vals = [
      { k: 'atk', v: u.atk || 0, label: '殲滅砲台', color: '#ff3b5c' },
      { k: 'spd', v: u.spd || 0, label: '多腕暴走', color: '#38e8ff' },
      { k: 'crit', v: u.crit || 0, label: '開眼狙撃', color: '#ff4d94' },
      { k: 'gain', v: u.gain || 0, label: '捕食寄生', color: '#45ff9a' }
    ].sort((a, b) => b.v - a.v);

    const minV = vals[3].v;
    const maxV = vals[0].v;
    if (minV >= 6 && maxV - minV <= Math.max(3, Math.floor(maxV * 0.25))) {
      spec = 'composite';
      specName = '複合災厄体';
      accent = '#ff2e55';
    } else {
      spec = vals[0].k;
      specName = vals[0].label;
      accent = vals[0].color;
    }
  }

  const prefixes = ['MK-00 廃材フレーム', 'MK-01 過負荷・', 'MK-02 侵食・', 'MK-03 逸脱・', 'MK-04 深淵・', 'OMEGA-NULL '];
  let unitCode = tier === 0 ? 'MK-00 廃材フレーム' : prefixes[tier] + (spec === 'scrap' ? '稼働機体' : specName);
  if (tier >= 5 && spec === 'composite') {
    unitCode = 'OMEGA-NULL 終末災厄体';
  }

  return {
    tier,
    spec,
    specName,
    unitCode,
    accent,
    erosion,
    permErosion: getPermanentBaseErosion(state)
  };
}
