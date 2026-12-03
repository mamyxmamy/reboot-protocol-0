// src/mutation.js
// 5-Stage Progressive Visual Evolution (Stage 0 Scrap -> Stage 1 Repaired -> Stage 2 Eroding Heavy/Agile
// -> Stage 3 Specialized/Hybrid 10 Forms -> Stage 4 Final Awakened / Apex Composite).

export const HYBRID_DEFS = {
  atk_spd:  { label: '重装弾幕機', color: '#ff6644', odTitle: '超連射ブラックストーム' },
  atk_crit: { label: '深紅処刑砲', color: '#ff1e56', odTitle: '絶対貫通・紅蓮狙撃' },
  atk_gain: { label: '貪食重砲',   color: '#ff8833', odTitle: '暴食プラズマ掃滅' },
  spd_crit: { label: '蒼眼残像機', color: '#45d9ff', odTitle: '閃光多重ロックオン' },
  spd_gain: { label: '群生触手機', color: '#2dffb3', odTitle: '無尽データ暴走群' },
  crit_gain:{ label: '深淵監視体', color: '#e040fb', odTitle: '深淵複眼・魂魄捕食' }
};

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

  // 5 Distinct Visual Evolution Stages!
  // Stage 0: 0-14%   (Scrap Frame)
  // Stage 1: 15-32%  (Field-Repaired Frame)
  // Stage 2: 33-54%  (Erosion-Initiated Heavy or Agile Frame)
  // Stage 3: 55-79%  (Full Specialized / 2-Stat Hybrid Mutation)
  // Stage 4: 80-100% (OMEGA-NULL Awakened / Apex Composite Calamity)
  const stage = erosion >= 80 ? 4 : erosion >= 55 ? 3 : erosion >= 33 ? 2 : erosion >= 15 ? 1 : 0;
  const nextStageErosion = stage === 0 ? 15 : stage === 1 ? 33 : stage === 2 ? 55 : stage === 3 ? 80 : null;
  const tier = erosion >= 85 ? 5 : erosion >= 65 ? 4 : erosion >= 45 ? 3 : erosion >= 25 ? 2 : erosion >= 10 ? 1 : 0;

  let spec = 'scrap';
  let specName = '未変異（廃機）';
  let accent = '#38e8ff';
  let activeAxes = [];

  if (total >= 6) {
    const order = ['atk', 'spd', 'crit', 'gain'];
    const vals = [
      { k: 'atk', v: u.atk || 0, label: '殲滅砲台', color: '#ff3b5c' },
      { k: 'spd', v: u.spd || 0, label: '多腕暴走', color: '#38e8ff' },
      { k: 'crit', v: u.crit || 0, label: '開眼狙撃', color: '#ff4d94' },
      { k: 'gain', v: u.gain || 0, label: '捕食寄生', color: '#45ff9a' }
    ].sort((a, b) => b.v - a.v);

    const minV = vals[3].v;
    const maxV = vals[0].v;
    const secondV = vals[1].v;
    const thirdV = vals[2].v;

    if (minV >= 6 && maxV - minV <= Math.max(3, Math.floor(maxV * 0.25))) {
      spec = 'composite';
      specName = '複合災厄体';
      accent = '#ff2e55';
      activeAxes = ['atk', 'spd', 'crit', 'gain'];
    } else if (
      secondV >= 5 &&
      (maxV - secondV) <= Math.max(3, Math.floor(maxV * 0.28)) &&
      (secondV - thirdV >= 2 || thirdV < Math.max(4, Math.floor(secondV * 0.72)))
    ) {
      const pair = [vals[0].k, vals[1].k].sort((a, b) => order.indexOf(a) - order.indexOf(b));
      const hKey = `${pair[0]}_${pair[1]}`;
      const hDef = HYBRID_DEFS[hKey];
      spec = hKey;
      specName = hDef.label;
      accent = hDef.color;
      activeAxes = pair;
    } else {
      spec = vals[0].k;
      specName = vals[0].label;
      accent = vals[0].color;
      activeAxes = [vals[0].k];
    }
  }

  // Pick visual spriteKey strictly by progressive Stage (so player steps through Scrap -> Stage1 -> Stage2 -> Stage3 -> Final!)
  let spriteKey = 'scrap';
  if (stage === 0) {
    spriteKey = 'scrap';
  } else if (stage === 1) {
    spriteKey = 'stage1';
  } else if (stage === 2) {
    const heavyScore = (u.atk || 0) + (u.gain || 0);
    const agileScore = (u.spd || 0) + (u.crit || 0);
    spriteKey = heavyScore >= agileScore ? 'stage2_heavy' : 'stage2_agile';
  } else if (stage === 3) {
    if (spec === 'composite') {
      // Composite stays in heavy-eroding form until Stage 4 OMEGA-NULL apex reveal!
      spriteKey = 'stage2_heavy';
    } else {
      spriteKey = spec === 'scrap' ? 'stage2_heavy' : spec;
    }
  } else {
    // Stage 4 (Final)
    spriteKey = spec === 'scrap' ? 'composite' : spec;
  }

  const stageNames = [
    'MK-00 廃材フレーム',
    'MK-01 応急改修・',
    'MK-02 侵食起動・',
    'MK-03 逸脱変異・',
    'OMEGA-NULL 覚醒・'
  ];
  let unitCode = stage === 0
    ? 'MK-00 廃材フレーム'
    : stage === 1
      ? `MK-01 応急改修フレーム${spec !== 'scrap' ? ' (' + specName + '傾向)' : ''}`
      : stage === 2
        ? `MK-02 侵食起動・${spriteKey === 'stage2_heavy' ? '重装骨格' : '機動骨格'}`
        : stage === 4 && spec === 'composite'
          ? 'OMEGA-NULL 終末災厄体'
          : stageNames[stage] + (spec === 'scrap' ? '異形体' : specName);

  return {
    stage,
    nextStageErosion,
    tier,
    spec,
    spriteKey,
    specName,
    unitCode,
    accent,
    activeAxes,
    erosion,
    permErosion: getPermanentBaseErosion(state)
  };
}
