# assets/ 差し替えガイド（ハイブリッド描画対応）

このディレクトリは、将来的にボス用スプライト画像やBGM/効果音ファイルを追加するためのプレースホルダです。

- **画像アセット未配置時**: 自動的に `src/battle.js` の Canvas 2D プロシージャル描画へフォールバックします。
- **音声アセット未配置時**: 自動的に `src/audio.js` の Web Audio API 侵食度連動シンセへフォールバックします。

## ボス用ハイブリッドスプライト（配置するだけで自動読込）
透過PNG（推奨 256×256〜512×512）を以下のファイル名で配置すると、設定の「ボス描画モード：ハイブリッド」時に自動でボス本体へ描画され、その上から破損亀裂・レーザー・回転リングなどのCanvasエフェクトが合成されます。

- `assets/boss_scrap.png`（L10 焼却圧縮機）
- `assets/boss_sentry.png`（L25 検疫中枢）
- `assets/boss_aegis.png`（L45 イージス艦）
- `assets/boss_valkyrie.png`（L70 決戦翼機）
- `assets/boss_seraph.png`（L100 統括AIコア / 無限深層ボス）

## 音声差し替えフック（任意）
- `assets/bgm_main.mp3`（または `.ogg`）を配置し、`AudioFX.setExternalBgm('./assets/bgm_main.mp3')` を呼び出すとBGMを再生できます。
- `assets/sfx_*.wav` を配置し、`AudioFX.registerExternalSfx(key, './assets/sfx_shot.wav')` で効果音を差し替え可能です。
