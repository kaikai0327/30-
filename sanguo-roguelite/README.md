# 三國・割草錄（v0.3.0 左守右攻）

三國題材「多將守線 × 割草肉鴿」。純 HTML + ES Modules，免建置、免安裝套件。

v0.3.0 依 Gemini 指令包重構：
- **左守右攻**：3～5 名武將（含 1 名主帥）固定站在左側 20～35%，面向右方自動攻擊；最左側防線有總血量，敵潮從右側推進。防線歸零即敗北，撐過時限或擊破敵軍主將即勝利。
- **48 位武將**：四陣營各 12 位；已交付 32 位（`unlockPhase: 1`），第 2 批 16 位為預留欄位（`placeholder: true`，不進卡池、缺圖走 fallback）。
- **羈絆**：同陣營 2／3／4 人累進生效（`data/bonds.json`），3 人啟動陣營光環。
- **招募**：常駐池＋7 天輪替活動池，UR 3%／SSR 17%／SR 80%，小保底（每 10 抽）、大保底（第 80 抽）、活動池歪了下次必 UP、輪替返還紀錄（`data/gacha_pools.json`）。
- **升星**：1★～5★ 材料表（`data/star_rules.json`），5★ 解鎖覺醒外觀旗標；鎖定或上陣中的卡不可當材料，缺料時明確列出原因。
- **存檔**：localStorage（`src/core/saveStore.js`），預留雲端同步介面（`cloud.push/pull`）。

## 本機預覽

ES Modules 與 `fetch` 不能用 `file://` 開啟，需要靜態伺服器：

```bash
cd sanguo-roguelite
python3 -m http.server 8080      # 或：npx serve .
# 瀏覽器開 http://localhost:8080
```

手機測試：電腦與手機同一個 Wi‑Fi，手機開 `http://<電腦IP>:8080`。

操作：標題 →「出征」編隊（點武將加入／移除、可設主帥）→ 選戰場 → 出陣。
戰鬥中武將自動攻擊；右側面板可切「倍速 x2」與「自動放招」；關閉自動放招時點底部頭像（或按 1～5）手動施放。三選一可按 1/2/3。快捷鍵：F 倍速、A 自動放招。

## 接 GPT 圖檔

**GPT 原始交付（宣紙底 PNG）→ 用匯入腳本**（需要 Pillow、numpy）：

```bash
python3 tools/import_gpt_assets.py <解壓後的資料夾> [<資料夾2> ...]
```

會自動：武將輸出 UI 立繪（`chars/portrait/`）＋去背戰鬥圖（`chars/<陣營>/`）、底圖轉 WebP，並合併進 manifest。
檔名規則：`char_<陣營>_<拼音>_idle.png`、`<陣營中文>_<武將名>.png`、`bg_<陣營>_<名稱>.png`、`enemy_<grunt|runner|brute|elite|boss>.png`、特效 `<bolt_ink|hit_spark|…>.png`、卡面 `card_<名稱>.png`、選配 `wall_palisade.png`。透明底 PNG 直接使用；不透明底（宣紙／白底）自動去背。原始 PNG 不進 repo。

manifest 約定（`_conventions`）：`facing:"left"` 表示原圖面向左（敵兵）；vfx `orient:"right"` 會沿飛行方向旋轉、`"up"` 固定不轉；`optional:true` 為選配素材，缺圖不計入 badge。

**已處理好的圖 → 直接放檔**：

1. 依 `assets/manifest.json` 每個 key 的 `path` 放檔（`.webp` 或 `.png` 都會自動嘗試）。
2. 重新整理頁面；左上角 badge 顯示剩餘缺圖，點開可看剩下哪些。
3. 或在終端機跑 `node tools/validate_assets.mjs` 列出缺圖。

缺圖一律以陣營色塊＋文字佔位，不會報錯；新增素材只要在 manifest 加一筆 key。

