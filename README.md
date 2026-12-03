# 『再起動プロトコル：0（REBOOT PROTOCOL: 0）』Phase 2

火花を散らす廃棄機体が、育成の偏りに応じて異形の災厄兵器へと自動変異し、ボスから奪った武装を寄生させながら「暴走」と「再起動」を繰り返して人類の管理中枢（LAYER 100）を食い破る、ビルド不要・Vanilla JS（ES Modules）製のスマホ縦画面インクリメンタルRPGです。

---

## 1. ファイル構成

```text
reboot_protocol_0/
├── index.html                  # メインHTML（上42% Canvas / 境界1行 / 下58% 3タブ＋各モーダル）
├── package.json                # Node.js検証スクリプト用の最小ESM宣言（依存ライブラリなし・ビルド不要）
├── README.md                   # 本ドキュメント
├── css/
│   └── style.css               # スマホ縦画面（100dvh固定 / PC中央 max-width: 430px）レイアウト＆UI
├── src/
│   ├── main.js                 # エントリーポイント（相対JSON読込・初期化・イベント配線・メインループ）
│   ├── state.js                # セーブ状態管理・localStorage・Base64入出力・オフライン放置報酬・実績判定
│   ├── mutation.js             # 4系統＋複合キメラ自動変異判定・機体コード生成・永続素体侵食
│   ├── abilities.js            # 全10種アビリティ解決・段階解放（L05/L10/L15/L25/L45/L70）・装備枠制御
│   ├── battle.js               # 戦闘ループ・Canvas 2D描画・装備モジュール演出・L100最終シルエット描画
│   ├── economy.js              # 大桁安全計算（NaN/Infinityガード）・K/M/B/T/Qa〜表記・各種コスト/DPS算出
│   ├── logs.js                 # トーンB（自我・文字化け侵食型）ログ発火・文字化け加工・履歴管理
│   ├── ui.js                   # 3タブUI（強化/侵食/再起動）・境界バー・各モーダル描画
│   └── audio.js                # 侵食度連動Web Audioシンセ・音量/ミュート・外部音声差し替えフック
├── data/
│   ├── upgrades.json           # 経済定数（敵HP/報酬/ATK・GAIN成長係数・暴走/OH・オフライン上限）＆4ステータス強化
│   ├── abilities.json          # 全10種アビリティ（アクティブ2種・変異パッシブ4種・ボス捕食モジュール4種）
│   ├── reboot_protocols.json   # CORE抽出式・恒久プロトコル7種・実績マイルストーン10種
│   ├── areas.json              # 5エリア＋無限深層（L101+）の敵名・ビジュアル系統定義
│   └── logs.json               # 文字化け文字セット・各階層/解放/再起動トリガーのトーンBログ文面
├── assets/
│   └── README.md               # 将来のスプライト・BGM/SE差し替え用ガイド（未配置時はCanvas＋Web Audio動作）
└── scripts/
    └── verify_balance.mjs      # 機能単体検証＆LAYER 1〜100周回バランス検証スクリプト（Node.js）
```

---

## 2. ローカル起動方法

ES Modules（`import` / `fetch('./data/*.json')`）を使用しているため、ローカルHTTPサーバー経由で開いてください（`file://` 直開きはブラウザのCORS制約でJSON読込がブロックされます）。

### Python 3 を使う場合
```bash
cd reboot_protocol_0
python3 -m http.server 8080
```
ブラウザで `http://localhost:8080/` を開きます。

### Node.js（npx）を使う場合
```bash
cd reboot_protocol_0
npx serve .
```

### バランス＆機能検証スクリプトの実行（任意）
```bash
cd reboot_protocol_0
node scripts/verify_balance.mjs
```

---

## 3. GitHub Pages 公開手順

すべてのCSS・JS・JSON参照は相対パス（`./css/...`, `./src/...`, `./data/...`）で記述されているため、サブディレクトリ公開（`https://<username>.github.io/<repo-name>/`）でそのまま動作します。

1. GitHub で新規リポジトリ（例：`reboot-protocol-0`）を作成し、本ディレクトリ内のファイル一式をルートへ push します。
2. リポジトリの **Settings → Pages** を開きます。
3. **Build and deployment → Source** で `Deploy from a branch` を選択し、対象ブランチ（`main`）とフォルダ（`/ (root)`）を指定して **Save** します。
4. 数十秒後に発行される `https://<username>.github.io/<repo-name>/` にアクセスしてプレイできます。

---

## 4. JSON でのバランス調整箇所

ロジックを変更せず、`data/` 配下の JSON を編集するだけでバランスと演出を調整できます。

| ファイル | 主な調整項目 | 効果 |
| :--- | :--- | :--- |
| `data/upgrades.json` | `economy.enemyHpGrowth` / `bossHpMultiplier` | 階層ごとの敵HP上昇率・ボス倍率（周回数の目安に直結） |
| `data/upgrades.json` | `economy.atkGrowth` / `gainGrowth` / `upgrades[].costGrowth` | 1周回内のインフレ速度と頭打ち位置の調整 |
| `data/upgrades.json` | `economy.offlineEfficiency` / `offlineMaxSeconds` | オフライン放置報酬の効率（既定55%）と上限時間（既定12時間） |
| `data/abilities.json` | `activeSkills` / `mutationPassives` / `bossModules` | CT・即死閾値・割合重撃の上限（`bossMaxAtkMult`）・解放階層・購入コスト |
| `data/reboot_protocols.json` | `coreFormula.exponent` / `protocols[].costGrowth` / `atkMultPerLv` | 再起動時のCORE獲得カーブと恒久プロトコルの伸び率 |
| `data/reboot_protocols.json` | `achievements[]` | 実績条件ごとの恒久ボーナス倍率（ATK / DATA / CORE） |
| `data/areas.json` | `areas[]` | 各エリアの階層範囲・敵名・ボス名・描画スタイル |
| `data/logs.json` | `glitchChars` / `triggers` | 文字化け文字種・各イベント発火時のホラーログ文面 |