| 類別 | 資料夾 | 規格（manifest `spec`） |
|---|---|---|
| 武將／敵兵 | `assets/chars/{shu,wei,wu,qun,enemy}/` | 透明底，正方形 512~1024，腳底約在高度 92% 處 |
| 戰場底圖 | `assets/bg/` | 16:9 固定構圖（`mode: fixed`，戰場有邊界、上方 26% 遠景不可走）；未標 fixed 則視為可拼接地面 |
| 技能特效 | `assets/vfx/` | 透明底，主體置中，正方形 256~512 |
| 錦囊卡面 | `assets/cards/` | 直式 5:7，無字 |

## 結構

```
index.html               入口
styles/main.css          國風彩墨樣式
assets/manifest.json     資產登記＋fallback 設定（顏色、尺寸、錨點）
data/                    純資料（可整表替換，不必改程式）
  characters.json        48 位武將（32 位已交付＋16 位預留）、稀有度倍率、unlockPhase
  roles.json             五職能數值與由左向右的自動技能
  factions.json          陣營
  bonds.json             陣營羈絆（2/3/4 同）與光環
  battle.json            戰場尺寸、防線、陣型、隊伍人數
  enemies.json           敵兵與敵軍主將
  stages.json            戰場、生成曲線、精英與主將時間、防線血量
  draft_cards.json       兵法／錦囊三選一（守線版）
  gacha_pools.json       招募機率、保底、輪替活動池、新手贈送
  star_rules.json        升星材料表
src/core/
  assetLoader.js         讀 manifest、缺圖降級、載入報表
  gameLoop.js            狀態機＋固定步長主迴圈（re-export Pool）
  pool.js                物件池
  saveStore.js           存檔（localStorage＋雲端介面）
src/systems/
  combatSystem.js        左守右攻戰鬥（陣型、防線、敵潮、攔截、技能、倍速、自動放招）
  bondSystem.js          羈絆計算、武將數值（稀有度×星級×主帥）
  draftSystem.js         三選一抽選與套用
  gachaSystem.js         招募（機率、保底、輪替）
  starUpSystem.js        升星（材料檢核、鎖定／上陣保護）
src/ui/
  screens.js             標題、編隊、招募、武將／升星、三選一、結算
  battleHud.js           戰鬥底部武將列＋倍速／自動放招面板
  assetBadge.js          左上角缺圖提示
src/main.js              組裝與狀態註冊
tools/validate_assets.mjs 缺圖清單（Node）
tools/import_gpt_assets.py GPT 原圖匯入（去背、轉 WebP、合併 manifest）
tools/pack_release.py    打包（單檔 ≤ 30MB，超過自動分割 part1～3）
```

狀態機：`title → formation → battle ⇄ levelup_draft → result`；`title ⇄ gacha`、`title ⇄ roster`。

## 打包（單檔 30MB 上限）

```bash
python3 tools/pack_release.py          # 輸出 dist/sanguo-roguelite-v<版本>.zip
```

超過 30MB 時自動拆成 `part1`～`part3`（每個都是可獨立解壓的 zip，保留原始路徑），並產生 `release_index.json`（每個 part 的檔案、大小、SHA-256）。全部解壓到同一資料夾即可還原，`manifest.json` 路徑不需修改；任何單一素材本身超過上限會直接報錯。

## 效能護欄

- 敵人／投射物／跳字／特效全走物件池，上限見 `combatSystem.js` 的 `CAPS`（敵人 450）
- 空間雜湊格做碰撞；畫面外不繪製；大圖自動預縮快取；DPR 上限 2
- 戰場固定 1600×900 世界座標，依畫面等比縮放；直式手機只顯示左側 900 寬（防線＋前線），矮螢幕自動切精簡 HUD

除錯：瀏覽器 console 輸入 `__game` 可看 `report`（缺圖報表）、`combat`、`sm`（狀態機）、`store`（存檔）、`gacha`、`starUp`。清除存檔：`__game.store.reset()` 後重新整理。
